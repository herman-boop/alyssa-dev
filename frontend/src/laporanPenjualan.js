/* Laporan Penjualan per Pelanggan: "Kartu Laporan" (statement putih) + ekspor PDF dan Excel (.xlsx).
   Murni baca data faktur di Histori Dokumen; tidak mengubah data apa pun.
   Satu sumber data (`susunKartu` -> `ringkas`) dipakai tampilan kartu, PDF, cetak, dan Excel, jadi semuanya selalu sama
   dan selalu mengikuti filter status yang aktif (Semua / Belum Lunas / Lunas). Status dihitung dari sisa tagihan nyata
   (total faktur - pembayaran tercatat), bukan ditulis tangan. */
import { jsPDF } from "jspdf";
import { buatZip } from "./zipSimple";

export const TOL = 0.5;                                   // sisa <= Rp 0,50 dianggap lunas (pembulatan)
export const STATUS_LABEL = { semua: "SEMUA STATUS", belum: "BELUM LUNAS", lunas: "LUNAS" };
export const STATUS_URUT = ["semua", "belum", "lunas"];
const WARNA = {
  semua: { fill: "#0b6fb3", teks: "#ffffff" },
  belum: { fill: "#f5c518", teks: "#1a1a1a" },
  lunas: { fill: "#1f9d55", teks: "#ffffff" },
};
export const warnaStatus = (s) => WARNA[s] || WARNA.semua;

