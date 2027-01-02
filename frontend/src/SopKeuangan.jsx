/* SOP Keuangan di dalam aplikasi: satu sumber untuk admin (tombol di tab yang sesuai) dan untuk Link Keuangan.
   Angka yang disepakati (gaji, batas kasbon) diisi Direktur dan disimpan di server; kosong = tampil "belum ditentukan". */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import axios from "axios";
import { BookOpen, Pencil, Printer, X } from "lucide-react";
import "./sop.css";

const ik = { size: 18, strokeWidth: 1.9, "aria-hidden": true };
const ISIAN = [["gaji_direktur", "Gaji Direktur per minggu (Rp)"], ["gaji_keuangan", "Gaji Keuangan per minggu (Rp)"], ["batas_kasbon", "Batas kasbon per orang per bulan (Rp)"], ["kali_potong", "Kasbon dipotong paling lama (kali gaji)"]];
const rp = (n) => (n === undefined ? "sesuai kesepakatan" : n > 0 ? `Rp\u00a0${Number(n).toLocaleString("id-ID")}` : "belum ditentukan");
/* Tab admin -> bagian SOP yang dibuka lebih dulu */
export const SOP_TAB = { "kas-bank": "bayar", "buku-besar": "cek", biaya: "larangan", supplier: "urutan", dana: "rekening" };

/* Kejadian sehari-hari -> tempat mencatat. [kejadian, menu, tab admin, yang ditekan] */
export const ARAH = [
  ["Pelanggan bayar tagihan", "Histori Dokumen", "histori", "Cari invoicenya, tekan Terima Pembayaran"],
  ["Bayar supplier, driver, kapal", "Supplier", "supplier", "Tab Invoice, tekan Bayar"],
  ["Ada pembelian atau HPP baru", "Supplier", "supplier", "Buka suppliernya, tekan Pembelian Baru"],
  ["Beli alat kantor, internet, pulsa", "Link Keuangan", "kas-bank", "Minta bayar, pilih Biaya kantor. Otomatis masuk Biaya"],
  ["Bayar gaji", "Kas & Bank", "kas-bank", "Tekan Gaji dan kasbon, lalu Setujui"],
  ["Ambil uang untuk rumah atau pribadi", "Link Keuangan", "kas-bank", "Minta bayar, pilih Kasbon"],
  ["Bayar imbal investor, pindah BRI ke BCA", "Dana & Mutasi", "dana", "Bayar imbal, atau buat pengajuan pindah dana"],
  ["Lihat untung rugi dan semua akun", "Buku Besar", "buku-besar", "Cukup dilihat, terisi sendiri"],
];

