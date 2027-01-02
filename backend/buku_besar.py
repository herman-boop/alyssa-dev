"""Buku Besar otomatis. Jurnal TIDAK disimpan: disusun ulang dari transaksi yang sudah ada (trip, job supplier, biaya, pembayaran, kas), jadi
tidak ada input ganda dan selalu ikut kalau sumbernya dikoreksi. Semua jurnal berpasangan (debit = kredit).

Dua bagian:
1. sinkron(): kas otomatis. Pembayaran supplier, biaya, dan pembayaran pelanggan yang belum punya mutasi kas dibuatkan mutasi di rekening
   operasional. Mutasi otomatis mengikuti sumbernya (diubah/dihapus -> mutasi lama di-void). Hanya jalan kalau dinyalakan, dan hanya untuk
   transaksi sejak buka buku rekening itu; transaksi lama tidak pernah disentuh.
2. susun(): buku besar per akun untuk satu periode, sejak tanggal buka buku.

Akun Penampung menjembatani catatan dan kas: pembayaran yang dicatat mengkredit Penampung, mutasi kasnya mendebit Penampung. Saldo Penampung
bukan nol = ada pembayaran yang belum ketemu kasnya. Entitas CV tidak dicampur (hanya PT dan yang belum diisi)."""
import asyncio
import re
import time
from datetime import date, timedelta

import cashbank
import cepat
import expenses
import investor_loan
import project_biaya

SETTING = {"key": "buku_besar"}
CV = "cv-alyssa-trans"
AUTO = ("sp:", "rk:", "ex:", "cp:", "ct:")
KELOMPOK = [("kas", "Kas & Bank"), ("harta", "Harta"), ("hutang", "Hutang"), ("modal", "Modal"), ("pendapatan", "Pendapatan"), ("hpp", "HPP"),
            ("biaya", "Biaya"), ("investor", "Beban Investor"), ("cek", "Perlu dicek")]
AKUN = {
    "1-200": ("harta", "Piutang Pelanggan"), "1-310": ("harta", "Kasbon Direktur"), "1-320": ("harta", "Kasbon Keuangan"), "1-400": ("harta", "PPN Masukan"),
    "2-100": ("hutang", "Hutang Supplier"), "2-200": ("hutang", "Pinjaman Investor"), "2-300": ("hutang", "Hutang PPh 23"), "2-400": ("hutang", "Hutang Biaya Project"),
    "1-410": ("harta", "PPh 23 Dipotong Pelanggan"), "2-310": ("hutang", "PPN Keluaran"), "2-500": ("hutang", "Titipan Premi Asuransi"),
    "3-100": ("modal", "Modal & Saldo Awal"), "3-200": ("modal", "Setoran Modal Investor"), "3-300": ("modal", "Pengambilan Pemilik"),
    "4-100": ("pendapatan", "Pendapatan Kapal Laut"), "4-200": ("pendapatan", "Pendapatan Self Drive"), "4-800": ("pendapatan", "Pendapatan Project"), "4-900": ("pendapatan", "Pendapatan Belum Ditentukan"),
    "5-100": ("hpp", "HPP Kapal Laut"), "5-200": ("hpp", "HPP Self Drive"), "5-300": ("hpp", "HPP Insentif Driver"), "5-800": ("hpp", "HPP Project"), "5-900": ("hpp", "HPP Belum Ditentukan"),
    "7-100": ("investor", "Beban Investor"),
    "9-100": ("cek", "Penampung Pembayaran"), "9-200": ("cek", "Kas Belum Dikategorikan"), "9-300": ("cek", "Uang Muka Supplier"), "9-400": ("cek", "Kompensasi Unit"),
}
INVOICE = {"id": 1, "no_dokumen": 1, "customer": 1, "payments": 1, "order_ids": 1, "lines": 1, "created_at": 1,
           **{f"meta.{k}": 1 for k in ("entity_id", "withTax", "taxInclusive", "withPph23", "insRate", "tanggalInvoice", "jatuhTempo", "asal_kota", "tujuan_kota", "ttdNama", "ttdJabatan")}}   # tanpa gambar stempel
