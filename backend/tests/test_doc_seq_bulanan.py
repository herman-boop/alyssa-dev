import pytest
from fastapi.testclient import TestClient
from mongomock_motor import AsyncMongoMockClient
import server


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setattr(server, "db", AsyncMongoMockClient()["t"])
    return TestClient(server.app)


def seq(c, **kw):
    r = c.post("/api/doc-seq", json={"type": "invoice", **kw})
    assert r.status_code == 200, r.text
    return r.json()["seq"]


def test_per_bulan_mulai_1_lagi(client):
    assert [seq(client, periode="2026-12") for _ in range(3)] == [1, 2, 3]
    assert seq(client, periode="2027-01") == 1       # ganti bulan -> mulai 01 lagi
    assert seq(client, periode="2026-12") == 4       # bulan lama lanjut, tidak ke-reset


def test_tanpa_periode_counter_lama_tidak_terganggu(client):
    assert seq(client) == 1 and seq(client) == 2
    assert seq(client, periode="2026-12") == 1


def test_periode_tidak_valid_ditolak(client):
    for bad in ("2026-13", "12-2026", "2026-1", "x"):
        assert client.post("/api/doc-seq", json={"type": "invoice", "periode": bad}).status_code == 400
