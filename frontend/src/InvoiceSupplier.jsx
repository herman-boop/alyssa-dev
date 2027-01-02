/* Tab Invoice di menu Supplier: cara kerjanya sama dengan Histori Dokumen pelanggan. Satu daftar, tiap baris ada Bayar, Cetak, Edit, Hapus. */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import axios from "axios";
import { Camera, Pencil, Plus, Printer, Search, Trash2, Wallet, X } from "lucide-react";
import DokModal, { STATUS_BAYAR } from "./DokModal";
import { BelumDicek, PesanLunas, useLunas } from "./LunasCepat";
import MobileVendorPayment from "./MobileVendorPayment";
import { Sorot } from "./Saran";
import { STATUS_BELI } from "./Pembelian";
import { hariIni, tgl } from "./dokumen";
import { modelPembelian } from "./modelLaporan";
import "./sop.css";
import "./biayaUnit.css";
import "./invoiceSupplier.css";

const ik = { size: 18, strokeWidth: 1.9, "aria-hidden": true }, HAL = 40;
const rp = (n) => `Rp\u00a0${Math.round(Number(n) || 0).toLocaleString("id-ID")}`;
const digit = (s) => String(s ?? "").replace(/\D/g, "").slice(0, 12), ribu = (s) => (digit(s) ? Number(digit(s)).toLocaleString("id-ID") : "");
const pesan = (e) => { const t = e?.response?.data?.detail; return typeof t === "string" ? t : "Belum tersimpan. Periksa koneksi lalu coba lagi."; };
const BE = process.env.REACT_APP_BACKEND_URL || "";
/* Berkas Supabase kadang terkirim dengan tipe salah (halaman kosong), jadi lewat proxy backend. */
const media = (u) => (/^https?:/.test(u || "") ? (u.includes("/storage/v1/object/public/") ? `${BE}/api/media?u=${encodeURIComponent(u)}` : u) : `${BE}${u.startsWith("/") ? "" : "/"}${u}`);
const unitTeks = (x) => x.units.slice(0, 2).map((u) => u.nopol || u.no_rangka || u.vehicle_type).filter(Boolean).join(", ") + (x.units.length > 2 ? ` +${x.units.length - 2}` : "");

