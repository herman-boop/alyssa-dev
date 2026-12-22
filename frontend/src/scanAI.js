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
