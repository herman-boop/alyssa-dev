/* Kolom isian dengan saran ketik (input cepat). Ketik 1 huruf -> saran yang mengandungnya muncul; klik atau Panah + Enter untuk memilih.
   Teks yang belum ada di saran tetap boleh disimpan. opsi: [{ v, sub?, kanan?, isi? }] sudah terurut (paling sering, lalu terbaru).
   onPilih(opsi) dipanggil hanya saat saran dipilih; onChange(teks) saat mengetik. */
import { useEffect, useId, useMemo, useRef, useState } from "react";
import "./saran.css";

const MAKS = 30;
/* Tebalkan bagian yang cocok. Dibandingkan per huruf kecil yang panjangnya sama supaya posisi tidak bergeser. */
export function Sorot({ teks, cari }) {
  const t = String(teks || ""), c = String(cari || "").trim().toLowerCase(), i = c ? t.toLowerCase().indexOf(c) : -1;
  return i < 0 ? t : <>{t.slice(0, i)}<mark>{t.slice(i, i + c.length)}</mark>{t.slice(i + c.length)}</>;
}
export function saring(opsi, q, maks = MAKS) {
  const c = String(q || "").trim().toLowerCase(); if (!c) return [];
  const out = []; for (const o of opsi || []) { if (`${o.v} ${o.cari || ""}`.toLowerCase().includes(c)) { out.push(o); if (out.length >= maks) break; } }
  return out;
}

export default function Saran({ value, onChange, onPilih, opsi, inputRef, onKeyDown, testid, bungkus, baru, ...rest }) {
  const [buka, setBuka] = useState(false), [ke, setKe] = useState(-1), id = useId(), daftar = useRef(null);
  const hasil = useMemo(() => (buka ? saring(opsi, value) : []), [buka, opsi, value]);
  const q = String(value || "").trim(), sama = hasil.length === 1 && !hasil[0].isi && !hasil[0].sub && hasil[0].v.toLowerCase() === q.toLowerCase();
  const tampil = buka && hasil.length > 0 && !sama;
  useEffect(() => { if (tampil && ke >= 0) daftar.current?.children[ke]?.scrollIntoView({ block: "nearest" }); }, [ke, tampil]);
  const pilih = (o) => { setBuka(false); setKe(-1); if (onPilih) onPilih(o); else onChange(o.v); };
  const tekan = (e) => {
    if (tampil && (e.key === "ArrowDown" || e.key === "ArrowUp")) { e.preventDefault(); const n = hasil.length; setKe((x) => (e.key === "ArrowDown" ? (x + 1) % n : x <= 0 ? n - 1 : x - 1)); return; }
    if (tampil && e.key === "Enter" && ke >= 0 && hasil[ke]) { e.preventDefault(); pilih(hasil[ke]); return; }
    if (tampil && e.key === "Escape") { e.stopPropagation(); setBuka(false); setKe(-1); return; }
    if (onKeyDown) onKeyDown(e);
  };
  return (
    <div className="srn" style={bungkus}>
      <input {...rest} ref={inputRef} value={value} autoComplete="off" role="combobox" aria-expanded={tampil} aria-controls={`${id}-l`} aria-autocomplete="list" aria-activedescendant={tampil && ke >= 0 ? `${id}-${ke}` : undefined}
        onChange={(e) => { onChange(e.target.value); setKe(-1); setBuka(true); }} onKeyDown={tekan} onBlur={() => { setBuka(false); setKe(-1); }} data-testid={testid} />
      {tampil && <div className="srn-l" role="listbox" id={`${id}-l`} ref={daftar} onMouseDown={(e) => e.preventDefault()} data-testid={testid ? `${testid}-saran` : undefined}>
        {hasil.map((o, i) => (
          <div key={i} id={`${id}-${i}`} role="option" aria-selected={i === ke} className={i === ke ? "on" : ""} onMouseMove={() => { if (ke !== i) setKe(i); }} onClick={() => pilih(o)}>
            <span><b><Sorot teks={o.v} cari={q} /></b>{o.sub && <small><Sorot teks={o.sub} cari={q} /></small>}</span>{o.kanan && <em>{o.kanan}</em>}
          </div>))}
      </div>}
    </div>);
}

/* Opsi saran dari jawaban /admin/suppliers/saran untuk satu supplier. Harga hanya dari supplier itu sendiri. */
export function opsiSupplier(s, sid) {
  const rp = (n) => (n > 0 ? `Rp ${n.toLocaleString("id-ID")}` : ""), rute = (x) => [x.asal, x.tujuan].filter(Boolean).join(" ke ");
  if (!s) return { unit: [], kota: [], catatan: [], bank: [], hargaTerakhir: () => 0 };
  const milik = s.item.filter((x) => x.sid === sid), ada = new Set(milik.map((x) => x.v.toUpperCase())), k = (...v) => v.map((x) => String(x || "").replace(/\s+/g, " ").trim().toUpperCase()).join("|");
  const harga = new Map(); milik.forEach((x) => { if (x.harga > 0) harga.set(k(x.v, x.asal, x.tujuan), x.harga); });
  return { kota: s.kota, catatan: s.catatan, bank: s.bank,
    unit: [...milik.map((x) => ({ v: x.v, sub: rute(x), cari: rute(x), kanan: rp(x.harga), isi: { vehicle_type: x.v, ...(x.asal || x.tujuan ? { asal_kota: x.asal, tujuan_kota: x.tujuan } : {}), ...(x.harga > 0 ? { total_harga: String(x.harga) } : {}) } })), ...s.unit.filter((x) => !ada.has(x.v.toUpperCase()))],
    hargaTerakhir: (b) => harga.get(k(b.vehicle_type, b.asal_kota, b.tujuan_kota)) || 0 };
}