const bagian = (s) => [
  ["peran", "Siapa mengerjakan apa", <dl><dt>Direktur</dt><dd>Memeriksa dan <b>menyetujui</b> setiap uang keluar.</dd><dt>Keuangan</dt><dd>Menyiapkan dan mentransfer <b>setelah disetujui</b>, menyimpan bukti, lapor saldo tiap hari.</dd><dt>Admin input</dt><dd>Memasukkan pesanan dan berkas. Tidak memegang akses rekening.</dd></dl>],
  ["rekening", "Rekening dan kegunaannya", <dl><dt>BRI PT</dt><dd>Dana investor dan cadangan. Keluar hanya lewat Dana & Mutasi dengan persetujuan Direktur.</dd><dt>BCA PT</dt><dd>Uang jalan: pelanggan masuk; supplier, driver, kapal, biaya kantor, dan gaji keluar.</dd><dt>Rekening pribadi</dt><dd>Kebutuhan pribadi dan rumah. Tidak menerima pembayaran pelanggan.</dd></dl>],
  ["bayar", "Cara membayar", <><ol><li>Keuangan membuka Link Keuangan, tekan <b>Minta bayar</b>.</li><li>Direktur memeriksa dan menekan <b>Setujui</b> di Kas & Bank.</li><li>Keuangan transfer, memotret bukti, lalu tekan <b>Sudah saya transfer</b>.</li><li>Untuk supplier, pelunasannya dicatat di menu Supplier, tab Invoice.</li></ol><p><b>Tidak ada persetujuan, tidak ada transfer.</b> Berlaku juga untuk permintaan mendadak.</p></>],
  ["urutan", "Urutan pembayaran", <><p>Kalau uang terbatas, bayar sesuai urutan ini:</p><ol><li>Supplier, driver, dan kapal yang jatuh tempo</li><li>Imbal hasil dan pinjaman investor yang jatuh tempo</li><li>Gaji dan honor</li><li>Pajak dan kewajiban lain sesuai jatuh temponya</li><li>Biaya kantor</li><li>Bonus, hanya kalau uang bebas masih positif</li></ol></>],
  ["gaji", "Gaji", <><dl><dt>Direktur</dt><dd>{rp(s.gaji_direktur)} per minggu, tiap Jumat</dd><dt>Keuangan</dt><dd>{rp(s.gaji_keuangan)} per minggu, tiap Jumat</dd></dl><p>Ditransfer ke rekening pribadi masing-masing, setelah itu bebas dipakai.</p></>],
  ["kasbon", "Kasbon", <ul><li>Uang yang diambil di luar gaji dicatat sebagai <b>kasbon</b>, siapa pun yang mengambil.</li><li>Batas: <b>{rp(s.batas_kasbon)}</b> per orang per bulan.</li><li>Dipotong dari gaji, paling lama {s.kali_potong > 0 ? `${s.kali_potong} kali` : s.kali_potong === undefined ? "sesuai kesepakatan" : "(belum ditentukan)"}.</li><li>Kasbon baru tidak diberikan sebelum yang lama lunas.</li><li>Kasbon <b>bukan biaya perusahaan</b>.</li></ul>],
  ["larangan", "Yang tidak boleh", <><ul><li>Belanja rumah memakai kartu, QRIS, atau m-banking BCA PT maupun BRI PT.</li><li>Memakai dana investor untuk gaji, kasbon, atau kebutuhan pribadi.</li><li>Mencatat belanja pribadi sebagai biaya kantor atau HPP.</li><li>Menerima pembayaran pelanggan di rekening pribadi.</li></ul><p>Kalau terlanjur, catat hari itu juga sebagai kasbon.</p></>],
  ["cek", "Pemeriksaan rutin", <dl><dt>Setiap hari</dt><dd>Keuangan menekan <b>Lapor saldo</b>. Direktur melihat selisihnya di Kas & Bank.</dd><dt>Setiap Jumat</dt><dd>Melihat hutang supplier, menentukan yang dibayar minggu depan.</dd><dt>Akhir bulan</dt><dd>Melihat Buku Besar: laba, kasbon, uang bebas, dan daftar Perlu dicek.</dd></dl>],
];

export function IsiSop({ angka, mulai, tandai }) {
  const wadah = useRef(null);
  useEffect(() => { if (mulai) wadah.current?.querySelector(`[data-b="${mulai}"]`)?.scrollIntoView({ block: "start" }); }, [mulai]);
  return <div className="sop" ref={wadah} data-testid="sop-isi"><p>Berlaku untuk semua orang, termasuk Direktur. Tujuannya supaya uang perusahaan dan uang rumah tidak tercampur.</p>{bagian(angka || {}).map(([k, j, isi], i) => <section key={k} data-b={k} className={k === (mulai || tandai) ? "ini" : ""}><h3>{i + 1}. {j}</h3>{isi}</section>)}</div>;
}

