// 20 Vehicle Side-View Sketches — minimal line-art, gold + navy.
// Each sketch uses viewBox "0 0 400 200" and stroke="currentColor" so it inherits color.
import React, { useState, useEffect, useMemo, useCallback } from "react";
import axios from "axios";

const VT_BACKEND_URL = process.env.REACT_APP_BACKEND_URL || "";
const VT_API = `${VT_BACKEND_URL}/api`;

const baseProps = {
  viewBox: "0 0 400 200",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2,
  strokeLinecap: "round",
  strokeLinejoin: "round",
};

function Wheel({ cx, cy = 165, r = 18 }) {
  return (
    <g>
      <circle cx={cx} cy={cy} r={r} />
      <circle cx={cx} cy={cy} r={r * 0.45} />
      <circle cx={cx} cy={cy} r={2} fill="currentColor" />
    </g>
  );
}

// ---------- 1. Sedan ----------
export function SketchSedan(p) {
  return (
    <svg {...baseProps} {...p}>
      <path d="M40 165 L60 130 L130 100 Q200 88 270 100 L340 130 L360 165 Z" />
      <path d="M120 100 L155 60 L240 60 L270 100" />
      <line x1="195" y1="60" x2="195" y2="100" />
      <Wheel cx={110} /><Wheel cx={300} />
    </svg>
  );
}

// ---------- 2. MPV ----------
export function SketchMPV(p) {
  return (
    <svg {...baseProps} {...p}>
      <path d="M40 165 L50 120 L70 70 L320 70 L350 110 L360 165 Z" />
      <line x1="100" y1="70" x2="100" y2="165" />
      <line x1="180" y1="70" x2="180" y2="165" />
      <line x1="260" y1="70" x2="260" y2="165" />
      <Wheel cx={110} /><Wheel cx={310} />
    </svg>
  );
}

// ---------- 3. SUV ----------
export function SketchSUV(p) {
  return (
    <svg {...baseProps} {...p}>
      <path d="M30 160 L50 120 L80 75 L320 75 L350 105 L370 160 Z" />
      <path d="M120 75 L150 50 L260 50 L290 75" />
      <line x1="205" y1="50" x2="205" y2="75" />
      <Wheel cx={110} r={22} /><Wheel cx={310} r={22} />
    </svg>
  );
}

// ---------- 4. Pickup ----------
export function SketchPickup(p) {
  return (
    <svg {...baseProps} {...p}>
      <path d="M30 165 L40 120 L70 70 L180 70 L195 120 L370 120 L370 165 Z" />
      <path d="M85 70 L110 50 L165 50 L180 70" />
      <line x1="195" y1="120" x2="195" y2="165" />
      <Wheel cx={110} /><Wheel cx={320} />
    </svg>
  );
}

// ---------- 5. Double Cabin ----------
export function SketchDoubleCabin(p) {
  return (
    <svg {...baseProps} {...p}>
      <path d="M30 165 L40 120 L70 70 L240 70 L255 120 L370 120 L370 165 Z" />
      <path d="M85 70 L115 50 L220 50 L240 70" />
      <line x1="162" y1="50" x2="162" y2="120" />
      <line x1="255" y1="120" x2="255" y2="165" />
      <Wheel cx={110} /><Wheel cx={320} />
    </svg>
  );
}

// ---------- 6. CDD (Colt Diesel Double) ----------
export function SketchCDD(p) {
  return (
    <svg {...baseProps} {...p}>
      <path d="M30 165 L40 110 L100 110 L100 60 L160 60 L160 110 L370 110 L370 165 Z" />
      <line x1="100" y1="110" x2="100" y2="165" />
      <line x1="160" y1="110" x2="160" y2="165" />
      <rect x="170" y="80" width="180" height="30" />
      <Wheel cx={70} /><Wheel cx={250} /><Wheel cx={300} />
    </svg>
  );
}

// ---------- 7. Truck Box ----------
export function SketchTruckBox(p) {
  return (
    <svg {...baseProps} {...p}>
      <path d="M30 165 L40 110 L90 110 L90 65 L150 65 L150 110 L150 165 Z" />
      <rect x="150" y="55" width="220" height="110" />
      <line x1="200" y1="55" x2="200" y2="165" />
      <line x1="280" y1="55" x2="280" y2="165" />
      <Wheel cx={65} /><Wheel cx={210} /><Wheel cx={330} />
    </svg>
  );
}

// ---------- 8. Dump Truck ----------
export function SketchDumpTruck(p) {
  return (
    <svg {...baseProps} {...p}>
      <path d="M30 165 L40 110 L90 110 L90 65 L150 65 L150 110 L150 165 Z" />
      <polygon points="155,110 370,110 370,55 200,55 155,90" />
      <Wheel cx={65} /><Wheel cx={220} /><Wheel cx={320} />
    </svg>
  );
}

// ---------- 9. Tangki ----------
export function SketchTangki(p) {
  return (
    <svg {...baseProps} {...p}>
      <path d="M30 165 L40 110 L90 110 L90 65 L150 65 L150 110 L150 165 Z" />
      <ellipse cx="270" cy="110" rx="120" ry="40" />
      <line x1="220" y1="78" x2="220" y2="142" />
      <line x1="270" y1="70" x2="270" y2="150" />
      <line x1="320" y1="78" x2="320" y2="142" />
      <Wheel cx={65} /><Wheel cx={230} /><Wheel cx={310} />
    </svg>
  );
}

