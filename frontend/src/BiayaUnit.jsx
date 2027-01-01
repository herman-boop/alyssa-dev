/* Biaya tambahan unit, input cepat: ketik 2 huruf, unit dan nama driver ditarik dari PO, tekan nominal, simpan.
   Tambahan = HPP unit itu. Jatah supplier = potong sisa tagihan supplier. Saldo bank berkurang otomatis. */
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import axios from "axios";
import { Camera, CircleCheck, X } from "lucide-react";
import { Sorot, saring } from "./Saran";
import "./sop.css";
import "./biayaUnit.css";

const ik = { size: 20, strokeWidth: 1.9, "aria-hidden": true };
const rp = (n) => `Rp\u00a0${(Number(n) || 0).toLocaleString("id-ID")}`, digit = (s) => String(s || "").replace(/\D/g, "").slice(0, 10);
const NOMINAL = [100000, 200000, 300000, 500000, 1000000], UNTUK = ["Uang makan", "Uang makan, mobil rusak", "Spare part", "Bengkel / servis", "Derek", "BBM", "Parkir / inap", "Tol"];
const kunci = () => (window.crypto?.randomUUID ? window.crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);
const judul = (u) => [u.nopol || u.no_rangka, u.unit].filter(Boolean).join(" ") || "Unit tanpa nopol", rute = (u) => [u.asal, u.tujuan].filter(Boolean).join(" ke ");

