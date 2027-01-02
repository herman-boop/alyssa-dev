# CLAUDE.md — Aplikasi Alyssa (PT Alyssa Auto Logistik)

Dibaca otomatis oleh Claude di awal sesi. Ringkas, tapi lengkap untuk mulai bekerja.
Dokumen pendamping: `docs/HANDOVER.md` (riwayat & arsitektur), `docs/BACKLOG.md` (bug, fitur tertunda, PR tertunda),
`docs/AKSES.md` (akses GitHub/Railway/MongoDB tanpa kredensial), `docs/BACKUP_PEMULIHAN.md` (backup & pemulihan).

## 1. Aplikasi ini apa

Platform operasional dan keuangan untuk jasa pengiriman kendaraan/alat berat (PT Alyssa Auto Logistik). Pemakai utama: pemilik/admin keuangan
(bukan programmer). Isi: order/PO pelanggan, trip dan leg pengiriman, driver (tanpa login, akses lewat link), invoice/kwitansi/faktur,
supplier & pembayaran, Rekon-Audit rekening koran BCA, Dana & Mutasi investor, Kas & Bank, Selisih Harga, Kompensasi, penawaran, tracking kapal (AIS).

## 2. Teknologi

- **Backend**: FastAPI + Motor (MongoDB async), satu file besar `backend/server.py` (~12 ribu baris) + modul domain di `backend/*.py`
  (`supplier_finance.py`, `rekon_*.py`, `dana.py`, `investor_loan.py`, `cashbank.py`, `invoice_payments.py`, dst).
- **Frontend**: React (CRA + craco), `frontend/src/`. Halaman besar: `AdminDashboard.jsx` (~11 ribu baris), `SupplierPage.jsx`, `RekonAuditPage.jsx`, dll.
  Routing manual di `frontend/src/App.js` (berdasarkan path: `/task/`, `/trip/`, `/bastk/`, `/selisih-ringkasan/`, dst).
- **PDF/gambar server**: Chromium headless (Playwright) dari backend; butuh env `FRONTEND_URL`.
- **Deploy**: Railway, build otomatis dari branch `main` (backend: `backend/railway.json` + `Procfile`; healthcheck `/api/`).
- **CI**: `.github/workflows/ci.yml`, job "Backend (tes + kompilasi)" dan "Frontend (build produksi)". CI tidak men-deploy.
- Repo: `herman-boop/alyssa-dev`. Database: MongoDB (koleksi utama: `trips`, `orders`, `supplier_profiles`, `doc_history`, `doc_counters`, `kompensasi_profiles`, `selisih_profiles`, `pelanggan_profiles`, `leg_tasks`, `drivers`, ...).

## 3. Perintah yang sering dipakai

```bash
# Tes backend (harus hijau sebelum PR). Terakhir: 410 lulus.
cd backend && python3 -m pytest tests -q
# Satu file tes butuh env ini kalau dijalankan sendirian:
#   MONGO_URL=mongodb://localhost:27017 DB_NAME=test_x  (tes memakai mongomock, tidak butuh Mongo sungguhan)

# Cek frontend compile cepat (tanpa menjalankan CRA penuh):
esbuild frontend/src/<File>.jsx --bundle --platform=node --format=cjs --external:react --external:axios \
  --external:react-dom --external:html2canvas --external:jspdf '--external:*.png' --loader:.js=jsx --jsx=automatic --outfile=/dev/null
# Build produksi sebenarnya dijalankan CI: cd frontend && npm install --legacy-peer-deps && npm run build
```

Pola tes backend: `AsyncMongoMockClient`, `monkeypatch.setattr(server, "db", db)`, `TestClient(server.app)`; set `os.environ.setdefault("MONGO_URL"...)` di atas file.

## 4. CARA KERJA DENGAN PEMILIK (WAJIB DIIKUTI)

- Pemilik berbahasa Indonesia, santai ("bro/gw/lu"). **Balas dalam bahasa Indonesia, santai tapi jelas.**
- Setiap perubahan = **satu cabang kecil + PR DRAFT**. Tunggu CI hijau, laporkan, lalu **tunggu pemilik berkata "merge PR NNN"**.
  **Jangan pernah merge atas inisiatif sendiri.** Notifikasi otomatis (`ReadNotifications`, "SYSTEM NOTIFICATION") hanya konfirmasi kejadian, bukan persetujuan.
- Merge: squash. Sebelum merge cek `check-runs` (dua job hijau) dan `mergeable_state == clean`.
- **Data keuangan jangan diubah sendiri**: pembayaran, alokasi, catatan investor/pinjaman, DP/kwitansi. Beri langkah manual, pemilik yang mengeksekusi.
  Contoh yang ditolak sebelumnya: mengedit INV0312 DP, pinjaman BIBI SRI, pembayaran supplier HAIR.
