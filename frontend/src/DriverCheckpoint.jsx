import { useEffect, useState, useCallback, useMemo, useRef } from "react";
import axios from "axios";
import "@/App.css";
import "@/Driver.css";
import PoDCard from "@/PoDCard";
import { convertHeicIfNeeded } from "@/lib/heic";
import * as UQ from "@/lib/uploadQueue";
import PendingUploadBanner from "@/PendingUploadBanner";
import { Home, Camera, Image as ImageIcon, FileText, ChevronRight, CheckCircle2, Circle, Truck, MapPin, ArrowLeft, Flag, X, RotateCcw, LocateFixed, Clock, Plus, Trash2, ScanLine, Package, Download, Sparkles } from "lucide-react";

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
const API = `${BACKEND_URL}/api`;

/* Resolve foto URL — Supabase URLs sudah absolute, lainnya prepend BACKEND_URL */
function resolveUrl(url) {
  if (!url) return "";
  if (url.startsWith("http://") || url.startsWith("https://")) return url;
  return `${BACKEND_URL}${url}`;
}

/* Alamat bertingkat (desa → kecamatan → kabupaten → provinsi) dari koordinat,
   bahasa Indonesia. Best-effort; gagal/timeout → []. */
export async function reverseGeocode(lat, lng) {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 5000);
    const r = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=json&zoom=18&addressdetails=1&accept-language=id&lat=${lat}&lon=${lng}`,
      { signal: ctrl.signal, headers: { Accept: "application/json" } }
    );
    clearTimeout(t);
    if (!r.ok) return [];
    const j = await r.json();
    const a = j.address || {};
    const lines = [];
    const desa = a.village || a.hamlet || a.neighbourhood || a.residential || a.quarter;
    if (desa) lines.push(desa);
    const kec = a.city_district || a.municipality || a.subdistrict || a.district || a.town || a.suburb;
    if (kec && kec !== desa) lines.push(/^kecamatan/i.test(kec) ? kec : `Kecamatan ${kec}`);
    const kab = a.county || a.city || a.regency || a.state_district;
    if (kab) lines.push(kab);
    if (a.state) lines.push(a.state);
    if (lines.length === 0 && j.display_name) {
      return j.display_name.split(",").slice(0, 3).map((s) => s.trim()).filter(Boolean);
    }
    return lines;
  } catch {
    return [];
  }
}

/* Scan dokumen premium: enhance kontras + tajamkan teks biar terbaca jelas */
function scanEnhance(file) {
  return new Promise((resolve) => {
    try {
      const img = new Image();
      const objUrl = URL.createObjectURL(file);
      img.onerror = () => { URL.revokeObjectURL(objUrl); resolve(file); };
      img.onload = () => {
        try {
          const maxW = 2048;
          const scale = img.width > maxW ? maxW / img.width : 1;
          const w = Math.round(img.width * scale);
          const h = Math.round(img.height * scale);
          const canvas = document.createElement("canvas");
          canvas.width = w; canvas.height = h;
          const ctx = canvas.getContext("2d");
          ctx.drawImage(img, 0, 0, w, h);
          URL.revokeObjectURL(objUrl);

          // Get pixel data
          const imageData = ctx.getImageData(0, 0, w, h);
          const d = imageData.data;

          // Auto-level: find min/max brightness
          let minL = 255, maxL = 0;
          for (let i = 0; i < d.length; i += 4) {
            const lum = 0.299 * d[i] + 0.587 * d[i+1] + 0.114 * d[i+2];
            if (lum < minL) minL = lum;
            if (lum > maxL) maxL = lum;
          }
          const range = maxL - minL || 1;

          // Enhance: stretch contrast + boost clarity
          for (let i = 0; i < d.length; i += 4) {
            // Auto-level each channel
            d[i]   = Math.min(255, Math.max(0, ((d[i]   - minL) / range) * 255));
            d[i+1] = Math.min(255, Math.max(0, ((d[i+1] - minL) / range) * 255));
            d[i+2] = Math.min(255, Math.max(0, ((d[i+2] - minL) / range) * 255));

            // Contrast boost (S-curve)
            for (let c = 0; c < 3; c++) {
              let v = d[i+c] / 255;
              v = v < 0.5 ? 2*v*v : 1 - Math.pow(-2*v+2,2)/2; // ease
              // Extra punch: stretch toward white/black
              v = Math.pow(v, 0.85);
              d[i+c] = Math.min(255, Math.max(0, Math.round(v * 255)));
            }
          }
          ctx.putImageData(imageData, 0, 0);

          canvas.toBlob(
            (blob) => resolve(blob
              ? new File([blob], (file.name||"scan").replace(/\.\w+$/,"") + "_scan.jpg", { type: "image/jpeg" })
              : file),
            "image/jpeg", 0.92
          );
        } catch { URL.revokeObjectURL(objUrl); resolve(file); }
      };
      img.src = objUrl;
    } catch { resolve(file); }
  });
}

/* ── Deteksi tepi dokumen murni JS (tanpa OpenCV/CDN) ──
   Dulu auto-scan memuat OpenCV.js (±10 MB) dari docs.opencv.org: di HP driver dengan sinyal
   lemot layar nyangkut di "Menyiapkan auto-scan…". Detektor ini jalan instan di perangkat.
   Prinsip: kertas lebih terang dari latar -> ambang Otsu -> komponen terang terbesar ->
   4 sudut dari titik ekstrem (x+y, x-y). Gagal/ragu -> null (driver geser manual). */
export function detectDocQuad(data, w, h) {
  const n = w * h;
  const g = new Uint8Array(n);
  for (let i = 0, p = 0; p < n; i += 4, p++) g[p] = (299 * data[i] + 587 * data[i + 1] + 114 * data[i + 2]) / 1000;
  // blur kotak 3x3 (dipisah horizontal/vertikal): buang bintik/noise sebelum ambang
  const tmp = new Uint16Array(n), bl = new Uint8Array(n);
  for (let y = 0; y < h; y++) { const o = y * w;
    for (let x = 0; x < w; x++) { const xl = x > 0 ? x - 1 : 0, xr = x < w - 1 ? x + 1 : w - 1; tmp[o + x] = g[o + xl] + g[o + x] + g[o + xr]; } }
  for (let y = 0; y < h; y++) { const yu = (y > 0 ? y - 1 : 0) * w, yc = y * w, yd = (y < h - 1 ? y + 1 : h - 1) * w;
    for (let x = 0; x < w; x++) bl[yc + x] = (tmp[yu + x] + tmp[yc + x] + tmp[yd + x]) / 9; }
  // ambang Otsu
  const hist = new Float64Array(256);
  for (let p = 0; p < n; p++) hist[bl[p]]++;
  let sumAll = 0; for (let t = 0; t < 256; t++) sumAll += t * hist[t];
  let wB = 0, sumB = 0, best = -1, thr = 128;
  for (let t = 0; t < 256; t++) {
    wB += hist[t]; if (!wB) continue;
    const wF = n - wB; if (!wF) break;
    sumB += t * hist[t];
    const mB = sumB / wB, mF = (sumAll - sumB) / wF;
    const v = wB * wF * (mB - mF) * (mB - mF);
    if (v > best) { best = v; thr = t; }
  }
  // topeng terang, lalu "opening" (erosi -> dilasi) lewat integral image: memutus jembatan
  // tipis (pantulan cahaya, tepi kursi) yang menempel ke kertas supaya sudutnya tidak tertarik
  const mask = new Uint8Array(n);
  for (let p = 0; p < n; p++) mask[p] = bl[p] > thr ? 1 : 0;
  const rad = Math.max(2, Math.round(Math.min(w, h) * 0.02));
  const X0 = new Int32Array(w), X1 = new Int32Array(w);
  for (let x = 0; x < w; x++) { X0[x] = Math.max(0, x - rad); X1[x] = Math.min(w - 1, x + rad); }
  // full=true: erosi (semua tetangga terang); full=false: dilasi (ada tetangga terang)
  const boxFilter = (src, dst, full) => {
    const W1 = w + 1, I = new Int32Array(W1 * (h + 1));
    for (let y = 0; y < h; y++) { let rs = 0; for (let x = 0; x < w; x++) { rs += src[y * w + x]; I[(y + 1) * W1 + x + 1] = I[y * W1 + x + 1] + rs; } }
    for (let y = 0; y < h; y++) {
      const y0 = Math.max(0, y - rad), y1 = Math.min(h - 1, y + rad), r0 = y0 * W1, r1 = (y1 + 1) * W1, hh = y1 - y0 + 1;
      for (let x = 0; x < w; x++) {
        const x0 = X0[x], x1 = X1[x];
        const sum = I[r1 + x1 + 1] - I[r0 + x1 + 1] - I[r1 + x0] + I[r0 + x0];
        dst[y * w + x] = full ? (sum === hh * (x1 - x0 + 1) ? 1 : 0) : (sum > 0 ? 1 : 0);
      }
    }
  };
  const er = new Uint8Array(n), opened = new Uint8Array(n);
  boxFilter(mask, er, true);
  boxFilter(er, opened, false);
  for (let p = 0; p < n; p++) mask[p] = opened[p] & mask[p];
  // komponen terang terbesar (4-tetangga, antrian Int32Array)
  const lab = new Int32Array(n);
  const q = new Int32Array(n);
  let bestLab = 0, bestSize = 0, curLab = 0, bestBox = null;
  for (let start = 0; start < n; start++) {
    if (lab[start] || !mask[start]) continue;
    curLab++;
    let qh = 0, qt = 0, size = 0;
    q[qt++] = start; lab[start] = curLab;
    while (qh < qt) {
      const p = q[qh++]; size++;
      const x = p % w, y = (p / w) | 0;
      if (x > 0 && !lab[p - 1] && mask[p - 1]) { lab[p - 1] = curLab; q[qt++] = p - 1; }
      if (x < w - 1 && !lab[p + 1] && mask[p + 1]) { lab[p + 1] = curLab; q[qt++] = p + 1; }
      if (y > 0 && !lab[p - w] && mask[p - w]) { lab[p - w] = curLab; q[qt++] = p - w; }
      if (y < h - 1 && !lab[p + w] && mask[p + w]) { lab[p + w] = curLab; q[qt++] = p + w; }
    }
    if (size > bestSize) { bestSize = size; bestLab = curLab; }
  }
  if (!bestLab || bestSize < n * 0.12 || bestSize > n * 0.97) return null;
  // titik ekstrem komponen terpilih
  let tl = null, tr = null, br = null, bl2 = null;
  let mnS = Infinity, mxS = -Infinity, mnD = Infinity, mxD = -Infinity;
  for (let p = 0; p < n; p++) {
    if (lab[p] !== bestLab) continue;
    const x = p % w, y = (p / w) | 0, s1 = x + y, d1 = x - y;
    if (s1 < mnS) { mnS = s1; tl = { x, y }; }
    if (s1 > mxS) { mxS = s1; br = { x, y }; }
    if (d1 > mxD) { mxD = d1; tr = { x, y }; }
    if (d1 < mnD) { mnD = d1; bl2 = { x, y }; }
  }
  if (!tl || !tr || !br || !bl2) return null;
  // luas segi-empat (shoelace) harus wajar, dan bukan seluruh bingkai foto
  const P = [tl, tr, br, bl2];
  let a2 = 0; for (let i = 0; i < 4; i++) { const u = P[i], v = P[(i + 1) % 4]; a2 += u.x * v.y - v.x * u.y; }
  const area = Math.abs(a2) / 2;
  if (area < n * 0.12 || area > n * 0.97) return null;
  const f = (pt) => ({ x: Math.min(1, Math.max(0, pt.x / (w - 1))), y: Math.min(1, Math.max(0, pt.y / (h - 1))) });
  return { tl: f(tl), tr: f(tr), br: f(br), bl: f(bl2) };
}

function loadImg(src, cors) {
  return new Promise((res, rej) => {
    const im = new Image();
    if (cors) im.crossOrigin = "anonymous";
    im.onload = () => res(im);
    im.onerror = rej;
    im.src = src;
  });
}

/* ══════════════════════════════════════════════════════════════
   PERSPECTIVE WARP — PURE JS (tanpa OpenCV). Ubah dokumen miring/trapesium
   jadi persegi lurus (four-point homography), di-render lewat grid segitiga
   (piecewise-affine) supaya sisi dokumen benar-benar lurus, bukan sekadar crop.
   Dipakai selalu -> perspektif konsisten walau OpenCV gagal load di lapangan.
════════════════════════════════════════════════════════════════ */
function _solve8(A, b) {
  const n = 8, M = A.map((row, i) => row.concat([b[i]]));
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
    [M[col], M[piv]] = [M[piv], M[col]];
    const pv = M[col][col] || 1e-9;
    for (let c = col; c <= n; c++) M[col][c] /= pv;
    for (let r = 0; r < n; r++) { if (r === col) continue; const f = M[r][col]; for (let c = col; c <= n; c++) M[r][c] -= f * M[col][c]; }
  }
  return M.map((row) => row[n]);
}
function _homography(src, dst) {
  const A = [], b = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = src[i], [u, v] = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
  }
  const h = _solve8(A, b), H = [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1];
  return (x, y) => { const d = H[6] * x + H[7] * y + H[8] || 1e-9; return [(H[0] * x + H[1] * y + H[2]) / d, (H[3] * x + H[4] * y + H[5]) / d]; };
}
function _drawTri(ctx, img, s0, s1, s2, d0, d1, d2) {
  ctx.save();
  ctx.beginPath(); ctx.moveTo(d0[0], d0[1]); ctx.lineTo(d1[0], d1[1]); ctx.lineTo(d2[0], d2[1]); ctx.closePath();
  ctx.clip();
  const [x0, y0] = s0, [x1, y1] = s1, [x2, y2] = s2;
  const [u0, v0] = d0, [u1, v1] = d1, [u2, v2] = d2;
  const den = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0) || 1e-9;
  const a = ((u1 - u0) * (y2 - y0) - (u2 - u0) * (y1 - y0)) / den;
  const b = ((u2 - u0) * (x1 - x0) - (u1 - u0) * (x2 - x0)) / den;
  const c = ((v1 - v0) * (y2 - y0) - (v2 - v0) * (y1 - y0)) / den;
  const d = ((v2 - v0) * (x1 - x0) - (v1 - v0) * (x2 - x0)) / den;
  ctx.setTransform(a, c, b, d, u0 - a * x0 - b * y0, v0 - c * x0 - d * y0);
  ctx.drawImage(img, 0, 0);
  ctx.restore();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}
// quad = {tl,tr,br,bl} dalam koordinat pixel sumber. Return canvas outW x outH.
function warpQuadToRect(img, quad, outW, outH) {
  const dstC = [[0, 0], [outW, 0], [outW, outH], [0, outH]];
  const srcC = [quad.tl, quad.tr, quad.br, quad.bl];
  const mapD2S = _homography(dstC, srcC);
  const out = document.createElement("canvas"); out.width = outW; out.height = outH;
  const ctx = out.getContext("2d");
  const N = 12; // grid halus -> perspektif akurat
  const gx = (i) => i * outW / N, gy = (j) => j * outH / N;
  const S = [];
  for (let j = 0; j <= N; j++) { S[j] = []; for (let i = 0; i <= N; i++) S[j][i] = mapD2S(gx(i), gy(j)); }
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const d00 = [gx(i), gy(j)], d10 = [gx(i + 1), gy(j)], d11 = [gx(i + 1), gy(j + 1)], d01 = [gx(i), gy(j + 1)];
    _drawTri(ctx, img, S[j][i], S[j][i + 1], S[j + 1][i + 1], d00, d10, d11);
    _drawTri(ctx, img, S[j][i], S[j + 1][i + 1], S[j + 1][i], d00, d11, d01);
  }
  return out;
}
// B&W adaptif ala scanner: kertas jadi putih, teks hitam. Illuminasi diasumsikan
// sudah diratakan (flattenBackground) -> pakai threshold lokal (box mean) biar
// teks tipis tetap kebaca walau cahaya foto tidak rata.
function adaptiveBW(canvas) {
  const ctx = canvas.getContext("2d"), w = canvas.width, h = canvas.height;
  const id = ctx.getImageData(0, 0, w, h), d = id.data, n = w * h;
  const g = new Float32Array(n);
  for (let i = 0, p = 0; p < n; i += 4, p++) g[p] = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
  // integral image utk mean lokal cepat
  const I = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) { let rs = 0; for (let x = 0; x < w; x++) { rs += g[y * w + x]; I[(y + 1) * (w + 1) + (x + 1)] = I[y * (w + 1) + (x + 1)] + rs; } }
  const rad = Math.max(8, Math.round(Math.min(w, h) / 40)); // radius window
  const C = 8; // offset
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const x0 = Math.max(0, x - rad), y0 = Math.max(0, y - rad), x1 = Math.min(w - 1, x + rad), y1 = Math.min(h - 1, y + rad);
    const area = (x1 - x0 + 1) * (y1 - y0 + 1);
    const s = I[(y1 + 1) * (w + 1) + (x1 + 1)] - I[y0 * (w + 1) + (x1 + 1)] - I[(y1 + 1) * (w + 1) + x0] + I[y0 * (w + 1) + x0];
    const mean = s / area;
    const p = y * w + x, v = g[p] > (mean - C) ? 255 : 0, i = p * 4;
    d[i] = d[i + 1] = d[i + 2] = v;
  }
  ctx.putImageData(id, 0, 0);
  return canvas;
}

/* jsPDF lazy-loader (UMD dari CDN, cached browser) */
let _pdfPromise = null;
function loadJsPDF() {
  if (window.jspdf && window.jspdf.jsPDF) return Promise.resolve(window.jspdf.jsPDF);
  if (_pdfPromise) return _pdfPromise;
  _pdfPromise = new Promise((res, rej) => {
    const done = () => { (window.jspdf && window.jspdf.jsPDF) ? res(window.jspdf.jsPDF) : rej(new Error("jspdf missing")); };
    let s = document.getElementById("jspdf-js");
    if (s) { s.addEventListener("load", done); if (window.jspdf) done(); return; }
    s = document.createElement("script");
    s.id = "jspdf-js"; s.async = true;
    s.src = "https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js";
    s.onload = done;
    s.onerror = () => rej(new Error("gagal load jspdf"));
    document.body.appendChild(s);
    setTimeout(() => { if (!(window.jspdf && window.jspdf.jsPDF)) rej(new Error("timeout jspdf")); }, 15000);
  });
  return _pdfPromise;
}

/* Render gambar ke canvas A4 potrait 300DPI (2480x3508), bg putih + pertegas kontras.
   Return dataURL JPEG kualitas tinggi. Gambar harus CORS-enabled. */
async function imageToA4DataUrl(imgUrl) {
  const img = await loadImg(imgUrl, true);
  const AW = 2480, AH = 3508, m = 70;
  const cnv = document.createElement("canvas");
  cnv.width = AW; cnv.height = AH;
  const ctx = cnv.getContext("2d");
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, AW, AH);
  const sc = Math.min((AW - m * 2) / img.naturalWidth, (AH - m * 2) / img.naturalHeight);
  const dw = img.naturalWidth * sc, dh = img.naturalHeight * sc;
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, (AW - dw) / 2, (AH - dh) / 2, dw, dh);
  // Pertegas: cerahkan background putih, gelapkan teks (levels ringan)
  try {
    // kontras linear ringan saja (gambar sudah di-enhance saat scan) — jangan paksa putih
    const id = ctx.getImageData(0, 0, AW, AH), d = id.data;
    for (let i = 0; i < d.length; i += 4) for (let c = 0; c < 3; c++) {
      let v = (d[i + c] - 128) * 1.08 + 128;
      d[i + c] = v < 0 ? 0 : v > 255 ? 255 : v;
    }
    ctx.putImageData(id, 0, 0);
  } catch { /* canvas tainted -> lewati enhancement */ }
  return cnv.toDataURL("image/jpeg", 0.95);
}

/* Ratakan pencahayaan (hilangkan bayangan/uneven lighting) -- background-estimate
   (blur skala besar) lalu bagi & rescale, teknik standar document-scanner. Pure
   canvas (gak gantung OpenCV) biar tetep jalan walau auto-crop OpenCV gagal load. */
function flattenBackground(canvas) {
  const w = canvas.width, h = canvas.height;
  const ctx = canvas.getContext("2d");
  const src = ctx.getImageData(0, 0, w, h);
  const d = src.data;
  const bw = Math.max(8, Math.round(w / 24)), bh = Math.max(8, Math.round(h / 24));
  const small = document.createElement("canvas"); small.width = bw; small.height = bh;
  const sctx = small.getContext("2d");
  sctx.filter = "blur(2px)";
  sctx.drawImage(canvas, 0, 0, bw, bh);
  const bgCanvas = document.createElement("canvas"); bgCanvas.width = w; bgCanvas.height = h;
  const bgCtx = bgCanvas.getContext("2d");
  bgCtx.imageSmoothingEnabled = true;
  bgCtx.drawImage(small, 0, 0, w, h);
  const bgData = bgCtx.getImageData(0, 0, w, h).data;
  for (let i = 0; i < d.length; i += 4) {
    for (let c = 0; c < 3; c++) {
      const bgv = Math.max(20, bgData[i + c]);
      const v = (d[i + c] / bgv) * 238; // paper -> mendekati putih (bukan abu 205)
      d[i + c] = v < 0 ? 0 : v > 255 ? 255 : v;
    }
  }
  ctx.putImageData(src, 0, 0);
  return canvas;
}

/* MAGIC — dokumen bersih ala MS Lens/Adobe Scan: kertas jadi putih, bayangan
   hilang, teks lebih tegas & tajam, stempel/ttd berwarna tetap natural. */
function magicEnhance(canvas) {
  const ctx = canvas.getContext("2d"), w = canvas.width, h = canvas.height;
  const id = ctx.getImageData(0, 0, w, h), d = id.data, total = d.length / 4;
  // white-point: ambil ~top 18% luminance sebagai "warna kertas" -> normalkan ke putih
  const hist = new Uint32Array(256);
  for (let i = 0; i < d.length; i += 4) { const l = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) | 0; hist[l < 0 ? 0 : l > 255 ? 255 : l]++; }
  let acc = 0, wp = 200;
  for (let l = 255; l >= 0; l--) { acc += hist[l]; if (acc > total * 0.18) { wp = l; break; } }
  const gain = 255 / Math.max(150, wp);
  for (let i = 0; i < d.length; i += 4) {
    for (let c = 0; c < 3; c++) {
      let v = d[i + c] * gain;         // kertas -> putih
      v /= 255;
      v = Math.pow(v, 0.80);           // teks lebih gelap (gamma)
      v = (v - 0.5) * 1.22 + 0.5;      // kontras dinaikkan
      v *= 255;
      d[i + c] = v < 0 ? 0 : v > 255 ? 255 : v;
    }
  }
  ctx.putImageData(id, 0, 0);
  return canvas;
}

/* MAGIC versi cepat: hasil sama dengan flattenBackground -> magicEnhance -> unsharpMask,
   tapi tanpa Math.pow per piksel (tabel LUT 256 nilai) dan dengan lebih sedikit bolak-balik
   getImageData/putImageData. Di HP kelas menengah ini kira-kira 2x lebih cepat. */
function enhanceMagicFast(canvas, amount) {
  const w = canvas.width, h = canvas.height;
  const ctx = canvas.getContext("2d");
  const id = ctx.getImageData(0, 0, w, h), d = id.data, total = d.length / 4;
  // 1) ratakan pencahayaan: bagi dengan latar yang di-blur (kanvas kecil -> dibesarkan GPU)
  const bw = Math.max(8, Math.round(w / 24)), bh = Math.max(8, Math.round(h / 24));
  const small = document.createElement("canvas"); small.width = bw; small.height = bh;
  const sctx = small.getContext("2d");
  sctx.filter = "blur(2px)";
  sctx.drawImage(canvas, 0, 0, bw, bh);
  const bgCanvas = document.createElement("canvas"); bgCanvas.width = w; bgCanvas.height = h;
  const bgCtx = bgCanvas.getContext("2d");
  bgCtx.imageSmoothingEnabled = true;
  bgCtx.drawImage(small, 0, 0, w, h);
  const bgData = bgCtx.getImageData(0, 0, w, h).data;
  const recip = new Float32Array(256);
  for (let b = 0; b < 256; b++) recip[b] = 238 / Math.max(20, b);
  const hist = new Uint32Array(256);
  for (let i = 0; i < d.length; i += 4) {
    d[i] = d[i] * recip[bgData[i]]; d[i + 1] = d[i + 1] * recip[bgData[i + 1]]; d[i + 2] = d[i + 2] * recip[bgData[i + 2]];
    const l = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) | 0;
    hist[l < 0 ? 0 : l > 255 ? 255 : l]++;
  }
  // 2) titik putih -> gain, lalu gamma + kontras lewat tabel
  let acc = 0, wp = 200;
  for (let l = 255; l >= 0; l--) { acc += hist[l]; if (acc > total * 0.18) { wp = l; break; } }
  const gain = 255 / Math.max(150, wp);
  const lut = new Uint8ClampedArray(256);
  for (let v0 = 0; v0 < 256; v0++) {
    let v = (v0 * gain) / 255;
    v = Math.pow(v, 0.80);
    v = (v - 0.5) * 1.22 + 0.5;
    lut[v0] = v * 255;
  }
  for (let i = 0; i < d.length; i += 4) { d[i] = lut[d[i]]; d[i + 1] = lut[d[i + 1]]; d[i + 2] = lut[d[i + 2]]; }
  ctx.putImageData(id, 0, 0);
  // 3) pertajam ringan (unsharp mask); data asli sudah di tangan, cukup baca versi blur
  const blurCanvas = document.createElement("canvas"); blurCanvas.width = w; blurCanvas.height = h;
  const bctx = blurCanvas.getContext("2d");
  bctx.filter = "blur(1.2px)";
  bctx.drawImage(canvas, 0, 0);
  const bd = bctx.getImageData(0, 0, w, h).data;
  for (let i = 0; i < d.length; i += 4) {
    for (let c = 0; c < 3; c++) {
      const v = d[i + c] + amount * (d[i + c] - bd[i + c]);
      d[i + c] = v < 0 ? 0 : v > 255 ? 255 : v;
    }
  }
  ctx.putImageData(id, 0, 0);
  return canvas;
}

/* AUTO WHITE-BALANCE — netralin semburat warna (kuning/hangat) dari cahaya/meja
   biar kertas jadi putih natural TAPI warna asli stempel/TTD/coretan tetap jujur.
   Caranya: cari "warna kertas" = rata2 per-channel dari piksel paling terang
   (top ~20% luminance), lalu skala tiap channel supaya kertas -> putih. Karena
   koreksinya per-channel & seragam, hue elemen berwarna tetap benar (cuma cast
   global yang hilang). Dipakai khusus mode Warna. */
function autoWhiteBalance(canvas) {
  const ctx = canvas.getContext("2d"), w = canvas.width, h = canvas.height;
  const id = ctx.getImageData(0, 0, w, h), d = id.data, total = d.length / 4;
  const hist = new Uint32Array(256);
  for (let i = 0; i < d.length; i += 4) {
    const l = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) | 0;
    hist[l < 0 ? 0 : l > 255 ? 255 : l]++;
  }
  let acc = 0, thr = 200;
  for (let l = 255; l >= 0; l--) { acc += hist[l]; if (acc > total * 0.20) { thr = l; break; } }
  let sr = 0, sg = 0, sb = 0, n = 0;
  for (let i = 0; i < d.length; i += 4) {
    const l = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    if (l >= thr) { sr += d[i]; sg += d[i + 1]; sb += d[i + 2]; n++; }
  }
  if (n < 10) return canvas; // gagal estimasi -> jangan diapa2in
  const pr = sr / n, pg = sg / n, pb = sb / n;
  const T = 244; // target kertas putih (sisakan headroom, bukan 255)
  const gr = Math.min(1.8, T / Math.max(60, pr));
  const gg = Math.min(1.8, T / Math.max(60, pg));
  const gb = Math.min(1.8, T / Math.max(60, pb));
  for (let i = 0; i < d.length; i += 4) {
    let r = d[i] * gr, g = d[i + 1] * gg, b = d[i + 2] * gb;
    d[i] = r > 255 ? 255 : r; d[i + 1] = g > 255 ? 255 : g; d[i + 2] = b > 255 ? 255 : b;
  }
  ctx.putImageData(id, 0, 0);
  return canvas;
}

/* Pertajam teks -- unsharp mask ringan (orig + amount*(orig-blur)), pure canvas. */
function unsharpMask(canvas, amount = 0.6) {
  const w = canvas.width, h = canvas.height;
  const ctx = canvas.getContext("2d");
  const id = ctx.getImageData(0, 0, w, h);
  const d = id.data;
  const blurCanvas = document.createElement("canvas"); blurCanvas.width = w; blurCanvas.height = h;
  const bctx = blurCanvas.getContext("2d");
  bctx.filter = "blur(1.2px)";
  bctx.drawImage(canvas, 0, 0);
  const bd = bctx.getImageData(0, 0, w, h).data;
  for (let i = 0; i < d.length; i += 4) {
    for (let c = 0; c < 3; c++) {
      const v = d[i + c] + amount * (d[i + c] - bd[i + c]);
      d[i + c] = v < 0 ? 0 : v > 255 ? 255 : v;
    }
  }
  ctx.putImageData(id, 0, 0);
  return canvas;
}

/* Canvas hasil scan -> PDF A4 300dpi berkualitas tinggi (File, siap diupload).
   Sama persis polanya kayak imageToA4DataUrl/downloadPDF yang udah ada -- cuma
   dibangun langsung dari canvas di memori (bukan reload dari URL) dan hasilnya
   File PDF, bukan trigger download lokal. */
async function canvasToPdfFile(canvas, baseName) {
  const jsPDF = await loadJsPDF();
  const AW = 2480, AH = 3508, m = 70;
  const a4 = document.createElement("canvas"); a4.width = AW; a4.height = AH;
  const actx = a4.getContext("2d");
  actx.fillStyle = "#fff"; actx.fillRect(0, 0, AW, AH);
  const sc = Math.min((AW - m * 2) / canvas.width, (AH - m * 2) / canvas.height);
  const dw = canvas.width * sc, dh = canvas.height * sc;
  actx.imageSmoothingEnabled = true; actx.imageSmoothingQuality = "high";
  actx.drawImage(canvas, (AW - dw) / 2, (AH - dh) / 2, dw, dh);
  const dataUrl = a4.toDataURL("image/jpeg", 0.95);
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  doc.addImage(dataUrl, "JPEG", 0, 0, 210, 297, undefined, "FAST");
  const pdfBlob = doc.output("blob");
  return new File([pdfBlob], (baseName || "dokumen").replace(/\.\w+$/, "") + ".pdf", { type: "application/pdf" });
}

/* Bungkus 1 JPEG (A4-proporsi) jadi PDF A4 1 halaman — MURNI JS, tanpa jsPDF/CDN.
   JPEG di-embed apa adanya via /DCTDecode, jadi ringan, cepat, & nggak gantung
   library eksternal yang sering gagal load di lapangan. wPx/hPx = dimensi JPEG. */
function buildPdfFromJpeg(jpeg, wPx, hPx) {
  const enc = new TextEncoder();
  const A4W = 595.28, A4H = 841.89;
  const chunks = []; let len = 0; const off = [];
  const put = (s) => { const b = (s instanceof Uint8Array) ? s : enc.encode(s); chunks.push(b); len += b.length; };
  const startObj = (n) => { off[n] = len; };
  put("%PDF-1.4\n");
  put(new Uint8Array([0x25, 0xE2, 0xE3, 0xCF, 0xD3, 0x0A])); // penanda biner
  startObj(1); put("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");
  startObj(2); put("2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n");
  startObj(3); put(`3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4W} ${A4H}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`);
  startObj(4);
  put(`4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${wPx} /Height ${hPx} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`);
  put(jpeg);
  put("\nendstream\nendobj\n");
  const content = `q\n${A4W} 0 0 ${A4H} 0 0 cm\n/Im0 Do\nQ\n`;
  startObj(5);
  put(`5 0 obj\n<< /Length ${enc.encode(content).length} >>\nstream\n${content}endstream\nendobj\n`);
  const xrefPos = len, n = 6;
  let xref = `xref\n0 ${n}\n0000000000 65535 f \n`;
  for (let i = 1; i < n; i++) xref += String(off[i]).padStart(10, "0") + " 00000 n \n";
  put(xref);
  put(`trailer\n<< /Size ${n} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`);
  const outArr = new Uint8Array(len); let p = 0;
  for (const b of chunks) { outArr.set(b, p); p += b.length; }
  return new Blob([outArr], { type: "application/pdf" });
}

/* dataURL(base64) -> bytes, buat bahan buildPdfFromJpeg. */
function dataUrlToBytes(dataUrl) {
  const bin = atob((dataUrl.split(",")[1] || ""));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

/* Viewer dokumen IN-APP (zoom + 📄 Unduh PDF murni-JS + 🖨 Cetak) — sama gaya
   kayak Live Track. Biar klik BASTK/Resi di link driver buka viewer ini, bukan
   gambar mentah di browser yang cuma bisa di-zoom/geser. */
function DriverDocModal({ item, onClose }) {
  const [zoom, setZoom] = useState(1);
  const [busy, setBusy] = useState(false);
  const src = resolveUrl(item.url);
  const isPdf = /\.pdf$/i.test(src);
  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const unduhPDF = async () => {
    if (isPdf) { window.open(src, "_blank"); return; }
    setBusy(true);
    try {
      const dataUrl = await imageToA4DataUrl(src);                        // A4 jpeg (CORS aman)
      const pdfBlob = buildPdfFromJpeg(dataUrlToBytes(dataUrl), 2480, 3508); // murni JS, tanpa CDN
      const url = URL.createObjectURL(pdfBlob);
      const a = document.createElement("a");
      a.href = url; a.download = (item.label || "dokumen").replace(/[^\w]+/g, "_") + ".pdf";
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch { window.open(src, "_blank"); }
    finally { setBusy(false); }
  };

  const cetak = () => {
    const w = window.open("", "_blank");
    if (!w) return;
    if (isPdf) { w.location.href = src; return; }
    w.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>${item.label || "Dokumen"}</title>
      <style>@page{size:A4 portrait;margin:10mm} html,body{margin:0;padding:0} img{display:block;width:100%;height:auto;max-height:277mm;object-fit:contain}</style></head>
      <body><img src="${src}" onload="setTimeout(function(){window.print()},250)"/></body></html>`);
    w.document.close();
  };

  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.92)", zIndex: 10000, display: "flex", flexDirection: "column" }}>
      <div onClick={(e) => e.stopPropagation()} style={{ display: "flex", alignItems: "center", gap: 8, padding: "10px 12px", background: "rgba(0,0,0,.4)" }}>
        <button onClick={onClose} style={{ padding: "8px 14px", borderRadius: 8, border: "1px solid #666", background: "none", color: "#fff", fontWeight: 700, fontSize: 13, cursor: "pointer" }}>← Kembali</button>
        <div style={{ color: "#fff", fontWeight: 700, fontSize: 13, flex: 1, textAlign: "center", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{item.label || "Dokumen"}</div>
        <button onClick={onClose} style={{ width: 36, height: 36, borderRadius: "50%", border: "1px solid #666", background: "none", color: "#fff", fontSize: 18, cursor: "pointer" }}>✕</button>
      </div>
      <div onClick={(e) => e.stopPropagation()} style={{ flex: 1, overflow: "auto", display: "flex", alignItems: "flex-start", justifyContent: "center", padding: 10 }}>
        {isPdf
          ? <iframe title="pdf" src={src} style={{ width: "100%", height: "80vh", border: "none", background: "#fff", borderRadius: 6 }} />
          : <img src={src} alt={item.label || ""} style={{ width: `${zoom * 100}%`, maxWidth: zoom === 1 ? "100%" : "none", height: "auto", objectFit: "contain", background: "#fff", borderRadius: 6, transition: "width .15s" }} />}
      </div>
      <div onClick={(e) => e.stopPropagation()} style={{ display: "flex", gap: 8, padding: "10px 12px", background: "rgba(0,0,0,.5)", flexWrap: "wrap", justifyContent: "center" }}>
        {!isPdf && (
          <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <button onClick={() => setZoom((z) => Math.max(1, +(z - 0.5).toFixed(1)))} style={{ width: 40, height: 40, borderRadius: 8, border: "1px solid #666", background: "none", color: "#fff", fontSize: 20, cursor: "pointer" }}>−</button>
            <span style={{ color: "#ccc", fontSize: 12, minWidth: 42, textAlign: "center" }}>{Math.round(zoom * 100)}%</span>
            <button onClick={() => setZoom((z) => Math.min(4, +(z + 0.5).toFixed(1)))} style={{ width: 40, height: 40, borderRadius: 8, border: "1px solid #666", background: "none", color: "#fff", fontSize: 20, cursor: "pointer" }}>+</button>
          </div>
        )}
        <button onClick={unduhPDF} disabled={busy} style={{ padding: "10px 16px", borderRadius: 8, border: "none", background: "#EF9F27", color: "#1a1208", fontWeight: 800, fontSize: 13, cursor: "pointer" }}>{busy ? "Membuat..." : "📄 Unduh PDF"}</button>
        <button onClick={cetak} style={{ padding: "10px 16px", borderRadius: 8, border: "1px solid #888", background: "none", color: "#fff", fontWeight: 700, fontSize: 13, cursor: "pointer" }}>🖨 Cetak</button>
      </div>
    </div>
  );
}

