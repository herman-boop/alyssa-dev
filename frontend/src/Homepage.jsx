import { useState } from "react";
import { ArrowRight, FileCheck2, MapPin, MessageCircle, Search, ShieldCheck, Truck } from "lucide-react";
import { IK, Merek, TombolTema } from "./PelangganUi";
import "./Homepage.css";

const WA = "https://wa.me/6285156830050";
const POIN = [
  [ShieldCheck, "Asuransi kargo", "Tersedia untuk setiap pengiriman"],
  [MapPin, "Pelacakan online", "Cukup kode resi, tanpa aplikasi"],
  [FileCheck2, "Dokumen digital", "Berita acara serah terima tersimpan"],
];
const ANGKA = [["Kendaraan terkirim", "2.500+"], ["Tingkat kepuasan", "98%"], ["Kota tujuan", "15+"], ["Tahun pengalaman", "12+"]];
const FITUR = [
  [Truck, "Jangkauan seluruh Indonesia", "Penjemputan dan pengantaran antar kota dan antar pulau, dengan jadwal yang mengikuti kebutuhan Anda."],
  [MapPin, "Posisi kendaraan bisa dicek kapan saja", "Buka halaman pelacakan dari browser dengan kode resi yang Anda terima setelah memesan."],
  [ShieldCheck, "Perlindungan asuransi", "Sampaikan kebutuhan asuransi saat memesan. Tim kami menjelaskan nilai pertanggungan dan biayanya."],
  [FileCheck2, "Serah terima terdokumentasi", "Kondisi kendaraan dicatat dan ditandatangani di berita acara serah terima (BASTK)."],
];
const LANGKAH = [
  ["Isi formulir online", "Lengkapi data kendaraan dan rute, sekitar 3 menit."],
  ["Konfirmasi dan jadwal", "Tim kami menghubungi Anda dalam 1x24 jam."],
  ["Pengiriman dan pelacakan", "Pantau status pengiriman dengan kode resi."],
  ["Tiba dan serah terima", "Kendaraan diperiksa bersama, lalu berita acara ditandatangani."],
];

export default function Homepage() {
  const [resi, setResi] = useState("");
  const lacak = (e) => { e.preventDefault(); const v = resi.trim(); if (v) window.location.href = `/track/${encodeURIComponent(v)}`; };
  return (
    <div className="plg hp" data-testid="hp-root">
      <header className="hp-hdr"><div className="hp-w">
        <Merek />
        <nav className="hp-nav" aria-label="Menu utama"><a href="#layanan">Layanan</a><a href="#cara-kerja">Cara kerja</a><a href="#lacak-resi">Lacak</a></nav>
        <TombolTema />
        <a href="/order" className="p-btn p-btn--u">Pesan pengiriman</a>
      </div></header>
      <main>
        <section className="hp-hero"><div className="hp-w">
          <h1 className="hp-h1">Kirim Kendaraan <em>Aman &amp; Terpantau</em> ke Seluruh Indonesia</h1>
          <p>Mobil, truk, sampai alat berat. Dijemput di lokasi Anda, dipantau selama perjalanan, dan diserahterimakan dengan dokumen lengkap.</p>
          <div className="hp-cta-b"><a href="/order" className="p-btn p-btn--u" data-testid="hp-cta">Mulai pengiriman<ArrowRight {...IK} /></a><a href="#lacak-resi" className="p-btn"><Search {...IK} />Lacak kiriman</a></div>
          <ul className="hp-poin">{POIN.map(([Ik, a, b]) => <li key={a}><Ik size={24} strokeWidth={1.6} aria-hidden="true" /><span><b>{a}</b><span>{b}</span></span></li>)}</ul>
          <div className="hp-armada"><img src="/hero-armada.webp" alt="" height="140" /></div>
        </div></section>

        <section className="hp-sek" id="lacak-resi"><div className="hp-w">
          <form className="hp-lacak" onSubmit={lacak}><label htmlFor="hp-resi">Lacak pengiriman</label>
            <div><input id="hp-resi" value={resi} onChange={(e) => setResi(e.target.value)} placeholder="Masukkan kode resi" autoComplete="off" /><button type="submit" className="p-btn p-btn--u">Lacak</button></div></form>
          <dl className="hp-angka">{ANGKA.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
        </div></section>

        <section className="hp-sek" id="layanan" style={{ paddingTop: 0 }}><div className="hp-w">
          <h2>Yang Anda dapatkan</h2><p className="hp-ket">Satu tim menangani penjemputan, pengiriman, dan serah terima.</p>
          <div className="hp-fitur">{FITUR.map(([Ik, a, b]) => <article key={a}><Ik size={24} strokeWidth={1.6} aria-hidden="true" /><h3>{a}</h3><p>{b}</p></article>)}</div>
        </div></section>

        <section className="hp-sek hp-cara" id="cara-kerja"><div className="hp-w">
          <h2>Cara kerja</h2><p className="hp-ket">Empat langkah dari pemesanan sampai kendaraan tiba.</p>
          <ol>{LANGKAH.map(([a, b]) => <li key={a}><b>{a}</b><span>{b}</span></li>)}</ol>
        </div></section>

        <section className="hp-sek"><div className="hp-w hp-akhir">
          <div><h2>Siap kirim kendaraan Anda?</h2><p className="hp-ket" style={{ margin: 0 }}>Isi formulirnya sekarang, atau tanya dulu lewat WhatsApp.</p></div>
          <div className="hp-cta-b"><a href="/order" className="p-btn p-btn--u">Pesan pengiriman</a><a href={WA} target="_blank" rel="noreferrer" className="p-btn"><MessageCircle {...IK} />WhatsApp</a></div>
        </div></section>
      </main>
      <footer className="hp-foot"><div className="hp-w">
        <Merek size={38} />
        <nav aria-label="Tautan kaki"><a href="/order">Pesan pengiriman</a><a href="#lacak-resi">Lacak resi</a><a href={WA} target="_blank" rel="noreferrer">WhatsApp</a><a href="/guide">Panduan operasional</a></nav>
        © {new Date().getFullYear()} PT. Alyssa Auto Logistik. Melayani sejak 2012.
      </div></footer>
    </div>
  );
}
