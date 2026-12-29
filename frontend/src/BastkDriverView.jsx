// Tampilan BASTK khusus HP driver (?driver=1): cek kendaraan dengan MENARIK ikon kerusakan ke panel,
// catatan, lalu tanda tangan pakai jari. Semua state dipegang BASTKPage; komponen ini hanya tampilan.
import { useRef, useState } from "react";
import { IsiKelengkapan, RincianKerusakan } from "@/BastkRincian";
import { tintaTanda } from "@/bastkModel";
import { VEHICLE_TYPE_LIST, VehicleSketch, DAMAGE_CODES, getVehicleSketchRatio } from "@/VehicleSketches";

const CATATAN_CHIPS = ["Tidak ada kekurangan", "Ada barang hilang: ", "Kaca / lampu ada yang retak", "Ban serep / dongkrak tidak ada"];
const JUDUL = { asal: "Serah terima di asal", tujuan: "Serah terima di tujuan", "": "Serah terima kendaraan" };

export default function BastkDriverView(p) {
  const { tahap, marks, SignaturePad } = p;
  const areaRef = useRef(null);
  const palRef = useRef(null);
  const markRef = useRef(null);
  const [ghost, setGhost] = useState(null);          // ikon yang sedang ditarik {code,x,y}
  const [activeCode, setActiveCode] = useState(null); // kode terpilih (tap sketsa untuk menaruh)
  const [selMark, setSelMark] = useState(null);

  const toPct = (clientX, clientY) => {
    const el = areaRef.current; if (!el) return null;
    const r = el.getBoundingClientRect();
    if (clientX < r.left || clientX > r.right || clientY < r.top || clientY > r.bottom) return null;
    return { x: ((clientX - r.left) / r.width) * 100, y: ((clientY - r.top) / r.height) * 100 };
  };

  // ── tarik ikon dari palet ke sketsa ──
  const OFFSET = 38; // ikon "melayang" di atas jari supaya titiknya kelihatan
  const palDown = (e, c) => {
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch (_) { /* abaikan */ }
    palRef.current = { code: c.code, sx: e.clientX, sy: e.clientY, moved: false };
  };
  const palMove = (e) => {
    const d = palRef.current; if (!d) return;
    if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 6) return;
    d.moved = true;
    setGhost({ code: d.code, x: e.clientX, y: e.clientY - OFFSET });
  };
  const palUp = (e, c) => {
    const d = palRef.current; palRef.current = null; setGhost(null);
    if (!d) return;
    if (!d.moved) { setActiveCode((cur) => (cur === c.code ? null : c.code)); return; }   // tap = pilih / batal pilih
    const pos = toPct(e.clientX, e.clientY - OFFSET);
    if (pos) { p.addMarkAt(d.code, pos.x, pos.y); setSelMark(null); }
  };

  // ── tanda yang sudah ada: geser / pilih / hapus ──
  const mDown = (e, m) => { e.stopPropagation(); try { e.currentTarget.setPointerCapture(e.pointerId); } catch (_) { /* */ } markRef.current = { id: m.id, sx: e.clientX, sy: e.clientY, moved: false }; };
  const mMove = (e) => {
    const d = markRef.current; if (!d || !areaRef.current) return;
    if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 6) return;
    d.moved = true;
    const r = areaRef.current.getBoundingClientRect();
    p.moveMarkTo(d.id, Math.min(100, Math.max(0, ((e.clientX - r.left) / r.width) * 100)), Math.min(100, Math.max(0, ((e.clientY - r.top) / r.height) * 100)));
  };
  const mUp = (e, m) => { e.stopPropagation(); const d = markRef.current; markRef.current = null; if (d && !d.moved) setSelMark((cur) => (cur === m.id ? null : m.id)); };
  const tapSketch = (e) => {
    if (selMark) { setSelMark(null); return; }
    if (!activeCode) return;
    const pos = toPct(e.clientX, e.clientY); if (pos) p.addMarkAt(activeCode, pos.x, pos.y);
  };

  const hitung = DAMAGE_CODES.map((c) => ({ ...c, n: marks.filter((m) => m.code === c.code).length })).filter((c) => c.n > 0);
  const tambahCatatan = (t) => p.setCatatan((cur) => (cur && !cur.endsWith("\n") ? cur + "\n" : cur || "") + t);

  const perluPenyerah = tahap !== "tujuan";
  const perluPenerima = tahap !== "asal";
  const chipTTD = [
    perluPenyerah && { k: "Penyerah", ok: !!p.sigPenyerah },
    perluPenerima && { k: "Penerima", ok: !!p.sigCustomer },
    { k: "Driver", ok: !!p.sigDriver },
  ].filter(Boolean);

  if (p.finalDone) {
    return (
      <div className="bk-root bk-driver-mode" data-testid="bk-root">
        <div className="bk-driver-done" data-testid="bk-driver-done">
          <div className="bk-driver-done-card">
            <div className="bk-driver-done-ico">✓</div>
            {p.doneMode === "awal" ? (
              <>
                <div className="bk-driver-done-ttl">Checklist awal tersimpan</div>
                <div className="bk-driver-done-txt">Checklist dan TTD asal tersimpan di BASTK trip ini. Driver tujuan akan melanjutkan dari BASTK yang sama, jadi tidak perlu dibuat ulang.</div>
              </>
            ) : (
              <>
                <div className="bk-driver-done-ttl">Serah terima tersimpan</div>
                <div className="bk-driver-done-txt">BASTK digital sudah otomatis terlampir di trip ini. Tidak perlu cetak atau foto kertas BASTK lagi. Lanjutkan dengan upload Resi.</div>
              </>
            )}
            <button type="button" className="bk-driver-go" onClick={p.onKembali} data-testid="bk-back-driver">Kembali ke aplikasi driver</button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="bk-root bk-driver-mode" data-testid="bk-root">
      <div className="bkd-wrap" data-testid="bkd-wrap">
        <header className="bkd-head">
          <button type="button" className="bkd-back" onClick={p.onKembali} aria-label="Kembali">←</button>
          <div>
            <div className="bkd-ttl">{JUDUL[tahap] || JUDUL[""]}</div>
            <div className="bkd-sub">{[p.data?.nopol, p.data?.tipe_kendaraan || p.vehicleType, p.customerNama].filter(Boolean).join(" · ") || "BASTK"}</div>
          </div>
        </header>

        <button type="button" className="bkd-doc-btn" onClick={p.onLihatDokumen} data-testid="bkd-lihat-dokumen">🖨️ Cetak BASTK kertas (manual)</button>

        {p.asalSudahTTD && tahap !== "asal" && (
          <div className="bk-driver-note" data-testid="bk-asal-note">Checklist dan TTD dari asal sudah tersimpan. Tandai hanya kerusakan <b>baru</b> yang ditemukan saat tiba (ditandai garis putus-putus).</div>
        )}

        {/* 1. CEK KENDARAAN */}
        <section className="bk-edit-card" data-testid="bkd-cek">
          <div className="bk-edit-head">1 · Cek kendaraan</div>
          {!p.vehicleType && (
            <select className="drv-step-input" value={p.vehicleType} onChange={(e) => p.setVehicleType(e.target.value)} data-testid="select-vehicle-type">
              <option value="">— Pilih tipe kendaraan —</option>
              {VEHICLE_TYPE_LIST.map((v) => <option key={v} value={v}>{v}</option>)}
            </select>
          )}
          <div className="bkd-hint">Tahan ikon, <b>tarik ke bagian kendaraan</b> yang rusak, lalu lepas. Tap tanda untuk menghapus atau menggesernya.</div>
          <div className="bkd-pal" data-testid="bkd-pal">
            {DAMAGE_CODES.map((c) => (
              <button
                key={c.code} type="button"
                className={`bkd-ico${activeCode === c.code ? " on" : ""}`}
                style={{ borderColor: c.color, background: c.bg, color: c.color }}
                onPointerDown={(e) => palDown(e, c)} onPointerMove={palMove} onPointerUp={(e) => palUp(e, c)}
                onPointerCancel={() => { palRef.current = null; setGhost(null); }}
                data-testid={`bkd-ico-${c.code}`}
              >
                <span className="bkd-ico-dot" style={{ background: c.color }}>{c.code}</span>
                <span className="bkd-ico-lbl">{c.label}</span>
              </button>
            ))}
          </div>
          {activeCode && <div className="bkd-hint bkd-hint-on">Mode tap: ketuk sketsa untuk menaruh <b>{(DAMAGE_CODES.find((c) => c.code === activeCode) || {}).label}</b>. Tap ikon lagi untuk batal.</div>}
          {p.vehicleType ? (
            <>
              <div className="bkd-scroll" data-testid="bkd-scroll">
                <div ref={areaRef} className="bk-sketch-area bkd-sketch" style={{ aspectRatio: getVehicleSketchRatio(p.vehicleType) }} onClick={tapSketch} role="application" data-testid="bk-sketch-area">
                  <VehicleSketch type={p.vehicleType} className="bk-sketch" color="#152238" strokeWidth={2.5} />
                  {marks.map((m, i) => {
                    const code = DAMAGE_CODES.find((c) => c.code === m.code) || DAMAGE_CODES[0];
                    return (
                      <div key={m.id}>
                        <button
                          type="button"
                          className={`bk-mark${selMark === m.id ? " sel" : ""}${m.fase === "tujuan" ? " baru" : ""}`}
                          style={{ left: `${m.x}%`, top: `${m.y}%`, background: code.color, color: tintaTanda(m.code), borderColor: "#fff" }}
                          onPointerDown={(e) => mDown(e, m)} onPointerMove={mMove} onPointerUp={(e) => mUp(e, m)}
                          onPointerCancel={() => { markRef.current = null; }}
                          onClick={(e) => e.stopPropagation()}
                          data-testid={`bk-mark-${m.id}`}
                        >{i + 1}</button>
                        {selMark === m.id && (
                          <button type="button" className="bk-mark-del" style={{ left: `${m.x}%`, top: `${m.y}%` }}
                            onClick={(e) => { e.stopPropagation(); p.removeMark(m.id); setSelMark(null); }} data-testid={`bk-mark-del-${m.id}`}>✕</button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
              <div className="bkd-hint">Geser sketsa ke kiri atau kanan untuk melihat sisi kendaraan yang lain.</div>
            </>
          ) : <div className="bkd-hint">Pilih tipe kendaraan dulu untuk menampilkan sketsa.</div>}
          <div className="bkd-count" data-testid="bkd-count">
            {hitung.length === 0 ? <span className="bkd-ok">✓ Tidak ada kerusakan ditandai</span> : hitung.map((c) => (
              <span key={c.code} className="bk-code-pill" style={{ "--c": c.color, color: "inherit" }}><b>{c.label}</b>: {c.n}</span>
            ))}
          </div>
          {marks.some((m) => m.fase === "tujuan") && <div className="bk-fase-legend" data-testid="bk-fase-legend">Lingkaran putus-putus = kerusakan baru yang ditemukan saat tiba. Tanda polos = kondisi awal di asal.</div>}
        </section>

        {marks.length > 0 && (
          <section className="bk-edit-card" data-testid="bkd-rincian">
            <div className="bk-edit-head">Rincian kerusakan (boleh dikosongkan)</div>
            <RincianKerusakan marks={marks} vehicleType={p.vehicleType} onUbah={p.ubahMark} />
          </section>
        )}
        <section className="bk-edit-card" data-testid="bkd-lengkap">
          <div className="bk-edit-head">Kelengkapan kendaraan</div>
          <div className="bkd-hint">Centang yang <b>ada</b> di unit.</div>
          <IsiKelengkapan value={p.kelengkapan} onChange={p.setKelengkapan} />
        </section>

        {/* 2. CATATAN */}
        <section className="bk-edit-card" data-testid="bkd-catatan">
          <div className="bk-edit-head">2 · Catatan</div>
          <div className="bkd-hint">Tulis kondisi unit sebelumnya: barang hilang, bagian yang sudah rusak dari awal, dll. Pelanggan boleh ikut memeriksa.</div>
          <div className="bkd-chips">
            {CATATAN_CHIPS.map((t) => <button key={t} type="button" className="bkd-chip" onClick={() => tambahCatatan(t)}>{t.trim().replace(/:$/, "")}</button>)}
          </div>
          <textarea className="drv-step-input bk-textarea" rows={4} value={p.catatan} onChange={(e) => p.setCatatan(e.target.value)}
            placeholder="Cth: spion kiri hilang, ada baret lama di bumper belakang." data-testid="bk-catatan" />
        </section>

        {/* 3. TANDA TANGAN */}
        <section className="bk-edit-card" data-testid="bkd-ttd">
          <div className="bk-edit-head">3 · Tanda tangan (pakai jari)</div>
          <div className="bkd-hint">Pelanggan yang {tahap === "tujuan" ? "menerima" : "menyerahkan"} tanda tangan lebih dulu, lalu driver.</div>
          <div className="bk-sig-grid">
            {perluPenyerah && <SignaturePad label="Menyerahkan / Customer" value={p.sigPenyerah} onChange={p.setSigPenyerah} />}
            {perluPenerima && <SignaturePad label="Menerima / Customer" value={p.sigCustomer} onChange={p.setSigCustomer} />}
            <SignaturePad label="Driver / Ekspedisi" value={p.sigDriver} onChange={p.setSigDriver} />
          </div>
        </section>
      </div>

      <div className="bk-driver-bar no-print" data-testid="bk-driver-bar">
        <div className="bk-driver-steps">
          <span className="bk-driver-step ok">1 · Checklist{marks.length ? ` (${marks.length} tanda)` : " (tanpa kerusakan)"}</span>
          {chipTTD.map((c) => <span key={c.k} className={`bk-driver-step ${c.ok ? "ok" : "todo"}`}>TTD {c.k.toLowerCase()} {c.ok ? "✓" : "belum"}</span>)}
        </div>
        {tahap === "asal" ? (
          <button type="button" className="bk-driver-go" onClick={p.onSimpanAwal} disabled={p.finalizing || p.saving} data-testid="bk-simpan-awal">
            {p.finalizing ? "Menyimpan…" : "💾 Simpan Checklist Awal"}
          </button>
        ) : (
          <>
            <button type="button" className="bk-driver-go" onClick={p.onFinalize} disabled={p.finalizing || p.saving} data-testid="bk-finalize">
              {p.finalizing ? "Menyimpan…" : "✅ Selesai — Simpan Serah Terima"}
            </button>
            {!tahap && (
              <button type="button" className="bk-driver-alt" onClick={p.onSimpanAwal} disabled={p.finalizing || p.saving} data-testid="bk-simpan-awal">
                Belum serah terima? Simpan checklist awal saja
              </button>
            )}
          </>
        )}
      </div>

      {ghost && (() => { const c = DAMAGE_CODES.find((x) => x.code === ghost.code) || DAMAGE_CODES[0]; return <div className="bkd-ghost" style={{ left: ghost.x, top: ghost.y, background: c.color }} data-testid="bkd-ghost">{c.code}</div>; })()}
      {p.toast && <div className={`drv-toast ${p.toast.type === "err" ? "drv-toast-err" : "drv-toast-ok"}`} data-testid="toast">{p.toast.msg}</div>}
    </div>
  );
}
