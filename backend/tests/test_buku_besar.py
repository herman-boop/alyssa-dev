"""Buku Besar: seimbang, labanya sama dengan Laba Rugi, kas sama dengan Kas & Bank, dan tidak ada uang yang terhitung dua kali."""
import asyncio, os, sys
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017"); os.environ.setdefault("DB_NAME", "test_bb")
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import pytest
import buku_besar as B, cashbank as K, dana, investor_loan, server
from test_pembelian import env  # noqa: F401

run = asyncio.run
T = "2027-01-20"


@pytest.fixture()
def bb(env, monkeypatch):
    c, db, sid = env
    async def pw(*a): return None
    monkeypatch.setattr(server, "_dana_pw_cek", pw); monkeypatch.setattr(server, "today_wib", lambda: T)
    bca, bri, her = (run(K.create_account(db, n, "bank", 0))["id"] for n in ("BCA PT", "BRI PT", "Hermansyah"))
    run(dana.investor_masuk(db, bri, "Investor A", "100000000", "2026-12-08", "", None, T, jenis="pinjaman"))
    beli(c, sid, "2026-12-15", 4_000_000, "B 9 OLD")
    run(K.buka_buku(db, [{"id": bca, "saldo": 60_000_000}, {"id": bri, "saldo": 25_000_000}, {"id": her, "saldo": 0, "pribadi": True}], "2027-01-01", T))
    for i, (nopol, tipe) in enumerate((("B 1 AA", "Kapal RoRo"), ("B 2 BB", "Towing"), ("B 3 CC", None))):
        run(db.orders.insert_one({"order_id": f"O{i}", "nopol": nopol, "created_at": "2027-01-05T01:00:00", "customer_nama": "PT X", "entity_id": "pt-alyssa"}))
        run(db.trips.insert_one({"trip_id": f"T{i}", "order_id": f"O{i}", "nopol": nopol, "legs": [{"tipe": "Self Drive"}, {"tipe": tipe}] if tipe else [], "finance": {"invoice_total": 10_000_000}}))
    c.post("/api/admin/kas/buku-besar/setelan", json={"aktif": True, "akun_id": bca, "piutang_awal": "600.000.000", "password": "x"})
    def lihat(**p):
        B._TERAKHIR["t"] = -99
        return c.get("/api/admin/kas/buku-besar", params=p).json()
    return c, db, sid, bca, bri, her, lihat


def beli(c, sid, tgl, harga, nopol, **k):
    return c.post(f"/api/admin/suppliers/{sid}/pembelian", json={"tanggal": tgl, "items": [{"vehicle_type": "Hilux", "nopol": nopol, "asal_kota": "A", "tujuan_kota": "B", "total_harga": harga}], **k}).json()["job_ids"][0]


def bayar(c, sid, jid, n, tgl="2027-01-10", metode="Transfer"):
    return c.post(f"/api/admin/suppliers/{sid}/pay-batch", data={"job_ids": jid, "amount": n, "tanggal": tgl, "metode": metode}).json()


def akhir(r, k): return next((a["akhir"] for a in r["akun"] if a["kode"] == k), 0)


def cocok(c, r):
    """Syarat yang harus selalu benar."""
    assert r["seimbang"] and sum(a["akhir"] for a in r["akun"]) == 0
    lr = c.get("/api/admin/reports/laba-rugi", params={"date_from": "2027-01-01"}).json()["grand_total"]
    assert r["ringkas"]["laba_bersih"] == lr["laba_bersih"] and r["ringkas"]["hpp"] == lr["hpp"]
    for a in c.get("/api/admin/kas/accounts").json()["items"]:
        if not a.get("pribadi"):
            assert akhir(r, f"K:{a['id']}") == a["saldo"], a["nama"]


