/* Scan Berkas: 1) ambil/pilih foto, 2) potong otomatis dan bersihkan, 3) beri nama lalu simpan.
   Pemrosesan gambar ada di docScan.js (potong, luruskan, putihkan kertas, jaga stempel); di sini hanya alur dan tampilan.
   Dipakai dua cara: kirimSatu(file) -> layar tetap terbuka sampai semua berkas terkirim (Scan Berkas di pesanan);
   onSave(files) -> berkas diserahkan ke pemanggil (Dokumen trip). */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AlertCircle, ArrowLeft, ArrowRight, Camera, CheckCircle2, Crop, Download, ExternalLink, FileText, Images, ImagePlus, Info, Move, Paperclip, Plus, RefreshCw, RotateCw, Save, Share2, Trash2, X } from "lucide-react";
import { scanDokumen, ubahGambar } from "./docScan";
import SudutEditor from "./SudutEditor";
import { sudutKertasAI, bacaDokumenAI, pisahLembar, potongPratinjau } from "./scanAI";
import { buatLembarFoto } from "./lampiranFoto";
import { downscaleJpeg, loadBitmap } from "./dokumenScan";
import { namaBerkas, namaGabungan, namaLampiran, namaAman, unikkan, ekstensiAsli, ringkasMeta, hariIni, NAMA_JENIS } from "./scanNama";
import { buatPdfA4 } from "./docPdf";
import { adalahPdf, perluasPdf } from "./pdfHalaman";
import "./scan.css";

const IK = { size: 19, strokeWidth: 1.75, "aria-hidden": true };
const FILTER = [["warna", "Magic Scan", "Kertas putih, stempel tetap"], ["lembut", "Scan Warna", "Warna alami, bayangan hilang"], ["bw", "Hitam Putih Tegas", "Semua tinta jadi hitam"], ["asli", "Foto Asli", "Untuk foto mobil, dicetak kecil"]];
const FORMAT = [["pdf", "PDF A4"], ["jpg", "Gambar JPG"], ["png", "Gambar PNG"]];
const adalahFoto = (f) => /^image\//.test(f.type || "") && !/heic|heif/i.test(f.type || "");
const adalahHeic = (f) => /heic|heif/i.test((f && f.type) || "") || /\.(heic|heif)$/i.test((f && f.name) || "");
const kb = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const dasarNama = (f) => String((f && f.name) || "").replace(/\.[^.]+$/, "");
const metaDari = (l) => ({ jenis: l.jenis || null, no_dok: l.no_dok || null, nopol: l.nopol || null, tanggal: l.tanggal || null });
const fotoBaru = (f) => ({ id: `u${(urutId += 1)}`, file: f, url: URL.createObjectURL(f) });      // foto unit: tidak dipindai, masuk lembar foto
let urutId = 0;
const itemBaru = (f) => ({ id: `h${(urutId += 1)}`, asli: f, foto: adalahFoto(f), urlAsli: adalahFoto(f) ? URL.createObjectURL(f) : "", cache: {}, quad: null, quadAwal: null, quadAI: false, ai: undefined, rot: 0, mode: "warna", meta: null, nama: "", namaSentuh: false, bagian: 1, dari: 1, dibaca: false });
const lepasUrl = (x) => { if (x.urlAsli) URL.revokeObjectURL(x.urlAsli); if (x.urlPotong) URL.revokeObjectURL(x.urlPotong); Object.values(x.cache).forEach((c) => c.url && URL.revokeObjectURL(c.url)); };
const unduhBlob = (blob, nama) => { const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = nama; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };

export default function DokumenScanModal({ files = [], onSave, kirimSatu, onClose, headers, konteks, tersimpan = [] }) {
  const cad = { nopol: (konteks && konteks.nopol) || "", tanggal: hariIni() };      // cadangan nama berkas: nopol dari pesanan, tanggal hari ini
  const [item, setItem] = useState(() => files.map(itemBaru));
  const [unit, setUnit] = useState([]);                 // foto unit untuk lampiran
  const [langkah, setLangkah] = useState(2);            // 2 = potong & bersihkan, 3 = simpan (1 = belum ada foto)
  const [aktif, setAktif] = useState(0);
  const [sesudah, setSesudah] = useState(true);         // pratinjau di HP: Sebelum / Sesudah
  const [edit, setEdit] = useState(false);
  const [rev, setRev] = useState(0);                    // naik tiap ada yang perlu dipindai ulang
  const [baru, setBaru] = useState(0);                  // naik tiap ada foto baru yang perlu dibaca
  const [membaca, setMembaca] = useState(files.length > 0);
  const [bukaPdf, setBukaPdf] = useState(false);
  const [fmt, setFmt] = useState("pdf");
  const [gabung, setGabung] = useState(true);
  const [namaGab, setNamaGab] = useState(null);         // nama PDF gabungan yang diketik sendiri (null = otomatis)
  const [sibuk, setSibuk] = useState("");
  const [err, setErr] = useState(""), [info, setInfo] = useState("");
  const [hasilKirim, setHasilKirim] = useState(null);
  const itemRef = useRef(item); itemRef.current = item;
  const unitRef = useRef(unit); unitRef.current = unit;
  const terkirim = useRef(new Map());                   // berkas yang sudah masuk; kalau koneksi putus lalu diulang, tidak dikirim dua kali
  const namaAda = useRef(tersimpan.map((a) => String((a && a.filename) || "")).filter(Boolean));   // nama yang sudah ada di pesanan: yang baru diberi -2, -3
  const pernahFoto = useRef(new Set()), kunciFoto = (f) => `${f.name}|${f.size}|${f.lastModified}`;      // dipilih ulang setelah dibuang = berarti dokumen, tidak dipindah lagi
  const kamera = useRef(null), galeri = useRef(null), ganti = useRef(null), fotoIn = useRef(null), isiRef = useRef(null);

  // Nama otomatis (tanpa ekstensi). Yang diketik sendiri tidak disentuh. Kembar diberi -2, -3.
  const namaDefault = (x) => (!x.foto && !x.meta ? (namaAman(dasarNama(x.asli)) || namaBerkas(null, cad)) : namaBerkas(x.meta, cad));
  const beriNama = (list) => {
    const uniq = unikkan(list.map((x) => (x.namaSentuh ? namaAman(x.nama) || namaDefault(x) : namaDefault(x))), list.map((x) => (x.foto ? ".pdf" : ekstensiAsli(x.asli))));
    return list.map((x, i) => (x.namaSentuh ? x : { ...x, nama: uniq[i] }));
  };
  const ubah = (id, p) => setItem((a) => a.map((x) => (x.id === id ? { ...x, ...(typeof p === "function" ? p(x) : p) } : x)));

  const tambahFoto = async (fl) => {
    if (!fl.length) return;
    setErr(""); setInfo("");
    let daftar = fl;
    if (fl.some(adalahPdf)) {
      setBukaPdf(true);
      try {
        const r = await perluasPdf(fl); daftar = r.files;
        const t = [...r.gagal.map((n) => `${n}: tidak bisa dibaca per halaman, disimpan apa adanya.`), ...r.terpotong.map((x) => `${x.nama}: ${x.total} halaman, yang dipindai ${x.diambil} halaman pertama.`)];
        if (t.length) setInfo(t.join("\n"));
      } catch (e) { setErr("PDF gagal dibuka. Coba berkas lain."); daftar = []; }
      setBukaPdf(false);
    }
    if (!daftar.length) return;
    setAktif(itemRef.current.length); setSesudah(true); setLangkah(2); setMembaca(true);
    setItem((a) => beriNama([...a, ...daftar.map(itemBaru)])); setBaru((n) => n + 1);
  };
  const gantiFoto = (f) => {      // Ulangi: foto halaman ini diganti, halaman lain tidak berubah
    const x = itemRef.current[aktif]; if (!f || !x) return;
    lepasUrl(x); setErr(""); setSesudah(true); setMembaca(true);
    setItem((a) => beriNama(a.map((y) => (y.id === x.id ? itemBaru(f) : y)))); setBaru((n) => n + 1);
  };
  const hapus = () => { const x = item[aktif]; lepasUrl(x); setItem((a) => a.filter((y) => y.id !== x.id)); setAktif((n) => Math.max(0, Math.min(n, item.length - 2))); };

  const tambahUnit = async (fl) => {
    setErr(""); const ok = [], tolak = [];
    for (const f of fl) { try { const b = await createImageBitmap(f); if (b.close) b.close(); ok.push(fotoBaru(f)); } catch (e) { tolak.push(f.name); } }
    if (tolak.length) setErr(`${tolak.join(", ")} tidak bisa dibuka. Pakai foto JPG atau PNG.`);
    if (ok.length) { setUnit((a) => [...a, ...ok]); if (!itemRef.current.length) setLangkah(3); }
  };
  const buangUnit = (y) => { URL.revokeObjectURL(y.url); setUnit((a) => a.filter((z) => z.id !== y.id)); };
  const jadikanUnit = () => {      // halaman yang ternyata foto unit: pindah ke lembar foto, tidak dipindai
    const x = item[aktif]; if (!x) return;
    setUnit((a) => [...a, fotoBaru(x.asli)]); if (item.length === 1) setLangkah(3); hapus();
  };

  // Baca isi dokumen: jumlah lembar di foto + jenis/no./nopol/tanggal. Satu foto berisi >= 2 lembar dipecah bila AI yakin; kalau ragu tetap 1 halaman.
  useEffect(() => {
    const antre = itemRef.current.filter((x) => !x.dibaca);
    if (!antre.length) return undefined;
    let live = true;
    (async () => {
      const hasil = new Map(await Promise.all(antre.map(async (x) => {
        let foto = x.foto;
        if (!foto && adalahHeic(x.asli) && typeof createImageBitmap === "function") { try { const b = await createImageBitmap(x.asli); if (b && b.close) b.close(); foto = true; } catch (e) { /* peramban tak bisa membuka HEIC: disimpan apa adanya, server yang mengonversi */ } }
        return [x.id, { foto, b: foto && headers ? await bacaDokumenAI(x.asli, headers) : null }];
      })));
      if (!live) return;
      // Foto mobil / orang: langsung ke Foto unit (dicetak kecil), tidak dipindai sebagai kertas
      const mobil = itemRef.current.filter((x) => { const h = hasil.get(x.id); return h && h.b && h.b.bukan && !pernahFoto.current.has(kunciFoto(x.asli)); });
      if (mobil.length) {
        mobil.forEach((x) => pernahFoto.current.add(kunciFoto(x.asli)));
        setUnit((a) => [...a, ...mobil.map((x) => fotoBaru(x.asli))]); mobil.forEach(lepasUrl); setAktif(0);
        setInfo(`${mobil.length} foto dikenali sebagai foto unit, jadi dicetak kecil. Kalau ada yang ternyata dokumen, buang di langkah Simpan lalu pilih lagi.`);
      }
      setItem((lama) => beriNama(lama.filter((x) => !mobil.some((m) => m.id === x.id)).flatMap((x) => {
        const h = hasil.get(x.id); if (!h) return [x];
        const urlAsli = h.foto && !x.urlAsli ? URL.createObjectURL(x.asli) : x.urlAsli, dasar = { ...x, foto: !!h.foto, urlAsli, dibaca: true };
        const pisah = pisahLembar(h.b);
        if (pisah) return pisah.map((l, k) => ({ ...dasar, id: k ? `${x.id}-${k}` : x.id, urlAsli: k === 0 ? urlAsli : URL.createObjectURL(x.asli), quad: l.sudut, quadAwal: l.sudut, quadAI: true, bagian: k + 1, dari: pisah.length, meta: metaDari(l) }));
        const l = h.b && h.b.lembar && h.b.lembar[0];
        return [{ ...dasar, meta: l ? metaDari(l) : null }];
      })));
      setMembaca(false); setRev((n) => n + 1);
    })();
    return () => { live = false; };
  }, [baru]);   // eslint-disable-line

  // Pratinjau "Sebelum" per lembar hasil pisah: potongan foto asli di sekitar lembar itu.
  useEffect(() => {
    let live = true;
    (async () => {
      for (const it of itemRef.current) {
        if (!live) return;
        if (it.dari > 1 && it.quad && !it.urlPotong) { const u = await potongPratinjau(it.asli, it.quad); if (!live) { if (u) URL.revokeObjectURL(u); return; } if (u) ubah(it.id, { urlPotong: u }); }
      }
    })();
    return () => { live = false; };
  }, [rev]);   // eslint-disable-line

  // Pindai berurutan (hemat memori HP). Hasil disimpan per mode, jadi ganti filter bolak-balik tidak mengulang. Halaman yang sedang dilihat didahulukan.
  useEffect(() => {
    let live = true;
    const perlu = (x) => x.dibaca && x.foto && x.mode !== "asli" && !x.cache[x.mode];
    (async () => {
      for (;;) {
        const semua = itemRef.current, it = (semua[aktif] && perlu(semua[aktif]) && semua[aktif]) || semua.find(perlu);
        if (!live || !it) return;
        const mode = it.mode;
        // Tepi kertas: sudut manual > AI (sekali per foto) > deteksi lokal
        let q = it.quad, dariAI = !!it.quadAI;
        if (!q && headers) {
          let ai = it.ai;
          if (ai === undefined) { ai = await sudutKertasAI(it.asli, headers); if (!live) return; ubah(it.id, { ai }); }
          if (ai) { q = ai; dariAI = true; }
        }
        const dasar = await scanDokumen(it.asli, { mode, sudut: q, bersihTepi: dariAI });
        if (!live) return;
        const kini = itemRef.current.find((x) => x.id === it.id);
        if (!kini) continue;
        const ok = dasar && dasar !== it.asli, putar = ok && kini.rot ? await ubahGambar(dasar, { putar: kini.rot }) : dasar;
        if (!live) return;
        const c = ok && putar ? { dasar, file: putar, url: URL.createObjectURL(putar) } : { gagal: true };
        itemRef.current = itemRef.current.map((x) => (x.id === it.id ? { ...x, cache: { ...x.cache, [mode]: c } } : x));
        ubah(it.id, (x) => ({ cache: { ...x.cache, [mode]: c } }));
        // Lembar hasil pisah: baca ulang dari potongannya sendiri supaya jenis/no./nopol sesuai isi halaman itu.
        if (c.file && headers && it.dari > 1 && !it.bacaUlang) {
          const b2 = await bacaDokumenAI(c.file, headers);
          if (!live) return;
          const l = b2 && b2.lembar && b2.lembar[0], terbaca = l && (l.jenis || l.no_dok || l.nopol || l.tanggal);
          setItem((a) => beriNama(a.map((x) => (x.id === it.id ? { ...x, bacaUlang: true, ...(terbaca ? { meta: metaDari(l) } : {}) } : x))));
        }
      }
    })();
    return () => { live = false; };
  }, [rev]);   // eslint-disable-line
  useEffect(() => () => { itemRef.current.forEach(lepasUrl); unitRef.current.forEach((y) => URL.revokeObjectURL(y.url)); }, []);
  useEffect(() => { if (isiRef.current) isiRef.current.scrollTop = 0; }, [langkah, hasilKirim]);
  const isiAda = (item.length > 0 || unit.length > 0) && !hasilKirim;
  const tutup = () => { if (sibuk) return; if (isiAda && !window.confirm("Hasil scan belum disimpan. Tutup dan buang?")) return; onClose(); };
  useEffect(() => { const k = (e) => { if (e.key === "Escape" && !edit) tutup(); }; window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); });

  const x = item[aktif] || item[0], c = x && x.cache[x.mode];
  const pakaiMode = (m) => { ubah(x.id, { mode: m }); setSesudah(true); setRev((n) => n + 1); };
  const samakan = () => { setItem((a) => a.map((y) => ({ ...y, mode: x.mode }))); setRev((n) => n + 1); };
  const pindaiUlang = (p) => { Object.values(x.cache).forEach((k) => k.url && URL.revokeObjectURL(k.url)); ubah(x.id, (y) => ({ ...p, cache: {}, mode: y.mode === "asli" ? "warna" : y.mode })); setSesudah(true); setRev((n) => n + 1); };
  const autoCrop = () => pindaiUlang({ quad: x.quadAwal, quadAI: !!x.quadAwal, ai: x.ai || undefined });
  const putar = async () => {
    const rot = (x.rot + 1) % 4, cache = {};
    setSibuk("putar");
    for (const [m, k] of Object.entries(x.cache)) { if (!k.dasar) { cache[m] = k; continue; } const f = rot ? await ubahGambar(k.dasar, { putar: rot }) : k.dasar; if (f) { cache[m] = { dasar: k.dasar, file: f, url: URL.createObjectURL(f) }; URL.revokeObjectURL(k.url); } }
    ubah(x.id, { rot, cache }); setSesudah(true); setSibuk("");
  };

  const pindai = (y) => y.foto && y.mode !== "asli" && !(y.cache[y.mode] && y.cache[y.mode].gagal);      // dikeluarkan sebagai hasil scan
  const siap = (y) => y.dibaca && (!pindai(y) || !!y.cache[y.mode]);
  const semuaSiap = item.length + unit.length > 0 && !membaca && !bukaPdf && item.every(siap);
  // Isi PDF gabungan: hasil scan satu halaman penuh; "Foto Asli" ikut lembar foto kecil kecuali dipilih penuh. Foto yang sama cukup sekali. Berkas yang bukan foto tetap terpisah.
  const ikut = item.filter((y, i) => pindai(y) || (y.foto && item.findIndex((z) => z.asli === y.asli && !pindai(z)) === i));
  const mini = (y) => y.mode === "asli" && !y.penuh, kecil = ikut.filter(mini), gab = ikut.filter((y) => !mini(y)), nFoto = unit.length + kecil.length, rute = namaLampiran(konteks || {});
  const gabungOn = fmt === "pdf" && gabung && (gab.length > 1 || nFoto > 0 || (gab.length === 1 && !!rute && !gab[0].namaSentuh));   // satu PDF bernama nopol + rute
  const judulFoto = konteks && rute ? `Foto unit ${konteks.nopol}, ${konteks.asal} - ${konteks.tujuan}` : `Foto unit ${cad.nopol}`.trim();
  const namaGabAuto = () => rute || (gab[0] && gab[0].namaSentuh ? `${namaAman(gab[0].nama)}-${gab.length}hal` : namaGabungan(gab.map((y) => y.meta), cad));
  const halamanPdf = async (y) => { if (pindai(y)) return y.cache[y.mode].file; const p = y.rot ? await ubahGambar(y.asli, { putar: y.rot }) : null; return downscaleJpeg(await loadBitmap(p || y.asli), 2200, 0.88); };
  // Susun berkas keluaran dengan nama final. Foto asli yang sama (dipecah jadi beberapa lembar) hanya disimpan sekali.
  const susun = async () => {
    const entri = [], asliSudah = new Set();
    const foto = []; if (gabungOn) for (const y of kecil) foto.push((y.rot && await ubahGambar(y.asli, { putar: y.rot })) || y.asli);
    foto.push(...unit.map((y) => y.file));
    const lembar = foto.length ? await buatLembarFoto(foto, judulFoto) : [];
    if (gabungOn) {
      const hal = []; for (const y of gab) hal.push(await halamanPdf(y));
      entri.push({ nama: namaAman(namaGab) || namaGabAuto(), ext: ".pdf", data: await buatPdfA4([...hal, ...lembar]), tipe: "application/pdf" });
    }
    for (const y of item) {
      if (gabungOn && y.foto) continue;      // sudah masuk PDF gabungan
      if (pindai(y)) {
        const f = y.cache[y.mode].file, nama = namaAman(y.nama) || namaDefault(y);
        if (fmt === "pdf") entri.push({ nama, ext: ".pdf", data: await buatPdfA4([f]), tipe: "application/pdf" });
        else if (fmt === "png") { const p = await ubahGambar(f, { tipe: "image/png" }); if (!p) throw new Error("PNG gagal dibuat, coba JPG"); entri.push({ nama, ext: ".png", data: p, tipe: "image/png" }); }
        else entri.push({ nama, ext: ".jpg", data: f, tipe: "image/jpeg" });
      } else if (!asliSudah.has(y.asli)) {
        asliSudah.add(y.asli);
        const kembar = item.filter((z) => z.asli === y.asli && !pindai(z)), nama = kembar.length > 1 ? namaGabungan(kembar.map((z) => z.meta), cad) : namaAman(y.nama) || namaDefault(y);
        const p = y.foto && y.rot ? await ubahGambar(y.asli, { putar: y.rot }) : null;
        entri.push(p ? { nama, ext: ".jpg", data: p, tipe: "image/jpeg" } : { nama, ext: ekstensiAsli(y.asli), data: y.asli, tipe: y.asli.type || "application/octet-stream" });
      }
    }
    if (lembar.length && !gabungOn) {
      const nm = `FOTO_${rute || cad.nopol || cad.tanggal}`;
      if (fmt === "pdf") entri.push({ nama: nm, ext: ".pdf", data: await buatPdfA4(lembar), tipe: "application/pdf" }); else lembar.forEach((b) => entri.push({ nama: nm, ext: ".jpg", data: b, tipe: "image/jpeg" }));
    }
    const ada = namaAda.current.map((n) => [n.replace(/\.[^.]+$/, ""), (/\.[^.]+$/.exec(n) || [""])[0]]);
    const uniq = unikkan([...ada.map((a) => a[0]), ...entri.map((e) => e.nama)], [...ada.map((a) => a[1]), ...entri.map((e) => e.ext)]).slice(ada.length);
    return entri.map((e, k) => new File([e.data], uniq[k] + e.ext, { type: e.tipe }));
  };
  const jalan = async (apa, fn) => { setSibuk(apa); setErr(""); try { await fn(); } catch (e) { setErr(e && e.message ? e.message : "Terjadi kesalahan. Coba lagi."); } setSibuk(""); };
  const simpan = () => jalan("simpan", async () => {
    const fs = await susun();
    if (!kirimSatu) { onSave(fs); return; }
    const jadi = [];
    for (const f of fs) {
      const k = `${f.name}|${f.size}`;
      try { if (!terkirim.current.has(k)) terkirim.current.set(k, await kirimSatu(f)); }
      catch (e) { throw new Error(`${jadi.length} dari ${fs.length} berkas tersimpan. ${f.name} gagal dikirim: ${(e && e.response && e.response.data && e.response.data.detail) || "cek koneksi"}. Tekan Simpan lagi, yang sudah masuk tidak akan dobel.`); }
      jadi.push({ file: f, ...terkirim.current.get(k) });
    }
    setHasilKirim(jadi);
  });
  const unduh = () => jalan("unduh", async () => { for (const f of await susun()) { unduhBlob(f, f.name); await new Promise((r) => setTimeout(r, 350)); } });
  const bisaBagi = (fs) => { try { return !!(navigator.canShare && navigator.canShare({ files: fs })); } catch (e) { return false; } };
  const bagikan = async (fs) => { try { await navigator.share({ files: fs }); } catch (e) { /* dibatalkan pengguna */ } };
  const lagi = () => { namaAda.current.push(...(hasilKirim || []).map((h) => h.file.name)); itemRef.current.forEach(lepasUrl); unit.forEach((y) => URL.revokeObjectURL(y.url)); setUnit([]); terkirim.current = new Map(); setItem([]); setHasilKirim(null); setAktif(0); setLangkah(2); setNamaGab(null); setErr(""); setInfo(""); };
  const ubahJenis = (id, v) => setItem((a) => beriNama(a.map((y) => (y.id === id ? { ...y, meta: { no_dok: null, nopol: null, tanggal: null, ...(y.meta || {}), jenis: v || null } } : y))));
  const rapikanNama = (id) => setItem((a) => beriNama(a.map((y) => { if (y.id !== id) return y; const n = namaAman(y.nama); return n ? { ...y, nama: n, namaSentuh: true } : { ...y, namaSentuh: false }; })));   // kosong = kembali otomatis

  const kini = hasilKirim ? 4 : !item.length ? (unit.length ? 3 : 1) : langkah;
  const proses = x && (!x.dibaca || (x.foto && x.mode !== "asli" && !c));
  const ambil = (ref, fn) => (e) => { const fl = Array.from(e.target.files || []); e.target.value = ""; fn(fl); };
  const simpanan = tersimpan.filter((a) => a && a.url);

  return createPortal((
    <div className="sc" role="dialog" aria-modal="true" aria-label="Scan Berkas" onClick={(e) => e.stopPropagation()} data-testid="scan-modal">
      <input ref={kamera} type="file" accept="image/*" capture="environment" hidden onChange={ambil(kamera, tambahFoto)} data-testid="scan-in-kamera" />
      <input ref={galeri} type="file" accept="image/*,application/pdf" multiple hidden onChange={ambil(galeri, tambahFoto)} data-testid="scan-in-galeri" />
      <input ref={ganti} type="file" accept="image/*" hidden onChange={ambil(ganti, (fl) => gantiFoto(fl[0]))} data-testid="scan-in-ulangi" />
      <input ref={fotoIn} type="file" accept="image/*" multiple hidden onChange={ambil(fotoIn, tambahUnit)} data-testid="scan-in-foto" />
      <div className="sc-atas"><div className="sc-w">
        <div className="sc-hd"><b>Scan Berkas</b><button type="button" className="sc-b ik" onClick={tutup} aria-label="Tutup" data-testid="scan-tutup"><X {...IK} /></button></div>
        <ol className="sc-lk">{["Ambil foto", "Potong dan bersihkan", "Simpan"].map((t, i) => <li key={t} className={kini === i + 1 ? "kini" : kini > i + 1 ? "beres" : ""} aria-current={kini === i + 1 ? "step" : undefined}>{i + 1}. {t}</li>)}</ol>
      </div></div>

      <div className="sc-isi" ref={isiRef}><div className="sc-w">
        {err && <div className="sc-er" role="alert" data-testid="scan-err"><AlertCircle {...IK} />{err}</div>}
        {info && <div className="sc-info"><Info {...IK} />{info}</div>}

        {kini === 1 && (<>
          <h2>Foto dokumennya</h2><p>Kertas dipotong dan dibersihkan otomatis. Stempel dan tanda tangan tetap berwarna.</p>
          {bukaPdf ? <div className="sc-kartu sc-tg"><i className="sc-put" />Membuka PDF…</div> : <div className="sc-pilih">
            <button type="button" className="sc-besar u" onClick={() => kamera.current.click()} data-testid="scan-kamera"><Camera size={28} strokeWidth={1.6} aria-hidden="true" /><b>Ambil Foto</b><small>Buka kamera HP</small></button>
            <button type="button" className="sc-besar" onClick={() => galeri.current.click()} data-testid="scan-galeri"><Images size={28} strokeWidth={1.6} aria-hidden="true" /><b>Pilih dari Galeri</b><small>Foto atau PDF, boleh beberapa</small></button>
            <button type="button" className="sc-besar" onClick={() => fotoIn.current.click()} data-testid="scan-foto-unit"><ImagePlus size={28} strokeWidth={1.6} aria-hidden="true" /><b>Foto unit</b><small>Dicetak kecil di setengah halaman, tanpa dipindai</small></button>
          </div>}
          <div className="sc-kartu"><h3>Supaya hasilnya tajam</h3><ul className="sc-tips"><li>Keempat sudut kertas terlihat di foto.</li><li>Alas berwarna gelap atau beda dari kertas.</li><li>Ambil dari atas, jangan terlalu miring.</li></ul></div>
          {simpanan.length > 0 && <div className="sc-kartu"><h3>Sudah tersimpan di pesanan ini</h3><ul className="sc-ls" data-testid="scan-tersimpan">{simpanan.slice().reverse().map((a, i) => <li key={i}><FileText {...IK} style={{ color: "#0b5cad", flex: "none" }} /><span>{a.filename || "Berkas"}{a.ts && <small>{String(a.ts).slice(0, 10).split("-").reverse().join("/")}</small>}</span><a className="sc-b" href={a.url} target="_blank" rel="noreferrer"><ExternalLink {...IK} />Buka</a></li>)}</ul></div>}
        </>)}

        {kini === 2 && x && (<div className="sc-kerja">
          <div className="sc-hal" aria-label="Halaman">
            {item.map((y, i) => { const k = y.cache[y.mode]; return <button key={y.id} type="button" aria-current={y.id === x.id} onClick={() => { setAktif(i); setSesudah(true); }} aria-label={`Halaman ${i + 1}`} data-testid={`scan-hal-${i}`}>{(k && k.url) || y.urlAsli ? <img src={(k && k.url) || y.urlAsli} alt="" /> : <FileText size={26} strokeWidth={1.5} />}{i + 1}</button>; })}
            <button type="button" onClick={() => galeri.current.click()} disabled={bukaPdf} data-testid="scan-tambah"><Plus size={24} strokeWidth={1.6} aria-hidden="true" />Tambah</button>
          </div>
          <div className="sc-lihat">
            <div className="sc-seg" role="group" aria-label="Bandingkan">{[[false, "Sebelum"], [true, "Sesudah"]].map(([v, t]) => <button key={t} type="button" aria-pressed={sesudah === v} onClick={() => setSesudah(v)} data-testid={`scan-${t.toLowerCase()}`}>{t}</button>)}</div>
            <div className="sc-gbr">
              <figure className={sesudah ? "" : "on"}><figcaption>Sebelum</figcaption><div className="k">{x.urlPotong || x.urlAsli ? <img src={x.urlPotong || x.urlAsli} alt="Foto sebelum dirapikan" data-testid="scan-img-asli" /> : <span className="sc-tg">Berkas ini disimpan apa adanya.</span>}</div></figure>
              <figure className={sesudah ? "on" : ""}><figcaption>Sesudah</figcaption><div className="k" aria-live="polite">
                {proses ? <span className="sc-tg" data-testid="scan-proses"><i className="sc-put" />{!x.dibaca ? "Membaca dokumen…" : "Memotong dan membersihkan…"}</span>
                  : !x.foto ? <span className="sc-tg">Berkas ini disimpan apa adanya.</span>
                    : c && c.gagal ? <span className="sc-tg">Foto ini tidak bisa dirapikan. Tekan Ulangi, atau simpan foto aslinya.</span>
                      : <img src={x.mode === "asli" ? x.urlAsli : c.url} alt="Hasil scan" style={x.mode === "asli" && x.rot ? { transform: `rotate(${x.rot * 90}deg)` } : undefined} data-testid="scan-img" />}
              </div></figure>
            </div>
          </div>
          <div className="sc-samping">
            {x.dari > 1 && <p className="sc-kecil" style={{ margin: "0 0 10px" }}>Lembar {x.bagian} dari {x.dari}, dipisah otomatis dari satu foto.</p>}
            {x.foto && <div className="sc-kartu" style={{ marginTop: 0 }}><h3>Filter</h3><div className="sc-flt" role="radiogroup" aria-label="Filter">{FILTER.map(([k, a, b]) => <button key={k} type="button" role="radio" aria-checked={x.mode === k} onClick={() => pakaiMode(k)} data-testid={`scan-mode-${k}`}>{a}<small>{b}</small></button>)}</div>
              {item.length > 1 && item.some((y) => y.mode !== x.mode) && <button type="button" className="sc-b" style={{ width: "100%", marginTop: 8 }} onClick={samakan} data-testid="scan-samakan">Pakai filter ini di semua halaman</button>}</div>}
            <div className="sc-kartu"><h3>Rapikan</h3><div className="sc-alat">
              <button type="button" className="sc-b" onClick={autoCrop} disabled={!x.foto || proses || !!sibuk} data-testid="scan-autocrop"><Crop {...IK} />Auto-Crop</button>
              <button type="button" className="sc-b" onClick={() => setEdit(true)} disabled={!x.foto || proses || !!sibuk} data-testid="scan-sudut"><Move {...IK} />Geser sudut</button>
              <button type="button" className="sc-b" onClick={putar} disabled={!x.foto || proses || !!sibuk} data-testid="scan-putar"><RotateCw {...IK} />Putar 90°</button>
              <button type="button" className="sc-b" onClick={() => ganti.current.click()} disabled={!!sibuk} data-testid="scan-ulangi"><RefreshCw {...IK} />Ulangi</button>
              {x.foto && x.dari === 1 && <button type="button" className="sc-b" onClick={() => jadikanUnit()} disabled={!!sibuk || proses} data-testid="scan-jadi-foto"><ImagePlus {...IK} />Jadikan foto</button>}
              {item.length > 1 && <button type="button" className="sc-b" onClick={() => hapus()} disabled={!!sibuk} data-testid="scan-hapus"><Trash2 {...IK} />Hapus</button>}
            </div></div>
          </div>
        </div>)}

        {kini === 3 && (<>
          <h2>Simpan hasil scan</h2><p>{[item.length && `${item.length} halaman`, unit.length && `${unit.length} foto unit`].filter(Boolean).join(" dan ")} siap{konteks && konteks.order_id ? ` untuk pesanan ${konteks.order_id}` : ""}.</p>
          <div className="sc-kartu"><h3>Foto unit{nFoto ? ` (${nFoto})` : ""}</h3>
            <p className="sc-kecil" style={{ margin: "0 0 10px" }}>Ikut di PDF yang sama, kecil-kecil di setengah atas halaman.</p>
            <div className="sc-unit" data-testid="scan-unit">{gabungOn && kecil.map((y) => <div key={y.id}><img src={y.urlAsli} alt="Foto Asli" style={y.rot ? { transform: `rotate(${y.rot * 90}deg)` } : undefined} /></div>)}{unit.map((y, i) => <div key={y.id}><img src={y.url} alt={`Foto unit ${i + 1}`} /><button type="button" className="sc-b ik" onClick={() => buangUnit(y)} disabled={!!sibuk} aria-label={`Buang foto ${i + 1}`}><X {...IK} /></button></div>)}
              <button type="button" className="sc-tambahf" onClick={() => fotoIn.current.click()} disabled={!!sibuk} data-testid="scan-foto-tambah"><ImagePlus {...IK} />Tambah foto</button></div></div>
          {ikut.length + unit.length > 0 && <div className="sc-kartu"><h3>Format</h3><div className="sc-flt sc-fmt" role="radiogroup" aria-label="Format">{FORMAT.map(([k, a]) => <button key={k} type="button" role="radio" aria-checked={fmt === k} onClick={() => setFmt(k)} data-testid={`scan-fmt-${k}`}>{a}</button>)}</div>
            {fmt === "pdf" && ikut.length > 0 && ikut.length + unit.length > 1 && <label className="sc-cek" style={{ marginTop: 8 }}><input type="checkbox" checked={gabung} onChange={(e) => setGabung(e.target.checked)} data-testid="scan-gabung" />Gabungkan semuanya jadi satu PDF</label>}
            {fmt === "png" && <p className="sc-kecil">PNG paling tajam, tapi ukurannya jauh lebih besar. Untuk WhatsApp, pakai JPG atau PDF.</p>}
            {gabungOn && <label style={{ marginTop: 8 }}>Nama berkas<input value={namaGab == null ? namaGabAuto() : namaGab} onChange={(e) => setNamaGab(e.target.value)} onBlur={() => setNamaGab((v) => (v != null && namaAman(v) ? namaAman(v) : null))} data-testid="scan-nama-gabungan" /></label>}</div>}
          {item.length > 0 && <div className="sc-kartu"><h3>{gabungOn ? "Isi halaman" : "Nama berkas"}</h3>
            {item.map((y, i) => { const r = ringkasMeta(y.meta); return (
              <div className="sc-frm" key={y.id} data-testid={`scan-item-${i}`}>
                {y.foto && <label>Halaman {i + 1}: jenis dokumen<select value={(y.meta && y.meta.jenis) || ""} onChange={(e) => ubahJenis(y.id, e.target.value)} data-testid={`scan-jenis-${i}`}><option value="">Belum diketahui</option>{Object.keys(NAMA_JENIS).map((k) => <option key={k} value={k}>{NAMA_JENIS[k]}</option>)}</select></label>}
                {!(gabungOn && y.foto) && <label>Nama berkas<input value={y.nama} onChange={(e) => ubah(y.id, { nama: e.target.value, namaSentuh: true })} onBlur={() => rapikanNama(y.id)} data-testid={`scan-nama-${i}`} /></label>}
                {r && <p className="sc-kecil" style={{ margin: 0 }}>Terbaca: {r}</p>}
                {gabungOn && !y.foto && <p className="sc-kecil" style={{ margin: 0 }}>Berkas ini tidak bisa digabung, jadi disimpan terpisah.</p>}
                {gabungOn && y.foto && y.mode === "asli" && <label className="sc-cek"><input type="checkbox" checked={!!y.penuh} onChange={(e) => ubah(y.id, { penuh: e.target.checked })} disabled={!!sibuk} data-testid={`scan-penuh-${i}`} />Cetak satu halaman penuh (bawaan: foto kecil)</label>}
              </div>); })}
          </div>}
        </>)}

        {kini === 4 && (<div className="sc-ok" data-testid="scan-selesai"><CheckCircle2 size={42} strokeWidth={1.5} aria-hidden="true" /><h2>Tersimpan di pesanan</h2><p>Bisa dibuka lagi dari Scan Berkas, bagian Berkas di pesanan, dan Histori Dokumen.</p>
          {hasilKirim.some((h) => h.histori === false) && <div className="sc-info" style={{ marginTop: 12 }}><Info {...IK} />Sebagian berkas belum tercatat di Histori Dokumen, tapi sudah terlampir di pesanan.</div>}
          <div className="sc-kartu"><ul className="sc-ls sc-jadi">{hasilKirim.map((h, i) => <li key={i}><Paperclip {...IK} style={{ color: "#0b5cad", flex: "none" }} /><span>{h.file.name}<small>{kb(h.file.size)}</small></span>
            {h.url && <a className="sc-b" href={h.url} target="_blank" rel="noreferrer"><ExternalLink {...IK} />Buka</a>}<button type="button" className="sc-b" onClick={() => unduhBlob(h.file, h.file.name)}><Download {...IK} />Unduh</button></li>)}</ul></div>
        </div>)}
      </div></div>

      {kini > 1 && <div className="sc-bawah"><div className="sc-w">
        {kini === 2 && <button type="button" className="sc-b u" onClick={() => { setErr(""); setLangkah(3); }} disabled={!semuaSiap || !!sibuk} data-testid="scan-lanjut">{semuaSiap ? <>Lanjut simpan<ArrowRight {...IK} /></> : "Memproses…"}</button>}
        {kini === 3 && (<>{item.length > 0 ? <button type="button" className="sc-b" onClick={() => setLangkah(2)} disabled={!!sibuk} data-testid="scan-kembali"><ArrowLeft {...IK} />Kembali</button> : <button type="button" className="sc-b" onClick={() => galeri.current.click()} disabled={!!sibuk || bukaPdf} data-testid="scan-tambah-berkas"><Plus {...IK} />Tambah berkas</button>}
          <button type="button" className="sc-b" onClick={unduh} disabled={!!sibuk || !semuaSiap} data-testid="scan-unduh"><Download {...IK} />{sibuk === "unduh" ? "Menyiapkan…" : "Unduh"}</button>
          <button type="button" className="sc-b u" onClick={simpan} disabled={!!sibuk || !semuaSiap} data-testid="scan-simpan"><Save {...IK} />{sibuk === "simpan" ? "Menyimpan…" : "Simpan ke Berkas"}</button></>)}
        {kini === 4 && (<>{bisaBagi(hasilKirim.map((h) => h.file)) && <button type="button" className="sc-b" onClick={() => bagikan(hasilKirim.map((h) => h.file))} data-testid="scan-bagikan"><Share2 {...IK} />Kirim ke WhatsApp</button>}
          <button type="button" className="sc-b" onClick={lagi} data-testid="scan-lagi"><Camera {...IK} />Scan lagi</button><button type="button" className="sc-b u" onClick={onClose} data-testid="scan-beres">Selesai</button></>)}
      </div></div>}

      {edit && x && <SudutEditor file={x.asli} url={x.urlAsli} awal={x.quad || x.ai || null} otomatis={x.quadAwal || x.ai || null} onTerapkan={(q) => { setEdit(false); pindaiUlang({ quad: q, quadAI: false }); }} onBatal={() => setEdit(false)} />}
    </div>
  ), document.body);
}
