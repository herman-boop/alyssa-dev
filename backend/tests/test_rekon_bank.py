"""Rekon Bank (port Felis): parser PDF BCA (e-statement & Mutasi), duplikat lintas cetakan, PEND, pencarian.

PDF dibuat dengan ReportLab meniru tata letak BCA (kolom, rata kanan untuk angka, sambungan keterangan, PEND).
Ini TIDAK menggantikan uji dengan PDF BCA asli: koordinat cetakan asli bisa sedikit berbeda."""
import asyncio
import io
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import pytest

pytest.importorskip("reportlab")
pytest.importorskip("pdfplumber")
pytest.importorskip("mongomock_motor")
from mongomock_motor import AsyncMongoMockClient
from reportlab.pdfgen import canvas

import rekon_bank as RB
import rekon_bank_parse as P

PT = "PT_ALYSSA_AUTO_LOGISTIK"
CV = "CV_ALYSSA_TRANS_UTAMA"


def run(coro):
    return asyncio.run(coro)


# ───────────────────────────── pembuat PDF ─────────────────────────────

def estatement(rows, periode="OKTOBER 2026", rek="0072890271", halaman_kedua=None, x_judul_ket=100, x_ket=100):
    """rows: [(tgl 'DD/MM' atau None=sambungan, keterangan, mutasi, saldo)] dalam satu halaman (atau dua)."""
    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=(595, 842))

    def kop(y0=800):
        c.setFont("Helvetica", 8)
        c.drawString(40, y0, f"NO. REKENING : {rek}")
        c.drawString(40, y0 - 12, f"PERIODE : {periode}")
        y = y0 - 40
        for x, t in ((40, "TANGGAL"), (x_judul_ket, "KETERANGAN"), (330, "CBG"), (410, "MUTASI"), (490, "SALDO")):
            c.drawString(x, y, t)
        return y - 14

    def tulis(daftar, y):
        for tgl, ket, mut, saldo in daftar:
            if tgl:
                c.drawString(40, y, tgl)
            c.drawString(x_ket, y, ket)
            if mut:
                c.drawRightString(470, y, mut)
            if saldo:
                c.drawRightString(570, y, saldo)
            y -= 11

    tulis(rows, kop())
    c.showPage()
    if halaman_kedua:
        # Halaman lanjutan TANPA baris kolom, hanya kop: tidak boleh bocor ke keterangan halaman sebelumnya.
        c.setFont("Helvetica", 8)
        c.drawString(40, 800, f"NO. REKENING : {rek}")
        c.drawString(40, 788, f"PERIODE : {periode}")
        tulis(halaman_kedua, 760)
        c.showPage()
    c.save()
    return buf.getvalue()


def mutasi(blok, rek="007-2890271", rentang="17/09/2026 - 24/09/2026"):
    """blok: list transaksi; tiap transaksi = (atas[], (tgl, ket, jumlah, saldo), bawah[])."""
    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=(595, 842))
    c.setFont("Helvetica", 8)
    c.drawString(40, 800, "Informasi Rekening - Mutasi Rekening")
    c.drawString(40, 788, f"No. Rekening : {rek}")
    c.drawString(40, 776, f"Periode : {rentang}")
    y = 750
    for x, t in ((40, "Tgl"), (100, "Keterangan"), (330, "Cabang")):
        c.drawString(x, y, t)
    c.drawRightString(450, y, "Jumlah")
    c.drawRightString(560, y, "Saldo")
    y -= 16
    for atas, (tgl, ket, jml, saldo), bawah in blok:
        for t in atas:
            c.drawString(100, y, t); y -= 9
        c.drawString(40, y, tgl); c.drawString(100, y, ket); c.drawString(330, y, "0000")
        c.drawRightString(450, y, jml); c.drawRightString(560, y, saldo); y -= 9
        for t in bawah:
            c.drawString(100, y, t); y -= 9
        y -= 8   # jarak antartransaksi lebih renggang daripada jarak dalam satu transaksi
    c.showPage()
    c.save()
    return buf.getvalue()


# ───────────────────────────── nilai ─────────────────────────────

