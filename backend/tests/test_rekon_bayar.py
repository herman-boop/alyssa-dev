"""Rekon-Audit: Hubungkan = sekaligus catat PEMBAYARAN supplier (uang keluar), dibagi ke unit yang dicentang.
Biaya admin bank tidak ikut. Uang masuk (pengembalian) tetap hanya bukti. Semua data di Mongo TIRUAN."""
import os, sys, asyncio
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017"); os.environ.setdefault("DB_NAME", "test_bayar")
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import pytest
pytest.importorskip("mongomock_motor"); pytest.importorskip("fastapi")
from mongomock_motor import AsyncMongoMockClient
from fastapi.testclient import TestClient
import server
import rekon_bank as RB
import rekon_tautan as RT
import rekon_sync

PT, CV = "PT_ALYSSA_AUTO_LOGISTIK", "CV_ALYSSA_TRANS_UTAMA"
A, B = "3b53e497", "a3f91b2c"


def job(i, harga, proj):
    return {"id": i, "nopol": f"S {i} HN", "vehicle_type": "Tronton", "asal_kota": "Surabaya", "tujuan_kota": "Makassar",
            "total_harga": harga, "payments": [], "project_id": proj, "no_invoice_supplier": "05/PLN/X/2026"}


@pytest.fixture()
def env(monkeypatch):
    db = AsyncMongoMockClient()["t"]
    monkeypatch.setattr(server, "db", db)
    from pymongo.errors import DuplicateKeyError as _D            # test_felis_rekon menggantinya secara global
    monkeypatch.setattr(rekon_sync, "DuplicateKeyError", _D)
    loop = asyncio.new_event_loop()
    run = loop.run_until_complete
    run(RB.ensure_indexes(db)); run(RT.ensure_indexes(db)); run(rekon_sync.ensure_indexes(db))
    run(db.supplier_profiles.insert_many([
        {"id": A, "nama": "AHMAD TAUFDIQ", "projects": [], "rekon_payments": [],
         "jobs": [job("j1", 12_000_000, "p1"), job("j2", 12_000_000, "p1"), job("j3", 5_000_000, "p2")]},
        {"id": B, "nama": "SUGENG RIYANTO", "projects": [], "rekon_payments": [], "jobs": [job("k1", 9_000_000, "q1")]},
    ]))
    rows = [("t1", PT, "2026-11-01", "TRSF E-BANKING DB AHMAD TAUFDIQ", 12_000_000.0, 0.0),
            ("t2", PT, "2026-11-02", "TRSF E-BANKING CR pengembalian", 0.0, 400_000.0),
            ("t3", PT, "2026-11-03", "BIF BIAYA TXN KE 002 ABC", 5000.0, 0.0),
            ("t4", CV, "2026-11-04", "TRSF E-BANKING DB AHMAD TAUFDIQ", 30_000_000.0, 0.0),
            ("t5", PT, "2026-11-05", "TRSF E-BANKING DB SUGENG", 7_000_000.0, 0.0)]
    for i, (tid, ent, tgl, ket, d, k) in enumerate(rows):
        run(db[RB.TXNS].insert_one({"id": tid, "entitas": ent, "tanggal": tgl, "keterangan": ket, "debit": d, "kredit": k,
                                    "saldo": None, "referensi": None, "sidik": f"s{i}", "berkas_sumber": "x.pdf", "baris_sumber": i}))
    yield TestClient(server.app), db, run
    loop.close()


def hubungkan(c, tid, sid, jobs, **kw):
    return c.post("/api/admin/rekon-bank/tautan", json={"transaksi_id": tid, "supplier_id": sid, "catat_pembayaran": True, "job_ids": jobs, **kw})


def sup(db, run, sid=A):
    return run(db.supplier_profiles.find_one({"id": sid}, {"_id": 0}))


