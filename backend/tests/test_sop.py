"""SOP: angka disimpan, tampil di Link Keuangan, dan hanya Direktur yang bisa mengubah."""
import os, sys
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017"); os.environ.setdefault("DB_NAME", "test_sop")
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import app_users, server
from test_pembelian import env  # noqa: F401


def test_sop(env, monkeypatch):
    c, db, _ = env
    peran = {"r": None}
    async def siapa(*a): return {"role": peran["r"]} if peran["r"] else None
    monkeypatch.setattr(server, "_kpi_caller", siapa)
    assert c.get("/api/admin/kas/sop").json()["gaji_direktur"] == 0
    assert c.post("/api/admin/kas/sop", json={"gaji_direktur": "2.000.000", "kali_potong": 4}).json()["gaji_direktur"] == 2_000_000
    tok = c.post("/api/admin/kas/keuangan/link", json={}).json()["token"]
    assert c.get(f"/api/keuangan-link/{tok}").json()["sop"]["kali_potong"] == 4
    peran["r"] = "keuangan"
    assert c.post("/api/admin/kas/sop", json={"gaji_direktur": 1}).status_code == 403
    assert not app_users.can("admin_ops_1", "GET", "/api/admin/kas/sop") and app_users.can("keuangan", "GET", "/api/admin/kas/sop")