export default function BiayaUnit({ api, headers, orderId, penerima = "", onTutup, onSelesai }) {
  const [unit, setUnit] = useState(null), [q, setQ] = useState(""), [u, setU] = useState(null), [err, setErr] = useState(""), [sibuk, setSibuk] = useState(false), [beres, setBeres] = useState(null);
  const [f, setF] = useState({ nominal: "", catatan: "", kepada: "", job: "", foto: null }), key = useRef(kunci()), kotak = useRef(null);
  const pilih = (x) => { setU(x); setErr(""); setF((v) => ({ ...v, kepada: penerima || x.driver || "", job: "" })); };
  const muat = () => { setErr(""); axios.get(`${api}/admin/kas/biaya-unit`, { headers, params: orderId ? { order_id: orderId } : {} }).then((r) => { setUnit(r.data.unit); if (r.data.unit.length === 1) pilih(r.data.unit[0]); }).catch((e) => setErr(e?.response?.status === 403 ? "Akun ini tidak punya akses keuangan." : "Data PO belum bisa dimuat. Coba lagi.")); };
  useEffect(() => { muat(); const k = (e) => { if (e.key === "Escape" && !e.defaultPrevented) onTutup(); }; window.addEventListener("keydown", k); kotak.current?.focus(); return () => window.removeEventListener("keydown", k); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const opsi = useMemo(() => (unit || []).map((x) => ({ v: judul(x), sub: [x.customer, rute(x)].filter(Boolean).join(", "), cari: [x.nopol.replace(/\s/g, ""), x.no_rangka, x.customer, x.driver, rute(x)].join(" "), x })), [unit]);
  const tampil = q.trim() ? saring(opsi, q, 12) : orderId ? opsi : opsi.slice(0, 6);
  const tag = u?.tagihan.find((t) => t.job_id === f.job);
  const simpan = async (e) => {
    e.preventDefault();
    if (!f.kepada.trim()) { setErr("Nama penerima belum diisi."); return; }
    if (Number(digit(f.nominal)) < 1000) { setErr("Nominal belum diisi. Contoh 300.000."); return; }
    if (tag && Number(digit(f.nominal)) > tag.sisa) { setErr(`Lebih besar dari sisa tagihan ${tag.nama}, ${rp(tag.sisa)}.`); return; }
    setErr(""); setSibuk(true);
    const d = new FormData(); Object.entries({ key: key.current, order_id: u.order_id, unit_id: u.unit_id, cara: tag ? "jatah" : "tambahan", job_id: f.job, kepada: f.kepada, nominal: digit(f.nominal), catatan: f.catatan }).forEach(([k, v]) => d.append(k, v)); if (f.foto) d.append("bukti", f.foto);
    try { const r = await axios.post(`${api}/admin/kas/biaya-unit`, d, { headers, timeout: 60000 }); setBeres({ ...r.data, tag, n: digit(f.nominal) }); key.current = kunci(); onSelesai?.(); }
    catch (x) { const t = x?.response?.data?.detail; setErr(typeof t === "string" ? t : "Belum tersimpan. Tekan lagi, tidak akan dobel."); }
    setSibuk(false);
  };
  const Pil = ({ on, klik, children, t }) => <button type="button" className={on ? "on" : ""} aria-pressed={!!on} onClick={klik} data-testid={t}>{children}</button>;
  return createPortal(<div className="sop-latar bu-atas" onClick={onTutup}><div className="sop-kotak bu" role="dialog" aria-modal="true" aria-label="Biaya tambahan unit" tabIndex={-1} ref={kotak} onClick={(e) => e.stopPropagation()} data-testid="biaya-unit">
    <header><h2>Biaya tambahan unit</h2><button type="button" onClick={onTutup} aria-label="Tutup" data-testid="bu-tutup"><X {...ik} /></button></header>
    <div className="sop-gulir">
      {beres ? <div className="bu-ok" data-testid="bu-beres"><CircleCheck size={48} color="#146C43" aria-hidden="true" /><h3>Tersimpan, {rp(beres.n)}</h3><p>{beres.tag ? `Sisa tagihan ${beres.supplier} untuk ${judul(u)} berkurang.` : `Masuk HPP ${judul(u)}, atas nama ${beres.supplier}.`} Saldo bank ikut berkurang kalau kas otomatis menyala.{beres.foto_gagal ? " Fotonya gagal tersimpan." : ""}</p>
        <button type="button" onClick={() => { setBeres(null); setF({ nominal: "", catatan: "", kepada: penerima || u.driver || "", job: "", foto: null }); if (!orderId) { setU(null); setQ(""); } muat(); }}>Catat lagi</button><button type="button" className="u" onClick={onTutup}>Selesai</button></div>
      : !u ? <>{!unit && !err && <p role="status">Memuat unit dari PO…</p>}
        {unit && !orderId && <><h3>Unit yang mana?</h3><input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && q.trim() && tampil[0]) { e.preventDefault(); pilih(tampil[0].x); } }} autoFocus autoComplete="off" placeholder="2 huruf: nopol, pelanggan, driver" aria-label="Cari unit" data-testid="bu-cari" /></>}
        {unit && <div className="bu-l"><h3>{orderId ? "Unit yang mana?" : q.trim() ? "Hasil" : "PO terbaru"}</h3>{tampil.map(({ v, sub, x }) => <button type="button" key={x.order_id + x.unit_id} onClick={() => pilih(x)} data-testid="bu-unit"><b><Sorot teks={v} cari={q} /></b><small><Sorot teks={sub} cari={q} /></small></button>)}{!tampil.length && <p>{q.trim() ? "Tidak ada unit yang cocok. Coba nopol atau nama pelanggan." : "Belum ada unit di PO."}</p>}</div>}
        {err && <p className="sop-er" role="alert">{err} <button type="button" onClick={muat}>Coba lagi</button></p>}</>
      : <form className="bu-f" onSubmit={simpan}>
        <div className="bu-u" data-testid="bu-terpilih"><span><b>{judul(u)}</b><small>{[u.customer, rute(u)].filter(Boolean).join(", ")}</small></span>{unit.length > 1 && <button type="button" onClick={() => setU(null)}>Ganti</button>}</div>
        <h3>Berapa?</h3><div className="bu-p">{NOMINAL.map((n) => <Pil key={n} on={Number(digit(f.nominal)) === n} klik={() => setF({ ...f, nominal: String(n) })} t={`bu-n-${n}`}>{n >= 1e6 ? "1 juta" : `${n / 1000} ribu`}</Pil>)}</div>
        <input inputMode="numeric" aria-label="Nominal" placeholder="Atau ketik nominal" value={digit(f.nominal) ? Number(digit(f.nominal)).toLocaleString("id-ID") : ""} onChange={(e) => setF({ ...f, nominal: digit(e.target.value) })} data-testid="bu-nominal" />
        <h3>Untuk apa?</h3><div className="bu-p">{UNTUK.map((c) => <Pil key={c} on={f.catatan === c} klik={() => setF({ ...f, catatan: f.catatan === c ? "" : c })}>{c}</Pil>)}</div>
        <input aria-label="Catatan" maxLength={200} placeholder="Atau tulis sendiri" value={f.catatan} onChange={(e) => setF({ ...f, catatan: e.target.value })} data-testid="bu-catatan" />
        <h3>Ditransfer ke siapa?</h3><input aria-label="Nama penerima" maxLength={100} placeholder="Nama driver atau bengkel" value={f.kepada} onChange={(e) => { setErr(""); setF({ ...f, kepada: e.target.value }); }} data-testid="bu-kepada" />
        {u.tagihan.length > 0 && <><h3>Uangnya dari mana?</h3><div className="bu-l"><Pil on={!f.job} klik={() => setF({ ...f, job: "" })} t="bu-tambahan"><b>Tambahan dari kita</b><small>HPP unit ini bertambah</small></Pil>
          {u.tagihan.map((t) => <Pil key={t.job_id} on={f.job === t.job_id} klik={() => setF({ ...f, job: t.job_id })} t={`bu-jatah-${t.job_id}`}><b>Potong jatah {t.nama}</b><small>Sisa {rp(t.sisa)}{t.rute ? `, ${t.rute}` : ""}. Pastikan {t.nama} sudah setuju.</small></Pil>)}</div></>}
        <label className="bu-foto"><Camera {...ik} />{f.foto ? f.foto.name.slice(0, 28) : "Foto bukti transfer (boleh nanti)"}<input type="file" accept="image/*,application/pdf" onChange={(e) => setF({ ...f, foto: e.target.files[0] || null })} /></label>
        {err && <p className="sop-er" role="alert" data-testid="bu-err">{err}</p>}
        <button type="submit" className="u" disabled={sibuk} data-testid="bu-simpan">{sibuk ? "Menyimpan…" : `Simpan, sudah ditransfer${digit(f.nominal) ? ` ${rp(digit(f.nominal))}` : ""}`}</button>
      </form>}
    </div></div></div>, document.body);
}
