import { useEffect, useMemo, useState, useCallback } from "react";
import axios from "axios";
import { DOC_ENTITIES } from "./docTheme";
import { siapkanPdf } from "./dokumen";
import { buatPdfProject, buatXlsxProject, namaBerkasProject } from "./projectLaporan";

/* Project: nilai kontrak + semua biaya → margin. Berdiri sendiri (koleksi `projects`),
   tidak mengubah Laba Rugi / Kas & Bank / supplier. */
const API = `${process.env.REACT_APP_BACKEND_URL || ""}/api`;
const C = { bg: "#0b0f17", card: "#0e1420", line: "#1a2130", ink: "#e6edf3", mute: "#8b949e", gold: "#b392f0", green: "#3fb950", red: "#f85149", blue: "#58a6ff" };
const fRp = (n) => (n < 0 ? "-Rp " : "Rp ") + new Intl.NumberFormat("id-ID").format(Math.abs(Number(n || 0)));
const num = (v) => { const s = String(v ?? "").replace(/[^\d]/g, ""); return s ? parseInt(s, 10) : 0; };
const ribu = (v) => { const n = num(v); return n ? new Intl.NumberFormat("id-ID").format(n) : ""; };
const todayStr = () => new Date().toISOString().slice(0, 10);
const uid = () => Math.random().toString(36).slice(2, 10);

const KATEGORI = [
  { key: "alat_berat", label: "Alat Berat", ic: "🏗️" },
  { key: "kendaraan", label: "Pengiriman Kendaraan", ic: "🚗" },
];
const JENIS = {
  alat_berat: [["kapal", "🚢 Kapal"], ["self_loader", "🏗️ Self Loader"], ["lowbed", "🛻 Lowbed"], ["dolly", "🛞 Dolly"], ["lain", "✍️ Lain-lain (ketik manual)"]],
  kendaraan: [["self_drive", "🚗 Self Drive"], ["kapal", "🚢 Kapal"], ["towing", "🪝 Towing Car"], ["car_carrier", "🚛 Car Carrier"], ["lain", "✍️ Lain-lain (ketik manual)"]],
};
const LABEL = {
  kapal: "Biaya Kapal", self_loader: "Self Loader", lowbed: "Lowbed", dolly: "Dolly",
  self_drive: "Self Drive", towing: "Towing Car", car_carrier: "Car Carrier", lain: "",
};
const STATUS = [["berjalan", "Berjalan"], ["selesai", "Selesai"], ["batal", "Batal"]];
const ST_COLOR = { berjalan: C.blue, selesai: C.green, batal: C.mute };

const inp = { width: "100%", boxSizing: "border-box", background: "#070b12", color: C.ink, border: `1px solid ${C.line}`, borderRadius: 8, padding: "10px 12px", fontSize: 15 };
const lbl = { display: "block", fontSize: 12, color: C.mute, marginBottom: 4 };
const btn = (on, c = C.gold) => ({ background: on ? c : "#111827", color: on ? "#0b0f17" : C.ink, border: `1px solid ${on ? c : C.line}`, borderRadius: 999, padding: "9px 14px", fontSize: 14, fontWeight: 700, cursor: "pointer" });

const kosong = () => ({ id: "", nama: "", pelanggan: "", kategori: "alat_berat", status: "berjalan", tanggal: todayStr(), entity_id: "", asal: "", tujuan: "", catatan: "", nilai_kontrak: "", biaya: [], unit: [], ppn: false, ppn_termasuk: true, pph23: false });

/* Rumus sama dengan backend (project_biaya.py) dan invoice: PPN 1,1% opsi, PPh 23 = 2% dari DPP. */
const sumBiaya = (rows) => (rows || []).reduce((a, b) => a + num(b.amount), 0);
function pajak(sub, ppn, termasuk, pph) {
  const dpp = ppn && termasuk ? Math.round(sub / 1.011) : sub;
  const ppnAmt = !ppn ? 0 : (termasuk ? sub - dpp : Math.round(sub * 0.011));
  const pph23 = pph ? Math.round(dpp * 0.02) : 0;
  const total = !ppn || termasuk ? sub : sub + ppnAmt;
  return { dpp, ppn: ppnAmt, pph23, total, diterima: total - pph23 };
}
function hitung(f) {
  const unit = f.unit || [];
  const sub = unit.length ? unit.reduce((a, u) => a + num(u.harga), 0) : num(f.nilai_kontrak);
  const hppUnit = unit.reduce((a, u) => a + sumBiaya(u.biaya), 0);
  const hppBersama = sumBiaya(f.biaya);
  const total = hppUnit + hppBersama;
  const paj = pajak(sub, f.ppn, f.ppn_termasuk !== false, f.pph23);
  const margin = paj.dpp - total;
  return { sub, hppUnit, hppBersama, total, ...paj, margin, pct: paj.dpp > 0 ? Math.round((margin * 1000) / paj.dpp) / 10 : null };
}
const hitungUnit = (f, u) => {
  const d = pajak(num(u.harga), f.ppn, f.ppn_termasuk !== false, f.pph23).dpp;
  const m = d - sumBiaya(u.biaya);
  return { dpp: d, hpp: sumBiaya(u.biaya), margin: m, pct: d > 0 ? Math.round((m * 1000) / d) / 10 : null };
};
const pctTxt = (p) => (p != null ? ` (${String(p).replace(".", ",")}%)` : "");

