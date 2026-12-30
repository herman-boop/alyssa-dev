/* eslint-disable */
import { useCallback, useEffect, useRef, useState } from "react";
import axios from "axios";
import jsPDF from "jspdf";
import html2canvas from "html2canvas";
import { scanFoto } from "./dokumenScan";
import { fotoKendaraan, htmlSuratPengantar, modeSuratAwal } from "./suratPengantar";
import FotoKendaraan from "./FotoKendaraan";

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
const API = `${BACKEND_URL}/api`;
const PIN_KEY = "aal_admin_pin";

const TIPE_SIM = ["A", "B1", "B2", "C", "D"];
const STATUS_OPTS = ["aktif", "nonaktif"];

/* ── helpers ── */
const fmtDate = (s) => {
  if (!s) return "—";
  try { return new Date(s).toLocaleDateString("id-ID", { day: "2-digit", month: "short", year: "numeric" }); } catch { return s; }
};

/* ── Kesiapan operasional -- dihitung dari data yang beneran ada:
   kelengkapan profil, kelengkapan foto KTP/SIM, rekam jejak pengiriman,
   dan catatan warning/komplain yang dicatat manual oleh admin. ── */
function computeDriverStats(drv, orders) {
  const profileFields = [drv.no_hp, drv.no_ktp, drv.no_sim, drv.tipe_sim, drv.alamat];
  const profileFilled = profileFields.filter((v) => (v || "").toString().trim()).length;
  const fotoFilled = ["ktp", "sim"].filter((s) => drv[`foto_${s}`]).length;

  const myOrders = orders.filter((o) =>
    (o.driver_id && drv.driver_id && o.driver_id === drv.driver_id) ||
    (!o.driver_id && o.nama_driver && drv.nama && o.nama_driver.trim().toLowerCase() === drv.nama.trim().toLowerCase())
  );
  const selesai = myOrders.filter((o) => o.status === "DELIVERED").length;
  const totalDitugaskan = myOrders.length;

  const catatanLog = Array.isArray(drv.catatan_log) ? drv.catatan_log : [];
  const warningCount = catatanLog.filter((c) => c.jenis === "warning").length;
  const komplainCount = catatanLog.filter((c) => c.jenis === "komplain").length;
  const verified = drv.status !== "pending";

  const profilePct = (profileFilled / profileFields.length) * 100;
  const fotoPct = (fotoFilled / 2) * 100;
  const deliveryPct = totalDitugaskan > 0 ? (selesai / totalDitugaskan) * 100 : null;

  const parts = [profilePct, fotoPct];
  if (deliveryPct !== null) parts.push(deliveryPct);
  const baseScore = parts.reduce((a, b) => a + b, 0) / parts.length;
  const score = Math.round(Math.max(0, baseScore - warningCount * 8 - komplainCount * 12));

  let tier = "siap", tierLabel = "Siap Ditugaskan";
  if (score < 50) { tier = "belum"; tierLabel = "Data Belum Lengkap"; }
  else if (score < 85) { tier = "perlu"; tierLabel = "Perlu Dilengkapi"; }

  return { profileFilled, profileTotal: profileFields.length, fotoFilled, selesai, totalDitugaskan, warningCount, komplainCount, verified, score, tier, tierLabel };
}

const TIER_META = {
  siap:  { bg: "#0d2a10", color: "#3fb950", border: "#238636", label: "Siap Ditugaskan" },
  perlu: { bg: "#2d2410", color: "#EF9F27", border: "#7a5c14", label: "Perlu Dilengkapi" },
  belum: { bg: "#2d1414", color: "#f85149", border: "#7a2020", label: "Data Belum Lengkap" },
};

function CircularScore({ score, tier, size = 74 }) {
  const t = TIER_META[tier] || TIER_META.perlu;
  const r = (size - 8) / 2;
  const c = 2 * Math.PI * r;
  const offset = c - (Math.min(100, Math.max(0, score)) / 100) * c;
  return (
    <div style={{ position: "relative", width: size, height: size, flexShrink: 0 }}>
      <svg width={size} height={size} style={{ transform: "rotate(-90deg)" }}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#21262d" strokeWidth="6" />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={t.color} strokeWidth="6" strokeDasharray={c} strokeDashoffset={offset} strokeLinecap="round" style={{ transition: "stroke-dashoffset .4s" }} />
      </svg>
      <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
        <div style={{ fontSize: size * 0.24, fontWeight: 800, color: "#e6edf3", lineHeight: 1 }}>{score}</div>
        <div style={{ fontSize: size * 0.11, color: "#6b7688", marginTop: 1 }}>/100</div>
      </div>
    </div>
  );
}

/* ── icons ── */
const IcoSearch  = () => <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>;
const IcoPlus    = () => <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>;
const IcoPencil  = () => <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>;
const IcoTrash   = () => <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>;
const IcoX       = () => <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>;
const IcoRefresh = () => <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>;
const IcoCamera  = () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>;
const IcoId      = () => <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><rect x="2" y="5" width="20" height="14" rx="2"/><line x1="2" y1="10" x2="22" y2="10"/></svg>;
const IcoPrint   = () => <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>;

const S = {
  root: { fontFamily: "-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif", background: "#0d1117", color: "#e6edf3", minHeight: "100vh" },
  topbar: { background: "#161b22", borderBottom: "1px solid #21262d", padding: "12px 20px", display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" },
  title: { fontSize: 16, fontWeight: 800, color: "#EF9F27", flex: 1 },
  btn: (bg, color = "#fff") => ({ padding: "7px 14px", borderRadius: 7, border: "none", background: bg, color, cursor: "pointer", fontSize: 12, fontWeight: 700, display: "inline-flex", alignItems: "center", gap: 6 }),
  btnGhost: { padding: "7px 14px", borderRadius: 7, border: "1px solid #30363d", background: "none", color: "#8b949e", cursor: "pointer", fontSize: 12, fontWeight: 700, display: "inline-flex", alignItems: "center", gap: 6 },
  input: { background: "#0d1117", border: "1px solid #30363d", borderRadius: 6, padding: "7px 10px", color: "#e6edf3", fontSize: 12, outline: "none", width: "100%", fontFamily: "inherit" },
  label: { fontSize: 10, color: "#8b949e", display: "block", marginBottom: 3, fontWeight: 600, textTransform: "uppercase", letterSpacing: ".5px" },
  card: { background: "#161b22", border: "1px solid #21262d", borderRadius: 12, overflow: "hidden" },
  pill: (c) => ({ display: "inline-block", padding: "2px 8px", borderRadius: 10, fontSize: 10, fontWeight: 700, background: c === "aktif" ? "#1a4a2a" : "#2d1a1a", color: c === "aktif" ? "#56d364" : "#f85149", border: `1px solid ${c === "aktif" ? "#2ea043" : "#f85149"}` }),
};

/* ── Pencarian driver: instan di sisi browser ──
   Cocok per potongan nama ("ag" → Agus, Agustiawan, juga Bagus; yang diawali "ag" tampil duluan),
   ID driver, nomor HP (≥3 angka), dan 4 angka belakang KTP (ketik angkanya saja). 0 = tidak cocok. */
export function skorDriver(d, q) {
  const t = String(q || "").trim().toLowerCase();
  if (!t) return 1;
  const nama = String(d.nama || "").toLowerCase();
  let s = 0;
  if (nama.startsWith(t)) s = 4;
  else if (nama.split(/\s+/).some((w) => w.startsWith(t))) s = 3;
  else if (nama.includes(t)) s = 1;
  if (String(d.driver_id || "").toLowerCase().includes(t)) s = Math.max(s, 2);
  const digits = t.replace(/\D/g, "");
  if (digits) {
    const ktp = String(d.no_ktp || "").replace(/\D/g, "");
    const hp = String(d.no_hp || "").replace(/\D/g, "");
    if (ktp && (digits.length > 4 ? ktp.includes(digits) : ktp.slice(-4).includes(digits))) s = Math.max(s, 2);
    if (digits.length >= 3 && hp.includes(digits)) s = Math.max(s, 2);
  }
  return s;
}
function cariDriver(drivers, q, limit) {
  const r = (drivers || []).map((d) => ({ d, s: skorDriver(d, q) })).filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || String(a.d.nama || "").localeCompare(String(b.d.nama || ""))).map((x) => x.d);
  return limit ? r.slice(0, limit) : r;
}