// ---------- 10. Tronton ----------
export function SketchTronton(p) {
  return (
    <svg {...baseProps} {...p}>
      <path d="M20 165 L30 115 L80 115 L80 65 L140 65 L140 115 L140 165 Z" />
      <rect x="140" y="60" width="240" height="105" />
      <line x1="200" y1="60" x2="200" y2="165" />
      <line x1="270" y1="60" x2="270" y2="165" />
      <line x1="335" y1="60" x2="335" y2="165" />
      <Wheel cx={55} r={16} /><Wheel cx={210} r={16} /><Wheel cx={250} r={16} />
      <Wheel cx={310} r={16} /><Wheel cx={350} r={16} />
    </svg>
  );
}

// ---------- 11. Box Besar ----------
export function SketchBoxBesar(p) {
  return (
    <svg {...baseProps} {...p}>
      <path d="M20 165 L30 110 L85 110 L85 60 L145 60 L145 110 L145 165 Z" />
      <rect x="145" y="35" width="240" height="130" />
      <line x1="200" y1="35" x2="200" y2="165" />
      <line x1="270" y1="35" x2="270" y2="165" />
      <line x1="335" y1="35" x2="335" y2="165" />
      <Wheel cx={60} r={18} /><Wheel cx={220} r={18} /><Wheel cx={325} r={18} />
    </svg>
  );
}

// ---------- 12. Canter ----------
export function SketchCanter(p) {
  return (
    <svg {...baseProps} {...p}>
      <path d="M30 165 L40 115 L90 115 L90 75 L150 75 L150 115 L150 165 Z" />
      <rect x="150" y="80" width="200" height="85" />
      <line x1="220" y1="80" x2="220" y2="165" />
      <line x1="290" y1="80" x2="290" y2="165" />
      <Wheel cx={65} /><Wheel cx={310} />
    </svg>
  );
}

// ---------- 13. Canter Pemadam ----------
export function SketchCanterPemadam(p) {
  return (
    <svg {...baseProps} {...p}>
      <path d="M30 165 L40 115 L90 115 L90 75 L150 75 L150 115 L150 165 Z" />
      <rect x="150" y="80" width="200" height="85" />
      {/* tangki air */}
      <ellipse cx="240" cy="115" rx="60" ry="22" />
      {/* light bar */}
      <rect x="90" y="65" width="60" height="10" />
      <circle cx="105" cy="70" r="3" fill="currentColor" />
      <circle cx="135" cy="70" r="3" fill="currentColor" />
      {/* tangga */}
      <line x1="170" y1="80" x2="350" y2="50" />
      <line x1="190" y1="74" x2="190" y2="56" />
      <line x1="240" y1="65" x2="240" y2="48" />
      <line x1="290" y1="57" x2="290" y2="40" />
      <Wheel cx={65} /><Wheel cx={310} />
    </svg>
  );
}

// ---------- 14. Motor 2 Roda ----------
export function SketchMotor2(p) {
  return (
    <svg {...baseProps} {...p}>
      {/* body */}
      <path d="M90 150 L150 150 L180 120 L250 120 L260 90 L280 90 L290 110 L310 150" />
      <path d="M140 150 L120 105 L90 105" /> {/* stang */}
      <line x1="180" y1="120" x2="200" y2="90" />
      <Wheel cx={100} r={30} /><Wheel cx={300} r={30} />
    </svg>
  );
}

// ---------- 15. Motor 3 Roda (Tossa/Viar) ----------
export function SketchMotor3(p) {
  return (
    <svg {...baseProps} {...p}>
      <path d="M70 150 L120 120 L150 95 L180 95 L200 110 L210 150" /> {/* depan */}
      <rect x="200" y="65" width="170" height="85" />  {/* bak belakang */}
      <line x1="270" y1="65" x2="270" y2="150" />
      <Wheel cx={90} r={22} /><Wheel cx={270} r={22} /><Wheel cx={340} r={22} />
    </svg>
  );
}

// ---------- 16. Forklift ----------
export function SketchForklift(p) {
  return (
    <svg {...baseProps} {...p}>
      {/* base */}
      <path d="M120 165 L140 115 L210 115 L240 100 L260 100 L260 165 Z" />
      {/* mast */}
      <line x1="100" y1="40" x2="100" y2="165" />
      <line x1="115" y1="40" x2="115" y2="165" />
      {/* fork */}
      <line x1="115" y1="155" x2="50" y2="155" />
      <line x1="115" y1="140" x2="50" y2="140" />
      <line x1="50" y1="155" x2="50" y2="138" />
      {/* cab */}
      <rect x="180" y="70" width="60" height="45" />
      <Wheel cx={170} /><Wheel cx={260} r={14} cy={170} />
    </svg>
  );
}

// ---------- 17. Excavator ----------
export function SketchExcavator(p) {
  return (
    <svg {...baseProps} {...p}>
      {/* track */}
      <rect x="40" y="150" width="280" height="25" rx="10" />
      <circle cx="65" cy="162" r="8" />
      <circle cx="120" cy="162" r="8" />
      <circle cx="200" cy="162" r="8" />
      <circle cx="270" cy="162" r="8" />
      {/* turret */}
      <path d="M110 150 L130 105 L240 105 L260 150 Z" />
      {/* boom */}
      <line x1="240" y1="110" x2="320" y2="50" />
      <line x1="320" y1="50" x2="370" y2="100" />
      {/* bucket */}
      <path d="M370 100 L390 130 L355 145 L350 115 Z" />
    </svg>
  );
}