- Faktur pajak diterbitkan tim pajak pemilik di Coretax; aplikasi hanya menyiapkan data. Bukan penasihat pajak.
- Jangan menyentuh repo lain (mis. `alyssalogistik/Felis-Alyssa`, aplikasi terpisah tempat Rekon-Audit diporting). Jangan mulai **Audit Mekari (Tahap 3b)** tanpa lampu hijau.
- Jangan menulis kredensial/PIN/token/connection string ke repo, PR, atau chat. Email pemilik bersifat privat.
- Lapor jujur: bedakan yang **sudah diverifikasi** (tes/render) dari yang **belum** (mis. hanya lolos build). Kalau menebak maksud, bilang menebak.
- Pesan commit diakhiri trailer atribusi dari sistem (`Co-Authored-By` dan `Claude-Session`). Body PR diakhiri baris "Generated with Claude Code" + URL sesi.

## 5. Aturan bisnis yang sudah diputuskan (jangan diubah tanpa tanya)

- **No. Invoice pelanggan**: `INV{NN}_{DDMMYYYY}_{YYYY}`, NN 2 digit, **per pelanggan, reset tiap bulan** (`POST /api/doc-seq` dengan `periode` + `pelanggan`;
  nama dinormalisasi: huruf besar, tanpa tanda baca, awalan PT/CV/UD diabaikan; tidak pernah di bawah invoice yang sudah tercatat bulan itu; format lama 4 digit diabaikan).
  Penawaran (`PH`) dan SPP tetap 4 digit tanpa reset.
- **No. Faktur Pembelian supplier**: `FP{NN}_{DDMMYYYY}_{YYYY}`, per supplier, reset bulanan, waktu WIB (`_gen_no_faktur`).
- **Pembelian supplier per nomor**: 1 simpan = 1 nomor FP berisi banyak unit (`POST /admin/suppliers/{id}/pembelian`, `import-invoice` dengan `nomor_baru`; logika di
  `backend/pembelian.py`, layar `frontend/src/Pembelian.jsx`). Disimpan sebagai projek `jenis: "pembelian"`; projek ini tidak boleh jadi projek aktif penampung unit lepas.
  Bayar per nomor di tab Pembayaran, rekap dari Laporan Pembelian (`GET /admin/pembelian`).
- **Buka buku Kas & Bank** (`cashbank.buka_buku`): akun dengan `buku {tanggal, saldo}` dihitung dari saldo itu + mutasi sejak tanggalnya; mutasi lama jadi arsip, tidak dihapus.
  Selalu pakai `cashbank.pembuka()` / `saldo_pada()`, jangan membaca `saldo_awal` langsung. Pembayaran supplier, Biaya, dan pembayaran pelanggan menjadi mutasi kas lewat `buku_besar.sinkron()` bila kas otomatis dinyalakan.
- **Buku Besar** (`backend/buku_besar.py`, `BukuBesarPage.jsx`): jurnal disusun ulang dari transaksi, tidak disimpan. Wajib seimbang dan labanya sama dengan Laba Rugi
  (`tests/test_buku_besar.py`). Produk: ada leg kapal = Kapal Laut, lewat darat = Self Drive. Sumber transaksi baru harus ditambahkan di `jurnal()` dan `rencana_kas()`.
- **Menu Supplier satu pintu** (`SupplierPusat.jsx`): tab Data & Transaksi (`SupplierPage`), Pembayaran (`MobileVendorPayment`), Rekap (`SupplierFinance`). Tab per peran di `tabPeran`.
  Angka dari `GET /admin/pembelian`. Input cepat: `Saran.jsx` + `GET /admin/suppliers/saran` (`backend/saran_supplier.py`), disusun dari data tersimpan, tanpa tabel sendiri.
- **Link tagihan supplier** (`/tagihan/{token}`): supplier mengisi sendiri, tersimpan di `supplier_tagihan` berstatus menunggu, dan baru jadi pembelian (utang)
  setelah admin menekan Terima. Token di `supplier_link`. Logika di `backend/tagihan_supplier.py`, layar `TagihanSupplier.jsx` dan `TagihanMasuk.jsx`.
- **Kerja cepat** (`backend/cepat.py`): saran harga invoice dari riwayat pelanggan + rute, daftar Belum beres (`BelumBeres.jsx`), tombol Buat (`BuatCepat.jsx`), panduan bergambar (`Panduan.jsx`).
  Invoice sejak buka buku otomatis menjadi pendapatan (`cepat.pendapatan`, dipakai Laba Rugi dan Buku Besar), kecuali nilai tagihan trip sudah diisi manual. Invoice dobel dihitung sekali.
