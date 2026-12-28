/* Laporan Selisih Harga & Rekap Pembayaran (per PIC Purchasing, mis. "PT. SAMLOG"): hitungannya; tampilannya di modelLaporan.js + dokumen.js.
   Murni baca data PIC yang sudah tersimpan (tagihan -> unit -> selisih, dan pembayaran); tidak mengubah data apa pun.
   Satu sumber data (`susunSelisih`) dipakai kartu, PDF, cetak, dan Excel, jadi semuanya selalu sama dan selalu mengikuti
   filter yang aktif: status (Semua / Belum Lunas / Lunas) dan periode (dari - sampai tanggal tagihan).
   Status lunas dihitung dari data nyata (total selisih - total pembayaran per tagihan), sama dengan rumus backend. */
import { selisihPayments } from "./selisihReport";

export const STATUS_URUT_SEL = ["semua", "belum", "lunas"];

const n0 = (v) => Math.round(Number(v) || 0);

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

