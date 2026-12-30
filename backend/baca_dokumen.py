"""Baca isi foto dokumen (AI vision) untuk Scan Berkas: berapa lembar kertas di foto, di mana sudut tiap lembar,
dan apa jenis / nomor dokumen / nopol / tanggalnya (untuk nama berkas otomatis).

Murni fungsi: prompt, pemanggilan API (post bisa disuntik utk tes), dan validasi hasil. Tidak menyentuh database dan tidak
menyimpan foto. Jawaban AI TIDAK dipercaya mentah: tiap field dibersihkan dan dicek format; yang meragukan dibuang
(None) supaya frontend memakai cadangan, bukan menebak."""
import base64
import json
import re
from datetime import date

import kertas_scan

JENIS = ("BAST", "BASTK", "DO", "INVOICE", "PO", "SURAT_JALAN", "CEKLIST", "FAKTUR_PAJAK", "KWITANSI", "POD", "LAINNYA")
MAKS_LEMBAR = 6
ALLOWED_MEDIA = kertas_scan.ALLOWED_MEDIA
MAX_BYTES = kertas_scan.MAX_BYTES

PROMPT = (
    "Foto ini berisi satu atau beberapa lembar dokumen kertas (logistik/transportasi di Indonesia: BAST, BASTK, Delivery Order, "
    "Invoice, Purchase Order, Surat Jalan, Cek List kendaraan, Faktur Pajak, Kwitansi, bukti serah terima/POD). Bisa berupa foto langsung "
    "atau tangkapan layar chat yang memuat beberapa foto dokumen. Balas HANYA dengan JSON valid, tanpa penjelasan, bentuk:\n"
    '{"lembar":[{"top_left":[0.0,0.0],"top_right":[1.0,0.0],"bottom_right":[1.0,1.0],"bottom_left":[0.0,1.0],'
    '"jenis":"BAST","no_dok":"nomor dokumen atau null","nopol":"B 2751 KHH atau null","tanggal":"YYYY-MM-DD atau null"}]}\n'
    "Aturan:\n"
    "- Satu objek per LEMBAR dokumen yang berbeda. Dua lembar di satu foto (mis. BAST dan Cek List berdampingan atau atas-bawah) = dua objek. "
    "Hanya satu lembar = satu objek. Jangan pecah satu lembar jadi beberapa objek.\n"
    f"- Maksimal {MAKS_LEMBAR} lembar. Abaikan tampilan aplikasi chat, bilah status, tombol, jam, dan latar (meja, lantai, kain): itu bukan dokumen.\n"
    "- Koordinat [x,y] pecahan 0.0 sampai 1.0 terhadap LEBAR dan TINGGI foto (x ke kanan, y ke bawah). top_left = sudut lembar paling dekat ke "
    "pojok kiri-atas FOTO, top_right = pojok kanan-atas foto, bottom_right = kanan-bawah, bottom_left = kiri-bawah. Titik harus di tepi luar kertasnya.\n"
    f"- jenis salah satu dari: {', '.join(JENIS)}. Pakai LAINNYA bila tidak yakin.\n"
    "- no_dok: nomor dokumen yang tercetak atau tertulis di judul/kop (No. BAST, No. DO, No. Invoice, No. PO), persis seperti tertulis. null bila tidak ada atau tidak terbaca. JANGAN menebak.\n"
    "- nopol: nomor polisi kendaraan (huruf-angka-huruf, mis. B 2751 KHH). null bila tidak ada atau tidak terbaca. JANGAN menebak.\n"
    "- tanggal: tanggal pada dokumen itu sendiri (bukan cap waktu foto atau jam di layar), format YYYY-MM-DD. null bila tidak ada.\n"
    "- Kalau fotonya BUKAN foto dokumen, yaitu yang difoto adalah kendaraan, orang, atau tempat (termasuk orang yang sedang memegang kertas atau STNK di dekat "
    'mobil), balas {"bukan_dokumen":true,"lembar":[]}. Kalau kertasnya sendiri yang difoto (mengisi sebagian besar foto), itu dokumen.\n'
    "- Jangan mengarang. Lebih baik null daripada salah."
)


def call_ai(data: bytes, media_type: str, key: str, model: str, post) -> dict:
    """Panggil API Anthropic (vision). `post` = requests.post (disuntik supaya bisa dites). Melempar ValueError(pesan) bila gagal."""
    b64 = base64.b64encode(data).decode()
    try:
        r = post(
            "https://api.anthropic.com/v1/messages",
            headers={"x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json"},
            json={"model": model, "max_tokens": 1200,
                  "messages": [{"role": "user", "content": [
                      {"type": "image", "source": {"type": "base64", "media_type": media_type, "data": b64}},
                      {"type": "text", "text": PROMPT}]}]},
            timeout=50,
        )
    except Exception as e:  # jaringan
        raise ValueError(f"Gagal menghubungi layanan AI: {e}")
    if r.status_code != 200:
        raise ValueError(f"Layanan AI menolak permintaan (kode {r.status_code}). Cek ANTHROPIC_API_KEY / model.")
    txt = "".join(c.get("text", "") for c in (r.json().get("content") or []) if c.get("type") == "text").strip()
    a, b = txt.find("{"), txt.rfind("}")
    try:
        return json.loads(txt[a:b + 1])
    except Exception:
        raise ValueError("Jawaban AI tidak terbaca.")


