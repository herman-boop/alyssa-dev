import os, sys, asyncio
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017"); os.environ.setdefault("DB_NAME", "test_docseq")
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import pytest
from fastapi.testclient import TestClient
from mongomock_motor import AsyncMongoMockClient
import server


@pytest.fixture
def env(monkeypatch):
    db = AsyncMongoMockClient()["t"]
    monkeypatch.setattr(server, "db", db)
    return TestClient(server.app), db


def seq(c, pel="PT A", per="2026-12", t="invoice"):
    r = c.post("/api/doc-seq", json={"type": t, "periode": per, "pelanggan": pel})
    assert r.status_code == 200, r.text
    return r.json()["seq"]


def test_tiap_pelanggan_mulai_dari_1(env):
    c, _ = env
    assert [seq(c, "PT KAGUM GAYA MOTOR") for _ in range(3)] == [1, 2, 3]
    assert seq(c, "PT GLICO INDONESIA") == 1          # pelanggan lain mulai 01 sendiri
    assert seq(c, "PT KAGUM GAYA MOTOR") == 4


def test_ganti_bulan_mulai_1_lagi(env):
    c, _ = env
    assert seq(c, "PT A") == 1 and seq(c, "PT A") == 2
    assert seq(c, "PT A", per="2027-01") == 1
    assert seq(c, "PT A") == 3


def test_nama_diseragamkan(env):
    c, _ = env
    assert seq(c, "PT. Kagum  Gaya Motor") == 1
    assert seq(c, "kagum gaya motor") == 2


def test_tidak_kembar_dengan_invoice_yang_sudah_tercatat(env):
    c, db = env
    asyncio.run(db.doc_history.insert_many([
        {"jenis": "invoice", "customer": "PT KAGUM GAYA MOTOR", "no_dokumen": "INV01_18122026_2026"},
        {"jenis": "invoice", "customer": "PT KAGUM GAYA MOTOR", "no_dokumen": "INV0300_08122026_2026"},  # format lama, diabaikan
        {"jenis": "invoice", "customer": "PT LAIN", "no_dokumen": "INV07_18122026_2026"},
        {"jenis": "invoice", "customer": "PT KAGUM GAYA MOTOR", "no_dokumen": "INV09_18112026_2026"},   # bulan lain
    ]))
    assert seq(c, "PT KAGUM GAYA MOTOR") == 2


def test_tanpa_periode_counter_lama(env):
    c, _ = env
    r = lambda: c.post("/api/doc-seq", json={"type": "penawaran"}).json()["seq"]
    assert r() == 1 and r() == 2


def test_periode_tidak_valid_ditolak(env):
    c, _ = env
    for bad in ("2026-13", "12-2026", "2026-1", "x"):
        assert c.post("/api/doc-seq", json={"type": "invoice", "periode": bad}).status_code == 400
