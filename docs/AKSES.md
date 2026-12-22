# AKSES — GitHub, Railway, MongoDB, dan layanan lain (tanpa kredensial)

Dokumen ini **tidak berisi password, token, PIN, atau connection string** dan tidak boleh diisi dengan itu.
Aturan emas: rahasia dimasukkan **sendiri oleh pemilik** ke tempat penyimpanan rahasia (variabel Railway, pengelola password, atau form kredensial Claude).
**Jangan pernah menempelkan token/kunci/password ke chat, PR, issue, atau berkas di repo.**

## 1. GitHub (kode)

- Repo: `herman-boop/alyssa-dev` (milik akun GitHub `herman-boop`). Cabang produksi: `main`.
- Agar sesi Claude (akun Max) bisa membaca dan mendorong kode:
  1. Di akun Claude Max, hubungkan GitHub di <https://claude.ai/connect-github> (login ke akun GitHub pemilik repo).
  2. Pasang **Claude GitHub App** pada repo `alyssa-dev` (dari halaman yang sama). Pilih hanya repo ini, bukan semua repo.
  3. Saat memulai sesi Claude Code (web), **pilih repo `alyssa-dev` saat sesi dibuat** — repo dipilih di awal sesi.
- Hak yang dibutuhkan: baca + tulis kode dan pull request. Tidak perlu hak admin repo atau hak mengubah pengaturan.
- Pengaman yang berlaku: perubahan lewat PR **draft** + CI (`Backend (tes + kompilasi)`, `Frontend (build produksi)`); merge hanya atas permintaan pemilik.
- Setelah migrasi, di GitHub → Settings → Applications, **cabut** akses aplikasi/sesi lama yang tidak dipakai lagi.
- Repo lain **di luar lingkup**: `alyssalogistik/Felis-Alyssa` adalah aplikasi terpisah (sumber port Rekon-Audit). Jangan diubah dari sesi ini kecuali pemilik meminta.

## 2. Railway (deploy dan variabel)

- Aplikasi di-deploy dari `main` secara otomatis (build dari `backend/railway.json`, healthcheck `/api/`). Frontend juga di Railway (build `npm run build`).
- **Claude tidak memegang akses Railway.** Pemilik mengelola Variables (env) lewat dashboard Railway: service backend → *Variables*.
- Perubahan env di Railway memicu restart/redeploy; lakukan di jam sepi, satu variabel per kali, catat nilai lama di pengelola password.
- Jika suatu saat Claude perlu membaca log/status deploy: berikan **token read-only** lewat form kredensial Claude (di sesi: kartu "request credential", atau pengaturan environment → *Network secrets*), bukan lewat chat. Jangan berikan token yang bisa menghapus atau mengubah variabel.
- Lokasi layanan dan domain produksi **tidak tercatat di repo**; lihat dashboard Railway.

## 3. MongoDB (data produksi)

- Lokasi penyedia database **tidak tercatat di repo** (cek di Railway: service database, atau penyedia lain). Connection string ada di variabel `MONGO_URL` (dan nama database di `DB_NAME`) pada service backend.
- **Sesi Claude cloud tidak punya `MONGO_URL`** (diperiksa di sesi ini: variabel tidak ada), sehingga Claude tidak bisa dan tidak boleh menyentuh database produksi dari sana.
- Rekomendasi: jangan beri Claude akses langsung ke database produksi. Untuk analisis data, buat **backup**, pulihkan ke database terpisah (`docs/BACKUP_PEMULIHAN.md`), dan bila perlu buat **user MongoDB khusus-baca** untuk salinan itu.
- Rotasi: bila `MONGO_URL` pernah terlihat di chat/log, ganti password user database dan perbarui variabel Railway.

## 4. Variabel lingkungan (hanya NAMA dan fungsi)

Diambil dari `os.environ` di `backend/*.py` dan `process.env` di `frontend/src`. Nilainya ada di Railway. "Wajib" = aplikasi tidak jalan/aman tanpanya.

