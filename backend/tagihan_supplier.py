"""Tagihan yang diisi supplier sendiri lewat link pribadi (/tagihan/{token}). Logika murni (tanpa I/O).
Tagihan masuk sebagai 'menunggu' di koleksi supplier_tagihan; baru menjadi pembelian (utang) setelah admin menekan Terima."""
import re

import pembelian
from baca_dokumen import bersih_nopol

MAX_UNIT = 50
MAX_MENUNGGU = 30
MIN_HARGA = 10_000            # "350" hampir pasti maksudnya 350.000; jangan diam-diam disimpan sebagai Rp 350
MAX_HARGA = 2_000_000_000


def pecah_unit(v):
    """Satu kolom 'No. Pol / No. Rangka' -> (nopol, no_rangka)."""
    s = re.sub(r"\s+", " ", str(v if v is not None else "")).strip().upper()[:40]
    if not s:
        return "", ""
    return (s, "") if bersih_nopol(s) else ("", s)


def bersihkan(items):
    """-> (baris, kesalahan). Wajib: tipe dan harga. Nopol/rangka, asal, tujuan boleh kosong (mis. biaya solar)."""
    if not isinstance(items, list) or not items:
        return [], ["Isi minimal 1 baris"]
    if len(items) > MAX_UNIT:
        return [], [f"Maksimal {MAX_UNIT} baris sekali kirim"]
    siap, err = [], []
    for i, r in enumerate(items, 1):
        r = r if isinstance(r, dict) else {}
        nopol, rangka = pecah_unit(r.get("unit"))
        tipe = pembelian._t(r.get("tipe"), 120)
        h = r.get("harga")
        if isinstance(h, bool) or not isinstance(h, int):
            err.append(f"Baris {i}: harga belum diisi"); continue
        if not tipe:
            err.append(f"Baris {i}: tipe belum diisi"); continue
        if h < MIN_HARGA:
            err.append(f"Baris {i}: harga terlalu kecil, tulis lengkap (contoh 350.000)"); continue
        if h > MAX_HARGA:
            err.append(f"Baris {i}: harga terlalu besar"); continue
        siap.append({"vehicle_type": tipe, "nopol": nopol, "no_rangka": rangka, "asal_kota": r.get("asal"), "tujuan_kota": r.get("tujuan"), "total_harga": h})
    if err:
        return [], err
    return pembelian.bersihkan(siap)


def _k(*v):
    return "|".join(re.sub(r"[^A-Z0-9]", "", str(x or "").upper()) for x in v)


def input_cepat(tagihan, jobs, maks=12):
    """Pilihan cepat: tipe + rute yang pernah dipakai, terbaru dulu. Harga hanya dari kiriman supplier sendiri;
    dari catatan admin cuma tipe dan rutenya. tagihan = terbaru dulu, jobs = urutan simpan (terlama dulu)."""
    out, ada = [], set()
    baris = [(i, i.get("total_harga")) for t in tagihan for i in (t.get("items") or [])] + [(j, None) for j in reversed(jobs or [])]
    for b, harga in baris:
        tipe = str(b.get("vehicle_type") or "").strip()
        k = _k(tipe, b.get("asal_kota"), b.get("tujuan_kota"))
        if not tipe or k in ada:
            continue
        ada.add(k)
        out.append({"tipe": tipe, "asal": b.get("asal_kota") or "", "tujuan": b.get("tujuan_kota") or "", "harga": harga})
        if len(out) >= maks:
            break
    return out


def pernah(items, jobs):
    """Unit (nopol/rangka) + rute yang sudah tercatat di supplier ini: tanda kemungkinan tagihan dobel."""
    ada = {_k(j.get("nopol") or j.get("no_rangka"), j.get("asal_kota"), j.get("tujuan_kota")) for j in jobs or [] if j.get("nopol") or j.get("no_rangka")}
    return [u for i in items or [] if (u := i.get("nopol") or i.get("no_rangka")) and _k(u, i.get("asal_kota"), i.get("tujuan_kota")) in ada]


def ringkas(t, admin=False):
    d = {k: t.get(k) for k in ("id", "items", "total", "catatan", "created_at", "status", "no_faktur", "alasan")}
    if admin:
        d["supplier_id"] = t.get("supplier_id")
    return d
