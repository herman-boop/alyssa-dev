/* eslint-disable */
/* RINGKASAN KOMPENSASI — cetak A4 sisi-browser, format SAMA dengan Ringkasan Selisih Harga (selisihReport.js):
   kop, blok pihak + No. Dokumen, "Rincian Tagihan (per No. Invoice)" dengan subtotal per tagihan, riwayat pembayaran, posisi akhir.
   Presentasi saja: membaca data yang sudah tersimpan. */
import { DOC_BRAND, DOC_BASE_CSS, docHeader, docFooter } from "./docTheme";

const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const rp = (n) => "Rp " + (Number(n) || 0).toLocaleString("id-ID");
const fTgl = (s) => { if (!s) return "-"; const [y, m, d] = String(s).slice(0, 10).split("-"); return y && m && d ? `${d}/${m}/${y}` : s; };

export function kompensasiAutoDocNo(d) {
  const now = d ? new Date(d) : new Date();
  return `KMP/AAL/${String(now.getDate()).padStart(2, "0")}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getFullYear()).slice(2)}/${now.getFullYear()}`;
}

/* groups = [{no_invoice, catatan, legacy, items:[...]}] (sudah difilter pemanggil); payments = semua pembayaran atau null (cetak sebagian). */
export function kompensasiA4Html(rk, groups, payments, opts = {}) {
  const nama = rk.nama || "-";
  const noDoc = (opts.noDoc && String(opts.noDoc).trim()) || kompensasiAutoDocNo();
  const tgl = new Date().toLocaleDateString("id-ID", { day: "2-digit", month: "long", year: "numeric" });
  const gs = (groups || []).filter((g) => (g.items || []).length > 0 || (!g.legacy && opts.termasukKosong));
  const sumArah = (its, arah) => its.filter((i) => i.arah === arah).reduce((s, i) => s + (Number(i.nilai) || 0), 0);
  const allItems = gs.flatMap((g) => g.items || []);
  const totKita = sumArah(allItems, "kita_ke_mereka");
  const totMereka = sumArah(allItems, "mereka_ke_kita");
  const unitCount = allItems.length;

  const rowsHtml = gs.map((g) => {
    const its = g.items || [];
    const rows = its.map((it, i) => {
      const ket = it.vehicle_type || (g.legacy ? "" : it.keterangan) || "Rincian kompensasi";
      return `<tr>
      <td class="c">${i + 1}</td>
      <td><b>${esc(ket)}</b>${it.no_unit ? `<div class="rp-note">${esc(it.no_unit)}</div>` : ""}${it.catatan ? `<div class="rp-note">${esc(it.catatan)}</div>` : ""}</td>
      <td>${esc(it.asal_kota || "—")} → ${esc(it.tujuan_kota || "—")}</td>
      <td class="r">${it.arah === "kita_ke_mereka" ? `<b>${rp(it.nilai)}</b>` : "—"}</td>
      <td class="r">${it.arah === "mereka_ke_kita" ? `<b>${rp(it.nilai)}</b>` : "—"}</td></tr>`;
    }).join("");
    const k = sumArah(its, "kita_ke_mereka"), m = sumArah(its, "mereka_ke_kita");
    const nm = g.no_invoice || "(tanpa nomor)";
    return `<tr class="grp"><td colspan="5"><div class="grp-in"><span class="gname">${esc(nm)}</span><span class="gunit">${its.length} UNIT${g.catatan ? ` · ${esc(g.catatan)}` : ""}</span></div></td></tr>
      ${rows || `<tr><td colspan="5" class="c" style="color:#64748b">Belum ada unit.</td></tr>`}
      <tr class="grpsub"><td class="lbl" colspan="3">Subtotal · ${esc(nm)}</td><td class="r"><b>${rp(k)}</b></td><td class="r"><b>${rp(m)}</b></td></tr>`;
  }).join("");

  const pays = payments ? [...payments].sort((a, b) => String(a.tanggal || "").localeCompare(String(b.tanggal || ""))) : null;
  const dibKita = pays ? pays.filter((p) => p.arah === "kita_bayar_mereka").reduce((s, p) => s + (Number(p.jumlah) || 0), 0) : 0;
  const dibMereka = pays ? pays.filter((p) => p.arah === "mereka_bayar_kita").reduce((s, p) => s + (Number(p.jumlah) || 0), 0) : 0;
  const payBody = pays ? pays.map((p, i) => `<tr><td class="c">${String(i + 1).padStart(2, "0")}</td><td>${fTgl(p.tanggal)}</td>
      <td>${p.arah === "kita_bayar_mereka" ? `Alyssa Logistik → ${esc(nama)}` : `${esc(nama)} → Alyssa Logistik`}${p.catatan ? `<div class="rp-note">${esc(p.catatan)}</div>` : ""}</td>
      <td class="r"><b>${rp(p.jumlah)}</b></td></tr>`).join("") : "";

  const outKita = totKita - dibKita, outMereka = totMereka - dibMereka;
  const sisa = outKita - outMereka;      // positif = Alyssa masih wajib bayar ke supplier
  const impas = sisa === 0;
  const sisaTxt = impas ? "Impas / Lunas"
    : sisa > 0 ? `Alyssa Logistik wajib bayar ke ${esc(nama)}` : `${esc(nama)} wajib bayar ke Alyssa Logistik`;

  const posisi = `<div class="rps-sec avoid-break"><span class="txt">Posisi Akhir</span></div>
    <div class="rps-sum avoid-break">
      <div class="row"><span class="k">Kewajiban Alyssa Logistik → ${esc(nama)}</span><span class="v">${rp(totKita)}</span></div>
      <div class="row"><span class="k">Kewajiban ${esc(nama)} → Alyssa Logistik</span><span class="v">${rp(totMereka)}</span></div>
      ${pays ? `<div class="row"><span class="k">Sudah dibayar Alyssa Logistik</span><span class="v">${rp(dibKita)}</span></div>
      <div class="row"><span class="k">Sudah dibayar ${esc(nama)}</span><span class="v">${rp(dibMereka)}</span></div>` : ""}
      <div class="row sisa"><span class="k">${esc(sisaTxt)}</span><span class="v">${rp(Math.abs(sisa))}</span></div>
      <div class="badge-row"><span class="rps-pill ${impas ? "ok" : "due"}">${impas ? "Impas" : "Belum Impas"}</span></div>
    </div>`;

  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(noDoc)}</title>
  <style>
    ${DOC_BASE_CSS}
    body { font-size: 11px; }
    .doc-sheet { padding: 0; max-width: 210mm; }
    .rps-meta-row { display:flex; justify-content:space-between; gap:24px; margin-bottom:14px; }
    .rps-billto .lbl { font-size:10px; font-weight:700; text-transform:uppercase; color:${DOC_BRAND.muted}; letter-spacing:.5px; margin-bottom:4px; }
    .rps-billto .val { font-size:15px; font-weight:800; color:${DOC_BRAND.ink}; }
    .rps-meta-table { border-collapse:collapse; font-size:11px; }
    .rps-meta-table td { padding:3px 0; } .rps-meta-table td:first-child { color:${DOC_BRAND.muted}; padding-right:18px; white-space:nowrap; }
    .rps-meta-table td:last-child { font-weight:700; text-align:right; }
    .rps-sec { margin:18px 0 7px; padding-bottom:4px; border-bottom:1px solid #c3ccd8; break-after:avoid; page-break-after:avoid; }
    .rps-sec .txt { font-size:10px; font-weight:800; color:${DOC_BRAND.ink}; letter-spacing:1.2px; text-transform:uppercase; }
    table.rps { width:100%; border-collapse:collapse; margin-bottom:4px; }
    table.rps thead { display:table-header-group; }
    table.rps tbody tr, table.rps tfoot tr { break-inside:avoid; page-break-inside:avoid; }
    table.rps th { text-align:left; font-size:8px; text-transform:uppercase; letter-spacing:.4px; color:#475569; background:#fff; font-weight:700; padding:4px 7px; white-space:nowrap; border-bottom:1px solid #94a3b8; }
    table.rps th.r { text-align:right; } table.rps th.c { text-align:center; }
    table.rps td { padding:4px 7px; font-size:9.5px; line-height:1.2; border-bottom:1px solid ${DOC_BRAND.line}; vertical-align:top; }
    table.rps td.c { text-align:center; } table.rps td.r { text-align:right; white-space:nowrap; }
    .rp-note { font-size:8px; color:#475569; margin-top:1px; }
    .pill-ok { display:inline-block; font-size:8px; font-weight:700; color:#0f7a4d; background:#e7f6ee; border:1px solid #b6e2ca; border-radius:20px; padding:1px 8px; }
    table.rps tr.grp td { padding:7px 2px 4px; border-top:1px solid #c3ccd8; border-bottom:1px solid #e3e6ec; background:#fff; }
    table.rps tr.grp { break-after:avoid; page-break-after:avoid; }
    table.rps tr.grp .grp-in { display:flex; justify-content:space-between; align-items:baseline; gap:12px; }
    table.rps tr.grp .gname { font-size:10.5px; font-weight:800; letter-spacing:.4px; text-transform:uppercase; }
    table.rps tr.grp .gunit { font-size:8.5px; font-weight:700; color:#475569; letter-spacing:.5px; }
    table.rps tr.grpsub td { background:#fbfcfd; color:#334155; font-weight:700; font-size:8.5px; border-bottom:1px solid #94a3b8; }
    table.rps tr.grpsub .lbl { text-align:right; }
    table.rps tfoot .tot td { border-top:1.5px solid ${DOC_BRAND.ink}; border-bottom:none; padding:6px 7px; font-size:10px; font-weight:800; }
    .rps-bar { display:flex; justify-content:space-between; align-items:baseline; border-top:1px solid #94a3b8; padding:6px 4px 0; margin-top:2px; }
    .rps-bar .lbl { font-weight:700; font-size:9px; color:#475569; text-transform:uppercase; letter-spacing:.6px; } .rps-bar .val { font-weight:800; font-size:11px; }
    .rps-sum { width:72%; max-width:400px; margin:10px 0 0 auto; }
    .rps-sum .row { display:flex; justify-content:space-between; align-items:baseline; gap:12px; padding:4px 2px; font-size:10px; }
    .rps-sum .row .k { color:#334155; font-weight:600; font-size:9px; } .rps-sum .row .v { font-weight:700; white-space:nowrap; }
    .rps-sum .row.sisa { border-top:1px solid #94a3b8; margin-top:3px; padding-top:8px; }
    .rps-sum .row.sisa .k { font-size:10px; font-weight:800; text-transform:uppercase; letter-spacing:.5px; color:${DOC_BRAND.ink}; }
    .rps-sum .row.sisa .v { font-size:17px; font-weight:900; line-height:1.05; }
    .rps-sum .badge-row { text-align:right; margin-top:6px; }
    .rps-pill { display:inline-block; font-size:8.5px; font-weight:800; letter-spacing:.6px; border-radius:20px; padding:2px 10px; text-transform:uppercase; }
    .rps-pill.ok { color:#0f7a4d; background:#e7f6ee; border:1px solid #b6e2ca; } .rps-pill.due { color:#b45309; background:#fdf3e3; border:1px solid #f0d59b; }
    .avoid-break { break-inside:avoid; page-break-inside:avoid; }
    .rps-note { font-size:8.5px; color:#475569; line-height:1.6; margin-top:14px; }
    @page { size:A4 portrait; margin:8mm; }
    @media print { @page { size:A4 portrait; margin:8mm; } }
    @media screen and (max-width: 640px) { body { font-size: 12px; padding:8px; } table.rps td, table.rps th { font-size: 11px; } .rps-meta-row { flex-direction: column; gap:8px; } }
  </style></head><body>
  <div class="doc-sheet">
    ${docHeader({ docTitle: "RINGKASAN KOMPENSASI" })}
    <div class="rps-meta-row">
      <div class="rps-billto"><div class="lbl">Supplier</div><div class="val">${esc(nama)}</div></div>
      <table class="rps-meta-table">
        <tr><td>No. Dokumen</td><td>${esc(noDoc)}</td></tr>
        <tr><td>Tanggal</td><td>${tgl}</td></tr>
        <tr><td>Jumlah Tagihan / Unit</td><td>${gs.length} / ${unitCount}</td></tr>
      </table>
    </div>

    <div class="rps-sec"><span class="txt">Rincian Tagihan (per No. Invoice)</span></div>
    <table class="rps">
      <thead><tr><th class="c" style="width:22px">No</th><th>Unit</th><th>Asal → Tujuan</th>
        <th class="r" style="width:104px">Alyssa → Supplier</th><th class="r" style="width:104px">Supplier → Alyssa</th></tr></thead>
      <tbody>${rowsHtml || `<tr><td colspan="5" class="c" style="color:#64748b">Belum ada tagihan.</td></tr>`}</tbody>
      <tfoot><tr class="tot"><td class="r" colspan="3">TOTAL</td><td class="r">${rp(totKita)}</td><td class="r">${rp(totMereka)}</td></tr></tfoot>
    </table>

    ${pays ? `<div class="rps-sec"><span class="txt">Riwayat Pembayaran</span></div>
    <table class="rps">
      <thead><tr><th class="c" style="width:30px">No</th><th style="width:90px">Tanggal Transfer</th><th>Arah</th><th class="r" style="width:120px">Nominal</th></tr></thead>
      <tbody>${payBody || `<tr><td colspan="4" class="c" style="color:#64748b">Belum ada pembayaran.</td></tr>`}</tbody>
    </table>` : ""}

    ${posisi}
    <div class="rps-note"><b>Catatan:</b> Kompensasi = kewajiban yang saling ditanggung kedua pihak per tagihan (No. Invoice). Sisa = (Kewajiban Alyssa Logistik &minus; dibayar) &minus; (Kewajiban supplier &minus; dibayar).${pays ? "" : " Cetak sebagian rincian: pembayaran tidak ikut dihitung."} Terima kasih atas kerja sama dan kepercayaannya.</div>
    ${docFooter({ docNo: `Kompensasi ${noDoc}` })}
  </div>
  <script>window.onload=()=>window.print()<\/script>
  </body></html>`;
}

export function printKompensasiA4(rk, groups, payments, opts) {
  if (!rk) return;
  const html = kompensasiA4Html(rk, groups, payments, opts);
  const w = window.open("", "aal_print"); w.document.write(html); w.document.close();
}
