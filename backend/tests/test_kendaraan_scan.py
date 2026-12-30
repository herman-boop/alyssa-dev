"""Foto mobil + STNK untuk Surat Pengantar Driver (AI dimock, tanpa jaringan)."""
import json, os, sys, asyncio
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017"); os.environ.setdefault("DB_NAME", "test_kendaraan")
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import pytest
import kendaraan_scan as ks


class R:
    status_code = 200
    def __init__(self, d): self.d = d
    def json(self): return {"content": [{"type": "text", "text": json.dumps(self.d)}]}


def baca(jenis, d, cek=None):
    def post(url, **k):
        if cek: cek(k["json"]["messages"][0]["content"][1]["text"])
        return R(d)
    return ks.baca(b"x", "image/jpeg", jenis, "k", "m", post)


def test_mobil_dan_stnk():
    r = baca("mobil", {"ada": True, "box": [0.1, 0.2, 0.7, 0.6], "nopol": "b9123xyz", "sudut": [[0, 0], [1, 0], [1, 1], [0, 1]]}, lambda t: t.index("kendaraan utama"))
    assert r == {"ada": True, "nopol": "B 9123 XYZ", "box": [0.1, 0.2, 0.7, 0.6], "sudut": None}
    r = baca("stnk", {"ada": True, "sudut": [[0.1, 0.1], [0.9, 0.1], [0.9, 0.8], [0.1, 0.8]], "nopol": "B 9123 XY?"}, lambda t: t.index("STNK"))
    assert r["sudut"][2] == [0.9, 0.8] and r["box"] is None and r["nopol"] == "B 9123 XY"


@pytest.mark.parametrize("d", [{}, {"ada": False, "box": [0, 0, 1, 1], "nopol": "B 1 A"}, {"ada": "true"}])
def test_tidak_ada_atau_rusak(d):
    assert baca("mobil", d) == {"ada": False, "nopol": "", "box": None, "sudut": None}


def test_kotak_dan_nopol_aneh_dibuang():
    assert baca("mobil", {"ada": True, "box": [0.5, 0.5, 0.01, 0.01], "nopol": "tidak terbaca"})["box"] is None
    assert ks.nopol("12345") == "" and ks.nopol("DD 1 A") == "DD 1 A"


@pytest.fixture()
def env(monkeypatch):
    pytest.importorskip("mongomock_motor")
    from mongomock_motor import AsyncMongoMockClient
    from fastapi.testclient import TestClient
    import server
    db = AsyncMongoMockClient()["t"]; monkeypatch.setattr(server, "db", db); monkeypatch.setattr(server, "_save_upload", lambda i, sub, f, a: f"/x/{sub}.jpg")
    loop = asyncio.new_event_loop(); loop.run_until_complete(db.drivers.insert_one({"driver_id": "D1", "nama": "BUDI", "foto_sim": "/s.jpg"}))
    yield TestClient(server.app), server, monkeypatch
    loop.close()


def test_simpan_foto_dan_nopol(env):
    c, *_ = env
    for s in ("mobil", "stnk"):
        assert c.post(f"/api/admin/drivers/D1/foto/{s}", files={"foto": ("a.jpg", b"x", "image/jpeg")}).status_code == 200
    assert c.patch("/api/admin/drivers/D1/nopol", json={"nopol_mobil": " b 9123  xyz "}).json()["nopol_mobil"] == "B 9123 XYZ"
    c.patch("/api/admin/drivers/D1", json={"nama": "BUDI"})   # edit data driver tidak menghapus foto / nopol
    d = c.get("/api/admin/drivers/D1").json()
    assert (d["foto_mobil"], d["foto_stnk"], d["foto_sim"], d["nopol_mobil"]) == ("/x/driver-mobil.jpg", "/x/driver-stnk.jpg", "/s.jpg", "B 9123 XYZ")
    assert c.post("/api/admin/drivers/D1/foto/lain", files={"foto": ("a.jpg", b"x", "image/jpeg")}).status_code == 400
    assert c.post("/api/driver-register/D1/foto/stnk", files={"foto": ("a.jpg", b"x", "image/jpeg")}).status_code == 400   # form publik tidak ikut
    assert c.patch("/api/admin/drivers/X/nopol", json={"nopol_mobil": "B"}).status_code == 404


def test_endpoint_scan(env):
    c, server, mp = env
    f = {"foto": ("a.jpg", b"x", "image/jpeg")}
    mp.setattr(server, "ANTHROPIC_API_KEY", ""); assert c.post("/api/admin/drivers/scan-kendaraan/stnk", files=f).status_code == 503
    mp.setattr(server, "ANTHROPIC_API_KEY", "k"); mp.setattr(server._requests, "post", lambda *a, **k: R({"ada": True, "box": [0, 0, 1, 1], "nopol": "B 1 A"}))
    assert c.post("/api/admin/drivers/scan-kendaraan/mobil", files=f).json()["nopol"] == "B 1 A"
    assert c.post("/api/admin/drivers/scan-kendaraan/ktp", files=f).status_code == 400
    assert c.post("/api/admin/drivers/scan-kendaraan/mobil", files={"foto": ("a.pdf", b"x", "application/pdf")}).status_code == 400


def test_nomor_surat(env):
    c, server, mp = env
    n = lambda d="D1": c.post(f"/api/admin/drivers/{d}/surat-nomor")
    mp.setattr(server, "today_wib", lambda: "2026-12-30")
    c.post("/api/admin/drivers", json={"nama": "ANI"}); lain = [d["driver_id"] for d in c.get("/api/admin/drivers").json()["items"] if d["nama"] == "ANI"][0]
    assert n().json()["nomor"] == "SPD/AL/2026/0001" == n().json()["nomor"]      # cetak ulang hari yang sama
    assert n(lain).json()["nomor"] == "SPD/AL/2026/0002"
    mp.setattr(server, "today_wib", lambda: "2026-12-31"); assert n().json()["nomor"] == "SPD/AL/2026/0003"
    mp.setattr(server, "today_wib", lambda: "2027-01-01"); assert n().json()["nomor"] == "SPD/AL/2027/0001"
    assert n("X").status_code == 404
