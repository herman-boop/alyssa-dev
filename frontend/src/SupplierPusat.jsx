/* Satu pintu menu Supplier: Data & Transaksi, Pembayaran, Rekap. Semua angka dari /admin/pembelian (sudah termasuk pajak dan alokasi Rekon),
   jadi KPI, daftar, dan rekap selalu sama. Tidak ada data yang dipindah: layar lama (SupplierPage, MobileVendorPayment, SupplierFinance)
   dipakai di dalam tab. Tab yang tampil mengikuti peran (lihat TAB_PERAN), pembatasan sebenarnya tetap di server. */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import axios from "axios";
import { ArrowLeft, Check, ChevronRight, FileText, HandCoins, Plus, Search, Users, Wallet, X } from "lucide-react";
import SupplierPage from "./SupplierPage";
import SupplierFinance from "./SupplierFinance";
import MobileVendorPayment from "./MobileVendorPayment";
import DokModal, { STATUS_BAYAR } from "./DokModal";
import BiayaUnit from "./BiayaUnit";
import { BelumDicek, KapanBayar, PesanLunas, useLunas } from "./LunasCepat";
import Saran, { Sorot } from "./Saran";
import { LaporanPembelian, STATUS_BELI } from "./Pembelian";
import { TagihanMasuk } from "./TagihanMasuk";
import { hariIni, tgl } from "./dokumen";
import { modelRekapSupplier } from "./modelLaporan";
import "./supplierPusat.css";

const API = `${process.env.REACT_APP_BACKEND_URL || ""}/api`;
const ik = { size: 18, strokeWidth: 1.9, "aria-hidden": true };
const rp = (n) => `Rp\u00a0${Math.round(Number(n) || 0).toLocaleString("id-ID")}`;
const TABS = [["data", "Data & Transaksi", Users], ["bayar", "Pembayaran", Wallet], ["rekap", "Rekap", FileText]];
/* Sama dengan hak lama: Operasional/Pembaca hanya halaman Supplier; Keuangan hanya Pembayaran dan Rekap. */
export const tabPeran = (role) => (!role || role === "pemilik" ? ["data", "bayar", "rekap"] : role === "keuangan" ? ["bayar", "rekap"] : ["data"]);
const HAL = 60;
const statusDari = (x) => (x.total > 0 && x.sisa <= 0 ? "lunas" : x.dibayar > 0 ? "sebagian" : x.total > 0 ? "belum" : "kosong");
const St = ({ s }) => (s === "kosong" ? <span className="sp-st">Belum ada tagihan</span> : <span className={`sp-st ${s}`}>{STATUS_BELI[s][0]}</span>);
const bulan = (n = 0) => { const [y, m] = hariIni().split("-").map(Number), a = new Date(Date.UTC(y, m - 1 + n, 1)), b = new Date(Date.UTC(y, m + n, 0)), f = (d) => d.toISOString().slice(0, 10); return [f(a), f(b)]; };
const PERIODE = () => [["Semua", "", ""], ["Bulan ini", ...bulan(0)], ["Bulan lalu", ...bulan(-1)], ["Tahun ini", `${hariIni().slice(0, 4)}-01-01`, `${hariIni().slice(0, 4)}-12-31`]];
const jumlah = (xs) => xs.reduce((a, x) => ({ total: a.total + x.total, dibayar: a.dibayar + x.dibayar, sisa: a.sisa + x.sisa, unit: a.unit + x.units.length, n: a.n + 1 }), { total: 0, dibayar: 0, sisa: 0, unit: 0, n: 0 });

