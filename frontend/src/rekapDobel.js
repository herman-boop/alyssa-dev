/* Deteksi baris DOBEL di Rekap Penagihan (Invoice Ditagih). Fungsi murni, tanpa efek samping.
   Dobel = No. Invoice yang sama (setelah dirapikan) DAN nama pelanggan yang sama DAN nominal yang sama.
   Kalau nomor+pelanggan sama tetapi nominal beda -> BUKAN dibuang otomatis, hanya dilaporkan sebagai "perlu dicek".
   Yang dipertahankan: Otomatis (dari sistem) > Manual; lalu yang sudah dikoreksi; lalu yang paling baru. */
export const rapiNo = (s) => String(s == null ? "" : s).toLowerCase().replace(/\s+/g, "").trim();
const rapiNama = (s) => String(s == null ? "" : s).toLowerCase().replace(/[.,]/g, "").replace(/\s+/g, " ").trim();

const skor = (r) => (r.source === "Otomatis" ? 2 : 0) + (r.overridden ? 1 : 0);

export function cariDobel(rows) {
  const grup = new Map();
  (rows || []).forEach((r) => {
    const no = rapiNo(r.no_invoice);
    if (!no) return;                                   // tanpa nomor invoice: tidak pernah dianggap dobel
    const k = `${no}|${rapiNama(r.customer)}`;
    if (!grup.has(k)) grup.set(k, []);
    grup.get(k).push(r);
  });
  const dobel = [], cek = [];
  grup.forEach((arr) => {
    if (arr.length < 2) return;
    const perNominal = new Map();
    arr.forEach((r) => { const n = Math.round(Number(r.nominal) || 0); if (!perNominal.has(n)) perNominal.set(n, []); perNominal.get(n).push(r); });
    if (perNominal.size > 1) cek.push({ no_invoice: arr[0].no_invoice, customer: arr[0].customer, rows: arr });
    perNominal.forEach((sama) => {
      if (sama.length < 2) return;
      const urut = [...sama].sort((a, b) => skor(b) - skor(a) || String(b.ts || "").localeCompare(String(a.ts || "")));
      dobel.push({ keep: urut[0], drop: urut.slice(1) });
    });
  });
  return { dobel, cek, jumlahBuang: dobel.reduce((s, g) => s + g.drop.length, 0) };
}
