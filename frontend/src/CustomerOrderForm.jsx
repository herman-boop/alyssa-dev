import { cloneElement, useEffect, useMemo, useRef, useState } from "react";
import axios from "axios";
import { AlertCircle, ArrowLeft, ArrowRight, Check, CheckCircle2, ChevronDown, ChevronUp, Clock, Copy, Flag, MapPin, MessageCircle, Package, Plus, Send, Trash2, Truck, User } from "lucide-react";
import OrderTipe from "./OrderTipe";
import { IK, Merek, TombolTema } from "./PelangganUi";
import { useVehicleTypes, shortVehicleLabel } from "./VehicleSketches";
import "./Order.css";

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
const API = `${BACKEND_URL}/api`;

const STEPS = [
  { key: "kendaraan", label: "Unit", judul: "Apa yang mau dikirim?", sub: "Pilih kategori, lalu lengkapi data unit atau barangnya." },
  { key: "rute", label: "Rute", judul: "Dari mana ke mana?", sub: "Kota asal dan kota tujuan pengiriman." },
  { key: "lokasi", label: "Lokasi", judul: "Penjemputan dan tujuan", sub: "Boleh dikosongkan dulu kalau belum pasti. Tim kami akan mengonfirmasi." },
  { key: "konfirmasi", label: "Ringkasan", judul: "Data pemesan dan ringkasan", sub: "Periksa lagi sebelum pesanan dikirim." },
];
const KONDISI_OPTIONS = ["Bekas", "Baru"];
const ASURANSI = ["Perlu", "Tidak perlu"];
const MAX_UNITS = 20;     // sama dengan batas backend per pengiriman form
const MAX_CATATAN = 400;  // sisa ruang catatan 500 karakter dipakai No. PO dan asuransi
const emptyUnit = () => ({ vehicle_type: "", tipe_model: "", nopol: "", no_rangka: "", warna: "", kondisi: "", catatan: "" });
const strip = (v) => String(v == null ? "" : v).trim() || "-";
const tglId = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v || "") ? v.split("-").reverse().join("/") : "");

/* No. PO dan asuransi belum punya kolom sendiri di pesanan, jadi dititipkan di awal catatan supaya admin tetap membacanya. */
export const susunCatatan = (d) => [d.no_po.trim() && `NO. PO: ${d.no_po.trim()}`, d.asuransi && `ASURANSI: ${d.asuransi.toUpperCase()}`, d.catatan.trim()].filter(Boolean).join(" | ").slice(0, 500);

/* Aturan wajib isi per langkah. id = elemen yang difokuskan. */
export function kesalahan(step, d, jenis) {
  const e = {};
  if (step === 0) {
    if (jenis === "cargo") { if (!d.isi_kiriman.trim()) e["isi_kiriman"] = "Isi nama atau jenis barangnya."; }
    else d.units.forEach((u, i) => { if (!u.vehicle_type) e[`u${i}-tipe`] = "Pilih tipe kendaraan."; if (!u.kondisi) e[`u${i}-kondisi`] = "Pilih kondisi unit, karena dicatat di berita acara serah terima."; });
  }
  if (step === 1) { if (!d.asal_kota.trim()) e.asal_kota = "Isi kota asal."; if (!d.tujuan_kota.trim()) e.tujuan_kota = "Isi kota tujuan."; }
  if (step === 3) { if (!d.customer_nama.trim()) e.customer_nama = "Isi nama atau perusahaan."; if (!d.customer_hp.trim()) e.customer_hp = "Isi nomor HP atau WhatsApp."; }
  return e;
}

