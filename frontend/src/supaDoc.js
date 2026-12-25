/* eslint-disable */
/* Gaya dokumen "Ringkasan Supplier" ala invoice Supabase: tipografi bersih (Inter), tanpa garis vertikal & kotak grid,
   hanya garis horizontal tipis 0,5pt #E5E7EB, ruang lega, angka tabular. Dipakai dua format:
   Perusahaan/Supplier (buildSupplierA4) dan Kepala Rombongan/Driver (printDriverRekapA4). Murni string HTML/CSS, tanpa data. */
import { DOC_BRAND } from "./docTheme";

export const supaEsc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export const SUPA_FONT_LINK = `<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">`;

export const SUPA_CSS = `
  * { margin:0; padding:0; box-sizing:border-box; }
  html { -webkit-print-color-adjust:exact !important; print-color-adjust:exact !important; }
  html, body, .doc-sheet, .doc-sheet * { -webkit-font-smoothing:antialiased; -moz-osx-font-smoothing:grayscale; text-rendering:geometricPrecision; }
  body { font-family:'Inter','Helvetica Neue',-apple-system,Helvetica,Arial,sans-serif; font-size:12.5px; font-weight:400; color:#111827; background:#fff; font-variant-numeric:tabular-nums; }
  .doc-sheet { max-width:190mm; margin:0 auto; padding:0; }
  .sd-top { display:flex; justify-content:space-between; align-items:flex-start; gap:24px; }
  .sd-brand { display:flex; align-items:flex-start; gap:12px; }
  .sd-brand img { width:44px; height:44px; object-fit:contain; flex-shrink:0; }
  .sd-pt { font-size:15px; font-weight:700; color:#111827; line-height:1.2; }
  .sd-addr { font-size:10.5px; color:#6B7280; line-height:1.55; margin-top:6px; }
  .sd-title { font-size:24px; font-weight:400; letter-spacing:.5px; color:#1F2937; text-align:right; text-transform:uppercase; line-height:1.15; }
  .sd-meta { display:grid; grid-template-columns:1fr 1fr; gap:28px; margin-top:30px; }
  .sd-lbl { font-size:11px; font-weight:600; color:#111827; }
  .sd-name { font-size:14px; font-weight:600; color:#111827; margin-top:4px; line-height:1.35; }
  .sd-sub { font-size:11.5px; color:#6B7280; margin-top:3px; line-height:1.5; }
  .sd-rows .r { display:flex; justify-content:space-between; gap:16px; padding:3px 0; font-size:12px; }
  .sd-rows .k { color:#6B7280; }
  .sd-rows .v { font-weight:600; color:#111827; text-align:right; white-space:nowrap; }
  .sd-sec { font-size:11px; font-weight:600; color:#111827; margin:28px 0 6px; }
  table.sd { width:100%; border-collapse:collapse; }
  table.sd thead { display:table-header-group; }
  table.sd tbody tr { break-inside:avoid; page-break-inside:avoid; }
  table.sd th { text-align:left; font-size:10.5px; font-weight:600; color:#111827; padding:0 8px 7px 0; border-bottom:0.5pt solid #E5E7EB; white-space:nowrap; }
  table.sd th.r, table.sd td.r { text-align:right; padding-right:0; white-space:nowrap; }
  table.sd th.c, table.sd td.c { text-align:center; }
  table.sd td { padding:9px 8px 9px 0; font-size:12px; color:#111827; vertical-align:top; line-height:1.4; border-bottom:0.5pt solid #F3F4F6; }
  table.sd td.n { font-variant-numeric:tabular-nums; }
  table.sd th.stc, table.sd td.stc { text-align:left; padding-left:18px; padding-right:0; }
  table.sd td b { font-weight:600; }
  table.sd .g { font-size:10.5px; color:#6B7280; font-weight:400; margin-top:2px; line-height:1.45; }
  table.sd tr.grp td { padding:16px 0 6px; font-size:11.5px; font-weight:600; color:#111827; border-bottom:0.5pt solid #E5E7EB; }
  table.sd tr.grp .gu { float:right; font-weight:400; color:#6B7280; }
  table.sd tr.sub td { font-weight:600; border-bottom:0.5pt solid #E5E7EB; }
  table.sd tr.add td { padding-top:0; font-size:10.5px; color:#6B7280; }
  table.sd tr.tot td { border-top:0.5pt solid #E5E7EB; border-bottom:none; font-weight:600; padding-top:10px; }
  .sd-st { font-size:11.5px; color:#111827; }
  .sd-st.mut { color:#6B7280; }
  .sd-sum { width:290px; margin:18px 0 0 auto; break-inside:avoid; page-break-inside:avoid; }
  .sd-sum .r { display:flex; justify-content:space-between; gap:16px; padding:7px 0; font-size:12px; border-bottom:0.5pt solid #E5E7EB; }
  .sd-sum .r .k { color:#6B7280; } .sd-sum .r .v { font-weight:600; white-space:nowrap; }
  .sd-sum .r.due { border-bottom:none; border-top:0.5pt solid #E5E7EB; padding-top:10px; }
  .sd-sum .r.due .k { color:#111827; font-weight:600; font-size:12.5px; }
  .sd-sum .r.due .v { font-size:19px; font-weight:700; color:#111827; }
  .sd-stat { text-align:right; margin-top:4px; font-size:11px; color:#6B7280; }
  .sd-ket { margin-top:22px; font-size:11.5px; color:#111827; line-height:1.6; white-space:pre-wrap; break-inside:avoid; }
  .sd-ket .h { font-size:11px; font-weight:600; margin-bottom:3px; }
  .sd-note { font-size:10.5px; color:#6B7280; line-height:1.65; margin-top:22px; }
  .sd-note b { font-weight:600; color:#111827; }
  .sd-foot { display:flex; justify-content:space-between; gap:8px; margin-top:26px; padding-top:9px; border-top:0.5pt solid #E5E7EB; font-size:10px; color:#6B7280; }
  @page { size:A4 portrait; margin:12mm; }
  @media print { thead{display:table-header-group;} .avoid-break{break-inside:avoid;page-break-inside:avoid;} }
`;