/* Thumbnail dokumen: klik -> buka DriverDocModal (bukan buka gambar mentah). */
function DocThumb({ url, label, className, style, pdfNode, imgStyle }) {
  const [open, setOpen] = useState(false);
  const isPdf = (url || "").toLowerCase().endsWith(".pdf");
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={className}
        style={{ border: "none", padding: 0, cursor: "pointer", background: "none", ...(style || {}) }}>
        {isPdf ? (pdfNode || <div className="drv-doc-pdf">PDF</div>) : <img src={resolveUrl(url)} alt={label || "dokumen"} style={imgStyle} />}
      </button>
      {open && <DriverDocModal item={{ url, label }} onClose={() => setOpen(false)} />}
    </>
  );
}

/* Modal scanner: auto-deteksi 4 sudut (OpenCV) + geser manual + perspective transform + filter. */
export function CropModal({ url, file, onCancel, onConfirm }) {
  const imgRef = useRef(null);
  // 4 sudut bebas (quad) dlm fraksi 0..1
  const [corners, setCorners] = useState({ tl: { x: 0.06, y: 0.06 }, tr: { x: 0.94, y: 0.06 }, br: { x: 0.94, y: 0.94 }, bl: { x: 0.06, y: 0.94 } });
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState("magic"); // color | bw | magic
  const [bright, setBright] = useState(55); // 0..100
  const [sharp, setSharp] = useState(50);   // 0..100
  const [hint, setHint] = useState("");
  const [loupe, setLoupe] = useState(null); // kaca pembesar saat geser sudut: { fx, fy }
  const [work, setWork] = useState({ url, file }); // gambar kerja (bisa dirotate)
  const [review, setReview] = useState(null); // { url, file } — hasil scan, nunggu konfirmasi user sblm upload
  const drag = useRef(null);
  const workRef = useRef(work);
  workRef.current = work;

  // Bersihkan objectURL hasil review saat modal ditutup
  useEffect(() => () => { if (review?.url) { try { URL.revokeObjectURL(review.url); } catch {} } }, [review]);

  // Bersihkan objectURL hasil rotasi saat modal ditutup
  useEffect(() => () => { if (workRef.current.url !== url) { try { URL.revokeObjectURL(workRef.current.url); } catch {} } }, [url]);

  // Auto-deteksi tepi (instan, tanpa unduhan). Begitu ketemu langsung crop+enhance;
  // kalau gagal, driver geser 4 sudut manual atau tap Otomatis.
  useEffect(() => {
    let alive = true;
    (async () => {
      const det = await autoDetect();
      if (!alive) return;
      if (det) { setHint("✓ Tepi terdeteksi — memproses scan…"); try { navigator.vibrate && navigator.vibrate(18); } catch {} doScan(det); }
      else setHint("Geser 4 sudut ke tepi dokumen, atau tap Otomatis");
    })();
    return () => { alive = false; };
    // eslint-disable-next-line
  }, [work.url]);

  const DEFAULT_CORNERS = { tl: { x: 0.06, y: 0.06 }, tr: { x: 0.94, y: 0.06 }, br: { x: 0.94, y: 0.94 }, bl: { x: 0.06, y: 0.94 } };

  // return objek 4-sudut {tl,tr,br,bl} kalau dokumen ketemu, null kalau gagal
  const autoDetect = async () => {
    try {
      const img = await loadImg(work.url);
      const MAXW = 480;
      const sc = img.naturalWidth > MAXW ? MAXW / img.naturalWidth : 1;
      const w = Math.max(8, Math.round(img.naturalWidth * sc)), h = Math.max(8, Math.round(img.naturalHeight * sc));
      const cnv = document.createElement("canvas"); cnv.width = w; cnv.height = h;
      const ctx = cnv.getContext("2d");
      ctx.drawImage(img, 0, 0, w, h);
      const det = detectDocQuad(ctx.getImageData(0, 0, w, h).data, w, h);
      if (det) setCorners(det);
      return det;
    } catch { return null; }
  };

  // Tombol "Otomatis": jalankan deteksi instan, fallback ke kotak default kalau gagal
  const runAutoDetect = async () => {
    setBusy(true); setHint("🔍 Mendeteksi tepi dokumen...");
    const det = await autoDetect();
    if (!det) { setCorners(DEFAULT_CORNERS); setHint("⚠ Tepi tidak jelas — geser 4 sudut manual"); setBusy(false); }
    else { setHint("✓ Terdeteksi — memproses scan…"); await doScan(det); }
  };

  const move = (e) => {
    if (!drag.current || !imgRef.current) return;
    if (e.cancelable) { try { e.preventDefault(); } catch {} }
    const r = imgRef.current.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const pt = (e.touches && e.touches[0]) ? e.touches[0] : e;
    if (pt.clientX == null || pt.clientY == null) return;
    let fx = (pt.clientX - r.left) / r.width, fy = (pt.clientY - r.top) / r.height;
    if (!Number.isFinite(fx) || !Number.isFinite(fy)) return;
    fx = Math.min(1, Math.max(0, fx)); fy = Math.min(1, Math.max(0, fy));
    const key = drag.current;
    setCorners((c) => ({ ...c, [key]: { x: fx, y: fy } }));
    setLoupe({ fx, fy });
  };
  const end = () => { drag.current = null; setLoupe(null); };

  const rotate90 = async () => {
    setBusy(true);
    try {
      const img = await loadImg(work.url);
      const w = img.naturalWidth, h = img.naturalHeight;
      const cnv = document.createElement("canvas"); cnv.width = h; cnv.height = w;
      const ctx = cnv.getContext("2d");
      ctx.translate(h, 0); ctx.rotate(Math.PI / 2); ctx.drawImage(img, 0, 0);
      const blob = await new Promise((r) => cnv.toBlob(r, "image/jpeg", 0.95));
      const nf = blob ? new File([blob], "rot.jpg", { type: "image/jpeg" }) : work.file;
      const nurl = URL.createObjectURL(nf);
      if (work.url !== url) URL.revokeObjectURL(work.url);
      setCorners({ tl: { x: 0.06, y: 0.06 }, tr: { x: 0.94, y: 0.06 }, br: { x: 0.94, y: 0.94 }, bl: { x: 0.06, y: 0.94 } });
      setWork({ url: nurl, file: nf });
    } catch {}
    setBusy(false);
  };

  // filter enhancement pada canvas (dipakai utk mode manual & sbagai finishing)
  // ── Filter LINEAR (tanpa threshold) — pertahankan warna, teks tipis aman ──
  // slider: bright 0..100 (default 55), sharp 0..100 (default 50)
  // contrast 1.0..2.0, brightness 1.0..1.35, saturate per-mode
  const cCon = (1.15 + (sharp / 100) * 0.85).toFixed(3);   // 1.15..2.0
  const cBri = (0.85 + (bright / 100) * 0.5).toFixed(3);   // 0.85..1.35
  const cSat = mode === "bw" ? 0 : (mode === "magic" ? 1.15 : 1.0); // Warna: saturasi natural (warna asli, tak dilebihkan)
  const filterStr = `contrast(${cCon}) brightness(${cBri}) saturate(${cSat})`;

  // Terapkan filter ke canvas -> canvas baru (pakai ctx.filter, sama persis dgn preview).
  // Fallback per-pixel linear kalau ctx.filter tidak didukung.
  const applyFilter = (srcCanvas) => {
    const w = srcCanvas.width, h = srcCanvas.height;
    const out = document.createElement("canvas");
    out.width = w; out.height = h;
    const octx = out.getContext("2d");
    if (typeof octx.filter !== "undefined") {
      octx.filter = filterStr;
      octx.drawImage(srcCanvas, 0, 0);
      return out;
    }
    // fallback: rumus linear New = (Old-128)*Con + 128 + Bri_offset, clamp 0..255
    octx.drawImage(srcCanvas, 0, 0);
    const con = parseFloat(cCon), briOff = (parseFloat(cBri) - 1) * 255 * 0.5;
    const id = octx.getImageData(0, 0, w, h), d = id.data;
    for (let i = 0; i < d.length; i += 4) for (let c = 0; c < 3; c++) {
      let v = (d[i + c] - 128) * con + 128 + briOff;
      d[i + c] = v < 0 ? 0 : v > 255 ? 255 : v;
    }
    if (cSat === 0) for (let i = 0; i < d.length; i += 4) { const g = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]; d[i] = d[i + 1] = d[i + 2] = g; }
    octx.putImageData(id, 0, 0);
    return out;
  };

  const doScan = async (cornersOverride) => {
    setBusy(true);
    // beri browser satu frame untuk menggambar animasi pemindai sebelum kerja piksel yang berat
    await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
    try {
      const cc = cornersOverride || corners;
      const img = await loadImg(work.url);
      const W = img.naturalWidth, H = img.naturalHeight;
      const p = {
        tl: [cc.tl.x * W, cc.tl.y * H], tr: [cc.tr.x * W, cc.tr.y * H],
        br: [cc.br.x * W, cc.br.y * H], bl: [cc.bl.x * W, cc.bl.y * H],
      };
      const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
      let outW = Math.round(Math.max(dist(p.tl, p.tr), dist(p.bl, p.br)));
      let outH = Math.round(Math.max(dist(p.tl, p.bl), dist(p.tr, p.br)));
      // Jaga resolusi cukup tinggi tapi tidak kebablasan (target sisi panjang <= 2800px).
      const MAXSIDE = 2400, longest = Math.max(outW, outH);
      if (longest > MAXSIDE) { const s = MAXSIDE / longest; outW = Math.round(outW * s); outH = Math.round(outH * s); }
      outW = Math.max(1, outW); outH = Math.max(1, outH);
      let canvas;
      try {
        // Perspective correction PURE-JS (selalu jalan, tak butuh OpenCV) -> sisi lurus.
        canvas = warpQuadToRect(img, p, outW, outH);
      } catch {
        // Fallback terakhir: crop bounding-box (kalau warp gagal, jangan crash).
        canvas = document.createElement("canvas");
        const xs = [p.tl[0], p.tr[0], p.br[0], p.bl[0]], ys = [p.tl[1], p.tr[1], p.br[1], p.bl[1]];
        const x0 = Math.min(...xs), y0 = Math.min(...ys), x1 = Math.max(...xs), y1 = Math.max(...ys);
        const cw = Math.max(1, Math.round(x1 - x0)), ch = Math.max(1, Math.round(y1 - y0));
        canvas.width = cw; canvas.height = ch;
        canvas.getContext("2d").drawImage(img, x0, y0, cw, ch, 0, 0, cw, ch);
      }
      // Ratakan pencahayaan (hilangkan bayangan) dulu -> baru enhancement per-mode.
      if (mode !== "magic") { try { flattenBackground(canvas); } catch {} }
      let finalCanvas;
      if (mode === "bw") {
        // B&W ala fotokopi: threshold adaptif (kertas putih, teks hitam).
        try { unsharpMask(canvas, 0.4); } catch {}
        try { adaptiveBW(canvas); } catch {}
        finalCanvas = canvas;
      } else if (mode === "magic") {
        // MAGIC (default): kertas putih bersih + teks tegas ala Lens.
        try { enhanceMagicFast(canvas, 0.7); }
        catch { try { flattenBackground(canvas); magicEnhance(canvas); unsharpMask(canvas, 0.7); } catch {} }
        finalCanvas = canvas;
      } else {
        // Warna: kertas putih natural + WARNA ASLI (stempel/TTD/coretan jujur).
        // white-balance dulu -> netralin semburat kuning/hangat, baru pertajam ringan.
        try { autoWhiteBalance(canvas); } catch {}
        try { unsharpMask(canvas); } catch {}
        finalCanvas = applyFilter(canvas);
      }

      // Output GAMBAR (JPG) — gampang di-zoom di viewer & ringan. Pas diklik nanti
      // dibuka di DocPreviewModal (viewer in-app) yang ada tombol 📄 Unduh PDF (murni
      // JS, tanpa CDN) + 🖨 Cetak — bukan lagi buka gambar mentah di browser.
      const baseName = (file.name || "scan").replace(/\.\w+$/, "");
      const blob = await new Promise((r) => finalCanvas.toBlob(r, "image/jpeg", 0.92));
      const out = blob ? new File([blob], baseName + "_scan.jpg", { type: "image/jpeg" }) : file;
      setReview({ url: URL.createObjectURL(out), file: out, isPdf: false });
      try { navigator.vibrate && navigator.vibrate(12); } catch {}
      // Jangan langsung upload -- tampilin hasilnya dulu, biar user bisa cek/edit ulang
      // sebelum beneran dikirim (matching Office Lens/CamScanner-style review step).
    } catch { setReview({ url: URL.createObjectURL(file), file, isPdf: false }); }
    finally { setBusy(false); }
  };

  const H = (key) => (
    <div onMouseDown={(e) => { e.preventDefault(); drag.current = key; setLoupe({ fx: corners[key].x, fy: corners[key].y }); }}
      onTouchStart={() => { drag.current = key; setLoupe({ fx: corners[key].x, fy: corners[key].y }); }}
      style={{ position: "absolute", width: 34, height: 34, marginLeft: -17, marginTop: -17, borderRadius: "50%", background: "rgba(239,159,39,.28)", border: "2.5px solid #fff", boxShadow: "0 0 0 1.5px rgba(239,159,39,.95), 0 3px 10px rgba(0,0,0,.55)", touchAction: "none", cursor: "grab", display: "flex", alignItems: "center", justifyContent: "center", left: `${corners[key].x * 100}%`, top: `${corners[key].y * 100}%` }}>
      <div style={{ width: 6, height: 6, borderRadius: "50%", background: "#fff" }} />
    </div>
  );
  const poly = `${corners.tl.x * 100},${corners.tl.y * 100} ${corners.tr.x * 100},${corners.tr.y * 100} ${corners.br.x * 100},${corners.br.y * 100} ${corners.bl.x * 100},${corners.bl.y * 100}`;
  const polyClip = ["tl", "tr", "br", "bl"].map((k) => `${corners[k].x * 100}% ${corners[k].y * 100}%`).join(",");
  // Kaca pembesar: lingkaran 2.6x di atas jari (atau di bawah kalau mepet atas)
  const renderLoupe = () => {
    if (!loupe || !imgRef.current) return null;
    const r = imgRef.current.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    const Z = 2.6, S = 104;
    const px = loupe.fx * r.width, py = loupe.fy * r.height;
    const left = Math.min(Math.max(px - S / 2, 0), Math.max(0, r.width - S));
    let top = py - S - 38; if (top < 0) top = py + 38;
    top = Math.min(Math.max(top, 0), Math.max(0, r.height - S));
    return (
      <div style={{ position: "absolute", left, top, width: S, height: S, borderRadius: "50%", overflow: "hidden", pointerEvents: "none", zIndex: 5,
        border: "2.5px solid #fff", boxShadow: "0 0 0 1.5px #EF9F27, 0 8px 24px rgba(0,0,0,.6)",
        backgroundImage: `url(${work.url})`, backgroundRepeat: "no-repeat", backgroundColor: "#000",
        backgroundSize: `${r.width * Z}px ${r.height * Z}px`,
        backgroundPosition: `${S / 2 - px * Z}px ${S / 2 - py * Z}px`, filter: filterStr }}>
        <div style={{ position: "absolute", left: S / 2 - 0.5, top: 10, bottom: 10, width: 1, background: "rgba(255,255,255,.55)" }} />
        <div style={{ position: "absolute", top: S / 2 - 0.5, left: 10, right: 10, height: 1, background: "rgba(255,255,255,.55)" }} />
      </div>
    );
  };
  const modeBtn = (m, lbl) => (
    <button onClick={() => setMode(m)} disabled={busy}
      style={{ flex: 1, padding: "7px", borderRadius: 8, fontSize: 11, fontWeight: 700, cursor: "pointer",
        border: mode === m ? "2px solid #EF9F27" : "1px solid #555", background: mode === m ? "#3a2c10" : "none", color: mode === m ? "#EF9F27" : "#bbb" }}>{lbl}</button>
  );

  // Layar review: hasil scan udah jadi, tunggu user cek dulu sebelum beneran dipakai/upload.
  if (review) {
    return (
      <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.94)", zIndex: 9999, display: "flex", flexDirection: "column", padding: 12 }}>
        <div style={{ display: "flex", justifyContent: "center", padding: "2px 0 12px" }}>
          <div style={{ padding: "7px 16px", borderRadius: 999, background: "rgba(46,160,67,.16)", border: "1px solid rgba(63,185,80,.45)", color: "#7ee787", fontWeight: 800, fontSize: 12.5 }}>
            {review.isPdf ? "✓ Dokumen PDF Siap — Cek dulu sebelum dikirim" : "✓ Hasil Scan — Cek dulu sebelum dipakai"}
          </div>
        </div>
        <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden" }}>
          {review.isPdf
            ? <iframe title="preview dokumen pdf" src={review.url} style={{ width: "100%", height: "100%", maxHeight: "72vh", border: "none", background: "#fff", borderRadius: 6 }} />
            : <img src={review.url} alt="hasil scan" style={{ maxWidth: "100%", maxHeight: "72vh", display: "block", borderRadius: 6 }} />}
        </div>
        <div style={{ display: "flex", gap: 8, padding: "10px 0 4px" }}>
          <button onClick={() => { setReview(null); setHint("Geser 4 sudut ke tepi dokumen, atau tap Otomatis"); }} style={{ flex: 1, padding: "13px", borderRadius: 10, border: "1px solid #555", background: "none", color: "#ccc", fontWeight: 700, fontSize: 13 }}>
            ◀ Edit Lagi
          </button>
          <button onClick={() => onConfirm(review.file)} style={{ flex: 1.5, padding: "13px", borderRadius: 10, border: "none", background: "#2ea043", color: "#fff", fontWeight: 900, fontSize: 13 }}>
            {review.isPdf ? "✓ Gunakan PDF Ini" : "✓ Gunakan Foto Ini"}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div onMouseMove={move} onMouseUp={end} onMouseLeave={end} onTouchMove={move} onTouchEnd={end} onTouchCancel={end}
      style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.94)", zIndex: 9999, display: "flex", flexDirection: "column", padding: 12, touchAction: "none", overscrollBehavior: "contain", userSelect: "none" }}>
      <style>{`@keyframes alScanLine{0%{top:-6%}100%{top:104%}}@keyframes alPulse{0%,100%{opacity:.55}50%{opacity:1}}`}</style>
      <div style={{ display: "flex", justifyContent: "center", padding: "2px 0 10px" }}>
        <div style={{ display: "inline-flex", alignItems: "center", gap: 8, padding: "7px 16px", borderRadius: 999, background: "rgba(255,255,255,.09)", border: "1px solid rgba(255,255,255,.16)", color: "#fff", fontWeight: 700, fontSize: 12.5, backdropFilter: "blur(8px)", WebkitBackdropFilter: "blur(8px)" }}>
          {busy && <span style={{ width: 8, height: 8, borderRadius: "50%", background: "#EF9F27", animation: "alPulse 0.9s ease-in-out infinite" }} />}
          {busy ? "Merapikan dokumen…" : (hint || "Geser 4 sudut ke tepi dokumen")}
        </div>
      </div>
      <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden" }}>
        <div style={{ position: "relative", maxWidth: "100%", maxHeight: "100%", lineHeight: 0 }}>
          <img ref={imgRef} src={work.url} alt="scan"
            style={{ maxWidth: "100%", maxHeight: "58vh", display: "block", pointerEvents: "none", filter: filterStr }} />
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none" }}>
            {/* area di luar dokumen digelapkan, dokumen tetap terang */}
            <path d={`M0,0 H100 V100 H0 Z M${poly.split(" ").join(" L")} Z`} fill="rgba(0,0,0,.5)" fillRule="evenodd" />
            <polygon points={poly} fill="rgba(239,159,39,0.06)" stroke="#EF9F27" strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
          </svg>
          {busy && (
            <div style={{ position: "absolute", inset: 0, clipPath: `polygon(${polyClip})`, WebkitClipPath: `polygon(${polyClip})`, overflow: "hidden", pointerEvents: "none" }}>
              <div style={{ position: "absolute", left: 0, right: 0, height: "14%", background: "linear-gradient(180deg, rgba(239,159,39,0) 0%, rgba(239,159,39,.38) 85%, rgba(255,214,140,.95) 100%)", animation: "alScanLine 1.1s linear infinite" }} />
            </div>
          )}
          {H("tl")}{H("tr")}{H("br")}{H("bl")}
          {renderLoupe()}
        </div>
      </div>
      <div style={{ display: "flex", gap: 6, padding: "8px 0 6px" }}>
        <button onClick={runAutoDetect} disabled={busy} style={{ flex: 1.3, padding: "7px", borderRadius: 8, fontSize: 11, fontWeight: 800, cursor: "pointer", border: "2px solid #2ea043", background: "#0d2818", color: "#3fb950" }}>🎯 Otomatis</button>
        <button onClick={() => setCorners(DEFAULT_CORNERS)} disabled={busy} style={{ flex: 1, padding: "7px", borderRadius: 8, fontSize: 11, fontWeight: 700, cursor: "pointer", border: "1px solid #555", background: "none", color: "#bbb" }}>⬜ Reset</button>
        <button onClick={rotate90} disabled={busy} style={{ flex: 1, padding: "7px", borderRadius: 8, fontSize: 11, fontWeight: 700, cursor: "pointer", border: "1px solid #555", background: "none", color: "#bbb" }}>🔄 Putar</button>
      </div>
      <div style={{ display: "flex", gap: 6, padding: "0 0 6px" }}>
        {modeBtn("color", "🌈 Warna")}{modeBtn("magic", "✨ Magic")}{modeBtn("bw", "📄 B&W")}
      </div>
      <div style={{ padding: "0 2px 6px", display: "flex", flexDirection: "column", gap: 6 }}>
        <label style={{ display: "flex", alignItems: "center", gap: 8, color: "#ccc", fontSize: 11, fontWeight: 600 }}>
          <span style={{ minWidth: 78 }}>☀ Kecerahan</span>
          <input type="range" min="0" max="100" value={bright} onChange={(e) => setBright(+e.target.value)} style={{ flex: 1, accentColor: "#EF9F27" }} />
        </label>
        <label style={{ display: "flex", alignItems: "center", gap: 8, color: "#ccc", fontSize: 11, fontWeight: 600 }}>
          <span style={{ minWidth: 78 }}>🔤 Ketajaman</span>
          <input type="range" min="0" max="100" value={sharp} onChange={(e) => setSharp(+e.target.value)} style={{ flex: 1, accentColor: "#EF9F27" }} />
        </label>
      </div>
      <div style={{ display: "flex", gap: 8, padding: "2px 0 4px" }}>
        <button onClick={onCancel} disabled={busy} style={{ flex: 1, padding: "12px", borderRadius: 10, border: "1px solid #555", background: "none", color: "#ccc", fontWeight: 700, fontSize: 13 }}>Batal</button>
        <button onClick={() => onConfirm(file)} disabled={busy} style={{ flex: 1, padding: "12px", borderRadius: 10, border: "1px solid #888", background: "none", color: "#fff", fontWeight: 700, fontSize: 13 }}>Pakai Full</button>
        <button onClick={() => doScan()} disabled={busy} style={{ flex: 1.5, padding: "12px", borderRadius: 12, border: "none", background: "linear-gradient(180deg,#F7B648 0%,#EF9F27 100%)", boxShadow: "0 4px 14px rgba(239,159,39,.35)", color: "#1a1208", fontWeight: 900, fontSize: 13 }}>{busy ? "Memproses…" : "✂ Scan & Lanjut"}</button>
      </div>
    </div>
  );
}

