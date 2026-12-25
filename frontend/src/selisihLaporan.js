/* Laporan Selisih Harga & Rekap Pembayaran (per PIC Purchasing, mis. "PT. SAMLOG"): kartu putih di layar, PDF A4 portrait, dan Excel (.xlsx).
   Murni baca data PIC yang sudah tersimpan (tagihan -> unit -> selisih, dan pembayaran); tidak mengubah data apa pun.
   Satu sumber data (`susunSelisih`) dipakai kartu, PDF, cetak, dan Excel, jadi semuanya selalu sama dan selalu mengikuti
   filter yang aktif: status (Semua / Belum Lunas / Lunas) dan periode (dari - sampai tanggal tagihan).
   Status lunas dihitung dari data nyata (total selisih - total pembayaran per tagihan), sama dengan rumus backend. */
import { jsPDF } from "jspdf";
import { selisihPayments } from "./selisihReport";
import { hex, AKSEN, NAVY, ABU, GARIS, Lembar, S, tulisXlsx } from "./laporanPenjualan";

export const STATUS_URUT_SEL = ["semua", "belum", "lunas"];
export const STATUS_LABEL_SEL = { semua: "SEMUA STATUS", belum: "BELUM LUNAS", lunas: "LUNAS" };
const WARNA_SEL = { semua: "#0b6fb3", belum: "#c2570c", lunas: "#1f9d55" };       // biru/teal logo; amber tua (bukan kuning polos); hijau
export const warnaSel = (st) => WARNA_SEL[st] || WARNA_SEL.semua;                 // warna pil filter aktif
export const WARNA_BANNER = "#0b6fb3";                                              // banner & bar sisa: biru logo (bukan kuning/oranye polos)
export const warnaSisa = (sisa) => (sisa <= 0 ? "#1f9d55" : WARNA_BANNER);        // sisa 0 = hijau

const n0 = (v) => Math.round(Number(v) || 0);
export const rp0 = (v) => n0(v).toLocaleString("id-ID");                          // 6.500.000
export const rpf = (v) => `Rp ${rp0(v)}`;                                         // Rp 6.500.000

/* tanggal: ISO "2026-04-08" -> "08/04/2026"; kosong/rusak -> "-" */
const validIso = (s) => /^\d{4}-\d{2}-\d{2}/.test(String(s || ""));
export const tglPanjang = (iso) => { if (!validIso(iso)) return "-"; const p = String(iso).slice(0, 10).split("-"); return `${p[2]}/${p[1]}/${p[0]}`; };
export const tglPendek = (iso) => { if (!validIso(iso)) return "-"; const p = String(iso).slice(0, 10).split("-"); return `${p[2]}/${p[1]}/${p[0].slice(2)}`; };

/* created_at disimpan UTC tanpa zona (datetime.utcnow().isoformat()); tampilkan tanggal WIB (UTC+7) supaya tidak mundur sehari. */
export function isoWib(createdAt) {
  const s = String(createdAt || "").trim();
  if (!s) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const d = new Date(/(Z|[+-]\d{2}:?\d{2})$/.test(s) ? s : `${s}Z`);
  if (isNaN(d.getTime())) return validIso(s) ? s.slice(0, 10) : "";
  return new Date(d.getTime() + 7 * 3600 * 1000).toISOString().slice(0, 10);
}

/* pic: dokumen PIC (nama, tagihan[{id,no_invoice,catatan,created_at,items[],payments[]}]).
   opsi: {status: semua|belum|lunas, dari: "YYYY-MM-DD", sampai: "YYYY-MM-DD"} (dari/sampai kosong = tanpa batas). */