def test_daftar_unit_terbuka_dan_pratinjau(env):
    c, db, run = env
    r = c.get(f"/api/admin/rekon-bank/supplier/{A}/unit-terbuka")
    assert r.status_code == 200 and [x["job_id"] for x in r.json()["items"]] == ["j1", "j2", "j3"] and r.json()["total_sisa"] == 29_000_000
    p = c.post("/api/admin/rekon-bank/tautan/pratinjau-bayar", json={"transaksi_id": "t1", "supplier_id": A, "job_ids": ["j2", "j3"]})
    assert p.status_code == 200, p.text
    j = p.json()
    assert j["nominal"] == 12_000_000 and j["total"] == 12_000_000 and j["sisa_uang"] == 0 and j["allocations"][0]["job_id"] == "j2"
    assert run(db.supplier_profiles.count_documents({"rekon_payments.0": {"$exists": True}})) == 0     # pratinjau tidak menyimpan apa pun


def test_hubungkan_langsung_mencatat_pembayaran_dan_membagi_ke_unit_dicentang(env):
    c, db, run = env
    r = hubungkan(c, "t1", A, ["j1"])
    assert r.status_code == 200, r.text
    p = r.json()["pembayaran"]
    assert p["status"] == "dicatat" and p["allocated"] == 12_000_000 and p["unallocated"] == 0 and p["units"] == 1
    d = sup(db, run)
    assert len(d["rekon_payments"]) == 1
    rp = d["rekon_payments"][0]
    assert rp["bank_transaction_id"] == "rb-t1" and rp["amount"] == 12_000_000 and rp["source_entity"] == PT and rp["tanggal"] == "2026-11-01"
    assert rp["allocations"] == [{"job_id": "j1", "amount": 12_000_000, "ref": rp["allocations"][0]["ref"]}]
    sisa = {x["job_id"]: x["sisa"] for x in c.get(f"/api/admin/rekon-bank/supplier/{A}/unit-terbuka").json()["items"]}
    assert "j1" not in sisa and sisa["j2"] == 12_000_000                 # j1 lunas, unit lain tidak tersentuh
    assert run(db[RT.TAUTAN].count_documents({"transaksi_id": "t1", "status": "aktif"})) == 1


def test_nominal_lebih_besar_dari_sisa_unit_sisanya_belum_dialokasikan(env):
    c, db, run = env
    r = hubungkan(c, "t4", A, ["j3"])
    p = r.json()["pembayaran"]
    assert r.status_code == 200 and p["allocated"] == 5_000_000 and p["unallocated"] == 25_000_000
    assert sup(db, run)["rekon_payments"][0]["source_entity"] == CV          # PT dan CV tidak dicampur


def test_tanpa_centang_masuk_sebagai_belum_dialokasikan(env):
    c, db, run = env
    p = hubungkan(c, "t1", A, []).json()["pembayaran"]
    assert p["allocated"] == 0 and p["unallocated"] == 12_000_000 and sup(db, run)["rekon_payments"][0]["allocations"] == []


def test_uang_masuk_dan_biaya_admin_ditolak_dan_tidak_menyisakan_apa_pun(env):
    c, db, run = env
    for tid in ("t2", "t3"):
        r = hubungkan(c, tid, A, ["j1"])
        assert r.status_code == 400, (tid, r.text)
    assert run(db[RT.TAUTAN].count_documents({})) == 0 and sup(db, run)["rekon_payments"] == []
    # bukti saja (tanpa catat pembayaran) untuk pengembalian dana tetap boleh; biaya admin tetap tidak boleh
    assert c.post("/api/admin/rekon-bank/tautan", json={"transaksi_id": "t2", "supplier_id": A}).status_code == 200
    assert c.post("/api/admin/rekon-bank/tautan", json={"transaksi_id": "t3", "supplier_id": A}).status_code == 400
    assert sup(db, run)["rekon_payments"] == []


def test_biaya_admin_diberi_tanda_di_hasil_pencarian(env):
    c, db, run = env
    h = run(RT.tempel(db, {"items": [{"id": "t3", "keterangan": "BIF BIAYA TXN KE 002 ABC"}, {"id": "t1", "keterangan": "TRSF E-BANKING DB AHMAD"}]}))
    assert [x["biaya_admin"] for x in h["items"]] == [True, False]


def test_unit_milik_supplier_lain_ditolak(env):
    c, db, run = env
    r = hubungkan(c, "t1", A, ["k1"])
    assert r.status_code == 400 and run(db[RT.TAUTAN].count_documents({})) == 0 and sup(db, run)["rekon_payments"] == []


