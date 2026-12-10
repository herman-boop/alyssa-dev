"""Laporan PDF mutasi rekening koran (port dari Felis `rekonsiliasi/laporan.js` + `cetak.js`), dibuat di SERVER.

Dibuat di server, bukan dari tabel yang tampil: layar hanya memuat sebagian baris, sedangkan laporan harus memuat SELURUH
transaksi yang cocok dengan filter. Isinya sama dengan yang dilihat di layar karena memakai kriteria yang sama persis.

Aturan yang dibawa dari Felis (jangan dilonggarkan):
  * Kop memakai nama perusahaan sesuai entitas yang dipilih. Tanpa pilihan, KEDUA nama disebut: laporan dua perusahaan tidak
    boleh tampak seperti milik satu perusahaan.
  * Transaksi PEND (belum dibukukan BCA) selalu disebut di kop beserta nilainya dan dicetak di bagian tersendiri.
  * Hasil kosong tidak pernah dinyatakan "belum dibayar".
  * Rupiah diformat sendiri, tidak lewat locale mesin (server bisa jatuh ke format Inggris: "Rp 2,500,000").
  * Nama berkas memuat PT/CV supaya laporan dua perusahaan tidak saling menimpa di folder unduhan.
"""
import io
import re
from datetime import datetime, timedelta, timezone
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.pdfgen import canvas
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from rekon_bank import ENTITAS

NAMA_BULAN = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"]
MARGIN = 34
# Total 527 pt = lebar A4 dikurangi margin kiri-kanan. KETERANGAN satu-satunya kolom yang boleh membungkus panjang.
LEBAR_KOLOM = [52, 175, 84, 72, 72, 72]


def rupiah(nilai) -> str:
    angka = int(round(float(nilai or 0)))
    utuh = f"{abs(angka):,}".replace(",", ".")
    return f"{'-' if angka < 0 else ''}Rp {utuh}"


def tanggal_pendek(iso) -> str:
    if not iso:
        return "-"
    try:
        y, m, d = str(iso)[:10].split("-")
        return f"{d} {NAMA_BULAN[int(m) - 1][:3]} {y}"
    except (ValueError, IndexError):
        return str(iso)


def judul_entitas(kriteria: dict) -> str:
    if kriteria.get("entitas"):
        return ENTITAS.get(kriteria["entitas"], kriteria["entitas"]).upper()
    return " & ".join(v.upper() for v in ENTITAS.values())


def keterangan_filter(kriteria: dict):
    k = kriteria or {}
    bulan = NAMA_BULAN[int(k["bulan"]) - 1] if k.get("bulan") else "Semua"
    teks = [("Rekening", ENTITAS.get(k["entitas"], k["entitas"]) if k.get("entitas") else "Semua entitas"),
            ("Kata kunci", k.get("cari") or "Semua transaksi"), ("Bulan", bulan), ("Tahun", str(k["tahun"]) if k.get("tahun") else "Semua"),
            ("Dari tanggal", tanggal_pendek(k["dari"]) if k.get("dari") else "-"),
            ("Sampai tanggal", tanggal_pendek(k["sampai"]) if k.get("sampai") else "-")]
    if k.get("arah"):
        teks.append(("Jenis", "Hanya uang keluar" if k["arah"] == "keluar" else "Hanya uang masuk"))
    if k.get("tautan"):
        teks.append(("Tautan supplier", "Sudah ditautkan" if k["tautan"] == "sudah" else "Uang keluar yang belum ditautkan"))
    return teks