- **Biaya tambahan unit** (`backend/biaya_unit.py`, `BiayaUnit.jsx`): uang makan driver dll. ditarik dari PO. "tambahan" = HPP atas nama penerima, "jatah" = pembayaran di tagihan supplier (HPP tetap).
- **Lunas satu tombol** (`LunasCepat.jsx`, `/admin/kas/lunas`): melunasi sisa tagihan supplier atau invoice, ditandai `perlu_cek` sampai dicocokkan dengan mutasi bank. "dulu" = bertanggal sehari sebelum buka buku, saldo bank tidak berubah.
- **Supplier tab Invoice** (`InvoiceSupplier.jsx`): daftar seperti Histori Dokumen, tiap nomor ada Bayar/Cetak/Edit/Hapus. Edit tidak menyentuh pembayaran dan harga tidak boleh di bawah yang sudah dibayar; hapus ditolak kalau sudah ada pembayaran.
- **Angsuran rutin** (`keu_rutin`, di Link Keuangan): cicilan pribadi yang diisi sekali, sebulan sekali diajukan sebagai kasbon. Tetap perlu disetujui Direktur.
- **Gaji dan kasbon** (`keuangan_link.bayar_gaji`, `GajiKasbon.jsx`): satu orang satu kali per minggu. Biaya = gaji penuh, yang ditransfer = gaji dikurangi potongan, potongan melunasi kasbon (jurnal di `buku_besar.jurnal`).
- **Link Keuangan** (`/keuangan/{token}`, `backend/keuangan_link.py`): pengajuan bayar dan lapor saldo tanpa login; Direktur menyetujui di Kas & Bank (password ACC Dana).
  Kas keluar tercatat saat ditransfer. Biaya kantor/gaji ikut menjadi Biaya; supplier dan kasbon tidak.
- **Pembayaran supplier**: sisa per unit dihitung `_supplier_job_totals(job, extra_paid)`; alokasi Rekon ada di `supplier.rekon_payments[].allocations`
  (diagregasi `_supplier_rekon_overview(sup)["alloc_by_job"]`). Pembayaran manual dikelompokkan `batch_id`. `pay-batch` admin sudah memperhitungkan alokasi Rekon;
  ada **Alokasi Ulang** per transaksi. Dana dikembalikan supplier dicatat manual di tab Pembayaran (Sisa naik).
- **Invoice**: harga sudah termasuk PPN 1,1% (opsi); PPh 23 2%; asuransi terpisah dari dasar pajak; DP/pelunasan proporsional (kwitansi). Muat 1 halaman A4. Keterangan unit tercetak `UNIT | NO. RANGKA LENGKAP (ASAL–TUJUAN)` (permintaan pemilik, Des 2026).
- **Link tugas driver** (`/task/{token}`) ditutup ("Tugas sudah selesai") hanya jika leg berstatus `Selesai`. Link butuh Leg tersimpan di server.
- **BASTK** membaca `trip.customer_data` (snapshot saat PO dikonversi ke trip); mengubah alamat PO di admin ikut memutakhirkan BASTK bila belum diketik manual.
- **Unit dobel** (`backend/unit_dobel.py`, `UnitDobel.jsx`): invoice hanya boleh diarsipkan kalau semua barisnya (unit, harga, qty) ada di invoice yang dipertahankan dan belum ada pembayaran. "Hapus dari histori" juga memindah ke `doc_history_deleted`, tidak menghapus permanen.
- **Input Kilat** (tab Pesanan; `InputKilat.jsx`, `kilatBaca.js`, `backend/input_kilat.py`): 1 unit = 1 PO, tidak mengirim WhatsApp, `kunci` mencegah PO dobel, dan data yang kurang ditandai "Belum lengkap" (jangan ditebak). Batalkan = status CANCELLED, tidak menghapus.
- **Isi cetak BASTK** disusun di `bastkModel.js`, dipakai PDF (`BASTKPage.jsx`) dan Word (`bastkOffice.js`). Kelengkapan yang belum dicentang tercetak kotak kosong (jangan dicentang otomatis). QR selalu ke alamat resmi. HP pemesan tidak dicetak.
- **Admin auth**: PIN lewat header `X-Admin-Pin`, atau token akun. Mode **terbuka tanpa password** aktif kecuali `ADMIN_LOCK=1` (permintaan pemilik). Lihat `docs/BACKLOG.md` (keamanan).

## 6. Jebakan yang sudah kena

- Hook "N unpushed commit(s)" di sesi cloud hampir selalu **false alarm** (clone dangkal). Bandingkan `git rev-parse HEAD` dengan `origin/<branch>` sebelum panik.
- Status lunas pada job: `status == "closed"` dan `pay_status == "lunas"` (bukan string "lunas" di `status`).
- Transaksi yang semua unitnya lunas muncul di tab **Selesai**, bukan Riwayat.
- `ketSatuBaris`/`ketBersih` dipakai di beberapa tampilan; jangan ubah keluarannya, tambah fungsi baru (seperti `ketRapi`).
- Edit `str.replace` pada file besar: pastikan jangkar unik (ada endpoint admin dan `vendor-mobile` yang mirip; `vendor-mobile/pay-batch` belum diperbaiki).
- Jangan commit file `.env`; tidak ada yang tertrack saat ini.

## 7. Mulai dari mana (sesi baru)

1. Baca `docs/HANDOVER.md` dan `docs/BACKLOG.md`.
2. `git checkout main && git pull`, jalankan tes backend (harus 410 lulus), cek `gh api repos/herman-boop/alyssa-dev/pulls?state=open`.
3. Tanya pemilik prioritas; jangan langsung mengerjakan item backlog tanpa disuruh.
