/* Buku Besar otomatis. Alur layar (ui-ux-pro-max: app shell + filterable table + detail panel): periode -> laba berjenjang -> per produk ->
   yang perlu dicek -> daftar akun -> panel rincian. Semua angka dari GET /admin/kas/buku-besar; tidak ada jurnal yang diketik. */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import axios from "axios";
import { AlertTriangle, CheckCircle2, ChevronRight, FileText, Pencil, Settings2, X } from "lucide-react";
import DokModal from "./DokModal";
import { hariIni, tgl } from "./dokumen";
import { modelBukuBesar } from "./modelLaporan";
import "./supplierPusat.css";
import "./bukuBesar.css";

const API = `${process.env.REACT_APP_BACKEND_URL || ""}/api`;
const ik = { size: 18, strokeWidth: 1.9, "aria-hidden": true };
const rp = (n) => `${n < 0 ? "-" : ""}Rp\u00a0${Math.abs(Math.round(Number(n) || 0)).toLocaleString("id-ID")}`;
const ang = (n) => (n ? Math.abs(n).toLocaleString("id-ID") : "0");
const KREDIT = ["hutang", "modal", "pendapatan"];          // akun yang saldo normalnya kredit: ditampilkan positif
export const tampil = (a, n) => (KREDIT.includes(a.kelompok) ? -n : n) || 0;
const bulan = (n = 0) => { const [y, m] = hariIni().split("-").map(Number), f = (d) => d.toISOString().slice(0, 10); return [f(new Date(Date.UTC(y, m - 1 + n, 1))), f(new Date(Date.UTC(y, m + n, 0)))]; };
const CEK = {
  "9-100": ["Pembayaran belum ketemu kasnya", "Ada pembayaran yang dicatat tapi tidak mengurangi atau menambah rekening mana pun. Nyalakan kas otomatis, atau buat akun Kas tunai untuk pembayaran tunai."],
  "9-200": ["Uang keluar/masuk tanpa keterangan akun", "Dicatat manual lewat + Masuk / + Keluar di Kas & Bank. Kalau itu biaya atau bayar supplier, batalkan di sana lalu catat di menu Biaya atau Supplier."],
  "9-300": ["Transfer supplier belum dicatat pelunasannya", "Uangnya sudah keluar lewat Link Keuangan. Catat pelunasan dengan nominal yang sama di menu Supplier, tab Pembayaran."],
  "9-400": ["Kompensasi unit dari supplier", "Hutang lunas dengan unit, bukan uang. Cukup diketahui."],
  "4-900": ["Pendapatan belum tahu produknya", "Pesanannya belum punya leg rute. Isi Route Leg: ada kapal = Kapal Laut, lewat darat = Self Drive."],
  "5-900": ["HPP belum tahu produknya", "Unit supplier ini tidak cocok dengan pesanan mana pun. Samakan nopol atau no. rangkanya dengan pesanan."],
};

