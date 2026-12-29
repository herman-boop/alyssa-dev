/* Pilihan tipe kendaraan: tertutup setelah dipilih; saat dibuka ada pencarian dan kelompok, jadi tidak memakan layar. */
import { useMemo, useRef, useState } from "react";
import { Check, Search } from "lucide-react";
import { KATEGORI_KENDARAAN, VehicleSketch, hasVehicleSketch, kategoriKendaraan, shortVehicleLabel } from "./VehicleSketches";
import { IK } from "./PelangganUi";

const rapat = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");

export default function OrderTipe({ i, types, value, onPilih, salah, idSalah }) {
  const [buka, setBuka] = useState(!value), [cari, setCari] = useState(""), [kel, setKel] = useState("");
  const tombol = useRef(null);
  const berkelompok = useMemo(() => types.map((v) => ({ v, k: kategoriKendaraan(v), c: rapat(v + shortVehicleLabel(v)) })), [types]);
  const kata = cari.split(/\s+/).map(rapat).filter(Boolean);
  const tampil = berkelompok.filter((x) => (!kel || x.k === kel) && kata.every((w) => x.c.includes(w)));
  const pilih = (v) => { onPilih(v); setBuka(false); setCari(""); setTimeout(() => tombol.current?.focus(), 0); };
  return (
    <div data-testid={`ord-vehicle-type-${i}`}>
      {(value || !buka) && (
        <button ref={tombol} type="button" id={buka ? undefined : `u${i}-tipe`} className={`of-tipe${salah ? " salah" : ""}`} aria-expanded={buka} aria-describedby={salah ? idSalah : undefined} onClick={() => setBuka((b) => !b)} data-testid={`ord-tipe-buka-${i}`}>
          <span>{value ? shortVehicleLabel(value) : "Pilih tipe kendaraan"}</span><em>{buka ? "Tutup" : value ? "Ganti" : "Pilih"}</em>
        </button>)}
      {buka && (<div style={value ? { marginTop: 10 } : undefined}>
        <div className="of-cari"><Search {...IK} /><input id={`u${i}-tipe`} className="of-inp" value={cari} onChange={(e) => setCari(e.target.value)} placeholder="Cari tipe, contoh: Avanza" aria-label={`Cari tipe kendaraan unit ${i + 1}`} aria-invalid={salah || undefined} aria-describedby={salah ? idSalah : undefined} autoComplete="off" data-testid={`ord-tipe-cari-${i}`} /></div>
        <div className="of-kel" role="group" aria-label="Kelompok kendaraan">{["", ...KATEGORI_KENDARAAN].map((k) => <button key={k || "semua"} type="button" aria-pressed={kel === k} onClick={() => setKel(k)}>{k || "Semua"}</button>)}</div>
        <div className="of-daftar">
          {KATEGORI_KENDARAAN.map((k) => { const xs = tampil.filter((x) => x.k === k); return xs.length ? <div key={k}><h3>{k}</h3>{xs.map(({ v }) => <button key={v} type="button" aria-pressed={v === value} onClick={() => pilih(v)} data-testid={`ord-vehicle-type-${i}-opt`}>{shortVehicleLabel(v)}{v === value && <Check {...IK} />}</button>)}</div> : null; })}
          {!tampil.length && <p>Tipe tidak ditemukan. Pilih tipe yang paling mirip, lalu tulis nama lengkapnya di Tipe / model.</p>}
        </div></div>)}
      {value && !buka && hasVehicleSketch(value) && <div className="of-sketsa"><VehicleSketch type={value} style={{ width: "100%", height: 84 }} /></div>}
    </div>);
}
