"""Input cepat halaman Supplier: nilai yang disimpan langsung jadi saran, urut paling sering lalu terbaru."""
import os, sys, asyncio
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import saran_supplier as S
from test_pembelian import env, beli  # noqa: F401


def test_urutan_dan_harga_terakhir():
    j = lambda u, a, b, h, t, **k: {"vehicle_type": u, "asal_kota": a, "tujuan_kota": b, "total_harga": h, "tanggal": t, **k}
    r = S.susun([{"id": "a", "nama": "HAIR CAB", "jobs": [j("Hilux", "Jakarta", "Makassar", 7, "2026-01-01"), j("HILUX", "jakarta", " Makassar ", 9, "2026-03-01", payments=[{"bank": "BCA", "tanggal": "2026-03-02"}]),
                                                          j("Avanza", "Bogor", "Medan", 5, "2026-05-01"), j("Brio", "", "", 0, "2026-01-05", catatan="solar")]},
                 {"id": "b", "nama": "SABAH", "no_hp": "081", "jobs": [j("Hilux", "Jakarta", "Makassar", 99, "2026-06-01")]}],
                [{"nama": "hair  cab", "no_hp": "082", "bank": "BCA", "no_rekening": "123"}])
    assert [x["v"] for x in r["unit"]] == ["Hilux", "Avanza", "Brio"] and r["unit"][0]["n"] == 3
    i = r["item"][0]
    assert (i["sid"], i["n"], i["harga"], i["asal"]) == ("a", 2, 9, "jakarta")                # harga terbaru, tidak tercampur supplier lain
    assert r["supplier"][0]["no_rekening"] == "123" and r["supplier"][0]["no_hp"] == "082" and r["supplier"][1]["no_hp"] == "081"
    assert r["bank"][0]["v"] == "BCA" and r["catatan"][0]["v"] == "solar"


def test_input_baru_langsung_jadi_saran(env):
    c, db, sid = env
    assert c.get("/api/admin/suppliers/saran").json()["item"] == []
    beli(c, sid, n=2, harga=1_500_000)
    r = c.get("/api/admin/suppliers/saran").json()
    assert r["item"][0]["v"] == "Hilux" and r["item"][0]["harga"] == 1_500_000 and {x["v"] for x in r["kota"]} == {"Jakarta", "Makassar"}
    asyncio.run(db.supplier_profiles.update_one({"id": sid}, {"$set": {"status": "archived"}}))
    assert c.get("/api/admin/suppliers/saran").json()["supplier"] == []
