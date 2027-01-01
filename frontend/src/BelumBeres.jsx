/* Daftar "Belum beres": yang menahan uang tampil di depan, tiap baris satu tombol untuk membereskannya. */
import { useCallback, useEffect, useState } from "react";
import axios from "axios";
import { CheckCircle2, ChevronDown, ChevronUp } from "lucide-react";
import { BelumDicek, KapanBayar, PesanLunas, useLunas } from "./LunasCepat";
import "./cepat.css";

const rp = (n) => `Rp\u00a0${Math.round(Number(n) || 0).toLocaleString("id-ID")}`;
const tgl = (s) => (s ? s.split("-").reverse().join("/") : "");
const JENIS = [["tagih", "Belum diinvoice"], ["bayar", "Belum dibayar"], ["hpp", "HPP kosong"]];

export default function BelumBeres({ api, headers, bolehInvoice, ringkas, versi, onPesanan, onBayar }) {
  const [d, setD] = useState(null), [err, setErr] = useState(""), [j, setJ] = useState(""), [n, setN] = useState(5), [sibuk, setSibuk] = useState("");
  const muat = useCallback(() => axios.get(`${api}/admin/belum-beres`, { headers }).then((r) => { setD(r.data); setErr(""); }).catch(() => setErr("Daftar Belum beres gagal dimuat.")), [api, headers]);
  const L = useLunas(api, headers, muat);
  useEffect(() => { muat(); }, [muat, versi]);
  if (err && !d) return <div className="bx-b" role="alert">{err} <button type="button" onClick={muat}>Coba lagi</button></div>;
  if (!d) return <div className="bx-b bx-rangka" role="status" aria-label="Memuat daftar Belum beres" />;
  const jenis = JENIS.filter(([k]) => bolehInvoice || k !== "bayar"), semua = jenis.reduce((a, [k]) => a + d[k].length, 0);
  const pilih = j || (ringkas ? "" : (jenis.find(([k]) => d[k].length) || [""])[0]), xs = pilih ? d[pilih] : [];
  const bayar = async (x) => { setSibuk(x.id); try { onBayar((await axios.get(`${api}/admin/doc-history/${x.id}`, { headers })).data); } catch { setErr("Invoice gagal dibuka. Coba lagi."); } setSibuk(""); };
  const tagihWa = (x) => window.open(`https://wa.me/?text=${encodeURIComponent(`Yth. ${x.customer},\n\nKami mengingatkan tagihan berikut:\nNo. Invoice: ${x.no}\nTanggal: ${tgl(x.tanggal)}${x.jatuh_tempo ? `\nJatuh tempo: ${tgl(x.jatuh_tempo)}` : ""}\nSisa tagihan: ${rp(x.sisa)}\n\nMohon informasinya jika sudah ditransfer. Terima kasih.\nPT Alyssa Auto Logistik`)}`, "_blank", "noopener");
  return (
    <section className="bx-b" aria-label="Belum beres" data-testid="belum-beres">
      <header><h2>{semua ? "Belum beres" : "Semua beres"}</h2><small>{d.hari} hari terakhir</small></header>
      {bolehInvoice && <><PesanLunas L={L} /><BelumDicek L={L} masuk /></>}
      {!semua ? <p className="bx-ok"><CheckCircle2 size={20} aria-hidden="true" />Tidak ada yang menunggu.</p> : <>
        <div className="bx-t">{jenis.map(([k, l]) => <button type="button" key={k} aria-pressed={pilih === k} className={`${pilih === k ? "on" : ""}${d[k].length ? "" : " nol"}`} onClick={() => { setJ(pilih === k && ringkas ? "" : k); setN(5); }} data-testid={`bb-j-${k}`}><b>{d[k].length}</b><span>{l}</span>{k === "bayar" && d.total_bayar > 0 && <em>{rp(d.total_bayar)}</em>}</button>)}</div>
        {err && <p role="alert">{err}</p>}
        {pilih === "bayar" && xs.length > 0 && <div style={{ marginTop: 12 }}><KapanBayar L={L} masuk /></div>}
        {xs.slice(0, n).map((x) => <article key={x.id || x.order_id} data-testid="bb-baris"><div><b>{x.customer}</b>{pilih === "bayar" ? <small>{x.no}, {tgl(x.tanggal)}{x.lewat ? <strong> lewat jatuh tempo</strong> : ""}</small> : <small>{[x.unit, x.rute].filter(Boolean).join(", ")}, {x.status === "DELIVERED" ? "sudah sampai" : "di jalan"}</small>}</div>
          {pilih === "bayar" ? <><span className="bx-n">{rp(x.sisa)}</span><span className="bx-a tiga"><button type="button" onClick={() => tagihWa(x)} data-testid="bb-wa">Tagih WA</button><button type="button" disabled={!!sibuk} onClick={() => bayar(x)} data-testid="bb-bayar">{sibuk === x.id ? "Membuka…" : "Bayar sebagian"}</button><button type="button" className="u" disabled={L.sibuk} onClick={() => L.lunas({ invoice: [x.id] }, x.no)} data-testid="bb-lunas">{L.teks}</button></span></>
            : <span className="bx-a"><button type="button" className="u" onClick={() => onPesanan(x, pilih === "tagih" && bolehInvoice ? "invoice" : pilih === "hpp" ? "hpp" : "buka")} data-testid="bb-kerja">{pilih === "hpp" ? "Isi HPP" : bolehInvoice ? "Buat invoice" : "Buka"}</button></span>}</article>)}
        {xs.length > 5 && <button type="button" className="bx-l" onClick={() => setN(n >= xs.length ? 5 : n + 20)}>{n >= xs.length ? <><ChevronUp size={18} aria-hidden="true" />Ringkas</> : <><ChevronDown size={18} aria-hidden="true" />{xs.length - n} lagi</>}</button>}</>}
    </section>);
}
