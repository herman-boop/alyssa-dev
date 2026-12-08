"""Pinjaman Investor: dana investor jenis PINJAMAN (bukan modal).

Aturan (dari pemilik): imbal hasil 4% per bulan dari POKOK, dibayar tiap bulan pada tanggal yang sama dengan tanggal dana
masuk (pembayaran pertama 1 bulan setelah dana masuk); pokok tetap dan dikembalikan 100% setelah investor diberi tahu
1 bulan sebelumnya. Tarif disimpan per pinjaman (default 4).

Pembayaran keluar dari rekening (Kas & Bank): kategori `imbal_investor` / `pokok_investor`, idempoten per periode.
Imbal hasil juga dicatat sebagai Biaya (kategori "Bunga Investor") agar masuk Laba Rugi; pengembalian pokok BUKAN biaya
(mengurangi utang). Dana masuk tetap bukan pendapatan.

Koleksi `investor_loans`: {id, investor, account_id, principal, rate_pct, tanggal_masuk, masuk_txn_id, status: aktif|pemberitahuan|lunas,
  notice_date, earliest_return, tanggal_lunas, imbal{periode:{tanggal, amount, txn_id}}, pokok_txn_id, riwayat[]}
"""
import calendar
import uuid
from datetime import date, datetime, timedelta, timezone

import cashbank
import expenses as expenses_mod

LOANS = "investor_loans"
RATE_DEFAULT = 4.0
KATEGORI_BIAYA = "Bunga Investor"
ENTITY = "pt-alyssa"


def _now():
    return datetime.now(timezone.utc).isoformat()


def _pub(d):
    return {k: v for k, v in d.items() if k != "_id"}


def _d(s):
    y, m, d = str(s)[:10].split("-")
    return date(int(y), int(m), int(d))


def add_months(s, n):
    """Tambah n bulan ke tanggal YYYY-MM-DD; hari dipotong ke akhir bulan bila perlu (31 Jan + 1 bln = 28/29 Feb)."""
    d = _d(s)
    idx = d.year * 12 + (d.month - 1) + n
    y, m = divmod(idx, 12)
    return date(y, m + 1, min(d.day, calendar.monthrange(y, m + 1)[1])).isoformat()


def imbal_per_bulan(loan):
    return int(round(int(loan["principal"]) * float(loan.get("rate_pct") or RATE_DEFAULT) / 100))


def jadwal(loan, today):
    """Jadwal imbal hasil: jatuh tempo tiap bulan sejak 1 bulan setelah dana masuk, sampai lunas (atau hingga ~1 bulan ke depan)."""
    out, k = [], 1
    batas = loan.get("tanggal_lunas") or add_months(today, 1)
    while True:
        due = add_months(loan["tanggal_masuk"], k)
        if due > batas or k > 600:
            break
        dibayar = (loan.get("imbal") or {}).get(due[:7])
        if dibayar:
            st = "dibayar"
        elif due < today:
            st = "terlambat"
        elif due == today:
            st = "jatuh_tempo"
        else:
            st = "akan_datang"
        out.append({"periode": due[:7], "due": due, "amount": imbal_per_bulan(loan), "status": st,
                    "dibayar": dibayar or None})
        k += 1
    return out


def view(loan, today):
    j = jadwal(loan, today)
    terutang = [x for x in j if x["status"] in ("terlambat", "jatuh_tempo")]
    return dict(_pub(loan), jadwal=j, imbal_bulanan=imbal_per_bulan(loan),
                imbal_dibayar=sum(x["amount"] for x in j if x["status"] == "dibayar"),
                imbal_terutang=sum(x["amount"] for x in terutang), n_terutang=len(terutang))


async def create_loan(db, investor, account_id, principal, rate_pct, tanggal_masuk, masuk_txn_id, today):
    try:
        rate = float(rate_pct) if str(rate_pct or "").strip() else RATE_DEFAULT
    except (TypeError, ValueError):
        raise ValueError("Imbal hasil (%) tidak valid")
    if rate <= 0 or rate > 100:
        raise ValueError("Imbal hasil (%) harus antara 0 dan 100")
    loan = {"id": "PI-" + uuid.uuid4().hex[:10], "investor": investor, "account_id": account_id,
            "principal": int(principal), "rate_pct": rate, "tanggal_masuk": tanggal_masuk, "masuk_txn_id": masuk_txn_id,
            "status": "aktif", "notice_date": "", "earliest_return": "", "tanggal_lunas": "", "imbal": {},
            "pokok_txn_id": "", "created_at": _now(), "riwayat": [{"at": _now(), "aksi": "dana masuk (pinjaman)", "catatan": f"{rate:g}%/bulan"}]}
    await db[LOANS].insert_one(dict(loan))
    return loan


async def _get(db, lid):
    x = await db[LOANS].find_one({"id": lid})
    if not x:
        raise KeyError("Pinjaman tidak ditemukan")
    return _pub(x)


