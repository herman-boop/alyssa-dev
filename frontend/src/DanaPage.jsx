import { useCallback, useEffect, useMemo, useState } from "react";
import axios from "axios";
import { printDanaPengajuan, printDanaLaporan, STATUS_LABEL } from "./danaReport";

/* Dana & Mutasi: dana investor masuk + pindah dana antar rekening dengan alur Diajukan (Ulpah) → ACC (Hermansyah, password khusus) → Ditransfer. */
const API = (process.env.REACT_APP_BACKEND_URL || "") + "/api";
const rp = (n) => (Number(n) < 0 ? "-" : "") + "Rp " + Math.abs(Number(n) || 0).toLocaleString("id-ID");
const card = { color: "#e6edf3", background: "#161b22", border: "1px solid #30363d", borderRadius: 12, padding: 14, marginBottom: 12 };
const inp = { background: "#0d1117", border: "1px solid #30363d", borderRadius: 8, padding: "8px 12px", color: "#e6edf3", fontSize: 13, width: "100%", boxSizing: "border-box", fontFamily: "inherit" };
const lbl = { fontSize: 11, color: "#8b949e", fontWeight: 700, textTransform: "uppercase", letterSpacing: ".4px", display: "block", marginBottom: 4 };
const btn = (bg, fg) => ({ padding: "8px 14px", borderRadius: 8, border: "none", background: bg, color: fg, fontWeight: 800, fontSize: 12.5, cursor: "pointer" });
const WARNA = { diajukan: "#d29922", disetujui: "#58a6ff", ditransfer: "#3fb950", ditolak: "#f85149", dibatalkan: "#8b949e" };
const fTgl = (s) => { if (!s) return "-"; const [y, m, d] = String(s).slice(0, 10).split("-"); return y && m && d ? `${d}/${m}/${y}` : s; };

