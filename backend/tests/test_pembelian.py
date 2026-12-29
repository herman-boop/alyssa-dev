"""Pembelian supplier per nomor: 1 simpan = 1 nomor FP berisi banyak unit, tidak tercampur, dan bisa dibayar per nomor."""
import os, sys, asyncio
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017"); os.environ.setdefault("DB_NAME", "test_pembelian")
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
    server.app.dependency_overrides[server.require_admin_pin] = lambda: True
    c = TestClient(server.app)
    sid = c.post("/api/admin/suppliers", json={"nama": "PT. PELAYARAN PUTRA SEJATI"}).json()["id"]
    yield c, db, sid
    server.app.dependency_overrides.pop(server.require_admin_pin, None)


def beli(c, sid, n=3, harga=1_000_000, **k):
    return c.post(f"/api/admin/suppliers/{sid}/pembelian", json={"tanggal": "2026-12-29", "items": [
        {"vehicle_type": "Hilux", "nopol": f"b {i} xy", "asal_kota": "Jakarta", "tujuan_kota": "Makassar", "total_harga": harga} for i in range(n)], **k})


def test_supplier_baru_masuk_kontak_sekali(env):
    c, db, sid = env
    c.post("/api/admin/suppliers", json={"nama": "pt pelayaran putra sejati"})
    ks = [k["nama"] for k in c.get("/api/admin/contacts?jenis=supplier").json()["items"]]
    assert ks == ["PT. PELAYARAN PUTRA SEJATI"]


def test_satu_simpan_satu_nomor_dan_tidak_tercampur(env):
    c, db, sid = env
    a, b = beli(c, sid, 3).json(), beli(c, sid, 2).json()
    assert a["no_faktur"].startswith("FP01_") and b["no_faktur"].startswith("FP02_")
    assert (a["jumlah_unit"], a["total"], b["jumlah_unit"]) == (3, 3_000_000, 2)
    # unit lepas (alur lama) tidak masuk ke nomor pembelian mana pun
    j = c.post(f"/api/admin/suppliers/{sid}/jobs", json={"nopol": "B 9 ZZ", "total_harga": 500}).json()
    assert j["project_id"] not in (a["project_id"], b["project_id"])
    it = {x["no_faktur"]: x for x in c.get("/api/admin/pembelian").json()["items"]}
    assert len(it[a["no_faktur"]]["units"]) == 3 and len(it[b["no_faktur"]]["units"]) == 2 and it[""]["total"] == 500
    assert it[a["no_faktur"]]["units"][0]["nopol"] == "B 0 XY"


def test_kunci_sama_tidak_dobel(env):
    c, db, sid = env
    a, b = beli(c, sid, 2, key="k1").json(), beli(c, sid, 2, key="k1").json()
    assert b["sudah_ada"] and b["no_faktur"] == a["no_faktur"] and b["job_ids"] == a["job_ids"]
    assert len(c.get(f"/api/admin/suppliers/{sid}").json()["jobs"]) == 2


def test_satu_baris_salah_tidak_ada_yang_tersimpan(env):
    c, db, sid = env
    r = c.post(f"/api/admin/suppliers/{sid}/pembelian", json={"items": [{"nopol": "B 1 A", "total_harga": 10}, {}, {"nopol": "B 2 A"}]})
    assert r.status_code == 400 and "Baris 3" in r.json()["detail"]
    assert c.get(f"/api/admin/suppliers/{sid}").json()["jobs"] == []
    assert beli(c, sid, 1).json()["no_faktur"].startswith("FP01_")      # nomor tidak terbuang


def test_bayar_per_nomor_hanya_melunasi_nomor_itu(env):
    c, db, sid = env
    a, b = beli(c, sid, 3).json(), beli(c, sid, 2).json()
    st = lambda: {x["no_faktur"]: (x["status"], x["dibayar"], x["sisa"]) for x in c.get("/api/admin/pembelian").json()["items"]}
    pay = lambda n: c.post(f"/api/admin/suppliers/{sid}/pay-batch", data={"job_ids": ",".join(a["job_ids"]), "amount": str(n)})
    assert pay(1_500_000).status_code == 200
    assert st()[a["no_faktur"]] == ("sebagian", 1_500_000, 1_500_000)
    assert pay(9_000_000).json()["sisa_nominal"] == 7_500_000
    assert st()[a["no_faktur"]] == ("lunas", 3_000_000, 0) and st()[b["no_faktur"]] == ("belum", 0, 2_000_000)


def test_pajak_dihitung_dari_net_transfer(env):
    c, db, sid = env
    assert beli(c, sid, 1, pph23_enabled=True, ppn_enabled=True).json()["total"] == 1_000_000 + 11_000 - 20_000


def test_upload_beberapa_invoice_satu_simpan_satu_nomor(env):
    c, db, sid = env
    row = lambda n, inv: {"vehicle_type": "Hilux", "nopol": n, "asal_kota": "Jakarta", "tujuan_kota": "Makassar", "harga_dasar": 1_000_000, "no_invoice": inv}
    kirim = lambda **k: c.post(f"/api/admin/suppliers/{sid}/import-invoice", json={"key": "imp-1", "nomor_baru": True, "no_invoice": "A-1", "source": {"nama": "a.pdf", "sha256": "aa"},
        "source_lain": [{"nama": "b.pdf", "sha256": "bb"}], "rows": [row("B 1 AA", "A-1"), row("B 2 BB", "B-7")], **k})
    r = kirim().json()
    assert r["no_faktur"].startswith("FP01_") and r["jumlah_unit"] == 2
    assert kirim().json()["no_faktur"] == r["no_faktur"]                         # tombol tertekan dua kali
    it = c.get("/api/admin/pembelian").json()["items"]
    assert len(it) == 1 and it[0]["no_invoice_supplier"] == "A-1, B-7" and it[0]["total"] == 2_000_000
    u = kirim(key="imp-2", rows=[row("B 3 CC", "B-7")], source={"nama": "b2.pdf", "sha256": "bb"}, source_lain=[])   # file kedua diunggah ulang
    assert u.status_code == 422 and "sudah pernah diimpor" in u.json()["detail"]["errors"][0]
    assert beli(c, sid, 1).json()["no_faktur"].startswith("FP02_")               # impor ditolak tidak membuang nomor