_NOPOL = re.compile(r"^[A-Z]{1,2}\d{1,4}[A-Z]{0,3}$")


def bersih_nopol(v):
    """'b 2751 khh' -> 'B2751KHH'. None bila bentuknya bukan nopol Indonesia."""
    if not isinstance(v, str):
        return None
    s = re.sub(r"[\s.\-]+", "", v.upper())
    return s if _NOPOL.match(s) else None


def bersih_no_dok(v):
    """Pertahankan huruf/angka/'-'/'_'; garis miring jadi '-'. None bila kosong atau tak masuk akal (terlalu pendek/tanpa angka)."""
    if v is None or isinstance(v, bool) or not isinstance(v, (str, int)):
        return None
    s = re.sub(r"[\s]+", "", str(v).strip())
    s = re.sub(r"[/\\]+", "-", s)
    s = re.sub(r"[^A-Za-z0-9_\-]", "", s).strip("-_")
    s = re.sub(r"-{2,}", "-", s)[:40]
    return s if len(s) >= 3 and re.search(r"\d", s) else None


def bersih_tanggal(v):
    """Hanya 'YYYY-MM-DD' tanggal sungguhan, tahun 2000..2100. Selain itu None."""
    if not isinstance(v, str):
        return None
    m = re.match(r"^\s*(\d{4})-(\d{2})-(\d{2})\s*$", v)
    if not m:
        return None
    try:
        d = date(int(m.group(1)), int(m.group(2)), int(m.group(3)))
    except ValueError:
        return None
    return d.isoformat() if 2000 <= d.year <= 2100 else None


_ALIAS = {"CEK_LIST": "CEKLIST", "CHECKLIST": "CEKLIST", "CHECK_LIST": "CEKLIST", "KUITANSI": "KWITANSI", "SJ": "SURAT_JALAN",
          "FP": "FAKTUR_PAJAK", "DELIVERY_ORDER": "DO", "PURCHASE_ORDER": "PO", "BA_SERAH_TERIMA": "BAST"}


def bersih_jenis(v):
    if not isinstance(v, str):
        return None
    s = re.sub(r"[\s\-]+", "_", v.strip().upper())
    s = _ALIAS.get(s, s)
    return s if s in JENIS else None


def _kotak(q):
    xs, ys = [p[0] for p in q], [p[1] for p in q]
    return min(xs), min(ys), max(xs), max(ys)


def _iou(a, b):
    ix = max(0.0, min(a[2], b[2]) - max(a[0], b[0])); iy = max(0.0, min(a[3], b[3]) - max(a[1], b[1]))
    inter = ix * iy
    ua = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - inter
    return inter / ua if ua > 0 else 0.0


def normalisasi(raw, luas_min: float = 0.04):
    """Hasil AI mentah -> {"lembar": [{sudut|None, jenis|None, no_dok|None, nopol|None, tanggal|None}]}, paling banyak MAKS_LEMBAR.
    Lembar yang kotaknya hampir sama dengan lembar lain (IoU > 0,6) dianggap kembar dan dibuang. Urut dari atas ke bawah, lalu kiri ke kanan
    (urutan baca), supaya halaman PDF gabungan berurutan wajar."""
    if isinstance(raw, dict) and raw.get("bukan_dokumen") is True and not raw.get("lembar"):   # foto unit; kalau AI juga menyebut lembar, anggap dokumen
        return {"lembar": [], "bukan_dokumen": True}
    if not isinstance(raw, dict) or not isinstance(raw.get("lembar"), list):
        return {"lembar": []}
    hasil = []
    for it in raw["lembar"][:MAKS_LEMBAR * 2]:
        if not isinstance(it, dict):
            continue
        sudut = kertas_scan.sudut_kertas({"kertas_ada": True, **{k: it.get(k) for k in kertas_scan.KUNCI}}, luas_min=luas_min)
        hasil.append({"sudut": sudut, "jenis": bersih_jenis(it.get("jenis")), "no_dok": bersih_no_dok(it.get("no_dok")),
                      "nopol": bersih_nopol(it.get("nopol")), "tanggal": bersih_tanggal(it.get("tanggal"))})
    unik = []
    for h in hasil:
        if h["sudut"] and any(u["sudut"] and _iou(_kotak(h["sudut"]), _kotak(u["sudut"])) > 0.6 for u in unik):
            continue
        unik.append(h)
    unik = unik[:MAKS_LEMBAR]
    unik.sort(key=lambda h: (round(_kotak(h["sudut"])[1] * 5), _kotak(h["sudut"])[0]) if h["sudut"] else (99, 0))
    return {"lembar": unik}
