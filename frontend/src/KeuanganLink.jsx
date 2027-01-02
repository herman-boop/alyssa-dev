/* Halaman keuangan (/keuangan/{token}, tanpa login): dibuat untuk orang yang tidak mau pusing. Yang harus dikerjakan tampil paling atas,
   lalu dua tombol besar: Minta bayar dan Lapor saldo. Direktur menyetujui di Kas & Bank. */
import { useEffect, useMemo, useRef, useState } from "react";
import axios from "axios";
import { ArrowLeft, BookOpen, CalendarClock, Camera, CircleCheck, HandCoins, Landmark, Send } from "lucide-react";
import { downscaleJpeg, loadBitmap } from "./dokumenScan";
import { bacaHarga } from "./TagihanSupplier";
import { IsiSop } from "./SopKeuangan";
import "./tagihanSupplier.css";

const API = `${process.env.REACT_APP_BACKEND_URL || ""}/api`;
const ik = { size: 22, strokeWidth: 2, "aria-hidden": true };
const rp = (n) => "Rp\u00a0" + (Number(n) || 0).toLocaleString("id-ID");
const digit = (s) => String(s || "").replace(/\D/g, "").slice(0, 12), ribu = (s) => (digit(s) ? Number(digit(s)).toLocaleString("id-ID") : "");
const acak = () => (window.crypto && window.crypto.randomUUID ? window.crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);
const STATUS = { menunggu: ["Menunggu persetujuan", "menunggu"], disetujui: ["Disetujui", "diterima"], ditolak: ["Ditolak", "ditolak"], ditransfer: ["Sudah ditransfer", "diterima"], dibatalkan: ["Dibatalkan", "ditolak"] };
/* Foto HP besar dikecilkan supaya cepat terkirim; kalau gagal (mis. PDF), kirim aslinya. */
const kecilkan = async (f) => { if (!f || !/^image\//.test(f.type)) return f; try { return await downscaleJpeg(await loadBitmap(f), 1600, 0.82); } catch { return f; } };
const pesan = (e) => { const d = e.response && e.response.data && e.response.data.detail; return typeof d === "string" ? d : "Belum terkirim. Periksa sinyal lalu tekan lagi, tidak akan dobel."; };

function Foto({ f, set, teks, testid }) {
  return <label className="kl-foto"><Camera {...ik} />{f ? `Foto dipilih: ${f.name.slice(0, 24)}` : teks}<input type="file" accept="image/*,application/pdf" onChange={(e) => { set(e.target.files[0] || null); e.target.value = ""; }} data-testid={testid} /></label>;
}

/* Yang bukan biaya: dijelaskan supaya tidak bingung kenapa tidak muncul di Laba Rugi. */
const MASUK = { supplier: "Untuk bayar tagihan supplier. HPP-nya dari menu Supplier.", kasbon: "Dicatat sebagai kasbon, bukan biaya. Nanti dipotong gaji." };
/* Catatan siap pilih per jenis (atau per akun); mengetik sendiri tetap boleh. */
const CATATAN = {
  kasbon: ["Belanja rumah", "Liburan keluarga", "Sekolah anak", "Listrik dan air rumah", "Cicilan rumah", "Cicilan kendaraan", "PayLater", "Cicilan online", "Kesehatan", "Bantu orang tua", "Keperluan lain"],
  supplier: ["Uang muka", "Pelunasan", "Uang jalan driver", "Tiket kapal", "Towing / carrier", "BBM dan tol"],
  gaji: ["Gaji minggu ini", "Gaji bulan ini", "Bonus", "THR"],
  "Biaya Kantor": ["Internet dan pulsa", "ATK dan print", "Alat kantor", "Langganan aplikasi", "Servis alat"],
  "Jasa Profesional": ["Konsultan pajak", "Notaris"],
  "Biaya Bank & Pajak": ["Admin bank", "Bayar PPN", "Bayar PPh"],
};
const PERAN = { Direktur: "pemilik, yang menyetujui", Keuangan: "yang mentransfer" };
/* Berita transfer: seragam dan muat di kolom berita BCA (36 huruf), supaya mudah dicocokkan waktu rekon. */
export const berita = (x) => [x.jenis === "kasbon" ? `KASBON ${x.kepada}` : x.jenis === "supplier" ? `BAYAR ${x.kepada}` : x.kategori || x.jenis, x.keterangan].filter(Boolean).join(" ").toUpperCase().replace(/[^A-Z0-9 ]/g, " ").replace(/\s+/g, " ").trim().replace(/^(.{1,36})(?:\s.*)?$/, "$1").slice(0, 36);
const RUTIN = ["Angsuran Agya (ACC)", "KPR rumah 1", "KPR rumah 2", "Angsuran mobil", "Angsuran motor", "PayLater"];
const RUTIN_KOSONG = { id: "", nama: "", nominal: "", tgl: "", kepada: "Direktur" };
const tempo = (x) => (x.status ? "" : x.sisa_hari < 0 ? `, lewat ${-x.sisa_hari} hari` : x.sisa_hari === 0 ? ", hari ini" : x.sisa_hari <= 7 ? `, ${x.sisa_hari} hari lagi` : "");
const KOSONG = { jenis: "", kategori: "", kepada: "", nominal: "", keterangan: "", foto: null };

export default function KeuanganLink() {
  const token = useMemo(() => window.location.pathname.replace(/^\/keuangan\//, "").replace(/\/$/, ""), []), url = `${API}/keuangan-link/${encodeURIComponent(token)}`;
  const [d, setD] = useState(null), [mati, setMati] = useState(""), [layar, setLayar] = useState("awal"), [err, setErr] = useState(""), [sibuk, setSibuk] = useState(""), [beres, setBeres] = useState(null);
  const [f, setF] = useState(KOSONG), [bukti, setBukti] = useState({}), [salin, setSalin] = useState(""), [r, setR] = useState(RUTIN_KOSONG), [s, setS] = useState({ akun_id: "", saldo: "" });
  const key = useRef(acak());
  const muat = () => axios.get(url, { timeout: 20000 }).then((r) => { setD(r.data); setMati(""); }).catch((e) => setMati(e.response && e.response.status === 404 ? "Link ini tidak berlaku. Minta link baru ke Direktur." : "Belum tersambung. Periksa sinyal lalu coba lagi."));
  useEffect(() => { muat(); const v = () => { if (document.visibilityState === "visible") muat(); }; document.addEventListener("visibilitychange", v); return () => document.removeEventListener("visibilitychange", v); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const ke = (l) => { setErr(""); setLayar(l); window.scrollTo(0, 0); };
  const jalan = async (nama, fn) => { setErr(""); setSibuk(nama); try { await fn(); } catch (e) { setErr(pesan(e)); } setSibuk(""); };
  const selesai = (b) => { setBeres(b); ke("beres"); muat(); };
  const akunBiaya = (d && d.akun_biaya && d.akun_biaya[f.jenis]) || [];
  const lama = (d && d.catatan && d.catatan[f.kategori || f.jenis]) || [], bawaan = CATATAN[f.kategori] || CATATAN[f.jenis] || [];
  const catatan = [...lama, ...bawaan.filter((c) => !lama.some((l) => l.toLowerCase() === c.toLowerCase()))], ketik = f.keterangan.trim().toLowerCase();
  const cocok = ketik && !catatan.some((c) => c.toLowerCase() === ketik) ? catatan.filter((c) => c.toLowerCase().includes(ketik)) : catatan;
  const ajukan = () => {
    if (!f.jenis) { setErr("Pilih dulu untuk apa uangnya."); return; }
    if (akunBiaya.length && !f.kategori) { setErr(f.jenis === "gaji" ? "Pilih dulu gaji siapa." : "Pilih dulu masuk akun mana."); return; }
    if (!f.kepada.trim()) { setErr(f.jenis === "kasbon" ? "Pilih siapa yang mengambil." : "Nama penerima belum diisi."); return; }
    if (Number(digit(f.nominal)) < 1000) { setErr("Nominal belum benar. Tulis lengkap, contoh 350.000."); return; }
    jalan("ajukan", async () => {
      const fd = new FormData(); fd.append("key", key.current); ["jenis", "kategori", "kepada", "keterangan"].forEach((k) => fd.append(k, f[k])); fd.append("nominal", digit(f.nominal)); if (f.foto) fd.append("foto", await kecilkan(f.foto));
      const r = await axios.post(`${url}/ajukan`, fd, { timeout: 60000 }); key.current = acak();
      const wa = `Minta persetujuan bayar:\n${d.jenis[f.jenis]}${f.kategori ? ` (${f.kategori})` : ""}\nKe: ${f.kepada}\n${rp(digit(f.nominal))}${f.keterangan ? `\n${f.keterangan}` : ""}\n\nMohon disetujui di Kas & Bank.`;
      setF(KOSONG); selesai({ j: "Sudah terkirim", t: `Tunggu disetujui dulu. Jangan transfer sebelum disetujui.${r.data.foto_gagal ? " Fotonya gagal terkirim, kirim lewat WhatsApp." : ""}`, wa });
    });
  };
  const ajukanRutin = (x) => { if (!window.confirm(`Ajukan ${x.nama}, ${rp(x.nominal)}?`)) return; jalan(x.id, async () => { await axios.post(`${url}/rutin/${x.id}/ajukan`, {}, { timeout: 30000 }); selesai({ j: "Sudah terkirim", t: "Tunggu disetujui dulu. Jangan transfer sebelum disetujui.", wa: `Minta persetujuan bayar:\n${x.nama}\n${rp(x.nominal)}\n\nMohon disetujui di Kas & Bank.` }); }); };
  const simpanRutin = () => {
    if (!r.nama.trim()) { setErr("Nama angsuran belum diisi."); return; } if (Number(digit(r.nominal)) < 1000) { setErr("Nominal belum benar. Tulis lengkap, contoh 2.500.000."); return; } if (!(Number(r.tgl) >= 1 && Number(r.tgl) <= 31)) { setErr("Tanggal jatuh tempo harus 1 sampai 31."); return; }
    jalan("rutin", async () => { await axios.post(`${url}/rutin`, r, { timeout: 30000 }); setR(RUTIN_KOSONG); await muat(); ke("awal"); });
  };
  const hapusRutin = () => { if (!window.confirm(`Hapus tombol ${r.nama}? Yang sudah dibayar tetap tercatat.`)) return; jalan("rutin", async () => { await axios.delete(`${url}/rutin/${r.id}`, { timeout: 30000 }); setR(RUTIN_KOSONG); await muat(); ke("awal"); }); };
  const transfer = (x) => jalan(x.id, async () => {
    if (!bukti[x.id] && !window.confirm("Belum ada foto bukti transfer. Tetap tandai sudah ditransfer?")) return;
    const fd = new FormData(); if (bukti[x.id]) fd.append("bukti", await kecilkan(bukti[x.id]));
    const r = await axios.post(`${url}/transfer/${x.id}`, fd, { timeout: 60000 });
    selesai({ j: "Beres, sudah dicatat", t: `${x.kepada}, ${rp(x.nominal)}.${r.data.foto_gagal ? " Fotonya gagal terkirim, kirim lewat WhatsApp." : ""}` });
  });
  const lapor = () => {
    if (!s.akun_id) { setErr("Pilih rekeningnya dulu."); return; } if (s.saldo === "") { setErr("Saldo belum diisi."); return; }
    jalan("saldo", async () => { await axios.post(`${url}/saldo`, { akun_id: s.akun_id, saldo: s.saldo }, { timeout: 30000 }); setS({ akun_id: "", saldo: "" }); selesai({ j: "Saldo terkirim", t: "Terima kasih. Cukup sekali sehari." }); });
  };
  const Salah = err && <div className="er" role="alert" data-testid="kl-err">{err}</div>, Balik = <button type="button" onClick={() => ke("awal")} style={{ marginTop: 16 }} data-testid="kl-balik"><ArrowLeft {...ik} />Kembali</button>;

  if (!d) return <div className="ts kl"><main><div className="k ok" data-testid="kl-mati"><p>{mati || "Memuat…"}</p>{mati && <button type="button" onClick={muat}>Coba lagi</button>}</div></main></div>;
  return (
    <div className="ts kl"><header><div><p>PT Alyssa Auto Logistik</p><h1>Keuangan</h1></div></header><main>
      {layar === "awal" && <>
        {Salah}
        {d.transfer.length > 0 && <><h2>Silakan ditransfer ({d.transfer.length})</h2>{d.transfer.map((x) => (
          <section className="k kl-tf" key={x.id} data-testid="kl-transfer"><div className="kl-n">{rp(x.nominal)}</div><div>Ke <b>{x.kepada}</b></div><div>Dari rekening <b>{x.akun_nama}</b></div>{x.keterangan && <div className="m">{x.keterangan}</div>}{x.potong > 0 && <div className="m">Gaji {rp(x.gaji)}, sudah dipotong kasbon {rp(x.potong)}</div>}
            <div className="kl-br"><span>Berita transfer<b data-testid="kl-berita">{berita(x)}</b></span><button type="button" onClick={async () => { try { await navigator.clipboard.writeText(berita(x)); setSalin(x.id); } catch { window.prompt("Salin berita ini:", berita(x)); } }} data-testid="kl-salin-berita">{salin === x.id ? "Disalin" : "Salin"}</button></div>
            <Foto f={bukti[x.id]} set={(v) => setBukti((b) => ({ ...b, [x.id]: v }))} teks="Foto bukti transfer" testid={`kl-bukti-${x.id}`} />
            <button type="button" className="u" disabled={!!sibuk} onClick={() => transfer(x)} data-testid={`kl-sudah-${x.id}`}><CircleCheck {...ik} />{sibuk === x.id ? "Mengirim…" : "Sudah saya transfer"}</button></section>))}</>}
        <h2>Mau apa?</h2>
        <button type="button" className="kl-besar" onClick={() => ke("ajukan")} data-testid="kl-minta"><HandCoins size={34} strokeWidth={1.8} aria-hidden="true" /><span><b>Minta bayar</b>Ada yang harus dibayar</span></button>
        <button type="button" className="kl-besar" onClick={() => ke("saldo")} data-testid="kl-saldo"><Landmark size={34} strokeWidth={1.8} aria-hidden="true" /><span><b>Lapor saldo</b>{d.sudah_lapor.length ? "Hari ini sudah lapor" : "Sekali sehari"}</span></button>
        <button type="button" className="kl-besar" onClick={() => ke("sop")} data-testid="kl-sop"><BookOpen size={34} strokeWidth={1.8} aria-hidden="true" /><span><b>Aturan (SOP)</b>Baca kalau ragu</span></button>
        <h2>Angsuran rutin</h2>{(d.rutin || []).map((x) => <section className="k kl-rt" key={x.id} data-testid="kl-rutin"><div><b>{x.nama}</b><span className={!x.status && x.sisa_hari <= 3 ? "er2" : "m"}>Jatuh tempo tanggal {x.tgl}{tempo(x)}</span></div><strong>{rp(x.nominal)}</strong>
          {x.status ? <span className={`s-${STATUS[x.status][1]}`}>Bulan ini: {STATUS[x.status][0].toLowerCase()}</span> : <button type="button" className="u" disabled={!!sibuk} onClick={() => ajukanRutin(x)} data-testid={`kl-rutin-ajukan-${x.id}`}><Send {...ik} />{sibuk === x.id ? "Mengirim…" : "Ajukan bulan ini"}</button>}
          <button type="button" onClick={() => { setR({ ...x, nominal: String(x.nominal), tgl: String(x.tgl) }); ke("rutin"); }}>Ubah</button></section>)}
        <button type="button" className="kl-besar" onClick={() => { setR(RUTIN_KOSONG); ke("rutin"); }} data-testid="kl-rutin-baru"><CalendarClock size={34} strokeWidth={1.8} aria-hidden="true" /><span><b>Tambah angsuran</b>Isi sekali, tiap bulan satu tekan</span></button>
        {d.riwayat.length > 0 && <><h2>Yang sudah dikirim</h2><div className="k" style={{ marginTop: 0 }}>{d.riwayat.map((x) => <div className="rw" key={x.id}><div><span className={`s-${STATUS[x.status][1]}`}>{STATUS[x.status][0]}</span><span className="m">{x.kepada}{x.alasan ? `. Alasan: ${x.alasan}` : ""}</span></div><b>{rp(x.nominal)}</b></div>)}</div></>}
      </>}
      {layar === "ajukan" && <>{Balik}
        <h2>1. Untuk apa?</h2><div className="kl-pilih">{Object.entries(d.jenis).map(([k, l]) => <button type="button" key={k} className={f.jenis === k ? "on" : ""} aria-pressed={f.jenis === k} onClick={() => { setErr(""); setF({ ...f, jenis: k, kategori: "", keterangan: catatan.includes(f.keterangan) ? "" : f.keterangan, kepada: k === f.jenis ? f.kepada : "" }); }} data-testid={`kl-jenis-${k}`}>{l}</button>)}</div>
        {akunBiaya.length > 0 && <><h2>{f.jenis === "gaji" ? "Gaji siapa?" : "Masuk akun mana?"}</h2><div className="kl-pilih" data-testid="kl-akun-biaya">{akunBiaya.map(([k, l, orang]) => <button type="button" key={k} className={f.kategori === k ? "on" : ""} aria-pressed={f.kategori === k} onClick={() => { setErr(""); setF({ ...f, kategori: k, keterangan: catatan.includes(f.keterangan) ? "" : f.keterangan, kepada: orang || (akunBiaya.some((a) => a[2] === f.kepada) ? "" : f.kepada) }); }} data-testid={`kl-kat-${k}`}>{l}</button>)}</div></>}
        {f.jenis && (f.kategori || !akunBiaya.length) && <p className="bc" data-testid="kl-masuk">{MASUK[f.jenis] || `Tercatat di Laba Rugi dan Buku Besar: ${f.kategori}`}</p>}
        <h2>{f.jenis === "kasbon" ? "2. Siapa yang ambil?" : "2. Dibayar ke siapa?"}</h2>{f.jenis === "kasbon" ? <div className="kl-pilih">{d.orang.map((o) => <button type="button" key={o} className={f.kepada === o ? "on" : ""} aria-pressed={f.kepada === o} onClick={() => setF({ ...f, kepada: o })} data-testid={`kl-orang-${o}`}>{o}{PERAN[o] ? ` (${PERAN[o]})` : ""}</button>)}</div> : <input aria-label="Nama penerima" value={f.kepada} maxLength={100} placeholder="Nama orang atau toko" onChange={(e) => setF({ ...f, kepada: e.target.value })} data-testid="kl-kepada" />}
        <h2>3. Berapa?</h2><input aria-label="Nominal" className="kl-uang" inputMode="numeric" value={ribu(f.nominal)} placeholder="350.000" onChange={(e) => setF({ ...f, nominal: digit(e.target.value) })} data-testid="kl-nominal" />{digit(f.nominal) && <p className="bc">{bacaHarga(f.nominal)}</p>}
        <h2>4. Untuk keperluan apa?</h2>{cocok.length > 0 && <div className="kl-cat" role="group" aria-label="Pilihan catatan" data-testid="kl-catatan">{cocok.map((c) => <button type="button" key={c} className={f.keterangan === c ? "on" : ""} aria-pressed={f.keterangan === c} onClick={() => setF({ ...f, keterangan: f.keterangan === c ? "" : c })}>{c}</button>)}</div>}
        <input aria-label="Catatan" value={f.keterangan} maxLength={200} placeholder="Atau ketik, yang pernah dipakai muncul" onChange={(e) => setF({ ...f, keterangan: e.target.value })} data-testid="kl-ket" /><Foto f={f.foto} set={(v) => setF({ ...f, foto: v })} teks="Foto nota atau tagihan" testid="kl-foto" />
        {Salah}<button type="button" className="u" style={{ marginTop: 18 }} disabled={!!sibuk} onClick={ajukan} data-testid="kl-kirim"><Send {...ik} />{sibuk ? "Mengirim…" : "KIRIM"}</button></>}
      {layar === "rutin" && <>{Balik}
        <h2>1. Angsuran apa?</h2>{!r.id && <div className="kl-cat" role="group" aria-label="Pilihan angsuran">{RUTIN.filter((n) => !(d.rutin || []).some((x) => x.nama.toLowerCase() === n.toLowerCase())).map((n) => <button type="button" key={n} className={r.nama === n ? "on" : ""} aria-pressed={r.nama === n} onClick={() => { setErr(""); setR({ ...r, nama: n }); }}>{n}</button>)}</div>}
        <input aria-label="Nama angsuran" value={r.nama} maxLength={60} placeholder="Atau tulis sendiri, sebut leasingnya" onChange={(e) => setR({ ...r, nama: e.target.value })} data-testid="kl-r-nama" />
        <h2>2. Berapa sebulan?</h2><input aria-label="Nominal angsuran" className="kl-uang" inputMode="numeric" value={ribu(r.nominal)} placeholder="2.500.000" onChange={(e) => setR({ ...r, nominal: digit(e.target.value) })} data-testid="kl-r-nominal" />{digit(r.nominal) && <p className="bc">{bacaHarga(r.nominal)}</p>}
        <h2>3. Jatuh tempo tanggal berapa?</h2><input aria-label="Tanggal jatuh tempo" inputMode="numeric" value={r.tgl} placeholder="1 sampai 31" onChange={(e) => setR({ ...r, tgl: digit(e.target.value).slice(0, 2) })} data-testid="kl-r-tgl" />
        <h2>4. Atas nama siapa?</h2><div className="kl-pilih">{d.orang.map((o) => <button type="button" key={o} className={r.kepada === o ? "on" : ""} aria-pressed={r.kepada === o} onClick={() => setR({ ...r, kepada: o })}>{o}{o === "Direktur" ? " (kebutuhan keluarga)" : " (keperluan sendiri)"}</button>)}</div><p className="bc">{MASUK.kasbon}</p>
        {Salah}<button type="button" className="u" style={{ marginTop: 18 }} disabled={!!sibuk} onClick={simpanRutin} data-testid="kl-r-simpan"><CircleCheck {...ik} />{sibuk ? "Menyimpan…" : "SIMPAN"}</button>{r.id && <button type="button" style={{ marginTop: 10 }} disabled={!!sibuk} onClick={hapusRutin}>Hapus tombol ini</button>}</>}
      {layar === "saldo" && <>{Balik}
        <h2>1. Rekening mana?</h2><div className="kl-pilih">{d.akun.map((a) => <button type="button" key={a.id} className={s.akun_id === a.id ? "on" : ""} aria-pressed={s.akun_id === a.id} onClick={() => setS({ ...s, akun_id: a.id })} data-testid={`kl-akun-${a.id}`}>{a.nama}{d.sudah_lapor.includes(a.id) ? " (sudah)" : ""}</button>)}</div>
        <h2>2. Saldo di m-banking sekarang</h2><input aria-label="Saldo" className="kl-uang" inputMode="numeric" value={s.saldo === "" ? "" : Number(s.saldo).toLocaleString("id-ID")} placeholder="0" onChange={(e) => setS({ ...s, saldo: digit(e.target.value) })} data-testid="kl-isi-saldo" />{digit(s.saldo) && <p className="bc">{bacaHarga(s.saldo)}</p>}
        {Salah}<button type="button" className="u" style={{ marginTop: 18 }} disabled={!!sibuk} onClick={lapor} data-testid="kl-kirim-saldo"><Send {...ik} />{sibuk ? "Mengirim…" : "KIRIM"}</button></>}
      {layar === "sop" && <>{Balik}<div className="k"><IsiSop angka={d.sop} /></div></>}
      {layar === "beres" && beres && <div className="k ok" data-testid="kl-beres"><CircleCheck size={60} color="#146C43" aria-hidden="true" /><h1>{beres.j}</h1><p style={{ margin: 0 }}>{beres.t}</p>{beres.wa && <button type="button" className="u" onClick={() => window.open(`https://wa.me/?text=${encodeURIComponent(beres.wa)}`, "_blank", "noopener")}><Send {...ik} />Kabari lewat WhatsApp</button>}<button type="button" onClick={() => ke("awal")} data-testid="kl-selesai">Selesai</button></div>}
    </main></div>);
}