def nama_berkas(kriteria: dict, sekarang=None) -> str:
    k = kriteria or {}
    sekarang = sekarang or datetime.now(timezone.utc)

    def bersih(t):
        return re.sub(r"\s+", "-", re.sub(r"[^\w\s-]", "", str(t), flags=re.ASCII).strip())

    ent = {"PT_ALYSSA_AUTO_LOGISTIK": "PT", "CV_ALYSSA_TRANS_UTAMA": "CV"}.get(k.get("entitas"), "PT-CV")
    kata = bersih(k["cari"]) if k.get("cari") else "Semua-Transaksi"
    bulan = NAMA_BULAN[int(k["bulan"]) - 1] if k.get("bulan") else "Semua-Bulan"
    tahun = str(k["tahun"]) if k.get("tahun") else str(sekarang.year)
    return f"Rekon-Bank_{ent}_{kata or 'Semua-Transaksi'}_{bulan}-{tahun}.pdf"


def _wib(sekarang):
    return (sekarang.astimezone(timezone.utc) + timedelta(hours=7)).strftime("%d/%m/%Y %H:%M") + " WIB"


def _aman(teks) -> str:
    """Font bawaan PDF hanya Latin-1: karakter di luarnya diganti, bukan dibiarkan menjadi kotak hitam."""
    return escape(str(teks or "").encode("latin-1", "replace").decode("latin-1"))


class _KanvasBernomor(canvas.Canvas):
    """Nomor 'Halaman X / Y' butuh jumlah halaman total, yang baru diketahui di akhir: tiap halaman ditahan dulu."""
    teks_kaki = ""

    def __init__(self, *a, **kw):
        super().__init__(*a, **kw)
        self._tertahan = []

    def showPage(self):
        self._tertahan.append(dict(self.__dict__))
        self._startPage()

    def save(self):
        total = len(self._tertahan)
        for st in self._tertahan:
            self.__dict__.update(st)
            self.setFont("Helvetica", 7)
            self.setFillColor(colors.HexColor("#555555"))
            self.drawString(MARGIN, 20, self.teks_kaki)
            self.drawRightString(A4[0] - MARGIN, 20, f"Halaman {self._pageNumber} / {total}")
            super().showPage()
        super().save()


