"""Buka buku: saldo mulai dari angka nyata, mutasi lama jadi arsip (tidak hilang), dan bisa dibatalkan persis seperti semula."""
import asyncio, os, sys
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017"); os.environ.setdefault("DB_NAME", "test_buku")
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import pytest
pytest.importorskip("mongomock_motor"); pytest.importorskip("fastapi")
import cashbank as K, dana, expenses, server
from test_pembelian import env, beli  # noqa: F401

run = asyncio.run
T = "2027-01-02"


async def siap(db):
    a = (await K.create_account(db, "BCA PT", "bank", 1_000_000))["id"]
    h = (await K.create_account(db, "Hermansa", "bank", 0))["id"]
    await K.add_txn(db, a, "masuk", 9_000_000, "2026-12-20", "lama", T)
    await K.add_txn(db, a, "keluar", 200_000, "2027-01-01", "baru", T)
    return a, h


def saldo(db, i):
    return next(x for x in run(K.list_accounts(db))["items"] if x["id"] == i)["saldo"]


def test_buka_dan_batal(env):
    c, db, sid = env
    a, h = run(siap(db))
    assert saldo(db, a) == 9_800_000
    run(K.buka_buku(db, [{"id": a, "saldo": "50.000.000"}, {"id": h, "saldo": 3_000_000, "pribadi": True}], "2027-01-01", T))
    assert saldo(db, a) == 49_800_000
    r = run(K.list_accounts(db))
    assert r["total_perusahaan"] == 49_800_000 and r["total_pribadi"] == 3_000_000
    t = run(K.list_txns(db, a)); ar = run(K.list_txns(db, a, arsip=True))
    assert [x["keterangan"] for x in t["items"]] == ["baru"] and t["jumlah_arsip"] == 1 and t["saldo"] == 49_800_000
    assert [x["keterangan"] for x in ar["items"]] == ["lama"] and ar["saldo"] == 10_000_000
    run(K.add_txn(db, a, "masuk", 777, "2026-12-30", "susulan tahun lalu", T))
    assert saldo(db, a) == 49_800_000                                            # tanggal lama tidak mengubah buku baru
    with pytest.raises(ValueError):
        run(K.set_saldo_awal(db, a, 1, "x"))
    run(K.batal_buku(db, a))
    assert saldo(db, a) == 9_800_777


def test_validasi_tidak_setengah_jalan(env):
    c, db, sid = env
    a, h = run(siap(db))
    for isi, tgl in (([{"id": a, "saldo": 5}, {"id": "ngawur", "saldo": 1}], "2027-01-01"), ([{"id": a, "saldo": 5}, {"id": h, "saldo": "-"}], "2027-01-01"),
                     ([{"id": a, "saldo": 5}], "2027-09-01"), ([{"id": a, "saldo": ""}], "2027-01-01")):
        with pytest.raises((ValueError, KeyError)):
            run(K.buka_buku(db, isi, tgl, T))
    assert saldo(db, a) == 9_800_000


def test_laporan_dana_sejak_buka_buku(env):
    c, db, sid = env
    a, h = run(siap(db))
    run(K.buka_buku(db, [{"id": a, "saldo": 50_000_000}], "2027-01-01", T))
    run(dana.investor_masuk(db, a, "Investor A", "1000000", "2027-01-01", "", None, T))
    x = run(dana.laporan(db, "2027-01-01", "2027-01-31"))["akun"][0]
    assert (x["saldo_awal"], x["saldo_akhir"]) == (50_000_000, 50_800_000)
    run(dana.investor_masuk(db, a, "Investor B", "500000", "2026-12-21", "", None, T))
    y = run(dana.laporan(db, "2026-12-01", "2026-12-31"))["akun"][0]
    assert (y["saldo_awal"], y["saldo_akhir"]) == (1_000_000, 10_500_000)        # laporan 2026 tetap angka lama


def test_endpoint_password_dan_posisi(env, monkeypatch):
    c, db, sid = env
    a, h = run(siap(db)); beli(c, sid, n=2, harga=10_000_000)
    isi = {"akun": [{"id": a, "saldo": 50_000_000}], "tanggal": "2026-12-01", "password": "x"}
    assert c.post("/api/admin/kas/buka-buku", json=isi).status_code == 400       # password ACC Dana belum diatur
    async def ok(*_): return None
    monkeypatch.setattr(server, "_dana_pw_cek", ok)
    assert c.post("/api/admin/kas/buka-buku", json=isi).json()["akun"] == 1
    p = c.get("/api/admin/kas/posisi").json()
    assert p["hutang_supplier"] == 20_000_000 and p["pokok_investor"] == 0 and p["bebas"] == p["kas"] - 20_000_000 and p["awal"]["rincian_hutang"][0]["sisa"] == 20_000_000
    run(dana.investor_masuk(db, a, "Investor A", "30000000", "2026-12-08", "", None, T, jenis="pinjaman"))
    q = c.get("/api/admin/kas/posisi").json()
    assert q["pokok_investor"] == 30_000_000 and q["bebas"] == q["kas"] - 50_000_000      # pinjaman lama tetap tercatat setelah buka buku


def test_kategori_hanya_sekali(env):
    c, db, sid = env
    run(expenses.seed_categories(db)); run(expenses.tambah_kategori_2027(db))
    k = {x["nama"]: x["id"] for x in run(expenses.list_categories(db))}
    assert set(expenses.KATEGORI_2027) <= set(k) and "Listrik" in k
    run(expenses.update_category(db, k["Biaya Kantor"], aktif=False)); run(expenses.tambah_kategori_2027(db))
    assert "Biaya Kantor" not in {x["nama"] for x in run(expenses.list_categories(db))}