// ---------- 18. Dozer ----------
export function SketchDozer(p) {
  return (
    <svg {...baseProps} {...p}>
      {/* track */}
      <rect x="60" y="135" width="260" height="30" rx="14" />
      <circle cx="85" cy="150" r="9" />
      <circle cx="180" cy="150" r="9" />
      <circle cx="295" cy="150" r="9" />
      {/* cab */}
      <path d="M160 135 L170 80 L250 80 L270 135 Z" />
      <line x1="220" y1="80" x2="220" y2="135" />
      {/* blade */}
      <path d="M50 165 L40 95 L65 95 L75 165 Z" />
      <line x1="60" y1="120" x2="160" y2="120" />
      {/* exhaust */}
      <rect x="270" y="60" width="10" height="35" />
    </svg>
  );
}

// ---------- 19. Grader ----------
export function SketchGrader(p) {
  return (
    <svg {...baseProps} {...p}>
      <rect x="30" y="115" width="80" height="40" />
      <rect x="110" y="80" width="100" height="75" />
      <line x1="150" y1="80" x2="150" y2="155" />
      {/* boom to blade */}
      <line x1="60" y1="115" x2="240" y2="155" />
      <line x1="180" y1="155" x2="270" y2="155" />
      {/* blade */}
      <line x1="230" y1="140" x2="290" y2="170" />
      <Wheel cx={65} r={14} cy={170} />
      <Wheel cx={130} r={14} cy={170} />
      <Wheel cx={195} r={14} cy={170} />
      <Wheel cx={340} r={20} />
    </svg>
  );
}

// ---------- 20. Vibro Roller ----------
export function SketchVibroRoller(p) {
  return (
    <svg {...baseProps} {...p}>
      {/* drum besar */}
      <circle cx={110} cy={140} r={45} />
      <circle cx={110} cy={140} r={30} />
      {/* body */}
      <rect x="155" y="80" width="105" height="80" />
      <line x1="200" y1="80" x2="200" y2="160" />
      {/* cab */}
      <path d="M170 80 L185 55 L235 55 L250 80" />
      <Wheel cx={300} r={26} cy={150} />
    </svg>
  );
}

/* Karoseri (body type) yang sudah ada sketsanya — dipakai berulang utk tiap
   chassis truk (D4/D6/F6/T10) supaya "satu opsi per kombinasi" chassis x
   karoseri, bukan satu opsi generik "Karoseri" per chassis. */
const KAROSERI_VARIANTS = [
  { label: "Bak",       sketch: SketchCDD,           filename: "truck-bak" },
  { label: "Box",       sketch: SketchTruckBox,      filename: "truck-box" },
  { label: "Dumptruck", sketch: SketchDumpTruck,     filename: "dump-truck" },
  { label: "Tangki",    sketch: SketchTangki,        filename: "tangki" },
  { label: "Damkar",    sketch: SketchCanterPemadam, filename: "fire-truck" },
];

// Chassis 6-roda (single rear axle, kelas D4/D6/F6) — pakai foto asli sesuai karoseri.
const CHASSIS_6_RODA = [
  "Canter FE 71 D4 STD", "Canter FE 71 D4 LONG", "Canter D6 STD",
  "Hino Ranger F6 STD", "Hino Ranger F6 LONG",
  "Hino 500 F6 STD", "Hino 500 F6 LONG",
  "Fuso Fighter FM 65 F6 STD", "Fuso Fighter FM 65 F6 LONG",
  "Isuzu Giga FTR F6 STD", "Isuzu Giga FTR F6 LONG",
];

// Chassis tronton 10-roda (kelas T10) — belum ada foto tronton 10-roda asli,
// jadi dipetakan pakai foto karoseri yang sama dengan kelas 6-roda (D4/D6/F6)
// biar minimal body type-nya (Bak/Box/Dumptruck/Tangki/Damkar) tetap kebaca,
// daripada cuma silhouette generik tanpa detail karoseri.
const CHASSIS_10_RODA = [
  "Hino FM 260 JW T10 STD", "Hino FM 260 JW T10 LONG",
  "Fuso Fighter FN 62 T10 STD", "Fuso Fighter FN 62 T10 LONG",
  "Isuzu Giga FVM T10 STD", "Isuzu Giga FVM T10 LONG",
];

function buildKaroseriCombos(chassisList, useRealPhoto) {
  const combos = [];
  for (const chassis of chassisList) {
    for (const v of KAROSERI_VARIANTS) {
      combos.push({
        name: `${chassis} - ${v.label}`,
        sketch: useRealPhoto ? v.sketch : SketchTronton,
        filename: useRealPhoto ? v.filename : null,
      });
    }
  }
  return combos;
}

const TRUCK_KAROSERI_COMBOS = [
  ...buildKaroseriCombos(CHASSIS_6_RODA, true),
  ...buildKaroseriCombos(CHASSIS_10_RODA, true),
];

