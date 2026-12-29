/* Aturan baca teks Input Kilat (tab Pesanan). Murni, tanpa tampilan. Hasilnya selalu ditunjukkan ke admin sebelum disimpan. */
const SINGKAT = { JKT: "JAKARTA", JAK: "JAKARTA", BDG: "BANDUNG", SBY: "SURABAYA", SUB: "SURABAYA", SMG: "SEMARANG", JOG: "YOGYAKARTA", JOGJA: "YOGYAKARTA", YOGYA: "YOGYAKARTA", MKS: "MAKASSAR", UPG: "MAKASSAR", MDN: "MEDAN",
  BPN: "BALIKPAPAN", SMD: "SAMARINDA", BJM: "BANJARMASIN", BDJ: "BANJARMASIN", PTK: "PONTIANAK", PNK: "PONTIANAK", PLM: "PALEMBANG", PKU: "PEKANBARU", PDG: "PADANG", LPG: "LAMPUNG", BKS: "BEKASI", TGR: "TANGERANG", BGR: "BOGOR", DPK: "DEPOK",
  DPS: "DENPASAR", MTR: "MATARAM", MDO: "MANADO", KDI: "KENDARI", BTM: "BATAM", JBI: "JAMBI", BKL: "BENGKULU", AMQ: "AMBON", AMB: "AMBON", DJJ: "JAYAPURA", SOQ: "SORONG", KOE: "KUPANG", PLW: "PALU", TRK: "TARAKAN" };
export const rapi = (s) => String(s || "").toUpperCase().replace(/\s+/g, " ").trim();
const padat = (s) => rapi(s).replace(/[^A-Z0-9]/g, "");
/* Semua kata yang diketik harus jadi awalan salah satu kata nama. "runa" cocok dengan "PT RUNA PERSADA". */
export const cocok = (nama, ketik) => { const n = rapi(nama).split(/[^A-Z0-9]+/), k = rapi(ketik).split(/[^A-Z0-9]+/).filter(Boolean); return k.every((x) => n.some((y) => y.startsWith(x))) || (padat(ketik).length > 2 && padat(nama).includes(padat(ketik))); };

export function saranPelanggan(daftar, ketik) {
  const k = rapi(ketik), a = daftar.filter((p) => !k || cocok(p.nama, k)).slice(0, 6).map((p) => ({ ...p, baru: false }));
  return k && !daftar.some((p) => padat(p.nama) === padat(k)) ? [...a, { nama: k, hp: "", rute: [], jumlah: 0, baru: true }] : a;
}

export function cariKota(ketik, kota) {
  const k = rapi(ketik); if (!k) return null;
  if (SINGKAT[k]) return { nama: SINGKAT[k], pasti: true };
  if (kota.includes(k)) return { nama: k, pasti: true };
  const penuh = [...kota, ...Object.values(SINGKAT)], c = k.length > 2 ? penuh.find((x) => x.startsWith(k)) : null;
  return c ? { nama: c, pasti: true } : { nama: k, pasti: false };
}
/* "jkt mks", "jakarta - makassar", "jkt ke mks", "tanjung selor balikpapan" */
export function bacaRute(ketik, kota) {
  const t = rapi(ketik), b = t.split(/\s*(?:->|→|>|\/|,|\s-\s|\sKE\s)\s*/).filter(Boolean);
  const dua = (x, y) => { const a = cariKota(x, kota), c = cariKota(y, kota); return a && c ? { asal: a.nama, tujuan: c.nama, baru: [a, c].filter((v) => !v.pasti).map((v) => v.nama) } : null; };
  if (b.length === 2) return dua(b[0], b[1]);
  if (b.length !== 1) return null;
  const w = t.split(" "); if (w.length < 2) { const s = t.split("-"); return s.length === 2 && s[0] && s[1] ? dua(s[0], s[1]) : null; }
  const pilihan = w.slice(1).map((_, i) => dua(w.slice(0, i + 1).join(" "), w.slice(i + 1).join(" ")));
  return pilihan.sort((x, y) => x.baru.length - y.baru.length)[0];
}
export function saranRute(pelanggan, ketik, kota) {
  const t = rapi(ketik), lama = (pelanggan?.rute || []).map(([asal, tujuan]) => ({ asal, tujuan, baru: [], sering: true })), r = t ? bacaRute(t, kota) : null;
  const sama = (x, y) => x.asal === y.asal && x.tujuan === y.tujuan;
  const mirip = lama.filter((x) => !t || cocok(`${x.asal} ${x.tujuan}`, t) || (r && sama(x, r)));
  // rute yang diketik lengkap selalu paling atas; riwayat hanya di atas kalau belum mengetik atau ketikannya belum lengkap
  return (r ? [{ ...r, sering: mirip.some((x) => sama(x, r)) }, ...mirip.filter((x) => !sama(x, r))] : mirip).slice(0, 6);
}