def buat_pdf(hasil: dict, sekarang=None) -> bytes:
    sekarang = sekarang or datetime.now(timezone.utc)
    k = hasil.get("kriteria") or {}
    ring = hasil["ringkasan"]
    pend = hasil.get("pending") or {"items": [], "jumlah": 0, "debit": 0, "kredit": 0}
    items = hasil["items"]

    st_judul = ParagraphStyle("j", fontName="Helvetica-Bold", fontSize=12, leading=15)
    st_sub = ParagraphStyle("s", fontName="Helvetica", fontSize=8.5, leading=11, textColor=colors.HexColor("#333333"))
    st_sel = ParagraphStyle("c", fontName="Helvetica", fontSize=7.5, leading=9.2)
    st_kanan = ParagraphStyle("k", parent=st_sel, alignment=2)
    st_head = ParagraphStyle("h", fontName="Helvetica-Bold", fontSize=7.5, leading=9, textColor=colors.white)
    st_peringatan = ParagraphStyle("p", fontName="Helvetica-Bold", fontSize=8.5, leading=11, textColor=colors.HexColor("#8a5a00"))

    isi = [Paragraph(_aman(judul_entitas(k)), st_judul), Paragraph("LAPORAN MUTASI REKENING KORAN", st_judul), Spacer(1, 4)]
    isi.append(Paragraph("  ·  ".join(f"<b>{_aman(a)}:</b> {_aman(b)}" for a, b in keterangan_filter(k)), st_sub))
    isi.append(Paragraph(f"Dicetak {_wib(sekarang)}", st_sub))
    isi.append(Spacer(1, 6))
    if pend.get("jumlah"):
        isi.append(Paragraph(
            f"PERHATIAN: {pend['jumlah']} transaksi belum dibukukan BCA (PEND) senilai {rupiah(pend['debit'])} keluar"
            + (f" dan {rupiah(pend['kredit'])} masuk" if pend.get("kredit") else "")
            + ". Uangnya sudah bergerak tetapi belum bertanggal, jadi TIDAK termasuk dalam daftar dan total di bawah. Rinciannya di bagian akhir laporan.",
            st_peringatan))
        isi.append(Spacer(1, 6))

    ringkas = Table([[f"Transaksi bertanggal: {ring['jumlah']:,}".replace(",", "."), f"Total uang keluar: {rupiah(ring['debit'])}",
                      f"Total uang masuk: {rupiah(ring['kredit'])}"]], colWidths=[160, 183, 184])
    ringkas.setStyle(TableStyle([("FONT", (0, 0), (-1, -1), "Helvetica-Bold", 8.5), ("BOX", (0, 0), (-1, -1), 0.6, colors.HexColor("#999999")),
                                 ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#f1f3f5")), ("TOPPADDING", (0, 0), (-1, -1), 5), ("BOTTOMPADDING", (0, 0), (-1, -1), 5)]))
    isi += [ringkas, Spacer(1, 8)]

    kepala = [Paragraph(h, st_head) for h in ("TANGGAL", "KETERANGAN TRANSAKSI", "SUPPLIER", "DEBIT / KELUAR", "KREDIT / MASUK", "SALDO")]

    def baris(t):
        return [Paragraph(_aman(tanggal_pendek(t.get("tanggal")) if t.get("tanggal") else "PEND"), st_sel),
                Paragraph(_aman(t.get("keterangan")) + (f"<br/><font color='#666666' size='6.5'>{_aman(t['referensi'])}</font>" if t.get("referensi") else ""), st_sel),
                Paragraph(_aman((t.get("tautan") or {}).get("supplier_nama") or ""), st_sel),
                Paragraph(rupiah(t["debit"]) if t.get("debit") else "", st_kanan),
                Paragraph(rupiah(t["kredit"]) if t.get("kredit") else "", st_kanan),
                Paragraph(rupiah(t["saldo"]) if t.get("saldo") is not None else "", st_kanan)]

    gaya = TableStyle([("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#30363d")), ("VALIGN", (0, 0), (-1, -1), "TOP"),
                       ("LINEBELOW", (0, 1), (-1, -1), 0.25, colors.HexColor("#cccccc")),
                       ("TOPPADDING", (0, 0), (-1, -1), 3), ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
                       ("LEFTPADDING", (0, 0), (-1, -1), 3), ("RIGHTPADDING", (0, 0), (-1, -1), 3)])
    if items:
        tabel = Table([kepala] + [baris(t) for t in items], colWidths=LEBAR_KOLOM, repeatRows=1)
        tabel.setStyle(gaya)
        isi.append(tabel)
    else:
        isi.append(Paragraph("Tidak ada transaksi bertanggal yang cocok dengan kata kunci dan periode ini. Ini <b>bukan berarti belum dibayar</b>: "
                             "nama di keterangan bank sering berbeda dari nama resmi supplier. Coba persingkat kata kunci atau longgarkan periodenya.", st_sub))

    if pend.get("items"):
        isi += [Spacer(1, 12), Paragraph("TRANSAKSI BELUM DIBUKUKAN BCA (PEND)", st_judul), Spacer(1, 3)]
        tp = Table([kepala] + [baris(t) for t in pend["items"]], colWidths=LEBAR_KOLOM, repeatRows=1)
        tp.setStyle(gaya)
        isi.append(tp)

    buf = io.BytesIO()
    kaki = f"{ENTITAS.get(k['entitas'], k['entitas']) if k.get('entitas') else 'PT Alyssa Auto Logistik & CV Alyssa Trans Utama'} · Rekon-Audit"

    class Kanvas(_KanvasBernomor):
        teks_kaki = kaki

    SimpleDocTemplate(buf, pagesize=A4, leftMargin=MARGIN, rightMargin=MARGIN, topMargin=MARGIN, bottomMargin=40,
                      title="Laporan Mutasi Rekening Koran", author="Alyssa Auto Logistik").build(isi, canvasmaker=Kanvas)
    return buf.getvalue()