/* Halaman 2: STNK sebesar mungkin langsung dari foto (tanpa html2canvas) supaya tulisannya terbaca. */
function lampiranStnk(pdf, im, drv) {
  const c = document.createElement("canvas"); c.width = im.naturalWidth; c.height = im.naturalHeight; c.getContext("2d").drawImage(im, 0, 0);
  pdf.addPage(); pdf.setTextColor(15, 41, 66); pdf.setFont("helvetica", "bold"); pdf.setFontSize(14); pdf.text("LAMPIRAN: STNK", 12, 20);
  pdf.setTextColor(107, 114, 128); pdf.setFont("helvetica", "normal"); pdf.setFontSize(10); pdf.text([drv.nama, drv.nopol_mobil].filter(Boolean).join(", "), 12, 26);
  const k = Math.min(186 / c.width, 253 / c.height), w = c.width * k;
  pdf.addImage(c.toDataURL("image/jpeg", 0.93), "JPEG", (210 - w) / 2, 32, w, c.height * k);
}

/* ── Cetak Surat: search & pick driver ── */
function PrintSuratSearch({ drivers, onPrint, headers }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [printing, setPrinting] = useState(null);
  const ref = useRef();

  useEffect(() => {
    const close = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  const results = q.trim().length >= 2 ? cariDriver(drivers, q, 8) : [];

  return (
    <div ref={ref} style={{ position: "relative" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 6, background: "#1c2128", border: "1px solid #30363d", borderRadius: 7, padding: "6px 10px" }}>
        <IcoPrint />
        <input
          style={{ background: "none", border: "none", outline: "none", color: "#e6edf3", fontSize: 12, width: 180, fontFamily: "inherit" }}
          placeholder="Cetak surat — ketik nama / 4 digit KTP"
          value={q}
          onChange={e => { setQ(e.target.value); setOpen(true); }}
          onFocus={() => setOpen(true)}
        />
        {q && <button onClick={() => { setQ(""); setOpen(false); }} style={{ background: "none", border: "none", color: "#8b949e", cursor: "pointer", padding: 0, display: "flex" }}><IcoX /></button>}
      </div>
      {open && results.length > 0 && (
        <div style={{ position: "absolute", top: "110%", left: 0, right: 0, background: "#161b22", border: "1px solid #30363d", borderRadius: 8, zIndex: 999, boxShadow: "0 8px 24px #0008", overflow: "hidden" }}>
          {results.map(d => (
            <button key={d.driver_id} onClick={async () => {
              setPrinting(d.driver_id);
              try {
                // Fetch detail lengkap agar foto_ktp/foto_sim tersedia
                const r = await axios.get(`${process.env.REACT_APP_BACKEND_URL}/api/admin/drivers/${d.driver_id}`, { headers });
                onPrint(r.data);
              } catch { onPrint(d); }
              finally { setPrinting(null); setQ(""); setOpen(false); }
            }}
              style={{ width: "100%", display: "flex", alignItems: "center", gap: 10, padding: "9px 12px", background: "none", border: "none", borderBottom: "1px solid #21262d", color: "#e6edf3", cursor: "pointer", textAlign: "left" }}>
              <span style={{ fontSize: 20 }}>👤</span>
              <div>
                <div style={{ fontSize: 13, fontWeight: 700 }}>{d.nama}</div>
                <div style={{ fontSize: 10, color: "#8b949e" }}>{d.driver_id} · HP: {d.no_hp || "—"} · KTP: {d.no_ktp ? `****${d.no_ktp.slice(-4)}` : "—"} · SIM {d.tipe_sim || "—"}</div>
              </div>
              <span style={{ marginLeft: "auto", fontSize: 11, color: "#EF9F27", fontWeight: 700 }}>{printing === d.driver_id ? "⏳..." : "🖨 Cetak"}</span>
            </button>
          ))}
        </div>
      )}
      {open && q.trim().length >= 2 && results.length === 0 && (
        <div style={{ position: "absolute", top: "110%", left: 0, right: 0, background: "#161b22", border: "1px solid #30363d", borderRadius: 8, zIndex: 999, padding: "12px", fontSize: 12, color: "#8b949e", textAlign: "center" }}>
          Tidak ditemukan
        </div>
      )}
    </div>
  );
}

export default function DriverData({ embedded = false }) {
  const [pin] = useState(() => localStorage.getItem(PIN_KEY) || "");
  const headers = { "X-Admin-Pin": pin };

  const [drivers, setDrivers] = useState([]);
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [filterStatus, setFilterStatus] = useState("");
  const [filterSim, setFilterSim] = useState("");
  const [filterTier, setFilterTier] = useState("");
  const [toast, setToast] = useState("");
  const [modal, setModal] = useState(null); // null | { mode:"add"|"edit", driver? }
  const [detail, setDetail] = useState(null); // driver for foto/detail view

  const flash = (msg) => { setToast(msg); setTimeout(() => setToast(""), 2500); };

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = {};
      if (filterStatus) params.status = filterStatus;   // pencarian teks difilter langsung di browser (instan)
      const [rDrivers, rOrders] = await Promise.all([
        axios.get(`${API}/admin/drivers`, { headers, params }),
        axios.get(`${API}/admin/orders`, { headers, params: { limit: 500 } }).catch(() => ({ data: { items: [] } })),
      ]);
      setDrivers(rDrivers.data.items || []);
      setOrders(rOrders.data.items || []);
    } catch { flash("Gagal memuat data"); }
    finally { setLoading(false); }
  }, [filterStatus, pin]);

  useEffect(() => { load(); }, [load]);

  const driversWithStats = drivers.map((d) => ({ ...d, _stats: computeDriverStats(d, orders) }));
  const visibleDrivers = cariDriver(driversWithStats, search).filter((d) =>
    (!filterSim || d.tipe_sim === filterSim) && (!filterTier || d._stats.tier === filterTier)
  );
  const tierCounts = driversWithStats.reduce((acc, d) => { acc[d._stats.tier] = (acc[d._stats.tier] || 0) + 1; return acc; }, {});

  const deleteDriver = async (driverId, nama) => {
    if (!window.confirm(`Hapus driver "${nama}"? Data tidak bisa dikembalikan.`)) return;
    try {
      await axios.delete(`${API}/admin/drivers/${driverId}`, { headers });
      flash("Driver dihapus");
      load();
    } catch { flash("Gagal hapus"); }
  };

  // Surat Pengantar: pilih tampilan dulu (KTP + SIM berdampingan, atau SIM saja), lalu dibuat PDF.
  const [suratPilih, setSuratPilih] = useState(null); // { drv, mode, ken: {mobil, stnk} }
  const [fotoKen, setFotoKen] = useState(null);         // { jenis, file } yang sedang dirapikan
  const bukaSurat = (drv) => setSuratPilih({ drv, mode: modeSuratAwal(drv), ken: { mobil: true, stnk: true } });
  const simpanNopol = async (id, v) => { try { await axios.patch(`${API}/admin/drivers/${id}/nopol`, { nopol_mobil: v }, { headers }); return true; } catch { flash("Gagal menyimpan no. polisi"); return false; } };
  const printSurat = async (drv, mode = modeSuratAwal(drv), ken = {}) => {
    const tgl = new Date().toLocaleDateString("id-ID", { day: "2-digit", month: "long", year: "numeric" });
    // foto kendaraan dimuat dulu: ukurannya dipakai supaya tidak gepeng, dan STNK dipakai lagi di lampiran
    const fk = {}, rasio = {};
    await Promise.all(fotoKendaraan(drv, ken).map((f) => new Promise((res) => { const im = new Image(); im.crossOrigin = "anonymous"; im.onload = () => { fk[f.k] = im; rasio[f.k] = im.naturalWidth / im.naturalHeight; res(); }; im.onerror = res; im.src = f.src; })));
    const container = document.createElement("div");
    container.style.cssText = "position:fixed;left:-9999px;top:0;width:700px;background:#F6F4F0;";
    container.innerHTML = htmlSuratPengantar(drv, { mode, tgl, logoUrl: `${window.location.origin}/logo.png`, kendaraan: { mobil: !!fk.mobil, stnk: !!fk.stnk }, rasio });
    document.body.appendChild(container);
    // html2canvas mengukur garis dasar huruf dengan <img> 1px; aturan img{display:block} situs ini membuat ukurannya meleset dan semua teks turun
    const ukurHuruf = document.createElement("style"); ukurHuruf.textContent = 'img[width="1"]{display:inline !important}'; document.head.appendChild(ukurHuruf);

    try {
      const imgs = Array.from(container.querySelectorAll("img"));
      await Promise.all(imgs.map((img) => (img.complete ? Promise.resolve() : new Promise((res) => { img.onload = img.onerror = res; }))));
      await new Promise((r) => setTimeout(r, 60));

      const canvas = await html2canvas(container, { backgroundColor: "#F6F4F0", scale: fk.mobil || fk.stnk ? 3 : 2, useCORS: true, logging: false });
      const imgData = canvas.toDataURL("image/jpeg", 0.95);

      const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
      const pageW = pdf.internal.pageSize.getWidth();
      const pageH = pdf.internal.pageSize.getHeight();
      const margin = 12;
      const usableW = pageW - margin * 2;
      const imgH = (canvas.height / canvas.width) * usableW;
      const skala = Math.min(1, (pageH - margin * 2) / imgH);   // terlalu tinggi: dikecilkan utuh, bukan digepengkan
      pdf.setFillColor(246, 244, 240); pdf.rect(0, 0, pageW, pageH, "F"); // kanvas putih gading satu halaman penuh
      pdf.addImage(imgData, "JPEG", margin + (usableW * (1 - skala)) / 2, margin, usableW * skala, imgH * skala, undefined, "FAST");
      if (fk.stnk) lampiranStnk(pdf, fk.stnk, drv);
      pdf.save(`Surat-Pengantar-Driver-${(drv.nama || "driver").trim().replace(/\s+/g, "_")}.pdf`);
    } finally {
      document.body.removeChild(container); ukurHuruf.remove();
    }
  };

  const anyDriverFilterActive = !!(search || filterStatus || filterSim || filterTier);
  const resetDriverFilters = () => { setSearch(""); setFilterStatus(""); setFilterSim(""); setFilterTier(""); };

  return (
    <div style={{ ...S.root, minHeight: embedded ? "unset" : "100vh" }}>
      {/* Header */}
      <div style={{ padding: embedded ? "0 0 4px" : "18px 20px 4px", display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 12 }}>
        <div>
          {!embedded && <div style={{ fontSize: 19, fontWeight: 800, color: "#f2f5fa" }}>Data Driver</div>}
          <div style={{ fontSize: 12, color: "#6b7688", marginTop: embedded ? 0 : 2 }}>Kelola profil driver &amp; kesiapan operasional</div>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <PrintSuratSearch drivers={drivers} onPrint={bukaSurat} headers={headers} />
          <button style={S.btn("#2ea043")} onClick={() => setModal({ mode: "add" })}><IcoPlus /> Tambah Driver</button>
          <button style={S.btnGhost} onClick={load}><IcoRefresh /> Refresh</button>
          {!embedded && <a href="/admin" style={{ ...S.btnGhost, textDecoration: "none" }}>← Admin</a>}
        </div>
      </div>

      {/* Metric row */}
      <div className="adm-metric-row" style={{ display: "flex", gap: 10, padding: "14px 20px", flexWrap: "wrap" }}>
        {[
          { label: "Total Driver", val: drivers.length, icon: "👤", color: "#e6edf3" },
          { label: "Aktif", val: drivers.filter(d => d.status === "aktif").length, icon: "🟢", color: "#56d364" },
          { label: "Nonaktif", val: drivers.filter(d => d.status !== "aktif").length, icon: "⭕", color: "#8b949e" },
          { label: "Siap Ditugaskan", val: tierCounts.siap || 0, icon: "✅", color: "#3fb950" },
          { label: "Perlu Dilengkapi", val: tierCounts.perlu || 0, icon: "⚠️", color: "#EF9F27" },
          { label: "Data Belum Lengkap", val: tierCounts.belum || 0, icon: "🚫", color: "#f85149" },
        ].map(s => (
          <div key={s.label} onClick={() => { if (s.label === "Aktif") setFilterStatus(filterStatus === "aktif" ? "" : "aktif"); if (s.label === "Nonaktif") setFilterStatus(filterStatus === "nonaktif" ? "" : "nonaktif"); if (s.label === "Siap Ditugaskan") setFilterTier(filterTier === "siap" ? "" : "siap"); if (s.label === "Perlu Dilengkapi") setFilterTier(filterTier === "perlu" ? "" : "perlu"); if (s.label === "Data Belum Lengkap") setFilterTier(filterTier === "belum" ? "" : "belum"); }}
            style={{ flex: "1 1 140px", minWidth: 130, display: "flex", alignItems: "center", gap: 10, background: "#161b22", border: "1px solid #21262d", borderRadius: 12, padding: "12px 14px", cursor: ["Aktif","Nonaktif","Siap Ditugaskan","Perlu Dilengkapi","Data Belum Lengkap"].includes(s.label) ? "pointer" : "default" }}>
            <div style={{ width: 32, height: 32, borderRadius: 9, background: "#0d1117", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 14, flexShrink: 0 }}>{s.icon}</div>
            <div>
              <div style={{ fontSize: 19, fontWeight: 800, color: s.color, lineHeight: 1.1 }}>{s.val}</div>
              <div style={{ fontSize: 10, color: "#6b7688", marginTop: 2 }}>{s.label}</div>
            </div>
          </div>
        ))}
      </div>

      {/* Filter bar */}
      <div className="adm-filterbar-v2" style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", padding: "0 20px 16px" }}>
        <div style={{ position: "relative", flex: "1 1 220px", minWidth: 200 }}>
          <span style={{ position: "absolute", left: 9, top: "50%", transform: "translateY(-50%)", color: "#8b949e" }}><IcoSearch /></span>
          <input style={{ ...S.input, paddingLeft: 30 }} placeholder="Cari nama (ketik 2 huruf), ID, HP, atau 4 angka belakang KTP..." value={search} onChange={e => setSearch(e.target.value)} />
        </div>
        <select style={{ ...S.input, width: 140 }} value={filterStatus} onChange={e => setFilterStatus(e.target.value)}>
          <option value="">Semua Status</option>
          <option value="aktif">Aktif</option>
          <option value="nonaktif">Nonaktif</option>
        </select>
        <select style={{ ...S.input, width: 160 }} value={filterTier} onChange={e => setFilterTier(e.target.value)}>
          <option value="">Semua Kesiapan</option>
          <option value="siap">Siap Ditugaskan</option>
          <option value="perlu">Perlu Dilengkapi</option>
          <option value="belum">Data Belum Lengkap</option>
        </select>
        <select style={{ ...S.input, width: 130 }} value={filterSim} onChange={e => setFilterSim(e.target.value)}>
          <option value="">Semua SIM</option>
          {TIPE_SIM.map(t => <option key={t} value={t}>SIM {t}</option>)}
        </select>
        {anyDriverFilterActive && (
          <button style={S.btnGhost} onClick={resetDriverFilters}><IcoX /> Reset</button>
        )}
      </div>

      {/* Grid */}
      <div style={{ padding: "0 20px 20px" }}>
        {loading && <div style={{ color: "#8b949e", padding: 40, textAlign: "center" }}>Memuat...</div>}
        {!loading && visibleDrivers.length === 0 && (
          <div style={{ textAlign: "center", padding: 60, color: "#8b949e" }}>
            <div style={{ fontSize: 40, marginBottom: 12 }}>👷</div>
            <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 6 }}>{drivers.length === 0 ? "Belum ada driver" : "Tidak ada driver yang cocok"}</div>
            <div style={{ fontSize: 12 }}>{drivers.length === 0 ? 'Klik "Tambah Driver" untuk mulai input data' : "Coba ubah filter di atas"}</div>
          </div>
        )}
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {visibleDrivers.map(drv => (
            <DriverCard key={drv.driver_id} drv={drv} stats={drv._stats}
              onEdit={() => setModal({ mode: "edit", driver: drv })}
              onDelete={() => deleteDriver(drv.driver_id, drv.nama)}
              onDetail={() => setDetail(drv)}
              onPrint={() => bukaSurat(drv)}
            />
          ))}
        </div>
      </div>

      {/* Toast */}
      {toast && (
        <div style={{ position: "fixed", bottom: 24, left: "50%", transform: "translateX(-50%)", background: "#2ea043", color: "#fff", padding: "10px 20px", borderRadius: 8, fontWeight: 700, fontSize: 13, zIndex: 999, boxShadow: "0 4px 20px rgba(0,0,0,.4)" }}>
          {toast}
        </div>
      )}

      {/* Modal tambah/edit */}
      {modal && <DriverModal mode={modal.mode} driver={modal.driver} headers={headers} onClose={() => setModal(null)} onSaved={() => { setModal(null); load(); flash(modal.mode === "add" ? "Driver ditambahkan!" : "Data tersimpan!"); }} />}

      {/* Detail / foto modal */}
      {suratPilih && (() => {
        const dv = suratPilih.drv, md = suratPilih.mode;
        const tab = (val, label, ket) => (
          <button key={val} onClick={() => setSuratPilih({ ...suratPilih, mode: val })} data-testid={`surat-tab-${val}`}
            style={{ flex: 1, padding: "12px 10px", borderRadius: 10, cursor: "pointer", fontFamily: "inherit", textAlign: "left",
              background: md === val ? "#EF9F2722" : "#161b22", border: `1px solid ${md === val ? "#EF9F27" : "#30363d"}`, color: "#e6edf3" }}>
            <div style={{ fontWeight: 800, fontSize: 13 }}>{label}</div>
            <div style={{ fontSize: 11, color: "#8b949e", marginTop: 3 }}>{ket}</div>
          </button>);
        const adaKtp = !!dv.foto_ktp, adaSim = !!dv.foto_sim, ken = suratPilih.ken;
        const slot = (k, label) => {
          const ada = !!dv[`foto_${k}`];
          return (
            <div key={k} style={{ flex: 1, minWidth: 0 }} data-testid={`surat-slot-${k}`}>
              <label style={{ display: "block", cursor: "pointer" }}>
                <div style={{ aspectRatio: "4 / 3", borderRadius: 10, border: `1px ${ada ? "solid" : "dashed"} #6b7688`, background: ada ? `#161b22 url("${dv[`foto_${k}`]}") center/contain no-repeat` : "#161b22", display: "grid", placeItems: "center", fontSize: 13, fontWeight: 700, color: "#c9d1d9", textAlign: "center", padding: 8 }}>{ada ? "" : `Upload ${label}`}</div>
                <input type="file" accept="image/*" style={{ position: "absolute", width: 1, height: 1, opacity: 0 }} onChange={(e) => { const f = e.target.files[0]; e.target.value = ""; if (f) setFotoKen({ jenis: k, file: f }); }} data-testid={`surat-file-${k}`} />
                {ada && <span style={{ display: "block", textAlign: "center", fontSize: 12.5, fontWeight: 700, color: "#EF9F27", padding: "8px 0" }}>Ganti {label}</span>}
              </label>
              {ada && <label style={{ display: "flex", alignItems: "center", gap: 8, minHeight: 36, fontSize: 12.5, cursor: "pointer" }}><input type="checkbox" checked={ken[k]} onChange={(e) => setSuratPilih({ ...suratPilih, ken: { ...ken, [k]: e.target.checked } })} style={{ width: 18, height: 18 }} data-testid={`surat-ikut-${k}`} />Ikut dicetak</label>}
            </div>);
        };
        return (
          <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.6)", zIndex: 2000, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }} onClick={() => setSuratPilih(null)} data-testid="surat-pilih-modal">
            <div style={{ background: "#0d1117", border: "1px solid #30363d", borderRadius: 12, padding: 18, width: "min(460px, 100%)", maxHeight: "92vh", overflowY: "auto", boxSizing: "border-box", color: "#e6edf3" }} onClick={(e) => e.stopPropagation()}>
              <div style={{ fontWeight: 800, fontSize: 15 }}>Surat Pengantar — {dv.nama}</div>
              <div style={{ fontSize: 11.5, color: "#8b949e", margin: "4px 0 12px" }}>Pilih tampilan dokumen. Foto yang ada: KTP {adaKtp ? "✓" : "✗"} · SIM {adaSim ? "✓" : "✗"}</div>
              <div style={{ display: "flex", gap: 8 }}>
                {tab("pasangan", "KTP + SIM", "Dua foto berdampingan")}
                {tab("sim", "SIM saja", "Satu foto SIM di tengah")}
              </div>
              {md === "pasangan" && (!adaKtp || !adaSim) && <div style={{ fontSize: 11, color: "#EF9F27", marginTop: 10 }}>Foto {adaKtp ? "SIM" : adaSim ? "KTP" : "KTP dan SIM"} belum ada, jadi yang tampil hanya foto yang tersedia.</div>}
              {md === "sim" && !adaSim && <div style={{ fontSize: 11, color: "#EF9F27", marginTop: 10 }}>Foto SIM belum diunggah, surat tercetak tanpa foto.</div>}
              <div style={{ fontWeight: 800, fontSize: 13, margin: "16px 0 8px" }}>Kendaraan</div>
              <div style={{ display: "flex", gap: 10 }}>{slot("mobil", "foto mobil")}{slot("stnk", "STNK")}</div>
              <label style={{ display: "block", fontSize: 12, color: "#8b949e", marginTop: 10 }}>No. polisi
                <input style={{ ...S.input, fontSize: 15, marginTop: 4, minHeight: 42 }} value={dv.nopol_mobil || ""} maxLength={20} placeholder="Terisi otomatis dari foto, bisa diketik" onChange={(e) => setSuratPilih({ ...suratPilih, drv: { ...dv, nopol_mobil: e.target.value.toUpperCase() }, nopolUbah: true })} data-testid="surat-nopol" /></label>
              <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 16 }}>
                <button style={{ ...S.btnGhost, minHeight: 44, fontSize: 14, color: "#c9d1d9" }} onClick={() => setSuratPilih(null)}>Batal</button>
                <button style={{ ...S.btn("#EF9F27", "#1a1200"), minHeight: 44, fontSize: 14, padding: "0 20px" }} data-testid="surat-cetak" onClick={async () => { if (suratPilih.nopolUbah) await simpanNopol(dv.driver_id, dv.nopol_mobil || ""); setSuratPilih(null); load(); try { await printSurat(dv, md, ken); } catch { flash("Gagal membuat surat"); } }}>Buat PDF</button>
              </div>
            </div>
            {fotoKen && <FotoKendaraan key={fotoKen.jenis} jenis={fotoKen.jenis} file={fotoKen.file} driverId={dv.driver_id} headers={headers} onBatal={() => setFotoKen(null)}
              onSimpan={(baru, nopol) => { setFotoKen(null); flash("Foto tersimpan"); setSuratPilih((s) => ({ ...s, ken: { ...s.ken, [fotoKen.jenis]: true }, drv: { ...s.drv, ...baru, ...(nopol && !s.drv.nopol_mobil ? { nopol_mobil: nopol } : {}) }, nopolUbah: s.nopolUbah || (!!nopol && !s.drv.nopol_mobil) })); }} />}
          </div>);
      })()}
      {detail && <DetailModal drv={detail} headers={headers} onClose={() => { setDetail(null); load(); }} onPrint={(d) => bukaSurat(d || detail)} flash={flash} />}
    </div>
  );
}

