/* Laporan Project: PDF (A4, teks vektor), Cetak, dan Excel (.xlsx). Murni baca data; tidak mengubah apa pun.
   Input: item = { p: project (angka boleh string), h: hasil hitung() dari ProjectPage }.
   mode "daftar"  : semua project pada filter aktif (internal)
   mode "detail"  : satu project; ctx.versi menentukan isinya:
     "internal" = perhitungan margin, biaya per supplier, unit, pajak, catatan
     "klien"    = HANYA lingkup dan tagihan. Biaya, supplier, margin, status, dan catatan tidak boleh ikut. */
import { jsPDF } from "jspdf";
import { Lembar, tulisXlsx, hex } from "./laporanPenjualan";
import { getEntity } from "./docTheme";

const num = (v) => { const s = String(v ?? "").replace(/[^\d]/g, ""); return s ? parseInt(s, 10) : 0; };
const fmt = (n) => { const v = Math.round(Number(n) || 0); return (v < 0 ? "-" : "") + Math.abs(v).toLocaleString("id-ID"); };
const pctT = (p) => (p == null ? "" : `${String(p).replace(".", ",")}%`);
const tgl = (iso) => { const q = String(iso || "").split("-"); return q.length === 3 ? `${q[2]}/${q[1]}/${q[0]}` : ""; };
const JENIS = { kapal: "Biaya Kapal", self_loader: "Self Loader", lowbed: "Lowbed", dolly: "Dolly", self_drive: "Self Drive", towing: "Towing Car", car_carrier: "Car Carrier", lain: "Lain-lain" };
const KAT = { alat_berat: "Alat Berat", kendaraan: "Pengiriman Kendaraan" };
const STAT = { berjalan: "Berjalan", selesai: "Selesai", batal: "Batal" };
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
/* biaya dikelompokkan per supplier (terbesar dulu): satu tabel untuk rincian biaya sekaligus rincian bayar */
export function perSupplier(p) {
  const m = new Map();
  barisBiaya(p).forEach((r) => { const g = m.get(r.supplier) || { nama: r.supplier || "Supplier belum diisi", total: 0, rows: [] }; g.total += r.amount; g.rows.push(r); m.set(r.supplier, g); });
  return [...m.values()].sort((a, b) => b.total - a.total);
}
export function totalDaftar(items) {
  return items.reduce((a, { h }) => ({ kontrak: a.kontrak + h.sub, dpp: a.dpp + h.dpp, ppn: a.ppn + h.ppn, pph23: a.pph23 + h.pph23, biaya: a.biaya + biayaTot(h), margin: a.margin + h.margin }),
    { kontrak: 0, dpp: 0, ppn: 0, pph23: 0, biaya: 0, margin: 0 });
}
/* tagihan dan pajak; tidak memuat biaya, jadi aman untuk versi klien */
export const barisTagihan = (h, p) => [
  ...(p.ppn ? [["Tagihan sebelum PPN (DPP)", h.dpp], ["PPN 1,1%", h.ppn]] : []),
  ["Total tagihan", h.total, true],
  ...(p.pph23 ? [["Potongan PPh 23 (2% dari DPP)", -h.pph23], ["Dibayarkan setelah PPh 23", h.diterima, true]] : []),
];
const klien = (ctx) => ctx.mode === "detail" && ctx.versi === "klien";
const judulDok = (ctx) => (ctx.mode === "daftar" ? "Daftar project" : klien(ctx) ? "Rincian tagihan project" : "Laporan project (internal)");
export const namaBerkasProject = (items, ctx, ext) => (ctx.mode === "daftar" ? `Daftar_Project.${ext}`
  : `${klien(ctx) ? "Rincian_Tagihan" : "Laporan_Internal"}_${bersih(items[0].p.nama)}.${ext}`);
