/* Laporan Penjualan: "per Pelanggan" (1 unit = 1 baris) dan "Daftar" (1 invoice = 1 baris). Hanya membaca faktur dari Histori Dokumen
   (sudah tersaring entitas / pelanggan / tanggal); tidak mengubah data. Pratinjau dan semua ekspor lewat DokModal. */
import { useCallback, useEffect, useMemo, useState } from "react";
import DokModal, { STATUS_BAYAR } from "./DokModal";
import { getEntity } from "./docTheme";
import { susunKartu } from "./laporanPenjualan";
import { modelDaftarPenjualan, modelPenjualan } from "./modelLaporan";

const LS_META = "aal_laporan_meta_v1";                       // No. CIF & RM per pelanggan (belum ada di data, diisi di sini)
const loadMeta = () => { try { return JSON.parse(localStorage.getItem(LS_META) || "{}"); } catch { return {}; } };

export default function LaporanPenjualanModal({ docs, periode, helpers, ambilKontak, onClose }) {
  const kartuAll = useMemo(() => susunKartu(docs, helpers), [docs]);               // eslint-disable-line react-hooks/exhaustive-deps
  const [sel, setSel] = useState(kartuAll.length === 1 ? kartuAll[0].key : "__semua");
  const [mode, setMode] = useState("kartu");
  const [meta, setMeta] = useState(loadMeta);
  const [kontak, setKontak] = useState({});
  const tampil = useMemo(() => (sel === "__semua" ? kartuAll : kartuAll.filter((k) => k.key === sel)), [kartuAll, sel]);
  useEffect(() => {                                                                  // alamat pelanggan dari buku Kontak (gagal = tanpa alamat)
    let batal = false;
    (async () => {
      const hasil = {};
      for (const k of kartuAll) {
        if (batal || !ambilKontak) break;
        try { const c = await ambilKontak(k.nama); if (c && c.alamat) hasil[k.key] = c.alamat; } catch { /* tanpa alamat */ }
      }
      if (!batal && Object.keys(hasil).length) setKontak(hasil);
    })();
    return () => { batal = true; };
  }, [kartuAll]);                                                                    // eslint-disable-line react-hooks/exhaustive-deps
  const ubah = (p) => setMeta((m) => { const n = { ...m, [sel]: { ...(m[sel] || {}), ...p } }; try { localStorage.setItem(LS_META, JSON.stringify(n)); } catch { /* abaikan */ } return n; });
  const buat = useCallback((f) => {
    if (mode === "daftar") return modelDaftarPenjualan(tampil, { status: f.status, periode, pelanggan: tampil.length === 1 ? tampil[0].nama : "Semua pelanggan", entitas: getEntity((tampil[0] || {}).entityId) });
    const ms = tampil.map((k) => modelPenjualan(k, { status: f.status, periode, meta: { alamat: kontak[k.key], ...(meta[k.key] || {}) } }));
    const isi = ms.filter((m) => m.n); // pelanggan tanpa invoice pada filter ini tidak ikut dicetak
    if (ms.length > 1 && isi.length) { const hit = {}; ms.forEach((m) => Object.entries(m.hit).forEach(([k, v]) => { hit[k] = (hit[k] || 0) + v; })); return isi.map((m, i) => ({ ...m, hit: i ? {} : hit, ...(i ? {} : { berkas: `Laporan_Penjualan_Semua_Pelanggan${f.status === "semua" ? "" : f.status === "belum" ? "_Belum_Lunas" : "_Lunas"}` }) })); }
    return ms;
  }, [mode, tampil, periode, kontak, meta]);
  return (
    <DokModal judul={mode === "daftar" ? "Laporan Daftar Penjualan" : "Laporan Penjualan per Pelanggan"} buat={buat} status={STATUS_BAYAR} onClose={onClose}
      tambahan={<>
        <select value={mode} onChange={(e) => setMode(e.target.value)} aria-label="Jenis laporan" data-testid="lp-mode"><option value="kartu">Per pelanggan (rincian unit)</option><option value="daftar">Daftar invoice</option></select>
        {kartuAll.length > 1 && <select value={sel} onChange={(e) => setSel(e.target.value)} aria-label="Pelanggan" data-testid="lp-pilih-pelanggan"><option value="__semua">Semua pelanggan ({kartuAll.length})</option>{kartuAll.map((k) => <option key={k.key} value={k.key}>{k.nama} ({k.docs.length})</option>)}</select>}
        {mode === "kartu" && sel !== "__semua" && <><input style={{ width: 130 }} placeholder="No. CIF (opsional)" value={(meta[sel] || {}).cif || ""} onChange={(e) => ubah({ cif: e.target.value })} data-testid="lp-cif" /><input style={{ width: 110 }} placeholder="RM (opsional)" value={(meta[sel] || {}).rm || ""} onChange={(e) => ubah({ rm: e.target.value })} data-testid="lp-rm" /></>}
      </>} />
  );
}
