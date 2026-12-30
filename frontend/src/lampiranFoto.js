/* Lembar foto unit untuk lampiran invoice: foto kecil-kecil di SETENGAH ATAS kertas A4, bawahnya kosong dan latarnya putih (hemat tinta).
   Sampai 6 foto = 3 x 2, sampai 12 foto = 4 x 3, selebihnya pindah ke lembar berikutnya. Foto tidak dipotong dan tidak gepeng. */
import { loadBitmap } from "./dokumenScan";

const L = 1654, T = 2339, TEPI = 70, SELA = 18;          // A4 pada 200 dpi
export const MAKS_SELEMBAR = 12;

/* Kotak tiap foto pada satu lembar: [{x, y, w, h}] */
export function tataFoto(n) {
  const [k, b] = n <= 6 ? [3, 2] : [4, 3], atas = TEPI + 46, w = (L - 2 * TEPI - SELA * (k - 1)) / k, h = (T / 2 - atas - SELA * b) / b;
  return Array.from({ length: Math.min(n, MAKS_SELEMBAR) }, (_, i) => ({ x: TEPI + (i % k) * (w + SELA), y: atas + Math.floor(i / k) * (h + SELA), w, h }));
}

export async function buatLembarFoto(files, judul) {
  const lembar = [];
  for (let a = 0; a < files.length; a += MAKS_SELEMBAR) {
    const isi = files.slice(a, a + MAKS_SELEMBAR), c = document.createElement("canvas"); c.width = L; c.height = T;
    const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, L, T); g.imageSmoothingQuality = "high";
    g.fillStyle = "#111a28"; g.font = "600 30px Inter, Arial, sans-serif"; g.textBaseline = "top"; g.fillText(judul || "Foto unit", TEPI, TEPI - 8, L - 2 * TEPI);
    const kotak = tataFoto(isi.length);
    for (let i = 0; i < isi.length; i += 1) {              // satu per satu: hemat memori HP
      const im = await loadBitmap(isi[i]), W = im.width || im.naturalWidth, H = im.height || im.naturalHeight, q = kotak[i], z = Math.min(q.w / W, q.h / H);
      g.drawImage(im, q.x + (q.w - W * z) / 2, q.y + (q.h - H * z) / 2, W * z, H * z); if (im.close) im.close();
    }
    const b = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.88)); if (!b) throw new Error("Lembar foto gagal dibuat. Kurangi jumlah fotonya, lalu coba lagi.");
    lembar.push(b);
  }
  return lembar;
}
