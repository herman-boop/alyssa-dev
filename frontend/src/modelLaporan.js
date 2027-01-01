/* Pembuat model dokumen (lihat dokumen.js) untuk tiap laporan. Murni: data masuk, model keluar; tidak membaca atau mengubah data server.
   Aturan bersama: 1 unit = 1 baris, 1 kolom = 1 jenis data, nilai kosong = "-", total hanya di akhir tabel. */
import { getEntity } from "./docTheme";
import { amanBerkas, angka, rentang, rupiah, tgl } from "./dokumen";
import { ringkas, susunDaftar } from "./laporanPenjualan";

export const FILTER_STATUS = { semua: "Semua status", belum: "Belum lunas", lunas: "Lunas" };
const akhiranStatus = (s) => (s === "belum" ? "_Belum_Lunas" : s === "lunas" ? "_Lunas" : "");
const jml = (xs, f) => xs.reduce((a, x) => a + (Number(f(x)) || 0), 0);
export const ruteTeks = (a, b) => (a || b ? `${a || "-"} → ${b || "-"}` : "-");

const NO = { t: "No", j: "no" }, UNIT = [{ t: "No. Polisi", j: "teks", l: 2.1 }, { t: "Unit / Kendaraan", j: "teks", l: 2.7 }];
const TAGIH = [{ t: "Total Harga", j: "uang" }, { t: "Terbayar", j: "uang" }, { t: "Sisa", j: "uang" }, { t: "Status", j: "status" }];

/* Riwayat Pembayaran: bentuknya sama di semua laporan. rows: [{ tgl (ISO), ket, ref, jumlah, status }] */
export function bagianRiwayat(rows, { judul = "Riwayat Pembayaran", kolomRef = "Referensi" } = {}) {
  rows = [...rows].sort((a, b) => (tgl(a.tgl) === "-") - (tgl(b.tgl) === "-"));          // tanpa tanggal di akhir
  return {
    judul, kosong: "Belum ada pembayaran.",
    kolom: [NO, { t: "Tanggal", j: "tgl" }, { t: "Keterangan", j: "teks", l: 4 }, { t: kolomRef, j: "teks", l: 3 }, { t: "Status", j: "status" }, { t: "Nominal", j: "uang" }],
    baris: rows.map((p, i) => ({ s: [i + 1, tgl(p.tgl), p.ket, p.ref, p.status || "DITERIMA", p.jumlah] })),
    total: ["", "Total", "", "", "", jml(rows, (p) => p.jumlah)],
  };
}

/* Bagi `total` menurut bobot; sisa pembulatan jatuh ke baris terakhir, jadi jumlahnya selalu persis sama dengan total. */
export function bagiRata(total, bobot) {
  const T = Math.round(total), B = bobot.reduce((a, b) => a + b, 0); let pakai = 0;
  return bobot.map((b, i) => { const v = i === bobot.length - 1 ? T - pakai : B > 0 ? Math.round((T * b) / B) : 0; pakai += v; return v; });
}

/* ═════════ PENJUALAN ═════════ */
const metaPenjualan = (kartu, x) => [["Jumlah Unit", `${x.nUnit}`], ["Jumlah Invoice", `${x.nDok}`]];
const riwayatInvoice = (docs) => bagianRiwayat(docs.flatMap((d) => (d.bayar || []).map((b) => ({ tgl: b.iso, ket: [b.metode, b.catatan].filter(Boolean).join(", ") || "Pembayaran", ref: d.no, jumlah: b.amount }))).sort((a, b) => String(a.tgl).localeCompare(String(b.tgl))), { kolomRef: "No. Invoice" });

/* Laporan Penjualan per Pelanggan: 1 unit = 1 baris. Tagihan dan pembayaran dicatat per invoice, jadi untuk invoice berisi beberapa unit
   keduanya dibagi menurut harga unit (jumlahnya tetap persis sama dengan invoice). */
