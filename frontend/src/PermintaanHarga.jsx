/*
  Upload Permintaan Harga: unggah lembar harga dari pelanggan (Excel/CSV, atau foto/PDF) -> baris terisi otomatis,
  HPP diambil dari harga beli supplier, admin menyetel MARGIN -> Biaya Pengiriman terisi -> unduh Excel / buat penawaran.
  Tidak menyimpan apa pun ke database; semua angka bisa diubah per baris sebelum dipakai.
*/
import { useMemo, useRef, useState } from "react";
import axios from "axios";
import { PenawaranCetakButton, METODE_LIST } from "./PenawaranCetak";
import { gabungModa, hargaBaris, entriPenawaran, hargaDariHpp, punyaHpp, isiDariHpp } from "./hitungPermintaan";

const API = `${process.env.REACT_APP_BACKEND_URL || ""}/api`;
const rp = (n) => (Number(n) > 0 ? "Rp " + Number(n).toLocaleString("id-ID") : "—");
const IN = { background: "var(--hd-card,#0d1117)", border: "1px solid var(--hd-line-2,#30363d)", borderRadius: 6, padding: "6px 9px", color: "var(--hd-ink,#e6edf3)", fontSize: 12.5, outline: "none", fontFamily: "inherit" };
const BTN = { padding: "8px 14px", borderRadius: 8, border: "1px solid var(--hd-line-2,#30363d)", background: "var(--hd-raise,#161b22)", color: "var(--hd-ink,#e6edf3)", fontWeight: 700, fontSize: 12.5, cursor: "pointer" };

