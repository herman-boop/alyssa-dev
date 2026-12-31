/* Tagihan yang diisi supplier lewat link pribadinya (/tagihan/{token}).
   LinkTagihan : link + salin/kirim WhatsApp, ditaruh di bawah ID supplier.
   TagihanMasuk: daftar tagihan yang menunggu. Terima = jadi 1 nomor pembelian; Tolak = tidak dicatat. */
import { useCallback, useEffect, useRef, useState } from "react";
import axios from "axios";
import { Check, Copy, Inbox, Link2, RefreshCw, Send, X } from "lucide-react";

const ik = { size: 15, strokeWidth: 2, "aria-hidden": true };
const C = { card: "#161b22", line: "#30363d", ink: "#e6edf3", mute: "#9aa4b2", gold: "#EF9F27", blue: "#58a6ff", green: "#3fb950", red: "#ff7b72" };
const btn = (x) => ({ display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 6, minHeight: 40, padding: "8px 13px", borderRadius: 9, border: `1px solid ${C.line}`, background: "none", color: C.ink, fontSize: 13, fontWeight: 700, cursor: "pointer", ...x });
const rp = (n) => "Rp " + (Number(n) || 0).toLocaleString("id-ID");
const galat = (e, d) => { const x = e?.response?.data?.detail; return typeof x === "string" ? x : d; };
const waktu = (s) => { const d = new Date(s); return isNaN(d) ? "" : d.toLocaleString("id-ID", { timeZone: "Asia/Jakarta", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) + " WIB"; };

export function LinkTagihan({ api, headers, supplier, token, onToken, flash }) {
  const [sibuk, setSibuk] = useState(false);
  const link = token ? `${window.location.origin}/tagihan/${token}` : "";
  const buat = async (ganti) => {
    if (ganti && !window.confirm("Buat link baru? Link lama langsung tidak bisa dipakai lagi.")) return;
    setSibuk(true);
    try { const r = await axios.post(`${api}/admin/suppliers/${supplier.id}/link-tagihan`, { ganti: !!ganti }, { headers }); onToken(r.data.token); }
    catch (e) { flash(galat(e, "Link gagal dibuat. Coba lagi.")); }
    setSibuk(false);
  };
  const salin = async () => { try { await navigator.clipboard.writeText(link); flash("Link tagihan disalin"); } catch { window.prompt("Salin link ini:", link); } };
  const kirim = () => {
    const teks = `Halo ${supplier.nama},\n\nMulai sekarang tagihan ke PT Alyssa Auto Logistik diisi lewat link ini:\n${link}\n\nIsi tipe, nopol atau no. rangka, asal, tujuan, dan harga, lalu tekan KIRIM. Simpan link ini, bisa dipakai terus. Terima kasih.`;
    let no = String(supplier.no_hp || "").replace(/\D/g, ""); if (no.startsWith("0")) no = "62" + no.slice(1); else if (no.startsWith("8")) no = "62" + no;
    window.open(`https://wa.me/${no.length >= 10 ? no : ""}?text=${encodeURIComponent(teks)}`, "_blank", "noopener");
  };
  return (
    <div style={{ marginTop: 10, display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }} data-testid="sup-link-tagihan">
      {!token ? <button type="button" style={btn({ color: C.blue, borderColor: "#1f6feb" })} onClick={() => buat(false)} disabled={sibuk} data-testid="sup-link-buat"><Link2 {...ik} />{sibuk ? "Membuat…" : "Buat link tagihan supplier"}</button> : <>
        <span style={{ flex: "1 1 100%", fontSize: 12, color: C.mute, overflowWrap: "anywhere" }}>Link tagihan: <span style={{ color: C.ink }} data-testid="sup-link-teks">{link}</span></span>
        <button type="button" style={btn({ color: C.blue, borderColor: "#1f6feb" })} onClick={salin} data-testid="sup-link-salin"><Copy {...ik} />Salin link</button>
        <button type="button" style={btn({ color: C.green, borderColor: "#238636" })} onClick={kirim} data-testid="sup-link-wa"><Send {...ik} />Kirim WhatsApp</button>
        <button type="button" style={btn({ color: C.mute })} onClick={() => buat(true)} disabled={sibuk} data-testid="sup-link-ganti"><RefreshCw {...ik} />Ganti link</button>
      </>}
    </div>);
}

export function TagihanMasuk({ api, headers, supplier, onData, onBuka, onTerima, flash }) {
  const [semua, setSemua] = useState([]), [items, setItems] = useState([]), [sibuk, setSibuk] = useState("");
  const id = supplier ? supplier.id : "", kini = useRef(id); kini.current = id;
  const muat = useCallback(async () => {
    try { const r = await axios.get(`${api}/admin/suppliers/tagihan-masuk`, { headers }); setSemua(r.data.items || []); } catch { /* pemberitahuan saja */ }
    if (!id) { setItems([]); return; }
    try { const r = await axios.get(`${api}/admin/suppliers/${id}/tagihan`, { headers }); if (kini.current === id) { setItems(r.data.items || []); onData({ token: r.data.token || "" }); } }
    catch { if (kini.current === id) flash("Tagihan masuk gagal dimuat."); }
  }, [api, id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setItems([]); onData({ token: "" }); muat(); }, [muat]); // eslint-disable-line react-hooks/exhaustive-deps
  const terima = async (t) => {
    if (t.pernah.length && !window.confirm(`Unit dan rute ini sudah pernah dicatat di supplier ini: ${t.pernah.join(", ")}.\n\nTetap terima sebagai pembelian baru?`)) return;
    setSibuk(t.id);
    try { const r = await axios.post(`${api}/admin/suppliers/${id}/tagihan/${t.id}/terima`, {}, { headers }); flash(`Diterima, nomor pembelian ${r.data.no_faktur}`); onTerima(); }
    catch (e) { flash(galat(e, "Gagal menerima. Coba lagi, data tidak akan dobel.")); }
    await muat(); setSibuk("");
  };
  const tolak = async (t) => {
    const alasan = window.prompt("Alasan ditolak (terlihat oleh supplier):", "");
    if (alasan === null) return;
    setSibuk(t.id);
    try { await axios.post(`${api}/admin/suppliers/${id}/tagihan/${t.id}/tolak`, { alasan }, { headers }); flash("Tagihan ditolak"); }
    catch (e) { flash(galat(e, "Gagal menolak. Coba lagi.")); }
    await muat(); setSibuk("");
  };
  const lain = Object.values(semua.filter((t) => t.supplier_id !== id).reduce((a, t) => { const x = a[t.supplier_id] || (a[t.supplier_id] = { id: t.supplier_id, nama: t.supplier_nama, n: 0, total: 0 }); x.n += 1; x.total += t.total; return a; }, {}));
  if (!items.length && !lain.length) return null;
  return (
    <section style={{ background: C.card, border: `1px solid ${C.gold}`, borderRadius: 14, padding: 14, marginBottom: 14, color: C.ink }} aria-label="Tagihan masuk dari supplier" data-testid="tagihan-masuk">
      <div style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 800, fontSize: 15 }}><Inbox size={18} color={C.gold} aria-hidden="true" />Tagihan masuk dari supplier</div>
      {lain.map((x) => <button key={x.id} type="button" onClick={() => onBuka(x.id, x.nama)} data-testid={`tagihan-buka-${x.id}`} style={btn({ width: "100%", marginTop: 10, justifyContent: "space-between", flexWrap: "wrap", textAlign: "left" })}><span>{x.nama} ({x.n})</span><span style={{ color: C.gold }}>{rp(x.total)}</span></button>)}
      {items.map((t) => (
        <article key={t.id} style={{ borderTop: `1px solid ${C.line}`, marginTop: 12, paddingTop: 12 }} data-testid="tagihan-item">
          <div style={{ fontSize: 12, color: C.mute }}>{supplier.nama}, dikirim {waktu(t.created_at)}</div>
          {t.items.map((b, i) => (
            <div key={i} style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "8px 0", fontSize: 13.5 }}>
              <div style={{ minWidth: 0, overflowWrap: "anywhere" }}><b>{b.vehicle_type}</b>{(b.nopol || b.no_rangka) && <span> {b.nopol || b.no_rangka}</span>}{(b.asal_kota || b.tujuan_kota) && <div style={{ color: C.mute, fontSize: 12.5 }}>{[b.asal_kota, b.tujuan_kota].filter(Boolean).join(" ke ")}</div>}</div>
              <b style={{ whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>{rp(b.total_harga)}</b>
            </div>))}
          {t.catatan && <div style={{ fontSize: 12.5, color: C.mute, overflowWrap: "anywhere" }}>Catatan: {t.catatan}</div>}
          {t.pernah.length > 0 && <div style={{ fontSize: 12.5, color: C.gold, marginTop: 6 }}>Unit dan rute ini sudah pernah dicatat: {t.pernah.join(", ")}. Cek dulu, bisa jadi tagihan dobel.</div>}
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 15, fontWeight: 800, margin: "8px 0 12px" }}><span>Total</span><span data-testid="tagihan-total">{rp(t.total)}</span></div>
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" style={btn({ flex: 2, minHeight: 46, background: C.gold, borderColor: C.gold, color: "#1a1208" })} disabled={!!sibuk} onClick={() => terima(t)} data-testid="tagihan-terima"><Check {...ik} />{sibuk === t.id ? "Memproses…" : "Terima"}</button>
            <button type="button" style={btn({ flex: 1, minHeight: 46, color: C.red })} disabled={!!sibuk} onClick={() => tolak(t)} data-testid="tagihan-tolak"><X {...ik} />Tolak</button>
          </div>
        </article>))}
    </section>);
}
