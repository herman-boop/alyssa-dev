"""Unit yang sama tertagih di lebih dari satu invoice pelanggan yang sama, walau nomornya berbeda (Histori Dokumen > Unit Dobel).

Aturan:
  - Dua invoice sekelompok kalau SEMUA baris yang satu (unit + harga + qty) ada di yang lain.
  - Hanya boleh diarsipkan kalau seluruh barisnya tercakup di invoice yang dipertahankan, supaya tidak ada unit yang jadi tidak tertagih.
  - Yang punya PEMBAYARAN tidak pernah diarsipkan.
  - Arsip = pindah ke `doc_history_deleted`, bisa dikembalikan. Nomor invoice tidak dipakai ulang (penghitung nomor tidak mundur).
"""
import re
from collections import Counter
from datetime import datetime, timezone

from doc_duplikat import DELETED, kunci_pelanggan

RE_LABEL = re.compile(r"NO\.?\s*RANGKA\s*:?\s*([A-Z0-9][A-Z0-9\-]{4,29})")
RE_RANGKA = re.compile(r"\b(?=[A-Z0-9]*[A-Z])(?=(?:[A-Z]*\d){4})[A-Z0-9]{10,20}\b")
RE_NOPOL = re.compile(r"\b([A-Z]{1,2})\s?(\d{1,4})\s?([A-Z]{1,3})\b")
PROJ = {"_id": 0, "id": 1, "no_dokumen": 1, "customer": 1, "created_at": 1, "lines": 1, "payments": 1, "meta.withTax": 1, "meta.withPph23": 1}


def _int(v, bawaan=0):
    try:
        return int(v if v not in (None, "") else bawaan)
    except (TypeError, ValueError):
        return bawaan


def _teks(l):
    return " ".join(re.sub(r"<[^>]*>", " ", str(l.get("ket") or l.get("nama") or "")).upper().split())


def unit_baris(l):
    """(kunci, label). Kunci = no. rangka, kalau tidak ada nopol, kalau tidak ada seluruh teksnya."""
    t = _teks(l)
    if not l.get("tambahan"):
        m = RE_LABEL.search(t)
        r = m.group(1) if m else (RE_RANGKA.findall(t) or [""])[-1]
        p = RE_NOPOL.search(re.sub(r"\([^)]*\)", " ", t.replace(r, " ") if r else t))
        nopol = " ".join(p.groups()) if p else ""
        if r or nopol:
            return (r or nopol.replace(" ", "")), (nopol or r)
    return "T:" + re.sub(r"[^A-Z0-9]", "", t), t[:60]


def isi(d):
    return Counter((unit_baris(l)[0], _int(l.get("harga")), _int(l.get("qty"), 1)) for l in d.get("lines") or [])


def tercakup(a, b):
    """Semua baris a ada di b."""
    return all(b[k] >= n for k, n in a.items())


def _saran(docs, isian):
    bayar = [d for d in docs if d.get("payments")]
    return max(bayar or docs, key=lambda d: (sum(isian[d["id"]].values()), d.get("created_at") or ""))["id"]


async def daftar(db):
    per = {}
    async for d in db.doc_history.find({"jenis": "invoice"}, PROJ):
        if d.get("lines") and d.get("id"):
            per.setdefault(kunci_pelanggan(d.get("customer")), []).append(d)
    out = []
    for docs in per.values():
        isian = {d["id"]: isi(d) for d in docs}
        induk = {d["id"]: d["id"] for d in docs}

        def akar(x):
            while induk[x] != x:
                x = induk[x]
            return x
        cakup = {d["id"]: [] for d in docs}
        for a in docs:
            for b in docs:
                if a["id"] != b["id"] and tercakup(isian[a["id"]], isian[b["id"]]):
                    cakup[b["id"]].append(a["id"])
                    induk[akar(a["id"])] = akar(b["id"])
        grup = {}
        for d in docs:
            grup.setdefault(akar(d["id"]), []).append(d)
        for g in grup.values():
            if len(g) < 2:
                continue
            g.sort(key=lambda d: d.get("created_at") or "", reverse=True)
            out.append({
                "key": "|".join(sorted(d["id"] for d in g)), "customer": g[0].get("customer") or "", "saran": _saran(g, isian),
                "items": [{"id": d["id"], "no_dokumen": d.get("no_dokumen") or "", "created_at": d.get("created_at"), "baris": len(d["lines"]),
                           "subtotal": sum(_int(l.get("harga")) * _int(l.get("qty"), 1) for l in d["lines"]), "pembayaran": len(d.get("payments") or []),
                           "ppn": bool((d.get("meta") or {}).get("withTax")), "pph": bool((d.get("meta") or {}).get("withPph23")),
                           "unit": [unit_baris(l)[1] for l in d["lines"]][:60], "cakup": cakup[d["id"]]} for d in g]})
    out.sort(key=lambda x: x["items"][0]["created_at"] or "", reverse=True)
    return out


