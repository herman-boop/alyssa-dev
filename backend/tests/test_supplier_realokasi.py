"""Pembayaran manual supplier: (1) pay-batch menghitung alokasi Rekon di tiap unit supaya nominal mengalir ke unit berikutnya,
(2) alokasi ulang 1 transaksi manual ke unit lain tanpa menghapus transaksinya."""
import os, sys, asyncio
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017"); os.environ.setdefault("DB_NAME", "test_realokasi")
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import pytest
pytest.importorskip("mongomock_motor"); pytest.importorskip("fastapi")
from mongomock_motor import AsyncMongoMockClient
from fastapi.testclient import TestClient
import server


def _unit(i, total, payments=None):
    return {"id": f"u{i}", "project_id": "p1", "nopol": f"B{i}", "vehicle_type": "X", "asal_kota": "A", "tujuan_kota": "B",
            "total_harga": total, "tanggal": "2026-12-01", "tambahan": [], "payments": payments or []}


@pytest.fixture()
def env(monkeypatch):
    db = AsyncMongoMockClient()["t"]
    monkeypatch.setattr(server, "db", db)
    loop = asyncio.new_event_loop(); run = loop.run_until_complete
    # u5: tagihan 1.000.000, sudah Rekon 700.000 → sisa asli 300.000. u6/u7: tagihan 100.000, belum dibayar.
    jobs = [_unit(5, 1_000_000), _unit(6, 100_000), _unit(7, 100_000)]
    rekon = [{"id": "r1", "amount": 700_000, "status": "active", "allocations": [{"job_id": "u5", "amount": 700_000}]}]
    run(db.supplier_profiles.insert_one({"id": "s1", "nama": "HAIR", "projects": [{"id": "p1", "nama": "P", "status": "open"}], "jobs": jobs, "rekon_payments": rekon}))
    yield TestClient(server.app), db, run
    loop.close()


def doc(db, run):
    return run(db.supplier_profiles.find_one({"id": "s1"}, {"_id": 0}))


def pays(d, jid):
    return sorted(p["amount"] for p in next(j for j in d["jobs"] if j["id"] == jid)["payments"])


def test_pay_batch_menghitung_alokasi_rekon_dan_mengalir_ke_unit_berikutnya(env):
    c, db, run = env
    r = c.post("/api/admin/suppliers/s1/pay-batch", data={"job_ids": "u5,u6,u7", "amount": "500000", "tanggal": "2026-12-14", "bank": "BCA", "no_referensi": "R1"})
    assert r.status_code == 200, r.text
    j = r.json()
    assert j["sisa_nominal"] == 0 and j["total_dibayar"] == 500_000
    assert [(a["job_id"], a["dibayar"]) for a in j["applied"]] == [("u5", 300_000), ("u6", 100_000), ("u7", 100_000)]
    assert all(a["sisa_transfer"] == 0 and a["status"] == "closed" for a in j["applied"])
    d = doc(db, run)
    assert pays(d, "u5") == [300_000] and pays(d, "u6") == [100_000] and pays(d, "u7") == [100_000]


def test_pay_batch_kelebihan_nominal_tidak_ditumpuk_ke_unit_lunas(env):
    c, db, run = env
    r = c.post("/api/admin/suppliers/s1/pay-batch", data={"job_ids": "u5,u6", "amount": "900000", "tanggal": "2026-12-14"})
    assert r.status_code == 200
    j = r.json()
    assert j["total_dibayar"] == 400_000 and j["sisa_nominal"] == 500_000          # u5 300rb + u6 100rb; sisanya tidak dipaksa masuk


def _bayar_salah(db, run, amount=500_000):
    """Keadaan HAIR: pembayaran manual menumpuk seluruhnya di u5 (kelebihan bayar)."""
    d = doc(db, run)
    d["jobs"][0]["payments"] = [{"id": "pm1", "amount": amount, "tanggal": "2026-12-14", "tipe": "transfer", "metode": "Transfer", "bank": "BCA",
                                 "no_referensi": "REF-9", "catatan": "DP", "bukti_url": "/b.png", "source": "supplier-admin-batch", "batch_id": "bk1"}]
    run(db.supplier_profiles.replace_one({"id": "s1"}, d))