def test_lepas_membatalkan_pembayaran_dan_hubungkan_ulang_memulihkannya_tanpa_dobel(env):
    c, db, run = env
    assert hubungkan(c, "t1", A, ["j1"]).status_code == 200
    r = c.delete("/api/admin/rekon-bank/tautan/t1", params={"alasan": "salah supplier"})
    assert r.status_code == 200 and r.json()["pembayaran_dibatalkan"] is True
    assert sup(db, run)["rekon_payments"][0]["status"] == "reversed"
    sisa = {x["job_id"]: x["sisa"] for x in c.get(f"/api/admin/rekon-bank/supplier/{A}/unit-terbuka").json()["items"]}
    assert sisa["j1"] == 12_000_000                                         # tagihan kembali terbuka
    r2 = hubungkan(c, "t1", A, ["j2"])
    assert r2.status_code == 200, r2.text
    rps = sup(db, run)["rekon_payments"]
    assert len(rps) == 1 and rps[0]["status"] == "active" and [a["job_id"] for a in rps[0]["allocations"]] == ["j2"]


def test_ubah_supplier_memindahkan_pembayaran_dan_mereset_alokasi(env):
    c, db, run = env
    assert hubungkan(c, "t5", A, ["j3"]).status_code == 200
    r = c.patch("/api/admin/rekon-bank/tautan", json={"transaksi_id": "t5", "supplier_id": B, "alasan": "salah pilih"})
    assert r.status_code == 200 and r.json()["pembayaran_dipindah"] is True
    assert sup(db, run)["rekon_payments"] == []
    pb = sup(db, run, B)["rekon_payments"]
    assert len(pb) == 1 and pb[0]["amount"] == 7_000_000 and pb[0]["allocations"] == []


def test_transfer_kembar_tanggal_dan_nominal_sama_ditahan_untuk_diverifikasi(env):
    c, db, run = env
    run(db[RB.TXNS].insert_one({"id": "t6", "entitas": PT, "tanggal": "2026-11-01", "keterangan": "TRSF E-BANKING DB AHMAD TAUFDIQ",
                                "debit": 12_000_000.0, "kredit": 0.0, "saldo": None, "referensi": None, "sidik": "s6", "berkas_sumber": "y.pdf", "baris_sumber": 1}))
    assert hubungkan(c, "t1", A, ["j1"]).status_code == 200
    r = hubungkan(c, "t6", A, ["j2"])
    assert r.status_code == 200, r.text
    p = r.json()["pembayaran"]
    assert p["status"] == "perlu_verifikasi" and p["allocated"] == 0
    assert len(sup(db, run)["rekon_payments"]) == 1                      # tidak dihitung/dialokasikan sebelum diputuskan
    assert len(sup(db, run)["rekon_payments_tahan"]) == 1


def test_cari_supplier_menerima_id_yang_ditempel(env):
    c, db, run = env
    r = c.get("/api/admin/rekon-bank/supplier", params={"q": A.upper()})          # huruf besar diseragamkan
    assert [x["id"] for x in r.json()["items"]] == [A]
    r = c.get("/api/admin/rekon-bank/supplier", params={"q": "  " + B + " "})
    assert [x["nama"] for x in r.json()["items"]] == ["SUGENG RIYANTO"]
    assert c.get("/api/admin/rekon-bank/supplier", params={"q": "deadbeef"}).json()["items"] == []   # ID tak dikenal: kosong, bukan tebakan
    assert [x["id"] for x in c.get("/api/admin/rekon-bank/supplier", params={"q": "ahmad"}).json()["items"]] == [A]


# ── Hubungkan banyak transfer sekaligus ─────────────────────────────────────
def massal(c, ids, sid=A, jobs=("j1", "j2", "j3"), url="massal"):
    return c.post(f"/api/admin/rekon-bank/tautan/{url}", json={"transaksi_ids": list(ids), "supplier_id": sid, "job_ids": list(jobs)})


def sisa_unit(c, sid=A):
    return {x["job_id"]: x["sisa"] for x in c.get(f"/api/admin/rekon-bank/supplier/{sid}/unit-terbuka").json()["items"]}