async def pindahkan(db, d, alasan, **lain):
    """Salin dulu ke arsip, baru lepas dari histori: kalau terputus di tengah, dokumen tidak pernah hilang."""
    d = {k: v for k, v in d.items() if k != "_id"}
    await db[DELETED].update_one({"id": d["id"]}, {"$set": {**d, "deleted_at": datetime.now(timezone.utc).isoformat(), "alasan": alasan, **lain}}, upsert=True)
    await db.doc_history.delete_one({"id": d["id"]})


async def arsipkan(db, keep_id, ids):
    ids = [i for i in dict.fromkeys(ids or []) if i != keep_id]
    if not ids:
        raise ValueError("Pilih minimal satu invoice yang mau diarsipkan")
    keep = await db.doc_history.find_one({"id": keep_id, "jenis": "invoice"})
    if not keep:
        raise LookupError("Invoice yang dipertahankan tidak ditemukan. Muat ulang daftarnya.")
    docs = []
    for i in ids:                                   # semua diperiksa dulu, baru ada yang dipindah
        d = await db.doc_history.find_one({"id": i, "jenis": "invoice"})
        no = (d or {}).get("no_dokumen") or i
        if not d:
            raise LookupError("Salah satu invoice sudah tidak ada. Muat ulang daftarnya.")
        if d.get("payments"):
            raise ValueError(f"{no} sudah ada pembayaran, tidak bisa diarsipkan")
        if kunci_pelanggan(d.get("customer")) != kunci_pelanggan(keep.get("customer")) or not d.get("lines") or not tercakup(isi(d), isi(keep)):
            raise ValueError(f"{no} punya unit atau harga yang tidak ada di {keep.get('no_dokumen')}, jadi tidak bisa diarsipkan")
        docs.append(d)
    for d in docs:
        await pindahkan(db, d, "unit dobel", dipertahankan=keep_id, dipertahankan_no=keep.get("no_dokumen") or "")
    return {"diarsipkan": len(docs), "dipertahankan": keep.get("no_dokumen") or ""}


async def arsip(db, limit=300):
    out = []
    async for d in db[DELETED].find({}, {**PROJ, "jenis": 1, "deleted_at": 1, "alasan": 1, "dipertahankan_no": 1}).sort("deleted_at", -1).limit(limit):
        out.append({"id": d.get("id"), "no_dokumen": d.get("no_dokumen") or "", "customer": d.get("customer") or "", "jenis": d.get("jenis") or "", "baris": len(d.get("lines") or []),
                    "subtotal": sum(_int(l.get("harga")) * _int(l.get("qty"), 1) for l in d.get("lines") or []), "deleted_at": d.get("deleted_at"), "alasan": d.get("alasan") or "", "dipertahankan_no": d.get("dipertahankan_no") or ""})
    return out


async def pulihkan(db, doc_id):
    d = await db[DELETED].find_one({"id": doc_id})
    if not d:
        raise LookupError("Dokumen tidak ada di arsip")
    if not await db.doc_history.find_one({"id": doc_id}):
        await db.doc_history.insert_one({k: v for k, v in d.items() if k not in ("_id", "deleted_at", "deleted_by", "alasan", "dipertahankan", "dipertahankan_no")})
    await db[DELETED].delete_one({"id": doc_id})
    return {"ok": True, "no_dokumen": d.get("no_dokumen") or ""}
