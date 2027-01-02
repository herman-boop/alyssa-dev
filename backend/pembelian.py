"""Pembelian supplier per nomor (gaya Mekari Jurnal): sekali simpan = 1 nomor pembelian (FP...) berisi banyak unit.
Logika murni (tanpa I/O). Disimpan sebagai projek supplier berjenis "pembelian", jadi pembayaran, Rekon, dan laporan
yang sudah ada tetap jalan. Projek jenis ini tidak pernah menjadi 'projek aktif' penampung unit lepas (lihat
server._get_or_create_active_project), supaya isi satu nomor tidak bertambah sendiri."""
import re

JENIS = "pembelian"
MAX_UNIT = 200
ISIAN = ("vehicle_type", "nopol", "no_rangka", "asal_kota", "tujuan_kota", "catatan")
_TGL = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def _t(v, n):
    return re.sub(r"\s+", " ", str(v if v is not None else "")).strip()[:n]


def tanggal(v):
    s = str(v or "").strip()
    return s if _TGL.match(s) else ""


def bersihkan(items):
    """-> (baris bersih, daftar kesalahan). Baris yang kosong semua dilewati; nomor baris di pesan = urutan di layar."""
    out, err = [], []
    if not isinstance(items, list):
        return [], ["Isi minimal 1 unit"]
    if len(items) > MAX_UNIT:
        return [], [f"Maksimal {MAX_UNIT} unit per pembelian"]
    for i, r in enumerate(items, 1):
        r = r if isinstance(r, dict) else {}
        try:
            harga = int(r.get("total_harga") or 0)
        except (TypeError, ValueError):
            err.append(f"Baris {i}: harga tidak valid")
            continue
        b = {"vehicle_type": _t(r.get("vehicle_type"), 120), "nopol": _t(r.get("nopol"), 40).upper(),
             "no_rangka": _t(r.get("no_rangka"), 40).upper(), "asal_kota": _t(r.get("asal_kota"), 120),
             "tujuan_kota": _t(r.get("tujuan_kota"), 120), "catatan": _t(r.get("catatan"), 300)}
        ada = bool(b["vehicle_type"] or b["nopol"] or b["no_rangka"] or b["catatan"])
        if not ada and not harga:
            continue
        if not ada:
            err.append(f"Baris {i}: isi unit, nopol, atau keterangan")
        elif harga <= 0:
            err.append(f"Baris {i}: harga belum diisi")
        else:
            out.append({**b, "total_harga": harga})
    if not out and not err:
        err.append("Isi minimal 1 unit")
    return out, err


def susun(baris, kepala, *, new_id, no_faktur, tgl, entity_id, now_iso):
    """-> (projek, daftar job). kepala = isian yang berlaku untuk semua unit."""
    proj = {"id": new_id(), "nama": no_faktur, "status": "open", "jenis": JENIS, "no_faktur": no_faktur,
            "tanggal": tgl, "jatuh_tempo": tanggal(kepala.get("jatuh_tempo")) or None, "catatan": _t(kepala.get("catatan"), 300),
            "key": _t(kepala.get("key"), 80), "created_at": now_iso, "closed_at": None}
    jobs = [{"id": new_id(), "project_id": proj["id"], **b, "tanggal": tgl, "tag": _t(kepala.get("tag"), 60),
             "no_invoice_supplier": _t(kepala.get("no_invoice_supplier"), 60), "entity_id": entity_id,
             "selisih_deal": None, "selisih_invoice": None, "order_id": None, "customer_ref": "",
             "ppn_enabled": bool(kepala.get("ppn_enabled")), "ppn_rate": None,
             "pph23_enabled": bool(kepala.get("pph23_enabled")), "pph23_rate": None, "payments": []} for b in baris]
    return proj, jobs


def daftar(doc, jobs):
    """Daftar pembelian satu supplier. jobs = hasil _supplier_job_totals (sudah termasuk alokasi Rekon).
    Projek lama yang belum bernomor ikut tampil (no_faktur kosong) supaya tidak ada utang yang terlewat."""
    out = []
    projs = {p.get("id"): p for p in (doc.get("projects") or [])}
    grup = {}
    for j in jobs:
        pid = j.get("project_id")
        grup.setdefault(pid if pid in projs else "", []).append(j)
    for pid, js in grup.items():
        p = projs.get(pid) or {}
        units, total, bayar, sisa = [], 0, 0, 0
        for j in js:
            n = j.get("net_transfer") or 0
            s = max(0, j.get("sisa") or 0)
            b = j.get("total_terbayar") or 0
            total += n; bayar += b; sisa += s
            units.append({"id": j.get("id"), "vehicle_type": j.get("vehicle_type") or "", "nopol": j.get("nopol") or "",
                          "no_rangka": j.get("no_rangka") or "", "asal_kota": j.get("asal_kota") or "", "tujuan_kota": j.get("tujuan_kota") or "",
                          "catatan": j.get("catatan") or "", "tanggal": j.get("tanggal") or "", "total": n, "dibayar": b, "sisa": s})
        inv = sorted({(j.get("no_invoice_supplier") or "").strip() for j in js} - {""})
        out.append({"id": pid, "no_faktur": p.get("no_faktur") or "", "nama": p.get("nama") or "Tanpa kelompok",
                    "supplier_id": doc.get("id"), "supplier_nama": doc.get("nama") or "-",
                    "tanggal": p.get("tanggal") or min([u["tanggal"] for u in units if u["tanggal"]] or [str(p.get("created_at") or "")[:10]]),
                    "jatuh_tempo": p.get("jatuh_tempo") or "", "no_invoice_supplier": ", ".join(inv), "catatan": p.get("catatan") or "",
                    "units": units, "total": total, "dibayar": bayar, "sisa": sisa,
                    "status": "lunas" if total > 0 and sisa <= 0 else ("sebagian" if bayar > 0 else "belum")})
    return out
