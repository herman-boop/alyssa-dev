/* Kas & Bank: pengajuan dan laporan saldo dari Link Keuangan. Direktur menyetujui (password ACC Dana), keuangan mentransfer, kas tercatat otomatis. */
import { useCallback, useEffect, useRef, useState } from "react";
import axios from "axios";
import GajiKasbon from "./GajiKasbon";
import { Check, Copy, Link2, RefreshCw, Send, X } from "lucide-react";

const ik = { size: 16, strokeWidth: 2, "aria-hidden": true };
const C = { card: "#161b22", line: "#30363d", ink: "#e6edf3", mute: "#a3afbf", gold: "#EF9F27", green: "#3fb950", red: "#ff7b72" };
const btn = (x) => ({ display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 7, minHeight: 44, padding: "0 14px", borderRadius: 9, border: `1px solid ${C.line}`, background: "none", color: C.ink, fontSize: 14, fontWeight: 700, cursor: "pointer", ...x });
const inp = { width: "100%", boxSizing: "border-box", minHeight: 44, padding: "0 12px", borderRadius: 9, border: `1px solid ${C.line}`, background: "#0d1117", color: C.ink, fontSize: 16 };
const rp = (n) => `${n < 0 ? "-" : ""}Rp\u00a0${Math.abs(Number(n) || 0).toLocaleString("id-ID")}`;
const tgl = (s) => String(s || "").slice(0, 10).split("-").reverse().join("/");
const baris = { display: "flex", justifyContent: "space-between", gap: 12, padding: "7px 0", fontSize: 14, fontVariantNumeric: "tabular-nums" };

