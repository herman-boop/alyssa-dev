/* Isian kelengkapan kendaraan dan rincian tiap tanda kerusakan. Dipakai di halaman admin dan di HP driver. */
import { KELENGKAPAN, bagianOtomatis, infoKode, tintaTanda } from "@/bastkModel";

export function IsiKelengkapan({ value, onChange }) {
  return (
    <div className="bkr-cek" data-testid="bk-kelengkapan">
      {KELENGKAPAN.map(([k, l]) => (
        <label key={k} className="bkr-cek-i"><input type="checkbox" checked={value.includes(k)} onChange={(e) => onChange(e.target.checked ? [...value, k] : value.filter((v) => v !== k))} data-testid={`bk-lengkap-${k}`} /><span>{l}</span></label>
      ))}
    </div>
  );
}

export function RincianKerusakan({ marks, vehicleType, onUbah }) {
  if (!marks.length) return null;
  return (
    <div className="bkr-list" data-testid="bk-rincian">
      {marks.map((m, i) => (
        <div key={m.id} className="bkr-row">
          <div className="bkr-k"><span className="bkr-no" style={{ background: infoKode(m.code).color, color: tintaTanda(m.code) }}>{i + 1}</span>{infoKode(m.code).label}</div>
          <input className="drv-step-input" value={m.bagian || ""} maxLength={60} onChange={(e) => onUbah(m.id, { bagian: e.target.value })} placeholder={bagianOtomatis(vehicleType, m) || "Bagian, cth: bumper depan"} aria-label={`Bagian tanda ${i + 1}`} data-testid={`bk-bagian-${i + 1}`} />
          <input className="drv-step-input" value={m.note || ""} maxLength={120} onChange={(e) => onUbah(m.id, { note: e.target.value })} placeholder="Keterangan, cth: cat tergores 5 cm" aria-label={`Keterangan tanda ${i + 1}`} data-testid={`bk-ket-${i + 1}`} />
        </div>
      ))}
    </div>
  );
}
