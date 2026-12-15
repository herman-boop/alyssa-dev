"""Alamat detail pengambilan/tujuan di kartu PO: bisa diedit/dikosongkan dan ikut ke snapshot BASTK (trip.customer_data);
alamat yang isinya cuma nama kota lama dikosongkan saat kota diganti."""
import os, sys, asyncio
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017"); os.environ.setdefault("DB_NAME", "test_alamat_bastk")
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import pytest
pytest.importorskip("mongomock_motor"); pytest.importorskip("fastapi")
from mongomock_motor import AsyncMongoMockClient
from fastapi.testclient import TestClient
import server


@pytest.fixture()
def env(monkeypatch):
    db = AsyncMongoMockClient()["t"]
    monkeypatch.setattr(server, "db", db)
    loop = asyncio.new_event_loop(); run = loop.run_until_complete
    run(db.orders.insert_one({"order_id": "O1", "customer_nama": "PT RUNA", "asal_kota": "BALIKPAPAN KOTA", "asal_alamat": "BALIKPAPAN KOTA",
                              "tujuan_kota": "MUSI BANYU ASIN", "tujuan_alamat": "", "trip_id": "T1", "status": "DISPATCHED"}))
    run(db.orders.insert_one({"order_id": "O2", "customer_nama": "PT RUNA", "asal_kota": "BOGOR", "asal_alamat": "JL RAYA PAJAJARAN 10", "tujuan_kota": "X", "status": "NEW"}))
    run(db.trips.insert_one({"trip_id": "T1", "route": "BALIKPAPAN KOTA - MUSI BANYU ASIN",
                             "customer_data": {"nama": "PT RUNA", "alamat": "BALIKPAPAN KOTA", "penyerah_alamat": "BALIKPAPAN KOTA", "penerima_alamat": ""}}))
    yield TestClient(server.app), db, run
    loop.close()


def order(db, run, oid="O1"): return run(db.orders.find_one({"order_id": oid}, {"_id": 0}))
def cd(db, run): return run(db.trips.find_one({"trip_id": "T1"}, {"_id": 0}))["customer_data"]


def test_ganti_kota_mengosongkan_alamat_basi_dan_bastk_ikut(env):
    c, db, run = env
    r = c.patch("/api/admin/orders/O1", json={"asal_kota": "BOGOR", "tujuan_kota": "MUSI BANYU ASIN"})
    assert r.status_code == 200, r.text
    o = order(db, run)
    assert o["asal_kota"] == "BOGOR" and o["asal_alamat"] == ""
    assert cd(db, run)["penyerah_alamat"] == "" and cd(db, run)["alamat"] == ""      # "BALIKPAPAN KOTA" tidak lagi ikut ke BASTK
    assert run(db.trips.find_one({"trip_id": "T1"}))["route"] == "BOGOR - MUSI BANYU ASIN"


def test_simpan_rute_tanpa_ganti_kota_tidak_mengosongkan_alamat(env):
    c, db, run = env
    r = c.patch("/api/admin/orders/O1", json={"asal_kota": "balikpapan  kota", "tujuan_kota": "MUSI BANYU ASIN"})   # sama setelah dirapikan
    assert r.status_code == 200
    assert order(db, run)["asal_alamat"] == "BALIKPAPAN KOTA"
    assert cd(db, run)["penyerah_alamat"] == "BALIKPAPAN KOTA"


def test_alamat_sungguhan_tidak_dihapus_saat_ganti_kota(env):
    c, db, run = env
    assert c.patch("/api/admin/orders/O2", json={"asal_kota": "DEPOK", "tujuan_kota": "X"}).status_code == 200
    assert order(db, run, "O2")["asal_alamat"] == "JL RAYA PAJAJARAN 10"


def test_edit_alamat_manual_ikut_ke_bastk_dan_boleh_kosong(env):
    c, db, run = env
    r = c.patch("/api/admin/orders/O1", json={"asal_alamat": "  Jl.  Tegar Beriman  No 5, Cibinong ", "tujuan_alamat": "Desa Sungai Lilin"})
    assert r.status_code == 200, r.text
    o = order(db, run)
    assert o["asal_alamat"] == "Jl. Tegar Beriman No 5, Cibinong" and o["tujuan_alamat"] == "Desa Sungai Lilin"
    d = cd(db, run)
    assert d["penyerah_alamat"] == "Jl. Tegar Beriman No 5, Cibinong" and d["penerima_alamat"] == "Desa Sungai Lilin"
    assert d["alamat"] == "Desa Sungai Lilin"
    assert c.patch("/api/admin/orders/O1", json={"asal_alamat": ""}).status_code == 200
    assert order(db, run)["asal_alamat"] == "" and cd(db, run)["penyerah_alamat"] == ""


def test_ketikan_manual_di_halaman_bastk_tidak_ditimpa(env):
    c, db, run = env
    run(db.trips.update_one({"trip_id": "T1"}, {"$set": {"customer_data.penyerah_alamat": "GUDANG A, CIBINONG (diketik driver)"}}))
    assert c.patch("/api/admin/orders/O1", json={"asal_kota": "BOGOR", "tujuan_kota": "MUSI BANYU ASIN"}).status_code == 200
    assert order(db, run)["asal_alamat"] == ""                                    # alamat PO dibersihkan
    assert cd(db, run)["penyerah_alamat"] == "GUDANG A, CIBINONG (diketik driver)"  # isian manual BASTK utuh


def test_order_tanpa_trip_hanya_mengubah_order(env):
    c, db, run = env
    assert c.patch("/api/admin/orders/O2", json={"asal_alamat": "JL BARU 1"}).status_code == 200
    assert order(db, run, "O2")["asal_alamat"] == "JL BARU 1"
