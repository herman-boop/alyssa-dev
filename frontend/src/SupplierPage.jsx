import { useState, useEffect, useRef, useMemo } from "react";
import axios from "axios";
import { DOC_BRAND, DOC_BASE_CSS, docHeader, docFooter, DOC_ENTITIES } from "./docTheme";
import { isBankFee } from "./rekonReportData";
import { htmlKePng, bagikanPng } from "./PenawaranCetak";
import SupplierFinance from "./SupplierFinance";
import RekonLaporan from "./RekonLaporan";
import SupplierBuktiBank from "./SupplierBuktiBank";

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL || "";
const API = `${BACKEND_URL}/api`;

/* Cetak Ringkasan Supplier sebagai A4 (teks vektor, kaya Penawaran) — tajam
   walau di-screenshot & kirim WhatsApp, huruf kecil biar muat. */
export function supplierAutoDocNo(d) {
  const now = d ? new Date(d) : new Date();
  return `RPS/AAL/${String(now.getDate()).padStart(2, "0")}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getFullYear()).slice(2)}/${now.getFullYear()}`;
}
// Gaya "Hemat Kertas (gaya Excel)": tabel rapat berbingkai seperti lembar Excel, huruf kecil, ruang antar-baris tipis,
// supaya satu supplier muat di sedikit halaman A4. Isi/angka sama persis dengan format biasa — hanya tampilannya.
const HEMAT_CSS = `
    @page { size:A4 portrait; margin:8mm; }
    body { font-family:Arial, Helvetica, sans-serif; font-size:10.5px; font-weight:400; }
    .doc-sheet { max-width:none; }
    .sp-head { gap:8px; padding-bottom:4px; margin-bottom:6px; border-bottom:1.5px solid var(--gold); }
    .sp-head img { width:30px; height:30px; } .sp-head .sep { display:none; }
    .sp-pt { font-size:13px; } .sp-tag { font-size:9px; margin-top:0; }
    .sp-title { font-size:14px; margin:0 0 4px; }
    .sp-info { display:grid; grid-template-columns:1fr 1fr; column-gap:16px; margin-bottom:6px; }
    .sp-line { grid-template-columns:78px 10px 1fr; padding:1px 2px; font-size:10.5px; font-weight:400; }
    .sp-line .v { text-align:left; font-weight:700; }
    .rps-sec { font-size:10.5px; margin:8px 0 3px; padding-left:6px; border-left:3px solid var(--gold); }
    table.rps { border:1px solid #777; border-radius:0; border-collapse:collapse; margin-bottom:2px; }
    table.rps th { font-size:9px; padding:3px 4px; border:1px solid #777; background:#E8ECF2; }
    table.rps td { font-size:10px; font-weight:400; padding:2px 4px; line-height:1.2; border:1px solid #999; }
    table.rps td b { font-weight:700; }
    table.rps td.ref { font-size:9.5px; }
    table.rps .rp-note { font-size:8.5px; font-weight:400; margin-top:0; display:inline; margin-left:4px; }
    table.rps .rp-inv { font-size:8.5px; padding:0 4px; margin:0 0 0 4px; border-radius:3px; }
    table.rps .rp-st { font-size:9px; }
    .pill-ok { font-size:8.5px; padding:0 6px; }
    table.rps tr.tb td { border:1px solid #999; border-top:none; padding:1px 4px; font-size:9px; }
    table.rps tr.grp td { padding:2px 4px; border-left:3px solid var(--gold); }
    table.rps tr.grp .gname { font-size:10px; } table.rps tr.grp .gunit { font-size:9px; }
    table.rps tr.grpsub td { font-size:10px; }
    table.rps tfoot { display:table-row-group; }   /* TOTAL cuma di akhir tabel, bukan diulang di tiap halaman */
    table.rps tfoot .tot td { padding:3px 4px; font-size:10.5px; border:1px solid #777; border-top:1.5px solid var(--navy); }
    .rps-bar { padding:3px 4px 0; margin-top:0; } .rps-bar .lbl { font-size:9px; } .rps-bar .val { font-size:10.5px; }
    .rps-sum .row { padding:2px 6px; font-size:10.5px; border:1px solid #999; border-top:none; font-weight:400; }
    .rps-sum .row:first-child { border-top:1px solid #999; }
    .rps-sum .row .v { font-weight:700; }
    .rps-grand { margin-top:5px; min-height:0; border-radius:0; padding:0 0 0 8px; }
    .rps-grand .k { font-size:11px; } .rps-grand .v { font-size:13px; padding:0 10px; margin:3px 0; border-left-width:2px; }
    .rps-pill { font-size:9px; padding:1px 8px; } .rps-badge { margin-top:3px; }
    .rps-ket { margin-top:6px; border-radius:0; } .rps-ket .h { font-size:9px; padding:2px 6px; } .rps-ket .b { padding:4px 6px; font-size:10px; font-weight:400; line-height:1.3; }
    .rps-note { font-size:8.5px; font-weight:400; line-height:1.35; margin-top:6px; }
    .sp-foot { font-size:8.5px; margin-top:6px; padding-top:3px; border-top-width:1px; }
`;