/* Mode "Hemat kertas": rapatkan jarak supaya muat 1 halaman. */
export const SUPA_HEMAT_CSS = `
  body { font-size:11px; }
  .sd-meta { margin-top:16px; gap:20px; } .sd-sec { margin:16px 0 4px; }
  table.sd td { padding:4px 8px 4px 0; font-size:10.5px; } table.sd th { padding-bottom:4px; }
  table.sd tr.grp td { padding:8px 0 3px; } .sd-sum { margin-top:10px; } .sd-sum .r { padding:4px 0; }
  .sd-sum .r.due .v { font-size:16px; } .sd-note { margin-top:12px; } .sd-foot { margin-top:12px; }
`;

export function supaHead(title) {
  return `<div class="sd-top">
    <div class="sd-brand"><img src="/logo.png" alt="Logo"><div>
      <div class="sd-pt">${DOC_BRAND.name}</div>
      <div class="sd-addr">${supaEsc(DOC_BRAND.address)}<br>Telp: ${supaEsc(DOC_BRAND.phone)} · NPWP: ${supaEsc(DOC_BRAND.npwp)}</div>
    </div></div>
    <div class="sd-title">${supaEsc(title)}</div>
  </div>`;
}

/* Kiri: label + nama + sub (rute utama); kanan: metadata label abu-abu, nilai tebal rata kanan. */
export function supaInfo({ label, nama, sub, rows }) {
  return `<div class="sd-meta">
    <div><div class="sd-lbl">${supaEsc(label)}</div><div class="sd-name">${supaEsc(nama)}</div>${sub ? `<div class="sd-sub">${supaEsc(sub)}</div>` : ""}</div>
    <div class="sd-rows">${rows.map(([k, v]) => `<div class="r"><span class="k">${supaEsc(k)}</span><span class="v">${supaEsc(v)}</span></div>`).join("")}</div>
  </div>`;
}