def test_urai_nominal_gaya_indonesia_dan_inggris():
    n = P.urai_nominal
    assert n("1.234.567,89")["nilai"] == 1234567.89
    assert n("1,234,567.89")["nilai"] == 1234567.89
    assert n("1,500,000.00 DB")["nilai"] == 1500000.0
    assert n("500.000")["nilai"] == 500000          # tepat tiga digit = pemisah ribuan
    assert n("")["nilai"] == 0 and n("-")["nilai"] == 0
    assert n("(500.000)")["nilai"] == -500000
    assert n("abc")["ok"] is False


def test_urai_tanggal_tidak_menebak():
    assert P.urai_tanggal("2026-10-01")["tanggal"] == "2026-10-01"
    assert P.urai_tanggal("31/04/2026")["ok"] is False      # 31 April tidak ada: tidak digeser diam-diam
    assert P.urai_tanggal("")["ok"] is False
    assert P.urai_tanggal("01/08/2026")["ambigu"] is True


# ───────────────────────────── e-statement ─────────────────────────────

def test_estatement_baca_lengkap():
    pdf = estatement([
        ("01/10", "TRSF E-BANKING DB 0110/FTSCY/WS95051 SUGENG RIYANTO", "1,500,000.00 DB", "10,000,000.00"),
        (None, "WSID:12345 ANGSURAN", "", ""),
        ("02/10", "SETORAN TUNAI", "500,000.00", "10,500,000.00"),
        (None, "SALDO AKHIR", "", "10,500,000.00"),
    ])
    h = P.baca_pdf(pdf, "ESTATEMENT_202610.pdf")
    assert h["format"] == "estatement" and h["periode"] == {"bulan": 10, "tahun": 2026}
    assert h["no_rekening"] == "0072890271"
    t = h["transaksi"]
    assert len(t) == 2
    assert t[0]["tanggal"] == "2026-10-01" and t[0]["debit"] == 1500000.0 and t[0]["kredit"] == 0
    assert "SUGENG RIYANTO" in t[0]["keterangan"] and "ANGSURAN" in t[0]["keterangan"]   # sambungan ikut keterangan
    assert t[0]["referensi"] == "WSID:12345"                                              # WSID dari baris sambungan
    assert t[0]["saldo"] == 10000000.0
    assert t[1]["kredit"] == 500000.0 and t[1]["debit"] == 0
    assert "SALDO AKHIR" not in t[1]["keterangan"]                                        # baris kaki disaring


def test_estatement_pergantian_tahun():
    pdf = estatement([("30/12", "TRANSFER A", "100,000.00 DB", "900,000.00"),
                      ("02/01", "TRANSFER B", "50,000.00 DB", "850,000.00")], periode="JANUARI 2027")
    t = P.baca_pdf(pdf)["transaksi"]
    assert [x["tanggal"] for x in t] == ["2026-12-30", "2027-01-02"]


def test_estatement_halaman_lanjutan_tanpa_baris_kolom_tidak_bocor():
    pdf = estatement([("01/10", "TRANSFER A", "100,000.00 DB", "900,000.00")],
                     halaman_kedua=[("02/10", "TRANSFER B", "50,000.00 DB", "850,000.00")])
    t = P.baca_pdf(pdf)["transaksi"]
    assert len(t) == 2
    assert "NO. REKENING" not in t[0]["keterangan"] and "PERIODE" not in t[0]["keterangan"]
    assert t[1]["tanggal"] == "2026-10-02"


def test_estatement_tanpa_periode_ditolak():
    buf = io.BytesIO(); c = canvas.Canvas(buf, pagesize=(595, 842)); c.setFont("Helvetica", 8)
    for x, tx in ((40, "TANGGAL"), (100, "KETERANGAN"), (330, "CBG"), (410, "MUTASI"), (490, "SALDO")):
        c.drawString(x, 760, tx)
    c.drawString(40, 746, "01/10"); c.drawString(100, 746, "X"); c.drawRightString(470, 746, "1,000.00 DB"); c.drawRightString(570, 746, "9,000.00")
    c.showPage(); c.save()
    with pytest.raises(P.GalatFormat, match="PERIODE"):
        P.baca_pdf(buf.getvalue())