/* SVG fallback (dipakai kalau gambar /vehicles/*.jpg gagal load). */
export const VEHICLE_SKETCH_MAP = {
  /* ── 16 bentuk unit (dropdown) ── */
  "Sedan": SketchSedan,
  "MPV / SUV": SketchMPV,
  "Pickup / Double Cabin": SketchDoubleCabin,
  ...Object.fromEntries(TRUCK_KAROSERI_COMBOS.map(c => [c.name, c.sketch])),
  "Concrete Pump": SketchTruckBox,
  "Motor": SketchMotor2,
  "Excavator": SketchExcavator,
  "Wheel Loader": SketchDozer,            // fallback SVG kalau /vehicles/wheel-loader.jpg gagal load
  "Grader": SketchGrader,
  "Dozer": SketchDozer,
  "Vibro Roller": SketchVibroRoller,
  "Forklift": SketchForklift,
  "Dump Crawler": SketchDumpTruck,
  /* ── Tipe lama (backward-compat: data lama tetap render) ── */
  "MPV": SketchMPV,
  "SUV": SketchSUV,
  "Pickup": SketchPickup,
  "Double Cabin": SketchDoubleCabin,
  "CDD": SketchCDD,
  "Tangki": SketchTangki,
  "Truck Box": SketchTruckBox,
  "Truck Bak": SketchCDD,
  "Dump Truck": SketchDumpTruck,
  "Truck Tangki": SketchTangki,
  "Fire Truck": SketchCanterPemadam,
  "Tronton": SketchTronton,
  "Volvo FH16 + SDT 85": SketchTronton,   // fallback SVG kalau foto /vehicles/volvo-fh16-sdt.jpg gagal load
  "TRACTOR HEAD": SketchTronton,          // fallback SVG kalau foto /vehicles/tractor-head.jpg gagal load
  "FLATBED": SketchCDD,                   // fallback SVG kalau foto /vehicles/flatbed.jpg gagal load
  "Box Besar": SketchBoxBesar,
  "Canter": SketchCanter,
  "Canter Pemadam": SketchCanterPemadam,
  "Motor 2 Roda": SketchMotor2,
  "Motor 3 Roda": SketchMotor3,
  "Mobil Kecil Biasa": SketchSedan,
  "Mobil Kecil Medium": SketchSUV,
};

/* Daftar tipe untuk dropdown — 16 bentuk unit (cocok dgn sketsa). */
export const VEHICLE_TYPE_LIST = [
  "Sedan",
  // ── Toyota ──
  "Toyota Avanza",
  "Toyota Veloz",
  "Toyota Rush",
  "Toyota Fortuner",
  "Toyota Kijang Innova",
  "Toyota Innova Zenix",
  "Toyota Raize",
  "Toyota Yaris Cross",
  "Toyota Alphard",
  "Toyota Vellfire",
  "Toyota Hilux",
  "Toyota Agya",
  "Toyota Hiace Commuter",
  // ── Daihatsu ──
  "Daihatsu Xenia",
  "Daihatsu Terios",
  "Daihatsu Rocky",
  "Daihatsu Sigra",
  "Daihatsu Ayla",
  "Daihatsu Gran Max",
  // ── Honda ──
  "Honda BR-V",
  "Honda HR-V",
  "Honda CR-V",
  "Honda Mobilio",
  "Honda Brio",
  "Honda WR-V",
  "Honda Pilot",
  "Honda Civic",
  "Honda City",
  // ── Mitsubishi ──
  "Mitsubishi Xpander",
  "Mitsubishi Xpander Cross",
  "Mitsubishi Pajero Sport",
  "Mitsubishi Outlander",
  "Mitsubishi Eclipse Cross",
  "Mitsubishi L300",
  "Mitsubishi Triton",
  // ── Wuling ──
  "Wuling Almaz",
  "Wuling Alvez",
  "Wuling Confero",
  "Wuling Air EV",
  "Wuling BinguoEV",
  // ── BYD ──
  "BYD Atto 3",
  "BYD Seal",
  "BYD Dolphin",
  "BYD Sealion 6",
  "BYD M6",
  // ── Suzuki ──
  "Suzuki Ertiga",
  "Suzuki XL7",
  "Suzuki Grand Vitara",
  "Suzuki Baleno",
  "Suzuki Ignis",
  "Suzuki Carry",
  // ── Lainnya ──
  "MPV / SUV Lainnya",
  "Pickup / Double Cabin",
  // ── Truk (chassis x karoseri: Bak/Box/Dumptruck/Tangki/Damkar) ──
  ...TRUCK_KAROSERI_COMBOS.map(c => c.name),
  "Volvo FH16 + SDT 85",
  "Concrete Pump",
  "Motor",
  "Excavator",
  "Wheel Loader",
  "Grader",
  "Dozer",
  "Vibro Roller",
  "Forklift",
  "Dump Crawler",
];

// Label ringkas untuk daftar pilihan di HP, mis.
// "Canter FE 71 D4 LONG - Dumptruck" -> "Canter FE71 D4 LNG (Dump)".
// Hanya tampilan; nilai yang disimpan tetap nama aslinya.
export function shortVehicleLabel(name) {
  let s = String(name || "");
  const m = s.match(/^(.*?)\s+-\s+(Bak|Box|Dumptruck|Tangki|Damkar)$/i);
  let kar = "";
  if (m) { s = m[1]; kar = /^dumptruck$/i.test(m[2]) ? "Dump" : m[2]; }
  s = s.replace(/\b([A-Za-z]{2}) (\d)/g, "$1$2").replace(/\bLONG\b/g, "LNG");
  return kar ? `${s} (${kar})` : s;
}