export const nkey = (v) => String(v || "").toLowerCase().replace(/[^a-z0-9]/g, "");
export const rp = (n) => (Number(n) || 0).toLocaleString("id-ID", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const isoTgl = (rec) => { const t = rec.meta && rec.meta.tanggalInvoice; return t && /^\d{4}-\d{2}-\d{2}/.test(t) ? t.slice(0, 10) : String(rec.created_at || "").slice(0, 10); };
const tglPendek = (iso) => { const p = String(iso || "").split("-"); return p.length === 3 ? `${p[2]}/${p[1]}/${p[0].slice(2)}` : ""; };
export const tglPanjang = (iso) => { const p = String(iso || "").split("-"); return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : ""; };
const poOf = (rec) => {
  const dari = [rec.meta && rec.meta.no_po_pelanggan, ...(rec.lines || []).map((l) => (l.customer_po_number != null ? l.customer_po_number : l.po))];
  return [...new Set(dari.map((x) => String(x == null ? "" : x).trim()).filter(Boolean))].join(", ");
};

/* Kelompokkan faktur per pelanggan. h = { tot(rec), pay(rec), ket(ket), entityOf(rec) } */
export function susunKartu(docs, h) {
  const grup = {};
  (docs || []).filter((r) => r.jenis === "invoice").forEach((rec) => {
    const k = nkey(rec.customer) || "-";
    const g = grup[k] || (grup[k] = { key: k, names: {}, docs: [] });
    const nm = rec.customer || "(tanpa nama)";
    g.names[nm] = (g.names[nm] || 0) + 1;
    const t = h.tot(rec), p = h.pay(rec);
    const units = (rec.lines || []).filter((l) => (Number(l.harga) || 0) > 0).map((l) => {
      const q = Number(l.qty) || 1, harga = Number(l.harga) || 0;
      return { tambahan: !!l.tambahan, ket: h.ket(l.ket) || l.nama || "", qty: q, harga, jumlah: harga * q };
    });
    const sisa = p.sisa;
    g.docs.push({
      id: rec.id, iso: isoTgl(rec), tgl: tglPendek(isoTgl(rec)), no: rec.no_dokumen || (rec.meta && rec.meta.no_invoice) || "", po: poOf(rec),
      entityId: h.entityOf ? h.entityOf(rec) : "", units, nUnit: units.filter((u) => !u.tambahan).reduce((s, u) => s + u.qty, 0),
      penjualan: t.total + t.pph - t.premi, pph: t.pph, premi: t.premi, total: t.total, diterima: p.diterima, sisa,
      status: sisa <= TOL ? "lunas" : "belum",
      bayar: (Array.isArray(rec.payments) ? rec.payments : []).map((q) => ({ amount: Number(q.amount) || 0, iso: String(q.tanggal || "").slice(0, 10), tgl: tglPendek(String(q.tanggal || "").slice(0, 10)), metode: String(q.metode || "").trim(), catatan: String(q.catatan || "").trim() })).sort((a, b) => a.iso.localeCompare(b.iso)),
    });
  });
  return Object.values(grup).map((g) => {
    g.nama = Object.entries(g.names).sort((a, b) => b[1] - a[1])[0][0];
    g.docs.sort((a, b) => (a.iso + a.no).localeCompare(b.iso + b.no));
    g.entityId = (g.docs[0] && g.docs[0].entityId) || "";
    return g;
  }).sort((a, b) => a.nama.localeCompare(b.nama));
}

/* Hitung ulang SEMUA angka untuk filter status yang dipilih (judul, ringkasan, baris, subtotal, grand total). */
export function ringkas(kartu, status) {
  const st = STATUS_URUT.includes(status) ? status : "semua";
  const semuaDoc = kartu.docs;
  const hit = { semua: semuaDoc.length, belum: semuaDoc.filter((d) => d.status === "belum").length, lunas: semuaDoc.filter((d) => d.status === "lunas").length };
  const tampil = st === "semua" ? semuaDoc : semuaDoc.filter((d) => d.status === st);
  const sembunyi = semuaDoc.filter((d) => !tampil.includes(d));
  const jml = (arr, f) => arr.reduce((s, d) => s + f(d), 0);
  return {
    status: st, hit, tampil, sembunyi,
    nDok: tampil.length, nUnit: jml(tampil, (d) => d.nUnit),
    penjualan: jml(tampil, (d) => d.penjualan), premi: jml(tampil, (d) => d.premi), pph: jml(tampil, (d) => d.pph),
    tagihan: jml(tampil, (d) => d.total), dibayar: jml(tampil, (d) => d.diterima), sisa: jml(tampil, (d) => Math.max(0, d.sisa)),
    sembunyiN: sembunyi.length, sembunyiTotal: jml(sembunyi, (d) => d.total),
  };
}

/* Baris-baris tabel ringkasan, dipakai bersama oleh kartu, PDF, dan Excel. */
export function barisRingkasan(r) {
  const label = STATUS_LABEL[r.status];
  const kat = [[`Pengiriman Kendaraan (${r.nDok} Dokumen / ${r.nUnit} Unit - ${label})`, r.penjualan]];
  if (r.premi > 0) kat.push(["Premi asuransi pengiriman (di luar PPN/PPh)", r.premi]);
  if (r.pph > 0) kat.push(["Potongan PPh 23 (dipotong pelanggan)", -r.pph]);
  kat.push(["Total Tagihan", r.tagihan, true]);
  const byr = r.status === "lunas"
    ? [["Sudah Dibayar (Lunas)", r.dibayar], ["Belum Dibayar", r.sisa]]
    : r.status === "belum"
      ? [["Belum Dibayar (Belum Lunas)", r.sisa], ["Sudah Dibayar (cicilan/DP dokumen ini)", r.dibayar]]
      : [["Sudah Dibayar (Lunas + cicilan)", r.dibayar], ["Belum Dibayar (Sisa Tagihan)", r.sisa]];
  if (r.status !== "semua") byr.push([`${r.sembunyiN} dokumen status lain (disembunyikan filter)`, r.sembunyiTotal, false, true]);
  return { kat, byr };
}
export const barisTotal = (r) => [
  [`TOTAL TAGIHAN (${r.nDok} Dokumen)`, r.tagihan],
  ["SUDAH DIBAYAR", r.dibayar],
  ["SISA TAGIHAN", r.sisa, true],
  [`GRAND TOTAL TERFILTER (${STATUS_LABEL[r.status]})`, r.tagihan, true],
];
export const judulRingkasan = (st) => `RINGKASAN LAPORAN PENJUALAN & STATUS PEMBAYARAN - ${STATUS_LABEL[st]}`;
export const namaBerkas = (kartu, st, ext) => `Laporan_Penjualan_${String(kartu.nama).replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "")}_${st === "semua" ? "Semua" : st === "belum" ? "BelumLunas" : "Lunas"}.${ext}`;

/* ───────────────────────── PDF (A4 lanskap, teks vektor, halaman otomatis) ───────────────────────── */
export const hex = (c) => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
export const AKSEN = ["#0cb4e4", "#3c6ccc", "#6c3cb4"];            // warna logo: cyan, biru, ungu
export const NAVY = "#0f2a4a", ABU = "#5b6573", GARIS = "#cfd6df";

/* kartuList: [{kartu, meta:{alamat, cif, rm, entitas:{name, tagline, address}}}] ; ctx: {periode, status, logo(dataURL|null)}
   A4 PORTRAIT, margin 10 mm. Pil filter interaktif tidak dicetak (diganti teks status). Baris terakhir selalu ikut pindah halaman
   bersama blok total, jadi halaman terakhir tidak pernah hanya berisi total. */
export function buatPdf(kartuList, ctx) {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const W = 210, H = 297, M = 10, CW = W - 2 * M;
  const fill = (c) => doc.setFillColor(...hex(c)), draw = (c) => doc.setDrawColor(...hex(c)), txt = (c) => doc.setTextColor(...hex(c));
  const font = (b, s) => { doc.setFont("helvetica", b ? "bold" : "normal"); doc.setFontSize(s); };
  const put = (t, x, y, o) => doc.text(String(t), x, y, o);
  const solid = () => doc.setLineDashPattern([], 0), dashed = () => doc.setLineDashPattern([0.9, 0.9], 0);
  const strip = () => { const w = W / 3; AKSEN.forEach((c, i) => { fill(c); doc.rect(i * w, 0, w + 0.3, 2.2, "F"); }); };
  const LH = 3.6, BAWAH = H - 12, BARIS_TOTAL = 5.8, TINGGI_TOTAL = 4 * BARIS_TOTAL + 3;
  const X = { no: M + 1.5, ds: M + 44, total: M + 120, dibayar: M + 142, sisa: M + 165, status: W - M - 1.5 };

  kartuList.forEach(({ kartu, meta }, ki) => {
    if (ki > 0) doc.addPage();
    const r = ringkas(kartu, ctx.status), ent = meta.entitas || {};
    let y;
    const statusTeks = (yy) => {                              // teks status bersih (bukan pil)
      font(false, 8.5); txt(ABU);
      const t = `Filter status: Semua (${r.hit.semua})  |  Belum Lunas (${r.hit.belum})  |  Lunas (${r.hit.lunas})   -   Ditampilkan: `;
      put(t, M, yy); const w = doc.getTextWidth(t); font(true, 8.5); txt(NAVY); put(STATUS_LABEL[r.status], M + w + 1.2, yy);
    };
    const kepala = (penuh) => {
      strip();
      if (penuh) {
        font(true, 15); txt(NAVY);
        const nm = doc.splitTextToSize(kartu.nama, 112).slice(0, 2); nm.forEach((t, i) => put(t, M, 13 + i * 6));
        let yy = 13 + (nm.length - 1) * 6 + 5.5;
        font(false, 8.5); txt(ABU);
        if (meta.alamat) doc.splitTextToSize(meta.alamat, 112).slice(0, 2).forEach((t) => { put(t, M, yy); yy += 4; });
        txt(NAVY); doc.splitTextToSize([`Periode: ${ctx.periode}`, meta.cif ? `No. CIF: ${meta.cif}` : "", meta.rm ? `RM: ${meta.rm}` : ""].filter(Boolean).join("  |  "), 112).forEach((t) => { put(t, M, yy); yy += 4; });
        if (ctx.logo) { try { doc.addImage(ctx.logo, "PNG", W - M - 15, 6, 15, 15); } catch (e) { /* tanpa logo */ } }
        font(true, 11); txt(NAVY); put(ent.name || "PT. ALYSSA AUTO LOGISTIK", W - M - 17, 11.5, { align: "right" });
        font(false, 8); txt(ABU); put(ent.tagline || "Spesialis Pengiriman Kendaraan", W - M - 17, 16, { align: "right" });
        if (ent.address) { font(false, 6.8); doc.splitTextToSize(String(ent.address), 62).slice(0, 2).forEach((t, i) => put(t, W - M - 17, 20 + i * 3.1, { align: "right" })); }
        y = Math.max(yy, 27) + 1; statusTeks(y); y += 4;
        const c = warnaStatus(r.status); fill(c.fill); doc.roundedRect(M, y, CW, 8, 2, 2, "F");
        font(true, 9.5); txt(c.teks); put(judulRingkasan(r.status), W / 2, y + 5.4, { align: "center" }); y += 11;
      } else { font(true, 9); txt(NAVY); put(`${kartu.nama}  -  lanjutan (${STATUS_LABEL[r.status]})`, M, 11); y = 15; }
    };
    const tabelKecil = (judul, kolom3, baris) => {            // tabel ringkasan: header hitam + 2 kolom angka
      fill("#000000"); doc.rect(M, y, CW, 6.4, "F");
      font(true, 8.5); txt("#ffffff"); put(judul, M + 2.5, y + 4.4); put("Mata Uang", M + 122, y + 4.4, { align: "center" }); put(kolom3, W - M - 2.5, y + 4.4, { align: "right" }); y += 6.4;
      baris.forEach(([lbl, v, tebal, redup]) => {
        font(!!tebal, 8.5); txt(redup ? ABU : NAVY); put(lbl, M + 2.5, y + 4.3); put("IDR", M + 122, y + 4.3, { align: "center" }); put(rp(v), W - M - 2.5, y + 4.3, { align: "right" });
        solid(); draw(GARIS); doc.setLineWidth(0.25); doc.rect(M, y, CW, 6.2); y += 6.2;
      });
      y += 3;
    };
    kepala(true);
    const br = barisRingkasan(r);
    tabelKecil("Kategori Pelayanan", "Total Penjualan (DPP + PPN)", br.kat);
    tabelKecil("Status Pembayaran", "Total Nominal", br.byr);

    const headTabel = () => {
      font(true, 8); txt(NAVY); dashed(); draw("#8a94a3"); doc.setLineWidth(0.3); doc.rect(M, y, CW, 6.6);
      put("No. Invoice / Tanggal / PO", X.no, y + 4.5); put("Deskripsi / Unit", X.ds, y + 4.5);
      put("Total (IDR)", X.total, y + 4.5, { align: "right" }); put("Dibayar", X.dibayar, y + 4.5, { align: "right" }); put("Sisa", X.sisa, y + 4.5, { align: "right" }); put("Status", X.status, y + 4.5, { align: "right" }); y += 6.6;
    };
    y += 1; font(true, 9.5); txt(NAVY); put("RINCIAN TRANSAKSI PENJUALAN (GARIS PUTUS-PUTUS)", M, y); y += 3; headTabel();
    if (!r.tampil.length) { font(false, 9); txt(ABU); dashed(); doc.rect(M, y, CW, 9); put("Tidak ada faktur dengan status ini.", W / 2, y + 5.8, { align: "center" }); y += 9; }
    r.tampil.forEach((d, idx) => {
      font(true, 8); const noL = doc.splitTextToSize(d.no, 40);
      font(false, 7.6); const subL = doc.splitTextToSize([d.tgl, d.po ? `PO: ${d.po}` : ""].filter(Boolean).join(" - "), 40);
      font(false, 8); const dsL = []; d.units.forEach((u) => doc.splitTextToSize(u.ket + (u.qty > 1 ? ` (x${u.qty})` : ""), 54).forEach((t) => dsL.push(t)));
      const n = Math.max(noL.length + subL.length, dsL.length, 1), h = n * LH + 2;
      const terakhir = idx === r.tampil.length - 1;
      if (y + h + (terakhir ? TINGGI_TOTAL : 0) > BAWAH) { doc.addPage(); kepala(false); headTabel(); }   // baris terakhir selalu menempel dengan total
      const tY = y + 3.6;
      font(true, 8); txt(NAVY); noL.forEach((t, i) => put(t, X.no, tY + i * LH));
      font(false, 7.6); txt(ABU); subL.forEach((t, i) => put(t, X.no, tY + (noL.length + i) * LH));
      font(false, 8); txt(NAVY); dsL.forEach((t, i) => put(t, X.ds, tY + i * LH));
      put(rp(d.total), X.total, tY, { align: "right" }); put(rp(d.diterima), X.dibayar, tY, { align: "right" });
      font(true, 8); txt(d.sisa > TOL ? "#b45309" : NAVY); put(rp(Math.max(0, d.sisa)), X.sisa, tY, { align: "right" });
      txt(d.status === "lunas" ? "#15803d" : "#b7791f"); put(d.status === "lunas" ? "LUNAS" : "BELUM LUNAS", X.status, tY, { align: "right" });
      dashed(); draw("#9aa5b4"); doc.setLineWidth(0.25); doc.line(M, y + h, W - M, y + h); doc.line(M, y, M, y + h); doc.line(W - M, y, W - M, y + h); y += h;
    });
    if (y + TINGGI_TOTAL > BAWAH) { doc.addPage(); kepala(false); }                 // pengaman (mis. tidak ada baris)
    y += 3; solid();
    barisTotal(r).forEach(([lbl, v, tebal], i) => {
      const last = i === 3; if (last) { const c = warnaStatus(r.status); fill(c.fill); doc.rect(M + 58, y - 0.2, CW - 58, 6, "F"); txt(c.teks); } else txt(NAVY);
      font(!!tebal || last, last ? 9 : 8.5); put(lbl, W - M - 52, y + 4.2, { align: "right" }); put(`IDR ${rp(v)}`, W - M - 2.5, y + 4.2, { align: "right" });
      if (!last) { dashed(); draw("#9aa5b4"); doc.setLineWidth(0.25); doc.line(M + 58, y + 5.6, W - M, y + 5.6); }
      y += BARIS_TOTAL;
    });
  });
  const total = doc.getNumberOfPages(), nm = (kartuList[0] && kartuList[0].meta.entitas && kartuList[0].meta.entitas.name) || "PT. Alyssa Auto Logistik";
  for (let p = 1; p <= total; p++) {                          // footer: nomor halaman di TENGAH (kanan bawah sering tertutup penanda halaman viewer HP)
    doc.setPage(p); font(false, 7.2); txt(ABU); solid(); draw(GARIS); doc.setLineWidth(0.2); doc.line(M, H - 9.5, W - M, H - 9.5);
    put(`${nm}  -  Laporan Penjualan`, M, H - 5.5);
    font(true, 7.6); put(`Halaman ${p} / ${total}`, W / 2, H - 5.5, { align: "center" });
  }
  return doc;
}

/* ───────────────────────── Excel (.xlsx sungguhan, tanpa pustaka tambahan) ───────────────────────── */
const bersihKtrl = (s) => { let o = ""; for (const ch of String(s == null ? "" : s)) { const c = ch.charCodeAt(0); if (c >= 32 || c === 9 || c === 10 || c === 13) o += ch; } return o; };
const x = (s) => bersihKtrl(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const kolHuruf = (i) => { let s = ""; for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };
// indeks gaya (cellXfs) di styles.xml di bawah
export const S = { def: 0, judul: 1, tebal: 2, th: 3, thR: 4, banner: 5, uang: 6, uangT: 7, wrap: 8, uangPutus: 9, tglPutus: 10, belum: 11, lunas: 12, putus: 13, uangSisa: 14, abu: 15, bannerBelum: 16, bannerLunas: 17, kotak: 18, kotakR: 19, kotakUang: 20, kotakT: 21, kotakUangT: 22, intPutus: 23, intPutusT: 24, intKotak: 25, intKotakT: 26 };
const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<fonts count="8"><font><sz val="10"/><name val="Arial"/></font><font><b/><sz val="14"/><color rgb="FF0F2A4A"/><name val="Arial"/></font><font><b/><sz val="10"/><name val="Arial"/></font><font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Arial"/></font><font><b/><sz val="10"/><color rgb="FFB7791F"/><name val="Arial"/></font><font><b/><sz val="10"/><color rgb="FF15803D"/><name val="Arial"/></font><font><sz val="9"/><color rgb="FF5B6573"/><name val="Arial"/></font><font><b/><sz val="11"/><name val="Arial"/></font></fonts>
<fills count="7"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF000000"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FF0B6FB3"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF5C518"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FF1F9D55"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF3F5F8"/></patternFill></fill></fills>
<borders count="3"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="hair"><color rgb="FF8A94A3"/></left><right style="hair"><color rgb="FF8A94A3"/></right><top style="hair"><color rgb="FF8A94A3"/></top><bottom style="hair"><color rgb="FF8A94A3"/></bottom><diagonal/></border><border><left style="thin"><color rgb="FFCFD6DF"/></left><right style="thin"><color rgb="FFCFD6DF"/></right><top style="thin"><color rgb="FFCFD6DF"/></top><bottom style="thin"><color rgb="FFCFD6DF"/></bottom><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="27">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="3" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"><alignment vertical="center"/></xf>
<xf numFmtId="0" fontId="3" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"><alignment horizontal="right" vertical="center"/></xf>
<xf numFmtId="0" fontId="7" fillId="3" borderId="0" xfId="0" applyFont="1" applyFill="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="4" fontId="2" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1"><alignment vertical="top" wrapText="1"/></xf>
<xf numFmtId="4" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"><alignment vertical="top"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1"><alignment horizontal="left" vertical="top"/></xf>
<xf numFmtId="0" fontId="4" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1"><alignment horizontal="right" vertical="top"/></xf>
<xf numFmtId="0" fontId="5" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1"><alignment horizontal="right" vertical="top"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1"/>
<xf numFmtId="4" fontId="2" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1"><alignment vertical="top"/></xf>
<xf numFmtId="0" fontId="6" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="7" fillId="4" borderId="0" xfId="0" applyFont="1" applyFill="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="0" fontId="7" fillId="5" borderId="0" xfId="0" applyFont="1" applyFill="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="2" xfId="0" applyBorder="1"/>
<xf numFmtId="0" fontId="0" fillId="0" borderId="2" xfId="0" applyBorder="1"><alignment horizontal="center"/></xf>
<xf numFmtId="4" fontId="0" fillId="0" borderId="2" xfId="0" applyNumberFormat="1" applyBorder="1"/>
<xf numFmtId="0" fontId="2" fillId="6" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>
<xf numFmtId="4" fontId="2" fillId="6" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"/>
<xf numFmtId="3" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"><alignment vertical="top"/></xf>
<xf numFmtId="3" fontId="2" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1"><alignment vertical="top"/></xf>
<xf numFmtId="3" fontId="0" fillId="0" borderId="2" xfId="0" applyNumberFormat="1" applyBorder="1"/>
<xf numFmtId="3" fontId="2" fillId="6" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"/>
</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

export class Lembar {
  constructor() { this.baris = {}; this.merge = []; this.lebar = []; this.tinggi = {}; }
  set(r, c, v, s) { (this.baris[r] = this.baris[r] || {})[c] = { v, s: s == null ? S.def : s }; }
  gabung(r1, c1, r2, c2) { this.merge.push(`${kolHuruf(c1)}${r1}:${kolHuruf(c2)}${r2}`); }
  xml() {
    const rs = Object.keys(this.baris).map(Number).sort((a, b) => a - b).map((r) => {
      const cs = Object.keys(this.baris[r]).map(Number).sort((a, b) => a - b).map((c) => {
        const { v, s } = this.baris[r][c], ref = `${kolHuruf(c)}${r}`;
        if (typeof v === "number" && isFinite(v)) return `<c r="${ref}" s="${s}"><v>${v}</v></c>`;
        if (v === "" || v == null) return `<c r="${ref}" s="${s}"/>`;
        return `<c r="${ref}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${x(v)}</t></is></c>`;
      }).join("");
      return `<row r="${r}"${this.tinggi[r] ? ` ht="${this.tinggi[r]}" customHeight="1"` : ""}>${cs}</row>`;
    }).join("");
    const cols = this.lebar.length ? `<cols>${this.lebar.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols>` : "";
    const mg = this.merge.length ? `<mergeCells count="${this.merge.length}">${this.merge.map((m) => `<mergeCell ref="${m}"/>`).join("")}</mergeCells>` : "";
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView showGridLines="0" workbookViewId="0"/></sheetViews><sheetFormatPr defaultRowHeight="14"/>${cols}<sheetData>${rs}</sheetData>${mg}<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/></worksheet>`;
  }
}

function lembarKartu(kartu, meta, ctx) {
  const r = ringkas(kartu, ctx.status), L = new Lembar(); L.lebar = [11, 30, 58, 18, 18, 18, 16];
  const ent = meta.entitas || {}; let row = 1;
  L.set(row, 0, kartu.nama, S.judul); L.set(row, 4, ent.name || "PT. ALYSSA AUTO LOGISTIK", S.tebal); L.tinggi[row] = 22; row++;
  if (meta.alamat) { L.set(row, 0, meta.alamat, S.abu); L.set(row, 4, ent.tagline || "Spesialis Pengiriman Kendaraan", S.abu); row++; } else { L.set(row, 4, ent.tagline || "Spesialis Pengiriman Kendaraan", S.abu); row++; }
  L.set(row, 0, [`Periode: ${ctx.periode}`, meta.cif ? `No. CIF: ${meta.cif}` : "", meta.rm ? `RM: ${meta.rm}` : ""].filter(Boolean).join("   |   "), S.tebal); row += 2;
  L.set(row, 0, `Filter Status Pembayaran:  Semua Status (${r.hit.semua})  |  Belum Lunas (${r.hit.belum})  |  Lunas (${r.hit.lunas})   >>  Status terpilih: ${STATUS_LABEL[r.status]}`, S.abu); row += 2;
  L.set(row, 0, judulRingkasan(r.status), r.status === "belum" ? S.bannerBelum : r.status === "lunas" ? S.bannerLunas : S.banner);
  for (let c = 1; c < 7; c++) L.set(row, c, "", r.status === "belum" ? S.bannerBelum : r.status === "lunas" ? S.bannerLunas : S.banner);
  L.gabung(row, 0, row, 6); L.tinggi[row] = 22; row += 2;
  const br = barisRingkasan(r);
  const kecil = (judul, kol3, baris) => {
    L.set(row, 0, judul, S.th); L.set(row, 1, "", S.th); L.set(row, 2, "", S.th); L.set(row, 3, "Mata Uang", S.th); L.set(row, 4, "", S.th); L.set(row, 5, kol3, S.thR); L.set(row, 6, "", S.thR); L.gabung(row, 0, row, 2); L.gabung(row, 5, row, 6); row++;
    baris.forEach(([lbl, v, tebal]) => {
      L.set(row, 0, lbl, tebal ? S.kotakT : S.kotak); L.set(row, 1, "", S.kotak); L.set(row, 2, "", S.kotak); L.set(row, 3, "IDR", S.kotakR); L.set(row, 4, "", S.kotak);
      L.set(row, 5, v, tebal ? S.kotakUangT : S.kotakUang); L.set(row, 6, "", S.kotak); L.gabung(row, 0, row, 2); L.gabung(row, 5, row, 6); row++;
    });
    row++;
  };
  kecil("Kategori Pelayanan", "Total Penjualan (DPP + PPN)", br.kat);
  kecil("Status Pembayaran", "Total Nominal", br.byr);
  L.set(row, 0, "RINCIAN TRANSAKSI PENJUALAN", S.tebal); row++;
  ["Tanggal", "No. Invoice / PO", "Deskripsi / Unit"].forEach((t, i) => L.set(row, i, t, S.th));
  ["Total (IDR)", "Dibayar", "Sisa"].forEach((t, i) => L.set(row, 3 + i, t, S.thR)); L.set(row, 6, "Status", S.thR); row++;
  r.tampil.forEach((d) => {
    const ds = d.units.map((u) => u.ket + (u.qty > 1 ? ` (x${u.qty})` : "")).join("\n"), no = d.po ? `${d.no}\nPO: ${d.po}` : d.no;
    L.set(row, 0, d.tgl, S.tglPutus); L.set(row, 1, no, S.wrap); L.set(row, 2, ds, S.wrap);
    L.set(row, 3, d.total, S.uangPutus); L.set(row, 4, d.diterima, S.uangPutus); L.set(row, 5, Math.max(0, d.sisa), S.uangSisa);
    L.set(row, 6, d.status === "lunas" ? "LUNAS" : "BELUM LUNAS", d.status === "lunas" ? S.lunas : S.belum);
    L.tinggi[row] = Math.max(15, Math.max(no.split("\n").length, d.units.length) * 13.5 + 2); row++;
  });
  row++;
  barisTotal(r).forEach(([lbl, v, tebal]) => { L.set(row, 2, lbl, S.tebal); L.set(row, 3, "IDR", S.tebal); L.set(row, 5, v, tebal ? S.uangT : S.uang); row++; });
  return L;
}

function lembarUnit(kartuList, ctx) {                       // rincian per unit (menjaga data baris per unit seperti laporan lama)
  const L = new Lembar(); L.lebar = [30, 11, 28, 56, 8, 18, 18, 14];
  ["Pelanggan", "Tanggal", "No. Faktur", "Keterangan", "Qty", "Harga Satuan", "Jumlah", "Status"].forEach((t, i) => L.set(1, i, t, i >= 4 && i <= 6 ? S.thR : S.th));
  let row = 2;
  kartuList.forEach(({ kartu }) => ringkas(kartu, ctx.status).tampil.forEach((d) => d.units.forEach((u) => {
    L.set(row, 0, kartu.nama); L.set(row, 1, d.tgl); L.set(row, 2, d.no); L.set(row, 3, u.ket); L.set(row, 4, u.qty); L.set(row, 5, u.harga, S.uang); L.set(row, 6, u.jumlah, S.uang);
    L.set(row, 7, d.status === "lunas" ? "LUNAS" : "BELUM LUNAS"); row++;
  })));
  return L;
}

const namaSheet = (n, pakai) => { let b = String(n).replace(/[\\/?*[\]:]/g, " ").trim().slice(0, 28) || "Pelanggan", s = b, i = 2; while (pakai.has(s.toLowerCase())) s = `${b.slice(0, 26)} ${i++}`; pakai.add(s.toLowerCase()); return s; };

export async function tulisXlsx(sheets, gaya = STYLES) {
  const F = (name, body) => new File([body], name, { type: "application/xml" });
  const n = sheets.length;
  const blob = await buatZip([
    F("[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`),
    F("_rels/.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    F("xl/workbook.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((sh, i) => `<sheet name="${x(sh.nama)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`),
    F("xl/_rels/workbook.xml.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${n + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`),
    F("xl/styles.xml", gaya),
    ...sheets.map((sh, i) => F(`xl/worksheets/sheet${i + 1}.xml`, sh.xml)),
  ]);
  return new Blob([blob], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}

export async function buatXlsx(kartuList, ctx) {
  const pakai = new Set(), sheets = kartuList.map(({ kartu, meta }) => ({ nama: namaSheet(kartu.nama, pakai), xml: lembarKartu(kartu, meta, ctx).xml() }));
  sheets.push({ nama: namaSheet("Rincian per Unit", pakai), xml: lembarUnit(kartuList, ctx).xml() });
  return tulisXlsx(sheets);
}

/* ═════════════════════ LAPORAN DAFTAR PENJUALAN: satu tabel datar, 7 kolom ═════════════════════
   Tgl | No. Inv | Deskripsi / Tgl Pembayaran | Total (IDR) | Dibayar | Sisa | Status
   Memakai data faktur yang sama dengan Kartu Laporan; tampil, PDF portrait, dan Excel selalu sama dan mengikuti filter status. */
export const KOLOM_DAFTAR = ["Tgl", "No. Inv", "Deskripsi / Tgl Pembayaran", "Total (IDR)", "Dibayar", "Sisa", "Status"];

/* Teks kolom "Deskripsi / Tgl Pembayaran": tanggal bayar nyata, atau keterangan DP/cicilan; "-" bila belum ada pembayaran. */
export function ketBayar(d) {
  const b = d.bayar || [];
  if (!b.length) return ["-"];
  const mt = (q) => [q.tgl || "-", q.metode ? `(${q.metode})` : ""].filter(Boolean).join(" ");
  if (b.length === 1) return [`${d.status === "lunas" ? "Bayar" : "DP"}: ${mt(b[0])}${d.status === "lunas" ? "" : ` - ${rp(b[0].amount)}`}`];
  return b.map((q, i) => `Bayar ${i + 1}: ${mt(q)} - ${rp(q.amount)}`);
}

export function susunDaftar(kartuAll, status) {
  const st = STATUS_URUT.includes(status) ? status : "semua";
  const semua = kartuAll.reduce((a, k) => a.concat(k.docs), []);
  const hit = { semua: semua.length, belum: semua.filter((d) => d.status === "belum").length, lunas: semua.filter((d) => d.status === "lunas").length };
  const grup = kartuAll.map((k) => ({ nama: k.nama, docs: st === "semua" ? k.docs : k.docs.filter((d) => d.status === st) })).filter((g) => g.docs.length);
  const tampil = grup.reduce((a, g) => a.concat(g.docs), []);
  const jml = (f) => tampil.reduce((t, d) => t + f(d), 0);
  return { status: st, hit, grup, multi: grup.length > 1, nDok: tampil.length, tagihan: jml((d) => d.total), dibayar: jml((d) => d.diterima), sisa: jml((d) => Math.max(0, d.sisa)) };
}
export const barisTotalDaftar = (f) => [[`TOTAL TAGIHAN (${f.nDok} Dokumen)`, f.tagihan], ["TOTAL DIBAYAR", f.dibayar], ["TOTAL SISA", f.sisa, true]];
export const namaBerkasDaftar = (label, st, ext) => `Daftar_Penjualan_${String(label).replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "")}_${st === "semua" ? "Semua" : st === "belum" ? "BelumLunas" : "Lunas"}.${ext}`;

/* ctx: {periode, status, logo, pelanggan (teks), entitas:{name,tagline,address}} */
export function buatPdfDaftar(f, ctx) {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const W = 210, H = 297, M = 10, CW = W - 2 * M, ent = ctx.entitas || {};
  const fill = (c) => doc.setFillColor(...hex(c)), draw = (c) => doc.setDrawColor(...hex(c)), txt = (c) => doc.setTextColor(...hex(c));
  const font = (b, sz) => { doc.setFont("helvetica", b ? "bold" : "normal"); doc.setFontSize(sz); };
  const put = (t, xx, yy, o) => doc.text(String(t), xx, yy, o);
  const solid = () => doc.setLineDashPattern([], 0), dashed = () => doc.setLineDashPattern([0.9, 0.9], 0);
  const LH = 3.6, BAWAH = H - 12, BARIS = 5.8, TINGGI_TOTAL = 3 * BARIS + 3;
  const X = { tgl: M + 1.5, no: M + 15, ds: M + 55, total: M + 116, dibayar: M + 137, sisa: M + 160, status: W - M - 1.5 };
  let y;
  const strip = () => { const w = W / 3; AKSEN.forEach((c, i) => { fill(c); doc.rect(i * w, 0, w + 0.3, 2.2, "F"); }); };
  const kepala = (penuh) => {
    strip();
    if (penuh) {
      font(true, 15); txt(NAVY); put("LAPORAN DAFTAR PENJUALAN", M, 13);
      let yy = 18.5; font(false, 8.5); txt(NAVY);
      doc.splitTextToSize(`Pelanggan: ${ctx.pelanggan}`, 112).slice(0, 2).forEach((t) => { put(t, M, yy); yy += 4; });
      put(`Periode: ${ctx.periode}`, M, yy); yy += 4;
      if (ctx.logo) { try { doc.addImage(ctx.logo, "PNG", W - M - 15, 6, 15, 15); } catch (e) { /* tanpa logo */ } }
      font(true, 11); txt(NAVY); put(ent.name || "PT. ALYSSA AUTO LOGISTIK", W - M - 17, 11.5, { align: "right" });
      font(false, 8); txt(ABU); put(ent.tagline || "Spesialis Pengiriman Kendaraan", W - M - 17, 16, { align: "right" });
      if (ent.address) { font(false, 6.8); doc.splitTextToSize(String(ent.address), 62).slice(0, 2).forEach((t, i) => put(t, W - M - 17, 20 + i * 3.1, { align: "right" })); }
      y = Math.max(yy, 25) + 1;
      font(false, 8.5); txt(ABU);
      const t = `Filter status: Semua (${f.hit.semua})  |  Belum Lunas (${f.hit.belum})  |  Lunas (${f.hit.lunas})   -   Ditampilkan: `;
      put(t, M, y); const w = doc.getTextWidth(t); font(true, 8.5); txt(NAVY); put(STATUS_LABEL[f.status], M + w + 1.2, y); y += 4;
      const c = warnaStatus(f.status); fill(c.fill); doc.roundedRect(M, y, CW, 8, 2, 2, "F");
      font(true, 9.5); txt(c.teks); put(`DAFTAR PENJUALAN - ${STATUS_LABEL[f.status]}`, W / 2, y + 5.4, { align: "center" }); y += 11;
    } else { font(true, 9); txt(NAVY); put(`Daftar Penjualan - lanjutan (${STATUS_LABEL[f.status]})`, M, 11); y = 15; }
  };
  const headTabel = () => {
    font(true, 8); txt(NAVY); dashed(); draw("#8a94a3"); doc.setLineWidth(0.3); doc.rect(M, y, CW, 6.6);
    put("Tgl", X.tgl, y + 4.5); put("No. Inv", X.no, y + 4.5); put("Deskripsi / Tgl Pembayaran", X.ds, y + 4.5);
    put("Total (IDR)", X.total, y + 4.5, { align: "right" }); put("Dibayar", X.dibayar, y + 4.5, { align: "right" }); put("Sisa", X.sisa, y + 4.5, { align: "right" }); put("Status", X.status, y + 4.5, { align: "right" }); y += 6.6;
  };
  kepala(true); headTabel();
  const urut = []; f.grup.forEach((g) => { if (f.multi) urut.push({ band: g }); g.docs.forEach((d) => urut.push({ d })); });
  if (!urut.length) { font(false, 9); txt(ABU); dashed(); doc.rect(M, y, CW, 9); put("Tidak ada faktur dengan status ini.", W / 2, y + 5.8, { align: "center" }); y += 9; }
  const idxTerakhir = urut.length - 1;
  urut.forEach((it, idx) => {
    if (it.band) {                                              // judul kelompok pelanggan (hanya bila lebih dari satu pelanggan)
      if (y + 6 + 8 > BAWAH) { doc.addPage(); kepala(false); headTabel(); }
      fill("#eef2f7"); doc.rect(M, y, CW, 5.8, "F"); font(true, 8.5); txt(NAVY); put(`${it.band.nama}  (${it.band.docs.length} dokumen)`, X.tgl, y + 4); y += 5.8; return;
    }
    const d = it.d;
    font(true, 8); const noL = doc.splitTextToSize(d.no, 38);
    font(false, 7.6); const dsL = []; ketBayar(d).forEach((t) => doc.splitTextToSize(t, 39).forEach((u) => dsL.push(u)));
    const n = Math.max(noL.length, dsL.length, 1), h = n * LH + 2;
    if (y + h + (idx === idxTerakhir ? TINGGI_TOTAL : 0) > BAWAH) { doc.addPage(); kepala(false); headTabel(); }   // baris terakhir selalu menempel dengan total
    const tY = y + 3.6;
    font(false, 8); txt(NAVY); put(d.tgl, X.tgl, tY);
    font(true, 8); noL.forEach((t, i) => put(t, X.no, tY + i * LH));
    font(false, 7.6); txt(d.bayar && d.bayar.length ? NAVY : ABU); dsL.forEach((t, i) => put(t, X.ds, tY + i * LH));
    font(false, 8); txt(NAVY); put(rp(d.total), X.total, tY, { align: "right" }); put(rp(d.diterima), X.dibayar, tY, { align: "right" });
    font(true, 8); txt(d.sisa > TOL ? "#b45309" : NAVY); put(rp(Math.max(0, d.sisa)), X.sisa, tY, { align: "right" });
    txt(d.status === "lunas" ? "#15803d" : "#b7791f"); put(d.status === "lunas" ? "LUNAS" : "BELUM LUNAS", X.status, tY, { align: "right" });
    dashed(); draw("#9aa5b4"); doc.setLineWidth(0.25); doc.line(M, y + h, W - M, y + h); doc.line(M, y, M, y + h); doc.line(W - M, y, W - M, y + h); y += h;
  });
  if (y + TINGGI_TOTAL > BAWAH) { doc.addPage(); kepala(false); }
  y += 3; solid();
  barisTotalDaftar(f).forEach(([lbl, v, tebal], i, arr) => {
    const last = i === arr.length - 1;
    if (last) { const c = warnaStatus(f.status); fill(c.fill); doc.rect(M + 58, y - 0.2, CW - 58, 6, "F"); txt(c.teks); } else txt(NAVY);
    font(!!tebal || last, last ? 9 : 8.5); put(lbl, W - M - 52, y + 4.2, { align: "right" }); put(`IDR ${rp(v)}`, W - M - 2.5, y + 4.2, { align: "right" });
    if (!last) { dashed(); draw("#9aa5b4"); doc.setLineWidth(0.25); doc.line(M + 58, y + 5.6, W - M, y + 5.6); }
    y += BARIS;
  });
  const total = doc.getNumberOfPages();
  for (let p = 1; p <= total; p++) {
    doc.setPage(p); font(false, 7.2); txt(ABU); solid(); draw(GARIS); doc.setLineWidth(0.2); doc.line(M, H - 9.5, W - M, H - 9.5);
    put(`${ent.name || "PT. Alyssa Auto Logistik"}  -  Daftar Penjualan`, M, H - 5.5);
    font(true, 7.6); put(`Halaman ${p} / ${total}`, W / 2, H - 5.5, { align: "center" });
  }
  return doc;
}

export async function buatXlsxDaftar(f, ctx) {
  const L = new Lembar(), ent = ctx.entitas || {}; L.lebar = [11, 26, 46, 18, 18, 18, 14]; let row = 1;
  L.set(row, 0, "LAPORAN DAFTAR PENJUALAN", S.judul); L.set(row, 4, ent.name || "PT. ALYSSA AUTO LOGISTIK", S.tebal); L.tinggi[row] = 22; row++;
  L.set(row, 0, `Pelanggan: ${ctx.pelanggan}`, S.tebal); L.set(row, 4, ent.tagline || "Spesialis Pengiriman Kendaraan", S.abu); row++;
  L.set(row, 0, `Periode: ${ctx.periode}`, S.tebal); row += 2;
  L.set(row, 0, `Filter status:  Semua (${f.hit.semua})  |  Belum Lunas (${f.hit.belum})  |  Lunas (${f.hit.lunas})   >>  Ditampilkan: ${STATUS_LABEL[f.status]}`, S.abu); row += 2;
  const bs = f.status === "belum" ? S.bannerBelum : f.status === "lunas" ? S.bannerLunas : S.banner;
  L.set(row, 0, `DAFTAR PENJUALAN - ${STATUS_LABEL[f.status]}`, bs); for (let c = 1; c < 7; c++) L.set(row, c, "", bs); L.gabung(row, 0, row, 6); L.tinggi[row] = 22; row += 2;
  KOLOM_DAFTAR.forEach((t, i) => L.set(row, i, t, i >= 3 ? S.thR : S.th)); row++;
  f.grup.forEach((g) => {
    if (f.multi) { for (let c = 0; c < 7; c++) L.set(row, c, c === 0 ? `${g.nama}  (${g.docs.length} dokumen)` : "", S.kotakT); L.gabung(row, 0, row, 6); row++; }
    g.docs.forEach((d) => {
      const ds = ketBayar(d);
      L.set(row, 0, d.tgl, S.tglPutus); L.set(row, 1, d.no, S.wrap); L.set(row, 2, ds.join("\n"), S.wrap);
      L.set(row, 3, d.total, S.uangPutus); L.set(row, 4, d.diterima, S.uangPutus); L.set(row, 5, Math.max(0, d.sisa), S.uangSisa);
      L.set(row, 6, d.status === "lunas" ? "LUNAS" : "BELUM LUNAS", d.status === "lunas" ? S.lunas : S.belum);
      L.tinggi[row] = Math.max(15, ds.length * 13.5 + 2); row++;
    });
  });
  row++;
  barisTotalDaftar(f).forEach(([lbl, v, tebal]) => { L.set(row, 2, lbl, S.tebal); L.set(row, 3, "IDR", S.tebal); L.set(row, 5, v, tebal ? S.uangT : S.uang); row++; });
  return tulisXlsx([{ nama: "Daftar Penjualan", xml: L.xml() }]);
}
