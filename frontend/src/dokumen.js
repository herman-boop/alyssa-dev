/* Mesin dokumen Alyssa: SATU model data -> pratinjau/cetak (HTML), PDF (teks vektor), gambar WhatsApp (PNG), dan Excel (.xlsx).
   Semua laporan Penjualan, Pembelian, dan Biaya memakai berkas ini, jadi kop, tabel, total, dan angkanya selalu sama di semua keluaran.
   Pembuat modelnya ada di modelLaporan.js. Tidak membaca atau mengubah data server.

   model = {
     judul, noDok, periode, entitas,                 // entitas = getEntity(id)
     pihak: { label, nama, sub },                    // kiri bawah kop
     meta: [[label, nilai]],                         // tambahan di blok kanan
     filter: "Belum lunas",
     bagian: [{ judul, kolom, baris, total, kosong }],
       kolom: [{ t, j, l }]  j = no | teks | tgl | uang | pusat | status ; l = bobot lebar kolom teks
       baris: { s: [sel] } | { g: "judul kelompok", k: "keterangan kanan" } | { sub: [sel] } | { ket: "catatan satu baris" }
       total: [sel]          // hanya dicetak sekali, di akhir tabel
     rekap: [[label, angka, { utama, warna }]],
     catatan: [teks], berkas: "Nama_Berkas" }
   Sel angka = number. Sel kosong pada baris data ditulis "-"; pada subtotal/total dibiarkan kosong. */
import { jsPDF } from "jspdf";
import { Lembar, tulisXlsx, hex } from "./laporanPenjualan";
import { getEntity } from "./docTheme";
import { asalSitus as asal, fontInter } from "./fontDok";
import { htmlKePng, bagikanPng } from "./PenawaranCetak";

const NAVY = "#0f2a5c", INK = "#18212f", MUTE = "#4d5a6b", GARIS = "#b9c3d1", MUDA = "#f1f5fa";
const WARNA = { hijau: "#146c3a", merah: "#b42318", kuning: "#8a4b00", biru: "#0b5cad", abu: MUTE };
const STATUS = { LUNAS: "hijau", DITERIMA: "hijau", DIBAYAR: "hijau", DISETUJUI: "hijau", "BELUM LUNAS": "kuning", SEBAGIAN: "kuning", MENUNGGU: "kuning", SISA: "kuning", "LEBIH BAYAR": "merah", DITOLAK: "merah", BATAL: "merah", DRAFT: "abu", KOSONG: "abu" };
const warnaStatus = (s) => WARNA[STATUS[String(s || "").toUpperCase()] || "biru"];

