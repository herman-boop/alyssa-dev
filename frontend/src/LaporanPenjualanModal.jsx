/* "Laporan Penjualan per Pelanggan" -> Kartu Laporan (statement putih) dengan filter status Semua / Belum Lunas / Lunas.
   Kartu, PDF, Cetak, dan Excel membaca data yang SAMA (laporanPenjualan.js) dan mengikuti filter status yang aktif.
   Hanya membaca faktur dari Histori Dokumen (sudah terfilter entitas / pelanggan / tanggal); tidak mengubah data apa pun. */
import React, { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { getEntity } from "./docTheme";
import {
  susunKartu, ringkas, barisRingkasan, barisTotal, judulRingkasan, rp, namaBerkas,
  buatPdf, buatXlsx, warnaStatus, STATUS_LABEL, STATUS_URUT, TOL,
  susunDaftar, barisTotalDaftar, ketBayar, buatPdfDaftar, buatXlsxDaftar, namaBerkasDaftar, KOLOM_DAFTAR,
} from "./laporanPenjualan";

const LS_META = "aal_laporan_meta_v1";                       // No. CIF & RM per pelanggan (belum ada di data, diisi di sini)
const loadMeta = () => { try { return JSON.parse(localStorage.getItem(LS_META) || "{}"); } catch { return {}; } };
const NAVY = "#0f2a4a", ABU = "#5b6573", GARIS = "#cfd6df";
const AKSEN = "linear-gradient(90deg,#0cb4e4 0%,#3c6ccc 55%,#6c3cb4 100%)";
const FONT = "'Inter','Segoe UI',Arial,sans-serif";

const dataUrl = (url) => fetch(url).then((r) => (r.ok ? r.blob() : Promise.reject(new Error("logo")))).then((b) => new Promise((ok, no) => { const f = new FileReader(); f.onload = () => ok(f.result); f.onerror = no; f.readAsDataURL(b); }));

function Pil({ st, r, onPick, id }) {
  const aktif = r.status === st, c = warnaStatus(st);
  const lbl = st === "semua" ? `Semua Status (${r.hit.semua})` : st === "belum" ? `Belum Lunas (${r.hit.belum})` : `Lunas (${r.hit.lunas})`;
  return (
    <button type="button" onClick={() => onPick(st)} data-testid={id} aria-pressed={aktif}
      style={{ cursor: "pointer", fontFamily: FONT, fontSize: 12.5, fontWeight: 700, borderRadius: 999, padding: "5px 14px", border: `1.5px solid ${aktif ? c.fill : "#9aa5b4"}`, background: aktif ? c.fill : "#fff", color: aktif ? c.teks : NAVY }}>
      {aktif ? "✓ " : ""}{lbl}
    </button>
  );
}
const BarPil = ({ r, onPick, pos }) => (
  <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
    <span style={{ fontSize: 12.5, fontWeight: 700, color: NAVY }}>Filter Status Pembayaran:</span>
    {STATUS_URUT.map((st) => <Pil key={st} st={st} r={r} onPick={onPick} id={`lp-pill-${pos}-${st}`} />)}
    <span style={{ fontSize: 12, color: ABU }}>Status terpilih: <b>{STATUS_LABEL[r.status]}</b></span>
  </div>
);

function KartuLaporan({ kartu, meta, periode, status, onStatus, onMeta }) {
  const r = useMemo(() => ringkas(kartu, status), [kartu, status]);
  const br = barisRingkasan(r), tot = barisTotal(r), c = warnaStatus(r.status), ent = getEntity(kartu.entityId);
  const th = { background: "#000", color: "#fff", padding: "7px 10px", fontSize: 13, fontWeight: 700, textAlign: "left" };
  const td = { padding: "7px 10px", fontSize: 13, borderBottom: `1px solid ${GARIS}`, color: NAVY };
  const kecil = (judul, kol3, baris, tid) => (
    <table style={{ width: "100%", borderCollapse: "collapse", marginBottom: 14, border: `1px solid ${GARIS}` }} data-testid={tid}>
      <thead><tr><th style={th}>{judul}</th><th style={{ ...th, textAlign: "center", width: 110 }}>Mata Uang</th><th style={{ ...th, textAlign: "right", width: 220 }}>{kol3}</th></tr></thead>
      <tbody>{baris.map(([lbl, v, tebal, redup], i) => (
        <tr key={i}><td style={{ ...td, fontWeight: tebal ? 800 : 400, color: redup ? ABU : NAVY }}>{lbl}</td><td style={{ ...td, textAlign: "center", color: redup ? ABU : NAVY }}>IDR</td><td style={{ ...td, textAlign: "right", fontWeight: tebal ? 800 : 400, color: redup ? ABU : NAVY }}>{rp(v)}</td></tr>
      ))}</tbody>
    </table>
  );
  const input = { fontFamily: FONT, fontSize: 12, border: "1px solid #c6cdd8", borderRadius: 6, padding: "3px 8px", width: 130, color: NAVY, background: "#fbfcfe" };
  return (
    <div style={{ background: "#fff", color: NAVY, fontFamily: FONT, border: `1px solid ${GARIS}`, borderRadius: 10, overflow: "hidden", marginBottom: 18, boxShadow: "0 1px 6px rgba(15,42,74,0.08)" }} data-testid="lp-kartu">
      <div style={{ height: 6, background: AKSEN }} />
      <div style={{ padding: "18px 22px 20px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 16, flexWrap: "wrap", alignItems: "flex-start" }}>
          <div style={{ minWidth: 260, flex: 1 }}>
            <div style={{ fontSize: 22, fontWeight: 800, letterSpacing: 0.2 }} data-testid="lp-nama">{kartu.nama}</div>
            {meta.alamat ? <div style={{ fontSize: 13, color: ABU, marginTop: 3 }}>{meta.alamat}</div> : null}
            <div style={{ fontSize: 13.5, marginTop: 5 }} data-testid="lp-identitas">
              Periode: <b>{periode}</b>{meta.cif ? <> &nbsp;|&nbsp; No. CIF: <b>{meta.cif}</b></> : null}{meta.rm ? <> &nbsp;|&nbsp; RM: <b>{meta.rm}</b></> : null}
            </div>
            <div style={{ display: "flex", gap: 8, marginTop: 7, flexWrap: "wrap", alignItems: "center" }}>
              <input style={input} placeholder="No. CIF (opsional)" value={meta.cif || ""} onChange={(e) => onMeta({ cif: e.target.value })} data-testid="lp-cif" />
              <input style={input} placeholder="RM (opsional)" value={meta.rm || ""} onChange={(e) => onMeta({ rm: e.target.value })} data-testid="lp-rm" />
              <span style={{ fontSize: 11, color: "#8a94a3" }}>Diisi sekali, tersimpan di browser ini, ikut tercetak.</span>
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <img src={`${process.env.PUBLIC_URL || ""}${ent.logo || "/logo.png"}`} alt="" style={{ width: 62, height: 62, objectFit: "contain" }} />
            <div><div style={{ fontSize: 19, fontWeight: 800 }}>{ent.name}</div><div style={{ fontSize: 12.5, color: ABU }}>{ent.tagline || "Spesialis Pengiriman Kendaraan"}</div></div>
          </div>
        </div>

        <div style={{ margin: "16px 0 12px" }}><BarPil r={r} onPick={onStatus} pos="atas" /></div>
        <div style={{ background: c.fill, color: c.teks, borderRadius: 8, padding: "10px 14px", textAlign: "center", fontWeight: 800, fontSize: 15.5, marginBottom: 14 }} data-testid="lp-banner">{judulRingkasan(r.status)}</div>

        {kecil("Kategori Pelayanan", "Total Penjualan (DPP + PPN)", br.kat, "lp-tabel-kategori")}
        {kecil("Status Pembayaran", "Total Nominal", br.byr, "lp-tabel-status")}

        <div style={{ fontSize: 14, fontWeight: 800, margin: "16px 0 8px" }}>RINCIAN TRANSAKSI PENJUALAN (GARIS PUTUS-PUTUS)</div>
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", border: "1px dashed #8a94a3", minWidth: 760 }} data-testid="lp-rincian">
            <thead><tr>{["Tanggal", "No. Invoice / PO", "Deskripsi / Unit", "Total (IDR)", "Dibayar", "Sisa", "Status"].map((h, i) => (
              <th key={h} style={{ padding: "8px 10px", fontSize: 12.5, textAlign: i >= 3 ? "right" : "left", borderBottom: "1px dashed #8a94a3", borderRight: "1px dashed #c6cdd8" }}>{h}</th>))}</tr></thead>
            <tbody>
              {r.tampil.length === 0 ? <tr><td colSpan="7" style={{ padding: 14, textAlign: "center", color: ABU }}>Tidak ada faktur dengan status ini.</td></tr> : r.tampil.map((d) => (
                <tr key={d.id || d.no} data-testid="lp-baris" data-status={d.status}>
                  <td style={{ ...td, verticalAlign: "top", borderBottom: "1px dashed #c6cdd8", whiteSpace: "nowrap" }}>{d.tgl}</td>
                  <td style={{ ...td, verticalAlign: "top", borderBottom: "1px dashed #c6cdd8" }}><b>{d.no}</b>{d.po ? <div style={{ fontSize: 11.5, color: ABU }}>PO: {d.po}</div> : null}</td>
                  <td style={{ ...td, verticalAlign: "top", borderBottom: "1px dashed #c6cdd8" }}>{d.units.map((u, i) => <div key={i}>{u.ket}{u.qty > 1 ? ` (x${u.qty})` : ""}</div>)}</td>
                  <td style={{ ...td, verticalAlign: "top", borderBottom: "1px dashed #c6cdd8", textAlign: "right", whiteSpace: "nowrap" }}>{rp(d.total)}</td>
                  <td style={{ ...td, verticalAlign: "top", borderBottom: "1px dashed #c6cdd8", textAlign: "right", whiteSpace: "nowrap" }}>{rp(d.diterima)}</td>
                  <td style={{ ...td, verticalAlign: "top", borderBottom: "1px dashed #c6cdd8", textAlign: "right", whiteSpace: "nowrap", fontWeight: 700 }}>{rp(Math.max(0, d.sisa))}</td>
                  <td style={{ ...td, verticalAlign: "top", borderBottom: "1px dashed #c6cdd8", textAlign: "right", whiteSpace: "nowrap", fontWeight: 800, color: d.sisa > TOL ? "#b7791f" : "#15803d" }}>{d.sisa > TOL ? "BELUM LUNAS" : "LUNAS"}</td>
                </tr>))}
            </tbody>
          </table>
        </div>
        <div style={{ marginTop: 10, marginLeft: "auto", maxWidth: 560 }} data-testid="lp-total">
          {tot.map(([lbl, v, tebal], i) => {
            const akhir = i === tot.length - 1;
            return (
              <div key={i} data-testid={akhir ? "lp-grand" : undefined} style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "7px 12px", fontSize: akhir ? 14.5 : 13.5, fontWeight: tebal || akhir ? 800 : 500, borderBottom: akhir ? "none" : "1px dashed #8a94a3", background: akhir ? c.fill : "transparent", color: akhir ? c.teks : NAVY, borderRadius: akhir ? 6 : 0 }}>
                <span>{lbl}</span><span style={{ whiteSpace: "nowrap" }}>IDR {rp(v)}</span>
              </div>);
          })}
        </div>
        <div style={{ marginTop: 16 }}><BarPil r={r} onPick={onStatus} pos="bawah" /></div>
      </div>
    </div>
  );
}

/* Tampilan "Laporan Daftar Penjualan": satu tabel datar 7 kolom (data sama dengan PDF/Excel). */
function DaftarPenjualan({ f, periode, pelanggan, entitas, onStatus }) {
  const tot = barisTotalDaftar(f), c = warnaStatus(f.status);
  const r = { status: f.status, hit: f.hit };
  const th = (rata) => ({ textAlign: rata, padding: "7px 8px", fontSize: 12, fontWeight: 800, color: NAVY, borderBottom: "1.5px dashed #8a94a3", whiteSpace: "nowrap" });
  const td = (rata, ekstra) => ({ textAlign: rata, padding: "7px 8px", fontSize: 12.5, color: NAVY, borderBottom: "1px dashed #b7c0cc", verticalAlign: "top", ...ekstra });
  return (
    <div style={{ background: "#fff", color: NAVY, fontFamily: FONT, borderRadius: 4, boxShadow: "0 1px 6px rgba(15,42,74,.18)", marginBottom: 16, overflow: "hidden" }} data-testid="ld-kartu">
      <div style={{ height: 6, background: AKSEN }} />
      <div style={{ padding: "16px 20px 18px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
          <div>
            <div style={{ fontSize: 20, fontWeight: 800 }}>LAPORAN DAFTAR PENJUALAN</div>
            <div style={{ fontSize: 12.5, marginTop: 4 }}>Pelanggan: <b>{pelanggan}</b></div>
            <div style={{ fontSize: 12.5 }}>Periode: {periode}</div>
          </div>
          <div style={{ textAlign: "right" }}>
            <div style={{ fontSize: 15, fontWeight: 800 }}>{(entitas && entitas.name) || "PT. ALYSSA AUTO LOGISTIK"}</div>
            <div style={{ fontSize: 11.5, color: ABU }}>{(entitas && entitas.tagline) || "Spesialis Pengiriman Kendaraan"}</div>
          </div>
        </div>
        <div style={{ marginTop: 12 }}><BarPil r={r} onPick={onStatus} pos="daftar" /></div>
        <div style={{ margin: "12px 0", background: c.fill, color: c.teks, borderRadius: 8, textAlign: "center", fontWeight: 800, fontSize: 13.5, padding: "9px 10px" }} data-testid="ld-banner">DAFTAR PENJUALAN - {STATUS_LABEL[f.status]}</div>
        <div style={{ overflowX: "auto", border: "1.5px dashed #8a94a3", borderRadius: 4 }}>
          <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 760 }} data-testid="ld-tabel">
            <thead><tr>{KOLOM_DAFTAR.map((t, i) => <th key={t} style={th(i >= 3 && i <= 5 ? "right" : i === 6 ? "right" : "left")}>{t}</th>)}</tr></thead>
            <tbody>
              {f.grup.length === 0 ? <tr><td colSpan={7} style={td("center", { color: ABU })}>Tidak ada faktur dengan status ini.</td></tr> : null}
              {f.grup.map((g) => (
                <React.Fragment key={g.nama}>
                  {f.multi ? <tr><td colSpan={7} style={td("left", { background: "#eef2f7", fontWeight: 800 })} data-testid="ld-band">{g.nama} ({g.docs.length} dokumen)</td></tr> : null}
                  {g.docs.map((d) => (
                    <tr key={d.id || d.no} data-testid="ld-baris">
                      <td style={td("left", { whiteSpace: "nowrap" })}>{d.tgl}</td>
                      <td style={td("left", { fontWeight: 700 })}>{d.no}</td>
                      <td style={td("left", { color: d.bayar && d.bayar.length ? NAVY : ABU })}>{ketBayar(d).map((t, i) => <div key={i}>{t}</div>)}</td>
                      <td style={td("right", { whiteSpace: "nowrap" })}>{rp(d.total)}</td>
                      <td style={td("right", { whiteSpace: "nowrap" })}>{rp(d.diterima)}</td>
                      <td style={td("right", { whiteSpace: "nowrap", fontWeight: 800, color: d.sisa > TOL ? "#b45309" : NAVY })}>{rp(Math.max(0, d.sisa))}</td>
                      <td style={td("right", { whiteSpace: "nowrap", fontWeight: 800, color: d.status === "lunas" ? "#15803d" : "#b7791f" })}>{d.status === "lunas" ? "LUNAS" : "BELUM LUNAS"}</td>
                    </tr>))}
                </React.Fragment>))}
            </tbody>
          </table>
        </div>
        <div style={{ marginTop: 10, marginLeft: "auto", maxWidth: 520 }} data-testid="ld-total">
          {tot.map(([lbl, v, tebal], i) => {
            const akhir = i === tot.length - 1;
            return (
              <div key={i} data-testid={akhir ? "ld-grand" : undefined} style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "7px 12px", fontSize: akhir ? 14.5 : 13.5, fontWeight: tebal || akhir ? 800 : 500, borderBottom: akhir ? "none" : "1px dashed #9aa5b4", background: akhir ? c.fill : "transparent", color: akhir ? c.teks : NAVY }}>
                <span>{lbl}</span><span style={{ whiteSpace: "nowrap" }}>IDR {rp(v)}</span>
              </div>);
          })}
        </div>
        <div style={{ marginTop: 16 }}><BarPil r={r} onPick={onStatus} pos="daftar-bawah" /></div>
      </div>
    </div>
  );
}