def test_massal_pratinjau_membagi_berurutan_tanpa_menyimpan(env):
    c, db, run = env
    r = massal(c, ["t5", "t1"], url="pratinjau-massal")             # urutan input dibalik; hasil tetap urut tanggal
    assert r.status_code == 200, r.text
    j = r.json()
    assert [x["transaksi_id"] for x in j["items"]] == ["t1", "t5"] and j["total_nominal"] == 19_000_000 and j["sisa_uang"] == 0
    assert j["items"][0]["allocations"][0] == {"job_id": "j1", "amount": 12_000_000}
    assert j["items"][1]["allocations"] == [{"job_id": "j2", "amount": 7_000_000}]         # memakai sisa setelah transfer pertama
    assert run(db[RT.TAUTAN].count_documents({})) == 0 and sup(db, run)["rekon_payments"] == []


def test_massal_mencatat_semua_pembayaran_sesuai_pratinjau(env):
    c, db, run = env
    r = massal(c, ["t1", "t5"])
    assert r.status_code == 200, r.text
    j = r.json()
    assert j["jumlah"] == 2 and j["total_nominal"] == 19_000_000 and j["total_teralokasi"] == 19_000_000 and j["belum_dialokasikan"] == 0
    assert {x["transaksi_id"] for x in j["items"]} == {"t1", "t5"} and all(x["tautan"]["status"] == "aktif" for x in j["items"])
    assert len(sup(db, run)["rekon_payments"]) == 2
    assert sisa_unit(c) == {"j2": 5_000_000, "j3": 5_000_000}


def test_massal_ditolak_seluruhnya_bila_satu_transfer_tidak_layak(env):
    c, db, run = env
    for ids, kata in [(["t1", "t3"], "biaya admin"), (["t1", "t2"], "uang masuk"), (["t1", "tidak-ada"], "tidak ditemukan"),
                      (["t1", "t4"], "dua rekening")]:
        r = massal(c, ids)
        assert r.status_code == 400 and kata in r.json()["detail"].lower(), (ids, r.text)
    assert run(db[RT.TAUTAN].count_documents({})) == 0 and sup(db, run)["rekon_payments"] == []
    assert hubungkan(c, "t1", A, ["j1"]).status_code == 200
    r = massal(c, ["t1", "t5"])
    assert r.status_code == 400 and "sudah ditautkan" in r.json()["detail"]
    assert len(sup(db, run)["rekon_payments"]) == 1                 # t5 tidak ikut tersimpan
    assert massal(c, [f"x{i}" for i in range(51)]).status_code == 400


def test_massal_gagal_di_tengah_membatalkan_yang_sudah_dibuat(env, monkeypatch):
    c, db, run = env
    asli, hitung = server._rb_catat_pembayaran, {"n": 0}

    async def rusak(t, sid, nominal, job_ids):
        hitung["n"] += 1
        if hitung["n"] == 2:
            return {"status": "error", "reason": "disk penuh"}
        return await asli(t, sid, nominal, job_ids)
    monkeypatch.setattr(server, "_rb_catat_pembayaran", rusak)
    r = massal(c, ["t1", "t5"])
    assert r.status_code == 400 and "dibatalkan" in r.json()["detail"]
    assert run(db[RT.TAUTAN].count_documents({"status": "aktif"})) == 0
    assert all(p["status"] == "reversed" for p in sup(db, run)["rekon_payments"])
    assert sisa_unit(c) == {"j1": 12_000_000, "j2": 12_000_000, "j3": 5_000_000}      # tagihan kembali seperti semula
    monkeypatch.setattr(server, "_rb_catat_pembayaran", asli)
    assert massal(c, ["t1", "t5"]).status_code == 200                                 # bisa diulang; pembayaran lama dipulihkan, tidak dobel
    assert len([p for p in sup(db, run)["rekon_payments"] if p["status"] == "active"]) == 2


