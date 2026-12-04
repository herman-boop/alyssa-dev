import { useEffect, useState } from "react";
import axios from "axios";
import { resetInvoiceToken } from "./invoiceAccess";

/* Pengaturan password cetak invoice (pemilik). Set pertama kali, atau ganti (wajib password lama). */
const API = (process.env.REACT_APP_BACKEND_URL || "") + "/api";
const inp = { width: "100%", boxSizing: "border-box", padding: "9px 11px", borderRadius: 8, border: "1px solid #1f2937", background: "#0a0e16", color: "#e6edf3", fontSize: 13 };

export default function InvoicePwCard({ headers }) {
  const [isSet, setIsSet] = useState(null);
  const [cur, setCur] = useState("");
  const [nw, setNw] = useState("");
  const [nw2, setNw2] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const load = () => axios.get(`${API}/admin/invoice-pw/status`, { headers }).then((r) => setIsSet(!!r.data.set)).catch(() => setIsSet(null));
  useEffect(() => { load(); /* eslint-disable-next-line */ }, []);
  const simpan = async () => {
    setMsg("");
    if (nw.length < 6) { setMsg("Password minimal 6 karakter."); return; }
    if (nw !== nw2) { setMsg("Ketik ulang password baru dengan sama."); return; }
    setBusy(true);
    try {
      const r = await axios.post(`${API}/admin/invoice-pw/set`, { new_password: nw, current_password: isSet ? cur : undefined }, { headers });
      resetInvoiceToken();
      setMsg("✅ " + (r.data.message || "Tersimpan")); setCur(""); setNw(""); setNw2(""); load();
    } catch (e) { setMsg("❌ " + (e?.response?.data?.detail || "Gagal menyimpan")); }
    finally { setBusy(false); }
  };
  return (
    <div style={{ border: "1px solid #1f2937", borderRadius: 12, padding: 14, margin: "12px 0", background: "#0d1117" }} data-testid="inv-pw-card">
      <div style={{ fontSize: 13.5, fontWeight: 700, color: "#e6edf3" }}>🔒 Password Cetak Invoice</div>
      <div style={{ fontSize: 11.5, color: "#6b7688", margin: "4px 0 10px", lineHeight: 1.45 }}>
        {isSet === false ? "Belum diatur: siapa pun dengan akses admin bisa mencetak invoice. Atur password supaya hanya pemilik yang bisa mencetak, mencetak ulang, dan menyimpan invoice."
          : isSet ? "Aktif: cetak, cetak ulang, dan simpan invoice meminta password ini (berlaku 30 menit setelah dimasukkan). Salah 5x = diblokir 10 menit."
          : "Status belum terbaca."}
      </div>
      {isSet ? <input type="password" style={{ ...inp, marginBottom: 8 }} placeholder="Password lama" value={cur} onChange={(e) => setCur(e.target.value)} data-testid="inv-pw-cur" autoComplete="off" /> : null}
      <input type="password" style={{ ...inp, marginBottom: 8 }} placeholder={isSet ? "Password baru (min. 6 karakter)" : "Buat password (min. 6 karakter)"} value={nw} onChange={(e) => setNw(e.target.value)} data-testid="inv-pw-new" autoComplete="off" />
      <input type="password" style={{ ...inp, marginBottom: 8 }} placeholder="Ulangi password" value={nw2} onChange={(e) => setNw2(e.target.value)} data-testid="inv-pw-new2" autoComplete="off" />
      <button onClick={simpan} disabled={busy || isSet === null} style={{ padding: "9px 16px", borderRadius: 9, border: "1px solid #1f6feb", background: "#0d2340", color: "#79c0ff", fontWeight: 700, fontSize: 12.5, cursor: "pointer" }} data-testid="inv-pw-simpan">
        {busy ? "Menyimpan…" : isSet ? "Ganti password" : "Aktifkan password"}
      </button>
      {msg ? <div style={{ marginTop: 8, fontSize: 12, color: msg.startsWith("✅") ? "#3fb950" : "#f87171" }}>{msg}</div> : null}
    </div>
  );
}
