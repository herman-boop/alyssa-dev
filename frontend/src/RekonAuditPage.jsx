/* Tab Rekon-Audit (Tahap 1, port dari Felis): unggah rekening koran BCA (PDF), riwayat impor, dan pencarian transaksi.
   Jawaban yang dicari: "supplier ini sudah saya transfer belum". Pencarian adalah alur utama; pencocokan tagihan & Audit Mekari
   masih di Felis (Tahap 2/3).

   Dua hal yang tidak boleh dilonggarkan:
   - Hasil KOSONG tidak pernah dinyatakan "belum dibayar": nama di keterangan bank sering berbeda dari nama resmi supplier.
   - Transaksi PEND (belum dibukukan BCA, tanpa tanggal) selalu dilaporkan di blok sendiri: filter tanggal membuangnya diam-diam. */
import { useCallback, useEffect, useRef, useState } from "react";
import axios from "axios";
import { periksaBatch, namaPeriode, namaBulan, MAKS_BERKAS } from "./rekonAuditBatch";

const API = (process.env.REACT_APP_BACKEND_URL || "") + "/api";
const FELIS = (process.env.REACT_APP_FELIS_URL || "https://felis-alyssa-production.up.railway.app").replace(/\/+$/, "");
const BATAS_MUATAN = 2000;   // pagar pencarian tanpa kata kunci di atas rekening koran bertahun-tahun; sisanya lewat "Muat lebih banyak"

const rp = (n) => "Rp " + (Number(n) || 0).toLocaleString("id-ID", { maximumFractionDigits: 2 });
const fTgl = (s) => { if (!s) return "PEND"; const [y, m, d] = String(s).slice(0, 10).split("-"); return y && m && d ? `${d}/${m}/${y}` : s; };
const fWaktu = (s) => { try { return new Date(s).toLocaleString("id-ID", { dateStyle: "short", timeStyle: "short" }); } catch { return s; } };
const detail = (e) => e?.response?.data?.detail || e?.message || "Gagal";

const card = { color: "#e6edf3", background: "#161b22", border: "1px solid #30363d", borderRadius: 12, padding: 14, marginBottom: 12 };
const inp = { background: "#0d1117", border: "1px solid #30363d", borderRadius: 8, padding: "8px 12px", color: "#e6edf3", fontSize: 13, width: "100%", boxSizing: "border-box", fontFamily: "inherit" };
const lbl = { fontSize: 11, color: "#8b949e", fontWeight: 700, textTransform: "uppercase", letterSpacing: ".4px", display: "block", marginBottom: 4 };
const btn = (bg, fg) => ({ padding: "9px 16px", borderRadius: 8, border: "none", background: bg, color: fg, fontWeight: 800, fontSize: 12.5, cursor: "pointer" });
const grid = { display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(170px,1fr))", gap: 10 };
const th = { textAlign: "left", fontSize: 11, color: "#8b949e", fontWeight: 700, padding: "6px 8px", borderBottom: "1px solid #30363d", whiteSpace: "nowrap" };
const td = { fontSize: 12.5, padding: "6px 8px", borderBottom: "1px solid #21262d", verticalAlign: "top" };
const KOSONG = { cari: "", entitas: "", bulan: "", tahun: "", dari: "", sampai: "", hanya_debit: false };

