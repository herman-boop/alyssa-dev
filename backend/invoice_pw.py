"""Password cetak invoice (milik pemilik) + token akses singkat.

- Password disimpan sebagai hash PBKDF2-SHA256 (salt acak) di koleksi `app_settings` (_id = "invoice_print_pw"); tidak pernah disimpan polos.
- `verify` menukar password benar dengan token acak berlaku 30 menit (koleksi `invoice_pw_tokens`).
- Percobaan salah dibatasi: 5x per 10 menit per klien (koleksi `invoice_pw_attempts`).
- Bila password BELUM diset, gerbang tidak aktif (perilaku lama), supaya tidak ada yang terkunci sebelum pemilik mengatur password.
"""
import hashlib
import hmac
import os
import secrets
from datetime import datetime, timedelta, timezone

SETTING_ID = "invoice_print_pw"
ITER = 200_000
TOKEN_MENIT = 30
MAKS_SALAH = 5
JENDELA_MENIT = 10
MIN_PANJANG = 6


def _hash(pw, salt):
    return hashlib.pbkdf2_hmac("sha256", pw.encode("utf-8"), salt, ITER).hex()


def _now():
    return datetime.now(timezone.utc)


async def is_set(db, sid=SETTING_ID):
    d = await db.app_settings.find_one({"_id": sid})
    return bool(d and d.get("hash"))


async def set_password(db, new_password, current_password=None, by="", sid=SETTING_ID, tcoll="invoice_pw_tokens"):
    """Set / ganti password. Bila sudah ada, `current_password` wajib benar. Return (ok, pesan)."""
    new_password = str(new_password or "")
    if len(new_password) < MIN_PANJANG:
        return False, f"Password minimal {MIN_PANJANG} karakter"
    d = await db.app_settings.find_one({"_id": sid})
    if d and d.get("hash"):
        if not _cocok(d, current_password):
            return False, "Password lama salah"
    salt = os.urandom(16)
    doc = {"hash": _hash(new_password, salt), "salt": salt.hex(), "updated_at": _now().isoformat(), "updated_by": str(by)[:80]}
    await db.app_settings.update_one({"_id": sid}, {"$set": doc}, upsert=True)
    await db[tcoll].delete_many({})     # semua token lama dicabut saat password berubah
    return True, "Password cetak invoice disimpan"


def _cocok(d, pw):
    try:
        h = _hash(str(pw or ""), bytes.fromhex(d.get("salt") or ""))
    except Exception:
        return False
    return hmac.compare_digest(h, str(d.get("hash") or ""))


async def verify(db, password, client="?", sid=SETTING_ID, tcoll="invoice_pw_tokens", acoll="invoice_pw_attempts"):
    """Return (ok, token|pesan, sisa_percobaan). Salah berulang -> diblokir sementara."""
    now = _now()
    batas = (now - timedelta(minutes=JENDELA_MENIT)).isoformat()
    try:
        cur = db[acoll].find({"client": client})
        salah = [a async for a in cur if str(a.get("at") or "") >= batas]
    except Exception:
        salah = []
    if len(salah) >= MAKS_SALAH:
        return False, f"Terlalu banyak percobaan salah. Coba lagi {JENDELA_MENIT} menit lagi.", 0
    d = await db.app_settings.find_one({"_id": sid})
    if not d or not d.get("hash"):
        return True, "", MAKS_SALAH          # belum diset -> gerbang mati
    if not _cocok(d, password):
        await db[acoll].insert_one({"client": client, "at": now.isoformat()})
        return False, "Password salah", max(0, MAKS_SALAH - len(salah) - 1)
    tok = secrets.token_urlsafe(32)
    await db[tcoll].insert_one({"token": tok, "exp": (now + timedelta(minutes=TOKEN_MENIT)).isoformat()})
    return True, tok, MAKS_SALAH


async def token_valid(db, token, sid=SETTING_ID, tcoll="invoice_pw_tokens"):
    """Gerbang: True bila password belum diset, atau token valid & belum kedaluwarsa."""
    if not await is_set(db, sid):
        return True
    if not token:
        return False
    d = await db[tcoll].find_one({"token": str(token)})
    return bool(d and str(d.get("exp") or "") > _now().isoformat())