export function susunSelisih(pic, opsi = {}) {
  const status = STATUS_URUT_SEL.includes(opsi.status) ? opsi.status : "semua";
  const dari = validIso(opsi.dari) ? String(opsi.dari).slice(0, 10) : "", sampai = validIso(opsi.sampai) ? String(opsi.sampai).slice(0, 10) : "";
  const semua = ((pic && pic.tagihan) || []).map((tg, i) => {
    const items = (tg.items || []).map((it) => {
      const deal = n0(it.harga_deal), inv = n0(it.harga_invoice);
      return { unit: String(it.vehicle_type || "").trim(), noUnit: String(it.no_unit || "").trim(), asal: String(it.asal_kota || "").trim(), tujuan: String(it.tujuan_kota || "").trim(), deal, invoice: inv, selisih: inv - deal };
    });
    const selisih = items.reduce((t, it) => t + it.selisih, 0);
    const dibayar = (tg.payments || []).reduce((t, p) => t + n0(p.amount), 0);
    const sisa = selisih - dibayar, iso = isoWib(tg.created_at);
    return { id: tg.id || `t${i}`, no: String(tg.no_invoice || "").trim() || "(tanpa nomor)", iso, tgl: tglPendek(iso), catatan: String(tg.catatan || "").trim(), items, nUnit: items.length, selisih, dibayar, sisa, status: items.length > 0 && sisa <= 0 ? "lunas" : "belum", payments: tg.payments || [] };
  });
  const dalamPeriode = semua.filter((t) => (!dari && !sampai) || (t.iso && (!dari || t.iso >= dari) && (!sampai || t.iso <= sampai)));
  const hit = { semua: dalamPeriode.length, belum: dalamPeriode.filter((t) => t.status === "belum").length, lunas: dalamPeriode.filter((t) => t.status === "lunas").length };
  const grup = status === "semua" ? dalamPeriode : dalamPeriode.filter((t) => t.status === status);
  const tanggal = dalamPeriode.map((t) => t.iso).filter(Boolean).sort();
  const awal = dari || tanggal[0] || "", akhir = sampai || tanggal[tanggal.length - 1] || "";
  const periode = awal || akhir ? `${tglPanjang(awal)} - ${tglPanjang(akhir)}` : "-";
  const totalSelisih = grup.reduce((t, g) => t + g.selisih, 0), totalBayar = grup.reduce((t, g) => t + g.dibayar, 0);
  const bayarSemua = selisihPayments(grup.map((g) => ({ payments: g.payments }))).map((b) => ({ iso: validIso(b.tanggal) ? String(b.tanggal).slice(0, 10) : "", tgl: tglPanjang(b.tanggal), amount: n0(b.amount) }));
  const bayar = bayarSemua.filter((b) => b.iso).concat(bayarSemua.filter((b) => !b.iso));      // yang tanpa tanggal ("-") di akhir
  return {
    nama: String((pic && pic.nama) || "").trim() || "-", status, dari, sampai, periode, hit, grup,
    nTagihan: grup.length, nUnit: grup.reduce((t, g) => t + g.nUnit, 0),
    totalSelisih, totalBayar, sisa: totalSelisih - totalBayar,
    bayar, totalPembayaran: bayar.reduce((t, b) => t + b.amount, 0),
  };
}

export const rute = (it, panah = "→") => `${it.asal || "-"} ${panah} ${it.tujuan || "-"}`;
export const labelUnit = (it) => it.unit || "-";
export const namaBerkasSelisih = (nama, status, ext) => `Laporan_Selisih_Harga_${String(nama).replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "") || "PIC"}_${status === "semua" ? "Semua" : status === "belum" ? "BelumLunas" : "Lunas"}.${ext}`;
export const judulBanner = (f) => `DAFTAR RINCIAN SELISIH HARGA & RIWAYAT PEMBAYARAN - ${f.nama}${f.status === "semua" ? "" : ` (${STATUS_LABEL_SEL[f.status]})`}`;

/* ═════════════════════════════ PDF A4 portrait ═════════════════════════════ */
const pdfTxt = (s) => String(s == null ? "" : s).replace(/→/g, ">").replace(/[^\x20-\x7E\u00A0-\u00FF\u2013\u2014\u2018\u2019\u201C\u201D\u2022]/g, "?");

