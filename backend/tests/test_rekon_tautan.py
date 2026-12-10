"""Rekon-Audit Tahap 2: tautan transaksi bank -> supplier, HANYA sebagai bukti (tidak menyentuh data supplier)."""
import asyncio
import copy
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import pytest

pytest.importorskip("mongomock_motor")
from mongomock_motor import AsyncMongoMockClient

import rekon_bank as RB
import rekon_tautan as RT

PT, CV = "PT_ALYSSA_AUTO_LOGISTIK", "CV_ALYSSA_TRANS_UTAMA"
SUP_A, SUP_B = "3b53e497", "a3f91b2c"


def run(c):
    return asyncio.new_event_loop().run_until_complete(c)


async def _siapkan(db):
    await RB.ensure_indexes(db)
    await RT.ensure_indexes(db)
    await db.supplier_profiles.insert_many([
        {"id": SUP_A, "nama": "AHMAD TAUFDIQ", "jenis": "", "jobs": [{"id": "j1", "total_harga": 173700000, "payments": []}]},
        {"id": SUP_B, "nama": "SUGENG RIYANTO", "jenis": "", "jobs": []},
        {"id": "deadbeef", "nama": "SUPPLIER LAMA", "status": "archived", "jobs": []},
    ])
    rows = [
        ("t1", PT, "2026-11-01", "TRSF E-BANKING DB 0111/FTSCY AHMAD TAUFDIQ", 3000000.0, 0.0),
        ("t2", PT, "2026-11-02", "TRSF E-BANKING CR dari pelanggan", 0.0, 5000000.0),
        ("t3", None, None, "BI-FAST DB PEND tanpa tanggal", 150000.0, 0.0),
        ("t4", CV, "2026-11-03", "TRSF E-BANKING DB AHMAD TAUFDIQ CV", 2000000.0, 0.0),
        ("t5", PT, "2026-11-04", "TRSF E-BANKING DB SUGENG RIYANTO", 1000000.0, 0.0),
    ]
    for i, (tid, ent, tgl, ket, d, k) in enumerate(rows):
        await db[RB.TXNS].insert_one({"id": tid, "entitas": ent or PT, "tanggal": tgl, "keterangan": ket, "debit": d, "kredit": k,
                                      "saldo": None, "referensi": None, "sidik": f"s{i}", "berkas_sumber": "x.pdf", "baris_sumber": i})


@pytest.fixture()
def db():
    d = AsyncMongoMockClient()["t"]
    run(_siapkan(d))
    return d


def test_tautkan_mengambil_nama_dari_master_dan_mencatat_riwayat(db):
    t = run(RT.tautkan(db, "t1", SUP_A.upper(), "admin"))        # huruf besar diseragamkan
    assert t["supplier_id"] == SUP_A and t["supplier_nama"] == "AHMAD TAUFDIQ" and t["nominal"] == 3000000.0
    assert t["status"] == "aktif" and t["entitas"] == PT and t["tanggal"] == "2026-11-01"
    assert [r["aksi"] for r in run(RT.riwayat_tautan(db, "t1"))["items"]] == ["TAUTKAN"]


def test_opsi_b_tidak_menyentuh_data_supplier(db):
    sebelum = run(db.supplier_profiles.find({}, {"_id": 0}).to_list(None))
    run(RT.tautkan(db, "t1", SUP_A))
    run(RT.ubah_supplier(db, "t1", SUP_B, "salah pilih"))
    run(RT.lepas(db, "t1", "batal"))
    assert run(db.supplier_profiles.find({}, {"_id": 0}).to_list(None)) == sebelum


@pytest.mark.parametrize("tid,galat", [
    ("t3", RB.GalatInput),             # PEND: belum bertanggal
    ("tidak-ada", RT.TidakDitemukan),
])
def test_transaksi_yang_tidak_layak_ditolak(db, tid, galat):
    with pytest.raises(galat):
        run(RT.tautkan(db, tid, SUP_A))
    assert run(db[RT.TAUTAN].count_documents({})) == 0


@pytest.mark.parametrize("sid,galat", [
    ("", RB.GalatInput), ("ahmad", RB.GalatInput), ("3b53e49", RB.GalatInput), ("zzzzzzzz", RB.GalatInput),
    ("11111111", RT.TidakDitemukan),     # bentuk sah, tapi tidak ada di master
    ("deadbeef", RT.Konflik),            # supplier diarsipkan
])
def test_supplier_harus_id_canonical_yang_ada_di_master(db, sid, galat):
    with pytest.raises(galat):
        run(RT.tautkan(db, "t1", sid))