// Tipe kendaraan custom yang ditambahkan admin manual (di luar daftar bawaan
// VEHICLE_TYPE_LIST di atas), disimpan permanen di backend lewat
// GET/POST /api/vehicle-types. Dipakai bareng VEHICLE_TYPE_LIST supaya tipe
// baru yang ditambahkan dari Kalkulator HPP otomatis muncul juga di dropdown
// form Pesanan dan tempat lain yang pakai hook ini.
export function useVehicleTypes() {
  const [custom, setCustom] = useState([]);

  const reload = useCallback(() => {
    axios.get(`${VT_API}/vehicle-types`)
      .then((r) => setCustom(r.data.items || []))
      .catch(() => {});
  }, []);

  useEffect(() => { reload(); }, [reload]);

  const types = useMemo(() => {
    const seen = new Set(VEHICLE_TYPE_LIST.map((t) => t.toLowerCase()));
    const merged = [...VEHICLE_TYPE_LIST];
    for (const c of custom) {
      if (!seen.has(c.toLowerCase())) { merged.push(c); seen.add(c.toLowerCase()); }
    }
    return merged;
  }, [custom]);

  // Simpan tipe kendaraan baru. Return { ok, reason } -- reason "duplicate"
  // dipakai buat nampilin notifikasi "sudah ada" di UI pemanggil.
  const addType = useCallback(async (nama, headers) => {
    nama = (nama || "").trim();
    if (!nama) return { ok: false, reason: "empty" };
    if (types.some((t) => t.toLowerCase() === nama.toLowerCase())) {
      return { ok: false, reason: "duplicate" };
    }
    try {
      await axios.post(`${VT_API}/vehicle-types`, { nama }, { headers });
      setCustom((c) => [...c, nama]);
      return { ok: true, nama };
    } catch (e) {
      if (e?.response?.status === 409) return { ok: false, reason: "duplicate" };
      return { ok: false, reason: "error" };
    }
  }, [types]);

  // Ubah nama tipe custom. Return { ok, reason }.
  const renameType = useCallback(async (dari, ke, headers) => {
    ke = (ke || "").trim();
    if (!ke) return { ok: false, reason: "empty" };
    try {
      await axios.post(`${VT_API}/vehicle-types/rename`, { dari, ke }, { headers });
      setCustom((c) => c.map((x) => (x === dari ? ke : x)));
      return { ok: true, nama: ke };
    } catch (e) {
      if (e?.response?.status === 409) return { ok: false, reason: "duplicate" };
      return { ok: false, reason: "error" };
    }
  }, []);

  // Hapus tipe custom dari daftar pilihan. Return { ok }.
  const deleteType = useCallback(async (nama, headers) => {
    try {
      await axios.post(`${VT_API}/vehicle-types/hapus`, { nama }, { headers });
      setCustom((c) => c.filter((x) => x !== nama));
      return { ok: true };
    } catch (e) {
      return { ok: false };
    }
  }, []);

  return { types, customTypes: custom, addType, renameType, deleteType, reload };
}

const TYPE_TO_FILENAME = {
  /* ── 16 bentuk unit → file di /vehicles/ ── */
  "Sedan":                  "sedan",
  "MPV / SUV":              "mpv-suv",
  "MPV / SUV Lainnya":      "mpv-suv",
  // Toyota
  "Toyota Avanza":          "mpv-suv",
  "Toyota Veloz":           "mpv-suv",
  "Toyota Rush":            "mpv-suv",
  "Toyota Fortuner":        "mpv-suv",
  "Toyota Kijang Innova":   "mpv-suv",
  "Toyota Innova Zenix":    "mpv-suv",
  "Toyota Raize":           "mpv-suv",
  "Toyota Yaris Cross":     "mpv-suv",
  "Toyota Alphard":         "mpv-suv",
  "Toyota Vellfire":        "mpv-suv",
  "Toyota Hilux":           "pickup",
  "Toyota Agya":            "sedan",
  "Toyota Hiace Commuter":  "hiace-commuter.png",   // sketsa referensi 4 tampak (depan, belakang, samping kiri/kanan)
  // Daihatsu
  "Daihatsu Xenia":         "mpv-suv",
  "Daihatsu Terios":        "mpv-suv",
  "Daihatsu Rocky":         "mpv-suv",
  "Daihatsu Sigra":         "mpv-suv",
  "Daihatsu Ayla":          "sedan",
  "Daihatsu Gran Max":      "pickup",
  // Honda
  "Honda BR-V":             "mpv-suv",
  "Honda HR-V":             "mpv-suv",
  "Honda CR-V":             "mpv-suv",
  "Honda Mobilio":          "mpv-suv",
  "Honda Brio":             "sedan",
  "Honda WR-V":             "mpv-suv",
  "Honda Pilot":            "mpv-suv",
  "Honda Civic":            "sedan",
  "Honda City":             "sedan",
  // Mitsubishi
  "Mitsubishi Xpander":     "mpv-suv",
  "Mitsubishi Xpander Cross": "mpv-suv",
  "Mitsubishi Pajero Sport":  "mpv-suv",
  "Mitsubishi Outlander":   "mpv-suv",
  "Mitsubishi Eclipse Cross": "mpv-suv",
  "Mitsubishi L300":        "pickup",
  "Mitsubishi Triton":      "pickup",
  // Wuling
  "Wuling Almaz":           "mpv-suv",
  "Wuling Alvez":           "mpv-suv",
  "Wuling Confero":         "mpv-suv",
  "Wuling Air EV":          "sedan",
  "Wuling BinguoEV":        "sedan",
  // BYD
  "BYD Atto 3":             "mpv-suv",
  "BYD Seal":               "sedan",
  "BYD Dolphin":            "sedan",
  "BYD Sealion 6":          "mpv-suv",
  "BYD M6":                 "mpv-suv",
  // Suzuki
  "Suzuki Ertiga":          "mpv-suv",
  "Suzuki XL7":             "mpv-suv",
  "Suzuki Grand Vitara":    "mpv-suv",
  "Suzuki Baleno":          "sedan",
  "Suzuki Ignis":           "sedan",
  "Suzuki Carry":           "pickup",
  "Pickup / Double Cabin":  "pickup",
  // Truk (chassis x karoseri, termasuk T10/tronton) — dipetakan ke foto
  // karoseri yang sama (truck-bak/truck-box/dump-truck/tangki/fire-truck)
  // karena belum ada foto tronton 10-roda asli.
  ...Object.fromEntries(TRUCK_KAROSERI_COMBOS.filter(c => c.filename).map(c => [c.name, c.filename])),
  // Backward-compat: data lama tetap render
  "Truck Box":              "truck-box",
  "Truck Bak":              "truck-bak",
  "Dump Truck":             "dump-truck",
  "Truck Tangki":           "tangki",
  "Fire Truck":             "fire-truck",
  "Concrete Pump":          "concrete-pump",
  "Motor":                  "motor",
  "Excavator":              "excavator",
  "Wheel Loader":           "wheel-loader",        // sketsa 4 tampak (depan, samping, belakang, samping)
  "Grader":                 "grader",
  "Dozer":                  "dozer",
  "Vibro Roller":           "vibro",
  "Forklift":               "forklift",
  "Dump Crawler":           "dump-crawler",
  "Volvo FH16 + SDT 85":    "volvo-fh16-sdt",
  "TRACTOR HEAD":           "tractor-head",        // sketsa BASTK kepala trailer 4 tampak (samping, depan, belakang, atas)
  "Scania P46":             "tractor-head",
  "FLATBED":                "flatbed",             // sketsa truk flatbed 4 tampak (samping, depan, belakang, atas)
};

