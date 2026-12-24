/* Pratinjau scan dokumen sebelum diunggah (seperti aplikasi pemindai di HP):
   foto dipotong otomatis, diluruskan A4/F4, dibersihkan & dipertajam. Dua mode:
   - Hitam-putih (tajam): teks hitam pekat di atas kertas putih, layak untuk lampiran invoice/arsip perusahaan.
   - Warna: kertas putih bersih, warna asli (logo, stempel) dipertahankan.
   Admin lihat hasilnya, boleh pakai foto asli, lalu Simpan. */
import { useEffect, useRef, useState } from "react";
import { scanDokumen } from "./docScan";
import SudutEditor from "./SudutEditor";
import { sudutKertasAI } from "./scanAI";
import { buatPdfA4, namaPdf } from "./docPdf";

const LS_MODE = "alyssa_scan_dokumen_mode_v2";      // v2: abaikan pilihan lama "hitam-putih" yang tersimpan di HP; bawaan selalu Warna (stempel aman)
const LS_ON = "alyssa_scan_dokumen_otomatis";
const bacaMode = () => { try { return localStorage.getItem(LS_MODE) === "bw" ? "bw" : "warna"; } catch (e) { return "warna"; } };   // bawaan Warna: stempel/TTD/logo tidak berubah
const bacaOn = () => { try { return localStorage.getItem(LS_ON) !== "0"; } catch (e) { return true; } };
const simpanLS = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* abaikan */ } };
const adalahFoto = (f) => /^image\//.test(f.type || "") && !/heic|heif/i.test(f.type || "");
const kb = (n) => (n >= 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB");

export default function DokumenScanModal({ files, onSave, onClose, headers, gabungAwal }) {
  const [mode, setMode] = useState(bacaMode);
  const [auto, setAuto] = useState(bacaOn);
  const [fmt, setFmt] = useState("pdf");           // bawaan SELALU "pdf" (A4), tidak disimpan di HP; "jpg" hanya pilihan sementara lewat tautan kecil
  const [gabung, setGabung] = useState(!!gabungAwal);     // gabung semua halaman scan jadi 1 PDF
  const [bikin, setBikin] = useState(false);
  const [errPdf, setErrPdf] = useState("");
  // cache hasil per file per mode: { bw: {file,url}, warna: {file,url} | {gagal:true} }
  const [edit, setEdit] = useState(null);       // indeks file yang sedang diatur sudutnya
  const [rev, setRev] = useState(0);            // naik tiap sudut diubah -> pindai ulang file itu
  const [item, setItem] = useState(() => files.map((f) => ({ asli: f, foto: adalahFoto(f), urlAsli: adalahFoto(f) ? URL.createObjectURL(f) : "", cache: {}, quad: null, ai: undefined, proses: false, pakai: bacaOn() ? "scan" : "asli" })));
  const batal = useRef(false);
  const itemRef = useRef(item); itemRef.current = item;

  // Pindai berurutan (hemat memori HP) untuk mode yang dipilih; hasil per mode disimpan supaya ganti mode tidak mengulang.
  useEffect(() => {
    let live = true; batal.current = false;
    (async () => {
      for (let i = 0; i < files.length; i++) {
        if (!live || batal.current) return;
        const it = itemRef.current[i];
        if (!it.foto || it.cache[mode]) continue;
        setItem((a) => a.map((x, k) => (k === i ? { ...x, proses: true } : x)));
        // Tepi kertas: sudut manual (bila diatur) > AI vision (sekali per foto, hasilnya dipakai ulang saat ganti mode) > deteksi lokal
        let q = it.quad, dariAI = false;
        if (!q && headers) {
          let ai = it.ai;
          if (ai === undefined) { ai = await sudutKertasAI(files[i], headers); if (!live || batal.current) return; setItem((a) => a.map((x, k) => (k === i ? { ...x, ai } : x))); }
          if (ai) { q = ai; dariAI = true; }
        }
        const hasil = await scanDokumen(files[i], { mode, sudut: q, bersihTepi: dariAI });
        if (!live || batal.current) return;
        const ok = hasil && hasil !== files[i];
        let pdf = null;
        if (ok) { try { pdf = new File([await buatPdfA4([hasil])], namaPdf(files[i].name), { type: "application/pdf" }); } catch (e) { pdf = null; } }   // langsung dibungkus PDF A4 di memori
        if (!live || batal.current) return;
        const entri = ok ? { file: hasil, url: URL.createObjectURL(hasil), pdf } : { gagal: true };
        setItem((a) => a.map((x, k) => (k === i ? { ...x, proses: false, cache: { ...x.cache, [mode]: entri } } : x)));
      }
    })();
    return () => { live = false; };
  }, [mode, rev]);   // eslint-disable-line
  useEffect(() => () => { batal.current = true; itemRef.current.forEach((x) => { if (x.urlAsli) URL.revokeObjectURL(x.urlAsli); Object.values(x.cache).forEach((c) => c.url && URL.revokeObjectURL(c.url)); }); }, []);

  const ubahMode = (m) => { setMode(m); simpanLS(LS_MODE, m); };
  const ubahAuto = (v) => { setAuto(v); simpanLS(LS_ON, v ? "1" : "0"); setItem((a) => a.map((x) => ({ ...x, pakai: v ? "scan" : "asli" }))); };
  const pilih = (i, p) => setItem((a) => a.map((x, k) => (k === i ? { ...x, pakai: p } : x)));
  const terapkanSudut = (i, quad) => {      // sudut manual: buang hasil lama file ini, pindai ulang memakai sudut itu
    setItem((a) => a.map((x, k) => { if (k !== i) return x; Object.values(x.cache).forEach((c) => c.url && URL.revokeObjectURL(c.url)); return { ...x, quad, cache: {}, pakai: "scan" }; }));
    setEdit(null); setRev((r) => r + 1);
  };
  const hasilDari = (x) => (x.cache[mode] && x.cache[mode].file) || null;
  const efektif = (x) => (x.pakai === "scan" && hasilDari(x) ? "scan" : "asli");
  const sibuk = item.some((x) => x.foto && !x.cache[mode]);
  const ubahFmt = (v) => setFmt(v);
  const jumlahScan = item.filter((x) => efektif(x) === "scan").length;
  const dataScan = item.filter((x) => efektif(x) === "scan");
  const pdfSiap = dataScan.length > 0 && dataScan.every((x) => x.cache[mode] && x.cache[mode].pdf);          // PDF A4 tiap halaman sudah dibuat di memori
  const ukuranPdf = dataScan.reduce((t, x) => t + ((x.cache[mode] && x.cache[mode].pdf && x.cache[mode].pdf.size) || 0), 0);
  // Susun file keluaran: hasil scan -> PDF A4 (satu per dokumen, atau digabung 1 file); lainnya (foto asli/PDF) apa adanya.
  const susun = async () => {
    const dasar = item.map((x) => (efektif(x) === "scan" ? hasilDari(x) : x.asli));
    if (fmt !== "pdf") return dasar;
    const idx = item.map((x, i) => (efektif(x) === "scan" ? i : -1)).filter((i) => i >= 0);
    if (!idx.length) return dasar;
    if (gabung && idx.length > 1) {
      const blob = await buatPdfA4(idx.map((i) => dasar[i]));
      const nm = namaPdf(item[idx[0]].asli.name).replace(/-scan\.pdf$/, "").replace(/-hal\d+$/, "") + `-${idx.length}hal-scan.pdf`;   // halaman hasil pecahan PDF: buang akhiran -halN
      const out = []; let sudah = false;
      dasar.forEach((f, i) => { if (idx.includes(i)) { if (!sudah) { out.push(new File([blob], nm, { type: "application/pdf" })); sudah = true; } } else out.push(f); });
      return out;
    }
    const out = [...dasar];
    for (const i of idx) out[i] = (item[i].cache[mode] && item[i].cache[mode].pdf) || new File([await buatPdfA4([dasar[i]])], namaPdf(item[i].asli.name), { type: "application/pdf" });
    return out;
  };
  const simpan = async () => {
    setBikin(true); setErrPdf("");
    try { onSave(await susun()); } catch (e) { setErrPdf("Gagal membuat PDF: " + (e && e.message ? e.message : "coba format Gambar (JPG)")); }
    setBikin(false);
  };
  const unduh = async () => {   // unduh PDF A4 (semua halaman scan digabung) ke perangkat, mis. untuk dilampirkan ke invoice/email
    setBikin(true); setErrPdf("");
    try {
      const jpgs = item.filter((x) => efektif(x) === "scan").map((x) => hasilDari(x));
      const siap = item.filter((x) => efektif(x) === "scan").map((x) => x.cache[mode] && x.cache[mode].pdf);
      const blob = jpgs.length === 1 && siap[0] ? siap[0] : await buatPdfA4(jpgs);
      const a = document.createElement("a"); a.href = URL.createObjectURL(blob);
      a.download = jpgs.length > 1 ? `dokumen-${jpgs.length}hal-scan.pdf` : namaPdf(item.find((x) => efektif(x) === "scan").asli.name);
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    } catch (e) { setErrPdf("Gagal membuat PDF: " + (e && e.message ? e.message : "")); }
    setBikin(false);
  };

  const btn = (aktif) => ({ padding: "6px 10px", borderRadius: 8, border: `1px solid ${aktif ? "#1f6feb" : "#2a3344"}`, background: aktif ? "#0b1d3a" : "#0d1117", color: aktif ? "#58a6ff" : "#8b949e", fontWeight: 700, fontSize: 12, cursor: "pointer" });

  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.75)", zIndex: 9999, display: "flex", alignItems: "center", justifyContent: "center", padding: 10 }} onClick={(e) => { e.stopPropagation(); onClose(); }}>
      <div onClick={(e) => e.stopPropagation()} data-testid="scan-modal" style={{ background: "#0d1117", border: "1px solid #2a3344", borderRadius: 12, padding: 14, width: "100%", maxWidth: 760, maxHeight: "94vh", overflowY: "auto", color: "#e6edf3" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div style={{ fontWeight: 800, fontSize: 15 }}>📄 Scan Dokumen</div>
          <button onClick={onClose} style={{ background: "none", border: "none", color: "#8b949e", fontSize: 18, cursor: "pointer" }}>✕</button>
        </div>
        <label style={{ display: "flex", alignItems: "center", gap: 8, margin: "10px 0 6px", fontSize: 12.5 }}>
          <input type="checkbox" checked={auto} onChange={(e) => ubahAuto(e.target.checked)} data-testid="scan-auto" />
          <span><b>Scan otomatis</b> (potong, luruskan A4, bersihkan bayangan, pertajam)</span>
        </label>
        <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap", marginBottom: 10 }} data-testid="scan-mode">
          <span style={{ fontSize: 11.5, color: "#8b949e", fontWeight: 700 }}>Mode:</span>
          <button onClick={() => ubahMode("bw")} style={btn(mode === "bw")} data-testid="scan-mode-bw" title="Teks hitam pekat di kertas putih. Peringatan: stempel/logo berwarna ikut jadi hitam-putih">⚫⚪ Hitam-putih (tajam)</button>
          <button onClick={() => ubahMode("warna")} style={btn(mode === "warna")} data-testid="scan-mode-warna" title="Kertas putih bersih, warna asli (logo, stempel biru/merah) dipertahankan">🎨 Warna (Stempel Aman)</button>
        </div>
        {jumlahScan > 0 && !(sibuk && auto) && (
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginBottom: 10 }} data-testid="scan-format">
            {fmt === "pdf" ? (
              <span data-testid="scan-pdf-siap" style={{ padding: "5px 10px", borderRadius: 999, background: "#0d2a17", border: "1px solid #2ea043", color: "#3fb950", fontWeight: 800, fontSize: 12 }}>
                📕 PDF A4 siap disimpan{pdfSiap ? ` · ${kb(ukuranPdf)}` : ""}
              </span>
            ) : (
              <span data-testid="scan-jpg-aktif" style={{ padding: "5px 10px", borderRadius: 999, background: "#2a1d05", border: "1px solid #9a6700", color: "#f0a742", fontWeight: 800, fontSize: 12 }}>🖼️ Disimpan sebagai gambar JPG</span>
            )}
            {fmt === "pdf" && jumlahScan > 1 && (
              <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12 }}>
                <input type="checkbox" checked={gabung} onChange={(e) => setGabung(e.target.checked)} data-testid="scan-gabung" /> Gabung {jumlahScan} halaman jadi 1 PDF
              </label>
            )}
            <button onClick={() => ubahFmt(fmt === "pdf" ? "jpg" : "pdf")} data-testid="scan-fmt-ganti"
              style={{ background: "none", border: "none", padding: 0, color: "#6b7280", fontSize: 11, textDecoration: "underline", cursor: "pointer" }}>
              {fmt === "pdf" ? "simpan sebagai gambar (JPG)" : "kembali ke PDF A4"}
            </button>
          </div>
        )}
        {sibuk && auto && <div style={{ fontSize: 12, color: "#8b949e", marginBottom: 8 }} data-testid="scan-proses">⏳ Memindai…</div>}

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))", gap: 10 }}>
          {item.map((x, i) => {
            const c = x.cache[mode];
            const pakaiScan = efektif(x) === "scan";
            const url = pakaiScan ? c.url : x.urlAsli;
            const ukuran = (pakaiScan ? (fmt === "pdf" && c.pdf ? c.pdf : c.file) : x.asli).size;
            return (
              <div key={i} data-testid={`scan-item-${i}`} style={{ border: "1px solid #1a2130", borderRadius: 10, padding: 8, background: "#0a0e16" }}>
                <div style={{ height: 300, display: "flex", alignItems: "center", justifyContent: "center", background: "#fff", borderRadius: 6, overflow: "hidden" }}>
                  {url ? <img src={url} alt="" title="Ketuk untuk lihat ukuran penuh" onClick={() => window.open(url, "_blank")} style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain", cursor: "zoom-in" }} data-testid={`scan-img-${i}`} />
                    : <div style={{ color: "#444", fontSize: 12, padding: 10, textAlign: "center" }}>{!x.foto ? "PDF / format lain — diunggah apa adanya" : "…"}</div>}
                </div>
                <div style={{ fontSize: 11, color: "#8b949e", margin: "6px 0", wordBreak: "break-all" }}>{pakaiScan && fmt === "pdf" && c && c.pdf ? c.pdf.name : x.asli.name}{ukuran ? ` · ${kb(ukuran)}` : ""}</div>
                {x.foto && x.proses && !c && <div style={{ fontSize: 11.5, color: "#f0a742" }}>Memindai…</div>}
                {x.foto && c && c.file && auto && <div style={{ fontSize: 10.5, color: "#6b7280", marginBottom: 4 }} data-testid={`scan-sumber-${i}`}>{x.quad ? "Tepi: manual" : x.ai ? "✨ Tepi kertas dari AI" : "Tepi: deteksi lokal (AI tidak tersedia)"}</div>}
                {c && c.gagal && <div style={{ fontSize: 11.5, color: "#f0a742" }}>Scan tidak berhasil — pakai foto asli.</div>}
                {x.foto && auto && (c || !x.proses) && (
                  <button onClick={() => setEdit(i)} style={{ background: "none", border: "none", padding: "0 0 6px", color: x.quad ? "#58a6ff" : "#6b7280", fontSize: 11, textDecoration: "underline", cursor: "pointer" }} data-testid={`scan-sudut-${i}`} title="Hanya bila potong otomatis kurang pas: geser sendiri 4 sudut kertas">Atur sudut manual{x.quad ? " (aktif)" : ""}</button>
                )}
                {c && c.file && (
                  <div style={{ display: "flex", gap: 6 }}>
                    <button onClick={() => pilih(i, "scan")} style={btn(x.pakai === "scan")} data-testid={`scan-pakai-scan-${i}`}>Hasil scan</button>
                    <button onClick={() => pilih(i, "asli")} style={btn(x.pakai === "asli")} data-testid={`scan-pakai-asli-${i}`}>Foto asli</button>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {edit !== null && <SudutEditor file={files[edit]} url={item[edit].urlAsli} awal={item[edit].quad} onTerapkan={(q) => terapkanSudut(edit, q)} onBatal={() => setEdit(null)} />}
        {errPdf && <div style={{ marginTop: 10, fontSize: 12.5, color: "#f85149" }} data-testid="scan-err">{errPdf}</div>}
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 14 }}>
          <button onClick={onClose} style={btn(false)}>Batal</button>
          {jumlahScan > 0 && <button onClick={unduh} disabled={bikin || (sibuk && auto)} data-testid="scan-unduh" style={btn(false)} title="Unduh PDF A4 ke HP/laptop (tidak mengunggah)">📥 Unduh PDF</button>}
          <button onClick={simpan} disabled={bikin || (sibuk && auto)} data-testid="scan-simpan"
            style={{ padding: "8px 16px", borderRadius: 9, border: "1px solid #2ea043", background: bikin || (sibuk && auto) ? "#11161f" : "#0d2a17", color: bikin || (sibuk && auto) ? "#4b5563" : "#3fb950", fontWeight: 800, fontSize: 12.5, cursor: bikin || (sibuk && auto) ? "default" : "pointer" }}>
            {bikin ? "⏳ Menyiapkan…" : `✅ Simpan ${gabung && fmt === "pdf" && jumlahScan > 1 ? item.length - jumlahScan + 1 : item.length} dokumen${fmt === "pdf" && jumlahScan > 0 ? " (PDF A4)" : ""}`}
          </button>
        </div>
      </div>
    </div>
  );
}
