/* BASTK untuk Microsoft Word (.docx) sungguhan: teks dan tabel bisa diedit, A4 portrait margin 10 mm. Isi dari bastkModel.js, sama dengan PDF. */
import { gambarPng, garisGradasi, kitWord, muat } from "./fakturOffice";
import { KAKI, SYARAT, tintaTanda } from "./bastkModel";

const NAVY = "14305C", TEAL = "0B6F80", ABU = "46536A", G = "CBD5E1", LEMBUT = "F6F9FC", LEBAR = 10772, B = ["single", 4, G], KOTAK = { top: B, left: B, bottom: B, right: B };
const M = [50, 110, 50, 110];
const muatImg = (src) => new Promise((ok) => { const im = new Image(); im.onload = () => ok(im); im.onerror = () => ok(null); im.src = src; });
const svgUrl = (el) => { const s = el.cloneNode(true); s.setAttribute("xmlns", "http://www.w3.org/2000/svg"); const k = el.getBoundingClientRect(); s.setAttribute("width", Math.max(600, k.width * 3)); s.setAttribute("height", Math.max(600, k.width * 3) * (k.height / (k.width || 1) || 1)); return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(s))}`; };

/* Sketsa + tanda bernomor dijadikan satu gambar tajam (2600 px), letaknya sama persis dengan di halaman. */
async function gambarSketsa(area, temuan) {
  if (!area) return null;
  const el = area.querySelector("img") || area.querySelector("svg"); if (!el) return null;
  const im = await muatImg(el.tagName.toLowerCase() === "img" ? el.currentSrc || el.src : svgUrl(el)); if (!im) return null;
  const k = area.getBoundingClientRect(), W = 2600, H = Math.round((W * k.height) / k.width), c = document.createElement("canvas"); c.width = W; c.height = H;
  const g = c.getContext("2d"), z = Math.min(W / im.naturalWidth, H / im.naturalHeight), w = im.naturalWidth * z, h = im.naturalHeight * z, R = 36;
  g.fillStyle = "#fff"; g.fillRect(0, 0, W, H); g.imageSmoothingQuality = "high"; g.drawImage(im, (W - w) / 2, (H - h) / 2, w, h);
  temuan.forEach((t) => {
    const x = Math.min(W - R, Math.max(R, (t.x / 100) * W)), y = Math.min(H - R, Math.max(R, (t.y / 100) * H));
    g.beginPath(); g.arc(x, y, R - 6, 0, 7); g.fillStyle = t.warna; g.fill(); g.lineWidth = 5; g.strokeStyle = "#fff"; g.stroke();
    if (t.baru) { g.beginPath(); g.arc(x, y, R, 0, 7); g.setLineDash([12, 9]); g.strokeStyle = "#111a28"; g.stroke(); g.setLineDash([]); }
    g.fillStyle = tintaTanda(t.kode); g.font = "bold 38px Arial"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(String(t.no), x, y + 2);
  });
  const b = await new Promise((r) => c.toBlob(r, "image/png")); return b && { b, w: W, h: H };
}

export async function bastkDocx(d, { area, qr, tampak = [], tandaTangan = [] }) {
  const [logo, garis, sketsa, kode, ...ttd] = await Promise.all([gambarPng("/logo.png", 320), garisGradasi(), gambarSketsa(area, d.temuan), qr ? gambarPng(svgUrl(qr), 700) : null, ...tandaTangan.map((s) => gambarPng(s, 700))]);
  const kit = kitWord(), { img, sel, brs, tabel, jarak, berkas } = kit, padat = d.temuan.length > 6;
  // isi panjang (banyak tanda, alamat / catatan panjang): huruf dan jarak dikecilkan supaya tetap 1 halaman A4
  const panjang = d.catatan.length + Math.max(...d.pihak.map((q) => q[2].length)), Z = padat ? (panjang > 200 ? 0.84 : 0.92) : panjang > 260 ? 0.9 : 1;
  const r = (t, o = {}) => kit.r(t, { ...o, sz: Math.round((o.sz || 9.5) * Z * 2) / 2 }), p = (t, o = {}) => kit.p(t, { ...o, lh: o.lh && o.lh * Z, sb: (o.sb || 0) * Z, sa: (o.sa || 0) * Z });
  const J = padat ? 4 : 8, fs = padat ? 8.5 : 9.5;
  const judul = (t) => p(r(t, { b: 1, sz: 10.5, c: NAVY }), { lh: 15, sa: 3, lanjut: true });
  const META = 3700, LG = 1150;
  const kop = tabel([LG, LEBAR - LG - META, META], brs(sel(LG, p(logo ? img(logo, ...muat(logo, 50, 50), "Logo PT. Alyssa Auto Logistik") : ""), { v: "center" })
    + sel(LEBAR - LG - META, p(r("PT. ALYSSA AUTO LOGISTIK", { b: 1, sz: 14, c: NAVY }), { lh: 19 }) + p(r("Spesialis Pengiriman Kendaraan", { sz: 9.5 }), { lh: 13 }) + p(r("alyssalogistik.co.id  |  0818 631 135", { sz: 9, c: ABU }), { lh: 13 }), { v: "center" })
    + sel(META, [["No. BASTK", d.no], ["Tanggal", d.tanggal], ["Trip ID", d.trip]].map(([k, v]) => p(r(`${k}\t`, { sz: 8.5, c: ABU }) + r(v, { sz: 8.5, b: 1 }), { tab: [["left", 1020]], lh: 13 })).join(""), { tepi: KOTAK, mar: [70, 110, 70, 110], v: "center" })));
  const h1 = p(img(garis, 538, 2, "Garis"), { sb: 5, sa: 5 }) + p(r("BERITA ACARA SERAH TERIMA KENDARAAN", { b: 1, sz: 15 }), { j: "center", lh: 20 }) + p(r("VEHICLE HANDOVER REPORT", { sz: 9.5, c: ABU }), { j: "center", lh: 13, sa: J - 1 });
  const NP = 2700, hero = tabel([NP, LEBAR - NP], brs(sel(NP, p(r(d.nopol, { b: 1, sz: 15, c: "FFFFFF" }), { j: "center", lh: 22 }), { isi: NAVY, v: "center", mar: [70, 90, 70, 90] })
    + sel(LEBAR - NP, p(r(d.tipe, { b: 1, sz: 12 }), { lh: 17 }) + p(r(d.rute, { sz: 9.5 }), { lh: 13 }), { isi: LEMBUT, tepi: KOTAK, v: "center", mar: [50, 200, 50, 110] })));
  const k3 = [3591, 3591, 3590], spek = tabel(k3, [0, 3].map((o) => brs(d.spek.slice(o, o + 3).map(([k, v], i) => sel(k3[i], p(r(k, { sz: 8.5, c: ABU }), { lh: 11.5 }) + p(r(v, { b: 1, sz: 9.5 }), { lh: 13 }), { tepi: KOTAK, mar: M })).join(""))).join(""));
  const S = LEBAR / 2, pihak = tabel([S, S], brs(d.pihak.map(([k, n, a, hp]) => sel(S, p(r(k, { b: 1, sz: 8.5, c: TEAL }), { lh: 12 }) + p(r(n, { b: 1, sz: 10 }), { lh: 14 }) + p(r(a, { sz: 9 }), {}) + (hp ? p(r(`HP ${hp}`, { sz: 9 }), { lh: 12 }) : ""), { isi: LEMBUT, tepi: KOTAK, mar: M })).join("")));
  // pemeriksaan
  const info = p(r(`Tipe: ${d.tipe}  |  Total Temuan: ${d.temuan.length}\t`, { sz: 9 }) + d.legenda.map((l) => r("\u25CF ", { sz: padat ? 7.5 : 9, c: l.warna.slice(1).toUpperCase() }) + r(`${l.teks}   `, { sz: padat ? 7.5 : 8.5 })).join(""), { tab: [["right", LEBAR]], lh: 13, sa: 3, lanjut: true });
  const gbr = sketsa ? p(img(sketsa, ...muat(sketsa, 538, padat ? 118 : 150), "Sketsa kendaraan dengan tanda kerusakan"), { j: "center", lanjut: true }) : p(r("Sketsa belum dipilih.", { sz: 9, c: ABU }), { j: "center", lh: 14 });
  const label = sketsa && tampak.length ? p(tampak.map((t) => r(`\t${t.nama}`, { b: 1, sz: 8 })).join(""), { tab: tampak.map((t) => ["center", Math.round((LEBAR * (t.dari + t.sampai)) / 200)]), lh: 12, sa: 3 }) : jarak(4);
  const baru = d.temuan.some((t) => t.baru) ? p(r("Lingkaran putus-putus = kerusakan baru yang ditemukan saat tiba. Tanda polos = kondisi awal di asal.", { sz: 8, i: 1, c: ABU }), { lh: 11, sa: 3, lanjut: true }) : "";
  // lebih dari 6 temuan: dua tabel berdampingan, sama seperti di PDF
  const buatTb = (kt, a) => tabel(kt, brs(["No.", "Bagian", "Jenis Kerusakan", "Keterangan"].map((t, i) => sel(kt[i], p(r(t, { b: 1, sz: 8.5, c: NAVY }), { sb, sa: sb, j: i ? "left" : "center" }), { isi: LEMBUT, tepi: KOTAK, mar: MT })).join(""), true)
    + a.map((t) => brs([String(t.no), t.bagian, t.jenis, t.ket].map((v, i) => sel(kt[i], p(r(v, { sz: fs, b: !i, c: !i && t.warna ? t.warna.slice(1).toUpperCase() : undefined }), { sb, sa: sb, j: i ? "left" : "center" }), { tepi: KOTAK, v: "center", mar: MT })).join(""))).join(""));
  const sb = padat ? 1 : 2.5, MT = padat ? [0, 60, 0, 60] : [0, 90, 0, 90], n2 = Math.ceil(d.temuan.length / 2), k2 = [440, 1620, 1130, 2086], L2 = 5276;
  const tb = padat ? tabel([L2, LEBAR - 2 * L2, L2], brs(sel(L2, buatTb(k2, d.temuan.slice(0, n2)) + p("", { lh: 1 })) + sel(LEBAR - 2 * L2, p("", { lh: 1 })) + sel(L2, buatTb(k2, d.temuan.slice(n2)) + p("", { lh: 1 }))))
    : buatTb([620, 2700, 1900, LEBAR - 5220], d.temuan.length ? d.temuan : [{ no: "-", bagian: "-", jenis: "-", ket: "Tidak ada kerusakan yang ditandai." }]);
  const cek = ([l, y]) => p(r(`${y ? "\u2611" : "\u2610"}  ${l}`, { sz: 9.5 }), { lh: 14 }), a = Math.ceil(d.lengkap.length / 2), kl = [2350, 2350, LEBAR - 4700];
  const lengkap = tabel(kl, brs(sel(kl[0], d.lengkap.slice(0, a).map(cek).join("")) + sel(kl[1], d.lengkap.slice(a).map(cek).join("")) + sel(kl[2], p(r("CATATAN TAMBAHAN", { b: 1, sz: 8.5, c: NAVY }), { lh: 13 }) + p(r(d.catatan, { sz: 9 }), {}), { tepi: KOTAK, mar: M })));
  const QK = 4500, SY = LEBAR - QK, QG = 1350, qrT = tabel([QG, QK - QG], brs(sel(QG, p(kode ? img(kode, 58, 58, "Kode QR pelacakan") : ""), { isi: LEMBUT, v: "center", mar: [70, 100, 70, 0], tepi: { top: B, left: B, bottom: B } })
    + sel(QK - QG, p(r("VERIFIKASI DAN PELACAKAN", { b: 1, sz: 8.5, c: NAVY }), { lh: 13 }) + p(r("Pindai untuk memeriksa keaslian ", { sz: 8.5 }) + r(d.no, { sz: 8.5, b: 1 }) + r(" dan memantau perjalanan kendaraan.", { sz: 8.5 }), {}), { isi: LEMBUT, v: "center", mar: [70, 60, 70, 100], tepi: { top: B, bottom: B, right: B } })));
  const syarat = tabel([SY, QK], brs(sel(SY, judul("SYARAT DAN KETENTUAN") + SYARAT.map((t, i) => p(r(`${i + 1}.\t${t}`, { sz: 8.5 }), { ind: 260, tab: [["left", 260]] })).join(""), { mar: [0, 0, 0, 200] }) + sel(QK, qrT + p("", { lh: 1 }))));
  const t3 = tabel(k3, brs(d.ttd.map(([k, n], i) => { const g = ttd[i], u = padat ? 34 : 52, w = g ? muat(g, 130, u) : null; return sel(k3[i], p(r(k, { sz: 9, c: ABU }), { j: "center", lh: 13, lanjut: true }) + p(g ? img(g, ...w, `Tanda tangan ${k}`) : "", g ? { j: "center", lanjut: true } : { lh: u, lanjut: true }) + p(r(n, { b: 1, sz: 9.5 }), { j: "center", atas: [4, "64748B", 3] }), { mar: [0, 380, 0, 380] }); }).join("")));
  return berkas(kop + h1 + hero + jarak(J) + spek + jarak(J) + pihak + jarak(J) + judul("PEMERIKSAAN KONDISI KENDARAAN") + info + gbr + label + baru + tb + jarak(J) + judul("KELENGKAPAN KENDARAAN DAN CATATAN TAMBAHAN") + lengkap + jarak(J) + syarat + jarak(J) + judul("TANDA TANGAN") + t3 + p("", { lh: 1 }), d.no, KAKI);
}