const infoProject = (p, k) => [["Pelanggan", p.pelanggan], ["Rute", rute(p)], ["Tanggal", tgl(p.tanggal)], k ? ["Jenis", KAT[p.kategori]] : ["Status", STAT[p.status]]].map(([l, v]) => [l, v || "-"]);
const namaUnit = (u, i) => [u.nama || `Unit ${i + 1}`, u.keterangan].filter(Boolean).join(", ");
const dppUnit = (p, u) => (p.ppn && p.ppn_termasuk !== false ? Math.round(num(u.harga) / 1.011) : num(u.harga));
const hppUnit = (u) => (u.biaya || []).reduce((a, b) => a + num(b.amount), 0);
const labelHarga = (p) => (!p.ppn ? "Harga" : p.ppn_termasuk !== false ? "Harga termasuk PPN" : "Harga sebelum PPN");

/* font PDF: IBM Plex Sans (lisensi OFL, public/fonts). Gagal dimuat = Helvetica bawaan. */
export async function muatFontLaporan() {
  const ambil = async (n) => {
    const r = await fetch(`${process.env.PUBLIC_URL || ""}/fonts/IBMPlexSans-${n}.ttf`);
    const u = new Uint8Array(await r.arrayBuffer());
    if (!r.ok || u[0] !== 0 || u[1] !== 1) throw new Error("font");              // server SPA bisa membalas index.html
    let s = ""; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192));
    return btoa(s);
  };
  const [n, b] = await Promise.all([ambil("Regular"), ambil("SemiBold")]);
  return { n, b };
}

/* ═══════════════════════════ PDF ═══════════════════════════ */
const INK = "#14243a", MUTE = "#525d6b", LINE = "#c5ccd6", MERAH = "#b42318";
const amanPdf = (s) => String(s == null ? "" : s).replace(/[→⇒➔]/g, "-").replace(/[^\n\x20-\x7e\u00a0-\u00ff\u2013\u2014\u2018\u2019\u201c\u201d\u2022\u2026]/g, "");

