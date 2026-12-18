# BACKLOG — bug, fitur belum selesai, PR tertunda, risiko

Per 18 Des 2026. Status "belum diverifikasi" artinya tidak bisa dipastikan dari sesi ini (butuh data produksi atau pemilik).
**Jangan mengerjakan item di sini tanpa diminta pemilik.** Urutan = perkiraan kepentingan, bukan perintah.

## A. Keamanan (periksa lebih dulu)

| # | Temuan | Dampak | Tindakan yang disarankan |
|---|---|---|---|
| A1 | **PIN admin contoh tertulis di repo**: `README.md` (bagian Admin Login), default di `backend/tests/test_admin_v26d.py`, teks di `frontend/src/OperationGuide.jsx` (halaman panduan **publik** `/?guide=1`), dan `test_reports/*.json`. Nilainya sengaja tidak disalin ke dokumen ini. | Jika PIN produksi (`ADMIN_PIN` di Railway) masih sama, siapa pun bisa membacanya dari halaman publik/repo. Belum diverifikasi apakah masih sama. | Pemilik **ganti `ADMIN_PIN`** di Railway sekarang (tanpa perlu menunggu kode). Lalu PR terpisah untuk menghapus literal dari file-file itu. Riwayat git tetap menyimpannya; anggap PIN lama sudah bocor. |
| A2 | **Admin berjalan tanpa password** kecuali env `ADMIN_LOCK=1` (permintaan pemilik agar tidak repot login). Lihat `server.py` (`_admin_locked`, `_admin_is_open`). Ada juga saklar "wajib login akun" (`app_users`). | Siapa pun yang tahu URL admin bisa memakai fitur keuangan. Belum diverifikasi apakah `ADMIN_LOCK` aktif di produksi. | Cek variabel Railway. Pertimbangkan `ADMIN_LOCK=1` + PIN kuat, atau wajib login akun. Keputusan pemilik. |
| A3 | `CORS_ORIGINS` — pastikan bukan `*` di produksi. | Belum diverifikasi. | Cek Railway. |
| A4 | Beberapa halaman ringkasan memakai `?pin=` di URL (`/selisih-ringkasan/{id}?pin=...`, dipakai Chromium server). | PIN bisa masuk riwayat/log bila URL dibuka manual. | Hindari membagikan URL itu; jangka panjang pindah ke token sekali pakai. |
| A5 | `POST /api/doc-seq` tanpa PIN (hanya mengeluarkan angka). Sekarang membuat counter per nama pelanggan. | Pihak luar bisa membakar nomor / menambah dokumen counter. Risiko rendah. | Pertimbangkan PIN/token di endpoint ini. |
| A6 | **Data pribadi sebagai nilai default di kode**: `OWNER_EMAIL` (`backend/app_users.py`) dan `REMINDER_TARGET` (`backend/server.py`) punya default berupa email dan nomor telepon nyata. Nilainya tidak disalin ke dokumen ini. | Bukan kredensial, tapi data pribadi yang ikut ke repo dan ke siapa pun yang punya akses baca. | Set kedua variabel di Railway lalu ganti default di kode menjadi kosong (PR terpisah, perhatikan efeknya: `OWNER_EMAIL` menentukan akun pemilik). |

## B. Bug / hal yang belum tuntas

