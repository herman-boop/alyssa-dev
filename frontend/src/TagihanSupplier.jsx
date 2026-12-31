/* Halaman supplier (/tagihan/{token}, tanpa login): isi tagihan sendiri, lalu KIRIM. Tagihan menunggu diterima admin.
   Tipe + rute yang pernah dikirim jadi tombol input cepat. Isian disimpan di HP sampai terkirim, dan kiriman ulang tidak dobel (kunci sama). */
import { useEffect, useMemo, useRef, useState } from "react";
import axios from "axios";
import { CircleCheck, Plus, Send, Trash2 } from "lucide-react";
import "./tagihanSupplier.css";

const API = `${process.env.REACT_APP_BACKEND_URL || ""}/api`;
const ik = { size: 18, strokeWidth: 2, "aria-hidden": true };
const digit = (s) => String(s || "").replace(/\D/g, "").replace(/^0+/, "").slice(0, 10);
const ribu = (s) => (digit(s) ? Number(digit(s)).toLocaleString("id-ID") : "");
const rp = (n) => "Rp\u00a0" + (Number(n) || 0).toLocaleString("id-ID");
const acak = () => (window.crypto && window.crypto.randomUUID ? window.crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);
const kosong = (x) => ({ k: acak(), tipe: "", unit: "", asal: "", tujuan: "", harga: "", ...x });
const terisi = (b) => !!(b.tipe.trim() || b.unit.trim() || digit(b.harga));
const STATUS = { menunggu: "Menunggu diperiksa", diterima: "Diterima", ditolak: "Ditolak" };
/* 2800000 -> "2,8 juta": supaya salah ketik nol langsung kelihatan. */
export const bacaHarga = (s) => { const n = Number(digit(s)); if (!n) return ""; const f = (x) => x.toLocaleString("id-ID", { maximumFractionDigits: 3 }); return n >= 1e9 ? `${f(n / 1e9)} miliar` : n >= 1e6 ? `${f(n / 1e6)} juta` : n >= 1e3 ? `${f(n / 1e3)} ribu` : `${n} rupiah`; };