/* ── Driver Card ── */
function initials(nama) {
  const parts = (nama || "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

const AVATAR_COLORS = ["#1f6feb", "#8957e5", "#2ea043", "#d29922", "#db6d28", "#bf3989"];
function avatarColor(seed) {
  const s = (seed || "").split("").reduce((a, c) => a + c.charCodeAt(0), 0);
  return AVATAR_COLORS[s % AVATAR_COLORS.length];
}

function DriverCard({ drv, stats, onEdit, onDelete, onDetail, onPrint }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const t = TIER_META[stats.tier] || TIER_META.perlu;
  const statItems = [
    { label: "Pengiriman Selesai", val: stats.selesai },
    { label: "Total Ditugaskan", val: stats.totalDitugaskan },
    { label: "Foto KTP/SIM", val: `${stats.fotoFilled}/2` },
    { label: "Data Profil", val: `${stats.profileFilled}/${stats.profileTotal}` },
  ];

  return (
    <div className="adm-driver-card" style={{ background: "#161b22", border: "1px solid #21262d", borderLeft: `3px solid ${t.color}`, borderRadius: 12, padding: "16px 18px", display: "flex", alignItems: "center", gap: 22, flexWrap: "wrap" }}>

      {/* Identitas */}
      <div style={{ display: "flex", gap: 12, alignItems: "center", minWidth: 220, flex: "1 1 220px" }}>
        <div style={{ width: 52, height: 52, borderRadius: 12, flexShrink: 0, background: avatarColor(drv.driver_id || drv.nama), display: "flex", alignItems: "center", justifyContent: "center", fontSize: 16, fontWeight: 800, color: "#fff", position: "relative" }}>
          {initials(drv.nama)}
          <span title={drv.status === "aktif" ? "Aktif" : "Nonaktif"} style={{ position: "absolute", bottom: -2, right: -2, width: 13, height: 13, borderRadius: "50%", background: drv.status === "aktif" ? "#3fb950" : "#6b7688", border: "2px solid #161b22" }} />
        </div>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontWeight: 800, fontSize: 14.5, color: "#e6edf3", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{drv.nama}</div>
          <div style={{ fontSize: 10.5, color: "#8b949e", marginTop: 2 }}>{drv.driver_id}</div>
          <div style={{ marginTop: 5, display: "flex", gap: 6, flexWrap: "wrap" }}>
            <span style={S.pill(drv.status === "aktif" ? "aktif" : "nonaktif")}>{drv.status}</span>
            {drv.tipe_sim && <span style={{ fontSize: 10, color: "#EF9F27", fontWeight: 700, border: "1px solid #7a5c14", background: "#2b1d0e", borderRadius: 8, padding: "2px 7px" }}>SIM {drv.tipe_sim}</span>}
            <span style={{ fontSize: 10, fontWeight: 700, borderRadius: 8, padding: "2px 7px", border: `1px solid ${stats.verified ? "#238636" : "#7a5c14"}`, background: stats.verified ? "#0d2a10" : "#2d2410", color: stats.verified ? "#3fb950" : "#EF9F27" }}>
              {stats.verified ? "✅ Terverifikasi" : "⏳ Belum Verifikasi"}
            </span>
          </div>
          {drv.no_hp && <div style={{ fontSize: 11, color: "#8b949e", marginTop: 6 }}>📱 {drv.no_hp}</div>}
          {drv.alamat && <div style={{ fontSize: 10.5, color: "#6b7688", marginTop: 2, maxWidth: 220, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>📍 {drv.alamat}</div>}
          <div style={{ fontSize: 10, color: "#495267", marginTop: 2 }}>Bergabung {fmtDate(drv.created_at)}</div>
        </div>
      </div>

      {/* Skor performa */}
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 4, flexShrink: 0 }}>
        <div style={{ fontSize: 9.5, fontWeight: 700, letterSpacing: 0.5, color: "#5b6577", textTransform: "uppercase" }}>Kesiapan</div>
        <CircularScore score={stats.score} tier={stats.tier} />
      </div>

      {/* Detail performa */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: "6px 20px", flex: "1 1 200px", minWidth: 180 }}>
        {statItems.map((it) => (
          <div key={it.label}>
            <div style={{ fontSize: 14, fontWeight: 800, color: "#e6edf3" }}>{it.val}</div>
            <div style={{ fontSize: 9.5, color: "#6b7688" }}>{it.label}</div>
          </div>
        ))}
      </div>

      {/* Status kesiapan */}
      <div style={{ minWidth: 190, flex: "0 0 auto", background: t.bg, border: `1px solid ${t.border}`, borderRadius: 10, padding: "10px 12px" }}>
        <div style={{ fontSize: 11, fontWeight: 800, color: t.color }}>{t.label}</div>
        <div style={{ fontSize: 10, color: "#8b949e", marginTop: 4, lineHeight: 1.4 }}>
          {stats.warningCount === 0 && stats.komplainCount === 0
            ? (stats.tier === "siap" ? "Profil & rekam jejak lengkap." : stats.tier === "perlu" ? "Lengkapi foto/data profil driver." : "Data profil & foto masih minim.")
            : `⚠️ ${stats.warningCount} warning · 🚩 ${stats.komplainCount} komplain tercatat`}
        </div>
      </div>

      {/* Aksi */}
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginLeft: "auto", position: "relative" }}>
        <button style={{ ...S.btn("#EF9F27", "#000"), fontSize: 11, padding: "6px 12px" }} onClick={onDetail}><IcoId /> Lihat Detail</button>
        <button style={{ ...S.btn("none", "#8b949e"), border: "1px solid #30363d", fontSize: 11, padding: "6px 10px" }} onClick={onEdit}><IcoPencil /> Edit</button>
        <button style={{ ...S.btn("none", "#8b949e"), border: "1px solid #30363d", fontSize: 11, padding: "6px 10px" }} onClick={onPrint}><IcoPrint /> Surat</button>
        <button onClick={() => setMenuOpen((v) => !v)} style={{ ...S.btn("none", "#8b949e"), border: "1px solid #30363d", fontSize: 13, padding: "6px 10px" }}>⋮</button>
        {menuOpen && (
          <div onMouseLeave={() => setMenuOpen(false)} style={{ position: "absolute", top: "110%", right: 0, background: "#161b22", border: "1px solid #30363d", borderRadius: 8, overflow: "hidden", zIndex: 20, minWidth: 130, boxShadow: "0 8px 24px #0008" }}>
            <button onClick={() => { setMenuOpen(false); onDelete(); }} style={{ width: "100%", padding: "9px 12px", border: "none", background: "none", color: "#f85149", fontSize: 11.5, fontWeight: 700, textAlign: "left", cursor: "pointer", display: "flex", alignItems: "center", gap: 6 }}>
              <IcoTrash /> Hapus Driver
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

/* ── Driver Modal (Tambah / Edit) ── */
function DriverModal({ mode, driver, headers, onClose, onSaved }) {
  const [form, setForm] = useState({ nama: "", no_hp: "", no_ktp: "", no_sim: "", tipe_sim: "B1", alamat: "", status: "aktif", ...driver });
  const [saving, setSaving] = useState(false);
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));
  // Scan KTP/SIM otomatis: foto hasil potongan ditahan di sini dan baru diunggah saat driver disimpan.
  const [scanning, setScanning] = useState(false);
  const [scanMsg, setScanMsg] = useState({ ok: "", warn: [], err: "" });
  const [fotoBaru, setFotoBaru] = useState({ ktp: null, sim: null, mobil: null, stnk: null });     // { blob, url }
  const [fotoKen, setFotoKen] = useState(null);     // { jenis, file } yang sedang dirapikan
  const nopolAwal = (driver && driver.nopol_mobil) || "";
  const scanRef = useRef(null);
  useEffect(() => () => { ["ktp", "sim"].forEach(k => fotoBaru[k] && URL.revokeObjectURL(fotoBaru[k].url)); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const doScan = async (files) => {
    const list = Array.from(files || []);
    if (!list.length) return;
    setScanning(true); setScanMsg({ ok: "", warn: [], err: "" });
    const API_ = `${process.env.REACT_APP_BACKEND_URL}/api`;
    const post = async (blob) => {
      const fd = new FormData(); fd.append("foto", blob, "scan.jpg");
      const r = await axios.post(`${API_}/admin/drivers/scan-dokumen`, fd, { headers, timeout: 120000 });
      return r.data;
    };
    const filled = {}; const warn = []; const baru = { ...fotoBaru }; let err = "";
    for (const f of list) {
      try {
        const r = await scanFoto(f, post);
        Object.assign(filled, r.fields); warn.push(...r.peringatan);
        ["ktp", "sim"].forEach(k => { if (r[k]) { if (baru[k]) URL.revokeObjectURL(baru[k].url); baru[k] = { blob: r[k], url: URL.createObjectURL(r[k]) }; } });
      } catch (e) { err = e?.response?.data?.detail || e?.message || "Gagal membaca foto"; }
    }
    setForm(fm => ({ ...fm, ...filled }));
    setFotoBaru(baru);
    const n = Object.keys(filled).length;
    setScanMsg({ ok: n ? `${n} isian terisi otomatis. Periksa dulu sebelum menyimpan.` : "", warn: [...new Set(warn)], err: n ? "" : err });
    setScanning(false);
    if (scanRef.current) scanRef.current.value = "";
  };

  const submit = async () => {
    if (!form.nama.trim()) { alert("Nama wajib diisi"); return; }
    setSaving(true);
    try {
      const base = `${process.env.REACT_APP_BACKEND_URL}/api/admin/drivers`;
      let id = driver && driver.driver_id;
      if (mode === "add") { const r = await axios.post(base, form, { headers }); id = r.data.driver_id; }
      else await axios.patch(`${base}/${id}`, form, { headers });
      const gagalFoto = [];
      for (const k of ["ktp", "sim", "mobil", "stnk"]) {
        if (!fotoBaru[k]) continue;
        try {
          const fd = new FormData(); fd.append("foto", fotoBaru[k].blob, `${k}.jpg`);
          await axios.post(`${base}/${id}/foto/${k}`, fd, { headers });
        } catch { gagalFoto.push(k.toUpperCase()); }
      }
      const nopol = (form.nopol_mobil || "").trim();
      if (nopol !== nopolAwal) { try { await axios.patch(`${base}/${id}/nopol`, { nopol_mobil: nopol }, { headers }); } catch { alert("Driver tersimpan, tapi no. polisi gagal disimpan. Isi lagi lewat Edit driver."); } }
      if (gagalFoto.length) alert(`Driver tersimpan, tapi foto ${gagalFoto.join(" & ")} gagal diunggah. Upload ulang lewat Detail driver.`);
      onSaved();
    } catch (e) { alert("Gagal: " + (e?.response?.data?.detail || "error")); }
    finally { setSaving(false); }
  };

  const I = { background: "#0d1117", border: "1px solid #30363d", borderRadius: 6, padding: "7px 10px", color: "#e6edf3", fontSize: 12, outline: "none", width: "100%", fontFamily: "inherit" };
  const L2 = { fontSize: 10, color: "#8b949e", display: "block", marginBottom: 3, fontWeight: 600 };
  const G = { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 10 };

  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.7)", zIndex: 200, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }} onClick={onClose}>
      <div style={{ background: "#161b22", border: "1px solid #30363d", borderRadius: 12, width: "100%", maxWidth: 500, maxHeight: "90dvh", overflowY: "auto" }} onClick={e => e.stopPropagation()}>
        <div style={{ padding: "16px 20px", borderBottom: "1px solid #21262d", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div style={{ fontWeight: 800, fontSize: 14, color: "#EF9F27" }}>{mode === "add" ? "Tambah Driver Baru" : `Edit — ${driver.nama}`}</div>
          <button onClick={onClose} style={{ background: "none", border: "none", color: "#8b949e", cursor: "pointer" }}><IcoX /></button>
        </div>
        <div style={{ padding: 20 }}>
          <div style={{ marginBottom: 14, padding: 12, borderRadius: 10, border: "1px dashed #EF9F27", background: "#1a1408" }}>
            <div style={{ fontSize: 12, fontWeight: 800, color: "#EF9F27", marginBottom: 4 }}>📷 Scan KTP &amp; SIM otomatis</div>
            <div style={{ fontSize: 11, color: "#8b949e", marginBottom: 8, lineHeight: 1.5 }}>Foto KTP dan SIM boleh dalam satu foto. Nama, NIK, No. SIM, tipe SIM, alamat terisi sendiri, dan foto tiap kartu dipotong rapi lalu tersimpan saat Anda menekan simpan.</div>
            <input ref={scanRef} type="file" accept="image/*" multiple style={{ display: "none" }} onChange={e => doScan(e.target.files)} data-testid="driver-scan-input" />
            <button type="button" onClick={() => scanRef.current && scanRef.current.click()} disabled={scanning}
              style={{ padding: "8px 14px", borderRadius: 7, border: "none", background: "#EF9F27", color: "#000", fontWeight: 800, fontSize: 12, cursor: scanning ? "wait" : "pointer" }}>
              {scanning ? "Membaca foto…" : "Upload foto KTP / SIM"}
            </button>
            {scanMsg.ok && <div style={{ marginTop: 8, fontSize: 11, color: "#3fb950" }}>✅ {scanMsg.ok}</div>}
            {scanMsg.warn.map((w, i) => <div key={i} style={{ marginTop: 4, fontSize: 11, color: "#d29922" }}>⚠️ {w}</div>)}
            {scanMsg.err && <div style={{ marginTop: 8, fontSize: 11, color: "#f85149" }}>❌ {scanMsg.err}</div>}
            {(fotoBaru.ktp || fotoBaru.sim) && (
              <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
                {["ktp", "sim"].map(k => fotoBaru[k] && (
                  <div key={k} style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 10, color: "#8b949e", marginBottom: 3, fontWeight: 700 }}>Foto {k.toUpperCase()} (hasil potong)</div>
                    <img src={fotoBaru[k].url} alt={`Foto ${k}`} data-testid={`driver-scan-${k}`} style={{ width: "100%", aspectRatio: "85.6 / 53.98", objectFit: "contain", background: "#0d1117", borderRadius: 6, border: "1px solid #30363d", display: "block" }} />
                  </div>
                ))}
              </div>
            )}
          </div>
          <div style={{ marginBottom: 14, padding: 12, borderRadius: 10, border: "1px dashed #EF9F27", background: "#1a1408" }} data-testid="driver-kendaraan">
            <div style={{ fontSize: 12, fontWeight: 800, color: "#EF9F27", marginBottom: 4 }}>Foto mobil &amp; STNK</div>
            <div style={{ fontSize: 11, color: "#8b949e", marginBottom: 10, lineHeight: 1.5 }}>Dipotong dan diluruskan otomatis, lalu ikut tercetak di Surat Pengantar.</div>
            <div style={{ display: "flex", gap: 10 }}>
              {[["mobil", "foto mobil"], ["stnk", "STNK"]].map(([k, l]) => { const url = fotoBaru[k] ? fotoBaru[k].url : form[`foto_${k}`]; return (
                <label key={k} style={{ flex: 1, minWidth: 0, cursor: "pointer", position: "relative" }}>
                  <div style={{ aspectRatio: "4 / 3", borderRadius: 8, border: `1px ${url ? "solid" : "dashed"} #6b7688`, background: url ? `#0d1117 url("${url}") center/contain no-repeat` : "#0d1117", display: "grid", placeItems: "center", fontSize: 13, fontWeight: 700, color: "#c9d1d9", textAlign: "center", padding: 8 }}>{url ? "" : `Upload ${l}`}</div>
                  <input type="file" accept="image/*" style={{ position: "absolute", width: 1, height: 1, opacity: 0 }} onChange={e => { const f = e.target.files[0]; e.target.value = ""; if (f) setFotoKen({ jenis: k, file: f }); }} data-testid={`driver-file-${k}`} />
                  {url && <span style={{ display: "block", textAlign: "center", fontSize: 12, fontWeight: 700, color: "#EF9F27", padding: "8px 0 2px" }}>Ganti {l}</span>}
                </label>); })}
            </div>
            <label style={{ ...L2, marginTop: 10 }}>No. Polisi</label>
            <input style={I} value={form.nopol_mobil || ""} maxLength={20} onChange={e => set("nopol_mobil", e.target.value.toUpperCase())} placeholder="Terisi otomatis dari foto, bisa diketik" data-testid="driver-nopol" />
          </div>
          <div style={{ marginBottom: 10 }}>
            <label style={L2}>Nama Lengkap *</label>
            <input style={I} value={form.nama} onChange={e => set("nama", e.target.value)} placeholder="Budi Santoso" />
          </div>
          <div style={G}>
            <div><label style={L2}>No. HP</label><input style={I} value={form.no_hp} onChange={e => set("no_hp", e.target.value)} placeholder="0812..." /></div>
            <div><label style={L2}>Status</label><select style={I} value={form.status} onChange={e => set("status", e.target.value)}>{STATUS_OPTS.map(s => <option key={s}>{s}</option>)}</select></div>
          </div>
          <div style={G}>
            <div><label style={L2}>No. KTP</label><input style={I} value={form.no_ktp} onChange={e => set("no_ktp", e.target.value)} placeholder="3271..." /></div>
            <div><label style={L2}>No. SIM</label><input style={I} value={form.no_sim} onChange={e => set("no_sim", e.target.value)} placeholder="..." /></div>
          </div>
          <div style={{ marginBottom: 10 }}>
            <label style={L2}>Tipe SIM</label>
            <div style={{ display: "flex", gap: 6 }}>
              {TIPE_SIM.map(t => (
                <button key={t} onClick={() => set("tipe_sim", t)} style={{ padding: "5px 12px", borderRadius: 6, border: `1px solid ${form.tipe_sim === t ? "#EF9F27" : "#30363d"}`, background: form.tipe_sim === t ? "#2b1d0e" : "none", color: form.tipe_sim === t ? "#EF9F27" : "#8b949e", cursor: "pointer", fontWeight: 700, fontSize: 12 }}>
                  {t}
                </button>
              ))}
            </div>
          </div>
          <div style={{ marginBottom: 10 }}>
            <label style={L2}>Alamat</label>
            <textarea style={{ ...I, resize: "none" }} rows={2} value={form.alamat} onChange={e => set("alamat", e.target.value)} placeholder="Alamat domisili driver" />
          </div>
        </div>
        <div style={{ padding: "12px 20px", borderTop: "1px solid #21262d", display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <button onClick={onClose} style={{ padding: "8px 16px", borderRadius: 7, border: "1px solid #30363d", background: "none", color: "#8b949e", cursor: "pointer", fontSize: 12, fontWeight: 700 }}>Batal</button>
          <button onClick={submit} disabled={saving} style={{ padding: "8px 20px", borderRadius: 7, border: "none", background: "#EF9F27", color: "#000", cursor: "pointer", fontSize: 12, fontWeight: 800 }}>
            {saving ? "Menyimpan..." : mode === "add" ? "Tambah Driver" : "Simpan Perubahan"}
          </button>
        </div>
      </div>
      {fotoKen && <FotoKendaraan key={fotoKen.jenis} jenis={fotoKen.jenis} file={fotoKen.file} headers={headers} onBatal={() => setFotoKen(null)}
        onHasil={(blob, nopol) => { const k = fotoKen.jenis; setFotoBaru(b => { if (b[k]) URL.revokeObjectURL(b[k].url); return { ...b, [k]: { blob, url: URL.createObjectURL(blob) } }; }); if (nopol) setForm(f => (f.nopol_mobil ? f : { ...f, nopol_mobil: nopol })); setFotoKen(null); }} />}
    </div>
  );
}

/* ── Detail / Foto Modal ── */
function DetailModal({ drv, headers, onClose, onPrint, flash }) {
  const fileRefs = { ktp: useRef(), sim: useRef(), mobil: useRef(), stnk: useRef() };
  const [fotoKen, setFotoKen] = useState(null);
  const [uploading, setUploading] = useState(null);
  const [localDrv, setLocalDrv] = useState(drv);
  const [catatanLog, setCatatanLog] = useState(drv.catatan_log || []);
  const [newJenis, setNewJenis] = useState("warning");
  const [newCatatan, setNewCatatan] = useState("");
  const [savingCatatan, setSavingCatatan] = useState(false);

  const uploadFoto = async (slot, file) => {
    if (!file) return;
    setUploading(slot);
    const fd = new FormData(); fd.append("foto", file);
    try {
      const r = await axios.post(`${process.env.REACT_APP_BACKEND_URL}/api/admin/drivers/${drv.driver_id}/foto/${slot}`, fd, { headers: { ...headers, "Content-Type": "multipart/form-data" } });
      setLocalDrv(d => ({ ...d, [`foto_${slot}`]: r.data.url }));
      flash("Foto berhasil diupload!");
    } catch { flash("Gagal upload foto"); }
    finally { setUploading(null); }
  };

  const addCatatan = async () => {
    if (!newCatatan.trim()) return;
    setSavingCatatan(true);
    try {
      const r = await axios.post(`${process.env.REACT_APP_BACKEND_URL}/api/admin/drivers/${drv.driver_id}/catatan`, { jenis: newJenis, catatan: newCatatan.trim() }, { headers });
      setCatatanLog(log => [...log, r.data]);
      setNewCatatan("");
      flash(newJenis === "warning" ? "Warning dicatat" : "Komplain dicatat");
    } catch { flash("Gagal simpan catatan"); }
    finally { setSavingCatatan(false); }
  };

  const deleteCatatan = async (catatanId) => {
    if (!window.confirm("Hapus catatan ini?")) return;
    try {
      await axios.delete(`${process.env.REACT_APP_BACKEND_URL}/api/admin/drivers/${drv.driver_id}/catatan/${catatanId}`, { headers });
      setCatatanLog(log => log.filter(c => c.id !== catatanId));
      flash("Catatan dihapus");
    } catch { flash("Gagal hapus catatan"); }
  };

  const SLOTS = [
    { key: "ktp", label: "Foto KTP", ico: "🪪" },
    { key: "sim", label: "Foto SIM", ico: "💳" },
    { key: "mobil", label: "Foto Mobil", ico: "🚚", kendaraan: true },
    { key: "stnk", label: "STNK", ico: "📄", kendaraan: true },
  ];
  const verified = localDrv.status !== "pending";

  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.8)", zIndex: 200, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }} onClick={onClose}>
      {fotoKen && <FotoKendaraan key={fotoKen.jenis} jenis={fotoKen.jenis} file={fotoKen.file} driverId={drv.driver_id} headers={headers} onBatal={() => setFotoKen(null)}
        onSimpan={async (baru, nopol) => {
          const isi = nopol && !localDrv.nopol_mobil ? { nopol_mobil: nopol } : {};
          setFotoKen(null); setLocalDrv(d => ({ ...d, ...baru, ...isi })); flash("Foto berhasil diupload!");
          if (isi.nopol_mobil) { try { await axios.patch(`${API}/admin/drivers/${drv.driver_id}/nopol`, isi, { headers }); } catch { flash("Foto tersimpan, no. polisi gagal disimpan"); } }
        }} />}
      <div style={{ background: "#161b22", border: "1px solid #30363d", borderRadius: 12, width: "100%", maxWidth: 560, maxHeight: "90dvh", overflowY: "auto" }} onClick={e => e.stopPropagation()}>
        <div style={{ padding: "16px 20px", borderBottom: "1px solid #21262d", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div style={{ fontWeight: 800, fontSize: 14, color: "#EF9F27" }}>Detail Driver — {localDrv.nama}</div>
          <div style={{ display: "flex", gap: 6 }}>
            <button onClick={() => onPrint(localDrv)} style={{ ...S.btn("#30363d", "#e6edf3"), fontSize: 11, padding: "5px 10px" }}><IcoPrint /> Surat Pengantar</button>
            <button onClick={onClose} style={{ background: "none", border: "none", color: "#8b949e", cursor: "pointer" }}><IcoX /></button>
          </div>
        </div>
        <div style={{ padding: 20 }}>
          {/* Dokumen: KTP, SIM, foto mobil, STNK */}
          <div style={{ fontSize: 10, color: "#8b949e", fontWeight: 700, letterSpacing: .5, textTransform: "uppercase", marginBottom: 8 }}>Dokumen</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: 12, marginBottom: 16 }}>
            {SLOTS.map(sl => (
              <div key={sl.key} style={{ textAlign: "center" }}>
                <div style={{ width: "100%", aspectRatio: "4/3", background: "#0d1117", border: "1px solid #30363d", borderRadius: 8, overflow: "hidden", display: "flex", alignItems: "center", justifyContent: "center", marginBottom: 8, cursor: "pointer", position: "relative" }}
                  onClick={() => fileRefs[sl.key].current?.click()}>
                  {localDrv[`foto_${sl.key}`]
                    ? <img src={localDrv[`foto_${sl.key}`]} alt="" style={{ width: "100%", height: "100%", objectFit: "contain" }} />
                    : <span style={{ fontSize: 32 }}>{sl.ico}</span>}
                  <div style={{ position: "absolute", inset: 0, background: "rgba(0,0,0,.4)", display: "flex", alignItems: "center", justifyContent: "center", opacity: 0, transition: ".2s" }}
                    onMouseEnter={e => e.currentTarget.style.opacity = 1} onMouseLeave={e => e.currentTarget.style.opacity = 0}>
                    <IcoCamera />
                  </div>
                </div>
                <div style={{ fontSize: 11, color: "#8b949e", marginBottom: 4 }}>{sl.label}</div>
                <button onClick={() => fileRefs[sl.key].current?.click()} disabled={uploading === sl.key}
                  style={{ fontSize: 10, padding: "4px 10px", borderRadius: 6, border: "1px solid #30363d", background: "none", color: "#8b949e", cursor: "pointer", width: "100%" }}>
                  {uploading === sl.key ? "Uploading..." : localDrv[`foto_${sl.key}`] ? "Ganti Foto" : "Upload"}
                </button>
                <input ref={fileRefs[sl.key]} type="file" accept="image/*" style={{ display: "none" }} onChange={e => { const f = e.target.files[0]; e.target.value = ""; if (!f) return; if (sl.kendaraan) setFotoKen({ jenis: sl.key, file: f }); else uploadFoto(sl.key, f); }} data-testid={`detail-file-${sl.key}`} />
              </div>
            ))}
          </div>

          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", background: verified ? "#0d2a10" : "#2d2410", border: `1px solid ${verified ? "#238636" : "#7a5c14"}`, borderRadius: 8, padding: "9px 12px", marginBottom: 16 }}>
            <span style={{ fontSize: 12, fontWeight: 700, color: verified ? "#3fb950" : "#EF9F27" }}>Status Verifikasi Dokumen</span>
            <span style={{ fontSize: 11, fontWeight: 800, color: verified ? "#3fb950" : "#EF9F27" }}>{verified ? "✅ Terverifikasi" : "⏳ Belum Diverifikasi"}</span>
          </div>

          <div style={{ background: "#0d1117", borderRadius: 8, padding: 14, marginBottom: 20 }}>
            {[
              ["ID Driver", localDrv.driver_id], ["Nama", localDrv.nama], ["No. HP", localDrv.no_hp || "—"],
              ["No. KTP", localDrv.no_ktp || "—"], ["No. SIM", localDrv.no_sim ? `${localDrv.no_sim} (SIM ${localDrv.tipe_sim || "?"})` : "—"],
              ["No. Polisi", localDrv.nopol_mobil || "—"], ["Alamat", localDrv.alamat || "—"], ["Status", localDrv.status], ["Bergabung", fmtDate(localDrv.created_at)],
            ].map(([k, v]) => (
              <div key={k} style={{ display: "flex", gap: 12, borderBottom: "1px solid #21262d", padding: "7px 0", fontSize: 12 }}>
                <span style={{ color: "#8b949e", width: 100, flexShrink: 0 }}>{k}</span>
                <span style={{ fontWeight: 600 }}>{v}</span>
              </div>
            ))}
          </div>

          {/* Warning & Komplain */}
          <div style={{ fontSize: 10, color: "#8b949e", fontWeight: 700, letterSpacing: .5, textTransform: "uppercase", marginBottom: 8 }}>Warning &amp; Komplain</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 12 }}>
            {catatanLog.length === 0 && <div style={{ fontSize: 11, color: "#484f58" }}>Belum ada catatan warning/komplain.</div>}
            {[...catatanLog].reverse().map((c) => (
              <div key={c.id} style={{ display: "flex", gap: 10, alignItems: "flex-start", background: c.jenis === "warning" ? "#2d2410" : "#2d1414", border: `1px solid ${c.jenis === "warning" ? "#7a5c14" : "#7a2020"}`, borderRadius: 8, padding: "8px 10px" }}>
                <span style={{ fontSize: 10, fontWeight: 800, color: c.jenis === "warning" ? "#EF9F27" : "#f85149", flexShrink: 0, textTransform: "uppercase" }}>{c.jenis === "warning" ? "⚠️ Warning" : "🚩 Komplain"}</span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 12, color: "#e6edf3" }}>{c.catatan}</div>
                  <div style={{ fontSize: 10, color: "#6b7688", marginTop: 2 }}>{fmtDate(c.tanggal)}</div>
                </div>
                <button onClick={() => deleteCatatan(c.id)} style={{ background: "none", border: "none", color: "#6b7688", cursor: "pointer", flexShrink: 0 }}><IcoX /></button>
              </div>
            ))}
          </div>
          <div style={{ display: "flex", gap: 6 }}>
            <select value={newJenis} onChange={e => setNewJenis(e.target.value)} style={{ ...S.input, width: 110, flexShrink: 0 }}>
              <option value="warning">Warning</option>
              <option value="komplain">Komplain</option>
            </select>
            <input style={S.input} placeholder="Catatan singkat..." value={newCatatan} onChange={e => setNewCatatan(e.target.value)} onKeyDown={e => e.key === "Enter" && addCatatan()} />
            <button onClick={addCatatan} disabled={savingCatatan || !newCatatan.trim()} style={{ ...S.btn("#EF9F27", "#000"), fontSize: 11, padding: "7px 14px", flexShrink: 0 }}>
              {savingCatatan ? "..." : "+ Catat"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