export function modelPenjualan(kartu, { status = "semua", periode, meta = {}, noDok } = {}) {
  const r = ringkas(kartu, status); let no = 0, dibagi = false;
  const baris = r.tampil.flatMap((d) => {
    const us = d.units.length ? d.units : [{ ket: "", jumlah: 1 }], tot = bagiRata(d.total, us.map((u) => u.jumlah)), bay = bagiRata(d.diterima, us.map((u) => u.jumlah));
    if (us.length > 1) dibagi = true;
    return us.map((u, i) => {
      const f = u.info || {}, sisa = Math.max(0, tot[i] - bay[i]); no += 1;
      return { s: [no, u.tambahan ? "" : f.nopol || (f.noRangka ? f.noRangka.slice(-7) : ""), `${f.unit && f.unit !== "-" ? f.unit : u.ket || "Jasa pengiriman"}${u.qty > 1 ? ` (${u.qty} unit)` : ""}`, d.no, ruteTeks(f.asal, f.tujuan), tot[i], bay[i], sisa, d.status === "lunas" ? "LUNAS" : "BELUM LUNAS"] };
    });
  });
  return {
    judul: "Laporan Penjualan per Pelanggan", noDok, periode, entitas: getEntity(kartu.entityId), pihak: { label: "Pelanggan", nama: kartu.nama, sub: meta.alamat },
    meta: [...metaPenjualan(kartu, r), ["No. CIF", meta.cif], ["RM", meta.rm]], filter: FILTER_STATUS[r.status], hit: r.hit, n: r.nDok,
    bagian: [{ judul: "Rincian per unit", lembar: "Rincian per unit", kolom: [NO, ...UNIT, { t: "No. Invoice", j: "teks", l: 2.7 }, { t: "Rute", j: "teks", l: 2.7 }, ...TAGIH], baris, kosong: "Tidak ada invoice pada filter ini.", total: ["", "Total", "", "", "", r.tagihan, r.dibayar, r.sisa, ""] }, riwayatInvoice(r.tampil)],
    rekap: [["Total tagihan", r.tagihan], ["Total pembayaran", r.dibayar], ["Sisa tagihan", r.sisa, { utama: true, warna: r.sisa > 0 ? "merah" : "hijau" }]],
    catatan: [...(r.pph > 0 ? [`Total tagihan sudah dikurangi PPh 23 sebesar ${rupiah(r.pph)}.`] : []), ...(r.premi > 0 ? [`Total tagihan termasuk premi asuransi ${rupiah(r.premi)}.`] : []), ...(dibagi ? ["Untuk invoice berisi beberapa unit, tagihan dan pembayaran dibagi menurut harga unit."] : [])],
    berkas: `Laporan_Penjualan_${amanBerkas(kartu.nama)}${akhiranStatus(r.status)}`,
  };
}

/* Laporan Daftar Penjualan: 1 invoice = 1 baris. */
export function modelDaftarPenjualan(kartuAll, { status = "semua", periode, pelanggan, entitas } = {}) {
  const f = susunDaftar(kartuAll, status), docs = f.grup.flatMap((g) => g.docs); let no = 0;
  const baris = f.grup.flatMap((g) => [...(f.multi ? [{ g: g.nama, k: `${g.docs.length} invoice` }] : []),
    ...g.docs.map((d) => { no += 1; return { s: [no, tgl(d.iso), d.no, d.po, d.nUnit, d.total, d.diterima, Math.max(0, d.sisa), d.status === "lunas" ? "LUNAS" : "BELUM LUNAS"] }; }),
    ...(f.multi ? [{ sub: ["", "Subtotal", "", "", jml(g.docs, (d) => d.nUnit), jml(g.docs, (d) => d.total), jml(g.docs, (d) => d.diterima), jml(g.docs, (d) => Math.max(0, d.sisa)), ""] }] : [])]);
  return {
    judul: "Laporan Daftar Penjualan", periode, entitas, pihak: { label: "Pelanggan", nama: pelanggan }, meta: [["Jumlah Unit", `${jml(docs, (d) => d.nUnit)}`], ["Jumlah Invoice", `${f.nDok}`]], filter: FILTER_STATUS[f.status], hit: f.hit, n: f.nDok,
    bagian: [{ judul: "Daftar invoice", kolom: [NO, { t: "Tanggal", j: "tgl" }, { t: "No. Invoice", j: "teks", l: 3 }, { t: "No. PO", j: "teks", l: 2.2 }, { t: "Unit", j: "pusat" }, ...TAGIH], baris, kosong: "Tidak ada invoice pada filter ini.", total: ["", "Total", "", "", jml(docs, (d) => d.nUnit), f.tagihan, f.dibayar, f.sisa, ""] }, riwayatInvoice(docs)],
    rekap: [["Total tagihan", f.tagihan], ["Total pembayaran", f.dibayar], ["Sisa tagihan", f.sisa, { utama: true, warna: f.sisa > 0 ? "merah" : "hijau" }]],
    berkas: `Daftar_Penjualan_${amanBerkas(pelanggan)}${akhiranStatus(f.status)}`,
  };
}

export function modelRekapInvoice(rows, { periode, entitas, berkas }) {
  const total = jml(rows, (r) => r.nominal);
  return { judul: "Rekap Invoice Ditagih", periode, entitas, meta: [["Jumlah Invoice", `${rows.length}`]], berkas,
    bagian: [{ judul: "Daftar invoice", kolom: [NO, { t: "Tanggal", j: "tgl" }, { t: "No. Invoice", j: "teks", l: 3 }, { t: "Pelanggan", j: "teks", l: 4 }, { t: "Keterangan", j: "teks", l: 3 }, { t: "Nominal", j: "uang" }], baris: rows.map((r, i) => ({ s: [i + 1, tgl(r.tanggal), r.no_invoice, r.customer, r.keterangan, Number(r.nominal) || 0] })), kosong: "Tidak ada invoice pada periode ini.", total: ["", "Total", "", "", "", total] }],
    rekap: [["Total ditagih", total, { utama: true }]] };
}