def test_detail_supplier_memuat_pengembalian_dana_tanpa_mengubah_sisa(env):
    c, db, run = env
    sebelum = c.get(f"/api/admin/suppliers/{A}").json()
    assert sebelum["pengembalian_dana"] == {"items": [], "total": 0}
    assert hubungkan(c, "t1", A, ["j1"]).status_code == 200                       # uang keluar: bukan pengembalian
    assert c.post("/api/admin/rekon-bank/tautan", json={"transaksi_id": "t2", "supplier_id": A}).status_code == 200   # uang masuk (bukti)
    d = c.get(f"/api/admin/suppliers/{A}").json()
    assert d["pengembalian_dana"]["total"] == 400_000 and len(d["pengembalian_dana"]["items"]) == 1
    x = d["pengembalian_dana"]["items"][0]
    assert x["tanggal"] == "2026-11-02" and x["nominal"] == 400_000 and x["entitas"] == PT and "pengembalian" in x["keterangan"]
    assert sum(j.get("total_terbayar") or 0 for j in d["jobs"]) == 12_000_000       # hanya pembayaran keluar yang dihitung
    r = c.delete("/api/admin/rekon-bank/tautan/t2", params={"alasan": "uji"})
    assert r.status_code == 200 and c.get(f"/api/admin/suppliers/{A}").json()["pengembalian_dana"]["total"] == 0
    assert c.get(f"/api/admin/suppliers/{B}").json()["pengembalian_dana"]["items"] == []                # supplier lain tidak ikut


# ── Pengembalian dana MENGOREKSI pembayaran yang dikembalikan ───────────────
def tambah_txn(db, run, tid, ent, tgl, ket, debit=0.0, kredit=0.0):
    run(db[RB.TXNS].insert_one({"id": tid, "entitas": ent, "tanggal": tgl, "keterangan": ket, "debit": debit, "kredit": kredit,
                                "saldo": None, "referensi": None, "sidik": f"s-{tid}", "berkas_sumber": "x.pdf", "baris_sumber": 99}))


def detail(c, sid=A):
    return c.get(f"/api/admin/suppliers/{sid}").json()


def job_sisa(c, jid, sid=A):
    return {j["id"]: j for j in detail(c, sid)["jobs"]}[jid]


def kasus_pengembalian(c, db, run):
    """Transfer 20 juta (j1 12 juta + j2 8 juta), lalu supplier mengembalikan 8,5 juta."""
    tambah_txn(db, run, "t6", PT, "2026-11-06", "TRSF E-BANKING DB AHMAD TAUFDIQ", debit=20_000_000.0)
    tambah_txn(db, run, "t7", PT, "2026-11-07", "TRSF E-BANKING CR AHMAD TAUFDIQ", kredit=8_500_000.0)
    assert hubungkan(c, "t6", A, ["j1", "j2"]).status_code == 200
    return sup(db, run)["rekon_payments"][0]["id"]


def test_daftar_pembayaran_yang_bisa_dikoreksi_ada_saran_dan_pratinjau(env):
    c, db, run = env
    pid = kasus_pengembalian(c, db, run)
    assert hubungkan(c, "t4", A, ["j3"]).status_code == 200                       # pembayaran dari rekening CV
    r = c.get(f"/api/admin/rekon-bank/supplier/{A}/pembayaran-kembali", params={"transaksi_id": "t7"})
    assert r.status_code == 200, r.text
    items = r.json()["items"]
    assert [x["id"] for x in items] == [pid] and items[0]["saran"] is True        # CV tidak ditawarkan untuk uang masuk PT
    assert items[0]["amount"] == 20_000_000 and items[0]["tanggal"] == "2026-11-06"
    assert [(d["job_id"], d["amount"]) for d in items[0]["dikurangi"]] == [("j2", 8_000_000), ("j1", 500_000)]   # dari unit terakhir dulu
    assert sup(db, run)["rekon_payments"][0]["amount"] == 20_000_000              # hanya pratinjau
    assert c.get(f"/api/admin/rekon-bank/supplier/{A}/pembayaran-kembali", params={"transaksi_id": "t1"}).status_code == 400   # uang keluar ditolak


