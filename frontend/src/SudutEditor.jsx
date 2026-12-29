/* Atur 4 sudut kertas (cadangan bila potong otomatis kurang pas). Titik bisa diseret, atau dipilih lalu digeser tipis lewat tombol panah / keyboard.
   Kaca pembesar muncul saat menyeret karena jari menutupi titiknya. Koordinat dikembalikan sebagai pecahan 0..1 dari foto. */
import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Check, Crop } from "lucide-react";
import { deteksiSudutFoto } from "./docScan";
import "./scan.css";

const klem = (v) => Math.min(1, Math.max(0, v));
const NAMA = ["kiri atas", "kanan atas", "kanan bawah", "kiri bawah"], IK = { size: 18, strokeWidth: 1.75, "aria-hidden": true };

export default function SudutEditor({ file, url, awal, otomatis, onTerapkan, onBatal }) {
  const [q, setQ] = useState(awal || null);
  const [auto, setAuto] = useState(otomatis || null);
  const [ukuran, setUkuran] = useState({ w: 0, h: 0 });
  const [pilih, setPilih] = useState(0);
  const [seret, setSeret] = useState(false);
  const imgRef = useRef(null), aktif = useRef(-1);

  useEffect(() => {
    let live = true;
    if (otomatis) { setQ((a) => a || otomatis); return undefined; }
    deteksiSudutFoto(file).then((r) => { if (!live) return; setAuto(r.quad); setQ((a) => a || r.quad); });
    return () => { live = false; };
  }, [file]);   // eslint-disable-line

  const ukur = () => { const im = imgRef.current; if (im) setUkuran({ w: im.clientWidth, h: im.clientHeight }); };
  useEffect(() => { window.addEventListener("resize", ukur); return () => window.removeEventListener("resize", ukur); }, []);

  const gerak = (e) => {
    if (aktif.current < 0 || !imgRef.current) return;
    const r = imgRef.current.getBoundingClientRect(), p = [klem((e.clientX - r.left) / r.width), klem((e.clientY - r.top) / r.height)];
    setQ((a) => a.map((t, i) => (i === aktif.current ? p : t)));
  };
  const lepas = () => { aktif.current = -1; setSeret(false); };
  const geser = (i, dx, dy) => { setPilih(i); setQ((a) => a && a.map((t, k) => (k === i ? [klem(t[0] + dx / Math.max(1, ukuran.w)), klem(t[1] + dy / Math.max(1, ukuran.h))] : t))); };
  const papan = (e, i) => { const n = e.shiftKey ? 10 : 2, m = { ArrowLeft: [-n, 0], ArrowRight: [n, 0], ArrowUp: [0, -n], ArrowDown: [0, n] }[e.key]; if (m) { e.preventDefault(); geser(i, m[0], m[1]); } };
  const px = (p) => [p[0] * ukuran.w, p[1] * ukuran.h], titik = q && px(q[pilih]);

  return (
    <div className="sc sc-ed" data-testid="sudut-editor" role="dialog" aria-modal="true" aria-label="Atur sudut kertas" style={{ zIndex: 10060 }}>
      <div className="sc-atas"><div className="sc-w" style={{ padding: "12px 16px" }}><h2>Atur sudut kertas</h2><p>Seret empat titik ke sudut kertas.</p></div></div>
      <div className="sc-ed-k"><div className="sc-ed-g">
        <img ref={imgRef} src={url} alt="Foto dokumen" onLoad={ukur} draggable={false} />
        {q && ukuran.w > 0 && (
          <svg width={ukuran.w} height={ukuran.h} onPointerMove={gerak} onPointerUp={lepas} onPointerCancel={lepas}>
            <path d={`M0 0H${ukuran.w}V${ukuran.h}H0Z M${q.map((p) => px(p).join(" ")).join(" L")}Z`} fill="rgba(16,32,58,.42)" fillRule="evenodd" />
            <polygon points={q.map((p) => px(p).join(",")).join(" ")} fill="none" stroke="#fff" strokeWidth="4" /><polygon points={q.map((p) => px(p).join(",")).join(" ")} fill="none" stroke="#0b5cad" strokeWidth="2" />
            {q.map((p, i) => { const [x, y] = px(p); return (
              <g key={i} tabIndex={0} role="button" aria-label={`Sudut ${NAMA[i]}, geser dengan tombol panah`} onFocus={() => setPilih(i)} onKeyDown={(e) => papan(e, i)} style={{ cursor: "grab", touchAction: "none", outline: "none" }} data-testid={`sudut-${i}`}
                onPointerDown={(e) => { aktif.current = i; setPilih(i); setSeret(true); e.currentTarget.setPointerCapture(e.pointerId); e.preventDefault(); }}>
                <circle cx={x} cy={y} r={24} fill="transparent" /><circle cx={x} cy={y} r={pilih === i ? 13 : 10} fill={pilih === i ? "#0b5cad" : "#fff"} stroke={pilih === i ? "#fff" : "#0b5cad"} strokeWidth="3" />
              </g>); })}
          </svg>)}
        {seret && titik && <div className="sc-lup" style={{ left: titik[0] < ukuran.w / 2 ? ukuran.w - 108 : -8, top: -8, backgroundImage: `url(${url})`, backgroundSize: `${ukuran.w * 2.6}px ${ukuran.h * 2.6}px`, backgroundPosition: `${55 - titik[0] * 2.6}px ${55 - titik[1] * 2.6}px` }} />}
      </div></div>
      <div className="sc-bawah"><div className="sc-w" style={{ display: "block" }}>
        <div className="sc-geser"><span>Geser tipis sudut {NAMA[pilih]}</span>
          {[[ArrowLeft, "kiri", -2, 0], [ArrowUp, "atas", 0, -2], [ArrowDown, "bawah", 0, 2], [ArrowRight, "kanan", 2, 0]].map(([Ik, a, dx, dy]) => <button key={a} type="button" className="sc-b ik" onClick={() => geser(pilih, dx, dy)} disabled={!q} aria-label={`Geser ke ${a}`} data-testid={`sudut-geser-${a}`}><Ik {...IK} /></button>)}
        </div>
        <div style={{ display: "flex", gap: 10 }}>
          <button type="button" className="sc-b" onClick={onBatal} data-testid="sudut-batal">Batal</button>
          <button type="button" className="sc-b" onClick={() => auto && setQ(auto)} disabled={!auto} data-testid="sudut-otomatis"><Crop {...IK} />Otomatis</button>
          <button type="button" className="sc-b u" onClick={() => q && onTerapkan(q)} disabled={!q} data-testid="sudut-terapkan"><Check {...IK} />Terapkan</button>
        </div></div></div>
    </div>
  );
}
