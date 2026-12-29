/* Tampilan KWITANSI (A4 portrait, 1 halaman), satu gaya dengan faktur. Hanya menata: angka dihitung buildKwitansiHtml di AdminDashboard.jsx. */
import { terbilangRupiah } from "./docTheme";
import { cssDokumen, esc, kakiDokumen, kopDokumen, patah, skripCetak, tandaTangan, tgl, uang } from "./fakturHtml";

export function kwitansiHtml(d) {
  const { kwNo, pay, customer, noInv, poPel, untuk, keterangan, amount, total, cum, sisa, rinci, tt, meta, stempel, opt } = d;
  const rp = (v) => `Rp ${uang(v)}`, baris = (k, v, c = "") => `<div class="rw ${c}"><span>${k}</span><span>${v}</span></div>`;
  const css = `${cssDokumen(0, opt)}
.kw{width:100%;border-collapse:collapse;margin-top:18px;border-top:1.5px solid #0f2a5c}.kw td{padding:9px 0;border-bottom:1px dashed #b8c2d0;vertical-align:top;line-height:1.4}.kw td:first-child{width:170px;color:#46536a;padding-right:16px}.kw td:last-child{font-weight:600;overflow-wrap:anywhere}.kw i{color:#2b3648}
.jt{display:flex;justify-content:space-between;align-items:center;gap:16px;background:#0f2a5c;color:#fff;padding:13px 16px;margin-top:18px;break-inside:avoid}.jt span:first-child{font-size:14px;font-weight:600}.jt span:last-child{font-size:23px;font-weight:700;white-space:nowrap}
.rk{display:grid;grid-template-columns:1fr 1fr;column-gap:28px;margin-top:16px;break-inside:avoid}.rk h2{margin:0 0 4px;padding-bottom:5px;border-bottom:1.5px solid #0f2a5c}.rk.satu>div:first-child{grid-column:2}
.rw.jm{border-top:1px solid #b8c2d0;margin-top:3px;padding-top:7px}.rw.jm span{font-weight:700;color:#0f2a5c}
.st{display:inline-block;margin-top:8px;padding:3px 10px;border:1.5px solid #b42318;border-radius:4px;color:#b42318;font-size:12px;font-weight:700}.st.ok{border-color:#0b6b43;color:#0b6b43}
.nt{font-size:12px;line-height:1.5;color:#46536a}.mr{display:inline-flex;flex-direction:column;justify-content:center;width:118px;height:78px;margin-top:14px;border:1.5px dashed #7f8a9a;text-align:center;font-size:10.5px;line-height:1.4;color:#46536a}`;
  const persen = (n) => (n * 100).toLocaleString("id-ID", { maximumFractionDigits: 2 });
  const rincian = !rinci ? "" : `<div><h2>Rincian pembayaran ini${rinci.pecahan ? ` (${persen(rinci.rt)}% dari total tagihan)` : ""}</h2>
${baris("Jasa pengiriman (DPP)", rp(rinci.kJasa))}${tt.ppn > 0 ? baris("PPN Logistik (1,1%)", rp(rinci.kPpn)) : ""}${tt.pph > 0 ? baris("Potongan PPh 23 (2%)", `- ${rp(rinci.kPph)}`) : ""}
${rinci.kPremi > 0 ? baris("Subtotal jasa (dasar faktur pajak)", rp(rinci.kJasa + rinci.kPpn - rinci.kPph), "jm") + baris("Premi asuransi (tanpa PPN, di luar faktur pajak)", rp(rinci.kPremi)) : ""}
${rinci.kLebih > 0 ? baris("Kelebihan pembayaran", rp(rinci.kLebih)) : ""}${baris("Jumlah diterima", rp(amount), "jm")}</div>`;
  return `<!DOCTYPE html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=${opt.forImage ? 766 : 756}"><title>${esc(kwNo)}</title><style>${css}</style></head><body>
<div class="doc-sheet">
${kopDokumen("KWITANSI")}
<div class="dua"><div><div class="lb">TELAH TERIMA DARI</div><div class="nm">${esc(customer) || "-"}</div></div>
<table class="mt"><tr><td>Kwitansi #</td><td>${esc(kwNo)}</td></tr><tr><td>Tanggal</td><td>${tgl(pay.tanggal)}</td></tr><tr><td>Faktur #</td><td>${esc(noInv)}</td></tr><tr><td>No. PO Customer</td><td${poPel.length > 60 ? ` class="kc"` : ""}>${patah(poPel) || "-"}</td></tr></table></div>
<table class="kw"><tr><td>Uang sejumlah</td><td><i>${terbilangRupiah(amount)}</i></td></tr><tr><td>Untuk pembayaran</td><td>${patah(untuk)}</td></tr><tr><td>Metode pembayaran</td><td>${esc(pay.metode) || "-"}</td></tr>${keterangan ? `<tr><td>Keterangan</td><td>${patah(keterangan)}</td></tr>` : ""}</table>
<div class="jt"><span>Jumlah Diterima</span><span>${rp(amount)}</span></div>
<div class="rk${rinci ? "" : " satu"}">${rincian}<div><h2>Posisi tagihan</h2>
${baris("Total Tagihan Faktur", rp(total))}${baris("Total Diterima (sampai kwitansi ini)", rp(cum))}${baris(sisa < 0 ? "Kelebihan Bayar" : "Sisa Tagihan", rp(Math.abs(sisa)), sisa > 0 ? "ss" : "ss ok")}</div></div>
<div class="bw"><div style="align-self:start"><div class="nt">Kwitansi ini merupakan bukti penerimaan pembayaran atas faktur tersebut di atas.</div><div class="st${sisa <= 0 ? " ok" : ""}">${sisa <= 0 ? "LUNAS" : "PEMBAYARAN SEBAGIAN"}</div>
${amount > 5000000 && !stempel && !opt.polos ? `<div><div class="mr"><b>Meterai Rp10.000</b><span>(nominal di atas Rp5 juta)</span></div></div>` : ""}</div>
${tandaTangan(meta, stempel)}</div>
${kakiDokumen(kwNo)}
</div>${skripCetak(opt)}</body></html>`;
}
