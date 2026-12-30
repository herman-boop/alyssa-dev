/* Foto mobil dan STNK untuk Surat Pengantar Driver: pilih foto, langsung dipotong / diluruskan, diperiksa, lalu disimpan ke data driver.
   Tanpa AI pun jalan: mobil dipotong dari tengah, STNK memakai pendeteksi tepi di HP. */
import { useEffect, useRef, useState } from "react";
import axios from "axios";
import { cropJpeg, downscaleJpeg, loadBitmap, luruskanKartu } from "./dokumenScan";
import { deteksiSudutFoto, ubahGambar } from "./docScan";
import SudutEditor from "./SudutEditor";
import "./scan.css";

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;
const RASIO_MOBIL = 85.6 / 53.98;     // sama dengan kartu KTP / SIM, jadi pas memenuhi kartu di Surat Pengantar
const NAMA = { mobil: "Foto mobil", stnk: "Foto STNK", selfie: "Foto driver" };

/* Kotak mobil (pecahan 0..1) diberi sedikit ruang lalu dijadikan selebar kartu tanpa keluar dari foto. Mobil tidak pernah terpotong selama fotonya cukup. */
export function kotakMobil(box, W, H) {
  const [x, y, w, h] = box || [0, 0, 1, 1], p = box ? 0.03 : 0;
  let bw = Math.min(W, (w + 2 * p) * W), bh = Math.min(H, (h + 2 * p) * H); const cx = (x + w / 2) * W, cy = (y + h / 2) * H;
  if (box) { if (bw / bh < RASIO_MOBIL) bw = Math.min(W, bh * RASIO_MOBIL); else bh = Math.min(H, bw / RASIO_MOBIL); }
  else if (bw / bh > RASIO_MOBIL) bw = bh * RASIO_MOBIL; else bh = bw / RASIO_MOBIL;
  const kx = Math.min(W - bw, Math.max(0, cx - bw / 2)), ky = Math.min(H - bh, Math.max(0, cy - bh / 2));
  return [kx / W, ky / H, bw / W, bh / H];
}