_KUNCI, _TERAKHIR = asyncio.Lock(), {"t": 0.0}


def _t(v):
    s = str(v or "")[:10]
    return s if re.match(r"^\d{4}-\d{2}-\d{2}$", s) else ""


def _n(v):
    return re.sub(r"[^A-Z0-9]", "", str(v or "").upper())


def _tunai(m):
    return bool(re.search(r"\b(tunai|cash|kas)\b", str(m or ""), re.I))


def produk_legs(legs):
    """Ada leg kapal = Kapal Laut; selain itu lewat darat (self drive, towing, carrier) = Self Drive. Tanpa leg = belum diketahui."""
    tipe = [str(x.get("tipe") or "").strip().lower() for x in legs or []]
    tipe = [x for x in tipe if x]
    return "" if not tipe else ("kapal" if any(x.startswith("kapal") or "container" in x for x in tipe) else "darat")


def peta_produk(trips, orders):
    """-> (per trip, per order, per unit). Unit = nopol/rangka; dipakai untuk job supplier yang tidak menyimpan order_id."""
    per_trip, per_order, per_unit = {}, {}, {}
    for t in trips:
        p = produk_legs(t.get("legs"))
        per_trip[t.get("trip_id")] = p
        if p:
            per_order[t.get("order_id")] = p
    for o in sorted(orders, key=lambda x: str(x.get("created_at") or "")):
        p = per_order.get(o.get("order_id")) or produk_legs(o.get("legs"))
        if not p:
            continue
        per_order.setdefault(o.get("order_id"), p)
        for u in [o] + list(o.get("units") or []):
            for k in (_n(u.get("nopol")), _n(u.get("no_rangka"))):
                if k:
                    per_unit[k] = p
    return per_trip, per_order, per_unit


def produk_job(j, per_order, per_unit):
    p = per_order.get(j.get("order_id")) or per_unit.get(_n(j.get("nopol"))) or per_unit.get(_n(j.get("no_rangka")))
    return p or ("kapal" if re.search(r"\b(kapal|roro|ro-ro|pelayaran|tiket)\b", f"{j.get('vehicle_type')} {j.get('catatan')} {j.get('kategori')}", re.I) else "")


_PENDAPATAN, _HPP = {"kapal": "4-100", "darat": "4-200", "": "4-900"}, {"kapal": "5-100", "darat": "5-200", "": "5-900"}


def bayar_supplier(sup):
    """Pembayaran supplier per transaksi transfer (1 batch = 1). -> [{key, tgl, amount, tunai, kompensasi, ket}]"""
    grup = {}
    for j in sup.get("jobs") or []:
        if j.get("entity_id") == CV:
            continue
        for p in j.get("payments") or []:
            a = int(p.get("amount") or 0)
            if a <= 0:
                continue
            k = f"sp:{sup.get('id')}:{p.get('batch_id') or p.get('id')}"
            g = grup.setdefault(k, {"key": k, "tgl": _t(p.get("tanggal")), "amount": 0, "tunai": _tunai(p.get("metode")), "kompensasi": p.get("tipe") == "kompensasi", "ket": f"Bayar supplier {sup.get('nama') or ''}"})
            g["amount"] += a
    for p in sup.get("rekon_payments") or []:
        a = int(p.get("amount") or 0)
        if a <= 0 or p.get("status") == "reversed" or "CV" in str(p.get("source_entity") or (p.get("rekon") or {}).get("source_entity") or "").upper():
            continue
        k = f"rk:{sup.get('id')}:{p.get('id')}"
        grup[k] = {"key": k, "tgl": _t(p.get("tanggal")), "amount": a, "tunai": False, "kompensasi": False, "ket": f"Bayar supplier {sup.get('nama') or ''} (Rekon)"}
    return list(grup.values())