def test_transaksi_kembar_dinomori_bukan_dibuang():
    pdf = estatement([("05/10", "TARIK TUNAI ATM", "500,000.00 DB", "9,500,000.00"),
                      ("05/10", "TARIK TUNAI ATM", "500,000.00 DB", "9,000,000.00")])
    t = P.baca_pdf(pdf)["transaksi"]
    assert [x["kembar_ke"] for x in t] == [1, 2] and t[1]["duplikat"] is True
    assert RB.hitung_sidik(PT, "0072890271", t[0]["tanggal"], t[0]["keterangan"], t[0]["debit"], t[0]["kredit"], None, 1) != \
           RB.hitung_sidik(PT, "0072890271", t[1]["tanggal"], t[1]["keterangan"], t[1]["debit"], t[1]["kredit"], None, 2)


def test_bukan_pdf_dan_bukan_bca_ditolak():
    with pytest.raises(P.GalatFormat):
        P.baca_pdf(b"bukan pdf")
    buf = io.BytesIO(); c = canvas.Canvas(buf); c.drawString(50, 700, "Bukti transfer satuan"); c.showPage(); c.save()
    with pytest.raises(P.GalatFormat, match="tidak dikenali"):
        P.baca_pdf(buf.getvalue())


# ───────────────────────────── Mutasi Rekening ─────────────────────────────

def test_mutasi_keterangan_atas_dan_bawah_serta_pend():
    pdf = mutasi([
        ([], ("17/09/2026", "TRSF E-BANKING DB 0917/FTSCY/WS1", "3,000,000.00 DB", "9,000,000.00"), ["SUGENG RIYANTO"]),
        (["BI-FAST DB"], ("18/09/2026", "TRANSFER KE 008", "1,000,000.00 DB", "8,000,000.00"), ["HERMANSYAH KBB"]),
        ([], ("PEND", "TRSF E-BANKING DB 0924/FTSCY/WS9", "2,000,000.00 DB", "6,000,000.00"), ["BUDI SANTOSO"]),
    ])
    h = P.baca_pdf(pdf, "mutasi.pdf")
    assert h["format"] == "mutasi" and h["no_rekening"] == "0072890271"
    assert h["rentang"] == {"mulai": "2026-09-17", "selesai": "2026-09-24"}
    t = h["transaksi"]
    assert len(t) == 3                                              # jumlah transaksi = jumlah baris berangka
    assert sum(x["debit"] for x in t) == 6000000.0                  # uang tidak bergantung pada pemotongan keterangan
    assert "SUGENG RIYANTO" in t[0]["keterangan"] and "HERMANSYAH KBB" in t[1]["keterangan"] and "BI-FAST DB" in t[1]["keterangan"]
    assert "SUGENG" not in t[1]["keterangan"]                       # tidak tercampur ke transaksi tetangga
    assert t[2]["tanggal"] is None and t[2]["debit"] == 2000000.0   # PEND: tanggal KOSONG, nominal tetap dihitung
    assert P.PENANDA_PENDING in t[2]["masalah"] and h["pending"] == 1


# ───────────────────────────── DB: duplikat, PEND, pencarian ─────────────────────────────

@pytest.fixture()
def db():
    d = AsyncMongoMockClient()["t"]
    run(RB.ensure_indexes(d))
    return d


def test_entitas_wajib_tanpa_nilai_bawaan(db):
    pdf = estatement([("01/10", "A", "100.00 DB", "900.00")])
    with pytest.raises(RB.GalatInput):
        run(RB.simpan_unggahan(db, pdf, "a.pdf", ""))
    assert run(db[RB.TXNS].count_documents({})) == 0


