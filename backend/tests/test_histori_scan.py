"""Histori Dokumen: berkas Scan Dokumen dari halaman Order (record disusun dari data pesanan, DB dimock)."""
import os, sys
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017"); os.environ.setdefault("DB_NAME", "test_histori_scan")
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import pytest
import histori_scan as hs

URL = "/api/uploads/ORD-1/berkas/abc.pdf"
ORDER = {"order_id": "ORD-20261222-0001", "customer_nama": "PT FEDERAL INTERNATIONAL FINANCE", "entity_id": "pt-alyssa",
         "nopol": "B 2751 KHH", "no_rangka": "MHKAB1BY3TJ031089",
         "units": [{"nopol": "B 2751 KHH", "no_rangka": "MHKAB1BY3TJ031089"}, {"nopol": "B 1234 ABC", "no_rangka": ""}],
         "attachments": [{"url": URL, "filename": "IMG-WA0046-scan.pdf", "label": "Scan", "ts": "2026-12-22T11:00:00+00:00"},
                         {"url": "/x/lain.jpg", "filename": "lain.jpg", "label": "", "ts": "t"}]}


def test_record_dari_pesanan_otomatis():
    lamp = hs.lampiran_order(ORDER, URL)
    r = hs.bangun_record(ORDER, lamp, "2026-12-22T12:00:00+00:00")
    assert r["jenis"] == "scan" and r["jenis_label"] == "Scan / BASTK"
    assert r["no_dokumen"] == "ORD-20261222-0001" and r["order_ids"] == ["ORD-20261222-0001"]
    assert r["customer"] == "PT FEDERAL INTERNATIONAL FINANCE" and r["meta"]["customer_nama"] == r["customer"]
    m = r["meta"]
    assert m["nopol"] == "B 2751 KHH, B 1234 ABC"                      # tanpa duplikat dari field lama + units[]
    assert m["no_rangka"] == "MHKAB1BY3TJ031089"
    assert m["file_url"] == URL and m["file_name"] == "IMG-WA0046-scan.pdf" and m["file_tipe"] == "pdf"
    assert m["entity_id"] == "pt-alyssa" and m["tanggal_upload"] == "2026-12-22T11:00:00+00:00"
    assert r["id"].startswith("DOC-") and r["created_at"] == "2026-12-22T12:00:00+00:00"


def test_tanpa_entitas_nopol_tidak_error():
    o = {"order_id": "O1", "customer_nama": "  Budi ", "attachments": [{"url": "u", "filename": "a.jpg"}]}
    r = hs.bangun_record(o, hs.lampiran_order(o, "u"), "now")
    assert "entity_id" not in r["meta"] and r["meta"]["nopol"] == "" and r["customer"] == "Budi" and r["meta"]["file_tipe"] == "gambar"
    assert r["meta"]["tanggal_upload"] == "now"


def test_url_bukan_lampiran_ditolak():
    assert hs.lampiran_order(ORDER, "/api/uploads/orang-lain.pdf") is None
    assert hs.lampiran_order({}, URL) is None


# ── endpoint (db dimock) ──
pytest.importorskip("fastapi")
from fastapi.testclient import TestClient
import server


class _Col:
    def __init__(self, store): self.store = store
    async def find_one(self, filt, proj=None):
        for d in self.store:
            if all((d.get(k) == v) if "." not in k else (d.get(k.split(".")[0], {}).get(k.split(".")[1]) == v) for k, v in filt.items()):
                return d
        return None
    async def insert_one(self, doc): self.store.append(doc)


class _DB:
    def __init__(self):
        self.orders = _Col([dict(ORDER)]); self.doc_history = _Col([])


@pytest.fixture()
def client(monkeypatch):
    db = _DB(); monkeypatch.setattr(server, "db", db)
    return TestClient(server.app), db


def test_endpoint_mencatat_dan_idempotent(client):
    c, db = client
    r = c.post("/api/admin/doc-history/scan", json={"order_id": "ORD-20261222-0001", "url": URL})
    assert r.status_code == 200 and r.json()["sudah_ada"] is False
    assert len(db.doc_history.store) == 1 and db.doc_history.store[0]["customer"] == "PT FEDERAL INTERNATIONAL FINANCE"
    r2 = c.post("/api/admin/doc-history/scan", json={"order_id": "ORD-20261222-0001", "url": URL})
    assert r2.json()["sudah_ada"] is True and r2.json()["id"] == r.json()["id"] and len(db.doc_history.store) == 1


def test_endpoint_tolak_order_atau_url_salah(client):
    c, db = client
    assert c.post("/api/admin/doc-history/scan", json={"order_id": "TIDAK-ADA", "url": URL}).status_code == 404
    assert c.post("/api/admin/doc-history/scan", json={"order_id": "ORD-20261222-0001", "url": "/api/uploads/palsu.pdf"}).status_code == 400
    assert db.doc_history.store == []


def test_jenis_scan_terdaftar_di_daftar_dokumen():
    assert "scan" in server.DOC_JENIS and server.DOC_JENIS_LABEL["scan"] == "Scan / BASTK"


# ── impor berkas lama ──
def test_kandidat_impor_hanya_label_scan_dan_belum_tercatat():
    o1 = {"order_id": "A", "attachments": [{"url": "u1", "label": "Scan"}, {"url": "u2", "label": "scan"}, {"url": "u3", "label": "Dari pelanggan"}, {"url": "u4", "label": ""}, {"label": "Scan"}]}
    o2 = {"order_id": "B", "attachments": [{"url": "u1", "label": "Scan"}]}
    k = hs.kandidat_impor([o1, o2], {("A", "u2")})
    assert [(o["order_id"], a["url"]) for o, a in k] == [("A", "u1"), ("B", "u1")]   # u2 sudah tercatat, label lain & tanpa url dilewati


class _ColImpor(_Col):
    def find(self, filt=None, proj=None):
        store = self.store
        class _Cur:
            def limit(self, n): return self
            def __aiter__(self):
                async def gen():
                    for d in store: yield d
                return gen()
        return _Cur()


def test_endpoint_impor_dry_run_lalu_nyata_idempotent(monkeypatch):
    db = _DB(); db.orders = _ColImpor([dict(ORDER)]); db.doc_history = _ColImpor([])
    monkeypatch.setattr(server, "db", db); c = TestClient(server.app)
    r = c.post("/api/admin/doc-history/scan-impor")                        # default: dry-run
    assert r.json()["dry_run"] is True and r.json()["kandidat"] == 1 and db.doc_history.store == []
    assert r.json()["contoh"][0]["pelanggan"] == "PT FEDERAL INTERNATIONAL FINANCE"
    r = c.post("/api/admin/doc-history/scan-impor?dry_run=false")
    assert r.json()["diimpor"] == 1 and len(db.doc_history.store) == 1
    rec = db.doc_history.store[0]
    assert rec["created_at"] == "2026-12-22T11:00:00+00:00" and rec["meta"]["file_url"] == URL      # tanggal = tanggal upload asli
    r = c.post("/api/admin/doc-history/scan-impor?dry_run=false")                                     # jalan lagi: tidak dobel
    assert r.json()["diimpor"] == 0 and len(db.doc_history.store) == 1