/* ═════════ PEMBELIAN ═════════ */
/* x = hasil hitungan buildSupplierA4 (SupplierPage); semua angka dihitung di sana, di sini hanya disusun. */
export function modelSupplier(x) {
  const banyak = new Set(x.unitRows.map((u) => u.grup)).size > 1; let no = 0, grup = null; const baris = [];
  const tutup = () => { if (grup == null || !banyak) return; const g = x.unitRows.filter((u) => u.grup === grup); baris.push({ sub: ["", "Subtotal", "", "", "", jml(g, (u) => u.total), jml(g, (u) => u.bayar), jml(g, (u) => u.sisa), ""] }); };
  x.unitRows.forEach((u) => {
    if (u.grup !== grup) { tutup(); grup = u.grup; if (banyak || x.judulGrup) baris.push({ g: grup, k: `${x.unitRows.filter((z) => z.grup === grup).length} unit` }); }
    no += 1; baris.push({ s: [no, u.nopol !== "-" ? u.nopol : u.rangka.slice(-7), u.unit, u.inv, ruteTeks(u.asal, u.tujuan), u.total, u.bayar, u.sisa, u.sisa < 0 ? "LEBIH BAYAR" : u.lunas ? "LUNAS" : "BELUM LUNAS"] });
    if (u.rinci) baris.push({ ket: u.rinci });
  });
  tutup();
  const T = [jml(x.unitRows, (u) => u.total), jml(x.unitRows, (u) => u.bayar), jml(x.unitRows, (u) => u.sisa)];
  return {
    judul: x.judul || "Ringkasan Tagihan Supplier", noDok: x.noDoc, tglCetak: x.tglIso, periode: x.periode, entitas: getEntity(), pihak: { label: x.label || "Supplier", nama: x.supplier, sub: x.ruteUtama ? `Rute utama ${x.ruteUtama}` : "" },
    meta: [["Jumlah Unit", `${x.unitRows.length}`]], filter: FILTER_STATUS[x.status] || FILTER_STATUS.semua, hit: x.hit, n: x.unitRows.length,
    bagian: [{ judul: "Rincian per unit", kolom: [NO, ...UNIT, { t: "No. Invoice", j: "teks", l: 2.5 }, { t: "Rute", j: "teks", l: 2.7 }, ...TAGIH], baris, kosong: "Tidak ada unit pada filter ini.", total: ["", "Total", "", "", "", ...T, ""] },
      bagianRiwayat(x.riwayat), ...(x.refund && x.refund.length ? [bagianRiwayat(x.refund, { judul: "Pengembalian Dana dari Supplier" })] : [])],
    rekap: [["Total tagihan", x.gHarga], ["Total pembayaran", x.gBayar], [x.gSisa < 0 ? "Lebih bayar" : "Sisa tagihan", Math.abs(x.gSisa), { utama: true, warna: x.gSisa === 0 ? "hijau" : "merah" }]],
    catatan: [...(x.gBayar !== jml(x.riwayat, (p) => p.jumlah) ? ["Riwayat pada cetak ulang ini belum memuat pembayaran dari Rekon Bank. Total pembayaran memakai angka yang tersimpan."] : x.gBayar !== T[1] ? [`Total pembayaran mengikuti riwayat transfer (${rupiah(x.gBayar)}); yang sudah tercatat per unit ${rupiah(T[1])}.`] : []), ...(x.catatan || [])],
    berkas: `Ringkasan_Supplier_${amanBerkas(x.supplier)}${akhiranStatus(x.status)}`,
  };
}

