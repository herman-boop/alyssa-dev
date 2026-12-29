/* FAKTUR / INVOICE untuk Microsoft 365: Word (.docx) dan Excel (.xlsx) sungguhan, bisa diedit. Tanpa pustaka tambahan.
   Memakai data hitungan yang sama dengan cetak / PDF (lihat fakturHtml.js), A4 portrait, 1 halaman untuk faktur sampai 10 unit + riwayat pembayaran. */
import { DOC_BRAND, terbilangRupiah } from "./docTheme";
import { kerapatan, poBaris, poHeader, tgl, uang } from "./fakturHtml";
import { buatZip } from "./zipSimple";

const NAVY = "0F2A5C", TEAL = "0B6F80", ABU = "46536A", TINTA = "18212F", GARIS = "B8C2D0", MERAH = "B42318", HIJAU = "0B6B43", FONT = "Segoe UI";
const bersih = (s) => Array.from(String(s == null ? "" : s)).filter((c) => c >= " " || c === "\n" || c === "\t").join("");
const x = (s) => bersih(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`, REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships", PKG = "http://schemas.openxmlformats.org/package/2006";
const A = "http://schemas.openxmlformats.org/drawingml/2006/main", POLOS = "Jasa Pengiriman";
const teks = (h) => { const d = new DOMParser().parseFromString(String(h || "").replace(/<br\s*\/?>/gi, "\n"), "text/html"); return (d.body.textContent || "").split("\n").map((t) => t.replace(/\s+/g, " ").trim()).filter(Boolean); };
const namaKhusus = (l) => { const n = String(l.nama || "").trim(); return n && n !== POLOS && !String(l.ket || "").includes(n) ? n : ""; };
const rels = (a) => `${XML}<Relationships xmlns="${PKG}/relationships">${a.map(([id, t, tujuan]) => `<Relationship Id="${id}" Type="${/^http/.test(t) ? t : `${REL}/${t}`}" Target="${tujuan}"/>`).join("")}</Relationships>`;
const F = (nama, isi) => new File([isi], nama);

/* Gambar apa pun (PNG, JPG, WebP, data URL) dijadikan PNG supaya selalu terbaca di Word dan Excel. Gagal dimuat = dilewati (null). */
async function gambarPng(src, maks) {
  if (!src) return null;
  try {
    const im = new Image(); im.crossOrigin = "anonymous";
    await new Promise((ok, no) => { im.onload = ok; im.onerror = no; im.src = src; });
    const w0 = im.naturalWidth || 480, h0 = im.naturalHeight || 240, k = Math.min(1, maks / Math.max(w0, h0)), c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(w0 * k)); c.height = Math.max(1, Math.round(h0 * k));
    c.getContext("2d").drawImage(im, 0, 0, c.width, c.height);
    const b = await new Promise((r) => c.toBlob(r, "image/png"));
    return b && { b, w: c.width, h: c.height };
  } catch { return null; }
}
async function garisGradasi() {
  const c = document.createElement("canvas"); c.width = 900; c.height = 4; const g = c.getContext("2d"), l = g.createLinearGradient(0, 0, 900, 0);
  [[0, "#0f8b9b"], [0.55, "#0f6cbd"], [1, "#5b3fbf"]].forEach(([p, w]) => l.addColorStop(p, w)); g.fillStyle = l; g.fillRect(0, 0, 900, 4);
  return { b: await new Promise((r) => c.toBlob(r, "image/png")), w: 900, h: 4 };
}
const muat = (g, w, h) => { const k = Math.min(w / g.w, h / g.h); return [g.w * k, g.h * k]; };   // ukuran dalam kotak w x h tanpa gepeng
const EMU = 12700;                                                                           // 1 pt

/* ───────────────────────── Word (.docx) ───────────────────────── */
const LEBAR = 10772;                                                                          // 190 mm dalam twip
export async function fakturDocx(d) {
  const { lines, extra, pays, sisa, bank, noInvoice } = d, bayar = pays.length > 0, asuransi = lines.some((l) => d.premiOf(l) > 0), lv = kerapatan(lines.length, bayar, asuransi), pilih = (...a) => a[lv];
  const [logo, garis, stempel, logoBank] = await Promise.all([gambarPng("/logo.png", 320), garisGradasi(), gambarPng(d.stempel, 1000), gambarPng(bank.logo, 400)]);
  const media = [], pakai = (g) => { if (!media.includes(g)) media.push(g); return media.indexOf(g) + 1; }; let idG = 0;
  // r = potongan teks; p = paragraf. sz dalam pt.
  const r = (t, o = {}) => bersih(t).split("\n").map((b, i) => `<w:r><w:rPr>${o.b ? "<w:b/>" : ""}${o.i ? "<w:i/>" : ""}<w:color w:val="${o.c || TINTA}"/><w:sz w:val="${Math.round((o.sz || 9.5) * 2)}"/><w:szCs w:val="${Math.round((o.sz || 9.5) * 2)}"/></w:rPr>${i ? "<w:br/>" : ""}${b.split("\t").map((q, k) => `${k ? "<w:tab/>" : ""}<w:t xml:space="preserve">${x(q)}</w:t>`).join("")}</w:r>`).join("");
  const p = (isi, o = {}) => `<w:p><w:pPr>${o.lanjut ? "<w:keepNext/>" : ""}<w:keepLines/>${o.atas ? `<w:pBdr><w:top w:val="single" w:sz="${o.atas[0]}" w:space="${o.atas[2] || 3}" w:color="${o.atas[1]}"/></w:pBdr>` : ""}${o.tab ? `<w:tabs>${o.tab.map(([j, k]) => `<w:tab w:val="${j}" w:pos="${k}"/>`).join("")}</w:tabs>` : ""}<w:spacing w:before="${Math.round((o.sb || 0) * 20)}" w:after="${Math.round((o.sa || 0) * 20)}" w:line="${o.lh ? Math.round(o.lh * 20) : 240}" w:lineRule="${o.lh ? "exact" : "auto"}"/>${o.ind ? `<w:ind w:left="${o.ind}" w:hanging="${o.ind}"/>` : ""}${o.j ? `<w:jc w:val="${o.j}"/>` : ""}</w:pPr>${isi}</w:p>`;
  const img = (g, w, h, alt) => { const n = pakai(g), id = ++idG, cx = Math.round(w * EMU), cy = Math.round(h * EMU); return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${id}" name="Gambar ${id}" descr="${x(alt)}"/><a:graphic xmlns:a="${A}"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${id}" name="gambar${n}.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rIdG${n}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`; };
  const tepi = (o) => ["top", "left", "bottom", "right"].filter((k) => o[k]).map((k) => `<w:${k} w:val="${o[k][0]}" w:sz="${o[k][1]}" w:space="0" w:color="${o[k][2]}"/>`).join("");
  const sel = (w, isi, o = {}) => `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${o.span ? `<w:gridSpan w:val="${o.span}"/>` : ""}${o.vm ? (o.vm === 1 ? '<w:vMerge w:val="restart"/>' : "<w:vMerge/>") : ""}${o.tepi ? `<w:tcBorders>${tepi(o.tepi)}</w:tcBorders>` : ""}${o.isi ? `<w:shd w:val="clear" w:color="auto" w:fill="${o.isi}"/>` : ""}${o.mar ? `<w:tcMar>${["top", "left", "bottom", "right"].map((k, i) => `<w:${k} w:w="${o.mar[i]}" w:type="dxa"/>`).join("")}</w:tcMar>` : ""}<w:vAlign w:val="${o.v || "top"}"/></w:tcPr>${isi}</w:tc>`;
  const brs = (s, kepala) => `<w:tr><w:trPr><w:cantSplit/>${kepala ? "<w:tblHeader/>" : ""}</w:trPr>${s}</w:tr>`;
  const tabel = (kol, isi) => `<w:tbl><w:tblPr><w:tblW w:w="${kol.reduce((a, v) => a + v, 0)}" w:type="dxa"/><w:tblInd w:w="0" w:type="dxa"/><w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="0" w:type="dxa"/><w:right w:w="0" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${kol.map((k) => `<w:gridCol w:w="${k}"/>`).join("")}</w:tblGrid>${isi}</w:tbl>`;
  const jarak = (pt) => p("", { lh: Math.max(1, pt), lanjut: true });                         // Word butuh paragraf di antara dua tabel; sekaligus jadi jarak
  const KI = 5640, KA = LEBAR - KI;
  const kepala = tabel([1220, KI - 1220, KA], brs(
    sel(1220, p(logo ? img(logo, ...muat(logo, 52, 52), "Logo PT Alyssa Auto Logistik") : ""), { v: "center" })
    + sel(KI - 1220, p(r(DOC_BRAND.name, { b: 1, sz: 13.5, c: NAVY }), { lh: 18 }) + p(r(DOC_BRAND.tagline, { b: 1, sz: 9.5, c: TEAL }), { lh: 14 }), { v: "center" })
    + sel(KA, p(r("FAKTUR / INVOICE", { b: 1, sz: 17, c: NAVY }), { lh: 22, sa: 2 }) + [DOC_BRAND.address, `Telp: ${DOC_BRAND.phone}`, `NPWP: ${DOC_BRAND.npwp}`].map((t) => p(r(t, { sz: 9, c: ABU }), { lh: 12.5 })).join(""))));
  const meta = [["Faktur #", noInvoice], ["Tanggal", tgl(d.tanggal)], ["Jatuh Tempo", tgl(extra.jatuhTempo)], ["No. PO Customer", poHeader(d.noPo, lines) || "-"]];
  const pm = pilih(3, 2, 1.5, 1);
  const blok = tabel([KI, 1700, KA - 1700], meta.map(([k, v], i) => { const t = i < 3 ? { bottom: ["single", 4, "E3E8EF"] } : null, kecil = String(v).length > 60; return brs(
    (i ? sel(KI, p(""), { vm: 2 }) : sel(KI, p(r("DITAGIHKAN KEPADA", { b: 1, sz: 8.5, c: TEAL }), { lh: 13 }) + p(r(extra.customer_nama || "-", { b: 1, sz: 13, c: NAVY }), { lh: 17 }), { vm: 1, mar: [0, 0, 0, 300] }))
    + sel(1700, p(r(k, { sz: 9.5, c: ABU }), { lh: 13, sb: pm, sa: pm }), { tepi: t }) + sel(KA - 1700, p(r(v, { b: 1, sz: kecil ? 7.5 : 9.5 }), { lh: kecil ? 10 : 13, sb: pm, sa: pm, j: "right" }), { tepi: t })); }).join(""));
  // tabel item
  const fs = pilih(9.5, 9, 8, 7.5), lh = pilih(13, 12, 10, 9.2), pad = pilih(6, 4, 2.5, 2), M = [0, 90, 0, 90], uangK = 1640;
  const po = lv > 1 ? 2200 : 1620, kol = asuransi ? [420, po - 520, 0, 460, 1360, 1400, 1360] : [440, po, 0, 540, lv > 1 ? 1640 : 1820, lv > 1 ? 1500 : 1700]; kol[2] = LEBAR - kol.reduce((a, v) => a + v, 0);
  const jd = ["No", "No. PO", "Keterangan", "Qty", "Harga Satuan (Rp)", ...(asuransi ? ["Premi Asuransi (Rp)"] : []), "Jumlah (Rp)"], rata = (i) => (i === 0 || i === 3 ? "center" : i > 3 ? "right" : "left");
  const th = (a, ks, rt) => brs(a.map((t, i) => sel(ks[i], p(r(t, { b: 1, sz: fs, c: "FFFFFF" }), { lh, sb: pad, sa: pad, j: rt(i), lanjut: true }), { isi: NAVY, v: "center", mar: M })).join(""), true);
  const item = tabel(kol, th(jd, kol, rata) + lines.map((l, i) => {
    const akhir = i === lines.length - 1, t = { bottom: akhir ? ["single", 10, NAVY] : ["dashed", 4, GARIS] }, nm = namaKhusus(l), k = teks(d.ket(l.ket)), ln = nm ? [nm, ...k] : k.length ? k : [String(l.nama || POLOS)];
    const s = (j, isi) => sel(kol[j], isi, { tepi: t, mar: M }), q = (v, o = {}) => p(r(v, { sz: fs, ...o }), { lh, sb: pad, sa: pad, j: o.j });
    const c = [q(String(i + 1), { j: "center" }), q(poBaris(l) || "-"), p(ln.map((v, z) => r((z ? "\n" : "") + v, { sz: fs, b: nm && !z })).join(""), { lh, sb: pad, sa: pad }), q(String(l.qty || 1), { j: "center" }), q(uang(l.harga), { j: "right" }),
      ...(asuransi ? [q(d.premiOf(l) > 0 ? uang(d.premiOf(l)) : "-", { j: "right" })] : []), q(uang((l.harga || 0) * (l.qty || 1)), { b: 1, j: "right" })];
    return brs(c.map((v, j) => s(j, v)).join(""));
  }).join(""));
  // ringkasan
  const RK = 4700, tab = [["right", RK]], fr = pilih(9.5, 9.5, 9, 8.5), lr = pilih(16, 15, 13.5, 12.5), rp = (v) => `Rp ${uang(v)}`;
  const rw = (k, v) => p(r(`${k}\t`, { sz: fr, c: ABU }) + r(v, { sz: fr, b: 1 }), { tab, lh: lr, lanjut: true });
  const total = [rw(d.termasuk ? "DPP (Dasar Pengenaan Pajak)" : d.premi > 0 ? "Ongkos Pengiriman" : "Subtotal", rp(d.termasuk ? d.dpp : d.subtotal)), rw(`PPN Logistik (1,1%)${d.termasuk ? ", termasuk" : ""}`, d.withTax ? rp(d.ppn) : "-"),
    extra.withPph23 ? rw("Potongan PPh 23 (2%)", `- ${rp(d.pph23)}`) : "", d.premi > 0 ? rw(`Premi Asuransi (${String(d.insRate).replace(".", ",")}%)`, rp(d.premi)) : "",
    p(r(`Total Tagihan\t${rp(d.total)}`, { b: 1, sz: pilih(13, 12.5, 12, 11), c: NAVY }), { tab, lh: pilih(20, 19, 17, 16), sb: 3, atas: [14, NAVY, 4] }),
    bayar ? rw("Pembayaran Diterima", `- ${rp(d.diterima)}`) + p(r(`${sisa < 0 ? "Kelebihan Bayar" : sisa === 0 ? "Sisa Tagihan (LUNAS)" : "Sisa Tagihan"}\t${rp(Math.abs(sisa))}`, { b: 1, sz: 11, c: sisa > 0 ? MERAH : HIJAU }), { tab, lh: 16, sb: 2, atas: [4, GARIS, 2] }) : ""].join("");
  const cat = (b, t, o = {}) => p(r(`${b} `, { b: 1, sz: fr }) + r(t, { sz: fr, ...o }), { lh: pilih(14, 13, 12, 11.5), sa: pilih(4, 3, 2, 1) });
  const catatan = (d.pesan.length ? p(r("Pesan:", { b: 1, sz: fr }), { lh: 13 }) + d.pesan.map((t) => p(r(`\u2022\t${t}`, { sz: fr }), { ind: 220, tab: [["left", 220]], lh: 12.5 })).join("") + p("", { lh: 3 }) : "")
    + (extra.tipe === "asuransi" ? cat("Jenis:", `Reimburse asuransi${d.withTax ? "" : ", tidak dikenakan PPN"}.`) : cat("Jumlah Unit:", String(lines.filter((l) => !l.tambahan).length)))
    + (d.premi > 0 ? cat("Asuransi:", `premi ${String(d.insRate).replace(".", ",")}% dari nilai pertanggungan ${rp(d.insBase)}, tidak dikenakan PPN.`) : "")
    + cat(`Terbilang${bayar ? " (Sisa)" : ""}:`, terbilangRupiah(bayar ? Math.abs(sisa) : d.total), { i: 1 });
  const ringkas = tabel([LEBAR - RK, RK], brs(sel(LEBAR - RK, catatan, { mar: [0, 0, 0, 400] }) + sel(RK, total)));
  const kb = [440, 1500, 2100, LEBAR - 440 - 1500 - 2100 - uangK, uangK], rb = (i) => (i === 0 ? "center" : i === 4 ? "right" : "left");
  const riwayat = !bayar ? "" : jarak(pilih(10, 8, 6, 5)) + p(r("Riwayat Pembayaran", { b: 1, sz: 10, c: NAVY }), { lh: 14, sa: 2, lanjut: true })
    + tabel(kb, th(["No", "Tanggal", "Metode", "Keterangan", "Jumlah (Rp)"], kb, rb) + pays.map((y, i) => brs([String(i + 1), tgl(y.tanggal), y.metode || "-", y.catatan || "-", uang(y.amount)].map((v, j) => sel(kb[j], p(r(v, { sz: fs }), { lh, sb: pad, sa: pad, j: rb(j), lanjut: true }), { mar: M, tepi: { bottom: ["dashed", 4, GARIS] } })).join(""))).join("")
      + brs(sel(kb[0], p("", { lh }), { tepi: { bottom: ["single", 10, NAVY] } }) + sel(kb[1] + kb[2] + kb[3], p(r("Total Diterima", { b: 1, sz: fs }), { lh, sb: pad, sa: pad }), { span: 3, mar: M, tepi: { bottom: ["single", 10, NAVY] } }) + sel(kb[4], p(r(uang(d.diterima), { b: 1, sz: fs }), { lh, sb: pad, sa: pad, j: "right" }), { mar: M, tepi: { bottom: ["single", 10, NAVY] } })));
  // rekening + tanda tangan
  const TD = 3900, BK = LEBAR - TD - 400, WB = 1300, warna = "F3F8FB", ruang = pilih(84, 76, 62, 54), ts = stempel ? muat(stempel, 180, ruang) : null;
  const rek = tabel([WB, BK - WB], brs(sel(WB, p(logoBank ? img(logoBank, ...muat(logoBank, 50, 22), bank.name) : r(bank.name, { b: 1, sz: 16, c: "0B4F9E" }), { j: "center" }), { isi: warna, v: "center", tepi: { left: ["single", 36, TEAL] }, mar: [90, 60, 90, 60] })
    + sel(BK - WB, p(r(bank.norek, { b: 1, sz: 12.5, c: NAVY }), { lh: 17 }) + p(r(`Cabang ${bank.cabang} \u00b7 a.n. ${bank.an}`, { sz: 8.5 }), { lh: 12 }), { isi: warna, v: "center", mar: [90, 60, 90, 60] })));
  const ttd = p(r("Hormat Kami,", { sz: 9.5 }), { lh: 13, j: "center" }) + p(ts ? img(stempel, ts[0], ts[1], "Stempel dan tanda tangan") : "", ts ? { j: "center", sb: 3, sa: 3 } : { lh: ruang + 6 })
    + p(r("PT. Alyssa Auto Logistik", { b: 1, sz: 10 }), { lh: 14, j: "center" }) + (extra.ttdNama ? p(r(`( ${extra.ttdNama} )`, { b: 1, sz: 10 }), { lh: 14, j: "center" }) : "") + (extra.ttdJabatan ? p(r(extra.ttdJabatan, { sz: 9, c: ABU }), { lh: 13, j: "center" }) : "");
  const bawah = tabel([BK, 400, TD], brs(sel(BK, rek + p("", { lh: 1 })) + sel(400, p("", { lh: 1 })) + sel(TD, ttd)));
  const NS = `xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="${REL}" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"`;
  const isi = kepala + p(img(garis, 538, 2.4, "Garis"), { sb: pilih(8, 6, 5, 4), sa: pilih(9, 7, 5, 4) }) + blok + jarak(pilih(14, 10, 8, 6)) + item + jarak(pilih(12, 9, 6, 5)) + ringkas + riwayat + jarak(pilih(18, 12, 8, 6)) + bawah + p("", { lh: 1 });
  const dok = `${XML}<w:document ${NS}><w:body>${isi}<w:sectPr><w:footerReference w:type="default" r:id="rIdF"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="454" w:right="567" w:bottom="737" w:left="567" w:header="284" w:footer="397" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  const kaki = `${XML}<w:ftr ${NS}>${p(r(`${noInvoice}\t${DOC_BRAND.tagline}\tPT Alyssa Auto Logistik`, { sz: 8, c: ABU }), { tab: [["center", LEBAR / 2], ["right", LEBAR]], atas: [4, GARIS, 4], lh: 11 })}</w:ftr>`;
  const gaya = `${XML}<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${FONT}" w:eastAsia="${FONT}" w:hAnsi="${FONT}" w:cs="${FONT}"/><w:sz w:val="19"/><w:szCs w:val="19"/><w:lang w:val="id-ID"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style></w:styles>`;
  const W = "application/vnd.openxmlformats-officedocument.wordprocessingml";
  const zip = await buatZip([
    F("[Content_Types].xml", `${XML}<Types xmlns="${PKG}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="${W}.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="${W}.styles+xml"/><Override PartName="/word/footer1.xml" ContentType="${W}.footer+xml"/></Types>`),
    F("_rels/.rels", rels([["rId1", "officeDocument", "word/document.xml"]])), F("word/document.xml", dok), F("word/styles.xml", gaya), F("word/footer1.xml", kaki),
    F("word/_rels/document.xml.rels", rels([["rIdS", "styles", "styles.xml"], ["rIdF", "footer", "footer1.xml"], ...media.map((_, i) => [`rIdG${i + 1}`, "image", `media/gambar${i + 1}.png`])])),
    ...media.map((g, i) => F(`word/media/gambar${i + 1}.png`, g.b)),
  ]);
  return new Blob([zip], { type: `${W}.document` });
}