def test_posisi_awal_dan_produk(bb):
    c, db, sid, bca, bri, her, lihat = bb
    r = lihat(); cocok(c, r)
    assert akhir(r, "2-100") == -4_000_000 and akhir(r, "2-200") == -100_000_000 and akhir(r, "1-200") == 630_000_000
    assert {p["nama"]: p["pendapatan"] for p in r["produk"]} == {"Kapal Laut": 10_000_000, "Self Drive": 10_000_000, "Belum ditentukan": 10_000_000}
    assert f"K:{her}" not in {a["kode"] for a in r["akun"]}


def test_semua_transaksi_otomatis(bb):
    c, db, sid, bca, bri, her, lihat = bb
    j1 = beli(c, sid, "2027-01-06", 6_000_000, "B 1 AA", ppn_enabled=True, pph23_enabled=True); j2 = beli(c, sid, "2027-01-06", 3_000_000, "b2bb")
    bayar(c, sid, j1, 6_000_000); bayar(c, sid, j2, 1_000_000, metode="Tunai")
    e = c.post("/api/admin/expenses", json={"entity_id": "pt-alyssa", "nominal": 500_000, "tanggal": "2027-01-07", "kategori": "Biaya Kantor", "metode": "Transfer"}).json()
    c.post("/api/admin/expenses", json={"entity_id": "cv-alyssa-trans", "nominal": 999, "tanggal": "2027-01-07", "kategori": "Biaya Kantor"})
    run(db.doc_history.insert_one({"id": "D1", "jenis": "invoice", "no_dokumen": "INV1", "customer": "PT X", "order_ids": ["O0"]}))
    c.post("/api/admin/doc-history/D1/payments", json={"amount": 10_000_000, "tanggal": "2027-01-09"})
    c.post("/api/admin/trips/T0/finance/payments", data={"amount": 10_000_000, "tanggal": "2027-01-09"})      # pembayaran yang sama dicatat di dua tempat
    lid = run(investor_loan.list_loans(db, T))[0]["id"]; run(investor_loan.bayar_imbal(db, lid, "2027-01", bri, "2027-01-08", T)) 
    r = lihat()
    assert r["seimbang"] and r["ringkas"]["investor"] > 0 and r["ringkas"]["biaya"] == 500_000
    assert {p["nama"]: p["hpp"] for p in r["produk"]} == {"Kapal Laut": 6_000_000, "Self Drive": 3_000_000, "Belum ditentukan": 0}
    dibayar = bayar_total = 6_000_000 + 66_000 - 120_000
    assert akhir(r, f"K:{bca}") == 60_000_000 - dibayar - 500_000 + 10_000_000
    assert akhir(r, "2-100") == -4_000_000 - 2_000_000 and akhir(r, "1-200") == 620_000_000
    assert r["tanpa_rekening"] == 1 and akhir(r, "9-100") == -1_000_000                       # bayar tunai tapi belum ada akun kas
    n = len(run(B.muat(db))["txns"]); lihat(); assert len(run(B.muat(db))["txns"]) == n        # diulang tidak menambah
    run(K.create_account(db, "Kas Kecil", "kas", 1_000_000)); c.post(f"/api/admin/expenses/{e['id']}/void", json={"reason": "salah"})
    r = lihat()
    assert akhir(r, "9-100") == 0 and akhir(r, f"K:{bca}") == 60_000_000 - dibayar + 10_000_000


def test_laba_sama_dengan_laba_rugi(bb):
    c, db, sid, bca, bri, her, lihat = bb
    bayar(c, sid, beli(c, sid, "2027-01-06", 6_000_000, "B 1 AA"), 6_000_000)
    c.post("/api/admin/expenses", json={"entity_id": "pt-alyssa", "nominal": 500_000, "tanggal": "2027-01-07", "kategori": "Biaya Kantor"})
    cocok(c, lihat())


