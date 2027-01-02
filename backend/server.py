from fastapi import FastAPI, APIRouter, HTTPException, UploadFile, File, Form, Header, Depends, Query, Body, Request
from fastapi.staticfiles import StaticFiles
from fastapi.responses import JSONResponse, Response
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
import os, logging, uuid, shutil, asyncio, io, re, functools, copy
import requests as _requests
from pathlib import Path
from pydantic import BaseModel, Field, ConfigDict
from typing import List, Optional, Any, Dict
import urllib.parse
from datetime import datetime, timezone, timedelta
from odoo_client import OdooClient
from playwright.async_api import async_playwright
import ship_master  # master kapal (panjang/lebar/tipe)
import driver_name  # nama driver efektif (BASTK/tracking)
import invoice_pw  # password cetak invoice (milik pemilik)
import kompensasi_tagihan  # kelompok rincian kompensasi per No. Invoice
import dana  # mutasi dana antar rekening + dana investor (pengajuan -> ACC -> transfer)
import investor_loan  # pinjaman investor: imbal hasil bulanan + pengembalian pokok
import doc_duplikat  # nomor faktur dobel di Histori Dokumen
import nama_kembar  # gabung nama pelanggan kembar (Langkah 2)
import customer_name  # nama pelanggan tunggal (kunci & tulisan resmi)
import app_users  # akun pengguna (Pemilik, undangan, login) — Tahap 1
import kpi  # KPI & poin Admin Operasional 2 (pekan Minggu 09:00 WIB)
import aktivitas  # Riwayat Aktivitas akun
import belum_tagih  # Excel unit PO belum ditagih
import permintaan_harga  # upload permintaan harga pelanggan -> HPP + Excel hasil
import unit_dobel
import input_kilat
import po_duplikat  # duplikat PO ke pelanggan lain (penagihan terpisah)
import konfirmasi_harga  # Excel konfirmasi harga: deal vs invoice per unit
import penawaran_simpan  # penawaran arsip -> riwayat harga pelanggan di Kalkulator HPP
import leg_supplier  # supplier per leg + pembayaran supplier
import driver_incentive  # insentif per checkpoint driver borongan (antrean bayar)
import driver_notif  # notif WhatsApp ke driver saat insentif dibayar
import flip_client  # adapter Flip (transfer ke rekening driver)
import payouts  # transfer driver lewat Flip dengan pengaman (inquiry wajib, anti dobel, payout_logs)
import cashbank  # Kas & Bank: akun + mutasi + saldo
import jobs_cas  # compare-and-set array jobs supplier (anti lost-update)
import supplier_export as SX  # ekspor Excel Rekap Supplier (murni)
import supplier_import as SI  # impor invoice supplier: validasi, duplikat, pencocokan PO, atomik (murni, tanpa DB)
import supplier_finance as SF  # rekap per invoice, riwayat transfer, rekonsiliasi saldo, verifikasi (murni, tanpa DB)
import task_rules as TR  # aturan tugas Driver Tujuan (1 jepret, 1 checkpoint/hari, batas hari)
import ais  # modul AIS (posisi kapal) — provider-agnostic, aman tanpa key
import rekon_sync  # integrasi pembayaran supplier dari Audit Rekon (isolated)
import supplier_audit  # log audit append-only: arsip/hapus supplier, hapus unit/pembayaran, relink
import rekon_orphans  # deteksi pembayaran yatim (Perlu Rekonsiliasi), baca-saja
import rekon_relink  # hubungkan ulang pembayaran: identitas bisnis, usulan, validasi (murni)
import rekon_laporan  # laporan rekonsiliasi bank <-> tagihan per supplier (baca-saja)
import rekon_dup  # sidik transaksi bank + deteksi kemungkinan ganda (Perlu Verifikasi), tanpa hapus/gabung otomatis
import supplier_faktur  # pisah unit ke faktur (projek) baru — logika murni
import hashlib
import riwayat_clear  # clear/arsip Riwayat Pembayaran Supplier — aditif, tanpa delete
import pembelian  # pembelian supplier per nomor (1 simpan = 1 nomor FP)
import tagihan_supplier  # tagihan yang diisi supplier sendiri lewat link pribadi
import biaya_unit  # biaya tambahan per unit (uang makan driver, dll.), ditarik dari PO
import saran_supplier  # saran ketik (input cepat) halaman Supplier
import keuangan_link  # pengajuan bayar + lapor saldo lewat link, disetujui Direktur
import buku_besar  # buku besar otomatis + kas otomatis
import cepat  # isian dokumen otomatis + daftar Belum beres + pendapatan dari invoice
import pricelist_jual  # daftar harga jual dari invoice (baca saja)
import riwayat_hapus  # hapus PERMANEN pembayaran lunas lama (+ unit lunasnya), berpagar & berjejak
import rekon_felis_client  # adapter PULL dari Felis (stub sampai kontrak final)
import rekon_bank  # Rekon Bank (port dari Felis): unggah rekening koran BCA (PDF), riwayat impor, pencarian transaksi
import rekon_tautan  # Rekon-Audit Tahap 2: tautan transaksi bank -> supplier (hanya bukti)
import rekon_laporan  # Rekon-Audit Tahap 3: laporan PDF mutasi rekening koran
import project_biaya  # Project: nilai kontrak + biaya + margin (koleksi `projects`, terisolasi)
import expenses as expenses_mod  # Biaya Umum & Administratif (Fase 3, isolated, terpisah dari HPP)
import ledger_status  # status tagihan supplier (Belum/Sebagian/Lunas) dari ledger — pure
import pnl  # Laporan Laba Rugi (Pendapatan − HPP − Biaya) — bagian pure/agregasi
import invoice_payments  # pembayaran customer per faktur (additive, pure helper)
import supplier_dedup  # AUDIT duplikat master supplier/contacts (READ-ONLY di deploy ini)

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

UPLOAD_DIR = ROOT_DIR / 'uploads'
UPLOAD_DIR.mkdir(exist_ok=True)

ALLOWED_IMG = {'.jpg', '.jpeg', '.png', '.webp', '.heic', '.heif'}
ALLOWED_DOC = {'.pdf'}

# Entitas badan usaha (pembukuan/dokumen). id SAMA dengan docTheme.js frontend &
# modul expenses (pt-alyssa / cv-alyssa-trans). Dipakai agar transaksi PT/CV TIDAK
# tercampur. Nilai lain / typo → "" (tidak di-set), tidak pernah menebak.
DOC_ENTITIES_VALID = ("pt-alyssa", "cv-alyssa-trans")


def _norm_doc_entity(v):
    s = str(v or "").strip()
    return s if s in DOC_ENTITIES_VALID else ""

mongo_url = os.environ['MONGO_URL']
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ['DB_NAME']]

# Optional Odoo webhook (admin can set this in backend/.env to e.g. https://alyssalogistik.co.id/odoo-proxy.php).
# When empty -> no-op (events only logged).
ODOO_WEBHOOK = os.environ.get("ODOO_WEBHOOK_URL", "").strip()

# WhatsApp pickup reminders via Fonnte (https://fonnte.com).
# FONNTE_TOKEN empty -> reminders are logged only (no-op), so dev/staging never sends real WA.
FONNTE_TOKEN     = os.environ.get("FONNTE_TOKEN", "").strip()
REMINDER_TARGET  = os.environ.get("REMINDER_TARGET", "087779270110").strip()
CRON_SECRET      = os.environ.get("CRON_SECRET", "").strip()

# ── WhatsApp provider abstraction (order confirmation / tracking) ──
# Satu abstraksi kirim WA dengan beberapa adapter; pilih via WA_PROVIDER.
#   WA_PROVIDER = fonnte (default) | meta | wablas
# Token/credensial HANYA disimpan di env backend, TIDAK PERNAH di frontend.
#   fonnte : FONNTE_TOKEN (dipakai bareng reminder di atas)
#   meta   : WA_TOKEN (access token), WA_PHONE_ID (phone number id), WA_TEMPLATE (opsional)
#   wablas : WABLAS_TOKEN, WABLAS_DOMAIN
# Kalau token provider kosong -> pesan cuma di-log (no-op), order tetap tersimpan.
# Rem darurat: set WA_ENABLED=false (atau 0/no/off) di env backend untuk MEMATIKAN
# SEMUA kirim WA (konfirmasi/tracking) tanpa deploy ulang kode. Default: nyala.
WA_ENABLED = (os.environ.get("WA_ENABLED", "true").strip().lower() not in ("false", "0", "no", "off"))
WA_PROVIDER      = (os.environ.get("WA_PROVIDER", "fonnte").strip().lower() or "fonnte")
WA_TOKEN         = os.environ.get("WA_TOKEN", "").strip()
WA_PHONE_ID      = os.environ.get("WA_PHONE_ID", "").strip()
WA_TEMPLATE      = os.environ.get("WA_TEMPLATE", "").strip()
WABLAS_TOKEN     = os.environ.get("WABLAS_TOKEN", "").strip()
WABLAS_DOMAIN    = (os.environ.get("WABLAS_DOMAIN", "https://console.wablas.com").strip().rstrip("/"))

# Backend-generated PDF (BASTK) — Chromium headless via Playwright renders the
# real frontend page (same JSX/CSS as on-screen), then page.pdf() produces a
# genuine vector PDF. Jauh lebih konsisten daripada window.print() + dialog
# print bawaan Android, yang perilakunya beda-beda tergantung device/driver.
#
# Railway otomatis nyuntik RAILWAY_ENVIRONMENT_NAME ke tiap service yang
# di-deploy di sana — dipakai sebagai sinyal "ini jalan di Railway" supaya
# fallback localhost:3000 di bawah CUMA aktif pas dev lokal, TIDAK PERNAH di
# production (kalau di production FRONTEND_URL kosong, biarkan kosong &
# biar endpoint balas 503 dengan pesan jelas, daripada diam-diam nyasar ke
# localhost yang jelas salah di server).
#
# FRONTEND_URL sendiri harus diisi di Railway dashboard (backend service ->
# Variables) supaya otomatis ngikutin domain frontend produksi tanpa
# hardcode — pakai Reference Variable Railway:
#   FRONTEND_URL = https://${{<nama-service-frontend>.RAILWAY_PUBLIC_DOMAIN}}
# Railway resolve ini sendiri & auto-update kalau domain frontend berubah.
_ON_RAILWAY = bool(os.environ.get("RAILWAY_ENVIRONMENT_NAME") or os.environ.get("RAILWAY_ENVIRONMENT"))
FRONTEND_URL = os.environ.get("FRONTEND_URL", "").strip().rstrip("/")
if not FRONTEND_URL and not _ON_RAILWAY:
    FRONTEND_URL = "http://localhost:3000"
# Base URL publik untuk link tracking di pesan WhatsApp (halaman pelanggan).
# Urutan: PUBLIC_BASE_URL -> FRONTEND_URL -> domain produksi default.
PUBLIC_BASE_URL = (os.environ.get("PUBLIC_BASE_URL", "").strip().rstrip("/")
                   or FRONTEND_URL
                   or "https://alyssaautologistiks.up.railway.app")
# Override opsional untuk path executable Chromium (dev/sandbox saja — di
# production biarkan kosong, biar Playwright pakai browser hasil
# `playwright install chromium` saat build).
PLAYWRIGHT_CHROMIUM_PATH = os.environ.get("PLAYWRIGHT_CHROMIUM_PATH", "").strip() or None
_pw = None
_browser = None


def _validate_env_on_startup() -> None:
    """Production env hygiene — log warnings for unsafe defaults. Non-fatal."""
    warnings = []
    pin = (os.environ.get("ADMIN_PIN") or "").strip()
    # Cek inline (jangan panggil _admin_locked() di sini — fungsi itu didefinisikan
    # SETELAH _validate_env_on_startup() dipanggil, jadi bakal NameError saat import).
    admin_locked = (os.environ.get("ADMIN_LOCK") or "").strip().lower() in ("1", "true", "yes", "on")
    if not admin_locked:
        warnings.append("[ENV] Admin OPEN (no password). Set ADMIN_LOCK=1 + ADMIN_PIN=<pin> to lock.")
    elif not pin:
        warnings.append("[ENV] ADMIN_LOCK on but ADMIN_PIN not set — admin still OPEN. Set ADMIN_PIN to lock.")
    elif pin == "0000":
        warnings.append("[ENV] ADMIN_PIN is default '0000' — CHANGE before public production deploy!")
    elif len(pin) < 4:
        warnings.append(f"[ENV] ADMIN_PIN length {len(pin)} < 4 — consider stronger PIN.")

    cors = (os.environ.get("CORS_ORIGINS") or "").strip()
    if cors == "*":
        warnings.append("[ENV] CORS_ORIGINS='*' — acceptable for v1.0 launch, restrict to production domain post-launch.")
    elif not cors:
        warnings.append("[ENV] CORS_ORIGINS empty — all cross-origin requests will be blocked.")

    if not (os.environ.get("MONGO_URL") or "").strip():
        warnings.append("[ENV] MONGO_URL missing — backend will not start.")
    if not (os.environ.get("DB_NAME") or "").strip():
        warnings.append("[ENV] DB_NAME missing — backend will not start.")

    # Odoo: just informational
    odoo_keys = [k for k in ("ODOO_URL", "ODOO_DB", "ODOO_USER", "ODOO_KEY") if (os.environ.get(k) or "").strip()]
    if odoo_keys and len(odoo_keys) < 4:
        warnings.append(f"[ENV] Partial Odoo config ({odoo_keys}) — all 4 required to enable XML-RPC sync.")

    if not FRONTEND_URL:
        warnings.append(
            "[ENV] FRONTEND_URL not set — GET /api/trips/{id}/bastk/pdf will return 503. "
            "Set it in Railway dashboard (backend service -> Variables) as a Reference "
            "Variable: FRONTEND_URL=https://${{<frontend-service-name>.RAILWAY_PUBLIC_DOMAIN}}"
        )

    for w in warnings:
        logging.warning(w)


_validate_env_on_startup()

app = FastAPI()
api_router = APIRouter(prefix="/api")

logger = logging.getLogger(__name__)


@app.on_event("startup")
async def _ensure_indexes():
    """Index created_at buat doc_history biar sort terbaru-dulu pakai index
    (nggak in-memory sort) — hindari error 32MB saat record bawa stempel besar."""
    try:
        await db.doc_history.create_index([("created_at", -1)])
    except Exception as e:
        logger.warning(f"[startup] gagal bikin index doc_history.created_at: {e}")


@app.on_event("startup")
async def _ensure_aktivitas_index():
    try:
        await db[aktivitas.COLL].create_index([("ts", -1)])
        await db[aktivitas.COLL].create_index([("user_id", 1), ("ts", -1)])
        await db[kpi.SUBS].create_index([("trip_id", 1)], unique=True)
    except Exception as e:
        logger.warning(f"[startup] gagal bikin index aktivitas/kpi: {e}")


@app.middleware("http")
async def _jejak_aktivitas(request: Request, call_next):
    """Catat siapa mengubah apa (hanya yang membawa token akun dan berhasil). Tidak pernah menggagalkan request."""
    response = await call_next(request)
    try:
        if request.method in ("POST", "PUT", "PATCH", "DELETE") and response.status_code < 400:
            auth = request.headers.get("authorization") or ""
            if auth.lower().startswith("bearer "):
                u = await app_users.verify_token(db, auth[7:].strip())
                if u:
                    await aktivitas.catat(db, u, request.method, request.url.path, response.status_code)
    except Exception as e:
        logger.warning(f"[aktivitas] gagal mencatat: {e}")
    return response


@app.on_event("startup")
async def _load_enforce_flag():
    try:
        await app_users.get_enforce(db, fresh=True)
    except Exception as e:
        logger.warning(f"[startup] gagal memuat saklar wajib-login: {e}")


@app.on_event("startup")
async def _rekon_startup():
    """UNIQUE index anti-duplikat pembayaran dari Audit Rekon (bank_transaction_id).
    Additive — tidak menyentuh collection existing."""
    try:
        await rekon_sync.ensure_indexes(db)
    except Exception as e:
        logger.warning(f"[startup] gagal bikin index rekon: {e}")
    try:
        await rekon_bank.ensure_indexes(db)
        await rekon_tautan.ensure_indexes(db)
    except Exception as e:
        logger.warning(f"[startup] gagal bikin index rekon bank: {e}")


@app.on_event("startup")
async def _project_startup():
    try:
        await project_biaya.ensure_indexes(db)
    except Exception as e:
        logger.warning(f"[startup] gagal init projects: {e}")


@app.on_event("startup")
async def _expenses_startup():
    """Index bantu + seed kategori Biaya/Beban (Fase 3). Additive — koleksi baru
    (expenses, expense_categories), tidak menyentuh collection existing."""
    try:
        await expenses_mod.ensure_indexes(db)
        await expenses_mod.seed_categories(db)
        await expenses_mod.tambah_kategori_2027(db)
        await expenses_mod.tambah_gaji_keuangan(db)
    except Exception as e:
        logger.warning(f"[startup] gagal init expenses: {e}")


@app.on_event("startup")
async def _ais_startup():
    """Cache posisi AIS + worker aisstream. Aman tanpa key (worker no-op,
    Fleet pakai fallback link eksternal)."""
    try:
        await db.ais_positions.create_index("mmsi", unique=True)
    except Exception as e:
        logger.warning(f"[startup] gagal bikin index ais_positions.mmsi: {e}")
    try:
        await db.ship_master.create_index("key", unique=True)
    except Exception as e:
        logger.warning(f"[startup] gagal bikin index ship_master.key: {e}")
    try:
        await db.leg_supplier.create_index("key", unique=True)
    except Exception as e:
        logger.warning(f"[startup] gagal bikin index leg_supplier.key: {e}")
    try:
        ais.start_worker(db)
    except Exception as e:
        logger.warning(f"[startup] gagal start AIS worker: {e}")
    try:
        ais.start_auto_refresh(db)
    except Exception as e:
        logger.warning(f"[startup] gagal start AIS auto-refresh: {e}")



@app.on_event("startup")
async def _launch_pdf_browser():
    """Satu instance Chromium headless dipakai bersama untuk semua request
    PDF (page baru per-request, browser tetap hidup) — launch sekali di
    startup jauh lebih cepat daripada launch Chromium per-request."""
    global _pw, _browser
    if not FRONTEND_URL:
        logger.warning(
            "[pdf] FRONTEND_URL kosong — endpoint /bastk/pdf akan mengembalikan 503. "
            "Set di Railway dashboard (backend service -> Variables) sebagai Reference "
            "Variable: FRONTEND_URL=https://${{<nama-service-frontend>.RAILWAY_PUBLIC_DOMAIN}}"
        )
        return
    try:
        _pw = await async_playwright().start()
        _browser = await _pw.chromium.launch(
            executable_path=PLAYWRIGHT_CHROMIUM_PATH,
            args=["--no-sandbox"],
        )
        logger.info("[pdf] Chromium headless siap untuk generate BASTK PDF.")
    except Exception as e:
        logger.error(f"[pdf] Gagal launch Chromium: {e}")
        _pw, _browser = None, None

# ----- Admin PIN guard (simple, env-driven) -----
# Admin dibuka TANPA password (permintaan owner) biar ga ribet login tiap masuk.
# Mau dikunci lagi: set env ADMIN_LOCK=1 (dan ADMIN_PIN=<pin>) di Railway
# (backend service → Variables) → gerbang PIN otomatis nyala lagi. Ini bikin
# passwordless langsung aktif tanpa perlu hapus ADMIN_PIN yang mungkin sudah ada.
def _admin_locked() -> bool:
    return (os.environ.get("ADMIN_LOCK") or "").strip().lower() in ("1", "true", "yes", "on")


def _pin_matches(x_admin_pin: Optional[str]) -> bool:
    expected = (os.environ.get("ADMIN_PIN") or "").strip()
    return bool(expected and x_admin_pin and x_admin_pin.strip() == expected)


async def _resolve_admin(request: Request, x_admin_pin: Optional[str], authorization: Optional[str]):
    """Siapa yang memanggil endpoint admin.
    1) Token akun valid → hak akses mengikuti peran (403 kalau di luar haknya).
    2) PIN admin valid → akses penuh (jalur darurat).
    3) Kalau saklar 'wajib login akun' aktif → selain di atas ditolak (401).
    4) Selain itu perilaku lama: mode terbuka, atau PIN bila ADMIN_LOCK+ADMIN_PIN."""
    if authorization and authorization.lower().startswith("bearer "):
        u = await app_users.verify_token(db, authorization[7:].strip())
        if u:
            if not app_users.can(u.get("role"), request.method, request.url.path):
                raise HTTPException(403, f"Peran {app_users.ROLES.get(u.get('role'), '')} tidak punya akses ke fitur ini")
            return {"kind": "user", "user": u}
        # token basi/tidak valid → lanjut cek PIN, jangan putus
    if _pin_matches(x_admin_pin):
        return {"kind": "pin", "user": None}
    if await app_users.get_enforce(db):
        raise HTTPException(401, "Silakan masuk dengan akun atau PIN admin")
    if _admin_locked():
        expected = (os.environ.get("ADMIN_PIN") or "").strip()
        if expected:
            raise HTTPException(401, "Invalid or missing admin PIN")
    return {"kind": "open", "user": None}


# Supplier diarsipkan (soft delete) tidak ikut daftar aktif / agregat / pencocokan duplikat; datanya tetap utuh.
_SUP_AKTIF = {"status": {"$ne": "archived"}}


async def _require_approver(request: Request) -> dict:
    """Persetujuan pembayaran: HANYA akun Super Admin (Pemilik) atau Finance Approver yang ditunjuk. Dicek di backend dari
    token akun. PIN admin / mode terbuka TIDAK cukup (tidak ada identitas yang bisa diaudit)."""
    auth = request.headers.get("Authorization") or ""
    if not auth.lower().startswith("bearer "):
        raise HTTPException(401, "Persetujuan wajib memakai akun Super Admin / Finance Approver (PIN admin tidak cukup).")
    u = await app_users.verify_token(db, auth[7:].strip())
    if not u:
        raise HTTPException(401, "Sesi akun tidak valid atau sudah habis. Masuk ulang.")
    if not app_users.is_finance_approver(u):
        raise HTTPException(403, "Hanya Super Admin atau Finance Approver yang ditunjuk yang boleh menyetujui.")
    return u


async def _reauth_approver(u: dict, password: str) -> None:
    """Autentikasi ulang (ketik password lagi) sebelum persetujuan. Salah = 401, terkunci = 423."""
    try:
        await app_users.reauth(db, u["user_id"], password)
    except PermissionError as e:
        raise HTTPException(423, str(e))
    except ValueError as e:
        raise HTTPException(401, str(e))


def _approver_name(u: dict) -> str:
    return (u.get("nama") or u.get("email") or "Approver")[:80]


async def _audit_actor(request: Request) -> str:
    """Nama pelaku untuk log audit (akun > PIN > Admin). Tidak pernah melempar error."""
    try:
        who = await _resolve_admin(request, request.headers.get("X-Admin-Pin"), request.headers.get("Authorization"))
    except HTTPException:
        return "Admin"
    u = who.get("user") or {}
    return (u.get("nama") or u.get("email") or ("PIN admin" if who.get("kind") == "pin" else "Admin"))[:80]


async def require_admin_pin(
    request: Request,
    x_admin_pin: Optional[str] = Header(default=None, alias="X-Admin-Pin"),
    authorization: Optional[str] = Header(default=None, alias="Authorization"),
) -> bool:
    await _resolve_admin(request, x_admin_pin, authorization)
    return True


def _admin_is_open() -> bool:
    """True kalau admin lagi mode TERBUKA (tanpa PIN) — sama dengan syarat require_admin_pin:
    ADMIN_LOCK mati, atau ADMIN_PIN tidak di-set."""
    if app_users.ENFORCE_CACHE.get("v"):
        return False  # saklar wajib login aktif → tidak ada mode terbuka
    return (not _admin_locked()) or not (os.environ.get("ADMIN_PIN") or "").strip()


def require_vendor_pin(
    x_admin_pin: Optional[str] = Header(default=None, alias="X-Admin-Pin"),
    x_admin_embedded: Optional[str] = Header(default=None, alias="X-Admin-Embedded"),
) -> bool:
    """Role khusus 'Catat Bayar Vendor' (mobile). Menerima VENDOR_PIN (akses
    terbatas: HANYA endpoint /vendor-mobile/*) atau ADMIN_PIN (admin penuh juga
    boleh). PIN vendor tidak bisa dipakai di endpoint admin lain karena hanya
    grup /vendor-mobile/* yang memakai dependency ini.

    Pengecualian: halaman ini dibuka dari DALAM dashboard admin (header
    X-Admin-Embedded: 1) saat admin lagi mode TERBUKA (tanpa PIN). Admin sudah
    'masuk' dan seluruh endpoint /admin/* memang terbuka di mode itu, jadi tidak
    perlu minta PIN lagi. Halaman vendor mandiri (tanpa header itu) tetap wajib PIN,
    dan begitu admin dikunci (ADMIN_LOCK + ADMIN_PIN) PIN kembali wajib."""
    given = (x_admin_pin or "").strip()
    admin = (os.environ.get("ADMIN_PIN") or "").strip()
    vendor = (os.environ.get("VENDOR_PIN") or "").strip()
    if given and ((admin and given == admin) or (vendor and given == vendor)):
        return True
    if (x_admin_embedded or "").strip() == "1" and _admin_is_open():
        return True
    if not given:
        raise HTTPException(401, "Missing PIN")
    raise HTTPException(401, "Invalid PIN")


async def require_vendor_access(
    x_admin_pin: Optional[str] = Header(default=None, alias="X-Admin-Pin"),
    x_admin_embedded: Optional[str] = Header(default=None, alias="X-Admin-Embedded"),
    authorization: Optional[str] = Header(default=None, alias="Authorization"),
) -> bool:
    """Akun Pemilik/Keuangan boleh catat bayar vendor; selain itu aturan PIN lama (require_vendor_pin)."""
    if authorization and authorization.lower().startswith("bearer "):
        u = await app_users.verify_token(db, authorization[7:].strip())
        if u and u.get("role") in ("pemilik", "keuangan"):
            return True
    return require_vendor_pin(x_admin_pin, x_admin_embedded)


# WIB timezone helper (UTC+7) for daily checkpoint
WIB = timezone(timedelta(hours=7))
def today_wib() -> str:
    return datetime.now(WIB).strftime("%Y-%m-%d")


# ── Anti "lost update" pada supplier_profiles.jobs ────────────────────────────
# Banyak endpoint lama membaca dokumen supplier, mengubah array `jobs` di memori, lalu MENULIS ULANG seluruh array.
# Dua admin yang bekerja bersamaan bisa saling menimpa (unit/pembayaran hilang). Perbaikan di level MongoDB:
#   - Penambahan murni (unit baru, impor) = `$push` atomik.
#   - Edit baca-ubah-tulis = compare-and-set pada penghitung `jobs_ver` (hanya menulis bila belum ada yang mengubah
#     sejak dibaca), lalu naik satu. Konflik -> baca ulang & ulangi (endpoint tanpa unggah file) atau 409 yang jelas.
#   - Semua penulis `jobs` (atomik atau CAS) menaikkan `jobs_ver`, sehingga editor yang terlanjur membaca pasti gagal CAS.
JobsConflict = jobs_cas.JobsConflict


async def _jobs_commit(supplier_id: str, ver, fields: dict) -> None:
    """Tulis `fields` (mis. {"jobs": [...], "projects": [...]}) HANYA bila `jobs_ver` masih sama dengan saat dibaca."""
    try:
        await jobs_cas.commit(db, supplier_id, ver, fields)
    except jobs_cas.SupplierGone:
        raise HTTPException(404, "Supplier tidak ditemukan")


def _jobs_retry(retries: int = 6):
    """Ulangi seluruh endpoint bila CAS `jobs_ver` bentrok (data dibaca ulang segar). retries=0 untuk endpoint dengan
    unggahan file (file tidak boleh dibaca dua kali): bentrok langsung menjadi 409 yang meminta ulangi."""
    def deco(fn):
        @functools.wraps(fn)
        async def wrapper(*a, **k):
            for i in range(retries + 1):
                try:
                    return await fn(*a, **k)
                except JobsConflict:
                    if i < retries:
                        await asyncio.sleep(0.02 * (i + 1))
            raise HTTPException(409, "Data supplier baru saja diubah admin lain. Muat ulang halaman lalu ulangi; tidak ada yang tertimpa.")
        return wrapper
    return deco


async def notify_odoo(event: str, payload: dict) -> None:
    """Fire-and-forget event to admin's Odoo proxy. Never raises."""
    if not ODOO_WEBHOOK:
        logger.info(f"[odoo:skip] {event}: {payload}")
        return
    body = {"event": event, "data": payload, "ts": datetime.now(timezone.utc).isoformat()}
    def _post():
        try:
            _requests.post(ODOO_WEBHOOK, json=body, timeout=5)
        except Exception as e:
            logger.warning(f"[odoo:fail] {event}: {e}")
    try:
        await asyncio.to_thread(_post)
    except Exception as e:
        logger.warning(f"[odoo:dispatch_fail] {e}")


def _wa_normalize(no: str) -> str:
    """Indonesian local number -> Fonnte/E.164-ish format (08xx -> 628xx)."""
    n = "".join(ch for ch in (no or "") if ch.isdigit())
    if n.startswith("0"):
        n = "62" + n[1:]
    return n


async def send_whatsapp(target: str, message: str) -> bool:
    """Fire-and-forget WhatsApp via Fonnte. Never raises. Returns True if accepted by gateway."""
    to = _wa_normalize(target)
    if not FONNTE_TOKEN:
        logger.info(f"[wa:skip] (no FONNTE_TOKEN) to={to}: {message[:60]}")
        return False
    if not to:
        logger.warning("[wa:skip] empty target")
        return False
    def _post() -> bool:
        try:
            r = _requests.post(
                "https://api.fonnte.com/send",
                headers={"Authorization": FONNTE_TOKEN},
                data={"target": to, "message": message},
                timeout=10,
            )
            ok = r.status_code == 200 and (r.json() or {}).get("status", False)
            if not ok:
                logger.warning(f"[wa:fail] to={to} status={r.status_code} body={r.text[:200]}")
            return bool(ok)
        except Exception as e:
            logger.warning(f"[wa:fail] to={to}: {e}")
            return False
    try:
        return await asyncio.to_thread(_post)
    except Exception as e:
        logger.warning(f"[wa:dispatch_fail] {e}")
        return False


# ── WhatsApp valid-number check (Indonesia) ──
def _wa_valid_id(no: str) -> bool:
    """True kalau nomor HP Indonesia valid setelah dinormalisasi ke 62xxxx.
    Aturan: mulai '628', total 10-15 digit (mis. 628123456789)."""
    n = _wa_normalize(no)
    return n.startswith("628") and 10 <= len(n) <= 15


def _wa_send_sync(to: str, message: str) -> dict:
    """Blocking send lewat provider terpilih (WA_PROVIDER). Tidak pernah raise.
    Return: {ok: bool, message_id: str|None, error: str|None, provider: str}.
    Token cuma dibaca dari env backend — tidak pernah dari request/frontend."""
    prov = WA_PROVIDER
    try:
        if prov == "meta":
            if not (WA_TOKEN and WA_PHONE_ID):
                logger.info(f"[wa:skip] (meta creds kosong) to={to}")
                return {"ok": False, "message_id": None, "error": "meta_creds_missing", "provider": prov}
            r = _requests.post(
                f"https://graph.facebook.com/v19.0/{WA_PHONE_ID}/messages",
                headers={"Authorization": f"Bearer {WA_TOKEN}", "Content-Type": "application/json"},
                json={"messaging_product": "whatsapp", "to": to, "type": "text",
                      "text": {"preview_url": True, "body": message}},
                timeout=15,
            )
            body = {}
            try: body = r.json() or {}
            except Exception: pass
            if r.status_code // 100 == 2:
                mid = (((body.get("messages") or [{}])[0]) or {}).get("id")
                return {"ok": True, "message_id": mid, "error": None, "provider": prov}
            return {"ok": False, "message_id": None, "error": f"http {r.status_code}: {r.text[:200]}", "provider": prov}

        if prov == "wablas":
            if not WABLAS_TOKEN:
                logger.info(f"[wa:skip] (wablas token kosong) to={to}")
                return {"ok": False, "message_id": None, "error": "wablas_token_missing", "provider": prov}
            r = _requests.post(
                f"{WABLAS_DOMAIN}/api/send-message",
                headers={"Authorization": WABLAS_TOKEN},
                data={"phone": to, "message": message},
                timeout=15,
            )
            body = {}
            try: body = r.json() or {}
            except Exception: pass
            ok = r.status_code // 100 == 2 and bool(body.get("status", False) if isinstance(body, dict) else False)
            mid = None
            if isinstance(body, dict):
                data = body.get("data") or {}
                if isinstance(data, dict):
                    msgs = data.get("messages") or []
                    if msgs and isinstance(msgs, list):
                        mid = (msgs[0] or {}).get("id")
                    mid = mid or data.get("id")
            if ok:
                return {"ok": True, "message_id": mid, "error": None, "provider": prov}
            return {"ok": False, "message_id": None, "error": f"http {r.status_code}: {r.text[:200]}", "provider": prov}

        # default: fonnte
        if not FONNTE_TOKEN:
            logger.info(f"[wa:skip] (no FONNTE_TOKEN) to={to}: {message[:60]}")
            return {"ok": False, "message_id": None, "error": "fonnte_token_missing", "provider": "fonnte"}
        r = _requests.post(
            "https://api.fonnte.com/send",
            headers={"Authorization": FONNTE_TOKEN},
            data={"target": to, "message": message},
            timeout=15,
        )
        body = {}
        try: body = r.json() or {}
        except Exception: pass
        ok = r.status_code == 200 and bool(body.get("status", False))
        mid = None
        idv = body.get("id")
        if isinstance(idv, list) and idv:
            mid = str(idv[0])
        elif idv:
            mid = str(idv)
        if ok:
            return {"ok": True, "message_id": mid, "error": None, "provider": "fonnte"}
        return {"ok": False, "message_id": None, "error": f"http {r.status_code}: {r.text[:200]}", "provider": "fonnte"}
    except Exception as e:
        return {"ok": False, "message_id": None, "error": str(e)[:200], "provider": prov}


async def wa_send(to: str, message: str) -> dict:
    """Async wrapper untuk provider WA. Never raises."""
    if not WA_ENABLED:
        logger.warning(f"[wa:disabled] WA_ENABLED=false — tidak kirim ke {to}: {message[:50]}")
        return {"ok": False, "message_id": None, "error": "wa_disabled", "provider": WA_PROVIDER}
    try:
        return await asyncio.to_thread(_wa_send_sync, to, message)
    except Exception as e:
        logger.warning(f"[wa:dispatch_fail] {e}")
        return {"ok": False, "message_id": None, "error": str(e)[:200], "provider": WA_PROVIDER}


def _order_tipe_display(order: dict) -> str:
    """Gabung kategori kendaraan + tipe/model jadi 1 string tampil.
    Contoh: 'MOBIL · HIACE C'. Dipakai di pesan WA & tracking pelanggan."""
    units = order.get("units")
    unit0 = units[0] if isinstance(units, list) and units else {}
    parts = []
    for p in [order.get("vehicle_type"), unit0.get("tipe_model") or order.get("tipe_model")]:
        p = (p or "").strip()
        if p and p not in parts:
            parts.append(p)
    return " · ".join(parts)


def _tracking_message(nama: str, resi: str, tracking_url: str,
                      tipe: str = "", nopol: str = "") -> str:
    # Baris detail kendaraan — hanya muncul kalau datanya ada (cargo bisa kosong).
    detail = ""
    tipe = (tipe or "").strip()
    nopol = (nopol or "").strip()
    if tipe:
        detail += f"Tipe Kendaraan:\n{tipe}\n\n"
    if nopol:
        detail += f"No. Polisi:\n{nopol}\n\n"
    return (
        f"Halo Bapak/Ibu {nama or 'Pelanggan'},\n\n"
        "Terima kasih telah mempercayakan pengiriman kendaraan Anda kepada "
        "PT Alyssa Auto Logistik.\n\n"
        "Pesanan Anda telah berhasil dibuat.\n\n"
        f"Nomor Resi / Trip ID:\n{resi}\n\n"
        f"{detail}"
        "Lacak status pengiriman melalui tautan berikut:\n"
        f"{tracking_url}\n\n"
        "Simpan pesan ini agar nomor resi dan link tracking mudah ditemukan kembali.\n\n"
        "PT Alyssa Auto Logistik\n"
        "Spesialis Pengiriman Kendaraan Seluruh Indonesia"
    )


def _wa_mask(no: str) -> str:
    """628123456789 -> 6281****6789 (buat ditampilkan di halaman sukses)."""
    n = _wa_normalize(no)
    if len(n) <= 8:
        return n
    return n[:4] + "*" * (len(n) - 8) + n[-4:]


async def send_tracking_whatsapp(order: dict, resend: bool = False) -> dict:
    """Kirim pesan konfirmasi + link tracking ke nomor WA pelanggan.
    - resi = order_id (langsung ada; tracking resolve lewat /public/trips fallback)
    - best-effort: order tetap tersimpan walau gagal
    - simpan status/message_id/waktu ke order (wa_*), idempotent lewat order_id
    Return dict field wa_* yang tersimpan."""
    order_id = order.get("order_id")
    to_raw = order.get("customer_hp") or ""
    now = datetime.now(timezone.utc).isoformat()

    # Idempoten: di jalur OTOMATIS (resend=False), 1 order hanya boleh kirim
    # konfirmasi "berhasil dibuat" SEKALI seumur hidup. Cegah blast berulang bila
    # fungsi ini ke-trigger lagi (deploy/restart/integrasi/aksi ganda). Kirim ulang
    # manual (resend=True dari tombol admin/pelanggan) tetap diizinkan.
    if not resend and order.get("wa_status") in ("terkirim", "dikirim_ulang"):
        logger.info(f"[wa:skip-dup] {order_id} sudah pernah terkirim — lewati auto-send ulang.")
        return {"wa_status": order.get("wa_status"), "wa_skipped_duplicate": True}

    # Validasi nomor — jangan kirim kalau tidak valid
    if not _wa_valid_id(to_raw):
        upd = {"wa_status": "gagal", "wa_error": "nomor WA tidak valid",
               "wa_to": _wa_normalize(to_raw), "wa_updated_at": now}
        await db.orders.update_one({"order_id": order_id}, {"$set": upd})
        return upd

    to = _wa_normalize(to_raw)
    resi = order_id
    tracking_url = f"{PUBLIC_BASE_URL}/?track={order_id}"
    # Detail kendaraan buat pesan WA: Tipe (kategori + model) & No. Polisi.
    unit0 = (order.get("units") or [{}])[0] if isinstance(order.get("units"), list) else {}
    tipe = _order_tipe_display(order)
    nopol = (order.get("nopol") or unit0.get("nopol") or "").strip()
    msg = _tracking_message(order.get("customer_nama") or "", resi, tracking_url, tipe, nopol)

    res = await wa_send(to, msg)
    upd = {
        "wa_to": to,
        "wa_tracking_url": tracking_url,
        "wa_updated_at": now,
        "wa_message_id": res.get("message_id"),
        "wa_provider": res.get("provider"),
        "wa_attempts": int(order.get("wa_attempts") or 0) + 1,
    }
    if res.get("ok"):
        upd["wa_status"] = "dikirim_ulang" if resend else "terkirim"
        upd["wa_sent_at"] = now
        upd["wa_error"] = None
    else:
        upd["wa_status"] = "gagal"
        upd["wa_error"] = res.get("error") or "gagal kirim"
    await db.orders.update_one({"order_id": order_id}, {"$set": upd})
    return upd


# ---------- Models ----------
class TripInit(BaseModel):
    trip_id: str
    driver_id: Optional[str] = None
    nopol: str
    route: str = ""
    uj: int = 0
    t1: int = 0
    t2: int = 0
    t3: int = 0
    bonus_daily: int = 30000
    bonus_kerajinan: int = 150000
    tipe_kendaraan: str = ""
    no_rangka: str = ""
    legs: List[Dict[str, Any]] = []   # [{jalur, asal, tujuan, kapal, harga, status}]

class DriverName(BaseModel):
    nama: str

class CairBody(BaseModel):
    tahap: int   # 1, 2, or 3

class WAAction(BaseModel):
    nama: Optional[str] = None


def trip_doc_to_public(doc: dict) -> dict:
    doc.pop("_id", None)
    return doc


# ---------- Endpoints ----------
@api_router.get("/")
async def root():
    return {"message": "Alyssa Driver Checkpoint API", "v": "1.0"}


VALID_STAGES = {"asal", "kapal", "tujuan", "dokumen"}


@api_router.post("/trips/init")
async def init_trip(payload: TripInit):
    """Idempotent — buat trip kalau belum ada, kalau sudah ada return existing."""
    existing = await db.trips.find_one({"trip_id": payload.trip_id})
    if existing:
        # ensure album field exists for legacy docs created before v2.2
        if "album" not in existing:
            await db.trips.update_one(
                {"trip_id": payload.trip_id},
                {"$set": {"album": {"asal": [], "kapal": [], "tujuan": [], "dokumen": []}}}
            )
            existing = await db.trips.find_one({"trip_id": payload.trip_id})
        return trip_doc_to_public(existing)
    doc = payload.model_dump()
    doc.update({
        "id": str(uuid.uuid4()),
        "nama_driver": "",
        "sop_read": False,
        "initial_photos": {},
        "daily_checkpoints": [],
        "handover": {"bastk": [], "resi": None},
        # Album foto per tahap perjalanan (selaras dengan PO Admin PHP existing)
        "album": {"asal": [], "kapal": [], "tujuan": [], "dokumen": []},
        "cair": {"1": False, "2": False, "3": False},
        "xendit": {
            "t1": {"id": None, "status": None, "ts": None},
            "t2": {"id": None, "status": None, "ts": None},
            "t3": {"id": None, "status": None, "ts": None},
        },
        "odoo_synced": {"handover": False, "cair_1": False, "cair_2": False, "cair_3": False},
        "created_at": datetime.now(timezone.utc).isoformat(),
        "updated_at": datetime.now(timezone.utc).isoformat(),
    })
    await db.trips.insert_one(doc)
    return trip_doc_to_public(doc)


@api_router.get("/trips/{trip_id}")
async def get_trip(trip_id: str):
    doc = await db.trips.find_one({"trip_id": trip_id})
    if not doc:
        raise HTTPException(404, "Trip not found")
    return trip_doc_to_public(doc)


@api_router.post("/trips/{trip_id}/driver-name")
async def set_driver_name(trip_id: str, payload: DriverName):
    nama = payload.nama.strip().upper()   # nama driver selalu HURUF BESAR (konsisten di PO, BASTK, insentif)
    if not nama:
        raise HTTPException(400, "Nama tidak boleh kosong")
    res = await db.trips.update_one(
        {"trip_id": trip_id},
        {"$set": {"nama_driver": nama, "updated_at": datetime.now(timezone.utc).isoformat()}}
    )
    if res.matched_count == 0:
        raise HTTPException(404, "Trip not found")
    doc = await db.trips.find_one({"trip_id": trip_id})
    return trip_doc_to_public(doc)


@api_router.post("/trips/{trip_id}/sop-read")
async def mark_sop_read(trip_id: str):
    await db.trips.update_one({"trip_id": trip_id}, {"$set": {"sop_read": True, "updated_at": datetime.now(timezone.utc).isoformat()}})
    return {"ok": True}


MIME_TO_EXT = {
    "image/jpeg": ".jpg", "image/jpg": ".jpg", "image/png": ".png",
    "image/webp": ".webp", "image/heic": ".heic", "image/heif": ".heic",
    "application/pdf": ".pdf",
}

# Kebalikan MIME_TO_EXT: dipakai supaya Content-Type yang tersimpan ke Supabase
# selalu benar (bukan application/octet-stream). Kalau octet-stream, Supabase
# kirim header nosniff -> browser nolak render gambar -> bukti transfer blank.
EXT_TO_MIME = {
    ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png",
    ".webp": "image/webp", ".heic": "image/heic", ".heif": "image/heif",
    ".pdf": "application/pdf",
}

SUPABASE_URL    = os.environ.get("SUPABASE_URL", "").strip().rstrip("/")
SUPABASE_KEY    = os.environ.get("SUPABASE_SERVICE_KEY", "").strip()
SUPABASE_BUCKET = os.environ.get("SUPABASE_BUCKET", "fleet-photos").strip()

def _is_heic(ext: str, content_type: str) -> bool:
    return ext in (".heic", ".heif") or content_type in ("image/heic", "image/heif")

def _convert_heic_bytes(data: bytes) -> bytes:
    """HEIC/HEIF -> JPEG bytes. Jaring pengaman server-side: browser Chrome/Edge/
    Firefox tidak bisa decode HEIC (format default kamera iPhone), jadi walaupun
    konversi di sisi browser gagal/dilewati, yang tersimpan di storage tidak
    pernah HEIC mentah."""
    import pillow_heif
    from PIL import Image
    heif = pillow_heif.read_heif(data)
    img = Image.frombytes(heif.mode, heif.size, heif.data, "raw")
    buf = io.BytesIO()
    img.convert("RGB").save(buf, format="JPEG", quality=90)
    return buf.getvalue()

def _store_bytes(entity_id: str, sub: str, data: bytes, ext: str, content_type: str) -> str:
    fname = f"{uuid.uuid4().hex}{ext}"
    storage_path = f"{entity_id}/{sub}/{fname}"

    if SUPABASE_URL and SUPABASE_KEY:
        # Upload ke Supabase Storage
        upload_url = f"{SUPABASE_URL}/storage/v1/object/{SUPABASE_BUCKET}/{storage_path}"
        resp = _requests.post(
            upload_url,
            headers={
                "Authorization": f"Bearer {SUPABASE_KEY}",
                "Content-Type": content_type,
                "x-upsert": "true",
            },
            data=data,
            timeout=30,
        )
        if resp.status_code not in (200, 201):
            logger.error(f"[supabase:upload_fail] {resp.status_code} {resp.text[:200]}")
            raise HTTPException(500, f"Gagal upload foto: {resp.status_code}")
        public_url = f"{SUPABASE_URL}/storage/v1/object/public/{SUPABASE_BUCKET}/{storage_path}"
        logger.info(f"[supabase:upload_ok] {public_url}")
        return public_url
    else:
        # Fallback ke filesystem lokal (development)
        folder = UPLOAD_DIR / entity_id / sub
        folder.mkdir(parents=True, exist_ok=True)
        fpath = folder / fname
        with fpath.open("wb") as f:
            f.write(data)
        return f"/api/uploads/{entity_id}/{sub}/{fname}"

def _fetch_upload_bytes(url: str) -> bytes:
    if url.startswith("http://") or url.startswith("https://"):
        resp = _requests.get(url, timeout=30)
        resp.raise_for_status()
        return resp.content
    rel = url.split("/api/uploads/", 1)[-1]
    return (UPLOAD_DIR / rel).read_bytes()

def _save_upload(trip_id: str, sub: str, file: UploadFile, allowed: set) -> str:
    ext = Path(file.filename or "").suffix.lower()
    if not ext or ext not in allowed:
        ext = MIME_TO_EXT.get((file.content_type or "").split(";")[0].strip().lower(), ext)
    if ext not in allowed:
        raise HTTPException(400, f"Format file tidak didukung: {file.content_type or ext}")

    # Content-Type ditentukan dari EKSTENSI (bukan cuma dari browser), supaya
    # tidak pernah tersimpan sebagai octet-stream. Browser kadang kirim file
    # tanpa mime type -> kalau dipakai apa adanya, gambar jadi blank pas dibuka.
    content_type = EXT_TO_MIME.get(ext) or (file.content_type or "application/octet-stream").split(";")[0].strip()
    data = file.file.read()

    if _is_heic(ext, content_type):
        try:
            data = _convert_heic_bytes(data)
            ext, content_type = ".jpg", "image/jpeg"
        except Exception as e:
            logger.warning(f"[heic] gagal convert server-side, simpan HEIC asli: {trip_id}/{sub}: {e}")

    return _store_bytes(trip_id, sub, data, ext, content_type)


def _save_upload_soft(entity_id: str, sub: str, file: UploadFile, allowed: set):
    """Versi 'tahan banting' dari _save_upload buat flow PEMBAYARAN: kalau upload
    bukti gagal (mis. Supabase 402/kuota, jaringan), JANGAN gagalkan seluruh
    request. Balikin (url_or_None, warning_or_None) supaya pembayaran tetap
    tersimpan tanpa bukti — bukti bisa diupload belakangan lewat menu detail.
    Format file salah (400) tetap dianggap warning, bukan gagal total."""
    try:
        return _save_upload(entity_id, sub, file, allowed), None
    except HTTPException as e:
        logger.error(f"[bukti:soft_fail] {getattr(e, 'detail', e)}")
        return None, f"Bukti gagal diupload ({getattr(e, 'detail', 'error')}). Pembayaran tetap tersimpan — upload bukti lagi nanti."
    except Exception as e:
        logger.error(f"[bukti:soft_fail] {e}")
        return None, "Bukti gagal diupload. Pembayaran tetap tersimpan — upload bukti lagi nanti."


@api_router.get("/media")
async def media_proxy(u: str):
    """Proxy gambar/PDF (bukti transfer, dokumen) dari Supabase dengan Content-Type
    yang benar + inline. Fungsinya: bukti lama yang ke-upload dengan mime type salah
    (application/octet-stream) tetap TAMPIL di browser, bukan blank. Hanya melayani
    URL storage milik kita sendiri (anti open-proxy / SSRF)."""
    if not u:
        raise HTTPException(400, "url kosong")
    ok = False
    if SUPABASE_URL and u.startswith(f"{SUPABASE_URL}/storage/v1/object/public/"):
        ok = True
    if not ok:
        raise HTTPException(400, "url tidak diizinkan")
    try:
        resp = _requests.get(u, timeout=30)
        resp.raise_for_status()
    except Exception as e:
        raise HTTPException(502, f"gagal ambil file: {e}")
    ext = Path(u.split("?", 1)[0]).suffix.lower()
    ctype = EXT_TO_MIME.get(ext) or "application/octet-stream"
    return Response(
        content=resp.content,
        media_type=ctype,
        headers={"Content-Disposition": "inline", "Cache-Control": "public, max-age=86400"},
    )


@api_router.post("/trips/{trip_id}/photos/initial")
async def upload_initial_photo(trip_id: str, slot: str = Form(...), foto: UploadFile = File(...)):
    """slot in: depan, belakang, kiri, kanan, spidometer (5 wajib)"""
    valid_slots = {"depan", "belakang", "kiri", "kanan", "spidometer"}
    if slot not in valid_slots:
        raise HTTPException(400, f"Slot tidak valid. Pilihan: {valid_slots}")
    trip = await db.trips.find_one({"trip_id": trip_id})
    if not trip:
        raise HTTPException(404, "Trip not found")
    url = _save_upload(trip_id, f"initial/{slot}", foto, ALLOWED_IMG)
    entry = {"url": url, "ts": datetime.now(timezone.utc).isoformat()}
    await db.trips.update_one(
        {"trip_id": trip_id},
        {"$set": {f"initial_photos.{slot}": entry, "updated_at": datetime.now(timezone.utc).isoformat()}}
    )
    # auto-cair T1 kalau semua 6 initial sudah lengkap
    trip = await db.trips.find_one({"trip_id": trip_id})
    initial_complete_now = all(s in (trip.get("initial_photos") or {}) for s in valid_slots)
    if initial_complete_now and not trip.get("cair", {}).get("1"):
        await db.trips.update_one({"trip_id": trip_id}, {"$set": {"cair.1": True}})
        # Notify Odoo: initial complete + T1 auto-cair
        await notify_odoo("trip.initial_complete", {
            "trip_id": trip_id,
            "nopol": trip.get("nopol"),
            "nama_driver": trip.get("nama_driver"),
            "tahap": 1,
            "amount": trip.get("t1", 0),
        })
    doc = await db.trips.find_one({"trip_id": trip_id})
    return trip_doc_to_public(doc)


@api_router.post("/trips/{trip_id}/photos/daily")
async def upload_daily_photo(
    trip_id: str,
    foto: UploadFile = File(...),
    lat: Optional[float] = Form(None),
    lng: Optional[float] = Form(None),
    status: Optional[str] = Form(None),  # Berangkat|Checkpoint 1|Checkpoint 2|Checkpoint 3|Tiba Tujuan
    keterangan: Optional[str] = Form(None),
    alamat: Optional[str] = Form(None),   # nama lokasi (reverse-geocode dari HP)
    client_id: Optional[str] = Form(None),   # id unik dari HP driver: kirim ulang = aman (idempotent)
    taken_at: Optional[str] = Form(None),    # ISO waktu foto diambil (foto antre bisa terkirim terlambat)
):
    trip = await db.trips.find_one({"trip_id": trip_id})
    if not trip:
        raise HTTPException(404, "Trip not found")
    daily = trip.get("daily_checkpoints") or []
    cid = (client_id or "").strip()[:64]
    # Kiriman ulang dari antrean HP (respons sebelumnya hilang di jalan): foto sudah
    # tercatat -> jangan dobel, cukup balikin data terbaru.
    if cid and any(cp.get("client_id") == cid for cp in daily):
        return trip_doc_to_public(trip)
    now_utc = datetime.now(timezone.utc)
    ts_dt = now_utc
    if taken_at:
        try:
            t = datetime.fromisoformat(str(taken_at).strip().replace("Z", "+00:00"))
            if t.tzinfo is None:
                t = t.replace(tzinfo=timezone.utc)
            # Hanya percaya waktu foto yang masuk akal: maks 48 jam lalu, tidak dari masa depan.
            if now_utc - timedelta(hours=48) <= t <= now_utc + timedelta(minutes=5):
                ts_dt = t
        except Exception:
            pass
    today = ts_dt.astimezone(WIB).strftime("%Y-%m-%d") if ts_dt is not now_utc else today_wib()
    if any(cp.get("date") == today for cp in daily):
        raise HTTPException(409, "Foto hari ini sudah terkirim")
    url = _save_upload(trip_id, "daily", foto, ALLOWED_IMG)
    entry = {
        "id": str(uuid.uuid4()),
        "date": today,
        "url": url,
        "ts": ts_dt.isoformat(),
    }
    if cid:
        entry["client_id"] = cid
    if lat is not None and lng is not None:
        entry["lat"] = float(lat)
        entry["lng"] = float(lng)
    valid_status = {"Berangkat", "Checkpoint 1", "Checkpoint 2", "Checkpoint 3", "Tiba Tujuan"}
    if status and status in valid_status:
        entry["status"] = status
    if keterangan:
        entry["keterangan"] = keterangan.strip()[:300]
    if alamat:
        entry["alamat"] = alamat.strip()[:200]
    await db.trips.update_one(
        {"trip_id": trip_id},
        {"$push": {"daily_checkpoints": entry}, "$set": {"updated_at": datetime.now(timezone.utc).isoformat()}}
    )
    try:   # insentif driver borongan (hanya kalau trip diberi tanda); gagal tidak boleh menggagalkan upload foto
        await driver_incentive.maybe_create(db, trip, entry)
    except Exception as e:
        logger.warning(f"[insentif] gagal catat antrean: {e}")
    doc = await db.trips.find_one({"trip_id": trip_id})
    return trip_doc_to_public(doc)


async def _maybe_notify_handover_complete(trip_id: str):
    """Trigger Odoo notification once when both BASTK + Resi are present (idempotent)."""
    trip = await db.trips.find_one({"trip_id": trip_id})
    if not trip:
        return
    h = trip.get("handover") or {}
    if h.get("bastk") and h.get("resi") and not (trip.get("odoo_synced") or {}).get("handover"):
        await db.trips.update_one({"trip_id": trip_id}, {"$set": {"odoo_synced.handover": True}})
        await notify_odoo("trip.handover_complete", {
            "trip_id": trip_id,
            "nopol": trip.get("nopol"),
            "nama_driver": trip.get("nama_driver"),
            "tipe_kendaraan": trip.get("tipe_kendaraan"),
            "no_rangka": trip.get("no_rangka"),
            "bastk_count": len(h.get("bastk", [])),
            "resi_url": (h.get("resi") or {}).get("url"),
        })
        asyncio.create_task(_odoo_confirm_invoice(trip_id, trip))


@api_router.post("/trips/{trip_id}/photos/handover-bastk")
async def upload_bastk(trip_id: str, foto: UploadFile = File(...), client_id: Optional[str] = Form(None)):
    """BASTK: PDF atau gambar, max 6 file. `client_id` (dari antrean HP driver) membuat kiriman
    ulang aman: lembar yang sama tidak tercatat dua kali kalau respons sebelumnya hilang."""
    trip = await db.trips.find_one({"trip_id": trip_id})
    if not trip:
        raise HTTPException(404, "Trip not found")
    bastk = (trip.get("handover") or {}).get("bastk") or []
    cid = (client_id or "").strip()[:64]
    if cid and any(b.get("client_id") == cid for b in bastk):
        return trip_doc_to_public(trip)
    if len(bastk) >= 6:
        raise HTTPException(400, "Maks 6 lembar BASTK")
    url = _save_upload(trip_id, "handover/bastk", foto, ALLOWED_IMG | ALLOWED_DOC)
    entry = {"id": str(uuid.uuid4()), "url": url, "ts": datetime.now(timezone.utc).isoformat()}
    if cid:
        entry["client_id"] = cid
    await db.trips.update_one(
        {"trip_id": trip_id},
        {"$push": {"handover.bastk": entry}, "$set": {"updated_at": datetime.now(timezone.utc).isoformat()}}
    )
    await _maybe_notify_handover_complete(trip_id)
    doc = await db.trips.find_one({"trip_id": trip_id})
    return trip_doc_to_public(doc)


@api_router.post("/trips/{trip_id}/photos/handover-resi")
async def upload_resi(trip_id: str, foto: UploadFile = File(...), no_resi: Optional[str] = Form(None)):
    trip = await db.trips.find_one({"trip_id": trip_id})
    if not trip:
        raise HTTPException(404, "Trip not found")
    url = _save_upload(trip_id, "handover/resi", foto, ALLOWED_IMG | ALLOWED_DOC)
    entry = {"url": url, "ts": datetime.now(timezone.utc).isoformat()}
    if no_resi and no_resi.strip():
        entry["no_resi"] = no_resi.strip()[:60]
    await db.trips.update_one(
        {"trip_id": trip_id},
        {"$set": {"handover.resi": entry, "updated_at": datetime.now(timezone.utc).isoformat()}}
    )
    await _maybe_notify_handover_complete(trip_id)
    doc = await db.trips.find_one({"trip_id": trip_id})
    return trip_doc_to_public(doc)


@api_router.delete("/trips/{trip_id}/handover/bastk/{item_id}")
async def delete_bastk(trip_id: str, item_id: str):
    """Hapus 1 lembar BASTK (admin bisa hapus hasil scan)."""
    res = await db.trips.update_one(
        {"trip_id": trip_id},
        {"$pull": {"handover.bastk": {"id": item_id}}, "$set": {"updated_at": datetime.now(timezone.utc).isoformat()}}
    )
    if res.matched_count == 0:
        raise HTTPException(404, "Trip not found")
    doc = await db.trips.find_one({"trip_id": trip_id})
    return trip_doc_to_public(doc)


@api_router.delete("/trips/{trip_id}/handover/resi")
async def delete_resi_doc(trip_id: str):
    """Hapus foto Resi handover."""
    res = await db.trips.update_one(
        {"trip_id": trip_id},
        {"$set": {"handover.resi": None, "updated_at": datetime.now(timezone.utc).isoformat()}}
    )
    if res.matched_count == 0:
        raise HTTPException(404, "Trip not found")
    doc = await db.trips.find_one({"trip_id": trip_id})
    return trip_doc_to_public(doc)


@api_router.post("/trips/{trip_id}/cair")
async def request_cair(trip_id: str, payload: CairBody):
    if payload.tahap not in (1, 2, 3):
        raise HTTPException(400, "Tahap harus 1, 2, atau 3")
    trip = await db.trips.find_one({"trip_id": trip_id})
    if not trip:
        raise HTTPException(404, "Trip not found")
    # Aturan minimal — gate sederhana
    if payload.tahap == 1:
        if len(trip.get("initial_photos") or {}) < 5:
            raise HTTPException(400, "Lengkapi 5 foto awal dulu")
    elif payload.tahap == 3:
        h = trip.get("handover") or {}
        if not h.get("bastk") or not h.get("resi"):
            raise HTTPException(400, "Upload BASTK & Resi dulu")
    await db.trips.update_one({"trip_id": trip_id}, {"$set": {f"cair.{payload.tahap}": True, "updated_at": datetime.now(timezone.utc).isoformat()}})
    # Notify Odoo (once per tahap)
    sync_key = f"cair_{payload.tahap}"
    if not (trip.get("odoo_synced") or {}).get(sync_key):
        await db.trips.update_one({"trip_id": trip_id}, {"$set": {f"odoo_synced.{sync_key}": True}})
        amount_field = {1: "t1", 2: "t2", 3: "t3"}[payload.tahap]
        bonus = trip.get("bonus_kerajinan", 0) if payload.tahap == 3 else 0
        await notify_odoo("trip.cair", {
            "trip_id": trip_id,
            "nopol": trip.get("nopol"),
            "nama_driver": trip.get("nama_driver"),
            "tahap": payload.tahap,
            "amount": trip.get(amount_field, 0),
            "bonus": bonus,
            "total": trip.get(amount_field, 0) + bonus,
        })
        asyncio.create_task(_odoo_log_expense(trip_id, trip, payload.tahap))
    doc = await db.trips.find_one({"trip_id": trip_id})
    return trip_doc_to_public(doc)


# ---------- Xendit stub (legalitas dalam proses) ----------
@api_router.post("/trips/{trip_id}/xendit/disburse")
async def xendit_disburse(trip_id: str, payload: CairBody):
    """MOCKED — Xendit belum aktif. Endpoint ini cuma persist mock disbursement record.
    Saat legalitas Xendit selesai, ganti body fungsi ini dengan call ke Xendit SDK/REST API."""
    if payload.tahap not in (1, 2, 3):
        raise HTTPException(400, "Tahap harus 1, 2, atau 3")
    trip = await db.trips.find_one({"trip_id": trip_id})
    if not trip:
        raise HTTPException(404, "Trip not found")
    mock_id = f"xendit_mock_{uuid.uuid4().hex[:12]}"
    update = {
        f"xendit.t{payload.tahap}.id": mock_id,
        f"xendit.t{payload.tahap}.status": "MOCKED_PENDING",
        f"xendit.t{payload.tahap}.ts": datetime.now(timezone.utc).isoformat(),
        "updated_at": datetime.now(timezone.utc).isoformat(),
    }
    await db.trips.update_one({"trip_id": trip_id}, {"$set": update})
    doc = await db.trips.find_one({"trip_id": trip_id})
    return {
        "mocked": True,
        "disbursement_id": mock_id,
        "tahap": payload.tahap,
        "note": "Xendit belum aktif (legalitas dalam proses). Status: MOCKED_PENDING.",
        "trip": trip_doc_to_public(doc),
    }


# ---------- BASTK (Berita Acara Serah Terima Kendaraan) — v2.6a ADDITIVE ----------
# Karoseri (body type) x chassis truk — "satu opsi per kombinasi", sinkron
# dengan TRUCK_KAROSERI_COMBOS di frontend/src/VehicleSketches.jsx.
_KAROSERI_VARIANTS = ["Bak", "Box", "Dumptruck", "Tangki", "Damkar"]
_CHASSIS_TRUCK = [
    "Canter FE 71 D4 STD", "Canter FE 71 D4 LONG", "Canter D6 STD",
    "Hino Ranger F6 STD", "Hino Ranger F6 LONG",
    "Hino 500 F6 STD", "Hino 500 F6 LONG",
    "Fuso Fighter FM 65 F6 STD", "Fuso Fighter FM 65 F6 LONG",
    "Isuzu Giga FTR F6 STD", "Isuzu Giga FTR F6 LONG",
    "Hino FM 260 JW T10 STD", "Hino FM 260 JW T10 LONG",
    "Fuso Fighter FN 62 T10 STD", "Fuso Fighter FN 62 T10 LONG",
    "Isuzu Giga FVM T10 STD", "Isuzu Giga FVM T10 LONG",
]
_TRUCK_KAROSERI_COMBOS = {
    f"{chassis} - {karoseri}"
    for chassis in _CHASSIS_TRUCK
    for karoseri in _KAROSERI_VARIANTS
}

VALID_VEHICLE_TYPES = _TRUCK_KAROSERI_COMBOS | {
    # Tipe utama
    "Sedan", "MPV / SUV", "MPV / SUV Lainnya", "Pickup / Double Cabin",
    "Concrete Pump", "Motor", "Excavator", "Wheel Loader", "Grader", "Dozer", "Vibro Roller",
    "Forklift", "Dump Crawler",
    # Toyota
    "Toyota Avanza", "Toyota Veloz", "Toyota Rush", "Toyota Fortuner",
    "Toyota Kijang Innova", "Toyota Innova Zenix", "Toyota Raize",
    "Toyota Yaris Cross", "Toyota Alphard", "Toyota Vellfire", "Toyota Hilux",
    "Toyota Agya",
    # Daihatsu
    "Daihatsu Xenia", "Daihatsu Terios", "Daihatsu Rocky", "Daihatsu Sigra",
    "Daihatsu Ayla", "Daihatsu Gran Max",
    # Honda
    "Honda BR-V", "Honda HR-V", "Honda CR-V", "Honda Mobilio", "Honda Brio",
    "Honda WR-V", "Honda Pilot", "Honda Civic", "Honda City",
    # Mitsubishi
    "Mitsubishi Xpander", "Mitsubishi Xpander Cross", "Mitsubishi Pajero Sport",
    "Mitsubishi Outlander", "Mitsubishi Eclipse Cross", "Mitsubishi L300",
    "Mitsubishi Triton",
    # Wuling
    "Wuling Almaz", "Wuling Alvez", "Wuling Confero", "Wuling Air EV", "Wuling BinguoEV",
    # BYD
    "BYD Atto 3", "BYD Seal", "BYD Dolphin", "BYD Sealion 6", "BYD M6",
    # Suzuki
    "Suzuki Ertiga", "Suzuki XL7", "Suzuki Grand Vitara", "Suzuki Baleno",
    "Suzuki Ignis", "Suzuki Carry",
    # Tipe lama (backward-compat)
    "Mobil Kecil Biasa", "Mobil Kecil Medium",
    "Truck Ringan D4 Std", "Truck Ringan D4 Long",
    "Truck Sedang D6 Std", "Truck Sedang D6 Long",
    "Truck Besar F6 Std", "Truck Besar F6 Long",
    "Tronton T10 Std", "Tronton T10 Long",
    "Alat Berat 2 - 3,9 Ton", "Alat Berat 4 - 6,9 Ton", "Alat Berat 7 - 9,9 Ton",
    "Alat Berat 10 - 15,9 Ton", "Alat Berat 16 - 23,9 Ton", "Alat Berat 24 - 27,9 Ton",
    "Alat Berat 28 - 34,9 Ton", "Alat Berat 35 - 36,9 Ton", "Alat Berat 37 - 43,9 Ton",
    "Alat Berat 44 - 46,9 Ton", "Alat Berat 47 - 54,9 Ton",
    "MPV", "SUV", "Pickup", "Double Cabin", "CDD", "Tangki", "Tronton",
    "Box Besar", "Canter", "Canter Pemadam", "Motor 2 Roda", "Motor 3 Roda",
    "Truck Box", "Truck Bak", "Dump Truck", "Truck Tangki", "Fire Truck",
}
VALID_DAMAGE_CODES = {"RSK", "B", "P", "PC", "CL", "L"}


# Custom vehicle types -- admin bisa nambah tipe kendaraan baru manual dari
# Kalkulator HPP (dan tempat lain yang pakai list ini), tersimpan permanen di
# db.custom_vehicle_types, lalu otomatis muncul juga di dropdown form Pesanan.
# VALID_VEHICLE_TYPES di atas tetap dipertahankan sebagai daftar bawaan yang
# udah dikenal (biar nggak breaking); _all_valid_vehicle_types() adalah union
# dari itu + custom types yang disimpan admin.
async def _all_valid_vehicle_types() -> set:
    custom = set()
    async for t in db.custom_vehicle_types.find({}, {"_id": 0, "nama": 1}):
        if t.get("nama"):
            custom.add(t["nama"])
    return VALID_VEHICLE_TYPES | custom


class VehicleTypeBody(BaseModel):
    nama: str


@api_router.get("/vehicle-types")
async def list_custom_vehicle_types():
    """List tipe kendaraan custom yang udah ditambahkan admin (di luar daftar
    bawaan VALID_VEHICLE_TYPES), buat digabung ke dropdown di frontend."""
    items = []
    async for t in db.custom_vehicle_types.find({}, {"_id": 0}).sort("nama", 1):
        items.append(t["nama"])
    return {"items": items}


@api_router.post("/vehicle-types", dependencies=[Depends(require_admin_pin)])
async def add_custom_vehicle_type(body: VehicleTypeBody):
    """Tambah tipe kendaraan baru manual. Ditolak kalau nama sama (case-
    insensitive) udah ada -- baik di daftar bawaan maupun custom yang lain."""
    nama = body.nama.strip()
    if not nama:
        raise HTTPException(400, "Nama tipe kendaraan tidak boleh kosong")
    all_types = await _all_valid_vehicle_types()
    if nama.lower() in {t.lower() for t in all_types}:
        raise HTTPException(409, f"Tipe kendaraan '{nama}' sudah ada")
    doc = {"id": uuid.uuid4().hex[:8], "nama": nama, "created_at": datetime.utcnow().isoformat()}
    await db.custom_vehicle_types.insert_one(doc)
    return {"nama": nama}


class VehicleTypeRenameBody(BaseModel):
    dari: str
    ke: str


class VehicleTypeDeleteBody(BaseModel):
    nama: str


@api_router.post("/vehicle-types/rename", dependencies=[Depends(require_admin_pin)])
async def rename_custom_vehicle_type(body: VehicleTypeRenameBody):
    """Ubah nama tipe kendaraan CUSTOM (bukan bawaan). Order lama tidak ikut berubah (tersimpan sebagai teks)."""
    dari, ke = body.dari.strip(), body.ke.strip()
    if not ke:
        raise HTTPException(400, "Nama tipe kendaraan tidak boleh kosong")
    cur = await db.custom_vehicle_types.find_one({"nama": dari}, {"_id": 0, "id": 1})
    if not cur:
        raise HTTPException(404, "Tipe custom tidak ditemukan (tipe bawaan tidak bisa diubah)")
    if ke.lower() != dari.lower():
        if ke.lower() in {t.lower() for t in await _all_valid_vehicle_types()}:
            raise HTTPException(409, f"Tipe kendaraan '{ke}' sudah ada")
    await db.custom_vehicle_types.update_one({"nama": dari}, {"$set": {"nama": ke}})
    return {"nama": ke}


@api_router.post("/vehicle-types/hapus", dependencies=[Depends(require_admin_pin)])
async def delete_custom_vehicle_type(body: VehicleTypeDeleteBody):
    """Hapus tipe kendaraan CUSTOM dari daftar pilihan (tipe bawaan tidak bisa dihapus)."""
    res = await db.custom_vehicle_types.delete_one({"nama": body.nama.strip()})
    if not res.deleted_count:
        raise HTTPException(404, "Tipe custom tidak ditemukan (tipe bawaan tidak bisa dihapus)")
    return {"ok": True}


# ── Histori Dokumen ─────────────────────────────────────────────────────────
# Arsip tiap dokumen yang dicetak admin (Invoice, Jadwal per-PO, Jadwal
# Gabungan). Menyimpan snapshot lengkap (meta + units/lines) supaya bisa
# dicetak ulang persis, plus tombol hapus. Fire-and-forget dari frontend.
DOC_JENIS = {"jadwal_gabungan", "jadwal", "invoice", "supplier", "penawaran", "permohonan_bayar", "scan"}
DOC_JENIS_LABEL = {
    "jadwal_gabungan": "Jadwal Gabungan",
    "jadwal": "Jadwal Pengiriman",
    "invoice": "Invoice / Faktur",
    "supplier": "Rekap Supplier",
    "penawaran": "Penawaran Harga",
    "permohonan_bayar": "Surat Permohonan Pembayaran",
    "scan": "Scan / BASTK",
}


class DocHistoryBody(BaseModel):
    jenis: str
    no_dokumen: Optional[str] = ""
    judul: Optional[str] = ""
    customer: Optional[str] = ""
    meta: Optional[dict] = None
    units: Optional[list] = None
    lines: Optional[list] = None
    order_ids: Optional[list] = None


@api_router.get("/admin/doc-history", dependencies=[Depends(require_admin_pin)])
async def list_doc_history(jenis: Optional[str] = None, limit: int = 300):
    """List arsip dokumen, terbaru dulu. Bisa difilter per jenis."""
    from fastapi.encoders import jsonable_encoder
    filt = {}
    if jenis and jenis in DOC_JENIS:
        filt["jenis"] = jenis
    # Inclusion projection: HANYA field ringan & pasti aman (tanpa gambar stempel
    # base64 & tanpa units yang bisa besar) supaya response nggak berat dan nggak
    # gagal serialisasi. Stempel/units lengkap diambil via endpoint detail pas cetak.
    proj = {
        "_id": 0, "id": 1, "jenis": 1, "jenis_label": 1, "no_dokumen": 1,
        "judul": 1, "customer": 1, "order_ids": 1, "created_at": 1, "lines": 1,
        "meta.tanggalInvoice": 1, "meta.jatuhTempo": 1, "meta.metode": 1, "meta.no_po_pelanggan": 1,
        "meta.withTax": 1, "meta.withPph23": 1, "meta.taxInclusive": 1, "meta.insRate": 1,
        "meta.asal_kota": 1, "meta.tujuan_kota": 1, "meta.order_id": 1,
        "meta.pesan": 1, "meta.no_invoice": 1, "meta.customer_nama": 1,
        "meta.ttdNama": 1, "meta.ttdJabatan": 1, "meta.entity_id": 1,
        "meta.jumlah_rute": 1, "meta.mode": 1, "meta.template": 1, "meta.grand_total": 1,   # penawaran
        "meta.nominal": 1, "meta.invoice_no": 1,   # surat permohonan pembayaran (ringan)
        "meta.nopol": 1, "meta.no_rangka": 1, "meta.file_url": 1, "meta.file_name": 1, "meta.file_tipe": 1, "meta.tanggal_upload": 1,   # scan / BASTK (ringan)
        "payments": 1,   # pembayaran customer per faktur (ringan: id/tanggal/metode/nominal)
    }
    items = []
    # allow_disk_use=True: record lama bawa stempel base64 gede, sort by created_at
    # bisa lewat batas memori 32MB Mongo (error code 292) -> izinkan sort pakai disk.
    cur = db.doc_history.find(filt, proj).sort("created_at", -1).allow_disk_use(True).limit(max(1, min(1000, limit)))
    async for d in cur:
        try:
            items.append(jsonable_encoder(d))  # skip record yg bermasalah, jgn gagalin semua
        except Exception:
            continue
    return {"items": items}


_STEMPEL_RE = re.compile(r"^data:image/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$")
_STEMPEL_MAX = 4_200_000   # ± 3 MB gambar setelah base64


def _valid_stempel(v):
    if v in (None, ""):
        return None
    if not isinstance(v, str) or len(v) > _STEMPEL_MAX or not _STEMPEL_RE.match(v):
        raise HTTPException(400, "Gambar harus PNG/JPG/WEBP, maksimal 3 MB")
    return v


class StempelBody(BaseModel):
    stempel: Optional[str] = None
    tanpa_meterai: bool = False      # khusus gambar bawaan: True = gambar TTD+stempel tanpa meterai (nominal sampai Rp5 juta)


@api_router.get("/admin/doc-stempel", dependencies=[Depends(require_admin_pin)])
async def get_doc_stempel_default():
    """Gambar TTD+stempel+materai bawaan untuk faktur baru, dan versinya yang tanpa meterai (keuangan)."""
    d = await db.app_settings.find_one({"key": "doc_stempel_default"}, {"_id": 0, "value": 1})
    t = await db.app_settings.find_one({"key": "doc_stempel_tanpa_meterai"}, {"_id": 0, "value": 1})
    return {"stempel": (d or {}).get("value"), "tanpa_meterai": (t or {}).get("value")}


@api_router.put("/admin/doc-stempel", dependencies=[Depends(require_admin_pin)])
async def set_doc_stempel_default(body: StempelBody):
    v = _valid_stempel(body.stempel)
    kunci = "doc_stempel_tanpa_meterai" if body.tanpa_meterai else "doc_stempel_default"
    await db.app_settings.update_one({"key": kunci}, {"$set": {"key": kunci, "value": v}}, upsert=True)
    return {"ok": True, "ada": bool(v)}


@api_router.get("/admin/belum-ditagih.xlsx", dependencies=[Depends(require_admin_pin)])
async def belum_ditagih_xlsx(customer: str):
    """Excel: unit PO pelanggan yang belum tercantum di invoice Histori Dokumen."""
    from fastapi.responses import Response
    if not belum_tagih.norm_nama(customer):
        raise HTTPException(400, "Nama pelanggan wajib diisi")
    orders = [o async for o in db.orders.find({}, {"_id": 0}).limit(20000) if belum_tagih.cocok_nama(o.get("customer_nama"), customer)]
    invoices = [d async for d in db.doc_history.find({"jenis": "invoice"}, {"_id": 0, "customer": 1, "order_ids": 1, "lines": 1, "jenis": 1, "meta.customer_nama": 1}).allow_disk_use(True)]
    baris, ring = belum_tagih.hitung(orders, invoices, customer)
    tgl = (datetime.now(timezone.utc) + timedelta(hours=7)).strftime("%d-%m-%Y")
    xl = belum_tagih.ke_xlsx(baris, f"PO {customer.upper()} belum ditagih (per {tgl}) - {len(baris)} unit", ring)
    fn = "belum-ditagih-" + re.sub(r"[^a-z0-9]+", "-", customer.lower()).strip("-") + ".xlsx"
    return Response(xl, media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    headers={"Content-Disposition": f'attachment; filename="{fn}"', "X-Ringkas": f"{ring['unit_belum_ditagih']}/{ring['unit_sudah_ditagih']}/{ring['invoice']}",
                             "Access-Control-Expose-Headers": "X-Ringkas"})


@api_router.patch("/admin/doc-history/{doc_id}/stempel", dependencies=[Depends(require_admin_pin)])
async def set_doc_history_stempel(doc_id: str, body: StempelBody):
    """Pasang / ganti / hapus gambar TTD+stempel+materai pada 1 faktur yang sudah tersimpan.
    Hanya mengubah meta.stempel; nomor, baris, dan nominal tidak disentuh."""
    v = _valid_stempel(body.stempel)
    d = await db.doc_history.find_one({"id": doc_id}, {"_id": 0, "jenis": 1})
    if not d:
        raise HTTPException(404, "Dokumen tidak ditemukan")
    if d.get("jenis") != "invoice":
        raise HTTPException(400, "Hanya untuk faktur")
    if v:
        await db.doc_history.update_one({"id": doc_id}, {"$set": {"meta.stempel": v}})
    else:
        await db.doc_history.update_one({"id": doc_id}, {"$unset": {"meta.stempel": ""}})
    return {"ok": True, "ada": bool(v)}


class NomorBody(BaseModel):
    no_dokumen: str


@api_router.patch("/admin/doc-history/{doc_id}/nomor", dependencies=[Depends(require_admin_pin)])
async def set_doc_history_nomor(doc_id: str, body: NomorBody):
    """Koreksi nomor faktur (mis. salah ketik nomor manual). Hanya faktur; baris & nominal tidak
    disentuh; nomor lama disimpan di no_dokumen_sebelumnya; nomor tidak boleh kembar dengan faktur lain.
    Penghitung nomor otomatis (doc_counters) tidak ikut berubah."""
    nomor = " ".join((body.no_dokumen or "").split())[:80]
    if not nomor:
        raise HTTPException(400, "Nomor faktur tidak boleh kosong")
    d = await db.doc_history.find_one({"id": doc_id}, {"_id": 0, "jenis": 1, "no_dokumen": 1})
    if not d:
        raise HTTPException(404, "Dokumen tidak ditemukan")
    if d.get("jenis") != "invoice":
        raise HTTPException(400, "Hanya untuk faktur")
    if nomor == (d.get("no_dokumen") or ""):
        return {"ok": True, "no_dokumen": nomor, "berubah": False}
    kembar = await db.doc_history.find_one({"jenis": "invoice", "no_dokumen": nomor, "id": {"$ne": doc_id}}, {"_id": 0, "id": 1})
    if kembar:
        raise HTTPException(409, f"Nomor {nomor} sudah dipakai faktur lain")
    await db.doc_history.update_one(
        {"id": doc_id},
        {"$set": {"no_dokumen": nomor, "meta.no_invoice": nomor, "no_dokumen_sebelumnya": d.get("no_dokumen") or ""}},
    )
    return {"ok": True, "no_dokumen": nomor, "berubah": True}


class SimpanKalkBody(BaseModel):
    nama_pt: str
    moda: str = ""


@api_router.post("/admin/doc-history/{doc_id}/simpan-ke-kalkulator", dependencies=[Depends(require_admin_pin)])
async def simpan_penawaran_ke_kalkulator(doc_id: str, body: SimpanKalkBody):
    """Beri nama pelanggan (dan moda) pada penawaran yang sudah dicetak, lalu simpan rutenya sebagai riwayat harga
    pelanggan itu di Kalkulator HPP. Pelanggan baru dibuat bila belum ada (nama tidak peka huruf besar/kecil).
    Rute tanpa harga atau kembar dengan riwayat yang sudah ada dilewati. Cetak ulang penawaran memakai nama baru."""
    nama = " ".join((body.nama_pt or "").split())[:120]
    if not nama:
        raise HTTPException(400, "Nama pelanggan wajib diisi")
    d = await db.doc_history.find_one({"id": doc_id}, {"_id": 0})
    if not d:
        raise HTTPException(404, "Dokumen tidak ditemukan")
    if d.get("jenis") != "penawaran":
        raise HTTPException(400, "Hanya untuk penawaran")
    import re as _re
    sudah_ada = bool(await db.pelanggan_profiles.find_one({"nama_pt": _re.compile(r"^\s*" + _re.escape(nama) + r"\s*$", _re.IGNORECASE)}, {"_id": 1}))
    prof = await create_pelanggan(PelangganCreateBody(nama_pt=nama))      # buat baru, atau ambil yang sudah ada
    nama_pt = prof.get("nama_pt") or nama
    entri, dilewati = penawaran_simpan.bangun_entri(d.get("units") or [], body.moda, prof.get("harga_history") or [])
    now = datetime.utcnow().isoformat()
    docs = [{"id": _gen_pelanggan_id(), "rute": e["rute"], "hpp": 0, "harga_deal": e["harga_deal"], "margin_aktual": 0,
             "tipe_kendaraan": e["tipe_kendaraan"], "catatan": e["catatan"], "asuransi": e["asuransi"], "moda": e["moda"], "tanggal": now}
            for e in entri]
    if docs:
        await db.pelanggan_profiles.update_one({"id": prof["id"]}, {"$push": {"harga_history": {"$each": docs, "$slice": -penawaran_simpan.BATAS_RIWAYAT}}})
    # arsip penawaran: nama pelanggan + moda terisi (untuk cetak ulang)
    moda_baru = penawaran_simpan._moda_ada(body.moda)
    units = []
    for u in d.get("units") or []:
        u = dict(u) if isinstance(u, dict) else u
        if isinstance(u, dict) and moda_baru and not penawaran_simpan._moda_ada(u.get("moda")):
            u["moda"] = moda_baru
        units.append(u)
    judul = d.get("judul") or ""
    judul = nama_pt + (" · " + judul.split(" · ", 1)[1] if " · " in judul else "")
    await db.doc_history.update_one({"id": doc_id}, {"$set": {"customer": nama_pt, "meta.nama_pt": nama_pt, "judul": judul[:200], "units": units}})
    return {"ok": True, "pelanggan_id": prof["id"], "nama_pt": nama_pt, "baru": not sudah_ada,
            "ditambah": len(docs), "dilewati": dilewati}


@api_router.get("/admin/doc-history/{doc_id}", dependencies=[Depends(require_admin_pin)])
async def get_doc_history(doc_id: str):
    """Ambil 1 record arsip LENGKAP (termasuk stempel) — buat cetak ulang."""
    d = await db.doc_history.find_one({"id": doc_id}, {"_id": 0})
    if not d:
        raise HTTPException(404, "Dokumen tidak ditemukan")
    return d


@api_router.get("/admin/doc-history-pricelist", dependencies=[Depends(require_admin_pin)])
async def doc_history_pricelist(limit: int = 5000):
    """Daftar Harga JUAL: harga per unit yang sudah ditagih ke pelanggan (dari invoice Histori Dokumen). Hanya baca."""
    invoices = [d async for d in db.doc_history.find(
        {"jenis": "invoice"},
        {"_id": 0, "id": 1, "no_dokumen": 1, "customer": 1, "lines": 1, "created_at": 1,
         "meta.tanggalInvoice": 1, "meta.tipe": 1, "meta.asal_kota": 1, "meta.tujuan_kota": 1,
         "meta.customer_nama": 1, "meta.no_invoice": 1}).allow_disk_use(True)]
    return {"items": pricelist_jual.rows_from_invoices(invoices, max(1, min(20000, limit)))}


class ScanHistoriBody(BaseModel):
    order_id: str
    url: str


@api_router.post("/admin/doc-history/scan-impor", dependencies=[Depends(require_admin_pin)])
async def impor_histori_scan(dry_run: bool = True):
    """Impor sekali jalan: berkas lama berlabel "Scan" di order.attachments yang belum ada di Histori Dokumen.
    Default dry_run=True: hanya menghitung (tidak menulis apa pun). Tanggal histori = tanggal upload berkas aslinya."""
    import histori_scan
    orders = [o async for o in db.orders.find({"attachments.label": {"$regex": "^scan$", "$options": "i"}}, {"_id": 0}).limit(20000)]
    sudah = set()
    async for d in db.doc_history.find({"jenis": "scan"}, {"_id": 0, "meta.order_id": 1, "meta.file_url": 1}):
        m = d.get("meta") or {}
        sudah.add((m.get("order_id"), m.get("file_url")))
    kand = histori_scan.kandidat_impor(orders, sudah)
    if not dry_run:
        now = datetime.now(timezone.utc).isoformat()
        for o, a in kand:
            doc = histori_scan.bangun_record(o, a, a.get("ts") or now)
            await db.doc_history.insert_one(doc)
    return {"dry_run": dry_run, "kandidat": len(kand), "diimpor": 0 if dry_run else len(kand),
            "contoh": [{"order_id": o.get("order_id"), "pelanggan": o.get("customer_nama") or "", "file": (a.get("filename") or "")[:80]} for o, a in kand[:5]]}


@api_router.post("/admin/doc-history/scan", dependencies=[Depends(require_admin_pin)])
async def catat_histori_scan(body: ScanHistoriBody):
    """Catat berkas hasil Scan Dokumen (yang sudah terlampir di order.attachments) ke Histori Dokumen.
    Nama pelanggan, entitas, nopol, no. rangka diambil dari PESANAN di server, bukan dari input. Idempotent per berkas."""
    import histori_scan
    order = await db.orders.find_one({"order_id": body.order_id}, {"_id": 0})
    if not order:
        raise HTTPException(404, "Order tidak ditemukan")
    lamp = histori_scan.lampiran_order(order, body.url)
    if not lamp:
        raise HTTPException(400, "Berkas itu tidak terlampir di order ini")
    ada = await db.doc_history.find_one({"jenis": "scan", "meta.order_id": body.order_id, "meta.file_url": body.url}, {"_id": 0, "id": 1})
    if ada:
        return {"ok": True, "id": ada["id"], "sudah_ada": True}
    doc = histori_scan.bangun_record(order, lamp, datetime.now(timezone.utc).isoformat())
    await db.doc_history.insert_one(doc)
    return {"ok": True, "id": doc["id"], "sudah_ada": False}


@api_router.post("/admin/doc-history", dependencies=[Depends(require_admin_pin)])
async def add_doc_history(
    body: DocHistoryBody,
    x_invoice_token: Optional[str] = Header(default=None, alias="X-Invoice-Token"),
):
    """Simpan 1 record arsip dokumen (dipanggil otomatis tiap cetak). Arsip INVOICE butuh token password cetak invoice (bila password diset)."""
    if body.jenis not in DOC_JENIS:
        raise HTTPException(400, "Jenis dokumen tidak dikenal")
    if body.jenis == "invoice" and not await invoice_pw.token_valid(db, x_invoice_token):
        raise HTTPException(403, "PASSWORD_CETAK_INVOICE: masukkan password cetak invoice")
    now = datetime.now(timezone.utc).isoformat()
    doc = {
        "id": "DOC-" + uuid.uuid4().hex[:10],
        "jenis": body.jenis,
        "jenis_label": DOC_JENIS_LABEL.get(body.jenis, body.jenis),
        "no_dokumen": (body.no_dokumen or "").strip()[:80],
        "judul": (body.judul or "").strip()[:200],
        "customer": (body.customer or "").strip()[:200],
        "meta": body.meta or {},
        "units": body.units or [],
        "lines": body.lines or [],
        "order_ids": body.order_ids or [],
        "created_at": now,
    }
    await db.doc_history.insert_one(doc)
    doc.pop("_id", None)
    return doc


class DocPaymentBody(BaseModel):
    amount: int
    tanggal: Optional[str] = ""
    metode: Optional[str] = ""
    catatan: Optional[str] = ""
    account_id: Optional[str] = ""      # rekening penerima (Kas & Bank); kosong = tidak dicatat di Kas & Bank


@api_router.post("/admin/doc-history/{doc_id}/payments", dependencies=[Depends(require_admin_pin)])
async def add_invoice_payment(doc_id: str, body: DocPaymentBody):
    """Catat 1 pembayaran customer untuk 1 FAKTUR (termasuk faktur gabungan
    beberapa PO). ADDITIVE: total & baris faktur asli tidak diubah — sisa tagihan
    dihitung dari total faktur − pembayaran. Hanya untuk jenis=invoice."""
    try:
        pay = invoice_payments.make_payment(
            body.amount, body.tanggal or "", body.metode or "", body.catatan or "", today_wib())
    except ValueError as e:
        raise HTTPException(400, str(e))
    acc_id = (body.account_id or "").strip()
    if acc_id and not await db[cashbank.ACCOUNTS].find_one({"id": acc_id}):
        raise HTTPException(400, "Rekening penerima tidak ditemukan")
    res = await db.doc_history.update_one(
        {"id": doc_id, "jenis": "invoice"}, {"$push": {"payments": pay}})
    if res.matched_count == 0:
        raise HTTPException(404, "Faktur tidak ditemukan")
    cash_warn = None
    if acc_id:
        try:
            ddoc = await db.doc_history.find_one({"id": doc_id}, {"_id": 0, "id": 1, "no_dokumen": 1, "customer": 1}) or {"id": doc_id}
            await cashbank.post_customer_payment(db, acc_id, ddoc, pay, today_wib())
        except Exception as e:   # pembayaran faktur tetap tersimpan; Kas & Bank bisa dicatat manual
            cash_warn = f"Pembayaran tercatat, tetapi gagal masuk Kas & Bank: {e}"
    d = await db.doc_history.find_one({"id": doc_id}, {"_id": 0, "payments": 1})
    pays = (d or {}).get("payments") or []
    return {"ok": True, "payment": pay, "payments": pays, "kas_warning": cash_warn,
            "total_diterima": invoice_payments.total_paid(pays)}


@api_router.delete("/admin/doc-history/{doc_id}/payments/{payment_id}", dependencies=[Depends(require_admin_pin)])
async def delete_invoice_payment(doc_id: str, payment_id: str):
    """Koreksi salah input: hapus 1 catatan pembayaran dari faktur (faktur tetap utuh)."""
    res = await db.doc_history.update_one(
        {"id": doc_id, "jenis": "invoice"}, {"$pull": {"payments": {"id": payment_id}}})
    if res.matched_count == 0:
        raise HTTPException(404, "Faktur tidak ditemukan")
    if res.modified_count == 0:
        raise HTTPException(404, "Pembayaran tidak ditemukan")
    try:
        await cashbank.void_customer_payment(db, doc_id, payment_id)   # mutasi Kas & Bank ikut dibatalkan (bila ada)
    except Exception:
        pass
    d = await db.doc_history.find_one({"id": doc_id}, {"_id": 0, "payments": 1})
    pays = (d or {}).get("payments") or []
    return {"ok": True, "payments": pays, "total_diterima": invoice_payments.total_paid(pays)}


@api_router.post("/admin/doc-history/{doc_id}/payments/{payment_id}/bukti", dependencies=[Depends(require_admin_pin)])
async def upload_invoice_payment_bukti(doc_id: str, payment_id: str, bukti: UploadFile = File(...)):
    """Upload (atau ganti) BUKTI TRANSFER untuk 1 pembayaran faktur. Foto/PDF; HEIC
    otomatis dikonversi. Pembayarannya sendiri tidak berubah — hanya menambah bukti_url."""
    d = await db.doc_history.find_one({"id": doc_id, "jenis": "invoice"}, {"_id": 0, "payments": 1})
    if not d:
        raise HTTPException(404, "Faktur tidak ditemukan")
    if not invoice_payments.find_payment(d.get("payments"), payment_id):
        raise HTTPException(404, "Pembayaran tidak ditemukan")
    if bukti is None or not bukti.filename:
        raise HTTPException(400, "File bukti belum dipilih")
    url, warn = _save_upload_soft(doc_id, "invoice-payment", bukti, ALLOWED_IMG | ALLOWED_DOC)
    if not url:
        raise HTTPException(400, warn or "Bukti gagal diupload")
    await db.doc_history.update_one(
        {"id": doc_id, "jenis": "invoice", "payments.id": payment_id},
        {"$set": {"payments.$.bukti_url": url}})
    d2 = await db.doc_history.find_one({"id": doc_id}, {"_id": 0, "payments": 1})
    return {"ok": True, "bukti_url": url, "payments": (d2 or {}).get("payments") or []}


@api_router.post("/admin/doc-history/{doc_id}/payments/{payment_id}/kwitansi-no", dependencies=[Depends(require_admin_pin)])
async def ensure_kwitansi_no(doc_id: str, payment_id: str):
    """Nomor kwitansi untuk 1 pembayaran. Diberikan SEKALI (urut otomatis, KWT0001_…)
    lalu tetap — cetak ulang kwitansi selalu memakai nomor yang sama. Idempotent."""
    d = await db.doc_history.find_one({"id": doc_id, "jenis": "invoice"}, {"_id": 0, "payments": 1})
    if not d:
        raise HTTPException(404, "Faktur tidak ditemukan")
    pay = invoice_payments.find_payment(d.get("payments"), payment_id)
    if not pay:
        raise HTTPException(404, "Pembayaran tidak ditemukan")
    if pay.get("no_kwitansi"):
        return {"no_kwitansi": pay["no_kwitansi"], "new": False}
    await db.doc_counters.update_one({"_id": "kwitansi"}, {"$inc": {"seq": 1}}, upsert=True)
    c = await db.doc_counters.find_one({"_id": "kwitansi"})
    no = invoice_payments.kwitansi_no(int((c or {}).get("seq") or 1), today_wib())
    # Set hanya kalau belum ada nomor (anti-timpa kalau 2 klik bersamaan).
    await db.doc_history.update_one(
        {"id": doc_id, "jenis": "invoice",
         "payments": {"$elemMatch": {"id": payment_id, "no_kwitansi": {"$exists": False}}}},
        {"$set": {"payments.$.no_kwitansi": no}})
    d2 = await db.doc_history.find_one({"id": doc_id}, {"_id": 0, "payments": 1})
    pay2 = invoice_payments.find_payment((d2 or {}).get("payments"), payment_id) or {}
    return {"no_kwitansi": pay2.get("no_kwitansi") or no, "new": True}


@api_router.patch("/admin/doc-history/{doc_id}/lines", dependencies=[Depends(require_admin_pin)])
async def edit_invoice_lines(doc_id: str, body: Dict[str, Any] = Body(...)):
    """EDIT / TAMBAH UNIT pada invoice yang sudah jadi: mengganti daftar baris (unit & harga) dan
    order_ids. No. Invoice, tanggal, customer, meta, pembayaran (payments) & bukti TIDAK diubah —
    total faktur dihitung ulang dari baris; sisa = total baru − pembayaran tercatat. Tiap edit dicatat
    di `edit_log` (jejak audit). Hanya jenis 'invoice'."""
    doc = await db.doc_history.find_one({"id": doc_id, "jenis": "invoice"}, {"_id": 0, "id": 1, "lines": 1, "customer": 1, "order_ids": 1})
    if not doc:
        raise HTTPException(404, "Invoice tidak ditemukan")
    raw = (body or {}).get("lines")
    if not isinstance(raw, list) or not raw:
        raise HTTPException(400, "Invoice minimal punya 1 unit")
    lines = []
    for i, l in enumerate(raw):
        if not isinstance(l, dict):
            raise HTTPException(400, f"Baris {i + 1} tidak valid")
        try:
            harga = int(l.get("harga") or 0)
            qty = int(l.get("qty") or 1)
        except (TypeError, ValueError):
            raise HTTPException(400, f"Harga/qty baris {i + 1} tidak valid")
        if harga < 0 or qty < 1:
            raise HTTPException(400, f"Harga/qty baris {i + 1} tidak valid")
        item = dict(l); item["harga"] = harga; item["qty"] = qty
        item["nama"] = str(l.get("nama") or "Jasa Pengiriman")[:120]
        item["ket"] = str(l.get("ket") or "")[:600]
        lines.append(item)
    order_ids = [str(o) for o in ((body or {}).get("order_ids") or doc.get("order_ids") or []) if o]
    now = datetime.now(timezone.utc).isoformat()
    cust = doc.get("customer") or ""
    judul = f"{cust} · {len(lines)} unit · {len(set(order_ids))} PO"
    entry = {"at": now, "unit_sebelum": len(doc.get("lines") or []), "unit_sesudah": len(lines), "by": str((body or {}).get("by") or "Admin")[:60]}
    await db.doc_history.update_one(
        {"id": doc_id},
        {"$set": {"lines": lines, "order_ids": order_ids, "judul": judul}, "$push": {"edit_log": entry}})
    out = await db.doc_history.find_one({"id": doc_id}, {"_id": 0, "stempel": 0})
    return out


@api_router.delete("/admin/doc-history/{doc_id}", dependencies=[Depends(require_admin_pin)])
async def delete_doc_history(doc_id: str):
    """Hapus 1 dokumen dari histori: dipindah ke arsip, bisa dikembalikan lewat Unit Dobel > Arsip."""
    d = await db.doc_history.find_one({"id": doc_id})
    if not d:
        raise HTTPException(404, "Dokumen tidak ditemukan")
    await unit_dobel.pindahkan(db, d, "dihapus manual")
    return {"ok": True, "id": doc_id}


# ── Rekap Penagihan (overlay Histori Dokumen) ────────────────────────────────
# Lapisan rekap invoice yang sudah ditagih, ADDITIVE & non-destruktif: TIDAK
# pernah menyentuh doc_history / invoice asli. Menyimpan 3 jenis record:
#   - kind="manual"   : invoice/tagihan lama yang diinput manual admin
#   - kind="override" : koreksi HANYA untuk rekap atas record otomatis (source_doc_id)
#   - kind="hidden"   : record otomatis yang disembunyikan dari rekap (bukan dihapus)
# Sumber invoice otomatis tetap dibaca dari doc_history (jenis=invoice).
def _rekap_tgl(s: Optional[str]) -> str:
    s = (s or "").strip()
    return s if re.match(r"^\d{4}-\d{2}-\d{2}$", s) else ""


class RekapManualBody(BaseModel):
    tanggal: str = ""        # YYYY-MM-DD (Tanggal Ditagih)
    no_invoice: str = ""
    customer: str = ""
    nominal: int = 0
    keterangan: str = ""


class RekapOverrideBody(BaseModel):
    tanggal: Optional[str] = None
    no_invoice: Optional[str] = None
    customer: Optional[str] = None
    nominal: Optional[int] = None
    keterangan: Optional[str] = None


@api_router.get("/admin/rekap-penagihan", dependencies=[Depends(require_admin_pin)])
async def get_rekap_penagihan():
    """Ambil overlay rekap: entri manual, daftar tersembunyi, & koreksi rekap-only.
    Frontend menggabungkan ini dengan invoice dari doc_history."""
    manual, hidden, overrides = [], [], {}
    async for d in db.rekap_penagihan.find({}, {"_id": 0}):
        k = d.get("kind")
        if k == "manual":
            manual.append(d)
        elif k == "hidden":
            sid = d.get("source_doc_id")
            if sid:
                hidden.append(sid)
        elif k == "override":
            sid = d.get("source_doc_id")
            if sid:
                overrides[sid] = d.get("fields") or {}
    return {"manual": manual, "hidden": hidden, "overrides": overrides}


@api_router.post("/admin/rekap-penagihan/manual", dependencies=[Depends(require_admin_pin)])
async def add_rekap_manual(body: RekapManualBody):
    now = datetime.now(timezone.utc).isoformat()
    doc = {
        "id": "RKP-" + uuid.uuid4().hex[:10], "kind": "manual",
        "tanggal": _rekap_tgl(body.tanggal) or today_wib(),
        "no_invoice": (body.no_invoice or "").strip()[:80],
        "customer": (body.customer or "").strip()[:200],
        "nominal": int(body.nominal or 0),
        "keterangan": (body.keterangan or "").strip()[:500],
        "created_at": now, "updated_at": now,
    }
    await db.rekap_penagihan.insert_one(doc)
    doc.pop("_id", None)
    return doc


@api_router.patch("/admin/rekap-penagihan/manual/{rid}", dependencies=[Depends(require_admin_pin)])
async def edit_rekap_manual(rid: str, body: RekapManualBody):
    upd = {
        "tanggal": _rekap_tgl(body.tanggal) or today_wib(),
        "no_invoice": (body.no_invoice or "").strip()[:80],
        "customer": (body.customer or "").strip()[:200],
        "nominal": int(body.nominal or 0),
        "keterangan": (body.keterangan or "").strip()[:500],
        "updated_at": datetime.now(timezone.utc).isoformat(),
    }
    res = await db.rekap_penagihan.update_one({"id": rid, "kind": "manual"}, {"$set": upd})
    if res.matched_count == 0:
        raise HTTPException(404, "Rekap manual tidak ditemukan")
    d = await db.rekap_penagihan.find_one({"id": rid}, {"_id": 0})
    return d


@api_router.delete("/admin/rekap-penagihan/manual/{rid}", dependencies=[Depends(require_admin_pin)])
async def del_rekap_manual(rid: str):
    res = await db.rekap_penagihan.delete_one({"id": rid, "kind": "manual"})
    if res.deleted_count == 0:
        raise HTTPException(404, "Rekap manual tidak ditemukan")
    return {"ok": True, "id": rid}


@api_router.post("/admin/rekap-penagihan/hidden/{source_doc_id}", dependencies=[Depends(require_admin_pin)])
async def hide_rekap_doc(source_doc_id: str):
    """Sembunyikan invoice otomatis dari rekap SAJA (doc_history tetap utuh)."""
    now = datetime.now(timezone.utc).isoformat()
    await db.rekap_penagihan.update_one(
        {"kind": "hidden", "source_doc_id": source_doc_id},
        {"$set": {"kind": "hidden", "source_doc_id": source_doc_id, "created_at": now}},
        upsert=True,
    )
    return {"ok": True, "source_doc_id": source_doc_id, "hidden": True}


@api_router.delete("/admin/rekap-penagihan/hidden/{source_doc_id}", dependencies=[Depends(require_admin_pin)])
async def unhide_rekap_doc(source_doc_id: str):
    await db.rekap_penagihan.delete_one({"kind": "hidden", "source_doc_id": source_doc_id})
    return {"ok": True, "source_doc_id": source_doc_id, "hidden": False}


@api_router.patch("/admin/rekap-penagihan/override/{source_doc_id}", dependencies=[Depends(require_admin_pin)])
async def override_rekap_doc(source_doc_id: str, body: RekapOverrideBody):
    """Koreksi HANYA untuk rekap atas invoice otomatis — invoice/doc asli tidak diubah."""
    fields = {}
    if body.tanggal is not None:
        fields["tanggal"] = _rekap_tgl(body.tanggal)
    if body.no_invoice is not None:
        fields["no_invoice"] = (body.no_invoice or "").strip()[:80]
    if body.customer is not None:
        fields["customer"] = (body.customer or "").strip()[:200]
    if body.nominal is not None:
        fields["nominal"] = int(body.nominal or 0)
    if body.keterangan is not None:
        fields["keterangan"] = (body.keterangan or "").strip()[:500]
    now = datetime.now(timezone.utc).isoformat()
    await db.rekap_penagihan.update_one(
        {"kind": "override", "source_doc_id": source_doc_id},
        {"$set": {"kind": "override", "source_doc_id": source_doc_id, "fields": fields, "updated_at": now}},
        upsert=True,
    )
    return {"ok": True, "source_doc_id": source_doc_id, "fields": fields}


# ── Kontak (buku alamat pelanggan & supplier) ────────────────────────────────
# Buku alamat sederhana, sinkron lintas device. Jenis: pelanggan / supplier.
CONTACT_JENIS = {"pelanggan", "supplier"}


def _norm_contact_name(s: str) -> str:
    # Kunci penyamaan nama: huruf kecil, hanya huruf & angka (titik/koma/spasi dibuang), supaya
    # "PT. Transkon Jaya, Tbk" = "PT.TRANSKON JAYA,TBK" = "PT Transkon Jaya TBK".
    return customer_name.name_key(s)


async def _master_customer_names() -> list:
    """Nama pelanggan resmi yang sudah ada: Daftar Pelanggan (harga) + Kontak jenis pelanggan."""
    names = []
    async for p in db.pelanggan_profiles.find({}, {"_id": 0, "nama_pt": 1}):
        if p.get("nama_pt"):
            names.append(p["nama_pt"])
    async for c in db.contacts.find({"jenis": "pelanggan"}, {"_id": 0, "nama": 1}):
        if c.get("nama"):
            names.append(c["nama"])
    return names


class ContactBody(BaseModel):
    nama: str
    jenis: Optional[str] = "pelanggan"
    perusahaan: Optional[str] = ""
    no_hp: Optional[str] = ""
    email: Optional[str] = ""
    alamat: Optional[str] = ""
    catatan: Optional[str] = ""
    pic: Optional[str] = ""           # kontak PIC supplier (opsional, additive)
    bank: Optional[str] = ""
    no_rekening: Optional[str] = ""
    npwp: Optional[str] = ""          # NPWP pelanggan/supplier (opsional, tampil di faktur dot matrix)


def _contact_doc(body: ContactBody) -> dict:
    jenis = body.jenis if body.jenis in CONTACT_JENIS else "pelanggan"
    return {
        "nama": (body.nama or "").strip()[:200],
        "jenis": jenis,
        "perusahaan": (body.perusahaan or "").strip()[:200],
        "no_hp": (body.no_hp or "").strip()[:40],
        "email": (body.email or "").strip()[:120],
        "alamat": (body.alamat or "").strip()[:400],
        "catatan": (body.catatan or "").strip()[:500],
        "pic": (body.pic or "").strip()[:120],
        "bank": (body.bank or "").strip()[:80],
        "no_rekening": (body.no_rekening or "").strip()[:40],
        "npwp": (body.npwp or "").strip()[:40],
    }


@api_router.get("/admin/contacts", dependencies=[Depends(require_admin_pin)])
async def list_contacts(jenis: Optional[str] = None, q: Optional[str] = None):
    """List kontak, urut nama. Filter optional per jenis & pencarian teks."""
    filt = {}
    if jenis and jenis in CONTACT_JENIS:
        filt["jenis"] = jenis
    if q:
        import re as _re
        rx = _re.compile(_re.escape(q.strip()), _re.IGNORECASE)
        filt["$or"] = [{"nama": rx}, {"perusahaan": rx}, {"no_hp": rx}, {"email": rx}]
    items = []
    async for c in db.contacts.find(filt, {"_id": 0}).sort("nama", 1):
        items.append(c)
    return {"count": len(items), "items": items}


@api_router.post("/admin/contacts", dependencies=[Depends(require_admin_pin)])
async def create_contact(body: ContactBody):
    if not (body.nama or "").strip():
        raise HTTPException(400, "nama wajib diisi")
    now = datetime.now(timezone.utc).isoformat()
    doc = {"id": "CT-" + uuid.uuid4().hex[:10], **_contact_doc(body), "created_at": now}
    await db.contacts.insert_one(doc)
    doc.pop("_id", None)
    return doc


@api_router.patch("/admin/contacts/{contact_id}", dependencies=[Depends(require_admin_pin)])
async def update_contact(contact_id: str, body: ContactBody):
    if not (body.nama or "").strip():
        raise HTTPException(400, "nama wajib diisi")
    upd = _contact_doc(body)
    sent = getattr(body, "model_fields_set", None) or getattr(body, "__fields_set__", set())
    for f in ("pic", "bank", "no_rekening", "npwp"):     # form lama tidak mengirim field ini → jangan dikosongkan
        if f not in sent:
            upd.pop(f, None)
    res = await db.contacts.update_one({"id": contact_id}, {"$set": upd})
    if res.matched_count == 0:
        raise HTTPException(404, "Kontak tidak ditemukan")
    doc = await db.contacts.find_one({"id": contact_id}, {"_id": 0})
    return doc


@api_router.delete("/admin/contacts/{contact_id}", dependencies=[Depends(require_admin_pin)])
async def delete_contact(contact_id: str):
    res = await db.contacts.delete_one({"id": contact_id})
    if res.deleted_count == 0:
        raise HTTPException(404, "Kontak tidak ditemukan")
    return {"ok": True, "id": contact_id}


@api_router.post("/admin/contacts/import-orders", dependencies=[Depends(require_admin_pin)])
async def import_contacts_from_orders():
    """Tarik pelanggan unik dari orders ke buku kontak (skip yang sudah ada,
    dedup by nama ternormalisasi). Ambil varian nama terpanjang + HP/email pertama."""
    existing = set()
    async for c in db.contacts.find({"jenis": "pelanggan"}, {"nama": 1}):
        existing.add(_norm_contact_name(c.get("nama")))
    seen = {}
    src_keys = set()   # semua nama pelanggan unik di PO (buat laporan "sudah ada")
    async for o in db.orders.find({}, {"customer_nama": 1, "customer_hp": 1, "customer_email": 1}):
        nm = (o.get("customer_nama") or "").strip()
        if not nm:
            continue
        k = _norm_contact_name(nm)
        if k:
            src_keys.add(k)
        if not k or k in existing:
            continue
        cur = seen.get(k)
        if not cur:
            seen[k] = {"nama": nm, "no_hp": (o.get("customer_hp") or "").strip(), "email": (o.get("customer_email") or "").strip()}
        else:
            if len(nm) > len(cur["nama"]):
                cur["nama"] = nm
            if not cur["no_hp"]:
                cur["no_hp"] = (o.get("customer_hp") or "").strip()
            if not cur["email"]:
                cur["email"] = (o.get("customer_email") or "").strip()
    now = datetime.now(timezone.utc).isoformat()
    docs = [{
        "id": "CT-" + uuid.uuid4().hex[:10], "nama": (customer_name.canon_display(v["nama"]) or v["nama"])[:200], "jenis": "pelanggan",
        "perusahaan": "", "no_hp": v["no_hp"][:40], "email": v["email"][:120], "alamat": "",
        "catatan": "", "created_at": now,
    } for v in seen.values()]
    if docs:
        await db.contacts.insert_many(docs)
    return {"imported": len(docs), "sumber": len(src_keys), "sudah_ada": len(src_keys) - len(docs)}


@api_router.post("/admin/contacts/import-suppliers", dependencies=[Depends(require_admin_pin)])
async def import_contacts_from_suppliers():
    """Tarik supplier dari supplier_profiles ke buku kontak (skip yang sudah ada)."""
    existing = set()
    async for c in db.contacts.find({"jenis": "supplier"}, {"nama": 1}):
        existing.add(_norm_contact_name(c.get("nama")))
    now = datetime.now(timezone.utc).isoformat()
    docs = []
    src_keys = set()   # semua nama supplier unik di modul Supplier
    async for s in db.supplier_profiles.find({}, {"nama": 1, "no_hp": 1, "jenis": 1}):
        nm = (s.get("nama") or "").strip()
        k = _norm_contact_name(nm)
        if k:
            src_keys.add(k)
        if not nm or k in existing:
            continue
        existing.add(k)
        docs.append({
            "id": "CT-" + uuid.uuid4().hex[:10], "nama": nm[:200], "jenis": "supplier",
            "perusahaan": "", "no_hp": (s.get("no_hp") or "").strip()[:40], "email": "",
            "alamat": "", "catatan": (s.get("jenis") or "").strip()[:500], "created_at": now,
        })
    if docs:
        await db.contacts.insert_many(docs)
    return {"imported": len(docs), "sumber": len(src_keys), "sudah_ada": len(src_keys) - len(docs)}


class BASTKBody(BaseModel):
    vehicle_type: Optional[str] = None
    damage_marks: Optional[List[Dict[str, Any]]] = None
    customer_data: Optional[Dict[str, Any]] = None
    signatures: Optional[Dict[str, Any]] = None  # {driver: dataURL?, customer: dataURL?, admin: dataURL?, ts_driver/customer/admin}
    catatan: Optional[str] = None
    kelengkapan: Optional[List[str]] = None   # yang dicentang ada di unit; tidak dikirim = tidak diubah


BASTK_KELENGKAPAN = ("kunci_utama", "kunci_cadangan", "stnk", "ban_cadangan", "dongkrak")


@api_router.post("/trips/{trip_id}/bastk")
async def upsert_bastk(trip_id: str, payload: BASTKBody):
    """Save BASTK fields. Semua field optional — partial update friendly.
    NO breaking change: existing trips tanpa field ini tetap valid."""
    trip = await db.trips.find_one({"trip_id": trip_id})
    if not trip:
        raise HTTPException(404, "Trip not found")
    update = {"updated_at": datetime.now(timezone.utc).isoformat()}
    if payload.vehicle_type is not None:
        vt = payload.vehicle_type.strip()
        if vt and vt not in await _all_valid_vehicle_types():
            raise HTTPException(400, f"vehicle_type tidak valid")
        update["vehicle_type"] = vt
    if payload.damage_marks is not None:
        # filter only valid codes; coerce x/y to float; truncate note to 120
        clean = []
        for m in payload.damage_marks[:80]:  # cap 80 marks
            code = (m.get("code") or "").strip().upper()
            if code not in VALID_DAMAGE_CODES:
                continue
            try:
                x = float(m.get("x", 0)); y = float(m.get("y", 0))
            except Exception:
                continue
            mk = {
                "id": m.get("id") or str(uuid.uuid4()),
                "code": code,
                "x": max(0.0, min(100.0, x)),  # percentage
                "y": max(0.0, min(100.0, y)),
                "note": (m.get("note") or "").strip()[:120],
            }
            if (m.get("bagian") or "").strip():   # bagian yang diketik; kosong = ditebak dari letak tanda saat ditampilkan
                mk["bagian"] = m["bagian"].strip()[:60]
            if m.get("fase") == "tujuan":   # kerusakan baru ditemukan saat tiba; tanpa fase = kondisi awal (asal)
                mk["fase"] = "tujuan"
            clean.append(mk)
        update["damage_marks"] = clean
    if payload.customer_data is not None:
        # only whitelisted keys
        cd = payload.customer_data or {}
        update["customer_data"] = {
            "nama":     (cd.get("nama") or "").strip()[:120],
            "hp":       (cd.get("hp") or "").strip()[:30],
            "alamat":   (cd.get("alamat") or "").strip()[:300],
            "pic":      (cd.get("pic") or "").strip()[:120],
            "warna":    (cd.get("warna") or "").strip()[:40],
            "tahun":    (cd.get("tahun") or "").strip()[:6],
            "km":       (cd.get("km") or "").strip()[:12],
            "kondisi":  (cd.get("kondisi") or "").strip()[:20],
            "penyerah_nama":   (cd.get("penyerah_nama") or "").strip()[:120],
            "penyerah_hp":     (cd.get("penyerah_hp") or "").strip()[:30],
            "penyerah_alamat": (cd.get("penyerah_alamat") or "").strip()[:300],
            "penerima_nama":   (cd.get("penerima_nama") or "").strip()[:120],
            "penerima_hp":     (cd.get("penerima_hp") or "").strip()[:30],
            "penerima_alamat": (cd.get("penerima_alamat") or "").strip()[:300],
        }
    if payload.signatures is not None:
        sigs = payload.signatures or {}
        # store base64 dataURL strings — accept driver/customer/admin keys
        clean_sigs = {}
        for k in ("driver", "customer", "admin", "penyerah", "penerima"):
            v = sigs.get(k)
            if isinstance(v, str) and v.startswith("data:image"):
                clean_sigs[k] = v[:400_000]  # max ~400KB dataURL
                clean_sigs[f"ts_{k}"] = datetime.now(timezone.utc).isoformat()
        if clean_sigs:
            update["signatures"] = {**(trip.get("signatures") or {}), **clean_sigs}
    if payload.catatan is not None:
        update["bastk_catatan"] = (payload.catatan or "").strip()[:500]
    if payload.kelengkapan is not None:
        update["kelengkapan"] = [k for k in BASTK_KELENGKAPAN if k in payload.kelengkapan]

    await db.trips.update_one({"trip_id": trip_id}, {"$set": update})
    doc = await db.trips.find_one({"trip_id": trip_id})
    return trip_doc_to_public(doc)


@api_router.delete("/trips/{trip_id}/daily/today")
async def reset_today_daily(trip_id: str):
    """Tester only — reset foto hari ini supaya bisa upload ulang."""
    today = today_wib()
    await db.trips.update_one({"trip_id": trip_id}, {"$pull": {"daily_checkpoints": {"date": today}}})
    doc = await db.trips.find_one({"trip_id": trip_id})
    return trip_doc_to_public(doc)


# ---------- Album foto per tahap (Asal / Dalam Kapal / Tujuan / Dokumen) ----------
@api_router.post("/trips/{trip_id}/album")
async def upload_album_photo(
    trip_id: str,
    stage: str = Form(...),
    foto: UploadFile = File(...),
    catatan: str = Form(""),
    uploaded_by: str = Form("driver"),   # "driver" | "admin"
):
    """Upload foto ke album per tahap. Stage = asal|kapal|tujuan|dokumen.
    Dokumen menerima PDF + gambar; lainnya hanya gambar."""
    stage_norm = (stage or "").strip().lower()
    if stage_norm not in VALID_STAGES:
        raise HTTPException(400, f"Stage tidak valid. Pilihan: {sorted(VALID_STAGES)}")
    trip = await db.trips.find_one({"trip_id": trip_id})
    if not trip:
        raise HTTPException(404, "Trip not found")
    allowed = ALLOWED_IMG | ALLOWED_DOC if stage_norm == "dokumen" else ALLOWED_IMG
    url = _save_upload(trip_id, f"album/{stage_norm}", foto, allowed)
    entry = {
        "id": str(uuid.uuid4()),
        "url": url,
        "catatan": (catatan or "").strip(),
        "uploaded_by": uploaded_by or "driver",
        "ts": datetime.now(timezone.utc).isoformat(),
    }
    await db.trips.update_one(
        {"trip_id": trip_id},
        {"$push": {f"album.{stage_norm}": entry}, "$set": {"updated_at": datetime.now(timezone.utc).isoformat()}}
    )
    doc = await db.trips.find_one({"trip_id": trip_id})
    return trip_doc_to_public(doc)


@api_router.delete("/trips/{trip_id}/album/{stage}/{photo_id}")
async def delete_album_photo(trip_id: str, stage: str, photo_id: str):
    stage_norm = (stage or "").strip().lower()
    if stage_norm not in VALID_STAGES:
        raise HTTPException(400, "Stage tidak valid.")
    res = await db.trips.update_one(
        {"trip_id": trip_id},
        {"$pull": {f"album.{stage_norm}": {"id": photo_id}}, "$set": {"updated_at": datetime.now(timezone.utc).isoformat()}}
    )
    if res.matched_count == 0:
        raise HTTPException(404, "Trip not found")
    doc = await db.trips.find_one({"trip_id": trip_id})
    return trip_doc_to_public(doc)


# ---------- Public tracking (read-only untuk pelanggan) ----------
def _trip_public_view(doc: dict) -> dict:
    """Bentuk view read-only trip buat pelanggan (cuma field aman)."""
    h = doc.get("handover") or {}
    return {
        "trip_id": doc.get("trip_id"),
        "nopol": doc.get("nopol"),
        "tipe_kendaraan": doc.get("tipe_kendaraan", ""),
        "no_rangka": doc.get("no_rangka", ""),
        "route": doc.get("route", ""),
        "nama_driver": doc.get("nama_driver", ""),
        "legs": doc.get("legs", []),
        "album": doc.get("album", {"asal": [], "kapal": [], "tujuan": [], "dokumen": []}),
        "handover": {
            "bastk": h.get("bastk", []),
            "resi": h.get("resi"),
        },
        "daily_count": len(doc.get("daily_checkpoints", []) or []),
        "daily_checkpoints": doc.get("daily_checkpoints", []) or [],
        "initial_done": len(doc.get("initial_photos", {}) or {}),
        "initial_photos": doc.get("initial_photos", {}) or {},
        # BASTK fields (v2.6a, optional)
        "vehicle_type": doc.get("vehicle_type", ""),
        "damage_marks": doc.get("damage_marks", []),
        "customer_data": doc.get("customer_data", {}),
        "signatures": doc.get("signatures", {}),
        "bastk_catatan": doc.get("bastk_catatan", ""),
        "kelengkapan": doc.get("kelengkapan", []),
        "progress": {
            "initial_complete": len(doc.get("initial_photos", {}) or {}) >= 5,
            "handover_complete": bool(h.get("bastk")) and bool(h.get("resi")),
        },
        "created_at": doc.get("created_at"),
        "updated_at": doc.get("updated_at"),
    }


async def _public_order_fallback(track_id: str):
    """Fallback tracking sebelum order di-convert jadi trip: pelanggan tetap bisa
    buka link dari WA (resi = order_id) & lihat status 'pesanan diterima'.
    Terima order_id langsung atau bentuk 'TRIP-<order_id>'."""
    oid = track_id
    if oid.startswith("TRIP-"):
        oid = oid[len("TRIP-"):]
    o = await db.orders.find_one({"order_id": oid}, {"_id": 0})
    if not o:
        return None
    # Kalau order SUDAH di-convert jadi trip (punya trip_id), link WA yg pakai
    # order_id tetap harus nampilin trip beneran (foto album, checkpoint, dll) —
    # bukan view kosong. Resolve order_id → trip_id → trip.
    otid = o.get("trip_id")
    if otid and otid != track_id:
        trip = await db.trips.find_one({"trip_id": otid})
        if trip:
            return _trip_public_view(trip)
    route = f'{o.get("asal_kota","")} - {o.get("tujuan_kota","")}'.strip(" -") or "—"
    empty_album = {"asal": [], "kapal": [], "tujuan": [], "dokumen": []}
    return {
        "trip_id": o.get("trip_id") or track_id,
        "order_id": o.get("order_id"),
        "pending": True,                       # belum jadi trip (belum di-dispatch admin)
        "status_order": o.get("status", "NEW"),
        "nopol": o.get("nopol", ""),
        "tipe_kendaraan": _order_tipe_display(o) or o.get("vehicle_type", ""),
        "no_rangka": o.get("no_rangka", ""),
        "route": route,
        "nama_driver": "",
        "legs": [],
        "album": empty_album,
        "handover": {"bastk": [], "resi": None},
        "daily_count": 0, "daily_checkpoints": [],
        "initial_done": 0, "initial_photos": {},
        "vehicle_type": o.get("vehicle_type", ""),
        "damage_marks": [], "customer_data": {}, "signatures": {}, "bastk_catatan": "", "kelengkapan": [],
        "pickup": {"date": o.get("pickup_date", ""), "time": o.get("pickup_time", "")},
        "progress": {"initial_complete": False, "handover_complete": False},
        "created_at": o.get("created_at"), "updated_at": o.get("updated_at"),
    }


# Peta album buat foto dari link petugas → bucket tracking (asal/kapal/tujuan)
_TASK_ALBUM_BUCKET = {
    "pelabuhan_asal": "asal", "pelabuhan_tujuan": "tujuan", "kapal": "kapal",
    "driver_asal": "asal", "driver_tujuan": "tujuan", "driver_full": "asal",
}


async def _merge_task_media(trip_id: str, view: dict):
    """Gabungin foto & dokumen dari SEMUA link tugas petugas ke album tracking,
    biar foto yg diupload lewat /task/{token} PASTI muncul di tracking pelanggan
    & admin — walau push langsung ke trip.album kelewat atau masuk bucket lain."""
    if not trip_id:
        return
    album = view.get("album") or {"asal": [], "kapal": [], "tujuan": [], "dokumen": []}
    # 'seen' HANYA dari bucket yang DITAMPILKAN (asal/kapal/tujuan/dokumen).
    # Jangan ikutkan bucket tersembunyi (mis. 'pelabuhan' dari album_key tugas),
    # supaya foto yang terlanjur masuk bucket tak-tampil TETAP dipindah ke bucket
    # tampil yang benar lewat task.photos (petugas pelabuhan dulu hilang di sini).
    _DISPLAYED_BUCKETS = ("asal", "kapal", "tujuan", "dokumen")
    seen = set()
    for bname in _DISPLAYED_BUCKETS:
        for p in (album.get(bname) or []):
            if p.get("url"):
                seen.add(p["url"])
    async for t in db.leg_tasks.find({"trip_id": trip_id}):
        bucket = _TASK_ALBUM_BUCKET.get(t.get("tipe_tugas"), t.get("album_key") or "asal")
        if bucket not in album:
            album[bucket] = []
        who = f"petugas:{t.get('petugas_nama', '')}"
        for p in (t.get("photos") or []):
            u = p.get("url")
            if u and u not in seen:
                album[bucket].append({"id": p.get("id"), "url": u, "catatan": p.get("catatan", ""), "uploaded_by": who, "ts": p.get("ts")})
                seen.add(u)
        for d in (t.get("documents") or []):
            u = d.get("url")
            if u and u not in seen:
                album.setdefault("dokumen", []).append({"id": d.get("id"), "url": u, "catatan": d.get("doc_type", ""), "uploaded_by": who, "ts": d.get("ts")})
                seen.add(u)
        # Foto dari CHECKPOINT (histori GPS) juga ikut masuk album — kalau petugas
        # cuma cek-point + foto (tanpa upload di tab Foto), fotonya tetap muncul
        # di tracking pelanggan & admin. Keterangan pakai jenis checkpoint-nya.
        for cp in (t.get("checkpoints") or []):
            u = cp.get("url")
            if u and u not in seen:
                ket = cp.get("jenis") or "Checkpoint"
                if cp.get("catatan"):
                    ket = f"{ket} — {cp.get('catatan')}"
                album[bucket].append({"id": cp.get("checkpoint_id"), "url": u, "catatan": ket, "uploaded_by": who, "ts": cp.get("ts")})
                seen.add(u)
    view["album"] = album


async def _merge_task_checkpoints(trip_id: str, view: dict):
    """Gabungin CHECKPOINT dari link petugas (collection leg_checkpoints) ke
    daily_checkpoints view — biar panel 'DRIVER CHECKPOINT', riwayat, & peta GPS
    di halaman tracking ikut nampilin checkpoint yang dikirim driver via link
    tugas (bukan cuma checkpoint app driver lama)."""
    if not trip_id:
        return
    daily = list(view.get("daily_checkpoints") or [])
    seen = {c.get("id") or c.get("checkpoint_id") for c in daily if (c.get("id") or c.get("checkpoint_id"))}
    added = False
    async for c in db.leg_checkpoints.find({"trip_id": trip_id}).sort("ts", 1):
        cid = c.get("checkpoint_id")
        if cid and cid in seen:
            continue
        item = {
            "id": cid,
            "ts": c.get("ts"),
            "status": c.get("jenis") or "Checkpoint",   # dipakai sbg label jenis di UI
            "keterangan": c.get("catatan") or "",
            "url": c.get("url"),
            "reported_by": c.get("petugas_nama") or "",
        }
        if c.get("lat") is not None and c.get("lng") is not None:
            item["lat"] = c.get("lat"); item["lng"] = c.get("lng")
            if c.get("acc") is not None:
                item["acc"] = c.get("acc")
        if c.get("alamat"):
            item["alamat"] = c.get("alamat")
        daily.append(item)
        if cid:
            seen.add(cid)
        added = True
    if added:
        daily.sort(key=lambda x: x.get("ts") or "")
        view["daily_checkpoints"] = daily
        view["daily_count"] = len(daily)


@api_router.get("/public/trips/{trip_id}")
async def public_trip(trip_id: str):
    """Read-only view untuk pelanggan. Hanya field aman yang ter-expose.
    Kalau trip belum ada (order belum di-convert), fallback ke data order biar
    link tracking dari pesan WhatsApp tetap valid."""
    doc = await db.trips.find_one({"trip_id": trip_id})
    real_trip_id = None
    if not doc:
        fb = await _public_order_fallback(trip_id)
        if not fb:
            raise HTTPException(404, "Trip not found")
        view = fb
        real_trip_id = fb.get("trip_id")
    else:
        view = _trip_public_view(doc)
        real_trip_id = doc.get("trip_id")
    await _merge_task_media(real_trip_id, view)
    await _merge_task_checkpoints(real_trip_id, view)
    # Nama driver untuk BASTK/tracking: bila trip belum membawa nama, ambil dari sumber lain yang sudah diinput (read-only, tidak mengubah data).
    try:
        if doc and not str(view.get("nama_driver") or "").strip():
            ord_ = await db.orders.find_one({"trip_id": real_trip_id}, {"_id": 0, "nama_driver": 1, "driver_id": 1}) or {}
            master = ""
            for did in (doc.get("driver_id"), ord_.get("driver_id")):
                if did and re.match(r"^DRV-[A-Z0-9]+$", str(did).strip(), re.I):
                    master = await _driver_master_nama(did)
                    if master:
                        break
            view["nama_driver"] = driver_name.resolve_nama_driver(doc, ord_, master)
    except Exception as e:
        logger.warning(f"[driver] resolve nama driver gagal: {e}")
    # Posisi AIS kapal — SCOPED ke trip ini saja (dari leg kapal milik trip).
    # Tidak menerima query MMSI bebas; hanya kapal pada trip/resi pemilik link.
    try:
        view["ship_ais"] = await ais.position_for_legs(db, view.get("legs") or [])
    except Exception as e:
        logger.warning(f"[ais] attach ship_ais gagal: {e}")
        view["ship_ais"] = None
    # Data statis kapal (panjang/lebar/tipe) dari master kapal — additif, aman kalau kosong.
    try:
        sa = view.get("ship_ais")
        if isinstance(sa, dict):
            sa["master"] = ship_master.public_master(await ship_master.lookup(db, sa.get("mmsi"), sa.get("imo")))
    except Exception as e:
        logger.warning(f"[ship_master] attach gagal: {e}")
    return view


@api_router.post("/public/trips/{trip_id}/ais/refresh")
async def public_trip_ais_refresh(trip_id: str):
    """Tombol "Perbarui posisi" di peta: meminta data baru ke provider AIS (dengan cooldown & jeda kuota),
    bukan sekadar memuat ulang cache. Scoped ke kapal pada trip ini."""
    doc = await db.trips.find_one({"trip_id": trip_id})
    if not doc:
        raise HTTPException(404, "Trip not found")
    if ais.trip_selesai(doc):      # pengiriman selesai: tombol tidak memakai kuota provider
        return {"status": "selesai", "retry_after": 0,
                "message": "Pengiriman ini sudah selesai; posisi kapal tidak diperbarui lagi. Posisi terakhir tetap tersimpan."}
    return await ais.manual_refresh(db, doc.get("legs") or [])


@api_router.post("/admin/trips/{trip_id}/ais/refresh", dependencies=[Depends(require_admin_pin)])
async def admin_trip_ais_refresh(trip_id: str):
    doc = await db.trips.find_one({"trip_id": trip_id})
    if not doc:
        raise HTTPException(404, "Trip not found")
    ais.kuota_reset()
    return await ais.manual_refresh(db, doc.get("legs") or [], admin=True)


@api_router.get("/admin/ais/armada", dependencies=[Depends(require_admin_pin)])
async def admin_ais_armada():
    """Audit semua kapal aktif: identitas MMSI/IMO, umur posisi, percobaan refresh terakhir."""
    return await ais.armada(db)


@api_router.get("/admin/ais/kuota", dependencies=[Depends(require_admin_pin)])
async def admin_ais_kuota():
    """Monitoring pemakaian API provider: total/berhasil/gagal per kelas (bulan & hari ini), sisa kuota bila tersedia."""
    return await ais.kuota(db)


@api_router.post("/admin/ais/uji-kapal", dependencies=[Depends(require_admin_pin)])
async def admin_ais_uji_kapal(payload: dict):
    """Uji 1 kapal berdasarkan nama (mis. FAJAR BAHARI II) atau IMO/MMSI. live=true menembak provider sekarang (memakai kuota)."""
    return await ais.uji_kapal(db, nama=payload.get("nama") or "", mmsi=payload.get("mmsi") or "",
                               imo=payload.get("imo") or "", live=bool(payload.get("live")))


def _klien(request: Request) -> str:
    xf = (request.headers.get("x-forwarded-for") or "").split(",")[0].strip()
    return xf or (request.client.host if request.client else "?")


class InvoicePwSet(BaseModel):
    new_password: str
    current_password: Optional[str] = None


class InvoicePwVerify(BaseModel):
    password: str


@api_router.get("/admin/invoice-pw/status", dependencies=[Depends(require_admin_pin)])
async def invoice_pw_status():
    """Apakah password cetak invoice sudah diset (gerbang aktif)?"""
    return {"set": await invoice_pw.is_set(db)}


@api_router.post("/admin/invoice-pw/set", dependencies=[Depends(require_admin_pin)])
async def invoice_pw_set(body: InvoicePwSet):
    """Set pertama kali (belum ada password) atau ganti (wajib password lama)."""
    ok, pesan = await invoice_pw.set_password(db, body.new_password, body.current_password)
    if not ok:
        raise HTTPException(400, pesan)
    return {"ok": True, "message": pesan}


@api_router.post("/admin/invoice-pw/verify", dependencies=[Depends(require_admin_pin)])
async def invoice_pw_verify(body: InvoicePwVerify, request: Request):
    """Tukar password benar dengan token 30 menit (dikirim sebagai header X-Invoice-Token). Percobaan salah dibatasi."""
    ok, hasil, sisa = await invoice_pw.verify(db, body.password, _klien(request))
    if not ok:
        raise HTTPException(429 if sisa == 0 else 403, hasil)
    return {"ok": True, "token": hasil, "berlaku_menit": invoice_pw.TOKEN_MENIT}


@api_router.post("/admin/ais/uji-trip", dependencies=[Depends(require_admin_pin)])
async def admin_ais_uji_trip(payload: dict):
    """Cek ujung-ke-ujung 1 pengiriman (nopol/trip_id) untuk tracking kapal. live=true menarik posisi sekarang (memakai kuota). Tidak mengubah data trip."""
    return await ais.uji_trip(db, q=payload.get("q") or "", live=bool(payload.get("live")))


@api_router.get("/admin/ship-master", dependencies=[Depends(require_admin_pin)])
async def admin_ship_master_list():
    """Daftar master kapal (panjang/lebar/tipe)."""
    return {"items": await ship_master.list_all(db)}


@api_router.put("/admin/ship-master", dependencies=[Depends(require_admin_pin)])
async def admin_ship_master_upsert(payload: dict):
    """Tambah/koreksi data kapal per MMSI (9 digit) atau IMO (7 digit). Tidak ada delete."""
    try:
        return {"ok": True, "item": await ship_master.upsert(db, payload)}
    except ValueError as e:
        raise HTTPException(400, str(e))


@api_router.get("/admin/ais/diag", dependencies=[Depends(require_admin_pin)])
async def admin_ais_diag():
    """Diagnostik AIS (read-only). configured = yes/no (bukan nilai key)."""
    return await ais.diag(db)


@api_router.get("/admin/ais/probe", dependencies=[Depends(require_admin_pin)])
async def admin_ais_probe(mmsi: Optional[str] = None, imo: Optional[str] = None):
    """Diagnostik: panggil VesselAPI /position mentah (status + bentuk respons),
    TANPA menampilkan API key. Tanpa param → uji 1 kapal pertama yang dipantau (hemat kuota).
    Tes manual membuka tahanan kuota dulu, supaya setelah paket dinaikkan hasilnya langsung terlihat."""
    ais.kuota_reset()
    if mmsi or imo:
        return await ais.probe_vesselapi(mmsi, imo)
    watched = await ais.active_mmsis(db)
    if not watched:
        return {"error": "tidak ada kapal ber-MMSI untuk diuji"}
    out = {}
    for m in watched[:1]:
        out[m] = await ais.probe_vesselapi(m, None)
    return {"probed": out}


@api_router.get("/admin/ais/trace", dependencies=[Depends(require_admin_pin)])
async def admin_ais_trace(probe: int = 1):
    """TRACE per kapal (Route Leg → watchlist → cache → provider). Read-only,
    tidak menampilkan API key, tidak mengubah data. probe=0 untuk skip tes VesselAPI.
    Membuka tahanan kuota dulu; kalau panggilan pertama masih ditolak karena kuota, sisanya otomatis ditahan."""
    if probe:
        ais.kuota_reset()
    return await ais.trace(db, probe_missing=bool(probe))


@api_router.post("/admin/ais/refresh-sekarang", dependencies=[Depends(require_admin_pin)])
async def admin_ais_refresh_now():
    """Ambil posisi terbaru SEKARANG untuk semua kapal leg 'Berlangsung' (tanpa menunggu jadwal jam). Memakai kuota VesselAPI."""
    return await ais.refresh_aktif_sekarang(db)


@api_router.get("/admin/trips/{trip_id}/ais", dependencies=[Depends(require_admin_pin)])
async def admin_trip_ais(trip_id: str):
    """Cek per-trip: identitas kapal tiap leg (MMSI tersimpan atau belum) + ship_ais."""
    doc = await db.trips.find_one({"trip_id": trip_id}, {"legs": 1})
    if not doc:
        raise HTTPException(404, "Trip not found")
    legs = doc.get("legs") or []
    kapal_legs = [
        {"tipe": l.get("tipe"), "kapal": l.get("kapal"), "mmsi": l.get("mmsi"), "imo": l.get("imo")}
        for l in legs if (l.get("mmsi") or l.get("imo") or l.get("kapal"))
    ]
    return {"kapal_legs": kapal_legs, "ship_ais": await ais.position_for_legs(db, legs)}


async def _render_bastk_pdf(trip_id: str) -> bytes:
    """Generate BASTK sebagai PDF vector asli (backend-rendered), pengganti
    window.print() + dialog print bawaan Android yang hasilnya tidak
    konsisten antar device. Chromium headless me-render halaman BASTK yang
    SAMA PERSIS dengan tampilan di layar (JSX/CSS asli produksi), lalu
    page.pdf() menghasilkan PDF dengan teks/garis/QR tetap vector (bukan
    screenshot raster) — kualitasnya setara PDF invoice Odoo/ERP dan tidak
    tergantung device/driver print pengguna.
    """
    doc = await db.trips.find_one({"trip_id": trip_id})
    if not doc:
        raise HTTPException(404, "Trip not found")
    if not FRONTEND_URL:
        raise HTTPException(
            503,
            "FRONTEND_URL belum diset di backend. Set di Railway dashboard (backend "
            "service -> Variables) sebagai Reference Variable: "
            "FRONTEND_URL=https://${{<nama-service-frontend>.RAILWAY_PUBLIC_DOMAIN}}",
        )
    if _browser is None:
        raise HTTPException(503, "PDF generator belum siap (Chromium gagal start saat startup).")

    page = await _browser.new_page(viewport={"width": 900, "height": 1400})
    try:
        await page.goto(f"{FRONTEND_URL}/bastk/{trip_id}", wait_until="networkidle", timeout=30_000)
        await page.wait_for_selector('[data-testid="bk-print"]', timeout=15_000)
        await page.evaluate("document.fonts ? document.fonts.ready : Promise.resolve()")

        # Foto sketsa kendaraan (/vehicles/*.jpg) kadang gagal load pas race
        # dengan networkidle (request-nya sempat gagal/lambat), bikin PDF
        # ke-capture pas lagi fallback ke SVG generic. networkidle nggak
        # ngejamin gambar itu BERHASIL, cuma ngejamin network-nya udah diem.
        # Jadi cek eksplisit: kalau ada <img data-testid="bk-vehicle-photo">
        # tapi gagal load (naturalWidth 0), reload sekali & tunggu ulang.
        img_ok = await page.evaluate(
            """() => {
                const img = document.querySelector('[data-testid="bk-vehicle-photo"]');
                if (!img) return true; // nggak ada foto (vehicle_type nggak dikenal) -> ok, biarin SVG
                return img.complete && img.naturalWidth > 0;
            }"""
        )
        if not img_ok:
            logger.warning(f"[pdf] foto sketsa kendaraan gagal load, retry sekali: trip={trip_id}")
            await page.reload(wait_until="networkidle", timeout=30_000)
            await page.wait_for_selector('[data-testid="bk-print"]', timeout=15_000)

        await page.emulate_media(media="print")
        await page.wait_for_timeout(200)  # kasih waktu render ulang (QR/gambar) setelah emulate_media
        await page.evaluate("window.__bastkMuat && window.__bastkMuat()")   # isi panjang dikecilkan supaya tetap 1 halaman A4
        pdf_bytes = await page.pdf(
            format="A4",
            print_background=True,
            margin={"top": "10mm", "bottom": "10mm", "left": "10mm", "right": "10mm"},
        )
    except Exception as e:
        logger.error(f"[pdf] Gagal render BASTK PDF untuk trip {trip_id}: {e}")
        raise HTTPException(500, "Gagal membuat PDF, coba lagi.")
    finally:
        await page.close()

    return pdf_bytes


@api_router.get("/trips/{trip_id}/bastk/pdf")
async def bastk_pdf(trip_id: str):
    pdf_bytes = await _render_bastk_pdf(trip_id)
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="BASTK-{trip_id}.pdf"'},
    )


@api_router.post("/trips/{trip_id}/bastk/finalize")
async def bastk_finalize(trip_id: str):
    """Serah terima DIGITAL: setelah checklist kerusakan diisi dan PELANGGAN (Menerima) tanda tangan
    di HP driver, BASTK dirender jadi PDF dan otomatis dilampirkan ke handover.bastk, setara foto
    BASTK kertas (driver tidak perlu memfoto kertas lagi). Resi tetap wajib diupload terpisah.
    Idempoten: memfinalkan ulang menggantikan lampiran digital sebelumnya (source="digital"),
    lembar foto kertas tidak disentuh."""
    trip = await db.trips.find_one({"trip_id": trip_id})
    if not trip:
        raise HTTPException(404, "Trip not found")
    sigs = trip.get("signatures") or {}
    if not str(sigs.get("customer") or "").startswith("data:image"):
        raise HTTPException(400, "Tanda tangan pelanggan (Menerima) belum ada. Minta pelanggan tanda tangan dulu.")
    lama = (trip.get("handover") or {}).get("bastk") or []
    kertas = [b for b in lama if b.get("source") != "digital"]
    if len(kertas) >= 6:
        raise HTTPException(400, "Maks 6 lembar BASTK")
    pdf_bytes = await _render_bastk_pdf(trip_id)
    url = _store_bytes(trip_id, "handover/bastk", pdf_bytes, ".pdf", "application/pdf")
    now = datetime.now(timezone.utc).isoformat()
    entry = {"id": str(uuid.uuid4()), "url": url, "ts": now, "source": "digital"}
    await db.trips.update_one(
        {"trip_id": trip_id},
        {"$set": {"handover.bastk": kertas + [entry], "bastk_digital_ts": now, "updated_at": now}},
    )
    await _maybe_notify_handover_complete(trip_id)
    doc = await db.trips.find_one({"trip_id": trip_id})
    return trip_doc_to_public(doc)


@api_router.get("/odoo/ping")
async def odoo_ping():
    """Diagnostic: report Odoo client status. Safe to call always.
    When env empty → enabled=false. When set → tries server.version() (no auth).
    """
    return OdooClient().ping()


# ---------- Customer Order Form (v2.6b) ----------
class UnitBody(BaseModel):
    """1 kendaraan/unit di dalam sebuah PO (F1 — Unit Master)."""
    vehicle_type: str = ""
    tipe_model: str = ""
    nopol: str = ""
    no_rangka: str = ""
    no_mesin: str = ""
    warna: str = ""
    tahun: str = ""
    tujuan: str = ""     # tujuan per unit (1 PO bisa banyak tujuan)
    catatan: str = ""


class OrderBody(BaseModel):
    # Kendaraan (legacy single-unit — tetap didukung; dipakai jadi units[0] kalau
    # `units` tidak dikirim, untuk backward-compatibility form lama)
    vehicle_type: str = ""
    nopol: str = ""
    no_rangka: str = ""
    warna: str = ""
    tahun: str = ""
    km: str = ""
    kondisi: str = "Bekas"
    # F1 — Unit Master: daftar unit (multi-unit). Kalau kosong, dibentuk dari
    # field kendaraan legacy di atas.
    units: Optional[List[UnitBody]] = None
    # Dimensi kargo (cm) — dipakai buat hitung M3 otomatis di Surat Jalan
    panjang: str = ""
    lebar: str = ""
    tinggi: str = ""
    # Deskripsi barang — dipakai di Surat Jalan (kolom "Isi Menurut Pengirim")
    # buat kiriman cargo/barang umum (bukan kendaraan/alat berat).
    isi_kiriman: str = ""
    # Jumlah colly/koli (jumlah jenis kemasan) — dipakai di kolom "Jml Jns Colly"
    # di Surat Jalan, diisi manual (bisa 1, 3, 4, dst).
    jumlah_colly: str = ""
    # Asal
    asal_kota: str
    asal_alamat: str = ""
    pickup_date: str = ""        # ISO "YYYY-MM-DD"
    pickup_time: str = ""        # "HH:MM"
    pickup_pic: str = ""
    pickup_hp: str = ""
    # Tujuan
    tujuan_kota: str
    tujuan_alamat: str = ""
    delivery_pic: str = ""
    delivery_hp: str = ""
    # Customer
    customer_nama: str
    customer_hp: str
    customer_email: str = ""
    catatan: str = ""


# ── F1: Unit Master (units[] embedded di order) ──
UNIT_MAX_PER_ORDER = 20
UNIT_STATUS_PERJALANAN_DEFAULT = "Belum Dijadwalkan"  # → Berjalan → Selesai
UNIT_STATUS_INVOICE_DEFAULT = "Belum Ditagih"          # → Sudah Diinvoice → Dibayar Sebagian → Lunas


def _gen_unit_id() -> str:
    return "UNIT-" + uuid.uuid4().hex[:10].upper()


def _new_unit(src: dict, now: str) -> dict:
    """Bentuk 1 record unit dari data mentah (payload unit atau field legacy)."""
    return {
        "unit_id": _gen_unit_id(),
        "vehicle_type": (src.get("vehicle_type") or "").strip()[:80],
        "tipe_model": (src.get("tipe_model") or "").strip()[:120],
        "nopol": (src.get("nopol") or "").strip().upper()[:20],
        "no_rangka": (src.get("no_rangka") or "").strip().upper()[:40],
        "no_mesin": (src.get("no_mesin") or "").strip().upper()[:40],
        "warna": (src.get("warna") or "").strip()[:40],
        "tahun": (src.get("tahun") or "").strip()[:6],
        "tujuan": (src.get("tujuan") or "").strip()[:80],
        "catatan": (src.get("catatan") or "").strip()[:300],
        "status_perjalanan": UNIT_STATUS_PERJALANAN_DEFAULT,
        "status_invoice": UNIT_STATUS_INVOICE_DEFAULT,
        # ── jadwal pengiriman (diisi admin di PO) ──
        "nama_kapal": "",
        "etd": "",            # tanggal kapal berangkat (YYYY-MM-DD)
        "transit_hari": 0,    # lama pelayaran; ETA = etd + transit_hari
        "created_at": now,
        "updated_at": now,
    }


def _legacy_unit_src(order: dict) -> dict:
    """Ambil field kendaraan legacy dari order jadi 1 unit (units[0])."""
    return {
        "vehicle_type": order.get("vehicle_type") or "",
        "tipe_model": order.get("tipe_model") or "",
        "nopol": order.get("nopol") or "",
        "no_rangka": order.get("no_rangka") or "",
        "warna": order.get("warna") or "",
        "tahun": order.get("tahun") or "",
        "catatan": "",
    }


async def _ensure_order_units(order: dict) -> dict:
    """Lazy-migrate order lama: kalau belum punya units[], bentuk units[0] dari
    field legacy lalu simpan. Idempotent (order yang sudah punya units dilewati),
    dan aman per-order (error 1 order tidak menggagalkan yang lain)."""
    if not isinstance(order, dict):
        return order
    units = order.get("units")
    if isinstance(units, list) and len(units) > 0:
        return order
    try:
        now = order.get("created_at") or datetime.now(timezone.utc).isoformat()
        unit0 = _new_unit(_legacy_unit_src(order), now)
        order["units"] = [unit0]
        if order.get("order_id"):
            await db.orders.update_one(
                {"order_id": order["order_id"], "$or": [{"units": {"$exists": False}}, {"units": {"$size": 0}}]},
                {"$set": {"units": [unit0], "jumlah_unit": 1}},
            )
    except Exception as e:  # noqa: BLE001
        logger.warning(f"[units:migrate] gagal untuk order {order.get('order_id')}: {e}")
    return order


def _sync_single_unit_vehicle(order: dict) -> dict:
    """PO 1 unit: edit manual nopol/no. rangka lewat kartu PO tersimpan di field LEVEL ORDER
    (order.nopol / order.no_rangka), sedangkan Invoice/Jadwal/Tarik Unit membaca units[0] —
    sehingga invoice bisa memuat nopol/rangka lama. Untuk PO dengan tepat 1 unit, nilai level-order
    (yang diisi admin) dipakai juga di units[0] pada respons. Murni; tidak menulis DB."""
    if not isinstance(order, dict):
        return order
    units = order.get("units")
    if not (isinstance(units, list) and len(units) == 1 and isinstance(units[0], dict)):
        return order
    u = dict(units[0])
    for f, up in (("nopol", True), ("no_rangka", True)):
        v = str(order.get(f) or "").strip()
        if v and v.upper() != str(u.get(f) or "").strip().upper():
            u[f] = v.upper() if up else v
    order["units"] = [u]
    return order


def _order_unit_summary(order: dict) -> dict:
    """Ringkasan status unit untuk kartu PO admin."""
    units = order.get("units") or []
    total = len(units)
    berjalan = sum(1 for u in units if u.get("status_perjalanan") == "Berjalan")
    selesai = sum(1 for u in units if u.get("status_perjalanan") == "Selesai")
    belum_trip = sum(1 for u in units if (u.get("status_perjalanan") or UNIT_STATUS_PERJALANAN_DEFAULT) == UNIT_STATUS_PERJALANAN_DEFAULT)
    sudah_invoice = sum(1 for u in units if (u.get("status_invoice") or "") not in ("", UNIT_STATUS_INVOICE_DEFAULT))
    belum_invoice = total - sudah_invoice
    return {
        "total": total, "belum_trip": belum_trip, "berjalan": berjalan,
        "selesai": selesai, "belum_invoice": belum_invoice, "sudah_invoice": sudah_invoice,
    }


@api_router.post("/orders")
async def create_order(payload: OrderBody):
    """Create a customer order (v2.6b). Validates + persists + fires Odoo webhook.
    Compatibility layer: returns order_id; does NOT auto-create trip yet (admin still triggers via PO).
    F1: mendukung units[] (multi-unit). Kalau `units` kosong, dibentuk 1 unit dari field kendaraan legacy.
    """
    now = datetime.now(timezone.utc).isoformat()
    # Bentuk daftar unit — dari payload.units, atau dari field kendaraan legacy
    raw_units = [u.dict() for u in payload.units] if payload.units else []
    raw_units = [u for u in raw_units if any((u.get(k) or "").strip() for k in ("vehicle_type", "nopol", "no_rangka", "tipe_model"))]
    if not raw_units:
        raw_units = [_legacy_unit_src({
            "vehicle_type": payload.vehicle_type, "nopol": payload.nopol, "no_rangka": payload.no_rangka,
            "warna": payload.warna, "tahun": payload.tahun,
        })]
    if len(raw_units) > UNIT_MAX_PER_ORDER:
        raise HTTPException(400, f"Maksimal {UNIT_MAX_PER_ORDER} unit per PO via form. Lebih dari itu hubungi admin.")

    valid_types = await _all_valid_vehicle_types()
    for u in raw_units:
        vt_u = (u.get("vehicle_type") or "").strip()
        if vt_u and vt_u not in valid_types:
            raise HTTPException(400, f"vehicle_type tidak valid: {vt_u}")
    units = [_new_unit(u, now) for u in raw_units]

    if not (payload.asal_kota or "").strip():
        raise HTTPException(400, "asal_kota wajib diisi")
    if not (payload.tujuan_kota or "").strip():
        raise HTTPException(400, "tujuan_kota wajib diisi")
    if not (payload.customer_nama or "").strip():
        raise HTTPException(400, "customer_nama wajib diisi")
    if not (payload.customer_hp or "").strip():
        raise HTTPException(400, "customer_hp wajib diisi")

    # ── 1 unit = 1 PO terpisah ──
    # Tiap unit yang pelanggan tambah dijadikan order/PO sendiri (kartu terpisah
    # di admin) biar Surat Jalan & Invoice per-unit dan nggak numpuk di 1 tab.
    # Kalau perlu digabung, admin tetap bisa lewat Jadwal / Invoice Gabungan.
    # Field non-unit (asal/tujuan/customer/pickup/colly) di-share ke tiap PO.
    shared = {
        "km": (payload.km or "").strip()[:12],
        "kondisi": (payload.kondisi or "Bekas").strip()[:20],
        "panjang": (payload.panjang or "").strip()[:12],
        "lebar": (payload.lebar or "").strip()[:12],
        "tinggi": (payload.tinggi or "").strip()[:12],
        "isi_kiriman": (payload.isi_kiriman or "").strip()[:200],
        "jumlah_colly": (payload.jumlah_colly or "").strip()[:10],
        "asal_kota": payload.asal_kota.strip()[:80],
        "asal_alamat": (payload.asal_alamat or "").strip()[:120],
        "pickup_date": (payload.pickup_date or "").strip()[:10],
        "pickup_time": (payload.pickup_time or "").strip()[:5],
        "pickup_pic": (payload.pickup_pic or "").strip()[:120],
        "pickup_hp": (payload.pickup_hp or "").strip()[:30],
        "tujuan_kota": payload.tujuan_kota.strip()[:80],
        "tujuan_alamat": (payload.tujuan_alamat or "").strip()[:120],
        "delivery_pic": (payload.delivery_pic or "").strip()[:120],
        "delivery_hp": (payload.delivery_hp or "").strip()[:30],
        "customer_nama": payload.customer_nama.strip()[:120],
        "customer_hp": payload.customer_hp.strip()[:30],
        "customer_email": (payload.customer_email or "").strip()[:120],
        "catatan": (payload.catatan or "").strip()[:500],
    }
    # Nama pelanggan tunggal: samakan ejaan dengan nama resmi yang sudah ada (atau tulisan resmi baru).
    typed_nama = shared["customer_nama"]
    try:
        final_nama = customer_name.resolve(typed_nama, await _master_customer_names())[:120] or typed_nama
    except Exception as e:  # jangan sampai order gagal gara-gara perapian nama
        logger.warning(f"[customer_name] gagal merapikan '{typed_nama}': {e}")
        final_nama = typed_nama
    if final_nama != typed_nama:
        shared["customer_nama_input"] = typed_nama   # tulisan asli pelanggan, untuk jejak
        shared["customer_nama"] = final_nama
    created = []
    for u in units:
        order_id = f"ORD-{uuid.uuid4().hex[:10].upper()}"
        doc = {
            "order_id": order_id,
            "status": "NEW",                # NEW → CONFIRMED → DISPATCHED → COMPLETED → CANCELLED
            "units": [u],                   # F1 — 1 unit per PO
            "jumlah_unit": 1,
            # ── mirror unit ke field legacy (back-compat: Surat Jalan, trip convert, invoice) ──
            "vehicle_type": u["vehicle_type"],
            "nopol": u["nopol"],
            "no_rangka": u["no_rangka"],
            "warna": u["warna"],
            "tahun": u["tahun"],
            **shared,
            "trip_id": None,                 # filled when admin converts order → trip
            # ── status pengiriman WhatsApp konfirmasi (auto setelah order tersimpan) ──
            "wa_status": "belum_dikirim",    # belum_dikirim | terkirim | gagal | dikirim_ulang
            "wa_to": _wa_normalize(shared.get("customer_hp") or ""),
            "wa_attempts": 0,
            "created_at": now,
            "updated_at": now,
        }
        await db.orders.insert_one(doc)
        # Fire Odoo webhook (no-op when ODOO_WEBHOOK_URL empty — see notify_odoo)
        await notify_odoo("order.created", {
            "order_id": order_id,
            "customer": {"nama": doc["customer_nama"], "hp": doc["customer_hp"], "email": doc["customer_email"]},
            "vehicle": {"type": doc["vehicle_type"], "nopol": doc["nopol"]},
            "route": f'{doc["asal_kota"]} → {doc["tujuan_kota"]}',
            "pickup": {"date": doc["pickup_date"], "time": doc["pickup_time"]},
        })
        doc.pop("_id", None)
        created.append(doc)

    # Kirim WhatsApp konfirmasi + link tracking ke pelanggan — di background biar
    # submit tetap cepat. Best-effort: order sudah tersimpan, status kirim
    # disimpan per order (wa_*) & bisa dikirim ulang dari dashboard / halaman sukses.
    for d in created:
        asyncio.create_task(send_tracking_whatsapp(d))

    # Balikin order pertama (buat SuccessScreen) + daftar semua order_id yang
    # dibuat (frontend pakai buat upload berkas ke tiap PO).
    resp = dict(created[0])
    resp["orders_created"] = [d["order_id"] for d in created]
    resp["jumlah_pesanan"] = len(created)
    resp["wa_to_masked"] = _wa_mask(resp.get("customer_hp") or "")
    resp["wa_valid"] = _wa_valid_id(resp.get("customer_hp") or "")
    return resp


@api_router.post("/orders/{order_id}/attachment")
async def upload_order_attachment(order_id: str, file: UploadFile = File(...), label: str = Form("")):
    """Pelanggan/ekspedisi upload berkas scan (PDF/gambar) untuk order ini.
    Tersimpan di order.attachments[] dan tampil di admin dashboard."""
    order = await db.orders.find_one({"order_id": order_id})
    if not order:
        raise HTTPException(404, "Order not found")
    url = _save_upload(order_id, "berkas", file, ALLOWED_IMG | ALLOWED_DOC)
    entry = {
        "url": url,
        "filename": (file.filename or "berkas")[:120],
        "label": (label or "").strip()[:80],
        "ts": datetime.now(timezone.utc).isoformat(),
    }
    await db.orders.update_one(
        {"order_id": order_id},
        {"$push": {"attachments": entry}, "$set": {"updated_at": datetime.now(timezone.utc).isoformat()}},
    )
    return entry


@api_router.get("/orders/{order_id}")
async def get_order(order_id: str):
    doc = await db.orders.find_one({"order_id": order_id})
    if not doc:
        raise HTTPException(404, "Order not found")
    doc.pop("_id", None)
    doc = await _ensure_order_units(doc)
    doc["unit_summary"] = _order_unit_summary(doc)
    return doc


def _wa_public_view(order: dict) -> dict:
    """Ringkasan status WA yang aman ditampilkan ke pelanggan (tanpa data sensitif)."""
    return {
        "order_id": order.get("order_id"),
        "wa_status": order.get("wa_status", "belum_dikirim"),
        "wa_to_masked": _wa_mask(order.get("wa_to") or order.get("customer_hp") or ""),
        "wa_sent_at": order.get("wa_sent_at"),
        "wa_valid": _wa_valid_id(order.get("customer_hp") or ""),
        "tracking_url": order.get("wa_tracking_url") or f"{PUBLIC_BASE_URL}/?track={order.get('order_id')}",
    }


@api_router.get("/orders/{order_id}/wa-status")
async def get_order_wa_status(order_id: str):
    """Status pengiriman WA untuk halaman sukses pelanggan (polling ringan)."""
    order = await db.orders.find_one({"order_id": order_id}, {"_id": 0})
    if not order:
        raise HTTPException(404, "Order not found")
    return _wa_public_view(order)


def _wa_recent(order: dict, secs: int = 15) -> bool:
    """True kalau WA baru saja dikirim (<secs detik) — cegah kirim dobel karena
    tombol ditekan berulang."""
    ts = order.get("wa_updated_at") or order.get("wa_sent_at")
    if not ts:
        return False
    try:
        t = datetime.fromisoformat(ts.replace("Z", "+00:00"))
        return (datetime.now(timezone.utc) - t).total_seconds() < secs
    except Exception:
        return False


@api_router.post("/orders/{order_id}/resend-wa")
async def public_resend_wa(order_id: str):
    """Kirim ulang WA ke nomor yang TERSIMPAN di order (dipakai tombol di halaman
    sukses pelanggan). Anti-dobel: kalau baru saja terkirim, balikin status
    sekarang tanpa kirim lagi. Nomor tidak bisa diganti dari sini."""
    order = await db.orders.find_one({"order_id": order_id}, {"_id": 0})
    if not order:
        raise HTTPException(404, "Order not found")
    if order.get("wa_status") in ("terkirim", "dikirim_ulang") and _wa_recent(order):
        return _wa_public_view(order)
    await send_tracking_whatsapp(order, resend=True)
    fresh = await db.orders.find_one({"order_id": order_id}, {"_id": 0})
    return _wa_public_view(fresh or order)


@api_router.post("/admin/orders/{order_id}/resend-wa", dependencies=[Depends(require_admin_pin)])
async def admin_resend_wa(order_id: str):
    """Admin kirim ulang WA konfirmasi/tracking dari dashboard."""
    order = await db.orders.find_one({"order_id": order_id}, {"_id": 0})
    if not order:
        raise HTTPException(404, "Order not found")
    upd = await send_tracking_whatsapp(order, resend=True)
    return {
        "ok": upd.get("wa_status") in ("terkirim", "dikirim_ulang"),
        "wa_error": upd.get("wa_error"),          # alasan gagal asli dari provider (buat admin)
        "wa_message_id": upd.get("wa_message_id"),
        **_wa_public_view({**order, **upd}),
    }


@api_router.get("/orders")
async def list_orders(limit: int = 50, status: Optional[str] = None):
    """Admin-friendly listing. Last 50 orders newest-first."""
    q = {}
    if status:
        q["status"] = status.strip().upper()[:20]
    cur = db.orders.find(q).sort("created_at", -1).limit(max(1, min(200, limit)))
    items = []
    async for d in cur:
        d.pop("_id", None)
        d = await _ensure_order_units(d)
        d = _sync_single_unit_vehicle(d)
        d["unit_summary"] = _order_unit_summary(d)
        items.append(d)
    return {"count": len(items), "items": items}


@api_router.post("/admin/orders/migrate-units", dependencies=[Depends(require_admin_pin)])
async def migrate_orders_units():
    """Migrasi one-off semua order lama → units[0] (idempotent, per-order aman).
    Field legacy TIDAK dihapus (jadi cadangan). Aman dijalankan berulang."""
    migrated, skipped, errors = 0, 0, 0
    sample = None
    async for d in db.orders.find({}):
        d.pop("_id", None)
        units = d.get("units")
        if isinstance(units, list) and len(units) > 0:
            skipped += 1
            continue
        try:
            await _ensure_order_units(d)
            migrated += 1
            if sample is None:
                sample = {"order_id": d.get("order_id"), "units": d.get("units")}
        except Exception as e:  # noqa: BLE001
            errors += 1
            logger.warning(f"[units:migrate-endpoint] {d.get('order_id')}: {e}")
    return {"migrated": migrated, "skipped": skipped, "errors": errors, "sample": sample}


class MarkInvoicedBody(BaseModel):
    unit_ids: List[str] = []
    status: str = "Sudah Diinvoice"   # atau "Belum Ditagih" untuk batal


@api_router.post("/admin/orders/{order_id}/units/mark-invoiced", dependencies=[Depends(require_admin_pin)])
async def mark_units_invoiced(
    order_id: str, body: MarkInvoicedBody,
    x_invoice_token: Optional[str] = Header(default=None, alias="X-Invoice-Token"),
):
    """Set status_invoice pada unit terpilih (dipakai saat invoice dicetak).
    Idempotent — set ke nilai yang sama tidak masalah. Menandai "Sudah Diinvoice" butuh token password cetak invoice (bila password diset)."""
    if (body.status or "Sudah Diinvoice").strip().lower().startswith("sudah") and not await invoice_pw.token_valid(db, x_invoice_token):
        raise HTTPException(403, "PASSWORD_CETAK_INVOICE: masukkan password cetak invoice")
    order = await db.orders.find_one({"order_id": order_id})
    if not order:
        raise HTTPException(404, "Order not found")
    order = await _ensure_order_units(order)
    ids = set(body.unit_ids or [])
    status = (body.status or "Sudah Diinvoice").strip() or "Sudah Diinvoice"
    now = datetime.now(timezone.utc).isoformat()
    units = order.get("units") or []
    changed = 0
    for u in units:
        if u.get("unit_id") in ids:
            u["status_invoice"] = status
            u["updated_at"] = now
            changed += 1
    await db.orders.update_one({"order_id": order_id}, {"$set": {"units": units, "updated_at": now}})
    return {"ok": True, "changed": changed, "unit_summary": _order_unit_summary(order)}


class JadwalUnitBody(BaseModel):
    unit_id: str
    tujuan: Optional[str] = None
    no_mesin: Optional[str] = None
    nama_kapal: Optional[str] = None
    etd: Optional[str] = None          # YYYY-MM-DD
    transit_hari: Optional[int] = None
    serah_terima: Optional[str] = None # YYYY-MM-DD (tanggal serah terima per unit)


class JadwalBody(BaseModel):
    tanggal_siap: Optional[str] = None       # tanggal unit siap kirim
    catatan_jadwal: Optional[str] = None
    pelabuhan_asal: Optional[str] = None
    units: List[JadwalUnitBody] = []


@api_router.patch("/admin/orders/{order_id}/jadwal", dependencies=[Depends(require_admin_pin)])
async def set_order_jadwal(order_id: str, body: JadwalBody):
    """Simpan jadwal pengiriman: field per-unit (tujuan, no_mesin, nama kapal,
    ETD, lama transit) + info PO (tanggal siap, pelabuhan asal, catatan).
    Master (tujuan/no_mesin) & operasional (kapal/etd/transit) di satu tempat."""
    order = await db.orders.find_one({"order_id": order_id})
    if not order:
        raise HTTPException(404, "Order not found")
    order = await _ensure_order_units(order)
    now = datetime.now(timezone.utc).isoformat()
    patch_by_id = {u.unit_id: u for u in body.units}
    units = order.get("units") or []
    for u in units:
        p = patch_by_id.get(u.get("unit_id"))
        if not p:
            continue
        if p.tujuan is not None:       u["tujuan"] = p.tujuan.strip()[:80]
        if p.no_mesin is not None:     u["no_mesin"] = p.no_mesin.strip().upper()[:40]
        if p.nama_kapal is not None:   u["nama_kapal"] = p.nama_kapal.strip()[:80]
        if p.etd is not None:
            etd = p.etd.strip()
            u["etd"] = etd if re.match(r"^\d{4}-\d{2}-\d{2}$", etd) else ""
        if p.transit_hari is not None: u["transit_hari"] = max(0, int(p.transit_hari))
        if p.serah_terima is not None:
            st = p.serah_terima.strip()
            u["serah_terima"] = st if re.match(r"^\d{4}-\d{2}-\d{2}$", st) else ""
        u["updated_at"] = now
    upd = {"units": units, "updated_at": now}
    if body.tanggal_siap is not None:
        ts = body.tanggal_siap.strip()
        upd["tanggal_siap"] = ts if re.match(r"^\d{4}-\d{2}-\d{2}$", ts) else ""
    if body.catatan_jadwal is not None:
        upd["catatan_jadwal"] = body.catatan_jadwal.strip()[:500]
    if body.pelabuhan_asal is not None:
        upd["pelabuhan_asal"] = body.pelabuhan_asal.strip()[:120]
    await db.orders.update_one({"order_id": order_id}, {"$set": upd})
    doc = await db.orders.find_one({"order_id": order_id}, {"_id": 0})
    doc = await _ensure_order_units(doc)
    doc["unit_summary"] = _order_unit_summary(doc)
    return doc


class OrderConvertBody(BaseModel):
    trip_id: Optional[str] = None        # if empty, auto-generate from order_id
    driver_id: Optional[str] = None
    uj: int = 0
    t1: int = 0
    t2: int = 0
    t3: int = 0
    bonus_daily: int = 30000
    bonus_kerajinan: int = 150000


@api_router.post("/orders/{order_id}/convert")
async def convert_order_to_trip(
    order_id: str, payload: OrderConvertBody,
    authorization: Optional[str] = Header(default=None, alias="Authorization"),
):
    """Bridge order → trip. Idempotent: if order.trip_id already set, return existing trip.
    Creates a trip with route/vehicle pre-filled from order; sets order.trip_id + status=DISPATCHED."""
    order = await db.orders.find_one({"order_id": order_id})
    if not order:
        raise HTTPException(404, "Order not found")

    # Idempotent: if order already converted, return existing trip
    existing_trip_id = order.get("trip_id")
    if existing_trip_id:
        existing = await db.trips.find_one({"trip_id": existing_trip_id})
        if existing:
            return {
                "order_id": order_id,
                "trip_id": existing_trip_id,
                "status": order.get("status"),
                "trip": trip_doc_to_public(existing),
                "already_converted": True,
            }

    # Derive trip_id
    trip_id = (payload.trip_id or "").strip() or f"TRIP-{order_id}"
    # Refuse if trip_id already used by another order/trip
    existing = await db.trips.find_one({"trip_id": trip_id})
    if existing:
        raise HTTPException(409, f"trip_id '{trip_id}' sudah dipakai. Sebutkan trip_id lain.")

    route = f'{order.get("asal_kota","")} - {order.get("tujuan_kota","")}'.strip(" -") or "—"
    nopol = (order.get("nopol") or "").strip() or f"TBD-{order_id[-4:]}"

    now = datetime.now(timezone.utc).isoformat()
    trip_doc = {
        "trip_id": trip_id,
        "id": str(uuid.uuid4()),
        "driver_id": (payload.driver_id or "").strip() or None,
        "nopol": nopol[:20],
        "route": route[:200],
        "uj": payload.uj, "t1": payload.t1, "t2": payload.t2, "t3": payload.t3,
        "bonus_daily": payload.bonus_daily, "bonus_kerajinan": payload.bonus_kerajinan,
        "tipe_kendaraan": _order_tipe_display(order) or order.get("vehicle_type", ""),
        "no_rangka": order.get("no_rangka", ""),
        "legs": [],
        "nama_driver": (order.get("nama_driver") or "").strip()[:120],
        "sop_read": False,
        "initial_photos": {},
        "daily_checkpoints": [],
        "handover": {"bastk": [], "resi": None},
        "album": {"asal": [], "kapal": [], "tujuan": [], "dokumen": []},
        "cair": {"1": False, "2": False, "3": False},
        "xendit": {
            "t1": {"id": None, "status": None, "ts": None},
            "t2": {"id": None, "status": None, "ts": None},
            "t3": {"id": None, "status": None, "ts": None},
        },
        "odoo_synced": {"handover": False, "cair_1": False, "cair_2": False, "cair_3": False},
        # Pre-fill BASTK customer_data from order so PDF auto-populated
        "customer_data": {
            "nama":    (order.get("customer_nama") or "")[:120],
            "hp":      (order.get("customer_hp") or "")[:30],
            "alamat":  (order.get("tujuan_alamat") or order.get("asal_alamat") or "")[:300],
            "pic":     (order.get("customer_nama") or order.get("delivery_pic") or order.get("pickup_pic") or "")[:120],
            "warna":   (order.get("warna") or "")[:40],
            "tahun":   (order.get("tahun") or "")[:6],
            "km":      (order.get("km") or "")[:12],
            "kondisi": (order.get("kondisi") or "Bekas")[:20],
            # Penyerah (lokasi jemput / asal) & Penerima (lokasi antar / tujuan)
            "penyerah_nama":   (order.get("pickup_pic") or order.get("customer_nama") or "")[:120],
            "penyerah_hp":     (order.get("pickup_hp") or "")[:30],   # hanya HP dari tab Asal; HP pemesan (tab terakhir) tidak ikut ke BASTK
            "penyerah_alamat": (order.get("asal_alamat") or "")[:300],
            "penerima_nama":   (order.get("delivery_pic") or order.get("customer_nama") or "")[:120],
            "penerima_hp":     (order.get("delivery_hp") or "")[:30],   # hanya HP dari tab Tujuan
            "penerima_alamat": (order.get("tujuan_alamat") or "")[:300],
        },
        "vehicle_type": order.get("vehicle_type", ""),
        # Backlink to source order
        "source_order_id": order_id,
        "created_at": now,
        "updated_at": now,
    }
    # KPI: trip dicatat milik akun yang mengonversinya (poin hanya dihitung untuk Admin Operasional 2)
    if authorization and authorization.lower().startswith("bearer "):
        actor = await app_users.verify_token(db, authorization[7:].strip())
        if actor:
            trip_doc["kpi_owner"] = {"user_id": actor.get("user_id"), "nama": actor.get("nama") or actor.get("email") or "", "role": actor.get("role")}
    await db.trips.insert_one(trip_doc)
    # Update order — include driver_id if provided in convert payload
    order_upd: dict = {"trip_id": trip_id, "status": "DISPATCHED", "updated_at": now}
    if payload.driver_id:
        order_upd["driver_id"] = payload.driver_id.strip()[:60]
    await db.orders.update_one(
        {"order_id": order_id},
        {"$set": order_upd},
    )
    # Fire Odoo sync (webhook + real XML-RPC if env present)
    await notify_odoo("order.converted", {
        "order_id": order_id, "trip_id": trip_id,
        "route": route, "nopol": nopol, "vehicle": order.get("vehicle_type"),
        "customer": {"nama": order.get("customer_nama"), "hp": order.get("customer_hp")},
    })
    # Real Odoo XML-RPC: create sale.order if configured (best-effort, fire-and-forget)
    asyncio.create_task(_odoo_sync_order(order_id, trip_id, order))

    doc_pub = trip_doc_to_public(trip_doc)
    return {
        "order_id": order_id,
        "trip_id": trip_id,
        "status": "DISPATCHED",
        "trip": doc_pub,
        "already_converted": False,
    }


ODOO_SERVICE_PRODUCT = "Jasa Pengiriman Kendaraan"


async def _odoo_service_product_id(odoo) -> Optional[int]:
    """Find (or create) a generic service product used as the SO line product."""
    pids = await asyncio.to_thread(
        odoo.call, "product.product", "search",
        [[["name", "=", ODOO_SERVICE_PRODUCT]]], {"limit": 1},
    )
    if pids:
        return pids[0]
    # type=service so no stock tracking; detailed_type required on some Odoo versions
    pid = await asyncio.to_thread(
        odoo.call, "product.product", "create",
        [{"name": ODOO_SERVICE_PRODUCT, "type": "service", "sale_ok": True, "list_price": 0.0}],
    )
    return pid


ODOO_VEHICLE_ATTRIBUTE = "JENIS KENDARAAN"

ODOO_LOGISTIK_TAX_NAME = "PPn Logistik (1.1%)"
ODOO_LOGISTIK_TAX_RATE = 0.011


async def _odoo_find_tax_id(odoo, name: str) -> Optional[int]:
    """Cari account.tax by exact name. Best-effort — None kalau nggak ketemu/error."""
    try:
        tax_ids = await asyncio.to_thread(
            odoo.call, "account.tax", "search",
            [[["name", "=", name]]], {"limit": 1},
        )
        return tax_ids[0] if tax_ids else None
    except Exception as e:
        logger.warning(f"[odoo:tax:exception] name={name}: {e}")
        return None


async def _odoo_post_internal_note(odoo, sale_id: int, note: str) -> None:
    """Log `note` sebagai chatter internal (mail.mt_note) di sale.order, BUKAN di
    field `note`/Terms & Conditions bawaan Odoo — field itu ikut ke-print di
    quotation/invoice PDF yang dikirim ke customer. Chatter log cuma keliatan
    di backend Odoo. Best-effort, never raises."""
    try:
        await asyncio.to_thread(
            odoo.call, "sale.order", "message_post",
            [[sale_id]], {"body": note.replace("\n", "<br/>"), "subtype_xmlid": "mail.mt_note"},
        )
    except Exception as e:
        logger.warning(f"[odoo:note:exception] sale_id={sale_id}: {e}")


async def _odoo_vehicle_variant_product_id(odoo, vehicle_type: str) -> Optional[int]:
    """Cari (atau buat) product.product varian dari "Jasa Pengiriman Kendaraan"
    sesuai vehicle_type, pakai product attribute "JENIS KENDARAAN" yang sudah ada
    di Odoo (Penjualan > Konfigurasi > Atribut). Best-effort: kalau attribute/
    template belum ada atau salah satu langkah gagal, fallback ke produk generik
    (_odoo_service_product_id) — SO tetap ke-buat walau variant-nya gagal."""
    vt = (vehicle_type or "").strip()
    base_product_id = await _odoo_service_product_id(odoo)
    if not vt or not base_product_id:
        return base_product_id

    try:
        # 1. Attribute "JENIS KENDARAAN" (sudah ada, dibuat manual di Odoo).
        attr_ids = await asyncio.to_thread(
            odoo.call, "product.attribute", "search",
            [[["name", "=", ODOO_VEHICLE_ATTRIBUTE]]], {"limit": 1},
        )
        if not attr_ids:
            logger.warning(f"[odoo:variant] attribute '{ODOO_VEHICLE_ATTRIBUTE}' tidak ditemukan, fallback ke produk generik")
            return base_product_id
        attr_id = attr_ids[0]

        # 2. Cari/buat attribute value sesuai vehicle_type persis.
        val_ids = await asyncio.to_thread(
            odoo.call, "product.attribute.value", "search",
            [[["attribute_id", "=", attr_id], ["name", "=", vt]]], {"limit": 1},
        )
        if val_ids:
            val_id = val_ids[0]
        else:
            val_id = await asyncio.to_thread(
                odoo.call, "product.attribute.value", "create",
                [{"name": vt, "attribute_id": attr_id}],
            )
        if not val_id:
            return base_product_id

        # 3. Template dari produk dasar.
        prod_rows = await asyncio.to_thread(
            odoo.call, "product.product", "read", [[base_product_id]], {"fields": ["product_tmpl_id"]},
        )
        if not prod_rows or not prod_rows[0].get("product_tmpl_id"):
            return base_product_id
        tmpl_id = prod_rows[0]["product_tmpl_id"][0]

        # 4. Pastikan template punya attribute line "JENIS KENDARAAN" yang include value ini.
        line_ids = await asyncio.to_thread(
            odoo.call, "product.template.attribute.line", "search",
            [[["product_tmpl_id", "=", tmpl_id], ["attribute_id", "=", attr_id]]], {"limit": 1},
        )
        if line_ids:
            line_id = line_ids[0]
            line_rows = await asyncio.to_thread(
                odoo.call, "product.template.attribute.line", "read", [[line_id]], {"fields": ["value_ids"]},
            )
            current_values = (line_rows[0].get("value_ids") or []) if line_rows else []
            if val_id not in current_values:
                await asyncio.to_thread(
                    odoo.call, "product.template.attribute.line", "write",
                    [[line_id], {"value_ids": [(4, val_id)]}],
                )
        else:
            await asyncio.to_thread(
                odoo.call, "product.template.attribute.line", "create",
                [{"product_tmpl_id": tmpl_id, "attribute_id": attr_id, "value_ids": [(6, 0, [val_id])]}],
            )

        # 5. Cari product.product varian yang match kombinasi value ini (Odoo
        #    auto-generate variant begitu attribute line di-update di step 4).
        variant_ids = await asyncio.to_thread(
            odoo.call, "product.product", "search",
            [[["product_tmpl_id", "=", tmpl_id],
              ["product_template_attribute_value_ids.product_attribute_value_id", "=", val_id]]],
            {"limit": 1},
        )
        if variant_ids:
            return variant_ids[0]
        logger.warning(f"[odoo:variant] varian utk '{vt}' belum ke-generate Odoo, fallback ke produk dasar")
        return base_product_id
    except Exception as e:
        logger.warning(f"[odoo:variant:exception] vehicle_type={vt}: {e}")
        return base_product_id


def _odoo_line_desc(order: dict, order_id: str, trip_id: str) -> str:
    """Build a tight, one-line order-line description — cuma detail unit
    kendaraan. Route/Pickup/Ref/Catatan customer udah ada di catatan internal
    SO (lihat `note` di _odoo_sync_order), jadi nggak diulang di kolom produk
    biar nggak boros (dan placeholder kosong kayak "-" nggak ikut ke-print)."""
    def clean(v):
        v = str(v or "").strip()
        return v if v and v not in ("-", "--", "—") else ""

    nopol = clean(order.get("nopol"))
    warna = clean(order.get("warna"))
    tahun = clean(order.get("tahun"))
    rangka = clean(order.get("no_rangka"))
    veh = []
    if nopol:  veh.append(f"Nopol {nopol}")
    if warna:  veh.append(warna)
    if tahun:  veh.append(f"Th {tahun}")
    if rangka: veh.append(f"Rangka {rangka}")
    return " · ".join(veh) if veh else (order.get("vehicle_type") or "Kendaraan")


async def _odoo_sync_order(
    order_id: str, trip_id: str, order: dict, price: float = 0.0,
    tax_mode: str = "logistik", price_includes_tax: bool = False,
) -> dict:
    """Best-effort real Odoo XML-RPC sync.
    - Find/creates res.partner (customer) with address from the order.
    - Creates sale.order linked to partner with origin=order_id AND a real order
      line (service product + route/vehicle description + price).
    - Idempotent: reuses existing sale.order for this origin; if that SO has no
      lines yet, backfills one so old empty SOs get fixed on re-click.
    - tax_mode: "logistik" (default, pakai PPn Logistik 1.1%) atau "no_tax"
      (baris tanpa pajak sama sekali — dipakai kadang buat pengiriman fretail).
    - price_includes_tax: kalau True, `price` dianggap harga jual sudah termasuk
      PPN, jadi price_unit yang dikirim ke Odoo di-back-calculate supaya total
      SO (setelah Odoo hitung pajak) tetep sama dengan `price` yang diinput.
    Returns {"ok": bool, "sale_id": int|None, "partner_id": int|None, "error": str|None}.
    No-op when OdooClient.enabled is False. Never raises."""
    odoo = OdooClient()
    if not odoo.enabled:
        logger.info(f"[odoo:sync_order:skip] order_id={order_id} (env not configured)")
        return {"ok": False, "sale_id": None, "partner_id": None, "error": "Odoo env not configured"}

    if not odoo.authenticate():
        logger.warning(f"[odoo:sync_order:auth_fail] order_id={order_id}")
        return {"ok": False, "sale_id": None, "partner_id": None, "error": "Gagal autentikasi ke Odoo (cek ODOO_DB/USER/KEY)"}

    try:
        product_id = await _odoo_vehicle_variant_product_id(odoo, order.get("vehicle_type"))
        line_desc = _odoo_line_desc(order, order_id, trip_id)

        unit_price = float(price or 0)
        tax_ids: Optional[List[int]] = None
        if tax_mode == "no_tax":
            tax_ids = []
        else:
            logistik_tax_id = await _odoo_find_tax_id(odoo, ODOO_LOGISTIK_TAX_NAME)
            if logistik_tax_id:
                tax_ids = [logistik_tax_id]
            if price_includes_tax and unit_price:
                unit_price = unit_price / (1 + ODOO_LOGISTIK_TAX_RATE)

        def _build_line(force_tax: bool = True):
            vals = {"name": line_desc, "product_uom_qty": 1, "price_unit": unit_price}
            if product_id:
                vals["product_id"] = product_id
            if force_tax and tax_ids is not None:
                vals["tax_id"] = [(6, 0, tax_ids)]
            return [(0, 0, vals)]

        # NB: sale.order punya 1 field `note` doang, dan itu sebenarnya field
        # "Terms & Conditions" yang IKUT KE-PRINT di quotation/invoice PDF customer
        # -- bukan internal-only. Jadi info operasional (route/pickup/ref/catatan)
        # nggak boleh taruh di situ; dipost sebagai chatter log note (mail.mt_note)
        # lewat _odoo_post_internal_note, yang cuma keliatan di backend Odoo.
        note = (
            f"Order: {order_id} | Trip: {trip_id}\n"
            f"Route: {order.get('asal_kota','')} → {order.get('tujuan_kota','')}\n"
            f"Vehicle: {order.get('vehicle_type','')} {order.get('nopol','')}\n"
            f"Pickup: {order.get('pickup_date','')} {order.get('pickup_time','')}\n"
            f"Catatan: {order.get('catatan','')}"
        )

        # 0. Idempotency — reuse existing sale.order for this origin if present.
        existing = await asyncio.to_thread(
            odoo.call, "sale.order", "search",
            [[["origin", "=", order_id]]], {"limit": 1},
        )
        if existing:
            sale_id = existing[0]
            # Backfill a line if the existing SO is empty (fixes old empty SOs).
            rows = await asyncio.to_thread(
                odoo.call, "sale.order", "read", [[sale_id]], {"fields": ["order_line"]},
            )
            has_lines = bool(rows and rows[0].get("order_line"))
            if not has_lines:
                wrote = await asyncio.to_thread(
                    odoo.call, "sale.order", "write", [[sale_id], {"order_line": _build_line()}],
                )
                if not wrote and tax_ids is not None:
                    # Kemungkinan tax record beda company/incompatible — retry tanpa override tax.
                    logger.warning(f"[odoo:sync_order:backfill_line_tax_retry] order={order_id} sale={sale_id}")
                    await asyncio.to_thread(
                        odoo.call, "sale.order", "write", [[sale_id], {"order_line": _build_line(force_tax=False)}],
                    )
                await _odoo_post_internal_note(odoo, sale_id, note)
                logger.info(f"[odoo:sync_order:backfill_line] order={order_id} sale={sale_id}")
            logger.info(f"[odoo:sync_order:reuse] order={order_id} sale={sale_id}")
            await db.orders.update_one(
                {"order_id": order_id},
                {"$set": {"odoo.sale_order_id": sale_id, "odoo.ts": datetime.now(timezone.utc).isoformat()}},
            )
            return {"ok": True, "sale_id": sale_id, "partner_id": None, "error": None}

        # 1. Find or create partner (with address from order).
        partner_name = (order.get("customer_nama") or "").strip() or f"Customer {order_id}"
        partner_hp = (order.get("customer_hp") or "").strip()
        partner_email = (order.get("customer_email") or "").strip()
        partner_street = (order.get("tujuan_alamat") or order.get("asal_alamat") or "").strip()
        partner_city = (order.get("tujuan_kota") or "").strip()

        partner_ids = await asyncio.to_thread(
            odoo.call, "res.partner", "search",
            [[["name", "=", partner_name]]], {"limit": 1},
        )
        if partner_ids:
            partner_id = partner_ids[0]
        else:
            partner_id = await asyncio.to_thread(
                odoo.call, "res.partner", "create",
                [{
                    "name": partner_name,
                    "phone": partner_hp or False,
                    "email": partner_email or False,
                    "street": partner_street or False,
                    "city": partner_city or False,
                    "customer_rank": 1,
                }],
            )
        if not partner_id:
            logger.warning(f"[odoo:sync_order:partner_fail] order_id={order_id}")
            return {"ok": False, "sale_id": None, "partner_id": None, "error": "Gagal membuat customer di Odoo"}

        # 2. Create sale.order WITH a real order line.
        sale_id = await asyncio.to_thread(
            odoo.call, "sale.order", "create",
            [{
                "partner_id": partner_id,
                "origin": order_id,
                "client_order_ref": trip_id,
                "order_line": _build_line(),
            }],
        )
        if not sale_id and tax_ids is not None:
            # Create gagal, kemungkinan tax record incompatible (beda company/dll).
            # Retry sekali tanpa override tax_id (ikut default pajak produk) biar
            # SO tetep ke-buat walau fitur tax-nya nggak jalan.
            logger.warning(f"[odoo:sync_order:create_tax_retry] order_id={order_id}")
            sale_id = await asyncio.to_thread(
                odoo.call, "sale.order", "create",
                [{
                    "partner_id": partner_id,
                    "origin": order_id,
                    "client_order_ref": trip_id,
                    "order_line": _build_line(force_tax=False),
                }],
            )
        if sale_id:
            logger.info(f"[odoo:sync_order:ok] order={order_id} trip={trip_id} partner={partner_id} sale={sale_id}")
            await _odoo_post_internal_note(odoo, sale_id, note)
            await db.orders.update_one(
                {"order_id": order_id},
                {"$set": {
                    "odoo": {"partner_id": partner_id, "sale_order_id": sale_id, "ts": datetime.now(timezone.utc).isoformat()},
                }},
            )
            return {"ok": True, "sale_id": sale_id, "partner_id": partner_id, "error": None}
        else:
            logger.warning(f"[odoo:sync_order:sale_fail] order_id={order_id}")
            return {"ok": False, "sale_id": None, "partner_id": partner_id, "error": "Gagal membuat sale.order di Odoo"}
    except Exception as e:
        logger.warning(f"[odoo:sync_order:exception] order_id={order_id}: {e}")
        return {"ok": False, "sale_id": None, "partner_id": None, "error": str(e)}


async def _odoo_confirm_invoice(trip_id: str, trip: dict) -> None:
    """Trip selesai (BASTK + Resi uploaded) → confirm sale.order → auto-create invoice di Odoo.
    Best-effort, never raises."""
    odoo = OdooClient()
    if not odoo.enabled:
        return
    try:
        order = await db.orders.find_one({"trip_id": trip_id})
        if not order:
            logger.info(f"[odoo:invoice:skip] no order linked to trip {trip_id}")
            return
        odoo_meta = order.get("odoo") or {}
        sale_id = odoo_meta.get("sale_order_id")
        if not sale_id:
            logger.info(f"[odoo:invoice:skip] no sale_order_id on order {order.get('order_id')}")
            return

        # Confirm the sale order (quotation → sales order)
        confirmed = await asyncio.to_thread(
            odoo.call, "sale.order", "action_confirm", [[sale_id]],
        )
        logger.info(f"[odoo:invoice:confirmed] sale_id={sale_id} trip={trip_id} result={confirmed}")

        # Create invoice from the confirmed SO
        invoice_ids = await asyncio.to_thread(
            odoo.call, "sale.order", "action_invoice_create", [[sale_id]], {"final": False},
        )
        if invoice_ids:
            logger.info(f"[odoo:invoice:created] invoice_ids={invoice_ids} sale_id={sale_id}")
            await db.orders.update_one(
                {"trip_id": trip_id},
                {"$set": {"odoo.invoice_ids": invoice_ids, "odoo.invoice_ts": datetime.now(timezone.utc).isoformat()}},
            )
        else:
            logger.info(f"[odoo:invoice:no_lines] sale_id={sale_id} — SO has no lines, skip invoice creation")
    except Exception as e:
        logger.warning(f"[odoo:invoice:exception] trip={trip_id}: {e}")


async def _odoo_log_expense(trip_id: str, trip: dict, tahap: int) -> None:
    """Pencairan uang jalan driver → catat sebagai hr.expense di Odoo (Pengeluaran).
    Best-effort, never raises."""
    odoo = OdooClient()
    if not odoo.enabled:
        return
    try:
        amount_field = {1: "t1", 2: "t2", 3: "t3"}[tahap]
        bonus = trip.get("bonus_kerajinan", 0) if tahap == 3 else 0
        amount = (trip.get(amount_field) or 0) + bonus
        if amount <= 0:
            return

        driver_name = (trip.get("nama_driver") or "").strip() or f"Driver {trip_id}"
        nopol = trip.get("nopol", "")
        label_tahap = {1: "Tahap 1 (Awal)", 2: "Tahap 2 (Tengah)", 3: "Tahap 3 (Selesai)"}[tahap]

        # Find or create employee record for this driver
        emp_ids = await asyncio.to_thread(
            odoo.call, "hr.employee", "search",
            [[["name", "=", driver_name]]], {"limit": 1},
        )
        if emp_ids:
            emp_id = emp_ids[0]
        else:
            emp_id = await asyncio.to_thread(
                odoo.call, "hr.employee", "create",
                [{"name": driver_name, "job_title": "Driver"}],
            )

        if not emp_id:
            logger.warning(f"[odoo:expense:emp_fail] driver={driver_name}")
            return

        # Find generic expense product "Uang Jalan Driver"
        prod_ids = await asyncio.to_thread(
            odoo.call, "product.product", "search",
            [[["name", "ilike", "Uang Jalan"]]], {"limit": 1},
        )
        product_id = prod_ids[0] if prod_ids else False

        expense_vals = {
            "name": f"Uang Jalan {label_tahap} — {nopol} ({trip_id})",
            "employee_id": emp_id,
            "total_amount": amount,
            "quantity": 1.0,
            "date": datetime.now(timezone.utc).strftime("%Y-%m-%d"),
            "description": f"Trip: {trip_id} | Nopol: {nopol} | Driver: {driver_name} | {label_tahap}",
        }
        if product_id:
            expense_vals["product_id"] = product_id

        expense_id = await asyncio.to_thread(
            odoo.call, "hr.expense", "create", [expense_vals],
        )
        if expense_id:
            logger.info(f"[odoo:expense:ok] expense_id={expense_id} trip={trip_id} tahap={tahap} amount={amount}")
            await db.trips.update_one(
                {"trip_id": trip_id},
                {"$set": {f"odoo_synced.expense_{tahap}": expense_id}},
            )
        else:
            logger.warning(f"[odoo:expense:fail] trip={trip_id} tahap={tahap}")
    except Exception as e:
        logger.warning(f"[odoo:expense:exception] trip={trip_id} tahap={tahap}: {e}")


# ---------- Admin Mini-Dashboard (v2.6d, PIN-gated) ----------
VALID_ORDER_STATUS = {"NEW", "DISPATCHED", "ON_TRIP", "DELIVERED", "CANCELLED"}


class AdminAuthBody(BaseModel):
    pin: str


@api_router.post("/admin/auth")
async def admin_auth(
    request: Request,
    body: AdminAuthBody,
    authorization: Optional[str] = Header(default=None, alias="Authorization"),
):
    """Validasi masuk admin: token akun ATAU PIN. Mode terbuka (ADMIN_LOCK tidak aktif)
    tetap langsung ok, kecuali saklar 'wajib login akun' aktif."""
    if authorization and authorization.lower().startswith("bearer "):
        u = await app_users.verify_token(db, authorization[7:].strip())
        if u:
            return {"ok": True, "open": False, "user": app_users.public_user(u)}
    if _pin_matches(body.pin):
        return {"ok": True, "open": False, "user": None}
    if await app_users.get_enforce(db):
        raise HTTPException(401, "Silakan masuk dengan akun atau PIN admin")
    if not _admin_locked():
        return {"ok": True, "open": True, "user": None}  # tanpa password
    if not (os.environ.get("ADMIN_PIN") or "").strip():
        return {"ok": True, "open": True, "user": None}
    raise HTTPException(401, "Invalid PIN")


_HEIC_URL_RE = re.compile(r"\.hei[cf](\?|$)", re.I)


async def _migrate_entry_if_heic(trip_id: str, sub: str, entry: dict) -> bool:
    """entry punya key 'url'. Kalau url-nya HEIC/HEIF -> download, convert ke JPEG,
    upload ulang, dan entry['url'] diganti in-place. Return True kalau berubah."""
    url = (entry or {}).get("url") or ""
    if not _HEIC_URL_RE.search(url):
        return False
    try:
        data = _fetch_upload_bytes(url)
        jpg = _convert_heic_bytes(data)
        entry["url"] = _store_bytes(trip_id, sub, jpg, ".jpg", "image/jpeg")
        return True
    except Exception as e:
        logger.warning(f"[heic-migrate] gagal convert {trip_id}/{sub}: {e}")
        return False


@api_router.post("/admin/migrate-heic", dependencies=[Depends(require_admin_pin)])
async def migrate_heic_photos(trip_id: Optional[str] = Query(None)):
    """One-time perbaikan: scan foto yang sudah kadung tersimpan sebagai HEIC
    (sebelum konversi otomatis ada) dan convert jadi JPEG in-place. Idempotent -
    aman dipanggil berkali-kali, cuma foto yang masih HEIC yang diproses."""
    query = {"trip_id": trip_id} if trip_id else {}
    trips = await db.trips.find(query).to_list(length=None)
    updated_trips = []

    for trip in trips:
        tid = trip["trip_id"]
        changed = False

        initial = trip.get("initial_photos") or {}
        for slot, entry in initial.items():
            if isinstance(entry, dict) and await _migrate_entry_if_heic(tid, f"initial/{slot}", entry):
                changed = True

        daily = trip.get("daily_checkpoints") or []
        for entry in daily:
            if await _migrate_entry_if_heic(tid, "daily", entry):
                changed = True

        handover = trip.get("handover") or {}
        for entry in (handover.get("bastk") or []):
            if await _migrate_entry_if_heic(tid, "handover/bastk", entry):
                changed = True
        if handover.get("resi") and await _migrate_entry_if_heic(tid, "handover/resi", handover["resi"]):
            changed = True

        album = trip.get("album") or {}
        for stage, entries in album.items():
            for entry in (entries or []):
                if await _migrate_entry_if_heic(tid, f"album/{stage}", entry):
                    changed = True

        if changed:
            await db.trips.update_one({"trip_id": tid}, {"$set": {
                "initial_photos": initial,
                "daily_checkpoints": daily,
                "handover": handover,
                "album": album,
                "updated_at": datetime.now(timezone.utc).isoformat(),
            }})
            updated_trips.append(tid)

    return {"trips_scanned": len(trips), "trips_fixed": updated_trips, "count": len(updated_trips)}


@api_router.get("/admin/stats", dependencies=[Depends(require_admin_pin)])
async def admin_stats():
    """Counts by status. Used for dashboard chip badges."""
    counts = {s: 0 for s in VALID_ORDER_STATUS}
    pipeline = [{"$group": {"_id": "$status", "n": {"$sum": 1}}}]
    async for d in db.orders.aggregate(pipeline):
        s = (d.get("_id") or "").upper()
        if s in counts:
            counts[s] = d["n"]
    total = sum(counts.values())
    trips_total = await db.trips.count_documents({})
    return {"total": total, "by_status": counts, "trips_total": trips_total}


@api_router.get("/admin/orders", dependencies=[Depends(require_admin_pin)])
async def admin_list_orders(
    limit: int = 100,
    status: Optional[str] = None,
    q: Optional[str] = None,
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
    entity_id: Optional[str] = None,
    tagih: Optional[str] = None,
):
    """Search + filter list for admin dashboard.
    - tagih: "belum_tagih" (masih ada unit yang belum masuk invoice Histori Dokumen) atau "selesai" (semua unit sudah ditagih).
    - status: filter by single status (or empty = all)
    - q: case-insensitive search in customer_nama, customer_hp, asal_kota, tujuan_kota, nopol, order_id
    - date_from / date_to: YYYY-MM-DD (inclusive), filter on created_at
    - entity_id: PT/CV (pt-alyssa/cv-alyssa-trans), atau "none" = belum diisi
    Returns newest-first up to limit (clamped 1..500)."""
    filt = _admin_orders_filter(status, q, date_from, date_to)
    if entity_id:
        e = entity_id.strip()
        if e == "none":
            filt["entity_id"] = {"$in": [None, ""]}
        elif e in DOC_ENTITIES_VALID:
            filt["entity_id"] = e
    tagih = (tagih or "").strip().lower()
    if tagih not in ("belum_tagih", "selesai"):
        tagih = ""
    n = max(1, min(500, limit))
    invoices = [d async for d in db.doc_history.find({"jenis": "invoice"}, {"_id": 0, "jenis": 1, "order_ids": 1, "lines": 1}).allow_disk_use(True)]
    cur = db.orders.find(filt).sort("created_at", -1)
    if not tagih:
        cur = cur.limit(n)
    rows = []
    async for d in cur:
        d.pop("_id", None)
        rows.append(d)
    peta = belum_tagih.detail_status(rows, invoices)
    items = []
    for d in rows:
        det = peta.get(d.get("order_id")) or {}
        d["tagih_status"] = det.get("status", "")
        d["tagih_pernah_dicetak"] = bool(det.get("pernah_dicetak"))
        d["tagih_invoice"] = det.get("invoice", [])
        d["tagih_petunjuk_rangka"] = bool(det.get("petunjuk_rangka"))
        if tagih and d["tagih_status"] != tagih:
            continue
        d = await _ensure_order_units(d)
        d["unit_summary"] = _order_unit_summary(d)
        items.append(d)
        if len(items) >= n:
            break
    return {"count": len(items), "items": items}


@api_router.get("/admin/deal-prices", dependencies=[Depends(require_admin_pin)])
async def admin_deal_prices():
    """Peta order_id -> { price, units }. price = harga deal customer yang
    tersimpan (trip.finance.invoice_total); units = jumlah unit di PO. Dipakai
    frontend buat auto-isi harga pas 'Tarik dari Order' (Invoice Gabungan &
    Selisih Harga) tanpa ketik manual — cuma auto buat PO 1 unit biar akurat
    (PO multi-unit invoice_total-nya total, jadi dibiarkan kosong)."""
    price_by_order = {}
    async for t in db.trips.find({}, {"_id": 0, "order_id": 1, "finance": 1}):
        oid = t.get("order_id")
        if oid:
            price_by_order[oid] = int((t.get("finance") or {}).get("invoice_total") or 0)
    out = {}
    async for o in db.orders.find({}, {"_id": 0, "order_id": 1, "units": 1}):
        oid = o.get("order_id")
        if not oid:
            continue
        units = o.get("units") or []
        out[oid] = {"price": price_by_order.get(oid, 0), "units": (len(units) if units else 1)}
    return {"prices": out}


class DuplikatPoBody(BaseModel):
    items: List[dict]
    customer_nama: str


class KilatUnit(BaseModel):
    vehicle_type: str = ""
    tipe_model: str = ""
    nopol: str = ""
    no_rangka: str = ""
    warna: str = ""


class KilatBody(BaseModel):
    kunci: str                       # id unik dari layar: Enter dobel / kirim ulang tidak membuat PO kedua
    customer_nama: str
    customer_hp: str = ""
    asal_kota: str
    tujuan_kota: str
    units: List[KilatUnit]
    tetap_simpan: bool = False       # sudah melihat peringatan nopol / rangka kembar


class KilatBatalBody(BaseModel):
    kunci: str


@api_router.get("/admin/belum-beres", dependencies=[Depends(require_admin_pin)])
async def belum_beres(hari: int = 90):
    """Antrean kerja: belum diinvoice, belum dibayar, HPP belum diisi. Hanya baca."""
    inv = [x async for x in db.doc_history.find({"jenis": "invoice"}, {"_id": 0, "jenis": 1, **buku_besar.INVOICE})]
    od = [x async for x in db.orders.find({"status": {"$ne": "CANCELLED"}}, {"_id": 0, "order_id": 1, "trip_id": 1, "status": 1, "created_at": 1, "customer_nama": 1, "asal_kota": 1, "tujuan_kota": 1,
                                                                             "nopol": 1, "no_rangka": 1, "vehicle_type": 1, "units": 1})]
    sup = [x async for x in db.supplier_profiles.find(_SUP_AKTIF, {"_id": 0, "jobs.order_id": 1, "jobs.nopol": 1, "jobs.no_rangka": 1})]
    return cepat.belum_beres(od, inv, sup, today_wib(), max(7, min(730, hari)))


@api_router.get("/admin/orders/{order_id}/saran-invoice", dependencies=[Depends(require_admin_pin)])
async def saran_invoice(order_id: str):
    """Harga dan setelan pajak terakhir pelanggan ini untuk rute yang sama. Hanya saran; tetap bisa diubah sebelum disimpan."""
    o = await db.orders.find_one({"order_id": order_id}, {"_id": 0})
    if not o:
        raise HTTPException(404, "Pesanan tidak ditemukan")
    inv = [x async for x in db.doc_history.find({"jenis": "invoice"}, {"_id": 0, **buku_besar.INVOICE})]
    pnw = [x async for x in db.doc_history.find({"jenis": "penawaran"}, {"_id": 0, "customer": 1, "no_dokumen": 1, "created_at": 1, "units": 1}).sort("created_at", -1).limit(400)]
    k = cepat.name_key(o.get("customer_nama") or "")
    riwayat = []
    async for p in db.pelanggan_profiles.find({}, {"_id": 0, "nama_pt": 1, "harga_history": 1}):
        if k and cepat.name_key(p.get("nama_pt") or "") == k:
            riwayat += p.get("harga_history") or []
    return cepat.saran_invoice(o, inv, pnw, riwayat)


@api_router.get("/admin/orders/kilat-saran", dependencies=[Depends(require_admin_pin)])
async def kilat_saran():
    orders = [o async for o in db.orders.find({}, {"_id": 0, "status": 1, "customer_nama": 1, "customer_hp": 1, "asal_kota": 1, "tujuan_kota": 1, "vehicle_type": 1, "nopol": 1, "no_rangka": 1, "warna": 1, **{f"units.{f}": 1 for f in input_kilat.F_UNIT}}).sort("created_at", -1)]
    contacts = [c async for c in db.contacts.find({"jenis": "pelanggan"}, {"_id": 0, "nama": 1, "no_hp": 1})]
    return input_kilat.saran(orders, contacts)


@api_router.post("/admin/orders/kilat", dependencies=[Depends(require_admin_pin)])
async def kilat_simpan(body: KilatBody):
    """Input Kilat: 1 unit = 1 PO (aturan yang sama dengan form pelanggan), tanpa WhatsApp ke pelanggan."""
    kunci = body.kunci.strip()[:60]
    isi = {"customer_nama": input_kilat.rapi(body.customer_nama, 120), "customer_hp": input_kilat.rapi(body.customer_hp, 30),
           "asal_kota": input_kilat.rapi(body.asal_kota, 80).upper(), "tujuan_kota": input_kilat.rapi(body.tujuan_kota, 80).upper()}
    if not kunci or not all(isi[k] for k in ("customer_nama", "asal_kota", "tujuan_kota")):
        raise HTTPException(400, "Pelanggan, kota asal, dan kota tujuan wajib diisi")
    if not 1 <= len(body.units) <= UNIT_MAX_PER_ORDER:
        raise HTTPException(400, f"Isi 1 sampai {UNIT_MAX_PER_ORDER} unit sekali simpan")
    valid = await _all_valid_vehicle_types()
    now = datetime.now(timezone.utc).isoformat()
    units = []
    for u in body.units:
        if u.vehicle_type and u.vehicle_type not in valid:
            raise HTTPException(400, f"Tipe kendaraan tidak dikenal: {u.vehicle_type}")
        n = _new_unit(u.dict(), now)
        if not any(n[k] for k in ("vehicle_type", "tipe_model", "nopol", "no_rangka")):
            raise HTTPException(400, "Ada unit yang kosong")
        units.append(n)
    sudah = [o["order_id"] async for o in db.orders.find({"kilat_kunci": kunci}, {"_id": 0, "order_id": 1}).sort("kilat_urut", 1)]
    if sudah:
        return {"order_ids": sudah, "customer_nama": isi["customer_nama"], "sudah_ada": True}
    if not body.tetap_simpan:
        lain = [o async for o in db.orders.find({"status": {"$nin": list(input_kilat.SELESAI)}}, {"_id": 0, "order_id": 1, "status": 1, "customer_nama": 1, "nopol": 1, "no_rangka": 1, "units.nopol": 1, "units.no_rangka": 1})]
        kembar = input_kilat.cari_kembar(units, lain)
        if kembar:
            raise HTTPException(409, {"kembar": kembar[:10]})
    try:
        nama = customer_name.resolve(isi["customer_nama"], await _master_customer_names())[:120] or isi["customer_nama"]
        if nama != isi["customer_nama"]:
            isi["customer_nama_input"], isi["customer_nama"] = isi["customer_nama"], nama
    except Exception as e:
        logger.warning(f"[customer_name] gagal merapikan input kilat: {e}")
    # order_id dibentuk dari kunci, dan _id = order_id: dua permintaan yang tiba bersamaan tidak bisa membuat PO dobel.
    docs = [input_kilat.dokumen(isi, u, f"ORD-{uuid.uuid5(uuid.NAMESPACE_URL, f'{kunci}/{i}').hex[:10].upper()}", kunci, i, now) for i, u in enumerate(units)]
    for d in docs:
        await db.orders.update_one({"_id": d["order_id"]}, {"$setOnInsert": d}, upsert=True)
    for d in docs:
        await notify_odoo("order.created", {"order_id": d["order_id"], "customer": {"nama": d["customer_nama"], "hp": d["customer_hp"], "email": ""},
                                            "vehicle": {"type": d["vehicle_type"], "nopol": d["nopol"]}, "route": f'{d["asal_kota"]} → {d["tujuan_kota"]}', "pickup": {"date": "", "time": ""}})
    return {"order_ids": [d["order_id"] for d in docs], "customer_nama": isi["customer_nama"], "sudah_ada": False}


@api_router.post("/admin/orders/kilat/batal", dependencies=[Depends(require_admin_pin)])
async def kilat_batal(body: KilatBatalBody):
    """Batalkan PO yang baru dibuat lewat Input Kilat: status jadi Dibatalkan (tidak dihapus). PO yang sudah diproses tidak disentuh."""
    r = await db.orders.update_many({"kilat_kunci": body.kunci, "sumber": input_kilat.SUMBER, "status": "NEW", "trip_id": None, "units.status_invoice": UNIT_STATUS_INVOICE_DEFAULT},
                                    {"$set": {"status": "CANCELLED", "updated_at": datetime.now(timezone.utc).isoformat()}})
    if not r.modified_count:
        raise HTTPException(409, "PO ini sudah diproses atau sudah dibatalkan")
    return {"dibatalkan": r.modified_count}


@api_router.post("/admin/orders/duplikat", dependencies=[Depends(require_admin_pin)])
async def duplikat_po(body: DuplikatPoBody):
    """Salin PO (unit yang dicentang) ke pelanggan lain, mis. satu pengiriman ditagih ke dua PT dengan harga berbeda.
    Salinan muncul di Admin PO sebagai PO baru (tanpa trip/driver, tanpa WhatsApp ke pelanggan, status unit direset).
    PO asal tidak diubah dan tidak ada harga/keuangan yang disentuh: harga diisi saat membuat Invoice."""
    nama = " ".join((body.customer_nama or "").split())[:120]
    if not nama:
        raise HTTPException(400, "Nama pelanggan tujuan wajib diisi")
    grup = po_duplikat.kelompokkan(body.items)
    if not grup:
        raise HTTPException(400, "Tidak ada unit")
    if sum(max(1, len(v)) for v in grup.values()) > 300:
        raise HTTPException(400, "Maksimal 300 unit sekali duplikat")
    try:
        nama = customer_name.resolve(nama, await _master_customer_names())[:120] or nama
    except Exception as e:
        logger.warning(f"[customer_name] gagal merapikan duplikat '{nama}': {e}")
    asal = {o["order_id"]: o async for o in db.orders.find({"order_id": {"$in": list(grup)}}, {"_id": 0})}
    hilang = [oid for oid in grup if oid not in asal]
    if hilang:
        raise HTTPException(404, f"PO tidak ditemukan: {', '.join(hilang[:5])}")
    now = datetime.now(timezone.utc).isoformat()
    baru = []
    for oid, uids in grup.items():
        doc = po_duplikat.bangun_salinan(asal[oid], set(uids), nama, f"ORD-{uuid.uuid4().hex[:10].upper()}", _gen_unit_id, now,
                                         UNIT_STATUS_PERJALANAN_DEFAULT, UNIT_STATUS_INVOICE_DEFAULT)
        if doc:
            baru.append(doc)
    if not baru:
        raise HTTPException(400, "Unit yang dipilih tidak ditemukan di PO")
    for d in baru:
        await db.orders.insert_one(dict(d))
    return {"ok": True, "customer_nama": nama, "dibuat": len(baru), "unit": sum(len(d["units"]) for d in baru), "order_ids": [d["order_id"] for d in baru]}


@api_router.post("/admin/konfirmasi-harga/xlsx", dependencies=[Depends(require_admin_pin)])
async def konfirmasi_harga_xlsx(body: dict = Body(...)):
    """Excel Konfirmasi Harga untuk unit PO yang dicentang: NO | NO POL | HARGA DEAL | HARGA INVOICE | SELISIH.
    Hanya membaca (PO, trip, Histori Dokumen); tidak mengubah apa pun."""
    items = [i for i in (body.get("items") or []) if isinstance(i, dict) and i.get("order_id")][:500]
    if not items:
        raise HTTPException(400, "Tidak ada unit")
    oids = sorted({str(i["order_id"]) for i in items})
    orders = {o["order_id"]: o async for o in db.orders.find({"order_id": {"$in": oids}}, {"_id": 0})}
    deal = {}
    async for t in db.trips.find({"order_id": {"$in": oids}}, {"_id": 0, "order_id": 1, "finance": 1}):
        deal[t.get("order_id")] = int((t.get("finance") or {}).get("invoice_total") or 0)
    invoices = [d async for d in db.doc_history.find({"jenis": "invoice"}, {"_id": 0, "no_dokumen": 1, "order_ids": 1, "lines": 1}).allow_disk_use(True)]
    baris = konfirmasi_harga.hitung(items, orders, deal, invoices)
    judul = str(body.get("judul") or "Konfirmasi Harga")[:120]
    xl = konfirmasi_harga.ke_xlsx(baris, judul)
    return Response(xl, media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    headers={"Content-Disposition": 'attachment; filename="konfirmasi-harga.xlsx"'})


class DocSeqBody(BaseModel):
    type: str = "doc"
    periode: str = ""     # "YYYY-MM" -> urutan mulai 1 lagi tiap bulan
    pelanggan: str = ""   # dengan periode: urutan dihitung SENDIRI-SENDIRI per pelanggan


def _norm_pelanggan(nama: str) -> str:
    """Kunci pelanggan: huruf besar, tanpa tanda baca, tanpa awalan badan usaha (PT/CV/UD)."""
    t = re.sub(r"[^A-Z0-9]+", " ", str(nama or "").upper()).split()
    while t and t[0] in ("PT", "CV", "UD"):
        t = t[1:]
    return " ".join(t)[:80]


@api_router.post("/doc-seq")
async def next_doc_seq(body: DocSeqBody):
    """Nomor urut dokumen (invoice/penawaran) yang auto-naik & tersimpan.
    Counter per-tipe di db.doc_counters, di-$inc atomik. Tanpa PIN karena
    cuma mengeluarkan angka urut (bukan data), dipakai dari halaman admin.
    Dengan `periode`: counter terpisah per bulan dan per pelanggan. Urutan tidak pernah
    lebih kecil dari invoice pelanggan itu yang sudah tercatat di bulan yang sama."""
    t = (body.type or "doc").strip().lower()[:20] or "doc"
    per = (body.periode or "").strip()
    if per and not re.fullmatch(r"\d{4}-(0[1-9]|1[0-2])", per):
        raise HTTPException(400, "periode harus berformat YYYY-MM")
    if not per:   # counter lama (tidak pernah reset)
        await db.doc_counters.update_one({"_id": t}, {"$inc": {"seq": 1}}, upsert=True)
        doc = await db.doc_counters.find_one({"_id": t})
        return {"type": t, "periode": "", "seq": int((doc or {}).get("seq") or 1)}
    pel = _norm_pelanggan(body.pelanggan)
    kunci = f"{t}:{per}:{pel}"
    ada = 0
    if t == "invoice":
        yy, mm = per.split("-")
        rx = re.compile(rf"^INV(\d{{2,3}})_\d{{2}}{mm}{yy}_{yy}$")
        async for d in db.doc_history.find({"jenis": "invoice", "no_dokumen": {"$regex": rx.pattern}},
                                           {"_id": 0, "no_dokumen": 1, "customer": 1}).allow_disk_use(True):
            if _norm_pelanggan(d.get("customer")) == pel:
                m = rx.match(d.get("no_dokumen") or "")
                if m:
                    ada = max(ada, int(m.group(1)))
    await db.doc_counters.update_one({"_id": kunci}, {"$max": {"seq": ada}}, upsert=True)
    await db.doc_counters.update_one({"_id": kunci}, {"$inc": {"seq": 1}})
    doc = await db.doc_counters.find_one({"_id": kunci})
    return {"type": t, "periode": per, "pelanggan": pel, "seq": int((doc or {}).get("seq") or 1)}


def _admin_orders_filter(
    status: Optional[str],
    q: Optional[str],
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
) -> dict:
    """Shared filter builder for /admin/orders and /admin/orders/export.csv.
    date_from/date_to: 'YYYY-MM-DD' inclusive. created_at stored as ISO string (UTC) — string compare safe because lexicographic == chronological for ISO 8601.
    """
    filt: dict = {}
    if status:
        s = status.strip().upper()
        if s and s in VALID_ORDER_STATUS:
            filt["status"] = s
    if q:
        qs = q.strip()
        if qs:
            import re as _re
            rx = _re.compile(_re.escape(qs), _re.IGNORECASE)
            filt["$or"] = [
                {"customer_nama": rx},
                {"customer_hp": rx},
                {"asal_kota": rx},
                {"tujuan_kota": rx},
                {"nopol": rx},
                {"no_rangka": rx},
                {"order_id": rx},
                # 1 unit = 1 PO: nopol/rangka sering ada di dalam units[], bukan top-level
                {"units.nopol": rx},
                {"units.no_rangka": rx},
            ]
    # Date range — created_at is ISO UTC; filter via lexicographic compare (chronological for ISO 8601)
    date_q: dict = {}
    if date_from:
        df = date_from.strip()[:10]
        if len(df) == 10:
            date_q["$gte"] = df + "T00:00:00"
    if date_to:
        dt = date_to.strip()[:10]
        if len(dt) == 10:
            # Inclusive end-of-day
            date_q["$lt"] = dt + "T23:59:59.999"
    if date_q:
        filt["created_at"] = date_q
    return filt


@api_router.get("/admin/orders/export.csv", dependencies=[Depends(require_admin_pin)])
async def admin_export_csv(
    status: Optional[str] = None,
    q: Optional[str] = None,
    limit: int = 5000,
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
):
    """Export filtered orders to UTF-8 CSV (Excel-compatible, BOM prefixed).
    Columns: Order ID, Tanggal, Customer, HP, Driver, Nomor Polisi, Asal, Tujuan, Status, Harga (UJ), Trip ID.
    Harga is sourced from linked trip.uj when available (set during convert).
    Supports same filters as /admin/orders: status, q, date_from (YYYY-MM-DD), date_to (YYYY-MM-DD).
    """
    import csv as _csv
    import io as _io
    filt = _admin_orders_filter(status, q, date_from, date_to)
    cur = db.orders.find(filt).sort("created_at", -1).limit(max(1, min(20000, limit)))

    # Collect orders + linked trip_ids for batch lookup
    rows = []
    trip_ids = set()
    async for d in cur:
        d.pop("_id", None)
        rows.append(d)
        if d.get("trip_id"):
            trip_ids.add(d["trip_id"])

    # Batch-load trip uj values
    trip_uj_map: dict = {}
    if trip_ids:
        async for t in db.trips.find({"trip_id": {"$in": list(trip_ids)}}, {"trip_id": 1, "uj": 1, "_id": 0}):
            trip_uj_map[t.get("trip_id")] = t.get("uj", 0) or 0

    def _fmt_date(s: str) -> str:
        if not s: return ""
        try:
            dt = datetime.fromisoformat(s.replace("Z", "+00:00"))
            # Convert to WIB for human readability
            dt_wib = dt + timedelta(hours=7)
            return dt_wib.strftime("%d-%m-%Y %H:%M")
        except Exception:
            return s[:19]

    # Build CSV in-memory
    buf = _io.StringIO()
    # Excel detects encoding via BOM; semicolon delimiter is friendlier in id-ID Excel locale.
    # We use comma + UTF-8 BOM for broad compatibility.
    w = _csv.writer(buf, delimiter=",", quoting=_csv.QUOTE_MINIMAL, lineterminator="\r\n")
    w.writerow([
        "Order ID", "Tanggal", "Customer", "HP", "Driver",
        "Nomor Polisi", "Asal", "Tujuan", "Status", "Harga (UJ)", "Trip ID",
    ])
    for r in rows:
        tid = r.get("trip_id") or ""
        harga = trip_uj_map.get(tid, 0) if tid else 0
        w.writerow([
            r.get("order_id", ""),
            _fmt_date(r.get("created_at", "")),
            r.get("customer_nama", ""),
            r.get("customer_hp", ""),
            r.get("driver_id", "") or "",
            r.get("nopol", ""),
            r.get("asal_kota", ""),
            r.get("tujuan_kota", ""),
            r.get("status", ""),
            harga,
            tid,
        ])

    body = "\ufeff" + buf.getvalue()  # UTF-8 BOM for Excel
    today = datetime.now(timezone.utc).strftime("%Y%m%d")
    fname = f"alyssa-orders-{today}.csv"
    return Response(
        content=body.encode("utf-8"),
        media_type="text/csv; charset=utf-8",
        headers={
            "Content-Disposition": f'attachment; filename="{fname}"',
            "Cache-Control": "no-store",
        },
    )


async def _driver_master_nama(driver_id: str) -> str:
    """Nama driver (HURUF BESAR) dari master `drivers` berdasarkan driver_id; kosong bila tidak ada."""
    did = (driver_id or "").strip()
    if not did:
        return ""
    try:
        d = await db.drivers.find_one({"driver_id": did}, {"nama": 1})
    except Exception as e:
        logger.warning(f"[driver] gagal baca master driver {did}: {e}")
        d = None
    nm = " ".join(str((d or {}).get("nama") or "").split()).upper()
    if nm:
        return nm
    # driver_id di PO sering berisi NAMA yang diketik (bukan kode master DRV-xxxx): pakai teksnya.
    if not re.match(r"^DRV-[A-Z0-9]+$", did, re.I):
        return " ".join(did.split()).upper()
    return ""


class OrderPatchBody(BaseModel):
    unit_id: Optional[str] = None            # edit tipe SATU unit di PO (dengan unit_vehicle_type / unit_tipe_model)
    unit_vehicle_type: Optional[str] = None
    unit_tipe_model: Optional[str] = None
    status: Optional[str] = None
    driver_id: Optional[str] = None
    nama_driver: Optional[str] = None
    catatan: Optional[str] = None
    vehicle_type: Optional[str] = None
    nopol: Optional[str] = None
    no_rangka: Optional[str] = None
    jumlah_colly: Optional[str] = None
    pickup_arrival: Optional[str] = None  # aktual: kapan driver benar-benar sampai di lokasi jemput (ISO datetime-local)
    customer_nama: Optional[str] = None   # edit pelanggan dari kartu PO
    customer_hp: Optional[str] = None
    entity_id: Optional[str] = None       # PT/CV (pembukuan) — additive, boleh diubah
    asal_kota: Optional[str] = None       # edit rute manual dari kartu PO
    tujuan_kota: Optional[str] = None
    asal_alamat: Optional[str] = None     # alamat detail (jalan/kecamatan) pengambilan; boleh dikosongkan
    tujuan_alamat: Optional[str] = None


@api_router.patch("/admin/orders/{order_id}", dependencies=[Depends(require_admin_pin)])
async def admin_patch_order(order_id: str, payload: OrderPatchBody):
    """Update order status and/or driver_id. Mirrors to linked trip when driver_id changes."""
    order = await db.orders.find_one({"order_id": order_id})
    if not order:
        raise HTTPException(404, "Order not found")
    upd: dict = {"updated_at": datetime.now(timezone.utc).isoformat()}
    if payload.status is not None:
        s = payload.status.strip().upper()
        if s not in VALID_ORDER_STATUS:
            raise HTTPException(400, f"Invalid status. Valid: {sorted(VALID_ORDER_STATUS)}")
        upd["status"] = s
    if payload.driver_id is not None:
        upd["driver_id"] = payload.driver_id.strip()[:60]
    if payload.nama_driver is not None:
        upd["nama_driver"] = payload.nama_driver.strip()[:120]
    elif upd.get("driver_id") and not (order.get("nama_driver") or "").strip():
        # Driver dipilih dari master tapi "Nama Driver" masih kosong -> tarik otomatis namanya
        # (nama_driver dipakai link tugas, BASTK, pengingat). Yang sudah diisi manual tidak ditimpa.
        nm = await _driver_master_nama(upd["driver_id"])
        if nm:
            upd["nama_driver"] = nm[:120]
    if payload.catatan is not None:
        upd["catatan"] = payload.catatan.strip()[:500]
    if payload.vehicle_type is not None:
        vt = payload.vehicle_type.strip()
        if vt and vt not in await _all_valid_vehicle_types():
            raise HTTPException(400, f"vehicle_type tidak valid")
        upd["vehicle_type"] = vt
    if payload.nopol is not None:
        upd["nopol"] = payload.nopol.strip()[:20]
    if payload.no_rangka is not None:
        upd["no_rangka"] = payload.no_rangka.strip()[:40]
    if payload.jumlah_colly is not None:
        upd["jumlah_colly"] = payload.jumlah_colly.strip()[:10]
    if payload.pickup_arrival is not None:
        upd["pickup_arrival"] = payload.pickup_arrival.strip()[:20]
    if payload.customer_nama is not None:
        cn = payload.customer_nama.strip()[:120]
        if not cn:
            raise HTTPException(400, "Nama pelanggan tidak boleh kosong")
        try:
            cn = customer_name.resolve(cn, await _master_customer_names())[:120] or cn
        except Exception as e:
            logger.warning(f"[customer_name] gagal merapikan edit '{cn}': {e}")
        upd["customer_nama"] = cn
    if payload.customer_hp is not None:
        upd["customer_hp"] = payload.customer_hp.strip()[:30]
    for fld in ("asal_kota", "tujuan_kota"):
        v = getattr(payload, fld)
        if v is not None:
            v = v.strip()[:80]
            if not v:
                raise HTTPException(400, f"{fld} tidak boleh kosong")
            upd[fld] = v
    # Alamat detail pengambilan/tujuan: boleh diedit atau dikosongkan dari kartu PO.
    for fld in ("asal_alamat", "tujuan_alamat"):
        v = getattr(payload, fld)
        if v is not None:
            upd[fld] = " ".join(v.split())[:120]
    # Alamat yang isinya cuma nama kota LAMA jadi basi begitu kota diganti (mis. "BALIKPAPAN KOTA" padahal sudah BOGOR):
    # dikosongkan supaya tidak ikut tercetak di BASTK. Alamat sungguhan (jalan/kecamatan) tidak disentuh.
    _nrm = lambda x: " ".join(str(x or "").upper().split())
    for kota, alamat in (("asal_kota", "asal_alamat"), ("tujuan_kota", "tujuan_alamat")):
        if kota in upd and alamat not in upd:
            lama, baru = _nrm(order.get(kota)), _nrm(upd[kota])
            if lama and lama != baru and _nrm(order.get(alamat)) == lama:
                upd[alamat] = ""
    if payload.entity_id is not None:
        ent = _norm_doc_entity(payload.entity_id)
        if payload.entity_id.strip() and not ent:
            raise HTTPException(400, f"entity_id harus salah satu dari {list(DOC_ENTITIES_VALID)}")
        upd["entity_id"] = ent
    if payload.unit_id is not None:
        # Ubah tipe satu unit (mis. "SIDE DUMP" + "FH16 + SDT 85"). Unit lain & data keuangan tidak disentuh.
        order = await _ensure_order_units(order)
        units = order.get("units") or []
        tgt = next((u for u in units if u.get("unit_id") == payload.unit_id), None)
        if tgt is None:
            raise HTTPException(404, "Unit tidak ditemukan di PO ini")
        if payload.unit_vehicle_type is not None:
            uvt = payload.unit_vehicle_type.strip()
            if uvt and uvt not in await _all_valid_vehicle_types():
                raise HTTPException(400, "vehicle_type tidak valid")
            tgt["vehicle_type"] = uvt
        if payload.unit_tipe_model is not None:
            tgt["tipe_model"] = " ".join(payload.unit_tipe_model.split())[:120]
        tgt["updated_at"] = upd["updated_at"]
        upd["units"] = units
        if len(units) == 1:   # PO 1 unit: field legacy (surat jalan, invoice, trip) ikut
            upd["vehicle_type"] = tgt.get("vehicle_type") or ""
            upd["tipe_model"] = tgt.get("tipe_model") or ""
    if len(upd) == 1:
        raise HTTPException(400, "No fields to update")
    # PO 1 unit: nopol/no. rangka yang diedit ikut ke units[0] supaya Invoice/Jadwal memakai nilai yang sama.
    ou = order.get("units")
    if isinstance(ou, list) and len(ou) == 1:
        if "nopol" in upd and upd["nopol"]:
            upd["units.0.nopol"] = upd["nopol"].upper()
        if "no_rangka" in upd and upd["no_rangka"]:
            upd["units.0.no_rangka"] = upd["no_rangka"].upper()
        if upd.get("vehicle_type") and "units" not in upd:   # tipe di kartu PO ikut ke baris unit (tampil di daftar unit & faktur)
            upd["units.0.vehicle_type"] = upd["vehicle_type"]
    await db.orders.update_one({"order_id": order_id}, {"$set": upd})

    # Mirror driver_id to linked trip
    tid = order.get("trip_id")
    if tid and "driver_id" in upd:
        await db.trips.update_one({"trip_id": tid}, {"$set": {"driver_id": upd["driver_id"], "updated_at": upd["updated_at"]}})
    # Mirror nama_driver to linked trip (shown on BASTK)
    if tid and "nama_driver" in upd:
        await db.trips.update_one({"trip_id": tid}, {"$set": {"nama_driver": upd["nama_driver"], "updated_at": upd["updated_at"]}})
    # Mirror rute ke trip (teks route dipakai tracking/BASTK)
    if tid and ("asal_kota" in upd or "tujuan_kota" in upd):
        rt = f'{upd.get("asal_kota", order.get("asal_kota", ""))} - {upd.get("tujuan_kota", order.get("tujuan_kota", ""))}'.strip(" -") or "—"
        await db.trips.update_one({"trip_id": tid}, {"$set": {"route": rt[:200], "updated_at": upd["updated_at"]}})
    # Mirror vehicle changes to linked trip too
    if tid and ("vehicle_type" in upd or "nopol" in upd or "no_rangka" in upd):
        tupd = {"updated_at": upd["updated_at"]}
        if "vehicle_type" in upd:
            tupd["vehicle_type"] = upd["vehicle_type"]
            tupd["tipe_kendaraan"] = upd["vehicle_type"]
        if "nopol" in upd and upd["nopol"]:
            tupd["nopol"] = upd["nopol"]
        if "no_rangka" in upd:
            tupd["no_rangka"] = upd["no_rangka"]
        await db.trips.update_one({"trip_id": tid}, {"$set": tupd})

    # Mirror alamat detail ke snapshot BASTK (trip.customer_data): Penyerah = alamat pengambilan, Penerima = alamat tujuan.
    # Hanya ditimpa kalau isinya masih sama dengan isian otomatis lama (atau kosong); ketikan manual di halaman BASTK aman.
    if tid and ("asal_alamat" in upd or "tujuan_alamat" in upd):
        trip_a = await db.trips.find_one({"trip_id": tid}, {"customer_data": 1})
        if trip_a is not None:
            _s = lambda x: str(x or "").strip()
            cd_a = dict(trip_a.get("customer_data") or {})
            lama_a, lama_t = _s(order.get("asal_alamat")), _s(order.get("tujuan_alamat"))
            baru_a, baru_t = _s(upd.get("asal_alamat", order.get("asal_alamat"))), _s(upd.get("tujuan_alamat", order.get("tujuan_alamat")))
            if "asal_alamat" in upd and _s(cd_a.get("penyerah_alamat")) in ("", lama_a):
                cd_a["penyerah_alamat"] = baru_a[:300]
            if "tujuan_alamat" in upd and _s(cd_a.get("penerima_alamat")) in ("", lama_t):
                cd_a["penerima_alamat"] = baru_t[:300]
            if _s(cd_a.get("alamat")) in ("", lama_t or lama_a):
                cd_a["alamat"] = (baru_t or baru_a)[:300]
            await db.trips.update_one({"trip_id": tid}, {"$set": {"customer_data": cd_a, "updated_at": upd["updated_at"]}})

    # Mirror edit nama/HP pelanggan ke snapshot BASTK (trip.customer_data) + objek
    # customer tracking. customer_data dibekukan saat dispatch, jadi tanpa ini
    # cetak BASTK tetap pakai nama lama. Field nama turunan (pic/penyerah/penerima)
    # ikut diperbarui HANYA kalau masih sama dgn nama lama (auto-fill) — edit manual
    # di halaman BASTK tidak ditimpa.
    if tid and ("customer_nama" in upd or "customer_hp" in upd):
        trip = await db.trips.find_one({"trip_id": tid}, {"customer_data": 1, "customer": 1})
        if trip is not None:
            cd = dict(trip.get("customer_data") or {})
            cust = dict(trip.get("customer") or {})
            # Nilai yang dianggap "auto-fill dari pelanggan" (boleh ditimpa):
            # nama pelanggan lama di order DAN snapshot nama di BASTK (buat benahi
            # data yang sudah terlanjur melenceng sebelum perbaikan ini ada).
            if "customer_nama" in upd:
                new_cn = upd["customer_nama"]
                auto_nm = {(order.get("customer_nama") or "").strip(),
                           (cd.get("nama") or "").strip(),
                           (cust.get("nama") or "").strip()} - {""}
                cd["nama"] = new_cn
                cust["nama"] = new_cn
                for k in ("pic", "penyerah_nama", "penerima_nama"):
                    cur = (cd.get(k) or "").strip()
                    if not cur or cur in auto_nm:
                        cd[k] = new_cn
            if "customer_hp" in upd:
                new_hp = upd["customer_hp"]
                cd["hp"] = new_hp
                cust["hp"] = new_hp
                # HP pemesan (tab terakhir) TIDAK disalin ke penyerah_hp/penerima_hp: yang tampil di BASTK hanya HP tab Asal/Tujuan.
            await db.trips.update_one(
                {"trip_id": tid},
                {"$set": {"customer_data": cd, "customer": cust, "updated_at": upd["updated_at"]}},
            )

    # Reload
    fresh = await db.orders.find_one({"order_id": order_id})
    fresh.pop("_id", None)
    # Fire status event
    if "status" in upd:
        await notify_odoo("order.status_changed", {"order_id": order_id, "status": upd["status"], "trip_id": tid})
    return fresh


class LegsBody(BaseModel):
    legs: List[Dict[str, Any]] = []

@api_router.patch("/admin/trips/{trip_id}/legs", dependencies=[Depends(require_admin_pin)])
async def admin_patch_trip_legs(trip_id: str, body: LegsBody):
    """Simpan/update array legs (autosave). Tiap leg boleh bawa field bebas
    (kepala_rombongan, drivers[], dst). Server:
    - Stamp `route_leg_id` (DB ID persistent) ke leg yang belum punya.
    - PRESERVE field token/link existing (task_token, petugas_id, route_leg_id)
      dari data lama by route_leg_id supaya autosave/reopen TIDAK meregenerate link.
    Return legs final biar frontend sinkron ID-nya."""
    trip = await db.trips.find_one({"trip_id": trip_id})
    if not trip:
        raise HTTPException(404, "Trip not found")
    old_by_id = {l.get("route_leg_id"): l for l in (trip.get("legs") or []) if l.get("route_leg_id")}
    legs = []
    for leg in (body.legs or []):
        leg = dict(leg)
        rid = leg.get("route_leg_id")
        if not rid:
            rid = str(uuid.uuid4())
            leg["route_leg_id"] = rid
        prev = old_by_id.get(rid) or {}
        # Jangan biarkan autosave menghapus token/link yang sudah dibuat.
        for keep in ("task_token", "petugas_id"):
            if not leg.get(keep) and prev.get(keep):
                leg[keep] = prev[keep]
        # stamp id tiap driver member yang belum punya
        drv = leg.get("drivers")
        if isinstance(drv, list):
            for d in drv:
                if isinstance(d, dict) and not d.get("id"):
                    d["id"] = str(uuid.uuid4())
        legs.append(leg)
    now = datetime.utcnow().isoformat()
    await db.trips.update_one({"trip_id": trip_id}, {"$set": {"legs": legs, "updated_at": now}})
    # Warm posisi kapal dari AIS begitu MMSI/IMO disimpan — biar kapal langsung
    # muncul di cache tanpa nunggu worker/pelanggan. Non-blocking & best-effort.
    try:
        if any((lg.get("mmsi") or lg.get("imo")) for lg in legs):
            asyncio.create_task(ais.warm_ships(db, legs))
    except Exception as e:
        logger.warning(f"[ais] gagal jadwalkan warm_ships: {e}")
    # Ingat pasangan nama kapal + IMO untuk autocomplete (master kapal). Additive,
    # tidak mengubah data trip; kalau gagal, simpan legs tetap sukses.
    try:
        for lg in legs:
            nama = (lg.get("kapal") or "").strip()
            imo = re.sub(r"\D", "", str(lg.get("imo") or ""))
            if nama and imo:
                await db.kapal_master.update_one(
                    {"imo": imo},
                    {"$set": {"imo": imo, "nama": nama[:80], "updated_at": now}},
                    upsert=True,
                )
    except Exception as e:
        logger.warning(f"[kapal_master] upsert gagal: {e}")
    return {"ok": True, "trip_id": trip_id, "legs_count": len(legs), "legs": legs}


@api_router.get("/admin/kapal-master", dependencies=[Depends(require_admin_pin)])
async def list_kapal_master():
    """Daftar kapal (nama + IMO) yang pernah diinput — untuk autocomplete di form
    leg. Read-only; sumbernya di-upsert otomatis tiap simpan legs."""
    out = []
    async for d in db.kapal_master.find({}, {"_id": 0}).sort("nama", 1):
        out.append(d)
    return {"items": out}


@api_router.get("/admin/trips/{trip_id}/legs", dependencies=[Depends(require_admin_pin)])
async def admin_get_trip_legs(trip_id: str):
    """Ambil legs lengkap (semua field admin) buat hydrate modal Route Leg saat
    dibuka lagi — reopen = data kembali persis. Stamp route_leg_id kalau ada leg
    lama yang belum punya (backward-compat), tanpa mengubah token."""
    trip = await db.trips.find_one({"trip_id": trip_id})
    if not trip:
        raise HTTPException(404, "Trip not found")
    legs = trip.get("legs") or []
    changed = False
    for leg in legs:
        if not leg.get("route_leg_id"):
            leg["route_leg_id"] = str(uuid.uuid4()); changed = True
    if changed:
        await db.trips.update_one({"trip_id": trip_id}, {"$set": {"legs": legs}})
    return {"ok": True, "trip_id": trip_id, "legs": legs, "rombongan": trip.get("rombongan") or {}}


# ════════════════════════════════════════════════════════════════════
# ROUTE LEG — Petugas & Link Tugas (Fase 1)
# Master petugas (bisa dipakai ulang) + link tugas unik per-leg ber-token,
# akses ter-scope (petugas cuma lihat tugasnya), upload foto -> checkpoint.
# ════════════════════════════════════════════════════════════════════
import secrets as _secrets

# Checklist default per jenis leg (bisa diubah admin saat bikin link).
DEFAULT_LEG_CHECKLISTS = {
    # Self Drive FULL: 1 driver door-to-door (ambil di asal → antar ke tujuan, nyebrang
    # selat sendiri). Dapat checklist lengkap (pengambilan + serah terima).
    "Self Drive": [
        "Foto depan kendaraan", "Foto belakang kendaraan", "Foto sisi kanan", "Foto sisi kiri",
        "Foto speedometer", "Foto odometer", "Foto kondisi interior", "Foto kunci",
        "Foto BASTK / surat jalan", "Foto kerusakan (jika ada)",
        "Foto kendaraan sampai tujuan", "Foto serah terima customer", "Foto PoD / BASTK akhir",
    ],
    # Driver Asal (rute kapal/antar-pulau): CUMA foto pengambilan di asal. Biar driver
    # asal nggak masukin foto tujuan yang nggak relevan.
    "Self Drive Asal": [
        "Foto depan kendaraan", "Foto belakang kendaraan", "Foto sisi kanan", "Foto sisi kiri",
        "Foto speedometer", "Foto odometer", "Foto kondisi interior", "Foto kunci",
        "Foto BASTK / surat jalan", "Foto kerusakan (jika ada)",
    ],
    "Pelabuhan": [
        "Foto tiba di pelabuhan", "Foto di area antre", "Foto di area parkir pelabuhan",
        "Foto sebelum naik kapal", "Foto proses naik kapal", "Foto tiket/resi/manifest",
        "Foto nama kapal", "Foto tambahan",
    ],
    "Kapal": [
        "Foto kendaraan di dalam kapal", "Foto posisi parkir", "Foto pengamanan kendaraan",
        "Foto dek / lokasi", "Foto nama kapal",
    ],
    "Pelabuhan Tujuan": [
        "Foto turun dari kapal", "Foto kondisi setelah turun", "Foto di area pelabuhan tujuan",
        "Foto serah terima ke driver berikutnya", "Foto dokumen keluar pelabuhan",
    ],
    # Driver Tujuan: terima dari pelabuhan/driver sebelumnya → antar ke tujuan akhir.
    # Fokus kamera tujuan + dokumen + scan buat berkas.
    "Self Drive Tujuan": [
        "Foto saat diterima driver", "Foto 4 sisi kendaraan", "Foto speedometer/odometer",
        "Foto kendaraan sampai tujuan", "Foto serah terima customer", "Foto PoD / BASTK akhir",
        "Foto dokumen keluar / surat jalan", "Scan / foto berkas serah terima",
    ],
    "Towing": ["Foto kendaraan di towing", "Foto pengikatan", "Foto berangkat", "Foto tiba"],
    "Car Carrier": ["Foto kendaraan di carrier", "Foto pengikatan", "Foto berangkat", "Foto tiba"],
    "Handling": ["Foto proses handling", "Foto sebelum", "Foto sesudah"],
    "Lainnya": ["Foto 1", "Foto 2"],
}
VALID_PETUGAS_TIPE = {"Driver", "Petugas Pelabuhan", "Petugas Kapal", "Koordinator", "Lainnya"}
LEG_TASK_STATUS = {"belum_dibuka", "sudah_dibuka", "dikerjakan", "menunggu", "selesai", "kedaluwarsa", "dinonaktifkan"}

# ── ROLE CONFIG (logbook operasional per tahap) ─────────────────────
# Tiap tipe_tugas nentuin: album mana yg dipakai, tab yg muncul, instruksi foto
# (tulisan), jenis checkpoint yg boleh, & jenis dokumen. Halaman petugas
# di-render dari config ini (satu mesin, banyak peran). Akses di-scope: tiap
# token cuma balikin data-nya sendiri + tipe yg diizinkan (enforce 403).
ROLE_CONFIG = {
    "driver_asal": {
        "label": "Driver Asal", "petugas_tipe": "Driver", "album_key": "asal",
        "tabs": ["foto", "checkpoint", "dokumen"],
        "foto_title": "Tambah Foto Asal",
        "foto_instruksi": ["Depan kendaraan", "Belakang kendaraan", "Sisi kanan", "Sisi kiri",
                           "Speedometer / odometer", "Ban serep", "Lokasi penyimpanan dokumen kendaraan"],
        "checkpoint_types": ["Unit diterima", "Berangkat", "Tiba lokasi transit", "Masuk pelabuhan", "Serah ke petugas pelabuhan", "Lainnya"],
        "document_types": ["BASTK awal", "Surat Jalan", "Dokumen tambahan"],
    },
    "driver_tujuan": {
        "label": "Driver Tujuan", "petugas_tipe": "Driver", "album_key": "tujuan",
        # Mode simple: terima mobil = 1 jepret, lalu 1 checkpoint/hari jam 08-16 (lihat task_rules.py).
        "simple": True,
        "tabs": ["checkpoint", "foto", "dokumen"], "needs_penerima": True,
        "foto_title": "Foto Tujuan",
        "foto_instruksi": ["Kendaraan sampai tujuan", "Serah terima kepada penerima"],
        "checkpoint_types": ["Unit diterima", "Dalam perjalanan"],
        "document_types": ["BASTK akhir", "PoD", "Surat Jalan", "Dokumen akhir"],
    },
    "driver_full": {
        "label": "Driver (Self Drive)", "petugas_tipe": "Driver", "album_key": "asal",
        "tabs": ["foto", "checkpoint", "scan"], "needs_penerima": True,
        "foto_title": "Tambah Foto",
        "foto_instruksi": ["Depan", "Belakang", "Sisi kanan", "Sisi kiri", "Speedometer / odometer",
                           "Ban serep", "Kendaraan sampai tujuan", "Serah terima penerima"],
        "checkpoint_types": ["Unit diambil", "Berangkat", "Tiba lokasi transit", "Dalam perjalanan", "Sampai tujuan", "Serah terima selesai", "Lainnya"],
        "document_types": ["BASTK awal", "Surat Jalan", "BASTK akhir", "PoD", "Dokumen tambahan"],
    },
    "pelabuhan_asal": {
        "label": "Petugas Pelabuhan Asal", "petugas_tipe": "Petugas Pelabuhan", "album_key": "pelabuhan",
        "tabs": ["foto", "checkpoint", "dokumen"], "disabled_tabs": ["foto", "dokumen"],
        "foto_title": "Tambah Foto Pelabuhan",
        "foto_instruksi": ["Kendaraan di luar pelabuhan (menuju masuk)", "Kendaraan tiba di pelabuhan",
                           "Area antre", "Area parkir", "Sebelum naik kapal", "Proses loading / naik kapal",
                           "Kendaraan sudah di dalam kapal", "Nama kapal", "Dokumen pelabuhan bila ada"],
        "checkpoint_types": ["Unit diterima", "Masuk pelabuhan", "Menunggu kapal", "Proses loading", "Naik kapal", "Kapal berangkat", "Serah ke petugas berikutnya"],
        "document_types": ["Dokumen pelabuhan", "Manifest", "Tiket / resi"],
    },
    "pelabuhan_tujuan": {
        "label": "Petugas Pelabuhan Tujuan", "petugas_tipe": "Petugas Pelabuhan", "album_key": "pelabuhan",
        "tabs": ["foto", "checkpoint", "dokumen"], "disabled_tabs": ["foto", "dokumen"],
        "foto_title": "Tambah Foto Pelabuhan",
        "foto_instruksi": ["Kendaraan turun dari kapal", "Kondisi setelah turun", "Area pelabuhan tujuan",
                           "Serah terima ke driver berikutnya", "Dokumen keluar pelabuhan"],
        "checkpoint_types": ["Kapal tiba", "Kendaraan keluar kapal", "Keluar pelabuhan", "Serah ke driver tujuan", "Lainnya"],
        "document_types": ["Dokumen pelabuhan", "Manifest", "Tiket / resi"],
    },
    "kapal": {
        "label": "Petugas Kapal", "petugas_tipe": "Petugas Kapal", "album_key": "kapal",
        "tabs": ["foto", "checkpoint", "info_kapal"], "needs_info_kapal": True,
        "foto_title": "Tambah Foto Kapal",
        "foto_instruksi": ["Kendaraan sudah di kapal", "Posisi parkir kendaraan", "Pengamanan kendaraan",
                           "Lokasi / dek kendaraan", "Nama kapal"],
        "checkpoint_types": ["Kendaraan masuk kapal", "Kapal berangkat", "Transit", "Kapal tiba", "Kendaraan keluar kapal", "Serah ke petugas pelabuhan tujuan"],
        "document_types": [],
    },
}
DEFAULT_TIPE_TUGAS = "driver_asal"


def _role_cfg(tipe_tugas: str) -> dict:
    return ROLE_CONFIG.get(tipe_tugas or "", ROLE_CONFIG[DEFAULT_TIPE_TUGAS])


def _album_stage_for_jenis(jenis: str) -> str:
    j = (jenis or "").lower()
    if "kapal" in j:
        return "kapal"
    if "tujuan" in j:
        return "tujuan"
    return "asal"


def _petugas_public(p: dict) -> dict:
    return {
        "petugas_id": p.get("petugas_id"), "nama": p.get("nama", ""), "no_hp": p.get("no_hp", ""),
        "tipe": p.get("tipe", ""), "perusahaan": p.get("perusahaan", ""), "catatan": p.get("catatan", ""),
        "aktif": p.get("aktif", True),
    }


@api_router.get("/admin/petugas", dependencies=[Depends(require_admin_pin)])
async def list_petugas(q: Optional[str] = None, limit: int = 20):
    """Cari petugas (master) buat autocomplete di editor Route Leg."""
    import re
    filt = {}
    if q and q.strip():
        rx = re.compile(re.escape(q.strip()), re.IGNORECASE)
        filt = {"$or": [{"nama": rx}, {"no_hp": rx}, {"perusahaan": rx}]}
    items = []
    async for p in db.petugas_profiles.find(filt).sort("nama", 1).limit(max(1, min(50, limit))):
        p.pop("_id", None)
        items.append(_petugas_public(p))
    return {"items": items}


class PetugasBody(BaseModel):
    nama: str
    no_hp: str = ""
    tipe: str = "Driver"
    perusahaan: str = ""
    catatan: str = ""


@api_router.post("/admin/petugas", dependencies=[Depends(require_admin_pin)])
async def upsert_petugas(body: PetugasBody):
    """Buat / ambil petugas. Kalau nama+HP sama persis → pakai yang ada (nggak dobel)."""
    import re
    nama = (body.nama or "").strip()
    if not nama:
        raise HTTPException(400, "Nama petugas wajib diisi")
    no_hp = (body.no_hp or "").strip()
    tipe = body.tipe if body.tipe in VALID_PETUGAS_TIPE else "Lainnya"
    existing = await db.petugas_profiles.find_one({
        "nama": re.compile(f"^{re.escape(nama)}$", re.IGNORECASE),
        "no_hp": no_hp,
    })
    now = datetime.now(timezone.utc).isoformat()
    if existing:
        upd = {"tipe": tipe, "updated_at": now}
        if body.perusahaan.strip(): upd["perusahaan"] = body.perusahaan.strip()
        if body.catatan.strip(): upd["catatan"] = body.catatan.strip()
        await db.petugas_profiles.update_one({"petugas_id": existing["petugas_id"]}, {"$set": upd})
        existing.pop("_id", None)
        return _petugas_public({**existing, **upd})
    doc = {
        "petugas_id": str(uuid.uuid4()), "nama": nama[:120], "no_hp": no_hp[:30], "tipe": tipe,
        "perusahaan": body.perusahaan.strip()[:120], "catatan": body.catatan.strip()[:300],
        "aktif": True, "created_at": now, "updated_at": now,
    }
    await db.petugas_profiles.insert_one(doc)
    doc.pop("_id", None)
    return _petugas_public(doc)


def _leg_task_admin_view(t: dict) -> dict:
    """View lengkap buat admin (semua field task)."""
    t = dict(t); t.pop("_id", None)
    if _role_cfg(t.get("tipe_tugas")).get("simple"):
        t.update(TR.batas_info(t))
    return t


async def _task_view(t: dict) -> dict:
    """View publik + batas hari yang diisi admin di leg (dibaca dari trip, jadi bisa diubah tanpa buat link baru)."""
    try:
        trip = await db.trips.find_one({"trip_id": t.get("trip_id")}, {"legs": 1, "nama_driver": 1, "driver_id": 1})
        legs = (trip or {}).get("legs") or []
        leg = TR.leg_for(legs, t)
        if _role_cfg(t.get("tipe_tugas")).get("simple") and leg and leg.get("batas_hari") not in (None, ""):
            t = {**t, "batas_hari": leg.get("batas_hari")}
        # nama driver/petugas = yang dipilih admin di input leg (live), bukan hanya snapshot saat link dibuat.
        # Cadangan akhir (peran driver): nama trip, lalu master driver dari driver_id yang dipilih di detail order.
        nama_trip = (trip or {}).get("nama_driver") or ""
        if not nama_trip and str(t.get("tipe_tugas") or "").startswith("driver"):
            nama_trip = await _driver_master_nama((trip or {}).get("driver_id") or "")
        nama = TR.nama_petugas(legs, t, nama_trip)
        if nama:
            t = {**t, "petugas_nama": nama}
    except Exception as e:
        logger.warning(f"[task] gagal baca data leg untuk view tugas: {e}")
    return _leg_task_public_view(t)


def _leg_task_public_view(t: dict) -> dict:
    """View ter-scope buat petugas — TANPA harga/HPP/profit/invoice/leg lain.
    Cuma balikin data token ini sendiri (foto/checkpoint/dokumen dia)."""
    cfg = _role_cfg(t.get("tipe_tugas"))
    return {
        "token": t.get("token"),
        "tipe_tugas": t.get("tipe_tugas", DEFAULT_TIPE_TUGAS),
        "role_label": cfg["label"],
        # BASTK digital: hanya peran driver yang butuh; trip_id dipakai untuk membuka BASTK trip yang SAMA
        # dengan driver asal/tujuan lain (checklist + TTD asal otomatis terbawa ke driver tujuan).
        "bastk_trip_id": (t.get("trip_id") or None) if t.get("tipe_tugas") in ("driver_asal", "driver_tujuan", "driver_full") else None,
        "bastk_tahap": {"driver_asal": "asal", "driver_tujuan": "tujuan"}.get(t.get("tipe_tugas"), ""),
        "jenis": t.get("jenis", ""),
        "tipe_petugas": t.get("tipe_petugas", ""),
        "petugas_nama": t.get("petugas_nama", ""),
        "asal": t.get("asal", ""), "tujuan": t.get("tujuan", ""),
        "kapal": t.get("kapal", ""), "voyage": t.get("voyage", ""),
        "instruksi": t.get("instruksi", ""),
        # config peran (buat render tab/instruksi/kamera)
        # peran "simple" (Driver Tujuan) selalu pakai config terbaru, link lama ikut berubah
        "tabs": cfg["tabs"] if cfg.get("simple") else t.get("tabs", cfg["tabs"]),
        "foto_title": cfg["foto_title"] if cfg.get("simple") else t.get("foto_title", cfg["foto_title"]),
        "foto_instruksi": cfg["foto_instruksi"] if cfg.get("simple") else t.get("foto_instruksi", cfg["foto_instruksi"]),
        "allowed_checkpoint_types": cfg["checkpoint_types"] if cfg.get("simple") else t.get("allowed_checkpoint_types", cfg["checkpoint_types"]),
        "allowed_document_types": t.get("allowed_document_types", cfg["document_types"]),
        "simple": bool(cfg.get("simple")),
        "disabled_tabs": list(cfg.get("disabled_tabs") or []),
        "cp_harian": ({"jam_mulai": TR.CP_JAM_MULAI, "jam_akhir": TR.CP_JAM_AKHIR, "jenis": TR.JENIS_HARIAN, "jenis_terima": TR.JENIS_TERIMA, "maks": TR.CP_MAKS_HARIAN}
                      if cfg.get("simple") else None),
        **(TR.batas_info(t) if cfg.get("simple") else {}),
        "needs_penerima": bool(t.get("needs_penerima")),
        "needs_info_kapal": bool(t.get("needs_info_kapal")),
        "units": t.get("units", []),            # snapshot aman: nopol/tipe/rangka aja
        "status": t.get("status", "belum_dibuka"),
        "photos": t.get("photos", []),          # cuma foto album yg dia upload
        "documents": t.get("documents", []),    # cuma dokumen yg dia upload
        "checkpoints": t.get("checkpoints", []),# cuma checkpoint leg ini
        "checklist": t.get("checklist", []),    # legacy (masih dipakai admin lama)
        "extra_inputs": t.get("extra_inputs", {}),
        "perusahaan": "PT Alyssa Auto Logistik",
        "disabled": bool(t.get("disabled")),
    }


class LegTaskBody(BaseModel):
    petugas_id: Optional[str] = None
    petugas_nama: str = ""
    petugas_hp: str = ""
    tipe_petugas: str = "Driver"
    tipe_tugas: Optional[str] = None   # driver_asal | driver_tujuan | driver_full | pelabuhan_asal | pelabuhan_tujuan | kapal
    jenis: str = "Self Drive"
    asal: str = ""
    tujuan: str = ""
    kapal: str = ""
    voyage: str = ""
    instruksi: str = ""
    checklist: Optional[List[str]] = None       # label list; kalau None → default per jenis
    units: Optional[List[Dict[str, Any]]] = None  # [{nopol, vehicle_type, no_rangka}]
    unit_ids: Optional[List[str]] = None
    batas_hari: Optional[int] = None            # Driver Tujuan: estimasi maksimal hari sejak mobil diterima


@api_router.post("/admin/trips/{trip_id}/legs/{leg_index}/task-link", dependencies=[Depends(require_admin_pin)])
async def create_leg_task_link(trip_id: str, leg_index: int, body: LegTaskBody):
    """Bikin link tugas unik buat 1 leg. Token acak aman, nggak nampilin ID internal."""
    trip = await db.trips.find_one({"trip_id": trip_id})
    if not trip:
        raise HTTPException(404, "Trip not found")
    legs = trip.get("legs") or []
    if leg_index < 0 or leg_index >= len(legs):
        raise HTTPException(400, "Leg index tidak valid")
    # tentukan tipe_tugas (peran) — dari body, atau map dari jenis (backward-compat)
    tipe_tugas = body.tipe_tugas
    if not tipe_tugas:
        j = (body.jenis or "").lower()
        if "kapal" in j: tipe_tugas = "kapal"
        elif "pelabuhan" in j and "tujuan" in j: tipe_tugas = "pelabuhan_tujuan"
        elif "pelabuhan" in j: tipe_tugas = "pelabuhan_asal"
        elif "self drive tujuan" in j: tipe_tugas = "driver_tujuan"
        elif "self drive asal" in j: tipe_tugas = "driver_asal"
        elif "self drive" in j: tipe_tugas = "driver_full"
        else: tipe_tugas = DEFAULT_TIPE_TUGAS
    cfg = _role_cfg(tipe_tugas)
    labels = body.checklist if body.checklist is not None else DEFAULT_LEG_CHECKLISTS.get(body.jenis, cfg["foto_instruksi"])
    checklist = [{"key": str(uuid.uuid4())[:8], "label": lb, "done": False} for lb in labels]
    # units snapshot (aman) — dari body, atau fallback dari trip (single unit)
    units = body.units or [{
        "nopol": trip.get("nopol", ""), "vehicle_type": trip.get("tipe_kendaraan", ""),
        "no_rangka": trip.get("no_rangka", ""),
    }]
    token = _secrets.token_urlsafe(16)
    now = datetime.now(timezone.utc).isoformat()
    route_leg_id = legs[leg_index].get("route_leg_id") or str(uuid.uuid4())
    doc = {
        "token": token, "trip_id": trip_id, "leg_index": leg_index, "route_leg_id": route_leg_id,
        "petugas_id": body.petugas_id, "petugas_nama": (body.petugas_nama or "").strip(),
        "petugas_hp": (body.petugas_hp or "").strip(), "tipe_petugas": body.tipe_petugas or cfg["petugas_tipe"],
        "tipe_tugas": tipe_tugas,
        "jenis": body.jenis, "asal": (body.asal or "").strip(), "tujuan": (body.tujuan or "").strip(),
        "kapal": (body.kapal or "").strip(), "voyage": (body.voyage or "").strip(),
        "instruksi": (body.instruksi or "").strip(), "checklist": checklist,
        "units": units, "unit_ids": body.unit_ids or [],
        "batas_hari": (body.batas_hari if body.batas_hari and 0 < body.batas_hari <= 60 else None),
        # scope + config peran (di-enforce di endpoint publik)
        "album_key": cfg["album_key"], "album_stage": cfg["album_key"],
        "tabs": cfg["tabs"], "foto_title": cfg["foto_title"], "foto_instruksi": cfg["foto_instruksi"],
        "allowed_checkpoint_types": cfg["checkpoint_types"], "allowed_document_types": cfg["document_types"],
        "needs_penerima": bool(cfg.get("needs_penerima")), "needs_info_kapal": bool(cfg.get("needs_info_kapal")),
        "status": "belum_dibuka", "disabled": False, "photos": [], "documents": [], "checkpoints": [], "extra_inputs": {},
        "created_at": now, "opened_at": None, "completed_at": None,
    }
    try:   # link baru untuk leg + peran yang sama: bawa riwayat tugas sebelumnya (driver lanjut, bukan mulai dari nol)
        lama = [x async for x in db.leg_tasks.find({"trip_id": trip_id, "tipe_tugas": tipe_tugas}).sort("created_at", -1).limit(10)]
        doc = TR.warisi_riwayat(doc, TR.pilih_sebelumnya(lama, route_leg_id, leg_index))
    except Exception as e:
        logger.warning(f"[task] gagal mewarisi riwayat tugas lama: {e}")
    await db.leg_tasks.insert_one(doc)
    # simpan token + petugas ref ke leg (backward-compatible, cuma nambah field)
    legs[leg_index]["route_leg_id"] = route_leg_id
    legs[leg_index]["task_token"] = token
    if body.petugas_id:
        legs[leg_index]["petugas_id"] = body.petugas_id
    await db.trips.update_one({"trip_id": trip_id}, {"$set": {"legs": legs, "updated_at": now}})
    return {"ok": True, "token": token, "task": _leg_task_admin_view(doc)}


@api_router.get("/admin/leg-tasks", dependencies=[Depends(require_admin_pin)])
async def list_leg_tasks(trip_id: str):
    """Daftar task per-trip buat kartu di admin."""
    items = []
    trip = await db.trips.find_one({"trip_id": trip_id}, {"legs": 1})
    legs = (trip or {}).get("legs") or []
    async for t in db.leg_tasks.find({"trip_id": trip_id}).sort("leg_index", 1):
        # batas hari yang diisi admin di leg selalu menang (bisa diubah tanpa buat link baru)
        leg = next((l for l in legs if t.get("route_leg_id") and l.get("route_leg_id") == t.get("route_leg_id")), None)
        if leg is None and isinstance(t.get("leg_index"), int) and 0 <= t["leg_index"] < len(legs):
            leg = legs[t["leg_index"]]
        if leg and leg.get("batas_hari") not in (None, ""):
            t = {**t, "batas_hari": leg.get("batas_hari")}
        items.append(_leg_task_admin_view(t))
    return {"items": items}


@api_router.post("/admin/leg-tasks/{token}/disable", dependencies=[Depends(require_admin_pin)])
async def disable_leg_task(token: str):
    r = await db.leg_tasks.find_one({"token": token})
    if not r:
        raise HTTPException(404, "Task tidak ditemukan")
    await db.leg_tasks.update_one({"token": token}, {"$set": {"disabled": True, "status": "dinonaktifkan"}})
    return {"ok": True}


@api_router.post("/admin/leg-tasks/{token}/regen", dependencies=[Depends(require_admin_pin)])
async def regen_leg_task(token: str):
    """Buat ulang token (link lama mati, isi task dipertahankan)."""
    r = await db.leg_tasks.find_one({"token": token})
    if not r:
        raise HTTPException(404, "Task tidak ditemukan")
    new_token = _secrets.token_urlsafe(16)
    await db.leg_tasks.update_one({"token": token}, {"$set": {"token": new_token, "disabled": False, "status": "belum_dibuka", "opened_at": None}})
    # update token di leg
    trip = await db.trips.find_one({"trip_id": r.get("trip_id")})
    if trip:
        legs = trip.get("legs") or []
        idx = r.get("leg_index")
        if isinstance(idx, int) and 0 <= idx < len(legs) and legs[idx].get("task_token") == token:
            legs[idx]["task_token"] = new_token
            await db.trips.update_one({"trip_id": r.get("trip_id")}, {"$set": {"legs": legs}})
    return {"ok": True, "token": new_token}


@api_router.get("/admin/trips/{trip_id}/leg-checkpoints", dependencies=[Depends(require_admin_pin)])
async def list_leg_checkpoints(trip_id: str):
    """Checkpoint terstruktur per leg (hasil upload petugas via link tugas) buat
    Trip 360 admin: Trip → Route Leg → Petugas → Checkpoint → Foto (+ GPS)."""
    names = {}
    async for p in db.petugas_profiles.find({}, {"_id": 0, "petugas_id": 1, "nama": 1}):
        names[p.get("petugas_id")] = p.get("nama", "")
    items = []
    async for c in db.leg_checkpoints.find({"trip_id": trip_id}).sort("ts", 1):
        c.pop("_id", None)
        if not c.get("petugas_nama"):
            c["petugas_nama"] = names.get(c.get("petugas_id"), "")
        items.append(c)
    return {"items": items, "total": len(items)}


@api_router.post("/admin/trips/{trip_id}/next-leg", dependencies=[Depends(require_admin_pin)])
async def add_next_leg(trip_id: str):
    """Lanjutkan Tahap Berikutnya: bikin Route Leg baru (asal = tujuan leg terakhir),
    histori tahap sebelumnya TETAP tersimpan, nggak minta input kendaraan ulang
    (data unit ada di level trip/order)."""
    trip = await db.trips.find_one({"trip_id": trip_id})
    if not trip:
        raise HTTPException(404, "Trip not found")
    legs = trip.get("legs") or []
    prev = legs[-1] if legs else {}
    new_leg = {
        "route_leg_id": "RL-" + uuid.uuid4().hex[:8].upper(),
        "tipe": "Self Drive", "asal": (prev.get("tujuan") or ""), "tujuan": "",
        "kapal": "", "eta": "", "status": "Menunggu", "catatan": "",
    }
    legs.append(new_leg)
    await db.trips.update_one({"trip_id": trip_id}, {"$set": {"legs": legs, "updated_at": datetime.now(timezone.utc).isoformat()}})
    return {"ok": True, "legs": legs, "new_index": len(legs) - 1}


# ══════════════════════════════════════════════════════════════════════════
# KEPALA ROMBONGAN — Command Center (Fase 2)
# 1 assignment-level token per trip (STABIL sepanjang perjalanan). Route Leg
# boleh nambah/berubah, token TIDAK berubah. Profile kepala rombongan disiapkan
# "reward-ready" (driver_id ref master + email/bank) tapi Reward belum dibangun.
# Tidak menyentuh flow driver/task/checkpoint/foto/dokumen existing.
# ══════════════════════════════════════════════════════════════════════════
def _wib_now():
    return datetime.now(timezone.utc) + timedelta(hours=7)

class RombonganLinkBody(BaseModel):
    driver_id: Optional[str] = None
    nama: str = ""
    no_hp: str = ""
    email: str = ""
    bank: str = ""
    no_rekening: str = ""
    nama_rekening: str = ""
    jam_close: Optional[str] = None   # "HH:MM" WIB

@api_router.post("/admin/trips/{trip_id}/rombongan-link", dependencies=[Depends(require_admin_pin)])
async def create_rombongan_link(trip_id: str, body: RombonganLinkBody):
    """Buat / ambil link Kepala Rombongan (1 token per trip). Kalau sudah ada &
    aktif -> token DIPERTAHANKAN (cuma update profil), TIDAK regenerate."""
    trip = await db.trips.find_one({"trip_id": trip_id})
    if not trip:
        raise HTTPException(404, "Trip not found")
    rb = trip.get("rombongan") or {}
    prev = rb.get("kepala") or {}
    token = rb.get("token") if (rb.get("active") and rb.get("token")) else _secrets.token_urlsafe(16)
    kepala = {
        "driver_id": body.driver_id or prev.get("driver_id"),
        "nama": (body.nama or prev.get("nama") or "").strip(),
        "no_hp": (body.no_hp or prev.get("no_hp") or "").strip(),
        "email": (body.email or prev.get("email") or "").strip(),
        "bank": (body.bank or prev.get("bank") or "").strip(),
        "no_rekening": (body.no_rekening or prev.get("no_rekening") or "").strip(),
        "nama_rekening": (body.nama_rekening or prev.get("nama_rekening") or "").strip(),
    }
    jam_close = (body.jam_close or rb.get("jam_close") or "20:00").strip()
    new_rb = {**rb, "token": token, "active": True, "kepala": kepala, "jam_close": jam_close,
              "created_at": rb.get("created_at") or datetime.utcnow().isoformat(),
              "updated_at": datetime.utcnow().isoformat()}
    await db.trips.update_one({"trip_id": trip_id}, {"$set": {"rombongan": new_rb}})
    return {"ok": True, "token": token, "rombongan": new_rb}

@api_router.post("/admin/trips/{trip_id}/rombongan/regen", dependencies=[Depends(require_admin_pin)])
async def regen_rombongan_link(trip_id: str):
    """Ganti Kepala Rombongan: token lama mati, token baru dibuat (profil tetap)."""
    trip = await db.trips.find_one({"trip_id": trip_id})
    if not trip:
        raise HTTPException(404, "Trip not found")
    rb = trip.get("rombongan") or {}
    old = rb.get("token")
    disabled = rb.get("disabled_tokens") or []
    if old:
        disabled.append(old)
    rb["token"] = _secrets.token_urlsafe(16)
    rb["active"] = True
    rb["disabled_tokens"] = disabled
    rb["updated_at"] = datetime.utcnow().isoformat()
    await db.trips.update_one({"trip_id": trip_id}, {"$set": {"rombongan": rb}})
    return {"ok": True, "token": rb["token"]}

@api_router.post("/admin/trips/{trip_id}/rombongan/disable", dependencies=[Depends(require_admin_pin)])
async def disable_rombongan_link(trip_id: str):
    trip = await db.trips.find_one({"trip_id": trip_id})
    if not trip:
        raise HTTPException(404, "Trip not found")
    rb = trip.get("rombongan") or {}
    rb["active"] = False
    rb["updated_at"] = datetime.utcnow().isoformat()
    await db.trips.update_one({"trip_id": trip_id}, {"$set": {"rombongan": rb}})
    return {"ok": True}

@api_router.patch("/admin/trips/{trip_id}/rombongan/jam-close", dependencies=[Depends(require_admin_pin)])
async def set_rombongan_jam_close(trip_id: str, body: dict = Body(...)):
    jam = str(body.get("jam_close") or "20:00").strip()
    if not re.match(r"^\d{2}:\d{2}$", jam):
        raise HTTPException(400, "Format jam harus HH:MM")
    trip = await db.trips.find_one({"trip_id": trip_id})
    if not trip:
        raise HTTPException(404, "Trip not found")
    rb = trip.get("rombongan") or {}
    rb["jam_close"] = jam
    await db.trips.update_one({"trip_id": trip_id}, {"$set": {"rombongan": rb}})
    return {"ok": True, "jam_close": jam}

def _rombongan_units(trip: dict) -> list:
    """Daftar unit rombongan (finance-free). Ambil dari trip.units kalau ada,
    fallback ke unit tunggal. Lengkapi driver dari legs.drivers kalau kosong."""
    src = trip.get("units") or []
    if not src:
        src = [{"nopol": trip.get("nopol") or "", "vehicle_type": trip.get("vehicle_type") or trip.get("tipe_kendaraan") or "",
                "no_rangka": trip.get("no_rangka") or "", "driver": trip.get("nama_driver") or ""}]
    out = []
    for u in src:
        out.append({
            "nopol": u.get("nopol") or "", "vehicle_type": u.get("vehicle_type") or u.get("tipe_model") or "",
            "no_rangka": u.get("no_rangka") or "", "driver": u.get("driver") or u.get("nama_driver") or "",
            "status": u.get("status") or "",
        })
    return out

@api_router.get("/public/rombongan/{token}")
async def public_rombongan(token: str):
    """Command Center Kepala Rombongan — scope 1 assignment. Semua unit/leg/
    checkpoint/foto/dokumen, TANPA data finansial (reuse view publik yang memang
    sudah finance-free). Token stabil: leg baru otomatis muncul di sini."""
    trip = await db.trips.find_one({"rombongan.token": token})
    if not trip:
        raise HTTPException(404, "Link Kepala Rombongan tidak ditemukan")
    rb = trip.get("rombongan") or {}
    if not rb.get("active"):
        raise HTTPException(410, "Link Kepala Rombongan sudah dinonaktifkan")
    tid = trip.get("trip_id")
    view = _trip_public_view(trip)
    await _merge_task_media(tid, view)
    await _merge_task_checkpoints(tid, view)
    now = _wib_now()
    tgl = now.strftime("%Y-%m-%d")
    reports = await db.rombongan_reports.find({"trip_id": tid, "tanggal": tgl}, {"_id": 0}).to_list(1000)
    kepala = rb.get("kepala") or {}
    return {
        "ok": True, "trip_id": tid,
        "perusahaan": "PT Alyssa Auto Logistik",
        "kepala": {"nama": kepala.get("nama", ""), "no_hp": kepala.get("no_hp", "")},  # NO finance
        "jam_close": rb.get("jam_close", "20:00"),
        "rute": view.get("route") or f'{trip.get("asal_kota","")} → {trip.get("tujuan_kota","")}'.strip(" →"),
        "legs": view.get("legs", []),
        "units": _rombongan_units(trip),
        "album": view.get("album", {}),
        "handover": view.get("handover", {}),
        "daily_checkpoints": view.get("daily_checkpoints", []),
        "reports_today": reports,
        "server_wib": now.isoformat(),
        "today": tgl,
    }

class RombonganReportBody(BaseModel):
    unit_nopol: str = ""
    driver: str = ""
    status: str = ""
    lokasi: str = ""
    catatan: str = ""
    kendala: str = ""

@api_router.post("/public/rombongan/{token}/report")
async def submit_rombongan_report(token: str, body: RombonganReportBody):
    """Daily report Kepala Rombongan per unit. Append-only (history utuh, jadi
    sumber validasi Point nanti). Tandai `late` kalau lewat jam close WIB."""
    trip = await db.trips.find_one({"rombongan.token": token})
    if not trip:
        raise HTTPException(404, "Link tidak ditemukan")
    rb = trip.get("rombongan") or {}
    if not rb.get("active"):
        raise HTTPException(410, "Link sudah dinonaktifkan")
    now = _wib_now()
    tgl = now.strftime("%Y-%m-%d")
    jam_close = rb.get("jam_close", "20:00")
    late = now.strftime("%H:%M") > jam_close
    rec = {
        "id": str(uuid.uuid4()), "trip_id": trip.get("trip_id"), "token": token,
        "tanggal": tgl, "unit_nopol": (body.unit_nopol or "").strip(),
        "driver": (body.driver or "").strip(), "status": (body.status or "").strip(),
        "lokasi": (body.lokasi or "").strip(), "catatan": (body.catatan or "").strip()[:500],
        "kendala": (body.kendala or "").strip()[:500],
        "submitted_at": now.isoformat(), "submitted_hhmm": now.strftime("%H:%M"),
        "late": late, "by": "kepala_rombongan",
    }
    await db.rombongan_reports.insert_one(rec)
    rec.pop("_id", None)
    return {"ok": True, "late": late, "tanggal": tgl, "report": rec}

@api_router.get("/public/rombongan/{token}/reports")
async def list_rombongan_reports(token: str, tanggal: Optional[str] = None):
    trip = await db.trips.find_one({"rombongan.token": token})
    if not trip:
        raise HTTPException(404, "Link tidak ditemukan")
    q = {"trip_id": trip.get("trip_id")}
    if tanggal:
        q["tanggal"] = tanggal
    items = await db.rombongan_reports.find(q, {"_id": 0}).sort("submitted_at", -1).to_list(2000)
    return {"ok": True, "items": items}


async def _load_task(token: str, tab: Optional[str] = None) -> dict:
    """Ambil tugas buat endpoint publik: 404 kalau tidak ada, 410 kalau link dinonaktifkan atau
    leg-nya sudah dipilih Selesai oleh admin (link ditutup, bisa dibuka lagi dengan mengganti status leg).
    `tab` = menu yang dipakai endpoint ini; kalau menu itu dimatikan untuk peran ini -> 403."""
    t = await db.leg_tasks.find_one({"token": token})
    if not t:
        raise HTTPException(404, "Link tugas tidak ditemukan")
    if t.get("disabled"):
        raise HTTPException(410, "Link tugas sudah dinonaktifkan")
    try:
        trip = await db.trips.find_one({"trip_id": t.get("trip_id")}, {"legs": 1})
        if TR.leg_selesai((trip or {}).get("legs"), t):
            raise HTTPException(410, "Tugas ini sudah selesai. Link ditutup.")
    except HTTPException:
        raise
    except Exception as e:
        logger.warning(f"[task] gagal cek status leg: {e}")
    if tab and tab in (_role_cfg(t.get("tipe_tugas")).get("disabled_tabs") or []):
        raise HTTPException(403, "Menu ini tidak aktif untuk tugas Anda")
    return t


@api_router.get("/public/task/{token}")
async def public_get_task(token: str):
    """Halaman petugas — akses ter-scope, cuma data leg dia."""
    t = await _load_task(token)
    # tandai sudah dibuka (sekali)
    if t.get("status") == "belum_dibuka":
        now = datetime.now(timezone.utc).isoformat()
        await db.leg_tasks.update_one({"token": token}, {"$set": {"status": "sudah_dibuka", "opened_at": now}})
        t["status"] = "sudah_dibuka"
    return await _task_view(t)


@api_router.post("/public/task/{token}/upload")
async def public_task_upload(
    token: str,
    foto: UploadFile = File(...),
    catatan: str = Form(""),
):
    """ALBUM: petugas upload foto dokumentasi → task.photos + album leg (album_key
    token). TERPISAH dari checkpoint (album = dokumentasi, checkpoint = histori GPS)."""
    t = await _load_task(token, "foto")
    trip_id = t.get("trip_id")
    url = _save_upload(trip_id, f"leg/{t.get('leg_index')}/{token[:8]}", foto, ALLOWED_IMG | ALLOWED_DOC)
    now = datetime.now(timezone.utc).isoformat()
    photo = {"id": str(uuid.uuid4()), "url": url, "catatan": (catatan or "").strip()[:300], "ts": now, "source": "petugas"}
    stage = t.get("album_key") or t.get("album_stage") or "asal"   # scope: server yg nentuin, petugas nggak bisa milih
    await db.leg_tasks.update_one({"token": token}, {
        "$push": {"photos": photo},
        "$set": {"status": "dikerjakan", "updated_at": now},
    })
    await db.trips.update_one({"trip_id": trip_id}, {
        "$push": {f"album.{stage}": {"id": photo["id"], "url": url, "catatan": photo["catatan"], "uploaded_by": f"petugas:{t.get('petugas_nama','')}", "ts": now}},
        "$set": {"updated_at": now},
    })
    t = await db.leg_tasks.find_one({"token": token})
    return await _task_view(t)


@api_router.delete("/public/task/{token}/upload/{photo_id}")
async def public_task_delete_photo(token: str, photo_id: str):
    """Hapus 1 foto album yang diupload lewat link tugas (kalau salah upload).
    Dihapus dari task.photos DAN dari trip.album.{stage} biar hilang juga di
    tracking/consumen & admin. Scope: cuma foto milik token ini."""
    t = await _load_task(token, "foto")
    photos = t.get("photos") or []
    target = next((p for p in photos if p.get("id") == photo_id), None)
    if not target:
        raise HTTPException(404, "Foto tidak ditemukan")
    trip_id = t.get("trip_id")
    stage = t.get("album_key") or t.get("album_stage") or "asal"
    now = datetime.now(timezone.utc).isoformat()
    await db.leg_tasks.update_one({"token": token}, {
        "$pull": {"photos": {"id": photo_id}},
        "$set": {"updated_at": now},
    })
    # Hapus dari album trip. Entry album punya id yang SAMA dgn task photo
    # (di-stamp saat upload), jadi match by id. Fallback: bersihkan juga yg
    # url-nya sama (jaga-jaga data lama) via update terpisah.
    url = target.get("url")
    await db.trips.update_one({"trip_id": trip_id}, {
        "$pull": {f"album.{stage}": {"id": photo_id}},
        "$set": {"updated_at": now},
    })
    if url:
        await db.trips.update_one({"trip_id": trip_id}, {"$pull": {f"album.{stage}": {"url": url}}})
    t = await db.leg_tasks.find_one({"token": token})
    return await _task_view(t)


@api_router.post("/public/task/{token}/checkpoint")
async def public_task_checkpoint(
    token: str,
    jenis: str = Form(...),
    catatan: str = Form(""),
    lat: Optional[float] = Form(None),
    lng: Optional[float] = Form(None),
    acc: Optional[float] = Form(None),
    alamat: str = Form(""),
    tz_offset_min: Optional[int] = Form(None),
    foto: Optional[UploadFile] = File(None),
):
    """CHECKPOINT: histori perjalanan ber-GPS (terpisah dari album). Jenis divalidasi
    ∈ allowed_checkpoint_types token → di luar itu 403. Foto opsional.
    Peran "simple" (Driver Tujuan): GPS + foto wajib, terima mobil 1x, lalu 1 checkpoint/hari jam 08-16."""
    t = await _load_task(token)
    cfg_t = _role_cfg(t.get("tipe_tugas"))
    allowed = cfg_t["checkpoint_types"] if cfg_t.get("simple") else (t.get("allowed_checkpoint_types") or cfg_t["checkpoint_types"])
    if jenis not in allowed:
        raise HTTPException(403, "Jenis checkpoint di luar tugas Anda")
    trip_id = t.get("trip_id")
    now = datetime.now(timezone.utc).isoformat()
    if cfg_t.get("simple"):
        err = TR.cek_checkpoint(jenis, now, TR.tz_offset(tz_offset_min), t.get("checkpoints"),
                                lat is not None and lng is not None, foto is not None)
        if err:
            raise HTTPException(err[0], err[1])
    url = None
    if foto is not None:
        url = _save_upload(trip_id, f"cp/{t.get('leg_index')}/{token[:8]}", foto, ALLOWED_IMG)
    cp = {
        "checkpoint_id": str(uuid.uuid4()), "trip_id": trip_id, "route_leg_id": t.get("route_leg_id"),
        "leg_index": t.get("leg_index"), "petugas_id": t.get("petugas_id"), "petugas_nama": t.get("petugas_nama", ""),
        "tipe_tugas": t.get("tipe_tugas"), "jenis": jenis, "status": "checkpoint", "ts": now,
        "catatan": (catatan or "").strip()[:300], "alamat": (alamat or "").strip()[:200],
        "url": url, "source": "petugas_link",
    }
    if lat is not None and lng is not None:
        cp["lat"] = float(lat); cp["lng"] = float(lng)
        if acc is not None: cp["acc"] = float(acc)
    await db.leg_checkpoints.insert_one(dict(cp))
    cp.pop("_id", None)
    await db.leg_tasks.update_one({"token": token}, {
        "$push": {"checkpoints": cp}, "$set": {"status": "dikerjakan", "updated_at": now},
    })
    t = await db.leg_tasks.find_one({"token": token})
    return await _task_view(t)


@api_router.post("/public/task/{token}/document")
async def public_task_document(
    token: str,
    doc_type: str = Form(...),
    berkas: UploadFile = File(...),
):
    """DOKUMEN: scan/foto berkas (BASTK/PoD/Surat Jalan). doc_type divalidasi ∈
    allowed_document_types token → di luar itu 403."""
    t = await _load_task(token, "dokumen")
    allowed = t.get("allowed_document_types") or _role_cfg(t.get("tipe_tugas"))["document_types"]
    if doc_type not in allowed:
        raise HTTPException(403, "Jenis dokumen di luar tugas Anda")
    trip_id = t.get("trip_id")
    url = _save_upload(trip_id, f"doc/{t.get('leg_index')}/{token[:8]}", berkas, ALLOWED_IMG | ALLOWED_DOC)
    now = datetime.now(timezone.utc).isoformat()
    doc = {"id": str(uuid.uuid4()), "doc_type": doc_type, "url": url, "ts": now, "source": "petugas"}
    await db.leg_tasks.update_one({"token": token}, {
        "$push": {"documents": doc}, "$set": {"status": "dikerjakan", "updated_at": now},
    })
    await db.trips.update_one({"trip_id": trip_id}, {
        "$push": {"album.dokumen": {"id": doc["id"], "url": url, "catatan": doc_type, "uploaded_by": f"petugas:{t.get('petugas_nama','')}", "ts": now}},
        "$set": {"updated_at": now},
    })
    t = await db.leg_tasks.find_one({"token": token})
    return await _task_view(t)


class TaskSubmitBody(BaseModel):
    extra_inputs: Optional[Dict[str, Any]] = None
    selesai: bool = False
    buka_lagi: bool = False      # driver salah tekan "Tandai Tugas Selesai" / belum sampai → buka kembali


@api_router.post("/public/task/{token}/submit")
async def public_task_submit(token: str, body: TaskSubmitBody):
    """Petugas simpan input tambahan (nama kapal/voyage/penerima/ttd) & tandai selesai."""
    t = await _load_task(token)
    now = datetime.now(timezone.utc).isoformat()
    upd = {"updated_at": now}
    if body.extra_inputs:
        merged = {**(t.get("extra_inputs") or {}), **body.extra_inputs}
        upd["extra_inputs"] = merged
    if body.selesai:
        upd["status"] = "selesai"; upd["completed_at"] = now
    elif body.buka_lagi:
        if t.get("status") == "selesai":
            upd["status"] = "dikerjakan"; upd["completed_at"] = None
    else:
        if t.get("status") in ("belum_dibuka", "sudah_dibuka"):
            upd["status"] = "dikerjakan"
    await db.leg_tasks.update_one({"token": token}, {"$set": upd})
    t = await db.leg_tasks.find_one({"token": token})
    return await _task_view(t)


class KoordinatorBody(BaseModel):
    koordinator_id: Optional[str] = None
    koordinator_nama: Optional[str] = None
    koordinator_hp: Optional[str] = ""
    # Legacy fields kept for backward compat
    koordinator: Optional[str] = None

@api_router.patch("/admin/trips/{trip_id}/koordinator", dependencies=[Depends(require_admin_pin)])
async def admin_patch_trip_koordinator(trip_id: str, body: KoordinatorBody):
    """Set koordinator_id, koordinator_nama, koordinator_hp on a trip document."""
    trip = await db.trips.find_one({"trip_id": trip_id})
    if not trip:
        raise HTTPException(404, "Trip not found")
    now = datetime.utcnow().isoformat()
    upd: dict = {"updated_at": now}
    # New-style fields
    if body.koordinator_id is not None:
        upd["koordinator_id"] = body.koordinator_id.strip()
    if body.koordinator_nama is not None:
        upd["koordinator_nama"] = body.koordinator_nama.strip()
        upd["koordinator"] = body.koordinator_nama.strip()  # keep legacy field in sync
    if body.koordinator_hp is not None:
        upd["koordinator_hp"] = (body.koordinator_hp or "").strip()
    # Legacy-only path (old frontend calling with just koordinator)
    if body.koordinator is not None and body.koordinator_nama is None:
        upd["koordinator"] = body.koordinator.strip()
        upd["koordinator_nama"] = body.koordinator.strip()
    await db.trips.update_one({"trip_id": trip_id}, {"$set": upd})
    return {"ok": True, "trip_id": trip_id}


class BonusBody(BaseModel):
    bonus_daily: Optional[int] = None
    bonus_kerajinan: Optional[int] = None
    bonus_daily_bayar: Optional[bool] = None   # catat bonus harian per checkpoint ke antrean pembayaran (driver borongan)

@api_router.patch("/admin/trips/{trip_id}/bonus", dependencies=[Depends(require_admin_pin)])
async def admin_patch_trip_bonus(trip_id: str, body: BonusBody):
    """Update bonus_daily / bonus_kerajinan pada trip yang SUDAH jalan.
    Sebelumnya nilai ini cuma bisa diisi sekali waktu convert order -> trip
    (form Convert cuma tampil selagi order.status == NEW) — jadi kalau mau
    di-nol-in / diubah setelah trip aktif, nggak ada endpoint yang nyimpen
    perubahannya. Endpoint ini nutup celah itu."""
    trip = await db.trips.find_one({"trip_id": trip_id})
    if not trip:
        raise HTTPException(404, "Trip not found")
    upd: dict = {"updated_at": datetime.now(timezone.utc).isoformat()}
    if body.bonus_daily is not None:
        if body.bonus_daily < 0:
            raise HTTPException(400, "bonus_daily tidak boleh negatif")
        upd["bonus_daily"] = body.bonus_daily
    if body.bonus_kerajinan is not None:
        if body.bonus_kerajinan < 0:
            raise HTTPException(400, "bonus_kerajinan tidak boleh negatif")
        upd["bonus_kerajinan"] = body.bonus_kerajinan
    if body.bonus_daily_bayar is not None:
        upd["bonus_daily_bayar"] = bool(body.bonus_daily_bayar)
    if len(upd) == 1:
        raise HTTPException(400, "No fields to update")
    await db.trips.update_one({"trip_id": trip_id}, {"$set": upd})
    doc = await db.trips.find_one({"trip_id": trip_id})
    if doc and doc.get("bonus_daily_bayar"):
        try:   # kreditkan checkpoint yang sudah terkirim sebelum fitur dinyalakan (idempoten)
            await driver_incentive.backfill(db, doc)
        except Exception as e:
            logger.warning(f"[insentif] backfill gagal: {e}")
    return trip_doc_to_public(doc)


# ══════════════════════════════════════════════════════
# INSENTIF CHECKPOINT DRIVER (driver_incentive.py): antrean pembayaran, TANPA uang keluar otomatis.
# ══════════════════════════════════════════════════════
@api_router.get("/admin/driver-incentives", dependencies=[Depends(require_admin_pin)])
async def list_driver_incentives(status: Optional[str] = None, q: Optional[str] = None):
    return await driver_incentive.list_items(db, status if status in driver_incentive.STATUSES else None, q)


@api_router.post("/admin/driver-incentives/{item_id}/bayar", dependencies=[Depends(require_admin_pin)])
async def pay_driver_incentive(item_id: str, catatan: str = Form(""), akun_id: str = Form(""), bukti: Optional[UploadFile] = File(None)):
    url, warn = None, None
    if bukti is not None and bukti.filename:
        url, warn = _save_upload_soft("driver-incentive", item_id, bukti, ALLOWED_IMG | ALLOWED_DOC)
    try:
        res = await driver_incentive.set_status(db, item_id, "dibayar", catatan, url)
    except KeyError as e:
        raise HTTPException(404, str(e.args[0]))
    except ValueError as e:
        raise HTTPException(400, str(e))
    res["bukti_warning"] = warn
    res["wa_notif"] = await _notify_incentives_paid([res])
    if (akun_id or "").strip():     # kas: pembayaran manual mengurangi akun yang dipilih (gagal tidak membatalkan pembayaran)
        try:
            await cashbank.post_incentive(db, res, akun_id.strip(), today_wib(), url)
        except Exception as e:
            logger.warning(f"[kas] gagal catat mutasi insentif: {e}")
            res["kas_warning"] = "Tersimpan dibayar, tetapi mutasi kas gagal dicatat. Catat manual di Kas & Bank."
    return res


# Notif WhatsApp ke driver saat insentif dibayar (driver_notif.py). Aktif default; DRIVER_PAID_NOTIF=false untuk mematikan.
DRIVER_PAID_NOTIF = (os.environ.get("DRIVER_PAID_NOTIF", "true").strip().lower() not in ("false", "0", "no", "off"))


async def _notify_incentives_paid(items):
    """Kirim notif WA ke driver untuk item yang baru dibayar. Tidak pernah raise / menggagalkan pembayaran.
    Return satu kata untuk tampilan admin: terkirim | tanpa_nomor | sudah | gagal | nonaktif."""
    if not DRIVER_PAID_NOTIF:
        return "nonaktif"
    try:
        r = await driver_notif.notify_paid(db, items, wa_send)
    except Exception as e:
        logger.warning(f"[notif-driver] gagal: {e}")
        return "gagal"
    vals = set(r.values())
    for v in ("gagal", "tanpa_nomor", "terkirim", "sudah"):
        if v in vals:
            return v
    return "sudah"


payouts.ON_PAID = _notify_incentives_paid


@api_router.get("/admin/driver-wa", dependencies=[Depends(require_admin_pin)])
async def list_driver_wa():
    return {"items": await driver_notif.list_numbers(db)}


@api_router.post("/admin/driver-wa/ingatkan", dependencies=[Depends(require_admin_pin)])
async def ingatkan_driver(body: dict = Body(...)):
    """Kirim pengingat WA yang sopan ke driver / petugas untuk 1 hal yang belum dikerjakan.
    Kalau WA otomatis tidak aktif atau nomor belum ada, balikin teks (+ link wa.me kalau nomor ada)
    supaya admin tinggal kirim sendiri."""
    order_id = str(body.get("order_id") or "").strip()
    butir = str(body.get("butir") or "").strip()[:300]
    if not order_id or not butir:
        raise HTTPException(400, "order_id dan butir wajib diisi")
    order = await db.orders.find_one({"order_id": order_id}, {"_id": 0})
    if not order:
        raise HTTPException(404, "Order not found")
    legs = order.get("legs") if isinstance(order.get("legs"), list) else []
    leg = next((l for l in legs if (l.get("status") or "") not in ("", "Menunggu", "Selesai")), None) or next((l for l in legs if l.get("status") != "Selesai"), None) or {}
    kapal = str(leg.get("tipe") or "").startswith("Kapal")   # leg kapal: petugas/koordinator kapal; selain itu driver
    leg_nama = (leg.get("kord_kapal") if kapal else leg.get("driver")) or leg.get("petugas_nama") or ""
    leg_hp = (leg.get("kord_kapal_hp") if kapal else leg.get("driver_hp")) or leg.get("petugas_hp") or ""
    nama = str(body.get("driver_nama") or leg_nama or order.get("nama_driver") or "").strip()[:120]
    hp = str(body.get("no_hp") or leg_hp or "").strip()
    if not hp and (order.get("driver_id") or nama):
        drv = (await db.drivers.find_one({"driver_id": order.get("driver_id")}, {"_id": 0}) if order.get("driver_id") else None) \
            or (await db.drivers.find_one({"nama": nama}, {"_id": 0}) if nama else None) or {}
        hp = str(drv.get("no_hp") or "").strip()
    unit = " ".join(x for x in [order.get("vehicle_type") or order.get("isi_kiriman"), order.get("nopol")] if x)
    hour = (datetime.now(timezone.utc) + timedelta(hours=7)).hour      # WIB
    r = await driver_notif.remind(db, nama, hp, unit, order_id, butir, wa_send, hour=hour)
    r["driver_nama"] = nama
    to = r.get("to") or driver_notif.wa_number(hp)
    r["wa_link"] = f"https://wa.me/{to}?text={urllib.parse.quote(r['text'])}" if to and r["status"] in ("gagal", "sudah") else ""
    return r


@api_router.post("/admin/driver-wa", dependencies=[Depends(require_admin_pin)])
async def save_driver_wa(body: dict = Body(...)):
    try:
        return await driver_notif.save_number(db, str(body.get("driver_nama") or ""), str(body.get("no_hp") or ""))
    except ValueError as e:
        raise HTTPException(400, str(e))


@api_router.post("/admin/driver-incentives/{item_id}/tolak", dependencies=[Depends(require_admin_pin)])
async def reject_driver_incentive(item_id: str, catatan: str = Form("")):
    try:
        return await driver_incentive.set_status(db, item_id, "ditolak", catatan)
    except KeyError as e:
        raise HTTPException(404, str(e.args[0]))
    except ValueError as e:
        raise HTTPException(400, str(e))


@api_router.post("/admin/driver-incentives/{item_id}/reset", dependencies=[Depends(require_admin_pin)])
async def reset_driver_incentive(item_id: str):
    try:
        res = await driver_incentive.set_status(db, item_id, "menunggu")
    except KeyError as e:
        raise HTTPException(404, str(e.args[0]))
    try:    # pembayaran dibuka lagi -> mutasi kas dibatalkan (soft void)
        await cashbank.void_incentive(db, item_id)
    except Exception as e:
        logger.warning(f"[kas] gagal void mutasi insentif: {e}")
    return res


# ══════════════════════════════════════════════════════
# KAS & BANK (cashbank.py): akun, mutasi, pindah saldo, saldo dihitung ulang.
# ══════════════════════════════════════════════════════
async def _cb_guard(coro):
    try:
        return await coro
    except ValueError as e:
        raise HTTPException(400, str(e))
    except KeyError as e:
        raise HTTPException(404, str(e.args[0]))


async def _kas_sinkron(paksa=False):
    try:
        return await buku_besar.sinkron(db, today_wib(), paksa)
    except Exception as e:      # kas otomatis tidak boleh membuat halaman gagal dibuka
        logger.exception("[kas-otomatis] gagal: %s", e)
        return {"galat": str(e)[:200]}


@api_router.get("/admin/kas/buku-besar", dependencies=[Depends(require_admin_pin)])
async def get_buku_besar(dari: str = "", sampai: str = "", akun: str = ""):
    """Buku besar otomatis sejak buka buku. Disusun ulang dari transaksi, tidak ada jurnal yang diketik."""
    sync = await _kas_sinkron()
    d = await buku_besar.muat(db)
    out = buku_besar.susun(d, _supplier_job_totals, dari, sampai, akun)
    st = d["setelan"]
    out["setelan"] = {"aktif": bool(st.get("aktif")), "akun_id": st.get("akun_id") or "", "piutang_awal": int(st.get("piutang_awal") or 0)}
    out["rekening"] = [{"id": a["id"], "nama": a.get("nama"), "buku": bool(a.get("buku"))} for a in d["akun"] if not a.get("pribadi") and not a.get("sistem")]
    out["tanpa_rekening"] = len(buku_besar.rencana_kas(d)[1])
    out["galat"] = sync.get("galat", "")
    return out


@api_router.post("/admin/kas/buku-besar/setelan", dependencies=[Depends(require_admin_pin)])
async def set_buku_besar(request: Request, body: dict = Body(...)):
    """Nyalakan kas otomatis, pilih rekening operasional, isi piutang awal (password ACC Dana), atau ganti nama akun (tanpa password)."""
    isi = {}
    if "nama" in body:
        kode, nama = str(body.get("kode") or ""), re.sub(r"\s+", " ", str(body.get("nama") or "")).strip()[:60]
        if kode not in buku_besar.AKUN:
            raise HTTPException(400, "Nama rekening diubah di Kas & Bank, nama biaya di menu Biaya")
        isi[f"nama.{kode}"] = nama
    else:
        await _dana_pw_cek(body.get("password"), request)
        if body.get("aktif"):
            a = await db[cashbank.ACCOUNTS].find_one({"id": body.get("akun_id")})
            if not a or a.get("pribadi"):
                raise HTTPException(400, "Pilih rekening perusahaan yang dipakai membayar")
            if not a.get("buku"):
                raise HTTPException(400, f"Buka buku dulu untuk {a.get('nama')} di Kas & Bank")
            isi["akun_id"] = a["id"]
        isi["aktif"] = bool(body.get("aktif"))
        isi["piutang_awal"] = int(re.sub(r"\D", "", str(body.get("piutang_awal") or "")) or 0)
    await db["app_settings"].update_one(buku_besar.SETTING, {"$set": {**buku_besar.SETTING, **isi}}, upsert=True)
    return {"ok": True, "kas": await _kas_sinkron(True)}


@api_router.get("/admin/kas/accounts", dependencies=[Depends(require_admin_pin)])
async def kas_accounts():
    await _kas_sinkron()
    return await cashbank.list_accounts(db)


@api_router.post("/admin/kas/accounts", dependencies=[Depends(require_admin_pin)])
async def kas_create_account(body: dict = Body(...)):
    return await _cb_guard(cashbank.create_account(db, body.get("nama"), body.get("jenis") or "bank", body.get("saldo_awal") or 0, body.get("entity_id") or ""))


@api_router.get("/admin/kas/accounts/{account_id}/txns", dependencies=[Depends(require_admin_pin)])
async def kas_txns(account_id: str, date_from: Optional[str] = None, date_to: Optional[str] = None, include_void: bool = False, arsip: bool = False):
    return await _cb_guard(cashbank.list_txns(db, account_id, date_from, date_to, include_void, arsip))


@api_router.post("/admin/kas/txns", dependencies=[Depends(require_admin_pin)])
async def kas_add_txn(account_id: str = Form(...), arah: str = Form(...), amount: str = Form(...), tanggal: str = Form(""),
                      keterangan: str = Form(""), bukti: Optional[UploadFile] = File(None)):
    url, warn = None, None
    if bukti is not None and bukti.filename:
        url, warn = _save_upload_soft("kas", account_id, bukti, ALLOWED_IMG | ALLOWED_DOC)
    doc, _ = await _cb_guard(cashbank.add_txn(db, account_id, arah, amount, tanggal, keterangan, today_wib(), url))
    return dict(doc, bukti_warning=warn)


@api_router.post("/admin/kas/transfer", dependencies=[Depends(require_admin_pin)])
async def kas_transfer(from_id: str = Form(...), to_id: str = Form(...), amount: str = Form(...), tanggal: str = Form(""),
                       keterangan: str = Form(""), biaya_admin: str = Form("0"), bukti: Optional[UploadFile] = File(None)):
    url, warn = None, None
    if bukti is not None and bukti.filename:
        url, warn = _save_upload_soft("kas", from_id, bukti, ALLOWED_IMG | ALLOWED_DOC)
    res = await _cb_guard(cashbank.transfer(db, from_id, to_id, amount, tanggal, keterangan, today_wib(), biaya_admin, url))
    return dict(res, bukti_warning=warn)


@api_router.post("/admin/kas/accounts/{account_id}/saldo-awal", dependencies=[Depends(require_admin_pin)])
async def kas_saldo_awal(account_id: str, request: Request, body: dict = Body(...)):
    """Koreksi saldo awal: wajib alasan + password ACC Dana (uang pembuka rekening tidak boleh diubah sembarangan)."""
    await _dana_pw_cek(body.get("password"), request)
    return await _cb_guard(cashbank.set_saldo_awal(db, account_id, body.get("saldo_awal"), body.get("alasan")))


async def _hutang_supplier():
    """Sisa hutang per supplier saat ini (termasuk pajak dan alokasi Rekon), sama dengan halaman Supplier."""
    out = []
    async for s in db.supplier_profiles.find(_SUP_AKTIF, {"_id": 0}):
        sisa = sum(max(0, j.get("sisa") or 0) for j in _sup_view(s)[0])
        if sisa > 0:
            out.append({"id": s.get("id"), "nama": s.get("nama") or "-", "sisa": sisa})
    return sorted(out, key=lambda x: -x["sisa"])


@api_router.get("/admin/kas/posisi", dependencies=[Depends(require_admin_pin)])
async def kas_posisi():
    """Uang perusahaan dibanding hutang supplier yang belum lunas. Hanya baca."""
    a, h = await cashbank.list_accounts(db), await _hutang_supplier()
    hutang = sum(x["sisa"] for x in h)
    pokok = sum(int(x.get("principal") or 0) for x in await investor_loan.list_loans(db, today_wib()) if x.get("status") not in ("lunas", "void", "batal"))
    return {"kas": a["total_perusahaan"], "hutang_supplier": hutang, "jumlah_supplier": len(h), "pokok_investor": pokok, "bebas": a["total_perusahaan"] - hutang - pokok,
            "awal": await db.buku_posisi.find_one({}, {"_id": 0}, sort=[("at", -1)])}


@api_router.post("/admin/kas/buka-buku", dependencies=[Depends(require_admin_pin)])
async def kas_buka_buku(request: Request, body: dict = Body(...)):
    """Mulai buku baru: saldo nyata per rekening + foto hutang supplier saat itu. Wajib password ACC Dana. Tidak menghapus data apa pun."""
    await _dana_pw_cek(body.get("password"), request)
    res = await _cb_guard(cashbank.buka_buku(db, body.get("akun"), body.get("tanggal"), today_wib()))
    h = await _hutang_supplier()
    await db.buku_posisi.insert_one({"tanggal": res["tanggal"], "at": datetime.now(timezone.utc).isoformat(), "kas": (await cashbank.list_accounts(db))["total_perusahaan"],
                                     "hutang_supplier": sum(x["sisa"] for x in h), "rincian_hutang": h})
    return res


@api_router.post("/admin/kas/mulai", dependencies=[Depends(require_admin_pin)])
async def kas_mulai(request: Request, body: dict = Body(...)):
    """Satu langkah: buka buku semua rekening, nyalakan kas otomatis di rekening operasional, dan siapkan Link Keuangan. Sekali saja."""
    akun, ops = body.get("akun") or [], str(body.get("operasional") or "")
    if await db[cashbank.ACCOUNTS].find_one({"buku.tanggal": {"$exists": True}}):
        raise HTTPException(409, "Pembukuan sudah dimulai. Ubah saldo lewat Buka buku baru")
    dipilih = next((a for a in akun if a.get("id") == ops), None)
    if not dipilih or dipilih.get("pribadi") or str(dipilih.get("saldo") if dipilih.get("saldo") is not None else "").strip() == "":
        raise HTTPException(400, "Saldo rekening operasional belum diisi")
    res = await kas_buka_buku(request, {"akun": akun, "tanggal": body.get("tanggal"), "password": body.get("password")})
    isi = {"aktif": True, "akun_id": ops, "piutang_awal": int(re.sub(r"\D", "", str(body.get("piutang_awal") or "")) or 0)}
    await db["app_settings"].update_one(buku_besar.SETTING, {"$set": {**buku_besar.SETTING, **isi}}, upsert=True)
    await keu_link_baru({})
    return {**res, "kas": await _kas_sinkron(True)}


@api_router.post("/admin/kas/accounts/{account_id}/batal-buku", dependencies=[Depends(require_admin_pin)])
async def kas_batal_buku(account_id: str, request: Request, body: dict = Body(...)):
    await _dana_pw_cek(body.get("password"), request)
    return await _cb_guard(cashbank.batal_buku(db, account_id))


@api_router.post("/admin/kas/txns/{txn_id}/void", dependencies=[Depends(require_admin_pin)])
async def kas_void(txn_id: str, body: dict = Body(...)):
    return await _cb_guard(cashbank.void_txn(db, txn_id, body.get("alasan")))


# ══════════════════════════════════════════════════════
# DANA & MUTASI (dana.py): dana investor masuk + pindah dana antar rekening dengan pengajuan (Ulpah) -> ACC (Hermansyah, password khusus) -> transfer.
# ══════════════════════════════════════════════════════
async def _dana_pw_cek(password: str, request: Request):
    """ACC / tolak wajib password khusus ACC Dana. Belum diset = ditolak (gerbang ini tidak boleh mati)."""
    if not await invoice_pw.is_set(db, dana.PW_SETTING_ID):
        raise HTTPException(400, "Password ACC Dana belum diatur. Atur dulu di halaman Dana & Mutasi.")
    ok, hasil, sisa = await invoice_pw.verify(db, password or "", _klien(request), sid=dana.PW_SETTING_ID,
                                             tcoll=dana.PW_TOKENS, acoll=dana.PW_ATTEMPTS)
    if not ok:
        raise HTTPException(429 if sisa == 0 else 403, hasil)


# ── Link Keuangan (keuangan_link.py): istri/keuangan mengisi lewat link, Direktur menyetujui dengan password ACC Dana ──
async def _keu_token(token: str):
    if not token or not await db.keu_link.find_one({"token": str(token)[:64]}):
        raise HTTPException(404, "Link tidak berlaku. Minta link baru ke Direktur.")


_SOP = {"key": "sop_keuangan"}
_SOP_ISIAN = ("gaji_direktur", "gaji_keuangan", "batas_kasbon", "kali_potong")


async def _sop():
    d = await db["app_settings"].find_one(_SOP) or {}
    return {k: int(d.get(k) or 0) for k in _SOP_ISIAN}


@api_router.get("/admin/kas/sop", dependencies=[Depends(require_admin_pin)])
async def sop_baca():
    """Angka SOP (gaji, batas kasbon). Di bawah /admin/kas, jadi peran operasional tidak melihat nominalnya."""
    return await _sop()


@api_router.post("/admin/kas/sop", dependencies=[Depends(require_admin_pin)])
async def sop_simpan(request: Request, body: dict = Body(...), x_admin_pin: Optional[str] = Header(default=None, alias="X-Admin-Pin"),
                     authorization: Optional[str] = Header(default=None, alias="Authorization")):
    u = await _kpi_caller(request, x_admin_pin, authorization)
    if u and u.get("role") != "pemilik":
        raise HTTPException(403, "Angka SOP hanya bisa diisi Direktur")
    isi = {k: int(re.sub(r"\D", "", str(body.get(k) or "")) or 0) for k in _SOP_ISIAN}
    await db["app_settings"].update_one(_SOP, {"$set": {**_SOP, **isi}}, upsert=True)
    return await _sop()


async def _biaya_unit_daftar(order_id=None):
    f = {"order_id": order_id} if order_id else {}
    orders = [o async for o in db.orders.find(f, {"_id": 0, "order_id": 1, "trip_id": 1, "status": 1, "created_at": 1, "units": 1, "vehicle_type": 1, "tipe_model": 1, "nopol": 1, "no_rangka": 1,
                                                  "asal_kota": 1, "tujuan_kota": 1, "customer_nama": 1, "customer_id": 1, "entity_id": 1, "nama_driver": 1})]
    trips = [t async for t in db.trips.find(f, {"_id": 0, "order_id": 1, "trip_id": 1, "nama_driver": 1})]
    sup = [x async for x in db.supplier_profiles.find(_SUP_AKTIF, {"_id": 0})]
    alok = {x["id"]: _supplier_rekon_overview(x)["alloc_by_job"] for x in sup if x.get("rekon_payments")}
    return biaya_unit.daftar_unit(orders, trips, sup, lambda x, j: _supplier_job_totals(j, extra_paid=alok.get(x["id"], {}).get(j.get("id"), 0)))


@api_router.get("/admin/kas/biaya-unit", dependencies=[Depends(require_admin_pin)])
async def biaya_unit_daftar(order_id: str = ""):
    return {"unit": await _biaya_unit_daftar(order_id or None)}


@api_router.post("/admin/kas/biaya-unit", dependencies=[Depends(require_admin_pin)])
@_jobs_retry(0)
async def biaya_unit_simpan(key: str = Form(...), order_id: str = Form(...), unit_id: str = Form(...), cara: str = Form("tambahan"), kepada: str = Form(""), nominal: str = Form(""),
                            catatan: str = Form(""), job_id: str = Form(""), tanggal: str = Form(""), bukti: Optional[UploadFile] = File(None)):
    """Uangnya sudah ditransfer. cara=tambahan: HPP baru atas nama penerima, langsung lunas. cara=jatah: pembayaran di tagihan supplier unit itu."""
    u = next((x for x in await _biaya_unit_daftar(order_id) if x["unit_id"] == unit_id), None)
    if not u:
        raise HTTPException(404, "Unit tidak ditemukan di PO")
    try:
        pid = biaya_unit.id_dari(key)
    except ValueError as e:
        raise HTTPException(400, str(e))
    lama = await db.supplier_profiles.find_one({"jobs.payments.id": pid}, {"_id": 0, "id": 1, "nama": 1})
    if lama:
        return {"ok": True, "supplier_id": lama["id"], "supplier": lama["nama"], "sudah_ada": True}
    n, ket, kepada = int(re.sub(r"\D", "", nominal) or 0), re.sub(r"\s+", " ", catatan).strip()[:200], re.sub(r"\s+", " ", kepada).strip()[:100]
    if not 1000 <= n <= 1_000_000_000:
        raise HTTPException(400, "Nominal belum benar. Tulis lengkap, contoh 300.000")
    if not kepada:
        raise HTTPException(400, "Nama penerima belum diisi")
    if cara not in ("tambahan", "jatah"):
        raise HTTPException(400, "Pilih uangnya dari siapa")
    tgl = tanggal if re.match(r"^\d{4}-\d{2}-\d{2}$", tanggal or "") and tanggal <= today_wib() else today_wib()
    tag = next((x for x in u["tagihan"] if x["job_id"] == job_id), None) if cara == "jatah" else None
    if cara == "jatah":
        if not tag:
            raise HTTPException(400, "Unit ini tidak punya sisa tagihan supplier")
        if n > tag["sisa"]:
            raise HTTPException(400, f"Lebih besar dari sisa tagihan {tag['nama']}: Rp {tag['sisa']:,}".replace(",", "."))
        sup = await db.supplier_profiles.find_one({"id": tag["supplier_id"]}, {"_id": 0})
        ket = f"Ditransfer langsung ke {kepada}" + (f", {ket}" if ket else "")
    else:
        sup = await _find_or_create_supplier(kepada)
    url, warn = _save_upload_soft(sup["id"], "biaya-unit", bukti, ALLOWED_IMG | ALLOWED_DOC) if bukti is not None and bukti.filename else (None, None)
    byr, jobs, isi = biaya_unit.bayar(pid, n, tgl, ket, url), list(sup.get("jobs") or []), {}
    if tag:
        next(j for j in jobs if j.get("id") == job_id).setdefault("payments", []).append(byr)
    else:
        proj, projects = _get_or_create_active_project(sup)
        jobs.append({**biaya_unit.job("j" + pid, u, n, tgl, ket or biaya_unit.KATEGORI, proj), "payments": [byr]})
        isi["projects"] = projects
    await _jobs_commit(sup["id"], sup.get("jobs_ver"), {"jobs": jobs, **isi})
    await _kas_sinkron(True)
    return {"ok": True, "supplier_id": sup["id"], "supplier": sup["nama"], "foto_gagal": bool(warn)}


# ── Lunas satu tombol: tagihan supplier dilunasi dulu, dicocokkan dengan mutasi bank belakangan ("perlu_cek") ──
async def _lunas_mulai():
    """Tanggal buka buku; pembayaran sebelum tanggal ini tidak memotong saldo bank sekarang."""
    return buku_besar.tanggal_mulai([a async for a in db[cashbank.ACCOUNTS].find({}, {"_id": 0})]) or f"{today_wib()[:4]}-01-01"


@api_router.get("/admin/kas/lunas", dependencies=[Depends(require_admin_pin)])
async def lunas_belum_dicek():
    out = {}
    async for s in db.supplier_profiles.find({"jobs.payments.perlu_cek": True}, {"_id": 0, "id": 1, "nama": 1, "jobs": 1, "projects": 1}):
        nomor = {p.get("id"): p.get("no_faktur") or p.get("nama") or "" for p in s.get("projects") or []}
        for j in s.get("jobs") or []:
            for p in j.get("payments") or []:
                if p.get("perlu_cek"):
                    x = out.setdefault((s["id"], p["batch_id"]), {"supplier_id": s["id"], "supplier": s.get("nama") or "-", "batch_id": p["batch_id"], "no_faktur": nomor.get(j.get("project_id"), ""),
                                                                  "tanggal": p.get("tanggal") or "", "total": 0, "unit": []})
                    x["total"] += int(p.get("amount") or 0)
                    x["unit"].append(j.get("nopol") or j.get("no_rangka") or j.get("vehicle_type") or "-")
    async for d in db.doc_history.find({"jenis": "invoice", "payments.perlu_cek": True}, {"_id": 0, "id": 1, "no_dokumen": 1, "customer": 1, "payments": 1}):
        for p in d.get("payments") or []:
            if p.get("perlu_cek"):
                out[(d["id"], p["id"])] = {"supplier_id": f"invoice:{d['id']}", "supplier": d.get("customer") or "-", "batch_id": p["id"], "no_faktur": d.get("no_dokumen") or "", "tanggal": p.get("tanggal") or "",
                                           "total": int(p.get("amount") or 0), "unit": [], "masuk": True}
    return {"items": sorted(out.values(), key=lambda x: (x["tanggal"], x["supplier"]), reverse=True), "mulai": await _lunas_mulai()}


async def _lunas_invoice(ids, tgl):
    """Lunasi sisa invoice pelanggan. Pembayaran hanya ditambahkan kalau belum ada yang menambah sejak dibaca, jadi tidak dobel."""
    sisa = {x["id"]: x["sisa"] for x in (await belum_beres(730))["bayar"]}
    hasil = []
    for i in dict.fromkeys(ids):
        d = await db.doc_history.find_one({"id": i, "jenis": "invoice"}, {"_id": 0, "id": 1, "payments": 1})
        if not d or sisa.get(i, 0) <= 0:
            continue
        pay = {**invoice_payments.make_payment(sisa[i], tgl, "Transfer", "Lunas satu tombol", tgl), "perlu_cek": True, "source": "lunas-cepat"}
        r = await db.doc_history.update_one({"id": i, "jenis": "invoice", "payments": {"$size": len(d["payments"])} if d.get("payments") else {"$in": [None, []]}}, {"$push": {"payments": pay}})
        if r.modified_count:
            hasil.append({"supplier_id": f"invoice:{i}", "batch_id": pay["id"], "amount": sisa[i]})
    if not hasil:
        raise HTTPException(400, "Invoice ini sudah lunas")
    await _kas_sinkron(True)
    return {"ok": True, "total": sum(h["amount"] for h in hasil), "tanggal": tgl, "batch": [{k: h[k] for k in ("supplier_id", "batch_id")} for h in hasil], "dilewati": 0}


@api_router.post("/admin/kas/lunas", dependencies=[Depends(require_admin_pin)])
@_jobs_retry(0)
async def lunas_cepat(body: dict = Body(...)):
    """body: {items: [{supplier_id, project_id}], kapan: hari_ini | dulu | tanggal, tanggal, nominal (hanya 1 nomor; kosong = semua sisanya)}. Melunasi sisa tiap nomor. Yang sudah lunas dilewati, jadi aman tertekan dua kali."""
    kapan, pilih = body.get("kapan"), {}
    if kapan not in ("hari_ini", "dulu", "tanggal"):
        raise HTTPException(400, "Pilih dulu kapan dibayarnya")
    nominal = int(re.sub(r"\D", "", str(body.get("nominal") or "")) or 0)
    for x in (body.get("items") or [])[:200]:
        pilih.setdefault(str((x or {}).get("supplier_id") or ""), set()).add(str((x or {}).get("project_id") or ""))
    mulai = await _lunas_mulai()
    tgl = today_wib() if kapan == "hari_ini" else (datetime.strptime(mulai, "%Y-%m-%d") - timedelta(days=1)).strftime("%Y-%m-%d")
    if kapan == "tanggal":
        tgl = str(body.get("tanggal") or "")
        if not re.match(r"^\d{4}-\d{2}-\d{2}$", tgl) or tgl > today_wib():
            raise HTTPException(400, "Tanggal tidak valid atau di masa depan")
    lewat = tgl < mulai                 # dibayar sebelum buka buku: saldo bank sekarang tidak berubah
    if body.get("invoice"):
        return await _lunas_invoice([str(x) for x in body["invoice"][:200]], tgl)
    if nominal and sum(len(p) for p in pilih.values()) != 1:
        raise HTTPException(400, "Nominal sendiri hanya untuk 1 tagihan")
    siap, baru = [], 0
    for sid, pids in pilih.items():
        doc = await db.supplier_profiles.find_one({"id": sid}, {"_id": 0})
        if not doc:
            raise HTTPException(404, "Supplier tidak ditemukan")
        sisa = {(g["id"], u["id"]): u["sisa"] for g in pembelian.daftar(doc, _sup_view(doc)[0]) if g["id"] in pids for u in g["units"] if u["sisa"] > 0}
        if nominal > sum(sisa.values()) > 0:
            raise HTTPException(400, f"Lebih besar dari sisa tagihan: Rp {sum(sisa.values()):,}".replace(",", "."))
        kurang = nominal
        jobs, batch, hasil = doc.get("jobs") or [], {}, []
        for j in jobs:
            g = next((g for g, u in sisa if u == j.get("id")), None)
            if g is None:
                continue
            if lewat and str(j.get("tanggal") or "") >= mulai:
                baru += 1
                continue
            b, n = batch.setdefault(g, _gen_supplier_id()), sisa[(g, j["id"])]
            if nominal:
                n = min(n, kurang)
                kurang -= n
                if n <= 0:
                    continue
            j.setdefault("payments", []).append({"id": _gen_supplier_id(), "amount": n, "catatan": str(body.get("catatan") or "").strip()[:200] or "Lunas satu tombol", "bukti_url": None, "tanggal": tgl, "tipe": "transfer", "metode": "Transfer",
                                                 "source": "lunas-cepat", "batch_id": b, "perlu_cek": True})
            hasil.append({"supplier_id": sid, "batch_id": b, "amount": n})
        if hasil:
            siap.append((sid, doc.get("jobs_ver"), jobs, hasil))
    semua = [h for x in siap for h in x[3]]
    if not semua:
        raise HTTPException(400, "Pembeliannya tahun ini, jadi pilih Hari ini" if baru else "Sudah lunas semua")
    total = sum(h["amount"] for h in semua)
    st = await db["app_settings"].find_one(buku_besar.SETTING) or {}
    if not lewat and st.get("aktif"):
        await _kas_sinkron(True)
        a = next((x for x in (await cashbank.list_accounts(db))["items"] if x["id"] == st.get("akun_id")), None)
        if a and total > a["saldo"]:
            raise HTTPException(400, f"Saldo {a['nama']} tinggal Rp {a['saldo']:,} dan tidak cukup untuk Rp {total:,}. ".replace(",", ".") + f"Kalau ini sebenarnya sudah dibayar dulu, pilih Sebelum {mulai[:4]}")
    for sid, ver, jobs, _ in siap:
        await _jobs_commit(sid, ver, {"jobs": jobs})
    await _kas_sinkron(True)
    return {"ok": True, "total": total, "tanggal": tgl, "batch": [dict(t) for t in {(("supplier_id", h["supplier_id"]), ("batch_id", h["batch_id"])) for h in semua}], "dilewati": baru}


@api_router.get("/admin/kas/bayar-supplier/{supplier_id}", dependencies=[Depends(require_admin_pin)])
async def riwayat_bayar_nomor(supplier_id: str, project_id: str = ""):
    """Pembayaran satu nomor pembelian, per transfer. Yang dari Rekon hanya bisa diubah di Rekon (hapus = false)."""
    doc = await db.supplier_profiles.find_one({"id": supplier_id}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Supplier tidak ditemukan")
    g = next((x for x in pembelian.daftar(doc, _sup_view(doc)[0]) if x["id"] == project_id), None)
    if not g:
        raise HTTPException(404, "Pembelian tidak ditemukan")
    ids, out = {u["id"] for u in g["units"]}, {}
    for j in doc.get("jobs") or []:
        for p in j.get("payments") or []:
            k = p.get("batch_id") or p.get("id")
            x = out.setdefault(k, {"id": k, "tanggal": p.get("tanggal") or "", "jumlah": 0, "nomor_lain": False, "catatan": p.get("catatan") or "", "bukti_url": p.get("bukti_url"), "perlu_cek": bool(p.get("perlu_cek")), "hapus": True, "ini": False})
            if j.get("id") in ids:
                x["jumlah"] += int(p.get("amount") or 0)
                x["ini"] = True
            else:
                x["nomor_lain"] = True
    for p in doc.get("rekon_payments") or []:
        n = sum(int(a.get("amount") or 0) for a in p.get("allocations") or [] if a.get("job_id") in ids)
        if n > 0 and p.get("status") != "reversed":
            out[p.get("id")] = {"id": p.get("id"), "tanggal": p.get("tanggal") or "", "jumlah": n, "nomor_lain": False, "catatan": "Dari Rekon bank", "bukti_url": None, "perlu_cek": False, "hapus": False, "ini": True}
    return {**g, "bayar": sorted([{k: v for k, v in x.items() if k != "ini"} for x in out.values() if x["ini"]], key=lambda x: x["tanggal"], reverse=True)}


@api_router.post("/admin/kas/lunas/{supplier_id}/{batch_id}/{aksi}", dependencies=[Depends(require_admin_pin)])
@_jobs_retry()
async def lunas_putus(supplier_id: str, batch_id: str, aksi: str, request: Request, body: dict = Body(default={})):
    """cocok (boleh sekaligus membetulkan tanggal) atau batal (tagihan kembali belum lunas)."""
    if aksi not in ("cocok", "batal"):
        raise HTTPException(404, "Aksi tidak dikenal")
    tgl = str(body.get("tanggal") or "")
    if tgl and (not re.match(r"^\d{4}-\d{2}-\d{2}$", tgl) or tgl > today_wib()):
        raise HTTPException(400, "Tanggal tidak valid atau di masa depan")
    if supplier_id.startswith("invoice:"):
        f = {"id": supplier_id[8:], "payments": {"$elemMatch": {"id": batch_id, "perlu_cek": True}}}
        if not await db.doc_history.find_one(f, {"_id": 0, "id": 1}):
            raise HTTPException(404, "Pembayaran ini sudah dicek atau dibatalkan")
        if aksi == "batal":
            await delete_invoice_payment(f["id"], batch_id)
        else:
            await db.doc_history.update_one(f, {"$set": {"payments.$.perlu_cek": False, **({"payments.$.tanggal": tgl} if tgl else {})}})
        await _kas_sinkron(True)
        return {"ok": True}
    doc = await db.supplier_profiles.find_one({"id": supplier_id}, {"_id": 0}) or {}
    jobs, kena = doc.get("jobs") or [], []
    for j in jobs:
        for p in list(j.get("payments") or []):
            if p.get("batch_id") == batch_id and p.get("perlu_cek"):
                kena.append({"job_id": j.get("id"), **p})
                if aksi == "batal":
                    j["payments"].remove(p)
                else:
                    p.update({"perlu_cek": False, "tanggal": tgl or p.get("tanggal")})
    if not kena:
        raise HTTPException(404, "Pembayaran ini sudah dicek atau dibatalkan")
    await _jobs_commit(supplier_id, doc.get("jobs_ver"), {"jobs": jobs})
    if aksi == "batal":
        for k in kena:
            await supplier_audit.write(db, "payment.delete", await _audit_actor(request), supplier_id=supplier_id, job_id=k["job_id"], payment_id=k["id"], reason="Lunas satu tombol dibatalkan", before=[k])
    await _kas_sinkron(True)
    return {"ok": True}


@api_router.get("/keuangan-link/{token}")
async def keu_buka(token: str):
    """Tanpa login: hanya nama rekening dan pengajuan. Saldo, hutang, dan data lain tidak ikut."""
    await _keu_token(token)
    akun = [{"id": a["id"], "nama": a.get("nama")} async for a in db[cashbank.ACCOUNTS].find({"aktif": {"$ne": False}, "sistem": {"$in": ["", None]}})]
    return {"jenis": keuangan_link.JENIS, "akun_biaya": keuangan_link.AKUN_BIAYA, "catatan": await keuangan_link.catatan_lama(db), "rutin": await keuangan_link.daftar_rutin(db, today_wib()), "orang": keuangan_link.ORANG, "akun": akun, "sop": await _sop(), "sudah_lapor": [x["akun_id"] async for x in db[keuangan_link.SALDO].find({"tanggal": today_wib()})],
            "transfer": [keuangan_link.publik(x) for x in await keuangan_link.daftar(db, ["disetujui"])],
            "riwayat": [keuangan_link.publik(x) for x in await keuangan_link.daftar(db, ["menunggu", "ditolak", "ditransfer", "dibatalkan"], 12)]}


@api_router.post("/keuangan-link/{token}/ajukan")
async def keu_ajukan(token: str, key: str = Form(...), jenis: str = Form(...), kepada: str = Form(""), nominal: str = Form(""), keterangan: str = Form(""), kategori: str = Form(""),
                     foto: Optional[UploadFile] = File(None)):
    await _keu_token(token)
    url, warn = (_save_upload_soft("keuangan", "pengajuan", foto, ALLOWED_IMG | ALLOWED_DOC)) if foto is not None and foto.filename else (None, None)
    x = await _cb_guard(keuangan_link.ajukan(db, key, jenis, kepada, nominal, keterangan, url, today_wib(), kategori))
    return {"ok": True, "pengajuan": keuangan_link.publik(x), "foto_gagal": bool(warn)}


@api_router.post("/keuangan-link/{token}/rutin")
async def keu_rutin_simpan(token: str, body: dict = Body(...)):
    await _keu_token(token)
    return await _cb_guard(keuangan_link.simpan_rutin(db, body.get("nama"), body.get("nominal"), body.get("tgl"), body.get("kepada"), body.get("id")))


@api_router.delete("/keuangan-link/{token}/rutin/{rid}")
async def keu_rutin_hapus(token: str, rid: str):
    await _keu_token(token)
    return await _cb_guard(keuangan_link.hapus_rutin(db, rid))


@api_router.post("/keuangan-link/{token}/rutin/{rid}/ajukan")
async def keu_rutin_ajukan(token: str, rid: str):
    await _keu_token(token)
    return {"ok": True, "pengajuan": keuangan_link.publik(await _cb_guard(keuangan_link.ajukan_rutin(db, rid, today_wib())))}


@api_router.post("/keuangan-link/{token}/transfer/{pid}")
async def keu_transfer(token: str, pid: str, bukti: Optional[UploadFile] = File(None)):
    await _keu_token(token)
    url, warn = (_save_upload_soft("keuangan", "bukti", bukti, ALLOWED_IMG | ALLOWED_DOC)) if bukti is not None and bukti.filename else (None, None)
    x = await _cb_guard(keuangan_link.ditransfer(db, pid, url, today_wib()))
    return {"ok": True, "pengajuan": keuangan_link.publik(x), "foto_gagal": bool(warn)}


@api_router.post("/keuangan-link/{token}/saldo")
async def keu_saldo(token: str, body: dict = Body(...)):
    await _keu_token(token)
    return await _cb_guard(keuangan_link.lapor_saldo(db, body.get("akun_id"), body.get("saldo"), today_wib()))


@api_router.get("/admin/kas/keuangan", dependencies=[Depends(require_admin_pin)])
async def keu_admin():
    saldo = [x async for x in db[keuangan_link.SALDO].find({}, {"_id": 0}).sort("at", -1).limit(7)]
    return {"token": ((await db.keu_link.find_one({})) or {}).get("token"), "jenis": keuangan_link.JENIS, "kategori": keuangan_link.KATEGORI, "akun_biaya": [k for v in keuangan_link.AKUN_BIAYA.values() for k, _, _ in v],
            "menunggu": await keuangan_link.daftar(db, ["menunggu"], 50), "disetujui": await keuangan_link.daftar(db, ["disetujui"], 50),
            "selesai": await keuangan_link.daftar(db, ["ditransfer"], 15), "saldo": saldo, "kasbon": await keuangan_link.kasbon(db), "gaji": await keuangan_link.gaji_ringkas(db, await _sop(), today_wib())}


@api_router.post("/admin/kas/gaji", dependencies=[Depends(require_admin_pin)])
async def gaji_bayar(request: Request, body: dict = Body(...)):
    """Setujui gaji minggu ini (password ACC Dana). Gaji yang diisi disimpan jadi bawaan minggu berikutnya."""
    await _dana_pw_cek(body.get("password"), request)
    x = await _cb_guard(keuangan_link.bayar_gaji(db, body.get("orang"), body.get("gaji"), body.get("potong"), body.get("akun_id"), today_wib()))
    await db["app_settings"].update_one(_SOP, {"$set": {**_SOP, keuangan_link.GAJI[x["orang"]][0]: x["gaji"]}}, upsert=True)
    return x


@api_router.post("/admin/kas/keuangan/link", dependencies=[Depends(require_admin_pin)])
async def keu_link_baru(body: dict = Body(default={})):
    if body.get("ganti") is True:
        await db.keu_link.delete_many({})
    if not await db.keu_link.find_one({}):
        await db.keu_link.insert_one({"token": _secrets.token_urlsafe(16), "dibuat": datetime.now(timezone.utc).isoformat()})
    return {"token": (await db.keu_link.find_one({}))["token"]}


@api_router.post("/admin/kas/keuangan/{pid}/{aksi}", dependencies=[Depends(require_admin_pin)])
async def keu_putus(pid: str, aksi: str, request: Request, body: dict = Body(default={})):
    """setujui / tolak / batalkan. Setujui dan batalkan menyangkut uang keluar, jadi wajib password ACC Dana."""
    if aksi not in ("setujui", "tolak", "batalkan"):
        raise HTTPException(404, "Aksi tidak dikenal")
    if aksi != "tolak":
        await _dana_pw_cek(body.get("password"), request)
    if aksi == "setujui":
        return await _cb_guard(keuangan_link.setujui(db, pid, body.get("akun_id"), body.get("kategori")))
    return await _cb_guard((keuangan_link.tolak if aksi == "tolak" else keuangan_link.batalkan)(db, pid, body.get("alasan")))


@api_router.get("/admin/dana", dependencies=[Depends(require_admin_pin)])
async def dana_overview():
    return {"pengajuan": await dana.list_requests(db), "investor": [t for t in await dana.investor_list(db) if not t.get("void")],
            "pengaju": dana.PENGAJU, "penyetuju": dana.PENYETUJU, "pw_set": await invoice_pw.is_set(db, dana.PW_SETTING_ID)}


@api_router.post("/admin/dana/pengajuan", dependencies=[Depends(require_admin_pin)])
async def dana_pengajuan(body: dict = Body(...)):
    await db.doc_counters.update_one({"_id": "dana"}, {"$inc": {"seq": 1}}, upsert=True)
    seq = int(((await db.doc_counters.find_one({"_id": "dana"})) or {}).get("seq") or 1)
    return await _cb_guard(dana.create_request(db, body.get("from_id"), body.get("to_id"), body.get("amount"),
                                               body.get("keperluan"), body.get("tanggal"), today_wib(), seq))


@api_router.post("/admin/dana/{rid}/acc", dependencies=[Depends(require_admin_pin)])
async def dana_acc(rid: str, request: Request, body: dict = Body(...)):
    await _dana_pw_cek(body.get("password"), request)
    return await _cb_guard(dana.acc(db, rid, body.get("catatan") or ""))


@api_router.post("/admin/dana/{rid}/tolak", dependencies=[Depends(require_admin_pin)])
async def dana_tolak(rid: str, request: Request, body: dict = Body(...)):
    await _dana_pw_cek(body.get("password"), request)
    return await _cb_guard(dana.tolak(db, rid, body.get("alasan")))


@api_router.post("/admin/dana/{rid}/batal", dependencies=[Depends(require_admin_pin)])
async def dana_batal(rid: str, body: dict = Body(...)):
    return await _cb_guard(dana.batalkan(db, rid, body.get("alasan")))


@api_router.post("/admin/dana/{rid}/transfer", dependencies=[Depends(require_admin_pin)])
async def dana_transfer(rid: str, tanggal: str = Form(""), biaya_admin: str = Form("0"), bukti: Optional[UploadFile] = File(None)):
    url, warn = None, None
    if bukti is not None and bukti.filename:
        url, warn = _save_upload_soft("dana", rid, bukti, ALLOWED_IMG | ALLOWED_DOC)
    r = await _cb_guard(dana.konfirmasi_transfer(db, rid, tanggal, biaya_admin, url, today_wib()))
    return dict(r, bukti_warning=warn)


@api_router.post("/admin/dana/investor", dependencies=[Depends(require_admin_pin)])
async def dana_investor(account_id: str = Form(...), investor: str = Form(...), amount: str = Form(...), tanggal: str = Form(""),
                        catatan: str = Form(""), jenis: str = Form("modal"), rate_pct: str = Form(""), bukti: Optional[UploadFile] = File(None)):
    url, warn = None, None
    if bukti is not None and bukti.filename:
        url, warn = _save_upload_soft("dana", account_id, bukti, ALLOWED_IMG | ALLOWED_DOC)
    t = await _cb_guard(dana.investor_masuk(db, account_id, investor, amount, tanggal, catatan, url, today_wib(), jenis=jenis, rate_pct=rate_pct))
    return dict(t, bukti_warning=warn)


@api_router.get("/admin/dana/pinjaman", dependencies=[Depends(require_admin_pin)])
async def dana_pinjaman_list():
    return {"items": await investor_loan.list_loans(db, today_wib())}


@api_router.post("/admin/dana/pinjaman/{lid}/imbal", dependencies=[Depends(require_admin_pin)])
async def dana_pinjaman_imbal(lid: str, request: Request, body: dict = Body(...)):
    await _dana_pw_cek(body.get("password"), request)
    return await _cb_guard(investor_loan.bayar_imbal(db, lid, body.get("periode"), body.get("account_id"), body.get("tanggal"), today_wib()))


@api_router.post("/admin/dana/pinjaman/{lid}/pemberitahuan", dependencies=[Depends(require_admin_pin)])
async def dana_pinjaman_notice(lid: str, body: dict = Body(...)):
    return await _cb_guard(investor_loan.pemberitahuan(db, lid, body.get("tanggal"), today_wib()))


@api_router.post("/admin/dana/pinjaman/{lid}/lunasi", dependencies=[Depends(require_admin_pin)])
async def dana_pinjaman_lunasi(lid: str, request: Request, body: dict = Body(...)):
    await _dana_pw_cek(body.get("password"), request)
    return await _cb_guard(investor_loan.lunasi(db, lid, body.get("account_id"), body.get("tanggal"), today_wib()))


@api_router.get("/admin/dana/laporan", dependencies=[Depends(require_admin_pin)])
async def dana_laporan(dari: str = "", sampai: str = ""):
    return await dana.laporan(db, dari, sampai)


@api_router.get("/admin/dana-pw/status", dependencies=[Depends(require_admin_pin)])
async def dana_pw_status():
    return {"set": await invoice_pw.is_set(db, dana.PW_SETTING_ID)}


@api_router.post("/admin/dana-pw/set", dependencies=[Depends(require_admin_pin)])
async def dana_pw_set(body: dict = Body(...)):
    ok, pesan = await invoice_pw.set_password(db, body.get("new_password"), body.get("current_password"), by="dana",
                                              sid=dana.PW_SETTING_ID, tcoll=dana.PW_TOKENS)
    if not ok:
        raise HTTPException(400, pesan)
    return {"ok": True, "message": pesan}


# ══════════════════════════════════════════════════════════════════════
# REKON BANK (rekon_bank.py, port dari Felis): rekening koran BCA (PDF) -> simpan tanpa duplikat -> cari. Tab "Rekon-Audit".
# ══════════════════════════════════════════════════════════════════════
def _rb_guard_http(e):
    if isinstance(e, rekon_bank.KonflikRekening):
        return HTTPException(409, str(e))
    if isinstance(e, (rekon_bank.GalatInput, rekon_bank.P.GalatFormat)):
        return HTTPException(422 if isinstance(e, rekon_bank.P.GalatFormat) else 400, str(e))
    return None


async def _rb_baca(berkas: UploadFile) -> bytes:
    data = await berkas.read()
    if len(data) > rekon_bank.P.BATAS_UKURAN:
        raise HTTPException(413, f"Berkas melebihi {rekon_bank.P.BATAS_UKURAN // 1024 // 1024} MB.")
    return data


@api_router.get("/admin/rekon-bank/entitas", dependencies=[Depends(require_admin_pin)])
async def rekon_bank_entitas():
    return {"items": rekon_bank.daftar_entitas()}


@api_router.post("/admin/rekon-bank/periode", dependencies=[Depends(require_admin_pin)])
async def rekon_bank_periode(berkas: UploadFile = File(...)):
    """Baca periode & jumlah transaksi TANPA menyimpan apa pun (untuk mengurutkan batch & memeriksa batas)."""
    try:
        return await rekon_bank.periksa_berkas(await _rb_baca(berkas), berkas.filename or "berkas.pdf")
    except Exception as e:
        h = _rb_guard_http(e)
        if h:
            raise h
        raise


@api_router.post("/admin/rekon-bank/unggah", dependencies=[Depends(require_admin_pin)])
async def rekon_bank_unggah(entitas: str = Form(""), berkas: UploadFile = File(...)):
    try:
        return await rekon_bank.simpan_unggahan(db, await _rb_baca(berkas), berkas.filename or "berkas.pdf", entitas)
    except Exception as e:
        h = _rb_guard_http(e)
        if h:
            raise h
        raise


@api_router.get("/admin/rekon-bank/riwayat", dependencies=[Depends(require_admin_pin)])
async def rekon_bank_riwayat(entitas: str = ""):
    try:
        return await rekon_bank.riwayat(db, entitas or None)
    except rekon_bank.GalatInput as e:
        raise HTTPException(400, str(e))


@api_router.get("/admin/rekon-bank/transaksi", dependencies=[Depends(require_admin_pin)])
async def rekon_bank_transaksi(cari: str = "", entitas: str = "", bulan: str = "", tahun: str = "", dari: str = "", sampai: str = "",
                               hanya_debit: str = "", arah: str = "", tautan: str = "", limit: int = 200, skip: int = 0):
    try:
        hasil = await rekon_bank.cari_transaksi(db, {"cari": cari, "entitas": entitas, "bulan": bulan, "tahun": tahun, "dari": dari,
                                                     "sampai": sampai, "hanya_debit": hanya_debit, "arah": arah, "tautan": tautan}, limit, skip)
        return await rekon_tautan.tempel(db, hasil)
    except rekon_bank.GalatInput as e:
        raise HTTPException(400, str(e))


@api_router.get("/admin/rekon-bank/laporan", dependencies=[Depends(require_admin_pin)])
async def rekon_bank_laporan(cari: str = "", entitas: str = "", bulan: str = "", tahun: str = "", dari: str = "", sampai: str = "",
                             hanya_debit: str = "", arah: str = "", tautan: str = ""):
    """PDF A4 berisi SELURUH transaksi yang cocok dengan filter (bukan satu halaman layar). Dibuat di server."""
    try:
        hasil = await rekon_bank.semua_transaksi(db, {"cari": cari, "entitas": entitas, "bulan": bulan, "tahun": tahun, "dari": dari,
                                                      "sampai": sampai, "hanya_debit": hanya_debit, "arah": arah, "tautan": tautan})
        await rekon_tautan.tempel(db, hasil)
    except rekon_bank.GalatInput as e:
        raise HTTPException(400, str(e))
    pdf = await asyncio.to_thread(rekon_laporan.buat_pdf, hasil)   # CPU-bound: jangan memblok event loop
    nama = rekon_laporan.nama_berkas(hasil["kriteria"])
    return Response(content=pdf, media_type="application/pdf", headers={"Content-Disposition": f'attachment; filename="{nama}"',
                                                                      "Access-Control-Expose-Headers": "Content-Disposition"})


# ── Tahap 2: tautan transaksi bank -> supplier, HANYA sebagai bukti (tidak menyentuh pembayaran/sisa supplier) ──
def _rt_http(e):
    if isinstance(e, rekon_tautan.TidakDitemukan):
        return HTTPException(404, str(e))
    if isinstance(e, rekon_tautan.Konflik):
        return HTTPException(409, str(e))
    if isinstance(e, rekon_bank.GalatInput):
        return HTTPException(400, str(e))
    return None


class RekonTautanBody(BaseModel):
    transaksi_id: str
    supplier_id: str
    catatan: str = ""
    alasan: str = ""
    catat_pembayaran: bool = False      # True: sekaligus catat sebagai pembayaran supplier (uang keluar saja)
    job_ids: List[str] = []             # unit/tagihan yang dicentang untuk dilunasi dari transfer ini
    pembayaran_kembali_id: str = ""     # uang MASUK: pembayaran supplier (rekon_payments.id) yang dikembalikan, untuk dikoreksi


@api_router.get("/admin/rekon-bank/supplier", dependencies=[Depends(require_admin_pin)])
async def rekon_bank_supplier(q: str = ""):
    return await rekon_tautan.cari_supplier(db, q)


def _rb_btid(transaksi_id: str) -> str:
    """ID pembayaran rekon untuk satu baris transaksi bank Rekon-Audit (awalan rb- agar tak bentrok dengan ID dari Felis)."""
    return f"rb-{transaksi_id}"


def _rb_unit_terbuka(sup: dict, own: Optional[dict] = None) -> list:
    """Unit supplier yang MASIH ada sisa tagihan, dengan label untuk dicentang. `own` = alokasi pembayaran ini sendiri
    (tidak dihitung sebagai sudah membayar)."""
    jobs = {j.get("id"): j for j in (sup.get("jobs") or [])}
    out = []
    for jid, sisa, pid in _rekon_job_rows(sup, own):
        if (sisa or 0) <= 0 or jid not in jobs:
            continue
        j = jobs[jid]
        out.append({"job_id": jid, "sisa": int(sisa), "project_id": pid,
                    "nopol": j.get("nopol") or "", "no_rangka": j.get("no_rangka") or "", "vehicle_type": j.get("vehicle_type") or "",
                    "asal_kota": j.get("asal_kota") or "", "tujuan_kota": j.get("tujuan_kota") or "",
                    "no_invoice": j.get("no_invoice_supplier") or "", "tanggal": j.get("tanggal") or ""})
    return out


@api_router.get("/admin/rekon-bank/supplier/{supplier_id}/unit-terbuka", dependencies=[Depends(require_admin_pin)])
async def rekon_bank_unit_terbuka(supplier_id: str):
    """Unit supplier yang belum lunas, untuk dicentang saat Hubungkan (READ-ONLY)."""
    try:
        sup0 = await rekon_tautan._supplier(db, supplier_id)
    except Exception as e:
        h = _rt_http(e)
        if h:
            raise h
        raise
    sup = await db.supplier_profiles.find_one({"id": sup0["id"]}, {"_id": 0})
    items = _rb_unit_terbuka(sup)
    return {"supplier": {"id": sup0["id"], "nama": sup0["nama"]}, "items": items, "total_sisa": sum(x["sisa"] for x in items)}


class RekonPratinjauBayar(BaseModel):
    transaksi_id: str
    supplier_id: str
    job_ids: List[str] = []


@api_router.post("/admin/rekon-bank/tautan/pratinjau-bayar", dependencies=[Depends(require_admin_pin)])
async def rekon_bank_pratinjau_bayar(body: RekonPratinjauBayar):
    """Pembagian transfer ke unit yang dicentang (READ-ONLY, tidak menyimpan apa pun)."""
    try:
        t = await rekon_tautan._transaksi(db, body.transaksi_id)
        rekon_tautan.layak_ditautkan(t)
        arah, nominal = rekon_tautan.arah_dan_nominal(t)
        if arah != "keluar":
            raise rekon_bank.GalatInput("Hanya uang keluar yang dicatat sebagai pembayaran supplier.")
        sup0 = await rekon_tautan._supplier(db, body.supplier_id)
    except Exception as e:
        h = _rt_http(e)
        if h:
            raise h
        raise
    sup = await db.supplier_profiles.find_one({"id": sup0["id"]}, {"_id": 0})
    pilih = set(body.job_ids or [])
    buka = {x["job_id"]: x for x in _rb_unit_terbuka(sup) if x["job_id"] in pilih}
    amt = int(round(nominal))
    res = rekon_sync.smart_allocations([(j, buka[j]["sisa"], buka[j]["project_id"]) for j in buka], amt) if buka else {"allocations": [], "method": "kosong", "note": "Belum ada unit yang dicentang."}
    alok = [{**a, **{k: buka[a["job_id"]][k] for k in ("nopol", "no_rangka", "vehicle_type", "asal_kota", "tujuan_kota", "no_invoice")}} for a in res["allocations"]]
    total = sum(a["amount"] for a in alok)
    return {"nominal": amt, "allocations": alok, "total": total, "sisa_uang": amt - total, "method": res.get("method"), "note": res.get("note")}


async def _rb_catat_pembayaran(t: dict, supplier_id: str, nominal: float, job_ids: list) -> dict:
    """Catat transfer bank ini sebagai PEMBAYARAN supplier lewat jalur Rekon yang sudah ada (rekon_sync), lalu bagi ke unit
    yang dicentang. Idempoten per transaksi; biaya admin dan uang masuk sudah ditolak sebelum sampai sini."""
    btid = _rb_btid(t["id"])
    amt = int(round(nominal))
    res = await rekon_sync.ingest_transaction(db, {
        "bank_transaction_id": btid, "idempotency_key": btid, "supplier_id": supplier_id, "nominal": amt,
        "tanggal": t["tanggal"], "source_entity": t.get("entitas"), "deskripsi_bank": t.get("keterangan") or "",
        "referensi_bank": t.get("referensi") or "", "source_account_number": t.get("no_rekening") or ""})
    st = res.get("status")
    pid = res.get("rekon_payment_id")
    if st == "reversed":      # pernah ditautkan lalu dilepas: hidupkan lagi pembayaran lamanya (alokasi lama dikosongkan)
        r = await rekon_sync.restore_import(db, btid)
        if r.get("status") != "restored":
            return {"status": "error", "reason": f"Pembayaran lama tidak bisa dipulihkan ({r.get('status')})."}
        pid = r.get("rekon_payment_id")
        if r.get("supplier_id") != supplier_id:
            c = await rekon_sync.apply_correction(db, btid, supplier_id, "Tautan ulang ke supplier lain")
            if c.get("status") != "moved":
                return {"status": "error", "reason": f"Pembayaran lama tidak bisa dipindah ({c.get('status')})."}
        st = "created"
    elif st == "already_processed":
        rec = await db[rekon_sync.IMPORTS_COLLECTION].find_one({"bank_transaction_id": btid}, {"_id": 0}) or {}
        pid = rec.get("rekon_payment_id")
        if rec.get("supplier_id") and rec.get("supplier_id") != supplier_id:
            c = await rekon_sync.apply_correction(db, btid, supplier_id, "Tautan ulang ke supplier lain")
            if c.get("status") != "moved":
                return {"status": "error", "reason": f"Pembayaran lama tidak bisa dipindah ({c.get('status')})."}
    elif st != "created":
        return {"status": "error", "reason": res.get("reason") or res.get("error") or st}
    if res.get("perlu_verifikasi"):
        return {"status": "perlu_verifikasi", "rekon_payment_id": pid, "amount": amt, "allocated": 0, "unallocated": amt,
                "note": "Ada transfer lain dengan tanggal dan nominal yang sama. Pembayaran ditahan di Perlu Verifikasi sampai Anda putuskan."}
    alok, method, note = [], "kosong", "Belum ada unit yang dicentang: pembayaran masuk sebagai Belum Dialokasikan."
    pilih = set(job_ids or [])
    if pilih:
        sup = await db.supplier_profiles.find_one({"id": supplier_id}, {"_id": 0})
        pay = next((p for p in (sup.get("rekon_payments") or []) if p.get("id") == pid), None) or {}
        own = {a.get("job_id"): int(a.get("amount") or 0) for a in (pay.get("allocations") or []) if a.get("job_id")}
        buka = [(x["job_id"], x["sisa"], x["project_id"]) for x in _rb_unit_terbuka(sup, own) if x["job_id"] in pilih]
        hasil = rekon_sync.smart_allocations(buka, amt)
        alok, method, note = hasil["allocations"], hasil.get("method"), hasil.get("note")
        if alok:
            out = await rekon_sync.allocate_payment(db, supplier_id, pid, alok)
            if out.get("error"):
                return {"status": "error", "reason": out["error"]}
    total = sum(a["amount"] for a in alok)
    return {"status": "dicatat", "rekon_payment_id": pid, "amount": amt, "allocated": total, "unallocated": amt - total,
            "units": len(alok), "method": method, "note": note}


class RekonMassalBody(BaseModel):
    transaksi_ids: List[str]
    supplier_id: str
    job_ids: List[str] = []
    catatan: str = ""


MAKS_MASSAL = 50


def _rb_rencana_massal(buka: list, transfers: list) -> list:
    """Simulasi (PURE) membagi beberapa transfer BERURUTAN tanggal ke unit yang dicentang: tiap transfer memakai sisa yang
    tertinggal setelah transfer sebelumnya, persis seperti saat benar-benar dicatat satu per satu.
    buka = hasil _rb_unit_terbuka yang sudah disaring; transfers = [(id, tanggal, nominal_int)]."""
    sisa = {x["job_id"]: x["sisa"] for x in buka}
    proj = {x["job_id"]: x["project_id"] for x in buka}
    urut = [x["job_id"] for x in buka]
    out = []
    for tid, tgl, amt in transfers:
        rows = [(j, sisa[j], proj[j]) for j in urut if sisa[j] > 0]
        res = rekon_sync.smart_allocations(rows, amt) if rows else {"allocations": [], "method": "kosong", "note": "Tidak ada sisa tagihan di unit yang dicentang."}
        for a in res["allocations"]:
            sisa[a["job_id"]] -= a["amount"]
        total = sum(a["amount"] for a in res["allocations"])
        out.append({"transaksi_id": tid, "tanggal": tgl, "nominal": amt, "allocations": res["allocations"], "total": total,
                    "sisa_uang": amt - total, "method": res.get("method"), "note": res.get("note")})
    return out


async def _rb_muat_massal(transaksi_ids, supplier_id, job_ids):
    """Validasi SEMUA transfer sebelum menyimpan apa pun: satu yang tidak layak membatalkan seluruh permintaan."""
    ids = list(dict.fromkeys(str(i).strip() for i in (transaksi_ids or []) if str(i).strip()))
    if not ids:
        raise rekon_bank.GalatInput("Pilih minimal 1 transfer.")
    if len(ids) > MAKS_MASSAL:
        raise rekon_bank.GalatInput(f"Maksimal {MAKS_MASSAL} transfer sekali hubungkan.")
    sup0 = await rekon_tautan._supplier(db, supplier_id)
    sup = await db.supplier_profiles.find_one({"id": sup0["id"]}, {"_id": 0})
    ada = {j.get("id") for j in (sup.get("jobs") or [])}
    if any(j not in ada for j in (job_ids or [])):
        raise rekon_bank.GalatInput("Ada unit yang bukan milik supplier ini. Muat ulang daftar unit.")
    ts, masalah = [], []
    for tid in ids:
        try:
            t = await rekon_tautan._transaksi(db, tid)
            rekon_tautan.layak_ditautkan(t)
            arah, _ = rekon_tautan.arah_dan_nominal(t)
            if arah != "keluar":
                raise rekon_bank.GalatInput("uang masuk hanya bisa jadi bukti, bukan pembayaran")
            aktif = await db[rekon_bank.TAUTAN].find_one({"transaksi_id": t["id"], "status": "aktif"}, {"_id": 0})
            if aktif:
                raise rekon_tautan.Konflik(f"sudah ditautkan ke {aktif.get('supplier_nama')}")
            ts.append(t)
        except (rekon_bank.GalatInput, rekon_tautan.TidakDitemukan, rekon_tautan.Konflik) as e:
            masalah.append(f"{tid}: {e}")
    if masalah:
        raise rekon_bank.GalatInput("Ada transfer yang tidak bisa dihubungkan, tidak ada yang disimpan:\n- " + "\n- ".join(masalah[:10]))
    if len({t.get("entitas") for t in ts}) > 1:
        raise rekon_bank.GalatInput("Transfer berasal dari dua rekening (PT dan CV). Hubungkan per rekening supaya pembukuan tidak tercampur.")
    ts.sort(key=lambda t: (t["tanggal"], t["id"]))
    return sup0, sup, ts


@api_router.post("/admin/rekon-bank/tautan/pratinjau-massal", dependencies=[Depends(require_admin_pin)])
async def rekon_bank_pratinjau_massal(body: RekonMassalBody):
    """Pembagian beberapa transfer ke unit yang dicentang (READ-ONLY, tidak menyimpan apa pun)."""
    try:
        sup0, sup, ts = await _rb_muat_massal(body.transaksi_ids, body.supplier_id, body.job_ids)
    except Exception as e:
        h = _rt_http(e)
        if h:
            raise h
        raise
    pilih = set(body.job_ids or [])
    buka = [x for x in _rb_unit_terbuka(sup) if x["job_id"] in pilih]
    rencana = _rb_rencana_massal(buka, [(t["id"], t["tanggal"], int(round(rekon_tautan.arah_dan_nominal(t)[1]))) for t in ts])
    tot = sum(r["nominal"] for r in rencana)
    ter = sum(r["total"] for r in rencana)
    return {"items": rencana, "jumlah": len(rencana), "total_nominal": tot, "total_teralokasi": ter, "sisa_uang": tot - ter}


@api_router.post("/admin/rekon-bank/tautan/massal", dependencies=[Depends(require_admin_pin)])
async def rekon_bank_tautkan_massal(body: RekonMassalBody, request: Request):
    """Hubungkan BANYAK transfer keluar ke satu supplier sekaligus; tiap transfer dicatat sebagai pembayaran dan dibagi ke
    unit yang dicentang (berurutan tanggal). Semua-atau-tidak-sama-sekali: kalau satu gagal, yang sudah dibuat dibatalkan."""
    oleh = await _audit_actor(request)
    try:
        sup0, sup, ts = await _rb_muat_massal(body.transaksi_ids, body.supplier_id, body.job_ids)
    except Exception as e:
        h = _rt_http(e)
        if h:
            raise h
        raise
    job_ids = list(dict.fromkeys(body.job_ids or []))
    dibuat, hasil = [], []
    try:
        for t in ts:
            nominal = rekon_tautan.arah_dan_nominal(t)[1]
            dok = await rekon_tautan.tautkan(db, t["id"], sup0["id"], oleh, body.catatan)
            dibuat.append(t["id"])
            pay = await _rb_catat_pembayaran(t, sup0["id"], nominal, job_ids)
            if pay.get("status") == "error":
                raise HTTPException(400, f"Transfer {t['tanggal']} gagal dicatat: {pay.get('reason')}. Semua tautan batch ini dibatalkan.")
            hasil.append({"transaksi_id": t["id"], "tanggal": t["tanggal"], "tautan": dok, "pembayaran": pay})
    except Exception as e:
        for tid in reversed(dibuat):
            await rekon_tautan.lepas(db, tid, "Otomatis: hubungkan massal gagal, dibatalkan", oleh)
            await rekon_sync.reverse_import(db, _rb_btid(tid), "Otomatis: hubungkan massal gagal")
        h = _rt_http(e)
        if h:
            raise h
        raise
    tot = sum(h["pembayaran"].get("amount") or 0 for h in hasil)
    ter = sum(h["pembayaran"].get("allocated") or 0 for h in hasil)
    return {"ok": True, "supplier": {"id": sup0["id"], "nama": sup0["nama"]}, "jumlah": len(hasil), "items": hasil,
            "total_nominal": tot, "total_teralokasi": ter, "belum_dialokasikan": tot - ter,
            "ditahan": sum(1 for h in hasil if h["pembayaran"].get("status") == "perlu_verifikasi")}


def _rb_entitas_bayar(p: dict) -> str:
    return str(p.get("source_entity") or (p.get("rekon") or {}).get("source_entity") or "")


def _rb_label_unit(sup: dict) -> dict:
    return {j.get("id"): j for j in (sup.get("jobs") or [])}


def _rb_kandidat_kembali(sup: dict, t: dict, nominal: int) -> list:
    """Pembayaran supplier yang mungkin dikembalikan oleh transfer MASUK `t`: nominalnya cukup, rekeningnya sama, bukan biaya admin.
    Terdekat sebelum tanggal pengembalian didahulukan; yang pertama diberi `saran`. Tiap kandidat membawa pratinjau unit yang akan dikurangi."""
    jobs = _rb_label_unit(sup)
    ent_t = str(t.get("entitas") or "")
    out = []
    for p in (sup.get("rekon_payments") or []):
        if p.get("status") == "reversed" or rekon_sync.is_bank_fee(p):
            continue
        ent_p = _rb_entitas_bayar(p)
        if ent_p and ent_t and ent_p != ent_t:
            continue
        try:
            rc = rekon_sync.rencana_pengembalian(p, nominal)
        except ValueError:
            continue
        faktur = []
        for a in (p.get("allocations") or []):
            no = (jobs.get(a.get("job_id")) or {}).get("no_invoice_supplier") or ""
            if no and no not in faktur:
                faktur.append(no)
        dikurangi = []
        for d in rc["dikurangi"]:
            j = jobs.get(d["job_id"]) or {}
            dikurangi.append({"job_id": d["job_id"], "amount": d["amount"], "nopol": j.get("nopol") or "",
                              "vehicle_type": j.get("vehicle_type") or "", "no_invoice": j.get("no_invoice_supplier") or ""})
        out.append({"id": p.get("id"), "tanggal": p.get("tanggal") or "", "amount": int(p.get("amount") or 0),
                    "amount_asli": int(p.get("amount_asli") or p.get("amount") or 0), "entitas": ent_p,
                    "referensi": (p.get("rekon") or {}).get("source_entity_label") or "",
                    "invoices": faktur, "dikurangi": dikurangi, "dari_belum_alokasi": rc["dari_belum_alokasi"], "saran": False})
    tgl = str(t.get("tanggal") or "")
    sebelum = sorted([x for x in out if x["tanggal"] and x["tanggal"] <= tgl], key=lambda x: x["tanggal"], reverse=True)
    sesudah = sorted([x for x in out if not (x["tanggal"] and x["tanggal"] <= tgl)], key=lambda x: x["tanggal"] or "9999")
    urut = sebelum + sesudah
    if urut:
        urut[0]["saran"] = True
    return urut


@api_router.get("/admin/rekon-bank/supplier/{supplier_id}/pembayaran-kembali", dependencies=[Depends(require_admin_pin)])
async def rekon_bank_pembayaran_kembali(supplier_id: str, transaksi_id: str):
    """Daftar pembayaran supplier yang bisa dikoreksi oleh pengembalian dana ini (READ-ONLY)."""
    try:
        t = await rekon_tautan._transaksi(db, transaksi_id)
        arah, nominal = rekon_tautan.arah_dan_nominal(t)
        if arah != "masuk":
            raise rekon_bank.GalatInput("Koreksi pembayaran hanya untuk uang masuk (pengembalian dana).")
        sup0 = await rekon_tautan._supplier(db, supplier_id)
        sup = await db.supplier_profiles.find_one({"id": sup0["id"]}, {"_id": 0})
        nom = int(round(float(nominal)))
        return {"supplier": {"id": sup0["id"], "nama": sup0["nama"]}, "nominal": nom, "items": _rb_kandidat_kembali(sup, t, nom)}
    except Exception as e:
        h = _rt_http(e)
        if h:
            raise h
        raise


async def _rb_koreksi_pembayaran(t: dict, supplier_id: str, pembayaran_id: str) -> dict:
    """Terapkan pengembalian dana `t` (uang masuk, sudah ditautkan ke supplier) ke satu pembayaran. Mengembalikan ringkasan; galat -> GalatInput."""
    arah, nominal = rekon_tautan.arah_dan_nominal(t)
    if arah != "masuk":
        raise rekon_bank.GalatInput("Koreksi pembayaran hanya untuk uang masuk (pengembalian dana).")
    sup = await db.supplier_profiles.find_one({"id": supplier_id}, {"_id": 0})
    pay = next((p for p in ((sup or {}).get("rekon_payments") or []) if p.get("id") == pembayaran_id), None)
    if not pay:
        raise rekon_bank.GalatInput("Pembayaran yang dipilih tidak ditemukan di supplier ini. Muat ulang daftar.")
    ent_p, ent_t = _rb_entitas_bayar(pay), str(t.get("entitas") or "")
    if ent_p and ent_t and ent_p != ent_t:
        raise rekon_bank.GalatInput("Pembayaran itu keluar dari rekening yang berbeda (PT/CV). Pengembalian harus masuk ke rekening yang sama.")
    nom = int(round(float(nominal)))
    res = await rekon_sync.terapkan_pengembalian(db, supplier_id, pembayaran_id, _rb_btid(t["id"]), nom, t.get("tanggal") or "", t["id"])
    if res.get("error"):
        raise rekon_bank.GalatInput(res["error"])
    await rekon_tautan.set_koreksi(db, t["id"], {"supplier_id": supplier_id, "pembayaran_id": pembayaran_id, "nominal": nom})
    return {"pembayaran_id": pembayaran_id, "nominal": nom, "amount_baru": res.get("amount_baru"),
            "dikurangi": res.get("dikurangi"), "dari_belum_alokasi": res.get("dari_belum_alokasi")}


async def _rb_batal_koreksi(tautan: Optional[dict]) -> bool:
    """Batalkan koreksi pembayaran milik tautan ini (bila ada). True bila ada yang dibatalkan."""
    k = (tautan or {}).get("koreksi")
    if not k:
        return False
    await rekon_sync.batalkan_pengembalian(db, k.get("supplier_id"), k.get("pembayaran_id"), _rb_btid(tautan["transaksi_id"]))
    await rekon_tautan.set_koreksi(db, tautan["transaksi_id"], None)
    return True


class RekonKoreksiBody(BaseModel):
    pembayaran_id: str


@api_router.post("/admin/rekon-bank/tautan/{transaksi_id}/koreksi", dependencies=[Depends(require_admin_pin)])
async def rekon_bank_koreksi(transaksi_id: str, body: RekonKoreksiBody):
    """Pengembalian dana yang SUDAH ditautkan -> koreksi pembayaran yang dikembalikan (nominal dan alokasi dikurangi)."""
    try:
        ada = await rekon_tautan.tautan_aktif(db, transaksi_id)
        if not ada:
            raise rekon_tautan.TidakDitemukan("Transaksi ini belum ditautkan ke supplier.")
        if ada.get("koreksi"):
            raise rekon_tautan.Konflik("Pengembalian ini sudah mengoreksi satu pembayaran. Batalkan koreksinya dulu kalau mau memilih ulang.")
        t = await rekon_tautan._transaksi(db, transaksi_id)
        return {"ok": True, "koreksi": await _rb_koreksi_pembayaran(t, ada["supplier_id"], body.pembayaran_id)}
    except Exception as e:
        h = _rt_http(e)
        if h:
            raise h
        raise


@api_router.delete("/admin/rekon-bank/tautan/{transaksi_id}/koreksi", dependencies=[Depends(require_admin_pin)])
async def rekon_bank_batal_koreksi(transaksi_id: str):
    """Batalkan koreksi saja: pembayaran kembali ke nominal dan alokasi semula, tautan pengembalian tetap ada."""
    try:
        ada = await rekon_tautan.tautan_aktif(db, transaksi_id)
        if not ada or not ada.get("koreksi"):
            raise rekon_tautan.TidakDitemukan("Pengembalian ini belum mengoreksi pembayaran apa pun.")
        await _rb_batal_koreksi(ada)
        return {"ok": True}
    except Exception as e:
        h = _rt_http(e)
        if h:
            raise h
        raise


@api_router.post("/admin/rekon-bank/tautan", dependencies=[Depends(require_admin_pin)])
async def rekon_bank_tautkan(body: RekonTautanBody, request: Request):
    try:
        oleh = await _audit_actor(request)
        if body.catat_pembayaran:
            t = await rekon_tautan._transaksi(db, body.transaksi_id)
            rekon_tautan.layak_ditautkan(t)
            arah, nominal = rekon_tautan.arah_dan_nominal(t)
            if arah != "keluar":
                raise rekon_bank.GalatInput("Hanya uang keluar yang dicatat sebagai pembayaran supplier. "
                                            "Uang masuk (pengembalian dana) hanya jadi bukti.")
            sup0 = await rekon_tautan._supplier(db, body.supplier_id)
            sup = await db.supplier_profiles.find_one({"id": sup0["id"]}, {"_id": 0})
            ada = {j.get("id") for j in (sup.get("jobs") or [])}
            job_ids = list(dict.fromkeys(body.job_ids or []))
            salah = [j for j in job_ids if j not in ada]
            if salah:
                raise rekon_bank.GalatInput("Ada unit yang bukan milik supplier ini. Muat ulang daftar unit.")
            dok = await rekon_tautan.tautkan(db, t["id"], sup0["id"], oleh, body.catatan)
            try:
                pay = await _rb_catat_pembayaran(t, sup0["id"], nominal, job_ids)
            except Exception:
                await rekon_tautan.lepas(db, t["id"], "Otomatis: pembayaran gagal dicatat", oleh)
                raise
            if pay.get("status") == "error":
                await rekon_tautan.lepas(db, t["id"], "Otomatis: pembayaran gagal dicatat", oleh)
                raise HTTPException(400, f"Pembayaran gagal dicatat: {pay.get('reason')}. Tautan dibatalkan, tidak ada yang tersimpan.")
            return {**dok, "pembayaran": pay}
        if body.pembayaran_kembali_id:
            t = await rekon_tautan._transaksi(db, body.transaksi_id)
            rekon_tautan.layak_ditautkan(t)
            if rekon_tautan.arah_dan_nominal(t)[0] != "masuk":
                raise rekon_bank.GalatInput("Koreksi pembayaran hanya untuk uang masuk (pengembalian dana).")
            dok = await rekon_tautan.tautkan(db, t["id"], body.supplier_id, oleh, body.catatan)
            try:
                kor = await _rb_koreksi_pembayaran(t, dok["supplier_id"], body.pembayaran_kembali_id)
            except Exception:
                await rekon_tautan.lepas(db, t["id"], "Otomatis: koreksi pembayaran gagal", oleh)
                raise
            return {**dok, "koreksi": kor}
        return await rekon_tautan.tautkan(db, body.transaksi_id, body.supplier_id, oleh, body.catatan)
    except Exception as e:
        h = _rt_http(e)
        if h:
            raise h
        raise


@api_router.patch("/admin/rekon-bank/tautan", dependencies=[Depends(require_admin_pin)])
async def rekon_bank_ubah_tautan(body: RekonTautanBody, request: Request):
    try:
        koreksi_batal = await _rb_batal_koreksi(await rekon_tautan.tautan_aktif(db, body.transaksi_id))   # supplier berubah: koreksi lama tidak berlaku
        out = await rekon_tautan.ubah_supplier(db, body.transaksi_id, body.supplier_id, body.alasan, await _audit_actor(request))
        if koreksi_batal:
            out["koreksi_dibatalkan"] = True
        # Kalau transfer ini sudah tercatat sebagai pembayaran, ikut dipindah ke supplier baru (alokasi lama direset).
        c = await rekon_sync.apply_correction(db, _rb_btid(body.transaksi_id), out["supplier_id"], body.alasan)
        if c.get("status") == "moved":
            out["pembayaran_dipindah"] = True
        return out
    except Exception as e:
        h = _rt_http(e)
        if h:
            raise h
        raise


@api_router.delete("/admin/rekon-bank/tautan/{transaksi_id}", dependencies=[Depends(require_admin_pin)])
async def rekon_bank_lepas_tautan(transaksi_id: str, request: Request, alasan: str = ""):
    try:
        koreksi_batal = await _rb_batal_koreksi(await rekon_tautan.tautan_aktif(db, transaksi_id))
        out = await rekon_tautan.lepas(db, transaksi_id, alasan, await _audit_actor(request))
        if koreksi_batal:
            out["koreksi_dibatalkan"] = True
        # Kalau transfer ini tercatat sebagai pembayaran supplier, pembayarannya ikut dibatalkan (bukan dihapus: bisa dipulihkan).
        rev = await rekon_sync.reverse_import(db, _rb_btid(transaksi_id), f"Tautan dilepas: {alasan}")
        out["pembayaran_dibatalkan"] = rev.get("status") == "reversed"
        return out
    except Exception as e:
        h = _rt_http(e)
        if h:
            raise h
        raise


@api_router.get("/admin/rekon-bank/tautan/riwayat/{transaksi_id}", dependencies=[Depends(require_admin_pin)])
async def rekon_bank_riwayat_tautan(transaksi_id: str):
    return await rekon_tautan.riwayat_tautan(db, transaksi_id)


@api_router.get("/admin/rekon-bank/bukti-supplier/{supplier_id}", dependencies=[Depends(require_admin_pin)])
async def rekon_bank_bukti_supplier(supplier_id: str):
    try:
        return await rekon_tautan.bukti_supplier(db, supplier_id)
    except rekon_bank.GalatInput as e:
        raise HTTPException(400, str(e))


# ══════════════════════════════════════════════════════
# TRANSFER DRIVER LEWAT FLIP (payouts.py + flip_client.py). Default MATI (FLIP_PAYOUT_ENABLED), mode sandbox.
# ══════════════════════════════════════════════════════
def _payout_http():
    import requests as _rq
    return _rq.Session()


def _payout_guard(fn):
    async def run():
        try:
            return await fn()
        except PermissionError as e:
            raise HTTPException(403, str(e))
        except ValueError as e:
            raise HTTPException(400, str(e))
        except KeyError as e:
            raise HTTPException(404, str(e.args[0]))
    return run()


@api_router.get("/admin/payouts/config", dependencies=[Depends(require_admin_pin)])
async def payout_config():
    c = flip_client.config()
    return {"enabled": c["enabled"], "env": c["env"], "has_key": c["has_key"], "max_amount": c["max_amount"]}


@api_router.get("/admin/payouts/bank", dependencies=[Depends(require_admin_pin)])
async def payout_saved_bank(driver: str = ""):
    return {"bank": await payouts.get_bank(db, driver)}


@api_router.post("/admin/payouts/inquiry", dependencies=[Depends(require_admin_pin)])
async def payout_inquiry(body: dict = Body(...)):
    return await _payout_guard(lambda: payouts.inquiry(db, _payout_http(), str(body.get("driver_nama") or ""), body.get("bank_code"), body.get("account_number")))


@api_router.post("/admin/payouts/disburse", dependencies=[Depends(require_admin_pin)])
async def payout_disburse(body: dict = Body(...)):
    return await _payout_guard(lambda: payouts.disburse(
        db, _payout_http(), str(body.get("inquiry_id") or ""), str(body.get("confirm_name") or ""),
        lambda: driver_incentive.list_items(db), str(body.get("remark") or "")))


@api_router.post("/admin/payouts/{log_id}/refresh", dependencies=[Depends(require_admin_pin)])
async def payout_refresh(log_id: str):
    return await _payout_guard(lambda: payouts.refresh(db, _payout_http(), log_id))


@api_router.get("/admin/payout-logs", dependencies=[Depends(require_admin_pin)])
async def payout_logs(kind: Optional[str] = None):
    return {"items": await payouts.list_logs(db, kind if kind in ("inquiry", "disbursement") else None)}


# ══════════════════════════════════════════════════════
# FINANCIAL COMMAND CENTER — Trip = single source of truth
# D1: Supplier (supplier_profiles.jobs[]) = SATU-SATUNYA sumber biaya vendor.
#     Trip 360 hanya MENULIS job ke supplier (di-tag trip_id) & MEMBACA balik
#     by trip_id — tidak ada biaya vendor tersimpan di dua tempat.
# D3: tiap komponen biaya/pendapatan punya `klasifikasi` supaya profit dihitung
#     tanpa double counting (Vendor Cost, Driver Cost, ... Pendapatan).
# Alur: Trip -> Supplier Job -> HPP Trip -> Profit -> Dashboard.
# ══════════════════════════════════════════════════════

VENDOR_KATEGORI = [
    "Kapal / RoRo", "Towing / Trucking", "Ekspedisi", "Bongkar / Muat",
    "Karoseri", "BBM / Tol", "Lainnya",
]


class TripInvoiceBody(BaseModel):
    invoice_total: int = 0


class TripVendorCostBody(BaseModel):
    vendor_name: Optional[str] = None      # nama supplier; dibuat kalau belum ada
    supplier_id: Optional[str] = None      # kalau sudah tahu supplier-nya
    kategori: Optional[str] = "Lainnya"
    jumlah: int = 0
    tanggal: Optional[str] = None
    jatuh_tempo: Optional[str] = None
    no_invoice_vendor: Optional[str] = None
    catatan: Optional[str] = ""


def _route_split(trip: dict):
    parts = [p.strip() for p in (trip.get("route") or "").split("-")]
    asal = parts[0] if len(parts) >= 1 else ""
    tujuan = parts[-1] if len(parts) >= 2 else ""
    return asal, tujuan


async def _find_or_create_supplier(nama: str) -> dict:
    """Cari supplier by nama (case-insensitive), atau bikin baru. Dipakai saat
    Trip 360 menambah biaya vendor tanpa harus buka halaman Supplier dulu."""
    import re as _re
    nama = (nama or "").strip()
    if not nama:
        raise HTTPException(400, "Nama supplier/vendor wajib diisi")
    existing = await db.supplier_profiles.find_one(
        {"nama": _re.compile(r"^\s*" + _re.escape(nama) + r"\s*$", _re.IGNORECASE)}, {"_id": 0}
    )
    if existing:
        return existing
    doc = {
        "id": _gen_supplier_id(), "nama": nama, "jenis": "", "no_hp": "",
        "catatan": "", "created_at": datetime.utcnow().isoformat(), "jobs": [],
    }
    await db.supplier_profiles.insert_one(doc)
    doc.pop("_id", None)
    return doc


def _trip_ctx_from(trip: dict, order: Optional[dict]) -> dict:
    """Murni (tanpa DB): susun konteks trip dari trip + order-nya."""
    order = order or {}
    asal, tujuan = _route_split(trip)
    return {
        "trip_id": trip.get("trip_id"),
        "order_id": order.get("order_id") or trip.get("order_id"),
        "vehicle_type": order.get("vehicle_type") or trip.get("tipe_kendaraan") or trip.get("vehicle_type") or "",
        "nopol": (order.get("nopol") or trip.get("nopol") or "").upper(),
        "no_rangka": (order.get("no_rangka") or trip.get("no_rangka") or "").upper(),
        "asal_kota": order.get("asal_kota") or asal,
        "tujuan_kota": order.get("tujuan_kota") or tujuan,
        "customer_id": order.get("customer_id"),
        "customer_nama": order.get("customer_nama") or (trip.get("customer_data") or {}).get("nama") or "",
    }


async def _trip_auto_context(trip: dict) -> dict:
    """Data yang diisi OTOMATIS ke job supplier dari Trip/Order — tidak diketik
    ulang admin. Order (kalau ada) lebih lengkap soal kota & customer."""
    order = await db.orders.find_one({"trip_id": trip.get("trip_id")}, {"_id": 0})
    return _trip_ctx_from(trip, order)


async def _add_trip_supplier_job(trip: dict, *, vendor_name=None, supplier_id=None,
                                 kategori="Lainnya", jumlah=0, tanggal=None,
                                 jatuh_tempo=None, no_invoice_vendor=None, catatan="",
                                 route_leg_id=None, asal_kota=None, tujuan_kota=None) -> dict:
    """Tulis 1 biaya vendor sebagai supplier job, di-tag ke trip. Kendaraan/
    rute/customer diisi otomatis dari trip — bukan input ulang. `asal_kota`/`tujuan_kota`
    (opsional) menimpa rute trip: leg yang dikerjakan/dibayar bisa beda dari rute penuh."""
    if supplier_id:
        sup = await db.supplier_profiles.find_one({"id": supplier_id}, {"_id": 0})
        if not sup:
            raise HTTPException(404, "Supplier tidak ditemukan")
    else:
        sup = await _find_or_create_supplier(vendor_name or "")
    sup = await _ensure_supplier_projects(sup)
    project_id, projects = _get_or_create_active_project(sup)

    tgl = (tanggal or "").strip()
    if not re.match(r"^\d{4}-\d{2}-\d{2}$", tgl):
        tgl = today_wib()
    jt = (jatuh_tempo or "").strip()
    if jt and not re.match(r"^\d{4}-\d{2}-\d{2}$", jt):
        jt = ""

    ctx = await _trip_auto_context(trip)
    job = {
        "id": _gen_supplier_id(),
        "project_id": project_id,
        # auto dari trip/order (D-prinsip: jangan ketik ulang)
        "vehicle_type": ctx["vehicle_type"],
        "nopol": ctx["nopol"],
        "no_rangka": ctx["no_rangka"],
        "asal_kota": (asal_kota or "").strip()[:80] or ctx["asal_kota"],
        "tujuan_kota": (tujuan_kota or "").strip()[:80] or ctx["tujuan_kota"],
        "total_harga": int(jumlah),
        "catatan": (catatan or "").strip(),
        "tanggal": tgl,
        "payments": [],
        # relasi Trip (D1) + klasifikasi (D3)
        "trip_id": ctx["trip_id"],
        "order_id": ctx["order_id"],
        "customer_id": ctx["customer_id"],
        "customer_nama": ctx["customer_nama"],
        "route_leg_id": route_leg_id,
        "kategori": (kategori or "Lainnya").strip()[:40] or "Lainnya",
        "jatuh_tempo": jt or None,
        "no_invoice_vendor": (no_invoice_vendor or "").strip()[:60] or None,
        "klasifikasi": "Vendor Cost",
        "source": "trip360",
    }
    upd = {"$push": {"jobs": job}, "$inc": {"jobs_ver": 1}}
    if projects != (sup.get("projects") or []):
        upd["$set"] = {"projects": projects}
    await db.supplier_profiles.update_one({"id": sup["id"]}, upd)
    return {"supplier_id": sup["id"], "supplier_nama": sup["nama"], "job": job}


async def _migrate_trip_vendor_costs(trip: dict):
    """Data Sprint 1 lama (trip.finance.vendor_costs) dipindah jadi supplier job
    (D1) sekali jalan, lalu field-nya dihapus supaya tidak jadi sumber kedua."""
    fin = trip.get("finance") or {}
    old = fin.get("vendor_costs") or []
    if not old:
        return
    for c in old:
        try:
            await _add_trip_supplier_job(
                trip, vendor_name=c.get("vendor_name") or "Vendor",
                kategori=c.get("kategori") or "Lainnya", jumlah=int(c.get("jumlah") or 0),
                tanggal=c.get("tanggal"), jatuh_tempo=c.get("jatuh_tempo"),
                catatan=c.get("catatan") or "",
            )
        except Exception as e:
            logger.warning(f"[finance:migrate] gagal migrasi biaya trip {trip.get('trip_id')}: {e}")
    await db.trips.update_one({"trip_id": trip.get("trip_id")}, {"$unset": {"finance.vendor_costs": ""}})
    if isinstance(trip.get("finance"), dict):
        trip["finance"].pop("vendor_costs", None)


async def _trip_vendor_costs(trip_id: str) -> list:
    """Semua biaya vendor 1 trip = supplier job yang di-tag trip_id (D1)."""
    out = []
    async for s in db.supplier_profiles.find(_SUP_AKTIF, {"_id": 0}):
        for j in (s.get("jobs") or []):
            if j.get("trip_id") != trip_id:
                continue
            terbayar = sum(int(p.get("amount") or 0) for p in (j.get("payments") or []))
            total = int(j.get("total_harga") or 0)
            out.append({
                "id": j.get("id"),
                "supplier_id": s.get("id"),
                "supplier_nama": s.get("nama"),
                "vendor_name": s.get("nama"),
                "kategori": j.get("kategori") or "Lainnya",
                "klasifikasi": j.get("klasifikasi") or "Vendor Cost",
                "jumlah": total,
                "terbayar": terbayar,
                "sisa": total - terbayar,
                "tanggal": j.get("tanggal"),
                "jatuh_tempo": j.get("jatuh_tempo"),
                "no_invoice_vendor": j.get("no_invoice_vendor"),
                "catatan": j.get("catatan") or "",
                "source": j.get("source") or "supplier",
            })
    return out


async def _trip_finance_summary(trip: dict) -> dict:
    """Ringkasan keuangan 1 trip — dihitung ulang tiap baca, dari data canonical
    (invoice di trip, biaya vendor di Supplier by trip_id, biaya driver di trip)."""
    await _migrate_trip_vendor_costs(trip)
    trip_id = trip.get("trip_id")
    fin = trip.get("finance") or {}
    invoice_total = int(fin.get("invoice_total") or 0)

    uj = int(trip.get("uj") or 0); t1 = int(trip.get("t1") or 0)
    t2 = int(trip.get("t2") or 0); t3 = int(trip.get("t3") or 0)
    insentif = await driver_incentive.paid_total_by_trip(db, trip_id)   # insentif checkpoint yang sudah dibayar = Biaya Driver
    driver_total = uj + t1 + t2 + t3 + insentif

    vendor_costs = await _trip_vendor_costs(trip_id)
    vendor_total = sum(c["jumlah"] for c in vendor_costs)
    vendor_terbayar = sum(c["terbayar"] for c in vendor_costs)
    hpp_total = driver_total + vendor_total  # klasifikasi cost: Vendor Cost + Driver Cost

    has_invoice = invoice_total > 0
    profit = (invoice_total - hpp_total) if has_invoice else None
    margin_pct = round(profit / invoice_total * 100, 1) if (has_invoice and invoice_total > 0) else None

    legs = trip.get("legs") or []
    expected_vendor = sum(1 for l in legs if (l.get("kapal") or "").strip())
    entered_vendor = len(vendor_costs)
    hpp_complete = entered_vendor >= expected_vendor

    # ── Pembayaran customer (Sprint Finance 2) — piutang & status invoice ──
    customer_payments = fin.get("customer_payments") or []
    customer_payments = sorted(customer_payments, key=lambda p: (p.get("tanggal") or "", p.get("created_at") or ""))
    total_diterima = sum(int(p.get("amount") or 0) for p in customer_payments)
    sisa_piutang = (invoice_total - total_diterima) if has_invoice else 0
    pay_pct = round(min(total_diterima / invoice_total, 1) * 100, 1) if (has_invoice and invoice_total > 0) else 0
    if not has_invoice:
        invoice_status = "Belum Ada Invoice"
    elif total_diterima <= 0:
        invoice_status = "Belum Bayar"
    elif total_diterima < invoice_total:
        invoice_status = "Sebagian"
    else:
        invoice_status = "Lunas"

    return {
        "trip_id": trip_id,
        "invoice_total": invoice_total,
        "has_invoice": has_invoice,
        "driver_cost": {
            "uj": uj, "t1": t1, "t2": t2, "t3": t3, "insentif": insentif, "total": driver_total,
            "klasifikasi": "Driver Cost",
            "bonus_daily": int(trip.get("bonus_daily") or 0),
            "bonus_kerajinan": int(trip.get("bonus_kerajinan") or 0),
        },
        "vendor_costs": vendor_costs,
        "vendor_total": vendor_total,
        "vendor_terbayar": vendor_terbayar,
        "vendor_sisa": vendor_total - vendor_terbayar,
        "hpp_total": hpp_total,
        "profit": profit,
        "margin_pct": margin_pct,
        "hpp_complete": hpp_complete,
        "expected_vendor": expected_vendor,
        "entered_vendor": entered_vendor,
        # ── customer money flow ──
        "customer_payments": customer_payments,
        "total_diterima": total_diterima,      # klasifikasi: Pendapatan (uang masuk)
        "sisa_piutang": sisa_piutang,
        "pay_pct": pay_pct,
        "invoice_status": invoice_status,
        # cash flow per-trip (uang masuk − uang keluar ke vendor)
        "cash_in": total_diterima,
        "cash_out": vendor_terbayar,
        "cash_net": total_diterima - vendor_terbayar,
    }


@api_router.get("/admin/trips/{trip_id}/finance", dependencies=[Depends(require_admin_pin)])
async def get_trip_finance(trip_id: str):
    trip = await db.trips.find_one({"trip_id": trip_id}, {"_id": 0})
    if not trip:
        raise HTTPException(404, "Trip not found")
    return await _trip_finance_summary(trip)


@api_router.patch("/admin/trips/{trip_id}/finance/invoice", dependencies=[Depends(require_admin_pin)])
async def set_trip_invoice(trip_id: str, body: TripInvoiceBody):
    """Simpan nilai invoice (jasa) trip -> begitu ada, profit otomatis muncul.
    Nilai ini dibaca live oleh Selisih Harga (D4), tidak pernah dicopy."""
    if body.invoice_total < 0:
        raise HTTPException(400, "invoice_total tidak boleh negatif")
    trip = await db.trips.find_one({"trip_id": trip_id})
    if not trip:
        raise HTTPException(404, "Trip not found")
    await db.trips.update_one(
        {"trip_id": trip_id},
        {"$set": {"finance.invoice_total": int(body.invoice_total),
                  "updated_at": datetime.now(timezone.utc).isoformat()}},
    )
    doc = await db.trips.find_one({"trip_id": trip_id}, {"_id": 0})
    return await _trip_finance_summary(doc)


@api_router.post("/admin/trips/{trip_id}/finance/costs", dependencies=[Depends(require_admin_pin)])
async def add_trip_vendor_cost(trip_id: str, body: TripVendorCostBody):
    """Tambah biaya vendor dari Trip 360 -> ditulis sebagai Supplier job (D1),
    di-tag trip_id, kendaraan/rute/customer auto dari trip. HPP & hutang vendor
    otomatis terbentuk; datanya langsung muncul di halaman Supplier."""
    if not (body.vendor_name or body.supplier_id):
        raise HTTPException(400, "Pilih supplier atau isi nama vendor")
    if body.jumlah <= 0:
        raise HTTPException(400, "Jumlah biaya harus lebih dari 0")
    trip = await db.trips.find_one({"trip_id": trip_id}, {"_id": 0})
    if not trip:
        raise HTTPException(404, "Trip not found")
    await _add_trip_supplier_job(
        trip, vendor_name=body.vendor_name, supplier_id=body.supplier_id,
        kategori=body.kategori or "Lainnya", jumlah=int(body.jumlah),
        tanggal=body.tanggal, jatuh_tempo=body.jatuh_tempo,
        no_invoice_vendor=body.no_invoice_vendor, catatan=body.catatan or "",
    )
    doc = await db.trips.find_one({"trip_id": trip_id}, {"_id": 0})
    return await _trip_finance_summary(doc)


@api_router.delete("/admin/trips/{trip_id}/finance/costs/{job_id}", dependencies=[Depends(require_admin_pin)])
@_jobs_retry()
async def delete_trip_vendor_cost(trip_id: str, job_id: str):
    """Hapus biaya vendor = hapus supplier job-nya (yang di-tag trip ini)."""
    target = None
    async for s in db.supplier_profiles.find({}, {"_id": 0}):
        for j in (s.get("jobs") or []):
            if j.get("id") == job_id and j.get("trip_id") == trip_id:
                target = s
                break
        if target:
            break
    if not target:
        raise HTTPException(404, "Biaya vendor tidak ditemukan untuk trip ini")
    new_jobs = [j for j in (target.get("jobs") or []) if j.get("id") != job_id]
    await _jobs_commit(target["id"], target.get("jobs_ver"), {"jobs": new_jobs})
    doc = await db.trips.find_one({"trip_id": trip_id}, {"_id": 0})
    return await _trip_finance_summary(doc)


@api_router.get("/admin/finance/vendor-kategori", dependencies=[Depends(require_admin_pin)])
async def list_vendor_kategori():
    return {"items": VENDOR_KATEGORI}


# ── Sprint Finance 2: Pembayaran Customer (piutang, status invoice, cash-in) ──
PAYMENT_METODE = ["Transfer BCA", "Transfer Bank Lain", "Tunai", "Giro / Cek", "QRIS", "Lainnya"]


@api_router.get("/admin/finance/metode-pembayaran", dependencies=[Depends(require_admin_pin)])
async def list_metode_pembayaran():
    return {"items": PAYMENT_METODE}


# ══════════════════════════════════════════════════════
# MOBILE "CATAT BAYAR VENDOR" — role terbatas (VENDOR_PIN)
# Semua endpoint di grup ini hanya buat input/lihat pembayaran vendor.
# ══════════════════════════════════════════════════════
MOBILE_VENDOR_KATEGORI = ["Driver", "Kapal / Pelayaran", "Tol", "BBM", "Vendor", "Lainnya"]
MOBILE_VENDOR_METODE = ["Transfer", "Tunai", "Lainnya"]


def _rute_str(a: str, b: str) -> str:
    a = (a or "").strip(); b = (b or "").strip()
    if a and b: return f"{a} → {b}"
    return a or b or "-"


@api_router.get("/vendor-mobile/bootstrap", dependencies=[Depends(require_vendor_access)])
async def vendor_mobile_bootstrap():
    """Data awal buat form: kategori biaya, metode bayar, & daftar vendor."""
    vendors = []
    async for s in db.supplier_profiles.find(_SUP_AKTIF, {"_id": 0, "id": 1, "nama": 1}).sort("nama", 1):
        if s.get("id"):
            vendors.append({"id": s["id"], "nama": s.get("nama") or "-"})
    return {"kategori": MOBILE_VENDOR_KATEGORI, "metode": MOBILE_VENDOR_METODE, "vendors": vendors}


def _norm_cari(x: str) -> str:
    """Normalisasi buat pencarian: huruf kecil, tanpa spasi/tanda baca (B 1737 = b1737)."""
    return re.sub(r"[^a-z0-9]", "", (x or "").lower())


@api_router.get("/vendor-mobile/trips", dependencies=[Depends(require_vendor_access)])
async def vendor_mobile_trips(q: Optional[str] = None, limit: int = 25):
    """Cari trip by nopol / trip_id / customer / kota. Ringkas buat picker.
    Cepat: 1 query trip + 1 query order (bukan 1 query per trip). Kosong = trip terbaru."""
    ql = _norm_cari(q)
    limit = max(1, min(int(limit or 25), 50))
    trips = await db.trips.find({}, {
        "_id": 0, "trip_id": 1, "order_id": 1, "nopol": 1, "no_rangka": 1, "tipe_kendaraan": 1,
        "vehicle_type": 1, "route": 1, "customer_data": 1, "created_at": 1,
    }).sort("created_at", -1).to_list(5000)
    orders = {}
    async for o in db.orders.find({"trip_id": {"$ne": None}}, {
        "_id": 0, "trip_id": 1, "order_id": 1, "nopol": 1, "no_rangka": 1, "vehicle_type": 1,
        "asal_kota": 1, "tujuan_kota": 1, "customer_id": 1, "customer_nama": 1,
    }):
        orders.setdefault(o["trip_id"], o)
    out = []
    for t in trips:
        ctx = _trip_ctx_from(t, orders.get(t.get("trip_id")))
        nopol = ctx.get("nopol") or ""
        cust = ctx.get("customer_nama") or ""
        asal = ctx.get("asal_kota") or ""; tuj = ctx.get("tujuan_kota") or ""
        hay = _norm_cari(f"{t.get('trip_id','')} {nopol} {ctx.get('no_rangka','')} {cust} {asal} {tuj}")
        if ql and ql not in hay:
            continue
        out.append({
            "trip_id": t.get("trip_id"), "nopol": nopol,
            "vehicle": ctx.get("vehicle_type") or "", "customer": cust,
            "rute": _rute_str(asal, tuj), "asal": asal, "tujuan": tuj,
        })
        if len(out) >= limit:
            break
    return {"items": out}


@api_router.get("/vendor-mobile/unpaid", dependencies=[Depends(require_vendor_access)])
async def vendor_mobile_unpaid(limit: int = 200):
    """Semua tagihan vendor yang masih ada sisa (belum lunas), lintas vendor."""
    out = []
    async for s in db.supplier_profiles.find(_SUP_AKTIF, {"_id": 0}):
        for j in (s.get("jobs") or []):
            jt = _supplier_job_totals(j)
            if (jt.get("sisa") or 0) > 0:
                out.append({
                    "supplier_id": s.get("id"), "supplier_nama": s.get("nama") or "-",
                    "job_id": j.get("id"), "trip_id": j.get("trip_id"),
                    "nopol": j.get("nopol") or "", "rute": _rute_str(j.get("asal_kota"), j.get("tujuan_kota")),
                    "kategori": j.get("kategori") or "Lainnya",
                    "total_harga": jt.get("total_harga") or 0,
                    "terbayar": jt.get("total_terbayar") or 0, "sisa": jt.get("sisa") or 0,
                    "tanggal": j.get("tanggal") or "",
                })
    out.sort(key=lambda x: x.get("tanggal") or "", reverse=True)
    return {"items": out[:limit]}


@api_router.get("/vendor-mobile/history", dependencies=[Depends(require_vendor_access)])
async def vendor_mobile_history(q: Optional[str] = None, limit: int = 200):
    """Riwayat pembayaran vendor terbaru (semua vendor)."""
    ql = (q or "").strip().lower()
    out = []
    async for s in db.supplier_profiles.find(_SUP_AKTIF, {"_id": 0}):
        for j in (s.get("jobs") or []):
            for p in (j.get("payments") or []):
                row = {
                    "supplier_id": s.get("id"), "supplier_nama": s.get("nama") or "-",
                    "job_id": j.get("id"), "payment_id": p.get("id"),
                    "trip_id": j.get("trip_id"), "nopol": j.get("nopol") or "",
                    "rute": _rute_str(j.get("asal_kota"), j.get("tujuan_kota")),
                    "kategori": j.get("kategori") or "Lainnya",
                    "amount": p.get("amount") or 0, "tanggal": p.get("tanggal") or "",
                    "metode": p.get("metode") or (p.get("tipe") or "").title() or "-",
                    "bukti_url": p.get("bukti_url"), "catatan": p.get("catatan") or "",
                }
                if ql:
                    hay = f"{row['supplier_nama']} {row['nopol']} {row['trip_id'] or ''} {row['kategori']}".lower()
                    if ql not in hay:
                        continue
                out.append(row)
    out.sort(key=lambda x: (x.get("tanggal") or "", x.get("payment_id") or ""), reverse=True)
    return {"items": out[:limit]}


@api_router.post("/vendor-mobile/pay", dependencies=[Depends(require_vendor_access)])
@_jobs_retry(0)
async def vendor_mobile_pay(
    amount: int = Form(...),
    tanggal: Optional[str] = Form(None),
    metode: str = Form("Transfer"),
    catatan: str = Form(""),
    supplier_id: Optional[str] = Form(None),
    vendor_name: Optional[str] = Form(None),
    job_id: Optional[str] = Form(None),
    trip_id: Optional[str] = Form(None),
    kategori: str = Form("Lainnya"),
    asal_kota: Optional[str] = Form(None),
    tujuan_kota: Optional[str] = Form(None),
    bukti: Optional[UploadFile] = File(None),
):
    """Catat 1 pembayaran vendor. Dua mode:
    - Bayar tagihan yang sudah ada  -> kirim supplier_id + job_id.
    - Catat pembayaran baru          -> kirim trip_id + (supplier_id | vendor_name)
      + kategori; sistem bikin biaya vendor (supplier job) di trip itu lalu
      langsung dibayar sejumlah `amount`."""
    if amount <= 0:
        raise HTTPException(400, "Nominal harus lebih dari 0")

    if job_id and supplier_id:
        target_sid, target_jid = supplier_id, job_id
    else:
        if not trip_id:
            raise HTTPException(400, "Pilih trip / nomor polisi dulu")
        if not (supplier_id or (vendor_name or "").strip()):
            raise HTTPException(400, "Pilih vendor dulu")
        trip = await db.trips.find_one({"trip_id": trip_id}, {"_id": 0})
        if not trip:
            raise HTTPException(404, "Trip tidak ditemukan")
        res = await _add_trip_supplier_job(
            trip, vendor_name=vendor_name, supplier_id=supplier_id,
            kategori=kategori, jumlah=int(amount), tanggal=tanggal, catatan=catatan,
            asal_kota=asal_kota, tujuan_kota=tujuan_kota,
        )
        target_sid, target_jid = res["supplier_id"], res["job"]["id"]

    sup = await db.supplier_profiles.find_one({"id": target_sid}, {"_id": 0})
    if not sup:
        raise HTTPException(404, "Vendor tidak ditemukan")
    jobs = sup.get("jobs") or []
    idx = next((i for i, j in enumerate(jobs) if j.get("id") == target_jid), None)
    if idx is None:
        raise HTTPException(404, "Tagihan vendor tidak ditemukan")

    bukti_url = None
    bukti_warning = None
    if bukti is not None and bukti.filename:
        bukti_url, bukti_warning = _save_upload_soft(target_sid, f"payment/{target_jid}", bukti, ALLOWED_IMG | ALLOWED_DOC)

    tgl = (tanggal or "").strip()
    if not re.match(r"^\d{4}-\d{2}-\d{2}$", tgl):
        tgl = today_wib()

    payment = {
        "id": _gen_supplier_id(), "amount": int(amount),
        "catatan": (catatan or "").strip()[:300], "bukti_url": bukti_url,
        "tanggal": tgl, "tipe": "transfer",
        "metode": (metode or "Transfer").strip()[:40], "source": "vendor-mobile",
    }
    jobs[idx].setdefault("payments", []).append(payment)
    await _jobs_commit(target_sid, sup.get("jobs_ver"), {"jobs": jobs})
    jt = _supplier_job_totals(jobs[idx])
    return {
        "ok": True, "supplier_id": target_sid, "supplier_nama": sup.get("nama"),
        "job_id": target_jid, "payment": payment, "bukti_warning": bukti_warning,
        "nopol": jobs[idx].get("nopol") or "", "kategori": jobs[idx].get("kategori") or "Lainnya",
        "total_harga": jt.get("total_harga") or 0, "terbayar": jt.get("total_terbayar") or 0,
        "sisa": jt.get("sisa") or 0,
    }


@api_router.get("/vendor-mobile/vendors-unpaid", dependencies=[Depends(require_vendor_access)])
async def vendor_mobile_vendors_unpaid(limit: int = 300):
    """Tagihan vendor DIKELOMPOKKAN per vendor (buat halaman 'Bayar per Vendor').
    Tiap vendor: ringkasan total tagihan/terbayar/sisa + daftar PO/job-nya
    (yang punya nilai tagihan) lengkap status per PO (belum/sebagian/lunas)."""
    vendors = []
    async for s in db.supplier_profiles.find(_SUP_AKTIF, {"_id": 0}):
        jobs_out = []
        tot = terb = 0
        alloc_by_job = _supplier_rekon_overview(s)["alloc_by_job"]   # pembayaran Rekon ikut dihitung
        closed_pids = {p.get("id") for p in (s.get("projects") or []) if p.get("status") == "closed"}
        for j in (s.get("jobs") or []):
            jt = _supplier_job_totals(j, extra_paid=alloc_by_job.get(j.get("id"), 0))
            th = jt.get("total_harga") or 0
            if th <= 0:
                continue
            tb = jt.get("total_terbayar") or 0
            si = jt.get("sisa") or 0
            if si <= 0 and (j.get("project_id") or "") in closed_pids:
                continue   # sudah dipisah ke faktur yang selesai (lunas) → keluar dari daftar
            status = "lunas" if si <= 0 else ("sebagian" if tb > 0 else "belum")
            jobs_out.append({
                "job_id": j.get("id"), "trip_id": j.get("trip_id"),
                "nopol": j.get("nopol") or "", "rute": _rute_str(j.get("asal_kota"), j.get("tujuan_kota")),
                "kategori": j.get("kategori") or "Lainnya",
                "total_harga": th, "terbayar": tb, "sisa": si, "status": status,
                "tanggal": j.get("tanggal") or "",
            })
            tot += th
            terb += tb
        if not jobs_out:
            continue
        # PO belum lunas di atas, yang sisanya besar duluan
        jobs_out.sort(key=lambda x: (x["status"] == "lunas", -(x["sisa"] or 0)))
        vendors.append({
            "supplier_id": s.get("id"), "supplier_nama": s.get("nama") or "-",
            "total_tagihan": tot, "total_terbayar": terb, "total_sisa": tot - terb,
            "jumlah_po": len(jobs_out), "jobs": jobs_out,
        })
    # Vendor yang masih ada sisa tampil duluan, sisa terbesar di atas
    vendors.sort(key=lambda v: (v["total_sisa"] <= 0, -(v["total_sisa"] or 0)))
    return {"items": vendors[:limit]}


@api_router.post("/vendor-mobile/pay-batch", dependencies=[Depends(require_vendor_access)])
@_jobs_retry(0)
async def vendor_mobile_pay_batch(
    supplier_id: str = Form(...),
    job_ids: str = Form(...),            # id job dipisah koma, urutan = urutan bayar
    amount: int = Form(...),
    tanggal: Optional[str] = Form(None),
    metode: str = Form("Transfer"),
    catatan: str = Form(""),
    bukti: Optional[UploadFile] = File(None),
):
    """Bayar beberapa PO/job SATU vendor sekaligus dengan 1 nominal.
    Nominal didistribusi berurutan (waterfall): tiap PO dibayar sebesar
    min(sisa nominal, sisa PO) sampai nominal habis. Kalau nominal lebih besar
    dari total sisa, sisanya dikembalikan di 'sisa_nominal' (tidak overpay).
    Bukti transfer yang sama dipakai untuk semua cicilan (ditandai batch_id)."""
    if amount <= 0:
        raise HTTPException(400, "Nominal harus lebih dari 0")
    ids = [x.strip() for x in (job_ids or "").split(",") if x.strip()]
    if not ids:
        raise HTTPException(400, "Pilih minimal 1 PO")
    sup = await db.supplier_profiles.find_one({"id": supplier_id}, {"_id": 0})
    if not sup:
        raise HTTPException(404, "Vendor tidak ditemukan")
    jobs = sup.get("jobs") or []

    tgl = (tanggal or "").strip()
    if not re.match(r"^\d{4}-\d{2}-\d{2}$", tgl):
        tgl = today_wib()

    bukti_url = None
    bukti_warning = None
    if bukti is not None and bukti.filename:
        bukti_url, bukti_warning = _save_upload_soft(supplier_id, "payment/batch", bukti, ALLOWED_IMG | ALLOWED_DOC)

    batch_id = _gen_supplier_id()
    remaining = int(amount)
    applied = []
    for jid in ids:
        if remaining <= 0:
            break
        idx = next((i for i, j in enumerate(jobs) if j.get("id") == jid), None)
        if idx is None:
            continue
        sisa = _supplier_job_totals(jobs[idx]).get("sisa") or 0
        if sisa <= 0:
            continue
        pay_amt = min(remaining, sisa)
        payment = {
            "id": _gen_supplier_id(), "amount": int(pay_amt),
            "catatan": (catatan or "").strip()[:300], "bukti_url": bukti_url,
            "tanggal": tgl, "tipe": "transfer",
            "metode": (metode or "Transfer").strip()[:40],
            "source": "vendor-mobile-batch", "batch_id": batch_id,
        }
        jobs[idx].setdefault("payments", []).append(payment)
        remaining -= pay_amt
        njt = _supplier_job_totals(jobs[idx])
        applied.append({
            "job_id": jid, "nopol": jobs[idx].get("nopol") or "",
            "dibayar": int(pay_amt), "sisa": njt.get("sisa") or 0,
            "status": "lunas" if (njt.get("sisa") or 0) <= 0 else "sebagian",
        })
    if not applied:
        raise HTTPException(400, "Tidak ada tagihan yang bisa dibayar (mungkin sudah lunas)")
    await _jobs_commit(supplier_id, sup.get("jobs_ver"), {"jobs": jobs})
    return {
        "ok": True, "supplier_id": supplier_id, "supplier_nama": sup.get("nama"),
        "batch_id": batch_id, "total_dibayar": int(amount) - remaining,
        "sisa_nominal": remaining, "applied": applied, "bukti_warning": bukti_warning,
    }


@api_router.post("/admin/trips/{trip_id}/finance/payments", dependencies=[Depends(require_admin_pin)])
async def add_customer_payment(
    trip_id: str,
    amount: int = Form(...),
    tanggal: Optional[str] = Form(None),
    metode: str = Form("Transfer BCA"),
    catatan: str = Form(""),
    bukti: Optional[UploadFile] = File(None),
):
    """Catat 1 pembayaran customer (uang masuk) untuk trip -> piutang otomatis
    berkurang, status invoice & cash-in ikut berubah. Bukti transfer opsional.
    Klasifikasi: Pendapatan. Terhubung ke trip_id."""
    if amount <= 0:
        raise HTTPException(400, "Jumlah pembayaran harus lebih dari 0")
    trip = await db.trips.find_one({"trip_id": trip_id})
    if not trip:
        raise HTTPException(404, "Trip not found")

    bukti_url = None
    if bukti is not None and bukti.filename:
        bukti_url, _ = _save_upload_soft(trip_id, "customer-payment", bukti, ALLOWED_IMG | ALLOWED_DOC)

    tgl = (tanggal or "").strip()
    if not re.match(r"^\d{4}-\d{2}-\d{2}$", tgl):
        tgl = today_wib()
    metode = metode.strip() or "Transfer BCA"

    payment = {
        "id": uuid.uuid4().hex[:8],
        "amount": int(amount),
        "tanggal": tgl,
        "metode": metode[:40],
        "catatan": (catatan or "").strip()[:300],
        "bukti_url": bukti_url,
        "klasifikasi": "Pendapatan",
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    await db.trips.update_one(
        {"trip_id": trip_id},
        {"$push": {"finance.customer_payments": payment},
         "$set": {"updated_at": datetime.now(timezone.utc).isoformat()}},
    )
    doc = await db.trips.find_one({"trip_id": trip_id}, {"_id": 0})
    return await _trip_finance_summary(doc)


@api_router.delete("/admin/trips/{trip_id}/finance/payments/{payment_id}", dependencies=[Depends(require_admin_pin)])
async def delete_customer_payment(trip_id: str, payment_id: str):
    trip = await db.trips.find_one({"trip_id": trip_id})
    if not trip:
        raise HTTPException(404, "Trip not found")
    res = await db.trips.update_one(
        {"trip_id": trip_id},
        {"$pull": {"finance.customer_payments": {"id": payment_id}},
         "$set": {"updated_at": datetime.now(timezone.utc).isoformat()}},
    )
    if res.modified_count == 0:
        raise HTTPException(404, "Pembayaran tidak ditemukan")
    doc = await db.trips.find_one({"trip_id": trip_id}, {"_id": 0})
    return await _trip_finance_summary(doc)


# ══════════════════════════════════════════════════════
# KOORDINATOR ACCOUNT SYSTEM
# ══════════════════════════════════════════════════════

def _gen_kord_id() -> str:
    return uuid.uuid4().hex[:8]

class KordCreateBody(BaseModel):
    nama: str
    password: str

class KordLoginBody(BaseModel):
    nama: str
    password: str

class KordChangePasswordBody(BaseModel):
    kord_id: str
    old_password: str
    new_password: str

class KordResetPasswordBody(BaseModel):
    password: str

@api_router.post("/admin/koordinators", dependencies=[Depends(require_admin_pin)])
async def create_koordinator(body: KordCreateBody):
    """Create a new koordinator account."""
    nama = body.nama.strip()
    if not nama:
        raise HTTPException(400, "Nama tidak boleh kosong")
    # case-insensitive uniqueness check
    import re as _re
    existing = await db.koordinators.find_one({"nama": _re.compile(r"^\s*" + _re.escape(nama) + r"\s*$", _re.IGNORECASE)})
    if existing:
        raise HTTPException(409, "Nama sudah dipakai")
    now = datetime.now(timezone.utc).isoformat()
    doc = {
        "id": _gen_kord_id(),
        "nama": nama,
        "password": body.password,
        "aktif": True,
        "first_login": True,
        "created_at": now,
    }
    await db.koordinators.insert_one(doc)
    return {"ok": True, "id": doc["id"], "nama": doc["nama"]}

@api_router.get("/admin/koordinators", dependencies=[Depends(require_admin_pin)])
async def list_koordinators():
    """List all koordinators (excluding password)."""
    items = []
    async for k in db.koordinators.find({}, {"_id": 0, "password": 0}).sort("created_at", -1):
        items.append(k)
    return {"count": len(items), "items": items}

@api_router.delete("/admin/koordinators/{kord_id}", dependencies=[Depends(require_admin_pin)])
async def deactivate_koordinator(kord_id: str):
    """Soft-delete: set aktif=False."""
    res = await db.koordinators.update_one({"id": kord_id}, {"$set": {"aktif": False}})
    if res.matched_count == 0:
        raise HTTPException(404, "Koordinator tidak ditemukan")
    return {"ok": True}

@api_router.post("/admin/koordinators/{kord_id}/reset-password", dependencies=[Depends(require_admin_pin)])
async def reset_koordinator_password(kord_id: str, body: KordResetPasswordBody):
    """Admin resets a koordinator password and forces first_login."""
    res = await db.koordinators.update_one({"id": kord_id}, {"$set": {"password": body.password, "first_login": True}})
    if res.matched_count == 0:
        raise HTTPException(404, "Koordinator tidak ditemukan")
    return {"ok": True}

@api_router.post("/koordinator/login")
async def koordinator_login(body: KordLoginBody):
    """Login for koordinator with nama + password."""
    import re as _re
    nama = (body.nama or "").strip()
    kord = await db.koordinators.find_one({"nama": _re.compile(r"^\s*" + _re.escape(nama) + r"\s*$", _re.IGNORECASE)})
    if not kord or not kord.get("aktif"):
        raise HTTPException(401, "Nama atau password salah, atau akun tidak aktif")
    if kord.get("password") != body.password:
        raise HTTPException(401, "Nama atau password salah")
    return {"ok": True, "id": kord["id"], "nama": kord["nama"], "first_login": bool(kord.get("first_login", False))}

@api_router.post("/koordinator/change-password")
async def koordinator_change_password(body: KordChangePasswordBody):
    """Koordinator changes their own password."""
    kord = await db.koordinators.find_one({"id": body.kord_id})
    if not kord:
        raise HTTPException(404, "Akun tidak ditemukan")
    # Skip old password check on first login
    if not kord.get("first_login", False):
        if kord.get("password") != body.old_password:
            raise HTTPException(401, "Password lama salah")
    await db.koordinators.update_one({"id": body.kord_id}, {"$set": {"password": body.new_password, "first_login": False}})
    return {"ok": True}


def _compute_trip_stats(t: dict, order: dict) -> dict:
    """Compute checkpoint_rate, days_elapsed, on_time for a trip."""
    daily = t.get("daily_checkpoints") or []
    created_at_str = t.get("created_at") or order.get("created_at") or ""
    status = (order.get("status") or t.get("status") or "").upper()
    handover = t.get("handover") or {}
    both_handover = bool(handover.get("bastk")) and bool(handover.get("resi"))

    # Days elapsed
    days_elapsed = 0
    if created_at_str:
        try:
            start = datetime.fromisoformat(created_at_str.replace("Z", "+00:00"))
            now_wib = datetime.now(WIB)
            days_elapsed = max(1, (now_wib.date() - start.date()).days + 1)
        except Exception:
            days_elapsed = 1

    # Checkpoint rate: unique dates in daily vs days elapsed
    cp_dates = set(cp.get("date") for cp in daily if cp.get("date"))
    if days_elapsed > 0:
        checkpoint_rate = round(len(cp_dates) / days_elapsed * 100)
        checkpoint_rate = min(100, checkpoint_rate)
    else:
        checkpoint_rate = 0

    # on_time: only applicable for DELIVERED trips
    on_time = None
    if status == "DELIVERED":
        estimated_days = t.get("estimated_days") or order.get("estimated_days")
        if estimated_days:
            on_time = days_elapsed <= int(estimated_days)
        else:
            on_time = True  # no estimate, assume on time

    return {
        "checkpoint_rate": checkpoint_rate,
        "days_elapsed": days_elapsed,
        "on_time": on_time,
        "both_handover": both_handover,
    }


@api_router.get("/koordinator/trips")
async def koordinator_trips(kord_id: Optional[str] = Query(None), nama: Optional[str] = Query(None)):
    """Return trips assigned to a koordinator by kord_id (or legacy nama). No auth required."""
    import re as _re
    if kord_id:
        cursor = db.trips.find({"koordinator_id": kord_id}, {"_id": 0})
    elif nama:
        rx = _re.compile(r"^\s*" + _re.escape(nama.strip()) + r"\s*$", _re.IGNORECASE)
        cursor = db.trips.find({"koordinator": rx}, {"_id": 0})
    else:
        raise HTTPException(400, "kord_id atau nama diperlukan")
    items = []
    async for t in cursor:
        # Enrich with order data
        order = await db.orders.find_one({"trip_id": t["trip_id"]}, {"_id": 0}) or {}
        daily = t.get("daily_checkpoints") or []
        legs = t.get("legs") or []
        handover = t.get("handover") or {}
        stats = _compute_trip_stats(t, order)
        items.append({
            "trip_id": t.get("trip_id"),
            "order_id": order.get("order_id") or t.get("order_id"),
            "asal_kota": order.get("asal_kota") or t.get("asal_kota"),
            "tujuan_kota": order.get("tujuan_kota") or t.get("tujuan_kota"),
            "vehicle_type": order.get("vehicle_type") or t.get("vehicle_type"),
            "nopol": order.get("nopol") or t.get("nopol"),
            "nama_driver": order.get("nama_driver") or t.get("nama_driver"),
            "status": order.get("status") or t.get("status"),
            "customer_nama": order.get("customer_nama"),
            "legs": legs,
            "daily_checkpoints_count": len(daily),
            "last_checkpoint": daily[-1].get("ts") if daily else None,
            "handover": {
                "bastk": bool(handover.get("bastk")),
                "resi": bool(handover.get("resi")),
            },
            "koordinator": t.get("koordinator"),
            "koordinator_id": t.get("koordinator_id"),
            "koordinator_nama": t.get("koordinator_nama"),
            "koordinator_hp": t.get("koordinator_hp"),
            "checkpoint_rate": stats["checkpoint_rate"],
            "days_elapsed": stats["days_elapsed"],
            "on_time": stats["on_time"],
            "both_handover": stats["both_handover"],
        })
    return {"count": len(items), "items": items}


@api_router.delete("/admin/orders/{order_id}", dependencies=[Depends(require_admin_pin)])
async def admin_delete_order(order_id: str):
    """Hapus permanen 1 order beserta trip tertaut (untuk membersihkan data dummy/uji).
    Catatan: foto yang sudah terupload ke storage tidak ikut terhapus."""
    order = await db.orders.find_one({"order_id": order_id})
    if not order:
        raise HTTPException(404, "Order not found")
    tid = order.get("trip_id")
    await db.orders.delete_one({"order_id": order_id})
    trip_deleted = False
    if tid:
        res = await db.trips.delete_one({"trip_id": tid})
        trip_deleted = res.deleted_count > 0
    logger.info(f"[admin:delete_order] {order_id} trip={tid} trip_deleted={trip_deleted}")
    return {"ok": True, "order_id": order_id, "trip_id": tid, "trip_deleted": trip_deleted}


class OdooSyncBody(BaseModel):
    with_invoice: bool = False
    price: float = 0.0
    tax_mode: str = "logistik"  # "logistik" (PPn Logistik 1.1%) | "no_tax"
    price_includes_tax: bool = False


@api_router.post("/admin/orders/{order_id}/odoo-sync", dependencies=[Depends(require_admin_pin)])
async def admin_odoo_sync(order_id: str, body: OdooSyncBody = OdooSyncBody()):
    """Manual Odoo sync untuk 1 order — re-trigger create sale.order + confirm invoice jika sudah ada trip."""
    order = await db.orders.find_one({"order_id": order_id})
    if not order:
        raise HTTPException(404, "Order not found")

    trip_id = order.get("trip_id")
    steps = []

    odoo = OdooClient()
    odoo_enabled = odoo.enabled
    if not odoo_enabled:
        raise HTTPException(400, "Odoo belum dikonfigurasi (ODOO_URL/DB/USER/KEY kosong di Railway).")

    # Step 1: sync sale.order — AWAIT so we get the real sale_id and can report it.
    sync = await _odoo_sync_order(
        order_id, trip_id or "", order, price=body.price,
        tax_mode=body.tax_mode, price_includes_tax=body.price_includes_tax,
    )
    if not sync.get("ok"):
        raise HTTPException(502, f"Gagal sync ke Odoo: {sync.get('error') or 'unknown error'}")

    sale_id = sync.get("sale_id")
    steps.append(f"Sales Order #{sale_id} dibuat" if sale_id else "sale.order sync selesai")

    # Step 2: invoice — kalau admin centang "Customer Invoice", ATAU trip sudah selesai.
    want_invoice = body.with_invoice
    if trip_id and not want_invoice:
        trip = await db.trips.find_one({"trip_id": trip_id})
        h = (trip or {}).get("handover") or {}
        if h.get("bastk") and h.get("resi"):
            want_invoice = True
    if want_invoice and sale_id:
        confirmed = await asyncio.to_thread(odoo.call, "sale.order", "action_confirm", [[sale_id]])
        inv = await asyncio.to_thread(odoo.call, "sale.order", "_create_invoices", [[sale_id]])
        steps.append("Customer Invoice dibuat" if inv else "Sales Order dikonfirmasi (invoice kosong)")

    # Build direct URL to the Odoo sale.order form view (modern web client).
    odoo_url = f"{odoo.url}/odoo/sales/{sale_id}" if sale_id else f"{odoo.url}/odoo/sales"

    return {
        "message": f"OK: Sales Order #{sale_id} dibuat" if sale_id else "Odoo sync selesai",
        "order_id": order_id,
        "trip_id": trip_id,
        "odoo_enabled": odoo_enabled,
        "sale_id": sale_id,
        "odoo_url": odoo_url,
        "steps": steps,
    }


# ---------- Pickup WhatsApp reminders (H-3 / H-2 / H-1) ----------
# Called once a day by an external scheduler (Railway Cron / cron-job.org).
# Protected by X-Cron-Secret header matching CRON_SECRET env var.
REMINDER_ACTIVE_STATUS = {"NEW", "DISPATCHED"}  # not yet picked up


@api_router.post("/cron/pickup-reminders")
async def cron_pickup_reminders(x_cron_secret: str = Header(default="")):
    if not CRON_SECRET:
        raise HTTPException(503, "CRON_SECRET belum dikonfigurasi di server.")
    if x_cron_secret.strip() != CRON_SECRET:
        raise HTTPException(401, "Invalid cron secret.")

    now_wib = datetime.now(WIB)
    today = now_wib.date()
    sent_marker = today.isoformat()  # dedup: 1 reminder per order per calendar day (WIB)

    results = []
    sent_count = 0
    for offset in (3, 2, 1):
        target_date = (today + timedelta(days=offset)).isoformat()
        cursor = db.orders.find({
            "pickup_date": target_date,
            "status": {"$in": list(REMINDER_ACTIVE_STATUS)},
        })
        async for order in cursor:
            already = order.get("reminders_sent") or []
            if sent_marker in already:
                continue  # already reminded today
            label = f"H-{offset}"
            jam = order.get("pickup_time") or "-"
            msg = (
                f"🔔 *Pengingat Pickup ({label})*\n"
                f"Order: {order.get('order_id','-')}\n"
                f"Customer: {order.get('customer_nama','-')}\n"
                f"Jadwal: {target_date} {jam} WIB\n"
                f"Rute: {order.get('asal_kota','-')} → {order.get('tujuan_kota','-')}\n"
                f"Kendaraan: {order.get('vehicle_type') or order.get('nopol') or '-'}\n"
                f"PIC Pickup: {order.get('pickup_pic','-')} ({order.get('pickup_hp','-')})"
            )
            ok = await send_whatsapp(REMINDER_TARGET, msg)
            if ok:
                await db.orders.update_one(
                    {"order_id": order["order_id"]},
                    {"$addToSet": {"reminders_sent": sent_marker}},
                )
                sent_count += 1
            results.append({"order_id": order.get("order_id"), "label": label, "sent": ok})

    logger.info(f"[cron:pickup-reminders] date={sent_marker} sent={sent_count} matched={len(results)}")
    return {"date": sent_marker, "target": REMINDER_TARGET, "sent": sent_count, "details": results}


# ══════════════════════════════════════════════════════
# DATA DRIVER — CRUD
# ══════════════════════════════════════════════════════

def _gen_driver_id() -> str:
    return "DRV-" + uuid.uuid4().hex[:6].upper()

class DriverBody(BaseModel):
    nama: str
    no_hp: Optional[str] = ""
    no_ktp: Optional[str] = ""
    no_sim: Optional[str] = ""
    tipe_sim: Optional[str] = ""
    alamat: Optional[str] = ""
    status: Optional[str] = "aktif"

@api_router.post("/driver-register")
async def driver_self_register(body: DriverBody):
    """Form pendaftaran publik untuk driver — tidak butuh PIN admin."""
    now = datetime.utcnow().isoformat()
    doc = {
        "driver_id": _gen_driver_id(),
        "nama": body.nama.strip(),
        "no_hp": (body.no_hp or "").strip(),
        "no_ktp": (body.no_ktp or "").strip(),
        "no_sim": (body.no_sim or "").strip(),
        "tipe_sim": (body.tipe_sim or "").strip(),
        "alamat": (body.alamat or "").strip(),
        "status": "pending",
        "foto_ktp": None, "foto_sim": None, "foto_selfie": None,
        "created_at": now, "updated_at": now,
    }
    await db.drivers.insert_one(doc)
    doc.pop("_id", None)
    return {"ok": True, "driver_id": doc["driver_id"]}

@api_router.post("/driver-register/{driver_id}/foto/{slot}")
async def driver_register_foto(driver_id: str, slot: str, foto: UploadFile = File(...)):
    """Upload foto KTP/SIM/selfie dari form pendaftaran driver (tanpa PIN)."""
    if slot not in ("ktp", "sim", "selfie"):
        raise HTTPException(400, "Slot tidak valid")
    drv = await db.drivers.find_one({"driver_id": driver_id})
    if not drv: raise HTTPException(404, "Driver tidak ditemukan")
    url = _save_upload(driver_id, f"driver-{slot}", foto, {".jpg", ".jpeg", ".png", ".webp"})
    await db.drivers.update_one({"driver_id": driver_id}, {"$set": {f"foto_{slot}": url, "updated_at": datetime.utcnow().isoformat()}})
    return {"ok": True, "url": url}

@api_router.get("/admin/drivers", dependencies=[Depends(require_admin_pin)])
async def list_drivers(q: Optional[str] = None, status: Optional[str] = None):
    filt: dict = {}
    if status: filt["status"] = status
    if q:
        eq = re.escape(q.strip()[:60])   # teks biasa, bukan regex (karakter seperti "(" tidak boleh merusak pencarian)
        filt["$or"] = [
            {"nama": {"$regex": eq, "$options": "i"}},
            {"no_hp": {"$regex": eq, "$options": "i"}},
            {"driver_id": {"$regex": eq, "$options": "i"}},
        ]
        if eq.isdigit():
            filt["$or"].append({"no_ktp": {"$regex": eq + "$"}})   # 4 angka belakang KTP
    docs = await db.drivers.find(filt, {"_id": 0}).sort("created_at", -1).to_list(500)
    return {"items": docs, "total": len(docs)}

@api_router.post("/admin/drivers", dependencies=[Depends(require_admin_pin)])
async def create_driver(body: DriverBody):
    now = datetime.utcnow().isoformat()
    doc = {
        "driver_id": _gen_driver_id(),
        "nama": body.nama.strip(),
        "no_hp": (body.no_hp or "").strip(),
        "no_ktp": (body.no_ktp or "").strip(),
        "no_sim": (body.no_sim or "").strip(),
        "tipe_sim": (body.tipe_sim or "").strip(),
        "alamat": (body.alamat or "").strip(),
        "status": body.status or "aktif",
        "foto_ktp": None, "foto_sim": None, "foto_selfie": None,
        "created_at": now, "updated_at": now,
    }
    await db.drivers.insert_one(doc)
    doc.pop("_id", None)
    return doc

@api_router.patch("/admin/drivers/{driver_id}", dependencies=[Depends(require_admin_pin)])
async def patch_driver(driver_id: str, body: DriverBody):
    drv = await db.drivers.find_one({"driver_id": driver_id})
    if not drv: raise HTTPException(404, "Driver tidak ditemukan")
    now = datetime.utcnow().isoformat()
    upd = {"nama": body.nama.strip(), "no_hp": (body.no_hp or "").strip(),
           "no_ktp": (body.no_ktp or "").strip(), "no_sim": (body.no_sim or "").strip(),
           "tipe_sim": (body.tipe_sim or "").strip(), "alamat": (body.alamat or "").strip(),
           "status": body.status or "aktif", "updated_at": now}
    await db.drivers.update_one({"driver_id": driver_id}, {"$set": upd})
    return {"ok": True}

@api_router.delete("/admin/drivers/{driver_id}", dependencies=[Depends(require_admin_pin)])
async def delete_driver(driver_id: str):
    res = await db.drivers.delete_one({"driver_id": driver_id})
    if res.deleted_count == 0: raise HTTPException(404, "Driver tidak ditemukan")
    return {"ok": True}

@api_router.post("/admin/drivers/{driver_id}/foto/{slot}", dependencies=[Depends(require_admin_pin)])
async def upload_driver_foto(driver_id: str, slot: str, foto: UploadFile = File(...)):
    """slot: ktp | sim | selfie | mobil | stnk (dua terakhir untuk Surat Pengantar)"""
    if slot not in ("ktp", "sim", "selfie", "mobil", "stnk"):
        raise HTTPException(400, "Slot tidak valid")
    drv = await db.drivers.find_one({"driver_id": driver_id})
    if not drv: raise HTTPException(404, "Driver tidak ditemukan")
    url = _save_upload(driver_id, f"driver-{slot}", foto, {".jpg", ".jpeg", ".png", ".webp"})
    await db.drivers.update_one({"driver_id": driver_id}, {"$set": {f"foto_{slot}": url, "updated_at": datetime.utcnow().isoformat()}})
    return {"ok": True, "url": url}

@api_router.post("/admin/drivers/scan-dokumen", dependencies=[Depends(require_admin_pin)])
async def scan_dokumen_driver(foto: UploadFile = File(...)):
    """Baca foto KTP/SIM (satu foto bisa memuat keduanya) pakai AI -> isian form + kotak potong tiap kartu.
    TIDAK menyimpan apa pun: admin memeriksa hasilnya, lalu menyimpan driver dan mengunggah potongan foto
    lewat endpoint foto driver yang sudah ada."""
    import driver_scan
    if not ANTHROPIC_API_KEY:
        raise HTTPException(503, "Fitur scan KTP/SIM belum aktif: ANTHROPIC_API_KEY belum diisi di Railway.")
    media = (foto.content_type or "").split(";")[0].strip().lower()
    if media not in driver_scan.ALLOWED_MEDIA:
        raise HTTPException(400, "Format foto harus JPG, PNG, atau WEBP.")
    data = await foto.read()
    if not data or len(data) > driver_scan.MAX_BYTES:
        raise HTTPException(400, "Foto kosong atau lebih dari 8 MB.")
    try:
        raw = await asyncio.to_thread(driver_scan.call_ai, data, media, ANTHROPIC_API_KEY, ANTHROPIC_MODEL, _requests.post)
    except ValueError as e:
        raise HTTPException(422 if "tidak terbaca" in str(e) else 502, str(e))
    return driver_scan.normalisasi(raw)


class DriverNopolBody(BaseModel):
    nopol_mobil: str = ""


@api_router.patch("/admin/drivers/{driver_id}/nopol", dependencies=[Depends(require_admin_pin)])
async def patch_driver_nopol(driver_id: str, body: DriverNopolBody):
    """No. polisi kendaraan yang dibawa driver, tercetak di Surat Pengantar."""
    v = " ".join(body.nopol_mobil.upper().split())[:20]
    r = await db.drivers.update_one({"driver_id": driver_id}, {"$set": {"nopol_mobil": v, "updated_at": datetime.utcnow().isoformat()}})
    if not r.matched_count:
        raise HTTPException(404, "Driver tidak ditemukan")
    return {"ok": True, "nopol_mobil": v}


@api_router.post("/admin/drivers/{driver_id}/surat-nomor", dependencies=[Depends(require_admin_pin)])
async def nomor_surat_driver(driver_id: str):
    """No. Surat Pengantar Driver: SPD/AL/{tahun}/{urut 4 angka}. Driver yang sama di hari yang sama (WIB) memakai nomor yang sama.
    _id = nomor, jadi dua permintaan bersamaan tidak bisa mendapat nomor kembar."""
    from pymongo.errors import DuplicateKeyError
    if not await db.drivers.find_one({"driver_id": driver_id}, {"_id": 1}):
        raise HTTPException(404, "Driver tidak ditemukan")
    tgl = today_wib()
    th = int(tgl[:4])
    for _ in range(20):
        ada = await db.surat_driver.find_one({"driver_id": driver_id, "tanggal": tgl})
        if ada:
            return {"nomor": ada["_id"], "tanggal": tgl}
        akhir = await db.surat_driver.find_one({"tahun": th}, sort=[("urut", -1)])
        urut = (akhir["urut"] if akhir else 0) + 1
        try:
            no = f"SPD/AL/{th}/{urut:04d}"
            await db.surat_driver.insert_one({"_id": no, "tahun": th, "urut": urut, "driver_id": driver_id, "tanggal": tgl, "created_at": datetime.now(timezone.utc).isoformat()})
            return {"nomor": no, "tanggal": tgl}
        except DuplicateKeyError:
            continue
    raise HTTPException(503, "Nomor surat belum bisa dibuat, coba lagi.")


@api_router.post("/admin/drivers/scan-kendaraan/{jenis}", dependencies=[Depends(require_admin_pin)])
async def scan_kendaraan_driver(jenis: str, foto: UploadFile = File(...)):
    """Letak mobil / 4 sudut STNK dan nopolnya untuk potong otomatis. TIDAK menyimpan apa pun."""
    import kendaraan_scan
    if jenis not in kendaraan_scan.JENIS:
        raise HTTPException(400, "Jenis foto tidak valid")
    if not ANTHROPIC_API_KEY:
        raise HTTPException(503, "Potong otomatis AI belum aktif: ANTHROPIC_API_KEY belum diisi di Railway.")
    media = (foto.content_type or "").split(";")[0].strip().lower()
    data = await foto.read()
    if media not in kendaraan_scan.driver_scan.ALLOWED_MEDIA or not data or len(data) > 8 * 1024 * 1024:
        raise HTTPException(400, "Foto harus JPG, PNG, atau WEBP, maksimal 8 MB.")
    try:
        return await asyncio.to_thread(kendaraan_scan.baca, data, media, jenis, ANTHROPIC_API_KEY, ANTHROPIC_MODEL, _requests.post)
    except ValueError as e:
        raise HTTPException(502, str(e))


@api_router.post("/admin/scan/sudut-kertas", dependencies=[Depends(require_admin_pin)])
async def scan_sudut_kertas(foto: UploadFile = File(...)):
    """4 sudut selembar kertas dokumen di foto (AI vision) untuk potong otomatis di Scan Dokumen.
    TIDAK menyimpan apa pun. Hasil `sudut` = null bila AI tak menemukan kertas atau jawabannya tak masuk akal;
    frontend lalu memakai deteksi lokal. Model: SCAN_KERTAS_MODEL, bila kosong ikut ANTHROPIC_MODEL."""
    import kertas_scan
    if not ANTHROPIC_API_KEY:
        raise HTTPException(503, "Potong otomatis AI belum aktif: ANTHROPIC_API_KEY belum diisi di Railway.")
    media = (foto.content_type or "").split(";")[0].strip().lower()
    if media not in kertas_scan.ALLOWED_MEDIA:
        raise HTTPException(400, "Format foto harus JPG, PNG, atau WEBP.")
    data = await foto.read()
    if not data or len(data) > kertas_scan.MAX_BYTES:
        raise HTTPException(400, "Foto kosong atau lebih dari 4 MB.")
    model = os.environ.get("SCAN_KERTAS_MODEL", "").strip() or ANTHROPIC_MODEL
    try:
        raw = await asyncio.to_thread(kertas_scan.call_ai, data, media, ANTHROPIC_API_KEY, model, _requests.post)
    except ValueError as e:
        raise HTTPException(502, str(e))
    sudut = kertas_scan.sudut_kertas(raw)
    return {"sudut": sudut, "alasan": "" if sudut else "AI tidak menemukan kertas yang masuk akal"}


@api_router.post("/admin/scan/baca-dokumen", dependencies=[Depends(require_admin_pin)])
async def scan_baca_dokumen(foto: UploadFile = File(...)):
    """Baca foto dokumen pakai AI untuk Scan Berkas: berapa lembar kertas, sudut tiap lembar, dan jenis / no. dokumen / nopol / tanggal
    (bahan nama berkas otomatis). TIDAK menyimpan apa pun. Field yang tak terbaca/meragukan = null, frontend memakai cadangan.
    Model: SCAN_KERTAS_MODEL, bila kosong ikut ANTHROPIC_MODEL."""
    import baca_dokumen
    if not ANTHROPIC_API_KEY:
        raise HTTPException(503, "Baca dokumen AI belum aktif: ANTHROPIC_API_KEY belum diisi di Railway.")
    media = (foto.content_type or "").split(";")[0].strip().lower()
    if media not in baca_dokumen.ALLOWED_MEDIA:
        raise HTTPException(400, "Format foto harus JPG, PNG, atau WEBP.")
    data = await foto.read()
    if not data or len(data) > baca_dokumen.MAX_BYTES:
        raise HTTPException(400, "Foto kosong atau lebih dari 4 MB.")
    model = os.environ.get("SCAN_KERTAS_MODEL", "").strip() or ANTHROPIC_MODEL
    try:
        raw = await asyncio.to_thread(baca_dokumen.call_ai, data, media, ANTHROPIC_API_KEY, model, _requests.post)
    except ValueError as e:
        raise HTTPException(502, str(e))
    return baca_dokumen.normalisasi(raw)


@api_router.get("/admin/drivers/{driver_id}", dependencies=[Depends(require_admin_pin)])
async def get_driver(driver_id: str):
    drv = await db.drivers.find_one({"driver_id": driver_id}, {"_id": 0})
    if not drv: raise HTTPException(404, "Driver tidak ditemukan")
    return drv


class DriverCatatanBody(BaseModel):
    jenis: str  # "warning" | "komplain"
    catatan: str
    tanggal: Optional[str] = None


@api_router.post("/admin/drivers/{driver_id}/catatan", dependencies=[Depends(require_admin_pin)])
async def add_driver_catatan(driver_id: str, body: DriverCatatanBody):
    """Catatan warning/komplain manual per driver -- dicatat admin, dipakai
    buat riwayat performa driver (bukan sistem otomatis)."""
    if body.jenis not in ("warning", "komplain"):
        raise HTTPException(400, "Jenis harus 'warning' atau 'komplain'")
    catatan = body.catatan.strip()
    if not catatan:
        raise HTTPException(400, "Catatan tidak boleh kosong")
    drv = await db.drivers.find_one({"driver_id": driver_id})
    if not drv:
        raise HTTPException(404, "Driver tidak ditemukan")
    now = datetime.utcnow().isoformat()
    entry = {
        "id": uuid.uuid4().hex[:8],
        "jenis": body.jenis,
        "catatan": catatan,
        "tanggal": (body.tanggal or now)[:10],
        "created_at": now,
    }
    await db.drivers.update_one({"driver_id": driver_id}, {"$push": {"catatan_log": entry}, "$set": {"updated_at": now}})
    return entry


@api_router.delete("/admin/drivers/{driver_id}/catatan/{catatan_id}", dependencies=[Depends(require_admin_pin)])
async def delete_driver_catatan(driver_id: str, catatan_id: str):
    result = await db.drivers.update_one({"driver_id": driver_id}, {"$pull": {"catatan_log": {"id": catatan_id}}})
    if result.modified_count == 0:
        raise HTTPException(404, "Catatan tidak ditemukan")
    return {"ok": True}


# ══════════════════════════════════════════════════════
# PELANGGAN PROFILE SYSTEM (Customer Price Memory)
# ══════════════════════════════════════════════════════

import random as _random
import string as _string

def _gen_pelanggan_id() -> str:
    return uuid.uuid4().hex[:8]

def _gen_token(n: int = 12) -> str:
    chars = _string.ascii_letters + _string.digits
    return "".join(_random.choice(chars) for _ in range(n))

class PelangganCreateBody(BaseModel):
    nama_pt: str
    pic_nama: str = ""
    pic_hp: str = ""
    catatan: str = ""
    margin_khusus: dict = {}

class PelangganPatchBody(BaseModel):
    catatan: Optional[str] = None
    pic_nama: Optional[str] = None
    pic_hp: Optional[str] = None
    margin_khusus: Optional[dict] = None

class PelangganHargaBody(BaseModel):
    rute: str
    hpp: int
    harga_deal: int
    tipe_kendaraan: str
    catatan: str = ""
    asuransi: int = 0
    moda: str = ""

@api_router.post("/admin/pelanggan", dependencies=[Depends(require_admin_pin)])
async def create_pelanggan(body: PelangganCreateBody):
    """Create a new pelanggan profile or return existing (case-insensitive)."""
    import re as _re
    nama_pt = body.nama_pt.strip()
    if not nama_pt:
        raise HTTPException(400, "nama_pt tidak boleh kosong")
    existing = await db.pelanggan_profiles.find_one(
        {"nama_pt": _re.compile(r"^\s*" + _re.escape(nama_pt) + r"\s*$", _re.IGNORECASE)},
        {"_id": 0}
    )
    if existing:
        return existing
    now = datetime.utcnow().isoformat()
    doc = {
        "id": _gen_pelanggan_id(),
        "nama_pt": nama_pt,
        "pic_nama": body.pic_nama.strip(),
        "pic_hp": body.pic_hp.strip(),
        "catatan": body.catatan.strip(),
        "margin_khusus": body.margin_khusus or {},
        "token": _gen_token(12),
        "created_at": now,
        "harga_history": [],
    }
    await db.pelanggan_profiles.insert_one(doc)
    doc.pop("_id", None)
    return doc

@api_router.get("/admin/pelanggan", dependencies=[Depends(require_admin_pin)])
async def list_pelanggan(q: Optional[str] = None):
    """List all pelanggan sorted by nama_pt, optional search by q."""
    import re as _re
    filt = {}
    if q:
        filt["nama_pt"] = _re.compile(_re.escape(q.strip()), _re.IGNORECASE)
    items = []
    async for p in db.pelanggan_profiles.find(filt, {"_id": 0, "harga_history": 0}).sort("nama_pt", 1):
        items.append(p)
    return {"count": len(items), "items": items}

@api_router.get("/admin/pelanggan/{pelanggan_id}", dependencies=[Depends(require_admin_pin)])
async def get_pelanggan(pelanggan_id: str):
    """Get full pelanggan document including last 20 harga_history."""
    doc = await db.pelanggan_profiles.find_one({"id": pelanggan_id}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Pelanggan tidak ditemukan")
    doc["harga_history"] = (doc.get("harga_history") or [])[-300:]
    return doc

@api_router.patch("/admin/pelanggan/{pelanggan_id}", dependencies=[Depends(require_admin_pin)])
async def patch_pelanggan(pelanggan_id: str, body: PelangganPatchBody):
    """Update catatan, pic_nama, pic_hp, margin_khusus."""
    upd = {}
    if body.catatan is not None: upd["catatan"] = body.catatan.strip()
    if body.pic_nama is not None: upd["pic_nama"] = body.pic_nama.strip()
    if body.pic_hp is not None: upd["pic_hp"] = body.pic_hp.strip()
    if body.margin_khusus is not None: upd["margin_khusus"] = body.margin_khusus
    if not upd:
        raise HTTPException(400, "Tidak ada field yang diupdate")
    res = await db.pelanggan_profiles.update_one({"id": pelanggan_id}, {"$set": upd})
    if res.matched_count == 0:
        raise HTTPException(404, "Pelanggan tidak ditemukan")
    return {"ok": True}

@api_router.post("/admin/pelanggan/{pelanggan_id}/harga", dependencies=[Depends(require_admin_pin)])
async def add_pelanggan_harga(pelanggan_id: str, body: PelangganHargaBody):
    """Push a new price record to harga_history."""
    doc = await db.pelanggan_profiles.find_one({"id": pelanggan_id}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Pelanggan tidak ditemukan")
    margin_aktual = round((body.harga_deal / body.hpp - 1) * 100, 1) if body.hpp else 0
    entry = {
        "id": _gen_pelanggan_id(),
        "rute": body.rute,
        "hpp": body.hpp,
        "harga_deal": body.harga_deal,
        "margin_aktual": margin_aktual,
        "tipe_kendaraan": body.tipe_kendaraan,
        "catatan": body.catatan.strip(),
        "asuransi": body.asuransi,
        "moda": body.moda,
        "tanggal": datetime.utcnow().isoformat(),
    }
    await db.pelanggan_profiles.update_one(
        {"id": pelanggan_id},
        {"$push": {"harga_history": {"$each": [entry], "$slice": -300}}}
    )
    updated = await db.pelanggan_profiles.find_one({"id": pelanggan_id}, {"_id": 0})
    updated["harga_history"] = (updated.get("harga_history") or [])[-300:]
    return updated


class PelangganHargaPatchBody(BaseModel):
    # Semua opsional, tapi minimal satu harus diisi. Harga dan Tipe Kendaraan/Moda
    # bisa diubah sendiri-sendiri, jadi tipe unit nggak perlu input ulang satu rute.
    harga_deal: Optional[int] = None
    tipe_kendaraan: Optional[str] = None
    moda: Optional[str] = None


@api_router.patch("/admin/pelanggan/{pelanggan_id}/harga/{harga_id}", dependencies=[Depends(require_admin_pin)])
async def patch_pelanggan_harga(pelanggan_id: str, harga_id: str, body: PelangganHargaPatchBody):
    """Ubah 1 entry harga yang udah ada: harga_deal (kasus nego; margin_aktual dihitung
    ulang otomatis), tipe_kendaraan, dan/atau moda -- salah ketik tipe unit cukup
    dikoreksi di sini tanpa input ulang rute."""
    if body.harga_deal is None and body.tipe_kendaraan is None and body.moda is None:
        raise HTTPException(400, "Tidak ada field yang diubah")
    if body.harga_deal is not None and body.harga_deal <= 0:
        raise HTTPException(400, "harga_deal harus lebih dari 0")
    tipe = body.tipe_kendaraan.strip() if body.tipe_kendaraan is not None else None
    if tipe is not None and (not tipe or len(tipe) > 80):
        raise HTTPException(400, "Tipe kendaraan wajib diisi (maks. 80 karakter)")
    moda = body.moda.strip()[:120] if body.moda is not None else None
    doc = await db.pelanggan_profiles.find_one({"id": pelanggan_id}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Pelanggan tidak ditemukan")
    history = doc.get("harga_history") or []
    idx = next((i for i, h in enumerate(history) if h.get("id") == harga_id), None)
    if idx is None:
        raise HTTPException(404, "Data harga tidak ditemukan")
    if body.harga_deal is not None:
        history[idx]["harga_deal"] = body.harga_deal
        hpp = history[idx].get("hpp") or 0
        history[idx]["margin_aktual"] = round((body.harga_deal / hpp - 1) * 100, 1) if hpp else 0
    if tipe is not None:
        history[idx]["tipe_kendaraan"] = tipe
    if moda is not None:
        history[idx]["moda"] = moda
    await db.pelanggan_profiles.update_one({"id": pelanggan_id}, {"$set": {"harga_history": history}})
    updated = await db.pelanggan_profiles.find_one({"id": pelanggan_id}, {"_id": 0})
    updated["harga_history"] = (updated.get("harga_history") or [])[-200:]
    return updated


@api_router.delete("/admin/pelanggan/{pelanggan_id}", dependencies=[Depends(require_admin_pin)])
async def delete_pelanggan(pelanggan_id: str):
    """Delete a pelanggan profile entirely."""
    result = await db.pelanggan_profiles.delete_one({"id": pelanggan_id})
    if result.deleted_count == 0:
        raise HTTPException(404, "Pelanggan tidak ditemukan")
    return {"ok": True}

@api_router.delete("/admin/pelanggan/{pelanggan_id}/harga", dependencies=[Depends(require_admin_pin)])
async def clear_pelanggan_harga(pelanggan_id: str):
    """Clear ALL price records for a pelanggan."""
    result = await db.pelanggan_profiles.update_one(
        {"id": pelanggan_id},
        {"$set": {"harga_history": []}}
    )
    if result.matched_count == 0:
        raise HTTPException(404, "Pelanggan tidak ditemukan")
    updated = await db.pelanggan_profiles.find_one({"id": pelanggan_id}, {"_id": 0})
    return updated

@api_router.delete("/admin/pelanggan/{pelanggan_id}/harga/{harga_id}", dependencies=[Depends(require_admin_pin)])
async def delete_pelanggan_harga(pelanggan_id: str, harga_id: str):
    """Remove one price record from harga_history by its id."""
    result = await db.pelanggan_profiles.update_one(
        {"id": pelanggan_id},
        {"$pull": {"harga_history": {"id": harga_id}}}
    )
    if result.modified_count == 0:
        raise HTTPException(404, "Data harga tidak ditemukan")
    updated = await db.pelanggan_profiles.find_one({"id": pelanggan_id}, {"_id": 0})
    return updated

@api_router.get("/pelanggan/{token}")
async def public_pelanggan_harga(token: str):
    """Public endpoint — return PT name + last 10 price records (no HPP/margin)."""
    doc = await db.pelanggan_profiles.find_one({"token": token}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Link tidak valid")
    history = (doc.get("harga_history") or [])[-200:]
    safe_history = [
        {
            "rute": h.get("rute"),
            "harga_deal": h.get("harga_deal"),
            "tipe_kendaraan": h.get("tipe_kendaraan"),
            "tanggal": h.get("tanggal"),
            "asuransi": h.get("asuransi", 0),
            "catatan": h.get("catatan", ""),
            "moda": h.get("moda", ""),
        }
        for h in history
    ]
    safe_history.reverse()
    return {"nama_pt": doc["nama_pt"], "harga_history": safe_history}


# ── Permintaan Harga Supplier ──────────────────────────────────────────
# Admin bikin daftar rute yang butuh harga dari perwakilan supplier di
# daerah (Sulawesi/Kalimantan dll). Link token dikirim ke perwakilan --
# mereka tinggal isi kolom harga per rute tanpa perlu login/PIN.

def _gen_permintaan_id() -> str:
    return uuid.uuid4().hex[:8]


class PermintaanHargaRowBody(BaseModel):
    asal: str
    tujuan: str
    tipe_kendaraan: str
    moda: str = ""


class PermintaanHargaCreateBody(BaseModel):
    nama_supplier: str
    catatan: str = ""
    supplier_id: Optional[str] = None
    rows: List[PermintaanHargaRowBody]


async def _gen_req_no() -> str:
    """Nomor request REQ-YYMMDD-NNN (urut per hari)."""
    d = _wib_now().strftime("%y%m%d")
    cnt = await db.permintaan_harga.count_documents({"req_no": {"$regex": f"^REQ-{d}-"}})
    return f"REQ-{d}-{cnt + 1:03d}"

async def _match_supplier_id(nama: str) -> Optional[str]:
    """Link ke master supplier kalau namanya cocok (tanpa bikin master baru)."""
    if not nama:
        return None
    doc = await db.supplier_profiles.find_one({"nama": {"$regex": f"^{re.escape(nama.strip())}$", "$options": "i"}}, {"id": 1})
    return doc.get("id") if doc else None


@api_router.post("/admin/permintaan-harga", dependencies=[Depends(require_admin_pin)])
async def create_permintaan_harga(body: PermintaanHargaCreateBody):
    nama_supplier = body.nama_supplier.strip()
    if not nama_supplier:
        raise HTTPException(400, "Nama supplier tidak boleh kosong")
    rows_in = [r for r in body.rows if r.asal.strip() and r.tujuan.strip() and r.tipe_kendaraan.strip()]
    if not rows_in:
        raise HTTPException(400, "Minimal 1 rute (asal, tujuan, tipe kendaraan) harus diisi")
    now = datetime.utcnow().isoformat()
    doc = {
        "id": _gen_permintaan_id(),
        "req_no": await _gen_req_no(),
        "nama_supplier": nama_supplier,
        "supplier_id": body.supplier_id or await _match_supplier_id(nama_supplier),
        "catatan": body.catatan.strip(),
        "token": _gen_token(12),
        "created_at": now,
        "status": "pending",
        "submitted_at": None,
        "rows": [
            {
                "id": uuid.uuid4().hex[:8],
                "asal": r.asal.strip(),
                "tujuan": r.tujuan.strip(),
                "tipe_kendaraan": r.tipe_kendaraan.strip(),
                "moda": (r.moda or "").strip(),
                "harga": None,
                "filled_at": None,
            }
            for r in rows_in
        ],
    }
    await db.permintaan_harga.insert_one(doc)
    doc.pop("_id", None)
    return doc


@api_router.get("/admin/permintaan-harga", dependencies=[Depends(require_admin_pin)])
async def list_permintaan_harga():
    items = await db.permintaan_harga.find({}, {"_id": 0}).sort("created_at", -1).to_list(500)
    return {"items": items}


@api_router.get("/admin/permintaan-harga/{pid}", dependencies=[Depends(require_admin_pin)])
async def get_permintaan_harga(pid: str):
    doc = await db.permintaan_harga.find_one({"id": pid}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Permintaan tidak ditemukan")
    return doc


@api_router.delete("/admin/permintaan-harga/{pid}", dependencies=[Depends(require_admin_pin)])
async def delete_permintaan_harga(pid: str):
    result = await db.permintaan_harga.delete_one({"id": pid})
    if result.deleted_count == 0:
        raise HTTPException(404, "Permintaan tidak ditemukan")
    return {"ok": True}


# ── Template Permintaan Harga (route yang sering dipakai, reuse ke supplier lain) ──
class PermintaanTemplateBody(BaseModel):
    nama: str
    catatan: str = ""
    rows: List[PermintaanHargaRowBody]

@api_router.post("/admin/permintaan-templates", dependencies=[Depends(require_admin_pin)])
async def create_permintaan_template(body: PermintaanTemplateBody):
    nama = body.nama.strip()
    if not nama:
        raise HTTPException(400, "Nama template tidak boleh kosong")
    rows = [{"asal": r.asal.strip(), "tujuan": r.tujuan.strip(), "tipe_kendaraan": r.tipe_kendaraan.strip(), "moda": (r.moda or "").strip()}
            for r in body.rows if r.asal.strip() and r.tujuan.strip() and r.tipe_kendaraan.strip()]
    if not rows:
        raise HTTPException(400, "Minimal 1 rute")
    doc = {"id": _gen_permintaan_id(), "nama": nama, "catatan": body.catatan.strip(), "rows": rows, "created_at": datetime.utcnow().isoformat()}
    await db.permintaan_templates.insert_one(doc)
    doc.pop("_id", None)
    return doc

@api_router.get("/admin/permintaan-templates", dependencies=[Depends(require_admin_pin)])
async def list_permintaan_templates():
    items = await db.permintaan_templates.find({}, {"_id": 0}).sort("created_at", -1).to_list(500)
    return {"items": items}

@api_router.delete("/admin/permintaan-templates/{tid}", dependencies=[Depends(require_admin_pin)])
async def delete_permintaan_template(tid: str):
    r = await db.permintaan_templates.delete_one({"id": tid})
    if r.deleted_count == 0:
        raise HTTPException(404, "Template tidak ditemukan")
    return {"ok": True}


@api_router.get("/minta-harga/{token}")
async def public_get_permintaan_harga(token: str):
    """Public endpoint (no PIN) -- dibuka perwakilan supplier lewat link."""
    doc = await db.permintaan_harga.find_one({"token": token}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Link tidak valid")
    return {
        "nama_supplier": doc["nama_supplier"],
        "catatan": doc.get("catatan", ""),
        "status": doc.get("status", "pending"),
        "rows": [
            {"id": r["id"], "asal": r["asal"], "tujuan": r["tujuan"], "tipe_kendaraan": r["tipe_kendaraan"], "moda": r.get("moda", ""), "harga": r.get("harga")}
            for r in doc.get("rows", [])
        ],
    }


class PermintaanHargaSubmitRow(BaseModel):
    id: str
    harga: int


class PermintaanHargaSubmitBody(BaseModel):
    rows: List[PermintaanHargaSubmitRow]


@api_router.post("/minta-harga/{token}/submit")
async def public_submit_permintaan_harga(token: str, body: PermintaanHargaSubmitBody):
    """Public endpoint (no PIN) -- perwakilan supplier submit harga yang udah diisi."""
    doc = await db.permintaan_harga.find_one({"token": token})
    if not doc:
        raise HTTPException(404, "Link tidak valid")
    rows = doc.get("rows", [])
    by_id = {r["id"]: r for r in rows}
    now = datetime.utcnow().isoformat()
    updated_any = False
    for item in body.rows:
        if item.id in by_id and item.harga and item.harga > 0:
            by_id[item.id]["harga"] = item.harga
            by_id[item.id]["filled_at"] = now
            updated_any = True
    if not updated_any:
        raise HTTPException(400, "Tidak ada harga yang diisi")
    all_filled = all(r.get("harga") for r in rows)
    new_status = "submitted" if all_filled else "partial"
    await db.permintaan_harga.update_one(
        {"token": token},
        {"$set": {"rows": rows, "status": new_status, "submitted_at": now}},
    )
    return {"ok": True, "status": new_status}


# ══════════════════════════════════════════════════════
# SUPPLIER PAYMENT SYSTEM (jasa supir/SDM per unit — DP bertahap,
# bukti transfer, sisa otomatis kehitung). Struktur & pola endpoint-nya
# sengaja disamain kayak Pelanggan Profile System di atas.
# ══════════════════════════════════════════════════════

def _gen_supplier_id() -> str:
    return uuid.uuid4().hex[:8]


async def _gen_no_faktur(db, supplier_id: str, projects=None) -> str:
    """No. Faktur Pembelian: FP{urut 2 digit}_{DDMMYYYY}_{YYYY} (mis. FP01_18122026_2026).
    Urutan dihitung PER SUPPLIER dan mulai 01 lagi tiap ganti bulan (waktu WIB).
    Counter atomik di doc_counters; tidak pernah lebih kecil dari faktur supplier itu
    yang sudah tercatat di bulan yang sama, jadi tidak ada nomor kembar.
    1 faktur = 1 projek supplier (boleh banyak unit)."""
    now = datetime.now(timezone.utc) + timedelta(hours=7)
    yy, mm, dd = f"{now.year:04d}", f"{now.month:02d}", f"{now.day:02d}"
    rx = re.compile(rf"^FP(\d{{2,3}})_\d{{2}}{mm}{yy}_{yy}$")
    ada = 0
    for pr in (projects or []):
        m = rx.match(str((pr or {}).get("no_faktur") or ""))
        if m:
            ada = max(ada, int(m.group(1)))
    kunci = f"faktur-beli:{yy}-{mm}:{supplier_id}"
    await db.doc_counters.update_one({"_id": kunci}, {"$max": {"seq": ada}}, upsert=True)
    await db.doc_counters.update_one({"_id": kunci}, {"$inc": {"seq": 1}})
    doc = await db.doc_counters.find_one({"_id": kunci})
    seq = int((doc or {}).get("seq") or 1)
    return f"FP{seq:02d}_{dd}{mm}{yy}_{yy}"


# Default tarif pajak (bisa dioverride per tagihan; jangan hard-code di UI).
PPN_RATE_DEFAULT = 1.1    # % dari DPP (PPN yang ditagih supplier, on top harga)
PPH23_RATE_DEFAULT = 2.0  # % dari DPP (PPh 23 dipotong dari transfer supplier)


def _supplier_job_totals(job: dict, extra_paid: int = 0) -> dict:
    """Hitung total_terbayar & sisa dari daftar payments — bukan disimpan,
    dihitung ulang tiap read biar nggak pernah nyimpang dari data payments.

    `extra_paid` = jumlah ALOKASI pembayaran Rekon (level supplier) yang
    diarahkan ke job ini. Dihitung sebagai 'sudah dibayar' TANPA bikin entri
    payment di job (pembayaran aslinya ada di supplier.rekon_payments). Default
    0 → perilaku lama persis sama (backward-compatible).

    Biaya tambahan per unit (job['tambahan'] = [{id,label,amount}]) NAMBAH tagihan:
    total efektif = harga deal awal + seluruh biaya tambahan. `harga_deal`
    dipertahankan supaya PDF Driver bisa memisahkan harga awal vs tambahan,
    sedangkan `total_harga` yang dikembalikan = nilai efektif (dipakai semua
    total/sisa/kartu supaya angka konsisten di mana-mana).

    PAJAK (Fase 1) — TERPISAH dari harga jasa, TIDAK menganggap PPh23 sbg diskon:
      DPP           = harga jasa (harga_deal + tambahan)  = total_harga
      PPN           = DPP × ppn_rate%      (kalau ppn_enabled) — ditagih supplier
      TOTAL INVOICE = DPP + PPN            — nilai invoice supplier
      PPh 23        = DPP × pph23_rate%    (kalau pph23_enabled) — dipotong, jadi utang pajak
      NET TRANSFER  = TOTAL INVOICE − PPh23 — yang benar-benar ditransfer ke supplier
    Sisa dihitung terhadap NET TRANSFER. Kalau tanpa pajak → net = DPP, jadi
    angka lama TIDAK berubah (backward-compatible)."""
    terbayar = sum((p.get("amount") or 0) for p in (job.get("payments") or [])) + int(extra_paid or 0)
    job = dict(job)
    base = job.get("total_harga") or 0
    tambahan = job.get("tambahan") or []
    tambahan_total = sum((t.get("amount") or 0) for t in tambahan)
    dpp = base + tambahan_total
    job["harga_deal"] = base
    job["tambahan_total"] = tambahan_total
    job["total_harga"] = dpp
    # ── Pajak ──
    ppn_on = bool(job.get("ppn_enabled"))
    pph_on = bool(job.get("pph23_enabled"))
    ppn_rate = job.get("ppn_rate") if job.get("ppn_rate") is not None else PPN_RATE_DEFAULT
    pph_rate = job.get("pph23_rate") if job.get("pph23_rate") is not None else PPH23_RATE_DEFAULT
    ppn = int(round(dpp * (ppn_rate or 0) / 100.0)) if ppn_on else 0
    pph23 = int(round(dpp * (pph_rate or 0) / 100.0)) if pph_on else 0
    total_invoice = dpp + ppn
    net_transfer = total_invoice - pph23
    job["dpp"] = dpp
    job["ppn_enabled"] = ppn_on
    job["pph23_enabled"] = pph_on
    job["ppn_rate"] = ppn_rate
    job["pph23_rate"] = pph_rate
    job["ppn"] = ppn
    job["pph23"] = pph23
    job["total_invoice"] = total_invoice
    job["net_transfer"] = net_transfer
    job["total_terbayar"] = terbayar
    # ── DUA SALDO BERBEDA (jangan pakai satu "sisa" untuk semuanya) ──
    # 1) SISA TRANSFER SUPPLIER = Net Transfer − pembayaran bank ke supplier.
    #    Ini yang masih harus ditransfer tunai ke supplier.
    sisa_transfer = net_transfer - terbayar
    # 2) SISA KEWAJIBAN INVOICE (buat status CLOSE) = Total Invoice − pembayaran
    #    − PPh23 yang sudah diakui/dipotong. PPh23 BUKAN diskon: nilai invoice
    #    diselesaikan oleh pembayaran supplier + PPh23 dipotong.
    #    PPh23 diakui "dipotong" saat net supplier sudah lunas (withholding
    #    terealisasi saat transfer selesai); administrasi bukti potong menyusul Fase 3.
    pph_recognized = pph23 if (pph23 > 0 and net_transfer > 0 and terbayar >= net_transfer) else 0
    sisa_kewajiban = total_invoice - terbayar - pph_recognized
    job["sisa_transfer"] = sisa_transfer
    job["sisa"] = sisa_transfer          # alias backward-compat (kode lama pakai "sisa")
    job["pph23_recognized"] = pph_recognized
    job["sisa_kewajiban"] = sisa_kewajiban
    # Status pembayaran supplier (basis NET TRANSFER). Status pajak/CLOSED penuh
    # menyusul di Fase 3; ini status dasar yang aman & backward-compatible.
    # Status pembayaran dari LEDGER (satu sumber kebenaran). terbayar sudah
    # termasuk alokasi Rekon → status otomatis naik belum→sebagian→lunas.
    job["pay_status"] = ledger_status.tagihan_status(dpp, net_transfer, terbayar)
    job["pay_status_label"] = ledger_status.status_label(job["pay_status"])
    # Status pajak: none (tanpa PPh23) | pending (belum dipotong/net belum lunas)
    #             | dipotong (sudah dipotong; administrasi bukti potong = Fase 3)
    if not pph_on:
        job["pph23_status"] = "none"
    elif pph_recognized > 0:
        job["pph23_status"] = "dipotong"
    else:
        job["pph23_status"] = "pending"
    # Status operasional gabungan (Fase 3 lengkapi CLOSED utk yg kena pajak via bukti potong).
    if dpp <= 0:
        job["status"] = "draft"
    elif terbayar <= 0:
        job["status"] = "belum"
    elif sisa_transfer > 0:
        job["status"] = "sebagian"
    elif pph_on:
        job["status"] = "supplier_terbayar"   # net beres, pajak belum selesai (bukti potong Fase 3)
    else:
        job["status"] = "closed"              # tanpa pajak: kewajiban selesai
    # Selisih Harga (buat laporan format Supplier) — TERPISAH dari ongkos di atas,
    # tidak memengaruhi total_harga/sisa. Selisih = Harga Invoice - Harga Deal.
    job["selisih"] = (job.get("selisih_invoice") or 0) - (job.get("selisih_deal") or 0)
    return job


def _supplier_rekon_overview(sup: dict) -> dict:
    """Ringkasan pembayaran Audit Rekon di LEVEL SUPPLIER (terpisah dari jobs).
    Pembayaran rekon TIDAK ditaruh di job dummy — disimpan di
    supplier['rekon_payments']. Masing-masing bisa punya `allocations`
    [{job_id, amount}] ke tagihan yang sudah dikonfirmasi.

    Return:
      alloc_by_job          : {job_id: total_alokasi}  → dipakai sbg extra_paid job
      total_rekon           : total uang rekon yang masuk (non-reversed)
      total_rekon_allocated : total yang sudah dialokasikan ke tagihan
      total_unallocated     : total yang BELUM dialokasikan
      rekon_payments        : daftar pembayaran + status alokasi (buat Riwayat)
    """
    rps = [p for p in (sup.get("rekon_payments") or []) if p.get("status") != "reversed"]
    # Alokasi ke unit yang SUDAH TIDAK ADA (mis. unit dihapus / invoice diimpor ulang) tidak boleh dianggap "teralokasi":
    # uangnya tetap ada, jadi dilaporkan sebagai alokasi yatim dan masuk "Belum Dialokasikan" (bukan hilang dari tampilan).
    ids_job = {j.get("id") for j in (sup.get("jobs") or [])}
    yatim_total = 0
    alloc_by_job, total_rekon, total_alloc, out = {}, 0, 0, []
    by_entity = {}   # pembukuan DIPISAH per source_entity (PT vs CV) — wajib kontrak
    for p in rps:
        amt = p.get("amount") or 0
        total_rekon += amt
        a_sum = 0
        y_sum = 0
        for a in (p.get("allocations") or []):
            jid = a.get("job_id"); av = a.get("amount") or 0
            if jid and av > 0:
                if jid not in ids_job:
                    y_sum += av      # alokasi yatim: tidak dihitung sebagai teralokasi
                    continue
                alloc_by_job[jid] = alloc_by_job.get(jid, 0) + av
                a_sum += av
        yatim_total += y_sum
        total_alloc += a_sum
        status = "allocated" if (amt > 0 and a_sum >= amt) else ("partial" if a_sum > 0 else "unallocated")
        pp = dict(p)
        pp["allocated"] = a_sum
        pp["unallocated"] = max(0, amt - a_sum)
        pp["alloc_status"] = status
        pp["alokasi_yatim"] = y_sum
        pp["link_status"] = "perlu_hubungkan_ulang" if y_sum > 0 else ("tertaut" if status == "allocated" else "belum_dialokasikan")
        out.append(pp)
        # Agregasi per entitas — JANGAN gabung PT & CV (kewajiban terpisah).
        ent = p.get("source_entity") or (p.get("rekon") or {}).get("source_entity") or "TANPA_ENTITAS"
        e = by_entity.setdefault(ent, {"total_rekon": 0, "total_allocated": 0,
                                       "total_unallocated": 0, "count": 0})
        e["total_rekon"] += amt
        e["total_allocated"] += a_sum
        e["total_unallocated"] += max(0, amt - a_sum)
        e["count"] += 1
    rev = [{"id": p.get("id"), "amount": p.get("amount") or 0, "tanggal": p.get("tanggal"),
            "bank_transaction_id": p.get("bank_transaction_id"), "reversed_at": p.get("reversed_at"),
            "reversal_reason": p.get("reversal_reason") or ""}
           for p in (sup.get("rekon_payments") or []) if p.get("status") == "reversed"]
    return {
        "rekon_reversed": rev,
        "alloc_by_job": alloc_by_job,
        "total_rekon": total_rekon,
        "total_rekon_allocated": total_alloc,
        "total_unallocated": max(0, total_rekon - total_alloc),
        "total_alokasi_yatim": yatim_total,
        "perlu_verifikasi": [p for p in (sup.get("rekon_payments_tahan") or []) if p.get("dup_status") == "perlu_verifikasi" and p.get("status") != "reversed"],
        "total_perlu_verifikasi": sum((p.get("amount") or 0) for p in (sup.get("rekon_payments_tahan") or [])
                                       if p.get("dup_status") == "perlu_verifikasi" and p.get("status") != "reversed"),
        "by_entity": by_entity,
        "rekon_payments": out,
    }


async def _ensure_supplier_projects(doc: dict) -> dict:
    """Migrasi lazy buat supplier lama (sebelum fitur Projek ada): job yang
    belum punya project_id di-assign ke 'Projek 1' yang auto-dibikin, sekali,
    lalu disimpan balik. Setelah ini, semua kode boleh asumsikan tiap job
    punya project_id dan supplier punya minimal 1 project."""
    jobs = doc.get("jobs") or []
    projects = doc.get("projects") or []
    orphan = [j for j in jobs if not j.get("project_id")]
    if not orphan:
        return doc
    if not projects:
        projects = [{
            "id": _gen_supplier_id(), "nama": "Projek 1", "status": "open",
            "created_at": doc.get("created_at") or datetime.utcnow().isoformat(),
            "closed_at": None,
        }]
    target_id = projects[0]["id"]
    for j in orphan:
        j["project_id"] = target_id
    # Migrasi lazy: tulis HANYA bila `jobs` belum berubah (CAS). Bila bentrok dengan penulis lain, jangan menimpa:
    # data di memori tetap lengkap untuk respons ini dan migrasi diulang pada pembacaan berikutnya.
    try:
        await _jobs_commit(doc["id"], doc.get("jobs_ver"), {"jobs": jobs, "projects": projects})
        doc["jobs_ver"] = (doc.get("jobs_ver") or 0) + 1
    except JobsConflict:
        pass
    doc["jobs"] = jobs
    doc["projects"] = projects
    return doc


def _get_or_create_active_project(doc: dict):
    """Return (project_id, projects_list). Projek 'aktif' = projek open yang
    paling baru dibikin -- unit baru otomatis masuk ke situ. Kalau semua
    projek udah closed (atau belum ada sama sekali), auto-bikin projek baru."""
    projects = list(doc.get("projects") or [])
    # Pembelian per nomor isinya tetap: unit lepas tidak boleh nyasar ke nomor itu.
    open_projects = [p for p in projects if p.get("status") == "open" and p.get("jenis") != pembelian.JENIS]
    if open_projects:
        return open_projects[-1]["id"], projects
    new_proj = {
        "id": _gen_supplier_id(), "nama": f"Projek {len(projects) + 1}", "status": "open",
        "created_at": datetime.utcnow().isoformat(), "closed_at": None,
    }
    projects.append(new_proj)
    return new_proj["id"], projects


class SupplierCreateBody(BaseModel):
    nama: str
    jenis: str = ""       # cth: "Jasa Supir", "SDM", "Lainnya" — bebas teks
    no_hp: str = ""
    catatan: str = ""


class SupplierPatchBody(BaseModel):
    jenis: Optional[str] = None
    no_hp: Optional[str] = None
    catatan: Optional[str] = None
    ringkasan_catatan: Optional[str] = None   # keterangan yang tampil di PDF Ringkasan (mis. selisih/hutang)


class SupplierJobBody(BaseModel):
    vehicle_type: str = ""
    nopol: str = ""
    no_rangka: str = ""
    asal_kota: str = ""
    tujuan_kota: str = ""
    total_harga: int = 0            # DPP / harga jasa. Boleh 0 = Draft (Harga Belum Lengkap)
    catatan: str = ""
    project_id: Optional[str] = None
    tanggal: Optional[str] = None   # manual date (YYYY-MM-DD); kosong = hari ini
    tag: str = ""                   # Tag/Judul Kelompok laporan (pembatas visual PDF; TIDAK ikut hitungan)
    no_invoice_supplier: str = ""   # Nomor invoice dari supplier (referensi saja; TIDAK ikut hitungan)
    entity_id: Optional[str] = None # PT/CV pembukuan (pt-alyssa/cv-alyssa-trans) — additive, HPP per entitas
    selisih_deal: Optional[int] = None    # Harga Deal (buat laporan Selisih format Supplier)
    selisih_invoice: Optional[int] = None # Harga Invoice; Selisih = Invoice - Deal (rumus existing)
    # Referensi order/customer (dibawa otomatis dari Duplikat ke Vendor) — link ke
    # Order yang sama, TAPI ledger tetap terpisah dari Invoice Customer.
    order_id: Optional[str] = None
    customer_ref: str = ""
    # Pajak supplier (terpisah dari harga). Default: tanpa pajak (backward-compatible).
    ppn_enabled: bool = False
    ppn_rate: Optional[float] = None      # % dari DPP; None = pakai default
    pph23_enabled: bool = False
    pph23_rate: Optional[float] = None    # % dari DPP; None = pakai default


class SupplierProjectBody(BaseModel):
    nama: str = ""


# ── Baca invoice supplier (PDF/foto) pakai AI → baris tagihan siap dimasukkan ──
ANTHROPIC_API_KEY = os.environ.get("ANTHROPIC_API_KEY", "").strip()
ANTHROPIC_MODEL = os.environ.get("ANTHROPIC_MODEL", "claude-sonnet-5-5").strip() or "claude-sonnet-5-5"

_INVOICE_PROMPT = (
    "Ini invoice/tagihan dari supplier angkutan kendaraan (darat/kapal). Format tiap supplier berbeda-beda "
    "(kolom bisa bernama TGL, TUJUAN, DESKRIPSI, JENIS UNIT, NOPOL, NOKA/NOPOL, VIN/VRN, DESTINATION, HARGA, PRICE, AMOUNT, JUMLAH, KAPAL). "
    "Baca SEMUA baris yang berisi unit (satu baris = satu kendaraan/unit); abaikan baris kosong dan baris total. "
    "Balas HANYA dengan JSON valid, tanpa penjelasan, bentuk:\n"
    '{"rows":[{"vehicle_type":"","nopol":"","no_rangka":"","asal_kota":"","tujuan_kota":"","harga_satuan":0,"biaya_tambahan":[{"label":"","amount":0}],"total_harga":0,"tanggal":"YYYY-MM-DD atau kosong","catatan":""}],'
    '"no_invoice":"","tanggal_invoice":"YYYY-MM-DD atau kosong","total_invoice":0}\n'
    "Aturan:\n"
    "- no_invoice = nomor invoice/Ref No/Invoice No di kepala dokumen. tanggal_invoice = tanggal invoice di kepala dokumen "
    "(bulan Indonesia atau Inggris, mis. '5 November 2026', '05-Nov-26', '10 Oktober 2026'), ubah ke YYYY-MM-DD.\n"
    "- harga_satuan = harga jasa per unit tanpa biaya tambahan; biaya_tambahan = daftar biaya per unit di luar harga satuan (mis. 'Biaya pengambilan' 1.400.000), tiap item label + amount. "
    "total_harga = harga_satuan + jumlah biaya_tambahan, dalam rupiah, angka bulat tanpa titik/koma. Kalau ada kolom harga satuan dan jumlah, pakai jumlah per baris.\n"
    "- nopol = plat nomor (mis. 'B 9496 BBF', 'G 1054 VE'), huruf besar. Kalau kolomnya gabungan Noka/Nopol: isi nopol bila bentuknya plat; "
    "bila hanya angka/kode panjang tanpa pola plat (mis. '135666', '11897', VIN/VRN), isi no_rangka dan kosongkan nopol. Nomor yang hanya beberapa digit (mis. 6 digit) tulis apa adanya di no_rangka; JANGAN dilengkapi atau ditebak.\n"
    "- vehicle_type = jenis/merek unit (mis. 'HILUX DC', 'X Pander', 'Bus Medium', 'CD PEMADAM'). Kalau ada kolom jenis dan deskripsi terpisah, pakai jenis dan taruh sisanya di catatan.\n"
    "- asal_kota dan tujuan_kota: ambil dari baris bila ada pola 'A-B' / 'A - B' (mis. 'Surabaya-Lombok', 'BPP - JKT'). "
    "Kalau baris hanya punya tujuan, ambil asal dari kepala dokumen (Port of Loading / asal), dan tujuan dari baris atau Port of Discharge. "
    "Tulis persis seperti tertulis (jangan mengubah atau memperluas singkatan, jangan menebak).\n"
    "- Satu baris invoice bisa memuat BEBERAPA unit (kolom Unit/Kts > 1, dengan beberapa plat atau nomor tertulis bertumpuk di kolom Nopol/Noka). "
    "Pecah menjadi SATU objek rows PER unit/plat; tiap unit memakai harga satuan (BUKAN jumlah baris). "
    "Contoh: Unit 2, plat 'S 8625 HN' dan 'S 8614 HN', harga satuan 10.600.000 -> 2 rows masing-masing 10.600.000.\n"
    "- Biaya tambahan yang tertulis di baris/di bawah baris yang sama dengan harga satuan sendiri (mis. 'Ambil di ... 1.400.000' per unit, jumlah 2.800.000 untuk 2 unit) "
    "dimasukkan sebagai biaya_tambahan tiap unit itu (harga_satuan 10.600.000, biaya_tambahan [{label:'Biaya pengambilan', amount:1.400.000}], total_harga 12.000.000) dan keterangan lokasinya di catatan. "
    "Jumlah semua total_harga harus sama dengan total di dokumen.\n"
    "- Kolom deskripsi sering berisi: tanggal, rute 'Kota A-Kota B', jenis unit, dan keterangan lain; pisahkan sesuai field.\n"
    "- tanggal = tanggal di baris unit itu bila ada (YYYY-MM-DD), selain itu kosong.\n"
    "- Info tambahan seperti nama kapal/vessel, voyage, ETD/ETA, atau jenis layanan taruh di catatan, singkat.\n"
    "- Kosongkan field yang tidak tertulis, JANGAN menebak. "
    "Kalau harga hanya tertulis sebagai total keseluruhan dan tidak per unit, isi total_harga 0 dan isi total_invoice.\n"
    "- total_invoice = angka Total Tagihan/Total Pembayaran/Amount Due di dokumen bila ada, selain itu 0."
)


def _parse_invoice_ai(data: bytes, media_type: str) -> dict:
    import base64 as _b64
    import json as _json
    if not ANTHROPIC_API_KEY:
        raise HTTPException(503, "Fitur baca invoice belum aktif: ANTHROPIC_API_KEY belum diisi di Railway.")
    b64 = _b64.b64encode(data).decode()
    block = ({"type": "document", "source": {"type": "base64", "media_type": "application/pdf", "data": b64}}
             if media_type == "application/pdf"
             else {"type": "image", "source": {"type": "base64", "media_type": media_type, "data": b64}})
    try:
        r = _requests.post(
            "https://api.anthropic.com/v1/messages",
            headers={"x-api-key": ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01", "content-type": "application/json"},
            json={"model": ANTHROPIC_MODEL, "max_tokens": 8000,
                  "messages": [{"role": "user", "content": [block, {"type": "text", "text": _INVOICE_PROMPT}]}]},
            timeout=120,
        )
    except Exception as e:
        raise HTTPException(502, f"Gagal menghubungi layanan AI: {e}")
    if r.status_code != 200:
        logger.warning("parse-invoice AI error %s: %s", r.status_code, r.text[:300])
        raise HTTPException(502, f"Layanan AI menolak permintaan (kode {r.status_code}). Cek ANTHROPIC_API_KEY / model.")
    txt = "".join(c.get("text", "") for c in (r.json().get("content") or []) if c.get("type") == "text").strip()
    if txt.startswith("```"):
        txt = txt.strip("`")
        if txt[:4].lower() == "json":
            txt = txt[4:]
    a, b = txt.find("{"), txt.rfind("}")
    try:
        return _json.loads(txt[a:b + 1])
    except Exception:
        raise HTTPException(422, "Invoice tidak terbaca. Coba foto lebih jelas/terang, atau upload PDF aslinya.")


@api_router.get("/admin/ai-check", dependencies=[Depends(require_admin_pin)])
async def ai_check():
    """Tes koneksi AI untuk fitur baca invoice. Tidak menampilkan key (hanya 7 karakter awal & panjang)."""
    key = ANTHROPIC_API_KEY
    out = {"ada_key": bool(key), "awalan": key[:7] if key else "", "panjang": len(key), "model": ANTHROPIC_MODEL,
           "format_ok": key.startswith("sk-ant-")}
    if not key:
        out["pesan"] = "ANTHROPIC_API_KEY belum terbaca oleh server. Pastikan variable ada di service backend (fleetlocation) dan deploy ulang sudah ACTIVE."
        return out
    if not out["format_ok"]:
        out["pesan"] = "Key tidak diawali 'sk-ant-'. Itu bukan key Anthropic (mungkin dari layanan lain). Buat key di platform.claude.com/settings/keys."
        return out

    def _call():
        return _requests.post(
            "https://api.anthropic.com/v1/messages",
            headers={"x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json"},
            json={"model": ANTHROPIC_MODEL, "max_tokens": 8, "messages": [{"role": "user", "content": "ping"}]},
            timeout=30,
        )
    try:
        r = await asyncio.to_thread(_call)
    except Exception as e:
        out["status"] = 0
        out["pesan"] = f"Tidak bisa menghubungi Anthropic dari server: {e}"
        return out
    out["status"] = r.status_code
    if r.status_code == 200:
        out["pesan"] = "OK. Key valid dan saldo cukup. Baca invoice siap dipakai."
    else:
        try:
            detail = (r.json().get("error") or {}).get("message", "")
        except Exception:
            detail = ""
        hint = {401: "Key ditolak (salah/dihapus/salah salin).", 402: "Saldo tidak cukup.", 403: "Key tidak punya izin.",
                404: "Nama model tidak dikenali.", 429: "Terlalu banyak permintaan, coba lagi sebentar."}.get(r.status_code, "")
        out["pesan"] = f"Ditolak Anthropic (kode {r.status_code}). {hint} {detail}".strip()
    return out


@api_router.post("/admin/suppliers/{supplier_id}/parse-invoice", dependencies=[Depends(require_admin_pin)])
async def parse_supplier_invoice(supplier_id: str, file: UploadFile = File(...)):
    """Baca invoice supplier (PDF/foto) → daftar unit untuk DICEK dulu di layar.
    Endpoint ini TIDAK menyimpan apa pun; penyimpanan lewat endpoint jobs biasa."""
    sup = await db.supplier_profiles.find_one({"id": supplier_id}, {"_id": 0, "id": 1, "jobs": 1, "import_riwayat": 1})
    if not sup:
        raise HTTPException(404, "Supplier tidak ditemukan")
    data = await file.read()
    if not data:
        raise HTTPException(400, "File kosong")
    src_info = {"nama": (file.filename or "")[:200], "ukuran": len(data), "sha256": SI.source_sha(data)}
    if len(data) > 20 * 1024 * 1024:
        raise HTTPException(413, "File terlalu besar (maks 20 MB)")
    ext = os.path.splitext(file.filename or "")[1].lower()
    ctype = (file.content_type or "").lower()
    if data[:4] == b"%PDF" or ext == ".pdf" or ctype == "application/pdf":
        media = "application/pdf"
    else:
        from PIL import Image
        try:
            if _is_heic(ext, ctype):
                data = _convert_heic_bytes(data)
            img = Image.open(io.BytesIO(data))
            img = img.convert("RGB")
            img.thumbnail((2400, 2400))
            buf = io.BytesIO()
            img.save(buf, format="JPEG", quality=88)
            data, media = buf.getvalue(), "image/jpeg"
        except Exception:
            raise HTTPException(400, "File harus PDF atau foto (JPG/PNG/HEIC)")
    res = await asyncio.to_thread(_parse_invoice_ai, data, media)
    def _kn(v):
        return re.sub(r"\s+", " ", str(v or "").strip().upper())
    # Dobel = unit yang SAMA (plat/rangka) di rute yang SAMA dengan harga dasar yang SAMA.
    # Unit sama dengan rute beda (atau harga beda) = perjalanan lain, bukan dobel.
    existing = set()
    for j in (sup.get("jobs") or []):
        rute = (_kn(j.get("asal_kota")), _kn(j.get("tujuan_kota")))
        for ident in (_kn(j.get("nopol")), _kn(j.get("no_rangka"))):
            if ident:
                existing.add((ident, rute, int(j.get("total_harga") or 0)))

    def _int(v):
        try:
            return max(0, int(float(str(v).replace(".", "").replace(",", ".") if isinstance(v, str) else v)))
        except Exception:
            return 0
    rows = []
    for r in (res.get("rows") or [])[:300]:
        if not isinstance(r, dict):
            continue
        nr = SI.normalize_row(r)      # harga dasar + biaya tambahan, identitas lemah (mis. 6 digit) ditandai
        nopol, rangka = nr["nopol"], nr["no_rangka"]
        row = {
            "vehicle_type": nr["vehicle_type"],
            "nopol": nopol, "no_rangka": rangka,
            "asal_kota": nr["asal_kota"], "tujuan_kota": nr["tujuan_kota"],
            "total_harga": nr["total_harga"], "harga_dasar": nr["harga_dasar"], "tambahan": nr["tambahan"],
            "ident_status": nr["ident_status"], "ident_catatan": nr["ident_catatan"],
            "tanggal": nr["tanggal"] or str(r.get("tanggal") or "").strip()[:10],
            "catatan": nr["catatan"],
            "duplikat": False,
        }
        rute = (_kn(row["asal_kota"]), _kn(row["tujuan_kota"]))
        hrg = int(row["harga_dasar"] or 0)
        row["duplikat"] = bool((_kn(nopol), rute, hrg) in existing and nopol) or bool((_kn(rangka), rute, hrg) in existing and rangka)
        if row["nopol"] or row["no_rangka"] or row["total_harga"] or row["vehicle_type"]:
            rows.append(row)
    # ── Cocokkan dengan PO/Order admin (db.orders): identitas persis + rute; 6 digit terakhir noka = "kemungkinan" ──
    pairs = await _import_po_pairs(rows)
    for row in rows:
        m = SI.match_po(row, pairs)
        row["po_status"] = m["status"]
        if m["status"] == "tidak_ada":
            row["po"] = None
            continue
        row["po"] = {
            "order_id": m["order_id"], "customer": m["customer"], "vehicle_type": "", "nopol": m["nopol"], "no_rangka": m["no_rangka"],
            "asal_kota": m["asal_kota"], "tujuan_kota": m["tujuan_kota"], "jumlah": 1, "status": m["status"],
        }
        if m["status"] != "kemungkinan":      # isi yang kosong dari PO (data invoice tidak ditimpa); sebagian cocok tidak dipakai
            for k in ("nopol", "no_rangka", "asal_kota", "tujuan_kota"):
                if not row[k] and row["po"].get(k):
                    row[k] = row["po"][k]
    # ── Duplikat terhadap supplier LAIN (peringatan, tidak memblokir) + file yang sama pernah diimpor ──
    lain = await _import_dupe_other_suppliers(rows, supplier_id)
    for i, row in enumerate(rows):
        row["duplikat_supplier_lain"] = lain.get(i, [])
    sudah = next((e for e in (sup.get("import_riwayat") or []) if e.get("status") == "berhasil" and src_info["sha256"] in SI.sha_impor(e)), None)
    return {"rows": rows, "no_invoice": str(res.get("no_invoice") or "").strip(),
            "tanggal_invoice": str(res.get("tanggal_invoice") or "").strip()[:10],
            "total_invoice": _int(res.get("total_invoice")), "sumber": src_info,
            "file_sudah_diimpor": ({"batch_no": sudah.get("batch_no"), "at": sudah.get("at"), "jumlah_unit": sudah.get("jumlah_unit")} if sudah else None)}


async def _import_po_pairs(rows):
    """Kumpulkan pasangan (order, unit) kandidat PO untuk baris-baris impor (satu query)."""
    nk = SI.nk
    exact = {nk(x) for r in rows for x in (r.get("nopol"), r.get("no_rangka")) if nk(x)}
    if not exact:
        return []
    pats = ["".join(re.escape(ch) + r"\s*" for ch in i) for i in exact]
    rx = re.compile("^\\s*(" + "|".join(pats) + ")\\s*$", re.IGNORECASE)
    conds = [{"units.nopol": rx}, {"units.no_rangka": rx}, {"nopol": rx}, {"no_rangka": rx}]
    tails = [re.escape(i) for i in exact if i.isdigit() and 4 <= len(i) < 17]
    if tails:
        rx2 = re.compile("(" + "|".join(tails) + ")\\s*$", re.IGNORECASE)
        conds += [{"units.no_rangka": rx2}, {"no_rangka": rx2}]
    pairs = []
    async for o in db.orders.find({"$or": conds}, {"_id": 0}).sort("created_at", -1).limit(600):
        us = o.get("units") if isinstance(o.get("units"), list) and o.get("units") else [o]
        for u in us:
            pairs.append((o, u))
    return pairs


async def _import_dupe_other_suppliers(rows, supplier_id):
    """{indeks baris: [nama supplier lain]} untuk unit yang sama di rute yang sama pada supplier lain."""
    idents = {SI.nk(x) for r in rows for x in (r.get("nopol"), r.get("no_rangka")) if SI.nk(x)}
    if not idents:
        return {}
    pats = ["".join(re.escape(ch) + r"\s*" for ch in i) for i in idents]
    rx = re.compile("^\\s*(" + "|".join(pats) + ")\\s*$", re.IGNORECASE)
    keys_by_sup = {}
    async for sp in db.supplier_profiles.find({"id": {"$ne": supplier_id}, "status": {"$ne": "archived"}, "$or": [{"jobs.nopol": rx}, {"jobs.no_rangka": rx}]},
                                              {"_id": 0, "id": 1, "nama": 1, "jobs.nopol": 1, "jobs.no_rangka": 1, "jobs.asal_kota": 1, "jobs.tujuan_kota": 1, "jobs.tanggal": 1, "jobs.total_harga": 1}).limit(100):
        keys_by_sup[sp.get("nama") or sp.get("id")] = SI.existing_keys(sp.get("jobs") or [])
    out = {}
    for i, r in enumerate(rows):
        k = SI.row_key(r)
        if not k:
            continue
        hit = [nama for nama, ks in keys_by_sup.items() if k in ks]
        if hit:
            out[i] = hit[:5]
    return out


async def _import_log_gagal(supplier_id: str, info: dict):
    """Catat percobaan impor yang gagal/ditolak (best-effort; terpisah dari riwayat sukses agar kunci idempotensi tidak terblokir)."""
    try:
        await db.supplier_profiles.update_one({"id": supplier_id}, {"$push": {"import_gagal": {"$each": [info], "$slice": -50}}})
    except Exception as e:   # pencatatan gagal tidak boleh menutupi error aslinya
        logger.warning("import_gagal log error: %s", e)


@api_router.post("/admin/suppliers/{supplier_id}/import-invoice", dependencies=[Depends(require_admin_pin)])
async def import_supplier_invoice(
    supplier_id: str, request: Request, body: Dict[str, Any] = Body(...),
    x_admin_pin: Optional[str] = Header(default=None, alias="X-Admin-Pin"),
    authorization: Optional[str] = Header(default=None, alias="Authorization"),
):
    """KONFIRMASI & SIMPAN TAGIHAN dari preview impor invoice.
    - Semua unit divalidasi dulu; bila ada kesalahan -> 422 dan TIDAK ada yang tersimpan.
    - Penyimpanan = SATU update atomik pada dokumen supplier (unit + riwayat impor sekaligus). Tidak ada data setengah masuk.
    - Idempoten: kunci `key` yang sama tidak menambah unit lagi (mengembalikan hasil impor sebelumnya).
    - Tidak membuat pembayaran dan tidak mengubah status lunas. Nomor invoice supplier tidak pernah dikarang
      (bila kosong, unit diberi nomor batch impor internal IMP-... di field terpisah)."""
    who = await _resolve_admin(request, x_admin_pin, authorization)
    u = who.get("user") or {}
    oleh = (u.get("nama") or u.get("email") or ("PIN admin" if who.get("kind") == "pin" else "Admin"))[:80]
    doc = await db.supplier_profiles.find_one({"id": supplier_id}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Supplier tidak ditemukan")
    rows_in = body.get("rows") if isinstance(body.get("rows"), list) else []
    now = datetime.utcnow().isoformat()
    today = today_wib()
    norm = [SI.normalize_row(r) for r in rows_in[: SI.MAX_ROWS + 1]]
    pairs = await _import_po_pairs(norm) if norm and len(norm) <= SI.MAX_ROWS else []
    po_matches = {i: SI.match_po(r, pairs) for i, r in enumerate(norm)}
    projects = list(doc.get("projects") or [])
    pid = body.get("project_id") if body.get("project_id") and any(p.get("id") == body.get("project_id") for p in projects) else None
    nomor_baru = bool(body.get("nomor_baru")) and not pid     # 1 simpan = 1 nomor pembelian sendiri (tidak menyatu dengan yang lama)
    if nomor_baru:
        pid = _gen_supplier_id()
    elif not pid:
        pid, projects = _get_or_create_active_project(doc)
    try:
        plan = SI.build_plan(supplier_id, doc, body, today=today, now_iso=now, by=oleh, new_id=_gen_supplier_id,
                             po_matches=po_matches, project_id=pid, projects=projects)
    except SI.ImportError_ as e:
        await _import_log_gagal(supplier_id, {"at": now, "oleh": oleh, "status": "ditolak", "errors": e.errors[:30],
                                              "sumber": body.get("source") if isinstance(body.get("source"), dict) else {}})
        raise HTTPException(422, {"pesan": "Impor ditolak. Tidak ada data yang tersimpan.", "errors": e.errors, "warnings": e.warnings})
    ent = plan["idempotent_entry"]
    if ent:
        return {"ok": True, "sudah_diimpor": True, **_import_summary(ent)}
    upd = {"$push": {"jobs": {"$each": plan["jobs"]}, "import_riwayat": plan["entry"]}, "$inc": {"jobs_ver": 1}}
    if nomor_baru:           # nomor dibuat setelah semua unit lolos validasi, jadi impor yang ditolak tidak membuang nomor
        no = await _gen_no_faktur(db, supplier_id, projects)
        proj, _ = pembelian.susun([], {**body, "key": plan["key"]}, new_id=lambda: pid, no_faktur=no, entity_id="", now_iso=now,
                                  tgl=pembelian.tanggal(body.get("tanggal_invoice")) or today)
        upd["$push"]["projects"] = proj
        plan["entry"].update({"no_faktur": no, "project_id": pid})
    elif projects != (doc.get("projects") or []):
        upd["$set"] = {"projects": projects}
    try:
        res = await db.supplier_profiles.update_one({"id": supplier_id, "import_riwayat.key": {"$ne": plan["key"]}}, upd)
    except Exception as e:
        logger.exception("import-invoice gagal menyimpan")
        await _import_log_gagal(supplier_id, {"at": now, "oleh": oleh, "status": "gagal", "errors": [f"Gagal menyimpan: {e}"][:1],
                                              "sumber": plan["entry"].get("sumber") or {}})
        raise HTTPException(500, {"pesan": "Gagal menyimpan. Tidak ada unit yang masuk; aman diulang dengan kunci yang sama.", "errors": [str(e)[:200]], "warnings": []})
    if res.matched_count == 0:     # kunci sudah ada (permintaan ulang/balapan) atau supplier hilang
        cur = await db.supplier_profiles.find_one({"id": supplier_id}, {"_id": 0, "import_riwayat": 1})
        if not cur:
            raise HTTPException(404, "Supplier tidak ditemukan")
        old = next((e for e in (cur.get("import_riwayat") or []) if e.get("key") == plan["key"] and e.get("status") == "berhasil"), None)
        if old:
            return {"ok": True, "sudah_diimpor": True, **_import_summary(old)}
        if any(e.get("key") == plan["key"] and e.get("status") == "dibatalkan" for e in (cur.get("import_riwayat") or [])):
            raise HTTPException(409, "Batch impor ini sudah dibatalkan. Unggah ulang invoice (kunci baru) untuk membuat impor baru.")
        raise HTTPException(409, "Impor tidak dapat diproses. Muat ulang halaman lalu coba lagi.")
    return {"ok": True, "sudah_diimpor": False, **_import_summary(plan["entry"]), "peringatan": plan["warnings"]}


def _import_summary(e: dict) -> dict:
    return {"no_faktur": e.get("no_faktur") or "", "project_id": e.get("project_id") or "", "batch_no": e.get("batch_no"), "jumlah_unit": e.get("jumlah_unit"), "total": e.get("total"), "key": e.get("key"),
            "job_ids": [x.get("job_id") for x in (e.get("unit") or [])], "pencocokan": e.get("pencocokan") or {},
            "perlu_konfirmasi": e.get("perlu_konfirmasi") or 0, "at": e.get("at"), "oleh": e.get("oleh")}


@api_router.get("/admin/suppliers/{supplier_id}/import-riwayat/{key}/batal-preview", dependencies=[Depends(require_admin_pin)])
async def import_batal_preview(supplier_id: str, key: str):
    """Pratinjau dampak pembatalan batch impor (unit mana yang dihapus, total berkurang berapa, dan apa yang MEMBLOKIR). Hanya baca."""
    doc = await db.supplier_profiles.find_one({"id": supplier_id}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Supplier tidak ditemukan")
    pv = SI.batal_preview(doc, key)
    if not pv.get("ada"):
        raise HTTPException(404, "Batch impor tidak ditemukan")
    return pv


@api_router.post("/admin/suppliers/{supplier_id}/import-riwayat/{key}/batalkan", dependencies=[Depends(require_admin_pin)])
@_jobs_retry()
async def import_batalkan(
    supplier_id: str, key: str, request: Request, body: Dict[str, Any] = Body(...),
    x_admin_pin: Optional[str] = Header(default=None, alias="X-Admin-Pin"),
    authorization: Optional[str] = Header(default=None, alias="Authorization"),
):
    """Batalkan satu batch impor (hanya setelah konfirmasi admin + alasan).
    - Hanya unit milik batch (import_id) yang dihapus, dan HANYA bila SEMUA unit bersih: tanpa pembayaran, alokasi transfer,
      keterkaitan Leg/Trip, dan tanpa perubahan nominal setelah impor. Bila ada yang tidak bersih -> 409, tidak ada yang berubah.
    - Transaksi historis tidak pernah dihapus. Salinan lengkap unit yang dibatalkan disimpan di `import_dibatalkan` (jejak audit).
    - Atomik: satu update (dijaga versi `jobs_ver` dan syarat tidak ada alokasi ke unit tsb). Pembatalan ulang = tidak berbuat apa-apa."""
    if body.get("konfirmasi") is not True:
        raise HTTPException(400, "Konfirmasi admin diperlukan untuk membatalkan batch impor.")
    alasan = re.sub(r"\s+", " ", str(body.get("alasan") or "").strip())[:300]
    if len(alasan) < 5:
        raise HTTPException(400, "Isi alasan pembatalan (minimal 5 karakter).")
    who = await _resolve_admin(request, x_admin_pin, authorization)
    u = who.get("user") or {}
    oleh = (u.get("nama") or u.get("email") or ("PIN admin" if who.get("kind") == "pin" else "Admin"))[:80]
    doc = await db.supplier_profiles.find_one({"id": supplier_id}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Supplier tidak ditemukan")
    pv = SI.batal_preview(doc, key)
    if not pv.get("ada"):
        raise HTTPException(404, "Batch impor tidak ditemukan")
    if pv.get("sudah_dibatalkan"):
        return {"ok": True, "sudah_dibatalkan": True, "batch_no": pv.get("batch_no"), "dibatalkan": pv.get("dibatalkan")}
    if not pv.get("boleh"):
        await _import_log_gagal(supplier_id, {"at": datetime.utcnow().isoformat(), "oleh": oleh, "status": "batal_diblokir", "errors": [
            f"{b['unit']}: {'; '.join(b['alasan'])}" for b in pv["blokir"]][:20], "sumber": {"batch_no": pv.get("batch_no")}})
        raise HTTPException(409, {"pesan": "Pembatalan diblokir: ada unit yang sudah memiliki pembayaran/alokasi/keterkaitan atau diubah setelah impor. Tidak ada data yang diubah.",
                                  "blokir": pv["blokir"], "errors": [f"{b['unit']}: {'; '.join(b['alasan'])}" for b in pv["blokir"]]})
    ids = [x["job_id"] for x in pv["unit"] if x.get("ada")]
    removed = [copy.deepcopy(j) for j in (doc.get("jobs") or []) if j.get("id") in ids]
    remaining = [j for j in (doc.get("jobs") or []) if j.get("id") not in ids]
    now = datetime.utcnow().isoformat()
    audit = {"id": _gen_supplier_id(), "key": key, "batch_no": pv.get("batch_no"), "at": now, "oleh": oleh, "alasan": alasan,
             "jumlah_unit": len(removed), "total_tagihan": pv["dampak"]["total_tagihan"], "unit_dibatalkan": removed}
    ver = doc.get("jobs_ver")
    flt = {"id": supplier_id, "jobs_ver": ver if ver is not None else {"$exists": False},
           "import_riwayat": {"$elemMatch": {"key": key, "status": "berhasil"}},
           "rekon_payments.allocations.job_id": {"$nin": ids}}
    upd = {"$set": {"jobs": remaining, "import_riwayat.$.status": "dibatalkan",
                    "import_riwayat.$.dibatalkan": {"at": now, "oleh": oleh, "alasan": alasan}},
           "$inc": {"jobs_ver": 1}, "$push": {"import_dibatalkan": audit}}
    res = await db.supplier_profiles.update_one(flt, upd)
    if res.matched_count == 0:
        cur = await db.supplier_profiles.find_one({"id": supplier_id}, {"_id": 0})
        if not cur:
            raise HTTPException(404, "Supplier tidak ditemukan")
        pv2 = SI.batal_preview(cur, key)
        if pv2.get("sudah_dibatalkan"):
            return {"ok": True, "sudah_dibatalkan": True, "batch_no": pv2.get("batch_no"), "dibatalkan": pv2.get("dibatalkan")}
        if not pv2.get("boleh"):
            raise HTTPException(409, {"pesan": "Pembatalan diblokir karena data unit berubah (mis. alokasi/pembayaran baru). Tidak ada data yang diubah.",
                                      "blokir": pv2.get("blokir") or [], "errors": [f"{b['unit']}: {'; '.join(b['alasan'])}" for b in pv2.get("blokir") or []]})
        raise JobsConflict()
    return {"ok": True, "sudah_dibatalkan": False, "batch_no": pv.get("batch_no"), "jumlah_unit_dihapus": len(removed),
            "total_tagihan_berkurang": pv["dampak"]["total_tagihan"], "oleh": oleh, "at": now}


@api_router.get("/admin/suppliers/{supplier_id}/import-riwayat", dependencies=[Depends(require_admin_pin)])
async def import_riwayat_supplier(supplier_id: str):
    """Riwayat impor invoice (siapa, kapan, sumber file, hasil pencocokan) + percobaan yang gagal/ditolak. Hanya baca."""
    doc = await db.supplier_profiles.find_one({"id": supplier_id}, {"_id": 0, "id": 1, "import_riwayat": 1, "import_gagal": 1})
    if not doc:
        raise HTTPException(404, "Supplier tidak ditemukan")
    return {"riwayat": list(reversed(doc.get("import_riwayat") or [])), "gagal": list(reversed(doc.get("import_gagal") or []))}


async def _pastikan_kontak_supplier(nama: str, no_hp: str = "") -> None:
    """Supplier baru otomatis masuk Kontak. Kontak yang sudah ada tidak diubah; gagal di sini tidak menggagalkan penyimpanan supplier."""
    try:
        k = _norm_contact_name(nama)
        async for c in db.contacts.find({"jenis": "supplier"}, {"_id": 0, "nama": 1}):
            if _norm_contact_name(c.get("nama")) == k:
                return
        await db.contacts.insert_one({"id": "CT-" + uuid.uuid4().hex[:10], **_contact_doc(ContactBody(nama=nama, jenis="supplier", no_hp=no_hp or "")),
                                      "created_at": datetime.now(timezone.utc).isoformat()})
    except Exception as e:
        logger.warning("kontak supplier otomatis gagal: %s", e)


@api_router.post("/admin/suppliers", dependencies=[Depends(require_admin_pin)])
async def create_supplier(body: SupplierCreateBody):
    """Create supplier baru, atau return yang udah ada (case-insensitive by nama)."""
    import re as _re
    nama = body.nama.strip()
    if not nama:
        raise HTTPException(400, "nama tidak boleh kosong")
    existing = await db.supplier_profiles.find_one(
        {"nama": _re.compile(r"^\s*" + _re.escape(nama) + r"\s*$", _re.IGNORECASE), "status": {"$ne": "archived"}},
        {"_id": 0},
    )
    if existing:
        return existing
    await _pastikan_kontak_supplier(nama, body.no_hp)
    now = datetime.utcnow().isoformat()
    doc = {
        "id": _gen_supplier_id(),
        "nama": nama,
        "jenis": body.jenis.strip(),
        "no_hp": body.no_hp.strip(),
        "catatan": body.catatan.strip(),
        "created_at": now,
        "jobs": [],
    }
    await db.supplier_profiles.insert_one(doc)
    doc.pop("_id", None)
    return doc


@api_router.get("/admin/suppliers", dependencies=[Depends(require_admin_pin)])
async def list_suppliers(q: Optional[str] = None, arsip: bool = False):
    """List semua supplier, urut nama, optional search by q. Ikutan hitung
    grand total (semua job) per supplier biar kelihatan di daftar tanpa
    perlu buka detail satu-satu."""
    import re as _re
    filt = {"status": ({"$eq": "archived"} if arsip else {"$ne": "archived"})}   # arsip=true -> hanya yang diarsipkan
    if q:
        filt["nama"] = _re.compile(_re.escape(q.strip()), _re.IGNORECASE)
    items = []
    async for s in db.supplier_profiles.find(filt).sort("nama", 1):
        s.pop("_id", None)
        jobs = [_supplier_job_totals(j) for j in (s.get("jobs") or [])]
        s["grand_total_harga"] = sum(j.get("total_harga") or 0 for j in jobs)
        s["grand_total_terbayar"] = sum(j.get("total_terbayar") or 0 for j in jobs)
        s["grand_sisa"] = sum(j.get("sisa") or 0 for j in jobs)
        s["jumlah_unit"] = len(jobs)
        s.pop("jobs", None)  # daftar ringkas — detail job cuma di endpoint detail
        items.append(s)
    return {"count": len(items), "items": items}


# NB: harus SEBELUM /admin/suppliers/{supplier_id}; kalau tidak, 'pricelist' tertangkap sebagai supplier_id (404).
@api_router.get("/admin/suppliers/pricelist", dependencies=[Depends(require_admin_pin)])
async def supplier_pricelist(limit: int = 3000):
    """Daftar Harga: semua job supplier yang sudah LUNAS (sisa<=0 & ada harga)
    -> referensi harga aktual per rute (HPP). Dicari asal/tujuan di frontend."""
    out = []
    async for s in db.supplier_profiles.find(_SUP_AKTIF, {"_id": 0}):
        snama = s.get("nama") or "-"
        for j in (s.get("jobs") or []):
            jt = _supplier_job_totals(j)
            total = jt.get("total_harga") or 0
            if total <= 0 or (jt.get("sisa") or 0) > 0:
                continue  # cuma yang LUNAS & ada harganya
            asal = (j.get("asal_kota") or "").strip()
            tuj = (j.get("tujuan_kota") or "").strip()
            out.append({
                "supplier_id": s.get("id"), "supplier_nama": snama,
                "job_id": j.get("id"),
                "asal": asal, "tujuan": tuj, "rute": _rute_str(asal, tuj),
                "vehicle_type": j.get("vehicle_type") or "",
                "nopol": j.get("nopol") or "",
                "harga": total,
                "tanggal": j.get("tanggal") or j.get("created_at") or "",
            })
    out.sort(key=lambda x: x.get("tanggal") or "", reverse=True)
    return {"items": out[:limit]}


@api_router.post("/admin/penawaran/permintaan-harga", dependencies=[Depends(require_admin_pin)])
async def penawaran_baca_permintaan(file: UploadFile = File(...)):
    """Baca lembar permintaan harga pelanggan (Excel/CSV, atau foto/PDF lewat AI) dan cocokkan tiap baris
    ke harga beli supplier (HPP). Hanya membaca & menghitung; tidak menyimpan apa pun.
    Margin dan harga akhir ditentukan admin di layar."""
    data = await file.read()
    if not data or len(data) > 10 * 1024 * 1024:
        raise HTTPException(400, "File kosong atau lebih dari 10 MB.")
    nama = (file.filename or "").lower()
    media = (file.content_type or "").split(";")[0].strip().lower()
    try:
        if nama.endswith((".xlsx", ".xlsm")) or "spreadsheetml" in media:
            baris = permintaan_harga.baca_xlsx(data)
        elif nama.endswith(".csv") or media in ("text/csv", "application/csv"):
            baris = permintaan_harga.baca_csv(data)
        elif media in ("image/jpeg", "image/png", "image/webp", "application/pdf"):
            if not ANTHROPIC_API_KEY:
                raise HTTPException(503, "Baca foto/PDF belum aktif: ANTHROPIC_API_KEY belum diisi di Railway. Pakai file Excel/CSV.")
            baris = await asyncio.to_thread(permintaan_harga.baca_ai, data, media, ANTHROPIC_API_KEY, ANTHROPIC_MODEL, _requests.post)
        else:
            raise HTTPException(400, "Format file harus Excel (.xlsx), CSV, foto (JPG/PNG), atau PDF.")
    except ValueError as e:
        raise HTTPException(422, str(e))
    except HTTPException:
        raise
    except Exception as e:
        logger.warning(f"[permintaan-harga] gagal membaca file: {e}")
        raise HTTPException(422, "File tidak bisa dibaca. Pastikan ada kolom Tipe Kendaraan, Lokasi Pengambilan, Lokasi Pengiriman.")
    if not baris:
        raise HTTPException(422, "Tidak ada baris yang terbaca. Pastikan ada judul kolom Tipe Kendaraan, Lokasi Pengambilan, dan Lokasi Pengiriman.")
    if len(baris) > 1000:
        raise HTTPException(400, "Maksimal 1000 baris per file.")
    harga_beli = (await supplier_pricelist(limit=20000)).get("items", [])
    hasil = permintaan_harga.cocokkan(baris, harga_beli)
    return {"rows": hasil, "total": len(hasil),
            "cocok": sum(1 for r in hasil if r["cocok"]), "tanpa_hpp": sum(1 for r in hasil if not r["cocok"])}


@api_router.post("/admin/penawaran/permintaan-harga/xlsx", dependencies=[Depends(require_admin_pin)])
async def penawaran_permintaan_xlsx(body: dict = Body(...)):
    """Tulis Excel hasil (tata letak sama dengan lembar permintaan; kolom Biaya Pengiriman terisi)."""
    rows = [r for r in (body.get("rows") or []) if isinstance(r, dict)][:1000]
    if not rows:
        raise HTTPException(400, "Tidak ada baris")
    judul = str(body.get("judul") or "")[:120]
    xl = permintaan_harga.ke_xlsx(rows, judul)
    fn = "penawaran-" + re.sub(r"[^a-z0-9]+", "-", (judul or "harga").lower()).strip("-")[:40] + ".xlsx"
    return Response(xl, media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    headers={"Content-Disposition": f'attachment; filename="{fn}"'})


@api_router.get("/admin/suppliers/saran", dependencies=[Depends(require_admin_pin)])
async def saran_input_supplier():
    """Bahan input cepat halaman Supplier (hanya baca). Disusun dari data tersimpan, jadi selalu sinkron."""
    sup = [s async for s in db.supplier_profiles.find(_SUP_AKTIF, {"_id": 0, "id": 1, "nama": 1, "no_hp": 1, "jobs": 1})]
    kontak = [c async for c in db.contacts.find({"jenis": "supplier"}, {"_id": 0, "nama": 1, "no_hp": 1, "bank": 1, "no_rekening": 1})]
    return saran_supplier.susun(sup, kontak)


@api_router.get("/admin/suppliers/tagihan-masuk", dependencies=[Depends(require_admin_pin)])
async def tagihan_masuk_semua():
    """Semua tagihan kiriman supplier yang menunggu diterima (untuk pemberitahuan di halaman Supplier)."""
    nama = {s["id"]: s.get("nama") or "-" async for s in db.supplier_profiles.find(_SUP_AKTIF, {"_id": 0, "id": 1, "nama": 1})}
    items = [t async for t in db.supplier_tagihan.find({"status": "menunggu"}, {"_id": 0}).sort("created_at", -1)]
    return {"items": [{"id": t["id"], "supplier_id": t["supplier_id"], "supplier_nama": nama[t["supplier_id"]], "jumlah": len(t.get("items") or []),
                       "total": t.get("total") or 0, "created_at": t.get("created_at")} for t in items if t.get("supplier_id") in nama]}


@api_router.get("/admin/suppliers/{supplier_id}", dependencies=[Depends(require_admin_pin)])
async def get_supplier(supplier_id: str):
    """Detail supplier lengkap — semua job/unit + payments + grand total,
    dikelompokkan per Projek."""
    doc = await db.supplier_profiles.find_one({"id": supplier_id}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Supplier tidak ditemukan")
    doc = await _ensure_supplier_projects(doc)
    rk = _supplier_rekon_overview(doc)
    alloc_by_job = rk["alloc_by_job"]
    jobs = [_supplier_job_totals(j, extra_paid=alloc_by_job.get(j.get("id"), 0)) for j in (doc.get("jobs") or [])]
    doc["jobs"] = jobs
    doc["projects"] = doc.get("projects") or []
    doc["grand_total_harga"] = sum(j.get("total_harga") or 0 for j in jobs)
    # grand_total_terbayar sudah termasuk alokasi rekon (via extra_paid di job).
    doc["grand_total_terbayar"] = sum(j.get("total_terbayar") or 0 for j in jobs)
    doc["grand_sisa"] = sum(j.get("sisa") or 0 for j in jobs)
    # ── Breakdown "Sudah Transfer" level supplier (bedakan 3 angka) ──
    manual_transfer = sum((p.get("amount") or 0) for j in (doc.get("jobs") or []) for p in (j.get("payments") or []))
    doc["rekon_payments"] = rk["rekon_payments"]
    doc["rekon_reversed"] = rk.get("rekon_reversed") or []   # dibatalkan (bisa dipulihkan)
    doc["total_transferred"] = manual_transfer + rk["total_rekon"]      # total uang benar2 ditransfer
    doc["total_allocated"] = manual_transfer + rk["total_rekon_allocated"]  # yang sudah nempel ke tagihan
    doc["total_unallocated"] = rk["total_unallocated"]                  # masih belum dialokasikan
    doc["perlu_verifikasi"] = rk.get("perlu_verifikasi") or []          # ditahan: kemungkinan transaksi bank ganda (tidak dihitung)
    doc["total_perlu_verifikasi"] = rk.get("total_perlu_verifikasi") or 0
    doc["pengembalian_dana"] = await _rb_pengembalian_dana(supplier_id)   # uang MASUK dari supplier (Rekon-Audit); informasi, tidak mengubah sisa
    return doc


async def _rb_pengembalian_dana(supplier_id: str) -> dict:
    """Pengembalian dana dari supplier (transfer MASUK yang ditautkan di Rekon-Audit), untuk Ringkasan Supplier.
    Hanya informasi: tidak mengurangi Total Pembayaran dan tidak mengubah Sisa. Gagal membaca = daftar kosong (tidak menggagalkan detail supplier)."""
    try:
        b = await rekon_tautan.bukti_supplier(db, supplier_id)
    except Exception as e:
        logger.warning("pengembalian_dana %s: %s", supplier_id, e)
        return {"items": [], "total": 0}
    items = [{"transaksi_id": x.get("transaksi_id"), "tanggal": x.get("tanggal") or "", "nominal": int(round(float(x.get("nominal") or 0))),
              "entitas": x.get("entitas"), "keterangan": x.get("keterangan") or "", "referensi": x.get("referensi") or "",
              "koreksi": bool(x.get("koreksi"))}
             for x in (b.get("items") or []) if x.get("arah") == "masuk"]
    items.sort(key=lambda x: (x["tanggal"], x["transaksi_id"] or ""))
    return {"items": items, "total": sum(x["nominal"] for x in items)}


# ══ FINANCE SUPPLIER (Rekap per invoice, Riwayat transfer, Rekonsiliasi, Verifikasi) — hanya MENAMBAH ══
# Tidak ada perhitungan baru: angka diambil dari _supplier_job_totals / _supplier_rekon_overview lalu
# disusun ulang per Nomor Invoice Supplier & per transfer (supplier_finance.py). Data historis tidak diubah.
def _sup_view(doc: dict):
    rk = _supplier_rekon_overview(doc)
    jobs = [_supplier_job_totals(j, extra_paid=rk["alloc_by_job"].get(j.get("id"), 0)) for j in (doc.get("jobs") or [])]
    return jobs, rk


async def _invoice_dipakai_supplier_lain(supplier_id: str) -> set:
    used = set()
    async for o in db.supplier_profiles.find({"id": {"$ne": supplier_id}, "status": {"$ne": "archived"}, "jobs.no_invoice_supplier": {"$exists": True}},
                                             {"_id": 0, "jobs.no_invoice_supplier": 1}):
        for j in (o.get("jobs") or []):
            k = SF.norm_inv(j.get("no_invoice_supplier"))
            if k:
                used.add(k)
    return used


async def _finance_for(supplier_id: str, cutoff: Optional[str] = None):
    doc = await db.supplier_profiles.find_one({"id": supplier_id}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Supplier tidak ditemukan")
    jobs, rk = _sup_view(doc)
    fin = SF.build_finance(jobs, rk["rekon_payments"], verifikasi=doc.get("verifikasi_transfer") or {},
                           saldo_entries=doc.get("saldo_supplier") or [], cutoff=cutoff or None,
                           is_fee=rekon_sync.is_bank_fee, used_elsewhere=await _invoice_dipakai_supplier_lain(supplier_id))
    return doc, jobs, rk, fin


@api_router.get("/admin/finance-audit", dependencies=[Depends(require_admin_pin)])
async def finance_audit(limit: int = 500):
    """READ-ONLY. Untuk SEMUA supplier: bandingkan laporan Finance baru dengan angka existing (get_supplier) dan periksa
    invarian (tidak ada pembayaran hilang/ganda, alokasi <= transfer, biaya admin terpisah). Kosong = semua cocok."""
    hasil, n, bad = [], 0, 0
    async for doc in db.supplier_profiles.find(_SUP_AKTIF, {"_id": 0}).limit(max(1, min(int(limit or 500), 2000))):
        n += 1
        try:
            ex = await get_supplier(doc["id"])
            _doc, jobs, rk, fin = await _finance_for(doc["id"], None)
            viol = SF.audit(doc.get("jobs") or [], doc.get("rekon_payments") or [], jobs,
                            {"grand_total_terbayar": ex.get("grand_total_terbayar"), "grand_sisa": ex.get("grand_sisa"),
                             "total_transferred": ex.get("total_transferred")}, fin)
        except Exception as e:   # satu supplier bermasalah tidak boleh menghentikan audit
            viol = [f"gagal dihitung: {e}"]
        if viol:
            bad += 1
            hasil.append({"supplier_id": doc.get("id"), "nama": doc.get("nama"), "pelanggaran": viol})
    return {"diperiksa": n, "bermasalah": bad, "ok": bad == 0, "detail": hasil}


@api_router.get("/admin/suppliers/{supplier_id}/finance", dependencies=[Depends(require_admin_pin)])
async def supplier_finance(supplier_id: str, cutoff: Optional[str] = None):
    """READ-ONLY. Rekap per Nomor Invoice Supplier + riwayat transfer & alokasi + rekonsiliasi saldo."""
    if cutoff and not re.match(r"^\d{4}-\d{2}-\d{2}$", cutoff):
        raise HTTPException(400, "cutoff harus YYYY-MM-DD")
    doc, _jobs, _rk, fin = await _finance_for(supplier_id, cutoff)
    fin["supplier"] = {"id": doc.get("id"), "nama": doc.get("nama")}
    return fin


@api_router.post("/admin/suppliers/{supplier_id}/saldo-supplier", dependencies=[Depends(require_admin_pin)])
async def set_saldo_supplier(supplier_id: str, cutoff: str = Form(...), saldo: int = Form(...), catatan: str = Form(""),
                             bukti: Optional[UploadFile] = File(None)):
    """Catat saldo menurut LAPORAN SUPPLIER pada tanggal cut-off. Riwayat dipertahankan (entri baru, yang lama tidak dihapus)."""
    if not re.match(r"^\d{4}-\d{2}-\d{2}$", (cutoff or "").strip()):
        raise HTTPException(400, "Tanggal cut-off harus YYYY-MM-DD")
    doc = await db.supplier_profiles.find_one({"id": supplier_id}, {"_id": 0, "id": 1})
    if not doc:
        raise HTTPException(404, "Supplier tidak ditemukan")
    bukti_url = None
    if bukti is not None and bukti.filename:
        bukti_url, _w = _save_upload_soft(supplier_id, "saldo-supplier", bukti, ALLOWED_IMG | ALLOWED_DOC)
    entry = {"id": _gen_supplier_id(), "cutoff": cutoff.strip(), "saldo": int(saldo), "catatan": (catatan or "").strip()[:300],
             "bukti_url": bukti_url or "", "oleh": "admin", "pada": datetime.utcnow().isoformat()}
    await db.supplier_profiles.update_one({"id": supplier_id}, {"$push": {"saldo_supplier": entry}})
    return {"ok": True, "entry": entry}


@api_router.patch("/admin/suppliers/{supplier_id}/verifikasi-transfer", dependencies=[Depends(require_admin_pin)])
async def set_verifikasi_transfer(supplier_id: str, key: str = Form(...), status: str = Form(...), catatan: str = Form(""),
                                  bukti: Optional[UploadFile] = File(None)):
    """Ubah status verifikasi supplier untuk 1 transfer. Wajib bukti ATAU catatan; setiap perubahan masuk riwayat.
    Tidak menyentuh nominal/alokasi/pembayaran apa pun."""
    doc = await db.supplier_profiles.find_one({"id": supplier_id}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Supplier tidak ditemukan")
    jobs, rk = _sup_view(doc)
    transfers, _p = SF.build_transfers(jobs, rk["rekon_payments"], doc.get("verifikasi_transfer") or {}, rekon_sync.is_bank_fee)
    if key not in {t["key"] for t in transfers}:
        raise HTTPException(404, "Transfer tidak ditemukan")
    bukti_url = None
    if bukti is not None and bukti.filename:
        bukti_url, _w = _save_upload_soft(supplier_id, "verifikasi", bukti, ALLOWED_IMG | ALLOWED_DOC)
    cur = (doc.get("verifikasi_transfer") or {}).get(key) or {}
    new, err = SF.apply_verifikasi(cur, status.strip(), catatan, bukti_url, "admin", datetime.utcnow().isoformat())
    if err:
        raise HTTPException(400, err)
    allv = dict(doc.get("verifikasi_transfer") or {})
    allv[key] = new
    await db.supplier_profiles.update_one({"id": supplier_id}, {"$set": {"verifikasi_transfer": allv}})
    return {"ok": True, "key": key, "verifikasi": new}


@api_router.get("/admin/suppliers/{supplier_id}/cari-unit", dependencies=[Depends(require_admin_pin)])
async def supplier_cari_unit(supplier_id: str, q: str = "", dari: Optional[str] = None, sampai: Optional[str] = None,
                             nominal: Optional[int] = None, nominal_min: Optional[int] = None, nominal_max: Optional[int] = None,
                             kosong: bool = False):
    """READ-ONLY. Cari unit (no polisi/rangka, tanggal, nominal) untuk mencocokkan data lama dengan invoice asli."""
    doc = await db.supplier_profiles.find_one({"id": supplier_id}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Supplier tidak ditemukan")
    jobs, _rk = _sup_view(doc)
    items = SF.cari_unit(jobs, q=q, dari=dari, sampai=sampai, nominal=nominal, nominal_min=nominal_min, nominal_max=nominal_max, kosong=kosong)
    return {"count": len(items), "items": items}


@api_router.patch("/admin/suppliers/{supplier_id}/no-invoice", dependencies=[Depends(require_admin_pin)])
async def set_no_invoice(supplier_id: str, body: Dict[str, Any] = Body(...)):
    """Lengkapi nomor invoice supplier pada unit LAMA. HANYA field nomor yang ditulis di unit (riwayat perubahan di level supplier),
    lewat operator posisional: nominal, pembayaran, dan alokasi tidak pernah disentuh."""
    doc = await db.supplier_profiles.find_one({"id": supplier_id}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Supplier tidak ditemukan")
    plan = SF.plan_no_invoice(doc.get("jobs") or [], [str(x) for x in (body.get("job_ids") or [])], body.get("no_invoice"),
                              timpa=bool(body.get("timpa")), used_elsewhere=await _invoice_dipakai_supplier_lain(supplier_id))
    if plan["errors"]:
        raise HTTPException(400, " ".join(plan["errors"]))
    lain = [w for w in plan["warnings"] if "supplier lain" in w]
    if lain and not body.get("konfirmasi_duplikat"):
        raise HTTPException(409, {"pesan": " ".join(plan["warnings"]), "perlu_konfirmasi": True})
    now = datetime.utcnow().isoformat()
    for u in plan["updates"]:
        await db.supplier_profiles.update_one(
            {"id": supplier_id, "jobs.id": u["job_id"]},
            {"$set": {"jobs.$.no_invoice_supplier": u["ke"]}, "$inc": {"jobs_ver": 1}})
        # riwayat perubahan nomor disimpan di level supplier (aditif; tidak menyentuh isi unit)
        await db.supplier_profiles.update_one(
            {"id": supplier_id},
            {"$push": {"no_invoice_riwayat": {"job_id": u["job_id"], "dari": u["dari"], "ke": u["ke"], "oleh": "admin", "pada": now}}})
    return {"ok": True, "diubah": len(plan["updates"]), "warnings": plan["warnings"], "nomor": plan["nomor"]}


@api_router.get("/admin/suppliers/{supplier_id}/ringkasan-excel", dependencies=[Depends(require_admin_pin)])
async def supplier_ringkasan_excel(supplier_id: str, cutoff: Optional[str] = None):
    """READ-ONLY. Ekspor Excel (.xlsx): Ringkasan, Invoice, Unit, Riwayat Pembayaran, Alokasi. Angka dari laporan Finance yang sama dengan layar."""
    if cutoff and not re.match(r"^\d{4}-\d{2}-\d{2}$", cutoff):
        raise HTTPException(400, "cutoff harus YYYY-MM-DD")
    doc, jobs, _rk, fin = await _finance_for(supplier_id, cutoff)
    data = SX.build_workbook(doc.get("nama") or "", (fin.get("rekonsiliasi") or {}).get("cutoff") or cutoff or today_wib(), fin, jobs,
                             dibuat=datetime.now(timezone(timedelta(hours=7))).strftime("%d/%m/%Y %H:%M WIB"))
    fn = re.sub(r"[^A-Za-z0-9_-]+", "_", f"rekap-supplier-{doc.get('nama') or supplier_id}-{cutoff or today_wib()}").strip("_") + ".xlsx"
    return Response(content=data, media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    headers={"Content-Disposition": f'attachment; filename="{fn}"'})


@api_router.get("/admin/suppliers/{supplier_id}/ringkasan-pdf", dependencies=[Depends(require_admin_pin)])
async def supplier_ringkasan_pdf(supplier_id: str, cutoff: Optional[str] = None, dari: Optional[str] = None, no_dok: Optional[str] = None):
    """PDF Ringkasan Supplier A4 dari SERVER (Chromium): teks vector, header tabel berulang, nomor halaman.
    503 kalau generator PDF belum siap → frontend jatuh ke cetak browser yang sudah ada."""
    if _browser is None:
        raise HTTPException(503, "Generator PDF server belum siap.")
    for v in (cutoff, dari):
        if v and not re.match(r"^\d{4}-\d{2}-\d{2}$", v):
            raise HTTPException(400, "Tanggal harus YYYY-MM-DD")
    cut = cutoff or today_wib()
    doc, jobs, rk, fin = await _finance_for(supplier_id, cut)
    tg = sorted(t for t in [j.get("tanggal") for j in jobs] + [p.get("tanggal") for p in rk["rekon_payments"]] if t)
    per = SF.ringkasan_periode(jobs, rk["rekon_payments"], dari or (tg[0] if tg else cut), cut)
    html = SF.render_pdf_html(doc.get("nama") or "-", (no_dok or "").strip() or f"RPS/AAL/{cut.replace('-', '')}", fin, per,
                              logo_path=os.path.join(os.path.dirname(__file__), "assets", "logo.png"))
    page = await _browser.new_page()
    try:
        await page.set_content(html, wait_until="load")
        await page.evaluate("document.fonts ? document.fonts.ready : Promise.resolve()")
        pdf_bytes = await page.pdf(format="A4", print_background=True, display_header_footer=True,
                                   header_template="<span></span>", footer_template=SF.PDF_FOOTER,
                                   margin={"top": "10mm", "bottom": "14mm", "left": "12mm", "right": "12mm"})
    except Exception as e:
        logger.error(f"[pdf] gagal render Ringkasan Supplier {supplier_id}: {e}")
        raise HTTPException(500, "Gagal membuat PDF, coba lagi.")
    finally:
        await page.close()
    fname = "".join(c for c in (doc.get("nama") or "supplier") if c.isalnum() or c in " -_").strip() or "supplier"
    return Response(content=pdf_bytes, media_type="application/pdf",
                    headers={"Content-Disposition": f'inline; filename="Ringkasan-Supplier-{fname}-{cut}.pdf"'})


@api_router.patch("/admin/suppliers/{supplier_id}", dependencies=[Depends(require_admin_pin)])
async def patch_supplier(supplier_id: str, body: SupplierPatchBody):
    upd = {}
    if body.jenis is not None: upd["jenis"] = body.jenis.strip()
    if body.no_hp is not None: upd["no_hp"] = body.no_hp.strip()
    if body.catatan is not None: upd["catatan"] = body.catatan.strip()
    if body.ringkasan_catatan is not None: upd["ringkasan_catatan"] = body.ringkasan_catatan.strip()[:800]
    if not upd:
        raise HTTPException(400, "Tidak ada field yang diupdate")
    res = await db.supplier_profiles.update_one({"id": supplier_id}, {"$set": upd})
    if res.matched_count == 0:
        raise HTTPException(404, "Supplier tidak ditemukan")
    return {"ok": True}


@api_router.delete("/admin/suppliers/{supplier_id}", dependencies=[Depends(require_admin_pin)])
async def delete_supplier(supplier_id: str, request: Request, alasan: str = ""):
    """Hapus supplier. Bila supplier punya RIWAYAT PEMBAYARAN (pembayaran rekon bank, pembayaran manual, atau baris impor bank),
    TIDAK dihapus permanen: diarsipkan (soft delete) dengan seluruh invoice, pembayaran, alokasi, dan riwayat tetap utuh,
    lalu disembunyikan dari daftar aktif. Hanya supplier tanpa riwayat pembayaran yang dihapus permanen (snapshot lengkap
    disimpan di log audit). Keduanya tercatat di log audit."""
    doc = await db.supplier_profiles.find_one({"id": supplier_id}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Supplier tidak ditemukan")
    by = await _audit_actor(request)
    alasan = (alasan or "").strip()[:300] or "Dihapus lewat aplikasi"
    n_imp = await db[rekon_sync.IMPORTS_COLLECTION].count_documents({"supplier_id": supplier_id})
    ringkas = {"nama": doc.get("nama"), "jumlah_unit": len(doc.get("jobs") or []),
               "jumlah_rekon": len(doc.get("rekon_payments") or []), "jumlah_import_bank": n_imp}
    now = datetime.now(timezone.utc).isoformat()
    if supplier_audit.punya_riwayat_pembayaran(doc, n_imp):
        await db.supplier_profiles.update_one({"id": supplier_id}, {"$set": {
            "status": "archived", "archived_at": now, "archived_by": by, "archive_reason": alasan}})
        await supplier_audit.write(db, "supplier.archive", by, supplier_id=supplier_id, reason=alasan,
                                   before={"status": doc.get("status") or "aktif"}, after={"status": "archived"}, extra=ringkas)
        return {"ok": True, "arsip": True, "pesan": "Supplier punya riwayat pembayaran, jadi DIARSIPKAN (tidak dihapus permanen). Semua invoice, pembayaran, alokasi, dan audit tetap tersimpan.", **ringkas}
    await supplier_audit.write(db, "supplier.delete", by, supplier_id=supplier_id, reason=alasan, before=doc, extra=ringkas)
    result = await db.supplier_profiles.delete_one({"id": supplier_id})
    if result.deleted_count == 0:
        raise HTTPException(404, "Supplier tidak ditemukan")
    return {"ok": True, "arsip": False, **ringkas}


@api_router.post("/admin/suppliers/{supplier_id}/pulihkan", dependencies=[Depends(require_admin_pin)])
async def restore_supplier(supplier_id: str, request: Request, body: Optional[Dict[str, Any]] = Body(None)):
    """Pulihkan supplier yang diarsipkan (kembali ke daftar aktif). Data tidak berubah; tercatat di log audit."""
    doc = await db.supplier_profiles.find_one({"id": supplier_id}, {"_id": 0, "id": 1, "status": 1, "nama": 1})
    if not doc:
        raise HTTPException(404, "Supplier tidak ditemukan")
    if doc.get("status") != "archived":
        raise HTTPException(400, "Supplier ini tidak sedang diarsipkan")
    by = await _audit_actor(request)
    alasan = str((body or {}).get("alasan") or "").strip()[:300] or "Dipulihkan lewat aplikasi"
    now = datetime.now(timezone.utc).isoformat()
    await db.supplier_profiles.update_one({"id": supplier_id}, {"$unset": {"status": "", "archived_at": "", "archived_by": "", "archive_reason": ""},
                                                                  "$set": {"restored_at": now, "restored_by": by}})
    await supplier_audit.write(db, "supplier.restore", by, supplier_id=supplier_id, reason=alasan,
                               before={"status": "archived"}, after={"status": "aktif"}, extra={"nama": doc.get("nama")})
    return {"ok": True}


@api_router.post("/admin/suppliers/{supplier_id}/jobs", dependencies=[Depends(require_admin_pin)])
async def add_supplier_job(supplier_id: str, body: SupplierJobBody):
    """Tambah 1 unit/job baru buat supplier ini — misal 1 mobil 1 rute yang
    biayanya dibayar ke supplier ini, mulai dari 0 terbayar. Otomatis masuk ke
    Projek yang lagi aktif (open); kalau semua Projek udah closed, auto-bikin
    Projek baru."""
    doc = await db.supplier_profiles.find_one({"id": supplier_id}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Supplier tidak ditemukan")
    doc = await _ensure_supplier_projects(doc)
    if body.total_harga < 0:
        raise HTTPException(400, "total_harga tidak boleh negatif")

    projects = doc.get("projects") or []
    project_id = body.project_id if body.project_id and any(p["id"] == body.project_id for p in projects) else None
    if not project_id:
        project_id, projects = _get_or_create_active_project(doc)

    tgl = (body.tanggal or "").strip()
    if not re.match(r"^\d{4}-\d{2}-\d{2}$", tgl):
        tgl = today_wib()

    job = {
        "id": _gen_supplier_id(),
        "project_id": project_id,
        "vehicle_type": body.vehicle_type.strip(),
        "nopol": body.nopol.strip().upper(),
        "no_rangka": body.no_rangka.strip().upper(),
        "asal_kota": body.asal_kota.strip(),
        "tujuan_kota": body.tujuan_kota.strip(),
        "total_harga": body.total_harga,
        "catatan": body.catatan.strip(),
        "tanggal": tgl,
        "tag": (body.tag or "").strip()[:60],
        "no_invoice_supplier": (body.no_invoice_supplier or "").strip()[:60],
        "entity_id": _norm_doc_entity(body.entity_id),   # PT/CV (HPP per entitas); "" kalau belum diisi
        "selisih_deal": body.selisih_deal if (body.selisih_deal or 0) > 0 else None,
        "selisih_invoice": body.selisih_invoice if (body.selisih_invoice or 0) > 0 else None,
        # Referensi order/customer (dibawa dari Duplikat ke Vendor)
        "order_id": (body.order_id or "").strip() or None,
        "customer_ref": (body.customer_ref or "").strip(),
        # Pajak supplier
        "ppn_enabled": bool(body.ppn_enabled),
        "ppn_rate": body.ppn_rate if body.ppn_rate is not None else None,
        "pph23_enabled": bool(body.pph23_enabled),
        "pph23_rate": body.pph23_rate if body.pph23_rate is not None else None,
        "payments": [],
    }
    # Penambahan murni = $push atomik (tidak menulis ulang array, tidak menimpa penulis lain)
    upd = {"$push": {"jobs": job}, "$inc": {"jobs_ver": 1}}
    if projects != (doc.get("projects") or []):
        upd["$set"] = {"projects": projects}
    res = await db.supplier_profiles.update_one({"id": supplier_id}, upd)
    if res.matched_count == 0:
        raise HTTPException(404, "Supplier tidak ditemukan")
    return _supplier_job_totals(job)


@api_router.post("/admin/suppliers/{supplier_id}/pembelian", dependencies=[Depends(require_admin_pin)])
@_jobs_retry()
async def simpan_pembelian(supplier_id: str, body: Dict[str, Any] = Body(...)):
    """Simpan 1 pembelian berisi banyak unit sekaligus -> 1 nomor pembelian (FP...). Satu tulisan atomik: semua unit masuk atau
    tidak sama sekali. `key` yang sama (tombol tertekan dua kali / jaringan putus) mengembalikan pembelian yang sudah tersimpan."""
    baris, err = pembelian.bersihkan(body.get("items"))
    if err:
        raise HTTPException(400, "; ".join(err[:5]))
    key = str(body.get("key") or "").strip()[:80]
    doc = await db.supplier_profiles.find_one({"id": supplier_id}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Supplier tidak ditemukan")
    lama = next((p for p in (doc.get("projects") or []) if key and p.get("key") == key), None)
    if lama:
        js = [j for j in (doc.get("jobs") or []) if j.get("project_id") == lama["id"]]
        return {"ok": True, "sudah_ada": True, "project_id": lama["id"], "no_faktur": lama.get("no_faktur"), "job_ids": [j["id"] for j in js],
                "jumlah_unit": len(js), "total": sum(_supplier_job_totals(j)["net_transfer"] for j in js)}
    doc = await _ensure_supplier_projects(doc)
    projects = list(doc.get("projects") or [])
    no = await _gen_no_faktur(db, supplier_id, projects)
    proj, baru = pembelian.susun(baris, body, new_id=_gen_supplier_id, no_faktur=no, tgl=pembelian.tanggal(body.get("tanggal")) or today_wib(),
                                 entity_id=_norm_doc_entity(body.get("entity_id")), now_iso=datetime.utcnow().isoformat())
    await _jobs_commit(supplier_id, doc.get("jobs_ver"), {"jobs": list(doc.get("jobs") or []) + baru, "projects": projects + [proj]})
    return {"ok": True, "sudah_ada": False, "project_id": proj["id"], "no_faktur": no, "job_ids": [j["id"] for j in baru],
            "jumlah_unit": len(baru), "total": sum(_supplier_job_totals(j)["net_transfer"] for j in baru)}


@api_router.get("/admin/suppliers/{supplier_id}/pembelian/{project_id}", dependencies=[Depends(require_admin_pin)])
async def isi_pembelian(supplier_id: str, project_id: str):
    """Isi 1 nomor untuk diedit. harga = harga deal (tanpa biaya tambahan dan pajak), dibayar = yang sudah dibayar untuk unit itu."""
    doc = await db.supplier_profiles.find_one({"id": supplier_id}, {"_id": 0}) or {}
    p = next((x for x in doc.get("projects") or [] if x.get("id") == project_id), None)
    js = [j for j in _sup_view(doc)[0] if j.get("project_id") == project_id] if p else []
    if not js:
        raise HTTPException(404, "Pembelian tidak ditemukan")
    return {"no_faktur": p.get("no_faktur") or p.get("nama") or "", "tanggal": p.get("tanggal") or "", "jatuh_tempo": p.get("jatuh_tempo") or "", "no_invoice_supplier": next((j.get("no_invoice_supplier") for j in js if j.get("no_invoice_supplier")), ""),
            "units": [{**{k: j.get(k) or "" for k in ("id", "tanggal", *pembelian.ISIAN)}, "harga": int(j.get("harga_deal") or 0), "dibayar": int(j.get("total_terbayar") or 0), "tambahan": int(j.get("tambahan_total") or 0)} for j in js]}


@api_router.patch("/admin/suppliers/{supplier_id}/pembelian/{project_id}", dependencies=[Depends(require_admin_pin)])
@_jobs_retry()
async def edit_pembelian(supplier_id: str, project_id: str, request: Request, body: Dict[str, Any] = Body(...)):
    """Betulkan isi 1 nomor pembelian. Pembayaran tidak disentuh; harga tidak boleh di bawah yang sudah dibayar. Isi lama disimpan di log audit."""
    doc = await db.supplier_profiles.find_one({"id": supplier_id}, {"_id": 0}) or {}
    projects, jobs = list(doc.get("projects") or []), list(doc.get("jobs") or [])
    p = next((x for x in projects if x.get("id") == project_id), None)
    if not p:
        raise HTTPException(404, "Pembelian tidak ditemukan")
    paid = {j.get("id"): int(j.get("total_terbayar") or 0) for j in _sup_view(doc)[0]}
    baru, lama = {str(u.get("id")): u for u in body.get("units") or [] if isinstance(u, dict)}, []
    for j in jobs:
        if j.get("project_id") != project_id:
            continue
        sblm, u = dict(j), baru.get(j.get("id"))
        if "no_invoice_supplier" in body:
            j["no_invoice_supplier"] = re.sub(r"\s+", " ", str(body["no_invoice_supplier"] or "")).strip()[:60]
        if p.get("jenis") == pembelian.JENIS and pembelian.tanggal(body.get("tanggal")):
            j["tanggal"] = body["tanggal"]
        if u is not None:
            b, err = pembelian.bersihkan([{**u, "total_harga": u.get("harga")}])
            if err:
                raise HTTPException(400, err[0].replace("Baris 1: ", "").capitalize())
            j.update(b[0])
            if _supplier_job_totals(j)["net_transfer"] < paid.get(j.get("id"), 0):
                raise HTTPException(400, f"Harga {j.get('nopol') or j.get('no_rangka') or j.get('vehicle_type')} lebih kecil dari yang sudah dibayar. Hapus pembayarannya dulu")
        if j != sblm:
            lama.append({"sebelum": sblm, "sesudah": dict(j)})
    for k in ("tanggal", "jatuh_tempo"):
        if k in body and (pembelian.tanggal(body[k]) or k == "jatuh_tempo"):
            p[k] = pembelian.tanggal(body[k]) or None
    await _jobs_commit(supplier_id, doc.get("jobs_ver"), {"jobs": jobs, "projects": projects})
    if lama:
        await supplier_audit.write(db, "job.edit", await _audit_actor(request), supplier_id=supplier_id, reason=f"Edit {p.get('no_faktur') or p.get('nama')}", before=[x["sebelum"] for x in lama], after=[x["sesudah"] for x in lama])
    return {"ok": True, "diubah": len(lama)}


@api_router.delete("/admin/suppliers/{supplier_id}/pembelian/{project_id}", dependencies=[Depends(require_admin_pin)])
@_jobs_retry()
async def hapus_pembelian(supplier_id: str, project_id: str, request: Request):
    """Hapus 1 nomor beserta unitnya. Ditolak kalau sudah ada pembayaran, supaya uang keluar tidak kehilangan tagihannya."""
    doc = await db.supplier_profiles.find_one({"id": supplier_id}, {"_id": 0}) or {}
    p = next((x for x in doc.get("projects") or [] if x.get("id") == project_id), None)
    if not p:
        raise HTTPException(404, "Pembelian sudah dihapus")
    js = [j for j in _sup_view(doc)[0] if j.get("project_id") == project_id]
    if any(j.get("payments") or (j.get("total_terbayar") or 0) > 0 for j in js):
        raise HTTPException(400, "Sudah ada pembayarannya. Buka Bayar, hapus pembayarannya dulu, baru hapus tagihan ini")
    await supplier_audit.write(db, "pembelian.delete", await _audit_actor(request), supplier_id=supplier_id, reason=f"Hapus {p.get('no_faktur') or p.get('nama')}", before={"projek": p, "jobs": js})
    await _jobs_commit(supplier_id, doc.get("jobs_ver"), {"jobs": [j for j in doc.get("jobs") or [] if j.get("project_id") != project_id], "projects": [x for x in doc.get("projects") or [] if x.get("id") != project_id]})
    return {"ok": True, "unit": len(js)}


# ── Link tagihan supplier: supplier mengisi sendiri, admin menekan Terima -> jadi 1 nomor pembelian ──
async def _supplier_dari_token(token: str) -> dict:
    link = await db.supplier_link.find_one({"token": str(token)[:64]}, {"_id": 0})
    doc = await db.supplier_profiles.find_one({**_SUP_AKTIF, "id": link["supplier_id"]}, {"_id": 0}) if link else None
    if not doc:
        raise HTTPException(404, "Link tidak berlaku. Minta link baru ke PT Alyssa Auto Logistik.")
    return doc


@api_router.get("/admin/suppliers/{supplier_id}/tagihan", dependencies=[Depends(require_admin_pin)])
async def tagihan_supplier_admin(supplier_id: str):
    doc = await db.supplier_profiles.find_one({"id": supplier_id}, {"_id": 0, "jobs": 1})
    if doc is None:
        raise HTTPException(404, "Supplier tidak ditemukan")
    link = await db.supplier_link.find_one({"supplier_id": supplier_id}, {"_id": 0})
    items = [t async for t in db.supplier_tagihan.find({"supplier_id": supplier_id, "status": "menunggu"}, {"_id": 0}).sort("created_at", -1)]
    return {"token": (link or {}).get("token"),
            "items": [{**tagihan_supplier.ringkas(t, True), "pernah": tagihan_supplier.pernah(t.get("items"), doc.get("jobs"))} for t in items]}


@api_router.post("/admin/suppliers/{supplier_id}/link-tagihan", dependencies=[Depends(require_admin_pin)])
async def buat_link_tagihan(supplier_id: str, body: Dict[str, Any] = Body(default={})):
    """Buat link pribadi supplier (sekali). ganti=true membuat link baru dan mematikan yang lama."""
    if not await db.supplier_profiles.find_one({**_SUP_AKTIF, "id": supplier_id}, {"_id": 0, "id": 1}):
        raise HTTPException(404, "Supplier tidak ditemukan")
    if body.get("ganti") is True:      # semua link lama mati (bisa lebih dari satu setelah supplier digabung)
        await db.supplier_link.delete_many({"supplier_id": supplier_id})
    baru = {"token": _secrets.token_urlsafe(16), "dibuat": datetime.now(timezone.utc).isoformat()}
    await db.supplier_link.update_one({"supplier_id": supplier_id}, {"$setOnInsert": baru}, upsert=True)
    return {"token": (await db.supplier_link.find_one({"supplier_id": supplier_id}, {"_id": 0}))["token"]}


@api_router.post("/admin/suppliers/{supplier_id}/tagihan/{tagihan_id}/terima", dependencies=[Depends(require_admin_pin)])
async def terima_tagihan(supplier_id: str, tagihan_id: str):
    """Terima -> 1 pembelian FP. Kunci pembelian = id tagihan, jadi menekan dua kali tidak membuat utang dobel."""
    flt = {"id": tagihan_id, "supplier_id": supplier_id}
    # status 'diterima' tanpa no_faktur = proses sebelumnya terputus; boleh dilanjutkan
    res = await db.supplier_tagihan.update_one({**flt, "$or": [{"status": "menunggu"}, {"status": "diterima", "no_faktur": None}]}, {"$set": {"status": "diterima"}})
    t = await db.supplier_tagihan.find_one(flt, {"_id": 0})
    if not t:
        raise HTTPException(404, "Tagihan tidak ditemukan")
    if res.matched_count == 0:
        if t.get("status") == "diterima":
            return {"ok": True, "sudah_ada": True, "no_faktur": t.get("no_faktur")}
        raise HTTPException(409, "Tagihan ini sudah ditolak")
    try:
        h = await simpan_pembelian(supplier_id, {"items": t["items"], "key": f"tagihan:{tagihan_id}", "catatan": t.get("catatan") or "",
                                                 "tanggal": t.get("tanggal")})
    except Exception:
        await db.supplier_tagihan.update_one({**flt, "no_faktur": None}, {"$set": {"status": "menunggu"}})
        raise
    await db.supplier_tagihan.update_one(flt, {"$set": {"no_faktur": h["no_faktur"], "diproses": datetime.now(timezone.utc).isoformat()}})
    return h


@api_router.post("/admin/suppliers/{supplier_id}/tagihan/{tagihan_id}/tolak", dependencies=[Depends(require_admin_pin)])
async def tolak_tagihan(supplier_id: str, tagihan_id: str, body: Dict[str, Any] = Body(default={})):
    res = await db.supplier_tagihan.update_one({"id": tagihan_id, "supplier_id": supplier_id, "status": "menunggu"}, {"$set": {
        "status": "ditolak", "alasan": str(body.get("alasan") or "").strip()[:200], "diproses": datetime.now(timezone.utc).isoformat()}})
    if res.matched_count == 0:
        raise HTTPException(409, "Tagihan ini sudah diproses")
    return {"ok": True}


@api_router.get("/tagihan-supplier/{token}")
async def tagihan_supplier_publik(token: str):
    """Tanpa login, dibuka supplier lewat link pribadinya: hanya nama, input cepat, dan kiriman miliknya sendiri."""
    doc = await _supplier_dari_token(token)
    kirim = [t async for t in db.supplier_tagihan.find({"supplier_id": doc["id"]}, {"_id": 0}).sort("created_at", -1).limit(50)]
    return {"nama": doc.get("nama") or "", "cepat": tagihan_supplier.input_cepat(kirim, doc.get("jobs")),
            "riwayat": [tagihan_supplier.ringkas(t) for t in kirim[:10]]}


@api_router.post("/tagihan-supplier/{token}")
async def kirim_tagihan_supplier(token: str, body: Dict[str, Any] = Body(...)):
    doc = await _supplier_dari_token(token)
    key = str(body.get("key") or "").strip()[:80]
    if len(key) < 8:
        raise HTTPException(400, "Muat ulang halaman lalu coba lagi")
    lama = await db.supplier_tagihan.find_one({"supplier_id": doc["id"], "key": key}, {"_id": 0})
    if lama:
        return {"ok": True, "sudah_ada": True, "tagihan": tagihan_supplier.ringkas(lama)}
    baris, err = tagihan_supplier.bersihkan(body.get("items"))
    if err:
        raise HTTPException(400, "; ".join(err[:5]))
    if await db.supplier_tagihan.count_documents({"supplier_id": doc["id"], "status": "menunggu"}) >= tagihan_supplier.MAX_MENUNGGU:
        raise HTTPException(429, "Masih banyak tagihan yang menunggu diperiksa. Hubungi PT Alyssa Auto Logistik.")
    t = {"id": uuid.uuid4().hex[:12], "supplier_id": doc["id"], "key": key, "items": baris, "total": sum(b["total_harga"] for b in baris),
         "catatan": str(body.get("catatan") or "").strip()[:300], "tanggal": today_wib(), "created_at": datetime.now(timezone.utc).isoformat(),
         "status": "menunggu", "no_faktur": None, "alasan": ""}
    # upsert per kunci: tombol tertekan dua kali tetap satu tagihan
    await db.supplier_tagihan.update_one({"supplier_id": doc["id"], "key": key}, {"$setOnInsert": t}, upsert=True)
    return {"ok": True, "sudah_ada": False, "tagihan": tagihan_supplier.ringkas(await db.supplier_tagihan.find_one({"supplier_id": doc["id"], "key": key}, {"_id": 0}))}


@api_router.get("/admin/pembelian", dependencies=[Depends(require_admin_pin)])
async def laporan_pembelian():
    """Laporan Pembelian: semua nomor pembelian dari semua supplier aktif, terbaru dulu. Hanya baca."""
    items = []
    async for doc in db.supplier_profiles.find(_SUP_AKTIF, {"_id": 0}):
        items += pembelian.daftar(doc, _sup_view(doc)[0])
    items.sort(key=lambda x: (x["tanggal"], x["no_faktur"]), reverse=True)
    return {"items": items}


@api_router.patch("/admin/suppliers/{supplier_id}/jobs/{job_id}/entity", dependencies=[Depends(require_admin_pin)])
@_jobs_retry()
async def set_supplier_job_entity(supplier_id: str, job_id: str, body: Dict[str, Any] = Body(...)):
    """Set/ubah entitas PT/CV sebuah HPP/job (additive). Kosong = hapus penetapan.
    Tidak mengubah nominal/pembayaran — cuma label pembukuan."""
    ent = _norm_doc_entity((body or {}).get("entity_id"))
    raw = str((body or {}).get("entity_id") or "").strip()
    if raw and not ent:
        raise HTTPException(400, f"entity_id harus salah satu dari {list(DOC_ENTITIES_VALID)}")
    doc = await db.supplier_profiles.find_one({"id": supplier_id}, {"_id": 0, "jobs": 1, "jobs_ver": 1})
    if not doc:
        raise HTTPException(404, "Supplier tidak ditemukan")
    jobs = doc.get("jobs") or []
    found = False
    for j in jobs:
        if j.get("id") == job_id:
            j["entity_id"] = ent
            found = True
            break
    if not found:
        raise HTTPException(404, "Unit/job tidak ditemukan")
    await _jobs_commit(supplier_id, doc.get("jobs_ver"), {"jobs": jobs})
    return {"ok": True, "job_id": job_id, "entity_id": ent}


@api_router.delete("/admin/suppliers/{supplier_id}/jobs/{job_id}", dependencies=[Depends(require_admin_pin)])
async def delete_supplier_job(supplier_id: str, job_id: str, request: Request, alasan: str = ""):
    """Hapus 1 unit/job. Snapshot lengkap unit (termasuk pembayaran manual di dalamnya) disimpan di log audit SEBELUM dihapus.
    Alokasi pembayaran bank yang menunjuk unit ini TIDAK dihapus: tampil sebagai alokasi yatim ("Perlu Hubungkan Ulang")."""
    doc = await db.supplier_profiles.find_one({"id": supplier_id}, {"_id": 0, "jobs": 1, "rekon_payments": 1})
    job = next((j for j in ((doc or {}).get("jobs") or []) if j.get("id") == job_id), None)
    if job is None:
        raise HTTPException(404, "Unit/job tidak ditemukan")
    by = await _audit_actor(request)
    teralokasi = [{"payment_id": p.get("id"), "bank_transaction_id": p.get("bank_transaction_id"), "amount": a.get("amount")}
                  for p in (doc.get("rekon_payments") or []) if p.get("status") != "reversed"
                  for a in (p.get("allocations") or []) if a.get("job_id") == job_id]
    await supplier_audit.write(db, "job.delete", by, supplier_id=supplier_id, job_id=job_id,
                               reason=(alasan or "").strip()[:300] or "Dihapus lewat aplikasi", before=job,
                               extra={"alokasi_rekon_tertinggal": teralokasi, "pembayaran_manual": len(job.get("payments") or [])})
    result = await db.supplier_profiles.update_one(
        {"id": supplier_id}, {"$pull": {"jobs": {"id": job_id}}, "$inc": {"jobs_ver": 1}}
    )
    if result.modified_count == 0:
        raise HTTPException(404, "Unit/job tidak ditemukan")
    return {"ok": True, "alokasi_rekon_tertinggal": teralokasi}


@api_router.patch("/admin/suppliers/{supplier_id}/jobs/{job_id}/tag", dependencies=[Depends(require_admin_pin)])
@_jobs_retry()
async def set_supplier_job_tag(supplier_id: str, job_id: str, body: dict = Body(...)):
    """Set/ubah Tag/Judul Kelompok laporan untuk 1 unit. Murni pembatas visual di
    PDF — TIDAK mengubah harga, total, payment, atau sisa. Kosongkan = tanpa tag."""
    tag = str(body.get("tag") or "").strip()[:60]
    doc = await db.supplier_profiles.find_one({"id": supplier_id}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Supplier tidak ditemukan")
    jobs = doc.get("jobs") or []
    idx = next((i for i, j in enumerate(jobs) if j.get("id") == job_id), None)
    if idx is None:
        raise HTTPException(404, "Unit/job tidak ditemukan")
    jobs[idx]["tag"] = tag
    await _jobs_commit(supplier_id, doc.get("jobs_ver"), {"jobs": jobs})
    return _supplier_job_totals(jobs[idx])


class SupplierJobPajakBody(BaseModel):
    ppn_enabled: Optional[bool] = None
    ppn_rate: Optional[float] = None
    pph23_enabled: Optional[bool] = None
    pph23_rate: Optional[float] = None


@api_router.patch("/admin/suppliers/{supplier_id}/jobs/{job_id}/pajak", dependencies=[Depends(require_admin_pin)])
@_jobs_retry()
async def set_supplier_job_pajak(supplier_id: str, job_id: str, body: SupplierJobPajakBody):
    """Set konfigurasi pajak 1 tagihan (PPN ditagih supplier / potong PPh23).
    Pajak TERPISAH dari harga jasa — tidak mengubah DPP/total_harga/payments.
    Hanya field yang dikirim yang diubah (partial). Rate None = pakai default."""
    doc = await db.supplier_profiles.find_one({"id": supplier_id}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Supplier tidak ditemukan")
    jobs = doc.get("jobs") or []
    idx = next((i for i, j in enumerate(jobs) if j.get("id") == job_id), None)
    if idx is None:
        raise HTTPException(404, "Unit/job tidak ditemukan")
    for rk in ("ppn_rate", "pph23_rate"):
        v = getattr(body, rk)
        if v is not None and (v < 0 or v > 100):
            raise HTTPException(400, f"{rk} harus 0–100")
    if body.ppn_enabled is not None:
        jobs[idx]["ppn_enabled"] = bool(body.ppn_enabled)
    if body.ppn_rate is not None:
        jobs[idx]["ppn_rate"] = body.ppn_rate
    if body.pph23_enabled is not None:
        jobs[idx]["pph23_enabled"] = bool(body.pph23_enabled)
    if body.pph23_rate is not None:
        jobs[idx]["pph23_rate"] = body.pph23_rate
    await _jobs_commit(supplier_id, doc.get("jobs_ver"), {"jobs": jobs})
    return _supplier_job_totals(jobs[idx])


@api_router.post("/admin/suppliers/{supplier_id}/pay-batch", dependencies=[Depends(require_admin_pin)])
@_jobs_retry(0)
async def supplier_admin_pay_batch(
    supplier_id: str,
    job_ids: str = Form(...),            # id job dipisah koma; urutan = urutan alokasi
    amount: int = Form(...),
    tanggal: Optional[str] = Form(None),
    bank: str = Form(""),
    no_referensi: str = Form(""),
    metode: str = Form("Transfer"),
    catatan: str = Form(""),
    bukti: Optional[UploadFile] = File(None),
):
    """Bayar Supplier (admin): 1 TRANSFER BANK = 1 transaksi (batch_id sama),
    dialokasikan ke beberapa tagihan/unit secara waterfall terhadap SISA TRANSFER
    (net). Riwayat menampilkan 1 baris per batch_id; alokasi per unit muncul saat
    detail. Nominal lebih dari total sisa dikembalikan di sisa_nominal (tidak overpay)."""
    if amount <= 0:
        raise HTTPException(400, "Nominal harus lebih dari 0")
    ids = [x.strip() for x in (job_ids or "").split(",") if x.strip()]
    if not ids:
        raise HTTPException(400, "Pilih minimal 1 tagihan")
    sup = await db.supplier_profiles.find_one({"id": supplier_id}, {"_id": 0})
    if not sup:
        raise HTTPException(404, "Supplier tidak ditemukan")
    jobs = sup.get("jobs") or []
    tgl = (tanggal or "").strip()
    if not re.match(r"^\d{4}-\d{2}-\d{2}$", tgl):
        tgl = today_wib()
    bukti_url = None
    bukti_warning = None
    if bukti is not None and bukti.filename:
        bukti_url, bukti_warning = _save_upload_soft(supplier_id, "payment/batch", bukti, ALLOWED_IMG | ALLOWED_DOC)
    batch_id = _gen_supplier_id()
    remaining = int(amount)
    applied = []
    # Alokasi pembayaran Rekon di unit yang sama ikut dihitung sebagai "sudah dibayar", kalau tidak sisa unit
    # kelihatan lebih besar dari aslinya: nominal menumpuk di unit pertama (kelebihan bayar) dan tidak mengalir ke unit berikutnya.
    rekon_alloc = _supplier_rekon_overview(sup)["alloc_by_job"]
    for jid in ids:
        if remaining <= 0:
            break
        idx = next((i for i, j in enumerate(jobs) if j.get("id") == jid), None)
        if idx is None:
            continue
        sisa = _supplier_job_totals(jobs[idx], extra_paid=rekon_alloc.get(jid, 0)).get("sisa_transfer") or 0
        if sisa <= 0:
            continue
        pay_amt = min(remaining, sisa)
        payment = {
            "id": _gen_supplier_id(), "amount": int(pay_amt),
            "catatan": (catatan or "").strip()[:300], "bukti_url": bukti_url,
            "tanggal": tgl, "tipe": "transfer",
            "metode": (metode or "Transfer").strip()[:40],
            "bank": (bank or "").strip()[:60], "no_referensi": (no_referensi or "").strip()[:60],
            "source": "supplier-admin-batch", "batch_id": batch_id,
        }
        jobs[idx].setdefault("payments", []).append(payment)
        remaining -= pay_amt
        njt = _supplier_job_totals(jobs[idx], extra_paid=rekon_alloc.get(jid, 0))
        applied.append({
            "job_id": jid, "nopol": jobs[idx].get("nopol") or "",
            "vehicle_type": jobs[idx].get("vehicle_type") or "",
            "dibayar": int(pay_amt), "sisa_transfer": njt.get("sisa_transfer") or 0,
            "status": njt.get("status"),
        })
    if not applied:
        raise HTTPException(400, "Tidak ada tagihan yang bisa dibayar (mungkin sisa transfer sudah 0)")
    await _jobs_commit(supplier_id, sup.get("jobs_ver"), {"jobs": jobs})
    return {
        "ok": True, "supplier_id": supplier_id, "supplier_nama": sup.get("nama"),
        "batch_id": batch_id, "total_dibayar": int(amount) - remaining,
        "sisa_nominal": remaining, "bank": (bank or "").strip(), "no_referensi": (no_referensi or "").strip(),
        "tanggal": tgl, "applied": applied, "bukti_warning": bukti_warning,
    }


@api_router.patch("/admin/suppliers/{supplier_id}/jobs/{job_id}/selisih", dependencies=[Depends(require_admin_pin)])
@_jobs_retry()
async def set_supplier_job_selisih(supplier_id: str, job_id: str, body: dict = Body(...)):
    """Set Harga Deal & Harga Invoice per unit (buat laporan Selisih format Supplier).
    Selisih = Invoice - Deal (rumus existing). TIDAK mengubah ongkos/total_harga/
    payment/sisa ongkos. Kosong/0 = dihapus (unit tidak masuk hitungan selisih)."""
    def _num(v):
        try:
            n = int(v)
        except (TypeError, ValueError):
            n = 0
        return n if n > 0 else None
    doc = await db.supplier_profiles.find_one({"id": supplier_id}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Supplier tidak ditemukan")
    jobs = doc.get("jobs") or []
    idx = next((i for i, j in enumerate(jobs) if j.get("id") == job_id), None)
    if idx is None:
        raise HTTPException(404, "Unit/job tidak ditemukan")
    jobs[idx]["selisih_deal"] = _num(body.get("selisih_deal"))
    jobs[idx]["selisih_invoice"] = _num(body.get("selisih_invoice"))
    await _jobs_commit(supplier_id, doc.get("jobs_ver"), {"jobs": jobs})
    return _supplier_job_totals(jobs[idx])


@api_router.post("/admin/suppliers/{supplier_id}/projects", dependencies=[Depends(require_admin_pin)])
async def add_supplier_project(supplier_id: str, body: SupplierProjectBody):
    """Mulai Projek baru buat supplier ini -- unit yang ditambah sesudah ini
    otomatis masuk ke Projek baru ini (jadi yang paling baru = aktif)."""
    doc = await db.supplier_profiles.find_one({"id": supplier_id}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Supplier tidak ditemukan")
    doc = await _ensure_supplier_projects(doc)
    projects = doc.get("projects") or []
    nama = body.nama.strip() or f"Projek {len(projects) + 1}"
    new_proj = {
        "id": _gen_supplier_id(), "nama": nama, "status": "open",
        "no_faktur": await _gen_no_faktur(db, supplier_id, projects),   # No. Faktur Pembelian otomatis
        "created_at": datetime.utcnow().isoformat(), "closed_at": None,
    }
    projects = projects + [new_proj]
    await db.supplier_profiles.update_one({"id": supplier_id}, {"$set": {"projects": projects}})
    return new_proj


async def _riwayat_clear_op(supplier_id: str, body: dict, restore: bool):
    keys = [str(k) for k in ((body or {}).get("keys") or []) if k]
    if not keys:
        raise HTTPException(400, "Pilih minimal 1 transaksi")
    doc = await db.supplier_profiles.find_one({"id": supplier_id}, {"_id": 0, "id": 1, "jobs": 1, "rekon_payments": 1, "riwayat_clear": 1})
    if not doc:
        raise HTTPException(404, "Supplier tidak ditemukan")
    kinds = riwayat_clear.valid_keys(doc)
    bad = [k for k in keys if k not in kinds]
    if bad:
        raise HTTPException(400, f"Transaksi tidak ditemukan: {', '.join(bad[:5])}")
    by = str((body or {}).get("by") or "Admin").strip()[:60] or "Admin"
    now = datetime.utcnow().isoformat()
    cur = doc.get("riwayat_clear") or []
    new = riwayat_clear.apply_unclear(cur, keys, now, by) if restore else riwayat_clear.apply_clear(cur, keys, kinds, now, by)
    # HANYA field aditif riwayat_clear — jobs/rekon_payments/alokasi/status tidak disentuh.
    await db.supplier_profiles.update_one({"id": supplier_id}, {"$set": {"riwayat_clear": new}})
    return {"ok": True, "cleared": sorted(riwayat_clear.cleared_keys(new)), "riwayat_clear": new}


@api_router.post("/admin/suppliers/{supplier_id}/riwayat/clear", dependencies=[Depends(require_admin_pin)])
async def riwayat_clear_items(supplier_id: str, body: Dict[str, Any] = Body(...)):
    """CLEAR (arsipkan) transaksi dari tampilan utama Riwayat Pembayaran Supplier. TIDAK delete data."""
    return await _riwayat_clear_op(supplier_id, body, restore=False)


@api_router.post("/admin/suppliers/{supplier_id}/riwayat/unclear", dependencies=[Depends(require_admin_pin)])
async def riwayat_unclear_items(supplier_id: str, body: Dict[str, Any] = Body(...)):
    """Kembalikan transaksi dari Clear/Arsip ke tampilan utama."""
    return await _riwayat_clear_op(supplier_id, body, restore=True)


async def _selesai_sembunyi_op(supplier_id: str, body: Dict[str, Any], kembalikan: bool):
    """Sembunyikan/kembalikan unit di tab 'Selesai' (halaman Supplier). HANYA menulis field aditif
    `selesai_sembunyi` -- jobs/payments/alokasi/total/sisa tidak disentuh dan tidak ada yang dihapus."""
    ids = [str(i) for i in dict.fromkeys(((body or {}).get("job_ids") or [])) if i]
    if not ids:
        raise HTTPException(400, "Pilih minimal 1 unit")
    doc = await db.supplier_profiles.find_one({"id": supplier_id}, {"_id": 0, "id": 1, "jobs": 1, "selesai_sembunyi": 1})
    if not doc:
        raise HTTPException(404, "Supplier tidak ditemukan")
    valid = {j.get("id") for j in (doc.get("jobs") or [])}
    unknown = [i for i in ids if i not in valid]
    if unknown:
        raise HTTPException(400, f"Unit tidak ditemukan: {', '.join(unknown[:3])}")
    cur = [e for e in (doc.get("selesai_sembunyi") or []) if isinstance(e, dict)]
    if kembalikan:
        new = [e for e in cur if e.get("job_id") not in set(ids)]
    else:
        have = {e.get("job_id") for e in cur}
        now = datetime.utcnow().isoformat()
        by = str((body or {}).get("by") or "Admin")[:40]
        new = cur + [{"job_id": i, "at": now, "by": by} for i in ids if i not in have]
    await db.supplier_profiles.update_one({"id": supplier_id}, {"$set": {"selesai_sembunyi": new}})
    return {"ok": True, "selesai_sembunyi": new}


@api_router.post("/admin/suppliers/{supplier_id}/selesai/sembunyikan", dependencies=[Depends(require_admin_pin)])
async def selesai_sembunyikan(supplier_id: str, body: Dict[str, Any] = Body(...)):
    return await _selesai_sembunyi_op(supplier_id, body, kembalikan=False)


@api_router.post("/admin/suppliers/{supplier_id}/selesai/kembalikan", dependencies=[Depends(require_admin_pin)])
async def selesai_kembalikan(supplier_id: str, body: Dict[str, Any] = Body(...)):
    return await _selesai_sembunyi_op(supplier_id, body, kembalikan=True)


@api_router.post("/admin/suppliers/{supplier_id}/selesai/hapus-permanen", dependencies=[Depends(require_admin_pin)])
@_jobs_retry()
async def selesai_hapus_permanen(supplier_id: str, body: Dict[str, Any] = Body(...)):
    """HAPUS PERMANEN pembayaran lama yang sudah lunas (tab Selesai) beserta unit lunas yang dilunasinya.
    Dipagari riwayat_hapus.plan: hanya yang lunas, bertanggal <= `sampai`, dan semua pembayaran yang menyentuh
    unit itu ikut dipilih. `dry_run=true` hanya menghitung dampak (tidak menulis). Eksekusi wajib `konfirmasi="HAPUS"`.
    Salinan lengkap data yang dihapus disimpan di koleksi `supplier_hapus_arsip` (tidak tampil di aplikasi)."""
    b = body or {}
    keys = [str(k) for k in (b.get("keys") or []) if k]
    sampai = str(b.get("sampai") or "").strip()[:10]
    doc = await db.supplier_profiles.find_one({"id": supplier_id}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Supplier tidak ditemukan")
    alloc_by_job = _supplier_rekon_overview(doc)["alloc_by_job"]
    settled = set()
    for j in (doc.get("jobs") or []):
        t = _supplier_job_totals(j, extra_paid=alloc_by_job.get(j.get("id"), 0))
        if (t.get("total_harga") or 0) > 0 and (t.get("sisa") or 0) <= 0:
            settled.add(j.get("id"))
    p = riwayat_hapus.plan(doc, keys, settled, sampai)
    if b.get("dry_run"):
        return {"ok": p["ok"], "dry_run": True, "blokir": p["blokir"], "dampak": p["dampak"]}
    if not p["ok"]:
        raise HTTPException(409, "Tidak dihapus: " + " | ".join(p["blokir"][:4]))
    if str(b.get("konfirmasi") or "") != "HAPUS":
        raise HTTPException(400, 'Konfirmasi wajib: kirim konfirmasi="HAPUS"')
    now = datetime.utcnow().isoformat()
    by = str(b.get("by") or "Admin")[:40]
    jobs_by_id = {j.get("id"): j for j in (doc.get("jobs") or [])}
    rk_by_id = {x.get("id"): x for x in (doc.get("rekon_payments") or [])}
    bid = hashlib.sha256(f"{supplier_id}|{doc.get('jobs_ver')}|{'|'.join(sorted(keys))}".encode()).hexdigest()[:20]
    await db.supplier_hapus_arsip.replace_one({"id": bid}, {
        "id": bid, "supplier_id": supplier_id, "supplier_nama": doc.get("nama"), "at": now, "by": by, "sampai": sampai, "keys": keys,
        "dampak": p["dampak"], "unit_dihapus": [jobs_by_id[u] for u in p["unit_ids"] if u in jobs_by_id],
        "rekon_dihapus": [rk_by_id[r] for r in p["rekon_ids"] if r in rk_by_id]}, upsert=True)
    new = riwayat_hapus.apply(doc, p, keys)
    # jobs + penanda tampilan lewat CAS; rekon_payments lewat $pull atomik (tidak menimpa tarikan rekon yang masuk bersamaan)
    await _jobs_commit(supplier_id, doc.get("jobs_ver"), {"jobs": new["jobs"], "riwayat_clear": new["riwayat_clear"], "selesai_sembunyi": new["selesai_sembunyi"]})
    if p["rekon_ids"]:
        await db.supplier_profiles.update_one({"id": supplier_id}, {"$pull": {"rekon_payments": {"id": {"$in": p["rekon_ids"]}}}})
    logger.warning("[hapus-permanen] supplier=%s by=%s unit=%d rekon=%d arsip=%s", supplier_id, by, len(p["unit_ids"]), len(p["rekon_ids"]), bid)
    return {"ok": True, "dampak": p["dampak"], "arsip_id": bid}


@api_router.post("/admin/suppliers/{supplier_id}/pisah-faktur", dependencies=[Depends(require_admin_pin)])
@_jobs_retry()
async def pisah_faktur(supplier_id: str, body: Dict[str, Any] = Body(...)):
    """Pisahkan unit terpilih jadi FAKTUR (projek) baru dengan No. Faktur OTOMATIS. Hanya
    memindahkan `project_id` unit — nominal/pembayaran/rekon tidak berubah. Kalau semua unit sudah
    lunas, faktur langsung ditutup (unit hilang dari daftar 'belum dibayar'). Idempoten."""
    job_ids = {str(j) for j in ((body or {}).get("job_ids") or []) if j}
    if not job_ids:
        raise HTTPException(400, "Centang minimal 1 unit dulu")
    doc = await db.supplier_profiles.find_one({"id": supplier_id}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Supplier tidak ditemukan")
    doc = await _ensure_supplier_projects(doc)
    jobs = list(doc.get("jobs") or [])
    valid = {j.get("id") for j in jobs}
    chosen = job_ids & valid
    if not chosen:
        raise HTTPException(404, "Unit tidak ditemukan")
    projects = list(doc.get("projects") or [])
    reuse = supplier_faktur.reusable_project(jobs, projects, chosen)
    if reuse is not None:
        if not reuse.get("no_faktur"):
            reuse["no_faktur"] = await _gen_no_faktur(db, supplier_id, projects)
            await db.supplier_profiles.update_one({"id": supplier_id}, {"$set": {"projects": projects}})
        return {"ok": True, "reused": True, "project_id": reuse["id"], "no_faktur": reuse["no_faktur"],
                "nama": reuse.get("nama"), "status": reuse.get("status"), "units": len(chosen)}
    alloc_by_job = _supplier_rekon_overview(doc)["alloc_by_job"]
    all_lunas = all(
        (_supplier_job_totals(j, extra_paid=alloc_by_job.get(j.get("id"), 0)).get("sisa") or 0) <= 0
        for j in jobs if j.get("id") in chosen)
    no_faktur = await _gen_no_faktur(db, supplier_id, projects)
    nama = str((body or {}).get("nama") or "").strip() or None
    new_jobs, new_projects, proj = supplier_faktur.move_to_new_project(
        jobs, projects, chosen, _gen_supplier_id(), no_faktur, nama, all_lunas, datetime.utcnow().isoformat())
    await _jobs_commit(supplier_id, doc.get("jobs_ver"), {"jobs": new_jobs, "projects": new_projects})
    return {"ok": True, "reused": False, "project_id": proj["id"], "no_faktur": no_faktur,
            "nama": proj["nama"], "status": proj["status"], "units": len(chosen), "closed": all_lunas}


@api_router.post("/admin/suppliers/{supplier_id}/projects/{project_id}/no-faktur", dependencies=[Depends(require_admin_pin)])
async def gen_project_no_faktur(supplier_id: str, project_id: str):
    """Beri No. Faktur ke projek yang belum punya (buat projek lama / backfill).
    Additive: tidak mengubah unit/pembayaran. Idempoten (kalau sudah ada, pakai yg ada)."""
    doc = await db.supplier_profiles.find_one({"id": supplier_id}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Supplier tidak ditemukan")
    projects = doc.get("projects") or []
    tgt = next((p for p in projects if p.get("id") == project_id), None)
    if not tgt:
        raise HTTPException(404, "Projek tidak ditemukan")
    if not tgt.get("no_faktur"):
        tgt["no_faktur"] = await _gen_no_faktur(db, supplier_id, projects)
        await db.supplier_profiles.update_one({"id": supplier_id}, {"$set": {"projects": projects}})
    return {"ok": True, "no_faktur": tgt["no_faktur"]}


@api_router.patch("/admin/suppliers/{supplier_id}/projects/{project_id}/close", dependencies=[Depends(require_admin_pin)])
async def close_supplier_project(supplier_id: str, project_id: str):
    """Tutup Projek (ditandai Lunas/selesai) -- bisa dipaksa walau masih ada
    sisa pembayaran (kesepakatan khusus admin)."""
    doc = await db.supplier_profiles.find_one({"id": supplier_id}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Supplier tidak ditemukan")
    projects = doc.get("projects") or []
    idx = next((i for i, p in enumerate(projects) if p.get("id") == project_id), None)
    if idx is None:
        raise HTTPException(404, "Projek tidak ditemukan")
    projects[idx]["status"] = "closed"
    projects[idx]["closed_at"] = datetime.utcnow().isoformat()
    await db.supplier_profiles.update_one({"id": supplier_id}, {"$set": {"projects": projects}})
    return {"ok": True}


@api_router.patch("/admin/suppliers/{supplier_id}/projects/{project_id}/reopen", dependencies=[Depends(require_admin_pin)])
async def reopen_supplier_project(supplier_id: str, project_id: str):
    """Buka lagi Projek yang kadung ke-close (misal kepencet salah)."""
    doc = await db.supplier_profiles.find_one({"id": supplier_id}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Supplier tidak ditemukan")
    projects = doc.get("projects") or []
    idx = next((i for i, p in enumerate(projects) if p.get("id") == project_id), None)
    if idx is None:
        raise HTTPException(404, "Projek tidak ditemukan")
    projects[idx]["status"] = "open"
    projects[idx]["closed_at"] = None
    await db.supplier_profiles.update_one({"id": supplier_id}, {"$set": {"projects": projects}})
    return {"ok": True}


@api_router.patch("/admin/suppliers/{supplier_id}/projects/{project_id}/rename", dependencies=[Depends(require_admin_pin)])
async def rename_supplier_project(supplier_id: str, project_id: str, body: SupplierProjectBody):
    """Ganti nama Projek (input manual). Nama kosong -> tolak biar nggak jadi blank."""
    nama = (body.nama or "").strip()
    if not nama:
        raise HTTPException(400, "Nama projek tidak boleh kosong")
    doc = await db.supplier_profiles.find_one({"id": supplier_id}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Supplier tidak ditemukan")
    projects = doc.get("projects") or []
    idx = next((i for i, p in enumerate(projects) if p.get("id") == project_id), None)
    if idx is None:
        raise HTTPException(404, "Projek tidak ditemukan")
    projects[idx]["nama"] = nama[:80]
    await db.supplier_profiles.update_one({"id": supplier_id}, {"$set": {"projects": projects}})
    return projects[idx]


@api_router.post("/admin/suppliers/{supplier_id}/jobs/{job_id}/payments", dependencies=[Depends(require_admin_pin)])
@_jobs_retry(0)
async def add_supplier_payment(
    supplier_id: str, job_id: str,
    amount: int = Form(...), catatan: str = Form(""),
    tanggal: Optional[str] = Form(None),
    tipe: str = Form("transfer"),   # "transfer" (cash) | "kompensasi" (supplier kirim unit sbg pengganti bayar)
    kompensasi_vehicle_type: str = Form(""),
    kompensasi_no_unit: str = Form(""),   # no pol / no rangka unit yg dikirim buat kompensasi
    kompensasi_asal_kota: str = Form(""),
    kompensasi_tujuan_kota: str = Form(""),
    bukti: Optional[UploadFile] = File(None),
):
    """Catat 1 pembayaran (DP/cicilan) ke job/unit ini -- bisa transfer cash
    biasa, atau 'kompensasi' (supplier kirim unit/mobil ke kita sbg pengganti
    bayar, nilainya dipakai buat ngurangin sisa persis kayak transfer cash).
    Upload bukti opsional. Sisa otomatis kehitung ulang di response (nggak
    disimpan sbg field terpisah, biar nggak pernah nyimpang dari data
    payments yang beneran ada)."""
    doc = await db.supplier_profiles.find_one({"id": supplier_id}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Supplier tidak ditemukan")
    jobs = doc.get("jobs") or []
    job_idx = next((i for i, j in enumerate(jobs) if j.get("id") == job_id), None)
    if job_idx is None:
        raise HTTPException(404, "Unit/job tidak ditemukan")
    if amount <= 0:
        raise HTTPException(400, "amount harus lebih dari 0")
    tipe = tipe.strip().lower() if tipe.strip().lower() in ("transfer", "kompensasi") else "transfer"

    bukti_url = None
    bukti_warning = None
    if bukti is not None and bukti.filename:
        bukti_url, bukti_warning = _save_upload_soft(supplier_id, f"payment/{job_id}", bukti, ALLOWED_IMG | ALLOWED_DOC)

    # Tanggal default = hari ini (WIB), tapi admin bisa pilih tanggal lain manual
    # (misal input telat / bayar beberapa hari lalu) lewat date picker di frontend.
    tgl = (tanggal or "").strip()
    if not re.match(r"^\d{4}-\d{2}-\d{2}$", tgl):
        tgl = today_wib()

    payment = {
        "id": _gen_supplier_id(),
        "amount": amount,
        "catatan": catatan.strip(),
        "bukti_url": bukti_url,
        "tanggal": tgl,
        "tipe": tipe,
    }
    if tipe == "kompensasi":
        payment["kompensasi_unit"] = {
            "vehicle_type": kompensasi_vehicle_type.strip(),
            "no_unit": kompensasi_no_unit.strip().upper(),
            "asal_kota": kompensasi_asal_kota.strip(),
            "tujuan_kota": kompensasi_tujuan_kota.strip(),
        }
    # Update seluruh array `jobs` sekaligus (bukan pakai positional operator
    # $ di nested array) -- lebih portable & nggak bergantung ke edge-case
    # implementasi $push/$pull nested tiap driver Mongo/mock.
    jobs[job_idx].setdefault("payments", []).append(payment)
    await _jobs_commit(supplier_id, doc.get("jobs_ver"), {"jobs": jobs})
    res = _supplier_job_totals(jobs[job_idx])
    res["bukti_warning"] = bukti_warning
    return res


@api_router.delete("/admin/suppliers/{supplier_id}/jobs/{job_id}/payments/{payment_id}", dependencies=[Depends(require_admin_pin)])
@_jobs_retry()
async def delete_supplier_payment(supplier_id: str, job_id: str, payment_id: str, request: Request, alasan: str = ""):
    doc = await db.supplier_profiles.find_one({"id": supplier_id}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Supplier tidak ditemukan")
    jobs = doc.get("jobs") or []
    job_idx = next((i for i, j in enumerate(jobs) if j.get("id") == job_id), None)
    if job_idx is None:
        raise HTTPException(404, "Unit/job tidak ditemukan")
    before = len(jobs[job_idx].get("payments") or [])
    removed_rows = [{"job_id": job_id, **p} for p in (jobs[job_idx].get("payments") or []) if p.get("id") == payment_id]
    jobs[job_idx]["payments"] = [p for p in (jobs[job_idx].get("payments") or []) if p.get("id") != payment_id]
    if len(jobs[job_idx]["payments"]) == before:
        raise HTTPException(404, "Pembayaran tidak ditemukan")
    await _jobs_commit(supplier_id, doc.get("jobs_ver"), {"jobs": jobs})
    await supplier_audit.write(db, "payment.delete", await _audit_actor(request), supplier_id=supplier_id, job_id=job_id, payment_id=payment_id,
                               reason=(alasan or "").strip()[:300] or "Dihapus lewat aplikasi", before=removed_rows)
    return _supplier_job_totals(jobs[job_idx])


@api_router.post("/admin/suppliers/{supplier_id}/payments/{txn_key}/bukti", dependencies=[Depends(require_admin_pin)])
@_jobs_retry(0)
async def attach_supplier_payment_bukti(
    supplier_id: str, txn_key: str,
    bukti: UploadFile = File(...),
):
    """Tempel / ganti bukti transfer ke pembayaran yang SUDAH tercatat (misal admin
    telat upload). `txn_key` = batch_id (kalau pembayaran 1 transaksi ke banyak unit)
    atau id payment tunggal. Bukti dipasang ke SEMUA baris payment yang cocok, biar
    satu transaksi tetap punya satu bukti yang sama. Data/nominal tidak diubah."""
    if not bukti or not bukti.filename:
        raise HTTPException(400, "File bukti wajib diisi")
    doc = await db.supplier_profiles.find_one({"id": supplier_id}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Supplier tidak ditemukan")
    jobs = doc.get("jobs") or []
    # cari dulu ada nggak payment yang cocok (batch_id atau id == txn_key)
    matched = any(
        (p.get("batch_id") == txn_key or p.get("id") == txn_key)
        for j in jobs for p in (j.get("payments") or [])
    )
    if not matched:
        raise HTTPException(404, "Transaksi pembayaran tidak ditemukan")
    bukti_url = _save_upload(supplier_id, f"payment/{txn_key}", bukti, ALLOWED_IMG | ALLOWED_DOC)
    n = 0
    for j in jobs:
        for p in (j.get("payments") or []):
            if p.get("batch_id") == txn_key or p.get("id") == txn_key:
                p["bukti_url"] = bukti_url
                n += 1
    await _jobs_commit(supplier_id, doc.get("jobs_ver"), {"jobs": jobs})
    return {"ok": True, "bukti_url": bukti_url, "updated": n}


@api_router.delete("/admin/suppliers/{supplier_id}/payments/{txn_key}", dependencies=[Depends(require_admin_pin)])
@_jobs_retry()
async def delete_supplier_payment_txn(supplier_id: str, txn_key: str, request: Request, alasan: str = ""):
    """Hapus 1 TRANSAKSI pembayaran (1 transfer) dari riwayat — termasuk semua
    baris alokasinya ke beberapa unit. `txn_key` = batch_id (transfer ke banyak
    unit) atau id payment tunggal. Dipakai admin buat batalin pembayaran yang
    salah input (mis. salah tanggal). Sisa tiap unit otomatis kehitung ulang.
    TIDAK menyentuh tagihan/unit/supplier — cuma record payment yang dihapus."""
    doc = await db.supplier_profiles.find_one({"id": supplier_id}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Supplier tidak ditemukan")
    jobs = doc.get("jobs") or []
    removed = 0
    removed_rows = []
    for j in jobs:
        before = j.get("payments") or []
        if not before:
            continue
        after = [p for p in before if not (p.get("batch_id") == txn_key or p.get("id") == txn_key)]
        if len(after) != len(before):
            removed += len(before) - len(after)
            removed_rows += [{"job_id": j.get("id"), **p} for p in before if (p.get("batch_id") == txn_key or p.get("id") == txn_key)]
            j["payments"] = after
    if removed == 0:
        raise HTTPException(404, "Transaksi pembayaran tidak ditemukan")
    await _jobs_commit(supplier_id, doc.get("jobs_ver"), {"jobs": jobs})
    # Riwayat pembayaran sah tidak boleh hilang tanpa jejak: snapshot pembayaran yang dihapus disimpan di log audit.
    await supplier_audit.write(db, "payment.delete", await _audit_actor(request), supplier_id=supplier_id, payment_id=txn_key,
                               reason=(alasan or "").strip()[:300] or "Dihapus lewat aplikasi", before=removed_rows,
                               extra={"jumlah_baris": removed})
    return {"ok": True, "txn_key": txn_key, "removed": removed}


@api_router.post("/admin/suppliers/{supplier_id}/payments/{txn_key}/realokasi", dependencies=[Depends(require_admin_pin)])
@_jobs_retry()
async def realokasi_supplier_payment_txn(supplier_id: str, txn_key: str, request: Request, body: dict = Body(...)):
    """ALOKASI ULANG 1 transaksi pembayaran MANUAL (1 transfer) ke unit lain tanpa menghapusnya.
    `txn_key` = batch_id atau id payment tunggal. Body: {"allocations": [{"job_id", "amount"}]}.
    Aturan (supaya tidak ada uang yang hilang / dobel): total alokasi baru HARUS sama dengan nominal
    transaksi, tiap nominal > 0, dan tidak boleh melebihi sisa unit (setelah pembayaran ini dilepas dari
    unit lamanya; alokasi Rekon ikut dihitung). Tanggal, bank, no. referensi, catatan, dan bukti tetap.
    Snapshot sebelum/sesudah ditulis ke log audit."""
    doc = await db.supplier_profiles.find_one({"id": supplier_id}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Supplier tidak ditemukan")
    jobs = doc.get("jobs") or []
    want = {}
    for r in (body.get("allocations") or []):
        jid = str((r or {}).get("job_id") or "").strip()
        try:
            amt = int((r or {}).get("amount") or 0)
        except (TypeError, ValueError):
            amt = 0
        if jid and amt > 0:
            want[jid] = want.get(jid, 0) + amt
    if not want:
        raise HTTPException(400, "Isi minimal 1 unit dengan nominal lebih dari 0")
    old = []
    for j in jobs:
        for p in (j.get("payments") or []):
            if p.get("batch_id") == txn_key or p.get("id") == txn_key:
                old.append({"job_id": j.get("id"), **p})
    if not old:
        raise HTTPException(404, "Transaksi pembayaran tidak ditemukan")
    if any((o.get("tipe") or "") == "kompensasi" for o in old):
        raise HTTPException(400, "Kompensasi tidak bisa dialokasi ulang — hapus lalu catat ulang")
    total = sum(int(o.get("amount") or 0) for o in old)
    if sum(want.values()) != total:
        raise HTTPException(400, f"Total alokasi {sum(want.values()):,} harus sama dengan nominal transaksi {total:,}".replace(",", "."))
    by_id = {j.get("id"): j for j in jobs}
    for jid in want:
        if jid not in by_id:
            raise HTTPException(404, "Unit tidak ditemukan di supplier ini")
    # Lepas dulu pembayaran ini dari unit lamanya, baru cek kapasitas sisa tiap unit tujuan.
    for j in jobs:
        j["payments"] = [p for p in (j.get("payments") or []) if not (p.get("batch_id") == txn_key or p.get("id") == txn_key)]
    rekon_alloc = _supplier_rekon_overview(doc)["alloc_by_job"]
    for jid, amt in want.items():
        sisa = _supplier_job_totals(by_id[jid], extra_paid=rekon_alloc.get(jid, 0)).get("sisa_transfer") or 0
        if amt > sisa:
            nm = by_id[jid].get("nopol") or by_id[jid].get("no_rangka") or jid
            raise HTTPException(400, f"{nm}: alokasi {amt:,} melebihi sisa unit {max(sisa, 0):,}".replace(",", "."))
    tpl = {k: old[0].get(k) for k in ("tanggal", "tipe", "metode", "bank", "no_referensi", "catatan", "bukti_url", "source")}
    new_rows = []
    for jid, amt in want.items():
        pay = {**{k: v for k, v in tpl.items() if v is not None}, "id": _gen_supplier_id(), "amount": int(amt), "batch_id": txn_key}
        by_id[jid].setdefault("payments", []).append(pay)
        new_rows.append({"job_id": jid, **pay})
    await _jobs_commit(supplier_id, doc.get("jobs_ver"), {"jobs": jobs})
    await supplier_audit.write(db, "payment.realokasi", await _audit_actor(request), supplier_id=supplier_id, payment_id=txn_key,
                               reason="Alokasi ulang pembayaran manual", before=old, after=new_rows,
                               extra={"total": total, "jumlah_unit": len(new_rows)})
    return {"ok": True, "txn_key": txn_key, "total": total,
            "alokasi": [{"job_id": r["job_id"], "amount": r["amount"]} for r in new_rows]}


@api_router.post("/admin/suppliers/{supplier_id}/jobs/{job_id}/tambahan", dependencies=[Depends(require_admin_pin)])
@_jobs_retry()
async def add_supplier_job_tambahan(supplier_id: str, job_id: str, body: dict = Body(...)):
    """Tambah 1 biaya tambahan ke unit (keterangan free-text + nominal). Boleh lebih
    dari satu per unit. Disimpan TERPISAH dari harga deal (tidak menimpa). Nambah
    tagihan: total & sisa unit otomatis ikut naik. Histori payment tidak disentuh."""
    label = str(body.get("label") or "").strip()
    try:
        amount = int(body.get("amount") or 0)
    except (TypeError, ValueError):
        amount = 0
    if not label:
        raise HTTPException(400, "Keterangan biaya tambahan wajib diisi")
    if amount <= 0:
        raise HTTPException(400, "Nominal harus lebih dari 0")
    # jenis="potongan": nominal DIKURANGKAN dari tagihan unit (mis. uang tiket yang sudah diambil driver).
    # Disimpan sebagai angka negatif di daftar yang sama, jadi total/pajak/sisa ikut rumus yang sudah ada.
    potongan = str(body.get("jenis") or "").strip().lower() == "potongan"
    doc = await db.supplier_profiles.find_one({"id": supplier_id}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Supplier tidak ditemukan")
    jobs = doc.get("jobs") or []
    idx = next((i for i, j in enumerate(jobs) if j.get("id") == job_id), None)
    if idx is None:
        raise HTTPException(404, "Unit/job tidak ditemukan")
    if potongan:
        cur = _supplier_job_totals(jobs[idx])
        if amount > (cur.get("total_harga") or 0):
            raise HTTPException(400, "Potongan melebihi total harga unit ini")
        amount = -amount
    item = {"id": _gen_supplier_id(), "label": label[:80], "amount": amount, "created_at": datetime.utcnow().isoformat()}
    if potongan:
        item["jenis"] = "potongan"
    jobs[idx].setdefault("tambahan", []).append(item)
    await _jobs_commit(supplier_id, doc.get("jobs_ver"), {"jobs": jobs})
    return _supplier_job_totals(jobs[idx])


@api_router.delete("/admin/suppliers/{supplier_id}/jobs/{job_id}/tambahan/{tambahan_id}", dependencies=[Depends(require_admin_pin)])
@_jobs_retry()
async def delete_supplier_job_tambahan(supplier_id: str, job_id: str, tambahan_id: str):
    """Hapus 1 biaya tambahan dari unit. Harga deal & histori payment tidak berubah."""
    doc = await db.supplier_profiles.find_one({"id": supplier_id}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Supplier tidak ditemukan")
    jobs = doc.get("jobs") or []
    idx = next((i for i, j in enumerate(jobs) if j.get("id") == job_id), None)
    if idx is None:
        raise HTTPException(404, "Unit/job tidak ditemukan")
    before = len(jobs[idx].get("tambahan") or [])
    jobs[idx]["tambahan"] = [t for t in (jobs[idx].get("tambahan") or []) if t.get("id") != tambahan_id]
    if len(jobs[idx]["tambahan"]) == before:
        raise HTTPException(404, "Biaya tambahan tidak ditemukan")
    await _jobs_commit(supplier_id, doc.get("jobs_ver"), {"jobs": jobs})
    return _supplier_job_totals(jobs[idx])


# ══════════════════════════════════════════════════════════════════════════
# SUPPLIER PER LEG & PEMBAYARAN SUPPLIER (leg_supplier.py)
# Per leg: supplier + harga deal + biaya tambahan + transfer/kompensasi.
# Tiap simpan disinkron ke job Departemen Supplier (supplier_profiles.jobs).
# ══════════════════════════════════════════════════════════════════════════
def _leg_supplier_helpers():
    return {"gen_id": _gen_supplier_id, "gen_komp_id": _gen_kompensasi_id, "today": today_wib,
            "ensure_projects": _ensure_supplier_projects, "active_project": _get_or_create_active_project}


async def _leg_supplier_ctx(trip_id: str, leg_id: str) -> dict:
    trip = await db.trips.find_one({"trip_id": trip_id}, {"_id": 0, "legs": 1})
    if not trip:
        raise HTTPException(404, "Trip tidak ditemukan")
    leg = next((l for l in (trip.get("legs") or []) if l.get("route_leg_id") == leg_id), None)
    if not leg:
        raise HTTPException(404, "Leg tidak ditemukan (simpan Route Leg dulu)")
    order = await db.orders.find_one({"trip_id": trip_id}, {"_id": 0}) or {}
    return {"order_id": order.get("order_id"), "customer_nama": order.get("customer_nama") or "",
            "vehicle_type": order.get("vehicle_type") or "", "nopol": order.get("nopol") or "",
            "no_rangka": order.get("no_rangka") or "", "asal": leg.get("asal") or "", "tujuan": leg.get("tujuan") or ""}


@api_router.get("/admin/trips/{trip_id}/legs/{leg_id}/supplier", dependencies=[Depends(require_admin_pin)])
async def get_leg_supplier(trip_id: str, leg_id: str):
    ctx = await _leg_supplier_ctx(trip_id, leg_id)
    return {"ctx": ctx, **leg_supplier.view(await leg_supplier.get(db, trip_id, leg_id))}


@api_router.put("/admin/trips/{trip_id}/legs/{leg_id}/supplier", dependencies=[Depends(require_admin_pin)])
async def put_leg_supplier(trip_id: str, leg_id: str, payload: dict = Body(...)):
    ctx = await _leg_supplier_ctx(trip_id, leg_id)
    try:
        if not ((payload.get("supplier") or {}).get("nama") or "").strip():
            raise ValueError("Nama supplier wajib diisi")
        return await leg_supplier.save_profile(db, trip_id, leg_id, payload, ctx, _leg_supplier_helpers())
    except ValueError as e:
        raise HTTPException(400, str(e))


@api_router.post("/admin/trips/{trip_id}/legs/{leg_id}/supplier/payments", dependencies=[Depends(require_admin_pin)])
async def add_leg_supplier_payment(
    trip_id: str, leg_id: str,
    tipe: str = Form("transfer"), amount: str = Form(...), tanggal: str = Form(""), catatan: str = Form(""),
    bukti: Optional[UploadFile] = File(None),
):
    ctx = await _leg_supplier_ctx(trip_id, leg_id)
    tipe = (tipe or "").strip().lower()
    cur = await leg_supplier.get(db, trip_id, leg_id)
    sup_key = (cur.get("dept") or {}).get("supplier_id") or "leg-supplier"
    bukti_url, warn = None, None
    if bukti is not None and bukti.filename:
        bukti_url, warn = _save_upload_soft(sup_key, f"leg-payment/{trip_id}", bukti, ALLOWED_IMG | ALLOWED_DOC)
    try:
        res = await leg_supplier.add_payment(db, trip_id, leg_id, tipe, amount, tanggal, catatan, bukti_url, ctx, _leg_supplier_helpers(),
                                           bukti_nama=(bukti.filename if bukti is not None else ""))
    except ValueError as e:
        raise HTTPException(400, str(e))
    res["bukti_warning"] = warn
    return res


@api_router.delete("/admin/trips/{trip_id}/legs/{leg_id}/supplier/payments/{payment_id}", dependencies=[Depends(require_admin_pin)])
async def delete_leg_supplier_payment(trip_id: str, leg_id: str, payment_id: str):
    ctx = await _leg_supplier_ctx(trip_id, leg_id)
    try:
        return await leg_supplier.delete_payment(db, trip_id, leg_id, payment_id, ctx, _leg_supplier_helpers())
    except KeyError as e:
        raise HTTPException(404, str(e.args[0]))


# ══════════════════════════════════════════════════════════════════════════
# AUDIT REKON → PEMBAYARAN SUPPLIER (integrasi dari Felis-Alyssa)
# Isolated di rekon_sync.py. Endpoint di sini hanya tipis (terima payload →
# panggil service). Anti-duplikat DB-enforced (unique bank_transaction_id).
# ══════════════════════════════════════════════════════════════════════════
@api_router.post("/admin/rekon/ingest", dependencies=[Depends(require_admin_pin)])
async def rekon_ingest(body: Any = Body(...)):
    """Terima transaksi bank terkonfirmasi dari Audit Rekon (1 objek atau list
    objek) → otomatis buat Pembayaran Supplier. Idempoten per bank_transaction_id.
    Dipakai oleh puller Felis nanti, atau manual untuk uji coba."""
    items = body if isinstance(body, list) else [body]
    results = []
    for it in items:
        try:
            results.append(await rekon_sync.ingest_transaction(db, it))
        except Exception as e:
            logger.warning("[rekon] ingest gagal: %s", e)
            results.append({"status": "error", "error": str(e),
                            "bank_transaction_id": (it or {}).get("bank_transaction_id")})
    summary = {}
    for r in results:
        summary[r.get("status")] = summary.get(r.get("status"), 0) + 1
    return {"ok": True, "summary": summary, "results": results}


@api_router.get("/admin/supplier-audit", dependencies=[Depends(require_admin_pin)])
async def supplier_audit_list(supplier_id: str = "", action: str = "", bank_transaction_id: str = "", limit: int = 200):
    """Riwayat audit supplier/pembayaran (append-only, baca-saja)."""
    items = await supplier_audit.list_entries(db, supplier_id=supplier_id, action=action, btid=bank_transaction_id, limit=limit)
    return {"items": items, "count": len(items)}


@api_router.get("/admin/rekon/perlu-rekonsiliasi", dependencies=[Depends(require_admin_pin)])
async def rekon_perlu_rekonsiliasi(supplier_id: str = "", nama: str = "", semua: bool = False, limit: int = 1000):
    """BACA-SAJA. Pembayaran bank yang referensinya terputus: supplier dihapus/diarsipkan, pembayaran hilang dari profil,
    atau alokasi menunjuk unit yang sudah tidak ada. Menampilkan ID transaksi, nominal, tanggal, supplier lama, dan referensi
    dokumen sebelumnya. `semua=true` ikut menampilkan kelas info (belum dialokasikan, tersembunyi, supplier diarsipkan).
    Tidak mengubah data apa pun."""
    import re as _re
    filt = {"status": "processed"}
    if supplier_id:
        filt["supplier_id"] = supplier_id.strip()
    elif nama:
        rx = _re.compile(_re.escape(nama.strip()), _re.IGNORECASE)
        filt["$or"] = [{"supplier_name": rx}, {"beneficiary_name_raw": rx}]
    imports = [d async for d in db[rekon_sync.IMPORTS_COLLECTION].find(filt, {"_id": 0}).limit(max(1, min(int(limit or 1000), 5000)))]
    sids = {d.get("supplier_id") for d in imports if d.get("supplier_id")}
    sups = {s["id"]: s async for s in db.supplier_profiles.find({"id": {"$in": list(sids)}}, {"_id": 0})} if sids else {}
    # Referensi dokumen lama untuk unit yang sudah dihapus: snapshot dari log audit (job.delete).
    audit_jobs = {}
    async for a in db[supplier_audit.COLL].find({"action": "job.delete", "supplier_id": {"$in": list(sids)}}, {"_id": 0, "job_id": 1, "before": 1}):
        if a.get("job_id") and isinstance(a.get("before"), dict):
            audit_jobs[a["job_id"]] = a["before"]
    rows = rekon_orphans.klasifikasi(imports, sups, audit_jobs)
    if not semua:
        rows = [r for r in rows if r["kelas"] in rekon_orphans.KELAS_PERLU]
    return {"ringkasan": rekon_orphans.ringkas(rows), "items": rows}


class FinanceApproverBody(BaseModel):
    aktif: bool


@api_router.patch("/admin/users/{user_id}/finance-approver")
async def admin_users_set_finance_approver(user_id: str, body: FinanceApproverBody, request: Request):
    """Pemilik menunjuk / mencabut Finance Approver (hanya pengguna berperan Keuangan). Hanya akun Pemilik (bukan PIN)."""
    auth = request.headers.get("Authorization") or ""
    owner = await app_users.verify_token(db, auth[7:].strip()) if auth.lower().startswith("bearer ") else None
    if not owner or owner.get("role") != "pemilik":
        raise HTTPException(403, "Hanya akun Pemilik (Super Admin) yang boleh menunjuk Finance Approver.")
    try:
        user = await app_users.set_finance_approver(db, user_id, body.aktif)
    except (LookupError, ValueError) as e:
        raise _uerr(e)
    await supplier_audit.write(db, "approver.designate" if body.aktif else "approver.revoke", _approver_name(owner),
                               reason=f"{user.get('email')}", after={"user_id": user_id, "finance_approver": body.aktif})
    return {"user": user}


@api_router.get("/admin/rekon/kemungkinan-duplikat", dependencies=[Depends(require_admin_pin)])
async def rekon_kemungkinan_duplikat(supplier_id: str = "", nama: str = "", limit: int = 5000):
    """BACA-SAJA. Pasangan transaksi bank yang kemungkinan satu transfer fisik tercatat dua kali, berdasar sidik: tanggal +
    nominal + rekening sumber, diperkuat referensi bank / rekening tujuan / identitas bank. `kuat` = ada bukti identitas yang
    cocok; `perlu_verifikasi` = inti sama tetapi identitas belum cukup. Tidak menghapus / menggabungkan apa pun."""
    import re as _re
    filt = {"status": "processed"}
    if supplier_id:
        filt["supplier_id"] = supplier_id.strip()
    elif nama:
        rx = _re.compile(_re.escape(nama.strip()), _re.IGNORECASE)
        filt["$or"] = [{"supplier_name": rx}, {"beneficiary_name_raw": rx}]
    imps = [d async for d in db[rekon_sync.IMPORTS_COLLECTION].find(filt, {"_id": 0, "raw_payload": 0}).limit(max(1, min(int(limit or 5000), 20000)))]
    by = {d["bank_transaction_id"]: d for d in imps}
    out = []
    for pr in rekon_dup.cari_pasangan(imps):
        side = lambda b: {k: by[b].get(k) for k in ("bank_transaction_id", "supplier_id", "supplier_name", "tanggal", "amount", "referensi_bank",
                                                      "source_account_number", "rekon_payment_id", "dup_status")}
        out.append({**pr, "sisi_a": side(pr["a"]), "sisi_b": side(pr["b"])})
    return {"count": len(out), "pasangan": out}


class DuplikatKeputusanBody(BaseModel):
    keputusan: str                      # "bukan_duplikat" | "duplikat"
    alasan: str
    password: str                       # autentikasi ulang
    duplikat_dari: Optional[str] = None  # wajib bila keputusan = duplikat: bank_transaction_id yang DIPERTAHANKAN


@api_router.post("/admin/rekon/verifikasi/{bank_transaction_id}/putuskan", dependencies=[Depends(require_admin_pin)])
async def rekon_putuskan_duplikat(bank_transaction_id: str, body: DuplikatKeputusanBody, request: Request):
    """Keputusan atas transaksi yang kemungkinan ganda. HANYA Super Admin / Finance Approver (dicek di backend) + autentikasi ulang
    + alasan wajib + audit log.
      bukan_duplikat : pembayaran yang ditahan ("Perlu Verifikasi") masuk ke daftar pembayaran supplier (belum dialokasikan).
      duplikat       : transaksi ini DIBATALKAN (status reversed, bank_transaction_id & idempotency_key tetap tersimpan) karena salinan
                       dari `duplikat_dari` yang dipertahankan. Nominal asli tidak diubah; alokasi lama tersimpan di snapshot audit."""
    u = await _require_approver(request)
    keputusan = (body.keputusan or "").strip()
    alasan = (body.alasan or "").strip()
    if keputusan not in ("bukan_duplikat", "duplikat"):
        raise HTTPException(400, "keputusan harus 'bukan_duplikat' atau 'duplikat'")
    if len(alasan) < 5:
        raise HTTPException(400, "Alasan wajib diisi (minimal 5 karakter)")
    await _reauth_approver(u, body.password)
    btid = bank_transaction_id.strip()
    imp = await db[rekon_sync.IMPORTS_COLLECTION].find_one({"bank_transaction_id": btid}, {"_id": 0})
    if not imp:
        raise HTTPException(404, "Import rekon tidak ditemukan")
    if imp.get("status") != "processed":
        raise HTTPException(409, f"Transaksi berstatus '{imp.get('status')}', bukan processed")
    by = _approver_name(u)
    if keputusan == "bukan_duplikat":
        if imp.get("dup_status") != "perlu_verifikasi":
            raise HTTPException(409, "Transaksi ini tidak sedang ditahan sebagai Perlu Verifikasi")
        sid, pid = imp.get("supplier_id"), imp.get("rekon_payment_id")
        sup = await db.supplier_profiles.find_one({"id": sid}, {"_id": 0})
        held = next((p for p in ((sup or {}).get("rekon_payments_tahan") or []) if p.get("id") == pid), None)
        if not held:
            raise HTTPException(409, "Pembayaran yang ditahan tidak ditemukan di profil supplier (perlu rekonsiliasi manual)")
        now = datetime.now(timezone.utc).isoformat()
        lolos = {**held, "status": "active", "dup_status": "terverifikasi_berbeda", "dup_verified_by": by, "dup_verified_at": now, "dup_verified_reason": alasan[:300]}
        lolos.pop("dup_info", None)
        lolos["dup_info_arsip"] = held.get("dup_info")
        await db.supplier_profiles.update_one({"id": sid}, {"$pull": {"rekon_payments_tahan": {"id": pid}}, "$push": {"rekon_payments": lolos}})
        await db[rekon_sync.IMPORTS_COLLECTION].update_one({"bank_transaction_id": btid}, {"$set": {"dup_status": "terverifikasi_berbeda", "updated_at": now}})
        await supplier_audit.write(db, "dup.bukan_duplikat", by, supplier_id=sid, payment_id=pid, btid=btid, reason=alasan,
                                   before={"dup_status": "perlu_verifikasi", "kandidat": imp.get("dup_kandidat")}, after={"dup_status": "terverifikasi_berbeda"},
                                   extra={"nominal": held.get("amount"), "disetujui_oleh": u.get("email")})
        return {"ok": True, "keputusan": keputusan, "bank_transaction_id": btid, "nominal": held.get("amount")}
    # keputusan == duplikat
    asli = (body.duplikat_dari or "").strip()
    if not asli or asli == btid:
        raise HTTPException(400, "duplikat_dari wajib diisi dengan bank_transaction_id transaksi yang DIPERTAHANKAN (bukan transaksi ini)")
    imp_asli = await db[rekon_sync.IMPORTS_COLLECTION].find_one({"bank_transaction_id": asli}, {"_id": 0})
    if not imp_asli or imp_asli.get("status") != "processed":
        raise HTTPException(409, "Transaksi yang dipertahankan harus ada dan berstatus processed (tidak boleh saling membatalkan)")
    if imp_asli.get("dup_status") == "perlu_verifikasi":
        raise HTTPException(409, "Transaksi yang dipertahankan sendiri masih Perlu Verifikasi; putuskan salah satunya sebagai asli lebih dulu")
    lvl = rekon_dup.tingkat(imp, imp_asli)
    if not lvl:
        raise HTTPException(409, "Kedua transaksi tidak memenuhi sidik duplikat (tanggal, nominal, rekening sumber sama dan identitas tidak bertentangan)")
    res = await rekon_sync.reverse_import(db, btid, f"Duplikat dari {asli}: {alasan}"[:300])
    if res.get("status") != "reversed":
        raise HTTPException(409, f"Gagal membatalkan: {res.get('status')}")
    await db[rekon_sync.IMPORTS_COLLECTION].update_one({"bank_transaction_id": btid}, {"$set": {"dup_status": "duplikat_dari", "duplikat_dari": asli}})
    await supplier_audit.write(db, "dup.duplikat", by, supplier_id=imp.get("supplier_id"), payment_id=imp.get("rekon_payment_id"), btid=btid, reason=alasan,
                               before={"status": "processed", "dup_status": imp.get("dup_status")}, after={"status": "reversed", "duplikat_dari": asli},
                               extra={"dipertahankan": asli, "tingkat": lvl[0], "bukti": lvl[1], "nominal": imp.get("amount"), "disetujui_oleh": u.get("email")})
    return {"ok": True, "keputusan": keputusan, "bank_transaction_id": btid, "dipertahankan": asli, "tingkat": lvl[0], "bukti": lvl[1], "reverse": res}


# ── HUBUNGKAN ULANG PEMBAYARAN (relink) ───────────────────────────────────────────────────────────────
# Preview (baca-saja) -> persetujuan Super Admin / Finance Approver + autentikasi ulang -> terapkan (idempoten, teraudit).
# Nominal bank tidak pernah berubah; total alokasi <= nominal; alokasi lama tersimpan (relink_history + log audit).
async def _relink_job_refs_lama(pay_view: dict, sup_asal: Optional[dict]) -> list:
    """Referensi dokumen LAMA dari alokasi pembayaran: snapshot `ref` di alokasi > unit di supplier asal > snapshot log audit."""
    refs, jobs_asal = [], {j.get("id"): j for j in ((sup_asal or {}).get("jobs") or [])}
    ids = [a.get("job_id") for a in (pay_view.get("allocations") or []) if a.get("job_id")]
    audit = {}
    if ids:
        async for a in db[supplier_audit.COLL].find({"action": "job.delete", "job_id": {"$in": ids}}, {"_id": 0, "job_id": 1, "before": 1}):
            if isinstance(a.get("before"), dict):
                audit[a["job_id"]] = a["before"]
    for a in (pay_view.get("allocations") or []):
        jid = a.get("job_id")
        ref = a.get("ref") or (rekon_relink.ref_dari_job(jobs_asal[jid]) if jid in jobs_asal else None) \
            or (rekon_relink.ref_dari_job(audit[jid]) if jid in audit else None) or {"job_id": jid, "no_invoice": "", "unit": "", "rute": "", "total": 0}
        refs.append({**ref, "job_id": jid, "alokasi_lama": a.get("amount")})
    return refs


async def _relink_preview(btid: str, target_sid: str, raw_proposals) -> dict:
    """BACA-SAJA. Hitung kondisi sebelum/sesudah, validasi, usulan, dan token. Tidak menulis apa pun."""
    btid = (btid or "").strip()
    imp = await db[rekon_sync.IMPORTS_COLLECTION].find_one({"bank_transaction_id": btid}, {"_id": 0})
    if not imp:
        raise HTTPException(404, "Import rekon tidak ditemukan")
    if imp.get("status") != "processed":
        raise HTTPException(409, f"Transaksi berstatus '{imp.get('status')}', hanya yang processed yang bisa dihubungkan")
    if imp.get("dup_status") == "perlu_verifikasi":
        raise HTTPException(409, "Transaksi ini masih Perlu Verifikasi (kemungkinan duplikat). Putuskan dulu sebelum dihubungkan.")
    tgt = await db.supplier_profiles.find_one({"id": (target_sid or "").strip()}, {"_id": 0})
    if not tgt:
        raise HTTPException(404, "Supplier tujuan tidak ditemukan")
    if tgt.get("status") in ("archived", "merged"):
        raise HTTPException(409, "Supplier tujuan diarsipkan/digabung. Pilih profil aktif (atau pulihkan arsip dulu).")
    sup_asal = await db.supplier_profiles.find_one({"rekon_payments.bank_transaction_id": btid}, {"_id": 0})
    pay = next((p for p in ((sup_asal or {}).get("rekon_payments") or []) if p.get("bank_transaction_id") == btid), None)
    if pay is None:
        sup_asal = await db.supplier_profiles.find_one({"id": imp.get("supplier_id")}, {"_id": 0}) if imp.get("supplier_id") else None
        if sup_asal and any(p.get("bank_transaction_id") == btid for p in (sup_asal.get("rekon_payments_tahan") or [])):
            raise HTTPException(409, "Pembayaran ini ditahan sebagai Perlu Verifikasi. Putuskan dulu.")
        if not (imp.get("raw_payload") or imp.get("amount")):
            raise HTTPException(409, "Pembayaran tidak ditemukan dan import tidak menyimpan data untuk memulihkannya")
        mode = "pulih_dari_import"
        pay_view = rekon_relink.bangun_pembayaran_dari_import(imp, "", "", "")
    else:
        if pay.get("status") == "reversed":
            raise HTTPException(409, "Pembayaran sudah dibatalkan (reversed)")
        pay_view = copy.deepcopy(pay)
        mode = "alokasi_ulang" if sup_asal.get("id") == tgt.get("id") else "pindah_supplier"
    nominal = int(pay_view.get("amount") or 0)
    if nominal <= 0:
        raise HTTPException(409, "Nominal pembayaran tidak valid")
    if mode != "alokasi_ulang" and any(p.get("bank_transaction_id") == btid for p in (tgt.get("rekon_payments") or [])):
        raise HTTPException(409, "Pembayaran ini sudah aktif di supplier tujuan")

    jobs_t = tgt.get("jobs") or []
    jobs_by = {j.get("id"): j for j in jobs_t}
    ov_before = _supplier_rekon_overview(tgt)
    tot_before = {j["id"]: _supplier_job_totals(j, extra_paid=ov_before["alloc_by_job"].get(j["id"], 0)) for j in jobs_t}
    own = {a.get("job_id"): int(a.get("amount") or 0) for a in (pay_view.get("allocations") or [])} if mode == "alokasi_ulang" else {}
    sisa_tanpa_sendiri = {jid: (t.get("sisa") or 0) + own.get(jid, 0) for jid, t in tot_before.items()}
    proposals, errs = rekon_relink.normalisasi_proposals(raw_proposals)
    errs += rekon_relink.validasi(nominal, proposals, sisa_tanpa_sendiri, set(jobs_by))

    new_allocs = [{"job_id": p["job_id"], "amount": p["amount"], "ref": rekon_relink.ref_dari_job(jobs_by[p["job_id"]])} for p in proposals if p["job_id"] in jobs_by]
    tgt_after = copy.deepcopy(tgt)
    pay_after = {**pay_view, "allocations": new_allocs, "status": "active"}
    rps_after = [p for p in (tgt_after.get("rekon_payments") or []) if p.get("id") != pay_view.get("id")] if mode == "alokasi_ulang" else list(tgt_after.get("rekon_payments") or [])
    tgt_after["rekon_payments"] = rps_after + [pay_after]
    ov_after = _supplier_rekon_overview(tgt_after)
    tot_after = {j["id"]: _supplier_job_totals(j, extra_paid=ov_after["alloc_by_job"].get(j["id"], 0)) for j in (tgt_after.get("jobs") or [])}
    sentuh = sorted({p["job_id"] for p in proposals} | {jid for jid in own})
    unit_rows = [{"job_id": jid, "no_invoice": (jobs_by.get(jid) or {}).get("no_invoice_supplier") or "", "unit": (jobs_by.get(jid) or {}).get("nopol") or (jobs_by.get(jid) or {}).get("no_rangka") or "",
                  "sisa_sebelum": (tot_before.get(jid) or {}).get("sisa"), "sisa_sesudah": (tot_after.get(jid) or {}).get("sisa"),
                  "alokasi_lama": own.get(jid, 0), "alokasi_baru": next((p["amount"] for p in proposals if p["job_id"] == jid), 0)} for jid in sentuh if jid in jobs_by]

    src_before = src_after = None
    if mode == "pindah_supplier":
        ovs = _supplier_rekon_overview(sup_asal)
        sa = copy.deepcopy(sup_asal); sa["rekon_payments"] = [p for p in (sa.get("rekon_payments") or []) if p.get("bank_transaction_id") != btid]
        ova = _supplier_rekon_overview(sa)
        src_before = {"supplier_id": sup_asal.get("id"), "nama": sup_asal.get("nama"), "total_rekon": ovs["total_rekon"], "total_unallocated": ovs["total_unallocated"]}
        src_after = {"supplier_id": sup_asal.get("id"), "nama": sup_asal.get("nama"), "total_rekon": ova["total_rekon"], "total_unallocated": ova["total_unallocated"]}

    refs_lama = await _relink_job_refs_lama(pay_view, sup_asal)
    ganda = rekon_relink.identitas_ganda(jobs_t)
    nama_asal = (sup_asal or {}).get("nama") or imp.get("supplier_name") or (imp.get("raw_payload") or {}).get("supplier_name") or ""
    kec_supplier = "sama" if mode == "alokasi_ulang" else rekon_relink.identitas_supplier(nama_asal, tgt.get("nama"), tgt.get("aliases") or [])
    konfirmasi = []     # kecocokan lemah/ambigu -> wajib konfirmasi eksplisit (terpisah dari verifikasi identitas supplier)
    cocok_per_proposal = []
    for p in proposals:
        j = jobs_by.get(p["job_id"])
        if not j:
            continue
        terbaik = None
        for r in refs_lama:
            sk = rekon_relink.skor(r, j)
            if sk == "kuat" or (sk == "lemah" and terbaik != "kuat"):
                terbaik = sk
        cocok_per_proposal.append({"job_id": p["job_id"], "kecocokan_dengan_referensi_lama": terbaik or ("tidak_ada_referensi_lama" if not refs_lama else "tidak_cocok")})
        if refs_lama and terbaik != "kuat":
            punya_identitas = any(r.get("no_invoice") or r.get("unit") or r.get("rute") or r.get("total") for r in refs_lama)
            konfirmasi.append(f"Kecocokan {terbaik or 'tidak cocok'} dengan referensi lama untuk unit {p['job_id']}" if punya_identitas else
                              f"Referensi lama tidak punya identitas (nomor invoice/unit) untuk dicocokkan; pilihan unit {p['job_id']} perlu dikonfirmasi admin")
        if p["job_id"] in ganda:
            konfirmasi.append(f"Unit {p['job_id']} punya kembaran dengan identitas sama di supplier tujuan (ambigu)")
    stabil = {"btid": btid, "target": tgt.get("id"), "mode": mode, "nominal": nominal, "proposals": proposals,
              "pay": {k: pay_view.get(k) for k in ("id", "amount", "tanggal", "status", "allocations")},
              "sisa": sisa_tanpa_sendiri, "alloc_target": ov_before["alloc_by_job"], "jobs_ver": tgt.get("jobs_ver")}
    return {
        "bank_transaction_id": btid, "mode": mode, "errors": errs, "boleh_diterapkan": not errs and bool(proposals),
        "pembayaran": {"id": pay_view.get("id"), "nominal": nominal, "tanggal": pay_view.get("tanggal"), "status": pay_view.get("status"),
                       "alokasi_lama": [{"job_id": a.get("job_id"), "amount": a.get("amount")} for a in (pay_view.get("allocations") or [])]},
        "supplier_asal": {"supplier_id": (sup_asal or {}).get("id") or imp.get("supplier_id"), "nama": nama_asal, "ada": bool(sup_asal), "status": (sup_asal or {}).get("status") or ("aktif" if sup_asal else "tidak_ada")},
        "supplier_tujuan": {"supplier_id": tgt.get("id"), "nama": tgt.get("nama"), "no_hp": tgt.get("no_hp") or "", "aliases": tgt.get("aliases") or []},
        "identitas_supplier": kec_supplier,
        "perlu_verifikasi_identitas": mode != "alokasi_ulang",     # pindah supplier / pulih: admin wajib memverifikasi identitas supplier
        "referensi_dokumen_lama": refs_lama,
        "usulan": rekon_relink.saran(refs_lama, jobs_t),
        "proposals": proposals, "kecocokan": cocok_per_proposal,
        "sebelum": {"supplier_tujuan": {"total_rekon": ov_before["total_rekon"], "teralokasi": ov_before["total_rekon_allocated"], "belum_dialokasikan": ov_before["total_unallocated"]}, "supplier_asal": src_before},
        "sesudah": {"supplier_tujuan": {"total_rekon": ov_after["total_rekon"], "teralokasi": ov_after["total_rekon_allocated"], "belum_dialokasikan": ov_after["total_unallocated"]}, "supplier_asal": src_after},
        "unit": unit_rows, "total_alokasi": sum(p["amount"] for p in proposals), "sisa_belum_dialokasikan": nominal - sum(p["amount"] for p in proposals),
        "perlu_konfirmasi": konfirmasi, "token": rekon_relink.token(stabil),
        "_ctx": {"imp": imp, "sup_asal": sup_asal, "tgt": tgt, "pay_view": pay_view, "new_allocs": new_allocs},
    }


def _relink_publik(pv: dict) -> dict:
    return {k: v for k, v in pv.items() if k != "_ctx"}


class RelinkPreviewBody(BaseModel):
    bank_transaction_id: str
    target_supplier_id: str
    proposals: List[Dict[str, Any]] = []


@api_router.get("/admin/rekon/relink/saran", dependencies=[Depends(require_admin_pin)])
async def rekon_relink_saran(bank_transaction_id: str, target_supplier_id: str):
    """BACA-SAJA. Usulan penautan berdasarkan identitas bisnis (nomor invoice, unit, rute, total). Hanya usulan, tidak ada yang ditulis."""
    pv = await _relink_preview(bank_transaction_id, target_supplier_id, [])
    return {"mode": pv["mode"], "referensi_dokumen_lama": pv["referensi_dokumen_lama"], "usulan": pv["usulan"],
            "pembayaran": pv["pembayaran"], "supplier_asal": pv["supplier_asal"], "supplier_tujuan": pv["supplier_tujuan"], "identitas_supplier": pv["identitas_supplier"]}


@api_router.post("/admin/rekon/relink/preview", dependencies=[Depends(require_admin_pin)])
async def rekon_relink_preview(body: RelinkPreviewBody):
    """BACA-SAJA. Preview sebelum/sesudah, validasi nominal, kecocokan identitas, dan `token` untuk persetujuan."""
    return _relink_publik(await _relink_preview(body.bank_transaction_id, body.target_supplier_id, body.proposals))


class RelinkApplyBody(BaseModel):
    bank_transaction_id: str
    target_supplier_id: str
    proposals: List[Dict[str, Any]]
    preview_token: str
    alasan: str
    password: str                         # autentikasi ulang
    identitas_diverifikasi: bool = False  # wajib true untuk pindah supplier / pulih dari import
    konfirmasi_ambigu: bool = False       # wajib true bila preview mencantumkan perlu_konfirmasi


@api_router.post("/admin/rekon/relink/apply", dependencies=[Depends(require_admin_pin)])
async def rekon_relink_apply(body: RelinkApplyBody, request: Request):
    """Terapkan hubungkan ulang. HANYA Super Admin / Finance Approver (dicek di backend) + autentikasi ulang + alasan + token preview
    yang masih berlaku. Idempoten: token yang sama tidak diterapkan dua kali. Tidak mengubah nominal bank; alokasi lama disimpan
    di `relink_history` pada pembayaran dan di log audit."""
    u = await _require_approver(request)
    alasan = (body.alasan or "").strip()
    if len(alasan) < 5:
        raise HTTPException(400, "Alasan wajib diisi (minimal 5 karakter)")
    await _reauth_approver(u, body.password)
    sudah = await db[supplier_audit.COLL].find_one({"action": "payment.relink", "extra.token": body.preview_token}, {"_id": 0, "id": 1, "at": 1})
    if sudah:
        return {"ok": True, "sudah_diterapkan": True, "audit_id": sudah.get("id"), "at": sudah.get("at")}
    pv = await _relink_preview(body.bank_transaction_id, body.target_supplier_id, body.proposals)
    if pv["errors"]:
        raise HTTPException(422, {"pesan": "Validasi gagal", "errors": pv["errors"]})
    if not pv["proposals"]:
        raise HTTPException(400, "Usulan alokasi kosong")
    if pv["token"] != body.preview_token:
        raise HTTPException(409, "Data berubah sejak preview. Buat preview ulang lalu setujui lagi; tidak ada yang tertulis.")
    if pv["mode"] != "alokasi_ulang" and not body.identitas_diverifikasi:
        raise HTTPException(400, "Identitas supplier wajib diverifikasi admin (identitas_diverifikasi=true) untuk memindahkan pembayaran antar profil")
    if pv["perlu_konfirmasi"] and not body.konfirmasi_ambigu:
        raise HTTPException(400, {"pesan": "Ada kecocokan yang lemah/ambigu; wajib konfirmasi eksplisit (konfirmasi_ambigu=true)", "perlu_konfirmasi": pv["perlu_konfirmasi"]})

    ctx = pv["_ctx"]
    imp, sup_asal, tgt, pay_view, new_allocs = ctx["imp"], ctx["sup_asal"], ctx["tgt"], ctx["pay_view"], ctx["new_allocs"]
    btid, mode = pv["bank_transaction_id"], pv["mode"]
    by, now = _approver_name(u), datetime.now(timezone.utc).isoformat()
    if sum(a["amount"] for a in new_allocs) > int(pay_view.get("amount") or 0):
        raise HTTPException(422, "Total alokasi melebihi nominal pembayaran")        # pagar terakhir
    riwayat = {"at": now, "by": by, "alasan": alasan[:300], "token": body.preview_token, "mode": mode,
               "dari": [{"job_id": a.get("job_id"), "amount": a.get("amount"), "ref": a.get("ref")} for a in (pay_view.get("allocations") or [])],
               "ke": [{"job_id": a["job_id"], "amount": a["amount"]} for a in new_allocs],
               "dari_supplier": (sup_asal or {}).get("id") or imp.get("supplier_id"), "ke_supplier": tgt.get("id")}
    if mode == "alokasi_ulang":
        rps = list(tgt.get("rekon_payments") or [])
        for p in rps:
            if p.get("id") == pay_view.get("id"):
                p["allocations"] = new_allocs
                p.setdefault("relink_history", []).append(riwayat)
        await db.supplier_profiles.update_one({"id": tgt["id"]}, {"$set": {"rekon_payments": rps}})
    else:
        pindah = {**pay_view, "allocations": new_allocs, "status": "active", "relink_history": list(pay_view.get("relink_history") or []) + [riwayat]}
        if mode == "pulih_dari_import":
            pindah = {**rekon_relink.bangun_pembayaran_dari_import(imp, now, by, alasan), "allocations": new_allocs, "relink_history": [riwayat]}
        else:
            pindah["dipindah_dari"] = {"supplier_id": sup_asal.get("id"), "nama": sup_asal.get("nama"), "at": now, "by": by, "alasan": alasan[:300]}
            await db.supplier_profiles.update_one({"id": sup_asal["id"]}, {
                "$pull": {"rekon_payments": {"bank_transaction_id": btid}},
                "$push": {"rekon_payments_dipindah": {"payment": pay_view, "ke_supplier": tgt.get("id"), "at": now, "by": by, "alasan": alasan[:300], "token": body.preview_token}}})
        await db.supplier_profiles.update_one({"id": tgt["id"]}, {"$push": {"rekon_payments": pindah}})
        await db[rekon_sync.IMPORTS_COLLECTION].update_one({"bank_transaction_id": btid}, {"$set": {
            "supplier_id": tgt["id"], "supplier_id_lama": imp.get("supplier_id"), "relinked_at": now, "updated_at": now}})
    await supplier_audit.write(db, "payment.relink", by, supplier_id=tgt["id"], payment_id=pay_view.get("id"), btid=btid, reason=alasan,
                               before={"mode": mode, "supplier": pv["supplier_asal"], "alokasi_lama": riwayat["dari"], "sebelum": pv["sebelum"]},
                               after={"supplier": pv["supplier_tujuan"], "alokasi_baru": riwayat["ke"], "sesudah": pv["sesudah"]},
                               extra={"token": body.preview_token, "nominal": pay_view.get("amount"), "identitas_supplier": pv["identitas_supplier"],
                                      "identitas_diverifikasi": body.identitas_diverifikasi, "konfirmasi_ambigu": body.konfirmasi_ambigu,
                                      "perlu_konfirmasi": pv["perlu_konfirmasi"], "disetujui_oleh": u.get("email")})
    return {"ok": True, "mode": mode, "bank_transaction_id": btid, "nominal": pay_view.get("amount"), "total_alokasi": pv["total_alokasi"],
            "sisa_belum_dialokasikan": pv["sisa_belum_dialokasikan"], "sesudah": pv["sesudah"]}


# ── Selesaikan transaksi READY yang "menempel" (supplier_id lama sudah dihapus) ─────────────────────────────────
# Transaksi di Felis berstatus READY selama belum di-ACK. Bila supplier_id-nya sudah tidak ada di master, Tarik Rekon
# menolaknya (supplier_not_found, tidak di-ACK) sehingga ia muncul terus di READY (terlihat juga oleh Claude Alyssa/Felis).
# Alur aman: pilih profil supplier yang benar -> preview baca-saja -> persetujuan Super Admin/Finance Approver (+ password,
# alasan) -> simpan sebagai pembayaran "Belum Dialokasikan" di profil itu -> ACK HANYA bila sudah tersimpan permanen.
_STUCK_FINAL = ("processed", "reversed", "posted_expense")


async def _stuck_ambil_item(btid: str):
    if not rekon_felis_client.is_configured():
        raise HTTPException(503, "Koneksi Felis belum diset (FELIS_BASE_URL + FELIS_TOKEN).")
    try:
        ready = await rekon_felis_client.fetch_ready(batas=500)
    except rekon_felis_client.FelisError as e:
        raise HTTPException(502, f"Felis: {e}")
    for it in ready.get("data") or []:
        k = str((it or {}).get("bank_transaction_id") or (it or {}).get("idempotency_key") or "").strip()
        if k == btid:
            return dict(it), ready.get("batch")
    raise HTTPException(404, "Transaksi ini sudah tidak READY di Felis (tidak ada yang menempel).")


async def _stuck_preview(btid: str, target_id: str) -> dict:
    btid = (btid or "").strip()
    item, batch = await _stuck_ambil_item(btid)
    tgt = await db.supplier_profiles.find_one({"id": target_id}, {"_id": 0})
    if not tgt:
        raise HTTPException(404, "Supplier tujuan tidak ditemukan")
    if tgt.get("status") == "archived":
        raise HTTPException(409, "Supplier tujuan berstatus arsip; pulihkan dulu atau pilih profil lain")
    sid_lama = str(item.get("supplier_id") or "").strip()
    ada_lama = await db.supplier_profiles.find_one({"id": sid_lama}, {"_id": 0, "id": 1, "nama": 1, "status": 1}) if sid_lama else None
    if ada_lama and ada_lama.get("status") != "archived":
        raise HTTPException(409, f"Supplier lama masih ada ({ada_lama.get('nama')}); pakai Tarik Rekon biasa, tidak perlu dialihkan")
    rec = await db[rekon_sync.IMPORTS_COLLECTION].find_one({"bank_transaction_id": btid}, {"_id": 0, "status": 1, "supplier_id": 1})
    if (rec or {}).get("status") in _STUCK_FINAL:
        raise HTTPException(409, f"Transaksi sudah berstatus {rec.get('status')} di alyssa-dev; pakai Hubungkan Ulang, bukan alihkan READY")
    nama_bank = item.get("supplier_name") or item.get("bank_account_name") or item.get("beneficiary_name_raw") or ""
    identitas = rekon_relink.identitas_supplier(nama_bank, tgt.get("nama"), tgt.get("aliases") or [])
    cand = []
    if item.get("tanggal"):
        cur = db[rekon_sync.IMPORTS_COLLECTION].find({"tanggal": item.get("tanggal"), "status": "processed", "bank_transaction_id": {"$ne": btid}}, {"_id": 0, "raw_payload": 0})
        cand = rekon_dup.kandidat(item, [d async for d in cur])
    stabil = {"btid": btid, "target": tgt.get("id"), "nominal": rekon_sync._to_int(item.get("nominal")), "tanggal": item.get("tanggal"), "sid_lama": sid_lama}
    return {
        "bank_transaction_id": btid, "batch": batch,
        "transaksi": {"nominal": rekon_sync._to_int(item.get("nominal")), "tanggal": item.get("tanggal"), "entitas": item.get("source_entity"),
                      "nama_bank": nama_bank, "deskripsi": item.get("deskripsi_bank"), "referensi": item.get("referensi_bank")},
        "supplier_lama": {"supplier_id": sid_lama, "ada": bool(ada_lama), "status": (ada_lama or {}).get("status") or "tidak_ada"},
        "supplier_tujuan": {"supplier_id": tgt.get("id"), "nama": tgt.get("nama"), "no_hp": tgt.get("no_hp") or "", "aliases": tgt.get("aliases") or []},
        "identitas_supplier": identitas,
        "kemungkinan_duplikat": cand,
        "hasil_bila_diterapkan": ("ditahan_perlu_verifikasi" if cand else "disimpan_belum_dialokasikan"),
        "catatan": "Nominal bank tidak berubah. Pembayaran masuk Belum Dialokasikan; alokasi ke unit dilakukan terpisah. ACK ke Felis hanya setelah tersimpan permanen.",
        "token": rekon_relink.token(stabil),
        "_item": item,
    }


class StuckPreviewBody(BaseModel):
    bank_transaction_id: str
    target_supplier_id: str


@api_router.post("/admin/rekon/menempel/preview", dependencies=[Depends(require_admin_pin)])
async def rekon_menempel_preview(body: StuckPreviewBody):
    """BACA-SAJA. Pratinjau pengalihan 1 transaksi READY yang supplier lamanya sudah tidak ada. Tidak menyimpan, tidak ACK."""
    pv = await _stuck_preview(body.bank_transaction_id, body.target_supplier_id)
    return {k: v for k, v in pv.items() if k != "_item"}


class StuckApplyBody(BaseModel):
    bank_transaction_id: str
    target_supplier_id: str
    preview_token: str
    alasan: str
    password: str
    identitas_diverifikasi: bool = False


@api_router.post("/admin/rekon/menempel/terapkan", dependencies=[Depends(require_admin_pin)])
async def rekon_menempel_terapkan(body: StuckApplyBody, request: Request):
    """Terapkan. HANYA Super Admin / Finance Approver (cek backend) + password + alasan + token preview yang masih sama +
    identitas supplier diverifikasi. Idempoten per token. ACK ke Felis hanya bila pembayaran sudah tersimpan permanen."""
    u = await _require_approver(request)
    alasan = (body.alasan or "").strip()
    if len(alasan) < 5:
        raise HTTPException(400, "Alasan wajib diisi (minimal 5 karakter)")
    if not body.identitas_diverifikasi:
        raise HTTPException(400, "Identitas supplier wajib diverifikasi admin (identitas_diverifikasi=true)")
    await _reauth_approver(u, body.password)
    sudah = await db[supplier_audit.COLL].find_one({"action": "rekon.menempel_selesai", "extra.token": body.preview_token}, {"_id": 0, "id": 1, "at": 1})
    if sudah:
        return {"ok": True, "sudah_diterapkan": True, "audit_id": sudah.get("id"), "at": sudah.get("at")}
    pv = await _stuck_preview(body.bank_transaction_id, body.target_supplier_id)
    if pv["token"] != body.preview_token:
        raise HTTPException(409, "Data berubah sejak preview. Buat preview ulang lalu setujui lagi; tidak ada yang tertulis.")
    item, batch, btid = pv["_item"], pv["batch"], pv["bank_transaction_id"]
    payload = dict(item)
    payload["supplier_id"] = body.target_supplier_id
    payload["supplier_id_asli"] = pv["supplier_lama"]["supplier_id"]
    r = await rekon_sync.ingest_transaction(db, payload)
    if r.get("status") not in rekon_sync.ACK_OK_STATUSES:
        raise HTTPException(422, {"pesan": "Gagal menyimpan; tidak di-ACK, tidak ada yang berubah di Felis", "hasil": {k: r.get(k) for k in ("status", "reason", "error")}})
    by, now = _approver_name(u), datetime.now(timezone.utc).isoformat()
    await db[rekon_sync.IMPORTS_COLLECTION].update_one({"bank_transaction_id": btid}, {"$set": {
        "supplier_id_lama": pv["supplier_lama"]["supplier_id"], "relinked_at": now, "relink_alasan": alasan[:300], "updated_at": now}})
    ack_hasil, peringatan = None, None
    ids = rekon_sync.pick_ack_ids([payload], [r])
    if batch and ids:
        try:
            ack_hasil = await rekon_felis_client.ack(batch, ids)
        except rekon_felis_client.FelisError as e:
            peringatan = f"Tersimpan, tapi ACK gagal: {e}. Jalankan Tarik Rekon lagi untuk ACK ulang."
    await supplier_audit.write(db, "rekon.menempel_selesai", by, supplier_id=body.target_supplier_id, btid=btid, reason=alasan,
                               before={"supplier_lama": pv["supplier_lama"], "status_felis": "READY"},
                               after={"supplier": pv["supplier_tujuan"], "hasil": r.get("status"), "acked": bool(ack_hasil)},
                               extra={"token": body.preview_token, "nominal": pv["transaksi"]["nominal"], "identitas_supplier": pv["identitas_supplier"],
                                      "kemungkinan_duplikat": pv["kemungkinan_duplikat"], "disetujui_oleh": u.get("email")})
    return {"ok": True, "status": r.get("status"), "perlu_verifikasi": bool(r.get("perlu_verifikasi")), "acked": bool(ack_hasil),
            "peringatan": peringatan, "bank_transaction_id": btid, "nominal": pv["transaksi"]["nominal"]}

@api_router.get("/admin/rekon/rekonsiliasi-supplier", dependencies=[Depends(require_admin_pin)])
async def rekon_rekonsiliasi_supplier(nama: str = "", supplier_ids: str = "", limit: int = 5000):
    """BACA-SAJA. Laporan rekonsiliasi bank <-> tagihan untuk satu supplier/orang (semua profil kembar, termasuk arsip). Menampilkan
    tiap transaksi bank (status import, profil tempatnya, alokasi sah vs yatim, tersembunyi/ditahan, kelas), pasangan kemungkinan
    salinan (sisi mana yang tersembunyi), ringkasan total bank vs tagihan aktif, dan catatan. Tidak mengasumsikan semua transaksi
    teralokasi atau semuanya milik tagihan yang tampil. Tidak mengubah data apa pun."""
    import re as _re
    ids = [x.strip() for x in (supplier_ids or "").split(",") if x.strip()]
    nm = (nama or "").strip()
    if not nm and not ids:
        raise HTTPException(400, "Isi nama supplier atau supplier_ids")
    rx = _re.compile(_re.escape(nm), _re.IGNORECASE) if nm else None
    pf = {"$or": ([{"nama": rx}] if rx else []) + ([{"id": {"$in": ids}}] if ids else [])}
    profiles = [s_ async for s_ in db.supplier_profiles.find(pf, {"_id": 0})]
    all_ids = sorted({p_["id"] for p_ in profiles} | set(ids))
    imf = {"$or": ([{"supplier_id": {"$in": all_ids}}] if all_ids else []) + ([{"supplier_name": rx}, {"beneficiary_name_raw": rx}] if rx else [])}
    imports = [d async for d in db[rekon_sync.IMPORTS_COLLECTION].find(imf, {"_id": 0, "raw_payload": 0}).limit(max(1, min(int(limit or 5000), 20000)))]
    return rekon_laporan.susun(profiles, imports, _sup_view)


@api_router.get("/admin/rekon/imports", dependencies=[Depends(require_admin_pin)])
async def rekon_list_imports(status: Optional[str] = None, limit: int = 200,
                             exclude_status: Optional[str] = None, compact: bool = False):
    """Daftar import rekon (audit trail). Filter opsional by status
    (processed/supplier_not_found/reversed/processing/error). `exclude_status` = buang 1 status
    (mis. processed → hanya yang BUKAN pembayaran aktif); `compact` = tanpa raw_payload (jauh lebih ringan)."""
    filt = {}
    if status:
        filt["status"] = status.strip()
    elif exclude_status:
        filt["status"] = {"$ne": exclude_status.strip()}
    out = []
    proj = {"_id": 0, "raw_payload": 0} if compact else {"_id": 0}
    cur = db[rekon_sync.IMPORTS_COLLECTION].find(filt, proj).sort("created_at", -1).limit(max(1, min(limit, 1000)))
    async for d in cur:
        out.append(d)
    return {"items": out, "count": len(out)}


@api_router.post("/admin/rekon/imports/{bank_transaction_id}/reverse", dependencies=[Depends(require_admin_pin)])
async def rekon_reverse_import(bank_transaction_id: str, body: Optional[Dict[str, Any]] = Body(None)):
    """Koreksi/pembatalan pembayaran hasil rekon (audit trail dipertahankan;
    bank_transaction_id tetap tercatat & tidak bisa re-import otomatis)."""
    res = await rekon_sync.reverse_import(db, bank_transaction_id, (body or {}).get("reason", ""))
    if res.get("status") == "not_found":
        raise HTTPException(404, "Import rekon tidak ditemukan")
    return res


@api_router.get("/admin/rekon/routing-summary", dependencies=[Depends(require_admin_pin)])
async def rekon_routing_summary():
    """READ-ONLY. Ringkasan jelas: berapa transaksi bank yang sudah dirute ke
    Supplier / Biaya-Beban / Unallocated / Reversed."""
    counts = {"supplier": 0, "biaya": 0, "unallocated": 0, "reversed": 0}
    async for d in db[rekon_sync.IMPORTS_COLLECTION].find({}, {"_id": 0, "status": 1}):
        b = rekon_sync.routing_bucket(d)
        counts[b] = counts.get(b, 0) + 1
    counts["total"] = sum(v for k, v in counts.items() if k != "total")
    return {"counts": counts}


@api_router.post("/admin/rekon/imports/{bank_transaction_id}/to-expense", dependencies=[Depends(require_admin_pin)])
async def rekon_import_to_expense(bank_transaction_id: str, body: Dict[str, Any] = Body(...)):
    """Posting 1 transaksi bank (yang BUKAN pembayaran supplier) sebagai Biaya/Beban.
    - Entity WAJIB ikut rekening sumber (PT/CV) — tidak ketik ulang.
    - Nominal & tanggal diambil langsung dari transaksi bank.
    - User cukup pilih kategori + keterangan.
    - Transaksi jadi CONSUMED (anti double-post ke Supplier/Biaya lain)."""
    btid = str(bank_transaction_id or "").strip()
    imp = await db[rekon_sync.IMPORTS_COLLECTION].find_one({"bank_transaction_id": btid}, {"_id": 0})
    ok, reason = rekon_sync.can_post_as_expense(imp)
    if not ok:
        raise HTTPException(409, reason)
    entity = rekon_sync.doc_entity_for(imp.get("source_entity"))
    if not entity:
        raise HTTPException(400, f"source_entity rekening tidak dikenal: {imp.get('source_entity') or '(kosong)'}")
    nominal = rekon_sync.import_amount(imp)
    if nominal <= 0:
        raise HTTPException(400, "nominal transaksi bank tidak valid")
    payload = {
        "entity_id": entity,
        "nominal": nominal,
        "tanggal": imp.get("tanggal"),
        "kategori": (body or {}).get("kategori"),
        "deskripsi": (body or {}).get("deskripsi") or imp.get("deskripsi_bank") or "",
        "metode": "Transfer (Rekon Bank)",
        "referensi": btid,
    }
    res = await expenses_mod.create_expense(db, payload, created_by="rekon")
    if isinstance(res, dict) and res.get("error"):
        raise HTTPException(400, res["error"])
    # Tautkan balik ke transaksi bank + tandai CONSUMED (anti double-post).
    await db[expenses_mod.EXPENSES].update_one(
        {"id": res["id"]}, {"$set": {"source_bank_transaction_id": btid}})
    await rekon_sync.mark_import_as_expense(db, btid, res["id"])
    res["source_bank_transaction_id"] = btid
    return {"ok": True, "expense": res, "bank_transaction_id": btid}


@api_router.post("/admin/rekon/imports/{bank_transaction_id}/to-expense/reverse", dependencies=[Depends(require_admin_pin)])
async def rekon_import_to_expense_reverse(bank_transaction_id: str, body: Optional[Dict[str, Any]] = Body(None)):
    """Batalkan posting Biaya dari transaksi bank: void expense-nya (soft, audit
    trail) → transaksi bank kembali Unallocated (bisa dirute ulang)."""
    btid = str(bank_transaction_id or "").strip()
    imp = await db[rekon_sync.IMPORTS_COLLECTION].find_one({"bank_transaction_id": btid}, {"_id": 0})
    if not imp or imp.get("status") != "posted_expense" or not imp.get("expense_id"):
        raise HTTPException(409, "Transaksi ini tidak sedang diposting sebagai Biaya")
    reason = (body or {}).get("reason", "Dibatalkan dari Rekon → kembali Unallocated")
    void_res = await expenses_mod.void_expense(db, imp["expense_id"], reason=reason, by="rekon")
    await rekon_sync.unmark_import_expense(db, btid)
    return {"ok": True, "bank_transaction_id": btid, "status": "unallocated", "void": void_res}


@api_router.post("/admin/suppliers/{supplier_id}/rekon-payments/{rekon_payment_id}/allocate", dependencies=[Depends(require_admin_pin)])
async def rekon_allocate_payment(supplier_id: str, rekon_payment_id: str, body: Dict[str, Any] = Body(...)):
    """Alokasikan pembayaran Rekon (yang Belum Dialokasikan) ke 1+ tagihan/job.
    Tidak membuat pembayaran baru & tidak mengubah bank_transaction_id. Total
    alokasi tidak boleh melebihi nominal. Setelah ini, Sisa job terkait otomatis
    berkurang (via extra_paid di get_supplier)."""
    res = await rekon_sync.allocate_payment(db, supplier_id, rekon_payment_id, (body or {}).get("allocations") or [])
    if isinstance(res, dict) and res.get("error"):
        raise HTTPException(400, res["error"])
    return res


def _rekon_job_rows(sup: dict, exclude_alloc: Optional[dict] = None) -> list:
    """[(job_id, sisa, project_id)] BERURUTAN untuk pembagian pembayaran Rekon.
    `exclude_alloc` = {job_id: nominal} alokasi pembayaran yang SEDANG dibagi ulang
    (supaya tidak menghitung dirinya sendiri sebagai sudah membayar)."""
    rk = _supplier_rekon_overview(sup)
    alloc_by_job = dict(rk.get("alloc_by_job") or {})
    for jid, av in (exclude_alloc or {}).items():
        alloc_by_job[jid] = max(0, alloc_by_job.get(jid, 0) - int(av or 0))
    rows = []
    for job in (sup.get("jobs") or []):
        jid = job.get("id")
        if not jid:
            continue
        tot = _supplier_job_totals(job, extra_paid=alloc_by_job.get(jid, 0))
        rows.append((jid, tot.get("sisa") or 0, job.get("project_id") or ""))
    return rows


async def _auto_allocate_rekon(supplier_id: str, rekon_payment_id: str, amount) -> dict:
    """AUTO-ALOKASI saat Tarik: bagikan pembayaran Rekon ke tagihan supplier yang
    BELUM lunas. PINTAR: nominal yang pas dengan sisa faktur (projek) / unit dicocokkan
    dulu; kalau tidak ada yang pas → berurutan dari atas (perilaku lama). Tidak
    melebihi sisa tiap unit; sisa uang tetap Belum Dialokasikan. Reversible & bisa
    di-edit manual (Alokasikan)."""
    sup = await db.supplier_profiles.find_one({"id": supplier_id}, {"_id": 0})
    if not sup:
        return {"allocated": 0}
    pay = next((p for p in (sup.get("rekon_payments") or []) if p.get("id") == rekon_payment_id), None)
    if pay and rekon_sync.is_bank_fee(pay):
        # Biaya admin bank ditanggung kita: JANGAN dibagi ke tagihan supplier.
        return {"allocated": 0, "unallocated": int(amount or 0), "allocations": [], "method": "biaya_admin",
                "note": "Biaya admin bank — tidak dialokasikan ke tagihan supplier."}
    res = rekon_sync.smart_allocations(_rekon_job_rows(sup), amount)
    allocs = res["allocations"]
    if allocs:
        await rekon_sync.allocate_payment(db, supplier_id, rekon_payment_id, allocs)
    total = sum(a["amount"] for a in allocs)
    return {"allocated": total, "unallocated": int(amount or 0) - total, "allocations": allocs,
            "method": res.get("method"), "note": res.get("note")}


@api_router.get("/admin/suppliers/{supplier_id}/rekon-payments/{rekon_payment_id}/suggest-allocation", dependencies=[Depends(require_admin_pin)])
async def rekon_suggest_allocation(supplier_id: str, rekon_payment_id: str):
    """USULAN pembagian (READ-ONLY, tidak menyimpan apa pun) untuk 1 pembayaran Rekon:
    cocokkan nominal ke faktur/unit yang pas, kalau tidak ada → berurutan. Admin cek
    dulu di jendela Alokasikan lalu Simpan sendiri."""
    sup = await db.supplier_profiles.find_one({"id": supplier_id}, {"_id": 0})
    if not sup:
        raise HTTPException(404, "Supplier tidak ditemukan")
    pay = next((p for p in (sup.get("rekon_payments") or []) if p.get("id") == rekon_payment_id), None)
    if not pay:
        raise HTTPException(404, "Pembayaran Rekon tidak ditemukan")
    if pay.get("status") == "reversed":
        raise HTTPException(400, "Pembayaran ini sudah dibatalkan (reversed) — pulihkan dulu.")
    own = {a.get("job_id"): int(a.get("amount") or 0) for a in (pay.get("allocations") or []) if a.get("job_id")}
    amount = int(pay.get("amount") or 0)
    res = rekon_sync.smart_allocations(_rekon_job_rows(sup, own), amount)
    return {"amount": amount, **res, "total": sum(a["amount"] for a in res["allocations"])}


@api_router.post("/admin/suppliers/{supplier_id}/rekon-payments/tembak-semua", dependencies=[Depends(require_admin_pin)])
async def rekon_tembak_semua(supplier_id: str, body: Dict[str, Any] = Body(...)):
    """TEMBAK SEMUA: arahkan semua pembayaran Rekon aktif supplier (KECUALI biaya admin bank)
    ke unit yang dicentang di Rekap, sekali jalan & atomik (1 tulis). Alokasi lama pembayaran
    itu diganti total; biaya admin bank dilepas dari tagihan. Reversible (Alokasikan/Reverse)."""
    job_ids = [str(j) for j in ((body or {}).get("job_ids") or []) if j]
    if not job_ids:
        raise HTTPException(400, "Centang minimal 1 unit dulu")
    sup = await db.supplier_profiles.find_one({"id": supplier_id}, {"_id": 0})
    if not sup:
        raise HTTPException(404, "Supplier tidak ditemukan")
    rps = list(sup.get("rekon_payments") or [])
    if not [p for p in rps if p.get("status") != "reversed"]:
        raise HTTPException(400, "Belum ada pembayaran Rekon aktif untuk supplier ini")
    release_fee = bool((body or {}).get("release_fee", True))
    combined = {}   # alokasi yang akan DIGANTI/DILEPAS → jangan dihitung sebagai sudah membayar
    for p in rps:
        if p.get("status") == "reversed" or (rekon_sync.is_bank_fee(p) and not release_fee):
            continue
        for a in (p.get("allocations") or []):
            if a.get("job_id"):
                combined[a["job_id"]] = combined.get(a["job_id"], 0) + int(a.get("amount") or 0)
    rows = _rekon_job_rows(sup, combined)
    new, summary = rekon_sync.plan_tembak_semua(rows, rps, job_ids, release_fee=release_fee)
    if bool((body or {}).get("dry_run")):
        return {"ok": True, "dry_run": True, **summary}   # hitung saja, TIDAK menyimpan
    await db.supplier_profiles.update_one({"id": supplier_id}, {"$set": {"rekon_payments": new}})
    return {"ok": True, **summary}


def _rb_refund_manual_id(o: dict) -> bool:
    return str((o or {}).get("id") or "").startswith("manual-")


@api_router.post("/admin/suppliers/{supplier_id}/rekon-payments/{rekon_payment_id}/pengembalian", dependencies=[Depends(require_admin_pin)])
async def rekon_pengembalian_manual(supplier_id: str, rekon_payment_id: str, body: Dict[str, Any] = Body(...)):
    """Dana dikembalikan supplier, dicatat MANUAL di tab Pembayaran (tanpa perlu menautkan uang masuk di Rekon-Audit).
    Nominal pembayaran dikurangi, alokasi dikurangi dari unit terakhir, Sisa tagihan ikut naik. Reversible lewat DELETE.
    body: {nominal, tanggal?, catatan?, hanya_pratinjau?}"""
    sup = await db.supplier_profiles.find_one({"id": supplier_id}, {"_id": 0})
    if not sup:
        raise HTTPException(404, "Supplier tidak ditemukan")
    pay = next((p for p in (sup.get("rekon_payments") or []) if p.get("id") == rekon_payment_id), None)
    if not pay:
        raise HTTPException(404, "Pembayaran Rekon tidak ditemukan")
    try:
        nom = int(round(float((body or {}).get("nominal") or 0)))
    except (TypeError, ValueError):
        raise HTTPException(400, "Nominal tidak valid")
    try:
        rc = rekon_sync.rencana_pengembalian(pay, nom)
    except ValueError as e:
        raise HTTPException(400, str(e))
    jobs = {j.get("id"): j for j in (sup.get("jobs") or [])}
    pratinjau = [{"job_id": d["job_id"], "amount": d["amount"],
                  "unit": ((jobs.get(d["job_id"]) or {}).get("nopol") or (jobs.get(d["job_id"]) or {}).get("vehicle_type") or d["job_id"])}
                 for d in rc["dikurangi"]]
    if (body or {}).get("hanya_pratinjau"):
        return {"ok": True, "pratinjau": True, "amount_baru": rc["amount_baru"], "dikurangi": pratinjau,
                "dari_belum_alokasi": rc["dari_belum_alokasi"]}
    rid = "manual-" + uuid.uuid4().hex[:10]
    res = await rekon_sync.terapkan_pengembalian(db, supplier_id, rekon_payment_id, rid, nom,
                                                 str((body or {}).get("tanggal") or "")[:10], "")
    if res.get("error"):
        raise HTTPException(400, res["error"])
    cat = str((body or {}).get("catatan") or "").strip()[:200]
    if cat:
        sup2 = await db.supplier_profiles.find_one({"id": supplier_id}, {"_id": 0}) or {}
        rps = list(sup2.get("rekon_payments") or [])
        for pp in rps:
            for o in (pp.get("refund_offsets") or []):
                if o.get("id") == rid:
                    o["catatan"] = cat
        await db.supplier_profiles.update_one({"id": supplier_id}, {"$set": {"rekon_payments": rps}})
    return {"ok": True, "id": rid, "amount_baru": rc["amount_baru"], "dikurangi": pratinjau,
            "dari_belum_alokasi": rc["dari_belum_alokasi"]}


@api_router.delete("/admin/suppliers/{supplier_id}/rekon-payments/{rekon_payment_id}/pengembalian/{refund_id}", dependencies=[Depends(require_admin_pin)])
async def rekon_pengembalian_manual_batal(supplier_id: str, rekon_payment_id: str, refund_id: str):
    """Batalkan pengembalian MANUAL (nominal dan alokasi kembali seperti semula). Yang dari Rekon-Audit dibatalkan di sana."""
    if not refund_id.startswith("manual-"):
        raise HTTPException(400, "Pengembalian dari Rekon-Audit dibatalkan lewat tombol Batalkan koreksi di Rekon-Audit.")
    res = await rekon_sync.batalkan_pengembalian(db, supplier_id, rekon_payment_id, refund_id)
    if res.get("error"):
        raise HTTPException(400, res["error"])
    return {"ok": True, **{k: v for k, v in res.items() if k != "error"}}


@api_router.post("/admin/suppliers/{supplier_id}/rekon-payments/{rekon_payment_id}/tembak", dependencies=[Depends(require_admin_pin)])
async def rekon_tembak_to_units(supplier_id: str, rekon_payment_id: str, body: Dict[str, Any] = Body(...)):
    """TEMBAK 1 pembayaran Rekon ke unit-unit yang dicentang di Rekap (supaya langsung
    muncul di PDF Ringkasan). Pembagian pintar (faktur pas / unit pas / berurutan) tapi
    HANYA ke unit terpilih & hanya yang masih ada sisa. Menggantikan alokasi pembayaran
    INI saja (rekon lain tak disentuh). Reversible lewat Alokasikan/Reverse."""
    job_ids = [str(j) for j in ((body or {}).get("job_ids") or []) if j]
    if not job_ids:
        raise HTTPException(400, "Centang minimal 1 unit dulu")
    sup = await db.supplier_profiles.find_one({"id": supplier_id}, {"_id": 0})
    if not sup:
        raise HTTPException(404, "Supplier tidak ditemukan")
    pay = next((p for p in (sup.get("rekon_payments") or []) if p.get("id") == rekon_payment_id), None)
    if not pay:
        raise HTTPException(404, "Pembayaran Rekon tidak ditemukan")
    if pay.get("status") == "reversed":
        raise HTTPException(400, "Pembayaran ini sudah dibatalkan (reversed) — pulihkan dulu.")
    own = {a.get("job_id"): int(a.get("amount") or 0) for a in (pay.get("allocations") or []) if a.get("job_id")}
    amount = int(pay.get("amount") or 0)
    chosen = set(job_ids)
    rows = [r for r in _rekon_job_rows(sup, own) if r[0] in chosen]
    open_rows = [r for r in rows if (r[1] or 0) > 0]
    if not open_rows:
        return {"ok": True, "allocated": 0, "unallocated": amount, "units": 0, "method": "kosong",
                "note": "Unit yang dicentang sudah tidak punya sisa tagihan (sudah lunas dari pembayaran lain)."}
    res = rekon_sync.smart_allocations(open_rows, amount)
    allocs = res["allocations"]
    # Alokasi pembayaran ini ke unit LAIN (di luar centang) dipertahankan; hanya unit terpilih diganti.
    keep = [a for a in (pay.get("allocations") or []) if a.get("job_id") not in chosen]
    kept_total = sum(int(a.get("amount") or 0) for a in keep)
    if kept_total + sum(a["amount"] for a in allocs) > amount:
        # sisakan ruang untuk alokasi lama di unit lain
        allocs = rekon_sync.smart_allocations(open_rows, max(0, amount - kept_total))["allocations"]
    out = await rekon_sync.allocate_payment(db, supplier_id, rekon_payment_id, keep + allocs)
    if isinstance(out, dict) and out.get("error"):
        raise HTTPException(400, out["error"])
    total = sum(a["amount"] for a in allocs)
    return {"ok": True, "allocated": total, "unallocated": out.get("unallocated"), "units": len(allocs),
            "method": res.get("method"), "note": res.get("note")}


@api_router.get("/admin/rekon/other-payments", dependencies=[Depends(require_admin_pin)])
async def rekon_other_payments(exclude_supplier_id: Optional[str] = None, limit: int = 200):
    """READ-ONLY: pembayaran Rekon AKTIF di semua supplier (kecuali `exclude_supplier_id`).
    Dipakai sheet Tembak Rekon untuk menemukan rekon yang ternyata tercatat di vendor lain
    (supplier_id dari Felis berbeda). Terbaru dulu."""
    limit = max(1, min(int(limit or 200), 500))
    out = []
    async for sup in db.supplier_profiles.find({"rekon_payments.0": {"$exists": True}},
                                               {"_id": 0, "id": 1, "nama": 1, "rekon_payments": 1}):
        if exclude_supplier_id and sup.get("id") == exclude_supplier_id:
            continue
        for p in (sup.get("rekon_payments") or []):
            if p.get("status") == "reversed":
                continue
            amt = int(p.get("amount") or 0)
            a_sum = sum(int(a.get("amount") or 0) for a in (p.get("allocations") or []))
            out.append({
                "supplier_id": sup.get("id"), "supplier_nama": sup.get("nama") or "-",
                "id": p.get("id"), "bank_transaction_id": p.get("bank_transaction_id"),
                "amount": amt, "tanggal": p.get("tanggal"), "catatan": p.get("catatan") or "",
                "allocated": a_sum,
                "alloc_status": "allocated" if (amt > 0 and a_sum >= amt) else ("partial" if a_sum > 0 else "unallocated"),
            })
    out.sort(key=lambda x: str(x.get("tanggal") or ""), reverse=True)
    return {"items": out[:limit]}


@api_router.post("/admin/rekon/imports/{bank_transaction_id}/pindah", dependencies=[Depends(require_admin_pin)])
async def rekon_pindah_supplier(bank_transaction_id: str, body: Dict[str, Any] = Body(...)):
    """Pindahkan 1 pembayaran Rekon ke supplier lain (jalur resmi `apply_correction`:
    divalidasi, jejak `corrected_from` tersimpan, alokasi lama direset). Dipakai saat rekon
    tercatat di vendor yang salah."""
    sid_baru = str((body or {}).get("supplier_id_baru") or "").strip()
    res = await rekon_sync.apply_correction(db, bank_transaction_id, sid_baru, reason=str((body or {}).get("reason") or "Dipindah manual dari Tembak Rekon"))
    if res.get("status") != "moved":
        raise HTTPException(409, f"Tidak bisa dipindahkan: {res.get('status')}")
    return res


@api_router.post("/admin/rekon/imports/{bank_transaction_id}/restore", dependencies=[Depends(require_admin_pin)])
async def rekon_restore_import(bank_transaction_id: str):
    """Pulihkan pembayaran Rekon yang sudah di-Reverse → kembali Belum Dialokasikan."""
    res = await rekon_sync.restore_import(db, bank_transaction_id)
    if res.get("status") != "restored":
        raise HTTPException(409, f"Tidak bisa dipulihkan: {res.get('status')}")
    return res


@api_router.post("/admin/rekon/pull", dependencies=[Depends(require_admin_pin)])
async def rekon_pull_from_felis(entitas: Optional[str] = None, batas: Optional[int] = None,
                                auto_allocate: bool = True):
    """Tarik transaksi READY dari Felis → ingest (idempoten) → AUTO-ALOKASI ke
    tagihan supplier (bikin lunas otomatis) → ACK HANYA yang tersimpan permanen.
    Alur: READY (baca) → simpan permanen → alokasi → ACK (partial diperbolehkan).
    supplier_not_found/error TIDAK di-ACK → muncul lagi di READY berikutnya.
    auto_allocate=false → masuk Belum Dialokasikan (alokasi manual lewat Supplier)."""
    if not rekon_felis_client.is_configured():
        return {"ok": False, "status": "not_configured",
                "detail": "Koneksi Felis belum diset (FELIS_BASE_URL + FELIS_TOKEN)."}
    try:
        ready = await rekon_felis_client.fetch_ready(entitas=entitas, batas=batas)
    except rekon_felis_client.FelisError as e:
        return {"ok": False, "status": "felis_error", "detail": str(e)}

    batch = ready.get("batch")
    data = ready.get("data") or []
    results = []
    for it in data:
        try:
            r = await rekon_sync.ingest_transaction(db, it)
            # Auto-alokasi ke tagihan supplier (hanya utk yang BARU dibuat).
            if auto_allocate and r.get("status") == "created" and r.get("rekon_payment_id") and not r.get("perlu_verifikasi"):
                try:
                    aa = await _auto_allocate_rekon(r.get("supplier_id"), r.get("rekon_payment_id"), r.get("amount"))
                    r["auto_alloc"] = aa
                except Exception as e:
                    logger.warning("[rekon] auto-alokasi gagal: %s", e)
                    r["auto_alloc"] = {"error": str(e)}
        except Exception as e:
            logger.warning("[rekon] ingest gagal: %s", e)
            r = {"status": "error", "error": str(e),
                 "bank_transaction_id": (it or {}).get("bank_transaction_id")}
        results.append(r)
    # ACK HANYA yang tersimpan permanen (helper murni, lihat rekon_sync).
    ack_ids = rekon_sync.pick_ack_ids(data, results)

    summary = {}
    for r in results:
        summary[r.get("status")] = summary.get(r.get("status"), 0) + 1

    ack_result = None
    warning = None
    if batch and ack_ids:
        try:
            ack_result = await rekon_felis_client.ack(batch, ack_ids)
            if (ack_result or {}).get("sudah_batch_lain"):
                # Dua penarik berjalan bersamaan — berhenti & periksa (kontrak §5).
                warning = ("PERINGATAN: ada penarik lain berjalan bersamaan "
                           "(sudah_batch_lain tidak kosong). Periksa sebelum menarik lagi.")
            if (ack_result or {}).get("tidak_dikenal"):
                warning = ((warning + " | ") if warning else "") + \
                          "Ada transaksi_id tidak dikenal di Felis saat ACK."
        except rekon_felis_client.FelisError as e:
            # Sudah tersimpan permanen, tapi ACK gagal → aman: akan muncul lagi di
            # READY & ditahan UNIQUE (already_processed). Tidak dobel.
            warning = f"Tersimpan, tapi ACK gagal: {e}. Jalankan Tarik lagi untuk ACK ulang."

    return {"ok": True, "batch": batch, "jumlah": ready.get("jumlah"),
            "summary": summary, "acked": len(ack_ids), "ack_result": ack_result,
            "warning": warning, "results": results}


@api_router.get("/admin/rekon/preview", dependencies=[Depends(require_admin_pin)])
async def rekon_preview(batas: int = 1, entitas: Optional[str] = None):
    """PREVIEW READ-ONLY (untuk test pertama): baca transaksi READY dari Felis dan
    tampilkan data yang AKAN diproses, TANPA menyimpan pembayaran, TANPA mengubah
    supplier, TANPA ACK, TANPA mengubah status Felis / data production apa pun.
    READY bersifat baca murni (tidak meng-ACK) — status transaksi di Felis tetap
    'siap'. Default `batas=1` → cukup 1 transaksi untuk tes awal. Token tidak
    pernah ditampilkan."""
    if not rekon_felis_client.is_configured():
        return {"ok": False, "status": "not_configured",
                "detail": "Koneksi Felis belum diset (FELIS_BASE_URL + FELIS_TOKEN)."}
    try:
        ready = await rekon_felis_client.fetch_ready(entitas=entitas, batas=max(1, int(batas or 1)))
    except rekon_felis_client.FelisError as e:
        return {"ok": False, "status": "felis_error", "detail": str(e)}
    data = ready.get("data") or []
    preview = [await rekon_sync.preview_item(db, it) for it in data]
    return {"ok": True, "mode": "preview-read-only",
            "catatan": "READ-ONLY: tidak menyimpan, tidak ACK, tidak mengubah supplier/Felis/data production.",
            "batch": ready.get("batch"), "dibuat_pada": ready.get("dibuat_pada"),
            "jumlah": ready.get("jumlah"), "preview": preview}


@api_router.get("/admin/rekon/koreksi", dependencies=[Depends(require_admin_pin)])
async def rekon_koreksi_list():
    """KOREKSI (read-only): daftar transaksi yang supplier_id-nya diubah di Felis
    sesudah ditarik. TIDAK memindahkan apa pun — hanya menampilkan untuk ditinjau."""
    if not rekon_felis_client.is_configured():
        return {"ok": False, "status": "not_configured",
                "detail": "Koneksi Felis belum diset (FELIS_BASE_URL + FELIS_TOKEN)."}
    try:
        kor = await rekon_felis_client.fetch_koreksi()
    except rekon_felis_client.FelisError as e:
        return {"ok": False, "status": "felis_error", "detail": str(e)}
    return {"ok": True, "jumlah": kor.get("jumlah"), "data": kor.get("data") or []}


@api_router.post("/admin/rekon/koreksi/apply", dependencies=[Depends(require_admin_pin)])
async def rekon_koreksi_apply(body: Dict[str, Any] = Body(...)):
    """Terapkan SATU koreksi (admin-triggered, per transaksi — bukan otomatis
    massal). Alur: ambil koreksi otoritatif dari Felis → validasi → pindahkan
    pembayaran ke supplier_id_baru → baru AKUI ke Felis. supplier_id_baru selalu
    diambil dari Felis (bukan dari input), supaya tidak bisa salah ketik."""
    btid = str((body or {}).get("bank_transaction_id") or "").strip()
    if not btid:
        raise HTTPException(400, "bank_transaction_id wajib diisi")
    if not rekon_felis_client.is_configured():
        return {"ok": False, "status": "not_configured",
                "detail": "Koneksi Felis belum diset (FELIS_BASE_URL + FELIS_TOKEN)."}
    # Ambil koreksi otoritatif dari Felis untuk btid ini.
    try:
        kor = await rekon_felis_client.fetch_koreksi()
    except rekon_felis_client.FelisError as e:
        return {"ok": False, "status": "felis_error", "detail": str(e)}
    row = next((d for d in (kor.get("data") or [])
                if str(d.get("bank_transaction_id") or "") == btid), None)
    if not row:
        return {"ok": False, "status": "koreksi_tidak_ada",
                "detail": "Koreksi untuk transaksi ini tidak ada di Felis (mungkin sudah diakui)."}
    sid_baru = str(row.get("supplier_id_baru") or "").strip()

    # Validasi + pindahkan pembayaran (tidak buta — lihat apply_correction).
    res = await rekon_sync.apply_correction(db, btid, sid_baru, reason=row.get("alasan", ""))
    # "same_supplier" = pemindahan sudah pernah berhasil (AKUI sebelumnya gagal) →
    # lanjut AKUI ulang (idempoten). Selain moved/same_supplier → jangan AKUI.
    if res.get("status") not in ("moved", "same_supplier"):
        return {"ok": False, "status": res.get("status"), "detail": res}

    # Pemindahan sukses & tersimpan → AKUI ke Felis.
    ack = None
    warning = None
    try:
        ack = await rekon_felis_client.akui_koreksi([btid])
    except rekon_felis_client.FelisError as e:
        warning = f"Pembayaran sudah dipindah, tapi AKUI ke Felis gagal: {e}. Koreksi akan muncul lagi; jalankan Terapkan lagi (idempoten)."
    return {"ok": True, "moved": res, "akui": ack, "warning": warning}


# ══════════════════════════════════════════════════════════════════════════
# AUDIT DUPLIKAT MASTER (READ-ONLY). Deploy ini HANYA 2 endpoint baca di bawah.
# TIDAK ada merge/delete/repoint/cleanup di produksi. Murni laporan.
# ══════════════════════════════════════════════════════════════════════════
@api_router.get("/admin/suppliers/dedup/audit", dependencies=[Depends(require_admin_pin)])
async def suppliers_dedup_audit_readonly():
    """READ-ONLY. Laporan kandidat duplikat supplier (tidak mengubah apa pun)."""
    return await supplier_dedup.audit_duplicates(db)


@api_router.get("/admin/contacts/dedup/audit", dependencies=[Depends(require_admin_pin)])
async def contacts_dedup_audit_readonly():
    """READ-ONLY. Laporan kandidat duplikat buku alamat/contacts."""
    return await supplier_dedup.audit_contacts(db)


# ══════════════════════════════════════════════════════════════════════════
# BIAYA UMUM & ADMINISTRATIF (EXPENSES) — Fase 3. Koleksi terpisah dari HPP
# Supplier (expenses / expense_categories) → tidak ada double counting.
# ══════════════════════════════════════════════════════════════════════════
@api_router.get("/admin/expense-categories", dependencies=[Depends(require_admin_pin)])
async def expense_categories_list(include_inactive: bool = False):
    return {"items": await expenses_mod.list_categories(db, include_inactive=include_inactive)}


@api_router.post("/admin/expense-categories", dependencies=[Depends(require_admin_pin)])
async def expense_categories_add(body: Dict[str, Any] = Body(...)):
    res = await expenses_mod.add_category(db, (body or {}).get("nama"))
    if isinstance(res, dict) and res.get("error"):
        raise HTTPException(400, res["error"])
    return res


@api_router.patch("/admin/expense-categories/{cat_id}", dependencies=[Depends(require_admin_pin)])
async def expense_categories_update(cat_id: str, body: Dict[str, Any] = Body(...)):
    res = await expenses_mod.update_category(db, cat_id, nama=(body or {}).get("nama"), aktif=(body or {}).get("aktif"))
    if isinstance(res, dict) and res.get("error"):
        raise HTTPException(400, res["error"])
    return res


@api_router.get("/admin/expenses", dependencies=[Depends(require_admin_pin)])
async def expenses_list(entity_id: Optional[str] = None, date_from: Optional[str] = None,
                        date_to: Optional[str] = None, kategori: Optional[str] = None,
                        status: str = "active", limit: int = 500):
    return await expenses_mod.list_expenses(db, entity_id=entity_id, date_from=date_from,
                                            date_to=date_to, kategori=kategori, status=status, limit=limit)


@api_router.get("/admin/expenses/summary", dependencies=[Depends(require_admin_pin)])
async def expenses_summary(entity_id: Optional[str] = None, date_from: Optional[str] = None, date_to: Optional[str] = None):
    return await expenses_mod.summary(db, entity_id=entity_id, date_from=date_from, date_to=date_to)


async def _laba_rugi(date_from=None, date_to=None, entity_id=None):
    """Laba Rugi dari transaksi AKTUAL (tidak ada input ulang):
      Pendapatan = trip.finance.invoice_total (join order utk entitas & tanggal)
      HPP        = supplier jobs (DPP = total_harga + biaya tambahan) + insentif checkpoint driver yang sudah dibayar
      Biaya      = expenses (status active)
    Dikelompokkan per entitas PT/CV (belum diisi = 'none'); filter periode & entitas.
    READ-ONLY — tidak mengubah data apa pun."""
    want = (entity_id or "").strip()
    valid = DOC_ENTITIES_VALID
    agg = {}

    def bucket(e):
        return agg.setdefault(pnl.entity_key(e or "", valid), {"pendapatan": 0, "hpp": 0, "biaya": 0})

    # Pendapatan — trip.finance.invoice_total, entitas & tanggal dari order terkait.
    order_meta = {}
    async for o in db.orders.find({}, {"_id": 0, "order_id": 1, "entity_id": 1, "created_at": 1}):
        order_meta[o.get("order_id")] = o
    async for t in db.trips.find({}, {"_id": 0, "order_id": 1, "finance": 1}):
        inv = int((t.get("finance") or {}).get("invoice_total") or 0)
        if inv <= 0:
            continue
        om = order_meta.get(t.get("order_id")) or {}
        e = om.get("entity_id") or ""
        if not pnl.entity_match(e, want, valid):
            continue
        if not pnl.in_period(om.get("created_at"), date_from, date_to):
            continue
        bucket(e)["pendapatan"] += inv

    # Pendapatan — invoice sejak buka buku yang nilainya belum diisi manual di trip (buku_besar memakai fungsi yang sama).
    mulai = buku_besar.tanggal_mulai([a async for a in db[cashbank.ACCOUNTS].find({}, {"_id": 0})])
    if mulai:
        inv = [x async for x in db.doc_history.find({"jenis": "invoice"}, {"_id": 0, **buku_besar.INVOICE})]
        od = [x async for x in db.orders.find({}, {"_id": 0, "order_id": 1, "nopol": 1, "no_rangka": 1, "units": 1})]
        tr = [x async for x in db.trips.find({}, {"_id": 0, "order_id": 1, "finance": 1})]
        for x in cepat.pendapatan(inv, od, tr, mulai):
            if pnl.entity_match(x["entitas"], want, valid) and pnl.in_period(x["tgl"], date_from, date_to):
                bucket(x["entitas"])["pendapatan"] += x["dpp"]

    # HPP — supplier jobs (DPP), tanggal job + entitas job.
    async for sup in db.supplier_profiles.find(_SUP_AKTIF, {"_id": 0, "jobs": 1}):
        for j in (sup.get("jobs") or []):
            e = j.get("entity_id") or ""
            if not pnl.entity_match(e, want, valid):
                continue
            if not pnl.in_period(j.get("tanggal"), date_from, date_to):
                continue
            dpp = int(j.get("total_harga") or 0) + sum(int(x.get("amount") or 0) for x in (j.get("tambahan") or []))
            if dpp <= 0:
                continue
            bucket(e)["hpp"] += dpp

    # HPP — insentif checkpoint driver yang sudah DIBAYAR (entitas dari order trip, tanggal = tanggal bayar).
    trip_order = {}
    async for t in db.trips.find({}, {"_id": 0, "trip_id": 1, "order_id": 1}):
        trip_order[t.get("trip_id")] = t.get("order_id")
    for r in await driver_incentive.paid_rows(db):
        e = (order_meta.get(trip_order.get(r["trip_id"])) or {}).get("entity_id") or ""
        if not pnl.entity_match(e, want, valid):
            continue
        if not pnl.in_period(r["paid_at"], date_from, date_to):
            continue
        if r["amount"] > 0:
            bucket(e)["hpp"] += r["amount"]

    # Biaya/Beban — expenses active.
    biaya_akun = {}
    async for ex in db[expenses_mod.EXPENSES].find({"status": "active"}, {"_id": 0, "entity_id": 1, "tanggal": 1, "nominal": 1, "kategori": 1}):
        e = ex.get("entity_id") or ""
        if not pnl.entity_match(e, want, valid):
            continue
        if not pnl.in_period(ex.get("tanggal"), date_from, date_to):
            continue
        n = int(ex.get("nominal") or 0)
        bucket(e)["biaya"] += n
        k = ex.get("kategori") or "Lainnya"
        biaya_akun[k] = biaya_akun.get(k, 0) + n

    # Project (dikerjakan di luar pesanan aplikasi, jadi tidak tumpang tindih dengan trip/job di atas):
    # pendapatan = DPP, HPP = seluruh biaya project. Status Berjalan + Selesai; Batal dan yang dihapus tidak.
    proj = {"jumlah": 0, "pendapatan": 0, "hpp": 0}
    async for pr in db[project_biaya.COLL].find(
            {"voided": {"$ne": True}, "status": {"$in": list(project_biaya.STATUS_LABA_RUGI)}}, {"_id": 0}):
        e = pr.get("entity_id") or ""
        if not pnl.entity_match(e, want, valid):
            continue
        if not pnl.in_period(pr.get("tanggal"), date_from, date_to):
            continue
        hp = project_biaya.hitung(pr)
        if hp["dpp"] <= 0 and hp["total_biaya"] <= 0:
            continue
        bucket(e)["pendapatan"] += hp["dpp"]
        bucket(e)["hpp"] += hp["total_biaya"]
        proj["jumlah"] += 1
        proj["pendapatan"] += hp["dpp"]
        proj["hpp"] += hp["total_biaya"]
    proj["margin"] = proj["pendapatan"] - proj["hpp"]

    res = pnl.compute_pnl(agg)
    res["biaya_akun"] = [{"nama": k, "jumlah": n} for k, n in sorted(biaya_akun.items(), key=lambda x: -x[1]) if n]
    res["project"] = proj          # sudah TERMASUK di pendapatan/HPP di atas; hanya untuk keterangan
    res["periode"] = {"dari": date_from or "", "sampai": date_to or ""}
    res["filter_entity"] = want
    return res


@api_router.get("/admin/reports/laba-rugi", dependencies=[Depends(require_admin_pin)])
async def report_laba_rugi(date_from: Optional[str] = None, date_to: Optional[str] = None, entity_id: Optional[str] = None):
    """Laporan Laba Rugi per entitas PT/CV + periode. Angka dari transaksi aktual."""
    return await _laba_rugi(date_from=date_from, date_to=date_to, entity_id=entity_id)


# ════════════════════════════════════════════════════════
# PROJECT — nilai kontrak, biaya per jenis, margin. Koleksi `projects` sendiri;
# TIDAK mengubah Laba Rugi / Kas & Bank / supplier (tidak ada hitung ganda).
# ════════════════════════════════════════════════════════
@api_router.get("/admin/projects/opsi", dependencies=[Depends(require_admin_pin)])
async def projects_opsi():
    return {"kategori": project_biaya.KATEGORI,
            "jenis_biaya": {k: [{"key": a, "label": b} for a, b in v] for k, v in project_biaya.JENIS_BIAYA.items()}}


@api_router.get("/admin/projects", dependencies=[Depends(require_admin_pin)])
async def projects_list(status: Optional[str] = None, q: Optional[str] = None):
    return await project_biaya.list_projects(db, status=status, q=q)


@api_router.post("/admin/projects", dependencies=[Depends(require_admin_pin)])
async def projects_create(body: Dict[str, Any] = Body(...)):
    try:
        return await project_biaya.create_project(db, body)
    except ValueError as e:
        raise HTTPException(400, str(e))


@api_router.put("/admin/projects/{project_id}", dependencies=[Depends(require_admin_pin)])
async def projects_update(project_id: str, body: Dict[str, Any] = Body(...)):
    try:
        return await project_biaya.update_project(db, project_id, body)
    except ValueError as e:
        raise HTTPException(400, str(e))
    except LookupError as e:
        raise HTTPException(404, str(e))


@api_router.delete("/admin/projects/{project_id}", dependencies=[Depends(require_admin_pin)])
async def projects_void(project_id: str):
    try:
        return await project_biaya.void_project(db, project_id)
    except LookupError as e:
        raise HTTPException(404, str(e))


@api_router.post("/admin/expenses", dependencies=[Depends(require_admin_pin)])
async def expenses_create(body: Dict[str, Any] = Body(...)):
    res = await expenses_mod.create_expense(db, body)
    if isinstance(res, dict) and res.get("error"):
        raise HTTPException(400, res["error"])
    return res


@api_router.patch("/admin/expenses/{expense_id}", dependencies=[Depends(require_admin_pin)])
async def expenses_update(expense_id: str, body: Dict[str, Any] = Body(...)):
    res = await expenses_mod.update_expense(db, expense_id, body)
    if isinstance(res, dict) and res.get("error"):
        raise HTTPException(400, res["error"])
    return res


@api_router.post("/admin/expenses/{expense_id}/void", dependencies=[Depends(require_admin_pin)])
async def expenses_void(expense_id: str, body: Optional[Dict[str, Any]] = Body(None)):
    res = await expenses_mod.void_expense(db, expense_id, (body or {}).get("reason", ""))
    if isinstance(res, dict) and res.get("error"):
        raise HTTPException(404, res["error"])
    return res


@api_router.post("/admin/expenses/{expense_id}/bukti", dependencies=[Depends(require_admin_pin)])
async def expenses_bukti(expense_id: str, bukti: UploadFile = File(...)):
    doc = await db[expenses_mod.EXPENSES].find_one({"id": expense_id}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Expense tidak ditemukan")
    if not bukti or not bukti.filename:
        raise HTTPException(400, "File bukti wajib")
    url, warn = _save_upload_soft("expenses", expense_id, bukti, ALLOWED_IMG | ALLOWED_DOC)
    await db[expenses_mod.EXPENSES].update_one({"id": expense_id}, {"$set": {"bukti_url": url, "updated_at": datetime.now(timezone.utc).isoformat()}})
    return {"ok": True, "bukti_url": url, "bukti_warning": warn}


@api_router.get("/admin/pelanggan/dedup/suggest", dependencies=[Depends(require_admin_pin)])
async def pelanggan_dedup_suggest(nama: str = "", no_hp: str = ""):
    """READ-ONLY. Sebelum bikin master Pelanggan baru, cek yang MIRIP (cegah
    duplikat gara-gara beda penulisan nama). Reuse logika dedup supplier.
    Tidak mengubah data apa pun."""
    if not (nama or "").strip():
        return {"candidates": []}
    rows = []
    async for p in db.pelanggan_profiles.find({}, {"_id": 0, "id": 1, "nama_pt": 1, "pic_hp": 1}):
        rows.append({"id": p.get("id"), "nama": p.get("nama_pt"), "no_hp": p.get("pic_hp")})
    cands = supplier_dedup.suggest_similar(nama, no_hp, rows)
    for c in cands:
        c["pelanggan_id"] = c.pop("supplier_id")   # samakan penamaan sisi pelanggan
    return {"candidates": cands}


@api_router.get("/admin/suppliers/{supplier_id}/ringkasan")
async def supplier_ringkasan_data(supplier_id: str, pin: str = Query(...)):
    """Data buat halaman kartu Ringkasan Pembayaran (dirender Chromium headless
    jadi gambar). PIN dikirim lewat query karena yang manggil endpoint ini
    cuma browser headless internal (lihat supplier_ringkasan_image di bawah),
    bukan dari browser admin langsung -- makanya nggak lewat header X-Admin-Pin
    kayak endpoint admin lain."""
    expected = (os.environ.get("ADMIN_PIN") or "").strip()
    if not expected or pin.strip() != expected:
        raise HTTPException(401, "Invalid PIN")
    doc = await db.supplier_profiles.find_one({"id": supplier_id}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Supplier tidak ditemukan")
    jobs = [_supplier_job_totals(j) for j in (doc.get("jobs") or [])]
    doc["jobs"] = jobs
    doc["grand_total_harga"] = sum(j.get("total_harga") or 0 for j in jobs)
    doc["grand_total_terbayar"] = sum(j.get("total_terbayar") or 0 for j in jobs)
    doc["grand_sisa"] = sum(j.get("sisa") or 0 for j in jobs)
    return doc


@api_router.get("/admin/suppliers/{supplier_id}/ringkasan/image", dependencies=[Depends(require_admin_pin)])
async def supplier_ringkasan_image(supplier_id: str, x_admin_pin: str = Header(..., alias="X-Admin-Pin")):
    """Render kartu Ringkasan Pembayaran (frontend page) jadi PNG lewat Chromium
    headless -- sama seperti pola BASTK PDF, supaya hasilnya konsisten (bukan
    screenshot manual device driver) dan gampang dikirim ke WA/supplier."""
    doc = await db.supplier_profiles.find_one({"id": supplier_id}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Supplier tidak ditemukan")
    if not FRONTEND_URL:
        raise HTTPException(
            503,
            "FRONTEND_URL belum diset di backend. Set di Railway dashboard (backend "
            "service -> Variables) sebagai Reference Variable: "
            "FRONTEND_URL=https://${{<nama-service-frontend>.RAILWAY_PUBLIC_DOMAIN}}",
        )
    if _browser is None:
        raise HTTPException(503, "Generator gambar belum siap (Chromium gagal start saat startup).")

    page = await _browser.new_page(viewport={"width": 860, "height": 1200}, device_scale_factor=2)
    try:
        await page.goto(
            f"{FRONTEND_URL}/supplier-ringkasan/{supplier_id}?pin={x_admin_pin}",
            wait_until="networkidle", timeout=30_000,
        )
        await page.wait_for_selector('[data-testid="ringkasan-ready"]', timeout=15_000)
        await page.evaluate("document.fonts ? document.fonts.ready : Promise.resolve()")
        await page.wait_for_timeout(150)
        card = page.locator('[data-testid="ringkasan-card"]')
        img_bytes = await card.screenshot(type="png")
    except Exception as e:
        logger.error(f"[ringkasan] gagal render untuk supplier {supplier_id}: {e}")
        raise HTTPException(500, "Gagal membuat ringkasan, coba lagi.")
    finally:
        await page.close()

    fname = "".join(c for c in (doc.get("nama") or "supplier") if c.isalnum() or c in " -_").strip() or "supplier"
    return Response(
        content=img_bytes,
        media_type="image/png",
        headers={"Content-Disposition": f'attachment; filename="Ringkasan-{fname}.png"'},
    )


# ══════════════════════════════════════════════════════
# SELISIH HARGA SYSTEM (harga di-upping pas invoice — selisih antara
# Harga Deal & Harga Invoice punya PIC purchasing, ditransfer balik ke
# PIC itu). Dicari/dibuat per nama PIC (kayak Supplier), tapi dikelompokkan
# per Tagihan (No Invoice) -- lunas/belum-nya dihitung per Tagihan, bukan
# gabungan semua tagihan kayak grand total Supplier.
# ══════════════════════════════════════════════════════

def _gen_selisih_id() -> str:
    return uuid.uuid4().hex[:8]


def _selisih_item_totals(item: dict) -> dict:
    item = dict(item)
    item["selisih"] = (item.get("harga_invoice") or 0) - (item.get("harga_deal") or 0)
    return item


def _selisih_tagihan_totals(tagihan: dict) -> dict:
    """Hitung total_selisih (dari semua item), total_terbayar & sisa (dari
    payments) -- semuanya dihitung ulang tiap read, nggak disimpan."""
    tagihan = dict(tagihan)
    items = [_selisih_item_totals(i) for i in (tagihan.get("items") or [])]
    tagihan["items"] = items
    total_selisih = sum(i["selisih"] for i in items)
    terbayar = sum((p.get("amount") or 0) for p in (tagihan.get("payments") or []))
    tagihan["total_selisih"] = total_selisih
    tagihan["total_terbayar"] = terbayar
    tagihan["sisa"] = total_selisih - terbayar
    tagihan["lunas"] = len(items) > 0 and tagihan["sisa"] <= 0
    return tagihan


class SelisihCreateBody(BaseModel):
    nama: str      # nama PIC/orang purchasing
    no_hp: str = ""
    catatan: str = ""


class SelisihPatchBody(BaseModel):
    no_hp: Optional[str] = None
    catatan: Optional[str] = None


class SelisihTagihanBody(BaseModel):
    no_invoice: str = ""
    catatan: str = ""


class SelisihItemBody(BaseModel):
    vehicle_type: str = ""
    no_unit: str = ""       # no pol ATAU no rangka, satu field bebas isi
    asal_kota: str = ""
    tujuan_kota: str = ""
    harga_deal: int = 0
    harga_invoice: int = 0


@api_router.post("/admin/selisih", dependencies=[Depends(require_admin_pin)])
async def create_selisih_pic(body: SelisihCreateBody):
    """Create PIC baru, atau return yang udah ada (case-insensitive by nama)."""
    import re as _re
    nama = body.nama.strip()
    if not nama:
        raise HTTPException(400, "nama tidak boleh kosong")
    existing = await db.selisih_profiles.find_one(
        {"nama": _re.compile(r"^\s*" + _re.escape(nama) + r"\s*$", _re.IGNORECASE)},
        {"_id": 0},
    )
    if existing:
        return existing
    doc = {
        "id": _gen_selisih_id(),
        "nama": nama,
        "no_hp": body.no_hp.strip(),
        "catatan": body.catatan.strip(),
        "created_at": datetime.utcnow().isoformat(),
        "tagihan": [],
    }
    await db.selisih_profiles.insert_one(doc)
    doc.pop("_id", None)
    return doc


@api_router.get("/admin/selisih", dependencies=[Depends(require_admin_pin)])
async def list_selisih_pic(q: Optional[str] = None):
    import re as _re
    filt = {}
    if q:
        filt["nama"] = _re.compile(_re.escape(q.strip()), _re.IGNORECASE)
    items = []
    async for s in db.selisih_profiles.find(filt).sort("nama", 1):
        s.pop("_id", None)
        tagihan = [_selisih_tagihan_totals(t) for t in (s.get("tagihan") or [])]
        s["grand_total_selisih"] = sum(t["total_selisih"] for t in tagihan)
        s["grand_total_terbayar"] = sum(t["total_terbayar"] for t in tagihan)
        s["grand_sisa"] = sum(t["sisa"] for t in tagihan)
        s["jumlah_tagihan"] = len(tagihan)
        s.pop("tagihan", None)
        items.append(s)
    return {"count": len(items), "items": items}


@api_router.get("/admin/selisih/{pic_id}", dependencies=[Depends(require_admin_pin)])
async def get_selisih_pic(pic_id: str):
    doc = await db.selisih_profiles.find_one({"id": pic_id}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "PIC tidak ditemukan")
    tagihan = [_selisih_tagihan_totals(t) for t in (doc.get("tagihan") or [])]
    doc["tagihan"] = tagihan
    doc["grand_total_selisih"] = sum(t["total_selisih"] for t in tagihan)
    doc["grand_total_terbayar"] = sum(t["total_terbayar"] for t in tagihan)
    doc["grand_sisa"] = sum(t["sisa"] for t in tagihan)
    return doc


@api_router.patch("/admin/selisih/{pic_id}", dependencies=[Depends(require_admin_pin)])
async def patch_selisih_pic(pic_id: str, body: SelisihPatchBody):
    upd = {}
    if body.no_hp is not None: upd["no_hp"] = body.no_hp.strip()
    if body.catatan is not None: upd["catatan"] = body.catatan.strip()
    if not upd:
        raise HTTPException(400, "Tidak ada field yang diupdate")
    res = await db.selisih_profiles.update_one({"id": pic_id}, {"$set": upd})
    if res.matched_count == 0:
        raise HTTPException(404, "PIC tidak ditemukan")
    return {"ok": True}


@api_router.delete("/admin/selisih/{pic_id}", dependencies=[Depends(require_admin_pin)])
async def delete_selisih_pic(pic_id: str):
    result = await db.selisih_profiles.delete_one({"id": pic_id})
    if result.deleted_count == 0:
        raise HTTPException(404, "PIC tidak ditemukan")
    return {"ok": True}


@api_router.post("/admin/selisih/{pic_id}/tagihan", dependencies=[Depends(require_admin_pin)])
async def add_selisih_tagihan(pic_id: str, body: SelisihTagihanBody):
    """Tagihan = 1 No Invoice, isinya bisa beberapa unit/pengiriman (item).
    Lunas/belumnya dihitung per Tagihan ini, bukan gabungan semua tagihan."""
    doc = await db.selisih_profiles.find_one({"id": pic_id}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "PIC tidak ditemukan")
    tagihan = {
        "id": _gen_selisih_id(),
        "no_invoice": body.no_invoice.strip(),
        "catatan": body.catatan.strip(),
        "created_at": datetime.utcnow().isoformat(),
        "items": [],
        "payments": [],
    }
    await db.selisih_profiles.update_one({"id": pic_id}, {"$push": {"tagihan": tagihan}})
    return _selisih_tagihan_totals(tagihan)


@api_router.delete("/admin/selisih/{pic_id}/tagihan/{tagihan_id}", dependencies=[Depends(require_admin_pin)])
async def delete_selisih_tagihan(pic_id: str, tagihan_id: str):
    result = await db.selisih_profiles.update_one(
        {"id": pic_id}, {"$pull": {"tagihan": {"id": tagihan_id}}}
    )
    if result.modified_count == 0:
        raise HTTPException(404, "Tagihan tidak ditemukan")
    return {"ok": True}


@api_router.post("/admin/selisih/{pic_id}/tagihan/{tagihan_id}/items", dependencies=[Depends(require_admin_pin)])
async def add_selisih_item(pic_id: str, tagihan_id: str, body: SelisihItemBody):
    doc = await db.selisih_profiles.find_one({"id": pic_id}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "PIC tidak ditemukan")
    tagihan_list = doc.get("tagihan") or []
    idx = next((i for i, t in enumerate(tagihan_list) if t.get("id") == tagihan_id), None)
    if idx is None:
        raise HTTPException(404, "Tagihan tidak ditemukan")
    item = {
        "id": _gen_selisih_id(),
        "vehicle_type": body.vehicle_type.strip(),
        "no_unit": body.no_unit.strip().upper(),
        "asal_kota": body.asal_kota.strip(),
        "tujuan_kota": body.tujuan_kota.strip(),
        "harga_deal": body.harga_deal,
        "harga_invoice": body.harga_invoice,
    }
    tagihan_list[idx].setdefault("items", []).append(item)
    await db.selisih_profiles.update_one({"id": pic_id}, {"$set": {"tagihan": tagihan_list}})
    return _selisih_tagihan_totals(tagihan_list[idx])


@api_router.delete("/admin/selisih/{pic_id}/tagihan/{tagihan_id}/items/{item_id}", dependencies=[Depends(require_admin_pin)])
async def delete_selisih_item(pic_id: str, tagihan_id: str, item_id: str):
    doc = await db.selisih_profiles.find_one({"id": pic_id}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "PIC tidak ditemukan")
    tagihan_list = doc.get("tagihan") or []
    idx = next((i for i, t in enumerate(tagihan_list) if t.get("id") == tagihan_id), None)
    if idx is None:
        raise HTTPException(404, "Tagihan tidak ditemukan")
    before = len(tagihan_list[idx].get("items") or [])
    tagihan_list[idx]["items"] = [i for i in (tagihan_list[idx].get("items") or []) if i.get("id") != item_id]
    if len(tagihan_list[idx]["items"]) == before:
        raise HTTPException(404, "Unit tidak ditemukan")
    await db.selisih_profiles.update_one({"id": pic_id}, {"$set": {"tagihan": tagihan_list}})
    return _selisih_tagihan_totals(tagihan_list[idx])


@api_router.post("/admin/selisih/{pic_id}/tagihan/{tagihan_id}/payments", dependencies=[Depends(require_admin_pin)])
async def add_selisih_payment(
    pic_id: str, tagihan_id: str,
    amount: int = Form(...), catatan: str = Form(""),
    tanggal: Optional[str] = Form(None),
    bukti: Optional[UploadFile] = File(None),
):
    doc = await db.selisih_profiles.find_one({"id": pic_id}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "PIC tidak ditemukan")
    tagihan_list = doc.get("tagihan") or []
    idx = next((i for i, t in enumerate(tagihan_list) if t.get("id") == tagihan_id), None)
    if idx is None:
        raise HTTPException(404, "Tagihan tidak ditemukan")
    if amount <= 0:
        raise HTTPException(400, "amount harus lebih dari 0")

    bukti_url = None
    if bukti is not None and bukti.filename:
        bukti_url, _ = _save_upload_soft(pic_id, f"selisih/{tagihan_id}", bukti, ALLOWED_IMG | ALLOWED_DOC)

    tgl = (tanggal or "").strip()
    if not re.match(r"^\d{4}-\d{2}-\d{2}$", tgl):
        tgl = today_wib()

    payment = {
        "id": _gen_selisih_id(),
        "amount": amount,
        "catatan": catatan.strip(),
        "bukti_url": bukti_url,
        "tanggal": tgl,
    }
    tagihan_list[idx].setdefault("payments", []).append(payment)
    await db.selisih_profiles.update_one({"id": pic_id}, {"$set": {"tagihan": tagihan_list}})
    return _selisih_tagihan_totals(tagihan_list[idx])


@api_router.post("/admin/selisih/{pic_id}/pay-batch", dependencies=[Depends(require_admin_pin)])
async def selisih_pay_batch(
    pic_id: str,
    tagihan_ids: str = Form(...),        # id tagihan dipisah koma, urutan = urutan bayar
    amount: int = Form(...),
    tanggal: Optional[str] = Form(None),
    catatan: str = Form(""),
    bukti: Optional[UploadFile] = File(None),
):
    """Bayar beberapa tagihan selisih SATU PIC sekaligus dgn 1 nominal (kaya tools
    Supplier). Nominal didistribusi berurutan (waterfall): tiap tagihan dibayar
    min(sisa nominal, sisa tagihan) sampai nominal habis; tidak overpay. Bukti &
    tanggal sama dipakai utk semua cicilan (ditandai batch_id). Calculation selisih
    tidak berubah — cuma nambah record payment."""
    if amount <= 0:
        raise HTTPException(400, "Nominal harus lebih dari 0")
    ids = [x.strip() for x in (tagihan_ids or "").split(",") if x.strip()]
    if not ids:
        raise HTTPException(400, "Pilih minimal 1 tagihan")
    doc = await db.selisih_profiles.find_one({"id": pic_id}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "PIC tidak ditemukan")
    tagihan_list = doc.get("tagihan") or []

    tgl = (tanggal or "").strip()
    if not re.match(r"^\d{4}-\d{2}-\d{2}$", tgl):
        tgl = today_wib()

    bukti_url = None
    if bukti is not None and bukti.filename:
        bukti_url, _ = _save_upload_soft(pic_id, "selisih/batch", bukti, ALLOWED_IMG | ALLOWED_DOC)

    batch_id = _gen_selisih_id()
    remaining = int(amount)
    applied = []
    for tid in ids:
        if remaining <= 0:
            break
        idx = next((i for i, t in enumerate(tagihan_list) if t.get("id") == tid), None)
        if idx is None:
            continue
        sisa = _selisih_tagihan_totals(tagihan_list[idx]).get("sisa") or 0
        if sisa <= 0:
            continue
        pay_amt = min(remaining, sisa)
        payment = {
            "id": _gen_selisih_id(), "amount": int(pay_amt),
            "catatan": (catatan or "").strip()[:300], "bukti_url": bukti_url,
            "tanggal": tgl, "batch_id": batch_id, "source": "admin-batch",
        }
        tagihan_list[idx].setdefault("payments", []).append(payment)
        remaining -= pay_amt
        njt = _selisih_tagihan_totals(tagihan_list[idx])
        applied.append({
            "tagihan_id": tid, "no_invoice": tagihan_list[idx].get("no_invoice") or "",
            "dibayar": int(pay_amt), "sisa": njt.get("sisa") or 0,
            "lunas": (njt.get("sisa") or 0) <= 0,
        })
    if not applied:
        raise HTTPException(400, "Tidak ada tagihan yang bisa dibayar (mungkin sudah lunas)")
    await db.selisih_profiles.update_one({"id": pic_id}, {"$set": {"tagihan": tagihan_list}})
    return {
        "ok": True, "pic_id": pic_id, "batch_id": batch_id,
        "total_dibayar": int(amount) - remaining, "sisa_nominal": remaining, "applied": applied,
    }


@api_router.delete("/admin/selisih/{pic_id}/tagihan/{tagihan_id}/payments/{payment_id}", dependencies=[Depends(require_admin_pin)])
async def delete_selisih_payment(pic_id: str, tagihan_id: str, payment_id: str):
    doc = await db.selisih_profiles.find_one({"id": pic_id}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "PIC tidak ditemukan")
    tagihan_list = doc.get("tagihan") or []
    idx = next((i for i, t in enumerate(tagihan_list) if t.get("id") == tagihan_id), None)
    if idx is None:
        raise HTTPException(404, "Tagihan tidak ditemukan")
    before = len(tagihan_list[idx].get("payments") or [])
    tagihan_list[idx]["payments"] = [p for p in (tagihan_list[idx].get("payments") or []) if p.get("id") != payment_id]
    if len(tagihan_list[idx]["payments"]) == before:
        raise HTTPException(404, "Pembayaran tidak ditemukan")
    await db.selisih_profiles.update_one({"id": pic_id}, {"$set": {"tagihan": tagihan_list}})
    return _selisih_tagihan_totals(tagihan_list[idx])


@api_router.get("/admin/selisih/{pic_id}/ringkasan")
async def selisih_ringkasan_data(pic_id: str, pin: str = Query("")):
    """Data buat kartu Ringkasan Selisih Harga (dirender Chromium headless jadi
    gambar/PDF). PIN lewat query karena cuma dipanggil browser headless internal,
    sama polanya kayak supplier_ringkasan_data. Mode admin TERBUKA (tanpa ADMIN_PIN/ADMIN_LOCK):
    sama seperti endpoint /admin/* lain, tidak minta PIN — sebelumnya selalu 401 sehingga
    Download Ringkasan gagal di mode terbuka."""
    expected = (os.environ.get("ADMIN_PIN") or "").strip()
    if not _admin_is_open() and (not expected or (pin or "").strip() != expected):
        raise HTTPException(401, "Invalid PIN")
    doc = await db.selisih_profiles.find_one({"id": pic_id}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "PIC tidak ditemukan")
    tagihan = [_selisih_tagihan_totals(t) for t in (doc.get("tagihan") or [])]
    doc["tagihan"] = tagihan
    doc["grand_total_selisih"] = sum(t["total_selisih"] for t in tagihan)
    doc["grand_total_terbayar"] = sum(t["total_terbayar"] for t in tagihan)
    doc["grand_sisa"] = sum(t["sisa"] for t in tagihan)
    return doc


@api_router.get("/admin/selisih/{pic_id}/ringkasan/image", dependencies=[Depends(require_admin_pin)])
async def selisih_ringkasan_image(pic_id: str, x_admin_pin: str = Header("", alias="X-Admin-Pin")):
    """Render kartu Ringkasan Selisih Harga jadi PNG lewat Chromium headless --
    sama pola kayak supplier_ringkasan_image."""
    doc = await db.selisih_profiles.find_one({"id": pic_id}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "PIC tidak ditemukan")
    if not FRONTEND_URL:
        raise HTTPException(
            503,
            "FRONTEND_URL belum diset di backend. Set di Railway dashboard (backend "
            "service -> Variables) sebagai Reference Variable: "
            "FRONTEND_URL=https://${{<nama-service-frontend>.RAILWAY_PUBLIC_DOMAIN}}",
        )
    if _browser is None:
        raise HTTPException(503, "Generator gambar belum siap (Chromium gagal start saat startup).")

    page = await _browser.new_page(viewport={"width": 860, "height": 1200}, device_scale_factor=2)
    try:
        await page.goto(
            f"{FRONTEND_URL}/selisih-ringkasan/{pic_id}?pin={x_admin_pin}",
            wait_until="networkidle", timeout=30_000,
        )
        await page.wait_for_selector('[data-testid="ringkasan-ready"]', timeout=15_000)
        await page.evaluate("document.fonts ? document.fonts.ready : Promise.resolve()")
        await page.wait_for_timeout(150)
        card = page.locator('[data-testid="ringkasan-card"]')
        img_bytes = await card.screenshot(type="png")
    except Exception as e:
        logger.error(f"[ringkasan] gagal render untuk PIC {pic_id}: {e}")
        raise HTTPException(500, "Gagal membuat ringkasan, coba lagi.")
    finally:
        await page.close()

    fname = "".join(c for c in (doc.get("nama") or "pic") if c.isalnum() or c in " -_").strip() or "pic"
    return Response(
        content=img_bytes,
        media_type="image/png",
        headers={"Content-Disposition": f'attachment; filename="Ringkasan-Selisih-{fname}.png"'},
    )


@api_router.get("/admin/selisih/{pic_id}/ringkasan/pdf", dependencies=[Depends(require_admin_pin)])
async def selisih_ringkasan_pdf(pic_id: str, x_admin_pin: str = Header("", alias="X-Admin-Pin")):
    """Render Ringkasan Selisih Harga jadi PDF A4 (paginasi rapi, teks vektor) --
    kaya laporan lain (Penawaran/Supplier), bukan PNG panjang."""
    doc = await db.selisih_profiles.find_one({"id": pic_id}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "PIC tidak ditemukan")
    if not FRONTEND_URL:
        raise HTTPException(503, "FRONTEND_URL belum diset di backend (Railway -> Variables).")
    if _browser is None:
        raise HTTPException(503, "Generator PDF belum siap (Chromium gagal start saat startup).")

    page = await _browser.new_page()
    try:
        await page.goto(
            f"{FRONTEND_URL}/selisih-ringkasan/{pic_id}?pin={x_admin_pin}",
            wait_until="networkidle", timeout=30_000,
        )
        await page.wait_for_selector('[data-testid="ringkasan-ready"]', timeout=15_000)
        await page.evaluate("document.fonts ? document.fonts.ready : Promise.resolve()")
        await page.emulate_media(media="print")
        await page.wait_for_timeout(200)
        pdf_bytes = await page.pdf(
            format="A4",
            print_background=True,
            prefer_css_page_size=True,   # margin mengikuti @page dokumen (10mm 12mm)
        )
    except Exception as e:
        logger.error(f"[selisih-pdf] gagal render PDF untuk PIC {pic_id}: {e}")
        raise HTTPException(500, "Gagal membuat PDF, coba lagi.")
    finally:
        await page.close()

    fname = "".join(c for c in (doc.get("nama") or "pic") if c.isalnum() or c in " -_").strip() or "pic"
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="Ringkasan-Selisih-{fname}.pdf"'},
    )


# ══════════════════════════════════════════════════════
# KOMPENSASI HUTANG PIUTANG SYSTEM (netting utang-piutang 2 arah antara kita
# & 1 rekanan -- misal saling kirim unit/invoice, lalu diselisihkan jadi 1
# angka "sisa kewajiban", kayak surat pengajuan kompensasi hutang piutang.
# Beda sama Supplier (yg cuma 1 arah: kita berutang ke supplier) -- di sini
# dicatat 2 rincian: kewajiban KITA ke rekanan, & kewajiban REKANAN ke kita,
# lalu di-net.
# ══════════════════════════════════════════════════════

def _gen_kompensasi_id() -> str:
    return uuid.uuid4().hex[:8]


def _kompensasi_totals(doc: dict) -> dict:
    """Hitung total_kita (kewajiban kita ke rekanan), total_mereka (kewajiban
    rekanan ke kita), dikurangi pembayaran yang udah tercatat di masing-masing
    arah, lalu sisa (net, positif = rekanan masih berkewajiban ke kita) --
    dihitung ulang tiap read, nggak disimpan."""
    doc = dict(doc)
    items = doc.get("items") or []
    payments = doc.get("payments") or []
    total_kita = sum((i.get("nilai") or 0) for i in items if i.get("arah") == "kita_ke_mereka")
    total_mereka = sum((i.get("nilai") or 0) for i in items if i.get("arah") == "mereka_ke_kita")
    dibayar_kita = sum((p.get("jumlah") or 0) for p in payments if p.get("arah") == "kita_bayar_mereka")
    dibayar_mereka = sum((p.get("jumlah") or 0) for p in payments if p.get("arah") == "mereka_bayar_kita")
    outstanding_kita = total_kita - dibayar_kita
    outstanding_mereka = total_mereka - dibayar_mereka
    doc["total_kita"] = total_kita
    doc["total_mereka"] = total_mereka
    doc["dibayar_kita"] = dibayar_kita
    doc["dibayar_mereka"] = dibayar_mereka
    doc["outstanding_kita"] = outstanding_kita
    doc["outstanding_mereka"] = outstanding_mereka
    doc["sisa"] = outstanding_mereka - outstanding_kita
    return doc


def _kompensasi_view(doc: dict) -> dict:
    """_kompensasi_totals + pengelompokan per tagihan (No. Invoice) untuk halaman Kompensasi.
    Rincian lama (tanpa tagihan) dikelompokkan virtual per Keterangan; data tidak diubah."""
    out = _kompensasi_totals(doc)
    out["tagihan_grup"] = kompensasi_tagihan.kelompokkan(out)
    return out


class KompensasiCreateBody(BaseModel):
    nama: str      # nama rekanan/pihak
    no_hp: str = ""
    catatan: str = ""


class KompensasiPatchBody(BaseModel):
    no_hp: Optional[str] = None
    catatan: Optional[str] = None


@api_router.post("/admin/kompensasi", dependencies=[Depends(require_admin_pin)])
async def create_kompensasi_pihak(body: KompensasiCreateBody):
    """Create rekanan baru, atau return yang udah ada (case-insensitive by nama)."""
    import re as _re
    nama = body.nama.strip()
    if not nama:
        raise HTTPException(400, "nama tidak boleh kosong")
    existing = await db.kompensasi_profiles.find_one(
        {"nama": _re.compile(r"^\s*" + _re.escape(nama) + r"\s*$", _re.IGNORECASE)},
        {"_id": 0},
    )
    if existing:
        return existing
    doc = {
        "id": _gen_kompensasi_id(),
        "nama": nama,
        "no_hp": body.no_hp.strip(),
        "catatan": body.catatan.strip(),
        "created_at": datetime.utcnow().isoformat(),
        "items": [],
    }
    await db.kompensasi_profiles.insert_one(doc)
    doc.pop("_id", None)
    return doc


@api_router.get("/admin/kompensasi", dependencies=[Depends(require_admin_pin)])
async def list_kompensasi_pihak(q: Optional[str] = None):
    import re as _re
    filt = {}
    if q:
        filt["nama"] = _re.compile(_re.escape(q.strip()), _re.IGNORECASE)
    items = []
    async for s in db.kompensasi_profiles.find(filt).sort("nama", 1):
        s.pop("_id", None)
        s = _kompensasi_totals(s)
        s["jumlah_item"] = len(s.get("items") or [])
        s.pop("items", None)
        items.append(s)
    return {"count": len(items), "items": items}


@api_router.get("/admin/kompensasi/{pihak_id}", dependencies=[Depends(require_admin_pin)])
async def get_kompensasi_pihak(pihak_id: str):
    doc = await db.kompensasi_profiles.find_one({"id": pihak_id}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Rekanan tidak ditemukan")
    return _kompensasi_view(doc)


@api_router.patch("/admin/kompensasi/{pihak_id}", dependencies=[Depends(require_admin_pin)])
async def patch_kompensasi_pihak(pihak_id: str, body: KompensasiPatchBody):
    upd = {}
    if body.no_hp is not None: upd["no_hp"] = body.no_hp.strip()
    if body.catatan is not None: upd["catatan"] = body.catatan.strip()
    if not upd:
        raise HTTPException(400, "Tidak ada field yang diupdate")
    res = await db.kompensasi_profiles.update_one({"id": pihak_id}, {"$set": upd})
    if res.matched_count == 0:
        raise HTTPException(404, "Rekanan tidak ditemukan")
    return {"ok": True}


@api_router.delete("/admin/kompensasi/{pihak_id}", dependencies=[Depends(require_admin_pin)])
async def delete_kompensasi_pihak(pihak_id: str):
    result = await db.kompensasi_profiles.delete_one({"id": pihak_id})
    if result.deleted_count == 0:
        raise HTTPException(404, "Rekanan tidak ditemukan")
    return {"ok": True}


class KompTagihanBody(BaseModel):
    no_invoice: str
    catatan: str = ""


@api_router.post("/admin/kompensasi/{pihak_id}/tagihan", dependencies=[Depends(require_admin_pin)])
async def add_kompensasi_tagihan(pihak_id: str, body: KompTagihanBody):
    """Tagihan baru (No. Invoice diketik manual) yang menampung unit/rincian — sama seperti tab Selisih Harga."""
    no = " ".join((body.no_invoice or "").split())[:80]
    if not no:
        raise HTTPException(400, "No. Invoice wajib diisi")
    doc = await db.kompensasi_profiles.find_one({"id": pihak_id}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Rekanan tidak ditemukan")
    if any(kompensasi_tagihan.norm_ket(t.get("no_invoice")) == kompensasi_tagihan.norm_ket(no) for t in (doc.get("tagihan") or [])):
        raise HTTPException(400, "No. Invoice itu sudah ada di supplier ini")
    t = {"id": _gen_kompensasi_id(), "no_invoice": no, "catatan": (body.catatan or "").strip()[:200],
         "created_at": datetime.utcnow().isoformat()}
    await db.kompensasi_profiles.update_one({"id": pihak_id}, {"$push": {"tagihan": t}})
    updated = await db.kompensasi_profiles.find_one({"id": pihak_id}, {"_id": 0})
    return _kompensasi_view(updated)


@api_router.delete("/admin/kompensasi/{pihak_id}/tagihan/{tagihan_id}", dependencies=[Depends(require_admin_pin)])
async def delete_kompensasi_tagihan(pihak_id: str, tagihan_id: str):
    """Hapus tagihan beserta unit/rincian di dalamnya (konfirmasi di UI). Rincian lama (tanpa tagihan) tidak terpengaruh."""
    doc = await db.kompensasi_profiles.find_one({"id": pihak_id}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Rekanan tidak ditemukan")
    if not any(t.get("id") == tagihan_id for t in (doc.get("tagihan") or [])):
        raise HTTPException(404, "Tagihan tidak ditemukan")
    await db.kompensasi_profiles.update_one(
        {"id": pihak_id}, {"$pull": {"tagihan": {"id": tagihan_id}, "items": {"tagihan_id": tagihan_id}}})
    updated = await db.kompensasi_profiles.find_one({"id": pihak_id}, {"_id": 0})
    return _kompensasi_view(updated)


@api_router.post("/admin/kompensasi/{pihak_id}/items", dependencies=[Depends(require_admin_pin)])
async def add_kompensasi_item(
    pihak_id: str,
    arah: str = Form(...),   # "kita_ke_mereka" | "mereka_ke_kita"
    tanggal: Optional[str] = Form(None),
    keterangan: str = Form(""),
    vehicle_type: str = Form(""),
    no_unit: str = Form(""),
    asal_kota: str = Form(""),
    tujuan_kota: str = Form(""),
    nilai: int = Form(...),
    catatan: str = Form(""),
    tagihan_id: str = Form(""),
    bukti: Optional[UploadFile] = File(None),
):
    """1 baris rincian kompensasi -- 'kita_ke_mereka' = unit/kewajiban yang kita
    kirim/tanggung ke rekanan, 'mereka_ke_kita' = sebaliknya. Sisa dihitung
    otomatis dari selisih total kedua arah."""
    if arah not in ("kita_ke_mereka", "mereka_ke_kita"):
        raise HTTPException(400, "arah harus 'kita_ke_mereka' atau 'mereka_ke_kita'")
    if nilai <= 0:
        raise HTTPException(400, "nilai harus lebih dari 0")
    doc = await db.kompensasi_profiles.find_one({"id": pihak_id}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Rekanan tidak ditemukan")
    tagihan_id = (tagihan_id or "").strip()
    if tagihan_id and not any(t.get("id") == tagihan_id for t in (doc.get("tagihan") or [])):
        raise HTTPException(400, "Tagihan tidak ditemukan")

    bukti_url = None
    if bukti is not None and bukti.filename:
        bukti_url, _ = _save_upload_soft(pihak_id, "kompensasi", bukti, ALLOWED_IMG | ALLOWED_DOC)

    tgl = (tanggal or "").strip()
    if not re.match(r"^\d{4}-\d{2}-\d{2}$", tgl):
        tgl = today_wib()

    item = {
        "id": _gen_kompensasi_id(),
        "arah": arah,
        "tanggal": tgl,
        "keterangan": keterangan.strip(),
        "vehicle_type": vehicle_type.strip(),
        "no_unit": no_unit.strip().upper(),
        "asal_kota": asal_kota.strip(),
        "tujuan_kota": tujuan_kota.strip(),
        "nilai": nilai,
        "catatan": catatan.strip(),
        "bukti_url": bukti_url,
    }
    if tagihan_id:
        item["tagihan_id"] = tagihan_id
    await db.kompensasi_profiles.update_one({"id": pihak_id}, {"$push": {"items": item}})
    updated = await db.kompensasi_profiles.find_one({"id": pihak_id}, {"_id": 0})
    return _kompensasi_view(updated)


@api_router.delete("/admin/kompensasi/{pihak_id}/items/{item_id}", dependencies=[Depends(require_admin_pin)])
async def delete_kompensasi_item(pihak_id: str, item_id: str):
    result = await db.kompensasi_profiles.update_one(
        {"id": pihak_id}, {"$pull": {"items": {"id": item_id}}}
    )
    if result.modified_count == 0:
        raise HTTPException(404, "Item tidak ditemukan")
    updated = await db.kompensasi_profiles.find_one({"id": pihak_id}, {"_id": 0})
    return _kompensasi_view(updated)


@api_router.post("/admin/kompensasi/{pihak_id}/payments", dependencies=[Depends(require_admin_pin)])
async def add_kompensasi_payment(
    pihak_id: str,
    arah: str = Form(...),   # "kita_bayar_mereka" | "mereka_bayar_kita"
    jumlah: int = Form(...),
    tanggal: Optional[str] = Form(None),
    catatan: str = Form(""),
    bukti: Optional[UploadFile] = File(None),
):
    """Catat pembayaran nyata (transfer) yang melunasi sebagian/semua sisa
    kewajiban di satu arah -- beda sama 'items' (yang mencatat rincian
    kewajiban/invoice), payment ini mengurangi outstanding di arah tsb."""
    if arah not in ("kita_bayar_mereka", "mereka_bayar_kita"):
        raise HTTPException(400, "arah harus 'kita_bayar_mereka' atau 'mereka_bayar_kita'")
    if jumlah <= 0:
        raise HTTPException(400, "jumlah harus lebih dari 0")
    doc = await db.kompensasi_profiles.find_one({"id": pihak_id}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Rekanan tidak ditemukan")

    bukti_url = None
    if bukti is not None and bukti.filename:
        bukti_url, _ = _save_upload_soft(pihak_id, "kompensasi-payment", bukti, ALLOWED_IMG | ALLOWED_DOC)

    tgl = (tanggal or "").strip()
    if not re.match(r"^\d{4}-\d{2}-\d{2}$", tgl):
        tgl = today_wib()

    payment = {
        "id": _gen_kompensasi_id(),
        "arah": arah,
        "jumlah": jumlah,
        "tanggal": tgl,
        "catatan": catatan.strip(),
        "bukti_url": bukti_url,
        "created_at": datetime.utcnow().isoformat(),
    }
    await db.kompensasi_profiles.update_one({"id": pihak_id}, {"$push": {"payments": payment}})
    updated = await db.kompensasi_profiles.find_one({"id": pihak_id}, {"_id": 0})
    return _kompensasi_view(updated)


@api_router.delete("/admin/kompensasi/{pihak_id}/payments/{payment_id}", dependencies=[Depends(require_admin_pin)])
async def delete_kompensasi_payment(pihak_id: str, payment_id: str):
    result = await db.kompensasi_profiles.update_one(
        {"id": pihak_id}, {"$pull": {"payments": {"id": payment_id}}}
    )
    if result.modified_count == 0:
        raise HTTPException(404, "Pembayaran tidak ditemukan")
    updated = await db.kompensasi_profiles.find_one({"id": pihak_id}, {"_id": 0})
    return _kompensasi_view(updated)


@api_router.get("/admin/kompensasi/{pihak_id}/ringkasan")
async def kompensasi_ringkasan_data(pihak_id: str, pin: str = Query(...)):
    """Data buat kartu Ringkasan Kompensasi (dirender Chromium headless jadi
    gambar). PIN lewat query karena cuma dipanggil browser headless internal,
    sama polanya kayak supplier/selisih ringkasan."""
    expected = (os.environ.get("ADMIN_PIN") or "").strip()
    if not expected or pin.strip() != expected:
        raise HTTPException(401, "Invalid PIN")
    doc = await db.kompensasi_profiles.find_one({"id": pihak_id}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Rekanan tidak ditemukan")
    return _kompensasi_view(doc)


@api_router.get("/admin/kompensasi/{pihak_id}/ringkasan/image", dependencies=[Depends(require_admin_pin)])
async def kompensasi_ringkasan_image(pihak_id: str, x_admin_pin: str = Header(..., alias="X-Admin-Pin")):
    """Render kartu Ringkasan Kompensasi jadi PNG lewat Chromium headless --
    sama pola kayak supplier/selisih ringkasan image."""
    doc = await db.kompensasi_profiles.find_one({"id": pihak_id}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Rekanan tidak ditemukan")
    if not FRONTEND_URL:
        raise HTTPException(
            503,
            "FRONTEND_URL belum diset di backend. Set di Railway dashboard (backend "
            "service -> Variables) sebagai Reference Variable: "
            "FRONTEND_URL=https://${{<nama-service-frontend>.RAILWAY_PUBLIC_DOMAIN}}",
        )
    if _browser is None:
        raise HTTPException(503, "Generator gambar belum siap (Chromium gagal start saat startup).")

    page = await _browser.new_page(viewport={"width": 860, "height": 1200}, device_scale_factor=2)
    try:
        await page.goto(
            f"{FRONTEND_URL}/kompensasi-ringkasan/{pihak_id}?pin={x_admin_pin}",
            wait_until="networkidle", timeout=30_000,
        )
        await page.wait_for_selector('[data-testid="ringkasan-ready"]', timeout=15_000)
        await page.evaluate("document.fonts ? document.fonts.ready : Promise.resolve()")
        await page.wait_for_timeout(150)
        card = page.locator('[data-testid="ringkasan-card"]')
        img_bytes = await card.screenshot(type="png")
    except Exception as e:
        logger.error(f"[ringkasan] gagal render kompensasi untuk {pihak_id}: {e}")
        raise HTTPException(500, "Gagal membuat ringkasan, coba lagi.")
    finally:
        await page.close()

    fname = "".join(c for c in (doc.get("nama") or "rekanan") if c.isalnum() or c in " -_").strip() or "rekanan"
    return Response(
        content=img_bytes,
        media_type="image/png",
        headers={"Content-Disposition": f'attachment; filename="Ringkasan-Kompensasi-{fname}.png"'},
    )


# ---------- Akun pengguna (Tahap 1) ----------
# Pengelolaan akun: Pemilik (login akun) ATAU PIN admin yang sudah ada. PIN tetap jalur darurat.
async def require_users_admin(
    request: Request,
    x_admin_pin: Optional[str] = Header(default=None, alias="X-Admin-Pin"),
    authorization: Optional[str] = Header(default=None, alias="Authorization"),
):
    r = await _resolve_admin(request, x_admin_pin, authorization)
    return r["user"]["email"] if r["user"] else "pin-admin"


def _uerr(e: Exception):
    if isinstance(e, LookupError):
        return HTTPException(404, str(e))
    if isinstance(e, PermissionError):
        return HTTPException(403, str(e))
    return HTTPException(400, str(e))


class EnforceBody(BaseModel):
    enabled: bool


@api_router.get("/admin/users/enforce")
async def admin_users_enforce_get(_by: str = Depends(require_users_admin)):
    return {"enabled": await app_users.get_enforce(db, fresh=True)}


@api_router.put("/admin/users/enforce")
async def admin_users_enforce_put(
    body: EnforceBody,
    request: Request,
    authorization: Optional[str] = Header(default=None, alias="Authorization"),
    _by: str = Depends(require_users_admin),
):
    """Nyalakan hanya oleh Pemilik yang sedang masuk dengan akun (supaya pasti bisa masuk lagi).
    Mematikan boleh lewat PIN admin juga (jalur darurat)."""
    if body.enabled:
        u = None
        if authorization and authorization.lower().startswith("bearer "):
            u = await app_users.verify_token(db, authorization[7:].strip())
        if not u or u.get("role") != "pemilik":
            raise HTTPException(403, "Masuk dulu sebagai Pemilik dengan akun (halaman Masuk) untuk menyalakan ini")
    return {"enabled": await app_users.set_enforce(db, body.enabled)}


class LoginBody(BaseModel):
    email: str
    password: str


class AcceptInviteBody(BaseModel):
    token: str
    password: str
    nama: Optional[str] = ""


class InviteBody(BaseModel):
    email: str
    nama: Optional[str] = ""
    role: str
    access_days: Optional[int] = None


class UserPatchBody(BaseModel):
    nama: Optional[str] = None
    role: Optional[str] = None
    status: Optional[str] = None
    access_days: Optional[int] = None
    clear_access: Optional[bool] = False


class DocDupBody(BaseModel):
    no_dokumen: str
    keep_id: Optional[str] = None
    dry_run: bool = True


@api_router.get("/admin/doc-duplikat", dependencies=[Depends(require_admin_pin)])
async def admin_doc_duplikat_list():
    """Nomor faktur yang tersimpan lebih dari sekali (keuangan)."""
    return {"groups": await doc_duplikat.list_dups(db)}


@api_router.post("/admin/doc-duplikat/bereskan", dependencies=[Depends(require_admin_pin)])
async def admin_doc_duplikat_bereskan(body: DocDupBody):
    """Pratinjau (dry_run=true, default) atau rapikan 1 nomor dobel: pertahankan 1, pindahkan sisanya ke cadangan."""
    try:
        return await doc_duplikat.bereskan(db, body.no_dokumen, body.keep_id, body.dry_run)
    except LookupError as e:
        raise HTTPException(404, str(e))
    except ValueError as e:
        raise HTTPException(400, str(e))


class UnitDobelBody(BaseModel):
    keep_id: str
    ids: List[str]


class PulihkanBody(BaseModel):
    id: str


async def _unit_dobel(aksi):
    try:
        return await aksi
    except LookupError as e:
        raise HTTPException(404, str(e))
    except ValueError as e:
        raise HTTPException(400, str(e))


@api_router.get("/admin/doc-duplikat/unit", dependencies=[Depends(require_admin_pin)])
async def admin_unit_dobel():
    """Unit yang sama tertagih di beberapa invoice pelanggan yang sama, walau nomornya beda."""
    return {"groups": await unit_dobel.daftar(db)}


@api_router.post("/admin/doc-duplikat/unit/arsipkan", dependencies=[Depends(require_admin_pin)])
async def admin_unit_dobel_arsipkan(body: UnitDobelBody):
    return await _unit_dobel(unit_dobel.arsipkan(db, body.keep_id, body.ids))


@api_router.get("/admin/doc-duplikat/arsip", dependencies=[Depends(require_admin_pin)])
async def admin_arsip_dokumen():
    return {"items": await unit_dobel.arsip(db)}


@api_router.post("/admin/doc-duplikat/pulihkan", dependencies=[Depends(require_admin_pin)])
async def admin_pulihkan_dokumen(body: PulihkanBody):
    return await _unit_dobel(unit_dobel.pulihkan(db, body.id))


class NamaKembarBody(BaseModel):
    key: str
    nama_resmi: str
    dry_run: bool = True
    jenis: str = "pelanggan"


class NamaKembarSemuaBody(BaseModel):
    dry_run: bool = True
    jenis: str = "pelanggan"


@api_router.get("/admin/nama-kembar")
async def admin_nama_kembar_list(jenis: str = "pelanggan", _by: str = Depends(require_users_admin)):
    """Kelompok nama pelanggan/supplier yang dobel (beda titik/koma/spasi/huruf besar). Hanya Pemilik."""
    try:
        return {"jenis": jenis, "groups": await nama_kembar.list_groups(db, jenis)}
    except ValueError as e:
        raise HTTPException(400, str(e))


@api_router.post("/admin/nama-kembar/gabung")
async def admin_nama_kembar_gabung(body: NamaKembarBody, by: str = Depends(require_users_admin)):
    """Pratinjau (dry_run=true, default) atau terapkan penggabungan 1 kelompok. Hanya Pemilik."""
    try:
        return await nama_kembar.merge_group(db, body.key, body.nama_resmi, dry_run=body.dry_run, by=by or "pemilik", jenis=body.jenis)
    except LookupError as e:
        raise HTTPException(404, str(e))
    except ValueError as e:
        raise HTTPException(400, str(e))


@api_router.post("/admin/nama-kembar/gabung-semua")
async def admin_nama_kembar_gabung_semua(body: NamaKembarSemuaBody, by: str = Depends(require_users_admin)):
    """Pratinjau (dry_run=true, default) atau terapkan SEMUA kelompok sekaligus dengan nama resmi saran. Hanya Pemilik."""
    try:
        return await nama_kembar.merge_all(db, body.jenis, dry_run=body.dry_run, by=by or "pemilik")
    except ValueError as e:
        raise HTTPException(400, str(e))


@api_router.post("/auth/login")
async def auth_login(body: LoginBody):
    try:
        u, token = await app_users.login(db, body.email, body.password)
    except (ValueError, PermissionError) as e:
        raise HTTPException(401 if isinstance(e, ValueError) else 403, str(e))
    return {"token": token, "user": app_users.public_user(u)}


@api_router.get("/auth/me")
async def auth_me(authorization: Optional[str] = Header(default=None, alias="Authorization")):
    if not (authorization and authorization.lower().startswith("bearer ")):
        raise HTTPException(401, "Belum masuk")
    u = await app_users.verify_token(db, authorization[7:].strip())
    if not u:
        raise HTTPException(401, "Sesi habis, silakan masuk lagi")
    return {"user": app_users.public_user(u)}


@api_router.get("/auth/invite/{token}")
async def auth_invite_info(token: str):
    info = await app_users.invite_info(db, token)
    if not info:
        raise HTTPException(404, "Link undangan tidak valid atau sudah kedaluwarsa")
    return info


@api_router.post("/auth/accept-invite")
async def auth_accept_invite(body: AcceptInviteBody):
    try:
        u = await app_users.accept_invite(db, body.token, body.password, body.nama or "")
    except (LookupError, ValueError) as e:
        raise _uerr(e)
    return {"token": await app_users.issue_token(db, u), "user": app_users.public_user(u)}


@api_router.get("/admin/users")
async def admin_users_list(_by: str = Depends(require_users_admin)):
    return {"items": await app_users.list_users(db), "roles": app_users.ROLES, "invitable": list(app_users.INVITABLE)}


@api_router.post("/admin/users/invite")
async def admin_users_invite(body: InviteBody, by: str = Depends(require_users_admin)):
    try:
        user, token = await app_users.invite(db, body.email, body.nama or "", body.role, body.access_days, by)
    except ValueError as e:
        raise _uerr(e)
    return {"user": user, "invite_path": f"/undangan/{token}", "expires_days": app_users.INVITE_DAYS}


@api_router.post("/admin/users/{user_id}/invite-link")
async def admin_users_reinvite(user_id: str, _by: str = Depends(require_users_admin)):
    try:
        token = await app_users.reinvite(db, user_id)
    except (LookupError, ValueError) as e:
        raise _uerr(e)
    return {"invite_path": f"/undangan/{token}", "expires_days": app_users.INVITE_DAYS}


@api_router.patch("/admin/users/{user_id}")
async def admin_users_patch(user_id: str, body: UserPatchBody, _by: str = Depends(require_users_admin)):
    try:
        acc = None if body.clear_access else (body.access_days if body.access_days is not None else "__keep__")
        user = await app_users.update_user(db, user_id, role=body.role, nama=body.nama, status=body.status, access_days=acc)
    except (LookupError, ValueError) as e:
        raise _uerr(e)
    return {"user": user}


@api_router.delete("/admin/users/{user_id}")
async def admin_users_delete(user_id: str, _by: str = Depends(require_users_admin)):
    try:
        return await app_users.delete_user(db, user_id)
    except (LookupError, ValueError) as e:
        raise _uerr(e)



# ══════════════════════════════════════════════════════
# KPI & POIN ADMIN OPERASIONAL 2 · RIWAYAT AKTIVITAS · CHECKPOINT MANUAL
# ══════════════════════════════════════════════════════
async def _kpi_caller(request: Request, x_admin_pin, authorization):
    r = await _resolve_admin(request, x_admin_pin, authorization)
    return r.get("user")


def _kpi_week(minggu: Optional[str]):
    if minggu:
        try:
            return kpi.week_from_key(minggu)
        except Exception:
            raise HTTPException(400, "Format minggu salah (YYYY-MM-DD)")
    return kpi.week_start(datetime.now(timezone.utc))


@api_router.get("/admin/aktivitas")
async def get_aktivitas(
    request: Request, user_id: Optional[str] = Query(None), limit: int = Query(100), sebelum: Optional[str] = Query(None),
    x_admin_pin: Optional[str] = Header(default=None, alias="X-Admin-Pin"),
    authorization: Optional[str] = Header(default=None, alias="Authorization"),
):
    """Riwayat aktivitas. Akun biasa hanya melihat miliknya; Pemilik/PIN melihat semua (atau filter user_id)."""
    u = await _kpi_caller(request, x_admin_pin, authorization)
    uid = u.get("user_id") if (u and u.get("role") != "pemilik") else (user_id or None)
    return {"items": await aktivitas.daftar(db, uid, limit, sebelum)}


@api_router.get("/admin/tugas-saya")
async def get_tugas_saya(
    request: Request, user_id: Optional[str] = Query(None),
    x_admin_pin: Optional[str] = Header(default=None, alias="X-Admin-Pin"),
    authorization: Optional[str] = Header(default=None, alias="Authorization"),
):
    u = await _kpi_caller(request, x_admin_pin, authorization)
    target = u if (u and u.get("role") != "pemilik") else None
    if target is None:
        if not user_id:
            raise HTTPException(400, "user_id wajib untuk Pemilik/PIN")
        target = await db.app_users.find_one({"user_id": user_id}, {"_id": 0})
        if not target:
            raise HTTPException(404, "Akun tidak ditemukan")
    return {"items": await kpi.tugas_saya(db, target, today_wib())}


@api_router.get("/admin/kpi/saya")
async def get_kpi_saya(
    request: Request, minggu: Optional[str] = Query(None), user_id: Optional[str] = Query(None),
    x_admin_pin: Optional[str] = Header(default=None, alias="X-Admin-Pin"),
    authorization: Optional[str] = Header(default=None, alias="Authorization"),
):
    u = await _kpi_caller(request, x_admin_pin, authorization)
    uid = u.get("user_id") if (u and u.get("role") != "pemilik") else user_id
    if not uid:
        raise HTTPException(400, "user_id wajib untuk Pemilik/PIN")
    return await kpi.minggu(db, uid, _kpi_week(minggu))


@api_router.get("/admin/kpi/ringkasan")
async def get_kpi_ringkasan(
    request: Request, minggu: Optional[str] = Query(None),
    x_admin_pin: Optional[str] = Header(default=None, alias="X-Admin-Pin"),
    authorization: Optional[str] = Header(default=None, alias="Authorization"),
):
    u = await _kpi_caller(request, x_admin_pin, authorization)
    if u and u.get("role") != "pemilik":
        raise HTTPException(403, "Hanya Pemilik")
    start = _kpi_week(minggu)
    return {"minggu": kpi.week_info(start), "akun": await kpi.ringkasan(db, start), "poin_rupiah": kpi.RUPIAH_PER_POIN}


@api_router.post("/admin/kpi/submit/{trip_id}")
async def post_kpi_submit(
    trip_id: str, request: Request,
    x_admin_pin: Optional[str] = Header(default=None, alias="X-Admin-Pin"),
    authorization: Optional[str] = Header(default=None, alias="Authorization"),
):
    u = await _kpi_caller(request, x_admin_pin, authorization)
    if not u:
        raise HTTPException(400, "Masuk dengan akun untuk submit trip")
    try:
        return await kpi.submit(db, trip_id, u)
    except LookupError as e:
        raise HTTPException(404, str(e))
    except PermissionError as e:
        raise HTTPException(403, str(e))
    except ValueError as e:
        raise HTTPException(400, str(e))


@api_router.post("/admin/kpi/tinjau/{trip_id}")
async def post_kpi_tinjau(
    trip_id: str, request: Request, body: dict = Body(...),
    x_admin_pin: Optional[str] = Header(default=None, alias="X-Admin-Pin"),
    authorization: Optional[str] = Header(default=None, alias="Authorization"),
):
    u = await _kpi_caller(request, x_admin_pin, authorization)
    try:
        return await kpi.tinjau(db, trip_id, body, u)
    except LookupError as e:
        raise HTTPException(404, str(e))
    except ValueError as e:
        raise HTTPException(400, str(e))


@api_router.post("/admin/kpi/bayar")
async def post_kpi_bayar(
    request: Request, body: dict = Body(...),
    x_admin_pin: Optional[str] = Header(default=None, alias="X-Admin-Pin"),
    authorization: Optional[str] = Header(default=None, alias="Authorization"),
):
    u = await _kpi_caller(request, x_admin_pin, authorization)
    uid, key = str(body.get("user_id") or ""), str(body.get("minggu") or "")
    if not uid or not key:
        raise HTTPException(400, "user_id dan minggu wajib")
    try:
        return await kpi.bayar(db, uid, key, u)
    except ValueError as e:
        raise HTTPException(400, str(e))


@api_router.post("/admin/kpi/pemilik/{trip_id}")
async def post_kpi_pemilik(
    trip_id: str, request: Request, body: dict = Body(...),
    x_admin_pin: Optional[str] = Header(default=None, alias="X-Admin-Pin"),
    authorization: Optional[str] = Header(default=None, alias="Authorization"),
):
    """Pemilik: tetapkan trip (mis. yang dikonversi sebelum fitur ini ada, atau lewat PIN) ke satu akun KPI."""
    await _kpi_caller(request, x_admin_pin, authorization)
    acc = await db.app_users.find_one({"user_id": str(body.get("user_id") or "")}, {"_id": 0})
    if not acc:
        raise HTTPException(404, "Akun tidak ditemukan")
    res = await db.trips.update_one({"trip_id": trip_id}, {"$set": {"kpi_owner": {"user_id": acc.get("user_id"), "nama": acc.get("nama") or acc.get("email") or "", "role": acc.get("role")}}})
    if res.matched_count == 0:
        raise HTTPException(404, "Trip tidak ditemukan")
    return {"ok": True}


@api_router.post("/admin/trips/{trip_id}/checkpoint-manual")
async def post_checkpoint_manual(
    trip_id: str, request: Request,
    foto: UploadFile = File(...), tanggal: str = Form(...), alamat: Optional[str] = Form(None), keterangan: Optional[str] = Form(None),
    x_admin_pin: Optional[str] = Header(default=None, alias="X-Admin-Pin"),
    authorization: Optional[str] = Header(default=None, alias="Authorization"),
):
    """Checkpoint harian yang diinput admin atas nama driver (foto dikirim driver lewat WhatsApp).
    Sah untuk hitungan KPI, ditandai manual, dan bisa ditolak Pemilik saat tinjauan. Tidak memicu insentif driver."""
    u = await _kpi_caller(request, x_admin_pin, authorization)
    trip = await db.trips.find_one({"trip_id": trip_id})
    if not trip:
        raise HTTPException(404, "Trip not found")
    try:
        d = datetime.strptime((tanggal or "").strip(), "%Y-%m-%d").date()
    except ValueError:
        raise HTTPException(400, "Tanggal harus YYYY-MM-DD")
    today = datetime.now(WIB).date()
    if d > today:
        raise HTTPException(400, "Tanggal tidak boleh di masa depan")
    if (today - d).days > 45:
        raise HTTPException(400, "Tanggal terlalu lama (maks 45 hari ke belakang)")
    tgl = d.strftime("%Y-%m-%d")
    if any(cp.get("date") == tgl for cp in (trip.get("daily_checkpoints") or [])):
        raise HTTPException(409, f"Checkpoint tanggal {tgl} sudah ada")
    url = _save_upload(trip_id, "daily", foto, ALLOWED_IMG)
    now = datetime.now(timezone.utc)
    ts = now if d == today else datetime(d.year, d.month, d.day, 12, 0, tzinfo=WIB).astimezone(timezone.utc)
    entry = {"id": str(uuid.uuid4()), "date": tgl, "url": url, "ts": ts.isoformat(), "manual": True,
             "diinput_pada": now.isoformat(), "oleh_id": (u or {}).get("user_id") or "pin"}
    if alamat and alamat.strip():
        entry["alamat"] = alamat.strip()[:200]
    if keterangan and keterangan.strip():
        entry["keterangan"] = keterangan.strip()[:300]
    await db.trips.update_one({"trip_id": trip_id}, {"$push": {"daily_checkpoints": entry}, "$set": {"updated_at": now.isoformat()}})
    return {"ok": True, "checkpoint": entry}


@api_router.delete("/admin/trips/{trip_id}/checkpoint-manual/{cp_id}")
async def delete_checkpoint_manual(
    trip_id: str, cp_id: str, request: Request,
    x_admin_pin: Optional[str] = Header(default=None, alias="X-Admin-Pin"),
    authorization: Optional[str] = Header(default=None, alias="Authorization"),
):
    """Hapus checkpoint MANUAL (yang dikirim driver sendiri tidak bisa dihapus dari sini). Setelah trip di-submit hanya Pemilik."""
    u = await _kpi_caller(request, x_admin_pin, authorization)
    trip = await db.trips.find_one({"trip_id": trip_id})
    if not trip:
        raise HTTPException(404, "Trip not found")
    cp = next((c for c in (trip.get("daily_checkpoints") or []) if c.get("id") == cp_id), None)
    if not cp:
        raise HTTPException(404, "Checkpoint tidak ditemukan")
    if not cp.get("manual"):
        raise HTTPException(400, "Hanya checkpoint manual yang bisa dihapus")
    if (u and u.get("role") != "pemilik") and await db[kpi.SUBS].find_one({"trip_id": trip_id}):
        raise HTTPException(403, "Trip sudah di-submit; hubungi Pemilik")
    await db.trips.update_one({"trip_id": trip_id}, {"$pull": {"daily_checkpoints": {"id": cp_id}}})
    return {"ok": True}


# ---------- Static file serving for uploads ----------
app.add_middleware(
    CORSMiddleware,
    allow_credentials=False,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

app.mount("/api/uploads", StaticFiles(directory=str(UPLOAD_DIR)), name="uploads")
app.include_router(api_router)
logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(name)s - %(levelname)s - %(message)s')

@app.on_event("shutdown")
async def shutdown_db_client():
    client.close()
    if _browser is not None:
        await _browser.close()
    if _pw is not None:
        await _pw.stop()