export default function RekonAuditPage() {
  const headers = { "x-admin-pin": typeof window !== "undefined" ? (localStorage.getItem("aal_admin_pin") || "") : "" };
  const [entitas, setEntitas] = useState([]);
  const [pemilik, setPemilik] = useState("");               // wajib dipilih sebelum berkas bisa dipilih; tidak ada nilai bawaan
  const [busy, setBusy] = useState(false);
  const [pesan, setPesan] = useState({ t: "", err: false });
  const [prog, setProg] = useState([]);                      // status per berkas selama impor
  const [riwayat, setRiwayat] = useState({ items: [], jumlah_transaksi: 0 });
  const [f, setF] = useState(KOSONG);
  const [berlaku, setBerlaku] = useState(null);             // potret filter saat pencarian dijalankan = acuan tabel & ringkasan
  const [hasil, setHasil] = useState(null);
  const [loading, setLoading] = useState(false);
  const [galat, setGalat] = useState("");
  const giliran = useRef(0);                                 // pemuatan yang sudah tidak berlaku berhenti diam tanpa menyentuh layar

  const muatRiwayat = useCallback(async () => {
    try { const r = await axios.get(`${API}/admin/rekon-bank/riwayat`, { headers }); setRiwayat(r.data); } catch (e) { /* tampil kosong */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    muatRiwayat();
    axios.get(`${API}/admin/rekon-bank/entitas`, { headers }).then((r) => setEntitas(r.data.items || [])).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ───────── unggah ───────── */
  const proses = async (daftar) => {
    const files = Array.from(daftar || []);
    if (!files.length) return;
    if (!pemilik) { setPesan({ t: "Pilih dulu rekening milik siapa.", err: true }); return; }
    if (files.length > MAKS_BERKAS) { setPesan({ t: `Maksimal ${MAKS_BERKAS} file rekening koran dalam satu import.`, err: true }); return; }
    setBusy(true); setPesan({ t: "", err: false });
    setProg(files.map((x) => ({ nama: x.name, st: "membaca" })));

    // 1. Baca periode SEMUA berkas tanpa menyimpan. Satu saja gagal -> tidak ada yang disimpan (tidak setengah jalan).
    const baca = [];
    for (let i = 0; i < files.length; i += 1) {
      try {
        const fd = new FormData(); fd.append("berkas", files[i]);
        const r = await axios.post(`${API}/admin/rekon-bank/periode`, fd, { headers, timeout: 120000 });
        baca.push({ file: files[i], periode: r.data.periode, info: r.data });
      } catch (e) { baca.push({ file: files[i], galat: detail(e) }); }
    }
    if (baca.some((b) => b.galat)) {
      setProg(baca.map((b) => ({ nama: b.file.name, st: b.galat ? "gagal" : "siap", ket: b.galat || namaPeriode(b.periode) })));
      setPesan({ t: "Ada berkas yang tidak bisa dibaca, jadi belum ada yang disimpan. Perbaiki atau keluarkan berkas itu, lalu pilih ulang.", err: true });
      setBusy(false); return;
    }
    const cek = periksaBatch(baca);
    if (!cek.boleh) { setProg([]); setPesan({ t: cek.alasan, err: true }); setBusy(false); return; }

    // 2. Proses dari bulan paling lama, bukan menurut urutan memilih berkas.
    const urut = cek.urut;
    setProg(urut.map((b) => ({ nama: b.file.name, st: "menunggu", ket: namaPeriode(b.periode) })));
    let gagal = 0;
    for (let i = 0; i < urut.length; i += 1) {
      const b = urut[i];
      setProg((p) => p.map((x, k) => (k === i ? { ...x, st: "menyimpan" } : x)));
      try {
        const fd = new FormData(); fd.append("entitas", pemilik); fd.append("berkas", b.file);
        const r = await axios.post(`${API}/admin/rekon-bank/unggah`, fd, { headers, timeout: 180000 });
        setProg((p) => p.map((x, k) => (k === i ? { ...x, st: "ok", hasil: r.data } : x)));
      } catch (e) {
        gagal += 1;
        setProg((p) => p.map((x, k) => (k === i ? { ...x, st: "gagal", ket: detail(e) } : x)));
      }
    }
    setPesan(gagal ? { t: `${gagal} berkas gagal disimpan; lihat alasannya di daftar. Yang lain sudah tersimpan.`, err: true }
                   : { t: `Selesai: ${urut.length} berkas diproses.`, err: false });
    setBusy(false); muatRiwayat();
  };

  /* ───────── pencarian ───────── */
  const params = (kr) => ({ cari: kr.cari, entitas: kr.entitas, bulan: kr.bulan, tahun: kr.tahun, dari: kr.dari, sampai: kr.sampai, hanya_debit: kr.hanya_debit ? "1" : "" });

  const cari = async () => {
    const kr = { ...f, cari: f.cari.replace(/\s+/g, " ").trim() };   // spasi ganda dirapatkan: pencocokan harfiah
    if (kr.dari && kr.sampai && kr.dari > kr.sampai) { setGalat("Rentang tanggal terbalik: 'Dari' lebih besar dari 'Sampai'."); return; }   // kosong di sini terbaca "belum dibayar"
    const g = ++giliran.current;
    setGalat(""); setLoading(true); setBerlaku(kr); setHasil(null);
    try {
      let skip = 0, semua = [], awal = null;
      for (;;) {
        const r = await axios.get(`${API}/admin/rekon-bank/transaksi`, { headers, params: { ...params(kr), limit: 500, skip } });
        if (g !== giliran.current) return;
        if (!awal) awal = r.data;
        semua = semua.concat(r.data.items); skip += r.data.items.length;
        setHasil({ ...awal, items: semua, ada_lagi: r.data.ada_lagi });
        if (!r.data.ada_lagi || semua.length >= BATAS_MUATAN) break;
      }
    } catch (e) { if (g === giliran.current) setGalat(detail(e)); }
    finally { if (g === giliran.current) setLoading(false); }
  };

  const lagi = async () => {
    if (!hasil || !berlaku) return;
    const g = ++giliran.current; setLoading(true);
    try {
      const r = await axios.get(`${API}/admin/rekon-bank/transaksi`, { headers, params: { ...params(berlaku), limit: 500, skip: hasil.items.length } });
      if (g !== giliran.current) return;
      setHasil((h) => ({ ...h, items: h.items.concat(r.data.items), ada_lagi: r.data.ada_lagi }));
    } catch (e) { if (g === giliran.current) setGalat(detail(e)); }
    finally { if (g === giliran.current) setLoading(false); }
  };

  const kosongkan = () => { giliran.current += 1; setF(KOSONG); setBerlaku(null); setHasil(null); setGalat(""); setLoading(false); };
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });
  const labelEnt = (k) => entitas.find((x) => x.kode === k)?.label || k;

  const ring = hasil?.ringkasan; const pend = hasil?.pending;

  return (
    <div data-testid="rekon-audit-page" style={{ color: "#e6edf3" }}>
      {pesan.t ? <div style={{ ...card, color: pesan.err ? "#f85149" : "#3fb950", fontSize: 13 }} data-testid="rekon-audit-pesan">{pesan.t}</div> : null}

      {/* ── 1. Unggah ── */}
      <div style={card}>
        <div style={{ fontWeight: 800, marginBottom: 6 }}>1. Rekening Koran BCA</div>
        <div style={{ fontSize: 12.5, color: "#8b949e", marginBottom: 10 }}>
          Pilih beberapa PDF sekaligus, maksimal {MAKS_BERKAS} file dan 12 bulan per import. Urutan memilih tidak perlu diatur: sistem memproses dari bulan paling lama.
          E-statement bulanan dan Mutasi Rekening (rentang tanggal) sama-sama didukung. Berkas yang sama tidak akan tersimpan dua kali.
        </div>
        <label style={lbl}>Rekening milik siapa?</label>
        <select style={inp} value={pemilik} onChange={(e) => setPemilik(e.target.value)} disabled={busy} data-testid="rekon-pemilik">
          <option value="">— pilih dulu —</option>
          {entitas.map((x) => <option key={x.kode} value={x.kode}>{x.label}</option>)}
        </select>
        <label style={{ ...btn(pemilik && !busy ? "#f5a623" : "#3a3f47", pemilik && !busy ? "#111" : "#8b949e"), display: "block", textAlign: "center", marginTop: 10, cursor: pemilik && !busy ? "pointer" : "not-allowed" }}>
          {busy ? "⏳ Memproses…" : "+ Upload Rekening Koran BCA"}
          <input type="file" multiple accept="application/pdf,.pdf" hidden disabled={!pemilik || busy} data-testid="rekon-berkas"
                 onChange={(e) => { const x = e.target.files; proses(x); e.target.value = ""; }} />
        </label>
        {!pemilik ? <div style={{ fontSize: 11.5, color: "#d29922", marginTop: 6 }}>Pilih pemilik rekening dulu. PT dan CV tidak boleh tercampur, dan tidak ada pilihan bawaan.</div> : null}
        <div style={{ textAlign: "center", fontSize: 13, marginTop: 10 }} data-testid="rekon-jumlah">{(riwayat.jumlah_transaksi || 0).toLocaleString("id-ID")} transaksi bank tersimpan</div>

        {prog.length ? (
          <div style={{ marginTop: 10, fontSize: 12.5 }}>
            {prog.map((p, i) => (
              <div key={i} style={{ borderTop: "1px solid #21262d", padding: "6px 0" }}>
                <b>{{ ok: "✅", gagal: "❌", menyimpan: "⏳", membaca: "⏳", siap: "✔️", menunggu: "…" }[p.st] || ""} {p.nama}</b>
                {p.ket ? <span style={{ color: p.st === "gagal" ? "#f85149" : "#8b949e" }}> — {p.ket}</span> : null}
                {p.hasil ? (
                  <div style={{ color: "#8b949e" }}>
                    {p.hasil.dibaca} dibaca · <b style={{ color: "#3fb950" }}>{p.hasil.baru} baru</b> · {p.hasil.sudah_ada} sudah ada
                    {p.hasil.dilunasi_pending ? ` · ${p.hasil.dilunasi_pending} PEND terisi tanggalnya` : ""}
                    {p.hasil.pending_baru ? ` · ${p.hasil.pending_baru} PEND baru` : ""}
                    {p.hasil.perlu_diperiksa ? ` · ${p.hasil.perlu_diperiksa} perlu diperiksa` : ""}
                    {p.hasil.irisan > 0 && p.hasil.baru > 0 ? <div style={{ color: "#d29922" }}>⚠ {p.hasil.irisan} transaksi dari unggahan lain sudah ada di rentang tanggal ini. Periksa kemungkinan kembar.</div> : null}
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        ) : null}
      </div>

      {/* ── 2. Riwayat impor ── */}
      <div style={card}>
        <details>
          <summary style={{ fontWeight: 800, cursor: "pointer" }}>2. Riwayat Import ({riwayat.items.length})</summary>
          <div style={{ overflowX: "auto", marginTop: 8 }}>
            <table style={{ borderCollapse: "collapse", width: "100%" }}>
              <thead><tr>{["Rekening", "Periode", "Berkas", "Baru", "Sudah ada", "Waktu"].map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
              <tbody>
                {riwayat.items.map((r) => (
                  <tr key={r.id}>
                    <td style={td}>{r.entitas_label}</td>
                    <td style={td}>{r.rentang ? `${fTgl(r.rentang.mulai)} – ${fTgl(r.rentang.selesai)}` : namaPeriode(r.periode)}</td>
                    <td style={td}>{r.berkas}</td><td style={td}>{r.baru}</td><td style={td}>{r.sudah_ada}</td><td style={{ ...td, whiteSpace: "nowrap" }}>{fWaktu(r.waktu)}</td>
                  </tr>
                ))}
                {!riwayat.items.length ? <tr><td style={td} colSpan={6}>Belum ada impor.</td></tr> : null}
              </tbody>
            </table>
          </div>
        </details>
      </div>

      {/* ── 3. Cari ── */}
      <div style={card}>
        <div style={{ fontWeight: 800, marginBottom: 6 }}>3. Cari Transaksi Bank</div>
        <div style={{ fontSize: 12.5, color: "#8b949e", marginBottom: 10 }}>Untuk menjawab "supplier ini sudah saya transfer belum". Pencarian berjalan saat tombol ditekan, bukan saat mengetik.</div>
        <div style={grid}>
          <div><label style={lbl}>Kata kunci (nama / referensi)</label><input style={inp} value={f.cari} onChange={set("cari")} placeholder="mis. SUGENG RIYANTO" data-testid="rekon-cari" onKeyDown={(e) => e.key === "Enter" && cari()} /></div>
          <div><label style={lbl}>Rekening</label>
            <select style={inp} value={f.entitas} onChange={set("entitas")}><option value="">Semua</option>{entitas.map((x) => <option key={x.kode} value={x.kode}>{x.label}</option>)}</select></div>
          <div><label style={lbl}>Bulan</label>
            <select style={inp} value={f.bulan} onChange={set("bulan")}><option value="">Semua</option>{Array.from({ length: 12 }, (_, i) => <option key={i} value={i + 1}>{namaBulan(i + 1)}</option>)}</select></div>
          <div><label style={lbl}>Tahun</label><input style={inp} inputMode="numeric" value={f.tahun} onChange={set("tahun")} placeholder="2026" /></div>
          <div><label style={lbl}>Dari tanggal</label><input style={inp} type="date" value={f.dari} onChange={set("dari")} /></div>
          <div><label style={lbl}>Sampai tanggal</label><input style={inp} type="date" value={f.sampai} onChange={set("sampai")} /></div>
        </div>
        <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 12.5, marginTop: 10 }}>
          <input type="checkbox" checked={f.hanya_debit} onChange={set("hanya_debit")} /> Hanya uang keluar (debit)
        </label>
        <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
          <button style={btn("#238636", "#fff")} onClick={cari} disabled={loading} data-testid="rekon-cari-btn">{loading ? "⏳ Mencari…" : "Cari / Terapkan Filter"}</button>
          <button style={btn("#30363d", "#e6edf3")} onClick={kosongkan}>Kosongkan</button>
        </div>
        {galat ? <div style={{ color: "#f85149", fontSize: 13, marginTop: 8 }} data-testid="rekon-galat">{galat}</div> : null}
      </div>

      {hasil && berlaku ? (
        <div style={card} data-testid="rekon-hasil">
          <div style={{ fontSize: 11.5, color: "#8b949e", marginBottom: 8 }}>
            Filter berlaku: {[berlaku.cari && `“${berlaku.cari}”`, berlaku.entitas && labelEnt(berlaku.entitas), berlaku.bulan && namaBulan(berlaku.bulan), berlaku.tahun, berlaku.dari && `dari ${fTgl(berlaku.dari)}`, berlaku.sampai && `s/d ${fTgl(berlaku.sampai)}`, berlaku.hanya_debit && "uang keluar saja"].filter(Boolean).join(" · ") || "tanpa filter (semua)"}
          </div>

          {pend && pend.jumlah > 0 ? (
            <div style={{ border: "1px solid #d29922", background: "#2a2110", borderRadius: 10, padding: 10, marginBottom: 10 }} data-testid="rekon-pend">
              <b style={{ color: "#d29922" }}>⚠ {pend.jumlah} transaksi belum dibukukan BCA (PEND) — {rp(pend.debit)} keluar{pend.kredit ? `, ${rp(pend.kredit)} masuk` : ""}</b>
              <div style={{ fontSize: 12, color: "#c9b27a", margin: "4px 0 6px" }}>
                Uangnya sudah bergerak tetapi BCA belum menetapkan tanggal bukunya, jadi tidak ikut disaring tanggal dan tidak ikut ringkasan di bawah. Ini pergerakan paling baru di rekening.
              </div>
              <div style={{ overflowX: "auto" }}>
                <table style={{ borderCollapse: "collapse", width: "100%" }}><tbody>
                  {pend.items.map((t) => <tr key={t.id}><td style={td}>{t.keterangan}</td><td style={{ ...td, textAlign: "right", whiteSpace: "nowrap" }}>{t.debit ? `− ${rp(t.debit)}` : `+ ${rp(t.kredit)}`}</td></tr>)}
                </tbody></table>
              </div>
            </div>
          ) : null}

          <div style={{ ...grid, marginBottom: 10 }} data-testid="rekon-ringkasan">
            <div style={{ background: "#0d1117", borderRadius: 8, padding: 10 }}><div style={{ fontSize: 11, color: "#8b949e" }}>Transaksi bertanggal</div><b style={{ fontSize: 16 }}>{ring.jumlah.toLocaleString("id-ID")}</b></div>
            <div style={{ background: "#0d1117", borderRadius: 8, padding: 10 }}><div style={{ fontSize: 11, color: "#8b949e" }}>Total uang keluar (debit)</div><b style={{ fontSize: 16, color: "#f85149" }}>{rp(ring.debit)}</b></div>
            <div style={{ background: "#0d1117", borderRadius: 8, padding: 10 }}><div style={{ fontSize: 11, color: "#8b949e" }}>Total uang masuk (kredit)</div><b style={{ fontSize: 16, color: "#3fb950" }}>{rp(ring.kredit)}</b></div>
          </div>

          {hasil.items.length === 0 ? (
            <div style={{ fontSize: 13, color: "#d29922" }} data-testid="rekon-kosong">
              Tidak ada transaksi bertanggal yang cocok dengan kata kunci dan periode ini. <b>Ini bukan berarti belum dibayar:</b> nama di keterangan bank sering
              berbeda dari nama resmi supplier. Coba persingkat kata kunci (mis. satu nama belakang) atau longgarkan periodenya.
              {pend && pend.jumlah > 0 ? " Perhatikan juga transaksi PEND di atas." : ""}
            </div>
          ) : (
            <div style={{ overflowX: "auto" }}>
              <table style={{ borderCollapse: "collapse", width: "100%", minWidth: 620 }}>
                <thead><tr>{["Tanggal", "Keterangan", "Debit", "Kredit", "Saldo"].map((h) => <th key={h} style={th}>{h}</th>)}{!berlaku.entitas ? <th style={th}>Rekening</th> : null}</tr></thead>
                <tbody>
                  {hasil.items.map((t) => (
                    <tr key={t.id}>
                      <td style={{ ...td, whiteSpace: "nowrap" }}>{fTgl(t.tanggal)}</td>
                      <td style={td}>{t.keterangan}{t.referensi ? <div style={{ fontSize: 11, color: "#8b949e" }}>{t.referensi}</div> : null}{t.duplikat ? <div style={{ fontSize: 11, color: "#d29922" }}>kembar di berkas yang sama</div> : null}</td>
                      <td style={{ ...td, textAlign: "right", whiteSpace: "nowrap", color: t.debit ? "#f85149" : undefined }}>{t.debit ? rp(t.debit) : ""}</td>
                      <td style={{ ...td, textAlign: "right", whiteSpace: "nowrap", color: t.kredit ? "#3fb950" : undefined }}>{t.kredit ? rp(t.kredit) : ""}</td>
                      <td style={{ ...td, textAlign: "right", whiteSpace: "nowrap" }}>{t.saldo == null ? "" : rp(t.saldo)}</td>
                      {!berlaku.entitas ? <td style={td}>{labelEnt(t.entitas)}</td> : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {hasil.items.length > 0 && hasil.ada_lagi ? (
            <div style={{ marginTop: 10, fontSize: 12.5 }}>
              Menampilkan {hasil.items.length.toLocaleString("id-ID")} dari {ring.jumlah.toLocaleString("id-ID")} transaksi. Jumlah dan total di atas sudah mencakup semuanya.{" "}
              <button style={btn("#1f6feb", "#fff")} onClick={lagi} disabled={loading}>Muat lebih banyak</button>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* ── Belum dipindah (Tahap 2/3) ── */}
      <div style={{ ...card, fontSize: 12.5, color: "#8b949e" }}>
        <b style={{ color: "#e6edf3" }}>Belum dipindah ke sini:</b> pencocokan pembayaran supplier dengan tagihan, Audit Mekari, dan cetak laporan PDF masih berjalan di Felis (login terpisah).
        {" "}<a href={`${FELIS}/#/audit`} target="_blank" rel="noopener noreferrer" style={{ color: "#58a6ff" }}>Audit Pembayaran Supplier ↗</a>
        {" · "}<a href={`${FELIS}/#/mekari`} target="_blank" rel="noopener noreferrer" style={{ color: "#58a6ff" }}>Audit Mekari ↗</a>
      </div>
    </div>
  );
}
