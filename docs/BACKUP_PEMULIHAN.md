# BACKUP & PEMULIHAN DATABASE

## Status (jujur)

- **Backup produksi BELUM dibuat** oleh sesi yang menyiapkan dokumen ini. Sesi cloud Claude tidak memiliki `MONGO_URL`/akses ke database produksi
  (diperiksa), dan memang tidak seharusnya menyentuhnya. Yang disiapkan: skrip, prosedur, dan daftar pemeriksaan. **Pemilik yang menjalankan backup** (±10 menit).
- Skrip baru (`scripts/backup_alyssa.sh`, `scripts/pulihkan_alyssa.sh`, `scripts/hitung_koleksi.py`) sudah diuji pada jalur pengaman dan logika
  (env wajib, penolakan menimpa produksi, connection string tidak muncul di daftar argumen, berkas konfigurasi sementara mode 600 dan terhapus, perbandingan manifest).
  **Belum diuji terhadap MongoDB sungguhan** (alat `mongodump` dan server tidak tersedia di sandbox). Menjalankan backup + pulihkan-ke-database-uji pertama kali (bagian 3) **adalah** pengujiannya; jangan anggap backup valid sebelum itu lolos.
- Skrip lama `scripts/backup_mongo.sh` (peninggalan v1.0) masih ada dan membaca `/app/backend/.env`; sebaiknya gunakan skrip baru.

## 1. Apa saja yang perlu dicadangkan

| Data | Tempat | Cara |
|---|---|---|
| **Database MongoDB** (order, trip, supplier, invoice, rekon, dana, dst; lihat daftar koleksi di `CLAUDE.md`) | Penyedia MongoDB (lihat `docs/AKSES.md`) | `scripts/backup_alyssa.sh` + fitur backup bawaan penyedia bila ada |
| **File/foto** (checkpoint driver, KTP/SIM, bukti transfer) | Supabase Storage (bucket dari `SUPABASE_BUCKET`, bawaan `fleet-photos`) dan/atau `backend/uploads/` di disk | Ekspor bucket lewat dashboard Supabase atau alat sinkron (mis. `rclone`) ke penyimpanan aman. **Skrip di sini tidak mencakup file.** |
| **Variabel lingkungan** | Railway → Variables | Simpan *nama dan nilainya* di pengelola password (daftar nama ada di `docs/AKSES.md`). Jangan di repo. |
| **Kode** | GitHub | Sudah ada; `main` adalah sumber kebenaran. |

Backup berisi data pelanggan, driver, dan keuangan → **rahasia**. Enkripsi dan simpan di luar Railway.

## 2. Membuat backup (di komputer pemilik)

Prasyarat: *MongoDB Database Tools* (menyediakan `mongodump` dan `mongorestore`; unduh dari situs resmi MongoDB), `python3` dengan paket `pymongo`.

```bash
cd alyssa-dev
# Ambil nilai dari Railway → service backend → Variables. 'export' di sesi terminal, JANGAN ditulis di command line.
export MONGO_URL='...'
export DB_NAME='...'
./scripts/backup_alyssa.sh ~/backup-alyssa
```

Hasil di `~/backup-alyssa/`:
- `alyssa_<db>_<waktu>.archive.gz` — dump terkompres
- `...archive.gz.sha256` — checksum
- `...archive.gz.manifest.json` — jumlah dokumen per koleksi (hanya nama koleksi dan angka)

Skrip ini **baca-saja** terhadap database. Setelah selesai:
1. Periksa `manifest.json` masuk akal (mis. `trips`, `orders`, `supplier_profiles` tidak 0).
2. Enkripsi arsipnya sebelum diunggah ke mana pun (contoh: `gpg -c berkas.archive.gz` atau `age`), simpan **minimal 2 salinan di 2 tempat berbeda**, satu di luar jaringan Railway.
3. Catat tanggal backup dan siapa yang memegang kata sandi enkripsi.

## 3. Menguji pemulihan (wajib sekali sebelum percaya pada backup)

