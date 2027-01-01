"""Biaya tambahan satu unit (uang makan driver saat mobil rusak, parkir, derek, dll.), input cepat dari PO.
Dua cara, supaya hutang ke supplier tidak rancu:
- "tambahan": uang tambahan dari kita. Dicatat atas nama penerimanya sendiri sebagai HPP unit itu dan langsung lunas.
- "jatah":    bagian supplier yang ditransfer langsung ke driver. Dicatat sebagai pembayaran di tagihan supplier, HPP tidak bertambah.
Kas berkurang otomatis lewat buku_besar.sinkron karena keduanya adalah pembayaran supplier biasa."""
import re
import uuid

KATEGORI = "Biaya tambahan unit"


def _n(v):
    return re.sub(r"[^A-Z0-9]", "", str(v or "").upper())


def _s(v, n=120):
    return re.sub(r"\s+", " ", str(v if v is not None else "")).strip()[:n]


def daftar_unit(orders, trips, suppliers, totals, maks=3000):
    """-> satu baris per unit dari PO, terbaru dulu, beserta nama driver dan tagihan supplier yang masih bersisa untuk unit itu."""
    trip = {t.get("order_id"): t for t in trips}
    tagihan = {}
    for s in suppliers:
        for j in s.get("jobs") or []:
            k = [x for x in (_n(j.get("nopol")), _n(j.get("no_rangka"))) if x]
            if not k or j.get("kategori") == KATEGORI:
                continue
            x = totals(s, j)
            if x["sisa"] > 0:
                isi = {"supplier_id": s["id"], "nama": s.get("nama") or "", "job_id": j["id"], "sisa": x["sisa"], "rute": " ke ".join(y for y in (j.get("asal_kota"), j.get("tujuan_kota")) if y)}
                for y in set(k):
                    tagihan.setdefault(y, []).append(isi)
    out = []
    for o in sorted(orders, key=lambda x: str(x.get("created_at") or ""), reverse=True):
        if str(o.get("status") or "").upper() in ("CANCELLED", "BATAL"):
            continue
        t = trip.get(o.get("order_id")) or {}
        for u in o.get("units") or [{**o, "unit_id": "legacy"}]:
            k = [x for x in (_n(u.get("nopol")), _n(u.get("no_rangka"))) if x]
            lihat = {b["job_id"]: b for y in k for b in tagihan.get(y, [])}
            out.append({"order_id": o.get("order_id"), "unit_id": u.get("unit_id") or "legacy", "trip_id": o.get("trip_id") or t.get("trip_id"),
                        "unit": " ".join(x for x in (_s(u.get("vehicle_type")), _s(u.get("tipe_model"))) if x), "nopol": _s(u.get("nopol")), "no_rangka": _s(u.get("no_rangka")),
                        "asal": _s(u.get("asal_kota") or o.get("asal_kota")), "tujuan": _s(u.get("tujuan_kota") or o.get("tujuan_kota")), "customer": _s(o.get("customer_nama")),
                        "customer_id": o.get("customer_id"), "entity_id": o.get("entity_id") or "", "driver": _s(t.get("nama_driver") or o.get("nama_driver")), "tagihan": list(lihat.values())})
            if len(out) >= maks:
                return out
    return out


def id_dari(key):
    """Kunci per formulir -> id tetap, supaya tombol yang tertekan dua kali tidak menjadi dua catatan."""
    k = _s(key, 80)
    if len(k) < 8:
        raise ValueError("Muat ulang halaman lalu coba lagi")
    return "bu" + uuid.uuid5(uuid.NAMESPACE_URL, k).hex[:12]


def bayar(pid, nominal, tanggal, catatan, bukti):
    return {"id": pid, "amount": nominal, "catatan": catatan, "bukti_url": bukti, "tanggal": tanggal, "tipe": "transfer", "metode": "Transfer", "source": "biaya-unit"}


def job(jid, u, nominal, tanggal, catatan, project_id):
    return {"id": jid, "project_id": project_id, "vehicle_type": u["unit"], "nopol": u["nopol"].upper(), "no_rangka": u["no_rangka"].upper(), "asal_kota": u["asal"], "tujuan_kota": u["tujuan"],
            "total_harga": nominal, "catatan": catatan, "tanggal": tanggal, "payments": [], "trip_id": u["trip_id"], "order_id": u["order_id"], "customer_id": u["customer_id"],
            "customer_nama": u["customer"], "entity_id": u["entity_id"], "kategori": KATEGORI, "klasifikasi": "Vendor Cost", "source": "biaya-unit"}