/* Riwayat Pembayaran: 4 kolom (Tanggal Transfer | Keterangan + sub abu-abu | Status | Nominal). Urut kronologis sudah dari pemanggil. */
export function supaRiwayat(rows, rp, { title = "Riwayat Pembayaran", kosong = "Belum ada pembayaran.", kolom = "Tanggal Transfer", total = null } = {}) {
  const body = rows.length ? rows.map((x) => `<tr>
      <td style="width:92px"><b>${x.tgl || "-"}</b></td>
      <td>${x.main}${x.sub ? `<div class="g">${x.sub}</div>` : ""}</td>
      <td style="width:78px"><span class="sd-st">${x.status || "Diterima"}</span></td>
      <td class="r n" style="width:118px"><b>${rp(x.amount)}</b></td>
    </tr>`).join("") : `<tr><td colspan="4" style="color:#6B7280">${kosong}</td></tr>`;
  return `<div class="sd-sec">${supaEsc(title)}</div>
    <table class="sd"><thead><tr><th>${supaEsc(kolom)}</th><th>Keterangan / Referensi</th><th>Status</th><th class="r">Nominal</th></tr></thead><tbody>${body}</tbody>${total != null ? `<tfoot><tr class="tot nb"><td colspan="3">Total Pembayaran</td><td class="r n">${rp(total)}</td></tr></tfoot>` : ""}</table>`;
}

/* Ringkasan akhir di kanan bawah: baris label/nilai + "Sisa" tebal menonjol (tanpa bar biru). */
export function supaRingkasan(lines, dueLabel, dueValue, statusText) {
  return `<div class="sd-sum avoid-break">
    ${lines.map(([k, v]) => `<div class="r"><span class="k">${supaEsc(k)}</span><span class="v">${v}</span></div>`).join("")}
    <div class="r due"><span class="k">${supaEsc(dueLabel)}</span><span class="v">${dueValue}</span></div>
    ${statusText ? `<div class="sd-stat">${supaEsc(statusText)}</div>` : ""}
  </div>`;
}

/* ===== Tata letak "ala invoice Anthropic" (hanya format Perusahaan/Supplier): judul kiri, logo kanan, garis putus-putus.
   Semua aturan di-scope ke .anth supaya format Driver tidak berubah. ===== */
export const SUPA_ANTH_CSS = `
  .anth { --dash: 1px dashed #9CA3AF; }
  .anth .at-top { display:flex; justify-content:space-between; align-items:flex-start; gap:24px; }
  .anth .at-title { font-size:27px; font-weight:700; color:#111827; line-height:1.15; letter-spacing:-.2px; }
  .anth .at-meta { display:grid; grid-template-columns:auto auto; justify-content:start; column-gap:20px; row-gap:3px; margin-top:14px; font-size:12px; }
  .anth .at-meta .k { color:#6B7280; } .anth .at-meta .v { color:#111827; font-weight:500; }
  .anth .at-logo { width:58px; height:58px; object-fit:contain; flex-shrink:0; }
  .anth .at-parties { display:grid; grid-template-columns:1fr 1fr; gap:28px; margin-top:26px; }
  .anth .at-pt { font-size:12.5px; font-weight:600; color:#111827; }
  .anth .at-addr { font-size:11.5px; color:#6B7280; line-height:1.6; margin-top:4px; }
  .anth .at-due { font-size:21px; font-weight:700; color:#111827; margin-top:28px; line-height:1.25; }
  .anth .at-note1 { font-size:11px; color:#6B7280; margin-top:5px; line-height:1.5; }
  .anth .sd-sec { margin-top:24px; }
  /* garis putus-putus: hanya di posisi yang diminta; baris biasa tanpa garis */
  .anth table.sd th { border-bottom:var(--dash); }
  .anth table.sd td { border-bottom:none; }
  .anth table.sd tr.grp td { border-bottom:var(--dash); }
  .anth table.sd tr.sub td { border-bottom:none; }
  .anth table.sd tr.tot td { border-top:var(--dash); border-bottom:var(--dash); padding-top:9px; padding-bottom:9px; }
  .anth table.sd tr.tot.nb td { border-bottom:none; }
  .anth .sd-sum { width:45%; }
  .anth .sd-sum .r { border-bottom:none; }
  .anth .sd-sum .r.due { border-top:var(--dash); margin-top:4px; }
  .anth .sd-foot { border-top:var(--dash); }
`;