def test_unggah_ulang_tidak_dobel(db):
    pdf = estatement([("01/10", "TRANSFER A", "100,000.00 DB", "900,000.00"), ("02/10", "TRANSFER B", "50,000.00 DB", "850,000.00")])
    r1 = run(RB.simpan_unggahan(db, pdf, "a.pdf", "PT Alyssa Auto Logistik"))
    r2 = run(RB.simpan_unggahan(db, pdf, "a-salinan.pdf", PT))        # nama berkas beda, isi sama
    assert (r1["baru"], r2["baru"], r2["sudah_ada"]) == (2, 0, 2)
    assert run(db[RB.TXNS].count_documents({})) == 2


def test_dua_transaksi_kembar_sungguhan_keduanya_tersimpan(db):
    pdf = estatement([("05/10", "TARIK TUNAI ATM", "500,000.00 DB", "9,500,000.00"), ("05/10", "TARIK TUNAI ATM", "500,000.00 DB", "9,000,000.00")])
    assert run(RB.simpan_unggahan(db, pdf, "a.pdf", PT))["baru"] == 2
    assert run(RB.simpan_unggahan(db, pdf, "a.pdf", PT))["baru"] == 0


def test_satu_rekening_satu_entitas(db):
    pdf = estatement([("01/10", "A", "100.00 DB", "900.00")])
    run(RB.simpan_unggahan(db, pdf, "a.pdf", PT))
    with pytest.raises(RB.KonflikRekening):
        run(RB.simpan_unggahan(db, estatement([("02/10", "B", "100.00 DB", "800.00")], rek="00072890271"), "b.pdf", CV))   # nol di depan beda, rekening sama


def test_pt_dan_cv_tidak_saling_menganggap_duplikat(db):
    a = estatement([("01/10", "TRANSFER A", "100,000.00 DB", "900,000.00")], rek="1111111")
    b = estatement([("01/10", "TRANSFER A", "100,000.00 DB", "900,000.00")], rek="2222222")
    run(RB.simpan_unggahan(db, a, "pt.pdf", PT))
    assert run(RB.simpan_unggahan(db, b, "cv.pdf", CV))["baru"] == 1


def test_cetakan_lain_transaksi_sama_dilewati(db):
    est = estatement([("17/09", "BIF TRANSFER KE 008 HERMANSYAH KBB", "3,000,000.00 DB", "9,000,000.00")], periode="SEPTEMBER 2026")
    mut = mutasi([([], ("17/09/2026", "BI-FAST DB TRANSFER KE 008 HERMANSYAH KBB", "3,000,000.00 DB", "9,000,000.00"), []),
                  ([], ("18/09/2026", "BIAYA ADMIN", "2,500.00 DB", "8,997,500.00"), [])])
    assert run(RB.simpan_unggahan(db, est, "est.pdf", PT))["baru"] == 1
    r = run(RB.simpan_unggahan(db, mut, "mut.pdf", PT))
    assert r["baru"] == 1 and r["sudah_ada"] == 1 and r["lewat_cetakan_lain"] == 1      # satu transfer, bukan dua
    assert run(db[RB.TXNS].count_documents({"debit": 3000000.0})) == 1
    # keterangan yang tersimpan tetap kalimat asli bank
    assert run(db[RB.TXNS].find_one({"debit": 3000000.0}))["keterangan"].startswith("BIF ")


def test_pend_baru_dilewati_bila_versi_bertanggal_sudah_tersimpan_di_luar_rentang_baris(db):
    """Regresi dari uji end-to-end: e-statement (20/09) tersimpan dulu, lalu Mutasi 17-24/09 yang isinya cuma baris PEND.
    Jendela pembanding harus mencakup kop berkas, bukan hanya tanggal baris bertanggal (di sini tidak ada satu pun)."""
    est = estatement([("20/09", "0110/FTSCY/WS1 BUDI SANTOSO", "2,000,000.00 DB", "5,500,000.00")], periode="SEPTEMBER 2026")
    mut = mutasi([([], ("PEND", "TRSF E-BANKING DB 0110/FTSCY/WS1 BUDI SANTOSO", "2,000,000.00 DB", "5,500,000.00"), [])])
    run(RB.simpan_unggahan(db, est, "est.pdf", PT))
    r = run(RB.simpan_unggahan(db, mut, "mut.pdf", PT))
    assert r["baru"] == 0 and r["sudah_ada"] == 1
    assert run(db[RB.TXNS].count_documents({})) == 1