def bayar_pelanggan(d):
    """Pembayaran invoice dan pembayaran di trip. Yang sama persis (order, tanggal, nominal) hanya dihitung sekali."""
    out, ada = [], set()
    for doc in d["invoice"]:
        if (doc.get("meta") or {}).get("entity_id") == CV:
            continue
        for p in doc.get("payments") or []:
            a, t = int(p.get("amount") or 0), _t(p.get("tanggal"))
            if a > 0:
                out.append({"key": cashbank.cp_key(doc.get("id"), p.get("id")), "tgl": t, "amount": a, "tunai": _tunai(p.get("metode")), "ket": f"Pembayaran {doc.get('no_dokumen') or ''} {doc.get('customer') or ''}".strip()})
                ada |= {(o, t, a) for o in doc.get("order_ids") or []}
    ent = {o.get("order_id"): o.get("entity_id") for o in d["orders"]}
    for tr in d["trips"]:
        if ent.get(tr.get("order_id")) == CV:
            continue
        for p in (tr.get("finance") or {}).get("customer_payments") or []:
            a, t = int(p.get("amount") or 0), _t(p.get("tanggal"))
            if a > 0 and (tr.get("order_id"), t, a) not in ada:
                out.append({"key": f"ct:{tr.get('trip_id')}:{p.get('id')}", "tgl": t, "amount": a, "tunai": _tunai(p.get("metode")), "ket": f"Pembayaran pelanggan trip {tr.get('trip_id')}"})
    return out


def cocok_pengajuan(bayar, txns):
    """Transfer supplier lewat Link Keuangan sudah mengurangi kas. Kalau pelunasannya lalu dicatat di menu Supplier, jangan dikurangi dua kali:
    dipasangkan satu-satu berdasarkan nominal yang sama dan tanggal berdekatan (7 hari). -> {key bayar: id mutasi}"""
    sisa = [t for t in txns if not t.get("void") and str(t.get("key") or "").startswith("keu:") and str(t.get("keterangan") or "").startswith("Supplier")]
    out = {}
    for b in sorted(bayar, key=lambda x: (x["tgl"], x["key"])):
        if not b["tgl"] or b["kompensasi"] or b["tunai"]:
            continue
        dekat = [t for t in sisa if t["amount"] == b["amount"] and abs((date.fromisoformat(t["tanggal"]) - date.fromisoformat(b["tgl"])).days) <= 7]
        if dekat:
            t = min(dekat, key=lambda x: (abs((date.fromisoformat(x["tanggal"]) - date.fromisoformat(b["tgl"])).days), x["id"]))
            sisa.remove(t)
            out[b["key"]] = t["id"]
    return out


def biaya_sendiri(e):
    """Biaya yang kasnya sudah dicatat modul lain (Link Keuangan, imbal investor)."""
    return str(e.get("referensi") or "").startswith(("KEU-", "imb:"))


async def _semua(db, coll, filt=None, proj=None):
    return [x async for x in db[coll].find(filt or {}, {"_id": 0, **(proj or {})})]


async def muat(db):
    d = {}
    d["setelan"] = await db["app_settings"].find_one(SETTING, {"_id": 0}) or {}
    d["akun"] = await _semua(db, cashbank.ACCOUNTS)
    d["txns"] = await _semua(db, cashbank.TXNS)
    d["orders"] = await _semua(db, "orders", None, {"order_id": 1, "entity_id": 1, "created_at": 1, "nopol": 1, "no_rangka": 1, "units": 1, "legs": 1, "customer_nama": 1})
    d["trips"] = await _semua(db, "trips", None, {"trip_id": 1, "order_id": 1, "finance": 1, "legs": 1, "nopol": 1})
    d["supplier"] = await _semua(db, "supplier_profiles", {"status": {"$ne": "archived"}}, {"id": 1, "nama": 1, "jobs": 1, "rekon_payments": 1})
    d["biaya"] = await _semua(db, expenses.EXPENSES, {"status": "active"})
    d["invoice"] = await _semua(db, "doc_history", {"jenis": "invoice"}, INVOICE)
    d["gaji"] = await _semua(db, "keu_pengajuan", {"potong": {"$gt": 0}, "status": "ditransfer"})
    d["loans"] = await _semua(db, investor_loan.LOANS)
    d["insentif"] = await _semua(db, "driver_incentives", {"status": "dibayar"})
    d["project"] = await _semua(db, project_biaya.COLL, {"voided": {"$ne": True}, "status": {"$in": list(project_biaya.STATUS_LABA_RUGI)}})
    return d


