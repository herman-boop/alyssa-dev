/* eslint-disable */
/* PDF -> foto per halaman, dikerjakan di browser, supaya PDF hasil scan (mis. Faktur Pajak + Invoice + PO dalam satu file)
   bisa masuk ke alur Scan Berkas yang sama dengan foto: tiap halaman dipotong, diluruskan, dibersihkan, lalu jadi PDF A4.
   Pustaka pdfjs dimuat hanya saat ada PDF (kode terpisah), jadi tidak memberatkan halaman lain. */

export const adalahPdf = (f) => !!f && (f.type === "application/pdf" || /\.pdf$/i.test(f.name || ""));

let _lib = null;
async function muatLib(workerSrc) {
  if (_lib) return _lib;
  const lib = await import(/* webpackChunkName: "pdfjs" */ "pdfjs-dist/build/pdf");
  lib.GlobalWorkerOptions.workerSrc = workerSrc || new URL("pdfjs-dist/build/pdf.worker.min.js", import.meta.url).toString();
  _lib = lib;
  return lib;
}

const tanpaEkstensi = (n) => String(n || "dokumen").replace(/\.pdf$/i, "") || "dokumen";

/* Satu PDF -> daftar File JPEG (satu per halaman, berurutan). Sisi terpanjang ~sisiPanjang px (A4 ~ 200 dpi). */
export async function pdfKeFoto(file, { maxHalaman = 40, sisiPanjang = 2400, kualitas = 0.92, workerSrc } = {}) {
  const lib = await muatLib(workerSrc);
  const data = new Uint8Array(await file.arrayBuffer());
  // isEvalSupported:false = tidak menjalankan kode dari font di dalam PDF (penangkal celah PDF berbahaya).
  const doc = await lib.getDocument({ data, isEvalSupported: false }).promise;
  const total = doc.numPages;
  const n = Math.min(total, maxHalaman);
  const nama = tanpaEkstensi(file.name);
  const out = [];
  try {
    for (let i = 1; i <= n; i++) {
      const page = await doc.getPage(i);
      const v1 = page.getViewport({ scale: 1 });
      const skala = Math.min(4, sisiPanjang / Math.max(v1.width, v1.height));
      const vp = page.getViewport({ scale: skala });
      const c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(vp.width)); c.height = Math.max(1, Math.round(vp.height));
      const ctx = c.getContext("2d");
      ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);   // latar putih (PDF transparan tidak jadi hitam)
      await page.render({ canvasContext: ctx, viewport: vp }).promise;
      const blob = await new Promise((r) => c.toBlob(r, "image/jpeg", kualitas));
      page.cleanup(); c.width = c.height = 0;
      if (!blob) throw new Error("gagal membuat gambar halaman " + i);
      out.push(new File([blob], `${nama}-hal${i}.jpg`, { type: "image/jpeg" }));
    }
  } finally { try { await doc.destroy(); } catch (e) {} }
  return { files: out, total, terpotong: total > n };
}

/* Daftar berkas pilihan pengguna -> daftar yang siap dipindai: PDF dipecah per halaman, foto dibiarkan.
   PDF yang gagal dibaca TETAP disertakan apa adanya (tidak dibuang) dan namanya dilaporkan di `gagal`. */
export async function perluasPdf(files, opsi = {}) {
  const hasil = [], gagal = [], terpotong = [];
  let dariPdf = 0;
  for (const f of Array.from(files || [])) {
    if (!adalahPdf(f)) { hasil.push(f); continue; }
    try {
      const r = await pdfKeFoto(f, opsi);
      if (!r.files.length) throw new Error("PDF kosong");
      hasil.push(...r.files); dariPdf += 1;
      if (r.terpotong) terpotong.push({ nama: f.name, total: r.total, diambil: r.files.length });
    } catch (e) { gagal.push(f.name || "berkas.pdf"); hasil.push(f); }
  }
  return { files: hasil, gagal, terpotong, dariPdf };
}
