import { useState, useEffect, useRef } from "react";
import axios from "axios";
import DokModal from "./DokModal";
import { modelKompensasi } from "./modelLaporan";
import { kompensasiAutoDocNo } from "./kompensasiReport";

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL || "";
const API = `${BACKEND_URL}/api`;

function fRp(n) {
  n = Number(n) || 0;
  return "Rp " + n.toLocaleString("id-ID");
}
function pNum(s) {
  const n = parseInt(String(s || "").replace(/[^0-9]/g, ""), 10);
  return isNaN(n) ? 0 : n;
}
function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function fDate(s) {
  if (!s) return "";
  const [y, m, d] = s.split("-");
  if (!y || !m || !d) return s;
  return `${d}/${m}/${y}`;
}

const I = { background: "#1c2128", border: "1px solid #30363d", borderRadius: 8, padding: "9px 12px", color: "#e6edf3", fontSize: 13, outline: "none", width: "100%", fontFamily: "inherit" };
const L = { fontSize: 11, color: "#8b949e", display: "block", marginBottom: 4, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".4px" };
const BTN = { padding: "9px 16px", borderRadius: 8, border: "none", background: "#EF9F27", color: "#1a1208", fontWeight: 800, fontSize: 13, cursor: "pointer" };
const BTN_GHOST = { padding: "9px 16px", borderRadius: 8, border: "1px solid #30363d", background: "none", color: "#c9d1d9", fontWeight: 700, fontSize: 13, cursor: "pointer" };