def test_satu_transaksi_satu_tautan_dan_bisa_dilepas_lalu_ditautkan_lagi(db):
    run(RT.tautkan(db, "t1", SUP_A))
    with pytest.raises(RT.Konflik):
        run(RT.tautkan(db, "t1", SUP_B))
    with pytest.raises(RB.GalatInput):                    # alasan wajib
        run(RT.lepas(db, "t1", "  "))
    run(RT.lepas(db, "t1", "salah transaksi"))
    assert run(db[RT.TAUTAN].find_one({"transaksi_id": "t1"}))["status"] == "dibatalkan"
    with pytest.raises(RT.TidakDitemukan):
        run(RT.lepas(db, "t1", "lagi"))
    t = run(RT.tautkan(db, "t1", SUP_B))                  # bebas lagi
    assert t["supplier_id"] == SUP_B and t["status"] == "aktif"
    assert run(db[RT.TAUTAN].count_documents({"transaksi_id": "t1"})) == 1
    assert [r["aksi"] for r in run(RT.riwayat_tautan(db, "t1"))["items"]] == ["TAUTKAN", "LEPAS", "TAUTKAN"]


def test_ubah_supplier_aturan(db):
    with pytest.raises(RT.TidakDitemukan):
        run(RT.ubah_supplier(db, "t1", SUP_B, "x"))
    run(RT.tautkan(db, "t1", SUP_A))
    with pytest.raises(RB.GalatInput):
        run(RT.ubah_supplier(db, "t1", SUP_B, ""))
    with pytest.raises(RT.Konflik):                        # supplier sama bukan koreksi
        run(RT.ubah_supplier(db, "t1", SUP_A, "x"))
    t = run(RT.ubah_supplier(db, "t1", SUP_B, "ternyata SUGENG"))
    assert t["supplier_id"] == SUP_B and t["supplier_nama"] == "SUGENG RIYANTO" and t["diubah_oleh"] == "admin"
    r = run(RT.riwayat_tautan(db, "t1"))["items"][-1]
    assert (r["aksi"], r["supplier_id_lama"], r["supplier_id_baru"], r["alasan"]) == ("UBAH_SUPPLIER", SUP_A, SUP_B, "ternyata SUGENG")


def test_bukti_supplier_total_dipisah_per_entitas(db):
    run(RT.tautkan(db, "t1", SUP_A)); run(RT.tautkan(db, "t4", SUP_A)); run(RT.tautkan(db, "t5", SUP_B))
    r = run(RT.bukti_supplier(db, SUP_A))
    assert r["jumlah"] == 2
    assert {x["entitas"]: x["total"] for x in r["total_per_entitas"]} == {PT: 3000000.0, CV: 2000000.0}
    assert [x["tanggal"] for x in r["items"]] == ["2026-11-03", "2026-11-01"]
    run(RT.lepas(db, "t4", "salah"))
    assert run(RT.bukti_supplier(db, SUP_A))["jumlah"] == 1      # yang dilepas tidak terhitung


def test_pencarian_menandai_tautan_dan_menyaring_sudah_belum(db):
    run(RT.tautkan(db, "t1", SUP_A))
    semua = run(RT.tempel(db, run(RB.cari_transaksi(db, {}))))
    peta = {x["id"]: x["tautan"] for x in semua["items"] + semua["pending"]["items"]}
    assert peta["t1"]["supplier_nama"] == "AHMAD TAUFDIQ" and peta["t5"] is None and peta["t3"] is None
    sudah = run(RB.cari_transaksi(db, {"tautan": "sudah"}))
    assert [x["id"] for x in sudah["items"]] == ["t1"] and sudah["ringkasan"]["jumlah"] == 1
    belum = run(RB.cari_transaksi(db, {"tautan": "belum"}))
    assert sorted(x["id"] for x in belum["items"]) == ["t4", "t5"]       # tanpa pilihan jenis: hanya uang keluar bertanggal
    assert [x["id"] for x in belum["pending"]["items"]] == ["t3"]         # PEND tetap dilaporkan
    with pytest.raises(RB.GalatInput):
        run(RB.cari_transaksi(db, {"tautan": "mungkin"}))
    run(RT.lepas(db, "t1", "batal"))
    assert run(RB.cari_transaksi(db, {"tautan": "sudah"}))["items"] == []


def test_cari_supplier_tanpa_yang_diarsipkan(db):
    assert [x["nama"] for x in run(RT.cari_supplier(db, ""))["items"]] == ["AHMAD TAUFDIQ", "SUGENG RIYANTO"]
    assert [x["id"] for x in run(RT.cari_supplier(db, "sugeng"))["items"]] == [SUP_B]


# ───────────────────────────── API (HTTP) ─────────────────────────────

@pytest.fixture()
def api(monkeypatch):
    pytest.importorskip("fastapi")
    os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017"); os.environ.setdefault("DB_NAME", "test_rt")
    from fastapi.testclient import TestClient
    import server
    d = AsyncMongoMockClient()["t"]
    monkeypatch.setattr(server, "db", d)
    run(_siapkan(d))
    return TestClient(server.app), d