| Variabel | Fungsi | Wajib |
|---|---|---|
| `MONGO_URL`, `DB_NAME` | Koneksi dan nama database | Ya |
| `CORS_ORIGINS` | Daftar origin frontend yang diizinkan (bukan `*` di produksi) | Ya |
| `ADMIN_PIN`, `ADMIN_LOCK` | PIN admin; `ADMIN_LOCK=1` mengunci admin dengan PIN (tanpa itu admin terbuka) | Ya (lihat BACKLOG A1/A2) |
| `VENDOR_PIN` | PIN halaman vendor/supplier mobile | Jika fitur dipakai |
| `CRON_SECRET` | Rahasia pemanggil endpoint terjadwal | Jika cron dipakai |
| `FRONTEND_URL` | URL frontend untuk render PDF/gambar server (Chromium) | Ya untuk PDF/gambar |
| `PUBLIC_BASE_URL` | URL publik backend (tautan yang dikirim) | Disarankan |
| `PLAYWRIGHT_CHROMIUM_PATH` | Lokasi Chromium bila tidak standar | Opsional |
| `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`, `SUPABASE_BUCKET` | Penyimpanan file/foto (Supabase Storage). Tanpa ini file jatuh ke disk lokal `backend/uploads` (sementara di Railway) | Disarankan |
| `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL` | Pembacaan dokumen/invoice dengan AI | Jika fitur AI dipakai |
| `SCAN_KERTAS_MODEL` | Model khusus potong otomatis Scan Dokumen (AI mencari 4 sudut kertas). Kosong = ikut `ANTHROPIC_MODEL`. Tanpa `ANTHROPIC_API_KEY` Scan Dokumen memakai deteksi lokal | Tidak wajib |
| `ODOO_URL`, `ODOO_DB`, `ODOO_USER`, `ODOO_KEY`, `ODOO_WEBHOOK_URL` | Sinkron Odoo | Opsional |
| `FLIP_ENV`, `FLIP_SECRET_KEY`, `FLIP_PAYOUT_ENABLED`, `FLIP_MAX_AMOUNT` | Pembayaran/transfer lewat Flip (**uang sungguhan**; `FLIP_PAYOUT_ENABLED=true` mengaktifkan) | Opsional — hati-hati |
| `WA_ENABLED`, `WA_PROVIDER`, `FONNTE_TOKEN`, `WABLAS_TOKEN`, `WABLAS_DOMAIN`, `WA_TOKEN`, `WA_PHONE_ID`, `WA_TEMPLATE` | Pengiriman WhatsApp (penyedia dipilih `WA_PROVIDER`) | Opsional |
| `REMINDER_TARGET` | Tujuan pengingat WhatsApp (punya nilai default di kode; lihat BACKLOG A6) | Opsional |
| `AISSTREAM_API_KEY`, `VESSELFINDER_API_KEY`, `VESSEL_API_KEY`, `VESSELAPI_*`, `VESSELFINDER_USE_SAT`, `AIS_*` | Tracking kapal (AIS) dan anggaran/interval refresh | Opsional |
| `FELIS_BASE_URL`, `FELIS_TOKEN` (atau `FELIS_API_TOKEN`) | Klien ke aplikasi Felis (rekon) | Opsional |
| `OWNER_EMAIL` | Email pemilik (akun owner; punya nilai default di kode; lihat BACKLOG A6) | Disarankan |
| `DANA_PENGAJU`, `DANA_PENYETUJU` | Nama pengaju/penyetuju di modul Dana (default ada di kode) | Opsional |
| `DRIVER_PAID_NOTIF`, `DEADLINE_TZ_MIN` | Saklar notifikasi pembayaran driver; selisih zona waktu tenggat | Opsional |
| `RAILWAY_ENVIRONMENT`, `RAILWAY_ENVIRONMENT_NAME` | Diisi otomatis oleh Railway | Otomatis |
| `REACT_APP_BACKEND_URL` (frontend) | URL backend yang dipanggil frontend (saat build) | Ya |
| `REACT_APP_FELIS_URL` (frontend) | URL Felis untuk tautan di UI | Opsional |

## 5. Siapa memegang apa (isi sendiri oleh pemilik, di luar repo)

Catat di pengelola password (bukan di repo): akun GitHub, Railway, penyedia MongoDB, Supabase, Flip, Odoo, penyedia WhatsApp, VesselFinder/AIS, Anthropic API, domain/DNS.
Untuk setiap layanan: siapa pemilik akunnya, apakah ada pemegang cadangan, dan metode pemulihan (email/nomor pemulihan).

## 6. Checklist rotasi setelah migrasi (disarankan)

- [ ] Ganti `ADMIN_PIN` dan (bila dipakai) `VENDOR_PIN`, `CRON_SECRET`.
- [ ] Jika kunci/token pernah ditempel di chat lama, ganti: `SUPABASE_SERVICE_KEY`, `ANTHROPIC_API_KEY`, `FLIP_SECRET_KEY`, token WhatsApp, `ODOO_KEY`, password user MongoDB.
- [ ] Setelah mengganti `MONGO_URL`/password, pastikan service backend sehat (healthcheck `/api/`) dan skrip backup memakai nilai baru.
- [ ] Cabut akses GitHub App/sesi lama yang tidak dipakai.
