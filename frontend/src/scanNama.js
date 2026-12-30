/* Nama berkas otomatis untuk Scan Berkas: [JENIS]_[NO_DOK]_[NOPOL]_[YYYY-MM-DD].pdf
   Fungsi murni (tanpa React/browser) supaya mudah dites. Bagian yang tak terbaca DIHILANGKAN (bukan diisi "NODOK"/"scan_001"),
   jadi nama selalu jujur: yang tampil di nama = yang memang terbaca atau diketahui dari pesanan. Tanggal selalu ada
   (cadangan: hari ini), jenis cadangan "DOKUMEN". */

export const KODE_JENIS = {
  BAST: "BAST", BASTK: "BASTK", DO: "DO", INVOICE: "INVOICE", PO: "PO", SURAT_JALAN: "SURATJALAN",
  CEKLIST: "CEKLIST", FAKTUR_PAJAK: "FAKTURPAJAK", KWITANSI: "KWITANSI", POD: "POD", LAINNYA: "DOKUMEN",
};
export const NAMA_JENIS = {
  BAST: "BAST", BASTK: "BASTK", DO: "Delivery Order", INVOICE: "Invoice", PO: "Purchase Order", SURAT_JALAN: "Surat Jalan",
  CEKLIST: "Cek List", FAKTUR_PAJAK: "Faktur Pajak", KWITANSI: "Kwitansi", POD: "POD", LAINNYA: "Dokumen",
};

const MAKS_NAMA = 100;

/* Awalan yang sudah menyatakan jenis dokumen di dalam nomornya sendiri (BAST-AAL-0045, INV01..., DO-0012). Bila no. dokumen sudah berawalan
   jenisnya, kode jenis tidak ditulis lagi: BAST_BAST-AAL-0045 -> BAST-AAL-0045. Awalan harus diikuti BUKAN huruf (angka, '-', atau akhir),
   supaya DOC-123 tidak dikira berawalan DO. */
const AWALAN = {
  BAST: ["BAST"], BASTK: ["BASTK"], DO: ["DO"], INVOICE: ["INVOICE", "INV"], PO: ["PO"], SURAT_JALAN: ["SURATJALAN", "SJ"],
  CEKLIST: ["CEKLIST"], FAKTUR_PAJAK: ["FAKTURPAJAK", "FP"], KWITANSI: ["KWITANSI", "KW"], POD: ["POD"],
};
export function sudahBerawalan(jenis, noDok) {
  const a = AWALAN[jenis]; if (!a || !noDok) return false;
  const u = String(noDok).toUpperCase();
  return a.some((pre) => u.startsWith(pre) && !/[A-Z]/.test(u.charAt(pre.length)));
}

/* 'b 2751 khh' / 'B-2751-KHH' -> 'B2751KHH'; bukan bentuk nopol -> "" */
export function bersihNopol(v) {
  const s = String(v == null ? "" : v).toUpperCase().replace(/[\s.-]+/g, "");
  return /^[A-Z]{1,2}\d{1,4}[A-Z]{0,3}$/.test(s) ? s : "";
}

/* Satu bagian nama: hanya huruf/angka/'-'. Garis bawah dan garis miring di dalam jadi '-' (garis bawah dipakai sebagai pemisah bagian). */
export function bagianAman(v) {
  return String(v == null ? "" : v).replace(/[\s_/\\]+/g, "-").replace(/[^A-Za-z0-9-]/g, "").replace(/-{2,}/g, "-").replace(/^-+|-+$/g, "");
}

