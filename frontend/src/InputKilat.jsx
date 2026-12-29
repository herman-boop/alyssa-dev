/* Input Kilat di tab Pesanan: pelanggan, rute, unit. Tiga kali Enter = PO jadi. Aturan bacanya di kilatBaca.js. */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import axios from "axios";
import { bacaUnit, saranPelanggan, saranRute } from "./kilatBaca";
import { guessSketchType } from "./VehicleSketches";
import "./InputKilat.css";

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;
const LANGKAH = [["Pelanggan", "Ketik nama, cth: runa"], ["Rute", "Cth: jkt mks"], ["Unit", "Cth: xpander B 2345 BCD, atau 3 xpander"]];
const MAKS = 20;
const kunciBaru = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

export default function InputKilat({ headers, vehicleTypes, onJadi }) {
  const [saran, setSaran] = useState(null), [gagalMuat, setGagalMuat] = useState(false);
  const [langkah, setLangkah] = useState(0), [ketik, setKetik] = useState(""), [sorot, setSorot] = useState(0);
  const [plg, setPlg] = useState(null), [rute, setRute] = useState(null);
  const [sibuk, setSibuk] = useState(false), [salah, setSalah] = useState(""), [kembar, setKembar] = useState(null), [jadi, setJadi] = useState(null);
  const inp = useRef(null), kunci = useRef(kunciBaru()), jalan = useRef(false);

  const muat = useCallback(() => { axios.get(`${API}/admin/orders/kilat-saran`, { headers }).then((r) => { setSaran(r.data); setGagalMuat(false); }).catch(() => setGagalMuat(true)); }, [headers]);
  useEffect(() => { muat(); }, [muat]);

  const pilihan = useMemo(() => (langkah === 0 ? saranPelanggan(saran?.pelanggan || [], ketik) : langkah === 1 ? saranRute(plg, ketik, saran?.kota || []) : []), [langkah, ketik, saran, plg]);
  const units = useMemo(() => (langkah === 2 ? bacaUnit(ketik, vehicleTypes, guessSketchType) : []), [langkah, ketik, vehicleTypes]);
  const pilih = Math.min(sorot, Math.max(0, pilihan.length - 1));

  const ke = (n, isi = "") => { setLangkah(n); setKetik(isi); setSorot(0); setSalah(""); setKembar(null); setTimeout(() => inp.current?.focus(), 0); };
  const ambil = (p) => { if (langkah === 0) { setPlg(p); setRute(null); setJadi(null); ke(1); } else { setRute(p); ke(2); } };

  const simpan = async (tetap = false) => {
    if (jalan.current) return;
    if (!units.length) { setSalah("Ketik unitnya dulu, cth: xpander B 2345 BCD"); return; }
    if (units.length > MAKS) { setSalah(`Maksimal ${MAKS} unit sekali simpan. Sekarang ${units.length}.`); return; }
    jalan.current = true; setSibuk(true); setSalah("");
    try {
      const r = await axios.post(`${API}/admin/orders/kilat`, { kunci: kunci.current, customer_nama: plg.nama, customer_hp: plg.hp || "", asal_kota: rute.asal, tujuan_kota: rute.tujuan, units, tetap_simpan: tetap }, { headers });
      setJadi({ kunci: kunci.current, n: r.data.order_ids.length, nama: r.data.customer_nama, rute });
      kunci.current = kunciBaru(); setPlg(null); setRute(null); ke(0); muat(); onJadi();
    } catch (e) {
      const d = e?.response?.data?.detail;
      if (d?.kembar) setKembar(d.kembar); else setSalah(typeof d === "string" ? d : "Belum tersimpan. Periksa koneksi, lalu tekan Enter lagi. PO tidak akan dobel.");
    } finally { jalan.current = false; setSibuk(false); }
  };
  const batalkan = async () => {
    setSibuk(true);
    try { const r = await axios.post(`${API}/admin/orders/kilat/batal`, { kunci: jadi.kunci }, { headers }); setJadi({ ...jadi, batal: r.data.dibatalkan }); onJadi(); }
    catch (e) { const d = e?.response?.data?.detail; setSalah(typeof d === "string" ? d : "Gagal membatalkan. Coba lagi."); } finally { setSibuk(false); }
  };

  const tombol = (e) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { if (pilihan.length) { e.preventDefault(); setSorot((pilih + (e.key === "ArrowDown" ? 1 : pilihan.length - 1)) % pilihan.length); } }
    else if (e.key === "Enter") {
      e.preventDefault(); if (e.repeat || sibuk) return;   // Enter yang ditahan tidak melompati langkah
      if (langkah === 2) { if (!kembar) simpan(); }
      else if (langkah === 0 && !ketik.trim()) setSalah("Ketik nama pelanggan dulu.");
      else if (pilihan[pilih]) ambil(pilihan[pilih]);
      else setSalah("Tulis kota asal dan tujuan, cth: jkt mks");
    } else if ((e.key === "Escape" || (e.key === "Backspace" && !ketik)) && langkah > 0) { e.preventDefault(); ke(langkah - 1, langkah === 1 ? plg.nama : ""); }
  };
  const tampil = langkah < 2 && (langkah === 1 || ketik.trim()) ? pilihan : [];

  return (
    <section className="ik" aria-labelledby="ik-j" data-testid="input-kilat">
      <div className="ik-atas"><h2 id="ik-j">Input Kilat</h2><p>Pelanggan, rute, unit. Tiga kali Enter, PO jadi. Pelanggan tidak dikirimi WhatsApp.</p></div>
      <ol className="ik-langkah">
        {LANGKAH.map(([l], i) => { const isi = i === 0 ? plg?.nama : i === 1 && rute ? `${rute.asal} \u2192 ${rute.tujuan}` : ""; return (
          <li key={l} className={i === langkah ? "kini" : i < langkah ? "beres" : ""} aria-current={i === langkah ? "step" : undefined}>
            {i < langkah ? <button type="button" onClick={() => ke(i, i === 0 ? plg.nama : "")} aria-label={`Ubah ${l}: ${isi}`}><span>{l}</span><b>{isi}</b></button> : <div><span>{i + 1}. {l}</span></div>}
          </li>); })}
      </ol>
      <div className="ik-baris">
        <input ref={inp} value={ketik} onChange={(e) => { setKetik(e.target.value); setSorot(0); setSalah(""); setKembar(null); }} onKeyDown={tombol} placeholder={LANGKAH[langkah][1]} aria-label={LANGKAH[langkah][0]}
          role={langkah < 2 ? "combobox" : undefined} aria-expanded={langkah < 2 ? tampil.length > 0 : undefined} aria-controls={langkah < 2 ? "ik-list" : undefined} aria-activedescendant={tampil.length ? `ik-o${pilih}` : undefined} aria-describedby="ik-pesan"
          autoComplete="off" autoCorrect="off" spellCheck={false} enterKeyHint={langkah === 2 ? "done" : "next"} data-testid="ik-input" />
        <button type="button" className="ik-ok" disabled={sibuk || !!kembar} onClick={() => tombol({ key: "Enter", nativeEvent: {}, preventDefault() {} })} data-testid="ik-lanjut">{sibuk ? "Menyimpan…" : langkah === 2 ? (units.length > 1 ? `Buat ${units.length} PO` : "Buat PO") : "Lanjut"}</button>
      </div>
      {tampil.length > 0 && (
        <ul id="ik-list" role="listbox" aria-label={LANGKAH[langkah][0]} className="ik-list">
          {tampil.map((p, i) => (
            <li key={i} id={`ik-o${i}`} role="option" aria-selected={i === pilih} className={i === pilih ? "pilih" : ""} onMouseDown={(e) => e.preventDefault()} onClick={() => ambil(p)} data-testid={`ik-opsi-${i}`}>
              {langkah === 0 ? <><b>{p.nama}</b><span>{p.baru ? "Pelanggan baru" : p.jumlah ? `${p.jumlah} PO` : "Kontak"}</span></> : <><b>{p.asal} {"\u2192"} {p.tujuan}</b><span>{p.sering ? "Pernah dipakai" : p.baru.length ? `Kota baru: ${p.baru.join(", ")}` : ""}</span></>}
            </li>))}
        </ul>
      )}
      {langkah === 2 && units.length > 0 && (
        <ul className="ik-unit" data-testid="ik-unit">
          {units.slice(0, MAKS).map((u, i) => <li key={i}><span className="ik-n">{i + 1}</span><b>{u.vehicle_type || "Tipe belum dikenal"}</b>{u.tipe_model && <span>{u.tipe_model}</span>}<span>{u.nopol || (u.no_rangka ? "" : "Nopol menyusul")}</span>{u.no_rangka && <span>Rangka {u.no_rangka}</span>}{u.warna && <span>{u.warna}</span>}</li>)}
        </ul>
      )}
      <div id="ik-pesan" aria-live="polite">
        {salah && <p className="ik-salah" data-testid="ik-salah">{salah}</p>}
        {gagalMuat && <p className="ik-salah">Daftar pelanggan gagal dimuat. <button type="button" onClick={muat}>Muat ulang</button></p>}
        {kembar && (
          <div className="ik-kembar" data-testid="ik-kembar">
            <b>Unit ini masih ada di PO lain yang belum selesai:</b>
            <ul>{kembar.map((k, i) => <li key={i}>{k.nilai}: {k.order_id ? `${k.order_id}, ${k.customer_nama}` : "tertulis dua kali"}</li>)}</ul>
            <div><button type="button" className="ik-ok" onClick={() => { setKembar(null); inp.current?.focus(); }}>Perbaiki dulu</button><button type="button" className="ik-lain" disabled={sibuk} onClick={() => simpan(true)} data-testid="ik-tetap">Tetap buat PO</button></div>
          </div>)}
        {jadi && langkah === 0 && (
          <p className="ik-jadi" data-testid="ik-jadi">{jadi.batal ? `${jadi.batal} PO dibatalkan.` : <><span><b>{jadi.n} PO dibuat</b> untuk {jadi.nama}, {jadi.rute.asal} {"\u2192"} {jadi.rute.tujuan}.</span><button type="button" onClick={batalkan} disabled={sibuk} data-testid="ik-batal">Batalkan</button></>}</p>)}
      </div>
    </section>
  );
}