export default function BukuBesarPage() {
  const headers = useMemo(() => ({ "x-admin-pin": localStorage.getItem("aal_admin_pin") || "" }), []);
  const [f, setF] = useState(() => { const [a, b] = bulan(0); return { dari: a, sampai: b }; }), [d, setD] = useState(null), [err, setErr] = useState(""), [muatLagi, setMuatLagi] = useState(false);
  const [pilih, setPilih] = useState(""), [rinci, setRinci] = useState(null), [cetak, setCetak] = useState(false), [atur, setAtur] = useState(null), [sibuk, setSibuk] = useState(false), [toast, setToast] = useState("");
  const jam = useRef(null), ke = useRef(0), flash = (m) => { clearTimeout(jam.current); setToast(m); jam.current = setTimeout(() => setToast(""), 3200); };
  const ambil = useCallback(async () => {
    const n = ++ke.current; setMuatLagi(true);
    try { const r = await axios.get(`${API}/admin/kas/buku-besar`, { headers, params: f }); if (n === ke.current) { setD(r.data); setErr(""); } }
    catch (e) { if (n === ke.current) setErr(e?.response?.status === 403 ? "Buku Besar hanya untuk Pemilik dan Keuangan." : "Buku Besar belum bisa dimuat. Periksa koneksi lalu coba lagi."); }
    if (n === ke.current) setMuatLagi(false);
  }, [headers, f]);
  useEffect(() => { ambil(); }, [ambil]);
  useEffect(() => () => clearTimeout(jam.current), []);
  const buka = async (kode) => { setPilih(kode); setRinci(null); try { setRinci((await axios.get(`${API}/admin/kas/buku-besar`, { headers, params: { ...f, akun: kode } })).data.rinci); } catch { setPilih(""); flash("Rincian gagal dimuat. Coba lagi."); } };
  const simpan = async () => {
    setSibuk(true);
    try { const r = await axios.post(`${API}/admin/kas/buku-besar/setelan`, atur, { headers }); setAtur(null); flash(atur.aktif ? `Kas otomatis menyala, ${r.data.kas.dibuat || 0} transaksi dicatat ke rekening` : "Setelan tersimpan"); await ambil(); }
    catch (e) { const t = e?.response?.data?.detail; flash(typeof t === "string" ? t : "Gagal menyimpan. Coba lagi."); }
    setSibuk(false);
  };
  const gantiNama = async (a) => { const nama = window.prompt(`Nama akun (kosongkan untuk kembali ke "${a.asli}"):`, a.nama); if (nama === null) return; try { await axios.post(`${API}/admin/kas/buku-besar/setelan`, { kode: a.kode, nama }, { headers }); flash("Nama akun diganti"); ambil(); buka(a.kode); } catch (e) { flash(e?.response?.data?.detail || "Gagal mengganti nama"); } };
  const buat = useCallback(() => modelBukuBesar(d, tampil), [d]);
  const P = [["Bulan ini", ...bulan(0)], ["Bulan lalu", ...bulan(-1)], ["Tahun ini", `${hariIni().slice(0, 4)}-01-01`, `${hariIni().slice(0, 4)}-12-31`]];

  if (err && !d) return <div className="sp"><div className="sp-err" role="alert">{err}<button type="button" onClick={ambil}>Coba lagi</button></div></div>;
  if (!d) return <div className="sp" role="status" aria-label="Memuat">{[0, 1, 2].map((i) => <div key={i} className="sp-rangka" />)}</div>;
  if (!d.mulai) return <div className="sp"><div className="sp-kosong" data-testid="bb-belum"><FileText size={28} strokeWidth={1.6} aria-hidden="true" /><b>Buka buku dulu</b><p>Buka Kas & Bank, tekan Buka buku baru, lalu isi saldo rekening. Setelah itu Buku Besar terisi sendiri.</p></div></div>;
  const R = d.ringkas, maks = Math.max(R.pendapatan, R.hpp + R.biaya + R.investor, 1), L = [["Pendapatan", R.pendapatan, 0, "in"], ["HPP", -R.hpp, R.pendapatan - R.hpp, "out"], ["Biaya", -R.biaya, R.laba_kotor - R.biaya, "out"], ["Beban Investor", -R.investor, R.laba_bersih, "out"]];
  const bar = (v, akhir) => { const a = Math.max(0, akhir), b = Math.max(0, akhir + Math.abs(v)); return { left: `${Math.min(100, (a / maks) * 100)}%`, width: `${Math.max(v ? 1 : 0, Math.min(100, ((b - a) / maks) * 100))}%` }; };

  return (
    <div className="sp bb" data-testid="buku-besar" aria-busy={muatLagi}>
      <div className="sp-chip" role="group" aria-label="Periode">{P.map(([l, a, b]) => <button type="button" key={l} className={f.dari === a && f.sampai === b ? "on" : ""} aria-pressed={f.dari === a && f.sampai === b} onClick={() => setF({ dari: a, sampai: b })}>{l}</button>)}</div>
      <div className="sp-tgl"><label>Dari<input type="date" value={f.dari} min={d.mulai} onChange={(e) => setF({ ...f, dari: e.target.value })} /></label><label>Sampai<input type="date" value={f.sampai} onChange={(e) => setF({ ...f, sampai: e.target.value })} /></label></div>
      <div className="sp-aksi"><button type="button" onClick={() => setAtur({ aktif: d.setelan.aktif || !d.setelan.akun_id, akun_id: d.setelan.akun_id || (d.rekening.find((a) => a.buku && /bca/i.test(a.nama)) || d.rekening.find((a) => a.buku) || {}).id || "", piutang_awal: d.setelan.piutang_awal ? String(d.setelan.piutang_awal) : "", password: "" })} data-testid="bb-atur"><Settings2 {...ik} />Kas otomatis: {d.setelan.aktif ? "menyala" : "mati"}</button><button type="button" className="sp-u" onClick={() => setCetak(true)} data-testid="bb-cetak"><FileText {...ik} />Cetak / Export</button></div>
      {(err || d.galat) && <div className="sp-err" role="alert">{err || "Kas otomatis gagal berjalan. Angka kas bisa belum lengkap."}<button type="button" onClick={ambil}>Coba lagi</button></div>}

      {atur && <section className="bb-k" aria-label="Setelan kas otomatis" data-testid="bb-form">
        <h2>Kas otomatis</h2><p>Setiap bayar supplier, catat biaya, dan terima uang pelanggan langsung mengurangi atau menambah rekening yang dipilih. Berlaku sejak buka buku, transaksi lama tidak disentuh.</p>
        <label className="bb-cek"><input type="checkbox" checked={atur.aktif} onChange={(e) => setAtur({ ...atur, aktif: e.target.checked })} data-testid="bb-aktif" />Nyalakan kas otomatis</label>
        <div className="bb-f"><label>Rekening yang dipakai membayar<select value={atur.akun_id} disabled={!atur.aktif} onChange={(e) => setAtur({ ...atur, akun_id: e.target.value })} data-testid="bb-akun"><option value="">Pilih rekening</option>{d.rekening.map((a) => <option key={a.id} value={a.id} disabled={!a.buku}>{a.nama}{a.buku ? "" : " (belum buka buku)"}</option>)}</select></label>
          <label>Tagihan pelanggan saat buku dibuka (Rp)<input inputMode="numeric" value={atur.piutang_awal ? Number(atur.piutang_awal).toLocaleString("id-ID") : ""} placeholder="0" onChange={(e) => setAtur({ ...atur, piutang_awal: e.target.value.replace(/\D/g, "").slice(0, 13) })} data-testid="bb-piutang" /></label>
          <label>Password ACC Dana<input type="password" autoComplete="off" value={atur.password} onChange={(e) => setAtur({ ...atur, password: e.target.value })} data-testid="bb-pw" /></label></div>
        <div className="sp-aksi" style={{ margin: 0 }}><button type="button" className="sp-u" disabled={sibuk} onClick={simpan} data-testid="bb-simpan">{sibuk ? "Menyimpan…" : "Simpan"}</button><button type="button" onClick={() => setAtur(null)}>Batal</button></div></section>}

      <section className="bb-k" aria-label="Laba rugi periode ini">
        <div className="bb-laba"><span>{R.laba_bersih < 0 ? "Rugi bersih" : "Laba bersih"}</span><b className={R.laba_bersih < 0 ? "m" : "h"} data-testid="bb-laba">{rp(R.laba_bersih)}</b><small>{tgl(d.dari)} sampai {d.sampai ? tgl(d.sampai) : "sekarang"}</small></div>
        {L.map(([l, v, akhir, c]) => <div className="bb-w" key={l}><span>{l}</span><i aria-hidden="true"><i className={c} style={bar(v, akhir)} /></i><b>{v < 0 ? "- " : ""}{rp(Math.abs(v))}</b></div>)}
      </section>

      {d.produk.length > 0 && <section className="bb-k"><h2>Untung per produk</h2><div className="bb-p">{d.produk.map((x) => <div key={x.nama} data-testid="bb-produk"><b>{x.nama}</b><dl><dt>Pendapatan</dt><dd>{rp(x.pendapatan)}</dd><dt>HPP</dt><dd>{rp(x.hpp)}</dd><dt>{x.untung < 0 ? "Rugi" : "Untung"}{x.pendapatan > 0 ? ` (${Math.round((x.untung / x.pendapatan) * 100)}%)` : ""}</dt><dd className={x.untung < 0 ? "m" : "h"}>{rp(x.untung)}</dd></dl></div>)}</div></section>}

      {d.cek.length > 0 && <section className="bb-k bb-warn" data-testid="bb-cek"><h2><AlertTriangle {...ik} />Perlu dicek ({d.cek.length})</h2>{d.cek.map((x) => <button type="button" key={x.kode} onClick={() => buka(x.kode)}><span><b>{(CEK[x.kode] || [x.nama])[0]}</b><small>{(CEK[x.kode] || [])[1]}</small></span><em>{rp(Math.abs(x.jumlah))}</em><ChevronRight {...ik} /></button>)}</section>}

      <section aria-label="Daftar akun"><div className="bb-j"><h2>Daftar akun</h2><span className={d.seimbang ? "h" : "m"} data-testid="bb-seimbang">{d.seimbang ? <CheckCircle2 {...ik} /> : <AlertTriangle {...ik} />}{d.seimbang ? "Seimbang" : "Tidak seimbang, kabari pembuat aplikasi"}</span></div>
        <div className="sp-tb"><table className="keep-table" data-testid="bb-tabel"><thead><tr><th>Akun</th><th>Saldo awal</th><th>Debit</th><th>Kredit</th><th>Saldo akhir</th></tr></thead>
          {d.kelompok.map(([g, l]) => { const xs = d.akun.filter((a) => a.kelompok === g && (g !== "cek" || a.akhir)); return xs.length ? <tbody key={g}><tr className="bb-g"><th colSpan={5} scope="colgroup">{l}</th></tr>{xs.map((a) => <tr key={a.kode}><td><button type="button" onClick={() => buka(a.kode)} data-testid={`bb-a-${a.kode}`}>{a.nama}<ChevronRight {...ik} /></button></td><td data-l="Saldo awal">{rp(tampil(a, a.awal))}</td><td data-l="Debit">{ang(a.debit)}</td><td data-l="Kredit">{ang(a.kredit)}</td><td data-l="Saldo akhir"><b>{rp(tampil(a, a.akhir))}</b></td></tr>)}</tbody> : null; })}</table></div>
        <p className="sp-ket">Mulai dihitung sejak buka buku {tgl(d.mulai)}. Hanya PT dan transaksi yang entitasnya belum diisi; CV tidak dicampur.</p></section>

      {pilih && createPortal(<Rinci r={rinci} f={d} onClose={() => setPilih("")} onNama={gantiNama} />, document.body)}
      {cetak && <DokModal judul="Buku Besar" buat={buat} onClose={() => setCetak(false)} />}
      {toast && <div className="sp-toast" role="status" data-testid="bb-toast">{toast}</div>}
    </div>);
}