/* f = susunSelisih(...) dari selisihLaporan.js */
export function modelSelisih(f, { noDok } = {}) {
  let no = 0; const nomor = (g) => (/^\(tanpa/i.test(g.no) ? "" : g.no);
  const baris = f.grup.flatMap((g) => [{ g: nomor(g) || "Tanpa nomor", k: [g.iso ? tgl(g.iso) : "", `${g.nUnit} unit`, `dibayar ${angka(g.dibayar)}`, `sisa ${angka(g.sisa)}`, g.catatan].filter(Boolean).join(", ") },
    ...g.items.map((it) => { no += 1; return { s: [no, it.noUnit, it.unit, nomor(g), ruteTeks(it.asal, it.tujuan), it.deal, it.invoice, it.selisih, g.items.length ? (g.status === "lunas" ? "LUNAS" : "BELUM LUNAS") : "DRAFT"] }; }),
    { sub: ["", "Subtotal", "", "", "", jml(g.items, (i) => i.deal), jml(g.items, (i) => i.invoice), g.selisih, ""] }]);
  const items = f.grup.flatMap((g) => g.items);
  return {
    judul: "Laporan Selisih Harga", noDok, periode: f.periode, entitas: getEntity(), pihak: { label: "PIC Purchasing", nama: f.nama }, meta: [["Jumlah Unit", `${f.nUnit}`], ["Jumlah Tagihan", `${f.nTagihan}`]], filter: FILTER_STATUS[f.status], hit: f.hit, n: f.nTagihan,
    bagian: [{ judul: "Rincian selisih per unit", kolom: [NO, { t: "No. Unit", j: "teks", l: 2.1 }, { t: "Unit / Kendaraan", j: "teks", l: 2.6 }, { t: "No. Invoice", j: "teks", l: 2.6 }, { t: "Rute", j: "teks", l: 2.6 }, { t: "Harga Deal", j: "uang" }, { t: "Harga Invoice", j: "uang" }, { t: "Selisih", j: "uang" }, { t: "Status", j: "status" }], baris, kosong: "Tidak ada tagihan pada filter ini.", total: ["", "Total", "", "", "", jml(items, (i) => i.deal), jml(items, (i) => i.invoice), f.totalSelisih, ""] },
      bagianRiwayat(f.bayar.map((b) => ({ tgl: b.iso, ket: "Transfer selisih harga", jumlah: b.amount })))],
    rekap: [["Total selisih", f.totalSelisih], ["Total pembayaran", f.totalBayar], [f.sisa < 0 ? "Lebih bayar" : "Sisa yang harus ditransfer", Math.abs(f.sisa), { utama: true, warna: f.sisa === 0 ? "hijau" : "merah" }]],
    catatan: ["Selisih = harga invoice dikurangi harga deal per unit."], berkas: `Laporan_Selisih_Harga_${amanBerkas(f.nama)}${akhiranStatus(f.status)}`,
  };
}

/* groups = tagihan_grup yang dicetak; payments = null kalau hanya sebagian item yang dipilih (pembayaran tidak dicatat per item) */
export function modelKompensasi(rk, groups, payments, { noDok } = {}) {
  const gs = (groups || []).filter((g) => (g.items || []).length), semua = gs.flatMap((g) => g.items), nama = rk.nama || "-"; let no = 0;
  const arah = (xs, a) => jml(xs.filter((i) => i.arah === a), (i) => i.nilai), K = arah(semua, "kita_ke_mereka"), S = arah(semua, "mereka_ke_kita");
  const pays = (payments || []).slice().sort((a, b) => String(a.tanggal || "").localeCompare(String(b.tanggal || "")));
  const dK = jml(pays.filter((p) => p.arah === "kita_bayar_mereka"), (p) => p.jumlah), dS = jml(pays.filter((p) => p.arah === "mereka_bayar_kita"), (p) => p.jumlah), sisa = K - dK - (S - dS);
  const baris = gs.flatMap((g) => { const n = g.no_invoice || "Tanpa nomor";
    return [{ g: n, k: [`${g.items.length} unit`, g.catatan].filter(Boolean).join(", ") }, ...g.items.map((it) => { no += 1; return { s: [no, it.no_unit, it.vehicle_type || (g.legacy ? "" : it.keterangan) || "Rincian kompensasi", g.no_invoice, ruteTeks(it.asal_kota, it.tujuan_kota), it.catatan, it.arah === "kita_ke_mereka" ? Number(it.nilai) || 0 : "", it.arah === "mereka_ke_kita" ? Number(it.nilai) || 0 : ""] }; }),
      { sub: ["", "Subtotal", "", "", "", "", arah(g.items, "kita_ke_mereka"), arah(g.items, "mereka_ke_kita")] }]; });
  const riw = bagianRiwayat(pays.map((p) => ({ tgl: p.tanggal, ket: p.arah === "kita_bayar_mereka" ? `Alyssa membayar ${nama}` : `${nama} membayar Alyssa`, ref: p.catatan, jumlah: Number(p.jumlah) || 0, status: p.arah === "kita_bayar_mereka" ? "DIBAYAR" : "DITERIMA" })), { kolomRef: "Catatan" });
  riw.total = null;                                                                   // dua arah pembayaran: dijumlahkan terpisah di rekap
  return {
    judul: "Laporan Kompensasi", noDok, entitas: getEntity(), pihak: { label: "Supplier", nama }, meta: [["Jumlah Unit", `${semua.length}`], ["Jumlah Tagihan", `${gs.length}`]], n: semua.length,
    bagian: [{ judul: "Rincian kompensasi per unit", kolom: [NO, { t: "No. Unit", j: "teks", l: 2 }, { t: "Unit / Kendaraan", j: "teks", l: 2.7 }, { t: "No. Invoice", j: "teks", l: 2.4 }, { t: "Rute", j: "teks", l: 2.4 }, { t: "Catatan", j: "teks", l: 2 }, { t: "Alyssa ke Supplier", j: "uang" }, { t: "Supplier ke Alyssa", j: "uang" }], baris, kosong: "Belum ada kompensasi.", total: ["", "Total", "", "", "", "", K, S] }, ...(payments ? [riw] : [])],
    rekap: [["Kewajiban Alyssa", K], [`Kewajiban ${nama}`, S], ...(payments ? [["Sudah dibayar Alyssa", dK], [`Sudah dibayar ${nama}`, dS]] : []), [sisa === 0 ? "Impas" : sisa > 0 ? `Sisa, Alyssa bayar ke ${nama}` : `Sisa, ${nama} bayar ke Alyssa`, Math.abs(sisa), { utama: true, warna: sisa === 0 ? "hijau" : "merah" }]],
    catatan: payments ? [] : ["Hanya item yang dipilih. Pembayaran dicatat untuk seluruh kompensasi, jadi tidak ditampilkan di sini."], berkas: `Laporan_Kompensasi_${amanBerkas(nama)}`,
  };
}

export const STATUS_INSENTIF = [["semua", "Semua"], ["menunggu", "Menunggu"], ["dibayar", "Dibayar"], ["ditolak", "Ditolak"]];
export function modelInsentif(items, { status = "semua", dari = "", sampai = "", cari = "" } = {}) {
  const dalam = (items || []).filter((i) => (!dari || (i.date || "") >= dari) && (!sampai || (i.date || "") <= sampai)), hit = Object.fromEntries(STATUS_INSENTIF.map(([k]) => [k, k === "semua" ? dalam.length : dalam.filter((i) => i.status === k).length]));
  const xs = (status === "semua" ? dalam : dalam.filter((i) => i.status === status)).slice().sort((a, b) => `${a.driver_nama || ""}${a.date || ""}`.localeCompare(`${b.driver_nama || ""}${b.date || ""}`));
  const drv = [...new Set(xs.map((i) => i.driver_nama || "Tanpa nama"))]; let no = 0;
  const baris = drv.flatMap((d) => { const g = xs.filter((i) => (i.driver_nama || "Tanpa nama") === d); return [{ g: d, k: `${g.length} checkpoint` }, ...g.map((i) => { no += 1; return { s: [no, tgl(i.date), i.nopol, i.trip_id, i.status_cp, i.alamat, Number(i.amount) || 0, String(i.status || "").toUpperCase()] }; }), ...(drv.length > 1 ? [{ sub: ["", "Subtotal", "", "", "", "", jml(g, (i) => i.amount), ""] }] : [])]; });
  const by = (s) => xs.filter((i) => i.status === s), paid = by("dibayar").sort((a, b) => String(a.paid_at || "").localeCompare(String(b.paid_at || "")));
  const sah = jml(xs, (i) => i.amount) - jml(by("ditolak"), (i) => i.amount), bayar = jml(paid, (i) => i.amount);
  return {
    judul: "Laporan Insentif Driver", periode: rentang(dari, sampai), entitas: getEntity(), pihak: cari ? { label: "Pencarian", nama: cari } : null, meta: [["Jumlah Driver", `${drv.length}`], ["Jumlah Checkpoint", `${xs.length}`]], filter: (STATUS_INSENTIF.find(([k]) => k === status) || [])[1], hit, n: xs.length,
    bagian: [{ judul: "Rincian insentif", kolom: [NO, { t: "Tanggal", j: "tgl" }, { t: "No. Polisi", j: "teks", l: 2 }, { t: "No. Trip", j: "teks", l: 2.2 }, { t: "Checkpoint", j: "teks", l: 2.2 }, { t: "Lokasi", j: "teks", l: 4 }, { t: "Insentif", j: "uang" }, { t: "Status", j: "status" }], baris, kosong: "Tidak ada insentif pada filter ini.", total: ["", "Total", "", "", "", "", jml(xs, (i) => i.amount), ""] },
      bagianRiwayat(paid.map((i) => ({ tgl: i.paid_at, ket: `${i.driver_nama || "Tanpa nama"}${i.catatan ? `, ${i.catatan}` : ""}`, ref: i.trip_id, jumlah: Number(i.amount) || 0, status: "DIBAYAR" })), { kolomRef: "No. Trip" })],
    rekap: [["Total insentif (tidak termasuk ditolak)", sah], ["Total pembayaran", bayar], ["Sisa belum dibayar", sah - bayar, { utama: true, warna: sah - bayar > 0 ? "merah" : "hijau" }]], berkas: `Insentif_Driver${status === "semua" ? "" : `_${amanBerkas(status)}`}`,
  };
}

/* Riwayat pembayaran ke semua supplier: 1 pembayaran = 1 baris */
export function modelBayarSupplier(items, { dari = "", sampai = "", cari = "" } = {}) {
  const xs = (items || []).filter((i) => (!dari || (i.tanggal || "") >= dari) && (!sampai || (i.tanggal || "") <= sampai)).slice().sort((a, b) => `${a.supplier_nama}${a.tanggal || ""}`.localeCompare(`${b.supplier_nama}${b.tanggal || ""}`));
  const sup = [...new Set(xs.map((i) => i.supplier_nama || "-"))]; let no = 0;
  const baris = sup.flatMap((n) => { const g = xs.filter((i) => (i.supplier_nama || "-") === n); return [{ g: n, k: `${g.length} pembayaran` }, ...g.map((i) => { no += 1; return { s: [no, tgl(i.tanggal), i.nopol, i.rute, i.kategori, i.metode, i.catatan, Number(i.amount) || 0, "DIBAYAR"] }; }), ...(sup.length > 1 ? [{ sub: ["", "Subtotal", "", "", "", "", "", jml(g, (i) => i.amount), ""] }] : [])]; }), T = jml(xs, (i) => i.amount);
  return { judul: "Laporan Pembayaran Supplier", periode: rentang(dari, sampai), entitas: getEntity(), pihak: cari ? { label: "Pencarian", nama: cari } : null, meta: [["Jumlah Supplier", `${sup.length}`], ["Jumlah Pembayaran", `${xs.length}`]], n: xs.length,
    bagian: [{ judul: "Riwayat Pembayaran", kolom: [NO, { t: "Tanggal", j: "tgl" }, { t: "No. Polisi", j: "teks", l: 2 }, { t: "Rute", j: "teks", l: 3 }, { t: "Jenis Biaya", j: "teks", l: 2 }, { t: "Metode", j: "teks", l: 1.6 }, { t: "Catatan", j: "teks", l: 2.6 }, { t: "Nominal", j: "uang" }, { t: "Status", j: "status" }], baris, kosong: "Tidak ada pembayaran pada periode ini.", total: ["", "Total", "", "", "", "", "", T, ""] }],
    rekap: [["Total pembayaran", T, { utama: true }]], catatan: ["Pembayaran yang dicatat manual per unit. Alokasi dari Rekon Bank ada di Ringkasan Supplier masing-masing."], berkas: "Pembayaran_Supplier" };
}

/* Rekap Pembelian: dikelompokkan per nomor pembelian, 1 unit = 1 baris. items = jawaban /admin/pembelian */
export function modelPembelian(items, { status = "semua", dari = "", sampai = "" } = {}) {
  const hit = { semua: items.length, belum: items.filter((x) => x.status !== "lunas").length, lunas: items.filter((x) => x.status === "lunas").length };
  const xs = (status === "semua" ? items : items.filter((x) => (x.status === "lunas") === (status === "lunas"))).slice().sort((a, b) => `${a.supplier_nama}${a.tanggal}${a.no_faktur}`.localeCompare(`${b.supplier_nama}${b.tanggal}${b.no_faktur}`));
  const sup = [...new Set(xs.map((x) => x.supplier_nama))], satu = sup.length === 1; let no = 0;
  const baris = xs.flatMap((x) => [{ g: [x.no_faktur || `Belum bernomor (${x.nama})`, satu ? "" : x.supplier_nama, tgl(x.tanggal), x.no_invoice_supplier ? `invoice ${x.no_invoice_supplier}` : ""].filter(Boolean).join(", "), k: `${x.units.length} unit` },
    ...x.units.map((u) => { no += 1; return { s: [no, u.nopol, [u.vehicle_type, u.catatan].filter(Boolean).join(", "), u.no_rangka, ruteTeks(u.asal_kota, u.tujuan_kota), u.total, u.dibayar, u.sisa, u.total > 0 && u.sisa <= 0 ? "LUNAS" : u.dibayar > 0 ? "SEBAGIAN" : "BELUM LUNAS"] }; }),
    ...(xs.length > 1 ? [{ sub: ["", "Subtotal", "", "", "", x.total, x.dibayar, x.sisa, ""] }] : [])]);
  const T = jml(xs, (x) => x.total), B = jml(xs, (x) => x.dibayar), S = jml(xs, (x) => x.sisa);
  return { judul: "Rekap Pembelian", periode: rentang(dari, sampai), entitas: getEntity(), pihak: satu ? { label: "Supplier", nama: sup[0] } : null, meta: [["Jumlah Nomor", `${xs.length}`], ["Jumlah Unit", `${no}`]], filter: FILTER_STATUS[status], hit, n: xs.length,
    bagian: [{ judul: "Rincian per nomor pembelian", kolom: [NO, ...UNIT, { t: "No. Rangka", j: "teks", l: 2.7 }, { t: "Rute", j: "teks", l: 3 }, ...TAGIH], baris, total: ["", "Total", "", "", "", T, B, S, ""], kosong: "Tidak ada pembelian." }],
    rekap: [["Total pembelian", T], ["Sudah dibayar", B], ["Sisa", S, { utama: true, warna: S > 0 ? "merah" : "hijau" }]], berkas: `Rekap_Pembelian${satu ? `_${amanBerkas(sup[0])}` : ""}${akhiranStatus(status)}` };
}

/* Rekap supplier per supplier atau per bulan. items = jawaban /admin/pembelian yang sudah disaring periode. Status "lunas" dihitung per nomor,
   sama dengan tab Pembayaran. ringkasan dan jml dipakai juga oleh tabel di layar, jadi layar dan cetakan pasti sama. */
export function modelRekapSupplier(items, { status = "semua", dari = "", sampai = "", per = "supplier" } = {}) {
  const lunas = (x) => x.status === "lunas", hit = { semua: items.length, belum: items.filter((x) => !lunas(x)).length, lunas: items.filter(lunas).length };
  const xs = status === "semua" ? items : items.filter((x) => lunas(x) === (status === "lunas")), m = new Map(), bln = per === "bulan";
  xs.forEach((x) => {
    const k = bln ? String(x.tanggal || "").slice(0, 7) : x.supplier_id;
    if (!m.has(k)) m.set(k, { k, id: bln ? "" : x.supplier_id, nama: bln ? (k ? new Date(`${k}-01T00:00:00Z`).toLocaleDateString("id-ID", { month: "long", year: "numeric", timeZone: "UTC" }) : "Tanpa tanggal") : x.supplier_nama, nomor: 0, unit: 0, total: 0, dibayar: 0, sisa: 0 });
    const r = m.get(k); r.nomor += 1; r.unit += x.units.length; r.total += x.total; r.dibayar += x.dibayar; r.sisa += x.sisa;
  });
  const ringkasan = [...m.values()].sort((a, b) => (bln ? b.k.localeCompare(a.k) : b.sisa - a.sisa || b.total - a.total || a.nama.localeCompare(b.nama)));
  const J = Object.fromEntries(["nomor", "unit", "total", "dibayar", "sisa"].map((f) => [f, jml(ringkasan, (r) => r[f])])), satu = !bln && ringkasan.length === 1;
  return { judul: "Rekap Supplier", periode: rentang(dari, sampai), entitas: getEntity(), pihak: satu ? { label: "Supplier", nama: ringkasan[0].nama } : null, meta: [[bln ? "Jumlah Bulan" : "Jumlah Supplier", `${ringkasan.length}`], ["Jumlah Unit", `${J.unit}`]], filter: FILTER_STATUS[status], hit, n: ringkasan.length, ringkasan, jml: J,
    bagian: [{ judul: bln ? "Ringkasan per bulan" : "Ringkasan per supplier", kolom: [NO, { t: bln ? "Bulan" : "Supplier", j: "teks", l: 5 }, { t: "Nomor", j: "pusat" }, { t: "Unit", j: "pusat" }, { t: "Total Tagihan", j: "uang" }, { t: "Sudah Dibayar", j: "uang" }, { t: "Sisa Hutang", j: "uang" }, { t: "Status", j: "status" }],
      baris: ringkasan.map((r, i) => ({ s: [i + 1, r.nama, r.nomor, r.unit, r.total, r.dibayar, r.sisa, r.total > 0 && r.sisa <= 0 ? "LUNAS" : r.dibayar > 0 ? "SEBAGIAN" : "BELUM LUNAS"] })), total: ["", "Total", J.nomor, J.unit, J.total, J.dibayar, J.sisa, ""], kosong: "Tidak ada tagihan." }],
    rekap: [["Total tagihan", J.total], ["Sudah dibayar", J.dibayar], ["Sisa hutang", J.sisa, { utama: true, warna: J.sisa > 0 ? "merah" : "hijau" }]], berkas: `Rekap_Supplier${bln ? "_Per_Bulan" : satu ? `_${amanBerkas(ringkasan[0].nama)}` : ""}${akhiranStatus(status)}` };
}

/* Buku Besar: laba rugi ringkas + saldo tiap akun. d = jawaban /admin/kas/buku-besar; tampil = tanda saldo yang sama dengan layar. */
export function modelBukuBesar(d, tampil) {
  const R = d.ringkas, kel = Object.fromEntries(d.kelompok), urut = d.kelompok.flatMap(([g]) => d.akun.filter((a) => a.kelompok === g)), baris = urut.map((a, i) => ({ s: [i + 1, kel[a.kelompok], a.nama, tampil(a, a.awal), a.debit, a.kredit, tampil(a, a.akhir)] }));
  return { judul: "Buku Besar", periode: rentang(d.dari, d.sampai), entitas: getEntity(), pihak: null, meta: [["Mulai Buku", tgl(d.mulai)], ["Jumlah Akun", `${d.akun.length}`]], n: d.akun.length,
    bagian: [{ judul: "Untung per produk", kolom: [NO, { t: "Produk", j: "teks", l: 5 }, { t: "Pendapatan", j: "uang" }, { t: "HPP", j: "uang" }, { t: "Untung", j: "uang" }], baris: d.produk.map((p, i) => ({ s: [i + 1, p.nama, p.pendapatan, p.hpp, p.untung] })), total: ["", "Total", R.pendapatan, jml(d.produk, (p) => p.hpp), jml(d.produk, (p) => p.untung)], kosong: "Belum ada penjualan." },
      { judul: "Saldo per akun", kolom: [NO, { t: "Kelompok", j: "teks", l: 2.2 }, { t: "Akun", j: "teks", l: 4 }, { t: "Saldo Awal", j: "uang" }, { t: "Debit", j: "uang" }, { t: "Kredit", j: "uang" }, { t: "Saldo Akhir", j: "uang" }], baris, total: ["", "", "Total", "", d.debit, d.kredit, ""], kosong: "Belum ada transaksi." }],
    rekap: [["Pendapatan", R.pendapatan], ["HPP", R.hpp], ["Biaya", R.biaya], ["Beban investor", R.investor], [R.laba_bersih < 0 ? "Rugi bersih" : "Laba bersih", R.laba_bersih, { utama: true, warna: R.laba_bersih < 0 ? "merah" : "hijau" }]],
    catatan: ["Dokumen internal. Jangan dikirim ke pelanggan atau supplier."], berkas: "Buku_Besar" };
}

/* kol: [{ key, lbl }] kolom harga. internal = memuat HPP dan semua segmen; jangan dikirim ke pelanggan. */
export function modelHarga(rows, { judul, kol, internal, pelanggan }) {
  return { judul, entitas: getEntity(), pihak: pelanggan ? { label: "Pelanggan", nama: pelanggan } : null, meta: [["Jumlah Rute", `${rows.length}`]], n: rows.length,
    bagian: [{ judul: "Daftar harga", kolom: [NO, { t: "Asal", j: "teks", l: 2 }, { t: "Tujuan", j: "teks", l: 2 }, { t: "Tipe Kendaraan", j: "teks", l: 2.4 }, { t: "TOP", j: "teks", l: 1.4 }, ...(internal ? [{ t: "HPP", j: "uang" }] : []), ...kol.map((k) => ({ t: k.lbl, j: "uang" })), { t: "Catatan", j: "teks", l: internal ? 2.8 : 3.4 }], kosong: "Belum ada rute.",
      baris: rows.map((r, i) => ({ s: [i + 1, r.asal, r.tujuan, r.tipe, r.top, ...(internal ? [Number(r.hpp) || 0] : []), ...kol.map((k) => Number(r[k.key]) || 0), [r.catatan, r.risiko === "Rawan" ? "Rute rawan" : "", !r.asuransi && !internal ? "Belum termasuk asuransi" : ""].filter(Boolean).join(", ")] })) }],
    catatan: [internal ? "Dokumen internal. Jangan dikirim ke pelanggan." : "Harga dapat berubah mengikuti kondisi lapangan."], berkas: internal ? "Rekap_Harga_Internal" : `Daftar_Harga${pelanggan ? `_${amanBerkas(pelanggan)}` : ""}` };
}

/* ═════════ BIAYA / BEBAN ═════════ */
export function modelBiaya(items, { dari = "", sampai = "", kategori = "", entityId = "all", namaEntitas = (x) => x } = {}) {
  const xs = (items || []).slice().sort((a, b) => String(a.tanggal || "").localeCompare(String(b.tanggal || ""))), T = jml(xs, (e) => e.nominal), kat = {};
  xs.forEach((e) => { const k = e.kategori || "-"; kat[k] = kat[k] || { n: 0, v: 0 }; kat[k].n += 1; kat[k].v += Number(e.nominal) || 0; });
  const ks = Object.entries(kat).sort((a, b) => b[1].v - a[1].v);
  return { judul: "Laporan Biaya / Beban", periode: rentang(dari, sampai), entitas: getEntity(entityId), meta: [["Jumlah Transaksi", `${xs.length}`], ["Entitas", entityId === "all" ? "Semua" : namaEntitas(entityId)]], filter: kategori || "Semua kategori", n: xs.length,
    bagian: [{ judul: "Rincian biaya", kolom: [NO, { t: "Tanggal", j: "tgl" }, { t: "Kategori", j: "teks", l: 2.6 }, { t: "Deskripsi", j: "teks", l: 3.6 }, { t: "Entitas", j: "teks", l: 2.4 }, { t: "Metode", j: "teks", l: 1.5 }, { t: "Referensi", j: "teks", l: 2 }, { t: "Nominal", j: "uang" }], baris: xs.map((e, i) => ({ s: [i + 1, tgl(e.tanggal), e.kategori, e.deskripsi, namaEntitas(e.entity_id), e.metode, e.referensi, Number(e.nominal) || 0] })), kosong: "Tidak ada biaya pada filter ini.", total: ["", "Total", "", "", "", "", "", T] },
      { judul: "Rekap per kategori", kolom: [NO, { t: "Kategori", j: "teks", l: 5 }, { t: "Transaksi", j: "pusat" }, { t: "Nominal", j: "uang" }], baris: ks.map(([k, o], i) => ({ s: [i + 1, k, o.n, o.v] })), total: ["", "Total", xs.length, T] }],
    rekap: [["Total biaya", T, { utama: true }]], berkas: `Laporan_Biaya${kategori ? `_${amanBerkas(kategori)}` : ""}` };
}

