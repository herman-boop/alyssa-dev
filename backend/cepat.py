"""Kerja cepat: isian otomatis dokumen dari data yang sudah ada, dan daftar 'Belum beres'. Logika murni (tanpa I/O)."""
import re
from datetime import date, timedelta

import belum_tagih
import biaya_unit
from customer_name import name_key
from unit_dobel import unit_baris

AKTIF = ("DELIVERED", "ON_TRIP")


def _n(v):
    return re.sub(r"[^A-Z0-9]", "", str(v or "").upper())


def _tgl(v):
    s = str(v or "")[:10]
    return s if re.match(r"^\d{4}-\d{2}-\d{2}$", s) else ""


def _rp(v):
    try:
        return max(0, int(round(float(v or 0))))
    except (TypeError, ValueError):
        return 0


def tanggal_invoice(d):
    return _tgl((d.get("meta") or {}).get("tanggalInvoice")) or _tgl(d.get("created_at"))


def hitung(lines, meta):
    """Nilai invoice, rumus sama dengan invTotalFromRec di layar: PPN 1,1%, PPh 23 2% dari DPP, premi asuransi di luar pajak."""
    m = meta or {}
    sub = sum(_rp(l.get("harga")) * (_rp(l.get("qty")) or 1) for l in lines or [])
    pajak, dalam = bool(m.get("withTax")), bool(m.get("taxInclusive"))
    dpp = round(sub / 1.011) if pajak and dalam else sub
    ppn = 0 if not pajak else (sub - dpp if dalam else int(sub * 0.011 + 0.5))
    pph = int(dpp * 0.02 + 0.5) if m.get("withPph23") else 0
    try:
        rate = float(m.get("insRate")) if m.get("insRate") not in (None, "") else 0.15
    except (TypeError, ValueError):
        rate = 0.15
    premi = sum(int(_rp(l.get("ins_nilai")) * rate / 100 + 0.5) for l in lines or [])
    return {"dpp": dpp, "ppn": ppn, "pph": pph, "premi": premi, "total": dpp + ppn - pph + premi}


def baris_sah(invoices, orders):
    """Buang baris yang sama di invoice dobel: unit yang sama pada pesanan yang sama hanya dihitung di invoice TERBARU (atau yang sudah dibayar).
    -> [(invoice, [(baris, order_id)])], invoice tanpa baris sah tidak ikut."""
    per = {o.get("order_id"): {k for u in [o] + list(o.get("units") or []) for k in (_n(u.get("nopol")), _n(u.get("no_rangka"))) if k} for o in orders}
    ada, out = set(), []
    for d in sorted(invoices, key=lambda x: (bool(x.get("payments")), str(x.get("created_at") or "")), reverse=True):
        ids, baris = [i for i in d.get("order_ids") or [] if i], []
        for l in d.get("lines") or []:
            k, label = unit_baris(l)
            oid = next((i for i in ids if _n(k) in per.get(i, ()) or _n(label) in per.get(i, ())), ids[0] if len(ids) == 1 else "")
            kunci = (k, oid or name_key(d.get("customer") or ""))
            if kunci in ada:
                continue
            ada.add(kunci)
            baris.append((l, oid))
        if baris:
            out.append((d, baris))
    return out


def _cocok(teks_rute, o):
    r, a, t = _n(teks_rute), _n(o.get("asal_kota")), _n(o.get("tujuan_kota"))
    return bool(a and t and a in r and t in r and r.find(a) <= r.rfind(t))


def saran_invoice(order, invoices, penawaran=(), riwayat=()):
    """Harga per unit (rute sama, pelanggan sama; tipe persis lebih diutamakan, lalu terbaru) dan setelan pajak dari invoice terakhirnya."""
    k = name_key(order.get("customer_nama") or "")
    milik = sorted([d for d in invoices if k and name_key(d.get("customer") or "") == k], key=lambda d: str(d.get("created_at") or ""), reverse=True)
    calon = []                     # (tipe ternormalisasi, harga, tanggal, sumber)
    for d in milik:
        m = d.get("meta") or {}
        for l in d.get("lines") or []:
            if l.get("tambahan") or _rp(l.get("harga")) <= 0:
                continue
            ket = re.sub(r"<[^>]*>", " ", str(l.get("ket") or ""))
            if _cocok(ket, order) or _cocok(f"{m.get('asal_kota')} {m.get('tujuan_kota')}", order):
                calon.append((_n(ket), _rp(l["harga"]), tanggal_invoice(d), f"invoice {d.get('no_dokumen') or ''}".strip()))
    for d in sorted(penawaran, key=lambda d: str(d.get("created_at") or ""), reverse=True):
        if k and name_key(d.get("customer") or "") == k:
            for u in d.get("units") or []:
                h = _rp(u.get("harga_deal") or u.get("harga"))
                if h and _cocok(u.get("rute"), order):
                    calon.append((_n(u.get("tipe_kendaraan")), h, _tgl(d.get("created_at")), f"penawaran {d.get('no_dokumen') or ''}".strip()))
    for h in reversed(list(riwayat)):
        if _rp(h.get("harga_deal")) and _cocok(h.get("rute"), order):
            calon.append((_n(h.get("tipe_kendaraan")), _rp(h["harga_deal"]), _tgl(h.get("created_at") or h.get("tanggal")), "daftar harga pelanggan"))
    unit = {}
    for u in (order.get("units") or []) or [{**order, "unit_id": "legacy"}]:
        v, t = _n(u.get("vehicle_type")), _n(u.get("tipe_model"))
        cocok = next((c for c in calon if t and t in c[0]), None) or next((c for c in calon if v and v in c[0]), None)
        if cocok:
            unit[u.get("unit_id") or "legacy"] = {"harga": cocok[1], "tanggal": cocok[2], "sumber": cocok[3]}
    setelan = {}
    if milik:
        m = milik[0].get("meta") or {}
        setelan = {x: bool(m.get(x)) for x in ("withTax", "taxInclusive", "withPph23")}
        setelan.update(ttdNama=m.get("ttdNama") or "", ttdJabatan=m.get("ttdJabatan") or "", dari=milik[0].get("no_dokumen") or "")
        a, b = _tgl(m.get("tanggalInvoice")), _tgl(m.get("jatuhTempo"))
        setelan["tempo"] = max(0, min(120, (date.fromisoformat(b) - date.fromisoformat(a)).days)) if a and b else 0
    return {"unit": unit, "setelan": setelan}


