/* Pilihan "Invoice Supplier" di modal Rekap Supplier: daftar nomor invoice dibuat otomatis dari unit,
   klik satu invoice = fokus ke unit invoice itu saja (riwayat pembayaran ikut hanya untuk unit terpilih). Fungsi murni. */
export const invKey = (j) => String((j && j.no_invoice_supplier) || "").trim();

/* Daftar invoice unik (urut kemunculan pertama), "" (tanpa invoice) paling akhir. */
export function daftarInvoice(jobs) {
  const m = new Map();
  (jobs || []).forEach((j) => {
    const k = invKey(j);
    const o = m.get(k) || { key: k, n: 0, total: 0, sisa: 0 };
    o.n += 1; o.total += j.total_harga || 0;
    o.sisa += j.sisa != null ? j.sisa : (j.total_harga || 0) - (j.total_terbayar || 0);
    m.set(k, o);
  });
  const arr = [...m.values()].filter((o) => o.key);
  if (m.has("")) arr.push(m.get(""));
  return arr;
}

/* Klik chip: kalau semua unit sedang dicentang (kondisi awal) → fokus ke invoice itu saja;
   selain itu tambah/lepas unit invoice itu dari pilihan. */
export function klikInvoice(jobs, sel, key) {
  const ids = (jobs || []).filter((j) => invKey(j) === key).map((j) => j.id);
  if ((jobs || []).every((j) => sel.has(j.id))) return new Set(ids);
  const next = new Set(sel);
  const on = ids.length > 0 && ids.every((id) => sel.has(id));
  ids.forEach((id) => (on ? next.delete(id) : next.add(id)));
  return next;
}

/* Chip tampil tercentang kalau semua unitnya terpilih DAN pilihan sudah dipersempit (bukan kondisi "semua"). */
export function invoiceAktif(jobs, sel, key) {
  const ids = (jobs || []).filter((j) => invKey(j) === key).map((j) => j.id);
  const semua = (jobs || []).every((j) => sel.has(j.id));
  return ids.length > 0 && !semua && ids.every((id) => sel.has(id));
}
