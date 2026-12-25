/* Ekspor Excel (.xlsx) Ringkasan Supplier: SATU lembar berstruktur seperti kartu/PDF (judul + info + filter, banner, tabel rincian unit,
   blok rekap, banner, tabel riwayat pembayaran + total). Data dari hasil buildSupplierA4 (r.x) supaya angkanya sama persis dengan kartu dan PDF. */
import { Lembar, S, tulisXlsx } from "./laporanPenjualan";

const unesc = (t) => String(t == null ? "" : t).replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const rpIdr = (n) => Math.round(Number(n) || 0).toLocaleString("id-ID");

export function namaBerkasSupplier(nama, status, ext) {
  const aman = String(nama || "Supplier").normalize("NFKD").replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "Supplier";
  const st = status === "belum" ? "_BelumLunas" : status === "lunas" ? "_Lunas" : "";
  return `Ringkasan_Supplier_${aman}${st}.${ext}`;
}

export async function buatXlsxSupplier(r) {
  const x = r.x, N = 9;                       // 9 kolom: No | No. Polisi | Unit | No. Invoice | Rute | Total Harga | Terbayar | Sisa | Status
  const L = new Lembar();
  const maks = new Array(N).fill(0);          // panjang isi terpanjang per kolom (hanya sel tidak digabung) → lebar kolom otomatis
  const ukur = (c, v) => { const t = typeof v === "number" ? rpIdr(v) : String(v == null ? "" : v); const p = Math.max(...t.split("\n").map((z) => z.length)); if (p > maks[c]) maks[c] = p; };
  const sel = (row, c, v, st, hitung = true) => { L.set(row, c, v, st); if (hitung) ukur(c, v); };
  const banner = (row, teks) => { for (let c = 0; c < N; c++) L.set(row, c, c === 0 ? teks : "", S.banner); L.gabung(row, 0, row, N - 1); L.tinggi[row] = 20; };

  // ── Judul, info, filter; kanan = identitas perusahaan ──
  let row = 1;
  L.set(row, 0, "LAPORAN RINGKASAN TAGIHAN SUPPLIER & RIWAYAT PEMBAYARAN", S.judul); L.tinggi[row] = 22;
  L.set(row, 6, "PT. ALYSSA AUTO LOGISTIK", S.tebal); row++;
  L.set(row, 0, `Supplier: ${x.supplier}${x.ruteUtama ? `   ·   Rute utama: ${x.ruteUtama}` : ""}`, S.tebal);
  L.set(row, 6, "Spesialis Pengiriman Kendaraan", S.abu); row++;
  L.set(row, 0, `Periode: ${x.periode}   |   No. Dokumen: ${x.noDoc}   |   Tanggal Cetak: ${x.tgl}`, S.def); row += 2;
  L.set(row, 0, `Filter status:  Semua (${x.hit.semua})  |  Belum Lunas (${x.hit.belum})  |  Lunas (${x.hit.lunas})   >>   Ditampilkan: ${x.filterLabel.toUpperCase()}`, S.abu); row += 2;

  // ── Tabel rincian unit (1 unit = 1 baris) ──
  banner(row, `RINGKASAN TAGIHAN SUPPLIER - ${x.filterLabel.toUpperCase()}`); row += 2;
  ["No", "No. Polisi", "Unit / Kendaraan", "No. Invoice", "Rute", "Total Harga (IDR)", "Terbayar", "Sisa", "Status"].forEach((h, c) => sel(row, c, h, c >= 5 && c <= 7 ? S.thR : S.th));
  row++;
  const banyakGrup = new Set(x.unitRows.map((u) => u.grup)).size > 1;
  let grupSkrg = null, no = 0, subH = 0, subB = 0, subN = 0;
  const tutupGrup = () => {
    if (!banyakGrup || grupSkrg == null) return;
    L.set(row, 0, `Subtotal · ${grupSkrg} (${subN} unit)`, S.tebal); L.gabung(row, 0, row, 4);
    L.set(row, 5, subH, S.intPutusT); L.set(row, 6, subB, S.intPutusT); L.set(row, 7, subH - subB, S.intPutusT); ukur(5, subH); ukur(6, subB); ukur(7, subH - subB); row++;
  };
  x.unitRows.forEach((u) => {
    if (banyakGrup && u.grup !== grupSkrg) { tutupGrup(); grupSkrg = u.grup; subH = subB = subN = 0; L.set(row, 0, u.grup, S.tebal); L.gabung(row, 0, row, N - 1); row++; }
    no++; subH += u.total; subB += u.bayar; subN++;
    sel(row, 0, no, S.putus); sel(row, 1, u.nopol, S.wrap);
    sel(row, 2, u.rangka ? `${u.unit}\nRangka ${u.rangka.slice(-7)}` : u.unit, S.wrap);
    sel(row, 3, u.inv, S.wrap); sel(row, 4, `${u.asal} → ${u.tujuan}`, S.wrap);
    sel(row, 5, u.total, S.intPutus); sel(row, 6, u.bayar, S.intPutus); sel(row, 7, u.sisa, S.intPutusT);
    sel(row, 8, u.lunas ? "LUNAS" : "BELUM LUNAS", u.lunas ? S.lunas : S.belum);
    row++;
  });
  tutupGrup();
  if (!x.unitRows.length) { L.set(row, 0, "Tidak ada unit dengan status ini.", S.abu); row++; }
  row++;

  // ── Blok rekap: label | IDR | angka sejajar di kolom Sisa ──
  const rekap = (label, v, tebal) => {
    L.set(row, 1, label, tebal ? S.kotakT : S.kotak); for (let c = 2; c <= 5; c++) L.set(row, c, "", tebal ? S.kotakT : S.kotak); L.gabung(row, 1, row, 5);
    L.set(row, 6, "IDR", S.kotakR); L.set(row, 7, v, tebal ? S.intKotakT : S.intKotak); ukur(7, v); row++;
  };
  rekap(`TOTAL TAGIHAN (${x.unitRows.length} Unit)`, r.gHarga); rekap("TOTAL TERBAYAR", r.gBayar);
  rekap(`${x.over ? "LEBIH BAYAR" : "TOTAL SISA"} (${x.statusTeks.toUpperCase()})`, Math.abs(r.gSisa), true);
  row += 2;

  // ── Riwayat pembayaran: No | Tanggal | Keterangan (digabung kolom 3-6) | Status | Nominal (kolom Sisa) ──
  banner(row, "RIWAYAT PEMBAYARAN KE SUPPLIER"); row += 2;
  const th = (c1, c2, t, st) => { for (let c = c1; c <= c2; c++) L.set(row, c, c === c1 ? t : "", st); if (c2 > c1) L.gabung(row, c1, row, c2); };
  th(0, 0, "No", S.th); th(1, 1, "Tanggal Transfer", S.th); th(2, 5, "Keterangan / Referensi", S.th); th(6, 6, "Status", S.th); th(7, 7, "Nominal (Rp)", S.thR);
  ukur(1, "Tanggal Transfer"); row++;
  x.riwayat.forEach((p, i) => {
    const ket = [unesc(p.main) || "-", unesc(p.sub)].filter(Boolean).join(" · ");
    sel(row, 0, i + 1, S.putus); sel(row, 1, p.tgl || "-", S.putus);
    for (let c = 2; c <= 5; c++) L.set(row, c, c === 2 ? ket : "", S.wrap); L.gabung(row, 2, row, 5);
    L.set(row, 6, String(p.status || "Diterima").toUpperCase(), S.lunas); L.set(row, 7, p.amount || 0, S.intPutus); ukur(7, p.amount || 0);
    if (ket.length > 70) L.tinggi[row] = 27;
    row++;
  });
  if (!x.riwayat.length) { L.set(row, 0, "Belum ada pembayaran.", S.abu); row++; }
  row++;
  L.set(row, 1, "TOTAL PEMBAYARAN", S.kotakT); for (let c = 2; c <= 5; c++) L.set(row, c, "", S.kotakT); L.gabung(row, 1, row, 5);
  L.set(row, 6, "IDR", S.kotakR); L.set(row, 7, r.gBayar, S.intKotakT); ukur(7, r.gBayar);
  if (x.ketRingkasan) { row += 2; L.set(row, 0, "Keterangan", S.tebal); row++; L.set(row, 0, x.ketRingkasan, S.wrap); L.gabung(row, 0, row, N - 1); L.tinggi[row] = 48; }

  // Lebar kolom otomatis dari isi terpanjang (dibatasi supaya tidak terlalu lebar / terlalu sempit).
  const batas = [[5, 7], [12, 18], [16, 30], [14, 22], [26, 46], [15, 22], [13, 20], [14, 20], [13, 15]];
  L.lebar = maks.map((m, c) => Math.min(batas[c][1], Math.max(batas[c][0], Math.ceil(m * 1.12) + 2)));
  return tulisXlsx([{ nama: "Ringkasan Supplier", xml: L.xml() }]);
}