export function buatPdfProject(items, ctx) {
  const K = klien(ctx), E = ent(items), doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4", compress: true });
  let fam = "helvetica";
  if (ctx.font) {
    try {
      doc.addFileToVFS("PlexR.ttf", ctx.font.n); doc.addFont("PlexR.ttf", "Plex", "normal");
      doc.addFileToVFS("PlexB.ttf", ctx.font.b); doc.addFont("PlexB.ttf", "Plex", "bold"); fam = "Plex";
    } catch (e) { fam = "helvetica"; }
  }
  const W = 210, H = 297, M = 18, R = W - M, CW = W - 2 * M, BAWAH = H - 20, LH = 4.3;
  let y;
  const font = (b, s, c = INK) => { doc.setFont(fam, b ? "bold" : "normal"); doc.setFontSize(s); doc.setTextColor(...hex(c)); };
  const put = (t, x, yy, kanan) => doc.text(amanPdf(t), x, yy, kanan ? { align: "right" } : undefined);
  const pecah = (t, w) => doc.splitTextToSize(amanPdf(t) || "-", w);
  const garis = (yy, tebal, x = M) => { doc.setDrawColor(...hex(tebal ? INK : LINE)); doc.setLineWidth(tebal ? 0.35 : 0.15); doc.line(x, yy, R, yy); };
  const halBaru = () => { doc.addPage(); font(false, 8.5, MUTE); put(ctx.mode === "daftar" ? judulDok(ctx) : `${judulDok(ctx)}: ${items[0].p.nama || ""}`, M, 16); garis(19); y = 26; };
  const butuh = (h) => { if (y + h > BAWAH) { halBaru(); return true; } return false; };
  const judul = (t, ruang = 24) => { y += 9; butuh(ruang); font(true, 11); put(t, M, y); y += 3; };

  /* tabel: kolom = [{ t, x, w, kanan }], baris = [{ sel: [teks], tebal, redup: [idx], warna: {idx: hex}, garis }] */
  const tabel = (kolom, rows) => {
    const px = (k) => (k.kanan ? k.x + k.w : k.x);
    const kepala = () => { font(false, 8, MUTE); kolom.forEach((k) => put(k.t, px(k), y + 4, k.kanan)); y += 6; garis(y, true); };
    kepala();
    rows.forEach((r, ri) => {
      font(r.tebal, 9); const isi = r.sel.map((s, i) => (s === "" || s == null ? [] : pecah(s, kolom[i].w)));
      const h = Math.max(1, ...isi.map((l) => l.length)) * LH + 2.6;
      if (y + h + (r.nempel ? LH + 2.6 : 0) + (ri === rows.length - 2 ? 7 : 0) > BAWAH) { halBaru(); kepala(); }
      isi.forEach((l, i) => { font(r.tebal, 9, (r.warna || {})[i] || ((r.redup || []).includes(i) ? MUTE : INK)); const nU = r.utama && r.utama[0] === i ? r.utama[1] : 0;
        l.forEach((t, k) => { if (nU) font(k < nU, 9, k < nU ? INK : MUTE); put(t, px(kolom[i]), y + 4.4 + k * LH, kolom[i].kanan); }); });
      y += h; if (r.garis !== false) garis(y, r.garis === "tebal");
    });
  };
  /* daftar label dan nominal, rata kanan seperti lembar perhitungan */
  const hitungan = (rows) => rows.forEach(([l, v, tebal], i) => {
    butuh(7); if (tebal && i) garis(y, true, M);
    font(tebal, 9.5); put(l, M, y + 4.8); font(tebal, 9.5, v < 0 && tebal ? MERAH : INK); put(fmt(v), R, y + 4.8, true); y += 6.6;
  });

  /* kop */
  let xk = M;
  if (ctx.logo) { try { doc.addImage(ctx.logo, "PNG", M, 13, 13, 13, "logo", "FAST"); xk = M + 17; } catch (e) { /* tanpa logo */ } }
  font(true, 10); put(E.name, xk, 17.5);
  font(false, 8, MUTE); put(E.address || E.tagline || "", xk, 21.6); if (E.phone) put(`Telp ${E.phone}`, xk, 25.2);
  put(judulDok(ctx), R, 17.5, true); put(`Dicetak ${tgl(ctx.hariIni)}`, R, 21.6, true);
  garis(31, true); y = 42;

  if (ctx.mode === "daftar") {
    const T = totalDaftar(items);
    font(true, 17); put("Daftar project", M, y); y += 6; font(false, 9, MUTE); put(ctx.sub.join(", "), M, y); y += 5;
    tabel([{ t: "Tanggal", x: M, w: 19 }, { t: "Project", x: M + 21, w: 54 }, { t: "Status", x: M + 77, w: 15 }, { t: "DPP (Rp)", x: M + 92, w: 25, kanan: true }, { t: "Biaya (Rp)", x: M + 118, w: 25, kanan: true }, { t: "Margin (Rp)", x: M + 144, w: 30, kanan: true }],
      [...items.map(({ p, h }) => ({
        sel: [tgl(p.tanggal), [...pecah(p.nama, 50), p.pelanggan, rute(p)].filter(Boolean).join("\n"), STAT[p.status], fmt(h.dpp), fmt(biayaTot(h)), fmt(h.margin) + (h.pct != null ? `\n${pctT(h.pct)}` : "")],
        utama: [1, pecah(p.nama, 50).length], redup: [0, 2], warna: h.margin < 0 ? { 5: MERAH } : {} })),
      { sel: ["Total", "", "", fmt(T.dpp), fmt(T.biaya), fmt(T.margin)], tebal: true, garis: "tebal", warna: T.margin < 0 ? { 5: MERAH } : {} }]);
  } else {
    const { p, h } = items[0];
    font(true, 19); pecah(p.nama || "Project", CW).slice(0, 3).forEach((t) => { put(t, M, y); y += 8; }); y += 1;
    const kx = [M, M + 72, M + 117, M + 146], kw = [68, 41, 26, 28]; let n = 1;
    infoProject(p, K).forEach(([l, v], i) => { font(false, 8, MUTE); put(l, kx[i], y); font(false, 9.5); const t = pecah(v, kw[i]); n = Math.max(n, t.length); t.forEach((s, k) => put(s, kx[i], y + 4.8 + k * LH)); });
    y += 4.8 + (n - 1) * LH + 2;

    if (!K) {
      const rugi = h.margin < 0;
      judul("Perhitungan margin (Rp)", 32);
      hitungan([[p.ppn ? "Tagihan sebelum PPN (DPP)" : "Tagihan", h.dpp], ["Dikurangi total biaya", -biayaTot(h)]]);
      garis(y, true); font(true, 14, rugi ? MERAH : INK); put(rugi ? "Rugi" : "Margin", M, y + 7.4); put(fmt(h.margin), R, y + 7.4, true);
      if (h.pct != null) { const w = doc.getTextWidth(rugi ? "Rugi" : "Margin"); font(false, 9.5, MUTE); put(`${pctT(h.pct)} dari ${p.ppn ? "DPP" : "tagihan"}`, M + w + 4, y + 7.4); }
      y += 11; garis(y, true);

      judul("Biaya per supplier");
      const g = perSupplier(p);
      if (!g.length) { font(false, 9.5, MUTE); put("Belum ada biaya yang diisi.", M, y + 5); y += 7; }
      else {
        const rows = [];
        g.forEach((s) => {
          rows.push({ sel: [s.nama, "", "", fmt(s.total)], tebal: true, garis: false, nempel: true });
          s.rows.forEach((r, i) => rows.push({ sel: [r.nama, r.unit, r.ket, fmt(r.amount)], redup: [0, 1, 2, 3], garis: i === s.rows.length - 1 }));
        });
        rows.push({ sel: ["Total biaya", "", "", fmt(biayaTot(h))], tebal: true, garis: "tebal" });
        const adaUnit = g.some((s) => s.rows.some((r) => r.unit));
        tabel([{ t: "Supplier dan jenis biaya", x: M, w: 52 }, { t: adaUnit ? "Unit" : "", x: M + 55, w: adaUnit ? 30 : 1 }, { t: "Keterangan", x: adaUnit ? M + 88 : M + 57, w: adaUnit ? 52 : 83 }, { t: "Nominal (Rp)", x: M + 143, w: 31, kanan: true }], rows);
      }
    }
    const U = p.unit || [];
    if (U.length) {
      judul(`${U.length} unit`);
      if (K) tabel([{ t: "No", x: M, w: 8 }, { t: "Unit", x: M + 10, w: 110 }, { t: `${labelHarga(p)} (Rp)`, x: M + 124, w: 50, kanan: true }], U.map((u, i) => ({ sel: [i + 1, namaUnit(u, i), fmt(num(u.harga))], redup: [0] })));
      else tabel([{ t: "No", x: M, w: 8 }, { t: "Unit", x: M + 10, w: 70 }, { t: p.ppn ? "DPP (Rp)" : "Tagihan (Rp)", x: M + 84, w: 29, kanan: true }, { t: "Biaya unit (Rp)", x: M + 114, w: 29, kanan: true }, { t: "Selisih (Rp)", x: M + 144, w: 30, kanan: true }],
        U.map((u, i) => { const d = dppUnit(p, u), b = hppUnit(u); return { sel: [i + 1, namaUnit(u, i), fmt(d), fmt(b), fmt(d - b)], redup: [0], warna: d < b ? { 4: MERAH } : {} }; }));
      if (!K && h.hppBersama) { font(false, 8, MUTE); butuh(6); put(`Selisih per unit belum dikurangi biaya bersama Rp ${fmt(h.hppBersama)}.`, M, y + 5); y += 6; }
    }
    judul("Tagihan dan pajak (Rp)", 40); garis(y, true); y += 1; hitungan(barisTagihan(h, p)); garis(y);
    if (!K && p.catatan) { judul("Catatan", 14); font(false, 9.5); pecah(p.catatan, CW).forEach((t) => { if (butuh(LH + 1)) font(false, 9.5); put(t, M, y + 4); y += LH; }); }
    y += 8; butuh(8); font(false, 8, MUTE);
    pecah(K ? "Rincian ini bukan invoice atau faktur pajak. Pembayaran mengacu pada invoice resmi." : "Margin dihitung sebelum pajak penghasilan. Angka pajak adalah estimasi; faktur pajak diterbitkan tim pajak.", CW).forEach((t) => { put(t, M, y); y += 3.6; });
  }
  const n = doc.getNumberOfPages();
  for (let q = 1; q <= n; q++) { doc.setPage(q); garis(H - 14); font(false, 8, MUTE); put(E.footerName || E.name, M, H - 9.5); put(`Halaman ${q} dari ${n}`, R, H - 9.5, true); }
  return doc;
}