/* ctx: {logo (dataURL|null), entitas:{name, tagline, address}} */
export function buatPdfSelisih(f, ctx = {}) {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const W = 210, H = 297, M = 10, CW = W - 2 * M, ent = ctx.entitas || {};
  const fill = (c) => doc.setFillColor(...hex(c)), draw = (c) => doc.setDrawColor(...hex(c)), txt = (c) => doc.setTextColor(...hex(c));
  const font = (b, sz) => { doc.setFont("helvetica", b ? "bold" : "normal"); doc.setFontSize(sz); };
  const put = (t, xx, yy, o) => doc.text(pdfTxt(t), xx, yy, o);
  const wrap = (t, w) => doc.splitTextToSize(pdfTxt(t), w);
  const solid = () => doc.setLineDashPattern([], 0), dashed = () => doc.setLineDashPattern([0.9, 0.9], 0);
  const strip = () => { const w = W / 3; AKSEN.forEach((c, i) => { fill(c); doc.rect(i * w, 0, w + 0.3, 2.2, "F"); }); };
  const LH = 3.5, BAWAH = H - 12, BAR_SUB = 6.2, BAR_GRUP = 6.4;
  const X = { unit: M + 2, rute: M + 66, deal: M + 140, inv: M + 163, sel: W - M - 2 };
  const kolBanner = WARNA_BANNER, kolSisa = warnaSisa(f.sisa);
  let y;

  const kepala = (penuh) => {
    strip();
    if (!penuh) { font(true, 9); txt(NAVY); put(`Laporan Selisih Harga - ${f.nama} - lanjutan`, M, 11); y = 15; return; }
    font(true, 12.5); txt(NAVY); put("LAPORAN SELISIH HARGA & REKAP PEMBAYARAN", M, 13);
    let yy = 19; font(false, 9); txt(NAVY); put(`Pelanggan: ${f.nama}`, M, yy); yy += 4.3; put(`Periode: ${f.periode}`, M, yy); yy += 4.3;
    if (ctx.logo) { try { doc.addImage(ctx.logo, "PNG", W - M - 15, 6, 15, 15); } catch (e) { /* tanpa logo */ } }
    font(true, 10.5); txt(NAVY); put(ent.name || "PT. ALYSSA AUTO LOGISTIK", W - M - 17, 11.5, { align: "right" });
    font(false, 8); txt(ABU); put(ent.tagline || "Spesialis Pengiriman Kendaraan", W - M - 17, 16, { align: "right" });
    if (ent.address) { font(false, 6.8); wrap(ent.address, 62).slice(0, 2).forEach((t, i) => put(t, W - M - 17, 20 + i * 3.1, { align: "right" })); }
    y = Math.max(yy, 25) + 1;
    font(false, 8.5); txt(ABU);
    const t = `Filter status: Semua (${f.hit.semua})  |  Belum Lunas (${f.hit.belum})  |  Lunas (${f.hit.lunas})   -   Ditampilkan: `;
    put(t, M, y); const w = doc.getTextWidth(pdfTxt(t)); font(true, 8.5); txt(NAVY); put(STATUS_LABEL_SEL[f.status], M + w + 1.2, y); y += 4;
    fill(kolBanner); doc.roundedRect(M, y, CW, 8, 2, 2, "F");
    font(true, 8.6); txt("#ffffff"); put(wrap(judulBanner(f), CW - 6)[0], W / 2, y + 5.3, { align: "center" }); y += 11;
  };
  const headTabel = () => {
    font(true, 8); txt(NAVY); dashed(); draw("#8a94a3"); doc.setLineWidth(0.3); doc.rect(M, y, CW, 6.6);
    put("Unit", X.unit, y + 4.5); put("Asal > Tujuan", X.rute, y + 4.5);
    put("Harga Deal", X.deal, y + 4.5, { align: "right" }); put("Harga Invoice", X.inv, y + 4.5, { align: "right" }); put("Selisih (Rp)", X.sel, y + 4.5, { align: "right" }); y += 6.6;
  };
  const sisiTabel = (y1, y2) => { dashed(); draw("#9aa5b4"); doc.setLineWidth(0.25); doc.line(M, y1, M, y2); doc.line(W - M, y1, W - M, y2); };
  const bandGrup = (g, lanjutan) => {
    fill("#eef2f7"); doc.rect(M, y, CW, BAR_GRUP, "F");
    font(true, 8.6); txt(NAVY); const no = wrap(g.no, 100)[0]; put(no, X.unit, y + 4.3);
    const wno = doc.getTextWidth(no); font(false, 7.8); txt(ABU);
    put(`  ${g.tgl !== "-" ? `${g.tgl}  -  ` : ""}${g.nUnit} unit${g.catatan ? `  -  ${g.catatan.slice(0, 40)}` : ""}${lanjutan ? "  (lanjutan)" : ""}`, X.unit + wno, y + 4.3);
    font(true, 8.2); txt(g.status === "lunas" ? "#15803d" : "#b45309"); put(g.status === "lunas" ? "LUNAS" : "BELUM LUNAS", X.sel, y + 4.3, { align: "right" });
    sisiTabel(y, y + BAR_GRUP); y += BAR_GRUP;
  };
  const barisSubtotal = (g) => {
    fill("#f4f7fb"); doc.rect(M, y, CW, BAR_SUB, "F");
    font(true, 8); txt(NAVY); put("Subtotal Selisih", X.unit, y + 4.2);
    font(false, 7.8); txt(NAVY); put(`Sudah dibayar ${rpf(g.dibayar)}   |   Sisa ${rpf(g.sisa)}`, X.unit + 28, y + 4.2);
    font(true, 8.4); txt(NAVY); put(rp0(g.selisih), X.sel, y + 4.2, { align: "right" });
    dashed(); draw("#9aa5b4"); doc.setLineWidth(0.25); doc.line(M, y + BAR_SUB, W - M, y + BAR_SUB); sisiTabel(y, y + BAR_SUB); y += BAR_SUB;
  };

  kepala(true); headTabel();
  if (!f.grup.length) { font(false, 9); txt(ABU); dashed(); doc.rect(M, y, CW, 9); put("Tidak ada tagihan dengan filter ini.", W / 2, y + 5.8, { align: "center" }); y += 9; }
  f.grup.forEach((g) => {
    const baris = g.items.map((it) => {
      font(true, 8); const uL = wrap(labelUnit(it), 58);
      font(false, 7.4); const nL = it.noUnit ? wrap(it.noUnit, 58) : [];
      font(false, 8); const rL = wrap(rute(it, ">"), 55);
      return { it, uL, nL, rL, h: Math.max(uL.length + nL.length, rL.length, 1) * LH + 2 };
    });
    if (!baris.length) {
      if (y + BAR_GRUP + 7 + BAR_SUB > BAWAH) { doc.addPage(); kepala(false); headTabel(); }
      bandGrup(g, false); font(false, 8); txt(ABU); put("Belum ada unit.", X.unit, y + 4.6); sisiTabel(y, y + 7); y += 7; barisSubtotal(g); return;
    }
    baris.forEach((b, i) => {
      const perlu = i === 0                                                   // band + 2 baris pertama tidak dipisah (plus subtotal bila tagihan cuma 1-2 unit)
        ? BAR_GRUP + b.h + (baris.length > 1 ? baris[1].h : 0) + (baris.length <= 2 ? BAR_SUB : 0)
        : b.h + (i === baris.length - 1 ? BAR_SUB : 0);                      // baris terakhir selalu bersama subtotalnya
      if (y + perlu > BAWAH) { doc.addPage(); kepala(false); headTabel(); if (i > 0) bandGrup(g, true); }
      if (i === 0) bandGrup(g, false);
      const tY = y + 3.6;
      font(true, 8); txt(NAVY); b.uL.forEach((t, k) => put(t, X.unit, tY + k * LH));
      font(false, 7.4); txt(ABU); b.nL.forEach((t, k) => put(t, X.unit, tY + (b.uL.length + k) * LH));
      font(false, 8); txt(NAVY); b.rL.forEach((t, k) => put(t, X.rute, tY + k * LH));
      put(rp0(b.it.deal), X.deal, tY, { align: "right" }); put(rp0(b.it.invoice), X.inv, tY, { align: "right" });
      font(true, 8); put(rp0(b.it.selisih), X.sel, tY, { align: "right" });
      dashed(); draw("#b7c0cc"); doc.setLineWidth(0.2); doc.line(M, y + b.h, W - M, y + b.h); sisiTabel(y, y + b.h); y += b.h;
      if (i === baris.length - 1) barisSubtotal(g);
    });
  });

  /* ── Rekap Akhir (satu blok, tidak dipecah antar halaman) ── */
  const TINGGI_REKAP = 6.6 + 2 * 6.2 + 11 + 5;
  if (y + TINGGI_REKAP > BAWAH) { doc.addPage(); kepala(false); }
  y += 5; solid();
  fill("#000000"); doc.rect(M, y, CW, 6.6, "F"); font(true, 8.6); txt("#ffffff"); put("REKAP AKHIR SELISIH & PEMBAYARAN", M + 2.5, y + 4.5); y += 6.6;
  [["TOTAL SELISIH", f.totalSelisih], ["TOTAL PEMBAYARAN", f.totalBayar]].forEach(([lbl, v]) => {
    font(true, 9); txt(NAVY); put(lbl, M + 2.5, y + 4.4); put(rpf(v), W - M - 2.5, y + 4.4, { align: "right" });
    solid(); draw(GARIS); doc.setLineWidth(0.25); doc.rect(M, y, CW, 6.2); y += 6.2;
  });
  fill(kolSisa); doc.rect(M, y, CW, 11, "F"); font(true, 10.5); txt("#ffffff"); put("SISA YANG HARUS DITRANSFER:", M + 2.5, y + 7.2);
  font(true, 13); put(rpf(f.sisa), W - M - 2.5, y + 7.5, { align: "right" }); y += 11;
  font(false, 7.4); txt(ABU); put("Catatan: Selisih = Harga Invoice - Harga Deal per unit. Riwayat pembayaran = transfer aktual.", M, y + 4.3); y += 8;

  /* ── Riwayat Transfer / Pembayaran ── */
  const XR = { no: M + 4, tgl: M + 28, nom: M + 100, st: M + 150 };
  const headRiwayat = (lanjutan) => {
    fill("#000000"); doc.rect(M, y, CW, 6.4, "F"); font(true, 8.6); txt("#ffffff");
    put(`RIWAYAT TRANSFER / PEMBAYARAN${f.status !== "semua" ? ` (tagihan ${STATUS_LABEL_SEL[f.status].toLowerCase()})` : ""}${lanjutan ? " - lanjutan" : ""}`, M + 2.5, y + 4.4); y += 6.4;
    fill("#e9eef5"); doc.rect(M, y, CW, 5.8, "F"); font(true, 8); txt(NAVY);
    put("NO.", XR.no, y + 4, { align: "center" }); put("TANGGAL TRANSFER", XR.tgl, y + 4); put("NOMINAL (RP)", XR.nom, y + 4, { align: "right" }); put("STATUS", XR.st, y + 4); y += 5.8;
  };
  const RB = 5.6, TOT = 6.4, n = f.bayar.length;
  if (y + 6.4 + 5.8 + Math.min(Math.max(n, 1), 2) * RB + (n <= 2 ? TOT : 0) > BAWAH) { doc.addPage(); kepala(false); }
  headRiwayat(false);
  if (!n) { font(false, 8.2); txt(ABU); put("Belum ada pembayaran tercatat.", M + 2.5, y + 4); solid(); draw(GARIS); doc.rect(M, y, CW, RB); y += RB; }
  f.bayar.forEach((b, i) => {
    if (y + RB + (i === n - 1 ? TOT : 0) > BAWAH) { doc.addPage(); kepala(false); headRiwayat(true); }
    font(false, 8.4); txt(NAVY); put(String(i + 1).padStart(2, "0"), XR.no, y + 3.9, { align: "center" }); put(b.tgl, XR.tgl, y + 3.9);
    font(true, 8.4); put(rpf(b.amount), XR.nom, y + 3.9, { align: "right" }); font(true, 8); txt("#15803d"); put("Diterima", XR.st, y + 3.9);
    solid(); draw(GARIS); doc.setLineWidth(0.2); doc.rect(M, y, CW, RB); y += RB;
  });
  fill("#eef2f7"); doc.rect(M, y, CW, TOT, "F"); font(true, 9); txt(NAVY); put("TOTAL PEMBAYARAN", M + 2.5, y + 4.4); put(rpf(f.totalPembayaran), XR.nom, y + 4.4, { align: "right" }); y += TOT;

  const total = doc.getNumberOfPages();
  for (let p = 1; p <= total; p++) {                          // footer: nomor halaman di TENGAH (kanan bawah sering tertutup penanda halaman viewer HP)
    doc.setPage(p); font(false, 7.2); txt(ABU); solid(); draw(GARIS); doc.setLineWidth(0.2); doc.line(M, H - 9.5, W - M, H - 9.5);
    put(`${ent.name || "PT. Alyssa Auto Logistik"}  -  Laporan Selisih Harga`, M, H - 5.5);
    font(true, 7.6); put(`Halaman ${p} / ${total}`, W / 2, H - 5.5, { align: "center" });
  }
  return doc;
}

