"""Pengelompokan rincian Kompensasi per TAGIHAN (No. Invoice), sama seperti tab Selisih Harga.

- Tagihan baru dibuat manual (No. Invoice) dan menampung unit/rincian lewat `tagihan_id` pada item.
- Rincian LAMA (tanpa `tagihan_id`) TIDAK diubah/dipindah: dikelompokkan secara virtual per isi kolom Keterangan / No. Invoice-nya
  (teks sama = 1 grup, huruf besar/kecil & spasi ganda diabaikan). Grup virtual ditandai `legacy=True`.
- Total per grup dihitung tiap baca; tidak disimpan.
"""


def norm_ket(s):
    return " ".join(str(s or "").split()).upper()


def kelompokkan(doc):
    tagihan = [t for t in (doc.get("tagihan") or []) if isinstance(t, dict) and t.get("id")]
    items = [i for i in (doc.get("items") or []) if isinstance(i, dict)]
    groups, by_id, legacy = [], {}, {}
    for t in tagihan:
        g = {"id": t["id"], "no_invoice": t.get("no_invoice") or "", "catatan": t.get("catatan") or "",
             "created_at": t.get("created_at") or "", "legacy": False, "items": []}
        by_id[t["id"]] = g
        groups.append(g)
    for it in items:
        tid = it.get("tagihan_id")
        if tid and tid in by_id:
            by_id[tid]["items"].append(it)
            continue
        key = norm_ket(it.get("keterangan"))
        g = legacy.get(key)
        if g is None:
            g = {"id": "lama:" + (key or "-"), "no_invoice": (it.get("keterangan") or "").strip() or "(tanpa nomor)",
                 "catatan": "", "created_at": "", "legacy": True, "items": []}
            legacy[key] = g
            groups.append(g)
        g["items"].append(it)
    for g in groups:
        g["total_kita"] = sum((i.get("nilai") or 0) for i in g["items"] if i.get("arah") == "kita_ke_mereka")
        g["total_mereka"] = sum((i.get("nilai") or 0) for i in g["items"] if i.get("arah") == "mereka_ke_kita")
        g["jumlah_unit"] = len(g["items"])
    return groups
