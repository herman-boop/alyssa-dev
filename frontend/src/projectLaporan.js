/* Laporan Project: PDF (A4 portrait, teks vektor), Cetak, dan Excel (.xlsx, terbuka di Microsoft 365 / Excel).
   Murni baca data project yang sedang tampil; tidak mengubah data apa pun. Memakai mesin yang sama dengan Laporan Penjualan
   (jsPDF + penulis xlsx tanpa pustaka tambahan), jadi gaya dan kop-nya seragam.
   Input: item = { p: project (angka boleh string), h: hasil hitung() dari ProjectPage }.
     • laporan DAFTAR  : ringkasan semua project yang sedang difilter (+ satu sheet rincian per project di Excel)
     • laporan DETAIL  : satu project lengkap (info, pajak, unit, biaya per supplier, margin) */
import { jsPDF } from "jspdf";
import { Lembar, S, tulisXlsx, hex, AKSEN, NAVY, ABU, GARIS } from "./laporanPenjualan";
import { getEntity } from "./docTheme";

const num = (v) => { const s = String(v ?? "").replace(/[^\d]/g, ""); return s ? parseInt(s, 10) : 0; };
const fmt = (n) => { const v = Math.round(Number(n) || 0); return (v < 0 ? "-" : "") + Math.abs(v).toLocaleString("id-ID"); };
const rpT = (n) => `${(Number(n) || 0) < 0 ? "- " : ""}Rp ${fmt(Math.abs(Number(n) || 0))}`;
const pctT = (p) => (p == null ? "" : `${String(p).replace(".", ",")}%`);
const tgl = (iso) => { const q = String(iso || "").split("-"); return q.length === 3 ? `${q[2]}/${q[1]}/${q[0]}` : ""; };
const JENIS = { kapal: "Biaya Kapal", self_loader: "Self Loader", lowbed: "Lowbed", dolly: "Dolly", self_drive: "Self Drive", towing: "Towing Car", car_carrier: "Car Carrier", lain: "Lain-lain" };
const KAT = { alat_berat: "Alat Berat", kendaraan: "Pengiriman Kendaraan" };
const STAT = { berjalan: "BERJALAN", selesai: "SELESAI", batal: "BATAL" };
const namaBiaya = (b) => b.label || JENIS[b.jenis] || "Lain-lain";
/* h.total (hasil hitung ProjectPage) = TOTAL TAGIHAN; total biaya = HPP unit + biaya bersama */
export const biayaTot = (h) => (h.hppUnit || 0) + (h.hppBersama || 0);
const rute = (p) => (p.asal || p.tujuan ? `${p.asal || "?"} - ${p.tujuan || "?"}` : "");
const bersih = (s) => String(s || "").replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "");
const ent = (items) => getEntity(((items[0] || {}).p || {}).entity_id);

/* satu project → baris biaya rata (bersama + per unit) dan rincian per supplier */
export function barisBiaya(p) {
  const rows = [];
  (p.biaya || []).forEach((b) => { if (num(b.amount) > 0) rows.push({ unit: "", nama: namaBiaya(b), supplier: (b.supplier || "").trim(), ket: b.keterangan || "", amount: num(b.amount) }); });
  (p.unit || []).forEach((u, i) => (u.biaya || []).forEach((b) => { if (num(b.amount) > 0) rows.push({ unit: u.nama || `Unit ${i + 1}`, nama: namaBiaya(b), supplier: (b.supplier || "").trim(), ket: b.keterangan || "", amount: num(b.amount) }); }));
  return rows;
}
export function perSupplier(p) {
  const m = {}; barisBiaya(p).forEach((r) => { m[r.supplier] = (m[r.supplier] || 0) + r.amount; });
  return Object.entries(m).sort((a, b) => b[1] - a[1]);
}
export function totalDaftar(items) {
  return items.reduce((a, { h }) => ({ kontrak: a.kontrak + h.sub, dpp: a.dpp + h.dpp, ppn: a.ppn + h.ppn, pph23: a.pph23 + h.pph23, biaya: a.biaya + biayaTot(h), margin: a.margin + h.margin }),
    { kontrak: 0, dpp: 0, ppn: 0, pph23: 0, biaya: 0, margin: 0 });
}
export const baris = (h, p) => [
  ["Tagihan", h.sub, false],
  ...(p.ppn ? [["DPP (tanpa PPN)", h.dpp, false], ["PPN 1,1%", h.ppn, false], ["Total tagihan ke pelanggan", h.total, true]] : []),
  ...(p.pph23 ? [["Potongan PPh 23 (2% dari DPP)", -h.pph23, false], ["Diterima setelah PPh 23", h.diterima, true]] : []),
  ...((p.unit || []).length ? [["HPP seluruh unit", h.hppUnit, false], ["Biaya bersama grup", h.hppBersama, false]] : [["Total biaya", h.hppBersama, false]]),
];
export const namaBerkasProject = (items, mode, ext) => `Laporan_Project_${mode === "detail" && items[0] ? bersih(items[0].p.nama) : "Daftar"}.${ext}`;