Pulihkan ke database **lain** (skrip menolak jika namanya sama dengan database produksi):

```bash
export MONGO_URL='...'      # server tujuan; boleh server produksi (dengan nama DB lain) atau MongoDB lokal
export DB_NAME='...'        # nama database ASAL di dalam backup
./scripts/pulihkan_alyssa.sh ~/backup-alyssa/alyssa_<db>_<waktu>.archive.gz
# default tujuan: <DB_NAME>_pulih_<waktu>   (atau beri nama sendiri sebagai argumen ke-2)
```

Yang diperiksa otomatis: checksum, lalu perbandingan jumlah dokumen tiap koleksi dengan manifest (keluar kode 4 jika ada beda).
Bila memulihkan ke server **produksi**, database hasil pulihan memakai ruang dan tidak mengubah database asli; hapus database `_pulih_` sesudah uji (manual, setelah yakin nama yang dihapus benar).

Pemeriksaan tambahan yang disarankan: buka satu `supplier_profiles` dan satu `doc_history` di hasil pulihan dan cocokkan dengan yang di aplikasi.

**Jika menjalankan salinan aplikasi terhadap data hasil pulihan** (untuk memeriksa tampilan), matikan semua yang bisa mengirim sesuatu keluar:
jangan set `FLIP_PAYOUT_ENABLED`, set `WA_ENABLED=false`, kosongkan `ODOO_*`, `CRON_SECRET`, dan jangan pakai token layanan produksi. Salinan dengan token produksi dapat mengirim WhatsApp atau memicu pembayaran sungguhan.

## 4. Pemulihan darurat produksi

Prinsip: **jangan menimpa; buat database baru dari backup, periksa, lalu alihkan.** Database lama dibiarkan utuh sebagai cadangan.

**Skenario A — sebagian data rusak/terhapus (mis. satu supplier, satu dokumen):**
1. Pulihkan backup ke database uji (bagian 3).
2. Ambil hanya dokumen yang perlu (`mongoexport`/`mongoimport` per koleksi dengan filter, atau salin lewat Compass), **setelah memeriksa** ID-nya dan memastikan tidak menimpa data yang lebih baru.
3. Catat apa yang dikembalikan (siapa, kapan, dokumen apa).

**Skenario B — database produksi hilang/tak bisa dipakai:**
1. Buat database baru (mis. `<DB_NAME>_v2`) dan pulihkan: `./scripts/pulihkan_alyssa.sh <arsip> <DB_NAME>_v2`, pastikan perbandingan manifest lolos.
2. (Opsional) jalankan `python3 scripts/create_indexes.py` terhadap DB baru (aman diulang).
3. Di Railway → service backend → Variables, ubah `DB_NAME` (dan `MONGO_URL` bila server berbeda) ke database baru → backend restart.
4. Cek `/api/` sehat, buka aplikasi, cek satu order, satu supplier, satu invoice. Catat data yang terjadi setelah waktu backup (perlu dimasukkan ulang manual).
5. Simpan database lama; jangan hapus sampai semuanya yakin.

Selama pemulihan, beri tahu pengguna agar **tidak input data** (data baru bisa hilang).

## 5. Jadwal dan kebiasaan

- Backup **sebelum migrasi akun** (sekarang), lalu mingguan, dan **sebelum perubahan besar** (mis. impor data massal, perubahan skema).
- Simpan minimal 4 backup mingguan terakhir + 1 bulanan. Hapus yang lama secara berkala.
- Periksa ulang pemulihan tiap beberapa bulan (cukup bagian 3).
- Cek juga apakah penyedia database menawarkan backup otomatis (fitur bawaan Railway/Atlas/dll.) dan aktifkan sebagai lapisan tambahan; jangan menggantikan backup luar.

## 6. Larangan

- Jangan menjalankan `mongorestore --drop` atau skrip apa pun ke database produksi yang sedang dipakai.
- Jangan menaruh backup, `MONGO_URL`, atau manifest berisi data pelanggan di repo, PR, chat, atau drive publik.
- Jangan membagikan arsip tanpa enkripsi.