export default function KompensasiPage() {
  const adminPin = typeof window !== "undefined" ? (localStorage.getItem("aal_admin_pin") || "") : "";
  const headers = { "x-admin-pin": adminPin };

  const [query, setQuery] = useState("");
  const [dropdown, setDropdown] = useState([]);
  const [selected, setSelected] = useState(null); // full rekanan doc w/ items
  const [sel, setSel] = useState({}); // item id -> bool (buat cetak A4 pilihan)
  const debounceRef = useRef(null);
  const rkSelectingRef = useRef(false); // lagi klik saran → jangan auto-bikin baru
  const rkAutoSaveTimer = useRef(null);
  const [toast, setToast] = useState("");
  const [listRefreshTick, setListRefreshTick] = useState(0);

  const flash = (msg) => { setToast(msg); setTimeout(() => setToast(""), 2200); };

  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    if (query.length < 1) { setDropdown([]); return; }
    debounceRef.current = setTimeout(async () => {
      try {
        const r = await axios.get(`${API}/admin/kompensasi`, { params: { q: query }, headers });
        setDropdown(r.data.items || []);
      } catch { setDropdown([]); }
    }, 300);
    // eslint-disable-next-line
  }, [query, listRefreshTick]);

  const reloadSelected = async (id) => {
    try {
      const r = await axios.get(`${API}/admin/kompensasi/${id}`, { headers });
      setSelected(r.data);
      setSel({}); // reset centang tiap ganti/refresh rekanan
    } catch { flash("Gagal memuat data rekanan"); }
  };

  const selectRekanan = async (s) => {
    clearTimeout(rkAutoSaveTimer.current);
    setDropdown([]);
    setQuery(s.nama);
    await reloadSelected(s.id);
  };

  const createOrOpenRekanan = async () => {
    if (!query.trim()) { flash("Masukkan nama supplier dulu"); return; }
    try {
      const r = await axios.post(`${API}/admin/kompensasi`, { nama: query.trim() }, { headers });
      setQuery(r.data.nama);
      await reloadSelected(r.data.id);
      setListRefreshTick((t) => t + 1);
      flash("Supplier tersimpan");
    } catch (e) { flash(e?.response?.data?.detail || "Gagal simpan supplier"); }
  };
  // Auto-simpan: selesai ngetik nama baru (blur/Enter) langsung kesimpen.
  const autoSaveRekanan = () => {
    clearTimeout(rkAutoSaveTimer.current);
    rkAutoSaveTimer.current = setTimeout(() => {
      if (rkSelectingRef.current) { rkSelectingRef.current = false; return; } // baru klik saran
      const nama = query.trim();
      if (selected || nama.length < 2) return;
      const exact = dropdown.find((s) => (s.nama || "").trim().toLowerCase() === nama.toLowerCase());
      if (exact) { selectRekanan(exact); return; }
      // Masih ada saran cocok → jangan bikin nama setengah jadi (tinggal klik saran).
      if (dropdown.length > 0) return;
      createOrOpenRekanan();
    }, 250);
  };

  const deleteRekanan = async () => {
    if (!selected) return;
    if (!window.confirm(`Hapus supplier "${selected.nama}" beserta semua rincian kompensasinya? Tindakan ini tidak bisa dibatalkan.`)) return;
    try {
      await axios.delete(`${API}/admin/kompensasi/${selected.id}`, { headers });
      setSelected(null);
      setQuery("");
      setListRefreshTick((t) => t + 1);
      flash("Supplier dihapus");
    } catch { flash("Gagal hapus supplier"); }
  };

  // ── Form tambah item (rincian kompensasi, 2 arah) ──
  const blankItemForm = { arah: "kita_ke_mereka", tanggal: todayStr(), keterangan: "", vehicle_type: "", no_unit: "", asal_kota: "", tujuan_kota: "", nilai: "", catatan: "" };
  const [itemForm, setItemForm] = useState(blankItemForm);
  const [itemFile, setItemFile] = useState(null);
  const [itemSaving, setItemSaving] = useState(false);
  const fileRef = useRef();

  // ── Tagihan (No. Invoice manual) — sama seperti tab Selisih Harga ──
  const [tagihanForm, setTagihanForm] = useState({ no_invoice: "", catatan: "" });
  const [tagihanSaving, setTagihanSaving] = useState(false);
  const [bukaFormId, setBukaFormId] = useState(""); // id tagihan yang form "Tambah Unit"-nya terbuka
  const addTagihan = async () => {
    if (!selected) return;
    if (!tagihanForm.no_invoice.trim()) { flash("No. Invoice wajib diisi"); return; }
    setTagihanSaving(true);
    try {
      const r = await axios.post(`${API}/admin/kompensasi/${selected.id}/tagihan`, { no_invoice: tagihanForm.no_invoice.trim(), catatan: tagihanForm.catatan.trim() }, { headers });
      setSelected(r.data);
      setTagihanForm({ no_invoice: "", catatan: "" });
      const baru = (r.data.tagihan || []).slice(-1)[0];
      if (baru) setBukaFormId(baru.id);
      flash("Tagihan dibuat — tambahkan unitnya");
    } catch (e) { flash(e?.response?.data?.detail || "Gagal buat tagihan"); }
    finally { setTagihanSaving(false); }
  };
  const deleteTagihan = async (g) => {
    if (!window.confirm(`Hapus tagihan ${g.no_invoice} beserta ${g.jumlah_unit} unit di dalamnya?`)) return;
    try {
      const r = await axios.delete(`${API}/admin/kompensasi/${selected.id}/tagihan/${g.id}`, { headers });
      setSelected(r.data);
      setListRefreshTick((t) => t + 1);
      flash("Tagihan dihapus");
    } catch (e) { flash(e?.response?.data?.detail || "Gagal hapus tagihan"); }
  };

  const addItem = async (tagihanId) => {
    if (!selected) { flash("Pilih supplier/kompensasi dulu di atas"); return; }
    if (!tagihanId) { flash("Pilih tagihan dulu"); return; }
    const nilai = pNum(itemForm.nilai);
    if (nilai <= 0) { flash("Nilai wajib diisi"); return; }
    setItemSaving(true);
    try {
      const fd = new FormData();
      fd.append("arah", itemForm.arah);
      fd.append("tanggal", itemForm.tanggal || todayStr());
      fd.append("keterangan", itemForm.keterangan.trim());
      fd.append("vehicle_type", itemForm.vehicle_type.trim());
      fd.append("no_unit", itemForm.no_unit.trim());
      fd.append("asal_kota", itemForm.asal_kota.trim());
      fd.append("tujuan_kota", itemForm.tujuan_kota.trim());
      fd.append("nilai", nilai);
      fd.append("catatan", itemForm.catatan.trim());
      fd.append("tagihan_id", tagihanId);
      if (itemFile) fd.append("bukti", itemFile);
      await axios.post(`${API}/admin/kompensasi/${selected.id}/items`, fd, { headers });
      setItemForm({ ...blankItemForm, arah: itemForm.arah });
      setItemFile(null);
      await reloadSelected(selected.id);
      setListRefreshTick((t) => t + 1);
      flash("Unit ditambahkan ke tagihan");
    } catch (e) { flash(e?.response?.data?.detail || "Gagal tambah rincian"); }
    finally { setItemSaving(false); }
  };

  const deleteItem = async (itemId) => {
    if (!window.confirm("Hapus rincian kompensasi ini?")) return;
    try {
      const r = await axios.delete(`${API}/admin/kompensasi/${selected.id}/items/${itemId}`, { headers });
      setSelected(r.data);
      setListRefreshTick((t) => t + 1);
    } catch { flash("Gagal hapus rincian"); }
  };

  // ── Tarik unit dari Order (kaya Invoice Gabungan / Selisih): unit & rute auto, tinggal isi Nilai ──
  const [tarikOpen, setTarikOpen] = useState(false);
  const [tarikTagihan, setTarikTagihan] = useState("");
  const [tarikOrders, setTarikOrders] = useState([]);
  const [tarikQ, setTarikQ] = useState("");
  const [tarikLoading, setTarikLoading] = useState(false);
  const [tarikSel, setTarikSel] = useState({}); // key -> { ...row, nilai }
  const [tarikSaving, setTarikSaving] = useState(false);
  const [dealPrices, setDealPrices] = useState({}); // order_id -> { price, units }

  const orderUnitsOf = (o) => {
    const arr = (Array.isArray(o.units) && o.units.length) ? o.units
      : [{ unit_id: "legacy", vehicle_type: o.vehicle_type, tipe_model: o.tipe_model, nopol: o.nopol, no_rangka: o.no_rangka }];
    const dp = dealPrices[o.order_id];
    // auto-isi Nilai cuma buat PO 1 unit (biar akurat; multi-unit dibiarin kosong)
    const suggest = (dp && dp.units === 1 && dp.price > 0) ? String(dp.price) : "";
    return arr.map((u, i) => ({
      key: `${o.order_id}:${u.unit_id || u.nopol || i}`,
      vehicle_type: `${u.vehicle_type || ""}${u.tipe_model ? " " + u.tipe_model : ""}`.trim() || "Kendaraan",
      no_unit: (u.nopol || u.no_rangka || "").toUpperCase(),
      nopol: (u.nopol || "").toUpperCase(), no_rangka: (u.no_rangka || "").toUpperCase(),
      asal_kota: o.asal_kota || "", tujuan_kota: o.tujuan_kota || "", customer: o.customer_nama || "",
      keterangan: o.order_id || "",
      suggest,
    }));
  };

  const openTarik = async (tagihanId) => {
    if (!selected || !tagihanId) return;
    setTarikTagihan(tagihanId);
    setTarikOpen(true); setTarikSel({}); setTarikQ(""); setTarikLoading(true);
    try {
      const [ro, rp] = await Promise.all([
        axios.get(`${API}/admin/orders`, { headers }),
        axios.get(`${API}/admin/deal-prices`, { headers }).catch(() => ({ data: { prices: {} } })),
      ]);
      setTarikOrders(ro.data?.items || []);
      setDealPrices(rp.data?.prices || {});
    } catch { flash("Gagal memuat order"); setTarikOrders([]); }
    finally { setTarikLoading(false); }
  };

  const toggleTarik = (row) => setTarikSel((s) => {
    const n = { ...s };
    if (n[row.key]) delete n[row.key]; else n[row.key] = { ...row, nilai: row.suggest || "" };
    return n;
  });
  const setTarikNilai = (key, val) => setTarikSel((s) => ({ ...s, [key]: { ...s[key], nilai: val } }));

  const doTarik = async () => {
    if (!selected) return;
    const valid = Object.values(tarikSel).filter((r) => pNum(r.nilai) > 0);
    if (!valid.length) { flash("Centang unit & isi Nilai (Rp) dulu"); return; }
    setTarikSaving(true);
    try {
      for (const r of valid) {
        const fd = new FormData();
        fd.append("arah", itemForm.arah);
        fd.append("tanggal", todayStr());
        fd.append("keterangan", r.keterangan || "");
        fd.append("vehicle_type", r.vehicle_type || "");
        fd.append("no_unit", r.no_unit || "");
        fd.append("asal_kota", r.asal_kota || "");
        fd.append("tujuan_kota", r.tujuan_kota || "");
        fd.append("nilai", pNum(r.nilai));
        fd.append("catatan", "");
        fd.append("tagihan_id", tarikTagihan);
        await axios.post(`${API}/admin/kompensasi/${selected.id}/items`, fd, { headers });
      }
      setTarikOpen(false); setTarikSel({});
      await reloadSelected(selected.id);
      setListRefreshTick((t) => t + 1);
      flash(`${valid.length} unit ditarik ke tagihan`);
    } catch (e) { flash(e?.response?.data?.detail || "Gagal tarik unit"); }
    finally { setTarikSaving(false); }
  };

  const tarikRows = tarikOrders.flatMap(orderUnitsOf).filter((row) => {
    const q = tarikQ.trim().toLowerCase();
    if (!q) return true;
    return `${row.no_unit} ${row.nopol} ${row.no_rangka} ${row.vehicle_type} ${row.asal_kota} ${row.tujuan_kota} ${row.customer} ${row.keterangan}`.toLowerCase().includes(q);
  });

  // ── Form catat pembayaran (transfer nyata yang mengurangi sisa) ──
  const blankPayForm = { arah: "kita_bayar_mereka", jumlah: "", tanggal: todayStr(), catatan: "" };
  const [payForm, setPayForm] = useState(blankPayForm);
  const [payFile, setPayFile] = useState(null);
  const [paySaving, setPaySaving] = useState(false);
  const payFileRef = useRef();

  const addPayment = async () => {
    if (!selected) return;
    const jumlah = pNum(payForm.jumlah);
    if (jumlah <= 0) { flash("Jumlah bayar wajib diisi"); return; }
    setPaySaving(true);
    try {
      const fd = new FormData();
      fd.append("arah", payForm.arah);
      fd.append("jumlah", jumlah);
      fd.append("tanggal", payForm.tanggal || todayStr());
      fd.append("catatan", payForm.catatan.trim());
      if (payFile) fd.append("bukti", payFile);
      const r = await axios.post(`${API}/admin/kompensasi/${selected.id}/payments`, fd, { headers });
      setSelected(r.data);
      setPayForm({ ...blankPayForm, arah: payForm.arah });
      setPayFile(null);
      setListRefreshTick((t) => t + 1);
      flash("Pembayaran tercatat, sisa otomatis dikurangi");
    } catch (e) { flash(e?.response?.data?.detail || "Gagal simpan pembayaran"); }
    finally { setPaySaving(false); }
  };

  const deletePayment = async (paymentId) => {
    if (!window.confirm("Hapus catatan pembayaran ini?")) return;
    try {
      const r = await axios.delete(`${API}/admin/kompensasi/${selected.id}/payments/${paymentId}`, { headers });
      setSelected(r.data);
      setListRefreshTick((t) => t + 1);
    } catch { flash("Gagal hapus pembayaran"); }
  };

  const resolveUrl = (u) => {
    if (!u) return "";
    if (u.startsWith("http://") || u.startsWith("https://")) {
      // Bukti Supabase kadang ke-serve dgn mime salah -> blank. Lewatkan proxy backend.
      if (u.includes("/storage/v1/object/public/")) return `${API}/media?u=${encodeURIComponent(u)}`;
      return u;
    }
    return `${BACKEND_URL}${u}`;
  };

  const [ringkasanBusy, setRingkasanBusy] = useState(false);
  const downloadRingkasan = async () => {
    if (!selected) return;
    setRingkasanBusy(true);
    try {
      const r = await axios.get(`${API}/admin/kompensasi/${selected.id}/ringkasan/image`, { headers, responseType: "blob" });
      const blob = new Blob([r.data], { type: "image/png" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `Ringkasan-Kompensasi-${selected.nama.replace(/[^a-z0-9]+/gi, "-")}.png`;
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      flash("Ringkasan diunduh — siap dikirim ke WhatsApp");
    } catch (e) { flash("Gagal buat ringkasan, coba lagi"); }
    finally { setRingkasanBusy(false); }
  };

  const grupAll = selected?.tagihan_grup || [];
  const allItems = selected?.items || [];
  const allChecked = allItems.length > 0 && allItems.every((i) => sel[i.id]);
  const anyChecked = allItems.some((i) => sel[i.id]);
  const toggleSel = (id) => setSel((s) => ({ ...s, [id]: !s[id] }));
  const toggleSelAll = () => { if (allChecked) { setSel({}); return; } const n = {}; allItems.forEach((i) => { n[i.id] = true; }); setSel(n); };
  // Cetak A4 (template Ringkasan Kompensasi, sama seperti Ringkasan Selisih Harga): yang dicentang saja, atau semua bila tidak ada yang dicentang.
  const [laporan, setLaporan] = useState(null);   // fungsi pembuat model untuk pratinjau
  const cetakA4 = () => {
    const grup = grupAll.map((g) => ({ ...g, items: anyChecked ? (g.items || []).filter((i) => sel[i.id]) : (g.items || []) }));
    const m = modelKompensasi(selected, grup, anyChecked ? null : (selected.payments || []), { noDok: kompensasiAutoDocNo() });
    setLaporan(() => () => m);
  };

  const renderItemRow = (it) => (
    <div key={it.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10, fontSize: 12, padding: "8px 0", borderTop: "1px solid #21262d" }} data-testid={`komp-item-${it.id}`}>
      <input type="checkbox" checked={!!sel[it.id]} onChange={() => toggleSel(it.id)} style={{ width: 16, height: 16, marginTop: 2, flexShrink: 0 }} data-testid={`komp-item-check-${it.id}`} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ color: "#e6edf3", fontWeight: 700 }}>
          <span style={{ fontSize: 10, fontWeight: 800, padding: "1px 7px", borderRadius: 10, marginRight: 6, border: `1px solid ${it.arah === "kita_ke_mereka" ? "#EF9F27" : "#58a6ff"}`, color: it.arah === "kita_ke_mereka" ? "#EF9F27" : "#58a6ff" }}>{it.arah === "kita_ke_mereka" ? "Alyssa → Supplier" : "Supplier → Alyssa"}</span>
          {it.vehicle_type || it.keterangan || "Rincian kompensasi"}
          {it.no_unit && <span style={{ color: "#8b949e", fontWeight: 400 }}> · {it.no_unit}</span>}
        </div>
        <div style={{ color: "#8b949e", fontSize: 11, marginTop: 2 }}>
          {fDate(it.tanggal)}
          {(it.asal_kota || it.tujuan_kota) && ` · ${it.asal_kota || "?"} → ${it.tujuan_kota || "?"}`}
          {it.catatan && ` · ${it.catatan}`}
          {it.bukti_url && <a href={resolveUrl(it.bukti_url)} target="_blank" rel="noreferrer" style={{ marginLeft: 6, color: "#58a6ff" }}>📎 bukti</a>}
        </div>
      </div>
      <div style={{ textAlign: "right", whiteSpace: "nowrap" }}>
        <div style={{ fontWeight: 800, color: "#EF9F27" }}>{fRp(it.nilai)}</div>
        <button onClick={() => deleteItem(it.id)} style={{ background: "none", border: "none", color: "#f85149", cursor: "pointer", fontSize: 11, marginTop: 2 }}>Hapus</button>
      </div>
    </div>
  );

  return (
    <div style={{ maxWidth: 900, margin: "12px auto 0", padding: "0 16px 40px" }}>
      {laporan && <DokModal judul={`Laporan Kompensasi, ${selected?.nama || ""}`} buat={laporan} onClose={() => setLaporan(null)} />}
      <div style={{ background: "#161b22", border: "1px solid #21262d", borderRadius: 12, padding: 18, marginBottom: 16 }}>
        <div style={{ fontWeight: 800, fontSize: 15, marginBottom: 4 }}>🔄 Kompensasi Hutang Piutang</div>
        <div style={{ fontSize: 12, color: "#8b949e", marginBottom: 14 }}>
          Buat supplier yang saling kirim unit/invoice (2 arah) — catat rincian kewajiban Alyssa Logistik ke supplier,
          dan rincian kewajiban supplier ke Alyssa Logistik, sisa kewajiban dihitung otomatis dari selisihnya.
        </div>

        <label style={L}>Cari / Buat Supplier</label>
        <div style={{ position: "relative" }}>
          <input
            style={I}
            value={query}
            onChange={(e) => { setQuery(e.target.value); setSelected(null); }}
            onBlur={autoSaveRekanan}
            onKeyDown={(e) => { if (e.key === "Enter") autoSaveRekanan(); }}
            placeholder="Ketik nama supplier — otomatis tersimpan..."
            data-testid="komp-search"
          />
          {!selected && dropdown.length > 0 && (
            <div style={{ position: "absolute", top: "100%", left: 0, right: 0, background: "#161b22", border: "1px solid #30363d", borderRadius: 8, marginTop: 4, zIndex: 10, maxHeight: 240, overflowY: "auto" }}>
              {dropdown.map((s) => (
                <div key={s.id} onMouseDown={(e) => { e.preventDefault(); rkSelectingRef.current = true; selectRekanan(s); }} style={{ padding: "9px 12px", cursor: "pointer", borderBottom: "1px solid #21262d", fontSize: 13, display: "flex", justifyContent: "space-between", gap: 10 }} data-testid={`komp-option-${s.id}`}>
                  <span style={{ fontWeight: 700 }}>{s.nama}</span>
                  <span style={{ color: "#8b949e", fontSize: 11 }}>{s.jumlah_item || 0} rincian · sisa {fRp(s.sisa)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
        {!selected && query.trim() && (
          <button style={{ ...BTN, marginTop: 10 }} onClick={createOrOpenRekanan} data-testid="komp-create">
            + Buat/Buka "{query.trim()}"
          </button>
        )}
      </div>

      {selected && (
        <div style={{ background: "#161b22", border: "1px solid #21262d", borderRadius: 12, padding: 18 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "start", marginBottom: 14, flexWrap: "wrap", gap: 10 }}>
            <div>
              <div style={{ fontWeight: 800, fontSize: 16 }}>{selected.nama}</div>
              <div style={{ fontSize: 11, color: "#8b949e" }}>Supplier {selected.no_hp && `· ${selected.no_hp}`}</div>
              <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
                <button style={{ ...BTN_GHOST, fontSize: 11, padding: "6px 12px" }} onClick={downloadRingkasan} disabled={ringkasanBusy} data-testid="komp-ringkasan-download">
                  {ringkasanBusy ? "⏳ Membuat..." : "📄 Download Ringkasan Terperinci"}
                </button>
                <button style={{ ...BTN_GHOST, fontSize: 11, padding: "6px 12px", color: "#f85149", borderColor: "#f85149" }} onClick={deleteRekanan} data-testid="komp-delete">
                  🗑 Hapus Supplier
                </button>
              </div>
            </div>
            <div style={{ display: "flex", gap: 16, textAlign: "right", flexWrap: "wrap" }}>
              <div>
                <div style={{ fontSize: 10, color: "#8b949e" }}>Kewajiban Alyssa Logistik</div>
                <div style={{ fontWeight: 800, fontSize: 14 }}>{fRp(selected.total_kita)}</div>
                {selected.dibayar_kita > 0 && <div style={{ fontSize: 9, color: "#3fb950" }}>dibayar {fRp(selected.dibayar_kita)}</div>}
              </div>
              <div>
                <div style={{ fontSize: 10, color: "#8b949e" }}>Kewajiban Supplier</div>
                <div style={{ fontWeight: 800, fontSize: 14 }}>{fRp(selected.total_mereka)}</div>
                {selected.dibayar_mereka > 0 && <div style={{ fontSize: 9, color: "#3fb950" }}>dibayar {fRp(selected.dibayar_mereka)}</div>}
              </div>
              <div>
                <div style={{ fontSize: 10, color: "#8b949e" }}>Sisa Kewajiban</div>
                <div style={{ fontWeight: 900, fontSize: 14, color: selected.sisa >= 0 ? "#3fb950" : "#f85149" }}>
                  {fRp(Math.abs(selected.sisa))}
                  <div style={{ fontSize: 9, fontWeight: 600, color: "#8b949e" }}>{selected.sisa >= 0 ? "supplier → Alyssa Logistik" : "Alyssa Logistik → supplier"}</div>
                </div>
              </div>
            </div>
          </div>

          {/* Form catat pembayaran */}
          <div style={{ background: "#0d1117", border: "1px solid #21262d", borderRadius: 10, padding: 14, marginBottom: 16 }}>
            <div style={{ fontWeight: 700, fontSize: 12, marginBottom: 10, color: "#3fb950" }}>💰 Catat Pembayaran (transfer nyata, mengurangi sisa)</div>
            <div style={{ display: "flex", gap: 8, marginBottom: 10 }}>
              <button type="button" onClick={() => setPayForm((f) => ({ ...f, arah: "kita_bayar_mereka" }))}
                style={{ flex: 1, padding: "8px", borderRadius: 8, fontSize: 12, fontWeight: 800, cursor: "pointer",
                  border: payForm.arah === "kita_bayar_mereka" ? "2px solid #EF9F27" : "1px solid #30363d",
                  background: payForm.arah === "kita_bayar_mereka" ? "#2a1f0d" : "none", color: payForm.arah === "kita_bayar_mereka" ? "#EF9F27" : "#8b949e" }}
                data-testid="komp-pay-arah-kita">
                💸 Kita Bayar ke {selected.nama}
              </button>
              <button type="button" onClick={() => setPayForm((f) => ({ ...f, arah: "mereka_bayar_kita" }))}
                style={{ flex: 1, padding: "8px", borderRadius: 8, fontSize: 12, fontWeight: 800, cursor: "pointer",
                  border: payForm.arah === "mereka_bayar_kita" ? "2px solid #58a6ff" : "1px solid #30363d",
                  background: payForm.arah === "mereka_bayar_kita" ? "#0d1b2a" : "none", color: payForm.arah === "mereka_bayar_kita" ? "#58a6ff" : "#8b949e" }}
                data-testid="komp-pay-arah-mereka">
                💰 {selected.nama} Bayar ke Kita
              </button>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 8 }}>
              <input style={I} inputMode="numeric" placeholder="Jumlah bayar (Rp)" value={payForm.jumlah} onChange={(e) => setPayForm((f) => ({ ...f, jumlah: e.target.value }))} data-testid="komp-pay-jumlah" />
              <input type="date" style={I} value={payForm.tanggal} onChange={(e) => setPayForm((f) => ({ ...f, tanggal: e.target.value }))} />
              <input style={{ ...I, gridColumn: "1 / span 2" }} placeholder="Catatan (opsional, misal no. referensi transfer)" value={payForm.catatan} onChange={(e) => setPayForm((f) => ({ ...f, catatan: e.target.value }))} />
            </div>
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <input ref={payFileRef} type="file" accept="image/*,application/pdf" style={{ display: "none" }} onChange={(e) => setPayFile(e.target.files?.[0] || null)} />
              <button style={BTN_GHOST} onClick={() => payFileRef.current?.click()}>
                {payFile ? `📎 ${payFile.name.slice(0, 20)}` : "📎 Upload Bukti Transfer"}
              </button>
              <button style={{ ...BTN, background: "#3fb950", color: "#04240d" }} onClick={addPayment} disabled={paySaving} data-testid="komp-pay-save">
                {paySaving ? "Menyimpan..." : "Simpan Pembayaran"}
              </button>
            </div>

            {(selected.payments || []).length > 0 && (
              <div style={{ marginTop: 14, borderTop: "1px solid #21262d", paddingTop: 10 }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: "#8b949e", marginBottom: 6, textTransform: "uppercase" }}>Riwayat Pembayaran</div>
                {[...(selected.payments || [])].reverse().map((p) => (
                  <div key={p.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10, fontSize: 12, padding: "7px 0", borderTop: "1px solid #21262d" }} data-testid={`komp-payment-${p.id}`}>
                    <div>
                      <div style={{ color: "#e6edf3", fontWeight: 700 }}>
                        {p.arah === "kita_bayar_mereka" ? `💸 Kita → ${selected.nama}` : `💰 ${selected.nama} → Kita`}
                      </div>
                      <div style={{ color: "#8b949e", fontSize: 11, marginTop: 2 }}>
                        {fDate(p.tanggal)}
                        {p.catatan && ` · ${p.catatan}`}
                        {p.bukti_url && <a href={resolveUrl(p.bukti_url)} target="_blank" rel="noreferrer" style={{ marginLeft: 6, color: "#58a6ff" }}>📎 bukti</a>}
                      </div>
                    </div>
                    <div style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                      <div style={{ fontWeight: 800, color: "#3fb950" }}>{fRp(p.jumlah)}</div>
                      <button onClick={() => deletePayment(p.id)} style={{ background: "none", border: "none", color: "#f85149", cursor: "pointer", fontSize: 11, marginTop: 2 }}>Hapus</button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Tagihan Baru (No. Invoice manual) — sama seperti tab Selisih Harga */}
          <div style={{ background: "#0d1117", border: "1px solid #21262d", borderRadius: 10, padding: 14, marginBottom: 16 }}>
            <div style={{ fontWeight: 700, fontSize: 12, marginBottom: 10, color: "#EF9F27" }}>+ Tagihan Baru (No Invoice)</div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 10 }}>
              <input style={I} placeholder="No. Invoice" value={tagihanForm.no_invoice} onChange={(e) => setTagihanForm((f) => ({ ...f, no_invoice: e.target.value }))} onKeyDown={(e) => { if (e.key === "Enter") addTagihan(); }} data-testid="komp-tagihan-noinv" />
              <input style={I} placeholder="Catatan (opsional)" value={tagihanForm.catatan} onChange={(e) => setTagihanForm((f) => ({ ...f, catatan: e.target.value }))} data-testid="komp-tagihan-catatan" />
            </div>
            <button style={BTN} onClick={addTagihan} disabled={tagihanSaving} data-testid="komp-tagihan-save">
              {tagihanSaving ? "Menyimpan..." : "Simpan Tagihan"}
            </button>
            <div style={{ fontSize: 11, color: "#8b949e", marginTop: 8 }}>Setelah dibuat, tambahkan unit di dalam tagihan (isi manual atau tarik dari PO). Rincian lama tanpa tagihan tetap tampil di grup "Data lama".</div>
          </div>

          {/* Bar: pilih semua + cetak A4 (kaya di Supplier) */}
          {allItems.length > 0 && (
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap", background: "#0d1b2a", border: "1px solid #1f6feb", borderRadius: 8, padding: "8px 12px", marginBottom: 12 }}>
              <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer", fontSize: 12, fontWeight: 700, color: "#e6edf3" }}>
                <input type="checkbox" checked={allChecked} onChange={toggleSelAll} style={{ width: 18, height: 18 }} data-testid="komp-select-all" />
                Pilih Semua ({allItems.length}){anyChecked ? ` · ${allItems.filter((i) => sel[i.id]).length} dipilih` : ""}
              </label>
              <button style={{ ...BTN, fontSize: 12, padding: "8px 14px" }} onClick={cetakA4} data-testid="komp-cetak-a4">
                🖨️ Cetak A4{anyChecked ? " (yg dicentang)" : " (semua)"}
              </button>
            </div>
          )}

          {/* Daftar tagihan (per No. Invoice) */}
          {grupAll.length === 0 && <div style={{ fontSize: 12, color: "#8b949e", padding: "8px 0" }}>Belum ada tagihan. Buat tagihan baru di atas.</div>}
          {grupAll.map((g) => (
            <div key={g.id} style={{ background: "#0d1117", border: "1px solid #21262d", borderRadius: 10, padding: 14, marginBottom: 12 }} data-testid={`komp-tagihan-${g.id}`}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 10, flexWrap: "wrap", marginBottom: 6 }}>
                <div style={{ fontWeight: 800, fontSize: 13 }}>
                  🧾 {g.no_invoice || "(tanpa nomor)"}
                  {g.legacy && <span style={{ marginLeft: 8, fontSize: 10, fontWeight: 700, color: "#8b949e", border: "1px solid #30363d", borderRadius: 10, padding: "1px 8px" }} title="Rincian lama, dikelompokkan otomatis dari kolom Keterangan / No. Invoice">Data lama</span>}
                  <span style={{ marginLeft: 8, fontSize: 11, fontWeight: 600, color: "#8b949e" }}>{g.jumlah_unit} unit{g.catatan ? ` · ${g.catatan}` : ""}</span>
                </div>
                {!g.legacy && (
                  <button style={{ background: "none", border: "none", color: "#f85149", cursor: "pointer", fontSize: 11 }} onClick={() => deleteTagihan(g)} data-testid={`komp-tagihan-del-${g.id}`}>Hapus Tagihan</button>
                )}
              </div>
              {(g.items || []).length === 0 && <div style={{ fontSize: 12, color: "#8b949e", padding: "6px 0" }}>Belum ada unit.</div>}
              {(g.items || []).map(renderItemRow)}
              {(g.items || []).length > 0 && (
                <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", padding: "8px 0 2px", borderTop: "2px solid #21262d", fontWeight: 800, fontSize: 12 }}>
                  <span>Subtotal</span>
                  <span>
                    <span style={{ color: "#EF9F27" }}>Alyssa → Supplier {fRp(g.total_kita)}</span>
                    <span style={{ color: "#8b949e" }}>{"  ·  "}</span>
                    <span style={{ color: "#58a6ff" }}>Supplier → Alyssa {fRp(g.total_mereka)}</span>
                  </span>
                </div>
              )}
              {!g.legacy && (
                <div style={{ marginTop: 10 }}>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    <button style={BTN_GHOST} onClick={() => setBukaFormId(bukaFormId === g.id ? "" : g.id)} data-testid={`komp-unit-open-${g.id}`}>
                      {bukaFormId === g.id ? "✕ Tutup" : "+ Tambah Unit"}
                    </button>
                    <button style={{ ...BTN_GHOST, borderColor: "#EF9F27", color: "#EF9F27" }} onClick={() => openTarik(g.id)} data-testid={`komp-tarik-open-${g.id}`}>
                      📥 Tarik dari Order
                    </button>
                  </div>
                  {bukaFormId === g.id && (
                    <div style={{ marginTop: 10, border: "1px solid #21262d", borderRadius: 8, padding: 12 }}>
                      <div style={{ display: "flex", gap: 8, marginBottom: 10 }}>
                        <button type="button" onClick={() => setItemForm((f) => ({ ...f, arah: "kita_ke_mereka" }))}
                          style={{ flex: 1, padding: "8px", borderRadius: 8, fontSize: 12, fontWeight: 800, cursor: "pointer",
                            border: itemForm.arah === "kita_ke_mereka" ? "2px solid #EF9F27" : "1px solid #30363d",
                            background: itemForm.arah === "kita_ke_mereka" ? "#2a1f0d" : "none", color: itemForm.arah === "kita_ke_mereka" ? "#EF9F27" : "#8b949e" }}
                          data-testid="komp-arah-kita">
                          📤 Alyssa Logistik → Supplier
                        </button>
                        <button type="button" onClick={() => setItemForm((f) => ({ ...f, arah: "mereka_ke_kita" }))}
                          style={{ flex: 1, padding: "8px", borderRadius: 8, fontSize: 12, fontWeight: 800, cursor: "pointer",
                            border: itemForm.arah === "mereka_ke_kita" ? "2px solid #58a6ff" : "1px solid #30363d",
                            background: itemForm.arah === "mereka_ke_kita" ? "#0d1b2a" : "none", color: itemForm.arah === "mereka_ke_kita" ? "#58a6ff" : "#8b949e" }}
                          data-testid="komp-arah-mereka">
                          📥 Supplier → Alyssa Logistik
                        </button>
                      </div>
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 8 }}>
                        <input type="date" style={I} value={itemForm.tanggal} onChange={(e) => setItemForm((f) => ({ ...f, tanggal: e.target.value }))} data-testid="komp-item-tanggal" />
                        <input style={I} placeholder="Tipe kendaraan (opsional)" value={itemForm.vehicle_type} onChange={(e) => setItemForm((f) => ({ ...f, vehicle_type: e.target.value }))} />
                        <input style={I} placeholder="No. Pol / No. Rangka (opsional)" value={itemForm.no_unit} onChange={(e) => setItemForm((f) => ({ ...f, no_unit: e.target.value.toUpperCase() }))} />
                        <input style={I} inputMode="numeric" placeholder="Nilai kompensasi (Rp) — wajib" value={itemForm.nilai ? Number(pNum(itemForm.nilai)).toLocaleString("id-ID") : ""} onChange={(e) => setItemForm((f) => ({ ...f, nilai: e.target.value.replace(/[^0-9]/g, "") }))} data-testid="komp-item-nilai" />
                        <input style={I} placeholder="Kota asal (opsional)" value={itemForm.asal_kota} onChange={(e) => setItemForm((f) => ({ ...f, asal_kota: e.target.value }))} />
                        <input style={I} placeholder="Kota tujuan (opsional)" value={itemForm.tujuan_kota} onChange={(e) => setItemForm((f) => ({ ...f, tujuan_kota: e.target.value }))} />
                        <input style={{ ...I, gridColumn: "1 / span 2" }} placeholder="Catatan (opsional)" value={itemForm.catatan} onChange={(e) => setItemForm((f) => ({ ...f, catatan: e.target.value }))} />
                      </div>
                      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                        <input ref={fileRef} type="file" accept="image/*,application/pdf" style={{ display: "none" }} onChange={(e) => setItemFile(e.target.files?.[0] || null)} />
                        <button style={BTN_GHOST} onClick={() => fileRef.current?.click()}>
                          {itemFile ? `📎 ${itemFile.name.slice(0, 20)}` : "📎 Upload Bukti (opsional)"}
                        </button>
                        <button style={BTN} onClick={() => addItem(g.id)} disabled={itemSaving} data-testid="komp-item-save">
                          {itemSaving ? "Menyimpan..." : "Simpan Unit"}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* ── Modal Tarik dari Order ── */}
      {tarikOpen && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.6)", zIndex: 1000, display: "flex", alignItems: "flex-start", justifyContent: "center", padding: "40px 12px", overflowY: "auto" }} onClick={() => setTarikOpen(false)}>
          <div style={{ background: "#161b22", border: "1px solid #30363d", borderRadius: 12, width: "100%", maxWidth: 640, padding: 18 }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
              <div style={{ fontWeight: 800, fontSize: 15 }}>📥 Tarik Unit dari Order</div>
              <button style={{ ...BTN_GHOST, padding: "4px 10px" }} onClick={() => setTarikOpen(false)}>✕</button>
            </div>
            <div style={{ fontSize: 11.5, color: "#8b949e", marginBottom: 10 }}>
              Masuk ke tagihan: <b style={{ color: "#e6edf3" }}>{(grupAll.find((x) => x.id === tarikTagihan) || {}).no_invoice || "-"}</b>
            </div>
            <div style={{ display: "flex", gap: 8, marginBottom: 10 }}>
              <button type="button" onClick={() => setItemForm((f) => ({ ...f, arah: "kita_ke_mereka" }))}
                style={{ flex: 1, padding: "7px", borderRadius: 8, fontSize: 12, fontWeight: 800, cursor: "pointer", border: itemForm.arah === "kita_ke_mereka" ? "2px solid #EF9F27" : "1px solid #30363d", background: itemForm.arah === "kita_ke_mereka" ? "#2a1f0d" : "none", color: itemForm.arah === "kita_ke_mereka" ? "#EF9F27" : "#8b949e" }}>
                📤 Alyssa Logistik → {selected?.nama}
              </button>
              <button type="button" onClick={() => setItemForm((f) => ({ ...f, arah: "mereka_ke_kita" }))}
                style={{ flex: 1, padding: "7px", borderRadius: 8, fontSize: 12, fontWeight: 800, cursor: "pointer", border: itemForm.arah === "mereka_ke_kita" ? "2px solid #58a6ff" : "1px solid #30363d", background: itemForm.arah === "mereka_ke_kita" ? "#0d1b2a" : "none", color: itemForm.arah === "mereka_ke_kita" ? "#58a6ff" : "#8b949e" }}>
                📥 {selected?.nama} → Alyssa Logistik
              </button>
            </div>
            <input style={{ ...I, marginBottom: 10 }} placeholder="🔎 cari nopol / no rangka / customer / asal / tujuan…" value={tarikQ} onChange={(e) => setTarikQ(e.target.value)} data-testid="komp-tarik-search" />
            <div style={{ maxHeight: 340, overflowY: "auto", border: "1px solid #21262d", borderRadius: 8 }}>
              {tarikLoading && <div style={{ padding: 16, textAlign: "center", color: "#8b949e", fontSize: 12 }}>Memuat order…</div>}
              {!tarikLoading && tarikRows.map((row) => {
                const on = !!tarikSel[row.key];
                return (
                  <div key={row.key} style={{ padding: "10px 12px", borderBottom: "1px solid #21262d", background: on ? "#12233a" : "none" }} data-testid={`komp-tarik-row-${row.key}`}>
                    <label style={{ display: "flex", alignItems: "flex-start", gap: 10, cursor: "pointer" }}>
                      <input type="checkbox" checked={on} onChange={() => toggleTarik(row)} style={{ width: 16, height: 16, marginTop: 2, flexShrink: 0 }} />
                      <div style={{ flex: 1 }}>
                        <div style={{ fontSize: 13, fontWeight: 700, color: "#e6edf3" }}>
                          {row.vehicle_type}{row.no_unit && <span style={{ color: "#8b949e", fontWeight: 400 }}> · {row.no_unit}</span>}
                        </div>
                        <div style={{ fontSize: 11, color: "#8b949e", marginTop: 2 }}>
                          {row.asal_kota || "?"} → {row.tujuan_kota || "?"}{row.customer && ` · ${row.customer}`}
                        </div>
                      </div>
                    </label>
                    {on && (
                      <div style={{ marginTop: 8, marginLeft: 26 }}>
                        <input style={{ ...I }} inputMode="numeric" placeholder="Nilai kompensasi (Rp)" value={tarikSel[row.key].nilai} onChange={(e) => setTarikNilai(row.key, e.target.value)} data-testid={`komp-tarik-nilai-${row.key}`} />
                      </div>
                    )}
                  </div>
                );
              })}
              {!tarikLoading && tarikRows.length === 0 && <div style={{ padding: 16, textAlign: "center", color: "#8b949e", fontSize: 12 }}>Tidak ada order.</div>}
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 12 }}>
              <button style={BTN_GHOST} onClick={() => setTarikOpen(false)}>Batal</button>
              <button style={BTN} onClick={doTarik} disabled={tarikSaving} data-testid="komp-tarik-save">
                {tarikSaving ? "Menarik…" : `Tarik ${Object.keys(tarikSel).length} Unit`}
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div style={{ position: "fixed", bottom: 20, left: "50%", transform: "translateX(-50%)", background: "#1a2233", border: "1px solid #EF9F27", color: "#EF9F27", padding: "10px 18px", borderRadius: 8, fontSize: 13, fontWeight: 700, zIndex: 999 }}>
          {toast}
        </div>
      )}
    </div>
  );
}
