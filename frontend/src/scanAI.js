/* Potong otomatis lewat AI vision (server memanggil Claude): foto diperkecil (sisi panjang <= 1024 px) lalu dikirim ke
   POST /api/admin/scan/sudut-kertas, yang mengembalikan 4 sudut kertas (pecahan 0..1). Pecahan itu dipakai langsung untuk meluruskan
   foto ASLI beresolusi penuh. Gagal apa pun (belum ada API key, jaringan, jawaban ngawur) -> null, pemanggil jatuh ke deteksi lokal. */
import axios from "axios";
import { loadBitmap } from "./dokumenScan";

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;

/* Sisi panjang/pendek kertas dalam piksel foto asli harus mirip A4 (1,41) / F4 (1,5): menolak jawaban AI yang bentuknya ngawur. */
export function rasioMasukAkal(quad, W, H) {
  const p = quad.map(([x, y]) => [x * W, y * H]), d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const w = (d(p[0], p[1]) + d(p[3], p[2])) / 2, h = (d(p[0], p[3]) + d(p[1], p[2])) / 2;
  if (!(w > 0 && h > 0)) return false;
  const r = Math.max(w, h) / Math.min(w, h);
  return r >= 1.15 && r <= 2.1;
}

/* Masuk sedikit ke dalam dari tepi (default 0,8%): menutup selisih kecil titik AI dengan tepi kertas sebenarnya, sisa meja tidak ikut. */
export function kecilkanSudut(quad, k = 0.992) {
  const cx = quad.reduce((t, q) => t + q[0], 0) / 4, cy = quad.reduce((t, q) => t + q[1], 0) / 4;
  return quad.map(([x, y]) => [cx + (x - cx) * k, cy + (y - cy) * k]);
}

export async function sudutKertasAI(file, headers, maxSide = 1024) {
  try {
    if (!file || !/^image\//.test(file.type || "") || /heic|heif/i.test(file.type || "")) return null;
    const bmp = await loadBitmap(file);
    const W = bmp.width || bmp.naturalWidth, H = bmp.height || bmp.naturalHeight, k = Math.min(1, maxSide / Math.max(W, H));
    const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(W * k)); c.height = Math.max(1, Math.round(H * k));
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise((res) => c.toBlob(res, "image/jpeg", 0.85));
    if (!blob) return null;
    const fd = new FormData(); fd.append("foto", blob, "kertas.jpg");
    const r = await axios.post(`${API}/admin/scan/sudut-kertas`, fd, { headers: { ...(headers || {}), "Content-Type": "multipart/form-data" }, timeout: 50000 });
    const q = r.data && r.data.sudut;
    if (!Array.isArray(q) || q.length !== 4 || !rasioMasukAkal(q, W, H)) return null;
    return kecilkanSudut(q);
  } catch (e) {
    return null;
  }
}

/* ── Baca isi dokumen (Scan Berkas): jumlah lembar di foto + jenis / no. dokumen / nopol / tanggal untuk nama berkas otomatis ──
   Foto diperkecil (sisi panjang <= 1600 px: cukup tajam untuk membaca nomor kecil) dan dikirim ke POST /api/admin/scan/baca-dokumen.
   Hasil: { lembar: [{ sudut|null, jenis|null, no_dok|null, nopol|null, tanggal|null }], W, H } atau null bila gagal apa pun
   (belum ada API key, jaringan, HEIC yang tak bisa dibuka browser). Pemanggil harus siap tanpa hasil ini. */
export async function bacaDokumenAI(file, headers, maxSide = 1600) {
  try {
    if (!file || !/^image\//.test(file.type || "")) return null;
    const bmp = await loadBitmap(file);
    const W = bmp.width || bmp.naturalWidth, H = bmp.height || bmp.naturalHeight, k = Math.min(1, maxSide / Math.max(W, H));
    const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(W * k)); c.height = Math.max(1, Math.round(H * k));
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise((res) => c.toBlob(res, "image/jpeg", 0.85));
    if (!blob) return null;
    const fd = new FormData(); fd.append("foto", blob, "dokumen.jpg");
    const r = await axios.post(`${API}/admin/scan/baca-dokumen`, fd, { headers: { ...(headers || {}), "Content-Type": "multipart/form-data" }, timeout: 55000 });
    const lembar = r.data && r.data.lembar;
    if (!Array.isArray(lembar)) return null;
    return { lembar, W, H, bukan: r.data.bukan_dokumen === true };      // bukan: foto mobil / orang, bukan kertas
  } catch (e) {
    return null;
  }
}

/* Satu foto boleh dipecah jadi beberapa halaman HANYA bila AI menemukan >= 2 lembar dan SEMUA lembarnya punya 4 sudut yang masuk akal
   (bentuk mirip kertas A4/F4). Satu saja yang ragu -> jangan pecah (lebih aman satu halaman utuh daripada potongan salah).
   Mengembalikan lembar dengan sudut yang sudah dirapatkan, atau null. */
export function pisahLembar(baca) {
  if (!baca || !Array.isArray(baca.lembar) || baca.lembar.length < 2) return null;
  const { lembar, W, H } = baca;
  if (!lembar.every((l) => Array.isArray(l.sudut) && l.sudut.length === 4 && rasioMasukAkal(l.sudut, W, H))) return null;
  return lembar.map((l) => ({ ...l, sudut: kecilkanSudut(l.sudut) }));
}

/* Pratinjau "Asli" per lembar: potong kotak pembatas sudut lembar dari foto ASLI (tanpa luruskan, tanpa filter) + margin kecil, lalu garisi
   4 sudut yang terdeteksi tipis supaya mudah dicek (sudut kertas, cap waktu di tepi). Hanya untuk tampilan; yang disimpan tetap foto asli utuh.
   Mengembalikan Blob URL (pemanggil yang me-revoke) atau null. */
export async function potongPratinjau(file, quad, { margin = 0.02, maxSide = 900 } = {}) {
  try {
    const bmp = await loadBitmap(file);
    const W = bmp.width || bmp.naturalWidth, H = bmp.height || bmp.naturalHeight;
    const xs = quad.map((p) => p[0] * W), ys = quad.map((p) => p[1] * H);
    const mx = margin * W, my = margin * H;
    const x0 = Math.max(0, Math.floor(Math.min(...xs) - mx)), y0 = Math.max(0, Math.floor(Math.min(...ys) - my));
    const x1 = Math.min(W, Math.ceil(Math.max(...xs) + mx)), y1 = Math.min(H, Math.ceil(Math.max(...ys) + my));
    const w = x1 - x0, h = y1 - y0; if (!(w > 8 && h > 8)) return null;
    const k = Math.min(1, maxSide / Math.max(w, h));
    const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
    const g = c.getContext("2d"); g.drawImage(bmp, x0, y0, w, h, 0, 0, c.width, c.height);
    g.strokeStyle = "rgba(255,140,0,0.85)"; g.lineWidth = Math.max(2, c.width / 220); g.beginPath();
    quad.forEach((p, i) => { const px = (p[0] * W - x0) * k, py = (p[1] * H - y0) * k; if (i) g.lineTo(px, py); else g.moveTo(px, py); });
    g.closePath(); g.stroke();
    const blob = await new Promise((res) => c.toBlob(res, "image/jpeg", 0.88));
    return blob ? URL.createObjectURL(blob) : null;
  } catch (e) {
    return null;
  }
}