/* ═══════════════════════════ Excel ═══════════════════════════
   Gaya sendiri (Calibri, garis tipis), nominal tetap angka supaya bisa dijumlah. */
const G = { def: 0, judul: 1, mute: 2, bagian: 3, th: 4, thR: 5, teks: 6, uang: 7, teksT: 8, uangT: 9, pct: 10, pctT: 11, rugi: 12 };
const _f = (sz, c, b) => `<font>${b ? "<b/>" : ""}<sz val="${sz}"/><color rgb="FF${c}"/><name val="Calibri"/><family val="2"/></font>`;
const _b = (top, bot) => `<border><left/><right/>${top ? `<top style="${top}"><color rgb="FF14243A"/></top>` : "<top/>"}${bot ? `<bottom style="${bot}"><color rgb="FF${bot === "hair" ? "8A94A3" : "14243A"}"/></bottom>` : "<bottom/>"}<diagonal/></border>`;
const _x = (num_, f, b, al) => `<xf numFmtId="${num_}" fontId="${f}" fillId="0" borderId="${b}" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment vertical="top"${al}/></xf>`;
const KIRI = ' horizontal="left" wrapText="1"', KANAN = ' horizontal="right"';
const GAYA = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="2"><numFmt numFmtId="164" formatCode="#,##0"/><numFmt numFmtId="165" formatCode="0.0%"/></numFmts><fonts count="6">${_f(11, "14243A")}${_f(18, "14243A", 1)}${_f(10, "525D6B")}${_f(12, "14243A", 1)}${_f(11, "14243A", 1)}${_f(11, "B42318", 1)}</fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="4">${_b()}${_b("", "thin")}${_b("", "hair")}${_b("thin", "thin")}</borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="13">${[
  _x(0, 0, 0, ""), _x(0, 1, 0, ""), _x(0, 2, 0, ""), _x(0, 3, 0, ""), _x(0, 2, 1, KIRI), _x(0, 2, 1, KANAN), _x(0, 0, 2, KIRI), _x(164, 0, 2, KANAN), _x(0, 4, 3, KIRI), _x(164, 4, 3, KANAN), _x(165, 0, 2, KANAN), _x(165, 4, 3, KANAN), _x(164, 5, 3, KANAN)].join("")}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

