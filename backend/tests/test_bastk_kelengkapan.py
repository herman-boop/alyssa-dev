"""BASTK: kelengkapan kendaraan dan bagian kerusakan tersimpan, tampil di halaman publik, dan tidak terhapus oleh simpan versi lama."""
import os, sys, asyncio
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017"); os.environ.setdefault("DB_NAME", "test_bastk_lengkap")
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import pytest
pytest.importorskip("mongomock_motor"); pytest.importorskip("fastapi")
from mongomock_motor import AsyncMongoMockClient
from fastapi.testclient import TestClient
import server


@pytest.fixture()
def c(monkeypatch):
    db = AsyncMongoMockClient()["t"]; monkeypatch.setattr(server, "db", db)
    loop = asyncio.new_event_loop(); loop.run_until_complete(db.trips.insert_one({"trip_id": "T1", "route": "A - B"}))
    yield TestClient(server.app)
    loop.close()


def publik(c): return c.get("/api/public/trips/T1").json()


def test_trip_lama_kosong(c):
    assert publik(c)["kelengkapan"] == []


def test_simpan_dan_saring(c):
    assert c.post("/api/trips/T1/bastk", json={"kelengkapan": ["stnk", "kunci_utama", "aneh", "stnk"]}).status_code == 200
    assert publik(c)["kelengkapan"] == ["kunci_utama", "stnk"]


def test_tidak_dikirim_tidak_berubah_dan_bisa_dikosongkan(c):
    c.post("/api/trips/T1/bastk", json={"kelengkapan": ["dongkrak"]}); c.post("/api/trips/T1/bastk", json={"catatan": "x"})
    assert publik(c)["kelengkapan"] == ["dongkrak"]
    c.post("/api/trips/T1/bastk", json={"kelengkapan": []}); assert publik(c)["kelengkapan"] == []


def test_bagian_kerusakan(c):
    c.post("/api/trips/T1/bastk", json={"damage_marks": [{"code": "B", "x": 1, "y": 2, "bagian": " Fender " + "a" * 90, "note": "tergores"}, {"code": "P", "x": 1, "y": 2, "bagian": None}]})
    a, b = publik(c)["damage_marks"]
    assert a["bagian"].startswith("Fender") and len(a["bagian"]) == 60 and a["note"] == "tergores" and "bagian" not in b
