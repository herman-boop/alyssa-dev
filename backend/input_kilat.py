"""Input Kilat: admin membuat PO dari 3 isian (pelanggan, rute, unit) di tab Pesanan.
Fungsi murni: saran dari riwayat pesanan, cek nopol / no. rangka kembar, dan bentuk dokumen PO.
Beda dari form pelanggan: tidak mengirim WhatsApp, data lain boleh menyusul (ditandai Belum lengkap di kartu PO)."""
import re

SUMBER = "input_kilat"
SELESAI = {"DELIVERED", "CANCELLED"}


def rapi(v, n):
    return " ".join(str(v if v is not None else "").split())[:n]


def kunci(v):
    return re.sub(r"[^A-Z0-9]", "", str(v or "").upper())


F_UNIT = ("vehicle_type", "tipe_model", "nopol", "no_rangka", "warna")
MAKS_UNIT = 60


def _urut(hitung):
    return [k for k, _ in sorted(hitung.items(), key=lambda x: (-x[1], x[0]))]


def saran(orders, contacts):
    """orders terbaru dulu. -> {pelanggan:[{nama, hp, jumlah, rute:[[asal, tujuan]], tipe:[...], unit:[...]}], kota:[...], tipe:[...]}, yang paling sering dipakai di atas.
    unit = kendaraan yang pernah dikirim (punya nopol / no. rangka), terbaru dulu, dengan rute terakhirnya. PO batal tidak ikut."""
    plg, kota, tipe = {}, {}, {}
    def ambil(nama):
        nama = rapi(nama, 120)
        return plg.setdefault(kunci(nama), {"nama": nama, "hp": "", "jumlah": 0, "_rute": {}, "_tipe": {}, "_unit": {}}) if kunci(nama) else None
    for o in orders:
        if (o.get("status") or "").upper() == "CANCELLED":
            continue
        a, t = rapi(o.get("asal_kota"), 80).upper(), rapi(o.get("tujuan_kota"), 80).upper()
        for k in (a, t):
            if k:
                kota[k] = kota.get(k, 0) + 1
        p = ambil(o.get("customer_nama"))
        if not p:
            continue
        p["jumlah"] += 1
        p["hp"] = p["hp"] or rapi(o.get("customer_hp"), 30)
        if a and t:
            p["_rute"][(a, t)] = p["_rute"].get((a, t), 0) + 1
        for u in o.get("units") or [o]:
            u = {f: rapi(u.get(f), 120) for f in F_UNIT}
            v = u["vehicle_type"]
            if v:
                p["_tipe"][v] = p["_tipe"].get(v, 0) + 1
                tipe[v] = tipe.get(v, 0) + 1
            k = kunci(u["nopol"]) or kunci(u["no_rangka"])
            if k and k not in p["_unit"] and len(p["_unit"]) < MAKS_UNIT:
                p["_unit"][k] = {**u, "rute": [a, t] if a and t else None}
    for c in contacts:
        p = ambil(c.get("nama"))
        if p:
            p["nama"], p["hp"] = rapi(c.get("nama"), 120), rapi(c.get("no_hp"), 30) or p["hp"]   # Kontak = tulisan resmi
    out = []
    for p in plg.values():
        r = sorted(p.pop("_rute").items(), key=lambda x: -x[1])[:8]
        t, u = _urut(p.pop("_tipe"))[:8], list(p.pop("_unit").values())
        out.append({**p, "tipe": t, "unit": u, "rute": [list(k) for k, _ in r]})
    out.sort(key=lambda p: (-p["jumlah"], p["nama"]))
    return {"pelanggan": out, "kota": _urut(kota), "tipe": _urut(tipe)}


def cari_kembar(units, orders):
    """Unit yang nopol / no. rangkanya masih ada di PO lain yang belum selesai, atau tertulis dua kali di isian ini."""
    ada, hasil = {}, []
    for o in orders:
        if (o.get("status") or "").upper() in SELESAI:
            continue
        for u in (o.get("units") or []) + [o]:
            for f in ("nopol", "no_rangka"):
                if kunci(u.get(f)):
                    ada.setdefault((f, kunci(u.get(f))), {"order_id": o.get("order_id"), "customer_nama": o.get("customer_nama") or ""})
    for u in units:
        for f in ("nopol", "no_rangka"):
            k = (f, kunci(u.get(f)))
            if k[1] and k in ada:
                hasil.append({"nilai": u[f], **ada[k]})
            elif k[1]:
                ada[k] = {"order_id": "", "customer_nama": "isian ini"}
    return hasil


def dokumen(isi, unit, order_id, kunci_simpan, urut, now):
    return {
        "order_id": order_id, "status": "NEW", "units": [unit], "jumlah_unit": 1,
        **{k: unit[k] for k in ("vehicle_type", "nopol", "no_rangka", "warna", "tahun")},
        **{k: "" for k in ("km", "kondisi", "panjang", "lebar", "tinggi", "isi_kiriman", "jumlah_colly", "asal_alamat", "pickup_date", "pickup_time", "pickup_pic",
                           "pickup_hp", "tujuan_alamat", "delivery_pic", "delivery_hp", "customer_email", "catatan")},
        **isi, "trip_id": None, "sumber": SUMBER, "kilat_kunci": kunci_simpan, "kilat_urut": urut,
        "wa_status": "belum_dikirim", "wa_to": "", "wa_attempts": 0, "created_at": now, "updated_at": now,
    }
