/* Tampilan FAKTUR / INVOICE (A4 portrait). Hanya menata: semua angka sudah dihitung buildInvoiceHtml di AdminDashboard.jsx.
   Dipakai cetak, PDF, pratinjau, dan gambar WhatsApp, jadi hasilnya selalu sama. Versi Word dan Excel ada di fakturOffice.js. */
import { DOC_BRAND, terbilangRupiah } from "./docTheme";
import { fontInter } from "./fontDok";

export const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
export const patah = (s) => esc(s).replace(/([_/])/g, "$1<wbr>");          // nomor PO panjang patah di garis miring / garis bawah
export const uang = (n) => (Number(n) || 0).toLocaleString("id-ID") + ",00";
export const tgl = (iso) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || "")); return m ? `${m[3]}-${m[2]}-${m[1]}` : "-"; };
const POLOS = "Jasa Pengiriman";

export const poBaris = (l) => String(l.customer_po_number ?? l.po ?? "").trim();
export const adaPo = (lines) => lines.some(poBaris);   // tanpa PO: kolom No. PO tidak dicetak, jadi Keterangan cukup satu baris
/* Kolom Keterangan seragam: semua muat satu baris = satu baris. Kalau ada satu saja yang tidak muat, SEMUA dipecah di tempat yang sama:
   atas nama unit, bawah nomor rangka + rute. Teks tanpa rangka / rute, atau yang sudah berbaris-baris, dibiarkan. */