def test_tanggal_berbeda_berarti_transaksi_berbeda(db):
    a = estatement([("17/09", "TRANSFER RUTIN", "1,000,000.00 DB", "9,000,000.00")], periode="SEPTEMBER 2026")
    b = mutasi([([], ("18/09/2026", "TRANSFER RUTIN", "1,000,000.00 DB", "9,000,000.00"), [])])
    run(RB.simpan_unggahan(db, a, "a.pdf", PT))
    assert run(RB.simpan_unggahan(db, b, "b.pdf", PT))["baru"] == 1


def test_pend_dilunasi_tanggalnya_bukan_baris_baru(db):
    mut = mutasi([([], ("PEND", "TRSF E-BANKING DB 0110/FTSCY/WS1 BUDI SANTOSO", "2,000,000.00 DB", "7,000,000.00"), [])])
    est = estatement([("20/09", "0110/FTSCY/WS1 BUDI SANTOSO", "2,000,000.00 DB", "7,000,000.00")], periode="SEPTEMBER 2026")
    r1 = run(RB.simpan_unggahan(db, mut, "mut.pdf", PT))
    assert r1["pending_baru"] == 1
    r2 = run(RB.simpan_unggahan(db, est, "est.pdf", PT))
    assert r2["dilunasi_pending"] == 1 and r2["baru"] == 0
    rows = [d for d in run(_semua(db))]
    assert len(rows) == 1 and rows[0]["tanggal"] == "2026-09-20" and rows[0]["pending"] is False
    assert P.PENANDA_PENDING not in rows[0]["masalah"]


async def _semua(db):
    return [d async for d in db[RB.TXNS].find({}, {"_id": 0})]


def test_pencarian_filter_tanggal_tidak_membuang_pend(db):
    mut = mutasi([([], ("17/09/2026", "TRSF E-BANKING DB 0917/FTSCY/WS1 SUGENG RIYANTO", "3,000,000.00 DB", "9,000,000.00"), []),
                  ([], ("PEND", "TRSF E-BANKING DB 0924/FTSCY/WS9 SUGENG RIYANTO", "2,000,000.00 DB", "7,000,000.00"), [])])
    run(RB.simpan_unggahan(db, mut, "mut.pdf", PT))
    r = run(RB.cari_transaksi(db, {"cari": "sugeng  riyanto", "dari": "2026-09-15", "sampai": "2026-09-24"}))   # spasi ganda dirapatkan
    assert r["ringkasan"]["jumlah"] == 1 and r["ringkasan"]["debit"] == 3000000.0
    assert r["pending"]["jumlah"] == 1 and r["pending"]["debit"] == 2000000.0     # PEND tetap dilaporkan, TERPISAH
    assert r["menyaring_tanggal"] is True
    # tanpa kriteria tanggal: daftar utama bertanggal, PEND tetap di blok sendiri (tidak terhitung dua kali)
    r2 = run(RB.cari_transaksi(db, {"cari": "sugeng riyanto"}))
    assert r2["ringkasan"]["jumlah"] == 1 and r2["pending"]["jumlah"] == 1


def test_pencarian_validasi_dan_hanya_uang_keluar(db):
    est = estatement([("01/10", "TRANSFER A", "100,000.00 DB", "900,000.00"), ("02/10", "SETORAN TUNAI", "500,000.00", "1,400,000.00")])
    run(RB.simpan_unggahan(db, est, "a.pdf", PT))
    assert run(RB.cari_transaksi(db, {"hanya_debit": "1"}))["ringkasan"]["jumlah"] == 1   # parameter lama tetap dipahami
    assert run(RB.cari_transaksi(db, {"bulan": 10, "tahun": 2026}))["ringkasan"]["jumlah"] == 2
    assert run(RB.cari_transaksi(db, {"tahun": 2025}))["ringkasan"]["jumlah"] == 0
    with pytest.raises(RB.GalatInput):
        run(RB.cari_transaksi(db, {"dari": "2026-10-09", "sampai": "2026-10-01"}))     # terbalik ditolak, bukan kosong
    with pytest.raises(RB.GalatInput):
        run(RB.cari_transaksi(db, {"entitas": "PTT"}))                                 # salah ketik ditolak, bukan "Semua"
    assert run(RB.cari_transaksi(db, {"entitas": CV}))["ringkasan"]["jumlah"] == 0