// Bangun HTML Ringkasan Supplier A4 (dipakai cetak, preview, dan gambar WhatsApp). opt.forImage → tanpa dialog cetak.
function buildSupplierA4(sup, jobsOverride, noDocOverride, tglOverride, opt) {
  opt = opt || {};
  if (!sup) return null;
  const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const rp = (n) => (Number(n) < 0 ? "-Rp " : "Rp ") + Math.abs(Number(n) || 0).toLocaleString("id-ID");
  const now = new Date();
  const tgl = (tglOverride ? new Date(`${tglOverride}T00:00:00`) : now).toLocaleDateString("id-ID", { day: "2-digit", month: "long", year: "numeric" });
  const noDoc = (noDocOverride && String(noDocOverride).trim()) || supplierAutoDocNo();
  // FORMAT SUPPLIER = laporan TAGIHAN ONGKOS SUPPLIER (source of truth = data
  // supplier existing: total_harga / terbayar / sisa). BUKAN modul Selisih Harga.
  const jobs = (jobsOverride && jobsOverride.length) ? jobsOverride : (sup.jobs || []);
  const sisaOf = (j) => (j.sisa != null ? j.sisa : ((j.total_harga || 0) - (j.total_terbayar || 0)));
  const gHarga = jobs.reduce((s, j) => s + (j.total_harga || 0), 0);   // TOTAL TAGIHAN supplier
  // RIWAYAT PEMBAYARAN = transaksi bank AKTUAL. 1 transfer (batch_id) yang dialokasikan
  // ke beberapa unit = 1 baris (nominal transfer asli), JANGAN dipecah per unit.
  const _bankMap = new Map();
  const _bankOrder = [];
  jobs.forEach((j) => (j.payments || []).forEach((p) => {
    const key = p.batch_id || p.id;
    if (!_bankMap.has(key)) { _bankMap.set(key, { tanggal: p.tanggal || "", amount: 0, bank: String(p.bank || "").trim(), ref: String(p.no_referensi || "").trim(), tipe: String(p.tipe || "").trim(), invs: new Set(), units: new Map() }); _bankOrder.push(key); }
    const b = _bankMap.get(key);
    const invNo = String(j.no_invoice_supplier || "").trim();
    if (invNo) b.invs.add(invNo);
    b.amount += (p.amount || 0);
    if ((p.amount || 0) > 0) b.units.set(j.id, { nopol: j.nopol || j.no_rangka || "-", amount: ((b.units.get(j.id) || {}).amount || 0) + (p.amount || 0) });
    if (!b.tanggal && p.tanggal) b.tanggal = p.tanggal;
    if (!b.bank && p.bank) b.bank = String(p.bank).trim();
    if (!b.ref && p.no_referensi) b.ref = String(p.no_referensi).trim();
    if (!b.tipe && p.tipe) b.tipe = String(p.tipe).trim();
  }));
  const payTx = _bankOrder.map((k) => { const b = _bankMap.get(k); return { ...b, invs: [...b.invs], units: [...b.units.values()] }; });
  const jobById = new Map(jobs.map((j) => [j.id, j]));
  // Pembayaran Rekon Bank yang SUDAH dialokasikan ikut Riwayat (porsi TERALOKASI
  // saja). Unallocated TIDAK dihitung sebagai pembayaran tagihan. Rekon tersimpan
  // di sup.rekon_payments[] — TERPISAH dari j.payments → tidak ada double-count.
  let _feeAlloc = 0, _feeN = 0, _feeTgl = "";
  (sup.rekon_payments || []).forEach((p) => {
    if (p.status === "reversed") return;
    const alloc = p.allocated != null ? p.allocated
      : (p.allocations || []).reduce((a, x) => a + (x.amount || 0), 0);
    if (alloc <= 0) return;   // unallocated: tetap terpisah, bukan pembayaran tagihan
    // Biaya admin bank BUKAN pembayaran supplier: jangan tampil per transaksi (Rp2.500 satu-satu);
    // kalau di data masih teralokasi, diringkas SATU baris supaya total tetap cocok.
    if (isBankFee(p)) { _feeAlloc += alloc; _feeN += 1; _feeTgl = p.tanggal || _feeTgl; return; }
    const invsRekon = [...new Set((p.allocations || []).map((a) => String((jobById.get(a.job_id) || {}).no_invoice_supplier || "").trim()).filter(Boolean))];
    const entLabel = (e) => e === "PT_ALYSSA_AUTO_LOGISTIK" ? "PT Alyssa Auto Logistik" : e === "CV_ALYSSA_TRANS_UTAMA" ? "CV Alyssa Trans Utama" : "";
    const unitsRekon = (p.allocations || []).filter((a) => a.job_id && (a.amount || 0) > 0).map((a) => ({ nopol: (jobById.get(a.job_id) || {}).nopol || (jobById.get(a.job_id) || {}).no_rangka || "-", amount: a.amount || 0 }));
    payTx.push({
      tanggal: p.tanggal || p.created_at || "", amount: alloc,
      bank: (p.rekon && p.rekon.source_entity_label) || entLabel(p.source_entity || (p.rekon && p.rekon.source_entity)), ref: p.bank_transaction_id || "",
      units: unitsRekon, total: Number(p.amount) || 0,
      tipe: "rekon", invs: invsRekon,
      asli: p.amount_asli || 0, kembali: (p.refund_offsets || []).reduce((a, o) => a + (Number(o.amount) || 0), 0),
    });
  });
  if (_feeN > 0) payTx.push({ tanggal: _feeTgl, amount: _feeAlloc, bank: "", ref: "", tipe: "biaya_admin", n: _feeN });
  payTx.sort((a, b) => String(a.tanggal).localeCompare(String(b.tanggal)));
  // REFERENSI = data apa adanya dari DB (bank / no. referensi / kompensasi / rekon).
  // Tidak mengarang: kalau kosong tampil "—".
  // Nomor invoice supplier yang dibayar oleh transfer ini (dari unit yang dialokasikan), supaya supplier tahu uangnya untuk invoice mana.
  const invOf = (p) => { const l = p.invs || []; return l.length ? ` · Inv ${l.slice(0, 3).join(", ")}${l.length > 3 ? ` +${l.length - 3}` : ""}` : ""; };
  const refOf = (p) => {
    if (p.tipe === "kompensasi") return "Kompensasi";
    if (p.tipe === "biaya_admin") return `Biaya admin bank (${p.n} transaksi)`;
    if (p.tipe === "rekon") return "Rekon Bank" + (p.bank ? ` · ${p.bank}` : "") + invOf(p)
      + (p.kembali > 0 ? ` · transfer ${rp(p.asli || (p.amount + p.kembali))} dikurangi pengembalian dana ${rp(p.kembali)}`
        : (p.total > p.amount ? ` · transfer ${rp(p.total)}, ${rp(p.amount)} dialokasikan ke tagihan ini` : ""));
    const parts = [p.bank, p.ref].filter(Boolean);
    return (parts.length ? parts.join(" · ") : "—") + invOf(p);
  };
  // Total Pembayaran = manual (j.payments) + Rekon TERALOKASI. total_terbayar dari
  // backend sudah termasuk alokasi rekon (extra_paid); unallocated TIDAK ikut.
  const gBayar = jobs.reduce((s, j) => s + (j.total_terbayar || 0), 0);
  const gSisa = gHarga - gBayar;          // SISA = Total Tagihan - Total Pembayaran
  const over = gSisa < 0;                 // pembayaran > tagihan -> Lebih Bayar
  const lunas = gHarga > 0 && gSisa === 0;
  const ketRingkasan = String(sup.ringkasan_catatan || "").trim();  // keterangan resmi di PDF

  // Grouping per Projek (existing dipertahankan).
  const projList = sup.projects || [];
  const projOrder = projList.map((p) => p.id);
  const byPid = new Map();
  jobs.forEach((j) => { const pid = j.project_id || "_none"; if (!byPid.has(pid)) byPid.set(pid, []); byPid.get(pid).push(j); });
  const pids = [...projOrder.filter((id) => byPid.has(id)), ...[...byPid.keys()].filter((id) => !projOrder.includes(id))];
  const nameOf = (pid) => pid === "_none" ? "Tanpa Grup" : ((projList.find((x) => x.id === pid) || {}).nama || "Grup");
  // JUDUL GRUP DIIKUTI KE BAWAH: projek yang namanya masih DEFAULT ("Projek 20", "Grup", "Tanpa Grup")
  // tidak bikin judul sendiri — unitnya ikut judul grup di atasnya. Judul diketik sekali; baris di bawah mengikuti.
  const isAutoName = (pid) => pid === "_none" || /^\s*(projek|proyek|project|grup)\s*\d*\s*$/i.test(nameOf(pid));
  const groups = [];
  pids.forEach((pid) => {
    const gj = byPid.get(pid);
    if (groups.length && isAutoName(pid)) groups[groups.length - 1].jobs.push(...gj);
    else groups.push({ name: nameOf(pid), jobs: [...gj] });
  });
  const multi = groups.length > 1;
  // Satu-satunya grup tapi judulnya diketik (bukan default) → judul tetap tampil di atas barisnya (tanpa subtotal ganda).
  const showHead = multi || (groups.length === 1 && !isAutoName(pids[0]));
  let idx = 0;
  const rowHtml = (j) => {
    idx++;
    const nopol = j.nopol || j.no_rangka || "-";
    const rute = `${j.asal_kota || "-"} → ${j.tujuan_kota || "-"}`;
    const jl = sisaOf(j) <= 0;
    // Biaya tambahan (TOL, dll.) per unit: sudah termasuk di Total Harga; tampilkan rinciannya di bawah baris unit.
    const tbh = (j.tambahan || []).filter((t) => (t.amount || 0) > 0 || (t.label || "").trim());
    const tbhTotal = tbh.reduce((a, t) => a + (t.amount || 0), 0);
    const base = (j.harga_deal != null) ? j.harga_deal : ((j.total_harga || 0) - tbhTotal);
    const tbhRow = tbh.length ? `<tr class="tb"><td></td><td colspan="6">&#8627; <b>Rincian:</b> Harga deal ${rp(base)}${tbh.map((t) => ` &nbsp;${(t.amount || 0) < 0 ? "&minus;" : "+"}&nbsp; ${esc((t.label || "Biaya tambahan").trim())} ${rp(Math.abs(t.amount || 0))}`).join("")} &nbsp;=&nbsp; <b>${rp(j.total_harga)}</b></td></tr>` : "";
    return `<tr${tbh.length ? ' class="has-tb"' : ""}>
      <td class="c">${idx}</td>
      <td><b>${esc(nopol)}</b><div class="rp-note">${esc(j.vehicle_type || "Unit")}</div>${String(j.no_invoice_supplier || "").trim() ? `<div class="rp-inv">Inv ${esc(String(j.no_invoice_supplier).trim())}</div>` : ""}</td>
      <td>${esc(rute)}</td>
      <td class="r">${rp(j.total_harga)}</td>
      <td class="r">${rp(j.total_terbayar || 0)}</td>
      <td class="r"><b>${rp(sisaOf(j))}</b></td>
      <td class="c"><span class="rp-st ${jl ? "y" : "n"}">${jl ? "Lunas" : "Sisa"}</span></td>
    </tr>` + tbhRow;
  };
  const body = groups.map((g) => {
    const gj = g.jobs;
    const sH = gj.reduce((s, j) => s + (j.total_harga || 0), 0);
    const sB = gj.reduce((s, j) => s + (j.total_terbayar || 0), 0);
    const head = showHead ? `<tr class="grp"><td colspan="7"><div class="grp-in"><span class="gname">${esc(g.name)}</span><span class="gunit">${gj.length} UNIT</span></div></td></tr>` : "";
    const rows = gj.map(rowHtml).join("");
    const sub = multi ? `<tr class="grpsub"><td class="lbl" colspan="3">Subtotal · ${esc(g.name)}</td><td class="r">${rp(sH)}</td><td class="r">${rp(sB)}</td><td class="r"><b>${rp(sH - sB)}</b></td><td></td></tr>` : "";
    return head + rows + sub;
  }).join("");

  // Unit yang dibayar oleh tiap transfer (nopol + nominal), supaya supplier tahu uangnya untuk unit mana. Maksimal 6 baris.
  const unitLines = (p) => {
    const u = Array.isArray(p.units) ? p.units : [];
    if (!u.length || p.tipe === "kompensasi" || p.tipe === "biaya_admin") return "";
    const tampil = u.slice(0, 6).map((x) => `${esc(x.nopol)} ${rp(x.amount)}`).join(" &middot; ");
    return `<div class="rp-note">&#8627; ${tampil}${u.length > 6 ? ` &middot; +${u.length - 6} unit lainnya` : ""}</div>`;
  };
  const payBody = payTx.map((p) => `<tr>
      <td>${fDate(p.tanggal) || "-"}</td>
      <td class="ref">${esc(refOf(p))}${unitLines(p)}</td>
      <td class="r"><b>${rp(p.amount)}</b></td>
      <td class="r"><span class="pill-ok">Diterima</span></td>
    </tr>`).join("");

  // Pengembalian dana dari supplier (transfer MASUK yang ditautkan di Rekon-Audit): hanya INFORMASI,
  // tidak mengurangi Total Pembayaran dan tidak mengubah Sisa.
  const refunds = Array.isArray(sup.pengembalian_dana && sup.pengembalian_dana.items) ? sup.pengembalian_dana.items : [];
  const gRefund = refunds.reduce((t, x) => t + (Number(x.nominal) || 0), 0);
  const refundBody = refunds.map((x) => `<tr>
      <td>${fDate(x.tanggal) || "-"}</td>
      <td class="ref">${esc(x.keterangan || x.referensi || "Pengembalian dana")}${x.koreksi ? " · mengurangi pembayaran" : ""}${x.entitas ? ` · ${esc(x.entitas === "CV_ALYSSA_TRANS_UTAMA" ? "CV Alyssa Trans Utama" : x.entitas === "PT_ALYSSA_AUTO_LOGISTIK" ? "PT Alyssa Auto Logistik" : x.entitas)}` : ""}</td>
      <td class="r"><b>${rp(x.nominal)}</b></td>
      <td class="r"><span class="pill-ok">${x.koreksi ? "Dikoreksi" : "Masuk"}</span></td>
    </tr>`).join("");
  const nKoreksi = refunds.filter((x) => x.koreksi).length;
  const refundSec = refunds.length ? `
    <div class="rps-sec">Pengembalian Dana dari Supplier</div>
    <table class="rps">
      <thead><tr>
        <th>Tanggal</th><th>Keterangan</th>
        <th class="r" style="width:130px">Nominal</th><th class="r" style="width:90px">Status</th>
      </tr></thead>
      <tbody>${refundBody}</tbody>
    </table>
    <div class="rps-bar"><span class="lbl">Total Pengembalian Dana</span><span class="val">${rp(gRefund)}</span></div>` : ``;

  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${noDoc}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet">
  <style>
    * { margin:0; padding:0; box-sizing:border-box; }
    html { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    html, body, .doc-sheet, .doc-sheet * { -webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale; text-rendering: geometricPrecision; }
    :root { --navy:#0F2A5C; --gold:#C9973A; --lb:#F3F5F8; --ln:#DCE3EC; --ink:#0B1220; --mut:#334155; }
    body { font-family:'Inter', 'SF Pro Text', -apple-system, Helvetica, Arial, sans-serif; font-size:15.5px; font-weight:500; color:var(--ink); background:#fff; }
    .doc-sheet { max-width:190mm; margin:0 auto; padding:0; }
    /* Header & gaya sama dengan Penawaran Harga: logo + garis pemisah gold + nama PT navy + tagline gold */
    .sp-head { display:flex; align-items:center; gap:16px; padding-bottom:14px; border-bottom:2px solid var(--gold); margin-bottom:16px; }
    .sp-head img { width:62px; height:62px; object-fit:contain; flex-shrink:0; }
    .sp-head .sep { width:2px; align-self:stretch; background:var(--gold); margin:4px 0; }
    .sp-pt { font-size:24px; font-weight:800; color:var(--navy); line-height:1.15; }
    .sp-tag { font-size:14px; font-weight:700; color:var(--gold); margin-top:3px; }
    .sp-title { font-size:26px; font-weight:800; color:var(--navy); margin:0 0 8px; letter-spacing:.2px; }
    .sp-info { margin-bottom:14px; }
    .sp-line { display:grid; grid-template-columns:170px 18px 1fr; padding:4px 2px; font-size:16.5px; color:var(--ink); font-weight:600; }
    .sp-line .v { text-align:right; font-weight:800; }
    .rps-sec { break-after:avoid; page-break-after:avoid; font-size:15px; font-weight:800; color:var(--navy); text-transform:uppercase; margin:18px 0 8px; padding-left:11px; border-left:5px solid var(--gold); line-height:1.1; letter-spacing:.3px; }
    table.rps { width:100%; border-collapse:separate; border-spacing:0; border:1px solid var(--ln); border-radius:10px; overflow:hidden; margin-bottom:4px; }
    table.rps thead { display:table-header-group; }
    table.rps tbody tr, table.rps tfoot tr { break-inside:avoid; page-break-inside:avoid; }
    table.rps th { text-align:left; font-size:12.5px; text-transform:uppercase; letter-spacing:.3px; color:var(--navy); background:var(--lb); font-weight:800; padding:10px 6px; white-space:nowrap; }
    table.rps th.r { text-align:right; } table.rps th.c { text-align:center; }
    table.rps td { padding:7px 6px; font-size:15px; font-weight:600; line-height:1.3; border-top:1px solid var(--ln); vertical-align:top; color:var(--ink); }
    table.rps td b { font-weight:800; }
    table.rps td.c { text-align:center; } table.rps td.r { text-align:right; white-space:nowrap; }
    table.rps td.ref { color:var(--ink); font-size:14px; }
    table.rps .rp-note { font-size:13px; font-weight:600; color:var(--mut); margin-top:2px; }
    table.rps .rp-inv { display:inline-block; font-size:12.5px; font-weight:800; color:#9A3412; background:#FFEDD5; border:1px solid #FDBA74; border-radius:6px; padding:1px 7px; margin-top:3px; overflow-wrap:anywhere; }
    table.rps .rp-st { font-size:13px; font-weight:800; }
    table.rps .rp-st.y { color:#0b6b43; } table.rps .rp-st.n { color:#a64b00; }
    .pill-ok { display:inline-block; font-size:13px; font-weight:800; color:#0b6b43; background:#e3f5ec; border:1px solid #a8dcc0; border-radius:20px; padding:2px 10px; }
    table.rps tr.has-tb td { border-bottom:none; }
    table.rps tr.tb td { border-top:none; padding:0 8px 9px; font-size:13.5px; font-weight:700; color:#7a5a12; background:#fff; line-height:1.4; }
    table.rps tr.tb td b { font-weight:800; color:var(--ink); }
    table.rps tr.grp td { padding:9px 8px 7px; background:#fff; border-top:1px solid var(--ln); border-left:5px solid var(--gold); }
    table.rps tr.grp { break-after:avoid; page-break-after:avoid; }
    table.rps tr.grp .grp-in { display:flex; justify-content:space-between; align-items:baseline; gap:12px; }
    table.rps tr.grp .gname { font-size:16.5px; font-weight:800; color:var(--navy); text-transform:uppercase; letter-spacing:.3px; }
    table.rps tr.grp .gunit { font-size:13.5px; font-weight:800; color:var(--mut); white-space:nowrap; }
    table.rps tr.grpsub td { background:var(--lb); color:var(--ink); font-weight:800; font-size:15px; }
    table.rps tr.grpsub .lbl { text-align:right; }
    table.rps tfoot .tot td { background:var(--lb); border-top:1.5px solid var(--navy); padding:10px 8px; font-size:16px; font-weight:800; color:var(--navy); }
    table.rps tfoot .tot .lbl { text-align:right; }
    .rps-bar { display:flex; justify-content:space-between; align-items:baseline; padding:9px 4px 0; margin-top:2px; }
    .rps-bar .lbl { font-weight:800; font-size:12px; color:var(--mut); text-transform:uppercase; letter-spacing:.4px; }
    .rps-bar .val { font-weight:800; font-size:15px; color:var(--ink); }
    .rps-sum { margin-top:6px; break-inside:avoid; page-break-inside:avoid; }
    .rps-sum .row { display:flex; justify-content:space-between; padding:9px 8px; font-size:16.5px; border-bottom:1px solid var(--ln); font-weight:600; }
    .rps-sum .row .v { font-weight:800; white-space:nowrap; }
    .rps-grand { margin-top:12px; border-radius:12px; padding:0 0 0 20px; min-height:58px; display:flex; justify-content:space-between; align-items:center; background:var(--navy); color:#fff; overflow:hidden; }
    .rps-grand .k { font-size:17px; font-weight:800; text-transform:uppercase; letter-spacing:.3px; }
    .rps-grand .v { font-size:25px; font-weight:800; white-space:nowrap; border-left:3px solid var(--gold); padding:0 22px 0 16px; margin:12px 0; line-height:1.3; }
    .rps-pill { display:inline-block; font-size:11.5px; font-weight:800; letter-spacing:.4px; border-radius:20px; padding:3px 12px; text-transform:uppercase; }
    .rps-pill.ok { color:#0b6b43; background:#e3f5ec; border:1px solid #a8dcc0; }
    .rps-pill.due { color:#a64b00; background:#fdf1de; border:1px solid #efce91; }
    .rps-pill.over { color:#8a3b08; background:#fdecd9; border:1px solid #e8b886; }
    .rps-badge { text-align:right; margin-top:8px; }
    .rps-ket { margin-top:12px; border:1px solid var(--ln); border-radius:10px; overflow:hidden; break-inside:avoid; }
    .rps-ket .h { background:var(--navy); color:#fff; font-size:12px; font-weight:800; letter-spacing:.5px; padding:7px 12px; }
    .rps-ket .b { padding:10px 12px; font-size:15.5px; font-weight:600; line-height:1.55; white-space:pre-wrap; }
    .rps-note { font-size:13.5px; font-weight:600; color:var(--mut); line-height:1.6; margin-top:14px; }
    .rps-note b { font-weight:800; color:var(--ink); }
    .sp-foot { display:flex; justify-content:space-between; gap:8px; padding-top:9px; margin-top:18px; border-top:2px solid var(--gold); font-size:13.5px; font-weight:600; color:var(--mut); }
    @page { size:A4 portrait; margin:10mm; }
    @media print { thead{display:table-header-group;} tbody tr{break-inside:avoid;} .avoid-break{break-inside:avoid;page-break-inside:avoid;} }
    ${opt.forImage ? ".doc-sheet { max-width:none; width:790px; padding:24px; }" : ""}
    ${opt.hemat ? HEMAT_CSS : ""}
  </style></head><body>
  <div class="doc-sheet">
    <div class="sp-head">
      <img src="/logo.png" alt="Logo">
      <div class="sep"></div>
      <div><div class="sp-pt">${DOC_BRAND.name}</div><div class="sp-tag">${DOC_BRAND.tagline}</div></div>
    </div>
    <div class="sp-title">RINGKASAN SUPPLIER</div>
    <div class="sp-info">
      <div class="sp-line"><span>Supplier</span><span>:</span><span class="v">${esc(sup.nama || "-")}</span></div>
      <div class="sp-line"><span>No. Dokumen</span><span>:</span><span class="v">${esc(noDoc)}</span></div>
      <div class="sp-line"><span>Tanggal</span><span>:</span><span class="v">${tgl}</span></div>
      <div class="sp-line"><span>Jumlah Unit</span><span>:</span><span class="v">${jobs.length}</span></div>
    </div>

    <div class="rps-sec">Rincian Tagihan Supplier</div>
    <table class="rps">
      <thead><tr>
        <th class="c" style="width:30px">No</th><th>No. Polisi / Unit</th><th>Rute</th>
        <th class="r" style="width:104px">Total Harga</th><th class="r" style="width:98px">Terbayar</th><th class="r" style="width:98px">Sisa</th><th class="c" style="width:60px">Status</th>
      </tr></thead>
      <tbody>${body || `<tr><td colspan="7" class="c" style="color:var(--mut)">Belum ada unit.</td></tr>`}</tbody>
      <tfoot><tr class="tot"><td class="lbl" colspan="3">TOTAL</td><td class="r">${rp(gHarga)}</td><td class="r">${rp(gBayar)}</td><td class="r">${rp(gSisa)}</td><td></td></tr></tfoot>
    </table>

    <div class="rps-sec">Riwayat Pembayaran</div>
    <table class="rps">
      <thead><tr>
        <th>Tanggal</th><th>Referensi</th>
        <th class="r" style="width:130px">Nominal</th><th class="r" style="width:90px">Status</th>
      </tr></thead>
      <tbody>${payBody || `<tr><td colspan="4" class="c" style="color:var(--mut)">Belum ada pembayaran.</td></tr>`}</tbody>
    </table>
    <div class="rps-bar"><span class="lbl">Total Pembayaran</span><span class="val">${rp(gBayar)}</span></div>
    ${refundSec}

    <div class="avoid-break">
    <div class="rps-sec">Ringkasan</div>
    <div class="rps-sum">
      <div class="row"><span>Total Tagihan Supplier</span><span class="v">${rp(gHarga)}</span></div>
      <div class="row"><span>Total Pembayaran</span><span class="v">${rp(gBayar)}</span></div>
      ${refunds.length ? `<div class="row"><span>${nKoreksi === refunds.length ? "Pengembalian Dana (sudah mengurangi Total Pembayaran)" : nKoreksi > 0 ? "Pengembalian Dana (sebagian sudah mengurangi Total Pembayaran)" : "Pengembalian Dana (info, tidak mengurangi pembayaran)"}</span><span class="v">${rp(gRefund)}</span></div>` : ``}
      <div class="rps-grand"><span class="k">${over ? "Lebih Bayar" : "Sisa"}</span><span class="v">${rp(Math.abs(gSisa))}</span></div>
      <div class="rps-badge"><span class="rps-pill ${lunas ? "ok" : over ? "over" : "due"}">${lunas ? "Lunas" : over ? "Lebih Bayar" : "Belum Lunas"}</span></div>
    </div>
    </div>

    ${ketRingkasan ? `<div class="rps-ket"><div class="h">KETERANGAN</div><div class="b">${esc(ketRingkasan)}</div></div>` : ``}

    <div class="rps-note"><b>Catatan:</b> Ringkasan tagihan ke supplier. Sisa = Total Tagihan Supplier &minus; Total Pembayaran. Riwayat pembayaran = transaksi transfer aktual (1 transfer = 1 baris).${refunds.length ? (nKoreksi === refunds.length ? " Pengembalian dana = transfer masuk dari supplier; nominalnya sudah mengurangi pembayaran yang dikembalikan, sehingga Total Pembayaran dan Sisa sudah memperhitungkannya." : nKoreksi > 0 ? " Pengembalian dana = transfer masuk dari supplier; yang berstatus Dikoreksi sudah mengurangi Total Pembayaran, selebihnya hanya informasi." : " Pengembalian dana = transfer masuk dari supplier, ditampilkan sebagai informasi dan tidak ikut dihitung dalam Total Pembayaran atau Sisa.") : ""} Konfirmasi: <b>${DOC_BRAND.phone}</b>.</div>
    <div class="sp-foot"><span>Ringkasan ${esc(noDoc)}</span><span>${DOC_BRAND.tagline}</span></div>
  </div>
  ${opt.forImage ? "" : `<script>
    /* Muat 1 halaman A4: kalau isinya sedikit melebihi satu halaman, tampilan dikecilkan otomatis (paling kecil 65%).
       Ringkasan yang memang panjang (banyak unit) tetap mengalir ke halaman berikutnya. Diukur pada lebar cetak (190 mm). */
    function aalFit(){ try { var c = document.querySelector('.doc-sheet'); if (!c) return; c.style.zoom = '1';
      var os = c.getAttribute('style'); c.style.width = '190mm'; c.style.maxWidth = 'none'; c.style.margin = '0';
      var h = c.scrollHeight; if (os === null) c.removeAttribute('style'); else c.setAttribute('style', os);
      var z = (277 * 96 / 25.4 - 24) / h; if (z < 1 && z >= 0.65) c.style.zoom = String(Math.floor(z * 100) / 100); } catch (e) {} }
    window.addEventListener('beforeprint', aalFit);
    Promise.race([ (document.fonts && document.fonts.ready) || Promise.resolve(), new Promise(function(r){ setTimeout(r, 1500); }) ]).then(function(){ window.print(); });
  <\/script>`}
  </body></html>`;
  return { html, noDoc, contW: 790 };
}

// Cetak A4 (dialog cetak otomatis).
export function printSupplierA4(sup, jobsOverride, noDocOverride, tglOverride) {
  if (!sup) return;
  const r = buildSupplierA4(sup, jobsOverride, noDocOverride, tglOverride, {});
  const w = window.open("", "aal_print"); w.document.write(r.html); w.document.close();
}

// Cetak A4 "Hemat Kertas" (gaya Excel): isi sama, tabel rapat supaya sedikit halaman.
export function printSupplierHemat(sup, jobsOverride, noDocOverride, tglOverride) {
  if (!sup) return;
  const r = buildSupplierA4(sup, jobsOverride, noDocOverride, tglOverride, { hemat: true });
  const w = window.open("", "aal_print"); w.document.write(r.html); w.document.close();
}

// Gambar PNG resolusi tinggi (render langsung 2–3×) untuk WhatsApp. → "dibagikan" | "diunduh" | "batal"
export async function imageSupplierA4(sup, jobsOverride, noDocOverride, tglOverride) {
  const r = buildSupplierA4(sup, jobsOverride, noDocOverride, tglOverride, { forImage: true });
  if (!r) throw new Error("tidak ada data");
  const blob = await htmlKePng(r.html, r.contW, ".doc-sheet");
  if (!blob) throw new Error("gambar kosong");
  return await bagikanPng(blob, r.noDoc, `Rekap Supplier ${r.noDoc}`);
}

/* FORMAT 2 — KEPALA ROMBONGAN / DRIVER. Sumber data SAMA (jobs + payments),
   cuma presentation lebih sederhana + riwayat DP/pelunasan kronologis.
   Total Ongkos / Terbayar / Sisa IDENTIK dengan format Perusahaan. */
export function printDriverRekapA4(sup, jobsOverride, noDocOverride, tglOverride) {
  if (!sup) return;
  const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const rp = (n) => (Number(n) < 0 ? "-Rp " : "Rp ") + Math.abs(Number(n) || 0).toLocaleString("id-ID");
  const now = new Date();
  const tgl = (tglOverride ? new Date(`${tglOverride}T00:00:00`) : now).toLocaleDateString("id-ID", { day: "2-digit", month: "long", year: "numeric" });
  const noDoc = (noDocOverride && String(noDocOverride).trim()) || supplierAutoDocNo();
  const jobs = (jobsOverride && jobsOverride.length) ? jobsOverride : (sup.jobs || []);
  const gHarga = jobs.reduce((s, j) => s + (j.total_harga || 0), 0);   // Total Ongkos (deal + tambahan)
  // TOTAL PEMBAYARAN = manual (j.payments) + Rekon TERALOKASI. Pakai total_terbayar
  // dari backend yang sudah termasuk alokasi rekon (extra_paid); Rekon yang belum
  // dialokasikan TIDAK ikut. Baris yang ditampilkan di Riwayat (manual + alokasi
  // rekon) jumlahnya sama dengan nilai ini → tidak nyimpang, tidak double-count.
  const gBayar = jobs.reduce((s, j) => s + (j.total_terbayar || 0), 0);
  const gSisa = gHarga - gBayar;
  const lunas = gSisa <= 0;

  // Render 1 unit -> baris utama + sub-row biaya tambahan. Nomor urut global (rowNo).
  let rowNo = 0;
  const renderUnit = (j) => {
    rowNo += 1;
    const unit = j.nopol || j.no_rangka || "-";
    const rute = `${j.asal_kota || "-"} → ${j.tujuan_kota || "-"}`;
    // Harga deal awal (tanpa tambahan). Fallback: kalau field harga_deal belum ada
    // (data lama), hitung dari total efektif dikurangi total tambahan.
    const tbh = j.tambahan || [];
    const tbhTotal = tbh.reduce((s, t) => s + (t.amount || 0), 0);
    const base = (j.harga_deal != null) ? j.harga_deal : ((j.total_harga || 0) - tbhTotal);
    const baseRow = `<tr>
      <td class="c">${rowNo}</td>
      <td><b>${esc(unit)}</b><div class="dr-note">${esc(j.vehicle_type || "Unit")}</div></td>
      <td>${esc(rute)}</td>
      <td class="r">${rp(base)}</td>
    </tr>`;
    // Sub-row biaya tambahan milik unit di atasnya (indent + ↳ + aksen gold tipis).
    const addRows = tbh.map((t) => `<tr class="dr-add">
      <td class="c"></td>
      <td colspan="2" class="dr-add-lbl">&#8627; ${esc(t.label)}</td>
      <td class="r">${rp(t.amount)}</td>
    </tr>`).join("");
    return baseRow + addRows;
  };
  // TAG / JUDUL KELOMPOK: kelompokkan unit per tag (urutan kemunculan pertama).
  // Tag = pembatas visual (navy + aksen gold), SATU header per tag, seluruh unit
  // di bawahnya. Unit tanpa tag -> tampil normal tanpa header. Grouping ini murni
  // visual: TIDAK mengubah harga/total/ongkos/payment/sisa (itu dari gHarga/gBayar).
  const _tagOrder = [];
  const _tagMap = new Map();
  jobs.forEach((j) => {
    const tg = (j.tag || "").trim();
    if (!_tagMap.has(tg)) { _tagMap.set(tg, []); _tagOrder.push(tg); }
    _tagMap.get(tg).push(j);
  });
  const jobRows = _tagOrder.map((tg) => {
    const rowsHtml = _tagMap.get(tg).map(renderUnit).join("");
    if (!tg) return rowsHtml; // tanpa tag -> tanpa header
    return `<tr class="dr-tag"><td colspan="4">${esc(tg)}</td></tr>` + rowsHtml;
  }).join("");

  // RIWAYAT PEMBAYARAN = transaksi pembayaran AKTUAL (cocok 1:1 dgn rekening koran).
  // Sumber = record `payments` existing. 1 transfer ke banyak unit disimpan sbg
  // beberapa record ber-batch_id sama -> digabung jadi SATU transaksi (dijumlahkan),
  // JANGAN dipecah per unit & JANGAN diberi label DP. Transaksi beda (walau tanggal
  // sama) tetap baris terpisah. Urut kronologis by tanggal; tanggal sama -> urutan
  // pencatatan dipertahankan (encounter order + stable sort).
  const _txMap = new Map();
  const _txOrder = [];
  jobs.forEach((j) => (j.payments || []).forEach((p) => {
    const key = p.batch_id || p.id;
    if (!_txMap.has(key)) { _txMap.set(key, { tanggal: p.tanggal || "", amount: 0 }); _txOrder.push(key); }
    _txMap.get(key).amount += (p.amount || 0);
  }));
  const payTx = _txOrder.map((k) => _txMap.get(k));
  // Pembayaran Rekon Bank yang SUDAH dialokasikan ikut Riwayat (porsi TERALOKASI
  // saja; unallocated tetap terpisah). Rekon tersimpan di sup.rekon_payments[] —
  // terpisah dari j.payments → tidak double-count.
  let _fAlloc = 0, _fTgl = "";
  (sup.rekon_payments || []).forEach((p) => {
    if (p.status === "reversed") return;
    const alloc = p.allocated != null ? p.allocated
      : (p.allocations || []).reduce((a, x) => a + (x.amount || 0), 0);
    if (alloc <= 0) return;
    if (isBankFee(p)) { _fAlloc += alloc; _fTgl = p.tanggal || _fTgl; return; }   // biaya admin: diringkas 1 baris
    payTx.push({ tanggal: p.tanggal || p.created_at || "", amount: alloc });
  });
  if (_fAlloc > 0) payTx.push({ tanggal: _fTgl, amount: _fAlloc });
  payTx.sort((a, b) => String(a.tanggal).localeCompare(String(b.tanggal)));
  const payRows = payTx.map((t, i) => `<div class="pay-row">
      <span class="pay-chk">&#10003;</span>
      <span class="pay-no">${String(i + 1).padStart(2, "0")}</span>
      <span class="pay-date2">${fDate(t.tanggal) || "-"}</span>
      <span class="pay-amt">${rp(t.amount)}</span>
    </div>`).join("");

  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${noDoc}</title>
  <style>
    ${DOC_BASE_CSS}
    body { font-size: 12px; }
    .doc-sheet { padding: 0; max-width: 210mm; }
    .dr-kr { margin: 4px 0 10px; font-size: 13px; } .dr-kr b { color:${DOC_BRAND.ink}; }
    .dr-meta { display:flex; justify-content:space-between; font-size:11px; color:${DOC_BRAND.muted}; margin-bottom:8px; }
    .dr-sec { font-size:11px; font-weight:800; color:${DOC_BRAND.ink}; letter-spacing:.4px; margin:16px 0 6px; text-transform:uppercase; }
    table.dr { width:100%; border-collapse:collapse; }
    table.dr th { text-align:left; font-size:9px; text-transform:uppercase; letter-spacing:.3px; color:#334155; background:#f1f5f9; font-weight:700; padding:6px 8px; border-bottom:1.5px solid #cbd5e1; }
    table.dr th.r { text-align:right; } table.dr th.c { text-align:center; }
    table.dr td { padding:6px 8px; font-size:10px; border-bottom:1px solid ${DOC_BRAND.line}; vertical-align:top; }
    table.dr td.c { text-align:center; } table.dr td.r { text-align:right; white-space:nowrap; }
    table.dr .dr-note { font-size:8px; color:${DOC_BRAND.muted}; margin-top:2px; }
    table.dr tfoot td { border-top:2px solid #334155; border-bottom:none; font-weight:800; font-size:11px; padding:7px 8px; }
    /* Header Tag/Judul Kelompok: pembatas navy + aksen gold (bukan row unit biasa) */
    table.dr tr.dr-tag td { background:${DOC_BRAND.navy}; color:#ffffff; font-weight:800; font-size:10.5px; letter-spacing:.6px; text-transform:uppercase; padding:8px 11px; border-left:4px solid ${DOC_BRAND.gold}; border-bottom:none; }
    /* Sub-row biaya tambahan: indent + aksen gold tipis, hemat ruang */
    table.dr tr.dr-add td { padding:3px 8px; background:#fbf7ef; border-bottom:1px solid ${DOC_BRAND.line}; }
    table.dr tr.dr-add .dr-add-lbl { padding-left:18px; font-size:9px; font-weight:600; color:#8a6d1f; border-left:2px solid ${DOC_BRAND.gold}; }
    table.dr tr.dr-add td.r { font-size:9px; font-weight:700; color:${DOC_BRAND.ink}; }
    .dr-pel { color:#065f46; }
    .dr-sum { width:62%; max-width:340px; margin:12px 0 0 auto; }
    .dr-sum .row { display:flex; justify-content:space-between; padding:6px 2px; font-size:12px; border-bottom:1px solid ${DOC_BRAND.line}; }
    .dr-sum .row span:last-child { font-weight:700; color:${DOC_BRAND.ink}; }
    .dr-sum .row.tot { border-top:2px solid ${DOC_BRAND.navy}; border-bottom:none; margin-top:2px; padding-top:8px; }
    .dr-sum .row.tot span { font-size:15px; font-weight:900; }
    .dr-status { display:inline-block; font-size:11px; font-weight:800; border-radius:6px; padding:3px 12px; }
    .dr-status.y { background:#d1fae5; color:#065f46; } .dr-status.n { background:#fef2f2; color:#991b1b; }

    /* ── Section header dgn gold accent bar ── */
    .dr-sec2 { display:flex; align-items:center; gap:8px; margin:18px 0 8px; }
    .dr-sec2 .bar { width:4px; height:15px; background:${DOC_BRAND.gold}; border-radius:2px; flex-shrink:0; }
    .dr-sec2 .txt { font-size:11px; font-weight:800; color:${DOC_BRAND.ink}; letter-spacing:.5px; text-transform:uppercase; }

    /* ── Riwayat Pembayaran (list transaksi aktual, cocok rekening koran) ── */
    .pay-box { border:1px solid ${DOC_BRAND.line}; border-radius:9px; overflow:hidden; }
    .pay-box .pay-head { background:${DOC_BRAND.paperMist}; border-bottom:1px solid ${DOC_BRAND.line}; border-top:3px solid ${DOC_BRAND.gold}; padding:6px 14px; display:flex; align-items:center; gap:10px; }
    .pay-box .pay-head span { font-size:8.5px !important; font-weight:700 !important; color:#334155 !important; letter-spacing:.4px; text-transform:uppercase; }
    .pay-row { display:flex; align-items:center; gap:10px; padding:8px 14px; border-bottom:1px solid #eef0f4; }
    .pay-row:last-child { border-bottom:none; }
    .pay-chk { color:${DOC_BRAND.gold}; font-weight:900; font-size:12px; width:13px; flex-shrink:0; text-align:center; }
    .pay-no { font-weight:800; color:${DOC_BRAND.navy}; font-size:11px; width:26px; flex-shrink:0; }
    .pay-date2 { font-weight:700; color:${DOC_BRAND.ink}; font-size:11.5px; flex:1; letter-spacing:.2px; white-space:nowrap; }
    .pay-amt { font-weight:800; color:${DOC_BRAND.ink}; font-size:11.5px; text-align:right; white-space:nowrap; min-width:108px; }
    .pay-empty { padding:12px 14px; color:${DOC_BRAND.muted}; font-size:10px; text-align:center; }
    .pay-total { display:flex; align-items:center; gap:10px; padding:9px 14px; border-top:2px solid ${DOC_BRAND.navy}; background:${DOC_BRAND.paperMist}; }
    .pay-total .pay-chk { font-size:13px; }
    .pay-total-lbl { flex:1; font-weight:900; font-size:11.5px; color:${DOC_BRAND.navy}; letter-spacing:.3px; text-transform:uppercase; }
    .pay-total-amt { font-weight:900; font-size:13.5px; color:${DOC_BRAND.ink}; white-space:nowrap; }

    /* ── Ringkasan (hierarki jelas, Sisa dominan) ── */
    .sum2 { width:64%; max-width:348px; margin:10px 0 0 auto; }
    .sum2-line { display:flex; justify-content:space-between; align-items:baseline; padding:7px 2px; border-bottom:1px solid ${DOC_BRAND.line}; }
    .sum2-k { font-size:10.5px; color:#333; font-weight:600; letter-spacing:.3px; text-transform:uppercase; }
    .sum2-v { font-size:12.5px; font-weight:700; color:${DOC_BRAND.ink}; white-space:nowrap; }
    .sum2-sisa { margin-top:10px; background:${DOC_BRAND.navy}; border-radius:9px; padding:13px 16px; }
    .sum2-sisa-k { font-size:9.5px; font-weight:700; letter-spacing:.7px; color:#e8c98a; text-transform:uppercase; }
    .sum2-sisa-v { font-size:23px; font-weight:900; color:#ffffff; margin-top:2px; line-height:1.05; }
    .sum2-badge { display:inline-block; margin-top:10px; font-size:10px; font-weight:800; border-radius:6px; padding:4px 13px; letter-spacing:.5px; }
    .sum2-badge.y { background:#e8c98a; color:${DOC_BRAND.navyDeep}; }
    .sum2-badge.n { background:#ffffff; color:${DOC_BRAND.navy}; }

    @page { size:A4 portrait; margin:10mm; }
    @media print { @page { size:A4 portrait; margin:10mm; } }
  </style></head><body>
  <div class="doc-sheet">
    ${docHeader({ docTitle: "REKAP PEKERJAAN & PEMBAYARAN DRIVER" })}
    <div class="dr-kr">Kepala Rombongan : <b>${esc(sup.nama || "-")}</b></div>
    <div class="dr-meta"><span>No. Dokumen: <b>${noDoc}</b></span><span>Tanggal: <b>${tgl}</b> &middot; ${jobs.length} unit</span></div>

    <div class="dr-sec">Rincian Pekerjaan</div>
    <table class="dr">
      <thead><tr><th class="c" style="width:26px">No</th><th>Nopol / Unit</th><th>Rute</th><th class="r" style="width:120px">Ongkos</th></tr></thead>
      <tbody>${jobRows}</tbody>
      <tfoot><tr><td colspan="3" class="r">TOTAL ONGKOS</td><td class="r">${rp(gHarga)}</td></tr></tfoot>
    </table>

    <div class="dr-sec2"><span class="bar"></span><span class="txt">Riwayat Pembayaran</span></div>
    <div class="pay-box">
      <div class="pay-head"><span class="pay-chk"></span><span class="pay-no">No.</span><span class="pay-date2">Tanggal Transfer</span><span class="pay-amt">Nominal</span></div>
      ${payRows || `<div class="pay-empty">Belum ada pembayaran</div>`}
      <div class="pay-total">
        <span class="pay-chk">&#10003;</span>
        <span class="pay-total-lbl">Total Pembayaran</span>
        <span class="pay-total-amt">${rp(gBayar)}</span>
      </div>
    </div>

    <div class="dr-sec2"><span class="bar"></span><span class="txt">Ringkasan</span></div>
    <div class="sum2">
      <div class="sum2-line"><span class="sum2-k">Total Ongkos</span><span class="sum2-v">${rp(gHarga)}</span></div>
      <div class="sum2-line"><span class="sum2-k">Total Pembayaran</span><span class="sum2-v">${rp(gBayar)}</span></div>
      <div class="sum2-sisa">
        <div class="sum2-sisa-k">Sisa Pembayaran</div>
        <div class="sum2-sisa-v">${rp(gSisa)}</div>
        <span class="sum2-badge ${lunas ? "y" : "n"}">${lunas ? "&#10003; STATUS: LUNAS" : "STATUS: BELUM LUNAS"}</span>
      </div>
    </div>
    ${docFooter({ docNo: `Rekap Driver ${noDoc}` })}
  </div>
  <script>window.onload=()=>window.print()<\/script>
  </body></html>`;
  const w = window.open("", "aal_print"); w.document.write(html); w.document.close();
}

/* ── util ── */
function fRp(n) { return "Rp " + (Number(n) || 0).toLocaleString("id-ID"); }
function pNum(s) { const n = parseInt(String(s || "").replace(/[^0-9]/g, ""), 10); return isNaN(n) ? 0 : n; }
function onlyDigits(s) { return String(s || "").replace(/[^0-9]/g, ""); }
function fmtRpInput(s) { const d = onlyDigits(s); return d ? Number(d).toLocaleString("id-ID") : ""; }
function todayStr() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; }
function fDate(s) { if (!s) return ""; const [y, m, d] = String(s).slice(0, 10).split("-"); if (!y || !m || !d) return s; return `${d}/${m}/${y}`; }
function statusOf(job) { if ((job.sisa || 0) <= 0) return "lunas"; if ((job.total_terbayar || 0) > 0) return "sebagian"; return "belum"; }

/* ── style tokens (dark financial) ── */
const C = { bg: "#0d1117", card: "#161b22", line: "#21262d", inpBg: "#0d1117", inpLine: "#30363d",
  ink: "#e6edf3", mute: "#8b949e", gold: "#EF9F27", green: "#3fb950", yellow: "#e6b450", red: "#f85149", blue: "#58a6ff" };
const I = { background: C.inpBg, border: `1px solid ${C.inpLine}`, borderRadius: 10, padding: "12px 14px", color: C.ink, fontSize: 16, outline: "none", width: "100%", fontFamily: "inherit", boxSizing: "border-box" };
const L = { fontSize: 11, color: C.mute, display: "block", marginBottom: 5, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".4px" };
const BTN = { padding: "13px 18px", borderRadius: 10, border: "none", background: C.gold, color: "#1a1208", fontWeight: 800, fontSize: 15, cursor: "pointer", minHeight: 48 };
const BTN_GHOST = { padding: "11px 16px", borderRadius: 10, border: `1px solid ${C.inpLine}`, background: "none", color: "#c9d1d9", fontWeight: 700, fontSize: 14, cursor: "pointer", minHeight: 44 };

const ST = { belum: { t: "Belum Bayar", c: C.red, bg: "#2d1214" }, sebagian: { t: "Sebagian", c: C.yellow, bg: "#2a2410" }, lunas: { t: "Lunas", c: C.green, bg: "#0d2818" } };
function Badge({ status }) {
  const m = ST[status] || ST.belum;
  return <span style={{ fontSize: 11, fontWeight: 800, color: m.c, background: m.bg, borderRadius: 20, padding: "3px 10px", whiteSpace: "nowrap" }}>{m.t}</span>;
}

// Status operasional dari backend (draft/belum/sebagian/supplier_terbayar/closed).
const ST_OPS = {
  draft: { t: "Draft · Harga Belum Lengkap", c: C.mute, bg: "#1a1f2e" },
  belum: { t: "Belum Dibayar", c: C.red, bg: "#2d1214" },
  sebagian: { t: "Sebagian Dibayar", c: C.yellow, bg: "#2a2410" },
  supplier_terbayar: { t: "Supplier Terbayar · Pajak Belum Selesai", c: C.gold, bg: "#2a1f0d" },
  closed: { t: "CLOSED", c: C.green, bg: "#0d2818" },
};
function StatusPill({ job }) {
  const m = ST_OPS[job.status] || ST_OPS[statusOf(job)] || ST_OPS.belum;
  return <span style={{ fontSize: 10.5, fontWeight: 800, color: m.c, background: m.bg, borderRadius: 20, padding: "3px 9px", whiteSpace: "nowrap" }}>{m.t}</span>;
}

export default function SupplierPage() {
  const adminPin = typeof window !== "undefined" ? (localStorage.getItem("aal_admin_pin") || "") : "";
  const headers = { "x-admin-pin": adminPin };

  const [query, setQuery] = useState("");
  const [dropdown, setDropdown] = useState([]);
  const [selected, setSelected] = useState(null);
  const debounceRef = useRef(null);
  const selectingRef = useRef(false); // lagi klik saran → jangan auto-bikin baru
  const autoSaveTimer = useRef(null);
  const [toast, setToast] = useState("");
  const [listRefreshTick, setListRefreshTick] = useState(0);
  const flash = (msg) => { setToast(msg); setTimeout(() => setToast(""), 2400); };

  const [tab, setTab] = useState("pembayaran"); // default: Pembayaran (dipakai tiap hari)
  const [filter, setFilter] = useState("semua");
  const [menuOpen, setMenuOpen] = useState(false);
  const [showRekonLap, setShowRekonLap] = useState(false);   // laporan rekonsiliasi bank (baca-saja)
  const [financeOpen, setFinanceOpen] = useState(false);   // Rekap Keuangan (Enterprise Finance) — tampilan baru, tidak menggantikan yang lama
  const [idCopied, setIdCopied] = useState(false);
  // Rekap supplier: No. Dokumen (auto/manual) + cetak / simpan ke Histori Dokumen
  const [rekapOpen, setRekapOpen] = useState(false);
  const [rekapNo, setRekapNo] = useState("");
  const [rekapProjSet, setRekapProjSet] = useState(() => new Set());   // projek yang ikut dicetak (klik untuk pilih; bisa lebih dari satu)
  const [rekapSel, setRekapSel] = useState(() => new Set()); // id unit yang dicentang utk dicetak/simpan
  const [rekapSaving, setRekapSaving] = useState(false);
  const [rekapWaBusy, setRekapWaBusy] = useState(false);
  const [formatChooser, setFormatChooser] = useState(null); // { jobs, noDoc, tgl } saat pilih format cetak
  const [rekapTgl, setRekapTgl] = useState("");             // tanggal laporan (bisa diubah manual)
  // Grup projek milik supplier (id projek + "_none" untuk unit tanpa projek), urut sesuai daftar projek.
  const groupIdsOf = (sup) => {
    const ids = (sup?.projects || []).map((p) => p.id);
    if ((sup?.jobs || []).some((j) => !j.project_id || !ids.includes(j.project_id))) ids.push("_none");
    return ids;
  };
  const groupKey = (j, ids) => (j.project_id && ids.includes(j.project_id) ? j.project_id : "_none");
  const openRekap = () => {
    setMenuOpen(false); setRekapNo(supplierAutoDocNo()); setRekapTgl(todayStr());
    setRekapProjSet(new Set(groupIdsOf(selected)));
    setRekapSel(new Set((selected?.jobs || []).map((j) => j.id))); // default: semua unit dicentang
    setRekapOpen(true);
  };
  // Unit dalam scope projek terpilih (buat ditampilkan di checklist).
  const rekapJobs = () => {
    const all = selected?.jobs || [];
    const ids = groupIdsOf(selected);
    return ids.length <= 1 ? all : all.filter((j) => rekapProjSet.has(groupKey(j, ids)));
  };
  // Klik projek = ikut / tidak ikut dicetak. Unit projek yang baru dipilih otomatis dicentang, yang dilepas ikut tercabut.
  const toggleRekapProj = (gid) => {
    const ids = groupIdsOf(selected);
    const next = new Set(rekapProjSet);
    const on = !next.has(gid);
    on ? next.add(gid) : next.delete(gid);
    setRekapProjSet(next);
    const unitIds = (selected?.jobs || []).filter((j) => groupKey(j, ids) === gid).map((j) => j.id);
    setRekapSel((cur) => { const n = new Set(cur); unitIds.forEach((id) => (on ? n.add(id) : n.delete(id))); return n; });
  };
  const setAllRekapProj = (on) => {
    const ids = groupIdsOf(selected);
    setRekapProjSet(on ? new Set(ids) : new Set());
    setRekapSel(on ? new Set((selected?.jobs || []).map((j) => j.id)) : new Set());
  };
  const rekapProjAll = () => { const ids = groupIdsOf(selected); return ids.every((g) => rekapProjSet.has(g)); };
  const toggleRekapUnit = (id) => setRekapSel((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  // Unit final yang benar-benar dicetak/disimpan = scope ∩ dicentang.
  const chosenJobs = () => rekapJobs().filter((j) => rekapSel.has(j.id));
  const rekapProjName = () => {
    const ids = groupIdsOf(selected);
    return ids.filter((g) => rekapProjSet.has(g)).map((g) => (g === "_none" ? "Tanpa projek" : ((selected?.projects || []).find((p) => p.id === g)?.nama || ""))).filter(Boolean).join(", ");
  };
  // Kirim rekap sebagai gambar tajam lewat WhatsApp (Web Share; fallback unduh). Tidak menyimpan ke histori.
  const kirimRekapWa = async () => {
    if (!selected) return;
    const jobs = chosenJobs();
    if (!jobs.length) { flash("Centang minimal 1 unit dulu"); return; }
    setRekapWaBusy(true);
    try {
      const hasil = await imageSupplierA4(selected, jobs, rekapNo.trim() || supplierAutoDocNo(), rekapTgl);
      if (hasil === "diunduh") flash("Gambar diunduh — kirim dari galeri/unduhan lewat WhatsApp");
    } catch (e) { flash("Gagal membuat gambar. Coba lagi."); }
    setRekapWaBusy(false);
  };
  const saveRekapHistori = async () => {
    if (!selected) return;
    const jobs = chosenJobs();
    if (!jobs.length) { flash("Centang minimal 1 unit dulu"); return; }
    setRekapSaving(true);
    try {
      const gHarga = jobs.reduce((s, j) => s + (j.total_harga || 0), 0);
      const gBayar = jobs.reduce((s, j) => s + (j.total_terbayar || 0), 0);
      const noDoc = (rekapNo.trim() || supplierAutoDocNo());
      const suffix = rekapProjAll() ? "" : ` · ${rekapProjName()}`;
      await axios.post(`${API}/admin/doc-history`, {
        jenis: "supplier", no_dokumen: noDoc, customer: selected.nama || "",
        judul: `${selected.nama || "-"}${suffix} · ${jobs.length} unit · Rp ${gHarga.toLocaleString("id-ID")}`,
        meta: { supplier_nama: selected.nama, no_dokumen: noDoc, tanggal: rekapTgl, total_harga: gHarga, total_terbayar: gBayar, sisa: gHarga - gBayar, jumlah_unit: jobs.length, projek: rekapProjAll() ? "Semua" : rekapProjName() },
        units: jobs,
      }, { headers });
      flash("✓ Rekap supplier disimpan ke Histori Dokumen");
      setRekapOpen(false);
    } catch { flash("Gagal menyimpan rekap"); } finally { setRekapSaving(false); }
  };

  // search supplier — instan (internet banking style), tanpa klik Search
  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    if (query.length < 1) { setDropdown([]); return; }
    debounceRef.current = setTimeout(async () => {
      try { const r = await axios.get(`${API}/admin/suppliers`, { params: { q: query }, headers }); setDropdown(r.data.items || []); }
      catch { setDropdown([]); }
    }, 250);
    return () => clearTimeout(debounceRef.current);
    // eslint-disable-next-line
  }, [query, listRefreshTick]);

  const reloadSelected = async (id) => {
    try { const r = await axios.get(`${API}/admin/suppliers/${id}`, { headers }); setSelected(r.data); }
    catch { flash("Gagal memuat data supplier"); }
  };
  const selectSupplier = async (s) => { clearTimeout(autoSaveTimer.current); setDropdown([]); setQuery(s.nama); setPaySel({}); await reloadSelected(s.id); };
  const createOrOpenSupplier = async () => {
    if (!query.trim()) { flash("Masukkan nama supplier dulu"); return; }
    try {
      const r = await axios.post(`${API}/admin/suppliers`, { nama: query.trim() }, { headers });
      setQuery(r.data.nama); await reloadSelected(r.data.id); setListRefreshTick((t) => t + 1); flash("Supplier tersimpan");
    } catch (e) { flash(e?.response?.data?.detail || "Gagal simpan supplier"); }
  };
  // Auto-simpan: selesai ngetik nama baru (blur/Enter) langsung kesimpen —
  // nggak perlu klik tombol. Kalau namanya udah ada, langsung dibuka (backend
  // create_supplier balikin yang sudah ada, jadi nggak dobel). Delay biar klik
  // dropdown menang.
  const autoSaveSupplier = () => {
    clearTimeout(autoSaveTimer.current);
    autoSaveTimer.current = setTimeout(() => {
      if (selectingRef.current) { selectingRef.current = false; return; } // baru klik saran
      const nama = query.trim();
      if (selected || nama.length < 2) return;
      const exact = dropdown.find((s) => (s.nama || "").trim().toLowerCase() === nama.toLowerCase());
      if (exact) { selectSupplier(exact); return; }
      // Masih ada saran yg cocok → jangan bikin nama setengah jadi. User tinggal
      // klik saran, atau tekan tombol "+ Buat / Buka" kalau memang mau bikin baru.
      if (dropdown.length > 0) return;
      createOrOpenSupplier();
    }, 250);
  };

  const jobs = useMemo(() => selected?.jobs || [], [selected]);
  const unpaidJobs = useMemo(() => jobs.filter((j) => (j.sisa || 0) > 0), [jobs]);
  const lastPayDate = useMemo(() => {
    let d = "";
    jobs.forEach((j) => (j.payments || []).forEach((p) => { if ((p.tanggal || "") > d) d = p.tanggal; }));
    return d;
  }, [jobs]);

  /* ═══ TAB PEMBAYARAN (Mekari-style: pilih tagihan → 1 nominal → alokasi) ═══ */
  const [paySel, setPaySel] = useState({}); // job_id -> true
  const [payAmount, setPayAmount] = useState("");
  const [payTanggal, setPayTanggal] = useState(todayStr());
  const [payMetode, setPayMetode] = useState("Transfer");
  const [payBank, setPayBank] = useState("");
  const [payRef, setPayRef] = useState("");
  const [payCatatan, setPayCatatan] = useState("");
  const [payBukti, setPayBukti] = useState(null);
  const [paySaving, setPaySaving] = useState(false);
  const payFileRef = useRef();

  // Toggle/set pajak per tagihan → langsung persist (backend recompute), lalu
  // reload supaya summary & angka update live. Fase 1 backend yang hitung.
  const [pajakBusy, setPajakBusy] = useState("");
  const toggleJobPajak = async (jobId, patch) => {
    if (!selected) return;
    setPajakBusy(jobId);
    try {
      await axios.patch(`${API}/admin/suppliers/${selected.id}/jobs/${jobId}/pajak`, patch, { headers });
      await reloadSelected(selected.id); setListRefreshTick((t) => t + 1);
    } catch (e) { flash(e?.response?.data?.detail || "Gagal ubah pajak"); }
    finally { setPajakBusy(""); }
  };

  // Grand total pajak-aware (client-side dari jobs; tiap job sudah bawa field
  // total_invoice/pph23/net_transfer dari backend Fase 1).
  const grandTax = useMemo(() => {
    const g = { invoice: 0, pph23: 0, net: 0, terbayar: 0, sisa_transfer: 0 };
    (selected?.jobs || []).forEach((j) => {
      g.invoice += j.total_invoice != null ? j.total_invoice : (j.total_harga || 0);
      g.pph23 += j.pph23 || 0;
      g.net += j.net_transfer != null ? j.net_transfer : (j.total_harga || 0);
      g.terbayar += j.total_terbayar || 0;
      g.sisa_transfer += j.sisa_transfer != null ? j.sisa_transfer : (j.sisa || 0);
    });
    return g;
  }, [selected]);

  const selectedPayJobs = useMemo(() => unpaidJobs.filter((j) => paySel[j.id]), [unpaidJobs, paySel]);
  const totalSelSisa = useMemo(() => selectedPayJobs.reduce((s, j) => s + (j.sisa || 0), 0), [selectedPayJobs]);
  const allUnpaidChecked = unpaidJobs.length > 0 && unpaidJobs.every((j) => paySel[j.id]);

  const togglePay = (id) => setPaySel((s) => ({ ...s, [id]: !s[id] }));
  const selectAllUnpaid = () => {
    if (allUnpaidChecked) { setPaySel({}); return; }
    const n = {}; unpaidJobs.forEach((j) => { n[j.id] = true; }); setPaySel(n);
  };
  // Quick payment
  const qpLunas = () => setPayAmount(String(totalSelSisa));
  const qpDP = (pct) => setPayAmount(String(Math.round(totalSelSisa * pct)));
  const qpManual = () => setPayAmount("");

  const doBatchPay = async () => {
    const ids = selectedPayJobs.map((j) => j.id);
    if (!ids.length) { flash("Centang tagihan yang mau dibayar dulu"); return; }
    const amt = pNum(payAmount);
    if (amt <= 0) { flash("Isi / pilih nominal pembayaran dulu"); return; }
    setPaySaving(true);
    try {
      const fd = new FormData();
      fd.append("job_ids", ids.join(","));
      fd.append("amount", String(amt));
      fd.append("tanggal", payTanggal || todayStr());
      fd.append("metode", payMetode);
      fd.append("bank", payBank.trim());
      fd.append("no_referensi", payRef.trim());
      fd.append("catatan", payCatatan.trim());
      if (payBukti) fd.append("bukti", payBukti);
      // 1 transfer bank = 1 transaksi (batch_id) → dialokasikan ke tagihan terpilih (waterfall thd Sisa Transfer)
      const r = await axios.post(`${API}/admin/suppliers/${selected.id}/pay-batch`, fd, { headers });
      setPaySel({}); setPayAmount(""); setPayBank(""); setPayRef(""); setPayCatatan(""); setPayBukti(null); if (payFileRef.current) payFileRef.current.value = "";
      await reloadSelected(selected.id);   // update total/sisa/status tanpa refresh halaman
      setListRefreshTick((t) => t + 1);
      const applied = (r.data?.applied || []).length;
      flash(r.data?.bukti_warning ? `Pembayaran tersimpan, tapi ⚠️ ${r.data.bukti_warning}` : `Pembayaran ${fRp(r.data?.total_dibayar || amt)} tersimpan → ${applied} tagihan diupdate`);
    } catch (e) { flash(e?.response?.data?.detail || "Gagal simpan pembayaran"); }
    finally { setPaySaving(false); }
  };

  /* ═══ Tambah unit manual (modal) ═══ */
  const blankJobForm = { vehicle_type: "", nopol: "", no_rangka: "", asal_kota: "", tujuan_kota: "", total_harga: "", catatan: "", tanggal: todayStr(), no_invoice_supplier: "" };
  const [manualOpen, setManualOpen] = useState(false);
  const [jobForm, setJobForm] = useState(blankJobForm);
  const [jobSaving, setJobSaving] = useState(false);
  // Pilihan projek tujuan saat Tarik / Tambah unit. "" = projek aktif (otomatis),
  // "__new__" = bikin projek baru dgn nama manual, atau id projek yg sudah ada.
  const [jobProjSel, setJobProjSel] = useState("");
  const [jobProjNew, setJobProjNew] = useState("");
  // Tag/Judul Kelompok laporan (pembatas visual PDF) — TERPISAH dari Scope Project.
  const [jobTag, setJobTag] = useState("");
  const resetProjPicker = () => { setJobProjSel(""); setJobProjNew(""); setJobTag(""); };
  // Input Tag/Judul Kelompok — dipakai di modal Tarik & Tambah Manual.
  const renderTagInput = () => (
    <div>
      <div style={{ ...L }}>Tag / Judul Kelompok Laporan <span style={{ textTransform: "none", fontWeight: 400 }}>(opsional)</span></div>
      <input style={I} value={jobTag} onChange={(e) => setJobTag(e.target.value)} placeholder="mis. Pengiriman Sulawesi 0001 / BL 02/SLS-14B" data-testid="sup-job-tag" list="sup-tag-list" />
      {(() => { const tags = [...new Set((selected?.jobs || []).map((j) => (j.tag || "").trim()).filter(Boolean))]; return tags.length ? <datalist id="sup-tag-list">{tags.map((t) => <option key={t} value={t} />)}</datalist> : null; })()}
      <div style={{ fontSize: 11, color: C.mute, marginTop: 4 }}>Cuma pembatas/judul kelompok di PDF. Tidak mengubah harga, total, atau pembayaran.</div>
    </div>
  );
  // Kembalikan project_id tujuan. Kalau user pilih "Projek Baru", bikin dulu lalu
  // pakai id-nya. Throw kalau nama projek baru kosong (biar handler batal).
  const resolveTargetProjectId = async () => {
    if (jobProjSel === "__new__") {
      const nm = jobProjNew.trim();
      if (!nm) { flash("Isi nama projek baru dulu"); const err = new Error("nama projek kosong"); err.__projErr = true; throw err; }
      const r = await axios.post(`${API}/admin/suppliers/${selected.id}/projects`, { nama: nm }, { headers });
      return r.data?.id || null;
    }
    return jobProjSel || null; // "" -> backend pilih projek aktif
  };
  // Dropdown pilih/ketik projek — dipakai di modal Tarik & Tambah Manual.
  const renderProjPicker = () => (
    <div>
      <div style={{ ...L }}>Masukkan ke Projek</div>
      <select style={I} value={jobProjSel} onChange={(e) => setJobProjSel(e.target.value)} data-testid="sup-job-proj">
        <option value="">📂 Projek aktif (otomatis)</option>
        {(selected?.projects || []).map((p) => <option key={p.id} value={p.id}>📁 {p.nama}</option>)}
        <option value="__new__">➕ Projek Baru (ketik nama)…</option>
      </select>
      {jobProjSel === "__new__" && (
        <input style={{ ...I, marginTop: 8 }} placeholder="Nama projek baru (mis. Proyek Tambang Berau / PT San Traktor)"
          value={jobProjNew} onChange={(e) => setJobProjNew(e.target.value)} data-testid="sup-job-proj-new" autoFocus />
      )}
    </div>
  );
  const addJob = async () => {
    if (!selected) return;
    const harga = pNum(jobForm.total_harga);
    if (harga <= 0) { flash("Total harga wajib diisi"); return; }
    setJobSaving(true);
    try {
      const projectId = await resolveTargetProjectId();
      await axios.post(`${API}/admin/suppliers/${selected.id}/jobs`, {
        vehicle_type: jobForm.vehicle_type.trim(), nopol: jobForm.nopol.trim(), no_rangka: jobForm.no_rangka.trim(),
        asal_kota: jobForm.asal_kota.trim(), tujuan_kota: jobForm.tujuan_kota.trim(),
        total_harga: harga, catatan: jobForm.catatan.trim(), tanggal: jobForm.tanggal || todayStr(),
        no_invoice_supplier: (jobForm.no_invoice_supplier || "").trim(),
        project_id: projectId, tag: jobTag.trim(),
      }, { headers });
      setJobForm(blankJobForm); setManualOpen(false); resetProjPicker();
      await reloadSelected(selected.id); setListRefreshTick((t) => t + 1); flash("Unit ditambahkan");
    } catch (e) { if (!e?.__projErr) flash(e?.response?.data?.detail || "Gagal tambah unit"); }
    finally { setJobSaving(false); }
  };

  /* ═══ Upload Invoice Supplier (dibaca AI → cek → masuk Tagihan) ═══ */
  const [invOpen, setInvOpen] = useState(false);
  const [invBusy, setInvBusy] = useState(false);
  const [invRows, setInvRows] = useState(null); // null = belum dibaca
  const [invMeta, setInvMeta] = useState({});
  const [invSaving, setInvSaving] = useState(false);
  const [invErr, setInvErr] = useState("");
  const [invErrs, setInvErrs] = useState([]);          // daftar kesalahan validasi dari server (impor ditolak, tidak ada yang tersimpan)
  const [invKey, setInvKey] = useState("");            // kunci idempotensi: tombol simpan boleh ditekan ulang tanpa menggandakan tagihan
  const [invIzinSelisih, setInvIzinSelisih] = useState(false);
  const [invHist, setInvHist] = useState(null);        // riwayat impor supplier (dibuka lewat tombol)
  const newKey = () => { try { return (crypto && crypto.randomUUID) ? crypto.randomUUID() : `k-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`; } catch { return `k-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`; } };
  const bukaRiwayatImpor = async () => {
    if (!selected) return;
    try { const r = await axios.get(`${API}/admin/suppliers/${selected.id}/import-riwayat`, { headers }); setInvHist(r.data); }
    catch { flash("Gagal memuat riwayat impor"); }
  };
  const [batalBusy, setBatalBusy] = useState(false);
  // Batalkan batch impor: preview dampak -> diblokir bila ada pembayaran/alokasi -> alasan + konfirmasi admin -> hapus HANYA unit batch itu (jejak audit tersimpan)
  const batalkanBatch = async (h) => {
    if (!selected || batalBusy) return;
    setBatalBusy(true);
    try {
      const pv = (await axios.get(`${API}/admin/suppliers/${selected.id}/import-riwayat/${encodeURIComponent(h.key)}/batal-preview`, { headers })).data;
      if (pv.sudah_dibatalkan) { flash("Batch ini sudah dibatalkan"); await bukaRiwayatImpor(); return; }
      if (!pv.boleh) {
        window.alert(`Pembatalan batch ${pv.batch_no} DIBLOKIR karena:\n\n${(pv.blokir || []).map((b) => `• ${b.unit}: ${b.alasan.join("; ")}`).join("\n")}\n\nTidak ada data yang diubah. Hapus atau koreksi unit satu per satu bila memang perlu.`);
        return;
      }
      const alasan = window.prompt(`Batalkan batch ${pv.batch_no}?\n\n${pv.dampak.jumlah_unit} unit akan dihapus dan total tagihan berkurang ${fRp(pv.dampak.total_tagihan)}.\nTidak ada pembayaran/transaksi yang dihapus. Salinan unit disimpan sebagai jejak audit.\n\nIsi alasan pembatalan (min. 5 huruf):`);
      if (!alasan || alasan.trim().length < 5) { flash("Pembatalan dibatalkan"); return; }
      if (!window.confirm(`Konfirmasi: hapus ${pv.dampak.jumlah_unit} unit batch ${pv.batch_no}?`)) return;
      await axios.post(`${API}/admin/suppliers/${selected.id}/import-riwayat/${encodeURIComponent(h.key)}/batalkan`, { konfirmasi: true, alasan: alasan.trim() }, { headers });
      flash(`Batch ${pv.batch_no} dibatalkan`);
      await reloadSelected(selected.id); setListRefreshTick((t) => t + 1); await bukaRiwayatImpor();
    } catch (e) {
      const d = e?.response?.data?.detail;
      flash(typeof d === "object" ? (d.pesan || "Pembatalan gagal") : (d || "Pembatalan gagal"));
    } finally { setBatalBusy(false); }
  };
  const rowTotal = (x) => pNum(x.harga_dasar) + (x.tambahan || []).reduce((a, t) => a + pNum(t.amount), 0);
  const [aiTest, setAiTest] = useState(null);
  const [aiTesting, setAiTesting] = useState(false);
  const tesAi = async () => {
    setAiTesting(true); setAiTest(null);
    try { const r = await axios.get(`${API}/admin/ai-check`, { headers, timeout: 45000 }); setAiTest(r.data); }
    catch (e) { setAiTest({ pesan: `Gagal menghubungi server aplikasi: ${e?.response?.data?.detail || e?.message || "?"}` }); }
    finally { setAiTesting(false); }
  };
  const openInv = () => {
    if (!selected) { flash("Pilih supplier dulu"); return; }
    setInvRows(null); setInvMeta({}); setInvErrs([]); setInvErr(""); setInvKey(""); setInvIzinSelisih(false); setInvHist(null); resetProjPicker(); setInvOpen(true);
  };
  const invInputRef = useRef(null);
  const [invFileName, setInvFileName] = useState("");
  const readInvoiceFile = async (file) => {
    if (!file) { setInvErr("File tidak diterima browser. Pilih lagi, atau coba buka aplikasi lewat Chrome."); return; }
    if (!selected) { setInvErr("Supplier belum dipilih."); return; }
    setInvFileName(`${file.name || "file"} (${Math.max(1, Math.round((file.size || 0) / 1024))} KB)`);
    setInvBusy(true); setInvRows(null); setInvErr(""); setInvErrs([]); setInvIzinSelisih(false); setInvKey(newKey());
    try {
      const fd = new FormData(); fd.append("file", file);
      const r = await axios.post(`${API}/admin/suppliers/${selected.id}/parse-invoice`, fd, { headers, timeout: 150000 });
      const rows = (r.data?.rows || []).map((x, i) => ({
        ...x, _k: i, pilih: !x.duplikat, konfPo: false,
        harga_dasar: String(x.harga_dasar != null ? x.harga_dasar : (x.total_harga || "")),
        tambahan: (x.tambahan || []).map((t) => ({ label: t.label, amount: String(t.amount) })),
      }));
      setInvRows(rows); setInvMeta({ no_invoice: r.data?.no_invoice, tanggal_invoice: r.data?.tanggal_invoice, total_invoice: r.data?.total_invoice, sumber: r.data?.sumber, sudah: r.data?.file_sudah_diimpor });
      if (!rows.length) flash("Tidak ada unit terbaca di invoice ini");
    } catch (e) {
      const d = e?.response?.data?.detail;
      const msg = (typeof d === "string" ? d : "") || (e?.code === "ECONNABORTED" ? "Waktu habis. Coba lagi atau pakai file lebih kecil." : (e?.message || "Gagal membaca invoice"));
      setInvErr(`${msg}${e?.response?.status ? ` (kode ${e.response.status})` : ""}`); flash("Gagal membaca invoice");
    }
    finally { setInvBusy(false); try { if (invInputRef.current) invInputRef.current.value = ""; } catch { /* abaikan */ } }
  };
  const updInv = (k, patch) => setInvRows((rs) => rs.map((x) => (x._k === k ? { ...x, ...patch } : x)));
  const invPicked = (invRows || []).filter((x) => x.pilih);
  const invSum = invPicked.reduce((a, x) => a + rowTotal(x), 0);
  // KONFIRMASI & SIMPAN: SATU permintaan atomik ke server (semua unit masuk, atau tidak satu pun). Aman ditekan ulang (kunci sama).
  const saveInvoiceRows = async () => {
    if (!selected || !invPicked.length || invSaving) return;
    setInvSaving(true); setInvErrs([]); setInvErr("");
    try {
      const projectId = await resolveTargetProjectId();
      const noInv = (invMeta.no_invoice || "").trim();
      const tglInv = /^\d{4}-\d{2}-\d{2}$/.test(invMeta.tanggal_invoice || "") ? invMeta.tanggal_invoice : "";
      const rows = invPicked.map((x) => ({
        vehicle_type: (x.vehicle_type || "").trim(), nopol: (x.nopol || "").trim(), no_rangka: (x.no_rangka || "").trim(),
        asal_kota: (x.asal_kota || "").trim(), tujuan_kota: (x.tujuan_kota || "").trim(), tanggal: x.tanggal || tglInv || "",
        harga_dasar: pNum(x.harga_dasar), tambahan: (x.tambahan || []).filter((t) => pNum(t.amount) > 0).map((t) => ({ label: t.label, amount: pNum(t.amount) })),
        catatan: (x.catatan || "").trim(),
      }));
      const r = await axios.post(`${API}/admin/suppliers/${selected.id}/import-invoice`, {
        key: invKey || newKey(), tag: jobTag.trim(), no_invoice: noInv, tanggal_invoice: tglInv, total_invoice: invMeta.total_invoice || 0,
        source: invMeta.sumber || {}, project_id: projectId || undefined, rows,
        izinkan_duplikat: invPicked.map((x, i) => (x.duplikat ? i : -1)).filter((i) => i >= 0),
        konfirmasi_po: invPicked.map((x, i) => (x.po_status === "kemungkinan" && x.konfPo ? i : -1)).filter((i) => i >= 0),
        izinkan_selisih_total: invIzinSelisih,
      }, { headers, timeout: 60000 });
      setInvOpen(false); setInvRows(null); resetProjPicker();
      await reloadSelected(selected.id); setListRefreshTick((t) => t + 1);
      flash(r.data?.sudah_diimpor ? `Impor ini sudah tersimpan sebelumnya (${r.data.batch_no}); tidak digandakan` : `${r.data.jumlah_unit} unit masuk ke Tagihan · batch ${r.data.batch_no}`);
    } catch (e) {
      if (e?.__projErr) { setInvSaving(false); return; }
      const d = e?.response?.data?.detail;
      if (d && typeof d === "object") { setInvErrs(d.errors || []); setInvErr(d.pesan || "Gagal menyimpan"); }
      else setInvErr(`${(typeof d === "string" ? d : "") || e?.message || "Gagal menyimpan"} Tidak ada unit yang tersimpan; boleh tekan Simpan lagi.`);
      flash("Impor belum tersimpan");
    } finally { setInvSaving(false); }
  };

  /* ═══ Tarik unit dari Order (modal) ═══ */
  const [tarikOpen, setTarikOpen] = useState(false);
  const [tarikOrders, setTarikOrders] = useState([]);
  const [tarikQ, setTarikQ] = useState("");
  const [tarikLoading, setTarikLoading] = useState(false);
  const [tarikSel, setTarikSel] = useState({});
  const [tarikSaving, setTarikSaving] = useState(false);
  const orderUnitsOf = (o) => {
    const arr = (Array.isArray(o.units) && o.units.length) ? o.units
      : [{ unit_id: "legacy", vehicle_type: o.vehicle_type, tipe_model: o.tipe_model, nopol: o.nopol, no_rangka: o.no_rangka }];
    return arr.map((u, i) => ({
      key: `${o.order_id}:${u.unit_id || u.nopol || i}`,
      vehicle_type: `${u.vehicle_type || ""}${u.tipe_model ? " " + u.tipe_model : ""}`.trim() || "Kendaraan",
      nopol: (u.nopol || "").toUpperCase(), no_rangka: (u.no_rangka || "").toUpperCase(),
      asal_kota: o.asal_kota || "", tujuan_kota: o.tujuan_kota || "", customer: o.customer_nama || "",
    }));
  };
  // Ambil order dari master admin PO. Kirim kata kunci ke server (q) biar
  // nyari di SELURUH order (bukan cuma 100 terbaru) — cocok no PO, no rangka,
  // nama pelanggan, asal/tujuan. Server nyari juga di dalam units[].
  const fetchTarik = async (qStr) => {
    setTarikLoading(true);
    try {
      const params = { limit: 500 };
      if (qStr && qStr.trim()) params.q = qStr.trim();
      const r = await axios.get(`${API}/admin/orders`, { headers, params });
      setTarikOrders(r.data?.items || []);
    } catch { flash("Gagal memuat order"); setTarikOrders([]); }
    finally { setTarikLoading(false); }
  };
  const openTarik = async () => {
    if (!selected) { flash("Pilih supplier dulu"); return; }
    setTarikOpen(true); setTarikSel({}); setTarikQ(""); resetProjPicker();
    fetchTarik("");
  };
  // Debounce: tiap ketik di search, cari ulang ke server (biar master penuh kepakai).
  useEffect(() => {
    if (!tarikOpen) return;
    const t = setTimeout(() => fetchTarik(tarikQ), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tarikQ, tarikOpen]);
  const toggleTarik = (row) => setTarikSel((s) => { const n = { ...s }; if (n[row.key]) delete n[row.key]; else n[row.key] = { ...row, total_harga: "" }; return n; });
  const setTarikHarga = (key, val) => setTarikSel((s) => ({ ...s, [key]: { ...s[key], total_harga: val } }));
  // Rute pembelian bisa diubah manual (mis. PO transit yang dilanjutkan supplier lain): awalnya dari PO.
  const setTarikRute = (key, field, val) => setTarikSel((s) => ({ ...s, [key]: { ...s[key], [field]: val } }));
  // Jasa tanpa rute (mis. HPP jasa serah terima port): kosongkan Asal-Tujuan, jelaskan di Keterangan.
  const kosongkanTarikRute = (key) => setTarikSel((s) => ({ ...s, [key]: { ...s[key], asal_kota: "", tujuan_kota: "" } }));
  const tarikRows = tarikOrders.flatMap(orderUnitsOf).filter((row) => {
    const q = tarikQ.trim().toLowerCase(); if (!q) return true;
    return `${row.nopol} ${row.no_rangka} ${row.vehicle_type} ${row.asal_kota} ${row.tujuan_kota} ${row.customer}`.toLowerCase().includes(q);
  });
  const tarikSelArr = Object.values(tarikSel);
  const tarikTotal = tarikSelArr.reduce((s, r) => s + pNum(r.total_harga), 0);
  const doTarik = async () => {
    const valid = tarikSelArr.filter((r) => pNum(r.total_harga) > 0);
    if (!valid.length) { flash("Centang unit & isi Total Harga (HPP) dulu"); return; }
    setTarikSaving(true);
    try {
      const projectId = await resolveTargetProjectId(); // bikin projek baru sekali (kalau dipilih)
      for (const r of valid) {
        await axios.post(`${API}/admin/suppliers/${selected.id}/jobs`, {
          vehicle_type: r.vehicle_type, nopol: r.nopol, no_rangka: r.no_rangka,
          asal_kota: String(r.asal_kota || "").trim(), tujuan_kota: String(r.tujuan_kota || "").trim(), total_harga: pNum(r.total_harga), catatan: String(r.catatan || "").trim(), tanggal: todayStr(),
          project_id: projectId, tag: jobTag.trim(),
        }, { headers });
      }
      setTarikOpen(false); setTarikSel({}); resetProjPicker();
      await reloadSelected(selected.id); setListRefreshTick((t) => t + 1); flash(`${valid.length} unit ditarik dari order`);
    } catch (e) { if (!e?.__projErr) flash(e?.response?.data?.detail || "Gagal tarik unit"); }
    finally { setTarikSaving(false); }
  };

  /* ═══ Detail unit (modal): riwayat + catat bayar/kompensasi + hapus ═══ */
  const [detailJob, setDetailJob] = useState(null); // job object
  const [dpTipe, setDpTipe] = useState("transfer");
  const [dpAmount, setDpAmount] = useState("");
  const [dpTanggal, setDpTanggal] = useState(todayStr());
  const [dpCatatan, setDpCatatan] = useState("");
  const [dpFile, setDpFile] = useState(null);
  const [dpKomp, setDpKomp] = useState({ vehicle: "", nounit: "", asal: "", tujuan: "" });
  const [dpSaving, setDpSaving] = useState(false);
  const dpFileRef = useRef();
  const openDetail = (job) => {
    setDetailJob(job); setDpTipe("transfer"); setDpAmount(""); setDpTanggal(todayStr()); setDpCatatan(""); setDpFile(null);
    setDpKomp({ vehicle: "", nounit: "", asal: "", tujuan: "" });
    setTbhLabel(""); setTbhAmount("");
    setDetailTag(job.tag || "");
  };
  const detailJobLive = useMemo(() => detailJob && jobs.find((j) => j.id === detailJob.id), [detailJob, jobs]);
  const setJobEntity = async (ent) => {
    const job = detailJob; if (!job || !selected) return;
    try {
      await axios.patch(`${API}/admin/suppliers/${selected.id}/jobs/${job.id}/entity`, { entity_id: ent }, { headers });
      await reloadSelected(selected.id);
    } catch (e) { flash(e?.response?.data?.detail || "Gagal set entitas"); }
  };
  const submitDetailPay = async () => {
    const job = detailJob; if (!job) return;
    const amt = pNum(dpAmount);
    if (amt <= 0) { flash("Jumlah bayar wajib diisi"); return; }
    setDpSaving(true);
    try {
      const fd = new FormData();
      fd.append("amount", amt); fd.append("catatan", dpCatatan.trim()); fd.append("tanggal", dpTanggal || todayStr()); fd.append("tipe", dpTipe);
      if (dpTipe === "kompensasi") {
        fd.append("kompensasi_vehicle_type", dpKomp.vehicle.trim()); fd.append("kompensasi_no_unit", dpKomp.nounit.trim());
        fd.append("kompensasi_asal_kota", dpKomp.asal.trim()); fd.append("kompensasi_tujuan_kota", dpKomp.tujuan.trim());
      }
      if (dpFile) fd.append("bukti", dpFile);
      const r = await axios.post(`${API}/admin/suppliers/${selected.id}/jobs/${job.id}/payments`, fd, { headers });
      setDpAmount(""); setDpCatatan(""); setDpFile(null); if (dpFileRef.current) dpFileRef.current.value = "";
      await reloadSelected(selected.id); setListRefreshTick((t) => t + 1);
      flash(r.data?.bukti_warning ? `Tersimpan, tapi ⚠️ ${r.data.bukti_warning}` : (dpTipe === "kompensasi" ? "Kompensasi tercatat" : "Pembayaran tercatat"));
    } catch (e) { flash(e?.response?.data?.detail || "Gagal simpan"); }
    finally { setDpSaving(false); }
  };
  const deletePayment = async (jobId, paymentId) => {
    if (!window.confirm("Hapus catatan pembayaran ini?")) return;
    try { await axios.delete(`${API}/admin/suppliers/${selected.id}/jobs/${jobId}/payments/${paymentId}`, { headers }); await reloadSelected(selected.id); setListRefreshTick((t) => t + 1); }
    catch { flash("Gagal hapus pembayaran"); }
  };
  /* ═══ Biaya tambahan per unit (nambah tagihan, terpisah dari harga deal) ═══ */
  const [tbhLabel, setTbhLabel] = useState("");
  const [tbhAmount, setTbhAmount] = useState("");
  const [tbhSaving, setTbhSaving] = useState(false);
  const addTambahan = async (potongan = false) => {
    const job = detailJob; if (!job) return;
    const label = tbhLabel.trim() || (potongan ? "Potongan" : "Biaya tambahan"); const amount = pNum(tbhAmount);
    if (amount <= 0) { flash(potongan ? "Isi nominal potongan dulu (mis. 500.000)" : "Isi nominal biaya tambahan dulu (mis. 900.000)"); return; }
    if (potongan && !window.confirm(`Kurangi tagihan unit ini sebesar ${fRp(amount)}?\n(${label})`)) return;
    setTbhSaving(true);
    try {
      await axios.post(`${API}/admin/suppliers/${selected.id}/jobs/${job.id}/tambahan`, potongan ? { label, amount, jenis: "potongan" } : { label, amount }, { headers });
      setTbhLabel(""); setTbhAmount("");
      await reloadSelected(selected.id); setListRefreshTick((t) => t + 1);
      flash(potongan ? "✓ Potongan dicatat, total & sisa berkurang" : "✓ Biaya tambahan ditambahkan");
    } catch (e) { flash(e?.response?.data?.detail || "Gagal tambah biaya"); }
    finally { setTbhSaving(false); }
  };
  const deleteTambahan = async (jobId, tambahanId) => {
    if (!window.confirm("Hapus biaya tambahan ini?")) return;
    try { await axios.delete(`${API}/admin/suppliers/${selected.id}/jobs/${jobId}/tambahan/${tambahanId}`, { headers }); await reloadSelected(selected.id); setListRefreshTick((t) => t + 1); }
    catch { flash("Gagal hapus biaya tambahan"); }
  };
  /* ═══ Pembayaran Audit Rekon — alokasi & reversal (level supplier) ═══ */
  const [allocPay, setAllocPay] = useState(null);      // rekon payment yg sedang dialokasikan
  const [allocRows, setAllocRows] = useState([]);      // [{job_id, amount}]
  const [allocSaving, setAllocSaving] = useState(false);
  const openAlloc = (p) => {
    setAllocNote("");
    setAllocPay(p);
    setAllocRows((p.allocations && p.allocations.length) ? p.allocations.map((a) => ({ job_id: a.job_id, amount: String(a.amount || "") })) : [{ job_id: "", amount: "" }]);
  };
  const allocTotal = allocRows.reduce((s, r) => s + pNum(r.amount), 0);
  // Isi otomatis: bagikan nominal pembayaran ke tagihan yang belum lunas
  // (berurutan) sampai habis — biar admin TIDAK perlu ketik nominal manual.
  const autoFillAlloc = () => {
    if (!allocPay) return;
    let remaining = allocPay.amount || 0;
    const rows = [];
    for (const j of (selected.jobs || [])) {
      if (remaining <= 0) break;
      const sisa = j.sisa || 0;
      if (sisa <= 0) continue;
      const give = Math.min(remaining, sisa);
      rows.push({ job_id: j.id, amount: String(give) });
      remaining -= give;
    }
    setAllocRows(rows.length ? rows : [{ job_id: "", amount: "" }]);
  };
  // 🎯 Cocokkan Otomatis: usulan dari server — nominal pas ke FAKTUR (projek) / unit; kalau
  // tidak ada yang pas → berurutan. Hanya MENGISI baris di jendela ini; admin cek lalu Simpan.
  const [allocNote, setAllocNote] = useState("");
  const suggestAlloc = async () => {
    if (!allocPay) return;
    try {
      const { data } = await axios.get(`${API}/admin/suppliers/${selected.id}/rekon-payments/${allocPay.id}/suggest-allocation`, { headers });
      const rows = (data.allocations || []).map((a) => ({ job_id: a.job_id, amount: String(a.amount) }));
      setAllocRows(rows.length ? rows : [{ job_id: "", amount: "" }]);
      setAllocNote(`${data.method === "faktur_pas" || data.method === "unit_pas" ? "✅" : "ℹ️"} ${data.note || ""} (${rows.length} unit · ${fRp(data.total || 0)}) — cek, lalu Simpan Alokasi.`);
    } catch (e) { flash(e?.response?.data?.detail || "Gagal mengambil usulan"); }
  };
  // Pulihkan pembayaran Rekon yang sudah di-Reverse → kembali Belum Dialokasikan.
  const restoreRekon = async (p) => {
    if (!window.confirm(`Pulihkan pembayaran Rekon ${fRp(p.amount)}?\n\nKembali jadi "Belum Dialokasikan" (alokasi lama TIDAK dipakai). Setelah itu alokasikan ulang.`)) return;
    try {
      await axios.post(`${API}/admin/rekon/imports/${encodeURIComponent(p.bank_transaction_id)}/restore`, {}, { headers });
      await reloadSelected(selected.id); setListRefreshTick((t) => t + 1);
      flash("✓ Dipulihkan — sekarang alokasikan ulang");
    } catch (e) { flash(e?.response?.data?.detail || "Gagal memulihkan"); }
  };
  // 🎯 Tembak Rekon: bagikan 1 pembayaran Rekon ke UNIT YANG DICENTANG di Rekap (pembagian pintar),
  // lalu PDF Ringkasan langsung memuatnya. Tidak menghapus/ubah pembayaran manual.
  const [tembakBusy, setTembakBusy] = useState("");
  const tembakRekon = async (p) => {
    const ids = chosenJobs().map((j) => j.id);
    if (!ids.length) { flash("Centang minimal 1 unit dulu"); return; }
    setTembakBusy(p.id);
    try {
      const { data } = await axios.post(`${API}/admin/suppliers/${selected.id}/rekon-payments/${p.id}/tembak`, { job_ids: ids }, { headers });
      await reloadSelected(selected.id); setListRefreshTick((t) => t + 1);
      flash(data.allocated > 0
        ? `✓ ${fRp(data.allocated)} masuk ke ${data.units} unit${data.unallocated ? ` · sisa ${fRp(data.unallocated)} belum dialokasikan` : ""}`
        : (data.note || "Tidak ada unit yang bisa dibayar"));
    } catch (e) { flash(e?.response?.data?.detail || "Gagal tembak rekon"); }
    finally { setTembakBusy(""); }
  };
  const saveAlloc = async () => {
    if (!allocPay) return;
    const rows = allocRows.filter((r) => r.job_id && pNum(r.amount) > 0).map((r) => ({ job_id: r.job_id, amount: pNum(r.amount) }));
    if (allocTotal > (allocPay.amount || 0)) { flash("Total alokasi melebihi nominal pembayaran"); return; }
    setAllocSaving(true);
    try {
      await axios.post(`${API}/admin/suppliers/${selected.id}/rekon-payments/${allocPay.id}/allocate`, { allocations: rows }, { headers });
      setAllocPay(null); setAllocRows([]);
      await reloadSelected(selected.id); setListRefreshTick((t) => t + 1);
      flash("✓ Alokasi disimpan");
    } catch (e) { flash(e?.response?.data?.detail || "Gagal alokasi"); }
    finally { setAllocSaving(false); }
  };
  /* ═══ Dana dikembalikan supplier — dicatat MANUAL di tab Pembayaran (Sisa ikut naik) ═══ */
  const [kembaliPay, setKembaliPay] = useState(null);   // pembayaran Rekon yang dikurangi
  const [kembaliForm, setKembaliForm] = useState({ nominal: "", tanggal: "", catatan: "" });
  const [kembaliPrev, setKembaliPrev] = useState(null);
  const [kembaliBusy, setKembaliBusy] = useState(false);
  const openKembali = (p) => { setKembaliPay(p); setKembaliForm({ nominal: "", tanggal: new Date().toISOString().slice(0, 10), catatan: "" }); setKembaliPrev(null); };
  const kembaliKandidat = ((selected && selected.rekon_payments) || []).filter((p) => p.status !== "reversed" && !isBankFee(p) && Number(p.amount) > 0);
  const kembaliNom = Math.round(Number(String(kembaliForm.nominal).replace(/[^0-9]/g, "")) || 0);
  useEffect(() => {
    if (!kembaliPay || kembaliNom <= 0) { setKembaliPrev(null); return; }
    let batal = false;
    axios.post(`${API}/admin/suppliers/${selected.id}/rekon-payments/${kembaliPay.id}/pengembalian`, { nominal: kembaliNom, hanya_pratinjau: true }, { headers })
      .then((r) => { if (!batal) setKembaliPrev({ ok: true, ...r.data }); })
      .catch((e) => { if (!batal) setKembaliPrev({ ok: false, err: e?.response?.data?.detail || "Nominal tidak valid" }); });
    return () => { batal = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kembaliPay, kembaliNom]);
  const simpanKembali = async () => {
    if (!kembaliPay || kembaliNom <= 0 || kembaliBusy) return;
    setKembaliBusy(true);
    try {
      await axios.post(`${API}/admin/suppliers/${selected.id}/rekon-payments/${kembaliPay.id}/pengembalian`, { nominal: kembaliNom, tanggal: kembaliForm.tanggal, catatan: kembaliForm.catatan }, { headers });
      setKembaliPay(null);
      await reloadSelected(selected.id); setListRefreshTick((t) => t + 1);
      flash(`✓ Dana dikembalikan ${fRp(kembaliNom)} dicatat — Sisa naik`);
    } catch (e) { flash(e?.response?.data?.detail || "Gagal mencatat pengembalian"); }
    finally { setKembaliBusy(false); }
  };
  const batalKembali = async (p, o) => {
    if (!window.confirm(`Batalkan pengembalian ${fRp(o.amount)}?\nPembayaran kembali seperti semula (Sisa turun lagi).`)) return;
    try {
      await axios.delete(`${API}/admin/suppliers/${selected.id}/rekon-payments/${p.id}/pengembalian/${o.id}`, { headers });
      await reloadSelected(selected.id); setListRefreshTick((t) => t + 1);
      flash("✓ Pengembalian dibatalkan");
    } catch (e) { flash(e?.response?.data?.detail || "Gagal membatalkan"); }
  };

  const reverseRekon = async (p) => {
    const reason = window.prompt(`Batalkan (Reverse) pembayaran Rekon ${fRp(p.amount)}?\nData tetap tersimpan (audit). Alasan:`, "");
    if (reason === null) return;
    try {
      await axios.post(`${API}/admin/rekon/imports/${p.bank_transaction_id}/reverse`, { reason }, { headers });
      await reloadSelected(selected.id); setListRefreshTick((t) => t + 1);
      flash("✓ Pembayaran Rekon dibatalkan (reversed)");
    } catch (e) { flash(e?.response?.data?.detail || "Gagal reverse"); }
  };

  /* ═══ Tag/Judul Kelompok laporan per unit (pembatas visual PDF) ═══ */
  const [detailTag, setDetailTag] = useState("");
  const [tagSaving, setTagSaving] = useState(false);
  const saveJobTag = async () => {
    const job = detailJob; if (!job) return;
    setTagSaving(true);
    try {
      await axios.patch(`${API}/admin/suppliers/${selected.id}/jobs/${job.id}/tag`, { tag: detailTag.trim() }, { headers });
      await reloadSelected(selected.id); setListRefreshTick((t) => t + 1);
      flash("✓ Tag kelompok tersimpan");
    } catch (e) { flash(e?.response?.data?.detail || "Gagal simpan tag"); }
    finally { setTagSaving(false); }
  };
  const deleteJob = async (jobId) => {
    if (!window.confirm("Hapus unit ini beserta semua riwayat pembayarannya?")) return;
    try { await axios.delete(`${API}/admin/suppliers/${selected.id}/jobs/${jobId}`, { headers }); setDetailJob(null); await reloadSelected(selected.id); setListRefreshTick((t) => t + 1); }
    catch { flash("Gagal hapus unit"); }
  };

  /* ═══ Edit / hapus supplier (3-titik) ═══ */
  const [editOpen, setEditOpen] = useState(false);
  const [editForm, setEditForm] = useState({ jenis: "", no_hp: "", catatan: "", ringkasan_catatan: "" });
  const openEdit = () => { setEditForm({ jenis: selected.jenis || "", no_hp: selected.no_hp || "", catatan: selected.catatan || "", ringkasan_catatan: selected.ringkasan_catatan || "" }); setEditOpen(true); setMenuOpen(false); };
  const saveEdit = async () => {
    try { await axios.patch(`${API}/admin/suppliers/${selected.id}`, editForm, { headers }); setEditOpen(false); await reloadSelected(selected.id); flash("Supplier diupdate"); }
    catch (e) { flash(e?.response?.data?.detail || "Gagal update"); }
  };
  const deleteSupplier = async () => {
    setMenuOpen(false);
    if (!window.confirm(`Hapus supplier "${selected.nama}"?\n\nBila supplier ini punya riwayat pembayaran, datanya DIARSIPKAN (invoice, pembayaran, alokasi, dan audit tetap tersimpan) dan bisa dipulihkan. Supplier tanpa riwayat pembayaran dihapus permanen.`)) return;
    const alasan = window.prompt("Alasan (opsional, tercatat di riwayat audit):", "") || "";
    try {
      const r = await axios.delete(`${API}/admin/suppliers/${selected.id}`, { headers, params: { alasan } });
      setSelected(null); setQuery(""); setListRefreshTick((t) => t + 1);
      flash(r.data && r.data.arsip ? "Supplier diarsipkan (invoice & pembayaran tetap tersimpan)" : "Supplier dihapus");
    }
    catch { flash("Gagal hapus supplier"); }
  };
  const addProject = async () => {
    setMenuOpen(false);
    const raw = window.prompt("Nama projek baru (mis. Proyek Tambang Berau / PT San Traktor):", "");
    if (raw === null) return;               // batal
    const nama = raw.trim();                // kosong -> backend auto "Projek N"
    try { await axios.post(`${API}/admin/suppliers/${selected.id}/projects`, { nama }, { headers }); await reloadSelected(selected.id); flash(nama ? `Projek "${nama}" dibuat` : "Projek baru dibuat"); }
    catch { flash("Gagal bikin projek"); }
  };
  const renameProject = async (g) => {
    if (!selected || !g || g.id === "_none") return;
    const nama = window.prompt("Ganti nama projek:", g.nama || "");
    if (nama === null) return;               // batal
    if (!nama.trim()) { flash("Nama projek tidak boleh kosong"); return; }
    try { await axios.patch(`${API}/admin/suppliers/${selected.id}/projects/${g.id}/rename`, { nama: nama.trim() }, { headers }); await reloadSelected(selected.id); flash("Nama projek diperbarui"); }
    catch (e) { flash(e?.response?.data?.detail || "Gagal ganti nama projek"); }
  };
  const genNoFaktur = async (g) => {
    if (!selected || !g || g.id === "_none") return;
    try {
      await axios.post(`${API}/admin/suppliers/${selected.id}/projects/${g.id}/no-faktur`, {}, { headers });
      await reloadSelected(selected.id); flash("✓ No. Faktur dibuat");
    } catch (e) { flash(e?.response?.data?.detail || "Gagal buat No. Faktur"); }
  };

  const resolveUrl = (u) => {
    if (!u) return "";
    if (u.startsWith("http")) {
      // Bukti/dokumen di Supabase kadang ke-serve dgn mime salah (octet-stream)
      // -> browser nolak render -> blank. Lewatkan proxy backend biar Content-Type
      // dipaksa benar & tampil inline.
      if (u.includes("/storage/v1/object/public/")) return `${API}/media?u=${encodeURIComponent(u)}`;
      return u;
    }
    return `${BACKEND_URL}${u}`;
  };

  /* ═══ Riwayat transaksi: group payments by batch_id ═══ */
  const txns = useMemo(() => {
    const map = {};
    jobs.forEach((job) => (job.payments || []).forEach((p) => {
      const key = p.batch_id || p.id;
      if (!map[key]) map[key] = { key, tanggal: p.tanggal || "", metode: p.metode || (p.tipe === "kompensasi" ? "Kompensasi" : "Transfer"), bank: p.bank || "", no_referensi: p.no_referensi || "", catatan: p.catatan || "", bukti_url: p.bukti_url || "", total: 0, allocs: [] };
      map[key].total += p.amount || 0;
      if (p.bank && !map[key].bank) map[key].bank = p.bank;
      if (p.no_referensi && !map[key].no_referensi) map[key].no_referensi = p.no_referensi;
      if (p.bukti_url && !map[key].bukti_url) map[key].bukti_url = p.bukti_url;
      if (p.catatan && !map[key].catatan) map[key].catatan = p.catatan;
      map[key].allocs.push({ jobId: job.id, nopol: job.nopol || job.no_rangka || "-", vehicle: job.vehicle_type || "Unit", rute: `${job.asal_kota || "-"} → ${job.tujuan_kota || "-"}`, amount: p.amount || 0, tipe: p.tipe });
    }));
    return Object.values(map).sort((a, b) => (b.tanggal || "").localeCompare(a.tanggal || ""));
  }, [jobs]);
  const [txnDetail, setTxnDetail] = useState(null);
  /* ═══ Alokasi ulang transaksi pembayaran MANUAL ke unit lain (tanpa hapus transaksinya) ═══ */
  const [realoOpen, setRealoOpen] = useState(false);
  const [realoRows, setRealoRows] = useState([]);       // [{job_id, amount}]
  const [realoSaving, setRealoSaving] = useState(false);
  const realoTotal = realoRows.reduce((sum, r) => sum + pNum(r.amount), 0);
  // Daya tampung unit = sisa sekarang + bagian transaksi ini yang sudah ada di unit itu (nanti dilepas dulu).
  const realoCap = (j) => Math.max(0, (j.sisa || 0) + (txnDetail ? txnDetail.allocs.filter((a) => a.jobId === j.id).reduce((sum, a) => sum + (a.amount || 0), 0) : 0));
  const openRealo = () => {
    if (!txnDetail) return;
    setRealoRows(txnDetail.allocs.map((a) => ({ job_id: a.jobId, amount: String(a.amount || "") })));
    setRealoOpen(true);
  };
  // Isi otomatis: unit yang sudah menerima transfer ini dulu, lalu unit lain yang masih punya sisa; tidak pernah melebihi sisa unit.
  const realoAuto = () => {
    if (!txnDetail) return;
    const own = txnDetail.allocs.map((a) => a.jobId);
    const urut = [...(selected.jobs || [])].sort((a, b) => (own.includes(b.id) ? 1 : 0) - (own.includes(a.id) ? 1 : 0));
    let sisaNominal = txnDetail.total || 0;
    const rows = [];
    for (const j of urut) {
      if (sisaNominal <= 0) break;
      const cap = realoCap(j);
      if (cap <= 0) continue;
      const give = Math.min(sisaNominal, cap);
      rows.push({ job_id: j.id, amount: String(give) });
      sisaNominal -= give;
    }
    setRealoRows(rows.length ? rows : [{ job_id: "", amount: "" }]);
    if (sisaNominal > 0) flash(`⚠️ ${fRp(sisaNominal)} tidak muat di unit mana pun (semua sudah penuh)`);
  };
  const saveRealo = async () => {
    if (!txnDetail || !selected) return;
    const rows = realoRows.filter((r) => r.job_id && pNum(r.amount) > 0).map((r) => ({ job_id: r.job_id, amount: pNum(r.amount) }));
    if (!rows.length) { flash("Pilih unit dan isi nominal dulu"); return; }
    if (realoTotal !== (txnDetail.total || 0)) { flash(`Total alokasi harus sama dengan nominal transfer ${fRp(txnDetail.total)}`); return; }
    setRealoSaving(true);
    try {
      await axios.post(`${API}/admin/suppliers/${selected.id}/payments/${encodeURIComponent(txnDetail.key)}/realokasi`, { allocations: rows }, { headers });
      setRealoOpen(false); setRealoRows([]); setTxnDetail(null);
      await reloadSelected(selected.id); setListRefreshTick((t) => t + 1);
      flash("✓ Alokasi diperbarui — sisa tiap unit sudah dihitung ulang");
    } catch (e) { flash(e?.response?.data?.detail || "Gagal alokasi ulang"); }
    finally { setRealoSaving(false); }
  };
  /* ═══ SELESAI: invoice/unit yang sudah lunas pindah ke tab "Selesai" (hanya tampilan; data tidak dihapus/diubah) ═══ */
  const settledJob = (j) => (j.total_harga || 0) > 0 && statusOf(j) === "lunas";
  const settledJobIds = useMemo(() => new Set(jobs.filter(settledJob).map((j) => j.id)), [jobs]);
  // Transaksi LUNAS = semua unit yang dibayar transaksi itu sudah lunas (rekon: juga harus teralokasi penuh).
  const settledTxns = useMemo(() => txns.filter((t) => t.allocs.length > 0 && t.allocs.every((a) => settledJobIds.has(a.jobId))), [txns, settledJobIds]);
  const settledRekon = useMemo(() => ((selected && selected.rekon_payments) || []).filter((p) => p.status !== "reversed" && p.alloc_status === "allocated" && (p.allocations || []).length > 0 && p.allocations.every((a) => settledJobIds.has(a.job_id))), [selected, settledJobIds]);
  const settledKeys = useMemo(() => new Set([...settledTxns.map((t) => `tx:${t.key}`), ...settledRekon.map((p) => `rk:${p.id}`)]), [settledTxns, settledRekon]);
  // Sembunyikan dari tab Selesai (arsip tampilan; bisa dikembalikan; unit/pembayaran/angka TIDAK dihapus atau diubah).
  const selesaiHidden = useMemo(() => new Set(((selected && selected.selesai_sembunyi) || []).map((e) => e.job_id)), [selected]);
  const [showHid, setShowHid] = useState(false);
  const [selBusy, setSelBusy] = useState(false);
  const sembunyiUnit = async (ids, kembalikan) => {
    if (!selected || !ids.length || selBusy) return;
    if (!kembalikan && !window.confirm(`Sembunyikan ${ids.length} unit dari tab Selesai?\n\nHanya disembunyikan dari tampilan ini. Unit, pembayaran, dan semua angka TIDAK dihapus atau berubah. Bisa dikembalikan lewat "Disembunyikan".`)) return;
    setSelBusy(true);
    try {
      await axios.post(`${API}/admin/suppliers/${selected.id}/selesai/${kembalikan ? "kembalikan" : "sembunyikan"}`, { job_ids: ids, by: "Admin" }, { headers });
      await reloadSelected(selected.id);
      flash(kembalikan ? `✓ ${ids.length} unit dikembalikan ke tab Selesai` : `✓ ${ids.length} unit disembunyikan (data tetap utuh)`);
    } catch (e) { flash(e?.response?.data?.detail || "Gagal memproses"); }
    finally { setSelBusy(false); }
  };
  const sembunyiBayar = async (keys) => {
    if (!selected || !keys.length || selBusy) return;
    if (!window.confirm("Sembunyikan transaksi ini dari tab Selesai?\n\nHanya disembunyikan (masuk Riwayat Clear / Arsip). Data transaksi dan alokasi TIDAK dihapus.")) return;
    setSelBusy(true);
    try {
      await axios.post(`${API}/admin/suppliers/${selected.id}/riwayat/clear`, { keys, by: "Admin" }, { headers });
      await reloadSelected(selected.id);
      flash("✓ Transaksi disembunyikan (ada di Riwayat Clear / Arsip)");
    } catch (e) { flash(e?.response?.data?.detail || "Gagal memproses"); }
    finally { setSelBusy(false); }
  };
  /* ═══ HAPUS PERMANEN pembayaran lama (Jan–Jun) yang sudah lunas + unit lunasnya. Dipagari server (dry-run dulu). ═══ */
  const BATAS_HAPUS = "2026-06-30";
  const hapusPermanen = async (keys) => {
    if (!selected || !keys.length || selBusy) return;
    setSelBusy(true);
    try {
      const { data: dr } = await axios.post(`${API}/admin/suppliers/${selected.id}/selesai/hapus-permanen`, { keys, sampai: BATAS_HAPUS, dry_run: true }, { headers });
      if (!dr.ok) { window.alert("Tidak bisa dihapus:\n\n• " + (dr.blokir || []).slice(0, 5).join("\n• ")); return; }
      const d = dr.dampak || {};
      const ringkas = `${d.jumlah_unit} unit lunas (${fRp(d.total_tagihan_unit)}) + ${(d.pembayaran_rekon || 0) + (d.pembayaran_manual || 0)} pembayaran (${fRp((d.total_rekon || 0) + (d.total_manual || 0))})`;
      if (!window.confirm(`HAPUS PERMANEN?\n\n${ringkas}\n\nHilang dari aplikasi dan TIDAK bisa dikembalikan lewat tombol. Unit & pembayaran lain tidak tersentuh.`)) return;
      const ketik = window.prompt('Ketik HAPUS (huruf besar) untuk melanjutkan:');
      if (ketik !== "HAPUS") { flash("Dibatalkan — tidak ada yang dihapus"); return; }
      await axios.post(`${API}/admin/suppliers/${selected.id}/selesai/hapus-permanen`, { keys, sampai: BATAS_HAPUS, konfirmasi: "HAPUS", by: "Admin" }, { headers });
      await reloadSelected(selected.id);
      flash(`✓ Dihapus permanen: ${ringkas}`);
    } catch (e) { flash(e?.response?.data?.detail || "Gagal menghapus"); }
    finally { setSelBusy(false); }
  };
  /* ═══ CLEAR / ARSIP Riwayat Pembayaran (aditif — TIDAK menghapus data/alokasi/status) ═══ */
  const [clrSel, setClrSel] = useState(() => new Set());      // kunci yang dicentang: "rk:<id>" | "tx:<batch/payment id>"
  const [showArsip, setShowArsip] = useState(false);
  const [clrBusy, setClrBusy] = useState(false);
  const clearedSet = useMemo(() => new Set(((selected && selected.riwayat_clear) || []).filter((e) => e.status === "cleared").map((e) => e.key)), [selected]);
  // Dipakai tab Riwayat: sembunyikan yang di-clear DAN yang sudah lunas (data tetap ada, lihat tab Selesai).
  const hiddenSet = useMemo(() => new Set([...clearedSet, ...settledKeys]), [clearedSet, settledKeys]);
  const toggleClr = (k) => setClrSel((s0) => { const n = new Set(s0); n.has(k) ? n.delete(k) : n.add(k); return n; });
  // "Belum Dialokasikan" (header): rekon yang sudah di-CLEAR tidak ikut dihitung/ditampilkan; data tidak dihapus.
  const unallocRows = ((selected && selected.rekon_payments) || []).filter((p) => p.status !== "reversed" && (p.unallocated || 0) > 0);
  const unallocOpen = unallocRows.filter((p) => !clearedSet.has(`rk:${p.id}`));
  const unallocOpenTotal = unallocOpen.reduce((a, p) => a + (p.unallocated || 0), 0);
  const unallocClearedN = unallocRows.length - unallocOpen.length;
  const clearUnalloc = async () => {
    if (!selected || !unallocOpen.length) return;
    if (!window.confirm(`Clear ${unallocOpen.length} transaksi rekon yang belum dialokasikan (${fRp(unallocOpenTotal)})?\n\nHanya disembunyikan dari angka ini & daftar Riwayat. Data bank, alokasi, dan pembayaran TIDAK dihapus; bisa dikembalikan di Riwayat Clear / Arsip.`)) return;
    setClrBusy(true);
    try {
      await axios.post(`${API}/admin/suppliers/${selected.id}/riwayat/clear`, { keys: unallocOpen.map((p) => `rk:${p.id}`), by: "Admin" }, { headers });
      await reloadSelected(selected.id);
      flash(`✓ ${unallocOpen.length} transaksi di-clear (data tetap tersimpan)`);
    } catch (e) { flash(e?.response?.data?.detail || "Gagal clear"); }
    finally { setClrBusy(false); }
  };
  const runClear = async (restore) => {
    const keys = [...clrSel];
    if (!keys.length || !selected) return;
    setClrBusy(true);
    try {
      await axios.post(`${API}/admin/suppliers/${selected.id}/riwayat/${restore ? "unclear" : "clear"}`, { keys, by: "Admin" }, { headers });
      setClrSel(new Set());
      await reloadSelected(selected.id);
      flash(restore ? `✓ ${keys.length} transaksi dikembalikan ke daftar utama` : `✓ ${keys.length} transaksi di-clear (data tetap tersimpan — lihat Riwayat Clear / Arsip)`);
    } catch (e) { flash(e?.response?.data?.detail || "Gagal memproses clear"); }
    finally { setClrBusy(false); }
  };
  const [txnBuktiSaving, setTxnBuktiSaving] = useState(false);
  const [txnDeleting, setTxnDeleting] = useState(false);
  const txnBuktiRef = useRef();
  // Tempel/ganti bukti transfer ke transaksi yang sudah tercatat (telat upload).
  const uploadTxnBukti = async (file) => {
    if (!file || !txnDetail || !selected) return;
    setTxnBuktiSaving(true);
    try {
      const fd = new FormData();
      fd.append("bukti", file);
      const r = await axios.post(`${API}/admin/suppliers/${selected.id}/payments/${txnDetail.key}/bukti`, fd, { headers });
      await reloadSelected(selected.id); setListRefreshTick((t) => t + 1);
      setTxnDetail((t) => (t ? { ...t, bukti_url: r.data?.bukti_url || t.bukti_url } : t));
      flash("✓ Bukti transfer tersimpan");
    } catch (e) { flash(e?.response?.data?.detail || "Gagal upload bukti"); }
    finally { setTxnBuktiSaving(false); if (txnBuktiRef.current) txnBuktiRef.current.value = ""; }
  };
  // Hapus 1 transaksi pembayaran dari riwayat (mis. salah tanggal) — termasuk
  // semua alokasinya ke beberapa unit. Sisa tiap unit otomatis kembali. Tagihan/
  // unit/supplier TIDAK terhapus.
  const deleteTxn = async () => {
    if (!txnDetail || !selected) return;
    if (!window.confirm(
      `Hapus transaksi pembayaran ini dari riwayat?\n\n` +
      `${fRp(txnDetail.total)} · ${fDate(txnDetail.tanggal)} · ${txnDetail.allocs.length} unit\n\n` +
      `Semua alokasinya ikut terhapus & sisa tagihan tiap unit otomatis kembali.\n` +
      `Tagihan/unit TIDAK terhapus — cuma catatan pembayaran ini.`
    )) return;
    setTxnDeleting(true);
    try {
      await axios.delete(`${API}/admin/suppliers/${selected.id}/payments/${encodeURIComponent(txnDetail.key)}`, { headers });
      await reloadSelected(selected.id); setListRefreshTick((t) => t + 1);
      setTxnDetail(null);
      flash("🗑️ Transaksi pembayaran dihapus");
    } catch (e) { flash(e?.response?.data?.detail || "Gagal hapus transaksi"); }
    finally { setTxnDeleting(false); }
  };

  /* ═══ Dokumen: semua bukti ═══ */
  const dokumens = useMemo(() => {
    const out = [];
    jobs.forEach((job) => (job.payments || []).forEach((p) => { if (p.bukti_url) out.push({ id: p.id, url: p.bukti_url, tanggal: p.tanggal, amount: p.amount, nopol: job.nopol || job.no_rangka || "-", metode: p.metode || p.tipe }); }));
    return out.sort((a, b) => (b.tanggal || "").localeCompare(a.tanggal || ""));
  }, [jobs]);

  const filteredJobs = useMemo(() => filter === "semua" ? jobs.filter((j) => !((j.total_harga || 0) > 0 && statusOf(j) === "lunas")) : jobs.filter((j) => statusOf(j) === filter), [jobs, filter]);
  // Kelompokkan tagihan per Grup/Projek biar nggak campur (urut sesuai daftar projek).
  const jobsGrouped = useMemo(() => {
    const projs = selected?.projects || [];
    const map = new Map();
    projs.forEach((p) => map.set(p.id, { id: p.id, nama: p.nama, status: p.status, no_faktur: p.no_faktur || "", jobs: [] }));
    filteredJobs.forEach((j) => {
      const pid = j.project_id || "_none";
      if (!map.has(pid)) map.set(pid, { id: pid, nama: pid === "_none" ? "Tanpa Grup" : "Grup", status: "open", jobs: [] });
      map.get(pid).jobs.push(j);
    });
    return Array.from(map.values()).filter((g) => g.jobs.length > 0);
  }, [filteredJobs, selected]);

  const TABS = [{ k: "tagihan", t: "Tagihan" }, { k: "pembayaran", t: "Pembayaran" }, { k: "pajak", t: "Pajak" }, { k: "riwayat", t: "Riwayat" }, { k: "selesai", t: "Selesai" }, { k: "dokumen", t: "Dokumen" }];
  const pajakJobs = useMemo(() => (selected?.jobs || []).filter((j) => j.pph23_enabled), [selected]);

  return (
    <div style={{ maxWidth: 760, margin: "0 auto", padding: "0 12px 120px", color: C.ink }}>
      {/* ── Search supplier (instan) ── */}
      <div style={{ background: C.card, border: `1px solid ${C.line}`, borderRadius: 14, padding: 16, marginBottom: 14 }}>
        <label style={L}>Cari / Buat Supplier</label>
        <div style={{ position: "relative" }}>
          <input style={I} value={query} onChange={(e) => { setQuery(e.target.value); setSelected(null); }} onBlur={autoSaveSupplier} onKeyDown={(e) => { if (e.key === "Enter") autoSaveSupplier(); }} placeholder="Ketik nama supplier… (mis. PT PEL) — otomatis tersimpan" data-testid="sup-search" />
          {!selected && dropdown.length > 0 && (
            <div style={{ position: "absolute", top: "100%", left: 0, right: 0, background: C.card, border: `1px solid ${C.inpLine}`, borderRadius: 10, marginTop: 4, zIndex: 30, maxHeight: 300, overflowY: "auto", boxShadow: "0 8px 24px rgba(0,0,0,.4)" }}>
              {dropdown.map((s) => (
                <div key={s.id} onMouseDown={(e) => { e.preventDefault(); selectingRef.current = true; selectSupplier(s); }} style={{ padding: "12px 14px", cursor: "pointer", borderBottom: `1px solid ${C.line}`, display: "flex", justifyContent: "space-between", gap: 10 }} data-testid={`sup-option-${s.id}`}>
                  <span style={{ fontWeight: 700 }}>{s.nama}</span>
                  <span style={{ color: C.mute, fontSize: 12 }}>{s.jumlah_unit || 0} unit · sisa {fRp(s.grand_sisa)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
        {!selected && query.trim() && (
          <button style={{ ...BTN, marginTop: 10 }} onClick={createOrOpenSupplier} data-testid="sup-create">+ Buat / Buka "{query.trim()}"</button>
        )}
      </div>

      {selected && (
        <>
          {/* ── HEADER: nama + status + 3 summary card + 3-titik ── */}
          <div style={{ background: C.card, border: `1px solid ${C.line}`, borderRadius: 14, padding: 16, marginBottom: 14 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "start", gap: 10 }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 800, fontSize: 18, display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  {selected.nama}
                  <span style={{ fontSize: 10, fontWeight: 800, color: C.green, background: "#0d2818", borderRadius: 12, padding: "2px 8px" }}>● Aktif</span>
                </div>
                <div style={{ fontSize: 12, color: C.mute, marginTop: 2 }}>
                  {selected.jenis || "Supplier"}{selected.no_hp ? ` · ${selected.no_hp}` : ""}
                  {unpaidJobs.length > 0 && <span> · <b style={{ color: C.red }}>{unpaidJobs.length} tagihan belum lunas</b></span>}
                  {lastPayDate && <span> · bayar terakhir {fDate(lastPayDate)}</span>}
                </div>
                {/* ID canonical 8-hex — untuk ditempel ke Felis (Hubungkan ke Supplier) */}
                <div style={{ fontSize: 11.5, color: C.mute, marginTop: 5, display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <span>ID supplier: <b style={{ fontFamily: "monospace", fontSize: 13, color: C.ink, letterSpacing: 0.5 }}>{selected.id}</b></span>
                  <button
                    onClick={() => { try { navigator.clipboard?.writeText(String(selected.id || "")); setIdCopied(true); setTimeout(() => setIdCopied(false), 1500); } catch { /* ignore */ } }}
                    style={{ fontSize: 11, fontWeight: 700, color: idCopied ? C.green : "#58a6ff", background: "none", border: `1px solid ${idCopied ? C.green : "#1f6feb"}`, borderRadius: 7, padding: "2px 9px", cursor: "pointer" }}
                    data-testid="sup-copy-id"
                  >{idCopied ? "✓ Tersalin" : "📋 Salin ID"}</button>
                  <span style={{ fontSize: 10.5, color: C.mute }}>← tempel ke Felis (Hubungkan ke Supplier)</span>
                </div>
              </div>
              <div style={{ position: "relative", flexShrink: 0 }}>
                <button onClick={() => setMenuOpen((v) => !v)} style={{ ...BTN_GHOST, padding: "8px 12px", fontSize: 18, lineHeight: 1 }} data-testid="sup-menu" aria-label="Menu">⋮</button>
                {menuOpen && (
                  <div style={{ position: "absolute", top: "110%", right: 0, background: C.card, border: `1px solid ${C.inpLine}`, borderRadius: 10, minWidth: 180, overflow: "hidden", zIndex: 40, boxShadow: "0 8px 24px rgba(0,0,0,.4)" }}>
                    {[
                      { t: "📊 Rekap Keuangan (baru)", on: () => { setMenuOpen(false); setFinanceOpen(true); }, },
                      { t: "🧾 Rekap A4 (No. + Simpan)", on: openRekap, },
                      { t: "📁 Projek Baru", on: addProject },
                      { t: "🏦 Rekonsiliasi Bank", on: () => { setMenuOpen(false); setShowRekonLap(true); } },
                      { t: "✏️ Edit Supplier", on: openEdit },
                      { t: "🗑️ Hapus Supplier", on: deleteSupplier, danger: true },
                    ].map((m, i) => (
                      <button key={i} onClick={m.on} style={{ display: "block", width: "100%", textAlign: "left", padding: "11px 14px", background: "none", border: "none", borderBottom: i < 5 ? `1px solid ${C.line}` : "none", color: m.danger ? C.red : C.ink, fontSize: 13, fontWeight: 600, cursor: "pointer" }}>{m.t}</button>
                    ))}
                  </div>
                )}
              </div>
            </div>
            {showRekonLap && <RekonLaporan nama={selected.nama} supplierId={selected.id} headers={headers} onClose={() => setShowRekonLap(false)} />}
            {/* Summary pajak-aware: Invoice · PPh23 · Net Transfer · Sudah Transfer · Sisa Transfer.
                PPh23 BUKAN diskon; Sisa Transfer = yang masih harus ditransfer tunai ke supplier. */}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8, marginTop: 14 }}>
              {[
                { lbl: "Total Invoice", val: grandTax.invoice, c: C.ink },
                { lbl: "PPh 23 Dipotong", val: grandTax.pph23, c: C.gold },
                { lbl: "Net Transfer", val: grandTax.net, c: C.ink },
                { lbl: "Sudah Dialokasikan", val: grandTax.terbayar, c: C.green },
                { lbl: "Sisa Transfer", val: grandTax.sisa_transfer, c: (grandTax.sisa_transfer > 0 ? C.red : C.green) },
                ...((unallocOpenTotal > 0 || unallocClearedN > 0) ? [{ lbl: "Belum Dialokasikan", val: unallocOpenTotal, c: unallocOpenTotal > 0 ? C.gold : C.green, unalloc: true }] : []),
              ].map((s, i) => (
                <div key={i} style={{ background: C.inpBg, border: `1px solid ${C.line}`, borderRadius: 12, padding: "10px 10px" }}>
                  <div style={{ fontSize: 9.5, color: C.mute, textTransform: "uppercase", letterSpacing: ".3px", fontWeight: 700 }}>{s.lbl}</div>
                  <div style={{ fontSize: 14, fontWeight: 900, color: s.c, marginTop: 3, textAlign: "right", wordBreak: "break-word" }}>{fRp(s.val)}</div>
                  {s.unalloc && (
                    <div style={{ display: "flex", justifyContent: "flex-end", alignItems: "center", gap: 6, marginTop: 6, flexWrap: "wrap" }}>
                      {unallocClearedN > 0 && <span style={{ fontSize: 10, color: C.mute }}>{unallocClearedN} di-clear</span>}
                      {unallocOpen.length > 0 && (
                        <button onClick={clearUnalloc} disabled={clrBusy} style={{ ...BTN_GHOST, padding: "4px 10px", fontSize: 11 }} data-testid="sup-clear-unalloc">🧹 Clear</button>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* ── TABS ── */}
          <div style={{ display: "flex", gap: 6, marginBottom: 14, overflowX: "auto", paddingBottom: 2 }}>
            {TABS.map((t) => (
              <button key={t.k} onClick={() => setTab(t.k)} data-testid={`sup-tab-${t.k}`}
                style={{ flex: "1 0 auto", padding: "10px 14px", borderRadius: 10, border: `1px solid ${tab === t.k ? C.gold : C.line}`, background: tab === t.k ? "#2a1f0d" : C.card, color: tab === t.k ? C.gold : C.mute, fontWeight: 800, fontSize: 13, cursor: "pointer", whiteSpace: "nowrap" }}>
                {t.t}
              </button>
            ))}
          </div>

          {/* ═══ TAB PEMBAYARAN ═══ */}
          {tab === "pembayaran" && (
            <div>
              <SupplierBuktiBank key={selected.id} supplierId={selected.id} headers={headers} api={API} />
              {kembaliKandidat.length > 0 && (
                <button style={{ ...BTN_GHOST, width: "100%", marginBottom: 10, color: C.gold, borderColor: C.gold }} onClick={() => openKembali(kembaliKandidat[0])} data-testid="sup-kembali-buka">
                  ↩ Catat dana dikembalikan supplier (manual)
                </button>
              )}
              {unpaidJobs.length === 0 ? (
                <div style={{ textAlign: "center", padding: 40, color: C.mute, background: C.card, border: `1px solid ${C.line}`, borderRadius: 14 }}>🎉 Semua tagihan supplier ini sudah lunas.</div>
              ) : (
                <>
                  <div style={{ background: "#0d1b2a", border: `1px solid ${C.blue}`, borderRadius: 12, padding: "10px 12px", marginBottom: 12, fontSize: 12, color: C.mute }}>
                    <b style={{ color: C.ink }}>Bayar borongan</b> — centang beberapa PO, 1 nominal dibagi otomatis. Mau bayar <b style={{ color: C.ink }}>1 PO aja</b>? Ke tab <b style={{ color: C.ink }}>Tagihan</b> → tombol <b style={{ color: C.ink }}>💵 Bayar PO Ini</b> (tanpa centang).
                  </div>
                  <div style={{ background: C.card, border: `1px solid ${C.line}`, borderRadius: 14, padding: 14, marginBottom: 12 }}>
                    <label style={{ display: "flex", alignItems: "center", gap: 10, cursor: "pointer", marginBottom: 6 }}>
                      <input type="checkbox" checked={allUnpaidChecked} onChange={selectAllUnpaid} style={{ width: 20, height: 20 }} data-testid="sup-pay-all" />
                      <span style={{ fontWeight: 800, fontSize: 14 }}>Pilih Semua Belum Lunas ({unpaidJobs.length})</span>
                    </label>
                    <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 8 }}>
                      {unpaidJobs.map((j) => {
                        const on = !!paySel[j.id];
                        return (
                          <label key={j.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 12px", borderRadius: 10, border: `1px solid ${on ? C.gold : C.line}`, background: on ? "#1a1408" : C.inpBg, cursor: "pointer" }} data-testid={`sup-pay-row-${j.id}`}>
                            <input type="checkbox" checked={on} onChange={() => togglePay(j.id)} style={{ width: 20, height: 20, flexShrink: 0 }} />
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div style={{ fontWeight: 700, fontSize: 14 }}>{j.nopol || j.no_rangka || "(tanpa nopol)"} <span style={{ color: C.mute, fontWeight: 400 }}>· {j.vehicle_type || "Unit"}</span></div>
                              <div style={{ fontSize: 12, color: C.mute }}>{j.asal_kota || "-"} → {j.tujuan_kota || "-"}</div>
                              {j.no_invoice_supplier && <div style={{ fontSize: 11, color: C.gold, fontWeight: 700 }}>Inv. supplier: {j.no_invoice_supplier}</div>}
                            </div>
                            <div style={{ textAlign: "right", flexShrink: 0 }}>
                              <div style={{ fontSize: 15, fontWeight: 900, color: C.red }}>{fRp(j.sisa)}</div>
                              <Badge status={statusOf(j)} />
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  </div>

                  {/* Form pembayaran */}
                  <div style={{ background: C.card, border: `1px solid ${C.line}`, borderRadius: 14, padding: 14, marginBottom: 12 }}>
                    <div style={{ display: "flex", gap: 8, marginBottom: 12, flexWrap: "wrap" }}>
                      <button style={{ ...BTN_GHOST, flex: 1, minWidth: 90 }} onClick={() => qpDP(0.5)} data-testid="sup-qp-dp">+ DP 50%</button>
                      <button style={{ ...BTN_GHOST, flex: 1, minWidth: 90 }} onClick={qpLunas} data-testid="sup-qp-lunas">+ Bayar Lunas</button>
                      <button style={{ ...BTN_GHOST, flex: 1, minWidth: 90 }} onClick={qpManual} data-testid="sup-qp-manual">+ Manual</button>
                    </div>
                    <label style={L}>Nominal Pembayaran</label>
                    <div style={{ display: "flex", alignItems: "center", border: `1px solid ${C.inpLine}`, borderRadius: 10, background: C.inpBg, overflow: "hidden", marginBottom: 12 }}>
                      <span style={{ padding: "0 12px", fontWeight: 800, color: C.mute }}>Rp</span>
                      <input inputMode="numeric" value={fmtRpInput(payAmount)} onChange={(e) => setPayAmount(onlyDigits(e.target.value))} placeholder="0" data-testid="sup-pay-amount"
                        style={{ border: "none", background: "none", color: C.ink, fontSize: 22, fontWeight: 800, padding: "12px 12px 12px 0", width: "100%", outline: "none" }} />
                    </div>
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 10 }}>
                      <div><label style={L}>Tanggal</label><input type="date" style={I} value={payTanggal} onChange={(e) => setPayTanggal(e.target.value)} /></div>
                      <div><label style={L}>Metode</label>
                        <select style={I} value={payMetode} onChange={(e) => setPayMetode(e.target.value)}>
                          <option>Transfer</option><option>Tunai</option><option>Lainnya</option>
                        </select>
                      </div>
                    </div>
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 10 }}>
                      <div><label style={L}>Bank</label><input style={I} placeholder="mis. BCA / Mandiri" value={payBank} onChange={(e) => setPayBank(e.target.value)} data-testid="sup-pay-bank" /></div>
                      <div><label style={L}>No. Referensi</label><input style={I} placeholder="No. ref / bukti transfer" value={payRef} onChange={(e) => setPayRef(e.target.value)} data-testid="sup-pay-ref" /></div>
                    </div>
                    <input style={{ ...I, marginBottom: 10 }} placeholder="Catatan (opsional)" value={payCatatan} onChange={(e) => setPayCatatan(e.target.value)} />
                    <input ref={payFileRef} type="file" accept="image/*,application/pdf" style={{ display: "none" }} onChange={(e) => setPayBukti(e.target.files?.[0] || null)} />
                    <button style={{ ...BTN_GHOST, width: "100%" }} onClick={() => payFileRef.current?.click()}>{payBukti ? `📎 ${payBukti.name.slice(0, 28)}` : "📎 Upload Bukti Transfer"}</button>
                    {/* Tombol simpan di dalam form (deket) — biar nggak perlu turun ke bar bawah.
                        Selalu bisa diklik; kalau belum lengkap, doBatchPay kasih pesannya. */}
                    <button style={{ ...BTN, width: "100%", marginTop: 12, opacity: (selectedPayJobs.length && pNum(payAmount) > 0) ? 1 : 0.6 }} onClick={doBatchPay} disabled={paySaving} data-testid="sup-pay-save-inline">
                      {paySaving ? "Menyimpan…" : selectedPayJobs.length ? `💾 Simpan Pembayaran · ${selectedPayJobs.length} tagihan` : "💾 Centang tagihan dulu"}
                    </button>
                    {!selectedPayJobs.length && <div style={{ fontSize: 11, color: C.mute, textAlign: "center", marginTop: 6 }}>Centang tagihan di atas dulu, terus isi nominal.</div>}
                  </div>
                </>
              )}
            </div>
          )}

          {/* ═══ TAB TAGIHAN ═══ */}
          {tab === "tagihan" && (
            <div>
              <div style={{ display: "flex", gap: 8, marginBottom: 12, flexWrap: "wrap" }}>
                <button style={{ ...BTN, flex: 1, minWidth: 150 }} onClick={openTarik} data-testid="sup-tarik-open">+ Tarik Unit dari PO</button>
                <button style={{ ...BTN_GHOST, flex: 1, minWidth: 130 }} onClick={() => { setJobForm(blankJobForm); resetProjPicker(); setManualOpen(true); }} data-testid="sup-manual-open">+ Tambah Manual</button>
                <button style={{ ...BTN_GHOST, flex: "1 1 100%", color: C.gold, borderColor: C.gold }} onClick={openInv} data-testid="sup-inv-open">📄 Upload Invoice Supplier (otomatis)</button>
              </div>
              <div style={{ display: "flex", gap: 6, marginBottom: 12, overflowX: "auto" }}>
                {[["semua", "Semua"], ["belum", "Belum Bayar"], ["sebagian", "Sebagian"]].map(([k, t]) => (
                  <button key={k} onClick={() => setFilter(k)} style={{ padding: "7px 12px", borderRadius: 20, border: `1px solid ${filter === k ? C.gold : C.line}`, background: filter === k ? "#2a1f0d" : C.card, color: filter === k ? C.gold : C.mute, fontSize: 12, fontWeight: 700, whiteSpace: "nowrap", cursor: "pointer" }}>{t}</button>
                ))}
              </div>
              {settledJobIds.size > 0 && <div style={{ fontSize: 11.5, color: C.mute, margin: "-4px 0 10px" }}>✓ {settledJobIds.size} unit yang sudah lunas dipindah ke tab <b style={{ color: C.green }}>Selesai</b>.</div>}
              {filteredJobs.length === 0 && <div style={{ textAlign: "center", padding: 30, color: C.mute }}>Tidak ada tagihan.</div>}
              {jobsGrouped.map((g) => {
                const gSisa = g.jobs.reduce((s, j) => s + (j.sisa || 0), 0);
                const gTotal = g.jobs.reduce((s, j) => s + (j.total_harga || 0), 0);
                return (
                <div key={g.id} style={{ marginBottom: 16 }}>
                  <div style={{ padding: "8px 12px", background: "#1a1f2e", border: `1px solid ${C.line}`, borderRadius: 10, marginBottom: 8 }}>
                   <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                    <div style={{ fontWeight: 800, fontSize: 13, color: C.gold, display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
                      <span title="Klik 2x untuk ganti judul" onDoubleClick={() => { if (g.id !== "_none") renameProject(g); }} style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", cursor: g.id !== "_none" ? "text" : "default" }}>📁 {g.nama}</span>
                      {g.id !== "_none" && (
                        <button onClick={() => renameProject(g)} title="Ganti nama projek" data-testid={`sup-rename-proj-${g.id}`}
                          style={{ background: "none", border: "none", cursor: "pointer", fontSize: 13, padding: "0 2px", lineHeight: 1 }}>✏️</button>
                      )}
                      <span style={{ color: C.mute, fontWeight: 600, whiteSpace: "nowrap" }}>· {g.jobs.length} unit</span>
                    </div>
                    <div style={{ fontSize: 11, color: C.mute, whiteSpace: "nowrap" }}>Total {fRp(gTotal)} · Sisa <b style={{ color: gSisa > 0 ? C.red : C.green }}>{fRp(gSisa)}</b></div>
                   </div>
                   {g.id !== "_none" && (
                    <div style={{ marginTop: 6, display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", fontSize: 11.5 }}>
                      {g.no_faktur ? (<>
                        <span style={{ color: C.mute }}>No. Faktur: <b style={{ fontFamily: "monospace", color: C.ink, letterSpacing: 0.3 }}>{g.no_faktur}</b></span>
                        <button onClick={() => { try { navigator.clipboard?.writeText(String(g.no_faktur)); flash("✓ No. Faktur disalin"); } catch { /* ignore */ } }} style={{ fontSize: 10.5, fontWeight: 700, color: C.blue, background: "none", border: `1px solid ${C.blue}`, borderRadius: 6, padding: "1px 8px", cursor: "pointer" }} data-testid={`sup-copy-faktur-${g.id}`}>📋 Salin</button>
                        <span style={{ color: C.mute, fontSize: 10 }}>← tempel di Rekon untuk pembayaran s/d lunas</span>
                      </>) : (
                        <button onClick={() => genNoFaktur(g)} style={{ fontSize: 10.5, fontWeight: 700, color: C.gold, background: "none", border: `1px solid ${C.gold}`, borderRadius: 6, padding: "1px 8px", cursor: "pointer" }} data-testid={`sup-gen-faktur-${g.id}`}>➕ Buat No. Faktur</button>
                      )}
                    </div>
                   )}
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                {g.jobs.map((j) => (
                  <div key={j.id} style={{ background: C.card, border: `1px solid ${C.line}`, borderRadius: 12, padding: 14 }} data-testid={`sup-job-${j.id}`}>
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 10 }}>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 800, fontSize: 15 }}>{j.nopol || j.no_rangka || "(tanpa nopol)"}</div>
                        <div style={{ fontSize: 12, color: C.mute }}>{j.vehicle_type || "Unit"} · {j.asal_kota || "-"} → {j.tujuan_kota || "-"}</div>
                        {j.catatan && <div style={{ fontSize: 11, color: C.mute, marginTop: 2 }}>{j.catatan}</div>}
                      </div>
                      <StatusPill job={j} />
                    </div>
                    {/* Rincian pajak — PPh23 TERPISAH dari harga (bukan diskon) */}
                    {(() => {
                      const row = (k, v, opt = {}) => (
                        <div style={{ display: "flex", justifyContent: "space-between", fontSize: opt.big ? 14 : 12, marginTop: opt.mt || 0 }}>
                          <span style={{ color: C.mute }}>{k}</span>
                          <span style={{ fontWeight: opt.big ? 900 : 700, color: opt.c || C.ink }}>{fRp(v)}</span>
                        </div>
                      );
                      return (
                        <div style={{ marginTop: 10, borderTop: `1px solid ${C.line}`, paddingTop: 8 }}>
                          {row("DPP (harga jasa)", j.dpp != null ? j.dpp : j.total_harga)}
                          {j.ppn_enabled && row(`PPN (${j.ppn_rate ?? ""}%)`, j.ppn || 0, { c: C.blue })}
                          {row("Total Invoice", j.total_invoice != null ? j.total_invoice : j.total_harga, { big: true, mt: 2 })}
                          {j.pph23_enabled && row(`(−) PPh 23 (${j.pph23_rate ?? ""}%)`, j.pph23 || 0, { c: C.gold })}
                          {(j.ppn_enabled || j.pph23_enabled) && row("Net Transfer", j.net_transfer != null ? j.net_transfer : j.total_harga, { big: true, mt: 2 })}
                          {row("Sudah Transfer", j.total_terbayar || 0, { c: C.green })}
                          {row("Sisa Transfer", j.sisa_transfer != null ? j.sisa_transfer : (j.sisa || 0), { big: true, mt: 2, c: (j.sisa_transfer ?? j.sisa) > 0 ? C.red : C.green })}
                        </div>
                      );
                    })()}
                    {/* Toggle pajak — update live (langsung persist ke backend) */}
                    <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
                      {[["ppn_enabled", "Supplier kena PPN"], ["pph23_enabled", "Potong PPh 23"]].map(([key, lbl]) => {
                        const on = !!j[key];
                        return (
                          <button key={key} disabled={pajakBusy === j.id}
                            onClick={() => toggleJobPajak(j.id, { [key]: !on })}
                            data-testid={`sup-tax-${key}-${j.id}`}
                            style={{ flex: 1, minWidth: 130, padding: "8px 10px", borderRadius: 9, cursor: "pointer",
                              border: `1px solid ${on ? C.gold : C.line}`, background: on ? "#2a1f0d" : C.inpBg,
                              color: on ? C.gold : C.mute, fontSize: 12, fontWeight: 700, opacity: pajakBusy === j.id ? 0.6 : 1 }}>
                            {on ? "☑" : "☐"} {lbl}
                          </button>
                        );
                      })}
                    </div>
                    <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
                      {/* Opsi 1: bayar PO ini langsung (tanpa centang) — buka form bayar, jumlah = sisa, tinggal atur tanggal. */}
                      {j.sisa > 0 && <button style={{ ...BTN, flex: 1 }} onClick={() => { openDetail(j); setDpAmount(String(j.sisa)); }} data-testid={`sup-bayar-${j.id}`}>💵 Bayar PO Ini</button>}
                      <button style={{ ...BTN_GHOST, flex: 1 }} onClick={() => openDetail(j)} data-testid={`sup-detail-${j.id}`}>Lihat Detail</button>
                    </div>
                  </div>
                ))}
              </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* ═══ TAB PAJAK (Fase 2: ringkas read-only; workflow bukti potong = Fase 3) ═══ */}
          {tab === "pajak" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <div style={{ background: "#0d1b2a", border: `1px solid ${C.blue}`, borderRadius: 12, padding: "10px 12px", fontSize: 12, color: C.mute }}>
                Daftar tagihan yang <b style={{ color: C.ink }}>dipotong PPh 23</b>. Administrasi bukti potong (buat/setor, no & tanggal, upload) menyusul di <b style={{ color: C.ink }}>Fase 3</b>.
              </div>
              {pajakJobs.length === 0 && <div style={{ textAlign: "center", padding: 30, color: C.mute }}>Belum ada tagihan yang dipotong PPh 23.</div>}
              {pajakJobs.map((j) => (
                <div key={j.id} style={{ background: C.card, border: `1px solid ${C.line}`, borderRadius: 12, padding: 14 }} data-testid={`sup-pajak-${j.id}`}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 10 }}>
                    <div style={{ fontWeight: 800, fontSize: 14 }}>{j.nopol || j.no_rangka || "(tanpa nopol)"} <span style={{ color: C.mute, fontWeight: 400 }}>· {j.vehicle_type || "Unit"}</span></div>
                    <span style={{ fontSize: 10.5, fontWeight: 800, whiteSpace: "nowrap", borderRadius: 20, padding: "3px 9px",
                      color: j.pph23_status === "dipotong" ? C.green : C.yellow, background: j.pph23_status === "dipotong" ? "#0d2818" : "#2a2410" }}>
                      {j.pph23_status === "dipotong" ? "PPh23 Dipotong" : "PPh23 Pending"}
                    </span>
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, marginTop: 8 }}><span style={{ color: C.mute }}>DPP</span><b>{fRp(j.dpp != null ? j.dpp : j.total_harga)}</b></div>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12 }}><span style={{ color: C.mute }}>PPh 23 ({j.pph23_rate ?? ""}%)</span><b style={{ color: C.gold }}>{fRp(j.pph23 || 0)}</b></div>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12 }}><span style={{ color: C.mute }}>Bukti Potong</span><b style={{ color: C.mute }}>Belum dibuat</b></div>
                </div>
              ))}
              {pajakJobs.length > 0 && (
                <div style={{ background: C.card, border: `1px solid ${C.line}`, borderRadius: 12, padding: 14, display: "flex", justifyContent: "space-between" }}>
                  <b>Total PPh 23 Dipotong</b><b style={{ color: C.gold, fontSize: 16 }}>{fRp(pajakJobs.reduce((s, j) => s + (j.pph23 || 0), 0))}</b>
                </div>
              )}
            </div>
          )}

          {/* ═══ TAB RIWAYAT (timeline) ═══ */}
          {tab === "riwayat" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {(() => {
                const visKeys = [
                  ...(selected.rekon_payments || []).filter((p) => !hiddenSet.has(`rk:${p.id}`)).map((p) => `rk:${p.id}`),
                  ...txns.filter((t) => !hiddenSet.has(`tx:${t.key}`)).map((t) => `tx:${t.key}`),
                ];
                const arsipN = clearedSet.size;
                if (visKeys.length === 0 && arsipN === 0) return null;
                const allOn = visKeys.length > 0 && visKeys.every((k) => clrSel.has(k));
                return (
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", background: C.card, border: `1px solid ${C.line}`, borderRadius: 12, padding: "8px 12px" }} data-testid="sup-clear-bar">
                    {visKeys.length > 0 && (
                      <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12.5, fontWeight: 700, cursor: "pointer" }}>
                        <input type="checkbox" checked={allOn} onChange={() => setClrSel(allOn ? new Set() : new Set(visKeys))} style={{ width: 17, height: 17 }} data-testid="sup-clear-all" /> Pilih Semua
                      </label>
                    )}
                    <button style={{ ...BTN, padding: "6px 12px", fontSize: 12 }} disabled={clrBusy || [...clrSel].filter((k) => !hiddenSet.has(k)).length === 0}
                      onClick={() => runClear(false)} data-testid="sup-clear-do">✓ Clear yang dipilih{[...clrSel].filter((k) => !hiddenSet.has(k)).length ? ` (${[...clrSel].filter((k) => !hiddenSet.has(k)).length})` : ""}</button>
                    <button style={{ ...BTN_GHOST, padding: "6px 10px", fontSize: 11.5, marginLeft: "auto" }} onClick={() => { setShowArsip((v) => !v); setClrSel(new Set()); }} data-testid="sup-clear-arsip-toggle">
                      🗂️ Riwayat Clear / Arsip{arsipN ? ` (${arsipN})` : ""}
                    </button>
                  </div>
                );
              })()}
              {showArsip && (() => {
                const arsipRekon = (selected.rekon_payments || []).filter((p) => clearedSet.has(`rk:${p.id}`));
                const arsipTx = txns.filter((t) => clearedSet.has(`tx:${t.key}`));
                const metaOf = (k) => ((selected.riwayat_clear || []).find((e) => e.key === k) || {});
                const stamp = (k) => { const m = metaOf(k); return m.cleared_at ? `${fDate(m.cleared_at)} · ${m.cleared_by || "Admin"}` : ""; };
                const arsipKeys = [...arsipRekon.map((p) => `rk:${p.id}`), ...arsipTx.map((t) => `tx:${t.key}`)];
                const allOn = arsipKeys.length > 0 && arsipKeys.every((k) => clrSel.has(k));
                return (
                  <div style={{ background: C.card, border: `1px dashed ${C.mute}`, borderRadius: 12, padding: 12 }} data-testid="sup-arsip">
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", marginBottom: 6 }}>
                      <div style={{ fontSize: 13, fontWeight: 800 }}>🗂️ Riwayat Clear / Arsip — {arsipKeys.length}</div>
                      {arsipKeys.length > 0 && (
                        <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, cursor: "pointer", marginLeft: "auto" }}>
                          <input type="checkbox" checked={allOn} onChange={() => setClrSel(allOn ? new Set() : new Set(arsipKeys))} style={{ width: 16, height: 16 }} /> Pilih Semua
                        </label>
                      )}
                      <button style={{ ...BTN_GHOST, padding: "5px 10px", fontSize: 11.5 }} disabled={clrBusy || [...clrSel].filter((k) => clearedSet.has(k)).length === 0}
                        onClick={() => runClear(true)} data-testid="sup-clear-restore">↩️ Kembalikan dari Clear</button>
                    </div>
                    {arsipKeys.length === 0 && <div style={{ fontSize: 12, color: C.mute }}>Belum ada transaksi yang di-clear.</div>}
                    {arsipRekon.map((p) => (
                      <label key={p.id} style={{ display: "flex", gap: 10, alignItems: "center", padding: "7px 0", borderTop: `1px solid ${C.line}`, cursor: "pointer" }}>
                        <input type="checkbox" checked={clrSel.has(`rk:${p.id}`)} onChange={() => toggleClr(`rk:${p.id}`)} style={{ width: 17, height: 17, flexShrink: 0 }} />
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ fontSize: 13, fontWeight: 800 }}>{fRp(p.amount)} <span style={{ fontSize: 11, color: C.mute, fontWeight: 600 }}>· {fDate(p.tanggal)}{isBankFee(p) ? " · biaya admin bank" : ""}</span></div>
                          <div style={{ fontSize: 11, color: C.mute }}>{p.catatan || "Rekon Bank"} · clear {stamp(`rk:${p.id}`)}</div>
                        </div>
                      </label>
                    ))}
                    {arsipTx.map((t) => (
                      <label key={t.key} style={{ display: "flex", gap: 10, alignItems: "center", padding: "7px 0", borderTop: `1px solid ${C.line}`, cursor: "pointer" }}>
                        <input type="checkbox" checked={clrSel.has(`tx:${t.key}`)} onChange={() => toggleClr(`tx:${t.key}`)} style={{ width: 17, height: 17, flexShrink: 0 }} />
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ fontSize: 13, fontWeight: 800 }}>{fRp(t.total)} <span style={{ fontSize: 11, color: C.mute, fontWeight: 600 }}>· {fDate(t.tanggal)} · {t.metode || "Transfer"}</span></div>
                          <div style={{ fontSize: 11, color: C.mute }}>{t.allocs.length} unit · clear {stamp(`tx:${t.key}`)}</div>
                        </div>
                      </label>
                    ))}
                    <div style={{ fontSize: 10.5, color: C.mute, marginTop: 8 }}>Clear hanya menyembunyikan dari daftar utama. Data transaksi bank, alokasi PO, status pembayaran, dan PDF rekon tetap utuh.</div>
                  </div>
                );
              })()}
              {(selected.perlu_verifikasi || []).length > 0 && (
                <div style={{ background: "#1f1606", border: `1px solid ${C.gold}`, borderRadius: 12, padding: 12, marginBottom: 10 }} data-testid="sup-perlu-verifikasi">
                  <div style={{ fontSize: 13, fontWeight: 800, color: C.gold, marginBottom: 4 }}>⚠️ Perlu Verifikasi · {fRp(selected.total_perlu_verifikasi)}</div>
                  <div style={{ fontSize: 11.5, color: C.mute, marginBottom: 8 }}>
                    Transaksi bank ini kemungkinan SALINAN dari transaksi lain (tanggal, nominal, rekening sumber sama). Ditahan: <b>tidak dihitung</b> di total dan tidak dialokasikan otomatis.
                    Keputusan "duplikat / bukan duplikat" hanya oleh Super Admin atau Finance Approver (perlu login akun dan password ulang).
                  </div>
                  {selected.perlu_verifikasi.map((p) => (
                    <div key={p.id} style={{ display: "flex", justifyContent: "space-between", gap: 10, padding: "7px 0", borderTop: `1px solid ${C.line}`, flexWrap: "wrap", fontSize: 12.5 }}>
                      <div><b>{fRp(p.amount)}</b> · {fDate(p.tanggal)}<div style={{ fontSize: 10.5, color: C.mute }}>ID bank: {p.bank_transaction_id}</div></div>
                      <div style={{ fontSize: 10.5, color: C.mute, textAlign: "right" }}>kemungkinan salinan dari:{((p.dup_info && p.dup_info.kandidat) || []).map((k) => <div key={k.bank_transaction_id}>{k.bank_transaction_id} · {k.tingkat === "kuat" ? "bukti kuat" : "perlu dicek"}</div>)}</div>
                    </div>
                  ))}
                </div>
              )}
              {(selected.rekon_payments || []).filter((p) => !hiddenSet.has(`rk:${p.id}`)).length > 0 && (() => {
                const jobById = Object.fromEntries((selected.jobs || []).map((j) => [j.id, j]));
                return (
                <div style={{ background: "#1a1408", border: `1px solid ${C.gold}`, borderRadius: 12, padding: 12 }}>
                  <div style={{ fontSize: 13, fontWeight: 800, color: C.gold, marginBottom: 8 }}>🏦 Pembayaran dari Audit Rekon Bank</div>
                  {selected.rekon_payments.filter((p) => !hiddenSet.has(`rk:${p.id}`)).map((p) => {
                    const st = p.alloc_status;
                    const badge = (p.alokasi_yatim || 0) > 0 ? { t: `Perlu Hubungkan Ulang · ${fRp(p.alokasi_yatim)} menunjuk unit yang sudah tidak ada`, c: C.red }
                      : st === "allocated" ? { t: "Dialokasikan", c: C.green } : st === "partial" ? { t: `Sebagian · sisa ${fRp(p.unallocated)}`, c: C.gold } : { t: "Belum Dialokasikan", c: C.red };
                    return (
                      <div key={p.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, padding: "9px 0", borderTop: `1px solid ${C.line}`, flexWrap: "wrap" }} data-testid={`sup-rekon-${p.id}`}>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: 13.5, fontWeight: 800 }}>
                            <input type="checkbox" checked={clrSel.has(`rk:${p.id}`)} onChange={() => toggleClr(`rk:${p.id}`)} style={{ width: 17, height: 17, verticalAlign: "middle", marginRight: 8 }} data-testid={`sup-clear-chk-rk-${p.id}`} />
                            {fRp(p.amount)} <span style={{ fontSize: 11, fontWeight: 700, color: badge.c }}>· {badge.t}</span>
                            {isBankFee(p) && <span style={{ fontSize: 10.5, fontWeight: 700, color: C.mute, marginLeft: 6 }}>· biaya admin bank</span>}
                          </div>
                          <div style={{ fontSize: 11, color: C.mute, marginTop: 2 }}>{fDate(p.tanggal)}{p.catatan ? ` · ${p.catatan}` : ""} · btx {p.bank_transaction_id}</div>
                          {(p.refund_offsets || []).length > 0 && (
                            <div style={{ fontSize: 11.5, color: C.gold, marginTop: 3 }} data-testid={`sup-rekon-kembali-${p.id}`}>
                              ↩ Transfer {fRp(p.amount_asli || p.amount)} dikurangi dana dikembalikan {fRp((p.refund_offsets || []).reduce((a, o) => a + (Number(o.amount) || 0), 0))}
                              {(p.refund_offsets || []).filter((o) => String(o.id || "").startsWith("manual-")).map((o) => (
                                <span key={o.id} style={{ marginLeft: 8 }}>
                                  · {fRp(o.amount)}{o.tanggal ? ` (${fDate(o.tanggal)})` : ""}{o.catatan ? ` ${o.catatan}` : ""}{" "}
                                  <button style={{ background: "none", border: "none", color: C.red, textDecoration: "underline", cursor: "pointer", fontSize: 11.5, padding: 0 }} onClick={() => batalKembali(p, o)} data-testid={`sup-rekon-kembali-batal-${o.id}`}>Batalkan</button>
                                </span>
                              ))}
                            </div>
                          )}
                          {(p.allocations || []).length > 0 ? (
                            <div style={{ fontSize: 11.5, color: C.green, marginTop: 3 }}>
                              → Bayar: {p.allocations.map((a) => { const j = jobById[a.job_id]; const nm = (j && (j.nopol || j.vehicle_type)) || a.job_id; return `${nm} ${fRp(a.amount)}`; }).join("  ·  ")}
                            </div>
                          ) : (
                            <div style={{ fontSize: 11.5, color: C.gold, marginTop: 3 }}>→ Belum dialokasikan ke tagihan</div>
                          )}
                        </div>
                        <div style={{ display: "flex", gap: 6 }}>
                          <button style={{ ...BTN_GHOST, padding: "6px 10px" }} onClick={() => openAlloc(p)} data-testid={`sup-rekon-alloc-${p.id}`}>Alokasikan</button>
                          {!isBankFee(p) && <button style={{ ...BTN_GHOST, padding: "6px 10px", color: C.gold, borderColor: C.gold }} onClick={() => openKembali(p)} data-testid={`sup-rekon-kembali-btn-${p.id}`}>↩ Dana dikembalikan</button>}
                          <button style={{ ...BTN_GHOST, padding: "6px 10px", color: C.red, borderColor: C.red }} onClick={() => reverseRekon(p)}>Reverse</button>
                        </div>
                      </div>
                    );
                  })}
                  <div style={{ fontSize: 10.5, color: C.mute, marginTop: 8 }}>Uang ini sudah ditransfer ke supplier. Alokasikan ke PO/tagihan supaya mengurangi Sisa unit. Pembatalan lewat <b style={{ color: C.ink }}>Reverse</b> (bukan hapus).</div>
                </div>
                );
              })()}
              {(selected.rekon_reversed || []).length > 0 && (
                <div style={{ background: C.card, border: `1px dashed ${C.red}`, borderRadius: 12, padding: 12 }} data-testid="sup-rekon-reversed">
                  <div style={{ fontSize: 13, fontWeight: 800, color: C.red, marginBottom: 6 }}>↩️ Rekon dibatalkan (Reverse) — {(selected.rekon_reversed || []).length}</div>
                  {selected.rekon_reversed.map((p) => (
                    <div key={p.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, padding: "8px 0", borderTop: `1px solid ${C.line}`, flexWrap: "wrap" }}>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 13.5, fontWeight: 800 }}>{fRp(p.amount)} <span style={{ fontSize: 11, color: C.mute }}>· {fDate(p.tanggal)}</span></div>
                        <div style={{ fontSize: 11, color: C.mute, marginTop: 2 }}>btx {p.bank_transaction_id}{p.reversal_reason ? ` · alasan: ${p.reversal_reason}` : ""}</div>
                      </div>
                      <button style={{ ...BTN_GHOST, padding: "6px 10px" }} onClick={() => restoreRekon(p)} data-testid={`sup-rekon-restore-${p.id}`}>Pulihkan</button>
                    </div>
                  ))}
                  <div style={{ fontSize: 10.5, color: C.mute, marginTop: 8 }}>Pembayaran yang dibatalkan nggak dihitung di tagihan & PDF. <b style={{ color: C.ink }}>Pulihkan</b> = kembali jadi Belum Dialokasikan, lalu dibagi ulang.</div>
                </div>
              )}
              {txns.length === 0 && (selected.rekon_payments || []).length === 0 && <div style={{ textAlign: "center", padding: 30, color: C.mute }}>Belum ada pembayaran.</div>}
              {txns.length + (selected.rekon_payments || []).length > 0 && txns.filter((t) => !hiddenSet.has(`tx:${t.key}`)).length === 0 && (selected.rekon_payments || []).filter((p) => !hiddenSet.has(`rk:${p.id}`)).length === 0 && (
                <div style={{ textAlign: "center", padding: 24, color: C.mute, fontSize: 13 }}>Semua transaksi sudah di-clear atau sudah lunas. Yang lunas ada di tab "Selesai"; yang di-clear ada di "🗂️ Riwayat Clear / Arsip".</div>
              )}
              {txns.filter((t) => !hiddenSet.has(`tx:${t.key}`)).map((tx) => (
                <div key={tx.key} style={{ display: "flex", gap: 8, alignItems: "stretch" }}>
                  <label style={{ display: "flex", alignItems: "center", padding: "0 4px", cursor: "pointer" }}>
                    <input type="checkbox" checked={clrSel.has(`tx:${tx.key}`)} onChange={() => toggleClr(`tx:${tx.key}`)} style={{ width: 18, height: 18 }} data-testid={`sup-clear-chk-tx-${tx.key}`} />
                  </label>
                <button onClick={() => setTxnDetail(tx)} style={{ flex: 1, textAlign: "left", background: C.card, border: `1px solid ${C.line}`, borderRadius: 12, padding: 14, cursor: "pointer", color: C.ink }} data-testid={`sup-txn-${tx.key}`}>
                  {/* Card utama = TRANSAKSI BANK: tanggal + nominal + status. Unit cuma helper kecil. */}
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
                    <div>
                      <div style={{ fontSize: 12, color: C.mute }}>{fDate(tx.tanggal)}</div>
                      <div style={{ fontSize: 14, fontWeight: 800, marginTop: 2 }}>{tx.metode || "Transfer"}{tx.bank ? ` · ${tx.bank}` : ""}</div>
                      <div style={{ fontSize: 11.5, color: C.mute, marginTop: 3 }}>{tx.no_referensi ? `Ref ${tx.no_referensi} · ` : ""}Dialokasikan ke {tx.allocs.length} unit{tx.bukti_url ? " · 📎 bukti" : ""}</div>
                    </div>
                    <div style={{ textAlign: "right" }}>
                      <div style={{ fontSize: 17, fontWeight: 900, color: C.green }}>{fRp(tx.total)}</div>
                      <div style={{ fontSize: 11.5, fontWeight: 800, color: C.green, marginTop: 3 }}>✓ Diterima</div>
                    </div>
                  </div>
                </button>
                </div>
              ))}
            </div>
          )}

          {/* ═══ TAB SELESAI: invoice/unit lunas + pembayarannya (tampilan saja; tidak mengubah data) ═══ */}
          {tab === "selesai" && (() => {
            const lunasJobs = jobs.filter((j) => settledJob(j) && !selesaiHidden.has(j.id));
            const hiddenJobs = jobs.filter((j) => settledJob(j) && selesaiHidden.has(j.id));
            const grp = new Map();
            lunasJobs.forEach((j) => { const k = (j.no_invoice_supplier || "").trim() || "_none"; if (!grp.has(k)) grp.set(k, []); grp.get(k).push(j); });
            const jobNm = (j) => j.nopol || j.no_rangka || "-";
            return (
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }} data-testid="sup-selesai">
                <div style={{ fontSize: 12, color: C.mute }}>Invoice/unit yang sudah <b style={{ color: C.green }}>lunas</b> dan pembayarannya. Hanya dipindah tampilannya; angka dan data tetap sama.</div>
                {lunasJobs.length === 0 && <div style={{ textAlign: "center", padding: 30, color: C.mute }}>Belum ada yang lunas.</div>}
                {[...grp.entries()].map(([k, js]) => (
                  <div key={k} style={{ background: C.card, border: `1px solid ${C.line}`, borderRadius: 12, padding: 12 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "baseline" }}>
                      <div style={{ fontWeight: 800, fontSize: 13.5, color: k === "_none" ? C.gold : C.ink, minWidth: 0, overflowWrap: "anywhere" }}>{k === "_none" ? "Tanpa nomor invoice" : `Inv ${k}`}</div>
                      <div style={{ fontWeight: 900, color: C.green, whiteSpace: "nowrap" }}>✓ {fRp(js.reduce((a, j) => a + (j.total_harga || 0), 0))}</div>
                    </div>
                    <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 6 }}>
                      <button disabled={selBusy} onClick={() => sembunyiUnit(js.map((j) => j.id), false)} style={{ ...BTN_GHOST, minHeight: 34, padding: "5px 12px", fontSize: 12, color: C.mute }} data-testid={`sup-selesai-hide-${k}`}>🙈 Sembunyikan semua ({js.length})</button>
                    </div>
                    {js.map((j) => (
                      <div key={j.id} style={{ display: "flex", justifyContent: "space-between", gap: 8, fontSize: 12, color: C.mute, padding: "4px 0", borderTop: `1px dashed ${C.line}`, marginTop: 4 }}>
                        <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>{jobNm(j)} · {j.asal_kota || "-"} → {j.tujuan_kota || "-"}</span>
                        <span style={{ whiteSpace: "nowrap", display: "flex", gap: 8, alignItems: "baseline" }}>{fRp(j.total_harga)}<button disabled={selBusy} onClick={() => sembunyiUnit([j.id], false)} style={{ background: "none", border: "none", color: C.mute, cursor: "pointer", fontSize: 12, textDecoration: "underline" }}>Sembunyikan</button></span>
                      </div>
                    ))}
                  </div>
                ))}
                {hiddenJobs.length > 0 && (
                  <div style={{ background: C.card, border: `1px dashed ${C.line}`, borderRadius: 12, padding: 12 }}>
                    <button onClick={() => setShowHid((v) => !v)} style={{ background: "none", border: "none", color: C.gold, fontWeight: 800, fontSize: 13, cursor: "pointer", padding: 0 }} data-testid="sup-selesai-hidden-toggle">🗂️ Disembunyikan ({hiddenJobs.length}) {showHid ? "▲" : "▼"}</button>
                    {showHid && hiddenJobs.map((j) => (
                      <div key={j.id} style={{ display: "flex", justifyContent: "space-between", gap: 8, fontSize: 12, color: C.mute, padding: "6px 0", borderTop: `1px dashed ${C.line}`, marginTop: 6, alignItems: "center" }}>
                        <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>{jobNm(j)} · {fRp(j.total_harga)}{j.no_invoice_supplier ? ` · Inv ${j.no_invoice_supplier}` : ""}</span>
                        <button disabled={selBusy} onClick={() => sembunyiUnit([j.id], true)} style={{ ...BTN_GHOST, minHeight: 32, padding: "4px 10px", fontSize: 12 }}>Kembalikan</button>
                      </div>
                    ))}
                  </div>
                )}
                {(() => { const lama = [...settledRekon.filter((p) => String(p.tanggal || "").slice(0, 10) <= BATAS_HAPUS).map((p) => `rk:${p.id}`), ...settledTxns.filter((t) => String(t.tanggal || "").slice(0, 10) <= BATAS_HAPUS).map((t) => `tx:${t.key}`)]; return lama.length > 0 && <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 6 }}><button disabled={selBusy} onClick={() => hapusPermanen(lama)} style={{ ...BTN_GHOST, minHeight: 34, padding: "5px 12px", fontSize: 12, color: C.red }} data-testid="sup-hapus-lama">🗑️ Hapus semua pembayaran lama s/d 30 Jun 2026 ({lama.length})</button></div>; })()}
                {(settledTxns.filter((t) => !clearedSet.has(`tx:${t.key}`)).length + settledRekon.filter((p) => !clearedSet.has(`rk:${p.id}`)).length) > 0 && <div style={{ fontSize: 13, fontWeight: 800, color: C.gold, marginTop: 6 }}>Pembayaran yang sudah lunas ({settledTxns.filter((t) => !clearedSet.has(`tx:${t.key}`)).length + settledRekon.filter((p) => !clearedSet.has(`rk:${p.id}`)).length})</div>}
                {settledRekon.filter((p) => !clearedSet.has(`rk:${p.id}`)).map((p) => (
                  <div key={p.id} style={{ background: C.card, border: `1px solid ${C.line}`, borderRadius: 12, padding: 12 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}><b>{fRp(p.amount)}</b><span style={{ fontSize: 12, color: C.mute }}>{fDate(p.tanggal)}</span></div>
                    <div style={{ fontSize: 11.5, color: C.mute, marginTop: 3 }}>Rekon Bank · dialokasikan ke {(p.allocations || []).length} unit lunas{p.catatan ? ` · ${p.catatan}` : ""}</div>
                    <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 4 }}><button disabled={selBusy} onClick={() => sembunyiBayar([`rk:${p.id}`])} style={{ background: "none", border: "none", color: C.mute, cursor: "pointer", fontSize: 12, textDecoration: "underline" }}>Sembunyikan</button>{String(p.tanggal || "").slice(0, 10) <= BATAS_HAPUS && <button disabled={selBusy} onClick={() => hapusPermanen([`rk:${p.id}`])} style={{ background: "none", border: "none", color: C.red, cursor: "pointer", fontSize: 12, textDecoration: "underline", marginLeft: 14 }} data-testid={`sup-hapus-rk-${p.id}`}>🗑️ Hapus</button>}</div>
                  </div>
                ))}
                {settledTxns.filter((t) => !clearedSet.has(`tx:${t.key}`)).map((t) => (
                  <div key={t.key} style={{ background: C.card, border: `1px solid ${C.line}`, borderRadius: 12, padding: 12 }}>
                    <button onClick={() => setTxnDetail(t)} style={{ display: "block", width: "100%", textAlign: "left", background: "none", border: "none", padding: 0, color: C.ink, cursor: "pointer" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}><b>{fRp(t.total)}</b><span style={{ fontSize: 12, color: C.mute }}>{fDate(t.tanggal)}</span></div>
                      <div style={{ fontSize: 11.5, color: C.mute, marginTop: 3 }}>{t.metode || "Transfer"}{t.bank ? ` · ${t.bank}` : ""} · {t.allocs.length} unit lunas{t.no_referensi ? ` · Ref ${t.no_referensi}` : ""}</div>
                    </button>
                    <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 4 }}><button disabled={selBusy} onClick={() => sembunyiBayar([`tx:${t.key}`])} style={{ background: "none", border: "none", color: C.mute, cursor: "pointer", fontSize: 12, textDecoration: "underline" }}>Sembunyikan</button>{String(t.tanggal || "").slice(0, 10) <= BATAS_HAPUS && <button disabled={selBusy} onClick={() => hapusPermanen([`tx:${t.key}`])} style={{ background: "none", border: "none", color: C.red, cursor: "pointer", fontSize: 12, textDecoration: "underline", marginLeft: 14 }} data-testid={`sup-hapus-tx-${t.key}`}>🗑️ Hapus</button>}</div>
                  </div>
                ))}
              </div>
            );
          })()}

          {/* ═══ TAB DOKUMEN ═══ */}
          {tab === "dokumen" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {dokumens.length === 0 && <div style={{ textAlign: "center", padding: 30, color: C.mute }}>Belum ada bukti transfer terupload.</div>}
              {dokumens.map((d) => (
                <a key={d.id} href={resolveUrl(d.url)} target="_blank" rel="noreferrer" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", background: C.card, border: `1px solid ${C.line}`, borderRadius: 12, padding: 14, textDecoration: "none", color: C.ink }}>
                  <div><div style={{ fontWeight: 700, fontSize: 13 }}>📎 {d.nopol} · {d.metode}</div><div style={{ fontSize: 12, color: C.mute }}>{fDate(d.tanggal)}</div></div>
                  <div style={{ fontWeight: 800, color: C.green }}>{fRp(d.amount)}</div>
                </a>
              ))}
            </div>
          )}
        </>
      )}

      {/* ── Modal alokasi pembayaran Rekon ── */}
      {kembaliPay && (
        <Modal title="↩ Dana dikembalikan supplier" onClose={() => setKembaliPay(null)}
          foot={<button style={BTN} disabled={kembaliBusy || kembaliNom <= 0 || !(kembaliPrev && kembaliPrev.ok)} onClick={simpanKembali} data-testid="sup-kembali-simpan">{kembaliBusy ? "…" : "Catat pengembalian"}</button>}>
          <label style={{ fontSize: 12, color: C.mute }}>Dikembalikan dari transfer yang mana?</label>
          <select style={{ ...I, marginBottom: 6 }} value={kembaliPay.id} onChange={(e) => { const x = kembaliKandidat.find((k) => k.id === e.target.value); if (x) { setKembaliPay(x); setKembaliPrev(null); } }} data-testid="sup-kembali-pilih">
            {kembaliKandidat.map((k) => <option key={k.id} value={k.id}>{fDate(k.tanggal)} · {fRp(k.amount)}{(k.allocations || []).length ? "" : " · belum dialokasikan"}</option>)}
          </select>
          <div style={{ fontSize: 12, color: C.mute, marginBottom: 10, lineHeight: 1.5 }}>
            Nominal ini dikurangi dari transfer itu, jadi tagihan unit terbuka lagi dan <b style={{ color: C.ink }}>Sisa naik</b>. Bisa dibatalkan.
          </div>
          <label style={{ fontSize: 12, color: C.mute }}>Nominal dikembalikan (Rp)</label>
          <input style={{ ...I, marginBottom: 10 }} inputMode="numeric" value={kembaliForm.nominal} onChange={(e) => setKembaliForm((f) => ({ ...f, nominal: e.target.value }))} placeholder="mis. 6200000" data-testid="sup-kembali-nominal" />
          <label style={{ fontSize: 12, color: C.mute }}>Tanggal uang kembali</label>
          <input type="date" style={{ ...I, marginBottom: 10 }} value={kembaliForm.tanggal} onChange={(e) => setKembaliForm((f) => ({ ...f, tanggal: e.target.value }))} data-testid="sup-kembali-tanggal" />
          <label style={{ fontSize: 12, color: C.mute }}>Catatan (opsional)</label>
          <input style={{ ...I, marginBottom: 10 }} value={kembaliForm.catatan} onChange={(e) => setKembaliForm((f) => ({ ...f, catatan: e.target.value }))} placeholder="mis. dikembalikan, supplier hanya tagih Inv 01" data-testid="sup-kembali-catatan" />
          {kembaliPrev && !kembaliPrev.ok && <div style={{ fontSize: 12, color: C.red }} data-testid="sup-kembali-err">{kembaliPrev.err}</div>}
          {kembaliPrev && kembaliPrev.ok && (
            <div style={{ fontSize: 12, color: C.ink, background: "#1a1408", border: `1px solid ${C.gold}`, borderRadius: 8, padding: "8px 10px", lineHeight: 1.6 }} data-testid="sup-kembali-prev">
              Pembayaran jadi <b>{fRp(kembaliPrev.amount_baru)}</b>.<br />
              Dikurangi dari: {(kembaliPrev.dikurangi || []).length ? kembaliPrev.dikurangi.map((d) => `${d.unit} ${fRp(d.amount)}`).join(", ") : "—"}
              {kembaliPrev.dari_belum_alokasi > 0 && <><br />Dari Belum Dialokasikan: {fRp(kembaliPrev.dari_belum_alokasi)}</>}
            </div>
          )}
        </Modal>
      )}
      {allocPay && (
        <Modal title={`Alokasikan ${fRp(allocPay.amount)}`} onClose={() => setAllocPay(null)}
          foot={<button style={BTN} disabled={allocSaving} onClick={saveAlloc} data-testid="sup-alloc-save">{allocSaving ? "…" : "💾 Simpan Alokasi"}</button>}>
          <div style={{ fontSize: 12, color: C.mute, marginBottom: 10 }}>
            Pilih tagihan/unit + jumlah. Total alokasi ≤ {fRp(allocPay.amount)}.
            Belum dialokasi: <b style={{ color: allocTotal > allocPay.amount ? C.red : C.gold }}>{fRp(Math.max(0, allocPay.amount - allocTotal))}</b>
            {allocTotal > allocPay.amount && <span style={{ color: C.red }}> · melebihi nominal!</span>}
          </div>
          <button style={{ ...BTN, background: C.gold, borderColor: C.gold, color: "#111", marginBottom: 8, width: "100%" }} onClick={suggestAlloc} data-testid="sup-alloc-suggest">
            🎯 Cocokkan Otomatis (nominal pas ke faktur)
          </button>
          {allocNote && <div style={{ fontSize: 11.5, color: C.ink, background: "#1a1408", border: `1px solid ${C.gold}`, borderRadius: 8, padding: "8px 10px", marginBottom: 10, lineHeight: 1.5 }} data-testid="sup-alloc-note">{allocNote}</div>}
          <button style={{ ...BTN, background: C.green, borderColor: C.green, marginBottom: 12, width: "100%" }} onClick={autoFillAlloc} data-testid="sup-alloc-autofill">
            ⚡ Isi Otomatis (berurutan dari tagihan paling atas)
          </button>
          {allocRows.map((r, i) => (
            <div key={i} style={{ display: "flex", gap: 8, marginBottom: 8 }}>
              <select style={{ ...I, flex: 1.6 }} value={r.job_id} onChange={(e) => setAllocRows((rows) => rows.map((x, k) => k === i ? { ...x, job_id: e.target.value } : x))} data-testid={`sup-alloc-job-${i}`}>
                <option value="">— pilih unit/PO —</option>
                {(selected.jobs || []).map((j) => <option key={j.id} value={j.id}>{j.nopol || j.no_rangka || j.kategori || j.id} · sisa {fRp(j.sisa || 0)}</option>)}
              </select>
              <input inputMode="numeric" style={{ ...I, flex: 1 }} value={r.amount ? Number(onlyDigits(r.amount)).toLocaleString("id-ID") : ""} onChange={(e) => setAllocRows((rows) => rows.map((x, k) => k === i ? { ...x, amount: onlyDigits(e.target.value) } : x))} placeholder="Jumlah" data-testid={`sup-alloc-amt-${i}`} />
              <button style={{ ...BTN_GHOST, padding: "0 10px", color: C.red }} onClick={() => setAllocRows((rows) => rows.filter((_, k) => k !== i))}>✕</button>
            </div>
          ))}
          <button style={{ ...BTN_GHOST, marginTop: 4 }} onClick={() => setAllocRows((rows) => [...rows, { job_id: "", amount: "" }])}>+ Tambah baris alokasi</button>
        </Modal>
      )}

      {/* ── Sticky bottom bar (tab Pembayaran) ── */}
      {selected && tab === "pembayaran" && unpaidJobs.length > 0 && (
        <div style={{ position: "fixed", left: 0, right: 0, bottom: 0, zIndex: 50, background: C.card, borderTop: `1px solid ${C.inpLine}`, padding: "12px 16px calc(env(safe-area-inset-bottom) + 12px)", boxShadow: "0 -6px 24px rgba(0,0,0,.4)" }}>
          <div style={{ maxWidth: 760, margin: "0 auto", display: "flex", alignItems: "center", gap: 12 }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 11, color: C.mute }}>{selectedPayJobs.length} tagihan · dipilih {fRp(totalSelSisa)}</div>
              <div style={{ fontSize: 20, fontWeight: 900 }}>{fRp(pNum(payAmount))}</div>
            </div>
            <button style={{ ...BTN, flex: "0 0 auto", minWidth: 170, opacity: (selectedPayJobs.length && pNum(payAmount) > 0) ? 1 : 0.6 }} onClick={doBatchPay} disabled={paySaving} data-testid="sup-pay-save">
              {paySaving ? "Menyimpan…" : "💾 Simpan Pembayaran"}
            </button>
          </div>
        </div>
      )}

      {/* ── Modal: Tarik dari PO ── */}
      {tarikOpen && (
        <Modal title="Tarik Unit dari PO" onClose={() => setTarikOpen(false)}
          foot={<>{tarikSelArr.filter((r) => !(pNum(r.total_harga) > 0)).length > 0 && <span style={{ marginRight: "auto", alignSelf: "center", fontSize: 12, fontWeight: 700, color: C.red }} data-testid="sup-tarik-hint">{tarikSelArr.filter((r) => !(pNum(r.total_harga) > 0)).length} unit belum diisi HPP — tidak ikut ditarik</span>}<button style={BTN_GHOST} onClick={() => setTarikOpen(false)}>Batal</button><button style={BTN} onClick={doTarik} disabled={tarikSaving} data-testid="sup-tarik-save">{tarikSaving ? "Menarik…" : `Tarik ${tarikSelArr.length} Unit${tarikTotal > 0 ? ` · ${fRp(tarikTotal)}` : ""}`}</button></>}>
          <div style={{ fontSize: 12, color: C.mute, marginBottom: 10 }}>Centang unit, isi HPP (biaya ke supplier ini). Unit, nopol &amp; customer otomatis dari PO. Asal–tujuan juga dari PO, tapi bisa diketik manual untuk pembelian ini (mis. unit transit yang dilanjutkan supplier lain).</div>
          <input style={{ ...I, marginBottom: 10 }} placeholder="🔎 cari: no PO / no rangka / nama pelanggan / asal / tujuan" value={tarikQ} onChange={(e) => setTarikQ(e.target.value)} data-testid="sup-tarik-search" />
          <div style={{ marginBottom: 12 }}>{renderProjPicker()}</div>
          <div style={{ marginBottom: 12 }}>{renderTagInput()}</div>
          {tarikLoading ? <div style={{ padding: 20, textAlign: "center", color: C.mute }}>Memuat…</div> : (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {tarikRows.map((row) => {
                const on = !!tarikSel[row.key];
                return (
                  <div key={row.key} style={{ border: `1px solid ${on ? C.gold : C.line}`, borderRadius: 10, padding: 12, background: on ? "#1a1408" : C.inpBg }}>
                    <label style={{ display: "flex", gap: 10, alignItems: "flex-start", cursor: "pointer" }}>
                      <input type="checkbox" checked={on} onChange={() => toggleTarik(row)} style={{ width: 20, height: 20, marginTop: 2, flexShrink: 0 }} />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 14, fontWeight: 700 }}>{row.nopol || row.no_rangka || "(tanpa nopol)"} · {row.vehicle_type}</div>
                        <div style={{ fontSize: 12, color: C.mute }}>{row.asal_kota} → {row.tujuan_kota}{row.customer ? ` · ${row.customer}` : ""}</div>
                      </div>
                    </label>
                    {on && <div style={{ marginTop: 8 }}><input style={I} inputMode="numeric" placeholder="HPP / Total Harga ke supplier (Rp)" value={fmtRpInput(tarikSel[row.key].total_harga)} onChange={(e) => setTarikHarga(row.key, onlyDigits(e.target.value))} /></div>}
                    {on && (
                      <div style={{ marginTop: 8, display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                        <div><div style={{ ...L }}>Asal (pembelian ini)</div><input style={I} value={tarikSel[row.key].asal_kota || ""} onChange={(e) => setTarikRute(row.key, "asal_kota", e.target.value)} placeholder="Kosongkan kalau tanpa rute" data-testid="sup-tarik-asal" /></div>
                        <div><div style={{ ...L }}>Tujuan (pembelian ini)</div><input style={I} value={tarikSel[row.key].tujuan_kota || ""} onChange={(e) => setTarikRute(row.key, "tujuan_kota", e.target.value)} placeholder="Kosongkan kalau tanpa rute" data-testid="sup-tarik-tujuan" /></div>
                        <div style={{ gridColumn: "1 / -1" }}>
                          <div style={{ ...L }}>Keterangan (opsional)</div>
                          <input style={I} value={tarikSel[row.key].catatan || ""} onChange={(e) => setTarikRute(row.key, "catatan", e.target.value)} placeholder="mis. Jasa serah terima port" data-testid="sup-tarik-ket" />
                          <button type="button" style={{ ...BTN_GHOST, marginTop: 8, padding: "6px 12px", fontSize: 12, minHeight: 0 }} onClick={() => kosongkanTarikRute(row.key)} data-testid="sup-tarik-kosong">Kosongkan Asal–Tujuan</button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
              {tarikRows.length === 0 && <div style={{ padding: 16, textAlign: "center", color: C.mute, fontSize: 12 }}>Tidak ada order.</div>}
            </div>
          )}
        </Modal>
      )}

      {/* ── Modal: Rekap A4 (No. Dokumen + Cetak/Simpan) ── */}
      {rekapOpen && selected && (
        <Modal title="Rekap Supplier — No. Dokumen" onClose={() => setRekapOpen(false)}
          foot={<>
            <button style={BTN_GHOST} onClick={() => setRekapOpen(false)}>Batal</button>
            <button style={BTN_GHOST} onClick={() => { const j = chosenJobs(); if (!j.length) { flash("Centang minimal 1 unit dulu"); return; } setFormatChooser({ jobs: j, noDoc: rekapNo, tgl: rekapTgl }); }} data-testid="sup-rekap-print">🖨️ Cetak</button>
            <button style={BTN_GHOST} onClick={kirimRekapWa} disabled={rekapWaBusy} data-testid="sup-rekap-wa" title="Kirim sebagai gambar tajam lewat WhatsApp">{rekapWaBusy ? "Membuat…" : "📲 WhatsApp"}</button>
            <button style={BTN} onClick={saveRekapHistori} disabled={rekapSaving} data-testid="sup-rekap-save">{rekapSaving ? "Menyimpan…" : "💾 Simpan ke Histori"}</button>
          </>}>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div>
              <div style={{ ...L }}>No. Dokumen (otomatis — bisa diubah manual)</div>
              <input style={I} value={rekapNo} onChange={(e) => setRekapNo(e.target.value)} placeholder="RPS/AAL/..." data-testid="sup-rekap-no" />
              <div style={{ fontSize: 11, color: C.mute, marginTop: 4 }}>Kosongkan = otomatis ({supplierAutoDocNo()}). Isi manual untuk samakan dengan nomor lain.</div>
            </div>
            <div>
              <div style={{ ...L }}>Tanggal Laporan (bisa diubah manual)</div>
              <input style={I} type="date" value={rekapTgl} onChange={(e) => setRekapTgl(e.target.value)} data-testid="sup-rekap-tgl" />
              <div style={{ fontSize: 11, color: C.mute, marginTop: 4 }}>Default hari ini. Ubah kalau mau tanggal laporan berbeda.</div>
            </div>
            {groupIdsOf(selected).length > 1 && (
              <div data-testid="sup-rekap-proj">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                  <div style={{ ...L, margin: 0 }}>Projek yang dicetak — klik untuk pilih ({groupIdsOf(selected).filter((g) => rekapProjSet.has(g)).length}/{groupIdsOf(selected).length})</div>
                  <div style={{ display: "flex", gap: 6 }}>
                    <button style={{ ...BTN_GHOST, padding: "4px 10px", fontSize: 11, minHeight: 0 }} onClick={() => setAllRekapProj(true)}>Semua</button>
                    <button style={{ ...BTN_GHOST, padding: "4px 10px", fontSize: 11, minHeight: 0 }} onClick={() => setAllRekapProj(false)}>Kosongkan</button>
                  </div>
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                  {groupIdsOf(selected).map((g) => {
                    const on = rekapProjSet.has(g);
                    const ids = groupIdsOf(selected);
                    const nama = g === "_none" ? "Tanpa projek" : ((selected.projects || []).find((p) => p.id === g)?.nama || "Projek");
                    const n = (selected.jobs || []).filter((j) => groupKey(j, ids) === g).length;
                    return (
                      <button key={g} type="button" onClick={() => toggleRekapProj(g)} data-testid={`sup-rekap-proj-${g}`}
                        style={{ display: "flex", alignItems: "center", gap: 7, padding: "9px 12px", borderRadius: 12, cursor: "pointer", fontSize: 13, fontWeight: 700, textAlign: "left",
                          border: `1.5px solid ${on ? C.gold : C.inpLine}`, background: on ? "#2a1f0d" : C.inpBg, color: on ? C.gold : C.ink }}>
                        <span style={{ fontSize: 15 }}>{on ? "☑" : "☐"}</span>
                        <span>📁 {nama} <span style={{ fontWeight: 500, color: C.mute }}>· {n} unit</span></span>
                      </button>
                    );
                  })}
                </div>
                <div style={{ fontSize: 11, color: C.mute, marginTop: 6 }}>Bisa pilih beberapa projek sekaligus; semuanya dicetak dalam satu dokumen, dipisah per grup.</div>
              </div>
            )}
            {(selected.rekon_payments || []).length > 0 && (
              <div style={{ background: "#1a1408", border: `1px solid ${C.gold}`, borderRadius: 12, padding: 10 }} data-testid="sup-rekap-tembak">
                <div style={{ fontSize: 12.5, fontWeight: 800, color: C.gold, marginBottom: 6 }}>🎯 Tembak Rekon ke {chosenJobs().length} unit yang dicentang</div>
                {selected.rekon_payments.map((p) => (
                  <div key={p.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, padding: "7px 0", borderTop: `1px solid ${C.line}`, flexWrap: "wrap" }}>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 13, fontWeight: 800 }}>{fRp(p.amount)} <span style={{ fontSize: 10.5, fontWeight: 600, color: p.alloc_status === "allocated" ? C.green : C.gold }}>· {p.alloc_status === "allocated" ? "Dialokasikan" : p.alloc_status === "partial" ? `Sebagian · sisa ${fRp(p.unallocated)}` : "Belum dialokasikan"}</span></div>
                      <div style={{ fontSize: 10.5, color: C.mute }}>{fDate(p.tanggal)}{p.catatan ? ` · ${p.catatan}` : ""}</div>
                    </div>
                    <button style={{ ...BTN, padding: "6px 12px", background: C.gold, borderColor: C.gold, color: "#111" }} disabled={!!tembakBusy}
                      onClick={() => tembakRekon(p)} data-testid={`sup-rekap-tembak-${p.id}`}>{tembakBusy === p.id ? "…" : "🎯 Tembak"}</button>
                  </div>
                ))}
                <div style={{ fontSize: 10.5, color: C.mute, marginTop: 6 }}>Nominal dicocokkan ke faktur/unit yang pas (kalau tidak ada → berurutan), hanya ke unit yang dicentang di bawah. Setelah itu langsung 🖨️ Cetak.</div>
              </div>
            )}
            {/* Pilih unit yang mau dicetak — centang berapa aja */}
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                <div style={{ ...L, margin: 0 }}>Unit yang dicetak — {chosenJobs().length}/{rekapJobs().length}</div>
                <div style={{ display: "flex", gap: 6 }}>
                  <button style={{ ...BTN_GHOST, padding: "4px 10px", fontSize: 11 }} onClick={() => setRekapSel(new Set(rekapJobs().map((j) => j.id)))}>Semua</button>
                  <button style={{ ...BTN_GHOST, padding: "4px 10px", fontSize: 11 }} onClick={() => setRekapSel(new Set())}>Kosongkan</button>
                </div>
              </div>
              <div style={{ maxHeight: 220, overflowY: "auto", border: `1px solid ${C.inpLine}`, borderRadius: 10 }}>
                {rekapJobs().length === 0 && <div style={{ padding: 14, textAlign: "center", color: C.mute, fontSize: 12 }}>Belum ada unit.</div>}
                {rekapJobs().map((j) => {
                  const on = rekapSel.has(j.id);
                  const pname = (selected.projects || []).find((p) => p.id === j.project_id)?.nama;
                  return (
                    <label key={j.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "9px 11px", borderBottom: `1px solid ${C.line}`, cursor: "pointer", background: on ? "#12261a" : "transparent" }} data-testid={`sup-rekap-unit-${j.id}`}>
                      <input type="checkbox" checked={on} onChange={() => toggleRekapUnit(j.id)} style={{ width: 17, height: 17, flexShrink: 0 }} />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 13, fontWeight: 700, color: C.ink, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{j.nopol || j.no_rangka || "(tanpa nopol)"} <span style={{ color: C.mute, fontWeight: 500 }}>· {j.vehicle_type || "Unit"}</span></div>
                        <div style={{ fontSize: 11, color: C.mute }}>{j.asal_kota || "-"} → {j.tujuan_kota || "-"} · {fRp(j.total_harga)}{rekapProjSet.size > 1 && pname ? ` · 📁 ${pname}` : ""}</div>
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>
            <div style={{ fontSize: 12.5, color: C.mute }}>
              Supplier: <b style={{ color: C.ink }}>{selected.nama}</b> · {chosenJobs().length} unit dipilih · Total Rp {chosenJobs().reduce((s, j) => s + (j.total_harga || 0), 0).toLocaleString("id-ID")}
            </div>
            <div style={{ fontSize: 11.5, color: C.mute }}>💾 Simpan = masuk ke <b style={{ color: C.ink }}>Histori Dokumen</b> (bisa dicetak ulang). 🖨️ Cetak = langsung print A4.</div>
          </div>
        </Modal>
      )}

      {/* ── Bottom sheet: Pilih Format Laporan (muncul saat klik Cetak) ── */}
      {formatChooser && selected && (
        <div onClick={() => setFormatChooser(null)}
          style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.6)", zIndex: 10001, display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
          <div onClick={(e) => e.stopPropagation()}
            style={{ width: "100%", maxWidth: 460, background: C.card, borderRadius: "16px 16px 0 0", padding: "16px 16px 22px", boxShadow: "0 -8px 30px rgba(0,0,0,0.5)" }}>
            <div style={{ width: 40, height: 4, borderRadius: 4, background: C.line, margin: "0 auto 14px" }} />
            <div style={{ fontWeight: 900, fontSize: 16, color: C.ink, marginBottom: 3 }}>Pilih Format Laporan</div>
            <div style={{ fontSize: 12, color: C.mute, marginBottom: 16 }}>Data sama persis — cuma tampilan PDF-nya beda.</div>

            <button data-testid="sup-format-perusahaan"
              onClick={() => { printSupplierA4(selected, formatChooser.jobs, formatChooser.noDoc, formatChooser.tgl); setFormatChooser(null); setRekapOpen(false); }}
              style={{ width: "100%", textAlign: "left", display: "flex", gap: 12, alignItems: "center", padding: "14px 16px", marginBottom: 10, borderRadius: 12, border: `1px solid ${C.line}`, background: C.inpBg, color: C.ink, cursor: "pointer" }}>
              <span style={{ fontSize: 26, flexShrink: 0 }}>🏢</span>
              <span><div style={{ fontWeight: 800, fontSize: 14 }}>Perusahaan / Supplier</div><div style={{ fontSize: 11.5, color: C.mute, marginTop: 1 }}>Format formal untuk pelayaran &amp; perusahaan</div></span>
            </button>

            <button data-testid="sup-format-hemat"
              onClick={() => { printSupplierHemat(selected, formatChooser.jobs, formatChooser.noDoc, formatChooser.tgl); setFormatChooser(null); setRekapOpen(false); }}
              style={{ width: "100%", textAlign: "left", display: "flex", gap: 12, alignItems: "center", padding: "14px 16px", marginBottom: 10, borderRadius: 12, border: `1px solid ${C.line}`, background: C.inpBg, color: C.ink, cursor: "pointer" }}>
              <span style={{ fontSize: 26, flexShrink: 0 }}>📊</span>
              <span><div style={{ fontWeight: 800, fontSize: 14 }}>Hemat Kertas (gaya Excel)</div><div style={{ fontSize: 11.5, color: C.mute, marginTop: 1 }}>Tabel rapat berbingkai, huruf kecil — muat di sedikit halaman A4</div></span>
            </button>

            <button data-testid="sup-format-driver"
              onClick={() => { printDriverRekapA4(selected, formatChooser.jobs, formatChooser.noDoc, formatChooser.tgl); setFormatChooser(null); setRekapOpen(false); }}
              style={{ width: "100%", textAlign: "left", display: "flex", gap: 12, alignItems: "center", padding: "14px 16px", marginBottom: 14, borderRadius: 12, border: `1px solid ${C.gold}`, background: "#1a1400", color: C.ink, cursor: "pointer" }}>
              <span style={{ fontSize: 26, flexShrink: 0 }}>🚚</span>
              <span><div style={{ fontWeight: 800, fontSize: 14, color: C.gold }}>Kepala Rombongan / Driver</div><div style={{ fontSize: 11.5, color: C.mute, marginTop: 1 }}>Format sederhana dengan riwayat pembayaran</div></span>
            </button>

            <button onClick={() => setFormatChooser(null)}
              style={{ width: "100%", padding: "11px", borderRadius: 10, border: `1px solid ${C.line}`, background: "none", color: C.mute, fontWeight: 700, cursor: "pointer" }}>Batal</button>
          </div>
        </div>
      )}

      {financeOpen && selected && (
        <SupplierFinance supplier={{ id: selected.id, nama: selected.nama }} adminPin={adminPin} flash={flash}
          onClose={() => setFinanceOpen(false)} onChanged={() => { reloadSelected(selected.id); setListRefreshTick((t) => t + 1); }}
          onPdfFallback={() => { setFinanceOpen(false); openRekap(); }} />
      )}

      {/* ── Modal: Upload Invoice Supplier ── */}
      {invOpen && (
        <Modal title="Upload Invoice Supplier" onClose={() => { if (!invSaving) setInvOpen(false); }}
          foot={<><button style={BTN_GHOST} onClick={() => setInvOpen(false)} disabled={invSaving}>Batal</button>
            {invRows && invRows.length > 0 && <button style={BTN} onClick={saveInvoiceRows} disabled={invSaving || !invPicked.length} data-testid="sup-inv-save">{invSaving ? "Menyimpan…" : `Konfirmasi & Simpan Tagihan (${invPicked.length} unit · ${fRp(invSum)})`}</button>}</>}>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ ...BTN, position: "relative", display: "block", textAlign: "center", opacity: invBusy ? 0.6 : 1, overflow: "hidden" }}>
              {invBusy ? "⏳ Membaca invoice… (bisa 10–40 detik)" : (invRows ? "📄 Ganti File Invoice" : "📄 Pilih PDF / Foto Invoice")}
              <input ref={invInputRef} type="file" accept="application/pdf,image/*" disabled={invBusy}
                style={{ position: "absolute", inset: 0, width: "100%", height: "100%", opacity: 0, cursor: "pointer", fontSize: 0 }}
                onChange={(e) => { const f = (e.target.files && e.target.files[0]) || null; readInvoiceFile(f); }} data-testid="sup-inv-file" />
            </div>
            <button type="button" style={{ ...BTN_GHOST, width: "100%", minHeight: 40, padding: "9px 14px", fontSize: 13 }} onClick={tesAi} disabled={aiTesting} data-testid="sup-ai-test">{aiTesting ? "Menguji…" : "🔧 Tes koneksi AI"}</button>
            {aiTest && (
              <div style={{ fontSize: 12, border: `1px solid ${aiTest.status === 200 ? C.green : C.red}`, color: aiTest.status === 200 ? C.green : C.red, borderRadius: 10, padding: 10, lineHeight: 1.5 }} data-testid="sup-ai-test-res">
                <div style={{ fontWeight: 800 }}>{aiTest.pesan}</div>
                {aiTest.ada_key !== undefined && <div style={{ color: C.mute, marginTop: 4 }}>Key terbaca: {aiTest.ada_key ? "ya" : "tidak"}{aiTest.ada_key ? ` · awalan "${aiTest.awalan}" · panjang ${aiTest.panjang}` : ""} · model {aiTest.model}{aiTest.status !== undefined ? ` · kode ${aiTest.status}` : ""}</div>}
              </div>
            )}
            <button type="button" style={{ ...BTN_GHOST, minHeight: 38, fontSize: 12.5 }} onClick={bukaRiwayatImpor} data-testid="sup-inv-riwayat">🗂️ Riwayat impor supplier ini</button>
            {invHist && (
              <div style={{ fontSize: 12, border: `1px solid ${C.line}`, borderRadius: 10, padding: 10 }}>
                {invHist.riwayat.length === 0 && invHist.gagal.length === 0 && <div style={{ color: C.mute }}>Belum ada riwayat impor.</div>}
                {invHist.riwayat.slice(0, 15).map((h) => (
                  <div key={h.id} style={{ padding: "6px 0", borderTop: `1px dashed ${C.line}` }}>
                    <b>{h.batch_no}</b> · {fDate((h.at || "").slice(0, 10))} · {h.oleh} · {h.jumlah_unit} unit · {fRp(h.total)}
                    {h.status === "dibatalkan" && <span style={{ color: C.red, fontWeight: 800 }}> · DIBATALKAN</span>}
                    <div style={{ color: C.mute }}>Sumber: {h.sumber?.nama || "-"} · PO cocok {h.pencocokan?.cocok || 0}, rute beda {h.pencocokan?.beda_rute || 0}, sebagian {h.pencocokan?.kemungkinan || 0}, tanpa PO {h.pencocokan?.tidak_ada || 0}{h.perlu_konfirmasi ? ` · ${h.perlu_konfirmasi} identitas perlu konfirmasi` : ""}</div>
                    {h.status === "dibatalkan" && h.dibatalkan && <div style={{ color: C.mute }}>Dibatalkan {fDate((h.dibatalkan.at || "").slice(0, 10))} oleh {h.dibatalkan.oleh}: {h.dibatalkan.alasan}</div>}
                    {h.status === "berhasil" && <button type="button" disabled={batalBusy} onClick={() => batalkanBatch(h)} style={{ background: "none", border: "none", color: C.red, cursor: "pointer", fontSize: 12, fontWeight: 700, padding: "4px 0", textDecoration: "underline" }} data-testid={`sup-inv-batal-${h.key}`}>Batalkan batch ini…</button>}
                  </div>
                ))}
                {invHist.gagal.slice(0, 5).map((g, i) => (
                  <div key={i} style={{ padding: "6px 0", borderTop: `1px dashed ${C.line}`, color: C.red }}>
                    {g.status === "gagal" ? "Gagal menyimpan" : g.status === "batal_diblokir" ? "Pembatalan diblokir" : "Ditolak"} · {fDate((g.at || "").slice(0, 10))} · {g.oleh}: {(g.errors || [])[0] || ""}
                  </div>
                ))}
              </div>
            )}
            {invFileName && <div style={{ fontSize: 12, color: C.mute }}>File dipilih: <b style={{ color: C.ink }}>{invFileName}</b></div>}
            {invErr && <div style={{ fontSize: 13, color: C.red, border: `1px solid ${C.red}`, borderRadius: 10, padding: 10 }} data-testid="sup-inv-err">⚠ {invErr}</div>}
            {invRows && invRows.length === 0 && !invBusy && <div style={{ fontSize: 13, color: C.gold }}>Tidak ada unit yang terbaca di file ini. Coba file yang lebih jelas, atau foto tabelnya utuh (termasuk kolom Nopol dan Harga).</div>}
            {!invRows && !invBusy && <div style={{ fontSize: 12, color: C.mute }}>Upload invoice dari supplier (PDF atau foto). Unit, rute, dan harga dibaca otomatis, sekaligus dicocokkan dengan PO admin (lewat no. polisi/rangka) untuk melengkapi data yang kosong, lalu Anda cek dulu sebelum masuk ke Tagihan. Belum ada yang tersimpan sampai Anda tekan tombol Masukkan.</div>}
            {invRows && invRows.length > 0 && (<>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                <div><div style={{ ...L }}>No. Invoice Supplier</div><input style={I} value={invMeta.no_invoice || ""} onChange={(e) => setInvMeta((m) => ({ ...m, no_invoice: e.target.value }))} placeholder="mis. INV/2026/001" data-testid="sup-inv-no" /></div>
                <div><div style={{ ...L }}>Tgl Invoice Supplier</div><input type="date" style={I} value={invMeta.tanggal_invoice || ""} onChange={(e) => setInvMeta((m) => ({ ...m, tanggal_invoice: e.target.value }))} data-testid="sup-inv-tgl" /></div>
              </div>
              {(invMeta.no_invoice || invMeta.total_invoice > 0) && (
                <div style={{ fontSize: 12, color: C.mute }}>
                  {invMeta.no_invoice ? <>No. invoice: <b style={{ color: C.ink }}>{invMeta.no_invoice}</b> · </> : null}
                  {invMeta.total_invoice > 0 ? <>Total di invoice: <b style={{ color: C.ink }}>{fRp(invMeta.total_invoice)}</b> · </> : null}
                  Total terpilih: <b style={{ color: invMeta.total_invoice > 0 && invSum !== invMeta.total_invoice ? C.red : C.green }}>{fRp(invSum)}</b>
                  {invMeta.total_invoice > 0 && invSum !== invMeta.total_invoice ? " ⚠ beda dengan total invoice, cek lagi" : ""}
                </div>
              )}
              {renderProjPicker()}
              {renderTagInput()}
              {invMeta.sudah && <div style={{ fontSize: 12.5, color: C.red, border: `1px solid ${C.red}`, borderRadius: 10, padding: 10 }}>⚠ File ini sudah pernah diimpor ({invMeta.sudah.batch_no}, {invMeta.sudah.jumlah_unit} unit). Menyimpan lagi akan ditolak agar tagihan tidak ganda.</div>}
              {!(invMeta.no_invoice || "").trim() && <div style={{ fontSize: 12, color: C.mute }}>Invoice tanpa nomor: nomor invoice supplier dibiarkan kosong (tidak dikarang). Unit diberi <b style={{ color: C.ink }}>nomor batch impor internal</b> (IMP-…) yang berbeda dari nomor invoice supplier.</div>}
              {invErr && invErrs.length > 0 && (
                <div style={{ fontSize: 12.5, color: C.red, border: `1px solid ${C.red}`, borderRadius: 10, padding: 10, lineHeight: 1.5 }} data-testid="sup-inv-errs">
                  <div style={{ fontWeight: 800, marginBottom: 4 }}>{invErr}</div>
                  {invErrs.slice(0, 12).map((e2, i) => <div key={i}>• {e2}</div>)}
                  {invErrs.some((e2) => e2.includes("tidak sama dengan total invoice")) && (
                    <label style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 8, color: C.ink, fontWeight: 700 }}>
                      <input type="checkbox" checked={invIzinSelisih} onChange={(e) => setInvIzinSelisih(e.target.checked)} /> Saya sudah memeriksa; total berbeda dari dokumen memang benar
                    </label>
                  )}
                </div>
              )}
              {invRows.map((x, idx) => {
                const poSt = x.po_status || (x.po ? "cocok" : "tidak_ada");
                const tot = rowTotal(x);
                return (
                <div key={x._k} style={{ border: `1px solid ${x.pilih ? C.line : C.inpLine}`, borderRadius: 10, padding: 10, opacity: x.pilih ? 1 : 0.55 }}>
                  <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, fontWeight: 700, marginBottom: 6, flexWrap: "wrap" }}>
                    <input type="checkbox" checked={!!x.pilih} onChange={(e) => updInv(x._k, { pilih: e.target.checked })} />
                    <span>{idx + 1}. {x.nopol || x.no_rangka || "(tanpa plat)"}</span>
                    {poSt === "cocok" && <span style={{ fontSize: 11, color: C.green, fontWeight: 700 }}>✓ PO{x.po?.customer ? `: ${x.po.customer}` : ""}{x.po?.order_id ? ` · ${x.po.order_id}` : ""}</span>}
                    {poSt === "cocok_beda_rute" && <span style={{ fontSize: 11, color: C.gold, fontWeight: 700 }}>⚠ PO {x.po?.order_id} ditemukan, rute berbeda ({x.po?.asal_kota}→{x.po?.tujuan_kota})</span>}
                    {poSt === "kemungkinan" && <span style={{ fontSize: 11, color: C.gold, fontWeight: 700 }}>⚠ Hanya cocok sebagian dengan PO {x.po?.order_id}</span>}
                    {poSt === "tidak_ada" && <span style={{ fontSize: 11, color: C.mute, fontWeight: 600 }}>belum ada PO</span>}
                    {x.duplikat && <span style={{ fontSize: 11, color: C.gold, fontWeight: 700 }}>sudah ada di tagihan (unit & rute sama)</span>}
                  </label>
                  {poSt === "kemungkinan" && (
                    <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 12, color: C.gold, marginBottom: 6 }}>
                      <input type="checkbox" checked={!!x.konfPo} onChange={(e) => updInv(x._k, { konfPo: e.target.checked })} /> Ya, tautkan ke PO {x.po?.order_id} ({x.po?.customer || "-"}) setelah saya cek
                    </label>
                  )}
                  {x.ident_status === "perlu_konfirmasi" && <div style={{ fontSize: 11.5, color: C.gold, marginBottom: 6 }}>⚠ Perlu dikonfirmasi: {x.ident_catatan}</div>}
                  {(x.duplikat_supplier_lain || []).length > 0 && <div style={{ fontSize: 11.5, color: C.gold, marginBottom: 6 }}>⚠ Unit & rute yang sama juga ada di supplier: {x.duplikat_supplier_lain.join(", ")}</div>}
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                    <input style={I} placeholder="Tipe kendaraan" value={x.vehicle_type} onChange={(e) => updInv(x._k, { vehicle_type: e.target.value })} />
                    <input style={I} placeholder="No. Polisi" value={x.nopol} onChange={(e) => updInv(x._k, { nopol: e.target.value.toUpperCase() })} />
                    <input style={I} placeholder="Kota asal" value={x.asal_kota} onChange={(e) => updInv(x._k, { asal_kota: e.target.value })} />
                    <input style={I} placeholder="Kota tujuan" value={x.tujuan_kota} onChange={(e) => updInv(x._k, { tujuan_kota: e.target.value })} />
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginTop: 8 }}>
                    <input style={I} placeholder="No. Rangka" value={x.no_rangka} onChange={(e) => updInv(x._k, { no_rangka: e.target.value.toUpperCase() })} />
                    <input type="date" style={I} value={x.tanggal || ""} onChange={(e) => updInv(x._k, { tanggal: e.target.value })} />
                  </div>
                  <div style={{ display: "flex", alignItems: "center", border: `1px solid ${C.inpLine}`, borderRadius: 10, background: C.inpBg, overflow: "hidden", marginTop: 8 }}>
                    <span style={{ padding: "0 12px", fontWeight: 800, color: C.mute, fontSize: 12 }}>Harga</span>
                    <input inputMode="numeric" value={fmtRpInput(x.harga_dasar)} onChange={(e) => updInv(x._k, { harga_dasar: onlyDigits(e.target.value) })} placeholder="Harga dasar" style={{ ...I, border: "none", background: "transparent", flex: 1 }} data-testid={`sup-inv-harga-${idx}`} />
                  </div>
                  {(x.tambahan || []).map((t, ti) => (
                    <div key={ti} style={{ display: "flex", gap: 6, marginTop: 6, alignItems: "center" }}>
                      <input style={{ ...I, flex: 1.3 }} value={t.label} onChange={(e) => updInv(x._k, { tambahan: x.tambahan.map((q, qi) => (qi === ti ? { ...q, label: e.target.value } : q)) })} placeholder="Biaya tambahan" />
                      <input style={{ ...I, flex: 1 }} inputMode="numeric" value={fmtRpInput(t.amount)} onChange={(e) => updInv(x._k, { tambahan: x.tambahan.map((q, qi) => (qi === ti ? { ...q, amount: onlyDigits(e.target.value) } : q)) })} placeholder="Nominal" />
                      <button type="button" onClick={() => updInv(x._k, { tambahan: x.tambahan.filter((_, qi) => qi !== ti) })} style={{ background: "none", border: "none", color: C.red, cursor: "pointer", fontSize: 16 }} aria-label="Hapus biaya tambahan">✕</button>
                    </div>
                  ))}
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 6 }}>
                    <button type="button" onClick={() => updInv(x._k, { tambahan: [...(x.tambahan || []), { label: "Biaya tambahan", amount: "" }] })} style={{ background: "none", border: "none", color: C.gold, cursor: "pointer", fontSize: 12, fontWeight: 700, padding: 0 }}>+ biaya tambahan</button>
                    <span style={{ fontSize: 13, fontWeight: 800 }}>Total unit: {fRp(tot)}</span>
                  </div>
                  {x.catatan && <div style={{ fontSize: 11, color: C.mute, marginTop: 6 }}>{x.catatan}</div>}
                  {x.pilih && tot <= 0 && <div style={{ fontSize: 11, color: C.gold, marginTop: 6 }}>Harga 0 → masuk sebagai Draft (harga belum lengkap).</div>}
                </div>
              ); })}
            </>)}
          </div>
        </Modal>
      )}

      {/* ── Modal: Tambah Manual ── */}
      {manualOpen && (
        <Modal title="Tambah Unit Manual" onClose={() => setManualOpen(false)}
          foot={<><button style={BTN_GHOST} onClick={() => setManualOpen(false)}>Batal</button><button style={BTN} onClick={addJob} disabled={jobSaving} data-testid="sup-job-save">{jobSaving ? "Menyimpan…" : "Simpan Unit"}</button></>}>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {renderProjPicker()}
            {renderTagInput()}
            <input style={I} placeholder="Tipe kendaraan" value={jobForm.vehicle_type} onChange={(e) => setJobForm((f) => ({ ...f, vehicle_type: e.target.value }))} data-testid="sup-job-vehicle" />
            <input style={I} placeholder="No. Polisi (kosongkan kalau mobil baru)" value={jobForm.nopol} onChange={(e) => setJobForm((f) => ({ ...f, nopol: e.target.value.toUpperCase() }))} data-testid="sup-job-nopol" />
            <input style={I} placeholder="No. Rangka" value={jobForm.no_rangka} onChange={(e) => setJobForm((f) => ({ ...f, no_rangka: e.target.value.toUpperCase() }))} />
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              <input style={I} placeholder="Kota asal" value={jobForm.asal_kota} onChange={(e) => setJobForm((f) => ({ ...f, asal_kota: e.target.value }))} />
              <input style={I} placeholder="Kota tujuan" value={jobForm.tujuan_kota} onChange={(e) => setJobForm((f) => ({ ...f, tujuan_kota: e.target.value }))} />
            </div>
            <div style={{ display: "flex", alignItems: "center", border: `1px solid ${C.inpLine}`, borderRadius: 10, background: C.inpBg, overflow: "hidden" }}>
              <span style={{ padding: "0 12px", fontWeight: 800, color: C.mute }}>Rp</span>
              <input inputMode="numeric" value={fmtRpInput(jobForm.total_harga)} onChange={(e) => setJobForm((f) => ({ ...f, total_harga: onlyDigits(e.target.value) }))} placeholder="Total harga / HPP" data-testid="sup-job-harga" style={{ border: "none", background: "none", color: C.ink, fontSize: 16, padding: "12px 12px 12px 0", width: "100%", outline: "none" }} />
            </div>
            <input type="date" style={I} value={jobForm.tanggal} onChange={(e) => setJobForm((f) => ({ ...f, tanggal: e.target.value }))} />
            <input style={I} placeholder="No. Invoice Supplier (opsional, mis. 05/PLN/X/2026)" value={jobForm.no_invoice_supplier || ""} onChange={(e) => setJobForm((f) => ({ ...f, no_invoice_supplier: e.target.value }))} maxLength={60} data-testid="sup-job-noinv" />
            <input style={I} placeholder="Catatan (opsional)" value={jobForm.catatan} onChange={(e) => setJobForm((f) => ({ ...f, catatan: e.target.value }))} />
          </div>
        </Modal>
      )}

      {/* ── Modal: Detail unit (riwayat + catat bayar/kompensasi) ── */}
      {detailJob && detailJobLive && (
        <Modal title={`${detailJobLive.nopol || detailJobLive.no_rangka || "Unit"} · ${detailJobLive.vehicle_type || ""}`} onClose={() => setDetailJob(null)}
          foot={<button style={{ ...BTN_GHOST, color: C.red, borderColor: C.red }} onClick={() => deleteJob(detailJobLive.id)}>🗑️ Hapus Unit</button>}>
          {detailJobLive.no_invoice_supplier && <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}><span style={{ color: C.mute }}>No. Invoice Supplier</span><b>{detailJobLive.no_invoice_supplier}</b></div>}
          <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}><span style={{ color: C.mute }}>Tgl Invoice / Tagihan</span><b>{fDate(detailJobLive.tanggal)}</b></div>
          {detailJobLive.import_batch_no && <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}><span style={{ color: C.mute }}>Batch impor (internal)</span><b style={{ fontSize: 12 }}>{detailJobLive.import_batch_no}</b></div>}
          {detailJobLive.ident_status === "perlu_konfirmasi" && <div style={{ fontSize: 11.5, color: C.gold, marginBottom: 6 }}>⚠ Identitas perlu dikonfirmasi: {detailJobLive.ident_catatan}</div>}
          <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}><span style={{ color: C.mute }}>Total</span><b>{fRp(detailJobLive.total_harga)}</b></div>
          <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}><span style={{ color: C.mute }}>Terbayar</span><b style={{ color: C.green }}>{fRp(detailJobLive.total_terbayar)}</b></div>
          <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 12 }}><span style={{ color: C.mute }}>Sisa</span><b style={{ color: detailJobLive.sisa > 0 ? C.red : C.green }}>{fRp(detailJobLive.sisa)}</b></div>

          {/* ── Biaya tambahan per unit (nambah tagihan, terpisah dari harga deal) ── */}
          <div style={{ borderTop: `1px solid ${C.line}`, paddingTop: 10, marginBottom: 12 }}>
            <div style={{ ...L }}>Rincian Ongkos & Biaya Tambahan</div>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, padding: "5px 0", color: C.ink }}>
              <span style={{ color: C.mute }}>Harga Deal</span><b>{fRp(detailJobLive.harga_deal != null ? detailJobLive.harga_deal : detailJobLive.total_harga)}</b>
            </div>
            {(detailJobLive.tambahan || []).map((t) => (
              <div key={t.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 13, padding: "5px 0", borderTop: `1px dashed ${C.line}` }}>
                <span style={{ color: (t.amount || 0) < 0 ? C.red : C.gold }}>↳ {t.label}{(t.amount || 0) < 0 ? " (potongan)" : ""}</span>
                <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <b style={{ color: (t.amount || 0) < 0 ? C.red : undefined }}>{(t.amount || 0) < 0 ? `− ${fRp(Math.abs(t.amount))}` : fRp(t.amount)}</b>
                  <button onClick={() => deleteTambahan(detailJobLive.id, t.id)} style={{ background: "none", border: "none", color: C.red, cursor: "pointer", fontSize: 12 }}>Hapus</button>
                </span>
              </div>
            ))}
            <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
              <input style={{ ...I, flex: 1.4 }} placeholder="Keterangan (mis. Tambahan BBM)" value={tbhLabel} onChange={(e) => setTbhLabel(e.target.value)} data-testid="sup-tbh-label" />
              <input style={{ ...I, flex: 1 }} inputMode="numeric" placeholder="Nominal" value={fmtRpInput(tbhAmount)} onChange={(e) => setTbhAmount(onlyDigits(e.target.value))} data-testid="sup-tbh-amount" />
              <button style={{ ...BTN, padding: "0 16px", minWidth: 84, whiteSpace: "nowrap" }} disabled={tbhSaving} onClick={() => addTambahan(false)} data-testid="sup-tbh-add">{tbhSaving ? "…" : "+ Tambah"}</button>
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 8 }}>
              <button style={{ ...BTN_GHOST, color: C.red, borderColor: C.red, padding: "8px 16px", whiteSpace: "nowrap" }} disabled={tbhSaving} onClick={() => addTambahan(true)} data-testid="sup-tbh-minus">− Kurangi (potongan)</button>
            </div>
            <div style={{ fontSize: 11, color: C.mute, marginTop: 5 }}>Biaya tambahan nambah Total &amp; Sisa unit ini. <b>Potongan</b> (mis. uang tiket yang sudah diambil driver) mengurangi Total &amp; Sisa. Harga deal awal tetap.</div>
          </div>

          {/* ── Tag / Judul Kelompok laporan (pembatas visual PDF, tidak ikut hitungan) ── */}
          <div style={{ borderTop: `1px solid ${C.line}`, paddingTop: 10, marginBottom: 12 }}>
            <div style={{ ...L }}>Tag / Judul Kelompok Laporan</div>
            <div style={{ display: "flex", gap: 8 }}>
              <input style={{ ...I, flex: 1 }} value={detailTag} onChange={(e) => setDetailTag(e.target.value)} placeholder="mis. Pengiriman Sulawesi 0001 / BL 02/SLS-14B" data-testid="sup-detail-tag" list="sup-tag-list" />
              <button style={{ ...BTN, padding: "0 16px" }} disabled={tagSaving || detailTag.trim() === (detailJobLive.tag || "").trim()} onClick={saveJobTag} data-testid="sup-detail-tag-save">{tagSaving ? "…" : "Simpan"}</button>
            </div>
            <div style={{ fontSize: 11, color: C.mute, marginTop: 5 }}>Unit dengan tag sama tampil di bawah satu header di PDF. Kosongkan = tanpa tag. Tidak mengubah hitungan.</div>
          </div>

          {/* ── Entitas PT/CV (HPP per badan usaha) — additive, buat Laba Rugi ── */}
          <div style={{ borderTop: `1px solid ${C.line}`, paddingTop: 10, marginBottom: 12 }}>
            <div style={{ ...L }}>Entitas (PT / CV)</div>
            <select style={I} value={detailJobLive.entity_id || ""} onChange={(e) => setJobEntity(e.target.value)} data-testid="sup-job-entity">
              <option value="">— Belum diisi —</option>
              {Object.entries(DOC_ENTITIES).map(([id, e]) => <option key={id} value={id}>{e.footerName || id}</option>)}
            </select>
            <div style={{ fontSize: 11, color: C.mute, marginTop: 5 }}>HPP unit ini masuk pembukuan PT atau CV. Tidak mengubah nominal — cuma label buat laporan Laba Rugi.</div>
          </div>

          {(detailJobLive.payments || []).length > 0 && (
            <div style={{ borderTop: `1px solid ${C.line}`, paddingTop: 10, marginBottom: 12 }}>
              <div style={{ ...L }}>Riwayat</div>
              {detailJobLive.payments.map((p) => (
                <div key={p.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 13, padding: "6px 0", borderBottom: `1px solid ${C.line}` }}>
                  <span><span style={{ color: C.mute }}>{fDate(p.tanggal)}</span> — {fRp(p.amount)}{p.tipe === "kompensasi" && <span style={{ color: C.blue }}> · 🚗 Kompensasi</span>}{p.source === "rekon-bank" && <span style={{ color: C.gold }} title={p.bank_transaction_id ? `Bank txn: ${p.bank_transaction_id}` : ""}> · 🏦 Audit Rekon Bank</span>}{p.bukti_url && <a href={resolveUrl(p.bukti_url)} target="_blank" rel="noreferrer" style={{ marginLeft: 6, color: C.blue }}>📎</a>}</span>
                  <button onClick={() => deletePayment(detailJobLive.id, p.id)} style={{ background: "none", border: "none", color: C.red, cursor: "pointer", fontSize: 12 }}>Hapus</button>
                </div>
              ))}
            </div>
          )}

          {detailJobLive.sisa > 0 && (
            <div style={{ borderTop: `1px solid ${C.line}`, paddingTop: 12 }}>
              <div style={{ display: "flex", gap: 8, marginBottom: 10 }}>
                <button onClick={() => setDpTipe("transfer")} style={{ flex: 1, padding: 10, borderRadius: 8, fontSize: 12, fontWeight: 800, cursor: "pointer", border: `1px solid ${dpTipe === "transfer" ? C.gold : C.line}`, background: dpTipe === "transfer" ? "#2a1f0d" : "none", color: dpTipe === "transfer" ? C.gold : C.mute }}>💵 Transfer</button>
                <button onClick={() => setDpTipe("kompensasi")} style={{ flex: 1, padding: 10, borderRadius: 8, fontSize: 12, fontWeight: 800, cursor: "pointer", border: `1px solid ${dpTipe === "kompensasi" ? C.blue : C.line}`, background: dpTipe === "kompensasi" ? "#0d1b2a" : "none", color: dpTipe === "kompensasi" ? C.blue : C.mute }}>🚗 Kompensasi</button>
              </div>
              {dpTipe === "kompensasi" && (
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 8 }}>
                  <input style={I} placeholder="Tipe kendaraan" value={dpKomp.vehicle} onChange={(e) => setDpKomp((k) => ({ ...k, vehicle: e.target.value }))} />
                  <input style={I} placeholder="No. Pol / Rangka" value={dpKomp.nounit} onChange={(e) => setDpKomp((k) => ({ ...k, nounit: e.target.value.toUpperCase() }))} />
                  <input style={I} placeholder="Kota asal" value={dpKomp.asal} onChange={(e) => setDpKomp((k) => ({ ...k, asal: e.target.value }))} />
                  <input style={I} placeholder="Kota tujuan" value={dpKomp.tujuan} onChange={(e) => setDpKomp((k) => ({ ...k, tujuan: e.target.value }))} />
                </div>
              )}
              <div style={{ display: "flex", alignItems: "center", border: `1px solid ${C.inpLine}`, borderRadius: 10, background: C.inpBg, overflow: "hidden", marginBottom: 8 }}>
                <span style={{ padding: "0 12px", fontWeight: 800, color: C.mute }}>Rp</span>
                <input inputMode="numeric" value={fmtRpInput(dpAmount)} onChange={(e) => setDpAmount(onlyDigits(e.target.value))} placeholder={dpTipe === "kompensasi" ? "Nilai unit" : "Jumlah bayar"} style={{ border: "none", background: "none", color: C.ink, fontSize: 18, fontWeight: 700, padding: "12px 12px 12px 0", width: "100%", outline: "none" }} />
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 8 }}>
                <input type="date" style={I} value={dpTanggal} onChange={(e) => setDpTanggal(e.target.value)} />
                <input style={I} placeholder="Catatan" value={dpCatatan} onChange={(e) => setDpCatatan(e.target.value)} />
              </div>
              <input ref={dpFileRef} type="file" accept="image/*,application/pdf" style={{ display: "none" }} onChange={(e) => setDpFile(e.target.files?.[0] || null)} />
              <div style={{ display: "flex", gap: 8 }}>
                <button style={{ ...BTN_GHOST, flex: 1 }} onClick={() => dpFileRef.current?.click()}>{dpFile ? `📎 ${dpFile.name.slice(0, 16)}` : "📎 Bukti"}</button>
                <button style={{ ...BTN, flex: 2 }} onClick={submitDetailPay} disabled={dpSaving}>{dpSaving ? "Menyimpan…" : "Simpan"}</button>
              </div>
            </div>
          )}
        </Modal>
      )}

      {/* ── Modal: Edit supplier ── */}
      {editOpen && (
        <Modal title="Edit Supplier" onClose={() => setEditOpen(false)}
          foot={<><button style={BTN_GHOST} onClick={() => setEditOpen(false)}>Batal</button><button style={BTN} onClick={saveEdit}>Simpan</button></>}>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div><label style={L}>Jenis</label><input style={I} value={editForm.jenis} onChange={(e) => setEditForm((f) => ({ ...f, jenis: e.target.value }))} placeholder="mis. Jasa Supir" /></div>
            <div><label style={L}>No. HP</label><input style={I} value={editForm.no_hp} onChange={(e) => setEditForm((f) => ({ ...f, no_hp: e.target.value }))} /></div>
            <div><label style={L}>Catatan</label><input style={I} value={editForm.catatan} onChange={(e) => setEditForm((f) => ({ ...f, catatan: e.target.value }))} /></div>
            <div>
              <label style={L}>Catatan Ringkasan <span style={{ color: C.mute, fontWeight: 400 }}>(tampil di PDF)</span></label>
              <textarea style={{ ...I, minHeight: 64, resize: "vertical" }} value={editForm.ringkasan_catatan}
                onChange={(e) => setEditForm((f) => ({ ...f, ringkasan_catatan: e.target.value }))}
                placeholder="mis. Selisih lebih Rp 200.000 dihitung hutang Fabli Ryanto ke kantor" />
              <div style={{ fontSize: 11, color: C.mute, marginTop: 3 }}>Keterangan resmi yang muncul di bagian bawah Ringkasan saat dicetak/PDF (mis. selisih bayar, hutang, kompensasi).</div>
            </div>
          </div>
        </Modal>
      )}

      {/* ── Modal: Detail transaksi (alokasi) ── */}
      {txnDetail && (
        <Modal title="Detail Pembayaran" onClose={() => setTxnDetail(null)}
          foot={<button style={BTN_GHOST} onClick={() => setTxnDetail(null)}>Tutup</button>}>
          <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}><span style={{ color: C.mute }}>Tanggal</span><b>{fDate(txnDetail.tanggal)}</b></div>
          <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}><span style={{ color: C.mute }}>Metode</span><b>{txnDetail.metode}</b></div>
          {txnDetail.bank && <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}><span style={{ color: C.mute }}>Bank</span><b>{txnDetail.bank}</b></div>}
          {txnDetail.no_referensi && <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}><span style={{ color: C.mute }}>No. Referensi</span><b>{txnDetail.no_referensi}</b></div>}
          <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 10 }}><span style={{ color: C.mute }}>Total</span><b style={{ color: C.green, fontSize: 17 }}>{fRp(txnDetail.total)}</b></div>
          {txnDetail.catatan && <div style={{ fontSize: 12, color: C.mute, marginBottom: 10 }}>Catatan: {txnDetail.catatan}</div>}
          <div style={{ ...L }}>Dialokasikan ke ({txnDetail.allocs.length} unit)</div>
          {txnDetail.allocs.map((a, i) => (
            <div key={i} style={{ display: "flex", justifyContent: "space-between", fontSize: 13, padding: "7px 0", borderBottom: `1px solid ${C.line}` }}>
              <span>{a.nopol} <span style={{ color: C.mute }}>· {a.rute}</span></span>
              <b>{fRp(a.amount)}</b>
            </div>
          ))}
          {(() => {
            const totalAlokasi = txnDetail.allocs.reduce((s, a) => s + (a.amount || 0), 0);
            const beda = totalAlokasi - (txnDetail.total || 0);
            return (
              <>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, padding: "8px 0 4px", fontWeight: 800 }}>
                  <span>Total Alokasi</span><b>{fRp(totalAlokasi)}</b>
                </div>
                {beda === 0 ? (
                  <div style={{ fontSize: 12, fontWeight: 800, color: C.green }}>✓ Alokasi sesuai</div>
                ) : (
                  <div style={{ fontSize: 12, fontWeight: 700, color: C.red, background: "#2d1214", border: `1px solid ${C.red}`, borderRadius: 8, padding: "8px 10px", marginTop: 4 }}>
                    ⚠ Alokasi tidak sama dengan nominal transfer. Selisih: {fRp(Math.abs(beda))} ({beda > 0 ? "alokasi lebih besar" : "alokasi lebih kecil"}).
                  </div>
                )}
              </>
            );
          })()}
          <button style={{ ...BTN_GHOST, width: "100%", marginTop: 12 }} onClick={openRealo} data-testid="sup-txn-realo">🔀 Alokasi Ulang ke Unit Lain</button>
          <div style={{ fontSize: 11.5, color: C.mute, marginTop: 6, textAlign: "center" }}>Pindahkan pembagian transfer ini ke unit lain tanpa menghapusnya. Tanggal, bank, referensi, dan bukti tetap.</div>
          {txnDetail.bukti_url && <a href={resolveUrl(txnDetail.bukti_url)} target="_blank" rel="noreferrer" style={{ ...BTN_GHOST, display: "block", textAlign: "center", marginTop: 12, textDecoration: "none" }}>📎 Lihat Bukti Transfer</a>}
          <input ref={txnBuktiRef} type="file" accept="image/*,application/pdf" style={{ display: "none" }} onChange={(e) => uploadTxnBukti(e.target.files?.[0] || null)} data-testid="sup-txn-bukti-file" />
          <button style={{ ...(txnDetail.bukti_url ? BTN_GHOST : BTN), width: "100%", marginTop: txnDetail.bukti_url ? 8 : 12 }} disabled={txnBuktiSaving} onClick={() => txnBuktiRef.current?.click()} data-testid="sup-txn-bukti-upload">
            {txnBuktiSaving ? "Mengunggah…" : (txnDetail.bukti_url ? "🔄 Ganti Bukti Transfer" : "📎 Upload Bukti Transfer")}
          </button>
          {!txnDetail.bukti_url && <div style={{ fontSize: 11.5, color: C.mute, marginTop: 6, textAlign: "center" }}>Belum ada bukti — bisa diupload sekarang biar lengkap.</div>}
          <button
            style={{ width: "100%", marginTop: 12, padding: "10px 14px", borderRadius: 9, border: `1px solid ${C.red}`, background: "#2d1214", color: C.red, cursor: "pointer", fontSize: 13, fontWeight: 700 }}
            disabled={txnDeleting} onClick={deleteTxn} data-testid="sup-txn-delete">
            {txnDeleting ? "Menghapus…" : "🗑️ Hapus Transaksi Ini"}
          </button>
          <div style={{ fontSize: 11.5, color: C.mute, marginTop: 6, textAlign: "center" }}>Buat batalin pembayaran yang salah input (mis. salah tanggal). Sisa tagihan unit otomatis kembali; tagihan/unit tidak terhapus.</div>
        </Modal>
      )}

      {realoOpen && txnDetail && (
        <Modal title={`Alokasi Ulang ${fRp(txnDetail.total)}`} onClose={() => setRealoOpen(false)}
          foot={<><button style={BTN_GHOST} onClick={() => setRealoOpen(false)}>Batal</button><button style={{ ...BTN, opacity: realoTotal === (txnDetail.total || 0) ? 1 : 0.6 }} disabled={realoSaving} onClick={saveRealo} data-testid="sup-realo-save">{realoSaving ? "…" : "💾 Simpan Alokasi"}</button></>}>
          <div style={{ fontSize: 12, color: C.mute, marginBottom: 10, lineHeight: 1.5 }}>
            Bagi ulang transfer {fDate(txnDetail.tanggal)} ke unit yang benar. Total harus <b style={{ color: C.ink }}>sama persis</b> dengan {fRp(txnDetail.total)}, dan tiap unit tidak boleh melebihi sisanya.
            {" "}Belum dibagi: <b style={{ color: realoTotal === (txnDetail.total || 0) ? C.green : C.gold }} data-testid="sup-realo-sisa">{fRp((txnDetail.total || 0) - realoTotal)}</b>
            {realoTotal > (txnDetail.total || 0) && <span style={{ color: C.red }}> · melebihi nominal!</span>}
          </div>
          <button style={{ ...BTN, background: C.green, borderColor: C.green, marginBottom: 12, width: "100%" }} onClick={realoAuto} data-testid="sup-realo-auto">
            ⚡ Isi Otomatis (tidak melebihi sisa tiap unit)
          </button>
          {realoRows.map((r, i) => (
            <div key={i} style={{ display: "flex", gap: 8, marginBottom: 8 }}>
              <select style={{ ...I, flex: 1.6 }} value={r.job_id} onChange={(e) => setRealoRows((rows) => rows.map((x, k) => k === i ? { ...x, job_id: e.target.value } : x))} data-testid={`sup-realo-job-${i}`}>
                <option value="">— pilih unit —</option>
                {(selected.jobs || []).map((j) => <option key={j.id} value={j.id}>{j.nopol || j.no_rangka || j.kategori || j.id} · muat {fRp(realoCap(j))}</option>)}
              </select>
              <input inputMode="numeric" style={{ ...I, flex: 1 }} value={r.amount ? Number(onlyDigits(r.amount)).toLocaleString("id-ID") : ""} onChange={(e) => setRealoRows((rows) => rows.map((x, k) => k === i ? { ...x, amount: onlyDigits(e.target.value) } : x))} placeholder="Rp" data-testid={`sup-realo-amt-${i}`} />
              <button style={{ ...BTN_GHOST, padding: "0 10px", color: C.red }} onClick={() => setRealoRows((rows) => rows.filter((_, k) => k !== i))}>✕</button>
            </div>
          ))}
          <button style={{ ...BTN_GHOST, marginTop: 4 }} onClick={() => setRealoRows((rows) => [...rows, { job_id: "", amount: "" }])}>+ Tambah baris</button>
        </Modal>
      )}

      {toast && (
        <div style={{ position: "fixed", bottom: 90, left: "50%", transform: "translateX(-50%)", background: "#1a2233", border: `1px solid ${C.gold}`, color: C.gold, padding: "10px 18px", borderRadius: 10, fontSize: 13, fontWeight: 700, zIndex: 1100, maxWidth: "90%", textAlign: "center" }}>{toast}</div>
      )}
    </div>
  );
}

/* ── Bottom-sheet / modal responsif (mobile = nempel bawah) ── */
function Modal({ title, onClose, children, foot }) {
  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.6)", zIndex: 1000, display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
      <div onClick={(e) => e.stopPropagation()} style={{ width: "100%", maxWidth: 620, maxHeight: "92vh", display: "flex", flexDirection: "column", background: C.card, border: `1px solid ${C.inpLine}`, borderRadius: "18px 18px 0 0", }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "16px 16px 10px", borderBottom: `1px solid ${C.line}` }}>
          <div style={{ fontWeight: 800, fontSize: 16, color: C.ink }}>{title}</div>
          <button onClick={onClose} style={{ background: "#21262d", border: "none", borderRadius: "50%", width: 34, height: 34, color: C.ink, fontSize: 15, cursor: "pointer" }}>✕</button>
        </div>
        <div style={{ padding: 16, overflowY: "auto", flex: 1 }}>{children}</div>
        {foot && <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, padding: "12px 16px calc(env(safe-area-inset-bottom) + 14px)", borderTop: `1px solid ${C.line}` }}>{foot}</div>}
      </div>
    </div>
  );
}
