"""Saran ketik (input cepat) halaman Supplier. Logika murni: disusun dari data yang sudah tersimpan, jadi nilai baru yang
disimpan langsung ikut jadi saran dan nilai yang dihapus ikut hilang. Urutan: paling sering dipakai, lalu terbaru."""
import re

import biaya_unit

MAKS = 1500


def _k(v):
    return re.sub(r"\s+", " ", str(v if v is not None else "")).strip()


def _tambah(d, kunci, v, t, **isi):
    """Hitung pemakaian; ejaan dan isi mengikuti pemakaian terbaru."""
    x = d.setdefault(kunci, {"v": v, "n": 0, "t": "", **isi})
    x["n"] += 1
    if t >= x["t"]:
        x.update(v=v, t=t, **isi)


def _urut(d):
    return sorted(sorted(d.values(), key=lambda x: x["t"], reverse=True), key=lambda x: -x["n"])[:MAKS]


def susun(suppliers, kontak=()):
    """-> {supplier, item, unit, kota, catatan, bank}. item = tipe + rute per supplier beserta harga terakhirnya."""
    rek = {}
    for c in kontak:
        k = _k(c.get("nama")).upper()
        if k and (c.get("bank") or c.get("no_rekening") or c.get("no_hp")):
            rek.setdefault(k, c)
    sup, item, unit, kota, cat, bank = [], {}, {}, {}, {}, {}
    for s in suppliers:
        jobs, akhir = s.get("jobs") or [], ""
        for j in jobs:
            t = str(j.get("tanggal") or "")[:10]
            akhir = max(akhir, t)
            u, a, b, c = (_k(j.get(f)) for f in ("vehicle_type", "asal_kota", "tujuan_kota", "catatan"))
            if u and j.get("kategori") != biaya_unit.KATEGORI:          # uang makan dll. bukan harga deal
                _tambah(unit, u.upper(), u, t)
                harga = j.get("harga_deal") if j.get("harga_deal") is not None else j.get("total_harga")
                _tambah(item, (s.get("id"), u.upper(), a.upper(), b.upper()), u, t, sid=s.get("id"), asal=a, tujuan=b, harga=int(harga or 0))
            for x in (a, b):
                if x:
                    _tambah(kota, x.upper(), x, t)
            if c:
                _tambah(cat, c.upper(), c[:300], t)
            for p in j.get("payments") or []:
                if _k(p.get("bank")):
                    _tambah(bank, _k(p.get("bank")).upper(), _k(p.get("bank")), str(p.get("tanggal") or "")[:10])
        c = rek.get(_k(s.get("nama")).upper()) or {}
        sup.append({"id": s.get("id"), "v": s.get("nama") or "-", "n": len(jobs), "t": akhir, "no_hp": s.get("no_hp") or c.get("no_hp") or "",
                    "bank": c.get("bank") or "", "no_rekening": c.get("no_rekening") or ""})
    sup.sort(key=lambda x: x["t"], reverse=True)
    sup.sort(key=lambda x: -x["n"])
    return {"supplier": sup, "item": _urut(item), "unit": _urut(unit), "kota": _urut(kota), "catatan": _urut(cat), "bank": _urut(bank)}
