"""Mutasi Dana antar rekening + Dana Investor, dengan alur pengajuan -> ACC -> transfer.

Alur (2 orang): Ulpah MENGAJUKAN, Hermansyah ACC (password khusus), Ulpah mengkonfirmasi "Sudah ditransfer"
(tanggal, bukti, biaya admin) -> baru saldo Kas & Bank berpindah. Status: diajukan -> disetujui -> ditransfer
(atau ditolak / dibatalkan). Pengajuan tidak bisa diubah nominalnya setelah dibuat (batalkan lalu buat baru).
Tidak ada hapus; semua langkah masuk `riwayat` (audit). Dana investor masuk = mutasi Kas & Bank kategori `dana_investor`
(bukan pendapatan; modul Laba Rugi tidak membaca mutasi kas).

Koleksi: dana_requests {id, no_dokumen, from_id, to_id, from_nama, to_nama, amount, keperluan, tanggal, diajukan_oleh,
  diajukan_at, status, acc_oleh, acc_at, ditolak_alasan, batal_alasan, transfer{tanggal, biaya_admin, transfer_id, bukti_url, at},
  riwayat[]}
"""
import os
import re
import uuid
from datetime import datetime, timezone

import cashbank
import investor_loan

REQ = "dana_requests"
PENGAJU = os.environ.get("DANA_PENGAJU") or "Ulpah"
PENYETUJU = os.environ.get("DANA_PENYETUJU") or "Hermansyah"
PW_SETTING_ID = "dana_acc_pw"
PW_TOKENS = "dana_pw_tokens"
PW_ATTEMPTS = "dana_pw_attempts"
STATUS = ("diajukan", "disetujui", "ditransfer", "ditolak", "dibatalkan")


def _now():
    return datetime.now(timezone.utc).isoformat()


def _s(v, n):
    return re.sub(r"\s+", " ", str(v or "")).strip()[:n]


def _pub(d):
    return {k: v for k, v in d.items() if k != "_id"}


def _log(req, aksi, oleh, catatan=""):
    req.setdefault("riwayat", []).append({"at": _now(), "aksi": aksi, "oleh": oleh, "catatan": _s(catatan, 200)})


async def _acc(db, account_id):
    a = await db[cashbank.ACCOUNTS].find_one({"id": account_id})
    if not a:
        raise KeyError("Rekening tidak ditemukan")
    return a


async def _saldo(db, account_id):
    for a in (await cashbank.list_accounts(db))["items"]:
        if a["id"] == account_id:
            return a["saldo"]
    return 0


async def create_request(db, from_id, to_id, amount, keperluan, tanggal, today, seq, pengaju=PENGAJU):
    if from_id == to_id:
        raise ValueError("Rekening asal dan tujuan tidak boleh sama")
    fa, ta = await _acc(db, from_id), await _acc(db, to_id)
    amt = cashbank._amount(amount)
    kep = _s(keperluan, 300)
    if not kep:
        raise ValueError("Keperluan wajib diisi")
    now_d = datetime.now(timezone.utc)
    req = {"id": "PD-" + uuid.uuid4().hex[:10],
           "no_dokumen": f"PD/AAL/{now_d.strftime('%y%m')}/{int(seq):04d}",
           "from_id": from_id, "to_id": to_id, "from_nama": fa.get("nama"), "to_nama": ta.get("nama"),
           "amount": amt, "keperluan": kep, "tanggal": cashbank._date(tanggal, today),
           "diajukan_oleh": pengaju, "diajukan_at": _now(), "status": "diajukan",
           "acc_oleh": "", "acc_at": "", "ditolak_alasan": "", "batal_alasan": "", "transfer": None, "riwayat": []}
    _log(req, "diajukan", pengaju, kep)
    await db[REQ].insert_one(dict(req))
    return req


async def _get(db, rid):
    r = await db[REQ].find_one({"id": rid})
    if not r:
        raise KeyError("Pengajuan tidak ditemukan")
    return _pub(r)


async def _save(db, req):
    await db[REQ].update_one({"id": req["id"]}, {"$set": req})
    return req