const Salah = ({ id, teks }) => (teks ? <div className="of-salah" id={id}><AlertCircle size={16} strokeWidth={2} aria-hidden="true" />{teks}</div> : null);
function Field({ id, label, wajib, hint, full, err, children }) {
  return (
    <div className={`of-field${full ? " of-full" : ""}`}>
      <label htmlFor={id}>{label}{!wajib && <i> (opsional)</i>}</label>
      {cloneElement(children, { id, className: "of-inp", "aria-required": wajib || undefined, "aria-invalid": err ? true : undefined, "aria-describedby": err ? `${id}-salah` : hint ? `${id}-ket` : undefined })}
      {hint && <div className="of-hint" id={`${id}-ket`}>{hint}</div>}
      <Salah id={`${id}-salah`} teks={err} />
    </div>);
}
function Pilihan({ id, label, wajib, opsi, value, onPilih, err, testid, bisaKosong }) {
  return (
    <div className="of-field"><span className="of-lbl" id={`${id}-lbl`}>{label}{!wajib && <i> (opsional)</i>}</span>
      <div className={`of-pilih${err ? " salah" : ""}`} role="radiogroup" aria-labelledby={`${id}-lbl`} aria-describedby={err ? `${id}-salah` : undefined} data-testid={testid}>
        {opsi.map((k, n) => <button key={k} id={n ? undefined : id} type="button" role="radio" aria-checked={value === k} onClick={() => onPilih(bisaKosong && value === k ? "" : k)}>{k}</button>)}
      </div><Salah id={`${id}-salah`} teks={err} /></div>);
}
const SRow = ({ k, v }) => <div className="of-srow"><dt>{k}</dt><dd>{typeof v === "string" || v == null ? strip(v) : v}</dd></div>;

function Rincian({ d, jenis, lengkap }) {
  const jadwal = [tglId(d.pickup_date), d.pickup_time].filter(Boolean).join(" "), gab = (...xs) => xs.map((x) => String(x || "").trim()).filter(Boolean).join(", ");
  return (
    <dl className="of-dl" data-testid="ord-rincian">
      {jenis === "kendaraan" ? <><SRow k="Total unit" v={`${d.units.length} unit`} />{d.units.map((u, i) => <SRow key={i} k={`Unit ${i + 1}`} v={gab(shortVehicleLabel(u.vehicle_type), u.tipe_model, u.nopol, u.warna, u.kondisi)} />)}</>
        : <><SRow k="Barang" v={d.isi_kiriman} /><SRow k="Ukuran (cm)" v={d.panjang || d.lebar || d.tinggi ? [d.panjang, d.lebar, d.tinggi].map(strip).join(" x ") : ""} /></>}
      {(lengkap || d.jumlah_colly) && <SRow k="Jumlah colly" v={d.jumlah_colly} />}
      <SRow k="Asal" v={gab(d.asal_kota, d.asal_alamat)} /><SRow k="Tujuan" v={gab(d.tujuan_kota, d.tujuan_alamat)} />
      <SRow k="Jadwal jemput" v={jadwal} />
      {lengkap && <><SRow k="PIC jemput" v={gab(d.pickup_pic, d.pickup_hp)} /><SRow k="Penerima" v={gab(d.delivery_pic, d.delivery_hp)} /></>}
      <SRow k="Asuransi" v={d.asuransi} /><SRow k="No. PO" v={d.no_po} />
    </dl>);
}