def rencana_kas(d):
    """Mutasi kas yang seharusnya ada -> ({key: {akun, arah, amount, tgl, ket, kategori}}, daftar yang tidak punya rekening)."""
    utama = next((a for a in d["akun"] if a["id"] == d["setelan"].get("akun_id")), None)
    if not (d["setelan"].get("aktif") and utama and utama.get("buku")):
        return None, []
    mulai = utama["buku"]["tanggal"]
    kas = next((a for a in d["akun"] if a.get("jenis") == "kas" and a.get("aktif", True) and not a.get("pribadi") and not a.get("sistem")), None)
    mau, tanpa = {}, []

    def pasang(b, arah, kategori):
        if not b["tgl"] or b["tgl"] < mulai or b.get("kompensasi"):
            return
        a = kas if b["tunai"] else utama
        if not a:
            tanpa.append(b)
            return
        mau[b["key"]] = {"akun": a["id"], "arah": arah, "amount": b["amount"], "tgl": b["tgl"], "ket": b["ket"], "kategori": kategori}

    bayar = [b for s in d["supplier"] for b in bayar_supplier(s)]
    sudah = cocok_pengajuan(bayar, d["txns"])
    for b in bayar:
        if b["key"] not in sudah:
            pasang(b, "keluar", "supplier")
    for e in d["biaya"]:
        if e.get("entity_id") != CV and not biaya_sendiri(e) and int(e.get("nominal") or 0) > 0:
            pasang({"key": f"ex:{e['id']}", "tgl": _t(e.get("tanggal")), "amount": int(e["nominal"]), "tunai": _tunai(e.get("metode")), "ket": f"{e.get('kategori')}: {e.get('deskripsi') or '-'}"}, "keluar", "biaya")
    for b in bayar_pelanggan(d):
        pasang(b, "masuk", "pembayaran_pelanggan")
    return mau, tanpa


async def sinkron(db, hari_ini, paksa=False):
    """Samakan mutasi otomatis dengan sumbernya. Idempoten; dibatasi sekali per 15 detik kecuali dipaksa."""
    if not paksa and time.monotonic() - _TERAKHIR["t"] < 15:
        return {"dilewati": True}
    async with _KUNCI:
        _TERAKHIR["t"] = time.monotonic()
        d = await muat(db)
        mau, tanpa = rencana_kas(d)
        if mau is None:
            return {"aktif": False}
        ada, buat, batal = {}, 0, 0
        for t in d["txns"]:
            if not t.get("void") and str(t.get("key") or "").startswith(AUTO):
                ada[t["key"]] = t
        for k, t in ada.items():
            otomatis, m = (t.get("ref") or {}).get("type") == "auto", mau.get(k)
            sama = m and (m["akun"], m["amount"], m["tgl"]) == (t["account_id"], t["amount"], t.get("tanggal"))
            if otomatis and not sama:
                await cashbank.void_txn(db, t["id"], "Sumber transaksi berubah atau dihapus", allow_auto=True)
                batal += 1
            elif m:
                mau.pop(k)                       # sudah tercatat (otomatis, atau rekeningnya dipilih sendiri saat mencatat)
        for k, m in mau.items():
            _, baru = await cashbank.add_txn(db, m["akun"], m["arah"], m["amount"], m["tgl"], m["ket"], hari_ini, None, m["kategori"], {"type": "auto"}, k)
            buat += int(baru)
        return {"aktif": True, "dibuat": buat, "dibatalkan": batal, "tanpa_rekening": len(tanpa)}


