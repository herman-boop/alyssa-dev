/* Pratinjau scan dokumen sebelum diunggah (seperti aplikasi pemindai di HP):
   foto dipotong otomatis, diluruskan A4/F4, dibersihkan & dipertajam. Dua mode:
   - Hitam-putih (tajam): teks hitam pekat di atas kertas putih, layak untuk lampiran invoice/arsip perusahaan.
   - Warna: kertas putih bersih, warna asli (logo, stempel) dipertahankan.
   Admin lihat hasilnya, boleh pakai foto asli, lalu Simpan. */
import { useEffect, useRef, useState } from "react";
import { scanDokumen } from "./docScan";
import SudutEditor from "./SudutEditor";
import { sudutKertasAI, bacaDokumenAI, pisahLembar } from "./scanAI";
import { namaBerkas, namaGabungan, namaAman, unikkan, ekstensiAsli, ringkasMeta, hariIni } from "./scanNama";
import { buatPdfA4, namaPdf } from "./docPdf";

const LS_MODE = "alyssa_scan_dokumen_mode_v2";      // v2: abaikan pilihan lama "hitam-putih" yang tersimpan di HP; bawaan selalu Warna (stempel aman)
const LS_ON = "alyssa_scan_dokumen_otomatis";
const bacaMode = () => { try { return localStorage.getItem(LS_MODE) === "bw" ? "bw" : "warna"; } catch (e) { return "warna"; } };   // bawaan Warna: stempel/TTD/logo tidak berubah
const bacaOn = () => { try { return localStorage.getItem(LS_ON) !== "0"; } catch (e) { return true; } };
const simpanLS = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* abaikan */ } };
const adalahFoto = (f) => /^image\//.test(f.type || "") && !/heic|heif/i.test(f.type || "");
const kb = (n) => (n >= 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB");

const adalahHeic = (f) => /heic|heif/i.test((f && f.type) || "") || /\.(heic|heif)$/i.test((f && f.name) || "");
const dasarNama = (f) => String((f && f.name) || "").replace(/\.[^.]+$/, "");
const metaDari = (l) => ({ jenis: l.jenis || null, no_dok: l.no_dok || null, nopol: l.nopol || null, tanggal: l.tanggal || null });

export default function DokumenScanModal({ files, onSave, onClose, headers, gabungAwal, konteks }) {
  const cad = { nopol: (konteks && konteks.nopol) || "", tanggal: hariIni() };      // cadangan nama berkas: nopol dari pesanan, tanggal hari ini
  const [mode, setMode] = useState(bacaMode);
  const [auto, setAuto] = useState(bacaOn);
  const [fmt, setFmt] = useState("pdf");           // bawaan SELALU "pdf" (A4), tidak disimpan di HP; "jpg" hanya pilihan sementara lewat tautan kecil
  const [gabung, setGabung] = useState(!!gabungAwal);     // gabung semua halaman scan jadi 1 PDF
  const [bikin, setBikin] = useState(false);
  const [errPdf, setErrPdf] = useState("");
  // cache hasil per file per mode: { bw: {file,url}, warna: {file,url} | {gagal:true} }
  const [edit, setEdit] = useState(null);       // indeks file yang sedang diatur sudutnya
  const [rev, setRev] = useState(0);            // naik tiap sudut diubah -> pindai ulang file itu
  const [item, setItem] = useState(() => files.map((f) => ({ asli: f, foto: adalahFoto(f), urlAsli: adalahFoto(f) ? URL.createObjectURL(f) : "", cache: {}, quad: null, ai: undefined, proses: false, pakai: bacaOn() ? "scan" : "asli", meta: null, nama: "", namaSentuh: false, quadAI: false, bagian: 1, dari: 1 })));
  const [baca, setBaca] = useState("proses");           // tahap 1: baca isi dokumen (jumlah lembar + jenis/no./nopol/tanggal) sebelum memindai
  const [namaGab, setNamaGab] = useState(null);         // nama PDF gabungan yang diketik sendiri (null = otomatis)
  const batal = useRef(false);
  const itemRef = useRef(item); itemRef.current = item;

  // Nama otomatis tiap berkas (tanpa ekstensi). Yang sudah diketik sendiri (namaSentuh) tidak disentuh. Kembar diberi -2, -3.
  const namaDefault = (x) => (!x.foto && !x.meta ? (namaAman(dasarNama(x.asli)) || namaBerkas(null, cad)) : namaBerkas(x.meta, cad));   // PDF/format lain yang tak terbaca: pertahankan nama aslinya
  const beriNama = (list) => {
    const dasar = list.map((x) => (x.namaSentuh ? namaAman(x.nama) || namaDefault(x) : namaDefault(x)));
    const uniq = unikkan(dasar, list.map((x) => (x.foto ? ".pdf" : ekstensiAsli(x.asli))));
    return list.map((x, i) => (x.namaSentuh ? x : { ...x, nama: uniq[i] }));
  };
  // nama awal (sebelum hasil baca AI tiba)
  useEffect(() => { setItem((a) => beriNama(a)); }, []);   // eslint-disable-line

  // Tahap 1: baca isi dokumen. Satu foto berisi >= 2 lembar (mis. BAST + Cek List) dipecah jadi halaman terpisah bila AI yakin; kalau ragu/gagal tetap 1 halaman.
  useEffect(() => {
    let live = true;
    (async () => {
      const awal = itemRef.current;
      const hasil = await Promise.all(awal.map(async (x) => {
        let foto = x.foto;
        if (!foto && adalahHeic(x.asli) && typeof createImageBitmap === "function") { try { const b = await createImageBitmap(x.asli); if (b && b.close) b.close(); foto = true; } catch (e) { /* browser tak bisa membuka HEIC: diunggah apa adanya, server yang mengonversi */ } }
        const b = foto && headers ? await bacaDokumenAI(x.asli, headers) : null;
        return { foto, b };
      }));
      if (!live) return;
      setItem((lama) => beriNama(lama.flatMap((x, i) => {
        const { foto, b } = hasil[i] || {};
        const urlAsli = foto && !x.urlAsli ? URL.createObjectURL(x.asli) : x.urlAsli;
        const dasar = { ...x, foto: !!foto, urlAsli };
        const pisah = pisahLembar(b);
        if (pisah) return pisah.map((l, k) => ({ ...dasar, urlAsli: k === 0 ? urlAsli : URL.createObjectURL(x.asli), quad: l.sudut, quadAI: true, bagian: k + 1, dari: pisah.length, meta: metaDari(l) }));
        const l = b && b.lembar && b.lembar[0];
        return [{ ...dasar, meta: l ? metaDari(l) : null }];
      })));
      setBaca("selesai");
    })();
    return () => { live = false; };
  }, []);   // eslint-disable-line

  // Pindai berurutan (hemat memori HP) untuk mode yang dipilih; hasil per mode disimpan supaya ganti mode tidak mengulang.
  useEffect(() => {
    if (baca !== "selesai") return undefined;
    let live = true; batal.current = false;
    (async () => {
      for (let i = 0; i < itemRef.current.length; i++) {
        if (!live || batal.current) return;
        const it = itemRef.current[i];
        if (!it.foto || it.cache[mode]) continue;
        setItem((a) => a.map((x, k) => (k === i ? { ...x, proses: true } : x)));
        // Tepi kertas: sudut manual (bila diatur) > AI vision (sekali per foto, hasilnya dipakai ulang saat ganti mode) > deteksi lokal
        let q = it.quad, dariAI = !!it.quadAI;
        if (!q && headers) {
          let ai = it.ai;
          if (ai === undefined) { ai = await sudutKertasAI(it.asli, headers); if (!live || batal.current) return; setItem((a) => a.map((x, k) => (k === i ? { ...x, ai } : x))); }
          if (ai) { q = ai; dariAI = true; }
        }
        const hasil = await scanDokumen(it.asli, { mode, sudut: q, bersihTepi: dariAI });
        if (!live || batal.current) return;
        const ok = hasil && hasil !== it.asli;
        let pdf = null;
        if (ok) { try { pdf = new File([await buatPdfA4([hasil])], namaPdf(it.asli.name), { type: "application/pdf" }); } catch (e) { pdf = null; } }   // langsung dibungkus PDF A4 di memori
        if (!live || batal.current) return;
        const entri = ok ? { file: hasil, url: URL.createObjectURL(hasil), pdf } : { gagal: true };
        setItem((a) => a.map((x, k) => (k === i ? { ...x, proses: false, cache: { ...x.cache, [mode]: entri } } : x)));
      }
    })();
    return () => { live = false; };
  }, [mode, rev, baca]);   // eslint-disable-line
  useEffect(() => () => { batal.current = true; itemRef.current.forEach((x) => { if (x.urlAsli) URL.revokeObjectURL(x.urlAsli); Object.values(x.cache).forEach((c) => c.url && URL.revokeObjectURL(c.url)); }); }, []);

  const ubahMode = (m) => { setMode(m); simpanLS(LS_MODE, m); };
  const ubahAuto = (v) => { setAuto(v); simpanLS(LS_ON, v ? "1" : "0"); setItem((a) => a.map((x) => ({ ...x, pakai: v ? "scan" : "asli" }))); };
  const pilih = (i, p) => setItem((a) => a.map((x, k) => (k === i ? { ...x, pakai: p } : x)));
  const terapkanSudut = (i, quad) => {      // sudut manual: buang hasil lama file ini, pindai ulang memakai sudut itu
    setItem((a) => a.map((x, k) => { if (k !== i) return x; Object.values(x.cache).forEach((c) => c.url && URL.revokeObjectURL(c.url)); return { ...x, quad, quadAI: false, cache: {}, pakai: "scan" }; }));
    setEdit(null); setRev((r) => r + 1);
  };
  const hasilDari = (x) => (x.cache[mode] && x.cache[mode].file) || null;
  const efektif = (x) => (x.pakai === "scan" && hasilDari(x) ? "scan" : "asli");
  const sibukScan = item.some((x) => x.foto && !x.cache[mode]);
  const tunggu = baca !== "selesai" || (auto && sibukScan);       // baca dokumen / memindai belum selesai: tombol simpan menunggu
  const ubahFmt = (v) => setFmt(v);
  const jumlahScan = item.filter((x) => efektif(x) === "scan").length;
  const dataScan = item.filter((x) => efektif(x) === "scan");
  const pdfSiap = dataScan.length > 0 && dataScan.every((x) => x.cache[mode] && x.cache[mode].pdf);          // PDF A4 tiap halaman sudah dibuat di memori
  const ukuranPdf = dataScan.reduce((t, x) => t + ((x.cache[mode] && x.cache[mode].pdf && x.cache[mode].pdf.size) || 0), 0);
  const tampilEks = (x) => (efektif(x) === "scan" ? (fmt === "pdf" ? ".pdf" : ".jpg") : ekstensiAsli(x.asli));
  const gabungOn = fmt === "pdf" && gabung && jumlahScan > 1;
  const jumlahKeluar = (gabungOn ? 1 : jumlahScan) + new Set(item.filter((x) => efektif(x) === "asli").map((x) => x.asli)).size;   // foto asli yang sama (dipecah jadi beberapa lembar) hanya disimpan sekali
  const idxScan = item.map((x, i) => (efektif(x) === "scan" ? i : -1)).filter((i) => i >= 0);
  // Nama PDF gabungan: yang diketik sendiri > nama halaman pertama bila diketik sendiri (+N hal) > otomatis dari isi semua halaman
  const namaGabAuto = () => (item[idxScan[0]] && item[idxScan[0]].namaSentuh ? `${namaAman(item[idxScan[0]].nama)}-${idxScan.length}hal` : namaGabungan(idxScan.map((i) => item[i].meta), cad));
  const namaGabAkhir = () => namaAman(namaGab) || namaGabAuto();
  // Susun berkas keluaran dengan nama final: hasil scan -> PDF A4 (satu per dokumen, atau digabung 1 file) / JPG; "Simpan Asli" -> berkas asli.
  // Foto asli yang sama (satu foto dipecah jadi beberapa lembar) hanya disimpan SEKALI, bernama gabungan isi lembarnya.
  const susun = async () => {
    const entri = []; const asliSudah = new Set(); let gabSudah = false;
    for (let i = 0; i < item.length; i++) {
      const x = item[i], efek = efektif(x);
      if (efek === "scan" && fmt === "pdf" && gabungOn) {
        if (gabSudah) continue; gabSudah = true;
        const blob = await buatPdfA4(idxScan.map((k) => hasilDari(item[k])));
        entri.push({ nama: namaGabAkhir(), ext: ".pdf", data: blob, tipe: "application/pdf" });
      } else if (efek === "scan") {
        const c = x.cache[mode];
        const data = fmt === "pdf" ? (c.pdf || (await buatPdfA4([c.file]))) : c.file;
        entri.push({ nama: namaAman(x.nama) || namaDefault(x), ext: fmt === "pdf" ? ".pdf" : ".jpg", data, tipe: fmt === "pdf" ? "application/pdf" : "image/jpeg" });
      } else {
        if (asliSudah.has(x.asli)) continue; asliSudah.add(x.asli);
        const kembar = item.filter((y) => y.asli === x.asli && efektif(y) === "asli");
        entri.push({ nama: kembar.length > 1 ? namaGabungan(kembar.map((y) => y.meta), cad) : namaAman(x.nama) || namaDefault(x), ext: ekstensiAsli(x.asli), data: x.asli, tipe: x.asli.type || "application/octet-stream" });
      }
    }
    const uniq = unikkan(entri.map((e) => e.nama), entri.map((e) => e.ext));
    return entri.map((e, k) => new File([e.data], uniq[k] + e.ext, { type: e.tipe }));
  };
  const simpan = async () => {
    setBikin(true); setErrPdf("");
    try { onSave(await susun()); } catch (e) { setErrPdf("Gagal membuat PDF: " + (e && e.message ? e.message : "coba format Gambar (JPG)")); }
    setBikin(false);
  };
  const unduh = async () => {   // unduh PDF A4 (semua halaman scan digabung) ke perangkat, mis. untuk dilampirkan ke invoice/email
    setBikin(true); setErrPdf("");
    try {
      const pakai = item.filter((x) => efektif(x) === "scan");
      const jpgs = pakai.map((x) => hasilDari(x));
      const siap = pakai.map((x) => x.cache[mode] && x.cache[mode].pdf);
      const blob = jpgs.length === 1 && siap[0] ? siap[0] : await buatPdfA4(jpgs);
      const a = document.createElement("a"); a.href = URL.createObjectURL(blob);
      a.download = (jpgs.length > 1 ? (gabungOn ? namaGabAkhir() : namaGabAuto()) : namaAman(pakai[0].nama) || namaDefault(pakai[0])) + ".pdf";
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    } catch (e) { setErrPdf("Gagal membuat PDF: " + (e && e.message ? e.message : "")); }
    setBikin(false);
  };
  const ubahNama = (i, v) => setItem((a) => a.map((x, k) => (k === i ? { ...x, nama: v, namaSentuh: true } : x)));
  const rapikanNama = (i) => setItem((a) => beriNama(a.map((x, k) => { if (k !== i) return x; const n = namaAman(x.nama); return n ? { ...x, nama: n, namaSentuh: true } : { ...x, namaSentuh: false }; })));   // kosong = kembali otomatis
  const simpanAsliSemua = () => setItem((a) => a.map((x) => ({ ...x, pakai: "asli" })));

  const btn = (aktif) => ({ padding: "6px 10px", borderRadius: 8, border: `1px solid ${aktif ? "#1f6feb" : "#2a3344"}`, background: aktif ? "#0b1d3a" : "#0d1117", color: aktif ? "#58a6ff" : "#8b949e", fontWeight: 700, fontSize: 12, cursor: "pointer" });

  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.75)", zIndex: 9999, display: "flex", alignItems: "center", justifyContent: "center", padding: 10 }} onClick={(e) => { e.stopPropagation(); onClose(); }}>
      <div onClick={(e) => e.stopPropagation()} data-testid="scan-modal" style={{ background: "#0d1117", border: "1px solid #2a3344", borderRadius: 12, padding: 14, width: "100%", maxWidth: 880, maxHeight: "94vh", overflowY: "auto", color: "#e6edf3" }}>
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
        {jumlahScan > 0 && !tunggu && (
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
            {gabungOn && (
              <span style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 12 }}>
                <input value={namaGab == null ? namaGabAuto() : namaGab} onChange={(e) => setNamaGab(e.target.value)} onBlur={() => setNamaGab((v) => (v != null && namaAman(v) ? namaAman(v) : null))}
                  data-testid="scan-nama-gabungan" aria-label="Nama PDF gabungan" style={{ width: 300, maxWidth: "100%", padding: "4px 8px", borderRadius: 6, border: "1px solid #2a3344", background: "#0d1117", color: "#e6edf3", fontSize: 12 }} />.pdf
              </span>
            )}
            <button onClick={simpanAsliSemua} data-testid="scan-asli-semua" title="Lewati hasil scan: semua berkas disimpan persis seperti aslinya (mis. bila teks kecil, QR, atau cap waktu rusak oleh potong/filter)"
              style={{ background: "none", border: "none", padding: 0, color: "#6b7280", fontSize: 11, textDecoration: "underline", cursor: "pointer" }}>📎 Simpan Asli (semua)</button>
            <button onClick={() => ubahFmt(fmt === "pdf" ? "jpg" : "pdf")} data-testid="scan-fmt-ganti"
              style={{ background: "none", border: "none", padding: 0, color: "#6b7280", fontSize: 11, textDecoration: "underline", cursor: "pointer" }}>
              {fmt === "pdf" ? "simpan sebagai gambar (JPG)" : "kembali ke PDF A4"}
            </button>
          </div>
        )}
        {tunggu && <div style={{ fontSize: 12, color: "#8b949e", marginBottom: 8 }} data-testid="scan-proses">{baca !== "selesai" ? "🔎 Membaca dokumen (jenis, nomor, nopol, tanggal)…" : "⏳ Memindai…"}</div>}

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(330px, 1fr))", gap: 10 }}>
          {item.map((x, i) => {
            const c = x.cache[mode];
            const pakaiScan = efektif(x) === "scan";
            const ukuran = (pakaiScan ? (fmt === "pdf" && c.pdf ? c.pdf : c.file) : x.asli).size;
            const ringkas = ringkasMeta(x.meta);
            const panel = (judul, url, dipakai, id) => (
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 10.5, fontWeight: 800, color: dipakai ? "#3fb950" : "#6b7280", marginBottom: 3 }}>{judul}{dipakai ? " ✓ dipakai" : ""}</div>
                <div style={{ height: 250, display: "flex", alignItems: "center", justifyContent: "center", background: "#fff", borderRadius: 6, overflow: "hidden", border: `2px solid ${dipakai ? "#2ea043" : "transparent"}` }}>
                  {url ? <img src={url} alt={judul} title="Ketuk untuk lihat ukuran penuh" onClick={() => window.open(url, "_blank")} style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain", cursor: "zoom-in" }} data-testid={id} />
                    : <div style={{ color: "#666", fontSize: 11.5, padding: 8, textAlign: "center" }}>{!x.foto ? "PDF / format lain — diunggah apa adanya" : "…"}</div>}
                </div>
              </div>
            );
            return (
              <div key={i} data-testid={`scan-item-${i}`} style={{ border: "1px solid #1a2130", borderRadius: 10, padding: 8, background: "#0a0e16" }}>
                {x.dari > 1 && <div style={{ fontSize: 11, color: "#58a6ff", marginBottom: 4 }} data-testid={`scan-bagian-${i}`}>✂️ Lembar {x.bagian} dari {x.dari} — dipisah otomatis dari 1 foto</div>}
                <div style={{ display: "grid", gridTemplateColumns: x.foto ? "1fr 1fr" : "1fr", gap: 6 }}>
                  {panel("Asli", x.urlAsli, !pakaiScan && !!x.foto, `scan-img-asli-${i}`)}
                  {x.foto && panel(c && c.gagal ? "Hasil scan (gagal)" : "Hasil scan", c && c.url, pakaiScan, `scan-img-${i}`)}
                </div>
                <div style={{ fontSize: 11, color: "#8b949e", margin: "6px 0 2px", wordBreak: "break-all" }}>{x.asli.name}{ukuran ? ` · ${kb(ukuran)}` : ""}</div>
                {x.foto && x.proses && !c && <div style={{ fontSize: 11.5, color: "#f0a742" }}>Memindai…</div>}
                {baca === "selesai" && headers && x.foto && (ringkas
                  ? <div style={{ fontSize: 11, color: "#3fb950", marginBottom: 4 }} data-testid={`scan-meta-${i}`}>🔎 Terbaca: {ringkas}</div>
                  : <div style={{ fontSize: 11, color: "#f0a742", marginBottom: 4 }} data-testid={`scan-meta-${i}`}>🔎 Isi dokumen tidak terbaca otomatis — nama memakai cadangan, cek lalu edit bila perlu</div>)}
                <div style={{ display: "flex", alignItems: "center", gap: 4, margin: "4px 0 6px", opacity: gabungOn && pakaiScan ? 0.45 : 1 }}>
                  <input value={x.nama} onChange={(e) => ubahNama(i, e.target.value)} onBlur={() => rapikanNama(i)} disabled={gabungOn && pakaiScan}
                    data-testid={`scan-nama-${i}`} aria-label="Nama berkas" title={gabungOn && pakaiScan ? "Halaman ini ikut nama PDF gabungan" : "Nama berkas (boleh diubah)"}
                    style={{ flex: 1, minWidth: 0, padding: "5px 8px", borderRadius: 6, border: "1px solid #2a3344", background: "#0d1117", color: "#e6edf3", fontSize: 12 }} />
                  <span style={{ fontSize: 11.5, color: "#6b7280" }}>{tampilEks(x)}</span>
                </div>
                {x.foto && c && c.file && auto && <div style={{ fontSize: 10.5, color: "#6b7280", marginBottom: 4 }} data-testid={`scan-sumber-${i}`}>{x.quadAI ? "✨ Tepi lembar dari AI (dipisah dari foto)" : x.quad ? "Tepi: manual" : x.ai ? "✨ Tepi kertas dari AI" : "Tepi: deteksi lokal (AI tidak tersedia)"}</div>}
                {c && c.gagal && <div style={{ fontSize: 11.5, color: "#f0a742" }}>Scan tidak berhasil — pakai foto asli.</div>}
                {x.foto && auto && (c || !x.proses) && (
                  <button onClick={() => setEdit(i)} style={{ background: "none", border: "none", padding: "0 0 6px", color: x.quad && !x.quadAI ? "#58a6ff" : "#6b7280", fontSize: 11, textDecoration: "underline", cursor: "pointer" }} data-testid={`scan-sudut-${i}`} title="Hanya bila potong otomatis kurang pas: geser sendiri 4 sudut kertas">Atur sudut manual{x.quad && !x.quadAI ? " (aktif)" : ""}</button>
                )}
                {c && c.file && (
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    <button onClick={() => pilih(i, "scan")} style={btn(x.pakai === "scan")} data-testid={`scan-pakai-scan-${i}`}>✅ Pakai hasil scan</button>
                    <button onClick={() => pilih(i, "asli")} style={btn(x.pakai === "asli")} data-testid={`scan-pakai-asli-${i}`} title="Simpan foto persis seperti aslinya, tanpa potong/filter">📎 Simpan Asli</button>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {edit !== null && <SudutEditor file={item[edit].asli} url={item[edit].urlAsli} awal={item[edit].quadAI ? null : item[edit].quad} onTerapkan={(q) => terapkanSudut(edit, q)} onBatal={() => setEdit(null)} />}
        {errPdf && <div style={{ marginTop: 10, fontSize: 12.5, color: "#f85149" }} data-testid="scan-err">{errPdf}</div>}
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 14 }}>
          <button onClick={onClose} style={btn(false)}>Batal</button>
          {jumlahScan > 0 && <button onClick={unduh} disabled={bikin || tunggu} data-testid="scan-unduh" style={btn(false)} title="Unduh PDF A4 ke HP/laptop (tidak mengunggah)">📥 Unduh PDF</button>}
          <button onClick={simpan} disabled={bikin || tunggu} data-testid="scan-simpan"
            style={{ padding: "8px 16px", borderRadius: 9, border: "1px solid #2ea043", background: bikin || tunggu ? "#11161f" : "#0d2a17", color: bikin || tunggu ? "#4b5563" : "#3fb950", fontWeight: 800, fontSize: 12.5, cursor: bikin || tunggu ? "default" : "pointer" }}>
            {bikin ? "⏳ Menyiapkan…" : `✅ Simpan ${jumlahKeluar} dokumen${fmt === "pdf" && jumlahScan > 0 ? " (PDF A4)" : ""}`}
          </button>
        </div>
      </div>
    </div>
  );
}