export default function DanaPage() {
  const headers = useMemo(() => ({ "x-admin-pin": typeof window !== "undefined" ? (localStorage.getItem("aal_admin_pin") || "") : "" }), []);
  const [accs, setAccs] = useState([]);
  const [data, setData] = useState({ pengajuan: [], investor: [], pengaju: "Ulpah", penyetuju: "Hermansyah", pw_set: null });
  const [msg, setMsg] = useState({ t: "", err: false });
  const [busy, setBusy] = useState(false);
  const [fi, setFi] = useState({ account_id: "", investor: "", amount: "", tanggal: "", catatan: "", jenis: "pinjaman", rate: "4", file: null });
  const [loans, setLoans] = useState([]);
  const [sarOpen, setSarOpen] = useState(false);
  const [kontak, setKontak] = useState([]);       // nama dari menu Pelanggan & Kontak (saran saat mengetik nama investor)
  const [pa, setPa] = useState(null);           // aksi pinjaman { id, mode: "imbal"|"notice"|"lunasi", periode, account_id, tanggal, password }
  const [fp, setFp] = useState({ from_id: "", to_id: "", amount: "", keperluan: "", tanggal: "" });
  const [aksi, setAksi] = useState(null);       // { id, mode: "acc"|"tolak"|"transfer"|"batal", ... }
  const [lap, setLap] = useState({ dari: "", sampai: "" });
  const [pw, setPw] = useState({ cur: "", nw: "", nw2: "" });

  const load = useCallback(async () => {
    // Tiap data dimuat sendiri-sendiri: satu yang gagal tidak mengosongkan yang lain.
    const [a, d, l] = await Promise.allSettled([axios.get(`${API}/admin/kas/accounts`, { headers }), axios.get(`${API}/admin/dana`, { headers }), axios.get(`${API}/admin/dana/pinjaman`, { headers })]);
    const gagal = [];
    if (a.status === "fulfilled") setAccs((a.value.data.items || []).filter((x) => x.aktif !== false)); else gagal.push("rekening");
    if (d.status === "fulfilled") setData(d.value.data); else gagal.push("pengajuan");
    if (l.status === "fulfilled") setLoans(l.value.data.items || []); else gagal.push("pinjaman investor");
    if (gagal.length) {
      const e = [a, d, l].find((x) => x.status === "rejected")?.reason;
      setMsg({ t: `Gagal memuat ${gagal.join(", ")}${e?.response?.status ? ` (kode ${e.response.status})` : ""}. ${e?.response?.data?.detail || "Coba muat ulang."}`, err: true });
    }
  }, [headers]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { axios.get(`${API}/admin/contacts`, { headers }).then((r) => setKontak((r.data.items || []).map((c) => c.nama).filter(Boolean))).catch(() => {}); }, [headers]);
  // Saran nama: investor yang pernah dicatat (otomatis tersimpan lewat dana masuk/pinjaman) lebih dulu, lalu nama dari Kontak.
  const saranNama = useMemo(() => {
    const seen = new Set(), out = [];
    const tambah = (n) => { const t = String(n || "").trim(), k = t.toUpperCase(); if (t && !seen.has(k)) { seen.add(k); out.push(t); } };
    (data.investor || []).forEach((t) => tambah(t.ref?.investor));
    loans.forEach((l) => tambah(l.investor));
    kontak.forEach(tambah);
    return out;
  }, [data.investor, loans, kontak]);
  const saranCocok = useMemo(() => {
    const q = String(fi.investor || "").trim().toUpperCase();
    if (!q) return [];
    return saranNama.filter((n) => n.toUpperCase().includes(q) && n.toUpperCase() !== q).slice(0, 6);
  }, [saranNama, fi.investor]);

  const run = async (fn, ok) => {
    setBusy(true); setMsg({ t: "", err: false });
    try { await fn(); setMsg({ t: ok, err: false }); await load(); return true; }
    catch (e) { setMsg({ t: e.response?.data?.detail || "Gagal", err: true }); return false; }
    finally { setBusy(false); }
  };

  const simpanInvestor = () => run(async () => {
    const fd = new FormData();
    Object.entries({ account_id: fi.account_id, investor: fi.investor, amount: fi.amount, tanggal: fi.tanggal, catatan: fi.catatan, jenis: fi.jenis, rate_pct: fi.jenis === "pinjaman" ? fi.rate : "" }).forEach(([k, v]) => fd.append(k, v || ""));
    if (fi.file) fd.append("bukti", fi.file);
    await axios.post(`${API}/admin/dana/investor`, fd, { headers, timeout: 60000 });
    setFi({ account_id: fi.account_id, investor: "", amount: "", tanggal: "", catatan: "", jenis: fi.jenis, rate: fi.rate, file: null });
  }, "Dana investor tercatat masuk.");

  const ajukan = () => run(async () => {
    await axios.post(`${API}/admin/dana/pengajuan`, fp, { headers });
    setFp({ ...fp, amount: "", keperluan: "" });
  }, "Pengajuan dibuat. Menunggu ACC.");

  const kirimAksi = async () => {
    const a = aksi; if (!a) return;
    const ok = await run(async () => {
      if (a.mode === "acc") await axios.post(`${API}/admin/dana/${a.id}/acc`, { password: a.password, catatan: a.catatan }, { headers });
      else if (a.mode === "tolak") await axios.post(`${API}/admin/dana/${a.id}/tolak`, { password: a.password, alasan: a.alasan }, { headers });
      else if (a.mode === "batal") await axios.post(`${API}/admin/dana/${a.id}/batal`, { alasan: a.alasan }, { headers });
      else {
        const fd = new FormData(); fd.append("tanggal", a.tanggal || ""); fd.append("biaya_admin", a.biaya || "0");
        if (a.file) fd.append("bukti", a.file);
        await axios.post(`${API}/admin/dana/${a.id}/transfer`, fd, { headers, timeout: 60000 });
      }
    }, a.mode === "acc" ? "Pengajuan di-ACC." : a.mode === "tolak" ? "Pengajuan ditolak." : a.mode === "batal" ? "Pengajuan dibatalkan." : "Transfer dikonfirmasi — saldo rekening sudah berpindah.");
    if (ok) setAksi(null);
  };

  const kirimPa = async () => {
    const a = pa; if (!a) return;
    const path = a.mode === "imbal" ? "imbal" : a.mode === "notice" ? "pemberitahuan" : "lunasi";
    const ok = await run(async () => {
      await axios.post(`${API}/admin/dana/pinjaman/${a.id}/${path}`, { periode: a.periode, account_id: a.account_id, tanggal: a.tanggal, password: a.password }, { headers });
    }, a.mode === "imbal" ? "Imbal hasil dibayar dan tercatat di Kas & Bank serta Biaya." : a.mode === "notice" ? "Pemberitahuan pelunasan dicatat. Pokok bisa dikembalikan 1 bulan setelah tanggal ini." : "Pokok dikembalikan 100%. Pinjaman lunas.");
    if (ok) setPa(null);
  };

  const buatLaporan = async () => {
    try { const r = await axios.get(`${API}/admin/dana/laporan`, { headers, params: lap }); printDanaLaporan(r.data); }
    catch (e) { setMsg({ t: e.response?.data?.detail || "Gagal membuat laporan", err: true }); }
  };

  const simpanPw = () => run(async () => {
    if (pw.nw.length < 6) throw { response: { data: { detail: "Password minimal 6 karakter." } } };
    if (pw.nw !== pw.nw2) throw { response: { data: { detail: "Ketik ulang password baru dengan sama." } } };
    await axios.post(`${API}/admin/dana-pw/set`, { new_password: pw.nw, current_password: data.pw_set ? pw.cur : undefined }, { headers });
    setPw({ cur: "", nw: "", nw2: "" });
  }, "Password ACC Dana tersimpan.");

  const optRek = accs.map((a) => <option key={a.id} value={a.id}>{a.nama} — {rp(a.saldo)}</option>);
  const grid = { display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(200px,1fr))", gap: 10 };

  return (
    <div data-testid="dana-page" style={{ color: "#e6edf3" }}>
      {msg.t ? <div style={{ ...card, color: msg.err ? "#f85149" : "#3fb950", fontSize: 13 }}>{msg.t}</div> : null}

      <div style={card}>
        <div style={{ fontWeight: 800, marginBottom: 8 }}>Saldo Rekening</div>
        <div style={grid}>{accs.map((a) => <div key={a.id} style={{ background: "#0d1117", borderRadius: 8, padding: 10 }}><div style={{ fontSize: 11, color: "#8b949e" }}>{a.nama}</div><div style={{ fontSize: 16, fontWeight: 800 }}>{rp(a.saldo)}</div></div>)}</div>
        {accs.length < 3 ? <div style={{ fontSize: 11.5, color: "#d29922", marginTop: 8 }}>Pastikan rekening BRI PT (Induk), BCA PT, dan BCA Hermansyah sudah dibuat di menu Kas &amp; Bank.</div> : null}
      </div>

      <div style={card}>
        <div style={{ fontWeight: 800, marginBottom: 8 }}>1. Dana Investor Masuk</div>
        <div style={grid}>
          <div><label style={lbl}>Masuk ke rekening</label><select style={inp} value={fi.account_id} onChange={(e) => setFi({ ...fi, account_id: e.target.value })}><option value="">Pilih…</option>{optRek}</select></div>
          <div style={{ position: "relative" }}><label style={lbl}>Nama investor</label>
            <input style={inp} autoComplete="off" value={fi.investor} placeholder="ketik, nama yang pernah ada muncul" data-testid="dana-investor-nama"
              onFocus={() => setSarOpen(true)} onBlur={() => setTimeout(() => setSarOpen(false), 200)}
              onChange={(e) => { setFi({ ...fi, investor: e.target.value }); setSarOpen(true); }} />
            {sarOpen && saranCocok.length ? (
              <div style={{ position: "absolute", left: 0, right: 0, top: "100%", zIndex: 20, marginTop: 2, background: "#0d1117", border: "1px solid #58a6ff", borderRadius: 8, overflow: "hidden" }} data-testid="dana-saran-nama">
                {saranCocok.map((n) => (
                  <div key={n} role="button" tabIndex={0} style={{ padding: "10px 12px", fontSize: 14, cursor: "pointer", borderBottom: "1px solid #21262d" }}
                    onMouseDown={(e) => { e.preventDefault(); setFi((f) => ({ ...f, investor: n })); setSarOpen(false); }}
                    onTouchStart={(e) => { e.preventDefault(); setFi((f) => ({ ...f, investor: n })); setSarOpen(false); }}>{n}</div>
                ))}
              </div>
            ) : null}</div>
          <div><label style={lbl}>Nominal (Rp)</label><input style={inp} inputMode="numeric" value={fi.amount} onChange={(e) => setFi({ ...fi, amount: e.target.value })} placeholder="300000000" /></div>
          <div><label style={lbl}>Tanggal</label><input style={inp} type="date" value={fi.tanggal} onChange={(e) => setFi({ ...fi, tanggal: e.target.value })} /></div>
          <div><label style={lbl}>Jenis dana</label><select style={inp} value={fi.jenis} onChange={(e) => setFi({ ...fi, jenis: e.target.value })}><option value="pinjaman">Pinjaman (imbal hasil bulanan, pokok dikembalikan)</option><option value="modal">Modal / penyertaan</option></select></div>
          {fi.jenis === "pinjaman" ? <div><label style={lbl}>Imbal hasil (% per bulan dari pokok)</label><input style={inp} inputMode="decimal" value={fi.rate} onChange={(e) => setFi({ ...fi, rate: e.target.value })} /></div> : null}
          <div><label style={lbl}>Catatan</label><input style={inp} value={fi.catatan} onChange={(e) => setFi({ ...fi, catatan: e.target.value })} /></div>
          <div><label style={lbl}>Bukti (opsional)</label><input style={inp} type="file" accept="image/*,.pdf" onChange={(e) => setFi({ ...fi, file: e.target.files?.[0] || null })} /></div>
        </div>
        <button style={{ ...btn("#238636", "#fff"), marginTop: 10 }} disabled={busy || !fi.account_id || !fi.investor || !fi.amount} onClick={simpanInvestor}>Catat dana masuk</button>
        <div style={{ fontSize: 11.5, color: "#8b949e", marginTop: 6 }}>Dicatat sebagai mutasi masuk (bukan pendapatan). {fi.jenis === "pinjaman" ? "Jadwal imbal hasil dibuat otomatis: tiap bulan pada tanggal yang sama dengan tanggal dana masuk." : ""}</div>
        {data.investor.length ? <div style={{ marginTop: 10, fontSize: 12.5 }}>{data.investor.slice(0, 8).map((t) => <div key={t.id} style={{ display: "flex", justifyContent: "space-between", borderTop: "1px solid #21262d", padding: "5px 0" }}><span>{fTgl(t.tanggal)} · {t.ref?.investor || t.keterangan}</span><b>{rp(t.amount)}</b></div>)}</div> : null}
      </div>

      <div style={card}>
        <div style={{ fontWeight: 800, marginBottom: 8 }}>2. Pengajuan Pemindahan Dana <span style={{ fontWeight: 400, color: "#8b949e", fontSize: 12 }}>(diajukan oleh {data.pengaju})</span></div>
        <div style={grid}>
          <div><label style={lbl}>Dari rekening</label><select style={inp} value={fp.from_id} onChange={(e) => setFp({ ...fp, from_id: e.target.value })}><option value="">Pilih…</option>{optRek}</select></div>
          <div><label style={lbl}>Ke rekening</label><select style={inp} value={fp.to_id} onChange={(e) => setFp({ ...fp, to_id: e.target.value })}><option value="">Pilih…</option>{optRek}</select></div>
          <div><label style={lbl}>Nominal (Rp)</label><input style={inp} inputMode="numeric" value={fp.amount} onChange={(e) => setFp({ ...fp, amount: e.target.value })} /></div>
          <div><label style={lbl}>Tanggal</label><input style={inp} type="date" value={fp.tanggal} onChange={(e) => setFp({ ...fp, tanggal: e.target.value })} /></div>
        </div>
        <div style={{ marginTop: 10 }}><label style={lbl}>Keperluan</label><input style={inp} value={fp.keperluan} onChange={(e) => setFp({ ...fp, keperluan: e.target.value })} placeholder="mis. Bayar supplier (HPP) / biaya operasional" /></div>
        <button style={{ ...btn("#1f6feb", "#fff"), marginTop: 10 }} disabled={busy || !fp.from_id || !fp.to_id || !fp.amount || !fp.keperluan} onClick={ajukan}>Ajukan</button>
      </div>

      <div style={card}>
        <div style={{ fontWeight: 800, marginBottom: 8 }}>3. Daftar Pengajuan</div>
        {!data.pengajuan.length ? <div style={{ color: "#8b949e", fontSize: 13 }}>Belum ada pengajuan.</div> : null}
        {data.pengajuan.map((r) => (
          <div key={r.id} style={{ borderTop: "1px solid #21262d", padding: "10px 0" }} data-testid={`dana-${r.id}`}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
              <div><b>{r.no_dokumen}</b> · {fTgl(r.tanggal)}<div style={{ fontSize: 12.5 }}>{r.from_nama} → {r.to_nama} · <b>{rp(r.amount)}</b></div><div style={{ fontSize: 12, color: "#8b949e" }}>{r.keperluan}</div></div>
              <span style={{ alignSelf: "flex-start", fontSize: 11, fontWeight: 800, padding: "3px 10px", borderRadius: 20, border: `1px solid ${WARNA[r.status]}`, color: WARNA[r.status] }}>{STATUS_LABEL[r.status] || r.status}</span>
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
              {r.status === "diajukan" ? <>
                <button style={btn("#238636", "#fff")} onClick={() => setAksi({ id: r.id, mode: "acc", password: "", catatan: "" })}>ACC ({data.penyetuju})</button>
                <button style={btn("#da3633", "#fff")} onClick={() => setAksi({ id: r.id, mode: "tolak", password: "", alasan: "" })}>Tolak</button>
              </> : null}
              {r.status === "disetujui" ? <button style={btn("#1f6feb", "#fff")} onClick={() => setAksi({ id: r.id, mode: "transfer", tanggal: "", biaya: "", file: null })}>Sudah ditransfer</button> : null}
              {r.status === "diajukan" || r.status === "disetujui" ? <button style={btn("#30363d", "#e6edf3")} onClick={() => setAksi({ id: r.id, mode: "batal", alasan: "" })}>Batalkan</button> : null}
              <button style={btn("#30363d", "#e6edf3")} onClick={() => printDanaPengajuan(r, data.pengaju, data.penyetuju)}>Cetak</button>
            </div>
            {aksi && aksi.id === r.id ? (
              <div style={{ background: "#0d1117", borderRadius: 8, padding: 10, marginTop: 8 }}>
                {aksi.mode === "acc" || aksi.mode === "tolak" ? <>
                  <label style={lbl}>Password ACC Dana</label>
                  <input style={inp} type="password" autoComplete="off" value={aksi.password} onChange={(e) => setAksi({ ...aksi, password: e.target.value })} />
                </> : null}
                {aksi.mode === "acc" ? <><label style={{ ...lbl, marginTop: 8 }}>Catatan (opsional)</label><input style={inp} value={aksi.catatan} onChange={(e) => setAksi({ ...aksi, catatan: e.target.value })} /></> : null}
                {aksi.mode === "tolak" || aksi.mode === "batal" ? <><label style={{ ...lbl, marginTop: 8 }}>Alasan (wajib)</label><input style={inp} value={aksi.alasan} onChange={(e) => setAksi({ ...aksi, alasan: e.target.value })} /></> : null}
                {aksi.mode === "transfer" ? <div style={grid}>
                  <div><label style={lbl}>Tanggal transfer</label><input style={inp} type="date" value={aksi.tanggal} onChange={(e) => setAksi({ ...aksi, tanggal: e.target.value })} /></div>
                  <div><label style={lbl}>Biaya admin (Rp)</label><input style={inp} inputMode="numeric" value={aksi.biaya} onChange={(e) => setAksi({ ...aksi, biaya: e.target.value })} /></div>
                  <div><label style={lbl}>Bukti transfer</label><input style={inp} type="file" accept="image/*,.pdf" onChange={(e) => setAksi({ ...aksi, file: e.target.files?.[0] || null })} /></div>
                </div> : null}
                <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
                  <button style={btn("#1f6feb", "#fff")} disabled={busy} onClick={kirimAksi}>Kirim</button>
                  <button style={btn("#30363d", "#e6edf3")} onClick={() => setAksi(null)}>Tutup</button>
                </div>
              </div>
            ) : null}
          </div>
        ))}
      </div>

      <div style={card}>
        <div style={{ fontWeight: 800, marginBottom: 8 }}>4. Pinjaman Investor</div>
        {!loans.length ? <div style={{ color: "#8b949e", fontSize: 13 }}>Belum ada pinjaman investor. Catat dana masuk dengan jenis “Pinjaman” di langkah 1.</div> : null}
        {loans.map((l) => (
          <div key={l.id} style={{ borderTop: "1px solid #21262d", padding: "10px 0" }} data-testid={`pinjaman-${l.id}`}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
              <div><b>{l.investor}</b> · pokok <b>{rp(l.principal)}</b> · {l.rate_pct}%/bulan = <b>{rp(l.imbal_bulanan)}</b>/bulan
                <div style={{ fontSize: 12, color: "#8b949e" }}>Masuk {fTgl(l.tanggal_masuk)} · imbal tiap tanggal {String(l.tanggal_masuk).slice(8, 10)} · sudah dibayar {rp(l.imbal_dibayar)}</div>
                {l.status === "pemberitahuan" ? <div style={{ fontSize: 12, color: "#d29922" }}>Investor diberi tahu {fTgl(l.notice_date)} · pokok bisa dikembalikan mulai {fTgl(l.earliest_return)}</div> : null}
                {l.status === "lunas" ? <div style={{ fontSize: 12, color: "#3fb950" }}>Lunas {fTgl(l.tanggal_lunas)} · pokok dikembalikan 100%</div> : null}
              </div>
              <span style={{ alignSelf: "flex-start", fontSize: 11, fontWeight: 800, padding: "3px 10px", borderRadius: 20, border: `1px solid ${l.status === "lunas" ? "#3fb950" : l.n_terutang ? "#f85149" : "#58a6ff"}`, color: l.status === "lunas" ? "#3fb950" : l.n_terutang ? "#f85149" : "#58a6ff" }}>{l.status === "lunas" ? "Lunas" : l.n_terutang ? `${l.n_terutang} imbal jatuh tempo` : l.status === "pemberitahuan" ? "Proses pelunasan" : "Aktif"}</span>
            </div>
            <div style={{ marginTop: 6, fontSize: 12.5 }}>
              {l.jadwal.slice(-4).map((x) => (
                <div key={x.periode} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, padding: "3px 0" }}>
                  <span>{fTgl(x.due)} · {rp(x.amount)}</span>
                  {x.status === "dibayar" ? <span style={{ color: "#3fb950" }}>✔ dibayar {fTgl(x.dibayar?.tanggal)}</span>
                    : x.status === "akan_datang" ? <span style={{ color: "#8b949e" }}>akan datang</span>
                    : <button style={btn(x.status === "terlambat" ? "#da3633" : "#d29922", "#fff")} onClick={() => setPa({ id: l.id, mode: "imbal", periode: x.periode, account_id: "", tanggal: "", password: "" })}>{x.status === "terlambat" ? "Terlambat — bayar" : "Bayar imbal"}</button>}
                </div>
              ))}
            </div>
            {l.status === "aktif" ? <button style={{ ...btn("#30363d", "#e6edf3"), marginTop: 8 }} onClick={() => setPa({ id: l.id, mode: "notice", tanggal: "" })}>Beri tahu investor: pokok akan dikembalikan</button> : null}
            {l.status === "pemberitahuan" ? <button style={{ ...btn("#1f6feb", "#fff"), marginTop: 8 }} onClick={() => setPa({ id: l.id, mode: "lunasi", account_id: "", tanggal: "", password: "" })}>Kembalikan pokok 100%</button> : null}
            {pa && pa.id === l.id ? (
              <div style={{ background: "#0d1117", borderRadius: 8, padding: 10, marginTop: 8 }}>
                <div style={{ fontSize: 12.5, marginBottom: 8 }}>{pa.mode === "imbal" ? `Bayar imbal hasil periode ${pa.periode}` : pa.mode === "notice" ? "Catat tanggal investor diberi tahu. Pokok baru boleh dikembalikan 1 bulan setelahnya." : `Kembalikan pokok ${rp(l.principal)}`}</div>
                <div style={grid}>
                  {pa.mode !== "notice" ? <div><label style={lbl}>Dibayar dari rekening</label><select style={inp} value={pa.account_id} onChange={(e) => setPa({ ...pa, account_id: e.target.value })}><option value="">Pilih…</option>{optRek}</select></div> : null}
                  <div><label style={lbl}>Tanggal</label><input style={inp} type="date" value={pa.tanggal} onChange={(e) => setPa({ ...pa, tanggal: e.target.value })} /></div>
                  {pa.mode !== "notice" ? <div><label style={lbl}>Password ACC Dana</label><input style={inp} type="password" autoComplete="off" value={pa.password} onChange={(e) => setPa({ ...pa, password: e.target.value })} /></div> : null}
                </div>
                <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
                  <button style={btn("#1f6feb", "#fff")} disabled={busy || (pa.mode !== "notice" && !pa.account_id)} onClick={kirimPa}>Kirim</button>
                  <button style={btn("#30363d", "#e6edf3")} onClick={() => setPa(null)}>Tutup</button>
                </div>
              </div>
            ) : null}
          </div>
        ))}
      </div>

      <div style={card}>
        <div style={{ fontWeight: 800, marginBottom: 8 }}>5. Laporan Mutasi Dana</div>
        <div style={grid}>
          <div><label style={lbl}>Dari tanggal</label><input style={inp} type="date" value={lap.dari} onChange={(e) => setLap({ ...lap, dari: e.target.value })} /></div>
          <div><label style={lbl}>Sampai tanggal</label><input style={inp} type="date" value={lap.sampai} onChange={(e) => setLap({ ...lap, sampai: e.target.value })} /></div>
        </div>
        <button style={{ ...btn("#1f6feb", "#fff"), marginTop: 10 }} onClick={buatLaporan}>Cetak laporan (tanda tangan {data.pengaju} &amp; {data.penyetuju})</button>
      </div>

      <div style={card}>
        <div style={{ fontWeight: 800 }}>🔒 Password ACC Dana</div>
        <div style={{ fontSize: 11.5, color: "#8b949e", margin: "4px 0 10px" }}>{data.pw_set ? "Aktif. ACC dan penolakan meminta password ini. Salah 5x = diblokir 10 menit." : "BELUM DIATUR — ACC tidak bisa dilakukan sebelum password dibuat. Atur segera (hanya untuk Hermansyah)."}</div>
        {data.pw_set ? <input style={{ ...inp, marginBottom: 8 }} type="password" autoComplete="off" placeholder="Password lama" value={pw.cur} onChange={(e) => setPw({ ...pw, cur: e.target.value })} /> : null}
        <input style={{ ...inp, marginBottom: 8 }} type="password" autoComplete="off" placeholder="Password baru (min. 6 karakter)" value={pw.nw} onChange={(e) => setPw({ ...pw, nw: e.target.value })} />
        <input style={{ ...inp, marginBottom: 8 }} type="password" autoComplete="off" placeholder="Ulangi password" value={pw.nw2} onChange={(e) => setPw({ ...pw, nw2: e.target.value })} />
        <button style={btn("#0d2340", "#79c0ff")} disabled={busy} onClick={simpanPw}>{data.pw_set ? "Ganti password" : "Aktifkan password"}</button>
      </div>
    </div>
  );
}