function Cari({ v, set, ph, testid }) {
  return <div className="sp-cari"><Search {...ik} /><input value={v} onChange={(e) => set(e.target.value)} placeholder={ph} aria-label={ph} data-testid={testid} />{v && <button type="button" onClick={() => set("")} aria-label="Kosongkan pencarian"><X {...ik} /></button>}</div>;
}
function Kosong({ judul, isi, children }) { return <div className="sp-kosong" data-testid="sp-kosong"><Search size={26} strokeWidth={1.6} aria-hidden="true" /><b>{judul}</b>{isi && <p>{isi}</p>}{children}</div>; }
const Muat = () => <div aria-label="Memuat" role="status">{[0, 1, 2].map((i) => <div key={i} className="sp-rangka" />)}</div>;

export default function SupplierPusat({ role }) {
  const pin = localStorage.getItem("aal_admin_pin") || "", headers = useMemo(() => ({ "x-admin-pin": pin }), [pin]);
  const boleh = tabPeran(role), [pilihTab, setTab] = useState("data"), tab = boleh.includes(pilihTab) ? pilihTab : boleh[0];
  const [beli, setBeli] = useState(null), [daftar, setDaftar] = useState(null), [saran, setSaran] = useState(null), [err, setErr] = useState("");
  const [buka, setBuka] = useState({ data: null, bayar: null });      // supplier yang sedang dibuka per tab: { id, nama, units, bayar }
  const [biaya, setBiaya] = useState(false), [versi, setVersi] = useState(0), [toast, setToast] = useState(""), jam = useRef(null), atas = useRef(null), tunda = useRef(null);
  const flash = useCallback((m) => { clearTimeout(jam.current); setToast(m); jam.current = setTimeout(() => setToast(""), 2600); }, []);
  const muat = useCallback(async () => {
    const [a, b, c] = await Promise.allSettled(["pembelian", "suppliers", "suppliers/saran"].map((u) => axios.get(`${API}/admin/${u}`, { headers })));
    if (a.status === "fulfilled") setBeli(a.value.data.items || []); if (b.status === "fulfilled") setDaftar(b.value.data.items || []); if (c.status === "fulfilled") setSaran(c.value.data);
    setErr(a.status === "rejected" || b.status === "rejected" ? "Data supplier belum bisa dimuat. Periksa koneksi lalu coba lagi." : "");
  }, [headers]);
  useEffect(() => { muat(); return () => { clearTimeout(jam.current); clearTimeout(tunda.current); }; }, [muat]);
  const segar = useCallback(() => { clearTimeout(tunda.current); tunda.current = setTimeout(muat, 500); }, [muat]);
  const naik = () => setTimeout(() => atas.current?.scrollIntoView({ block: "start" }), 0);
  const pindah = (t) => { setTab(t); naik(); };
  const bukaSupplier = (t, x) => { setBuka((b) => ({ ...b, [t]: x })); setTab(t); naik(); };
  const tutup = useCallback((t) => { setBuka((b) => ({ ...b, [t]: null })); muat(); naik(); }, [muat]);

  const T = useMemo(() => jumlah(beli || []), [beli]);
  const perSup = useMemo(() => { const m = {}; (beli || []).forEach((x) => { (m[x.supplier_id] = m[x.supplier_id] || []).push(x); }); return m; }, [beli]);
  const semua = useMemo(() => (daftar || []).map((s) => { const xs = perSup[s.id] || []; return { id: s.id, nama: s.nama, no_hp: s.no_hp || "", ...jumlah(xs), akhir: xs.reduce((a, x) => (x.tanggal > a ? x.tanggal : a), ""), kata: [s.nama, s.no_hp, s.id, ...xs.flatMap((x) => [x.no_faktur, x.no_invoice_supplier, ...x.units.flatMap((u) => [u.nopol, u.no_rangka, u.vehicle_type, u.asal_kota, u.tujuan_kota])])].filter(Boolean).join(" ").toLowerCase() }; })
    .sort((a, b) => b.sisa - a.sisa || b.akhir.localeCompare(a.akhir) || a.nama.localeCompare(b.nama)), [daftar, perSup]);
  const aktif = tab === "data" ? buka.data : tab === "bayar" ? buka.bayar : null;
  const tombolBiaya = boleh.includes("bayar") && <button type="button" className="bu-tb" onClick={() => setBiaya(true)} data-testid="sp-biaya-unit"><HandCoins {...ik} />Uang makan / biaya unit</button>;
  const pct = T.total > 0 ? Math.min(100, Math.round((T.dibayar / T.total) * 100)) : 0;

  return (
    <div className="sp" ref={atas} data-testid="supplier-pusat">
      {boleh.length > 1 && <div className="sp-tab" role="tablist" aria-label="Bagian Supplier"><i style={{ width: `calc((100% - 8px) / ${boleh.length})`, transform: `translateX(${boleh.indexOf(tab) * 100}%)` }} />
        {TABS.filter(([k]) => boleh.includes(k)).map(([k, l, I]) => <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => pindah(k)} data-testid={`sp-tab-${k}`}><I {...ik} /><span>{l}</span></button>)}</div>}
      {err && <div className="sp-err" role="alert">{err}<button type="button" onClick={muat}>Coba lagi</button></div>}
      {!aktif && beli && <div className="sp-kpi" data-testid="sp-kpi">
        <div><span>Total tagihan</span><b>{rp(T.total)}</b><small>{T.unit} unit, {T.n} nomor</small></div>
        <div className="h"><span>Sudah dibayar</span><b>{rp(T.dibayar)}</b><small>{pct}% dari tagihan</small></div>
        <div className={T.sisa > 0 ? "m" : "h"}><span>Sisa hutang</span><b data-testid="sp-kpi-sisa">{rp(T.sisa)}</b><small>{T.sisa > 0 ? `${beli.filter((x) => x.status !== "lunas" && x.total > 0).length} nomor belum lunas` : "Semua lunas"}</small></div>
      </div>}
      {!aktif && tombolBiaya}
      {biaya && <BiayaUnit api={API} headers={headers} penerima={aktif ? aktif.nama : ""} onTutup={() => { setBiaya(false); if (aktif) setVersi((v) => v + 1); }} onSelesai={segar} />}
      <div className="sp-isi" key={tab} role={boleh.length > 1 ? "tabpanel" : undefined}>
        {aktif ? <><button type="button" className="sp-balik" onClick={() => tutup(tab)} data-testid="sp-balik"><ArrowLeft {...ik} />{tab === "bayar" ? "Kembali ke daftar tagihan" : "Semua supplier"}</button>{tombolBiaya && <div>{tombolBiaya}</div>}
          <SupplierPage key={`${versi}-${tab}-${aktif.id}-${(aktif.units || []).map((u) => u.id).join()}`} awal={aktif} mode={tab} saran={saran} onUbah={segar} onTutup={() => tutup(tab)} /></>
          : tab === "data" ? <TabData {...{ headers, flash, muat, saran, semua, siap: !!daftar }} onBuka={(x) => bukaSupplier("data", x)} />
            : tab === "bayar" ? <TabBayar headers={headers} beli={beli} segar={segar} muat={muat} onBuka={(x) => bukaSupplier("bayar", x)} />
              : <TabRekap {...{ beli, pin, headers, flash, segar }} onBuka={(x, bayar) => bukaSupplier(bayar || !boleh.includes("data") ? "bayar" : "data", { id: x.supplier_id, nama: x.supplier_nama, units: x.units, bayar })} />}
      </div>
      {toast && <div className="sp-toast" role="status" data-testid="sp-toast">{toast}</div>}
    </div>);
}

