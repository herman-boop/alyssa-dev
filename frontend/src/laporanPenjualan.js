/* Laporan Penjualan per Pelanggan: "Kartu Laporan" (statement putih) + ekspor PDF dan Excel (.xlsx).
   Murni baca data faktur di Histori Dokumen; tidak mengubah data apa pun.
   Satu sumber data (`susunKartu` -> `ringkas`) dipakai tampilan kartu, PDF, cetak, dan Excel, jadi semuanya selalu sama
   dan selalu mengikuti filter status yang aktif (Semua / Belum Lunas / Lunas). Status dihitung dari sisa tagihan nyata
   (total faktur - pembayaran tercatat), bukan ditulis tangan. */
import { buatZip } from "./zipSimple";

export const TOL = 0.5;                                   // sisa <= Rp 0,50 dianggap lunas (pembulatan)
export const STATUS_LABEL = { semua: "SEMUA STATUS", belum: "BELUM LUNAS", lunas: "LUNAS" };
export const STATUS_URUT = ["semua", "belum", "lunas"];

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
      return { tambahan: !!l.tambahan, info: h.unit ? h.unit(l.ket) : null, ket: h.ket(l.ket) || l.nama || "", qty: q, harga, jumlah: harga * q };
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

/* ── alat bersama dokumen.js ── */
export const hex = (c) => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];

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
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView showGridLines="0" workbookViewId="0">${this.beku ? `<pane ySplit="${this.beku}" topLeftCell="A${this.beku + 1}" activePane="bottomLeft" state="frozen"/>` : ""}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="14"/>${cols}<sheetData>${rs}</sheetData>${mg}<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="${this.potret ? "portrait" : "landscape"}" fitToWidth="1" fitToHeight="0"/></worksheet>`;
  }
}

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

export function susunDaftar(kartuAll, status) {
  const st = STATUS_URUT.includes(status) ? status : "semua";
  const semua = kartuAll.reduce((a, k) => a.concat(k.docs), []);
  const hit = { semua: semua.length, belum: semua.filter((d) => d.status === "belum").length, lunas: semua.filter((d) => d.status === "lunas").length };
  const grup = kartuAll.map((k) => ({ nama: k.nama, docs: st === "semua" ? k.docs : k.docs.filter((d) => d.status === st) })).filter((g) => g.docs.length);
  const tampil = grup.reduce((a, g) => a.concat(g.docs), []);
  const jml = (f) => tampil.reduce((t, d) => t + f(d), 0);
  return { status: st, hit, grup, multi: grup.length > 1, nDok: tampil.length, tagihan: jml((d) => d.total), dibayar: jml((d) => d.diterima), sisa: jml((d) => Math.max(0, d.sisa)) };
}
