/* Bagian bersama halaman pelanggan: merek, tombol tema, tombol ikon. */
import { useCallback, useState } from "react";
import { Moon, Sun } from "lucide-react";
import "./pelanggan.css";

export const IK = { size: 20, strokeWidth: 1.75, "aria-hidden": true };

export function Merek({ size = 44 }) {
  return <a href="/" className="p-merek"><img src="/logo.png" alt="" width={size} height={size} /><span><b>PT. Alyssa Auto Logistik</b><small>Spesialis Pengiriman Kendaraan</small></span></a>;
}

export function TombolTema() {
  const [gelap, setGelap] = useState(() => document.documentElement.getAttribute("data-theme") === "dark");
  const ganti = useCallback(() => {
    const n = !gelap;
    document.documentElement.setAttribute("data-theme", n ? "dark" : "light");
    try { localStorage.setItem("aal-theme", n ? "dark" : "light"); } catch (_) { /* penyimpanan diblokir */ }
    setGelap(n);
  }, [gelap]);
  return <button type="button" className="p-ikon" onClick={ganti} aria-label={gelap ? "Pakai tampilan terang" : "Pakai tampilan gelap"}>{gelap ? <Sun {...IK} /> : <Moon {...IK} />}</button>;
}