/* Supplier yang dibayar untuk satu biaya: saran dari menu Supplier, boleh ketik nama lain. */
function SupplierInput({ value, list, onChange, tid }) {
  const [open, setOpen] = useState(false);
  const q = String(value || "").trim().toUpperCase();
  const saran = q ? list.filter((x) => x.nama.toUpperCase().includes(q) && x.nama.toUpperCase() !== q).slice(0, 6) : list.slice(0, 6);
  return (
    <div style={{ position: "relative" }}>
      <input style={inp} autoComplete="off" value={value || ""} placeholder="dibayar ke supplier mana" data-testid={`${tid}-supplier`}
        onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 200)}
        onChange={(e) => { onChange(e.target.value, ""); setOpen(true); }} />
      {open && saran.length ? (
        <div style={{ position: "absolute", left: 0, right: 0, top: "100%", zIndex: 20, marginTop: 2, background: "#0d1117", border: `1px solid ${C.blue}`, borderRadius: 8, overflow: "hidden" }} data-testid={`${tid}-supplier-saran`}>
          {saran.map((x) => (
            <div key={x.id || x.nama} role="button" tabIndex={0} style={{ padding: "10px 12px", fontSize: 14, cursor: "pointer", borderBottom: `1px solid ${C.line}` }}
              onMouseDown={(e) => { e.preventDefault(); onChange(x.nama, x.id || ""); setOpen(false); }}
              onTouchStart={(e) => { e.preventDefault(); onChange(x.nama, x.id || ""); setOpen(false); }}>{x.nama}</div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/* Tombol pilihan + baris biaya (dipakai untuk biaya bersama grup dan biaya tiap unit). */
function BiayaEditor({ kategori, rows, onChange, tid, suppliers }) {
  const tambah = (jenis) => onChange([...rows, { id: uid(), jenis, label: LABEL[jenis] || "", amount: "", keterangan: "", supplier: "", supplier_id: "" }]);
  const ubah = (id, k, v) => onChange(rows.map((b) => (b.id === id ? { ...b, [k]: v } : b)));
  return (
    <div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
        {JENIS[kategori].map(([k, l]) => <button key={k} style={btn(false, C.gold)} onClick={() => tambah(k)} data-testid={`${tid}-add-${k}`}>+ {l}</button>)}
      </div>
      {rows.length === 0 ? <div style={{ color: C.mute, fontSize: 14, padding: "4px 0 8px" }}>Belum ada biaya.</div> : null}
      {rows.map((b) => (
        <div key={b.id} style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "flex-end", marginBottom: 10, paddingBottom: 10, borderBottom: `1px solid ${C.line}` }} data-testid={`${tid}-biaya-${b.jenis}`}>
          <div style={{ flex: "2 1 170px", minWidth: 0 }}><label style={lbl}>{b.jenis === "lain" ? "Nama biaya (manual)" : "Jenis biaya"}</label>
            {b.jenis === "lain"
              ? <input style={inp} value={b.label} onChange={(e) => ubah(b.id, "label", e.target.value)} placeholder="mis. Uang jalan, pelabuhan" data-testid={`${tid}-lain-label`} />
              : <div style={{ ...inp, background: "#0a1019" }}>{LABEL[b.jenis] || b.label}</div>}</div>
          <div style={{ flex: "2 1 170px", minWidth: 0 }}><label style={lbl}>Supplier (dari menu Supplier)</label>
            <SupplierInput value={b.supplier} list={suppliers || []} tid={tid} onChange={(nama, id) => onChange(rows.map((x) => (x.id === b.id ? { ...x, supplier: nama, supplier_id: id } : x)))} /></div>
          <div style={{ flex: "1 1 130px", minWidth: 0 }}><label style={lbl}>Nominal (Rp)</label><input style={inp} inputMode="numeric" value={ribu(b.amount)} onChange={(e) => ubah(b.id, "amount", e.target.value)} placeholder="0" data-testid={`${tid}-amount`} /></div>
          <div style={{ flex: "3 1 170px", minWidth: 0 }}><label style={lbl}>Keterangan</label><input style={inp} value={b.keterangan} onChange={(e) => ubah(b.id, "keterangan", e.target.value)} placeholder="opsional" /></div>
          <button onClick={() => onChange(rows.filter((x) => x.id !== b.id))} style={{ ...btn(false), padding: "10px 12px" }} aria-label="Hapus baris">✕</button>
        </div>
      ))}
    </div>
  );
}

export default function ProjectPage() {
  const headers = useMemo(() => ({ "x-admin-pin": typeof window !== "undefined" ? (localStorage.getItem("aal_admin_pin") || "") : "" }), []);
  const [items, setItems] = useState([]);
  const [suppliers, setSuppliers] = useState([]);   // dari menu Supplier (id + nama); gagal muat = tetap bisa ketik manual
  const [kontak, setKontak] = useState([]);       // dari Pelanggan & Kontak (otomatis, tinggal pilih)
  const [filter, setFilter] = useState("");
  const [f, setF] = useState(null);               // form terbuka (null = tampil daftar)
  const [saranOpen, setSaranOpen] = useState(false);
  const [buka, setBuka] = useState({});            // unit yang sedang dibuka (id → true)
  const [jml, setJml] = useState("1");             // jumlah unit yang ditambah sekaligus
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState({ t: "", err: false });
  const [versi, setVersi] = useState("internal"); // isi laporan detail: internal (biaya + margin) atau klien (tagihan saja)
  const [font, setFont] = useState(null);         // font PDF; null = Helvetica bawaan
  const [logo, setLogo] = useState(null);         // logo untuk kop PDF
  useEffect(() => {
    fetch(`${process.env.PUBLIC_URL || ""}/logo.png`).then((r) => (r.ok ? r.blob() : Promise.reject(new Error("logo"))))
      .then((b) => new Promise((ok) => { const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.readAsDataURL(b); })).then(setLogo).catch(() => setLogo(null));
    siapkanPdf().then((a) => setFont(a.font)).catch(() => setFont(null));
  }, []);

  const load = useCallback(async () => {
    try { const r = await axios.get(`${API}/admin/projects`, { headers }); setItems(r.data.items || []); }
    catch (e) { setMsg({ t: e?.response?.data?.detail || "Gagal memuat project", err: true }); }
  }, [headers]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    axios.get(`${API}/admin/contacts`, { headers }).then((r) => setKontak((r.data.items || []).filter((c) => c.nama)))
      .catch(() => {});
  }, [headers]);

  useEffect(() => {
    axios.get(`${API}/admin/suppliers`, { headers }).then((r) => setSuppliers((r.data.items || []).filter((x) => x.nama).map((x) => ({ id: x.id, nama: x.nama })))).catch(() => {});
  }, [headers]);

  const saran = useMemo(() => {
    const q = String(f?.pelanggan || "").trim().toUpperCase();
    if (!q) return [];
    return kontak.filter((c) => (c.nama + " " + (c.perusahaan || "")).toUpperCase().includes(q) && c.nama.toUpperCase() !== q).slice(0, 6);
  }, [kontak, f?.pelanggan]);

  const tampil = useMemo(() => items.filter((p) => !filter || p.status === filter), [items, filter]);
  const total = useMemo(() => tampil.reduce((a, p) => ({ nilai: a.nilai + (p.hitung?.nilai_kontrak || 0), biaya: a.biaya + (p.hitung?.total_biaya || 0), margin: a.margin + (p.hitung?.margin || 0) }), { nilai: 0, biaya: 0, margin: 0 }), [tampil]);

  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const klonBiaya = (rows) => (rows || []).map((b) => ({ ...b, id: uid() }));
  const tambahUnit = () => {
    const n = Math.max(1, Math.min(200, num(jml) || 1));
    const tpl = f.unit[f.unit.length - 1];             // unit baru meniru unit terakhir (harga + biaya), nopol dikosongkan
    const baru = Array.from({ length: n }, (_, k) => ({ id: uid(), nama: tpl ? tpl.nama : `Unit ${f.unit.length + k + 1}`, keterangan: "", harga: tpl ? tpl.harga : "", biaya: klonBiaya(tpl ? tpl.biaya : []) }));
    setF({ ...f, unit: [...f.unit, ...baru] });
    if (n === 1) setBuka((b) => ({ ...b, [baru[0].id]: true }));
  };
  const ubahUnit = (id, k, v) => setF((x) => ({ ...x, unit: x.unit.map((u) => (u.id === id ? { ...u, [k]: v } : u)) }));
  const hapusUnit = (id) => setF((x) => ({ ...x, unit: x.unit.filter((u) => u.id !== id) }));
  const terapkanSemua = (id) => setF((x) => {
    const src = x.unit.find((u) => u.id === id);
    return { ...x, unit: x.unit.map((u) => (u.id === id ? u : { ...u, harga: src.harga, biaya: klonBiaya(src.biaya) })) };
  });
  const gantiKategori = (k) => setF((x) => {
    const valid = new Set(JENIS[k].map((j) => j[0]));
    // biaya yang jenisnya tidak ada di kategori baru dijadikan "lain" (label lama tetap, nominal tidak hilang)
    const fix = (rows) => rows.map((b) => (valid.has(b.jenis) ? b : { ...b, jenis: "lain", label: b.label || "" }));
    return { ...x, kategori: k, biaya: fix(x.biaya), unit: x.unit.map((u) => ({ ...u, biaya: fix(u.biaya) })) };
  });

  const simpan = async () => {
    if (!f.nama.trim()) { setMsg({ t: "Nama project wajib diisi", err: true }); return; }
    setBusy(true); setMsg({ t: "", err: false });
    const fixB = (rows) => rows.map((b) => ({ ...b, amount: num(b.amount) }));
    const body = { ...f, nilai_kontrak: num(f.nilai_kontrak), biaya: fixB(f.biaya), unit: f.unit.map((u) => ({ ...u, harga: num(u.harga), biaya: fixB(u.biaya) })) };
    try {
      if (f.id) await axios.put(`${API}/admin/projects/${f.id}`, body, { headers });
      else await axios.post(`${API}/admin/projects`, body, { headers });
      setF(null); setMsg({ t: "✓ Project tersimpan", err: false }); load();
    } catch (e) { setMsg({ t: e?.response?.data?.detail || "Gagal menyimpan", err: true }); }
    setBusy(false);
  };
  const hapus = async () => {
    if (!window.confirm(`Hapus project "${f.nama}"? Datanya disembunyikan dari daftar.`)) return;
    setBusy(true);
    try { await axios.delete(`${API}/admin/projects/${f.id}`, { headers }); setF(null); setMsg({ t: "Project dihapus", err: false }); load(); }
    catch (e) { setMsg({ t: e?.response?.data?.detail || "Gagal menghapus", err: true }); }
    setBusy(false);
  };

  /* ───────── Laporan: PDF / Cetak / Excel (data yang sedang tampil; tidak mengubah data) ───────── */
  const siapLaporan = (mode) => {
    if (mode === "detail") return { items: [{ p: f, h: hitung(f) }], ctx: { mode, versi, logo, font, hariIni: todayStr(), sub: [] } };
    const st = filter ? (STATUS.find((x) => x[0] === filter) || [])[1] : "Semua status";
    return { items: tampil.map((p) => ({ p, h: hitung(p) })), ctx: { mode, logo, font, hariIni: todayStr(), sub: [`${tampil.length} project`, st.toLowerCase()] } };
  };
  const laporan = async (mode, aksi) => {
    setMsg({ t: "", err: false });
    try {
      const { items: its, ctx } = siapLaporan(mode);
      if (aksi === "xlsx") {
        const blob = await buatXlsxProject(its, ctx);
        const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = namaBerkasProject(its, ctx, "xlsx");
        document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
        return;
      }
      const d = buatPdfProject(its, ctx);
      if (aksi === "pdf") { d.save(namaBerkasProject(its, ctx, "pdf")); return; }
      d.autoPrint();
      const w = window.open(d.output("bloburl"), "_blank");
      if (!w) d.save(namaBerkasProject(its, ctx, "pdf"));                       // popup diblokir: unduh saja
    } catch (e) { setMsg({ t: `Gagal membuat berkas: ${e && e.message ? e.message : e}`, err: true }); }
  };
  const TombolLaporan = ({ mode, ada }) => (
    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }} data-testid={`prj-lap-${mode}`}>
      <button disabled={!ada} style={{ ...btn(true, "#e0a526"), padding: "10px 14px", opacity: ada ? 1 : 0.5 }} onClick={() => laporan(mode, "pdf")} data-testid={`prj-pdf-${mode}`}>Unduh PDF</button>
      <button disabled={!ada} style={{ ...btn(false), padding: "10px 14px", opacity: ada ? 1 : 0.5 }} onClick={() => laporan(mode, "cetak")} data-testid={`prj-cetak-${mode}`}>Cetak</button>
      <button disabled={!ada} style={{ ...btn(false), padding: "10px 14px", opacity: ada ? 1 : 0.5 }} onClick={() => laporan(mode, "xlsx")} data-testid={`prj-xlsx-${mode}`}>Ekspor Excel</button>
    </div>
  );

  const Banner = msg.t ? <div style={{ margin: "0 0 12px", padding: "10px 12px", borderRadius: 8, background: msg.err ? "#3a1518" : "#10291a", color: msg.err ? C.red : C.green, fontSize: 14 }} data-testid="prj-msg">{msg.t}</div> : null;

  /* ───────── Form ───────── */
  if (f) {
    const h = hitung(f);
    const perSup = {};
    [...f.biaya, ...f.unit.flatMap((u) => u.biaya)].forEach((b) => { if (num(b.amount) > 0) { const k = (b.supplier || "").trim(); perSup[k] = (perSup[k] || 0) + num(b.amount); } });
    const warna = h.margin < 0 ? C.red : C.green;
    return (
      <div data-testid="prj-form" style={{ color: C.ink }}>
        <button onClick={() => { setF(null); setMsg({ t: "", err: false }); }} style={{ ...btn(false), marginBottom: 12 }} data-testid="prj-kembali">← Daftar project</button>
        {Banner}
        <div style={{ background: C.card, border: `1px solid ${C.line}`, borderRadius: 12, padding: 14, marginBottom: 14 }}>
          <div style={{ fontWeight: 800, marginBottom: 10 }}>{f.id ? "Edit Project" : "Project Baru"}</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))", gap: 10 }}>
            <div><label style={lbl}>Nama project</label><input style={inp} value={f.nama} onChange={(e) => set("nama", e.target.value)} placeholder="mis. Excavator Jakarta → Kendari" data-testid="prj-nama" /></div>
            <div style={{ position: "relative" }}><label style={lbl}>Pelanggan (dari Pelanggan &amp; Kontak)</label>
              <input style={inp} autoComplete="off" value={f.pelanggan} placeholder="ketik, pelanggan tersimpan muncul" data-testid="prj-pelanggan"
                onFocus={() => setSaranOpen(true)} onBlur={() => setTimeout(() => setSaranOpen(false), 200)}
                onChange={(e) => { set("pelanggan", e.target.value); setSaranOpen(true); }} />
              {saranOpen && saran.length ? (
                <div style={{ position: "absolute", left: 0, right: 0, top: "100%", zIndex: 20, marginTop: 2, background: "#0d1117", border: `1px solid ${C.blue}`, borderRadius: 8, overflow: "hidden" }} data-testid="prj-saran">
                  {saran.map((c) => (
                    <div key={c.id || c.nama} role="button" tabIndex={0} style={{ padding: "10px 12px", cursor: "pointer", borderBottom: `1px solid ${C.line}` }}
                      onMouseDown={(e) => { e.preventDefault(); set("pelanggan", c.nama); setSaranOpen(false); }}
                      onTouchStart={(e) => { e.preventDefault(); set("pelanggan", c.nama); setSaranOpen(false); }}>
                      <div style={{ fontSize: 14 }}>{c.nama}</div>
                      {c.perusahaan && c.perusahaan !== c.nama ? <div style={{ fontSize: 12, color: C.mute }}>{c.perusahaan}</div> : null}
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
            <div><label style={lbl}>Tanggal</label><input style={inp} type="date" value={f.tanggal} onChange={(e) => set("tanggal", e.target.value)} /></div>
            <div><label style={lbl}>Status</label>
              <select style={inp} value={f.status} onChange={(e) => set("status", e.target.value)}>{STATUS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
            <div><label style={lbl}>PT / CV (untuk Laba Rugi)</label>
              <select style={inp} value={f.entity_id || ""} onChange={(e) => set("entity_id", e.target.value)} data-testid="prj-entity">
                <option value="">Belum diisi</option>
                {Object.entries(DOC_ENTITIES).map(([id, e]) => <option key={id} value={id}>{e.footerName || id}</option>)}
              </select></div>
            <div><label style={lbl}>Asal</label><input style={inp} value={f.asal} onChange={(e) => set("asal", e.target.value)} /></div>
            <div><label style={lbl}>Tujuan</label><input style={inp} value={f.tujuan} onChange={(e) => set("tujuan", e.target.value)} /></div>
          </div>
          <div style={{ marginTop: 12 }}><label style={lbl}>Jenis project</label>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {KATEGORI.map((k) => <button key={k.key} style={btn(f.kategori === k.key)} onClick={() => gantiKategori(k.key)} data-testid={`prj-kat-${k.key}`}>{k.ic} {k.label}</button>)}
            </div></div>
          <div style={{ marginTop: 10, fontSize: 12, color: C.mute }} data-testid="prj-info-lr">Project berstatus <b>Berjalan</b> atau <b>Selesai</b> otomatis masuk <b>Laba Rugi</b> (pendapatan = DPP, HPP = seluruh biaya) sesuai PT/CV dan tanggal di atas. <b>Batal</b> tidak dihitung.</div>
          {f.unit.length === 0 ? (
            <div style={{ marginTop: 12 }}><label style={lbl}>Nilai kontrak / tagihan ke pelanggan (Rp) — atau isi per unit di bawah</label>
              <input style={{ ...inp, fontSize: 18, fontWeight: 800 }} inputMode="numeric" value={ribu(f.nilai_kontrak)} onChange={(e) => set("nilai_kontrak", e.target.value)} placeholder="0" data-testid="prj-nilai" /></div>
          ) : null}
          <div style={{ marginTop: 12 }}><label style={lbl}>Pajak (estimasi untuk hitung margin)</label>
            <div style={{ display: "flex", gap: 16, flexWrap: "wrap", fontSize: 14 }}>
              <label style={{ display: "flex", gap: 6, alignItems: "center" }}><input type="checkbox" checked={f.ppn} onChange={(e) => set("ppn", e.target.checked)} data-testid="prj-ppn" />Kena PPN 1,1%</label>
              {f.ppn ? <label style={{ display: "flex", gap: 6, alignItems: "center" }}><input type="checkbox" checked={f.ppn_termasuk} onChange={(e) => set("ppn_termasuk", e.target.checked)} data-testid="prj-ppn-termasuk" />Harga sudah termasuk PPN</label> : null}
              <label style={{ display: "flex", gap: 6, alignItems: "center" }}><input type="checkbox" checked={f.pph23} onChange={(e) => set("pph23", e.target.checked)} data-testid="prj-pph23" />Dipotong PPh 23 (2%)</label>
            </div></div>
        </div>

        <div style={{ background: C.card, border: `1px solid ${C.line}`, borderRadius: 12, padding: 14, marginBottom: 14 }} data-testid="prj-unit-box">
          <div style={{ fontWeight: 800, marginBottom: 4 }}>Unit ({f.unit.length})</div>
          <div style={{ fontSize: 12, color: C.mute, marginBottom: 10 }}>Untuk satu grup banyak unit (mis. 9 ekskavator): isi tagihan dan HPP tiap unit. Unit baru meniru unit terakhir, tinggal ganti nopol/serial.</div>
          <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 12, flexWrap: "wrap" }}>
            <input style={{ ...inp, width: 80 }} inputMode="numeric" value={jml} onChange={(e) => setJml(e.target.value)} aria-label="Jumlah unit" data-testid="prj-unit-count" />
            <button style={btn(true, C.gold)} onClick={tambahUnit} data-testid="prj-unit-add">+ Tambah unit</button>
          </div>
          {f.unit.map((u, i) => {
            const hu = hitungUnit(f, u); const open = !!buka[u.id];
            return (
              <div key={u.id} style={{ border: `1px solid ${C.line}`, borderRadius: 10, marginBottom: 8, background: "#0a1019" }} data-testid={`prj-unit-${i}`}>
                <button onClick={() => setBuka((b) => ({ ...b, [u.id]: !b[u.id] }))} style={{ display: "block", width: "100%", textAlign: "left", background: "none", border: 0, color: C.ink, padding: 10, cursor: "pointer" }} data-testid={`prj-unit-head-${i}`}>
                  <div style={{ fontWeight: 700 }}>{open ? "▾" : "▸"} #{i + 1} {u.nama}{u.keterangan ? ` · ${u.keterangan}` : ""}</div>
                  <div style={{ fontSize: 13, color: C.mute }}>Tagihan {fRp(num(u.harga))} · HPP {fRp(hu.hpp)} · <b style={{ color: hu.margin < 0 ? C.red : C.green }}>{hu.margin < 0 ? "Rugi " : "Margin "}{fRp(hu.margin)}{pctTxt(hu.pct)}</b></div>
                </button>
                {open ? (
                  <div style={{ padding: "0 10px 10px" }}>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(160px,1fr))", gap: 8, marginBottom: 10 }}>
                      <div><label style={lbl}>Nama / tipe unit</label><input style={inp} value={u.nama} onChange={(e) => ubahUnit(u.id, "nama", e.target.value)} data-testid="prj-unit-nama" /></div>
                      <div><label style={lbl}>No. polisi / serial</label><input style={inp} value={u.keterangan} onChange={(e) => ubahUnit(u.id, "keterangan", e.target.value)} data-testid="prj-unit-ket" /></div>
                      <div><label style={lbl}>Tagihan unit ini (Rp)</label><input style={inp} inputMode="numeric" value={ribu(u.harga)} onChange={(e) => ubahUnit(u.id, "harga", e.target.value)} placeholder="0" data-testid="prj-unit-harga" /></div>
                    </div>
                    <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 6 }}>HPP / biaya unit ini</div>
                    <BiayaEditor kategori={f.kategori} rows={u.biaya} onChange={(rows) => ubahUnit(u.id, "biaya", rows)} tid={`prj-u${i}`} suppliers={suppliers} />
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                      {f.unit.length > 1 ? <button style={btn(false, C.blue)} onClick={() => terapkanSemua(u.id)} data-testid={`prj-terapkan-${i}`}>Samakan harga &amp; HPP semua unit dengan ini</button> : null}
                      <button style={{ ...btn(false), color: C.red, borderColor: C.red }} onClick={() => hapusUnit(u.id)} data-testid={`prj-unit-hapus-${i}`}>Hapus unit</button>
                    </div>
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>

        <div style={{ background: C.card, border: `1px solid ${C.line}`, borderRadius: 12, padding: 14, marginBottom: 14 }}>
          <div style={{ fontWeight: 800, marginBottom: 4 }}>{f.unit.length ? "Biaya bersama grup" : "Biaya Project"}</div>
          <div style={{ fontSize: 12, color: C.mute, marginBottom: 10 }}>{f.unit.length ? "Biaya yang dipakai semua unit sekaligus (mis. kapal borongan). Biaya tiap unit diisi di dalam unitnya." : "Tekan tombol untuk menambah baris biaya. Boleh lebih dari satu baris per jenis."}</div>
          <BiayaEditor kategori={f.kategori} rows={f.biaya} onChange={(rows) => set("biaya", rows)} tid="prj" suppliers={suppliers} />
        </div>

        <div style={{ background: C.card, border: `1px solid ${warna}`, borderRadius: 12, padding: 14, marginBottom: 14 }} data-testid="prj-ringkas">
          {[
            [`Tagihan${f.unit.length ? ` (${f.unit.length} unit)` : ""}`, h.sub, true],
            ...(f.ppn ? [["DPP (tanpa PPN)", h.dpp, true], ["PPN 1,1%", h.ppn, true], ["Total tagihan ke pelanggan", h.total, true]] : []),
            ...(f.pph23 ? [["Potongan PPh 23 (2% dari DPP)", -h.pph23, true], ["Diterima setelah PPh 23", h.diterima, true]] : []),
            ...(f.unit.length ? [["HPP seluruh unit", h.hppUnit, true]] : []),
            [f.unit.length ? "Biaya bersama grup" : "Total biaya", h.hppBersama, true],
          ].map(([l, v]) => (
            <div key={l} style={{ display: "flex", justifyContent: "space-between", padding: "4px 0", gap: 8 }}><span style={{ color: C.mute }}>{l}</span><b>{fRp(v)}</b></div>
          ))}
          <div style={{ display: "flex", justifyContent: "space-between", padding: "8px 0 0", borderTop: `1px solid ${C.line}`, marginTop: 6, fontSize: 18 }}>
            <span style={{ fontWeight: 800 }}>{h.margin < 0 ? "Rugi" : "Margin"}</span>
            <b style={{ color: warna }} data-testid="prj-margin">{fRp(h.margin)}{pctTxt(h.pct)}</b></div>
          {Object.keys(perSup).length ? (
            <div style={{ marginTop: 10, paddingTop: 8, borderTop: `1px solid ${C.line}` }} data-testid="prj-per-supplier">
              <div style={{ fontSize: 12, color: C.mute, marginBottom: 4 }}>Rincian pembayaran ke supplier</div>
              {Object.entries(perSup).sort((a, b) => b[1] - a[1]).map(([nama, v]) => (
                <div key={nama || "_"} style={{ display: "flex", justifyContent: "space-between", padding: "2px 0", gap: 8, fontSize: 14 }}>
                  <span style={{ color: nama ? C.ink : C.mute }}>{nama || "Belum diisi supplier"}</span><b>{fRp(v)}</b></div>
              ))}
            </div>
          ) : null}
          <div style={{ fontSize: 11, color: C.mute, marginTop: 6 }}>Margin = {f.ppn ? "DPP (tanpa PPN)" : "tagihan"} − seluruh HPP, sebelum pajak penghasilan. Angka pajak hanya estimasi; faktur pajak tetap diterbitkan tim pajak.</div>
        </div>

        <div style={{ marginBottom: 14 }}><label style={lbl}>Catatan</label><textarea style={{ ...inp, minHeight: 70 }} value={f.catatan} onChange={(e) => set("catatan", e.target.value)} /></div>
        <div style={{ marginBottom: 14 }}><label style={lbl}>Laporan</label>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 8 }}>
            {[["internal", "Internal"], ["klien", "Untuk klien"]].map(([k, l]) => <button key={k} type="button" aria-pressed={versi === k} style={btn(versi === k)} onClick={() => setVersi(k)} data-testid={`prj-versi-${k}`}>{l}</button>)}
          </div>
          <TombolLaporan mode="detail" ada={!!f.nama} />
          <div style={{ fontSize: 12, color: C.mute, marginTop: 6 }} data-testid="prj-versi-info">{versi === "klien"
            ? "Hanya berisi unit, tagihan, dan pajak. Biaya, supplier, margin, dan catatan tidak ikut."
            : "Berisi biaya, supplier, dan margin. Jangan dikirim ke klien."}</div></div>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <button disabled={busy} onClick={simpan} style={{ ...btn(true, C.green), padding: "12px 22px", fontSize: 15 }} data-testid="prj-simpan">💾 Simpan</button>
          {f.id ? <button disabled={busy} onClick={hapus} style={{ ...btn(false), color: C.red, borderColor: C.red }} data-testid="prj-hapus">Hapus project</button> : null}
        </div>
      </div>
    );
  }

  /* ───────── Daftar ───────── */
  return (
    <div data-testid="prj-list" style={{ color: C.ink }}>
      {Banner}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginBottom: 12 }}>
        <button style={{ ...btn(true, C.green), padding: "10px 16px" }} onClick={() => { setF(kosong()); setMsg({ t: "", err: false }); }} data-testid="prj-baru">+ Project baru</button>
        <button style={btn(!filter)} onClick={() => setFilter("")}>Semua</button>
        {STATUS.map(([k, l]) => <button key={k} style={btn(filter === k, ST_COLOR[k])} onClick={() => setFilter(k)}>{l}</button>)}
      </div>
      <div style={{ marginBottom: 12 }}><TombolLaporan mode="daftar" ada={tampil.length > 0} />
        <div style={{ fontSize: 11, color: C.mute, marginTop: 4 }}>PDF, Cetak, dan Excel memakai filter status yang sedang aktif: <b>{filter ? (STATUS.find((x) => x[0] === filter) || [])[1] : "Semua"}</b>. Excel berisi satu sheet rincian per project dan terbuka di Microsoft 365.</div></div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", gap: 10, marginBottom: 14 }} data-testid="prj-total">
        {[["Nilai kontrak", total.nilai, C.ink], ["Total biaya", total.biaya, C.ink], [total.margin < 0 ? "Rugi" : "Margin", total.margin, total.margin < 0 ? C.red : C.green]].map(([l, v, c]) => (
          <div key={l} style={{ background: C.card, border: `1px solid ${C.line}`, borderRadius: 12, padding: 12 }}>
            <div style={{ fontSize: 12, color: C.mute }}>{l}</div><div style={{ fontSize: 17, fontWeight: 800, color: c }}>{fRp(v)}</div></div>
        ))}
      </div>
      {tampil.length === 0 ? <div style={{ color: C.mute, padding: 18, textAlign: "center", background: C.card, borderRadius: 12 }}>Belum ada project. Tekan “+ Project baru”.</div> : null}
      {tampil.map((p) => {
        const h = p.hitung || {};
        const kat = KATEGORI.find((k) => k.key === p.kategori);
        return (
          <button key={p.id} onClick={() => { const strB = (rows) => (rows || []).map((b) => ({ ...b, amount: String(b.amount || "") }));
            setBuka({});
            setF({ ...kosong(), ...p, nilai_kontrak: String(p.nilai_kontrak || ""), biaya: strB(p.biaya), unit: (p.unit || []).map((u) => ({ ...u, harga: String(u.harga || ""), biaya: strB(u.biaya) })) }); setMsg({ t: "", err: false }); }}
            style={{ display: "block", width: "100%", textAlign: "left", background: C.card, border: `1px solid ${C.line}`, borderRadius: 12, padding: 14, marginBottom: 10, color: C.ink, cursor: "pointer" }} data-testid={`prj-${p.id}`}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "flex-start" }}>
              <div><div style={{ fontWeight: 800 }}>{kat?.ic} {p.nama}</div>
                <div style={{ fontSize: 13, color: C.mute }}>{p.pelanggan || "—"}{p.asal || p.tujuan ? ` · ${p.asal || "?"} → ${p.tujuan || "?"}` : ""}{h.jumlah_unit ? ` · ${h.jumlah_unit} unit` : ""}</div></div>
              <span style={{ fontSize: 12, fontWeight: 700, color: ST_COLOR[p.status], border: `1px solid ${ST_COLOR[p.status]}`, borderRadius: 999, padding: "2px 10px" }}>{(STATUS.find((s) => s[0] === p.status) || [])[1]}</span>
            </div>
            <div style={{ display: "flex", gap: 16, flexWrap: "wrap", marginTop: 8, fontSize: 14 }}>
              <span><span style={{ color: C.mute }}>Kontrak </span>{fRp(h.nilai_kontrak)}</span>
              <span><span style={{ color: C.mute }}>Biaya </span>{fRp(h.total_biaya)}</span>
              <b style={{ color: h.margin < 0 ? C.red : C.green }}>{h.margin < 0 ? "Rugi " : "Margin "}{fRp(h.margin)}{h.margin_pct != null ? ` (${String(h.margin_pct).replace(".", ",")}%)` : ""}</b>
            </div>
          </button>
        );
      })}
    </div>
  );
}
