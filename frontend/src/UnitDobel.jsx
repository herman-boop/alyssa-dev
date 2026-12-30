/* Histori Dokumen > Unit dobel: unit yang sama tertagih di beberapa invoice pelanggan yang sama. Pilih yang dipertahankan, sisanya ke arsip
   (bisa dikembalikan). Pengaman sebenarnya ada di backend/unit_dobel.py; di sini hanya mengikuti `cakup` dan `pembayaran`. */
import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import axios from "axios";

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;
const rp = (n) => `Rp ${(Number(n) || 0).toLocaleString("id-ID")}`;
const tgl = (s) => { const d = new Date(/Z|[+-]\d\d:?\d\d$/.test(s || "") ? s : `${s}Z`); return isNaN(d) ? "-" : d.toLocaleDateString("id-ID", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Jakarta" }); };
const jarak = (a, b) => Math.round(Math.abs(new Date(a) - new Date(b)) / 864e5);
const JAUH = 14;   // hari: lebih dari ini tidak dicentang otomatis, bisa jadi pengiriman lain dengan mobil yang sama
const pesan = (e, cadangan) => { const d = e?.response?.data?.detail; return typeof d === "string" ? d : cadangan; };

function Kelompok({ g, sibuk, onArsip }) {
  const [simpan, setSimpan] = useState(g.saran), [ubah, setUbah] = useState({});
  const keep = g.items.find((i) => i.id === simpan) || g.items[0];
  const status = (i) => (i.pembayaran ? "Sudah ada pembayaran, terkunci" : !keep.cakup.includes(i.id) ? `Punya unit yang tidak ada di ${keep.no_dokumen}` : "");
  const pilih = (i) => i.id !== keep.id && !status(i) && (ubah[i.id] ?? jarak(i.created_at, keep.created_at) <= JAUH);
  const buang = g.items.filter(pilih);
  return (
    <section className="ud-grup" data-testid="ud-grup">
      <h4>{g.customer || "Tanpa nama"} <span>{g.items.length} invoice</span></h4>
      {g.items.map((i) => { const s = status(i), hari = jarak(i.created_at, keep.created_at), ini = i.id === keep.id; return (
        <div key={i.id} className={`ud-inv${ini ? " ini" : ""}`}>
          <label className="ud-simpan"><input type="radio" name={`ud-${g.key}`} checked={ini} onChange={() => { setSimpan(i.id); setUbah({}); }} data-testid={`ud-simpan-${i.no_dokumen}`} /><span>Pertahankan</span></label>
          <div className="ud-isi">
            <b>{i.no_dokumen || "Tanpa nomor"}</b>
            <span>{tgl(i.created_at)}, {i.baris} baris, {rp(i.subtotal)}{i.ppn ? ", PPN" : ""}{i.pph ? ", PPh 23" : ""}</span>
            <details><summary>Lihat unit</summary>{i.unit.join(", ")}</details>
            {!ini && s && <span className="ud-kunci">{s}</span>}
            {!ini && !s && hari > JAUH && <span className="ud-ingat">Beda {hari} hari. Pastikan bukan pengiriman lain dengan mobil yang sama.</span>}
          </div>
          {ini ? <span className="ud-tetap">Dipertahankan</span> : <label className={`ud-arsip${s ? " mati" : ""}`}><input type="checkbox" disabled={!!s} checked={pilih(i)} onChange={(e) => setUbah({ ...ubah, [i.id]: e.target.checked })} data-testid={`ud-arsip-${i.no_dokumen}`} /><span>Arsipkan</span></label>}
        </div>); })}
      <div className="ud-kaki"><button type="button" className="hd-btn hd-btn-main" disabled={!buang.length || sibuk} onClick={() => onArsip(keep, buang)} data-testid="ud-jalankan">{sibuk ? "Memproses…" : buang.length ? `Arsipkan ${buang.length} invoice` : "Belum ada yang dipilih"}</button></div>
    </section>
  );
}

export default function UnitDobel({ headers, onClose, onUbah }) {
  const [tab, setTab] = useState("dobel"), [grup, setGrup] = useState(null), [arsip, setArsip] = useState(null), [salah, setSalah] = useState(""), [info, setInfo] = useState(""), [sibuk, setSibuk] = useState(""), [cari, setCari] = useState("");
  const muat = useCallback(async () => {
    try {
      const [a, b] = await Promise.all([axios.get(`${API}/admin/doc-duplikat/unit`, { headers }), axios.get(`${API}/admin/doc-duplikat/arsip`, { headers })]);
      setGrup(a.data.groups); setArsip(b.data.items);
    } catch (e) { setSalah(pesan(e, "Gagal memuat. Periksa koneksi, lalu buka lagi.")); setGrup((x) => x || []); setArsip((x) => x || []); }
  }, [headers]);
  useEffect(() => { muat(); }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const f = (e) => { if (e.key === "Escape") onClose(); }; window.addEventListener("keydown", f); return () => window.removeEventListener("keydown", f); }, [onClose]);
  const kerja = async (kunci, fn, gagal) => { setSibuk(kunci); setSalah(""); setInfo(""); try { setInfo(await fn()); await muat(); onUbah(); } catch (e) { setSalah(pesan(e, gagal)); } finally { setSibuk(""); } };
  const arsipkan = (g) => (keep, buang) => {
    if (!window.confirm(`Pertahankan ${keep.no_dokumen}.\n\nArsipkan:\n${buang.map((b) => `- ${b.no_dokumen}, ${rp(b.subtotal)}`).join("\n")}\n\nPastikan yang dipertahankan adalah yang dikirim ke pelanggan. Arsip bisa dikembalikan.`)) return;
    kerja(g.key, async () => { const r = await axios.post(`${API}/admin/doc-duplikat/unit/arsipkan`, { keep_id: keep.id, ids: buang.map((b) => b.id) }, { headers }); return `${r.data.diarsipkan} invoice diarsipkan. ${r.data.dipertahankan} dipertahankan.`; }, "Gagal mengarsipkan. Coba lagi.");
  };
  const pulihkan = (d) => kerja(d.id, async () => { await axios.post(`${API}/admin/doc-duplikat/pulihkan`, { id: d.id }, { headers }); return `${d.no_dokumen || "Dokumen"} dikembalikan ke histori.`; }, "Gagal mengembalikan. Coba lagi.");
  const cocok = (x) => !cari.trim() || `${x.customer} ${x.no_dokumen || ""} ${(x.items || []).map((i) => `${i.no_dokumen} ${i.unit.join(" ")}`).join(" ")}`.toUpperCase().includes(cari.trim().toUpperCase());
  const daftar = ((tab === "dobel" ? grup : arsip) || []).filter(cocok);
  return createPortal((
    <div className="adm-vars hd-vars"><div className="adm-modal-bg" onClick={onClose}>
      <div className="ud" role="dialog" aria-modal="true" aria-labelledby="ud-j" onClick={(e) => e.stopPropagation()} data-testid="unit-dobel">
        <div className="ud-kepala"><div><h3 id="ud-j">Unit dobel</h3><p>Unit yang sama tertagih di beberapa invoice. Pilih yang dipertahankan, sisanya masuk arsip.</p></div><button type="button" className="hd-btn" onClick={onClose}>Tutup</button></div>
        <div className="ud-alat">
          <div className="hd-segmen" role="group" aria-label="Tampilan" style={{ margin: 0 }}>{[["dobel", `Dobel${grup ? ` (${grup.length})` : ""}`], ["arsip", `Arsip${arsip ? ` (${arsip.length})` : ""}`]].map(([k, l]) => <button key={k} type="button" className="hd-btn" aria-pressed={tab === k} onClick={() => setTab(k)} data-testid={`ud-tab-${k}`}>{l}</button>)}</div>
          <input type="search" value={cari} onChange={(e) => setCari(e.target.value)} placeholder="Cari pelanggan, nomor, atau nopol" aria-label="Cari" data-testid="ud-cari" />
        </div>
        <div aria-live="polite">{salah && <p className="ud-pesan salah" data-testid="ud-salah">{salah}</p>}{info && <p className="ud-pesan" data-testid="ud-info">{info}</p>}</div>
        <div className="ud-daftar">
          {grup === null ? <p className="ud-kosong">Memuat…</p> : !daftar.length ? <p className="ud-kosong">{cari.trim() ? "Tidak ada yang cocok." : tab === "dobel" ? "Tidak ada unit yang tertagih dobel." : "Arsip kosong."}</p>
            : tab === "dobel" ? daftar.map((g) => <Kelompok key={g.key} g={g} sibuk={sibuk === g.key} onArsip={arsipkan(g)} />)
              : daftar.map((d) => (
                <div key={d.id} className="ud-inv"><div className="ud-isi"><b>{d.no_dokumen || "Tanpa nomor"}</b><span>{d.customer || "-"}{d.baris ? `, ${d.baris} baris, ${rp(d.subtotal)}` : ""}</span><span>Diarsipkan {tgl(d.deleted_at)}{d.dipertahankan_no ? `, digantikan ${d.dipertahankan_no}` : d.alasan ? `, ${d.alasan}` : ""}</span></div>
                  <button type="button" className="hd-btn" disabled={!!sibuk} onClick={() => pulihkan(d)} data-testid={`ud-pulih-${d.no_dokumen}`}>{sibuk === d.id ? "Memproses…" : "Kembalikan"}</button></div>))}
        </div>
      </div>
    </div></div>
  ), document.body);
}