export default function LaporanPenjualanModal({ docs, periode, helpers, ambilKontak, onClose }) {
  const kartuAll = useMemo(() => susunKartu(docs, helpers), [docs]);               // eslint-disable-line react-hooks/exhaustive-deps
  const [sel, setSel] = useState(kartuAll.length === 1 ? kartuAll[0].key : "__semua");
  const [status, setStatus] = useState("semua");
  const [mode, setMode] = useState("kartu");                    // "kartu" = Laporan per Pelanggan, "daftar" = Laporan Daftar Penjualan
  const [meta, setMeta] = useState(loadMeta);
  const [kontak, setKontak] = useState({});
  const [logo, setLogo] = useState(null);
  const [err, setErr] = useState("");
  const tampil = sel === "__semua" ? kartuAll : kartuAll.filter((k) => k.key === sel);

  useEffect(() => { dataUrl(`${process.env.PUBLIC_URL || ""}/logo.png`).then(setLogo).catch(() => setLogo(null)); }, []);
  useEffect(() => {                                                                  // alamat pelanggan dari buku Kontak (gagal = tanpa alamat)
    let batal = false;
    (async () => {
      for (const k of kartuAll) {
        if (batal || !ambilKontak) break;
        try { const c = await ambilKontak(k.nama); if (!batal) setKontak((m) => ({ ...m, [k.key]: (c && c.alamat) || "" })); } catch { /* tanpa alamat */ }
      }
    })();
    return () => { batal = true; };
  }, [kartuAll]);                                                                    // eslint-disable-line react-hooks/exhaustive-deps

  const metaOf = (k) => ({ alamat: kontak[k.key] || "", cif: (meta[k.key] || {}).cif || "", rm: (meta[k.key] || {}).rm || "", entitas: getEntity(k.entityId) });
  const ubahMeta = (k, p) => setMeta((m) => { const n = { ...m, [k.key]: { ...(m[k.key] || {}), ...p } }; try { localStorage.setItem(LS_META, JSON.stringify(n)); } catch { /* abaikan */ } return n; });
  const daftar = () => tampil.map((k) => ({ kartu: k, meta: metaOf(k) }));
  const ctx = () => ({ periode, status, logo });
  const nama = (ext) => namaBerkas(tampil.length === 1 ? tampil[0] : { nama: "Semua Pelanggan" }, status, ext);
  const dft = useMemo(() => susunDaftar(tampil, status), [tampil, status]);          // eslint-disable-line react-hooks/exhaustive-deps
  const labelPel = tampil.length === 1 ? tampil[0].nama : "Semua Pelanggan";
  const entDaftar = getEntity((tampil[0] || {}).entityId);
  const ctxD = () => ({ periode, status, logo, pelanggan: labelPel, entitas: entDaftar });
  const namaD = (ext) => namaBerkasDaftar(labelPel, status, ext);
  const bangunPdf = () => (mode === "daftar" ? buatPdfDaftar(dft, ctxD()) : buatPdf(daftar(), ctx()));
  const namaPdf = () => (mode === "daftar" ? namaD("pdf") : nama("pdf"));
  const jalan = async (fn) => { setErr(""); try { await fn(); } catch (e) { setErr(`Gagal membuat berkas: ${e && e.message ? e.message : e}`); } };
  const unduhPdf = () => jalan(async () => { bangunPdf().save(namaPdf()); });
  const cetak = () => jalan(async () => {
    const d = bangunPdf(); d.autoPrint();
    const w = window.open(d.output("bloburl"), "_blank");
    if (!w) d.save(namaPdf());                                                      // popup diblokir: unduh saja
  });
  const unduhXlsx = () => jalan(async () => {
    const blob = mode === "daftar" ? await buatXlsxDaftar(dft, ctxD()) : await buatXlsx(daftar(), ctx());
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = mode === "daftar" ? namaD("xlsx") : nama("xlsx");
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  });

  const totalDok = tampil.reduce((s, k) => s + k.docs.length, 0);
  return createPortal((
    <div className="adm-vars"><div className="adm-modal-bg" onClick={onClose} data-testid="adm-ppp-modal">
      <div className="adm-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 1100, width: "96vw" }}>
        <div className="adm-modal-head">
          <div>
            <div className="adm-modal-title">{mode === "daftar" ? "📋 Laporan Daftar Penjualan" : "📊 Laporan Penjualan per Pelanggan"}</div>
            <div className="adm-modal-sub">{periode} · {kartuAll.reduce((s, k) => s + k.docs.length, 0)} faktur · {kartuAll.length} pelanggan. Ikut filter Entitas, Pelanggan, dan Tanggal yang sedang dipakai.</div>
          </div>
          <button className="adm-modal-close" onClick={onClose} aria-label="Tutup">✕</button>
        </div>
        <div className="adm-modal-body" style={{ background: "#eef2f7", maxHeight: "72vh", overflowY: "auto" }}>
          <div style={{ marginBottom: 12, display: "flex", gap: 8, flexWrap: "wrap" }} role="tablist">
            {[["kartu", "📊 Laporan per Pelanggan (kartu)"], ["daftar", "📋 Laporan Daftar Penjualan (tabel)"]].map(([k, lbl]) => (
              <button key={k} type="button" role="tab" aria-selected={mode === k} onClick={() => setMode(k)} data-testid={`lp-tab-${k}`}
                style={{ cursor: "pointer", fontFamily: FONT, fontSize: 13, fontWeight: 800, borderRadius: 8, padding: "7px 14px", border: `1.5px solid ${mode === k ? "#3c6ccc" : "#9aa5b4"}`, background: mode === k ? "#3c6ccc" : "#fff", color: mode === k ? "#fff" : NAVY }}>{lbl}</button>))}
          </div>
          {kartuAll.length > 1 ? (
            <div style={{ marginBottom: 12, display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", color: NAVY, fontFamily: FONT, fontSize: 13 }}>
              <b>Pelanggan:</b>
              <select value={sel} onChange={(e) => setSel(e.target.value)} style={{ padding: "5px 8px", borderRadius: 6, border: "1px solid #c6cdd8", fontFamily: FONT }} data-testid="lp-pilih-pelanggan">
                <option value="__semua">Semua pelanggan ({kartuAll.length})</option>
                {kartuAll.map((k) => <option key={k.key} value={k.key}>{k.nama} ({k.docs.length})</option>)}
              </select>
              <span style={{ color: ABU }}>Satu kartu per pelanggan; Excel dibuat satu sheet per pelanggan.</span>
            </div>) : null}
          {totalDok === 0 ? <div style={{ color: NAVY, fontFamily: FONT }}>Tidak ada faktur pada filter ini.</div>
            : mode === "daftar" ? <DaftarPenjualan f={dft} periode={periode} pelanggan={labelPel} entitas={entDaftar} onStatus={setStatus} />
            : tampil.map((k) => <KartuLaporan key={k.key} kartu={k} meta={metaOf(k)} periode={periode} status={status} onStatus={setStatus} onMeta={(p) => ubahMeta(k, p)} />)}
          {err ? <div style={{ color: "#b91c1c", fontFamily: FONT, fontSize: 13 }} data-testid="lp-err">{err}</div> : null}
        </div>
        <div className="adm-modal-foot">
          <button className="adm-btn adm-btn-gold" onClick={unduhPdf} disabled={!totalDok} data-testid="lp-pdf">⬇️ Unduh PDF</button>
          <button className="adm-btn" onClick={cetak} disabled={!totalDok} data-testid="lp-cetak">🖨️ Cetak</button>
          <button className="adm-btn" onClick={unduhXlsx} disabled={!totalDok} data-testid="lp-xlsx">📗 Ekspor Excel (.xlsx)</button>
          <span style={{ flex: 1, fontSize: 11.5, opacity: 0.7 }}>PDF, Cetak, dan Excel memakai filter status yang sedang aktif: <b>{STATUS_LABEL[status]}</b>.</span>
          <button className="adm-btn adm-btn-ghost" onClick={onClose}>Tutup</button>
        </div>
      </div>
    </div></div>
  ), document.body);
}