function Rinci({ r, f, onClose, onNama }) {
  const tutup = useRef(null), [n, setN] = useState(150);
  useEffect(() => { const asal = document.activeElement, k = (e) => { if (e.key === "Escape") onClose(); }; tutup.current?.focus(); window.addEventListener("keydown", k); return () => { window.removeEventListener("keydown", k); asal?.focus?.(); }; }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const a = r && r.akun, xs = r ? [...r.baris].reverse() : [];
  return (
    <div className="bb-latar" onClick={onClose}><aside className="bb-panel" role="dialog" aria-modal="true" aria-label={a ? a.nama : "Rincian akun"} onClick={(e) => e.stopPropagation()} data-testid="bb-rinci">
      <header><div><h2>{a ? a.nama : "Memuat…"}</h2><small>{tgl(f.dari)} sampai {f.sampai ? tgl(f.sampai) : "sekarang"}</small></div>{a && !/^(K:|6:)/.test(a.kode) && <button type="button" onClick={() => onNama(a)} aria-label="Ganti nama akun" data-testid="bb-nama"><Pencil {...ik} /></button>}<button type="button" ref={tutup} onClick={onClose} aria-label="Tutup" data-testid="bb-tutup"><X {...ik} /></button></header>
      <div className="bb-isi">{!r ? <div className="sp-rangka" /> : <>
        {a && <div className="bb-s"><span>Saldo awal<b>{rp(tampil(a, a.awal))}</b></span><span>Saldo akhir<b data-testid="bb-akhir">{rp(tampil(a, a.akhir))}</b></span></div>}
        {!xs.length && <p className="sp-ket">Tidak ada transaksi di periode ini.</p>}
        {xs.slice(0, n).map((x, i) => <div className="bb-b" key={i}><span><small>{tgl(x.tanggal)}</small>{x.keterangan}</span><span><b>{x.debit ? `Debit ${ang(x.debit)}` : `Kredit ${ang(x.kredit)}`}</b><small>Saldo {rp(a ? tampil(a, x.saldo) : x.saldo)}</small></span></div>)}
        {xs.length > n && <button type="button" className="bb-lagi" onClick={() => setN(n + 150)}>Tampilkan lebih banyak ({xs.length - n})</button>}</>}</div></aside></div>);
}