| # | Masalah | Status | Catatan |
|---|---|---|---|
| B1 | Trip **TANGGERANG → PULANG PISAU (3 Leg)**: "⚠ Belum tersimpan" + alert "Gagal bikin link tugas". | **Penyebab belum diketahui.** | PR #314 (sudah merge) membuat pesan error menyebut penyebab (kode status/PIN/trip). Minta pemilik membuka lagi trip itu dan kirim teks di samping "3 Leg". Backend `PATCH /admin/trips/{id}/legs` hanya gagal bila trip tidak ada (404), PIN ditolak, atau koneksi putus. |
| B2 | `vendor-mobile/pay-batch` (halaman vendor di HP) memakai pola hitung sisa **tanpa** alokasi Rekon, sama seperti bug `pay-batch` admin yang sudah diperbaiki di #311. | Belum diperbaiki. | Perbaiki dengan cara yang sama (`extra_paid=rekon_alloc.get(jid,0)`) + tes. |
| B3 | PO **ORD-B7AEE5ED9E**: alamat jemput "BALIKPAPAN KOTA" padahal rute BOGOR. | Data; menunggu pemilik. | Pemilik bersihkan lewat ✎ di baris alamat PO (fitur #313). Tidak diubah otomatis. |
| B4 | **PT Glico**: invoice `INV02_18122026_2026` lahir dari penomoran gabungan lama (#315) sebelum aturan per pelanggan (#316). | Data; menunggu pemilik. | Jika ingin `INV01`, koreksi nomor lewat Riwayat Faktur (fitur koreksi nomor ada). Nomor berikutnya Glico mengikuti yang tercatat (`INV03`). |
| B5 | **HAIR 14/12 Rp 5.000.000** (pembayaran manual yang menumpuk di unit 5): perbaikan kode ada di #311, tapi pembagian ulang data dilakukan pemilik lewat "Alokasi Ulang". | Belum diverifikasi hasil akhirnya. | Harapan: unit 5 sisa 0, total sisa Rp 250.000. |
| B6 | Kwitansi/DP **INV0312**, pinjaman investor **BIBI SRI** (nominal 200 jt: ada entri 100 jt + 20 jt; rencana tambah), pembayaran supplier lain. | Dicatat/dikoreksi **manual oleh pemilik**. Aplikasi belum punya alat revisi nominal pinjaman. | Jangan edit data ini dari kode/skrip tanpa instruksi eksplisit. |
| B7 | Selisih Rp 1.912.000 pada rekon kasir/mutasi yang pernah ditanyakan pemilik. | **Tidak jelas statusnya dari riwayat.** | Tanyakan ke pemilik apakah masih ada selisih sebelum menyelidiki. |
| B8 | Hasil visual beberapa tampilan baru **belum dicoba di perangkat pemilik**: faktur Keterangan seragam (#318), Ringkasan Selisih & Cetak A4 (#319, #320), Daftar Driver Jasa (#312), Alokasi Ulang (#311). | Lolos tes/render, belum konfirmasi pemilik. | Minta foto hasil cetak bila ada keluhan. |

## C. Fitur yang ditawarkan tapi belum dikerjakan (butuh ya dari pemilik)

- Konfirmasi sebelum mengubah status leg ke **Selesai** (karena itu menutup link driver).
- Tombol "samakan Asal–Tujuan untuk semua unit" di Tarik Unit dari PO.
- Simpan **No Pol lowbed/self loader** di database (sekarang disimpan lokal di browser, `aal_jasa_rute` untuk rute Daftar Driver Jasa).
- Toggle **"faktur pajak sekali di pelunasan"** (menunggu keputusan tim pajak pemilik; DP/pelunasan sekarang proporsional).
- Alat **revisi nominal** entri pinjaman/dana investor (sekarang tidak ada).
- Samakan gaya kartu (seperti Ringkasan Selisih) ke **Ringkasan Supplier** dan **Ringkasan Kompensasi**.
- **Audit Mekari (Tahap 3b)** dari Rekon-Audit — **jangan mulai tanpa lampu hijau pemilik**.

## D. Pull request tertunda (bukan buatan sesi terakhir; belum direview)

Ketiganya draft, dibuat pemilik/sesi lain, dasar `main`. Isinya **belum dibaca** oleh sesi yang membuat dokumen ini. Status merge tidak dihitung GitHub saat dicek.
Karena `main` sudah berubah banyak, kemungkinan konflik. **Jangan merge tanpa review dan izin pemilik.**

| PR | Judul | Ukuran | Berkas | Catatan |
|---|---|---|---|---|
| #273 | Dana & Mutasi: daftar saran nama investor buatan sendiri | +19/−2 | `DanaPage.jsx` | Dibuat 9 Des. Kemungkinan tumpang tindih dengan #271 (saran nama investor, sudah merge). |
| #201 | Fix supplier finance: orphan payment allocations must stay unallocated | +44/−4 | `supplier_finance.py` + tes | Dibuat 9 Nov. Menyentuh logika keuangan supplier — **review teliti**, bandingkan dengan perubahan #311. |
| #13 | feat(pembelian): referensi unit stabil + cegah tarik-ganda + dedup supplier | +219/−22 | `purchase_units.py` (baru), `server.py`, `supplier_dedup.py`, `SupplierPage.jsx`, tes | Dibuat Okt. Cakupan terbesar, paling berisiko konflik. |

**Cabang sisa:** ada 41 cabang remote `claude/*` yang PR-nya sudah ter-merge (squash, jadi git menganggapnya "belum merge"). Aman dihapus **oleh pemilik** kapan saja; tidak dihapus oleh sesi ini.

## E. Utang teknis

- `server.py` (~12 rb baris) dan `AdminDashboard.jsx` (~11 rb baris) sangat besar; perubahan harus kecil dan jangkar edit harus unik.
- Dokumen lama (`README.md`, `PRODUCTION_DEPLOY.md`, `RELEASE_v1.0.md`, `memory/*`) usang: jalur `/app/...`, daftar env tidak lengkap, indeks Mongo hanya untuk `trips`/`orders` (`scripts/create_indexes.py`).
- Tes `test_reports/*.json` dan `test_result.md` adalah artefak platform pembangun awal.
- Tidak ada backup otomatis yang terverifikasi (lihat `docs/BACKUP_PEMULIHAN.md`).
- Berkas upload lokal `backend/uploads/` di disk Railway bersifat sementara; foto utama ada di Supabase Storage (verifikasi di Railway env `SUPABASE_*`).