/* "Cap" foto: bakar lokasi + waktu ke dalam gambar (mirip GPS Map Camera).
   `lines` ditulis di bar bawah. Gagal apa pun → kembalikan file asli. */
export function stampPhoto(file, lines) {
  // Batas waktu keras: kalau decode/toBlob menggantung (HP lemot, memori tipis), pakai foto asli.
  return UQ.withTimeout(_stampPhotoRaw(file, lines), 12000, file);
}
function _stampPhotoRaw(file, lines) {
  return new Promise((resolve) => {
    try {
      const img = new Image();
      const objUrl = URL.createObjectURL(file);
      img.onerror = () => { URL.revokeObjectURL(objUrl); resolve(file); };
      img.onload = () => {
        try {
          const maxW = 1280;
          const scale = img.width > maxW ? maxW / img.width : 1;
          const w = Math.round(img.width * scale);
          const h = Math.round(img.height * scale);
          const canvas = document.createElement("canvas");
          canvas.width = w; canvas.height = h;
          const ctx = canvas.getContext("2d");
          ctx.drawImage(img, 0, 0, w, h);

          const rows = (lines || []).filter(Boolean);
          if (rows.length) {
            const fs = Math.max(19, Math.round(w * 0.038));
            const fsHead = Math.round(fs * 1.15);
            const lh = Math.round(fs * 1.42);
            const pad = Math.round(w * 0.024);
            const barH = lh * rows.length + pad * 1.8 + Math.round(fs * 0.35);
            ctx.fillStyle = "rgba(0,0,0,0.5)";
            ctx.fillRect(0, h - barH, w, barH);
            ctx.fillStyle = "#D4A847";
            ctx.fillRect(0, h - barH, Math.max(4, Math.round(w * 0.012)), barH);
            ctx.textBaseline = "top";
            ctx.shadowColor = "rgba(0,0,0,0.85)";
            ctx.shadowBlur = Math.round(fs * 0.25);
            let y = h - barH + pad * 0.9;
            rows.forEach((ln, i) => {
              const big = i === 0;
              ctx.font = `${big ? 700 : 500} ${big ? fsHead : fs}px sans-serif`;
              ctx.fillStyle = "#FFFFFF";
              ctx.fillText(ln, pad * 1.6, y);
              y += big ? Math.round(fsHead * 1.42) : lh;
            });
            ctx.shadowColor = "transparent";
            ctx.shadowBlur = 0;
          }
          URL.revokeObjectURL(objUrl);
          canvas.toBlob(
            (blob) => resolve(blob
              ? new File([blob], (file.name || "checkpoint").replace(/\.\w+$/, "") + "_geotag.jpg", { type: "image/jpeg" })
              : file),
            "image/jpeg", 0.9
          );
        } catch { URL.revokeObjectURL(objUrl); resolve(file); }
      };
      img.src = objUrl;
    } catch { resolve(file); }
  });
}

const ID_MONTHS = ["Januari","Februari","Maret","April","Mei","Juni","Juli","Agustus","September","Oktober","November","Desember"];
const ID_DAYS = ["Minggu","Senin","Selasa","Rabu","Kamis","Jumat","Sabtu"];

const SLOT_LABELS = {
  depan: "Tampak Depan",
  belakang: "Tampak Belakang",
  kiri: "Sisi Kiri",
  kanan: "Sisi Kanan",
  spidometer: "Dashboard / Spidometer",
};
const SLOT_ORDER = ["depan", "belakang", "kiri", "kanan", "spidometer"];

// Urutan & panduan wizard foto awal (dituntun satu per satu untuk driver).
const SLOT_GUIDE_ORDER = ["depan", "kiri", "belakang", "kanan", "spidometer"];
const SLOT_GUIDE = {
  depan:      { emoji: "🚗", title: "Foto DEPAN Mobil",     tips: ["Berdiri di depan mobil", "Pastikan nopol kelihatan jelas"] },
  kiri:       { emoji: "🚙", title: "Foto SAMPING KIRI",    tips: ["Ambil dari sisi kiri mobil", "Seluruh badan mobil masuk"] },
  belakang:   { emoji: "🚗", title: "Foto BELAKANG Mobil",  tips: ["Berdiri di belakang mobil", "Plat belakang terlihat jelas"] },
  kanan:      { emoji: "🚙", title: "Foto SAMPING KANAN",   tips: ["Ambil dari sisi kanan mobil", "Seluruh badan mobil masuk"] },
  spidometer: { emoji: "🎛️", title: "Foto SPIDOMETER",      tips: ["Foto dashboard / odometer", "Angka KM terlihat jelas"] },
};

const SOP_POINTS = [
  { title: "CEK FISIK", body: "Cek oli, air radiator, lampu, dan ban (termasuk ban serep) sebelum berangkat." },
  { title: "FOTO UNIT", body: "Wajib upload foto 4 sisi mobil + foto dashboard bensin sebelum gas." },
  { title: "UPDATE FOTO JALUR", body: "Klik tombol hijau setiap hari antara jam 06.00 – 18.00 sore. Foto lokasi wajib terkirim dalam window waktu tersebut. Dapat bonus per foto!" },
  { title: "ATURAN KABIN", body: "Dilarang merokok di dalam mobil. Dilarang beri tumpangan orang asing. Kecepatan tol max 80–100 km/jam." },
  { title: "PENAMPILAN", body: "Wajib berpakaian rapi dan sopan saat bertemu pelanggan di tujuan." },
  { title: "ATURAN FINISH", body: "Mobil WAJIB DICUCI BERSIH dan bensin/solar minimal sisa 1 BAR sebelum serah terima ke konsumen." },
  { title: "DOKUMEN AMAN", body: "Foto BASTK yang ditandatangani konsumen + foto resi ekspedisi asli agar sisa uang jalan langsung cair via Xendit." },
];

function pad(n) { return String(n).padStart(2, "0"); }
function fmtIDR(n) { return "Rp " + (Number(n)||0).toLocaleString("id-ID"); }
function albumStageLabel(s) {
  return { asal: "Asal", kapal: "Dalam Kapal", tujuan: "Tujuan", dokumen: "Dokumen" }[s] || s;
}
function albumStageIcon(_s) { return null; }
const ALBUM_STAGES = ["asal", "kapal", "tujuan", "dokumen"];

