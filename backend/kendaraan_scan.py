"""Foto mobil dan STNK untuk Surat Pengantar Driver (AI vision): di mana mobilnya, di mana 4 sudut STNK, dan nopolnya.

Murni fungsi: tidak menyentuh database dan tidak menyimpan foto. Frontend memotong / meluruskan dari foto asli, admin memeriksa hasilnya,
baru diunggah. Yang meragukan = None supaya frontend memakai cadangan, bukan menebak."""
import re

import driver_scan

JENIS = ("mobil", "stnk")
PROMPT = {
    "mobil": (
        "Foto ini memuat satu kendaraan (mobil, truk, atau truk pengangkut alat berat) di Indonesia. Bisa berupa tangkapan layar chat yang memuat beberapa foto. "
        'Balas HANYA dengan JSON valid, tanpa penjelasan, bentuk: {"ada":true,"box":[0,0,1,1],"nopol":""}\n'
        "- box = [x, y, lebar, tinggi] persegi panjang yang membungkus SELURUH kendaraan utama termasuk muatannya, roda, spion, dan lampu atap, dalam pecahan 0..1 terhadap lebar dan tinggi foto.\n"
        "- Kalau foto mobilnya ada di dalam tangkapan layar, box tidak boleh keluar dari foto mobil itu (jangan memasukkan tombol, chat, atau foto lain).\n"),
    "stnk": (
        "Foto ini memuat STNK Indonesia (Surat Tanda Nomor Kendaraan), sering terbuka bersama lembar bukti pelunasan pajak di bawahnya. Bisa berupa tangkapan layar chat yang memuat beberapa foto. "
        'Balas HANYA dengan JSON valid, tanpa penjelasan, bentuk: {"ada":true,"sudut":[[0,0],[1,0],[1,1],[0,1]],"nopol":""}\n'
        "- sudut = EMPAT SUDUT lembar itu tepat di tepi kertasnya, [x,y] pecahan 0..1 terhadap lebar dan tinggi foto, berurutan kiri-atas, kanan-atas, kanan-bawah, kiri-bawah menurut posisi TEKS saat dibaca tegak "
        "(kalau lembarnya miring atau terputar, 'atas' tetap sisi judul 'SURAT TANDA NOMOR KENDARAAN BERMOTOR').\n"
        "- Kalau STNK dan lembar pajak masih tersambung atau berdempetan, bungkus keduanya. Jangan memasukkan meja, jok, tangan, atau dokumen lain.\n"),
}
AKHIR = ("- nopol = nomor polisi persis seperti terbaca, contoh \"B 9123 XYZ\". JANGAN menebak: kosongkan kalau ada huruf atau angka yang tidak jelas.\n"
         "- Kalau yang diminta tidak ada di foto, ada = false.")
RE_NOPOL = re.compile(r"^([A-Z]{1,2})(\d{1,4})([A-Z]{0,3})$")


def nopol(v) -> str:
    m = RE_NOPOL.match(re.sub(r"[^A-Z0-9]", "", str(v or "").upper()))
    return " ".join(x for x in m.groups() if x) if m else ""


def _kotak(v):
    """Kotak mobil. None = tidak masuk akal; frontend lalu memotong dari tengah foto."""
    try:
        x, y, w, h = [float(t) for t in v]
    except Exception:
        return None
    x, y = max(0.0, min(1.0, x)), max(0.0, min(1.0, y))
    w, h = min(w, 1.0 - x), min(h, 1.0 - y)
    return [round(t, 4) for t in (x, y, w, h)] if w >= 0.1 and h >= 0.08 else None


def baca(data: bytes, media: str, jenis: str, key: str, model: str, post) -> dict:
    raw = driver_scan.call_ai(data, media, key, model, post, prompt=PROMPT[jenis] + AKHIR)
    raw = raw if isinstance(raw, dict) else {}
    ada = raw.get("ada") is True
    return {"ada": ada, "nopol": nopol(raw.get("nopol")) if ada else "",
            "box": _kotak(raw.get("box")) if ada and jenis == "mobil" else None,
            "sudut": driver_scan._sudut(raw.get("sudut")) if ada and jenis == "stnk" else None}
