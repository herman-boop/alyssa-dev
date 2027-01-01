/* Baris "Buat" di kartu pesanan: klik Buat, klik dokumennya, jadi. Semua isian diambil dari pesanan. */
import { useEffect, useState } from "react";
import axios from "axios";
import { ClipboardList, FileText, IdCard, HandCoins, ReceiptText, Tags, Truck } from "lucide-react";
import BiayaUnit from "./BiayaUnit";
import { printPenawaran } from "./PenawaranCetak";
import "./cepat.css";

const ik = { size: 20, strokeWidth: 1.9, "aria-hidden": true };
const angka = (s) => Number(String(s || "").replace(/\D/g, "")) || 0;

/* Unit setipe digabung jadi satu baris penawaran (qty). */
export function barisPenawaran(order, harga) {
  const m = new Map(), rute = [order.asal_kota, order.tujuan_kota].filter(Boolean).join(" - ");
  (order.units?.length ? order.units : [{ ...order, unit_id: "legacy" }]).forEach((u) => {
    const tipe = [u.vehicle_type, u.tipe_model].filter(Boolean).join(" ") || "Kendaraan", h = harga[u.unit_id] || 0, k = `${tipe}|${h}`;
    if (m.has(k)) m.get(k).qty += 1; else m.set(k, { rute, tipe_kendaraan: tipe, harga_deal: h, qty: 1, options: [], selected: -1 });
  });
  return [...m.values()];
}

export default function BuatCepat({ order, api, headers, bolehInvoice, link, onInvoice, onSuratJalan, onKonversi }) {
  const [saran, setSaran] = useState(null), [tanya, setTanya] = useState(false), [harga, setHarga] = useState(""), [biaya, setBiaya] = useState(false);
  useEffect(() => { let hidup = true; axios.get(`${api}/admin/orders/${encodeURIComponent(order.order_id)}/saran-invoice`, { headers }).then((r) => hidup && setSaran(r.data)).catch(() => hidup && setSaran({ unit: {}, setelan: {} })); return () => { hidup = false; }; }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const unit = order.units?.length ? order.units : [{ ...order, unit_id: "legacy" }], adaTrip = !!order.trip_id;
  const cetakPenawaran = (isi) => {
    const s = saran?.setelan || {}, d = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
    printPenawaran(barisPenawaran(order, isi), { nama_pt: order.customer_nama || "", ttdNama: s.ttdNama || "", ttdJabatan: s.ttdJabatan || "", tanggal: d, insRate: "0.15", withPpn: !!s.withTax, taxIncl: !!s.taxInclusive, withPph: !!s.withPph23, mode: "final", catatan: "" }, { adminPin: headers["X-Admin-Pin"] || headers["x-admin-pin"] });
    setTanya(false);
  };
  const penawaran = () => { const u = saran?.unit || {}; if (unit.every((x) => u[x.unit_id])) cetakPenawaran(Object.fromEntries(unit.map((x) => [x.unit_id, u[x.unit_id].harga]))); else { const a = Object.values(u)[0]; setHarga(a ? String(a.harga) : ""); setTanya(true); } };
  const driver = () => window.open(`https://wa.me/?text=${encodeURIComponent(`Halo Pak${order.nama_driver ? ` ${order.nama_driver}` : ""}, tugas pengiriman:\n${[order.vehicle_type, order.nopol].filter(Boolean).join(" ")}\n${[order.asal_kota, order.tujuan_kota].filter(Boolean).join(" ke ")}\n\nBuka link ini untuk foto, checkpoint, dan BASTK:\n${window.location.origin}${link.driver}`)}`, "_blank", "noopener");
  const T = ({ I, t, k, on, mati }) => <button type="button" onClick={on} disabled={mati} data-testid={`buat-${k}`}><I {...ik} /><span>{t}</span></button>;
  return (
    <div className="bc" data-testid={`buat-${order.order_id}`} onClick={(e) => e.stopPropagation()}>
      <div className="bc-g">
        {bolehInvoice && <T I={ReceiptText} t="Invoice" k="invoice" on={onInvoice} />}
        <T I={FileText} t="Surat Jalan" k="sj" on={onSuratJalan} />
        <T I={Tags} t={saran ? "Penawaran" : "Memuat…"} k="penawaran" on={penawaran} mati={!saran} />
        {adaTrip ? <><T I={ClipboardList} t="BASTK" k="bastk" on={() => window.open(link.bastk, "_blank", "noopener")} /><T I={IdCard} t="Link Driver" k="driver" on={driver} /></> : <T I={Truck} t="Jadikan trip dulu untuk BASTK dan driver" k="trip" on={onKonversi} />}
        {bolehInvoice && <T I={HandCoins} t="Uang makan / biaya" k="biaya" on={() => setBiaya(true)} />}
      </div>
      {biaya && <BiayaUnit api={api} headers={headers} orderId={order.order_id} onTutup={() => setBiaya(false)} />}
      {tanya && <form className="bc-h" onSubmit={(e) => { e.preventDefault(); if (angka(harga) > 0) cetakPenawaran(Object.fromEntries(unit.map((x) => [x.unit_id, saran.unit[x.unit_id]?.harga || angka(harga)]))); }}>
        <label>Harga per unit (Rp){Object.keys(saran.unit).length ? "" : ", belum ada riwayat untuk rute ini"}<input autoFocus inputMode="numeric" value={angka(harga) ? angka(harga).toLocaleString("id-ID") : ""} onChange={(e) => setHarga(e.target.value)} data-testid="buat-harga" /></label><button type="submit" disabled={!angka(harga)} data-testid="buat-penawaran-ok">Cetak penawaran</button></form>}
    </div>);
}
