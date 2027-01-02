/* Lunas satu tombol (supplier dan invoice pelanggan): dilunasi dulu, dicocokkan dengan mutasi bank belakangan di daftar "Belum dicek". */
import { useCallback, useEffect, useState } from "react";
import axios from "axios";
import { Camera, Check, ChevronDown, ChevronUp, Undo2 } from "lucide-react";
import "./lunasCepat.css";

const ik = { size: 18, strokeWidth: 2, "aria-hidden": true };
const rp = (n) => `Rp\u00a0${Math.round(Number(n) || 0).toLocaleString("id-ID")}`;
const pesan = (e) => { const t = e?.response?.data?.detail; return typeof t === "string" ? t : "Belum tersimpan. Periksa koneksi lalu coba lagi."; };

/* isi = { items: [{supplier_id, project_id}] } atau { invoice: [id] } */
export function useLunas(api, headers, onUbah) {
  const [d, setD] = useState({ items: [], mulai: "" }), [kapan, setKapan] = useState("hari_ini"), [sibuk, setSibuk] = useState(false), [msg, setMsg] = useState(null);
  const muat = useCallback(() => axios.get(`${api}/admin/kas/lunas`, { headers }).then((r) => setD(r.data)).catch(() => {}), [api, headers]);
  useEffect(() => { muat(); }, [muat]);
  const jalan = async (fn) => { setSibuk(true); let ok = false; try { await fn(); ok = true; await muat(); onUbah?.(); } catch (e) { setMsg({ t: pesan(e), salah: true }); } setSibuk(false); return ok; };
  const lunas = (isi, nama) => jalan(async () => { const r = (await axios.post(`${api}/admin/kas/lunas`, { ...isi, kapan }, { headers })).data; setMsg({ t: `${nama} lunas, ${rp(r.total)}`, batch: r.batch }); });
  const putus = (xs, aksi, body = {}) => jalan(async () => { for (const x of xs) await axios.post(`${api}/admin/kas/lunas/${encodeURIComponent(x.supplier_id)}/${x.batch_id}/${aksi}`, body, { headers }); setMsg({ t: aksi === "batal" ? "Dibatalkan, tagihannya kembali" : "Sudah cocok" }); });
  const foto = (x, f) => jalan(async () => { const fd = new FormData(); fd.append("bukti", f); await axios.post(x.masuk ? `${api}/admin/doc-history/${x.supplier_id.slice(8)}/payments/${x.batch_id}/bukti` : `${api}/admin/suppliers/${x.supplier_id}/payments/${x.batch_id}/bukti`, fd, { headers }); setMsg({ t: "Bukti tersimpan" }); });
  const th = d.mulai.endsWith("-01-01") ? d.mulai.slice(0, 4) : d.mulai.split("-").reverse().join("/"), teksDulu = `sebelum ${th || "buka buku"}`;
  return { d, kapan, teksDulu, pesan: setMsg, segar: muat, teks: `Lunas ${kapan === "dulu" ? teksDulu : "hari ini"}`, setKapan: (k) => { setKapan(k); setMsg(null); }, sibuk, msg, lunas, putus, foto };
}

export function KapanBayar({ L, masuk }) {
  return <div className="lc-k" data-testid="lc-kapan"><span>Uangnya {masuk ? "masuk" : "dibayar"} kapan?</span><div role="group" aria-label="Kapan dibayar">
    {[["hari_ini", "Hari ini"], ["dulu", `S${L.teksDulu.slice(1)}`]].map(([k, l]) => <button type="button" key={k} className={L.kapan === k ? "on" : ""} aria-pressed={L.kapan === k} onClick={() => L.setKapan(k)} data-testid={`lc-${k}`}>{l}</button>)}</div>
    <small>{L.kapan === "dulu" ? "Saldo bank sekarang tidak berubah." : masuk ? "Saldo BCA PT bertambah." : "Saldo BCA PT berkurang."}</small></div>;
}

export function PesanLunas({ L }) {
  return L.msg && <div className={`lc-m${L.msg.salah ? " s" : ""}`} role={L.msg.salah ? "alert" : "status"} data-testid="lc-msg"><span>{L.msg.t}</span>{L.msg.batch && <button type="button" disabled={L.sibuk} onClick={() => L.putus(L.msg.batch, "batal")} data-testid="lc-undo"><Undo2 {...ik} />Batalkan</button>}</div>;
}

export function BelumDicek({ L, masuk }) {
  const [buka, setBuka] = useState(false), [tgl, setTgl] = useState({}), xs = L.d.items.filter((x) => !!x.masuk === !!masuk);
  if (!xs.length) return null;
  return <section className="lc-d" data-testid="lc-dicek"><button type="button" className="lc-j" aria-expanded={buka} onClick={() => setBuka(!buka)} data-testid="lc-buka"><span><b>Belum dicek ({xs.length})</b><small>{rp(xs.reduce((a, x) => a + x.total, 0))}, cocokkan dengan mutasi bank</small></span>{buka ? <ChevronUp {...ik} /> : <ChevronDown {...ik} />}</button>
    {buka && xs.map((x) => <article key={x.supplier_id + x.batch_id} data-testid="lc-baris"><div><b>{x.supplier}</b><small>{[x.no_faktur, x.unit.slice(0, 3).join(", ") + (x.unit.length > 3 ? ` +${x.unit.length - 3}` : "")].filter(Boolean).join(", ")}</small></div><strong>{rp(x.total)}</strong>
      <label>Tanggal di mutasi<input type="date" value={tgl[x.batch_id] ?? x.tanggal} onChange={(e) => setTgl({ ...tgl, [x.batch_id]: e.target.value })} /></label>
      <div className="lc-a"><label className="lc-f"><Camera {...ik} />Bukti<input type="file" accept="image/*,application/pdf" onChange={(e) => { if (e.target.files[0]) L.foto(x, e.target.files[0]); e.target.value = ""; }} /></label>
        <button type="button" disabled={L.sibuk} onClick={() => window.confirm("Batalkan? Tagihannya kembali belum lunas.") && L.putus([x], "batal")}>Batal</button>
        <button type="button" className="u" disabled={L.sibuk} onClick={() => L.putus([x], "cocok", { tanggal: tgl[x.batch_id] ?? x.tanggal })} data-testid="lc-cocok"><Check {...ik} />Cocok</button></div></article>)}</section>;
}