function TabData({ headers, flash, muat, saran, semua, siap, onBuka }) {
  const [q, setQ] = useState(""), [st, setSt] = useState("semua"), [n, setN] = useState(HAL), [sibuk, setSibuk] = useState(false);
  const c = q.trim().toLowerCase(), cocok = useMemo(() => semua.filter((s) => (!c || s.kata.includes(c)) && (st === "semua" || (st === "belum" ? s.sisa > 0 : s.total > 0 && s.sisa <= 0))), [semua, c, st]);
  const opsi = useMemo(() => { const m = new Map(semua.map((s) => [s.id, s])); return (saran ? saran.supplier : []).filter((s) => m.has(s.id)).map((s) => ({ ...s, sub: [s.no_hp, [s.bank, s.no_rekening].filter(Boolean).join(" ")].filter(Boolean).join(", "), kanan: m.get(s.id).sisa > 0 ? `Sisa ${rp(m.get(s.id).sisa)}` : "" })); }, [saran, semua]);
  const persis = semua.some((s) => s.nama.trim().toLowerCase() === c);
  const pilih = (o) => { flash([`${o.v} dipilih`, o.sub].filter(Boolean).join(", ")); onBuka({ id: o.id, nama: o.v }); };
  const baru = async () => {
    const nama = q.trim(); if (nama.length < 2) { flash("Ketik nama supplier minimal 2 huruf"); return; }
    setSibuk(true);
    try { const r = await axios.post(`${API}/admin/suppliers`, { nama }, { headers }); flash(`Supplier ${r.data.nama} tersimpan`); await muat(); onBuka({ id: r.data.id, nama: r.data.nama }); }
    catch (e) { const d = e?.response?.data?.detail; flash(typeof d === "string" ? d : "Gagal menyimpan supplier. Coba lagi."); setSibuk(false); }
  };
  const tombolBaru = c.length > 1 && !persis && siap && <button type="button" className="sp-u" onClick={baru} disabled={sibuk} data-testid="sp-baru"><Plus {...ik} />{sibuk ? "Menyimpan…" : `Simpan "${q.trim()}" sebagai supplier baru`}</button>;
  return (<>
    <TagihanMasuk api={API} headers={headers} supplier={null} onData={() => {}} onBuka={(id, nama) => onBuka({ id, nama })} onTerima={() => {}} flash={flash} />
    <div className="sp-cari"><Search {...ik} /><Saran bungkus={{ flex: 1 }} value={q} onChange={(v) => { setQ(v); setN(HAL); }} onPilih={pilih} opsi={opsi} placeholder="Cari nama, nopol, atau nomor" aria-label="Cari atau tambah supplier" testid="sp-cari-supplier" />{q && <button type="button" onClick={() => setQ("")} aria-label="Kosongkan pencarian"><X {...ik} /></button>}</div>
    <Chip v={st} set={setSt} jml={{ semua: semua.length, belum: semua.filter((s) => s.sisa > 0).length, lunas: semua.filter((s) => s.total > 0 && s.sisa <= 0).length }} testid="sp-data" />
    {!siap ? <Muat /> : <>
      {cocok.length > 0 && tombolBaru}
      {!cocok.length && <Kosong judul={c ? `"${q.trim()}" belum ada` : "Belum ada supplier"} isi={c ? "Simpan sebagai supplier baru, atau coba kata lain." : "Ketik nama supplier di kolom pencarian untuk menambah yang pertama."}>{tombolBaru}</Kosong>}
      {cocok.slice(0, n).map((s) => { const k = statusDari(s); return (
        <button type="button" key={s.id} className="sp-kartu" onClick={() => onBuka({ id: s.id, nama: s.nama })} data-testid={`sp-supplier-${s.id}`}>
          <span className="k"><b><Sorot teks={s.nama} cari={q} /></b><small>{s.n ? `${s.unit} unit, ${s.n} nomor${s.akhir ? `, terakhir ${tgl(s.akhir)}` : ""}` : "Belum ada transaksi"}</small><St s={k} /></span>
          <span className="r"><small>{s.sisa > 0 ? "Sisa" : "Total"}</small><b className={s.sisa > 0 ? "m" : ""}>{rp(s.sisa > 0 ? s.sisa : s.total)}</b>{s.sisa > 0 && <small>dari {rp(s.total)}</small>}</span><ChevronRight {...ik} />
        </button>); })}
      {cocok.length > n && <button type="button" className="sp-lagi" onClick={() => setN(n + HAL)}>Tampilkan {Math.min(HAL, cocok.length - n)} lagi</button>}</>}
  </>);
}

