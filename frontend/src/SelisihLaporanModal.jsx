/* Laporan Selisih Harga & Rekap Pembayaran: kartu statement putih (HTML/CSS, teks vektor tajam, aman di-screenshot dan dikirim ke WA)
   + Unduh PDF (A4 portrait) / Cetak / Ekspor Excel (.xlsx). Semua mengikuti filter status dan periode yang sedang aktif.
   Murni membaca data PIC (`pic`) yang sudah dimuat; tidak mengubah data. Gaya inline supaya tidak bergantung CSS halaman lain. */
import React, { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { getEntity } from "./docTheme";
import {
  susunSelisih, buatPdfSelisih, buatXlsxSelisih, namaBerkasSelisih, judulBanner, rute, labelUnit, rpf, rp0,
  STATUS_URUT_SEL, STATUS_LABEL_SEL, warnaSel, WARNA_BANNER, warnaSisa,
} from "./selisihLaporan";

const NAVY = "#0f2a4a", ABU = "#4b5563", GARIS = "#cfd6df";
const AKSEN = "linear-gradient(90deg,#0cb4e4 0%,#3c6ccc 55%,#6c3cb4 100%)";
const FONT = "'Inter','Segoe UI',Arial,sans-serif";
const TAJAM = { fontFamily: FONT, WebkitFontSmoothing: "antialiased", MozOsxFontSmoothing: "grayscale", textRendering: "optimizeLegibility" };

const dataUrl = (url) => fetch(url).then((r) => (r.ok ? r.blob() : Promise.reject(new Error("logo")))).then((b) => new Promise((ok, no) => { const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.onerror = no; fr.readAsDataURL(b); }));

function Pil({ st, f, onPick, id }) {
  const aktif = f.status === st, warna = warnaSel(st);
  const lbl = st === "semua" ? `Semua Status (${f.hit.semua})` : st === "belum" ? `Belum Lunas (${f.hit.belum})` : `Lunas (${f.hit.lunas})`;
  return (
    <button type="button" onClick={() => onPick(st)} data-testid={id} aria-pressed={aktif}
      style={{ cursor: "pointer", ...TAJAM, fontSize: 13, fontWeight: 700, borderRadius: 999, padding: "6px 15px", border: `1.5px solid ${aktif ? warna : "#6b7685"}`, background: aktif ? warna : "#fff", color: aktif ? "#fff" : NAVY }}>
      {aktif ? "✓ " : ""}{lbl}
    </button>
  );
}
const BarPil = ({ f, onPick, pos }) => (
  <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
    <span style={{ fontSize: 13, fontWeight: 700, color: NAVY }}>Filter Status Pembayaran:</span>
    {STATUS_URUT_SEL.map((st) => <Pil key={st} st={st} f={f} onPick={onPick} id={`sl-pill-${pos}-${st}`} />)}
  </div>
);

function useKecil() {                                                              // layar sempit (HP): tata letak ringkas supaya muat 1 layar dan enak di-screenshot
  const [k, setK] = useState(() => typeof window !== "undefined" && window.innerWidth < 640);
  useEffect(() => { const h = () => setK(window.innerWidth < 640); window.addEventListener("resize", h); return () => window.removeEventListener("resize", h); }, []);
  return k;
}
const sel = (v) => ({ color: v < 0 ? "#b91c1c" : NAVY });
function KartuSelisih({ f, entitas, onStatus }) {
  const kecil = useKecil(), kc = kecil ? 3 : 5;
  const th = (rata) => ({ textAlign: rata, padding: kecil ? "8px 6px" : "9px 10px", fontSize: kecil ? 12 : 12.5, fontWeight: 800, color: "#fff", background: "#000", whiteSpace: kecil ? "normal" : "nowrap" });
  const td = (rata, ekstra) => ({ textAlign: rata, padding: kecil ? "7px 6px" : "8px 10px", fontSize: kecil ? 12.5 : 13, fontWeight: 600, color: NAVY, borderBottom: "1px dashed #aab3bf", verticalAlign: "top", ...ekstra });
  return (
    <div style={{ background: "#fff", color: NAVY, ...TAJAM, borderRadius: 6, boxShadow: "0 1px 8px rgba(15,42,74,.2)", overflow: "hidden" }} data-testid="sl-kartu">
      <div style={{ height: 7, background: AKSEN }} />
      <div style={{ padding: kecil ? "14px 12px 16px" : "18px 22px 22px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 14, flexWrap: "wrap" }}>
          <div>
            <div style={{ fontSize: kecil ? 17 : 21, fontWeight: 800, letterSpacing: ".2px" }}>LAPORAN SELISIH HARGA &amp; REKAP PEMBAYARAN</div>
            <div style={{ fontSize: 14, marginTop: 5, fontWeight: 600 }}>Pelanggan: <b>{f.nama}</b></div>
            <div style={{ fontSize: 14, fontWeight: 600 }} data-testid="sl-periode">Periode: {f.periode}</div>
          </div>
          <div style={{ textAlign: "right" }}>
            <div style={{ fontSize: 16, fontWeight: 800 }}>{(entitas && entitas.name) || "PT. ALYSSA AUTO LOGISTIK"}</div>
            <div style={{ fontSize: 12.5, color: ABU, fontWeight: 600 }}>{(entitas && entitas.tagline) || "Spesialis Pengiriman Kendaraan"}</div>
          </div>
        </div>
        <div style={{ marginTop: 14 }}><BarPil f={f} onPick={onStatus} pos="atas" /></div>
        <div style={{ margin: "14px 0", background: WARNA_BANNER, color: "#fff", borderRadius: 8, textAlign: "center", fontWeight: 800, fontSize: 14, padding: "10px 12px" }} data-testid="sl-banner">{judulBanner(f)}</div>

        <div style={{ overflowX: "auto", border: "1.5px dashed #6b7685", borderRadius: 4 }}>
          <table style={{ width: "100%", borderCollapse: "collapse", minWidth: kecil ? 0 : 680, tableLayout: kecil ? "fixed" : "auto" }} data-testid="sl-tabel">
            {kecil ? <colgroup><col style={{ width: "46%" }} /><col style={{ width: "27%" }} /><col style={{ width: "27%" }} /></colgroup> : null}
            <thead><tr>
              {kecil
                ? <><th style={th("left")}>Unit / Asal → Tujuan</th><th style={th("right")}>Deal / Invoice</th><th style={th("right")}>Selisih</th></>
                : <><th style={th("left")}>Unit</th><th style={th("left")}>Asal → Tujuan</th><th style={th("right")}>Harga Deal</th><th style={th("right")}>Harga Invoice</th><th style={th("right")}>Selisih (Rp)</th></>}
            </tr></thead>
            <tbody>
              {f.grup.length === 0 ? <tr><td colSpan={kc} style={td("center", { color: ABU })}>Tidak ada tagihan dengan filter ini.</td></tr> : null}
              {f.grup.map((g) => (
                <React.Fragment key={g.id}>
                  <tr data-testid="sl-grup">
                    {kecil ? (
                      <td colSpan={3} style={td("left", { background: "#eef2f7", fontWeight: 800 })}>
                        <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                          <span style={{ wordBreak: "break-word" }}>{g.no}</span>
                          <span style={{ color: g.status === "lunas" ? "#15803d" : "#b45309", whiteSpace: "nowrap" }}>{g.status === "lunas" ? "LUNAS" : "BELUM LUNAS"}</span>
                        </div>
                        <div style={{ fontWeight: 600, color: ABU, fontSize: 12 }}>{`${g.tgl !== "-" ? `${g.tgl}  ·  ` : ""}${g.nUnit} unit${g.catatan ? `  ·  ${g.catatan}` : ""}`}</div>
                      </td>
                    ) : (
                      <>
                        <td colSpan={4} style={td("left", { background: "#eef2f7", fontWeight: 800, fontSize: 13.5 })}>
                          {g.no}<span style={{ fontWeight: 600, color: ABU }}>{`  ·  ${g.tgl !== "-" ? `${g.tgl}  ·  ` : ""}${g.nUnit} unit${g.catatan ? `  ·  ${g.catatan}` : ""}`}</span>
                        </td>
                        <td style={td("right", { background: "#eef2f7", fontWeight: 800, color: g.status === "lunas" ? "#15803d" : "#b45309", whiteSpace: "nowrap" })}>{g.status === "lunas" ? "LUNAS" : "BELUM LUNAS"}</td>
                      </>
                    )}
                  </tr>
                  {g.items.length === 0 ? <tr><td colSpan={kc} style={td("left", { color: ABU })}>Belum ada unit.</td></tr> : null}
                  {g.items.map((it, i) => (
                    <tr key={i} data-testid="sl-baris">
                      <td style={td("left")}><div style={{ fontWeight: 700 }}>{labelUnit(it)}</div>{it.noUnit ? <div style={{ fontSize: 12, color: ABU, fontWeight: 600 }}>{it.noUnit}</div> : null}{kecil ? <div style={{ fontSize: 12.5, marginTop: 2 }}>{rute(it)}</div> : null}</td>
                      {kecil ? null : <td style={td("left")}>{rute(it)}</td>}
                      {kecil
                        ? <td style={td("right", { whiteSpace: "nowrap", fontSize: 12.5 })}><div>{rp0(it.deal)}</div><div style={{ color: ABU }}>{rp0(it.invoice)}</div></td>
                        : <><td style={td("right", { whiteSpace: "nowrap" })}>{rp0(it.deal)}</td><td style={td("right", { whiteSpace: "nowrap" })}>{rp0(it.invoice)}</td></>}
                      <td style={td("right", { whiteSpace: "nowrap", fontWeight: 800, ...sel(it.selisih) })}>{rp0(it.selisih)}</td>
                    </tr>))}
                  <tr data-testid="sl-subtotal">
                    <td colSpan={kc - 1} style={td("left", { background: "#f4f7fb", fontWeight: 700 })}>
                      <b>Subtotal Selisih</b>{"   "}<span style={{ fontWeight: 600 }}>Sudah dibayar {rpf(g.dibayar)}  |  Sisa <b>{rpf(g.sisa)}</b></span>
                    </td>
                    <td style={td("right", { background: "#f4f7fb", fontWeight: 800, whiteSpace: "nowrap" })}>{rp0(g.selisih)}</td>
                  </tr>
                </React.Fragment>))}
            </tbody>
          </table>
        </div>

        <div style={{ marginTop: 18, breakInside: "avoid", pageBreakInside: "avoid" }} data-testid="sl-rekap">
          <div style={{ background: "#000", color: "#fff", fontWeight: 800, fontSize: 13, padding: "9px 12px" }}>REKAP AKHIR SELISIH &amp; PEMBAYARAN</div>
          {[["TOTAL SELISIH", f.totalSelisih, "sl-rekap-selisih"], ["TOTAL PEMBAYARAN", f.totalBayar, "sl-rekap-bayar"]].map(([lbl, v, id]) => (
            <div key={id} style={{ display: "flex", justifyContent: "space-between", padding: "9px 12px", border: `1px solid ${GARIS}`, borderTop: "none", fontWeight: 800, fontSize: 14 }}>
              <span>{lbl}</span><span data-testid={id}>{rpf(v)}</span>
            </div>))}
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap", padding: "12px 12px", background: warnaSisa(f.sisa), color: "#fff", fontWeight: 800 }}>
            <span style={{ fontSize: 14 }}>SISA YANG HARUS DITRANSFER:</span><span style={{ fontSize: 20, whiteSpace: "nowrap" }} data-testid="sl-rekap-sisa">{rpf(f.sisa)}</span>
          </div>
          <div style={{ fontSize: 12, color: ABU, fontWeight: 600, marginTop: 6 }}>Catatan: Selisih = Harga Invoice - Harga Deal per unit. Riwayat pembayaran = transfer aktual.</div>
        </div>

        <div style={{ marginTop: 18, breakInside: "avoid", pageBreakInside: "avoid" }} data-testid="sl-riwayat">
          <div style={{ background: "#000", color: "#fff", fontWeight: 800, fontSize: 13, padding: "9px 12px" }}>RIWAYAT TRANSFER / PEMBAYARAN{f.status !== "semua" ? ` (tagihan ${STATUS_LABEL_SEL[f.status].toLowerCase()})` : ""}</div>
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", minWidth: kecil ? 0 : 420 }}>
              <thead><tr style={{ background: "#e9eef5" }}>
                {["No.", "Tanggal Transfer", "Nominal (Rp)", "Status"].map((t, i) => <th key={t} style={{ textAlign: i === 2 ? "right" : i === 0 ? "center" : "left", padding: "8px 10px", fontSize: 12.5, fontWeight: 800, color: NAVY }}>{t}</th>)}
              </tr></thead>
              <tbody>
                {f.bayar.length === 0 ? <tr><td colSpan={4} style={{ padding: "9px 10px", fontSize: 13, color: ABU, fontWeight: 600 }}>Belum ada pembayaran tercatat.</td></tr> : null}
                {f.bayar.map((b, i) => (
                  <tr key={i} data-testid="sl-bayar-baris">
                    <td style={{ padding: "8px 10px", textAlign: "center", fontSize: 13, fontWeight: 600, borderBottom: `1px solid ${GARIS}` }}>{String(i + 1).padStart(2, "0")}</td>
                    <td style={{ padding: "8px 10px", fontSize: 13, fontWeight: 600, borderBottom: `1px solid ${GARIS}` }}>{b.tgl}</td>
                    <td style={{ padding: "8px 10px", textAlign: "right", fontSize: 13, fontWeight: 800, borderBottom: `1px solid ${GARIS}`, whiteSpace: "nowrap" }}>{rpf(b.amount)}</td>
                    <td style={{ padding: "8px 10px", fontSize: 13, fontWeight: 800, color: "#15803d", borderBottom: `1px solid ${GARIS}` }}>Diterima</td>
                  </tr>))}
                <tr style={{ background: "#eef2f7" }}>
                  <td colSpan={2} style={{ padding: "9px 10px", fontSize: 13.5, fontWeight: 800 }}>TOTAL PEMBAYARAN</td>
                  <td style={{ padding: "9px 10px", textAlign: "right", fontSize: 13.5, fontWeight: 800, whiteSpace: "nowrap" }} data-testid="sl-total-bayar">{rpf(f.totalPembayaran)}</td><td />
                </tr>
              </tbody>
            </table>
          </div>
        </div>
        <div style={{ marginTop: 16 }}><BarPil f={f} onPick={onStatus} pos="bawah" /></div>
      </div>
    </div>
  );
}

export default function SelisihLaporanModal({ pic, onClose }) {
  const [status, setStatus] = useState("semua");
  const [dari, setDari] = useState("");
  const [sampai, setSampai] = useState("");
  const [logo, setLogo] = useState(null);
  const [err, setErr] = useState("");
  const f = useMemo(() => susunSelisih(pic, { status, dari, sampai }), [pic, status, dari, sampai]);
  const entitas = getEntity();
  useEffect(() => { dataUrl(`${process.env.PUBLIC_URL || ""}/logo.png`).then(setLogo).catch(() => setLogo(null)); }, []);
  useEffect(() => { const k = (e) => { if (e.key === "Escape") onClose(); }; window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [onClose]);

  const ctx = () => ({ logo, entitas });
  const nama = (ext) => namaBerkasSelisih(f.nama, f.status, ext);
  const jalan = async (fn) => { setErr(""); try { await fn(); } catch (e) { setErr(`Gagal membuat berkas: ${e && e.message ? e.message : e}`); } };
  const unduhPdf = () => jalan(async () => { buatPdfSelisih(f, ctx()).save(nama("pdf")); });
  const cetak = () => jalan(async () => {
    const d = buatPdfSelisih(f, ctx()); d.autoPrint();
    const w = window.open(d.output("bloburl"), "_blank");
    if (!w) d.save(nama("pdf"));                                                    // popup diblokir: unduh saja
  });
  const unduhXlsx = () => jalan(async () => {
    const blob = await buatXlsxSelisih(f, ctx());
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = nama("xlsx");
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  });

  const kosong = f.grup.length === 0;
  const inp = { padding: "6px 8px", borderRadius: 6, border: "1px solid #aab3bf", ...TAJAM, fontSize: 13, color: NAVY, background: "#fff" };
  return createPortal((
    <div onClick={onClose} data-testid="sl-modal" style={{ position: "fixed", inset: 0, zIndex: 9999, background: "rgba(5,10,20,.62)", display: "flex", alignItems: "center", justifyContent: "center", padding: 10 }}>
      <div onClick={(e) => e.stopPropagation()} style={{ width: "min(1040px, 98vw)", maxHeight: "96vh", display: "flex", flexDirection: "column", background: "#eef2f7", borderRadius: 12, overflow: "hidden", ...TAJAM }}>
        <div style={{ background: "#fff", padding: "12px 16px", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, borderBottom: `1px solid ${GARIS}` }}>
          <div>
            <div style={{ fontWeight: 800, fontSize: 16, color: NAVY }}>📊 Laporan Selisih Harga &amp; Rekap Pembayaran</div>
            <div style={{ fontSize: 12.5, color: ABU, fontWeight: 600 }}>{f.nama} · {f.hit.semua} tagihan{kosong ? "" : ` · ${f.nUnit} unit (ditampilkan)`}. Ekspor mengikuti filter status dan periode di bawah.</div>
          </div>
          <button onClick={onClose} aria-label="Tutup" style={{ cursor: "pointer", border: "none", background: "#e9eef5", borderRadius: 8, width: 34, height: 34, fontSize: 16, color: NAVY }}>✕</button>
        </div>
        <div style={{ padding: "10px 16px", background: "#fff", borderBottom: `1px solid ${GARIS}`, display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", fontSize: 13, color: NAVY, fontWeight: 700 }}>
          <span>Periode tagihan:</span>
          <label>Dari <input type="date" value={dari} onChange={(e) => setDari(e.target.value)} style={inp} data-testid="sl-dari" /></label>
          <label>Sampai <input type="date" value={sampai} onChange={(e) => setSampai(e.target.value)} style={inp} data-testid="sl-sampai" /></label>
          {dari || sampai ? <button type="button" onClick={() => { setDari(""); setSampai(""); }} style={{ cursor: "pointer", border: `1px solid ${GARIS}`, background: "#fff", borderRadius: 6, padding: "6px 10px", fontSize: 12.5, fontWeight: 700, color: NAVY }} data-testid="sl-reset-periode">Semua tanggal</button> : <span style={{ color: ABU, fontWeight: 600 }}>(kosong = semua tanggal)</span>}
        </div>
        <div style={{ padding: 14, overflowY: "auto", flex: 1 }}>
          <KartuSelisih f={f} entitas={entitas} onStatus={setStatus} />
          {err ? <div style={{ color: "#b91c1c", fontSize: 13, marginTop: 8, fontWeight: 700 }} data-testid="sl-err">{err}</div> : null}
        </div>
        <div style={{ padding: "10px 16px", background: "#fff", borderTop: `1px solid ${GARIS}`, display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <button onClick={unduhPdf} disabled={kosong} data-testid="sl-pdf" style={{ cursor: kosong ? "not-allowed" : "pointer", border: "none", background: "#0b6fb3", color: "#fff", borderRadius: 8, padding: "9px 16px", fontWeight: 800, fontSize: 13, opacity: kosong ? 0.5 : 1 }}>⬇️ Unduh PDF</button>
          <button onClick={cetak} disabled={kosong} data-testid="sl-cetak" style={{ cursor: kosong ? "not-allowed" : "pointer", border: `1px solid ${GARIS}`, background: "#fff", color: NAVY, borderRadius: 8, padding: "9px 16px", fontWeight: 800, fontSize: 13, opacity: kosong ? 0.5 : 1 }}>🖨️ Cetak</button>
          <button onClick={unduhXlsx} disabled={kosong} data-testid="sl-xlsx" style={{ cursor: kosong ? "not-allowed" : "pointer", border: `1px solid ${GARIS}`, background: "#fff", color: NAVY, borderRadius: 8, padding: "9px 16px", fontWeight: 800, fontSize: 13, opacity: kosong ? 0.5 : 1 }}>📗 Ekspor Excel (.xlsx)</button>
          <span style={{ flex: 1, fontSize: 12, color: ABU, fontWeight: 600, minWidth: 160 }}>PDF, Cetak, dan Excel memakai filter aktif: <b>{STATUS_LABEL_SEL[f.status]}</b>{f.dari || f.sampai ? ` · ${f.periode}` : ""}.</span>
          <button onClick={onClose} style={{ cursor: "pointer", border: `1px solid ${GARIS}`, background: "#fff", color: NAVY, borderRadius: 8, padding: "9px 16px", fontWeight: 700, fontSize: 13 }}>Tutup</button>
        </div>
      </div>
    </div>
  ), document.body);
}
