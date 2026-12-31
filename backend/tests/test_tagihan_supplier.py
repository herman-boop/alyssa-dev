"""Link tagihan supplier: supplier isi sendiri -> menunggu -> admin terima -> 1 pembelian. Tidak ada utang tanpa persetujuan."""
import os, sys, asyncio
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017"); os.environ.setdefault("DB_NAME", "test_tagihan")
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import pytest
pytest.importorskip("mongomock_motor"); pytest.importorskip("fastapi")
import tagihan_supplier as T
from test_pembelian import env  # noqa: F401  (fixture)

ISI = [{"tipe": "Hino box", "unit": "da 1234 xy", "asal": "Banjarmasin", "tujuan": "Banjarbaru", "harga": 350_000},
       {"tipe": "Canter HDX", "unit": "MHMFE74P5KK", "asal": "Banjarmasin", "tujuan": "Pangkuh", "harga": 2_800_000},
       {"tipe": "Minyak 100 liter", "harga": 1_800_000}]


def siap(c, sid):
    tok = c.post(f"/api/admin/suppliers/{sid}/link-tagihan", json={}).json()["token"]
    return tok, lambda key="kunci-0001", items=ISI, **k: c.post(f"/api/tagihan-supplier/{tok}", json={"key": key, "items": items, **k})


def test_alur_lengkap(env):
    c, db, sid = env
    tok, kirim = siap(c, sid)
    assert c.post(f"/api/admin/suppliers/{sid}/link-tagihan", json={}).json()["token"] == tok      # link tetap
    t = kirim().json()["tagihan"]
    assert t["total"] == 4_950_000 and t["status"] == "menunggu"
    assert t["items"][0]["nopol"] == "DA 1234 XY" and t["items"][1]["no_rangka"] == "MHMFE74P5KK"
    assert kirim().json()["sudah_ada"] is True
    assert c.get(f"/api/admin/suppliers/{sid}").json()["jobs"] == []                                # belum jadi utang
    m = c.get("/api/admin/suppliers/tagihan-masuk").json()["items"]
    assert [(x["supplier_id"], x["jumlah"], x["total"]) for x in m] == [(sid, 3, 4_950_000)]
    a = c.post(f"/api/admin/suppliers/{sid}/tagihan/{t['id']}/terima").json()
    b = c.post(f"/api/admin/suppliers/{sid}/tagihan/{t['id']}/terima").json()
    assert a["no_faktur"].startswith("FP01_") and b["no_faktur"] == a["no_faktur"]
    d = c.get(f"/api/admin/suppliers/{sid}").json()
    assert len(d["jobs"]) == 3 and d["grand_sisa"] == 4_950_000
    assert c.get("/api/admin/suppliers/tagihan-masuk").json()["items"] == []
    p = c.get(f"/api/tagihan-supplier/{tok}").json()
    assert p["riwayat"][0]["status"] == "diterima" and p["cepat"][0] == {"tipe": "Hino box", "asal": "Banjarmasin", "tujuan": "Banjarbaru", "harga": 350_000}
    assert c.post(f"/api/admin/suppliers/{sid}/tagihan/{t['id']}/tolak", json={}).status_code == 409
    kirim("kunci-0002", ISI[:1])
    assert c.get(f"/api/admin/suppliers/{sid}/tagihan").json()["items"][0]["pernah"] == ["DA 1234 XY"]


def test_terima_terputus_bisa_dilanjutkan(env):
    c, db, sid = env
    _, kirim = siap(c, sid); t = kirim().json()["tagihan"]
    asyncio.run(db.supplier_tagihan.update_one({"id": t["id"]}, {"$set": {"status": "diterima"}}))
    assert c.post(f"/api/admin/suppliers/{sid}/tagihan/{t['id']}/terima").json()["no_faktur"]
    assert len(c.get(f"/api/admin/suppliers/{sid}").json()["jobs"]) == 3


def test_tolak_ganti_link_dan_arsip(env):
    c, db, sid = env
    tok, kirim = siap(c, sid); t = kirim().json()["tagihan"]
    assert c.post(f"/api/admin/suppliers/{sid}/tagihan/{t['id']}/tolak", json={"alasan": "harga salah"}).json()["ok"]
    assert c.post(f"/api/admin/suppliers/{sid}/tagihan/{t['id']}/terima").status_code == 409
    assert c.get(f"/api/tagihan-supplier/{tok}").json()["riwayat"][0]["alasan"] == "harga salah"
    baru = c.post(f"/api/admin/suppliers/{sid}/link-tagihan", json={"ganti": True}).json()["token"]
    assert baru != tok and c.get(f"/api/tagihan-supplier/{tok}").status_code == 404
    asyncio.run(db.supplier_profiles.update_one({"id": sid}, {"$set": {"status": "archived"}}))
    assert c.get(f"/api/tagihan-supplier/{baru}").status_code == 404 and c.get("/api/tagihan-supplier/ngawur").status_code == 404


def test_isian_salah_dan_privasi(env):
    c, db, sid = env
    tok, kirim = siap(c, sid)
    for bad in ([], [{"tipe": "Hino", "harga": 350}], [{"tipe": "", "harga": 350_000}], [{"tipe": "x", "harga": "350000"}], [{"tipe": "x", "harga": -5}], [{"tipe": "x", "harga": 99_000}] * 51):
        assert kirim(items=bad).status_code == 400
    c.post(f"/api/admin/suppliers/{sid}/pembelian", json={"items": [{"vehicle_type": "Hilux", "nopol": "B 1 A", "asal_kota": "JKT", "tujuan_kota": "MKS", "total_harga": 7_000_000}]})
    p = c.get(f"/api/tagihan-supplier/{tok}").json()
    assert set(p) == {"nama", "cepat", "riwayat"} and p["cepat"] == [{"tipe": "Hilux", "asal": "JKT", "tujuan": "MKS", "harga": None}]


def test_batas_menunggu(env):
    c, db, sid = env
    _, kirim = siap(c, sid)
    assert all(kirim(f"kunci-{i:04d}").status_code == 200 for i in range(T.MAX_MENUNGGU))
    assert kirim("kunci-lebih").status_code == 429