function lembarDetail({ p, h }, E, ctx) {
  const K = ctx.versi === "klien" && ctx.mode === "detail", L = new Lembar(); L.lebar = [34, 26, 40, 20]; let r = 1;
  const isi = (sel, t, u) => { sel.forEach((v, i) => L.set(r, i, v, i === 3 ? u : t)); r++; };
  const kepala = (a) => { a.forEach((t, i) => L.set(r, i, t, i === 3 ? G.thR : G.th)); r++; };
  const bagian = (t) => { r++; L.set(r, 0, t, G.bagian); L.tinggi[r] = 20; r++; };
  L.set(r, 0, E.name, G.mute); r++;
  L.set(r, 0, p.nama || "Project", G.judul); L.tinggi[r] = 28; r++;
  L.set(r, 0, K ? "Rincian tagihan project" : "Laporan project (internal)", G.mute); r += 2;
  infoProject(p, K).forEach(([l, v]) => { L.set(r, 0, l, G.mute); L.set(r, 1, v, G.def); r++; });
  if (!K) {
    bagian("Perhitungan margin (Rp)");
    isi([p.ppn ? "Tagihan sebelum PPN (DPP)" : "Tagihan", "", "", h.dpp], G.teks, G.uang); isi(["Dikurangi total biaya", "", "", -biayaTot(h)], G.teks, G.uang);
    isi([h.margin < 0 ? "Rugi" : "Margin", "", "", h.margin], G.teksT, h.margin < 0 ? G.rugi : G.uangT);
    if (h.dpp > 0) isi([`Persen dari ${p.ppn ? "DPP" : "tagihan"}`, "", "", h.margin / h.dpp], G.teks, G.pct);
    bagian("Biaya per supplier"); kepala(["Supplier", "Jenis biaya", "Unit dan keterangan", "Nominal (Rp)"]);
    perSupplier(p).forEach((s) => { s.rows.forEach((b) => isi([s.nama, b.nama, [b.unit, b.ket].filter(Boolean).join(", "), b.amount], G.teks, G.uang)); isi([`Jumlah ${s.nama}`, "", "", s.total], G.teksT, G.uangT); });
    isi(["Total biaya", "", "", biayaTot(h)], G.teksT, G.uangT);
  }
  if ((p.unit || []).length) {
    bagian(`${p.unit.length} unit`); kepala(["Unit", "Keterangan", K ? "" : "Biaya unit (Rp)", `${labelHarga(p)} (Rp)`]); if (!K) L.set(r - 1, 2, "Biaya unit (Rp)", G.thR);
    p.unit.forEach((u, i) => { isi([u.nama || `Unit ${i + 1}`, u.keterangan || "", K ? "" : hppUnit(u), num(u.harga)], G.teks, G.uang); if (!K) L.set(r - 1, 2, hppUnit(u), G.uang); });
  }
  bagian("Tagihan dan pajak (Rp)"); barisTagihan(h, p).forEach(([l, v, t]) => isi([l, "", "", v], t ? G.teksT : G.teks, t ? G.uangT : G.uang));
  r++; if (!K && p.catatan) { L.set(r, 0, `Catatan: ${p.catatan}`, G.def); r += 2; }
  L.set(r, 0, K ? "Rincian ini bukan invoice atau faktur pajak. Pembayaran mengacu pada invoice resmi." : "Margin sebelum pajak penghasilan. Angka pajak adalah estimasi.", G.mute);
  return L;
}

