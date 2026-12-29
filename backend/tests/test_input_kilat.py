"""Input Kilat: PO dari 3 isian, tanpa WhatsApp, tahan Enter dobel, peringatan nopol / rangka kembar, dan bisa dibatalkan."""
import os, sys, asyncio
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017"); os.environ.setdefault("DB_NAME", "test_kilat")
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import pytest
pytest.importorskip("mongomock_motor"); pytest.importorskip("fastapi")
from mongomock_motor import AsyncMongoMockClient
from fastapi.testclient import TestClient
import app_users, server


@pytest.fixture()
def env(monkeypatch):
    db = AsyncMongoMockClient()["t"]; monkeypatch.setattr(server, "db", db)
    wa = []
    async def kirim(*a, **k): wa.append(a)
    monkeypatch.setattr(server, "send_tracking_whatsapp", kirim)
    loop = asyncio.new_event_loop(); run = loop.run_until_complete
    run(db.contacts.insert_one({"id": "C1", "jenis": "pelanggan", "nama": "PT RUNA PERSADA", "no_hp": "0811"}))
    for i, t in enumerate(["MAKASSAR", "MAKASSAR", "MEDAN"]):
        run(db.orders.insert_one({"order_id": f"L{i}", "status": "NEW" if i else "DELIVERED", "customer_nama": "PT Runa Persada", "asal_kota": "Jakarta", "tujuan_kota": t,
                                  "nopol": f"B {i} AA", "units": [{"nopol": f"B {i} AA"}], "created_at": f"2026-01-0{i + 1}"}))
    yield TestClient(server.app), db, run, wa
    loop.close()


def body(**k):
    return {"kunci": "k1", "customer_nama": "pt runa persada", "customer_hp": "0811", "asal_kota": "jakarta", "tujuan_kota": "makassar",
            "units": [{"vehicle_type": "Mitsubishi Xpander", "nopol": "b 2345 bcd"}, {"vehicle_type": "Mitsubishi Xpander"}], **k}


def semua(db, run): return run(db.orders.find({"sumber": "input_kilat"}).to_list(99))


def test_saran(env):
    r = env[0].get("/api/admin/orders/kilat-saran").json()
    assert [(p["nama"], p["hp"], p["rute"]) for p in r["pelanggan"]] == [("PT RUNA PERSADA", "0811", [["JAKARTA", "MAKASSAR"], ["JAKARTA", "MEDAN"]])]
    assert r["kota"][:2] == ["JAKARTA", "MAKASSAR"]


def test_saran_unit_dan_tipe(env):
    c, db, run, _ = env
    c.post("/api/admin/orders/kilat", json=body(units=[{"vehicle_type": "Mitsubishi Xpander", "nopol": "B 2345 BCD", "warna": "PUTIH"}, {"vehicle_type": "Toyota Avanza"}]))
    r = c.get("/api/admin/orders/kilat-saran").json(); p = r["pelanggan"][0]
    assert p["unit"][0] == {"vehicle_type": "Mitsubishi Xpander", "tipe_model": "", "nopol": "B 2345 BCD", "no_rangka": "", "warna": "PUTIH", "rute": ["JAKARTA", "MAKASSAR"]}
    assert len(p["unit"]) == 4 and set(p["tipe"]) == set(r["tipe"]) == {"Mitsubishi Xpander", "Toyota Avanza"}
    c.post("/api/admin/orders/kilat/batal", json={"kunci": "k1"}); p = c.get("/api/admin/orders/kilat-saran").json()["pelanggan"][0]
    assert p["tipe"] == [] and p["jumlah"] == 3   # PO batal tidak jadi saran


def test_simpan_satu_po_per_unit_tanpa_wa(env):
    c, db, run, wa = env
    r = c.post("/api/admin/orders/kilat", json=body()); assert r.status_code == 200, r.text
    d = semua(db, run); assert len(d) == 2 and {x["order_id"] for x in d} == set(r.json()["order_ids"])
    assert d[0]["customer_nama"] == "PT RUNA PERSADA" and d[0]["nopol"] == "B 2345 BCD" and d[0]["asal_kota"] == "JAKARTA" and d[0]["status"] == "NEW" and d[0]["kondisi"] == ""
    assert wa == []
    assert {o["order_id"] for o in c.get("/api/admin/orders").json()["items"]} >= set(r.json()["order_ids"])


def test_enter_dobel_tidak_membuat_po_kedua(env):
    c, db, run, _ = env
    a = c.post("/api/admin/orders/kilat", json=body()).json(); b = c.post("/api/admin/orders/kilat", json=body()).json()
    assert a["order_ids"] == b["order_ids"] and b["sudah_ada"] and len(semua(db, run)) == 2


def test_kembar_diperingatkan_lalu_boleh(env):
    c, db, run, _ = env
    k = body(units=[{"nopol": "B1AA"}])
    r = c.post("/api/admin/orders/kilat", json=k); assert r.status_code == 409 and r.json()["detail"]["kembar"][0]["order_id"] == "L1" and not semua(db, run)
    assert c.post("/api/admin/orders/kilat", json={**k, "tetap_simpan": True}).status_code == 200
    assert c.post("/api/admin/orders/kilat", json=body(kunci="k2", units=[{"nopol": "B 0 AA"}])).status_code == 200   # PO lama sudah selesai
    assert c.post("/api/admin/orders/kilat", json=body(kunci="k3", units=[{"nopol": "D 1 X"}, {"nopol": "D1X"}])).status_code == 409


def test_batal_hanya_yang_belum_diproses(env):
    c, db, run, _ = env
    ids = c.post("/api/admin/orders/kilat", json=body()).json()["order_ids"]
    run(db.orders.update_one({"order_id": ids[0]}, {"$set": {"trip_id": "T1", "status": "DISPATCHED"}}))
    assert c.post("/api/admin/orders/kilat/batal", json={"kunci": "k1"}).json() == {"dibatalkan": 1}
    assert {x["order_id"]: x["status"] for x in semua(db, run)} == {ids[0]: "DISPATCHED", ids[1]: "CANCELLED"}
    assert c.post("/api/admin/orders/kilat/batal", json={"kunci": "k1"}).status_code == 409


@pytest.mark.parametrize("ubah", [{"customer_nama": " "}, {"tujuan_kota": ""}, {"units": []}, {"units": [{}]}, {"units": [{"vehicle_type": "Aneh"}]}, {"units": [{"nopol": "B 1 A"}] * 21}, {"kunci": ""}])
def test_ditolak(env, ubah):
    assert env[0].post("/api/admin/orders/kilat", json=body(**ubah)).status_code == 400 and not semua(env[1], env[2])


def test_hak_akses_staf():
    assert app_users.can("admin_ops_1", "POST", "/api/admin/orders/kilat") and not app_users.can("admin_ops_2", "POST", "/api/admin/orders/kilat")
