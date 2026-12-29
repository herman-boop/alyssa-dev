/* Isi dokumen BASTK. Dipakai bersama oleh halaman / PDF (BASTKPage.jsx) dan Word (bastkOffice.js) supaya keduanya selalu sama. Field kosong = "-". */
import { DAMAGE_CODES, getVehicleViews } from "@/VehicleSketches";

export const KELENGKAPAN = [["kunci_utama", "Kunci utama"], ["kunci_cadangan", "Kunci cadangan"], ["stnk", "STNK"], ["ban_cadangan", "Ban cadangan"], ["dongkrak", "Dongkrak"]];
export const SYARAT = ["Risiko kerusakan atau kehilangan tanpa asuransi ditanggung pemilik.", "Barang konsumen di dalam kendaraan bukan tanggung jawab logistik.", "Barang terlarang menjadi tanggung jawab penuh pemilik kendaraan.", "Dilarang keras menitipkan barang ilegal di dalam unit."];
export const KAKI = "Dokumen ini sah sebagai bukti serah terima kendaraan. \u2022 PT. Alyssa Auto Logistik \u2022 0818 631 135";
const RESMI = "https://alyssaautologistiks.up.railway.app";
const isi = (v) => String(v == null ? "" : v).trim() || "-";
export const kodeCetak = (c) => (c === "RSK" ? "R" : c);
export const infoKode = (c) => DAMAGE_CODES.find((k) => k.code === c) || DAMAGE_CODES[0];
export const tintaTanda = (c) => (["B", "CL", "L"].includes(c) ? "#111a28" : "#ffffff");

/* QR selalu ke alamat resmi: alamat lokal / uji coba tidak pernah tercetak. */
export function urlLacak(tripId, asal) {
  let dasar = RESMI;
  try { const u = new URL(asal); if (u.protocol === "https:" && (/(^|\.)alyssalogistik\.co\.id$/.test(u.hostname) || /^alyssa[a-z0-9-]*\.up\.railway\.app$/.test(u.hostname))) dasar = u.origin; } catch (_) { /* pakai alamat resmi */ }
  return `${dasar}/?track=${encodeURIComponent(tripId || "")}`;
}

/* Tebakan bagian dari letak tanda di sketsa, mis. "Sisi kiri, depan". Kosong kalau sketsanya tidak punya peta tampak. */
export function bagianOtomatis(type, m) {
  const t = getVehicleViews(type).find((v) => m.x >= v.dari - 0.6 && m.x <= v.sampai + 0.6); if (!t) return "";
  const nama = t.nama.charAt(0) + t.nama.slice(1).toLowerCase(); if (!t.hadap) return nama;
  const f = (m.x - t.dari) / (t.sampai - t.dari), d = t.hadap === "kiri" ? f : 1 - f;
  return `${nama}, ${d < 0.34 ? "depan" : d > 0.66 ? "belakang" : "tengah"}`;
}

export function modelBastk({ data, customer, vehicleType, marks, kelengkapan, catatan, bastkNo, tanggal, hpAsal, hpTujuan, asal }) {
  const km = String(customer.km || "").trim(), tipe = isi(vehicleType || data.tipe_kendaraan), ada = new Set(marks.map((m) => m.code));
  return {
    no: bastkNo, tanggal, trip: isi(data.trip_id), nopol: isi(data.nopol), tipe,
    rute: isi(data.route).replace(/\s+(?:-|–|—|->|→)\s+/g, " \u2192 "),
    spek: [["No. Rangka", isi(data.no_rangka)], ["Warna", isi(customer.warna)], ["Tahun", isi(customer.tahun)], ["Kilometer", /^[\d.,]+$/.test(km) ? `${km} km` : isi(km)], ["Kondisi", isi(customer.kondisi)], ["PIC", isi(customer.pic)]],
    pihak: [["PIHAK PENYERAH", isi(customer.penyerah_nama), isi(customer.penyerah_alamat), hpAsal], ["PIHAK PENERIMA", isi(customer.penerima_nama), isi(customer.penerima_alamat), hpTujuan]],
    legenda: DAMAGE_CODES.filter((c) => ["RSK", "B", "P"].includes(c.code) || ada.has(c.code)).map((c) => ({ warna: c.color, teks: `${c.label} (${kodeCetak(c.code)})` })),
    temuan: marks.map((m, i) => ({ id: m.id, no: i + 1, kode: m.code, warna: infoKode(m.code).color, baru: m.fase === "tujuan", x: m.x, y: m.y, bagian: isi(m.bagian || bagianOtomatis(vehicleType, m)), jenis: infoKode(m.code).label,
      ket: [String(m.note || "").trim(), m.fase === "tujuan" ? "Ditemukan saat tiba." : ""].filter(Boolean).join(" ") || "-" })),
    lengkap: KELENGKAPAN.map(([k, l]) => [l, kelengkapan.includes(k)]), catatan: isi(catatan), url: urlLacak(data.trip_id, asal),
    ttd: [["Penyerah", isi(customer.penyerah_nama)], ["Driver / Ekspedisi", isi(data.nama_driver || data.driver_id)], ["Penerima", isi(customer.penerima_nama || customer.nama)]],
  };
}