const PLAT = "AA|AB|AD|AE|AG|BA|BB|BD|BE|BG|BH|BK|BL|BM|BN|BP|DA|DB|DC|DD|DE|DG|DH|DK|DL|DM|DN|DR|DS|DT|DW|EA|EB|ED|KB|KH|KT|KU|PA|PB|PG|PS|PT|PY|A|B|D|E|F|G|H|K|L|M|N|P|R|S|T|W|Z";
const RE_PLAT = new RegExp(`(?:^|\\s)(${PLAT})\\s?(\\d{1,4})\\s?((?!(?:BAK|BOX|EV|CC)(?:\\s|$))[A-Z]{1,3})(?=\\s|$)`);
const RE_RANGKA = /(?:^|\s)((?=[A-Z0-9]*[A-Z])(?=(?:[A-Z]*\d){4})[A-Z0-9]{10,20})(?=\s|$)/;
const WARNA = ["PUTIH", "HITAM", "SILVER", "ABU-ABU", "ABU ABU", "ABU", "MERAH", "BIRU", "HIJAU", "KUNING", "ORANGE", "ORANYE", "COKLAT", "GOLD", "EMAS"];
const ambil = (s, re) => { const m = re.exec(s); return m ? [m, rapi(`${s.slice(0, m.index)} ${s.slice(m.index + m[0].length)}`)] : [null, s]; };

function cariTipe(teks, tipe, tebak) {
  if (!teks) return { vehicle_type: "", tipe_model: "" };
  const w = teks.split(" "), nilai = (t) => { const n = rapi(t).split(/[^A-Z0-9-]+/).filter(Boolean); return w.filter((x) => n.includes(x)).length / n.length + (w.some((x) => x === n[n.length - 1]) ? 1 : 0); };
  // nama persis dulu, lalu tipe yang kata khasnya (kata terakhir, mis. XPANDER) benar-benar diketik; kalau tidak ada, tebak bentuknya dari kata kunci
  const persis = tipe.find((t) => rapi(t) === teks); if (persis) return { vehicle_type: persis, tipe_model: "" };
  const kuat = tipe.map((t) => [t, nilai(t)]).filter(([t, n]) => n >= 1 && rapi(t).split(" ").every((x, i, a) => i < a.length - 1 || w.includes(x))).sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)[0];
  const sisa = (t) => { const n = rapi(t).split(" "); return w.every((x) => n.includes(x)) ? "" : teks; };
  if (kuat) return { vehicle_type: kuat[0], tipe_model: sisa(kuat[0]) };
  const g = tebak(teks); return { vehicle_type: g && tipe.includes(g) ? g : "", tipe_model: teks };
}
/* "xpander B 2345 BCD", "3 xpander", "xpander B 1 AA, B 2 BB, 2 avanza putih". Satu hasil = satu PO. */
export function bacaUnit(ketik, tipe, tebak) {
  const hasil = []; let akhir = null;
  for (const bagian of String(ketik || "").split(/[,;\n+]+/)) {
    let s = rapi(bagian); if (!s) continue;
    let q = 1; const m = /^(\d{1,2})\s*(?:UNIT\s+|X\s+|\s)(?=\S)/.exec(s); if (m && +m[1] > 0) { q = +m[1]; s = rapi(s.slice(m[0].length)); }
    let r, plat = [], rangka = [], warna = "";
    for (const c of WARNA) { const [k, n] = ambil(s, new RegExp(`(?:^|\\s)${c}(?=\\s|$)`)); if (k) { warna = c.replace(" ", "-"); s = n; break; } }
    while (([r, s] = ambil(s, RE_RANGKA))[0]) rangka.push(r[1]);
    while (([r, s] = ambil(s, RE_PLAT))[0]) plat.push(`${r[1]} ${r[2]} ${r[3]}`);
    const t = s || !akhir ? cariTipe(s, tipe, tebak) : { vehicle_type: akhir.vehicle_type, tipe_model: akhir.tipe_model };   // "xpander B 1 AA, B 2 BB": tipe ikut yang sebelumnya
    akhir = t;
    for (let i = 0; i < Math.max(q, plat.length, rangka.length); i += 1) hasil.push({ ...t, nopol: plat[i] || "", no_rangka: rangka[i] || "", warna });
  }
  return hasil.filter((u) => u.vehicle_type || u.tipe_model || u.nopol || u.no_rangka);
}

/* Yang masih kurang di PO dari Input Kilat, untuk tanda "Belum lengkap" di kartu. */
export function yangKurang(o) {
  if (o.sumber !== "input_kilat" || ["CANCELLED", "DELIVERED"].includes(o.status)) return [];
  const u = (o.units || [])[0] || {};
  return [[o.nopol || u.nopol || o.no_rangka || u.no_rangka, "nopol / no. rangka"], [o.vehicle_type || u.vehicle_type, "tipe kendaraan"], [o.asal_alamat, "alamat jemput"], [o.tujuan_alamat, "alamat tujuan"], [o.customer_hp, "HP pelanggan"]].filter(([v]) => !String(v || "").trim()).map(([, l]) => l);
}