export default function CustomerOrderForm() {
  const { types: vehicleTypes } = useVehicleTypes();
  const [step, setStep] = useState(0);
  const [shipmentType, setShipmentType] = useState("kendaraan"); // "kendaraan" | "cargo"
  const [data, setData] = useState({
    vehicle_type: "", nopol: "", warna: "", tahun: "", km: "", kondisi: "", no_rangka: "",
    panjang: "", lebar: "", tinggi: "", isi_kiriman: "", jumlah_colly: "",
    asal_kota: "", asal_alamat: "", pickup_date: "", pickup_time: "", pickup_pic: "", pickup_hp: "",
    tujuan_kota: "", tujuan_alamat: "", delivery_pic: "", delivery_hp: "",
    customer_nama: "", customer_hp: "", customer_email: "", catatan: "", no_po: "", asuransi: "",
    units: [emptyUnit()],
  });
  const [openUnit, setOpenUnit] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [files, setFiles] = useState([]);
  const [dicek, setDicek] = useState(false);      // kesalahan baru ditampilkan setelah tombol Lanjut/Kirim ditekan
  const [ringkas, setRingkas] = useState(false);
  const judulRef = useRef(null), awal = useRef(true);

  // Semua isian teks otomatis KAPITAL, kecuali email dan nilai pilihan yang harus persis cocok.
  const upc = (k, v) => (typeof v === "string" && !["customer_email", "vehicle_type", "kondisi", "asuransi"].includes(k) ? v.toUpperCase() : v);
  const set = (k, v) => setData((d) => ({ ...d, [k]: upc(k, v) }));
  const setUnit = (i, k, v) => setData((d) => ({ ...d, units: d.units.map((u, x) => (x === i ? { ...u, [k]: upc(k, v) } : u)) }));
  const penuh = data.units.length >= MAX_UNITS;
  const addUnit = () => { if (penuh) return; setData((d) => ({ ...d, units: [...d.units, emptyUnit()] })); setOpenUnit(data.units.length); setDicek(false); };
  // Salinan tanpa nopol dan no. rangka, karena keduanya milik satu kendaraan saja.
  const salinUnit = (i) => { if (penuh) return; setData((d) => ({ ...d, units: [...d.units.slice(0, i + 1), { ...d.units[i], nopol: "", no_rangka: "" }, ...d.units.slice(i + 1)] })); setOpenUnit(i + 1); };
  const removeUnit = (i) => {
    const u = data.units[i];
    if (data.units.length <= 1 || ((u.vehicle_type || u.nopol || u.no_rangka) && !window.confirm(`Hapus Unit ${i + 1}?`))) return;
    setData((d) => ({ ...d, units: d.units.filter((_, x) => x !== i) }));
    setOpenUnit((o) => (o === i ? Math.max(0, i - 1) : o > i ? o - 1 : o));
  };

  const salah = useMemo(() => (dicek ? kesalahan(step, data, shipmentType) : {}), [dicek, step, data, shipmentType]);
  useEffect(() => { if (awal.current) { awal.current = false; return; } window.scrollTo(0, 0); judulRef.current?.focus(); }, [step]);
  const pindah = (n) => { setDicek(false); setError(""); setRingkas(false); setStep(n); };
  const tunjuk = (e) => {
    const id = Object.keys(e)[0], m = id.match(/^u(\d+)-/);
    setDicek(true); if (m) setOpenUnit(Number(m[1]));
    setTimeout(() => { const el = document.getElementById(id); el?.focus({ preventScroll: true }); el?.scrollIntoView({ block: "center" }); }, 60);
  };
  const goNext = () => { const e = kesalahan(step, data, shipmentType); if (Object.keys(e).length) tunjuk(e); else pindah(step + 1); };

  const submit = async () => {
    for (let n = 0; n < STEPS.length; n += 1) {
      const e = kesalahan(n, data, shipmentType);
      if (Object.keys(e).length) { if (n !== step) setStep(n); tunjuk(e); return; }
    }
    setError(""); setSubmitting(true);
    try {
      // Kondisi order (dipakai BASTK) diambil dari unit pertama; wajib dipilih, tidak ada bawaan diam-diam.
      const { no_po, asuransi, ...isi } = data;
      const payload = { ...isi, catatan: susunCatatan(data), kondisi: shipmentType === "kendaraan" ? data.units[0].kondisi : "", units: shipmentType === "kendaraan" ? data.units : [] };
      const r = await axios.post(`${API}/orders`, payload);
      // Backend memecah tiap unit jadi PO terpisah, jadi berkas diunggah ke semua order.
      const orderIds = (r.data?.orders_created && r.data.orders_created.length) ? r.data.orders_created : (r.data?.order_id ? [r.data.order_id] : []);
      for (const orderId of orderIds) {
        for (const f of files) {
          try { const fd = new FormData(); fd.append("file", f); await axios.post(`${API}/orders/${orderId}/attachment`, fd); } catch (_) { /* pesanan tetap jadi walau satu berkas gagal */ }
        }
      }
      setResult(r.data);
    } catch (e) {
      const d = e?.response?.data?.detail;
      setError(typeof d === "string" ? d : "Gagal mengirim pesanan. Periksa koneksi lalu coba lagi.");
    } finally { setSubmitting(false); }
  };

  const addAnother = () => {
    // Hanya data kendaraan yang dikosongkan; asal, tujuan, dan pemesan tetap.
    setData((d) => ({ ...d, vehicle_type: "", nopol: "", warna: "", tahun: "", km: "", kondisi: "", no_rangka: "", panjang: "", lebar: "", tinggi: "", isi_kiriman: "", jumlah_colly: "", units: [emptyUnit()] }));
    setOpenUnit(0); setShipmentType("kendaraan"); setFiles([]); setResult(null); setDicek(false); setStep(0);
  };

  if (result) return <SuccessScreen order={result} prevData={data} onAddAnother={addAnother} />;
  const kar = data.units.length, rute = data.asal_kota.trim() || data.tujuan_kota.trim() ? `${strip(data.asal_kota)} → ${strip(data.tujuan_kota)}` : "Rute -";
  const inp = (k, extra = {}) => ({ value: data[k], onChange: (e) => set(k, e.target.value), ...extra });
  const angka = (k, pola, extra) => ({ value: data[k], onChange: (e) => set(k, e.target.value.replace(pola, "")), ...extra });

  return (
    <div className="plg of-root" data-testid="ord-root">
      <div className="of-atas"><div className="of-w">
        <header className="of-hdr"><Merek size={42} /><TombolTema /></header>
        <ol className="of-steps" aria-label="Langkah pemesanan" data-testid="ord-stepper">
          {STEPS.map((s, i) => <li key={s.key} className={i === step ? "kini" : i < step ? "beres" : ""}><button type="button" disabled={i >= step || submitting} aria-current={i === step ? "step" : undefined} onClick={() => pindah(i)} data-testid={`ord-step-${s.key}`}>{i < step && <Check size={15} strokeWidth={2.4} aria-hidden="true" />}{s.label}</button></li>)}
        </ol>
      </div></div>

      <main className="of-w of-isi">
        <h1 ref={judulRef} tabIndex={-1}>{STEPS[step].judul}</h1><p className="of-sub">{STEPS[step].sub}</p>
        {error && <div className="of-gagal" role="alert" data-testid="ord-error"><AlertCircle {...IK} />{error}</div>}

        {step === 0 && (<div data-testid="ord-card-kendaraan">
          <div className="of-kat" role="radiogroup" aria-label="Kategori kiriman">
            {[["kendaraan", Truck, "Kendaraan / Alat Berat", "Mobil, truk, motor, excavator, dan sejenisnya"], ["cargo", Package, "Cargo / Barang", "Barang umum yang dikemas atau dipalet"]].map(([k, Ik, a, b]) => (
              <button key={k} type="button" role="radio" aria-checked={shipmentType === k} onClick={() => { setShipmentType(k); setDicek(false); }} data-testid={`ord-shiptype-${k}`}><Ik size={26} strokeWidth={1.6} aria-hidden="true" /><b>{a}</b><small>{b}</small>{shipmentType === k && <CheckCircle2 className="cek" size={22} strokeWidth={1.9} aria-hidden="true" />}</button>))}
          </div>

          {shipmentType === "kendaraan" && (<div data-testid="ord-units">
            {data.units.map((u, i) => {
              const open = openUnit === i, eT = salah[`u${i}-tipe`], eK = salah[`u${i}-kondisi`], fld = (k, label, ph, extra = {}) => <Field id={`u${i}-${k}`} label={label} full={extra.full}><input type="text" value={u[k]} onChange={(e) => setUnit(i, k, e.target.value)} placeholder={ph} autoComplete="off" data-testid={extra.t || `ord-${k}-${i}`} /></Field>;
              return (
                <section key={i} className={`of-unit${eT || eK ? " salah" : ""}`} data-testid={`ord-unit-${i}`}>
                  <div className="of-unit-hd">
                    <button type="button" className="of-unit-tg" aria-expanded={open} onClick={() => setOpenUnit(open ? -1 : i)} data-testid={`ord-unit-toggle-${i}`}><span><b>Unit {i + 1}</b><small>{[shortVehicleLabel(u.vehicle_type), u.nopol, u.kondisi].filter(Boolean).join(", ") || "Belum diisi"}</small></span><ChevronDown {...IK} /></button>
                    <button type="button" className="p-ikon" onClick={() => salinUnit(i)} disabled={penuh} aria-label={`Duplikat Unit ${i + 1}`} title="Duplikat unit" data-testid={`ord-unit-copy-${i}`}><Copy {...IK} /></button>
                    {kar > 1 && <button type="button" className="p-ikon" onClick={() => removeUnit(i)} aria-label={`Hapus Unit ${i + 1}`} title="Hapus unit" data-testid={`ord-unit-remove-${i}`}><Trash2 {...IK} /></button>}
                  </div>
                  {open && (<div className="of-unit-isi of-grid">
                    <div className="of-field of-full"><span className="of-lbl">Tipe kendaraan</span>
                      <OrderTipe key={`${i}-${kar}`} i={i} types={vehicleTypes} value={u.vehicle_type} onPilih={(v) => setUnit(i, "vehicle_type", v)} salah={!!eT} idSalah={`u${i}-tipe-salah`} /><Salah id={`u${i}-tipe-salah`} teks={eT} /></div>
                    <Pilihan id={`u${i}-kondisi`} label="Kondisi" wajib opsi={KONDISI_OPTIONS} value={u.kondisi} onPilih={(v) => setUnit(i, "kondisi", v)} err={eK} testid={`ord-kondisi-${i}`} />
                    {fld("tipe_model", "Tipe / model", "Contoh: Dozer D6R XL", { t: `ord-tipe-model-${i}` })}
                    {fld("nopol", "No. polisi", "B 1234 ABC")}
                    {fld("no_rangka", "No. rangka", "MHFE1CD1XXXXX", { t: `ord-rangka-${i}` })}
                    {fld("warna", "Warna", "Hitam")}
                    {fld("catatan", "Catatan unit", "Contoh: kunci ada di dalam kabin", { t: `ord-unit-catatan-${i}` })}
                  </div>)}
                </section>);
            })}
            <button type="button" className="p-btn of-tambah" onClick={addUnit} disabled={penuh} data-testid="ord-add-unit"><Plus {...IK} />Tambah Unit</button>
            {penuh && <div className="of-hint">Maksimal {MAX_UNITS} unit lewat form ini. Lebih dari itu, hubungi admin kami.</div>}
          </div>)}

          <div className="of-kartu" style={{ marginTop: 14 }}><div className="of-grid">
            {shipmentType === "cargo" && (<>
              <Field id="isi_kiriman" label="Isi kiriman" wajib full err={salah.isi_kiriman} hint="Tercetak di Surat Jalan."><input type="text" {...inp("isi_kiriman")} maxLength={200} placeholder="Contoh: 5 dus mesin cuci" data-testid="ord-isi-kiriman" /></Field>
              {[["panjang", "Panjang (cm)", "120"], ["lebar", "Lebar (cm)", "80"], ["tinggi", "Tinggi (cm)", "100"]].map(([k, l, ph]) => <Field key={k} id={k} label={l}><input type="text" {...angka(k, /[^0-9.]/g, { inputMode: "decimal", placeholder: ph })} data-testid={`ord-${k}`} /></Field>)}
            </>)}
            <Field id="jumlah_colly" label="Jumlah colly" hint="Jumlah kemasan atau koli, tercetak di Surat Jalan."><input type="text" {...angka("jumlah_colly", /[^0-9]/g, { inputMode: "numeric", placeholder: "Contoh: 3" })} data-testid="ord-jumlah-colly" /></Field>
          </div></div>
        </div>)}

        {step === 1 && (<div className="of-kartu of-rute" data-testid="ord-card-rute">
          <Field id="asal_kota" label="Kota asal" wajib err={salah.asal_kota}><input type="text" {...inp("asal_kota")} placeholder="Jakarta" data-testid="ord-asal-kota" /></Field>
          <Field id="tujuan_kota" label="Kota tujuan" wajib err={salah.tujuan_kota}><input type="text" {...inp("tujuan_kota")} placeholder="Surabaya" data-testid="ord-tujuan-kota" /></Field>
        </div>)}

        {step === 2 && (<>
          <section className="of-kartu" data-testid="ord-card-asal"><h2><MapPin {...IK} />Penjemputan di {strip(data.asal_kota)}</h2><div className="of-grid">
            <Field id="asal_alamat" label="Nama jalan dan kecamatan" full hint={`Alamat detail ditanyakan driver di lokasi. ${data.asal_alamat.length}/60`}><textarea rows={2} maxLength={60} {...inp("asal_alamat")} placeholder="Jl. Sudirman, Kec. Tebet" data-testid="ord-asal-alamat" /></Field>
            <p className="of-info of-full"><Clock {...IK} /><span>Kapan driver harus sampai di lokasi jemput? Kalau belum pasti, isi perkiraannya.</span></p>
            <Field id="pickup_date" label="Tanggal jemput"><input type="date" {...inp("pickup_date")} data-testid="ord-pickup-date" /></Field>
            <Field id="pickup_time" label="Jam jemput"><input type="time" {...inp("pickup_time")} data-testid="ord-pickup-time" /></Field>
            <Field id="pickup_pic" label="PIC penjemputan"><input type="text" {...inp("pickup_pic")} placeholder="Bpk. Andi" data-testid="ord-pickup-pic" /></Field>
            <Field id="pickup_hp" label="No. HP PIC"><input type="tel" {...inp("pickup_hp")} placeholder="0818xxxxxxxx" data-testid="ord-pickup-hp" /></Field>
          </div></section>
          <section className="of-kartu" data-testid="ord-card-tujuan"><h2><Flag {...IK} />Tujuan di {strip(data.tujuan_kota)}</h2><div className="of-grid">
            <Field id="tujuan_alamat" label="Nama jalan dan kecamatan" full hint={`Alamat detail ditanyakan driver di lokasi. ${data.tujuan_alamat.length}/60`}><textarea rows={2} maxLength={60} {...inp("tujuan_alamat")} placeholder="Jl. Pemuda, Kec. Gubeng" data-testid="ord-tujuan-alamat" /></Field>
            <Field id="delivery_pic" label="PIC penerima"><input type="text" {...inp("delivery_pic")} placeholder="Ibu Siti" data-testid="ord-delivery-pic" /></Field>
            <Field id="delivery_hp" label="No. HP penerima"><input type="tel" {...inp("delivery_hp")} placeholder="0818xxxxxxxx" data-testid="ord-delivery-hp" /></Field>
          </div></section>
        </>)}

        {step === 3 && (<div data-testid="ord-card-konfirmasi">
          <section className="of-kartu"><h2><User {...IK} />Data pemesan</h2><div className="of-grid">
            <Field id="customer_nama" label="Nama / PT" wajib err={salah.customer_nama}><input type="text" {...inp("customer_nama")} autoComplete="organization" placeholder="PT Logistik Jaya" data-testid="ord-customer-nama" /></Field>
            <Field id="customer_hp" label="No. HP / WhatsApp" wajib err={salah.customer_hp} hint="Kode resi dikirim ke nomor ini."><input type="tel" {...inp("customer_hp")} autoComplete="tel" placeholder="0818xxxxxxxx" data-testid="ord-customer-hp" /></Field>
            <Field id="customer_email" label="Email"><input type="email" {...inp("customer_email")} autoComplete="email" placeholder="purchasing@perusahaan.com" data-testid="ord-customer-email" /></Field>
            <Field id="no_po" label="No. PO perusahaan"><input type="text" {...inp("no_po")} maxLength={50} placeholder="Contoh: 012/PO/XII/2026" data-testid="ord-no-po" /></Field>
            <Pilihan id="asuransi" label="Asuransi" opsi={ASURANSI} value={data.asuransi} onPilih={(v) => set("asuransi", v)} testid="ord-asuransi" bisaKosong />
            <Field id="catatan" label="Catatan tambahan" full hint={`${data.catatan.length}/${MAX_CATATAN}`}><textarea rows={3} maxLength={MAX_CATATAN} {...inp("catatan")} placeholder="Contoh: tolong dijemput sore, kunci ada di security." data-testid="ord-catatan" /></Field>
            <Field id="berkas" label="Berkas atau foto" full hint={files.length ? files.map((f) => f.name).join(", ") : "PDF atau foto, misalnya STNK atau surat jalan. Boleh lebih dari satu."}><input type="file" multiple accept=".pdf,image/*" onChange={(e) => setFiles(Array.from(e.target.files || []))} data-testid="ord-berkas" /></Field>
          </div></section>
          <section className="of-kartu"><h2>Ringkasan pesanan</h2><Rincian d={data} jenis={shipmentType} lengkap /></section>
        </div>)}
      </main>

      <div className="of-bawah"><div className="of-w">
        {step < 3 && (<>
          {ringkas && <div className="of-ring-isi" id="ord-ring"><Rincian d={data} jenis={shipmentType} /></div>}
          <button type="button" className="of-ring" aria-expanded={ringkas} aria-controls="ord-ring" onClick={() => setRingkas((r) => !r)} data-testid="ord-ringkas"><b>{shipmentType === "kendaraan" ? `${kar} unit` : "Cargo"}</b><span>{rute}</span><ChevronUp {...IK} /></button>
        </>)}
        <div className="of-nav">
          <button type="button" className="p-btn" onClick={() => pindah(step - 1)} disabled={step === 0 || submitting} data-testid="ord-btn-prev"><ArrowLeft {...IK} />Kembali</button>
          {step < 3 ? <button type="button" className="p-btn p-btn--u" onClick={goNext} data-testid="ord-btn-next">Lanjut<ArrowRight {...IK} /></button>
            : <button type="button" className="p-btn p-btn--u" onClick={submit} disabled={submitting} data-testid="ord-btn-submit">{submitting ? <><span className="of-putar" />Mengirim…</> : <><Send {...IK} />Kirim pesanan</>}</button>}
        </div>
      </div></div>
    </div>);
}