export function supaHeadAnth(title, metaRows) {
  return `<div class="at-top">
    <div><div class="at-title">${supaEsc(title)}</div>
      <div class="at-meta">${metaRows.map(([k, v]) => `<span class="k">${supaEsc(k)}</span><span class="v">${supaEsc(v)}</span>`).join("")}</div></div>
    <img class="at-logo" src="/logo.png" alt="Logo">
  </div>`;
}

/* Baris kedua, 2 kolom tanpa garis: kiri identitas perusahaan, kanan pihak yang ditagihkan. */
export function supaPartiesAnth({ label, nama, sub }) {
  return `<div class="at-parties">
    <div><div class="at-pt">${supaEsc(DOC_BRAND.name)}</div>
      <div class="at-addr">${supaEsc(DOC_BRAND.address)}<br>Telp: ${supaEsc(DOC_BRAND.phone)}<br>NPWP: ${supaEsc(DOC_BRAND.npwp)}</div></div>
    <div><div class="sd-lbl" style="font-weight:400;color:#6B7280">${supaEsc(label)}</div><div class="sd-name">${supaEsc(nama)}</div>${sub ? `<div class="sd-sub">${supaEsc(sub)}</div>` : ""}</div>
  </div>`;
}

export function supaDueAnth(text, note) {
  return `<div class="at-due">${text}</div><div class="at-note1">${note}</div>`;
}

