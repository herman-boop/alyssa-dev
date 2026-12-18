/* eslint-disable */
/* RINGKASAN SELISIH HARGA — cetak A4 sisi-browser (teks vektor, tanpa server/Chromium), format sama
   dengan Ringkasan Supplier. Presentasi saja: membaca data PIC yang sudah tersimpan. */

const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const rp = (n) => "Rp " + (Number(n) || 0).toLocaleString("id-ID");
const fTgl = (s) => { if (!s) return "-"; const [y, m, d] = String(s).slice(0, 10).split("-"); return y && m && d ? `${d}/${m}/${y}` : s; };

export function selisihAutoDocNo(d) {
  const now = d ? new Date(d) : new Date();
  return `RSH/AAL/${String(now.getDate()).padStart(2, "0")}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getFullYear()).slice(2)}/${now.getFullYear()}`;
}

/* Riwayat pembayaran = TRANSAKSI BANK aktual: 1 transfer (batch_id) yang dibagi ke beberapa tagihan = 1 baris. */
export function selisihPayments(tagihan) {
  const map = new Map(), order = [];
  (tagihan || []).forEach((tg) => (tg.payments || []).forEach((p) => {
    const key = p.batch_id || p.id;
    if (!map.has(key)) { map.set(key, { tanggal: p.tanggal || "", amount: 0 }); order.push(key); }
    const b = map.get(key);
    b.amount += Number(p.amount) || 0;
    if (!b.tanggal && p.tanggal) b.tanggal = p.tanggal;
  }));
  return order.map((k) => map.get(k)).sort((a, b) => String(a.tanggal).localeCompare(String(b.tanggal)));
}