async def _save(db, loan):
    await db[LOANS].update_one({"id": loan["id"]}, {"$set": loan})
    return loan


async def _cek_saldo(db, account_id, amount):
    for a in (await cashbank.list_accounts(db))["items"]:
        if a["id"] == account_id:
            if a["saldo"] < amount:
                raise ValueError(f"Saldo {a['nama']} tidak cukup (saldo {a['saldo']:,}, perlu {amount:,})".replace(",", "."))
            return a
    raise KeyError("Rekening tidak ditemukan")


async def list_loans(db, today):
    rows = [view(_pub(x), today) async for x in db[LOANS].find({})]
    rows.sort(key=lambda x: (x["status"] == "lunas", x.get("tanggal_masuk") or ""))
    return rows


async def bayar_imbal(db, lid, periode, account_id, tanggal, today):
    loan = await _get(db, lid)
    if loan["status"] == "lunas":
        raise ValueError("Pinjaman sudah lunas")
    row = next((x for x in jadwal(loan, today) if x["periode"] == periode), None)
    if not row:
        raise ValueError("Periode tidak ada di jadwal")
    if row["status"] == "dibayar":
        raise ValueError("Imbal hasil periode ini sudah dibayar")
    if row["due"] > today:
        raise ValueError(f"Belum jatuh tempo (jatuh tempo {row['due']})")
    await _cek_saldo(db, account_id, row["amount"])
    tgl = cashbank._date(tanggal, today)
    txn, baru = await cashbank.add_txn(db, account_id, "keluar", row["amount"], tgl,
                                       f"Imbal hasil {loan['investor']} periode {periode}", today, None, "imbal_investor",
                                       {"type": "imbal_investor", "loan_id": lid, "periode": periode}, f"imb:{lid}:{periode}")
    if baru:
        ex = await expenses_mod.create_expense(db, {"tanggal": tgl, "entity_id": ENTITY, "kategori": KATEGORI_BIAYA,
                                                    "deskripsi": f"Imbal hasil {loan['investor']} {periode} ({loan['rate_pct']:g}%)",
                                                    "nominal": row["amount"], "metode": "Transfer", "referensi": f"imb:{lid}:{periode}"},
                                               "dana")
        if ex.get("error"):
            raise ValueError(ex["error"])
    loan["imbal"][periode] = {"tanggal": tgl, "amount": row["amount"], "txn_id": txn["id"]}
    loan["riwayat"].append({"at": _now(), "aksi": "imbal dibayar", "catatan": f"{periode} · {row['amount']}"})
    await _save(db, loan)
    return view(loan, today)


async def pemberitahuan(db, lid, tanggal, today):
    """Investor diberi tahu bahwa pokok akan dikembalikan. Pokok baru bisa dikembalikan 1 bulan setelah tanggal ini."""
    loan = await _get(db, lid)
    if loan["status"] != "aktif":
        raise ValueError(f"Pinjaman berstatus {loan['status']}")
    tgl = cashbank._date(tanggal, today)
    loan.update(status="pemberitahuan", notice_date=tgl, earliest_return=add_months(tgl, 1))
    loan["riwayat"].append({"at": _now(), "aksi": "investor diberi tahu pelunasan", "catatan": f"{tgl}; pokok paling cepat {loan['earliest_return']}"})
    await _save(db, loan)
    return view(loan, today)


async def lunasi(db, lid, account_id, tanggal, today):
    loan = await _get(db, lid)
    if loan["status"] != "pemberitahuan":
        raise ValueError("Beri tahu investor dulu (pemberitahuan pelunasan 1 bulan sebelumnya)")
    tgl = cashbank._date(tanggal, today)
    if tgl < loan["earliest_return"]:
        raise ValueError(f"Pokok baru bisa dikembalikan mulai {loan['earliest_return']} (1 bulan setelah pemberitahuan)")
    belum = [x for x in jadwal(dict(loan, tanggal_lunas=tgl), today) if x["status"] != "dibayar" and x["due"] <= tgl]
    if belum:
        raise ValueError("Bayar dulu imbal hasil yang belum dibayar: " + ", ".join(x["periode"] for x in belum))
    await _cek_saldo(db, account_id, loan["principal"])
    txn, _ = await cashbank.add_txn(db, account_id, "keluar", loan["principal"], tgl, f"Pengembalian pokok {loan['investor']}", today,
                                    None, "pokok_investor", {"type": "pokok_investor", "loan_id": lid}, f"pok:{lid}")
    loan.update(status="lunas", tanggal_lunas=tgl, pokok_txn_id=txn["id"])
    loan["riwayat"].append({"at": _now(), "aksi": "pokok dikembalikan 100%", "catatan": f"{tgl} · {loan['principal']}"})
    await _save(db, loan)
    return view(loan, today)