/* Rasio lebar:tinggi asli tiap file /vehicles/*.jpg — 1 baris berisi depan,
   belakang, samping-kiri, samping-kanan (sudut atas dibuang supaya tidak ada
   ruang kosong di atas/bawah sketsa). Kecuali "motor" (sumber gambarnya
   menggabungkan 2 kendaraan berbeda dalam 1 lembar, jadi tetap pakai susunan
   4-sudut versi sebelumnya yang hasilnya lebih masuk akal untuk file itu). */
const FILENAME_TO_RATIO = {
  "sedan": 9.04,
  "mpv-suv": 6.559,
  "pickup": 6.877,
  "truck-box": 5.993,
  "truck-bak": 6.518,
  "dump-truck": 6.91,
  "tangki": 6.525,
  "concrete-pump": 7.372,
  "fire-truck": 6.337,
  "motor": 3.365,
  "excavator": 5.788,
  "wheel-loader": 5.873,
  "grader": 7.896,
  "dozer": 6.276,
  "vibro": 5.399,
  "forklift": 4.831,
  "dump-crawler": 5.496,
  "volvo-fh16-sdt": 4.452,   // 1536x345 (tampak samping + depan)
  "flatbed": 2.18,           // 838x384 (samping, depan, belakang, atas); dibatasi MAX_SKETCH_HEIGHT_RATIO di cetak BASTK
  "tractor-head": 2.232,     // 904x405 (samping, depan, belakang, atas); dibatasi MAX_SKETCH_HEIGHT_RATIO di cetak BASTK
};
/* Letak tiap tampak di foto sketsa: [nama, dari %, sampai %, arah hadap depan kendaraan (untuk tampak samping)]. Untuk label di bawah sketsa dan tebakan bagian.
   File yang gambarnya sudah berlabel atau bertumpuk (flatbed, tractor-head, motor) sengaja tidak dipetakan. Bila kedua gambar samping menghadap arah yang sama, yang pertama = kiri. */
const TAMPAK = {
  "mpv-suv": [["DEPAN", 0.4, 15.5], ["BELAKANG", 16.1, 30.1], ["SISI KIRI", 30.9, 66.3, "kiri"], ["SISI KANAN", 66.9, 99.5, "kanan"]],
  "hiace-commuter.png": [["DEPAN", 1.3, 17.2], ["BELAKANG", 17.6, 31.1], ["SISI KIRI", 32.3, 64.7, "kiri"], ["SISI KANAN", 65.8, 98.8, "kanan"]],
  "pickup": [["DEPAN", 0.7, 14.9], ["BELAKANG", 15.7, 31], ["SISI KIRI", 31.8, 67.1, "kanan"], ["SISI KANAN", 67.8, 99.5, "kanan"]],
  "sedan": [["DEPAN", 0.5, 15.6], ["SISI KIRI", 16.2, 49.7, "kiri"], ["BELAKANG", 50.4, 65.1], ["SISI KANAN", 65.8, 99.6, "kanan"]],
  "concrete-pump": [["DEPAN", 0.4, 12.2], ["SISI KIRI", 12.7, 49.7, "kanan"], ["BELAKANG", 50.3, 61.5], ["SISI KANAN", 62, 99.5, "kanan"]],
  "dozer": [["DEPAN", 0.6, 17.7], ["BELAKANG", 18.3, 32.1], ["SISI KIRI", 32.8, 66, "kiri"], ["ATAS", 66.7, 99.5]],
  "dump-crawler": [["SISI KIRI", 0.5, 34.4, "kanan"], ["DEPAN", 35.3, 49.1], ["BELAKANG", 50.1, 64.6], ["SISI KANAN", 65.3, 99.4, "kanan"]],
  "dump-truck": [["DEPAN", 0.5, 13.6], ["SISI KANAN", 14.3, 50.5, "kanan"], ["BELAKANG", 51.1, 62.5], ["ATAS", 63.3, 99.5]],
  "excavator": [["DEPAN", 0.5, 13.8], ["SISI KIRI", 14.4, 50.5, "kanan"], ["BELAKANG", 51.2, 64.5], ["SISI KANAN", 65.3, 99.6, "kanan"]],
  "fire-truck": [["DEPAN", 0.4, 16], ["SISI KIRI", 16.7, 50.5, "kanan"], ["BELAKANG", 51, 64.5], ["SISI KANAN", 65.1, 99.5, "kanan"]],
  "forklift": [["SISI KIRI", 0.6, 37.1, "kanan"], ["DEPAN", 38.1, 50], ["BELAKANG", 50.7, 63.1], ["SISI KANAN", 64, 99.5, "kanan"]],
  "grader": [["DEPAN", 0.5, 12.4], ["SISI KIRI", 13.1, 50.1, "kanan"], ["BELAKANG", 50.6, 61], ["SISI KANAN", 61.6, 99.7, "kanan"]],
  "tangki": [["SISI KIRI", 0.5, 35.1, "kanan"], ["DEPAN", 35.7, 50.2], ["BELAKANG", 50.8, 63.6], ["SISI KANAN", 64.1, 99.7, "kanan"]],
  "truck-bak": [["DEPAN", 0.5, 16.4], ["SISI KIRI", 17.2, 52.5, "kanan"], ["BELAKANG", 53.3, 65.4], ["SISI KANAN", 66.1, 99.5, "kanan"]],
  "truck-box": [["DEPAN", 0.4, 15.1], ["SISI KIRI", 15.9, 52.6, "kanan"], ["BELAKANG", 53.4, 65.1], ["SISI KANAN", 66, 99.4, "kanan"]],
  "vibro": [["DEPAN", 0.7, 13.1], ["SISI KIRI", 13.9, 49.3, "kanan"], ["BELAKANG", 50, 62.7], ["SISI KANAN", 63.5, 99.5, "kanan"]],
  "volvo-fh16-sdt": [["SISI KIRI", 3.2, 79.7, "kiri"], ["DEPAN", 82.9, 98]],
  "wheel-loader": [["DEPAN", 0.6, 14.5], ["SISI KANAN", 16.5, 49.7, "kanan"], ["BELAKANG", 51.4, 64.5], ["SISI KIRI", 66.1, 99.4, "kiri"]],
};
export function getVehicleViews(type) {
  return (TAMPAK[TYPE_TO_FILENAME[resolveSketchType(type)]] || []).map(([nama, dari, sampai, hadap]) => ({ nama, dari, sampai, hadap }));
}

