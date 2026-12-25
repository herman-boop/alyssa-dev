/* Pratinjau "Ringkasan Supplier" (kartu putih) + filter status + Cetak / Simpan PDF, Excel, WhatsApp.
   Kartu, cetak, Excel, dan gambar WhatsApp semuanya dibangun dari satu fungsi (buildSupplierA4) dengan filter yang sama. */
import React, { useMemo, useRef, useState, useEffect } from "react";
import { createPortal } from "react-dom";
import { buatXlsxSupplier, namaBerkasSupplier } from "./supplierRingkasanXlsx";

const NAVY = "#0f2a5c";
const PILL = { semua: "#0f2a5c", belum: "#b45309", lunas: "#15803d" };
const LABEL = { semua: "Semua Status", belum: "Belum Lunas", lunas: "Lunas" };

export default function RingkasanSupplierModal({ build, nama, onCetak, onWa, onClose, flash }) {
  const [status, setStatus] = useState("semua");
  const [tinggi, setTinggi] = useState(1100);
  const [lebar, setLebar] = useState(360);
  const [busy, setBusy] = useState("");
  const boxRef = useRef(null);
  const r = useMemo(() => build(status, { forImage: true }), [build, status]);
  const hit = r.x.hit;

  useEffect(() => {
    const ukur = () => boxRef.current && setLebar(boxRef.current.clientWidth);
    ukur(); window.addEventListener("resize", ukur);
    return () => window.removeEventListener("resize", ukur);
  }, []);

  const skala = Math.min(1, Math.max(0.3, (lebar - 22) / r.contW));   // lebar wadah dikurangi padding 2×10 dan bingkai
  const kosong = r.x.unitRows.length === 0;

  const unduhXlsx = async () => {
    setBusy("xlsx");
    try {
      const blob = await buatXlsxSupplier(r);
      const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = namaBerkasSupplier(nama, status, "xlsx");
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    } catch (e) { flash && flash("Gagal membuat Excel"); }
    setBusy("");
  };
  const kirimWa = async () => { setBusy("wa"); try { await onWa(status); } catch (e) { flash && flash("Gagal membuat gambar"); } setBusy(""); };

  const Pil = ({ k }) => (
    <button type="button" data-testid={`rs-pill-${k}`} onClick={() => setStatus(k)}
      style={{ padding: "7px 13px", borderRadius: 999, border: `1.5px solid ${PILL[k]}`, background: status === k ? PILL[k] : "#fff", color: status === k ? "#fff" : PILL[k], fontWeight: 800, fontSize: 12.5, cursor: "pointer" }}>
      {k === "semua" ? "Semua Status" : LABEL[k]} ({hit[k]})
    </button>
  );
  const Tbl = ({ id, onClick, children, utama, disabled }) => (
    <button type="button" data-testid={id} onClick={onClick} disabled={disabled}
      style={{ flex: "1 1 130px", padding: "11px 12px", borderRadius: 10, border: utama ? "none" : `1.5px solid ${NAVY}`, background: utama ? NAVY : "#fff", color: utama ? "#fff" : NAVY, fontWeight: 800, fontSize: 13.5, cursor: disabled ? "not-allowed" : "pointer", opacity: disabled ? 0.55 : 1 }}>
      {children}
    </button>
  );

  return createPortal(
    <div style={{ position: "fixed", inset: 0, background: "rgba(8,15,30,.72)", zIndex: 10002, display: "flex", alignItems: "center", justifyContent: "center", padding: 10 }} onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} data-testid="rs-modal"
        style={{ background: "#f3f5f9", borderRadius: 14, width: "min(900px,100%)", maxHeight: "96vh", display: "flex", flexDirection: "column", overflow: "hidden", boxShadow: "0 20px 60px rgba(0,0,0,.5)" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, padding: "12px 16px", background: "#fff", borderBottom: "1px solid #e2e8f0" }}>
          <div style={{ fontWeight: 900, fontSize: 15, color: NAVY }}>Ringkasan Supplier · {nama}</div>
          <button type="button" onClick={onClose} data-testid="rs-tutup" style={{ border: "none", background: "none", fontSize: 22, cursor: "pointer", color: "#64748b", lineHeight: 1 }}>×</button>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", padding: "10px 16px", background: "#fff", borderBottom: "1px solid #e2e8f0" }}>
          <Pil k="semua" /><Pil k="belum" /><Pil k="lunas" />
        </div>
        <div ref={boxRef} style={{ overflow: "auto", padding: 10, flex: 1 }}>
          <div style={{ width: r.contW * skala, height: tinggi * skala, margin: "0 auto", background: "#fff", boxShadow: "0 1px 6px rgba(0,0,0,.18)", overflow: "hidden" }}>
            <iframe title="Pratinjau Ringkasan Supplier" data-testid="rs-frame" srcDoc={r.html} scrolling="no"
              onLoad={(e) => { try { const h = e.target.contentDocument.documentElement.scrollHeight; if (h) setTinggi(h); } catch (err) { /* abaikan */ } }}
              style={{ width: r.contW, height: tinggi, border: 0, transform: `scale(${skala})`, transformOrigin: "0 0", background: "#fff" }} />
          </div>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", padding: "10px 16px 14px", background: "#fff", borderTop: "1px solid #e2e8f0" }}>
          <Tbl id="rs-cetak" utama disabled={kosong} onClick={() => onCetak(status)}>🖨️ Cetak / Simpan PDF</Tbl>
          <Tbl id="rs-xlsx" disabled={kosong || busy === "xlsx"} onClick={unduhXlsx}>{busy === "xlsx" ? "Membuat…" : "📊 Ekspor Excel (.xlsx)"}</Tbl>
          <Tbl id="rs-wa" disabled={kosong || busy === "wa"} onClick={kirimWa}>{busy === "wa" ? "Membuat…" : "📲 WhatsApp (gambar)"}</Tbl>
        </div>
        {kosong && <div style={{ padding: "0 16px 12px", background: "#fff", color: "#b45309", fontSize: 12.5, fontWeight: 700 }}>Tidak ada unit dengan status ini.</div>}
      </div>
    </div>, document.body);
}
