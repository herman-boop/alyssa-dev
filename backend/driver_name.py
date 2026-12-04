"""Nama driver efektif untuk BASTK / tracking pelanggan.

BASTK memakai `trip.nama_driver`, yang hanya disalin dari order saat order dijadikan trip. Nama driver yang diisi di bagian
awal input (kolom Nama Driver / chip DRIVER di PO, rombongan per unit di leg, atau driver leg) sering belum sampai ke trip,
sehingga BASTK menampilkan "—". Fungsi murni ini memilih nama dari semua sumber yang SUDAH ada, tanpa mengubah data apa pun.
"""
import re

_KODE_MASTER = re.compile(r"^DRV-[A-Z0-9]+$", re.I)


def _s(v):
    return " ".join(str(v or "").split())


def _key(v):
    return re.sub(r"[^A-Z0-9]", "", str(v or "").upper())


def _unit_cocok(ids, unit_text):
    u = _key(unit_text)
    return bool(u) and any(x == u or (len(x) >= 6 and x in u) or (len(u) >= 6 and u in x) for x in ids)


def resolve_nama_driver(trip, order=None, master_nama=""):
    """Urutan: nama di trip > rombongan leg/unit yang cocok dengan nopol/rangka trip > driver leg (leg aktif dulu) >
    nama di order > master driver / teks driver_id (bukan kode DRV-xxxx). Return "" bila memang belum ada."""
    trip = trip or {}
    order = order or {}
    nm = _s(trip.get("nama_driver"))
    if nm:
        return nm
    legs = [l for l in (trip.get("legs") or []) if isinstance(l, dict)]
    ids = [x for x in (_key(trip.get("nopol")), _key(trip.get("no_rangka"))) if x]
    for l in legs:                                   # rombongan per unit yang cocok dengan unit trip ini
        for d in (l.get("drivers") or []):
            if isinstance(d, dict) and _s(d.get("driver")) and _unit_cocok(ids, d.get("unit")):
                return _s(d.get("driver"))
    for u in (trip.get("units") or []):              # unit di trip yang cocok
        if isinstance(u, dict) and _s(u.get("driver") or u.get("nama_driver")) and (not ids or _unit_cocok(ids, u.get("nopol")) or _unit_cocok(ids, u.get("no_rangka"))):
            return _s(u.get("driver") or u.get("nama_driver"))
    aktif = [l for l in legs if re.search(r"berlangsung|berjalan|berangkat|sedang", str(l.get("status") or ""), re.I)]
    for l in aktif + legs:                           # driver leg (leg aktif dulu)
        if _s(l.get("driver")):
            return _s(l.get("driver"))
    nm = _s(order.get("nama_driver"))
    if nm:
        return nm
    nm = _s(master_nama)
    if nm:
        return nm
    for did in (_s(trip.get("driver_id")), _s(order.get("driver_id"))):
        if did and not _KODE_MASTER.match(did):
            return did
    return ""
