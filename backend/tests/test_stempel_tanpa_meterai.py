"""Gambar bawaan TTD+stempel punya dua versi: dengan dan tanpa meterai. Menyimpan yang satu tidak mengubah yang lain."""
import os

os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test_stempel_tanpa_meterai")

from fastapi.testclient import TestClient
from mongomock_motor import AsyncMongoMockClient

import server

PNG = "data:image/png;base64,iVBORw0KGgo="


def test_dua_gambar_bawaan_terpisah(monkeypatch):
    monkeypatch.setattr(server, "db", AsyncMongoMockClient()["t"])
    server.app.dependency_overrides[server.require_admin_pin] = lambda: True
    try:
        c = TestClient(server.app)
        assert c.get("/api/admin/doc-stempel").json() == {"stempel": None, "tanpa_meterai": None}
        assert c.put("/api/admin/doc-stempel", json={"stempel": PNG}).status_code == 200
        assert c.put("/api/admin/doc-stempel", json={"stempel": "https://contoh.test/a.png", "tanpa_meterai": True}).status_code == 400
        assert c.put("/api/admin/doc-stempel", json={"stempel": PNG.replace("Ggo=", "GgoA"), "tanpa_meterai": True}).status_code == 200
        d = c.get("/api/admin/doc-stempel").json()
        assert d["stempel"] == PNG and d["tanpa_meterai"].endswith("GgoA")
        c.put("/api/admin/doc-stempel", json={"stempel": None})
        d = c.get("/api/admin/doc-stempel").json()
        assert d["stempel"] is None and d["tanpa_meterai"].endswith("GgoA")
    finally:
        server.app.dependency_overrides.pop(server.require_admin_pin, None)
