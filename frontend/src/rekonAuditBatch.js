/* Aturan batch impor rekening koran (port dari Felis public/batch.js). MURNI, tanpa DOM, supaya bisa diuji.
   Maksimal 12 berkas dan 12 bulan per impor. Urutan memilih berkas tidak boleh menentukan urutan proses:
   periode dibaca dulu (tanpa menyimpan), batas diperiksa, baru diproses dari bulan paling lama.
   Menolak di tengah jalan meninggalkan sebagian bulan masuk dan sebagian belum. */
export const MAKS_BERKAS = 12;
export const MAKS_BULAN = 12;
export const PESAN_TERLALU_PANJANG = "Maksimal periode import adalah 12 bulan.";
export const PESAN_TERLALU_BANYAK = `Maksimal ${MAKS_BERKAS} file rekening koran dalam satu import.`;

const NAMA_BULAN = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];

export const namaBulan = (n) => NAMA_BULAN[Number(n) - 1] ?? String(n);

export function namaPeriode(p) {
  if (!p?.bulan || !p?.tahun) return "Periode tidak dikenali";
  return `${NAMA_BULAN[Number(p.bulan) - 1] ?? p.bulan} ${p.tahun}`;
}

export const nomorBulan = (p) => Number(p.tahun) * 12 + Number(p.bulan);
const ada = (b) => Boolean(b.periode?.bulan && b.periode?.tahun);

/** Dari bulan terlama; yang periodenya tak dikenali di akhir. Mengembalikan salinan. */
export function urutkanPeriode(daftar) {
  return [...daftar].sort((a, b) => {
    if (!ada(a) && !ada(b)) return 0;
    if (!ada(a)) return 1;
    if (!ada(b)) return -1;
    return nomorBulan(a.periode) - nomorBulan(b.periode);
  });
}

/** Rentang INKLUSIF: April 2025 s/d Maret 2026 = dua belas bulan, bukan sebelas. */
export function rentangBulan(daftar) {
  const b = daftar.filter(ada);
  if (b.length === 0) return null;
  const n = b.map((x) => nomorBulan(x.periode));
  const awal = b[n.indexOf(Math.min(...n))].periode;
  const akhir = b[n.indexOf(Math.max(...n))].periode;
  return { awal, akhir, bulan: Math.max(...n) - Math.min(...n) + 1 };
}

export function periksaBatch(daftar) {
  if (daftar.length === 0) return { boleh: false, alasan: "Tidak ada berkas yang dipilih." };
  if (daftar.length > MAKS_BERKAS) return { boleh: false, alasan: PESAN_TERLALU_BANYAK };
  const urut = urutkanPeriode(daftar);
  const rentang = rentangBulan(urut);
  if (rentang && rentang.bulan > MAKS_BULAN) return { boleh: false, alasan: PESAN_TERLALU_PANJANG, rentang, urut };
  return { boleh: true, rentang, urut };
}

/* ── Ketahanan unggah (terutama dari HP) ─────────────────────────────────────────────────────────────────────────────── */
export const PESAN_BERKAS_TAK_TERBACA =
  "Berkas tidak bisa dibaca dari perangkat ini (masih terunduh, kosong, atau tersimpan di cloud). Unduh ulang filenya lalu pilih lagi, atau upload dari komputer.";
export const PESAN_KONEKSI_PUTUS =
  "Koneksi ke server terputus (sudah dicoba 3 kali). Cek sinyal atau Wi-Fi lalu coba lagi. Kalau berkas dipilih dari HP, unduh ulang berkasnya.";

/** Baca berkas ke memori SEBELUM dikirim. Di Android, berkas dari Unduhan/cloud kadang tidak terbaca saat dikirim dan hasilnya hanya
 *  "Network Error"; dengan ini penyebabnya jelas dan kiriman tidak bergantung lagi pada berkas aslinya. */
export async function salinKeMemori(file) {
  let buf;
  try { buf = await file.arrayBuffer(); } catch { throw new Error(PESAN_BERKAS_TAK_TERBACA); }
  if (!buf || !buf.byteLength) throw new Error(PESAN_BERKAS_TAK_TERBACA);
  return new File([buf], file.name, { type: file.type || "application/pdf" });
}

/** Ulang HANYA bila server tidak menjawab sama sekali (koneksi putus / server restart). Galat dengan jawaban server (400, 422, 409, ...) tidak
 *  diulang. Aman: periode hanya membaca, dan unggah tidak menyimpan baris yang sama dua kali. */
export async function kirimDenganUlang(fn, { maks = 3, tunda = 1500, tidur = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  let terakhir;
  for (let i = 0; i < maks; i += 1) {
    try { return await fn(); } catch (e) {
      terakhir = e;
      if (e && e.response) throw e;
      if (i < maks - 1) await tidur(tunda * (i + 1));
    }
  }
  throw terakhir;
}