def test_hubungkan_pengembalian_dengan_koreksi_mengurangi_pembayaran_dan_membuka_unit(env):
    c, db, run = env
    pid = kasus_pengembalian(c, db, run)
    assert job_sisa(c, "j1")["sisa"] == 0 and job_sisa(c, "j2")["sisa"] == 4_000_000
    r = c.post("/api/admin/rekon-bank/tautan", json={"transaksi_id": "t7", "supplier_id": A, "pembayaran_kembali_id": pid})
    assert r.status_code == 200, r.text
    assert r.json()["koreksi"]["nominal"] == 8_500_000 and r.json()["koreksi"]["amount_baru"] == 11_500_000
    p = sup(db, run)["rekon_payments"][0]
    assert p["amount"] == 11_500_000 and p["amount_asli"] == 20_000_000
    assert {a["job_id"]: a["amount"] for a in p["allocations"]} == {"j1": 11_500_000}          # j2 (8 jt) habis, j1 berkurang 0,5 jt
    d = detail(c)
    assert sum(j["total_terbayar"] for j in d["jobs"]) == 11_500_000                          # Total Pembayaran = bersih
    assert job_sisa(c, "j1")["sisa"] == 500_000 and job_sisa(c, "j2")["sisa"] == 12_000_000   # unit terbuka lagi
    assert d["pengembalian_dana"]["items"][0]["koreksi"] is True and d["pengembalian_dana"]["total"] == 8_500_000
    assert d["total_unallocated"] == 0                                                          # tidak ada uang nyangkut "Belum Dialokasikan"


def test_koreksi_untuk_pengembalian_yang_sudah_ditautkan_lalu_batalkan_koreksi(env):
    c, db, run = env
    pid = kasus_pengembalian(c, db, run)
    assert c.post("/api/admin/rekon-bank/tautan", json={"transaksi_id": "t7", "supplier_id": A}).status_code == 200   # hanya bukti dulu
    assert sum(j["total_terbayar"] for j in detail(c)["jobs"]) == 20_000_000
    r = c.post("/api/admin/rekon-bank/tautan/t7/koreksi", json={"pembayaran_id": pid})
    assert r.status_code == 200, r.text
    assert sum(j["total_terbayar"] for j in detail(c)["jobs"]) == 11_500_000
    assert c.post("/api/admin/rekon-bank/tautan/t7/koreksi", json={"pembayaran_id": pid}).status_code == 409   # tidak boleh dikoreksi dua kali
    assert c.delete("/api/admin/rekon-bank/tautan/t7/koreksi").status_code == 200
    p = sup(db, run)["rekon_payments"][0]
    assert p["amount"] == 20_000_000 and "amount_asli" not in p and not p.get("refund_offsets")
    assert {a["job_id"]: a["amount"] for a in p["allocations"]} == {"j1": 12_000_000, "j2": 8_000_000}      # persis seperti semula
    assert run(db[RT.TAUTAN].count_documents({"transaksi_id": "t7", "status": "aktif"})) == 1                  # tautan pengembalian tetap


def test_melepas_atau_mengubah_supplier_pengembalian_membatalkan_koreksi(env):
    c, db, run = env
    pid = kasus_pengembalian(c, db, run)
    assert c.post("/api/admin/rekon-bank/tautan", json={"transaksi_id": "t7", "supplier_id": A, "pembayaran_kembali_id": pid}).status_code == 200
    r = c.delete("/api/admin/rekon-bank/tautan/t7", params={"alasan": "salah"})
    assert r.status_code == 200 and r.json()["koreksi_dibatalkan"] is True
    assert sup(db, run)["rekon_payments"][0]["amount"] == 20_000_000 and sum(j["total_terbayar"] for j in detail(c)["jobs"]) == 20_000_000
    assert c.post("/api/admin/rekon-bank/tautan", json={"transaksi_id": "t7", "supplier_id": A, "pembayaran_kembali_id": pid}).status_code == 200
    r = c.patch("/api/admin/rekon-bank/tautan", json={"transaksi_id": "t7", "supplier_id": B, "alasan": "pindah"})
    assert r.status_code == 200 and r.json()["koreksi_dibatalkan"] is True
    assert sup(db, run)["rekon_payments"][0]["amount"] == 20_000_000