/* ═══════════════════════════ PDF ═══════════════════════════ */
export function buatPdfProject(items, ctx) {
  const mode = ctx.mode, E = ent(items), doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const W = 210, H = 297, M = 10, CW = W - 2 * M, BAWAH = H - 13, LH = 3.7;
  const fill = (c) => doc.setFillColor(...hex(c)), draw = (c) => doc.setDrawColor(...hex(c)), txt = (c) => doc.setTextColor(...hex(c));
  const font = (b, s) => { doc.setFont("helvetica", b ? "bold" : "normal"); doc.setFontSize(s); };
  const put = (t, x, y, o) => doc.text(String(t), x, y, o);
  const solid = () => doc.setLineDashPattern([], 0), dashed = () => doc.setLineDashPattern([0.9, 0.9], 0);
  const strip = () => { const w = W / 3; AKSEN.forEach((c, i) => { fill(c); doc.rect(i * w, 0, w + 0.3, 2.2, "F"); }); };
  const judul = mode === "detail" ? "LAPORAN PROJECT" : "LAPORAN DAFTAR PROJECT";
  let y;
  const kepala = (penuh) => {
    strip();
    if (!penuh) { font(true, 9); txt(NAVY); put(`${judul} - lanjutan`, M, 11); y = 15; return; }
    font(true, 15); txt(NAVY); put(judul, M, 13);
    let yy = 18.5; font(false, 8.5); txt(NAVY);
    ctx.sub.forEach((t) => { doc.splitTextToSize(t, 112).slice(0, 2).forEach((u) => { put(u, M, yy); yy += 4; }); });
    if (ctx.logo) { try { doc.addImage(ctx.logo, "PNG", W - M - 15, 6, 15, 15); } catch (e) { /* tanpa logo */ } }
    font(true, 11); txt(NAVY); put(E.name, W - M - 17, 11.5, { align: "right" });
    font(false, 8); txt(ABU); put(E.tagline || "", W - M - 17, 16, { align: "right" });
    if (E.address) { font(false, 6.8); doc.splitTextToSize(String(E.address), 62).slice(0, 2).forEach((t, i) => put(t, W - M - 17, 20 + i * 3.1, { align: "right" })); }
    y = Math.max(yy, 25) + 2;
  };
  const butuh = (h) => { if (y + h > BAWAH) { doc.addPage(); kepala(false); } };
  const bar = (t) => { butuh(14); fill("#eef2f7"); doc.roundedRect(M, y, CW, 6.4, 1.5, 1.5, "F"); font(true, 9); txt(NAVY); put(t, M + 2, y + 4.4); y += 8.6; };
  const garis = () => { dashed(); draw("#9aa5b4"); doc.setLineWidth(0.25); doc.line(M, y, W - M, y); };
  const kv = (l, v, tebal, warna) => { butuh(6); font(false, 8.6); txt(ABU); put(l, M + 2, y + 4); font(true, 8.8); txt(warna || NAVY); put(v, W - M - 2, y + 4, { align: "right" }); if (tebal) { /* tebal = garis atas */ } garis(); y += 5.6; };

  kepala(true);

  if (mode === "detail") {
    const { p, h } = items[0];
    bar("Informasi Project");
    [["Nama project", p.nama], ["Pelanggan", p.pelanggan || "-"], ["Jenis", KAT[p.kategori] || "-"], ["Tanggal", tgl(p.tanggal) || "-"], ["Status", STAT[p.status] || "-"], ["Rute", rute(p) || "-"], ["Entitas (Laba Rugi)", E.name]].forEach(([l, v]) => kv(l, v));
    y += 2; bar("Ringkasan Tagihan, Pajak, dan Biaya");
    baris(h, p).forEach(([l, v, t]) => kv(l, rpT(v), t));
    butuh(10); fill(h.margin < 0 ? "#fde8e8" : "#e6f6ec"); doc.rect(M, y + 1, CW, 8, "F");
    font(true, 10.5); txt(h.margin < 0 ? "#b91c1c" : "#15803d"); put(h.margin < 0 ? "RUGI" : "MARGIN", M + 2, y + 6.6);
    put(`${rpT(h.margin)}${h.pct != null ? `  (${pctT(h.pct)})` : ""}`, W - M - 2, y + 6.6, { align: "right" }); y += 12;
    font(false, 7.2); txt(ABU); doc.splitTextToSize(`Margin = ${p.ppn ? "DPP (tanpa PPN)" : "tagihan"} - seluruh HPP, sebelum pajak penghasilan. Angka pajak hanya estimasi; faktur pajak diterbitkan tim pajak.`, CW).forEach((t) => { put(t, M, y); y += 3.2; }); y += 2;

    if ((p.unit || []).length) {
      bar(`Unit (${p.unit.length})`);
      const X = { no: M + 2, nm: M + 9, tag: M + 118, hpp: M + 148, mg: W - M - 2 };
      const head = () => { font(true, 8); txt(NAVY); put("No", X.no, y + 4); put("Unit / Keterangan", X.nm, y + 4); put("Tagihan", X.tag, y + 4, { align: "right" }); put("HPP", X.hpp, y + 4, { align: "right" }); put("Margin", X.mg, y + 4, { align: "right" }); y += 6; garis(); };
      head();
      p.unit.forEach((u, i) => {
        const hg = num(u.harga), dpp = p.ppn && p.ppn_termasuk !== false ? Math.round(hg / 1.011) : hg;
        const hpp = (u.biaya || []).reduce((a, b) => a + num(b.amount), 0), mg = dpp - hpp;
        const nm = doc.splitTextToSize([u.nama || `Unit ${i + 1}`, u.keterangan].filter(Boolean).join(" - "), 100), hh = Math.max(1, nm.length) * LH + 2;
        if (y + hh > BAWAH) { doc.addPage(); kepala(false); head(); }
        font(false, 8); txt(NAVY); put(i + 1, X.no, y + 3.7); nm.forEach((t, k) => put(t, X.nm, y + 3.7 + k * LH));
        put(fmt(num(u.harga)), X.tag, y + 3.7, { align: "right" }); put(fmt(hpp), X.hpp, y + 3.7, { align: "right" });
        font(true, 8); txt(mg < 0 ? "#b91c1c" : "#15803d"); put(fmt(mg), X.mg, y + 3.7, { align: "right" }); y += hh; garis();
      });
      y += 3;
    }

    const rows = barisBiaya(p);
    bar(`Rincian Biaya (HPP)${rows.length ? "" : " - belum ada biaya"}`);
    if (rows.length) {
      const X = { jn: M + 2, sp: M + 52, kt: M + 98, am: W - M - 2 };
      const head = () => { font(true, 8); txt(NAVY); put("Jenis biaya", X.jn, y + 4); put("Supplier", X.sp, y + 4); put("Keterangan", X.kt, y + 4); put("Nominal (Rp)", X.am, y + 4, { align: "right" }); y += 6; garis(); };
      head();
      rows.forEach((r) => {
        const a = doc.splitTextToSize(r.unit ? `${r.nama} (${r.unit})` : r.nama, 48), b = doc.splitTextToSize(r.supplier || "-", 44), c = doc.splitTextToSize(r.ket || "-", 56);
        const hh = Math.max(a.length, b.length, c.length) * LH + 2;
        if (y + hh > BAWAH) { doc.addPage(); kepala(false); head(); }
        font(false, 8); txt(NAVY); a.forEach((t, k) => put(t, X.jn, y + 3.7 + k * LH)); b.forEach((t, k) => put(t, X.sp, y + 3.7 + k * LH));
        txt(ABU); c.forEach((t, k) => put(t, X.kt, y + 3.7 + k * LH)); font(true, 8); txt(NAVY); put(fmt(r.amount), X.am, y + 3.7, { align: "right" }); y += hh; garis();
      });
      y += 3;
      const ps = perSupplier(p);
      bar("Rincian Pembayaran per Supplier");
      ps.forEach(([nm, v]) => kv(nm || "Belum diisi supplier", `Rp ${fmt(v)}`));
    }
    if (p.catatan) { y += 2; bar("Catatan"); font(false, 8.6); txt(NAVY); doc.splitTextToSize(p.catatan, CW - 4).forEach((t) => { butuh(5); put(t, M + 2, y + 3.5); y += LH; }); }
  } else {
    const X = { tgl: M + 1.5, nm: M + 17, st: M + 86, dpp: M + 122, bi: M + 148, mg: W - M - 1.5 };
    const head = () => {
      font(true, 8); txt(NAVY); dashed(); draw("#8a94a3"); doc.setLineWidth(0.3); doc.rect(M, y, CW, 6.6);
      put("Tgl", X.tgl, y + 4.5); put("Project / Pelanggan", X.nm, y + 4.5); put("Status", X.st, y + 4.5);
      put("DPP (Rp)", X.dpp, y + 4.5, { align: "right" }); put("Biaya (Rp)", X.bi, y + 4.5, { align: "right" }); put("Margin (Rp)", X.mg, y + 4.5, { align: "right" }); y += 6.6;
    };
    head();
    const tot = totalDaftar(items), TT = 3 * 5.8 + 3;
    if (!items.length) { font(false, 9); txt(ABU); dashed(); doc.rect(M, y, CW, 9); put("Tidak ada project pada filter ini.", W / 2, y + 5.8, { align: "center" }); y += 9; }
    items.forEach(({ p, h }, idx) => {
      font(true, 8); const a = doc.splitTextToSize(p.nama || "-", 66);
      font(false, 7.4); const b = doc.splitTextToSize([p.pelanggan, rute(p), (p.unit || []).length ? `${p.unit.length} unit` : ""].filter(Boolean).join(" · ") || "-", 66);
      const hh = (a.length + b.length) * LH + 2;
      if (y + hh + (idx === items.length - 1 ? TT : 0) > BAWAH) { doc.addPage(); kepala(false); head(); }
      const t0 = y + 3.6;
      font(false, 8); txt(NAVY); put(tgl(p.tanggal), X.tgl, t0);
      font(true, 8); a.forEach((t, k) => put(t, X.nm, t0 + k * LH));
      font(false, 7.4); txt(ABU); b.forEach((t, k) => put(t, X.nm, t0 + (a.length + k) * LH));
      font(true, 7.6); txt(p.status === "selesai" ? "#15803d" : p.status === "batal" ? ABU : "#2563eb"); put(STAT[p.status] || "", X.st, t0);
      font(false, 8); txt(NAVY); put(fmt(h.dpp), X.dpp, t0, { align: "right" }); put(fmt(biayaTot(h)), X.bi, t0, { align: "right" });
      font(true, 8); txt(h.margin < 0 ? "#b91c1c" : "#15803d"); put(fmt(h.margin), X.mg, t0, { align: "right" });
      if (h.pct != null) { font(false, 7); put(pctT(h.pct), X.mg, t0 + LH, { align: "right" }); }
      dashed(); draw("#9aa5b4"); doc.setLineWidth(0.25); doc.line(M, y + hh, W - M, y + hh); doc.line(M, y, M, y + hh); doc.line(W - M, y, W - M, y + hh); y += hh;
    });
    if (y + TT > BAWAH) { doc.addPage(); kepala(false); }
    y += 3; solid();
    [["TOTAL DPP", tot.dpp], ["TOTAL BIAYA", tot.biaya], [tot.margin < 0 ? "TOTAL RUGI" : "TOTAL MARGIN", tot.margin]].forEach(([l, v], i, arr) => {
      const last = i === arr.length - 1;
      if (last) { fill(tot.margin < 0 ? "#fde8e8" : "#e6f6ec"); doc.rect(M + 58, y - 0.2, CW - 58, 6, "F"); txt(tot.margin < 0 ? "#b91c1c" : "#15803d"); } else txt(NAVY);
      font(true, last ? 9 : 8.5); put(l, W - M - 52, y + 4.2, { align: "right" }); put(rpT(v), W - M - 2.5, y + 4.2, { align: "right" });
      if (!last) { dashed(); draw("#9aa5b4"); doc.setLineWidth(0.25); doc.line(M + 58, y + 5.6, W - M, y + 5.6); }
      y += 5.8;
    });
  }
  const n = doc.getNumberOfPages();
  for (let q = 1; q <= n; q++) {
    doc.setPage(q); font(false, 7.2); txt(ABU); solid(); draw(GARIS); doc.setLineWidth(0.2); doc.line(M, H - 9.5, W - M, H - 9.5);
    put(`${E.footerName || E.name}  -  ${judul}`, M, H - 5.5); font(true, 7.6); put(`Halaman ${q} / ${n}`, W / 2, H - 5.5, { align: "center" });
    font(false, 7.2); put(`Dicetak ${tgl(new Date().toISOString().slice(0, 10))}`, W - M, H - 5.5, { align: "right" });
  }
  return doc;
}

