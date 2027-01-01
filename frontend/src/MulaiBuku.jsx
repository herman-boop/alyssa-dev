/* Mulai pembukuan dalam satu layar: pemilik hanya mengisi saldo dan satu password. Akun, rekening pribadi, kas otomatis, dan link keuangan
   dipasang server (POST /admin/kas/mulai). Hanya tampil selama belum ada rekening yang buka buku. */
import { useState } from "react";
import axios from "axios";
import { CircleCheck, Play } from "lucide-react";

const ik = { size: 18, strokeWidth: 2, "aria-hidden": true };
const rp = (s) => (s === "" ? "" : Number(s).toLocaleString("id-ID")), digit = (s) => s.replace(/\D/g, "").slice(0, 13);
const inp = { display: "block", width: "100%", boxSizing: "border-box", minHeight: 50, marginTop: 5, padding: "0 14px", borderRadius: 10, border: "1px solid #3d4a5e", background: "#0d1117", color: "#e6edf3", fontSize: 18, fontWeight: 700, fontVariantNumeric: "tabular-nums" };
const lbl = { display: "block", fontSize: 14.5, fontWeight: 600, color: "#c9d4e2" };
const tahun = () => new Date(Date.now() + 7 * 3600e3).getUTCFullYear();

export default function MulaiBuku({ api, headers, akun, onSelesai }) {
  const xs = akun.filter((a) => !a.sistem && a.aktif !== false && a.jenis === "bank"), pribadi = (a) => a.pribadi || /herman/i.test(a.nama);
  const utama = xs.find((a) => !pribadi(a) && /bca/i.test(a.nama)) || xs.find((a) => !pribadi(a));
  const [isi, setIsi] = useState({}), [piutang, setPiutang] = useState(""), [pw, setPw] = useState(""), [err, setErr] = useState(""), [sibuk, setSibuk] = useState(false), [beres, setBeres] = useState(null);
  if (beres) return <section style={{ background: "#10301b", border: "1px solid #3fb950", borderRadius: 14, padding: 16, marginBottom: 12, color: "#e6edf3", fontSize: 15, lineHeight: 1.5 }} role="status" data-testid="mulai-beres"><b style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 17 }}><CircleCheck {...ik} />Pembukuan {tahun()} sudah mulai</b>Kas otomatis menyala lewat {utama.nama}. Langkah berikutnya: tekan <b>Kirim link lewat WhatsApp</b> di kotak Pengajuan dari Keuangan, lalu catat uang yang sudah keluar hari ini lewat link itu.</section>;
  if (!utama || akun.some((a) => a.buku)) return null;
  const kirim = async (e) => {
    e.preventDefault(); setErr("");
    const kurang = xs.find((a) => !pribadi(a) && (isi[a.id] || "") === "");
    if (kurang) { setErr(`Saldo ${kurang.nama} belum diisi. Kalau kosong, tulis 0.`); return; }
    if (!pw) { setErr("Password ACC Dana belum diisi."); return; }
    setSibuk(true);
    try { await axios.post(`${api}/admin/kas/mulai`, { tanggal: `${tahun()}-01-01`, operasional: utama.id, piutang_awal: piutang, password: pw, akun: xs.map((a) => ({ id: a.id, saldo: isi[a.id] || (pribadi(a) ? "0" : ""), pribadi: pribadi(a) })) }, { headers }); setBeres(true); setPw(""); onSelesai(); }
    catch (x) { const d = x?.response?.data?.detail; setErr(typeof d === "string" ? d : "Belum tersimpan. Periksa koneksi lalu coba lagi."); }
    setSibuk(false);
  };
  return (
    <form onSubmit={kirim} style={{ background: "#161b22", border: "2px solid #EF9F27", borderRadius: 14, padding: 18, marginBottom: 14, color: "#e6edf3" }} data-testid="mulai-buku">
      <h2 style={{ margin: 0, fontSize: 20, fontWeight: 800 }}>Mulai pembukuan {tahun()}</h2>
      <p style={{ margin: "4px 0 14px", fontSize: 14.5, lineHeight: 1.5, color: "#a3afbf" }}>Isi saldo di bank per 1 Januari {tahun()}, sebelum ada uang keluar. Angka sen tidak usah diketik. Akun lainnya dipasang otomatis, dan catatan lama disimpan sebagai arsip.</p>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(230px,1fr))", gap: 14 }}>
        {xs.map((a) => <label key={a.id} style={lbl}>Saldo {a.nama}{pribadi(a) ? " (pribadi, boleh kosong)" : ""}<input style={inp} inputMode="numeric" value={rp(isi[a.id] || "")} placeholder="0" onChange={(e) => setIsi({ ...isi, [a.id]: digit(e.target.value) })} data-testid={`mulai-${a.id}`} /></label>)}
        <label style={lbl}>Total tagihan pelanggan (perkiraan boleh)<input style={inp} inputMode="numeric" value={rp(piutang)} placeholder="0" onChange={(e) => setPiutang(digit(e.target.value))} data-testid="mulai-piutang" /></label>
        <label style={lbl}>Password ACC Dana<input style={inp} type="password" autoComplete="off" value={pw} onChange={(e) => setPw(e.target.value)} data-testid="mulai-pw" /></label>
      </div>
      {err && <p role="alert" style={{ margin: "14px 0 0", color: "#ffa8a2", fontWeight: 700 }} data-testid="mulai-err">{err}</p>}
      <button type="submit" disabled={sibuk} style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8, width: "100%", minHeight: 52, marginTop: 16, borderRadius: 10, border: 0, background: "#EF9F27", color: "#1a1208", fontSize: 17, fontWeight: 800, cursor: "pointer", opacity: sibuk ? .6 : 1 }} data-testid="mulai-simpan"><Play {...ik} />{sibuk ? "Memasang akun…" : "Mulai"}</button>
    </form>);
}