export default function TagihanSupplier() {
  const token = useMemo(() => window.location.pathname.replace(/^\/tagihan\//, "").replace(/\/$/, ""), []), simpanan = `tagihan-${token}`;
  const awal = useMemo(() => { try { const d = JSON.parse(localStorage.getItem(simpanan)); if (d && Array.isArray(d.baris) && d.baris.length && d.key) return d; } catch { /* rusak: mulai kosong */ } return null; }, [simpanan]);
  const [data, setData] = useState(null), [mati, setMati] = useState(""), [err, setErr] = useState(""), [sibuk, setSibuk] = useState(false), [hasil, setHasil] = useState(null);
  const [baris, setBaris] = useState(() => (awal ? awal.baris.map(kosong) : [kosong()])), [catatan, setCatatan] = useState((awal && awal.catatan) || "");
  const key = useRef((awal && awal.key) || acak());
  const muat = () => axios.get(`${API}/tagihan-supplier/${encodeURIComponent(token)}`, { timeout: 20000 }).then((r) => { setData(r.data); setMati(""); })
    .catch((e) => setMati(e.response && e.response.status === 404 ? "Link ini tidak berlaku. Minta link baru ke PT Alyssa Auto Logistik." : "Belum tersambung. Periksa sinyal lalu coba lagi."));
  useEffect(() => { muat(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { try { if (baris.some(terisi)) localStorage.setItem(simpanan, JSON.stringify({ key: key.current, baris, catatan })); else localStorage.removeItem(simpanan); } catch { /* penyimpanan HP penuh/diblokir */ } }, [baris, catatan, simpanan]);
  const ubah = (k, p) => { setErr(""); setBaris((bs) => bs.map((b) => (b.k === k ? { ...b, ...p } : b))); };
  const cepat = (c) => { setErr(""); setBaris((bs) => [...bs.filter(terisi), kosong({ tipe: c.tipe, asal: c.asal, tujuan: c.tujuan, harga: c.harga ? String(c.harga) : "" })]); };
  const isi = baris.filter(terisi), total = isi.reduce((a, b) => a + (Number(digit(b.harga)) || 0), 0);
  const kirim = async () => {
    if (!isi.length) { setErr("Isi minimal 1 unit."); return; }
    for (const [i, b] of isi.entries()) {
      if (!b.tipe.trim()) { setErr(`Unit ${i + 1}: tipe belum diisi.`); return; }
      if (!digit(b.harga)) { setErr(`Unit ${i + 1}: harga belum diisi.`); return; }
      if (Number(digit(b.harga)) < 10000) { setErr(`Unit ${i + 1}: harga ${rp(digit(b.harga))} terlalu kecil. Tulis lengkap, contoh 350.000.`); return; }
    }
    setErr(""); setSibuk(true);
    try {
      const r = await axios.post(`${API}/tagihan-supplier/${encodeURIComponent(token)}`, { key: key.current, catatan, items: isi.map((b) => ({ tipe: b.tipe, unit: b.unit, asal: b.asal, tujuan: b.tujuan, harga: Number(digit(b.harga)) })) }, { timeout: 30000 });
      setHasil(r.data.tagihan); key.current = acak(); setBaris([kosong()]); setCatatan(""); window.scrollTo(0, 0); muat();
    } catch (e) { const d = e.response && e.response.data && e.response.data.detail; setErr(typeof d === "string" ? d : "Belum terkirim. Periksa sinyal lalu tekan KIRIM lagi, tagihan tidak akan dobel."); }
    setSibuk(false);
  };
  const kabari = () => window.open(`https://wa.me/?text=${encodeURIComponent(`Tagihan dari ${data ? data.nama : ""} sudah dikirim lewat link: ${hasil.items.length} baris, total ${rp(hasil.total)}. Mohon dicek.`)}`, "_blank", "noopener");
  const kepala = <header><div><p>Tagihan ke PT Alyssa Auto Logistik</p><h1>{data ? data.nama : "Memuat…"}</h1></div></header>;

  if (mati && !data) return <div className="ts"><main><div className="k ok" role="alert" data-testid="ts-mati"><p>{mati}</p><button type="button" onClick={muat}>Coba lagi</button></div></main></div>;
  if (hasil) return (
    <div className="ts">{kepala}<main><div className="k ok" data-testid="ts-selesai"><CircleCheck size={52} color="#146C43" aria-hidden="true" /><h1>Tagihan terkirim</h1><div>{hasil.items.length} baris, total <b>{rp(hasil.total)}</b></div><p className="m">Menunggu diperiksa PT Alyssa Auto Logistik.</p>
      <button type="button" className="u" onClick={kabari}><Send {...ik} />Kabari lewat WhatsApp</button><button type="button" onClick={() => setHasil(null)} data-testid="ts-lagi"><Plus {...ik} />Isi tagihan lagi</button></div></main></div>);
  return (
    <div className="ts">{kepala}<main>
      {data && data.cepat.length > 0 && <><h2>Input cepat</h2><div className="cp" data-testid="ts-cepat">{data.cepat.map((c, i) => <button type="button" key={i} onClick={() => cepat(c)}>{c.tipe}<small>{[c.asal, c.tujuan].filter(Boolean).join(" ke ")}{c.harga ? ` ${rp(c.harga)}` : ""}</small></button>)}</div></>}
      {baris.map((b, i) => (
        <section className="k" key={b.k} aria-label={`Unit ${i + 1}`} data-testid="ts-baris">
          <div className="kh"><span>Unit {i + 1}</span>{baris.length > 1 && <button type="button" className="ik" aria-label={`Hapus unit ${i + 1}`} onClick={() => setBaris((bs) => bs.filter((x) => x.k !== b.k))}><Trash2 {...ik} /></button>}</div>
          <label style={{ marginTop: 0 }}>Tipe<input value={b.tipe} maxLength={120} placeholder="Contoh: Hino box 4 roda" onChange={(e) => ubah(b.k, { tipe: e.target.value })} data-testid={`ts-tipe-${i}`} /></label>
          <label>No. Pol / No. Rangka<input value={b.unit} maxLength={40} autoCapitalize="characters" autoComplete="off" onChange={(e) => ubah(b.k, { unit: e.target.value.toUpperCase() })} data-testid={`ts-unit-${i}`} /></label>
          <div className="g"><label>Asal<input value={b.asal} maxLength={120} onChange={(e) => ubah(b.k, { asal: e.target.value })} data-testid={`ts-asal-${i}`} /></label><label>Tujuan<input value={b.tujuan} maxLength={120} onChange={(e) => ubah(b.k, { tujuan: e.target.value })} data-testid={`ts-tujuan-${i}`} /></label></div>
          <label>Harga deal (Rp)<input inputMode="numeric" value={ribu(b.harga)} placeholder="Contoh: 350.000" onChange={(e) => ubah(b.k, { harga: digit(e.target.value) })} data-testid={`ts-harga-${i}`} /></label>
          {digit(b.harga) && <p className="bc">{bacaHarga(b.harga)}</p>}
        </section>))}
      <button type="button" style={{ width: "100%", marginTop: 14 }} disabled={baris.length >= 50} onClick={() => setBaris((bs) => [...bs, kosong({ asal: bs[bs.length - 1].asal })])} data-testid="ts-tambah"><Plus {...ik} />Tambah unit atau biaya lain</button>
      <label>Catatan (boleh kosong)<textarea rows={2} maxLength={300} value={catatan} onChange={(e) => setCatatan(e.target.value)} /></label>
      {data && data.riwayat.length > 0 && <><h2>Kiriman terakhir</h2><div className="k" style={{ marginTop: 0 }} data-testid="ts-riwayat">{data.riwayat.map((t) => <div className="rw" key={t.id}><div><span className={`s-${t.status}`}>{STATUS[t.status] || t.status}</span><span className="m">{new Date(t.created_at).toLocaleDateString("id-ID", { timeZone: "Asia/Jakarta", day: "2-digit", month: "short", year: "numeric" })}, {t.items.length} baris{t.alasan ? `. Alasan: ${t.alasan}` : ""}</span></div><b>{rp(t.total)}</b></div>)}</div></>}
    </main>
    <div className="ts-bar"><div>{err && <div className="er" style={{ margin: "0 0 10px" }} role="alert" data-testid="ts-err">{err}</div>}<div className="tt"><span>{isi.length} baris</span><span data-testid="ts-total">{rp(total)}</span></div><button type="button" className="u" onClick={kirim} disabled={sibuk || !data} data-testid="ts-kirim"><Send {...ik} />{sibuk ? "Mengirim…" : "KIRIM"}</button></div></div>
    </div>);
}