export default function PermintaanHarga({ headers }) {
  const [rows, setRows] = useState([]);
  const [info, setInfo] = useState({ nama: "", total: 0, cocok: 0, tanpa: 0 });
  const [margin, setMargin] = useState("10");
  const [kepada, setKepada] = useState("");
  const [pilihModa, setPilihModa] = useState([]);   // chip metode yang dicentang
  const [modaManual, setModaManual] = useState("");
  const [modaBaris, setModaBaris] = useState({});    // { indeksBaris: "Kapal Laut + Car Carrier" }
  const [centang, setCentang] = useState({});        // { indeksBaris: true }
  const [manual, setManual] = useState({});          // { indeksBaris: "isian admin" }
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [open, setOpen] = useState(true);
  const fileRef = useRef(null);

  const unggah = async (f) => {
    if (!f) return;
    setBusy(true); setErr("");
    try {
      const fd = new FormData(); fd.append("file", f);
      const r = await axios.post(`${API}/admin/penawaran/permintaan-harga`, fd, { headers, timeout: 180000 });
      setRows(r.data.rows || []); setManual({}); setModaBaris({}); setCentang({});
      setInfo({ nama: f.name, total: r.data.total, cocok: r.data.cocok, tanpa: r.data.tanpa_hpp });
    } catch (e) {
      setErr(e?.response?.data?.detail || "Gagal membaca file. Coba Excel/CSV.");
    } finally { setBusy(false); if (fileRef.current) fileRef.current.value = ""; }
  };

  const harga = useMemo(() => rows.map((r, i) => hargaBaris(r, margin, manual[i])), [rows, margin, manual]);
  const entri = useMemo(() => entriPenawaran(rows, margin, manual, modaBaris), [rows, margin, manual, modaBaris]);
  const modaTerpilih = gabungModa(pilihModa, METODE_LIST, modaManual);
  const idxCentang = rows.map((_, i) => i).filter((i) => centang[i]);
  const semuaCentang = rows.length > 0 && idxCentang.length === rows.length;
  const terapkan = (idxs) => setModaBaris((m) => { const n = { ...m }; idxs.forEach((i) => { if (modaTerpilih) n[i] = modaTerpilih; else delete n[i]; }); return n; });
  const kosong = harga.filter((h) => h <= 0).length;

  const unduhExcel = async () => {
    try {
      const body = { judul: kepada ? `Penawaran ${kepada}` : "Penawaran harga", rows: rows.map((r, i) => ({ tipe: r.tipe, asal: r.asal, tujuan: r.tujuan, harga: harga[i] })) };
      const r = await axios.post(`${API}/admin/penawaran/permintaan-harga/xlsx`, body, { headers, responseType: "blob" });
      const a = document.createElement("a"); a.href = URL.createObjectURL(r.data);
      a.download = `penawaran-${(kepada || "harga").toLowerCase().replace(/[^a-z0-9]+/g, "-")}.xlsx`; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 1500);
    } catch { setErr("Gagal membuat file Excel."); }
  };

  const badge = (r) => r.cocok === "kendaraan" ? { t: `kendaraan sama · ${r.n}x`, c: "var(--hd-green,#3fb950)" } : r.cocok === "rute" ? { t: `rute sama (kendaraan lain) · ${r.n}x`, c: "var(--hd-amber,#d29922)" } : r.cocok === "wilayah" ? { t: `tujuan sama, asal sekitar Jakarta · ${r.n}x`, c: "var(--hd-amber,#d29922)" } : { t: "belum ada HPP", c: "var(--hd-red,#f85149)" };

  return (
    <div data-testid="ph" style={{ border: "1px solid var(--hd-line,#2b3445)", borderRadius: 10, background: "var(--hd-card,#0f1520)", color: "var(--hd-ink,#e6edf3)", marginBottom: 12 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 12px", flexWrap: "wrap" }}>
        <b style={{ color: "var(--hd-gold,#EF9F27)", fontSize: 13.5 }}>Unggah permintaan harga</b>
        <span style={{ fontSize: 11.5, color: "var(--hd-mute,#8b98ad)", flex: 1, minWidth: 180 }}>Unggah lembar dari pelanggan (Excel/CSV/foto/PDF). HPP terisi otomatis, Anda tinggal setel margin.</span>
        <input ref={fileRef} type="file" accept=".xlsx,.xlsm,.csv,image/*,application/pdf" style={{ display: "none" }} onChange={(e) => unggah(e.target.files[0])} data-testid="ph-file" />
        <button style={{ ...BTN, background: "var(--hd-gold,#EF9F27)", color: "#000", border: "none" }} disabled={busy} onClick={() => fileRef.current && fileRef.current.click()} data-testid="ph-pilih">{busy ? "Membaca…" : rows.length ? "Ganti file" : "Pilih file"}</button>
        {rows.length > 0 && <button style={BTN} onClick={() => setOpen((o) => !o)}>{open ? "Ciutkan" : "Buka"}</button>}
      </div>
      {err && <div style={{ padding: "0 12px 10px", color: "var(--hd-red,#f85149)", fontSize: 12.5 }} data-testid="ph-err">{err}</div>}
      {rows.length > 0 && open && (
        <div style={{ padding: "0 12px 12px" }}>
          <div style={{ fontSize: 12, color: "var(--hd-mute,#8b98ad)", marginBottom: 8 }} data-testid="ph-ringkas">
            <b style={{ color: "var(--hd-ink,#e6edf3)" }}>{info.nama}</b> · {info.total} baris · <span style={{ color: "var(--hd-green,#3fb950)" }}>{info.cocok} ada HPP</span> · <span style={{ color: info.tanpa ? "var(--hd-red,#f85149)" : "var(--hd-mute,#8b98ad)" }}>{info.tanpa} belum ada HPP</span>
          </div>
          <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", marginBottom: 10 }}>
            <label style={{ fontSize: 12, color: "var(--hd-ink-2,#d9c58a)", display: "flex", alignItems: "center", gap: 6 }}>Margin %
              <input style={{ ...IN, width: 70 }} inputMode="decimal" value={margin} onChange={(e) => setMargin(e.target.value.replace(/[^0-9.]/g, ""))} data-testid="ph-margin" />
            </label>
            <input style={{ ...IN, minWidth: 170 }} placeholder="Kepada (nama pelanggan)" value={kepada} onChange={(e) => setKepada(e.target.value)} data-testid="ph-kepada" />
            <button style={BTN} onClick={() => setManual((m) => isiDariHpp(rows, margin, m))} data-testid="ph-isi-semua" title="Isi Biaya Pengiriman semua baris yang punya HPP dengan HPP + margin">Isi dari HPP + margin</button>
            <button style={BTN} onClick={unduhExcel} data-testid="ph-excel">Unduh Excel (Biaya Pengiriman terisi)</button>
            <span data-testid="ph-penawaran-wrap"><PenawaranCetakButton rows={entri} namaPt={kepada} style={{ padding: "8px 14px", fontSize: 12.5 }} /></span>
          </div>
          <div style={{ border: "1px solid var(--hd-line,#1c2433)", borderRadius: 8, padding: 10, marginBottom: 10 }} data-testid="ph-moda-panel">
            <div style={{ fontSize: 12, color: "var(--hd-ink-2,#d9c58a)", fontWeight: 700, marginBottom: 6 }}>Moda Pengiriman — centang metode, lalu terapkan ke baris</div>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 8 }}>
              {METODE_LIST.map((m) => {
                const on = pilihModa.includes(m);
                return <button key={m} type="button" data-testid="ph-chip" aria-pressed={on} onClick={() => setPilihModa((p) => on ? p.filter((x) => x !== m) : [...p, m])}
                  style={{ ...BTN, padding: "6px 12px", background: on ? "var(--hd-gold,#EF9F27)" : "var(--hd-raise,#161b22)", color: on ? "#000" : "var(--hd-ink,#e6edf3)", borderColor: on ? "var(--hd-gold,#EF9F27)" : "var(--hd-line-2,#30363d)" }}>{on ? "✓ " : ""}{m}</button>;
              })}
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              <input style={{ ...IN, flex: 1, minWidth: 180 }} placeholder="atau ketik manual, mis. Kapal Laut + Car Carrier" value={modaManual} onChange={(e) => setModaManual(e.target.value)} data-testid="ph-moda-manual" />
              <button style={BTN} disabled={!idxCentang.length} onClick={() => terapkan(idxCentang)} data-testid="ph-moda-centang">Terapkan ke {idxCentang.length} baris dicentang</button>
              <button style={BTN} onClick={() => terapkan(rows.map((_, i) => i))} data-testid="ph-moda-semua">Terapkan ke semua baris</button>
            </div>
            <div style={{ fontSize: 11.5, color: "var(--hd-mute,#8b98ad)", marginTop: 6 }}>Dipilih: <b style={{ color: "var(--hd-ink,#e6edf3)" }}>{modaTerpilih || "— (kosong: terapkan akan mengosongkan moda baris)"}</b></div>
          </div>
          {kosong > 0 && <div style={{ fontSize: 12, color: "var(--hd-amber,#d29922)", marginBottom: 8 }} data-testid="ph-kosong">{kosong} baris belum punya harga (isi manual di kolom Biaya Pengiriman). Baris itu tidak ikut ke penawaran.</div>}
          <div style={{ maxHeight: 420, overflow: "auto", border: "1px solid var(--hd-line,#1c2433)", borderRadius: 8 }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5, color: "var(--hd-ink,#e6edf3)", background: "var(--hd-card,#0f1520)" }}>
              <thead><tr style={{ position: "sticky", top: 0, background: "var(--hd-raise,#161b22)", color: "var(--hd-mute,#8b98ad)", textAlign: "left" }}>
                <th style={{ padding: "7px 8px" }}><input type="checkbox" aria-label="Centang semua" checked={semuaCentang} onChange={(e) => setCentang(e.target.checked ? Object.fromEntries(rows.map((_, i) => [i, true])) : {})} data-testid="ph-centang-semua" /></th>
                {["No", "Tipe Kendaraan", "Pengambilan", "Pengiriman", "Moda", "HPP", "Biaya Pengiriman"].map((h) => <th key={h} style={{ padding: "7px 8px", fontSize: 11, textTransform: "uppercase", whiteSpace: "nowrap" }}>{h}</th>)}
              </tr></thead>
              <tbody>
                {rows.map((r, i) => {
                  const b = badge(r);
                  return (
                    <tr key={i} data-testid="ph-row" style={{ borderTop: "1px solid var(--hd-line,#1c2433)", color: "var(--hd-ink,#e6edf3)" }}>
                      <td style={{ padding: "6px 8px" }}><input type="checkbox" aria-label={`Centang baris ${i + 1}`} checked={!!centang[i]} onChange={(e) => setCentang((c) => { const n = { ...c }; if (e.target.checked) n[i] = true; else delete n[i]; return n; })} data-testid="ph-centang" /></td>
                      <td style={{ padding: "6px 8px", color: "var(--hd-mute,#8b98ad)" }}>{r.no || i + 1}</td>
                      <td style={{ padding: "6px 8px" }}>{r.tipe}</td>
                      <td style={{ padding: "6px 8px" }}>{r.asal}</td>
                      <td style={{ padding: "6px 8px" }}>{r.tujuan}</td>
                      <td style={{ padding: "6px 8px", fontSize: 11.5, color: modaBaris[i] ? "var(--hd-gold,#EF9F27)" : "var(--hd-mute,#8b98ad)" }} data-testid="ph-moda-baris">{modaBaris[i] || "—"}</td>
                      <td style={{ padding: "6px 8px", whiteSpace: "nowrap" }}>
                        <div>{rp(r.hpp)}</div>
                        <div style={{ fontSize: 10.5, color: b.c }} title={r.n > 1 ? `Median dari ${r.n} harga (terendah ${rp(r.min)}, tertinggi ${rp(r.max)})` : ""}>{b.t}</div>
                        {punyaHpp(r) && manual[i] == null && (
                          <button type="button" style={{ ...BTN, padding: "2px 8px", fontSize: 10.5, marginTop: 3 }} onClick={() => setManual((m) => ({ ...m, [i]: hargaDariHpp(r.hpp, margin).toLocaleString("id-ID") }))} data-testid="ph-pakai">pakai HPP + margin</button>
                        )}
                      </td>
                      <td style={{ padding: "4px 8px" }}>
                        <input style={{ ...IN, width: 130, textAlign: "right", fontWeight: 700, borderColor: manual[i] ? "var(--hd-gold,#EF9F27)" : "var(--hd-line-2,#30363d)" }} inputMode="numeric"
                          value={manual[i] != null ? manual[i] : (harga[i] > 0 ? harga[i].toLocaleString("id-ID") : "")}
                          placeholder="isi manual"
                          onChange={(e) => { const v = e.target.value.replace(/\D/g, ""); setManual((m) => { const n = { ...m }; if (v) n[i] = Number(v).toLocaleString("id-ID"); else delete n[i]; return n; }); }}
                          data-testid="ph-harga" />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div style={{ fontSize: 11.5, color: "var(--hd-mute,#a89868)", marginTop: 8 }}>Harga dari HPP = HPP + margin, dibulatkan ke atas ribuan. Kolom HPP memakai median harga beli supplier (lunas): rute yang sama, lalu tujuan yang sama dari asal sekitar Jakarta (Cikarang, Bekasi, dll); kendaraan yang serupa diprioritaskan. Biaya Pengiriman sengaja dikosongkan: HPP hanya acuan (hijau = kendaraan sama, oranye = perkiraan). Isi manual, tekan “pakai HPP + margin” per baris, atau “Isi dari HPP + margin” untuk semua baris ber-HPP. Isian manual berbingkai oranye.</div>
        </div>
      )}
    </div>
  );
}