const RE_RANGKA = /\s(?=(?=[A-Z0-9]*[A-Z])(?:[A-Z]*\d){4}[A-Z0-9]*\b)(?=[A-Z0-9]{10,20}\b)/i;
export function pecahKet(s) {
  const t = String(s || ""); if (/<br/i.test(t)) return t;
  const p = t.indexOf(" | "); if (p > 0) return `${t.slice(0, p)}<br>${t.slice(p + 3)}`;
  const m = RE_RANGKA.exec(t); if (m && m.index > 0) return `${t.slice(0, m.index)}<br>${t.slice(m.index + 1)}`;
  const r = t.lastIndexOf(" ("); return r > 0 ? `${t.slice(0, r)}<br>${t.slice(r + 1)}` : t;
}
// taksiran lebar teks Inter (em), sedikit dilebihkan supaya tidak ada yang meleset jadi dua baris sendirian
const lebarEm = (s) => Array.from(String(s).replace(/<[^>]*>/g, "").replace(/&[a-z#0-9]+;/gi, "&")).reduce((a, c) => a + (c === " " ? 0.29 : /[MW]/.test(c) ? 0.9 : /[A-Z]/.test(c) ? 0.7 : /[0-9]/.test(c) ? 0.66 : /[ijl.,:;|()'I]/.test(c) ? 0.35 : 0.6), 0);
export function ketSeragam({ lines, ket }, lebarPx, fontPx) {
  const panjang = lines.some((l) => ket(l.ket).split(/<br\s*\/?>/i).some((b) => lebarEm(b) * fontPx > lebarPx));
  return panjang ? (s) => pecahKet(ket(s)) : ket;
}
/* Kerapatan 0 (lega) sampai 3 (paling rapat). 10 unit + riwayat pembayaran harus muat 1 halaman A4. */
export const kerapatan = (n, bayar, asuransi) => (n >= 13 || (n >= 8 && bayar && asuransi) ? 3 : n >= 6 || (bayar && n >= 4) ? 2 : n >= 4 || bayar ? 1 : 0);
/* No. PO di header: kalau banyak dan semuanya sudah tercetak per baris di tabel, cukup jumlahnya. PO yang tidak ada di tabel tetap ditulis lengkap. */
export function poHeader(noPo, lines) {
  const a = [...new Set(String(noPo || "").split(/\s*[,;\n]\s*/).filter(Boolean))], ada = new Set(lines.map(poBaris));
  return a.length > 2 && a.every((p) => ada.has(p)) ? `${a.length} PO, lihat tabel` : String(noPo || "").trim();
}

/* ── Dipakai bersama faktur dan kwitansi (kwitansiHtml.js), supaya kop, gaya, dan tanda tangannya selalu sama ── */
export function cssDokumen(lv, opt) {
  const pilih = (...a) => a[lv];
  return `${fontInter()}
*{margin:0;padding:0;box-sizing:border-box}
html{-webkit-print-color-adjust:exact;print-color-adjust:exact;-webkit-text-size-adjust:100%}
body{font:400 13px/1.45 "Inter Dok","Segoe UI",Arial,sans-serif;color:#18212f;background:#fff;font-variant-numeric:tabular-nums;text-rendering:geometricPrecision;-webkit-font-smoothing:antialiased}
.doc-sheet{max-width:190mm;margin:0 auto;background:#fff}
.dua{display:grid;grid-template-columns:1.12fr 1fr;column-gap:28px}
.br{display:flex;gap:14px;align-items:center}.br img{width:70px;height:70px;object-fit:contain;flex-shrink:0}
.pt{font-size:18px;font-weight:700;color:#0f2a5c;line-height:1.2}.tg{font-size:13px;font-weight:600;color:#0b6f80;margin-top:3px}
h1{font-size:23px;font-weight:700;color:#0f2a5c;line-height:1.15;margin-bottom:6px}.al{font-size:12px;line-height:1.5;color:#46536a}
.gr{height:3px;background:linear-gradient(90deg,#0f8b9b,#0f6cbd 55%,#5b3fbf);margin:${pilih(16, 13, 11, 9)}px 0 ${pilih(18, 14, 11, 9)}px}
.lb{font-size:11.5px;font-weight:700;color:#0b6f80;margin-bottom:4px}.nm{font-size:18px;font-weight:700;color:#0f2a5c;line-height:1.25;overflow-wrap:anywhere}
.mt{width:100%;border-collapse:collapse;font-size:12.5px}.mt td{padding:${pilih(4, 3, 2.5, 2)}px 0;border-bottom:1px solid #e3e8ef;vertical-align:top}.mt tr:last-child td{border-bottom:0}.mt td:first-child{color:#46536a;white-space:nowrap;padding-right:16px}.mt td.kc{font-size:10px;line-height:1.25}.mt td:last-child{text-align:right;font-weight:700;overflow-wrap:anywhere}
.it{width:100%;border-collapse:collapse;table-layout:fixed;margin-top:${pilih(20, 14, 11, 9)}px}.it thead{display:table-header-group}.it tr{break-inside:avoid;page-break-inside:avoid}
.it th{background:#0f2a5c;color:#fff;font-size:${pilih(12, 11.5, 11, 10.5)}px;font-weight:700;line-height:1.25;text-align:left;vertical-align:middle;padding:${pilih(10, 8, 6, 5)}px 8px}
.it td{font-size:${pilih(12.5, 12, 10.5, 10)}px;line-height:${pilih(1.35, 1.3, 1.2, 1.2)};padding:${pilih(12, 8, 4, 3)}px 8px;border-bottom:1px dashed #b8c2d0;vertical-align:top;overflow-wrap:anywhere}
.it tbody tr:last-child td{border-bottom:1.5px solid #0f2a5c}.it .c{text-align:center;padding-left:3px;padding-right:3px}.it .r{text-align:right}.it td.r{white-space:nowrap;overflow-wrap:normal}.it .k{font-weight:700}.it .kc{font-size:${lv > 1 ? 9 : 10}px;color:#46536a;white-space:normal;margin-top:2px}.it .rk{white-space:nowrap}
.sm{display:grid;grid-template-columns:1fr 316px;column-gap:28px;margin-top:${pilih(16, 12, 9, 7)}px;break-inside:avoid;page-break-inside:avoid}
.ct{font-size:${pilih(12.5, 12, 11.5, 11)}px;line-height:1.5}.ct>div{margin-bottom:${pilih(6, 4, 3, 2)}px}.ct ul{margin:1px 0 0;padding-left:17px}.ct i{color:#2b3648}
.rw{display:flex;justify-content:space-between;gap:12px;padding:${pilih(5, 4, 3, 2)}px 0;font-size:${pilih(13, 12.5, 12, 11.5)}px}.rw span:first-child{color:#46536a}.rw span:last-child{font-weight:600;white-space:nowrap}
.rw.tt{border-top:2px solid #0f2a5c;margin-top:6px;padding-top:${pilih(9, 8, 6, 5)}px;font-size:${pilih(17, 16.5, 16, 15)}px}.rw.tt span{color:#0f2a5c;font-weight:700}
.rw.ss{border-top:1px solid #b8c2d0;margin-top:3px;padding-top:7px;font-size:15px}.rw.ss span{color:#b42318;font-weight:700}.rw.ss.ok span{color:#0b6b43}
h2{font-size:13px;font-weight:700;color:#0f2a5c;margin-top:${pilih(16, 13, 10, 8)}px;break-after:avoid;page-break-after:avoid}h2+.it{margin-top:6px}
.bw{display:grid;grid-template-columns:1fr 250px;column-gap:28px;align-items:end;margin-top:${pilih(26, 16, 11, 8)}px;break-inside:avoid;page-break-inside:avoid}
.bk{align-self:start;display:flex;align-items:center;gap:14px;border-left:4px solid #0b6f80;background:#f3f8fb;padding:${pilih(14, 12, 10, 8)}px 16px;break-inside:avoid;page-break-inside:avoid}
.bk img{height:32px;width:auto;flex-shrink:0}.bk .bn{font-size:22px;font-weight:700;color:#0b4f9e;line-height:1}.bk .no{font-size:17px;font-weight:700;color:#0f2a5c;line-height:1.25}.bk .an{font-size:11.5px;color:#2b3648;margin-top:2px}
.td{text-align:center;break-inside:avoid;page-break-inside:avoid}.td .hk{font-size:12.5px}.td .sp{height:${pilih(118, 104, 88, 76)}px;margin:6px 0;display:flex;align-items:center;justify-content:center}.td .sp img{max-width:246px;max-height:100%;object-fit:contain}
.td .p{font-size:13px;font-weight:700}.td .o{font-size:13px;font-weight:600;margin-top:1px}.td .j{font-size:12px;color:#46536a;margin-top:1px}
.ft{display:grid;grid-template-columns:1fr auto 1fr;gap:12px;border-top:1px solid #b8c2d0;margin-top:${pilih(26, 16, 11, 8)}px;padding-top:7px;font-size:11px;color:#46536a}.ft span:last-child{text-align:right}
.pv-bar{position:sticky;top:0;z-index:5;display:flex;justify-content:space-between;align-items:center;gap:10px;padding:8px 14px;margin-bottom:20px;background:#0f2a5c;color:#fff;font-size:13px;font-weight:600}.pv-bar button{font:inherit;font-weight:700;min-height:38px;padding:0 14px;border:0;border-radius:6px;background:#fff;color:#0f2a5c;cursor:pointer}
@page{size:A4 portrait;margin:10mm}@media print{.pv-bar{display:none}}
${opt.forImage ? ".doc-sheet{max-width:none;width:766px;padding:24px}" : "@media screen{body{padding:0 0 24px}.doc-sheet{padding:0 4px}}"}`;
}
// Cetak: kalau sedikit melebihi 1 halaman A4, kecilkan (paling kecil 70%). Faktur yang memang panjang mengalir ke halaman berikutnya.
export const skripCetak = (opt) => (opt.forImage ? "" : `<script>
function aalFit(){try{var c=document.querySelector('.doc-sheet');c.style.zoom='1';var os=c.getAttribute('style');c.style.width='190mm';c.style.maxWidth='none';c.style.padding='0';var h=c.scrollHeight;c.setAttribute('style',os);
var z=(277*96/25.4-10)/h;if(z<1&&z>=0.7)c.style.zoom=String(Math.floor(z*100)/100)}catch(e){}}
window.addEventListener('beforeprint',aalFit);
${opt.preview ? "" : `window.addEventListener('load',function(){Promise.race([(document.fonts&&document.fonts.ready)||Promise.resolve(),new Promise(function(r){setTimeout(r,1500)})]).then(function(){aalFit();window.print()})});`}
<\/script>`);
export const kopDokumen = (judul) => `<div class="dua"><div class="br"><img src="/logo.png" alt="Logo"><div><div class="pt">${esc(DOC_BRAND.name)}</div><div class="tg">${esc(DOC_BRAND.tagline)}</div></div></div>
<div><h1>${judul}</h1><div class="al">${esc(DOC_BRAND.address)}<br>Telp: ${esc(DOC_BRAND.phone)}<br>NPWP: ${esc(DOC_BRAND.npwp)}</div></div></div>
<div class="gr"></div>`;
export const tandaTangan = (extra, stempel) => `<div class="td"><div class="hk">Hormat Kami,</div><div class="sp">${stempel ? `<img src="${stempel}" alt="Stempel dan tanda tangan">` : ""}</div><div class="p">PT. Alyssa Auto Logistik</div>${extra.ttdNama ? `<div class="o">( ${esc(extra.ttdNama)} )</div>` : ""}${extra.ttdJabatan ? `<div class="j">${esc(extra.ttdJabatan)}</div>` : ""}</div>`;
export const kakiDokumen = (nomor) => `<div class="ft"><span>${esc(nomor)}</span><span>${esc(DOC_BRAND.tagline)}</span><span>PT Alyssa Auto Logistik</span></div>`;

export function fakturHtml(d) {
  const { lines, noInvoice, extra, withTax, termasuk, subtotal, dpp, ppn, pph23, premi, premiOf, insRate, insBase, total, pays, diterima, sisa, stempel, bank, pesan, noPo, opt } = d;
  const n = lines.length, bayar = pays.length > 0, asuransi = lines.some((l) => premiOf(l) > 0);
  const lv = kerapatan(n, bayar, asuransi);
  const po = adaPo(lines), kol = (asuransi ? [28, lv > 1 ? 98 : 88, 0, 32, 96, 100, 96] : lv > 1 ? [32, 150, 0, 36, 118, 108] : po ? [32, 112, 0, 40, 134, 120] : [32, 112, 0, 36, 128, 108]).filter((_, i) => po || i !== 1);
  const ket = ketSeragam(d, 718 - kol.reduce((a, b) => a + b, 0) - 16, [12.5, 12, 10.5, 10][lv]);   // 718 px = 190 mm
  // nama baris selain "Jasa Pengiriman" (mis. biaya tambahan) ikut di Keterangan supaya tidak hilang
  const isiKet = (l) => { const k = ket(l.ket), nm = String(l.nama || "").trim(), khusus = nm && nm !== POLOS && !String(l.ket || "").includes(nm); return khusus ? `<b>${esc(nm)}</b>${k ? `<br>${k}` : ""}` : k || esc(nm || POLOS); };
  const baris = (k, v, c = "") => `<div class="rw ${c}"><span>${k}</span><span>${v}</span></div>`;
  const rp = (v) => `Rp ${uang(v)}`;
  const kolom = (a) => `<colgroup>${a.map((w) => (w ? `<col style="width:${w}px">` : "<col>")).join("")}</colgroup>`;
  const poAtas = poHeader(noPo, lines), poTeks = patah(poAtas) || "-";
  const css = cssDokumen(lv, opt), skrip = skripCetak(opt);
  return `<!DOCTYPE html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=${opt.forImage ? 766 : 756}"><title>${esc(noInvoice)}</title><style>${css}</style></head><body>
${opt.preview ? `<div class="pv-bar"><span>Pratinjau. Nomor faktur diberikan saat dicetak.</span><button onclick="window.print()">Cetak / Simpan PDF</button></div>` : ""}
<div class="doc-sheet">
${kopDokumen("FAKTUR / INVOICE")}
<div class="dua"><div><div class="lb">DITAGIHKAN KEPADA</div><div class="nm">${esc(extra.customer_nama) || "-"}</div></div>
<table class="mt"><tr><td>Faktur #</td><td>${esc(noInvoice)}</td></tr><tr><td>Tanggal</td><td>${tgl(d.tanggal)}</td></tr><tr><td>Jatuh Tempo</td><td>${tgl(extra.jatuhTempo)}</td></tr><tr><td>No. PO Customer</td><td${poAtas.length > 60 ? ` class="kc"` : ""}>${poTeks}</td></tr></table></div>
<table class="it">${kolom(kol)}<thead><tr><th class="c">No</th>${po ? "<th>No. PO</th>" : ""}<th>Keterangan</th><th class="c">Qty</th><th class="r">Harga Satuan (Rp)</th>${asuransi ? `<th class="r">Premi Asuransi (Rp)</th>` : ""}<th class="r">Jumlah (Rp)</th></tr></thead><tbody>
${lines.map((l, i) => `<tr><td class="c">${i + 1}</td>${po ? `<td>${patah(poBaris(l)) || "-"}</td>` : ""}<td>${isiKet(l)}</td><td class="c">${l.qty || 1}</td><td class="r">${uang(l.harga)}</td>${asuransi ? `<td class="r">${premiOf(l) > 0 ? `${uang(premiOf(l))}<div class="kc">Pertanggungan ${uang(l.ins_nilai)}</div>` : "-"}</td>` : ""}<td class="r k">${uang((l.harga || 0) * (l.qty || 1))}</td></tr>`).join("")}
</tbody></table>
<div class="sm"><div class="ct">
${pesan.length ? `<div><b>Pesan:</b><ul>${pesan.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>` : ""}
${extra.tipe === "asuransi" ? `<div><b>Jenis:</b> Reimburse asuransi${withTax ? "" : ", tidak dikenakan PPN"}.</div>` : `<div><b>Jumlah Unit:</b> ${lines.filter((l) => !l.tambahan).length}</div>`}
${premi > 0 ? `<div><b>Asuransi:</b> premi ${insRate}% dari nilai pertanggungan ${rp(insBase)}, tidak dikenakan PPN.</div>` : ""}
<div><b>Terbilang${bayar ? " (Sisa)" : ""}:</b> <i>${terbilangRupiah(bayar ? Math.abs(sisa) : total)}</i></div></div>
<div>${baris(termasuk ? "DPP (Dasar Pengenaan Pajak)" : premi > 0 ? "Ongkos Pengiriman" : "Subtotal", rp(termasuk ? dpp : subtotal))}
${baris(`PPN Logistik (1,1%)${termasuk ? ", termasuk" : ""}`, withTax ? rp(ppn) : "-")}
${extra.withPph23 ? baris("Potongan PPh 23 (2%)", `- ${rp(pph23)}`) : ""}${premi > 0 ? baris(`Premi Asuransi (${insRate}%)`, rp(premi)) : ""}
${baris("Total Tagihan", rp(total), "tt")}
${bayar ? baris("Pembayaran Diterima", `- ${rp(diterima)}`) + baris(sisa < 0 ? "Kelebihan Bayar" : sisa === 0 ? "Sisa Tagihan (LUNAS)" : "Sisa Tagihan", rp(Math.abs(sisa)), sisa > 0 ? "ss" : "ss ok") : ""}</div></div>
${bayar ? `<h2>Riwayat Pembayaran</h2><table class="it">${kolom([32, 96, 130, 0, 124])}<thead><tr><th class="c">No</th><th>Tanggal</th><th>Metode</th><th>Keterangan</th><th class="r">Jumlah (Rp)</th></tr></thead><tbody>
${pays.map((p, i) => `<tr><td class="c">${i + 1}</td><td>${tgl(p.tanggal)}</td><td>${esc(p.metode) || "-"}</td><td>${esc(p.catatan) || "-"}</td><td class="r">${uang(p.amount)}</td></tr>`).join("")}
<tr><td></td><td colspan="3" class="k">Total Diterima</td><td class="r k">${uang(diterima)}</td></tr></tbody></table>` : ""}
<div class="bw"><div class="bk">${bank.logo ? `<img src="${bank.logo}" alt="${esc(bank.name)}">` : `<div class="bn">${esc(bank.name)}</div>`}<div><div class="no">${esc(bank.norek)}</div><div class="an">Cabang ${esc(bank.cabang)} &middot; a.n. ${esc(bank.an)}</div></div></div>
${tandaTangan(extra, stempel)}</div>
${kakiDokumen(noInvoice)}
</div>${skrip}</body></html>`;
}
