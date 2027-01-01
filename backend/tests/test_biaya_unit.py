"""Biaya tambahan per unit dari PO: HPP atau potong jatah supplier, tidak dobel, kas ikut berkurang."""
import asyncio, os, sys
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017"); os.environ.setdefault("DB_NAME", "test_biaya_unit")
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import cashbank as K, server
from test_pembelian import env  # noqa: F401

run = asyncio.run


def siap(env):
    c, db, sid = env
    run(db.orders.insert_one({"order_id": "O1", "trip_id": "T1", "status": "ON_TRIP", "created_at": "2027-01-01T01:00:00", "customer_nama": "PT CONTOH", "customer_id": "C1", "entity_id": "pt-alyssa", "asal_kota": "KENDARI", "tujuan_kota": "MUSI BANYUASIN",
                              "units": [{"unit_id": "u1", "vehicle_type": "Pickup", "nopol": "DT 1 AB"}, {"unit_id": "u2", "vehicle_type": "Pickup", "nopol": "DT 2 AB"}]}))
    run(db.trips.insert_one({"trip_id": "T1", "order_id": "O1", "nama_driver": "BUDI", "legs": [{"tipe": "Kapal RoRo"}]}))
    run(db.supplier_profiles.update_one({"id": sid}, {"$push": {"jobs": {"id": "J1", "nopol": "DT 1 AB", "total_harga": 5_000_000, "tanggal": "2027-01-01", "payments": []}}}))
    a = run(K.create_account(db, "BCA PT", "bank", 0))["id"]
    run(K.buka_buku(db, [{"id": a, "saldo": "10000000"}], "2027-01-01", server.today_wib()))
    run(db.app_settings.insert_one({"key": "buku_besar", "aktif": True, "akun_id": a}))
    def kirim(key="kunci-0001", **k):
        return c.post("/api/admin/kas/biaya-unit", data={"key": key, "order_id": "O1", "unit_id": "u1", "kepada": "BUDI", "nominal": "300.000", "catatan": "Uang makan", "tanggal": server.today_wib(), **k})
    jobs = lambda i: run(db.supplier_profiles.find_one({"id": i}))["jobs"]
    saldo = lambda: run(K.list_accounts(db))["items"][0]["saldo"]
    return c, db, sid, kirim, jobs, saldo


def test_unit_dari_po_lengkap(env):
    c, db, sid, kirim, jobs, saldo = siap(env)
    u = c.get("/api/admin/kas/biaya-unit").json()["unit"]
    assert [x["nopol"] for x in u] == ["DT 1 AB", "DT 2 AB"] and u[0]["driver"] == "BUDI" and u[0]["tujuan"] == "MUSI BANYUASIN"
    assert [(t["job_id"], t["sisa"]) for t in u[0]["tagihan"]] == [("J1", 5_000_000)] and u[1]["tagihan"] == []


def test_tambahan_jadi_hpp_sekali_dan_kas_turun(env):
    c, db, sid, kirim, jobs, saldo = siap(env)
    r = kirim().json()
    assert kirim().json()["sudah_ada"] and r["supplier"] == "BUDI"
    j = jobs(r["supplier_id"])
    assert len(j) == 1 and (j[0]["total_harga"], j[0]["payments"][0]["amount"], j[0]["nopol"], j[0]["order_id"]) == (300_000, 300_000, "DT 1 AB", "O1")
    assert not jobs(sid)[0]["payments"] and saldo() == 9_700_000
    hpp = {a["nama"]: a["debit"] for a in c.get("/api/admin/kas/buku-besar").json()["akun"] if a["kelompok"] == "hpp"}
    assert hpp["HPP Kapal Laut"] == 5_300_000
    assert c.get("/api/admin/suppliers/saran").json()["item"] == []                 # 300 ribu tidak jadi saran harga deal


def test_jatah_mengurangi_hutang_tanpa_hpp_baru(env):
    c, db, sid, kirim, jobs, saldo = siap(env)
    assert kirim(cara="jatah", job_id="J1", nominal="6000000").status_code == 400   # melebihi sisa
    assert kirim(cara="jatah", job_id="LAIN").status_code == 400
    assert kirim(cara="jatah", job_id="J1").json()["supplier_id"] == sid and saldo() == 9_700_000
    assert jobs(sid)[0]["total_harga"] == 5_000_000 and jobs(sid)[0]["payments"][0]["catatan"] == "Ditransfer langsung ke BUDI, Uang makan"
    assert c.get("/api/admin/kas/biaya-unit").json()["unit"][0]["tagihan"][0]["sisa"] == 4_700_000
    assert run(db.supplier_profiles.count_documents({})) == 1


def test_isian_salah(env):
    c, db, sid, kirim, jobs, saldo = siap(env)
    for k in ({"nominal": "300"}, {"kepada": " "}, {"cara": "ngawur"}, {"key": "x"}):
        assert kirim(**k).status_code == 400
    assert kirim(unit_id="zz").status_code == 404 and saldo() == 10_000_000