def test_api_alur_tautkan_ubah_lepas(api):
    c, d = api
    base = "/api/admin/rekon-bank"
    r = c.post(f"{base}/tautan", json={"transaksi_id": "t1", "supplier_id": SUP_A})
    assert r.status_code == 200 and r.json()["supplier_nama"] == "AHMAD TAUFDIQ"
    assert c.post(f"{base}/tautan", json={"transaksi_id": "t1", "supplier_id": SUP_B}).status_code == 409
    assert c.post(f"{base}/tautan", json={"transaksi_id": "t3", "supplier_id": SUP_A}).status_code == 400      # PEND
    assert c.post(f"{base}/tautan", json={"transaksi_id": "nope", "supplier_id": SUP_A}).status_code == 404
    assert c.post(f"{base}/tautan", json={"transaksi_id": "t5", "supplier_id": "bukan-id"}).status_code == 400
    assert c.patch(f"{base}/tautan", json={"transaksi_id": "t1", "supplier_id": SUP_B}).status_code == 400   # alasan wajib
    r = c.patch(f"{base}/tautan", json={"transaksi_id": "t1", "supplier_id": SUP_B, "alasan": "salah pilih"})
    assert r.status_code == 200 and r.json()["supplier_id"] == SUP_B
    j = c.get(f"{base}/transaksi", params={"tautan": "sudah"}).json()
    assert [x["id"] for x in j["items"]] == ["t1"] and j["items"][0]["tautan"]["supplier_id"] == SUP_B
    assert c.get(f"{base}/bukti-supplier/{SUP_B}").json()["jumlah"] == 1
    assert c.get(f"{base}/supplier", params={"q": "ahm"}).json()["items"][0]["id"] == SUP_A
    assert c.get(f"{base}/transaksi", params={"tautan": "ngawur"}).status_code == 400
    assert c.delete(f"{base}/tautan/t1").status_code == 400                                                    # alasan wajib
    assert c.delete(f"{base}/tautan/t1", params={"alasan": "batal"}).status_code == 200
    assert c.get(f"{base}/bukti-supplier/{SUP_B}").json()["jumlah"] == 0
    assert len(c.get(f"{base}/tautan/riwayat/t1").json()["items"]) == 3


def test_pengembalian_dana_uang_masuk_bisa_ditautkan_ke_supplier_yang_sama(db):
    run(RT.tautkan(db, "t1", SUP_A)); run(RT.tautkan(db, "t4", SUP_A))             # bayar PT 3.000.000 dan CV 2.000.000
    run(db[RB.TXNS].insert_one({"id": "r1", "entitas": PT, "tanggal": "2026-11-10", "keterangan": "TRSF E-BANKING CR AHMAD TAUFDIQ PENGEMBALIAN DANA",
                                "debit": 0.0, "kredit": 500000.0, "saldo": None, "referensi": None, "sidik": "sr1", "berkas_sumber": "x.pdf", "baris_sumber": 9}))
    t = run(RT.tautkan(db, "r1", SUP_A))
    assert (t["arah"], t["nominal"]) == ("masuk", 500000.0)
    assert run(RT.tautkan(db, "t2", SUP_A))["arah"] == "masuk"                      # kredit biasa juga boleh: yang memutuskan manusia
    b = run(RT.bukti_supplier(db, SUP_A))
    pt = next(x for x in b["total_per_entitas"] if x["entitas"] == PT); cv = next(x for x in b["total_per_entitas"] if x["entitas"] == CV)
    assert (pt["keluar"], pt["masuk"], pt["bersih"]) == (3000000.0, 5500000.0, -2500000.0)
    assert (cv["keluar"], cv["masuk"], cv["bersih"]) == (2000000.0, 0.0, 2000000.0)   # PT dan CV tidak dicampur
    assert {i["arah"] for i in b["items"]} == {"keluar", "masuk"}


def test_pencarian_belum_ditautkan_mengikuti_jenis_transaksi(db):
    run(RT.tautkan(db, "t2", SUP_A))                                                  # t2 = kredit 5.000.000, sudah tertaut
    run(db[RB.TXNS].insert_one({"id": "r1", "entitas": PT, "tanggal": "2026-11-10", "keterangan": "CR PENGEMBALIAN", "debit": 0.0, "kredit": 100000.0,
                                "saldo": None, "referensi": None, "sidik": "sr1", "berkas_sumber": "x.pdf", "baris_sumber": 9}))
    masuk_belum = run(RB.cari_transaksi(db, {"tautan": "belum", "arah": "masuk"}))
    assert [x["id"] for x in masuk_belum["items"]] == ["r1"]                          # pengembalian yang belum ditautkan
    assert [x["id"] for x in run(RB.cari_transaksi(db, {"tautan": "sudah", "arah": "masuk"}))["items"]] == ["t2"]
