# HANDOVER — Aplikasi Alyssa

Dokumen serah-terima agar sesi Claude baru (mis. akun Max) bisa langsung melanjutkan. Dibuat 18 Des 2026.
Kondisi saat dibuat: semua pekerjaan sesi sebelumnya sudah ter-merge di `main` (PR #311–#320). Tidak ada kode siap-rilis yang tertahan di cabang.

### Verifikasi status kode (18 Des 2026)

- `main` lokal = `main` di GitHub (`61dc3f7`, sebelum PR dokumen ini). Semua PR #311–#320 berstatus **merged**.
- Dibandingkan SHA tiap cabang kerja lokal dengan GitHub (`git ls-remote`): semuanya sama, **kecuali** cabang lokal lama `claude/saran-nama-investor`
  (versi awal saran nama investor, sudah digantikan oleh versi yang ter-merge di #271). Bukan pekerjaan yang hilang; tidak perlu di-push.
- Tidak ada stash, tidak ada perubahan tak ter-commit di luar PR dokumen ini. Tidak ada kode siap-rilis yang tertinggal.
- Yang masih terbuka di GitHub hanya PR lama #273, #201, #13 (lihat `docs/BACKLOG.md` bagian D).

## 1. Peta repo

```
backend/
  server.py            # API utama (~12 rb baris): auth, order/PO, trip/leg, invoice, supplier, rekon, dana, dst
  supplier_*.py        # keuangan supplier (finance, faktur, import, dedup, audit, export)
  rekon_*.py           # Rekon-Audit: parse PDF BCA, tautan transfer↔supplier, laporan, relink, orphan
  dana.py, investor_loan.py, cashbank.py   # Dana & Mutasi investor, Kas & Bank
  invoice_payments.py, invoice_pw.py, kompensasi_tagihan.py, konfirmasi_harga.py, pricelist_jual.py
  ais.py, ais_audit.py, ship_master.py     # tracking kapal
  odoo_client.py, flip_client.py, payouts.py, rekon_felis_client.py   # integrasi luar
  driver_*.py, task_rules.py, leg_supplier.py                          # driver, link tugas, leg
  tests/               # ±57 berkas tes (pytest + mongomock)
  Procfile, railway.json, requirements*.txt
frontend/src/
  App.js               # router manual berbasis path
  AdminDashboard.jsx   # layar admin raksasa (order, trip, invoice, arsip, driver, ...)
  SupplierPage.jsx, RekonAuditPage.jsx, DanaPage.jsx, KasBankPage.jsx, SelisihPage.jsx, KompensasiPage.jsx, ...
  docTheme.js          # tema cetak dokumen + nextDocNo (penomoran dokumen)
  daftarDriver*.js, suratPengantar.js, ketBersih.js, selisihReport.js   # modul murni (mudah dites)
scripts/               # backup_mongo.sh (lama), create_indexes.py, + skrip backup/pemulihan baru (lihat docs/BACKUP_PEMULIHAN.md)
.github/workflows/ci.yml
memory/PRD.md, memory/CHANGELOG.md   # dokumen LAMA v1.0 (platform awal); sebagian usang
README.md, PRODUCTION_DEPLOY.md, RELEASE_v1.0.md   # LAMA (v1.0); jalur /app/..., ENV contoh sudah usang
```

Catatan: README/PRODUCTION_DEPLOY/memory adalah dokumen v1.0 (Feb 2026) dari platform pembangun awal. Banyak bagian masih benar (konsep order→trip→BASTK),
tetapi jalur `/app/...`, host preview, dan daftar env tidak lengkap. **Sumber kebenaran sekarang: `CLAUDE.md` + dokumen di `docs/`.**

## 2. Alur bisnis utama

1. **PO/Order** pelanggan dibuat admin (atau form publik) → unit per PO (1 unit = 1 PO). Alamat detail asal/tujuan bisa diedit (✎) dan ikut BASTK.
2. **Konversi → Trip**: PO jadi trip; `trip.customer_data` jadi snapshot untuk BASTK. Trip punya **Leg** (rute bertahap, kapal, supplier per leg).
3. **Driver/petugas** (tanpa login) menerima **link tugas** `/task/{token}` per leg; foto checkpoint; link menutup saat leg `Selesai`.
4. **BASTK** `/bastk/{trip_id}` (serah terima, PDF).
5. **Invoice pelanggan**: dibuat dari PO/trip, cetak A4 (1 halaman), nomor otomatis; **kwitansi** DP/pelunasan; **Data Faktur Pajak** (untuk tim pajak).
   Pembayaran invoice masuk **Kas & Bank** otomatis (pilih rekening penerima).
6. **Supplier**: unit ditarik dari PO (Tarik Unit), harga beli, faktur pembelian (`FPnn_...`), pembayaran (manual/DP bertahap), bukti transfer, Ringkasan Supplier (cetak hemat kertas).
7. **Rekon-Audit**: unggah rekening koran BCA (bulanan + mutasi harian) → cari transaksi → **Hubungkan** transfer ke supplier (centang unit, massal) → pembayaran supplier tercatat; uang masuk (pengembalian dana) mengoreksi pembayaran.
8. **Selisih Harga** (harga di-upping oleh PIC purchasing) dan **Kompensasi**: dicatat per Tagihan (No. Invoice), ringkasan cetak/PDF.
9. **Dana & Mutasi**: dana investor (pengajuan → ACC → transfer), pinjaman investor (imbal 4%/bulan, pokok 100%), laporan.
10. **Daftar Driver** (Armada/Jasa), **Surat Pengantar Driver**, **Daftar Harga**, **Penawaran** (opsi harga), **Arsip dokumen** (cari termasuk nopol/4 angka belakang rangka).

## 3. Riwayat pengembangan (ringkas, dari PR)

Riwayat lengkap: `git log --oneline` dan daftar PR di GitHub. Berikut kelompok tema terbaru (nomor PR):

| Tema | PR |
|---|---|
| Dana & Mutasi, investor, pinjaman, tema gelap | #262, #263, #265, #266, #271 |
| Kas & Bank (pembayaran faktur otomatis, koreksi saldo awal) | #264, #267, #269 |
| Kompensasi per Tagihan | #261 |
| **Rekon-Audit** (port dari Felis): tahap 1 unggah/cari, tahap 2 tautan, tahap 3a laporan PDF, perbaikan PDF BCA | #272, #274, #275, #276, #278, #279, #283, #293 |
| Supplier: impor/duplikat, Ringkasan (nomor invoice, pengembalian dana, cetak hemat), pembayaran manual & alokasi ulang | #270, #277, #280–#282, #284, #290, #304, #311 |
| Invoice/kwitansi/faktur pajak: biaya tambahan per unit, No. PO Pelanggan, 1 halaman, kwitansi DP/pelunasan, kwitansi digital, data faktur pajak, dot matrix | #287, #292, #294–#303, #318 |
| Penawaran (opsi harga, poin keterangan, 1 halaman), Daftar Harga (muat layar) | #285, #286, #288, #289 |
| Driver: Daftar Driver Armada/Jasa, No HP, Surat Pengantar premium | #305–#308, #312 |
| Tarik Unit dari PO (rute manual/kosong) | #309, #310 |
| PO alamat detail → BASTK; Arsip cari nopol | #313, #291 |
| Penomoran: invoice per pelanggan/bulan, faktur pembelian per supplier/bulan | #315, #316, #317 |
| Diagnosa gagal simpan Leg / link tugas | #314 |
| Selisih Harga gaya kartu (Ringkasan + Cetak A4) | #319, #320 |

Sebelum #260: pembangunan platform v1.0 (driver checkpoint, order, BASTK, tracking, Odoo, AIS, Flip, WhatsApp) — lihat `memory/CHANGELOG.md` dan git log.

## 4. Integrasi pihak ketiga (env di `docs/AKSES.md`)

Odoo (XML-RPC), Flip (payout/transfer), WhatsApp (Fonnte / Wablas / WA Cloud), AIS & VesselFinder/VesselAPI (kapal), Anthropic API (membaca dokumen/invoice dengan AI),
Supabase Storage (file/foto), Felis (aplikasi terpisah untuk rekon; klien di `rekon_felis_client.py`).

## 5. Cara memverifikasi sebuah perubahan (urutan baku)

1. Cabang baru dari `main`; ubah sekecil mungkin; tambah tes backend bila menyentuh logika.
2. `cd backend && python3 -m pytest tests -q` (semua hijau).
3. Frontend: compile-check dengan esbuild (lihat `CLAUDE.md`) dan, untuk tampilan, render dengan Playwright (mock `**/api/**`), lalu lihat gambar.
4. Push, buka PR **draft**, tunggu CI hijau, laporkan ke pemilik dengan bahasa awam + apa yang diverifikasi dan belum.
5. Merge hanya setelah pemilik minta. Setelah merge Railway deploy otomatis; minta pemilik cek satu skenario nyata.

## 6. Checklist migrasi akun (untuk pemilik)

Lakukan **sebelum** membatalkan langganan lama:

- [ ] Pastikan akun Claude Max sudah bisa membuka repo `herman-boop/alyssa-dev` (integrasi GitHub terpasang, repo dipilih) dan bisa membuat PR draft.
- [ ] Merge PR dokumen handover ini (agar `CLAUDE.md` ada di `main`).
- [ ] Jalankan **backup database** (`docs/BACKUP_PEMULIHAN.md`) dan simpan di tempat aman di luar Railway; uji pulihkan ke database terpisah.
- [ ] Putuskan nasib PIN admin lama (lihat `docs/BACKLOG.md`, bagian Keamanan) dan simpan kredensial di pengelola password, bukan di chat.
- [ ] Di sesi Max, ketik: "Baca CLAUDE.md dan docs/HANDOVER.md, jalankan tes backend, lalu tanya aku prioritasnya." Pastikan tes **410 lulus** dan tidak ada PR tak terduga.
- [ ] Coba satu perubahan kecil di sesi Max (mis. ubah teks) lewat PR draft → CI hijau → pemilik minta merge → cek di Railway. Baru batalkan langganan lama.
- [ ] Simpan juga: daftar akses (GitHub, Railway, Supabase, Flip, Odoo, WhatsApp) siapa yang memegang.

## 7. Yang TIDAK ikut berpindah antar sesi

Ingatan percakapan lama. Semua hal penting harus ada di repo (`CLAUDE.md`, `docs/`). Jika ada keputusan baru, minta Claude memperbarui `CLAUDE.md` lewat PR.