def test_koreksi_ditolak_jika_rekening_beda_atau_nominal_kebesaran_dan_tidak_menyimpan_apa_pun(env):
    c, db, run = env
    pid = kasus_pengembalian(c, db, run)
    assert hubungkan(c, "t4", A, ["j3"]).status_code == 200
    pid_cv = next(p["id"] for p in sup(db, run)["rekon_payments"] if p["source_entity"] == CV)
    r = c.post("/api/admin/rekon-bank/tautan", json={"transaksi_id": "t7", "supplier_id": A, "pembayaran_kembali_id": pid_cv})
    assert r.status_code == 400 and "rekening" in r.json()["detail"]                              # PT vs CV tidak dicampur
    assert run(db[RT.TAUTAN].count_documents({"transaksi_id": "t7", "status": "aktif"})) == 0       # tautan ikut dibatalkan
    tambah_txn(db, run, "t8", PT, "2026-11-08", "TRSF E-BANKING CR AHMAD TAUFDIQ", kredit=25_000_000.0)
    r = c.post("/api/admin/rekon-bank/tautan", json={"transaksi_id": "t8", "supplier_id": A, "pembayaran_kembali_id": pid})
    assert r.status_code == 400 and "lebih besar" in r.json()["detail"]
    assert run(db[RT.TAUTAN].count_documents({"transaksi_id": "t8", "status": "aktif"})) == 0
    assert next(p for p in sup(db, run)["rekon_payments"] if p["id"] == pid)["amount"] == 20_000_000
    assert c.post("/api/admin/rekon-bank/tautan", json={"transaksi_id": "t7", "supplier_id": A, "pembayaran_kembali_id": "bukan-id"}).status_code == 400
    assert run(db[RT.TAUTAN].count_documents({"transaksi_id": "t7", "status": "aktif"})) == 0


# ── Pengembalian dana dicatat MANUAL di tab Pembayaran ───────────────────────
def test_pengembalian_manual_menaikkan_sisa_lalu_bisa_dibatalkan(env):
    c, db, run = env
    pid = kasus_pengembalian(c, db, run)                                   # transfer 20 jt: j1 12 jt + j2 8 jt
    url = f"/api/admin/suppliers/{A}/rekon-payments/{pid}/pengembalian"
    pr = c.post(url, json={"nominal": 6_200_000, "hanya_pratinjau": True}).json()
    assert pr["pratinjau"] and pr["amount_baru"] == 13_800_000 and pr["dikurangi"] == [{"job_id": "j2", "amount": 6_200_000, "unit": "S j2 HN"}]
    assert sup(db, run)["rekon_payments"][0]["amount"] == 20_000_000       # pratinjau tidak menyimpan apa pun
    r = c.post(url, json={"nominal": 6_200_000, "tanggal": "2026-11-13", "catatan": "dikembalikan supplier"})
    assert r.status_code == 200, r.text
    rid = r.json()["id"]
    assert rid.startswith("manual-")
    p = sup(db, run)["rekon_payments"][0]
    assert p["amount"] == 13_800_000 and p["amount_asli"] == 20_000_000
    assert p["refund_offsets"][0]["catatan"] == "dikembalikan supplier" and p["refund_offsets"][0]["amount"] == 6_200_000
    assert job_sisa(c, "j2")["sisa"] == 10_200_000                         # Sisa naik 6,2 jt (8 jt dibayar -> 1,8 jt)
    assert c.post(url, json={"nominal": 99_000_000}).status_code == 400    # lebih besar dari pembayaran
    assert c.post(url, json={"nominal": 0}).status_code == 400
    b = c.delete(f"{url}/{rid}")
    assert b.status_code == 200, b.text
    p = sup(db, run)["rekon_payments"][0]
    assert p["amount"] == 20_000_000 and "amount_asli" not in p and job_sisa(c, "j2")["sisa"] == 4_000_000


def test_pengembalian_dari_rekon_tidak_bisa_dibatalkan_lewat_jalur_manual(env):
    c, db, run = env
    pid = kasus_pengembalian(c, db, run)
    assert c.delete(f"/api/admin/suppliers/{A}/rekon-payments/{pid}/pengembalian/bt-t7").status_code == 400
