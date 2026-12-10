"""Rekon-Audit Tahap 3a: laporan PDF mutasi rekening koran."""
import asyncio
import io
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import pytest

pytest.importorskip("mongomock_motor")
pytest.importorskip("reportlab")
pdfplumber = pytest.importorskip("pdfplumber")
from datetime import datetime, timezone
from mongomock_motor import AsyncMongoMockClient

import rekon_bank as RB
import rekon_laporan as L
import rekon_tautan as RT

PT, CV = "PT_ALYSSA_AUTO_LOGISTIK", "CV_ALYSSA_TRANS_UTAMA"


def run(c):
    return asyncio.new_event_loop().run_until_complete(c)


def teks_pdf(data: bytes) -> str:
    with pdfplumber.open(io.BytesIO(data)) as pdf:
        return "\n".join((p.extract_text() or "") for p in pdf.pages), len(pdf.pages)


async def _isi(db, n=3, pend=False, ent=PT):
    await RB.ensure_indexes(db); await RT.ensure_indexes(db)
    await db.supplier_profiles.insert_one({"id": "3b53e497", "nama": "AHMAD TAUFDIQ", "jobs": []})
    for i in range(n):
        await db[RB.TXNS].insert_one({"id": f"t{i}", "entitas": ent, "tanggal": f"2026-11-{i % 28 + 1:02d}", "keterangan": f"TRSF E-BANKING DB SUGENG RIYANTO ANGSURAN {i}",
                                      "debit": 1500000.0 + i, "kredit": 0.0, "saldo": 10000000.0 - i, "referensi": None, "sidik": f"s{i}", "berkas_sumber": "a.pdf", "baris_sumber": i})
    if pend:
        await db[RB.TXNS].insert_one({"id": "p1", "entitas": ent, "tanggal": None, "keterangan": "BI-FAST DB PEND ARIF", "debit": 750000.0, "kredit": 0.0,
                                      "saldo": None, "referensi": None, "sidik": "sp1", "berkas_sumber": "m.pdf", "baris_sumber": 1, "created_at": "2026-12-10"})


@pytest.fixture()
def db():
    return AsyncMongoMockClient()["t"]


def test_rupiah_dan_tanggal_tanpa_locale():
    assert L.rupiah(2500000) == "Rp 2.500.000" and L.rupiah(0) == "Rp 0" and L.rupiah(-1500) == "-Rp 1.500"
    assert L.tanggal_pendek("2026-11-05") == "05 Nov 2026" and L.tanggal_pendek(None) == "-"


def test_nama_berkas_memuat_entitas_dan_aman():
    n = L.nama_berkas({"entitas": CV, "cari": "SUGENG / RIYANTO ../x", "bulan": 9, "tahun": 2026})
    assert n.startswith("Rekon-Bank_CV_") and "/" not in n and ".." not in n and n.endswith("September-2026.pdf")
    assert L.nama_berkas({}, datetime(2026, 12, 10, tzinfo=timezone.utc)) == "Rekon-Bank_PT-CV_Semua-Transaksi_Semua-Bulan-2026.pdf"
    assert L.nama_berkas({"entitas": PT}) != L.nama_berkas({"entitas": CV})      # dua perusahaan tidak saling menimpa


def test_pdf_memuat_semua_baris_kop_entitas_dan_total(db):
    run(_isi(db, n=120))
    run(RT.tautkan(db, "t0", "3b53e497"))
    hasil = run(RB.semua_transaksi(db, {"entitas": "PT Alyssa Auto Logistik"}))
    run(RT.tempel(db, hasil))
    data = L.buat_pdf(hasil, datetime(2026, 12, 10, 3, 0, tzinfo=timezone.utc))
    assert data[:5] == b"%PDF-"
    teks, halaman = teks_pdf(data)
    assert halaman >= 2 and "Halaman 1 / " in teks and f"Halaman {halaman} / {halaman}" in teks
    assert "PT ALYSSA AUTO LOGISTIK" in teks and "TRANS UTAMA" not in teks.upper()
    assert "Transaksi bertanggal: 120" in teks
    for i in (0, 57, 119):
        assert f"ANGSURAN {i}" in teks               # SELURUH baris ikut, bukan satu halaman layar
    assert "AHMAD TAUFDIQ" in teks                    # supplier yang ditautkan ikut tercetak
    assert "10/12/2026 10:00 WIB" in teks             # waktu WIB, bukan UTC


