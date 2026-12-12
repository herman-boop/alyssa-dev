/* Tab Rekon-Audit (port dari Felis): unggah rekening koran BCA (PDF), riwayat impor, pencarian transaksi, dan
   menghubungkan transfer ke supplier. Transfer KELUAR yang dihubungkan langsung dicatat sebagai pembayaran supplier dan dibagi
   ke unit yang dicentang (bisa dimatikan = bukti saja). Biaya admin bank tidak bisa dihubungkan. Uang MASUK (pengembalian dana)
   hanya jadi bukti: tidak mengubah tagihan atau pembayaran supplier.
   Jawaban yang dicari: "supplier ini sudah saya transfer belum". Pencarian adalah alur utama; pencocokan tagihan & Audit Mekari
   masih di Felis (Tahap 3b). Laporan PDF dibuat di server dari filter yang SEDANG berlaku (bukan isian formulir yang belum dijalankan).

   Dua hal yang tidak boleh dilonggarkan:
   - Hasil KOSONG tidak pernah dinyatakan "belum dibayar": nama di keterangan bank sering berbeda dari nama resmi supplier.
   - Transaksi PEND (belum dibukukan BCA, tanpa tanggal) selalu dilaporkan di blok sendiri: filter tanggal membuangnya diam-diam. */
import { useCallback, useEffect, useRef, useState } from "react";
import axios from "axios";
import { periksaBatch, namaPeriode, namaBulan, MAKS_BERKAS, salinKeMemori, kirimDenganUlang, PESAN_KONEKSI_PUTUS } from "./rekonAuditBatch";

const API = (process.env.REACT_APP_BACKEND_URL || "") + "/api";
const FELIS = (process.env.REACT_APP_FELIS_URL || "https://felis-alyssa-production.up.railway.app").replace(/\/+$/, "");
const BATAS_MUATAN = 2000;   // pagar pencarian tanpa kata kunci di atas rekening koran bertahun-tahun; sisanya lewat "Muat lebih banyak"

const rp = (n) => "Rp " + (Number(n) || 0).toLocaleString("id-ID", { maximumFractionDigits: 2 });
const fTgl = (s) => { if (!s) return "PEND"; const [y, m, d] = String(s).slice(0, 10).split("-"); return y && m && d ? `${d}/${m}/${y}` : s; };
const fWaktu = (s) => { try { return new Date(s).toLocaleString("id-ID", { dateStyle: "short", timeStyle: "short" }); } catch { return s; } };
const detail = (e) => e?.response?.data?.detail || (!e?.response && e?.message === "Network Error" ? PESAN_KONEKSI_PUTUS : e?.message) || "Gagal";

const card = { color: "#e6edf3", background: "#161b22", border: "1px solid #30363d", borderRadius: 12, padding: 14, marginBottom: 12 };
const inp = { background: "#0d1117", border: "1px solid #30363d", borderRadius: 8, padding: "8px 12px", color: "#e6edf3", fontSize: 13, width: "100%", boxSizing: "border-box", fontFamily: "inherit" };
const lbl = { fontSize: 11, color: "#8b949e", fontWeight: 700, textTransform: "uppercase", letterSpacing: ".4px", display: "block", marginBottom: 4 };
const btn = (bg, fg) => ({ padding: "9px 16px", borderRadius: 8, border: "none", background: bg, color: fg, fontWeight: 800, fontSize: 12.5, cursor: "pointer" });
const grid = { display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(170px,1fr))", gap: 10 };
const th = { textAlign: "left", fontSize: 11, color: "#8b949e", fontWeight: 700, padding: "6px 8px", borderBottom: "1px solid #30363d", whiteSpace: "nowrap" };
const td = { fontSize: 12.5, padding: "6px 8px", borderBottom: "1px solid #21262d", verticalAlign: "top" };
const KOSONG = { cari: "", entitas: "", bulan: "", tahun: "", dari: "", sampai: "", arah: "", tautan: "" };

