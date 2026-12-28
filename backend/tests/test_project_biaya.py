"""Project: nilai kontrak, biaya per jenis, margin; soft delete; hak akses keuangan."""
import os
import sys

os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test_project")
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from mongomock_motor import AsyncMongoMockClient  # noqa: E402

import app_users  # noqa: E402
import project_biaya as pb  # noqa: E402
import server  # noqa: E402


@pytest.fixture()
def client(monkeypatch):
    monkeypatch.setattr(server, "db", AsyncMongoMockClient()["t"])
    return TestClient(server.app)


def test_angka_format_indonesia():
    assert pb._int("1.500.000") == 1500000
    assert pb._int("1.500.000,75") == 1500000
    assert pb._int("-5") == 0 and pb._int(None) == 0 and pb._int("abc") == 0


def test_hitung_margin():
    p = {"nilai_kontrak": 100_000_000, "biaya": [{"amount": 60_000_000}, {"amount": 15_000_000}]}
    h = pb.hitung(p)
    assert (h["total_biaya"], h["margin"], h["margin_pct"]) == (75_000_000, 25_000_000, 25.0)
    assert pb.hitung({"nilai_kontrak": 0, "biaya": [{"amount": 5}]})["margin_pct"] is None
    assert pb.hitung({"nilai_kontrak": 10, "biaya": [{"amount": 30}]})["margin"] == -20


def test_biaya_jenis_per_kategori():
    rows = pb.bersihkan_biaya("alat_berat", [
        {"jenis": "lowbed", "amount": "5.000.000"}, {"jenis": "towing", "amount": 1},
        {"jenis": "lain", "label": "Uang jalan", "amount": 2_000_000}, {"jenis": "dolly"}])
    assert [r["jenis"] for r in rows] == ["lowbed", "lain", "lain"]   # towing bukan alat berat → lain
    assert rows[0]["label"] == "Lowbed" and rows[1]["label"] == "Biaya Lain-lain" and rows[2]["label"] == "Uang jalan"


def test_crud_dan_soft_delete(client):
    h = {}
    r = client.post("/api/admin/projects", json={"nama": "Excavator Kendari", "pelanggan": "PT ANDALAN",
        "kategori": "alat_berat", "nilai_kontrak": "200.000.000",
        "biaya": [{"jenis": "kapal", "amount": 90_000_000}, {"jenis": "lowbed", "amount": 30_000_000}]}, headers=h)
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["id"].startswith("PRJ-") and d["hitung"]["margin"] == 80_000_000 and d["hitung"]["margin_pct"] == 40.0
    d["biaya"].append({"jenis": "dolly", "amount": 10_000_000})
    u = client.put(f"/api/admin/projects/{d['id']}", json=d, headers=h).json()
    assert u["hitung"]["total_biaya"] == 130_000_000
    assert client.get("/api/admin/projects", headers=h).json()["count"] == 1
    assert client.delete(f"/api/admin/projects/{d['id']}", headers=h).json()["ok"]
    assert client.get("/api/admin/projects", headers=h).json()["count"] == 0
    assert client.put(f"/api/admin/projects/{d['id']}", json=d, headers=h).status_code == 404


def test_validasi(client):
    assert client.post("/api/admin/projects", json={"nama": ""}).status_code == 400
    assert client.post("/api/admin/projects", json={"nama": "x", "kategori": "salah"}).status_code == 400
    assert client.post("/api/admin/projects", json={"nama": "x", "tanggal": "1/2/2026"}).status_code == 400


def test_project_data_keuangan():
    assert app_users.is_finance("/admin/projects") and app_users.is_finance("/admin/projects/PRJ-1")