function SuccessScreen({ order, prevData, onAddAnother }) {
  const judul = useRef(null);
  useEffect(() => { window.scrollTo(0, 0); judul.current?.focus(); }, []);
  const orderIds = (order.orders_created && order.orders_created.length) ? order.orders_created : [order.order_id];
  const resiText = orderIds.join(", ");
  const trackUrl = `${window.location.origin}/?track=${order.order_id}`;

  // Status pengiriman WhatsApp — polling ringan sampai bukan "belum_dikirim".
  const [wa, setWa] = useState({ wa_status: order.wa_status || "belum_dikirim", wa_to_masked: order.wa_to_masked || "", wa_valid: order.wa_valid !== false });
  const [copied, setCopied] = useState(false);
  const [resending, setResending] = useState(false);

  useEffect(() => {
    let tries = 0, stop = false, timer;
    const poll = async () => {
      tries += 1;
      try {
        const r = await axios.get(`${API}/orders/${order.order_id}/wa-status`);
        if (stop) return;
        setWa((w) => ({ ...w, ...r.data }));
        if (r.data?.wa_status && r.data.wa_status !== "belum_dikirim") return; // selesai
      } catch (_) { /* diamkan */ }
      if (!stop && tries < 8) timer = setTimeout(poll, 3000);
    };
    poll();
    return () => { stop = true; if (timer) clearTimeout(timer); };
  }, [order.order_id]);

  const copyResi = async () => {
    try { await navigator.clipboard.writeText(resiText); setCopied(true); setTimeout(() => setCopied(false), 1800); }
    catch (_) { /* clipboard diblok — abaikan */ }
  };

  const resendWa = async () => {
    setResending(true);
    try {
      // Kirim ulang ke SEMUA PO yang dibuat (nomor sama, tersimpan di backend)
      let last = null;
      for (const oid of orderIds) {
        try { const r = await axios.post(`${API}/orders/${oid}/resend-wa`); last = r.data; } catch (_) {}
      }
      if (last) setWa((w) => ({ ...w, ...last }));
    } finally { setResending(false); }
  };

  const tujuan = wa.wa_to_masked || "nomor Anda", s = wa.wa_status;
  const waTeks = !wa.wa_valid ? "Nomor WhatsApp tidak valid, jadi kode resi tidak terkirim. Simpan kode resi di bawah."
    : s === "terkirim" || s === "dikirim_ulang" ? `Kode resi sudah dikirim ke ${tujuan} lewat WhatsApp.`
      : s === "gagal" ? `Gagal mengirim WhatsApp ke ${tujuan}. Silakan kirim ulang.` : `Mengirim kode resi ke ${tujuan} lewat WhatsApp…`;
  const waSalah = !wa.wa_valid || s === "gagal";

  return (
    <div className="plg of-root">
      <div className="of-atas"><div className="of-w"><header className="of-hdr"><Merek size={42} /><TombolTema /></header></div></div>
      <main className="of-w of-ok" data-testid="ord-success">
        <CheckCircle2 size={44} strokeWidth={1.5} aria-hidden="true" />
        <h1 ref={judul} tabIndex={-1}>Pesanan berhasil dikirim</h1>
        <p className="of-sub">Tim kami menghubungi Anda dalam 1x24 jam untuk konfirmasi jadwal penjemputan.</p>
        <section className="of-kartu"><h2>Detail pesanan</h2><dl className="of-dl">
          {order.jumlah_pesanan > 1 && <SRow k="Jumlah PO" v={<span data-testid="ord-success-count">{order.jumlah_pesanan} PO terpisah (1 unit per PO)</span>} />}
          <SRow k="Kode resi" v={<span className="of-mono" data-testid="ord-success-id">{resiText}</span>} />
          <SRow k="Status" v={order.status} /><SRow k="Rute" v={`${strip(order.asal_kota)} → ${strip(order.tujuan_kota)}`} /><SRow k="Kontak" v={[order.customer_nama, order.customer_hp].filter(Boolean).join(", ")} />
        </dl></section>
        <section className="of-kartu" data-testid="ord-success-wa">
          <p className="of-wa" role="status" style={waSalah ? { color: "var(--p-salah)" } : undefined} data-testid="ord-wa-status"><MessageCircle {...IK} />{waTeks}</p>
          <div className="of-aksi">
            <button type="button" className="p-btn" onClick={copyResi} data-testid="ord-copy-resi">{copied ? <Check {...IK} /> : <Copy {...IK} />}{copied ? "Tersalin" : "Salin kode resi"}</button>
            <a className="p-btn" href={trackUrl} target="_blank" rel="noreferrer" data-testid="ord-open-track"><MapPin {...IK} />Buka pelacakan</a>
            <button type="button" className="p-btn" onClick={resendWa} disabled={resending || !wa.wa_valid} data-testid="ord-resend-wa"><Send {...IK} />{resending ? "Mengirim…" : "Kirim ulang WhatsApp"}</button>
          </div>
        </section>
        {onAddAnother && (<section className="of-kartu"><h2>Kirim kendaraan lain?</h2><p className="of-sub" style={{ margin: 0 }}>Rute {strip(prevData?.asal_kota)} → {strip(prevData?.tujuan_kota)} dan data pemesan masih tersimpan.</p>
          <div className="of-aksi"><button type="button" className="p-btn" onClick={onAddAnother} data-testid="ord-success-lagi"><Plus {...IK} />Tambah ke rute yang sama</button></div></section>)}
        <div className="of-aksi">
          <a className="p-btn p-btn--u" href={`/status/${order.order_id}`} data-testid="ord-success-status">Cek status pesanan</a>
          <a className="p-btn" href="?order=1" data-testid="ord-success-new">Pesanan baru, rute lain</a>
        </div>
        <p className="of-hint" style={{ marginTop: 18 }}>Butuh bantuan? Hubungi 0818 631 135.</p>
      </main>
    </div>);
}
