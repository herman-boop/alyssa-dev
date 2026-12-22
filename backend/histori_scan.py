"""Catatan Histori Dokumen untuk berkas hasil Scan Dokumen di halaman Order.

Murni fungsi (tanpa database): susun satu record doc_history dari data PESANAN di server, jadi nama pelanggan, entitas, nopol, dan
no. rangka masuk otomatis tanpa diketik. Berkasnya sendiri sudah tersimpan di order.attachments[]; record ini hanya metadata + tautan."""
import uuid

JENIS = "scan"
LABEL = "Scan / BASTK"


def _uniq(vals, maks=10):
    out = []
    for v in vals:
        v = str(v or "").strip()
        if v and v not in out:
            out.append(v)
    return out[:maks]


def nopol_rangka(order: dict):
    """Nopol & no. rangka dari field pesanan (lama) dan units[] (baru), tanpa duplikat, maksimal 10 tiap jenis."""
    units = [u for u in (order.get("units") or []) if isinstance(u, dict)]
    return (_uniq([order.get("nopol")] + [u.get("nopol") for u in units]),
            _uniq([order.get("no_rangka")] + [u.get("no_rangka") for u in units]))


def lampiran_order(order: dict, url: str):
    """Entri order.attachments[] dengan url itu, atau None. Mencegah mencatat tautan sembarangan ke histori."""
    for a in order.get("attachments") or []:
        if isinstance(a, dict) and a.get("url") == url:
            return a
    return None


def bangun_record(order: dict, lampiran: dict, now_iso: str) -> dict:
    nopol, rangka = nopol_rangka(order)
    nama = (order.get("customer_nama") or "").strip()
    fn = (lampiran.get("filename") or "berkas")[:120]
    meta = {
        "order_id": order.get("order_id") or "",
        "customer_nama": nama[:200],
        "nopol": ", ".join(nopol),
        "no_rangka": ", ".join(rangka),
        "file_url": lampiran.get("url") or "",
        "file_name": fn,
        "file_tipe": "pdf" if fn.lower().endswith(".pdf") else "gambar",
        "label": lampiran.get("label") or "Scan",
        "tanggal_upload": lampiran.get("ts") or now_iso,
    }
    if order.get("entity_id"):
        meta["entity_id"] = order["entity_id"]
    return {
        "id": "DOC-" + uuid.uuid4().hex[:10],
        "jenis": JENIS, "jenis_label": LABEL,
        "no_dokumen": (order.get("order_id") or "")[:80],
        "judul": fn,
        "customer": nama[:200],
        "meta": meta, "units": [], "lines": [],
        "order_ids": [order.get("order_id")] if order.get("order_id") else [],
        "created_at": now_iso,
    }


def kandidat_impor(orders, sudah: set):
    """Berkas lama yang layak diimpor ke Histori: label "Scan" (label dari tombol Scan Berkas) dan belum tercatat.
    `sudah` = himpunan (order_id, url) yang sudah ada di Histori. Berkas dengan label lain (mis. unggahan pelanggan) tidak disentuh."""
    out = []
    for o in orders:
        oid = o.get("order_id")
        for a in o.get("attachments") or []:
            if not isinstance(a, dict) or not a.get("url"):
                continue
            if str(a.get("label") or "").strip().lower() != "scan":
                continue
            if (oid, a["url"]) in sudah:
                continue
            out.append((o, a))
    return out
