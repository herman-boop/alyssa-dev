import { useEffect, useMemo, useState, useCallback } from "react";
import axios from "axios";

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

const kosong = () => ({ id: "", nama: "", pelanggan: "", kategori: "alat_berat", status: "berjalan", tanggal: todayStr(), asal: "", tujuan: "", catatan: "", nilai_kontrak: "", biaya: [] });

function hitung(f) {
  const nilai = num(f.nilai_kontrak);
  const total = (f.biaya || []).reduce((a, b) => a + num(b.amount), 0);
  const margin = nilai - total;
  return { nilai, total, margin, pct: nilai > 0 ? Math.round((margin * 1000) / nilai) / 10 : null };
}

export default function ProjectPage() {
  const headers = useMemo(() => ({ "x-admin-pin": typeof window !== "undefined" ? (localStorage.getItem("aal_admin_pin") || "") : "" }), []);
  const [items, setItems] = useState([]);
  const [kontak, setKontak] = useState([]);       // dari Pelanggan & Kontak (otomatis, tinggal pilih)
  const [filter, setFilter] = useState("");
  const [f, setF] = useState(null);               // form terbuka (null = tampil daftar)
  const [saranOpen, setSaranOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState({ t: "", err: false });

  const load = useCallback(async () => {
    try { const r = await axios.get(`${API}/admin/projects`, { headers }); setItems(r.data.items || []); }
    catch (e) { setMsg({ t: e?.response?.data?.detail || "Gagal memuat project", err: true }); }
  }, [headers]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    axios.get(`${API}/admin/contacts`, { headers }).then((r) => setKontak((r.data.items || []).filter((c) => c.nama)))
      .catch(() => {});
  }, [headers]);

  const saran = useMemo(() => {
    const q = String(f?.pelanggan || "").trim().toUpperCase();
    if (!q) return [];
    return kontak.filter((c) => (c.nama + " " + (c.perusahaan || "")).toUpperCase().includes(q) && c.nama.toUpperCase() !== q).slice(0, 6);
  }, [kontak, f?.pelanggan]);

  const tampil = useMemo(() => items.filter((p) => !filter || p.status === filter), [items, filter]);
  const total = useMemo(() => tampil.reduce((a, p) => ({ nilai: a.nilai + (p.hitung?.nilai_kontrak || 0), biaya: a.biaya + (p.hitung?.total_biaya || 0), margin: a.margin + (p.hitung?.margin || 0) }), { nilai: 0, biaya: 0, margin: 0 }), [tampil]);

  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const tambahBiaya = (jenis) => setF((x) => ({ ...x, biaya: [...x.biaya, { id: uid(), jenis, label: LABEL[jenis] || "", amount: "", keterangan: "" }] }));
  const ubahBiaya = (id, k, v) => setF((x) => ({ ...x, biaya: x.biaya.map((b) => (b.id === id ? { ...b, [k]: v } : b)) }));
  const hapusBiaya = (id) => setF((x) => ({ ...x, biaya: x.biaya.filter((b) => b.id !== id) }));
  const gantiKategori = (k) => setF((x) => {
    const valid = new Set(JENIS[k].map((j) => j[0]));
    // biaya yang jenisnya tidak ada di kategori baru dijadikan "lain" (label lama tetap, nominal tidak hilang)
    return { ...x, kategori: k, biaya: x.biaya.map((b) => (valid.has(b.jenis) ? b : { ...b, jenis: "lain", label: b.label || "" })) };
  });

  const simpan = async () => {
    if (!f.nama.trim()) { setMsg({ t: "Nama project wajib diisi", err: true }); return; }
    setBusy(true); setMsg({ t: "", err: false });
    const body = { ...f, nilai_kontrak: num(f.nilai_kontrak), biaya: f.biaya.map((b) => ({ ...b, amount: num(b.amount) })) };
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

  const Banner = msg.t ? <div style={{ margin: "0 0 12px", padding: "10px 12px", borderRadius: 8, background: msg.err ? "#3a1518" : "#10291a", color: msg.err ? C.red : C.green, fontSize: 14 }} data-testid="prj-msg">{msg.t}</div> : null;

  /* ───────── Form ───────── */
  if (f) {
    const h = hitung(f);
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
            <div><label style={lbl}>Asal</label><input style={inp} value={f.asal} onChange={(e) => set("asal", e.target.value)} /></div>
            <div><label style={lbl}>Tujuan</label><input style={inp} value={f.tujuan} onChange={(e) => set("tujuan", e.target.value)} /></div>
          </div>
          <div style={{ marginTop: 12 }}><label style={lbl}>Jenis project</label>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {KATEGORI.map((k) => <button key={k.key} style={btn(f.kategori === k.key)} onClick={() => gantiKategori(k.key)} data-testid={`prj-kat-${k.key}`}>{k.ic} {k.label}</button>)}
            </div></div>
          <div style={{ marginTop: 12 }}><label style={lbl}>Nilai kontrak / harga jual ke pelanggan (Rp)</label>
            <input style={{ ...inp, fontSize: 18, fontWeight: 800 }} inputMode="numeric" value={ribu(f.nilai_kontrak)} onChange={(e) => set("nilai_kontrak", e.target.value)} placeholder="0" data-testid="prj-nilai" /></div>
        </div>

        <div style={{ background: C.card, border: `1px solid ${C.line}`, borderRadius: 12, padding: 14, marginBottom: 14 }}>
          <div style={{ fontWeight: 800, marginBottom: 4 }}>Biaya Project</div>
          <div style={{ fontSize: 12, color: C.mute, marginBottom: 10 }}>Tekan tombol untuk menambah baris biaya. Boleh lebih dari satu baris per jenis.</div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
            {JENIS[f.kategori].map(([k, l]) => <button key={k} style={btn(false, C.gold)} onClick={() => tambahBiaya(k)} data-testid={`prj-add-${k}`}>+ {l}</button>)}
          </div>
          {f.biaya.length === 0 ? <div style={{ color: C.mute, fontSize: 14, padding: "8px 0" }}>Belum ada biaya.</div> : null}
          {f.biaya.map((b) => (
            <div key={b.id} style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "flex-end", marginBottom: 10, paddingBottom: 10, borderBottom: `1px solid ${C.line}` }} data-testid={`prj-biaya-${b.jenis}`}>
              <div style={{ flex: "2 1 170px", minWidth: 0 }}><label style={lbl}>{b.jenis === "lain" ? "Nama biaya (manual)" : "Jenis biaya"}</label>
                {b.jenis === "lain"
                  ? <input style={inp} value={b.label} onChange={(e) => ubahBiaya(b.id, "label", e.target.value)} placeholder="mis. Uang jalan, pelabuhan" data-testid="prj-lain-label" />
                  : <div style={{ ...inp, background: "#0a1019" }}>{LABEL[b.jenis] || b.label}</div>}</div>
              <div style={{ flex: "1 1 130px", minWidth: 0 }}><label style={lbl}>Nominal (Rp)</label><input style={inp} inputMode="numeric" value={ribu(b.amount)} onChange={(e) => ubahBiaya(b.id, "amount", e.target.value)} placeholder="0" data-testid="prj-amount" /></div>
              <div style={{ flex: "3 1 170px", minWidth: 0 }}><label style={lbl}>Keterangan</label><input style={inp} value={b.keterangan} onChange={(e) => ubahBiaya(b.id, "keterangan", e.target.value)} placeholder="opsional" /></div>
              <button onClick={() => hapusBiaya(b.id)} style={{ ...btn(false), padding: "10px 12px" }} aria-label="Hapus baris">✕</button>
            </div>
          ))}
        </div>

        <div style={{ background: C.card, border: `1px solid ${warna}`, borderRadius: 12, padding: 14, marginBottom: 14 }} data-testid="prj-ringkas">
          <div style={{ display: "flex", justifyContent: "space-between", padding: "4px 0" }}><span style={{ color: C.mute }}>Nilai kontrak</span><b>{fRp(h.nilai)}</b></div>
          <div style={{ display: "flex", justifyContent: "space-between", padding: "4px 0" }}><span style={{ color: C.mute }}>Total biaya</span><b>{fRp(h.total)}</b></div>
          <div style={{ display: "flex", justifyContent: "space-between", padding: "8px 0 0", borderTop: `1px solid ${C.line}`, marginTop: 6, fontSize: 18 }}>
            <span style={{ fontWeight: 800 }}>{h.margin < 0 ? "Rugi" : "Margin"}</span>
            <b style={{ color: warna }} data-testid="prj-margin">{fRp(h.margin)}{h.pct != null ? ` (${h.pct.toString().replace(".", ",")}%)` : ""}</b></div>
          <div style={{ fontSize: 11, color: C.mute, marginTop: 6 }}>Margin kotor = nilai kontrak − seluruh biaya di atas. Belum memperhitungkan pajak.</div>
        </div>

        <div style={{ marginBottom: 14 }}><label style={lbl}>Catatan</label><textarea style={{ ...inp, minHeight: 70 }} value={f.catatan} onChange={(e) => set("catatan", e.target.value)} /></div>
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
          <button key={p.id} onClick={() => { setF({ ...kosong(), ...p, nilai_kontrak: String(p.nilai_kontrak || ""), biaya: (p.biaya || []).map((b) => ({ ...b, amount: String(b.amount || "") })) }); setMsg({ t: "", err: false }); }}
            style={{ display: "block", width: "100%", textAlign: "left", background: C.card, border: `1px solid ${C.line}`, borderRadius: 12, padding: 14, marginBottom: 10, color: C.ink, cursor: "pointer" }} data-testid={`prj-${p.id}`}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "flex-start" }}>
              <div><div style={{ fontWeight: 800 }}>{kat?.ic} {p.nama}</div>
                <div style={{ fontSize: 13, color: C.mute }}>{p.pelanggan || "—"}{p.asal || p.tujuan ? ` · ${p.asal || "?"} → ${p.tujuan || "?"}` : ""}</div></div>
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
