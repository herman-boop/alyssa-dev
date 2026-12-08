/* eslint-disable */
/* DANA & MUTASI — cetak A4: Formulir Pengajuan Dana (per pengajuan) dan Laporan Mutasi Dana (per periode).
   Tanda tangan HANYA 2 kolom: Diajukan oleh (pengaju) dan Disetujui oleh (penyetuju/ACC). Presentasi saja. */
import { DOC_BRAND, DOC_BASE_CSS, docHeader, docFooter } from "./docTheme";

const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const rp = (n) => (Number(n) < 0 ? "-" : "") + "Rp " + Math.abs(Number(n) || 0).toLocaleString("id-ID");
const fTgl = (s) => { if (!s) return "-"; const [y, m, d] = String(s).slice(0, 10).split("-"); return y && m && d ? `${d}/${m}/${y}` : s; };
const fWaktu = (iso) => { if (!iso) return ""; try { return new Date(iso).toLocaleString("id-ID", { timeZone: "Asia/Jakarta", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) + " WIB"; } catch { return ""; } };
export const STATUS_LABEL = { diajukan: "Menunggu ACC", disetujui: "Disetujui — belum ditransfer", ditransfer: "Sudah ditransfer", ditolak: "Ditolak", dibatalkan: "Dibatalkan" };

const CSS = `${DOC_BASE_CSS}
  body { font-size: 11px; }
  .doc-sheet { padding: 0; max-width: 210mm; }
  .meta { border-collapse:collapse; font-size:11px; margin:6px 0 12px; width:100%; }
  .meta td { padding:4px 0; vertical-align:top; } .meta td:first-child { color:${DOC_BRAND.muted}; width:150px; } .meta td:last-child { font-weight:700; }
  .sec { margin:16px 0 7px; padding-bottom:4px; border-bottom:1px solid #c3ccd8; break-after:avoid; }
  .sec .txt { font-size:10px; font-weight:800; letter-spacing:1.2px; text-transform:uppercase; color:${DOC_BRAND.ink}; }
  table.t { width:100%; border-collapse:collapse; }
  table.t th { text-align:left; font-size:8px; text-transform:uppercase; letter-spacing:.4px; color:#475569; font-weight:700; padding:4px 7px; border-bottom:1px solid #94a3b8; }
  table.t td { padding:4px 7px; font-size:9.5px; border-bottom:1px solid ${DOC_BRAND.line}; vertical-align:top; }
  table.t .r { text-align:right; white-space:nowrap; } table.t .c { text-align:center; }
  table.t tfoot td { border-top:1.5px solid ${DOC_BRAND.ink}; border-bottom:none; font-weight:800; }
  .big { font-size:20px; font-weight:900; margin:4px 0 2px; }
  .box { border:1px solid #c3ccd8; border-radius:6px; padding:10px 12px; margin:8px 0; }
  .sign { display:flex; justify-content:space-between; gap:40px; margin-top:34px; break-inside:avoid; page-break-inside:avoid; }
  .sign .col { flex:1; text-align:center; }
  .sign .role { font-size:10px; font-weight:700; text-transform:uppercase; letter-spacing:.6px; color:#475569; }
  .sign .space { height:70px; border-bottom:1px solid #0f172a; margin:6px 24px 6px; display:flex; align-items:flex-end; justify-content:center; }
  .sign .stamp { font-size:9px; font-weight:800; color:#0f7a4d; padding-bottom:4px; }
  .sign .nm { font-size:11px; font-weight:800; } .sign .tg { font-size:9px; color:#475569; margin-top:2px; }
  .note { font-size:8.5px; color:#475569; line-height:1.6; margin-top:14px; }
  @page { size:A4 portrait; margin:8mm; } @media print { @page { size:A4 portrait; margin:8mm; } }`;

function tandaTangan(pengaju, penyetuju, r) {
  const acc = r && r.acc_at && r.status !== "ditolak" && r.status !== "dibatalkan";
  return `<div class="sign">
    <div class="col"><div class="role">Diajukan oleh</div><div class="space"></div><div class="nm">${esc(pengaju)}</div><div class="tg">${r ? esc(fWaktu(r.diajukan_at)) : "Tanggal: ______________"}</div></div>
    <div class="col"><div class="role">Disetujui oleh (ACC)</div><div class="space">${acc ? `<span class="stamp">✔ DISETUJUI</span>` : ""}</div><div class="nm">${esc(penyetuju)}</div><div class="tg">${acc ? esc(fWaktu(r.acc_at)) : "Tanggal: ______________"}</div></div>
  </div>`;
}

function wrap(title, noDoc, body) {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(noDoc)}</title><style>${CSS}</style></head><body>
  <div class="doc-sheet">${docHeader({ docTitle: title })}${body}${docFooter({ docNo: noDoc })}</div>
  <script>window.onload=()=>window.print()<\/script></body></html>`;
}

export function danaPengajuanHtml(r, pengaju = "Ulpah", penyetuju = "Hermansyah") {
  const t = r.transfer;
  const body = `
    <table class="meta">
      <tr><td>No. Dokumen</td><td>${esc(r.no_dokumen)}</td></tr>
      <tr><td>Tanggal Pengajuan</td><td>${fTgl(r.tanggal)}</td></tr>
      <tr><td>Status</td><td>${esc(STATUS_LABEL[r.status] || r.status)}</td></tr>
    </table>
    <div class="sec"><span class="txt">Rincian Pemindahan Dana</span></div>
    <div class="box">
      <table class="meta" style="margin:0">
        <tr><td>Dari rekening</td><td>${esc(r.from_nama)}</td></tr>
        <tr><td>Ke rekening</td><td>${esc(r.to_nama)}</td></tr>
        <tr><td>Nominal</td><td><div class="big">${rp(r.amount)}</div></td></tr>
        <tr><td>Keperluan</td><td>${esc(r.keperluan)}</td></tr>
        ${t ? `<tr><td>Ditransfer pada</td><td>${fTgl(t.tanggal)}${t.biaya_admin ? ` · biaya admin ${rp(t.biaya_admin)}` : ""}</td></tr>` : ""}
        ${r.ditolak_alasan ? `<tr><td>Alasan ditolak</td><td>${esc(r.ditolak_alasan)}</td></tr>` : ""}
        ${r.batal_alasan ? `<tr><td>Alasan dibatalkan</td><td>${esc(r.batal_alasan)}</td></tr>` : ""}
      </table>
    </div>
    ${tandaTangan(pengaju, penyetuju, r)}
    <div class="note"><b>Catatan:</b> Saldo rekening baru berpindah di sistem setelah transfer dikonfirmasi. Pengajuan yang sudah dibuat tidak dapat diubah nominalnya; bila salah, batalkan lalu buat pengajuan baru.</div>`;
  return wrap("PENGAJUAN DANA", `Pengajuan Dana ${r.no_dokumen}`, body);
}

export function danaLaporanHtml(lap) {
  const rg = lap.ringkas || {};
  const per = (rg.per_tujuan || []).map((x) => `<tr><td>${esc(x.dari)}</td><td>${esc(x.ke)}</td><td class="r">${rp(x.total)}</td></tr>`).join("");
  const akun = (lap.akun || []).map((a) => `<tr><td>${esc(a.nama)}</td><td class="r">${rp(a.saldo_awal)}</td><td class="r"><b>${rp(a.saldo_akhir)}</b></td></tr>`).join("");
  const nmAkun = Object.fromEntries((lap.akun || []).map((a) => [a.id, a.nama]));
  const inv = (lap.investor || []).map((t, i) => `<tr><td class="c">${i + 1}</td><td>${fTgl(t.tanggal)}</td><td>${esc((t.ref && t.ref.investor) || t.keterangan || "-")}</td><td>${esc(nmAkun[t.account_id] || "")}</td><td class="r">${rp(t.amount)}</td></tr>`).join("");
  const pg = (lap.pengajuan || []).map((r, i) => `<tr><td class="c">${i + 1}</td><td>${esc(r.no_dokumen)}</td><td>${fTgl(r.tanggal)}</td><td>${esc(r.from_nama)} → ${esc(r.to_nama)}<div style="font-size:8px;color:#475569">${esc(r.keperluan)}</div></td><td class="r">${rp(r.amount)}</td><td>${esc(STATUS_LABEL[r.status] || r.status)}</td></tr>`).join("");
  const p = lap.periode || {};
  const body = `
    <table class="meta">
      <tr><td>Periode</td><td>${p.dari || p.date_from ? fTgl(p.dari || p.date_from) : "Awal"} s/d ${p.sampai || p.date_to ? fTgl(p.sampai || p.date_to) : "Sekarang"}</td></tr>
      <tr><td>Dana investor masuk</td><td>${rp(rg.investor_masuk)}</td></tr>
      <tr><td>Dana ditransfer antar rekening</td><td>${rp(rg.ditransfer)}${rg.biaya_admin ? ` · biaya admin ${rp(rg.biaya_admin)}` : ""}</td></tr>
      ${rg.imbal_dibayar ? `<tr><td>Imbal hasil investor dibayar</td><td>${rp(rg.imbal_dibayar)}</td></tr>` : ""}
      ${rg.pokok_dikembalikan ? `<tr><td>Pokok investor dikembalikan</td><td>${rp(rg.pokok_dikembalikan)}</td></tr>` : ""}
      <tr><td>Disetujui, belum ditransfer</td><td>${rp(rg.disetujui_belum_transfer)}</td></tr>
      <tr><td>Menunggu ACC</td><td>${rp(rg.menunggu_acc)}</td></tr>
    </table>
    <div class="sec"><span class="txt">Saldo Rekening</span></div>
    <table class="t"><thead><tr><th>Rekening</th><th class="r">Saldo Awal</th><th class="r">Saldo Akhir</th></tr></thead><tbody>${akun || `<tr><td colspan="3" class="c">-</td></tr>`}</tbody></table>
    <div class="sec"><span class="txt">Dana Investor Masuk</span></div>
    <table class="t"><thead><tr><th class="c" style="width:26px">No</th><th>Tanggal</th><th>Investor</th><th>Rekening</th><th class="r">Nominal</th></tr></thead><tbody>${inv || `<tr><td colspan="5" class="c" style="color:#64748b">Tidak ada.</td></tr>`}</tbody>
      <tfoot><tr><td colspan="4" class="r">TOTAL</td><td class="r">${rp(rg.investor_masuk)}</td></tr></tfoot></table>
    <div class="sec"><span class="txt">Pemindahan Dana Antar Rekening (sudah ditransfer)</span></div>
    <table class="t"><thead><tr><th>Dari</th><th>Ke</th><th class="r">Total</th></tr></thead><tbody>${per || `<tr><td colspan="3" class="c" style="color:#64748b">Tidak ada.</td></tr>`}</tbody></table>
    <div class="sec"><span class="txt">Daftar Pengajuan</span></div>
    <table class="t"><thead><tr><th class="c" style="width:26px">No</th><th>No. Dokumen</th><th>Tanggal</th><th>Rincian</th><th class="r">Nominal</th><th>Status</th></tr></thead><tbody>${pg || `<tr><td colspan="6" class="c" style="color:#64748b">Tidak ada.</td></tr>`}</tbody></table>
    ${tandaTangan(lap.pengaju || "Ulpah", lap.penyetuju || "Hermansyah", null)}
    <div class="note"><b>Catatan:</b> Dana investor dicatat sebagai mutasi masuk Kas &amp; Bank, bukan pendapatan. Saldo berpindah hanya setelah transfer dikonfirmasi.</div>`;
  return wrap("LAPORAN MUTASI DANA", `Laporan Mutasi Dana ${p.dari || p.date_from || ""}–${p.sampai || p.date_to || ""}`, body);
}

const buka = (html) => { const w = window.open("", "aal_print"); if (!w) return; w.document.write(html); w.document.close(); };
export const printDanaPengajuan = (r, pengaju, penyetuju) => r && buka(danaPengajuanHtml(r, pengaju, penyetuju));
export const printDanaLaporan = (lap) => lap && buka(danaLaporanHtml(lap));