/* Nama pengguna yang diketik bebas -> aman jadi nama berkas (tanpa ekstensi): tidak ada / \ : * ? " < > | dan kontrol, spasi -> '_'. */
export function namaAman(v) {
  const s = String(v == null ? "" : v).trim().replace(/\.(pdf|jpe?g|png|webp|heic|heif)$/i, "")
    .split("").filter((ch) => ch.charCodeAt(0) > 31 && ch.charCodeAt(0) !== 127).join("")     // buang karakter kontrol
    .replace(/[/\\:*?"<>|]+/g, "").replace(/\s+/g, "_").replace(/_{2,}/g, "_").replace(/^[._-]+|[._-]+$/g, "");
  return s.slice(0, MAKS_NAMA);
}

export function hariIni(d = new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/* meta: { jenis, no_dok, nopol, tanggal } (boleh null/sebagian). cad: { nopol, tanggal } cadangan dari pesanan / hari ini.
   Mengembalikan nama TANPA ekstensi. */
export function namaBerkas(meta, cad = {}) {
  const m = meta || {};
  const jenis = KODE_JENIS[m.jenis] || "DOKUMEN";
  const noDok = bagianAman(m.no_dok);
  const nopol = bersihNopol(m.nopol) || bersihNopol(cad.nopol);
  const tgl = /^\d{4}-\d{2}-\d{2}$/.test(m.tanggal || "") ? m.tanggal : /^\d{4}-\d{2}-\d{2}$/.test(cad.tanggal || "") ? cad.tanggal : hariIni();
  const awal = sudahBerawalan(m.jenis, noDok) ? [noDok] : [jenis, noDok];
  return [...awal, nopol, tgl].filter(Boolean).join("_").slice(0, MAKS_NAMA);
}

/* Beberapa halaman jadi satu PDF: jenis yang berbeda digabung dengan '-' (maks 3), no. dok/nopol/tanggal = yang pertama terbaca. */
export function namaGabungan(daftarMeta, cad = {}) {
  const metas = (daftarMeta || []).map((m) => m || {});
  const jenis = [];
  metas.forEach((m) => { const k = KODE_JENIS[m.jenis]; if (k && !jenis.includes(k)) jenis.push(k); });
  const pertama = (f) => { const x = metas.find((m) => m[f]); return x ? x[f] : null; };
  const noDok = bagianAman(pertama("no_dok"));
  const nopol = bersihNopol(pertama("nopol")) || bersihNopol(cad.nopol);
  const t = pertama("tanggal");
  const tgl = /^\d{4}-\d{2}-\d{2}$/.test(t || "") ? t : /^\d{4}-\d{2}-\d{2}$/.test(cad.tanggal || "") ? cad.tanggal : hariIni();
  // no. dokumen yang sudah berawalan salah satu jenis: jenis itu tidak ditulis lagi, sisanya ikut di belakangnya (BAST-AAL-0045-CEKLIST)
  const jenisMentah = []; metas.forEach((m) => { if (KODE_JENIS[m.jenis] && !jenisMentah.includes(m.jenis)) jenisMentah.push(m.jenis); });
  const serap = jenisMentah.find((j) => sudahBerawalan(j, noDok));
  const lain = jenisMentah.filter((j) => j !== serap).map((j) => KODE_JENIS[j]).slice(0, 3);
  const awal = serap ? [[noDok, ...lain].join("-")] : [jenis.slice(0, 3).join("-") || "DOKUMEN", noDok];
  return [...awal, nopol, tgl].filter(Boolean).join("_").slice(0, MAKS_NAMA);
}

/* Nama PDF lampiran: NOPOL_ASAL_TUJUAN. Kosong kalau nopol atau rutenya tidak diketahui (pemanggil memakai nama lama). */
export function namaLampiran({ nopol, asal, tujuan } = {}) {
  const b = [bersihNopol(nopol), bagianAman(asal).toUpperCase(), bagianAman(tujuan).toUpperCase()];
  return b.every(Boolean) ? b.join("_").slice(0, MAKS_NAMA) : "";
}

/* Beri akhiran -2, -3 ... pada nama kembar (tanpa membedakan huruf besar/kecil) supaya tidak ada berkas saling timpa.
   `ekstensi` bisa array sejajar (tiap berkas ekstensinya sendiri); nama+ekstensi yang sama dianggap kembar. */
export function unikkan(nama, ekstensi) {
  const pakai = new Map();
  return nama.map((n, i) => {
    const ext = (Array.isArray(ekstensi) ? ekstensi[i] : ekstensi) || "";
    let kandidat = n, k = 1;
    while (pakai.has((kandidat + ext).toLowerCase())) { k += 1; kandidat = `${n}-${k}`; }
    pakai.set((kandidat + ext).toLowerCase(), true);
    return kandidat;
  });
}

/* Ekstensi berkas asli (huruf kecil, dengan titik); cadangan dari mime. */
export function ekstensiAsli(file) {
  const m = /\.([A-Za-z0-9]{2,5})$/.exec((file && file.name) || "");
  if (m) return "." + m[1].toLowerCase();
  const t = ((file && file.type) || "").toLowerCase();
  return t.includes("pdf") ? ".pdf" : t.includes("png") ? ".png" : t.includes("webp") ? ".webp" : t.includes("heic") ? ".heic" : ".jpg";
}

/* Ringkasan terbaca untuk ditampilkan di kartu: "BAST · No BAST-001 · B2751KHH · 2026-12-20" atau null bila tak ada yang terbaca. */
export function ringkasMeta(meta) {
  if (!meta) return null;
  const bagian = [];
  if (meta.jenis && NAMA_JENIS[meta.jenis]) bagian.push(NAMA_JENIS[meta.jenis]);
  if (meta.no_dok) bagian.push(`No ${meta.no_dok}`);
  if (meta.nopol) bagian.push(meta.nopol);
  if (meta.tanggal) bagian.push(meta.tanggal);
  return bagian.length ? bagian.join(" · ") : null;
}