/* ═══════════════════════════ Excel ═══════════════════════════ */
function lembarDetail({ p, h }, E) {
  const L = new Lembar(); L.lebar = [34, 30, 38, 20]; let r = 1;
  L.set(r, 0, p.nama || "Project", S.judul); L.set(r, 3, E.name, S.tebal); L.tinggi[r] = 22; r++;
  L.set(r, 0, `${KAT[p.kategori] || ""}${p.pelanggan ? "  |  " + p.pelanggan : ""}`, S.abu); L.set(r, 3, E.tagline || "", S.abu); r++;
  L.set(r, 0, [`Tanggal: ${tgl(p.tanggal)}`, `Status: ${STAT[p.status] || ""}`, rute(p) ? `Rute: ${rute(p)}` : ""].filter(Boolean).join("   |   "), S.tebal); r += 2;
  L.set(r, 0, "RINGKASAN TAGIHAN, PAJAK, DAN BIAYA", S.banner); for (let c = 1; c < 4; c++) L.set(r, c, "", S.banner); L.gabung(r, 0, r, 3); L.tinggi[r] = 20; r++;
  baris(h, p).forEach(([l, v, t]) => { L.set(r, 0, l, t ? S.kotakT : S.kotak); L.set(r, 1, "", S.kotak); L.set(r, 2, "IDR", S.kotakR); L.set(r, 3, v, t ? S.intKotakT : S.intKotak); L.gabung(r, 0, r, 1); r++; });
  L.set(r, 0, h.margin < 0 ? "RUGI" : "MARGIN", S.kotakT); L.set(r, 1, h.pct != null ? pctT(h.pct) : "", S.kotakT); L.set(r, 2, "IDR", S.kotakR); L.set(r, 3, h.margin, S.intKotakT); r += 2;
  if ((p.unit || []).length) {
    L.set(r, 0, "UNIT", S.tebal); r++;
    ["Unit", "Keterangan", "Tagihan (Rp)", "HPP (Rp)"].forEach((t, i) => L.set(r, i, t, i >= 2 ? S.thR : S.th)); r++;
    p.unit.forEach((u, i) => { L.set(r, 0, u.nama || `Unit ${i + 1}`, S.wrap); L.set(r, 1, u.keterangan || "", S.wrap); L.set(r, 2, num(u.harga), S.intPutus); L.set(r, 3, (u.biaya || []).reduce((a, b) => a + num(b.amount), 0), S.intPutus); r++; });
    r++;
  }
  const rows = barisBiaya(p);
  L.set(r, 0, "RINCIAN BIAYA (HPP)", S.tebal); r++;
  ["Jenis biaya", "Supplier", "Keterangan", "Nominal (Rp)"].forEach((t, i) => L.set(r, i, t, i === 3 ? S.thR : S.th)); r++;
  rows.forEach((b) => { L.set(r, 0, b.unit ? `${b.nama} (${b.unit})` : b.nama, S.wrap); L.set(r, 1, b.supplier || "-", S.wrap); L.set(r, 2, b.ket, S.wrap); L.set(r, 3, b.amount, S.intPutus); r++; });
  r++;
  if (rows.length) {
    L.set(r, 0, "RINCIAN PEMBAYARAN PER SUPPLIER", S.tebal); r++;
    perSupplier(p).forEach(([nm, v]) => { L.set(r, 0, nm || "Belum diisi supplier", S.kotak); L.set(r, 1, "", S.kotak); L.set(r, 2, "IDR", S.kotakR); L.set(r, 3, v, S.intKotak); L.gabung(r, 0, r, 1); r++; });
  }
  if (p.catatan) { r++; L.set(r, 0, `Catatan: ${p.catatan}`, S.abu); }
  return L;
}

