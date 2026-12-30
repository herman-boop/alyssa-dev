"""Unit yang sama tertagih di beberapa invoice: pengelompokan, pengaman arsip, dan pemulihan."""
import os, sys, asyncio
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017"); os.environ.setdefault("DB_NAME", "test_unit_dobel")
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import pytest
pytest.importorskip("mongomock_motor"); pytest.importorskip("fastapi")
from mongomock_motor import AsyncMongoMockClient
from fastapi.testclient import TestClient
import app_users, server, unit_dobel as ud

L = lambda n, rute="A–B", harga=300000: {"nama": "Jasa Pengiriman", "ket": f"Toyota Avanza B {1000 + n} DKS ({rute})<br>No. Rangka: MHKAA1BY0PK02{n:04d}", "qty": 1, "harga": harga}
D = lambda i, lines, t, cust="PT BRI MULTIFINANCE INDONESIA", pay=None: {"id": i, "jenis": "invoice", "no_dokumen": f"INV-{i}", "customer": cust, "created_at": t, "lines": lines, "payments": pay or [], "meta": {"stempel": "data:x"}}


@pytest.fixture()
def env(monkeypatch):
    db = AsyncMongoMockClient()["t"]; monkeypatch.setattr(server, "db", db)
    loop = asyncio.new_event_loop(); run = loop.run_until_complete
    run(db.doc_history.insert_many([
        D("300", [L(i, "JATINEGARA–TEBET") for i in range(15)], "2026-12-08T12"), D("303", [L(i) for i in range(15)], "2026-12-08T13"),
        D("301", [L(3)], "2026-12-08T12:30"), D("295", [L(i) for i in range(4)], "2026-12-05"),
        D("290", [L(1), L(99)], "2026-12-01"),                                   # punya unit lain: bukan dobel penuh
        D("280", [L(1, harga=900000)], "2026-08-01"),                            # unit sama, harga beda
        D("270", [L(1)], "2026-12-01", cust="PT LAIN"),
        D("A1", [L(50)], "2026-12-13", "PT ANDALAN"), D("A2", [L(50)], "2026-12-12", "PT. Andalan", [{"id": "p", "amount": 5}])]))
    yield TestClient(server.app), db, run
    loop.close()


grup = lambda c: {g["customer"]: g for g in c.get("/api/admin/doc-duplikat/unit").json()["groups"]}
ids = lambda db, run, kol="doc_history": {d["id"] for d in run(db[kol].find({}).to_list(99))}


def test_kelompok(env):
    g = grup(env[0]); bri = g["PT BRI MULTIFINANCE INDONESIA"]
    assert {i["id"] for i in bri["items"]} == {"300", "303", "301", "295"} and bri["saran"] == "303"
    x = {i["id"]: i for i in bri["items"]}
    assert set(x["303"]["cakup"]) == {"300", "301", "295"} and x["301"]["cakup"] == [] and x["303"]["subtotal"] == 4500000 and x["301"]["unit"] == ["B 1003 DKS"]
    assert g["PT ANDALAN"]["saran"] == "A2" and len(g) == 2          # yang sudah dibayar disarankan


def test_arsip_dan_pulihkan(env):
    c, db, run = env
    r = c.post("/api/admin/doc-duplikat/unit/arsipkan", json={"keep_id": "303", "ids": ["300", "301", "295", "303"]})
    assert r.json() == {"diarsipkan": 3, "dipertahankan": "INV-303"} and ids(db, run, ud.DELETED) == {"300", "301", "295"} and "303" in ids(db, run)
    assert "PT BRI MULTIFINANCE INDONESIA" not in grup(c)
    a = c.get("/api/admin/doc-duplikat/arsip").json()["items"]; assert len(a) == 3 and a[0]["dipertahankan_no"] == "INV-303"
    assert c.post("/api/admin/doc-duplikat/pulihkan", json={"id": "300"}).status_code == 200
    d = run(db.doc_history.find_one({"id": "300"}, {"_id": 0})); assert d == D("300", [L(i, "JATINEGARA–TEBET") for i in range(15)], "2026-12-08T12")
    assert c.post("/api/admin/doc-duplikat/pulihkan", json={"id": "300"}).status_code == 404


@pytest.mark.parametrize("keep,buang,kode", [("303", ["300", "290"], 400), ("303", ["280"], 400), ("301", ["300"], 400), ("A1", ["A2"], 400), ("303", ["270"], 400), ("303", ["303"], 400), ("303", ["X"], 404), ("X", ["300"], 404)])
def test_ditolak_tanpa_mengubah_apa_pun(env, keep, buang, kode):
    c, db, run = env; awal = ids(db, run)
    assert c.post("/api/admin/doc-duplikat/unit/arsipkan", json={"keep_id": keep, "ids": buang}).status_code == kode
    assert ids(db, run) == awal and not ids(db, run, ud.DELETED)


def test_hapus_histori_masuk_arsip(env):
    c, db, run = env
    assert c.delete("/api/admin/doc-history/A2").json()["ok"] and ids(db, run, ud.DELETED) == {"A2"}
    c.post("/api/admin/doc-duplikat/pulihkan", json={"id": "A2"}); assert run(db.doc_history.find_one({"id": "A2"}))["payments"] == [{"id": "p", "amount": 5}]
    assert c.delete("/api/admin/doc-history/ZZ").status_code == 404


def test_kunci_unit():
    k = lambda t, **o: ud.unit_baris({"ket": t, **o})[0]
    assert k("DAMKAR 2000 - 4000 CC MHMFE84ELTK005696 (X–Y)") == "MHMFE84ELTK005696" and k("Hilux DG 8973 SA (B–C)") == "DG8973SA"
    assert k("EXCAVATOR SWE210<br>No. Rangka: F00318") == "F00318" and k("+ Kawal — B 1 A", tambahan=True).startswith("T:")


def test_hak_akses():
    assert app_users.can("keuangan", "POST", "/api/admin/doc-duplikat/unit/arsipkan") and not app_users.can("admin_ops_1", "GET", "/api/admin/doc-duplikat/unit")