def test_riwayat(db):
    pdf = estatement([("01/10", "A", "100.00 DB", "900.00")])
    run(RB.simpan_unggahan(db, pdf, "a.pdf", PT))
    r = run(RB.riwayat(db))
    assert r["jumlah_transaksi"] == 1 and r["items"][0]["berkas"] == "a.pdf" and r["items"][0]["entitas_label"] == "PT Alyssa Auto Logistik"


# ───────────────────────────── API (HTTP) ─────────────────────────────

@pytest.fixture()
def api(monkeypatch):
    pytest.importorskip("fastapi")
    os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017"); os.environ.setdefault("DB_NAME", "test_rb")
    from fastapi.testclient import TestClient
    import server
    d = AsyncMongoMockClient()["t"]
    monkeypatch.setattr(server, "db", d)
    loop = asyncio.new_event_loop(); loop.run_until_complete(RB.ensure_indexes(d))
    yield TestClient(server.app), d
    loop.close()


def _kirim(c, pdf, nama, entitas=None, path="/api/admin/rekon-bank/unggah"):
    data = {"entitas": entitas} if entitas is not None else {}
    return c.post(path, data=data, files={"berkas": (nama, pdf, "application/pdf")})


def test_api_alur_unggah_riwayat_cari(api):
    c, _ = api
    pdf = estatement([("01/10", "TRANSFER KE SUGENG RIYANTO", "100,000.00 DB", "900,000.00")])
    assert _kirim(c, pdf, "a.pdf", None).status_code == 400                    # entitas wajib, tanpa nilai bawaan
    p = _kirim(c, pdf, "a.pdf", path="/api/admin/rekon-bank/periode").json()
    assert p["periode"] == {"bulan": 10, "tahun": 2026} and p["dibaca"] == 1   # /periode tidak menyimpan
    assert c.get("/api/admin/rekon-bank/riwayat").json()["jumlah_transaksi"] == 0
    r = _kirim(c, pdf, "a.pdf", PT)
    assert r.status_code == 200 and r.json()["baru"] == 1
    assert _kirim(c, pdf, "a2.pdf", PT).json()["baru"] == 0
    assert c.get("/api/admin/rekon-bank/riwayat").json()["jumlah_transaksi"] == 1
    t = c.get("/api/admin/rekon-bank/transaksi", params={"cari": "sugeng", "entitas": PT}).json()
    assert t["ringkasan"]["jumlah"] == 1 and t["items"][0]["debit"] == 100000.0
    assert c.get("/api/admin/rekon-bank/transaksi", params={"dari": "2026-10-09", "sampai": "2026-10-01"}).status_code == 400
    assert c.get("/api/admin/rekon-bank/transaksi", params={"entitas": "XX"}).status_code == 400
    assert len(c.get("/api/admin/rekon-bank/entitas").json()["items"]) == 2


def test_api_kode_galat(api):
    c, _ = api
    assert _kirim(c, b"bukan pdf", "x.pdf", PT).status_code == 422             # format tidak dikenali
    pdf = estatement([("01/10", "A", "100.00 DB", "900.00")])
    assert _kirim(c, pdf, "a.pdf", PT).status_code == 200
    assert _kirim(c, estatement([("02/10", "B", "100.00 DB", "800.00")]), "b.pdf", CV).status_code == 409   # rekening milik PT


# ── PDF BCA asli: teks KETERANGAN dicetak di kiri judul kolomnya; dua dokumen digabung jadi satu berkas ──