export default function RekonAuditPage() {
  const headers = { "x-admin-pin": typeof window !== "undefined" ? (localStorage.getItem("aal_admin_pin") || "") : "" };
  const [entitas, setEntitas] = useState([]);
  const [pemilik, setPemilik] = useState("");               // wajib dipilih sebelum berkas bisa dipilih; tidak ada nilai bawaan
  const [busy, setBusy] = useState(false);
  const [pesan, setPesan] = useState({ t: "", err: false });
  const [prog, setProg] = useState([]);                      // status per berkas selama impor
  const [riwayat, setRiwayat] = useState({ items: [], jumlah_transaksi: 0 });
  const [f, setF] = useState(KOSONG);
  const [berlaku, setBerlaku] = useState(null);             // potret filter saat pencarian dijalankan = acuan tabel & ringkasan
  const [hasil, setHasil] = useState(null);
  const [loading, setLoading] = useState(false);
  const [galat, setGalat] = useState("");
  const giliran = useRef(0);                                 // pemuatan yang sudah tidak berlaku berhenti diam tanpa menyentuh layar

  const muatRiwayat = useCallback(async () => {
    try { const r = await axios.get(`${API}/admin/rekon-bank/riwayat`, { headers }); setRiwayat(r.data); } catch (e) { /* tampil kosong */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    muatRiwayat();
    axios.get(`${API}/admin/rekon-bank/entitas`, { headers }).then((r) => setEntitas(r.data.items || [])).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ───────── unggah ───────── */
  const proses = async (daftar) => {
    const asli = Array.from(daftar || []);
    if (!asli.length) return;
    if (!pemilik) { setPesan({ t: "Pilih dulu rekening milik siapa.", err: true }); return; }
    if (asli.length > MAKS_BERKAS) { setPesan({ t: `Maksimal ${MAKS_BERKAS} file rekening koran dalam satu import.`, err: true }); return; }
    setBusy(true); setPesan({ t: "", err: false });
    setProg(asli.map((x) => ({ nama: x.name, st: "membaca" })));
    // 0. Salin tiap berkas ke memori dulu. Gagal baca = pesan jelas, dan tidak ada yang dikirim.
    const files = [];
    for (const f of asli) {
      try { files.push(await salinKeMemori(f)); } catch (e) {
        setProg(asli.map((x) => ({ nama: x.name, st: x === f ? "gagal" : "siap", ket: x === f ? detail(e) : "" })));
        setPesan({ t: "Ada berkas yang tidak bisa dibaca, jadi belum ada yang disimpan. Perbaiki atau keluarkan berkas itu, lalu pilih ulang.", err: true });
        setBusy(false); return;
      }
    }

    // 1. Baca periode SEMUA berkas tanpa menyimpan. Satu saja gagal -> tidak ada yang disimpan (tidak setengah jalan).
    const baca = [];
    for (let i = 0; i < files.length; i += 1) {
      try {
        const fd = new FormData(); fd.append("berkas", files[i]);
        const r = await kirimDenganUlang(() => axios.post(`${API}/admin/rekon-bank/periode`, fd, { headers, timeout: 120000 }));
        baca.push({ file: files[i], periode: r.data.periode, info: r.data });
      } catch (e) { baca.push({ file: files[i], galat: detail(e) }); }
    }
    if (baca.some((b) => b.galat)) {
      setProg(baca.map((b) => ({ nama: b.file.name, st: b.galat ? "gagal" : "siap", ket: b.galat || namaPeriode(b.periode) })));
      setPesan({ t: "Ada berkas yang tidak bisa dibaca, jadi belum ada yang disimpan. Perbaiki atau keluarkan berkas itu, lalu pilih ulang.", err: true });
      setBusy(false); return;
    }
    const cek = periksaBatch(baca);
    if (!cek.boleh) { setProg([]); setPesan({ t: cek.alasan, err: true }); setBusy(false); return; }

    // 2. Proses dari bulan paling lama, bukan menurut urutan memilih berkas.
    const urut = cek.urut;
    setProg(urut.map((b) => ({ nama: b.file.name, st: "menunggu", ket: namaPeriode(b.periode) })));
    let gagal = 0;
    for (let i = 0; i < urut.length; i += 1) {
      const b = urut[i];
      setProg((p) => p.map((x, k) => (k === i ? { ...x, st: "menyimpan" } : x)));
      try {
        const fd = new FormData(); fd.append("entitas", pemilik); fd.append("berkas", b.file);
        const r = await kirimDenganUlang(() => axios.post(`${API}/admin/rekon-bank/unggah`, fd, { headers, timeout: 180000 }));
        setProg((p) => p.map((x, k) => (k === i ? { ...x, st: "ok", hasil: r.data } : x)));
      } catch (e) {
        gagal += 1;
        setProg((p) => p.map((x, k) => (k === i ? { ...x, st: "gagal", ket: detail(e) } : x)));
      }
    }
    setPesan(gagal ? { t: `${gagal} berkas gagal disimpan; lihat alasannya di daftar. Yang lain sudah tersimpan.`, err: true }
                   : { t: `Selesai: ${urut.length} berkas diproses.`, err: false });
    setBusy(false); muatRiwayat();
  };

  /* ───────── pencarian ───────── */
  const params = (kr) => ({ cari: kr.cari, entitas: kr.entitas, bulan: kr.bulan, tahun: kr.tahun, dari: kr.dari, sampai: kr.sampai, arah: kr.arah, tautan: kr.tautan });

  const cari = async () => {
    const kr = { ...f, cari: f.cari.replace(/\s+/g, " ").trim() };   // spasi ganda dirapatkan: pencocokan harfiah
    if (kr.dari && kr.sampai && kr.dari > kr.sampai) { setGalat("Rentang tanggal terbalik: 'Dari' lebih besar dari 'Sampai'."); return; }   // kosong di sini terbaca "belum dibayar"
    const g = ++giliran.current;
    setGalat(""); setLoading(true); setBerlaku(kr); setHasil(null);
    try {
      let skip = 0, semua = [], awal = null;
      for (;;) {
        const r = await axios.get(`${API}/admin/rekon-bank/transaksi`, { headers, params: { ...params(kr), limit: 500, skip } });
        if (g !== giliran.current) return;
        if (!awal) awal = r.data;
        semua = semua.concat(r.data.items); skip += r.data.items.length;
        setHasil({ ...awal, items: semua, ada_lagi: r.data.ada_lagi });
        if (!r.data.ada_lagi || semua.length >= BATAS_MUATAN) break;
      }
    } catch (e) { if (g === giliran.current) setGalat(detail(e)); }
    finally { if (g === giliran.current) setLoading(false); }
  };

  const lagi = async () => {
    if (!hasil || !berlaku) return;
    const g = ++giliran.current; setLoading(true);
    try {
      const r = await axios.get(`${API}/admin/rekon-bank/transaksi`, { headers, params: { ...params(berlaku), limit: 500, skip: hasil.items.length } });
      if (g !== giliran.current) return;
      setHasil((h) => ({ ...h, items: h.items.concat(r.data.items), ada_lagi: r.data.ada_lagi }));
    } catch (e) { if (g === giliran.current) setGalat(detail(e)); }
    finally { if (g === giliran.current) setLoading(false); }
  };

  const kosongkan = () => { giliran.current += 1; setF(KOSONG); setBerlaku(null); setHasil(null); setGalat(""); setLoading(false); };
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });
  const labelEnt = (k) => entitas.find((x) => x.kode === k)?.label || k;

  /* ───────── tautan ke supplier (bukti saja) ───────── */
  const [aksi, setAksi] = useState(null);            // { mode: "tautkan"|"ubah"|"lepas", t }
  const [qSup, setQSup] = useState("");
  const [opsi, setOpsi] = useState([]);
  const [pilih, setPilih] = useState(null);          // supplier terpilih {id, nama}
  const [alasan, setAlasan] = useState("");
  const [catatan, setCatatan] = useState("");
  const [sibuk, setSibuk] = useState(false);
  const [galatAksi, setGalatAksi] = useState("");
  const [unit, setUnit] = useState({ items: [], loading: false, galat: "" });   // unit supplier yang belum lunas (untuk dicentang)
  const [centang, setCentang] = useState({});                                    // job_id -> true
  const [catatBayar, setCatatBayar] = useState(true);                            // catat sebagai pembayaran supplier (uang keluar)
  const [prat, setPrat] = useState(null);                                        // pratinjau pembagian transfer ke unit
  const [infoAksi, setInfoAksi] = useState("");
  const [kand, setKand] = useState({ items: [], loading: false, galat: "" });    // pembayaran supplier yang mungkin dikembalikan (uang masuk)
  const [pilihBayar, setPilihBayar] = useState("");                              // id pembayaran yang dipilih untuk dikoreksi
  const [koreksiOn, setKoreksiOn] = useState(true);                              // koreksi pembayaran saat menghubungkan uang masuk

  const bukaAksi = (mode, t) => { setAksi({ mode, t }); setQSup(""); setOpsi([]); setPilih(null); setAlasan(""); setCatatan(""); setGalatAksi(""); setCentang({}); setPrat(null); setCatatBayar(true); setInfoAksi(""); setKand({ items: [], loading: false, galat: "" }); setPilihBayar(""); setKoreksiOn(true); };
  const bukaKoreksi = (t) => { bukaAksi("koreksi", t); setPilih({ id: t.tautan.supplier_id, nama: t.tautan.supplier_nama }); };
  const bisaBayar = !!aksi && aksi.mode === "tautkan" && aksi.t.debit > 0 && !aksi.t.biaya_admin;
  const massal = aksi?.massal || null;                                          // daftar id transfer bila Hubungkan banyak sekaligus
  const bisaKoreksi = !!aksi && !aksi.massal && aksi.t.kredit > 0 && !aksi.t.biaya_admin && (aksi.mode === "tautkan" || aksi.mode === "koreksi");
  const [terpilih, setTerpilih] = useState({});                                 // id transfer yang dicentang di tabel
  const bisaPilih = (t) => !t.tautan && !t.biaya_admin && t.debit > 0 && !!t.tanggal;
  const barisPilih = hasil ? hasil.items.filter((t) => terpilih[t.id] && bisaPilih(t)) : [];
  const dapatDipilih = hasil ? hasil.items.filter(bisaPilih) : [];
  const entPilih = [...new Set(barisPilih.map((t) => t.entitas))];
  const totalPilih = barisPilih.reduce((a, t) => a + (Number(t.debit) || 0), 0);
  useEffect(() => { setTerpilih({}); }, [berlaku]);
  const bukaMassal = () => {
    const ts = [...barisPilih].sort((a, b) => String(a.tanggal).localeCompare(String(b.tanggal)));
    const gabungan = { id: "(massal)", debit: totalPilih, kredit: 0, tanggal: ts[0].tanggal, entitas: ts[0].entitas, keterangan: `${ts.length} transfer dipilih, dibagi berurutan tanggal` };
    bukaAksi("tautkan", gabungan);
    setAksi({ mode: "tautkan", t: gabungan, massal: ts.map((x) => x.id) });
  };
  const idCentang = Object.keys(centang).filter((k) => centang[k]);
  const tutupAksi = () => { if (!sibuk) setAksi(null); };

  useEffect(() => {
    if (!aksi || aksi.mode === "lepas" || aksi.mode === "koreksi") return undefined;
    let batal = false;
    const t = setTimeout(async () => {
      try {
        const r = await axios.get(`${API}/admin/rekon-bank/supplier`, { headers, params: { q: qSup } });
        if (batal) return;
        const daftar = r.data.items || [];
        setOpsi(daftar);
        // ID supplier yang ditempel (dari "Salin ID") dan cocok persis langsung terpilih
        const idTempel = qSup.trim().toLowerCase();
        if (/^[0-9a-f]{8}$/.test(idTempel)) { const cocok = daftar.find((x) => x.id === idTempel); if (cocok) setPilih(cocok); }
      } catch (e) { if (!batal) setGalatAksi(detail(e)); }
    }, 250);
    return () => { batal = true; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aksi, qSup]);

  useEffect(() => {
    if (!bisaKoreksi || !pilih) { setKand({ items: [], loading: false, galat: "" }); setPilihBayar(""); return undefined; }
    let batal = false;
    setKand({ items: [], loading: true, galat: "" });
    axios.get(`${API}/admin/rekon-bank/supplier/${pilih.id}/pembayaran-kembali`, { headers, params: { transaksi_id: aksi.t.id } })
      .then((r) => { if (batal) return; const it = r.data.items || []; setKand({ items: it, loading: false, galat: "" }); setPilihBayar((it.find((x) => x.saran) || it[0] || {}).id || ""); })
      .catch((e) => { if (!batal) setKand({ items: [], loading: false, galat: detail(e) }); });
    return () => { batal = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bisaKoreksi, pilih]);

  useEffect(() => {
    setCentang({}); setPrat(null);
    if (!bisaBayar || !pilih) { setUnit({ items: [], loading: false, galat: "" }); return undefined; }
    let batal = false;
    setUnit({ items: [], loading: true, galat: "" });
    axios.get(`${API}/admin/rekon-bank/supplier/${pilih.id}/unit-terbuka`, { headers })
      .then((r) => { if (!batal) setUnit({ items: r.data.items || [], loading: false, galat: "" }); })
      .catch((e) => { if (!batal) setUnit({ items: [], loading: false, galat: detail(e) }); });
    return () => { batal = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bisaBayar, pilih]);

  useEffect(() => {
    if (!bisaBayar || !pilih || !catatBayar || !idCentang.length) { setPrat(null); return undefined; }
    let batal = false;
    const t = setTimeout(async () => {
      try {
        const r = massal
          ? await axios.post(`${API}/admin/rekon-bank/tautan/pratinjau-massal`, { transaksi_ids: massal, supplier_id: pilih.id, job_ids: idCentang }, { headers })
          : await axios.post(`${API}/admin/rekon-bank/tautan/pratinjau-bayar`, { transaksi_id: aksi.t.id, supplier_id: pilih.id, job_ids: idCentang }, { headers });
        if (!batal) setPrat(massal ? { ...r.data, massal: true } : r.data);
      } catch (e) { if (!batal) setPrat({ galat: detail(e) }); }
    }, 200);
    return () => { batal = true; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bisaBayar, pilih, catatBayar, centang]);

  const setTautanLokal = (id, tautan) => setHasil((h) => h && ({
    ...h,
    items: h.items.map((x) => (x.id === id ? { ...x, tautan } : x)),
    pending: h.pending ? { ...h.pending, items: h.pending.items.map((x) => (x.id === id ? { ...x, tautan } : x)) } : h.pending,
  }));

  const kirimAksi = async () => {
    if (!aksi) return;
    const { mode, t } = aksi;
    if (mode !== "lepas" && !pilih) { setGalatAksi("Pilih supplier dari daftar dulu."); return; }
    if (mode !== "tautkan" && mode !== "koreksi" && !alasan.trim()) { setGalatAksi("Alasan wajib diisi."); return; }
    if (mode === "koreksi" && !pilihBayar) { setGalatAksi("Pilih pembayaran yang dikembalikan dulu."); return; }
    setSibuk(true); setGalatAksi("");
    try {
      if (mode === "koreksi") {
        const r = await axios.post(`${API}/admin/rekon-bank/tautan/${encodeURIComponent(t.id)}/koreksi`, { pembayaran_id: pilihBayar }, { headers });
        setTautanLokal(t.id, { ...t.tautan, koreksi: { supplier_id: pilih.id, pembayaran_id: pilihBayar, nominal: r.data.koreksi.nominal } });
        setInfoAksi(`Pembayaran ${pilih.nama} dikoreksi sebesar ${rp(r.data.koreksi.nominal)}. Total Pembayaran turun dan unit yang uangnya dikembalikan terbuka lagi di halaman supplier.`);
      } else if (mode === "tautkan") {
        if (massal) {
          const m = await axios.post(`${API}/admin/rekon-bank/tautan/massal`, { transaksi_ids: massal, supplier_id: pilih.id, job_ids: idCentang, catatan }, { headers });
          m.data.items.forEach((x) => setTautanLokal(x.transaksi_id, x.tautan));
          setTerpilih({});
          setInfoAksi(`${m.data.jumlah} transfer tercatat sebagai pembayaran ${pilih.nama}, total ${rp(m.data.total_nominal)}. Terbagi ke unit ${rp(m.data.total_teralokasi)}${m.data.belum_dialokasikan > 0 ? `; ${rp(m.data.belum_dialokasikan)} Belum Dialokasikan` : ""}${m.data.ditahan ? `; ${m.data.ditahan} transfer ditahan di Perlu Verifikasi (kembar tanggal dan nominal)` : ""}.`);
          setAksi(null);
          return;
        }
        const bayar = bisaBayar && catatBayar;
        const koreksi = bisaKoreksi && koreksiOn && !!pilihBayar;
        const r = await axios.post(`${API}/admin/rekon-bank/tautan`, { transaksi_id: t.id, supplier_id: pilih.id, catatan, ...(bayar ? { catat_pembayaran: true, job_ids: idCentang } : {}), ...(koreksi ? { pembayaran_kembali_id: pilihBayar } : {}) }, { headers });
        setTautanLokal(t.id, r.data);
        const p = r.data.pembayaran;
        if (p) {
          setInfoAksi(p.status === "perlu_verifikasi"
            ? `Dihubungkan ke ${pilih.nama}, tetapi pembayarannya DITAHAN di "Perlu Verifikasi": ada transfer lain dengan tanggal dan nominal yang sama. ${p.note || ""}`
            : `Tercatat sebagai pembayaran ${pilih.nama} ${rp(p.amount)}. Dibagi ke ${p.units} unit (${rp(p.allocated)})${p.unallocated > 0 ? `; sisa ${rp(p.unallocated)} Belum Dialokasikan` : ""}. ${p.note || ""}`);
        } else if (r.data.koreksi) {
          setInfoAksi(`Dihubungkan ke ${pilih.nama} sebagai pengembalian dana ${rp(r.data.koreksi.nominal)} dan pembayaran yang dikembalikan sudah dikoreksi. Total Pembayaran turun dan unitnya terbuka lagi.`);
        } else {
          setInfoAksi(`Dihubungkan ke ${pilih.nama} sebagai bukti saja (pembayaran supplier tidak diubah).`);
        }
      } else if (mode === "ubah") {
        const r = await axios.patch(`${API}/admin/rekon-bank/tautan`, { transaksi_id: t.id, supplier_id: pilih.id, alasan }, { headers });
        setTautanLokal(t.id, r.data);
        setInfoAksi(r.data.pembayaran_dipindah ? `Dipindah ke ${pilih.nama}. Pembayarannya ikut pindah dan jadi Belum Dialokasikan: bagi lagi ke unit di halaman supplier.` : `Supplier diubah ke ${pilih.nama}.`);
      } else {
        const r = await axios.delete(`${API}/admin/rekon-bank/tautan/${encodeURIComponent(t.id)}`, { headers, params: { alasan } });
        setTautanLokal(t.id, null);
        setInfoAksi(r.data?.pembayaran_dibatalkan ? "Tautan dilepas dan pembayaran supplier yang tercatat dari transfer ini dibatalkan (tagihannya terbuka lagi)." : (r.data?.koreksi_dibatalkan ? "Tautan dilepas dan koreksi pembayarannya dibatalkan (pembayaran kembali seperti semula)." : "Tautan dilepas."));
      }
      setAksi(null);
    } catch (e) { setGalatAksi(detail(e)); }
    finally { setSibuk(false); }
  };

  const batalKoreksi = async (t) => {
    if (!window.confirm("Batalkan koreksi? Pembayaran yang dikembalikan kembali ke nominal dan unit semula, dan Total Pembayaran naik lagi.")) return;
    try {
      await axios.delete(`${API}/admin/rekon-bank/tautan/${encodeURIComponent(t.id)}/koreksi`, { headers });
      setTautanLokal(t.id, { ...t.tautan, koreksi: null });
      setInfoAksi("Koreksi dibatalkan: pembayaran kembali ke nominal dan unit semula. Tautan pengembalian dana tetap ada sebagai bukti.");
    } catch (e) { setInfoAksi(detail(e)); }
  };

  /* ───────── laporan PDF (dibuat server; memuat SELURUH hasil, bukan satu halaman layar) ───────── */
  const [pdfSibuk, setPdfSibuk] = useState("");
  const detailBlob = async (e) => {
    try { const t = await e?.response?.data?.text?.(); return JSON.parse(t).detail || detail(e); } catch { return detail(e); }
  };
  const ambilPdf = async () => {
    const r = await axios.get(`${API}/admin/rekon-bank/laporan`, { headers, params: params(berlaku), responseType: "blob", timeout: 180000 });
    const m = /filename="?([^";]+)"?/i.exec(r.headers?.["content-disposition"] || "");
    return { blob: new Blob([r.data], { type: "application/pdf" }), nama: m ? m[1] : "Rekon-Bank.pdf" };
  };
  const simpanPdf = async () => {
    if (!berlaku || pdfSibuk) return;
    setPdfSibuk("simpan"); setGalat("");
    try {
      const { blob, nama } = await ambilPdf();
      const url = URL.createObjectURL(blob); const a = document.createElement("a");
      a.href = url; a.download = nama; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (e) { setGalat(await detailBlob(e)); }   // gagal = hasil di layar dibiarkan apa adanya
    finally { setPdfSibuk(""); }
  };
  const cetakPdf = async () => {
    if (!berlaku || pdfSibuk) return;
    const w = window.open("", "_blank");   // dibuka SEKARANG (dari klik) supaya tidak diblokir peramban; diisi setelah PDF jadi
    setPdfSibuk("cetak"); setGalat("");
    try {
      const { blob, nama } = await ambilPdf();
      const url = URL.createObjectURL(blob);
      if (w) { w.location.href = url; } else {
        const a = document.createElement("a"); a.href = url; a.download = nama; document.body.appendChild(a); a.click(); a.remove();
        setGalat("Peramban memblokir jendela baru, jadi PDF diunduh. Buka berkasnya lalu cetak dari sana.");
      }
      setTimeout(() => URL.revokeObjectURL(url), 120000);
    } catch (e) { if (w) w.close(); setGalat(await detailBlob(e)); }
    finally { setPdfSibuk(""); }
  };

  const ring = hasil?.ringkasan; const pend = hasil?.pending;

  return (
    <div data-testid="rekon-audit-page" style={{ color: "#e6edf3" }}>
      {pesan.t ? <div style={{ ...card, color: pesan.err ? "#f85149" : "#3fb950", fontSize: 13 }} data-testid="rekon-audit-pesan">{pesan.t}</div> : null}

      {/* ── 1. Unggah ── */}
      <div style={card}>
        <div style={{ fontWeight: 800, marginBottom: 6 }}>1. Rekening Koran BCA</div>
        <div style={{ fontSize: 12.5, color: "#8b949e", marginBottom: 10 }}>
          Pilih beberapa PDF sekaligus, maksimal {MAKS_BERKAS} file dan 12 bulan per import. Urutan memilih tidak perlu diatur: sistem memproses dari bulan paling lama.
          E-statement bulanan dan Mutasi Rekening (rentang tanggal) sama-sama didukung. Berkas yang sama tidak akan tersimpan dua kali.
        </div>
        <label style={lbl}>Rekening milik siapa?</label>
        <select style={inp} value={pemilik} onChange={(e) => setPemilik(e.target.value)} disabled={busy} data-testid="rekon-pemilik">
          <option value="">— pilih dulu —</option>
          {entitas.map((x) => <option key={x.kode} value={x.kode}>{x.label}</option>)}
        </select>
        <label style={{ ...btn(pemilik && !busy ? "#f5a623" : "#3a3f47", pemilik && !busy ? "#111" : "#8b949e"), display: "block", textAlign: "center", marginTop: 10, cursor: pemilik && !busy ? "pointer" : "not-allowed" }}>
          {busy ? "⏳ Memproses…" : "+ Upload Rekening Koran BCA"}
          <input type="file" multiple accept="application/pdf,.pdf" hidden disabled={!pemilik || busy} data-testid="rekon-berkas"
                 onChange={(e) => { const x = e.target.files; proses(x); e.target.value = ""; }} />
        </label>
        {!pemilik ? <div style={{ fontSize: 11.5, color: "#d29922", marginTop: 6 }}>Pilih pemilik rekening dulu. PT dan CV tidak boleh tercampur, dan tidak ada pilihan bawaan.</div> : null}
        <div style={{ textAlign: "center", fontSize: 13, marginTop: 10 }} data-testid="rekon-jumlah">{(riwayat.jumlah_transaksi || 0).toLocaleString("id-ID")} transaksi bank tersimpan</div>

        {prog.length ? (
          <div style={{ marginTop: 10, fontSize: 12.5 }}>
            {prog.map((p, i) => (
              <div key={i} style={{ borderTop: "1px solid #21262d", padding: "6px 0" }}>
                <b>{{ ok: "✅", gagal: "❌", menyimpan: "⏳", membaca: "⏳", siap: "✔️", menunggu: "…" }[p.st] || ""} {p.nama}</b>
                {p.ket ? <span style={{ color: p.st === "gagal" ? "#f85149" : "#8b949e" }}> — {p.ket}</span> : null}
                {p.hasil ? (
                  <div style={{ color: "#8b949e" }}>
                    {p.hasil.dibaca} dibaca · <b style={{ color: "#3fb950" }}>{p.hasil.baru} baru</b> · {p.hasil.sudah_ada} sudah ada
                    {p.hasil.dilunasi_pending ? ` · ${p.hasil.dilunasi_pending} PEND terisi tanggalnya` : ""}
                    {p.hasil.pending_baru ? ` · ${p.hasil.pending_baru} PEND baru` : ""}
                    {p.hasil.perlu_diperiksa ? ` · ${p.hasil.perlu_diperiksa} perlu diperiksa` : ""}
                    {p.hasil.irisan > 0 && p.hasil.baru > 0 ? <div style={{ color: "#d29922" }}>⚠ {p.hasil.irisan} transaksi dari unggahan lain sudah ada di rentang tanggal ini. Periksa kemungkinan kembar.</div> : null}
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        ) : null}
      </div>

      {/* ── 2. Riwayat impor ── */}
      <div style={card}>
        <details>
          <summary style={{ fontWeight: 800, cursor: "pointer" }}>2. Riwayat Import ({riwayat.items.length})</summary>
          <div style={{ overflowX: "auto", marginTop: 8 }}>
            <table style={{ borderCollapse: "collapse", width: "100%" }}>
              <thead><tr>{["Rekening", "Periode", "Berkas", "Baru", "Sudah ada", "Waktu"].map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
              <tbody>
                {riwayat.items.map((r) => (
                  <tr key={r.id}>
                    <td style={td}>{r.entitas_label}</td>
                    <td style={td}>{r.rentang ? `${fTgl(r.rentang.mulai)} – ${fTgl(r.rentang.selesai)}` : namaPeriode(r.periode)}</td>
                    <td style={td}>{r.berkas}</td><td style={td}>{r.baru}</td><td style={td}>{r.sudah_ada}</td><td style={{ ...td, whiteSpace: "nowrap" }}>{fWaktu(r.waktu)}</td>
                  </tr>
                ))}
                {!riwayat.items.length ? <tr><td style={td} colSpan={6}>Belum ada impor.</td></tr> : null}
              </tbody>
            </table>
          </div>
        </details>
      </div>

      {/* ── 3. Cari ── */}
      <div style={card}>
        <div style={{ fontWeight: 800, marginBottom: 6 }}>3. Cari Transaksi Bank</div>
        <div style={{ fontSize: 12.5, color: "#8b949e", marginBottom: 10 }}>Untuk menjawab "supplier ini sudah saya transfer belum". Pencarian berjalan saat tombol ditekan, bukan saat mengetik.</div>
        <div style={grid}>
          <div><label style={lbl}>Kata kunci (nama / referensi)</label><input style={inp} value={f.cari} onChange={set("cari")} placeholder="mis. SUGENG RIYANTO" data-testid="rekon-cari" onKeyDown={(e) => e.key === "Enter" && cari()} /></div>
          <div><label style={lbl}>Rekening</label>
            <select style={inp} value={f.entitas} onChange={set("entitas")}><option value="">Semua</option>{entitas.map((x) => <option key={x.kode} value={x.kode}>{x.label}</option>)}</select></div>
          <div><label style={lbl}>Bulan</label>
            <select style={inp} value={f.bulan} onChange={set("bulan")}><option value="">Semua</option>{Array.from({ length: 12 }, (_, i) => <option key={i} value={i + 1}>{namaBulan(i + 1)}</option>)}</select></div>
          <div><label style={lbl}>Tahun</label><input style={inp} inputMode="numeric" value={f.tahun} onChange={set("tahun")} placeholder="2026" /></div>
          <div><label style={lbl}>Dari tanggal</label><input style={inp} type="date" value={f.dari} onChange={set("dari")} /></div>
          <div><label style={lbl}>Sampai tanggal</label><input style={inp} type="date" value={f.sampai} onChange={set("sampai")} /></div>
        </div>
        <div style={{ marginTop: 10, maxWidth: 260 }}>
          <label style={lbl}>Jenis transaksi</label>
          <select style={inp} value={f.arah} onChange={set("arah")} data-testid="rekon-filter-arah">
            <option value="">Semua (keluar dan masuk)</option><option value="keluar">Uang keluar (debit)</option><option value="masuk">Uang masuk (kredit, mis. pengembalian dana)</option>
          </select>
        </div>
        <div style={{ marginTop: 10, maxWidth: 260 }}>
          <label style={lbl}>Tautan supplier</label>
          <select style={inp} value={f.tautan} onChange={set("tautan")} data-testid="rekon-filter-tautan">
            <option value="">Semua</option><option value="sudah">Sudah ditautkan</option><option value="belum">Belum ditautkan</option>
          </select>
          <div style={{ fontSize: 11, color: "#8b949e", marginTop: 3 }}>"Belum ditautkan" menghitung uang keluar. Untuk pengembalian dana yang belum ditautkan, pilih jenis "Uang masuk".</div>
        </div>
        <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
          <button style={btn("#238636", "#fff")} onClick={cari} disabled={loading} data-testid="rekon-cari-btn">{loading ? "⏳ Mencari…" : "Cari / Terapkan Filter"}</button>
          <button style={btn("#30363d", "#e6edf3")} onClick={kosongkan}>Kosongkan</button>
        </div>
        {galat ? <div style={{ color: "#f85149", fontSize: 13, marginTop: 8 }} data-testid="rekon-galat">{galat}</div> : null}
      </div>

      {infoAksi && !aksi ? <div style={{ ...card, borderColor: "#238636", background: "#12261e", fontSize: 13 }} data-testid="rekon-info-aksi">{infoAksi} <button style={{ background: "none", border: "none", color: "#58a6ff", cursor: "pointer" }} onClick={() => setInfoAksi("")}>Tutup</button></div> : null}

      {hasil && berlaku ? (
        <div style={card} data-testid="rekon-hasil">
          <div style={{ fontSize: 11.5, color: "#8b949e", marginBottom: 8 }}>
            Filter berlaku: {[berlaku.cari && `“${berlaku.cari}”`, berlaku.entitas && labelEnt(berlaku.entitas), berlaku.bulan && namaBulan(berlaku.bulan), berlaku.tahun, berlaku.dari && `dari ${fTgl(berlaku.dari)}`, berlaku.sampai && `s/d ${fTgl(berlaku.sampai)}`, berlaku.arah === "keluar" && "uang keluar saja", berlaku.arah === "masuk" && "uang masuk saja", berlaku.tautan === "sudah" && "sudah ditautkan", berlaku.tautan === "belum" && "belum ditautkan"].filter(Boolean).join(" · ") || "tanpa filter (semua)"}
          </div>

          {pend && pend.jumlah > 0 ? (
            <div style={{ border: "1px solid #d29922", background: "#2a2110", borderRadius: 10, padding: 10, marginBottom: 10 }} data-testid="rekon-pend">
              <b style={{ color: "#d29922" }}>⚠ {pend.jumlah} transaksi belum dibukukan BCA (PEND) — {rp(pend.debit)} keluar{pend.kredit ? `, ${rp(pend.kredit)} masuk` : ""}</b>
              <div style={{ fontSize: 12, color: "#c9b27a", margin: "4px 0 6px" }}>
                Uangnya sudah bergerak tetapi BCA belum menetapkan tanggal bukunya, jadi tidak ikut disaring tanggal dan tidak ikut ringkasan di bawah. Ini pergerakan paling baru di rekening.
              </div>
              <div style={{ overflowX: "auto" }}>
                <table style={{ borderCollapse: "collapse", width: "100%" }}><tbody>
                  {pend.items.map((t) => <tr key={t.id}><td style={td}>{t.keterangan}</td><td style={{ ...td, textAlign: "right", whiteSpace: "nowrap" }}>{t.debit ? `− ${rp(t.debit)}` : `+ ${rp(t.kredit)}`}</td></tr>)}
                </tbody></table>
              </div>
            </div>
          ) : null}

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
            <button style={btn("#1f6feb", "#fff")} onClick={simpanPdf} disabled={!!pdfSibuk || loading} data-testid="rekon-simpan-pdf">{pdfSibuk === "simpan" ? "⏳ Membuat PDF…" : "💾 Simpan PDF"}</button>
            <button style={btn("#30363d", "#e6edf3")} onClick={cetakPdf} disabled={!!pdfSibuk || loading} data-testid="rekon-cetak-pdf">{pdfSibuk === "cetak" ? "⏳ Membuat PDF…" : "🖨️ Cetak"}</button>
            <span style={{ fontSize: 11.5, color: "#8b949e", alignSelf: "center" }}>Laporan memuat seluruh {ring.jumlah.toLocaleString("id-ID")} transaksi yang cocok, bukan hanya yang tampil.</span>
          </div>

          <div style={{ ...grid, marginBottom: 10 }} data-testid="rekon-ringkasan">
            <div style={{ background: "#0d1117", borderRadius: 8, padding: 10 }}><div style={{ fontSize: 11, color: "#8b949e" }}>Transaksi bertanggal</div><b style={{ fontSize: 16 }}>{ring.jumlah.toLocaleString("id-ID")}</b></div>
            <div style={{ background: "#0d1117", borderRadius: 8, padding: 10 }}><div style={{ fontSize: 11, color: "#8b949e" }}>Total uang keluar (debit)</div><b style={{ fontSize: 16, color: "#f85149" }}>{rp(ring.debit)}</b></div>
            <div style={{ background: "#0d1117", borderRadius: 8, padding: 10 }}><div style={{ fontSize: 11, color: "#8b949e" }}>Total uang masuk (kredit)</div><b style={{ fontSize: 16, color: "#3fb950" }}>{rp(ring.kredit)}</b></div>
          </div>

          {hasil.items.length === 0 ? (
            <div style={{ fontSize: 13, color: "#d29922" }} data-testid="rekon-kosong">
              Tidak ada transaksi bertanggal yang cocok dengan kata kunci dan periode ini. <b>Ini bukan berarti belum dibayar:</b> nama di keterangan bank sering
              berbeda dari nama resmi supplier. Coba persingkat kata kunci (mis. satu nama belakang) atau longgarkan periodenya.
              {pend && pend.jumlah > 0 ? " Perhatikan juga transaksi PEND di atas." : ""}
            </div>
          ) : (
            <>
            {barisPilih.length ? (
              <div style={{ position: "sticky", top: 0, zIndex: 5, background: "#1f2a37", border: "1px solid #1f6feb", borderRadius: 8, padding: "8px 10px", marginBottom: 8, fontSize: 12.5, display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }} data-testid="rekon-bar-pilih">
                <span><b>{barisPilih.length}</b> transfer dipilih · <b style={{ color: "#f85149" }}>{rp(totalPilih)}</b></span>
                {entPilih.length > 1
                  ? <span style={{ color: "#d29922" }}>Berasal dari dua rekening (PT dan CV). Pilih satu rekening saja.</span>
                  : <button style={btn("#238636", "#fff")} onClick={bukaMassal} data-testid="rekon-hubungkan-pilih">Hubungkan yang dipilih</button>}
                <button style={{ background: "none", border: "none", color: "#58a6ff", cursor: "pointer" }} onClick={() => setTerpilih({})}>Batal pilih</button>
              </div>
            ) : null}
            <div style={{ overflowX: "auto" }}>
              <table style={{ borderCollapse: "collapse", width: "100%", minWidth: 620 }}>
                <thead><tr>{["Tanggal", "Keterangan", "Debit", "Kredit", "Saldo"].map((h) => <th key={h} style={th}>{h}</th>)}<th style={th}>
                  {dapatDipilih.length ? (
                    <label style={{ cursor: "pointer", display: "inline-flex", gap: 4, alignItems: "center" }} title="Centang semua transfer yang bisa dihubungkan">
                      <input type="checkbox" data-testid="rekon-pilih-semua-baris"
                        ref={(el) => { if (el) el.indeterminate = barisPilih.length > 0 && barisPilih.length < dapatDipilih.length; }}
                        checked={barisPilih.length > 0 && barisPilih.length === dapatDipilih.length}
                        onChange={(e) => setTerpilih(e.target.checked ? Object.fromEntries(dapatDipilih.map((t) => [t.id, true])) : {})} />
                      Supplier
                    </label>
                  ) : "Supplier"}
                </th>{!berlaku.entitas ? <th style={th}>Rekening</th> : null}</tr></thead>
                <tbody>
                  {hasil.items.map((t) => (
                    <tr key={t.id}>
                      <td style={{ ...td, whiteSpace: "nowrap" }}>{fTgl(t.tanggal)}</td>
                      <td style={td}>{t.keterangan}{t.referensi ? <div style={{ fontSize: 11, color: "#8b949e" }}>{t.referensi}</div> : null}{t.duplikat ? <div style={{ fontSize: 11, color: "#d29922" }}>kembar di berkas yang sama</div> : null}</td>
                      <td style={{ ...td, textAlign: "right", whiteSpace: "nowrap", color: t.debit ? "#f85149" : undefined }}>{t.debit ? rp(t.debit) : ""}</td>
                      <td style={{ ...td, textAlign: "right", whiteSpace: "nowrap", color: t.kredit ? "#3fb950" : undefined }}>{t.kredit ? rp(t.kredit) : ""}</td>
                      <td style={{ ...td, textAlign: "right", whiteSpace: "nowrap" }}>{t.saldo == null ? "" : rp(t.saldo)}</td>
                      <td style={{ ...td, minWidth: 150 }} data-testid="rekon-sel-tautan">
                        {t.tautan ? (
                          <div>
                            <span style={{ background: "#12261e", border: "1px solid #238636", color: "#3fb950", borderRadius: 999, padding: "2px 8px", fontSize: 11.5, fontWeight: 700 }}>{t.tautan.arah === "masuk" ? "↩ " : "✓ "}{t.tautan.supplier_nama}</span>
                            {t.tautan.arah === "masuk" ? <div style={{ fontSize: 10.5, color: "#3fb950", marginTop: 2 }}>pengembalian dana{t.tautan.koreksi ? " · sudah mengoreksi pembayaran" : ""}</div> : null}
                            {t.tautan.arah === "masuk" && !t.biaya_admin ? (
                              <div style={{ fontSize: 11, marginTop: 3 }}>
                                {t.tautan.koreksi
                                  ? <button style={{ background: "none", border: "none", color: "#d29922", cursor: "pointer", padding: 0 }} onClick={() => batalKoreksi(t)} data-testid={`rekon-batal-koreksi-${t.id}`}>Batalkan koreksi</button>
                                  : <button style={{ background: "none", border: "none", color: "#d29922", cursor: "pointer", padding: 0, fontWeight: 700 }} onClick={() => bukaKoreksi(t)} data-testid={`rekon-koreksi-${t.id}`}>Koreksi pembayaran</button>}
                              </div>
                            ) : null}
                            <div style={{ fontSize: 11, marginTop: 3 }}>
                              <button style={{ background: "none", border: "none", color: "#58a6ff", cursor: "pointer", padding: 0, marginRight: 8 }} onClick={() => bukaAksi("ubah", t)}>Ubah</button>
                              <button style={{ background: "none", border: "none", color: "#f85149", cursor: "pointer", padding: 0 }} onClick={() => bukaAksi("lepas", t)}>Lepas</button>
                            </div>
                          </div>
                        ) : t.biaya_admin ? (
                          <span style={{ fontSize: 11, color: "#8b949e" }} data-testid="rekon-biaya-admin">Biaya admin bank</span>
                        ) : ((t.debit > 0 || t.kredit > 0) && t.tanggal ? (
                          <span style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
                            {bisaPilih(t) ? <input type="checkbox" checked={!!terpilih[t.id]} onChange={(e) => setTerpilih({ ...terpilih, [t.id]: e.target.checked })} data-testid={`rekon-pilih-${t.id}`} aria-label="Pilih transfer ini" /> : null}
                          <button style={{ ...btn("#21262d", "#58a6ff"), padding: "4px 10px", fontSize: 11.5, border: "1px solid #30363d" }} onClick={() => bukaAksi("tautkan", t)}>Hubungkan</button>
                          </span>
                        ) : null)}
                      </td>
                      {!berlaku.entitas ? <td style={td}>{labelEnt(t.entitas)}</td> : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            </>
          )}
          {hasil.items.length > 0 && hasil.ada_lagi ? (
            <div style={{ marginTop: 10, fontSize: 12.5 }}>
              Menampilkan {hasil.items.length.toLocaleString("id-ID")} dari {ring.jumlah.toLocaleString("id-ID")} transaksi. Jumlah dan total di atas sudah mencakup semuanya.{" "}
              <button style={btn("#1f6feb", "#fff")} onClick={lagi} disabled={loading}>Muat lebih banyak</button>
            </div>
          ) : null}
        </div>
      ) : null}

      {aksi ? (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.6)", zIndex: 1000, display: "flex", alignItems: "center", justifyContent: "center", padding: 12 }} onClick={tutupAksi} data-testid="rekon-modal-tautan">
          <div style={{ ...card, width: "100%", maxWidth: 460, marginBottom: 0, maxHeight: "90vh", overflowY: "auto" }} onClick={(e) => e.stopPropagation()}>
            <div style={{ fontWeight: 800, marginBottom: 4 }}>{aksi.mode === "tautkan" ? "Hubungkan ke supplier" : aksi.mode === "ubah" ? "Ubah supplier" : aksi.mode === "koreksi" ? "Koreksi pembayaran yang dikembalikan" : "Lepas tautan"}</div>
            {massal ? (
              <div style={{ fontSize: 12, color: "#8b949e", marginBottom: 8 }} data-testid="rekon-massal-ringkas">
                <b style={{ color: "#e6edf3" }}>{massal.length} transfer</b> · total <b style={{ color: "#f85149" }}>− {rp(aksi.t.debit)} (keluar)</b> · {labelEnt(aksi.t.entitas)}
                <div style={{ marginTop: 2 }}>Dicatat satu per satu urut tanggal; tiap transfer memakai sisa tagihan yang tersisa dari transfer sebelumnya.</div>
              </div>
            ) : <div style={{ fontSize: 12, color: "#8b949e", marginBottom: 8 }}>
              {fTgl(aksi.t.tanggal)} · {aksi.t.debit > 0 ? <b style={{ color: "#f85149" }}>− {rp(aksi.t.debit)} (keluar)</b> : <b style={{ color: "#3fb950" }}>+ {rp(aksi.t.kredit)} (masuk)</b>} · {labelEnt(aksi.t.entitas)}
              <div style={{ marginTop: 2 }}>{aksi.t.keterangan}</div>
            </div>}
            {aksi.t.tautan ? <div style={{ fontSize: 12, marginBottom: 8 }}>Sekarang: <b>{aksi.t.tautan.supplier_nama}</b> <span style={{ color: "#8b949e" }}>({aksi.t.tautan.supplier_id})</span></div> : null}
            {aksi.mode === "koreksi" ? <div style={{ fontSize: 12.5, marginBottom: 4 }}>Supplier: <b>{aksi.t.tautan.supplier_nama}</b> <span style={{ color: "#8b949e" }}>({aksi.t.tautan.supplier_id})</span></div> : null}
            {aksi.mode !== "lepas" && aksi.mode !== "koreksi" ? (
              <>
                <label style={lbl}>Cari supplier (dari Master Supplier)</label>
                <input style={inp} value={qSup} onChange={(e) => setQSup(e.target.value)} placeholder="ketik nama, atau tempel ID supplier (Salin ID)" autoFocus data-testid="rekon-cari-supplier" />
                <div style={{ maxHeight: 190, overflowY: "auto", border: "1px solid #30363d", borderRadius: 8, marginTop: 6 }}>
                  {opsi.map((o) => (
                    <div key={o.id} onClick={() => setPilih(o)} style={{ padding: "7px 10px", cursor: "pointer", fontSize: 13, background: pilih?.id === o.id ? "#1f3a5f" : "transparent", borderBottom: "1px solid #21262d" }}>
                      {o.nama} <span style={{ color: "#8b949e", fontSize: 11 }}>· {o.id}</span>
                    </div>
                  ))}
                  {!opsi.length ? <div style={{ padding: 10, fontSize: 12, color: "#8b949e" }}>Tidak ada supplier yang cocok.</div> : null}
                </div>
                {pilih ? <div style={{ fontSize: 12.5, marginTop: 6 }}>Dipilih: <b>{pilih.nama}</b> <span style={{ color: "#8b949e" }}>({pilih.id})</span></div> : null}
              </>
            ) : null}
            {bisaBayar && pilih ? (
              <div style={{ marginTop: 10 }} data-testid="rekon-bayar">
                {massal ? <div style={{ fontSize: 12.5 }}><b>Dicatat sebagai pembayaran {pilih.nama}</b> (otomatis)</div> : (
                <label style={{ fontSize: 12.5, display: "flex", gap: 6, alignItems: "center", cursor: "pointer" }}>
                  <input type="checkbox" checked={catatBayar} onChange={(e) => setCatatBayar(e.target.checked)} data-testid="rekon-catat-bayar" />
                  <b>Catat sebagai pembayaran {pilih.nama}</b> (otomatis)
                </label>)}
                {catatBayar || massal ? (
                  <div style={{ marginTop: 6 }}>
                    <div style={{ fontSize: 11.5, color: "#8b949e", marginBottom: 4 }}>Centang tagihan yang dilunasi dari {massal ? `${massal.length} transfer (total ${rp(aksi.t.debit)})` : `transfer ${rp(aksi.t.debit)} ini`}:</div>
                    {unit.loading ? <div style={{ fontSize: 12 }}>Memuat unit…</div> : null}
                    {unit.galat ? <div style={{ fontSize: 12, color: "#f85149" }}>{unit.galat}</div> : null}
                    {!unit.loading && !unit.galat && !unit.items.length ? <div style={{ fontSize: 12, color: "#8b949e" }}>Supplier ini tidak punya tagihan yang belum lunas. Pembayaran akan masuk sebagai Belum Dialokasikan.</div> : null}
                    {unit.items.length ? (
                      <>
                        <div style={{ fontSize: 12, marginBottom: 3, display: "flex", gap: 10, alignItems: "center" }}>
                          <label style={{ cursor: "pointer", display: "inline-flex", gap: 6, alignItems: "center" }}>
                            <input type="checkbox" data-testid="rekon-centang-semua-unit"
                              ref={(el) => { if (el) el.indeterminate = idCentang.length > 0 && idCentang.length < unit.items.length; }}
                              checked={idCentang.length === unit.items.length}
                              onChange={(e) => setCentang(e.target.checked ? Object.fromEntries(unit.items.map((u) => [u.job_id, true])) : {})} />
                            <b>Centang semua</b>
                          </label>
                          <span style={{ color: "#8b949e" }}>{idCentang.length} dari {unit.items.length} unit dicentang</span>
                        </div>
                        <div style={{ maxHeight: 190, overflowY: "auto", border: "1px solid #30363d", borderRadius: 8 }} data-testid="rekon-unit-list">
                          {unit.items.map((u) => (
                            <label key={u.job_id} style={{ display: "flex", gap: 8, padding: "6px 10px", fontSize: 12.5, borderBottom: "1px solid #21262d", cursor: "pointer", alignItems: "flex-start" }}>
                              <input type="checkbox" checked={!!centang[u.job_id]} onChange={(e) => setCentang({ ...centang, [u.job_id]: e.target.checked })} data-testid={`rekon-unit-${u.job_id}`} />
                              <span style={{ flex: 1 }}>
                                <b>{u.nopol || u.no_rangka || u.vehicle_type || "(tanpa identitas)"}</b>
                                <span style={{ color: "#8b949e" }}> · {u.asal_kota} → {u.tujuan_kota}{u.no_invoice ? ` · inv ${u.no_invoice}` : ""}</span>
                              </span>
                              <span style={{ whiteSpace: "nowrap" }}>{rp(u.sisa)}</span>
                            </label>
                          ))}
                        </div>
                      </>
                    ) : null}
                    {prat && !prat.galat ? (
                      <div style={{ fontSize: 12, marginTop: 6, background: "#0d1117", border: "1px solid #30363d", borderRadius: 8, padding: 8 }} data-testid="rekon-pratinjau">
                        {prat.massal ? (
                          <>
                            <b>{prat.jumlah} transfer</b> ({rp(prat.total_nominal)}) terbagi ke unit: <b>{rp(prat.total_teralokasi)}</b>{prat.sisa_uang > 0 ? <> · sisa uang <b style={{ color: "#d29922" }}>{rp(prat.sisa_uang)}</b> (Belum Dialokasikan)</> : null}
                            {prat.items.map((x) => (
                              <div key={x.transaksi_id} style={{ color: "#8b949e", marginTop: 2 }}>{fTgl(x.tanggal)} · {rp(x.nominal)} → {x.allocations.length} unit{x.sisa_uang > 0 ? `, sisa ${rp(x.sisa_uang)}` : ""}</div>
                            ))}
                          </>
                        ) : (
                          <>
                            Dibagi ke <b>{prat.allocations.length}</b> unit: <b>{rp(prat.total)}</b>{prat.sisa_uang > 0 ? <> · sisa uang <b style={{ color: "#d29922" }}>{rp(prat.sisa_uang)}</b> (Belum Dialokasikan)</> : null}
                            {prat.note ? <div style={{ color: "#8b949e", marginTop: 2 }}>{prat.note}</div> : null}
                          </>
                        )}
                      </div>
                    ) : null}
                    {prat?.galat ? <div style={{ fontSize: 12, color: "#f85149", marginTop: 6 }}>{prat.galat}</div> : null}
                    {!idCentang.length && unit.items.length ? <div style={{ fontSize: 11.5, color: "#d29922", marginTop: 6 }}>Belum ada unit yang dicentang: pembayaran masuk sebagai Belum Dialokasikan.</div> : null}
                  </div>
                ) : <div style={{ fontSize: 11.5, color: "#8b949e", marginTop: 4 }}>Tanpa centang ini, tautan hanya bukti: pembayaran dan sisa transfer supplier tidak berubah.</div>}
              </div>
            ) : null}
            {bisaKoreksi && pilih ? (
              <div style={{ marginTop: 10 }} data-testid="rekon-koreksi">
                {aksi.mode === "tautkan" ? (
                  <label style={{ fontSize: 12.5, display: "flex", gap: 6, alignItems: "center", cursor: "pointer" }}>
                    <input type="checkbox" checked={koreksiOn} onChange={(e) => setKoreksiOn(e.target.checked)} data-testid="rekon-koreksi-on" />
                    <b>Koreksi pembayaran yang dikembalikan</b>
                  </label>
                ) : <div style={{ fontSize: 12.5 }}><b>Pilih pembayaran yang dikembalikan</b></div>}
                {aksi.mode === "koreksi" || koreksiOn ? (
                  <div style={{ marginTop: 6 }}>
                    {kand.loading ? <div style={{ fontSize: 12, color: "#8b949e" }}>⏳ Memuat pembayaran…</div> : null}
                    {kand.galat ? <div style={{ fontSize: 12, color: "#f85149" }}>{kand.galat}</div> : null}
                    {!kand.loading && !kand.galat && !kand.items.length ? <div style={{ fontSize: 12, color: "#d29922" }}>Tidak ada pembayaran supplier ini yang bisa dikoreksi (nominal cukup dan rekening sama). Pengembalian hanya akan jadi bukti.</div> : null}
                    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                      {kand.items.map((k) => (
                        <label key={k.id} style={{ border: `1px solid ${pilihBayar === k.id ? "#1f6feb" : "#30363d"}`, background: pilihBayar === k.id ? "#0d2240" : "transparent", borderRadius: 8, padding: "7px 9px", fontSize: 12.5, cursor: "pointer" }} data-testid={`rekon-kand-${k.id}`}>
                          <input type="radio" name="pembayaran-kembali" checked={pilihBayar === k.id} onChange={() => setPilihBayar(k.id)} style={{ marginRight: 6 }} />
                          <b>{fTgl(k.tanggal)}</b> · {rp(k.amount)}{k.saran ? <span style={{ marginLeft: 6, color: "#3fb950", fontSize: 11 }}>disarankan</span> : null}
                          {k.invoices.length ? <div style={{ fontSize: 11.5, color: "#8b949e", marginLeft: 20 }}>Inv {k.invoices.join(", ")}</div> : null}
                          {pilihBayar === k.id ? (
                            <div style={{ fontSize: 11.5, marginLeft: 20, marginTop: 3, color: "#d29922" }}>
                              Dikurangi dari: {k.dikurangi.map((d) => `${d.no_invoice ? `Inv ${d.no_invoice} · ` : ""}${d.nopol || d.vehicle_type || "unit"} −${rp(d.amount)}`).join("; ")}{k.dari_belum_alokasi > 0 ? `${k.dikurangi.length ? "; " : ""}Belum Dialokasikan −${rp(k.dari_belum_alokasi)}` : ""}.
                              <div style={{ color: "#8b949e" }}>Total Pembayaran turun dan unit itu terbuka lagi (sisa tagihan naik).</div>
                            </div>
                          ) : null}
                        </label>
                      ))}
                    </div>
                  </div>
                ) : <div style={{ fontSize: 11.5, color: "#8b949e", marginTop: 4 }}>Tanpa centang ini, pengembalian hanya jadi bukti: pembayaran dan sisa supplier tidak berubah.</div>}
              </div>
            ) : null}
            {aksi.mode === "tautkan" ? (<><label style={{ ...lbl, marginTop: 8 }}>Catatan (opsional)</label><input style={inp} value={catatan} onChange={(e) => setCatatan(e.target.value)} maxLength={300} placeholder="mis. DP unit B 1234 XX" /></>) : null}
            {aksi.mode !== "tautkan" && aksi.mode !== "koreksi" ? (<><label style={{ ...lbl, marginTop: 8 }}>Alasan (wajib)</label><input style={inp} value={alasan} onChange={(e) => setAlasan(e.target.value)} maxLength={300} placeholder={aksi.mode === "ubah" ? "mis. salah pilih supplier" : "mis. salah transaksi"} data-testid="rekon-alasan" /></>) : null}
            <div style={{ fontSize: 11.5, color: "#8b949e", marginTop: 8 }} data-testid="rekon-catatan-bawah">
              {aksi.mode === "lepas"
                ? "Kalau transfer ini tercatat sebagai pembayaran supplier, pembayarannya ikut dibatalkan (bukan dihapus) dan tagihannya terbuka lagi."
                : aksi.mode === "ubah"
                  ? "Kalau transfer ini tercatat sebagai pembayaran supplier, pembayarannya ikut pindah ke supplier baru dan jadi Belum Dialokasikan (bagi ulang ke unit di halaman supplier)."
                  : bisaBayar
                    ? (catatBayar || massal ? "Transfer keluar ini akan langsung tercatat sebagai pembayaran supplier dan mengurangi sisa tagihan unit yang dicentang." : "Hanya bukti: tagihan, pembayaran, dan sisa transfer supplier tidak berubah.")
                    : (aksi.mode === "koreksi" || (bisaKoreksi && koreksiOn && pilihBayar))
                      ? "Pengembalian dana ini mengurangi pembayaran yang dipilih (nominal dan alokasi unit). Bisa dibatalkan lewat Batalkan koreksi."
                      : "Uang masuk (pengembalian dana) hanya jadi bukti: tagihan, pembayaran, dan sisa transfer supplier tidak berubah."}
            </div>
            {galatAksi ? <div style={{ color: "#f85149", fontSize: 13, marginTop: 8 }} data-testid="rekon-galat-aksi">{galatAksi}</div> : null}
            <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
              <button style={btn(aksi.mode === "lepas" ? "#da3633" : "#238636", "#fff")} onClick={kirimAksi} disabled={sibuk} data-testid="rekon-kirim-tautan">{sibuk ? "⏳ Menyimpan…" : aksi.mode === "lepas" ? "Lepas tautan" : aksi.mode === "koreksi" ? "Koreksi pembayaran" : (bisaBayar && catatBayar ? "Hubungkan & catat pembayaran" : (bisaKoreksi && koreksiOn && pilihBayar ? "Hubungkan & koreksi pembayaran" : "Simpan"))}</button>
              <button style={btn("#30363d", "#e6edf3")} onClick={tutupAksi} disabled={sibuk}>Batal</button>
            </div>
          </div>
        </div>
      ) : null}

      {/* ── Belum dipindah (Tahap 3) ── */}
      <div style={{ ...card, fontSize: 12.5, color: "#8b949e" }}>
        <b style={{ color: "#e6edf3" }}>Belum dipindah ke sini:</b> pencocokan otomatis dengan tagihan dan Audit Mekari masih berjalan di Felis (login terpisah).
        {" "}<a href={`${FELIS}/#/audit`} target="_blank" rel="noopener noreferrer" style={{ color: "#58a6ff" }}>Audit Pembayaran Supplier ↗</a>
        {" · "}<a href={`${FELIS}/#/mekari`} target="_blank" rel="noopener noreferrer" style={{ color: "#58a6ff" }}>Audit Mekari ↗</a>
      </div>
    </div>
  );
}