/* Batas aman tertinggi (rasio terkecil / box tertinggi) yang masih genuinely
   1 halaman A4 — diverifikasi lewat generate PDF sungguhan (page.pdf() +
   pdfjs-dist), bukan pengukuran DOM, di margin cetak 0.2in-1.0in. Titik pecah
   nyata ada di ~3.65-3.7 (beda tipis antar skenario data); 3.8 dipakai supaya
   masih ada buffer aman di atas titik itu. */
const MAX_SKETCH_HEIGHT_RATIO = 3.8;

export function getVehicleSketchRatio(type) {
  const rtype = resolveSketchType(type);
  const filename = TYPE_TO_FILENAME[rtype];
  const native = filename && FILENAME_TO_RATIO[filename];
  return Math.max(native || MAX_SKETCH_HEIGHT_RATIO, MAX_SKETCH_HEIGHT_RATIO);
}

/* Tebak sketsa yang cocok buat tipe custom (mis. "Hilux Rangga") dengan
   mencocokkan kata kunci ke salah satu sketsa/bentuk yang SUDAH ADA. Urutan
   penting: yang spesifik dulu, baru yang umum. */
const SKETCH_KEYWORDS = [
  [["fh16", "fh 16", "sdt", "side dump", "sidedump", "volvo fh"], "Volvo FH16 + SDT 85"],
  [["dump truck", "dumptruck", "dump hino", "dump tronton"], "Dump Truck"],
  [["dump crawler", "crawler", "dumper"], "Dump Crawler"],
  [["dump"], "Dump Truck"],
  // bukan sekadar "loader": Self Loader / Safe Loader itu truk pengangkut
  [["wheel loader", "wheelloader", "wheel-loader", "whell loader", "payloader", "pay loader"], "Wheel Loader"],
  [["excavat", "exca", "beko"], "Excavator"],
  [["bulldozer", "buldoser", "dozer"], "Dozer"],
  [["grader"], "Grader"],
  [["forklift", "forlift"], "Forklift"],
  [["vibro", "roller", "compactor", "tandem", "baby roller"], "Vibro Roller"],
  [["tronton"], "Tronton"],
  [["tangki", "tanki"], "Truck Tangki"],
  [["wing box", "wingbox", "box besar"], "Box Besar"],
  [["pemadam", "damkar", "fire"], "Fire Truck"],
  // kepala trailer / tractor head (tipe "TRACTOR HEAD", "Scania P46", dst.); FH16/SDT & dump/tangki sudah menang di atas
  [["tractor", "traktor", "prime mover", "trailer head", "head trailer", "kepala trailer", "scania"], "TRACTOR HEAD"],
  // truk flatbed / bak datar (tipe "FLATBED"); tractor head, dump, tangki, damkar sudah menang di atas
  [["flatbed", "flat bed", "bak datar"], "FLATBED"],
  // Pickup / Double Cabin — termasuk Hilux Rangga & sejenisnya
  [["hilux", "rangga", "triton", "navara", "ranger", "d-max", "dmax", "d max",
    "strada", "colorado", "bt-50", "bt50", "terra", "tunland", "double cab",
    "dcab", "d-cab", "kabin", "cabin", "pick up", "pickup", "pick-up"], "Pickup / Double Cabin"],
  [["motor", "beat", "vario", "nmax", "scoopy", "supra", "cbr", "vespa", "pcx", "aerox"], "Motor"],
  [["hiace", "hi-ace", "commuter"], "Toyota Hiace Commuter"],     // semua tipe Hiace/Commuter (termasuk tipe custom) memakai sketsa van ini
  [["avanza", "xenia", "innova", "rush", "terios", "fortuner", "pajero", "xpander",
    "ertiga", "calya", "sigra", "mobilio", "br-v", "brv", "hr-v", "hrv", "cr-v", "crv",
    "x-trail", "xtrail", "livina", "veloz", "raize", "rocky", "confero", "mpv", "suv",
    "minibus", "carry", "apv", "luxio", "gran max", "granmax", "hiace", "elf", "travello"], "MPV / SUV"],
  [["sedan", "vios", "civic", "corolla", "camry", "city", "accord", "altis", "mazda"], "Sedan"],
  // truk umum paling akhir (biar spesifik menang)
  [["canter", "colt diesel", "cdd", "cde", "engkel", "fuso", "hino", "dutro",
    "box", "truk", "truck", "bak", "losbak"], "Truck Box"],
];

