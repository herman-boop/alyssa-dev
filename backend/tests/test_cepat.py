"""Kerja cepat: harga terisi dari riwayat, invoice langsung jadi pendapatan (sekali saja), dan antrean Belum beres."""
import asyncio, os, sys
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017"); os.environ.setdefault("DB_NAME", "test_cepat")
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import buku_besar as B, cepat as C
from test_buku_besar import bb, beli, cocok, akhir, run  # noqa: F401
from test_pembelian import env  # noqa: F401

O = {"order_id": "O9", "customer_nama": "PT. Runa Jaya", "asal_kota": "Jakarta", "tujuan_kota": "Makassar", "units": [{"unit_id": "u1", "vehicle_type": "Pickup", "tipe_model": "Hilux", "nopol": "B 1 XX"}, {"unit_id": "u2", "vehicle_type": "Sedan", "tipe_model": "Vios"}]}


def inv(i, harga, ket="Pickup Hilux B 1 XX (Jakarta–Makassar)", tgl="2027-01-06", ids=("O0",), **m):
    return {"id": i, "jenis": "invoice", "no_dokumen": i, "customer": "pt runa jaya", "created_at": tgl + "T01:00:00", "order_ids": list(ids), "lines": [{"ket": ket, "harga": harga, "qty": 1}], "meta": {"tanggalInvoice": tgl, "withTax": True, "withPph23": True, **m}}


def test_saran_harga_dan_pajak():
    lama, baru, balik = inv("I1", 5_000_000, tgl="2026-10-01"), inv("I2", 6_000_000, tgl="2026-12-01", jatuhTempo="2026-12-15", taxInclusive=True), inv("I3", 1, ket="Hilux (Makassar–Jakarta)", tgl="2026-12-20")
    r = C.saran_invoice(O, [lama, baru, {**baru, "id": "x", "customer": "PT LAIN", "lines": [{"ket": "Hilux (Jakarta–Makassar)", "harga": 9}]}], [{"customer": "PT RUNA JAYA", "no_dokumen": "P1", "created_at": "2026-11-01", "units": [{"rute": "Jakarta - Makassar", "tipe_kendaraan": "Vios", "harga_deal": 4_000_000}]}])
    assert r["unit"]["u1"]["harga"] == 6_000_000 and r["unit"]["u2"] == {"harga": 4_000_000, "tanggal": "2026-11-01", "sumber": "penawaran P1"}
    assert r["setelan"]["taxInclusive"] and r["setelan"]["tempo"] == 14
    assert C.saran_invoice(O, [balik])["unit"] == {} and C.saran_invoice({**O, "customer_nama": ""}, [baru])["unit"] == {}


def test_total_sama_dengan_layar():
    assert C.hitung([{"harga": 10_000_000, "ins_nilai": 200_000_000}], {"withTax": True, "withPph23": True}) == {"dpp": 10_000_000, "ppn": 110_000, "pph": 200_000, "premi": 300_000, "total": 10_210_000}
    assert C.hitung([{"harga": 1_011_000}], {"withTax": True, "taxInclusive": True})["dpp"] == 1_000_000


def test_invoice_jadi_pendapatan_sekali(bb):
    c, db, sid, bca, bri, her, lihat = bb
    run(db.trips.update_many({}, {"$set": {"finance": {}}})); run(db.trips.update_one({"trip_id": "T2"}, {"$set": {"finance": {"invoice_total": 7_000_000}}}))
    A = lambda i, n, h, **k: inv(i, h, ket=f"Hilux {n} (A–B)", **k)
    run(db.doc_history.insert_many([A("I1", "B 1 AA", 10_000_000), A("I1b", "B 1 AA", 10_000_000, tgl="2027-01-07"), A("I2", "B 2 BB", 4_000_000, ids=("O1",)), A("I3", "B 3 CC", 7_000_000, ids=("O2",)), A("LAMA", "B 9 ZZ", 5_000_000, tgl="2026-12-30", ids=())]))
    r = lihat(); cocok(c, r)
    assert {p["nama"]: p["pendapatan"] for p in r["produk"]} == {"Kapal Laut": 10_000_000, "Self Drive": 4_000_000, "Belum ditentukan": 7_000_000}
    total = 14_000_000 + 154_000 - 280_000
    assert akhir(r, "1-200") == 600_000_000 + total + 7_000_000 and akhir(r, "2-310") == -154_000 and akhir(r, "1-410") == 280_000
    c.post("/api/admin/doc-history/I2/payments", json={"amount": 3_964_000, "tanggal": "2027-01-10"})
    r = lihat(); cocok(c, r); assert akhir(r, f"K:{bca}") == 63_964_000


def test_belum_beres(bb):
    c, db, sid, bca, bri, her, lihat = bb
    run(db.orders.update_many({}, {"$set": {"status": "DELIVERED"}})); run(db.orders.update_one({"order_id": "O2"}, {"$set": {"status": "NEW"}}))
    run(db.doc_history.insert_one(inv("I1", 10_000_000, ket="Hilux B 1 AA (A–B)", jatuhTempo="2027-01-10"))); beli(c, sid, "2027-01-06", 6_000_000, "b1aa")
    r = c.get("/api/admin/belum-beres").json()
    assert [x["order_id"] for x in r["tagih"]] == ["O1"] and [x["order_id"] for x in r["hpp"]] == ["O1"]
    assert r["bayar"][0]["sisa"] == 9_910_000 and r["bayar"][0]["lewat"] is True and r["total_bayar"] == 9_910_000
    assert c.get("/api/admin/orders/O0/saran-invoice").status_code == 200 and c.get("/api/admin/orders/xx/saran-invoice").status_code == 404
