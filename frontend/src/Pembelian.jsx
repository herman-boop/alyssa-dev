/* Pembelian supplier per nomor (gaya Mekari Jurnal).
   PembelianBaru  : input banyak unit (ketik atau tarik dari PO), simpan sekali -> 1 nomor pembelian FP.
   LaporanPembelian: daftar semua nomor pembelian; pilih nomor untuk direkap (cetak/PDF/Excel/WhatsApp) atau dibayar. */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import axios from "axios";
import { Copy, FileText, Plus, Search, Trash2, Wallet, X } from "lucide-react";
import DokModal, { STATUS_BAYAR } from "./DokModal";
import { hariIni, tgl } from "./dokumen";
import { modelPembelian } from "./modelLaporan";
import Saran, { opsiSupplier } from "./Saran";

const fRp = (n) => `Rp ${(Number(n) || 0).toLocaleString("id-ID")}`;
const digit = (s) => String(s || "").replace(/[^0-9]/g, "").slice(0, 12);
const rupiahIsi = (s) => (digit(s) ? Number(digit(s)).toLocaleString("id-ID") : "");
const kunciBaru = () => `beli-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
const nk = (s) => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
export const STATUS_BELI = { belum: ["Belum dibayar", "#f85149"], sebagian: ["Sebagian", "#e6b450"], lunas: ["Lunas", "#3fb950"] };
const ik = { size: 17, strokeWidth: 1.75, "aria-hidden": true };

const CSS = `
.pb{position:fixed;inset:0;z-index:9000;background:#0d1117;color:#e6edf3;display:flex;flex-direction:column;font-family:inherit}
.pb *{box-sizing:border-box}
.pb-top{display:flex;align-items:center;gap:10px;padding:12px 16px;border-bottom:1px solid #21262d;background:#161b22}.pb-top>div{flex:1;min-width:0}
.pb-top b{font-size:16px;display:block}.pb-top small{color:#8b949e;font-size:12.5px;display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.pb-isi{flex:1;overflow:auto;padding:14px 16px 24px}.pb-isi>div{max-width:1040px;margin:0 auto}
.pb-bawah{border-top:1px solid #30363d;background:#161b22;padding:10px 16px calc(env(safe-area-inset-bottom) + 10px)}
.pb-bawah>div{max-width:1040px;margin:0 auto;display:flex;align-items:center;gap:10px;flex-wrap:wrap}.pb-jml{flex:1;min-width:130px;font-size:12.5px;color:#8b949e}.pb-jml b{display:block;font-size:19px;color:#e6edf3;font-variant-numeric:tabular-nums}
.pb button{font:inherit;font-size:14px;font-weight:700;display:inline-flex;align-items:center;justify-content:center;gap:7px;min-height:44px;padding:0 15px;border-radius:10px;border:1px solid #30363d;background:none;color:#c9d1d9;cursor:pointer}
.pb button.u{background:#EF9F27;border-color:#EF9F27;color:#1a1208}.pb button:disabled{opacity:.5;cursor:not-allowed}.pb button.ik{width:44px;padding:0;flex:none}.pb button.on{border-color:#EF9F27;color:#EF9F27;background:#2a1f0d}
.pb button:focus-visible,.pb input:focus-visible{outline:2px solid #58a6ff;outline-offset:1px}
.pb input:not([type=checkbox]){font:inherit;font-size:16px;width:100%;min-width:0;min-height:44px;padding:0 12px;border-radius:9px;border:1px solid #30363d;background:#0d1117;color:#e6edf3;color-scheme:dark}
.pb input[type=checkbox]{width:20px;height:20px;flex:none;accent-color:#EF9F27}
.pb label.l{display:block;font-size:12px;font-weight:600;color:#8b949e}.pb label.l input{margin-top:5px}
.pb-kepala{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin-bottom:12px}.pb-cek{display:flex;gap:18px;flex-wrap:wrap;margin-bottom:14px;font-size:13.5px}.pb-cek label{display:flex;align-items:center;gap:8px;min-height:32px;cursor:pointer}
.pb-kartu{border:1px solid #21262d;border-radius:12px;background:#161b22;padding:12px;margin-bottom:10px}
.pb-baris{display:grid;gap:8px;grid-template-columns:28px minmax(0,1.3fr) minmax(0,1fr) minmax(0,1.1fr) minmax(0,1fr) minmax(0,1fr) minmax(0,1.1fr) 92px;align-items:center}.pb-baris .no{color:#8b949e;font-size:13px;font-weight:700;text-align:center}.pb-baris .uang{text-align:right;font-weight:700}
.pb-baris .ket{grid-column:2/8}.pb-baris .ak{display:flex;gap:4px}
.pb-er{border:1px solid #f85149;color:#ff8f88;border-radius:10px;padding:10px 12px;font-size:13.5px;margin-bottom:12px}
.pb-po{max-height:290px;overflow:auto;margin-top:8px}.pb-po button{width:100%;justify-content:flex-start;text-align:left;padding:8px 10px;margin-bottom:6px;font-weight:600}.pb-po small{display:block;color:#8b949e;font-weight:400}
.pb-ok{text-align:center;padding:46px 12px}.pb-ok .n{font-size:24px;font-weight:800;margin:8px 0 4px;word-break:break-word}.pb-ok .t{display:flex;gap:10px;justify-content:center;flex-wrap:wrap;margin-top:22px}
.pb-fil{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px;align-items:center}.pb-fil .c{flex:1 1 240px}.pb-fil label{display:flex;align-items:center;gap:6px;font-size:13px;color:#8b949e}.pb-fil label input{width:150px!important}
.pb-lap{display:grid;grid-template-columns:24px minmax(0,1fr) auto;gap:10px;align-items:start}.pb-lap .n{font-weight:800;font-size:14.5px;word-break:break-word}.pb-lap .s{font-size:12.5px;color:#8b949e;margin-top:2px}.pb-lap .r{text-align:right;font-variant-numeric:tabular-nums;font-size:12.5px;color:#8b949e}.pb-lap .r b{display:block;font-size:15px;color:#e6edf3}
.pb-lap .ak{grid-column:2/4;display:flex;gap:8px;flex-wrap:wrap}.pb-lap .ak button{min-height:40px;font-size:13px}
@media(max-width:760px){.pb-kepala,.pb-baris{grid-template-columns:repeat(2,minmax(0,1fr))}.pb-baris .no{grid-column:1/3;text-align:left}.pb-baris .ket{grid-column:1/3}.pb-baris .ak{justify-content:flex-end}.pb-fil label{flex:1}.pb-fil label input{width:100%!important}.pb-bawah button{flex:1}}`;

function Layar({ judul, sub, onClose, children, bawah, testid }) {
  return createPortal((
    <div className="pb" role="dialog" aria-modal="true" aria-label={judul} data-testid={testid}><style>{CSS}</style>
      <div className="pb-top"><div><b>{judul}</b>{sub && <small>{sub}</small>}</div><button type="button" className="ik" onClick={onClose} aria-label="Tutup" data-testid={`${testid}-tutup`}><X size={20} strokeWidth={1.75} /></button></div>
      <div className="pb-isi"><div>{children}</div></div>
      {bawah && <div className="pb-bawah"><div>{bawah}</div></div>}
    </div>
  ), document.body);
}

const kosong = (dari = {}) => ({ k: kunciBaru(), vehicle_type: dari.vehicle_type || "", nopol: "", no_rangka: "", asal_kota: dari.asal_kota || "", tujuan_kota: dari.tujuan_kota || "", total_harga: dari.total_harga || "", catatan: "" });
const terisi = (r) => !!(r.nopol || r.no_rangka || r.catatan || r.vehicle_type || digit(r.total_harga));

/* Nomor pengganti kalau supplier tidak punya invoice dan kesepakatannya hanya lewat WhatsApp. Sengaja DEAL, bukan SPK: tidak ada suratnya.
   DEAL-<nama depan>-<4 akhir nopol/rangka unit pertama>; kalau sudah pernah dipakai supplier ini ditambah -2, -3, dst. */
export function nomorDeal(nama, unit, terpakai = []) {
  const kata = String(nama || "").toUpperCase().replace(/[^A-Z0-9 ]/g, " ").split(/\s+/).filter((x) => x && !/^(PT|CV|UD|PAK|BPK|BAPAK|BU|IBU|MAS|BANG)$/.test(x));
  const ekor = String((unit && (unit.no_rangka || unit.nopol)) || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(-4);
  const dasar = ["DEAL", (kata[0] || "SUPPLIER").slice(0, 20), ekor].filter(Boolean).join("-"), ada = new Set(terpakai.map((x) => String(x || "").trim().toUpperCase()));
  let no = dasar; for (let i = 2; ada.has(no); i += 1) no = `${dasar}-${i}`;
  return no;
}

export function PembelianBaru({ api, headers, supplier, saran, flash = () => {}, unitDariOrder, onClose, onTersimpan, onBayar }) {
  const [baris, setBaris] = useState(() => [kosong()]);
  const [h, setH] = useState({ tanggal: hariIni(), jatuh_tempo: "", no_invoice_supplier: "", ppn_enabled: false, pph23_enabled: false });
  const [err, setErr] = useState(""), [sibuk, setSibuk] = useState(false), [hasil, setHasil] = useState(null);
  const [poBuka, setPoBuka] = useState(false), [q, setQ] = useState(""), [po, setPo] = useState([]), [poLoad, setPoLoad] = useState(false);
  const ops = useMemo(() => opsiSupplier(saran, supplier.id), [saran, supplier.id]);
  const pakai = (b, isi) => { ubah(b.k, isi); flash(isi.total_harga ? `Terisi dari input terakhir, harga ${fRp(isi.total_harga)}` : "Terisi dari input terakhir"); };
  const kunci = useRef(kunciBaru()), akhir = useRef(null), fokus = useRef(false);
  const ubah = (k, p) => setBaris((bs) => bs.map((b) => (b.k === k ? { ...b, ...p } : b)));
  const tambah = (salin) => { fokus.current = true; setBaris((bs) => [...bs, kosong(salin || bs[bs.length - 1])]); };
  useEffect(() => { if (fokus.current && akhir.current) { fokus.current = false; akhir.current.focus(); } }, [baris.length]);
  useEffect(() => {
    if (!poBuka) return undefined;
    let hidup = true; setPoLoad(true);
    const t = setTimeout(async () => {
      try { const r = await axios.get(`${api}/admin/orders`, { headers, params: { limit: 100, ...(q.trim() ? { q: q.trim() } : {}) } }); if (hidup) setPo((r.data?.items || []).flatMap(unitDariOrder)); }
      catch { if (hidup) { setPo([]); setErr("Daftar PO gagal dimuat. Coba lagi."); } }
      if (hidup) setPoLoad(false);
    }, 300);
    return () => { hidup = false; clearTimeout(t); };
  }, [poBuka, q]); // eslint-disable-line react-hooks/exhaustive-deps
  const tarik = (u) => setBaris((bs) => {
    if (bs.some((b) => b.po === u.key)) return bs.filter((b) => b.po !== u.key);
    return [...bs.filter((b) => b.nopol || b.no_rangka || b.catatan || digit(b.total_harga)), { ...kosong(), po: u.key, vehicle_type: u.vehicle_type, nopol: u.nopol, no_rangka: u.no_rangka, asal_kota: u.asal_kota, tujuan_kota: u.tujuan_kota }];
  });
  const isi = baris.filter(terisi), dpp = isi.reduce((a, b) => a + (Number(digit(b.total_harga)) || 0), 0);
  const total = isi.reduce((a, b) => { const n = Number(digit(b.total_harga)) || 0; return a + n + (h.ppn_enabled ? Math.round(n * 0.011) : 0) - (h.pph23_enabled ? Math.round(n * 0.02) : 0); }, 0);
  const simpan = async () => {
    const kurang = baris.map((b, i) => (terisi(b) && !Number(digit(b.total_harga)) ? i + 1 : 0)).filter(Boolean);
    if (!isi.length) { setErr("Isi minimal 1 unit."); return; }
    if (kurang.length) { setErr(`Harga belum diisi di baris ${kurang.join(", ")}.`); return; }
    const sama = isi.filter((b) => (supplier.jobs || []).some((j) => ((nk(b.nopol) && nk(b.nopol) === nk(j.nopol)) || (nk(b.no_rangka) && nk(b.no_rangka) === nk(j.no_rangka))) && nk(b.asal_kota) === nk(j.asal_kota) && nk(b.tujuan_kota) === nk(j.tujuan_kota)));
    if (sama.length && !window.confirm(`Unit dan rute yang sama sudah pernah dicatat di supplier ini:\n${sama.map((b) => b.nopol || b.no_rangka).join(", ")}\n\nTetap simpan sebagai pembelian baru?`)) return;
    setErr(""); setSibuk(true);
    try {
      const r = await axios.post(`${api}/admin/suppliers/${supplier.id}/pembelian`, { ...h, key: kunci.current, items: baris.map((b) => ({ ...b, total_harga: Number(digit(b.total_harga)) || 0 })) }, { headers });
      setHasil(r.data); onTersimpan(r.data);
    } catch (e) { const d = e?.response?.data?.detail; setErr(typeof d === "string" ? d : "Belum tersimpan. Periksa koneksi lalu tekan Simpan lagi, data tidak akan dobel."); }
    setSibuk(false);
  };
  const lagi = () => { kunci.current = kunciBaru(); setHasil(null); setBaris([kosong()]); setPoBuka(false); setH((x) => ({ ...x, no_invoice_supplier: "", jatuh_tempo: "" })); };
  const tutup = () => { if (sibuk) return; if (!hasil && isi.some((b) => b.nopol || b.no_rangka || digit(b.total_harga)) && !window.confirm("Pembelian ini belum disimpan. Tutup dan buang isiannya?")) return; onClose(); };

  if (hasil) return (
    <Layar judul="Pembelian tersimpan" sub={supplier.nama} onClose={onClose} testid="beli">
      <div className="pb-ok"><div>Nomor pembelian</div><div className="n" data-testid="beli-nomor">{hasil.no_faktur}</div><div>{hasil.jumlah_unit} unit, total {fRp(hasil.total)}</div>
        <div className="t"><button type="button" className="u" onClick={() => onBayar(hasil)} data-testid="beli-bayar"><Wallet {...ik} />Bayar sekarang</button><button type="button" onClick={lagi} data-testid="beli-lagi"><Plus {...ik} />Pembelian baru lagi</button><button type="button" onClick={onClose}>Selesai</button></div></div>
    </Layar>);
  return (
    <Layar judul="Pembelian baru" sub={supplier.nama} onClose={tutup} testid="beli"
      bawah={<><div className="pb-jml">{isi.length} unit{total !== dpp ? `, harga ${fRp(dpp)}` : ""}<b data-testid="beli-total">{fRp(total)}</b></div><button type="button" className="u" onClick={simpan} disabled={sibuk} data-testid="beli-simpan">{sibuk ? "Menyimpan…" : "Simpan pembelian"}</button></>}>
      {err && <div className="pb-er" role="alert" data-testid="beli-err">{err}</div>}
      <div className="pb-kepala">
        <label className="l">Tanggal<input type="date" value={h.tanggal} onChange={(e) => setH({ ...h, tanggal: e.target.value })} data-testid="beli-tgl" /></label>
        <label className="l">Jatuh tempo (opsional)<input type="date" value={h.jatuh_tempo} onChange={(e) => setH({ ...h, jatuh_tempo: e.target.value })} /></label>
        <label className="l" style={{ gridColumn: "1 / -1" }}>No. invoice / deal (opsional)<input value={h.no_invoice_supplier} maxLength={60} onChange={(e) => setH({ ...h, no_invoice_supplier: e.target.value })} data-testid="beli-inv" /></label>
        <button type="button" style={{ gridColumn: "1 / -1", minHeight: 44 }} onClick={() => { const u = baris.find((b) => b.no_rangka || b.nopol); if (!u) { setErr("Pilih unitnya dulu, lalu tekan Buat nomor deal."); return; } setErr(""); setH({ ...h, no_invoice_supplier: nomorDeal(supplier.nama, u, (supplier.jobs || []).map((j) => j.no_invoice_supplier)) }); }} data-testid="beli-deal">Tidak ada invoice? Buat nomor deal</button>
      </div>
      <div className="pb-cek"><label><input type="checkbox" checked={h.ppn_enabled} onChange={(e) => setH({ ...h, ppn_enabled: e.target.checked })} />PPN 1,1%</label><label><input type="checkbox" checked={h.pph23_enabled} onChange={(e) => setH({ ...h, pph23_enabled: e.target.checked })} />Potong PPh 23 (2%)</label></div>
      <div className="pb-kartu">
        <button type="button" className={poBuka ? "on" : ""} onClick={() => setPoBuka((v) => !v)} aria-expanded={poBuka} data-testid="beli-po"><Search {...ik} />Tarik unit dari PO</button>
        {poBuka && <><input style={{ marginTop: 10 }} aria-label="Cari PO" placeholder="Cari no. PO, nopol, rangka, pelanggan, atau kota" value={q} onChange={(e) => setQ(e.target.value)} data-testid="beli-po-cari" />
          <div className="pb-po">{poLoad ? "Memuat…" : po.length ? po.map((u) => { const on = baris.some((b) => b.po === u.key); return <button type="button" key={u.key} className={on ? "on" : ""} aria-pressed={on} onClick={() => tarik(u)} data-testid="beli-po-unit"><span>{on ? "Terpilih: " : ""}{u.nopol || u.no_rangka || "Tanpa nopol"}, {u.vehicle_type}<small>{u.asal_kota} → {u.tujuan_kota}{u.customer ? `, ${u.customer}` : ""}</small></span></button>; }) : "Tidak ada PO yang cocok."}</div></>}
      </div>
      {baris.map((b, i) => (
        <div key={b.k} className="pb-kartu pb-baris" data-testid="beli-baris">
          <span className="no">{i + 1}</span>
          <Saran inputRef={i === baris.length - 1 ? akhir : null} aria-label={`Unit baris ${i + 1}`} placeholder="Unit" value={b.vehicle_type} opsi={ops.unit} onChange={(v) => ubah(b.k, { vehicle_type: v })} onPilih={(o) => (o.isi ? pakai(b, o.isi) : ubah(b.k, { vehicle_type: o.v }))} testid={`beli-unit-${i}`} />
          <input aria-label={`Nopol baris ${i + 1}`} placeholder="No. polisi" value={b.nopol} onChange={(e) => ubah(b.k, { nopol: e.target.value.toUpperCase() })} />
          <input aria-label={`Rangka baris ${i + 1}`} placeholder="No. rangka" value={b.no_rangka} onChange={(e) => ubah(b.k, { no_rangka: e.target.value.toUpperCase() })} />
          <Saran aria-label={`Asal baris ${i + 1}`} placeholder="Asal" value={b.asal_kota} opsi={ops.kota} onChange={(v) => ubah(b.k, { asal_kota: v })} testid={`beli-asal-${i}`} />
          <Saran aria-label={`Tujuan baris ${i + 1}`} placeholder="Tujuan" value={b.tujuan_kota} opsi={ops.kota} onChange={(v) => ubah(b.k, { tujuan_kota: v })} testid={`beli-tujuan-${i}`} />
          <input aria-label={`Harga baris ${i + 1}`} className="uang" inputMode="numeric" placeholder="Harga (Rp)" value={rupiahIsi(b.total_harga)} onChange={(e) => ubah(b.k, { total_harga: digit(e.target.value) })} onKeyDown={(e) => { if (e.key === "Enter" && i === baris.length - 1) tambah(); }} />
          <span className="ak"><button type="button" className="ik" onClick={() => tambah(b)} aria-label={`Salin baris ${i + 1}`} title="Salin ke baris baru"><Copy {...ik} /></button><button type="button" className="ik" onClick={() => setBaris((bs) => (bs.length > 1 ? bs.filter((x) => x.k !== b.k) : [kosong()]))} aria-label={`Hapus baris ${i + 1}`}><Trash2 {...ik} /></button></span>
          <div className="ket"><Saran aria-label={`Keterangan baris ${i + 1}`} placeholder="Keterangan (opsional)" value={b.catatan} opsi={ops.catatan} onChange={(v) => ubah(b.k, { catatan: v })} />{!digit(b.total_harga) && ops.hargaTerakhir(b) > 0 && <button type="button" style={{ marginTop: 8 }} onClick={() => pakai(b, { total_harga: String(ops.hargaTerakhir(b)) })} data-testid={`beli-harga-lama-${i}`}>Pakai harga terakhir {fRp(ops.hargaTerakhir(b))}</button>}</div>
        </div>))}
      <button type="button" onClick={() => tambah()} data-testid="beli-tambah"><Plus {...ik} />Tambah unit</button>
    </Layar>);
}

export function LaporanPembelian({ api, headers, awalCari = "", onBuka, onClose }) {
  const [items, setItems] = useState(null), [err, setErr] = useState("");
  const [f, setF] = useState({ status: "semua", dari: "", sampai: "", cari: awalCari });
  const [pilih, setPilih] = useState(() => new Set()), [rekap, setRekap] = useState(null);
  useEffect(() => { let hidup = true; axios.get(`${api}/admin/pembelian`, { headers }).then((r) => hidup && setItems(r.data?.items || [])).catch(() => hidup && setErr("Laporan gagal dimuat. Tutup lalu buka lagi.")); return () => { hidup = false; }; }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const kid = (x) => `${x.supplier_id}:${x.id}`;
  const tampil = useMemo(() => { const c = f.cari.trim().toLowerCase(); return (items || []).filter((x) => (f.status === "semua" || (f.status === "lunas") === (x.status === "lunas")) && (!f.dari || x.tanggal >= f.dari) && (!f.sampai || x.tanggal <= f.sampai)
    && (!c || [x.no_faktur, x.nama, x.supplier_nama, x.no_invoice_supplier, ...x.units.map((u) => `${u.nopol} ${u.no_rangka}`)].join(" ").toLowerCase().includes(c))); }, [items, f]);
  const dipilih = tampil.filter((x) => pilih.has(kid(x))), dasar = dipilih.length ? dipilih : tampil, jml = (k) => dasar.reduce((a, x) => a + x[k], 0);
  const buat = useCallback((g) => modelPembelian(rekap || [], g), [rekap]);
  return (<>
    <Layar judul="Laporan pembelian" sub={items ? `${tampil.length} nomor pembelian` : "Memuat…"} onClose={onClose} testid="lapbeli"
      bawah={<><div className="pb-jml">{dipilih.length ? `${dipilih.length} nomor dipilih` : `${tampil.length} nomor`}, sisa {fRp(jml("sisa"))}<b>{fRp(jml("total"))}</b></div>
        {dipilih.length > 0 && <button type="button" onClick={() => setPilih(new Set())}>Batal pilih</button>}<button type="button" className="u" disabled={!dasar.length} onClick={() => setRekap(dasar)} data-testid="lapbeli-rekap"><FileText {...ik} />{dipilih.length ? `Rekap ${dipilih.length} nomor` : "Rekap semua"}</button></>}>
      <div className="pb-fil">
        <input className="c" aria-label="Cari pembelian" placeholder="Cari nomor, supplier, nopol, atau rangka" value={f.cari} onChange={(e) => setF({ ...f, cari: e.target.value })} data-testid="lapbeli-cari" />
        {STATUS_BAYAR.map(([k, l]) => <button key={k} type="button" className={f.status === k ? "on" : ""} aria-pressed={f.status === k} onClick={() => setF({ ...f, status: k })} data-testid={`lapbeli-${k}`}>{l}</button>)}
        <label>Dari<input type="date" value={f.dari} onChange={(e) => setF({ ...f, dari: e.target.value })} /></label><label>Sampai<input type="date" value={f.sampai} onChange={(e) => setF({ ...f, sampai: e.target.value })} /></label>
      </div>
      {err && <div className="pb-er" role="alert">{err}</div>}
      {items && !tampil.length && <div className="pb-ok">Tidak ada pembelian yang cocok.</div>}
      {tampil.map((x) => { const id = kid(x), [st, w] = STATUS_BELI[x.status]; return (
        <div key={id} className="pb-kartu pb-lap" data-testid="lapbeli-baris">
          <input type="checkbox" checked={pilih.has(id)} onChange={() => setPilih((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; })} aria-label={`Pilih ${x.no_faktur || x.nama}`} />
          <div><div className="n">{x.no_faktur || `Belum bernomor (${x.nama})`}</div><div className="s">{x.supplier_nama}</div><div className="s">{tgl(x.tanggal)}, {x.units.length} unit{x.jatuh_tempo ? `, jatuh tempo ${tgl(x.jatuh_tempo)}` : ""}{x.no_invoice_supplier ? `, invoice ${x.no_invoice_supplier}` : ""}</div></div>
          <div className="r"><b>{fRp(x.total)}</b>{x.status !== "lunas" && <>Sisa {fRp(x.sisa)}<br /></>}<span style={{ color: w, fontWeight: 700 }}>{st}</span></div>
          <div className="ak">{x.sisa > 0 && <button type="button" onClick={() => onBuka(x, true)} data-testid="lapbeli-bayar"><Wallet {...ik} />Bayar</button>}<button type="button" onClick={() => setRekap([x])}><FileText {...ik} />Rekap</button><button type="button" onClick={() => onBuka(x, false)}>Buka supplier</button></div>
        </div>); })}
    </Layar>
    {rekap && <DokModal judul="Rekap pembelian" buat={buat} status={STATUS_BAYAR} awal={{ status: f.status }} onClose={() => setRekap(null)} />}
  </>);
}