export default function FotoKendaraan({ jenis, file, driverId, headers, onSimpan, onHasil, onBatal }) {
  const [asal] = useState(() => URL.createObjectURL(file)), [hasil, setHasil] = useState(null), [sibuk, setSibuk] = useState("Merapikan foto…");
  const [info, setInfo] = useState(""), [salah, setSalah] = useState(""), [atur, setAtur] = useState(false), [penuh, setPenuh] = useState(false);
  const bmp = useRef(null), dt = useRef({ quad: null, box: null, nopol: "" }), hidup = useRef(true);

  const pasang = async (blob) => { const im = await loadBitmap(blob); if (hidup.current) setHasil((a) => { if (a) URL.revokeObjectURL(a.url); return { blob, url: URL.createObjectURL(blob), w: im.width || im.naturalWidth, h: im.height || im.naturalHeight }; }); };
  const potong = async (semua) => {
    const b = bmp.current, W = b.width || b.naturalWidth, H = b.height || b.naturalHeight;
    if (semua) return cropJpeg(b, null, 1800, 0.92);
    if (jenis === "selfie") {                      // potret 4:5 dari tengah; pada foto tegak sedikit ke atas supaya kepala tidak terpotong
      const w = Math.min(W, H * 0.8), h = w / 0.8; return cropJpeg(b, [(W - w) / 2 / W, ((H - h) * 0.3) / H, w / W, h / H], 900, 0.92);
    }
    if (jenis === "mobil") return cropJpeg(b, kotakMobil(dt.current.box, W, H), 1800, 0.92);
    return (dt.current.quad && await luruskanKartu(b, dt.current.quad, 2200, 0.93, 0, true)) || cropJpeg(b, null, 2200, 0.93);
  };
  const kerja = async (pesan, fn) => { setSibuk(pesan); setSalah(""); try { await fn(); } catch (e) { if (hidup.current) setSalah(typeof e?.response?.data?.detail === "string" ? e.response.data.detail : e?.message || "Gagal memproses foto."); } finally { if (hidup.current) setSibuk(""); } };

  useEffect(() => {
    hidup.current = true;
    kerja("Merapikan foto…", async () => {
      bmp.current = await loadBitmap(file); let ai = null;
      if (jenis !== "selfie") try { const fd = new FormData(); fd.append("foto", await downscaleJpeg(bmp.current, 1600), "foto.jpg"); ai = (await axios.post(`${API}/admin/drivers/scan-kendaraan/${jenis}`, fd, { headers, timeout: 60000 })).data; } catch (e) { ai = null; }
      dt.current = { box: ai?.box || null, quad: ai?.sudut || null, nopol: ai?.nopol || "" };
      if (jenis === "stnk" && !dt.current.quad) { const r = await deteksiSudutFoto(file); if (r.otomatis) dt.current.quad = r.quad; }
      if (!hidup.current) return;
      if (ai && !ai.ada) setInfo(`${jenis === "mobil" ? "Mobil" : "STNK"} tidak terbaca di foto ini. Periksa apakah fotonya sudah benar.`);
      else if (jenis !== "selfie" && (jenis === "mobil" ? !dt.current.box : !dt.current.quad)) setInfo(jenis === "mobil" ? "Potongan diambil dari tengah foto. Kalau mobilnya terpotong, pilih Foto penuh." : "Tepi STNK tidak ditemukan. Tekan Atur sudut untuk memotongnya.");
      await pasang(await potong(false));
    });
    return () => { hidup.current = false; };
  }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => URL.revokeObjectURL(asal), [asal]);

  // onHasil: driver belum tersimpan (form Tambah / Edit), jadi fotonya diserahkan dulu dan diunggah saat form disimpan
  const simpan = () => kerja("Menyimpan…", async () => {
    if (onHasil) { onHasil(hasil.blob, dt.current.nopol); return; }
    const fd = new FormData(); fd.append("foto", hasil.blob, `${jenis}.jpg`);
    const r = await axios.post(`${API}/admin/drivers/${driverId}/foto/${jenis}`, fd, { headers });
    onSimpan({ [`foto_${jenis}`]: r.data.url }, dt.current.nopol);
  });

  return (
    <div className="sc sc-ed" role="dialog" aria-modal="true" aria-label={NAMA[jenis]} data-testid={`fk-${jenis}`} style={{ zIndex: 10050 }} onClick={(e) => e.stopPropagation()}>
      <div className="sc-atas"><div className="sc-w" style={{ padding: "12px 16px" }}><h2>{NAMA[jenis]}</h2><p>{sibuk || "Periksa hasilnya dulu."}</p></div></div>
      <div className="sc-ed-k" aria-busy={!!sibuk}>
        {hasil ? <img src={hasil.url} alt={`Hasil ${NAMA[jenis]}`} data-testid="fk-hasil" style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain", minHeight: 0, borderRadius: 6, opacity: sibuk ? 0.5 : 1 }} /> : <img src={asal} alt="Foto asli" style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain", minHeight: 0, opacity: 0.4 }} />}
      </div>
      {(info || salah) && <div className="sc-w" role="status" style={{ padding: "10px 16px", background: "#fff", color: salah ? "#b42318" : "#7a4b00", fontSize: 14 }} data-testid="fk-info">{salah || info}</div>}
      <div className="sc-bawah"><div className="sc-w" style={{ display: "flex" }}>
        <button type="button" className="sc-b" onClick={onBatal}>Batal</button>
        <button type="button" className="sc-b" disabled={!!sibuk || !hasil} onClick={() => kerja("Memutar…", async () => pasang(await ubahGambar(hasil.blob, { putar: 1 })))} data-testid="fk-putar">Putar</button>
        {jenis === "stnk" ? <button type="button" className="sc-b" disabled={!!sibuk || !hasil} onClick={() => setAtur(true)} data-testid="fk-sudut">Atur sudut</button>
          : <button type="button" className="sc-b" disabled={!!sibuk || !hasil} onClick={() => kerja("Merapikan foto…", async () => { await pasang(await potong(!penuh)); setPenuh(!penuh); setInfo(""); })} data-testid="fk-penuh">{penuh ? "Potong otomatis" : "Foto penuh"}</button>}
        <button type="button" className="sc-b u" disabled={!!sibuk || !hasil} onClick={simpan} data-testid="fk-simpan">{onHasil ? "Pakai foto ini" : "Simpan"}</button>
      </div></div>
      {atur && <SudutEditor file={file} url={asal} awal={dt.current.quad} otomatis={dt.current.quad} onBatal={() => setAtur(false)} onTerapkan={(q) => { setAtur(false); dt.current.quad = q; setInfo(""); kerja("Merapikan foto…", async () => pasang(await potong(false))); }} />}
    </div>
  );
}