function Chip({ v, set, jml, testid }) { return <div className="sp-chip" role="group" aria-label="Filter status">{STATUS_BAYAR.map(([k, l]) => <button key={k} type="button" className={`${k}${v === k ? " on" : ""}`} aria-pressed={v === k} onClick={() => set(k)} data-testid={`${testid}-${k}`}>{l}{jml ? ` ${jml[k]}` : ""}</button>)}</div>; }

function TabBayar({ headers, beli, segar, muat, onBuka }) {
  const L = useLunas(API, headers, muat), [tanda, setTanda] = useState({});
  const [sub, setSub] = useState("tagihan"), [q, setQ] = useState(""), [st, setSt] = useState("belum"), [n, setN] = useState(HAL);
  const isi = useMemo(() => (beli || []).filter((x) => x.total > 0 || x.units.length), [beli]), c = q.trim().toLowerCase();
  const cari = useMemo(() => isi.filter((x) => !c || [x.no_faktur, x.nama, x.supplier_nama, x.no_invoice_supplier, ...x.units.flatMap((u) => [u.nopol, u.no_rangka, u.vehicle_type])].join(" ").toLowerCase().includes(c)), [isi, c]);
  const tampil = cari.filter((x) => st === "semua" || (st === "lunas") === (x.status === "lunas")), J = jumlah(tampil);
  const kunci = (x) => `${x.supplier_id}:${x.id}`, dipilih = isi.filter((x) => tanda[kunci(x)] && x.sisa > 0);
  const lunas = async (xs, nama) => { if (await L.lunas({ items: xs.map((x) => ({ supplier_id: x.supplier_id, project_id: x.id })) }, nama)) setTanda({}); };
  const ganti = (k) => { if (sub !== "tagihan") segar(); setSub(k); };
  return (<>
    <div className="sp-sub" role="group" aria-label="Bagian pembayaran">{[["tagihan", "Tagihan"], ["catat", "Catat bayar"], ["riwayat", "Riwayat"]].map(([k, l]) => <button type="button" key={k} className={sub === k ? "on" : ""} aria-pressed={sub === k} onClick={() => ganti(k)} data-testid={`sp-sub-${k}`}>{l}</button>)}</div>
    {sub !== "tagihan" ? <div className="sp-lama"><MobileVendorPayment key={sub} embedded awal={sub === "riwayat" ? "history" : "home"} /></div> : <>
      <PesanLunas L={L} /><BelumDicek L={L} /><KapanBayar L={L} />
      <Cari v={q} set={(v) => { setQ(v); setN(HAL); }} ph="Cari supplier, nomor, nopol" testid="sp-bayar-cari" />
      <Chip v={st} set={(k) => { setSt(k); setN(HAL); }} jml={{ semua: cari.length, belum: cari.filter((x) => x.status !== "lunas").length, lunas: cari.filter((x) => x.status === "lunas").length }} testid="sp-bayar" />
      {!beli ? <Muat /> : !tampil.length ? <Kosong judul={st === "belum" && !c ? "Semua tagihan sudah lunas" : "Tidak ada tagihan yang cocok"} isi={c ? "Coba kata lain atau ganti filter." : ""}>{(c || st !== "semua") && <button type="button" className="sp-u" onClick={() => { setQ(""); setSt("semua"); }}>Tampilkan semua tagihan</button>}</Kosong> : <>
        <p className="sp-jml">{tampil.length} nomor, sisa <b>{rp(J.sisa)}</b></p>
        {tampil.slice(0, n).map((x) => { const buka = (bayar) => onBuka({ id: x.supplier_id, nama: x.supplier_nama, units: x.units, bayar }); return (
          <article key={`${x.supplier_id}:${x.id}`} className="sp-kartu" data-testid="sp-tagihan">
            {x.sisa > 0 && <label className="lc-c"><input type="checkbox" checked={!!tanda[kunci(x)]} onChange={(e) => setTanda({ ...tanda, [kunci(x)]: e.target.checked })} aria-label={`Pilih ${x.supplier_nama} ${x.no_faktur || x.nama}`} /></label>}
            <span className="k"><b><Sorot teks={x.supplier_nama} cari={q} /></b><small>{x.no_faktur || `Belum bernomor (${x.nama})`}</small><small>{tgl(x.tanggal)}, {x.units.length} unit{x.jatuh_tempo ? `, jatuh tempo ${tgl(x.jatuh_tempo)}` : ""}</small><St s={x.status} /></span>
            <span className="r"><small>{x.sisa > 0 ? "Sisa" : "Total"}</small><b className={x.sisa > 0 ? "m" : ""}>{rp(x.sisa > 0 ? x.sisa : x.total)}</b>{x.dibayar > 0 && x.sisa > 0 && <small>dibayar {rp(x.dibayar)}</small>}</span>
            {x.sisa > 0 ? <><button type="button" onClick={() => buka(true)} data-testid="sp-tagihan-bayar"><Wallet {...ik} />Bayar sebagian</button><button type="button" className="sp-u" disabled={L.sibuk} onClick={() => lunas([x], x.supplier_nama)} data-testid="sp-lunas"><Check {...ik} />{L.teks}</button></> : <button type="button" onClick={() => buka(false)} data-testid="sp-tagihan-lihat">Lihat</button>}
          </article>); })}
        {tampil.length > n && <button type="button" className="sp-lagi" onClick={() => setN(n + HAL)}>Tampilkan {Math.min(HAL, tampil.length - n)} lagi</button>}
        {dipilih.length > 0 && <div className="lc-p" data-testid="lc-pilih"><button type="button" className="sp-balik" style={{ margin: 0 }} onClick={() => setTanda({})}>Batal</button><button type="button" className="sp-u" disabled={L.sibuk} onClick={() => lunas(dipilih, `${dipilih.length} tagihan`)} data-testid="lc-lunas-pilih"><Check {...ik} />Lunas {dipilih.length}, {rp(jumlah(dipilih).sisa)}</button></div>}</>}
    </>}
  </>);
}

