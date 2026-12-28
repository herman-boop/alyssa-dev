"""
project_biaya.py — PROJECT: catat nilai kontrak + seluruh biaya satu project untuk
mengukur margin. TERISOLASI: koleksi `projects` sendiri, tidak menyentuh order,
trip, supplier, Kas & Bank, maupun Laba Rugi (tidak ada hitung ganda).

Fungsi murni (tanpa DB) di atas, akses DB di bawah.
Hapus = soft (`voided`), tidak ada hard-delete.
"""

import re
import uuid
from datetime import datetime, timezone

COLL = "projects"

KATEGORI = {
    "alat_berat": "Alat Berat",
    "kendaraan": "Pengiriman Kendaraan",
}

# Pilihan jenis biaya per kategori (key, label). "lain" = label diketik manual.
JENIS_BIAYA = {
    "alat_berat": [
        ("kapal", "Biaya Kapal"),
        ("self_loader", "Self Loader"),
        ("lowbed", "Lowbed"),
        ("dolly", "Dolly"),
        ("lain", "Biaya Lain-lain"),
    ],
    "kendaraan": [
        ("self_drive", "Self Drive"),
        ("kapal", "Biaya Kapal"),
        ("towing", "Towing Car"),
        ("car_carrier", "Car Carrier"),
        ("lain", "Biaya Lain-lain"),
    ],
}

STATUS = ("berjalan", "selesai", "batal")


def _int(v):
    """Angka rupiah dari input bebas ("1.500.000", 1500000, "1500000,5") → int >= 0."""
    if v is None or isinstance(v, bool):
        return 0
    if isinstance(v, (int, float)):
        return max(0, int(round(v)))
    s = re.sub(r"[^\d,.-]", "", str(v))
    if not s or s in ("-", ",", "."):
        return 0
    # pemisah ribuan titik / desimal koma (format Indonesia)
    if "," in s:
        s = s.replace(".", "").split(",")[0]
    else:
        s = s.replace(".", "")
    try:
        return max(0, int(s))
    except ValueError:
        return 0


def _s(v, n=200):
    return str(v or "").strip()[:n]


def label_jenis(kategori, key):
    for k, lbl in JENIS_BIAYA.get(kategori, []):
        if k == key:
            return lbl
    return ""


def bersihkan_biaya(kategori, rows):
    """Rapikan baris biaya. Jenis tak dikenal → "lain". Baris tanpa nominal dan tanpa
    label dibuang. Baris "lain" wajib label manual (kalau kosong: "Biaya Lain-lain")."""
    valid = {k for k, _ in JENIS_BIAYA.get(kategori, [])}
    out = []
    for r in (rows or []):
        if not isinstance(r, dict):
            continue
        jenis = _s(r.get("jenis"), 30)
        if jenis not in valid:
            jenis = "lain"
        amount = _int(r.get("amount"))
        ket = _s(r.get("keterangan"), 300)
        if jenis == "lain":
            label = _s(r.get("label"), 80) or "Biaya Lain-lain"
        else:
            label = label_jenis(kategori, jenis)
        if amount == 0 and not ket and not _s(r.get("label"), 80):
            continue
        out.append({
            "id": _s(r.get("id"), 40) or uuid.uuid4().hex[:12],
            "jenis": jenis, "label": label, "amount": amount, "keterangan": ket,
        })
    return out


def hitung(p):
    """Ringkasan angka satu project: total biaya, margin Rp, margin %."""
    nilai = _int(p.get("nilai_kontrak"))
    total = sum(_int(b.get("amount")) for b in (p.get("biaya") or []))
    margin = nilai - total
    pct = round(margin * 100.0 / nilai, 1) if nilai > 0 else None
    per_jenis = {}
    for b in (p.get("biaya") or []):
        k = b.get("label") or b.get("jenis") or "-"
        per_jenis[k] = per_jenis.get(k, 0) + _int(b.get("amount"))
    return {"nilai_kontrak": nilai, "total_biaya": total, "margin": margin,
            "margin_pct": pct, "per_jenis": per_jenis}


def normalisasi(payload, lama=None):
    """Payload bebas → dokumen project bersih. Raise ValueError kalau tak valid."""
    p = payload or {}
    kategori = _s(p.get("kategori"), 20) or (lama or {}).get("kategori") or "alat_berat"
    if kategori not in KATEGORI:
        raise ValueError("Kategori harus alat_berat atau kendaraan")
    nama = _s(p.get("nama"), 150)
    if not nama:
        raise ValueError("Nama project wajib diisi")
    status = _s(p.get("status"), 20) or "berjalan"
    if status not in STATUS:
        raise ValueError("Status tidak dikenal")
    tgl = _s(p.get("tanggal"), 10)
    if tgl and not re.fullmatch(r"\d{4}-\d{2}-\d{2}", tgl):
        raise ValueError("Tanggal harus berformat YYYY-MM-DD")
    return {
        "nama": nama,
        "pelanggan": _s(p.get("pelanggan"), 150),
        "kategori": kategori,
        "status": status,
        "tanggal": tgl,
        "asal": _s(p.get("asal"), 100),
        "tujuan": _s(p.get("tujuan"), 100),
        "catatan": _s(p.get("catatan"), 600),
        "nilai_kontrak": _int(p.get("nilai_kontrak")),
        "biaya": bersihkan_biaya(kategori, p.get("biaya")),
    }


def _now():
    return datetime.now(timezone.utc).isoformat()


def _pub(d):
    d = {k: v for k, v in d.items() if k != "_id"}
    d["hitung"] = hitung(d)
    return d


async def list_projects(db, status=None, q=None):
    filt = {"voided": {"$ne": True}}
    if status in STATUS:
        filt["status"] = status
    rows = []
    async for d in db[COLL].find(filt, {"_id": 0}).sort("created_at", -1):
        rows.append(_pub(d))
    if q:
        t = q.strip().lower()
        rows = [r for r in rows if t in (r.get("nama", "") + " " + r.get("pelanggan", "")).lower()]
    return {"count": len(rows), "items": rows}


async def create_project(db, payload, by=""):
    doc = normalisasi(payload)
    doc.update({"id": "PRJ-" + uuid.uuid4().hex[:8].upper(), "created_at": _now(),
                "updated_at": _now(), "created_by": by, "voided": False})
    await db[COLL].insert_one(dict(doc))
    return _pub(doc)


async def update_project(db, pid, payload):
    lama = await db[COLL].find_one({"id": pid, "voided": {"$ne": True}}, {"_id": 0})
    if not lama:
        raise LookupError("Project tidak ditemukan")
    baru = normalisasi(payload, lama)
    baru["updated_at"] = _now()
    await db[COLL].update_one({"id": pid}, {"$set": baru})
    lama.update(baru)
    return _pub(lama)


async def void_project(db, pid, by=""):
    res = await db[COLL].update_one(
        {"id": pid, "voided": {"$ne": True}},
        {"$set": {"voided": True, "voided_at": _now(), "voided_by": by}})
    if not res.matched_count:
        raise LookupError("Project tidak ditemukan")
    return {"ok": True}


async def ensure_indexes(db):
    await db[COLL].create_index("id", unique=True)
    await db[COLL].create_index("created_at")