function Logo({ size = 96 }) {
  return <img src="/logo.png" alt="PT Alyssa Auto Logistik" width={size} height={size} style={{ objectFit: "contain" }} />;
}
function todayIso() {
  // Tampilan tanggal lokal browser (WIB di mobile user)
  const d = new Date();
  return `${pad(d.getDate())} ${ID_MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

function readURLParams() {
  const u = new URL(window.location.href);
  const q = u.searchParams;
  // New: /trip/{trip_id} — extra params still come from query string
  const pathSeg = u.pathname.match(/^\/trip\/(.+)/);
  const tripFromPath = pathSeg ? decodeURIComponent(pathSeg[1]) : "";
  let legs = [];
  try {
    const raw = q.get("legs");
    if (raw) legs = JSON.parse(decodeURIComponent(raw));
    if (!Array.isArray(legs)) legs = [];
  } catch { legs = []; }
  return {
    trip:   tripFromPath || q.get("trip") || "",
    driver: q.get("driver") || "",
    route:  q.get("route")  || "",
    nopol:  q.get("nopol")  || "",
    tipe:   q.get("tipe")   || "",
    rangka: q.get("rangka") || "",
    uj:     parseInt(q.get("uj")  || "0") || 0,
    t1:     parseInt(q.get("t1")  || "0") || 0,
    t2:     parseInt(q.get("t2")  || "0") || 0,
    t3:     parseInt(q.get("t3")  || "0") || 0,
    legs,
  };
}

// A "real" plate is a non-empty nopol that isn't the TBD placeholder for new cars.
const isRealPlate = (np) => !!np && !/^TBD-/i.test(np);

/* Kamera tidak terbuka biasanya karena izin kamera ditolak. Driver sering diam saja, jadi kasih jalan keluar yang jelas. */
function CameraHelp() {
  return (
    <div data-testid="camera-help" style={{ marginTop: 10, fontSize: 12.5, lineHeight: 1.45, color: "#9FB2CC", textAlign: "center" }}>
      Kamera tidak terbuka? Izinkan <b>Kamera</b> untuk situs ini (ikon gembok di kolom alamat, lalu Izin), atau{" "}
      <a href="https://wa.me/628186311350?text=Kamera%20di%20link%20driver%20tidak%20terbuka" target="_blank" rel="noreferrer" style={{ color: "#D4A847", fontWeight: 700 }}>hubungi admin via WhatsApp</a>.
    </div>
  );
}

export default function DriverCheckpoint() {
  const params = useMemo(readURLParams, []);
  const [now, setNow] = useState(new Date());
  const [trip, setTrip] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [toast, setToast] = useState(null);
  const [celebration, setCelebration] = useState(false);
  const [activeView, setActiveView] = useState("beranda"); // "beranda" | "checkpoint" | "foto" | "dokumen"

  const [showSOP, setShowSOP] = useState(false);
  const [namaInput, setNamaInput] = useState("");
  const [savingName, setSavingName] = useState(false);

  const [dailyStatus, setDailyStatus] = useState("Berangkat");
  const [dailyNote, setDailyNote] = useState("");
  const [gpsState, setGpsState] = useState("unknown"); // granted | denied | prompt | unknown
  const cachedGps = useRef(null); // posisi terakhir dari watchPosition
  const [gpsOnboarding, setGpsOnboarding] = useState(() => {
    // Tampilkan onboarding kalau GPS belum pernah diizinkan di device ini
    try { return localStorage.getItem("aal_gps_granted") !== "1"; } catch { return true; }
  });

  // Pantau izin lokasi agar bisa tuntun driver menyalakan GPS.
  useEffect(() => {
    let perm;
    if (navigator.permissions?.query) {
      navigator.permissions.query({ name: "geolocation" })
        .then((res) => { perm = res; setGpsState(res.state); res.onchange = () => setGpsState(res.state); })
        .catch(() => {});
    }
    return () => { if (perm) perm.onchange = null; };
  }, []);

  // watchPosition di background — simpan posisi terbaru ke cachedGps, jalan terus selama sesi
  useEffect(() => {
    if (!("geolocation" in navigator)) return;
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        cachedGps.current = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        setGpsState("granted");
        try { localStorage.setItem("aal_gps_granted", "1"); } catch {}
        setGpsOnboarding(false);
      },
      () => {},
      { enableHighAccuracy: true, maximumAge: 30000, timeout: 20000 }
    );
    return () => navigator.geolocation.clearWatch(watchId);
  }, []);

  const requestGps = () => {
    if (!("geolocation" in navigator)) { setGpsState("denied"); return; }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        cachedGps.current = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        setGpsState("granted");
        setGpsOnboarding(false);
        try { localStorage.setItem("aal_gps_granted", "1"); } catch {}
        showToast("GPS aktif! Foto checkpoint siap dicatat.");
      },
      (err) => {
        setGpsState(err && err.code === 1 ? "denied" : "prompt");
      },
      { enableHighAccuracy: true, timeout: 15000 }
    );
  };
  const [cairingTahap, setCairingTahap] = useState(0);
  const [cropData, setCropData] = useState(null); // { url, file, onDone }

  const fileRefs = useRef({});

  // Buka modal crop untuk gambar; PDF langsung lanjut tanpa crop
  // Luruskan orientasi EXIF -> JPEG upright, supaya preview & crop tidak kebalik.
  const normalizeImage = async (file) => {
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
      const c = document.createElement("canvas");
      c.width = bmp.width; c.height = bmp.height;
      c.getContext("2d").drawImage(bmp, 0, 0);
      const blob = await new Promise((res) => c.toBlob(res, "image/jpeg", 0.95));
      return blob ? new File([blob], (file.name || "img").replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" }) : file;
    } catch { return file; }
  };

  const openCrop = async (file, onDone) => {
    if (!file) return;
    // PDF -> skip crop. Sisanya (termasuk foto kamera yg type-nya kosong) -> crop.
    const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name || "");
    if (isPdf) { onDone(file); return; }
    file = await convertHeicIfNeeded(file);
    const norm = await normalizeImage(file);
    setCropData({ url: URL.createObjectURL(norm), file: norm, onDone });
  };

  const [pdfBusy, setPdfBusy] = useState(false);
  const downloadPDF = async (imgUrl, name) => {
    if (!imgUrl) return;
    if (/\.pdf$/i.test(imgUrl)) { window.open(resolveUrl(imgUrl), "_blank"); return; }
    setPdfBusy(true);
    showToast("Membuat PDF A4...");
    try {
      const jsPDF = await loadJsPDF();
      const dataUrl = await imageToA4DataUrl(resolveUrl(imgUrl));
      const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
      doc.addImage(dataUrl, "JPEG", 0, 0, 210, 297, undefined, "FAST");
      doc.save(name || "dokumen-a4.pdf");
      showToast("PDF tersimpan");
    } catch (e) {
      showToast("Gagal buat PDF", "err");
    } finally { setPdfBusy(false); }
  };

  // Real-time clock
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  // Init trip on mount (idempotent)
  useEffect(() => {
    if (!params.trip || (!params.nopol && !params.rangka)) {
      setError("Link tidak lengkap. Hubungi admin via WA 0818-631-135.");
      setLoading(false);
      return;
    }
    (async () => {
      try {
        const res = await axios.post(`${API}/trips/init`, {
          trip_id: params.trip,
          driver_id: params.driver,
          nopol: params.nopol,
          route: params.route,
          uj: params.uj,
          t1: params.t1,
          t2: params.t2,
          t3: params.t3,
          tipe_kendaraan: params.tipe,
          no_rangka: params.rangka,
          legs: params.legs,
        });
        setTrip(res.data);
      } catch (e) {
        setError("Gagal memuat data perjalanan. Coba refresh halaman.");
      } finally {
        setLoading(false);
      }
    })();
  }, [params]);

  const showToast = (msg, type="ok") => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 2800);
  };

  const showCelebration = () => {
    setCelebration(true);
    setTimeout(() => setCelebration(false), 5000);
  };

  const reload = async () => {
    if (!trip?.trip_id) return;
    try {
      const r = await axios.get(`${API}/trips/${trip.trip_id}`);
      setTrip(r.data);
    } catch {}
  };

  const submitNama = async () => {
    const n = namaInput.trim().toUpperCase();   // nama driver selalu HURUF BESAR
    if (!n) { showToast("Isi nama dulu ya", "err"); return; }
    setSavingName(true);
    try {
      const r = await axios.post(`${API}/trips/${trip.trip_id}/driver-name`, { nama: n });
      setTrip(r.data);
      showToast("Halo " + n + ", semangat ya!");
    } catch {
      showToast("Gagal simpan nama. Coba lagi.", "err");
    } finally { setSavingName(false); }
  };

  const markSOP = async () => {
    try {
      await axios.post(`${API}/trips/${trip.trip_id}/sop-read`);
      setTrip((t) => ({ ...t, sop_read: true }));
      setShowSOP(false);
      showToast("Mantap, SOP sudah dibaca!");
    } catch {}
  };

  const triggerFile = (key) => {
    const el = fileRefs.current[key];
    if (el) { el.value = ""; el.click(); }
  };

  // Ambil GPS (best-effort) + cap lokasi & waktu ke dalam foto.
  // Dipakai untuk foto awal wizard dan checkpoint harian.
  const geotagPhoto = async (file) => {
    // Coba dapat posisi fresh, fallback ke cachedGps dari watchPosition
    const gps = await new Promise((resolve) => {
      if (!("geolocation" in navigator)) return resolve(cachedGps.current);
      const timer = setTimeout(() => resolve(cachedGps.current), 5000);
      navigator.geolocation.getCurrentPosition(
        (pos) => { clearTimeout(timer); resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }); },
        () => { clearTimeout(timer); resolve(cachedGps.current); },
        { enableHighAccuracy: true, timeout: 5000, maximumAge: 60000 }
      );
    });
    const now = new Date();
    const tgl = now.toLocaleDateString("id-ID", { timeZone: "Asia/Jakarta", day: "2-digit", month: "short", year: "numeric" });
    const jam = now.toLocaleTimeString("id-ID", { timeZone: "Asia/Jakarta", hour: "2-digit", minute: "2-digit", second: "2-digit" }).replace(/[:.]/g, ".");
    const lines = [`${tgl} ${jam} WIB`];
    let alamat = "";
    if (gps) {
      const addr = await reverseGeocode(gps.lat, gps.lng);
      addr.forEach((l) => lines.push(l));
      alamat = addr.join(", ");
      if (addr.length === 0) lines.push(`${gps.lat.toFixed(5)}, ${gps.lng.toFixed(5)}`);
    }
    if (trip?.nopol) lines.push(trip.nopol);
    const stamped = await stampPhoto(file, lines);
    return { file: stamped, gps, alamat };
  };

  /* ── Antrean unggah: SIMPAN DULU, kirim di latar ─────────────────────────────
     Berlaku untuk checkpoint harian, foto awal, BASTK, dan resi. Foto/dokumen ASLI
     disimpan di HP (IndexedDB) seketika, jadi tidak hilang walau halaman di-refresh
     atau sinyal putus. Pengiriman memakai batas waktu di tiap tahap dan diulang
     otomatis (online, buka lagi aplikasi, tiap 15 dtk). Server idempotent (client_id
     untuk checkpoint & BASTK; foto awal dan resi memang menimpa), jadi kirim ulang
     tidak membuat dobel. */
  const [pendingUploads, setPendingUploads] = useState([]);
  const [sendingNow, setSendingNow] = useState(false);
  const flushing = useRef(false);
  const again = useRef("");
  const flushRef = useRef(null);
  const tripRef = useRef(trip);
  tripRef.current = trip;

  const kindOf = (x) => x.kind || "daily";
  const uploadingDaily = sendingNow && pendingUploads.some((x) => kindOf(x) === "daily");
  const uploadingBastk = sendingNow && pendingUploads.some((x) => kindOf(x) === "bastk");
  const uploadingResi = sendingNow && pendingUploads.some((x) => kindOf(x) === "resi");
  const uploadingSlots = new Set(pendingUploads.filter((x) => kindOf(x) === "initial").map((x) => x.slot));

  const queueTid = () => tripRef.current?.trip_id || params.trip || "";
  const refreshPending = async () => {
    const tid = queueTid();
    if (!tid) { setPendingUploads([]); return; }
    setPendingUploads(await UQ.list(tid));
  };

  // Siapkan foto (checkpoint & foto awal): HEIC -> JPEG, cap lokasi & waktu. Tiap tahap
  // berbatas waktu; gagal/telat -> tetap lanjut dengan foto asli (tidak menahan kiriman).
  const prepareImage = async (item) => {
    let file = item.blob instanceof File ? item.blob : new File([item.blob], item.name || "foto.jpg", { type: item.type || "image/jpeg" });
    file = await UQ.withTimeout(convertHeicIfNeeded(file), 8000, file);
    let gps = (item.meta && item.meta.gps) || cachedGps.current || null;
    if (!gps && typeof navigator !== "undefined" && "geolocation" in navigator) {
      gps = await UQ.withTimeout(new Promise((resolve) => {
        navigator.geolocation.getCurrentPosition(
          (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
          () => resolve(null),
          { enableHighAccuracy: true, timeout: 5000, maximumAge: 60000 }
        );
      }), 6000, null);
    }
    const when = new Date(item.takenAt || Date.now());
    const tgl = when.toLocaleDateString("id-ID", { timeZone: "Asia/Jakarta", day: "2-digit", month: "short", year: "numeric" });
    const jam = when.toLocaleTimeString("id-ID", { timeZone: "Asia/Jakarta", hour: "2-digit", minute: "2-digit", second: "2-digit" }).replace(/[:.]/g, ".");
    const lines = [`${tgl} ${jam} WIB`];
    let alamat = (item.meta && item.meta.alamat) || "";
    if (gps) {
      const addr = await UQ.withTimeout(reverseGeocode(gps.lat, gps.lng), 6000, []);
      addr.forEach((l) => lines.push(l));
      if (addr.length) alamat = addr.join(", ");
      else lines.push(`${gps.lat.toFixed(5)}, ${gps.lng.toFixed(5)}`);
    }
    if (tripRef.current?.nopol) lines.push(tripRef.current.nopol);
    const stamped = await stampPhoto(file, lines);
    const next = { ...item, blob: stamped, name: stamped.name || item.name, type: stamped.type || item.type, prepared: true, meta: { ...(item.meta || {}), gps, alamat } };
    await UQ.add(next);
    return next;
  };

  // Pesan sukses + perayaan BASTK/resi lengkap, sama seperti sebelum antrean.
  const afterSent = (cur, res, prevTrip) => {
    const k = kindOf(cur);
    if (k === "daily") {
      showToast(res.already
        ? "Checkpoint hari ini sudah tercatat."
        : (cur.meta && cur.meta.gps
          ? `Checkpoint + lokasi terkirim! Bonus ${fmtIDR(trip?.bonus_daily ?? 30000)} diproses.`
          : `Checkpoint terkirim (tanpa GPS). Bonus ${fmtIDR(trip?.bonus_daily ?? 30000)} diproses.`));
    } else if (k === "initial") {
      showToast("Foto " + (SLOT_LABELS[cur.slot] || cur.slot) + " tersimpan");
    } else {
      const prevComplete = !!(prevTrip?.handover?.bastk && prevTrip?.handover?.resi);
      if (!prevComplete && res.trip?.handover?.bastk && res.trip?.handover?.resi) showCelebration();
      else showToast(k === "bastk" ? "BASTK terupload" : "Foto Resi terupload");
    }
  };

  const flushQueue = async (manual) => {
    const tid = queueTid();
    if (!tid) return;
    if (flushing.current) { again.current = manual ? "m" : (again.current || "a"); return; }
    flushing.current = true;
    try {
      const items = await UQ.list(tid);
      if (items.length) setSendingNow(true);
      for (const it of items) {
        if (!manual && (it.blocked || (it.next && Date.now() < it.next))) continue;
        let cur = it;
        if (!cur.prepared) cur = await prepareImage(cur);
        const prevTrip = tripRef.current;
        const res = await UQ.sendItem(cur, { axios, api: API });
        if (res.ok) {
          await UQ.remove(cur.id);
          if (res.trip) { tripRef.current = res.trip; setTrip(res.trip); } else await reload();
          afterSent(cur, res, prevTrip);
        } else {
          const attempts = (cur.attempts || 0) + 1;
          await UQ.update(cur.id, { attempts, lastError: res.reason, blocked: !!res.fatal, next: Date.now() + UQ.backoffMs(attempts) });
        }
      }
    } catch (e) {
      /* satu item bermasalah tidak boleh mematikan antrean; dicoba lagi di putaran berikutnya */
    } finally {
      flushing.current = false;
      setSendingNow(false);
      await refreshPending();
      // Ada item baru masuk saat putaran ini berjalan -> proses sekarang, jangan tunggu 15 dtk.
      if (again.current) { const m = again.current === "m"; again.current = ""; flushRef.current && flushRef.current(m); }
    }
  };
  flushRef.current = flushQueue;

  // Pemicu kirim otomatis: trip siap (termasuk setelah refresh), sinyal kembali,
  // aplikasi dibuka lagi, dan berkala selama masih ada yang menunggu.
  useEffect(() => {
    if (!trip?.trip_id && !params.trip) return undefined;
    refreshPending().then(() => flushRef.current && flushRef.current(false));
    const go = () => flushRef.current && flushRef.current(false);
    const vis = () => { if (document.visibilityState === "visible") go(); };
    window.addEventListener("online", go);
    document.addEventListener("visibilitychange", vis);
    const iv = setInterval(async () => {
      const tid = queueTid();
      if (tid && (await UQ.list(tid)).length > 0) go();
    }, 15000);
    return () => { window.removeEventListener("online", go); document.removeEventListener("visibilitychange", vis); clearInterval(iv); };
  }, [trip?.trip_id, params.trip]); // eslint-disable-line react-hooks/exhaustive-deps

  // Masukkan ke antrean (durable). Yang digantikan (slot foto awal yang sama, resi lama)
  // atau yang DITOLAK permanen server dibuang, supaya driver tidak pernah terkunci.
  const enqueue = async (kind, file, extra) => {
    const tid = tripRef.current.trip_id;
    for (const x of await UQ.list(tid)) {
      if (kindOf(x) !== kind) continue;
      const replaces = (kind === "initial" && x.slot === extra.slot) || kind === "resi";
      if (replaces || x.blocked) await UQ.remove(x.id);
    }
    await UQ.add({
      id: UQ.newId(), tripId: tid, kind,
      blob: file, name: file.name || "foto.jpg", type: file.type || "image/jpeg",
      takenAt: Date.now(), createdAt: Date.now(), attempts: 0,
      prepared: kind === "bastk" || kind === "resi",   // scan dokumen sudah final: jangan diproses ulang
      meta: {}, ...extra,
    });
    await refreshPending();
  };

  const uploadInitial = async (slot, file) => {
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) { showToast("Foto terlalu besar (max 8MB)", "err"); return; }
    await enqueue("initial", file, { slot, meta: { gps: cachedGps.current || null } });
    showToast("Foto " + SLOT_LABELS[slot] + " tersimpan di HP. Mengirim...");
    flushRef.current && flushRef.current(true);
  };

  const uploadDaily = async (file) => {
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) { showToast("Foto terlalu besar (max 8MB)", "err"); return; }
    const waiting = (await UQ.list(trip.trip_id)).filter((x) => kindOf(x) === "daily");
    if (waiting.some((x) => !x.blocked)) {
      showToast("Foto sebelumnya masih menunggu terkirim. Tunggu sebentar.", "err");
      flushRef.current && flushRef.current(true);
      return;
    }
    await enqueue("daily", file, { meta: { status: dailyStatus || "", keterangan: dailyNote.trim(), gps: cachedGps.current || null } });
    showToast("Foto tersimpan di HP. Mengirim...");
    flushRef.current && flushRef.current(true);   // di latar, tidak ditunggu: UI langsung bebas
  };

  const uploadBastk = async (file) => {
    if (!file) return;
    if (file.size > 15 * 1024 * 1024) { showToast("File terlalu besar (max 15MB)", "err"); return; }
    // file SUDAH hasil scanner final (crop+perspektif+enhance dari CropModal): JANGAN diproses ulang.
    await enqueue("bastk", file, { meta: {} });
    showToast("Dokumen tersimpan di HP. Mengirim...");
    flushRef.current && flushRef.current(true);
  };

  const uploadResi = async (file, noResi) => {
    if (!file) return;
    await enqueue("resi", file, { meta: { noResi: (noResi || "").trim() } });
    showToast("Dokumen tersimpan di HP. Mengirim...");
    flushRef.current && flushRef.current(true);
  };

  const requestCair = async (tahap) => {
    setCairingTahap(tahap);
    try {
      const r = await axios.post(`${API}/trips/${trip.trip_id}/cair`, { tahap });
      setTrip(r.data);
      showToast("Tahap " + tahap + " diajukan. Admin akan transfer.");
    } catch (e) {
      const msg = e?.response?.data?.detail || "Belum bisa cair";
      showToast(msg, "err");
    } finally { setCairingTahap(0); }
  };

  const [albumStage, setAlbumStage] = useState("asal");
  const [albumUploading, setAlbumUploading] = useState(false);
  const uploadAlbum = async (file) => {
    if (!file) return;
    const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
    if (albumStage !== "dokumen" && isPdf) {
      showToast("PDF cuma boleh di tab Dokumen", "err");
      return;
    }
    if (file.size > 15 * 1024 * 1024) { showToast("File terlalu besar (max 15MB)", "err"); return; }
    setAlbumUploading(true);
    try {
      if (!isPdf) file = await convertHeicIfNeeded(file);
      const fd = new FormData();
      fd.append("stage", albumStage);
      fd.append("foto", file);
      fd.append("uploaded_by", "driver");
      const r = await axios.post(`${API}/trips/${trip.trip_id}/album`, fd);
      setTrip(r.data);
      showToast("Foto " + albumStageLabel(albumStage) + " terupload");
    } catch (e) {
      const msg = e?.response?.data?.detail || "Upload gagal";
      showToast(msg, "err");
    } finally { setAlbumUploading(false); }
  };
  const deleteAlbum = async (stage, photoId) => {
    if (!window.confirm("Hapus foto ini?")) return;
    try {
      const r = await axios.delete(`${API}/trips/${trip.trip_id}/album/${stage}/${photoId}`);
      setTrip(r.data);
      showToast("Foto dihapus");
    } catch {
      showToast("Gagal hapus", "err");
    }
  };

  const resetToday = async () => {
    if (!window.confirm("Reset foto hari ini? (testing only)")) return;
    try {
      const r = await axios.delete(`${API}/trips/${trip.trip_id}/daily/today`);
      setTrip(r.data);
      showToast("Foto hari ini direset");
    } catch {}
  };

  const shareWA = () => {
    const phone = "6281863115";
    const txt = `Halo Admin, lapor posisi unit ${trip?.nopol}.\nNama: ${trip?.nama_driver || "-"}\nRute: ${trip?.route || "-"}`;
    window.open(`https://wa.me/${phone}?text=${encodeURIComponent(txt)}`, "_blank");
  };

  // ── GPS ONBOARDING — fullscreen, muncul sekali sampai GPS diizinkan ──
  if (gpsOnboarding && gpsState !== "granted") {
    return (
      <div style={{ fontFamily: "-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif", background: "#0d1117", minHeight: "100vh", display: "flex", flexDirection: "column" }}>
        {/* Header */}
        <div style={{ background: "#161b22", padding: "14px 20px", display: "flex", alignItems: "center", gap: 12, borderBottom: "1px solid #21262d" }}>
          <Logo size={36} />
          <div style={{ fontWeight: 800, fontSize: 15, color: "#EF9F27" }}>Alyssa Auto Logistik</div>
        </div>

        <div style={{ flex: 1, padding: "28px 20px", display: "flex", flexDirection: "column" }}>
          {/* Title */}
          <div style={{ textAlign: "center", marginBottom: 32 }}>
            <div style={{ fontSize: 52, marginBottom: 12 }}>📍</div>
            <div style={{ fontSize: 24, fontWeight: 900, color: "#FFD060", lineHeight: 1.2, marginBottom: 8 }}>
              AKTIFKAN LOKASI DULU
            </div>
            <div style={{ fontSize: 15, color: "#8b949e", lineHeight: 1.5 }}>
              Wajib sekali saja — setelah itu GPS aktif terus otomatis
            </div>
          </div>

          {/* Steps */}
          <div style={{ display: "flex", flexDirection: "column", gap: 16, marginBottom: 32 }}>
            {[
              { no: "1", judul: "TAP TOMBOL KUNING DI BAWAH", isi: "Nanti muncul kotak izin dari HP kamu" },
              { no: "2", judul: 'PILIH "SAAT APLIKASI DIGUNAKAN"', isi: "Bukan Hanya kali ini — bukan Jangan izinkan" },
              { no: "3", judul: "SELESAI — GPS AKTIF TERUS", isi: "Semua foto checkpoint otomatis tercatat lokasinya" },
            ].map(s => (
              <div key={s.no} style={{ display: "flex", gap: 16, alignItems: "flex-start", background: "#161b22", border: "1px solid #21262d", borderRadius: 12, padding: "14px 16px" }}>
                <div style={{ minWidth: 44, height: 44, borderRadius: 10, background: "#EF9F27", color: "#000", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 900, fontSize: 22 }}>{s.no}</div>
                <div>
                  <div style={{ fontSize: 16, fontWeight: 900, color: "#e6edf3", marginBottom: 4 }}>{s.judul}</div>
                  <div style={{ fontSize: 13, color: "#8b949e", lineHeight: 1.5 }}>{s.isi}</div>
                </div>
              </div>
            ))}
          </div>

          {/* Warning box */}
          <div style={{ background: "#2d1a1a", border: "1px solid #f85149", borderRadius: 10, padding: "12px 16px", marginBottom: 24, textAlign: "center" }}>
            <div style={{ fontSize: 13, color: "#f85149", fontWeight: 700, lineHeight: 1.5 }}>
              Kalau tidak diizinkan → foto tidak ada GPS → pelanggan komplain → bonus tidak cair
            </div>
          </div>

          {gpsState === "denied" ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div style={{ background: "#3B0A0A", border: "2px solid #f85149", borderRadius: 12, padding: "16px", textAlign: "center" }}>
                <div style={{ fontSize: 18, fontWeight: 900, color: "#FF6B6B", marginBottom: 8 }}>LOKASI DIBLOKIR</div>
                <div style={{ fontSize: 14, color: "#F5C6C6", lineHeight: 1.6 }}>
                  Buka <b>Setelan HP → Aplikasi → Browser → Izin → Lokasi → Izinkan</b><br/>lalu kembali ke sini dan muat ulang halaman
                </div>
              </div>
              <button onClick={() => window.location.reload()} style={{ padding: "16px", borderRadius: 12, border: "none", background: "#f85149", color: "#fff", fontWeight: 900, fontSize: 17, cursor: "pointer" }}>
                MUAT ULANG SETELAH IZIN DIBERIKAN
              </button>
            </div>
          ) : (
            <button onClick={requestGps} style={{ padding: "20px", borderRadius: 14, border: "none", background: "#EF9F27", color: "#000", fontWeight: 900, fontSize: 19, cursor: "pointer", boxShadow: "0 4px 20px #EF9F2755" }}>
              TAP DI SINI — IZINKAN LOKASI
            </button>
          )}

          <div style={{ textAlign: "center", marginTop: 16, fontSize: 12, color: "#484f58" }}>
            Izin lokasi hanya dipakai untuk cap foto checkpoint · Tidak disimpan ke server lain
          </div>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <>
        <PendingUploadBanner items={pendingUploads} busy={sendingNow} onRetry={() => flushRef.current && flushRef.current(true)} />
        <div className="drv-loading">Memuat…</div>
      </>
    );
  }
  if (error) {
    const netFail = /^Gagal memuat/i.test(String(error));
    return (
      <div className="drv-root">
        <PendingUploadBanner items={pendingUploads} busy={sendingNow} onRetry={() => flushRef.current && flushRef.current(true)} />

        <header className="drv-header">
          <div className="drv-brand">
            <Logo size={36} />
            <div>
              <div className="drv-brand-name">Driver Checkpoint</div>
              <div className="drv-brand-sub">Alyssa Auto Logistik</div>
            </div>
          </div>
        </header>
        <div style={{ textAlign:"center", padding:"48px 24px" }} data-testid="drv-error">
          <div style={{ marginBottom:16 }}>
            <svg width="56" height="56" viewBox="0 0 56 56" fill="none"><circle cx="28" cy="28" r="26" stroke="#D4A847" strokeWidth="2"/><path d="M28 17v14M28 37h.01" stroke="#D4A847" strokeWidth="2.5" strokeLinecap="round"/></svg>
          </div>
          <h2 style={{ color:"#D4A847", marginBottom:8 }}>{netFail ? "Tidak Bisa Memuat Data" : "Link Tidak Valid"}</h2>
          <p style={{ color:"#8aa3c4", marginBottom:4 }}>{error}</p>
          <p style={{ color:"#8aa3c4", marginBottom:24 }}>
            {netFail
              ? (pendingUploads.length ? "Foto Anda aman di HP dan akan dikirim otomatis begitu sinyal kembali." : "Periksa sinyal internet, lalu refresh halaman.")
              : "Minta link yang benar dari admin PT Alyssa Auto Logistik."}
          </p>
          <a href="/" style={{ color:"#D4A847", textDecoration:"none", marginRight:16 }}>← Beranda</a>
          <a href="https://wa.me/628186311350" target="_blank" rel="noreferrer"
             style={{ background:"#16a34a", color:"#fff", padding:"8px 16px", borderRadius:8, textDecoration:"none", fontSize:14 }}>
            Hubungi via WhatsApp
          </a>
        </div>
      </div>
    );
  }
  if (!trip) {
    return <div className="drv-error">Trip tidak ditemukan.</div>;
  }

  // ===== STEP 1: NAMA (full-screen, premium) =====
  if (!trip.nama_driver) {
    return (
      <div className="drv-root drv-step-screen" data-testid="drv-name-screen">
        <div className="drv-step-card" data-testid="name-card">
          <Logo size={100} />
          <div className="drv-step-brand">ALYSSA LOGISTIK</div>
          <div className="drv-step-form">
            <div className="drv-step-greet">Halo Driver!</div>
            <div className="drv-step-greet-sub">Masukkan nama lengkap sesuai KTP</div>
            <label className="drv-step-label" htmlFor="drv-nama-input">NAMA LENGKAP</label>
            <input
              id="drv-nama-input"
              type="text"
              placeholder="Nama sesuai KTP"
              value={namaInput}
              onChange={(e) => setNamaInput(e.target.value.toUpperCase())}
              onKeyDown={(e) => { if (e.key === "Enter") submitNama(); }}
              className="drv-step-input"
              style={{ textTransform: "uppercase" }}
              autoCapitalize="characters"
              autoComplete="name"
              autoFocus
              data-testid="input-nama"
            />
            <button
              className="drv-step-cta"
              onClick={submitNama}
              disabled={savingName}
              data-testid="btn-save-nama"
            >
              {savingName ? "Menyimpan..." : "Lanjut →"}
            </button>
            <div className="drv-step-footnote">Data rekening akan diisi oleh admin</div>
          </div>
          {(isRealPlate(trip.nopol) || trip.no_rangka) && (
            <div className="drv-step-trip-pill" data-testid="drv-step-nopol">
              <span>UNIT</span><b>{isRealPlate(trip.nopol) ? trip.nopol : `Rangka ${trip.no_rangka}`}</b>
            </div>
          )}
        </div>
        {toast && (
          <div className={`drv-toast ${toast.type === "err" ? "drv-toast-err" : "drv-toast-ok"}`} data-testid="toast">
            {toast.msg}
          </div>
        )}
      </div>
    );
  }

  // ===== STEP 2: SOP (full-screen, forced) =====
  if (!trip.sop_read) {
    return (
      <div className="drv-root drv-step-screen drv-step-sop" data-testid="drv-sop-screen">
        <div className="drv-sop-banner">
          <div className="drv-sop-warn">!</div>
          <div className="drv-sop-banner-title">WAJIB BACA SEBELUM JALAN!</div>
          <div className="drv-sop-banner-sub">7 PERINTAH DRIVER ALYSSA</div>
        </div>
        <ol className="drv-sop-points">
          {SOP_POINTS.map((p, i) => (
            <li key={i} className="drv-sop-point">
              <div className="drv-sop-num">{i + 1}</div>
              <div className="drv-sop-body"><b>{p.title}:</b> {p.body}</div>
            </li>
          ))}
        </ol>
        <div className="drv-sop-emergency">
          <div className="drv-sop-emergency-icon">!</div>
          <div className="drv-sop-emergency-text">
            <b>DARURAT:</b> Jika mobil mogok atau ada kendala berat, <b>DILARANG</b> bongkar/perbaiki sendiri tanpa izin kantor! Hubungi admin: <b>0818 631 135</b>
          </div>
        </div>
        <button className="drv-sop-accept" onClick={markSOP} data-testid="btn-sop-ok">
          <span className="drv-sop-accept-emoji">✓</span>
          <div className="drv-sop-accept-text">
            <div className="drv-sop-accept-main">Saya Sudah Baca &amp; Setuju</div>
            <div className="drv-sop-accept-sub">Tap tombol ini untuk lanjut</div>
          </div>
        </button>
        {toast && (
          <div className={`drv-toast ${toast.type === "err" ? "drv-toast-err" : "drv-toast-ok"}`} data-testid="toast">
            {toast.msg}
          </div>
        )}
      </div>
    );
  }

  const hh = pad(now.getHours()), mm = pad(now.getMinutes()), ss = pad(now.getSeconds());
  const dayName = ID_DAYS[now.getDay()];

  const initial = trip.initial_photos || {};
  const initialDone = SLOT_ORDER.filter((s) => initial[s]).length;
  const allInitialDone = initialDone === 5;

  const daily = trip.daily_checkpoints || [];
  const todayStr = (() => {
    const d = new Date();
    return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
  })();
  const todayDone = daily.some((c) => c.date === todayStr);
  const dailyCount = daily.length;
  const totalBonusDaily = dailyCount * (trip.bonus_daily || 30000);

  const handover = trip.handover || { bastk: [], resi: null };
  const bastkList = handover.bastk || [];
  const resi = handover.resi;
  const handoverDone = bastkList.length > 0 && !!resi;

  const cair = trip.cair || {};

  // ── Sprint 1: Beranda + Bottom Nav (shell baru, tidak ubah logic/section di bawahnya) ──
  const albumTotal = ALBUM_STAGES.reduce((s, k) => s + (trip.album?.[k] || []).length, 0);
  const taskSteps = [
    { key: "sop", label: "Baca SOP Driver", done: true, view: null, target: null },
    { key: "foto-awal", label: "Foto Awal Kendaraan (5 foto)", done: allInitialDone, view: "legacy", target: "initial-card" },
    { key: "checkpoint", label: "Checkpoint Hari Ini", done: todayDone, view: "checkpoint", target: null },
    { key: "album", label: "Album Perjalanan", done: albumTotal > 0, view: "foto", target: null },
    { key: "dokumen", label: "BASTK & Resi", done: handoverDone, view: "dokumen", target: null },
  ];
  const doneCount = taskSteps.filter((s) => s.done).length;
  const progressPct = Math.round((doneCount / taskSteps.length) * 100);
  const nextStep = taskSteps.find((s) => !s.done) || taskSteps[taskSteps.length - 1];

  const scrollToCard = (testid) => {
    requestAnimationFrame(() => {
      setTimeout(() => {
        const el = document.querySelector(`[data-testid="${testid}"]`);
        if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 60);
    });
  };
  // "legacy" = konten lama (belum di-redesign) yang masih ditampilkan apa adanya --
  // dipakai buat jangkauan ke bagian yang belum masuk sprint mana pun (mis. Foto Awal Wajib).
  const NAV_DEFAULT_TARGET = {};
  const FULLSCREEN_VIEWS = ["beranda", "checkpoint", "foto", "dokumen"];
  const goToView = (view, explicitTarget) => {
    setActiveView(view);
    if (FULLSCREEN_VIEWS.includes(view)) { window.scrollTo({ top: 0, behavior: "smooth" }); return; }
    const target = explicitTarget || NAV_DEFAULT_TARGET[view];
    if (target) scrollToCard(target);
  };

  return (
    <>
    <PendingUploadBanner items={pendingUploads} busy={sendingNow} onRetry={() => flushRef.current && flushRef.current(true)} />
    <BerandaScreen
      trip={trip}
      progressPct={progressPct}
      doneCount={doneCount}
      totalSteps={taskSteps.length}
      taskSteps={taskSteps}
      nextStep={nextStep}
      visible={activeView === "beranda"}
      onNavigate={goToView}
    />
    <CheckpointScreen
      visible={activeView === "checkpoint"}
      onBack={() => goToView("beranda")}
      onGoFotoAwal={() => goToView("legacy", "initial-card")}
      trip={trip}
      daily={daily}
      allInitialDone={allInitialDone}
      todayDone={todayDone}
      dailyCount={dailyCount}
      totalBonusDaily={totalBonusDaily}
      dailyStatus={dailyStatus}
      setDailyStatus={setDailyStatus}
      dailyNote={dailyNote}
      setDailyNote={setDailyNote}
      uploadingDaily={uploadingDaily}
      uploadDaily={uploadDaily}
      gpsState={gpsState}
      cachedGpsPoint={cachedGps.current}
    />
    <AlbumScreen
      visible={activeView === "foto"}
      onBack={() => goToView("beranda")}
      trip={trip}
      albumStage={albumStage}
      setAlbumStage={setAlbumStage}
      albumUploading={albumUploading}
      uploadAlbum={uploadAlbum}
      deleteAlbum={deleteAlbum}
    />
    <DokumenScreen
      visible={activeView === "dokumen"}
      onBack={() => goToView("beranda")}
      trip={trip}
      bastkList={bastkList}
      resi={resi}
      handoverDone={handoverDone}
      uploadingBastk={uploadingBastk}
      uploadingResi={uploadingResi}
      openCrop={openCrop}
      uploadBastk={uploadBastk}
      uploadResi={uploadResi}
      downloadPDF={downloadPDF}
      pdfBusy={pdfBusy}
    />
    <div className="drv-root" data-testid="drv-root" style={{ display: (activeView === "beranda" || activeView === "checkpoint" || activeView === "foto" || activeView === "dokumen") ? "none" : "block", paddingBottom: 96 }}>
      {/* HEADER */}
      <header className="drv-header" data-testid="drv-header">
        <div className="drv-brand">
          <Logo size={36} />
          <div>
            <div className="drv-brand-name">Alyssa Logistik</div>
            <div className="drv-brand-sub">Driver Checkpoint</div>
          </div>
        </div>
        <div className="drv-clock" data-testid="drv-clock">
          <span className="drv-clock-time">{hh}:{mm}:{ss}</span>
          <span className="drv-clock-date">{dayName}, {todayIso()}</span>
        </div>
      </header>

      {/* TRIP INFO BANNER */}
      <section className="drv-trip-banner" data-testid="trip-banner">
        <div className="drv-nopol-wrap">
          <div className="drv-nopol-lbl">{isRealPlate(trip.nopol) ? "Nomor Polisi" : "No. Rangka"}</div>
          <div className="drv-nopol" data-testid="drv-nopol">
            {isRealPlate(trip.nopol) ? trip.nopol : (trip.no_rangka || trip.nopol || "—")}
          </div>
          {trip.tipe_kendaraan && (
            <div className="drv-tipe" data-testid="drv-tipe">
              {trip.tipe_kendaraan}
              {isRealPlate(trip.nopol) && trip.no_rangka ? <span className="drv-rangka"> · Rangka {trip.no_rangka}</span> : null}
            </div>
          )}
          {trip.route && <div className="drv-route">{trip.route}</div>}
        </div>
        <div className="drv-greet">
          <div className="drv-greet-lbl">Halo,</div>
          <div className="drv-greet-name" data-testid="drv-greet-name">{trip.nama_driver}</div>
        </div>
      </section>

      {/* PENGUMUMAN: AKTIFKAN GPS */}
      {gpsState !== "granted" ? (
        <section style={{ margin: "0 0 0", background: gpsState === "denied" ? "#3B0A0A" : "#2B1A00", borderBottom: `4px solid ${gpsState === "denied" ? "#f85149" : "#D4A847"}`, padding: "20px 20px 24px" }} data-testid="gps-banner">

          <div style={{ fontSize: 22, fontWeight: 900, color: gpsState === "denied" ? "#FF6B6B" : "#FFD060", marginBottom: 6, lineHeight: 1.2 }}>
            {gpsState === "denied" ? "GPS DIBLOKIR — HARUS DIIZINKAN" : "AKTIFKAN LOKASI SEKARANG"}
          </div>
          <div style={{ fontSize: 15, color: "#EAD9B0", marginBottom: 20, lineHeight: 1.5 }}>
            Foto checkpoint WAJIB pakai GPS. Kalau tidak aktif, lokasi tidak tercatat dan bisa kena teguran admin.
          </div>

          {gpsState === "denied" ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              {[
                "BUKA Setelan di HP kamu",
                "Cari menu APLIKASI atau IZIN APLIKASI",
                "Pilih nama Browser kamu (Chrome / Firefox dll)",
                "Tap IZIN lalu tap LOKASI",
                "Pilih IZINKAN SAAT MENGGUNAKAN APLIKASI",
                "Kembali ke halaman ini lalu MUAT ULANG",
              ].map((txt, i) => (
                <div key={i} style={{ display: "flex", gap: 14, alignItems: "flex-start" }}>
                  <div style={{ minWidth: 36, height: 36, borderRadius: 8, background: "#f85149", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 900, fontSize: 18 }}>{i + 1}</div>
                  <div style={{ fontSize: 16, fontWeight: 700, color: "#F5C6C6", lineHeight: 1.4, paddingTop: 6 }}>{txt}</div>
                </div>
              ))}
              <button onClick={() => window.location.reload()} style={{ marginTop: 8, width: "100%", padding: "16px", background: "#f85149", color: "#fff", border: "none", borderRadius: 12, fontWeight: 900, fontSize: 17, cursor: "pointer" }}>
                MUAT ULANG SETELAH IZIN DIBERIKAN
              </button>
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              {[
                "Geser layar HP dari ATAS KE BAWAH buka notifikasi cepat",
                "Cari tulisan LOKASI lalu TAP sampai menyala atau aktif",
                "Kembali ke halaman ini lalu tekan tombol kuning di bawah",
                "Muncul kotak izin — pilih yang PALING ATAS yaitu IZINKAN",
              ].map((txt, i) => (
                <div key={i} style={{ display: "flex", gap: 14, alignItems: "flex-start" }}>
                  <div style={{ minWidth: 36, height: 36, borderRadius: 8, background: "#D4A847", color: "#1A1206", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 900, fontSize: 18 }}>{i + 1}</div>
                  <div style={{ fontSize: 16, fontWeight: 700, color: "#EAD9B0", lineHeight: 1.4, paddingTop: 6 }}>{txt}</div>
                </div>
              ))}
              <button onClick={requestGps} style={{ marginTop: 8, width: "100%", padding: "16px", background: "#D4A847", color: "#1A1206", border: "none", borderRadius: 12, fontWeight: 900, fontSize: 17, cursor: "pointer" }} data-testid="btn-gps">
                TAP DI SINI UNTUK IZINKAN LOKASI
              </button>
            </div>
          )}
        </section>
      ) : (
        <div style={{ margin: "0 16px 14px", background: "#13351F", border: "1px solid #2ea043", borderRadius: 12, padding: "12px 16px", color: "#56d364", fontSize: 15, fontWeight: 700 }} data-testid="gps-ok">
          LOKASI AKTIF — foto checkpoint otomatis tercatat koordinatnya
        </div>
      )}

      {/* RUTE PENGIRIMAN (LEGS) */}
      {trip.nama_driver && Array.isArray(trip.legs) && trip.legs.length > 0 && (
        <section className="drv-card" data-testid="legs-card">
          <div className="drv-card-head"><span>Rute Pengiriman</span></div>
          <div className="drv-card-body drv-legs">
            {trip.legs.map((leg, i) => (
              <div key={i} className="drv-leg-row" data-testid={`leg-${i}`}>
                <div className="drv-leg-num">{i + 1}</div>
                <div className="drv-leg-info">
                  <div className="drv-leg-jalur">{leg.jalur || "—"}</div>
                  <div className="drv-leg-route">
                    <span>{leg.asal || "?"}</span>
                    <span className="drv-leg-arrow">→</span>
                    <span>{leg.tujuan || "?"}</span>
                  </div>
                  {leg.kapal && <div className="drv-leg-vendor">{leg.kapal}</div>}
                </div>
                <span className={`drv-leg-status drv-leg-status-${(leg.status||"menunggu").toLowerCase().replace(/\s+/g,"-")}`}>
                  {leg.status || "Menunggu"}
                </span>
              </div>
            ))}
            <div className="drv-note">Status leg di-update oleh admin saat unit jalan/tiba. Driver fokus upload foto &amp; dokumen.</div>
          </div>
        </section>
      )}

      {/* BACA ULANG SOP (kecil, opsional) */}
      <section className="drv-card" data-testid="sop-card">
        <div className="drv-card-head">
          <span>SOP Driver</span>
          <span className="drv-pill drv-pill-ok">Sudah Dibaca</span>
        </div>
        <div className="drv-card-body">
          <button className="drv-btn drv-btn-ghost" onClick={() => setShowSOP(true)} data-testid="btn-baca-sop">
            Baca Ulang SOP
          </button>
        </div>
      </section>

      {/* INITIAL PHOTOS (5 foto wajib) */}
      {trip.nama_driver && (
        <section className="drv-card" data-testid="initial-card">
          <div className="drv-card-head">
            <span>Foto Awal Wajib ({initialDone}/5)</span>
            {allInitialDone && <span className="drv-pill drv-pill-ok">Lengkap</span>}
          </div>
          <div className="drv-card-body">
            {/* input kamera tersembunyi untuk tiap slot */}
            {SLOT_GUIDE_ORDER.map((slot) => (
              <input
                key={slot}
                ref={(el) => fileRefs.current[`init-${slot}`] = el}
                type="file" accept="image/*" capture="environment"
                onChange={(e) => uploadInitial(slot, e.target.files?.[0])}
                style={{ display: "none" }}
              />
            ))}

            {!allInitialDone ? (() => {
              const idx = SLOT_GUIDE_ORDER.findIndex((s) => !initial[s]);
              const slot = SLOT_GUIDE_ORDER[idx];
              const g = SLOT_GUIDE[slot];
              const isUp = uploadingSlots.has(slot);
              const doneSlots = SLOT_GUIDE_ORDER.filter((s) => initial[s]);
              return (
                <div data-testid="init-wizard">
                  <div style={{ display: "flex", gap: 6, marginBottom: 12 }}>
                    {SLOT_GUIDE_ORDER.map((s, i) => (
                      <div key={s} style={{ flex: 1, height: 6, borderRadius: 4, background: initial[s] ? "#56d364" : (i === idx ? "#D4A847" : "rgba(255,255,255,0.13)") }} />
                    ))}
                  </div>
                  <div style={{ textAlign: "center", color: "#9FB2CC", fontSize: 13, marginBottom: 4 }}>Foto {idx + 1} dari 5</div>
                  <div style={{ textAlign: "center", fontSize: 64, lineHeight: 1.1, margin: "6px 0" }}>{g.emoji}</div>
                  <div style={{ textAlign: "center", fontSize: 22, fontWeight: 700, color: "#fff", marginBottom: 12 }}>{g.title}</div>
                  <div style={{ background: "rgba(212,168,71,0.08)", border: "1.5px solid #D4A847", borderRadius: 12, padding: "12px 14px", marginBottom: 16 }}>
                    {g.tips.map((tip, i) => (
                      <div key={i} style={{ display: "flex", alignItems: "center", gap: 9, color: "#EAD9B0", fontSize: 14.5, padding: "3px 0" }}>
                        <span style={{ fontSize: 16 }}>{i === 0 ? "📍" : "📸"}</span><b>{tip}</b>
                      </div>
                    ))}
                  </div>
                  <button
                    onClick={() => triggerFile(`init-${slot}`)}
                    disabled={isUp}
                    style={{ width: "100%", padding: "15px", background: "#1DB954", color: "#fff", border: "none", borderRadius: 12, fontWeight: 700, fontSize: 17, cursor: "pointer" }}
                    data-testid={`btn-slot-${slot}`}
                  >
                    📸 {isUp ? "Mengirim..." : "Ambil Foto Sekarang"}
                  </button>
                  <CameraHelp />
                  {doneSlots.length > 0 && (
                    <div style={{ display: "flex", gap: 8, marginTop: 16, flexWrap: "wrap" }}>
                      {doneSlots.map((s) => (
                        <button key={s} onClick={() => triggerFile(`init-${s}`)} title={`Ganti ${SLOT_LABELS[s]}`}
                          style={{ position: "relative", border: "1.5px solid #2ea043", borderRadius: 8, padding: 0, background: "none", cursor: "pointer", width: 58, height: 58, overflow: "hidden" }}>
                          <img src={resolveUrl(initial[s].url)} alt={s} style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
                          <span style={{ position: "absolute", top: 2, right: 2, background: "#2ea043", color: "#fff", borderRadius: "50%", width: 16, height: 16, fontSize: 11, display: "flex", alignItems: "center", justifyContent: "center" }}>✓</span>
                        </button>
                      ))}
                    </div>
                  )}
                  <div className="drv-note" style={{ marginTop: 14 }}>Setelah 5 foto lengkap, Tahap 1 (Rp {(trip.t1||0).toLocaleString("id-ID")}) langsung cair.</div>
                </div>
              );
            })() : (
              <div data-testid="init-done">
                <div style={{ textAlign: "center", color: "#56d364", fontSize: 15, fontWeight: 700, marginBottom: 12 }}>✓ Semua 5 foto sudah lengkap!</div>
                <div className="drv-slot-grid">
                  {SLOT_GUIDE_ORDER.map((slot) => (
                    <div key={slot} className="drv-slot drv-slot-done" data-testid={`slot-${slot}`}>
                      <img src={resolveUrl(initial[slot].url)} alt={slot} />
                      <div className="drv-slot-check">✓</div>
                      <button className="drv-slot-overlay" onClick={() => triggerFile(`init-${slot}`)} data-testid={`btn-slot-${slot}`}>
                        <div className="drv-slot-label">{SLOT_LABELS[slot]}</div>
                        <div className="drv-slot-cta">Ganti Foto</div>
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      {/* ALBUM PERJALANAN (Asal / Dalam Kapal / Tujuan / Dokumen) */}
      {trip.nama_driver && (
        <section className="drv-card" data-testid="album-card">
          <div className="drv-card-head">
            <span>Album Perjalanan</span>
            <span className="drv-pill drv-pill-ready">{(trip.album?.[albumStage] || []).length} foto</span>
          </div>
          <div className="drv-album-tabs" role="tablist">
            {ALBUM_STAGES.map((s) => (
              <button
                key={s}
                role="tab"
                className={`drv-album-tab ${albumStage === s ? "active" : ""}`}
                onClick={() => setAlbumStage(s)}
                data-testid={`album-tab-${s}`}
              >
                <span>{albumStageLabel(s)}</span>
                <span className="drv-album-tab-count">{(trip.album?.[s] || []).length}</span>
              </button>
            ))}
          </div>
          <div className="drv-card-body">
            <input
              ref={(el) => fileRefs.current["album"] = el}
              type="file"
              accept={albumStage === "dokumen" ? "image/*,application/pdf" : "image/*"}
              capture={undefined}
              onChange={(e) => uploadAlbum(e.target.files?.[0])}
              style={{ display: "none" }}
            />
            {(trip.album?.[albumStage] || []).length === 0 ? (
              <div className="drv-album-empty">
                <div>Belum ada foto {albumStageLabel(albumStage)}.</div>
              </div>
            ) : (
              <div className="drv-album-grid" data-testid={`album-grid-${albumStage}`}>
                {(trip.album[albumStage] || []).map((p) => {
                  const isPdf = (p.url || "").toLowerCase().endsWith(".pdf");
                  return (
                    <div key={p.id} className="drv-album-item" data-testid={`album-item-${p.id}`}>
                      <a href={resolveUrl(p.url)} target="_blank" rel="noreferrer">
                        {isPdf
                          ? <div className="drv-doc-pdf">PDF</div>
                          : <img src={resolveUrl(p.url)} alt={albumStage} />}
                      </a>
                      <button
                        className="drv-album-del"
                        onClick={() => deleteAlbum(albumStage, p.id)}
                        data-testid={`btn-del-${p.id}`}
                        title="Hapus foto"
                      >×</button>
                    </div>
                  );
                })}
              </div>
            )}
            <button
              className="drv-btn drv-btn-blue drv-btn-block"
              onClick={() => triggerFile("album")}
              disabled={albumUploading}
              data-testid={`btn-album-upload-${albumStage}`}
            >
              {albumUploading
                ? "Mengupload..."
                : (albumStage === "dokumen"
                    ? "Tambah Foto / PDF Dokumen"
                    : `Tambah Foto ${albumStageLabel(albumStage)}`)}
            </button>
            <div className="drv-note">
              {albumStage === "dokumen"
                ? "Upload foto/PDF dokumen seperti surat jalan, BAST, copy STNK, dll. Admin & pelanggan akan lihat di sini."
                : "Foto di tahap ini langsung muncul di PO Admin & dilihat pelanggan via link tracking."}
            </div>
          </div>
        </section>
      )}

      {/* REMINDER 06:00 WIB — kalau hari ini belum upload */}
      {trip.nama_driver && allInitialDone && !todayDone && (() => {
        const wibNow = new Date(Date.now() + (new Date().getTimezoneOffset() + 7 * 60) * 60000);
        const wibHour = wibNow.getHours();
        const isWindow = wibHour >= 6 && wibHour < 18;
        const isLate = wibHour >= 18;
        return (
          <section className={`drv-reminder ${isLate ? "drv-reminder-late" : (isWindow ? "drv-reminder-now" : "drv-reminder-soon")}`} data-testid="daily-reminder">
            <div className="drv-reminder-icon">{isLate ? "!" : (isWindow ? "CAM" : "~")}</div>
            <div className="drv-reminder-text">
              <b>
                {isLate ? "TERLAMBAT! Foto deadline lewat" : (isWindow ? "WAKTUNYA FOTO CHECKPOINT" : "Reminder Besok Pagi")}
              </b>
              <div>
                {isLate
                  ? "Window 06:00–18:00 WIB sudah lewat. Tetap foto sekarang untuk catat lokasi, tapi bonus harian besok ya."
                  : (isWindow
                      ? `Window aktif sampai 18:00 WIB. Sisa ${17 - wibHour} jam lagi. Tap kamera di bawah!`
                      : `Jangan lupa foto checkpoint besok jam 06:00–18:00 WIB untuk dapat bonus ${fmtIDR(trip?.bonus_daily ?? 30000)}.`)}
              </div>
            </div>
          </section>
        );
      })()}

      {/* DAILY CHECKPOINT */}
      {trip.nama_driver && allInitialDone && (
        <section className="drv-card drv-card-checkpoint" data-testid="daily-card">
          <div className="drv-checkpoint-stats">
            <div className="drv-checkpoint-count" data-testid="daily-count">{dailyCount}</div>
            <div className="drv-checkpoint-lbl">Foto Checkpoint Terkirim</div>
            <div className="drv-checkpoint-bonus">Total bonus foto: <b>{fmtIDR(totalBonusDaily)}</b></div>
          </div>

          <input
            ref={(el) => fileRefs.current["daily"] = el}
            type="file"
            accept="image/*"
            capture="environment"
            onChange={(e) => uploadDaily(e.target.files?.[0])}
            style={{ display: "none" }}
          />

          {/* Status + keterangan inputs (sebelum tap tombol kamera) */}
          {!todayDone && (
            <div className="drv-daily-form" data-testid="daily-status-form">
              <label className="drv-step-label">STATUS PERJALANAN</label>
              <select
                className="drv-step-input"
                value={dailyStatus}
                onChange={(e) => setDailyStatus(e.target.value)}
                data-testid="select-daily-status"
              >
                <option value="Berangkat">Berangkat</option>
                <option value="Checkpoint 1">Checkpoint 1</option>
                <option value="Checkpoint 2">Checkpoint 2</option>
                <option value="Checkpoint 3">Checkpoint 3</option>
                <option value="Tiba Tujuan">Tiba Tujuan</option>
              </select>
              <label className="drv-step-label" style={{ marginTop: 8 }}>KETERANGAN (OPSIONAL)</label>
              <input
                type="text"
                className="drv-step-input"
                placeholder="Cth: Sudah lewat Cikampek, lalin lancar"
                value={dailyNote}
                onChange={(e) => setDailyNote(e.target.value)}
                maxLength={200}
                data-testid="input-daily-note"
              />
            </div>
          )}

          <button
            className={`drv-daily-btn ${todayDone ? "drv-daily-done" : ""}`}
            onClick={() => !todayDone && triggerFile("daily")}
            disabled={uploadingDaily || todayDone}
            data-testid="btn-daily"
          >
            <div className="drv-daily-icon">
              <svg width="28" height="28" viewBox="0 0 28 28" fill="none" aria-hidden><path d="M4 10.5c0-1.1.9-2 2-2h1.5l1.5-2.5h10L20.5 8.5H22c1.1 0 2 .9 2 2V21c0 1.1-.9 2-2 2H6c-1.1 0-2-.9-2-2V10.5z" stroke="currentColor" strokeWidth="1.8"/><circle cx="14" cy="15" r="3.5" stroke="currentColor" strokeWidth="1.8"/></svg>
            </div>
            <div className="drv-daily-text">
              {uploadingDaily ? "Mengupload..." : (todayDone ? "SUDAH HARI INI ✅" : "BELUM HARI INI")}
            </div>
          </button>

          {todayDone ? (
            <div className="drv-alert drv-alert-ok">
              <b>✓ Foto hari ini sudah terkirim!</b>
              <div>Bonus {fmtIDR(trip.bonus_daily ?? 30000)} sedang diproses. Foto lagi besok jam 06.00 – 18.00 sore.</div>
            </div>
          ) : (
            <div className="drv-alert drv-alert-info">
              <b>Belum ada foto hari ini.</b>
              <div>Foto depan kendaraan (NoPol kelihatan) untuk klaim bonus {fmtIDR(trip.bonus_daily ?? 30000)}.</div>
            </div>
          )}
          {!todayDone ? <CameraHelp /> : null}

          <button className="drv-btn drv-btn-wa" onClick={shareWA} data-testid="btn-wa">Kirim Lokasi ke Admin via WA</button>
          <button className="drv-btn drv-btn-tester" onClick={resetToday} data-testid="btn-reset-today">↺ Reset Foto Hari Ini (tester)</button>

          <div className="drv-bonus-kerajinan">
            <div className="drv-bonus-lbl">BONUS KERAJINAN</div>
            <div className="drv-bonus-amt">+{fmtIDR(trip.bonus_kerajinan || 150000)}</div>
            <div className="drv-bonus-note">Kalau rajin foto tiap hari sampai tiba</div>
          </div>
        </section>
      )}

      {/* PROOF OF DELIVERY (Daily checkpoint list with map+info) */}
      {trip.nama_driver && daily.length > 0 && (
        <section className="drv-card" data-testid="pod-card-list">
          <div className="drv-card-head">
            <span>Proof of Delivery</span>
            <span className="drv-pill drv-pill-ok">{daily.length} checkpoint</span>
          </div>
          <div className="drv-card-body drv-pod-list">
            {[...daily].slice().reverse().map((cp, i) => (
              <PoDCard
                key={cp.id}
                photo={cp}
                backendUrl={BACKEND_URL}
                namaDriver={trip.nama_driver}
                nopol={trip.nopol}
                dayIndex={daily.length - 1 - i}
              />
            ))}
          </div>
        </section>
      )}

      {/* PENCAIRAN UANG JALAN */}
      {trip.nama_driver && (
        <section className="drv-card" data-testid="cair-card">
          <div className="drv-card-head"><span>Pencairan Uang Jalan</span></div>
          <div className="drv-card-body drv-cair-list">
            <TahapCard
              num={1}
              color="green"
              title="Tahap 1 — Cair Saat Mulai"
              amount={trip.t1}
              note="Upload 5 foto kendaraan awal — langsung cair"
              cair={!!cair["1"]}
              ready={allInitialDone}
              onCair={() => requestCair(1)}
              loading={cairingTahap === 1}
              testid="tahap-1"
            />
            <TahapCard
              num={2}
              color="blue"
              title="Tahap 2 — Tengah Jalan"
              amount={trip.t2}
              note="Sudah jalan beberapa hari dengan foto rutin"
              cair={!!cair["2"]}
              ready={dailyCount >= 2}
              onCair={() => requestCair(2)}
              loading={cairingTahap === 2}
              testid="tahap-2"
            />
            <TahapCard
              num={3}
              color="gold"
              title="Tahap 3 — Saat Tiba + Bonus"
              amount={trip.t3}
              extra={trip.bonus_kerajinan}
              note="Upload BASTK & Resi dulu untuk cair Tahap 3"
              cair={!!cair["3"]}
              ready={handoverDone}
              onCair={() => requestCair(3)}
              loading={cairingTahap === 3}
              testid="tahap-3"
            />
          </div>
        </section>
      )}

      {/* HANDOVER (BASTK + Resi) */}
      {trip.nama_driver && (
        <section className="drv-card" data-testid="handover-card">
          <div className="drv-card-head">
            <span>Serah Terima Akhir</span>
            {handoverDone && <span className="drv-pill drv-pill-ok">Lengkap ✓</span>}
          </div>
          <div className="drv-card-body">

            {/* PANDUAN VISUAL SERAH TERIMA */}
            {!handoverDone && (
              <div style={{ background: "#0a1628", border: "1.5px solid #EF9F27", borderRadius: 14, padding: "18px 16px", marginBottom: 20 }}>
                <div style={{ color: "#EF9F27", fontWeight: 900, fontSize: 15, marginBottom: 14, textTransform: "uppercase", letterSpacing: 1 }}>
                  PANDUAN SERAH TERIMA — 3 LANGKAH
                </div>

                {/* Step 1 */}
                <div style={{ display: "flex", gap: 14, marginBottom: 16, alignItems: "flex-start" }}>
                  <div style={{ minWidth: 36, height: 36, background: bastkList.length > 0 ? "#1DB954" : "#EF9F27", borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 900, fontSize: 18, color: "#000", flexShrink: 0 }}>
                    {bastkList.length > 0 ? "✓" : "1"}
                  </div>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontWeight: 800, fontSize: 15, color: bastkList.length > 0 ? "#1DB954" : "#fff", marginBottom: 4 }}>
                      FOTO SURAT BASTK
                    </div>
                    <div style={{ fontSize: 13, color: "#aaa", lineHeight: 1.6 }}>
                      Minta pelanggan <b style={{ color: "#fff" }}>tanda tangan + stempel</b> di surat BASTK.<br/>
                      Letakkan surat di permukaan datar, <b style={{ color: "#fff" }}>foto seluruh halaman jelas terbaca</b>.<br/>
                      Kalau ada 2 lembar, foto masing-masing.
                    </div>
                    {/* Visual mock of document */}
                    <div style={{ marginTop: 10, background: "#fff", borderRadius: 8, padding: "10px 12px", display: "flex", gap: 10, alignItems: "center" }}>
                      <div style={{ width: 44, height: 58, background: "#f0f0f0", border: "1.5px solid #ccc", borderRadius: 4, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "flex-end", padding: "4px 0" }}>
                        <div style={{ width: 32, height: 3, background: "#999", borderRadius: 2, marginBottom: 3 }} />
                        <div style={{ width: 28, height: 3, background: "#999", borderRadius: 2, marginBottom: 3 }} />
                        <div style={{ width: 20, height: 3, background: "#EF9F27", borderRadius: 2, marginBottom: 5 }} />
                        <div style={{ width: 18, height: 10, background: "#e74c3c", borderRadius: 2, opacity: 0.7 }} />
                      </div>
                      <div style={{ fontSize: 12, color: "#333", lineHeight: 1.7 }}>
                        <div>✔ Tanda tangan terlihat</div>
                        <div>✔ Stempel ada</div>
                        <div>✔ Tulisan terbaca jelas</div>
                        <div>✔ Semua sudut masuk frame</div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Step 2 */}
                <div style={{ display: "flex", gap: 14, marginBottom: 16, alignItems: "flex-start" }}>
                  <div style={{ minWidth: 36, height: 36, background: "#1a2740", border: "2px solid #2a4a7f", borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 900, fontSize: 18, color: "#7fa8d4", flexShrink: 0 }}>
                    2
                  </div>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontWeight: 800, fontSize: 15, color: "#fff", marginBottom: 4 }}>KIRIM BERKAS ASLI via JNE / J&T</div>
                    <div style={{ fontSize: 13, color: "#aaa", lineHeight: 1.6 }}>
                      Masukkan <b style={{ color: "#fff" }}>BASTK asli + copy STNK</b> ke dalam amplop.<br/>
                      Kirim ke kantor PT Alyssa dalam <b style={{ color: "#EF9F27" }}>1–2 hari kerja</b> setelah serah terima.<br/>
                      Alamat tujuan: <b style={{ color: "#fff" }}>tanyakan ke admin via WA 0818 631 135</b>
                    </div>
                  </div>
                </div>

                {/* Step 3 */}
                <div style={{ display: "flex", gap: 14, alignItems: "flex-start" }}>
                  <div style={{ minWidth: 36, height: 36, background: resi ? "#1DB954" : "#1a2740", border: resi ? "none" : "2px solid #2a4a7f", borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 900, fontSize: 18, color: resi ? "#000" : "#7fa8d4", flexShrink: 0 }}>
                    {resi ? "✓" : "3"}
                  </div>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontWeight: 800, fontSize: 15, color: resi ? "#1DB954" : "#fff", marginBottom: 4 }}>FOTO RESI PENGIRIMAN</div>
                    <div style={{ fontSize: 13, color: "#aaa", lineHeight: 1.6 }}>
                      Setelah paket dikirim, <b style={{ color: "#fff" }}>foto struk/resi dari JNE atau J&T</b>.<br/>
                      Upload foto resi di bawah — <b style={{ color: "#EF9F27" }}>Tahap 3 langsung cair!</b>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* BASTK UPLOAD */}
            <div className="drv-handover-block">
              <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 6 }}>
                <div style={{ fontWeight: 800, fontSize: 15, color: bastkList.length > 0 ? "#1DB954" : "#fff" }}>
                  {bastkList.length > 0 ? "✓ BASTK Terupload" : "LANGKAH 1 — Foto BASTK"}
                </div>
                <span style={{ fontSize: 12, color: "#888" }}>({bastkList.length}/6 foto)</span>
              </div>
              {bastkList.length === 0 && (
                <div style={{ background: "#0d1a0d", border: "1px dashed #2ea043", borderRadius: 10, padding: "12px 14px", marginBottom: 12, fontSize: 13, color: "#aaa", lineHeight: 1.7 }}>
                  Foto surat BASTK yang sudah <b style={{ color: "#fff" }}>ditandatangani pelanggan dan ada stempelnya</b>. Kalau ada 2 halaman, foto keduanya.
                </div>
              )}
              <div className="drv-doc-grid">
                {bastkList.map((b, i) => (
                  <DocThumb key={b.id} url={b.url} label={`BASTK ${i + 1}`} className="drv-doc-thumb" />
                ))}
                {bastkList.length < 6 && (
                  <>
                    <input
                      ref={(el) => fileRefs.current["bastk"] = el}
                      type="file"
                      accept="image/*,application/pdf"
                      capture="environment"
                      onChange={(e) => openCrop(e.target.files?.[0], uploadBastk)}
                      style={{ display: "none" }}
                    />
                    <button onClick={() => triggerFile("bastk")} disabled={uploadingBastk} data-testid="btn-add-bastk"
                      style={{ width: "100%", padding: "18px 14px", background: "#0d2a0d", border: "2.5px dashed #2ea043", borderRadius: 14, cursor: "pointer", display: "flex", flexDirection: "column", alignItems: "center", gap: 8 }}>
                      <div style={{ fontSize: 36 }}>📷</div>
                      <div style={{ background: "#2ea043", color: "#fff", fontWeight: 900, fontSize: 15, padding: "6px 18px", borderRadius: 8, letterSpacing: 1 }}>
                        {uploadingBastk ? "Upload..." : "▼ FOTO SCAN DI SINI ▼"}
                      </div>
                      <div style={{ fontSize: 11, color: "#aaa" }}>Tap untuk buka kamera / galeri</div>
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* RESI UPLOAD */}
            <div className="drv-handover-block">
              <div style={{ fontWeight: 800, fontSize: 15, color: resi ? "#1DB954" : "#fff", marginBottom: 6 }}>
                {resi ? "✓ Resi Terupload" : "LANGKAH 3 — Foto Resi JNE / J&T"}
              </div>
              {!resi && (
                <div style={{ background: "#1a1400", border: "1px dashed #EF9F27", borderRadius: 10, padding: "12px 14px", marginBottom: 12, fontSize: 13, color: "#aaa", lineHeight: 1.7 }}>
                  Setelah kirim berkas via ekspedisi, <b style={{ color: "#EF9F27" }}>foto struk resinya</b>. Pastikan <b style={{ color: "#fff" }}>nomor resi dan nama tujuan kelihatan</b>.
                </div>
              )}
              <input
                ref={(el) => fileRefs.current["resi"] = el}
                type="file"
                accept="image/*,application/pdf"
                capture="environment"
                onChange={(e) => openCrop(e.target.files?.[0], uploadResi)}
                style={{ display: "none" }}
              />
              {resi ? (
                <div className="drv-resi-done">
                  <DocThumb url={resi.url} label="Resi Pengiriman" />

                  <button className="drv-btn drv-btn-ghost" onClick={() => triggerFile("resi")} disabled={uploadingResi} data-testid="btn-replace-resi">
                    {uploadingResi ? "Upload..." : "Ganti Foto"}
                  </button>
                  <button className="drv-btn" onClick={() => downloadPDF(resi.url, "resi-a4.pdf")} disabled={pdfBusy}
                    style={{ background: "#EF9F27", color: "#1a1208", fontWeight: 800, border: "none" }} data-testid="btn-pdf-resi">
                    {pdfBusy ? "Membuat..." : "📄 Download PDF"}
                  </button>
                </div>
              ) : (
                <button
                  onClick={() => triggerFile("resi")}
                  disabled={uploadingResi}
                  data-testid="btn-upload-resi"
                  style={{ width: "100%", padding: "18px 14px", background: "#1a1400", border: "2.5px dashed #EF9F27", borderRadius: 14, cursor: "pointer", display: "flex", flexDirection: "column", alignItems: "center", gap: 8 }}
                >
                  <div style={{ fontSize: 36 }}>🧾</div>
                  <div style={{ background: "#EF9F27", color: "#000", fontWeight: 900, fontSize: 15, padding: "6px 18px", borderRadius: 8, letterSpacing: 1 }}>
                    {uploadingResi ? "Uploading..." : "▼ FOTO SCAN DI SINI ▼"}
                  </div>
                  <div style={{ fontSize: 11, color: "#aaa" }}>Tap untuk buka kamera / galeri</div>
                </button>
              )}
            </div>

            {/* STATUS SERAH TERIMA */}
            {handoverDone && (
              <div style={{ background: "#0d1a0d", border: "2px solid #1DB954", borderRadius: 14, padding: "16px", textAlign: "center" }}>
                <div style={{ fontSize: 32, marginBottom: 8 }}>🎉</div>
                <div style={{ fontWeight: 900, fontSize: 18, color: "#1DB954", marginBottom: 6 }}>SERAH TERIMA LENGKAP!</div>
                <div style={{ fontSize: 13, color: "#aaa", lineHeight: 1.7 }}>
                  BASTK & Resi sudah terupload.<br/>
                  Admin sedang memproses pencairan <b style={{ color: "#EF9F27" }}>Tahap 3 + Bonus</b>.
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      <footer className="drv-footer">
        PT Alyssa Auto Logistik · 0818 631 135<br/>
        <span style={{ opacity: 0.55 }}>v2.4 Driver Checkpoint</span>
      </footer>

      {/* SOP MODAL — Premium full-screen design */}
      {showSOP && (
        <div className="drv-sop-overlay" data-testid="sop-modal">
          <div className="drv-sop-screen">
            <div className="drv-sop-banner">
              <div className="drv-sop-warn">!</div>
              <div className="drv-sop-banner-title">WAJIB BACA SEBELUM JALAN!</div>
              <div className="drv-sop-banner-sub">7 PERINTAH DRIVER ALYSSA</div>
            </div>
            <ol className="drv-sop-points">
              {SOP_POINTS.map((p, i) => (
                <li key={i} className="drv-sop-point">
                  <div className="drv-sop-num">{i + 1}</div>
                  <div className="drv-sop-body">
                    <b>{p.title}:</b> {p.body}
                  </div>
                </li>
              ))}
            </ol>
            <div className="drv-sop-emergency">
              <div className="drv-sop-emergency-icon">!</div>
              <div className="drv-sop-emergency-text">
                <b>DARURAT:</b> Jika mobil mogok atau ada kendala berat, <b>DILARANG</b> bongkar/perbaiki sendiri tanpa izin kantor! Hubungi admin: <b>0818 631 135</b>
              </div>
            </div>
            <button className="drv-sop-accept" onClick={markSOP} data-testid="btn-sop-ok">
              <span className="drv-sop-accept-emoji">✓</span>
              <div className="drv-sop-accept-text">
                <div className="drv-sop-accept-main">Saya Sudah Baca &amp; Setuju</div>
                <div className="drv-sop-accept-sub">Tap tombol ini untuk lanjut</div>
              </div>
            </button>
          </div>
        </div>
      )}

    </div>

    {/* Dipindah ke luar drv-root (bukan di-nest di dalamnya) supaya tetap kelihatan
        biarpun drv-root lagi disembunyikan (activeView beranda/checkpoint/foto/dokumen) --
        toast/celebration/CropModal dipakai bareng2 sama layar2 baru di atas juga. */}
    {celebration && (
      <div style={{
        position: "fixed", top: 0, left: 0, right: 0, zIndex: 9999,
        background: "linear-gradient(135deg, #1a7a3c, #2ea043)",
        color: "#fff", textAlign: "center",
        padding: "22px 20px",
        boxShadow: "0 4px 24px rgba(0,0,0,0.5)",
        fontSize: 17, fontWeight: 800, letterSpacing: 0.3,
      }}>
        🎉 SELESAI! Berkas lengkap. Bonus diproses admin!
      </div>
    )}

    {toast && (
      <div className={`drv-toast ${toast.type === "err" ? "drv-toast-err" : "drv-toast-ok"}`} data-testid="toast">
        {toast.msg}
      </div>
    )}
    {cropData && (
      <CropModal
        url={cropData.url}
        file={cropData.file}
        onCancel={() => { URL.revokeObjectURL(cropData.url); setCropData(null); }}
        onConfirm={(out) => { URL.revokeObjectURL(cropData.url); const done = cropData.onDone; setCropData(null); done(out); }}
      />
    )}
    <BottomNav active={activeView} onChange={goToView} />
    </>
  );
}

/* ── Sprint 1: Beranda premium (task-flow, bukan dashboard penuh menu) ──
   Cuma nampilin 1 fokus: progress perjalanan & tugas berikutnya yang harus
   dikerjakan. Ngambil data dari state trip yang sama, gak nyentuh logic apa pun. */
function BerandaScreen({ trip, progressPct, doneCount, totalSteps, taskSteps, nextStep, visible, onNavigate }) {
  if (!visible) return null;
  const hour = new Date().getHours();
  const greeting = hour < 11 ? "Selamat Pagi" : hour < 15 ? "Selamat Siang" : hour < 18 ? "Selamat Sore" : "Selamat Malam";
  const allDone = progressPct >= 100;

  return (
    <div
      className="drv2-beranda"
      data-testid="beranda-screen"
      style={{
        minHeight: "100vh", background: "#0A0E1A", color: "#F1F5F9",
        maxWidth: 560, margin: "0 auto", padding: "28px 20px 120px",
        fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Helvetica Neue', sans-serif",
      }}
    >
      {/* Greeting */}
      <div style={{ marginBottom: 22 }}>
        <div style={{ fontSize: 14, color: "#94A3B8", fontWeight: 600 }}>{greeting},</div>
        <div style={{ fontSize: 27, fontWeight: 800, color: "#fff", marginTop: 2, letterSpacing: -0.3 }} data-testid="beranda-nama">
          {trip.nama_driver || "Driver"}
        </div>
      </div>

      {/* Progress card */}
      <div
        style={{
          background: "linear-gradient(135deg, #2563EB 0%, #1D4ED8 100%)",
          borderRadius: 24, padding: 24, marginBottom: 16,
          boxShadow: "0 10px 32px rgba(37,99,235,0.35)",
        }}
        data-testid="beranda-progress"
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
          <div>
            <div style={{ fontSize: 12, color: "rgba(255,255,255,0.75)", fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.6 }}>
              Progress Perjalanan
            </div>
            <div style={{ fontSize: 38, fontWeight: 900, color: "#fff", marginTop: 4, letterSpacing: -1 }}>{progressPct}%</div>
          </div>
          <div style={{ fontSize: 13, color: "#fff", fontWeight: 700, background: "rgba(255,255,255,0.18)", borderRadius: 12, padding: "7px 13px", whiteSpace: "nowrap" }}>
            {doneCount}/{totalSteps} tugas
          </div>
        </div>
        <div style={{ marginTop: 18, height: 9, background: "rgba(255,255,255,0.22)", borderRadius: 999, overflow: "hidden" }}>
          <div style={{ height: "100%", width: `${progressPct}%`, background: "#fff", borderRadius: 999, transition: "width .6s cubic-bezier(.4,0,.2,1)" }} />
        </div>
      </div>

      {/* Trip info card */}
      <div style={{ background: "#131A2C", border: "1px solid #1E293B", borderRadius: 20, padding: 20, marginBottom: 16 }} data-testid="beranda-tripinfo">
        <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 16 }}>
          <div style={{ width: 38, height: 38, borderRadius: 12, background: "#0C2D52", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
            <MapPin size={19} color="#60A5FA" />
          </div>
          <div style={{ fontSize: 15, fontWeight: 700, color: "#E2E8F0", lineHeight: 1.35 }}>{trip.route || "Rute belum diisi"}</div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <div style={{ width: 38, height: 38, borderRadius: 12, background: "#0C2D52", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
            <Truck size={19} color="#60A5FA" />
          </div>
          <div style={{ fontSize: 14, color: "#94A3B8", fontWeight: 600 }}>
            {trip.tipe_kendaraan || "—"} · {isRealPlate(trip.nopol) ? trip.nopol : (trip.no_rangka || "—")}
          </div>
        </div>
      </div>

      {/* Checklist */}
      <div style={{ background: "#131A2C", border: "1px solid #1E293B", borderRadius: 20, padding: 20, marginBottom: 26 }} data-testid="beranda-checklist">
        <div style={{ fontSize: 12, fontWeight: 700, color: "#94A3B8", textTransform: "uppercase", letterSpacing: 0.6, marginBottom: 16 }}>
          Checklist Tugas
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          {taskSteps.map((s) => (
            <div key={s.key} style={{ display: "flex", alignItems: "center", gap: 12 }} data-testid={`checklist-${s.key}`}>
              {s.done
                ? <CheckCircle2 size={22} color="#22C55E" style={{ flexShrink: 0 }} />
                : <Circle size={22} color="#475569" style={{ flexShrink: 0 }} />}
              <div style={{ fontSize: 15, fontWeight: 600, color: s.done ? "#64748B" : "#E2E8F0", textDecoration: s.done ? "line-through" : "none" }}>
                {s.label}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* CTA — satu tombol besar, satu fokus tugas berikutnya */}
      <button
        onClick={() => nextStep.view && onNavigate(nextStep.view, nextStep.target)}
        disabled={allDone}
        style={{
          width: "100%", padding: "19px", borderRadius: 18, border: "none",
          background: allDone ? "#166534" : "#2563EB",
          color: "#fff", fontSize: 16, fontWeight: 800,
          display: "flex", alignItems: "center", justifyContent: "center", gap: 8,
          cursor: allDone ? "default" : "pointer",
          boxShadow: allDone ? "none" : "0 10px 26px rgba(37,99,235,0.4)",
        }}
        data-testid="btn-lanjutkan-tugas"
      >
        {allDone ? "Semua Tugas Selesai ✓" : `Lanjutkan: ${nextStep.label}`}
        {!allDone && <ChevronRight size={20} />}
      </button>
    </div>
  );
}

function ckTime(iso) {
  if (!iso) return "—";
  try { return new Date(iso).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", hour12: false }) + " WIB"; } catch { return "—"; }
}
function ckDate(iso) {
  if (!iso) return "—";
  try {
    const d = new Date(iso);
    return d.toLocaleDateString("id-ID", { day: "2-digit", month: "short", year: "numeric" });
  } catch { return "—"; }
}

const CK_STATUS_OPTIONS = [
  { value: "Berangkat", label: "Berangkat", icon: Truck },
  { value: "Checkpoint 1", label: "CP 1", icon: MapPin },
  { value: "Checkpoint 2", label: "CP 2", icon: MapPin },
  { value: "Checkpoint 3", label: "CP 3", icon: MapPin },
  { value: "Tiba Tujuan", label: "Tiba Tujuan", icon: Flag },
];
const CK_STATUS_COLOR = {
  "Berangkat":    "#60A5FA",
  "Checkpoint 1": "#22C55E",
  "Checkpoint 2": "#22C55E",
  "Checkpoint 3": "#22C55E",
  "Tiba Tujuan":  "#EF9F27",
};

/* ── Sprint 2: Checkpoint premium (task-flow satu fokus: checkpoint hari ini +
   riwayat timeline). Nggak bikin ulang logic -- foto/GPS/upload semuanya lewat
   uploadDaily() yang sama persis, cuma nambahin langkah preview sebelum kirim. ── */
function CheckpointScreen({
  visible, onBack, onGoFotoAwal, trip, daily,
  allInitialDone, todayDone, dailyCount, totalBonusDaily,
  dailyStatus, setDailyStatus, dailyNote, setDailyNote,
  uploadingDaily, uploadDaily, gpsState, cachedGpsPoint,
}) {
  const [pendingPhoto, setPendingPhoto] = useState(null); // { file, url }
  const [justSaved, setJustSaved] = useState(false);
  const [detailPhoto, setDetailPhoto] = useState(null);
  const fileRef = useRef(null);

  useEffect(() => () => { if (pendingPhoto?.url) URL.revokeObjectURL(pendingPhoto.url); }, [pendingPhoto]);

  if (!visible) return null;

  const pickPhoto = (file) => {
    if (!file) return;
    setPendingPhoto((prev) => { if (prev?.url) URL.revokeObjectURL(prev.url); return { file, url: URL.createObjectURL(file) }; });
  };
  const retakePhoto = () => {
    setPendingPhoto((prev) => { if (prev?.url) URL.revokeObjectURL(prev.url); return null; });
    fileRef.current?.click();
  };
  const cancelForm = () => {
    setPendingPhoto((prev) => { if (prev?.url) URL.revokeObjectURL(prev.url); return null; });
  };
  const confirmSave = async () => {
    if (!pendingPhoto || uploadingDaily) return;
    await uploadDaily(pendingPhoto.file);
    setPendingPhoto((prev) => { if (prev?.url) URL.revokeObjectURL(prev.url); return null; });
    setJustSaved(true);
    setTimeout(() => setJustSaved(false), 5000);
  };

  const sortedDaily = [...daily].reverse();
  const gpsReady = gpsState === "granted" && !!cachedGpsPoint;

  return (
    <div style={{
      minHeight: "100vh", background: "#0A0E1A", color: "#F1F5F9",
      maxWidth: 560, margin: "0 auto", paddingBottom: 110,
      fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Helvetica Neue', sans-serif",
    }} data-testid="checkpoint-screen">

      {/* HEADER */}
      <header style={{
        display: "flex", alignItems: "center", gap: 14, padding: "20px 20px 16px",
        position: "sticky", top: 0, zIndex: 50,
        background: "rgba(10,14,26,0.92)", backdropFilter: "blur(14px)",
      }}>
        <button onClick={onBack} data-testid="btn-checkpoint-back"
          style={{ width: 40, height: 40, borderRadius: 12, border: "1px solid #1E293B", background: "#131A2C", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", flexShrink: 0 }}>
          <ArrowLeft size={20} color="#E2E8F0" />
        </button>
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: 19, fontWeight: 800, color: "#fff" }}>Checkpoint Perjalanan</div>
          <div style={{ fontSize: 13, color: "#94A3B8", fontWeight: 600 }}>
            {todayDone ? "Status hari ini: sudah checkpoint" : "Status hari ini: belum checkpoint"}
          </div>
        </div>
        {todayDone ? (
          <div style={{ display: "flex", alignItems: "center", gap: 5, background: "#0F2A1C", border: "1px solid #22C55E", borderRadius: 12, padding: "6px 12px", flexShrink: 0 }}>
            <CheckCircle2 size={16} color="#22C55E" />
            <span style={{ fontSize: 12, fontWeight: 800, color: "#22C55E" }}>Selesai</span>
          </div>
        ) : (
          <div style={{ display: "flex", alignItems: "center", gap: 5, background: "#2B1D0E", border: "1px solid #EF9F27", borderRadius: 12, padding: "6px 12px", flexShrink: 0 }}>
            <Circle size={16} color="#EF9F27" />
            <span style={{ fontSize: 12, fontWeight: 800, color: "#EF9F27" }}>Belum</span>
          </div>
        )}
      </header>

      <div style={{ padding: "0 20px" }}>

        {/* SUKSES BANNER */}
        {justSaved && (
          <div style={{ background: "linear-gradient(135deg,#166534,#15803D)", borderRadius: 18, padding: 18, marginBottom: 16, display: "flex", alignItems: "center", gap: 12 }} data-testid="checkpoint-success-banner">
            <CheckCircle2 size={28} color="#fff" style={{ flexShrink: 0 }} />
            <div>
              <div style={{ fontWeight: 800, fontSize: 15, color: "#fff" }}>Checkpoint Tersimpan!</div>
              <div style={{ fontSize: 13, color: "rgba(255,255,255,0.85)" }}>Bonus {fmtIDR(trip?.bonus_daily ?? 30000)} sedang diproses admin.</div>
            </div>
          </div>
        )}

        {/* GATE: foto awal belum lengkap */}
        {!allInitialDone ? (
          <div style={{ background: "#131A2C", border: "1px solid #1E293B", borderRadius: 20, padding: 24, textAlign: "center" }} data-testid="checkpoint-gate-foto-awal">
            <Camera size={36} color="#64748B" style={{ marginBottom: 10 }} />
            <div style={{ fontSize: 16, fontWeight: 800, color: "#E2E8F0", marginBottom: 6 }}>Foto Awal Belum Lengkap</div>
            <div style={{ fontSize: 14, color: "#94A3B8", marginBottom: 18, lineHeight: 1.5 }}>
              Selesaikan dulu 5 foto awal kendaraan sebelum bisa mulai checkpoint harian.
            </div>
            <button onClick={onGoFotoAwal} data-testid="btn-checkpoint-goto-foto-awal"
              style={{ width: "100%", padding: 16, borderRadius: 16, border: "none", background: "#2563EB", color: "#fff", fontSize: 15, fontWeight: 800, cursor: "pointer" }}>
              Isi Foto Awal Kendaraan
            </button>
          </div>
        ) : todayDone ? (
          /* SUDAH CHECKPOINT HARI INI */
          <div style={{ background: "linear-gradient(135deg,#0F2A1C,#0C2318)", border: "1px solid #22C55E", borderRadius: 20, padding: 24, marginBottom: 20, textAlign: "center" }} data-testid="checkpoint-task-done">
            <div style={{ width: 56, height: 56, borderRadius: "50%", background: "#166534", display: "flex", alignItems: "center", justifyContent: "center", margin: "0 auto 12px" }}>
              <CheckCircle2 size={30} color="#fff" />
            </div>
            <div style={{ fontSize: 17, fontWeight: 800, color: "#fff", marginBottom: 4 }}>Checkpoint Hari Ini Selesai</div>
            <div style={{ fontSize: 13, color: "#86EFAC" }}>Foto lagi besok jam 06.00–18.00 WIB untuk bonus berikutnya.</div>
          </div>
        ) : !pendingPhoto ? (
          /* TUGAS HARI INI — BELUM DILAKUKAN */
          <div style={{ background: "#131A2C", border: "1px solid #1E293B", borderRadius: 20, padding: 24, marginBottom: 20 }} data-testid="checkpoint-task-todo">
            <div style={{ fontSize: 12, fontWeight: 700, color: "#94A3B8", textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 10 }}>Tugas Hari Ini</div>
            <div style={{ fontSize: 17, fontWeight: 800, color: "#fff", marginBottom: 6 }}>Belum Checkpoint Hari Ini</div>
            <div style={{ fontSize: 14, color: "#94A3B8", marginBottom: 20, lineHeight: 1.5 }}>
              Foto kendaraan (nopol kelihatan) untuk catat lokasi & klaim bonus {fmtIDR(trip?.bonus_daily ?? 30000)}.
            </div>
            <input
              ref={fileRef} type="file" accept="image/*" capture="environment"
              style={{ display: "none" }}
              onChange={(e) => { pickPhoto(e.target.files?.[0]); e.target.value = ""; }}
            />
            <button onClick={() => fileRef.current?.click()} data-testid="btn-tambah-checkpoint"
              style={{ width: "100%", padding: 18, borderRadius: 18, border: "none", background: "#2563EB", color: "#fff", fontSize: 16, fontWeight: 800, display: "flex", alignItems: "center", justifyContent: "center", gap: 10, cursor: "pointer", boxShadow: "0 10px 26px rgba(37,99,235,0.4)" }}>
              <Camera size={22} /> Tambah Checkpoint Hari Ini
            </button>
          </div>
        ) : (
          /* FORM CHECKPOINT (photo udah diambil, blm disimpan) */
          <div style={{ background: "#131A2C", border: "1px solid #1E293B", borderRadius: 20, padding: 20, marginBottom: 20 }} data-testid="checkpoint-form">
            <div style={{ fontSize: 12, fontWeight: 700, color: "#94A3B8", textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 14 }}>Status Perjalanan</div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 20 }}>
              {CK_STATUS_OPTIONS.map(({ value, label, icon: Icon }) => {
                const active = dailyStatus === value;
                return (
                  <button key={value} onClick={() => setDailyStatus(value)} data-testid={`ck-status-${value.replace(/\s+/g, "-")}`}
                    style={{
                      display: "flex", alignItems: "center", gap: 8, padding: "13px 12px", borderRadius: 14,
                      border: active ? "2px solid #2563EB" : "1px solid #1E293B",
                      background: active ? "rgba(37,99,235,0.15)" : "#0E1524",
                      color: active ? "#60A5FA" : "#94A3B8", fontSize: 14, fontWeight: 700, cursor: "pointer",
                    }}>
                    <Icon size={18} />{label}
                  </button>
                );
              })}
            </div>

            <div style={{ fontSize: 12, fontWeight: 700, color: "#94A3B8", textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 10 }}>Foto Checkpoint</div>
            <div style={{ position: "relative", borderRadius: 16, overflow: "hidden", marginBottom: 10, border: "1px solid #1E293B" }}>
              <img src={pendingPhoto.url} alt="preview checkpoint" style={{ width: "100%", display: "block", maxHeight: 320, objectFit: "cover" }} data-testid="checkpoint-photo-preview" />
              <button onClick={retakePhoto} data-testid="btn-retake-photo"
                style={{ position: "absolute", top: 10, right: 10, display: "flex", alignItems: "center", gap: 6, background: "rgba(10,14,26,0.85)", border: "1px solid rgba(255,255,255,0.2)", borderRadius: 12, padding: "8px 12px", color: "#fff", fontSize: 12, fontWeight: 700, cursor: "pointer" }}>
                <RotateCcw size={14} /> Ambil Ulang
              </button>
            </div>

            <div style={{
              display: "flex", alignItems: "center", gap: 8, padding: "10px 14px", borderRadius: 12, marginBottom: 20,
              background: gpsReady ? "#0F2A1C" : "#2B1D0E", border: `1px solid ${gpsReady ? "#22C55E" : "#EF9F27"}`,
            }} data-testid="checkpoint-gps-status">
              <LocateFixed size={16} color={gpsReady ? "#22C55E" : "#EF9F27"} />
              <span style={{ fontSize: 12, fontWeight: 700, color: gpsReady ? "#86EFAC" : "#FCD34D" }}>
                {gpsReady
                  ? `Lokasi GPS aktif · ${cachedGpsPoint.lat.toFixed(5)}, ${cachedGpsPoint.lng.toFixed(5)}`
                  : "GPS belum terbaca — lokasi tetap dicoba saat simpan"}
              </span>
            </div>

            <div style={{ fontSize: 12, fontWeight: 700, color: "#94A3B8", textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 8 }}>Keterangan (Opsional)</div>
            <textarea
              value={dailyNote} onChange={(e) => setDailyNote(e.target.value)} maxLength={200} rows={2}
              placeholder="Cth: Sudah lewat Cikampek, lalin lancar"
              data-testid="checkpoint-note-input"
              style={{ width: "100%", padding: 14, borderRadius: 14, border: "1px solid #1E293B", background: "#0E1524", color: "#E2E8F0", fontSize: 14, fontFamily: "inherit", marginBottom: 20, resize: "none" }}
            />

            <div style={{ display: "flex", gap: 10 }}>
              <button onClick={cancelForm} disabled={uploadingDaily} data-testid="btn-checkpoint-cancel"
                style={{ flex: 1, padding: 16, borderRadius: 16, border: "1px solid #1E293B", background: "none", color: "#94A3B8", fontSize: 15, fontWeight: 700, cursor: "pointer" }}>
                Batal
              </button>
              <button onClick={confirmSave} disabled={uploadingDaily} data-testid="btn-simpan-checkpoint"
                style={{ flex: 2, padding: 16, borderRadius: 16, border: "none", background: "#2563EB", color: "#fff", fontSize: 15, fontWeight: 800, cursor: "pointer", boxShadow: "0 10px 26px rgba(37,99,235,0.4)" }}>
                {uploadingDaily ? "Menyimpan..." : "Simpan Checkpoint"}
              </button>
            </div>
          </div>
        )}

        {/* BONUS INFO */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", background: "#131A2C", border: "1px solid #1E293B", borderRadius: 16, padding: "14px 18px", marginBottom: 28 }}>
          <span style={{ fontSize: 13, color: "#94A3B8", fontWeight: 600 }}>Total bonus checkpoint ({dailyCount}x)</span>
          <span style={{ fontSize: 15, color: "#22C55E", fontWeight: 800 }}>{fmtIDR(totalBonusDaily)}</span>
        </div>

        {/* TIMELINE RIWAYAT */}
        <div style={{ fontSize: 12, fontWeight: 700, color: "#94A3B8", textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 16 }}>
          Riwayat Checkpoint ({sortedDaily.length})
        </div>

        {sortedDaily.length === 0 ? (
          <div style={{ textAlign: "center", padding: "30px 0", color: "#64748B", fontSize: 14 }}>Belum ada riwayat checkpoint.</div>
        ) : (
          <div style={{ position: "relative", paddingLeft: 4 }}>
            {sortedDaily.map((cp, i) => {
              const dotColor = CK_STATUS_COLOR[cp.status] || "#60A5FA";
              const isLast = i === sortedDaily.length - 1;
              return (
                <div key={cp.id || i} style={{ display: "flex", gap: 14, position: "relative" }} data-testid={`ck-timeline-${cp.id || i}`}>
                  {/* garis + dot */}
                  <div style={{ display: "flex", flexDirection: "column", alignItems: "center", width: 20, flexShrink: 0 }}>
                    <div style={{ width: 14, height: 14, borderRadius: "50%", background: dotColor, marginTop: 4, boxShadow: `0 0 0 4px ${dotColor}22`, flexShrink: 0 }} />
                    {!isLast && <div style={{ flex: 1, width: 2, background: "#1E293B", marginTop: 4 }} />}
                  </div>

                  {/* card */}
                  <div style={{ flex: 1, background: "#131A2C", border: "1px solid #1E293B", borderRadius: 16, padding: 14, marginBottom: 16 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 10, gap: 8 }}>
                      <div>
                        <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 3 }}>
                          <Clock size={13} color="#64748B" />
                          <span style={{ fontSize: 12, color: "#94A3B8", fontWeight: 600 }}>{ckDate(cp.ts)} · {ckTime(cp.ts)}</span>
                        </div>
                        <span style={{ fontSize: 13, fontWeight: 800, color: dotColor }}>{cp.status || "Checkpoint"}</span>
                      </div>
                      {typeof cp.lat === "number" && typeof cp.lng === "number" && (
                        <div style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 11, color: "#64748B", fontWeight: 600, flexShrink: 0 }}>
                          <MapPin size={12} /> GPS
                        </div>
                      )}
                    </div>
                    <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
                      {cp.url && (
                        <img src={resolveUrl(cp.url)} alt="checkpoint" style={{ width: 64, height: 64, borderRadius: 12, objectFit: "cover", flexShrink: 0, border: "1px solid #1E293B" }} />
                      )}
                      <div style={{ flex: 1, minWidth: 0 }}>
                        {cp.keterangan && <div style={{ fontSize: 13, color: "#CBD5E1", marginBottom: 8, lineHeight: 1.4 }}>{cp.keterangan}</div>}
                        <button onClick={() => setDetailPhoto(cp)} data-testid={`btn-ck-detail-${cp.id || i}`}
                          style={{ display: "flex", alignItems: "center", gap: 4, background: "none", border: "none", color: "#60A5FA", fontSize: 13, fontWeight: 700, cursor: "pointer", padding: 0 }}>
                          Lihat Detail <ChevronRight size={14} />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* MODAL DETAIL (reuse PoDCard yang sudah ada -- map + download PDF) */}
      {detailPhoto && (
        <div
          onClick={() => setDetailPhoto(null)}
          style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.75)", zIndex: 999, display: "flex", alignItems: "flex-end", justifyContent: "center" }}
          data-testid="checkpoint-detail-modal"
        >
          <div onClick={(e) => e.stopPropagation()} style={{ width: "100%", maxWidth: 560, maxHeight: "88vh", overflowY: "auto", background: "#0A1628", borderRadius: "20px 20px 0 0", padding: 16 }}>
            <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 8 }}>
              <button onClick={() => setDetailPhoto(null)} data-testid="btn-close-detail"
                style={{ width: 36, height: 36, borderRadius: 10, border: "1px solid #1E293B", background: "#131A2C", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}>
                <X size={18} color="#E2E8F0" />
              </button>
            </div>
            <PoDCard
              photo={detailPhoto}
              backendUrl={BACKEND_URL}
              namaDriver={trip.nama_driver}
              nopol={trip.nopol}
              dayIndex={daily.findIndex((d) => d.id === detailPhoto.id)}
            />
          </div>
        </div>
      )}
    </div>
  );
}

const ALBUM_STAGE_META = {
  asal:   { label: "Asal",        short: "Asal" },
  kapal:  { label: "Dalam Kapal", short: "Kapal" },
  tujuan: { label: "Tujuan",      short: "Tujuan" },
  dokumen:{ label: "Dokumen",     short: "Dokumen" },
};

/* ── Sprint 3: Album Perjalanan premium -- 1 fokus utama (Tambah Foto),
   gallery ala Google Photos di bawahnya. Upload/hapus tetap lewat
   uploadAlbum()/deleteAlbum() yang sudah ada, gak ada logic baru. ── */
function AlbumScreen({ visible, onBack, trip, albumStage, setAlbumStage, albumUploading, uploadAlbum, deleteAlbum }) {
  const [viewerPhoto, setViewerPhoto] = useState(null);
  const fileRef = useRef(null);

  if (!visible) return null;

  const stagePhotos = trip.album?.[albumStage] || [];
  const isDokumen = albumStage === "dokumen";
  const stageLabel = ALBUM_STAGE_META[albumStage]?.label || albumStage;

  const pick = (file) => { if (file) uploadAlbum(file); };
  const handleDelete = async (photoId) => {
    if (!window.confirm("Hapus foto ini?")) return;
    await deleteAlbum(albumStage, photoId);
    setViewerPhoto(null);
  };

  return (
    <div style={{
      minHeight: "100vh", background: "#0A0E1A", color: "#F1F5F9",
      maxWidth: 560, margin: "0 auto", paddingBottom: 110,
      fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Helvetica Neue', sans-serif",
    }} data-testid="album-screen">

      {/* HEADER */}
      <header style={{
        display: "flex", alignItems: "center", gap: 14, padding: "20px 20px 16px",
        position: "sticky", top: 0, zIndex: 50,
        background: "rgba(10,14,26,0.92)", backdropFilter: "blur(14px)",
      }}>
        <button onClick={onBack} data-testid="btn-album-back"
          style={{ width: 40, height: 40, borderRadius: 12, border: "1px solid #1E293B", background: "#131A2C", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", flexShrink: 0 }}>
          <ArrowLeft size={20} color="#E2E8F0" />
        </button>
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: 19, fontWeight: 800, color: "#fff" }}>Album Perjalanan</div>
          <div style={{ fontSize: 13, color: "#94A3B8", fontWeight: 600 }}>{stagePhotos.length} foto di {stageLabel}</div>
        </div>
      </header>

      <div style={{ padding: "0 20px" }}>

        {/* STAGE SELECTOR — segmented pills */}
        <div style={{ display: "flex", gap: 8, overflowX: "auto", paddingBottom: 4, marginBottom: 20 }} data-testid="album-stage-selector">
          {ALBUM_STAGES.map((s) => {
            const active = albumStage === s;
            const count = (trip.album?.[s] || []).length;
            return (
              <button key={s} onClick={() => setAlbumStage(s)} data-testid={`album-stage-${s}`}
                style={{
                  display: "flex", alignItems: "center", gap: 6, padding: "10px 16px", borderRadius: 999, whiteSpace: "nowrap",
                  border: active ? "none" : "1px solid #1E293B",
                  background: active ? "#2563EB" : "#131A2C",
                  color: active ? "#fff" : "#94A3B8", fontSize: 14, fontWeight: 700, cursor: "pointer", flexShrink: 0,
                }}>
                {ALBUM_STAGE_META[s]?.short || s}
                {count > 0 && (
                  <span style={{
                    fontSize: 11, fontWeight: 800, minWidth: 18, height: 18, borderRadius: 9, padding: "0 5px",
                    display: "flex", alignItems: "center", justifyContent: "center",
                    background: active ? "rgba(255,255,255,0.25)" : "#1E293B", color: active ? "#fff" : "#94A3B8",
                  }}>{count}</span>
                )}
              </button>
            );
          })}
        </div>

        {/* CTA UTAMA — satu fokus: Tambah Foto */}
        <input
          ref={fileRef} type="file"
          accept={isDokumen ? "image/*,application/pdf" : "image/*"}
          capture={isDokumen ? undefined : "environment"}
          style={{ display: "none" }}
          onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }}
        />
        <button onClick={() => fileRef.current?.click()} disabled={albumUploading} data-testid="btn-tambah-foto"
          style={{
            width: "100%", padding: 18, borderRadius: 18, border: "none", marginBottom: 24,
            background: "#2563EB", color: "#fff", fontSize: 16, fontWeight: 800,
            display: "flex", alignItems: "center", justifyContent: "center", gap: 10,
            cursor: albumUploading ? "default" : "pointer", opacity: albumUploading ? 0.7 : 1,
            boxShadow: "0 10px 26px rgba(37,99,235,0.4)",
          }}>
          {albumUploading
            ? "Mengupload..."
            : <>{isDokumen ? <Plus size={22} /> : <Camera size={22} />} {isDokumen ? "Tambah Foto / PDF Dokumen" : `Tambah Foto ${stageLabel}`}</>}
        </button>

        {/* GALLERY */}
        {stagePhotos.length === 0 ? (
          <div style={{ textAlign: "center", padding: "40px 0", color: "#64748B" }} data-testid="album-empty">
            <ImageIcon size={36} color="#334155" style={{ marginBottom: 10 }} />
            <div style={{ fontSize: 14 }}>Belum ada foto {stageLabel.toLowerCase()}.</div>
          </div>
        ) : (
          <div className="keep-grid" style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8, marginBottom: 20 }} data-testid={`album-gallery-${albumStage}`}>
            {stagePhotos.map((p) => {
              const isPdf = (p.url || "").toLowerCase().endsWith(".pdf");
              return (
                <button key={p.id} onClick={() => setViewerPhoto(p)} data-testid={`album-thumb-${p.id}`}
                  style={{ aspectRatio: "1/1", borderRadius: 14, overflow: "hidden", border: "1px solid #1E293B", padding: 0, cursor: "pointer", background: "#131A2C" }}>
                  {isPdf ? (
                    <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", flexDirection: "column", gap: 4 }}>
                      <FileText size={26} color="#60A5FA" />
                      <span style={{ fontSize: 10, fontWeight: 700, color: "#60A5FA" }}>PDF</span>
                    </div>
                  ) : (
                    <img src={resolveUrl(p.url)} alt={stageLabel} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* LIGHTBOX VIEWER */}
      {viewerPhoto && (
        <div
          onClick={() => setViewerPhoto(null)}
          style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.92)", zIndex: 999, display: "flex", flexDirection: "column" }}
          data-testid="album-viewer"
        >
          <div style={{ display: "flex", justifyContent: "space-between", padding: 16 }}>
            <button onClick={(e) => { e.stopPropagation(); handleDelete(viewerPhoto.id); }} data-testid="btn-viewer-delete"
              style={{ width: 40, height: 40, borderRadius: 12, border: "1px solid rgba(255,255,255,0.2)", background: "rgba(239,68,68,0.15)", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}>
              <Trash2 size={18} color="#F87171" />
            </button>
            <button onClick={() => setViewerPhoto(null)} data-testid="btn-viewer-close"
              style={{ width: 40, height: 40, borderRadius: 12, border: "1px solid rgba(255,255,255,0.2)", background: "rgba(255,255,255,0.08)", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}>
              <X size={18} color="#fff" />
            </button>
          </div>
          <div onClick={(e) => e.stopPropagation()} style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", padding: "0 16px 16px" }}>
            {(viewerPhoto.url || "").toLowerCase().endsWith(".pdf") ? (
              <a href={resolveUrl(viewerPhoto.url)} target="_blank" rel="noreferrer" style={{ color: "#60A5FA", fontSize: 15, fontWeight: 700, textDecoration: "underline" }}>
                Buka Dokumen PDF
              </a>
            ) : (
              <img src={resolveUrl(viewerPhoto.url)} alt="preview" style={{ maxWidth: "100%", maxHeight: "100%", borderRadius: 12, objectFit: "contain" }} />
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/* ── Sprint 4: Scan barcode/QR resi pakai BarcodeDetector native (Chrome/Edge Android
   sudah dukung). Kalau browser gak dukung atau kamera ditolak -- fallback jelas ke
   ketik manual, gak nge-block driver. Ini kapabilitas baru (bukan logic lama). ── */
function BarcodeScannerModal({ onDetected, onClose }) {
  const videoRef = useRef(null);
  const [status, setStatus] = useState("init"); // init | scanning | unsupported | denied
  const streamRef = useRef(null);
  const rafRef = useRef(null);
  const doneRef = useRef(false);

  useEffect(() => {
    let alive = true;
    if (!("BarcodeDetector" in window)) { setStatus("unsupported"); return; }
    (async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
        if (!alive) { stream.getTracks().forEach((t) => t.stop()); return; }
        streamRef.current = stream;
        if (videoRef.current) { videoRef.current.srcObject = stream; await videoRef.current.play(); }
        setStatus("scanning");
        const detector = new window.BarcodeDetector({ formats: ["code_128", "code_39", "ean_13", "ean_8", "qr_code", "codabar", "itf"] });
        const loop = async () => {
          if (!alive || doneRef.current || !videoRef.current) return;
          try {
            const codes = await detector.detect(videoRef.current);
            if (codes && codes[0]?.rawValue) {
              doneRef.current = true;
              onDetected(codes[0].rawValue);
              return;
            }
          } catch {}
          rafRef.current = requestAnimationFrame(loop);
        };
        rafRef.current = requestAnimationFrame(loop);
      } catch {
        if (alive) setStatus("denied");
      }
    })();
    return () => {
      alive = false;
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      if (streamRef.current) streamRef.current.getTracks().forEach((t) => t.stop());
    };
  }, [onDetected]);

  const needsFallback = status === "unsupported" || status === "denied";

  return (
    <div style={{ position: "fixed", inset: 0, background: "#000", zIndex: 9999, display: "flex", flexDirection: "column" }} data-testid="barcode-scanner-modal">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: 16 }}>
        <div style={{ color: "#fff", fontWeight: 800, fontSize: 15 }}>Scan Barcode Resi</div>
        <button onClick={onClose} data-testid="btn-close-barcode-scanner"
          style={{ width: 36, height: 36, borderRadius: 10, border: "1px solid rgba(255,255,255,0.2)", background: "rgba(255,255,255,0.1)", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}>
          <X size={18} color="#fff" />
        </button>
      </div>
      {needsFallback ? (
        <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: 24, textAlign: "center" }} data-testid="barcode-scanner-fallback">
          <div style={{ color: "#94A3B8", fontSize: 14, marginBottom: 20, lineHeight: 1.6 }}>
            {status === "unsupported" ? "Scan barcode belum didukung di browser ini." : "Izin kamera ditolak."}<br />Ketik nomor resi manual aja ya.
          </div>
          <button onClick={onClose} style={{ padding: "13px 28px", borderRadius: 14, border: "none", background: "#2563EB", color: "#fff", fontWeight: 700, fontSize: 14, cursor: "pointer" }}>
            Ketik Manual
          </button>
        </div>
      ) : (
        <div style={{ flex: 1, position: "relative", overflow: "hidden" }}>
          <video ref={videoRef} playsInline muted style={{ width: "100%", height: "100%", objectFit: "cover" }} />
          <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", pointerEvents: "none" }}>
            <div style={{ width: "78%", height: 120, border: "3px solid #2563EB", borderRadius: 16, boxShadow: "0 0 0 2000px rgba(0,0,0,0.5)" }} />
          </div>
          <div style={{ position: "absolute", bottom: 30, left: 0, right: 0, textAlign: "center", color: "#fff", fontSize: 13, fontWeight: 600 }}>
            Arahkan kamera ke barcode/QR resi
          </div>
        </div>
      )}
    </div>
  );
}

/* ── Sprint 4: Dokumen premium -- pengalaman scanner (bukan upload file biasa),
   lanjut ke Input Resi (ketik/scan barcode). Semua mesin scan/upload sudah ada
   (openCrop -> CropModal dgn OpenCV auto-crop, uploadBastk, uploadResi) -- di sini
   cuma dibingkai ulang jadi 1 fokus per langkah, gak ada logic baru selain
   nomor resi (field tambahan opsional). ── */
function DokumenScreen({ visible, onBack, trip, bastkList, resi, handoverDone, uploadingBastk, uploadingResi, openCrop, uploadBastk, uploadResi, downloadPDF, pdfBusy }) {
  const [noResi, setNoResi] = useState("");
  const [showScanner, setShowScanner] = useState(false);
  const bastkRef = useRef(null);
  const resiRef = useRef(null);

  if (!visible) return null;

  const bastkDone = bastkList.length > 0;
  const step = !bastkDone ? "bastk" : !resi ? "resi" : "done";

  const onDetectedBarcode = (value) => { setNoResi(value); setShowScanner(false); };

  return (
    <div style={{
      minHeight: "100vh", background: "#0A0E1A", color: "#F1F5F9",
      maxWidth: 560, margin: "0 auto", paddingBottom: 110,
      fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Helvetica Neue', sans-serif",
    }} data-testid="dokumen-screen">

      {/* HEADER */}
      <header style={{
        display: "flex", alignItems: "center", gap: 14, padding: "20px 20px 16px",
        position: "sticky", top: 0, zIndex: 50,
        background: "rgba(10,14,26,0.92)", backdropFilter: "blur(14px)",
      }}>
        <button onClick={onBack} data-testid="btn-dokumen-back"
          style={{ width: 40, height: 40, borderRadius: 12, border: "1px solid #1E293B", background: "#131A2C", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", flexShrink: 0 }}>
          <ArrowLeft size={20} color="#E2E8F0" />
        </button>
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: 19, fontWeight: 800, color: "#fff" }}>Dokumen & Resi</div>
          <div style={{ fontSize: 13, color: "#94A3B8", fontWeight: 600 }}>
            {handoverDone ? "Serah terima lengkap" : step === "bastk" ? "Langkah 1 dari 2 — Scan BASTK" : "Langkah 2 dari 2 — Input Resi"}
          </div>
        </div>
        {handoverDone && (
          <div style={{ display: "flex", alignItems: "center", gap: 5, background: "#0F2A1C", border: "1px solid #22C55E", borderRadius: 12, padding: "6px 12px", flexShrink: 0 }}>
            <CheckCircle2 size={16} color="#22C55E" />
            <span style={{ fontSize: 12, fontWeight: 800, color: "#22C55E" }}>Lengkap</span>
          </div>
        )}
      </header>

      <div style={{ padding: "0 20px" }}>

        {/* PROGRESS STEP INDICATOR */}
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 22 }}>
          <div style={{ flex: 1, height: 4, borderRadius: 999, background: bastkDone ? "#22C55E" : "#2563EB" }} />
          <div style={{ flex: 1, height: 4, borderRadius: 999, background: resi ? "#22C55E" : (bastkDone ? "#2563EB" : "#1E293B") }} />
        </div>

        {/* ── BASTK DIGITAL: checklist kerusakan + TTD pelanggan di HP ini (tanpa kertas) ── */}
        {!bastkDone && trip.trip_id && (
          <div style={{ background: "linear-gradient(160deg,#0F2A1C,#131A2C)", border: "1px solid #166534", borderRadius: 20, padding: 24, marginBottom: 20 }} data-testid="dokumen-bastk-digital">
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
              <Sparkles size={16} color="#4ADE80" />
              <span style={{ fontSize: 12, fontWeight: 700, color: "#4ADE80", textTransform: "uppercase", letterSpacing: 0.5 }}>Serah Terima Digital</span>
            </div>
            <div style={{ fontSize: 17, fontWeight: 800, color: "#fff", marginBottom: 6 }}>Isi BASTK Digital</div>
            <div style={{ fontSize: 14, color: "#94A3B8", marginBottom: 18, lineHeight: 1.6 }}>
              1) Tandai kondisi kendaraan (baret, penyok, dll) di sketsa.<br />
              2) Pelanggan tanda tangan langsung di HP ini.<br />
              3) Simpan. BASTK otomatis terlampir, <b style={{ color: "#fff" }}>tidak perlu cetak atau foto kertas</b>.
            </div>
            <button
              onClick={() => { window.location.href = `/bastk/${encodeURIComponent(trip.trip_id)}?driver=1&back=${encodeURIComponent(window.location.pathname + window.location.search + window.location.hash)}`; }}
              data-testid="btn-bastk-digital"
              style={{ width: "100%", padding: 18, borderRadius: 18, border: "none", background: "#16A34A", color: "#fff", fontSize: 16, fontWeight: 800, cursor: "pointer" }}>
              ✍️ Mulai Checklist &amp; TTD Pelanggan
            </button>
            <button
              onClick={() => { window.location.href = `/bastk/${encodeURIComponent(trip.trip_id)}?doc=1&back=${encodeURIComponent(window.location.pathname + window.location.search + window.location.hash)}`; }}
              data-testid="btn-bastk-kertas"
              style={{ width: "100%", marginTop: 10, padding: 14, borderRadius: 16, border: "1.5px solid #c9973a", background: "transparent", color: "#e9c987", fontSize: 15, fontWeight: 800, cursor: "pointer" }}>
              🖨️ Cetak BASTK kertas (manual)
            </button>
            <div style={{ fontSize: 12, color: "#64748B", marginTop: 12, textAlign: "center" }}>Cara kertas: cetak BASTK, isi manual, lalu scan di bawah.</div>
          </div>
        )}

        {/* ── STEP 1: SCAN BASTK ── */}
        {!bastkDone && (
          <div style={{ background: "#131A2C", border: "1px solid #1E293B", borderRadius: 20, padding: 24, marginBottom: 20 }} data-testid="dokumen-step-bastk">
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
              <Sparkles size={16} color="#60A5FA" />
              <span style={{ fontSize: 12, fontWeight: 700, color: "#60A5FA", textTransform: "uppercase", letterSpacing: 0.5 }}>Document Scanner</span>
            </div>
            <div style={{ fontSize: 17, fontWeight: 800, color: "#fff", marginBottom: 6 }}>Scan Surat BASTK</div>
            <div style={{ fontSize: 14, color: "#94A3B8", marginBottom: 20, lineHeight: 1.6 }}>
              Minta pelanggan tanda tangan + stempel dulu. Kamera akan otomatis deteksi tepi kertas,
              luruskan perspektif, dan pertajam hasil seperti mesin scanner — bukan sekadar foto.
            </div>
            <input ref={bastkRef} type="file" accept="image/*,application/pdf" capture="environment"
              style={{ display: "none" }} onChange={(e) => { openCrop(e.target.files?.[0], uploadBastk); e.target.value = ""; }} />
            <button onClick={() => bastkRef.current?.click()} disabled={uploadingBastk} data-testid="btn-scan-bastk"
              style={{ width: "100%", padding: 18, borderRadius: 18, border: "none", background: "#2563EB", color: "#fff", fontSize: 16, fontWeight: 800, display: "flex", alignItems: "center", justifyContent: "center", gap: 10, cursor: "pointer", boxShadow: "0 10px 26px rgba(37,99,235,0.4)" }}>
              <ScanLine size={22} /> {uploadingBastk ? "Memproses Scan..." : "Buka Scanner Dokumen"}
            </button>
          </div>
        )}

        {/* ── BASTK DONE: gallery + tambah halaman ── */}
        {bastkDone && (
          <div style={{ background: "#131A2C", border: "1px solid #1E293B", borderRadius: 20, padding: 20, marginBottom: 20 }} data-testid="dokumen-bastk-done">
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 4 }}>
              <div style={{ width: 32, height: 32, borderRadius: "50%", background: "#166534", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                <CheckCircle2 size={18} color="#fff" />
              </div>
              <div>
                <div style={{ fontSize: 15, fontWeight: 800, color: "#fff" }}>Dokumen Berhasil Diunggah</div>
                <div style={{ fontSize: 12, color: "#86EFAC" }}>{bastkList.length} halaman BASTK tersimpan</div>
              </div>
            </div>
            <div className="keep-grid" style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 8, margin: "16px 0" }} data-testid="dokumen-bastk-gallery">
              {bastkList.map((b, i) => (
                <DocThumb key={b.id} url={b.url} label={`BASTK ${i + 1}`}
                  style={{ aspectRatio: "1/1", borderRadius: 12, overflow: "hidden", border: "1px solid #1E293B", display: "flex", alignItems: "center", justifyContent: "center", background: "#0E1524" }}
                  pdfNode={<FileText size={20} color="#60A5FA" />}
                  imgStyle={{ width: "100%", height: "100%", objectFit: "cover" }} />
              ))}
            </div>
            {bastkList.length < 6 && (
              <>
                <input ref={bastkRef} type="file" accept="image/*,application/pdf" capture="environment"
                  style={{ display: "none" }} onChange={(e) => { openCrop(e.target.files?.[0], uploadBastk); e.target.value = ""; }} />
                <button onClick={() => bastkRef.current?.click()} disabled={uploadingBastk} data-testid="btn-tambah-halaman-bastk"
                  style={{ width: "100%", padding: 13, borderRadius: 14, border: "1px solid #2563EB", background: "none", color: "#60A5FA", fontSize: 13, fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center", gap: 8, cursor: "pointer" }}>
                  <Plus size={16} /> {uploadingBastk ? "Memproses..." : "Tambah Halaman"}
                </button>
              </>
            )}
          </div>
        )}

        {/* ── STEP 2: INPUT RESI ── */}
        {bastkDone && !resi && (
          <div style={{ background: "#131A2C", border: "1px solid #1E293B", borderRadius: 20, padding: 24, marginBottom: 20 }} data-testid="dokumen-step-resi">
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
              <Package size={16} color="#EF9F27" />
              <span style={{ fontSize: 12, fontWeight: 700, color: "#EF9F27", textTransform: "uppercase", letterSpacing: 0.5 }}>Langkah Berikutnya</span>
            </div>
            <div style={{ fontSize: 17, fontWeight: 800, color: "#fff", marginBottom: 6 }}>Input Resi JNE / J&T</div>
            <div style={{ fontSize: 14, color: "#94A3B8", marginBottom: 18, lineHeight: 1.6 }}>
              Ketik nomor resi atau scan barcode-nya, lalu foto struk resinya.
            </div>

            <div style={{ fontSize: 12, fontWeight: 700, color: "#94A3B8", textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 8 }}>Nomor Resi</div>
            <div style={{ display: "flex", gap: 8, marginBottom: 20 }}>
              <input
                value={noResi} onChange={(e) => setNoResi(e.target.value)} placeholder="Cth: JP1234567890"
                data-testid="input-no-resi"
                style={{ flex: 1, padding: 14, borderRadius: 14, border: "1px solid #1E293B", background: "#0E1524", color: "#E2E8F0", fontSize: 15, fontWeight: 700, fontFamily: "inherit" }}
              />
              <button onClick={() => setShowScanner(true)} data-testid="btn-scan-barcode"
                style={{ width: 50, borderRadius: 14, border: "1px solid #2563EB", background: "rgba(37,99,235,0.12)", color: "#60A5FA", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", flexShrink: 0 }}>
                <ScanLine size={22} />
              </button>
            </div>

            <input ref={resiRef} type="file" accept="image/*,application/pdf" capture="environment"
              style={{ display: "none" }}
              onChange={(e) => { openCrop(e.target.files?.[0], (file) => uploadResi(file, noResi)); e.target.value = ""; }} />
            <button onClick={() => resiRef.current?.click()} disabled={uploadingResi} data-testid="btn-scan-resi"
              style={{ width: "100%", padding: 18, borderRadius: 18, border: "none", background: "#2563EB", color: "#fff", fontSize: 16, fontWeight: 800, display: "flex", alignItems: "center", justifyContent: "center", gap: 10, cursor: "pointer", boxShadow: "0 10px 26px rgba(37,99,235,0.4)" }}>
              <Camera size={22} /> {uploadingResi ? "Memproses Scan..." : "Scan Foto Struk Resi"}
            </button>
          </div>
        )}

        {/* ── SEMUA SELESAI ── */}
        {handoverDone && (
          <div style={{ background: "linear-gradient(135deg,#0F2A1C,#0C2318)", border: "1px solid #22C55E", borderRadius: 20, padding: 24, marginBottom: 20 }} data-testid="dokumen-complete">
            <div style={{ textAlign: "center", marginBottom: 18 }}>
              <div style={{ width: 56, height: 56, borderRadius: "50%", background: "#166534", display: "flex", alignItems: "center", justifyContent: "center", margin: "0 auto 12px" }}>
                <CheckCircle2 size={30} color="#fff" />
              </div>
              <div style={{ fontSize: 17, fontWeight: 800, color: "#fff", marginBottom: 4 }}>Serah Terima Lengkap</div>
              <div style={{ fontSize: 13, color: "#86EFAC" }}>Pelanggan sudah bisa lihat dokumen & resi di halaman tracking.</div>
            </div>
            <div style={{ background: "#0A0E1A", borderRadius: 14, padding: 14, display: "flex", alignItems: "center", gap: 12 }}>
              <div style={{ width: 48, height: 48, borderRadius: 10, overflow: "hidden", flexShrink: 0, border: "1px solid #1E293B" }}>
                {(resi.url || "").toLowerCase().endsWith(".pdf")
                  ? <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "#131A2C" }}><FileText size={18} color="#60A5FA" /></div>
                  : <img src={resolveUrl(resi.url)} alt="resi" style={{ width: "100%", height: "100%", objectFit: "cover" }} />}
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: "#E2E8F0" }}>{resi.no_resi ? `No. Resi: ${resi.no_resi}` : "Foto Resi"}</div>
                <button onClick={() => downloadPDF(resi.url, "resi-a4.pdf")} disabled={pdfBusy} data-testid="btn-download-resi-pdf"
                  style={{ display: "flex", alignItems: "center", gap: 5, background: "none", border: "none", color: "#60A5FA", fontSize: 12, fontWeight: 700, cursor: "pointer", padding: "4px 0 0" }}>
                  <Download size={13} /> {pdfBusy ? "Membuat PDF..." : "Download PDF A4"}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {showScanner && <BarcodeScannerModal onDetected={onDetectedBarcode} onClose={() => setShowScanner(false)} />}
    </div>
  );
}

/* ── Sprint 1: Bottom Navigation (maks 4 menu) ── */
function BottomNav({ active, onChange }) {
  const items = [
    { key: "beranda", label: "Beranda", icon: Home },
    { key: "checkpoint", label: "Checkpoint", icon: Camera },
    { key: "foto", label: "Foto", icon: ImageIcon },
    { key: "dokumen", label: "Dokumen", icon: FileText },
  ];
  return (
    <nav
      style={{
        position: "fixed", left: 0, right: 0, bottom: 0, zIndex: 500,
        maxWidth: 560, margin: "0 auto",
        background: "rgba(15,20,35,0.92)", backdropFilter: "blur(18px)", WebkitBackdropFilter: "blur(18px)",
        borderTop: "1px solid rgba(255,255,255,0.08)",
        display: "flex", justifyContent: "space-around", alignItems: "center",
        padding: "10px 8px calc(10px + env(safe-area-inset-bottom))",
      }}
      data-testid="bottom-nav"
    >
      {items.map(({ key, label, icon: Icon }) => {
        const isActive = active === key;
        return (
          <button
            key={key}
            onClick={() => onChange(key)}
            style={{
              display: "flex", flexDirection: "column", alignItems: "center", gap: 4,
              background: "none", border: "none", cursor: "pointer",
              padding: "6px 16px", borderRadius: 14, minWidth: 64,
              color: isActive ? "#60A5FA" : "#64748B",
              transition: "color .2s ease",
            }}
            data-testid={`nav-${key}`}
          >
            <Icon size={22} strokeWidth={isActive ? 2.5 : 2} />
            <span style={{ fontSize: 11, fontWeight: isActive ? 700 : 600 }}>{label}</span>
          </button>
        );
      })}
    </nav>
  );
}

function TahapCard({ num, color, title, amount, extra, note, cair, ready, onCair, loading, testid }) {
  const colorCls = `drv-tahap-${color}`;
  return (
    <div className={`drv-tahap ${colorCls} ${cair ? "drv-tahap-cair" : ""}`} data-testid={testid}>
      <div className="drv-tahap-head">
        <div className="drv-tahap-title">{title}</div>
        <span className={`drv-pill ${cair ? "drv-pill-ok" : (ready ? "drv-pill-ready" : "drv-pill-wait")}`}>
          {cair ? "Cair" : (ready ? "Siap" : "Belum")}
        </span>
      </div>
      <div className="drv-tahap-amt">
        {fmtIDR(amount)}
        {extra > 0 && <span className="drv-tahap-extra"> (+{fmtIDR(extra)} bonus)</span>}
      </div>
      <div className="drv-tahap-note">{note}</div>
      {cair ? (
        <div className="drv-tahap-status drv-tahap-status-cair">✓ Sudah Cair {fmtIDR(amount + (extra||0))}</div>
      ) : (
        <button
          className={`drv-btn drv-btn-block drv-btn-${color}`}
          onClick={onCair}
          disabled={!ready || loading}
          data-testid={`btn-${testid}`}
        >
          {loading ? "Memproses..." : (ready ? `Cairkan Tahap ${num}` : "Belum bisa cair")}
        </button>
      )}
    </div>
  );
}