def test_tanpa_pilihan_entitas_kedua_nama_disebut_di_kop(db):
    run(_isi(db, n=2))
    teks, _ = teks_pdf(L.buat_pdf(run(RB.semua_transaksi(db, {}))))
    assert "PT ALYSSA AUTO LOGISTIK & CV ALYSSA TRANS UTAMA" in teks


def test_pend_disebut_di_kop_dan_dicetak_terpisah(db):
    run(_isi(db, n=2, pend=True))
    hasil = run(RB.semua_transaksi(db, {"dari": "2026-11-01", "sampai": "2026-11-30"}))
    teks, _ = teks_pdf(L.buat_pdf(hasil))
    assert "PERHATIAN: 1 transaksi belum dibukukan BCA (PEND)" in teks and "Rp 750.000" in teks
    assert "TRANSAKSI BELUM DIBUKUKAN BCA (PEND)" in teks and "PEND ARIF" in teks
    assert "Transaksi bertanggal: 2" in teks          # PEND tidak ikut hitungan bertanggal


def test_hasil_kosong_tidak_dinyatakan_belum_dibayar(db):
    run(_isi(db, n=1))
    teks, _ = teks_pdf(L.buat_pdf(run(RB.semua_transaksi(db, {"cari": "zzz tidak ada"}))))
    assert "bukan berarti belum dibayar" in teks.replace("\n", " ")


def test_laporan_tidak_memotong_diam_diam(db):
    run(_isi(db, n=5))
    with pytest.raises(RB.GalatInput):
        run(RB.semua_transaksi(db, {}, batas=3))


def test_karakter_di_luar_latin1_tidak_merusak_pdf(db):
    run(_isi(db, n=1))
    run(db[RB.TXNS].update_one({"id": "t0"}, {"$set": {"keterangan": "PT 王 <b>&</b> SUGENG"}}))
    teks, _ = teks_pdf(L.buat_pdf(run(RB.semua_transaksi(db, {}))))
    assert "SUGENG" in teks and "<b>" in teks          # markup dari data tidak ditafsirkan


@pytest.fixture()
def api(monkeypatch):
    pytest.importorskip("fastapi")
    os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017"); os.environ.setdefault("DB_NAME", "test_rl")
    from fastapi.testclient import TestClient
    import server
    d = AsyncMongoMockClient()["t"]
    monkeypatch.setattr(server, "db", d)
    run(_isi(d, n=3, pend=True))
    return TestClient(server.app)


def test_api_laporan_pdf(api):
    r = api.get("/api/admin/rekon-bank/laporan", params={"entitas": PT, "cari": "sugeng"})
    assert r.status_code == 200 and r.headers["content-type"] == "application/pdf"
    assert 'filename="Rekon-Bank_PT_sugeng_Semua-Bulan-' in r.headers["content-disposition"]
    assert "ANGSURAN 2" in teks_pdf(r.content)[0]
    assert api.get("/api/admin/rekon-bank/laporan", params={"dari": "2026-12-01", "sampai": "2026-11-01"}).status_code == 400
    assert api.get("/api/admin/rekon-bank/laporan", params={"entitas": "XYZ"}).status_code == 400


def test_laporan_menyebut_jenis_transaksi_dan_menyaringnya(db):
    run(_isi(db, n=2))
    run(db[RB.TXNS].insert_one({"id": "r1", "entitas": PT, "tanggal": "2026-11-20", "keterangan": "TRSF E-BANKING CR PENGEMBALIAN DANA SUPPLIER",
                                "debit": 0.0, "kredit": 400000.0, "saldo": None, "referensi": None, "sidik": "sr1", "berkas_sumber": "a.pdf", "baris_sumber": 9}))
    teks, _ = teks_pdf(L.buat_pdf(run(RB.semua_transaksi(db, {"arah": "masuk"}))))
    teks = " ".join(teks.split())          # kop membungkus di batas lebar kertas: bandingkan tanpa peduli letak baris
    assert "Jenis: Hanya uang masuk" in teks and "PENGEMBALIAN DANA" in teks and "ANGSURAN" not in teks
    assert "Total uang masuk: Rp 400.000" in teks
