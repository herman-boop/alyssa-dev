/* Halaman dokumen yang dibuka Chromium server untuk membuat gambar / PDF (supplier, selisih harga, kompensasi).
   Server menunggu [data-testid="ringkasan-ready"] lalu memotret [data-testid="ringkasan-card"]. Isinya memakai mesin dokumen yang sama. */
import { useEffect, useState } from "react";
import axios from "axios";
import { dokIsi } from "./dokumen";

const API = `${process.env.REACT_APP_BACKEND_URL || ""}/api`;
export default function HalamanDokumen({ modul, buat }) {
  const [isi, setIsi] = useState(null), [err, setErr] = useState("");
  useEffect(() => {
    const id = window.location.pathname.split("/").filter(Boolean)[1] || "", pin = new URLSearchParams(window.location.search).get("pin") || "";
    axios.get(`${API}/admin/${modul}/${id}/ringkasan`, { params: { pin } }).then((r) => setIsi(dokIsi(buat(r.data)))).catch((e) => setErr(e?.response?.data?.detail || "Gagal memuat dokumen"));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (err) return <div style={{ padding: 40, color: "#b42318", fontFamily: "sans-serif" }}>{err}</div>;
  if (!isi) return <div style={{ padding: 40, color: "#4d5a6b", fontFamily: "sans-serif" }}>Memuat...</div>;
  return <div data-testid="ringkasan-ready"><style>{isi.css}</style><div data-testid="ringkasan-card" className="lembar" dangerouslySetInnerHTML={{ __html: isi.html }} /></div>;
}