def test_link_keuangan_tidak_dobel(bb):
    c, db, sid, bca, bri, her, lihat = bb
    tok = c.post("/api/admin/kas/keuangan/link", json={}).json()["token"]
    for n, (j, k, a) in enumerate((("supplier", "HAIR", 5_000_000), ("kasbon", "Keuangan", 2_000_000), ("gaji", "Keuangan", 1_000_000))):
        i = c.post(f"/api/keuangan-link/{tok}/ajukan", data={"key": f"kunci-{n:04d}", "jenis": j, "kepada": k, "nominal": a}).json()["pengajuan"]["id"]
        c.post(f"/api/admin/kas/keuangan/{i}/setujui", json={"akun_id": bca}); c.post(f"/api/keuangan-link/{tok}/transfer/{i}")
    r = lihat(); cocok(c, r)
    assert akhir(r, f"K:{bca}") == 52_000_000 and akhir(r, "9-300") == 5_000_000 and akhir(r, "1-320") == 2_000_000 and r["ringkas"]["biaya"] == 1_000_000
    bayar(c, sid, beli(c, sid, "2027-01-18", 5_000_000, "B 7 G"), 5_000_000, "2027-01-19")
    r = lihat(); cocok(c, r)
    assert akhir(r, f"K:{bca}") == 52_000_000 and akhir(r, "9-300") == 0 and akhir(r, "9-100") == 0


def test_mati_berarti_kas_tidak_disentuh_dan_periode(bb):
    c, db, sid, bca, bri, her, lihat = bb
    c.post("/api/admin/kas/buku-besar/setelan", json={"aktif": False, "piutang_awal": 1, "password": "x"})
    bayar(c, sid, beli(c, sid, "2027-01-06", 6_000_000, "B 1 AA"), 6_000_000)
    r = lihat(); assert r["seimbang"] and akhir(r, f"K:{bca}") == 60_000_000 and akhir(r, "9-100") == -6_000_000
    run(K.transfer(db, bca, her, "2000000", "2027-01-11", "", T))
    x = lihat(dari="2027-01-11", akun=f"K:{bca}")
    assert x["seimbang"] and x["ringkas"]["hpp"] == 0 and x["rinci"]["baris"][-1]["saldo"] == 58_000_000 and akhir(x, "3-300") == 2_000_000
    assert c.post("/api/admin/kas/buku-besar/setelan", json={"kode": "5-100", "nama": "HPP Laut"}).json()["ok"]
    assert next(a for a in lihat()["akun"] if a["kode"] == "5-100")["nama"] == "HPP Laut"


def test_belum_buka_buku(env):
    c, db, sid = env
    B._TERAKHIR["t"] = -99
    assert c.get("/api/admin/kas/buku-besar").json()["mulai"] == ""


def test_mulai_satu_langkah(env, monkeypatch):
    c, db, sid = env
    async def pw(p, r):
        if p != "ok": raise server.HTTPException(403, "salah")
    monkeypatch.setattr(server, "_dana_pw_cek", pw); monkeypatch.setattr(server, "today_wib", lambda: T)
    bca, her = (run(K.create_account(db, n, "bank", 7))["id"] for n in ("BCA PT", "Hermansyah"))
    isi = {"tanggal": "2027-01-01", "operasional": bca, "piutang_awal": "600.000.000", "akun": [{"id": bca, "saldo": "60.067.978"}, {"id": her, "saldo": "0", "pribadi": True}]}
    assert c.post("/api/admin/kas/mulai", json={**isi, "password": "x"}).status_code == 403
    assert c.post("/api/admin/kas/mulai", json={**isi, "operasional": her, "password": "ok"}).status_code == 400
    assert run(db.app_settings.find_one(B.SETTING)) is None
    assert c.post("/api/admin/kas/mulai", json={**isi, "password": "ok"}).json()["kas"]["aktif"] is True
    assert c.post("/api/admin/kas/mulai", json={**isi, "password": "ok"}).status_code == 409
    B._TERAKHIR["t"] = -99
    r = c.get("/api/admin/kas/buku-besar").json(); cocok(c, r)
    assert akhir(r, f"K:{bca}") == 60_067_978 and akhir(r, "1-200") == 600_000_000 and c.get("/api/admin/kas/keuangan").json()["token"]
