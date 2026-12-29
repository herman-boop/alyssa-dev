/* Gambar bawaan "TTD + stempel TANPA meterai": dibuat dari gambar gabungan (geser kotak di atas meterai untuk menghapusnya)
   atau diunggah sendiri. Disimpan sekali, dipakai untuk semua faktur dan kwitansi sampai Rp5 juta. Gambar asli tidak diubah. */
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

const MAKS = 1400;   // sisi terpanjang hasil, cukup tajam untuk cetak dan tetap di bawah batas 3 MB

export default function TanpaMeteraiModal({ asli, tersimpan, onSimpan, onClose, lanjut }) {
  const kanvas = useRef(null), awal = useRef(null), riwayat = useRef([]);
  const [siap, setSiap] = useState(false), [ubah, setUbah] = useState(0), [kotak, setKotak] = useState(null), [err, setErr] = useState(""), [sibuk, setSibuk] = useState(false);
  const muat = useCallback((src, baru) => {   // baru = gambar unggahan, langsung boleh disimpan
    setErr(""); setSiap(false); riwayat.current = []; setUbah(baru ? 1 : 0); if (!src) return;
    const im = new Image();
    im.onload = () => {
      const c = kanvas.current; if (!c) return; const k = Math.min(1, MAKS / Math.max(im.naturalWidth, im.naturalHeight));
      c.width = Math.max(1, Math.round(im.naturalWidth * k)); c.height = Math.max(1, Math.round(im.naturalHeight * k)); c.getContext("2d").drawImage(im, 0, 0, c.width, c.height); setSiap(true);
    };
    im.onerror = () => setErr("Gambar tidak bisa dibuka. Pakai PNG atau JPG.");
    im.src = src;
  }, []);
  useEffect(() => { muat(tersimpan || asli); }, [muat, tersimpan, asli]);
  const titik = (e) => { const c = kanvas.current, r = c.getBoundingClientRect(); return { x: Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), y: Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)) }; };
  const bentuk = (a, b) => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) });
  const turun = (e) => { if (!siap) return; e.preventDefault(); try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* tidak wajib */ } awal.current = titik(e); setKotak(null); };
  const geser = (e) => { if (awal.current) setKotak(bentuk(awal.current, titik(e))); };
  const lepas = (e) => {
    if (!awal.current) return; const q = bentuk(awal.current, titik(e)); awal.current = null; setKotak(null); if (q.w < 0.02 || q.h < 0.02) return;
    const c = kanvas.current, g = c.getContext("2d"); riwayat.current.push(g.getImageData(0, 0, c.width, c.height)); if (riwayat.current.length > 8) riwayat.current.shift();
    g.clearRect(Math.floor(q.x * c.width), Math.floor(q.y * c.height), Math.ceil(q.w * c.width), Math.ceil(q.h * c.height)); setUbah((n) => n + 1);
  };
  const batal = () => { const d = riwayat.current.pop(); if (d) { kanvas.current.getContext("2d").putImageData(d, 0, 0); setUbah((n) => n + 1); } };
  const berkas = (e) => {
    const f = e.target.files?.[0]; e.target.value = ""; if (!f) return;
    if (!/^image\/(png|jpe?g|webp)$/.test(f.type)) { setErr("Gambar harus PNG, JPG, atau WEBP."); return; }
    const r = new FileReader(); r.onload = () => muat(r.result, true); r.readAsDataURL(f);
  };
  const simpan = async () => { setSibuk(true); setErr(""); try { await onSimpan(kanvas.current.toDataURL("image/png")); } catch (e) { setErr(e?.response?.data?.detail || "Gagal menyimpan. Coba lagi."); setSibuk(false); } };
  return createPortal((
    <div className="adm-vars"><div className="adm-modal-bg" onClick={onClose} data-testid="tm-modal">
      <div className="adm-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 520 }} role="dialog" aria-modal="true" aria-label="Gambar tanpa meterai">
        <div className="adm-modal-head"><div><div className="adm-modal-title">Gambar tanpa meterai</div><div className="adm-modal-sub">TTD dan stempel saja, untuk invoice dan kwitansi sampai Rp5 juta</div></div><button className="adm-modal-close" onClick={onClose} aria-label="Tutup">✕</button></div>
        <div className="adm-modal-body">
          <div style={{ fontSize: 14, lineHeight: 1.5, marginBottom: 10 }}>{asli || tersimpan ? "Geser jari membentuk kotak di atas meterai. Bagian di dalam kotak langsung terhapus." : "Belum ada gambar TTD dan stempel. Unggah gambar yang tanpa meterai."}</div>
          <div style={{ background: "#fff", borderRadius: 8, padding: 8, display: "flex", justifyContent: "center", minHeight: 130, alignItems: "center" }}>
            <div style={{ position: "relative", lineHeight: 0, display: siap ? "block" : "none" }}>
              <canvas ref={kanvas} onPointerDown={turun} onPointerMove={geser} onPointerUp={lepas} onPointerCancel={() => { awal.current = null; setKotak(null); }} style={{ maxWidth: "100%", maxHeight: 300, touchAction: "none", cursor: "crosshair" }} data-testid="tm-kanvas" />
              {kotak && <div style={{ position: "absolute", left: `${kotak.x * 100}%`, top: `${kotak.y * 100}%`, width: `${kotak.w * 100}%`, height: `${kotak.h * 100}%`, border: "2px solid #b42318", background: "rgba(180,35,24,.15)", pointerEvents: "none" }} />}
            </div>
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 12 }}>
            <button type="button" className="adm-btn adm-btn-sm adm-btn-ghost" disabled={!riwayat.current.length} onClick={batal} data-testid="tm-batal">Urungkan</button>
            {asli && <button type="button" className="adm-btn adm-btn-sm adm-btn-ghost" onClick={() => muat(asli)} data-testid="tm-ulang">Mulai dari gambar asli</button>}
            <label className="adm-btn adm-btn-sm adm-btn-ghost" style={{ cursor: "pointer" }}>Unggah gambar lain<input type="file" accept="image/png,image/jpeg,image/webp" onChange={berkas} style={{ display: "none" }} data-testid="tm-file" /></label>
          </div>
          <div style={{ fontSize: 12.5, lineHeight: 1.5, color: "var(--text-3)", marginTop: 12 }}>Kalau coretan TTD menimpa meterai, bagian coretan itu ikut terhapus. Untuk hasil paling rapi, unggah gambar TTD dan stempel yang memang tanpa meterai. Gambar asli tidak berubah.</div>
          {err && <div role="alert" style={{ color: "#f85149", fontSize: 13, marginTop: 10 }}>{err}</div>}
        </div>
        <div className="adm-modal-foot"><button className="adm-btn adm-btn-ghost" onClick={onClose}>Batal</button><button className="adm-btn adm-btn-green" disabled={sibuk || !siap || (!ubah && !tersimpan && !!asli)} onClick={simpan} data-testid="tm-simpan">{sibuk ? "Menyimpan…" : lanjut ? "Simpan dan cetak" : "Simpan"}</button></div>
      </div>
    </div></div>
  ), document.body);
}
