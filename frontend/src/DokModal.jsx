/* Pratinjau dokumen bersama: filter -> model -> pratinjau. PDF, Cetak, Excel, dan gambar WhatsApp memakai model yang sama persis dengan
   yang tampil, jadi filter selalu ikut ke semua keluaran. buat({status,dari,sampai}) mengembalikan model (dokumen.js) atau daftar model. */
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Download, FileSpreadsheet, MessageCircle, Printer, X } from "lucide-react";
import { dokCetak, dokGambar, dokHtml, dokUnduhPdf, dokUnduhXlsx } from "./dokumen";

export const STATUS_BAYAR = [["semua", "Semua"], ["belum", "Belum lunas"], ["lunas", "Lunas"]];
const CSS = `
.dm{position:fixed;inset:0;z-index:10002;background:rgba(8,14,26,.66);display:flex;align-items:center;justify-content:center;padding:12px;font-family:Inter,"Segoe UI",Arial,sans-serif;color:#18212f}
.dm-box{display:flex;flex-direction:column;width:min(960px,100%);height:min(1080px,96vh);background:#fff;border-radius:10px;overflow:hidden}
.dm-top,.dm-fil,.dm-bot{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:11px 16px;background:#fff}.dm-top{justify-content:space-between;flex-wrap:nowrap;border-bottom:1px solid #dbe2eb}.dm-top b{font-size:15px;color:#0f2a5c;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dm-fil{border-bottom:1px solid #dbe2eb;font-size:13px;color:#4d5a6b}.dm-fil label{display:inline-flex;align-items:center;gap:6px}.dm-bot{border-top:1px solid #dbe2eb}
.dm button{font-size:13px;font-weight:600;line-height:1.2;font-family:inherit;display:inline-flex;align-items:center;justify-content:center;gap:7px;min-height:38px;padding:0 14px;border:1px solid #b9c3d1;border-radius:7px;background:#fff;color:#0f2a5c;cursor:pointer}
.dm button:hover:not(:disabled){background:#f1f5fa}.dm button:disabled{opacity:.5;cursor:not-allowed}.dm button:focus-visible,.dm input:focus-visible,.dm select:focus-visible{outline:2px solid #0b5cad;outline-offset:2px}
.dm button.u{background:#0f2a5c;border-color:#0f2a5c;color:#fff}.dm button.u:hover:not(:disabled){background:#173a7a}.dm button.on{background:#e6effa;border-color:#0b5cad;color:#0b3f7a}.dm button.x{border:0;padding:0;min-width:38px;color:#4d5a6b}
.dm input,.dm select{height:38px;padding:0 9px;border:1px solid #b9c3d1;border-radius:7px;background:#fff;color:#18212f;font-size:13px;font-weight:500;font-family:inherit;color-scheme:light;max-width:100%}
.dm iframe{flex:1;width:100%;min-height:0;border:0;background:#fff}.dm-er{padding:9px 16px;background:#fdecea;color:#8f1d13;font-size:13px}
@media(max-width:640px){.dm{padding:0}.dm-box{height:100dvh;border-radius:0}.dm-top,.dm-fil,.dm-bot{padding:10px 12px}.dm button{min-height:44px}.dm input,.dm select{height:44px;font-size:16px!important}.dm-bot button{flex:1 1 44%}.dm-tg{width:100%}.dm-tg label{flex:1}.dm-tg input{flex:1;min-width:0;width:100%}}
.dm-tg{display:flex;gap:8px;flex-wrap:wrap}`;

export default function DokModal({ judul, buat, status, periode, tambahan, onClose, awal }) {
  const [f, setF] = useState({ status: "semua", dari: "", sampai: "", ...(awal || {}) });
  const [sibuk, setSibuk] = useState(""), [err, setErr] = useState("");
  const m = useMemo(() => buat(f), [buat, f]);
  const satu = Array.isArray(m) ? m : [m], kosong = !satu.length || !satu.some((x) => x.bagian.some((b) => (b.baris || []).length)), html = useMemo(() => (satu.length ? dokHtml(satu) : ""), [m]); // eslint-disable-line react-hooks/exhaustive-deps
  const hit = satu.reduce((a, x) => { Object.entries(x.hit || {}).forEach(([k, v]) => { a[k] = (a[k] || 0) + v; }); return a; }, {});
  useEffect(() => { const k = (e) => { if (e.key === "Escape") onClose(); }; window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [onClose]);
  const jalan = async (nama, fn) => { setErr(""); setSibuk(nama); try { await fn(); } catch (e) { setErr(`Gagal membuat berkas. ${e && e.message ? e.message : ""}`); } setSibuk(""); };
  const cetak = () => { setErr(""); if (!dokCetak(satu)) setErr("Jendela cetak diblokir peramban. Izinkan pop-up untuk situs ini, atau pakai Unduh PDF."); };
  const wa = () => jalan("wa", async () => { if ((await dokGambar(satu)) === "diunduh") window.alert("Gambar diunduh. Buka WhatsApp lalu kirim dari galeri atau unduhan."); });
  const ik = { size: 16, strokeWidth: 1.75, "aria-hidden": true };
  return createPortal((
    <div className="dm" onClick={onClose} data-testid="dok-modal"><style>{CSS}</style>
      <div className="dm-box" role="dialog" aria-modal="true" aria-label={judul} onClick={(e) => e.stopPropagation()}>
        <div className="dm-top"><b>{judul}</b><button type="button" className="x" onClick={onClose} aria-label="Tutup" data-testid="dok-tutup"><X size={20} strokeWidth={1.75} /></button></div>
        {(status || periode || tambahan) && (
          <div className="dm-fil">
            {(status || []).map(([k, l]) => <button key={k} type="button" className={f.status === k ? "on" : ""} aria-pressed={f.status === k} onClick={() => setF((x) => ({ ...x, status: k }))} data-testid={`dok-status-${k}`}>{l}{hit[k] != null ? ` (${hit[k]})` : ""}</button>)}
            {periode && <div className="dm-tg"><label>Dari <input type="date" value={f.dari} onChange={(e) => setF((x) => ({ ...x, dari: e.target.value }))} data-testid="dok-dari" /></label><label>Sampai <input type="date" value={f.sampai} onChange={(e) => setF((x) => ({ ...x, sampai: e.target.value }))} data-testid="dok-sampai" /></label></div>}
            {tambahan}
          </div>)}
        {err && <div className="dm-er" role="alert">{err}</div>}
        <iframe title={`Pratinjau ${judul}`} srcDoc={html} data-testid="dok-frame" />
        <div className="dm-bot">
          <button type="button" className="u" disabled={kosong || !!sibuk} onClick={() => jalan("pdf", () => dokUnduhPdf(satu))} data-testid="dok-pdf"><Download {...ik} />{sibuk === "pdf" ? "Membuat…" : "Unduh PDF"}</button>
          <button type="button" disabled={kosong} onClick={cetak} data-testid="dok-cetak"><Printer {...ik} />Cetak</button>
          <button type="button" disabled={kosong || !!sibuk} onClick={() => jalan("xlsx", () => dokUnduhXlsx(satu))} data-testid="dok-xlsx"><FileSpreadsheet {...ik} />{sibuk === "xlsx" ? "Membuat…" : "Excel"}</button>
          <button type="button" disabled={kosong || !!sibuk} onClick={wa} data-testid="dok-wa"><MessageCircle {...ik} />{sibuk === "wa" ? "Membuat…" : "WhatsApp"}</button>
        </div>
      </div>
    </div>
  ), document.body);
}
