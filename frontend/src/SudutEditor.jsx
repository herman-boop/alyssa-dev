/* Atur 4 sudut kertas secara manual (cadangan bila potong otomatis meleset), seperti WPS Scan.
   Geser titik oranye ke sudut kertas, lalu "Terapkan". "Otomatis" mengembalikan hasil deteksi. Koordinat dikembalikan sebagai pecahan 0..1 dari foto. */
import { useEffect, useRef, useState } from "react";
import { deteksiSudutFoto } from "./docScan";

const klem = (v) => Math.min(1, Math.max(0, v));

export default function SudutEditor({ file, url, awal, onTerapkan, onBatal }) {
  const [q, setQ] = useState(awal || null);
  const [auto, setAuto] = useState(null);
  const [ukuran, setUkuran] = useState({ w: 0, h: 0 });
  const imgRef = useRef(null);
  const seret = useRef(-1);

  useEffect(() => {
    let live = true;
    deteksiSudutFoto(file).then((r) => { if (!live) return; setAuto(r.quad); setQ((a) => a || r.quad); });
    return () => { live = false; };
  }, [file]);

  const ukur = () => { const im = imgRef.current; if (im) setUkuran({ w: im.clientWidth, h: im.clientHeight }); };
  useEffect(() => { window.addEventListener("resize", ukur); return () => window.removeEventListener("resize", ukur); }, []);

  const gerak = (e) => {
    if (seret.current < 0 || !imgRef.current) return;
    const r = imgRef.current.getBoundingClientRect();
    const p = [klem((e.clientX - r.left) / r.width), klem((e.clientY - r.top) / r.height)];
    setQ((a) => a.map((t, i) => (i === seret.current ? p : t)));
  };
  const btn = (utama) => ({ padding: "8px 14px", borderRadius: 9, border: `1px solid ${utama ? "#2ea043" : "#2a3344"}`, background: utama ? "#0d2a17" : "#0d1117", color: utama ? "#3fb950" : "#8b949e", fontWeight: 800, fontSize: 12.5, cursor: "pointer" });
  const px = (p) => [p[0] * ukuran.w, p[1] * ukuran.h];

  return (
    <div data-testid="sudut-editor" style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.88)", zIndex: 10000, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: 10, gap: 10 }}>
      <div style={{ color: "#e6edf3", fontSize: 13, fontWeight: 700, textAlign: "center" }}>✂️ Geser 4 titik oranye ke sudut kertas</div>
      <div style={{ position: "relative", lineHeight: 0, touchAction: "none", maxWidth: "100%" }}>
        <img ref={imgRef} src={url} alt="" onLoad={ukur} draggable={false} style={{ maxWidth: "94vw", maxHeight: "66vh", display: "block", userSelect: "none" }} />
        {q && ukuran.w > 0 && (
          <svg width={ukuran.w} height={ukuran.h} style={{ position: "absolute", left: 0, top: 0, touchAction: "none" }}
            onPointerMove={gerak} onPointerUp={() => { seret.current = -1; }} onPointerCancel={() => { seret.current = -1; }}>
            <path d={`M0 0H${ukuran.w}V${ukuran.h}H0Z M${q.map((p) => px(p).join(" ")).join(" L")}Z`} fill="rgba(0,0,0,.45)" fillRule="evenodd" />
            <polygon points={q.map((p) => px(p).join(",")).join(" ")} fill="none" stroke="#f59e0b" strokeWidth="2" />
            {q.map((p, i) => {
              const [x, y] = px(p);
              return <circle key={i} cx={x} cy={y} r={15} fill="rgba(245,158,11,.25)" stroke="#f59e0b" strokeWidth="2.5" data-testid={`sudut-${i}`}
                style={{ cursor: "grab", touchAction: "none" }} onPointerDown={(e) => { seret.current = i; e.currentTarget.setPointerCapture(e.pointerId); e.preventDefault(); }} />;
            })}
          </svg>
        )}
      </div>
      <div style={{ display: "flex", gap: 8 }}>
        <button onClick={onBatal} style={btn(false)} data-testid="sudut-batal">Batal</button>
        <button onClick={() => auto && setQ(auto)} disabled={!auto} style={btn(false)} data-testid="sudut-otomatis">🔄 Otomatis</button>
        <button onClick={() => q && onTerapkan(q)} disabled={!q} style={btn(true)} data-testid="sudut-terapkan">✅ Terapkan</button>
      </div>
    </div>
  );
}