def belum_beres(orders, invoices, suppliers, hari_ini, hari=90):
    """Tiga antrean: belum diinvoice, belum dibayar, HPP belum diisi. Hanya pesanan `hari` terakhir supaya tunggakan lama tidak menutupi yang baru."""
    batas = (date.fromisoformat(hari_ini) - timedelta(days=hari)).isoformat()
    os_ = [o for o in orders if o.get("status") in AKTIF and _tgl(o.get("created_at")) >= batas]
    st = belum_tagih.detail_status(os_, invoices)
    ada_hpp = set()
    for s in suppliers:
        for j in s.get("jobs") or []:
            if j.get("kategori") == biaya_unit.KATEGORI:
                continue                     # uang makan saja belum berarti ongkos unitnya sudah diisi
            ada_hpp |= {x for x in (j.get("order_id"), _n(j.get("nopol")), _n(j.get("no_rangka"))) if x}

    def ringkas(o):
        us = o.get("units") or [o]
        return {"order_id": o.get("order_id"), "trip_id": o.get("trip_id") or "", "customer": o.get("customer_nama") or "-", "status": o.get("status"), "tanggal": _tgl(o.get("created_at")),
                "unit": ", ".join(x for x in (u.get("nopol") or u.get("no_rangka") or u.get("vehicle_type") or "" for u in us[:3]) if x) + (f" +{len(us) - 3}" if len(us) > 3 else ""),
                "rute": " ke ".join(x for x in (o.get("asal_kota"), o.get("tujuan_kota")) if x)}
    tagih = [ringkas(o) for o in os_ if (st.get(o.get("order_id")) or {}).get("status") == "belum_tagih"]
    hpp = [ringkas(o) for o in os_ if o.get("order_id") not in ada_hpp and not any(_n(u.get(f)) in ada_hpp for u in [o] + list(o.get("units") or []) for f in ("nopol", "no_rangka") if _n(u.get(f)))]
    for xs in (tagih, hpp):
        xs.sort(key=lambda x: (x["status"] != "DELIVERED", x["tanggal"]))
    bayar = []
    for d, baris in baris_sah(invoices, orders):
        total = hitung([l for l, _ in baris], d.get("meta"))["total"]
        sisa = total - sum(_rp(p.get("amount")) for p in d.get("payments") or [])
        if sisa > 0 and tanggal_invoice(d) >= batas:
            m = d.get("meta") or {}
            bayar.append({"id": d.get("id"), "no": d.get("no_dokumen") or "-", "customer": d.get("customer") or "-", "tanggal": tanggal_invoice(d), "jatuh_tempo": _tgl(m.get("jatuhTempo")), "total": total, "sisa": sisa,
                          "lewat": bool(_tgl(m.get("jatuhTempo")) and _tgl(m.get("jatuhTempo")) < hari_ini)})
    bayar.sort(key=lambda x: (x["jatuh_tempo"] or x["tanggal"], x["tanggal"]))
    return {"tagih": tagih, "bayar": bayar, "hpp": hpp, "total_bayar": sum(x["sisa"] for x in bayar), "hari": hari}


def pendapatan(invoices, orders, trips, mulai):
    """Invoice sejak buka buku -> pendapatan, tanpa mengetik nilai tagihan lagi di Trip 360. Pesanan yang nilainya sudah diisi manual dilewati
    (supaya tidak dobel), begitu juga invoice dobel. -> [{invoice, tgl, entitas, per_order: {order_id: dpp}, dpp, ppn, pph, premi}]"""
    if not mulai:
        return []
    manual = {t.get("order_id") for t in trips if _rp((t.get("finance") or {}).get("invoice_total"))}
    out = []
    for d, baris in baris_sah(invoices, orders):
        baris = [(l, o) for l, o in baris if o not in manual]
        h = hitung([l for l, _ in baris], d.get("meta"))
        if h["dpp"] <= 0 or tanggal_invoice(d) < mulai:
            continue
        per, sub = {}, sum(_rp(l.get("harga")) * (_rp(l.get("qty")) or 1) for l, _ in baris)
        for l, o in baris:
            per[o] = per.get(o, 0) + _rp(l.get("harga")) * (_rp(l.get("qty")) or 1)
        bagi, sisa = {}, h["dpp"]
        for i, (o, v) in enumerate(per.items()):
            n = sisa if i == len(per) - 1 else round(h["dpp"] * v / sub)
            bagi[o], sisa = n, sisa - n
        out.append({"invoice": d, "tgl": tanggal_invoice(d), "entitas": (d.get("meta") or {}).get("entity_id") or "", "per_order": bagi, **h})
    return out