async def acc(db, rid, catatan="", penyetuju=PENYETUJU):
    r = await _get(db, rid)
    if r["status"] != "diajukan":
        raise ValueError(f"Pengajuan berstatus {r['status']}, tidak bisa di-ACC")
    r.update(status="disetujui", acc_oleh=penyetuju, acc_at=_now())
    _log(r, "disetujui (ACC)", penyetuju, catatan)
    return await _save(db, r)


async def tolak(db, rid, alasan, penyetuju=PENYETUJU):
    r = await _get(db, rid)
    if r["status"] != "diajukan":
        raise ValueError(f"Pengajuan berstatus {r['status']}, tidak bisa ditolak")
    al = _s(alasan, 200)
    if not al:
        raise ValueError("Alasan penolakan wajib diisi")
    r.update(status="ditolak", ditolak_alasan=al, acc_oleh=penyetuju, acc_at=_now())
    _log(r, "ditolak", penyetuju, al)
    return await _save(db, r)


async def batalkan(db, rid, alasan, oleh=PENGAJU):
    r = await _get(db, rid)
    if r["status"] not in ("diajukan", "disetujui"):
        raise ValueError(f"Pengajuan berstatus {r['status']}, tidak bisa dibatalkan")
    al = _s(alasan, 200)
    if not al:
        raise ValueError("Alasan pembatalan wajib diisi")
    r.update(status="dibatalkan", batal_alasan=al)
    _log(r, "dibatalkan", oleh, al)
    return await _save(db, r)


async def konfirmasi_transfer(db, rid, tanggal, biaya_admin, bukti_url, today, oleh=PENGAJU):
    """Hanya setelah ACC. Saldo rekening asal harus cukup (nominal + biaya admin). Mencatat pindah saldo di Kas & Bank."""
    r = await _get(db, rid)
    if r["status"] != "disetujui":
        raise ValueError("Transfer hanya bisa dikonfirmasi setelah pengajuan di-ACC" if r["status"] == "diajukan"
                         else f"Pengajuan berstatus {r['status']}")
    fee = cashbank._amount(biaya_admin, "Biaya admin", allow_zero=True) if str(biaya_admin or "").strip() else 0
    saldo = await _saldo(db, r["from_id"])
    if saldo < r["amount"] + fee:
        raise ValueError(f"Saldo {r['from_nama']} tidak cukup (saldo {saldo:,}, perlu {r['amount'] + fee:,})".replace(",", "."))
    tgl = cashbank._date(tanggal, today)
    res = await cashbank.transfer(db, r["from_id"], r["to_id"], r["amount"], tgl, f"{r['no_dokumen']} · {r['keperluan']}",
                                  today, fee, bukti_url)
    r["transfer"] = {"tanggal": tgl, "biaya_admin": fee, "transfer_id": res["transfer_id"], "bukti_url": bukti_url or "", "at": _now()}
    r["status"] = "ditransfer"
    _log(r, "ditransfer", oleh, f"{tgl}" + (f" · biaya admin {fee}" if fee else ""))
    return await _save(db, r)


async def list_requests(db, status=None):
    rows = [_pub(x) async for x in db[REQ].find({})]
    if status:
        rows = [x for x in rows if x.get("status") == status]
    rows.sort(key=lambda x: x.get("diajukan_at") or "", reverse=True)
    return rows


async def investor_masuk(db, account_id, investor, amount, tanggal, catatan, bukti_url, today, oleh=PENGAJU, jenis="modal", rate_pct=None):
    """Dana investor masuk ke rekening (mis. BRI induk). Bukan pendapatan; kategori `dana_investor`.
    jenis "pinjaman" -> dibuat jadwal imbal hasil bulanan (investor_loan); "modal" -> hanya dicatat masuk."""
    inv = _s(investor, 80)
    if not inv:
        raise ValueError("Nama investor wajib diisi")
    if jenis not in ("modal", "pinjaman"):
        raise ValueError("Jenis dana harus modal atau pinjaman")
    rate = None
    if jenis == "pinjaman":
        try:
            rate = float(rate_pct) if str(rate_pct or "").strip() else investor_loan.RATE_DEFAULT
        except (TypeError, ValueError):
            raise ValueError("Imbal hasil (%) tidak valid")
        if rate <= 0 or rate > 100:
            raise ValueError("Imbal hasil (%) harus antara 0 dan 100")
    ket = f"Dana investor {inv} ({jenis})" + (f" · {_s(catatan, 120)}" if _s(catatan, 120) else "")
    doc, _ = await cashbank.add_txn(db, account_id, "masuk", amount, tanggal, ket, today, bukti_url, "dana_investor",
                                    {"type": "dana_investor", "investor": inv, "oleh": oleh, "jenis": jenis})
    if jenis == "pinjaman":
        await investor_loan.create_loan(db, inv, account_id, doc["amount"], rate, doc["tanggal"], doc["id"], today)
    return doc


