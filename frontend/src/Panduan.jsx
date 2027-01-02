/* "Cara pakai" bergambar per tab. Gambar = sketsa layar sederhana; yang harus ditekan diberi nomor dan warna. */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { BookOpen, X } from "lucide-react";
import "./sop.css";
import "./panduan.css";

/* Baris sketsa: teks biasa, "[ ]" kotak isian, "( )" tombol, diawali "*" = yang ditekan/diisi pada langkah itu. */
const PANDUAN = {
  invoice: ["Buat invoice", [
    ["Cari pesanannya, tekan Buat", ["PT Contoh Jaya", "B 1111 AA, Jakarta ke Makassar", "(Copy PO) *(Buat) (Buka)"]],
    ["Tekan Invoice", ["*(Invoice) (Surat Jalan)", "(Penawaran) (BASTK)"]],
    ["Cek harga. Sudah terisi dari invoice terakhir untuk rute itu", ["Terisi otomatis, cek harganya dulu", "1. Hilux B 1111 AA", "*[Rp 8.500.000]", "Total Rp 8.400.000"]],
    ["Tekan Cetak Invoice atau Enter. Selesai, pendapatan ikut tercatat", ["(Batal) (Simpan) *(Cetak Invoice)"]],
  ], "Harga kosong berarti rute itu belum pernah ditagih ke pelanggan ini. Ketik sekali, berikutnya terisi sendiri."],
  bayar: ["Pelanggan sudah bayar", [
    ["Di Beranda atau Pesanan, lihat Belum beres, tekan Belum dibayar", ["Belum beres", "(3 Belum diinvoice) *(5 Belum dibayar)"]],
    ["Pilih kapan uangnya masuk, lalu tekan Lunas di invoicenya", ["*(Hari ini) (Sebelum 2027)", "PT Contoh Jaya, INV01", "Sisa Rp 8.400.000", "(Tagih WA) *(Lunas)"]],
    ["Nanti waktu rekon: buka Belum dicek, cocokkan dengan mutasi bank, tekan Cocok", ["*(Belum dicek)", "PT Contoh Jaya, Rp 8.400.000", "(Bukti) (Batal) *(Cocok)"]],
  ], "Belum dibayar? Tekan Tagih WA, pesannya sudah jadi."],
  po: ["Masukkan PO", [
    ["Buka Pesanan, tekan Input PO", ["(Cek PO) *(Input PO)"]],
    ["Ketik 2 huruf nama pelanggan atau unit, pilih saran", ["*[ru]", "PT RUNA JAYA", "Jakarta ke Makassar, Hilux"]],
    ["Isi nopol, tekan Enter sampai tersimpan", ["*[B 1111 AA]", "*(Simpan PO)"]],
  ]],
  dokumen: ["Surat jalan, penawaran, BASTK, link driver", [
    ["Cari pesanannya, tekan Buat", ["PT Contoh Jaya", "(Copy PO) *(Buat) (Buka)"]],
    ["Tekan dokumennya. Langsung jadi dari data pesanan", ["(Invoice) *(Surat Jalan)", "*(Penawaran) *(BASTK)", "*(Link Driver)"]],
  ], "BASTK dan Link Driver baru muncul setelah pesanan dijadikan trip."],
  supplier: ["Isi HPP dan bayar supplier", [
    ["Buka Supplier, ketik nama, pilih saran", ["*[hair]", "HAIR CAB BANJARMASIN"]],
    ["Tekan Pembelian Baru, pilih unit. Rute dan harga terisi dari yang terakhir", ["*(+ Pembelian Baru)", "*[Hilux]", "[Jakarta] [Makassar] [Rp 4.000.000]", "*(Simpan pembelian)"]],
    ["Mau bayar: tab Invoice, tekan Bayar di tagihannya", ["*(Invoice) (Supplier) (Rekap)", "HAIR CAB, Rp 4.000.000", "*(Bayar) (Cetak) (Edit) (Hapus)"]],
    ["Cek nominal, pilih kapan dibayar, tekan Bayar", ["[Rp 4.000.000]", "*(Hari ini) (Sebelum 2027)", "*(Bayar Rp 4.000.000)"]],
    ["Nanti waktu rekon: buka Belum dicek, cocokkan dengan mutasi bank, tekan Cocok", ["*(Belum dicek)", "HAIR CAB, Rp 4.000.000", "(Bukti) (Batal) *(Cocok)"]],
  ]],
  gaji: ["Gaji dan potong kasbon", [
    ["Tiap Jumat buka Kas & Bank, tekan Gaji dan kasbon", ["*(Gaji dan kasbon)"]],
    ["Isi password. Gaji cukup diisi sekali, minggu depan sudah terisi", ["*[Password ACC Dana]", "[Gaji Rp 3.000.000]", "[Potong kasbon Rp 625.000]"]],
    ["Tekan Setujui", ["*(Setujui, transfer Rp 2.375.000)"]],
    ["Keuangan mentransfer dari link, lalu tekan Sudah saya transfer", ["Silakan ditransfer Rp 2.375.000", "*(Sudah saya transfer)"]],
  ], "Yang tercatat sebagai biaya adalah gaji penuh. Potongannya mengurangi kasbon."],
  kas: ["Uang keluar dan kasbon", [
    ["Buka Link Keuangan, tekan Minta bayar", ["*(Minta bayar)", "(Lapor saldo)"]],
    ["Pilih untuk apa, isi nominal, KIRIM", ["(Supplier) (Biaya kantor) (Gaji) *(Kasbon)", "*[Rp 2.000.000]", "*(KIRIM)"]],
    ["Direktur: Kas & Bank, isi password ACC Dana, Setujui", ["Keuangan, Rp 2.000.000", "*[Password ACC Dana]", "*(Setujui) (Tolak)"]],
    ["Transfer, lalu tekan Sudah saya transfer", ["(Foto bukti transfer)", "*(Sudah saya transfer)"]],
  ]],
};
export const PANDUAN_TAB = { beranda: ["invoice", "bayar", "po"], pesanan: ["invoice", "dokumen", "po", "bayar"], histori: ["bayar", "invoice"], supplier: ["supplier"], "kas-bank": ["kas", "gaji", "bayar"], "rekap-invoice": ["invoice", "bayar"] };