const namaSheet = (n, pakai) => { const b = String(n || "Project").replace(/[\\/?*[\]:]/g, " ").trim().slice(0, 28) || "Project"; let s = b, i = 2; while (pakai.has(s.toLowerCase())) s = `${b.slice(0, 26)} ${i++}`; pakai.add(s.toLowerCase()); return s; };

export async function buatXlsxProject(items, ctx) {
  const E = ent(items), pakai = new Set(), sheets = [];
  if (ctx.mode === "daftar") {
    const L = new Lembar(); L.lebar = [12, 34, 32, 26, 11, 18, 18, 18, 11]; let r = 1;
    L.set(r, 0, E.name, G.mute); r++; L.set(r, 0, "Daftar project", G.judul); L.tinggi[r] = 28; r++; L.set(r, 0, ctx.sub.join(", "), G.mute); r += 2;
    ["Tanggal", "Project", "Pelanggan", "Rute", "Status", "DPP (Rp)", "Biaya (Rp)", "Margin (Rp)", "Margin"].forEach((t, i) => L.set(r, i, t, i >= 5 ? G.thR : G.th)); r++;
    items.forEach(({ p, h }) => { [tgl(p.tanggal), p.nama, p.pelanggan, rute(p), STAT[p.status], h.dpp, biayaTot(h), h.margin, h.dpp > 0 ? h.margin / h.dpp : ""].forEach((v, i) => L.set(r, i, v || (i >= 5 && i < 8 ? 0 : v), i === 8 ? G.pct : i === 7 && h.margin < 0 ? G.rugi : i >= 5 ? G.uang : G.teks)); r++; });
    const T = totalDaftar(items); ["Total", "", "", "", "", T.dpp, T.biaya, T.margin, T.dpp > 0 ? T.margin / T.dpp : ""].forEach((v, i) => L.set(r, i, v, i === 8 ? G.pctT : i >= 5 ? G.uangT : G.teksT));
    sheets.push({ nama: namaSheet("Daftar project", pakai), xml: L.xml() });
  }
  items.forEach((it) => sheets.push({ nama: namaSheet(it.p.nama, pakai), xml: lembarDetail(it, getEntity(it.p.entity_id), ctx).xml() }));
  return tulisXlsx(sheets, GAYA);
}