export const angka = (n) => { const v = Math.round(Number(n) || 0); return (v < 0 ? "-" : "") + Math.abs(v).toLocaleString("id-ID"); };
export const rupiah = (n) => { const v = Math.round(Number(n) || 0); return `${v < 0 ? "- " : ""}Rp ${Math.abs(v).toLocaleString("id-ID")}`; };
/* ISO / Date -> dd/mm/yyyy; kosong atau rusak -> "-" */
export const tgl = (v) => { const m = String(v || "").match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[3]}/${m[2]}/${m[1]}` : "-"; };
export const hariIni = () => new Date().toLocaleDateString("en-CA");
export const rentang = (dari, sampai, kosong = "Semua tanggal") => (dari || sampai ? `${dari ? tgl(dari) : "Awal"} - ${sampai ? tgl(sampai) : "Sekarang"}` : kosong);
export const amanBerkas = (s) => String(s || "").normalize("NFKD").replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "Dokumen";
const KOSONG = /^\s*(null|undefined|nan|—|–|invalid date)?\s*$/i;
const isiTeks = (v, wajib) => (v == null || KOSONG.test(String(v)) ? (wajib ? "-" : "") : String(v));
const selTeks = (k, v, wajib) => (k.j === "uang" ? (v === "" || v == null ? (wajib ? "-" : "") : typeof v === "number" ? angka(v) : String(v)) : isiTeks(v, wajib));
const metaDok = (m) => [["No. Dokumen", m.noDok], ["Tanggal Cetak", tgl(m.tglCetak || hariIni())], ["Periode", m.periode], ...(m.meta || [])].filter(([, v]) => !KOSONG.test(String(v == null ? "" : v)));
const kiri = (k) => k.j === "teks" || k.j === "tgl";

/* ═════════════ HTML: pratinjau, cetak, gambar ═════════════ */
const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const patah = (s) => esc(s).replace(/([_/])/g, "$1<wbr>").replace(/\n/g, "<br>");      // nomor dokumen panjang patah di garis bawah, bukan di tengah angka

const CSS = `
*{margin:0;padding:0;box-sizing:border-box}
html{-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{font-family:"Inter Dok",Inter,"Segoe UI",Arial,sans-serif;font-size:11px;line-height:1.4;color:${INK};background:#fff;font-variant-numeric:tabular-nums}
.dok{width:100%;max-width:186mm;margin:0 auto}
.dok+.dok{break-before:page;margin-top:28px}
.kop{display:grid;grid-template-columns:1.15fr 1fr;gap:26px;padding-bottom:12px;border-bottom:1.5px solid ${NAVY}}
.kop .id{display:flex;gap:12px;align-items:flex-start}.kop img{width:54px;height:54px;object-fit:contain;flex-shrink:0}
.kop .pt{font-size:15px;font-weight:700;color:${NAVY};line-height:1.2}.kop .tag{font-weight:600;margin-top:2px}.kop .al{color:${MUTE};font-size:10px;margin-top:3px}
.kop h1{font-size:16px;font-weight:700;color:${NAVY};line-height:1.2;margin-bottom:6px}
.mt{display:grid;grid-template-columns:auto 1fr;gap:2px 14px;font-size:10.5px}.mt span{color:${MUTE}}.mt b{font-weight:600;overflow-wrap:anywhere}
.ph{display:flex;justify-content:space-between;gap:24px;align-items:flex-end;margin:13px 0 2px}.ph .l,.ph .f{color:${MUTE};font-size:10.5px}.ph .n{font-size:14px;font-weight:700;line-height:1.25}.ph .s{color:${MUTE};font-size:10.5px}.ph .f{text-align:right}.ph .f b{color:${INK};font-weight:600}
h2{font-size:12px;font-weight:700;color:${NAVY};margin:16px 0 6px;break-after:avoid}
.tw{overflow-x:auto}
table{width:100%;border-collapse:collapse;font-size:10.2px}
thead{display:table-header-group}
tr{break-inside:avoid}
th{background:${NAVY};color:#fff;font-weight:600;text-align:left;padding:7px 7px;vertical-align:middle;line-height:1.25}
td{padding:6px 7px;border-bottom:1px dashed ${GARIS};vertical-align:top;overflow-wrap:anywhere}
.r{text-align:right;white-space:nowrap;overflow-wrap:normal}th.r{white-space:normal}.c{text-align:center}.nw{white-space:nowrap;overflow-wrap:normal}
tr.g td{background:${MUDA};font-weight:700;color:${NAVY};padding:6px 7px;border-bottom:1px solid ${GARIS}}tr.g{break-after:avoid}tr.g span{float:right;font-weight:400;color:${MUTE}}
tr.u td{font-weight:600;border-bottom:1px solid ${GARIS}}tr.k td{color:${MUTE};font-size:9.6px;padding-top:0}tr.t td{font-weight:700;border-top:1.5px solid ${NAVY};border-bottom:0;padding-top:8px}
.st{display:inline-block;border:1px solid;border-radius:3px;padding:0 5px;font-size:8.8px;font-weight:700;line-height:1.55;white-space:nowrap}
.ko{color:${MUTE};text-align:center;padding:14px}
.rk{width:58%;min-width:330px;margin:14px 0 0 auto;break-inside:avoid}.rk div{display:flex;justify-content:space-between;gap:20px;padding:6px 7px;border-bottom:1px dashed ${GARIS}}.rk b{font-weight:600;white-space:nowrap}
.rk .u{border-bottom:0;border-top:1.5px solid ${NAVY};font-size:13px;font-weight:700;padding-top:8px}.rk .u b{font-weight:700}
.ct{margin-top:16px;color:${MUTE};font-size:10px;break-inside:avoid}.ct p+p{margin-top:3px}
.ft{display:flex;justify-content:space-between;gap:16px;margin-top:18px;padding-top:7px;border-top:1px solid ${GARIS};color:${MUTE};font-size:9.6px}
@page{size:A4 portrait;margin:10mm 12mm}
@media screen{body{padding:26px 28px}}
@media screen and (max-width:640px){body{padding:16px 14px;font-size:13px}.kop{grid-template-columns:1fr;gap:14px}.kop .al,.mt,.ph .l,.ph .f,.ph .s{font-size:12px}.ph{display:block}.ph .f{text-align:left;margin-top:4px}
table{font-size:12.5px;min-width:var(--mw,640px)}.st{font-size:11px}.rk{width:100%;min-width:0}h2{font-size:14px}.ct,.ft{font-size:11.5px}tr.k td{font-size:11.5px}}
@media print{.tw{overflow:visible}}`;

function htmlTabel(b) {
  const K = b.kolom, bobot = K.reduce((a, k) => a + (k.l || 0), 0) || 1, sisa = Math.max(20, 100 - K.reduce((a, k) => a + (k.l ? 0 : k.j === "no" ? 4 : k.j === "tgl" ? 9 : 11), 0));
  const cls = (k) => (k.j === "uang" ? "r" : k.j === "pusat" || k.j === "status" || k.j === "no" ? "c" : k.j === "tgl" ? "nw" : "");
  const sel = (k, v, wajib) => { const t = selTeks(k, v, wajib); return `<td class="${cls(k)}">${k.j === "status" && t && t !== "-" ? `<span class="st" style="color:${warnaStatus(t)}">${esc(t)}</span>` : k.l ? patah(t) : esc(t)}</td>`; };
  const baris = (b.baris || []).map((r) => (r.g != null ? `<tr class="g"><td colspan="${K.length}">${esc(r.g)}${r.k ? `<span>${esc(r.k)}</span>` : ""}</td></tr>`
    : r.ket != null ? `<tr class="k"><td></td><td colspan="${K.length - 1}">${esc(r.ket)}</td></tr>`
    : `<tr${r.sub ? ' class="u"' : ""}>${K.map((k, i) => sel(k, (r.sub || r.s)[i], !r.sub)).join("")}</tr>`)).join("");
  return `${b.judul ? `<h2>${esc(b.judul)}</h2>` : ""}<div class="tw"><table style="--mw:${Math.max(330, K.length * 100)}px"><colgroup>${K.map((k) => `<col${k.l ? ` style="width:${((k.l / bobot) * sisa).toFixed(1)}%"` : ""}>`).join("")}</colgroup>
<thead><tr>${K.map((k) => `<th class="${cls(k) === "nw" ? "" : cls(k)}">${esc(k.t)}</th>`).join("")}</tr></thead><tbody>${baris || `<tr><td class="ko" colspan="${K.length}">${esc(b.kosong || "Tidak ada data.")}</td></tr>`}${b.total && baris ? `<tr class="t">${K.map((k, i) => sel(k, b.total[i], false)).join("")}</tr>` : ""}</tbody></table></div>`;
}

function htmlSatu(m) {
  const E = m.entitas || getEntity();
  return `<section class="dok"><header class="kop"><div class="id"><img src="${asal()}${E.logo || "/logo.png"}" alt=""><div><div class="pt">${esc(E.name)}</div><div class="tag">${esc(E.tagline || "")}</div><div class="al">${esc(E.address || "")}<br>Telp ${esc(E.phone || "-")}${E.npwp ? `<br>NPWP ${esc(E.npwp)}` : ""}</div></div></div>
<div><h1>${esc(m.judul)}</h1><div class="mt">${metaDok(m).map(([l, v]) => `<span>${esc(l)}</span><b>${patah(v)}</b>`).join("")}</div></div></header>
${m.pihak || m.filter ? `<div class="ph"><div>${m.pihak ? `<div class="l">${esc(m.pihak.label)}</div><div class="n">${esc(isiTeks(m.pihak.nama, true))}</div>${m.pihak.sub ? `<div class="s">${esc(m.pihak.sub)}</div>` : ""}` : ""}</div>${m.filter ? `<div class="f">Ditampilkan: <b>${esc(m.filter)}</b></div>` : ""}</div>` : ""}
${m.bagian.map(htmlTabel).join("")}
${(m.rekap || []).length ? `<div class="rk">${m.rekap.map(([l, v, o = {}]) => `<div${o.utama ? ' class="u"' : ""}${o.warna ? ` style="color:${WARNA[o.warna]}"` : ""}><span>${esc(l)}</span><b>${typeof v === "number" ? rupiah(v) : esc(v)}</b></div>`).join("")}</div>` : ""}
${(m.catatan || []).length ? `<div class="ct">${m.catatan.map((c) => `<p>${esc(c)}</p>`).join("")}</div>` : ""}
<footer class="ft"><span>${esc(E.footerName || E.name)}</span><span>${esc(m.noDok || m.judul)}</span></footer></section>`;
}
const daftarModel = (m) => (Array.isArray(m) ? m : [m]);
const CSS_TETAP = "body{padding:0;width:800px}.lembar{width:800px;padding:26px 28px;background:#fff}.dok{max-width:none}.tw{overflow:visible}";
/* untuk halaman yang dipotret server: isi saja, lebar tetap, tanpa aturan layar HP; saat dicetak jadi A4 biasa */
export function dokIsi(m) {
  const tanpaHp = CSS.replace(/@media screen and \(max-width:640px\)\{[\s\S]*?\}\}\n/, "").replace("@media screen{body{padding:26px 28px}}", "");
  return { css: `${fontInter()}${tanpaHp}@media screen{${CSS_TETAP}}`, html: daftarModel(m).map(htmlSatu).join("") };
}
/* opsi: { cetak: buka dialog cetak otomatis, gambar: lebar tetap untuk PNG } */
export function dokHtml(m, opsi = {}) {
  const ms = daftarModel(m);
  return `<!DOCTYPE html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(ms[0].berkas || ms[0].noDok || ms[0].judul)}</title><style>${fontInter()}${CSS}${opsi.gambar ? CSS_TETAP : ""}</style></head><body><div class="lembar">${ms.map(htmlSatu).join("")}</div>${opsi.cetak ? `<script>Promise.race([document.fonts.ready,new Promise(function(r){setTimeout(r,2500)})]).then(function(){window.focus();window.print()})<\/script>` : ""}</body></html>`;
}
/* dipanggil langsung dari klik supaya tidak diblokir peramban. false = popup diblokir */
export function dokCetak(m) {
  const w = window.open("", "aal_print"); if (!w) return false;
  w.document.open(); w.document.write(dokHtml(m, { cetak: true })); w.document.close(); return true;
}
/* -> "dibagikan" | "diunduh" | "batal" */
export async function dokGambar(m) {
  const ms = daftarModel(m), blob = await htmlKePng(dokHtml(ms, { gambar: true }), 800, ".lembar");
  return bagikanPng(blob, ms[0].berkas || amanBerkas(ms[0].judul), ms[0].judul);
}

/* ═════════════ PDF A4 portrait ═════════════ */
let _font = null, _logo = {};
const b64 = async (url, cek) => { const r = await fetch(url), u = new Uint8Array(await r.arrayBuffer()); if (!r.ok || !cek(u)) throw new Error("berkas"); let s = ""; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); };
/* font dan logo dimuat sekali; gagal = Helvetica / tanpa logo, dokumen tetap jadi */
export async function siapkanPdf(entitas) {
  if (!_font) { try { const [n, b] = await Promise.all(["Regular", "Bold"].map((x) => b64(`${asal()}/fonts/Inter-${x}.ttf`, (u) => u[0] === 0 && u[1] === 1))); _font = { n, b }; } catch (e) { _font = null; } }
  const p = (entitas && entitas.logo) || "/logo.png";
  if (_logo[p] === undefined) { try { _logo[p] = `data:image/png;base64,${await b64(`${asal()}${p}`, (u) => u[0] === 0x89)}`; } catch (e) { _logo[p] = null; } }
  return { font: _font, logo: _logo[p] };
}
export function pasangFont(doc, font) {
  if (!font) return "helvetica";
  try { doc.addFileToVFS("InterR.ttf", font.n); doc.addFont("InterR.ttf", "Inter", "normal"); doc.addFileToVFS("InterB.ttf", font.b); doc.addFont("InterB.ttf", "Inter", "bold"); return "Inter"; } catch (e) { return "helvetica"; }
}
export const amanPdf = (s, inter) => { const t = String(s == null ? "" : s); return (inter ? t : t.replace(/[→↔]/g, "-")).replace(/[^\n\x20-\x7e\u00a0-\u017f\u2013\u2014\u2018\u2019\u201c\u201d\u2022\u2026\u2192\u2194\u2212]/g, ""); };

export function dokPdf(m, aset = {}) {
  const ms = daftarModel(m), doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4", compress: true }), fam = pasangFont(doc, aset.font);
  const W = 210, H = 297, M = 12, R = W - M, CW = W - 2 * M, BAWAH = H - 16, PAD = 1.7;
  let y = 0, halAwal = 1;
  const font = (b, s, c = INK) => { doc.setFont(fam, b ? "bold" : "normal"); doc.setFontSize(s); doc.setTextColor(...hex(c)); };
  const bersih = (t) => amanPdf(t, fam === "Inter");
  const put = (t, x, yy, rata = "left") => doc.text(bersih(t), x, yy, { align: rata });
  const lebar = (t) => doc.getTextWidth(bersih(t));
  /* bungkus kata; kata panjang (nomor dokumen) dipatah di _ atau / lebih dulu */
  const bungkus = (t, w) => {
    const out = [];
    bersih(t).split("\n").forEach((bar) => {
      let kini = "";
      bar.split(/(?<=[\s_/])/).forEach((p) => {
        if (lebar((kini + p).trimEnd()) <= w) { kini += p; return; }
        if (kini.trim()) out.push(kini.trimEnd()); kini = p;
        while (lebar(kini.trimEnd()) > w && kini.length > 1) { let n = kini.length - 1; while (n > 1 && lebar(kini.slice(0, n)) > w) n--; out.push(kini.slice(0, n)); kini = kini.slice(n); }
      });
      out.push(kini.trimEnd());
    });
    return out.length ? out : [""];
  };
  const garis = (yy, c, t, putus, x1 = M, x2 = R) => { doc.setLineDashPattern(putus ? [0.8, 0.8] : [], 0); doc.setDrawColor(...hex(c)); doc.setLineWidth(t); doc.line(x1, yy, x2, yy); doc.setLineDashPattern([], 0); };

  const satu = (m1) => {
    const E = m1.entitas || getEntity();
    const halBaru = () => { doc.addPage(); font(false, 7.5, MUTE); put(`${m1.judul}${m1.pihak ? `: ${isiTeks(m1.pihak.nama, true)}` : ""}`, M, 11); put("Lanjutan", R, 11, "right"); garis(13, GARIS, 0.2); y = 17; };
    const butuh = (h) => { if (y + h > BAWAH) { halBaru(); return true; } return false; };
    /* kop 2 kolom */
    let x = M; if (aset.logo) { try { doc.addImage(aset.logo, "PNG", M, 10, 15, 15, "logo", "FAST"); x = M + 18; } catch (e) { /* tanpa logo */ } }
    font(true, 11, NAVY); put(E.name, x, 14); font(true, 8); put(E.tagline || "", x, 18);
    font(false, 7.2, MUTE); let yk = 21.6; [...bungkus(E.address || "", 72), `Telp ${E.phone || "-"}`, ...(E.npwp ? [`NPWP ${E.npwp}`] : [])].forEach((t) => { put(t, x, yk); yk += 3.2; });
    const xm = 116; let ym = 14; font(true, 11.5, NAVY); bungkus(m1.judul, R - xm).forEach((t) => { put(t, xm, ym); ym += 4.8; }); ym += 0.4;
    font(false, 7.6); const lm = Math.max(...metaDok(m1).map(([l]) => lebar(l))) + 4;
    metaDok(m1).forEach(([l, v]) => { font(false, 7.6, MUTE); put(l, xm, ym); font(true, 7.6); bungkus(v, R - xm - lm).forEach((t, i) => { if (i) ym += 3.4; put(t, xm + lm, ym); }); ym += 3.8; });
    y = Math.max(yk, ym, 27) + 0.6; garis(y, NAVY, 0.4); y += 5.5;
    if (m1.pihak || m1.filter) {
      if (m1.filter) { font(false, 7.6, MUTE); put(`Ditampilkan: ${m1.filter}`, R, y, "right"); }
      if (m1.pihak) { font(false, 7.6, MUTE); put(m1.pihak.label, M, y); y += 4.4; font(true, 10); bungkus(isiTeks(m1.pihak.nama, true), CW).forEach((t) => { put(t, M, y); y += 4.4; }); if (m1.pihak.sub) { font(false, 7.6, MUTE); bungkus(m1.pihak.sub, CW).forEach((t) => { put(t, M, y - 0.4); y += 3.4; }); } } else y += 2;
    }
    /* lebar: kolom angka mengikuti isi terpanjang supaya tidak pernah terpotong; sisanya dibagi kolom teks menurut bobot */
    const hitungLebar = (b, awal) => {
      const K = b.kolom, semua = [...(b.baris || []).filter((r) => r.s || r.sub).map((r) => r.s || r.sub), ...(b.total ? [b.total] : [])];
      let w = [], fs = awal;
      for (; ; fs -= 0.2) {
        w = K.map((k, i) => { if (k.l) return 0; font(true, fs); const kepala = Math.max(...String(k.t).split(" ").map(lebar)); const maks = Math.max(0, ...semua.map((s) => lebar(selTeks(k, s[i], true)))); return Math.max(kepala, maks) + (k.j === "status" ? 2.6 : 0) + 2 * PAD + 0.3; });
        const sisa = CW - w.reduce((a, v) => a + v, 0), bobot = K.reduce((a, k) => a + (k.l || 0), 0);
        if (!bobot) { const f = CW / (w.reduce((a, v) => a + v, 0) || 1); w = w.map((v) => v * f); if (f >= 1 || fs <= 5.8) break; continue; }
        /* kolom teks: selebar isinya kalau muat; kalau tidak, huruf mengecil sampai 6,6 pt dulu, baru teks yang panjang dipatah */
        const alami = K.map((k, i) => (k.l ? Math.max(lebar(k.t), ...semua.map((x) => lebar(selTeks(k, x[i], true)))) + 2 * PAD + 0.3 : 0)), perlu = alami.reduce((a, v) => a + v, 0);
        const muat = perlu <= sisa;
        if (muat) w = w.map((v, i) => (K[i].l ? alami[i] + ((sisa - perlu) * K[i].l) / bobot : v));
        else {
          let aktif = K.map((k, i) => (k.l ? i : -1)).filter((i) => i >= 0), ruang = sisa;
          for (;;) {                                   // kolom yang isinya pendek cukup selebar isinya; sisa ruang untuk kolom yang panjang
            const b2 = aktif.reduce((a, i) => a + K[i].l, 0), bagian = ruang / (b2 || 1), pendek = aktif.filter((i) => alami[i] <= bagian * K[i].l);  // eslint-disable-line no-loop-func
            if (!pendek.length) { aktif.forEach((i) => { w[i] = bagian * K[i].l; }); break; }  // eslint-disable-line no-loop-func
            pendek.forEach((i) => { w[i] = alami[i]; ruang -= alami[i]; }); aktif = aktif.filter((i) => !pendek.includes(i));  // eslint-disable-line no-loop-func
            if (!aktif.length) break;
          }
        }
        if (muat || fs <= 5.8 || (fs <= 6.6 && sisa >= bobot * 8.2)) break;
      }
      return { w, fs };
    };
    const fsDok = Math.min(...m1.bagian.map((b) => hitungLebar(b, 7.8).fs));   // satu ukuran huruf untuk semua tabel di dokumen ini
    m1.bagian.forEach((b) => {
      const K = b.kolom, { w, fs } = hitungLebar(b, fsDok);
      const LH = fs * 0.46, X = []; w.reduce((a, v, i) => { X[i] = a; return a + v; }, M);
      const tulis = (k, i, t, yy) => { const r = k.j === "uang"; if (r) put(t, X[i] + w[i] - PAD, yy, "right"); else if (kiri(k)) put(t, X[i] + PAD, yy); else put(t, X[i] + w[i] / 2, yy, "center"); };
      const kepala = () => {
        font(true, fs, "#ffffff"); const t = K.map((k, i) => bungkus(k.t, w[i] - 2 * PAD)), h = Math.max(...t.map((a) => a.length)) * LH + 3;
        doc.setFillColor(...hex(NAVY)); doc.rect(M, y, CW, h, "F"); t.forEach((a, i) => a.forEach((s, j) => tulis(K[i], i, s, y + 1.5 + LH * (j + 0.78) + (h - 3 - a.length * LH) / 2))); y += h;
      };
      y += 5; butuh(26); if (b.judul) { font(true, 9, NAVY); put(b.judul, M, y); y += 2.4; }
      kepala();
      const rs = [...(b.baris || []), ...(b.total && (b.baris || []).length ? [{ tot: b.total }] : [])];
      if (!rs.length) { font(false, fs, MUTE); put(b.kosong || "Tidak ada data.", M + CW / 2, y + 6, "center"); y += 9; garis(y, GARIS, 0.2, true); }
      rs.forEach((r, ri) => {
        if (r.g != null) {
          if (butuh(14)) kepala(); font(true, fs, NAVY); const t = bungkus(r.g, CW - 40), h = t.length * LH + 2.6; doc.setFillColor(...hex(MUDA)); doc.rect(M, y, CW, h, "F");
          t.forEach((s, j) => put(s, M + PAD, y + 1.3 + LH * (j + 0.78))); if (r.k) { font(false, fs - 0.4, MUTE); put(r.k, R - PAD, y + 1.3 + LH * 0.78, "right"); } y += h; garis(y, GARIS, 0.2); return;
        }
        if (r.ket != null) { font(false, fs - 0.5, MUTE); const x0 = X[1] || M, t = bungkus(r.ket, R - x0 - 2 * PAD), h = t.length * LH + 1.6; if (butuh(h)) kepala(); font(false, fs - 0.5, MUTE); t.forEach((s, j) => put(s, x0 + PAD, y + 0.6 + LH * (j + 0.78))); y += h; garis(y, GARIS, 0.2, true); return; }
        const s = r.s || r.sub || r.tot, tebal = !!(r.sub || r.tot); font(tebal, fs);
        const t = K.map((k, i) => { const v = selTeks(k, s[i], !!r.s); return k.l ? bungkus(v, w[i] - 2 * PAD) : [v]; });
        const h = Math.max(...t.map((a) => a.length)) * LH + 2.8 + (r.tot ? 0.8 : 0), nempel = rs[ri + 1] && rs[ri + 1].tot ? 8 : 0;
        if (butuh(h + nempel)) kepala();
        if (r.tot) garis(y, NAVY, 0.4);
        t.forEach((a, i) => { const k = K[i]; if (k.j === "status" && a[0] && a[0] !== "-") { const c = warnaStatus(a[0]); font(true, fs - 1.1, c); const lw = lebar(a[0]) + 2; doc.setDrawColor(...hex(c)); doc.setLineWidth(0.2); doc.roundedRect(X[i] + (w[i] - lw) / 2, y + 1.1, lw, LH + 0.5, 0.6, 0.6); put(a[0], X[i] + w[i] / 2, y + 1.45 + LH * 0.78 - 0.1, "center"); return; }
          font(tebal, fs); a.forEach((q, j) => tulis(k, i, q, y + 1.4 + (r.tot ? 0.8 : 0) + LH * (j + 0.78))); });
        y += h; if (!r.tot) garis(y, GARIS, 0.2, !r.sub);
      });
    });
    const rk = m1.rekap || [];
    if (rk.length) {
      const lw = 104, x0 = R - lw; y += 4; butuh(rk.length * 5.6 + 6);
      rk.forEach(([l, v, o = {}]) => { const f = o.utama ? 10 : 8.2, c = o.warna ? WARNA[o.warna] : INK, nil = typeof v === "number" ? rupiah(v) : String(v); if (o.utama) { garis(y, NAVY, 0.4, false, x0); y += 0.8; } font(true, f, c); const vw = lebar(nil); font(!!o.utama, f, c); const t = bungkus(l, lw - vw - 9), h = t.length * f * 0.44 + 2.4; t.forEach((s, j) => put(s, x0 + PAD, y + 1.2 + f * 0.44 * (j + 0.8))); font(true, f, c); put(nil, R - PAD, y + 1.2 + f * 0.352, "right"); y += h; if (!o.utama) garis(y, GARIS, 0.2, true, x0); });
    }
    if ((m1.catatan || []).length) { y += 5; font(false, 7.4, MUTE); m1.catatan.forEach((c) => { const t = bungkus(c, CW); butuh(t.length * 3.4); font(false, 7.4, MUTE); t.forEach((s) => { put(s, M, y); y += 3.4; }); y += 0.6; }); }
    const n = doc.getNumberOfPages();
    for (let q = halAwal; q <= n; q++) { doc.setPage(q); garis(H - 11, GARIS, 0.2); font(false, 7, MUTE); put(E.footerName || E.name, M, H - 7.4); put(m1.noDok || m1.judul, W / 2, H - 7.4, "center"); put(`Halaman ${q - halAwal + 1} dari ${n - halAwal + 1}`, R, H - 7.4, "right"); }
    halAwal = n + 1;
  };
  ms.forEach((m1, i) => { if (i) doc.addPage(); satu(m1); });
  return doc;
}
export async function dokUnduhPdf(m) { const ms = daftarModel(m); dokPdf(ms, await siapkanPdf(ms[0].entitas)).save(`${ms[0].berkas || amanBerkas(ms[0].judul)}.pdf`); }

/* ═════════════ Excel ═════════════
   Lembar 1 = rincian + rekap; tiap bagian lain (Riwayat Pembayaran, ...) di lembarnya sendiri, jadi 1 kolom = 1 jenis data dan bisa disaring. */
const G = { teks: 0, judul: 1, redup: 2, seksi: 3, th: 4, thR: 5, sel: 6, uang: 7, pusat: 8, grup: 9, subT: 10, subU: 11, totT: 12, totU: 13, tebal: 14, hijau: 15, kuning: 16, merah: 17, abu: 18, biru: 19 };
const fnt = (sz, c, b) => `<font>${b ? "<b/>" : ""}<sz val="${sz}"/><color rgb="FF${c}"/><name val="Segoe UI"/><family val="2"/></font>`;
const sisi = (n, st, c) => (st ? `<${n} style="${st}"><color rgb="FF${c}"/></${n}>` : `<${n}/>`);
const bdr = (a, b) => `<border><left/><right/>${sisi("top", a, "0F2A5C")}${sisi("bottom", b, "B9C3D1")}<diagonal/></border>`;
const xf = (n, f, i, b, al) => `<xf numFmtId="${n}" fontId="${f}" fillId="${i}" borderId="${b}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="${al.v || "top"}"${al.h ? ` horizontal="${al.h}"` : ""}${al.w ? ' wrapText="1"' : ""}/></xf>`;
const isiW = (c) => `<fill><patternFill patternType="solid"><fgColor rgb="FF${c}"/></patternFill></fill>`;
const KI = { h: "left", w: 1 }, KA = { h: "right" }, TE = { h: "center" };
const XF = [xf(0, 0, 0, 0, {}), xf(0, 1, 0, 0, {}), xf(0, 2, 0, 0, {}), xf(0, 3, 0, 0, {}), xf(0, 4, 2, 0, { h: "left", v: "center", w: 1 }), xf(0, 4, 2, 0, { h: "right", v: "center", w: 1 }), xf(0, 0, 0, 1, KI), xf(164, 0, 0, 1, KA), xf(0, 0, 0, 1, TE), xf(0, 3, 3, 1, { h: "left" }), xf(0, 5, 0, 1, KI), xf(164, 5, 0, 1, KA), xf(0, 5, 0, 2, KI), xf(164, 5, 0, 2, KA), xf(0, 5, 0, 0, {}), ...[6, 7, 8, 9, 10].map((f) => xf(0, f, 0, 1, TE))];
const GAYA = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0"/></numFmts><fonts count="11">${fnt(10, "18212F")}${fnt(15, "0F2A5C", 1)}${fnt(10, "4D5A6B")}${fnt(11, "0F2A5C", 1)}${fnt(10, "FFFFFF", 1)}${fnt(10, "18212F", 1)}${["146C3A", "8A4B00", "B42318", "4D5A6B", "0B5CAD"].map((c) => fnt(10, c, 1)).join("")}</fonts><fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${isiW("0F2A5C")}${isiW("F1F5FA")}</fills><borders count="3">${bdr()}${bdr("", "hair")}${bdr("medium", "")}</borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${XF.length}">${XF.join("")}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
const namaLembar = (n, pakai) => { const b = String(n || "Laporan").replace(/[\\/?*[\]:]/g, " ").trim().slice(0, 28) || "Laporan"; let s = b, i = 2; while (pakai.has(s.toLowerCase())) s = `${b.slice(0, 25)} ${i++}`; pakai.add(s.toLowerCase()); return s; };

function lembarBagian(m, b, denganRekap) {
  const E = m.entitas || getEntity(), adaKet = (b.baris || []).some((r) => r.ket != null), K = adaKet ? [...b.kolom, { t: "Keterangan", j: "teks", l: 3 }] : b.kolom;
  const L = new Lembar(), maks = K.map((k) => Math.max(...String(k.t).split(" ").map((t) => t.length))); let r = 1;
  const ukur = (i, v) => { const t = typeof v === "number" ? angka(v) : String(v == null ? "" : v); maks[i] = Math.max(maks[i], ...t.split("\n").map((z) => z.length)); };
  L.set(r, 0, m.judul, G.judul); L.tinggi[r] = 24; r++;
  L.set(r, 0, `${E.name}, ${E.tagline || ""}`, G.tebal); r++;
  L.set(r, 0, [E.address, `Telp ${E.phone || "-"}`, E.npwp ? `NPWP ${E.npwp}` : ""].filter(Boolean).join("  |  "), G.redup); r++;
  if (m.pihak) { L.set(r, 0, `${m.pihak.label}: ${isiTeks(m.pihak.nama, true)}${m.pihak.sub ? `  |  ${m.pihak.sub}` : ""}`, G.tebal); r++; }
  L.set(r, 0, metaDok(m).map(([l, v]) => `${l}: ${v}`).join("  |  "), G.redup); r++;
  if (m.filter) { L.set(r, 0, `Ditampilkan: ${m.filter}`, G.redup); r++; }
  r++; if (b.judul) { L.set(r, 0, b.judul, G.seksi); r++; }
  K.forEach((k, i) => L.set(r, i, k.t, k.j === "uang" ? G.thR : G.th)); L.tinggi[r] = 30; L.beku = r; r++;
  const gaya = (k, v) => (k.j === "uang" ? G.uang : k.j === "status" && v && v !== "-" ? G[STATUS[String(v).toUpperCase()] || "biru"] : k.j === "pusat" || k.j === "no" ? G.pusat : G.sel);
  const nilai = (k, v, wajib) => (k.j === "uang" || k.j === "no" || k.j === "pusat" ? (typeof v === "number" ? v : selTeks(k, v, wajib)) : isiTeks(v, wajib));
  (b.baris || []).forEach((q, qi) => {
    if (q.g != null) { K.forEach((_, i) => L.set(r, i, i ? "" : `${q.g}${q.k ? `  (${q.k})` : ""}`, G.grup)); L.gabung(r, 0, r, K.length - 1); r++; return; }
    if (q.ket != null) return;                                                       // sudah ditulis di kolom Keterangan baris sebelumnya
    const n = b.baris[qi + 1], s = [...(q.s || q.sub), ...(adaKet ? [n && n.ket != null ? n.ket : ""] : [])];
    K.forEach((k, i) => { const v = nilai(k, s[i], !!q.s && i < b.kolom.length); ukur(i, v); L.set(r, i, v, q.sub ? (k.j === "uang" ? G.subU : G.subT) : gaya(k, v)); }); r++;
  });
  if (!(b.baris || []).length) { L.set(r, 0, b.kosong || "Tidak ada data.", G.redup); r++; }
  if (b.total && (b.baris || []).length) { K.forEach((k, i) => { const v = nilai(k, b.total[i], false); if (i) ukur(i, v); L.set(r, i, v, k.j === "uang" ? G.totU : G.totT); }); r++; }
  if (denganRekap && (m.rekap || []).length) {
    r++; L.set(r, 0, "Rekap", G.seksi); r++;
    const u = K.map((k, i) => [k, i]).filter(([k]) => k.j === "uang").map(([, i]) => i).pop() ?? K.length - 1;
    m.rekap.forEach(([l, v, o = {}]) => { for (let i = 0; i <= u; i++) L.set(r, i, i === 0 ? l : i === u ? (typeof v === "number" ? Math.round(v) : v) : "", o.utama ? (i === u ? G.totU : G.totT) : i === u ? G.uang : G.sel); if (u > 1) L.gabung(r, 0, r, u - 1); ukur(u, v); r++; });
  }
  if (denganRekap && (m.catatan || []).length) { r++; m.catatan.forEach((c) => { L.set(r, 0, c, G.redup); r++; }); }
  L.potret = true;
  L.lebar = K.map((k, i) => Math.min(k.l ? 44 : 24, Math.max(k.j === "no" ? 6 : k.j === "uang" ? 15 : 11, Math.ceil(maks[i] * 1.12) + 3)));
  return L;
}
export async function dokXlsx(m) {
  const ms = daftarModel(m), pakai = new Set(), sheets = [];
  ms.forEach((x) => x.bagian.forEach((b, i) => sheets.push({ nama: namaLembar(ms.length > 1 ? `${i ? "Bayar " : ""}${(x.pihak && x.pihak.nama) || x.judul}` : b.lembar || b.judul || x.judul, pakai), xml: lembarBagian(x, b, i === 0).xml() })));
  return tulisXlsx(sheets, GAYA);
}
export async function dokUnduhXlsx(m) {
  const ms = daftarModel(m), blob = await dokXlsx(ms), a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `${ms[0].berkas || amanBerkas(ms[0].judul)}.xlsx`;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