/* ===== Tata letak "Ringkasan Supplier" (lembar rekap putih bersih, banner seksi tipis, garis putus-putus). Semua aturan di-scope ke .rs. ===== */
export const SUPA_RS_CSS = `
  @page { size:A4 portrait; margin:10mm; @bottom-right { content:"Halaman " counter(page) " dari " counter(pages); font-size:8px; color:#6B7280; font-family:Inter,Arial,sans-serif; } }
  .rs { --navy:#0f2a5c; --dash:1px dashed #94A3B8; font-weight:500; }
  .rs.frame { border:1px solid #CBD5E1; border-radius:4px; }
  .rs .rs-hd { display:flex; justify-content:space-between; align-items:flex-start; gap:18px; }
  .rs .rs-title { font-size:15.5px; font-weight:800; color:#0b1f44; line-height:1.25; letter-spacing:.1px; }
  .rs .rs-inf { font-size:10.5px; color:#374151; margin-top:4px; line-height:1.5; }
  .rs .rs-inf b { color:#111827; font-weight:700; } .rs .rs-inf .m { color:#6B7280; }
  .rs .nw { white-space:nowrap; }
  .rs .rs-filt { font-size:9.5px; color:#4B5563; margin-top:7px; }
  .rs .rs-filt b { color:#0b1f44; font-weight:800; }
  .rs .rs-hr { display:flex; align-items:center; gap:10px; flex-shrink:0; text-align:right; }
  .rs .rs-pt { font-size:12px; font-weight:800; color:#0b1f44; line-height:1.2; }
  .rs .rs-tag { font-size:9px; color:#4B5563; margin-top:2px; }
  .rs .rs-logo { width:74px; height:74px; object-fit:contain; flex-shrink:0; }
  .rs .rs-banner { margin:14px 0 6px; background:var(--navy); color:#fff; text-align:center; font-size:10.5px; font-weight:800; letter-spacing:.4px; padding:5px 8px; border-radius:2px; text-transform:uppercase; }
  .rs table.sd.fx { table-layout:fixed; }
  .rs table.sd th { background:#E8EDF5; color:#0b1f44; font-size:9px; font-weight:800; padding:6px 4px; border:none; border-bottom:1.5px solid var(--navy); white-space:normal; text-align:center; line-height:1.25; }
  .rs table.sd th.l { text-align:left; }
  .rs table.sd td { padding:5px 4px; font-size:9.5px; border-bottom:var(--dash); vertical-align:top; line-height:1.35; overflow-wrap:anywhere; }
  .rs table.sd td.r, .rs table.sd th.r { text-align:right; padding-right:4px; white-space:nowrap; }
  .rs table.sd td.c, .rs table.sd th.c { text-align:center; }
  .rs table.sd td b { font-weight:700; }
  .rs table.sd .g { font-size:8.5px; color:#6B7280; margin-top:1px; }
  .rs table.sd tr.grp td { padding:8px 4px 4px; font-size:10.5px; font-weight:800; color:#0b1f44; background:#EEF2F8; border-bottom:var(--dash); }
  .rs table.sd tr.grp .gu { float:right; font-weight:500; color:#4B5563; }
  .rs table.sd tr.sub td { font-weight:700; background:#F8FAFC; }
  .rs table.sd tr.add td { padding-top:0; font-size:8.5px; color:#6B7280; }
  .rs table.sd tr.tot td { border-top:1.5px solid var(--navy); border-bottom:none; font-weight:800; font-size:10px; padding:8px 4px; }
  .rs table.sd tr.tot td.lb { text-align:right; letter-spacing:.2px; }
  .rs .st { font-weight:800; font-size:8.5px; letter-spacing:.2px; }
  .rs .st.ok { color:#15803D; } .rs .st.no { color:#B45309; }
  .rs .rs-rekap { width:62%; margin:10px 0 0 auto; break-inside:avoid; page-break-inside:avoid; }
  .rs .rs-rekap .r { display:grid; grid-template-columns:1fr 34px 118px; column-gap:10px; align-items:baseline; padding:4px 0; font-size:10px; font-weight:700; border-bottom:var(--dash); }
  .rs .rs-rekap .r .k { text-align:left; } .rs .rs-rekap .r .c { text-align:center; color:#6B7280; font-weight:500; } .rs .rs-rekap .r .v { text-align:right; font-variant-numeric:tabular-nums; white-space:nowrap; }
  .rs .rs-rekap .r.big { border-bottom:none; border-top:1.5px solid var(--navy); padding-top:6px; font-size:11px; font-weight:800; }
  .rs .rs-fin { margin-top:16px; break-inside:avoid; page-break-inside:avoid; }
  .rs .rs-fin .ex .r { display:flex; justify-content:space-between; gap:12px; padding:4px 0; border-bottom:var(--dash); font-size:10.5px; }
  .rs .rs-fin .ex .r .k { color:#4B5563; } .rs .rs-fin .ex .r .v { font-weight:700; white-space:nowrap; }
  .rs .rs-fin .bar { background:var(--navy); color:#fff; border-radius:4px; padding:8px 14px; text-align:center; font-size:13px; font-weight:800; margin-top:8px; }
  .rs .rs-fin .ln { margin-top:6px; text-align:center; font-size:10px; color:#374151; }
  .rs .rs-fin .ln b { font-weight:700; color:#111827; }
  .rs .sd-foot { border-top:var(--dash); margin-top:18px; font-size:8.5px; }
  .rs.hemat table.sd td { padding:3px 4px; font-size:9px; } .rs.hemat .rs-banner { margin:8px 0 4px; }
`;