function Sketsa({ baris }) {
  let no = 0;
  return <div className="pd-layar" aria-hidden="true">{baris.map((b, i) => { const x = b.match(/\*?\[[^\]]*\]|\*?\([^)]*\)/g); return x ? <div key={i} className="pd-r">{x.map((y, k) => { const s = y.startsWith("*"), t = y.replace(/^\*/, ""); if (s) no += 1; return <span key={k} className={`${t[0] === "[" ? "isi" : "tb"}${s ? " s" : ""}`}>{t.slice(1, -1)}{s && <i>{no}</i>}</span>; })}{b.replace(/\*?\[[^\]]*\]|\*?\([^)]*\)/g, "").trim() && <em>{b.replace(/\*?\[[^\]]*\]|\*?\([^)]*\)/g, "").trim()}</em>}</div> : <div key={i} className="pd-t">{b}</div>; })}</div>;
}

export default function TombolPanduan({ isi, label = "Cara pakai", onTutup }) {
  const [buka, setBuka0] = useState(false), setBuka = (v) => { setBuka0(v); if (!v && onTutup) setTimeout(onTutup, 30); }, [pilih, setPilih] = useState(isi[0]), tutup = useRef(null);
  useEffect(() => { if (!buka) return undefined; tutup.current?.focus(); const k = (e) => { if (e.key === "Escape") { e.stopPropagation(); setBuka(false); } }; window.addEventListener("keydown", k, true); return () => window.removeEventListener("keydown", k, true); }, [buka]); // eslint-disable-line react-hooks/exhaustive-deps
  const [j, langkah, catatan] = PANDUAN[pilih];
  return <>
    <button type="button" className="sop-tb" onClick={() => { setPilih(isi[0]); setBuka(true); }} data-testid={`panduan-${isi[0]}`}><BookOpen size={18} strokeWidth={1.9} aria-hidden="true" />{label}</button>
    {buka && createPortal(<div className="sop-latar pd-atas" onClick={() => setBuka(false)}><div className="sop-kotak" role="dialog" aria-modal="true" aria-label={`Cara: ${j}`} onClick={(e) => e.stopPropagation()} data-testid="panduan">
      <header><h2>Cara: {j}</h2><button type="button" ref={tutup} onClick={() => setBuka(false)} aria-label="Tutup" data-testid="panduan-tutup"><X size={18} aria-hidden="true" /></button></header>
      <div className="sop-gulir">{isi.length > 1 && <div className="pd-pilih">{isi.map((k) => <button type="button" key={k} aria-pressed={pilih === k} className={pilih === k ? "on" : ""} onClick={() => setPilih(k)} data-testid={`panduan-p-${k}`}>{PANDUAN[k][0]}</button>)}</div>}
        <ol className="pd">{langkah.map(([t, b], i) => <li key={t}><div><b>{i + 1}</b><p>{t}</p></div><Sketsa baris={b} /></li>)}</ol>{catatan && <p className="pd-c">{catatan}</p>}</div></div></div>, document.body)}
  </>;
}
