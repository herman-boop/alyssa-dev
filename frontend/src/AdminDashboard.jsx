/* eslint-disable */
import LegSupplierModal from "./LegSupplierModal";
import DokumenScanModal from "./DokumenScanModal";
import RekonMenempel from "./RekonMenempel";
import LegSupplierFields from "./LegSupplierFields";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import axios from "axios";
import AisArmadaPanel from "./AisArmadaPanel";
import InvoicePwCard from "./InvoicePwCard";
import { ensureInvoiceAccess, setInvoiceAuthHeaders } from "./invoiceAccess";
import { VEHICLE_TYPE_LIST, useVehicleTypes, hasVehicleSketch } from "@/VehicleSketches";
import { ketBersih } from "./ketBersih";
import CostCalculator from "@/CostCalculator";
import DriverData from "@/DriverData";
import SupplierPage, { printSupplierA4, imageSupplierA4 } from "@/SupplierPage";
import { cariDobel } from "./rekapDobel";
import { adalahPdf, perluasPdf } from "./pdfHalaman";
import RekapSupplierPage from "./RekapSupplierPage";
import SelisihPage from "@/SelisihPage";
import ShipMasterPage from "@/ShipMasterPage";
import UsersPage from "@/UsersPage";
import NamaKembarPage from "@/NamaKembarPage";
import KpiPage from "@/KpiPage";
import DriverIncentivePage from "@/DriverIncentivePage";
import KasBankPage from "@/KasBankPage";
import DanaPage from "@/DanaPage";
import RekonAuditPage from "@/RekonAuditPage";
import "@/OrderCardBright.css";
import OrderSummaryShare from "@/OrderSummaryShare";
import { categoryOfGroupTitle, categoryOfTab } from "@/categoryColors";
import { summaryPropsFromOrder } from "@/orderSummary";
import ExpensesPage from "@/ExpensesPage";
import LabaRugiPage from "@/LabaRugiPage";
import KompensasiPage from "@/KompensasiPage";
import MobileVendorPayment from "@/MobileVendorPayment";
import PermintaanHargaPage from "@/PermintaanHargaPage";
import { htmlKePng, bagikanPng, printPenawaran, simpanPenawaranGambar } from "./PenawaranCetak";
import SuratPermohonanModal, { cetakUlangSurat } from "./SuratPermohonan";
import DaftarHargaGrid from "./DaftarHargaGrid";
import PermintaanHarga from "./PermintaanHarga";
import SimpanKeKalkulator from "./SimpanKeKalkulator";
import { daftarDriverRows, daftarDriverCsv, kunciNamaDriver } from "./daftarDriver";   // armada & jasa: lihat daftarDriver.js
import { namaUntukLink, pesanLinkTugas } from "./pesanLinkTugas";
import { htmlDaftarDriver, kirimGambarDaftarDriver } from "./daftarDriverDoc";
import { DOC_BRAND, DOC_BANKS, docBank, DOC_BASE_CSS, docHeader, docFooter, terbilangRupiah, nextDocNo, DOC_ENTITIES, DEFAULT_ENTITY_ID, getActiveEntityId, setActiveEntityId, getEntity } from "@/docTheme";
import { printReport, saveReportPNG } from "@/reportDoc";
import "@/App.css";
import "@/Driver.css";
import "@/Admin.css";

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
const API = `${BACKEND_URL}/api`;

/* Link posisi kapal via AIS publik (gratis), buka di VesselFinder. Prioritas
   MMSI (paling akurat utk posisi live), lalu IMO, lalu cari nama. Sama persis
   dgn link yang dilihat pelanggan di halaman tracking. */
function vesselPublicUrl({ imo, mmsi, kapal } = {}) {
  const m = String(mmsi || "").replace(/\D/g, "");
  if (m) return `https://www.vesselfinder.com/?mmsi=${m}`;
  const i = String(imo || "").replace(/\D/g, "");
  if (i) return `https://www.vesselfinder.com/vessels/details/${i}`;
  const q = encodeURIComponent(String(kapal || "").trim());
  return `https://www.vesselfinder.com/vessels?name=${q}`;
}
const PIN_KEY = "aal_admin_pin";

/* Gerbang masuk form invoice: minta password cetak invoice dulu (bila sudah diset). Dibatalkan -> form tidak dibuka. */
function gerbangInvoice(aksi) {
  ensureInvoiceAccess().then(() => aksi(), () => {});
}

// navigator.clipboard.writeText() silently rejects on some mobile browsers /
// in-app webviews (no permission prompt, no error shown) -- callers that
// don't await it end up showing "✓ Copied" even though nothing was copied.
// Tries the modern Clipboard API first, then falls back to a hidden
// execCommand("copy") textarea (kept ON-SCREEN but invisible -- some mobile
// browsers can't select/copy an element positioned off-screen), then as a
// last resort a prompt with the text pre-selected so the user can copy
// manually. Returns true only when a copy actually happened.
function tryExecCommandCopy(text) {
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.top = "0";
    ta.style.left = "0";
    ta.style.width = "1px";
    ta.style.height = "1px";
    ta.style.padding = "0";
    ta.style.border = "none";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    ta.setSelectionRange(0, text.length); // iOS Safari needs this explicitly
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

async function copyToClipboard(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {}
  if (tryExecCommandCopy(text)) return true;
  window.prompt("Nggak bisa auto-copy di browser ini. Salin manual teks di bawah:", text);
  return false;
}

const STATUS_LIST = ["NEW", "DISPATCHED", "ON_TRIP", "DELIVERED", "CANCELLED"];
const STATUS_LABEL = {
  NEW:        { txt: "Baru",       cls: "adm-chip-new"  },
  DISPATCHED: { txt: "Dispatched", cls: "adm-chip-disp" },
  ON_TRIP:    { txt: "On-Trip",    cls: "adm-chip-trip" },
  DELIVERED:  { txt: "Delivered",  cls: "adm-chip-done" },
  CANCELLED:  { txt: "Batal",      cls: "adm-chip-cancel" },
};

const fmtDate = (s) => {
  if (!s) return "—";
  try {
    const d = new Date(s);
    return d.toLocaleString("id-ID", { day:"2-digit", month:"short", year:"numeric", hour:"2-digit", minute:"2-digit" });
  } catch { return s; }
};

const fmtRp = (n) => {
  if (n == null || n === "" || isNaN(Number(n))) return "—";
  return "Rp " + Number(n).toLocaleString("id-ID");
};

const fmtDateShort = (s) => {
  if (!s) return "—";
  try { return new Date(s).toLocaleDateString("id-ID", { day: "2-digit", month: "short", year: "numeric" }); }
  catch { return "—"; }
};

function toggleTheme() {
  const isDark = document.documentElement.getAttribute("data-theme") === "dark";
  document.documentElement.setAttribute("data-theme", isDark ? "light" : "dark");
  try { localStorage.setItem("aal-theme", isDark ? "light" : "dark"); } catch (_) {}
}

/* ── Logo ── */
function Logo({ size = 100 }) {
  return <img src="/logo.png" alt="PT Alyssa Auto Logistik" width={size} height={size} style={{ objectFit: "contain" }} />;
}

/* ── SVG icons ── */
const IcoBook     = () => <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>;
const IcoDownload = () => <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>;
const IcoRefresh  = () => <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>;
const IcoLogout   = () => <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>;
const IcoTruck    = () => <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="1" y="3" width="15" height="13"/><polygon points="16 8 20 8 23 11 23 16 16 16 16 8"/><circle cx="5.5" cy="18.5" r="2.5"/><circle cx="18.5" cy="18.5" r="2.5"/></svg>;
const IcoPlay     = () => <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><polygon points="5 3 19 12 5 21 5 3"/></svg>;
const IcoCheck    = () => <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>;
const IcoX        = () => <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>;
const IcoTrash    = () => <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>;
const IcoPencil   = () => <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>;
const IcoSearch   = () => <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>;
const IcoInbox    = () => <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.45 5.11L2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/></svg>;
const IcoSun      = () => <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>;
const IcoMoon     = () => <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>;
const IcoOdoo     = () => <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/><circle cx="8" cy="10" r="2"/><circle cx="16" cy="10" r="2"/><path d="M10 10h4"/></svg>;
const IcoCalc     = () => <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="4" y="2" width="16" height="20" rx="2"/><line x1="8" y1="6" x2="16" y2="6"/><line x1="8" y1="10" x2="10" y2="10"/><line x1="14" y1="10" x2="16" y2="10"/><line x1="8" y1="14" x2="10" y2="14"/><line x1="14" y1="14" x2="16" y2="14"/><line x1="8" y1="18" x2="10" y2="18"/><line x1="14" y1="18" x2="16" y2="18"/></svg>;
const IcoRoute    = () => <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="6" cy="19" r="2"/><circle cx="18" cy="5" r="2"/><path d="M6 17V9a6 6 0 0 1 6-6h1"/><path d="M18 7v8a6 6 0 0 1-6 6h-1"/></svg>;
const IcoGift     = () => <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="8" width="18" height="4"/><rect x="5" y="12" width="14" height="9"/><line x1="12" y1="8" x2="12" y2="21"/><path d="M12 8c-1.5-3-5-4-5 0"/><path d="M12 8c1.5-3 5-4 5 0"/></svg>;
const IcoList     = () => <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg>;

/* ════════════════════════════════════════
   ROOT
════════════════════════════════════════ */
export default function AdminDashboard() {
  const [pin, setPin] = useState(() => localStorage.getItem(PIN_KEY) || "");
  const [authed, setAuthed] = useState(false);
  const [needPin, setNeedPin] = useState(false);  // true kalau backend masih minta PIN (mode terkunci)
  const [probing, setProbing] = useState(true);    // lagi cek ke backend: butuh PIN atau engga
  const [authError, setAuthError] = useState("");
  const [authing, setAuthing] = useState(false);
  const [me, setMe] = useState(null);              // akun yang sedang masuk (null = PIN/terbuka)

  useEffect(() => {
    const cached = localStorage.getItem(PIN_KEY) || "";
    (async () => {
      try {
        // Probe: kalau admin OPEN (ADMIN_PIN env kosong) backend balas ok walau
        // pin kosong → langsung masuk tanpa password. Kalau masih terkunci → 401.
        const pr = await axios.post(`${API}/admin/auth`, { pin: cached });
        setMe(pr.data?.user || null);
        setAuthed(true);
      } catch (e) {
        localStorage.removeItem(PIN_KEY);
        setPin("");
        // Wajib login akun aktif → semua orang masuk lewat akun dulu. PIN tetap ada sebagai
        // jalur darurat lewat /admin?pin=1 (tidak ditawarkan ke staf).
        const wajibAkun = /dengan akun/i.test(String(e?.response?.data?.detail || ""));
        if (wajibAkun && !/[?&]pin=1\b/.test(window.location.search)) {
          window.location.replace("/masuk");
          return;
        }
        setNeedPin(true);   // backend masih minta PIN → tampilkan layar PIN
      } finally { setProbing(false); }
    })();
  }, []);

  const doLogin = async () => {
    setAuthing(true); setAuthError("");
    try {
      const pr = await axios.post(`${API}/admin/auth`, { pin: pin.trim() });
      localStorage.setItem(PIN_KEY, pin.trim());
      setMe(pr.data?.user || null);
      setAuthed(true);
    } catch (e) {
      setAuthError(e?.response?.data?.detail || "PIN salah");
    } finally { setAuthing(false); }
  };

  const logout = () => {
    localStorage.removeItem(PIN_KEY); setPin("");
    const hadAccount = (() => { try { return !!localStorage.getItem("aal_user_token"); } catch (e) { return false; } })();
    try { localStorage.removeItem("aal_user_token"); } catch (e) { /* abaikan */ }
    if (hadAccount) { window.location.href = "/masuk"; return; }
    // Reload → probe jalan lagi. Kalau admin OPEN, langsung masuk lagi; kalau
    // terkunci (ADMIN_PIN di-set), baru muncul layar PIN.
    try { window.location.reload(); } catch { setAuthed(false); setNeedPin(true); }
  };

  if (probing) return (
    <div className="adm-root">
      <div className="adm-pin-wrap"><div className="adm-pin-card">
        <div className="adm-pin-logo-wrap"><Logo size={96} /></div>
        <p className="adm-pin-sub">Memuat dashboard…</p>
      </div></div>
    </div>
  );
  if (!authed && needPin) return <PinScreen pin={pin} setPin={setPin} doLogin={doLogin} authing={authing} authError={authError} />;
  if (!authed) return null;
  return <Dashboard pin={pin} me={me} onLogout={logout} />;
}

/* ════════════════════════════════════════
   PIN SCREEN
════════════════════════════════════════ */
function PinScreen({ pin, setPin, doLogin, authing, authError }) {
  return (
    <div className="adm-root">
      <div className="adm-pin-wrap" data-testid="adm-pin-wrap">
        <div className="adm-pin-card">
          <div className="adm-pin-logo-wrap">
            <Logo size={96} />
          </div>
          <h1 className="adm-pin-title">Admin Dashboard</h1>
          <p className="adm-pin-sub">PT Alyssa Auto Logistik · Internal Control</p>
          <div className="adm-pin-divider" />
          <input
            type="password"
            inputMode="numeric"
            autoFocus
            value={pin}
            onChange={(e) => setPin(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") doLogin(); }}
            className="adm-pin-input"
            placeholder="••••"
            data-testid="adm-pin-input"
            maxLength={20}
          />
          {authError && <div className="adm-pin-err" data-testid="adm-pin-err">{authError}</div>}
          <button
            className="adm-pin-btn"
            onClick={doLogin}
            disabled={authing || !pin}
            data-testid="adm-pin-submit"
          >
            {authing ? "Memverifikasi..." : "Masuk ke Dashboard"}
          </button>
          <div className="adm-pin-hint">Hubungi admin sistem jika lupa PIN.</div>
          <a href="/masuk" className="adm-pin-hint" style={{ display: "block", marginTop: 10, textDecoration: "underline" }} data-testid="adm-login-akun">Masuk dengan akun (email &amp; password)</a>
        </div>
      </div>
    </div>
  );
}

/* ════════════════════════════════════════
   DASHBOARD
════════════════════════════════════════ */
function Dashboard({ pin, me, onLogout }) {
  CURRENT_ROLE = me?.role || null;
  useEffect(() => {
    if (!roleCanInvoice()) return;
    axios.get(`${API}/admin/doc-stempel`, { headers }).then((r) => { DOC_DEFAULT_STEMPEL = r.data?.stempel || null; }).catch(() => {});
  }, [me?.role]); // eslint-disable-line
  const headers = useMemo(() => ({ "X-Admin-Pin": pin }), [pin]);
  useEffect(() => { setInvoiceAuthHeaders(headers); }, [headers]);
  const [dark, setDark] = useState(() => document.documentElement.getAttribute("data-theme") === "dark");
  // Default: HP → Beranda (home mobile ala aplikasi), desktop → Dashboard/Pesanan.
  const [activeTab, setActiveTab] = useState(() => (typeof window !== "undefined" && window.innerWidth <= 640) ? "beranda" : "pesanan");
  useEffect(() => {
    if (me?.role && !tabAllowedForRole(me.role, activeTab)) setActiveTab(me.role === "keuangan" ? "kas-bank" : "pesanan");
  }, [me?.role]); // eslint-disable-line
  const [createSheet, setCreateSheet] = useState(false);
  const [stats, setStats] = useState(null);
  const { types: vehicleTypes } = useVehicleTypes();   // tipe bawaan + tipe custom (mis. ditambah lewat Kalkulator HPP)
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [search, setSearch] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [driverFilter, setDriverFilter] = useState("");
  const [custFilter, setCustFilter] = useState(""); // pilih konsumen dari dropdown (nggak usah ngetik)
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [convertModal, setConvertModal] = useState(null);
  const [odooModal, setOdooModal] = useState(null);
  const [legsModal, setLegsModal] = useState(null);
  const [bonusModal, setBonusModal] = useState(null);
  const [toast, setToast] = useState("");
  // Keranjang unit lintas-PO → Jadwal Pengiriman Gabungan
  const [jadwalCart, setJadwalCart] = useState([]); // [{order_id, customer_nama, asal_kota, tujuan_kota, unit}]
  const [showJadwalGab, setShowJadwalGab] = useState(false);
  const [showInvoiceGab, setShowInvoiceGabRaw] = useState(false);
  const [showInvAsuransi, setShowInvAsuransiRaw] = useState(false);
  // Membuka form invoice butuh password cetak invoice (bila sudah diset); menutup tidak.
  const setShowInvoiceGab = (v) => (v ? gerbangInvoice(() => setShowInvoiceGabRaw(true)) : setShowInvoiceGabRaw(false));
  const setShowInvAsuransi = (v) => (v ? gerbangInvoice(() => setShowInvAsuransiRaw(true)) : setShowInvAsuransiRaw(false));
  const cartHas = useCallback((uid) => jadwalCart.some((c) => c.unit?.unit_id === uid), [jadwalCart]);
  const toggleCartUnit = useCallback((order, unit) => {
    setJadwalCart((c) => c.some((x) => x.unit?.unit_id === unit.unit_id)
      ? c.filter((x) => x.unit?.unit_id !== unit.unit_id)
      : [...c, { order_id: order.order_id, customer_nama: order.customer_nama, asal_kota: order.asal_kota, tujuan_kota: order.tujuan_kota, unit }]);
  }, []);
  const cartSetOrderUnits = useCallback((order, add) => {
    const units = Array.isArray(order.units) ? order.units : [];
    setJadwalCart((c) => {
      const others = c.filter((x) => x.order_id !== order.order_id);
      if (!add) return others;
      const rows = units.map((unit) => ({ order_id: order.order_id, customer_nama: order.customer_nama, asal_kota: order.asal_kota, tujuan_kota: order.tujuan_kota, unit }));
      return [...others, ...rows];
    });
  }, []);
  const clearCart = useCallback(() => setJadwalCart([]), []);
  const [driverWaBusy, setDriverWaBusy] = useState(false);
  // Daftar Driver: No HP diambil dari tab Driver (driver-wa); No Pol lowbed/self loader diisi di sini, diingat per unit.
  const [driverHp, setDriverHp] = useState({});
  const [lowbedMap, setLowbedMap] = useState(() => { try { return JSON.parse(localStorage.getItem("aal_lowbed_unit") || "{}") || {}; } catch (e) { return {}; } });
  const [showDriverDoc, setShowDriverDoc] = useState(false);
  // Dua jenis Daftar Driver: "armada" (data masuk gudang, ambil alat berat; ada No HP) dan "jasa" (tanpa No HP, Asal-Tujuan diketik manual).
  const [driverJenis, setDriverJenis] = useState("armada");
  const [ruteMap, setRuteMap] = useState(() => { try { return JSON.parse(localStorage.getItem("aal_jasa_rute") || "{}") || {}; } catch (e) { return {}; } });
  const setRuteJasa = (unitKey, field, val) => setRuteMap((m) => {
    const n = { ...m, [unitKey]: { ...(m[unitKey] || {}), [field]: val.toUpperCase() } };
    if (!n[unitKey].asal && !n[unitKey].tujuan) delete n[unitKey];
    try { localStorage.setItem("aal_jasa_rute", JSON.stringify(n)); } catch (e) { /* abaikan */ }
    return n;
  });
  useEffect(() => {
    if (!jadwalCart.length) return;
    // No HP: data master Driver (tab Driver, tempat SIM/KTP & no HP diinput) diutamakan; nomor notifikasi WA jadi cadangan.
    Promise.all([
      axios.get(`${API}/admin/drivers`, { headers }).then((r) => r.data?.items || []).catch(() => []),
      axios.get(`${API}/admin/driver-wa`, { headers }).then((r) => r.data?.items || []).catch(() => []),
    ]).then(([master, wa]) => {
      const m = {};
      wa.forEach((x) => { if (x.no_hp) m[kunciNamaDriver(x.driver_nama)] = x.no_hp; });
      master.forEach((x) => { if (x.no_hp) m[kunciNamaDriver(x.nama)] = x.no_hp; });
      setDriverHp(m);
    });
  }, [jadwalCart.length, headers]);
  const setLowbed = (unitKey, val) => setLowbedMap((m) => {
    const n = { ...m, [unitKey]: val.toUpperCase() }; if (!val.trim()) delete n[unitKey];
    try { localStorage.setItem("aal_lowbed_unit", JSON.stringify(n)); } catch (e) { /* abaikan */ }
    return n;
  });
  const driverRows = () => daftarDriverRows(jadwalCart, orders, { hp: driverHp, lowbed: lowbedMap, mode: driverJenis, rute: ruteMap });
  const [konfBusy, setKonfBusy] = useState(false);
  const unduhKonfirmasiHarga = async () => {
    if (!jadwalCart.length) return;
    setKonfBusy(true);
    try {
      const custs = Array.from(new Set(jadwalCart.map((c) => c.customer_nama).filter(Boolean)));
      const body = {
        judul: `Konfirmasi Harga${custs.length === 1 ? " - " + custs[0] : ""}`,
        items: jadwalCart.map((c) => ({ order_id: c.order_id, unit_id: c.unit?.unit_id || "", no_rangka: c.unit?.no_rangka || "", nopol: c.unit?.nopol || "" })),
      };
      const r = await axios.post(`${API}/admin/konfirmasi-harga/xlsx`, body, { headers, responseType: "blob" });
      const a = document.createElement("a"); a.href = URL.createObjectURL(r.data);
      a.download = "konfirmasi-harga.xlsx"; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 1500);
    } catch (e) { alert("Gagal membuat Excel konfirmasi harga. Coba lagi."); }
    setKonfBusy(false);
  };
  const [dupModal, setDupModal] = useState(null);   // { nama, busy, err }
  const jalankanDuplikat = async () => {
    const nama = (dupModal?.nama || "").trim();
    if (!nama) { setDupModal((m) => ({ ...m, err: "Isi nama pelanggan tujuan." })); return; }
    setDupModal((m) => ({ ...m, busy: true, err: "" }));
    try {
      const items = jadwalCart.map((c) => ({ order_id: c.order_id, unit_id: c.unit?.unit_id || "" }));
      const r = await axios.post(`${API}/admin/orders/duplikat`, { items, customer_nama: nama }, { headers });
      setDupModal(null); clearCart(); flash(`✅ ${r.data.dibuat} PO duplikat untuk ${r.data.customer_nama} (${r.data.unit} unit)`);
      loadAll();
    } catch (e) { setDupModal((m) => ({ ...m, busy: false, err: e?.response?.data?.detail || "Gagal menduplikat PO. Coba lagi." })); }
  };
  const kirimWaDaftarDriver = async () => {
    const rows = driverRows();
    if (!rows.length) return;
    setDriverWaBusy(true);
    try {
      const hasil = await kirimGambarDaftarDriver(rows, driverJenis);
      if (hasil === "diunduh") alert("Gambar daftar driver diunduh. Buka WhatsApp lalu kirim dari galeri/unduhan.");
    } catch (e) { alert("Gagal membuat gambar daftar driver. Coba lagi."); }
    setDriverWaBusy(false);
  };
  const [kordList, setKordList] = useState([]);

  const flash = (msg) => { setToast(msg); setTimeout(() => setToast(""), 2600); };

  const loadAll = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const params = {};
      if (statusFilter.startsWith("tagih:")) params.tagih = statusFilter.slice(6);
      else if (statusFilter) params.status = statusFilter;
      if (search.trim()) params.q = search.trim();
      if (dateFrom) params.date_from = dateFrom;
      if (dateTo)   params.date_to   = dateTo;
      const [s, o] = await Promise.all([
        axios.get(`${API}/admin/stats`, { headers }),
        axios.get(`${API}/admin/orders`, { headers, params }),
      ]);
      setStats(s.data);
      setOrders(o.data?.items || []);
    } catch (e) {
      setError(e?.response?.data?.detail || "Gagal memuat data");
    } finally { setLoading(false); }
  }, [headers, statusFilter, search, dateFrom, dateTo]);

  useEffect(() => { loadAll(); }, [loadAll]);

  useEffect(() => {
    axios.get(`${API}/admin/koordinators`, { headers })
      .then(r => setKordList(r.data.items || []))
      .catch(() => {});
  }, [headers]);

  const patchOrder = async (orderId, body) => {
    try {
      await axios.patch(`${API}/admin/orders/${orderId}`, body, { headers });
      flash("Tersimpan");
      await loadAll();
    } catch (e) { flash("Gagal: " + (e?.response?.data?.detail || "error")); }
  };

  const deleteOrder = async (orderId) => {
    try {
      await axios.delete(`${API}/admin/orders/${orderId}`, { headers });
      flash("Order dihapus");
      await loadAll();
    } catch (e) { flash("Gagal: " + (e?.response?.data?.detail || "error")); }
  };

  const doOdoo = (orderId) => {
    const order = orders.find(o => o.order_id === orderId);
    setOdooModal({ orderId, order });
  };

  const saveLegs = async (tripId, legs) => {
    try {
      await axios.patch(`${API}/admin/trips/${tripId}/legs`, { legs }, { headers });
      flash("Rute leg tersimpan");
      setLegsModal(null);
      await loadAll();
    } catch (e) { flash("Gagal: " + (e?.response?.data?.detail || "error")); }
  };

  const saveBonus = async (tripId, body) => {
    try {
      await axios.patch(`${API}/admin/trips/${tripId}/bonus`, body, { headers });
      flash("Bonus tersimpan");
      setBonusModal(null);
      await loadAll();
    } catch (e) { flash("Gagal: " + (e?.response?.data?.detail || "error")); }
  };

  const doConvert = async (orderId, body) => {
    try {
      const r = await axios.post(`${API}/orders/${orderId}/convert`, body, { headers });
      flash(`Trip dibuat: ${r.data.trip_id}`);
      setConvertModal(null);
      await loadAll();
    } catch (e) { flash("Gagal: " + (e?.response?.data?.detail || "error")); }
  };

  const exportCsv = async () => {
    try {
      const params = {};
      if (statusFilter) params.status = statusFilter;
      if (search.trim()) params.q = search.trim();
      if (dateFrom) params.date_from = dateFrom;
      if (dateTo)   params.date_to   = dateTo;
      const r = await axios.get(`${API}/admin/orders/export.csv`, { headers, params, responseType: "blob" });
      const blob = new Blob([r.data], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `alyssa-orders-${new Date().toISOString().slice(0,10).replace(/-/g,"")}.csv`;
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      flash("CSV diunduh");
    } catch (e) { flash("Gagal export: " + (e?.response?.data?.detail || "error")); }
  };

  const [fixingHeic, setFixingHeic] = useState(false);
  const fixHeicPhotos = async () => {
    if (!window.confirm("Perbaiki semua foto lama yang tersimpan format HEIC (broken image) jadi JPEG? Proses ini aman dijalankan berkali-kali.")) return;
    setFixingHeic(true);
    try {
      const r = await axios.post(`${API}/admin/migrate-heic`, null, { headers });
      const { trips_scanned, count } = r.data;
      flash(count > 0 ? `Beres! ${count} trip diperbaiki (dari ${trips_scanned} discan)` : `Tidak ada foto HEIC ditemukan (dari ${trips_scanned} trip discan)`);
    } catch (e) { flash("Gagal perbaiki foto: " + (e?.response?.data?.detail || "error")); }
    finally { setFixingHeic(false); }
  };

  const driverOptions = useMemo(
    () => Array.from(new Set(orders.map((o) => o.nama_driver).filter(Boolean))).sort(),
    [orders]
  );
  const customerOptions = useMemo(
    () => Array.from(new Set(orders.map((o) => o.customer_nama).filter(Boolean))).sort((a, b) => a.localeCompare(b, "id")),
    [orders]
  );
  const visibleOrders = orders.filter((o) =>
    (!driverFilter || o.nama_driver === driverFilter) &&
    (!custFilter || o.customer_nama === custFilter)
  );
  const anyFilterActive = !!(search || statusFilter || dateFrom || dateTo || driverFilter || custFilter);
  const resetFilters = () => { setSearch(""); setStatusFilter(""); setDateFrom(""); setDateTo(""); setDriverFilter(""); setCustFilter(""); };

  const SECTION_META = {
    beranda:      { title: "Beranda", sub: "Ringkasan cepat operasional pengiriman" },
    pesanan:      { title: "Dashboard", sub: "Ringkasan semua aktivitas pengiriman kendaraan" },
    "rekap-tagih":{ title: "Tagihan Hari Ini", sub: "Rekap invoice yang sudah dicetak — kirim ke admin buat input Mekari" },
    kontak:       { title: "Kontak", sub: "Buku alamat pelanggan & supplier" },
    kalkulator:   { title: "Kalkulator HPP", sub: "Hitung harga pokok & margin per rute" },
    drivers:      { title: "Driver", sub: "Kelola data driver & dokumen" },
    koordinator:  { title: "Koordinator", sub: "Kelola akun koordinator lapangan" },
    supplier:     { title: "Supplier", sub: "Kelola unit titipan & selisih harga supplier" },
    "insentif-driver": { title: "Insentif Driver", sub: "Bonus per foto checkpoint driver borongan: cek foto, lalu bayar atau tolak" },
    "nama-kembar":{ title: "Nama Kembar", sub: "Gabungkan nama pelanggan yang tertulis dobel menjadi satu nama resmi" },
    kpi:          { title: "Aktivitas & KPI", sub: "Riwayat aktivitas akun, tugas, dan poin pekan ini (dibayar Senin 09:00)" },
    pengguna:     { title: "Pengaturan Pengguna", sub: "Undang, ubah peran, nonaktifkan atau hapus akun" },
    "master-kapal": { title: "Master Kapal", sub: "Panjang, lebar & tipe kapal (tampil di layar Lihat Posisi Kapal)" },
    selisih:      { title: "Selisih Harga", sub: "Bandingkan HPP vs harga deal pelanggan" },
    biaya:        { title: "Biaya / Beban", sub: "Biaya operasional (non-HPP) per PT/CV — terpisah dari tagihan supplier" },
    "kas-bank":   { title: "Kas & Bank", sub: "Saldo bank, kas, dan Saldo Flip; mutasi dan pindah saldo" },
    "dana":       { title: "Dana & Mutasi", sub: "Dana investor, pengajuan pindah dana antar rekening, ACC, dan laporan" },
    "rekon-audit": { title: "Rekon-Audit", sub: "Unggah rekening koran BCA (PDF), riwayat impor, dan cari transaksi bank — \"supplier ini sudah saya transfer belum\"" },
    "laba-rugi":  { title: "Laba Rugi", sub: "Pendapatan − HPP − Biaya per PT/CV & periode (dari transaksi aktual)" },
    "rekap-supplier": { title: "Rekap Supplier", sub: "Rekap per nomor invoice, riwayat pembayaran, alokasi transfer, rekonsiliasi saldo & PDF A4" },
    "pembayaran-vendor": { title: "Pembayaran Vendor", sub: "Bayar beberapa PO per vendor sekaligus (Keuangan)" },
    kompensasi:   { title: "Kompensasi", sub: "Kompensasi hutang piutang antar pihak" },
    "minta-harga":{ title: "Minta Harga", sub: "Permintaan harga ke perwakilan supplier" },
    laporan:      { title: "Laporan", sub: "Ringkasan performa & ekspor data" },
    pengaturan:   { title: "Pengaturan", sub: "Preferensi tampilan & akun admin" },
    "route-leg":  { title: "Route Leg", sub: "Rute & leg pengiriman per order" },
    kendaraan:    { title: "Kendaraan", sub: "Daftar kendaraan yang pernah dikirim" },
    dokumen:      { title: "Dokumen", sub: "BASTK, resi, dan dokumen pengiriman" },
    histori:      { title: "Histori Dokumen", sub: "Arsip Invoice & Jadwal yang pernah dicetak — cetak ulang atau hapus" },
    "rekap-invoice": { title: "Rekap Invoice Ditagih", sub: "Tarik invoice yang sudah ditagih per periode — sumber Histori Dokumen" },
  };
  const section = SECTION_META[activeTab] || SECTION_META.pesanan;

  return (
    <div className="adm-shell" data-testid="adm-dashboard" style={{ display: "flex", minHeight: "100vh", background: "#0a0e14" }}>
      {/* Saran metode angkut untuk kolom Nama Kapal — ketik "self"/"carrier"/"towing"
          langsung nyaring, sisanya (nama kapal / rute) diketik manual. */}
      <datalist id="kapal-dl">{["Self Drive", "Car Carrier", "Towing", "Kapal", "Self Loader", "Low Bed", "Trucking", "Container"].map((n) => <option key={n} value={n} />)}</datalist>
      <div className={`adm-sidebar-backdrop${sidebarOpen ? " open" : ""}`} onClick={() => setSidebarOpen(false)} />
      <Sidebar activeTab={activeTab} setActiveTab={setActiveTab} open={sidebarOpen} onNavigate={() => setSidebarOpen(false)} role={me?.role} />

      <div className="adm-main" style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
        {activeTab !== "beranda" && (
        <TopHeader
          me={me}
          title={section.title}
          sub={section.sub}
          category={categoryOfTab(activeTab, SIDEBAR_GROUPS)}
          search={activeTab === "pesanan" ? search : ""}
          onSearch={activeTab === "pesanan" ? setSearch : undefined}
          onExport={exportCsv}
          onRefresh={loadAll}
          profileMenuOpen={profileMenuOpen}
          setProfileMenuOpen={setProfileMenuOpen}
          onLogout={onLogout}
          onOpenSidebar={() => setSidebarOpen(true)}
          dark={dark}
          onToggleTheme={() => { toggleTheme(); setDark((d) => !d); }}
        />
        )}

        {activeTab === "beranda" && (
          <MobileHome
            stats={stats}
            orders={orders}
            onNav={setActiveTab}
            onTrip={(st) => { setStatusFilter(st && typeof st === "string" ? st : "ON_TRIP"); setActiveTab("pesanan"); }}
            onSearchSubmit={(q) => { setSearch(q); setActiveTab("pesanan"); }}
            onOpenSidebar={() => setSidebarOpen(true)}
            onOpenJadwalGab={() => setShowJadwalGab(true)}
            onOpenInvoiceGab={() => setShowInvoiceGab(true)}
            onOpenOrder={(o) => { setSearch(o.order_id); setActiveTab("pesanan"); }}
            onOpenSettings={() => setActiveTab("pengaturan")}
            onCreate={() => setCreateSheet(true)}
            flash={flash}
          />
        )}

        <div className="adm-content-wrap" style={{ padding: "22px 28px 40px", maxWidth: 1180, width: "100%", margin: "0 auto", boxSizing: "border-box", display: activeTab === "beranda" ? "none" : undefined }}>

      {activeTab === "kalkulator" && (
        <div style={{ maxWidth: 900, margin: "0 auto" }}>
          <CostCalculator />
        </div>
      )}

      {activeTab === "drivers" && (
        <>
          <div style={{ maxWidth: 900, margin: "12px auto 0", padding: "0 16px" }}>
            <div style={{ background: "#1a4a2a", border: "1px solid #2ea043", borderRadius: 10, padding: "10px 16px", display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
              <span style={{ fontSize: 13, color: "#56d364", fontWeight: 700 }}>🔗 Link Daftar Driver:</span>
              <code style={{ flex: "1 1 100%", minWidth: 0, fontSize: 13, color: "#e6edf3", background: "#0d1117", padding: "5px 10px", borderRadius: 6, border: "1px solid #30363d", wordBreak: "break-all", boxSizing: "border-box" }}>
                {window.location.origin}/daftar-driver
              </code>
              <button onClick={() => copyToClipboard(`${window.location.origin}/daftar-driver`)}
                style={{ padding: "6px 14px", borderRadius: 7, border: "1px solid #2ea043", background: "none", color: "#56d364", cursor: "pointer", fontSize: 12, fontWeight: 700, whiteSpace: "nowrap" }}>
                📋 Salin
              </button>
            </div>
          </div>
          <DriverData embedded />
        </>
      )}

      {activeTab === "koordinator" && (
        <KordManageTab headers={headers} />
      )}

      {activeTab === "supplier" && (
        <SupplierPage />
      )}

      {activeTab === "selisih" && (
        <SelisihPage />
      )}

      {activeTab === "kas-bank" && (
        <KasBankPage />
      )}

      {activeTab === "dana" && (
        <DanaPage />
      )}

      {activeTab === "rekon-audit" && (
        <RekonAuditPage />
      )}

      {activeTab === "insentif-driver" && (
        <DriverIncentivePage />
      )}

      {activeTab === "master-kapal" && (
        <ShipMasterPage />
      )}

      {activeTab === "pengguna" && (
        <UsersPage />
      )}

      {activeTab === "nama-kembar" && (
        <NamaKembarPage />
      )}

      {activeTab === "kpi" && (
        <KpiPage me={me} />
      )}

      {activeTab === "biaya" && (
        <ExpensesPage />
      )}

      {activeTab === "laba-rugi" && (
        <LabaRugiPage />
      )}

      {activeTab === "kompensasi" && (
        <KompensasiPage />
      )}

      {activeTab === "rekap-supplier" && <RekapSupplierPage />}

      {activeTab === "pembayaran-vendor" && (
        <div style={{ maxWidth: 560, margin: "0 auto" }}>
          <MobileVendorPayment embedded />
        </div>
      )}

      {activeTab === "minta-harga" && (
        <PermintaanHargaPage />
      )}

      {activeTab === "laporan" && (
        <LaporanPage stats={stats} onExportCsv={exportCsv} />
      )}

      {activeTab === "pengaturan" && (
        <PengaturanPage dark={dark} onToggleTheme={() => { toggleTheme(); setDark(d => !d); }} onLogout={onLogout} fixHeicPhotos={fixHeicPhotos} fixingHeic={fixingHeic} headers={headers} />
      )}

      {activeTab === "route-leg" && (
        <ComingSoon icon="🧭" title="Route Leg" note="Detail rute & leg per pengiriman bisa dibuka lewat tombol “Detail Pengiriman” di setiap kartu pesanan pada tab Dashboard." />
      )}

      {activeTab === "kendaraan" && (
        <ComingSoon icon="🚚" title="Kendaraan" note="Daftar kendaraan terpusat akan segera hadir. Untuk saat ini, data kendaraan bisa dilihat per pesanan di tab Dashboard." />
      )}

      {activeTab === "dokumen" && (
        <ComingSoon icon="📄" title="Dokumen" note="Dokumen BASTK & resi bisa dilihat lewat tab Dokumen di dalam “Detail Pengiriman” tiap pesanan." />
      )}

      {activeTab === "histori" && (
        <HistoriDokumen headers={headers} />
      )}

      {activeTab === "rekap-invoice" && (
        <RekapInvoiceDitagih headers={headers} />
      )}

      {activeTab === "rekap-tagih" && (
        <TagihanHariIni headers={headers} onBack={() => setActiveTab("pesanan")} />
      )}

      {activeTab === "kontak" && (
        <KontakBox headers={headers} />
      )}

      {activeTab === "pesanan" && <>

      {/* ── Metric row ── */}
      {stats && (
        <section className="adm-metric-row" style={{ display: "flex", gap: 12, marginBottom: 18, overflowX: "auto", paddingBottom: 2 }} data-testid="adm-stats">
          <MetricCard label="Total Pesanan" value={stats.total} icon="📋" />
          {STATUS_LIST.map((s) => (
            <MetricCard
              key={s}
              label={STATUS_LABEL[s].txt}
              value={stats.by_status?.[s] || 0}
              tone={STATUS_TONE[s]}
              onClick={() => setStatusFilter(statusFilter === s ? "" : s)}
              active={statusFilter === s}
              testid={`adm-stat-${s.toLowerCase()}`}
            />
          ))}
        </section>
      )}

      {/* ── Link Form Pesanan (compact card) ── */}
      <LinkCardMini
        title="Link Form Pesanan"
        sub="Bagikan link ini ke customer untuk membuat pesanan"
        link={`${window.location.origin}/order`}
      />

      {/* ── Link Panduan Pelanggan (compact card) ── */}
      <LinkCardMini
        title="Link Panduan Pelanggan"
        sub="Kirim ke pelanggan yang lagi kirim kendaraan — panduan tahap demi tahap"
        link={`${window.location.origin}/panduan-kirim`}
      />

      {/* ── Filters (satu baris) ── */}
      <section className="adm-filterbar-v2" style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", marginBottom: 18 }}>
        <div className="adm-search-wrap" style={{ flex: "1 1 240px", minWidth: 200 }}>
          <span className="adm-search-ico"><IcoSearch /></span>
          <input
            type="search"
            className="adm-search"
            placeholder="Cari nama, HP, kota, nopol, atau ID order..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            data-testid="adm-search"
          />
        </div>
        <select
          className="adm-status-sel"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          data-testid="adm-status-filter"
        >
          <option value="">Semua Status</option>
          {STATUS_LIST.map((s) => <option key={s} value={s}>{STATUS_LABEL[s].txt}</option>)}
          <option value="tagih:belum_tagih">💸 Belum Tagih</option>
          <option value="tagih:selesai">✅ Selesai (sudah ditagih)</option>
        </select>
        <div className="adm-date-range">
          <input type="date" className="adm-date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} max={dateTo || undefined} data-testid="adm-date-from" title="Dari tanggal" />
          <span style={{ color: "#8b949e", fontSize: 12 }}>~</span>
          <input type="date" className="adm-date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} min={dateFrom || undefined} data-testid="adm-date-to" title="Sampai tanggal" />
        </div>
        <select
          className="adm-status-sel"
          value={custFilter}
          onChange={(e) => setCustFilter(e.target.value)}
          data-testid="adm-customer-filter"
          title="Pilih konsumen"
        >
          <option value="">Semua Konsumen</option>
          {customerOptions.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <select
          className="adm-status-sel"
          value={driverFilter}
          onChange={(e) => setDriverFilter(e.target.value)}
          data-testid="adm-driver-filter"
        >
          <option value="">Semua Driver</option>
          {driverOptions.map((d) => <option key={d} value={d}>{d}</option>)}
        </select>
        {anyFilterActive && (
          <button type="button" className="adm-btn adm-btn-ghost adm-btn-sm" onClick={resetFilters} data-testid="adm-filter-reset">
            <IcoX /> Reset
          </button>
        )}
      </section>

      {/* ── Bar pilih-cepat: 1 klik masukin SEMUA unit di daftar ini ke keranjang jadwal.
           Gabung sama search customer → tarik semua unit 1 pelanggan tanpa centang satu-satu. ── */}
      {!loading && !error && visibleOrders.length > 0 && (() => {
        const allUnits = visibleOrders.flatMap((o) => (Array.isArray(o.units) ? o.units : []));
        const total = allUnits.length;
        const allSel = total > 0 && allUnits.every((u) => cartHas(u.unit_id));
        const setAll = (add) => setJadwalCart((c) => {
          const visIds = new Set(allUnits.map((u) => u.unit_id));
          const kept = c.filter((x) => !visIds.has(x.unit?.unit_id));
          if (!add) return kept;
          const rows = [];
          visibleOrders.forEach((o) => (Array.isArray(o.units) ? o.units : []).forEach((unit) =>
            rows.push({ order_id: o.order_id, customer_nama: o.customer_nama, asal_kota: o.asal_kota, tujuan_kota: o.tujuan_kota, unit })));
          return [...kept, ...rows];
        });
        return (
          <div className="adm-card" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, padding: "10px 14px", marginBottom: 10, flexWrap: "wrap" }}>
            <div style={{ fontSize: 12.5, color: "var(--text-mute)", fontWeight: 700 }}>
              {search.trim() ? <>Hasil "{search.trim()}": </> : null}{visibleOrders.length} PO · {total} unit
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {roleCanInvoice() && (<button className="adm-btn adm-btn-sm adm-btn-gold" onClick={() => setActiveTab("rekap-tagih")} data-testid="adm-po-tagihan">
                💰 Tagihan Hari Ini
              </button>)}
              {roleCanInvoice() && (<button className="adm-btn adm-btn-sm adm-btn-blue" onClick={() => {
                // Tarik SEMUA unit yang lagi tampil (sudah kefilter pelanggan + tanggal) langsung ke Invoice Gabungan.
                const rows = [];
                visibleOrders.forEach((o) => (Array.isArray(o.units) ? o.units : []).forEach((unit) =>
                  rows.push({ order_id: o.order_id, customer_nama: o.customer_nama, asal_kota: o.asal_kota, tujuan_kota: o.tujuan_kota, unit })));
                if (!rows.length) return;
                setJadwalCart(rows);
                setShowInvoiceGab(true);
              }} data-testid="adm-tarik-invoice">🧾 Tarik ke Invoice ({total})</button>)}
              {roleCanInvoice() && (<button className="adm-btn adm-btn-sm adm-btn-blue" onClick={() => setShowInvAsuransi(true)} data-testid="adm-invoice-asuransi">🛡️ Invoice Asuransi</button>)}
              <button className="adm-btn adm-btn-sm adm-btn-gold" onClick={() => setAll(!allSel)} data-testid="adm-selectall-units">
                {allSel ? "✕ Batalkan pilih semua" : `☑️ Pilih semua unit → keranjang jadwal (${total})`}
              </button>
            </div>
          </div>
        );
      })()}

      {/* ── List ── */}
      <section className="adm-list" data-testid="adm-list">
        {loading && [1,2,3].map(i => (
          <div key={i} className="adm-card" style={{ padding: 18 }}>
            <div style={{ display:"flex", gap:10, marginBottom:14 }}>
              <div className="adm-skel" style={{ width:120, height:18 }} />
              <div className="adm-skel" style={{ width:80, height:18 }} />
              <div className="adm-skel" style={{ width:100, height:14, marginLeft:"auto" }} />
            </div>
            <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:"10px 20px" }}>
              {[140,110,160,90].map((w,j) => <div key={j} className="adm-skel" style={{ height:36 }} />)}
            </div>
          </div>
        ))}
        {error && <div className="adm-error" data-testid="adm-list-err">{error}</div>}
        {!loading && !error && visibleOrders.length === 0 && (
          <div className="adm-empty" data-testid="adm-empty">
            <div className="adm-empty-ico"><IcoInbox /></div>
            <div style={{ fontWeight:700, fontSize:15, marginBottom:6, color:"var(--text-2)" }}>
              Tidak ada pesanan
            </div>
            <div>{statusFilter ? `dengan status "${STATUS_LABEL[statusFilter]?.txt || (statusFilter === "tagih:belum_tagih" ? "Belum Tagih" : "Selesai")}"` : "yang cocok dengan filter saat ini."}</div>
          </div>
        )}
        {visibleOrders.map((o, idx) => (
          <OrderCard
            key={o.order_id}
            order={o}
            idx={idx}
            forceExpand={!!custFilter}
            onConvert={() => setConvertModal(o)}
            onPatch={(body) => patchOrder(o.order_id, body)}
            onReload={loadAll}
            vehicleTypes={vehicleTypes}
            onOdoo={doOdoo}
            onDelete={() => deleteOrder(o.order_id)}
            onOpenLegs={() => setLegsModal({ tripId: o.trip_id, order: o })}
            onOpenBonus={() => setBonusModal({ tripId: o.trip_id, order: o })}
            headers={headers}
            kordList={kordList}
            cartHas={cartHas}
            onToggleCartUnit={toggleCartUnit}
            onCartSetOrderUnits={cartSetOrderUnits}
          />
        ))}
      </section>

      {jadwalCart.length > 0 && !showJadwalGab && !showInvoiceGab && (
        <div className="adm-cartbar" data-testid="adm-cartbar">
          <div className="adm-cartbar-info">✅ <b>{jadwalCart.length} unit</b> dipilih</div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button className="adm-btn adm-btn-sm" onClick={clearCart}>Kosongkan</button>
            {roleCanInvoice() && <button className="adm-btn adm-btn-sm adm-btn-blue" onClick={() => setShowInvoiceGab(true)} data-testid="adm-cartbar-invoice">Buat Invoice Gabungan</button>}
            <button className="adm-btn adm-btn-sm adm-btn-gold" onClick={() => setShowJadwalGab(true)} data-testid="adm-cartbar-jadwal">Buat Jadwal Gabungan</button>
            <button className="adm-btn adm-btn-sm" onClick={() => setShowDriverDoc(true)} data-testid="adm-cartbar-driver" title="Daftar driver per unit yang dicentang: isi No Pol lowbed / self loader, lalu cetak / simpan PDF">🧑‍✈️ Daftar Driver</button>
            <button className="adm-btn adm-btn-sm" onClick={() => unduhDaftarDriver(driverRows())} data-testid="adm-cartbar-driver-csv" title="Unduh CSV (buka di Excel)">⬇ CSV</button>
            <button className="adm-btn adm-btn-sm" disabled={konfBusy} onClick={unduhKonfirmasiHarga} data-testid="adm-cartbar-konfharga" title="Excel: NO | NO POL | HARGA DEAL | HARGA INVOICE | SELISIH untuk unit yang dicentang">{konfBusy ? "Membuat…" : "🧾 Konfirmasi Harga"}</button>
            <button className="adm-btn adm-btn-sm" onClick={() => setDupModal({ nama: "", busy: false, err: "" })} data-testid="adm-cartbar-duplikat" title="Salin PO unit yang dicentang ke pelanggan lain (tagihan terpisah)">📑 Duplikat PO</button>
            <button className="adm-btn adm-btn-sm" disabled={driverWaBusy} onClick={kirimWaDaftarDriver} data-testid="adm-cartbar-driver-wa" title="Kirim daftar driver lewat WhatsApp sebagai gambar tajam">{driverWaBusy ? "Membuat…" : "📲 WhatsApp"}</button>
          </div>
        </div>
      )}
      {dupModal && (
        <div className="adm-vars">
          <div className="adm-modal-bg" onClick={() => !dupModal.busy && setDupModal(null)} data-testid="adm-dup-modal">
            <div className="adm-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 460 }}>
              <div className="adm-modal-head">
                <div>
                  <div className="adm-modal-title">📑 Duplikat PO</div>
                  <div className="adm-modal-sub">{jadwalCart.length} unit dicentang disalin jadi PO baru untuk pelanggan lain</div>
                </div>
                <button className="adm-modal-close" onClick={() => setDupModal(null)} aria-label="Tutup">✕</button>
              </div>
              <div className="adm-modal-body">
                <label style={{ fontSize: 12, fontWeight: 700 }}>Nama pelanggan tujuan</label>
                <input type="text" className="adm-input" list="dup-cust" autoFocus value={dupModal.nama} onChange={(e) => setDupModal((m) => ({ ...m, nama: e.target.value, err: "" }))} placeholder="contoh: PT VOLVO" data-testid="adm-dup-nama" />
                <datalist id="dup-cust">{Array.from(new Set((orders || []).map((o) => o.customer_nama).filter(Boolean))).map((n) => <option key={n} value={n} />)}</datalist>
                <div style={{ fontSize: 11.5, color: "var(--text-mute)", margin: "8px 0" }}>PO baru muncul di Admin PO tanpa trip/driver dan tanpa kirim WhatsApp. PO asal tidak berubah. Harga diisi saat membuat Invoice.</div>
                {dupModal.err && <div style={{ color: "#f85149", fontSize: 12.5, marginBottom: 8 }} data-testid="adm-dup-err">❌ {dupModal.err}</div>}
                <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
                  <button className="adm-btn adm-btn-sm" onClick={() => setDupModal(null)} disabled={dupModal.busy}>Batal</button>
                  <button className="adm-btn adm-btn-sm adm-btn-gold" onClick={jalankanDuplikat} disabled={dupModal.busy} data-testid="adm-dup-ok">{dupModal.busy ? "Menyalin…" : "Buat Duplikat"}</button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
      {showDriverDoc && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.6)", zIndex: 2000, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }} data-testid="driver-doc-modal" onClick={() => setShowDriverDoc(false)}>
          <div style={{ background: "#0d1117", border: "1px solid #30363d", borderRadius: 12, padding: 18, width: "min(980px, 100%)", maxHeight: "90vh", overflow: "auto", color: "#e6edf3" }} onClick={(e) => e.stopPropagation()}>
            <div style={{ fontWeight: 800, fontSize: 15, marginBottom: 8 }}>🧑‍✈️ Daftar Driver</div>
            <div style={{ display: "flex", gap: 6, marginBottom: 10 }}>
              {[["armada", "🚛 Driver Armada"], ["jasa", "🤝 Driver Jasa"]].map(([k, lbl]) => (
                <button key={k} className={`adm-btn adm-btn-sm${driverJenis === k ? " adm-btn-gold" : ""}`} onClick={() => setDriverJenis(k)} data-testid={`driver-jenis-${k}`}>{lbl}</button>
              ))}
            </div>
            <div style={{ fontSize: 11.5, color: "#8b949e", marginBottom: 10 }}>{driverJenis === "jasa"
              ? "Driver jasa: tanpa No HP. Ketik Asal dan Tujuan sendiri (diingat per unit). No Pol tayang kalau ada; kalau tidak ada, 6 karakter terakhir no. rangka."
              : "Driver armada (data masuk gudang, ambil alat berat): No HP diambil dari data Driver. Isi No Pol lowbed / self loader tiap unit (diingat untuk berikutnya); kosongkan kalau jalan sendiri."}</div>
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
                <thead><tr style={{ textAlign: "left", color: "#8b949e" }}><th style={{ padding: 6 }}>No</th><th style={{ padding: 6 }}>Driver</th>{driverJenis === "jasa" ? <><th style={{ padding: 6 }}>Asal</th><th style={{ padding: 6 }}>Tujuan</th></> : <><th style={{ padding: 6 }}>No HP</th><th style={{ padding: 6 }}>Tujuan</th></>}<th style={{ padding: 6 }}>{driverJenis === "jasa" ? "No Pol / Rangka" : "No Pol"}</th><th style={{ padding: 6 }}>No Pol Truck (Lowbed / Self Loader)</th></tr></thead>
                <tbody>{driverRows().map((r) => (
                  <tr key={r.no} style={{ borderTop: "1px solid #21262d" }}>
                    <td style={{ padding: 6 }}>{r.no}</td>
                    <td style={{ padding: 6, fontWeight: 700 }}>{r.driver || "—"}</td>
                    {driverJenis === "jasa" ? (<>
                      <td style={{ padding: 6 }}><input className="adm-input" style={{ width: 120 }} value={r.asal} placeholder={r.asalPO || "ketik asal"} onChange={(e) => setRuteJasa(r.unitKey, "asal", e.target.value)} data-testid={`driver-asal-${r.no}`} /></td>
                      <td style={{ padding: 6 }}><input className="adm-input" style={{ width: 120 }} value={r.tujuan} placeholder={r.tujuanPO || "ketik tujuan"} onChange={(e) => setRuteJasa(r.unitKey, "tujuan", e.target.value)} data-testid={`driver-tujuan-${r.no}`} /></td>
                    </>) : (<>
                      <td style={{ padding: 6, color: r.hp ? "#e6edf3" : "#f85149" }}>{r.hp || "belum ada"}</td>
                      <td style={{ padding: 6 }}>{r.tujuan}</td>
                    </>)}
                    <td style={{ padding: 6 }}>{r.nopol}</td>
                    <td style={{ padding: 6 }}><input className="adm-input" style={{ width: 150 }} value={r.lowbed} placeholder="No pol truck, mis. B 1234 XYZ" onChange={(e) => setLowbed(r.unitKey, e.target.value)} data-testid={`driver-lowbed-${r.no}`} /></td>
                  </tr>))}</tbody>
              </table>
            </div>
            <div style={{ display: "flex", gap: 8, marginTop: 14, flexWrap: "wrap", justifyContent: "flex-end" }}>
              <button className="adm-btn adm-btn-sm" onClick={() => setShowDriverDoc(false)}>Tutup</button>
              <button className="adm-btn adm-btn-sm" onClick={() => unduhDaftarDriver(driverRows(), driverJenis)}>⬇ CSV</button>
              <button className="adm-btn adm-btn-sm" disabled={driverWaBusy} onClick={kirimWaDaftarDriver}>📱 Gambar / WA</button>
              <button className="adm-btn adm-btn-sm adm-btn-gold" onClick={() => printDaftarDriver(driverRows(), driverJenis)} data-testid="driver-doc-cetak">🖨️ Cetak / PDF</button>
            </div>
          </div>
        </div>
      )}
      {showJadwalGab && (
        <JadwalGabunganModal
          cart={jadwalCart}
          headers={headers}
          onClose={() => setShowJadwalGab(false)}
          onDone={() => { setShowJadwalGab(false); }}
        />
      )}
      {showInvAsuransi && roleCanInvoice() && (
        <InvoiceAsuransiModal
          headers={headers}
          customerNames={Array.from(new Set((orders || []).map((o) => o.customer_nama).filter(Boolean)))}
          onClose={() => setShowInvAsuransi(false)}
          onDone={() => { setShowInvAsuransi(false); flash("✓ Invoice Asuransi tersimpan di Histori Dokumen"); }}
        />
      )}
      {showInvoiceGab && roleCanInvoice() && (
        <InvoiceGabunganModal
          cart={jadwalCart}
          headers={headers}
          onClose={() => setShowInvoiceGab(false)}
          onDone={() => { setShowInvoiceGab(false); }}
        />
      )}

      {toast && <div className="adm-toast" data-testid="adm-toast">{toast}</div>}
      {bonusModal && (
        <BonusModal
          tripId={bonusModal.tripId}
          order={bonusModal.order}
          headers={headers}
          onClose={() => setBonusModal(null)}
          onSave={(body) => saveBonus(bonusModal.tripId, body)}
        />
      )}
      {convertModal && (
        <ConvertModal
          order={convertModal}
          onClose={() => setConvertModal(null)}
          onSubmit={(body) => doConvert(convertModal.order_id, body)}
        />
      )}
      {odooModal && (
        <OdooModal
          order={odooModal.order}
          orderId={odooModal.orderId}
          headers={headers}
          onClose={() => setOdooModal(null)}
        />
      )}
      {legsModal && (
        <TripDetailModal
          tripId={legsModal.tripId}
          order={legsModal.order}
          onClose={() => setLegsModal(null)}
          onSave={(legs) => saveLegs(legsModal.tripId, legs)}
          headers={headers}
        />
      )}

      </>}
        </div>

        <BottomNav
          activeTab={activeTab}
          onNav={setActiveTab}
          onTrip={() => { setStatusFilter("ON_TRIP"); setActiveTab("pesanan"); }}
        />
      </div>

      {createSheet && (
        <CreateSheet
          onClose={() => setCreateSheet(false)}
          onJadwalGab={() => setShowJadwalGab(true)}
          onInvoiceGab={() => setShowInvoiceGab(true)}
          onInvoiceAsuransi={() => setShowInvAsuransi(true)}
          onNav={setActiveTab}
          flash={flash}
        />
      )}
    </div>
  );
}

/* ════════════════════════════════════════
   DESIGN TOKENS — enterprise dashboard shell
════════════════════════════════════════ */
const TONE = {
  navy:    { bg: "#0f1a2e", fg: "#5b8def", ring: "#1d3a63" },
  blue:    { bg: "#0d2340", fg: "#60a5fa", ring: "#1f6feb" },
  green:   { bg: "#0d2a10", fg: "#3fb950", ring: "#238636" },
  orange:  { bg: "#2d2410", fg: "#EF9F27", ring: "#7a5c14" },
  red:     { bg: "#2d1414", fg: "#f85149", ring: "#7a2020" },
  purple:  { bg: "#1f1530", fg: "#a78bfa", ring: "#4c2f7a" },
};
/* Aksen tepi kartu pesanan (tema cerah) */
const ORDER_BRIGHT_ACCENT = { NEW: "#0EA5E9", DISPATCHED: "#8B5CF6", ON_TRIP: "#84CC16", DELIVERED: "#10B981", CANCELLED: "#F43F5E" };
const STATUS_TONE = { NEW: "orange", DISPATCHED: "blue", ON_TRIP: "purple", DELIVERED: "green", CANCELLED: "red" };
const SIDEBAR_ICON = {
  beranda: "🏠", "rekap-tagih": "💰", kontak: "📇",
  pesanan: "▦", "route-leg": "🧭", drivers: "👤", supplier: "🌿", koordinator: "🧑‍💼",
  kendaraan: "🚙", "master-kapal": "🚢", dokumen: "📄", histori: "🗂️", laporan: "📑", kalkulator: "🧮", selisih: "📊",
  kompensasi: "🔄", "minta-harga": "📩", pengaturan: "⚙️", "pembayaran-vendor": "🏢", "rekap-supplier": "📊", "insentif-driver": "🎯", "kas-bank": "🏦", dana: "💸", "rekon-audit": "🔍",
  biaya: "🧾", "laba-rugi": "📈", pengguna: "👥", "nama-kembar": "🧬", kpi: "🏅",
};

/* ════════════════════════════════════════
   MOBILE HOME (Beranda) — dashboard mobile ala aplikasi logistics premium.
   HANYA UI/UX baru: semua data dari props existing (stats, orders), semua aksi
   nyambung ke tab / modal yang sudah ada. Tidak menyentuh backend/logic.
════════════════════════════════════════ */
function greetingByHour() {
  const h = new Date().getHours();
  if (h < 11) return "Selamat pagi";
  if (h < 15) return "Selamat siang";
  if (h < 19) return "Selamat sore";
  return "Selamat malam";
}

/* Nama kapal pada leg kapal yang sedang AKTIF (Berlangsung) — generik, tanpa
   hardcode. Dipakai kartu Pengiriman Aktif supaya kelihatan kapal mana yang
   sedang jalan pada shipping leg. Kosong kalau bukan sedang di leg kapal. */
function activeShipNameOf(order) {
  const legs = Array.isArray(order?.legs) ? order.legs : [];
  const isShip = (l) => /kapal/i.test(l?.tipe || "") || l?.mmsi || l?.imo;
  const act = legs.find((l) => isShip(l) && /berlangsung|berangkat|jalan/i.test(l?.status || ""));
  const lg = act || legs.find(isShip);
  return lg ? String(lg.kapal || "").trim() : "";
}

const MH_STATUS_LABEL = { NEW: "Baru", DISPATCHED: "Dispatch", ON_TRIP: "Perjalanan", DELIVERED: "Selesai", CANCELLED: "Batal" };

function MobileHome({ stats, orders, onNav, onTrip, onSearchSubmit, onOpenSidebar, onOpenJadwalGab, onOpenInvoiceGab, onOpenOrder, flash, onOpenSettings, onCreate }) {
  const [q, setQ] = useState("");
  const active = (orders || []).filter((o) => o.status === "ON_TRIP");
  const activeTop = active.slice(0, 3);

  const by = stats?.by_status || {};
  // Ringkasan 3 kelompok: Persiapan (Baru+Dispatch), Perjalanan (On-Trip), Selesai.
  const SUMMARY = [
    { label: "Dalam Persiapan", value: (by.NEW || 0) + (by.DISPATCHED || 0), tone: "#EF9F27", go: () => onNav("pesanan") },
    { label: "Dalam Perjalanan", value: by.ON_TRIP || 0, tone: "#5b8def", go: () => onTrip("ON_TRIP") },
    { label: "Selesai", value: by.DELIVERED || 0, tone: "#3fb950", go: () => onTrip("DELIVERED") },
  ];

  // Layanan angkut (mirror kartu service mySPIL) — buka alur Buat pengiriman.
  const LAYANAN = [
    { ic: "🚗", label: "Self Drive", c: "#5b8def" },
    { ic: "🪝", label: "Towing", c: "#EF9F27" },
    { ic: "🚛", label: "Car Carrier", c: "#3fb950" },
    { ic: "🚢", label: "RORO / Kapal", c: "#38bdf8" },
    { ic: "🏗️", label: "Self Loader", c: "#a371f7" },
    { ic: "🛻", label: "Low Bed", c: "#f472b6" },
  ];

  // Quick menu sesuai spesifikasi — semua ke fungsi/tab existing.
  const QUICK = [
    { ic: "➕", label: "Buat Order", go: onCreate },
    { ic: "🔗", label: "Tracking", go: onTrip },
    { ic: "🌿", label: "Supplier", go: () => onNav("supplier") },
    { ic: "🧾", label: "Invoice", go: () => onNav("rekap-invoice") },
    { ic: "📊", label: "Rekonsiliasi", go: () => onNav("selisih") },
    { ic: "▦", label: "Semua Menu", go: onOpenSidebar },
  ];

  const submitSearch = (e) => { e.preventDefault(); onSearchSubmit(q.trim()); };

  return (
    <div className="mh">
      {/* ── Header ── */}
      <div className="mh-header">
        <div className="mh-head-row">
          <div className="mh-brand">
            <Logo size={34} />
            <div>
              <div className="mh-brand-name">ALYSSA AUTO LOGISTIK</div>
              <div className="mh-greet">{greetingByHour()}, Admin</div>
            </div>
          </div>
          <div className="mh-head-icons">
            <button className="mh-iconbtn" title="Notifikasi" onClick={() => onNav("histori")}>🔔</button>
            <button className="mh-iconbtn" title="Akun" onClick={onOpenSettings}>👤</button>
          </div>
        </div>
        <form className="mh-search" onSubmit={submitSearch}>
          <span className="mh-search-ico">🔎</span>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari order, nopol, resi…"
            enterKeyHint="search" data-testid="mh-search" />
        </form>
      </div>

      {/* ── Summary card (3 kelompok) ── */}
      <section className="mh-sec">
        <div className="mh-summary" data-testid="mh-summary">
          {SUMMARY.map((s, i) => (
            <button key={s.label} className={`mh-sum${i > 0 ? " mh-sum-div" : ""}`} onClick={s.go}>
              <span className="mh-sum-val" style={{ color: s.tone }}>{s.value}</span>
              <span className="mh-sum-lbl">{s.label}</span>
            </button>
          ))}
        </div>
      </section>

      {/* ── Layanan ── */}
      <section className="mh-sec">
        <div className="mh-sec-hd"><span className="mh-sec-title">Layanan</span></div>
        <div className="mh-svc-grid">
          {LAYANAN.map((s) => (
            <button key={s.label} className="mh-svc" onClick={onCreate} data-testid={`mh-svc-${s.label}`}>
              <span className="mh-svc-ic" style={{ background: `${s.c}22`, color: s.c }}>{s.ic}</span>
              <span className="mh-svc-lbl">{s.label}</span>
            </button>
          ))}
        </div>
      </section>

      {/* ── Quick menu ── */}
      <section className="mh-sec">
        <div className="mh-sec-hd"><span className="mh-sec-title">Menu Cepat</span></div>
        <div className="mh-quick-grid">
          {QUICK.map((it) => (
            <button key={it.label} className="mh-quick" onClick={it.go} data-testid={`mh-quick-${it.label}`}>
              <span className="mh-quick-ic">{it.ic}</span>
              <span className="mh-quick-lbl">{it.label}</span>
            </button>
          ))}
        </div>
      </section>

      {/* ── Pengiriman Aktif ── */}
      <section className="mh-sec">
        <div className="mh-sec-hd"><span className="mh-sec-title">Pengiriman Aktif</span>
          {active.length > 0 && <button className="mh-sec-act" onClick={onTrip} data-testid="mh-see-all">Lihat Semua</button>}</div>
        {activeTop.length === 0 ? (
          <div className="mh-empty">🚛 Belum ada pengiriman yang sedang berjalan.</div>
        ) : activeTop.map((o) => {
          const veh = `${o.vehicle_type || (o.units?.[0]?.vehicle_type) || "Kendaraan"}${o.tipe_model ? " " + o.tipe_model : ""}`.trim();
          const nopol = o.nopol || o.units?.[0]?.nopol || "";
          const kapal = activeShipNameOf(o);
          const stLbl = MH_STATUS_LABEL[o.status] || o.status || "";
          return (
            <button key={o.order_id} className="mh-ship" onClick={() => onOpenOrder(o)} data-testid={`mh-ship-${o.order_id}`}>
              <div className="mh-ship-top">
                <div className="mh-ship-veh">🚛 {veh}</div>
                <span className="mh-ship-badge">{stLbl}</span>
              </div>
              <div className="mh-ship-cust">
                {o.customer_nama || "-"}
                {nopol ? <span className="mh-ship-nopol">{nopol}</span> : null}
              </div>
              <div className="mh-ship-route">{o.asal_kota || "?"} <span className="mh-ship-sep">→</span> {o.tujuan_kota || "?"}</div>
              {kapal ? <div className="mh-ship-kapal">🚢 {kapal}</div> : null}
              <ProgressTimeline order={o} />
            </button>
          );
        })}
      </section>

      {/* ── Aksi Operasional ── */}
      <section className="mh-sec">
        <div className="mh-sec-hd"><span className="mh-sec-title">Aksi Operasional</span></div>
        <button className="mh-act" onClick={async () => { const ok = await copyToClipboard(`${window.location.origin}/order`); flash(ok ? "✓ Link form pesanan disalin" : "Gagal menyalin"); }}>
          <span className="mh-act-ic">🔗</span>
          <span className="mh-act-body"><b>Link Form Pesanan</b><small>Bagikan ke customer</small></span>
          <span className="mh-act-arrow">›</span>
        </button>
        <button className="mh-act" onClick={onOpenJadwalGab}>
          <span className="mh-act-ic">📅</span>
          <span className="mh-act-body"><b>Jadwal Gabungan</b><small>Atur beberapa unit sekaligus</small></span>
          <span className="mh-act-arrow">›</span>
        </button>
        {roleCanInvoice() && (
        <button className="mh-act" onClick={onOpenInvoiceGab}>
          <span className="mh-act-ic">🧾</span>
          <span className="mh-act-body"><b>Invoice Gabungan</b><small>Tagih beberapa unit dalam 1 invoice</small></span>
          <span className="mh-act-arrow">›</span>
        </button>
        )}
      </section>
    </div>
  );
}

/* Bottom navigation mobile — 5 item, tombol tengah "Home" (prominent).
   Home / Order / Tracking / Finance / Account. Desktop di-hide via CSS. */
function BottomNav({ activeTab, onNav, onTrip }) {
  const items = [
    { key: "pesanan", ic: "📦", label: "Order", go: () => onNav("pesanan") },
    { key: "__trip", ic: "🔗", label: "Tracking", go: onTrip },
    { key: "beranda", ic: "🏠", label: "Home", center: true, go: () => onNav("beranda") },
    { key: "histori", ic: "🧾", label: "Finance", go: () => onNav("histori") },
    { key: "pengaturan", ic: "👤", label: "Account", go: () => onNav("pengaturan") },
  ];
  return (
    <nav className="adm-bottomnav" data-testid="adm-bottomnav">
      {items.map((it) => it.center ? (
        <button key={it.key} className={`adm-bnav-center${activeTab === it.key ? " active" : ""}`} onClick={it.go} data-testid="adm-bnav-home">
          <span className="adm-bnav-plus">{it.ic}</span>
          <span className="adm-bnav-lbl">{it.label}</span>
        </button>
      ) : (
        <button key={it.key} className={`adm-bnav-item${activeTab === it.key ? " active" : ""}`} onClick={it.go} data-testid={`adm-bnav-${it.key}`}>
          <span className="adm-bnav-ic">{it.ic}</span>
          <span className="adm-bnav-lbl">{it.label}</span>
        </button>
      ))}
    </nav>
  );
}

/* Bottom-sheet "Buat" — aksi bikin cepat. */
/* ── Invoice Asuransi (terpisah dari PO) ──
   Tagihan reimburse asuransi: tidak harus terkait pesanan. Disimpan ke Histori Dokumen
   sebagai invoice biasa (tipe "asuransi"), jadi ikut Rekap Invoice & pencatatan pembayaran. */
function InvoiceAsuransiModal({ headers, customerNames, onClose, onDone }) {
  const todayIso = new Date().toISOString().slice(0, 10);
  const plusDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
  const hargaNum = (s) => parseInt(String(s || "").replace(/[^0-9]/g, ""), 10) || 0;
  const [billTo, setBillTo] = useState("");
  const [poCust, setPoCust] = useState("");
  const [tanggalInvoice, setTanggalInvoice] = useState(todayIso);
  const [jatuhTempo, setJatuhTempo] = useState(plusDays(30));
  const [pesan, setPesan] = useState("");
  const [withTax, setWithTax] = useState(false);
  const [ttdNama, setTtdNama] = useState("");
  const [ttdJabatan, setTtdJabatan] = useState("Finance & Accounting Controller");
  const [noInvoiceManual, setNoInvoiceManual] = useState("");
  const [rows, setRows] = useState([{ ket: "", qty: "1", harga: "" }]);
  const [saving, setSaving] = useState(false);
  const [tplF, setTplF] = useFakturTpl();
  const [bankF, setBankF] = useState("bca");
  const [imgBusy, setImgBusy] = useState(false);
  const [showBulk, setShowBulk] = useState(false);
  const [bulkPrefix, setBulkPrefix] = useState("");
  const [bulkList, setBulkList] = useState("");
  const [bulkHarga, setBulkHarga] = useState("");
  const addRow = () => setRows((rs) => [...rs, { ket: "", qty: "1", harga: rs.length ? rs[rs.length - 1].harga : "" }]);
  // Banyak unit sekaligus: tiap baris daftar jadi 1 baris tagihan (qty 1) dengan awalan & harga yang sama.
  const addBulk = () => {
    const units = bulkList.split("\n").map((x) => x.trim()).filter(Boolean);
    if (!units.length) { alert("Isi daftar unit dulu (satu unit per baris)."); return; }
    if (!(parseInt(String(bulkHarga || "").replace(/[^0-9]/g, ""), 10) > 0)) { alert("Isi harga per unit dulu."); return; }
    const pre = bulkPrefix.trim();
    const add = units.map((u) => ({ ket: pre ? `${pre}\n${u}` : u, qty: "1", harga: bulkHarga }));
    setRows((rs) => {
      const kosong = rs.length === 1 && !rs[0].ket.trim() && !rs[0].harga;   // buang baris kosong bawaan
      return kosong ? add : [...rs, ...add];
    });
    setBulkList("");
    setShowBulk(false);
  };
  const setRow = (i, patch) => setRows((rs) => rs.map((r, x) => x === i ? { ...r, ...patch } : r));
  const fRp = (n) => "Rp " + n.toLocaleString("id-ID");
  const escH = (t) => String(t == null ? "" : t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

  const valid = rows.filter((r) => hargaNum(r.harga) > 0 && (r.ket || "").trim());
  const subtotal = valid.reduce((s, r) => s + hargaNum(r.harga) * (hargaNum(r.qty) || 1), 0);
  const ppn = withTax ? Math.round(subtotal * 0.011) : 0;
  const total = subtotal + ppn;

  const build = () => {
    const lines = valid.map((r) => ({
      nama: "Reimburse Asuransi", ket: escH(r.ket.trim()).replace(/\n/g, "<br>"),
      qty: hargaNum(r.qty) || 1, harga: hargaNum(r.harga),
    }));
    const extra = { tipe: "asuransi", po_customer: poCust.trim(), jatuhTempo, tanggalInvoice, pesan,
      ttdNama, ttdJabatan, customer_nama: billTo.trim(), no_invoice: noInvoiceManual.trim() || undefined, template: tplF, bank: bankF };
    return { lines, extra };
  };
  const check = () => {
    if (!billTo.trim()) { alert("Isi nama yang ditagih dulu."); return false; }
    if (!valid.length) { alert("Isi keterangan dan harga minimal 1 baris."); return false; }
    return true;
  };
  const persist = (lines, extra, noInv) => {
    saveDocHistory({
      jenis: "invoice", no_dokumen: noInv, customer: billTo.trim(),
      judul: `${billTo.trim()} · Invoice Asuransi${poCust.trim() ? ` · PO ${poCust.trim()}` : ""}`,
      meta: { ...extra, withTax: !!withTax, no_invoice: noInv }, lines, order_ids: [],
    }, headers);
    onDone();
  };
  const doPrint = async () => {
    if (!check()) return;
    const { lines, extra } = build();
    const noInv = await printInvoiceDoc(lines, withTax, extra);
    persist(lines, extra, noInv);
  };
  const doPreview = () => {
    if (!check()) return;
    const { lines, extra } = build();
    previewInvoiceDoc(lines, withTax, extra);
  };
  const doImage = async () => {
    if (!check()) return;
    const { lines, extra } = build();
    setImgBusy(true);
    try {
      const r = await imageInvoiceDoc(lines, withTax, extra);
      if (r.hasil !== "batal") persist(lines, extra, r.noInvoice);
    } catch (e) { if (!(e && e.pwBatal)) alert("Gagal membuat gambar. Coba lagi."); }
    setImgBusy(false);
  };
  const doSave = async () => {
    if (!check()) return;
    const { lines, extra } = build();
    setSaving(true);
    try { await ensureInvoiceAccess(); const noInv = extra.no_invoice || await nextDocNo("invoice", "INV", { pelanggan: extra.customer_nama }); persist(lines, extra, noInv); }
    finally { setSaving(false); }
  };
  const lbl = { display: "block", fontSize: 12, color: "var(--text-3)", fontWeight: 700, marginBottom: 6 };

  return createPortal((
    <div className="adm-vars">
    <div className="adm-modal-bg" onClick={onClose} data-testid="adm-invasr-modal">
      <div className="adm-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 560 }}>
        <div className="adm-modal-head">
          <div>
            <div className="adm-modal-title">🛡️ Invoice Asuransi</div>
            <div className="adm-modal-sub">Tagihan reimburse asuransi, terpisah dari pesanan</div>
          </div>
          <button className="adm-modal-close" onClick={onClose} aria-label="Tutup">✕</button>
        </div>
        <div className="adm-modal-body">
          <div style={{ marginBottom: 14 }}>
            <label style={lbl}>Ditagihkan Kepada</label>
            <input type="text" className="adm-input" list="invasr-cust" value={billTo} onChange={(e) => setBillTo(e.target.value)} placeholder="contoh: PT TRANSKON JAYA TBK" data-testid="adm-invasr-billto" />
            <datalist id="invasr-cust">{(customerNames || []).map((n) => <option key={n} value={n} />)}</datalist>
          </div>
          <div style={{ marginBottom: 14 }}>
            <label style={lbl}>No. PO Customer (opsional)</label>
            <input type="text" className="adm-input" value={poCust} onChange={(e) => setPoCust(e.target.value)} placeholder="contoh: 00128698" data-testid="adm-invasr-po" />
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8, gap: 8, flexWrap: "wrap" }}>
            <div style={{ fontSize: 12, color: "var(--text-3)", fontWeight: 700 }}>Rincian tagihan · {rows.length} baris</div>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              <button type="button" className="adm-btn adm-btn-sm adm-btn-blue" onClick={addRow} data-testid="adm-invasr-add">＋ Tambah baris</button>
              <button type="button" className="adm-btn adm-btn-sm adm-btn-gold" onClick={() => setShowBulk((v) => !v)} data-testid="adm-invasr-bulk-toggle">📝 Tambah banyak unit</button>
            </div>
          </div>
          {showBulk ? (
            <div style={{ border: "1px solid var(--border, #30363d)", borderRadius: 8, padding: 10, marginBottom: 10 }} data-testid="adm-invasr-bulk">
              <div style={{ fontSize: 11.5, color: "var(--text-mute)", marginBottom: 6 }}>
                Satu unit per baris (nopol atau nomor unit). Tiap unit jadi 1 baris tagihan, qty 1.
              </div>
              <label style={lbl}>Awalan keterangan (sama untuk semua unit)</label>
              <input type="text" className="adm-input" value={bulkPrefix} onChange={(e) => setBulkPrefix(e.target.value)}
                placeholder="Reimburse Asuransi Mobilization 1x Unit Toyota Hilux DC E dari Halmahera ke JBA Manado (Drive)" data-testid="adm-invasr-bulk-prefix" />
              <label style={{ ...lbl, marginTop: 8 }}>Daftar unit</label>
              <textarea className="adm-input" rows={5} value={bulkList} onChange={(e) => setBulkList(e.target.value)}
                placeholder={"TK6050 / DG 8078 SB\nTK6052 / DG 8077 SB\nTK6053 / DG 8082 SB"} data-testid="adm-invasr-bulk-list" />
              <label style={{ ...lbl, marginTop: 8 }}>Harga per unit</label>
              <div className="adm-invu-harga"><span>Rp</span>
                <input inputMode="numeric" value={bulkHarga ? hargaNum(bulkHarga).toLocaleString("id-ID") : ""} placeholder="contoh: 675.000"
                  onChange={(e) => setBulkHarga(e.target.value)} data-testid="adm-invasr-bulk-harga" /></div>
              <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
                <button type="button" className="adm-btn adm-btn-sm adm-btn-green" onClick={addBulk} data-testid="adm-invasr-bulk-apply">
                  Buat {bulkList.split("\n").filter((x) => x.trim()).length} baris
                </button>
                <button type="button" className="adm-btn adm-btn-sm adm-btn-ghost" onClick={() => setShowBulk(false)}>Tutup</button>
              </div>
            </div>
          ) : null}
          <div style={{ display: "flex", flexDirection: "column", gap: 10, marginBottom: 12 }}>
            {rows.map((r, i) => (
              <div key={i} className="adm-invu" style={{ flexWrap: "wrap" }}>
                <div style={{ flexBasis: "100%", fontSize: 11, color: "var(--text-mute)", fontWeight: 700 }}>Baris {i + 1}</div>
                <textarea className="adm-input" rows={2} style={{ flexBasis: "100%", fontSize: 12, padding: "7px 9px" }} value={r.ket}
                  onChange={(e) => setRow(i, { ket: e.target.value })}
                  placeholder={"Keterangan, contoh:\nReimburse Asuransi Mobilization 4x Unit Toyota Hilux DC E dari Halmahera ke JBA Manado\nTK6050 / DG 8078 SB ..."} data-testid={`adm-invasr-ket-${i}`} />
                <input inputMode="numeric" className="adm-input" style={{ width: 70, fontSize: 12, padding: "7px 9px", textAlign: "right" }} value={r.qty}
                  onChange={(e) => setRow(i, { qty: e.target.value.replace(/\D/g, "") })} placeholder="Qty" data-testid={`adm-invasr-qty-${i}`} />
                <div className="adm-invu-harga" style={{ flex: 1 }}>
                  <span>Rp</span>
                  <input inputMode="numeric" value={r.harga ? hargaNum(r.harga).toLocaleString("id-ID") : ""} placeholder="Harga satuan"
                    onChange={(e) => setRow(i, { harga: e.target.value })} data-testid={`adm-invasr-harga-${i}`} />
                </div>
                <button type="button" className="adm-btn adm-btn-sm" title="Duplikat baris" onClick={() => setRows((rs) => [...rs.slice(0, i + 1), { ...r }, ...rs.slice(i + 1)])} data-testid={`adm-invasr-dup-${i}`}>📋</button>
                {rows.length > 1 ? <button type="button" className="adm-btn adm-btn-sm" title="Hapus baris" onClick={() => setRows((rs) => rs.filter((_, x) => x !== i))}>🗑</button> : null}
              </div>
            ))}
          </div>
          <button type="button" className="adm-btn adm-btn-sm adm-btn-blue" onClick={addRow}>＋ Tambah baris</button>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, margin: "16px 0" }}>
            <div><label style={lbl}>Tanggal Invoice</label><input type="date" className="adm-input" value={tanggalInvoice} onChange={(e) => setTanggalInvoice(e.target.value)} /></div>
            <div><label style={lbl}>Jatuh Tempo</label><input type="date" className="adm-input" value={jatuhTempo} onChange={(e) => setJatuhTempo(e.target.value)} /></div>
            <div><label style={lbl}>No. Invoice (opsional)</label><input type="text" className="adm-input" value={noInvoiceManual} onChange={(e) => setNoInvoiceManual(e.target.value)} placeholder="kosong = otomatis" /></div>
          </div>
          <div style={{ marginBottom: 12 }}>
            <label style={lbl}>Pesan / Catatan (opsional)</label>
            <textarea className="adm-input" rows={3} style={{ resize: "vertical", fontFamily: "inherit" }} value={pesan} onChange={(e) => setPesan(e.target.value)} placeholder={"Satu baris = satu poin"} />
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 12 }}>
            <div><label style={lbl}>Penandatangan</label><input type="text" className="adm-input" value={ttdNama} onChange={(e) => setTtdNama(e.target.value)} placeholder="contoh: Ulpah" /></div>
            <div><label style={lbl}>Jabatan</label><input type="text" className="adm-input" value={ttdJabatan} onChange={(e) => setTtdJabatan(e.target.value)} /></div>
          </div>
          <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13, marginBottom: 12 }}>
            <input type="checkbox" checked={withTax} onChange={(e) => setWithTax(e.target.checked)} data-testid="adm-invasr-ppn" /> Kenakan PPN Logistik (1.1%) <span style={{ color: "var(--text-mute)", fontSize: 11 }}>(umumnya tidak, reimburse asuransi)</span>
          </label>
          <div style={{ background: "var(--surface-2, rgba(255,255,255,.04))", borderRadius: 8, padding: "10px 12px", fontSize: 13 }} data-testid="adm-invasr-total">
            <div style={{ display: "flex", justifyContent: "space-between" }}><span>Subtotal</span><b>{fRp(subtotal)}</b></div>
            {withTax ? <div style={{ display: "flex", justifyContent: "space-between" }}><span>PPN 1.1%</span><b>{fRp(ppn)}</b></div> : null}
            <div style={{ display: "flex", justifyContent: "space-between", marginTop: 4, fontSize: 15 }}><span>Total Tagihan</span><b>{fRp(total)}</b></div>
          </div>
        </div>
        <FakturTplBar tpl={tplF} setTpl={setTplF} bank={bankF} setBank={setBankF} onPreview={doPreview} onImage={doImage} busy={imgBusy} />
        <div className="adm-modal-foot">
          <button className="adm-btn adm-btn-ghost" onClick={onClose}>Batal</button>
          <button className="adm-btn adm-btn-green" disabled={saving} onClick={doSave} data-testid="adm-invasr-save">💾 Simpan</button>
          <button className="adm-btn adm-btn-gold" onClick={doPrint} data-testid="adm-invasr-print">🖨️ Cetak Invoice</button>
        </div>
      </div>
    </div>
    </div>
  ), document.body);
}

function CreateSheet({ onClose, onJadwalGab, onInvoiceGab, onInvoiceAsuransi, onNav, flash }) {
  const items = [
    { ic: "🔗", t: "Link Form Pesanan", s: "Salin & bagikan ke customer", go: async () => { const ok = await copyToClipboard(`${window.location.origin}/order`); flash(ok ? "✓ Link form pesanan disalin" : "Gagal menyalin"); onClose(); } },
    { ic: "📅", t: "Jadwal Gabungan", s: "Gabung beberapa unit ke 1 jadwal", go: () => { onClose(); onJadwalGab(); } },
    ...(roleCanInvoice() ? [{ ic: "🧾", t: "Invoice Gabungan", s: "Tagih beberapa unit dalam 1 invoice", go: () => { onClose(); onInvoiceGab(); } }] : []),
    ...(roleCanInvoice() && onInvoiceAsuransi ? [{ ic: "🛡️", t: "Invoice Asuransi", s: "Tagih reimburse asuransi terpisah", go: () => { onClose(); onInvoiceAsuransi(); } }] : []),
    { ic: "📋", t: "Lihat Pesanan Baru", s: "Proses pesanan yang masuk", go: () => { onClose(); onNav("pesanan"); } },
  ];
  return createPortal(
    <div className="adm-sheet-bg" onClick={onClose} data-testid="adm-create-sheet">
      <div className="adm-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="adm-sheet-grip" />
        <div className="adm-sheet-title">Buat / Aksi Cepat</div>
        {items.map((it) => (
          <button key={it.t} className="adm-sheet-item" onClick={it.go}>
            <span className="adm-sheet-ic">{it.ic}</span>
            <span className="adm-sheet-body"><b>{it.t}</b><small>{it.s}</small></span>
            <span className="adm-act-arrow">›</span>
          </button>
        ))}
        <button className="adm-btn adm-btn-ghost" style={{ width: "100%", marginTop: 8 }} onClick={onClose}>Tutup</button>
      </div>
    </div>, document.body);
}

/* ════════════════════════════════════════
   SIDEBAR
════════════════════════════════════════ */
// ARSITEKTUR MENU (Fase 1): modul yang SUDAH ADA dikelompokkan mengikuti alur
// bisnis — Penjualan → Pembelian → Arsip/Laporan. KEY tab TIDAK diubah (konten
// & routing tab tetap sama) — cuma label, urutan, dan header grup yang dirapikan
// biar tidak muter-muter. BIAYA/BEBAN menyusul di Fase 3 (modulnya belum ada,
// jadi belum dibuatkan menu kosong). Tidak ada halaman baru / tanpa tujuan.
/* Menu yang ditampilkan per peran (UI saja; pembatasan sebenarnya dijaga backend). */
/* Invoice = keuangan. Peran operasional/pembaca tidak melihat tombolnya (backend juga menolak simpan). */
let CURRENT_ROLE = null;
let DOC_DEFAULT_STEMPEL = null;   // gambar TTD+stempel+materai bawaan (dimuat sekali oleh Dashboard)
const roleCanInvoice = () => !CURRENT_ROLE || CURRENT_ROLE === "pemilik" || CURRENT_ROLE === "keuangan";
const FINANCE_TABS = ["kas-bank", "dana", "rekon-audit", "laba-rugi", "biaya", "insentif-driver", "selisih", "kompensasi", "rekap-invoice", "rekap-tagih", "pembayaran-vendor", "rekap-supplier", "histori", "dokumen", "laporan"];
const OPS1_TABS = ["pesanan", "minta-harga", "supplier", "kalkulator", "kontak", "kpi"];
const OPS2_TABS = ["pesanan", "route-leg", "drivers", "koordinator", "kendaraan", "master-kapal", "kontak", "kpi"];
function tabAllowedForRole(role, key) {
  if (!role || role === "pemilik") return true;           // PIN / terbuka / Pemilik: semua
  if (key === "pengguna" || key === "nama-kembar") return false;
  if (key === "beranda" || key === "pengaturan") return true;
  if (role === "admin_ops_1" || role === "admin_operasional") return OPS1_TABS.includes(key);
  if (role === "admin_ops_2") return OPS2_TABS.includes(key);
  const fin = FINANCE_TABS.includes(key);
  if (role === "keuangan") return fin || ["pesanan", "kontak", "route-leg", "kpi"].includes(key);
  return !fin;                                             // pembaca
}
const SIDEBAR_GROUPS = [
  { title: "", items: [
    { key: "beranda", label: "Beranda" },
  ] },
  { title: "Penjualan", items: [
    { key: "pesanan", label: "Dashboard" },
    { key: "pesanan", label: "Pesanan" },
    { key: "route-leg", label: "Route Leg" },
    { key: "kontak", label: "Pelanggan & Kontak" },
    { key: "koordinator", label: "Koordinator" },
    { key: "drivers", label: "Driver" },
    { key: "kendaraan", label: "Kendaraan" },
    { key: "master-kapal", label: "Master Kapal" },
    { key: "minta-harga", label: "Minta Harga" },
  ] },
  { title: "Pembelian", items: [
    { key: "supplier", label: "Supplier" },
    { key: "pembayaran-vendor", label: "Pembayaran Supplier" },
    { key: "rekap-supplier", label: "Rekap Supplier" },
    { key: "insentif-driver", label: "Insentif Driver" },
    { key: "kalkulator", label: "Kalkulator HPP" },
    { key: "selisih", label: "Selisih Harga" },
    { key: "kompensasi", label: "Kompensasi" },
  ] },
  { title: "Biaya / Beban", items: [
    { key: "biaya", label: "Biaya / Beban" },
  ] },
  { title: "Keuangan", items: [
    { key: "kas-bank", label: "Kas & Bank" },
    { key: "dana", label: "Dana & Mutasi" },
    { key: "rekon-audit", label: "Rekon-Audit" },
    { key: "laba-rugi", label: "Laba Rugi" },
  ] },
  { title: "Kerja Saya", items: [
    { key: "kpi", label: "Aktivitas & KPI" },
  ] },
  { title: "Pengaturan", items: [
    { key: "pengguna", label: "Pengguna" },
    { key: "nama-kembar", label: "Nama Kembar" },
  ] },
  { title: "Arsip & Laporan", items: [
    { key: "dokumen", label: "Dokumen" },
    { key: "histori", label: "Histori Dokumen" },
    { key: "rekap-invoice", label: "Rekap Invoice Ditagih" },
    { key: "laporan", label: "Laporan" },
  ] },
];

function Sidebar({ activeTab, setActiveTab, open, onNavigate, role }) {
  const NavItem = ({ item, i, cat }) => (
    <button
      key={`${item.key}-${i}`}
      onClick={() => { setActiveTab(item.key); if (onNavigate) onNavigate(); }}
      data-category={cat ? cat.key : undefined}
      style={{
        display: "flex", alignItems: "center", gap: 10, width: "100%", padding: "9px 14px", marginBottom: 2,
        border: "none", borderRadius: 8, cursor: "pointer", fontSize: 13, fontWeight: 600, textAlign: "left",
        background: activeTab === item.key ? (cat ? `${cat.main}26` : "rgba(91,141,239,0.14)") : "transparent",
        color: activeTab === item.key ? (cat ? cat.soft : "#dbe6ff") : "#8b98ab",
        boxShadow: activeTab === item.key && cat ? `inset 3px 0 0 ${cat.main}` : "none",
        transition: "background .12s, color .12s",
      }}
      onMouseEnter={(e) => { if (activeTab !== item.key) e.currentTarget.style.background = "rgba(255,255,255,0.04)"; }}
      onMouseLeave={(e) => { if (activeTab !== item.key) e.currentTarget.style.background = "transparent"; }}
    >
      <span style={{ fontSize: 14, width: 18, textAlign: "center", flexShrink: 0, opacity: activeTab === item.key ? 1 : 0.75 }}>{SIDEBAR_ICON[item.key] || "•"}</span>
      {item.label}
    </button>
  );

  return (
    <aside className={`adm-sidebar${open ? " open" : ""}`} style={{ width: 232, flexShrink: 0, background: "#0b0f17", borderRight: "1px solid #1a2130", display: "flex", flexDirection: "column", padding: "18px 12px", position: "sticky", top: 0, height: "100vh", overflowY: "auto" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "4px 8px 20px" }}>
        <Logo size={30} />
        <div>
          <div style={{ fontSize: 13, fontWeight: 800, color: "#e6edf3", lineHeight: 1.15 }}>PT Alyssa</div>
          <div style={{ fontSize: 10, color: "#6b7688", lineHeight: 1.15 }}>Auto Logistik</div>
        </div>
      </div>

      <nav style={{ flex: 1 }}>
        {SIDEBAR_GROUPS.map((grp0, gi) => {
          const grp = { ...grp0, items: grp0.items.filter((it) => tabAllowedForRole(role, it.key)) };
          if (!grp.items.length) return null;
          const cat = categoryOfGroupTitle(grp.title);
          return (
            <div key={gi}>
              {grp.title ? (
                <div
                  data-testid={cat ? `adm-group-${cat.key}` : undefined}
                  style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 10, fontWeight: 800, letterSpacing: 0.6, color: cat ? cat.main : "#495267", textTransform: "uppercase", margin: "18px 10px 8px" }}
                >
                  {cat ? <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: "50%", background: cat.main, boxShadow: `0 0 8px ${cat.main}99`, flexShrink: 0 }} /> : null}
                  {grp.title}
                </div>
              ) : null}
              {grp.items.map((item, i) => <NavItem item={item} i={`${gi}-${i}`} key={`${gi}-${i}`} cat={cat} />)}
            </div>
          );
        })}
      </nav>

      <div>
        <NavItem item={{ key: "pengaturan", label: "Pengaturan" }} i={0} />
        <div style={{ marginTop: 12, padding: "12px 14px", borderRadius: 10, background: "linear-gradient(135deg, #0f1a2e, #131c2c)", border: "1px solid #1a2334" }}>
          <div style={{ fontSize: 11, fontWeight: 800, color: "#dbe6ff" }}>PT Alyssa Auto Logistik</div>
          <div style={{ fontSize: 10, color: "#6b7688", marginTop: 2 }}>Internal Control Panel</div>
        </div>
      </div>
    </aside>
  );
}

/* ════════════════════════════════════════
   TOP HEADER
════════════════════════════════════════ */
function TopHeader({ me, title, sub, category, search, onSearch, onExport, onRefresh, profileMenuOpen, setProfileMenuOpen, onLogout, onOpenSidebar, dark, onToggleTheme }) {
  const iconBtn = { width: 34, height: 34, borderRadius: 8, border: "1px solid #1f2937", background: "#111826", color: "#9aa4b6", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", fontSize: 14, flexShrink: 0 };
  return (
    <header className="adm-topheader-v2" style={{ padding: "18px 28px", borderBottom: "1px solid #171e2c", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16, flexWrap: "wrap", background: "#0a0e14" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
        <button className="adm-hamburger" onClick={onOpenSidebar} style={{ ...iconBtn, display: "none" }} aria-label="Buka menu" data-testid="adm-hamburger">☰</button>
        <div style={{ minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
            <div style={{ fontSize: 19, fontWeight: 800, color: "#f2f5fa", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{title}</div>
            {category ? (
              <span
                data-testid="adm-category-chip"
                data-category={category.key}
                style={{ flexShrink: 0, padding: "3px 10px", borderRadius: 999, background: category.main, color: category.ink, fontSize: 10.5, fontWeight: 800, letterSpacing: 0.5, textTransform: "uppercase", boxShadow: `0 0 12px ${category.main}66` }}
              >{category.label}</span>
            ) : null}
          </div>
          <div style={{ fontSize: 12, color: "#6b7688", marginTop: 2, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{sub}</div>
        </div>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        {onSearch && (
          <div className="adm-input-fluid" style={{ position: "relative" }}>
            <span style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", color: "#5b6577", fontSize: 12 }}>⌕</span>
            <input
              value={search}
              onChange={(e) => onSearch(e.target.value)}
              placeholder="Cari pesanan..."
              className="adm-input-fluid"
              style={{ width: 200, padding: "8px 12px 8px 28px", borderRadius: 8, border: "1px solid #1f2937", background: "#111826", color: "#e6edf3", fontSize: 12.5, outline: "none", boxSizing: "border-box" }}
            />
          </div>
        )}
        <a href="?guide=1" target="_blank" rel="noreferrer" style={iconBtn} title="Tutorial" data-testid="adm-tutorial-link">📖</a>
        <button style={iconBtn} title="Export CSV" onClick={onExport} data-testid="adm-export-csv">⬇</button>
        <button style={iconBtn} title="Refresh" onClick={onRefresh} data-testid="adm-refresh">↻</button>
        {onToggleTheme && (
          <button style={iconBtn} title="Mode gelap / terang" onClick={onToggleTheme} data-testid="adm-theme-toggle">{dark ? "☀️" : "🌙"}</button>
        )}
        <div style={{ position: "relative" }}>
          <button
            onClick={() => setProfileMenuOpen((v) => !v)}
            style={{ display: "flex", alignItems: "center", gap: 8, padding: "5px 10px 5px 5px", borderRadius: 20, border: "1px solid #1f2937", background: "#111826", cursor: "pointer" }}
          >
            <div style={{ width: 26, height: 26, borderRadius: "50%", background: "linear-gradient(135deg,#5b8def,#8b5cf6)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12, fontWeight: 800, color: "#fff" }}>{(me?.nama || me?.email || "A").charAt(0).toUpperCase()}</div>
            <div style={{ textAlign: "left" }}>
              <div style={{ fontSize: 11.5, fontWeight: 700, color: "#e6edf3", lineHeight: 1.1 }}>{me?.nama || "Admin"}</div>
              <div style={{ fontSize: 9.5, color: "#6b7688", lineHeight: 1.1 }}>{me?.role_label || "Super Admin"}</div>
            </div>
          </button>
          {profileMenuOpen && (
            <div style={{ position: "absolute", top: "110%", right: 0, background: "#111826", border: "1px solid #1f2937", borderRadius: 10, minWidth: 150, overflow: "hidden", zIndex: 50, boxShadow: "0 8px 24px rgba(0,0,0,.4)" }}>
              <button
                onClick={() => { setProfileMenuOpen(false); onLogout(); }}
                style={{ width: "100%", padding: "10px 14px", border: "none", background: "none", color: "#f85149", fontSize: 12.5, fontWeight: 700, textAlign: "left", cursor: "pointer" }}
                data-testid="adm-logout"
              >
                🚪 Keluar
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}

/* ════════════════════════════════════════
   METRIC CARD
════════════════════════════════════════ */
function MetricCard({ label, value, icon, tone, onClick, active, testid }) {
  const t = TONE[tone] || { bg: "#111826", fg: "#e6edf3", ring: "#1f2937" };
  return (
    <div
      onClick={onClick}
      role={onClick ? "button" : undefined}
      tabIndex={onClick ? 0 : undefined}
      data-testid={testid}
      style={{
        flex: "1 1 140px", minWidth: 130, display: "flex", alignItems: "center", gap: 10,
        padding: "12px 14px", borderRadius: 12, background: "#0e1420",
        border: `1px solid ${active ? t.ring : "#1a2130"}`, cursor: onClick ? "pointer" : "default",
        boxShadow: active ? `0 0 0 1px ${t.ring}` : "none", transition: "border-color .12s",
      }}
    >
      <div style={{ width: 34, height: 34, borderRadius: 9, background: t.bg, color: t.fg, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 15, flexShrink: 0 }}>
        {icon || "●"}
      </div>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: 19, fontWeight: 800, color: "#f2f5fa", lineHeight: 1.1 }}>{value}</div>
        <div style={{ fontSize: 10.5, color: "#6b7688", marginTop: 2, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{label}</div>
      </div>
    </div>
  );
}

/* ════════════════════════════════════════
   LINK CARD (compact)
════════════════════════════════════════ */
function LinkCardMini({ title, sub, link }) {
  const [copied, setCopied] = useState(false);
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 14, padding: "12px 16px", borderRadius: 12, background: "#0e1420", border: "1px solid #1a2130", marginBottom: 18, flexWrap: "wrap" }}>
      <div style={{ width: 34, height: 34, borderRadius: 9, background: "#0d2340", color: "#60a5fa", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 15, flexShrink: 0 }}>🔗</div>
      <div style={{ minWidth: 0, flex: "0 1 auto" }}>
        <div style={{ fontSize: 12.5, fontWeight: 700, color: "#e6edf3" }}>{title}</div>
        <div style={{ fontSize: 10.5, color: "#6b7688", marginTop: 1 }}>{sub}</div>
      </div>
      <code style={{ flex: "1 1 200px", minWidth: 0, fontSize: 12, color: "#9aa4b6", background: "#0a0e14", padding: "7px 12px", borderRadius: 7, border: "1px solid #1a2130", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", boxSizing: "border-box" }}>{link}</code>
      <button
        onClick={async () => { const ok = await copyToClipboard(link); if (ok) { setCopied(true); setTimeout(() => setCopied(false), 1800); } }}
        style={{ padding: "8px 14px", borderRadius: 8, border: "none", background: copied ? "#238636" : "#1f6feb", color: "#fff", cursor: "pointer", fontSize: 12, fontWeight: 700, whiteSpace: "nowrap", flexShrink: 0 }}
      >
        {copied ? "✓ Copied" : "Copy Link"}
      </button>
    </div>
  );
}

/* ════════════════════════════════════════
   PROGRESS TIMELINE — Baru → Driver → Berangkat → Kapal → Sampai → Dokumen
════════════════════════════════════════ */
const PROGRESS_STEPS = [
  { key: "baru", label: "Baru" },
  { key: "driver", label: "Driver" },
  { key: "berangkat", label: "Berangkat" },
  { key: "kapal", label: "Kapal" },
  { key: "sampai", label: "Sampai" },
  { key: "dokumen", label: "Dokumen" },
];

function computeProgress(order) {
  const legs = Array.isArray(order.legs) ? order.legs : [];
  const hasKapalLeg = legs.some((l) => (l.tipe || "").startsWith("Kapal"));
  const kapalDone = legs.some((l) => (l.tipe || "").startsWith("Kapal") && l.status === "Selesai");
  const berangkatDone = order.status === "ON_TRIP" || order.status === "DELIVERED" || (legs[0] && legs[0].status && legs[0].status !== "Menunggu");
  const done = {
    baru: true,
    driver: !!(order.driver_id || order.nama_driver),
    berangkat: !!berangkatDone,
    kapal: hasKapalLeg ? kapalDone : !!berangkatDone,
    sampai: order.status === "DELIVERED",
    dokumen: order.status === "DELIVERED",
  };
  let idx = -1;
  PROGRESS_STEPS.forEach((s, i) => { if (done[s.key]) idx = i; });
  return { done, currentIdx: idx };
}

/* Varian CERAH untuk kartu pesanan: padat, font kecil, garis bergradasi biru laut -> ungu neon. */
const BRIGHT_FROM = [34, 211, 238];   // cyan
const BRIGHT_TO = [139, 92, 246];     // ungu neon
const brightMix = (t, a = 1) => `rgba(${BRIGHT_FROM.map((v, i) => Math.round(v + (BRIGHT_TO[i] - v) * t)).join(",")},${a})`;
function BrightTimeline({ done, currentIdx, cancelled }) {
  const n = PROGRESS_STEPS.length;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 5, minWidth: 250 }} data-testid="adm-progress-bright">
      <div style={{ fontSize: 9.5, fontWeight: 800, letterSpacing: 0.6, color: "#475569", textTransform: "uppercase" }}>Progress</div>
      <div style={{ display: "flex", alignItems: "center" }}>
        {PROGRESS_STEPS.map((s, i) => {
          const isDone = !!done[s.key] && !cancelled;
          const isCur = i === currentIdx && !cancelled;
          const c = brightMix(i / (n - 1));
          const nx = brightMix(Math.min(1, (i + 1) / (n - 1)));
          const segOn = i < n - 1 && !cancelled && !!done[PROGRESS_STEPS[i + 1].key];
          return (
            <div key={s.key} style={{ display: "flex", alignItems: "center", flex: i < n - 1 ? 1 : "0 0 auto" }}>
              <div title={s.label} style={{
                width: isCur ? 13 : 10, height: isCur ? 13 : 10, borderRadius: "50%", flexShrink: 0,
                background: isDone ? c : "#fff",
                border: `2px solid ${isDone ? c : "#CBD5E1"}`,
                boxShadow: isCur ? `0 0 0 3px ${brightMix(i / (n - 1), 0.25)}, 0 0 10px ${brightMix(i / (n - 1), 0.8)}` : "none",
              }} />
              {i < n - 1 && (
                <div style={{ flex: 1, height: 3, borderRadius: 2, minWidth: 14, background: segOn ? `linear-gradient(90deg, ${c}, ${nx})` : "#E2E8F0" }} />
              )}
            </div>
          );
        })}
      </div>
      <div style={{ display: "flex", justifyContent: "space-between" }}>
        {PROGRESS_STEPS.map((s, i) => {
          const isDone = !!done[s.key] && !cancelled;
          const isCur = i === currentIdx && !cancelled;
          return (
            <span key={s.key} style={{ fontSize: 9, flex: 1, textAlign: "center", fontWeight: isCur ? 800 : 700, color: isCur ? "#6D28D9" : isDone ? "#0369A1" : "#64748B" }}>{s.label}</span>
          );
        })}
      </div>
    </div>
  );
}

function ProgressTimeline({ order, bright }) {
  const { done, currentIdx } = computeProgress(order);
  const cancelled = order.status === "CANCELLED";
  if (bright) return <BrightTimeline done={done} currentIdx={currentIdx} cancelled={cancelled} />;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 260 }}>
      <div style={{ fontSize: 9.5, fontWeight: 700, letterSpacing: 0.6, color: "#5b6577", textTransform: "uppercase" }}>Progress</div>
      <div style={{ display: "flex", alignItems: "center" }}>
        {PROGRESS_STEPS.map((s, i) => {
          const isDone = done[s.key] && !cancelled;
          const isCurrent = i === currentIdx && !cancelled;
          const color = cancelled ? "#3a3f4a" : isDone ? (i === PROGRESS_STEPS.length - 1 && isDone ? "#3fb950" : "#5b8def") : "#2a3140";
          return (
            <div key={s.key} style={{ display: "flex", alignItems: "center", flex: i < PROGRESS_STEPS.length - 1 ? 1 : "0 0 auto" }}>
              <div title={s.label} style={{
                width: isCurrent ? 12 : 9, height: isCurrent ? 12 : 9, borderRadius: "50%",
                background: isDone ? color : "transparent", border: `2px solid ${color}`,
                boxShadow: isCurrent ? `0 0 0 3px ${color}33` : "none", flexShrink: 0,
              }} />
              {i < PROGRESS_STEPS.length - 1 && (
                <div style={{ flex: 1, height: 2, background: done[PROGRESS_STEPS[i + 1].key] && !cancelled ? color : "#232a38", minWidth: 14 }} />
              )}
            </div>
          );
        })}
      </div>
      <div style={{ display: "flex", justifyContent: "space-between" }}>
        {PROGRESS_STEPS.map((s) => (
          <span key={s.key} style={{ fontSize: 9, color: "#5b6577", flex: 1, textAlign: "center" }}>{s.label}</span>
        ))}
      </div>
    </div>
  );
}

/* ════════════════════════════════════════
   LAPORAN PAGE
════════════════════════════════════════ */
function LaporanPage({ stats, onExportCsv }) {
  if (!stats) return <div style={{ color: "#6b7688", fontSize: 13, padding: 40, textAlign: "center" }}>Memuat data...</div>;
  return (
    <div>
      <div className="adm-metric-row" style={{ display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 20 }}>
        <MetricCard label="Total Pesanan" value={stats.total} icon="📋" />
        {STATUS_LIST.map((s) => (
          <MetricCard key={s} label={STATUS_LABEL[s].txt} value={stats.by_status?.[s] || 0} tone={STATUS_TONE[s]} />
        ))}
      </div>
      <div style={{ padding: 20, borderRadius: 12, background: "#0e1420", border: "1px solid #1a2130", display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 12 }}>
        <div>
          <div style={{ fontSize: 13.5, fontWeight: 700, color: "#e6edf3" }}>Ekspor Data Pesanan</div>
          <div style={{ fontSize: 11.5, color: "#6b7688", marginTop: 3 }}>Unduh seluruh data pesanan (sesuai filter aktif) dalam format CSV.</div>
        </div>
        <button onClick={onExportCsv} style={{ padding: "10px 18px", borderRadius: 9, border: "none", background: "#EF9F27", color: "#1a1208", fontWeight: 800, fontSize: 13, cursor: "pointer" }}>⬇ Export CSV</button>
      </div>
    </div>
  );
}

/* ════════════════════════════════════════
   PENGATURAN PAGE
════════════════════════════════════════ */
/* ── Kelola Tipe Kendaraan (pilihan di form pelanggan) ──
   Tampilkan tipe CUSTOM + penanda "tanpa sketsa"; admin bisa pilih (centang) lalu hapus, atau ubah nama.
   Tipe bawaan tidak bisa dihapus. Order lama tidak berubah (tipe tersimpan sebagai teks). */
function KelolaTipeKendaraan({ headers }) {
  const { types, customTypes, renameType, deleteType } = useVehicleTypes();
  const [open, setOpen] = useState(false);
  const [onlyEmpty, setOnlyEmpty] = useState(false);
  const [q, setQ] = useState("");
  const [pick, setPick] = useState(() => new Set());
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const note = (m) => { setMsg(m); setTimeout(() => setMsg(""), 3500); };
  const noSketch = customTypes.filter((t) => !hasVehicleSketch(t));
  const list = customTypes
    .filter((t) => (!onlyEmpty || !hasVehicleSketch(t)) && (!q.trim() || t.toLowerCase().includes(q.trim().toLowerCase())))
    .sort((a, b) => a.localeCompare(b));
  const toggle = (t) => setPick((s) => { const n = new Set(s); n.has(t) ? n.delete(t) : n.add(t); return n; });
  const hapusPilihan = async () => {
    const arr = [...pick].filter((t) => customTypes.includes(t));
    if (!arr.length) return;
    if (!window.confirm(`Hapus ${arr.length} tipe dari pilihan form pelanggan?\n\n${arr.slice(0, 12).join("\n")}${arr.length > 12 ? "\n…" : ""}\n\nOrder yang sudah masuk tidak berubah.`)) return;
    setBusy(true);
    let ok = 0;
    for (const t of arr) { const r = await deleteType(t, headers); if (r.ok) ok += 1; }
    setPick(new Set()); setBusy(false);
    note(`✓ ${ok} tipe dihapus${ok < arr.length ? `, ${arr.length - ok} gagal` : ""}`);
  };
  const ubahNama = async (t) => {
    const baru = window.prompt(`Ubah nama tipe:\n(sekarang: ${t})`, t);
    if (baru == null || !baru.trim() || baru.trim() === t) return;
    const r = await renameType(t, baru.trim(), headers);
    note(r.ok ? "✓ Nama tipe diubah" : r.reason === "duplicate" ? "Nama itu sudah ada" : "Gagal mengubah nama");
  };
  const box = { padding: "16px 18px", borderRadius: 12, background: "#0e1420", border: "1px solid #1a2130", marginBottom: 12 };
  const btn = { padding: "7px 12px", borderRadius: 8, border: "1px solid #1f2937", background: "#111826", color: "#e6edf3", fontWeight: 700, fontSize: 12, cursor: "pointer" };
  return (
    <div style={box} data-testid="adm-kelola-tipe">
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        <div>
          <div style={{ fontSize: 13.5, fontWeight: 700, color: "#e6edf3" }}>Tipe Kendaraan (pilihan di form pelanggan)</div>
          <div style={{ fontSize: 11.5, color: "#6b7688", marginTop: 3 }}>{types.length} tipe · {customTypes.length} custom · <span style={{ color: noSketch.length ? "#f0a742" : "#6b7688" }}>{noSketch.length} custom tanpa sketsa</span></div>
        </div>
        <button style={btn} onClick={() => setOpen((v) => !v)} data-testid="adm-kelola-tipe-toggle">{open ? "Tutup" : "Kelola"}</button>
      </div>
      {open && (
        <div style={{ marginTop: 12 }}>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 8 }}>
            <input className="adm-input" style={{ flex: 1, minWidth: 140 }} placeholder="Cari tipe…" value={q} onChange={(e) => setQ(e.target.value)} />
            <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12.5, color: "#c9d1d9" }}>
              <input type="checkbox" checked={onlyEmpty} onChange={(e) => setOnlyEmpty(e.target.checked)} /> Hanya yang tanpa sketsa
            </label>
          </div>
          <div style={{ maxHeight: 360, overflowY: "auto", border: "1px solid #1a2130", borderRadius: 10 }}>
            {list.length === 0 && <div style={{ padding: 14, textAlign: "center", color: "#6b7688", fontSize: 12.5 }}>Tidak ada tipe custom{onlyEmpty ? " tanpa sketsa" : ""}.</div>}
            {list.map((t) => {
              const ada = hasVehicleSketch(t);
              return (
                <div key={t} style={{ display: "flex", alignItems: "center", gap: 10, padding: "9px 12px", borderBottom: "1px solid #1a2130" }}>
                  <input type="checkbox" checked={pick.has(t)} onChange={() => toggle(t)} style={{ width: 17, height: 17, flexShrink: 0 }} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 13.5, fontWeight: 700, color: "#e6edf3", overflowWrap: "anywhere" }}>{t}</div>
                    <div style={{ fontSize: 11, color: ada ? "#3fb950" : "#f0a742" }}>{ada ? "✓ ada sketsa" : "⚠ tanpa sketsa"}</div>
                  </div>
                  <button style={btn} onClick={() => ubahNama(t)} title="Ubah nama">✏️</button>
                </div>
              );
            })}
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginTop: 10 }}>
            <button style={{ ...btn, borderColor: "#6e3030", background: "#2a1010", color: "#f0a0a0" }} disabled={!pick.size || busy} onClick={hapusPilihan} data-testid="adm-kelola-tipe-hapus">{busy ? "Menghapus…" : `🗑 Hapus terpilih (${pick.size})`}</button>
            <button style={btn} onClick={() => setPick(new Set(list))}>Pilih semua yang tampil</button>
            <button style={btn} onClick={() => setPick(new Set())}>Kosongkan</button>
          </div>
          <div style={{ fontSize: 11.5, color: "#6b7688", marginTop: 8 }}>Tipe bawaan tidak bisa dihapus. Menghapus hanya menghilangkan dari pilihan form; order yang sudah masuk tidak berubah.</div>
          {msg && <div style={{ fontSize: 12.5, color: "#3fb950", marginTop: 6 }}>{msg}</div>}
        </div>
      )}
    </div>
  );
}

function PengaturanPage({ dark, onToggleTheme, onLogout, fixHeicPhotos, fixingHeic, headers }) {
  const row = { display: "flex", alignItems: "center", justifyContent: "space-between", padding: "16px 18px", borderRadius: 12, background: "#0e1420", border: "1px solid #1a2130", marginBottom: 12, gap: 12, flexWrap: "wrap" };
  const [aisDiag, setAisDiag] = useState(null);
  const [aisBusy, setAisBusy] = useState(false);
  const [aisProbe, setAisProbe] = useState(null);
  const [probeBusy, setProbeBusy] = useState(false);
  // Preview Rekon (READ-ONLY): hanya memanggil endpoint preview yang sudah diaudit.
  // TIDAK pull, TIDAK simpan pembayaran, TIDAK ACK, TIDAK ubah data.
  const [rekonPrev, setRekonPrev] = useState(null);
  const [rekonBusy, setRekonBusy] = useState(false);
  const runRekonPreview = async () => {
    setRekonBusy(true); setRekonPrev(null);
    try {
      const { data } = await axios.get(`${API}/admin/rekon/preview?batas=1`, { headers });
      setRekonPrev(data);
    } catch (e) {
      setRekonPrev({ ok: false, status: e?.response?.status || "gagal",
                     detail: e?.response?.data?.detail || e?.message });
    } finally { setRekonBusy(false); }
  };
  const _rp = (n) => "Rp " + new Intl.NumberFormat("id-ID").format(Number(n || 0));
  const _wColor = (w) => w === "would_create" ? "#3fb950" : (w === "supplier_not_found" || w === "error") ? "#f85149" : "#f0a742";
  // Tarik (PROSES): panggil /admin/rekon/pull (READY→simpan→ACK). Ada konfirmasi.
  const [menempel, setMenempel] = useState(null);   // item READY yang supplier lamanya hilang -> modal "Selesaikan"
  const [pullRes, setPullRes] = useState(null);
  const [pullBusy, setPullBusy] = useState(false);
  const runRekonPull = async () => {
    if (!window.confirm(
      "Tarik & PROSES transaksi Rekon dari Felis?\n\n" +
      "• Pembayaran akan TERSIMPAN di supplier (status Belum Dialokasikan).\n" +
      "• Transaksi di-ACK di Felis (keluar dari daftar siap-tarik).\n" +
      "• Aman: idempoten (tidak dobel) & bisa di-Reverse.\n\nLanjut?")) return;
    setPullBusy(true); setPullRes(null);
    try {
      const { data } = await axios.post(`${API}/admin/rekon/pull`, {}, { headers });
      setPullRes(data);
    } catch (e) {
      setPullRes({ ok: false, status: e?.response?.status || "gagal", detail: e?.response?.data?.detail || e?.message });
    } finally { setPullBusy(false); }
  };
  // ── Rekon → Biaya/Beban: transaksi yang BUKAN pembayaran supplier (belum
  // ketemu supplier) bisa diposting jadi Biaya. Entity ikut rekening (PT/CV),
  // nominal & tanggal dari bank. Anti double-post + reversible. ──
  const [biayaOpen, setBiayaOpen] = useState(false);
  const [biayaBusy, setBiayaBusy] = useState(false);
  const [unallocTx, setUnallocTx] = useState([]);
  const [postedTx, setPostedTx] = useState([]);
  const [expCats, setExpCats] = useState([]);
  const [biayaForm, setBiayaForm] = useState({});   // btid -> {kategori, deskripsi}
  const [routeSummary, setRouteSummary] = useState(null);
  const _entLabel = (e) => e === "PT_ALYSSA_AUTO_LOGISTIK" ? "PT Alyssa" : e === "CV_ALYSSA_TRANS_UTAMA" ? "CV Alyssa Trans" : (e || "—");
  const loadBiaya = async () => {
    setBiayaBusy(true);
    try {
      const [u, p, c, s] = await Promise.all([
        axios.get(`${API}/admin/rekon/imports`, { params: { status: "supplier_not_found", limit: 200 }, headers }),
        axios.get(`${API}/admin/rekon/imports`, { params: { status: "posted_expense", limit: 200 }, headers }),
        axios.get(`${API}/admin/expense-categories`, { headers }),
        axios.get(`${API}/admin/rekon/routing-summary`, { headers }),
      ]);
      setUnallocTx(u.data?.items || []); setPostedTx(p.data?.items || []); setExpCats(c.data?.items || []);
      setRouteSummary(s.data?.counts || null);
      setBiayaOpen(true);
    } catch (e) { window.alert("Gagal memuat transaksi: " + (e?.response?.data?.detail || e?.message)); }
    finally { setBiayaBusy(false); }
  };
  const postBiaya = async (btid) => {
    const f = biayaForm[btid] || {};
    if (!f.kategori) { window.alert("Pilih kategori biaya dulu"); return; }
    try {
      await axios.post(`${API}/admin/rekon/imports/${encodeURIComponent(btid)}/to-expense`,
        { kategori: f.kategori, deskripsi: f.deskripsi || "" }, { headers });
      await loadBiaya();
    } catch (e) { window.alert(e?.response?.data?.detail || "Gagal posting biaya"); }
  };
  const reverseBiaya = async (btid) => {
    if (!window.confirm("Batalkan posting Biaya ini?\nExpense akan di-void (audit tetap) & transaksi kembali Unallocated.")) return;
    try {
      await axios.post(`${API}/admin/rekon/imports/${encodeURIComponent(btid)}/to-expense/reverse`, {}, { headers });
      await loadBiaya();
    } catch (e) { window.alert(e?.response?.data?.detail || "Gagal membatalkan"); }
  };
  const [aisRefresh, setAisRefresh] = useState(null);
  const [aisRefreshBusy, setAisRefreshBusy] = useState(false);
  const runAisRefresh = async () => {
    if (!window.confirm("Ambil posisi terbaru semua kapal 'Berlangsung' sekarang?\nIni memakai kuota VesselAPI (sekitar 1–3 panggilan per kapal).")) return;
    setAisRefreshBusy(true); setAisRefresh(null);
    try {
      const { data } = await axios.post(`${API}/admin/ais/refresh-sekarang`, {}, { headers });
      setAisRefresh(data);
    } catch (e) { setAisRefresh({ error: e?.response?.data?.detail || "Gagal memperbarui posisi" }); }
    finally { setAisRefreshBusy(false); }
  };
  const runAisDiag = async () => {
    setAisBusy(true); setAisDiag(null);
    try { const { data } = await axios.get(`${API}/admin/ais/diag`); setAisDiag(data); }
    catch (e) { setAisDiag({ error: e?.response?.status || "gagal", detail: e?.message }); }
    finally { setAisBusy(false); }
  };
  const runAisProbe = async () => {
    setProbeBusy(true); setAisProbe(null);
    try { const { data } = await axios.get(`${API}/admin/ais/probe`); setAisProbe(data); }
    catch (e) { setAisProbe({ error: e?.response?.status || "gagal", detail: e?.message }); }
    finally { setProbeBusy(false); }
  };
  const [aisTrace, setAisTrace] = useState(null);
  const [traceBusy, setTraceBusy] = useState(false);
  const runAisTrace = async () => {
    setTraceBusy(true); setAisTrace(null);
    try { const { data } = await axios.get(`${API}/admin/ais/trace`); setAisTrace(data); }
    catch (e) { setAisTrace({ error: e?.response?.status || "gagal", detail: e?.message }); }
    finally { setTraceBusy(false); }
  };
  return (
    <div style={{ maxWidth: 640 }}>
      <div style={row}>
        <div>
          <div style={{ fontSize: 13.5, fontWeight: 700, color: "#e6edf3" }}>Tampilan</div>
          <div style={{ fontSize: 11.5, color: "#6b7688", marginTop: 3 }}>Ganti antara mode terang dan gelap.</div>
        </div>
        <button onClick={onToggleTheme} style={{ padding: "9px 16px", borderRadius: 9, border: "1px solid #1f2937", background: "#111826", color: "#e6edf3", fontWeight: 700, fontSize: 12.5, cursor: "pointer" }}>
          {dark ? "☀️ Mode Terang" : "🌙 Mode Gelap"}
        </button>
      </div>
      <InvoicePwCard headers={headers} />
      <div style={row}>
        <div>
          <div style={{ fontSize: 13.5, fontWeight: 700, color: "#e6edf3" }}>Perbaiki Foto HEIC</div>
          <div style={{ fontSize: 11.5, color: "#6b7688", marginTop: 3 }}>Konversi foto lama format HEIC (broken image) jadi JPEG.</div>
        </div>
        <button onClick={fixHeicPhotos} disabled={fixingHeic} style={{ padding: "9px 16px", borderRadius: 9, border: "1px solid #1f2937", background: "#111826", color: "#e6edf3", fontWeight: 700, fontSize: 12.5, cursor: "pointer" }}>
          {fixingHeic ? "⏳ Memperbaiki..." : "🩹 Perbaiki Sekarang"}
        </button>
      </div>
      <KelolaTipeKendaraan headers={headers} />
      <div style={row}>
        <div>
          <div style={{ fontSize: 13.5, fontWeight: 700, color: "#e6edf3" }}>Akun</div>
          <div style={{ fontSize: 11.5, color: "#6b7688", marginTop: 3 }}>Keluar dari sesi admin ini.</div>
        </div>
        <button onClick={onLogout} style={{ padding: "9px 16px", borderRadius: 9, border: "1px solid #7a2020", background: "none", color: "#f85149", fontWeight: 700, fontSize: 12.5, cursor: "pointer" }}>
          🚪 Keluar
        </button>
      </div>

      <div style={{ ...row, display: "block" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
          <div>
            <div style={{ fontSize: 13.5, fontWeight: 700, color: "#e6edf3" }}>Diagnosa AIS (Tracking Kapal)</div>
            <div style={{ fontSize: 11.5, color: "#6b7688", marginTop: 3 }}>Cek status sumber AIS &amp; cache posisi kapal. Tidak menampilkan API key.</div>
          </div>
          <button onClick={runAisDiag} disabled={aisBusy} style={{ padding: "9px 16px", borderRadius: 9, border: "1px solid #1f6feb", background: "#0d2340", color: "#58a6ff", fontWeight: 700, fontSize: 12.5, cursor: "pointer" }} data-testid="ais-diag-run">
            {aisBusy ? "⏳ Mengecek..." : "🔍 Jalankan Diagnosa"}
          </button>
          <button onClick={runAisRefresh} disabled={aisRefreshBusy} style={{ marginLeft: 8, padding: "9px 16px", borderRadius: 9, border: "1px solid #238636", background: "#0f2a17", color: "#3fb950", fontWeight: 700, fontSize: 12.5, cursor: "pointer" }} data-testid="ais-refresh-now">
            {aisRefreshBusy ? "⏳ Mengambil posisi..." : "🔄 Perbarui Posisi Kapal Sekarang"}
          </button>
        </div>
        {aisRefresh && (
          <div style={{ marginTop: 10, fontSize: 12, lineHeight: 1.7 }} data-testid="ais-refresh-result">
            {aisRefresh.error ? <div style={{ color: "#f85149" }}>{String(aisRefresh.error)}</div> : (<>
              <div style={{ color: "#8b949e" }}>{aisRefresh.kapal_aktif} kapal 'Berlangsung' ditemukan{aisRefresh.kuota_habis_menit > 0 ? ` · kuota VesselAPI habis (ditahan ${aisRefresh.kuota_habis_menit} menit)` : ""}</div>
              {(aisRefresh.hasil || []).map((r, i) => (
                <div key={i} style={{ color: r.ok ? "#3fb950" : "#f0a742" }}>
                  {r.ok ? "✅" : "⚠️"} {r.kapal || r.ident} — {r.ok ? `posisi segar (${r.freshness})` : (r.catatan || "tidak berhasil")}
                </div>
              ))}
            </>)}
          </div>
        )}
        {aisDiag && (
          <div style={{ marginTop: 12 }}>
            {aisDiag.error ? (
              <div style={{ fontSize: 12, color: "#f85149" }}>Gagal memanggil diagnosa: {String(aisDiag.error)} {aisDiag.detail ? `(${aisDiag.detail})` : ""}</div>
            ) : (
              <div style={{ fontSize: 12.5, color: "#c9d1d9", lineHeight: 1.9 }}>
                <div>aisstream (gratis) terpasang: <b style={{ color: aisDiag.configured ? "#3fb950" : "#f85149" }}>{aisDiag.configured ? "YA" : "TIDAK"}</b></div>
                <div>Worker aisstream jalan: <b style={{ color: aisDiag.worker_running ? "#3fb950" : "#f0a742" }}>{aisDiag.worker_running ? "YA" : "TIDAK"}</b></div>
                <div>VesselAPI (berbayar) terpasang: <b style={{ color: aisDiag.vesselapi_configured ? "#3fb950" : "#f0a742" }}>{aisDiag.vesselapi_configured ? "YA" : "TIDAK"}</b>{aisDiag.vesselapi_configured ? <span style={{ color: "#8b949e" }}> · satelit: {aisDiag.vesselapi_sat ? `aktif (jendela posisi ${aisDiag.vesselapi_sat_lookback_min != null ? Math.round(aisDiag.vesselapi_sat_lookback_min / 6) / 10 : "?"} jam)` : "nonaktif"}</span> : null}</div>
                {aisDiag.vesselapi_kuota_habis_menit > 0 && (
                  <div style={{ color: "#f85149", fontWeight: 700 }}>⚠ Kuota bulanan VesselAPI HABIS — panggilan ke VesselAPI ditahan {aisDiag.vesselapi_kuota_habis_menit} menit lagi (tidak memakan kuota). Posisi kapal hanya dari sumber gratis sampai kuota pulih / paket dinaikkan.</div>
                )}
                <div>Cek otomatis berkala (kapal "Berlangsung" tanpa posisi): <b style={{ color: aisDiag.auto_refresh_running ? "#3fb950" : "#f0a742" }}>{aisDiag.auto_refresh_running ? "AKTIF" : "TIDAK AKTIF"}</b></div>
                <div>VesselFinder (berbayar) terpasang: <b style={{ color: aisDiag.vesselfinder_configured ? "#3fb950" : "#f0a742" }}>{aisDiag.vesselfinder_configured ? "YA" : "TIDAK"}</b>{aisDiag.vesselfinder_configured ? <span style={{ color: "#8b949e" }}> · satelit: {aisDiag.vesselfinder_sat ? "aktif" : "nonaktif (hemat kredit)"}</span> : null}</div>
                <div>MMSI dipantau: <b>{aisDiag.watched_mmsi_count}</b> {aisDiag.watched_sample?.length ? `(${aisDiag.watched_sample.join(", ")})` : ""}</div>
                <div>Kapal di cache: <b>{aisDiag.cache_count}</b></div>
                {aisDiag.cache_sample?.length ? (
                  <div style={{ marginTop: 4 }}>
                    {aisDiag.cache_sample.map((c, i) => (
                      <div key={i} style={{ fontSize: 11.5, color: "#8b949e" }}>• {c.ship_name || "?"} · MMSI {c.mmsi} · {c.freshness}</div>
                    ))}
                  </div>
                ) : null}
              </div>
            )}
          </div>
        )}
        <div style={{ marginTop: 12, borderTop: "1px solid #1a2130", paddingTop: 12 }}>
          <button onClick={runAisProbe} disabled={probeBusy} style={{ padding: "8px 14px", borderRadius: 9, border: "1px solid #2ea043", background: "#0d2a17", color: "#3fb950", fontWeight: 700, fontSize: 12, cursor: "pointer" }} data-testid="ais-probe-run">
            {probeBusy ? "⏳ Menguji..." : "🔬 Tes VesselAPI (kapal pertama)"}
          </button>
          {aisProbe && (
            <pre style={{ marginTop: 10, fontSize: 10.5, color: "#c9d1d9", background: "#0a0e16", border: "1px solid #1a2130", borderRadius: 8, padding: 10, maxHeight: 320, overflow: "auto", whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
{JSON.stringify(aisProbe, null, 2)}
            </pre>
          )}
        </div>

        {/* TRACE per kapal: Route Leg → watchlist → cache → provider (1 klik) */}
        <div style={{ marginTop: 12, borderTop: "1px solid #1a2130", paddingTop: 12 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
            <div style={{ fontSize: 12, color: "#8b949e" }}>Trace per kapal: MMSI/IMO dari leg · dipantau? · ada posisi? · status provider.</div>
            <button onClick={runAisTrace} disabled={traceBusy} style={{ padding: "8px 14px", borderRadius: 9, border: "1px solid #6e40c9", background: "#1a1033", color: "#b392f0", fontWeight: 700, fontSize: 12, cursor: "pointer" }} data-testid="ais-trace-run">
              {traceBusy ? "⏳ Trace..." : "🧭 Trace per Kapal"}
            </button>
          </div>
          {aisTrace && (aisTrace.error ? (
            <div style={{ marginTop: 10, fontSize: 12, color: "#f85149" }}>Gagal: {String(aisTrace.error)} {aisTrace.detail ? `(${aisTrace.detail})` : ""}</div>
          ) : (
            <div style={{ marginTop: 10 }}>
              <div style={{ fontSize: 11, color: "#8b949e", marginBottom: 8 }}>{aisTrace.ship_count} kapal dari Route Leg · {aisTrace.watched_count} dipantau · {aisTrace.probed || 0} di-tes provider</div>
              {(aisTrace.ships || []).map((s, i) => {
                const posColor = s.cache_has_position ? "#3fb950" : "#f0a742";
                const kindColor = s.leg_kind === "active" ? "#EF9F27" : s.leg_kind === "done" ? "#56d364" : "#8b949e";
                return (
                  <div key={i} style={{ border: "1px solid #1f2937", borderRadius: 10, padding: 10, marginBottom: 8, background: "#0b0f17" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                      <div style={{ fontSize: 12.5, fontWeight: 700, color: "#e6edf3" }}>{s.kapal || "(tanpa nama)"}</div>
                      <span style={{ fontSize: 10.5, fontWeight: 700, color: kindColor }}>{s.leg_status || s.leg_kind}</span>
                    </div>
                    <div style={{ fontSize: 11, color: "#8b949e", marginTop: 3, lineHeight: 1.7 }}>
                      <div>MMSI: <b style={{ color: s.mmsi ? "#c9d1d9" : "#f85149" }}>{s.mmsi || "— kosong —"}</b> · IMO: <b style={{ color: "#c9d1d9" }}>{s.imo || "—"}</b></div>
                      <div>Dipantau worker: <b style={{ color: s.watched ? "#3fb950" : "#f85149" }}>{s.watched ? "YA" : "TIDAK"}</b> · Ada posisi (cache): <b style={{ color: posColor }}>{s.cache_has_position ? `YA (${s.freshness})` : "TIDAK"}</b></div>
                      {s.provider && s.provider.length ? (
                        <div>Provider: {s.provider.map((p, j) => (
                          <span key={j} style={{ marginRight: 8, color: p.has_position ? "#3fb950" : "#f0a742" }}>
                            {p.error ? `${p.mode ? p.mode + " · " : ""}error` : `${p.mode ? p.mode + " · " : ""}${p.idtype} → HTTP ${p.status}${p.has_position ? " (ada posisi)" : " (kosong)"}${p.ditahan ? " · ditahan aplikasi (kuota habis)" : ""}`}
                          </span>
                        ))}{s.provider_shared ? <span style={{ color: "#6b7681" }}> · (kapal sama dgn baris di atas — dites sekali)</span> : null}</div>
                      ) : (s.cache_has_position ? null : <div style={{ color: "#6b7681" }}>Provider: (tidak di-tes)</div>)}
                      <div style={{ color: "#6b7681" }}>trip: {s.trip_id || "—"}</div>
                    </div>
                  </div>
                );
              })}
              {(aisTrace.ships || []).length === 0 && <div style={{ fontSize: 12, color: "#6b7681" }}>Belum ada leg kapal ber-MMSI/IMO.</div>}
            </div>
          ))}
        </div>
        <AisArmadaPanel apiBase={API} headers={headers} />
      </div>

      {/* Preview Rekon — READ-ONLY (uji baca 1 transaksi READY dari Felis) */}
      <div style={{ ...row, display: "block" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
          <div>
            <div style={{ fontSize: 13.5, fontWeight: 700, color: "#e6edf3" }}>Preview Rekon (uji baca) 🔒</div>
            <div style={{ fontSize: 11.5, color: "#6b7688", marginTop: 3 }}>Baca 1 transaksi READY dari Felis & lihat yang AKAN diproses. TIDAK menyimpan, TIDAK ACK, TIDAK ubah data. Token tidak ditampilkan.</div>
          </div>
          <button onClick={runRekonPreview} disabled={rekonBusy} style={{ padding: "9px 16px", borderRadius: 9, border: "1px solid #1f6feb", background: "#0d2340", color: "#58a6ff", fontWeight: 700, fontSize: 12.5, cursor: "pointer" }} data-testid="rekon-preview-run">
            {rekonBusy ? "⏳ Membaca..." : "🔍 Preview (uji baca)"}
          </button>
        </div>
        {rekonPrev && (
          <div style={{ marginTop: 12 }}>
            {rekonPrev.ok === false ? (
              <div style={{ fontSize: 12, color: "#f85149" }}>
                {rekonPrev.status === "not_configured"
                  ? "Belum tersambung: FELIS_BASE_URL / FELIS_TOKEN belum terbaca di server (cek ENV Railway & restart)."
                  : <>Gagal: {String(rekonPrev.status)} {rekonPrev.detail ? `— ${rekonPrev.detail}` : ""}</>}
              </div>
            ) : (
              <div style={{ fontSize: 12.5, color: "#c9d1d9", lineHeight: 1.8 }}>
                <div style={{ color: "#3fb950", marginBottom: 6 }}>✓ Tersambung ke Felis (READ-ONLY, tidak ada data yang diubah).</div>
                <div style={{ color: "#8b949e" }}>batch: {rekonPrev.batch || "-"} · siap ditarik: <b>{rekonPrev.jumlah ?? 0}</b></div>
                {(rekonPrev.preview || []).length === 0 ? (
                  <div style={{ marginTop: 6, color: "#8b949e" }}>Tidak ada transaksi READY saat ini.</div>
                ) : (rekonPrev.preview || []).map((p, i) => (
                  <div key={i} style={{ marginTop: 8, padding: 10, background: "#0a0e16", border: "1px solid #1a2130", borderRadius: 8 }}>
                    <div style={{ fontWeight: 800, color: _wColor(p.would_status) }}>
                      {p.would_status === "would_create" ? "AKAN DISIMPAN (Unallocated)"
                        : p.would_status === "supplier_not_found" ? "SUPPLIER TIDAK DITEMUKAN — jangan proses"
                        : p.would_status === "already_processed" ? "SUDAH PERNAH (tidak akan dobel)"
                        : p.would_status === "reversed" ? "SUDAH DIBATALKAN"
                        : "TIDAK VALID"}
                      {p.note ? <span style={{ color: "#6b7688", fontWeight: 500 }}> · {p.note}</span> : null}
                    </div>
                    <div style={{ marginTop: 4 }}>supplier_id: <b>{p.supplier_id || "-"}</b> {p.supplier_found
                      ? <span style={{ color: "#3fb950" }}>✓ {p.supplier_nama_master}</span>
                      : <span style={{ color: "#f85149" }}>✗ tidak ada di master</span>}</div>
                    <div>entitas: <b>{p.source_entity || "-"}</b> · tanggal: {p.tanggal || "-"}</div>
                    <div>nominal: <b>{_rp(p.nominal)}</b></div>
                    <div style={{ color: "#8b949e" }}>nama bank (audit): {p.supplier_name || "-"} · penerima(raw): {p.beneficiary_name_raw || "-"}</div>
                    <div style={{ color: "#8b949e" }}>deskripsi: {p.deskripsi_bank || "-"}</div>
                    <div style={{ color: "#8b949e" }}>alokasi: {Array.isArray(p.alokasi) ? p.alokasi.length : 0} catatan</div>
                    <div style={{ fontSize: 11, color: "#6b7688", marginTop: 4 }}>id: {p.bank_transaction_id}</div>
                    {p.would_status === "supplier_not_found" && (
                      <button onClick={() => setMenempel(p)} data-testid={`rekon-menempel-buka-${p.bank_transaction_id}`}
                        style={{ marginTop: 8, padding: "7px 12px", borderRadius: 8, border: "1px solid #1f6feb", background: "#0b1d3a", color: "#58a6ff", fontWeight: 700, fontSize: 12, cursor: "pointer" }}>
                        🔗 Selesaikan: alihkan ke supplier yang benar
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
        {menempel && <RekonMenempel api={API} headers={headers} item={menempel} onClose={() => setMenempel(null)} onDone={runRekonPreview} />}
        {/* ── Tarik (PROSES) — simpan pembayaran + ACK ke Felis ── */}
        <div style={{ marginTop: 12, borderTop: "1px solid #1a2130", paddingTop: 12 }}>
          <button onClick={runRekonPull} disabled={pullBusy} style={{ padding: "9px 16px", borderRadius: 9, border: "1px solid #2ea043", background: "#0d2a17", color: "#3fb950", fontWeight: 700, fontSize: 12.5, cursor: "pointer" }} data-testid="rekon-pull-run">
            {pullBusy ? "⏳ Memproses..." : "⬇️ Tarik Rekon (proses)"}
          </button>
          <div style={{ fontSize: 10.5, color: "#6b7681", marginTop: 6 }}>Menyimpan pembayaran (Belum Dialokasikan) + ACK ke Felis. Alokasikan ke PO lewat Supplier → Riwayat.</div>
          {pullRes && (
            <div style={{ marginTop: 10 }}>
              {pullRes.ok === false ? (
                <div style={{ fontSize: 12, color: "#f85149" }}>
                  {pullRes.status === "not_configured"
                    ? "Belum tersambung: FELIS_BASE_URL / FELIS_TOKEN belum terbaca (cek ENV Railway)."
                    : <>Gagal: {String(pullRes.status)} {pullRes.detail ? `— ${pullRes.detail}` : ""}</>}
                </div>
              ) : (
                <div style={{ fontSize: 12.5, color: "#c9d1d9", lineHeight: 1.8 }}>
                  <div style={{ color: "#3fb950", fontWeight: 700 }}>✓ Selesai diproses · batch {pullRes.batch || "-"}</div>
                  <div style={{ marginTop: 2 }}>
                    {Object.entries(pullRes.summary || {}).map(([k, v]) => (
                      <span key={k} style={{ marginRight: 10 }}>
                        {k === "created" ? "✅ baru disimpan" : k === "already_processed" ? "↩︎ sudah ada" : k === "supplier_not_found" ? "⚠️ supplier tak ada" : k === "error" ? "❌ error" : k}: <b>{v}</b>
                      </span>
                    ))}
                  </div>
                  <div>di-ACK ke Felis: <b>{pullRes.acked ?? 0}</b> transaksi</div>
                  {pullRes.warning && <div style={{ color: "#f0a742", marginTop: 4 }}>⚠️ {pullRes.warning}</div>}
                  {(pullRes.summary?.created > 0) && (
                    <div style={{ color: "#8b949e", marginTop: 6 }}>→ Pembayaran <b style={{ color: "#3fb950" }}>otomatis dialokasikan</b> ke tagihan (lunas). Cek di <b style={{ color: "#e6edf3" }}>Supplier → (nama)</b>. Perlu koreksi? Tab <b style={{ color: "#e6edf3" }}>Riwayat</b> → <b>Alokasikan</b> (edit) / <b>Reverse</b> (batal).</div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* ── Rekon → Biaya / Beban (transaksi bank yang BUKAN pembayaran supplier) ── */}
      <div style={{ padding: "16px 18px", borderRadius: 12, background: "#0e1420", border: "1px solid #1a2130", marginBottom: 12 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
          <div>
            <div style={{ fontSize: 13.5, fontWeight: 700, color: "#e6edf3" }}>Rekon → Biaya / Beban 🧾</div>
            <div style={{ fontSize: 11, color: "#6b7681", marginTop: 2 }}>Transaksi bank yang belum ketemu supplier bisa diposting jadi Biaya (bukan HPP). Entity ikut rekening (PT/CV), nominal &amp; tanggal dari bank — tinggal pilih kategori.</div>
          </div>
          <button onClick={loadBiaya} disabled={biayaBusy} style={{ padding: "9px 16px", borderRadius: 9, border: "1px solid #6e40c9", background: "#1a1033", color: "#b392f0", fontWeight: 700, fontSize: 12.5, cursor: "pointer", flexShrink: 0 }} data-testid="rekon-biaya-load">
            {biayaBusy ? "⏳ Memuat..." : "🔎 Muat Transaksi"}
          </button>
        </div>

        {biayaOpen && (
          <div style={{ marginTop: 12 }}>
            {routeSummary && (
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap", fontSize: 11.5, color: "#8b949e", marginBottom: 10 }}>
                <span>Routing: </span>
                <span style={{ color: "#3fb950" }}>Supplier <b>{routeSummary.supplier || 0}</b></span>
                <span style={{ color: "#b392f0" }}>Biaya <b>{routeSummary.biaya || 0}</b></span>
                <span style={{ color: "#f0a742" }}>Unallocated <b>{routeSummary.unallocated || 0}</b></span>
                <span style={{ color: "#6b7681" }}>Reversed <b>{routeSummary.reversed || 0}</b></span>
              </div>
            )}
            {/* Belum ditentukan → bisa dirute jadi Biaya */}
            <div style={{ fontSize: 11, fontWeight: 700, color: "#8b949e", textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 6 }}>Unallocated ({unallocTx.length}) — belum jadi Supplier/Biaya</div>
            {unallocTx.length === 0 ? (
              <div style={{ fontSize: 12, color: "#6b7681", marginBottom: 10 }}>Tidak ada transaksi menunggu. 👍</div>
            ) : unallocTx.map((t) => {
              const f = biayaForm[t.bank_transaction_id] || {};
              const amt = t.nominal != null ? t.nominal : (t.raw_payload && t.raw_payload.nominal);
              return (
                <div key={t.bank_transaction_id} style={{ border: "1px solid #1f2937", borderRadius: 10, padding: 10, marginBottom: 8, background: "#0b0f17" }}>
                  <div style={{ fontSize: 12.5, color: "#c9d1d9" }}>
                    <b>{_rp(amt)}</b> · {_entLabel(t.source_entity)} · {t.tanggal || "-"}
                  </div>
                  <div style={{ fontSize: 11, color: "#8b949e", marginTop: 2 }}>{t.deskripsi_bank || "(tanpa deskripsi)"} <span style={{ color: "#6b7681" }}>· id: {t.bank_transaction_id}</span></div>
                  <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
                    <select value={f.kategori || ""} onChange={(e) => setBiayaForm((s) => ({ ...s, [t.bank_transaction_id]: { ...f, kategori: e.target.value } }))}
                      style={{ flex: "1 1 160px", padding: "7px 10px", borderRadius: 8, border: "1px solid #1f2937", background: "#0e1420", color: "#e6edf3", fontSize: 12 }} data-testid="rekon-biaya-kat">
                      <option value="">— pilih kategori —</option>
                      {expCats.map((c) => <option key={c.id} value={c.nama}>{c.nama}</option>)}
                    </select>
                    <input value={f.deskripsi || ""} onChange={(e) => setBiayaForm((s) => ({ ...s, [t.bank_transaction_id]: { ...f, deskripsi: e.target.value } }))}
                      placeholder="keterangan (opsional)" style={{ flex: "2 1 180px", padding: "7px 10px", borderRadius: 8, border: "1px solid #1f2937", background: "#0e1420", color: "#e6edf3", fontSize: 12 }} />
                    <button onClick={() => postBiaya(t.bank_transaction_id)} style={{ padding: "7px 14px", borderRadius: 8, border: "1px solid #2ea043", background: "#0d2a17", color: "#3fb950", fontWeight: 700, fontSize: 12, cursor: "pointer", flexShrink: 0 }} data-testid="rekon-biaya-post">
                      Posting → Biaya
                    </button>
                  </div>
                </div>
              );
            })}

            {/* Sudah diposting jadi Biaya → reversible */}
            {postedTx.length > 0 && (
              <>
                <div style={{ fontSize: 11, fontWeight: 700, color: "#8b949e", textTransform: "uppercase", letterSpacing: 0.5, margin: "12px 0 6px" }}>Sudah jadi Biaya ({postedTx.length})</div>
                {postedTx.map((t) => (
                  <div key={t.bank_transaction_id} style={{ border: "1px solid #1f2937", borderRadius: 10, padding: 10, marginBottom: 8, background: "#0b0f17", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
                    <div style={{ fontSize: 12.5, color: "#c9d1d9" }}>
                      🧾 <b>{_rp(t.nominal != null ? t.nominal : (t.raw_payload && t.raw_payload.nominal))}</b> · {_entLabel(t.source_entity)} · {t.tanggal || "-"}
                      <span style={{ color: "#6b7681", fontSize: 11 }}> · id: {t.bank_transaction_id}</span>
                    </div>
                    <button onClick={() => reverseBiaya(t.bank_transaction_id)} style={{ padding: "6px 12px", borderRadius: 8, border: "1px solid #6e3030", background: "#2a1010", color: "#f0a0a0", fontWeight: 700, fontSize: 11.5, cursor: "pointer", flexShrink: 0 }} data-testid="rekon-biaya-reverse">
                      Batalkan (→ Unallocated)
                    </button>
                  </div>
                ))}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/* ════════════════════════════════════════
   COMING SOON PLACEHOLDER
════════════════════════════════════════ */
function ComingSoon({ icon, title, note }) {
  return (
    <div style={{ textAlign: "center", padding: "70px 20px", color: "#6b7688" }}>
      <div style={{ fontSize: 42, marginBottom: 14 }}>{icon}</div>
      <div style={{ fontSize: 16, fontWeight: 800, color: "#e6edf3", marginBottom: 8 }}>{title}</div>
      <div style={{ fontSize: 12.5, maxWidth: 420, margin: "0 auto", lineHeight: 1.6 }}>{note}</div>
    </div>
  );
}

/* ════════════════════════════════════════
   ORDER CARD
════════════════════════════════════════ */
// Dokumen di album bisa berupa PDF (hasil scan A4): tampilkan sebagai kotak yang membuka PDF, bukan <img> rusak.
const isPdfUrl = (u) => /\.pdf(\?|#|$)/i.test(u || "");
const ALBUM_STAGES = [
  { key: "asal", label: "Asal", icon: "📍" },
  { key: "kapal", label: "Di Kapal", icon: "⚓" },
  { key: "tujuan", label: "Tujuan", icon: "🏁" },
  { key: "dokumen", label: "Dokumen", icon: "📄" },
];

/* ── Duplikat PO → biaya Vendor/Supplier (mirip "Duplikat transaksi" Mekari) ──
   Ambil unit & rute dari PO, pilih vendor (tersimpan / baru), isi harga vendor
   manual, simpan jadi supplier job. Reuse endpoint supplier yang sudah ada. */
function DuplicateVendorModal({ order, headers, onClose }) {
  const units = (Array.isArray(order.units) && order.units.length)
    ? order.units
    : [{ unit_id: "legacy", vehicle_type: order.vehicle_type, tipe_model: order.tipe_model, nopol: order.nopol, no_rangka: order.no_rangka }];
  const rute = `${order.asal_kota || "—"} → ${order.tujuan_kota || "—"}`;
  const rpID = (n) => "Rp " + (Number(n) || 0).toLocaleString("id-ID");

  const [supQ, setSupQ] = useState("");
  const [supList, setSupList] = useState([]);
  const [supSel, setSupSel] = useState(null);   // {id, nama} tersimpan, atau {id:null, nama} baru
  const [rows, setRows] = useState(() => units.map((u, i) => ({
    key: u.unit_id || u.nopol || i,
    checked: true,
    vehicle_type: `${u.vehicle_type || ""}${u.tipe_model ? " " + u.tipe_model : ""}`.trim(),
    nopol: (u.nopol || "").toUpperCase(),
    no_rangka: (u.no_rangka || "").toUpperCase(),
    harga: "",
    asal: order.asal_kota || "",       // default dari PO, bisa diedit
    tujuan: order.tujuan_kota || "",   // default dari PO, bisa diedit
    catatan: "",
  })));
  const [noInv, setNoInv] = useState("");     // No. invoice dari supplier (berlaku utk semua unit di batch ini)
  const [tglInv, setTglInv] = useState("");     // Tgl invoice supplier (YYYY-MM-DD), kosong = hari ini
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);
  const [supProjects, setSupProjects] = useState([]);   // projek existing vendor terpilih
  const [projMode, setProjMode] = useState("new");      // "new" = projek baru, atau id projek existing
  const [groupName, setGroupName] = useState("");        // nama projek baru (opsional)

  useEffect(() => {
    let alive = true;
    const t = setTimeout(async () => {
      try {
        const r = await axios.get(`${API}/admin/suppliers`, { params: supQ.trim() ? { q: supQ.trim() } : {}, headers });
        if (alive) setSupList(r.data?.items || []);
      } catch { if (alive) setSupList([]); }
    }, 300);
    return () => { alive = false; clearTimeout(t); };
  }, [supQ]); // eslint-disable-line

  // Saat vendor terpilih (yg sudah tersimpan), tarik daftar projek-nya biar bisa dipilih.
  useEffect(() => {
    let alive = true;
    setSupProjects([]); setProjMode("new"); setGroupName("");
    if (supSel && supSel.id) {
      (async () => {
        try {
          const r = await axios.get(`${API}/admin/suppliers/${supSel.id}`, { headers });
          if (alive) setSupProjects((r.data?.projects || []).filter((p) => p.status !== "closed"));
        } catch { if (alive) setSupProjects([]); }
      })();
    }
  }, [supSel]); // eslint-disable-line

  // Nomor projek otomatis untuk default nama grup baru (Projek N).
  const autoProjName = `Projek ${(supProjects.length || 0) + 1}`;

  const setRow = (key, patch) => setRows((rs) => rs.map((r) => r.key === key ? { ...r, ...patch } : r));
  // Unit tambahan di luar PO (mis. 1 invoice supplier memuat lebih banyak unit dari PO ini).
  const addManualRow = () => setRows((rs) => [...rs, {
    key: `m${Date.now()}${rs.length}`, manual: true, checked: true, vehicle_type: "", nopol: "", no_rangka: "",
    harga: "", asal: order.asal_kota || "", tujuan: order.tujuan_kota || "", catatan: "",
  }]);
  const delRow = (key) => setRows((rs) => rs.filter((r) => r.key !== key));
  const hargaNum = (s) => parseInt(String(s || "").replace(/[^0-9]/g, ""), 10) || 0;
  const checkedRows = rows.filter((r) => r.checked && hargaNum(r.harga) > 0);
  const canSave = !!(supSel && (supSel.id || supSel.nama)) && checkedRows.length > 0 && !saving;

  const doSave = async () => {
    setSaving(true);
    try {
      let sid = supSel.id;
      if (!sid) {
        const r = await axios.post(`${API}/admin/suppliers`, { nama: supSel.nama, jenis: "", no_hp: "", catatan: "" }, { headers });
        sid = r.data?.id;
      }
      if (!sid) throw new Error("supplier");
      // Pilih projek: kalau "new" bikin projek baru (nomor otomatis / nama isian),
      // kalau pilih projek existing pakai id-nya langsung. Biar nggak campur.
      let projectId = null;
      if (projMode === "new") {
        const wanted = groupName.trim() || autoProjName;
        // Kalau nama projek baru SAMA dgn projek existing (case-insensitive) -> pakai
        // yang lama, jangan bikin projek dobel bernama sama (unit jadi ngumpul).
        const existing = supProjects.find((p) => (p.nama || "").trim().toLowerCase() === wanted.toLowerCase());
        if (existing) {
          projectId = existing.id;
        } else {
          const pr = await axios.post(`${API}/admin/suppliers/${sid}/projects`, { nama: wanted }, { headers });
          projectId = pr.data?.id || null;
        }
      } else {
        projectId = projMode;
      }
      for (const r of checkedRows) {
        await axios.post(`${API}/admin/suppliers/${sid}/jobs`, {
          vehicle_type: r.vehicle_type || "Kendaraan",
          nopol: r.nopol, no_rangka: r.no_rangka,
          asal_kota: (r.asal || "").trim(), tujuan_kota: (r.tujuan || "").trim(),
          total_harga: hargaNum(r.harga),
          catatan: (r.catatan || "").trim() || `Duplikat dari ${order.order_id}`, tanggal: /^\d{4}-\d{2}-\d{2}$/.test(tglInv) ? tglInv : "",
          project_id: projectId || undefined,
          no_invoice_supplier: noInv.trim(),
          tag: noInv.trim() ? `Invoice ${noInv.trim()}` : "",
          // Referensi order/customer dibawa otomatis (ledger tetap terpisah dari Invoice Customer).
          // Unit tambahan di luar PO tidak ditautkan ke order.
          order_id: r.manual ? undefined : (order.order_id || undefined),
          customer_ref: order.customer_nama || "",
        }, { headers });
      }
      setDone(true);
    } catch (e) {
      alert(e?.response?.data?.detail || "Gagal duplikat ke vendor");
    } finally { setSaving(false); }
  };

  return createPortal((
    <div className="adm-vars">
    <div className="adm-modal-bg" onClick={onClose} data-testid={`adm-dupvendor-modal-${order.order_id}`}>
      <div className="adm-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 620 }}>
        <div className="adm-modal-head">
          <div>
            <div className="adm-modal-title">🏢 Duplikat ke Vendor</div>
            <div className="adm-modal-sub">{order.order_id} · {rute}</div>
          </div>
          <button className="adm-modal-close" onClick={onClose} aria-label="Tutup">✕</button>
        </div>
        <div className="adm-modal-body">
          {done ? (
            <div style={{ textAlign: "center", padding: "20px 0" }}>
              <div style={{ fontSize: 40 }}>✅</div>
              <div style={{ fontWeight: 800, fontSize: 16, margin: "8px 0" }}>Tersimpan ke vendor {supSel.nama}</div>
              <div style={{ fontSize: 13, color: "var(--text-mute)", marginBottom: 16 }}>{checkedRows.length} unit masuk jadi biaya vendor. Cek di menu Supplier / Pembayaran Vendor.</div>
              <button className="adm-btn adm-btn-gold" onClick={onClose}>Selesai</button>
            </div>
          ) : (
            <>
              <div style={{ marginBottom: 14 }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: "var(--text-mute)", marginBottom: 6, textTransform: "uppercase" }}>Vendor / Supplier</div>
                {supSel ? (
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, background: "#12233a", border: "1px solid #1f6feb", borderRadius: 8, padding: "10px 12px" }}>
                    <span style={{ fontWeight: 700 }}>🏢 {supSel.nama}{!supSel.id && <span style={{ color: "#e6b450", fontSize: 12 }}> (baru)</span>}</span>
                    <button className="adm-btn adm-btn-ghost adm-btn-xs" onClick={() => setSupSel(null)}>Ganti</button>
                  </div>
                ) : (
                  <>
                    <input className="adm-input" style={{ width: "100%" }} placeholder="Ketik nama vendor untuk cari / buat baru…" value={supQ} onChange={(e) => setSupQ(e.target.value)} data-testid="adm-dupvendor-search" />
                    {supList.length > 0 && (
                      <div style={{ border: "1px solid #21262d", borderRadius: 8, marginTop: 6, maxHeight: 160, overflowY: "auto" }}>
                        {supList.map((s) => (
                          <button key={s.id} style={{ display: "block", width: "100%", textAlign: "left", padding: "9px 12px", background: "none", border: "none", borderBottom: "1px solid #21262d", color: "#e6edf3", cursor: "pointer" }}
                            onClick={() => setSupSel({ id: s.id, nama: s.nama })}>
                            🏢 {s.nama} <span style={{ color: "#8b949e", fontSize: 12 }}>· sisa {rpID(s.grand_sisa)}</span>
                          </button>
                        ))}
                      </div>
                    )}
                    {supQ.trim() && (
                      <button className="adm-btn adm-btn-gold adm-btn-xs" style={{ marginTop: 8 }} onClick={() => setSupSel({ id: null, nama: supQ.trim() })}>+ Buat vendor baru "{supQ.trim()}"</button>
                    )}
                  </>
                )}
              </div>

              {/* Grup/Projek — biar job baru nggak campur sama pembelian lama vendor.
                  Vendor baru / belum punya projek → langsung projek baru (otomatis).
                  Vendor lama → bisa pilih projek existing dari dropdown, atau bikin baru. */}
              <div style={{ border: "1px solid #21262d", borderRadius: 10, padding: "10px 12px", margin: "4px 0 14px" }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: "var(--text-mute)", marginBottom: 8, textTransform: "uppercase" }}>Masuk ke Grup / Projek</div>
                {supProjects.length > 0 && (
                  <select className="adm-input" style={{ width: "100%", marginBottom: 8 }} value={projMode} onChange={(e) => setProjMode(e.target.value)} data-testid="adm-dupvendor-projsel">
                    <option value="new">➕ Buat projek baru (otomatis: {autoProjName})</option>
                    {supProjects.map((p) => (
                      <option key={p.id} value={p.id}>📁 {p.nama}{p.status === "closed" ? " (tutup)" : ""}</option>
                    ))}
                  </select>
                )}
                {projMode === "new" ? (
                  <>
                    <input className="adm-input" style={{ width: "100%" }} placeholder={`Nama projek (opsional) — default: ${autoProjName}`} value={groupName} onChange={(e) => setGroupName(e.target.value)} data-testid="adm-dupvendor-groupname" />
                    <div style={{ fontSize: 11.5, color: "var(--text-mute)", marginTop: 6 }}>Unit batch ini masuk ke projek baru, terpisah dari pembelian lama vendor.</div>
                  </>
                ) : (
                  <div style={{ fontSize: 11.5, color: "var(--text-mute)" }}>Unit batch ini digabung ke projek <b>{supProjects.find((p) => p.id === projMode)?.nama || "terpilih"}</b>.</div>
                )}
              </div>

              <div style={{ border: "1px solid #21262d", borderRadius: 10, padding: "10px 12px", margin: "0 0 14px" }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: "var(--text-mute)", marginBottom: 8, textTransform: "uppercase" }}>Invoice Supplier <span style={{ textTransform: "none", fontWeight: 400 }}>(opsional)</span></div>
                <div style={{ display: "grid", gridTemplateColumns: "1.4fr 1fr", gap: 8 }}>
                  <input className="adm-input" placeholder="No. invoice supplier" value={noInv} onChange={(e) => setNoInv(e.target.value)} data-testid="adm-dupvendor-noinv" />
                  <input className="adm-input" type="date" value={tglInv} onChange={(e) => setTglInv(e.target.value)} data-testid="adm-dupvendor-tglinv" />
                </div>
                <div style={{ fontSize: 11.5, color: "var(--text-mute)", marginTop: 6 }}>Semua unit di bawah memakai nomor &amp; tanggal invoice ini. Kalau invoice memuat lebih banyak unit dari PO, tekan “+ Tambah unit” di bawah.</div>
              </div>

              <div style={{ fontSize: 12, fontWeight: 700, color: "var(--text-mute)", marginBottom: 6, textTransform: "uppercase" }}>Unit dari PO ini · isi harga, rute bisa diubah</div>
              {rows.map((r) => (
                <div key={r.key} style={{ padding: "10px 0", borderTop: "1px solid #21262d" }}>
                  <label style={{ display: "flex", alignItems: "center", gap: 10, cursor: "pointer" }}>
                    <input type="checkbox" checked={r.checked} onChange={() => setRow(r.key, { checked: !r.checked })} style={{ width: 16, height: 16, flexShrink: 0 }} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 700, fontSize: 13 }}>{r.manual ? "➕ Unit tambahan" : (r.vehicle_type || "Kendaraan")}{!r.manual && r.nopol ? ` · ${r.nopol}` : ""}</div>
                    </div>
                    {r.manual && <button type="button" className="adm-btn adm-btn-ghost" style={{ padding: "2px 10px", fontSize: 12 }} onClick={(e) => { e.preventDefault(); delRow(r.key); }}>Hapus</button>}
                  </label>
                  {r.checked && (
                    <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 8, marginLeft: 26 }}>
                      {r.manual && (
                        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                          <input className="adm-input" placeholder="Tipe kendaraan" value={r.vehicle_type} onChange={(e) => setRow(r.key, { vehicle_type: e.target.value })} data-testid={`adm-dupvendor-tipe-${r.key}`} />
                          <input className="adm-input" placeholder="No. polisi / No. rangka" value={r.nopol} onChange={(e) => setRow(r.key, { nopol: e.target.value.toUpperCase() })} data-testid={`adm-dupvendor-nopol-${r.key}`} />
                        </div>
                      )}
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                        <input className="adm-input" placeholder="Kota asal" value={r.asal}
                          onChange={(e) => setRow(r.key, { asal: e.target.value })} data-testid={`adm-dupvendor-asal-${r.key}`} />
                        <input className="adm-input" placeholder="Kota tujuan" value={r.tujuan}
                          onChange={(e) => setRow(r.key, { tujuan: e.target.value })} data-testid={`adm-dupvendor-tujuan-${r.key}`} />
                      </div>
                      <input className="adm-input adm-mono" inputMode="numeric" placeholder="Harga vendor (Rp)" value={r.harga}
                        onChange={(e) => setRow(r.key, { harga: e.target.value.replace(/[^0-9]/g, "") })} data-testid={`adm-dupvendor-harga-${r.key}`} />
                      {/* Catatan pindah ke bawah asal-tujuan & harga, full-width, tetap di blok unit ini */}
                      <input className="adm-input" placeholder="Catatan (opsional)" value={r.catatan}
                        onChange={(e) => setRow(r.key, { catatan: e.target.value })} data-testid={`adm-dupvendor-catatan-${r.key}`} />
                    </div>
                  )}
                </div>
              ))}
              <button type="button" className="adm-btn adm-btn-ghost" style={{ width: "100%", marginTop: 8 }} onClick={addManualRow} data-testid="adm-dupvendor-add">+ Tambah unit</button>
            </>
          )}
        </div>
        {!done && (
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, padding: "12px 16px", borderTop: "1px solid #21262d" }}>
            <button className="adm-btn adm-btn-ghost" onClick={onClose}>Batal</button>
            <button className="adm-btn adm-btn-gold" disabled={!canSave} onClick={doSave} data-testid="adm-dupvendor-save">
              {saving ? "Menyimpan…" : `Simpan ${checkedRows.length} unit ke vendor`}
            </button>
          </div>
        )}
      </div>
    </div>
    </div>
  ), document.body);
}

function OrderCard({ order, idx, onConvert, onPatch, onReload = () => {}, onOdoo, onDelete, onOpenLegs, onOpenBonus, headers, kordList = [], vehicleTypes = VEHICLE_TYPE_LIST, cartHas = () => false, onToggleCartUnit = () => {}, onCartSetOrderUnits = () => {}, forceExpand = false }) {
  const [uploadingStage, setUploadingStage] = useState(null); // stage key lagi upload
  const [expanded, setExpanded] = useState(forceExpand);
  // Auto-buka kartu saat filter pelanggan aktif (biar semua unit langsung kelihatan).
  useEffect(() => { setExpanded(forceExpand); }, [forceExpand]);
  const [copiedPo, setCopiedPo] = useState(false);
  const [showInvoice, setShowInvoiceRaw] = useState(false);
  const setShowInvoice = (v) => (v ? gerbangInvoice(() => setShowInvoiceRaw(true)) : setShowInvoiceRaw(false));
  const [showJadwal, setShowJadwal] = useState(false);
  const [showTrip360, setShowTrip360] = useState(false);
  const [showSummary, setShowSummary] = useState(false); // kartu ringkasan siap bagikan
  const [showDupVendor, setShowDupVendor] = useState(false);
  const [showLegSupplier, setShowLegSupplier] = useState(false); // Supplier per Leg & Pembayaran
  const [showSJ, setShowSJ] = useState(false); // modal input harga surat jalan
  const [sjHargaDraft, setSjHargaDraft] = useState("");
  const [sjNoPo, setSjNoPo] = useState(""); // No PO pelanggan (opsional) → tampil di surat jalan
  const [sjPpn, setSjPpn] = useState(true);
  const [sjPph, setSjPph] = useState(true);
  const [sjTaxIncl, setSjTaxIncl] = useState(false); // true = harga SUDAH termasuk PPN 1.1%
  const albumFileRefs = useRef({});

  const units = Array.isArray(order.units) ? order.units : [];
  const u0 = units[0] || {}; // 1 unit = 1 PO: master data kendaraan ada di unit, bukan field atas
  const uSum = order.unit_summary || null;
  const allUnitsSelected = units.length > 0 && units.every((u) => cartHas(u.unit_id));

  const copyPoText = async (e) => {
    e.stopPropagation();
    const model = (order.vehicle_type || "").trim().split(/\s+/).slice(1).join(" ") || order.vehicle_type || "—";
    const rute = `${(order.asal_kota || "").toUpperCase()}-${(order.tujuan_kota || "").toUpperCase()}`;
    const text = [model, order.nopol || "—", order.no_rangka || "—", rute].join(" ");
    const ok = await copyToClipboard(text);
    if (ok) { setCopiedPo(true); setTimeout(() => setCopiedPo(false), 1800); }
  };

  const [scanQ, setScanQ] = useState(null);   // dokumen yang sedang ditinjau di jendela scan
  // Scan Berkas (semua pesanan, tanpa perlu trip): foto -> potong & luruskan otomatis -> masuk ke Berkas pesanan
  const berkasInputRef = useRef(null);
  const [scanBerkas, setScanBerkas] = useState(null);   // { files } sedang ditinjau
  const [kirimBerkasBusy, setKirimBerkasBusy] = useState(false);
  const [bacaPdfBusy, setBacaPdfBusy] = useState(false);
  // Pilihan berkas untuk Scan Berkas: foto langsung ke pratinjau; PDF dipecah per halaman dulu (tiap halaman dipindai seperti foto).
  const pilihBerkasScan = async (fl) => {
    if (!fl.length) return;
    if (!fl.some(adalahPdf)) { setScanBerkas({ files: fl }); return; }
    setBacaPdfBusy(true);
    try {
      const r = await perluasPdf(fl);
      if (r.gagal.length) alert(`PDF ini tidak bisa dibaca per halaman, disimpan apa adanya (tanpa dirapikan):\n${r.gagal.join("\n")}`);
      if (r.terpotong.length) alert(r.terpotong.map((t) => `${t.nama}: ${t.total} halaman, yang dipindai ${t.diambil} halaman pertama`).join("\n"));
      setScanBerkas({ files: r.files, gabungAwal: fl.length === 1 && r.dariPdf === 1 });   // 1 PDF banyak halaman -> hasilnya digabung jadi 1 PDF
    } finally { setBacaPdfBusy(false); }
  };
  const kirimBerkas = async (files) => {
    if (!files?.length) return;
    setKirimBerkasBusy(true);
    let ok = 0, histGagal = 0;
    try {
      for (const f of Array.from(files)) {
        const fd = new FormData();
        fd.append("file", f);
        fd.append("label", "Scan");
        const res = await axios.post(`${API}/orders/${order.order_id}/attachment`, fd, { headers: { ...headers, "Content-Type": "multipart/form-data" } });
        ok++;
        // Catat juga ke Histori Dokumen (tab "Scan / BASTK"); nama pelanggan, entitas, nopol diambil server dari pesanan ini.
        try { await axios.post(`${API}/admin/doc-history/scan`, { order_id: order.order_id, url: res.data && res.data.url }, { headers }); } catch (e) { histGagal++; }
      }
      alert(`${ok} berkas tersimpan di pesanan ${order.order_id}${histGagal ? `\n(${histGagal} berkas belum tercatat di Histori Dokumen, tapi sudah terlampir di Berkas pesanan)` : " dan tercatat di Histori Dokumen"}`);
    } catch (e) { alert(`Gagal upload berkas${ok ? ` (${ok} berkas sudah tersimpan)` : ""}: ${e?.response?.data?.detail || "cek koneksi lalu coba lagi"}`); }
    setKirimBerkasBusy(false);
    onReload();
  };
  const uploadFotoAlbum = async (stage, files) => {
    if (!order.trip_id || !files?.length) return;
    if (stage === "dokumen") { setScanQ({ stage, files: Array.from(files) }); return; }   // dokumen: scan + pratinjau dulu
    return kirimFotoAlbum(stage, files);
  };
  const kirimFotoAlbum = async (stage, files) => {
    const catatan = window.prompt(
      `Catatan buat foto ${ALBUM_STAGES.find(s => s.key === stage)?.label || stage} ini (opsional, misal nama kapal):`,
      ""
    );
    if (catatan === null) return; // batal
    setUploadingStage(stage);
    try {
      for (const file of Array.from(files)) {
        const fd = new FormData();
        fd.append("foto", file);
        fd.append("stage", stage);
        fd.append("uploaded_by", "admin");
        if (catatan.trim()) fd.append("catatan", catatan.trim());
        await axios.post(`${API}/trips/${order.trip_id}/album`, fd, { headers: { ...headers, "Content-Type": "multipart/form-data" } });
      }
      alert(`${files.length} foto berhasil diupload ke album ${ALBUM_STAGES.find(s => s.key === stage)?.label || stage}`);
    } catch { alert("Gagal upload foto"); }
    setUploadingStage(null);
  };

  const printSuratJalan = (pricing = {}) => {
    const tgl = new Date().toLocaleDateString("id-ID", { day: "2-digit", month: "long", year: "numeric" });
    const noSurat = `AAL-${order.order_id?.slice(-6) || "000000"}`;
    // Harga opsional di surat jalan.
    // taxInclusive: harga yg diketik SUDAH termasuk PPN 1.1% → PPN dipecah dari dalam
    //   (DPP = harga/1.011, PPN = harga − DPP, total sebelum PPh = harga).
    // taxExclusive: DPP = harga, PPN 1.1% ditambah di atas harga.
    // PPh 23 2% selalu dihitung dari DPP; Grand Total = (taxIncl ? harga : harga+PPN) − PPh.
    const sjHarga = parseInt(String(pricing.harga || "").replace(/[^0-9]/g, ""), 10) || 0;
    const sjTaxIncl = !!pricing.taxInclusive;
    const sjDpp = (pricing.withTax && sjTaxIncl) ? Math.round(sjHarga / 1.011) : sjHarga;
    const sjPpn = !pricing.withTax ? 0 : (sjTaxIncl ? sjHarga - sjDpp : Math.round(sjHarga * 0.011));
    const sjPph = pricing.withPph23 ? Math.round(sjDpp * 0.02) : 0;
    const sjTotal = (sjTaxIncl ? sjHarga : sjHarga + sjPpn) - sjPph;
    const rp = (n) => "Rp " + (Number(n) || 0).toLocaleString("id-ID") + ",00";
    const pricingHtml = sjHarga > 0 ? `
      <div class="biaya-box">
        <div class="biaya-row"><span>${pricing.withTax && sjTaxIncl ? "DPP (Dasar Pengenaan Pajak)" : "Biaya Pengiriman"}</span><span>${rp(pricing.withTax && sjTaxIncl ? sjDpp : sjHarga)}</span></div>
        ${pricing.withTax ? `<div class="biaya-row"><span>PPN 1.1%${sjTaxIncl ? " (termasuk)" : ""}</span><span>${rp(sjPpn)}</span></div>` : ""}
        ${pricing.withPph23 ? `<div class="biaya-row"><span>Potongan PPh 23 (2%)</span><span>- ${rp(sjPph)}</span></div>` : ""}
        <div class="biaya-row biaya-total"><span>TOTAL</span><span>${rp(sjTotal)}</span></div>
      </div>` : "";
    // M3 = P x L x T (cm) / 1.000.000 — dihitung otomatis dari dimensi yang diisi di form pesanan.
    const p = parseFloat(order.panjang), l = parseFloat(order.lebar), t = parseFloat(order.tinggi);
    const m3 = (p > 0 && l > 0 && t > 0) ? ((p * l * t) / 1_000_000).toFixed(3) : "";
    // Kiriman cargo/barang umum pakai isi_kiriman; kiriman kendaraan pakai vehicle_type+nopol.
    const isiContents = (order.isi_kiriman || "").trim()
      || `${order.vehicle_type || ""} ${order.nopol ? "· " + order.nopol : ""}`.trim();
    const jmlColly = (order.jumlah_colly || "").trim() || "1";
    // 2 lembar identik ditumpuk 1 halaman A4 (lebar A4, tinggi A4/2 per lembar) biar sekali
    // cetak langsung dapet 2 rangkap (arsip kantor + tanda terima) tanpa buang kertas kosong.
    const renderCopy = () => `
    <div class="outer">
      <!-- HEADER -->
      <div class="header">
        <div class="logo-box">
          <div class="logo-name">PT. ALYSSA<br>AUTO LOGISTIK</div>
          <div class="logo-tagline">Logistic on going</div>
          <div class="logo-addr">Jl Enim Raya 2 No 86<br>Jakarta Utara, DKI Jakarta 14330<br>Telp: 0818 631 135</div>
        </div>
        <div class="title-box">
          <div class="title-main">SURAT TANDA TERIMA KIRIMAN BARANG</div>
          <div class="title-sub">CONSIGNMENT NOTE</div>
          <div style="text-align:center;margin-top:6px"><div class="no-box">${noSurat}</div></div>
          <div style="text-align:right;font-size:9px;margin-top:4px;color:#555">Tanggal: ${tgl}</div>
        </div>
      </div>

      <!-- INFO BARIS 1 -->
      <div class="info-row">
        <div class="info-cell" style="flex:2">
          <div class="lbl">Dari / Shipper</div>
          <div class="val">PT. ALYSSA AUTO LOGISTIK</div>
        </div>
        <div class="info-cell" style="flex:2">
          <div class="lbl">Kepada / Consignee</div>
          <div class="val">${order.customer_nama || "&nbsp;"}</div>
        </div>
        <div class="info-cell" style="flex:1">
          <div class="lbl">No. PO Pelanggan / Ref.</div>
          <div class="val">${(pricing.noPo && pricing.noPo.trim()) ? pricing.noPo : (order.order_id || "&nbsp;")}</div>
        </div>
      </div>

      <!-- INFO BARIS 2 -->
      <div class="info-row">
        <div class="info-cell">
          <div class="lbl">Rute / Route</div>
          <div class="val">${order.asal_kota || "—"} → ${order.tujuan_kota || "—"}</div>
        </div>
        <div class="info-cell">
          <div class="lbl">No. Polisi / Plate No.</div>
          <div class="val">${order.nopol || "&nbsp;"}</div>
        </div>
        <div class="info-cell">
          <div class="lbl">Tipe Kendaraan</div>
          <div class="val">${order.vehicle_type || "&nbsp;"}</div>
        </div>
        <div class="info-cell">
          <div class="lbl">No. Rangka / Chassis</div>
          <div class="val">${order.no_rangka || "&nbsp;"}</div>
        </div>
      </div>

      <!-- TABEL ISI -->
      <table>
        <thead><tr>
          <th class="td-no">#</th>
          <th>Jml Jns Colly / No. of Pieces</th>
          <th>Tipe / Pak</th>
          <th>Berat / Weight (kg)</th>
          <th class="td-isi">Isi Menurut Pengirim / Contents</th>
          <th>Warna / Color</th>
          <th>P (cm)</th>
          <th>L (cm)</th>
          <th>T (cm)</th>
          <th>M3</th>
        </tr></thead>
        <tbody>
          <tr>
            <td class="td-no">1</td>
            <td style="text-align:center">${jmlColly}</td>
            <td>Unit</td>
            <td></td>
            <td class="td-isi">${isiContents}</td>
            <td>${order.warna || ""}</td>
            <td style="text-align:center">${order.panjang || ""}</td>
            <td style="text-align:center">${order.lebar || ""}</td>
            <td style="text-align:center">${order.tinggi || ""}</td>
            <td style="text-align:center;font-weight:700">${m3}</td>
          </tr>
          <tr><td class="td-no">2</td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr>
        </tbody>
      </table>

      <!-- SERVICE -->
      <div class="service-box">
        <span class="svc-lbl">Services:</span>
        <div class="svc-opt"><div class="chk"></div> Vessel</div>
        <div class="svc-opt"><div class="chk"></div> Flight</div>
        <div class="svc-opt"><div class="chk checked"></div> Truck / Self Drive</div>
        <div class="svc-opt"><div class="chk"></div> Kapal RoRo</div>
      </div>

      <!-- TANDA TANGAN -->
      <div class="sign-row">
        <div class="sign-cell">
          <div class="sign-lbl">Pengirim / Shipper</div>
          <div class="sign-space"></div>
          <div class="sign-name">PT. Alyssa Auto Logistik</div>
        </div>
        <div class="sign-cell">
          <div class="sign-lbl">Driver / Supir</div>
          <div class="sign-space"></div>
          <div class="sign-name">${order.nama_driver || order.driver_id || "_____________"}</div>
        </div>
        <div class="sign-cell">
          <div class="sign-lbl">Penerima / Received</div>
          <div class="sign-space"></div>
          <div class="sign-name">${order.customer_nama || "_____________"}</div>
        </div>
        <div class="sign-cell">
          <div class="sign-lbl">Tgl Terima / Date Received</div>
          <div class="sign-space"></div>
          <div class="sign-name">_____________</div>
        </div>
      </div>

      <!-- CATATAN -->
      <div class="catatan">
        <b>CATATAN / NOTES:</b> Barang yang dikirim sudah diperiksa dan sesuai dengan keterangan di atas.
        Kerusakan/kehilangan yang disebabkan bukan karena kelalaian PT. Alyssa Auto Logistik tidak menjadi tanggung jawab perusahaan.
        &nbsp;|&nbsp; <i>Goods have been inspected and match the description above.</i>
      </div>
      ${pricingHtml}
    </div>`;
    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Surat Jalan ${noSurat}</title>
    <style>
      * { margin:0; padding:0; box-sizing:border-box; }
      body { font-family: Arial, sans-serif; font-size: 11px; color: #000; background: #fff; }
      .sheet { display: flex; flex-direction: column; height: 285mm; padding: 6mm; gap: 4mm; }
      .copy-slot { flex: 1 1 0; min-height: 0; display: flex; flex-direction: column; }
      .cutline { display: flex; align-items: center; gap: 8px; color: #888; font-size: 9px; flex: 0 0 auto; }
      .cutline .dash { flex: 1; border-top: 1px dashed #999; }
      .outer { border: 2px solid #000; width: 100%; flex: 1; display: flex; flex-direction: column; position: relative; }
      .copy-tag { position: absolute; top: 4px; right: 8px; font-size: 8px; font-weight: 700; color: #666; letter-spacing: .5px; text-transform: uppercase; }
      .header { display: flex; border-bottom: 2px solid #000; }
      .logo-box { width: 200px; border-right: 2px solid #000; padding: 8px 10px; display: flex; flex-direction: column; justify-content: center; }
      .logo-name { font-size: 14px; font-weight: 900; color: #000; letter-spacing: 1px; line-height: 1.2; }
      .logo-tagline { font-size: 8px; color: #333; margin-top: 3px; font-style: italic; }
      .logo-addr { font-size: 8px; color: #333; margin-top: 4px; line-height: 1.4; }
      .title-box { flex: 1; padding: 8px 12px; }
      .title-main { font-size: 13px; font-weight: 900; text-align: center; letter-spacing: 1px; }
      .title-sub { font-size: 10px; text-align: center; color: #333; margin-top: 2px; font-style: italic; }
      .no-box { border: 1px solid #000; display: inline-block; padding: 2px 10px; margin-top: 6px; font-size: 14px; font-weight: 900; letter-spacing: 2px; }
      .info-row { display: flex; border-bottom: 1px solid #000; }
      .info-cell { flex: 1; border-right: 1px solid #000; padding: 5px 8px; }
      .info-cell:last-child { border-right: none; }
      .lbl { font-size: 8px; font-weight: 700; text-transform: uppercase; color: #555; letter-spacing: .5px; }
      .val { font-size: 11px; font-weight: 600; margin-top: 2px; min-height: 18px; }
      table { width: 100%; border-collapse: collapse; }
      th { background: #e8e8e8; border: 1px solid #000; padding: 5px 6px; font-size: 9px; text-align: center; font-weight: 700; text-transform: uppercase; }
      td { border: 1px solid #000; padding: 5px 6px; font-size: 11px; min-height: 36px; vertical-align: top; }
      .td-no { text-align: center; width: 30px; }
      .td-isi { width: 40%; }
      .service-box { border-bottom: 1px solid #000; padding: 6px 8px; display: flex; gap: 20px; align-items: center; }
      .svc-lbl { font-size: 9px; font-weight: 700; text-transform: uppercase; margin-right: 8px; }
      .svc-opt { display: flex; align-items: center; gap: 4px; font-size: 10px; }
      .chk { width: 12px; height: 12px; border: 1px solid #000; display: inline-block; }
      .chk.checked { background: #000; }
      .sign-row { display: flex; border-top: 1px solid #000; }
      .sign-cell { flex: 1; border-right: 1px solid #000; padding: 6px 8px; }
      .sign-cell:last-child { border-right: none; }
      .sign-lbl { font-size: 8px; font-weight: 700; text-transform: uppercase; color: #555; }
      .sign-space { height: 40px; }
      .sign-name { font-size: 9px; border-top: 1px solid #555; margin-top: 4px; padding-top: 2px; color: #333; }
      .catatan { padding: 6px 8px; border-top: 1px solid #000; font-size: 9px; color: #333; line-height: 1.5; }
      .biaya-box { border-top: 2px solid #000; padding: 6px 8px; margin-left: auto; width: 46%; }
      .biaya-row { display: flex; justify-content: space-between; font-size: 11px; padding: 2px 0; }
      .biaya-total { border-top: 1px solid #000; margin-top: 3px; padding-top: 4px; font-weight: 900; font-size: 12px; }
      @media print { @page { margin: 0; size: A4 portrait; } body { padding: 0; } }
    </style></head><body>
    <div class="sheet">
      <div class="copy-slot">${renderCopy()}</div>
    </div>
    <script>window.onload=()=>window.print()<\/script>
    </body></html>`;
    const w = window.open("", "aal_print"); w.document.write(html); w.document.close();
  };

  // wrapper tipis: pakai fungsi modul biar bisa dicetak ulang dari Histori
  const printInvoice = (lines, withTax, extra) =>
    printInvoiceDoc(lines, withTax, { ...(extra || {}), customer_nama: order.customer_nama, order_id: order.order_id });
  const printJadwal = (meta, units) =>
    printJadwalDoc({ ...(meta || {}), customer_nama: order.customer_nama, order_id: order.order_id, asal_kota: order.asal_kota, tujuan_kota: order.tujuan_kota }, units);

  const [editDriver, setEditDriver] = useState(false);
  const [driverDraft, setDriverDraft] = useState(order.driver_id || "");
  const [editNama, setEditNama] = useState(false);
  const [namaDraft, setNamaDraft] = useState(order.nama_driver || "");
  const [editVehicle, setEditVehicle] = useState(false);
  const [vtDraft, setVtDraft] = useState(order.vehicle_type || u0.vehicle_type || "");
  const [nopolDraft, setNopolDraft] = useState(order.nopol || u0.nopol || "");
  const [editRangka, setEditRangka] = useState(false);
  const [rangkaDraft, setRangkaDraft] = useState(order.no_rangka || u0.no_rangka || "");
  const [editRute, setEditRute] = useState(false);
  const [asalDraft, setAsalDraft] = useState(order.asal_kota || "");
  const [tujuanDraft, setTujuanDraft] = useState(order.tujuan_kota || "");
  const [editColly, setEditColly] = useState(false);
  const [collyDraft, setCollyDraft] = useState(order.jumlah_colly || "");
  const [editArrival, setEditArrival] = useState(false);
  const [arrivalDraft, setArrivalDraft] = useState(order.pickup_arrival || "");
  const [editCust, setEditCust] = useState(false);
  const [alamatSalin, setAlamatSalin] = useState("");   // "asal" | "tujuan" sesaat setelah disalin
  const [editAlamat, setEditAlamat] = useState("");        // "asal" | "tujuan" yang sedang diedit
  const [alamatDraft, setAlamatDraft] = useState("");
  const saveAlamat = async () => { const k = editAlamat; if (!k) return; await onPatch({ [`${k}_alamat`]: alamatDraft.trim() }); setEditAlamat(""); };
  const [custNamaDraft, setCustNamaDraft] = useState(order.customer_nama || "");
  const [custHpDraft, setCustHpDraft] = useState(order.customer_hp || "");
  const [kordDraft, setKordDraft] = useState(order.koordinator_id || "");
  const [kordSaving, setKordSaving] = useState(false);
  const lbl = STATUS_LABEL[order.status] || { txt: order.status, cls: "adm-chip-new" };

  const activeKords = kordList.filter(k => k.aktif !== false);

  const saveKord = async (selectedId) => {
    if (!order.trip_id) return;
    const kord = kordList.find(k => k.id === selectedId);
    if (!kord) return;
    setKordSaving(true);
    try {
      await axios.patch(`${API}/admin/trips/${order.trip_id}/koordinator`, {
        koordinator_id: kord.id,
        koordinator_nama: kord.nama,
        koordinator_hp: "",
      }, { headers });
      setKordDraft(selectedId);
    } catch (e) {
      alert(e?.response?.data?.detail || "Gagal simpan koordinator");
    } finally { setKordSaving(false); }
  };

  const [editUnit, setEditUnit] = useState(null);   // { id, vt, tm } — edit tipe satu unit di daftar unit PO
  const saveUnitTipe = async () => {
    if (!editUnit) return;
    const asal = units.find((x) => x.unit_id === editUnit.id) || {};
    const body = { unit_id: editUnit.id, unit_tipe_model: editUnit.tm.trim() };
    if ((asal.vehicle_type || "") !== editUnit.vt) body.unit_vehicle_type = editUnit.vt;   // tipe dasar dikirim hanya bila diganti
    await onPatch(body);
    setEditUnit(null);
  };
  const saveVehicle = async () => {
    await onPatch({ vehicle_type: vtDraft, nopol: nopolDraft.trim() });
    setEditVehicle(false);
  };

  const linkDriver = order.trip_id ? (() => {
    const p = new URLSearchParams();
    if (order.driver_id) p.set("driver", order.driver_id);
    if (order.nopol)     p.set("nopol", order.nopol);
    if (order.no_rangka) p.set("rangka", order.no_rangka);
    const qs = p.toString();
    return `/trip/${order.trip_id}${qs ? `?${qs}` : ""}`;
  })() : null;
  const linkTrack = order.trip_id ? `/track/${order.trip_id}` : null;
  const linkBastk = order.trip_id ? `/bastk/${order.trip_id}` : null;

  const saveDriver = async () => { await onPatch({ driver_id: driverDraft }); setEditDriver(false); };
  const saveNama = async () => { await onPatch({ nama_driver: namaDraft.trim() }); setEditNama(false); };
  const saveRute = async () => {
    const a = asalDraft.trim(), t = tujuanDraft.trim();
    if (!a || !t) { alert("Kota asal dan tujuan wajib diisi"); return; }
    await onPatch({ asal_kota: a, tujuan_kota: t });
    setEditRute(false);
  };
  const saveRangka = async () => { await onPatch({ no_rangka: rangkaDraft.trim().toUpperCase() }); setEditRangka(false); };
  const saveColly = async () => { await onPatch({ jumlah_colly: collyDraft.replace(/[^0-9]/g, "") }); setEditColly(false); };
  const saveArrival = async () => { await onPatch({ pickup_arrival: arrivalDraft }); setEditArrival(false); };
  const saveCust = async () => {
    const nm = custNamaDraft.trim();
    if (!nm) { window.alert("Nama pelanggan tidak boleh kosong."); return; }
    await onPatch({ customer_nama: nm, customer_hp: custHpDraft.trim() });
    setEditCust(false);
  };
  // ── Status WhatsApp konfirmasi + kirim ulang ──
  const [waStatus, setWaStatus] = useState(order.wa_status || "belum_dikirim");
  const [waErr, setWaErr] = useState(order.wa_error || "");
  const [waBusy, setWaBusy] = useState(false);
  const WA_VIEW = {
    terkirim:      { txt: "Terkirim",      cls: "adm-pill", color: "#3fb950" },
    dikirim_ulang: { txt: "Dikirim ulang", cls: "adm-pill", color: "#3fb950" },
    gagal:         { txt: "Gagal",         cls: "adm-pill", color: "#f85149" },
    belum_dikirim: { txt: "Belum dikirim", cls: "adm-pill", color: "#8b949e" },
  };
  const resendWa = async () => {
    setWaBusy(true);
    try {
      const r = await axios.post(`${API}/admin/orders/${order.order_id}/resend-wa`, {}, { headers });
      setWaStatus(r.data?.wa_status || "dikirim_ulang");
      setWaErr(r.data?.wa_error || "");
    } catch (e) {
      alert(e?.response?.data?.detail || "Gagal kirim ulang WhatsApp");
    } finally { setWaBusy(false); }
  };
  // Kirim manual: buka WhatsApp admin sendiri (bukan Fonnte) dengan pesan + link tracking sudah terisi.
  const kirimWaManual = () => {
    const awal = String(order.customer_hp || "").replace(/\D/g, "");
    const ask = window.prompt("Nomor WhatsApp pelanggan (boleh diubah):", awal);
    if (ask === null) return;
    let no = ask.replace(/\D/g, "");
    if (no.startsWith("0")) no = "62" + no.slice(1);
    else if (no.startsWith("8")) no = "62" + no;
    if (no.length < 10) { window.alert("Nomor WhatsApp tidak valid."); return; }
    const link = order.wa_tracking_url || `${window.location.origin}/?track=${order.order_id}`;
    const u0 = (order.units && order.units[0]) || {};
    const tipe = [order.vehicle_type || u0.vehicle_type, u0.tipe_model].filter(Boolean).join(" ");
    const nopol = order.nopol || u0.nopol || "";
    const teks = `Halo Bapak/Ibu ${order.customer_nama || "Pelanggan"},\n\n`
      + "Terima kasih telah mempercayakan pengiriman kendaraan Anda kepada PT Alyssa Auto Logistik.\n\n"
      + `Nomor Resi / Trip ID:\n${order.order_id}\n\n`
      + (tipe ? `Tipe Kendaraan:\n${tipe}\n\n` : "")
      + (nopol ? `No. Polisi:\n${nopol}\n\n` : "")
      + `Lacak status pengiriman melalui tautan berikut:\n${link}\n\n`
      + "Simpan pesan ini agar nomor resi dan link tracking mudah ditemukan kembali.\n\n"
      + "PT Alyssa Auto Logistik\nSpesialis Pengiriman Kendaraan Seluruh Indonesia";
    window.open(`https://wa.me/${no}?text=${encodeURIComponent(teks)}`, "_blank", "noopener");
  };
  // Format ISO datetime-local ("2026-07-29T14:30") / tanggal ("2026-07-29") jadi "29/07/2026 14:30"
  const fmtDT = (s) => {
    if (!s) return "";
    const [d, t] = String(s).split("T");
    const p = String(d).split("-");
    if (p.length !== 3) return s;
    return `${p[2]}/${p[1]}/${p[0]}${t ? ` ${t}` : ""}`;
  };
  const jadwalDiminta = (order.pickup_date || order.pickup_time)
    ? `${fmtDT(order.pickup_date) || "—"}${order.pickup_time ? ` ${order.pickup_time}` : ""}`.trim()
    : "";

  return (
    <article
      className="adm-order-bright"
      data-status={order.status}
      data-testid={`adm-order-${order.order_id}`}
      style={{ animationDelay: `${idx * 40}ms`, background: "#F8FAFC", border: "1px solid #7DD3FC", borderRadius: 14, marginBottom: 12, overflow: "hidden", borderLeft: `4px solid ${ORDER_BRIGHT_ACCENT[order.status] || "#7DD3FC"}`, boxShadow: "0 6px 22px -14px rgba(14,165,233,.55)" }}
    >
      {/* Compact summary row — always visible */}
      <div
        onClick={() => setExpanded((v) => !v)}
        className="adm-order-summary"
        style={{ display: "flex", alignItems: "center", gap: 20, padding: "14px 18px", cursor: "pointer", flexWrap: "wrap" }}
        data-testid={`adm-order-summary-${order.order_id}`}
      >
        <div style={{ minWidth: 150 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span className="adm-mono" style={{ fontSize: 12.5, fontWeight: 800, color: "var(--text)" }}>{order.order_id}</span>
            <span className={`adm-chip ${lbl.cls}`} data-testid={`adm-status-${order.order_id}`}>{lbl.txt}</span>
            {order.tagih_status === "belum_tagih" && <span className="adm-chip" style={{ background: "#3a2a0a", color: "#f0a742", border: "1px solid #f0a742" }} data-testid={`adm-tagih-${order.order_id}`}>BELUM TAGIH</span>}
            {order.tagih_status === "selesai" && <span className="adm-chip" style={{ background: "#0f2a17", color: "#3fb950", border: "1px solid #3fb950" }} data-testid={`adm-tagih-${order.order_id}`}>SUDAH DITAGIH</span>}
          </div>
          <div style={{ fontSize: 10.5, marginTop: 3, color: order.tagih_pernah_dicetak ? "#3fb950" : "var(--text-dim)" }} data-testid={`adm-cetak-${order.order_id}`}>
            {order.tagih_pernah_dicetak
              ? `🖨 Invoice dicetak${(order.tagih_invoice || []).length ? ` · ${order.tagih_invoice.join(", ")}` : ""}`
              : "🖨 Belum pernah dicetak invoice"}
            {!order.tagih_pernah_dicetak && order.tagih_petunjuk_rangka ? <span style={{ color: "#f0a742" }} title="No. rangka unit ini muncul di invoice lain, tetapi invoice itu tidak mencantumkan nomor pesanan ini."> · ⚠ no. rangka ada di invoice lain, cek Histori</span> : null}
          </div>
          <div style={{ fontSize: 11, color: "var(--text-mute)", marginTop: 4 }}>{order.customer_nama || "—"}</div>
          <div style={{ fontSize: 10.5, color: "var(--text-dim)", marginTop: 1 }}>{order.customer_hp || "—"}</div>
        </div>

        <div style={{ minWidth: 130 }}>
          <div style={{ fontSize: 11.5, color: "var(--text-2)", fontWeight: 600 }}>{order.vehicle_type || "—"}</div>
          <div style={{ fontSize: 10.5, color: "var(--text-mute)", marginTop: 3 }}>{order.nopol || "belum di-assign"}</div>
          {order.no_rangka && <div style={{ fontSize: 9.5, color: "var(--text-dim)", marginTop: 1 }}>{order.no_rangka}</div>}
        </div>

        <div style={{ minWidth: 170, flex: "1 1 170px" }}>
          <div style={{ fontSize: 9.5, fontWeight: 800, letterSpacing: 0.5, color: "var(--text-mute)", textTransform: "uppercase" }}>Rute</div>
          <div className="adm-route-bright" style={{ marginTop: 2 }} data-testid={`adm-route-${order.order_id}`}>
            {order.asal_kota || "—"} <span className="adm-route-arrow" aria-hidden="true">➔</span> {order.tujuan_kota || "—"}
          </div>
        </div>

        <div style={{ minWidth: 110 }}>
          <div style={{ fontSize: 9.5, fontWeight: 700, letterSpacing: 0.5, color: "var(--text-mute)", textTransform: "uppercase" }}>Driver</div>
          <div style={{ fontSize: 11.5, color: order.nama_driver ? "var(--text-2)" : "var(--text-dim)", marginTop: 3, fontStyle: order.nama_driver ? "normal" : "italic" }}>
            {order.nama_driver || "Belum di-assign"}
          </div>
        </div>

        <ProgressTimeline order={order} bright />

        <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 10, flexShrink: 0 }}>
          <div style={{ fontSize: 10.5, color: "var(--text-dim)", textAlign: "right" }}>{fmtDate(order.created_at)}</div>
          <button
            onClick={copyPoText}
            title="Salin buat PO Jurnal Mekari (Model · Nopol · Rangka · Rute)"
            style={{ padding: "7px 14px", borderRadius: 8, border: `1px solid ${copiedPo ? "#34D399" : "#BAE6FD"}`, background: copiedPo ? "#D1FAE5" : "#FFFFFF", color: copiedPo ? "#047857" : "#0369A1", fontSize: 11.5, fontWeight: 700, cursor: "pointer", whiteSpace: "nowrap" }}
            data-testid={`adm-order-copy-po-${order.order_id}`}
          >
            {copiedPo ? "✓ Tersalin" : "📋 Copy PO"}
          </button>
          {order.trip_id ? (
            <button
              onClick={(e) => { e.stopPropagation(); setShowLegSupplier(true); }}
              style={{ padding: "7px 14px", borderRadius: 8, border: "1px solid #1E40AF", background: "#1D4ED8", color: "#FFFFFF", fontSize: 11.5, fontWeight: 800, cursor: "pointer", whiteSpace: "nowrap" }}
              data-testid={`adm-legsupplier-${order.order_id}`}
            >
              Supplier ➔
            </button>
          ) : null}
          <button
            onClick={(e) => { e.stopPropagation(); setExpanded((v) => !v); }}
            style={{ padding: "7px 14px", borderRadius: 8, border: "1px solid #BAE6FD", background: "#FFFFFF", color: "#0369A1", fontSize: 11.5, fontWeight: 700, cursor: "pointer", whiteSpace: "nowrap" }}
            data-testid={`adm-order-toggle-${order.order_id}`}
          >
            {expanded ? "Tutup ↑" : "Buka →"}
          </button>
        </div>
      </div>

      {expanded && (
      <div style={{ borderTop: "1px solid #BAE6FD" }}>
      {/* Body — 2-col grid */}
      <div className="adm-card-body">
        <div className="adm-field-row">
          <div className="adm-field-key">Pelanggan</div>
          <div className="adm-field-val">
            {editCust ? (
              <span className="adm-driver-edit-row">
                <input
                  className="adm-input-inline"
                  value={custNamaDraft}
                  onChange={(e) => setCustNamaDraft(e.target.value)}
                  placeholder="Nama pelanggan"
                  data-testid={`adm-cust-nama-${order.order_id}`}
                />
                <input
                  className="adm-input-inline adm-mono"
                  value={custHpDraft}
                  onChange={(e) => setCustHpDraft(e.target.value)}
                  placeholder="No. HP"
                  inputMode="tel"
                  data-testid={`adm-cust-hp-${order.order_id}`}
                />
                <button className="adm-btn adm-btn-gold adm-btn-xs" onClick={saveCust} data-testid={`adm-cust-save-${order.order_id}`}>OK</button>
                <button className="adm-btn adm-btn-ghost adm-btn-xs" onClick={() => { setEditCust(false); setCustNamaDraft(order.customer_nama || ""); setCustHpDraft(order.customer_hp || ""); }}><IcoX /></button>
              </span>
            ) : (
              <span className="adm-driver-row">
                {order.customer_nama || "—"} &middot; {order.customer_hp || "—"}
                <button className="adm-link" onClick={() => setEditCust(true)} data-testid={`adm-cust-edit-${order.order_id}`}><IcoPencil /></button>
              </span>
            )}
          </div>
        </div>
        <div className="adm-field-row">
          <div className="adm-field-key">Rute</div>
          <div className="adm-field-val">
            {editRute ? (
              <span className="adm-driver-edit-row" style={{ flexWrap: "wrap" }}>
                <input className="adm-input-inline" value={asalDraft} onChange={(e) => setAsalDraft(e.target.value)}
                  placeholder="Kota asal" autoFocus data-testid={`adm-rute-asal-${order.order_id}`} />
                <span className="adm-route-arrow" aria-hidden="true">➔</span>
                <input className="adm-input-inline" value={tujuanDraft} onChange={(e) => setTujuanDraft(e.target.value)}
                  placeholder="Kota tujuan" data-testid={`adm-rute-tujuan-${order.order_id}`} />
                <button className="adm-btn adm-btn-gold adm-btn-xs" onClick={saveRute} data-testid={`adm-rute-save-${order.order_id}`}>OK</button>
                <button className="adm-btn adm-btn-ghost adm-btn-xs" onClick={() => { setEditRute(false); setAsalDraft(order.asal_kota || ""); setTujuanDraft(order.tujuan_kota || ""); }}><IcoX /></button>
              </span>
            ) : (
              <span className="adm-driver-row">
                <span className="adm-route-bright">{order.asal_kota || "—"} <span className="adm-route-arrow" aria-hidden="true">➔</span> {order.tujuan_kota || "—"}</span>
                <button className="adm-link" onClick={() => { setAsalDraft(order.asal_kota || ""); setTujuanDraft(order.tujuan_kota || ""); setEditRute(true); }} data-testid={`adm-rute-edit-${order.order_id}`}><IcoPencil /></button>
              </span>
            )}
          </div>
        </div>
        {/* ── Alamat pengambilan & tujuan langsung terlihat (tidak perlu buka BASTK / konversi dulu) ── */}
        {[
          { key: "asal", ico: "📍", lbl: "Alamat Pengambilan", kota: order.asal_kota, alamat: order.asal_alamat, pic: order.pickup_pic, hp: order.pickup_hp },
          { key: "tujuan", ico: "🏁", lbl: "Alamat Tujuan", kota: order.tujuan_kota, alamat: order.tujuan_alamat, pic: order.delivery_pic, hp: order.delivery_hp },
        ].map((a) => {
          const teks = [a.kota, a.alamat].filter(Boolean).join(" — ") + (a.pic || a.hp ? `\nPIC: ${[a.pic, a.hp].filter(Boolean).join(" · ")}` : "");
          const salin = async () => {
            try { await navigator.clipboard.writeText(teks); }
            catch { const t = document.createElement("textarea"); t.value = teks; document.body.appendChild(t); t.select(); try { document.execCommand("copy"); } catch {} t.remove(); }
            setAlamatSalin(a.key); setTimeout(() => setAlamatSalin(""), 1800);
          };
          return (
            <div className="adm-field-row adm-full" key={a.key} data-testid={`adm-alamat-${a.key}-${order.order_id}`}>
              <div className="adm-field-key">{a.ico} {a.lbl}</div>
              <div className="adm-field-val" style={{ display: "flex", flexDirection: "column", gap: 4, alignItems: "flex-start" }}>
                <span style={{ fontWeight: 700 }}>{a.kota || "—"}</span>
                {editAlamat === a.key ? (
                  <span className="adm-driver-edit-row" style={{ flexWrap: "wrap", width: "100%" }}>
                    <input className="adm-input-inline" style={{ minWidth: 220, flex: 1 }} maxLength={120} autoFocus value={alamatDraft} onChange={(e) => setAlamatDraft(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") saveAlamat(); if (e.key === "Escape") setEditAlamat(""); }} placeholder="Nama jalan & kecamatan (kosongkan kalau tidak ada)" data-testid={`adm-alamat-input-${a.key}-${order.order_id}`} />
                    <button className="adm-btn adm-btn-gold adm-btn-xs" onClick={saveAlamat} data-testid={`adm-alamat-save-${a.key}-${order.order_id}`}>OK</button>
                    <button className="adm-btn adm-btn-ghost adm-btn-xs" onClick={() => setEditAlamat("")}><IcoX /></button>
                  </span>
                ) : (
                  <span style={{ whiteSpace: "normal", overflowWrap: "anywhere", lineHeight: 1.4 }}>
                    {a.alamat || <i className="adm-mute">alamat detail belum diisi</i>}{" "}
                    <button className="adm-link" title="Edit alamat detail (ikut ke BASTK)" onClick={() => { setAlamatDraft(a.alamat || ""); setEditAlamat(a.key); }} data-testid={`adm-alamat-edit-${a.key}-${order.order_id}`}><IcoPencil /></button>
                  </span>
                )}
                {(a.pic || a.hp) && (
                  <span style={{ fontSize: 12.5 }}>
                    {a.pic || "—"}{a.hp ? <> · <a href={`tel:${String(a.hp).replace(/[^0-9+]/g, "")}`} style={{ color: "inherit", textDecoration: "underline" }}>{a.hp}</a></> : null}
                  </span>
                )}
                <button type="button" className="adm-btn adm-btn-ghost adm-btn-xs" onClick={salin} data-testid={`adm-alamat-salin-${a.key}-${order.order_id}`}>{alamatSalin === a.key ? "✓ Tersalin" : "📋 Salin"}</button>
              </div>
            </div>
          );
        })}
        <div className="adm-field-row">
          <div className="adm-field-key">Kendaraan</div>
          <div className="adm-field-val">
            {editVehicle ? (
              <span className="adm-driver-edit-row" style={{ flexWrap: "wrap" }}>
                <select
                  className="adm-input-inline"
                  value={vtDraft}
                  onChange={(e) => setVtDraft(e.target.value)}
                  data-testid={`adm-vehicle-type-${order.order_id}`}
                >
                  <option value="">— Tipe —</option>
                  {Array.from(new Set([...vehicleTypes, vtDraft].filter(Boolean))).map((v) => <option key={v} value={v}>{v}</option>)}
                </select>
                <input
                  className="adm-input-inline adm-mono"
                  value={nopolDraft}
                  onChange={(e) => setNopolDraft(e.target.value.toUpperCase())}
                  placeholder="B 1234 ABC"
                  data-testid={`adm-vehicle-nopol-${order.order_id}`}
                />
                <button className="adm-btn adm-btn-gold adm-btn-xs" onClick={saveVehicle} data-testid={`adm-vehicle-save-${order.order_id}`}>OK</button>
                <button className="adm-btn adm-btn-ghost adm-btn-xs" onClick={() => { setEditVehicle(false); setVtDraft(order.vehicle_type || u0.vehicle_type || ""); setNopolDraft(order.nopol || u0.nopol || ""); }}><IcoX /></button>
              </span>
            ) : (
              <span className="adm-driver-row">
                {order.vehicle_type || u0.vehicle_type || "—"}{(!order.vehicle_type && u0.tipe_model) ? ` ${u0.tipe_model}` : ""}
                {(order.nopol || u0.nopol)
                  ? <span className="adm-pill adm-mono">{order.nopol || u0.nopol}</span>
                  : <i className="adm-mute">nopol belum diisi</i>}
                <button className="adm-link" onClick={() => setEditVehicle(true)} data-testid={`adm-vehicle-edit-${order.order_id}`}><IcoPencil /></button>
              </span>
            )}
          </div>
        </div>
        <div className="adm-field-row">
          <div className="adm-field-key">No Rangka</div>
          <div className="adm-field-val">
            {editRangka ? (
              <span className="adm-driver-edit-row">
                <input
                  className="adm-input-inline adm-mono"
                  value={rangkaDraft}
                  onChange={(e) => setRangkaDraft(e.target.value.toUpperCase())}
                  placeholder="MHKA..."
                  autoFocus
                  data-testid={`adm-rangka-input-${order.order_id}`}
                />
                <button className="adm-btn adm-btn-gold adm-btn-xs" onClick={saveRangka} data-testid={`adm-rangka-save-${order.order_id}`}>OK</button>
                <button className="adm-btn adm-btn-ghost adm-btn-xs" onClick={() => { setEditRangka(false); setRangkaDraft(order.no_rangka || u0.no_rangka || ""); }}><IcoX /></button>
              </span>
            ) : (
              <span className="adm-driver-row">
                {(order.no_rangka || u0.no_rangka)
                  ? <span className="adm-pill adm-mono">{order.no_rangka || u0.no_rangka}</span>
                  : <i className="adm-mute">belum diisi</i>}
                <button className="adm-link" onClick={() => setEditRangka(true)} data-testid={`adm-rangka-edit-${order.order_id}`}><IcoPencil /></button>
              </span>
            )}
          </div>
        </div>

        {/* ── F1: Daftar Unit (Unit Master) ── */}
        {units.length > 0 && (
          <div className="adm-units" style={{ gridColumn: "1 / -1" }} data-testid={`adm-units-${order.order_id}`}>
            <div className="adm-units-hd">
              <span className="adm-units-title">Unit dalam PO ini ({units.length})</span>
              {uSum && (
                <div className="adm-units-sum">
                  <span className="adm-usum">Belum trip <b>{uSum.belum_trip}</b></span>
                  <span className="adm-usum">Berjalan <b>{uSum.berjalan}</b></span>
                  <span className="adm-usum">Selesai <b>{uSum.selesai}</b></span>
                  <span className="adm-usum">Belum invoice <b>{uSum.belum_invoice}</b></span>
                  <span className="adm-usum">Sudah invoice <b>{uSum.sudah_invoice}</b></span>
                </div>
              )}
            </div>
            {units.length > 1 && (
              <label className="adm-unit-all">
                <input type="checkbox" checked={allUnitsSelected} onChange={() => onCartSetOrderUnits(order, !allUnitsSelected)} data-testid={`adm-units-all-${order.order_id}`} />
                Pilih semua unit PO ini → keranjang jadwal
              </label>
            )}
            <div className="adm-unit-list">
              {units.map((u, i) => (editUnit && editUnit.id === u.unit_id ? (
                <div key={u.unit_id} className="adm-unit-item sel" style={{ flexWrap: "wrap", gap: 8 }} data-testid={`adm-unit-edit-${order.order_id}-${i}`}>
                  <span className="adm-unit-no">{i + 1}</span>
                  <select className="adm-input-inline" value={editUnit.vt} onChange={(e) => setEditUnit((d) => ({ ...d, vt: e.target.value }))} data-testid={`adm-unit-edit-vt-${order.order_id}-${i}`}>
                    <option value="">— Tipe —</option>
                    {Array.from(new Set([...vehicleTypes, editUnit.vt].filter(Boolean))).map((v) => <option key={v} value={v}>{v}</option>)}
                  </select>
                  <input className="adm-input-inline" style={{ flex: 1, minWidth: 140 }} value={editUnit.tm} onChange={(e) => setEditUnit((d) => ({ ...d, tm: e.target.value }))} onKeyDown={(e) => { if (e.key === "Enter") saveUnitTipe(); }} placeholder="Model, mis. FH16 + SDT 85" autoFocus data-testid={`adm-unit-edit-tm-${order.order_id}-${i}`} />
                  <button type="button" className="adm-btn adm-btn-gold adm-btn-xs" onClick={saveUnitTipe} data-testid={`adm-unit-edit-save-${order.order_id}-${i}`}>OK</button>
                  <button type="button" className="adm-btn adm-btn-ghost adm-btn-xs" onClick={() => setEditUnit(null)}><IcoX /></button>
                </div>
              ) : (
                <label key={u.unit_id} className={`adm-unit-item${cartHas(u.unit_id) ? " sel" : ""}`} data-testid={`adm-unit-item-${order.order_id}-${i}`}>
                  <input type="checkbox" checked={cartHas(u.unit_id)} onChange={() => onToggleCartUnit(order, u)} />
                  <span className="adm-unit-no">{i + 1}</span>
                  <span className="adm-unit-main">
                    <span className="adm-unit-veh" title={`${u.vehicle_type || ""}${u.tipe_model ? " · " + u.tipe_model : ""}`}>{u.vehicle_type || "—"}{u.tipe_model ? ` · ${u.tipe_model}` : ""}</span>
                    <span className="adm-unit-sub">{u.nopol || "nopol —"}{u.no_rangka ? ` · ${u.no_rangka}` : ""}{u.warna || u.tahun ? ` · ${u.warna || "—"}/${u.tahun || "—"}` : ""}</span>
                  </span>
                  <button type="button" className="adm-link" style={{ flexShrink: 0, padding: 6 }} title="Ubah tipe unit" aria-label="Ubah tipe unit"
                    onClick={(e) => { e.preventDefault(); e.stopPropagation(); setEditUnit({ id: u.unit_id, vt: u.vehicle_type || "", tm: u.tipe_model || "" }); }}
                    data-testid={`adm-unit-edit-btn-${order.order_id}-${i}`}><IcoPencil /></button>
                  <span className="adm-unit-tags">
                    <span className="adm-utag trip">{u.status_perjalanan || "Belum Dijadwalkan"}</span>
                    <span className="adm-utag inv">{u.status_invoice || "Belum Ditagih"}</span>
                  </span>
                </label>
              )))}
            </div>
          </div>
        )}

        {/* ── Jadwal jemput: diminta pelanggan (read-only) + aktual driver sampai (dicatat admin) ── */}
        <div className="adm-field-row adm-full">
          <div className="adm-field-key">🕒 Jadwal Jemput (diminta)</div>
          <div className="adm-field-val">
            {jadwalDiminta
              ? <span className="adm-pill adm-mono">{jadwalDiminta}</span>
              : <i className="adm-mute">belum diisi pelanggan</i>}
          </div>
        </div>
        <div className="adm-field-row adm-full">
          <div className="adm-field-key">🚚 Driver Sampai Lokasi (aktual)</div>
          <div className="adm-field-val">
            {editArrival ? (
              <span className="adm-driver-edit-row">
                <input
                  className="adm-input-inline"
                  type="datetime-local"
                  value={arrivalDraft}
                  onChange={(e) => setArrivalDraft(e.target.value)}
                  autoFocus
                  data-testid={`adm-arrival-input-${order.order_id}`}
                />
                <button className="adm-btn adm-btn-gold adm-btn-xs" onClick={saveArrival} data-testid={`adm-arrival-save-${order.order_id}`}>OK</button>
                <button className="adm-btn adm-btn-ghost adm-btn-xs" onClick={() => { setEditArrival(false); setArrivalDraft(order.pickup_arrival || ""); }}><IcoX /></button>
              </span>
            ) : (
              <span className="adm-driver-row">
                {order.pickup_arrival
                  ? <span className="adm-pill adm-mono">{fmtDT(order.pickup_arrival)}</span>
                  : <i className="adm-mute">belum dicatat</i>}
                <button className="adm-link" onClick={() => { setArrivalDraft(order.pickup_arrival || ""); setEditArrival(true); }} data-testid={`adm-arrival-edit-${order.order_id}`}><IcoPencil /></button>
              </span>
            )}
          </div>
        </div>
        <div className="adm-field-row adm-full">
          <div className="adm-field-key">💬 WhatsApp Konfirmasi</div>
          <div className="adm-field-val">
            <span className="adm-driver-row">
              <span className="adm-pill" style={{ color: (WA_VIEW[waStatus] || WA_VIEW.belum_dikirim).color }} data-testid={`adm-wa-status-${order.order_id}`}>
                {(WA_VIEW[waStatus] || WA_VIEW.belum_dikirim).txt}
              </span>
              <button className="adm-btn adm-btn-ghost adm-btn-xs" onClick={resendWa} disabled={waBusy} data-testid={`adm-wa-resend-${order.order_id}`}>
                {waBusy ? "Mengirim…" : "🔁 Kirim Ulang"}
              </button>
              <button className="adm-btn adm-btn-ghost adm-btn-xs" onClick={kirimWaManual} data-testid={`adm-wa-manual-${order.order_id}`} title="Buka WhatsApp kamu sendiri dengan pesan dan link tracking sudah terisi">
                📲 Kirim Manual
              </button>
            </span>
            {waStatus === "gagal" && waErr && (
              <div style={{ fontSize: 11, color: "#B45309", marginTop: 4 }} data-testid={`adm-wa-error-${order.order_id}`}>
                Alasan: {waErr}
              </div>
            )}
          </div>
        </div>

        <div className="adm-field-row">
          <div className="adm-field-key">Jumlah Colly</div>
          <div className="adm-field-val">
            {editColly ? (
              <span className="adm-driver-edit-row">
                <input
                  className="adm-input-inline adm-mono"
                  inputMode="numeric"
                  value={collyDraft}
                  onChange={(e) => setCollyDraft(e.target.value.replace(/[^0-9]/g, ""))}
                  placeholder="Cth: 3"
                  autoFocus
                  data-testid={`adm-colly-input-${order.order_id}`}
                />
                <button className="adm-btn adm-btn-gold adm-btn-xs" onClick={saveColly} data-testid={`adm-colly-save-${order.order_id}`}>OK</button>
                <button className="adm-btn adm-btn-ghost adm-btn-xs" onClick={() => { setEditColly(false); setCollyDraft(order.jumlah_colly || ""); }}><IcoX /></button>
              </span>
            ) : (
              <span className="adm-driver-row">
                {order.jumlah_colly
                  ? <span className="adm-pill adm-mono">{order.jumlah_colly}</span>
                  : <i className="adm-mute">belum diisi</i>}
                <button className="adm-link" onClick={() => setEditColly(true)} data-testid={`adm-colly-edit-${order.order_id}`}><IcoPencil /></button>
              </span>
            )}
          </div>
        </div>
        {order.trip_id && (
          <div className="adm-field-row">
            <div className="adm-field-key">Trip ID</div>
            <div className="adm-field-val adm-mono">{order.trip_id}</div>
          </div>
        )}
        <div className="adm-field-row adm-full">
          <div className="adm-field-key">Driver</div>
          <div className="adm-field-val">
            {editDriver ? (
              <span className="adm-driver-edit-row">
                <input
                  className="adm-input-inline adm-mono"
                  value={driverDraft}
                  onChange={(e) => setDriverDraft(e.target.value)}
                  placeholder="DRV-XXXX"
                  autoFocus
                  data-testid={`adm-driver-input-${order.order_id}`}
                />
                <button className="adm-btn adm-btn-gold adm-btn-xs" onClick={saveDriver} data-testid={`adm-driver-save-${order.order_id}`}>OK</button>
                <button className="adm-btn adm-btn-ghost adm-btn-xs" onClick={() => { setEditDriver(false); setDriverDraft(order.driver_id || ""); }}><IcoX /></button>
              </span>
            ) : (
              <span className="adm-driver-row">
                {order.driver_id
                  ? <span className="adm-pill adm-mono">{order.driver_id}</span>
                  : <i className="adm-mute">belum di-assign</i>}
                <button className="adm-link" onClick={() => setEditDriver(true)} data-testid={`adm-driver-edit-${order.order_id}`}><IcoPencil /></button>
              </span>
            )}
          </div>
        </div>
        <div className="adm-field-row adm-full">
          <div className="adm-field-key">Nama Driver</div>
          <div className="adm-field-val">
            {editNama ? (
              <span className="adm-driver-edit-row">
                <input
                  className="adm-input-inline"
                  value={namaDraft}
                  onChange={(e) => setNamaDraft(e.target.value)}
                  placeholder="Nama lengkap driver"
                  autoFocus
                  data-testid={`adm-nama-input-${order.order_id}`}
                />
                <button className="adm-btn adm-btn-gold adm-btn-xs" onClick={saveNama} data-testid={`adm-nama-save-${order.order_id}`}>OK</button>
                <button className="adm-btn adm-btn-ghost adm-btn-xs" onClick={() => { setEditNama(false); setNamaDraft(order.nama_driver || ""); }}><IcoX /></button>
              </span>
            ) : (
              <span className="adm-driver-row">
                {order.nama_driver
                  ? <span className="adm-pill">{order.nama_driver}</span>
                  : <i className="adm-mute">belum diisi</i>}
                <button className="adm-link" onClick={() => setEditNama(true)} data-testid={`adm-nama-edit-${order.order_id}`}><IcoPencil /></button>
              </span>
            )}
          </div>
        </div>
        {order.trip_id && (
          <div className="adm-field-row adm-full">
            <div className="adm-field-key">Koordinator</div>
            <div className="adm-field-val">
              {activeKords.length > 0 ? (
                <span className="adm-driver-row">
                  <select
                    className="adm-input-inline"
                    value={kordDraft}
                    onChange={e => saveKord(e.target.value)}
                    disabled={kordSaving}
                    style={{ minWidth: 160 }}
                  >
                    <option value="">— Pilih koordinator —</option>
                    {activeKords.map(k => <option key={k.id} value={k.id}>{k.nama}</option>)}
                  </select>
                  {kordSaving && <span style={{ fontSize: 11, color: "var(--text-mute)" }}>Menyimpan...</span>}
                  {!kordSaving && kordDraft && (
                    <span className="adm-pill" style={{ marginLeft: 4 }}>
                      {(kordList.find(k => k.id === kordDraft) || {}).nama || kordDraft}
                    </span>
                  )}
                  {!kordSaving && !kordDraft && order.koordinator && (
                    <span className="adm-mute" style={{ fontSize: 11, marginLeft: 4 }}>{order.koordinator}</span>
                  )}
                </span>
              ) : (
                <i className="adm-mute">
                  {order.koordinator || "belum ditugaskan"}
                </i>
              )}
            </div>
          </div>
        )}
        {Array.isArray(order.attachments) && order.attachments.length > 0 && (
          <div className="adm-field-row adm-full">
            <div className="adm-field-key">Berkas</div>
            <div className="adm-field-val" style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              {order.attachments.map((a, i) => (
                <a
                  key={i}
                  href={a.url}
                  target="_blank"
                  rel="noreferrer"
                  className="adm-pill"
                  style={{ textDecoration: "none", cursor: "pointer" }}
                  title={a.filename}
                >
                  📎 {a.filename || `Berkas ${i + 1}`}
                </a>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Kartu ringkasan siap bagikan (screenshot / unduh gambar) */}
      {showSummary && (
        <div style={{ padding: "4px 18px 16px" }} data-testid={`adm-summary-panel-${order.order_id}`}>
          <OrderSummaryShare
            card={summaryPropsFromOrder(order, computeProgress(order))}
            fileName={`ringkasan-${order.order_id}`}
          />
        </div>
      )}

      {/* Footer actions */}
      <footer className="adm-card-foot">
        <button
          type="button"
          className="adm-btn adm-btn-ghost adm-btn-sm"
          onClick={() => setShowSummary((v) => !v)}
          aria-expanded={showSummary}
          data-testid={`adm-summary-toggle-${order.order_id}`}
        >
          {showSummary ? "Tutup Ringkasan" : "Ringkasan"}
        </button>
        {/* Entitas PT/CV (pembukuan Penjualan) — additive, buat Laba Rugi per entitas */}
        <label style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 11, color: "var(--text-mute)" }} title="Pembukuan PT / CV untuk laporan Laba Rugi">
          <span>PT/CV:</span>
          <select value={order.entity_id || ""} onChange={(e) => onPatch({ entity_id: e.target.value })}
            style={{ padding: "4px 8px", borderRadius: 7, border: "1px solid #7DD3FC", background: "#FFFFFF", color: "#050B1A", fontSize: 11 }} data-testid={`adm-order-entity-${order.order_id}`}>
            <option value="">— belum diisi —</option>
            {Object.entries(DOC_ENTITIES).map(([id, ent]) => <option key={id} value={id}>{ent.footerName || id}</option>)}
          </select>
        </label>
        {order.status === "NEW" && (
          <button className="adm-btn adm-btn-gold adm-btn-sm" onClick={onConvert} data-testid={`adm-convert-${order.order_id}`}>
            <IcoTruck /> Konversi ke Trip
          </button>
        )}
        {order.status === "DISPATCHED" && (
          <button className="adm-btn adm-btn-blue adm-btn-sm" onClick={() => onPatch({ status: "ON_TRIP" })} data-testid={`adm-mark-ontrip-${order.order_id}`}>
            <IcoPlay /> Mark On-Trip
          </button>
        )}
        {order.status === "ON_TRIP" && (
          <button className="adm-btn adm-btn-green adm-btn-sm" onClick={() => onPatch({ status: "DELIVERED" })} data-testid={`adm-mark-delivered-${order.order_id}`}>
            <IcoCheck /> Mark Delivered
          </button>
        )}
        {order.trip_id && (
          <button className="adm-btn adm-btn-blue adm-btn-sm" onClick={() => setShowTrip360(true)} data-testid={`adm-trip360-${order.order_id}`}>
            <IcoRoute /> Trip 360
          </button>
        )}
        {order.trip_id && (
          <button className="adm-btn adm-btn-ghost adm-btn-sm" onClick={onOpenBonus} data-testid={`adm-bonus-${order.order_id}`}>
            <IcoGift /> Bonus
          </button>
        )}
        {linkDriver && <a className="adm-btn adm-btn-ghost adm-btn-sm" href={linkDriver} target="_blank" rel="noreferrer" data-testid={`adm-link-driver-${order.order_id}`}>Driver</a>}
        {linkTrack  && <a className="adm-btn adm-btn-ghost adm-btn-sm" href={linkTrack}  target="_blank" rel="noreferrer" data-testid={`adm-link-track-${order.order_id}`}>Track</a>}
        {linkBastk  && <a className="adm-btn adm-btn-ghost adm-btn-sm" href={linkBastk}  target="_blank" rel="noreferrer" data-testid={`adm-link-bastk-${order.order_id}`}>BASTK</a>}
        {order.trip_id && ALBUM_STAGES.map(({ key, label, icon }) => (
          <span key={key}>
            <input
              ref={(el) => { albumFileRefs.current[key] = el; }}
              type="file"
              accept={key === "dokumen" ? "image/*,application/pdf" : "image/*"}
              multiple
              style={{ display: "none" }}
              onChange={(e) => { const fl = Array.from(e.target.files || []); e.target.value = ""; uploadFotoAlbum(key, fl); }}
            />
            <button className="adm-btn adm-btn-sm" onClick={() => albumFileRefs.current[key]?.click()} disabled={uploadingStage === key}
              style={{ background: "#E0F2FE", border: "1px solid #38BDF8", color: "#0369A1" }}
              title={`Upload foto ke album ${label} (kalau driver belum sempat)`}>
              {uploadingStage === key ? "Uploading..." : `${icon} ${label}`}
            </button>
          </span>
        ))}
        {scanQ && <DokumenScanModal headers={headers} files={scanQ.files} onClose={() => setScanQ(null)} onSave={(fs) => { const st = scanQ.stage; setScanQ(null); kirimFotoAlbum(st, fs); }} />}
        <button className="adm-btn adm-btn-sm" onClick={(e) => { e.stopPropagation(); setShowSJ(true); }}
          style={{ background: "#DCFCE7", border: "1px solid #4ADE80", color: "#166534" }}>
          📄 Surat Jalan
        </button>
        {roleCanInvoice() && (
        <button className="adm-btn adm-btn-sm" onClick={(e) => { e.stopPropagation(); setShowInvoice(true); }} data-testid={`adm-invoice-${order.order_id}`}
          style={{ background: "#DBEAFE", border: "1px solid #60A5FA", color: "#1D4ED8" }}>
          🧾 Invoice
        </button>
        )}
        <button className="adm-btn adm-btn-sm" onClick={(e) => { e.stopPropagation(); setShowJadwal(true); }} data-testid={`adm-jadwal-${order.order_id}`}
          style={{ background: "#FEF3C7", border: "1px solid #FBBF24", color: "#92400E" }}>
          🚢 Jadwal Pengiriman
        </button>
        <button className="adm-btn adm-btn-sm" onClick={(e) => { e.stopPropagation(); setShowDupVendor(true); }} data-testid={`adm-dupvendor-${order.order_id}`}
          style={{ background: "#F3E8FF", border: "1px solid #C084FC", color: "#6B21A8" }}>
          🏢 Duplikat ke Vendor
        </button>
        {showLegSupplier && <LegSupplierModal order={order} headers={headers} onClose={() => setShowLegSupplier(false)} />}
        {showDupVendor && (
          <DuplicateVendorModal order={order} headers={headers} onClose={() => setShowDupVendor(false)} />
        )}
        {showSJ && (() => {
          const h = parseInt(String(sjHargaDraft).replace(/[^0-9]/g, ""), 10) || 0;
          const dpp = (sjPpn && sjTaxIncl) ? Math.round(h / 1.011) : h;
          const ppn = !sjPpn ? 0 : (sjTaxIncl ? h - dpp : Math.round(h * 0.011));
          const pph = sjPph ? Math.round(dpp * 0.02) : 0;
          const tot = (sjTaxIncl ? h : h + ppn) - pph;
          const fRp = (n) => "Rp " + (Number(n) || 0).toLocaleString("id-ID");
          const doPrint = () => { printSuratJalan({ harga: sjHargaDraft, withTax: sjPpn, withPph23: sjPph, taxInclusive: sjTaxIncl, noPo: sjNoPo }); setShowSJ(false); };
          return createPortal((
            <div className="adm-vars"><div className="adm-modal-bg" onClick={() => setShowSJ(false)}>
              <div className="adm-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 460 }}>
                <div className="adm-modal-head">
                  <div><div className="adm-modal-title">📄 Cetak Surat Jalan</div>
                    <div className="adm-modal-sub">{order.order_id} · 1 lembar</div></div>
                  <button className="adm-modal-close" onClick={() => setShowSJ(false)}>✕</button>
                </div>
                <div className="adm-modal-body">
                  <label style={{ display: "block", marginBottom: 12 }}>
                    <span style={{ display: "block", fontSize: 12, color: "var(--text-3)", marginBottom: 5, fontWeight: 700 }}>No. PO Pelanggan / Catatan (opsional)</span>
                    <input className="adm-input" placeholder="mis. PO-1234 dari pelanggan" value={sjNoPo} onChange={(e) => setSjNoPo(e.target.value)} data-testid="adm-sj-nopo" />
                  </label>
                  <label style={{ display: "block", marginBottom: 12 }}>
                    <span style={{ display: "block", fontSize: 12, color: "var(--text-3)", marginBottom: 5, fontWeight: 700 }}>Harga / Biaya Pengiriman (opsional — kosongkan kalau tanpa harga)</span>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, border: "1px solid var(--border)", borderRadius: 8, padding: "0 12px" }}>
                      <span style={{ fontWeight: 800, color: "var(--text-mute)" }}>Rp</span>
                      <input inputMode="numeric" className="adm-input" style={{ border: "none", fontSize: 20, fontWeight: 800, padding: "12px 0" }} placeholder="0"
                        value={h ? h.toLocaleString("id-ID") : ""} onChange={(e) => setSjHargaDraft(e.target.value)} data-testid="adm-sj-harga" autoFocus />
                    </div>
                  </label>
                  <label style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8, cursor: "pointer" }}>
                    <input type="checkbox" checked={sjPpn} onChange={(e) => setSjPpn(e.target.checked)} style={{ width: 16, height: 16, accentColor: "#58a6ff" }} />
                    <span>Kenakan PPN 1.1%</span>
                  </label>
                  {sjPpn && (
                    <label style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8, cursor: "pointer", paddingLeft: 26 }}>
                      <input type="checkbox" checked={sjTaxIncl} onChange={(e) => setSjTaxIncl(e.target.checked)} style={{ width: 16, height: 16, accentColor: "#58a6ff" }} data-testid="adm-sj-tax-inclusive" />
                      <span style={{ fontSize: 13 }}>Harga sudah termasuk pajak 1.1% <span style={{ color: "var(--text-mute)" }}>(pajak dipecah dari dalam, total nggak nambah)</span></span>
                    </label>
                  )}
                  <label style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12, cursor: "pointer" }}>
                    <input type="checkbox" checked={sjPph} onChange={(e) => setSjPph(e.target.checked)} style={{ width: 16, height: 16, accentColor: "#58a6ff" }} />
                    <span>Potong PPh 23 (2%)</span>
                  </label>
                  {h > 0 && (
                    <div style={{ border: "1px solid var(--border)", borderRadius: 8, padding: "10px 14px", fontSize: 13 }}>
                      <div style={{ display: "flex", justifyContent: "space-between", padding: "3px 0", color: "var(--text-3)" }}><span>{sjPpn && sjTaxIncl ? "DPP (Dasar Pengenaan Pajak)" : "Biaya"}</span><span>{fRp(sjPpn && sjTaxIncl ? dpp : h)}</span></div>
                      {sjPpn && <div style={{ display: "flex", justifyContent: "space-between", padding: "3px 0", color: "var(--text-3)" }}><span>PPN 1.1%{sjTaxIncl ? " (termasuk)" : ""}</span><span>{fRp(ppn)}</span></div>}
                      {sjPph && <div style={{ display: "flex", justifyContent: "space-between", padding: "3px 0", color: "#e6a23c" }}><span>Potongan PPh 23 (2%)</span><span>- {fRp(pph)}</span></div>}
                      <div style={{ display: "flex", justifyContent: "space-between", padding: "5px 0 0", marginTop: 4, borderTop: "1px solid var(--border)", fontWeight: 800 }}><span>Total</span><span>{fRp(tot)}</span></div>
                    </div>
                  )}
                </div>
                <div className="adm-modal-foot">
                  <button className="adm-btn adm-btn-ghost" onClick={() => setShowSJ(false)}>Batal</button>
                  <button className="adm-btn adm-btn-gold" onClick={doPrint} data-testid="adm-sj-print">🖨️ Cetak Surat Jalan</button>
                </div>
              </div>
            </div></div>
          ), document.body);
        })()}
        {showJadwal && (
          <JadwalModal
            order={order}
            headers={headers}
            onClose={() => setShowJadwal(false)}
            onPrint={(meta, units) => {
              const noDoc = printJadwal(meta, units);
              saveDocHistory({
                jenis: "jadwal", no_dokumen: noDoc, customer: order.customer_nama || "",
                judul: `${order.customer_nama || "-"} · ${(units || []).length} unit`,
                meta: { ...meta, customer_nama: order.customer_nama, order_id: order.order_id, asal_kota: order.asal_kota, tujuan_kota: order.tujuan_kota, no_dokumen: noDoc },
                units, order_ids: [order.order_id],
              }, headers);
            }}
          />
        )}
        {showInvoice && roleCanInvoice() && (
          <InvoiceModal
            order={order}
            headers={headers}
            onClose={() => setShowInvoice(false)}
            onPrint={async (lines, withTax, extra) => {
              const noInv = await printInvoice(lines, withTax, extra);
              saveDocHistory({
                jenis: "invoice", no_dokumen: noInv, customer: order.customer_nama || "",
                judul: `${order.customer_nama || "-"} · ${(lines || []).length} baris`,
                meta: { ...(extra || {}), customer_nama: order.customer_nama, order_id: order.order_id, asal_kota: order.asal_kota, tujuan_kota: order.tujuan_kota, withTax: !!withTax, no_invoice: noInv },
                lines, order_ids: [order.order_id],
              }, headers);
              setShowInvoice(false);
            }}
            onImage={async (lines, withTax, extra) => {
              const r = await imageInvoiceDoc(lines, withTax, { ...(extra || {}), customer_nama: order.customer_nama, order_id: order.order_id });
              if (r.hasil === "batal") return false;
              saveDocHistory({
                jenis: "invoice", no_dokumen: r.noInvoice, customer: order.customer_nama || "",
                judul: `${order.customer_nama || "-"} · ${(lines || []).length} baris`,
                meta: { ...(extra || {}), customer_nama: order.customer_nama, order_id: order.order_id, asal_kota: order.asal_kota, tujuan_kota: order.tujuan_kota, withTax: !!withTax, no_invoice: r.noInvoice },
                lines, order_ids: [order.order_id],
              }, headers);
              setShowInvoice(false);
              return true;
            }}
            onSave={async (lines, withTax, extra) => {
              // Simpan ke Tagihan Hari Ini tanpa cetak (nomor invoice tetap dibuat).
              await ensureInvoiceAccess(); const noInv = (extra && extra.no_invoice) || await nextDocNo("invoice", "INV", { pelanggan: order.customer_nama });
              saveDocHistory({
                jenis: "invoice", no_dokumen: noInv, customer: order.customer_nama || "",
                judul: `${order.customer_nama || "-"} · ${(lines || []).length} baris`,
                meta: { ...(extra || {}), customer_nama: order.customer_nama, order_id: order.order_id, asal_kota: order.asal_kota, tujuan_kota: order.tujuan_kota, withTax: !!withTax, no_invoice: noInv },
                lines, order_ids: [order.order_id],
              }, headers);
              setShowInvoice(false);
            }}
          />
        )}
        {showTrip360 && (
          <Trip360Modal
            order={order}
            headers={headers}
            onClose={() => setShowTrip360(false)}
            onEditLegs={() => { setShowTrip360(false); onOpenLegs(); }}
            onPrintSuratJalan={() => printSuratJalan()}
            onOpenInvoice={() => { setShowTrip360(false); if (roleCanInvoice()) setShowInvoice(true); }}
          />
        )}
        {order.trip_id && (
          <button className="adm-btn adm-btn-purple adm-btn-sm" onClick={() => onOdoo(order.order_id)} data-testid={`adm-odoo-${order.order_id}`}>
            <IcoOdoo /> Odoo
          </button>
        )}
        {!["DELIVERED","CANCELLED"].includes(order.status) && (
          <button className="adm-btn adm-btn-danger adm-btn-sm" onClick={() => { if (window.confirm("Batalkan order ini?")) onPatch({ status: "CANCELLED" }); }} data-testid={`adm-cancel-${order.order_id}`}>
            <IcoX /> Batal
          </button>
        )}
        <button
          className="adm-btn adm-btn-danger adm-btn-sm"
          style={{ background: "#FEE2E2", borderColor: "#F87171", color: "#991B1B" }}
          onClick={() => { if (window.confirm(`Hapus PERMANEN order ${order.order_id}${order.trip_id ? " + trip-nya" : ""}? Tidak bisa dikembalikan.`)) onDelete(); }}
          data-testid={`adm-delete-${order.order_id}`}
        >
          <IcoTrash /> Hapus
        </button>
        <input
          ref={berkasInputRef}
          type="file"
          accept="image/*,application/pdf"
          multiple
          style={{ display: "none" }}
          onChange={(e) => { const fl = Array.from(e.target.files || []); e.target.value = ""; pilihBerkasScan(fl); }}
        />
        <button
          className="adm-btn adm-btn-sm"
          onClick={(e) => { e.stopPropagation(); berkasInputRef.current?.click(); }}
          disabled={kirimBerkasBusy || bacaPdfBusy}
          data-testid={`adm-scan-berkas-${order.order_id}`}
          style={{ background: "#CCFBF1", border: "1px solid #2DD4BF", color: "#0F766E" }}
          title="Foto/pilih berkas (BASTK, PO, dll) — dipotong & dirapikan otomatis, warna stempel tetap, lalu masuk ke Berkas pesanan ini"
        >
          {bacaPdfBusy ? "Membaca PDF…" : kirimBerkasBusy ? "Menyimpan…" : "📷 Scan Berkas"}
        </button>
        {scanBerkas && (
          <DokumenScanModal headers={headers} files={scanBerkas.files} gabungAwal={!!scanBerkas.gabungAwal} konteks={{ nopol: order.nopol || (Array.isArray(order.units) && order.units.length === 1 && order.units[0].nopol) || "" }} onClose={() => setScanBerkas(null)}
            onSave={(fs) => { setScanBerkas(null); kirimBerkas(fs); }} />
        )}
      </footer>
      </div>
      )}
    </article>
  );
}

/* ════════════════════════════════════════
   CONVERT MODAL
════════════════════════════════════════ */
function ConvertModal({ order, onClose, onSubmit }) {
  const [driverId, setDriverId] = useState("");
  const [uj, setUj]   = useState("0");
  const [t1, setT1]   = useState("0");
  const [t2, setT2]   = useState("0");
  const [t3, setT3]   = useState("0");
  const [bd, setBd]   = useState("30000");
  const [bk, setBk]   = useState("150000");
  const [submitting, setSubmitting] = useState(false);

  const submit = async () => {
    setSubmitting(true);
    await onSubmit({
      driver_id: driverId.trim() || undefined,
      uj: parseInt(uj||"0",10), t1: parseInt(t1||"0",10),
      t2: parseInt(t2||"0",10), t3: parseInt(t3||"0",10),
      bonus_daily: parseInt(bd||"0",10), bonus_kerajinan: parseInt(bk||"0",10),
    });
    setSubmitting(false);
  };

  return (
    <div className="adm-modal-bg" onClick={onClose} data-testid="adm-convert-modal">
      <div className="adm-modal" onClick={(e) => e.stopPropagation()}>
        <div className="adm-modal-head">
          <div>
            <div className="adm-modal-title">Konversi Pesanan ke Trip</div>
            <div className="adm-modal-sub">{order.order_id}</div>
          </div>
          <button className="adm-modal-close" onClick={onClose} aria-label="Tutup"><IcoX /></button>
        </div>
        <div className="adm-modal-body">
          <div className="adm-modal-info">
            <strong>{order.customer_nama}</strong> &middot; {order.asal_kota} &rarr; {order.tujuan_kota}
            <br /><span className="adm-mute">{order.vehicle_type || "—"} {order.nopol || ""}</span>
          </div>
          <div className="adm-form-grid">
            <Field label="Driver ID" hint="Opsional. Bisa diisi nanti.">
              <input className="adm-input" value={driverId} onChange={(e) => setDriverId(e.target.value)} placeholder="DRV-001" data-testid="adm-modal-driver" />
            </Field>
            <Field label="Uang Jalan (UJ)">
              <input type="number" min="0" className="adm-input" value={uj} onChange={(e) => setUj(e.target.value)} data-testid="adm-modal-uj" />
            </Field>
            <Field label="Tahap 1 (T1)">
              <input type="number" min="0" className="adm-input" value={t1} onChange={(e) => setT1(e.target.value)} data-testid="adm-modal-t1" />
            </Field>
            <Field label="Tahap 2 (T2)">
              <input type="number" min="0" className="adm-input" value={t2} onChange={(e) => setT2(e.target.value)} data-testid="adm-modal-t2" />
            </Field>
            <Field label="Tahap 3 (T3)">
              <input type="number" min="0" className="adm-input" value={t3} onChange={(e) => setT3(e.target.value)} data-testid="adm-modal-t3" />
            </Field>
            <Field label="Bonus Harian">
              <input type="number" min="0" className="adm-input" value={bd} onChange={(e) => setBd(e.target.value)} />
            </Field>
            <Field label="Bonus Kerajinan">
              <input type="number" min="0" className="adm-input" value={bk} onChange={(e) => setBk(e.target.value)} />
            </Field>
          </div>
        </div>
        <div className="adm-modal-foot">
          <button className="adm-btn adm-btn-ghost" onClick={onClose} disabled={submitting}>Batal</button>
          <button className="adm-btn adm-btn-gold" onClick={submit} disabled={submitting} data-testid="adm-modal-submit">
            {submitting ? "Memproses..." : "Konversi Sekarang"}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ════════════════════════════════════════
   BONUS MODAL — edit bonus_daily/bonus_kerajinan untuk trip yang
   sudah jalan. Nilai ini awalnya cuma bisa diisi sekali waktu convert
   (form Convert cuma tampil selagi order.status == NEW), jadi kalau mau
   di-nol-in / diubah setelah trip aktif dulu nggak ada tempatnya.
════════════════════════════════════════ */
function BonusModal({ tripId, order, headers, onClose, onSave }) {
  const [loading, setLoading] = useState(true);
  const [bd, setBd] = useState("0");
  const [bk, setBk] = useState("0");
  const [bayar, setBayar] = useState(false);   // driver borongan: catat bonus harian ke antrean pembayaran
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let alive = true;
    axios.get(`${API}/trips/${tripId}`)
      .then((r) => {
        if (!alive) return;
        setBd(String(r.data?.bonus_daily ?? 0));
        setBk(String(r.data?.bonus_kerajinan ?? 0));
        setBayar(!!r.data?.bonus_daily_bayar);
      })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [tripId]);

  const submit = async () => {
    setSubmitting(true);
    await onSave({ bonus_daily: parseInt(bd || "0", 10), bonus_kerajinan: parseInt(bk || "0", 10), bonus_daily_bayar: bayar });
    setSubmitting(false);
  };

  return (
    <div className="adm-modal-bg" onClick={onClose} data-testid="adm-bonus-modal">
      <div className="adm-modal" onClick={(e) => e.stopPropagation()}>
        <div className="adm-modal-head">
          <div>
            <div className="adm-modal-title"><IcoGift /> Atur Bonus Driver</div>
            <div className="adm-modal-sub">{order.order_id} &middot; {order.nama_driver || "Driver belum diisi"}</div>
          </div>
          <button className="adm-modal-close" onClick={onClose} aria-label="Tutup"><IcoX /></button>
        </div>
        <div className="adm-modal-body">
          {loading ? (
            <div className="adm-mute">Memuat nilai bonus saat ini...</div>
          ) : (
            <div className="adm-form-grid">
              <Field label="Bonus Harian" hint="Per foto checkpoint terkirim">
                <input type="number" min="0" className="adm-input" value={bd} onChange={(e) => setBd(e.target.value)} data-testid="adm-bonus-daily" />
              </Field>
              <Field label="Bonus Kerajinan" hint="Dicairkan di Tahap 3">
                <input type="number" min="0" className="adm-input" value={bk} onChange={(e) => setBk(e.target.value)} data-testid="adm-bonus-kerajinan" />
              </Field>
              <label style={{ gridColumn: "1 / -1", display: "flex", gap: 10, alignItems: "flex-start", fontSize: 12.5, color: "var(--text-2)", cursor: "pointer" }}>
                <input type="checkbox" checked={bayar} onChange={(e) => setBayar(e.target.checked)} data-testid="adm-bonus-bayar" style={{ marginTop: 3 }} />
                <span><b>Driver borongan: catat bonus harian ke antrean pembayaran.</b> Tiap foto checkpoint yang masuk otomatis jadi tagihan bonus di menu Insentif Driver (kamu cek foto, lalu bayar manual).</span>
              </label>
            </div>
          )}
        </div>
        <div className="adm-modal-foot">
          <button className="adm-btn adm-btn-ghost" onClick={onClose} disabled={submitting}>Batal</button>
          <button className="adm-btn adm-btn-gold" onClick={submit} disabled={submitting || loading} data-testid="adm-bonus-submit">
            {submitting ? "Menyimpan..." : "Simpan"}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ════════════════════════════════════════
   INVOICE MODAL
════════════════════════════════════════ */
function InvoiceModal({ order, headers, onClose, onPrint, onSave, onImage }) {
  const [tplF, setTplF] = useFakturTpl();
  const [bankF, setBankF] = useState("bca");
  const [imgBusy, setImgBusy] = useState(false);
  const todayIso = new Date().toISOString().slice(0, 10);
  // Cargo (barang/kargo umum) vs kendaraan. Cargo dikenali dari isi_kiriman terisi
  // atau shipment_type/jenis_kiriman = cargo → invoice pakai deskripsi cargo, bukan nopol/rangka.
  const isCargo = !!(String(order.isi_kiriman || "").trim())
    || ["cargo", "barang"].includes(String(order.shipment_type || order.jenis_kiriman || order.tipe_kiriman || "").toLowerCase());
  // Unit dari PO (F1). Cargo = 1 baris jasa. Fallback 1 unit legacy kalau belum ada units[].
  const orderUnits = isCargo
    ? [{ unit_id: "cargo", cargo: true, status_invoice: order.status_invoice || "Belum Ditagih" }]
    : (Array.isArray(order.units) && order.units.length)
      ? order.units
      : [{ unit_id: "legacy", vehicle_type: order.vehicle_type, tipe_model: order.tipe_model, nopol: order.nopol, no_rangka: order.no_rangka, warna: order.warna, tahun: order.tahun, status_invoice: "Belum Ditagih" }];
  const [rows, setRows] = useState(() => orderUnits.map((u) => ({
    unit_id: u.unit_id,
    // unit yang sudah diinvoice default TIDAK dicentang (cegah dobel)
    checked: (u.status_invoice || "Belum Ditagih") === "Belum Ditagih",
    harga: "",
    po: (u.customer_po_number || "").toString(),  // No. PO Customer per unit (opsional)
    ins: "",                                       // Nilai pertanggungan asuransi per unit (opsional)
    tambah: "",                                    // Biaya tambahan per unit (mis. Self Loader), ikut penawaran; masuk total & pembukuan
    tambahNama: "Self Loader",
  })));
  const [insRate, setInsRate] = useState("0.15");  // rate asuransi (%), sama untuk semua unit
  const [withTax, setWithTax] = useState(true);
  const [taxInclusive, setTaxInclusive] = useState(false); // true = harga SUDAH termasuk 1.1% (pajak dipecah dari dalam)
  const [withPph23, setWithPph23] = useState(true); // potong PPh 23 (2%) dari DPP
  const [jatuhTempo, setJatuhTempo] = useState(todayIso);
  const [tanggalInvoice, setTanggalInvoice] = useState(todayIso); // tanggal di invoice (bisa disamain dgn tgl pajak)
  const [noPoPelanggan, setNoPoPelanggan] = useState(""); // No. PO Pelanggan (opsional) — tampil di header invoice, menggantikan Metode Pembayaran
  const [noInvoiceManual, setNoInvoiceManual] = useState(""); // No. Invoice manual (opsional) — samain dgn faktur pajak yg sudah terbit
  const [pesan, setPesan] = useState("");
  const [ttdNama, setTtdNama] = useState("");
  const [ttdJabatan, setTtdJabatan] = useState("Finance & Accounting Controller");
  const [stempel, setStempel] = useState(null); // dataURL gambar stempel/ttd digital

  const onStempel = (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    if (!f.type.startsWith("image/")) { alert("Stempel harus berupa gambar (PNG/JPG)."); return; }
    if (f.size > 3 * 1024 * 1024) { alert("Ukuran gambar maksimal 3MB."); return; }
    const r = new FileReader();
    r.onload = () => setStempel(r.result);
    r.readAsDataURL(f);
  };

  const hargaNum = (s) => parseInt(String(s || "").replace(/[^0-9]/g, ""), 10) || 0;
  const setRow = (i, patch) => setRows((rs) => rs.map((r, x) => x === i ? { ...r, ...patch } : r));
  const unitKet = (u) => {
    const rute = `(${order.asal_kota || "—"}–${order.tujuan_kota || "—"})`;
    if (u.cargo || isCargo) {
      const p = parseFloat(order.panjang), l = parseFloat(order.lebar), t = parseFloat(order.tinggi);
      const m3 = (p > 0 && l > 0 && t > 0) ? ((p * l * t) / 1_000_000).toFixed(3) : "";
      const detail = [
        order.jumlah_colly ? `${order.jumlah_colly} colly` : "",
        order.berat ? `${order.berat} kg` : "",
        m3 ? `${m3} m³` : "",
      ].filter(Boolean).join(" · ");
      return `${order.isi_kiriman || "Cargo / Barang"} ${rute}${detail ? `<br>${detail}` : ""}`;
    }
    const veh = `${u.vehicle_type || ""}${u.tipe_model ? " " + u.tipe_model : ""}`.trim() || "Kendaraan";
    const rangka = u.no_rangka ? `<br>No. Rangka: ${u.no_rangka}` : "";
    return ketBersih(`${veh}${u.nopol ? " " + u.nopol : ""} ${rute}${rangka}`);
  };

  // Biaya tambahan hanya dihitung kalau unitnya ikut ditagih (dicentang & harga utama terisi).
  const tambahRow = (r) => (r.checked && hargaNum(r.harga) > 0 && hargaNum(r.tambah) > 0) ? hargaNum(r.tambah) : 0;
  const subtotal = rows.reduce((s, r) => s + (r.checked ? hargaNum(r.harga) : 0) + tambahRow(r), 0);
  // taxInclusive: harga yg diketik SUDAH termasuk 1.1% → pajak dipecah dari dalam (Total = subtotal).
  // else (default): 1.1% ditambah di atas harga (Total = subtotal + ppn).
  const dpp = withTax && taxInclusive ? Math.round(subtotal / 1.011) : subtotal;
  const ppn = !withTax ? 0 : (taxInclusive ? subtotal - dpp : Math.round(subtotal * 0.011));
  const pph23 = withPph23 ? Math.round(dpp * 0.02) : 0;
  // Asuransi: premi per unit = nilai × rate%, dibulatkan per unit; hanya unit yang dicentang & berharga.
  // DI LUAR PPN/PPh, ditambahkan ke total (sama dengan Penawaran & Invoice Gabungan).
  const rateNum = (() => { const v = parseFloat(String(insRate).replace(",", ".")); return Number.isFinite(v) && v >= 0 ? v : 0.15; })();
  const premiRow = (r) => (r.checked && hargaNum(r.harga) > 0 && hargaNum(r.ins) > 0) ? Math.round(hargaNum(r.ins) * rateNum / 100) : 0;
  const premiTotal = rows.reduce((s, r) => s + premiRow(r), 0);
  const anyIns = rows.some((r) => hargaNum(r.ins) > 0);
  const total = (taxInclusive ? subtotal : subtotal + ppn) - pph23 + premiTotal;
  const checkedCount = rows.filter((r) => r.checked && hargaNum(r.harga) > 0).length;
  const fRp = (n) => "Rp " + n.toLocaleString("id-ID");

  // Baris tambahan (mis. Self Loader) = baris tersendiri tepat di bawah baris unitnya, bertanda `tambahan`
  // (tidak dianggap harga ongkir per unit di Daftar Harga). Tanpa No. Rangka supaya tidak tertukar dengan baris utama.
  const unitNama = (u) => (u.cargo || isCargo) ? (order.isi_kiriman || "Cargo / Barang")
    : `${u.vehicle_type || ""}${u.tipe_model ? " " + u.tipe_model : ""}${u.nopol ? " " + u.nopol : ""}`.trim() || "Kendaraan";
  const buildLines = () => rows
    .map((r, i) => ({ r, u: orderUnits[i] }))
    .filter(({ r }) => r.checked && hargaNum(r.harga) > 0)
    .flatMap(({ r, u }) => {
      const utama = { nama: isCargo ? "Jasa Pengiriman Cargo" : "Jasa Pengiriman", ket: unitKet(u), qty: 1, harga: hargaNum(r.harga), customer_po_number: (r.po || "").trim() || null,
        ...(hargaNum(r.ins) > 0 ? { ins_nilai: hargaNum(r.ins) } : {}) };
      if (tambahRow(r) <= 0) return [utama];
      const nm = String(r.tambahNama || "").trim() || "Biaya Tambahan";
      return [utama, { nama: nm, ket: `+ ${nm} — ${unitNama(u)}`, qty: 1, harga: tambahRow(r), customer_po_number: null, tambahan: true }];
    });
  const buildExtra = () => ({ jatuhTempo, tanggalInvoice, no_po_pelanggan: noPoPelanggan.trim() || undefined, pesan, ttdNama, ttdJabatan, stempel, taxInclusive, withPph23, insRate: rateNum, no_invoice: noInvoiceManual.trim() || undefined, template: tplF, bank: bankF });
  const markInvoiced = () => {
    const ids = rows.filter((r) => r.checked && hargaNum(r.harga) > 0 && r.unit_id !== "legacy" && r.unit_id !== "cargo").map((r) => r.unit_id);
    if (ids.length && headers) axios.post(`${API}/admin/orders/${order.order_id}/units/mark-invoiced`, { unit_ids: ids }, { headers }).catch(() => {});
  };

  const submit = () => {
    const lines = buildLines();
    if (!lines.length) return;
    // Buka jendela cetak DULU di dalam gesture klik (kalau di-await, mobile blokir popup).
    onPrint(lines, withTax, buildExtra());
    markInvoiced();
  };

  const doPreview = () => {
    const lines = buildLines();
    if (!lines.length) return;
    previewInvoiceDoc(lines, withTax, { ...buildExtra(), customer_nama: order.customer_nama, order_id: order.order_id });
  };
  const doImage = async () => {
    const lines = buildLines();
    if (!lines.length) return;
    setImgBusy(true);
    try { const ok = await onImage(lines, withTax, buildExtra()); if (ok) markInvoiced(); }
    catch (e) { if (!(e && e.pwBatal)) alert("Gagal membuat gambar. Coba lagi."); }
    setImgBusy(false);
  };
  const [saving, setSaving] = useState(false);
  const saveOnly = async () => {
    const lines = buildLines();
    if (!lines.length) return;
    setSaving(true);
    try { await onSave(lines, withTax, buildExtra()); markInvoiced(); }
    finally { setSaving(false); }
  };

  return createPortal((
    <div className="adm-vars">
    <div className="adm-modal-bg" onClick={onClose} data-testid="adm-invoice-modal">
      <div className="adm-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 460 }}>
        <div className="adm-modal-head">
          <div>
            <div className="adm-modal-title">🧾 Buat Invoice</div>
            <div className="adm-modal-sub">{order.order_id} &middot; {order.customer_nama || "—"}</div>
          </div>
          <button className="adm-modal-close" onClick={onClose} aria-label="Tutup">✕</button>
        </div>
        <div className="adm-modal-body">
          <div className="adm-modal-info" style={{ marginBottom: 14 }}>
            {order.asal_kota || "—"} &rarr; {order.tujuan_kota || "—"} · <strong>{orderUnits.length} unit</strong> di PO ini
          </div>
          <div style={{ fontSize: 12, color: "var(--text-3)", fontWeight: 700, marginBottom: 8 }}>Unit yang Ditagih &amp; Harga (per unit)</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 16 }}>
            {rows.map((r, i) => {
              const u = orderUnits[i];
              const invoiced = (u.status_invoice || "Belum Ditagih") !== "Belum Ditagih";
              return (
                <div key={u.unit_id} className="adm-invu" data-testid={`adm-invu-${i}`}>
                  <input type="checkbox" checked={r.checked} onChange={(e) => setRow(i, { checked: e.target.checked })} data-testid={`adm-invu-check-${i}`} style={{ width: 16, height: 16, accentColor: "#58a6ff", flexShrink: 0 }} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 12.5, fontWeight: 700, color: "var(--text)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                      {i + 1}. {(u.cargo || isCargo) ? (order.isi_kiriman || "Cargo / Barang") : `${u.vehicle_type || "—"}${u.tipe_model ? ` · ${u.tipe_model}` : ""}`}
                      {invoiced && <span style={{ marginLeft: 6, fontSize: 9, fontWeight: 800, color: "var(--gold-xl)", background: "var(--gold-bg)", padding: "1px 6px", borderRadius: 4 }}>SUDAH DIINVOICE</span>}
                    </div>
                    <div style={{ fontSize: 10.5, color: "var(--text-mute)", fontFamily: "var(--mono)" }}>
                      {(u.cargo || isCargo)
                        ? [order.jumlah_colly ? `${order.jumlah_colly} colly` : "", order.berat ? `${order.berat} kg` : ""].filter(Boolean).join(" · ") || "cargo"
                        : `${u.nopol || "nopol —"}${u.no_rangka ? ` · ${u.no_rangka}` : ""}`}
                    </div>
                  </div>
                  <div className="adm-invu-harga">
                    <span>Rp</span>
                    <input inputMode="numeric" value={r.harga ? hargaNum(r.harga).toLocaleString("id-ID") : ""} placeholder="0"
                      onChange={(e) => setRow(i, { harga: e.target.value, checked: hargaNum(e.target.value) > 0 ? true : r.checked })} data-testid={`adm-invu-harga-${i}`} />
                  </div>
                  <input type="text" className="adm-input" style={{ flexBasis: "100%", fontSize: 12, padding: "7px 9px" }}
                    value={r.po} onChange={(e) => setRow(i, { po: e.target.value })}
                    placeholder="No. PO Customer (opsional) — kosongkan jika tanpa PO" data-testid={`adm-invu-po-${i}`} />
                  <div style={{ flexBasis: "100%", display: "flex", alignItems: "center", gap: 8 }}>
                    <span style={{ fontSize: 11, color: "var(--text-3)", fontWeight: 700, whiteSpace: "nowrap" }}>🛡️ Nilai asuransi Rp</span>
                    <input inputMode="numeric" className="adm-input" style={{ flex: 1, fontSize: 12, padding: "7px 9px", textAlign: "right" }}
                      value={r.ins ? hargaNum(r.ins).toLocaleString("id-ID") : ""} placeholder="0 = tanpa asuransi"
                      onChange={(e) => setRow(i, { ins: e.target.value })} data-testid={`adm-invu-ins-${i}`} />
                    <span style={{ fontSize: 11, color: "var(--text-mute)", whiteSpace: "nowrap", minWidth: 84, textAlign: "right" }} data-testid={`adm-invu-premi-${i}`}>{premiRow(r) > 0 ? `Premi ${fRp(premiRow(r))}` : ""}</span>
                  </div>
                  {!(u.cargo || isCargo) && (
                    <div style={{ flexBasis: "100%", display: "flex", alignItems: "center", gap: 8 }}>
                      <span style={{ fontSize: 11, color: "var(--text-3)", fontWeight: 700, whiteSpace: "nowrap" }}>➕ Biaya tambahan</span>
                      <input type="text" className="adm-input" style={{ flex: 1, minWidth: 0, fontSize: 12, padding: "7px 9px" }}
                        value={r.tambahNama} onChange={(e) => setRow(i, { tambahNama: e.target.value })}
                        placeholder="contoh: Self Loader" data-testid={`adm-invu-tambah-nama-${i}`} />
                      <span style={{ fontSize: 11, color: "var(--text-3)", fontWeight: 700 }}>Rp</span>
                      <input inputMode="numeric" className="adm-input" style={{ width: 110, fontSize: 12, padding: "7px 9px", textAlign: "right" }}
                        value={r.tambah ? hargaNum(r.tambah).toLocaleString("id-ID") : ""} placeholder="0"
                        onChange={(e) => setRow(i, { tambah: e.target.value })} data-testid={`adm-invu-tambah-${i}`} />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          <div style={{ fontSize: 10.5, color: "var(--text-mute)", marginTop: -8, marginBottom: 16 }}>
            ➕ <b>Biaya tambahan</b> (mis. Self Loader, sesuai penawaran) jadi baris tersendiri di bawah unitnya, ikut dihitung di subtotal, pajak, dan total, jadi otomatis masuk pembukuan. Kosongkan kalau tidak ada.<br />
            💡 Isi <b>No. PO Customer</b> kalau transaksi pakai PO — otomatis muncul di invoice sebagai pengganti "Jasa Pengiriman". Kosongkan kalau tanpa PO. Tak perlu pilih Retail/Corporate.
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: -6, marginBottom: 16, flexWrap: "wrap" }}>
            <span style={{ fontSize: 12, color: "var(--text-3)", fontWeight: 700 }}>🛡️ Rate asuransi (%)</span>
            <input className="adm-input" inputMode="decimal" style={{ width: 80, fontSize: 12, padding: "6px 8px", textAlign: "right" }} value={insRate}
              onChange={(e) => setInsRate(e.target.value)} data-testid="adm-invoice-ins-rate" />
            <span style={{ fontSize: 10.5, color: "var(--text-mute)", flex: 1, minWidth: 180 }}>Premi = nilai asuransi × rate, per unit. Tidak kena PPN/PPh, ditambahkan ke total. Unit tanpa nilai = tanpa asuransi.</span>
          </div>
          <div style={{ display: "flex", gap: 10, marginBottom: 14 }}>
            <label style={{ flex: 1 }}>
              <span style={{ display: "block", fontSize: 12, color: "var(--text-3)", marginBottom: 5, fontWeight: 700 }}>Tanggal Invoice</span>
              <input type="date" className="adm-input" value={tanggalInvoice} onChange={(e) => setTanggalInvoice(e.target.value)} data-testid="adm-invoice-tanggal" />
            </label>
            <label style={{ flex: 1 }}>
              <span style={{ display: "block", fontSize: 12, color: "var(--text-3)", marginBottom: 5, fontWeight: 700 }}>Jatuh Tempo</span>
              <input type="date" className="adm-input" value={jatuhTempo} onChange={(e) => setJatuhTempo(e.target.value)} data-testid="adm-invoice-tempo" />
            </label>
            <label style={{ flex: 1 }}>
              <span style={{ display: "block", fontSize: 12, color: "var(--text-3)", marginBottom: 5, fontWeight: 700 }}>No. PO Pelanggan</span>
              <input type="text" className="adm-input" value={noPoPelanggan} onChange={(e) => setNoPoPelanggan(e.target.value)} placeholder="opsional" data-testid="adm-invoice-no-po" />
            </label>
          </div>
          <label style={{ display: "block", marginBottom: 14 }}>
            <span style={{ display: "block", fontSize: 12, color: "var(--text-3)", marginBottom: 5, fontWeight: 700 }}>No. Invoice / Faktur (manual — opsional)</span>
            <input type="text" className="adm-input" value={noInvoiceManual} onChange={(e) => setNoInvoiceManual(e.target.value)} placeholder="Kosongkan = nomor otomatis. Isi untuk samakan dgn faktur pajak / revisi." data-testid="adm-invoice-nomanual" />
            <span style={{ display: "block", fontSize: 10.5, color: "var(--text-mute)", marginTop: 5 }}>Buat revisi / samakan dengan faktur pajak yang sudah terbit, ketik nomornya di sini.</span>
          </label>
          <label style={{ display: "block", marginBottom: 14 }}>
            <span style={{ display: "block", fontSize: 12, color: "var(--text-3)", marginBottom: 5, fontWeight: 700 }}>Pesan / Catatan (opsional)</span>
            <textarea className="adm-input" rows={3} style={{ resize: "vertical", fontFamily: "inherit" }} value={pesan} onChange={(e) => setPesan(e.target.value)} placeholder={"Satu baris = satu poin. Contoh:\nDoor to door\nTujuan: site STP Km 35, Kalteng"} data-testid="adm-invoice-pesan" />
          </label>

          {/* ── Penandatangan + stempel digital ── */}
          <div style={{ borderTop: "1px solid var(--border)", paddingTop: 12, marginBottom: 14 }}>
            <div style={{ fontSize: 12, color: "var(--text-3)", fontWeight: 700, marginBottom: 8 }}>Penandatangan</div>
            <div style={{ display: "flex", gap: 10, marginBottom: 10 }}>
              <label style={{ flex: 1 }}>
                <span style={{ display: "block", fontSize: 11, color: "var(--text-mute)", marginBottom: 5, fontWeight: 600 }}>Nama</span>
                <input type="text" className="adm-input" value={ttdNama} onChange={(e) => setTtdNama(e.target.value)} placeholder="contoh: Ulpah" data-testid="adm-invoice-ttd-nama" />
              </label>
              <label style={{ flex: 1 }}>
                <span style={{ display: "block", fontSize: 11, color: "var(--text-mute)", marginBottom: 5, fontWeight: 600 }}>Jabatan</span>
                <input type="text" className="adm-input" value={ttdJabatan} onChange={(e) => setTtdJabatan(e.target.value)} placeholder="contoh: Finance & Accounting Controller" data-testid="adm-invoice-ttd-jabatan" />
              </label>
            </div>
            <span style={{ display: "block", fontSize: 11, color: "var(--text-mute)", marginBottom: 5, fontWeight: 600 }}>Stempel / Tanda Tangan Digital (opsional — PNG/JPG)</span>
            {stempel ? (
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <img src={stempel} alt="stempel" style={{ height: 60, borderRadius: 6, border: "1px solid var(--border)", background: "#fff", padding: 4 }} />
                <button className="adm-btn adm-btn-sm adm-btn-danger" onClick={() => setStempel(null)} data-testid="adm-invoice-stempel-clear">Hapus stempel</button>
              </div>
            ) : (
              <input type="file" accept="image/*" className="adm-input" onChange={onStempel} data-testid="adm-invoice-stempel" />
            )}
            <div style={{ fontSize: 10.5, color: "var(--text-mute)", marginTop: 6 }}>Disarankan gambar latar transparan (PNG). Muncul di atas nama penandatangan pada invoice.</div>
          </div>
          <label style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10, cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={withTax}
              onChange={(e) => setWithTax(e.target.checked)}
              style={{ accentColor: "#58a6ff", width: 16, height: 16 }}
              data-testid="adm-invoice-tax"
            />
            <span>Kenakan PPN Logistik (1.1%)</span>
          </label>
          {withTax && (
            <label style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 16, cursor: "pointer", paddingLeft: 26 }}>
              <input
                type="checkbox"
                checked={taxInclusive}
                onChange={(e) => setTaxInclusive(e.target.checked)}
                style={{ accentColor: "#58a6ff", width: 16, height: 16 }}
                data-testid="adm-invoice-tax-inclusive"
              />
              <span style={{ fontSize: 13 }}>Harga sudah termasuk pajak 1.1% <span style={{ color: "var(--text-mute)" }}>(pajak dipecah dari dalam, total nggak nambah)</span></span>
            </label>
          )}
          <label style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 16, cursor: "pointer" }}>
            <input type="checkbox" checked={withPph23} onChange={(e) => setWithPph23(e.target.checked)} style={{ accentColor: "#58a6ff", width: 16, height: 16 }} data-testid="adm-invoice-pph23" />
            <span>Potong PPh 23 (2%) <span style={{ color: "var(--text-mute)", fontSize: 12 }}>(dipotong dari DPP)</span></span>
          </label>
          {subtotal > 0 && (
            <div style={{ border: "1px solid var(--border)", borderRadius: 8, padding: "10px 14px", fontSize: 13 }}>
              <div style={{ display: "flex", justifyContent: "space-between", padding: "3px 0", color: "var(--text-3)" }}><span>{withTax && taxInclusive ? `DPP (${checkedCount} unit)` : `Subtotal (${checkedCount} unit)`}</span><span>{fRp(withTax && taxInclusive ? dpp : subtotal)}</span></div>
              <div style={{ display: "flex", justifyContent: "space-between", padding: "3px 0", color: "var(--text-3)" }}><span>PPN 1.1%{withTax && taxInclusive ? " (termasuk)" : ""}</span><span>{withTax ? fRp(ppn) : "—"}</span></div>
              {withPph23 && <div style={{ display: "flex", justifyContent: "space-between", padding: "3px 0", color: "#e6a23c" }}><span>Potongan PPh 23 (2%)</span><span>- {fRp(pph23)}</span></div>}
              {anyIns && <div style={{ display: "flex", justifyContent: "space-between", padding: "3px 0", color: "var(--text-3)" }}><span>Premi Asuransi ({rateNum}%, di luar pajak)</span><span>{fRp(premiTotal)}</span></div>}
              <div style={{ display: "flex", justifyContent: "space-between", padding: "5px 0 0", marginTop: 4, borderTop: "1px solid var(--border)", fontWeight: 800 }}><span>Total Tagihan</span><span>{fRp(total)}</span></div>
            </div>
          )}
        </div>
        <FakturTplBar tpl={tplF} setTpl={setTplF} bank={bankF} setBank={setBankF} onPreview={doPreview} onImage={doImage} busy={imgBusy} disabled={checkedCount === 0} />
        <div className="adm-modal-foot">
          <button className="adm-btn adm-btn-ghost" onClick={onClose}>Batal</button>
          <button className="adm-btn adm-btn-green" onClick={saveOnly} disabled={checkedCount === 0 || saving} data-testid="adm-invoice-save">
            {saving ? "Menyimpan…" : "💾 Simpan"}
          </button>
          <button className="adm-btn adm-btn-blue" onClick={submit} disabled={checkedCount === 0} data-testid="adm-invoice-submit">
            {`Cetak Invoice${checkedCount > 1 ? ` (${checkedCount} unit)` : ""}`}
          </button>
        </div>
      </div>
    </div>
    </div>
  ), document.body);
}

/* ════════════════════════════════════════
   JADWAL PENGIRIMAN MODAL — tarik unit dari PO, isi kapal/ETD, cetak A4
════════════════════════════════════════ */
function jpAddDays(iso, n) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso) || !n) return "";
  const dt = new Date(iso + "T00:00:00"); dt.setDate(dt.getDate() + Number(n));
  return dt.toISOString().slice(0, 10);
}
function jpFmt(iso) { if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return "—"; const [y, m, d] = iso.split("-"); return `${d}-${m}-${y}`; }

function JadwalModal({ order, headers, onClose, onPrint }) {
  const units = (Array.isArray(order.units) && order.units.length) ? order.units : [];
  const [pelabuhanAsal, setPelabuhanAsal] = useState(order.pelabuhan_asal || order.asal_kota || "");
  const [tanggalSiap, setTanggalSiap] = useState(order.tanggal_siap || order.pickup_date || "");
  const [catatan, setCatatan] = useState(order.catatan_jadwal || "");
  const [rows, setRows] = useState(() => units.map((u) => ({
    unit_id: u.unit_id, tujuan: u.tujuan || "", no_mesin: u.no_mesin || "",
    nama_kapal: u.nama_kapal || "", etd: u.etd || "", transit_hari: u.transit_hari || "",
    serah_terima: u.serah_terima || "",
  })));
  const [bulk, setBulk] = useState({ nama_kapal: "", etd: "", transit_hari: "" });
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");

  const setRow = (i, patch) => setRows((rs) => rs.map((r, x) => x === i ? { ...r, ...patch } : r));
  const applyBulk = () => setRows((rs) => rs.map((r) => ({
    ...r,
    nama_kapal: bulk.nama_kapal || r.nama_kapal,
    etd: bulk.etd || r.etd,
    transit_hari: bulk.transit_hari !== "" ? bulk.transit_hari : r.transit_hari,
  })));

  const payload = () => ({
    tanggal_siap: tanggalSiap || "", catatan_jadwal: catatan || "", pelabuhan_asal: pelabuhanAsal || "",
    units: rows.map((r) => ({ unit_id: r.unit_id, tujuan: r.tujuan, no_mesin: r.no_mesin, nama_kapal: r.nama_kapal, etd: r.etd, transit_hari: parseInt(r.transit_hari, 10) || 0, serah_terima: r.serah_terima || "" })),
  });

  const save = async () => {
    setSaving(true); setErr("");
    try { await axios.patch(`${API}/admin/orders/${order.order_id}/jadwal`, payload(), { headers }); }
    catch (e) { setErr(e?.response?.data?.detail || "Gagal menyimpan jadwal."); setSaving(false); return false; }
    setSaving(false); return true;
  };

  const printRows = () => units.map((u, i) => ({
    ...u,
    tujuan: rows[i]?.tujuan || u.tujuan,
    no_mesin: rows[i]?.no_mesin || u.no_mesin,
    nama_kapal: rows[i]?.nama_kapal || "",
    etd: rows[i]?.etd || "",
    transit_hari: parseInt(rows[i]?.transit_hari, 10) || 0,
    serah_terima: rows[i]?.serah_terima || "",
  }));

  const doPrint = () => {
    // Cetak dulu di dalam gesture klik (mobile blokir popup kalau nunggu await), simpan di belakang layar.
    onPrint({ tanggal_siap: tanggalSiap, catatan_jadwal: catatan, pelabuhan_asal: pelabuhanAsal }, printRows());
    save();
    onClose();
  };

  if (!units.length) {
    return createPortal((
      <div className="adm-vars">
      <div className="adm-modal-bg" onClick={onClose}>
        <div className="adm-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 420 }}>
          <div className="adm-modal-head"><div className="adm-modal-title">🚢 Jadwal Pengiriman</div><button className="adm-modal-close" onClick={onClose}>✕</button></div>
          <div className="adm-modal-body"><div style={{ fontSize: 13, color: "var(--text-mute)" }}>PO ini belum punya unit. Tidak ada yang bisa dijadwalkan.</div></div>
        </div>
      </div>
      </div>
    ), document.body);
  }

  return createPortal((
    <div className="adm-vars">
    <div className="adm-modal-bg" onClick={onClose} data-testid="adm-jadwal-modal">
      <div className="adm-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 720 }}>
        <div className="adm-modal-head">
          <div>
            <div className="adm-modal-title">🚢 Jadwal Pengiriman</div>
            <div className="adm-modal-sub">{order.order_id} · {order.customer_nama || "—"} · {units.length} unit</div>
          </div>
          <button className="adm-modal-close" onClick={onClose} aria-label="Tutup">✕</button>
        </div>
        <div className="adm-modal-body">
          {err && <div className="t360-fin-err" style={{ marginBottom: 12 }}>{err}</div>}

          <div style={{ display: "flex", gap: 10, marginBottom: 12, flexWrap: "wrap" }}>
            <label style={{ flex: 1, minWidth: 150 }}>
              <span style={{ display: "block", fontSize: 11, color: "var(--text-mute)", marginBottom: 5, fontWeight: 700 }}>Pelabuhan Asal</span>
              <input className="adm-input" value={pelabuhanAsal} onChange={(e) => setPelabuhanAsal(e.target.value)} placeholder="Pelabuhan Surabaya" data-testid="adm-jadwal-asal" />
            </label>
            <label style={{ flex: 1, minWidth: 150 }}>
              <span style={{ display: "block", fontSize: 11, color: "var(--text-mute)", marginBottom: 5, fontWeight: 700 }}>Tanggal Siap Unit</span>
              <input type="date" className="adm-input" value={tanggalSiap} onChange={(e) => setTanggalSiap(e.target.value)} data-testid="adm-jadwal-siap" />
            </label>
          </div>

          <div className="jm-list">
            {rows.map((r, i) => {
              const u = units[i];
              const eta = jpAddDays(r.etd, parseInt(r.transit_hari, 10) || 0);
              return (
                <div key={r.unit_id} className="jm-unit" data-testid={`adm-jadwal-unit-${i}`}>
                  <div className="jm-unit-hd">{i + 1}. {u.vehicle_type || "—"}{u.tipe_model ? ` · ${u.tipe_model}` : ""} <span className="jm-nopol">{u.nopol || "nopol —"}</span></div>
                  <div className="jm-grid">
                    <label>Tujuan<input className="adm-input" value={r.tujuan} onChange={(e) => setRow(i, { tujuan: e.target.value.toUpperCase() })} placeholder={order.tujuan_kota || "kota tujuan"} data-testid={`adm-jadwal-tujuan-${i}`} /></label>
                    <label>No. Mesin<input className="adm-input" value={r.no_mesin} onChange={(e) => setRow(i, { no_mesin: e.target.value.toUpperCase() })} placeholder="2GDXXXX" data-testid={`adm-jadwal-mesin-${i}`} /></label>
                    <label>Nama Kapal<input list="kapal-dl" className="adm-input" value={r.nama_kapal} onChange={(e) => setRow(i, { nama_kapal: e.target.value })} placeholder="Serasi V" /></label>
                    <label>Kapal Berangkat<input type="date" className="adm-input" value={r.etd} onChange={(e) => setRow(i, { etd: e.target.value })} /></label>
                    <label>Transit (hr)<input inputMode="numeric" className="adm-input" value={r.transit_hari} onChange={(e) => setRow(i, { transit_hari: e.target.value.replace(/\D/g, "") })} placeholder="4" /></label>
                    <div className="jm-eta">Estimasi Tiba<b>{eta ? jpFmt(eta) : "—"}</b></div>
                    <label>Serah Terima<input type="date" className="adm-input" value={r.serah_terima || ""} onChange={(e) => setRow(i, { serah_terima: e.target.value })} /></label>
                  </div>
                </div>
              );
            })}
          </div>

          <label style={{ display: "block", marginTop: 12 }}>
            <span style={{ display: "block", fontSize: 11, color: "var(--text-mute)", marginBottom: 5, fontWeight: 700 }}>Catatan Jadwal (opsional)</span>
            <input className="adm-input" value={catatan} onChange={(e) => setCatatan(e.target.value)} placeholder="mis. muat di gudang Tanjung Perak" data-testid="adm-jadwal-catatan" />
          </label>
          <div style={{ fontSize: 10.5, color: "var(--text-mute)", marginTop: 8, lineHeight: 1.5 }}>
            ⚓ Estimasi Tiba dihitung <b>sejak kapal berangkat</b> (ETD + transit), bukan dari serah terima di pelabuhan. Catatan ini tercetak di dokumen.
          </div>
        </div>
        <div className="adm-modal-foot">
          <button className="adm-btn adm-btn-ghost" onClick={onClose}>Tutup</button>
          <button className="adm-btn" onClick={save} disabled={saving} data-testid="adm-jadwal-save">{saving ? "…" : "Simpan"}</button>
          <button className="adm-btn adm-btn-gold" onClick={doPrint} disabled={saving} data-testid="adm-jadwal-print">🖨️ Simpan &amp; Cetak</button>
        </div>
      </div>
    </div>
    </div>
  ), document.body);
}

/* ════════════════════════════════════════
   KONTAK — buku alamat Pelanggan & Supplier. Disimpan lokal di browser admin
   (localStorage) supaya jalan tanpa deploy backend. Bisa tarik pelanggan dari
   PO & supplier dari modul Supplier, tambah/edit/hapus manual, dan otomatis
   kasih notif kalau ada nama yang kemungkinan dobel.
════════════════════════════════════════ */
const KONTAK_LS_KEY = "aal_contacts_v1";
function loadContacts() { try { const a = JSON.parse(localStorage.getItem(KONTAK_LS_KEY) || "[]"); return Array.isArray(a) ? a : []; } catch { return []; } }
function saveContacts(a) { try { localStorage.setItem(KONTAK_LS_KEY, JSON.stringify(a)); } catch {} }
function normName(s) { return String(s || "").toLowerCase().replace(/[.,]/g, "").replace(/\s+/g, " ").trim(); }
// Buang kata generik (PT/CV/Tbk/dst) biar banding nama fokus ke inti —
// "PT Transkon" vs "PT Transkon Jaya Tbk" jadi kedeteksi MIRIP.
function stripBiz(s) { return normName(s).replace(/\b(pt|cv|ud|tbk|persero|the)\b/g, " ").replace(/\s+/g, " ").trim(); }
function similarName(a, b) {
  const A = stripBiz(a), B = stripBiz(b);
  if (!A || !B) return false;
  if (A === B) return true;
  if (A.length >= 4 && B.length >= 4 && (A.includes(B) || B.includes(A))) return true;
  const ta = A.split(" ").filter((w) => w.length >= 3);
  const tb = B.split(" ").filter((w) => w.length >= 3);
  if (ta.length && tb.length) {
    const [small, bigSet] = ta.length <= tb.length ? [ta, new Set(tb)] : [tb, new Set(ta)];
    if (small.every((w) => bigSet.has(w))) return true; // semua kata inti yg lebih pendek ada di yg panjang
  }
  return false;
}
const KONTAK_EMPTY = { nama: "", perusahaan: "", no_hp: "", email: "", alamat: "", npwp: "", catatan: "" };

function KontakBox({ headers }) {
  const [all, setAll] = useState([]);
  const [jenis, setJenis] = useState("pelanggan");
  const [search, setSearch] = useState("");
  const [edit, setEdit] = useState(null); // null | {id?, ...fields}
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState("");
  const [serverMode, setServerMode] = useState(null); // null=cek, true=server, false=lokal
  const flash = (m, ms = 2600) => { setToast(m); setTimeout(() => setToast(""), ms); };
  const persistLocal = (next) => { setAll(next); saveContacts(next); };

  // Saat mount: coba server dulu. Kalau backend belum ada → fallback lokal.
  useEffect(() => {
    let alive = true;
    axios.get(`${API}/admin/contacts`, { headers })
      .then((r) => { if (!alive) return; setServerMode(true); setAll(r.data?.items || []); })
      .catch(() => { if (!alive) return; setServerMode(false); setAll(loadContacts()); });
    return () => { alive = false; };
  }, [headers]);

  const reloadServer = async () => { const r = await axios.get(`${API}/admin/contacts`, { headers }); setAll(r.data?.items || []); };

  const list = useMemo(() => {
    const q = normName(search);
    return all.filter((c) => c.jenis === jenis)
      .filter((c) => !q || normName(`${c.nama} ${c.perusahaan} ${c.no_hp} ${c.email}`).includes(q))
      .sort((a, b) => (a.nama || "").localeCompare(b.nama || "", "id"));
  }, [all, jenis, search]);

  // Deteksi dobel: nama ternormalisasi sama muncul >1x di jenis aktif
  const dupGroups = useMemo(() => {
    const map = {};
    all.filter((c) => c.jenis === jenis).forEach((c) => { const k = normName(c.nama); if (!k) return; (map[k] = map[k] || []).push(c); });
    return Object.values(map).filter((g) => g.length > 1);
  }, [all, jenis]);

  // Cari kontak existing yang namanya sama (jenis sama) — buat cegah dobel.
  const findDupContact = (nama, jns) => {
    const k = normName(nama);
    if (!k) return null;
    return all.find((c) => c.jenis === jns && normName(c.nama) === k) || null;
  };

  // Kontak dengan nama MIRIP (bukan sama persis) — cegah "PT Transkon" vs
  // "PT Transkon Jaya Tbk" jadi 2 entri beda, biar tarik data by nama konsisten.
  const findSimilarContacts = (nama, jns, excludeId) => {
    const k = normName(nama);
    if (!k) return [];
    return all.filter((c) => c.jenis === jns && c.id !== excludeId && normName(c.nama) !== k && similarName(c.nama, nama));
  };

  const saveEdit = async () => {
    const nama = (edit.nama || "").trim();
    if (!nama) { flash("Nama wajib diisi"); return; }
    const jns = edit.jenis || jenis;
    // ── Cegah dobel: kalau TAMBAH BARU & nama sudah ada, kasih notif + konfirmasi.
    //    (Penting supaya nanti semua transaksi/HPP nempel ke 1 pelanggan, bukan dobel.)
    if (!edit.id) {
      const match = findDupContact(nama, jns);
      if (match) {
        const ok = window.confirm(
          `⚠️ Kontak ${jns === "pelanggan" ? "pelanggan" : "supplier"} "${match.nama}"${match.no_hp ? ` · ${match.no_hp}` : ""} SUDAH ADA di buku kontak.\n\n` +
          `Kalau diteruskan, kontaknya jadi DOBEL.\n\n` +
          `OK = buka & edit yang sudah ada (disarankan, tidak dobel)\n` +
          `Batal = tetap tambah baru (sadar bikin dobel)`
        );
        if (ok) { setEdit({ ...match }); flash("Buka kontak yang sudah ada — edit di sini biar tidak dobel"); return; }
        // Batal → user sadar & sengaja bikin dobel: lanjut simpan.
      } else {
        // Belum ada yang sama persis, tapi mungkin MIRIP → kasih peringatan dulu.
        const sim = findSimilarContacts(nama, jns);
        if (sim.length) {
          const ok = window.confirm(
            `⚠️ Nama "${nama}" MIRIP dengan kontak yang sudah ada:\n\n` +
            sim.slice(0, 6).map((c) => `• ${c.nama}${c.no_hp ? ` · ${c.no_hp}` : ""}`).join("\n") +
            `\n\nBiar data gampang ditarik nanti (per nama pelanggan/supplier), sebaiknya pakai yang sudah ada.\n\n` +
            `OK = tetap simpan sebagai kontak BARU\n` +
            `Batal = jangan simpan dulu (cek yang sudah ada)`
          );
          if (!ok) return; // batal → biar user cek/pilih yang sudah ada
        }
      }
    }
    const payload = { nama, jenis: jns, perusahaan: edit.perusahaan || "", no_hp: edit.no_hp || "", email: edit.email || "", alamat: edit.alamat || "", npwp: edit.npwp || "", catatan: edit.catatan || "" };
    if (jns === "supplier") { payload.pic = edit.pic || ""; payload.bank = edit.bank || ""; payload.no_rekening = edit.no_rekening || ""; }
    if (serverMode) {
      try {
        if (edit.id) await axios.patch(`${API}/admin/contacts/${edit.id}`, payload, { headers });
        else await axios.post(`${API}/admin/contacts`, payload, { headers });
        await reloadServer();
        flash(edit.id ? "✓ Kontak diperbarui" : "✓ Kontak ditambah");
      } catch { flash("Gagal menyimpan ke server"); return; }
    } else {
      if (edit.id) { persistLocal(all.map((c) => c.id === edit.id ? { ...c, ...payload } : c)); flash("✓ Kontak diperbarui"); }
      else { persistLocal([...all, { id: "CT-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), ...payload }]); flash("✓ Kontak ditambah"); }
    }
    setEdit(null);
  };

  const del = async (c) => {
    if (!window.confirm(`Hapus kontak "${c.nama}"?`)) return;
    if (serverMode) {
      try { await axios.delete(`${API}/admin/contacts/${c.id}`, { headers }); await reloadServer(); flash("🗑️ Kontak dihapus"); } catch { flash("Gagal menghapus"); }
    } else { persistLocal(all.filter((x) => x.id !== c.id)); flash("🗑️ Kontak dihapus"); }
  };

  const importPelanggan = async () => {
    setBusy(true);
    try {
      if (serverMode) {
        const r = await axios.post(`${API}/admin/contacts/import-orders`, {}, { headers });
        await reloadServer();
        const d = r.data || {};
        flash(d.imported
          ? `✓ ${d.imported} pelanggan baru ditarik dari PO${d.sudah_ada ? ` (${d.sudah_ada} lainnya sudah ada)` : ""}`
          : (d.sumber
            ? `Tidak ada pelanggan baru — ${d.sumber} pelanggan di PO semuanya sudah ada di Kontak`
            : "Belum ada nama pelanggan di PO Penjualan untuk ditarik"), 6000);
      } else {
        const r = await axios.get(`${API}/admin/orders`, { headers, params: { limit: 500 } });
        const orders = r.data?.items || [];
        const existing = new Set(all.filter((c) => c.jenis === "pelanggan").map((c) => normName(c.nama)));
        const seen = {};
        orders.forEach((o) => {
          const nm = (o.customer_nama || "").trim(); if (!nm) return;
          const k = normName(nm); if (!k || existing.has(k)) return;
          const cur = seen[k];
          if (!cur) seen[k] = { nama: nm, no_hp: (o.customer_hp || "").trim(), email: (o.customer_email || "").trim() };
          else { if (nm.length > cur.nama.length) cur.nama = nm; if (!cur.no_hp) cur.no_hp = (o.customer_hp || "").trim(); if (!cur.email) cur.email = (o.customer_email || "").trim(); }
        });
        const add = Object.values(seen).map((v) => ({ id: "CT-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), jenis: "pelanggan", ...KONTAK_EMPTY, ...v }));
        if (add.length) persistLocal([...all, ...add]);
        flash(add.length ? `✓ ${add.length} pelanggan ditarik dari PO` : "Semua pelanggan sudah ada");
      }
    } catch (e) { flash(`Gagal menarik dari PO${e?.response?.status ? ` (kode ${e.response.status})` : ""} — coba lagi`, 6000); } finally { setBusy(false); }
  };

  const importSupplier = async () => {
    setBusy(true);
    try {
      if (serverMode) {
        const r = await axios.post(`${API}/admin/contacts/import-suppliers`, {}, { headers });
        await reloadServer();
        const d = r.data || {};
        flash(d.imported
          ? `✓ ${d.imported} supplier baru ditarik${d.sudah_ada ? ` (${d.sudah_ada} lainnya sudah ada)` : ""}`
          : (d.sumber
            ? `Tidak ada supplier baru — ${d.sumber} supplier di modul Supplier semuanya sudah ada di Kontak`
            : "Belum ada supplier di modul Supplier untuk ditarik"), 6000);
      } else {
        const r = await axios.get(`${API}/admin/suppliers`, { headers });
        const sups = r.data?.items || [];
        const existing = new Set(all.filter((c) => c.jenis === "supplier").map((c) => normName(c.nama)));
        const add = [];
        sups.forEach((s) => { const nm = (s.nama || "").trim(); const k = normName(nm); if (!nm || existing.has(k)) return; existing.add(k); add.push({ id: "CT-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), jenis: "supplier", ...KONTAK_EMPTY, nama: nm, no_hp: (s.no_hp || "").trim(), catatan: (s.jenis || "").trim() }); });
        if (add.length) persistLocal([...all, ...add]);
        flash(add.length ? `✓ ${add.length} supplier ditarik` : "Semua supplier sudah ada");
      }
    } catch (e) { flash(`Gagal menarik supplier${e?.response?.status ? ` (kode ${e.response.status})` : ""} — coba lagi`, 6000); } finally { setBusy(false); }
  };

  const countP = all.filter((c) => c.jenis === "pelanggan").length;
  const countS = all.filter((c) => c.jenis === "supplier").length;

  return (
    <div style={{ maxWidth: 980, margin: "0 auto" }}>
      {/* Tabs jenis */}
      <div style={{ display: "flex", gap: 8, marginBottom: 14, flexWrap: "wrap" }}>
        <button className={`adm-btn adm-btn-sm ${jenis === "pelanggan" ? "adm-btn-blue" : "adm-btn-ghost"}`} onClick={() => setJenis("pelanggan")} data-testid="kontak-tab-pelanggan">👤 Pelanggan ({countP})</button>
        <button className={`adm-btn adm-btn-sm ${jenis === "supplier" ? "adm-btn-blue" : "adm-btn-ghost"}`} onClick={() => setJenis("supplier")} data-testid="kontak-tab-supplier">🌿 Supplier ({countS})</button>
        <span style={{ marginLeft: "auto", alignSelf: "center", fontSize: 11, fontWeight: 700, color: serverMode ? "#3fb950" : "var(--text-mute)" }} data-testid="kontak-mode">
          {serverMode === null ? "…" : serverMode ? "☁️ Tersinkron (server)" : "💾 Lokal (browser ini)"}
        </span>
      </div>

      {/* Toolbar */}
      <div className="adm-card" style={{ padding: 12, marginBottom: 12, display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <input type="text" className="adm-input" style={{ flex: 1, minWidth: 180 }} placeholder="Cari nama, perusahaan, HP, email…" value={search} onChange={(e) => setSearch(e.target.value)} data-testid="kontak-search" />
        <button className="adm-btn adm-btn-sm adm-btn-gold" onClick={() => setEdit({ ...KONTAK_EMPTY })} data-testid="kontak-add">+ Tambah Kontak</button>
        {jenis === "pelanggan"
          ? <button className="adm-btn adm-btn-sm" onClick={importPelanggan} disabled={busy} data-testid="kontak-import">⬇️ Tarik dari PO</button>
          : <button className="adm-btn adm-btn-sm" onClick={importSupplier} disabled={busy} data-testid="kontak-import">⬇️ Tarik dari Supplier</button>}
      </div>

      {/* Notif dobel */}
      {dupGroups.length > 0 && (
        <div className="t360-fin-err" style={{ marginBottom: 12, background: "var(--gold-bg)", borderColor: "var(--gold-bd)", color: "var(--gold-xl)" }} data-testid="kontak-dup-warn">
          ⚠️ Ada {dupGroups.length} kemungkinan kontak dobel: {dupGroups.map((g) => `"${g[0].nama}" (${g.length}×)`).join(", ")}. Cek & hapus yang duplikat biar rapi.
        </div>
      )}

      {/* Tabel */}
      {list.length === 0 ? (
        <div className="adm-empty"><div style={{ fontWeight: 700, marginBottom: 6, color: "var(--text-2)" }}>Belum ada {jenis === "pelanggan" ? "pelanggan" : "supplier"}</div><div>Klik "Tambah Kontak" atau "{jenis === "pelanggan" ? "Tarik dari PO" : "Tarik dari Supplier"}".</div></div>
      ) : (
        <div className="adm-card" style={{ padding: 0, overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <thead>
              <tr style={{ textAlign: "left", color: "var(--text-3)", fontSize: 11.5, textTransform: "uppercase" }}>
                <th style={{ padding: "10px 12px" }}>Nama</th>
                <th style={{ padding: "10px 12px" }}>Perusahaan</th>
                <th style={{ padding: "10px 12px" }}>No. HP</th>
                <th style={{ padding: "10px 12px" }}>Email</th>
                <th style={{ padding: "10px 12px" }}>Alamat</th>
                <th style={{ padding: "10px 12px", textAlign: "right" }}>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {list.map((c) => {
                const isDup = dupGroups.some((g) => g.some((x) => x.id === c.id));
                return (
                  <tr key={c.id} style={{ borderTop: "1px solid var(--line)" }} data-testid={`kontak-row-${c.id}`}>
                    <td style={{ padding: "10px 12px", fontWeight: 700, color: "var(--text)" }}>{c.nama}{isDup && <span title="Kemungkinan dobel" style={{ marginLeft: 6 }}>⚠️</span>}</td>
                    <td style={{ padding: "10px 12px", color: "var(--text-2)" }}>{c.perusahaan || "—"}</td>
                    <td style={{ padding: "10px 12px", color: "var(--text-2)" }}>{c.no_hp || "—"}</td>
                    <td style={{ padding: "10px 12px", color: "var(--text-2)" }}>{c.email || "—"}</td>
                    <td style={{ padding: "10px 12px", color: "var(--text-2)", maxWidth: 220, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{c.alamat || "—"}</td>
                    <td style={{ padding: "10px 12px", textAlign: "right", whiteSpace: "nowrap" }}>
                      <button className="adm-btn adm-btn-sm adm-btn-ghost" onClick={() => setEdit(c)}>✏️</button>{" "}
                      <button className="adm-btn adm-btn-sm adm-btn-danger" onClick={() => del(c)} data-testid={`kontak-del-${c.id}`}>🗑️ Hapus</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Modal tambah/edit */}
      {edit && (
        <div className="adm-modal-bg" onClick={() => setEdit(null)}>
          <div className="adm-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 460 }}>
            <div className="adm-modal-head">
              <div className="adm-modal-title">{edit.id ? "✏️ Edit Kontak" : "+ Tambah Kontak"} · {jenis === "pelanggan" ? "Pelanggan" : "Supplier"}</div>
              <button className="adm-modal-close" onClick={() => setEdit(null)} aria-label="Tutup">✕</button>
            </div>
            <div className="adm-modal-body" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {(() => {
                if (edit.id) return null;
                const jns = edit.jenis || jenis;
                const match = findDupContact(edit.nama || "", jns);
                const sim = match ? [] : findSimilarContacts(edit.nama || "", jns);
                if (!match && !sim.length) return null;
                return (
                  <div style={{ background: "#2a2410", border: "1px solid #7a5c12", borderRadius: 8, padding: "9px 11px", display: "flex", flexDirection: "column", gap: 8 }} data-testid="kontak-dup-warn">
                    {match ? (
                      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                        <div style={{ fontSize: 12, color: "#e6b450", fontWeight: 700, flex: 1, minWidth: 160 }}>
                          ⚠️ Nama ini <b style={{ color: "#fff" }}>SUDAH ADA</b>: {match.nama}{match.no_hp ? ` · ${match.no_hp}` : ""}. Jangan dibikin dobel.
                        </div>
                        <button className="adm-btn adm-btn-xs" style={{ background: "#1f6feb", color: "#fff", border: "none" }} onClick={() => setEdit({ ...match })} data-testid="kontak-dup-open">✏️ Buka yang sudah ada</button>
                      </div>
                    ) : (
                      <>
                        <div style={{ fontSize: 12, color: "#e6b450", fontWeight: 700 }}>⚠️ Mirip dengan kontak yang sudah ada — cek biar tidak dobel:</div>
                        {sim.slice(0, 4).map((c) => (
                          <div key={c.id} style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                            <span style={{ fontSize: 12, color: "#fff", fontWeight: 600, flex: 1, minWidth: 140 }}>• {c.nama}{c.no_hp ? ` · ${c.no_hp}` : ""}</span>
                            <button className="adm-btn adm-btn-xs" style={{ background: "#1f6feb", color: "#fff", border: "none" }} onClick={() => setEdit({ ...c })} data-testid={`kontak-sim-open-${c.id}`}>Pakai ini</button>
                          </div>
                        ))}
                        {sim.length > 4 && <div style={{ fontSize: 11, color: "#b8a15a" }}>+{sim.length - 4} lagi…</div>}
                      </>
                    )}
                  </div>
                );
              })()}
              {[["nama", "Nama *", "PT Transkon Jaya, TBK"], ["perusahaan", "Nama Perusahaan", "opsional"], ["no_hp", "No. Handphone", "0812…"], ["email", "Email", "opsional"], ["alamat", "Alamat", "opsional"], ["npwp", "NPWP", "cth: 21.448.309.1-041.000 (opsional)"], ...((edit.jenis || jenis) === "supplier" ? [["pic", "PIC", "opsional"], ["bank", "Bank", "mis. BCA"], ["no_rekening", "No. Rekening", "opsional"]] : []), ["catatan", "Catatan", "opsional"]].map(([k, lbl, ph]) => (
                <label key={k}>
                  <span style={{ display: "block", fontSize: 12, color: "var(--text-3)", fontWeight: 700, marginBottom: 4 }}>{lbl}</span>
                  {k === "alamat" || k === "catatan"
                    ? <textarea className="adm-input" rows={2} value={edit[k] || ""} placeholder={ph} onChange={(e) => setEdit({ ...edit, [k]: e.target.value })} data-testid={`kontak-f-${k}`} />
                    : <input type="text" className="adm-input" value={edit[k] || ""} placeholder={ph} onChange={(e) => setEdit({ ...edit, [k]: e.target.value })} data-testid={`kontak-f-${k}`} />}
                </label>
              ))}
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, padding: "12px 16px" }}>
              <button className="adm-btn adm-btn-sm adm-btn-ghost" onClick={() => setEdit(null)}>Batal</button>
              <button className="adm-btn adm-btn-sm adm-btn-gold" onClick={saveEdit} data-testid="kontak-save">Simpan</button>
            </div>
          </div>
        </div>
      )}
      {toast && <div className="adm-toast" data-testid="kontak-toast">{toast}</div>}
    </div>
  );
}

/* ════════════════════════════════════════
   HISTORI DOKUMEN — simpan tiap dokumen yang dicetak (fire-and-forget)
════════════════════════════════════════ */
function saveDocHistory(rec, headers) {
  try {
    // Tandai entitas aktif (PT/CV) di dokumen BARU supaya bisa difilter di Histori.
    // Additive & aman: hanya ditambahkan kalau belum ada, tidak mengubah data lama.
    const meta = { ...(rec.meta || {}) };
    if (!meta.entity_id) meta.entity_id = getActiveEntityId();
    const kirim = () => axios.post(`${API}/admin/doc-history`, { ...rec, meta }, { headers }).catch((e) => {
      if (rec.jenis === "invoice" && e && e.response && e.response.status === 403) alert("Invoice TIDAK tersimpan di Histori: password cetak invoice diperlukan.");
    });
    if (rec.jenis === "invoice") { ensureInvoiceAccess().then(kirim).catch(() => {}); } else { kirim(); }
  } catch (e) { /* jangan sampai ganggu cetak */ }
}

/* ════════════════════════════════════════
   TAGIHAN HARI INI — rekap invoice yang SUDAH dicetak (tagih) pada 1 hari,
   ditarik dari histori dokumen (jenis=invoice). Dipakai admin buat handoff ke
   staf yang input ke Mekari. Status "sudah diinput Mekari" disimpan lokal
   (localStorage) di browser admin — tidak menyentuh backend.
════════════════════════════════════════ */
// Asuransi pengiriman di invoice (DI LUAR pajak, sama dgn Penawaran): premi per baris =
// nilai pertanggungan (l.ins_nilai) × rate%, dibulatkan per baris. Baris tanpa nilai = tanpa asuransi.
const INS_RATE_DEFAULT = 0.15;
function insRateOf(meta) {
  const r = meta && meta.insRate;
  return ((r === 0 || r) && Number.isFinite(Number(r)) && Number(r) >= 0) ? Number(r) : INS_RATE_DEFAULT;
}
function insPremiLine(l, rate) {
  const n = Number(l && l.ins_nilai) || 0;
  return n > 0 ? Math.round(n * (rate / 100)) : 0;
}
function invTotalFromRec(rec) {
  const lines = Array.isArray(rec.lines) ? rec.lines : [];
  const subtotal = lines.reduce((s, l) => s + (Number(l.harga) || 0) * (Number(l.qty) || 1), 0);
  const m = rec.meta || {};
  const withTax = !!m.withTax, taxIncl = !!m.taxInclusive, withPph = !!m.withPph23;
  const dpp = withTax && taxIncl ? Math.round(subtotal / 1.011) : subtotal;
  const ppn = !withTax ? 0 : (taxIncl ? subtotal - dpp : Math.round(subtotal * 0.011));
  const pph = withPph ? Math.round(dpp * 0.02) : 0;
  const rate = insRateOf(m);
  const premi = lines.reduce((s, l) => s + insPremiLine(l, rate), 0);   // di luar PPN & PPh
  const total = (taxIncl ? subtotal : subtotal + ppn) - pph + premi;
  return { subtotal, ppn, pph, premi, total };
}
// Ringkasan pembayaran customer per faktur: total − pembayaran tercatat (rec.payments).
// Total faktur asli tidak diubah. Status sama dgn backend invoice_payments.summarize.
function invPayFromRec(rec) {
  const total = invTotalFromRec(rec).total;
  const pays = Array.isArray(rec.payments) ? rec.payments : [];
  const diterima = pays.reduce((s, p) => s + (Number(p.amount) || 0), 0);
  const sisa = total - diterima;
  const status = diterima <= 0 ? "Belum Bayar" : sisa > 0 ? "Sebagian" : sisa === 0 ? "Lunas" : "Lebih Bayar";
  return { total, diterima, sisa, status, pays };
}
const MEKARI_LS_KEY = "aal_mekari_input_v1";
function loadMekariMarks() { try { return JSON.parse(localStorage.getItem(MEKARI_LS_KEY) || "{}"); } catch { return {}; } }
function saveMekariMarks(m) { try { localStorage.setItem(MEKARI_LS_KEY, JSON.stringify(m)); } catch {} }

// Status "Lunas" disimpan lokal (localStorage) — tanpa ubah backend.
// Pencarian arsip dokumen per UNIT: nopol (boleh sebagian) atau No. Rangka. Mobil baru belum punya nopol, jadi
// No. Rangka dicari dari BELAKANG: 4 karakter terakhir (atau lebih) cukup. Dibaca dari baris `ket` tiap unit invoice.
const nkUnit = (v) => String(v || "").toLowerCase().replace(/[^a-z0-9]/g, "");
export function infoCariUnit(rec) {
  const nopol = [], rangka = [];
  ((rec && rec.lines) || []).forEach((l) => {
    if (!l || l.tambahan) return;
    const p = parseKet(l.ket);
    const a = nkUnit(`${p.unit} ${p.nopol}`), b = nkUnit(p.noRangka);
    if (a) nopol.push(a);
    if (b) rangka.push(b);
  });
  return { nopol: nopol.join(" "), rangka };
}
export function cocokUnitToken(info, t) {
  if (!t) return false;
  if (info.nopol.includes(t)) return true;
  return info.rangka.some((r) => (t.length >= 4 && r.endsWith(t)) || (t.length >= 8 && r.includes(t)));
}

const LUNAS_LS_KEY = "aal_lunas_v1";
function loadLunas() { try { return JSON.parse(localStorage.getItem(LUNAS_LS_KEY) || "{}"); } catch { return {}; } }
function saveLunas(m) { try { localStorage.setItem(LUNAS_LS_KEY, JSON.stringify(m)); } catch {} }

// Parse keterangan baris invoice (ket) yang tersimpan jadi field terstruktur.
// Format ket dari sistem: "VEH MODEL NOPOL (ASAL–TUJUAN)<br>No. Rangka: xxx".
function parseKet(ket) {
  const raw = String(ket || "").replace(/&amp;/g, "&");
  const rangkaM = raw.match(/No\.?\s*Rangka:\s*([^<\n]+)/i);
  const noRangka = rangkaM ? rangkaM[1].trim() : "";
  let head = raw.split(/<br\s*\/?>/i)[0].replace(/<[^>]+>/g, "").trim();
  let unit = head, asal = "", tujuan = "", nopol = "";
  const rute = head.match(/\(([^()]*?)\s*[–\-—]\s*([^()]*?)\)\s*$/);
  if (rute) { asal = rute[1].trim(); tujuan = rute[2].trim(); unit = head.slice(0, rute.index).trim(); }
  const plate = unit.match(/\b([A-Z]{1,2}\s?\d{1,4}\s?[A-Z]{1,3})\s*$/);
  if (plate) { nopol = plate[1].trim(); unit = unit.slice(0, plate.index).trim(); }
  return { unit: unit || "-", nopol, asal, tujuan, noRangka };
}
// Ringkas 1 invoice (bisa multi-unit) jadi 1 baris tabel.
function rowInfoFromRec(r) {
  const lines = Array.isArray(r.lines) ? r.lines : [];
  const unitLines = lines.filter((l) => !l.tambahan);   // baris biaya tambahan (mis. Self Loader) bukan unit
  const first = unitLines[0] ? parseKet(unitLines[0].ket) : { unit: "-", nopol: "", asal: "", tujuan: "", noRangka: "" };
  const extra = unitLines.length > 1 ? ` +${unitLines.length - 1}` : "";
  const qty = unitLines.reduce((s, l) => s + (Number(l.qty) || 1), 0) || unitLines.length;
  return {
    unit: (first.unit || "-") + extra,
    nopol: first.nopol || (unitLines.length > 1 ? "(beragam)" : "—"),
    asal: r.meta?.asal_kota || first.asal || "—",
    tujuan: r.meta?.tujuan_kota || first.tujuan || "—",
    qty,
    lines,
  };
}
function fmtDMY(iso) { if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return "—"; const [y, m, d] = iso.slice(0, 10).split("-"); return `${d}/${m}/${y}`; }

/* ── Rekap Invoice Sudah Ditagih (per PERIODE) ──────────────────────────────
   Menarik invoice dari Histori Dokumen (doc_history jenis=invoice) berdasarkan
   rentang Tanggal Ditagih (= meta.tanggalInvoice, fallback created_at), plus
   entri Manual. Overlay `rekap_penagihan` menyimpan manual/koreksi/sembunyi —
   TIDAK pernah menyentuh invoice/doc asli. */
// Kirim faktur (dokumen Histori Dokumen jenis invoice) sebagai gambar tajam lewat WhatsApp (Web Share; fallback unduh).
// polos=true → tanpa TTD/stempel. Memakai nomor & template yang tersimpan; tidak membuat faktur/nomor baru.
async function kirimFakturWaDoc(docId, polos, headers) {
  const resp = await axios.get(`${API}/admin/doc-history/${docId}`, { headers });
  const rec = resp.data;
  if (!rec || rec.jenis !== "invoice") throw new Error("bukan invoice");
  const meta = rec.meta || {};
  return imageInvoiceDoc(rec.lines, meta.withTax, { ...meta, no_invoice: rec.no_dokumen || meta.no_invoice, payments: rec.payments || [], tanpaStempel: !!polos });
}

function RekapInvoiceDitagih({ headers }) {
  const isoToday = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
  const monthStart = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`; };

  const [autoItems, setAutoItems] = useState([]);
  const [manual, setManual] = useState([]);
  const [hidden, setHidden] = useState([]);
  const [overrides, setOverrides] = useState({});
  const [loading, setLoading] = useState(true);
  const [dari, setDari] = useState(monthStart);
  const [sampai, setSampai] = useState(isoToday);
  const [fCust, setFCust] = useState("");
  const [fInv, setFInv] = useState("");
  const [entityId, setEntityId] = useState(getActiveEntityId);
  const [toast, setToast] = useState("");
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [waBusy, setWaBusy] = useState("");
  const flash = (m) => { setToast(m); setTimeout(() => setToast(""), 2600); };
  const kirimWa = async (r, polos) => {
    setWaBusy(r.doc_id + (polos ? ":p" : ":s"));
    try {
      const x = await kirimFakturWaDoc(r.doc_id, polos, headers);
      if (x.hasil === "diunduh") flash("Gambar faktur diunduh — kirim dari galeri lewat WhatsApp");
    } catch (e) { flash("Gagal membuat gambar faktur"); }
    setWaBusy("");
  };

  const reload = useCallback(() => {
    setLoading(true);
    Promise.all([
      axios.get(`${API}/admin/doc-history`, { headers, params: { jenis: "invoice", limit: 1000 } }).then((r) => r.data?.items || []).catch(() => []),
      axios.get(`${API}/admin/rekap-penagihan`, { headers }).then((r) => r.data || {}).catch(() => ({})),
    ]).then(([inv, rk]) => {
      setAutoItems(Array.isArray(inv) ? inv : []);
      setManual(rk.manual || []); setHidden(rk.hidden || []); setOverrides(rk.overrides || {});
    }).finally(() => setLoading(false));
  }, [headers]);
  useEffect(() => { reload(); }, [reload]);

  const effDay = (r) => { const t = r.meta?.tanggalInvoice; if (t && /^\d{4}-\d{2}-\d{2}$/.test(t)) return t; const d = new Date(r.created_at); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

  const rows = useMemo(() => {
    const hs = new Set(hidden);
    const auto = autoItems.filter((r) => !hs.has(r.id)).map((r) => {
      const ov = overrides[r.id] || {};
      const base = invTotalFromRec(r).total;
      return {
        key: r.id, source: "Otomatis", doc_id: r.id, ts: r.created_at || "",
        tanggal: ov.tanggal || effDay(r),
        no_invoice: (ov.no_invoice != null && ov.no_invoice !== "") ? ov.no_invoice : (r.no_dokumen || r.meta?.no_invoice || ""),
        customer: (ov.customer != null && ov.customer !== "") ? ov.customer : (r.customer || r.meta?.customer_nama || ""),
        nominal: (ov.nominal != null) ? Number(ov.nominal) : base,
        keterangan: (ov.keterangan != null) ? ov.keterangan : "",
        overridden: Object.keys(ov).length > 0,
      };
    });
    const man = manual.map((m) => ({
      key: m.id, source: "Manual", rid: m.id, ts: m.created_at || "", tanggal: (m.tanggal || "").slice(0, 10),
      no_invoice: m.no_invoice || "", customer: m.customer || "", nominal: Number(m.nominal) || 0, keterangan: m.keterangan || "",
    }));
    return [...auto, ...man];
  }, [autoItems, manual, hidden, overrides]);

  // Filter LIVE — otomatis nyaring begitu tanggal/nama/no.invoice diketik/diubah,
  // tanpa harus klik tombol dulu (mirip pencarian Mekari).
  const filtered = useMemo(() => {
    const c = normName(fCust), iv = (fInv || "").toLowerCase().trim();
    return rows.filter((r) => {
      const t = (r.tanggal || "").slice(0, 10);
      if (dari && (!t || t < dari)) return false;
      if (sampai && t && t > sampai) return false;
      if (c && !normName(r.customer).includes(c)) return false;
      if (iv && !String(r.no_invoice || "").toLowerCase().includes(iv)) return false;
      return true;
    }).sort((a, b) => (b.tanggal || "").localeCompare(a.tanggal || "") || String(a.no_invoice).localeCompare(String(b.no_invoice), "id"));
  }, [rows, dari, sampai, fCust, fInv]);

  // Baris dobel (No. Invoice + pelanggan + nominal sama) di seluruh rekap; dibuang hanya setelah dikonfirmasi.
  const dobelInfo = useMemo(() => cariDobel(rows), [rows]);
  const buangDobel = async () => {
    const { dobel, cek, jumlahBuang } = dobelInfo;
    if (!jumlahBuang) { flash(cek.length ? "Tidak ada yang persis sama (ada nomor sama tapi nominal beda)" : "Tidak ada yang dobel"); return; }
    const contoh = dobel.slice(0, 8).map((g) => `\u2022 ${g.keep.no_invoice} \u2014 ${g.keep.customer || "-"} (Rp ${Number(g.keep.nominal || 0).toLocaleString("id-ID")}): buang ${g.drop.length} salinan (${[...new Set(g.drop.map((x) => x.source))].join("/")}), pertahankan 1 (${g.keep.source})`).join("\n");
    const lebih = dobel.length > 8 ? `\n... dan ${dobel.length - 8} kelompok lain` : "";
    const catatan = cek.length ? `\n\nDilewati (nomor sama tapi nominal beda, cek manual): ${cek.map((c) => c.no_invoice).slice(0, 6).join(", ")}` : "";
    if (!window.confirm(`Buang ${jumlahBuang} baris dobel dari Rekap Penagihan?\n\n${contoh}${lebih}${catatan}\n\nInvoice asli & Histori Dokumen TIDAK terhapus (yang otomatis hanya disembunyikan dari rekap; yang manual dihapus).`)) return;
    setBusy(true);
    let ok = 0, gagal = 0;
    for (const g of dobel) {
      for (const r of g.drop) {
        try {
          if (r.source === "Manual") await axios.delete(`${API}/admin/rekap-penagihan/manual/${r.rid}`, { headers });
          else await axios.post(`${API}/admin/rekap-penagihan/hidden/${r.doc_id}`, {}, { headers });
          ok += 1;
        } catch (e) { gagal += 1; }
      }
    }
    setBusy(false);
    flash(gagal ? `Dibuang ${ok}, gagal ${gagal}` : `\u2713 ${ok} baris dobel dibuang`);
    reload();
  };

  const total = filtered.reduce((s, r) => s + (Number(r.nominal) || 0), 0);
  const periodeLabel = `${fmtDMY(dari)} – ${fmtDMY(sampai)}`;

  const reset = () => { setDari(monthStart()); setSampai(isoToday()); setFCust(""); setFInv(""); };

  const openAdd = () => setForm({ mode: "add", tanggal: isoToday(), no_invoice: "", customer: "", nominal: "", keterangan: "" });
  const openEdit = (r) => setForm({ mode: "edit", source: r.source, doc_id: r.doc_id, rid: r.rid, tanggal: (r.tanggal || "").slice(0, 10), no_invoice: r.no_invoice || "", customer: r.customer || "", nominal: String(r.nominal || ""), keterangan: r.keterangan || "" });

  const saveForm = async () => {
    if (!form) return;
    const payload = {
      tanggal: form.tanggal, no_invoice: (form.no_invoice || "").trim(), customer: (form.customer || "").trim(),
      nominal: parseInt(String(form.nominal).replace(/[^0-9]/g, ""), 10) || 0, keterangan: (form.keterangan || "").trim(),
    };
    setBusy(true);
    try {
      if (form.mode === "add") { await axios.post(`${API}/admin/rekap-penagihan/manual`, payload, { headers }); flash("✓ Invoice manual ditambahkan"); }
      else if (form.source === "Manual") { await axios.patch(`${API}/admin/rekap-penagihan/manual/${form.rid}`, payload, { headers }); flash("✓ Rekap manual diperbarui"); }
      else { await axios.patch(`${API}/admin/rekap-penagihan/override/${form.doc_id}`, payload, { headers }); flash("✓ Koreksi rekap disimpan — invoice asli tidak berubah"); }
      setForm(null); reload();
    } catch (e) { flash(e?.response?.data?.detail || "Gagal menyimpan"); }
    finally { setBusy(false); }
  };

  const del = async (r) => {
    const extra = r.source === "Otomatis" ? "\n\n(Invoice asli & Histori Dokumen TIDAK terhapus — hanya disembunyikan dari rekap.)" : "";
    if (!window.confirm("Yakin ingin menghapus data ini dari Rekap Penagihan?" + extra)) return;
    try {
      if (r.source === "Manual") await axios.delete(`${API}/admin/rekap-penagihan/manual/${r.rid}`, { headers });
      else await axios.post(`${API}/admin/rekap-penagihan/hidden/${r.doc_id}`, {}, { headers });
      flash("✓ Dihapus dari rekap"); reload();
    } catch (e) { flash("Gagal menghapus dari rekap"); }
  };

  const buildRows = () => filtered.map((r, i) => [i + 1, fmtDMY(r.tanggal), r.no_invoice || "-", r.customer || "-", r.nominal, r.source, r.keterangan || ""]);

  const exportExcel = () => {
    if (!filtered.length) { flash("Tidak ada data untuk diexport"); return; }
    const cols = ["No", "Tanggal", "No Invoice", "Nama Pelanggan", "Nominal", "Sumber", "Keterangan"];
    const esc = (v) => String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const head = `<tr><td colspan="7"><b>REKAP INVOICE SUDAH DITAGIH — PT Alyssa Auto Logistik</b></td></tr>`
      + `<tr><td colspan="7">Periode: ${periodeLabel} · Jumlah: ${filtered.length} invoice · Total: Rp ${total.toLocaleString("id-ID")}</td></tr><tr><td></td></tr>`;
    const body = buildRows().map((row) => `<tr>${row.map((c, idx) => `<td>${idx === 4 ? Number(c) : esc(c)}</td>`).join("")}</tr>`).join("");
    const html = `<html><head><meta charset="utf-8"></head><body><table border="1">${head}<tr>${cols.map((c) => `<th>${c}</th>`).join("")}</tr>${body}</table></body></html>`;
    const blob = new Blob(["﻿" + html], { type: "application/vnd.ms-excel" });
    const url = URL.createObjectURL(blob); const a = document.createElement("a");
    a.href = url; a.download = `Rekap_Invoice_${dari}_sd_${sampai}.xls`; document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
    flash(`✓ ${filtered.length} baris diexport ke Excel`);
  };

  // ── Output dokumen resmi A4 (reusable report template, ikut entitas aktif) ──
  const dmyFile = (iso) => { if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return "-"; const [y, m, d] = iso.slice(0, 10).split("-"); return `${d}-${m}-${y}`; };
  const reportPayload = () => ({
    entity: getEntity(entityId),
    title: "REKAP INVOICE SUDAH DITAGIH",
    periode: periodeLabel,
    orientation: "portrait",
    filename: `Rekap-Invoice-Ditagih_${dmyFile(dari)}_sd_${dmyFile(sampai)}`,
    columns: [
      { label: "No", align: "center", width: "32px" },
      { label: "Tanggal", width: "78px" },
      { label: "No. Invoice", width: "128px" },
      { label: "Nama Pelanggan" },
      { label: "Nominal", money: true, width: "120px" },
      { label: "Keterangan" },
    ],
    rows: filtered.map((r, i) => [i + 1, fmtDMY(r.tanggal), r.no_invoice || "-", r.customer || "-", Number(r.nominal) || 0, r.keterangan || "-"]),
    totalRow: [
      { colspan: 4, text: `TOTAL (${filtered.length} invoice)`, align: "right" },
      { money: true, value: total },
      { text: "" },
    ],
    footNote: "Laporan invoice yang sudah ditagih pada periode di atas. Nominal dalam Rupiah. Dokumen ini dihasilkan otomatis dari Histori Dokumen.",
  });

  const cetakA4 = () => {
    if (!filtered.length) { flash("Tidak ada data untuk dicetak"); return; }
    if (!printReport(reportPayload())) flash("Popup diblokir — izinkan popup untuk cetak");
  };
  const simpanPDF = () => {
    if (!filtered.length) { flash("Tidak ada data untuk disimpan"); return; }
    if (!printReport(reportPayload())) { flash("Popup diblokir — izinkan popup untuk simpan PDF"); return; }
    flash("Pada dialog cetak, pilih tujuan \"Simpan sebagai PDF\"");
  };
  const [pngBusy, setPngBusy] = useState(false);
  const simpanPNG = async () => {
    if (!filtered.length) { flash("Tidak ada data untuk disimpan"); return; }
    setPngBusy(true);
    try { const n = await saveReportPNG(reportPayload()); flash(`✓ Gambar tersimpan (${n} halaman)`); }
    catch (e) { flash("Gagal membuat gambar"); }
    finally { setPngBusy(false); }
  };

  const cardS = { background: "#11161f", border: "1px solid #232a36", borderRadius: 12, padding: 16 };
  const inpS = { background: "#0d1117", border: "1px solid #30363d", borderRadius: 8, color: "#e6edf3", padding: "8px 10px", fontSize: 13, boxSizing: "border-box", width: "100%" };
  const lblS = { fontSize: 11, color: "#8b949e", fontWeight: 700, marginBottom: 4, display: "block", textTransform: "uppercase", letterSpacing: ".04em" };
  const btnS = (bg, bd, fg) => ({ padding: "9px 15px", borderRadius: 8, border: `1px solid ${bd}`, background: bg, color: fg, cursor: "pointer", fontSize: 13, fontWeight: 700, whiteSpace: "nowrap" });

  return (
    <div style={{ maxWidth: 1120, margin: "0 auto", display: "flex", flexDirection: "column", gap: 14 }} data-testid="rekap-invoice-root">
      {/* Filter */}
      <div style={cardS}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", gap: 12 }}>
          <div><label style={lblS}>Dari Tanggal</label><input type="date" style={inpS} value={dari} onChange={(e) => setDari(e.target.value)} data-testid="rekap-dari" /></div>
          <div><label style={lblS}>Sampai Tanggal</label><input type="date" style={inpS} value={sampai} onChange={(e) => setSampai(e.target.value)} data-testid="rekap-sampai" /></div>
          <div><label style={lblS}>Nama Pelanggan (opsional)</label><input type="text" style={inpS} value={fCust} onChange={(e) => setFCust(e.target.value)} placeholder="cth: PT Maju" data-testid="rekap-cust" /></div>
          <div><label style={lblS}>No. Invoice (opsional)</label><input type="text" style={inpS} value={fInv} onChange={(e) => setFInv(e.target.value)} placeholder="cth: INV-000123" data-testid="rekap-inv" /></div>
        </div>
        <div style={{ fontSize: 11.5, color: "#8b949e", marginTop: 8 }}>Ketik nama pelanggan / no. invoice — hasil <b style={{ color: "#3fb950" }}>otomatis tersaring</b>. Tombol di bawah cuma buat menarik data terbaru dari server.</div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 12 }}>
          <button style={btnS("#D4A847", "#D4A847", "#0a0e14")} onClick={reload} data-testid="rekap-tampilkan">🔄 Muat Ulang Data</button>
          <button style={btnS("none", "#30363d", "#e6edf3")} onClick={reset} data-testid="rekap-reset">↺ Reset Filter</button>
          <button style={btnS("none", "#2ea043", "#56d364")} onClick={openAdd} data-testid="rekap-add">+ Tambah Manual</button>
          {(dobelInfo.jumlahBuang > 0 || dobelInfo.cek.length > 0) && (
            <button style={btnS("none", "#d29922", "#e3b341")} onClick={buangDobel} disabled={busy} data-testid="rekap-buang-dobel">
              {"\uD83E\uDDF9"} Buang Dobel{dobelInfo.jumlahBuang > 0 ? ` (${dobelInfo.jumlahBuang})` : ""}
            </button>
          )}
          <div style={{ flex: 1 }} />
          <button style={btnS("none", "#238636", "#3fb950")} onClick={exportExcel} data-testid="rekap-excel">⬇ Export Excel</button>
        </div>
        {/* Output dokumen resmi A4 — kop mengikuti entitas terpilih */}
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10, alignItems: "center", borderTop: "1px solid #232a36", paddingTop: 12 }}>
          <label style={{ ...lblS, margin: 0 }}>Kop / Entitas</label>
          <select
            value={entityId}
            onChange={(e) => { setEntityId(e.target.value); setActiveEntityId(e.target.value); }}
            style={{ ...inpS, width: "auto", minWidth: 220 }}
            data-testid="rekap-entity"
          >
            {Object.values(DOC_ENTITIES).map((en) => (<option key={en.id} value={en.id}>{en.name}</option>))}
          </select>
          <div style={{ flex: 1 }} />
          <button style={btnS("none", "#1f6feb", "#58a6ff")} onClick={cetakA4} data-testid="rekap-cetak-a4">🖨️ Cetak A4</button>
          <button style={btnS("none", "#8957e5", "#b083f0")} onClick={simpanPDF} data-testid="rekap-pdf">📄 Simpan PDF</button>
          <button style={btnS("none", "#bb8009", "#e3b341")} onClick={simpanPNG} disabled={pngBusy} data-testid="rekap-png">{pngBusy ? "Membuat…" : "🖼️ Simpan Gambar (PNG)"}</button>
        </div>
      </div>

      {/* Ringkasan */}
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
        <div style={{ ...cardS, flex: "1 1 180px", padding: 14 }}>
          <div style={{ fontSize: 11, color: "#8b949e", fontWeight: 700, textTransform: "uppercase", letterSpacing: ".04em" }}>Periode</div>
          <div style={{ fontSize: 15, color: "#e6edf3", fontWeight: 800, marginTop: 4 }} data-testid="rekap-periode">{periodeLabel}</div>
        </div>
        <div style={{ ...cardS, flex: "1 1 140px", padding: 14 }}>
          <div style={{ fontSize: 11, color: "#8b949e", fontWeight: 700, textTransform: "uppercase", letterSpacing: ".04em" }}>Jumlah Invoice</div>
          <div style={{ fontSize: 22, color: "#e6edf3", fontWeight: 800, marginTop: 2 }} data-testid="rekap-count">{filtered.length}</div>
        </div>
        <div style={{ ...cardS, flex: "1 1 220px", padding: 14 }}>
          <div style={{ fontSize: 11, color: "#8b949e", fontWeight: 700, textTransform: "uppercase", letterSpacing: ".04em" }}>Total Nominal Invoice</div>
          <div style={{ fontSize: 22, color: "#D4A847", fontWeight: 800, marginTop: 2 }} data-testid="rekap-total">Rp {total.toLocaleString("id-ID")}</div>
        </div>
      </div>

      {/* Tabel */}
      <div style={{ ...cardS, padding: 0, overflowX: "auto" }}>
        {loading ? (
          <div style={{ padding: 30, textAlign: "center", color: "#8b949e" }}>Memuat…</div>
        ) : filtered.length === 0 ? (
          <div style={{ padding: 30, textAlign: "center", color: "#8b949e" }}>Tidak ada invoice pada periode/filter ini.</div>
        ) : (
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13, minWidth: 900 }}>
            <thead>
              <tr style={{ background: "#0d1117", color: "#8b949e", textAlign: "left" }}>
                {["Tanggal", "No. Invoice", "Nama Pelanggan", "Nominal", "Sumber", "Keterangan", "Aksi"].map((h) => (
                  <th key={h} style={{ padding: "10px 12px", fontSize: 11, textTransform: "uppercase", letterSpacing: ".04em", fontWeight: 700, whiteSpace: "nowrap" }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtered.map((r) => (
                <tr key={r.key} style={{ borderTop: "1px solid #232a36", color: "#e6edf3" }} data-testid={`rekap-row-${r.key}`}>
                  <td style={{ padding: "10px 12px", whiteSpace: "nowrap" }}>{fmtDMY(r.tanggal)}</td>
                  <td style={{ padding: "10px 12px", fontWeight: 700, whiteSpace: "nowrap" }}>{r.no_invoice || "—"}</td>
                  <td style={{ padding: "10px 12px" }}>{r.customer || "—"}</td>
                  <td style={{ padding: "10px 12px", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>Rp {Number(r.nominal).toLocaleString("id-ID")}</td>
                  <td style={{ padding: "10px 12px" }}>
                    <span style={{ fontSize: 11, fontWeight: 700, padding: "2px 8px", borderRadius: 999, background: r.source === "Manual" ? "#2a1f0d" : "#0d2a1f", color: r.source === "Manual" ? "#f0a742" : "#3fb950", border: `1px solid ${r.source === "Manual" ? "#7a5b12" : "#2ea043"}` }}>
                      {r.source}{r.overridden ? " ✎" : ""}
                    </span>
                  </td>
                  <td style={{ padding: "10px 12px", color: "#8b949e", maxWidth: 220 }}>{r.keterangan || "—"}</td>
                  <td style={{ padding: "10px 12px", whiteSpace: "nowrap" }}>
                    <button style={{ ...btnS("none", "#30363d", "#58a6ff"), padding: "4px 10px", fontSize: 12 }} onClick={() => openEdit(r)} data-testid={`rekap-edit-${r.key}`}>Edit</button>
                    {r.source === "Otomatis" && r.doc_id && (<>
                      <button style={{ ...btnS("none", "#238636", "#3fb950"), padding: "4px 10px", fontSize: 12, marginLeft: 6 }} disabled={!!waBusy} onClick={() => kirimWa(r, false)} title="Kirim faktur lewat WhatsApp (dengan TTD/stempel)" data-testid={`rekap-wa-${r.key}`}>{waBusy === r.doc_id + ":s" ? "Membuat…" : "📲 WA"}</button>
                      <button style={{ ...btnS("none", "#30363d", "#c9d1d9"), padding: "4px 10px", fontSize: 12, marginLeft: 6 }} disabled={!!waBusy} onClick={() => kirimWa(r, true)} title="Kirim faktur lewat WhatsApp (polos, tanpa TTD/stempel)" data-testid={`rekap-wa-polos-${r.key}`}>{waBusy === r.doc_id + ":p" ? "Membuat…" : "📲 Polos"}</button>
                    </>)}
                    <button style={{ ...btnS("none", "#7a2418", "#f85149"), padding: "4px 10px", fontSize: 12, marginLeft: 6 }} onClick={() => del(r)} data-testid={`rekap-del-${r.key}`}>Hapus</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div style={{ fontSize: 11.5, color: "#8b949e" }}>
        <b style={{ color: "#3fb950" }}>Otomatis</b> = ditarik dari Histori Dokumen (invoice asli). <b style={{ color: "#f0a742" }}>Manual</b> = input tangan. Tanda ✎ = ada koreksi khusus rekap.
        Hapus &amp; edit di sini <b>tidak</b> mengubah invoice/PO/Histori Dokumen asli.
      </div>

      {/* Form Modal */}
      {form && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.6)", zIndex: 200, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }} onClick={() => !busy && setForm(null)}>
          <div style={{ ...cardS, width: "100%", maxWidth: 460 }} onClick={(e) => e.stopPropagation()}>
            <div style={{ fontSize: 16, fontWeight: 800, color: "#e6edf3", marginBottom: 4 }}>
              {form.mode === "add" ? "+ Tambah Invoice Manual" : (form.source === "Manual" ? "Edit Invoice Manual" : "Koreksi Rekap (Otomatis)")}
            </div>
            {form.mode === "edit" && form.source === "Otomatis" && (
              <div style={{ fontSize: 12, color: "#f0a742", background: "#2a1f0d", border: "1px solid #7a5b12", borderRadius: 8, padding: "8px 10px", margin: "6px 0 10px" }}>
                Koreksi ini hanya untuk rekap. Invoice &amp; Histori Dokumen asli tidak berubah.
              </div>
            )}
            <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 8 }}>
              <div><label style={lblS}>Tanggal Ditagih</label><input type="date" style={inpS} value={form.tanggal} onChange={(e) => setForm((f) => ({ ...f, tanggal: e.target.value }))} data-testid="rekap-f-tanggal" /></div>
              <div><label style={lblS}>No. Invoice</label><input type="text" style={inpS} value={form.no_invoice} onChange={(e) => setForm((f) => ({ ...f, no_invoice: e.target.value }))} placeholder="INV-000123" data-testid="rekap-f-inv" /></div>
              <div><label style={lblS}>Nama Pelanggan</label><input type="text" style={inpS} value={form.customer} onChange={(e) => setForm((f) => ({ ...f, customer: e.target.value }))} placeholder="PT Maju Jaya" data-testid="rekap-f-cust" /></div>
              <div><label style={lblS}>Nominal Invoice</label><input type="text" inputMode="numeric" style={inpS} value={form.nominal} onChange={(e) => setForm((f) => ({ ...f, nominal: e.target.value.replace(/[^0-9]/g, "") }))} placeholder="0" data-testid="rekap-f-nominal" /></div>
              <div><label style={lblS}>Keterangan (opsional)</label><input type="text" style={inpS} value={form.keterangan} onChange={(e) => setForm((f) => ({ ...f, keterangan: e.target.value }))} data-testid="rekap-f-ket" /></div>
            </div>
            <div style={{ display: "flex", gap: 8, marginTop: 16, justifyContent: "flex-end" }}>
              <button style={btnS("none", "#30363d", "#e6edf3")} onClick={() => setForm(null)} disabled={busy}>Batal</button>
              <button style={btnS("#D4A847", "#D4A847", "#0a0e14")} onClick={saveForm} disabled={busy} data-testid="rekap-f-save">{busy ? "Menyimpan…" : "Simpan"}</button>
            </div>
          </div>
        </div>
      )}

      {toast && <div style={{ position: "fixed", bottom: 20, left: "50%", transform: "translateX(-50%)", background: "#161b22", border: "1px solid #30363d", color: "#e6edf3", padding: "10px 18px", borderRadius: 10, zIndex: 300, fontSize: 13, fontWeight: 600 }}>{toast}</div>}
    </div>
  );
}

function TagihanHariIni({ headers, onBack }) {
  const localToday = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [day, setDay] = useState(localToday);
  const [lunas, setLunas] = useState(() => loadLunas());
  const [sel, setSel] = useState(() => new Set());
  const [detail, setDetail] = useState(null);
  const [toast, setToast] = useState("");
  const flash = (m) => { setToast(m); setTimeout(() => setToast(""), 2400); };

  const reload = useCallback(() => {
    setLoading(true);
    axios.get(`${API}/admin/doc-history`, { headers, params: { jenis: "invoice", limit: 1000 } })
      .then((r) => setItems(r.data?.items || []))
      .catch(() => setItems([]))
      .finally(() => setLoading(false));
  }, [headers]);
  useEffect(() => { reload(); }, [reload]);

  // Tanggal efektif = Tanggal Invoice yang diisi (biar samain dgn tgl pajak),
  // fallback ke tanggal dokumen disimpan. Dibandingkan sebagai YYYY-MM-DD.
  const effDay = (r) => {
    const t = r.meta?.tanggalInvoice;
    if (t && /^\d{4}-\d{2}-\d{2}$/.test(t)) return t;
    const d = new Date(r.created_at);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };
  const rows = useMemo(() => items.filter((r) => effDay(r) === day)
    .sort((a, b) => (a.no_dokumen || "").localeCompare(b.no_dokumen || "", "id")), [items, day]);
  // Tanggal-tanggal yang ADA invoicenya (buat bantu cari kalau salah pilih tanggal).
  const availDates = useMemo(() => {
    const m = {};
    items.forEach((r) => { const d = effDay(r); m[d] = (m[d] || 0) + 1; });
    return Object.entries(m).sort((a, b) => b[0].localeCompare(a[0])).slice(0, 10);
  }, [items]);
  const poOf = (r) => (Array.isArray(r.order_ids) && r.order_ids.length ? r.order_ids.join(", ") : (r.meta?.order_id || "—"));
  const grand = rows.reduce((s, r) => s + invTotalFromRec(r).total, 0);
  const custCount = new Set(rows.map((r) => normName(r.customer)).filter(Boolean)).size;
  const unitCount = rows.reduce((s, r) => s + ((r.lines || []).length), 0);
  const fmtDayLabel = fmtDMY(day);
  // Status: lunas kalau pembayaran tercatat sudah penuh, ATAU ditandai lunas manual (lama).
  // "Sebagian" kalau sudah ada pembayaran tapi belum penuh. Tanpa pembayaran → perilaku lama.
  const lunasOf = (r) => !!lunas[r.id] || invPayFromRec(r).status === "Lunas";
  const statusOf = (r) => {
    if (lunasOf(r)) return "Lunas";
    const ip = invPayFromRec(r);
    return ip.diterima > 0 ? `Sebagian (sisa Rp ${ip.sisa.toLocaleString("id-ID")})` : "Belum Dibayar";
  };

  // Selection
  const toggleSel = (id) => setSel((prev) => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const allSel = rows.length > 0 && rows.every((r) => sel.has(r.id));
  const toggleAll = () => setSel(() => allSel ? new Set() : new Set(rows.map((r) => r.id)));
  const selectedRows = rows.filter((r) => sel.has(r.id));

  const toggleLunas = (id) => setLunas((prev) => { const n = { ...prev }; if (n[id]) delete n[id]; else n[id] = 1; saveLunas(n); return n; });

  const buildRecapText = (list) => {
    const head = `REKAP TAGIHAN — ${fmtDayLabel}\nPT Alyssa Auto Logistik\n`;
    const tot = list.reduce((s, r) => s + invTotalFromRec(r).total, 0);
    const body = list.map((r, i) => {
      const t = invTotalFromRec(r); const info = rowInfoFromRec(r);
      return `${i + 1}. ${r.no_dokumen || "-"}\n   Customer: ${r.customer || "-"}\n   No. PO: ${poOf(r)}\n   Rute: ${info.asal} → ${info.tujuan} (${info.qty} unit)\n   Total: Rp ${t.total.toLocaleString("id-ID")} · ${statusOf(r)}`;
    }).join("\n\n");
    return `${head}\n${body}\n\nTotal: ${list.length} invoice · Rp ${tot.toLocaleString("id-ID")}`;
  };
  const copyRecap = async (list) => { if (!list.length) return; const ok = await copyToClipboard(buildRecapText(list)); flash(ok ? "✓ Rekap disalin" : "Gagal menyalin"); };
  const waRecap = (list) => { if (!list.length) return; window.open(`https://wa.me/?text=${encodeURIComponent(buildRecapText(list))}`, "_blank"); };
  const reprint = async (r) => {
    let rec = r;
    try { const resp = await axios.get(`${API}/admin/doc-history/${r.id}`, { headers }); if (resp.data) rec = resp.data; } catch {}
    try { printInvoiceDoc(rec.lines, rec.meta?.withTax, { ...(rec.meta || {}), payments: rec.payments || [] }); } catch {}
  };

  const exportExcel = (list) => {
    if (!list.length) return;
    const cols = ["No", "Tanggal", "No Invoice", "No PO", "Customer", "Unit", "Nopol", "Asal", "Tujuan", "Qty", "Harga", "PPN", "PPh", "Total Tagihan", "Jatuh Tempo", "Metode Pembayaran", "Status"];
    const esc = (v) => String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const body = list.map((r, i) => {
      const t = invTotalFromRec(r); const info = rowInfoFromRec(r);
      const cells = [i + 1, fmtDMY(effDay(r)), r.no_dokumen || "", poOf(r), r.customer || "", info.unit, info.nopol, info.asal, info.tujuan, info.qty, t.subtotal, t.ppn, t.pph, t.total, fmtDMY(r.meta?.jatuhTempo), r.meta?.metode || "", statusOf(r)];
      return `<tr>${cells.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`;
    }).join("");
    const html = `<html><head><meta charset="utf-8"></head><body><table border="1"><thead><tr>${cols.map((c) => `<th>${c}</th>`).join("")}</tr></thead><tbody>${body}</tbody></table></body></html>`;
    const blob = new Blob(["﻿" + html], { type: "application/vnd.ms-excel" });
    const url = URL.createObjectURL(blob); const a = document.createElement("a");
    a.href = url; a.download = `Tagihan_${day}.xls`; document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
    flash(`✓ ${list.length} baris diexport ke Excel`);
  };

  return (
    <div style={{ maxWidth: 1120, margin: "0 auto", paddingBottom: sel.size ? 96 : 8 }}>
      {onBack && (
        <button className="adm-btn adm-btn-sm adm-btn-ghost" onClick={onBack} style={{ marginBottom: 12 }} data-testid="tagih-back">← Kembali ke PO</button>
      )}

      {/* Toolbar: tanggal + aksi rekap semua */}
      <div className="adm-card" style={{ padding: 14, marginBottom: 12, display: "flex", gap: 12, alignItems: "flex-end", flexWrap: "wrap" }}>
        <label style={{ flex: "0 0 auto" }}>
          <span style={{ display: "block", fontSize: 12, color: "var(--text-mute)", marginBottom: 5, fontWeight: 700 }}>Tanggal Tagihan</span>
          <input type="date" className="adm-input" value={day} max={localToday()} onChange={(e) => { setDay(e.target.value); setSel(new Set()); }} data-testid="tagih-date" />
        </label>
        <div style={{ marginLeft: "auto", display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button className="adm-btn adm-btn-sm adm-btn-ghost" onClick={reload} title="Muat ulang" data-testid="tagih-reload">🔄</button>
          <button className="adm-btn adm-btn-sm" onClick={() => copyRecap(rows)} disabled={!rows.length} data-testid="tagih-copy">📋 Salin Rekap</button>
          <button className="adm-btn adm-btn-sm adm-btn-blue" onClick={() => waRecap(rows)} disabled={!rows.length} data-testid="tagih-wa">💬 Kirim WA</button>
          <button className="adm-btn adm-btn-sm adm-btn-green" onClick={() => exportExcel(rows)} disabled={!rows.length} data-testid="tagih-export">⬇️ Export Excel</button>
        </div>
      </div>

      {/* Summary compact */}
      <div className="tg-sum">
        <div className="tg-cell gold"><b>Rp {grand.toLocaleString("id-ID")}</b><span>Total Tagihan</span></div>
        <div className="tg-cell"><b>{rows.length}</b><span>Invoice</span></div>
        <div className="tg-cell"><b>{custCount}</b><span>Customer</span></div>
        <div className="tg-cell"><b>{unitCount}</b><span>Unit</span></div>
      </div>

      {loading ? (
        <div className="adm-card" style={{ padding: 30, textAlign: "center", color: "var(--text-mute)" }}>Memuat…</div>
      ) : rows.length === 0 ? (
        <div className="adm-empty">
          <div style={{ fontWeight: 700, marginBottom: 6, color: "var(--text-2)" }}>Belum ada invoice ber-tanggal {fmtDayLabel}</div>
          <div style={{ marginBottom: availDates.length ? 12 : 0 }}>Invoice muncul sesuai "Tanggal Invoice" yang diisi (bukan tanggal simpan).</div>
          {availDates.length > 0 && (
            <div>
              <div style={{ fontSize: 12, color: "var(--text-mute)", marginBottom: 6 }}>Tanggal yang ada invoicenya — klik untuk buka:</div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "center" }}>
                {availDates.map(([d, n]) => (
                  <button key={d} className="adm-btn adm-btn-sm adm-btn-gold" onClick={() => { setDay(d); setSel(new Set()); }} data-testid={`tagih-availdate-${d}`}>{fmtDMY(d)} ({n})</button>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="tg-wrap" data-testid="tagih-table">
          <table className="tg-table">
            <thead>
              <tr>
                <th className="tg-sticky tg-c0"><input type="checkbox" checked={allSel} onChange={toggleAll} data-testid="tagih-selall" /></th>
                <th className="tg-sticky tg-c1">No</th>
                <th className="tg-sticky tg-c2">No. Invoice</th>
                <th className="tg-center">Tanggal</th>
                <th>Customer</th>
                <th>Unit</th>
                <th>Nopol</th>
                <th>Asal</th>
                <th>Tujuan</th>
                <th className="tg-center">Qty</th>
                <th className="tg-num">Total Tagihan</th>
                <th className="tg-center">Jatuh Tempo</th>
                <th className="tg-center">Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => {
                const t = invTotalFromRec(r); const info = rowInfoFromRec(r); const isLunas = lunasOf(r);
                return (
                  <tr key={r.id} onClick={() => setDetail(r)} data-testid={`tagih-row-${r.id}`}>
                    <td className="tg-sticky tg-c0" onClick={(e) => e.stopPropagation()}><input type="checkbox" checked={sel.has(r.id)} onChange={() => toggleSel(r.id)} data-testid={`tagih-sel-${r.id}`} /></td>
                    <td className="tg-sticky tg-c1">{i + 1}</td>
                    <td className="tg-sticky tg-c2" title={r.no_dokumen}>{r.no_dokumen || "-"}</td>
                    <td className="tg-center">{fmtDMY(effDay(r))}</td>
                    <td>{r.customer || "-"}</td>
                    <td>{info.unit}</td>
                    <td>{info.nopol}</td>
                    <td>{info.asal}</td>
                    <td>{info.tujuan}</td>
                    <td className="tg-center">{info.qty}</td>
                    <td className="tg-num tg-total">Rp {t.total.toLocaleString("id-ID")}</td>
                    <td className="tg-center">{fmtDMY(r.meta?.jatuhTempo)}</td>
                    <td className="tg-center"><span className={`tg-status ${isLunas ? "lunas" : "belum"}`}>{statusOf(r)}</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Bottom action bar saat ada yang dipilih */}
      {sel.size > 0 && (
        <div className="tg-actionbar" data-testid="tagih-actionbar">
          <span className="tg-selinfo">✅ {sel.size} invoice dipilih</span>
          <button className="adm-btn adm-btn-sm" onClick={() => selectedRows.forEach(reprint)}>🖨️ Cetak</button>
          <button className="adm-btn adm-btn-sm adm-btn-green" onClick={() => exportExcel(selectedRows)}>⬇️ Export Excel</button>
          <button className="adm-btn adm-btn-sm" onClick={() => copyRecap(selectedRows)}>📋 Salin Rekap</button>
          <button className="adm-btn adm-btn-sm adm-btn-blue" onClick={() => waRecap(selectedRows)}>💬 Kirim WA</button>
          <button className="adm-btn adm-btn-sm adm-btn-ghost" onClick={() => setSel(new Set())}>✕</button>
        </div>
      )}

      {/* Detail drawer/modal */}
      {detail && (() => {
        const t = invTotalFromRec(detail); const info = rowInfoFromRec(detail); const isLunas = lunasOf(detail);
        const Row = ({ k, v }) => (
          <div style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "6px 0", borderBottom: "1px solid var(--border)", fontSize: 13 }}>
            <span style={{ color: "var(--text-mute)" }}>{k}</span>
            <span style={{ color: "var(--text)", fontWeight: 600, textAlign: "right" }}>{v}</span>
          </div>
        );
        return (
          <div className="adm-modal-bg" onClick={() => setDetail(null)} data-testid="tagih-detail">
            <div className="adm-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 480 }}>
              <div className="adm-modal-head">
                <div>
                  <div className="adm-modal-title">🧾 {detail.no_dokumen || "-"}</div>
                  <div className="adm-modal-sub">{detail.customer || "-"}</div>
                </div>
                <button className="adm-modal-close" onClick={() => setDetail(null)} aria-label="Tutup">✕</button>
              </div>
              <div className="adm-modal-body">
                <Row k="No. Invoice" v={detail.no_dokumen || "-"} />
                <Row k="No. PO" v={poOf(detail)} />
                <Row k="Customer" v={detail.customer || "-"} />
                <div style={{ padding: "6px 0", borderBottom: "1px solid var(--border)" }}>
                  <div style={{ color: "var(--text-mute)", fontSize: 13, marginBottom: 4 }}>Unit ({info.lines.filter((l) => !l.tambahan).length})</div>
                  {info.lines.map((l, idx) => { const p = parseKet(l.ket); return (
                    <div key={idx} style={{ fontSize: 12.5, color: "var(--text-2)", padding: "2px 0" }}>
                      • {p.unit}{p.nopol ? ` · ${p.nopol}` : ""} <span style={{ color: "var(--text-mute)" }}>{(p.asal || p.tujuan) ? `(${p.asal || "—"} → ${p.tujuan || "—"})` : ""}</span> — Rp {(Number(l.harga) || 0).toLocaleString("id-ID")}
                    </div>
                  ); })}
                </div>
                <Row k="Asal → Tujuan" v={`${info.asal} → ${info.tujuan}`} />
                <Row k="Harga (DPP)" v={`Rp ${t.subtotal.toLocaleString("id-ID")}`} />
                <Row k="PPN (1.1%)" v={detail.meta?.withTax ? `Rp ${t.ppn.toLocaleString("id-ID")}` : "—"} />
                <Row k="PPh 23 (2%)" v={detail.meta?.withPph23 ? `− Rp ${t.pph.toLocaleString("id-ID")}` : "—"} />
                <Row k="Total Tagihan" v={<span style={{ color: "var(--gold-xl)", fontWeight: 900 }}>Rp {t.total.toLocaleString("id-ID")}</span>} />
                <Row k="No. PO Pelanggan" v={detail.meta?.no_po_pelanggan || [...new Set((detail.lines || []).map((l) => (l.customer_po_number ?? l.po ?? "").toString().trim()).filter(Boolean))].join(", ") || "—"} />
                <Row k="Jatuh Tempo" v={fmtDMY(detail.meta?.jatuhTempo)} />
                <Row k="Catatan" v={detail.meta?.pesan || "—"} />
                <Row k="Pembayaran Diterima" v={`Rp ${invPayFromRec(detail).diterima.toLocaleString("id-ID")}`} />
                <Row k="Status" v={<span className={`tg-status ${isLunas ? "lunas" : "belum"}`}>{statusOf(detail)}</span>} />
              </div>
              <div style={{ display: "flex", gap: 8, padding: "12px 16px", flexWrap: "wrap", justifyContent: "flex-end" }}>
                <button className="adm-btn adm-btn-sm adm-btn-ghost" onClick={() => reprint(detail)}>👁️ Lihat / Cetak</button>
                <button className="adm-btn adm-btn-sm" onClick={() => reprint(detail)}>📄 Download PDF</button>
                <button className={`adm-btn adm-btn-sm ${isLunas ? "adm-btn-ghost" : "adm-btn-green"}`} onClick={() => toggleLunas(detail.id)} data-testid="tagih-lunas">{isLunas ? "↩️ Tandai Belum" : "✅ Tandai Lunas"}</button>
              </div>
            </div>
          </div>
        );
      })()}

      {toast && <div className="adm-toast" data-testid="tagih-toast">{toast}</div>}
    </div>
  );
}

const DOC_HIST_FILTERS = [
  { key: "", label: "Semua" },
  { key: "invoice", label: "Invoice" },
  { key: "supplier", label: "Rekap Supplier" },
  { key: "penawaran", label: "Penawaran" },
  { key: "permohonan_bayar", label: "Surat Permohonan" },
  { key: "jadwal", label: "Jadwal Pengiriman" },
  { key: "jadwal_gabungan", label: "Jadwal Gabungan" },
  { key: "scan", label: "Scan / BASTK" },
  { key: "__pricelist", label: "💰 Daftar Harga" },
];
const DOC_HIST_BADGE = {
  invoice: { txt: "Invoice", bg: "rgba(91,141,239,0.18)", fg: "#9dbcff" },
  supplier: { txt: "Rekap Supplier", bg: "rgba(201,151,58,0.20)", fg: "#e6c375" },
  penawaran: { txt: "Penawaran", bg: "rgba(44,179,219,0.18)", fg: "#7fd6ef" },
  permohonan_bayar: { txt: "Surat Permohonan", bg: "rgba(238,130,200,0.18)", fg: "#f3a6dc" },
  jadwal: { txt: "Jadwal", bg: "rgba(51,181,124,0.18)", fg: "#7ee0af" },
  jadwal_gabungan: { txt: "Jadwal Gabungan", bg: "rgba(201,151,58,0.20)", fg: "#e6c375" },
  scan: { txt: "Scan / BASTK", bg: "rgba(45,212,191,0.18)", fg: "#5eead4" },
};

/* ── Terima Pembayaran per Faktur ──
   Catat pembayaran customer (boleh bertahap/cicilan) untuk 1 faktur, termasuk faktur
   gabungan beberapa PO. Total faktur asli TIDAK diubah; faktur cetak menampilkan
   rincian pembayaran + sisa tagihan. */
function InvoicePaymentModal({ rec, headers, onClose, onChanged, onPrint }) {
  const todayLocal = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
  const [pays, setPays] = useState(Array.isArray(rec.payments) ? rec.payments : []);
  const [amount, setAmount] = useState("");
  const [tanggal, setTanggal] = useState(todayLocal);
  const [metode, setMetode] = useState("Transfer BCA");
  const [catatan, setCatatan] = useState("");
  const [bukti, setBukti] = useState(null);          // file bukti transfer (opsional) untuk pembayaran baru
  const buktiRef = useRef(null);
  const [rekening, setRekening] = useState([]);       // rekening Kas & Bank untuk "Masuk ke rekening"
  const [rekId, setRekId] = useState(() => { try { return localStorage.getItem("aal_pay_rek") || ""; } catch { return ""; } });
  useEffect(() => { axios.get(`${API}/admin/kas/accounts`, { headers }).then((r) => setRekening((r.data.items || []).filter((a) => a.jenis === "bank" || a.jenis === "kas"))).catch(() => {}); /* eslint-disable-next-line */ }, []);
  const [busy, setBusy] = useState(false);
  const [fpId, setFpId] = useState(null);                 // pembayaran yang sedang dibuka di panel Data Faktur Pajak
  const [fpUnit, setFpUnit] = useState(() => { try { return localStorage.getItem("aal_fp_unit") || ""; } catch { return ""; } });
  const [fpRute, setFpRute] = useState("");
  const [fpSalin, setFpSalin] = useState("");
  const salinFp = async (kunci, teks) => { try { await navigator.clipboard.writeText(String(teks)); setFpSalin(kunci); setTimeout(() => setFpSalin(""), 1500); } catch { window.prompt("Salin teks ini:", String(teks)); } };
  const [err, setErr] = useState("");

  const total = invTotalFromRec(rec).total;
  const diterima = pays.reduce((s, p) => s + (Number(p.amount) || 0), 0);
  const sisa = total - diterima;
  const status = diterima <= 0 ? "Belum Bayar" : sisa > 0 ? "Sebagian" : sisa === 0 ? "Lunas" : "Lebih Bayar";
  const stColor = status === "Lunas" ? "#3fb950" : status === "Sebagian" ? "#e3a008" : status === "Lebih Bayar" ? "#f85149" : "#8b949e";
  const rp = (n) => "Rp " + (Number(n) || 0).toLocaleString("id-ID");
  const fmtTglP = (iso) => { if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return "—"; const [y, m, d] = iso.slice(0, 10).split("-"); return `${d}-${m}-${y}`; };
  const nominal = parseInt(String(amount).replace(/[^0-9]/g, ""), 10) || 0;

  const add = async () => {
    if (nominal <= 0) { setErr("Isi jumlah pembayaran yang diterima."); return; }
    if (nominal > sisa && sisa > 0 && !window.confirm(`Jumlah ${rp(nominal)} lebih besar dari sisa tagihan ${rp(sisa)}.\n\nTetap catat?`)) return;
    if (sisa <= 0 && !window.confirm("Faktur ini sudah lunas. Tetap catat pembayaran tambahan?")) return;
    setBusy(true); setErr("");
    try {
      const { data } = await axios.post(`${API}/admin/doc-history/${rec.id}/payments`, { amount: nominal, tanggal, metode, catatan, account_id: rekId || "" }, { headers });
      let next = data.payments || [];
      const file = bukti;
      setPays(next); setAmount(""); setCatatan(""); setBukti(null);
      if (data.kas_warning) setErr(data.kas_warning);
      if (buktiRef.current) buktiRef.current.value = "";
      onChanged && onChanged(rec.id, next);
      // Bukti transfer (kalau ada) diupload setelah pembayaran tercatat. Kalau gagal,
      // pembayaran TETAP tersimpan — bukti bisa diupload lagi dari baris pembayaran.
      if (file && data.payment?.id) {
        const r = await sendBukti(data.payment.id, file);
        if (!r.ok) setErr(`Pembayaran tercatat, tapi bukti gagal diupload: ${r.msg} — upload lagi dari baris pembayaran.`);
      }
    } catch (e) {
      setErr(e?.response?.data?.detail || "Gagal mencatat pembayaran. Coba lagi.");
    } finally { setBusy(false); }
  };

  // Upload / ganti bukti transfer 1 pembayaran. Return {ok, msg}.
  const sendBukti = async (payId, file) => {
    try {
      const fd = new FormData();
      fd.append("bukti", file);
      const { data } = await axios.post(`${API}/admin/doc-history/${rec.id}/payments/${payId}/bukti`, fd, { headers: { ...headers, "Content-Type": "multipart/form-data" } });
      const next = data.payments || [];
      setPays(next);
      onChanged && onChanged(rec.id, next);
      return { ok: true };
    } catch (e) {
      return { ok: false, msg: e?.response?.data?.detail || "koneksi bermasalah" };
    }
  };
  const uploadRowBukti = async (payId, file) => {
    if (!file) return;
    setBusy(true); setErr("");
    const r = await sendBukti(payId, file);
    if (!r.ok) setErr(`Bukti gagal diupload: ${r.msg}`);
    setBusy(false);
  };

  const remove = async (p) => {
    if (!window.confirm(`Hapus catatan pembayaran ${rp(p.amount)} (${fmtTglP(p.tanggal)})?\n\nIni cuma koreksi salah input — faktur tetap utuh.`)) return;
    setBusy(true); setErr("");
    try {
      const { data } = await axios.delete(`${API}/admin/doc-history/${rec.id}/payments/${p.id}`, { headers });
      const next = data.payments || [];
      setPays(next);
      onChanged && onChanged(rec.id, next);
    } catch (e) {
      setErr(e?.response?.data?.detail || "Gagal menghapus pembayaran.");
    } finally { setBusy(false); }
  };

  const rowS = { display: "flex", justifyContent: "space-between", gap: 12, padding: "4px 0", fontSize: 13 };
  const lblS = { display: "block", fontSize: 12, color: "var(--text-3)", marginBottom: 5, fontWeight: 700 };
  return createPortal((
    <div className="adm-vars"><div className="adm-modal-bg" onClick={onClose}>
      <div className="adm-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 520 }} data-testid="invpay-modal">
        <div className="adm-modal-head">
          <div>
            <div className="adm-modal-title">💰 Terima Pembayaran</div>
            <div className="adm-modal-sub">{rec.no_dokumen || "(tanpa nomor)"} · {rec.customer || "—"}</div>
          </div>
          <button className="adm-modal-close" onClick={onClose}>✕</button>
        </div>
        <div className="adm-modal-body">
          <div style={{ border: "1px solid var(--border)", borderRadius: 10, padding: "10px 14px", marginBottom: 14 }} data-testid="invpay-summary">
            <div style={rowS}><span style={{ color: "var(--text-3)" }}>Total Tagihan</span><b>{rp(total)}</b></div>
            <div style={rowS}><span style={{ color: "var(--text-3)" }}>Pembayaran Diterima</span><b style={{ color: "#3fb950" }}>− {rp(diterima)}</b></div>
            <div style={{ ...rowS, borderTop: "1px solid var(--border)", marginTop: 4, paddingTop: 8, fontSize: 15 }}>
              <b>{sisa < 0 ? "Kelebihan Bayar" : "Sisa Tagihan"}</b>
              <b style={{ color: stColor }} data-testid="invpay-sisa">{rp(Math.abs(sisa))} <span style={{ fontSize: 11, fontWeight: 800 }}>· {status}</span></b>
            </div>
          </div>

          <div style={{ fontSize: 12, fontWeight: 800, color: "var(--text-3)", textTransform: "uppercase", letterSpacing: ".4px", marginBottom: 6 }}>Rincian pembayaran ({pays.length})</div>
          {pays.length === 0 ? (
            <div style={{ fontSize: 13, color: "var(--text-mute)", padding: "6px 0 12px" }}>Belum ada pembayaran tercatat.</div>
          ) : (
            <div style={{ marginBottom: 12 }}>
              {pays.map((p) => (
                <div key={p.id} style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 10, padding: "8px 0", borderBottom: "1px solid var(--border)", fontSize: 13 }} data-testid="invpay-row">
                  <div style={{ flex: 1, minWidth: 140 }}>
                    <div style={{ fontWeight: 700 }}>{fmtTglP(p.tanggal)} · {p.metode || "—"}</div>
                    {p.catatan ? <div style={{ fontSize: 12, color: "var(--text-mute)" }}>{p.catatan}</div> : null}
                    {p.no_kwitansi ? <div style={{ fontSize: 11, color: "var(--text-mute)" }}>Kwitansi {p.no_kwitansi}</div> : null}
                  </div>
                  <b>{rp(p.amount)}</b>
                  {p.bukti_url ? (
                    <button className="adm-btn adm-btn-sm adm-btn-ghost" onClick={() => window.open(resolveTripUrl(p.bukti_url), "_blank")} title="Lihat bukti transfer" data-testid="invpay-lihat-bukti">📎 Lihat bukti</button>
                  ) : null}
                  <label className="adm-btn adm-btn-sm adm-btn-ghost" style={{ cursor: busy ? "default" : "pointer", opacity: busy ? .6 : 1 }} title={p.bukti_url ? "Ganti bukti transfer" : "Upload bukti transfer"}>
                    {p.bukti_url ? "Ganti" : "📎 Upload bukti"}
                    <input type="file" accept="image/*,application/pdf" style={{ display: "none" }} disabled={busy}
                      onChange={(e) => { const fl = e.target.files?.[0]; e.target.value = ""; uploadRowBukti(p.id, fl); }} data-testid="invpay-row-bukti" />
                  </label>
                  <button className="adm-btn adm-btn-sm adm-btn-ghost" onClick={() => printKwitansi(rec.id, p.id, headers)} title="Cetak kwitansi lengkap dengan TTD, stempel, dan materai" data-testid="invpay-kwitansi">🧾 Kwitansi</button>
                  <button className="adm-btn adm-btn-sm adm-btn-ghost" onClick={() => printKwitansi(rec.id, p.id, headers, { polos: true })} title="Kwitansi polos — tanpa TTD/stempel/materai, untuk tanda tangan basah" data-testid="invpay-kwitansi-polos">🧾 Polos</button>
                  <button className="adm-btn adm-btn-sm adm-btn-ghost" disabled={busy} onClick={async () => { setBusy(true); setErr(""); try { await imageKwitansi(rec.id, p.id, headers); } catch (e) { setErr(e?.response?.data?.detail || e?.message || "Gagal membuat gambar kwitansi."); } finally { setBusy(false); } }} title="Kwitansi digital (gambar) lengkap dengan TTD, stempel, dan materai — kirim lewat WhatsApp atau simpan, tanpa cetak dan scan" data-testid="invpay-kwitansi-gambar">📱 Gambar</button>
                  <button className="adm-btn adm-btn-sm adm-btn-ghost" disabled={busy} onClick={async () => { setBusy(true); setErr(""); try { await imageKwitansi(rec.id, p.id, headers, { polos: true }); } catch (e) { setErr(e?.response?.data?.detail || e?.message || "Gagal membuat gambar kwitansi."); } finally { setBusy(false); } }} title="Kwitansi digital polos (gambar) — tanpa TTD, stempel, dan materai" data-testid="invpay-kwitansi-gambar-polos">📱 Polos</button>
                  <button className="adm-btn adm-btn-sm adm-btn-ghost" onClick={() => { setFpId(fpId === p.id ? null : p.id); setFpRute(""); }} title="Data siap salin untuk membuat faktur pajak (harga jual, PPN, uraian)" data-testid="invpay-fp">📋 Faktur Pajak</button>
                  <button className="adm-btn adm-btn-sm adm-btn-ghost" onClick={() => remove(p)} disabled={busy} title="Hapus (koreksi salah input)" data-testid="invpay-del">🗑️</button>
                  {fpId === p.id ? (() => {
                    const d = fakturPajakData(rec, p);
                    const jUnit = fpUnit || d.jenisUnit, rute = fpRute || d.rute;
                    const uraian = uraianFakturPajak(d, jUnit, rute);
                    const baris = (k, label, nilai, teks) => (
                      <div key={k} style={{ display: "flex", alignItems: "center", gap: 8, padding: "4px 0" }}>
                        <span style={{ width: 120, color: "var(--text-mute)" }}>{label}</span>
                        <b style={{ flex: 1, wordBreak: "break-word" }}>{nilai}</b>
                        <button className="adm-btn adm-btn-sm adm-btn-ghost" onClick={() => salinFp(k, teks)} data-testid={`invpay-fp-salin-${k}`}>{fpSalin === k ? "✓ Tersalin" : "Salin"}</button>
                      </div>);
                    return (
                      <div style={{ flexBasis: "100%", background: "var(--bg-soft, #f6f8fb)", border: "1px solid var(--border)", borderRadius: 8, padding: 10 }} data-testid="invpay-fp-panel">
                        <div style={{ fontWeight: 800, marginBottom: 6 }}>Data faktur pajak · {d.jenis}{d.jenis !== "Pembayaran" ? ` ${d.pct.toLocaleString("id-ID", { maximumFractionDigits: 2 })}%` : ""}</div>
                        {!d.adaPajak ? <div style={{ color: "var(--text-mute)" }}>Faktur ini tanpa PPN/PPh, jadi tidak ada faktur pajak.</div> : (<>
                          {baris("harga", "Harga jual", rp(d.harga), String(d.harga))}
                          {baris("ppn", "PPN", rp(d.ppn), String(d.ppn))}
                          {baris("uraian", "Uraian", uraian, uraian)}
                          <div style={{ display: "flex", gap: 8, marginTop: 6, flexWrap: "wrap" }}>
                            <input className="adm-input" style={{ flex: 1, minWidth: 140 }} value={fpUnit || d.jenisUnit} placeholder="Jenis unit (mis. Excavator)" data-testid="invpay-fp-unit"
                              onChange={(e) => { setFpUnit(e.target.value); try { localStorage.setItem("aal_fp_unit", e.target.value); } catch { /* abaikan */ } }} />
                            <input className="adm-input" style={{ flex: 1, minWidth: 140 }} value={fpRute || d.rute} placeholder="Rute (mis. Cakung - Kalteng)" data-testid="invpay-fp-rute" onChange={(e) => setFpRute(e.target.value)} />
                          </div>
                          {d.premi > 0 ? <div style={{ marginTop: 6, color: "var(--text-mute)" }}>Premi asuransi {rp(d.premi)} tidak masuk faktur pajak.</div> : null}
                        </>)}
                      </div>);
                  })() : null}
                </div>
              ))}
            </div>
          )}

          <div style={{ border: "1px dashed var(--border)", borderRadius: 10, padding: 12 }}>
            <div style={{ fontSize: 13, fontWeight: 800, marginBottom: 10 }}>+ Catat pembayaran baru</div>
            <label style={{ display: "block", marginBottom: 10 }}>
              <span style={lblS}>Jumlah diterima (Rp)</span>
              <input className="adm-input" inputMode="numeric" placeholder="mis. 8.500.000" value={amount}
                onChange={(e) => { const d = e.target.value.replace(/[^0-9]/g, ""); setAmount(d ? Number(d).toLocaleString("id-ID") : ""); }}
                data-testid="invpay-amount" />
            </label>
            {sisa > 0 && (
              <button type="button" className="adm-btn adm-btn-sm adm-btn-ghost" style={{ marginBottom: 10 }}
                onClick={() => setAmount(Number(sisa).toLocaleString("id-ID"))} data-testid="invpay-fill-sisa">Isi sisa tagihan ({rp(sisa)})</button>
            )}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 10 }}>
              <label>
                <span style={lblS}>Tanggal terima</span>
                <input type="date" className="adm-input" value={tanggal} onChange={(e) => setTanggal(e.target.value)} data-testid="invpay-tgl" />
              </label>
              <label>
                <span style={lblS}>Metode</span>
                <input className="adm-input" list="invpay-metode-list" value={metode} onChange={(e) => setMetode(e.target.value)} data-testid="invpay-metode" />
                <datalist id="invpay-metode-list">
                  <option value="Transfer BCA" /><option value="Transfer Bank Lain" /><option value="Tunai" /><option value="Cash on Delivery" />
                </datalist>
              </label>
            </div>
            <label style={{ display: "block", marginBottom: 10 }}>
              <span style={lblS}>Masuk ke rekening (Kas &amp; Bank)</span>
              <select className="adm-input" value={rekId} data-testid="invpay-rek"
                onChange={(e) => { setRekId(e.target.value); try { localStorage.setItem("aal_pay_rek", e.target.value); } catch {} }}>
                <option value="">— Jangan catat di Kas &amp; Bank —</option>
                {rekening.map((a) => <option key={a.id} value={a.id}>{a.nama}</option>)}
              </select>
            </label>
            <label style={{ display: "block", marginBottom: 10 }}>
              <span style={lblS}>Keterangan (opsional)</span>
              <input className="adm-input" placeholder="mis. DP awal / pelunasan tahap 2" value={catatan} onChange={(e) => setCatatan(e.target.value)} data-testid="invpay-catatan" />
            </label>
            <label style={{ display: "block", marginBottom: 10 }}>
              <span style={lblS}>Bukti transfer (opsional — foto atau PDF)</span>
              <input ref={buktiRef} type="file" accept="image/*,application/pdf" onChange={(e) => setBukti(e.target.files?.[0] || null)} style={{ fontSize: 12.5, color: "var(--text-2)", width: "100%" }} data-testid="invpay-bukti" />
              {bukti ? <span style={{ display: "block", fontSize: 11.5, color: "var(--text-mute)", marginTop: 4 }}>📎 {bukti.name}</span> : null}
            </label>
            {err ? <div style={{ color: "#f85149", fontSize: 12.5, marginBottom: 8 }} data-testid="invpay-err">{err}</div> : null}
            <button className="adm-btn adm-btn-gold" onClick={add} disabled={busy} style={{ width: "100%" }} data-testid="invpay-add">{busy ? "Menyimpan…" : "Catat Pembayaran"}</button>
          </div>
        </div>
        <div className="adm-modal-foot">
          <button className="adm-btn adm-btn-ghost" onClick={onClose}>Tutup</button>
          <button className="adm-btn adm-btn-ghost" onClick={onPrint} data-testid="invpay-print">🖨️ Cetak Faktur (dengan pembayaran)</button>
        </div>
      </div>
    </div></div>
  ), document.body);
}

const HIST_PAGE_SIZE = 50;
/* ── Nomor faktur dobel: 1 nomor tersimpan lebih dari sekali. Pilih 1 yang dipertahankan; sisanya
   dipindah ke cadangan (bukan dihapus permanen). Faktur yang sudah punya pembayaran dilindungi. ── */
/* ── Laporan "Penjualan per Pelanggan" (seperti Jurnal Mekari) dari faktur di Histori Dokumen ──
   Hanya membaca daftar yang sedang tampil (ikut filter entitas / tanggal / pelanggan / cari). Tidak mengubah data. */
function PenjualanPelangganModal({ docs, periode, onClose }) {
  const nkey = (v) => String(v || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  const rp = (n) => (Number(n) || 0).toLocaleString("id-ID", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const tglOf = (rec) => { const t = rec.meta && rec.meta.tanggalInvoice; const d = t && /^\d{4}-\d{2}-\d{2}/.test(t) ? t.slice(0, 10) : (rec.created_at || "").slice(0, 10); return d ? d.split("-").reverse().join("/") : ""; };
  const ketBersih = (k) => ketSatuBaris(k).replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
  const data = useMemo(() => {
    const inv = (docs || []).filter((r) => r.jenis === "invoice");
    const g = {};
    inv.forEach((rec) => {
      const k = nkey(rec.customer) || "-";
      const o = g[k] || (g[k] = { key: k, names: {}, docs: [] });
      o.names[rec.customer || "(tanpa nama)"] = (o.names[rec.customer || "(tanpa nama)"] || 0) + 1;
      o.docs.push(rec);
    });
    const out = Object.values(g).map((o) => {
      o.nama = Object.entries(o.names).sort((a, b) => b[1] - a[1])[0][0];
      o.docs.sort((a, b) => (tglOf(a).split("/").reverse().join("") + (a.no_dokumen || "")).localeCompare(tglOf(b).split("/").reverse().join("") + (b.no_dokumen || "")));
      o.rows = [];
      const t = { subtotal: 0, ppn: 0, pph: 0, premi: 0, total: 0, diterima: 0 };
      o.docs.forEach((rec) => {
        const tot = invTotalFromRec(rec); const pay = invPayFromRec(rec);
        (rec.lines || []).filter((l) => (Number(l.harga) || 0) > 0).forEach((l) => {
          const q = Number(l.qty) || 1;
          o.rows.push({ tgl: tglOf(rec), no: rec.no_dokumen || rec.meta?.no_invoice || "", ket: ketBersih(l.ket) || l.nama || "", qty: q, harga: Number(l.harga) || 0, jumlah: (Number(l.harga) || 0) * q });
        });
        t.subtotal += tot.subtotal; t.ppn += tot.ppn; t.pph += tot.pph; t.premi += tot.premi; t.total += tot.total; t.diterima += pay.diterima;
      });
      o.t = t; o.sisa = t.total - t.diterima;
      return o;
    });
    out.sort((a, b) => a.nama.localeCompare(b.nama));
    const G = out.reduce((a, o) => ({ subtotal: a.subtotal + o.t.subtotal, ppn: a.ppn + o.t.ppn, pph: a.pph + o.t.pph, premi: a.premi + o.t.premi, total: a.total + o.t.total, diterima: a.diterima + o.t.diterima }), { subtotal: 0, ppn: 0, pph: 0, premi: 0, total: 0, diterima: 0 });
    return { groups: out, G, n: inv.length };
  }, [docs]); // eslint-disable-line
  const esc = (v) => String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const tabelHtml = () => {
    let h = `<table border="1" cellspacing="0" cellpadding="4" style="border-collapse:collapse;font-family:Arial;font-size:11px">`;
    h += `<tr><th>Pelanggan / Tanggal</th><th>No. Faktur</th><th>Keterangan</th><th>Qty</th><th>Harga Satuan</th><th>Jumlah</th></tr>`;
    data.groups.forEach((o) => {
      h += `<tr><td colSpan="6"><b>${esc(o.nama)}</b></td></tr>`;
      o.rows.forEach((r) => { h += `<tr><td>${esc(r.tgl)}</td><td>${esc(r.no)}</td><td>${esc(r.ket)}</td><td align="right">${r.qty}</td><td align="right">${rp(r.harga)}</td><td align="right">${rp(r.jumlah)}</td></tr>`; });
      const sm = (lbl, v, b) => `<tr><td colSpan="5" align="right">${b ? "<b>" : ""}${lbl}${b ? "</b>" : ""}</td><td align="right">${b ? "<b>" : ""}${rp(v)}${b ? "</b>" : ""}</td></tr>`;
      h += sm("Subtotal", o.t.subtotal);
      if (o.t.ppn) h += sm("PPN", o.t.ppn);
      if (o.t.pph) h += sm("PPh 23 (dipotong)", -o.t.pph);
      if (o.t.premi) h += sm("Asuransi", o.t.premi);
      h += sm(`Total tagihan ${o.nama}`, o.t.total, true);
      if (o.t.diterima) { h += sm("Sudah dibayar", o.t.diterima); h += sm("Sisa", o.sisa, true); }
    });
    h += `<tr><td colSpan="5" align="right"><b>TOTAL SEMUA</b></td><td align="right"><b>${rp(data.G.total)}</b></td></tr></table>`;
    return h;
  };
  const kop = `<div style="font-family:Arial;text-align:center;margin-bottom:10px"><b style="font-size:15px">Penjualan per Pelanggan</b><br/>${esc(periode)}<br/>(dalam IDR)</div>`;
  const unduh = () => {
    const html = `<html><head><meta charset="utf-8"></head><body>${kop}${tabelHtml()}</body></html>`;
    const blob = new Blob(["\ufeff", html], { type: "application/vnd.ms-excel" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob);
    a.download = `penjualan_per_pelanggan_${new Date().toISOString().slice(0, 10)}.xls`;
    document.body.appendChild(a); a.click(); a.remove();
  };
  const cetak = () => {
    const w = window.open("", "aal_print"); if (!w) return;
    w.document.write(`<html><head><meta charset="utf-8"><title>Penjualan per Pelanggan</title><style>@page{size:A4 landscape;margin:10mm}body{font-family:Arial}</style></head><body>${kop}${tabelHtml()}</body></html>`);
    w.document.close(); w.focus(); setTimeout(() => w.print(), 300);
  };
  return createPortal((
    <div className="adm-vars"><div className="adm-modal-bg" onClick={onClose} data-testid="adm-ppp-modal">
      <div className="adm-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 980 }}>
        <div className="adm-modal-head">
          <div>
            <div className="adm-modal-title">📊 Penjualan per Pelanggan</div>
            <div className="adm-modal-sub">{periode} · {data.n} faktur · {data.groups.length} pelanggan. Ikut filter yang sedang dipakai.</div>
          </div>
          <button className="adm-modal-close" onClick={onClose} aria-label="Tutup">✕</button>
        </div>
        <div className="adm-modal-body" style={{ overflowX: "auto" }}>
          {data.n === 0 ? <div>Tidak ada faktur pada filter ini.</div> : (
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
              <thead><tr style={{ textAlign: "left", opacity: 0.7 }}><th>Pelanggan / Tanggal</th><th>No. Faktur</th><th>Keterangan</th><th style={{ textAlign: "right" }}>Qty</th><th style={{ textAlign: "right" }}>Harga</th><th style={{ textAlign: "right" }}>Jumlah</th></tr></thead>
              <tbody>
                {data.groups.map((o) => (
                  <Fragment key={o.key}>
                    <tr><td colSpan="6" style={{ paddingTop: 12, fontWeight: 800, color: "#58a6ff" }}>{o.nama}</td></tr>
                    {o.rows.map((r, i) => (
                      <tr key={i} style={{ borderTop: "1px solid rgba(255,255,255,0.07)" }}>
                        <td>{r.tgl}</td><td>{r.no}</td><td>{r.ket}</td>
                        <td style={{ textAlign: "right" }}>{r.qty}</td><td style={{ textAlign: "right" }}>{rp(r.harga)}</td><td style={{ textAlign: "right" }}>{rp(r.jumlah)}</td>
                      </tr>
                    ))}
                    <tr><td colSpan="5" style={{ textAlign: "right", opacity: 0.75 }}>Subtotal{o.t.ppn ? " · PPN " + rp(o.t.ppn) : ""}{o.t.pph ? " · PPh23 −" + rp(o.t.pph) : ""}{o.t.premi ? " · Asuransi " + rp(o.t.premi) : ""}</td><td style={{ textAlign: "right" }}>{rp(o.t.subtotal)}</td></tr>
                    <tr><td colSpan="5" style={{ textAlign: "right", fontWeight: 800 }}>Total tagihan {o.nama}{o.t.diterima ? ` · dibayar ${rp(o.t.diterima)} · sisa ${rp(o.sisa)}` : ""}</td><td style={{ textAlign: "right", fontWeight: 800 }}>{rp(o.t.total)}</td></tr>
                  </Fragment>
                ))}
                <tr><td colSpan="5" style={{ textAlign: "right", fontWeight: 900, paddingTop: 12 }}>TOTAL SEMUA</td><td style={{ textAlign: "right", fontWeight: 900, paddingTop: 12, color: "#3fb950" }}>{rp(data.G.total)}</td></tr>
              </tbody>
            </table>
          )}
        </div>
        <div className="adm-modal-foot">
          <button className="adm-btn adm-btn-gold" onClick={unduh} disabled={!data.n} data-testid="adm-ppp-xls">⬇️ Unduh Excel</button>
          <button className="adm-btn" onClick={cetak} disabled={!data.n}>🖨️ Cetak / PDF</button>
          <button className="adm-btn adm-btn-ghost" onClick={onClose}>Tutup</button>
        </div>
      </div>
    </div></div>
  ), document.body);
}

function DupFakturModal({ headers, onClose, onDone }) {
  const [groups, setGroups] = useState(null);
  const [keep, setKeep] = useState({});      // no -> id yang dipertahankan
  const [plan, setPlan] = useState({});      // no -> pratinjau
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState("");
  const rp = (n) => "Rp " + (Number(n) || 0).toLocaleString("id-ID");
  const fmt = (iso) => { try { return new Date(iso).toLocaleString("id-ID", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }); } catch { return iso || "—"; } };
  const load = useCallback(async () => {
    try {
      const r = await axios.get(`${API}/admin/doc-duplikat`, { headers });
      const gs = r.data.groups || [];
      setGroups(gs);
      setKeep((k) => { const x = { ...k }; gs.forEach((g) => { if (!x[g.no_dokumen]) x[g.no_dokumen] = g.saran_pertahankan; }); return x; });
    } catch (e) { setErr(e.response?.data?.detail || "Gagal memuat"); setGroups([]); }
  }, [headers]); // eslint-disable-line
  useEffect(() => { load(); }, [load]);
  const call = async (g, dry) => {
    setBusy(g.no_dokumen); setErr("");
    try {
      const r = await axios.post(`${API}/admin/doc-duplikat/bereskan`, { no_dokumen: g.no_dokumen, keep_id: keep[g.no_dokumen], dry_run: dry }, { headers });
      if (dry) setPlan((p) => ({ ...p, [g.no_dokumen]: r.data }));
      else { setPlan((p) => { const x = { ...p }; delete x[g.no_dokumen]; return x; }); await load(); onDone(); }
    } catch (e) { setErr(e.response?.data?.detail || "Gagal"); } finally { setBusy(""); }
  };
  const apply = (g) => {
    const p = plan[g.no_dokumen];
    if (!p) return;
    if (window.confirm(`Pertahankan 1 faktur ${g.no_dokumen} dan pindahkan ${p.dihapus} lainnya ke cadangan?`)) call(g, false);
  };
  return createPortal((
    <div className="adm-vars"><div className="adm-modal-bg" onClick={onClose} data-testid="adm-dup-modal">
      <div className="adm-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 640 }}>
        <div className="adm-modal-head">
          <div>
            <div className="adm-modal-title">⚠️ Nomor Faktur Dobel</div>
            <div className="adm-modal-sub">Pilih yang dipertahankan. Sisanya dipindah ke cadangan, bukan dihapus permanen.</div>
          </div>
          <button className="adm-modal-close" onClick={onClose} aria-label="Tutup">✕</button>
        </div>
        <div className="adm-modal-body">
          {err ? <div style={{ color: "#f85149", fontSize: 13, marginBottom: 10 }}>{err}</div> : null}
          {groups === null ? <div>Memuat…</div> : null}
          {groups && groups.length === 0 ? <div style={{ color: "#3fb950", fontWeight: 700 }}>✓ Tidak ada nomor faktur yang dobel.</div> : null}
          {(groups || []).map((g) => (
            <div key={g.no_dokumen} style={{ border: "1px solid var(--border, #30363d)", borderRadius: 10, padding: 10, marginBottom: 10 }}>
              <div style={{ fontWeight: 800, marginBottom: 6 }}>{g.no_dokumen} · {g.items.length} salinan</div>
              {g.items.map((it) => (
                <label key={it.id} style={{ display: "flex", gap: 8, alignItems: "flex-start", padding: "6px 0", borderTop: "1px solid var(--border, #30363d)", cursor: "pointer", fontSize: 12.5 }}>
                  <input type="radio" name={`keep-${g.no_dokumen}`} checked={keep[g.no_dokumen] === it.id}
                    onChange={() => { setKeep({ ...keep, [g.no_dokumen]: it.id }); setPlan((p) => { const x = { ...p }; delete x[g.no_dokumen]; return x; }); }} data-testid={`adm-dup-keep-${it.id}`} />
                  <span style={{ flex: 1 }}>
                    <b>{fmt(it.created_at)}</b> · {it.customer || "—"}<br />
                    {it.baris} baris · subtotal {rp(it.subtotal)}
                    {it.pembayaran_n ? <span style={{ color: "#3fb950" }}> · 💰 {it.pembayaran_n} pembayaran ({rp(it.pembayaran_total)})</span> : null}
                    {it.stempel ? " · 🖋️ ada TTD/stempel" : ""}
                    {g.saran_pertahankan === it.id ? <span style={{ color: "#EF9F27" }}> · disarankan</span> : null}
                  </span>
                </label>
              ))}
              <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
                <button className="adm-btn adm-btn-sm" disabled={busy === g.no_dokumen} onClick={() => call(g, true)}>🔍 Pratinjau</button>
                {plan[g.no_dokumen] ? <button className="adm-btn adm-btn-sm adm-btn-gold" disabled={busy === g.no_dokumen} onClick={() => apply(g)} data-testid={`adm-dup-apply-${g.no_dokumen}`}>✅ Rapikan ({plan[g.no_dokumen].dihapus} dipindah ke cadangan)</button> : null}
              </div>
            </div>
          ))}
        </div>
        <div className="adm-modal-foot"><button className="adm-btn adm-btn-ghost" onClick={onClose}>Tutup</button></div>
      </div>
    </div></div>
  ), document.body);
}

/* ── TTD + Stempel + Materai untuk faktur yang sudah tersimpan ──
   Satu gambar gabungan (PNG latar transparan paling bagus). Dipasang ke faktur ini saja,
   atau sekalian dijadikan bawaan untuk semua faktur baru. Nomor, baris, dan nominal tidak berubah. */
function StempelModal({ rec, headers, onClose, onDone }) {
  const [img, setImg] = useState(null);            // gambar baru yang dipilih
  const [cur, setCur] = useState(null);            // gambar yang sudah terpasang di faktur
  const [asDefault, setAsDefault] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => {
    axios.get(`${API}/admin/doc-history/${rec.id}`, { headers }).then((r) => setCur(r.data?.meta?.stempel || null)).catch(() => {});
  }, [rec.id]); // eslint-disable-line
  const onFile = (e) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    if (!/^image\/(png|jpe?g|webp)$/.test(f.type)) { setErr("Gambar harus PNG, JPG, atau WEBP."); return; }
    if (f.size > 3 * 1024 * 1024) { setErr("Ukuran gambar maksimal 3 MB."); return; }
    setErr("");
    const r = new FileReader();
    r.onload = () => setImg(r.result);
    r.readAsDataURL(f);
  };
  const save = async (andPrint) => {
    if (!img) { setErr("Pilih gambarnya dulu."); return; }
    setBusy(true); setErr("");
    try {
      await axios.patch(`${API}/admin/doc-history/${rec.id}/stempel`, { stempel: img }, { headers });
      if (asDefault) {
        await axios.put(`${API}/admin/doc-stempel`, { stempel: img }, { headers });
        DOC_DEFAULT_STEMPEL = img;
      }
      onDone(andPrint);
    } catch (e) { setErr(e.response?.data?.detail || "Gagal menyimpan"); } finally { setBusy(false); }
  };
  const [bawaanAda, setBawaanAda] = useState(!!DOC_DEFAULT_STEMPEL);
  const matikanBawaan = async () => {
    if (!window.confirm("Matikan gambar bawaan? Faktur BARU tidak lagi otomatis bertanda tangan/berstempel. Faktur yang sudah dipasangi gambar tidak berubah.")) return;
    setBusy(true);
    try { await axios.put(`${API}/admin/doc-stempel`, { stempel: null }, { headers }); DOC_DEFAULT_STEMPEL = null; setBawaanAda(false); }
    catch (e) { setErr(e.response?.data?.detail || "Gagal mematikan bawaan"); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!window.confirm("Hapus TTD/stempel dari faktur ini?")) return;
    setBusy(true);
    try { await axios.patch(`${API}/admin/doc-history/${rec.id}/stempel`, { stempel: null }, { headers }); onDone(false); }
    catch (e) { setErr(e.response?.data?.detail || "Gagal menghapus"); } finally { setBusy(false); }
  };
  const shown = img || cur;
  return createPortal((
    <div className="adm-vars">
    <div className="adm-modal-bg" onClick={onClose} data-testid="adm-stempel-modal">
      <div className="adm-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 480 }}>
        <div className="adm-modal-head">
          <div>
            <div className="adm-modal-title">🖋️ TTD, Stempel &amp; Materai</div>
            <div className="adm-modal-sub">{rec.no_dokumen || rec.jenis_label} · {rec.customer || ""}</div>
          </div>
          <button className="adm-modal-close" onClick={onClose} aria-label="Tutup">✕</button>
        </div>
        <div className="adm-modal-body">
          <div style={{ border: "1px dashed var(--border, #30363d)", borderRadius: 8, minHeight: 130, display: "flex", alignItems: "center", justifyContent: "center", background: "#fff", marginBottom: 12, padding: 8 }}>
            {shown ? <img src={shown} alt="TTD stempel" style={{ maxWidth: "100%", maxHeight: 180, objectFit: "contain" }} data-testid="adm-stempel-preview" />
              : <span style={{ color: "#6b7280", fontSize: 13 }}>Belum ada gambar terpasang di faktur ini</span>}
          </div>
          <label className="adm-btn adm-btn-sm" style={{ display: "inline-block", cursor: "pointer" }}>
            📁 {shown ? "Ganti gambar" : "Pilih gambar"} (PNG / JPG)
            <input type="file" accept="image/png,image/jpeg,image/webp" onChange={onFile} style={{ display: "none" }} data-testid="adm-stempel-file" />
          </label>
          <div style={{ fontSize: 11, color: "var(--text-mute)", margin: "8px 0 12px" }}>
            Pakai gambar gabungan TTD + stempel + materai. PNG dengan latar transparan paling rapi. Maksimal 3 MB.
          </div>
          <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13 }}>
            <input type="checkbox" checked={asDefault} onChange={(e) => setAsDefault(e.target.checked)} data-testid="adm-stempel-default" />
            Jadikan bawaan untuk semua faktur baru juga
          </label>
          {bawaanAda ? (
            <div style={{ marginTop: 10, fontSize: 12, color: "var(--text-mute)" }}>
              Ada gambar bawaan untuk faktur baru. <button type="button" className="adm-btn adm-btn-sm adm-btn-ghost" onClick={matikanBawaan} disabled={busy} data-testid="adm-stempel-matikan-bawaan">Matikan bawaan</button>
            </div>
          ) : null}
          <div style={{ marginTop: 10, fontSize: 11.5, color: "var(--text-mute)" }}>
            Mau cetak <b>tanpa</b> TTD/stempel (untuk stempel basah)? Pakai tombol <b>📄 Polos</b> di daftar histori, gambar tetap tersimpan di faktur.
          </div>
          {err ? <div style={{ color: "#f85149", fontSize: 13, marginTop: 10 }}>{err}</div> : null}
        </div>
        <div className="adm-modal-foot">
          {cur ? <button className="adm-btn adm-btn-ghost" disabled={busy} onClick={remove}>🗑 Hapus dari faktur</button> : null}
          <button className="adm-btn adm-btn-green" disabled={busy || !img} onClick={() => save(false)} data-testid="adm-stempel-save">💾 Simpan</button>
          <button className="adm-btn adm-btn-gold" disabled={busy || !img} onClick={() => save(true)} data-testid="adm-stempel-print">🖨️ Simpan &amp; Cetak</button>
        </div>
      </div>
    </div>
    </div>
  ), document.body);
}

function HistoriDokumen({ headers }) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState("");            // jenis (chip) — fetch server-side
  const [err, setErr] = useState("");
  const [priceRows, setPriceRows] = useState([]);   // Daftar Harga (job supplier lunas)
  const [priceJual, setPriceJual] = useState([]);     // Daftar Harga JUAL: harga per unit yang sudah ditagih (invoice pelanggan)
  const [priceMode, setPriceMode] = useState("jual"); // "jual" (invoice pelanggan) | "beli" (supplier lunas)
  const [priceFail, setPriceFail] = useState({ jual: false, beli: false });

  // Filter tambahan (client-side, hanya untuk tampilan — tidak mengubah data).
  const [fEntity, setFEntity] = useState("all");     // all | pt-alyssa | cv-alyssa-trans
  const [fDari, setFDari] = useState("");
  const [fSampai, setFSampai] = useState("");
  const [fQ, setFQ] = useState("");                  // no dokumen / customer / PO
  const [fCust, setFCust] = useState("");            // kunci nama pelanggan (alfanumerik saja)
  const [page, setPage] = useState(1);
  const [fakturWaBusy, setFakturWaBusy] = useState("");
  const [simpanKalk, setSimpanKalk] = useState(null);   // penawaran yang sedang diberi nama + disimpan ke Kalkulator HPP   // id faktur yang sedang dibuat gambarnya untuk WhatsApp
  const [payRec, setPayRec] = useState(null);        // faktur yang lagi dibuka modal pembayarannya
  const [editRec, setEditRec] = useState(null);      // faktur yang lagi dibuka modal Edit / Tambah Unit
  const [stempelRec, setStempelRec] = useState(null); // faktur yang lagi dibuka modal TTD / Stempel / Materai
  const [suratRec, setSuratRec] = useState(null);     // faktur yang lagi dibuka modal Surat Permohonan Pembayaran
  const [showDup, setShowDup] = useState(false);      // modal nomor faktur dobel
  const [showPPP, setShowPPP] = useState(false);      // laporan penjualan per pelanggan

  // Unduh Excel unit PO pelanggan yang belum masuk invoice di Histori Dokumen.
  const belumDitagihExcel = async () => {
    const nama = window.prompt("Kata kunci nama pelanggan (pendek saja, mis. BRI):", "BRI");
    if (!nama || !nama.trim()) return;
    try {
      const r = await axios.get(`${API}/admin/belum-ditagih.xlsx`, { headers, params: { customer: nama.trim() }, responseType: "blob" });
      const [belum, sudah, inv] = String(r.headers["x-ringkas"] || "0/0/0").split("/");
      const url = URL.createObjectURL(r.data);
      const a = document.createElement("a");
      a.href = url; a.download = `belum-ditagih-${nama.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-")}.xlsx`;
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      window.alert(`Excel diunduh.\nBelum ditagih: ${belum} unit\nSudah ada di ${inv} invoice: ${sudah} unit`);
    } catch (e) { window.alert("Gagal: " + (e?.response?.status === 400 ? "nama pelanggan kosong" : "server error")); }
  };

  // Impor sekali jalan: berkas lama berlabel "Scan" di Berkas pesanan yang belum ada di Histori. Hitung dulu, minta konfirmasi, baru tulis.
  const [imporBusy, setImporBusy] = useState(false);
  const imporScanLama = async () => {
    setImporBusy(true);
    try {
      const { data: h } = await axios.post(`${API}/admin/doc-history/scan-impor`, null, { headers, params: { dry_run: true } });
      if (!h.kandidat) { alert("Tidak ada scan lama yang perlu diimpor. Semua sudah tercatat di Histori."); return; }
      const contoh = (h.contoh || []).map((c) => `• ${c.order_id} — ${c.pelanggan || "(tanpa nama)"}`).join("\n");
      if (!window.confirm(`${h.kandidat} berkas scan lama belum ada di Histori Dokumen.\n\nContoh:\n${contoh}\n\nImpor sekarang? Berkas pesanan tidak diubah; tanggal histori = tanggal upload aslinya.`)) return;
      const { data: r } = await axios.post(`${API}/admin/doc-history/scan-impor`, null, { headers, params: { dry_run: false } });
      alert(`${r.diimpor} berkas scan lama masuk ke Histori Dokumen.`);
      load();
    } catch (e) { alert("Gagal impor: " + (e?.response?.data?.detail || "cek koneksi lalu coba lagi")); }
    finally { setImporBusy(false); }
  };

  const isPrice = filter === "__pricelist";
  // Nomor faktur yang tersimpan lebih dari sekali (untuk lencana & banner; tampilan saja).
  const dupCount = useMemo(() => {
    const c = {};
    items.forEach((r) => { if (r.jenis === "invoice" && r.no_dokumen) c[r.no_dokumen] = (c[r.no_dokumen] || 0) + 1; });
    return c;
  }, [items]);
  const dupNomor = Object.values(dupCount).filter((n) => n > 1).length;

  const load = useCallback(async () => {
    setLoading(true); setErr("");
    try {
      if (filter === "__pricelist") {
        const [jual, beli] = await Promise.allSettled([
          axios.get(`${API}/admin/doc-history-pricelist`, { headers }),
          axios.get(`${API}/admin/suppliers/pricelist`, { headers }),
        ]);
        if (jual.status === "rejected" && beli.status === "rejected") throw new Error("pricelist");
        setPriceJual(jual.status === "fulfilled" ? (jual.value.data?.items || []) : []);
        setPriceRows(beli.status === "fulfilled" ? (beli.value.data?.items || []) : []);
        setPriceFail({ jual: jual.status === "rejected", beli: beli.status === "rejected" });
      } else {
        // limit dinaikkan supaya filter/pagination client punya cukup data terbaru.
        const params = { limit: 1000 };
        if (filter) params.jenis = filter;
        const { data } = await axios.get(`${API}/admin/doc-history`, { headers, params });
        setItems(data.items || []);
      }
    } catch (e) {
      setErr(filter === "__pricelist" ? "Gagal memuat daftar harga." : "Gagal memuat histori dokumen.");
    } finally { setLoading(false); }
  }, [filter, headers]);

  useEffect(() => { load(); }, [load]);

  // Normalisasi pembacaan (backward-compatible): dokumen lama tanpa entity_id
  // dianggap PT Alyssa (historis memang PT). Tanggal dokumen = tanggal invoice
  // kalau ada, kalau tidak pakai created_at. PO ditarik dari lines existing.
  const entityOf = (rec) => (rec.meta && rec.meta.entity_id) || DEFAULT_ENTITY_ID;
  const docDate = (rec) => {
    const ti = rec.meta && rec.meta.tanggalInvoice;
    if (ti && /^\d{4}-\d{2}-\d{2}/.test(ti)) return ti.slice(0, 10);
    if (rec.created_at) { try { return new Date(rec.created_at).toISOString().slice(0, 10); } catch { return ""; } }
    return "";
  };
  const poOfRec = (rec) => [rec.meta?.no_po_pelanggan, ...(rec.lines || []).map((l) => (l.customer_po_number ?? l.po ?? ""))].filter(Boolean).join(" ");
  // Pencarian abaikan titik/koma/spasi/strip: "PT.Transkon" = "PT TRANSKON", "INV-0171" = "INV0171".
  const nk = (v) => String(v || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  const searchBlob = (rec) => nk([
    rec.no_dokumen, rec.meta && rec.meta.no_invoice, rec.customer, rec.meta && rec.meta.customer_nama,
    rec.judul, (rec.order_ids || []).join(" "), poOfRec(rec), rec.meta && rec.meta.nopol, rec.meta && rec.meta.no_rangka, rec.meta && rec.meta.file_name,
  ].filter(Boolean).join(" "));
  // Daftar pelanggan unik (nama beda titik/spasi dianggap satu) untuk dropdown.
  const custOptions = useMemo(() => {
    const m = {};
    items.forEach((r) => {
      const k = nk(r.customer); if (!k) return;
      const o = m[k] || (m[k] = { key: k, n: 0, names: {} });
      o.n += 1; o.names[r.customer] = (o.names[r.customer] || 0) + 1;
    });
    return Object.values(m).map((o) => ({ key: o.key, n: o.n, label: Object.entries(o.names).sort((a, b) => b[1] - a[1])[0][0] }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [items]);

  const filteredDocs = useMemo(() => {
    const toks = fQ.trim().split(/\s+/).map(nk).filter(Boolean);
    return items.filter((rec) => {
      if (fEntity !== "all" && entityOf(rec) !== fEntity) return false;
      if (fCust && nk(rec.customer) !== fCust) return false;
      const d = docDate(rec);
      if (fDari && (!d || d < fDari)) return false;
      if (fSampai && (!d || d > fSampai)) return false;
      if (toks.length) { const blob = searchBlob(rec), un = infoCariUnit(rec); if (!toks.every((t) => blob.includes(t) || cocokUnitToken(un, t))) return false; }
      return true;
    });
  }, [items, fEntity, fCust, fDari, fSampai, fQ]);

  // Reset ke halaman 1 tiap filter berubah (termasuk jenis chip).
  useEffect(() => { setPage(1); }, [fEntity, fCust, fDari, fSampai, fQ, filter]);
  const totalPages = Math.max(1, Math.ceil(filteredDocs.length / HIST_PAGE_SIZE));
  const pageSafe = Math.min(page, totalPages);
  const pageItems = filteredDocs.slice((pageSafe - 1) * HIST_PAGE_SIZE, pageSafe * HIST_PAGE_SIZE);

  const isoToday = () => new Date().toISOString().slice(0, 10);
  const quickBulan = () => { const d = new Date(); setFDari(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`); setFSampai(isoToday()); };
  const quickTahun = () => { const d = new Date(); setFDari(`${d.getFullYear()}-01-01`); setFSampai(isoToday()); };
  const resetFilter = () => { setFEntity("all"); setFCust(""); setFDari(""); setFSampai(""); setFQ(""); setFilter(""); setPage(1); };

  // Kirim faktur lewat WhatsApp sebagai gambar tajam (Web Share → pilih WhatsApp/kontak; fallback unduh).
  // polos=true → tanpa TTD/stempel (untuk stempel basah); polos=false → dengan TTD/stempel terpasang.
  // Nomor faktur sudah ada → tidak mengambil nomor baru & tidak membuat faktur baru di Histori.
  const kirimWaFaktur = async (rec0, polos) => {
    setFakturWaBusy(rec0.id + (polos ? ":p" : ":s"));
    try {
      let rec = rec0;
      try { const resp = await axios.get(`${API}/admin/doc-history/${rec0.id}`, { headers }); if (resp.data) rec = resp.data; } catch {}
      const meta = rec.meta || {};
      const r = await imageInvoiceDoc(rec.lines, meta.withTax, { ...meta, no_invoice: rec.no_dokumen || meta.no_invoice, payments: rec.payments || [], tanpaStempel: !!polos });
      if (r.hasil === "diunduh") alert("Gambar faktur diunduh. Buka WhatsApp lalu kirim dari galeri/unduhan.");
    } catch (e) { alert("Gagal membuat gambar faktur. Coba lagi."); }
    setFakturWaBusy("");
  };

  // Kirim penawaran dari Histori sebagai gambar tajam lewat WhatsApp (nomor & template sama seperti saat dibuat).
  const kirimWaPenawaran = async (rec0) => {
    setFakturWaBusy(rec0.id + ":pnw");
    try {
      let rec = rec0;
      try { const resp = await axios.get(`${API}/admin/doc-history/${rec0.id}`, { headers }); if (resp.data) rec = resp.data; } catch {}
      const hasil = await simpanPenawaranGambar(rec.units || [], { ...(rec.meta || {}), noDoc: rec.no_dokumen });
      if (hasil === "diunduh") alert("Gambar penawaran diunduh. Buka WhatsApp lalu kirim dari galeri/unduhan.");
    } catch (e) { alert("Gagal membuat gambar penawaran. Coba lagi."); }
    setFakturWaBusy("");
  };

  // Kirim rekap supplier dari Histori sebagai gambar tajam lewat WhatsApp.
  const kirimWaSupplier = async (rec0) => {
    setFakturWaBusy(rec0.id + ":sup");
    try {
      let rec = rec0;
      try { const resp = await axios.get(`${API}/admin/doc-history/${rec0.id}`, { headers }); if (resp.data) rec = resp.data; } catch {}
      const hasil = await imageSupplierA4({ nama: rec.meta?.supplier_nama || rec.customer || "-", jobs: rec.units || [] }, null, rec.meta?.no_dokumen || rec.no_dokumen, rec.meta?.tanggal);
      if (hasil === "diunduh") alert("Gambar rekap diunduh. Buka WhatsApp lalu kirim dari galeri/unduhan.");
    } catch (e) { alert("Gagal membuat gambar rekap. Coba lagi."); }
    setFakturWaBusy("");
  };

  const reprint = async (rec0, opts) => {
    // Ambil record lengkap (termasuk stempel yang di-exclude dari daftar).
    let rec = rec0;
    try { const resp = await axios.get(`${API}/admin/doc-history/${rec0.id}`, { headers }); if (resp.data) rec = resp.data; } catch {}
    if (rec.jenis === "invoice" && opts && opts.dotmatrix) {
      // Tarik alamat/NPWP pelanggan dari buku Kontak (server, fallback lokal). Gagal → tetap cetak tanpa alamat.
      let kontak = null;
      try {
        const nm = rec.customer || rec.meta?.customer_nama || "";
        let list = [];
        try { const rc = await axios.get(`${API}/admin/contacts`, { headers, params: { jenis: "pelanggan" } }); list = rc.data?.items || []; } catch { list = loadContacts(); }
        list = list.filter((c) => (c.jenis || "pelanggan") === "pelanggan");
        const names = (c) => [c.nama, c.perusahaan].filter(Boolean);
        kontak = list.find((c) => names(c).some((n) => normName(n) === normName(nm)))
          || list.find((c) => names(c).some((n) => similarName(n, nm))) || null;
      } catch {}
      printInvoiceDotMatrix(rec, kontak);
    } else if (rec.jenis === "invoice") {
      printInvoiceDoc(rec.lines, rec.meta?.withTax, { ...(rec.meta || {}), payments: rec.payments || [], tanpaStempel: !!(opts && opts.polos) });
    } else if (rec.jenis === "permohonan_bayar") {
      cetakUlangSurat(rec, DOC_DEFAULT_STEMPEL);   // nomor & isi sama seperti saat dibuat; tidak diarsipkan lagi
    } else if (rec.jenis === "penawaran") {
      // Cetak ulang: nomor penawaran SAMA (tidak mengambil nomor baru) dan tidak diarsipkan lagi.
      printPenawaran(rec.units || [], { ...(rec.meta || {}), noDoc: rec.no_dokumen });
    } else if (rec.jenis === "supplier") {
      printSupplierA4({ nama: rec.meta?.supplier_nama || rec.customer || "-", jobs: rec.units || [] }, null, rec.meta?.no_dokumen || rec.no_dokumen, rec.meta?.tanggal);
    } else if (rec.jenis === "jadwal") {
      printJadwalDoc(rec.meta || {}, rec.units || []);
    } else if (rec.jenis === "jadwal_gabungan") {
      printJadwalGabungan(rec.meta || {}, rec.units || []);
    }
  };

  // Koreksi nomor faktur (mis. salah ketik nomor manual). Baris & nominal tidak berubah.
  const ubahNomor = async (rec) => {
    const lama = rec.no_dokumen || rec.meta?.no_invoice || "";
    const baru = window.prompt(`Nomor faktur untuk ${rec.customer || "faktur ini"}:\n(sekarang: ${lama})`, lama);
    if (baru == null) return;
    const nomor = baru.trim();
    if (!nomor || nomor === lama) return;
    try {
      await axios.patch(`${API}/admin/doc-history/${rec.id}/nomor`, { no_dokumen: nomor }, { headers });
      setItems((xs) => xs.map((x) => (x.id === rec.id ? { ...x, no_dokumen: nomor, meta: { ...(x.meta || {}), no_invoice: nomor } } : x)));
    } catch (e) {
      alert(e.response?.data?.detail || "Gagal mengubah nomor");
    }
  };

  const del = async (rec) => {
    if (!window.confirm(`Hapus dokumen ini dari histori?\n\n${rec.no_dokumen || rec.jenis_label}\n${rec.customer || ""}`)) return;
    // optimistic
    setItems((xs) => xs.filter((x) => x.id !== rec.id));
    try {
      await axios.delete(`${API}/admin/doc-history/${rec.id}`, { headers });
    } catch (e) {
      alert("Gagal menghapus. Muat ulang halaman.");
      load();
    }
  };

  const fmtWhen = (iso) => {
    if (!iso) return "—";
    try {
      const d = new Date(iso);
      return d.toLocaleDateString("id-ID", { day: "2-digit", month: "short", year: "numeric" }) +
        " · " + d.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" });
    } catch { return iso.slice(0, 16).replace("T", " "); }
  };

  const countUnits = (rec) =>
    rec.jenis === "invoice" ? `${(rec.lines || []).length} baris`
      : rec.jenis === "penawaran" ? `${rec.meta?.jumlah_rute ?? (rec.units || []).length} rute · ${rec.meta?.mode === "draft" ? "Opsi Harga" : "Resmi"}`
      : rec.jenis === "permohonan_bayar" ? `Rp ${(Number(rec.meta?.nominal) || 0).toLocaleString("id-ID")} · Inv ${rec.meta?.invoice_no || "-"}`
      : rec.jenis === "scan" ? `${rec.meta?.file_name || "berkas"}${rec.meta?.nopol ? ` · ${rec.meta.nopol}` : ""}`
      : `${(rec.units || []).length} unit`;

  return (
    <div className="adm-dochist" data-testid="adm-dochist">
      {simpanKalk && <SimpanKeKalkulator rec={simpanKalk} headers={headers} onClose={() => setSimpanKalk(null)} onDone={() => load()} />}
      <div className="adm-dochist-filters">
        {DOC_HIST_FILTERS.map((f) => (
          <button key={f.key || "all"}
            className={`adm-dochist-chip${filter === f.key ? " active" : ""}`}
            onClick={() => setFilter(f.key)} data-testid={`dochist-filter-${f.key || "all"}`}>
            {f.label}
          </button>
        ))}
        {filter === "scan" && (
          <button className="adm-dochist-chip" onClick={imporScanLama} disabled={imporBusy} title="Masukkan berkas Scan Berkas lama (sebelum fitur ini) ke Histori" data-testid="dochist-impor-scan" style={{ marginLeft: "auto" }}>{imporBusy ? "Memproses…" : "📥 Impor scan lama"}</button>
        )}
        <button className="adm-dochist-chip" onClick={load} title="Muat ulang" style={filter === "scan" ? undefined : { marginLeft: "auto" }}>↻</button>
      </div>

      {!isPrice && (() => {
        const inpS = { background: "#0d1117", border: "1px solid #30363d", borderRadius: 8, color: "#e6edf3", padding: "7px 9px", fontSize: 13, width: "100%", boxSizing: "border-box" };
        const lblS = { fontSize: 10.5, color: "#8b949e", fontWeight: 700, textTransform: "uppercase", letterSpacing: ".04em", marginBottom: 3, display: "block" };
        const btnS = { padding: "7px 12px", borderRadius: 8, border: "1px solid #30363d", background: "none", color: "#e6edf3", cursor: "pointer", fontSize: 12.5, fontWeight: 700, whiteSpace: "nowrap" };
        return (
          <div data-testid="dochist-filterbar" style={{ background: "#11161f", border: "1px solid #232a36", borderRadius: 10, padding: 10, margin: "8px 0 12px" }}>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", gap: 8 }}>
              <div>
                <label style={lblS}>Entitas</label>
                <select style={inpS} value={fEntity} onChange={(e) => setFEntity(e.target.value)} data-testid="dochist-entity">
                  <option value="all">Semua Entitas</option>
                  {Object.values(DOC_ENTITIES).map((en) => (<option key={en.id} value={en.id}>{en.name}</option>))}
                </select>
              </div>
              <div>
                <label style={lblS}>Pelanggan</label>
                <select style={inpS} value={fCust} onChange={(e) => setFCust(e.target.value)} data-testid="dochist-cust">
                  <option value="">Semua Pelanggan</option>
                  {custOptions.map((o) => (<option key={o.key} value={o.key}>{o.label} ({o.n})</option>))}
                </select>
              </div>
              <div><label style={lblS}>Dari Tanggal</label><input type="date" style={inpS} value={fDari} onChange={(e) => setFDari(e.target.value)} data-testid="dochist-dari" /></div>
              <div><label style={lblS}>Sampai Tanggal</label><input type="date" style={inpS} value={fSampai} onChange={(e) => setFSampai(e.target.value)} data-testid="dochist-sampai" /></div>
              <div><label style={lblS}>Cari (No. Dok / Customer / PO / Nopol / No. Rangka)</label><input type="text" style={inpS} value={fQ} onChange={(e) => setFQ(e.target.value)} placeholder="cth: INV-000123 / PT Maju / B 1234 XYZ / 4 angka belakang no. rangka" data-testid="dochist-q" /></div>
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginTop: 10 }}>
              <button style={btnS} onClick={quickBulan} data-testid="dochist-bulan">Bulan ini</button>
              <button style={btnS} onClick={quickTahun} data-testid="dochist-tahun">Tahun ini</button>
              <button style={{ ...btnS, borderColor: "#3fb950", color: "#3fb950" }} onClick={() => setShowPPP(true)} data-testid="dochist-ppp">📊 Laporan Penjualan per Pelanggan</button>
              <button style={{ ...btnS, borderColor: "#58a6ff", color: "#58a6ff" }} onClick={belumDitagihExcel} data-testid="dochist-belum-tagih">⬇ PO Belum Ditagih (Excel)</button>
              <div style={{ flex: 1 }} />
              <button style={{ ...btnS, borderColor: "#1f6feb", color: "#58a6ff" }} onClick={load} data-testid="dochist-apply">Terapkan Filter</button>
              <button style={btnS} onClick={resetFilter} data-testid="dochist-reset">Reset Filter</button>
            </div>
            <div style={{ fontSize: 11.5, color: "#8b949e", marginTop: 8 }}>Filter berlaku langsung saat diubah. <b style={{ color: "#3fb950" }}>Terapkan Filter</b> = tarik data terbaru dari server. Filter ini hanya untuk tampilan — tidak mengubah dokumen.</div>
          </div>
        );
      })()}

      {loading ? (
        <div className="adm-dochist-empty">Memuat…</div>
      ) : err ? (
        <div className="adm-dochist-empty" style={{ color: "#e06b6b" }}>{err}</div>
      ) : isPrice ? (
        <div>
          <div style={{ display: "flex", gap: 8, marginBottom: 10, flexWrap: "wrap" }}>
            {[["jual", "💰 Harga Jual (sudah ditagih)"], ["beli", "🚚 Harga Beli (supplier lunas)"]].map(([k, lb]) => (
              <button key={k} className={"adm-btn " + (priceMode === k ? "adm-btn-gold" : "adm-btn-ghost")} onClick={() => setPriceMode(k)} data-testid={`pricelist-mode-${k}`}>{lb}</button>
            ))}
          </div>
          {priceFail[priceMode] && <div style={{ color: "#e06b6b", fontSize: 12.5, marginBottom: 8 }}>Sebagian data gagal dimuat. Tekan ↻ untuk coba lagi.</div>}
          <PermintaanHarga headers={headers} />
          <DaftarHargaGrid rows={priceMode === "jual" ? priceJual : priceRows} mode={priceMode} />
        </div>
      ) : filteredDocs.length === 0 ? (
        <div className="adm-dochist-empty">
          {items.length === 0 ? (
            <>
              <div style={{ fontSize: 30, marginBottom: 8 }}>🗂️</div>
              Belum ada dokumen tersimpan.<br />
              <span style={{ fontSize: 12, opacity: 0.75 }}>Setiap kali kamu cetak Invoice atau Jadwal Pengiriman, otomatis muncul di sini.</span>
            </>
          ) : (
            <>
              <div style={{ fontSize: 30, marginBottom: 8 }}>🔎</div>
              Tidak ada dokumen yang cocok dengan filter.<br />
              <span style={{ fontSize: 12, opacity: 0.75 }}>Coba ubah entitas / tanggal / kata kunci, atau klik Reset Filter.</span>
            </>
          )}
        </div>
      ) : (
        <>
        <div style={{ fontSize: 12.5, color: "#8b949e", margin: "0 2px 8px" }} data-testid="dochist-count">
          {dupNomor > 0 ? <button className="adm-btn adm-btn-sm adm-btn-gold" style={{ marginRight: 10 }} onClick={() => setShowDup(true)} data-testid="dochist-dup-btn">⚠ {dupNomor} nomor dobel · Bereskan</button> : null}
          <b style={{ color: "#3fb950" }}>{filteredDocs.length}</b> dokumen ditemukan{totalPages > 1 ? ` · halaman ${pageSafe} dari ${totalPages}` : ""}
        </div>
        <div className="adm-dochist-list">
          {pageItems.map((rec) => {
            const badge = DOC_HIST_BADGE[rec.jenis] || { txt: rec.jenis_label || rec.jenis, bg: "rgba(255,255,255,0.08)", fg: "#cbd5e1" };
            const ip = rec.jenis === "invoice" ? invPayFromRec(rec) : null;
            const ipColor = ip ? (ip.status === "Lunas" ? "#3fb950" : ip.status === "Sebagian" ? "#e3a008" : ip.status === "Lebih Bayar" ? "#f85149" : "#8b949e") : "";
            return (
              <div key={rec.id} className="adm-dochist-row" data-testid="dochist-row">
                <span className="adm-dochist-badge" style={{ background: badge.bg, color: badge.fg }}>{badge.txt}</span>
                <div className="adm-dochist-main">
                  <div className="adm-dochist-no">{rec.no_dokumen || "(tanpa nomor)"}
                    {rec.jenis === "invoice" && dupCount[rec.no_dokumen] > 1 ? <span title="Nomor ini tersimpan lebih dari sekali" style={{ marginLeft: 8, fontSize: 10.5, color: "#EF9F27", fontWeight: 800 }} data-testid="dochist-dobel">⚠ dobel ×{dupCount[rec.no_dokumen]}</span> : null}
                  </div>
                  <div className="adm-dochist-sub">
                    {rec.customer || "—"} · {countUnits(rec)}
                    {rec.order_ids?.length > 1 ? ` · ${rec.order_ids.length} PO` : ""}
                  </div>
                  {ip && (
                    <div style={{ fontSize: 11.5, fontWeight: 800, marginTop: 2, color: ipColor }} data-testid="dochist-paystatus">
                      {ip.status === "Belum Bayar" ? "Belum ada pembayaran"
                        : ip.status === "Sebagian" ? `Dibayar Rp ${ip.diterima.toLocaleString("id-ID")} · sisa Rp ${ip.sisa.toLocaleString("id-ID")}`
                        : ip.status === "Lunas" ? "Lunas"
                        : `Lebih bayar Rp ${Math.abs(ip.sisa).toLocaleString("id-ID")}`}
                    </div>
                  )}
                </div>
                <div className="adm-dochist-when">{fmtWhen(rec.created_at)}</div>
                <div className="adm-dochist-actions">
                  {rec.jenis === "invoice" && (
                    <button className="adm-btn adm-btn-ghost adm-dochist-btn" onClick={() => setPayRec(rec)} title="Pembayaran" data-testid="dochist-pay">💰 Bayar</button>
                  )}
                  {rec.jenis === "invoice" && (
                    <button className="adm-btn adm-btn-ghost adm-dochist-btn" onClick={() => setStempelRec(rec)} title="TTD / Stempel / Materai" data-testid="dochist-stempel">🖋️ TTD</button>
                  )}
                  {rec.jenis === "invoice" && roleCanInvoice() && (
                    <button className="adm-btn adm-btn-ghost adm-dochist-btn" onClick={async () => { let full = rec; try { const r = await axios.get(`${API}/admin/doc-history/${rec.id}`, { headers }); if (r.data) full = r.data; } catch {} setSuratRec(full); }} title="Surat Permohonan Pembayaran (data dari invoice ini)" data-testid="dochist-surat">📄 Surat Bayar</button>
                  )}
                  {rec.jenis === "invoice" && (
                    <button className="adm-btn adm-btn-ghost adm-dochist-btn" onClick={() => ubahNomor(rec)} title="Ubah nomor faktur" data-testid="dochist-nomor">🔢 No.</button>
                  )}
                  {rec.jenis === "invoice" && (
                    <button className="adm-btn adm-btn-ghost adm-dochist-btn" onClick={async () => { let full = rec; try { const r = await axios.get(`${API}/admin/doc-history/${rec.id}`, { headers }); if (r.data) full = r.data; } catch {} setEditRec(full); }} title="Edit / Tambah Unit" data-testid="dochist-edit">✏️ Edit</button>
                  )}
                  {rec.jenis === "scan" && rec.meta?.file_url && (
                    <a className="adm-btn adm-btn-ghost adm-dochist-btn" href={rec.meta.file_url} target="_blank" rel="noreferrer" style={{ textDecoration: "none" }} title="Buka berkas scan" data-testid="dochist-scan-buka">📄 Buka</a>
                  )}
                  {rec.jenis === "scan" && rec.meta?.file_url && (
                    <a className="adm-btn adm-btn-ghost adm-dochist-btn" href={rec.meta.file_url} download={rec.meta.file_name || "scan.pdf"} style={{ textDecoration: "none" }} title="Unduh berkas scan" data-testid="dochist-scan-unduh">📥 Unduh</a>
                  )}
                  {rec.jenis !== "scan" && (
                    <button className="adm-btn adm-btn-ghost adm-dochist-btn" onClick={() => reprint(rec)} title="Cetak ulang (dengan TTD/stempel kalau terpasang)" data-testid="dochist-print">🖨️ Cetak</button>
                  )}
                  {rec.jenis === "invoice" && (
                    <button className="adm-btn adm-btn-ghost adm-dochist-btn" onClick={() => reprint(rec, { dotmatrix: true })} title="Lihat / cetak format dot matrix (seperti Jurnal Mekari)" data-testid="dochist-dotmatrix">🔲 Dot Matrix</button>
                  )}
                  {rec.jenis === "invoice" && (
                    <button className="adm-btn adm-btn-ghost adm-dochist-btn" onClick={() => reprint(rec, { polos: true })} title="Cetak polos tanpa TTD/stempel (untuk stempel basah)" data-testid="dochist-print-polos">📄 Polos</button>
                  )}
                  {rec.jenis === "penawaran" && (
                    <button className="adm-btn adm-btn-ghost adm-dochist-btn" onClick={async () => { let r2 = rec; try { const x = await axios.get(`${API}/admin/doc-history/${rec.id}`, { headers }); if (x.data) r2 = x.data; } catch {} setSimpanKalk(r2); }} title="Beri nama pelanggan + moda, simpan rute dan harga ke Kalkulator HPP" data-testid="dochist-simpan-kalk">💾 Kalkulator HPP</button>
                  )}
                  {rec.jenis === "penawaran" && (
                    <button className="adm-btn adm-btn-ghost adm-dochist-btn" disabled={!!fakturWaBusy} onClick={() => kirimWaPenawaran(rec)} title="Kirim penawaran lewat WhatsApp (gambar tajam)" data-testid="dochist-wa-penawaran">{fakturWaBusy === rec.id + ":pnw" ? "Membuat…" : "📲 WhatsApp"}</button>
                  )}
                  {rec.jenis === "supplier" && (
                    <button className="adm-btn adm-btn-ghost adm-dochist-btn" disabled={!!fakturWaBusy} onClick={() => kirimWaSupplier(rec)} title="Kirim rekap supplier lewat WhatsApp (gambar tajam)" data-testid="dochist-wa-supplier">{fakturWaBusy === rec.id + ":sup" ? "Membuat…" : "📲 WhatsApp"}</button>
                  )}
                  {rec.jenis === "invoice" && (
                    <button className="adm-btn adm-btn-ghost adm-dochist-btn" disabled={!!fakturWaBusy} onClick={() => kirimWaFaktur(rec, false)} title="Kirim lewat WhatsApp — faktur dengan TTD/stempel" data-testid="dochist-wa-stempel">{fakturWaBusy === rec.id + ":s" ? "Membuat…" : "📲 WA + Stempel"}</button>
                  )}
                  {rec.jenis === "invoice" && (
                    <button className="adm-btn adm-btn-ghost adm-dochist-btn" disabled={!!fakturWaBusy} onClick={() => kirimWaFaktur(rec, true)} title="Kirim lewat WhatsApp — faktur polos tanpa TTD/stempel" data-testid="dochist-wa-polos">{fakturWaBusy === rec.id + ":p" ? "Membuat…" : "📲 WA Polos"}</button>
                  )}
                  <button className="adm-btn adm-dochist-btn adm-dochist-del" onClick={() => del(rec)} title="Hapus" data-testid="dochist-del">🗑️</button>
                </div>
              </div>
            );
          })}
        </div>
        {totalPages > 1 && (
          <div style={{ display: "flex", gap: 10, justifyContent: "center", alignItems: "center", marginTop: 12 }} data-testid="dochist-pager">
            <button className="adm-btn adm-btn-ghost adm-dochist-btn" disabled={pageSafe <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>← Sebelumnya</button>
            <span style={{ fontSize: 12.5, color: "#8b949e" }}>Halaman {pageSafe} / {totalPages}</span>
            <button className="adm-btn adm-btn-ghost adm-dochist-btn" disabled={pageSafe >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))}>Berikutnya →</button>
          </div>
        )}
        </>
      )}
      {editRec && (
        <InvoiceEditModal
          rec={editRec}
          headers={headers}
          onClose={() => setEditRec(null)}
          onSaved={(upd) => { setEditRec(upd); setItems((xs) => xs.map((x) => (x.id === upd.id ? { ...x, lines: upd.lines, order_ids: upd.order_ids, judul: upd.judul } : x))); }}
          onPrint={() => reprint(editRec)}
        />
      )}
      {showPPP && (
        <PenjualanPelangganModal docs={filteredDocs} periode={fDari || fSampai ? `${fDari ? fDari.split("-").reverse().join("/") : "awal"} - ${fSampai ? fSampai.split("-").reverse().join("/") : "sekarang"}` : "Semua tanggal"} onClose={() => setShowPPP(false)} />
      )}
      {showDup && (
        <DupFakturModal headers={headers} onClose={() => setShowDup(false)} onDone={() => load()} />
      )}
      {stempelRec && (
        <StempelModal
          rec={stempelRec}
          headers={headers}
          onClose={() => setStempelRec(null)}
          onDone={(andPrint) => { const r = stempelRec; setStempelRec(null); if (andPrint) reprint(r); }}
        />
      )}
      {suratRec && (
        <SuratPermohonanModal
          rec={suratRec}
          pay={invPayFromRec(suratRec)}
          headers={headers}
          stempelBawaan={DOC_DEFAULT_STEMPEL}
          onClose={() => setSuratRec(null)}
          onSaved={() => { setPage(1); load(); }}
        />
      )}
      {payRec && (
        <InvoicePaymentModal
          rec={payRec}
          headers={headers}
          onClose={() => setPayRec(null)}
          onChanged={(id, pays) => setItems((xs) => xs.map((x) => (x.id === id ? { ...x, payments: pays } : x)))}
          onPrint={() => reprint(payRec)}
        />
      )}
    </div>
  );
}

/* ── Edit / Tambah Unit pada invoice yang sudah jadi (No. Invoice & pembayaran tetap) ── */
function InvoiceEditModal({ rec, headers, onClose, onSaved, onPrint }) {
  const rp = (n) => "Rp " + (Number(n) || 0).toLocaleString("id-ID");
  const digits = (v) => String(v == null ? "" : v).replace(/[^0-9]/g, "");
  const [lines, setLines] = useState(() => (Array.isArray(rec.lines) ? rec.lines : []).map((l) => ({ ...l })));
  const [orderIds, setOrderIds] = useState(Array.isArray(rec.order_ids) ? rec.order_ids : []);
  const [added, setAdded] = useState([]);                // unit baru (buat mark-invoiced): { order_id, unit_id }
  const [q, setQ] = useState("");
  const [orders, setOrders] = useState([]);
  const [loadingO, setLoadingO] = useState(false);
  const [pick, setPick] = useState({});                  // key -> { row, harga }
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [saved, setSaved] = useState(false);

  const unitsOf = (o) => {
    const arr = (Array.isArray(o.units) && o.units.length) ? o.units
      : [{ unit_id: "legacy", vehicle_type: o.vehicle_type, tipe_model: o.tipe_model, nopol: o.nopol, no_rangka: o.no_rangka }];
    return arr.map((u, i) => ({
      key: `${o.order_id}:${u.unit_id || u.nopol || i}`, order_id: o.order_id, unit_id: u.unit_id || "",
      vehicle_type: `${u.vehicle_type || ""}${u.tipe_model ? " " + u.tipe_model : ""}`.trim() || "Kendaraan",
      nopol: (u.nopol || "").toUpperCase(), no_rangka: (u.no_rangka || "").toUpperCase(),
      asal_kota: o.asal_kota || "", tujuan_kota: o.tujuan_kota || "", customer: o.customer_nama || "",
    }));
  };
  const ketOf = (r) => ketBersih(`${r.vehicle_type}${r.nopol ? " " + r.nopol : ""} (${r.asal_kota || "—"}–${r.tujuan_kota || "—"})${r.no_rangka ? `<br>No. Rangka: ${r.no_rangka}` : ""}`);
  const plain = (h) => String(h || "").replace(/<br\s*\/?>/gi, " · ").replace(/<[^>]+>/g, "");
  // Keterangan baris = "Unit Nopol (Asal–Tujuan)<br>No. Rangka: X" → dipecah jadi 3 kolom yang bisa diedit.
  const parseKet = (ket) => {
    const m = String(ket || "").match(/^(.*?)\s*\(([^()]*)\)\s*(?:<br\s*\/?>\s*No\.?\s*Rangka:\s*(.*))?$/i);
    return m ? { unit: m[1].trim(), rute: m[2].trim(), rangka: (m[3] || "").trim(), ok: true } : { unit: plain(ket), rute: "", rangka: "", ok: false };
  };
  const clean = (v) => String(v || "").replace(/[<>]/g, "");
  const buildKet = (f) => `${clean(f.unit).trim()}${f.rute.trim() ? ` (${clean(f.rute).trim()})` : ""}${f.rangka.trim() ? `<br>No. Rangka: ${clean(f.rangka).trim()}` : ""}`;
  const [editIdx, setEditIdx] = useState(-1);
  // Draft isian: nilai persis seperti diketik (spasi tidak dipangkas). Yang dirapikan (trim) hanya
  // keterangan hasil susunannya — kalau tidak, spasi di ujung hilang tiap ketukan dan kata jadi menempel.
  const [draft, setDraft] = useState(null);
  const setKetField = (i, field, val) => {
    const nf = { ...(draft || parseKet(lines[i]?.ket)), [field]: val };
    setDraft(nf);
    setLines((ls) => ls.map((l, x) => (x === i ? { ...l, ket: buildKet(nf) } : l)));
  };

  useEffect(() => {
    if (!q.trim()) { setOrders([]); return; }
    let alive = true; setLoadingO(true);
    const t = setTimeout(async () => {
      try { const r = await axios.get(`${API}/admin/orders`, { headers, params: { q: q.trim(), limit: 100 } }); if (alive) setOrders(r.data?.items || []); }
      catch { if (alive) setOrders([]); }
      finally { if (alive) setLoadingO(false); }
    }, 200);
    return () => { alive = false; clearTimeout(t); };
  }, [q]); // eslint-disable-line

  const norm = (x) => String(x || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  const inInvoice = (r) => lines.some((l) => { const k = norm(l.ket); return (r.no_rangka && k.includes(norm(r.no_rangka))) || (r.nopol && k.includes(norm(r.nopol)) && r.nopol.length > 3); });
  const rows = orders.flatMap(unitsOf);

  const total = invTotalFromRec({ lines, meta: rec.meta }).total;
  const diterima = (Array.isArray(rec.payments) ? rec.payments : []).reduce((s, p) => s + (Number(p.amount) || 0), 0);

  const setHarga = (i, v) => setLines((ls) => ls.map((l, x) => (x === i ? { ...l, harga: Number(digits(v)) || 0 } : l)));
  const removeLine = (i) => { if (lines.length <= 1) { setErr("Invoice minimal punya 1 unit."); return; } if (window.confirm(`Hapus baris ini dari invoice?\n${plain(lines[i].ket)}`)) setLines((ls) => ls.filter((_, x) => x !== i)); };
  const togglePick = (r) => setPick((p) => { const n = { ...p }; if (n[r.key]) delete n[r.key]; else n[r.key] = { row: r, harga: "" }; return n; });
  const addPicked = () => {
    const ready = Object.values(pick).filter((x) => Number(digits(x.harga)) > 0);
    if (!ready.length) { setErr("Isi harga unit yang dipilih dulu."); return; }
    setErr("");
    setLines((ls) => [...ls, ...ready.map((x) => ({ nama: "Jasa Pengiriman", ket: ketOf(x.row), qty: 1, harga: Number(digits(x.harga)), customer_po_number: null }))]);
    setOrderIds((ids) => Array.from(new Set([...ids, ...ready.map((x) => x.row.order_id).filter(Boolean)])));
    setAdded((a) => [...a, ...ready.filter((x) => x.row.unit_id && x.row.unit_id !== "legacy").map((x) => ({ order_id: x.row.order_id, unit_id: x.row.unit_id }))]);
    setPick({}); setQ("");
  };

  const save = async () => {
    setBusy(true); setErr("");
    try {
      const { data } = await axios.patch(`${API}/admin/doc-history/${rec.id}/lines`, { lines, order_ids: orderIds, by: "Admin" }, { headers });
      const byOrder = {};
      added.forEach((a) => { (byOrder[a.order_id] = byOrder[a.order_id] || []).push(a.unit_id); });
      Object.entries(byOrder).forEach(([oid, ids]) => axios.post(`${API}/admin/orders/${oid}/units/mark-invoiced`, { unit_ids: ids }, { headers }).catch(() => {}));
      setAdded([]); setSaved(true);
      onSaved && onSaved({ ...rec, ...data, payments: rec.payments });
    } catch (e) { setErr(e?.response?.data?.detail || "Gagal menyimpan perubahan."); }
    finally { setBusy(false); }
  };

  const rowS = { display: "flex", justifyContent: "space-between", gap: 12, padding: "4px 0", fontSize: 13 };
  return createPortal((
    <div className="adm-vars"><div className="adm-modal-bg" onClick={onClose}>
      <div className="adm-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 640 }} data-testid="invedit-modal">
        <div className="adm-modal-head">
          <div>
            <div className="adm-modal-title">✏️ Edit / Tambah Unit Invoice</div>
            <div className="adm-modal-sub">{rec.no_dokumen || "(tanpa nomor)"} · {rec.customer || "—"} · nomor invoice tetap</div>
          </div>
          <button className="adm-modal-close" onClick={onClose}>✕</button>
        </div>
        <div className="adm-modal-body">
          <div style={{ border: "1px solid var(--border)", borderRadius: 10, padding: "10px 14px", marginBottom: 14 }}>
            <div style={rowS}><span style={{ color: "var(--text-3)" }}>{lines.filter((l) => !l.tambahan).length} unit · Total Tagihan</span><b data-testid="invedit-total">{rp(total)}</b></div>
            {diterima > 0 && <div style={rowS}><span style={{ color: "var(--text-3)" }}>Pembayaran tercatat (tetap)</span><b style={{ color: "#3fb950" }}>− {rp(diterima)}</b></div>}
            {diterima > 0 && <div style={{ ...rowS, borderTop: "1px solid var(--border)", marginTop: 4, paddingTop: 8 }}><b>Sisa Tagihan</b><b>{rp(total - diterima)}</b></div>}
          </div>

          <div style={{ fontSize: 12, fontWeight: 800, color: "var(--text-3)", textTransform: "uppercase", letterSpacing: ".4px", marginBottom: 6 }}>Unit di invoice</div>
          {lines.map((l, i) => {
            const f = (editIdx === i && draft) ? draft : parseKet(l.ket);
            return (
            <div key={i} style={{ padding: "7px 0", borderBottom: "1px solid var(--border)" }}>
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <div style={{ flex: 1, minWidth: 0, fontSize: 12.5, color: "var(--text)" }}>{i + 1}. {plain(l.ket)}</div>
                <button className="adm-btn adm-btn-sm adm-btn-ghost" onClick={() => { if (editIdx === i) { setEditIdx(-1); setDraft(null); } else { setEditIdx(i); setDraft(parseKet(l.ket)); } }} title="Ubah nopol / rute / no. rangka" data-testid={`invedit-ubah-${i}`}>✏️</button>
                <input className="adm-input" style={{ width: 120, textAlign: "right" }} inputMode="numeric" value={(Number(l.harga) || 0).toLocaleString("id-ID")} onChange={(e) => setHarga(i, e.target.value)} />
                <button className="adm-btn adm-btn-sm adm-btn-ghost" onClick={() => removeLine(i)} title="Hapus baris">✕</button>
              </div>
              {editIdx === i && (
                <div style={{ marginTop: 8, display: "grid", gap: 6, background: "var(--bg-3, #161b22)", border: "1px solid var(--border)", borderRadius: 8, padding: 10 }}>
                  {f.ok ? (
                    <>
                      <label style={{ fontSize: 11, color: "var(--text-3)", fontWeight: 700 }}>UNIT &amp; NOPOL</label>
                      <input className="adm-input" style={{ width: "100%" }} value={f.unit} onChange={(e) => setKetField(i, "unit", e.target.value)} placeholder="Toyota Rush B 1620 DOF" data-testid={`invedit-unit-${i}`} />
                      <label style={{ fontSize: 11, color: "var(--text-3)", fontWeight: 700 }}>RUTE (ASAL–TUJUAN)</label>
                      <input className="adm-input" style={{ width: "100%" }} value={f.rute} onChange={(e) => setKetField(i, "rute", e.target.value)} placeholder="ACEH–JAKARTA" />
                      <label style={{ fontSize: 11, color: "var(--text-3)", fontWeight: 700 }}>NO. RANGKA</label>
                      <input className="adm-input" style={{ width: "100%", fontFamily: "monospace" }} value={f.rangka} onChange={(e) => setKetField(i, "rangka", e.target.value)} placeholder="MHKE8FB2JPK0…" />
                    </>
                  ) : (
                    <>
                      <label style={{ fontSize: 11, color: "var(--text-3)", fontWeight: 700 }}>KETERANGAN</label>
                      <input className="adm-input" style={{ width: "100%" }} value={plain(l.ket)} onChange={(e) => setLines((ls) => ls.map((x, xi) => (xi === i ? { ...x, ket: clean(e.target.value) } : x)))} />
                    </>
                  )}
                </div>
              )}
            </div>
            );
          })}

          <div style={{ fontSize: 12, fontWeight: 800, color: "var(--text-3)", textTransform: "uppercase", letterSpacing: ".4px", margin: "16px 0 6px" }}>＋ Tambah unit dari PO</div>
          <input className="adm-input" style={{ width: "100%" }} placeholder="Cari nopol / no rangka / no PO / customer / kota…" value={q} onChange={(e) => setQ(e.target.value)} data-testid="invedit-cari" />
          {loadingO && <div style={{ fontSize: 12, color: "var(--text-mute)", padding: 6 }}>Mencari…</div>}
          <div style={{ maxHeight: 220, overflowY: "auto", marginTop: 6 }}>
            {rows.map((r) => {
              const on = !!pick[r.key]; const dup = inInvoice(r);
              return (
                <div key={r.key} style={{ border: `1px solid ${on ? "var(--gold, #EF9F27)" : "var(--border)"}`, borderRadius: 8, padding: 8, marginBottom: 6 }}>
                  <label style={{ display: "flex", gap: 8, alignItems: "flex-start", cursor: "pointer" }}>
                    <input type="checkbox" checked={on} onChange={() => togglePick(r)} style={{ width: 16, height: 16, marginTop: 2 }} />
                    <div style={{ flex: 1, minWidth: 0, fontSize: 12.5 }}>
                      <b>{r.nopol || r.no_rangka || "(tanpa nopol)"}</b> · {r.vehicle_type}
                      <div style={{ color: "var(--text-mute)" }}>{r.asal_kota} → {r.tujuan_kota}{r.customer ? ` · ${r.customer}` : ""}{dup ? " · ⚠️ sudah ada di invoice ini" : ""}</div>
                    </div>
                  </label>
                  {on && <input className="adm-input" style={{ width: "100%", marginTop: 6 }} inputMode="numeric" placeholder="Harga (Rp)" value={pick[r.key].harga ? Number(digits(pick[r.key].harga)).toLocaleString("id-ID") : ""} onChange={(e) => setPick((p) => ({ ...p, [r.key]: { ...p[r.key], harga: digits(e.target.value) } }))} />}
                </div>
              );
            })}
          </div>
          {Object.keys(pick).length > 0 && <button className="adm-btn adm-btn-sm adm-btn-blue" style={{ marginTop: 6 }} onClick={addPicked} data-testid="invedit-add">＋ Masukkan {Object.keys(pick).length} unit ke invoice</button>}

          {err && <div style={{ color: "#f85149", fontSize: 12.5, marginTop: 10 }}>{err}</div>}
          {saved && <div style={{ color: "#3fb950", fontSize: 12.5, marginTop: 10 }}>✓ Tersimpan — nomor invoice & pembayaran tetap. Cetak ulang untuk melihat hasilnya.</div>}
        </div>
        <div className="adm-modal-foot">
          <button className="adm-btn adm-btn-ghost" onClick={onClose}>Tutup</button>
          {saved && <button className="adm-btn adm-btn-ghost" onClick={onPrint} data-testid="invedit-print">🖨️ Cetak ulang</button>}
          <button className="adm-btn adm-btn-blue" disabled={busy} onClick={save} data-testid="invedit-save">{busy ? "Menyimpan…" : "💾 Simpan Perubahan"}</button>
        </div>
      </div>
    </div></div>
  ), document.body);
}

/* ── Cetak Faktur/Invoice (fungsi modul, bisa dicetak ulang dari Histori) ──
   extra: { customer_nama, order_id, jatuhTempo, no_po_pelanggan, pesan, ttdNama,
            ttdJabatan, stempel, no_invoice? }  → return nomor faktur */
// Cetak faktur: "No. Rangka" dipindah ke baris yang sama dengan unit dan dipendekkan ke 7 karakter
// terakhir (mis. MMBENKL30PH080777 → H080777) supaya tiap unit 1 baris dan faktur muat 1 halaman.
// Hanya tampilan cetak; data tersimpan tetap lengkap.
function ketSatuBaris(ket) {
  return ketBersih(ket).replace(/<br\s*\/?>\s*No\.?\s*Rangka:\s*([^<]*)/gi, (_, r) => {
    const v = String(r).trim();
    const t = v.length > 7 ? v.slice(-7) : v;
    return t ? ` · Rangka: ${t}` : "";
  });
}
// Tampilan cetak keterangan yang seragam di semua baris: "UNIT | RANGKA (ASAL–TUJUAN)".
// Kalau teks keterangan bukan format sistem (diketik manual), pakai tampilan lama.
function ketRapi(ket) {
  const t = ketBersih(ket);
  const m = t.match(/^(.*?)\s*\(([^()]*)\)\s*(?:<br\s*\/?>\s*No\.?\s*Rangka:\s*([^<]*))?$/i);
  if (!m || !m[1].trim()) return ketSatuBaris(ket);
  const rk = String(m[3] || "").trim();
  const rkp = rk.length > 7 ? rk.slice(-7) : rk;
  return `${m[1].trim()}${rkp ? ` | ${rkp}` : ""} (${m[2].trim()})`;
}
// Pilihan template faktur: "original" (desain lama, tidak diubah) | "corporate" (Corporate Signature).
// Disimpan di meta faktur (extra.template) → cetak ulang dari Histori memakai template yang sama.
const FAKTUR_TPL_KEY = "aal_faktur_tpl_v1";
const FAKTUR_TEMPLATES = [
  { value: "original", label: "Original" },
  { value: "corporate", label: "Corporate Signature" },
];
function useFakturTpl() {
  const [t, setT] = useState(() => { try { return localStorage.getItem(FAKTUR_TPL_KEY) === "corporate" ? "corporate" : "original"; } catch { return "original"; } });
  const set = (v) => { setT(v); try { localStorage.setItem(FAKTUR_TPL_KEY, v); } catch {} };
  return [t, set];
}
function FakturTplBar({ tpl, setTpl, bank, setBank, onPreview, onImage, busy, disabled }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", padding: "10px 16px", borderTop: "1px solid var(--border, #30363d)" }} data-testid="faktur-tplbar">
      {setBank ? (<>
        <label style={{ fontSize: 12, fontWeight: 700, color: "var(--text-3)" }}>Rekening Bayar</label>
        <select className="adm-input" style={{ width: "auto", minWidth: 200 }} value={bank || "bca"} onChange={(e) => setBank(e.target.value)} data-testid="faktur-bank">
          {Object.values(DOC_BANKS).map((b) => <option key={b.key} value={b.key}>{b.name} · {b.norek} (Cab. {b.cabang})</option>)}
        </select>
      </>) : null}
      <label style={{ fontSize: 12, fontWeight: 700, color: "var(--text-3)" }}>Template Faktur</label>
      <select className="adm-input" style={{ width: "auto", minWidth: 170 }} value={tpl} onChange={(e) => setTpl(e.target.value)} data-testid="faktur-template">
        {FAKTUR_TEMPLATES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
      </select>
      <button type="button" className="adm-btn adm-btn-sm adm-btn-ghost" disabled={disabled} onClick={onPreview} data-testid="faktur-preview">👁️ Preview</button>
      <button type="button" className="adm-btn adm-btn-sm adm-btn-ghost" disabled={disabled || busy} onClick={onImage} data-testid="faktur-gambar">{busy ? "Membuat gambar…" : "🖼️ Simpan Gambar (WhatsApp)"}</button>
    </div>
  );
}
function normInvoiceLines(lines) {
  // Back-compat: kalau dipanggil dengan angka tunggal, bungkus jadi 1 baris.
  if (typeof lines === "number") lines = [{ nama: "Jasa Pengiriman", ket: "", qty: 1, harga: lines }];
  return (lines || []).filter((l) => (l.harga || 0) > 0);
}
// Cetak langsung (dialog cetak otomatis). Return nomor faktur.
async function printInvoiceDoc(lines, withTax, extra) {
  lines = normInvoiceLines(lines);
  if (!lines.length) return "";
  await ensureInvoiceAccess();   // password pemilik; dibatalkan -> melempar error: tidak ada nomor, tidak ada arsip
  const w = window.open("", "aal_print"); // buka dulu (gesture) biar nggak keblok popup
  const r = await buildInvoiceHtml(lines, withTax, extra, {});
  if (w) { w.document.write(r.html); w.document.close(); }
  return r.noInvoice;
}
// Preview: tampil tanpa dialog cetak & TANPA mengambil nomor faktur (nomor diberikan saat dicetak/disimpan).
async function previewInvoiceDoc(lines, withTax, extra) {
  lines = normInvoiceLines(lines);
  if (!lines.length) return;
  const w = window.open("", "_blank");
  const r = await buildInvoiceHtml(lines, withTax, extra, { preview: true });
  if (w) { w.document.write(r.html); w.document.close(); }
}
// Simpan sebagai gambar PNG resolusi tinggi (dirender langsung ≥2–3×, bukan screenshot diperbesar).
// Return { noInvoice, hasil } — hasil: "dibagikan" | "diunduh" | "batal".
async function imageInvoiceDoc(lines, withTax, extra) {
  lines = normInvoiceLines(lines);
  await ensureInvoiceAccess();
  const r = await buildInvoiceHtml(lines, withTax, extra, { forImage: true });
  const blob = await htmlKePng(r.html, r.contW, ".doc-sheet");
  if (!blob) throw new Error("gambar kosong");
  const hasil = await bagikanPng(blob, r.noInvoice, `Faktur ${r.noInvoice}`);
  return { noInvoice: r.noInvoice, hasil };
}
async function buildInvoiceHtml(lines, withTax, extra, opt) {
  opt = opt || {};
  extra = extra || {};
  lines = normInvoiceLines(lines);
  const { jatuhTempo, pesan, ttdNama, ttdJabatan, taxInclusive, withPph23 } = extra;
  // Pesan/Catatan tampil sebagai poin (satu baris = satu poin), seperti Keterangan di penawaran. Penanda ketikan manual (-, •, *, 1.) dibuang karena sudah diberi bullet.
  const pesanItems = String(pesan || "").split(/\n+/).map((x) => x.replace(/^\s*(?:[-•*·]|\d+[.)])\s*/, "").trim()).filter(Boolean);
  const pesanHtml = pesanItems.length ? `<div class="pesan-poin"><b>Pesan:</b><ul>${pesanItems.map((x) => `<li>${String(x).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")}</li>`).join("")}</ul></div>` : "";
  // No. PO Pelanggan di header: isian khusus > PO Customer (invoice asuransi) > PO per unit (unik, digabung koma)
  const poHeader = String(extra.no_po_pelanggan || "").trim()
    || (extra.tipe === "asuransi" ? String(extra.po_customer || "").trim() : "")
    || [...new Set(lines.map((l) => (l.customer_po_number ?? l.po ?? "").toString().trim()).filter(Boolean))].join(", ");
  const stempel = extra.tanpaStempel ? null : (extra.stempel || DOC_DEFAULT_STEMPEL);   // per-faktur, kalau tidak ada pakai bawaan; "tanpaStempel" = cetak polos (untuk stempel basah)
  const subtotal = lines.reduce((s, l) => s + (l.harga || 0) * (l.qty || 1), 0);
  // taxInclusive: harga SUDAH termasuk 1.1% → pajak dipecah dari dalam (total = subtotal).
  const dpp = withTax && taxInclusive ? Math.round(subtotal / 1.011) : subtotal;
  const ppn = !withTax ? 0 : (taxInclusive ? subtotal - dpp : Math.round(subtotal * 0.011));
  // PPh 23 dipotong 2% dari DPP (nilai jasa). Grand Total = DPP + PPN − PPh23.
  const pph23 = withPph23 ? Math.round(dpp * 0.02) : 0;
  // Asuransi (nilai pertanggungan × rate%, per baris) — DI LUAR PPN & PPh, ditambahkan ke total.
  const insRate = insRateOf(extra);
  const premiOf = (l) => insPremiLine(l, insRate);
  const perRowIns = lines.some((l) => premiOf(l) > 0);
  const premi = lines.reduce((s, l) => s + premiOf(l), 0);
  const insBase = lines.reduce((s, l) => s + (premiOf(l) > 0 ? Number(l.ins_nilai) || 0 : 0), 0);
  const total = (taxInclusive ? subtotal : subtotal + ppn) - pph23 + premi;
  const fRp = (n) => n.toLocaleString("id-ID") + ",00";
  // Pembayaran customer yang sudah diterima (rincian) → faktur nampilin sisa tagihan.
  // Tanpa pembayaran, tampilan faktur sama persis seperti sebelumnya.
  const pays = (Array.isArray(extra.payments) ? extra.payments : []).filter((p) => (Number(p.amount) || 0) > 0);
  const hasPay = pays.length > 0;
  const diterima = pays.reduce((s, p) => s + (Number(p.amount) || 0), 0);
  const sisa = total - diterima;
  const sisaLabel = sisa < 0 ? "Kelebihan Bayar" : sisa === 0 ? "Sisa Tagihan — LUNAS" : "Sisa Tagihan";
  const escH = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const fmtTgl = (iso) => { if (!iso) return "—"; const [y, m, d] = iso.split("-"); return `${d}-${m}-${y}`; };
  const todayIso = new Date().toISOString().slice(0, 10);
  const tgl = fmtTgl(extra.tanggalInvoice || todayIso); // pakai tanggal input (biar bisa samain dgn tgl pajak), fallback hari ini
  const noInvoice = extra.no_invoice || (opt.preview ? "(otomatis saat dicetak)" : await nextDocNo("invoice", "INV", { pelanggan: extra.customer_nama })); // nomor auto-increment per pelanggan (preview tidak mengambil nomor)

  // ── Template "Corporate Signature": header lama (logo, nama PT, FAKTUR / INVOICE, alamat, telp, NPWP, garis) + bagian bawah gaya baru ──
  const tplCorp = extra.template === "corporate";
  const bankDoc = docBank(extra.bank);       // rekening pembayaran yang dipilih (BCA / BRI); default BCA
  const pvCss = `.pv-bar { position:sticky; top:0; z-index:5; display:flex; justify-content:space-between; align-items:center; gap:10px; padding:8px 14px; background:#0F2A5C; color:#fff; font:600 13px Arial,sans-serif; }
    .pv-bar button { font:inherit; font-weight:800; padding:7px 14px; border:none; border-radius:8px; background:#fff; color:#0F2A5C; cursor:pointer; }
    @media print { .pv-bar { display:none; } }`;
  const pvBar = opt.preview ? `<div class="pv-bar"><span>Preview — ${tplCorp ? "Corporate Signature" : "Original"} · nomor faktur diberikan saat dicetak</span><button onclick="window.print()">🖨️ Cetak / Simpan PDF</button></div>` : "";
  const corpHtml = tplCorp ? (() => {
    const poOfL = (l) => (l.customer_po_number ?? l.po ?? "").toString().trim();
    const poList = [...new Set(lines.map(poOfL).filter(Boolean))];
    const poTxt = String(extra.no_po_pelanggan || "").trim() || (extra.tipe === "asuransi" ? (extra.po_customer || "") : poList.join(", "));
    const withPOc = lines.filter((l) => poOfL(l)).length;
    const col2 = withPOc === lines.length ? "No. PO" : withPOc === 0 ? "Nama Barang" : "Referensi";
    const cell2 = (l) => poOfL(l) || (l.nama || "Jasa Pengiriman");
    const thS = (w, c, t) => `<th class="${c}"${w ? ` style="width:${w}px"` : ""}>${t}</th>`;
    const nL = lines.length, cmp = nL >= 4;
    const lvl = nL >= 15 ? 3 : nL >= 9 ? 2 : nL >= 8 ? 1 : 0;   // 0 = paling lega; tiap tingkat diukur muat 1 halaman A4 (1-17 unit)
    const tight = lvl >= 2, tiny = lvl >= 3;   // faktur banyak unit dipadatkan supaya tetap 1 halaman (tanda tangan tidak lompat ke halaman 2)
    const tdPad = !cmp ? 12 : [8, 5, 3, 2][lvl], tdFs = !cmp ? 12.5 : [11.5, 11, 10, 9.5][lvl];
    const payHtml = `<div class="cs-pay">
      ${bankDoc.logo ? `<img class="bank-logo" src="${bankDoc.logo}" alt="${bankDoc.name}" />` : `<div class="bank">${bankDoc.name}</div>`}
      <div><div class="no">${bankDoc.norek}</div><div class="an">Cabang ${bankDoc.cabang} &middot; a.n. ${bankDoc.an}</div></div>
    </div>`;
    const signHtml = `<div class="cs-sign"><div class="cell">
      <div class="lbl">Hormat Kami,</div>
      <div class="stamp ${stempel ? "" : "empty"}">${stempel ? `<img src="${stempel}" alt="stempel">` : ""}</div>
      <div class="pt">PT. Alyssa Auto Logistik</div>
      ${ttdNama ? `<div class="nm">( ${ttdNama} )</div>` : ""}
      ${ttdJabatan ? `<div class="jb">${ttdJabatan}</div>` : ""}
    </div></div>`;
    const rowsHtml = lines.map((l, i) => `<tr>
      <td class="c">${i + 1}</td>
      <td class="b">${cell2(l)}</td>
      <td>${ketRapi(l.ket) || "&nbsp;"}</td>
      <td class="c">${l.qty || 1}</td>
      <td class="r">${fRp(l.harga)}</td>
      ${perRowIns ? `<td class="r">${premiOf(l) > 0 ? `${fRp(premiOf(l))}<div class="sm">Nilai Pertanggungan Rp ${fRp(Number(l.ins_nilai) || 0)}</div>` : "-"}</td>` : ""}
      <td class="r b">${fRp((l.harga || 0) * (l.qty || 1))}</td>
    </tr>`).join("");
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${noInvoice}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;700;800&display=swap" rel="stylesheet">
  <style>
    ${DOC_BASE_CSS}
    @page { size: A4 portrait; margin: 12mm; }
    html { text-rendering: geometricPrecision; }
    body { font-family:'Inter', Arial, 'Helvetica Neue', Helvetica, sans-serif; font-size:13px; color:#1B2433; background:#fff; }
    .doc-sheet { padding:0; max-width:186mm; margin:0 auto; }
    .doc-title, .doc-brand-name { color:#000 !important; }
    .cs-meta { display:flex; justify-content:space-between; align-items:flex-start; gap:24px; margin:4px 0 ${cmp ? 12 : 22}px; }
    .cs-bill .lbl { font-size:11px; font-weight:800; letter-spacing:.4px; text-transform:uppercase; color:#0F2A5C; margin-bottom:5px; }
    .cs-bill .val { font-size:18px; font-weight:800; color:#0F2A5C; }
    table.cs-mt { border-collapse:collapse; font-size:12.5px; }
    table.cs-mt td { padding:2.5px 0; }
    table.cs-mt td:first-child { color:#4A5568; padding-right:22px; white-space:nowrap; }
    table.cs-mt td:last-child { font-weight:700; text-align:right; }
    table.cs-it { width:100%; border-collapse:separate; border-spacing:0; table-layout:fixed; border:1px solid #E3E7ED; border-radius:10px; overflow:hidden; margin-bottom:${cmp ? 12 : 20}px; }
    table.cs-it thead { display:table-header-group; }
    table.cs-it tr { break-inside:avoid; page-break-inside:avoid; }
    table.cs-it th { background:#F3F5F8; color:#0F2A5C; font-weight:800; font-size:${cmp ? 11.5 : 12.5}px; text-align:left; padding:${cmp ? 7 : 11}px 8px; vertical-align:middle; }
    table.cs-it td { padding:${tdPad}px ${cmp ? 6 : 8}px; font-size:${tdFs}px; border-top:1px solid #E3E7ED; vertical-align:top; overflow-wrap:anywhere; line-height:${cmp ? 1.3 : 1.4}; }
    table.cs-it .c { text-align:center; padding-left:4px; padding-right:4px; } table.cs-it .r { text-align:right; } table.cs-it td.r { white-space:nowrap; overflow-wrap:normal; }
    table.cs-it .b { font-weight:700; }
    table.cs-it .sm { font-size:10.5px; font-style:italic; color:#4A5568; margin-top:2px; white-space:normal; font-weight:400; }
    table.cs-it td .rk { white-space:${cmp ? 'normal' : 'nowrap'}; }
    .cs-sum { display:flex; justify-content:space-between; gap:28px; margin-bottom:${cmp ? 10 : 22}px; break-inside:avoid; page-break-inside:avoid; }
    .cs-note { flex:1; font-size:${cmp ? 11.5 : 12.5}px; line-height:${cmp ? 1.5 : 1.7}; }
    .cs-note b { font-weight:800; } .cs-note i { font-style:italic; }
    .cs-tot { width:310px; flex-shrink:0; }
    .cs-tot .row { display:flex; justify-content:space-between; gap:12px; padding:${cmp ? 3 : 6}px 0; font-size:${cmp ? 12 : 13}px; }
    .cs-tot .row span:last-child { font-weight:700; white-space:nowrap; }
    .cs-tot .grand { border-top:1.5px solid #8A94A6; margin-top:6px; padding-top:${cmp ? 8 : 12}px; font-size:${cmp ? 16 : 18}px; font-weight:800; color:#0F2A5C; white-space:nowrap; }
    .cs-tot .grand span:last-child { font-weight:800; }
    .cs-tot .sisa { color:#0F2A5C; font-weight:800; border-top:1px solid #CBD2DC; margin-top:4px; padding-top:8px; font-size:15px; }
    .cs-paytitle { font-size:12px; font-weight:800; color:#0F2A5C; margin:0 0 6px; text-transform:uppercase; letter-spacing:.4px; }
    .cs-pay { display:flex; align-items:center; gap:16px; padding:${cmp ? 9 : 15}px 18px; background:#F3F5F8; border-radius:10px; margin:6px 0 ${cmp ? 10 : 24}px; break-inside:avoid; }
    .cs-pay .bank-logo { height:32px; width:auto; border-radius:5px; display:block; flex-shrink:0; margin-right:4px; } .cs-bot .cs-pay .bank-logo { height:28px; }
    .cs-pay .bank { font-weight:900; font-style:italic; font-size:28px; color:#1565C0; padding-right:16px; border-right:2px solid #C9973A; line-height:1.1; }
    .cs-pay .no { font-size:21px; font-weight:800; letter-spacing:.5px; color:#1B2433; }
    .cs-pay .an { font-size:13px; color:#1B2433; margin-top:2px; }
    .cs-bot { display:flex; align-items:flex-end; gap:18px; break-inside:avoid; page-break-inside:avoid; } .cs-bot .cs-pay { flex:1; min-width:0; margin-bottom:10px; padding:10px 12px; gap:12px; } .cs-bot .cs-pay .bank { font-size:24px; padding-right:12px; } .cs-bot .cs-pay .no { font-size:16px; } .cs-bot .cs-pay .an { font-size:10.5px; } .cs-bot .cs-sign { flex:0 0 auto; margin-top:0; } .cs-bot .cs-sign .cell { width:230px; }
    .cs-sign { display:flex; justify-content:flex-end; margin-top:${cmp ? 4 : 12}px; break-inside:avoid; page-break-inside:avoid; }
    .cs-sign .cell { width:270px; text-align:center; }
    .cs-sign .lbl { font-size:13.5px; margin-bottom:6px; }
    .cs-sign .stamp { min-height:${cmp ? 54 : 70}px; display:flex; align-items:center; justify-content:center; margin-bottom:2px; }
    .cs-sign .stamp img { max-height:${cmp ? 82 : 110}px; max-width:240px; object-fit:contain; }
    .cs-sign .stamp.empty { height:${cmp ? 44 : 60}px; }
    .cs-sign .pt { font-size:14px; font-weight:800; } .cs-sign .nm { font-size:14px; font-weight:700; margin-top:2px; } .cs-sign .jb { font-size:12.5px; color:#4A5568; margin-top:2px; }
    .cs-foot { display:flex; justify-content:space-between; gap:8px; padding-top:8px; margin-top:${cmp ? 12 : 26}px; border-top:2px solid #C9973A; font-size:11.5px; color:#1B2433; }
    ${pvCss}
    ${opt.forImage ? ".doc-sheet { max-width:none; width:751px; padding:24px; }" : ""}
  </style></head><body>
  ${pvBar}
  <div class="doc-sheet">
    ${docHeader({ docTitle: "FAKTUR / INVOICE", logoUrl: "/logo.png" })}
    <div class="cs-meta">
      <div class="cs-bill"><div class="lbl">Ditagihkan Kepada</div><div class="val">${extra.customer_nama || "&nbsp;"}</div></div>
      <table class="cs-mt">
        <tr><td>Faktur #</td><td>${noInvoice}</td></tr>
        <tr><td>Tanggal</td><td>${tgl}</td></tr>
        <tr><td>Jatuh Tempo</td><td>${fmtTgl(jatuhTempo)}</td></tr>
        <tr><td>No. PO Customer</td><td>${escH(poTxt) || "—"}</td></tr>
      </table>
    </div>
    <table class="cs-it">
      <thead><tr>${thS(cmp ? 26 : 30, "c", "No")}${thS(cmp ? 80 : col2 === "Nama Barang" ? 108 : 96, "", col2)}${thS(0, "", "Keterangan")}${thS(cmp ? 30 : 40, "c", "Qty")}${thS(cmp ? 96 : 112, "r", "Harga Satuan (Rp)")}${perRowIns ? thS(cmp ? 112 : 128, "r", "Premi Asuransi (Rp)") : ""}${thS(cmp ? 96 : 112, "r", "Jumlah (Rp)")}</tr></thead>
      <tbody>${rowsHtml}</tbody>
    </table>
    <div class="cs-sum">
      <div class="cs-note">
        ${pesanHtml}
        ${extra.tipe === "asuransi" ? `<div><b>Jenis:</b> Reimburse asuransi${withTax ? "" : ", tidak dikenakan PPN"}.</div>` : `<div><b>Jumlah Unit:</b> ${lines.filter((l) => !l.tambahan).length}</div>`}
        ${premi > 0 ? `<div><b>Asuransi:</b> premi ${insRate}% dari nilai pertanggungan Rp ${fRp(insBase)}, tidak dikenakan PPN.</div>` : ""}
        <div><b>Terbilang${hasPay ? " (Sisa)" : ""}:</b> <i>${terbilangRupiah(hasPay ? Math.abs(sisa) : total)}</i></div>
      </div>
      <div class="cs-tot">
        <div class="row"><span>${withTax && taxInclusive ? "DPP (Dasar Pengenaan Pajak)" : premi > 0 ? "Ongkos Pengiriman" : "Subtotal"}</span><span>Rp ${fRp(withTax && taxInclusive ? dpp : subtotal)}</span></div>
        <div class="row"><span>PPN Logistik (1,1%)${withTax && taxInclusive ? " — termasuk" : ""}</span><span>${withTax ? "Rp " + fRp(ppn) : "—"}</span></div>
        ${withPph23 ? `<div class="row"><span>Potongan PPh 23 (2%)</span><span>- Rp ${fRp(pph23)}</span></div>` : ""}
        ${premi > 0 ? `<div class="row"><span>Premi Asuransi (${insRate}%)</span><span>Rp ${fRp(premi)}</span></div>` : ""}
        <div class="row grand"><span>Total Tagihan</span><span>Rp ${fRp(total)}</span></div>
        ${hasPay ? `<div class="row"><span>Pembayaran Diterima</span><span>- Rp ${fRp(diterima)}</span></div>
        <div class="row sisa"><span>${sisa < 0 ? "Kelebihan Bayar" : "Sisa Tagihan"}</span><span>Rp ${fRp(Math.abs(sisa))}</span></div>` : ""}
      </div>
    </div>
    ${hasPay ? `<div class="cs-paytitle">Rincian Pembayaran Diterima</div>
    <table class="cs-it">
      <thead><tr>${thS(30, "c", "No")}${thS(0, "", "Tanggal")}${thS(0, "", "Metode")}${thS(0, "", "Keterangan")}${thS(0, "r", "Jumlah (Rp)")}</tr></thead>
      <tbody>${pays.map((p, i) => `<tr><td class="c">${i + 1}</td><td>${fmtTgl(p.tanggal)}</td><td>${escH(p.metode) || "&nbsp;"}</td><td>${escH(p.catatan) || "&nbsp;"}</td><td class="r">${fRp(Number(p.amount) || 0)}</td></tr>`).join("")}
      <tr><td></td><td colspan="3" class="b">Total Diterima</td><td class="r b">${fRp(diterima)}</td></tr></tbody>
    </table>` : ""}
    ${cmp ? `<div class="cs-bot">${payHtml}${signHtml}</div>` : payHtml + signHtml}
    <div class="cs-foot"><span>${noInvoice}</span><span>${DOC_BRAND.tagline}</span><span>PT Alyssa Auto Logistik</span></div>
  </div>
  ${opt.forImage || opt.preview ? "" : `<script>
    Promise.race([ (document.fonts && document.fonts.ready) || Promise.resolve(), new Promise(function(r){ setTimeout(r, 1500); }) ]).then(function(){ window.print(); });
  <\/script>`}
  </body></html>`;
  })() : "";
  const origHtml = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${noInvoice}</title>
  <style>
    ${DOC_BASE_CSS}
    /* ── Kualitas cetak A4 (setara invoice Mekari Jurnal / BCA Bisnis) ──
       Teks 100% VEKTOR & selectable (bukan gambar/canvas/screenshot), font
       native, TANPA transform:scale/zoom/filter → tetap tajam di zoom 400–800%
       & di printer laser/inkjet. Override ini HANYA berlaku di dokumen invoice. */
    @page { size: A4 portrait; margin: 12mm; }
    html { print-color-adjust: exact; -webkit-print-color-adjust: exact; text-rendering: geometricPrecision; -webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale; }
    .doc-sheet { padding: 0; max-width: 186mm; margin: 0 auto; }   /* 210mm − margin 12mm kiri/kanan = 186mm */
    .doc-title { font-size: 23px; }                                 /* Judul Invoice 22–24px Bold */
    /* Paksa HITAM PEKAT (menang atas cache/CSS lain) — judul & nama perusahaan
       jangan biru lagi biar tajam di printer. */
    .doc-title, .doc-brand-name { color: #000 !important; }
    .doc-footer { font-size: 9px; }                                 /* Footer 9px */
    .inv-meta-row { display:flex; justify-content:space-between; gap:24px; margin-bottom:16px; }
    .inv-billto .lbl { font-size:9px; font-weight:700; text-transform:uppercase; color:${DOC_BRAND.muted}; letter-spacing:.5px; margin-bottom:4px; }
    .inv-billto .val { font-size:14px; font-weight:800; color:${DOC_BRAND.ink}; }
    .inv-meta-table { border-collapse:collapse; font-size:10px; }
    .inv-meta-table td { padding:2.5px 0; }
    .inv-meta-table td:first-child { color:${DOC_BRAND.muted}; padding-right:18px; white-space:nowrap; }
    .inv-meta-table td:last-child { font-weight:700; text-align:right; }
    .inv-total-bar { display:flex; justify-content:space-between; align-items:center; background:${DOC_BRAND.navyDeep}; color:#fff; padding:10px 16px; border-radius:6px; margin-bottom:18px; }
    .inv-total-bar span:first-child { font-size:10.5px; font-weight:700; letter-spacing:.6px; text-transform:uppercase; opacity:.85; }
    .inv-total-bar span:last-child { font-size:19px; font-weight:900; }
    table.inv-items { width:100%; border-collapse:collapse; margin-bottom:14px; table-layout:fixed; }   /* kolom angka lebar tetap → Keterangan dapat sisa; tabel tidak melebar keluar halaman */
    table.inv-items thead { display:table-header-group; }
    table.inv-items tr { break-inside:avoid; page-break-inside:avoid; }
    table.inv-items th { text-align:left; font-size:10px; text-transform:uppercase; letter-spacing:.4px; color:${DOC_BRAND.muted}; font-weight:700; padding:7px 8px; border-bottom:1.5px solid ${DOC_BRAND.navy}; }
    table.inv-items td { padding:${lines.length >= 8 ? 6 : 10}px 8px; font-size:10px; border-bottom:1px solid ${DOC_BRAND.line}; vertical-align:top; background:${DOC_BRAND.paperMist}; }
    table.inv-items .num { text-align:right; }
    /* unit + rute + rangka = 1 baris kalau muat. Kalau terlalu panjang, baris boleh patah di antara
       unit/rute dan "Rangka" (angka rangka tidak pernah terpotong) — tabel TIDAK boleh melebar keluar halaman. */
    table.inv-items td.ket1 { font-size:${lines.length >= 8 ? 9.5 : 10}px; }
    table.inv-items td.ket1 .rk { white-space:nowrap; }
    table.inv-items td.ket1 { overflow-wrap:anywhere; }
    .inv-summary { display:flex; justify-content:space-between; gap:24px; margin-bottom:18px; }
    .inv-note { flex:1; font-size:10px; color:${DOC_BRAND.muted}; line-height:1.7; }
    .inv-note b { color:${DOC_BRAND.ink}; }
    .pesan-poin { line-height:1.4; margin:0 0 4px; break-inside:avoid; page-break-inside:avoid; }
    .pesan-poin ul { margin:2px 0 0; padding-left:16px; }
    .pesan-poin li { margin:0 0 1px; padding-left:2px; }
    .inv-terbilang { font-size:9px; font-style:italic; }           /* Terbilang 9px Italic */
    .inv-totals-box { width:230px; }
    .inv-totals-box .row { display:flex; justify-content:space-between; padding:5px 0; font-size:10.5px; color:${DOC_BRAND.muted}; }
    .inv-totals-box .row.grand { border-top:1.5px solid ${DOC_BRAND.navy}; margin-top:4px; padding-top:8px; font-size:13px; font-weight:900; color:#000; }
    .inv-totals-box .row.grand.sisa { margin-top:2px; border-top:1px solid ${DOC_BRAND.line}; }
    .inv-pays-title { font-size:10px; font-weight:800; text-transform:uppercase; letter-spacing:.5px; color:${DOC_BRAND.muted}; margin:2px 0 6px; }
    table.inv-pays { margin-bottom:18px; }
    table.inv-pays tr.inv-pays-sum td { background:#fff; border-bottom:1.5px solid ${DOC_BRAND.navy}; font-size:10.5px; }
    .inv-pay-box { display:flex; align-items:center; gap:12px; padding:12px 16px; background:${DOC_BRAND.paperMist}; border-radius:8px; margin-bottom:20px; }
    .inv-pay-logo { height:40px; width:auto; border-radius:6px; display:block; flex-shrink:0; }
    .inv-pay-badge { width:40px; height:40px; border-radius:7px; background:${DOC_BRAND.navy}; color:#fff; display:flex; align-items:center; justify-content:center; font-weight:900; font-size:10px; flex-shrink:0; }
    .inv-pay-num { font-size:14px; font-weight:900; letter-spacing:.5px; color:${DOC_BRAND.ink}; }
    .inv-pay-name { font-size:10px; color:${DOC_BRAND.muted}; margin-top:1px; }
    .inv-sign-row { display:flex; justify-content:flex-end; margin-top:${lines.length >= 8 ? 12 : 26}px; }
    .inv-sign-cell { width:260px; text-align:center; position:relative; }
    .inv-sign-lbl { font-size:10px; color:${DOC_BRAND.muted}; margin-bottom:6px; }
    .inv-sign-stamp { min-height:78px; display:flex; align-items:center; justify-content:center; margin-bottom:2px; }
    .inv-sign-stamp img { max-height:120px; max-width:240px; object-fit:contain; }
    .inv-sign-stamp.empty { height:56px; }
    ${lines.length >= 8 || hasPay ? `/* faktur panjang / ada rincian pembayaran: padatkan jarak supaya tetap muat 1 halaman A4 */
    .inv-meta-row { margin-bottom:10px; } .inv-total-bar { padding:8px 16px; margin-bottom:10px; }
    table.inv-items { margin-bottom:8px; } .inv-summary { margin-bottom:8px; }
    table.inv-pays { margin-bottom:8px; } .inv-pay-box { padding:8px 14px; margin-bottom:8px; }
    .inv-sign-row { margin-top:6px; } .inv-sign-stamp { min-height:60px; } .inv-sign-stamp img { max-height:84px; }
    .inv-sign-stamp.empty { height:36px; } .inv-sign-lbl { margin-bottom:2px; }` : ""}
    .inv-sign-pt { font-size:11px; font-weight:800; color:${DOC_BRAND.ink}; }
    .inv-sign-name { font-size:11px; font-weight:800; color:${DOC_BRAND.ink}; margin-top:2px; }
    .inv-sign-jab { font-size:9.5px; color:${DOC_BRAND.muted}; margin-top:2px; }
    ${pvCss}
    ${opt.forImage ? ".doc-sheet { max-width:none; width:751px; padding:24px; }" : ""}
  </style></head><body>
  ${pvBar}
  <div class="doc-sheet">
    ${docHeader({ docTitle: "FAKTUR / INVOICE", logoUrl: "/logo.png" })}
    <div class="inv-meta-row">
      <div class="inv-billto">
        <div class="lbl">Ditagihkan Kepada</div>
        <div class="val">${extra.customer_nama || "&nbsp;"}</div>
      </div>
      <table class="inv-meta-table">
        <tr><td>Faktur #</td><td>${noInvoice}</td></tr>
        <tr><td>Tanggal</td><td>${tgl}</td></tr>
        <tr><td>Jatuh Tempo</td><td>${fmtTgl(jatuhTempo)}</td></tr>
        <tr><td>No. PO Pelanggan</td><td>${escH(poHeader) || "—"}</td></tr>
      </table>
    </div>
    <div class="inv-total-bar"><span>${hasPay ? sisaLabel : "Total Tagihan"}</span><span>Rp ${fRp(hasPay ? Math.abs(sisa) : total)}</span></div>
    ${(() => {
      // Kolom ke-2 otomatis dari ADA/TIDAK-nya No. PO per baris (tanpa mode Retail/Corporate):
      //  - semua baris punya PO  → header "No. PO",   isi = nomor PO
      //  - tidak ada yg punya PO → header "Nama Barang", isi = nama (Jasa Pengiriman)
      //  - campuran              → header "Referensi", isi = PO kalau ada, kalau tidak "Jasa Pengiriman"
      const poOf = (l) => { const v = (l.customer_po_number ?? l.po ?? "").toString().trim(); return v || ""; };
      const withPO = lines.filter((l) => poOf(l)).length;
      const col2 = withPO === lines.length ? "No. PO" : withPO === 0 ? "Nama Barang" : "Referensi";
      const cell2 = (l) => poOf(l) || (l.nama || "Jasa Pengiriman");
      return `<table class="inv-items">
      <thead><tr><th style="width:26px">No</th><th style="width:78px">${col2}</th><th>Keterangan</th><th style="width:34px">Qty</th><th style="width:96px">Harga Satuan (Rp)</th>${perRowIns ? '<th style="width:100px">Premi Asuransi (Rp)</th>' : ""}<th style="width:96px">Jumlah (Rp)</th></tr></thead>
      <tbody>
        ${lines.map((l, i) => `
        <tr>
          <td class="num">${i + 1}</td>
          <td>${cell2(l)}</td>
          <td class="${/ \| /.test(ketRapi(l.ket)) ? "ket1" : ""}">${ketRapi(l.ket) || "&nbsp;"}</td>
          <td class="num">${l.qty || 1}</td>
          <td class="num">${fRp(l.harga)}</td>
          ${perRowIns ? `<td class="num">${premiOf(l) > 0 ? fRp(premiOf(l)) : "-"}</td>` : ""}
          <td class="num">${fRp((l.harga || 0) * (l.qty || 1))}</td>
        </tr>`).join("")}
      </tbody>
    </table>`;
    })()}
    <div class="inv-summary">
      <div class="inv-note">
        ${pesanHtml}
        ${extra.tipe === "asuransi"
          ? `<b>Jenis:</b> Reimburse asuransi${withTax ? "" : ", tidak dikenakan PPN"}.<br>`
          : `<b>Jumlah Unit:</b> ${lines.filter((l) => !l.tambahan).length}<br>`}
        ${premi > 0 ? `<b>Asuransi:</b> premi ${insRate}% dari nilai pertanggungan Rp ${fRp(insBase)}, tidak dikenakan PPN.<br>` : ""}
        <b>Terbilang${hasPay ? " (Sisa)" : ""}:</b> <i class="inv-terbilang">${terbilangRupiah(hasPay ? Math.abs(sisa) : total)}</i>
      </div>
      <div class="inv-totals-box">
        <div class="row"><span>${withTax && taxInclusive ? "DPP (Dasar Pengenaan Pajak)" : premi > 0 ? "Ongkos Pengiriman" : "Subtotal"}</span><span>Rp ${fRp(withTax && taxInclusive ? dpp : subtotal)}</span></div>
        <div class="row"><span>PPN Logistik (1.1%)${withTax && taxInclusive ? " — termasuk" : ""}</span><span>${withTax ? "Rp " + fRp(ppn) : "—"}</span></div>
        ${withPph23 ? `<div class="row"><span>Potongan PPh 23 (2%)</span><span>- Rp ${fRp(pph23)}</span></div>` : ""}
        ${premi > 0 ? `<div class="row" style="border-top:1px dashed #cbd5e1;margin-top:6px;padding-top:6px"><span>Premi Asuransi (${insRate}%) <i style="font-size:10px;color:#64748b">— tanpa PPN</i></span><span>Rp ${fRp(premi)}</span></div>` : ""}
        <div class="row grand"><span>TOTAL TAGIHAN</span><span>Rp ${fRp(total)}</span></div>
        ${hasPay ? `<div class="row"><span>Pembayaran Diterima</span><span>- Rp ${fRp(diterima)}</span></div>
        <div class="row grand sisa"><span>${sisa < 0 ? "KELEBIHAN BAYAR" : "SISA TAGIHAN"}</span><span>Rp ${fRp(Math.abs(sisa))}</span></div>` : ""}
      </div>
    </div>
    ${hasPay ? `<div class="inv-pays-title">Rincian Pembayaran Diterima</div>
    <table class="inv-items inv-pays">
      <thead><tr><th style="width:26px">No</th><th>Tanggal</th><th>Metode</th><th>Keterangan</th><th>Jumlah (Rp)</th></tr></thead>
      <tbody>
        ${pays.map((p, i) => `
        <tr>
          <td class="num">${i + 1}</td>
          <td>${fmtTgl(p.tanggal)}</td>
          <td>${escH(p.metode) || "&nbsp;"}</td>
          <td>${escH(p.catatan) || "&nbsp;"}</td>
          <td class="num">${fRp(Number(p.amount) || 0)}</td>
        </tr>`).join("")}
        <tr class="inv-pays-sum"><td></td><td colspan="3"><b>Total Diterima</b></td><td class="num"><b>${fRp(diterima)}</b></td></tr>
      </tbody>
    </table>` : ""}
    <div class="inv-pay-box">
      ${bankDoc.logo ? `<img class="inv-pay-logo" src="${bankDoc.logo}" alt="${bankDoc.name}" />` : `<div class="inv-pay-badge" style="background:${bankDoc.warna}">${bankDoc.name}</div>`}
      <div>
        <div class="inv-pay-num">${bankDoc.norek}</div>
        <div class="inv-pay-name">Cabang ${bankDoc.cabang} &middot; a.n. ${bankDoc.an}</div>
      </div>
    </div>
    <div class="inv-sign-row">
      <div class="inv-sign-cell">
        <div class="inv-sign-lbl">Hormat Kami,</div>
        <div class="inv-sign-stamp ${stempel ? "" : "empty"}">${stempel ? `<img src="${stempel}" alt="stempel">` : ""}</div>
        <div class="inv-sign-pt">PT. Alyssa Auto Logistik</div>
        ${ttdNama ? `<div class="inv-sign-name">( ${ttdNama} )</div>` : ""}
        ${ttdJabatan ? `<div class="inv-sign-jab">${ttdJabatan}</div>` : ""}
      </div>
    </div>
    ${docFooter({ docNo: `Faktur ${noInvoice}` })}
  </div>
  ${opt.forImage ? "" : `<script>
    /* Cetak/PDF: kalau isinya sedikit melebihi 1 halaman A4, kecilkan (zoom) supaya muat 1 halaman — paling kecil 70%.
       Faktur yang memang panjang (banyak unit) tetap mengalir ke halaman berikutnya. Diukur pada lebar cetak (186 mm). */
    function aalFit(){ try { var c = document.querySelector('.doc-sheet'); if (!c) return; c.style.zoom = '1';
      var bar = document.querySelector('.pv-bar'), bd = bar ? bar.style.display : ''; if (bar) bar.style.display = 'none';
      var os = c.getAttribute('style'); c.style.width = '186mm'; c.style.maxWidth = 'none'; c.style.margin = '0';
      var h = c.scrollHeight; if (os === null) c.removeAttribute('style'); else c.setAttribute('style', os); if (bar) bar.style.display = bd;
      var z = (273 * 96 / 25.4 - 24) / h; if (z < 1 && z >= 0.7) c.style.zoom = String(Math.floor(z * 100) / 100); } catch (e) {} }
    window.addEventListener('beforeprint', aalFit);
  <\/script>`}
  ${opt.forImage || opt.preview ? "" : `<script>window.onload=()=>window.print()<\/script>`}
  </body></html>`;
  const html = tplCorp ? corpHtml : origHtml;
  return { html, noInvoice, contW: 751 };
}


/* ── Faktur format DOT MATRIX (mengikuti tampilan "Lihat dot matrix" Jurnal Mekari) ──
   Hanya teks polos hitam, font serif, tanpa warna/logo — untuk printer dot matrix.
   Dibuat dari record Histori Dokumen (rec.lines + rec.meta). Tidak mengubah data. */
function printInvoiceDotMatrix(rec, kontak) {
  const lines = (rec.lines || []).filter((l) => (Number(l.harga) || 0) > 0);
  if (!lines.length) { alert("Faktur ini tidak punya baris bernilai."); return; }
  const m = rec.meta || {};
  const ent = getEntity(m.entity_id || getActiveEntityId());
  const esc = (x) => String(x == null ? "" : x).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const fRp = (n) => (Number(n) || 0).toLocaleString("id-ID", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const fTgl = (iso) => { if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return ""; const [y, mo, d] = iso.slice(0, 10).split("-"); return `${d}/${mo}/${y}`; };
  const t = invTotalFromRec(rec);
  const taxIncl = !!m.taxInclusive, withTax = !!m.withTax;
  const subtotal = lines.reduce((a, l) => a + (Number(l.harga) || 0) * (Number(l.qty) || 1), 0);
  // Harga sudah termasuk PPN 1,1%: tiap baris ditampilkan TANPA PPN (harga ÷ 1,011, 2 desimal) seperti faktur Jurnal / Faktur Pajak,
  // sehingga jumlah baris = Total (DPP), lalu PPN = Netto − Total. Netto tetap sama dengan harga yang diketik.
  const incl = withTax && taxIncl;
  const r2 = (n) => Math.round(n * 100) / 100;
  const exPpn = (v) => (incl ? r2(v / 1.011) : v);
  const noInv = m.no_invoice || rec.no_dokumen || "";
  const po = lines.map((l) => (l.customer_po_number ?? l.po ?? "").toString().trim()).filter(Boolean);
  const poTxt = String(m.no_po_pelanggan || "").trim() || [...new Set(po)].join(", ");
  const nama = (l) => esc(String(ketSatuBaris(l.ket) || l.nama || "Jasa Pengiriman").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim());
  const alamat = String(ent.address || "").split(/,\s*/);
  const rows = lines.map((l) => {
    const q = Number(l.qty) || 1, h = Number(l.harga) || 0;
    return `<tr><td class="nm">${nama(l)}</td><td>UNIT</td><td class="r">${q}</td><td class="r">${fRp(exPpn(h))}</td><td class="r">0.0%</td><td class="r">0,00</td><td class="r">${fRp(exPpn(h * q))}</td></tr>`;
  }).join("");
  const totalEx = incl ? r2(lines.reduce((a, l) => a + exPpn((Number(l.harga) || 0) * (Number(l.qty) || 1)), 0)) : subtotal;
  const ppnTampil = incl ? r2(subtotal - totalEx) : t.ppn;
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(noInv)}</title>
  <style>
    @page { size: A4 portrait; margin: 10mm; }
    body { font-family: "Times New Roman", Times, serif; font-size: 12.5px; color:#000; margin:0; padding:0 6px; }
    .bar { padding:8px; background:#eee; text-align:right; } .bar button { font-size:14px; padding:6px 14px; }
    @media print { .bar { display:none; } }
    .top { display:flex; gap:14px; align-items:flex-start; }
    .c1 { width:36%; } .c2 { width:30%; } .c3 { width:34%; }
    .co { font-weight:700; font-size:13px; border-bottom:1px solid #000; padding-bottom:3px; margin-bottom:4px; }
    .ttl { text-align:center; font-weight:700; font-size:20px; border-bottom:1px solid #000; padding-bottom:2px; margin-bottom:4px; }
    .kv { display:flex; } .kv b { width:42%; font-weight:400; } .kv span { flex:1; }
    .kv.no b, .kv.no span { font-weight:700; }
    table.it { width:100%; border-collapse:collapse; margin-top:8px; border-top:1px solid #000; border-bottom:1px solid #000; }
    table.it th { text-align:left; font-weight:700; padding:3px 4px; border-bottom:1px solid #000; }
    table.it td { padding:3px 4px; vertical-align:top; }
    table.it th.r, table.it td.r { text-align:right; white-space:nowrap; }
    .sum { display:flex; gap:10px; margin-top:8px; align-items:flex-start; }
    .box { border:1px solid #000; padding:5px 8px; }
    .terb { width:62%; } .tot { flex:1; }
    .tot .kv b { width:auto; flex:1; text-align:right; padding-right:10px; font-weight:700; } .tot .kv span { width:42%; text-align:right; }
    .ft { display:flex; gap:10px; margin-top:12px; }
    .sg { width:24%; text-align:center; } .ph { flex:1; }
    .sp { height:70px; }
  </style></head><body>
  <div class="bar"><button onclick="window.print()">🖨️ Cetak</button></div>
  <div class="top">
    <div class="c1"><div class="co">${esc(ent.name)}</div>
      ${alamat.map((a) => `<div>${esc(a)}</div>`).join("")}
      <div>Telp: ${esc(ent.phone || "")}</div><div>Fax:</div></div>
    <div class="c2"><div class="ttl">FAKTUR</div>
      <div class="kv no"><b>NO.</b><span>${esc(noInv)}</span></div>
      <div class="kv"><b>PO No</b><span>${esc(poTxt)}</span></div>
      <div class="kv"><b>Tgl.Faktur</b><span>${fTgl(m.tanggalInvoice || (rec.created_at || "").slice(0, 10))}</span></div>
      <div class="kv"><b>Jatuh Tempo</b><span>${fTgl(m.jatuhTempo)}</span></div>
      ${m.metode ? `<div class="kv"><b>Cara Bayar</b><span>${esc(m.metode)}</span></div>` : ""}</div>
    <div class="c3"><div>KEPADA YTH.</div><div>${esc(rec.customer || m.customer_nama || "")}</div>
      ${kontak && kontak.alamat ? `<div>${esc(kontak.alamat)}</div>` : ""}
      ${kontak && kontak.no_hp ? `<div>Telp: ${esc(kontak.no_hp)}</div>` : ""}
      ${kontak && kontak.npwp ? `<div>NPWP ${esc(kontak.npwp)}</div>` : ""}</div>
  </div>
  <table class="it"><thead><tr><th>Nama Barang</th><th>Kemasan</th><th class="r">Qty</th><th class="r">Harga Satuan</th><th class="r">Disk%</th><th class="r">Nilai Disc</th><th class="r">Jumlah</th></tr></thead><tbody>${rows}</tbody></table>
  <div class="sum">
    <div class="box terb"><div>TERBILANG</div><div>${esc(String(terbilangRupiah(t.total)).toUpperCase())}</div></div>
    <div class="tot">
      <div class="kv"><b>Total</b><span>${fRp(totalEx)}</span></div>
      <div class="kv"><b>Diskon</b><span>0,00</span></div>
      ${withTax ? `<div class="kv"><b>${taxIncl ? "termasuk " : ""}PPn 1.1 1.1%</b><span>${fRp(ppnTampil)}</span></div>` : ""}
      ${t.pph > 0 ? `<div class="kv"><b>PPh 23 (2%)</b><span>-${fRp(t.pph)}</span></div>` : ""}
      ${t.premi > 0 ? `<div class="kv"><b>Premi Asuransi</b><span>${fRp(t.premi)}</span></div>` : ""}
      <div class="kv"><b>Netto</b><span>${fRp(t.total)}</span></div>
    </div>
  </div>
  <div class="ft">
    <div class="sg">Penerima,<br>Tanda Tangan / Cap<div class="sp"></div>(................................)</div>
    <div class="box ph">PERHATIAN<br>KETENTUAN PENGIRIMAN:<br><br>
      - HARGA BELUM TERMASUK ASURANSI (OPSIONAL).<br>
      - BIAYA TAMBAHAN DI PELABUHAN (JIKA ADA) DITANGGUNG PENGIRIM/PENERIMA.<br>
      - ESTIMASI PENGIRIMAN DIHITUNG SEJAK KAPAL BERANGKAT DARI PELABUHAN ASAL.<br>
      - JADWAL KAPAL DAPAT BERUBAH SEWAKTU-WAKTU MENGIKUTI KONDISI OPERASIONAL.<br>
      - PEMBAYARAN WAJIB DISELESAIKAN SEBELUM KAPAL TIBA DI PELABUHAN TUJUAN.</div>
    <div class="sg">Hormat kami,<div class="sp"></div>(${esc(ent.name)})</div>
  </div>
  </body></html>`;
  const w = window.open("", "aal_dotmatrix");
  if (w) { w.document.write(html); w.document.close(); }
}

/* Alokasi pembayaran kumulatif ke komponen faktur, PROPORSIONAL terhadap Total Tagihan (jasa + PPN − PPh + premi
   asuransi): DP 50% dari total = 50% dari tiap komponen. Selisih pembulatan masuk ke baris jasa; lebih dari total
   = kelebihan. Dipakai kwitansi dan "Data Faktur Pajak" supaya angkanya selalu sama. */
function alokasiFaktur(rec) {
  const meta = rec.meta || {};
  const tt = invTotalFromRec(rec);
  const dpp = (meta.withTax && meta.taxInclusive) ? tt.subtotal - tt.ppn : tt.subtotal;
  const netJasa = dpp + tt.ppn - tt.pph;
  const totalTagihan = netJasa + tt.premi;
  const alokasi = (C) => {   // C rupiah yang sudah diterima → komponen faktur
    const rt = totalTagihan > 0 ? Math.min(1, Math.max(0, C) / totalTagihan) : 0;
    const ppn = Math.round(tt.ppn * rt), pph = Math.round(tt.pph * rt), premi = Math.round(tt.premi * rt);
    let jasa = Math.round(dpp * rt);
    const rem = C - (jasa + ppn - pph + premi);
    if (rt < 1) return { rt, jasa: jasa + rem, ppn, pph, premi, lebih: 0 };   // selisih pembulatan masuk ke baris jasa
    return { rt, jasa, ppn, pph, premi, lebih: rem };
  };
  return { tt, dpp, netJasa, alokasi };
}

/* Data untuk membuat faktur pajak (Coretax) dari satu pembayaran: harga jual (DPP) dan PPN bagian jasa saja,
   tanpa premi asuransi. Jenis menurut posisi pembayaran: Uang muka / Pembayaran termin / Pelunasan / Pembayaran. */
function fakturPajakData(rec, pay) {
  const meta = rec.meta || {};
  const sorted = [...(rec.payments || [])].sort((a, b) => (a.tanggal || "").localeCompare(b.tanggal || "") || (a.created_at || "").localeCompare(b.created_at || ""));
  const idx = sorted.findIndex((x) => x.id === pay.id);
  const upto = idx >= 0 ? sorted.slice(0, idx + 1) : [pay];
  const cum = upto.reduce((t, x) => t + (Number(x.amount) || 0), 0);
  const amount = Number(pay.amount) || 0;
  const { tt, netJasa, alokasi } = alokasiFaktur(rec);
  const a1 = alokasi(cum), a0 = alokasi(cum - amount);
  const awal = a0.rt <= 0, akhir = a1.rt >= 1;
  const lines = rec.lines || [];
  const poPel = String(meta.no_po_pelanggan || "").trim()
    || [...new Set(lines.map((l) => (l.customer_po_number ?? l.po ?? "").toString().trim()).filter(Boolean))].join(", ");
  const m = lines.map((l) => String(l.ket || "").match(/\(([^()]*?)\s*[–-]\s*([^()]*?)\)/)).find(Boolean);
  return {
    jenis: awal && akhir ? "Pembayaran" : awal ? "Uang muka" : akhir ? "Pelunasan" : "Pembayaran termin",
    pct: Math.round((a1.rt - a0.rt) * 10000) / 100,
    harga: a1.jasa - a0.jasa, ppn: a1.ppn - a0.ppn, premi: a1.premi - a0.premi,
    adaPajak: netJasa > 0 && (tt.ppn > 0 || tt.pph > 0),
    unit: lines.reduce((t, l) => t + (Number(l.qty) || 1), 0), poPel,
    noInv: meta.no_invoice || rec.no_dokumen || "",
    rute: m ? `${m[1].trim()} - ${m[2].trim()}` : "",
    jenisUnit: String((lines[0] && lines[0].nama) || "").trim(),
  };
}

/* Uraian faktur pajak: jenis unit dibuat umum (tanpa seri), plus nomor invoice dan PO supaya mudah dicocokkan. */
function uraianFakturPajak(d, jenisUnit, rute) {
  const pc = d.pct.toLocaleString("id-ID", { maximumFractionDigits: 2 });
  const awalan = d.jenis === "Uang muka" ? `Uang muka (DP ${pc}%)` : d.jenis === "Pelunasan" ? `Pelunasan (${pc}%)`
    : d.jenis === "Pembayaran termin" ? `Pembayaran termin (${pc}%)` : "Pembayaran";
  return `${awalan} jasa pengiriman ${d.unit} unit ${jenisUnit}${rute ? ` rute ${rute}` : ""}, Invoice ${d.noInv}${d.poPel ? `, PO ${d.poPel}` : ""}`.replace(/\s+/g, " ").trim();
}

/* ── Kwitansi / Tanda Terima Pembayaran customer (1 kwitansi per pembayaran) ──
   Dibuat dari catatan pembayaran di faktur. Nomor kwitansi tetap per pembayaran
   (cetak ulang = nomor sama). Sisa tagihan dihitung KUMULATIF sampai pembayaran
   ini, jadi cetak ulang kwitansi lama tetap konsisten walau ada pembayaran baru. */
function buildKwitansiHtml(rec, pay, kwNo, opt = {}) {
  const meta = rec.meta || {};
  const fRp = (n) => (Number(n) || 0).toLocaleString("id-ID") + ",00";
  const fmtTgl = (iso) => { if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return "—"; const [y, m, d] = iso.slice(0, 10).split("-"); return `${d}-${m}-${y}`; };
  const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const total = invTotalFromRec(rec).total;
  const sorted = [...(rec.payments || [])].sort((a, b) => (a.tanggal || "").localeCompare(b.tanggal || "") || (a.created_at || "").localeCompare(b.created_at || ""));
  const idx = sorted.findIndex((p) => p.id === pay.id);
  const upto = idx >= 0 ? sorted.slice(0, idx + 1) : [pay];
  const cum = upto.reduce((s, p) => s + (Number(p.amount) || 0), 0);
  const sisa = total - cum;
  const amount = Number(pay.amount) || 0;
  const noInv = meta.no_invoice || rec.no_dokumen || "—";
  // No. PO Pelanggan: isian khusus di faktur, kalau kosong PO per unit (unik, digabung koma). Tidak lagi menampilkan No. Pesanan (kode ORD panjang).
  const poPel = String(meta.no_po_pelanggan || "").trim()
    || [...new Set((rec.lines || []).map((l) => (l.customer_po_number ?? l.po ?? "").toString().trim()).filter(Boolean))].join(", ");
  const customer = rec.customer || meta.customer_nama || "";
  const { ttdNama, ttdJabatan } = meta;
  // Cetak biasa: pakai gambar gabungan TTD + stempel + materai (milik faktur, atau bawaan). Polos: tanpa gambar, area TTD dikosongkan untuk tanda tangan basah.
  const stempel = opt.polos ? null : (meta.stempel || DOC_DEFAULT_STEMPEL);
  // Tahap pembayaran otomatis dari urutan & sisa tagihan: pembayaran pertama yang belum melunasi = "DP", berikutnya yang belum
  // melunasi = "DP 2", "DP 3", ...; pembayaran yang menutup sisa setelah ada pembayaran sebelumnya = "Pelunasan"; sekali bayar lunas = tanpa tahap.
  const nBayar = idx >= 0 ? idx + 1 : 1;
  const lunasKini = total > 0 && cum >= total;
  const tahap = lunasKini ? (nBayar > 1 ? "Pelunasan" : "") : (nBayar > 1 ? `DP ${nBayar}` : "DP");
  const pctIni = total > 0 ? Math.round((amount / total) * 10000) / 100 : 0;
  const untuk = `${tahap === "Pelunasan" ? "Pelunasan" : `Pembayaran${tahap ? ` ${tahap}` : ""}`} Faktur ${noInv}${poPel ? ` (No. PO Pelanggan: ${poPel})` : ""}`;
  const ketOtomatis = tahap ? `${tahap} Faktur ${noInv}${poPel ? ` (No. PO Pelanggan: ${poPel})` : ""} — ${pctIni.toLocaleString("id-ID", { maximumFractionDigits: 2 })}% dari total tagihan` : "";
  const statusTxt = sisa <= 0 ? "LUNAS" : `Pembayaran sebagian — sisa tagihan Rp ${fRp(sisa)}`;
  // Rincian pembayaran ini: jasa (DPP), PPN, PPh 23, dan premi asuransi, dibagi PROPORSIONAL terhadap Total Tagihan
  // (alokasi kumulatif): DP 50% dari total = 50% dari tiap komponen, pelunasan mengisi sisanya. Jumlah semua baris selalu
  // = jumlah diterima. Tampil kalau faktur punya PPN atau PPh.
  const { tt, dpp, netJasa, alokasi } = alokasiFaktur(rec);
  let rinci = null;
  if (amount > 0 && netJasa > 0 && (tt.ppn > 0 || tt.pph > 0)) {
    const a1 = alokasi(cum), a0 = alokasi(cum - amount);
    rinci = { rt: a1.rt - a0.rt, kJasa: a1.jasa - a0.jasa, kPpn: a1.ppn - a0.ppn, kPph: a1.pph - a0.pph, kPremi: a1.premi - a0.premi, kLebih: a1.lebih - a0.lebih, pecahan: a0.rt > 0 || a1.rt < 1 };
  }
  const rinciHtml = rinci ? `
    <table class="kw-sum kw-rinci">
      <tr class="kw-rinci-h"><td colspan="2">Rincian pembayaran ini${rinci.pecahan ? ` — ${(rinci.rt * 100).toLocaleString("id-ID", { maximumFractionDigits: 2 })}% dari Total Tagihan` : ""}</td></tr>
      <tr><td>Jasa pengiriman (DPP)</td><td class="num">Rp ${fRp(rinci.kJasa)}</td></tr>
      ${tt.ppn > 0 ? `<tr><td>PPN Logistik (1,1%)</td><td class="num">Rp ${fRp(rinci.kPpn)}</td></tr>` : ""}
      ${tt.pph > 0 ? `<tr><td>Potongan PPh 23 (2%)</td><td class="num">- Rp ${fRp(rinci.kPph)}</td></tr>` : ""}
      ${rinci.kPremi > 0 ? `<tr class="kw-rinci-sub"><td>Subtotal jasa (dasar faktur pajak)</td><td class="num">Rp ${fRp(rinci.kJasa + rinci.kPpn - rinci.kPph)}</td></tr>` : ""}
      ${rinci.kPremi > 0 ? `<tr><td>Premi asuransi (tanpa PPN, di luar faktur pajak)</td><td class="num">Rp ${fRp(rinci.kPremi)}</td></tr>` : ""}
      ${rinci.kLebih > 0 ? `<tr><td>Kelebihan pembayaran</td><td class="num">Rp ${fRp(rinci.kLebih)}</td></tr>` : ""}
      <tr class="last"><td>Jumlah diterima</td><td class="num">Rp ${fRp(amount)}</td></tr>
    </table>` : "";
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(kwNo)}</title>
  <style>
    ${DOC_BASE_CSS}
    @page { size: A4 portrait; margin: 12mm; }
    html { print-color-adjust: exact; -webkit-print-color-adjust: exact; text-rendering: geometricPrecision; -webkit-font-smoothing: antialiased; }
    .doc-sheet { padding: 0; max-width: 186mm; margin: 0 auto; }
    ${opt.forImage ? ".doc-sheet { max-width:none; width:751px; padding:24px; }" : ""}
    .doc-title { font-size: 23px; }
    .doc-title, .doc-brand-name { color: #000 !important; }
    .doc-footer { font-size: 9px; }
    .kw-meta { display:flex; justify-content:space-between; gap:16px; margin:2px 0 14px; font-size:11px; }
    .kw-meta b { font-weight:800; }
    .kw-body { border:1px solid ${DOC_BRAND.line}; border-radius:8px; padding:4px 16px; margin-bottom:14px; }
    .kw-row { display:flex; gap:10px; padding:9px 0; border-bottom:1px dashed ${DOC_BRAND.line}; font-size:11.5px; }
    .kw-row:last-child { border-bottom:0; }
    .kw-k { width:130px; flex-shrink:0; color:${DOC_BRAND.muted}; }
    .kw-v { flex:1; font-weight:700; }
    .kw-v.terb { font-style:italic; }
    .kw-amount { display:flex; justify-content:space-between; align-items:center; background:${DOC_BRAND.navyDeep}; color:#fff; padding:12px 18px; border-radius:6px; margin-bottom:14px; }
    .kw-amount span:first-child { font-size:10.5px; font-weight:700; letter-spacing:.6px; text-transform:uppercase; opacity:.85; }
    .kw-amount span:last-child { font-size:22px; font-weight:900; }
    table.kw-sum { width:100%; border-collapse:collapse; margin-bottom:10px; font-size:10.5px; }
    table.kw-sum td { padding:6px 8px; border-bottom:1px solid ${DOC_BRAND.line}; background:${DOC_BRAND.paperMist}; }
    table.kw-sum td.num { text-align:right; font-weight:700; }
    table.kw-sum tr.last td { font-weight:900; font-size:11.5px; border-bottom:1.5px solid ${DOC_BRAND.navy}; }
    table.kw-rinci tr.kw-rinci-sub td { font-weight:800; background:#fff; border-bottom:1px solid ${DOC_BRAND.line}; border-top:1px solid ${DOC_BRAND.line}; }
    table.kw-rinci tr.kw-rinci-h td { background:#fff; font-weight:800; font-size:10px; text-transform:uppercase; letter-spacing:.4px; color:${DOC_BRAND.muted}; padding:4px 0; border-bottom:1px solid ${DOC_BRAND.navy}; }
    .kw-status { display:inline-block; padding:3px 12px; border:1.5px solid ${DOC_BRAND.navy}; border-radius:12px; font-weight:800; font-size:10px; margin-bottom:6px; }
    .kw-note { font-size:9.5px; color:${DOC_BRAND.muted}; line-height:1.6; }
    .kw-sign-row { display:flex; justify-content:space-between; align-items:flex-end; margin-top:22px; }
    .kw-materai { width:96px; height:64px; border:1.5px dashed #888; display:flex; flex-direction:column; align-items:center; justify-content:center; font-size:8.5px; text-align:center; color:#444; line-height:1.4; }
    .kw-sign-cell { width:260px; text-align:center; }
    .kw-sign-lbl { font-size:10px; color:${DOC_BRAND.muted}; margin-bottom:6px; }
    .kw-sign-stamp { height:78px; display:flex; align-items:center; justify-content:center; margin-bottom:2px; }
    .kw-sign-stamp img { max-height:78px; max-width:200px; object-fit:contain; }
    .kw-sign-stamp.ada { height:auto; min-height:78px; }
    .kw-sign-stamp.ada img { max-height:120px; max-width:240px; }
    .kw-sign-stamp.empty { height:56px; }
    .kw-sign-pt { font-size:11px; font-weight:800; color:${DOC_BRAND.ink}; }
    .kw-sign-name { font-size:11px; font-weight:800; color:${DOC_BRAND.ink}; margin-top:2px; }
    .kw-sign-jab { font-size:9.5px; color:${DOC_BRAND.muted}; margin-top:2px; }
  </style></head><body>
  <div class="doc-sheet">
    ${docHeader({ docTitle: "KWITANSI", logoUrl: "/logo.png" })}
    <div class="kw-meta">
      <div>No. Kwitansi: <b>${esc(kwNo)}</b></div>
      <div>Tanggal: <b>${fmtTgl(pay.tanggal)}</b></div>
    </div>
    <div class="kw-body">
      <div class="kw-row"><span class="kw-k">Telah terima dari</span><span class="kw-v">${esc(customer) || "&nbsp;"}</span></div>
      <div class="kw-row"><span class="kw-k">Uang sejumlah</span><span class="kw-v terb">${terbilangRupiah(amount)}</span></div>
      <div class="kw-row"><span class="kw-k">Untuk pembayaran</span><span class="kw-v">${esc(untuk)}</span></div>
      <div class="kw-row"><span class="kw-k">Metode pembayaran</span><span class="kw-v">${esc(pay.metode) || "—"}</span></div>
      ${(pay.catatan || ketOtomatis) ? `<div class="kw-row"><span class="kw-k">Keterangan</span><span class="kw-v">${esc(pay.catatan || ketOtomatis)}</span></div>` : ""}
    </div>
    <div class="kw-amount"><span>Jumlah diterima</span><span>Rp ${fRp(amount)}</span></div>
    ${rinciHtml}
    <table class="kw-sum">
      <tr><td>Total Tagihan Faktur</td><td class="num">Rp ${fRp(total)}</td></tr>
      <tr><td>Total Diterima (sampai kwitansi ini)</td><td class="num">Rp ${fRp(cum)}</td></tr>
      <tr class="last"><td>${sisa < 0 ? "Kelebihan Bayar" : "Sisa Tagihan"}</td><td class="num">Rp ${fRp(Math.abs(sisa))}</td></tr>
    </table>
    <div class="kw-status">${statusTxt}</div>
    <div class="kw-note">Kwitansi ini merupakan bukti penerimaan pembayaran atas faktur tersebut di atas.</div>
    <div class="kw-sign-row">
      ${amount > 5000000 && !stempel ? `<div class="kw-materai"><b>Meterai Rp10.000</b><span>(nominal di atas Rp5 juta)</span></div>` : "<div></div>"}
      <div class="kw-sign-cell">
        <div class="kw-sign-lbl">Hormat Kami,</div>
        <div class="kw-sign-stamp ${stempel ? "ada" : "empty"}">${stempel ? `<img src="${stempel}" alt="stempel">` : ""}</div>
        <div class="kw-sign-pt">PT. Alyssa Auto Logistik</div>
        ${ttdNama ? `<div class="kw-sign-name">( ${esc(ttdNama)} )</div>` : ""}
        ${ttdJabatan ? `<div class="kw-sign-jab">${esc(ttdJabatan)}</div>` : ""}
      </div>
    </div>
    ${docFooter({ docNo: `Kwitansi ${esc(kwNo)}` })}
  </div>
  ${opt.forImage ? "" : "<script>window.onload=()=>window.print()<\/script>"}
  </body></html>`;
}

/* Kwitansi digital: gambar PNG (lengkap dengan TTD, stempel, materai) untuk dibagikan lewat WhatsApp atau disimpan,
   tanpa cetak lalu scan. */
async function imageKwitansi(recId, payId, headers, opt = {}) {
  const { data: rec } = await axios.get(`${API}/admin/doc-history/${recId}`, { headers });
  const pay = (rec.payments || []).find((p) => p.id === payId);
  if (!pay) throw new Error("Pembayaran tidak ditemukan");
  const { data: nk } = await axios.post(`${API}/admin/doc-history/${recId}/payments/${payId}/kwitansi-no`, {}, { headers });
  const html = buildKwitansiHtml(rec, pay, nk.no_kwitansi, { ...opt, forImage: true });
  const blob = await htmlKePng(html, 751, ".doc-sheet");
  if (!blob) throw new Error("gambar kosong");
  return bagikanPng(blob, opt.polos ? `${nk.no_kwitansi}_polos` : nk.no_kwitansi, `Kwitansi ${nk.no_kwitansi}`);
}

async function printKwitansi(recId, payId, headers, opt = {}) {
  const w = window.open("", "aal_print"); // buka dulu (gesture) biar nggak keblok popup
  try {
    const { data: rec } = await axios.get(`${API}/admin/doc-history/${recId}`, { headers });
    const pay = (rec.payments || []).find((p) => p.id === payId);
    if (!pay) throw new Error("Pembayaran tidak ditemukan");
    const { data: nk } = await axios.post(`${API}/admin/doc-history/${recId}/payments/${payId}/kwitansi-no`, {}, { headers });
    const html = buildKwitansiHtml(rec, pay, nk.no_kwitansi, opt);
    if (!w) { alert("Popup diblokir browser. Izinkan popup untuk mencetak kwitansi."); return; }
    w.document.write(html); w.document.close();
  } catch (e) {
    if (w) w.close();
    alert(e?.response?.data?.detail || e?.message || "Gagal membuat kwitansi.");
  }
}

/* ── Cetak Jadwal Pengiriman per-PO (fungsi modul, bisa dicetak ulang) ──
   meta: { customer_nama, order_id, asal_kota, tujuan_kota, pelabuhan_asal,
           tanggal_siap, catatan_jadwal, no_dokumen? }  → return no dokumen */
function printJadwalDoc(meta, units) {
  meta = meta || {};
  const rows = (units || []).filter(Boolean);
  if (!rows.length) return "";
  const fmtTgl = (iso) => { if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return "—"; const [y, m, d] = iso.split("-"); return `${d}-${m}-${y}`; };
  const addDays = (iso, n) => {
    if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso) || !n) return "";
    const dt = new Date(iso + "T00:00:00"); dt.setDate(dt.getDate() + Number(n));
    return dt.toISOString().slice(0, 10);
  };
  const noDoc = meta.no_dokumen || `JP/AAL/${(meta.order_id || "").slice(-4) || "0000"}/${new Date().getFullYear()}`;
  const asal = meta.pelabuhan_asal || meta.asal_kota || "—";
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Jadwal Pengiriman ${meta.order_id || ""}</title>
  <style>
    ${DOC_BASE_CSS}
    .jp-meta { display:flex; justify-content:space-between; gap:24px; margin-bottom:12px; font-size:10.5px; }
    .jp-meta .lbl { font-size:8.5px; font-weight:700; text-transform:uppercase; color:${DOC_BRAND.muted}; letter-spacing:.4px; }
    .jp-meta .val { font-size:12px; font-weight:800; color:${DOC_BRAND.ink}; }
    .jp-meta table td { padding:2px 0; }
    .jp-meta table td:first-child { color:${DOC_BRAND.muted}; padding-right:14px; white-space:nowrap; }
    .jp-meta table td:last-child { font-weight:700; text-align:right; }
    table.jp { width:100%; border-collapse:collapse; margin-bottom:10px; }
    table.jp thead { display:table-header-group; }
    table.jp tr { break-inside:avoid; page-break-inside:avoid; }
    table.jp th { text-align:left; font-size:9px; text-transform:uppercase; letter-spacing:.2px; color:#fff; background:${DOC_BRAND.navy}; font-weight:700; padding:7px 7px; }
    table.jp td { padding:7px 7px; font-size:10.5px; border-bottom:1px solid ${DOC_BRAND.line}; vertical-align:top; }
    table.jp tbody tr:nth-child(even) td { background:${DOC_BRAND.paperMist}; }
    table.jp .c { text-align:center; }
    table.jp .mono { font-family:${DOC_BRAND.mono || "monospace"}; }
    .jp-note { border:1px solid ${DOC_BRAND.gold || "#d4a847"}; background:#fdf6e6; border-radius:6px; padding:10px 14px; font-size:10.5px; color:${DOC_BRAND.ink}; margin-top:8px; line-height:1.65; }
    .jp-note b { color:#8a6d10; }
    @page { size:A4; margin:12mm; }
  </style></head><body>
  <div class="doc-sheet">
    ${docHeader({ docTitle: "JADWAL PENGIRIMAN" })}
    <div class="jp-meta">
      <div>
        <div class="lbl">Pelanggan</div>
        <div class="val">${meta.customer_nama || "&nbsp;"}</div>
        <div style="font-size:10px;color:${DOC_BRAND.muted};margin-top:3px">Pelabuhan Asal: <b style="color:${DOC_BRAND.ink}">${asal}</b> &middot; ${rows.length} unit</div>
      </div>
      <table>
        <tr><td>No. Dokumen</td><td>${noDoc}</td></tr>
        <tr><td>No. Pesanan</td><td>${meta.order_id || "—"}</td></tr>
        <tr><td>Tanggal Siap Unit</td><td>${fmtTgl(meta.tanggal_siap)}</td></tr>
        <tr><td>Dicetak</td><td>${fmtTgl(new Date().toISOString().slice(0, 10))}</td></tr>
      </table>
    </div>
    <table class="jp">
      <thead><tr>
        <th class="c" style="width:22px">No</th><th>Unit / Tipe</th><th>No. Polisi</th><th>No. Rangka</th><th>No. Mesin</th>
        <th>Tujuan</th><th>Nama Kapal</th><th>Kapal Berangkat</th><th>Estimasi Tiba</th><th>Serah Terima</th>
      </tr></thead>
      <tbody>
        ${rows.map((u, i) => {
          const eta = addDays(u.etd, u.transit_hari);
          const tj = u.tujuan || meta.tujuan_kota || "—";
          const veh = `${u.vehicle_type || ""}${u.tipe_model ? " " + u.tipe_model : ""}`.trim() || "—";
          return `<tr>
            <td class="c">${i + 1}</td>
            <td>${veh}</td>
            <td class="mono">${u.nopol || "—"}</td>
            <td class="mono">${u.no_rangka || "—"}</td>
            <td class="mono">${u.no_mesin || "—"}</td>
            <td>${tj}</td>
            <td>${u.nama_kapal || "—"}</td>
            <td>${fmtTgl(u.etd)}</td>
            <td><b>${eta ? fmtTgl(eta) : "—"}</b>${u.transit_hari ? ` <span style="color:${DOC_BRAND.muted};font-size:9px">(${u.transit_hari} hr)</span>` : ""}</td>
            <td><b>${u.serah_terima ? fmtTgl(u.serah_terima) : "—"}</b></td>
          </tr>`;
        }).join("")}
      </tbody>
    </table>
    <div class="jp-note">
      <b>Catatan penting:</b> Estimasi perjalanan laut dihitung sejak <b>KAPAL BERANGKAT</b>, bukan dari pengambilan/serah terima unit di pelabuhan. Estimasi Tiba = Tanggal Kapal Berangkat + lama pelayaran. Jadwal dapat berubah mengikuti kondisi cuaca &amp; operasional pelayaran.
      ${meta.catatan_jadwal ? `<br><br><b>Catatan tambahan:</b> ${meta.catatan_jadwal}` : ""}
    </div>
    ${docFooter({ docNo: `Jadwal ${noDoc}` })}
  </div>
  <script>window.onload=()=>window.print()<\/script>
  </body></html>`;
  const w = window.open("", "aal_print"); w.document.write(html); w.document.close();
  return noDoc;
}

/* ════════════════════════════════════════
   JADWAL PENGIRIMAN GABUNGAN — kumpulin unit lintas-PO ke 1 A4 (gold)
════════════════════════════════════════ */
function printDaftarDriver(rows, jenis = "armada") {
  if (!rows || !rows.length) return;
  const w = window.open("", "aal_print"); w.document.write(htmlDaftarDriver(rows, "cetak", jenis)); w.document.close();
}

function unduhDaftarDriver(rows, jenis = "armada") {
  if (!rows || !rows.length) return;
  try {
    const blob = new Blob(["\ufeff" + daftarDriverCsv(rows, jenis)], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob);
    a.download = `daftar-driver-${jenis}.csv`; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
  } catch (e) { window.alert("Gagal mengunduh."); }
}

function printJadwalGabungan(meta, units) {
  const rows = (units || []).filter(Boolean);
  if (!rows.length) return "";
  const noDoc = meta.no_dokumen || `JP/AAL/GAB-${new Date().toISOString().slice(0,10).replace(/-/g,"").slice(2)}/${new Date().getFullYear()}`;
  const asal = meta.pelabuhan_asal || "—";
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Jadwal Pengiriman Gabungan</title>
  <style>
    ${DOC_BASE_CSS}
    .doc-brand-name { color:${DOC_BRAND.gold} !important; }
    .doc-title { color:${DOC_BRAND.gold} !important; }
    .jp-meta { display:flex; justify-content:space-between; gap:24px; margin-bottom:12px; font-size:10.5px; }
    .jp-meta .lbl { font-size:8.5px; font-weight:700; text-transform:uppercase; color:${DOC_BRAND.muted}; letter-spacing:.4px; }
    .jp-meta .val { font-size:12px; font-weight:800; color:${DOC_BRAND.ink}; }
    .jp-meta table td { padding:2px 0; }
    .jp-meta table td:first-child { color:${DOC_BRAND.muted}; padding-right:14px; white-space:nowrap; }
    .jp-meta table td:last-child { font-weight:700; text-align:right; }
    table.jp { width:100%; border-collapse:collapse; margin-bottom:10px; }
    table.jp thead { display:table-header-group; }
    table.jp tr { break-inside:avoid; page-break-inside:avoid; }
    table.jp th { text-align:left; font-size:9px; text-transform:uppercase; letter-spacing:.2px; color:#fff; background:${DOC_BRAND.gold}; font-weight:700; padding:7px 7px; }
    table.jp td { padding:7px 7px; font-size:10.5px; border-bottom:1px solid ${DOC_BRAND.line}; vertical-align:top; }
    table.jp tbody tr:nth-child(even) td { background:#fbf6ea; }
    table.jp .c { text-align:center; }
    table.jp .mono { font-family:${DOC_BRAND.mono || "monospace"}; }
    .jp-note { border:1px solid ${DOC_BRAND.gold}; background:#fdf6e6; border-radius:6px; padding:10px 14px; font-size:10.5px; color:${DOC_BRAND.ink}; margin-top:8px; line-height:1.65; }
    .jp-note b { color:#8a6d10; }
    @page { size:A4; margin:12mm; }
  </style></head><body>
  <div class="doc-sheet">
    ${docHeader({ docTitle: "JADWAL PENGIRIMAN" })}
    <div class="jp-meta">
      <div>
        <div class="lbl">Pelanggan</div>
        <div class="val">${meta.customer_nama || "&nbsp;"}</div>
        <div style="font-size:10px;color:${DOC_BRAND.muted};margin-top:3px">Pelabuhan Asal: <b style="color:${DOC_BRAND.ink}">${asal}</b> &middot; ${rows.length} unit</div>
      </div>
      <table>
        <tr><td>No. Dokumen</td><td>${noDoc}</td></tr>
        <tr><td>Tanggal Siap Unit</td><td>${jpFmt(meta.tanggal_siap)}</td></tr>
        <tr><td>Dicetak</td><td>${jpFmt(new Date().toISOString().slice(0,10))}</td></tr>
      </table>
    </div>
    <table class="jp">
      <thead><tr>
        <th class="c" style="width:22px">No</th><th>Unit / Tipe</th><th>No. Polisi</th><th>No. Rangka</th><th>No. Mesin</th>
        <th>Tujuan</th><th>Nama Kapal</th><th>Kapal Berangkat</th><th>Estimasi Tiba</th><th>Serah Terima</th>
      </tr></thead>
      <tbody>
        ${rows.map((u, i) => {
          const eta = jpAddDays(u.etd, u.transit_hari);
          const veh = `${u.vehicle_type || ""}${u.tipe_model ? " " + u.tipe_model : ""}`.trim() || "—";
          return `<tr>
            <td class="c">${i + 1}</td>
            <td>${veh}</td>
            <td class="mono">${u.nopol || "—"}</td>
            <td class="mono">${u.no_rangka || "—"}</td>
            <td class="mono">${u.no_mesin || "—"}</td>
            <td>${u.tujuan || "—"}</td>
            <td>${u.nama_kapal || "—"}</td>
            <td>${jpFmt(u.etd)}</td>
            <td><b>${eta ? jpFmt(eta) : "—"}</b>${u.transit_hari ? ` <span style="color:${DOC_BRAND.muted};font-size:9px">(${u.transit_hari} hr)</span>` : ""}</td>
            <td><b>${u.serah_terima ? jpFmt(u.serah_terima) : "—"}</b></td>
          </tr>`;
        }).join("")}
      </tbody>
    </table>
    <div class="jp-note">
      <b>Catatan penting:</b> Estimasi perjalanan laut dihitung sejak <b>KAPAL BERANGKAT</b>, bukan dari pengambilan/serah terima unit di pelabuhan. Estimasi Tiba = Tanggal Kapal Berangkat + lama pelayaran. Jadwal dapat berubah mengikuti kondisi cuaca &amp; operasional pelayaran.
      ${meta.catatan_jadwal ? `<br><br><b>Catatan tambahan:</b> ${meta.catatan_jadwal}` : ""}
    </div>
    ${docFooter({ docNo: `Jadwal ${noDoc}` })}
  </div>
  <script>window.onload=()=>window.print()<\/script>
  </body></html>`;
  const w = window.open("", "aal_print"); w.document.write(html); w.document.close();
  return noDoc;
}

// Gabungkan nama customer yang sebenarnya sama tapi beda penulisan (titik,
// koma, spasi ganda, huruf besar/kecil). Contoh: "PT Transkon Jaya, TBK" &
// "PT. Transkon Jaya Tbk" dianggap 1 customer. Yang ditampilkan varian
// terpanjang (paling lengkap). Warning "customer berbeda" hanya muncul kalau
// memang beda perusahaan.
function dedupCustomers(names) {
  const map = new Map();
  (names || []).forEach((n) => {
    if (!n) return;
    const key = String(n).toLowerCase().replace(/[.,]/g, "").replace(/\s+/g, " ").trim();
    if (!key) return;
    const prev = map.get(key);
    if (!prev || String(n).trim().length > prev.length) map.set(key, String(n).trim());
  });
  return Array.from(map.values());
}

function JadwalGabunganModal({ cart, headers, onClose, onDone }) {
  const customers = dedupCustomers(cart.map((c) => c.customer_nama));
  const [pelabuhanAsal, setPelabuhanAsal] = useState(cart[0]?.asal_kota || "");
  const [tanggalSiap, setTanggalSiap] = useState("");
  const [catatan, setCatatan] = useState("");
  const [rows, setRows] = useState(() => cart.map((c) => ({
    order_id: c.order_id, unit: c.unit,
    tujuan: c.unit?.tujuan || c.tujuan_kota || "",
    no_mesin: c.unit?.no_mesin || "",
    nama_kapal: c.unit?.nama_kapal || "", etd: c.unit?.etd || "", transit_hari: c.unit?.transit_hari || "",
    serah_terima: c.unit?.serah_terima || "",
  })));
  const [bulk, setBulk] = useState({ nama_kapal: "", etd: "", transit_hari: "" });

  const [ordered, setOrdered] = useState(false); // sudah ngikut urutan dokumen lama?

  const setRow = (i, patch) => setRows((rs) => rs.map((r, x) => x === i ? { ...r, ...patch } : r));
  const applyBulk = () => setRows((rs) => rs.map((r) => ({
    ...r, nama_kapal: bulk.nama_kapal || r.nama_kapal, etd: bulk.etd || r.etd,
    transit_hari: bulk.transit_hari !== "" ? bulk.transit_hari : r.transit_hari,
  })));

  // Geser 1 unit ke atas/bawah (kalau mau atur manual).
  const uKey = (u) => `${u?.nopol || ""}|${u?.no_rangka || ""}`;
  const move = (i, dir) => setRows((rs) => {
    const j = i + dir;
    if (j < 0 || j >= rs.length) return rs;
    const c = rs.slice(); [c[i], c[j]] = [c[j], c[i]]; return c;
  });

  // Ikutin urutan dokumen lama: ambil Jadwal Gabungan terakhir customer ini,
  // urutkan baris sesuai dokumen itu (biar nggak usah urutin ulang tiap cetak).
  useEffect(() => {
    if (customers.length !== 1) return;
    let alive = true;
    axios.get(`${API}/admin/doc-history?jenis=jadwal_gabungan`, { headers })
      .then(({ data }) => {
        if (!alive) return;
        const recs = (data.items || []).filter((r) => (r.customer || "") === customers[0]);
        if (!recs.length) return;
        recs.sort((a, b) => String(b.created_at || "").localeCompare(String(a.created_at || "")));
        const seq = (recs[0].units || []).map((u) => uKey(u));
        if (!seq.length) return;
        const idx = new Map(seq.map((k, i) => [k, i]));
        setRows((rs) => {
          const dec = rs.map((r, i) => ({ r, i, k: uKey(r.unit) }));
          dec.sort((a, b) => {
            const ai = idx.has(a.k) ? idx.get(a.k) : 1e9 + a.i;
            const bi = idx.has(b.k) ? idx.get(b.k) : 1e9 + b.i;
            return ai - bi;
          });
          return dec.map((x) => x.r);
        });
        setOrdered(true);
      })
      .catch(() => {});
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const docUnits = () => rows.map((r) => ({
    vehicle_type: r.unit?.vehicle_type, tipe_model: r.unit?.tipe_model, nopol: r.unit?.nopol,
    no_rangka: r.unit?.no_rangka, no_mesin: r.no_mesin || r.unit?.no_mesin, tujuan: r.tujuan,
    nama_kapal: r.nama_kapal, etd: r.etd, transit_hari: parseInt(r.transit_hari, 10) || 0,
    serah_terima: r.serah_terima || "",
  }));

  const persist = () => {
    // simpan per-order (kelompokkan baris menurut order_id) — fire-and-forget
    const byOrder = {};
    rows.forEach((r) => { (byOrder[r.order_id] = byOrder[r.order_id] || []).push(r); });
    Object.entries(byOrder).forEach(([oid, rs]) => {
      axios.patch(`${API}/admin/orders/${oid}/jadwal`, {
        tanggal_siap: tanggalSiap || "", catatan_jadwal: catatan || "", pelabuhan_asal: pelabuhanAsal || "",
        units: rs.map((r) => ({ unit_id: r.unit?.unit_id, tujuan: r.tujuan, no_mesin: r.no_mesin, nama_kapal: r.nama_kapal, etd: r.etd, transit_hari: parseInt(r.transit_hari, 10) || 0, serah_terima: r.serah_terima || "" })),
      }, { headers }).catch(() => {});
    });
  };

  const doPrint = () => {
    const gabMeta = { customer_nama: customers.length === 1 ? customers[0] : `${customers.length} customer`, pelabuhan_asal: pelabuhanAsal, tanggal_siap: tanggalSiap, catatan_jadwal: catatan };
    const units = docUnits();
    const noDoc = printJadwalGabungan(gabMeta, units);
    const orderIds = Array.from(new Set(rows.map((r) => r.order_id).filter(Boolean)));
    saveDocHistory({
      jenis: "jadwal_gabungan", no_dokumen: noDoc, customer: gabMeta.customer_nama,
      judul: `${gabMeta.customer_nama} · ${units.length} unit · ${orderIds.length} PO`,
      meta: { ...gabMeta, no_dokumen: noDoc }, units, order_ids: orderIds,
    }, headers);
    persist();
    onDone();
  };

  return createPortal((
    <div className="adm-vars">
    <div className="adm-modal-bg" onClick={onClose} data-testid="adm-jadwalgab-modal">
      <div className="adm-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 760 }}>
        <div className="adm-modal-head">
          <div>
            <div className="adm-modal-title">🚢 Jadwal Pengiriman Gabungan</div>
            <div className="adm-modal-sub">{cart.length} unit dari {new Set(cart.map((c) => c.order_id)).size} PO{customers.length === 1 ? ` · ${customers[0]}` : ` · ${customers.length} customer`}</div>
          </div>
          <button className="adm-modal-close" onClick={onClose} aria-label="Tutup">✕</button>
        </div>
        <div className="adm-modal-body">
          {customers.length > 1 && <div className="t360-fin-err" style={{ marginBottom: 12, background: "var(--gold-bg)", borderColor: "var(--gold-bd)", color: "var(--gold-xl)" }}>Catatan: unit dari {customers.length} customer berbeda tercampur di 1 dokumen.</div>}
          <div style={{ display: "flex", gap: 10, marginBottom: 12, flexWrap: "wrap" }}>
            <label style={{ flex: 1, minWidth: 150 }}>
              <span style={{ display: "block", fontSize: 11, color: "var(--text-mute)", marginBottom: 5, fontWeight: 700 }}>Pelabuhan Asal</span>
              <input className="adm-input" value={pelabuhanAsal} onChange={(e) => setPelabuhanAsal(e.target.value)} placeholder="Pelabuhan Surabaya" data-testid="adm-jadwalgab-asal" />
            </label>
            <label style={{ flex: 1, minWidth: 150 }}>
              <span style={{ display: "block", fontSize: 11, color: "var(--text-mute)", marginBottom: 5, fontWeight: 700 }}>Tanggal Siap Unit</span>
              <input type="date" className="adm-input" value={tanggalSiap} onChange={(e) => setTanggalSiap(e.target.value)} />
            </label>
          </div>
          {/* Isi cepat: set kapal + tanggal berangkat + transit SEKALIGUS ke semua unit
              (biar nggak edit satu-satu). Kosongin yg nggak mau diubah. */}
          <div style={{ border: "1px dashed var(--gold-bd)", borderRadius: 9, padding: "10px 12px", marginBottom: 14, background: "var(--gold-bg)" }}>
            <div style={{ fontSize: 11, fontWeight: 800, color: "var(--gold-xl)", marginBottom: 8 }}>⚡ Isi cepat → semua unit sekaligus (nggak usah edit satu-satu)</div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "flex-end" }}>
              <label style={{ flex: 2, minWidth: 130 }}><span style={{ display: "block", fontSize: 10, color: "var(--text-mute)", marginBottom: 4 }}>Nama Kapal</span>
                <input list="kapal-dl" className="adm-input" value={bulk.nama_kapal} onChange={(e) => setBulk((b) => ({ ...b, nama_kapal: e.target.value }))} placeholder="KM Serasi V" data-testid="adm-jadwalgab-bulk-kapal" /></label>
              <label style={{ flex: 1, minWidth: 120 }}><span style={{ display: "block", fontSize: 10, color: "var(--text-mute)", marginBottom: 4 }}>Kapal Berangkat</span>
                <input type="date" className="adm-input" value={bulk.etd} onChange={(e) => setBulk((b) => ({ ...b, etd: e.target.value }))} data-testid="adm-jadwalgab-bulk-etd" /></label>
              <label style={{ width: 90 }}><span style={{ display: "block", fontSize: 10, color: "var(--text-mute)", marginBottom: 4 }}>Transit (jam)</span>
                <input inputMode="numeric" className="adm-input" value={bulk.transit_hari} onChange={(e) => setBulk((b) => ({ ...b, transit_hari: e.target.value.replace(/\D/g, "") }))} placeholder="4" data-testid="adm-jadwalgab-bulk-transit" /></label>
              <button className="adm-btn adm-btn-sm adm-btn-gold" onClick={applyBulk} data-testid="adm-jadwalgab-bulk-apply">Terapkan ke semua</button>
            </div>
          </div>
          <div style={{ fontSize: 11, color: "var(--text-mute)", marginBottom: 8 }}>
            {ordered ? "✅ Urutan ngikutin dokumen terakhir yang lo cetak. " : ""}Geser pakai ↑/↓ kalau mau atur — urutan kesimpen otomatis pas cetak.
          </div>
          <div className="jm-list">
            {rows.map((r, i) => {
              const u = r.unit || {};
              const eta = jpAddDays(r.etd, parseInt(r.transit_hari, 10) || 0);
              return (
                <div key={u.unit_id || i} className="jm-unit">
                  <div className="jm-unit-hd" style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <span style={{ flex: 1 }}>{i + 1}. {u.vehicle_type || "—"}{u.tipe_model ? ` · ${u.tipe_model}` : ""} <span className="jm-nopol">{u.nopol || "nopol —"} · {r.order_id}</span></span>
                    <button type="button" className="adm-btn adm-btn-ghost adm-btn-sm" style={{ padding: "2px 7px" }} disabled={i === 0} onClick={() => move(i, -1)} title="Naik" data-testid={`adm-jadwalgab-up-${i}`}>↑</button>
                    <button type="button" className="adm-btn adm-btn-ghost adm-btn-sm" style={{ padding: "2px 7px" }} disabled={i === rows.length - 1} onClick={() => move(i, 1)} title="Turun" data-testid={`adm-jadwalgab-down-${i}`}>↓</button>
                  </div>
                  <div className="jm-grid">
                    <label>Tujuan<input className="adm-input" value={r.tujuan} onChange={(e) => setRow(i, { tujuan: e.target.value.toUpperCase() })} placeholder="kota tujuan" /></label>
                    <label>No. Mesin<input className="adm-input" value={r.no_mesin} onChange={(e) => setRow(i, { no_mesin: e.target.value.toUpperCase() })} placeholder="2GDXXXX" /></label>
                    <label>Nama Kapal<input list="kapal-dl" className="adm-input" value={r.nama_kapal} onChange={(e) => setRow(i, { nama_kapal: e.target.value })} placeholder="KM Serasi V" /></label>
                    <label>Kapal Berangkat<input type="date" className="adm-input" value={r.etd} onChange={(e) => setRow(i, { etd: e.target.value })} /></label>
                    <label>Transit (hr)<input inputMode="numeric" className="adm-input" value={r.transit_hari} onChange={(e) => setRow(i, { transit_hari: e.target.value.replace(/\D/g, "") })} placeholder="4" /></label>
                    <div className="jm-eta">Estimasi Tiba<b>{eta ? jpFmt(eta) : "—"}</b></div>
                    <label>Serah Terima<input type="date" className="adm-input" value={r.serah_terima || ""} onChange={(e) => setRow(i, { serah_terima: e.target.value })} /></label>
                  </div>
                </div>
              );
            })}
          </div>
          <label style={{ display: "block", marginTop: 12 }}>
            <span style={{ display: "block", fontSize: 11, color: "var(--text-mute)", marginBottom: 5, fontWeight: 700 }}>Catatan Jadwal (opsional)</span>
            <input className="adm-input" value={catatan} onChange={(e) => setCatatan(e.target.value)} placeholder="mis. muat di gudang Tanjung Perak" />
          </label>
        </div>
        <div className="adm-modal-foot">
          <button className="adm-btn adm-btn-ghost" onClick={onClose}>Tutup</button>
          <button className="adm-btn adm-btn-gold" onClick={doPrint} data-testid="adm-jadwalgab-print">🖨️ Cetak Jadwal ({rows.length} unit)</button>
        </div>
      </div>
    </div>
    </div>
  ), document.body);
}

/* ════════════════════════════════════════
   INVOICE GABUNGAN — tarik unit lintas-PO dari keranjang → 1 invoice
   (harga per unit, PPN opsional, pesan, penandatangan). Pakai generator
   printInvoiceDoc yang sama dengan invoice per-PO.
════════════════════════════════════════ */
function InvoiceGabunganModal({ cart, headers, onClose, onDone }) {
  const todayIso = new Date().toISOString().slice(0, 10);
  const customers = dedupCustomers(cart.map((c) => c.customer_nama));
  // Default "Ditagihkan Kepada" = nama customer yang paling sering muncul di
  // unit terpilih (fallback: customer pertama). Admin bisa edit manual.
  const custDefault = (() => {
    if (customers.length <= 1) return customers[0] || "";
    const cnt = {};
    cart.forEach((c) => { const n = (c.customer_nama || "").trim(); if (n) cnt[n] = (cnt[n] || 0) + 1; });
    const best = Object.entries(cnt).sort((a, b) => b[1] - a[1])[0];
    return best ? best[0] : (customers[0] || "");
  })();
  const [billTo, setBillTo] = useState(custDefault);
  const [rows, setRows] = useState(() => cart.map((c) => ({
    order_id: c.order_id, customer_nama: c.customer_nama,
    asal_kota: c.asal_kota, tujuan_kota: c.tujuan_kota, unit: c.unit, harga: "",
    po: (c.unit?.customer_po_number || "").toString(),  // No. PO Customer per unit (opsional)
    ins: "",                                            // Nilai pertanggungan asuransi per unit (opsional)
  })));
  const [insRate, setInsRate] = useState("0.15");       // rate asuransi (%), sama untuk semua unit
  // Auto-isi harga dari harga deal PO (cuma PO 1 unit biar akurat) — biar nggak ketik manual
  useEffect(() => {
    let alive = true;
    axios.get(`${API}/admin/deal-prices`, { headers }).then((r) => {
      if (!alive) return;
      const dp = r.data?.prices || {};
      setRows((rs) => rs.map((row) => {
        const d = dp[row.order_id];
        return (!row.harga && d && d.units === 1 && d.price > 0) ? { ...row, harga: String(d.price) } : row;
      }));
    }).catch(() => {});
    return () => { alive = false; };
  }, []); // eslint-disable-line
  const [withTax, setWithTax] = useState(true);
  const [taxInclusive, setTaxInclusive] = useState(false); // true = harga SUDAH termasuk 1.1%
  const [withPph23, setWithPph23] = useState(true); // potong PPh 23 (2%) dari DPP
  const [jatuhTempo, setJatuhTempo] = useState(todayIso);
  const [tanggalInvoice, setTanggalInvoice] = useState(todayIso); // tanggal di invoice (bisa disamain dgn tgl pajak)
  const [noPoPelanggan, setNoPoPelanggan] = useState(""); // No. PO Pelanggan (opsional) — menggantikan Metode Pembayaran
  const [noInvoiceManual, setNoInvoiceManual] = useState(""); // No. Invoice manual (opsional)
  const [pesan, setPesan] = useState("");
  const [ttdNama, setTtdNama] = useState("");
  const [ttdJabatan, setTtdJabatan] = useState("Finance & Accounting Controller");
  const [stempel, setStempel] = useState(null);

  const onStempel = (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    if (!f.type.startsWith("image/")) { alert("Stempel harus berupa gambar (PNG/JPG)."); return; }
    if (f.size > 3 * 1024 * 1024) { alert("Ukuran gambar maksimal 3MB."); return; }
    const r = new FileReader();
    r.onload = () => setStempel(r.result);
    r.readAsDataURL(f);
  };

  const hargaNum = (s) => parseInt(String(s || "").replace(/[^0-9]/g, ""), 10) || 0;
  const setRow = (i, patch) => setRows((rs) => rs.map((r, x) => x === i ? { ...r, ...patch } : r));
  const unitKet = (r) => {
    const u = r.unit || {};
    const veh = `${u.vehicle_type || ""}${u.tipe_model ? " " + u.tipe_model : ""}`.trim() || "Kendaraan";
    const rute = `(${r.asal_kota || "—"}–${r.tujuan_kota || "—"})`;
    const rangka = u.no_rangka ? `<br>No. Rangka: ${u.no_rangka}` : "";
    return ketBersih(`${veh}${u.nopol ? " " + u.nopol : ""} ${rute}${rangka}`);
  };

  const subtotal = rows.reduce((s, r) => s + hargaNum(r.harga), 0);
  const dpp = withTax && taxInclusive ? Math.round(subtotal / 1.011) : subtotal;
  const ppn = !withTax ? 0 : (taxInclusive ? subtotal - dpp : Math.round(subtotal * 0.011));
  const pph23 = withPph23 ? Math.round(dpp * 0.02) : 0;
  // Asuransi: premi per unit = nilai × rate%, dibulatkan per unit; hanya unit yang ikut ditagih (harga > 0).
  const rateNum = (() => { const v = parseFloat(String(insRate).replace(",", ".")); return Number.isFinite(v) && v >= 0 ? v : 0.15; })();
  const premiRow = (r) => (hargaNum(r.harga) > 0 && hargaNum(r.ins) > 0) ? Math.round(hargaNum(r.ins) * rateNum / 100) : 0;
  const premiTotal = rows.reduce((s, r) => s + premiRow(r), 0);
  const anyIns = rows.some((r) => hargaNum(r.ins) > 0);
  const total = (taxInclusive ? subtotal : subtotal + ppn) - pph23 + premiTotal;
  const okCount = rows.filter((r) => hargaNum(r.harga) > 0).length;
  const fRp = (n) => "Rp " + n.toLocaleString("id-ID");

  const [saving, setSaving] = useState(false);
  const [tplF, setTplF] = useFakturTpl();
  const [bankF, setBankF] = useState("bca");
  const [imgBusy, setImgBusy] = useState(false);
  // Simpan arsip + tandai unit diinvoice + tutup. Dipakai baik saat Cetak maupun Simpan.
  const persistInvoice = (lines, extra, orderIds, cust, noInv) => {
    saveDocHistory({
      jenis: "invoice", no_dokumen: noInv, customer: cust,
      judul: `${cust} · ${lines.length} unit · ${orderIds.length} PO`,
      meta: { ...extra, withTax: !!withTax, no_invoice: noInv }, lines, order_ids: orderIds,
    }, headers);
    const byOrder = {};
    rows.filter((r) => hargaNum(r.harga) > 0 && r.unit?.unit_id && r.unit.unit_id !== "legacy")
      .forEach((r) => { (byOrder[r.order_id] = byOrder[r.order_id] || []).push(r.unit.unit_id); });
    Object.entries(byOrder).forEach(([oid, ids]) => {
      if (ids.length) axios.post(`${API}/admin/orders/${oid}/units/mark-invoiced`, { unit_ids: ids }, { headers }).catch(() => {});
    });
    onDone();
  };
  const buildGab = () => {
    const lines = rows.filter((r) => hargaNum(r.harga) > 0)
      .map((r) => ({ nama: "Jasa Pengiriman", ket: unitKet(r), qty: 1, harga: hargaNum(r.harga), customer_po_number: (r.po || "").trim() || null,
        ...(hargaNum(r.ins) > 0 ? { ins_nilai: hargaNum(r.ins) } : {}) }));
    const orderIds = Array.from(new Set(rows.map((r) => r.order_id).filter(Boolean)));
    const cust = billTo.trim() || (customers.length === 1 ? customers[0] : `${customers.length} customer`);
    const extra = { jatuhTempo, tanggalInvoice, no_po_pelanggan: noPoPelanggan.trim() || undefined, pesan, ttdNama, ttdJabatan, stempel, taxInclusive, withPph23, insRate: rateNum, customer_nama: cust, order_id: orderIds.join(", "), no_invoice: noInvoiceManual.trim() || undefined, template: tplF, bank: bankF };
    return { lines, orderIds, cust, extra };
  };
  const doPrint = async () => {
    const { lines, orderIds, cust, extra } = buildGab();
    if (!lines.length) { alert("Isi harga minimal 1 unit dulu."); return; }
    const noInv = await printInvoiceDoc(lines, withTax, extra); // nomor auto-increment dari server
    persistInvoice(lines, extra, orderIds, cust, noInv);
  };
  const doPreview = () => {
    const { lines, extra } = buildGab();
    if (!lines.length) { alert("Isi harga minimal 1 unit dulu."); return; }
    previewInvoiceDoc(lines, withTax, extra);
  };
  const doImage = async () => {
    const { lines, orderIds, cust, extra } = buildGab();
    if (!lines.length) { alert("Isi harga minimal 1 unit dulu."); return; }
    setImgBusy(true);
    try {
      const r = await imageInvoiceDoc(lines, withTax, extra);
      if (r.hasil !== "batal") persistInvoice(lines, extra, orderIds, cust, r.noInvoice);
    } catch (e) { if (!(e && e.pwBatal)) alert("Gagal membuat gambar. Coba lagi."); }
    setImgBusy(false);
  };
  const doSave = async () => {
    const { lines, orderIds, cust, extra } = buildGab();
    if (!lines.length) { alert("Isi harga minimal 1 unit dulu."); return; }
    setSaving(true);
    try { await ensureInvoiceAccess(); const noInv = extra.no_invoice || await nextDocNo("invoice", "INV", { pelanggan: extra.customer_nama }); persistInvoice(lines, extra, orderIds, cust, noInv); }
    finally { setSaving(false); }
  };

  return createPortal((
    <div className="adm-vars">
    <div className="adm-modal-bg" onClick={onClose} data-testid="adm-invgab-modal">
      <div className="adm-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 560 }}>
        <div className="adm-modal-head">
          <div>
            <div className="adm-modal-title">🧾 Invoice Gabungan</div>
            <div className="adm-modal-sub">{cart.length} unit dari {new Set(cart.map((c) => c.order_id)).size} PO{customers.length === 1 ? ` · ${customers[0]}` : ` · ${customers.length} customer`}</div>
          </div>
          <button className="adm-modal-close" onClick={onClose} aria-label="Tutup">✕</button>
        </div>
        <div className="adm-modal-body">
          {customers.length > 1 && <div className="t360-fin-err" style={{ marginBottom: 12, background: "var(--gold-bg)", borderColor: "var(--gold-bd)", color: "var(--gold-xl)" }}>Catatan: unit dari {customers.length} nama customer berbeda tercampur — pastikan nama "Ditagihkan Kepada" di bawah sudah benar.</div>}
          <div style={{ marginBottom: 16 }}>
            <label style={{ display: "block", fontSize: 12, color: "var(--text-3)", fontWeight: 700, marginBottom: 6 }}>Ditagihkan Kepada (nama di invoice)</label>
            <input type="text" className="adm-input" value={billTo} onChange={(e) => setBillTo(e.target.value)} placeholder="contoh: PT Transkon Jaya, TBK" data-testid="adm-invgab-billto" />
            <span style={{ display: "block", fontSize: 10.5, color: "var(--text-mute)", marginTop: 5 }}>Nama ini yang tercetak di "Ditagihkan Kepada". Otomatis terisi dari PO — ubah kalau perlu.</span>
          </div>
          <div style={{ fontSize: 12, color: "var(--text-3)", fontWeight: 700, marginBottom: 8 }}>Unit yang Ditagih &amp; Harga (per unit)</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 16 }}>
            {rows.map((r, i) => {
              const u = r.unit || {};
              return (
                <div key={u.unit_id || i} className="adm-invu">
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 12.5, fontWeight: 700, color: "var(--text)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                      {i + 1}. {u.vehicle_type || "—"}{u.tipe_model ? ` · ${u.tipe_model}` : ""}
                    </div>
                    <div style={{ fontSize: 10.5, color: "var(--text-mute)", fontFamily: "var(--mono)" }}>{u.nopol || "nopol —"} · {r.order_id}</div>
                  </div>
                  <div className="adm-invu-harga">
                    <span>Rp</span>
                    <input inputMode="numeric" value={r.harga ? hargaNum(r.harga).toLocaleString("id-ID") : ""} placeholder="0"
                      onChange={(e) => setRow(i, { harga: e.target.value })} data-testid={`adm-invgab-harga-${i}`} />
                  </div>
                  <input type="text" className="adm-input" style={{ flexBasis: "100%", fontSize: 12, padding: "7px 9px" }}
                    value={r.po} onChange={(e) => setRow(i, { po: e.target.value })}
                    placeholder="No. PO Customer (opsional) — kosongkan jika tanpa PO" data-testid={`adm-invgab-po-${i}`} />
                  <div style={{ flexBasis: "100%", display: "flex", alignItems: "center", gap: 8 }}>
                    <span style={{ fontSize: 11, color: "var(--text-3)", fontWeight: 700, whiteSpace: "nowrap" }}>🛡️ Nilai asuransi Rp</span>
                    <input inputMode="numeric" className="adm-input" style={{ flex: 1, fontSize: 12, padding: "7px 9px", textAlign: "right" }}
                      value={r.ins ? hargaNum(r.ins).toLocaleString("id-ID") : ""} placeholder="0 = tanpa asuransi"
                      onChange={(e) => setRow(i, { ins: e.target.value })} data-testid={`adm-invgab-ins-${i}`} />
                    <span style={{ fontSize: 11, color: "var(--text-mute)", whiteSpace: "nowrap", minWidth: 84, textAlign: "right" }} data-testid={`adm-invgab-premi-${i}`}>{premiRow(r) > 0 ? `Premi ${fRp(premiRow(r))}` : ""}</span>
                  </div>
                </div>
              );
            })}
          </div>
          <div style={{ fontSize: 10.5, color: "var(--text-mute)", marginTop: -8, marginBottom: 16 }}>
            💡 Isi <b>No. PO Customer</b> per unit kalau pakai PO — otomatis muncul di invoice. Kosongkan kalau tanpa PO.
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: -6, marginBottom: 16, flexWrap: "wrap" }}>
            <span style={{ fontSize: 12, color: "var(--text-3)", fontWeight: 700 }}>🛡️ Rate asuransi (%)</span>
            <input className="adm-input" inputMode="decimal" style={{ width: 80, fontSize: 12, padding: "6px 8px", textAlign: "right" }} value={insRate}
              onChange={(e) => setInsRate(e.target.value)} data-testid="adm-invgab-ins-rate" />
            <span style={{ fontSize: 10.5, color: "var(--text-mute)", flex: 1, minWidth: 180 }}>Premi = nilai asuransi × rate, per unit. Tidak kena PPN/PPh, ditambahkan ke total. Unit tanpa nilai = tanpa asuransi.</span>
          </div>
          <div style={{ display: "flex", gap: 10, marginBottom: 14 }}>
            <label style={{ flex: 1 }}>
              <span style={{ display: "block", fontSize: 12, color: "var(--text-3)", marginBottom: 5, fontWeight: 700 }}>Tanggal Invoice</span>
              <input type="date" className="adm-input" value={tanggalInvoice} onChange={(e) => setTanggalInvoice(e.target.value)} data-testid="adm-invgab-tanggal" />
            </label>
            <label style={{ flex: 1 }}>
              <span style={{ display: "block", fontSize: 12, color: "var(--text-3)", marginBottom: 5, fontWeight: 700 }}>Jatuh Tempo</span>
              <input type="date" className="adm-input" value={jatuhTempo} onChange={(e) => setJatuhTempo(e.target.value)} />
            </label>
            <label style={{ flex: 1 }}>
              <span style={{ display: "block", fontSize: 12, color: "var(--text-3)", marginBottom: 5, fontWeight: 700 }}>No. PO Pelanggan</span>
              <input type="text" className="adm-input" value={noPoPelanggan} onChange={(e) => setNoPoPelanggan(e.target.value)} placeholder="opsional" data-testid="adm-invoice-no-po" />
            </label>
          </div>
          <label style={{ display: "block", marginBottom: 14 }}>
            <span style={{ display: "block", fontSize: 12, color: "var(--text-3)", marginBottom: 5, fontWeight: 700 }}>No. Invoice / Faktur (manual — opsional)</span>
            <input type="text" className="adm-input" value={noInvoiceManual} onChange={(e) => setNoInvoiceManual(e.target.value)} placeholder="Kosongkan = nomor otomatis. Isi untuk samakan dgn faktur pajak / revisi." data-testid="adm-invgab-nomanual" />
            <span style={{ display: "block", fontSize: 10.5, color: "var(--text-mute)", marginTop: 5 }}>Buat revisi / samakan dengan faktur pajak yang sudah terbit, ketik nomornya di sini.</span>
          </label>
          <label style={{ display: "block", marginBottom: 14 }}>
            <span style={{ display: "block", fontSize: 12, color: "var(--text-3)", marginBottom: 5, fontWeight: 700 }}>Pesan / Catatan (opsional)</span>
            <textarea className="adm-input" rows={3} style={{ resize: "vertical", fontFamily: "inherit" }} value={pesan} onChange={(e) => setPesan(e.target.value)} placeholder={"Satu baris = satu poin. Contoh:\nDoor to door\nTujuan: site STP Km 35, Kalteng"} />
          </label>
          <div style={{ borderTop: "1px solid var(--border)", paddingTop: 12, marginBottom: 14 }}>
            <div style={{ fontSize: 12, color: "var(--text-3)", fontWeight: 700, marginBottom: 8 }}>Penandatangan</div>
            <div style={{ display: "flex", gap: 10, marginBottom: 10 }}>
              <label style={{ flex: 1 }}>
                <span style={{ display: "block", fontSize: 11, color: "var(--text-mute)", marginBottom: 5, fontWeight: 600 }}>Nama</span>
                <input type="text" className="adm-input" value={ttdNama} onChange={(e) => setTtdNama(e.target.value)} placeholder="contoh: Ulpah" />
              </label>
              <label style={{ flex: 1 }}>
                <span style={{ display: "block", fontSize: 11, color: "var(--text-mute)", marginBottom: 5, fontWeight: 600 }}>Jabatan</span>
                <input type="text" className="adm-input" value={ttdJabatan} onChange={(e) => setTtdJabatan(e.target.value)} placeholder="contoh: Finance & Accounting Controller" />
              </label>
            </div>
            <span style={{ display: "block", fontSize: 11, color: "var(--text-mute)", marginBottom: 5, fontWeight: 600 }}>Stempel / Tanda Tangan Digital (opsional — PNG/JPG)</span>
            {stempel ? (
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <img src={stempel} alt="stempel" style={{ height: 60, borderRadius: 6, border: "1px solid var(--border)", background: "#fff", padding: 4 }} />
                <button className="adm-btn adm-btn-sm adm-btn-danger" onClick={() => setStempel(null)}>Hapus stempel</button>
              </div>
            ) : (
              <input type="file" accept="image/*" className="adm-input" onChange={onStempel} />
            )}
          </div>
          <label style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10, cursor: "pointer" }}>
            <input type="checkbox" checked={withTax} onChange={(e) => setWithTax(e.target.checked)} style={{ accentColor: "#58a6ff", width: 16, height: 16 }} data-testid="adm-invgab-tax" />
            <span>Kenakan PPN Logistik (1.1%)</span>
          </label>
          {withTax && (
            <label style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 16, cursor: "pointer", paddingLeft: 26 }}>
              <input type="checkbox" checked={taxInclusive} onChange={(e) => setTaxInclusive(e.target.checked)} style={{ accentColor: "#58a6ff", width: 16, height: 16 }} data-testid="adm-invgab-tax-inclusive" />
              <span style={{ fontSize: 13 }}>Harga sudah termasuk pajak 1.1% <span style={{ color: "var(--text-mute)" }}>(pajak dipecah dari dalam, total nggak nambah)</span></span>
            </label>
          )}
          <label style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 16, cursor: "pointer" }}>
            <input type="checkbox" checked={withPph23} onChange={(e) => setWithPph23(e.target.checked)} style={{ accentColor: "#58a6ff", width: 16, height: 16 }} data-testid="adm-invgab-pph23" />
            <span>Potong PPh 23 (2%) <span style={{ color: "var(--text-mute)", fontSize: 12 }}>(dipotong dari DPP)</span></span>
          </label>
          {subtotal > 0 && (
            <div style={{ border: "1px solid var(--border)", borderRadius: 8, padding: "10px 14px", fontSize: 13 }}>
              <div style={{ display: "flex", justifyContent: "space-between", padding: "3px 0", color: "var(--text-3)" }}><span>{withTax && taxInclusive ? `DPP (${okCount} unit)` : `Subtotal (${okCount} unit)`}</span><span>{fRp(withTax && taxInclusive ? dpp : subtotal)}</span></div>
              <div style={{ display: "flex", justifyContent: "space-between", padding: "3px 0", color: "var(--text-3)" }}><span>PPN 1.1%{withTax && taxInclusive ? " (termasuk)" : ""}</span><span>{withTax ? fRp(ppn) : "—"}</span></div>
              {withPph23 && <div style={{ display: "flex", justifyContent: "space-between", padding: "3px 0", color: "#e6a23c" }}><span>Potongan PPh 23 (2%)</span><span>- {fRp(pph23)}</span></div>}
              {anyIns && <div style={{ display: "flex", justifyContent: "space-between", padding: "3px 0", color: "var(--text-3)" }}><span>Premi Asuransi ({rateNum}%, di luar pajak)</span><span>{fRp(premiTotal)}</span></div>}
              <div style={{ display: "flex", justifyContent: "space-between", padding: "5px 0 0", marginTop: 4, borderTop: "1px solid var(--border)", fontWeight: 800 }}><span>Total Tagihan</span><span>{fRp(total)}</span></div>
            </div>
          )}
        </div>
        <FakturTplBar tpl={tplF} setTpl={setTplF} bank={bankF} setBank={setBankF} onPreview={doPreview} onImage={doImage} busy={imgBusy} disabled={okCount === 0} />
        <div className="adm-modal-foot">
          <button className="adm-btn adm-btn-ghost" onClick={onClose}>Batal</button>
          <button className="adm-btn adm-btn-green" onClick={doSave} disabled={okCount === 0 || saving} data-testid="adm-invgab-save">{saving ? "Menyimpan…" : "💾 Simpan"}</button>
          <button className="adm-btn adm-btn-blue" onClick={doPrint} disabled={okCount === 0} data-testid="adm-invgab-print">🧾 Cetak Invoice ({okCount} unit)</button>
        </div>
      </div>
    </div>
    </div>
  ), document.body);
}

/* ════════════════════════════════════════
   ODOO MODAL
════════════════════════════════════════ */
function OdooModal({ order, orderId, headers, onClose }) {
  const [withInvoice, setWithInvoice] = useState(false);
  const [price, setPrice] = useState("");
  const [taxMode, setTaxMode] = useState("logistik"); // "logistik" | "no_tax"
  const [priceIncludesTax, setPriceIncludesTax] = useState(false);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null); // { message, odoo_url }
  const [err, setErr] = useState("");

  const priceNum = parseInt((price || "").replace(/[^0-9]/g, ""), 10) || 0;
  const priceFmt = priceNum ? priceNum.toLocaleString("id-ID") : "";

  const doSync = async () => {
    setLoading(true); setErr("");
    try {
      const r = await axios.post(
        `${API}/admin/orders/${orderId}/odoo-sync`,
        {
          with_invoice: withInvoice,
          price: priceNum,
          tax_mode: taxMode,
          price_includes_tax: taxMode === "logistik" ? priceIncludesTax : false,
        },
        { headers }
      );
      setResult(r.data);
    } catch (e) {
      setErr("Error: " + (e?.response?.data?.detail || "gagal"));
    } finally { setLoading(false); }
  };

  const openOdoo = () => {
    if (result?.odoo_url) window.open(result.odoo_url, "_blank", "noopener");
    onClose();
  };

  const label = order
    ? `${order.order_id} - ${order.customer_nama || "—"}`
    : orderId;

  return (
    <div className="adm-modal-bg" onClick={!loading ? onClose : undefined} data-testid="adm-odoo-modal">
      <div className="adm-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 460 }}>
        <div className="adm-modal-head">
          <div>
            <div className="adm-modal-title">Kirim ke Odoo</div>
            <div className="adm-modal-sub">{label}</div>
          </div>
          <button className="adm-modal-close" onClick={onClose} aria-label="Tutup" disabled={loading}><IcoX /></button>
        </div>
        <div className="adm-modal-body">
          {!result ? (
            <>
              {order && (
                <div className="adm-modal-info" style={{ marginBottom:14 }}>
                  <strong>{order.vehicle_type || "Kendaraan"}</strong> · {order.asal_kota || "—"} &rarr; {order.tujuan_kota || "—"}
                  {order.nopol ? <span className="adm-mute"> · {order.nopol}</span> : null}
                </div>
              )}
              <label style={{ display:"block", marginBottom:14 }}>
                <span style={{ display:"block", fontSize:12, color:"var(--text-3)", marginBottom:5, fontWeight:700 }}>Harga Jual (Rp)</span>
                <input
                  type="text"
                  inputMode="numeric"
                  className="adm-input"
                  value={priceFmt}
                  onChange={(e) => setPrice(e.target.value)}
                  placeholder="contoh: 30.380.000"
                  data-testid="adm-odoo-price"
                />
                <span style={{ display:"block", fontSize:11, color:"var(--text-3)", marginTop:4 }}>
                  Harga yang disepakati pelanggan. Kosongkan kalau mau isi manual di Odoo.
                </span>
              </label>
              <div style={{ marginBottom:14 }}>
                <span style={{ display:"block", fontSize:12, color:"var(--text-3)", marginBottom:5, fontWeight:700 }}>Pajak</span>
                <div style={{ display:"flex", flexDirection:"column", gap:8 }}>
                  <label style={{ display:"flex", alignItems:"center", gap:10, cursor:"pointer" }}>
                    <input
                      type="radio"
                      name="odoo-tax-mode"
                      checked={taxMode === "logistik"}
                      onChange={() => setTaxMode("logistik")}
                      style={{ accentColor:"#7c3aed", width:16, height:16 }}
                      data-testid="adm-odoo-tax-logistik"
                    />
                    <span>PPn Logistik (1.1%)</span>
                  </label>
                  <label style={{ display:"flex", alignItems:"center", gap:10, cursor:"pointer" }}>
                    <input
                      type="radio"
                      name="odoo-tax-mode"
                      checked={taxMode === "no_tax"}
                      onChange={() => setTaxMode("no_tax")}
                      style={{ accentColor:"#7c3aed", width:16, height:16 }}
                      data-testid="adm-odoo-tax-none"
                    />
                    <span>Tanpa Pajak — pengiriman fretail</span>
                  </label>
                </div>
                {taxMode === "logistik" && (
                  <label style={{ display:"flex", alignItems:"center", gap:10, marginTop:8, cursor:"pointer" }}>
                    <input
                      type="checkbox"
                      checked={priceIncludesTax}
                      onChange={(e) => setPriceIncludesTax(e.target.checked)}
                      style={{ accentColor:"#7c3aed", width:16, height:16 }}
                      data-testid="adm-odoo-price-incl-tax"
                    />
                    <span>Harga di atas sudah termasuk PPN</span>
                  </label>
                )}
              </div>
              <label style={{ display:"flex", alignItems:"center", gap:10, marginBottom:12, cursor:"pointer" }}>
                <input type="checkbox" checked={true} readOnly style={{ accentColor:"#7c3aed", width:16, height:16 }} />
                <span>Sales Order — PO jadi SO di Odoo</span>
              </label>
              <label style={{ display:"flex", alignItems:"center", gap:10, cursor:"pointer" }}>
                <input type="checkbox" checked={withInvoice} onChange={(e) => setWithInvoice(e.target.checked)} style={{ accentColor:"#7c3aed", width:16, height:16 }} />
                <span>Customer Invoice — Tagihan ke pelanggan</span>
              </label>
              {err && <div style={{ marginTop:12, color:"#ef4444", fontSize:13 }}>{err}</div>}
            </>
          ) : (
            <>
              <div style={{ color:"#22c55e", fontWeight:700, fontSize:14, marginBottom:8 }}>
                ✓ {result.message}
              </div>
              {result.steps?.map((s, i) => (
                <div key={i} style={{ fontSize:12, color:"var(--text-3)", marginBottom:4 }}>• {s}</div>
              ))}
            </>
          )}
        </div>
        <div className="adm-modal-foot">
          {!result ? (
            <>
              <button className="adm-btn adm-btn-ghost" onClick={onClose} disabled={loading}>Batal</button>
              <button className="adm-btn adm-btn-purple" onClick={doSync} disabled={loading}>
                {loading ? "Mengirim..." : "Kirim Sekarang"}
              </button>
            </>
          ) : (
            <>
              <button className="adm-btn adm-btn-ghost" onClick={onClose}>Tutup</button>
              {result.odoo_url && (
                <button className="adm-btn adm-btn-purple" onClick={openOdoo}>
                  Selesai — Buka di Odoo
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/* ════════════════════════════════════════
   DRIVER AUTOCOMPLETE
════════════════════════════════════════ */
/* Input teks yang "tahan re-render": simpan local state supaya autosave / hydrate
   tidak pernah nge-reset ketikan saat field sedang difokus. Tetap sinkron dari luar
   (mis. auto-fill No. HP dari master) ketika TIDAK sedang diketik. */
function SmartText({ value, onChange, style, placeholder, testid, upper }) {
  const [local, setLocal] = useState(value == null ? "" : String(value));
  const focusedRef = useRef(false);
  useEffect(() => {
    const v = value == null ? "" : String(value);
    if (!focusedRef.current && v !== local) setLocal(v);
    // eslint-disable-next-line
  }, [value]);
  return (
    <input
      style={style} placeholder={placeholder} data-testid={testid} value={local}
      onFocus={() => { focusedRef.current = true; }}
      onBlur={() => { focusedRef.current = false; }}
      onChange={(e) => { const v = upper ? e.target.value.toUpperCase() : e.target.value; setLocal(v); onChange(v); }}
    />
  );
}

function DriverAutocomplete({ value, hp, onChange, onSelect, headers }) {
  const [q, setQ] = useState(value == null ? "" : String(value));
  const [results, setResults] = useState([]);
  const [open, setOpen] = useState(false);
  const [timer, setTimer] = useState(null);
  const focusedRef = useRef(false);
  // Sinkron nilai dari luar (hydrate/reopen/autosave) saat input TIDAK sedang
  // diketik — biar nama Kepala Rombongan/Driver muncul lagi setelah modal
  // dibuka ulang. (Bug: sebelumnya q cuma di-set sekali saat mount → nama
  // hilang saat reopen walau tersimpan di DB.)
  useEffect(() => {
    const v = value == null ? "" : String(value);
    if (!focusedRef.current && v !== q) setQ(v);
    // eslint-disable-next-line
  }, [value]);

  const search = (val) => {
    setQ(val);
    onChange(val, hp);
    if (timer) clearTimeout(timer);
    if (!val.trim()) { setResults([]); setOpen(false); return; }
    const t = setTimeout(async () => {
      try {
        const r = await axios.get(`${API}/admin/drivers`, { params: { q: val }, headers });
        setResults(r.data.items || []);
        setOpen(true);
      } catch { setResults([]); }
    }, 300);
    setTimer(t);
  };

  const pick = (drv) => {
    setQ(drv.nama);
    setResults([]);
    setOpen(false);
    onSelect(drv.nama, drv.no_hp || "", drv.driver_id || drv.id || null);
  };

  const IL2 = { background: "#0d1117", border: "1px solid #30363d", borderRadius: 5, padding: "5px 8px", color: "#e6edf3", fontSize: 11, outline: "none", width: "100%" };
  return (
    <div style={{ position: "relative" }}>
      <input
        style={IL2}
        value={q}
        onFocus={() => { focusedRef.current = true; }}
        onChange={e => search(e.target.value)}
        onBlur={() => { focusedRef.current = false; setTimeout(() => setOpen(false), 200); }}
        placeholder="Cari nama driver..."
      />
      {hp && <div style={{ fontSize: 10, color: "#60a5fa", marginTop: 3 }}>HP: {hp}</div>}
      {open && results.length > 0 && (
        <div style={{ position: "absolute", top: "100%", left: 0, right: 0, background: "#161b22", border: "1px solid #30363d", borderRadius: 5, zIndex: 100, maxHeight: 160, overflowY: "auto" }}>
          {results.map(drv => (
            <div
              key={drv.driver_id}
              onMouseDown={() => pick(drv)}
              style={{ padding: "6px 10px", cursor: "pointer", fontSize: 11, borderBottom: "1px solid #21262d" }}
            >
              <span style={{ color: "#e6edf3" }}>{drv.nama}</span>
              {drv.no_hp && <span style={{ color: "#8b949e", marginLeft: 8 }}>{drv.no_hp}</span>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const LEG_TIPE = ["Self Drive", "Kapal RoRo", "Kapal Kontainer", "Car Carrier", "Towing", "Self Loader", "Lainnya"];
const LEG_STATUS = ["Menunggu", "Berlangsung", "Selesai"];
const TIPE_ICON = { "Self Drive": "🚗", "Kapal RoRo": "🚢", "Kapal Kontainer": "🚢", "Car Carrier": "🚛", "Towing": "🔗", "Self Loader": "🏗", "Lainnya": "📦" };

const DETAIL_TABS = [
  { key: "rute", label: "Rute Leg", icon: "🧭" },
  { key: "petugas", label: "Petugas", icon: "👷" },
  { key: "foto", label: "Foto", icon: "📸" },
  { key: "checkpoint", label: "Checkpoint", icon: "📍" },
  { key: "dokumen", label: "Dokumen", icon: "📄" },
  { key: "ringkasan", label: "Ringkasan", icon: "📊" },
];

// Status link tugas petugas (Fase 2) — warna + label
const TASK_STATUS_META = {
  belum_dibuka:  { t: "Belum Dibuka",  c: "#8b949e", bg: "#1c2128" },
  sudah_dibuka:  { t: "Sudah Dibuka",  c: "#60a5fa", bg: "#0d2340" },
  dikerjakan:    { t: "Sedang Dikerjakan", c: "#EF9F27", bg: "#2d2410" },
  menunggu:      { t: "Menunggu Kelengkapan", c: "#e6b450", bg: "#2a2410" },
  selesai:       { t: "Selesai",       c: "#3fb950", bg: "#0d2a10" },
  kedaluwarsa:   { t: "Kedaluwarsa",   c: "#f85149", bg: "#2d1214" },
  dinonaktifkan: { t: "Dinonaktifkan", c: "#f85149", bg: "#2d1214" },
};

const LEG_STATUS_COLOR = {
  "Menunggu":    { bg: "#2d2410", color: "#EF9F27", border: "#7a5c14" },
  "Berlangsung": { bg: "#0d2340", color: "#60a5fa", border: "#1f6feb" },
  "Selesai":     { bg: "#0d2a10", color: "#3fb950", border: "#238636" },
};

const ICON_BTN = { background: "none", border: "1px solid #30363d", color: "#8b949e", borderRadius: 5, padding: "3px 7px", cursor: "pointer", fontSize: 11 };
const MINI_LABEL = { fontSize: 10, color: "#8b949e", fontWeight: 600, display: "block" };
const MINI_INPUT = { background: "#0d1117", border: "1px solid #30363d", borderRadius: 6, padding: "6px 9px", color: "#e6edf3", fontSize: 12, outline: "none", width: "100%", marginTop: 3, boxSizing: "border-box", fontFamily: "inherit" };
const SOLID_BTN_BLUE = { padding: "8px", borderRadius: 7, border: "none", background: "#1f6feb", color: "#fff", cursor: "pointer", fontSize: 11, fontWeight: 700 };
const GHOST_BTN_BLUE = { padding: "8px", borderRadius: 7, border: "1px solid #1f6feb", background: "transparent", color: "#60a5fa", cursor: "pointer", fontSize: 11, fontWeight: 700 };

function resolveTripUrl(url) {
  if (!url) return "";
  if (/^https?:\/\//.test(url)) {
    // Bukti/dokumen Supabase kadang ke-serve dgn mime salah -> blank.
    // Lewatkan proxy backend biar Content-Type dipaksa benar & tampil inline.
    if (url.includes("/storage/v1/object/public/")) return `${API}/media?u=${encodeURIComponent(url)}`;
    return url;
  }
  return `${BACKEND_URL}${url}`;
}

// Normalize nomor HP Indonesia untuk wa.me: 08xx/+62xx/62xx/8xx → 628xxxx.
function waNormalizeId(raw) {
  let d = String(raw == null ? "" : raw).replace(/[^0-9]/g, "");
  if (!d) return "";
  if (d.startsWith("0")) d = "62" + d.slice(1);          // 08xxxx → 628xxxx
  else if (d.startsWith("62")) { /* sudah benar */ }      // (+)62xxxx → 62xxxx
  else if (d.startsWith("8")) d = "62" + d;               // 8xxxx → 628xxxx
  return d;
}

function fmtTs(s) {
  if (!s) return "—";
  try {
    const d = new Date(s);
    return d.toLocaleString("id-ID", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) + " WIB";
  } catch { return "—"; }
}

function Checklist({ items }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 5, margin: "10px 0" }}>
      {items.map((it, i) => (
        <div key={i} style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 11, color: it.done ? "#3fb950" : "#8b949e" }}>
          <span style={{ width: 15, height: 15, borderRadius: "50%", background: it.done ? "#0d2a10" : "#0d1117", border: `1px solid ${it.done ? "#238636" : "#30363d"}`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 9, flexShrink: 0 }}>{it.done ? "✓" : ""}</span>
          {it.label}
        </div>
      ))}
    </div>
  );
}

function TabSkeleton() {
  return <div style={{ textAlign: "center", padding: 40, color: "#8b949e", fontSize: 12 }}>Memuat data...</div>;
}
function TabEmpty({ text }) {
  return <div style={{ textAlign: "center", padding: 40, color: "#484f58", fontSize: 12 }}>{text}</div>;
}

/* ════════════════════════════════════════
   TRIP 360 — pusat kontrol satu pengiriman
   Semua data 1 trip dalam 1 halaman: header ringkas + 6 tab
   (Overview / Route Leg / Keuangan / Dokumen / Aktivitas / Tracking).
   Baca dari GET /public/trips/{id} (endpoint yang sama dipakai tracking
   customer) + object order yang udah ada -- TANPA endpoint/back-end baru.
   Aksi cetak (Surat Jalan/Invoice) & edit leg dilempar via callback ke
   OrderCard yang udah punya fungsinya, biar nggak duplikasi.
════════════════════════════════════════ */
const T360_ICONS = {
  overview:  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/></svg>,
  routeleg:  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="5" cy="19" r="2.2"/><circle cx="19" cy="5" r="2.2"/><path d="M5 16.8V13a4 4 0 0 1 4-4h1a4 4 0 0 0 4-4V7.2"/></svg>,
  keuangan:  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 2v20M17 5.5c0-1.9-2.2-3.5-5-3.5s-5 1.6-5 3.5S9.2 9 12 9s5 1.6 5 3.5-2.2 3.5-5 3.5-5-1.6-5-3.5"/></svg>,
  dokumen:   <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M6 2h9l5 5v13a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z"/><path d="M14 2v5h5M8 13h8M8 17h5"/></svg>,
  aktivitas: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/></svg>,
  tracking:  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.4"/></svg>,
  camera:    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M4 7h3l2-2h6l2 2h3v13H4z"/><circle cx="12" cy="13.5" r="3.5"/></svg>,
  pin:       <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 21s-6-5.4-6-9.6A6 6 0 0 1 12 5a6 6 0 0 1 6 6.4C18 15.6 12 21 12 21z"/><circle cx="12" cy="11" r="2"/></svg>,
  pinplus:   <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z"/><path d="M12 8v4M10 10h4"/></svg>,
  doc:       <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4M9 13h6M9 17h4"/></svg>,
  upload:    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 16V4M8 8l4-4 4 4M5 20h14"/></svg>,
  bill:      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18"/></svg>,
  wallet:    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 2v20M17 5.5c0-1.9-2.2-3.5-5-3.5s-5 1.6-5 3.5S9.2 9 12 9s5 1.6 5 3.5-2.2 3.5-5 3.5-5-1.6-5-3.5"/></svg>,
  clock:     <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>,
  bell:      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0"/></svg>,
  warn:      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 2 1 21h22z"/><path d="M12 9v5M12 17.5v.01"/></svg>,
  check:     <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9"/><path d="m8.5 12 2.2 2.2 4.8-4.8"/></svg>,
  user:      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="8" r="3.5"/><path d="M4.5 20c0-3.6 3.4-6 7.5-6s7.5 2.4 7.5 6"/></svg>,
  truck:     <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="1" y="6" width="13" height="10" rx="1"/><path d="M14 9h3.5L21 12.5V16h-7"/><circle cx="5" cy="18" r="1.8"/><circle cx="17" cy="18" r="1.8"/></svg>,
};

const T360_TIPE_ICON = { "Self Drive": "🚗", "Kapal RoRo": "⚓", "Kapal RO-RO": "⚓", "Container": "📦", "Car Carrier": "🚚", "Towing": "🛻" };

// stage album yang paling relevan buat tiap leg (buat upload checkpoint & hitung foto)
function t360StageForLeg(l) {
  const t = (l?.tipe || "").toLowerCase();
  if (t.startsWith("kapal")) return "kapal";
  return "asal";
}

function T360_Empty({ text, sub, actionLabel, onAction }) {
  return (
    <div className="t360-empty">
      <div style={{ display: "flex", justifyContent: "center" }}>{T360_ICONS.doc}</div>
      <div className="t360-empty-t">{text}</div>
      {sub && <div className="t360-empty-s">{sub}</div>}
      {actionLabel && onAction && (
        <div style={{ display: "flex", justifyContent: "center", marginTop: 14 }}>
          <button className="adm-btn adm-btn-sm adm-btn-blue" onClick={onAction} data-testid="t360-empty-action">{actionLabel}</button>
        </div>
      )}
    </div>
  );
}

// Kirim 1 pengingat sopan ke driver / petugas lewat WA otomatis. Kalau WA otomatis mati / nomor belum ada:
// pesan disalin (dan WhatsApp dibuka bila nomor ada). Dipakai panel langkah progres & tombol "Ingatkan Driver".
async function t360KirimPengingat(order, butir, headers, flash) {
  try {
    const { data } = await axios.post(`${API}/admin/driver-wa/ingatkan`, { order_id: order.order_id, butir }, { headers });
    const nm = data.driver_nama || "driver";
    if (data.status === "terkirim") flash(`Pengingat lembut terkirim ke ${nm}.`);
    else if (data.status === "sudah") flash(`Pengingat yang sama baru saja dikirim ke ${nm}. Tunggu 30 menit.`);
    else {
      try { await navigator.clipboard.writeText(data.text || ""); } catch {}
      if (data.status === "tanpa_nomor") flash(`Nomor WA ${nm} belum tersimpan. Pesan disalin, isi nomornya di data driver.`);
      else { flash("WA otomatis belum aktif. Pesan disalin / dibuka di WhatsApp."); if (data.wa_link) window.open(data.wa_link, "_blank"); }
    }
  } catch (e) { flash(e.response?.data?.detail || "Gagal mengirim pengingat"); }
}

// Hal yang paling perlu diingatkan sekarang, dipilih otomatis dari tahap trip. "" = tidak ada.
function t360AutoButir(order, legs, progDone, docReady) {
  if (order.status === "CANCELLED") return "";
  if (!progDone.driver) return "";                       // belum ada driver: tidak ada yang bisa diingatkan
  if (!progDone.berangkat) return "Unit belum berangkat dari lokasi asal.";
  const kapal = legs.find((l) => (l.tipe || "").startsWith("Kapal") && l.status !== "Selesai");
  if (kapal) return `Kapal ${kapal.kapal || ""} belum selesai. Minta kabar posisi / ETA.`.replace("  ", " ");
  if (order.status !== "DELIVERED") return "Unit belum sampai tujuan.";
  if (!docReady.bastk) return "BASTK belum diunggah.";
  if (!docReady.resi) return "Foto resi pengiriman belum diunggah.";
  return "";
}

/* ── Panel langkah progres: klik Baru / Driver / Berangkat / Kapal / Sampai / Dokumen ──
   Menampilkan apa yang SUDAH terjadi, yang MASIH PERLU DIUBER (dengan pesan WA siap kirim),
   dan 3 aktivitas terakhir. Hanya membaca data trip yang sudah ada. */
function T360StepDetail({ stepKey, order, legs, checkpoints, detail, docReady, progDone, holder, activeLeg, flash, headers, onGo, onEditLegs, onClose }) {
  const [sending, setSending] = useState(-1);
  const step = PROGRESS_STEPS.find((s) => s.key === stepKey) || PROGRESS_STEPS[0];
  const cancelled = order.status === "CANCELLED";
  const done = !!progDone[stepKey] && !cancelled;
  const idx = PROGRESS_STEPS.findIndex((s) => s.key === stepKey);
  const prevDone = idx === 0 || !!progDone[PROGRESS_STEPS[idx - 1].key];
  const status = cancelled ? "Dibatalkan" : done ? "Selesai" : prevDone ? "Sedang berjalan" : "Belum mulai";
  const stColor = cancelled ? "#8b949e" : done ? "#3fb950" : prevDone ? "#EF9F27" : "#8b949e";
  const fmtT = (v) => { try { return v ? new Date(v).toLocaleString("id-ID", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : ""; } catch { return ""; } };
  const kapalLegs = legs.filter((l) => (l.tipe || "").startsWith("Kapal"));
  const lastCp = [...(checkpoints || [])].reverse()[0];
  const unit = [order.vehicle_type || order.isi_kiriman, order.nopol].filter(Boolean).join(" ") || "unit";
  const did = [];      // yang sudah terjadi
  const todo = [];     // yang perlu diuber: { t, who }
  if (stepKey === "baru") {
    did.push(`Pesanan ${order.order_id} dibuat${order.created_at ? " " + fmtT(order.created_at) : ""} untuk ${order.customer_nama || "pelanggan"}.`);
  } else if (stepKey === "driver") {
    if (progDone.driver) did.push(`Pemegang unit: ${holder}${order.koordinator_nama ? " · koordinator " + order.koordinator_nama : ""}.`);
    else todo.push({ t: "Driver / petugas belum ditugaskan.", who: order.koordinator_nama || "koordinator", fix: "Kelola Leg" });
    if (!legs.length) todo.push({ t: "Rute (leg) belum disusun.", who: order.koordinator_nama || "koordinator", fix: "Kelola Leg" });
  } else if (stepKey === "berangkat") {
    legs.slice(0, 1).forEach((l) => did.push(`Leg 1 ${l.tipe || ""}: ${l.status || "Menunggu"}${l.driver ? " · " + l.driver : ""}.`));
    if (!progDone.berangkat) todo.push({ t: "Unit belum berangkat dari lokasi asal.", who: legs[0]?.driver || holder, fix: "" });
  } else if (stepKey === "kapal") {
    if (!kapalLegs.length) did.push("Pengiriman ini tidak memakai leg kapal.");
    kapalLegs.forEach((l, i) => {
      const nama = [l.kapal, l.tipe].filter(Boolean).join(" · ") || `Leg kapal ${i + 1}`;
      if (l.status === "Selesai") did.push(`${nama}: selesai.`);
      else { did.push(`${nama}: ${l.status || "Menunggu"}.`); todo.push({ t: `Kapal ${l.kapal || ""} belum selesai. Minta kabar posisi / ETA.`.replace("  ", " "), who: l.driver || l.kapal || "petugas kapal", fix: "" }); }
    });
  } else if (stepKey === "sampai") {
    if (order.status === "DELIVERED") did.push("Unit sudah diserahterimakan (status Selesai).");
    else todo.push({ t: "Unit belum sampai tujuan.", who: activeLeg?.driver || holder, fix: "" });
  } else if (stepKey === "dokumen") {
    if (docReady.bastk) did.push("BASTK sudah diunggah.");
    if (docReady.resi) did.push("Foto resi sudah diunggah.");
    if (!docReady.bastk) todo.push({ t: "BASTK belum diunggah.", who: holder, fix: "Dokumen" });
    if (!docReady.resi) todo.push({ t: "Foto resi pengiriman belum diunggah.", who: holder, fix: "Dokumen" });
  }
  if (!cancelled && !done && !todo.length && prevDone === false) todo.push({ t: `Langkah sebelumnya belum selesai, ${step.label} belum bisa jalan.`, who: holder, fix: "" });
  const recent = buildTrip360Activity(order, detail, checkpoints).slice(0, 3);
  const pesan = (it) => `Halo ${it.who}, mohon update untuk ${unit} (${order.order_id}${order.customer_nama ? " · " + order.customer_nama : ""}): ${it.t} Terima kasih.`;
  const salin = async (it) => {
    const txt = pesan(it);
    try { await navigator.clipboard.writeText(txt); flash("Pesan WhatsApp disalin. Tinggal tempel."); }
    catch { window.prompt("Salin pesan ini:", txt); }
  };
  // Kirim pengingat sopan lewat WA otomatis; kalau WA otomatis mati / nomor belum ada, pesan disalin (atau dibuka di WhatsApp).
  const kirim = async (it, i) => {
    setSending(i);
    await t360KirimPengingat(order, it.t, headers, flash);
    setSending(-1);
  };
  const box = { background: "var(--panel, #11161f)", border: "1px solid var(--border, #30363d)", borderRadius: 10, padding: "10px 12px", margin: "8px 0" };
  return (
    <div style={{ ...box, marginTop: 10 }} data-testid="t360-stepdetail">
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <b style={{ fontSize: 14 }}>{step.label}</b>
        <span style={{ fontSize: 11, fontWeight: 800, color: stColor, border: `1px solid ${stColor}`, borderRadius: 999, padding: "1px 8px" }}>{status}</span>
        <span style={{ flex: 1 }} />
        <button className="adm-btn adm-btn-sm" onClick={onClose} aria-label="Tutup panel">✕</button>
      </div>
      {did.length > 0 && (
        <div style={{ marginTop: 8 }}>
          <div style={{ fontSize: 10.5, fontWeight: 800, textTransform: "uppercase", opacity: 0.6 }}>Sudah dilakukan</div>
          {did.map((t, i) => <div key={i} style={{ fontSize: 13, padding: "2px 0" }}>✓ {t}</div>)}
        </div>
      )}
      {todo.length > 0 && (
        <div style={{ marginTop: 8 }}>
          <div style={{ fontSize: 10.5, fontWeight: 800, textTransform: "uppercase", color: "#EF9F27" }}>Perlu diuber</div>
          {todo.map((it, i) => (
            <div key={i} style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", padding: "4px 0", fontSize: 13 }}>
              <span style={{ flex: 1, minWidth: 180 }}>⚠ {it.t} <span style={{ opacity: 0.65 }}>({it.who})</span></span>
              {it.fix !== "Kelola Leg" ? <button className="adm-btn adm-btn-sm adm-btn-blue" disabled={sending === i} onClick={() => kirim(it, i)} data-testid="t360-step-ingatkan">{sending === i ? "Mengirim…" : "📨 Kirim pengingat"}</button> : null}
              <button className="adm-btn adm-btn-sm adm-btn-gold" onClick={() => salin(it)} data-testid="t360-step-wa">📋 Salin pesan WA</button>
              {it.fix === "Kelola Leg" ? <button className="adm-btn adm-btn-sm" onClick={onEditLegs}>Kelola Leg</button> : null}
              {it.fix === "Dokumen" ? <button className="adm-btn adm-btn-sm" onClick={() => onGo("dokumen")}>Ke Dokumen</button> : null}
            </div>
          ))}
        </div>
      )}
      {lastCp && (
        <div style={{ marginTop: 8, fontSize: 12.5 }}>
          <span style={{ fontSize: 10.5, fontWeight: 800, textTransform: "uppercase", opacity: 0.6 }}>Posisi terakhir </span>
          {fmtT(lastCp.ts || lastCp.timestamp || lastCp.created_at)}{lastCp.catatan ? ` · ${lastCp.catatan}` : lastCp.status ? ` · ${lastCp.status}` : ""}
          {lastCp.lat != null && lastCp.lng != null ? <> · <a href={`https://www.google.com/maps?q=${lastCp.lat},${lastCp.lng}`} target="_blank" rel="noreferrer">📍 Peta</a></> : null}
        </div>
      )}
      {recent.length > 0 && (
        <div style={{ marginTop: 8 }}>
          <div style={{ fontSize: 10.5, fontWeight: 800, textTransform: "uppercase", opacity: 0.6 }}>Aktivitas terakhir</div>
          {recent.map((e, i) => <div key={i} style={{ fontSize: 12.5, padding: "2px 0" }}>{e.ic} {e.text} <span style={{ opacity: 0.6 }}>· {fmtT(e.ts)}</span></div>)}
          <button className="adm-btn adm-btn-sm" style={{ marginTop: 4 }} onClick={() => onGo("aktivitas")}>Lihat semua aktivitas</button>
        </div>
      )}
    </div>
  );
}

/* ── Checkpoint harian MANUAL: admin mengunggah foto yang dikirim driver lewat WhatsApp (untuk KPI) ── */
function CheckpointManualModal({ order, checkpoints, headers, onClose, onDone, flash }) {
  const wibHariIni = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
  const [foto, setFoto] = useState(null);
  const [tanggal, setTanggal] = useState(wibHariIni());
  const [alamat, setAlamat] = useState("");
  const [ket, setKet] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const manual = (checkpoints || []).filter((c) => c.manual);
  const ada = new Set((checkpoints || []).map((c) => c.date));
  const simpan = async () => {
    setErr("");
    if (!foto) { setErr("Pilih foto dulu."); return; }
    if (ada.has(tanggal)) { setErr(`Checkpoint tanggal ${tanggal} sudah ada.`); return; }
    const fd = new FormData();
    fd.append("foto", foto); fd.append("tanggal", tanggal); fd.append("alamat", alamat); fd.append("keterangan", ket);
    setBusy(true);
    try {
      await axios.post(`${API}/admin/trips/${order.trip_id}/checkpoint-manual`, fd, { headers: { ...headers, "Content-Type": "multipart/form-data" } });
      flash(`Checkpoint ${tanggal} tersimpan (manual)`);
      onDone();
      onClose();
    } catch (e) { setErr(e.response?.data?.detail || "Gagal menyimpan"); }
    setBusy(false);
  };
  const hapus = async (c) => {
    if (!window.confirm(`Hapus checkpoint manual tanggal ${c.date}?`)) return;
    try {
      await axios.delete(`${API}/admin/trips/${order.trip_id}/checkpoint-manual/${c.id}`, { headers });
      flash("Checkpoint manual dihapus");
      onDone();
    } catch (e) { setErr(e.response?.data?.detail || "Gagal menghapus"); }
  };
  const inp = { width: "100%", boxSizing: "border-box", padding: "9px 10px", borderRadius: 8, border: "1px solid var(--border, #30363d)", background: "var(--panel, #0d1117)", color: "inherit", fontSize: 13 };
  return createPortal((
    <div className="adm-vars"><div className="adm-modal-bg" onClick={onClose} data-testid="adm-cpm-modal">
      <div className="adm-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 480 }}>
        <div className="adm-modal-head">
          <div>
            <div className="adm-modal-title">📍 Checkpoint Manual</div>
            <div className="adm-modal-sub">Foto dari driver (WhatsApp) diunggah atas nama driver. Ditandai "manual" dan bisa ditinjau Pemilik.</div>
          </div>
          <button className="adm-modal-close" onClick={onClose} aria-label="Tutup">✕</button>
        </div>
        <div className="adm-modal-body">
          {err ? <div style={{ color: "#f85149", fontSize: 13, marginBottom: 10 }}>{err}</div> : null}
          <label style={{ fontSize: 11.5, fontWeight: 700, opacity: 0.7 }}>FOTO CHECKPOINT</label>
          <input type="file" accept="image/*" onChange={(e) => setFoto(e.target.files && e.target.files[0])} style={{ ...inp, marginBottom: 10 }} data-testid="cpm-foto" />
          <label style={{ fontSize: 11.5, fontWeight: 700, opacity: 0.7 }}>TANGGAL FOTO (sesuai tulisan Timemark)</label>
          <input type="date" value={tanggal} max={wibHariIni()} onChange={(e) => setTanggal(e.target.value)} style={{ ...inp, marginBottom: 10 }} data-testid="cpm-tanggal" />
          <label style={{ fontSize: 11.5, fontWeight: 700, opacity: 0.7 }}>LOKASI (opsional)</label>
          <input value={alamat} onChange={(e) => setAlamat(e.target.value)} placeholder="mis. Tol Cipali KM 100" style={{ ...inp, marginBottom: 10 }} />
          <label style={{ fontSize: 11.5, fontWeight: 700, opacity: 0.7 }}>CATATAN (opsional)</label>
          <input value={ket} onChange={(e) => setKet(e.target.value)} placeholder="mis. istirahat malam di Semarang" style={{ ...inp, marginBottom: 12 }} />
          {manual.length > 0 && (
            <div style={{ borderTop: "1px solid var(--border, #30363d)", paddingTop: 10, marginTop: 4 }}>
              <div style={{ fontSize: 11.5, fontWeight: 800, opacity: 0.7, marginBottom: 6 }}>CHECKPOINT MANUAL YANG SUDAH ADA</div>
              {manual.map((c) => (
                <div key={c.id} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, padding: "3px 0" }}>
                  <span style={{ flex: 1 }}>{c.date}{c.alamat ? ` · ${c.alamat}` : ""}</span>
                  <button className="adm-btn adm-btn-sm" onClick={() => hapus(c)}>Hapus</button>
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="adm-modal-foot">
          <button className="adm-btn adm-btn-ghost" onClick={onClose}>Batal</button>
          <button className="adm-btn adm-btn-gold" disabled={busy} onClick={simpan} data-testid="cpm-simpan">{busy ? "Menyimpan…" : "Simpan checkpoint"}</button>
        </div>
      </div>
    </div></div>
  ), document.body);
}

function Trip360Modal({ order, headers, onClose, onEditLegs, onPrintSuratJalan, onOpenInvoice }) {
  const [cpManual, setCpManual] = useState(false);   // modal checkpoint manual
  const [detail, setDetail] = useState(null);
  const [phase, setPhase] = useState("loading"); // loading | ready | error
  const [tab, setTab] = useState("overview");
  const [lightbox, setLightbox] = useState(null);
  const [toast, setToast] = useState("");
  const [busy, setBusy] = useState(false);
  const [finance, setFinance] = useState(null); // ringkasan keuangan trip (Sprint Finance 1)
  const [stepOpen, setStepOpen] = useState(null);   // langkah progres yang lagi dibuka (klik titik Baru…Dokumen)
  const cpInputRef = useRef(null);
  const docInputRef = useRef(null);

  const flash = useCallback((msg) => {
    setToast(msg);
    window.clearTimeout(flash._t);
    flash._t = window.setTimeout(() => setToast(""), 2600);
  }, []);

  const fetchDetail = useCallback(() => {
    if (!order?.trip_id) { setPhase("error"); return; }
    setPhase((p) => (p === "ready" ? p : "loading"));
    axios.get(`${API}/public/trips/${order.trip_id}`)
      .then((r) => { setDetail(r.data); setPhase("ready"); })
      .catch(() => setPhase((p) => (p === "ready" ? p : "error")));
  }, [order?.trip_id]);

  useEffect(() => { let alive = true; if (alive) fetchDetail(); return () => { alive = false; }; }, [fetchDetail]);

  // Keuangan trip — satu sumber, dipakai Overview & tab Keuangan bareng.
  const fetchFinance = useCallback(() => {
    if (!order?.trip_id) return;
    axios.get(`${API}/admin/trips/${order.trip_id}/finance`, { headers })
      .then((r) => setFinance(r.data))
      .catch(() => { /* diam — tab Keuangan tetap punya fallback */ });
  }, [order?.trip_id, headers]);

  useEffect(() => { fetchFinance(); }, [fetchFinance]);

  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const legs = useMemo(() => {
    if (Array.isArray(detail?.legs) && detail.legs.length) return detail.legs;
    if (Array.isArray(order?.legs) && order.legs.length) return order.legs;
    return [];
  }, [detail, order]);

  const album = detail?.album || {};
  const albumCount = (album.asal?.length || 0) + (album.kapal?.length || 0) + (album.tujuan?.length || 0) + (album.dokumen?.length || 0);
  const checkpoints = detail?.daily_checkpoints || [];
  const bastk = detail?.handover?.bastk || [];
  const resi = detail?.handover?.resi;
  const docReady = { bastk: bastk.length > 0, resi: !!resi?.url };
  const docCount = bastk.length + (resi?.url ? 1 : 0);

  const { done: progDone, currentIdx } = computeProgress({ ...order, legs });
  const activeLeg = legs.find((l) => l.status && l.status !== "Menunggu" && l.status !== "Selesai") || legs.find((l) => l.status !== "Selesai") || null;
  const activeLegIdx = activeLeg ? legs.indexOf(activeLeg) : -1;
  const holder = activeLeg?.driver || order.nama_driver || order.driver_id || "Belum di-assign";
  const holderRole = activeLeg ? (t360StageForLeg(activeLeg) === "kapal" ? "Petugas Kapal" : "Driver Darat") : "";
  const supplierAktif = activeLeg?.kapal || legs.map((l) => l.kapal).filter(Boolean)[0] || "—";
  const doneLegs = legs.filter((l) => l.status === "Selesai").length;

  const statusMeta = {
    NEW:        { txt: "Baru", cls: "info" },
    DISPATCHED: { txt: "Dispatched", cls: "info" },
    ON_TRIP:    { txt: "On Trip", cls: "ontrip" },
    DELIVERED:  { txt: "Selesai", cls: "ok" },
    CANCELLED:  { txt: "Batal", cls: "wait" },
  }[order.status] || { txt: order.status || "—", cls: "wait" };

  const TABS = [
    { key: "overview", label: "Overview", icon: "overview" },
    { key: "routeleg", label: "Route Leg", icon: "routeleg", count: legs.length || undefined },
    { key: "keuangan", label: "Keuangan", icon: "keuangan" },
    { key: "dokumen", label: "Dokumen", icon: "dokumen", count: docCount || undefined },
    { key: "aktivitas", label: "Aktivitas", icon: "aktivitas" },
    { key: "tracking", label: "Tracking", icon: "tracking", count: checkpoints.length || undefined },
  ];

  const [scanQ, setScanQ] = useState(null);   // dokumen: scan + pratinjau dulu
  const runUpload = async (stage, files, label) => {
    const list = files ? Array.from(files) : [];
    if (!list.length || !order.trip_id) return;
    if (stage === "dokumen") { setScanQ({ stage, label, files: list }); return; }
    return kirimUpload(stage, list, label);
  };
  const kirimUpload = async (stage, list, label) => {
    setBusy(true);
    try {
      for (const file of list) {
        const fd = new FormData();
        fd.append("foto", file);
        fd.append("stage", stage);
        fd.append("uploaded_by", "admin");
        await axios.post(`${API}/trips/${order.trip_id}/album`, fd, { headers: { ...headers, "Content-Type": "multipart/form-data" } });
      }
      flash(`${list.length} foto ${label} terunggah`);
      fetchDetail();
    } catch { flash("Gagal upload foto"); }
    setBusy(false);
  };

  // Hapus 1 foto album (kalau salah upload). Konfirmasi dulu, lalu refresh detail.
  const delAlbumFoto = async (stage, id) => {
    if (!order.trip_id || !id) return;
    if (!window.confirm("Hapus foto ini? Tidak bisa dikembalikan.")) return;
    setBusy(true);
    try {
      await axios.delete(`${API}/trips/${order.trip_id}/album/${stage}/${id}`, { headers });
      flash("Foto dihapus");
      fetchDetail();
    } catch { flash("Gagal hapus foto"); }
    setBusy(false);
  };

  const qaCheckpoint = () => { if (!busy) cpInputRef.current?.click(); };
  const qaDokumen = () => { if (!busy) docInputRef.current?.click(); };
  const qaTagih = () => onOpenInvoice();
  const [waBusy, setWaBusy] = useState(false);
  const qaIngatkan = async () => {
    const butir = t360AutoButir(order, legs, progDone, docReady);
    if (!butir) { flash(progDone.driver ? "Tidak ada yang perlu diingatkan sekarang." : "Driver belum ditugaskan. Atur dulu lewat Kelola Leg."); return; }
    if (!window.confirm(`Kirim pengingat lembut ke ${holder}?\n\n${butir}`)) return;
    setWaBusy(true);
    await t360KirimPengingat(order, butir, headers, flash);
    setWaBusy(false);
  };
  const qaBayarVendor = () => { setTab("keuangan"); flash("Pembayaran vendor per-trip menyusul di Financial Command Center"); };

  const stop = (e) => e.stopPropagation();

  return createPortal((
    <div className="adm-vars">
    <div className="t360-bg" onClick={onClose} data-testid="trip360-modal">
      <div className="t360-shell" onClick={stop}>

        {/* ── COMPACT HEADER ── */}
        <div className="t360-head">
          <div className="t360-head-bar">
            <div className="t360-idl">
              <span className={`t360-pill ${statusMeta.cls}`}><span className="dot" />{statusMeta.txt}{activeLegIdx >= 0 && legs.length > 1 ? ` · Leg ${activeLegIdx + 1}/${legs.length}` : ""}</span>
              <span className="t360-name" title={order.customer_nama}>{order.customer_nama || "Tanpa Nama"}</span>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
              <span className="t360-ids">{order.order_id} · {order.trip_id}</span>
              <button className="t360-close" onClick={onClose} aria-label="Tutup" data-testid="trip360-close">✕</button>
            </div>
          </div>

          <div className="t360-facts-c">
            <div className="thf"><div className="k">Kendaraan</div><div className="v" title={order.vehicle_type}>{order.vehicle_type || order.isi_kiriman || "—"} {order.nopol ? <small>· {order.nopol}</small> : null}</div></div>
            <div className="thf"><div className="k">Pemegang Unit</div><div className="v" title={holder}>{holder} {holderRole ? <small>· {holderRole}</small> : null}</div></div>
            <div className="thf"><div className="k">Koordinator</div><div className="v">{order.koordinator_nama || order.koordinator_id || "—"}</div></div>
            <div className="thf"><div className="k">Supplier Aktif</div><div className="v" title={supplierAktif}>{supplierAktif}</div></div>
            <div className="thf"><div className="k">Customer</div><div className="v" title={order.customer_nama}>{order.customer_nama || "—"}</div></div>
            <div className="thf"><div className="k">Dibuat</div><div className="v">{fmtDateShort(order.created_at)}</div></div>
          </div>

          <div className="t360-qa">
            <button className="t360-qabtn primary" onClick={qaCheckpoint} disabled={busy} data-testid="t360-qa-checkpoint">{T360_ICONS.pinplus}Tambah Checkpoint</button>
            <button className="t360-qabtn" onClick={qaDokumen} disabled={busy} data-testid="t360-qa-dokumen">{T360_ICONS.upload}Upload Dokumen</button>
            <button className="t360-qabtn gold" onClick={qaTagih} data-testid="t360-qa-tagih">{T360_ICONS.bill}Tagih Customer</button>
            <button className="t360-qabtn green" onClick={qaBayarVendor} data-testid="t360-qa-bayar">{T360_ICONS.wallet}Bayar Vendor</button>
            <button className="t360-qabtn" disabled={busy || waBusy} onClick={qaIngatkan} data-testid="t360-qa-ingatkan" title="Kirim WhatsApp pengingat yang lembut ke driver">📨 {waBusy ? "Mengirim…" : "Ingatkan Driver"}</button>
            {(!CURRENT_ROLE || CURRENT_ROLE === "pemilik" || CURRENT_ROLE === "admin_ops_2") && order.trip_id ? (
              <button className="t360-qabtn" onClick={() => setCpManual(true)} data-testid="t360-qa-cp-manual" title="Unggah foto checkpoint harian yang dikirim driver">📍 Checkpoint Manual</button>
            ) : null}
            <input ref={cpInputRef} type="file" accept="image/*" multiple hidden onChange={(e) => { runUpload(t360StageForLeg(activeLeg), e.target.files, "checkpoint"); e.target.value = ""; }} />
            <input ref={docInputRef} type="file" accept="image/*" multiple hidden onChange={(e) => { const fl = Array.from(e.target.files || []); e.target.value = ""; runUpload("dokumen", fl, "dokumen"); }} />
            {scanQ && <DokumenScanModal headers={headers} files={scanQ.files} onClose={() => setScanQ(null)} onSave={(fs) => { const q = scanQ; setScanQ(null); kirimUpload(q.stage, fs, q.label); }} />}
          </div>

          <div className="t360-prog-thin">
            <div className="t360-prog-track">
              {PROGRESS_STEPS.map((s, i) => {
                const isDone = progDone[s.key] && order.status !== "CANCELLED";
                const isActive = i === currentIdx && order.status !== "CANCELLED" && order.status !== "DELIVERED";
                return (
                  <div key={s.key} className={`t360-pstep ${isDone ? "done" : ""} ${isActive ? "active" : ""}`}
                    role="button" tabIndex={0} style={{ cursor: "pointer" }} data-testid={`t360-step-${s.key}`}
                    onClick={() => setStepOpen((k) => (k === s.key ? null : s.key))}
                    onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setStepOpen((k) => (k === s.key ? null : s.key)); } }}>
                    <div className="t360-pdot" style={stepOpen === s.key ? { outline: "2px solid #60A5FA", outlineOffset: 2 } : undefined}>{isDone ? "✓" : ""}</div>
                    <div className="t360-plbl" style={stepOpen === s.key ? { color: "#60A5FA", fontWeight: 800 } : undefined}>{s.label}</div>
                  </div>
                );
              })}
            </div>
          </div>
          {stepOpen && (
            <T360StepDetail stepKey={stepOpen} order={order} legs={legs} checkpoints={checkpoints} detail={detail} docReady={docReady}
              progDone={progDone} holder={holder} activeLeg={activeLeg} flash={flash} headers={headers}
              onGo={(t) => { setTab(t); setStepOpen(null); }} onEditLegs={onEditLegs} onClose={() => setStepOpen(null)} />
          )}
        </div>

        {/* ── TAB BAR ── */}
        <div className="t360-tabs" role="tablist">
          {TABS.map((t) => (
            <button key={t.key} className={`t360-tab ${tab === t.key ? "active" : ""}`} onClick={() => setTab(t.key)} data-testid={`trip360-tab-${t.key}`}>
              {T360_ICONS[t.icon]}<span>{t.label}</span>{t.count ? <span className="cnt">{t.count}</span> : null}
            </button>
          ))}
        </div>

        {/* ── BODY ── */}
        <div className="t360-body">
          {phase === "loading" && <div className="t360-empty"><div className="t360-empty-t">Memuat data trip…</div></div>}
          {phase === "error" && <T360_Empty text="Gagal memuat data trip" sub="Coba tutup lalu buka lagi. Kalau tetap gagal, cek koneksi internet." />}

          {phase === "ready" && tab === "overview" && (
            <Trip360Overview order={order} detail={detail} legs={legs} albumCount={albumCount} checkpoints={checkpoints} docReady={docReady} activeLeg={activeLeg} activeLegIdx={activeLegIdx} holder={holder} holderRole={holderRole} finance={finance} setTab={setTab} onEditLegs={onEditLegs} onOpenInvoice={onOpenInvoice} />
          )}
          {phase === "ready" && tab === "routeleg" && (
            <Trip360RouteLeg legs={legs} album={album} checkpoints={checkpoints} bastk={bastk} activeLegIdx={activeLegIdx} onEditLegs={onEditLegs} />
          )}
          {phase === "ready" && tab === "keuangan" && (
            <Trip360Keuangan order={order} legs={legs} headers={headers} finance={finance} onFinance={setFinance} onOpenInvoice={onOpenInvoice} />
          )}
          {phase === "ready" && tab === "dokumen" && (
            <Trip360Dokumen order={order} detail={detail} bastk={bastk} resi={resi} album={album} albumCount={albumCount} docReady={docReady} onPrintSuratJalan={onPrintSuratJalan} onOpenInvoice={onOpenInvoice} onUploadResi={qaDokumen} onView={setLightbox} onDeleteFoto={delAlbumFoto} />
          )}
          {phase === "ready" && tab === "aktivitas" && (
            <Trip360Aktivitas order={order} detail={detail} checkpoints={checkpoints} />
          )}
          {phase === "ready" && tab === "tracking" && (
            <Trip360Tracking checkpoints={checkpoints} onView={setLightbox} />
          )}
        </div>
      </div>

      {cpManual && (
        <CheckpointManualModal order={order} checkpoints={checkpoints} headers={headers} flash={flash}
          onClose={() => setCpManual(false)} onDone={fetchDetail} />
      )}

      {toast && <div className="t360-toast" data-testid="t360-toast">{toast}</div>}

      {lightbox && (
        <div onClick={() => setLightbox(null)} style={{ position: "fixed", inset: 0, zIndex: 240, background: "rgba(0,0,0,.9)", display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
          <img src={lightbox} alt="" style={{ maxWidth: "100%", maxHeight: "100%", borderRadius: 8 }} />
        </div>
      )}
    </div>
    </div>
  ), document.body);
}

/* ── Overview = Command Center ── */
function Trip360Overview({ order, detail, legs, albumCount, checkpoints, docReady, activeLeg, activeLegIdx, holder, holderRole, finance, setTab, onEditLegs, onOpenInvoice }) {
  // PRIORITAS — hanya dari data operasional nyata (angka keuangan menyusul di Financial CC)
  const prio = [];
  const noDriver = !order.driver_id && !order.nama_driver && !(activeLeg && activeLeg.driver);
  if (["NEW", "DISPATCHED", "ON_TRIP"].includes(order.status) && legs.length === 0) {
    prio.push({ sev: "red", ic: "🗺️", tag: "Kritis", t: "Rute belum disusun", s: "Trip belum punya leg. Susun rute dulu supaya bisa di-assign & dilacak.", act: "Kelola Leg →", onClick: onEditLegs });
  }
  if (["NEW", "DISPATCHED", "ON_TRIP"].includes(order.status) && noDriver) {
    prio.push({ sev: "red", ic: "🧑‍✈️", tag: "Kritis", t: "Driver / petugas belum ditugaskan", s: "Belum ada driver aktif untuk trip ini. Assign lewat Kelola Leg.", act: "Assign →", onClick: onEditLegs });
  }
  if (order.status === "DELIVERED" && !docReady.bastk) {
    prio.push({ sev: "orange", ic: "📄", tag: "Segera", t: "Trip selesai tapi BASTK belum diunggah", s: "Serah terima belum terdokumentasi. Minta driver upload atau upload manual.", act: "Ke Dokumen →", onClick: () => setTab("dokumen") });
  }
  if (order.status === "ON_TRIP" && activeLeg && t360StageForLeg(activeLeg) === "kapal" && checkpoints.length === 0) {
    prio.push({ sev: "yellow", ic: "📍", tag: "Perhatian", t: "Leg kapal berjalan, belum ada checkpoint", s: "Unit sedang di kapal tapi belum ada update lokasi dari lapangan.", act: "Ingatkan →", onClick: () => setTab("tracking") });
  }
  if (order.status === "ON_TRIP" && checkpoints.length === 0 && legs.length > 0 && !(activeLeg && t360StageForLeg(activeLeg) === "kapal")) {
    prio.push({ sev: "yellow", ic: "📍", tag: "Perhatian", t: "Belum ada checkpoint dari lapangan", s: "Trip sedang berjalan tapi driver belum mengirim titik lokasi manapun.", act: "Ke Tracking →", onClick: () => setTab("tracking") });
  }

  const recent = buildTrip360Activity(order, detail, checkpoints).slice(0, 3);

  return (
    <>
      <div className="t360-sec">Prioritas — Tindakan Berikutnya</div>
      {prio.length === 0 ? (
        <div className="t360-card" style={{ display: "flex", gap: 12, alignItems: "center" }}>
          <span className="t360-pr-ic" style={{ background: "var(--green-bg)", color: "var(--green)" }}>{T360_ICONS.check}</span>
          <div>
            <div className="t360-pr-t">Tidak ada tindakan mendesak</div>
            <div className="t360-pr-s">Semua sinyal operasional trip ini normal. Prioritas keuangan otomatis menyusul saat Financial Command Center aktif.</div>
          </div>
        </div>
      ) : (
        <div className="t360-prio">
          {prio.map((p, i) => (
            <div key={i} className={`t360-pr ${p.sev}`}>
              <div className="t360-pr-ic">{p.ic}</div>
              <div className="t360-pr-b"><div className="t360-pr-t">{p.t}</div><div className="t360-pr-s">{p.s}</div></div>
              <span className="t360-pr-tag">{p.tag}</span>
              <button className="t360-pr-act" onClick={p.onClick}>{p.act}</button>
            </div>
          ))}
        </div>
      )}

      <div className="t360-sec">Keuangan Trip</div>
      <div className="t360-grid2">
        <div className="t360-card">
          <div className="t360-card-hd"><span className="t360-card-title">{T360_ICONS.keuangan}Invoice &amp; Piutang</span>{finance?.has_invoice && <span className={`t360-chip ${T360_STATUS_CLS[finance.invoice_status] || "wait"}`}>{finance.invoice_status}</span>}</div>
          <div style={{ fontFamily: "var(--mono)", fontSize: 22, fontWeight: 800, color: finance?.has_invoice ? "var(--text)" : "var(--text-mute)" }}>{finance?.has_invoice ? fmtRp(finance.invoice_total) : "Belum diatur"}</div>
          {finance?.has_invoice ? (
            <>
              <div className="t360-bar" style={{ margin: "8px 0 8px" }}><div className="t360-bar-f" style={{ width: `${finance.pay_pct}%` }} /></div>
              <div className="t360-pay-row"><span className="k">Sudah Diterima</span><span className="v" style={{ color: "var(--green)" }}>{fmtRp(finance.total_diterima)}</span></div>
              <div className="t360-pay-row"><span className="k">Sisa Piutang</span><span className="v" style={{ color: finance.sisa_piutang > 0 ? "var(--gold-xl)" : "var(--green)" }}>{fmtRp(finance.sisa_piutang)}</span></div>
              <div style={{ marginTop: 10 }}><button className="t360-qabtn green" onClick={() => setTab("keuangan")} style={{ padding: "7px 12px" }}>{T360_ICONS.wallet}Catat Pembayaran</button></div>
            </>
          ) : (
            <>
              <div style={{ fontSize: 11.5, color: "var(--text-mute)", margin: "6px 0 12px" }}>Isi nilai invoice di tab Keuangan supaya profit &amp; piutang terhitung otomatis.</div>
              <button className="t360-qabtn gold" onClick={onOpenInvoice} style={{ padding: "7px 12px" }} data-testid="t360-ov-invoice">{T360_ICONS.bill}Buat / Tagih Invoice</button>
            </>
          )}
        </div>
        <div className="t360-card">
          <div className="t360-card-hd"><span className="t360-card-title">{T360_ICONS.keuangan}HPP &amp; Profit</span><button className="t360-card-link" onClick={() => setTab("keuangan")}>Rincian →</button></div>
          <div className="t360-pay-row"><span className="k">Biaya Vendor ({finance?.entered_vendor || 0})</span><span className="v">{fmtRp(finance?.vendor_total)}</span></div>
          <div className="t360-pay-row"><span className="k">Biaya Driver</span><span className="v">{fmtRp(finance?.driver_cost?.total)}</span></div>
          <div className="t360-pay-row" style={{ borderTop: "1px solid var(--border)", paddingTop: 8, marginTop: 2 }}><span className="k" style={{ fontWeight: 800, color: "var(--text)" }}>Total HPP</span><span className="v">{fmtRp(finance?.hpp_total)}</span></div>
          <div className="t360-pay-row"><span className="k" style={{ fontWeight: 800, color: "var(--text)" }}>Profit</span><span className="v" style={{ color: finance?.profit == null ? "var(--text-mute)" : finance.profit >= 0 ? "var(--green)" : "var(--red)" }}>{finance?.has_invoice ? fmtRp(finance.profit) : "isi invoice dulu"}</span></div>
          {finance?.expected_vendor > 0 && !finance?.hpp_complete && (
            <div className="t360-note" style={{ marginTop: 10 }}>
              {T360_ICONS.warn}
              <div><div className="t">HPP belum lengkap — {finance.entered_vendor} dari {finance.expected_vendor} biaya vendor</div><div className="s">Profit masih estimasi sampai semua biaya vendor (dari leg) terinput. Lengkapi di tab Keuangan.</div></div>
            </div>
          )}
        </div>
      </div>

      <div className="t360-sec">Kelengkapan Dokumen</div>
      <div className="t360-docmeter">
        <span className={`t360-docit ${docReady.bastk ? "done" : "miss"}`}><span className="st">{docReady.bastk ? "✓" : "·"}</span>BASTK</span>
        <span className="t360-docit ondemand"><span className="st">↧</span>Surat Jalan</span>
        <span className="t360-docit ondemand"><span className="st">↧</span>Invoice</span>
        <span className={`t360-docit ${docReady.resi ? "done" : "miss"}`}><span className="st">{docReady.resi ? "✓" : "·"}</span>Resi</span>
        <span className="t360-docit miss"><span className="st">·</span>PoD</span>
      </div>

      <div className="t360-sec">Ringkasan Trip</div>
      <div className="t360-grid2">
        <div className="t360-card">
          <div className="t360-card-hd"><span className="t360-card-title">{T360_ICONS.user}Customer</span></div>
          <div className="t360-kv"><span className="t360-kv-k">Nama</span><span className="t360-kv-v">{order.customer_nama || "—"}</span></div>
          <div className="t360-kv"><span className="t360-kv-k">No. HP</span><span className="t360-kv-v">{order.customer_hp || "—"}</span></div>
          {order.customer_email && <div className="t360-kv"><span className="t360-kv-k">Email</span><span className="t360-kv-v">{order.customer_email}</span></div>}
          <div className="t360-kv"><span className="t360-kv-k">Rute</span><span className="t360-kv-v">{order.asal_kota || "—"} → {order.tujuan_kota || "—"}</span></div>
        </div>
        <div className="t360-card">
          <div className="t360-card-hd">
            <span className="t360-card-title">{T360_ICONS.truck}Kendaraan &amp; Tim</span>
            <button className="t360-card-link" onClick={() => setTab("routeleg")}>Route Leg →</button>
          </div>
          <div className="t360-kv"><span className="t360-kv-k">Kendaraan</span><span className="t360-kv-v">{order.vehicle_type || order.isi_kiriman || "—"}</span></div>
          <div className="t360-kv"><span className="t360-kv-k">No. Rangka</span><span className="t360-kv-v">{order.no_rangka || "—"}</span></div>
          <div className="t360-kv"><span className="t360-kv-k">Pemegang Unit</span><span className="t360-kv-v">{holder}{holderRole ? ` (${holderRole})` : ""}</span></div>
          <div className="t360-kv"><span className="t360-kv-k">Koordinator</span><span className="t360-kv-v">{order.koordinator_nama || order.koordinator_id || "—"}</span></div>
        </div>
      </div>

      <div className="t360-sec">Aktivitas Terbaru</div>
      <div className="t360-card">
        {recent.length === 0 ? <div style={{ fontSize: 11.5, color: "var(--text-mute)" }}>Belum ada aktivitas tercatat.</div> : recent.map((a, i) => (
          <div key={i} className="t360-log" style={{ paddingTop: i ? undefined : 4 }}>
            <div className={`t360-log-ic ${a.type}`}>{a.ic}</div>
            <div className="t360-log-body">
              <div className="t360-log-text">{a.text}</div>
              <div className="t360-log-m"><span>👤 {a.actor}</span><span>🕐 {fmtTs(a.ts)}</span></div>
            </div>
          </div>
        ))}
        {recent.length > 0 && <button className="t360-card-link" style={{ marginTop: 8 }} onClick={() => setTab("aktivitas")}>Lihat semua aktivitas →</button>}
      </div>
    </>
  );
}

/* ── Route Leg (dengan Pemegang Unit) ── */
function Trip360RouteLeg({ legs, album, checkpoints, bastk, activeLegIdx, onEditLegs }) {
  if (legs.length === 0) return <T360_Empty text="Belum ada rute leg" sub="Rute belum disusun untuk trip ini." actionLabel="✎ Kelola Leg" onAction={onEditLegs} />;
  return (
    <>
      <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 14 }}>
        <button className="adm-btn adm-btn-sm adm-btn-blue" onClick={onEditLegs} data-testid="trip360-edit-legs">✎ Kelola Leg</button>
      </div>
      <div className="t360-rail">
        {legs.map((l, i) => {
          const status = l.status || "Menunggu";
          const cls = status === "Selesai" ? "done" : (i === activeLegIdx || status !== "Menunggu") ? "active" : "";
          const isActive = i === activeLegIdx;
          const ic = T360_TIPE_ICON[l.tipe] || "📍";
          const holderState = status === "Selesai" ? "(selesai)" : isActive ? "(sekarang)" : "(berikutnya)";
          const legAlbum = (album[t360StageForLeg(l)] || []).length;
          return (
            <div key={i} className={`t360-leg ${cls}`}>
              <div className="t360-leg-num">{ic}</div>
              <div className="t360-leg-body">
                <div className="t360-leg-hd">
                  <span className="t360-leg-route">Leg {i + 1} · {l.tipe} — {l.asal || "?"} → {l.tujuan || "?"}</span>
                  <span className={`t360-chip ${status === "Selesai" ? "ok" : status !== "Menunggu" ? "info" : "wait"}`}>{status}</span>
                </div>
                <div className="t360-holder">
                  <div className="t360-holder-av">{ic}</div>
                  <div>
                    <div className="lbl">Pemegang Unit {holderState}</div>
                    <div className="nm">{l.driver || "Belum di-assign"}{l.driver ? ` · ${t360StageForLeg(l) === "kapal" ? "Petugas Kapal" : "Driver Darat"}` : ""}</div>
                  </div>
                  {isActive && <span className="now">● Sekarang</span>}
                </div>
                <div className="t360-leg-meta">
                  <div><div className="k">Kapal / Ekspedisi</div><div className="v">{l.kapal || "—"}</div></div>
                  <div><div className="k">Marking</div><div className="v">{l.marking || "—"}</div></div>
                  <div><div className="k">ETA</div><div className="v">{l.eta ? fmtDateShort(l.eta) : "—"}</div></div>
                </div>
                <div className="t360-leg-counts">
                  <span className="t360-count">{T360_ICONS.camera} Album ({legAlbum})</span>
                  <span className="t360-count">{T360_ICONS.pin} Checkpoint ({i === 0 ? checkpoints.length : 0})</span>
                  <span className="t360-count">{T360_ICONS.doc} Dokumen ({i === legs.length - 1 ? bastk.length : 0})</span>
                </div>
                {l.catatan && <div style={{ fontSize: 11, color: "var(--text-mute)", marginTop: 10, fontStyle: "italic" }}>“{l.catatan}”</div>}
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}

/* ── Keuangan (fase 1: jujur — modul finansial per-trip belum aktif) ── */
const T360_KATEGORI = ["Kapal / RoRo", "Towing / Trucking", "Ekspedisi", "Bongkar / Muat", "Karoseri", "BBM / Tol", "Lainnya"];
const T360_METODE = ["Transfer BCA", "Transfer Bank Lain", "Tunai", "Giro / Cek", "QRIS", "Lainnya"];
const T360_STATUS_CLS = { "Lunas": "ok", "Sebagian": "warn", "Belum Bayar": "bad", "Belum Ada Invoice": "wait" };
const T360_KAT_ICON = { "Kapal / RoRo": "⚓", "Towing / Trucking": "🚚", "Ekspedisi": "📦", "Bongkar / Muat": "🏗️", "Karoseri": "🔧", "BBM / Tol": "⛽", "Lainnya": "•" };
const t360Digits = (s) => String(s == null ? "" : s).replace(/\D/g, "");
const t360FmtInput = (s) => { const d = t360Digits(s); return d ? Number(d).toLocaleString("id-ID") : ""; };

/* ── Keuangan (Sprint Finance 1: Biaya Vendor → HPP → Profit, semua dari data trip) ── */
function Trip360Keuangan({ order, legs, headers, finance, onFinance, onOpenInvoice }) {
  const tripId = order.trip_id;
  const [phase, setPhase] = useState(finance ? "ready" : "loading"); // loading|ready|error
  const [invEdit, setInvEdit] = useState(false);
  const [invVal, setInvVal] = useState("");
  const [savingInv, setSavingInv] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({ vendor_name: "", kategori: "Kapal / RoRo", jumlah: "", jatuh_tempo: "", no_invoice_vendor: "", catatan: "" });
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");
  const [busyId, setBusyId] = useState(null);
  const [suppliers, setSuppliers] = useState([]);
  const [showPay, setShowPay] = useState(false);
  const [payForm, setPayForm] = useState({ amount: "", tanggal: "", metode: "Transfer BCA", catatan: "" });
  const [payFile, setPayFile] = useState(null);
  const [savingPay, setSavingPay] = useState(false);
  const payFileRef = useRef(null);

  const apply = useCallback((data) => { onFinance?.(data); setPhase("ready"); }, [onFinance]);

  // daftar supplier existing buat saran (D1: Trip nulis ke Supplier yang sama)
  useEffect(() => {
    axios.get(`${API}/admin/suppliers`, { headers })
      .then((r) => setSuppliers((r.data?.items || []).map((s) => s.nama).filter(Boolean)))
      .catch(() => {});
  }, [headers]);

  useEffect(() => {
    if (finance) { setPhase("ready"); return; }
    if (!tripId) { setPhase("error"); return; }
    axios.get(`${API}/admin/trips/${tripId}/finance`, { headers })
      .then((r) => apply(r.data))
      .catch(() => setPhase("error"));
  }, [tripId, headers, finance, apply]);

  const fin = finance;

  const saveInvoice = async () => {
    const n = parseInt(t360Digits(invVal), 10) || 0;
    setSavingInv(true); setErr("");
    try {
      const r = await axios.patch(`${API}/admin/trips/${tripId}/finance/invoice`, { invoice_total: n }, { headers });
      apply(r.data); setInvEdit(false);
    } catch { setErr("Gagal menyimpan nilai invoice."); }
    setSavingInv(false);
  };

  const addCost = async () => {
    const jumlah = parseInt(t360Digits(form.jumlah), 10) || 0;
    if (!form.vendor_name.trim()) { setErr("Nama vendor wajib diisi."); return; }
    if (jumlah <= 0) { setErr("Jumlah biaya harus lebih dari 0."); return; }
    setSaving(true); setErr("");
    try {
      const r = await axios.post(`${API}/admin/trips/${tripId}/finance/costs`, {
        vendor_name: form.vendor_name.trim(), kategori: form.kategori, jumlah,
        jatuh_tempo: form.jatuh_tempo || null, no_invoice_vendor: form.no_invoice_vendor.trim() || null,
        catatan: form.catatan.trim(),
      }, { headers });
      apply(r.data);
      setShowAdd(false); setForm({ vendor_name: "", kategori: "Kapal / RoRo", jumlah: "", jatuh_tempo: "", no_invoice_vendor: "", catatan: "" });
    } catch (e) { setErr(e?.response?.data?.detail || "Gagal menyimpan biaya vendor."); }
    setSaving(false);
  };

  const delCost = async (id) => {
    if (!window.confirm("Hapus biaya vendor ini dari trip?")) return;
    setBusyId(id);
    try { const r = await axios.delete(`${API}/admin/trips/${tripId}/finance/costs/${id}`, { headers }); apply(r.data); }
    catch { setErr("Gagal menghapus biaya."); }
    setBusyId(null);
  };

  const addPayment = async () => {
    const amt = parseInt(t360Digits(payForm.amount), 10) || 0;
    if (amt <= 0) { setErr("Jumlah pembayaran harus lebih dari 0."); return; }
    setSavingPay(true); setErr("");
    try {
      const fd = new FormData();
      fd.append("amount", amt);
      if (payForm.tanggal) fd.append("tanggal", payForm.tanggal);
      fd.append("metode", payForm.metode);
      if (payForm.catatan.trim()) fd.append("catatan", payForm.catatan.trim());
      if (payFile) fd.append("bukti", payFile);
      const r = await axios.post(`${API}/admin/trips/${tripId}/finance/payments`, fd, { headers: { ...headers, "Content-Type": "multipart/form-data" } });
      apply(r.data);
      setShowPay(false); setPayForm({ amount: "", tanggal: "", metode: "Transfer BCA", catatan: "" }); setPayFile(null);
      if (payFileRef.current) payFileRef.current.value = "";
    } catch (e) { setErr(e?.response?.data?.detail || "Gagal mencatat pembayaran."); }
    setSavingPay(false);
  };

  const delPayment = async (id) => {
    if (!window.confirm("Hapus pembayaran ini?")) return;
    setBusyId(id);
    try { const r = await axios.delete(`${API}/admin/trips/${tripId}/finance/payments/${id}`, { headers }); apply(r.data); }
    catch { setErr("Gagal menghapus pembayaran."); }
    setBusyId(null);
  };

  if (phase === "loading") return <div className="t360-empty"><div className="t360-empty-t">Memuat keuangan trip…</div></div>;
  if (phase === "error" || !fin) return <T360_Empty text="Gagal memuat keuangan trip" sub="Coba buka lagi tab ini. Pastikan PIN admin masih aktif." />;

  const dc = fin.driver_cost || {};
  const hasInvoice = fin.has_invoice;
  const profit = fin.profit;
  const profitColor = profit == null ? "var(--text-mute)" : profit >= 0 ? "var(--green)" : "var(--red)";
  const legVendors = legs.map((l) => (l.kapal || "").trim()).filter(Boolean);

  return (
    <>
      {/* ── Ringkasan: Invoice · HPP · Profit ── */}
      <div className="t360-grid3" style={{ marginBottom: 14 }}>
        <div className="t360-card">
          <div className="t360-money-k">Nilai Invoice (Jasa)</div>
          {invEdit ? (
            <div style={{ marginTop: 8 }}>
              <div className="t360-fin-inp">
                <span>Rp</span>
                <input autoFocus inputMode="numeric" value={invVal} placeholder="0"
                  onChange={(e) => setInvVal(t360FmtInput(e.target.value))}
                  onKeyDown={(e) => { if (e.key === "Enter") saveInvoice(); }} data-testid="t360-inv-input" />
              </div>
              <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
                <button className="t360-qabtn primary" style={{ padding: "7px 12px" }} disabled={savingInv} onClick={saveInvoice} data-testid="t360-inv-save">{savingInv ? "Menyimpan…" : "Simpan"}</button>
                <button className="t360-qabtn" style={{ padding: "7px 12px" }} onClick={() => setInvEdit(false)}>Batal</button>
              </div>
            </div>
          ) : (
            <>
              <div className="t360-money" style={{ color: hasInvoice ? "var(--text)" : "var(--text-mute)" }} data-testid="t360-inv-value">{hasInvoice ? fmtRp(fin.invoice_total) : "Belum diatur"}</div>
              <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
                <button className="t360-qabtn" style={{ padding: "6px 11px" }} onClick={() => { setInvVal(fin.invoice_total ? t360FmtInput(fin.invoice_total) : ""); setInvEdit(true); }} data-testid="t360-inv-edit">{hasInvoice ? "✎ Ubah" : "+ Isi nilai"}</button>
                <button className="t360-qabtn gold" style={{ padding: "6px 11px" }} onClick={onOpenInvoice}>🧾 Cetak</button>
              </div>
            </>
          )}
        </div>
        <div className="t360-card">
          <div className="t360-money-k">HPP / Total Biaya</div>
          <div className="t360-money">{fmtRp(fin.hpp_total)}</div>
          <div style={{ marginTop: 10 }}>
            {fin.expected_vendor > 0 && (
              <span className={`t360-chip ${fin.hpp_complete ? "ok" : "warn"}`}>{fin.hpp_complete ? "HPP lengkap" : `HPP ${fin.entered_vendor}/${fin.expected_vendor} vendor`}</span>
            )}
            {fin.expected_vendor === 0 && <span className="t360-chip wait">{fin.entered_vendor} biaya vendor</span>}
          </div>
        </div>
        <div className="t360-card">
          <div className="t360-money-k">Profit (Invoice − HPP)</div>
          <div className="t360-money" style={{ color: profitColor }} data-testid="t360-profit">{hasInvoice ? fmtRp(profit) : "—"}</div>
          <div style={{ marginTop: 10 }}>
            {!hasInvoice ? <span className="t360-chip wait">Isi nilai invoice dulu</span>
              : !fin.hpp_complete ? <span className="t360-chip warn">Estimasi · margin {fin.margin_pct}%</span>
              : <span className="t360-chip ok">Final · margin {fin.margin_pct}%</span>}
          </div>
        </div>
      </div>

      {err && <div className="t360-fin-err">{err}</div>}

      {/* ── Pembayaran Customer / Piutang (Sprint Finance 2) ── */}
      <div className="t360-card" style={{ marginBottom: 14 }}>
        <div className="t360-card-hd">
          <span className="t360-card-title">{T360_ICONS.bill}Pembayaran Customer</span>
          <span className={`t360-chip ${T360_STATUS_CLS[fin.invoice_status] || "wait"}`} data-testid="t360-inv-status">{fin.invoice_status}</span>
        </div>
        {!hasInvoice ? (
          <div style={{ fontSize: 11.5, color: "var(--text-mute)", padding: "4px 0 8px" }}>Isi <b>Nilai Invoice</b> dulu di atas, baru pembayaran customer &amp; piutang bisa dicatat.</div>
        ) : (
          <>
            <div className="t360-bar"><div className="t360-bar-f" style={{ width: `${fin.pay_pct}%` }} /></div>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: "var(--text-mute)", marginBottom: 10 }}>
              <span>{fin.pay_pct}% terbayar</span>
              <span>sisa piutang <b className="mono" style={{ color: fin.sisa_piutang > 0 ? "var(--gold-xl)" : "var(--green)" }}>{fmtRp(fin.sisa_piutang)}</b></span>
            </div>
            <div className="t360-pay-row"><span className="k">Total Invoice</span><span className="v">{fmtRp(fin.invoice_total)}</span></div>
            <div className="t360-pay-row"><span className="k">Sudah Diterima</span><span className="v" style={{ color: "var(--green)" }} data-testid="t360-diterima">{fmtRp(fin.total_diterima)}</span></div>
            <div className="t360-pay-row"><span className="k">Sisa Piutang</span><span className="v" style={{ color: fin.sisa_piutang > 0 ? "var(--gold-xl)" : "var(--green)" }}>{fmtRp(fin.sisa_piutang)}</span></div>
          </>
        )}

        <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
          <button className="t360-qabtn green" style={{ padding: "7px 12px" }} disabled={!hasInvoice} onClick={() => { setShowPay((v) => !v); setErr(""); }} data-testid="t360-add-payment">{showPay ? "Tutup" : "+ Catat Pembayaran"}</button>
        </div>

        {showPay && hasInvoice && (
          <div className="t360-fin-form" data-testid="t360-payment-form">
            <div className="t360-fin-row">
              <label>Jumlah diterima (Rp)
                <div className="t360-fin-inp"><span>Rp</span><input inputMode="numeric" value={payForm.amount} placeholder="0" onChange={(e) => setPayForm((f) => ({ ...f, amount: t360FmtInput(e.target.value) }))} data-testid="t360-pay-amount" /></div>
              </label>
              <label style={{ maxWidth: 170 }}>Tanggal <span style={{ color: "var(--text-mute)", fontWeight: 400 }}>(default hari ini)</span>
                <input type="date" value={payForm.tanggal} onChange={(e) => setPayForm((f) => ({ ...f, tanggal: e.target.value }))} />
              </label>
            </div>
            <div className="t360-fin-row">
              <label style={{ maxWidth: 190 }}>Metode
                <select value={payForm.metode} onChange={(e) => setPayForm((f) => ({ ...f, metode: e.target.value }))}>
                  {T360_METODE.map((m) => <option key={m} value={m}>{m}</option>)}
                </select>
              </label>
              <label>Catatan <span style={{ color: "var(--text-mute)", fontWeight: 400 }}>(opsional)</span>
                <input value={payForm.catatan} placeholder="mis. DP 40% via BCA a.n. Irvan" onChange={(e) => setPayForm((f) => ({ ...f, catatan: e.target.value }))} />
              </label>
            </div>
            <label>Bukti transfer <span style={{ color: "var(--text-mute)", fontWeight: 400 }}>(opsional — foto / PDF)</span>
              <input ref={payFileRef} type="file" accept="image/*,application/pdf" onChange={(e) => setPayFile(e.target.files?.[0] || null)} data-testid="t360-pay-bukti" />
            </label>
            <div style={{ display: "flex", gap: 8, marginTop: 4 }}>
              <button className="t360-qabtn primary" style={{ padding: "8px 14px" }} disabled={savingPay} onClick={addPayment} data-testid="t360-pay-save">{savingPay ? "Menyimpan…" : "Simpan Pembayaran"}</button>
            </div>
          </div>
        )}

        {hasInvoice && (fin.customer_payments || []).length > 0 && (
          <div className="t360-fin-list" style={{ marginTop: 6 }}>
            {fin.customer_payments.map((p) => (
              <div key={p.id} className="t360-fin-item" data-testid="t360-payment-item">
                <div className="t360-fin-ic" style={{ background: "var(--green-bg)" }}>💵</div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="t360-fin-nm">{p.metode}{p.bukti_url ? <button className="t360-src" style={{ marginLeft: 6, cursor: "pointer", border: "none" }} onClick={() => window.open(resolveTripUrl(p.bukti_url), "_blank")}>Lihat bukti</button> : <span className="t360-src" style={{ marginLeft: 6, opacity: .6 }}>tanpa bukti</span>}</div>
                  <div className="t360-fin-meta">{fmtDateShort(p.tanggal)}{p.catatan ? ` · ${p.catatan}` : ""}</div>
                </div>
                <div className="t360-fin-amt" style={{ color: "var(--green)" }}>{fmtRp(p.amount)}</div>
                <button className="t360-fin-del" disabled={busyId === p.id} onClick={() => delPayment(p.id)} title="Hapus pembayaran" aria-label="Hapus">✕</button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* ── Rincian Biaya (HPP) ── */}
      <div className="t360-card" style={{ marginBottom: 14 }}>
        <div className="t360-card-hd">
          <span className="t360-card-title">{T360_ICONS.wallet}Biaya Vendor</span>
          <button className="t360-qabtn primary" style={{ padding: "6px 11px" }} onClick={() => { setShowAdd((v) => !v); setErr(""); }} data-testid="t360-add-cost">{showAdd ? "Tutup" : "+ Tambah Biaya"}</button>
        </div>

        {showAdd && (
          <div className="t360-fin-form" data-testid="t360-cost-form">
            <div className="t360-fin-row">
              <label>Supplier / Vendor
                <input value={form.vendor_name} placeholder="pilih / ketik — dibuat kalau belum ada"
                  list="t360-vendor-hint"
                  onChange={(e) => setForm((f) => ({ ...f, vendor_name: e.target.value }))} data-testid="t360-cost-vendor" />
                <datalist id="t360-vendor-hint">{Array.from(new Set([...suppliers, ...legVendors])).map((v, i) => <option key={i} value={v} />)}</datalist>
              </label>
              <label style={{ maxWidth: 150 }}>Kategori
                <select value={form.kategori} onChange={(e) => setForm((f) => ({ ...f, kategori: e.target.value }))}>
                  {T360_KATEGORI.map((k) => <option key={k} value={k}>{k}</option>)}
                </select>
              </label>
            </div>
            <div className="t360-fin-row">
              <label>Jumlah (Rp)
                <div className="t360-fin-inp"><span>Rp</span><input inputMode="numeric" value={form.jumlah} placeholder="0" onChange={(e) => setForm((f) => ({ ...f, jumlah: t360FmtInput(e.target.value) }))} data-testid="t360-cost-jumlah" /></div>
              </label>
              <label style={{ maxWidth: 170 }}>Jatuh tempo <span style={{ color: "var(--text-mute)", fontWeight: 400 }}>(opsional)</span>
                <input type="date" value={form.jatuh_tempo} onChange={(e) => setForm((f) => ({ ...f, jatuh_tempo: e.target.value }))} />
              </label>
            </div>
            <div className="t360-fin-row">
              <label>No. invoice vendor <span style={{ color: "var(--text-mute)", fontWeight: 400 }}>(opsional)</span>
                <input value={form.no_invoice_vendor} placeholder="mis. INV-PN/07/221" onChange={(e) => setForm((f) => ({ ...f, no_invoice_vendor: e.target.value }))} />
              </label>
              <label>Catatan <span style={{ color: "var(--text-mute)", fontWeight: 400 }}>(opsional)</span>
                <input value={form.catatan} placeholder="mis. tarif kapal Priok–Bitung" onChange={(e) => setForm((f) => ({ ...f, catatan: e.target.value }))} />
              </label>
            </div>
            <div style={{ fontSize: 10.5, color: "var(--text-mute)" }}>Kendaraan, nopol, rangka, rute &amp; customer terisi otomatis dari trip. Biaya ini tersimpan di modul <b>Supplier</b> (di-tag trip ini) — muncul juga di halaman Supplier, tanpa input ulang.</div>
            <div style={{ display: "flex", gap: 8, marginTop: 4 }}>
              <button className="t360-qabtn primary" style={{ padding: "8px 14px" }} disabled={saving} onClick={addCost} data-testid="t360-cost-save">{saving ? "Menyimpan…" : "Simpan Biaya"}</button>
            </div>
          </div>
        )}

        {fin.vendor_costs.length === 0 ? (
          <div style={{ fontSize: 11.5, color: "var(--text-mute)", padding: "6px 0" }}>
            Belum ada biaya vendor. {legVendors.length > 0 ? `Dari leg terbaca: ${legVendors.join(", ")} — tambahkan biayanya supaya HPP & profit terhitung.` : "Tambahkan biaya kapal/towing/ekspedisi untuk membentuk HPP."}
          </div>
        ) : (
          <div className="t360-fin-list">
            {fin.vendor_costs.map((c) => (
              <div key={c.id} className="t360-fin-item" data-testid="t360-cost-item">
                <div className="t360-fin-ic">{T360_KAT_ICON[c.kategori] || "•"}</div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="t360-fin-nm">{c.vendor_name} <span className="t360-src" style={{ marginLeft: 4 }}>Supplier</span></div>
                  <div className="t360-fin-meta">{c.kategori}{c.no_invoice_vendor ? ` · ${c.no_invoice_vendor}` : ""}{c.jatuh_tempo ? ` · tempo ${fmtDateShort(c.jatuh_tempo)}` : ""}{c.catatan ? ` · ${c.catatan}` : ""}</div>
                </div>
                <div className="t360-fin-amt">{fmtRp(c.jumlah)}</div>
                <button className="t360-fin-del" disabled={busyId === c.id} onClick={() => delCost(c.id)} title="Hapus biaya" aria-label="Hapus">✕</button>
              </div>
            ))}
            <div className="t360-fin-item t360-fin-sub">
              <div className="t360-fin-ic" style={{ background: "transparent" }} />
              <div style={{ flex: 1 }}><div className="t360-fin-nm">Subtotal Biaya Vendor</div></div>
              <div className="t360-fin-amt">{fmtRp(fin.vendor_total)}</div>
              <div style={{ width: 26 }} />
            </div>
          </div>
        )}
      </div>

      {/* ── Biaya Driver (otomatis dari data trip) ── */}
      <div className="t360-card" style={{ marginBottom: 14 }}>
        <div className="t360-card-hd">
          <span className="t360-card-title">{T360_ICONS.truck}Biaya Driver <span className="t360-src">otomatis dari data trip</span></span>
          <span className="t360-fin-amt" style={{ fontSize: 14 }}>{fmtRp(dc.total)}</span>
        </div>
        <div className="t360-fin-drv">
          <div><span>Uang Jalan</span><b>{fmtRp(dc.uj)}</b></div>
          <div><span>Termin 1</span><b>{fmtRp(dc.t1)}</b></div>
          <div><span>Termin 2</span><b>{fmtRp(dc.t2)}</b></div>
          <div><span>Termin 3</span><b>{fmtRp(dc.t3)}</b></div>
          {dc.insentif > 0 && <div><span>Insentif Checkpoint</span><b>{fmtRp(dc.insentif)}</b></div>}
        </div>
        {(dc.bonus_daily > 0 || dc.bonus_kerajinan > 0) && (
          <div className="t360-note" style={{ marginTop: 12 }}>
            {T360_ICONS.warn}
            <div><div className="t">Bonus kerajinan belum otomatis masuk HPP</div><div className="s">Insentif checkpoint yang sudah <b>dibayar</b> (menu Insentif Driver) otomatis masuk Biaya Driver di atas. Bonus harian ({fmtRp(dc.bonus_daily)}/hari) yang tidak lewat antrean insentif &amp; bonus kerajinan ({fmtRp(dc.bonus_kerajinan)}) tergantung jumlah hari &amp; performa saat pencairan. Kalau nilainya sudah pasti, tambahkan sebagai satu baris di Biaya Vendor (kategori Lainnya) supaya ikut HPP.</div></div>
          </div>
        )}
      </div>

      {/* ── Catatan cara kerja ── */}
      <div className="t360-card">
        <div className="t360-note" style={{ margin: 0 }}>
          {T360_ICONS.check}
          <div>
            <div className="t">Satu sumber data — tidak ada input ganda</div>
            <div className="s">
              Biaya vendor yang kamu input di sini <b>tersimpan di modul Supplier</b> (di-tag trip ini), jadi satu-satunya sumber biaya vendor —
              otomatis muncul di halaman Supplier sebagai kewajiban, tanpa diketik ulang. HPP = Biaya Vendor + Biaya Driver (uang jalan &amp; termin,
              sudah ada di trip). Profit = Nilai Invoice − HPP, muncul otomatis begitu invoice diisi. Pembayaran vendor (hutang), pembayaran customer
              (piutang), Kompensasi, Selisih Harga, cash flow &amp; “Saldo Aman Digunakan” menyusul di Sprint berikutnya — semuanya terhubung ke trip ini.
              Mekari Jurnal tetap pembukuan resmi &amp; pajak; FleetLocation sumber data operasionalnya.
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

/* ── Dokumen ── */
function Trip360Dokumen({ order, detail, bastk, resi, album, albumCount, docReady, onPrintSuratJalan, onOpenInvoice, onUploadResi, onView, onDeleteFoto }) {
  const bastkUrl = bastk[0] ? resolveTripUrl(bastk[0].url) : null;
  const resiUrl = resi?.url ? resolveTripUrl(resi.url) : null;
  const readyCount = 2 + (docReady.bastk ? 1 : 0) + (docReady.resi ? 1 : 0); // Surat Jalan + Invoice selalu bisa dibuat
  const cards = [
    { name: "Surat Jalan", sub: "Consignment note pengiriman", state: "ondemand", action: () => onPrintSuratJalan(), actionLabel: "Cetak", primary: true },
    { name: "Invoice / Faktur", sub: "Tagihan jasa pengiriman", state: "ondemand", action: () => onOpenInvoice(), actionLabel: "Buat", primary: true },
    { name: "BASTK", sub: bastk.length ? `${bastk.length} halaman terunggah` : "Belum diunggah driver", state: docReady.bastk ? "done" : "miss", action: bastkUrl ? () => window.open(bastkUrl, "_blank") : null, actionLabel: "Lihat" },
    { name: "Resi JNE / J&T", sub: resi?.no_resi || (resiUrl ? "Foto resi terunggah" : "Belum diunggah"), state: docReady.resi ? "done" : "miss", action: resiUrl ? () => window.open(resiUrl, "_blank") : onUploadResi, actionLabel: resiUrl ? "Lihat" : "Upload" },
    { name: "Album Foto", sub: `${albumCount} foto perjalanan`, state: albumCount > 0 ? "done" : "miss", action: null, actionLabel: "Lihat di bawah" },
    { name: "Proof of Delivery", sub: "Menyusul — generator belum dibuat", state: "miss", action: null, actionLabel: "Segera" },
  ];
  const chipFor = (st) => st === "done" ? <span className="t360-chip ok">Tersedia</span> : st === "ondemand" ? <span className="t360-chip info">Siap Dibuat</span> : <span className="t360-chip wait">Belum Ada</span>;
  return (
    <>
      <div className="t360-sec">Kelengkapan Dokumen — {readyCount} dari 5 siap</div>
      <div className="t360-docmeter" style={{ marginBottom: 16 }}>
        <span className={`t360-docit ${docReady.bastk ? "done" : "miss"}`}><span className="st">{docReady.bastk ? "✓" : "·"}</span>BASTK</span>
        <span className="t360-docit ondemand"><span className="st">↧</span>Surat Jalan</span>
        <span className="t360-docit ondemand"><span className="st">↧</span>Invoice</span>
        <span className={`t360-docit ${docReady.resi ? "done" : "miss"}`}><span className="st">{docReady.resi ? "✓" : "·"}</span>Resi</span>
        <span className="t360-docit miss"><span className="st">·</span>PoD</span>
      </div>

      <div className="t360-grid4">
        {cards.map((c, i) => (
          <div key={i} className="t360-doc">
            <div className="t360-doc-ico">{T360_ICONS.doc}</div>
            <div>
              <div className="t360-doc-name">{c.name}</div>
              <div className="t360-doc-sub">{c.sub}</div>
            </div>
            <div>{chipFor(c.state)}</div>
            <div className="t360-doc-actions">
              <button className={`t360-doc-btn ${c.primary ? "primary" : ""}`} disabled={!c.action} onClick={c.action || undefined}>{c.actionLabel}</button>
            </div>
          </div>
        ))}
      </div>

      {albumCount > 0 && (
        <>
          <div className="t360-seclbl">Album Foto Perjalanan</div>
          {["asal", "kapal", "tujuan", "dokumen"].map((stage) => {
            const photos = album[stage] || [];
            if (!photos.length) return null;
            const label = { asal: "📍 Asal", kapal: "⚓ Di Kapal", tujuan: "🏁 Tujuan", dokumen: "📄 Dokumen" }[stage];
            return (
              <div key={stage} style={{ marginBottom: 14 }}>
                <div style={{ fontSize: 11.5, fontWeight: 700, color: "var(--text-2)", marginBottom: 8 }}>{label} ({photos.length})</div>
                <div className="t360-photos">
                  {photos.map((p, j) => (
                    <div key={j} style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                      <div style={{ position: "relative" }}>
                        {isPdfUrl(p.url)
                          ? <a href={resolveTripUrl(p.url)} target="_blank" rel="noreferrer" className="t360-photo" title="Buka PDF" style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 4, textDecoration: "none", color: "var(--text-1)", fontSize: 11, fontWeight: 700 }}><span style={{ fontSize: 26 }}>📕</span>PDF</a>
                          : <img src={resolveTripUrl(p.url)} alt="" className="t360-photo" onClick={() => onView(resolveTripUrl(p.url))} />}
                        {onDeleteFoto && <button onClick={(e) => { e.stopPropagation(); onDeleteFoto(stage, p.id); }} title="Hapus foto" style={{ position: "absolute", top: 4, right: 4, width: 24, height: 24, borderRadius: 6, border: "none", background: "rgba(180,30,30,.92)", color: "#fff", fontSize: 12, cursor: "pointer", lineHeight: 1 }}>🗑</button>}
                      </div>
                      {p.catatan && <div style={{ fontSize: 10, color: "var(--text-2)", lineHeight: 1.3, wordBreak: "break-word" }} title={p.catatan}>📝 {p.catatan}</div>}
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </>
      )}
    </>
  );
}

/* ── Aktivitas (dengan tipe + icon + actor/tanggal/jam) ── */
function buildTrip360Activity(order, detail, checkpoints) {
  const ev = [];
  if (order.created_at) ev.push({ ts: order.created_at, type: "status", ic: "🆕", text: `Trip dibuat dari pesanan ${order.order_id}`, actor: "Admin" });
  (Array.isArray(detail?.legs) ? detail.legs : []).forEach((l, i) => {
    if (l.driver && (l.assigned_at || order.created_at)) {
      ev.push({ ts: l.assigned_at || order.created_at, type: "assign", ic: "🧑‍✈️", text: `${l.driver} ditugaskan ke Leg ${i + 1} (${l.tipe})`, actor: order.koordinator_nama || "Koordinator" });
    }
  });
  (checkpoints || []).forEach((cp) => {
    const ts = cp.ts || cp.timestamp || cp.created_at;
    if (ts) ev.push({ ts, type: "cp", ic: "📍", text: `Checkpoint dilaporkan${cp.catatan ? ` — ${cp.catatan}` : cp.status ? ` — ${cp.status}` : ""}`, actor: cp.reported_by || "Driver" });
  });
  const album = detail?.album || {};
  ["asal", "kapal", "tujuan", "dokumen"].forEach((stage) => {
    (album[stage] || []).forEach((p) => {
      const ts = p.ts || p.uploaded_at || p.created_at;
      if (ts) ev.push({ ts, type: "cp", ic: "📷", text: `Foto ${stage} diunggah${p.catatan ? ` — ${p.catatan}` : ""}`, actor: p.uploaded_by || "Driver" });
    });
  });
  (detail?.handover?.bastk || []).forEach((b) => {
    const ts = b.ts || b.uploaded_at || b.created_at;
    if (ts) ev.push({ ts, type: "doc", ic: "📄", text: "Dokumen BASTK diunggah", actor: "Driver" });
  });
  const resiTs = detail?.handover?.resi?.ts || detail?.handover?.resi?.uploaded_at;
  if (resiTs) ev.push({ ts: resiTs, type: "doc", ic: "📄", text: "Foto resi pengiriman diunggah", actor: "Driver" });
  return ev.filter((e) => e.ts).sort((a, b) => new Date(b.ts) - new Date(a.ts));
}

function Trip360Aktivitas({ order, detail, checkpoints }) {
  const events = buildTrip360Activity(order, detail, checkpoints);
  if (events.length === 0) return <T360_Empty text="Belum ada aktivitas tercatat" sub="Aktivitas muncul otomatis saat driver kirim checkpoint, upload foto, atau dokumen." />;
  return (
    <div className="t360-card" style={{ padding: "6px 18px" }}>
      {events.map((e, i) => (
        <div key={i} className="t360-log">
          <div className={`t360-log-ic ${e.type}`}>{e.ic}</div>
          <div className="t360-log-body">
            <div className="t360-log-text">{e.text}</div>
            <div className="t360-log-m"><span>👤 {e.actor}</span><span>📅 {fmtDateShort(e.ts)}</span><span>🕐 {fmtTs(e.ts)}</span></div>
          </div>
        </div>
      ))}
    </div>
  );
}

/* ── Tracking ── */
function Trip360Tracking({ checkpoints, onView }) {
  const cps = [...(checkpoints || [])].reverse();
  const withLoc = cps.filter((c) => c.lat != null && c.lng != null);
  const last = cps[0];
  if (cps.length === 0) return <T360_Empty text="Belum ada data lokasi" sub="Lokasi muncul saat driver mengirim checkpoint dengan GPS aktif dari aplikasi driver." />;
  return (
    <div className="t360-grid2">
      <div className="t360-card" style={{ height: "fit-content" }}>
        <div className="t360-card-hd"><span className="t360-card-title">{T360_ICONS.tracking}Lokasi Terakhir</span></div>
        {last ? (
          <>
            <div className="t360-kv"><span className="t360-kv-k">Waktu</span><span className="t360-kv-v">{fmtTs(last.ts || last.timestamp || last.created_at)}</span></div>
            {last.status && <div className="t360-kv"><span className="t360-kv-k">Status</span><span className="t360-kv-v">{last.status}</span></div>}
            {last.catatan && <div className="t360-kv"><span className="t360-kv-k">Catatan</span><span className="t360-kv-v">{last.catatan}</span></div>}
            {last.lat != null && last.lng != null ? (
              <div style={{ marginTop: 10 }}>
                <a className="adm-btn adm-btn-sm adm-btn-blue" href={`https://www.google.com/maps?q=${last.lat},${last.lng}`} target="_blank" rel="noreferrer" style={{ textDecoration: "none" }}>📍 Buka di Google Maps</a>
              </div>
            ) : (
              <div style={{ fontSize: 11, color: "var(--text-mute)", marginTop: 10 }}>Checkpoint terakhir tanpa data GPS.</div>
            )}
          </>
        ) : <div style={{ fontSize: 11.5, color: "var(--text-mute)" }}>—</div>}
        {withLoc.length > 0 && <div style={{ fontSize: 10.5, color: "var(--text-mute)", marginTop: 12 }}>{withLoc.length} dari {cps.length} checkpoint punya titik GPS.</div>}
      </div>

      <div className="t360-card">
        <div className="t360-card-hd"><span className="t360-card-title">{T360_ICONS.pin}Riwayat Checkpoint</span></div>
        {cps.map((cp, i) => (
          <div key={cp.id || i} className="t360-cp">
            {cp.url ? (
              <img className="t360-cp-thumb" src={resolveTripUrl(cp.url)} alt="" onClick={() => onView(resolveTripUrl(cp.url))} style={{ cursor: "pointer" }} />
            ) : (
              <div className="t360-cp-thumb" />
            )}
            <div className="t360-cp-body">
              <div className="t360-cp-loc">{cp.catatan || cp.status || `Checkpoint ${cps.length - i}`}</div>
              <div className="t360-cp-time">{fmtTs(cp.ts || cp.timestamp || cp.created_at)}</div>
              {cp.lat != null && cp.lng != null && (
                <a className="t360-cp-map" href={`https://www.google.com/maps?q=${cp.lat},${cp.lng}`} target="_blank" rel="noreferrer">📍 Buka lokasi</a>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ════════════════════════════════════════
   TRIP DETAIL MODAL — Route Leg workflow, redesigned
   Setiap leg jadi Workflow Card (header+status, rute, checklist,
   galeri mini, link ke actor, catatan). Tab Foto/Checkpoint/Dokumen/
   Ringkasan baca data read-only dari GET /public/trips/{id} (endpoint
   yang sama dipakai halaman tracking customer) -- tanpa endpoint baru.
════════════════════════════════════════ */
function TripDetailModal({ tripId, order, onClose, onSave, headers }) {
  const [legs, setLegs] = useState(() => {
    if (Array.isArray(order?.legs) && order.legs.length > 0) return order.legs;
    return [
      { tipe: "Self Drive", asal: order?.asal_kota || "", tujuan: "", kapal: "", eta: "", status: "Menunggu", driver: "", driver_hp: "", kord_bayangan: "", kord_bayangan_hp: "", catatan: "" },
      { tipe: "Kapal RoRo",  asal: "", tujuan: "", kapal: "", eta: "", status: "Menunggu", driver: "", driver_hp: "", kord_kapal: "", kord_kapal_hp: "", catatan: "" },
      { tipe: "Self Drive", asal: "", tujuan: order?.tujuan_kota || "", kapal: "", eta: "", status: "Menunggu", driver: "", driver_hp: "", kord_bayangan: "", kord_bayangan_hp: "", catatan: "" },
    ];
  });
  const [saving, setSaving] = useState(false);
  const [copiedLeg, setCopiedLeg] = useState(null);
  const [multiUnitModal, setMultiUnitModal] = useState(null); // { leg, selectedOrders: [] }
  const [multiUnitSearch, setMultiUnitSearch] = useState("");
  const [allOrders, setAllOrders] = useState([]);
  const [activeTab, setActiveTab] = useState("rute");
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(true);
  const [lightbox, setLightbox] = useState(null);

  useEffect(() => {
    let alive = true;
    if (!tripId) { setDetailLoading(false); return undefined; }
    setDetailLoading(true);
    axios.get(`${API}/public/trips/${tripId}`)
      .then(r => { if (alive) setDetail(r.data); })
      .catch(() => {})
      .finally(() => { if (alive) setDetailLoading(false); });
    return () => { alive = false; };
  }, [tripId]);

  // Admin hapus hasil scan (album / BASTK / Resi)
  const reloadDetail = () => axios.get(`${API}/public/trips/${tripId}`).then((r) => setDetail(r.data)).catch(() => {});
  const delAlbumPhoto = async (stage, id) => {
    if (!id || !window.confirm("Hapus foto ini?")) return;
    try { await axios.delete(`${API}/trips/${tripId}/album/${stage}/${id}`, { headers }); await reloadDetail(); } catch { alert("Gagal menghapus"); }
  };
  const delBastkDoc = async (id) => {
    if (!id || !window.confirm("Hapus dokumen BASTK ini?")) return;
    try { await axios.delete(`${API}/trips/${tripId}/handover/bastk/${id}`, { headers }); await reloadDetail(); } catch { alert("Gagal menghapus"); }
  };
  const delResiDoc = async () => {
    if (!window.confirm("Hapus foto Resi?")) return;
    try { await axios.delete(`${API}/trips/${tripId}/handover/resi`, { headers }); await reloadDetail(); } catch { alert("Gagal menghapus"); }
  };

  // Load semua orders untuk pilih multi-unit
  const openMultiUnit = async (leg) => {
    try {
      const r = await axios.get(`${API}/admin/orders`, { headers });
      setAllOrders(r.data?.items || r.data || []);
    } catch {}
    setMultiUnitModal({ leg, selected: [{ nopol: order?.nopol, vehicle_type: order?.vehicle_type, no_rangka: order?.no_rangka, warna: order?.warna }] });
  };

  const printKartuMuatMulti = (leg, units) => {
    const tgl = new Date().toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" });
    const eta = leg.eta ? new Date(leg.eta).toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" }) : "—";
    const unitRows = units.map((u, idx) => `
      <tr>
        <td style="padding:8px 10px;font-weight:900;font-size:13px">${idx+1}</td>
        <td style="padding:8px 10px;font-weight:800">${u.nopol || u.vehicle_type || "—"}</td>
        <td style="padding:8px 10px">${u.vehicle_type || "—"}</td>
        <td style="padding:8px 10px;font-size:11px;color:#555">${u.no_rangka || "—"}</td>
        <td style="padding:8px 10px">${u.warna || "—"}</td>
      </tr>`).join("");
    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Kartu Muat</title>
    <style>
      body{font-family:Arial,sans-serif;margin:0;padding:12px;background:#fff;color:#1a1a1a}
      .head{background:#1a1a2e;color:#fff;padding:12px 16px;display:flex;justify-content:space-between;align-items:center;border-radius:8px 8px 0 0}
      .head-title{color:#fff;font-size:14px;font-weight:800;letter-spacing:1px}
      .head-sub{color:#fff8e1;font-size:10px;margin-top:2px}
      .marking-box{background:#1a1a2e;padding:12px 16px;text-align:center;border-bottom:2px dashed #BA7517}
      .marking-lbl{font-size:10px;color:#aaa;letter-spacing:2px;text-transform:uppercase}
      .marking-val{font-size:32px;font-weight:900;color:#FFD060;letter-spacing:4px;font-family:monospace}
      .kapal-val{font-size:14px;color:#e0e0e0;margin-top:4px;font-weight:700}
      .route-box{background:#fffbe6;border:1px solid #ffe066;border-radius:6px;padding:8px 14px;margin:10px 14px;text-align:center}
      .route-txt{font-size:14px;font-weight:900;color:#7a5700}
      table{width:100%;border-collapse:collapse;margin:10px 0}
      th{background:#f5f5f5;padding:8px 10px;text-align:left;font-size:11px;color:#555;border-bottom:2px solid #ddd}
      tr:nth-child(even){background:#fafafa}
      .foot{background:#f8f8f8;padding:8px 16px;font-size:10px;color:#888;text-align:center;border-top:1px solid #eee;margin-top:8px}
      @media print{@page{margin:8mm;size:A5 landscape}body{padding:0}}
    </style></head><body>
    <div class="head">
      <div><div class="head-title">PT ALYSSA AUTO LOGISTIK</div><div class="head-sub">KARTU MUAT KENDARAAN — ${units.length} UNIT</div></div>
      <div style="color:#fff8e1;font-size:10px;text-align:right">${tgl}</div>
    </div>
    <div class="marking-box">
      <div class="marking-lbl">MARKING / KODE EKSPEDISI</div>
      <div class="marking-val">${leg.marking || "—"}</div>
      <div class="kapal-val">⚓ ${leg.kapal || "Nama kapal belum diisi"}</div>
    </div>
    <div class="route-box">
      <div class="route-txt">${leg.asal || "—"} &nbsp;→&nbsp; ${leg.tujuan || "—"}</div>
      <div style="font-size:11px;color:#a07000;margin-top:2px">Estimasi Tiba: ${eta} &nbsp;·&nbsp; Total: ${units.length} unit</div>
    </div>
    <table>
      <thead><tr><th>#</th><th>No. Polisi</th><th>Tipe Kendaraan</th><th>No. Rangka</th><th>Warna</th></tr></thead>
      <tbody>${unitRows}</tbody>
    </table>
    <div class="foot">Pengirim: PT. ALYSSA AUTO LOGISTIK &nbsp;·&nbsp; Hub admin: 0818 631 135 &nbsp;·&nbsp; Siapkan area penerimaan sebelum kapal tiba</div>
    <script>window.onload=()=>window.print()<\/script>
    </body></html>`;
    const w = window.open("", "aal_print"); w.document.write(html); w.document.close();
    setMultiUnitModal(null);
  };

  const printKartuMuat = (leg, ord) => {
    const tgl = new Date().toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" });
    const eta = leg.eta ? new Date(leg.eta).toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" }) : "—";
    const html = `<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Kartu Muat</title>
    <style>
      * { box-sizing: border-box; margin: 0; padding: 0; }
      body { font-family: Arial, sans-serif; background: #fff; padding: 20px; }
      .card { border: 3px solid #BA7517; border-radius: 12px; max-width: 420px; margin: 0 auto; overflow: hidden; }
      .head { background: #BA7517; padding: 14px 18px; display: flex; justify-content: space-between; align-items: center; }
      .head-title { color: #fff; font-size: 13px; font-weight: 800; letter-spacing: 1px; }
      .head-sub { color: #fff8e1; font-size: 10px; margin-top: 2px; }
      .marking-box { background: #1a1a2e; padding: 16px 18px; text-align: center; border-bottom: 2px dashed #BA7517; }
      .marking-lbl { font-size: 10px; color: #aaa; letter-spacing: 2px; text-transform: uppercase; }
      .marking-val { font-size: 36px; font-weight: 900; color: #FFD060; letter-spacing: 4px; margin-top: 4px; font-family: monospace; }
      .kapal-val { font-size: 15px; color: #e0e0e0; margin-top: 6px; font-weight: 700; }
      .body { padding: 16px 18px; }
      .row { display: flex; justify-content: space-between; padding: 7px 0; border-bottom: 1px solid #f0f0f0; }
      .row:last-child { border-bottom: none; }
      .rk { font-size: 11px; color: #888; }
      .rv { font-size: 12px; font-weight: 800; color: #1a1a1a; text-align: right; max-width: 60%; }
      .route-box { background: #fffbe6; border: 1px solid #ffe066; border-radius: 7px; padding: 10px 14px; margin: 12px 0 4px; text-align: center; }
      .route-txt { font-size: 14px; font-weight: 900; color: #7a5700; letter-spacing: .5px; }
      .eta-txt { font-size: 11px; color: #a07000; margin-top: 3px; }
      .foot { background: #f8f8f8; padding: 10px 18px; font-size: 10px; color: #888; text-align: center; border-top: 1px solid #eee; }
      @media print { @page { margin: 10mm; size: A6 portrait; } body { padding: 0; } }
    </style></head><body>
    <div class="card">
      <div class="head">
        <div>
          <div class="head-title">PT ALYSSA AUTO LOGISTIK</div>
          <div class="head-sub">KARTU MUAT KENDARAAN</div>
        </div>
        <div style="color:#fff8e1;font-size:10px;text-align:right">${tgl}</div>
      </div>
      <div class="marking-box">
        <div class="marking-lbl">MARKING / KODE EKSPEDISI</div>
        <div class="marking-val">${leg.marking || "—"}</div>
        <div class="kapal-val">⚓ ${leg.kapal || "Nama kapal belum diisi"}</div>
      </div>
      <div class="body">
        <div class="route-box">
          <div class="route-txt">${leg.asal || "—"} &nbsp;→&nbsp; ${leg.tujuan || "—"}</div>
          <div class="eta-txt">Estimasi Tiba: ${eta}</div>
        </div>
        <div class="row"><span class="rk">Tipe Kendaraan</span><span class="rv">${ord?.vehicle_type || "—"}</span></div>
        <div class="row"><span class="rk">No. Polisi</span><span class="rv">${ord?.nopol || "—"}</span></div>
        <div class="row"><span class="rk">No. Rangka</span><span class="rv">${ord?.no_rangka || "—"}</span></div>
        <div class="row"><span class="rk">Warna</span><span class="rv">${ord?.warna || "—"}</span></div>
        <div class="row"><span class="rk">Pengirim</span><span class="rv">PT. ALYSSA AUTO LOGISTIK</span></div>
      </div>
      <div class="foot">Siapkan area penerimaan sebelum kapal tiba &nbsp;·&nbsp; Hub admin: 0818 631 135</div>
    </div>
    <script>window.onload=()=>window.print()<\/script>
    </body></html>`;
    const w = window.open("", "aal_print"); w.document.write(html); w.document.close();
  };

  // Bikin LINK TUGAS ber-token (scoped) buat 1 leg, simpan petugas ke master,
  // lalu salin teks WhatsApp berisi link /task/{token}. Petugas cuma lihat
  // tugasnya (unit, lokasi, instruksi, checklist) — nggak ada harga/leg lain.
  // Peta peran (5 tahap) → tipe_tugas + label + sumber nama petugas di leg.
  const ROLE_MAP = {
    driver_full:     { tipe_tugas: "driver_full",     jenis: "Self Drive",       tipe_petugas: "Driver",           src: "driver",  label: "Driver (Self Drive)" },
    driver_asal:     { tipe_tugas: "driver_asal",     jenis: "Self Drive Asal",  tipe_petugas: "Driver",           src: "driver",  label: "Driver Asal" },
    driver_tujuan:   { tipe_tugas: "driver_tujuan",   jenis: "Self Drive Tujuan",tipe_petugas: "Driver",           src: "driver",  label: "Driver Tujuan" },
    pelabuhan_asal:  { tipe_tugas: "pelabuhan_asal",  jenis: "Pelabuhan Asal",   tipe_petugas: "Petugas Pelabuhan",src: "petugas", label: "Petugas Pelabuhan Asal" },
    pelabuhan_tujuan:{ tipe_tugas: "pelabuhan_tujuan",jenis: "Pelabuhan Tujuan", tipe_petugas: "Petugas Pelabuhan",src: "petugas", label: "Petugas Pelabuhan Tujuan" },
    kapal:           { tipe_tugas: "kapal",           jenis: "Kapal",            tipe_petugas: "Petugas Kapal",    src: "kapal",   label: "Petugas Kapal" },
  };
  const copyLegLink = async (leg, i, roleKey) => {
    if (!tripId) return;
    const r0 = ROLE_MAP[roleKey] || ROLE_MAP.driver_asal;
    const pNama = (r0.src === "kapal" ? leg.kord_kapal : r0.src === "petugas" ? leg.petugas_nama : leg.driver) || leg.petugas_nama || "";
    const pHp = (r0.src === "kapal" ? leg.kord_kapal_hp : r0.src === "petugas" ? leg.petugas_hp : leg.driver_hp) || leg.petugas_hp || "";
    const units = (Array.isArray(order?.units) && order.units.length)
      ? order.units.map((u) => ({ nopol: u.nopol || "", vehicle_type: `${u.vehicle_type || ""}${u.tipe_model ? " " + u.tipe_model : ""}`.trim(), no_rangka: u.no_rangka || "" }))
      : [{ nopol: order?.nopol || "", vehicle_type: order?.vehicle_type || "", no_rangka: order?.no_rangka || "" }];
    try {
      let petugas_id = null;
      if (pNama) {
        try { const pr = await axios.post(`${API}/admin/petugas`, { nama: pNama, no_hp: pHp, tipe: r0.tipe_petugas }, { headers }); petugas_id = pr.data?.petugas_id || null; } catch {}
      }
      const r = await axios.post(`${API}/admin/trips/${tripId}/legs/${i}/task-link`, {
        petugas_id, petugas_nama: pNama, petugas_hp: pHp, tipe_petugas: r0.tipe_petugas, tipe_tugas: r0.tipe_tugas,
        jenis: r0.jenis, asal: leg.asal || "", tujuan: leg.tujuan || "", kapal: leg.kapal || "", voyage: leg.voyage || "",
        instruksi: leg.instruksi || leg.catatan || "", units,
        batas_hari: roleKey === "driver_tujuan" ? (parseInt(leg.batas_hari, 10) || null) : null,
      }, { headers });
      const token = r.data?.token;
      if (!token) throw new Error("no token");
      setLeg(i, { task_token: token });
      const link = `${window.location.origin}/task/${token}`;
      // Pesan ke driver/petugas dibuat SINGKAT: cukup ajakan foto + tombol kamera (link). Tanpa sapaan/rincian tugas/penutup.
      const teks = pesanLinkTugas({ nama: (r0.src === "driver" ? namaUntukLink(order, leg) : pNama), units, link });
      const ok = await copyToClipboard(teks);
      if (ok) { setCopiedLeg(`${i}-${roleKey}`); setTimeout(() => setCopiedLeg(null), 2200); }
    } catch (e) {
      const st = e?.response?.status;
      const det = e?.response?.data?.detail;
      const sebab = st === 404 ? "Trip tidak ditemukan di server."
        : st === 400 ? "Leg ini belum tersimpan di server. Tunggu tulisan \"Tersimpan\" lalu coba lagi."
        : (st === 401 || st === 403) ? "PIN admin ditolak / sudah kedaluwarsa. Login ulang dulu."
        : st ? `Server menolak (kode ${st}${typeof det === "string" ? `: ${det}` : ""}).`
        : "Tidak bisa menghubungi server (koneksi putus).";
      alert(`Gagal bikin link tugas. ${sebab}`);
    }
  };

  const setLeg = (i, patch) => setLegs(ls => ls.map((l, idx) => idx === i ? { ...l, ...patch } : l));
  const addLeg = () => setLegs(ls => [...ls, { tipe: "Self Drive", asal: "", tujuan: "", kapal: "", eta: "", status: "Menunggu", catatan: "", kepala_rombongan: { nama: "", hp: "", ref_id: null }, drivers: [] }]);
  // ── Kepala Rombongan + anggota Driver/Unit per Leg (assignment per leg) ──
  const setKepala = (i, patch) => setLegs(ls => ls.map((l, idx) => idx === i ? { ...l, kepala_rombongan: { ...(l.kepala_rombongan || { nama: "", hp: "", ref_id: null }), ...patch } } : l));
  const addDriverRow = (i) => setLegs(ls => ls.map((l, idx) => idx === i ? { ...l, drivers: [...(l.drivers || []), { unit: "", driver: "", hp: "", ref_id: null, status: "Menunggu" }] } : l));
  const setDriverRow = (i, di, patch) => setLegs(ls => ls.map((l, idx) => idx === i ? { ...l, drivers: (l.drivers || []).map((d, x) => x === di ? { ...d, ...patch } : d) } : l));
  const delDriverRow = (i, di) => setLegs(ls => ls.map((l, idx) => idx === i ? { ...l, drivers: (l.drivers || []).filter((_, x) => x !== di) } : l));

  // ── Autosave + hydrate (persistence Fase 1). Token/link existing TIDAK diregenerate. ──
  const [saveStatus, setSaveStatus] = useState("idle"); // idle | saving | saved | error
  const [saveErr, setSaveErr] = useState("");
  const hydratedRef = useRef(false);
  const skipSaveRef = useRef(false);
  // Simpan legs TERKINI + flag "ada perubahan belum tersimpan" supaya saat modal
  // ditutup (unmount) kita bisa FLUSH simpan terakhir — kalau tidak, ketikan MMSI
  // yang dibuat <700ms sebelum tutup akan hilang (clearTimeout membatalkan autosave).
  const legsRef = useRef(legs);
  const dirtyRef = useRef(false);
  useEffect(() => { legsRef.current = legs; }, [legs]);
  useEffect(() => {
    if (!tripId) { hydratedRef.current = true; return; }
    let alive = true;
    axios.get(`${API}/admin/trips/${tripId}/legs`, { headers })
      .then((r) => {
        if (!alive) return;
        const srv = r.data?.legs;
        if (Array.isArray(srv) && srv.length > 0) { skipSaveRef.current = true; setLegs(srv); }
        if (r.data?.rombongan && r.data.rombongan.token) setRomb(r.data.rombongan);
        hydratedRef.current = true;
      })
      .catch(() => { hydratedRef.current = true; });
    return () => { alive = false; };
    // eslint-disable-next-line
  }, [tripId]);
  useEffect(() => {
    if (!tripId || !hydratedRef.current) return;
    if (skipSaveRef.current) { skipSaveRef.current = false; return; }
    setSaveStatus("saving");
    dirtyRef.current = true;
    const t = setTimeout(async () => {
      try {
        const r = await axios.patch(`${API}/admin/trips/${tripId}/legs`, { legs }, { headers });
        dirtyRef.current = false;
        const srv = r.data?.legs;
        // Sinkron HANYA ID baru (route_leg_id / driver id) ke state TERKINI — JANGAN
        // replace seluruh array (bisa nimpa ketikan yg masih berjalan). Merge by index,
        // pertahankan semua field yg diketik user.
        if (Array.isArray(srv)) {
          setLegs((cur) => {
            let changed = false;
            const next = cur.map((l, idx) => {
              const s = srv[idx]; if (!s) return l;
              let m = l;
              if (!l.route_leg_id && s.route_leg_id) { m = { ...m, route_leg_id: s.route_leg_id }; changed = true; }
              if (Array.isArray(l.drivers) && Array.isArray(s.drivers)) {
                let dch = false;
                const nd = l.drivers.map((d, di) => (!d.id && s.drivers[di] && s.drivers[di].id) ? (dch = true, { ...d, id: s.drivers[di].id }) : d);
                if (dch) { m = { ...m, drivers: nd }; changed = true; }
              }
              return m;
            });
            if (changed) skipSaveRef.current = true;
            return changed ? next : cur;
          });
        }
        setSaveStatus("saved");
      } catch (e) { setSaveStatus("error"); setSaveErr(e?.response?.status ? `kode ${e.response.status}${typeof e.response.data?.detail === "string" ? ": " + e.response.data.detail : ""}` : "koneksi putus"); }
    }, 700);
    return () => clearTimeout(t);
    // eslint-disable-next-line
  }, [legs, tripId]);
  // FLUSH saat modal ditutup: kalau masih ada perubahan yang belum sempat kesimpan
  // (mis. baru ketik MMSI lalu langsung Tutup), kirim simpan terakhir best-effort.
  useEffect(() => {
    return () => {
      if (tripId && dirtyRef.current) {
        try {
          axios.patch(`${API}/admin/trips/${tripId}/legs`, { legs: legsRef.current }, { headers });
          dirtyRef.current = false;
        } catch { /* best-effort */ }
      }
    };
    // eslint-disable-next-line
  }, [tripId]);
  // Lanjutkan Tahap Berikutnya: bikin leg baru (asal = tujuan leg terakhir), histori
  // tahap sebelumnya tetap, nggak minta input kendaraan ulang. Persist ke backend.
  const nextLeg = async () => {
    // Tawarkan pakai rombongan dari Leg terakhir -> jadi assignment BARU utk leg baru
    // (fresh id, tanpa token) sehingga bisa diedit tanpa merusak leg sebelumnya.
    const prev = legs[legs.length - 1];
    const punyaRombongan = prev && ((prev.kepala_rombongan && (prev.kepala_rombongan.nama || prev.kepala_rombongan.hp)) || (prev.drivers || []).length > 0);
    let pakai = false;
    if (punyaRombongan) pakai = window.confirm("Gunakan rombongan (Kepala Rombongan + Driver/Unit) dari Leg sebelumnya untuk Leg baru ini?\n\nOK = salin  ·  Batal = kosongkan");
    if (!tripId) { addLeg(); return; }
    try {
      const r = await axios.post(`${API}/admin/trips/${tripId}/next-leg`, {}, { headers });
      let arr = (r.data?.legs && r.data.legs.length) ? r.data.legs : null;
      if (!arr) { addLeg(); return; }
      if (pakai) {
        const li = arr.length - 1;
        arr = arr.map((l, idx) => idx === li ? {
          ...l,
          kepala_rombongan: prev.kepala_rombongan ? { ...prev.kepala_rombongan } : { nama: "", hp: "", ref_id: null },
          drivers: (prev.drivers || []).map((d) => ({ unit: d.unit || "", driver: d.driver || "", hp: d.hp || "", ref_id: d.ref_id || null, status: "Menunggu" })), // id baru distamp server, tanpa token
        } : l);
      }
      skipSaveRef.current = false; // biarkan autosave menstamp id leg/driver baru
      setLegs(arr);
    } catch { addLeg(); }
  };
  const delLeg = (i) => setLegs(ls => ls.filter((_, idx) => idx !== i));
  const moveLeg = (i, dir) => {
    const j = i + dir;
    if (j < 0 || j >= legs.length) return;
    const arr = [...legs]; [arr[i], arr[j]] = [arr[j], arr[i]]; setLegs(arr);
  };

  const submit = async () => { setSaving(true); await onSave(legs); setSaving(false); };

  // ── Kepala Rombongan: 1 link assignment-level (stabil sepanjang trip) ──
  const [romb, setRomb] = useState(null);       // {token, active, kepala, jam_close}
  const [rombBusy, setRombBusy] = useState(false);
  const [rombCopied, setRombCopied] = useState(false);
  const ensureRombLink = async (leg) => {
    if (!tripId) { alert("Simpan trip dulu sebelum buat link Kepala Rombongan."); return null; }
    const k = (leg && leg.kepala_rombongan) || {};
    const r = await axios.post(`${API}/admin/trips/${tripId}/rombongan-link`, {
      driver_id: k.ref_id || null, nama: k.nama || "", no_hp: k.hp || "",
      jam_close: (romb && romb.jam_close) || "20:00",
    }, { headers });
    setRomb(r.data.rombongan); return r.data.token;
  };
  const rombLinkUrl = (tok) => `${window.location.origin}/rombongan/${tok}`;
  const copyRombLink = async (leg) => {
    setRombBusy(true);
    try { const tok = await ensureRombLink(leg); if (!tok) return;
      const ok = await copyToClipboard(rombLinkUrl(tok));
      if (ok) { setRombCopied(true); setTimeout(() => setRombCopied(false), 2000); }
    } catch { alert("Gagal buat link Kepala Rombongan."); } finally { setRombBusy(false); }
  };
  const waRombLink = async (leg) => {
    const k = (leg && leg.kepala_rombongan) || {};
    const hp = waNormalizeId(k.hp);
    if (!hp) { alert("Isi No. HP Kepala Rombongan dulu sebelum kirim WhatsApp."); return; }
    // Buka tab SINKRON saat klik (masih dalam user-gesture) supaya TIDAK diblok
    // popup blocker. URL diisi setelah token siap. (Bug: sebelumnya window.open
    // dipanggil setelah await → diblokir browser → WhatsApp tak terbuka.)
    const win = window.open("about:blank", "_blank");
    setRombBusy(true);
    try {
      const tok = await ensureRombLink(leg);
      if (!tok) { if (win) win.close(); alert("Link Command Center belum siap. Coba lagi."); return; }
      const nUnit = (Array.isArray(order?.units) && order.units.length) || 1;
      const rute = `${order?.asal_kota || "—"} → ${order?.tujuan_kota || "—"}`;
      const jc = (romb && romb.jam_close) || "20:00";
      const txt = `Halo Pak/Bu ${k.nama || ""} 👋\n\nAnda ditugaskan sebagai *Kepala Rombongan* PT Alyssa Auto Logistik.\nRute: ${rute}\nJumlah Unit: ${nUnit}\n\nSilakan buka Command Center berikut untuk monitoring, report harian, checkpoint, foto, dan dokumen:\n🔗 ${rombLinkUrl(tok)}\n\nJam close report harian: ${jc} WIB\nInfo: PT Alyssa Auto Logistik · 0818 631 135`;
      const url = `https://wa.me/${hp}?text=${encodeURIComponent(txt)}`;
      if (win) win.location.href = url; else window.open(url, "_blank");
    } catch { if (win) win.close(); alert("Gagal buat link Kepala Rombongan."); }
    finally { setRombBusy(false); }
  };
  const regenRomb = async () => {
    if (!tripId || !window.confirm("Ganti Kepala Rombongan? Link lama mati, link baru dibuat.")) return;
    try { const r = await axios.post(`${API}/admin/trips/${tripId}/rombongan/regen`, {}, { headers }); setRomb((x) => ({ ...(x || {}), token: r.data.token, active: true })); alert("Link baru dibuat. Salin & kirim ulang ke Kepala Rombongan."); } catch { alert("Gagal regenerate."); }
  };
  const setJamClose = async (jam) => {
    setRomb((r) => ({ ...(r || {}), jam_close: jam }));
    if (!tripId || !/^\d{2}:\d{2}$/.test(jam)) return;
    try { await axios.patch(`${API}/admin/trips/${tripId}/rombongan/jam-close`, { jam_close: jam }, { headers }); } catch {}
  };

  const routeStops = legs.length ? [
    { label: legs[0].asal || order?.asal_kota || "—", icon: "📍" },
    ...legs.map((l, i) => ({ label: l.tujuan || "—", icon: i === legs.length - 1 ? "🏁" : (TIPE_ICON[legs[i + 1]?.tipe] || "📍") })),
  ] : [];

  return (
    <>
    <div className="adm-modal-bg" onClick={onClose}>
      <div className="adm-modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 780, maxHeight: "92vh", overflowY: "auto", padding: 0 }}>

        {/* Header */}
        <div style={{ padding: "16px 22px", borderBottom: "1px solid #21262d", display: "flex", justifyContent: "space-between", alignItems: "flex-start", position: "sticky", top: 0, background: "#161b22", zIndex: 5 }}>
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <span style={{ fontSize: 15, fontWeight: 800, color: "#e6edf3" }}>Detail Pengiriman</span>
              <span style={{ fontSize: 11, fontWeight: 700, color: "#60a5fa", background: "#0d2340", border: "1px solid #1f6feb", borderRadius: 10, padding: "2px 8px" }}>#{order?.order_id}</span>
            </div>
            <div style={{ fontSize: 11, color: "#8b949e", marginTop: 4 }}>{order?.asal_kota} → {order?.tujuan_kota} · {legs.length} Leg
              {tripId && <span style={{ marginLeft: 8, fontWeight: 700, color: saveStatus === "error" ? "#f85149" : saveStatus === "saving" ? "#e6b450" : "#3fb950" }}>
                {saveStatus === "saving" ? "· Menyimpan…" : saveStatus === "error" ? `· ⚠ Belum tersimpan (${saveErr || "?"}) — coba lagi` : saveStatus === "saved" ? "· ✓ Tersimpan" : ""}
              </span>}
            </div>
          </div>
          <button className="adm-modal-close" onClick={onClose}><IcoX /></button>
        </div>

        {/* Route Timeline */}
        <div style={{ padding: "14px 22px", borderBottom: "1px solid #21262d", overflowX: "auto" }}>
          <div style={{ display: "flex", alignItems: "flex-start", minWidth: "max-content" }}>
            {routeStops.map((s, i) => (
              <div key={i} style={{ display: "flex", alignItems: "flex-start" }}>
                <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 4, width: 70 }}>
                  <div style={{ width: 32, height: 32, borderRadius: "50%", background: "#0d1117", border: "2px solid #30363d", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 14, flexShrink: 0 }}>{s.icon}</div>
                  <div style={{ fontSize: 10, color: "#c9d1d9", fontWeight: 700, textAlign: "center", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", width: "100%" }}>{s.label}</div>
                </div>
                {i < routeStops.length - 1 && <div style={{ width: 32, height: 2, background: "#30363d", margin: "15px 0 0" }} />}
              </div>
            ))}
          </div>
        </div>

        {/* Tabs */}
        <div style={{ display: "flex", gap: 4, padding: "10px 22px 0", borderBottom: "1px solid #21262d", overflowX: "auto" }}>
          {DETAIL_TABS.map(t => (
            <button key={t.key} onClick={() => setActiveTab(t.key)}
              style={{ display: "flex", alignItems: "center", gap: 5, padding: "8px 12px", border: "none", borderRadius: "6px 6px 0 0", cursor: "pointer", fontSize: 12, fontWeight: 700, whiteSpace: "nowrap",
                background: activeTab === t.key ? "#0d1117" : "transparent",
                color: activeTab === t.key ? "#EF9F27" : "#8b949e",
                borderBottom: activeTab === t.key ? "2px solid #EF9F27" : "2px solid transparent" }}>
              {t.icon} {t.label}
            </button>
          ))}
        </div>

        {/* Tab body */}
        <div style={{ padding: "18px 22px" }}>
          {activeTab === "rute" && (
            <RuteLegTab
              legs={legs} setLeg={setLeg} addLeg={addLeg} nextLeg={nextLeg} delLeg={delLeg} moveLeg={moveLeg}
              order={order} tripId={tripId} headers={headers}
              detail={detail}
              copiedLeg={copiedLeg} copyLegLink={copyLegLink}
              openMultiUnit={openMultiUnit} printKartuMuat={printKartuMuat}
              setKepala={setKepala} addDriverRow={addDriverRow} setDriverRow={setDriverRow} delDriverRow={delDriverRow}
              romb={romb} rombBusy={rombBusy} rombCopied={rombCopied}
              copyRombLink={copyRombLink} waRombLink={waRombLink} regenRomb={regenRomb} setJamClose={setJamClose}
              saveStatus={saveStatus}
            />
          )}
          {activeTab === "petugas" && <PetugasTaskTab tripId={tripId} headers={headers} />}
          {activeTab === "foto" && <FotoTab detail={detail} loading={detailLoading} onView={setLightbox} onDelete={delAlbumPhoto} />}
          {activeTab === "checkpoint" && <CheckpointTab detail={detail} loading={detailLoading} onView={setLightbox} />}
          {activeTab === "dokumen" && <DokumenTab detail={detail} loading={detailLoading} onDeleteBastk={delBastkDoc} onDeleteResi={delResiDoc} />}
          {activeTab === "ringkasan" && <RingkasanTab legs={legs} detail={detail} />}
        </div>

        {/* Footer */}
        <div className="adm-modal-foot" style={{ position: "sticky", bottom: 0, background: "#161b22" }}>
          <button className="adm-btn adm-btn-ghost" onClick={onClose} disabled={saving}>Tutup</button>
          <button className="adm-btn adm-btn-gold" onClick={submit} disabled={saving}>
            {saving ? "Menyimpan..." : "Simpan Rute"}
          </button>
        </div>
      </div>
    </div>

    {/* Modal pilih multi-unit untuk Kartu Muat */}
    {multiUnitModal && (
      <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.85)", zIndex: 9999, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
        <div style={{ background: "#161b22", border: "1px solid #30363d", borderRadius: 12, width: "100%", maxWidth: 520, maxHeight: "85vh", overflowY: "auto", padding: 20 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
            <div>
              <div style={{ color: "#fff", fontWeight: 800, fontSize: 14 }}>📋 Kartu Muat Multi-Unit</div>
              <div style={{ color: "#8b949e", fontSize: 11, marginTop: 2 }}>Pilih unit yang ikut di kapal yang sama</div>
            </div>
            <button onClick={() => setMultiUnitModal(null)} style={{ background: "none", border: "none", color: "#8b949e", cursor: "pointer", fontSize: 18 }}>✕</button>
          </div>
          <div style={{ background: "#0d1117", borderRadius: 8, padding: "8px 12px", marginBottom: 10, fontSize: 11, color: "#60a5fa" }}>
            ⚓ {multiUnitModal.leg.kapal || "—"} &nbsp;|&nbsp; {multiUnitModal.leg.asal} → {multiUnitModal.leg.tujuan} &nbsp;|&nbsp; Marking: <b>{multiUnitModal.leg.marking || "—"}</b>
          </div>
          <input
            value={multiUnitSearch}
            onChange={e => setMultiUnitSearch(e.target.value)}
            placeholder="Cari nopol (B 9564) atau 5 digit rangka (21258)..."
            style={{ width: "100%", padding: "8px 10px", borderRadius: 7, border: "1px solid #30363d", background: "#0d1117", color: "#e6edf3", fontSize: 12, marginBottom: 10, boxSizing: "border-box" }}
          />
          {/* Counter + reset */}
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
            <div style={{ fontSize: 11, color: "#8b949e" }}>Dipilih: <b style={{ color: "#3fb950" }}>{multiUnitModal.selected.length} unit</b></div>
            {multiUnitModal.selected.length > 1 && (
              <button onClick={() => setMultiUnitModal(m => ({ ...m, selected: [m.selected[0]] }))}
                style={{ background: "none", border: "1px solid #f85149", borderRadius: 5, color: "#f85149", fontSize: 10, padding: "3px 8px", cursor: "pointer" }}>
                Reset Pilihan
              </button>
            )}
          </div>
          {/* Unit yang sedang dibuka — selalu masuk */}
          <div style={{ marginBottom: 10 }}>
            <div style={{ fontSize: 10, color: "#8b949e", marginBottom: 6, letterSpacing: 1 }}>UNIT AKTIF (otomatis masuk)</div>
            <div style={{ background: "#0d2a0d", border: "1px solid #238636", borderRadius: 7, padding: "8px 12px", fontSize: 12, color: "#3fb950" }}>
              ✓ {order?.nopol || order?.vehicle_type} &nbsp;·&nbsp; {order?.vehicle_type} &nbsp;·&nbsp; Rangka: {order?.no_rangka || "—"}
            </div>
          </div>
          {/* Pilih unit lain */}
          <div style={{ fontSize: 10, color: "#8b949e", marginBottom: 6, letterSpacing: 1 }}>TAMBAH UNIT LAIN</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 14 }}>
            {(() => {
              const selNopols = new Set(multiUnitModal.selected.map(s => s.nopol).filter(Boolean));
              const baseList = allOrders.filter(o => o.nopol && o.nopol !== order?.nopol);
              const q = multiUnitSearch.trim().toLowerCase().replace(/\s/g, "");
              const matchQ = (o) => {
                if (!q) return true;
                const nopol = (o.nopol || "").toLowerCase().replace(/\s/g, "");
                const rangka = (o.no_rangka || "").toLowerCase();
                return nopol.includes(q) || rangka.slice(-5).includes(q) || rangka.includes(q);
              };
              const selectedList = baseList.filter(o => selNopols.has(o.nopol));
              const unselectedList = baseList.filter(o => !selNopols.has(o.nopol) && matchQ(o));
              const renderItem = (o) => {
                const isSel = selNopols.has(o.nopol);
                return (
                  <div key={o.nopol} onClick={() => {
                    setMultiUnitModal(m => ({
                      ...m,
                      selected: isSel
                        ? m.selected.filter(s => s.nopol !== o.nopol)
                        : [...m.selected, { nopol: o.nopol, vehicle_type: o.vehicle_type, no_rangka: o.no_rangka, warna: o.warna }]
                    }));
                  }} style={{ cursor: "pointer", background: isSel ? "#0d2a0d" : "#0d1117", border: `1px solid ${isSel ? "#238636" : "#21262d"}`, borderRadius: 7, padding: "8px 12px", display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
                    <div>
                      <span style={{ color: isSel ? "#3fb950" : "#e6edf3", fontWeight: 700, fontSize: 12 }}>{o.nopol}</span>
                      <span style={{ color: "#8b949e", fontSize: 11, marginLeft: 8 }}>{o.vehicle_type}</span>
                      <div style={{ color: "#6e7681", fontSize: 10, marginTop: 2 }}>Rangka: {o.no_rangka || "—"} &nbsp;·&nbsp; {o.pelanggan || ""}</div>
                    </div>
                    <div style={{ fontSize: 16, color: isSel ? "#3fb950" : "#8b949e", fontWeight: 700 }}>{isSel ? "✓" : "+"}</div>
                  </div>
                );
              };
              return (
                <>
                  {selectedList.length > 0 && <div style={{ fontSize: 10, color: "#3fb950", marginBottom: 4, letterSpacing: 1, fontWeight: 700 }}>✓ SUDAH DIPILIH</div>}
                  {selectedList.map(renderItem)}
                  {unselectedList.length > 0 && <div style={{ fontSize: 10, color: "#8b949e", margin: "8px 0 4px", letterSpacing: 1 }}>{q ? "HASIL PENCARIAN" : "SEMUA ORDER"}</div>}
                  {unselectedList.map(renderItem)}
                  {selectedList.length === 0 && unselectedList.length === 0 && <div style={{ color: "#6e7681", fontSize: 12, textAlign: "center", padding: 16 }}>Tidak ada order ditemukan</div>}
                </>
              );
            })()}
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button onClick={() => setMultiUnitModal(null)} style={{ flex: 1, padding: "9px", borderRadius: 7, border: "1px solid #30363d", background: "none", color: "#8b949e", cursor: "pointer", fontSize: 12 }}>Batal</button>
            <button onClick={() => printKartuMuatMulti(multiUnitModal.leg, multiUnitModal.selected)}
              style={{ flex: 2, padding: "9px", borderRadius: 7, border: "none", background: "#1f6feb", color: "#fff", cursor: "pointer", fontSize: 12, fontWeight: 700 }}>
              🖨️ Cetak {multiUnitModal.selected.length} Unit
            </button>
          </div>
        </div>
      </div>
    )}

    {/* Lightbox foto */}
    {lightbox && (
      <div onClick={() => setLightbox(null)} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.9)", zIndex: 10000, display: "flex", alignItems: "center", justifyContent: "center", padding: 20, cursor: "zoom-out" }}>
        <img src={lightbox} alt="" style={{ maxWidth: "100%", maxHeight: "100%", borderRadius: 8 }} />
      </div>
    )}
    </>
  );
}

/* ── Tab: Rute Leg — kartu workflow per leg ── */
function RuteLegTab({ legs, setLeg, addLeg, nextLeg, delLeg, moveLeg, order, tripId, headers, detail, copiedLeg, copyLegLink, openMultiUnit, printKartuMuat,
  setKepala, addDriverRow, setDriverRow, delDriverRow, romb, rombBusy, rombCopied, copyRombLink, waRombLink, regenRomb, setJamClose, saveStatus }) {
  // Status simpan (dari autosave backend) — jangan pernah bilang "tersimpan"
  // kalau backend gagal (saveStatus === "error").
  const savedChip = saveStatus === "saving"
    ? { t: "· menyimpan…", c: "#e6b450" }
    : saveStatus === "error"
    ? { t: "· ⚠ belum tersimpan", c: "#f85149" }
    : saveStatus === "saved"
    ? { t: "· ✓ tersimpan", c: "#3fb950" }
    : null;
  // Defensive: legacy/trip baru bisa punya legs undefined/null; jangan sampai crash → white screen.
  const legList = Array.isArray(legs) ? legs : [];
  // Fallback aman kalau ada handler yang belum ke-pass (harusnya tidak, tapi biar tab tak pernah blank).
  const noop = () => {};
  setKepala = setKepala || noop; addDriverRow = addDriverRow || noop; setDriverRow = setDriverRow || noop; delDriverRow = delDriverRow || noop;
  copyRombLink = copyRombLink || noop; waRombLink = waRombLink || noop; regenRomb = regenRomb || noop; setJamClose = setJamClose || noop;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {legList.length === 0 && (
        <div style={{ textAlign: "center", padding: "28px 16px", border: "1px dashed #30363d", borderRadius: 12, color: "#8b949e" }}>
          <div style={{ fontSize: 26, marginBottom: 6 }}>🧭</div>
          <div style={{ fontSize: 13, fontWeight: 700, color: "#e6edf3" }}>Belum ada Route Leg</div>
          <div style={{ fontSize: 11, marginTop: 4 }}>Tambahkan leg pertama untuk mulai mengatur rute pengiriman.</div>
        </div>
      )}
      {legList.map((leg, i) => {
        const isKapal = leg.tipe && leg.tipe.startsWith("Kapal");
        const statusColor = LEG_STATUS_COLOR[leg.status] || LEG_STATUS_COLOR["Menunggu"];
        const albumStage = isKapal ? "kapal" : (i === 0 ? "asal" : (i === legs.length - 1 ? "tujuan" : null));
        const albumPhotos = albumStage ? (detail?.album?.[albumStage] || []) : [];

        return (
          <div key={i} style={{ background: "#0d1117", border: "1px solid #21262d", borderRadius: 12, overflow: "hidden" }}>
            {/* 1. Header */}
            <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "12px 16px", background: "#12161c", borderBottom: "1px solid #21262d" }}>
              <div style={{ width: 34, height: 34, borderRadius: 9, background: "#1c2128", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 17, flexShrink: 0 }}>{TIPE_ICON[leg.tipe] || "📦"}</div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <span style={{ fontSize: 13, fontWeight: 800, color: "#e6edf3" }}>Leg {i + 1} · {leg.tipe}</span>
                  <span style={{ fontSize: 10, fontWeight: 800, padding: "2px 8px", borderRadius: 10, background: statusColor.bg, color: statusColor.color, border: `1px solid ${statusColor.border}` }}>{leg.status}</span>
                </div>
                {leg.eta && <div style={{ fontSize: 10, color: "#8b949e", marginTop: 2 }}>ETA {new Date(leg.eta).toLocaleDateString("id-ID", { day: "2-digit", month: "short", year: "numeric" })}</div>}
              </div>
              <div style={{ display: "flex", gap: 4, flexShrink: 0 }}>
                <button onClick={() => moveLeg(i, -1)} disabled={i === 0} title="Naik" style={ICON_BTN}>↑</button>
                <button onClick={() => moveLeg(i, 1)} disabled={i === legs.length - 1} title="Turun" style={ICON_BTN}>↓</button>
                <button onClick={() => delLeg(i)} title="Hapus leg" style={{ ...ICON_BTN, color: "#f85149", borderColor: "#f85149" }}>✕</button>
              </div>
            </div>

            <div style={{ padding: 16 }}>
              {/* 2. Route */}
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 10 }}>
                <label style={MINI_LABEL}>Asal
                  <input style={MINI_INPUT} value={leg.asal} onChange={e => setLeg(i, { asal: e.target.value })} placeholder="Pelabuhan / Kota" />
                </label>
                <label style={MINI_LABEL}>Tujuan
                  <input style={MINI_INPUT} value={leg.tujuan} onChange={e => setLeg(i, { tujuan: e.target.value })} placeholder="Pelabuhan / Kota" />
                </label>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8, marginBottom: 14 }}>
                <label style={MINI_LABEL}>Tipe
                  <select style={MINI_INPUT} value={leg.tipe} onChange={e => setLeg(i, { tipe: e.target.value })}>
                    {LEG_TIPE.map(t => <option key={t}>{t}</option>)}
                  </select>
                </label>
                <label style={MINI_LABEL}>Status
                  <select style={MINI_INPUT} value={leg.status} onChange={e => setLeg(i, { status: e.target.value })}>
                    {LEG_STATUS.map(s => <option key={s}>{s}</option>)}
                  </select>
                  {leg.status === "Selesai" && (
                    <span style={{ display: "block", fontSize: 9.5, color: "#e6b450", marginTop: 3, lineHeight: 1.4 }} data-testid={`leg-selesai-note-${i}`}>
                      🔒 Semua link tugas leg ini (driver, pelabuhan, self drive) ditutup. Ganti status lagi untuk membukanya.
                    </span>
                  )}
                </label>
                <label style={MINI_LABEL}>ETA
                  <input type="date" style={MINI_INPUT} value={leg.eta} onChange={e => setLeg(i, { eta: e.target.value })} />
                </label>
              </div>

              {/* 4. Checklist + field khusus tipe */}
              {isKapal ? (
                <div style={{ background: "#0d1a2d", border: "1px solid #1f3a5a", borderRadius: 9, padding: 12, marginBottom: 12 }}>
                  <div style={{ fontSize: 10, color: "#60a5fa", fontWeight: 800, marginBottom: 8, letterSpacing: .5 }}>🚢 INFO KAPAL</div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 8 }}>
                    <label style={MINI_LABEL}>Nama Kapal
                      <input list="kapal-dl" style={MINI_INPUT} value={leg.kapal || ""} onChange={e => setLeg(i, { kapal: e.target.value })} placeholder="KM Mutiara Persada" />
                    </label>
                    <label style={MINI_LABEL}>Marking / Kode
                      <input style={MINI_INPUT} value={leg.marking || ""} onChange={e => setLeg(i, { marking: e.target.value })} placeholder="AAL-001" />
                    </label>
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 4 }}>
                    <label style={MINI_LABEL}>MMSI (paling akurat)
                      <input style={MINI_INPUT} value={leg.mmsi || ""} onChange={e => setLeg(i, { mmsi: e.target.value.replace(/\D/g, "").slice(0, 9) })} placeholder="cth: 525012345" inputMode="numeric" />
                    </label>
                    <label style={MINI_LABEL}>IMO (cadangan)
                      <input style={MINI_INPUT} value={leg.imo || ""} onChange={e => setLeg(i, { imo: e.target.value.replace(/\D/g, "").slice(0, 7) })} placeholder="cth: 9123456" inputMode="numeric" />
                    </label>
                  </div>
                  <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 4 }}>
                    {(leg.mmsi || leg.imo || String(leg.kapal || "").trim()) && (
                      <a href={vesselPublicUrl(leg)} target="_blank" rel="noreferrer" style={{ fontSize: 12, color: "#58a6ff", fontWeight: 700, textDecoration: "none", padding: "4px 6px", whiteSpace: "nowrap" }}>🚢 Cek posisi kapal</a>
                    )}
                  </div>
                  <div style={{ fontSize: 10, color: "#3fb950", marginBottom: 8 }}>ⓘ ETA & tanggal Sandar otomatis dari jaringan AIS — tidak perlu diisi manual. Cukup isi MMSI/IMO kapal.</div>
                  <div style={{ fontSize: 10, color: "#6e7681", marginBottom: 8 }}>MMSI paling akurat untuk posisi live (lihat di FindShip). IMO/nama sebagai cadangan. Cukup isi salah satu.</div>
                  <label style={{ ...MINI_LABEL, display: "block", marginBottom: 8 }}>Status Kapal (notif kecil ke pelanggan)
                    <select style={MINI_INPUT} value={leg.kapal_status || ""} onChange={e => setLeg(i, { kapal_status: e.target.value, kapal_status_ts: e.target.value ? new Date().toISOString() : "" })}>
                      <option value="">— belum ada —</option>
                      <option value="menunggu_jadwal">🕓 Menunggu jadwal kapal</option>
                      <option value="menunggu_muat">⏳ Menunggu muat (antre space)</option>
                      <option value="belum_termuat">⚠️ Belum termuat — tunggu kapal berikutnya</option>
                      <option value="berangkat">🚢 Berangkat menuju tujuan</option>
                      <option value="berlabuh">⚓ Berlabuh di tujuan</option>
                      <option value="sandar">🛳️ Sandar di tujuan</option>
                      <option value="bongkar">📦 Bongkar muatan</option>
                    </select>
                  </label>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 6 }}>
                    <label style={MINI_LABEL}>Koordinator Kapal
                      <input style={MINI_INPUT} value={leg.kord_kapal || ""} onChange={e => setLeg(i, { kord_kapal: e.target.value })} placeholder="Nama" />
                    </label>
                    <label style={MINI_LABEL}>HP Koordinator
                      <input style={MINI_INPUT} value={leg.kord_kapal_hp || ""} onChange={e => setLeg(i, { kord_kapal_hp: e.target.value })} placeholder="08xx-xxxx" />
                    </label>
                  </div>
                  <Checklist items={[
                    { done: !!leg.kapal, label: "Nama kapal diisi" },
                    { done: !!leg.marking, label: "Marking / kode ekspedisi diisi" },
                    { done: albumPhotos.length > 0, label: `Foto di kapal (${albumPhotos.length})` },
                  ]} />
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginTop: 4 }}>
                    <button type="button" onClick={() => printKartuMuat(leg, order)} style={SOLID_BTN_BLUE}>🖨️ Kartu Muat (1 Unit)</button>
                    <button type="button" onClick={() => openMultiUnit(leg)} style={GHOST_BTN_BLUE}>📋 Kartu Muat Multi Unit</button>
                  </div>
                  {/* 6. Link tugas — leg antar-pulau: petugas kapal + pelabuhan */}
                  <div style={{ marginTop: 10, padding: "10px 12px", background: "#0a1628", border: "1px solid #1f3a5a", borderRadius: 7 }}>
                    <div style={{ fontSize: 10, color: "#60a5fa", fontWeight: 700, marginBottom: 3 }}>LINK TUGAS LEG {i + 1} (ANTAR PULAU)</div>
                    <div style={{ fontSize: 9.5, color: "#4a6fa5", marginBottom: 8 }}>Tiap peran link beda & ter-scope. Isi nama petugas di blok 👷 di atas dulu.</div>
                    <div style={{ display: "grid", gap: 6 }}>
                      <button type="button" onClick={() => copyLegLink(leg, i, "kapal")} disabled={!tripId}
                        style={{ ...SOLID_BTN_BLUE, width: "100%", background: copiedLeg === `${i}-kapal` ? "#2ea043" : "#1f6feb" }}>
                        {copiedLeg === `${i}-kapal` ? "✓ Tersalin!" : "🚢 Link Petugas Kapal"}
                      </button>
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
                        <button type="button" onClick={() => copyLegLink(leg, i, "pelabuhan_asal")} disabled={!tripId}
                          style={{ ...GHOST_BTN_BLUE, background: copiedLeg === `${i}-pelabuhan_asal` ? "#2ea043" : "transparent", color: copiedLeg === `${i}-pelabuhan_asal` ? "#fff" : "#60a5fa" }}>
                          {copiedLeg === `${i}-pelabuhan_asal` ? "✓" : "⚓ Pelabuhan Asal"}
                        </button>
                        <button type="button" onClick={() => copyLegLink(leg, i, "pelabuhan_tujuan")} disabled={!tripId}
                          style={{ ...GHOST_BTN_BLUE, background: copiedLeg === `${i}-pelabuhan_tujuan` ? "#2ea043" : "transparent", color: copiedLeg === `${i}-pelabuhan_tujuan` ? "#fff" : "#60a5fa" }}>
                          {copiedLeg === `${i}-pelabuhan_tujuan` ? "✓" : "⚓ Pelabuhan Tujuan"}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <div style={{ background: "#0a1628", border: "1px solid #1f3a5a", borderRadius: 9, padding: 12, marginBottom: 12 }}>
                  <div style={{ fontSize: 10, color: "#60a5fa", fontWeight: 800, marginBottom: 8, letterSpacing: .5 }}>🚗 DRIVER</div>
                  <DriverAutocomplete
                    value={leg.driver || ""}
                    hp={leg.driver_hp || ""}
                    onChange={(val) => setLeg(i, { driver: val })}
                    onSelect={(nama, hp) => setLeg(i, { driver: nama, driver_hp: hp })}
                    headers={headers}
                  />
                  {/* ── KEPALA ROMBONGAN (assignment per Leg, bukan sekadar teks) ── */}
                  <div style={{ marginTop: 10, padding: "10px 12px", background: "#12200f", border: "1px solid #2f5a1f", borderRadius: 8 }}>
                    <div style={{ fontSize: 10, color: "#7ee06b", fontWeight: 800, marginBottom: 8, letterSpacing: .5 }}>🧑‍✈️ SUPPLIER
                      {savedChip && <span style={{ marginLeft: 8, color: savedChip.c, fontWeight: 700 }}>{savedChip.t}</span>}
                    </div>
                    <div style={{ display: "grid", gridTemplateColumns: "1.4fr 1fr", gap: 8 }}>
                      <div>
                        <div style={MINI_LABEL}>Cari / pilih (dari master driver)</div>
                        <DriverAutocomplete
                          value={leg.kepala_rombongan ? (leg.kepala_rombongan.nama || "") : (leg.kord_bayangan || "")}
                          hp={leg.kepala_rombongan ? (leg.kepala_rombongan.hp || "") : (leg.kord_bayangan_hp || "")}
                          onChange={(val) => setKepala(i, { nama: val })}
                          onSelect={(nama, hp, id) => setKepala(i, { nama, hp, ref_id: id || null })}
                          headers={headers}
                        />
                      </div>
                      <label style={MINI_LABEL}>No. HP <span style={{ fontWeight: 400, color: "#6b8f5e" }}>(bisa diedit)</span>
                        <SmartText style={MINI_INPUT} value={leg.kepala_rombongan ? (leg.kepala_rombongan.hp || "") : (leg.kord_bayangan_hp || "")} onChange={(v) => setKepala(i, { hp: v })} placeholder="08xx-xxxx" testid={`leg-kepala-hp-${i}`} />
                      </label>
                    </div>
                    <LegSupplierFields index={i} headers={headers} hint={leg.kepala_rombongan ? (leg.kepala_rombongan.nama || "") : (leg.kord_bayangan || "")} info={leg.supplier_info} onChange={(patch) => setLeg(i, { supplier_info: { ...(leg.supplier_info || {}), ...patch } })} />
                    {/* ── Command Center Kepala Rombongan: 1 link untuk seluruh perjalanan ── */}
                    <div style={{ marginTop: 10, borderTop: "1px solid #2f5a1f", paddingTop: 8 }}>
                      <div style={{ fontSize: 9.5, color: "#7ee06b", fontWeight: 700, marginBottom: 6 }}>🎯 COMMAND CENTER (1 link utk seluruh perjalanan)</div>
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6, marginBottom: 6 }}>
                        <button type="button" disabled={!tripId || rombBusy} onClick={() => copyRombLink(leg)}
                          style={{ ...SOLID_BTN_BLUE, background: rombCopied ? "#2ea043" : "#1f6feb", opacity: (!tripId || rombBusy) ? 0.6 : 1 }}>
                          {rombCopied ? "✓ Tersalin!" : "🔗 Salin Link Kepala Rombongan"}
                        </button>
                        <button type="button" disabled={!tripId || rombBusy} onClick={() => waRombLink(leg)}
                          style={{ ...GHOST_BTN_BLUE, color: "#25d366", borderColor: "#1f6f43", opacity: (!tripId || rombBusy) ? 0.6 : 1 }}>
                          💬 Kirim WhatsApp
                        </button>
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                        <label style={{ ...MINI_LABEL, margin: 0 }}>Jam close report harian
                          <input style={{ ...MINI_INPUT, width: 100 }} type="time" value={(romb && romb.jam_close) || "20:00"} onChange={(e) => setJamClose(e.target.value)} />
                        </label>
                        {romb && romb.token && <span style={{ fontSize: 9.5, color: romb.active ? "#3fb950" : "#f85149" }}>{romb.active ? "● Link aktif" : "○ Link nonaktif"}</span>}
                        {romb && romb.token && <button type="button" onClick={regenRomb} style={{ background: "none", border: "none", color: "#8b949e", fontSize: 9.5, cursor: "pointer", textDecoration: "underline" }}>Ganti kepala / regenerate</button>}
                      </div>
                      <div style={{ fontSize: 9, color: "#6b8f5e", marginTop: 5 }}>Link ini stabil sepanjang trip — tambah Leg tidak mengubah link. Driver tetap punya link sendiri. Tidak ada auto-blast; kirim manual.</div>
                    </div>
                  </div>

                  {/* ── DRIVER / UNIT ROMBONGAN (anggota, boleh lebih dari 1) ── */}
                  <div style={{ marginTop: 10, padding: "10px 12px", background: "#0a1628", border: "1px solid #1f3a5a", borderRadius: 8 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                      <div style={{ fontSize: 10, color: "#60a5fa", fontWeight: 800, letterSpacing: .5 }}>🚚 DRIVER / UNIT ROMBONGAN {(leg.drivers || []).length > 0 ? `(${leg.drivers.length})` : ""}
                        {savedChip && <span style={{ marginLeft: 6, color: savedChip.c, fontWeight: 700 }}>{savedChip.t}</span>}
                      </div>
                      <button type="button" onClick={() => addDriverRow(i)} style={{ ...GHOST_BTN_BLUE, fontSize: 11, padding: "4px 10px" }}>+ Tambah Driver / Unit</button>
                    </div>
                    {(leg.drivers || []).length === 0 && <div style={{ fontSize: 10.5, color: "#4a6fa5" }}>Buat rombongan multi-unit, tambah anggota di sini. Self drive 1 driver cukup pakai blok 🚗 DRIVER di atas.</div>}
                    {(leg.drivers || []).map((d, di) => (
                      <div key={d.id || di} style={{ border: "1px solid #21344d", borderRadius: 7, padding: 8, marginBottom: 6 }}>
                        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6, marginBottom: 6 }}>
                          <label style={MINI_LABEL}>Unit / Nopol
                            <SmartText style={MINI_INPUT} value={d.unit || ""} onChange={(v) => setDriverRow(i, di, { unit: v })} placeholder="mis. B 1234 XYZ" upper />
                          </label>
                          <label style={MINI_LABEL}>Status
                            <select style={MINI_INPUT} value={d.status || "Menunggu"} onChange={e => setDriverRow(i, di, { status: e.target.value })}>
                              <option>Menunggu</option><option>Berangkat</option><option>Tiba</option><option>Selesai</option>
                            </select>
                          </label>
                        </div>
                        <div style={{ display: "grid", gridTemplateColumns: "1.4fr 1fr", gap: 6, alignItems: "end" }}>
                          <div>
                            <div style={MINI_LABEL}>Driver (master)</div>
                            <DriverAutocomplete value={d.driver || ""} hp={d.hp || ""} onChange={(val) => setDriverRow(i, di, { driver: val })} onSelect={(nama, hp, id) => setDriverRow(i, di, { driver: nama, hp, ref_id: id || null })} headers={headers} />
                          </div>
                          <label style={MINI_LABEL}>HP
                            <SmartText style={MINI_INPUT} value={d.hp || ""} onChange={(v) => setDriverRow(i, di, { hp: v })} placeholder="08xx-xxxx" />
                          </label>
                        </div>
                        <div style={{ textAlign: "right", marginTop: 4 }}>
                          <button type="button" onClick={() => delDriverRow(i, di)} style={{ background: "none", border: "none", color: "#f85149", fontSize: 10.5, cursor: "pointer", fontWeight: 700 }}>Hapus anggota</button>
                        </div>
                      </div>
                    ))}
                  </div>
                  <Checklist items={[
                    { done: !!leg.driver, label: "Driver ditugaskan" },
                    { done: (detail?.daily_count || 0) > 0, label: `Checkpoint harian terisi (${detail?.daily_count || 0})` },
                    { done: albumPhotos.length > 0, label: `Foto ${albumStage === "asal" ? "asal" : "tujuan"} (${albumPhotos.length})` },
                  ]} />
                  {/* 6. Link driver — pilih PERAN eksplisit biar checklist pas & nggak ketuker */}
                  <div style={{ marginTop: 6, padding: "10px 12px", background: "#0d1117", border: "1px solid #21262d", borderRadius: 7 }}>
                    <div style={{ fontSize: 10, color: "#8b949e", fontWeight: 700, marginBottom: 3 }}>LINK DRIVER LEG {i + 1}</div>
                    <div style={{ fontSize: 9.5, color: "#6b7688", marginBottom: 8, lineHeight: 1.4 }}>
                      Pilih peran → checklist otomatis nyesuaiin. <b>Self Drive full</b> = 1 driver asal→tujuan (nyebrang sendiri). <b>Driver Asal</b>/<b>Tujuan</b> = buat rute kapal/antar-pulau.
                    </div>
                    <label style={{ ...MINI_LABEL, marginBottom: 8 }}>Estimasi maks. hari Driver Tujuan (mis. Makassar–Manado = 4)
                      <input type="number" min="1" max="60" inputMode="numeric" value={leg.batas_hari || ""} onChange={(e) => setLeg(i, { batas_hari: e.target.value.replace(/[^0-9]/g, "").slice(0, 2) })}
                        placeholder="kosong = tanpa batas" style={{ ...MINI_INPUT, maxWidth: 160 }} data-testid={`inp-batas-hari-${i}`} />
                      <span style={{ display: "block", fontSize: 9.5, color: "#6b7688", marginTop: 2, lineHeight: 1.4 }}>Dihitung sejak mobil diterima driver tujuan. Bisa diubah kapan saja, link yang sudah dikirim ikut berubah. Driver Tujuan: terima mobil 1 jepret, lalu 1 checkpoint per hari jam 08.00–16.00.</span>
                    </label>
                    <div style={{ display: "grid", gap: 6 }}>
                      <button type="button" onClick={() => copyLegLink(leg, i, "driver_full")} disabled={!tripId}
                        style={{ ...SOLID_BTN_BLUE, width: "100%", background: copiedLeg === `${i}-driver_full` ? "#2ea043" : "#1f6feb" }}>
                        {copiedLeg === `${i}-driver_full` ? "✓ Tersalin!" : "🔗 Link Self Drive (full: asal→tujuan)"}
                      </button>
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
                        <button type="button" onClick={() => copyLegLink(leg, i, "driver_asal")} disabled={!tripId}
                          style={{ ...GHOST_BTN_BLUE, background: copiedLeg === `${i}-driver_asal` ? "#2ea043" : "transparent", color: copiedLeg === `${i}-driver_asal` ? "#fff" : "#60a5fa" }}>
                          {copiedLeg === `${i}-driver_asal` ? "✓ Tersalin" : "📍 Driver Asal"}
                        </button>
                        <button type="button" onClick={() => copyLegLink(leg, i, "driver_tujuan")} disabled={!tripId}
                          style={{ ...GHOST_BTN_BLUE, background: copiedLeg === `${i}-driver_tujuan` ? "#2ea043" : "transparent", color: copiedLeg === `${i}-driver_tujuan` ? "#fff" : "#60a5fa" }}>
                          {copiedLeg === `${i}-driver_tujuan` ? "✓ Tersalin" : "🏁 Driver Tujuan"}
                        </button>
                      </div>
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
                        <button type="button" onClick={() => copyLegLink(leg, i, "pelabuhan_asal")} disabled={!tripId}
                          style={{ ...GHOST_BTN_BLUE, fontSize: 11, background: copiedLeg === `${i}-pelabuhan_asal` ? "#2ea043" : "transparent", color: copiedLeg === `${i}-pelabuhan_asal` ? "#fff" : "#8b949e" }}>
                          {copiedLeg === `${i}-pelabuhan_asal` ? "✓" : "⚓ Pelabuhan Asal"}
                        </button>
                        <button type="button" onClick={() => copyLegLink(leg, i, "pelabuhan_tujuan")} disabled={!tripId}
                          style={{ ...GHOST_BTN_BLUE, fontSize: 11, background: copiedLeg === `${i}-pelabuhan_tujuan` ? "#2ea043" : "transparent", color: copiedLeg === `${i}-pelabuhan_tujuan` ? "#fff" : "#8b949e" }}>
                          {copiedLeg === `${i}-pelabuhan_tujuan` ? "✓" : "⚓ Pelabuhan Tujuan"}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* 5. Galeri mini leg ini */}
              {albumStage && (
                <div style={{ marginBottom: 12 }}>
                  <div style={{ fontSize: 10, color: "#8b949e", fontWeight: 700, marginBottom: 6, letterSpacing: .5 }}>GALERI ({albumPhotos.length})</div>
                  {albumPhotos.length === 0 ? (
                    <div style={{ fontSize: 11, color: "#484f58", padding: "4px 0" }}>Belum ada foto.</div>
                  ) : (
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                      {albumPhotos.slice(0, 4).map((p, pi) => (
                        isPdfUrl(p.url)
                          ? <a key={pi} href={resolveTripUrl(p.url)} target="_blank" rel="noreferrer" title="Buka PDF" style={{ width: 56, height: 56, borderRadius: 7, border: "1px solid #21262d", background: "#0d1117", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 22, textDecoration: "none" }}>📕</a>
                          : <img key={pi} src={resolveTripUrl(p.url)} alt="" style={{ width: 56, height: 56, borderRadius: 7, objectFit: "cover", border: "1px solid #21262d" }} />
                      ))}
                      {albumPhotos.length > 4 && (
                        <div style={{ width: 56, height: 56, borderRadius: 7, background: "#0d1117", border: "1px solid #21262d", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11, color: "#8b949e", fontWeight: 700 }}>
                          +{albumPhotos.length - 4}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* 7. Catatan Leg */}
              <label style={MINI_LABEL}>Catatan Leg
                <textarea style={{ ...MINI_INPUT, minHeight: 50, resize: "vertical", fontFamily: "inherit" }} value={leg.catatan || ""} onChange={e => setLeg(i, { catatan: e.target.value })} placeholder="Catatan tambahan buat leg ini (opsional)" />
              </label>
            </div>
          </div>
        );
      })}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
        <button onClick={addLeg} style={{ padding: "10px", border: "1px dashed #30363d", borderRadius: 9, background: "none", color: "#8b949e", cursor: "pointer", fontSize: 12, fontWeight: 700 }}>+ Tambah Leg</button>
        <button onClick={nextLeg} disabled={!tripId} title="Bikin tahap berikutnya (asal = tujuan leg terakhir), histori tetap" style={{ padding: "10px", border: "none", borderRadius: 9, background: "#1f6feb", color: "#fff", cursor: "pointer", fontSize: 12, fontWeight: 800 }}>➡️ Lanjutkan Tahap Berikutnya</button>
      </div>
    </div>
  );
}

/* ── Tab: Petugas — Trip → Route Leg → Petugas → Checkpoint → Foto (Fase 3) ──
   Kartu status link tugas (Fase 2) + tombol Salin/WA/Nonaktifkan/Buat Ulang,
   plus checkpoint terstruktur per leg (foto + GPS + waktu). */
function PetugasTaskTab({ tripId, headers }) {
  const [tasks, setTasks] = useState([]);
  const [cps, setCps] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [copied, setCopied] = useState("");

  const load = useCallback(async () => {
    if (!tripId) { setLoading(false); return; }
    setLoading(true);
    try {
      const [a, b] = await Promise.all([
        axios.get(`${API}/admin/leg-tasks`, { params: { trip_id: tripId }, headers }),
        axios.get(`${API}/admin/trips/${tripId}/leg-checkpoints`, { headers }),
      ]);
      setTasks(a.data?.items || []);
      setCps(b.data?.items || []);
    } catch { /* diamkan */ }
    setLoading(false);
  }, [tripId, headers]);
  useEffect(() => { load(); }, [load]);

  const linkOf = (tk) => `${window.location.origin}/task/${tk}`;
  const salin = async (tk) => { try { await navigator.clipboard.writeText(linkOf(tk)); setCopied(tk); setTimeout(() => setCopied(""), 1600); } catch {} };
  const waShare = (t) => {
    const txt = pesanLinkTugas({ nama: t.petugas_nama, units: t.units, link: linkOf(t.token) });
    const hp = (t.petugas_hp || "").replace(/\D/g, "").replace(/^0/, "62");
    window.open(hp ? `https://wa.me/${hp}?text=${encodeURIComponent(txt)}` : `https://wa.me/?text=${encodeURIComponent(txt)}`, "_blank");
  };
  const nonaktif = async (tk) => { if (!window.confirm("Nonaktifkan link tugas ini? Petugas nggak bisa buka lagi.")) return; setBusy(tk); try { await axios.post(`${API}/admin/leg-tasks/${tk}/disable`, {}, { headers }); await load(); } catch {} setBusy(""); };
  const buatUlang = async (tk) => { if (!window.confirm("Buat ulang link? Link lama mati, isi tugas tetap.")) return; setBusy(tk); try { await axios.post(`${API}/admin/leg-tasks/${tk}/regen`, {}, { headers }); await load(); } catch {} setBusy(""); };

  const fmtTs = (s) => { if (!s) return "—"; try { return new Date(s).toLocaleString("id-ID", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }); } catch { return s; } };

  if (loading) return <div style={{ padding: 30, textAlign: "center", color: "#8b949e" }}>Memuat petugas…</div>;
  if (tasks.length === 0) return (
    <div style={{ padding: 30, textAlign: "center", color: "#8b949e" }}>
      Belum ada link tugas petugas.<br /><span style={{ fontSize: 11, color: "#6b7688" }}>Bikin di tab <b>Rute Leg</b> → assign petugas → Salin Link Tugas.</span>
    </div>
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {tasks.map((t) => {
        const meta = TASK_STATUS_META[t.status] || TASK_STATUS_META.belum_dibuka;
        const done = (t.checklist || []).filter((c) => c.done).length;
        const total = (t.checklist || []).length;
        const legCps = cps.filter((c) => c.leg_index === t.leg_index || (t.route_leg_id && c.route_leg_id === t.route_leg_id));
        return (
          <div key={t.token} style={{ background: "#0d1117", border: "1px solid #21262d", borderRadius: 12, overflow: "hidden" }}>
            {/* header */}
            <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "12px 14px", background: "#12161c", borderBottom: "1px solid #21262d", flexWrap: "wrap" }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <span style={{ fontSize: 13, fontWeight: 800, color: "#e6edf3" }}>Leg {(t.leg_index ?? 0) + 1} · {t.jenis || "—"}</span>
                  <span style={{ fontSize: 10, fontWeight: 800, padding: "2px 8px", borderRadius: 10, background: meta.bg, color: meta.c }}>{meta.t}</span>
                </div>
                <div style={{ fontSize: 11, color: "#8b949e", marginTop: 3 }}>
                  👷 {t.petugas_nama || "—"}{t.petugas_hp ? ` · ${t.petugas_hp}` : ""}{t.tipe_petugas ? ` · ${t.tipe_petugas}` : ""}
                </div>
                <div style={{ fontSize: 10.5, color: "#6b7688", marginTop: 2 }}>Checklist: {done}/{total} · Dibuka: {fmtTs(t.opened_at)}</div>
                {t.batas_hari && (
                  <div style={{ fontSize: 11, marginTop: 4, fontWeight: 700, color: t.terlambat ? "#f85149" : "#8b949e" }} data-testid="admin-batas-tiba">
                    {t.batas_tanggal
                      ? `${t.terlambat ? "⚠️ LEWAT BATAS" : "🗓 Batas tiba"}: ${t.batas_tanggal}${t.terlambat ? ` (terlambat ${Math.abs(t.sisa_hari)} hari)` : ` (sisa ${t.sisa_hari} hari)`}`
                      : `🗓 Batas ${t.batas_hari} hari sejak mobil diterima (belum diterima)`}
                  </div>
                )}
              </div>
            </div>
            {/* actions */}
            <div style={{ display: "flex", gap: 6, padding: "10px 14px", flexWrap: "wrap" }}>
              <button onClick={() => salin(t.token)} disabled={t.disabled} style={{ ...SOLID_BTN_BLUE, flex: "1 1 120px", background: copied === t.token ? "#2ea043" : "#1f6feb", opacity: t.disabled ? 0.5 : 1 }}>{copied === t.token ? "✓ Tersalin" : "🔗 Salin Link"}</button>
              <button onClick={() => waShare(t)} disabled={t.disabled} style={{ ...GHOST_BTN_BLUE, flex: "1 1 110px", opacity: t.disabled ? 0.5 : 1 }}>💬 WhatsApp</button>
              {!t.disabled
                ? <button onClick={() => nonaktif(t.token)} disabled={busy === t.token} style={{ flex: "1 1 120px", padding: "8px", borderRadius: 7, background: "transparent", border: "1px solid #5a1d1d", color: "#f85149", cursor: "pointer", fontSize: 11, fontWeight: 700 }}>{busy === t.token ? "…" : "⛔ Nonaktifkan"}</button>
                : <button onClick={() => buatUlang(t.token)} disabled={busy === t.token} style={{ flex: "1 1 120px", padding: "8px", borderRadius: 7, background: "transparent", border: "1px solid #7a5c14", color: "#EF9F27", cursor: "pointer", fontSize: 11, fontWeight: 700 }}>{busy === t.token ? "…" : "♻️ Buat Ulang"}</button>}
            </div>
            {/* serah terima indikator — leg selesai → admin bisa lanjut aktifkan leg berikutnya (jangan auto) */}
            {t.status === "selesai" && (
              <div style={{ margin: "0 14px 10px", padding: "8px 12px", background: "#0d2a10", border: "1px solid #238636", borderRadius: 8, fontSize: 11.5, color: "#3fb950", fontWeight: 700 }}>
                ✓ Serah terima leg ini SELESAI — silakan aktifkan / buat link leg berikutnya secara manual.
              </div>
            )}
            {/* input dari petugas (kapal/voyage/ETD/ETA/penerima/ttd) */}
            {(() => {
              const x = t.extra_inputs || {};
              const rows = [
                ["Nama Kapal", x.nama_kapal], ["Voyage", x.voyage],
                ["Estimasi Berangkat", x.etd], ["Estimasi Tiba", x.eta],
                ["Nama Penerima", x.penerima_nama], ["No. HP Penerima", x.penerima_hp],
              ].filter(([, v]) => v);
              if (!rows.length && !x.penerima_ttd) return null;
              return (
                <div style={{ margin: "0 14px 10px", padding: "8px 12px", background: "#12161c", border: "1px solid #21262d", borderRadius: 8 }}>
                  <div style={{ fontSize: 10, color: "#8b949e", fontWeight: 700, marginBottom: 6, letterSpacing: .5 }}>INPUT PETUGAS</div>
                  {rows.map(([k, v]) => (
                    <div key={k} style={{ display: "flex", justifyContent: "space-between", gap: 10, fontSize: 11.5, padding: "2px 0" }}>
                      <span style={{ color: "#8b949e" }}>{k}</span><span style={{ color: "#e6edf3", fontWeight: 700, textAlign: "right" }}>{v}</span>
                    </div>
                  ))}
                  {x.penerima_ttd && (
                    <div style={{ marginTop: 6 }}>
                      <div style={{ fontSize: 10, color: "#8b949e", marginBottom: 3 }}>Tanda Tangan Penerima</div>
                      <img src={x.penerima_ttd} alt="ttd" style={{ maxWidth: 200, background: "#fff", borderRadius: 6, border: "1px solid #21262d" }} />
                    </div>
                  )}
                </div>
              );
            })()}
            {/* checkpoints */}
            <div style={{ padding: "0 14px 14px" }}>
              <div style={{ fontSize: 10, color: "#8b949e", fontWeight: 700, marginBottom: 6, letterSpacing: .5 }}>CHECKPOINT ({legCps.length})</div>
              {legCps.length === 0 ? (
                <div style={{ fontSize: 11, color: "#484f58" }}>Belum ada foto dari petugas.</div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {legCps.map((c) => (
                    <div key={c.checkpoint_id} style={{ display: "flex", gap: 10, alignItems: "flex-start", background: "#12161c", border: "1px solid #21262d", borderRadius: 8, padding: 8 }}>
                      {c.url && <img src={resolveTripUrl(c.url)} alt="" style={{ width: 54, height: 54, borderRadius: 7, objectFit: "cover", border: "1px solid #21262d", flexShrink: 0 }} />}
                      <div style={{ flex: 1, minWidth: 0, fontSize: 11 }}>
                        <div style={{ color: "#c9d1d9" }}>{fmtTs(c.ts)}{c.catatan ? ` · ${c.catatan}` : ""}</div>
                        {c.lat != null && c.lng != null
                          ? <a href={`https://www.google.com/maps?q=${c.lat},${c.lng}`} target="_blank" rel="noreferrer" style={{ fontSize: 10, color: "#60a5fa", marginTop: 3, display: "inline-block" }}>📍 {parseFloat(c.lat).toFixed(4)}, {parseFloat(c.lng).toFixed(4)} · Buka Maps</a>
                          : <div style={{ fontSize: 10, color: "#6b7688", marginTop: 3 }}>📍 Lokasi tidak tersedia</div>}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/* ── Tab: Foto — galeri per stage (asal/kapal/tujuan/dokumen) ── */
function FotoTab({ detail, loading, onView, onDelete }) {
  if (loading) return <TabSkeleton />;
  if (!detail) return <TabEmpty text="Data foto belum tersedia." />;
  const album = detail.album || {};
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      {ALBUM_STAGES.map(stage => {
        const photos = album[stage.key] || [];
        return (
          <div key={stage.key}>
            <div style={{ fontSize: 12, fontWeight: 800, color: "#e6edf3", marginBottom: 8 }}>{stage.icon} {stage.label} <span style={{ color: "#8b949e", fontWeight: 600 }}>({photos.length})</span></div>
            {photos.length === 0 ? (
              <div style={{ fontSize: 11, color: "#484f58" }}>Belum ada foto.</div>
            ) : (
              <div className="keep-grid" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(90px, 1fr))", gap: 8 }}>
                {photos.map((p, i) => (
                  <div key={i} style={{ position: "relative" }}>
                    {isPdfUrl(p.url)
                      ? <a href={resolveTripUrl(p.url)} target="_blank" rel="noreferrer" title="Buka PDF" style={{ width: "100%", aspectRatio: "1", borderRadius: 8, border: "1px solid #21262d", background: "#0d1117", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 26, textDecoration: "none" }}>📕</a>
                      : <img src={resolveTripUrl(p.url)} alt="" onClick={() => onView(resolveTripUrl(p.url))} style={{ width: "100%", aspectRatio: "1", borderRadius: 8, objectFit: "cover", border: "1px solid #21262d", cursor: "pointer" }} />}
                    {onDelete && <button onClick={(e) => { e.stopPropagation(); onDelete(stage.key, p.id); }} title="Hapus foto" style={{ position: "absolute", top: 4, right: 4, width: 24, height: 24, borderRadius: 6, border: "none", background: "rgba(180,30,30,.92)", color: "#fff", fontSize: 12, cursor: "pointer", lineHeight: 1 }}>🗑</button>}
                    {p.catatan && <div style={{ fontSize: 9.5, color: "#c9d1d9", marginTop: 3, lineHeight: 1.3, wordBreak: "break-word" }} title={p.catatan}>📝 {p.catatan}</div>}
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

/* ── Tab: Checkpoint — timeline checkpoint harian ── */
function CheckpointTab({ detail, loading, onView }) {
  if (loading) return <TabSkeleton />;
  if (!detail) return <TabEmpty text="Data checkpoint belum tersedia." />;
  const cps = [...(detail.daily_checkpoints || [])].reverse();
  if (cps.length === 0) return <TabEmpty text="Belum ada checkpoint harian." />;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      {cps.map((cp, i) => (
        <div key={cp.id || i} style={{ display: "flex", gap: 12, background: "#0d1117", border: "1px solid #21262d", borderRadius: 10, padding: 12 }}>
          {cp.url ? (
            <img onClick={() => onView(resolveTripUrl(cp.url))} src={resolveTripUrl(cp.url)} alt="" style={{ width: 56, height: 56, borderRadius: 8, objectFit: "cover", flexShrink: 0, cursor: "pointer" }} />
          ) : (
            <div style={{ width: 56, height: 56, borderRadius: 8, background: "#161b22", flexShrink: 0 }} />
          )}
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              {cp.status && <span style={{ fontSize: 10, fontWeight: 800, padding: "2px 8px", borderRadius: 10, background: "#0d2340", color: "#60a5fa", border: "1px solid #1f6feb" }}>{cp.status}</span>}
              <span style={{ fontSize: 11, color: "#8b949e" }}>{fmtTs(cp.ts || cp.timestamp || cp.created_at)}</span>
            </div>
            {cp.catatan && <div style={{ fontSize: 11, color: "#c9d1d9", marginTop: 5 }}>{cp.catatan}</div>}
            {cp.lat != null && cp.lng != null && (
              <a href={`https://www.google.com/maps?q=${cp.lat},${cp.lng}`} target="_blank" rel="noreferrer" style={{ fontSize: 10, color: "#60a5fa", marginTop: 5, display: "inline-block" }}>
                📍 {parseFloat(cp.lat).toFixed(4)}, {parseFloat(cp.lng).toFixed(4)} · Buka Maps
              </a>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

/* ── Tab: Dokumen — BASTK + Resi ── */
function DokumenTab({ detail, loading, onDeleteBastk, onDeleteResi }) {
  if (loading) return <TabSkeleton />;
  if (!detail) return <TabEmpty text="Data dokumen belum tersedia." />;
  const bastk = detail.handover?.bastk || [];
  const resi = detail.handover?.resi;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <div>
        <div style={{ fontSize: 12, fontWeight: 800, color: "#e6edf3", marginBottom: 8 }}>📄 BASTK <span style={{ color: "#8b949e", fontWeight: 600 }}>({bastk.length})</span></div>
        {bastk.length === 0 ? <div style={{ fontSize: 11, color: "#484f58" }}>Belum ada dokumen BASTK.</div> : (
          <div className="keep-grid" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(90px, 1fr))", gap: 8 }}>
            {bastk.map((b, i) => {
              const isPdf = /\.pdf$/i.test(b.url || "");
              return (
                <div key={i} style={{ position: "relative" }}>
                  <a href={resolveTripUrl(b.url)} target="_blank" rel="noreferrer" style={{ textDecoration: "none" }}>
                    {isPdf ? (
                      <div style={{ width: "100%", aspectRatio: "1", borderRadius: 8, border: "1px solid #21262d", background: "#0d1117", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 22 }}>📕</div>
                    ) : (
                      <img src={resolveTripUrl(b.url)} alt="" style={{ width: "100%", aspectRatio: "1", borderRadius: 8, objectFit: "cover", border: "1px solid #21262d" }} />
                    )}
                  </a>
                  {onDeleteBastk && <button onClick={(e) => { e.stopPropagation(); e.preventDefault(); onDeleteBastk(b.id); }} title="Hapus BASTK" style={{ position: "absolute", top: 4, right: 4, width: 24, height: 24, borderRadius: 6, border: "none", background: "rgba(180,30,30,.92)", color: "#fff", fontSize: 12, cursor: "pointer", lineHeight: 1 }}>🗑</button>}
                </div>
              );
            })}
          </div>
        )}
      </div>
      <div>
        <div style={{ fontSize: 12, fontWeight: 800, color: "#e6edf3", marginBottom: 8 }}>🧾 Resi</div>
        {!resi?.url ? <div style={{ fontSize: 11, color: "#484f58" }}>Belum ada foto resi.</div> : (
          <div style={{ display: "inline-flex", gap: 10, alignItems: "center", background: "#0d1117", border: "1px solid #21262d", borderRadius: 10, padding: 10 }}>
            <a href={resolveTripUrl(resi.url)} target="_blank" rel="noreferrer" style={{ display: "inline-flex", gap: 10, alignItems: "center", textDecoration: "none" }}>
              <img src={resolveTripUrl(resi.url)} alt="" style={{ width: 56, height: 56, borderRadius: 8, objectFit: "cover" }} />
              <div>
                <div style={{ fontSize: 11, color: "#e6edf3", fontWeight: 700 }}>{resi.no_resi || "No. resi belum diisi"}</div>
                <div style={{ fontSize: 10, color: "#8b949e", marginTop: 2 }}>Klik buat lihat foto</div>
              </div>
            </a>
            {onDeleteResi && <button onClick={onDeleteResi} title="Hapus Resi" style={{ width: 28, height: 28, borderRadius: 6, border: "none", background: "rgba(180,30,30,.92)", color: "#fff", fontSize: 13, cursor: "pointer" }}>🗑</button>}
          </div>
        )}
      </div>
    </div>
  );
}

/* ── Tab: Ringkasan — statistik + status semua leg ── */
function RingkasanTab({ legs, detail }) {
  const doneLegs = legs.filter(l => l.status === "Selesai").length;
  const pct = legs.length ? Math.round((doneLegs / legs.length) * 100) : 0;
  const stats = [
    { label: "Total Leg", val: legs.length },
    { label: "Leg Selesai", val: doneLegs },
    { label: "Checkpoint Harian", val: detail?.daily_count ?? "—" },
    { label: "Foto Awal", val: detail ? `${detail.initial_done ?? 0}/5` : "—" },
  ];
  return (
    <div>
      <div className="keep-grid" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))", gap: 10, marginBottom: 18 }}>
        {stats.map(s => (
          <div key={s.label} style={{ background: "#0d1117", border: "1px solid #21262d", borderRadius: 10, padding: "12px 14px" }}>
            <div style={{ fontSize: 20, fontWeight: 800, color: "#EF9F27" }}>{s.val}</div>
            <div style={{ fontSize: 10, color: "#8b949e", marginTop: 2 }}>{s.label}</div>
          </div>
        ))}
      </div>
      <div style={{ marginBottom: 16 }}>
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: "#8b949e", marginBottom: 6 }}>
          <span>Progress Keseluruhan</span><span style={{ color: "#EF9F27", fontWeight: 700 }}>{pct}%</span>
        </div>
        <div style={{ height: 8, background: "#0d1117", borderRadius: 5, overflow: "hidden", border: "1px solid #21262d" }}>
          <div style={{ height: "100%", width: `${pct}%`, background: "#EF9F27" }} />
        </div>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {legs.map((l, i) => {
          const sc = LEG_STATUS_COLOR[l.status] || LEG_STATUS_COLOR["Menunggu"];
          return (
            <div key={i} style={{ display: "flex", alignItems: "center", gap: 10, background: "#0d1117", border: "1px solid #21262d", borderRadius: 8, padding: "9px 12px" }}>
              <span style={{ fontSize: 15 }}>{TIPE_ICON[l.tipe] || "📦"}</span>
              <div style={{ flex: 1, fontSize: 12, color: "#e6edf3", fontWeight: 700 }}>Leg {i + 1} · {l.asal || "—"} → {l.tujuan || "—"}</div>
              <span style={{ fontSize: 10, fontWeight: 800, padding: "2px 8px", borderRadius: 10, background: sc.bg, color: sc.color, border: `1px solid ${sc.border}` }}>{l.status}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}


function Field({ label, hint, children }) {
  return (
    <label className="adm-field">
      <span className="adm-field-lbl">{label}</span>
      {children}
      {hint && <span className="adm-field-hint">{hint}</span>}
    </label>
  );
}

/* ════════════════════════════════════════
   KOORDINATOR MANAGEMENT TAB
════════════════════════════════════════ */
function KordManageTab({ headers }) {
  const [kords, setKords] = useState([]);
  const [loading, setLoading] = useState(false);
  const [newNama, setNewNama] = useState("");
  const [newPw, setNewPw] = useState("");
  const [adding, setAdding] = useState(false);
  const [addErr, setAddErr] = useState("");
  const [resetId, setResetId] = useState(null);
  const [resetPw, setResetPw] = useState("");
  const [toast, setToast] = useState("");
  const [copied, setCopied] = useState(false);

  const flash = (msg) => { setToast(msg); setTimeout(() => setToast(""), 2400); };

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await axios.get(`${API}/admin/koordinators`, { headers });
      setKords(r.data.items || []);
    } catch {} finally { setLoading(false); }
  }, [headers]);

  useEffect(() => { load(); }, [load]);

  const addKord = async () => {
    setAddErr("");
    if (!newNama.trim()) { setAddErr("Nama diperlukan"); return; }
    if (!newPw) { setAddErr("Password diperlukan"); return; }
    setAdding(true);
    try {
      await axios.post(`${API}/admin/koordinators`, { nama: newNama.trim(), password: newPw }, { headers });
      setNewNama(""); setNewPw("");
      flash("Koordinator ditambahkan");
      await load();
    } catch (e) {
      setAddErr(e?.response?.data?.detail || "Gagal menambahkan");
    } finally { setAdding(false); }
  };

  const deactivate = async (id) => {
    if (!window.confirm("Nonaktifkan koordinator ini?")) return;
    try {
      await axios.delete(`${API}/admin/koordinators/${id}`, { headers });
      flash("Dinonaktifkan");
      await load();
    } catch (e) { flash("Gagal: " + (e?.response?.data?.detail || "error")); }
  };

  const doResetPw = async (id) => {
    if (!resetPw) { flash("Isi password baru dulu"); return; }
    try {
      await axios.post(`${API}/admin/koordinators/${id}/reset-password`, { password: resetPw }, { headers });
      flash("Password direset");
      setResetId(null); setResetPw("");
    } catch (e) { flash("Gagal: " + (e?.response?.data?.detail || "error")); }
  };

  const portalUrl = `${window.location.origin}/koordinator`;

  const IL = { background: "#0d1117", border: "1px solid #30363d", borderRadius: 6, padding: "8px 10px", color: "#e6edf3", fontSize: 13, outline: "none", width: "100%" };

  return (
    <div style={{ maxWidth: 700, margin: "20px auto", padding: "0 16px" }}>
      {/* Link portal */}
      <div style={{ background: "#1a2d4a", border: "1px solid #1f6feb", borderRadius: 10, padding: "10px 16px", display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", marginBottom: 20 }}>
        <span style={{ fontSize: 13, color: "#60a5fa", fontWeight: 700 }}>🔗 Portal Koordinator:</span>
        <code style={{ flex: 1, fontSize: 13, color: "#e6edf3", background: "#0d1117", padding: "5px 10px", borderRadius: 6, border: "1px solid #30363d", wordBreak: "break-all" }}>{portalUrl}</code>
        <button onClick={async () => { const ok = await copyToClipboard(portalUrl); if (ok) { setCopied(true); setTimeout(() => setCopied(false), 2000); } }}
          style={{ padding: "6px 14px", borderRadius: 7, border: "1px solid #1f6feb", background: "none", color: copied ? "#2ea043" : "#60a5fa", cursor: "pointer", fontSize: 12, fontWeight: 700, whiteSpace: "nowrap" }}>
          {copied ? "✓ Tersalin" : "📋 Salin"}
        </button>
      </div>

      {/* Add form */}
      <div style={{ background: "#161b22", border: "1px solid #30363d", borderRadius: 10, padding: "18px 20px", marginBottom: 20 }}>
        <div style={{ fontSize: 13, fontWeight: 800, color: "#EF9F27", marginBottom: 14 }}>Tambah Koordinator</div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 10 }}>
          <div>
            <div style={{ fontSize: 11, color: "#8b949e", marginBottom: 4 }}>Nama</div>
            <input style={IL} value={newNama} onChange={e => setNewNama(e.target.value)} placeholder="Nama koordinator" />
          </div>
          <div>
            <div style={{ fontSize: 11, color: "#8b949e", marginBottom: 4 }}>Password</div>
            <input style={IL} type="text" value={newPw} onChange={e => setNewPw(e.target.value)} placeholder="Password awal" onKeyDown={e => e.key === "Enter" && addKord()} />
          </div>
        </div>
        {addErr && <div style={{ color: "#f85149", fontSize: 12, marginBottom: 8 }}>{addErr}</div>}
        <button onClick={addKord} disabled={adding} style={{ padding: "8px 20px", background: "#EF9F27", color: "#0d1117", border: "none", borderRadius: 7, fontWeight: 800, fontSize: 13, cursor: "pointer", opacity: adding ? 0.6 : 1 }}>
          {adding ? "Menambahkan..." : "+ Tambah"}
        </button>
      </div>

      {/* List */}
      <div style={{ fontSize: 13, fontWeight: 800, color: "#8b949e", marginBottom: 10 }}>
        Daftar Koordinator {loading ? "(memuat...)" : `(${kords.length})`}
      </div>
      {kords.map(k => (
        <div key={k.id} style={{ background: "#161b22", border: "1px solid #30363d", borderRadius: 8, padding: "12px 16px", marginBottom: 8 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <div style={{ flex: 1 }}>
              <span style={{ fontWeight: 700, fontSize: 13, color: "#e6edf3" }}>{k.nama}</span>
              <span style={{ marginLeft: 10, fontSize: 11, color: k.aktif ? "#2ea043" : "#f85149", background: k.aktif ? "#0a2a14" : "#2a0a0a", border: `1px solid ${k.aktif ? "#2ea04344" : "#f8514944"}`, borderRadius: 4, padding: "2px 7px", fontWeight: 700 }}>
                {k.aktif ? "Aktif" : "Nonaktif"}
              </span>
              {k.first_login && <span style={{ marginLeft: 6, fontSize: 10, color: "#d29922", background: "#2a1e00", border: "1px solid #d2992244", borderRadius: 4, padding: "2px 6px" }}>Belum login</span>}
            </div>
            <div style={{ display: "flex", gap: 6 }}>
              <button
                onClick={() => { setResetId(resetId === k.id ? null : k.id); setResetPw(""); }}
                style={{ padding: "5px 10px", borderRadius: 6, border: "1px solid #30363d", background: "none", color: "#8b949e", cursor: "pointer", fontSize: 11, fontWeight: 700 }}>
                Reset PW
              </button>
              {k.aktif && (
                <button onClick={() => deactivate(k.id)} style={{ padding: "5px 10px", borderRadius: 6, border: "1px solid #f85149", background: "none", color: "#f85149", cursor: "pointer", fontSize: 11, fontWeight: 700 }}>
                  Nonaktifkan
                </button>
              )}
            </div>
          </div>
          {resetId === k.id && (
            <div style={{ marginTop: 10, display: "flex", gap: 8, alignItems: "center" }}>
              <input
                style={{ ...IL, flex: 1 }}
                type="text"
                placeholder="Password baru"
                value={resetPw}
                onChange={e => setResetPw(e.target.value)}
                onKeyDown={e => e.key === "Enter" && doResetPw(k.id)}
                autoFocus
              />
              <button onClick={() => doResetPw(k.id)} style={{ padding: "8px 14px", borderRadius: 6, border: "none", background: "#EF9F27", color: "#0d1117", cursor: "pointer", fontSize: 12, fontWeight: 800, whiteSpace: "nowrap" }}>Simpan</button>
              <button onClick={() => setResetId(null)} style={{ padding: "8px 10px", borderRadius: 6, border: "1px solid #30363d", background: "none", color: "#8b949e", cursor: "pointer", fontSize: 12 }}>Batal</button>
            </div>
          )}
        </div>
      ))}
      {!loading && kords.length === 0 && (
        <div style={{ textAlign: "center", padding: "30px 0", color: "#8b949e", fontSize: 13 }}>Belum ada koordinator.</div>
      )}
      {toast && <div className="adm-toast">{toast}</div>}
    </div>
  );
}
