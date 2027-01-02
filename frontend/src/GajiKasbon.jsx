/* Gaji mingguan dan potongan kasbon. Gaji diisi sekali lalu diingat, potongannya dihitung dari sisa kasbon, tinggal disetujui.
   Setelah disetujui muncul di Link Keuangan untuk ditransfer. */
import { useState } from "react";
import { Check, ChevronDown, ChevronUp, Wallet } from "lucide-react";
import "./gajiKasbon.css";

const ik = { size: 18, strokeWidth: 2, "aria-hidden": true };
const rp = (n) => `Rp\u00a0${Math.round(Number(n) || 0).toLocaleString("id-ID")}`;
const digit = (s) => String(s ?? "").replace(/\D/g, "").slice(0, 11), ribu = (s) => (digit(s) ? Number(digit(s)).toLocaleString("id-ID") : "");
const STATUS = { menunggu: "menunggu persetujuan di bawah", disetujui: "disetujui, belum ditransfer", ditransfer: "selesai" };

export default function GajiKasbon({ d, akun, bawaan, pw, setPw, sibuk, onBayar }) {
  const [buka, setBuka] = useState(false), [isi, setIsi] = useState({}), [rek, setRek] = useState("");
  const beres = d.orang.every((o) => o.minggu_ini && o.minggu_ini.status === "ditransfer"), kasbon = d.orang.reduce((a, o) => a + o.kasbon, 0), akunId = rek || bawaan;
  const P = (o) => { const x = isi[o.orang] || {}, gaji = x.gaji ?? String(o.gaji || ""), g = Number(digit(gaji)) || 0; const saran = o.gaji ? o.saran_potong : Math.min(Math.ceil(o.kasbon / 4), Math.floor(g / 2)); const potong = x.potong ?? String(Math.max(0, saran) || ""); return { gaji, potong, g, p: Number(digit(potong)) || 0 }; };
  const ubah = (o, v) => setIsi((s) => ({ ...s, [o.orang]: { ...(s[o.orang] || {}), ...v } }));
  return <div className="gk" data-testid="gaji">
    <button type="button" className="gk-j" aria-expanded={buka} onClick={() => setBuka(!buka)} data-testid="gaji-buka"><Wallet {...ik} /><span><b>Gaji dan kasbon</b><small>{beres ? "Minggu ini selesai" : `Minggu ${d.minggu}`}{kasbon > 0 ? `, sisa kasbon ${rp(kasbon)}` : ""}</small></span>{buka ? <ChevronUp {...ik} /> : <ChevronDown {...ik} />}</button>
    {buka && <div className="gk-i">
      {!beres && <div className="gk-g"><label>Dari rekening<select value={akunId} onChange={(e) => setRek(e.target.value)}>{akun.map((a) => <option key={a.id} value={a.id}>{a.nama}</option>)}</select></label><label>Password ACC Dana<input type="password" autoComplete="off" value={pw} onChange={(e) => setPw(e.target.value)} data-testid="gaji-pw" /></label></div>}
      {d.orang.map((o) => { const x = P(o), m = o.minggu_ini, lebih = x.p > o.kasbon ? "Potongan lebih besar dari sisa kasbon." : x.p > x.g ? "Potongan lebih besar dari gajinya." : ""; return <section key={o.orang} data-testid={`gaji-${o.orang}`}>
        <h4>{o.orang}{m && <em className={m.status}>{STATUS[m.status]}</em>}</h4>
        {m ? <dl><dt>Gaji</dt><dd>{rp(m.nominal + m.potong)}</dd>{m.potong > 0 && <><dt>Potong kasbon</dt><dd>- {rp(m.potong)}</dd></>}<dt><b>Ditransfer</b></dt><dd><b>{rp(m.nominal)}</b></dd><dt>Sisa kasbon</dt><dd>{rp(o.kasbon)}</dd></dl> : <>
          <div className="gk-g"><label>Gaji per minggu<input inputMode="numeric" value={ribu(x.gaji)} placeholder="Isi sekali, nanti diingat" onChange={(e) => ubah(o, { gaji: digit(e.target.value) })} data-testid={`gaji-isi-${o.orang}`} /></label>
            {o.kasbon > 0 && <label>Potong kasbon (sisa {rp(o.kasbon)})<input inputMode="numeric" value={ribu(x.potong)} placeholder="0" onChange={(e) => ubah(o, { potong: digit(e.target.value) })} data-testid={`gaji-potong-${o.orang}`} /></label>}</div>
          {lebih && <p role="alert">{lebih}</p>}
          <button type="button" className="u" disabled={!!sibuk || !x.g || !!lebih} onClick={() => onBayar({ orang: o.orang, gaji: x.gaji, potong: o.kasbon > 0 ? x.potong : "", akun_id: akunId })} data-testid={`gaji-ok-${o.orang}`}><Check {...ik} />{x.g && x.g === x.p ? "Setujui, lunasi kasbon" : `Setujui, transfer ${rp(Math.max(0, x.g - x.p))}`}</button></>}
        {(o.bulan.gaji > 0 || o.bulan.kasbon > 0) && <small className="gk-b">Bulan ini: gaji {rp(o.bulan.gaji)}, kasbon diambil {rp(o.bulan.kasbon)}, dipotong {rp(o.bulan.potong)}</small>}
      </section>; })}
    </div>}</div>;
}