export function guessSketchType(name) {
  const n = (name || "").toLowerCase();
  if (!n) return null;
  for (const [kws, type] of SKETCH_KEYWORDS) {
    if (kws.some((k) => n.includes(k))) return type;
  }
  return null;
}

/* Resolusi tipe → tipe-yang-punya-sketsa: langsung, atau ditebak dari kata kunci. */
function resolveSketchType(type) {
  if (TYPE_TO_FILENAME[type] || VEHICLE_SKETCH_MAP[type]) return type;
  // Tipe custom berakhiran " - <karoseri>" (mis. "Canter FE 74 D6 L - Damkar") → ikut foto karoseri yang sama
  // dengan tipe bawaan (chassis boleh apa saja; foto ditentukan karoserinya).
  const m = String(type || "").match(/\s-\s*([A-Za-z ]+?)\s*$/);
  if (m) {
    const kar = m[1].toLowerCase().replace(/\s+/g, "");
    const v = KAROSERI_VARIANTS.find((x) => x.label.toLowerCase() === kar)
      || (kar === "pemadam" ? KAROSERI_VARIANTS.find((x) => x.label === "Damkar") : null)
      || (kar === "dump" ? KAROSERI_VARIANTS.find((x) => x.label === "Dumptruck") : null);
    if (v) return `${CHASSIS_6_RODA[0]} - ${v.label}`;
  }
  return guessSketchType(type) || type;
}

/* Kelompok untuk pilihan tipe di form pelanggan, diturunkan dari sketsanya supaya tipe custom ikut terkelompok sendiri. */
export const KATEGORI_KENDARAAN = ["MPV / SUV", "Sedan", "Niaga / Box", "Alat Berat", "Lainnya"];
const FILE_ALAT_BERAT = ["excavator", "wheel-loader", "grader", "dozer", "vibro", "forklift", "dump-crawler"];
export function kategoriKendaraan(type) {
  const r = resolveSketchType(type), f = TYPE_TO_FILENAME[r];
  if (f === "mpv-suv" || f === "hiace-commuter.png") return "MPV / SUV";
  if (f === "sedan") return "Sedan";
  if (FILE_ALAT_BERAT.includes(f)) return "Alat Berat";
  if (f === "motor" || !(f || VEHICLE_SKETCH_MAP[r])) return "Lainnya";
  return "Niaga / Box";
}

/* Apakah tipe ini punya sketsa (foto/SVG) — langsung atau hasil tebakan kata kunci? */
export function hasVehicleSketch(type) {
  const r = resolveSketchType(type);
  return !!(TYPE_TO_FILENAME[r] || VEHICLE_SKETCH_MAP[r]);
}

export function VehicleSketch({ type, className, style, color = "#D4A847", strokeWidth = 2 }) {
  const [imgOk, setImgOk] = React.useState(true);
  const rtype = resolveSketchType(type);
  const filename = TYPE_TO_FILENAME[rtype];
  const imgUrl = filename ? `/vehicles/${filename}${/\.[a-z0-9]+$/i.test(filename) ? "" : ".jpg"}` : null;   // nama file boleh membawa ekstensi (mis. .png); selain itu .jpg
  const Comp = VEHICLE_SKETCH_MAP[rtype];

  if (imgUrl && imgOk) {
    return (
      <div className={className} style={{ display: "flex", alignItems: "center", justifyContent: "center", background: "#fff", ...style }}>
        <img
          src={imgUrl}
          alt={type}
          data-testid="bk-vehicle-photo"
          style={{ width: "100%", height: "100%", objectFit: "contain" }}
          onError={() => setImgOk(false)}
        />
      </div>
    );
  }

  if (!Comp) return null;
  return (
    <div className={className} style={{ color, ...style }}>
      <Comp width="100%" height="100%" strokeWidth={strokeWidth} />
    </div>
  );
}

export const DAMAGE_CODES = [
  { code: "RSK", label: "Rusak",     color: "#DC2626", bg: "#2d1515" },
  { code: "B",   label: "Baret",     color: "#F59E0B", bg: "#2b1d0e" },
  { code: "P",   label: "Penyok",    color: "#3B82F6", bg: "#0c2d52" },
  { code: "PC",  label: "Pecah",     color: "#A855F7", bg: "#1c103a" },
  { code: "CL",  label: "Cat Ulang", color: "#10B981", bg: "#0F2A1C" },
  { code: "L",   label: "Lainnya",   color: "#94A3C4", bg: "#1B2C46" },
];