export function selisihA4Html(pic, opts = {}) {
  const tagihan = pic.tagihan || [];
  const noDoc = (opts.noDoc && String(opts.noDoc).trim()) || selisihAutoDocNo();
  const tgl = new Date().toLocaleDateString("id-ID", { day: "2-digit", month: "long", year: "numeric" });
  const totalSelisih = Number(pic.grand_total_selisih) || tagihan.reduce((s, t) => s + (Number(t.total_selisih) || 0), 0);
  const totalBayar = Number(pic.grand_total_terbayar) || tagihan.reduce((s, t) => s + (Number(t.total_terbayar) || 0), 0);
  const sisa = pic.grand_sisa != null ? Number(pic.grand_sisa) : totalSelisih - totalBayar;
  const lunas = totalSelisih > 0 && sisa <= 0;
  const unitCount = tagihan.reduce((s, t) => s + (t.items || []).length, 0);
  const pays = selisihPayments(tagihan);

  const groups = tagihan.map((tg) => {
    const its = tg.items || [];
    const rows = its.map((it, i) => `<tr>
      <td class="c">${i + 1}</td>
      <td><b>${esc(it.vehicle_type || "—")}</b>${it.no_unit ? `<div class="rp-note">${esc(it.no_unit)}</div>` : ""}</td>
      <td>${esc(it.asal_kota || "—")} → ${esc(it.tujuan_kota || "—")}</td>
      <td class="r">${rp(it.harga_deal)}</td><td class="r">${rp(it.harga_invoice)}</td><td class="r"><b>${rp(it.selisih)}</b></td></tr>`).join("");
    const lunasTg = !!tg.lunas;
    return `<tr class="grp"><td colspan="6"><div class="grp-in"><span class="gname">${esc(tg.no_invoice || "(tanpa nomor)")}</span><span class="gunit">${its.length} UNIT${tg.catatan ? ` · ${esc(tg.catatan)}` : ""}</span></div></td></tr>
      ${rows || `<tr><td colspan="6" class="c" style="color:#64748b">Belum ada unit.</td></tr>`}
      <tr class="grpsub"><td class="lbl" colspan="3">Subtotal · ${esc(tg.no_invoice || "(tanpa nomor)")}</td>
        <td class="r" colspan="2">Dibayar ${rp(tg.total_terbayar)} · Sisa <b>${rp(tg.sisa)}</b></td>
        <td class="r"><b>${rp(tg.total_selisih)}</b> <span class="rp-st ${lunasTg ? "y" : "n"}">${lunasTg ? "Lunas" : "Belum"}</span></td></tr>`;
  }).join("");

  const payBody = pays.map((p, i) => `<tr><td class="c">${String(i + 1).padStart(2, "0")}</td><td>${fTgl(p.tanggal)}</td>
      <td class="r"><b>${rp(p.amount)}</b></td><td class="r"><span class="pill-ok">Diterima</span></td></tr>`).join("");

  const ink = "#1D242B", gray = "#6B7280", line = "#E5E2DC", mist = "#FAF9F6", navy = "#0F2942";
  let nSec = 0;
  const sec = (title) => `<div class="sec"><span class="bd">${++nSec}</span><span class="st">${title}</span></div>`;

  const cards = tagihan.map((tg) => {
    const its = tg.items || [];
    const rows = its.map((it) => `<tr>
      <td><b>${esc(it.vehicle_type || "—")}</b>${it.no_unit ? `<div class="nt">${esc(it.no_unit)}</div>` : ""}</td>
      <td>${esc(it.asal_kota || "—")} → ${esc(it.tujuan_kota || "—")}</td>
      <td class="r">${rp(it.harga_deal)}</td><td class="r">${rp(it.harga_invoice)}</td><td class="r sel">${rp(it.selisih)}</td></tr>`).join("");
    const lunasTg = !!tg.lunas;
    return `<div class="card">
      <div class="inv">${esc(tg.no_invoice || "(tanpa nomor)")}${tg.catatan ? ` <span class="cat">· ${esc(tg.catatan)}</span>` : ""}</div>
      <table><thead><tr><th>Unit</th><th>Asal → Tujuan</th><th class="r">Harga Deal</th><th class="r">Harga Invoice</th><th class="r">Selisih</th></tr></thead>
        <tbody>${rows || `<tr><td colspan="5" class="c" style="color:${gray}">Belum ada unit.</td></tr>`}</tbody></table>
      <div class="subbox">
        <div class="sr"><span class="k">Subtotal Selisih</span><span class="v">${rp(tg.total_selisih)}</span></div>
        <div class="sr"><span class="k">Sudah Dibayar</span><span class="v">${rp(tg.total_terbayar)}</span></div>
        <div class="sr sisa"><span class="k2">Sisa</span><span class="v2" style="color:${(Number(tg.sisa) || 0) > 0 ? "#b42318" : navy}">${rp(tg.sisa)}</span></div>
        <div class="pr"><span class="pill ${lunasTg ? "ok" : "bad"}">${lunasTg ? "✓ Lunas" : "Belum Lunas"}</span></div>
      </div></div>`;
  }).join("");

  const payRows = pays.map((p, i) => `<tr><td class="no">${String(i + 1).padStart(2, "0")}</td><td><b>${fTgl(p.tanggal)}</b></td>
      <td class="r"><b>${rp(p.amount)}</b></td><td class="c"><span class="pill ok">✓ Diterima</span></td></tr>`).join("");

  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(noDoc)}</title>
  <style>
    * { box-sizing:border-box; -webkit-print-color-adjust:exact; print-color-adjust:exact; }
    body { margin:0; padding:0; background:#fff; color:${ink}; font-family:Inter,'SF Pro Text','SF Pro Display',-apple-system,'Segoe UI',Roboto,Arial,sans-serif; font-size:12px; }
    .sheet { max-width:210mm; margin:0 auto; padding:8px; }
    .hd { display:flex; justify-content:space-between; align-items:flex-start; border-bottom:3px solid ${navy}; padding-bottom:12px; margin-bottom:4px; }
    .hd h1 { margin:0; font-size:23px; font-weight:800; letter-spacing:-.4px; }
    .hd .co { font-size:12px; color:${gray}; margin-top:4px; } .hd .pic { font-size:13px; color:${gray}; margin-top:3px; } .hd .pic b { color:${ink}; }
    .hd .rt { text-align:right; border-left:1px solid ${line}; padding-left:16px; flex-shrink:0; }
    .hd .rt .l { font-size:10.5px; color:${gray}; } .hd .rt .v { font-weight:700; font-size:13.5px; margin-bottom:7px; }
    .sec { display:flex; align-items:center; gap:10px; margin:16px 0 9px; break-after:avoid; page-break-after:avoid; }
    .sec .bd { width:24px; height:24px; border-radius:8px; background:${navy}; color:#fff; font-weight:700; font-size:12.5px; line-height:24px; text-align:center; }
    .sec .st { font-weight:700; font-size:15px; letter-spacing:-.2px; }
    .card { background:#fff; border:1px solid ${line}; border-radius:16px; padding:14px 16px; margin-bottom:12px; box-shadow:0 2px 10px rgba(29,36,43,.06); break-inside:avoid; page-break-inside:avoid; }
    .inv { font-weight:700; font-size:14px; color:${navy}; margin-bottom:8px; } .inv .cat { font-weight:500; color:${gray}; font-size:11px; }
    table { width:100%; border-collapse:collapse; }
    thead { display:table-header-group; }
    th { text-align:left; padding:6px 8px; color:${gray}; font-weight:600; font-size:10px; text-transform:uppercase; letter-spacing:.3px; background:${mist}; border-bottom:1px solid ${line}; }
    td { padding:6px 8px; border-bottom:1px solid ${line}; font-size:11.5px; line-height:1.3; vertical-align:top; }
    th.r, td.r { text-align:right; white-space:nowrap; } td.c, th.c { text-align:center; } td.sel { font-weight:700; color:${navy}; } td.no { font-weight:700; color:${navy}; width:40px; }
    tr { break-inside:avoid; page-break-inside:avoid; }
    .nt { color:${gray}; font-size:10px; margin-top:1px; }
    .subbox { width:300px; margin:10px 0 0 auto; } .sr { display:flex; justify-content:space-between; padding:3px 2px; font-size:12px; } .sr .k { color:${gray}; } .sr .v { font-weight:700; }
    .sr.sisa { border-top:1px solid ${line}; margin-top:3px; padding-top:6px; } .k2 { font-weight:700; font-size:13px; } .v2 { font-weight:800; font-size:13px; }
    .pr { text-align:right; margin-top:6px; }
    .pill { display:inline-block; font-weight:700; font-size:10.5px; padding:3px 12px; border-radius:999px; } .pill.ok { background:#DCFCE7; color:#166534; } .pill.bad { background:#FEE2E2; color:#991B1B; }
    .bar { display:flex; justify-content:space-between; align-items:center; background:${mist}; border:1px solid ${line}; border-radius:12px; padding:10px 16px; margin-bottom:4px; break-inside:avoid; }
    .bar .l { font-weight:700; font-size:13px; color:${navy}; text-transform:uppercase; letter-spacing:.3px; } .bar .v { font-weight:800; font-size:16px; }
    .pos { break-inside:avoid; page-break-inside:avoid; }
    .pos .row { display:flex; justify-content:space-between; padding:8px 2px; font-size:13px; } .pos .row + .row { border-top:1px solid ${line}; } .pos .row .k { color:${gray}; } .pos .row .v { font-weight:700; }
    .big { margin-top:8px; background:${navy}; border-radius:14px; padding:14px 18px; }
    .big .l { font-size:11px; font-weight:600; letter-spacing:.7px; color:#e8c98a; text-transform:uppercase; } .big .v { font-size:26px; font-weight:800; color:#fff; margin-top:3px; line-height:1.1; }
    .ok-big { color:#fff; font-weight:800; font-size:22px; letter-spacing:.5px; }
    .foot { text-align:center; margin-top:16px; font-size:11px; color:${gray}; }
    .note { font-size:10.5px; color:${gray}; line-height:1.6; margin-top:12px; }
    @page { size:A4 portrait; margin:8mm; }
    @media print { .sheet { padding:0; max-width:none; } .card { box-shadow:none; } }
    @media screen and (max-width: 640px) { body { font-size:12px; } .hd { flex-direction:column; gap:10px; } .hd .rt { border-left:none; padding-left:0; text-align:left; } .subbox { width:100%; } }
  </style></head><body>
  <div class="sheet">
    <div class="hd">
      <div><h1>RINGKASAN SELISIH HARGA</h1><div class="co">PT Alyssa Auto Logistik</div><div class="pic">PIC Purchasing — <b>${esc(pic.nama || "-")}</b></div></div>
      <div class="rt"><div class="l">Tanggal</div><div class="v">${tgl}</div><div class="l">No. Dokumen</div><div class="v" style="margin-bottom:0">${esc(noDoc)}</div></div>
    </div>

    ${sec("Rincian Tagihan")}
    ${cards || `<div class="card" style="text-align:center;color:${gray}">Belum ada tagihan.</div>`}
    <div class="bar"><span class="l">Total Selisih</span><span class="v">${rp(totalSelisih)}</span></div>

    ${sec("Riwayat Pembayaran")}
    <div class="card" style="padding:8px 14px 6px">
      <table><thead><tr><th style="width:40px">No.</th><th>Tanggal Transfer</th><th class="r" style="width:150px">Nominal</th><th class="c" style="width:96px">Status</th></tr></thead>
        <tbody>${payRows || `<tr><td colspan="4" class="c" style="color:${gray}">Belum ada pembayaran.</td></tr>`}</tbody></table>
    </div>
    <div class="bar"><span class="l">Total Pembayaran</span><span class="v">${rp(totalBayar)}</span></div>

    <div class="pos">
      ${sec("Posisi Akhir")}
      <div class="card" style="margin-bottom:0">
        <div class="row"><span class="k">Total Selisih</span><span class="v">${rp(totalSelisih)}</span></div>
        <div class="row"><span class="k">Total Pembayaran</span><span class="v">${rp(totalBayar)}</span></div>
        <div class="big">${lunas ? `<div class="ok-big">✓ LUNAS</div>` : `<div class="l">Sisa Yang Harus Ditransfer</div><div class="v">${rp(Math.max(0, sisa))}</div>`}</div>
      </div>
    </div>
    <div class="note"><b>Catatan:</b> Selisih = Harga Invoice &minus; Harga Deal per unit, dicatat &amp; ditransfer per tagihan (No. Invoice). Riwayat pembayaran = transaksi transfer aktual (1 transfer = 1 baris).</div>
    <div class="foot">Terima kasih atas kerja sama dan kepercayaannya.</div>
  </div>
  <script>window.onload=()=>window.print()<\/script>
  </body></html>`;
}

export function printSelisihA4(pic, opts) {
  if (!pic) return;
  const html = selisihA4Html(pic, opts);
  const w = window.open("", "aal_print"); w.document.write(html); w.document.close();
}