/* Header: kiri judul + info Supplier / Periode / No. Dokumen + baris filter; kanan identitas perusahaan + logo. */
export function supaHeadRs(title, { supplier, rute, periode, noDoc, tglCetak, filter, tampil }) {
  return `<div class="rs-hd">
    <div>
      <div class="rs-title">${supaEsc(title)}</div>
      <div class="rs-inf">Supplier: <b>${supaEsc(supplier)}</b></div>
      <div class="rs-inf"><span class="nw">Periode: <b>${supaEsc(periode)}</b></span> <span class="m">&nbsp;|&nbsp;</span> <span class="nw">Tanggal Cetak: <b>${supaEsc(tglCetak)}</b></span></div>
      <div class="rs-inf"><span class="nw">No. Dokumen: <b>${supaEsc(noDoc)}</b></span></div>${rute ? `
      <div class="rs-inf m">Rute utama: ${supaEsc(rute)}</div>` : ""}
      <div class="rs-filt">Filter status: ${supaEsc(filter)} &nbsp;&gt;&gt;&nbsp; Ditampilkan: <b>${supaEsc(tampil)}</b></div>
    </div>
    <div class="rs-hr"><div><div class="rs-pt">${supaEsc(DOC_BRAND.name)}</div><div class="rs-tag">${supaEsc(DOC_BRAND.tagline)}</div></div><img class="rs-logo" src="/logo.png" alt="Logo"></div>
  </div>`;
}

export function supaBannerRs(teks) { return `<div class="rs-banner">${supaEsc(teks)}</div>`; }

/* Blok rekap rata kanan: label | IDR | angka (angka sejajar, tidak menempel). rows: [label, valueTeks, {big, color}] */
export function supaRekapRs(rows) {
  return `<div class="rs-rekap">${rows.map(([k, v, o = {}]) => `<div class="r${o.big ? " big" : ""}"><span class="k">${supaEsc(k)}</span><span class="c">IDR</span><span class="v"${o.color ? ` style="color:${o.color}"` : ""}>${v}</span></div>`).join("")}</div>`;
}

/* Riwayat Pembayaran: No | Tanggal Transfer | Keterangan / Referensi | Status | Nominal (Rp) + baris TOTAL PEMBAYARAN. */
export function supaRiwayatRs(rows, rp, { total = null, title = "Riwayat Pembayaran ke Supplier" } = {}) {
  const body = rows.length ? rows.map((x, i) => `<tr>
      <td class="c">${i + 1}</td>
      <td class="c">${x.tgl || "-"}</td>
      <td>${x.main || "-"}${x.sub ? `<div class="g">${x.sub}</div>` : ""}</td>
      <td class="c"><span class="st ok">${supaEsc(String(x.status || "Diterima").toUpperCase())}</span></td>
      <td class="r n"><b>${rp(x.amount)}</b></td>
    </tr>`).join("") : `<tr><td colspan="5" style="color:#6B7280">Belum ada pembayaran.</td></tr>`;
  return `${supaBannerRs(title)}
    <table class="sd fx"><colgroup><col style="width:6%"><col style="width:15%"><col style="width:47%"><col style="width:12%"><col style="width:20%"></colgroup>
    <thead><tr><th>No</th><th>Tanggal Transfer</th><th class="l">Keterangan / Referensi</th><th>Status</th><th class="r">Nominal (Rp)</th></tr></thead>
    <tbody>${body}${total != null ? `<tr class="tot"><td class="lb" colspan="4">TOTAL PEMBAYARAN</td><td class="r n">${rp(total)}</td></tr>` : ""}</tbody></table>`;
}

/* Ringkasan akhir (tidak terpotong antar halaman): baris tambahan opsional, bar navy "sisa", dan satu baris rekap. */
export function supaFootRs({ extraLines = [], barText, ringkasHtml }) {
  return `<div class="rs-fin">
    ${extraLines.length ? `<div class="ex">${extraLines.map(([k, v]) => `<div class="r"><span class="k">${supaEsc(k)}</span><span class="v">${v}</span></div>`).join("")}</div>` : ""}
    <div class="bar">${supaEsc(barText)}</div>
    <div class="ln">${ringkasHtml}</div>
  </div>`;
}