def test_realokasi_memindahkan_transaksi_manual_ke_unit_lain(env):
    c, db, run = env
    _bayar_salah(db, run)
    tot = lambda jid: server._supplier_job_totals(next(j for j in doc(db, run)["jobs"] if j["id"] == jid),
                                                  extra_paid=server._supplier_rekon_overview(doc(db, run))["alloc_by_job"].get(jid, 0))
    assert tot("u5")["sisa_transfer"] == -200_000 and tot("u6")["sisa_transfer"] == 100_000
    r = c.post("/api/admin/suppliers/s1/payments/bk1/realokasi",
               json={"allocations": [{"job_id": "u5", "amount": 300_000}, {"job_id": "u6", "amount": 100_000}, {"job_id": "u7", "amount": 100_000}]})
    assert r.status_code == 200, r.text
    d = doc(db, run)
    assert pays(d, "u5") == [300_000] and pays(d, "u6") == [100_000] and pays(d, "u7") == [100_000]
    assert tot("u5")["sisa_transfer"] == 0 and tot("u6")["sisa_transfer"] == 0 and tot("u7")["sisa_transfer"] == 0
    for jid in ("u5", "u6", "u7"):                       # data transaksi tidak berubah, hanya alokasinya
        p = next(j for j in d["jobs"] if j["id"] == jid)["payments"][0]
        assert (p["batch_id"], p["tanggal"], p["bank"], p["no_referensi"], p["catatan"], p["bukti_url"]) == ("bk1", "2026-12-14", "BCA", "REF-9", "DP", "/b.png")
    assert sum(p["amount"] for j in d["jobs"] for p in j["payments"]) == 500_000
    log = run(db.supplier_audit_log.find_one({"action": "payment.realokasi"}, {"_id": 0}))
    assert log and log["payment_id"] == "bk1" and len(log["before"]) == 1 and len(log["after"]) == 3


@pytest.mark.parametrize("alok,kode", [
    ([{"job_id": "u5", "amount": 300_000}, {"job_id": "u6", "amount": 100_000}], 400),                      # total 400rb ≠ 500rb
    ([{"job_id": "u5", "amount": 300_000}, {"job_id": "u6", "amount": 200_000}], 400),                      # u6 melebihi sisa (100rb)
    ([{"job_id": "u5", "amount": 250_000}, {"job_id": "zzz", "amount": 250_000}], 404),                     # unit tidak ada
    ([], 400),
])
def test_realokasi_ditolak_dan_data_tidak_berubah(env, alok, kode):
    c, db, run = env
    _bayar_salah(db, run)
    before = doc(db, run)["jobs"]
    r = c.post("/api/admin/suppliers/s1/payments/bk1/realokasi", json={"allocations": alok})
    assert r.status_code == kode, r.text
    assert doc(db, run)["jobs"] == before
    assert run(db.supplier_audit_log.count_documents({"action": "payment.realokasi"})) == 0


def test_realokasi_transaksi_tidak_ada_dan_kompensasi(env):
    c, db, run = env
    assert c.post("/api/admin/suppliers/s1/payments/nope/realokasi", json={"allocations": [{"job_id": "u6", "amount": 1}]}).status_code == 404
    d = doc(db, run)
    d["jobs"][1]["payments"] = [{"id": "k1", "amount": 50_000, "tanggal": "2026-12-14", "tipe": "kompensasi"}]
    run(db.supplier_profiles.replace_one({"id": "s1"}, d))
    r = c.post("/api/admin/suppliers/s1/payments/k1/realokasi", json={"allocations": [{"job_id": "u7", "amount": 50_000}]})
    assert r.status_code == 400 and "Kompensasi" in r.text