def test_estatement_asli_teks_keterangan_di_kiri_judul_kolom():
    """Judul KETERANGAN di x=168 tetapi teksnya mulai x=90 (cetakan asli). Dulu 'SALDO AWAL' tertelan ke kolom
    TANGGAL dan satu baris kosong ikut tersimpan sebagai transaksi."""
    pdf = estatement([
        ("01/11", "SALDO AWAL", "", "39,577,165.91"),
        ("01/11", "TRSF E-BANKING DB", "3,000,000.00 DB", "36,577,165.91"),
        (None, "RIFAI", "", ""),
    ], periode="NOVEMBER 2026", x_judul_ket=168, x_ket=90)
    r = P.baca_pdf(pdf, "nov.pdf")
    assert len(r["transaksi"]) == 1
    t = r["transaksi"][0]
    assert t["tanggal"] == "2026-11-01" and t["debit"] == 3000000.0 and t["saldo"] == 36577165.91
    assert "TRSF E-BANKING DB" in t["keterangan"] and "RIFAI" in t["keterangan"]
    assert t["masalah"] == []


def test_pdf_gabungan_estatement_dan_mutasi_ditolak_dengan_nomor_halaman():
    pypdf = pytest.importorskip("pypdf")
    e = estatement([("01/10", "TRSF E-BANKING DB", "100,000.00 DB", "900,000.00")], periode="OKTOBER 2026")
    m = mutasi([([], ("01/12/2026", "TRSF E-BANKING DB", "200,000.00 DB", "6,320,175.91"), [])],
               rentang="01/12/2026 - 10/12/2026")
    w = pypdf.PdfWriter()
    for sumber in (m, e):
        for pg in pypdf.PdfReader(io.BytesIO(sumber)).pages:
            w.add_page(pg)
    buf = io.BytesIO()
    w.write(buf)
    with pytest.raises(P.GalatFormat) as exc:
        P.baca_pdf(buf.getvalue(), "gabungan.pdf")
    pesan = str(exc.value)
    assert "Mutasi Rekening" in pesan and "e-statement" in pesan and "hal." in pesan


def test_periksa_campuran_tidak_menolak_satu_jenis():
    e = estatement([("01/10", "TRSF E-BANKING DB", "100,000.00 DB", "900,000.00")])
    P.periksa_campuran(P.baca_baris_pdf(e))   # tidak melempar


def test_filter_jenis_transaksi_keluar_masuk_dan_pengembalian_dana(db):
    est = estatement([("01/10", "TRSF E-BANKING DB SUGENG RIYANTO ANGSURAN", "1,500,000.00 DB", "8,500,000.00"),
                      ("02/10", "TRSF E-BANKING CR SUGENG RIYANTO PENGEMBALIAN DANA", "300,000.00", "8,800,000.00"),
                      ("03/10", "SETORAN TUNAI", "200,000.00", "9,000,000.00")])
    run(RB.simpan_unggahan(db, est, "a.pdf", PT))
    semua = run(RB.cari_transaksi(db, {"cari": "sugeng"}))
    keluar = run(RB.cari_transaksi(db, {"cari": "sugeng", "arah": "keluar"}))
    masuk = run(RB.cari_transaksi(db, {"cari": "sugeng", "arah": "masuk"}))
    assert semua["ringkasan"]["jumlah"] == 2
    assert (keluar["ringkasan"]["jumlah"], keluar["ringkasan"]["debit"], keluar["ringkasan"]["kredit"]) == (1, 1500000.0, 0)
    assert (masuk["ringkasan"]["jumlah"], masuk["ringkasan"]["debit"], masuk["ringkasan"]["kredit"]) == (1, 0, 300000.0)
    assert "PENGEMBALIAN DANA" in masuk["items"][0]["keterangan"]
    assert run(RB.cari_transaksi(db, {"arah": "masuk"}))["ringkasan"]["jumlah"] == 2            # pengembalian + setoran tunai
    with pytest.raises(RB.GalatInput):
        run(RB.cari_transaksi(db, {"arah": "dua-duanya"}))                                       # nilai asing ditolak, bukan jatuh ke Semua
    with pytest.raises(RB.GalatInput):
        run(RB.cari_transaksi(db, {"arah": "masuk", "tautan": "belum"}))                         # 'belum ditautkan' hanya untuk uang keluar