function TabRekap({ beli, pin, headers, flash, segar, onBuka }) {
  const [f, setF] = useState({ dari: "", sampai: "", status: "semua", per: "supplier" }), [q, setQ] = useState(""), [cetak, setCetak] = useState(null), [sel, setSel] = useState(null), [lap, setLap] = useState(false);
  const c = q.trim().toLowerCase();
  const xs = useMemo(() => (beli || []).filter((x) => x.units.length && (!f.dari || x.tanggal >= f.dari) && (!f.sampai || x.tanggal <= f.sampai) && (!c || x.supplier_nama.toLowerCase().includes(c))), [beli, f.dari, f.sampai, c]);
  const m = useMemo(() => modelRekapSupplier(xs, f), [xs, f]), buat = useCallback((g) => modelRekapSupplier(cetak || [], { ...f, ...g, dari: f.dari, sampai: f.sampai }), [cetak, f]);
  const R = m.ringkasan;
  return (<>
    <div className="sp-chip" role="group" aria-label="Periode">{PERIODE().map(([l, a, b]) => <button type="button" key={l} className={f.dari === a && f.sampai === b ? "on" : ""} aria-pressed={f.dari === a && f.sampai === b} onClick={() => setF({ ...f, dari: a, sampai: b })} data-testid={`sp-periode-${l.replace(/ /g, "-").toLowerCase()}`}>{l}</button>)}</div>
    <div className="sp-tgl"><label>Dari<input type="date" value={f.dari} max={f.sampai || undefined} onChange={(e) => setF({ ...f, dari: e.target.value })} /></label><label>Sampai<input type="date" value={f.sampai} min={f.dari || undefined} onChange={(e) => setF({ ...f, sampai: e.target.value })} /></label></div>
    <Cari v={q} set={setQ} ph="Cari nama supplier" testid="sp-rekap-cari" />
    <div className="sp-aksi"><div className="sp-sub" role="group" aria-label="Kelompokkan">{[["supplier", "Per supplier"], ["bulan", "Per bulan"]].map(([k, l]) => <button type="button" key={k} className={f.per === k ? "on" : ""} aria-pressed={f.per === k} onClick={() => setF({ ...f, per: k })} data-testid={`sp-per-${k}`}>{l}</button>)}</div>
      <button type="button" onClick={() => setLap(true)} data-testid="sp-lap-nomor">Per nomor pembelian</button><button type="button" className="sp-u" disabled={!m.n} onClick={() => setCetak(xs)} data-testid="sp-rekap-cetak"><FileText {...ik} />Cetak / Export</button></div>
    <Chip v={f.status} set={(k) => setF({ ...f, status: k })} testid="sp-rekap" />
    {!beli ? <Muat /> : !m.n ? <Kosong judul="Tidak ada tagihan di periode ini" isi="Ganti periode, status, atau kata pencarian."><button type="button" className="sp-u" onClick={() => { setQ(""); setF({ ...f, dari: "", sampai: "", status: "semua" }); }}>Tampilkan semua periode</button></Kosong> :
      <div className="sp-tb"><table data-testid="sp-rekap-tabel"><thead><tr><th>{f.per === "bulan" ? "Bulan" : "Supplier"}</th><th>Unit</th><th>Total tagihan</th><th>Sudah dibayar</th><th>Sisa hutang</th><th>Status</th></tr></thead>
        <tbody>{R.map((r) => <tr key={r.k}><td>{r.id ? <button type="button" onClick={() => setSel({ id: r.id, nama: r.nama })} data-testid={`sp-rekap-${r.id}`}>{r.nama}<ChevronRight {...ik} /></button> : r.nama}</td><td data-l="Unit">{r.unit}</td><td data-l="Total tagihan">{rp(r.total)}</td><td data-l="Sudah dibayar" className="h">{rp(r.dibayar)}</td><td data-l="Sisa hutang" className={r.sisa > 0 ? "m" : "h"}>{rp(r.sisa)}</td><td data-l="Status"><St s={statusDari(r)} /></td></tr>)}</tbody>
        <tfoot><tr><td>Total</td><td data-l="Unit">{m.jml.unit}</td><td data-l="Total tagihan">{rp(m.jml.total)}</td><td data-l="Sudah dibayar">{rp(m.jml.dibayar)}</td><td data-l="Sisa hutang">{rp(m.jml.sisa)}</td><td /></tr></tfoot></table>
        <p className="sp-ket">Periode dihitung dari tanggal tagihan. Tekan nama supplier untuk riwayat transfer, rekonsiliasi, dan rekap lengkapnya.</p></div>}
    {cetak && <DokModal judul="Rekap supplier" buat={buat} status={STATUS_BAYAR} awal={{ status: f.status }} onClose={() => setCetak(null)} />}
    {sel && <SupplierFinance supplier={sel} adminPin={pin} flash={flash} onClose={() => { setSel(null); segar(); }} onChanged={segar} onPdfFallback={() => window.alert("PDF server belum siap. Pakai Cetak / Export di tab Rekap.")} />}
    {lap && <LaporanPembelian api={API} headers={headers} onClose={() => setLap(false)} onBuka={(y, bayar) => { setLap(false); onBuka(y, bayar); }} />}
  </>);
}
