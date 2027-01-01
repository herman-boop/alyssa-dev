"""Lunas satu tombol: melunasi sisa, tidak dobel, yang dibayar sebelum buka buku tidak memotong saldo, dan bisa dibatalkan."""
import asyncio, os, sys
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017"); os.environ.setdefault("DB_NAME", "test_lunas")
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import cashbank as K, server
from test_pembelian import env, beli  # noqa: F401

run = asyncio.run


def siap(env, kas="10000000"):
    c, db, sid = env
    a = run(K.create_account(db, "BCA PT", "bank", 0))["id"]
    run(K.buka_buku(db, [{"id": a, "saldo": kas}], "2027-01-01", "2027-01-01"))
    run(db.app_settings.insert_one({"key": "buku_besar", "aktif": True, "akun_id": a}))
    p = [beli(c, sid, n).json()["project_id"] for n in (2, 3)]
    lunas = lambda kapan, *ps: c.post("/api/admin/kas/lunas", json={"kapan": kapan, "items": [{"supplier_id": sid, "project_id": x} for x in ps]})
    sisa = lambda: {x["id"]: x["sisa"] for x in c.get("/api/admin/pembelian").json()["items"]}
    saldo = lambda: run(K.list_accounts(db))["items"][0]["saldo"]
    return c, db, sid, p, lunas, sisa, saldo


def test_hari_ini_memotong_saldo_sekali(env, monkeypatch):
    monkeypatch.setattr(server, "today_wib", lambda: "2027-01-05")
    c, db, sid, p, lunas, sisa, saldo = siap(env)
    r = lunas("hari_ini", p[0]).json()
    assert r["total"] == 2_000_000 and saldo() == 8_000_000 and sisa() == {p[0]: 0, p[1]: 3_000_000}
    assert lunas("hari_ini", p[0]).status_code == 400 and saldo() == 8_000_000        # tertekan lagi
    x = c.get("/api/admin/kas/lunas").json()["items"]
    assert len(x) == 1 and x[0]["total"] == 2_000_000 and len(x[0]["unit"]) == 2 and x[0]["no_faktur"].startswith("FP01_")
    u = f"/api/admin/kas/lunas/{sid}/{x[0]['batch_id']}"
    assert c.post(u + "/batal").status_code == 200 and saldo() == 10_000_000 and sisa()[p[0]] == 2_000_000
    assert c.post(u + "/batal").status_code == 404 and c.get("/api/admin/kas/lunas").json()["items"] == []


def test_sebelum_buka_buku_saldo_tetap(env, monkeypatch):
    monkeypatch.setattr(server, "today_wib", lambda: "2027-01-05")
    c, db, sid, p, lunas, sisa, saldo = siap(env, "1000000")
    e = lunas("hari_ini", *p)
    assert e.status_code == 400 and "Sebelum 2027" in e.json()["detail"] and sum(sisa().values()) == 5_000_000    # saldo tidak cukup, tidak ada yang tersimpan
    r = lunas("dulu", *p).json()
    assert r["tanggal"] == "2026-12-31" and len(r["batch"]) == 2 and saldo() == 1_000_000 and set(sisa().values()) == {0}
    b = r["batch"][0]
    u = f"/api/admin/kas/lunas/{sid}/{b['batch_id']}/cocok"
    assert c.post(u, json={"tanggal": "2099-01-01"}).status_code == 400
    assert c.post(u, json={"tanggal": "2026-12-20"}).status_code == 200 and len(c.get("/api/admin/kas/lunas").json()["items"]) == 1
    bb = c.get("/api/admin/kas/buku-besar").json()
    assert bb["seimbang"] and not any(a["kode"] == "2-100" for a in bb["akun"])       # hutang awal ikut bersih


def test_pembelian_baru_tidak_bisa_dibayar_dulu(env, monkeypatch):
    monkeypatch.setattr(server, "today_wib", lambda: "2027-01-05")
    c, db, sid, p, lunas, sisa, saldo = siap(env)
    d = run(db.supplier_profiles.find_one({"id": sid}))
    run(db.supplier_profiles.update_one({"id": sid}, {"$set": {"jobs": [{**j, "tanggal": "2027-01-02"} for j in d["jobs"]]}}))
    assert lunas("dulu", p[0]).status_code == 400 and lunas("kapan-kapan", p[0]).status_code == 400 and saldo() == 10_000_000


def test_invoice_pelanggan_lunas_batal_dan_cocok(env, monkeypatch):
    monkeypatch.setattr(server, "today_wib", lambda: "2027-01-05")
    c, db, sid, p, lunas, sisa, saldo = siap(env)
    for i in (1, 2):
        run(db.orders.insert_one({"order_id": f"O{i}", "status": "DELIVERED", "created_at": "2026-12-20T01:00:00", "customer_nama": "PT A", "units": [{"unit_id": "u", "nopol": f"B {i} A"}]}))
        run(db.doc_history.insert_one({"id": f"D{i}", "jenis": "invoice", "no_dokumen": f"INV0{i}", "customer": "PT A", "created_at": "2026-12-21T00:00:00", "order_ids": [f"O{i}"],
                                       "lines": [{"ket": f"B {i} A", "harga": 4_000_000, "qty": 1}], "meta": {}, **({"payments": [{"id": "dp", "amount": 1_000_000, "tanggal": "2026-12-22"}]} if i == 1 else {})}))
    bayar = lambda kapan, *ids: c.post("/api/admin/kas/lunas", json={"kapan": kapan, "invoice": list(ids)})
    r = bayar("hari_ini", "D1").json()
    assert r["total"] == 3_000_000 and saldo() == 13_000_000 and bayar("hari_ini", "D1").status_code == 400      # DP sudah dihitung, tidak dobel
    assert bayar("dulu", "D2").json()["tanggal"] == "2026-12-31" and saldo() == 13_000_000
    x = {i["no_faktur"]: i for i in c.get("/api/admin/kas/lunas").json()["items"]}
    assert set(x) == {"INV01", "INV02"} and x["INV01"]["masuk"]
    u = lambda n, a: f"/api/admin/kas/lunas/{x[n]['supplier_id']}/{x[n]['batch_id']}/{a}"
    assert c.post(u("INV01", "batal")).status_code == 200 and saldo() == 10_000_000
    assert c.post(u("INV02", "cocok"), json={"tanggal": "2026-12-28"}).status_code == 200 and c.get("/api/admin/kas/lunas").json()["items"] == []
    assert [b["id"] for b in c.get("/api/admin/belum-beres").json()["bayar"]] == ["D1"]