const namaSheet = (n, pakai) => { const b = String(n || "Project").replace(/[\\/?*[\]:]/g, " ").trim().slice(0, 28) || "Project"; let s = b, i = 2; while (pakai.has(s.toLowerCase())) s = `${b.slice(0, 26)} ${i++}`; pakai.add(s.toLowerCase()); return s; };

export async function buatXlsxProject(items, ctx) {
  const E = ent(items), pakai = new Set(), sheets = [];
  if (ctx.mode === "daftar") {
    const L = new Lembar(); L.lebar = [11, 36, 28, 28, 12, 18, 18, 18, 18, 10]; let r = 1;
    L.set(r, 0, "LAPORAN DAFTAR PROJECT", S.judul); L.set(r, 6, E.name, S.tebal); L.tinggi[r] = 22; r++;
    ctx.sub.forEach((t) => { L.set(r, 0, t, S.tebal); r++; }); r++;
    ["Tanggal", "Project", "Pelanggan", "Rute", "Status", "Tagihan", "DPP", "Total biaya", "Margin", "Margin %"].forEach((t, i) => L.set(r, i, t, i >= 5 ? S.thR : S.th)); r++;
    items.forEach(({ p, h }) => {
      L.set(r, 0, tgl(p.tanggal), S.tglPutus); L.set(r, 1, p.nama || "", S.wrap); L.set(r, 2, p.pelanggan || "", S.wrap); L.set(r, 3, rute(p), S.wrap); L.set(r, 4, STAT[p.status] || "", S.putus);
      L.set(r, 5, h.sub, S.intPutus); L.set(r, 6, h.dpp, S.intPutus); L.set(r, 7, biayaTot(h), S.intPutus); L.set(r, 8, h.margin, S.intPutusT); L.set(r, 9, h.pct == null ? "" : pctT(h.pct), S.putus); r++;
    });
    const t = totalDaftar(items); r++;
    [["TOTAL TAGIHAN", t.kontrak], ["TOTAL DPP", t.dpp], ["TOTAL BIAYA", t.biaya], [t.margin < 0 ? "TOTAL RUGI" : "TOTAL MARGIN", t.margin]].forEach(([l, v], i, a) => { L.set(r, 4, l, S.tebal); L.set(r, 8, v, i === a.length - 1 ? S.uangT : S.uang); r++; });
    sheets.push({ nama: namaSheet("Daftar Project", pakai), xml: L.xml() });
  }
  items.forEach((it) => sheets.push({ nama: namaSheet(it.p.nama, pakai), xml: lembarDetail(it, getEntity(it.p.entity_id)).xml() }));
  return tulisXlsx(sheets);
}