function Lembar({ judul, sub, onTutup, testid, children }) {
  const k = useRef(null);
  useEffect(() => { k.current?.focus(); const f = (e) => { if (e.key === "Escape") onTutup(); }; window.addEventListener("keydown", f); return () => window.removeEventListener("keydown", f); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return createPortal(<div className="sop-latar bu-atas" onClick={onTutup}><div className="sop-kotak bu" role="dialog" aria-modal="true" aria-label={judul} tabIndex={-1} ref={k} onClick={(e) => e.stopPropagation()} data-testid={testid}>
    <header><h2>{judul}{sub && <small>{sub}</small>}</h2><button type="button" onClick={onTutup} aria-label="Tutup"><X {...ik} /></button></header><div className="sop-gulir">{children}</div></div></div>, document.body);
}

/* xs = 1 nomor (boleh sebagian) atau beberapa nomor (selalu lunas). */
function Bayar({ xs, api, headers, L, onTutup, muat }) {
  const satu = xs.length === 1 ? xs[0] : null, total = xs.reduce((a, x) => a + x.sisa, 0);
  const [n, setN] = useState(String(total)), [kapan, setKapan] = useState("hari_ini"), [hari, setHari] = useState(hariIni()), [foto, setFoto] = useState(null), [d, setD] = useState(null), [err, setErr] = useState(""), [sibuk, setSibuk] = useState(false);
  const ambil = useCallback(() => (satu ? axios.get(`${api}/admin/kas/bayar-supplier/${satu.supplier_id}`, { headers, params: { project_id: satu.id } }).then((r) => { setD(r.data); setN(String(r.data.sisa || "")); }).catch(() => setErr("Riwayat bayar belum bisa dimuat.")) : null), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { ambil(); }, [ambil]);
  const sisa = d ? d.sisa : total, nom = Number(digit(n)) || 0;
  const bayar = async (e) => {
    e.preventDefault(); if (nom < 1) { setErr("Nominal belum diisi."); return; } if (nom > sisa) { setErr(`Lebih besar dari sisa, ${rp(sisa)}.`); return; }
    setErr(""); setSibuk(true);
    try {
      const r = (await axios.post(`${api}/admin/kas/lunas`, { items: xs.map((x) => ({ supplier_id: x.supplier_id, project_id: x.id })), kapan, tanggal: hari, ...(satu ? { nominal: nom, catatan: nom < sisa ? "Bayar sebagian" : "Pelunasan" } : {}) }, { headers })).data;
      let gagal = "";
      if (foto) for (const b of r.batch) { const fd = new FormData(); fd.append("bukti", foto); try { await axios.post(`${api}/admin/suppliers/${b.supplier_id}/payments/${b.batch_id}/bukti`, fd, { headers }); } catch { gagal = ". Buktinya gagal tersimpan"; } }
      L.pesan({ t: `${satu ? satu.supplier_nama : `${xs.length} tagihan`} dibayar ${rp(r.total)}${gagal}`, batch: r.batch }); onTutup(true);
    } catch (x) { setErr(pesan(x)); setSibuk(false); }
  };
  const hapus = async (b) => {
    if (!window.confirm(`Hapus pembayaran ${rp(b.jumlah)}?${b.nomor_lain ? "\n\nTransfer ini juga membayar nomor lain. Semuanya ikut dihapus." : ""}\n\nSisa tagihan dan saldo bank kembali.`)) return;
    try { await axios.delete(`${api}/admin/suppliers/${satu.supplier_id}/payments/${b.id}`, { headers }); await ambil(); muat(); } catch (x) { setErr(pesan(x)); }
  };
  const Pil = ({ k, l }) => <button type="button" className={kapan === k ? "on" : ""} aria-pressed={kapan === k} onClick={() => setKapan(k)} data-testid={`is-${k}`}>{l}</button>;
  return <Lembar judul={satu ? satu.supplier_nama : `Bayar ${xs.length} tagihan`} sub={satu ? satu.no_faktur || satu.nama : ""} onTutup={() => onTutup()} testid="is-bayar">
    <div className="is-angka"><span>Tagihan<b>{rp(d ? d.total : xs.reduce((a, x) => a + x.total, 0))}</b></span><span>Dibayar<b>{rp(d ? d.dibayar : xs.reduce((a, x) => a + x.dibayar, 0))}</b></span><span className={sisa > 0 ? "m" : "h"}>Sisa<b data-testid="is-sisa">{rp(sisa)}</b></span></div>
    {sisa > 0 && <form className="bu-f" onSubmit={bayar}>
      {satu && <><h3>Bayar berapa?</h3><input inputMode="numeric" aria-label="Nominal" value={ribu(n)} onChange={(e) => { setErr(""); setN(digit(e.target.value)); }} data-testid="is-nominal" />{nom < sisa && <div className="bu-p" style={{ marginTop: 8 }}><button type="button" onClick={() => setN(String(sisa))}>Semua sisa, {rp(sisa)}</button></div>}</>}
      <h3>Kapan dibayar?</h3><div className="bu-p"><Pil k="hari_ini" l="Hari ini" /><Pil k="dulu" l={`S${L.teksDulu.slice(1)}`} /><Pil k="tanggal" l="Tanggal lain" /></div>
      {kapan === "tanggal" && <input type="date" aria-label="Tanggal bayar" value={hari} max={hariIni()} onChange={(e) => setHari(e.target.value)} data-testid="is-tgl" />}
      <p className="is-ket">{kapan === "dulu" || (kapan === "tanggal" && L.d.mulai && hari < L.d.mulai) ? "Saldo bank sekarang tidak berubah." : "Saldo BCA PT berkurang."}</p>
      <label className="bu-foto"><Camera {...ik} />{foto ? foto.name.slice(0, 28) : "Foto bukti transfer (boleh nanti)"}<input type="file" accept="image/*,application/pdf" onChange={(e) => setFoto(e.target.files[0] || null)} /></label>
      {err && <p className="sop-er" role="alert" data-testid="is-err">{err}</p>}
      <button type="submit" className="u" disabled={sibuk} data-testid="is-simpan">{sibuk ? "Menyimpan…" : `Bayar ${rp(nom)}`}</button></form>}
    {sisa <= 0 && err && <p className="sop-er" role="alert">{err}</p>}
    {d && d.bayar.length > 0 && <><h3>Sudah dibayar</h3>{d.bayar.map((b) => <div className="is-riwayat" key={b.id} data-testid="is-riwayat"><span><b>{rp(b.jumlah)}</b><small>{tgl(b.tanggal)}{b.catatan ? `, ${b.catatan}` : ""}</small></span>{b.bukti_url && <a href={media(b.bukti_url)} target="_blank" rel="noreferrer">Bukti</a>}{b.hapus && <button type="button" onClick={() => hapus(b)} aria-label={`Hapus pembayaran ${rp(b.jumlah)}`}><Trash2 {...ik} /></button>}</div>)}</>}
  </Lembar>;
}

const KOLOM = [["vehicle_type", "Unit"], ["nopol", "Nopol"], ["no_rangka", "No. rangka"], ["asal_kota", "Asal"], ["tujuan_kota", "Tujuan"], ["catatan", "Catatan"]];
function Edit({ x, api, headers, onTutup, onBeres }) {
  const url = `${api}/admin/suppliers/${x.supplier_id}/pembelian/${x.id}`, [d, setD] = useState(null), [err, setErr] = useState(""), [sibuk, setSibuk] = useState(false);
  useEffect(() => { axios.get(url, { headers }).then((r) => setD(r.data)).catch((e) => setErr(pesan(e))); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const u = (id, v) => setD((s) => ({ ...s, units: s.units.map((y) => (y.id === id ? { ...y, ...v } : y)) }));
  const simpan = async (e) => { e.preventDefault(); setErr(""); setSibuk(true); try { await axios.patch(url, { ...d, units: d.units.map((y) => ({ ...y, harga: Number(digit(y.harga)) || 0 })) }, { headers }); onBeres("Perubahan tersimpan"); } catch (q) { setErr(pesan(q)); setSibuk(false); } };
  return <Lembar judul="Edit tagihan" sub={`${x.supplier_nama}, ${x.no_faktur || x.nama}`} onTutup={onTutup} testid="is-edit">
    {!d && !err && <p role="status">Memuat…</p>}
    {d && <form className="bu-f is-f" onSubmit={simpan}><div className="is-g">
      <label>Tanggal<input type="date" value={d.tanggal} onChange={(e) => setD({ ...d, tanggal: e.target.value })} /></label><label>Jatuh tempo<input type="date" value={d.jatuh_tempo} onChange={(e) => setD({ ...d, jatuh_tempo: e.target.value })} /></label>
      <label className="p">No. invoice / deal<input maxLength={60} value={d.no_invoice_supplier} onChange={(e) => setD({ ...d, no_invoice_supplier: e.target.value })} data-testid="is-e-inv" /></label></div>
      {d.units.map((y, i) => <fieldset key={y.id}><legend>{d.units.length > 1 ? `Unit ${i + 1}` : "Unit"}</legend><div className="is-g">
        <label className="p">Harga deal<input inputMode="numeric" value={ribu(y.harga)} onChange={(e) => u(y.id, { harga: digit(e.target.value) })} data-testid={`is-e-harga-${i}`} /></label>{(y.dibayar > 0 || y.tambahan !== 0) && <p className="is-ket p">{y.dibayar > 0 ? `Sudah dibayar ${rp(y.dibayar)}. ` : ""}{y.tambahan ? `Biaya tambahan ${rp(y.tambahan)} di luar harga ini.` : ""}</p>}
        {KOLOM.map(([k, l]) => <label key={k} className={k === "vehicle_type" || k === "catatan" ? "p" : ""}>{l}<input value={y[k]} maxLength={k === "catatan" ? 300 : 120} onChange={(e) => u(y.id, { [k]: e.target.value })} /></label>)}</div></fieldset>)}
      {err && <p className="sop-er" role="alert" data-testid="is-e-err">{err}</p>}<button type="submit" className="u" disabled={sibuk} data-testid="is-e-simpan">{sibuk ? "Menyimpan…" : "Simpan perubahan"}</button></form>}
    {!d && err && <p className="sop-er" role="alert">{err}</p>}
  </Lembar>;
}

export default function InvoiceSupplier({ api, headers, beli, muat, segar, flash, bolehUbah, tombolBiaya, onBaru, onBuka }) {
  const L = useLunas(api, headers, muat), [q, setQ] = useState(""), [st, setSt] = useState("belum"), [n, setN] = useState(HAL), [tanda, setTanda] = useState({}), [bayar, setBayar] = useState(null), [edit, setEdit] = useState(null), [cetak, setCetak] = useState(null), [lama, setLama] = useState("");
  const isi = useMemo(() => (beli || []).filter((x) => x.units.length), [beli]), c = q.trim().toLowerCase(), kunci = (x) => `${x.supplier_id}:${x.id}`;
  const cari = useMemo(() => isi.filter((x) => !c || [x.supplier_nama, x.no_faktur, x.nama, x.no_invoice_supplier, ...x.units.flatMap((u) => [u.nopol, u.nopol.replace(/\s/g, ""), u.no_rangka, u.vehicle_type, u.asal_kota, u.tujuan_kota])].join(" ").toLowerCase().includes(c)), [isi, c]);
  const ada = (k) => cari.filter((x) => k === "semua" || (k === "lunas") === (x.status === "lunas")), xs = ada(st), dipilih = isi.filter((x) => tanda[kunci(x)] && x.sisa > 0), sisa = (v) => v.reduce((a, x) => a + x.sisa, 0);
  const buat = useCallback((g) => modelPembelian(cetak || [], g), [cetak]);
  const hapus = async (x) => { if (!window.confirm(`Hapus tagihan ${x.supplier_nama}\n${x.no_faktur || x.nama}, ${x.units.length} unit, ${rp(x.total)}?\n\nHPP unitnya ikut hilang.`)) return; try { await axios.delete(`${api}/admin/suppliers/${x.supplier_id}/pembelian/${x.id}`, { headers }); flash("Tagihan dihapus"); muat(); } catch (e) { L.pesan({ t: pesan(e), salah: true }); } };
  if (lama) return <><button type="button" className="sp-balik" onClick={() => { setLama(""); segar(); }}>Kembali ke daftar invoice</button><div className="sp-lama"><MobileVendorPayment key={lama} embedded awal={lama} /></div></>;
  return <>
    <div className="is-atas">{onBaru && <button type="button" className="sp-u" onClick={onBaru} data-testid="is-baru"><Plus {...ik} />Pembelian baru</button>}{tombolBiaya}</div>
    <PesanLunas L={L} /><BelumDicek L={L} />
    <div className="sp-cari"><Search {...ik} /><input value={q} onChange={(e) => { setQ(e.target.value); setN(HAL); }} placeholder="Cari supplier, nopol, nomor, kota" aria-label="Cari invoice supplier" data-testid="is-cari" />{q && <button type="button" onClick={() => setQ("")} aria-label="Kosongkan pencarian"><X {...ik} /></button>}</div>
    <div className="sp-chip" role="group" aria-label="Filter status">{STATUS_BAYAR.map(([k, l]) => <button type="button" key={k} className={`${k}${st === k ? " on" : ""}`} aria-pressed={st === k} onClick={() => { setSt(k); setN(HAL); }} data-testid={`is-st-${k}`}>{l} {ada(k).length}</button>)}</div>
    {!beli ? <div className="sp-rangka" role="status" aria-label="Memuat" /> : !xs.length ? <div className="sp-kosong"><b>{c ? `"${q.trim()}" tidak ada di sini` : st === "belum" ? "Semua tagihan sudah lunas" : "Belum ada tagihan"}</b>{c && ada("semua").length > 0 && <p>Ada {ada("semua").length} di status lain.</p>}{(c || st !== "semua") && <button type="button" className="sp-u" onClick={() => { if (!(c && ada("semua").length)) setQ(""); setSt("semua"); }}>Tampilkan semua</button>}</div> : <>
      <p className="sp-jml">{xs.length} invoice{sisa(xs) > 0 && <>, sisa <b>{rp(sisa(xs))}</b></>}</p>
      {xs.slice(0, n).map((x) => <article key={kunci(x)} className="is-k" data-testid="is-baris">
        {x.sisa > 0 && <label className="lc-c"><input type="checkbox" checked={!!tanda[kunci(x)]} onChange={(e) => setTanda({ ...tanda, [kunci(x)]: e.target.checked })} aria-label={`Pilih ${x.supplier_nama} ${x.no_faktur || x.nama}`} /></label>}
        <div className="is-i"><b><Sorot teks={x.supplier_nama} cari={q} /></b><small><Sorot teks={unitTeks(x)} cari={q} /></small>{(x.units[0].asal_kota || x.units[0].tujuan_kota) && <small><Sorot teks={[x.units[0].asal_kota, x.units[0].tujuan_kota].filter(Boolean).join(" ke ")} cari={q} /></small>}<small>{x.no_faktur || x.nama}{x.no_invoice_supplier ? `, ${x.no_invoice_supplier}` : ""}</small><small>{tgl(x.tanggal)}{x.jatuh_tempo ? `, jatuh tempo ${tgl(x.jatuh_tempo)}` : ""}</small></div>
        <div className="is-r"><b className={x.sisa > 0 ? "m" : ""}>{rp(x.sisa > 0 ? x.sisa : x.total)}</b>{x.dibayar > 0 && x.sisa > 0 && <small>dari {rp(x.total)}</small>}<span className={`sp-st ${x.total > 0 ? x.status : ""}`}>{x.total > 0 ? STATUS_BELI[x.status][0] : "Harga kosong"}</span></div>
        <div className="is-t"><button type="button" className={x.sisa > 0 ? "sp-u" : ""} onClick={() => setBayar([x])} data-testid="is-b-bayar"><Wallet {...ik} />{x.sisa > 0 ? "Bayar" : "Riwayat"}</button><button type="button" onClick={() => setCetak([x])}><Printer {...ik} />Cetak</button>
          {bolehUbah && (x.id ? <><button type="button" onClick={() => setEdit(x)} data-testid="is-b-edit"><Pencil {...ik} />Edit</button><button type="button" className="hapus" onClick={() => hapus(x)} data-testid="is-b-hapus"><Trash2 {...ik} />Hapus</button></> : <button type="button" onClick={() => onBuka({ id: x.supplier_id, nama: x.supplier_nama, units: x.units })}>Buka</button>)}</div>
      </article>)}
      {xs.length > n && <button type="button" className="sp-lagi" onClick={() => setN(n + HAL)}>Tampilkan {Math.min(HAL, xs.length - n)} lagi</button>}</>}
    {dipilih.length > 0 && <div className="lc-p"><button type="button" className="sp-balik" style={{ margin: 0 }} onClick={() => setTanda({})}>Batal</button><button type="button" className="sp-u" onClick={() => setBayar(dipilih)} data-testid="is-pilih"><Wallet {...ik} />Bayar {dipilih.length}, {rp(sisa(dipilih))}</button></div>}
    <p className="is-lama">Cara lama: <button type="button" onClick={() => setLama("home")}>Catat bayar</button><button type="button" onClick={() => setLama("history")}>Riwayat semua bayar</button></p>
    {bayar && <Bayar xs={bayar} {...{ api, headers, L, muat }} onTutup={(ok) => { setBayar(null); if (ok) { setTanda({}); L.segar(); muat(); } }} />}
    {edit && <Edit x={edit} api={api} headers={headers} onTutup={() => setEdit(null)} onBeres={(t) => { setEdit(null); flash(t); muat(); }} />}
    {cetak && <DokModal judul="Rekap pembelian" buat={buat} status={STATUS_BAYAR} awal={{ status: "semua" }} onClose={() => setCetak(null)} />}
  </>;
}