/* ═════════════════════════════ Excel (.xlsx) ═════════════════════════════
   A Tagihan/Invoice | B Unit | C Asal > Tujuan | D Harga Deal | E Harga Invoice | F Selisih (Rp) | G Status. Angka = angka sungguhan. */
export async function buatXlsxSelisih(f, ctx = {}) {
  const L = new Lembar(), ent = ctx.entitas || {}; L.lebar = [36, 34, 34, 16, 16, 16, 15]; let row = 1;
  L.set(row, 0, "LAPORAN SELISIH HARGA & REKAP PEMBAYARAN", S.judul); L.set(row, 4, ent.name || "PT. ALYSSA AUTO LOGISTIK", S.tebal); L.tinggi[row] = 22; row++;
  L.set(row, 0, `Pelanggan: ${f.nama}`, S.tebal); L.set(row, 4, ent.tagline || "Spesialis Pengiriman Kendaraan", S.abu); row++;
  L.set(row, 0, `Periode: ${f.periode}`, S.tebal); row += 2;
  L.set(row, 0, `Filter status:  Semua (${f.hit.semua})  |  Belum Lunas (${f.hit.belum})  |  Lunas (${f.hit.lunas})   >>  Ditampilkan: ${STATUS_LABEL_SEL[f.status]}`, S.abu); row += 2;
  const bs = S.banner, bsSisa = f.sisa <= 0 ? S.bannerLunas : S.banner;
  L.set(row, 0, judulBanner(f), bs); for (let c = 1; c < 7; c++) L.set(row, c, "", bs); L.gabung(row, 0, row, 6); L.tinggi[row] = 22; row += 2;
  ["Tagihan / Invoice", "Unit", "Asal → Tujuan"].forEach((t, i) => L.set(row, i, t, S.th)); ["Harga Deal", "Harga Invoice", "Selisih (Rp)", "Status"].forEach((t, i) => L.set(row, 3 + i, t, S.thR)); row++;
  const stSel = (g) => (g.status === "lunas" ? S.lunas : S.belum), stTeks = (g) => (g.status === "lunas" ? "LUNAS" : "BELUM LUNAS");
  if (!f.grup.length) { L.set(row, 0, "Tidak ada tagihan dengan filter ini.", S.abu); row++; }
  f.grup.forEach((g) => {
    if (!g.items.length) { L.set(row, 0, g.no, S.wrap); L.set(row, 1, "Belum ada unit.", S.wrap); for (let c = 2; c < 6; c++) L.set(row, c, "", S.wrap); L.set(row, 6, stTeks(g), stSel(g)); row++; }
    g.items.forEach((it) => {
      const uk = it.noUnit ? `${labelUnit(it)}\n${it.noUnit}` : labelUnit(it);
      L.set(row, 0, g.no, S.wrap); L.set(row, 1, uk, S.wrap); L.set(row, 2, rute(it), S.wrap);
      L.set(row, 3, it.deal, S.intPutus); L.set(row, 4, it.invoice, S.intPutus); L.set(row, 5, it.selisih, S.intPutusT); L.set(row, 6, stTeks(g), stSel(g));
      L.tinggi[row] = it.noUnit ? 27 : 15; row++;
    });
    L.set(row, 0, `Subtotal Selisih · ${g.no}${g.tgl !== "-" ? ` (${g.tgl})` : ""}  |  Sudah dibayar ${rpf(g.dibayar)}  |  Sisa ${rpf(g.sisa)}`, S.kotakT);
    L.set(row, 1, "", S.kotakT); L.set(row, 2, "", S.kotakT); L.gabung(row, 0, row, 2);
    L.set(row, 3, "", S.kotakT); L.set(row, 4, "", S.kotakT); L.set(row, 5, g.selisih, S.intKotakT); L.set(row, 6, stTeks(g), stSel(g)); L.tinggi[row] = 17; row++;
  });
  row++;
  L.set(row, 0, "REKAP AKHIR SELISIH & PEMBAYARAN", S.th); for (let c = 1; c < 7; c++) L.set(row, c, "", S.th); L.gabung(row, 0, row, 6); row++;
  [["TOTAL SELISIH", f.totalSelisih], ["TOTAL PEMBAYARAN", f.totalBayar]].forEach(([lbl, v]) => {
    L.set(row, 0, lbl, S.kotakT); for (let c = 1; c < 5; c++) L.set(row, c, "", S.kotakT); L.gabung(row, 0, row, 4); L.set(row, 5, v, S.intKotakT); L.set(row, 6, "", S.kotakT); row++;
  });
  L.set(row, 0, "SISA YANG HARUS DITRANSFER", bsSisa); for (let c = 1; c < 5; c++) L.set(row, c, "", bsSisa); L.gabung(row, 0, row, 4); L.set(row, 5, f.sisa, S.intKotakT); L.set(row, 6, "", S.kotakT); L.tinggi[row] = 21; row++;
  L.set(row, 0, "Catatan: Selisih = Harga Invoice - Harga Deal per unit. Riwayat pembayaran = transfer aktual.", S.abu); row += 2;
  L.set(row, 0, `RIWAYAT TRANSFER / PEMBAYARAN${f.status !== "semua" ? ` (tagihan ${STATUS_LABEL_SEL[f.status].toLowerCase()})` : ""}`, S.th); for (let c = 1; c < 7; c++) L.set(row, c, "", S.th); L.gabung(row, 0, row, 6); row++;
  ["No.", "Tanggal Transfer", "Nominal (Rp)", "Status"].forEach((t, i) => L.set(row, i, t, S.kotakT)); row++;
  if (!f.bayar.length) { L.set(row, 0, "Belum ada pembayaran tercatat.", S.abu); row++; }
  f.bayar.forEach((b, i) => { L.set(row, 0, String(i + 1).padStart(2, "0"), S.kotak); L.set(row, 1, b.tgl, S.kotak); L.set(row, 2, b.amount, S.intKotak); L.set(row, 3, "Diterima", S.kotak); row++; });
  L.set(row, 0, "TOTAL PEMBAYARAN", S.kotakT); L.set(row, 1, "", S.kotakT); L.set(row, 2, f.totalPembayaran, S.intKotakT); L.set(row, 3, "", S.kotakT);
  return tulisXlsx([{ nama: "Daftar Selisih Harga", xml: L.xml() }]);
}