def tanggal_mulai(akun):
    t = [a["buku"]["tanggal"] for a in akun if a.get("buku") and not a.get("pribadi")]
    return min(t) if t else ""


def jurnal(d, totals):
    """-> [(tgl, keterangan, [(akun, debit, kredit)])] untuk semua waktu. totals = server._supplier_job_totals (pajak)."""
    J, pribadi = [], {a["id"] for a in d["akun"] if a.get("pribadi")}
    per_trip, per_order, per_unit = peta_produk(d["trips"], d["orders"])
    order = {o.get("order_id"): o for o in d["orders"]}

    def catat(tgl, ket, *baris):
        b = [(a, x if x > 0 else 0, -x if x < 0 else 0) for a, x in baris if x]
        if b:
            J.append((_t(tgl), ket, b))

    for t in d["trips"]:
        o, n = order.get(t.get("order_id")) or {}, int((t.get("finance") or {}).get("invoice_total") or 0)
        if n > 0 and o.get("entity_id") != CV:
            catat(o.get("created_at"), f"{o.get('customer_nama') or 'Pelanggan'}, {t.get('nopol') or t.get('trip_id')}", ("1-200", n), (_PENDAPATAN[per_trip.get(t.get("trip_id")) or per_order.get(t.get("order_id")) or ""], -n))
    for x in cepat.pendapatan(d["invoice"], d["orders"], d["trips"], tanggal_mulai(d["akun"])):
        if x["entitas"] != CV:
            i, per = x["invoice"], {}
            for o, n in x["per_order"].items():
                k = _PENDAPATAN[per_order.get(o) or ""]
                per[k] = per.get(k, 0) + n
            catat(x["tgl"], f"{i.get('no_dokumen') or 'Invoice'}, {i.get('customer') or ''}", ("1-200", x["total"]), ("1-410", x["pph"]), *[(k, -n) for k, n in per.items()], ("2-310", -x["ppn"]), ("2-500", -x["premi"]))
    bayar = []
    for s in d["supplier"]:
        bayar += bayar_supplier(s)
        for j in s.get("jobs") or []:
            x = totals(j)
            if j.get("entity_id") != CV and x["dpp"] > 0:
                catat(j.get("tanggal"), f"{s.get('nama')}, {j.get('nopol') or j.get('no_rangka') or j.get('vehicle_type') or '-'}", (_HPP[produk_job(j, per_order, per_unit)], x["dpp"]), ("1-400", x["ppn"]), ("2-300", -x["pph23"]), ("2-100", -(x["dpp"] + x["ppn"] - x["pph23"])))
    for b in bayar:
        catat(b["tgl"], b["ket"], ("2-100", b["amount"]), ("9-400" if b["kompensasi"] else "9-100", -b["amount"]))
    for b in bayar_pelanggan(d):
        catat(b["tgl"], b["ket"], ("9-100", b["amount"]), ("1-200", -b["amount"]))
    for e in d["biaya"]:
        if e.get("entity_id") != CV:
            n = int(e.get("nominal") or 0)
            catat(e.get("tanggal"), f"{e.get('kategori')}: {e.get('deskripsi') or '-'}", ("7-100" if e.get("kategori") == investor_loan.KATEGORI_BIAYA else f"6:{e.get('kategori') or 'Lainnya'}", n), ("9-100", -n))
    for g in d.get("gaji") or []:                      # gaji penuh sudah jadi biaya; bagian yang dipotong melunasi kasbon, bukan uang keluar
        catat(g.get("tgl_transfer") or g.get("tanggal"), f"Potong kasbon {g['orang']} dari gaji", ("9-100", g["potong"]), ("1-310" if g["orang"] == "Direktur" else "1-320", -g["potong"]))
    trip_order = {t.get("trip_id"): t.get("order_id") for t in d["trips"]}
    for i in d["insentif"]:
        if (order.get(trip_order.get(i.get("trip_id"))) or {}).get("entity_id") != CV:
            n = int(i.get("amount") or 0)
            catat(i.get("paid_at") or i.get("created_at"), f"Insentif {i.get('driver_nama') or 'driver'}", ("5-300", n), ("9-100", -n))
    for p in d["project"]:
        if p.get("entity_id") != CV:
            h = project_biaya.hitung(p)
            catat(p.get("tanggal"), f"Project {p.get('nama') or ''}", ("1-200", h["dpp"]), ("4-800", -h["dpp"]))
            catat(p.get("tanggal"), f"Biaya project {p.get('nama') or ''}", ("5-800", h["total_biaya"]), ("2-400", -h["total_biaya"]))

    cocok = set(cocok_pengajuan(bayar, d["txns"]).values())
    tf = {}
    for t in d["txns"]:
        if t.get("transfer_id") and not t.get("void") and t.get("kategori") == "transfer":
            tf.setdefault(t["transfer_id"], set()).add(t["account_id"])
    pinjam = {x.get("masuk_txn_id") for x in d["loans"]}
    for t in d["txns"]:
        if t.get("void") or t["account_id"] in pribadi:
            continue
        k, kat = str(t.get("key") or ""), t.get("kategori")
        if kat == "transfer":
            lawan = "3-300" if tf.get(t.get("transfer_id"), set()) & pribadi else "9-100"
        elif kat == "dana_investor":
            lawan = "2-200" if t["id"] in pinjam or (t.get("ref") or {}).get("jenis") == "pinjaman" else "3-200"
        elif kat == "pokok_investor":
            lawan = "2-200"
        elif kat == "kasbon":
            lawan = "1-310" if "Direktur" in str(t.get("keterangan")) else "1-320"
        elif kat == "biaya_admin":
            lawan = "6:Biaya Bank & Pajak"
        elif k.startswith("keu:") and str(t.get("keterangan") or "").startswith("Supplier") and t["id"] not in cocok:
            lawan = "9-300"
        elif k:
            lawan = "9-100"
        else:
            lawan = "9-200"
        n = t["amount"] if t["arah"] == "masuk" else -t["amount"]
        catat(t.get("tanggal"), t.get("keterangan") or "-", (f"K:{t['account_id']}", n), (lawan, -n))
    return J


