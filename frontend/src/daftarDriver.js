/* Daftar Driver per unit: NO | NAMA DRIVER | ASAL | TUJUAN | KET. | TIPE UNIT | NO POL.
   Fungsi murni: nama driver diambil dari data yang SUDAH ada (daftar driver rombongan di leg, driver leg, driver PO). */

const key = (s) => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");

/* Nama driver untuk 1 unit: baris rombongan di leg yang unit-nya sama (nopol / no rangka) > driver leg > driver PO. */
export function namaDriverUnit(order, unit) {
  const legs = Array.isArray(order && order.legs) ? order.legs : [];
  const ids = [key(unit && unit.nopol), key(unit && unit.no_rangka)].filter(Boolean);
  for (const l of legs) {
    for (const d of (l && l.drivers) || []) {
      const u = key(d && d.unit);
      const nm = String((d && d.driver) || "").trim();
      if (nm && u && ids.some((x) => x === u || (x.length >= 6 && u.includes(x)))) return nm.toUpperCase();
    }
  }
  for (const l of legs) {
    const nm = String((l && l.driver) || "").trim();
    if (nm) return nm.toUpperCase();
  }
  const po = String((order && order.nama_driver) || "").trim();
  if (po) return po.toUpperCase();
  // Chip DRIVER di kartu PO memakai driver_id; di banyak PO isinya sudah berupa nama (bukan kode master DRV-xxxx).
  const did = String((order && order.driver_id) || "").trim();
  return did && !/^DRV-[A-Z0-9]+$/i.test(did) ? did.toUpperCase() : "";
}

/* No HP yang sudah diisi langsung di Rute Leg (baris rombongan atau driver leg) untuk driver unit ini. */
export function hpDariLeg(order, unit) {
  const legs = Array.isArray(order && order.legs) ? order.legs : [];
  const ids = [key(unit && unit.nopol), key(unit && unit.no_rangka)].filter(Boolean);
  for (const l of legs) {
    for (const d of (l && l.drivers) || []) {
      const u = key(d && d.unit);
      const hp = String((d && d.hp) || "").trim();
      if (hp && u && ids.some((x) => x === u || (x.length >= 6 && u.includes(x)))) return hp;
    }
  }
  for (const l of legs) { const hp = String((l && l.driver_hp) || "").trim(); if (hp) return hp; }
  return "";
}

/* Cocokkan nama driver dengan daftar nomor: persis dulu; kalau tidak ada, satu-satunya nama yang memuat / dimuat nama itu
   (mis. "KATIM" di PO vs "KATIM KARTIMAN" di data Driver). Kalau ada lebih dari satu kandidat, tidak ditebak. */
export function hpDariNama(hpMap, nama) {
  const k = kunciNamaDriver(nama);
  if (!k) return "";
  if (hpMap[k]) return hpMap[k];
  if (k.length < 4) return "";
  const cocok = Object.keys(hpMap).filter((x) => x.includes(k) || (x.length >= 4 && k.includes(x)));
  const nomor = [...new Set(cocok.map((x) => hpMap[x]))];
  return nomor.length === 1 ? nomor[0] : "";
}

/* cart = [{order_id, asal_kota, tujuan_kota, unit}], orders = daftar PO. -> baris tabel. */
/* extra = { hp: {kunci-nama: no_hp}, lowbed: {kunci-unit: nopol lowbed/self loader} } (keduanya opsional). */
export const kunciNamaDriver = (s) => String(s || "").trim().replace(/\s+/g, " ").toLowerCase();
export const kunciUnitLowbed = (u) => key((u && (u.nopol || u.no_rangka)) || "");

export function daftarDriverRows(cart, orders, extra = {}) {
  const hpMap = (extra && extra.hp) || {};
  const lbMap = (extra && extra.lowbed) || {};
  const byId = new Map((orders || []).map((o) => [o.order_id, o]));
  return (cart || []).filter(Boolean).map((c, i) => {
    const o = byId.get(c.order_id) || {};
    const u = c.unit || {};
    return {
      no: i + 1,
      driver: namaDriverUnit(o, u),
      hp: hpDariLeg(o, u) || hpDariNama(hpMap, namaDriverUnit(o, u)),
      asal: c.asal_kota || o.asal_kota || "",
      tujuan: u.tujuan || c.tujuan_kota || o.tujuan_kota || "",
      ket: "",
      tipe: `${u.vehicle_type || ""}${u.tipe_model ? " " + u.tipe_model : ""}`.trim(),
      nopol: u.nopol || u.no_rangka || "",
      lowbed: String(lbMap[kunciUnitLowbed(u)] || "").trim().toUpperCase(),
      unitKey: kunciUnitLowbed(u),
    };
  });
}

export const KOLOM_DRIVER = ["NO", "NAMA DRIVER", "NO HP", "ASAL", "TUJUAN", "KET.", "TIPE UNIT", "NO POL", "NO POL TRUCK"];

export function daftarDriverCsv(rows) {
  const q = (v) => { const s = String(v == null ? "" : v); return /[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return [KOLOM_DRIVER.join(";"), ...(rows || []).map((r) => [r.no, r.driver, r.hp, r.asal, r.tujuan, r.ket, r.tipe, r.nopol, r.lowbed].map(q).join(";"))].join("\r\n");
}