async def investor_list(db):
    rows = []
    async for t in db[cashbank.TXNS].find({"kategori": "dana_investor"}):
        rows.append(_pub(t))
    rows.sort(key=lambda x: (x.get("tanggal") or "", x.get("created_at") or ""), reverse=True)
    return rows


def _saldo_pada(acc, txns, tgl):
    """Saldo rekening pada akhir tanggal `tgl` (YYYY-MM-DD) — mutasi void tidak dihitung."""
    s = int(acc.get("saldo_awal") or 0)
    for t in txns:
        if t.get("account_id") != acc["id"] or t.get("void"):
            continue
        if tgl and (t.get("tanggal") or "") > tgl:
            continue
        s += t["amount"] if t["arah"] == "masuk" else -t["amount"]
    return s


async def laporan(db, date_from, date_to):
    """Laporan Mutasi Dana periode: dana investor masuk, pengajuan (semua status) dan yang sudah ditransfer, serta saldo rekening
    yang terlibat (awal & akhir periode)."""
    df, dt = (date_from or "")[:10], (date_to or "")[:10]
    inrange = lambda t: (not df or (t or "") >= df) and (not dt or (t or "") <= dt)
    reqs = [r for r in await list_requests(db) if inrange(r.get("tanggal"))]
    investor = [t for t in await investor_list(db) if not t.get("void") and inrange(t.get("tanggal"))]
    ditransfer = [r for r in reqs if r["status"] == "ditransfer"]
    ids = {r["from_id"] for r in reqs} | {r["to_id"] for r in reqs} | {t["account_id"] for t in investor}
    txns = [_pub(t) async for t in db[cashbank.TXNS].find({})]
    akun = []
    async for a in db[cashbank.ACCOUNTS].find({}):
        a = _pub(a)
        if a["id"] not in ids:
            continue
        awal = _saldo_pada(a, txns, _hari_sebelum(df)) if df else int(a.get("saldo_awal") or 0)
        akhir = _saldo_pada(a, txns, dt or "9999-12-31")
        akun.append({"id": a["id"], "nama": a.get("nama"), "saldo_awal": awal, "saldo_akhir": akhir})
    imbal = sum(t["amount"] for t in txns if t.get("kategori") == "imbal_investor" and not t.get("void") and inrange(t.get("tanggal")))
    pokok = sum(t["amount"] for t in txns if t.get("kategori") == "pokok_investor" and not t.get("void") and inrange(t.get("tanggal")))
    per_tujuan = {}
    for r in ditransfer:
        k = (r["from_nama"], r["to_nama"])
        per_tujuan[k] = per_tujuan.get(k, 0) + r["amount"]
    return {
        "periode": {"dari": df, "sampai": dt},
        "akun": sorted(akun, key=lambda x: x["nama"] or ""),
        "investor": investor, "pengajuan": reqs,
        "ringkas": {
            "investor_masuk": sum(t["amount"] for t in investor),
            "ditransfer": sum(r["amount"] for r in ditransfer),
            "imbal_dibayar": imbal, "pokok_dikembalikan": pokok,
            "biaya_admin": sum(((r.get("transfer") or {}).get("biaya_admin") or 0) for r in ditransfer),
            "menunggu_acc": sum(r["amount"] for r in reqs if r["status"] == "diajukan"),
            "disetujui_belum_transfer": sum(r["amount"] for r in reqs if r["status"] == "disetujui"),
            "per_tujuan": [{"dari": k[0], "ke": k[1], "total": v} for k, v in sorted(per_tujuan.items())],
        },
        "pengaju": PENGAJU, "penyetuju": PENYETUJU,
    }


def _hari_sebelum(tgl):
    from datetime import date, timedelta
    try:
        y, m, d = (int(x) for x in tgl.split("-"))
        return (date(y, m, d) - timedelta(days=1)).isoformat()
    except Exception:
        return ""