/* ───────────────────────── Excel (.xlsx) dengan rumus ───────────────────────── */
const huruf = (i) => String.fromCharCode(65 + i);
const seri = (iso) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || "")); return m ? Math.round(Date.UTC(+m[1], +m[2] - 1, +m[3]) / 864e5) + 25569 : null; };
/* gaya sel dikumpulkan saat dipakai, jadi styles.xml hanya berisi yang perlu */
function gayaXlsx() {
  const fon = [], isi = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'], tep = [], xf = [], idx = (a, v) => { const i = a.indexOf(v); return i >= 0 ? i : a.push(v) - 1; };
  const NUM = { uang: 164, tgl: 165, rp: 166, rpm: 167 };
  const s = (o = {}) => {
    const f = idx(fon, `<font>${o.b ? "<b/>" : ""}${o.i ? "<i/>" : ""}<sz val="${o.sz || 10}"/><color rgb="FF${o.c || TINTA}"/><name val="${FONT}"/><family val="2"/></font>`);
    const l = o.isi ? idx(isi, `<fill><patternFill patternType="solid"><fgColor rgb="FF${o.isi}"/><bgColor indexed="64"/></patternFill></fill>`) : 0;
    const e = (n, v) => (v ? `<${n} style="${v[0]}"><color rgb="FF${v[1]}"/></${n}>` : `<${n}/>`), t = idx(tep, `<border>${e("left", o.kiri)}<right/>${e("top", o.atas)}${e("bottom", o.bawah)}<diagonal/></border>`);
    return idx(xf, `<xf numFmtId="${NUM[o.n] || 0}" fontId="${f}" fillId="${l}" borderId="${t}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="${o.j || "left"}" vertical="${o.v || "center"}"${o.ind ? ` indent="${o.ind}"` : ""}${o.w ? ' wrapText="1"' : ""}/></xf>`);
  };
  s();
  return { s, xml: () => `${XML}<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="4"><numFmt numFmtId="164" formatCode="#,##0"/><numFmt numFmtId="165" formatCode="dd\\-mm\\-yyyy"/><numFmt numFmtId="166" formatCode="&quot;Rp&quot;\\ #,##0"/><numFmt numFmtId="167" formatCode="\\-\\ &quot;Rp&quot;\\ #,##0"/></numFmts><fonts count="${fon.length}">${fon.join("")}</fonts><fills count="${isi.length}">${isi.join("")}</fills><borders count="${tep.length}">${tep.join("")}</borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${xf.length}">${xf.join("")}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>` };
}
export async function fakturXlsx(d) {
  const { lines, extra, pays, sisa, bank, noInvoice } = d, bayar = pays.length > 0, asuransi = lines.some((l) => d.premiOf(l) > 0), n = lines.length;
  const [logo, stempel] = await Promise.all([gambarPng("/logo.png", 320), gambarPng(d.stempel, 1000)]), { s, xml: gaya } = gayaXlsx();
  const data = lines.map((l) => { const u = d.urai(l.ket), nm = namaKhusus(l), kosong = !String(l.ket || "").trim(); return { po: poBaris(l) || "-", nopol: u.nopol || "-", unit: [nm, kosong ? (nm ? "" : l.nama || POLOS) : teks(u.unit).join(" ")].filter(Boolean).join(", "), rangka: teks(u.noRangka).join(" ") || "-", rute: u.asal || u.tujuan ? `${u.asal || "-"} - ${u.tujuan || "-"}` : "-", l }; });
  // kolom: 1 data = 1 kolom, lebar mengikuti isi (dibatasi, sisanya turun baris)
  const pj = (a, min, maks) => Math.max(min, Math.min(maks, Math.max(...a.map((v) => String(v).length)) * 1.1 + 1.5));
  const K = [["No", 5], ["No. PO", pj(data.map((q) => q.po), 12, 24)], ["No. Polisi", pj(data.map((q) => q.nopol), 11, 14)], ["Unit / Kendaraan", pj(data.map((q) => q.unit), 16, 21)], ["No. Rangka", pj(data.map((q) => q.rangka), 13, 21)], ["Rute", pj(data.map((q) => q.rute), 18, 20)], ["Qty", 5], ["Harga Satuan", 14], ...(asuransi ? [["Nilai Pertanggungan", 14], ["Premi Asuransi", 12]] : []), ["Jumlah", 17]];
  const akhir = K.length - 1, C = (nm) => K.findIndex((k) => k[0] === nm), cQ = C("Qty"), cH = C("Harga Satuan"), cN = C("Nilai Pertanggungan"), cP = C("Premi Asuransi"), KN = 5;   // blok kanan mulai kolom Rute
  const sel = {}, tinggi = {}, gab = [];
  const set = (b, k, v, g, f) => { (sel[b] = sel[b] || {})[k] = { v, g: s(g), f }; };
  const lebarG = (b, k1, k2, v, g, f) => { for (let k = k1; k <= k2; k++) set(b, k, k === k1 ? v : "", g, k === k1 ? f : ""); if (k2 > k1) gab.push(`${huruf(k1)}${b}:${huruf(k2)}${b}`); };
  const barisTeks = (v, w) => Math.max(1, Math.ceil((String(v).length * 1.12 + 1) / w));
  // header
  lebarG(1, 1, KN - 1, DOC_BRAND.name, { b: 1, sz: 16, c: NAVY, ind: 6 }); lebarG(2, 1, KN - 1, DOC_BRAND.tagline, { b: 1, sz: 11, c: TEAL, ind: 6 });
  lebarG(1, KN, akhir, "FAKTUR / INVOICE", { b: 1, sz: 18, c: NAVY }); [DOC_BRAND.address, `Telp: ${DOC_BRAND.phone}`, `NPWP: ${DOC_BRAND.npwp}`].forEach((t, i) => lebarG(2 + i, KN, akhir, t, { sz: 9.5, c: ABU }));
  tinggi[1] = 27; tinggi[2] = tinggi[3] = tinggi[4] = 15; tinggi[5] = 6; for (let k = 0; k <= akhir; k++) set(5, k, "", { bawah: ["medium", TEAL] }); tinggi[6] = 9;
  lebarG(7, 0, KN - 1, "DITAGIHKAN KEPADA", { b: 1, sz: 9, c: TEAL });
  for (let b = 8; b <= 10; b++) for (let k = 0; k < KN; k++) set(b, k, b === 8 && !k ? extra.customer_nama || "-" : "", { b: 1, sz: 14, c: NAVY, w: 1, v: "top" }); gab.push(`A8:${huruf(KN - 1)}10`);
  const poA = poHeader(d.noPo, lines) || "-", lKanan = K.slice(KN + 1).reduce((a, k) => a + k[1], 0);
  [["Faktur #", noInvoice], ["Tanggal", seri(d.tanggal) ?? "-", "tgl"], ["Jatuh Tempo", seri(extra.jatuhTempo) ?? "-", "tgl"], ["No. PO Customer", poA]].forEach(([k, v, nf], i) => {
    const g = i < 3 ? { bawah: ["thin", "E3E8EF"] } : {}; set(7 + i, KN, k, { c: ABU, ...g }); lebarG(7 + i, KN + 1, akhir, v, { b: 1, j: "right", w: 1, n: nf, ...g }); tinggi[7 + i] = 17 * (i === 3 ? barisTeks(v, lKanan) : 1); });
  tinggi[11] = 9;
  // tabel item
  let b = 12; const thS = (j) => ({ b: 1, c: "FFFFFF", isi: NAVY, j, w: 1 }), rata = (k) => (k === 0 || k === cQ ? "center" : k > cQ ? "right" : "left");
  K.forEach(([t], k) => set(b, k, k > cQ ? `${t} (Rp)` : t, thS(rata(k)))); tinggi[b] = 30;
  const awal = b + 1; data.forEach((q, i) => {
    b++; const t = { bawah: i === n - 1 ? ["medium", NAVY] : ["hair", "7F8A9A"], w: 1 }, no = b, qty = Number(q.l.qty) || 1, hg = Number(q.l.harga) || 0;
    [i + 1, q.po, q.nopol, q.unit, q.rangka, q.rute].forEach((v, k) => set(b, k, v, { ...t, j: rata(k) }));
    set(b, cQ, qty, { ...t, j: "center" }); set(b, cH, hg, { ...t, j: "right", n: "uang" });
    if (asuransi) { const pr = d.premiOf(q.l); set(b, cN, pr > 0 ? Number(q.l.ins_nilai) : 0, { ...t, j: "right", n: "uang" }); set(b, cP, pr, { ...t, j: "right", n: "uang" }, `ROUND(${huruf(cN)}${no}*${d.insRate}/100,0)`); }
    set(b, akhir, qty * hg, { ...t, b: 1, j: "right", n: "uang" }, `${huruf(cQ)}${no}*${huruf(cH)}${no}`);
    tinggi[b] = 7 + 13.5 * Math.max(barisTeks(q.po, K[1][1]), barisTeks(q.unit, K[3][1]), barisTeks(q.rangka, K[4][1]), barisTeks(q.rute, K[5][1]));
  });
  const kA = huruf(akhir), jml = (k) => `SUM(${huruf(k)}${awal}:${huruf(k)}${b})`; b++; tinggi[b] = 9;
  // ringkasan kanan (rumus), catatan kiri
  const r0 = b + 1; let br = b; const ref = {};
  const rk = (id, lb, v, f, nf = "rp", g = {}) => { br++; ref[id] = `${kA}${br}`; lebarG(br, KN, akhir - 1, lb, { c: ABU, ...g }); set(br, akhir, v, { b: 1, j: "right", n: nf, ...g }, f); tinggi[br] = g.sz ? 22 : 17; };
  const sub = jml(akhir);
  if (d.termasuk) { rk("dpp", "DPP (Dasar Pengenaan Pajak)", d.dpp, `ROUND(${sub}/1.011,0)`); rk("ppn", "PPN Logistik (1,1%), termasuk", d.ppn, `${sub}-${ref.dpp}`); }
  else { rk("dpp", d.premi > 0 ? "Ongkos Pengiriman" : "Subtotal", d.subtotal, sub); if (d.withTax) rk("ppn", "PPN Logistik (1,1%)", d.ppn, `ROUND(${ref.dpp}*1.1%,0)`); else rk("ppn", "PPN Logistik (1,1%)", "-", ""); }
  if (extra.withPph23) rk("pph", "Potongan PPh 23 (2%)", d.pph23, `ROUND(${ref.dpp}*2%,0)`, "rpm");
  if (d.premi > 0) rk("premi", `Premi Asuransi (${String(d.insRate).replace(".", ",")}%)`, d.premi, jml(cP));
  rk("total", "Total Tagihan", d.total, `${ref.dpp}${d.withTax ? `+${ref.ppn}` : ""}${ref.pph ? `-${ref.pph}` : ""}${ref.premi ? `+${ref.premi}` : ""}`, "rp", { b: 1, sz: 13, c: NAVY, atas: ["medium", NAVY] });
  let brTerima = 0;
  if (bayar) { rk("terima", "Pembayaran Diterima", d.diterima, "@", "rpm"); brTerima = br; rk("sisa", sisa < 0 ? "Kelebihan Bayar" : sisa === 0 ? "Sisa Tagihan (LUNAS)" : "Sisa Tagihan", Math.abs(sisa), sisa < 0 ? `${ref.terima}-${ref.total}` : `${ref.total}-${ref.terima}`, "rp", { b: 1, sz: 12, c: sisa > 0 ? MERAH : HIJAU, atas: ["thin", GARIS] }); }
  const lKiri = K.slice(0, KN - 1).reduce((a, k) => a + k[1], 0), cat = [...(d.pesan.length ? [`Pesan: ${d.pesan.join("; ")}`] : []), extra.tipe === "asuransi" ? `Jenis: Reimburse asuransi${d.withTax ? "" : ", tidak dikenakan PPN"}.` : `Jumlah Unit: ${lines.filter((l) => !l.tambahan).length}`,
    ...(d.premi > 0 ? [`Asuransi: premi ${String(d.insRate).replace(".", ",")}% dari nilai pertanggungan, tidak dikenakan PPN.`] : [])];
  const tb = `Terbilang${bayar ? " (Sisa)" : ""}: ${terbilangRupiah(bayar ? Math.abs(sisa) : d.total)}`;
  let bk = r0 - 1; [...cat, tb].forEach((t, i) => { const nb = barisTeks(t, lKiri), a = bk + 1; bk += nb; for (let q = a; q <= bk; q++) for (let k = 0; k < KN - 1; k++) set(q, k, q === a && !k ? t : "", { w: 1, v: "top", i: i === cat.length }); gab.push(`A${a}:${huruf(KN - 2)}${bk}`); for (let q = a; q <= bk; q++) tinggi[q] = Math.max(tinggi[q] || 0, 15); });
  b = Math.max(br, bk);
  if (bayar) {
    b++; tinggi[b] = 8; b++; lebarG(b, 0, akhir, "Riwayat Pembayaran", { b: 1, sz: 11, c: NAVY }); tinggi[b] = 18;
    const G = [[0, 0, "No"], [1, 1, "Tanggal"], [2, 3, "Metode"], [4, akhir - 1, "Keterangan"], [akhir, akhir, "Jumlah (Rp)"]]; b++; tinggi[b] = 18;
    G.forEach(([a, z, t], i) => lebarG(b, a, z, t, thS(i === 0 ? "center" : i === 4 ? "right" : "left"))); const p0 = b + 1;
    pays.forEach((y, i) => { b++; tinggi[b] = 17; const t = { bawah: ["hair", "7F8A9A"], w: 1 }; [i + 1, seri(y.tanggal) ?? "-", y.metode || "-", y.catatan || "-", Number(y.amount) || 0].forEach((v, k) => lebarG(b, G[k][0], G[k][1], v, { ...t, j: k === 0 ? "center" : k === 4 ? "right" : "left", n: k === 1 ? "tgl" : k === 4 ? "uang" : "" })); });
    const jb = `SUM(${kA}${p0}:${kA}${b})`; b++; tinggi[b] = 18; const g = { b: 1, atas: ["medium", NAVY] }; set(b, 0, "", g); lebarG(b, 1, akhir - 1, "Total Diterima", g); set(b, akhir, d.diterima, { ...g, j: "right", n: "uang" }, jb);
    sel[brTerima][akhir].f = `${kA}${b}`;
  }
  // rekening + tanda tangan
  b++; tinggi[b] = 12; const t0 = b + 1, warna = { isi: "F3F8FB" }, LT = 74;
  [[`${bank.name}  ${bank.norek}`, { b: 1, sz: 13, c: NAVY }], [`Cabang ${bank.cabang} \u00b7 a.n. ${bank.an}`, { sz: 9.5 }]].forEach(([t, g], i) => { const q = t0 + i; for (let k = 0; k < KN - 1; k++) set(q, k, k ? "" : `  ${t}`, { ...g, ...warna, ...(k ? {} : { kiri: ["thick", TEAL] }) }); gab.push(`A${q}:${huruf(KN - 2)}${q}`); tinggi[q] = 20; });
  const TK = asuransi ? KN + 1 : KN; lebarG(t0, TK, akhir, "Hormat Kami,", { j: "center" });
  tinggi[t0 + 2] = LT - 20; b = t0 + 2;   // stempel menempati baris t0+1 dan t0+2, nama di bawahnya
  [["PT. Alyssa Auto Logistik", { b: 1 }], ...(extra.ttdNama ? [[`( ${extra.ttdNama} )`, { b: 1 }]] : []), ...(extra.ttdJabatan ? [[extra.ttdJabatan, { sz: 9.5, c: ABU }]] : [])].forEach(([t, g]) => { b++; lebarG(b, TK, akhir, t, { j: "center", ...g }); tinggi[b] = 16; });
  b++; tinggi[b] = 8; b++; tinggi[b] = 15; const gf = { sz: 8.5, c: ABU, atas: ["thin", GARIS] }; lebarG(b, 0, 2, noInvoice, gf); lebarG(b, 3, 5, DOC_BRAND.tagline, { ...gf, j: "center" }); lebarG(b, 6, akhir, "PT Alyssa Auto Logistik", { ...gf, j: "right" });
  // gambar
  const px = (w) => w * 7 + 5, gbr = [];                                                      // lebar kolom Excel -> piksel
  if (logo) { const [w, h] = muat(logo, 74, 74); gbr.push({ g: logo, k: 0, dx: 6, b: 1, dy: 2, w, h, alt: "Logo" }); }
  if (stempel) { const lb = K.slice(TK).reduce((a, k) => a + px(k[1]), 0), [w, h] = muat(stempel, 230, (LT - 6) / 0.75); let x0 = (lb - w) / 2, k = TK; while (x0 > px(K[k][1])) { x0 -= px(K[k][1]); k++; } gbr.push({ g: stempel, k, dx: x0, b: t0 + 1, dy: 4, w, h, alt: "Stempel dan tanda tangan" }); }
  const PX = 9525, lukis = `${XML}<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="${A}">${gbr.map((q, i) => `<xdr:oneCellAnchor><xdr:from><xdr:col>${q.k}</xdr:col><xdr:colOff>${Math.round(q.dx * PX)}</xdr:colOff><xdr:row>${q.b - 1}</xdr:row><xdr:rowOff>${q.dy * PX}</xdr:rowOff></xdr:from><xdr:ext cx="${Math.round(q.w * PX)}" cy="${Math.round(q.h * PX)}"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="${i + 2}" name="Gambar ${i + 1}" descr="${q.alt}"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr><xdr:blipFill><a:blip xmlns:r="${REL}" r:embed="rId${i + 1}"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${Math.round(q.w * PX)}" cy="${Math.round(q.h * PX)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor>`).join("")}</xdr:wsDr>`;
  const barisX = Array.from({ length: b }, (_, i) => i + 1).map((q) => `<row r="${q}"${tinggi[q] ? ` ht="${tinggi[q]}" customHeight="1"` : ""}>${Object.keys(sel[q] || {}).map(Number).sort((a, z) => a - z).map((k) => { const { v, g, f } = sel[q][k], a = `r="${huruf(k)}${q}" s="${g}"`, fx = f ? `<f>${x(f)}</f>` : ""; return typeof v === "number" ? `<c ${a}>${fx}<v>${v}</v></c>` : v === "" || v == null ? `<c ${a}/>` : `<c ${a} t="inlineStr"><is><t xml:space="preserve">${x(v)}</t></is></c>`; }).join("")}</row>`).join("");
  const lembar = `${XML}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${REL}"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><dimension ref="A1:${kA}${b}"/><sheetViews><sheetView showGridLines="0" workbookViewId="0"/></sheetViews><sheetFormatPr defaultRowHeight="15"/><cols>${K.map((k, i) => `<col min="${i + 1}" max="${i + 1}" width="${k[1].toFixed(2)}" customWidth="1"/>`).join("")}</cols><sheetData>${barisX}</sheetData><mergeCells count="${gab.length}">${gab.map((g) => `<mergeCell ref="${g}"/>`).join("")}</mergeCells><printOptions horizontalCentered="1"/><pageMargins left="0.3937" right="0.3937" top="0.315" bottom="0.315" header="0.2" footer="0.2"/><pageSetup paperSize="9" orientation="portrait" fitToWidth="1" fitToHeight="1"/>${gbr.length ? '<drawing r:id="rId1"/>' : ""}</worksheet>`;
  const SS = "application/vnd.openxmlformats-officedocument.spreadsheetml";
  const zip = await buatZip([
    F("[Content_Types].xml", `${XML}<Types xmlns="${PKG}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/xl/workbook.xml" ContentType="${SS}.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${SS}.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="${SS}.styles+xml"/>${gbr.length ? '<Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>' : ""}</Types>`),
    F("_rels/.rels", rels([["rId1", "officeDocument", "xl/workbook.xml"]])),
    F("xl/workbook.xml", `${XML}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${REL}"><sheets><sheet name="Faktur" sheetId="1" r:id="rId1"/></sheets><definedNames><definedName name="_xlnm.Print_Area" localSheetId="0">Faktur!$A$1:$${kA}$${b}</definedName></definedNames><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`),
    F("xl/_rels/workbook.xml.rels", rels([["rId1", "worksheet", "worksheets/sheet1.xml"], ["rId2", "styles", "styles.xml"]])), F("xl/styles.xml", gaya()), F("xl/worksheets/sheet1.xml", lembar),
    ...(gbr.length ? [F("xl/worksheets/_rels/sheet1.xml.rels", rels([["rId1", "drawing", "../drawings/drawing1.xml"]])), F("xl/drawings/drawing1.xml", lukis), F("xl/drawings/_rels/drawing1.xml.rels", rels(gbr.map((_, i) => [`rId${i + 1}`, "image", `../media/gambar${i + 1}.png`]))), ...gbr.map((q, i) => F(`xl/media/gambar${i + 1}.png`, q.g.b))] : []),
  ]);
  return new Blob([zip], { type: `${SS}.sheet` });
}