export default function PengajuanKeuangan({ api, headers, akun, onUbah, media }) {
  const [d, setD] = useState(null), [msg, setMsg] = useState(""), [sibuk, setSibuk] = useState(""), [pilih, setPilih] = useState({}), [pw, setPw] = useState("");
  const jam = useRef(null), flash = (m) => { clearTimeout(jam.current); setMsg(m); jam.current = setTimeout(() => setMsg(""), 4000); };
  const muat = useCallback(async () => { try { setD((await axios.get(`${api}/admin/kas/keuangan`, { headers })).data); } catch { /* bagian ini opsional; Kas & Bank tetap jalan */ } }, [api, headers]);
  useEffect(() => { muat(); return () => clearTimeout(jam.current); }, [muat]);
  if (!d) return null;
  const link = d.token ? `${window.location.origin}/keuangan/${d.token}` : "", bawaan = (akun.find((a) => /bca/i.test(a.nama) && /pt/i.test(a.nama)) || akun[0] || {}).id || "";
  const P = (x) => ({ akun_id: bawaan, kategori: x.kategori || d.kategori[x.jenis] || "", ...(pilih[x.id] || {}) }), ubah = (id, v) => setPilih((p) => ({ ...p, [id]: { ...(p[id] || {}), ...v } }));
  const buat = async (ganti) => { if (ganti && !window.confirm("Buat link baru? Link lama langsung mati.")) return; try { await axios.post(`${api}/admin/kas/keuangan/link`, { ganti }, { headers }); await muat(); } catch { flash("Link gagal dibuat. Coba lagi."); } };
  const putus = async (x, aksi, isi) => {
    setSibuk(x.id);
    try { await axios.post(`${api}/admin/kas/keuangan/${x.id}/${aksi}`, isi, { headers }); flash(aksi === "setujui" ? "Disetujui. Keuangan sekarang melihatnya di daftar Silakan ditransfer." : aksi === "tolak" ? "Ditolak" : "Dibatalkan, saldo kembali"); if (aksi === "batalkan") onUbah(); }
    catch (e) { const t = e?.response?.data?.detail; flash(typeof t === "string" ? t : "Gagal. Coba lagi."); if (e?.response?.status === 403) setPw(""); }
    await muat(); setSibuk("");
  };
  const bayarGaji = async (isi) => {
    if (!pw) { flash("Isi password ACC Dana dulu"); return; }
    setSibuk("gaji");
    try { const r = (await axios.post(`${api}/admin/kas/gaji`, { ...isi, password: pw }, { headers })).data; flash(r.nominal > 0 ? `Gaji ${r.orang} disetujui. Sekarang muncul di link keuangan untuk ditransfer.` : `Kasbon ${r.orang} dipotong, tidak ada yang ditransfer.`); if (!r.nominal) onUbah(); }
    catch (e) { const t = e?.response?.data?.detail; flash(typeof t === "string" ? t : "Gagal. Coba lagi."); if (e?.response?.status === 403) setPw(""); }
    await muat(); setSibuk("");
  };
  const setujui = (x) => { if (!pw) { flash("Isi password ACC Dana dulu"); return; } putus(x, "setujui", { ...P(x), password: pw }); };
  const alasan = (x, aksi) => { const a = window.prompt(aksi === "tolak" ? "Alasan ditolak (terlihat di link):" : "Alasan dibatalkan:", ""); if (a === null) return; if (aksi === "batalkan" && !pw) { flash("Isi password ACC Dana dulu"); return; } putus(x, aksi, { alasan: a, password: pw }); };
  const kirim = () => window.open(`https://wa.me/?text=${encodeURIComponent(`Link keuangan kantor:\n${link}\n\n1. Ada yang harus dibayar: tekan Minta bayar.\n2. Kalau sudah disetujui, muncul di atas. Transfer, foto buktinya, lalu tekan Sudah saya transfer.\n3. Tiap sore tekan Lapor saldo.\n\nSimpan link ini, dipakai terus.`)}`, "_blank", "noopener");
  const Isi = ({ x }) => <div style={{ minWidth: 0, overflowWrap: "anywhere" }}><b style={{ fontSize: 15 }}>{x.kepada}</b><div style={{ color: C.mute, fontSize: 13 }}>{d.jenis[x.jenis]}{x.kategori ? ` (${x.kategori})` : ""}, {tgl(x.tanggal)}{x.keterangan ? `. ${x.keterangan}` : ""}</div>{x.foto_url && <a href={media(x.foto_url)} target="_blank" rel="noreferrer" style={{ color: "#58a6ff", fontSize: 13 }}>Lihat foto</a>}{x.bukti_url && <a href={media(x.bukti_url)} target="_blank" rel="noreferrer" style={{ color: "#58a6ff", fontSize: 13, marginLeft: x.foto_url ? 12 : 0 }}>Lihat bukti</a>}</div>;
  const Judul = ({ children }) => <h3 style={{ fontSize: 14, margin: "16px 0 4px", color: C.ink }}>{children}</h3>;
  return (
    <section style={{ background: C.card, border: `1px solid ${d.menunggu.length ? C.gold : C.line}`, borderRadius: 12, padding: 14, marginBottom: 12, color: C.ink }} data-testid="keu-admin">
      <div style={{ fontWeight: 800, fontSize: 15 }}>Pengajuan dari Keuangan{d.menunggu.length ? ` (${d.menunggu.length} menunggu)` : ""}</div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 10 }}>
        {!link ? <button type="button" style={btn()} onClick={() => buat(false)} data-testid="keu-buat-link"><Link2 {...ik} />Buat link keuangan</button> : <>
          <button type="button" style={btn({ color: C.green })} onClick={kirim} data-testid="keu-wa"><Send {...ik} />Kirim link lewat WhatsApp</button>
          <button type="button" style={btn()} onClick={async () => { try { await navigator.clipboard.writeText(link); flash("Link disalin"); } catch { window.prompt("Salin link ini:", link); } }} data-testid="keu-salin"><Copy {...ik} />Salin</button>
          <button type="button" style={btn({ color: C.mute })} onClick={() => buat(true)}><RefreshCw {...ik} />Ganti link</button></>}
      </div>
      {d.gaji && link && <GajiKasbon d={d.gaji} {...{ akun, bawaan, pw, setPw, sibuk }} onBayar={bayarGaji} />}
      {msg && <div role="status" style={{ marginTop: 10, fontSize: 14, fontWeight: 700, color: C.gold }} data-testid="keu-msg">{msg}</div>}
      {(d.menunggu.length > 0 || d.selesai.length > 0) && <label style={{ display: "block", marginTop: 12, fontSize: 13, color: C.mute }}>Password ACC Dana (sekali isi untuk semua)<input type="password" autoComplete="off" style={{ ...inp, marginTop: 4, maxWidth: 320, display: "block" }} value={pw} onChange={(e) => setPw(e.target.value)} data-testid="keu-pw" /></label>}
      {d.menunggu.map((x) => { const p = P(x); return (
        <article key={x.id} style={{ borderTop: `1px solid ${C.line}`, marginTop: 12, paddingTop: 12 }} data-testid="keu-menunggu">
          <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}><Isi x={x} /><b style={{ fontSize: 17, whiteSpace: "nowrap" }}>{rp(x.nominal)}</b></div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", gap: 8, margin: "10px 0" }}>
            <label style={{ fontSize: 13, color: C.mute }}>Dari rekening<select style={{ ...inp, marginTop: 4 }} value={p.akun_id} onChange={(e) => ubah(x.id, { akun_id: e.target.value })}>{akun.map((a) => <option key={a.id} value={a.id}>{a.nama}</option>)}</select></label>
            {d.kategori[x.jenis] && <label style={{ fontSize: 13, color: C.mute }}>Masuk biaya<select style={{ ...inp, marginTop: 4 }} value={p.kategori} onChange={(e) => ubah(x.id, { kategori: e.target.value })} data-testid="keu-kategori">{(d.akun_biaya || ["Biaya Kantor", "Gaji Direksi", "Gaji & Honor Admin", "Jasa Profesional", "Biaya Bank & Pajak"]).map((k) => <option key={k}>{k}</option>)}</select></label>}
          </div>
          {x.jenis === "kasbon" && <div style={{ fontSize: 13, color: C.gold, marginBottom: 8 }}>Sisa kasbon {x.kepada} sebelum ini: {rp(d.kasbon[x.kepada])}. Tidak masuk biaya.</div>}
          {x.jenis === "supplier" && <div style={{ fontSize: 13, color: C.mute, marginBottom: 8 }}>Hanya mengurangi saldo bank. Pelunasan tagihannya tetap dicatat di menu Supplier, tab Invoice.</div>}
          <div style={{ display: "flex", gap: 8 }}><button type="button" style={btn({ flex: 2, background: C.gold, borderColor: C.gold, color: "#1a1208" })} disabled={!!sibuk} onClick={() => setujui(x)} data-testid="keu-setujui"><Check {...ik} />{sibuk === x.id ? "Memproses…" : "Setujui"}</button><button type="button" style={btn({ flex: 1, color: C.red })} disabled={!!sibuk} onClick={() => alasan(x, "tolak")} data-testid="keu-tolak"><X {...ik} />Tolak</button></div>
        </article>); })}
      {d.disetujui.length > 0 && <><Judul>Disetujui, belum ditransfer</Judul>{d.disetujui.map((x) => <div key={x.id} style={baris}><Isi x={x} /><span style={{ textAlign: "right" }}><b>{rp(x.nominal)}</b><br /><button type="button" style={btn({ minHeight: 36, fontSize: 13, color: C.red, marginTop: 4 })} onClick={() => alasan(x, "tolak")}>Tarik lagi</button></span></div>)}</>}
      {d.selesai.length > 0 && <details style={{ marginTop: 12 }}><summary style={{ cursor: "pointer", minHeight: 32, fontSize: 14, fontWeight: 700 }}>Sudah ditransfer ({d.selesai.length} terakhir)</summary>{d.selesai.map((x) => <div key={x.id} style={baris}><Isi x={x} /><span style={{ textAlign: "right" }}><b>{rp(x.nominal)}</b><br /><button type="button" style={btn({ minHeight: 36, fontSize: 13, color: C.mute, marginTop: 4 })} onClick={() => alasan(x, "batalkan")} data-testid="keu-batalkan">Batalkan</button></span></div>)}</details>}
      {Object.values(d.kasbon).some((n) => n > 0) && <><Judul>Sisa kasbon</Judul>{Object.entries(d.kasbon).map(([k, v]) => <div key={k} style={baris}><span>{k}</span><b>{rp(v)}</b></div>)}</>}
      {d.saldo.length > 0 && <><Judul>Laporan saldo</Judul>{d.saldo.map((x) => { const s = x.saldo - x.saldo_aplikasi; return <div key={x.akun_id + x.tanggal} style={baris}><span>{x.akun_nama}<br /><span style={{ color: C.mute, fontSize: 13 }}>{tgl(x.tanggal)}</span></span><span style={{ textAlign: "right" }}><b>{rp(x.saldo)}</b><br /><span style={{ fontSize: 13, color: s ? C.gold : C.green }} data-testid="keu-selisih">{s ? `Beda ${rp(s)} dengan aplikasi` : "Cocok dengan aplikasi"}</span></span></div>; })}</>}
    </section>);
}