def susun(d, totals, dari="", sampai="", akun_rinci=""):
    """Buku besar satu periode. Saldo bertanda: + = debit, - = kredit."""
    mulai = tanggal_mulai(d["akun"])
    if not mulai:
        return {"mulai": ""}
    dari, sampai = max(_t(dari) or mulai, mulai), _t(sampai) or "9999-12-31"
    nama = d["setelan"].get("nama") or {}
    J = jurnal(d, totals)
    awal, deb, kre, rinci = {}, {}, {}, []

    def info(k):
        if k.startswith("K:"):
            return "kas", next((a.get("nama") for a in d["akun"] if a["id"] == k[2:]), "Kas")
        return ("biaya", k[2:]) if k.startswith("6:") else AKUN[k]

    # Posisi saat buku dibuka: kas dari saldo nyata; hutang supplier dan pinjaman investor dari catatan lama; piutang diisi pemilik. Lawannya modal awal.
    sebelum = (date.fromisoformat(mulai) - timedelta(days=1)).isoformat()
    for a in d["akun"]:
        if not a.get("pribadi"):
            b = a.get("buku") or {}
            awal[f"K:{a['id']}"] = int(b.get("saldo") or 0) if b.get("tanggal") == mulai else cashbank.saldo_pada(a, d["txns"], sebelum)
    for tgl, _, baris in J:
        if tgl < mulai:
            for k, x, y in baris:
                if k in ("2-100", "2-200"):
                    awal[k] = awal.get(k, 0) + x - y
    awal["1-200"] = int(d["setelan"].get("piutang_awal") or 0)
    awal["3-100"] = -sum(awal.values())
    # Rekening yang buka bukunya lebih belakangan: selisih saat itu dicatat sebagai penyesuaian modal, supaya saldo sama dengan Kas & Bank.
    for a in d["akun"]:
        b = a.get("buku") or {}
        if not a.get("pribadi") and b.get("tanggal", mulai) > mulai:
            n = int(b.get("saldo") or 0) - cashbank.saldo_pada(a, d["txns"], (date.fromisoformat(b["tanggal"]) - timedelta(days=1)).isoformat())
            if n:
                J.append((b["tanggal"], f"Penyesuaian buka buku {a.get('nama')}", [(f"K:{a['id']}", max(n, 0), max(-n, 0)), ("3-100", max(-n, 0), max(n, 0))]))
    for tgl, ket, baris in sorted(J, key=lambda x: x[0]):
        if tgl < mulai or tgl > sampai:
            continue
        for k, x, y in baris:
            laba = info(k)[0] in ("pendapatan", "hpp", "biaya", "investor")
            if tgl < dari:
                kk = "3-100" if laba else k                 # laba sebelum periode sudah menjadi bagian modal
                awal[kk] = awal.get(kk, 0) + x - y
            else:
                deb[k], kre[k] = deb.get(k, 0) + x, kre.get(k, 0) + y
                if k == akun_rinci:
                    rinci.append({"tanggal": tgl, "keterangan": ket, "debit": x, "kredit": y})
    akun = []
    for k in sorted(set(awal) | set(deb) | set(kre)):
        g, n = info(k)
        a, x, y = awal.get(k, 0), deb.get(k, 0), kre.get(k, 0)
        if a or x or y:
            akun.append({"kode": k, "nama": nama.get(k) or n, "asli": n, "kelompok": g, "awal": a, "debit": x, "kredit": y, "akhir": a + x - y})
    S = lambda g, tanda=1: sum(tanda * (a["debit"] - a["kredit"]) for a in akun if a["kelompok"] == g)
    R = {"pendapatan": S("pendapatan", -1), "hpp": S("hpp"), "biaya": S("biaya"), "investor": S("investor")}
    R["laba_kotor"] = R["pendapatan"] - R["hpp"]
    R["laba_bersih"] = R["laba_kotor"] - R["biaya"] - R["investor"]
    ambil = lambda k: next((a["debit"] - a["kredit"] for a in akun if a["kode"] == k), 0)
    produk = [{"nama": n, "pendapatan": -ambil(p), "hpp": ambil(h), "untung": -ambil(p) - ambil(h)} for n, p, h in
              (("Kapal Laut", "4-100", "5-100"), ("Self Drive", "4-200", "5-200"), ("Project", "4-800", "5-800"), ("Belum ditentukan", "4-900", "5-900")) if ambil(p) or ambil(h)]
    cek = [{"kode": a["kode"], "nama": a["nama"], "jumlah": a["akhir"] if a["kelompok"] == "cek" else a["debit"] - a["kredit"]} for a in akun
           if (a["kelompok"] == "cek" and a["akhir"]) or (a["kode"] in ("4-900", "5-900") and (a["debit"] or a["kredit"]))]
    out = {"mulai": mulai, "dari": dari, "sampai": "" if sampai == "9999-12-31" else sampai, "akun": akun, "ringkas": R, "produk": produk, "cek": cek, "kelompok": KELOMPOK,
           "debit": sum(deb.values()), "kredit": sum(kre.values()), "seimbang": sum(deb.values()) == sum(kre.values()) and sum(a["awal"] for a in akun) == 0}
    if akun_rinci:
        x = next((a for a in akun if a["kode"] == akun_rinci), None)
        s = x["awal"] if x else 0
        for r in rinci:
            s += r["debit"] - r["kredit"]
            r["saldo"] = s
        out["rinci"] = {"akun": x, "baris": rinci}
    return out