export function TombolSop({ api, headers, tab, role, onPindah }) {
  const [buka, setBuka] = useState(false), [angka, setAngka] = useState({}), [ubah, setUbah] = useState(null), [err, setErr] = useState(""), kotak = useRef(null), tutup = useRef(null);
  useEffect(() => {
    if (!buka) return undefined;
    axios.get(`${api}/admin/kas/sop`, { headers }).then((r) => setAngka(r.data)).catch(() => {});
    const k = (e) => { if (e.key === "Escape") setBuka(false); }; window.addEventListener("keydown", k); tutup.current?.focus(); return () => window.removeEventListener("keydown", k);
  }, [buka, api, headers]);
  const simpan = async () => { setErr(""); try { setAngka((await axios.post(`${api}/admin/kas/sop`, ubah, { headers })).data); setUbah(null); } catch (e) { const d = e?.response?.data?.detail; setErr(typeof d === "string" ? d : "Belum tersimpan. Coba lagi."); } };
  const cetak = () => { const w = window.open("", "_blank"); if (!w) { setErr("Jendela cetak diblokir. Izinkan pop-up untuk situs ini."); return; } w.document.write(`<!doctype html><title>SOP Keuangan</title><style>@page{size:A4;margin:16mm}body{font:11pt/1.45 Calibri,Arial,sans-serif;color:#111}h1{font-size:18pt;margin:0 0 4pt}h3{font-size:12.5pt;margin:12pt 0 3pt;break-after:avoid}section{break-inside:avoid}dt{font-weight:700}dd{margin:0 0 4pt}p{margin:3pt 0}ol,ul{margin:3pt 0;padding-left:18pt}</style><h1>SOP Keuangan PT Alyssa Auto Logistik</h1>${kotak.current.querySelector(".sop").innerHTML}`); w.document.close(); w.focus(); w.print(); };
  return <>
    <button type="button" className="sop-tb" onClick={() => setBuka(true)} data-testid="sop-buka"><BookOpen {...ik} />SOP Keuangan</button>
    {buka && createPortal(<div className="sop-latar" onClick={() => setBuka(false)}><div className="sop-kotak" role="dialog" aria-modal="true" aria-label="SOP Keuangan" ref={kotak} onClick={(e) => e.stopPropagation()}>
      <header><h2>SOP Keuangan</h2>{(!role || role === "pemilik") && !ubah && <button type="button" onClick={() => setUbah(Object.fromEntries(ISIAN.map(([k]) => [k, angka[k] ? String(angka[k]) : ""])))} data-testid="sop-ubah"><Pencil {...ik} />Isi angka</button>}<button type="button" onClick={cetak} aria-label="Cetak SOP"><Printer {...ik} /></button><button type="button" ref={tutup} onClick={() => setBuka(false)} aria-label="Tutup" data-testid="sop-tutup"><X {...ik} /></button></header>
      <div className="sop-gulir">{err && <p className="sop-er" role="alert">{err}</p>}
        {ubah && <form onSubmit={(e) => { e.preventDefault(); simpan(); }}>{ISIAN.map(([k, l]) => <label key={k}>{l}<input inputMode="numeric" value={ubah[k] ? Number(ubah[k]).toLocaleString("id-ID") : ""} onChange={(e) => setUbah({ ...ubah, [k]: e.target.value.replace(/\D/g, "").slice(0, 10) })} data-testid={`sop-${k}`} /></label>)}<div><button type="submit" className="u" data-testid="sop-simpan">Simpan</button><button type="button" onClick={() => setUbah(null)}>Batal</button></div></form>}
        {onPindah && <div className="sop-arah" data-testid="sop-arah"><h3>Mau catat apa? Ke mana?</h3>{ARAH.map(([a, m, t, c]) => <button type="button" key={a} onClick={() => { setBuka(false); onPindah(t); }}><span><b>{a}</b>{c}</span><em>{m}</em></button>)}</div>}
        <IsiSop angka={angka} mulai={onPindah ? "" : SOP_TAB[tab]} tandai={SOP_TAB[tab]} /></div></div></div>, document.body)}
  </>;
}
