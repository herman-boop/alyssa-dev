/* eslint-disable */
/* Nomor dokumen dan riwayat transfer Selisih Harga. */


export function selisihAutoDocNo(d) {
  const now = d ? new Date(d) : new Date();
  return `RSH/AAL/${String(now.getDate()).padStart(2, "0")}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getFullYear()).slice(2)}/${now.getFullYear()}`;
}

/* Riwayat pembayaran = TRANSAKSI BANK aktual: 1 transfer (batch_id) yang dibagi ke beberapa tagihan = 1 baris. */
export function selisihPayments(tagihan) {
  const map = new Map(), order = [];
  (tagihan || []).forEach((tg) => (tg.payments || []).forEach((p) => {
    const key = p.batch_id || p.id;
    if (!map.has(key)) { map.set(key, { tanggal: p.tanggal || "", amount: 0 }); order.push(key); }
    const b = map.get(key);
    b.amount += Number(p.amount) || 0;
    if (!b.tanggal && p.tanggal) b.tanggal = p.tanggal;
  }));
  return order.map((k) => map.get(k)).sort((a, b) => String(a.tanggal).localeCompare(String(b.tanggal)));
}
