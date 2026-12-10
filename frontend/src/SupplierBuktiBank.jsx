/* Panel kecil di halaman Supplier: transfer bank yang sudah ditautkan ke supplier ini lewat menu Rekon-Audit.
   HANYA bukti: tidak mengubah tagihan, pembayaran, atau sisa transfer. Total dipisah per rekening (PT / CV) karena
   kedua perusahaan membayar sebagian supplier yang sama dari rekening berbeda. Uang keluar, pengembalian (uang masuk), dan
   bersihnya ditampilkan terpisah. Dimuat saat dibuka, bukan saat halaman dibuka. */
import { useState } from "react";
import axios from "axios";

const rp = (n) => "Rp " + (Number(n) || 0).toLocaleString("id-ID", { maximumFractionDigits: 2 });
const fTgl = (s) => { const [y, m, d] = String(s || "").slice(0, 10).split("-"); return y && m && d ? `${d}/${m}/${y}` : s || ""; };

export default function SupplierBuktiBank({ supplierId, headers, api }) {
  const [data, setData] = useState(null);
  const [galat, setGalat] = useState("");
  const [loading, setLoading] = useState(false);

  const muat = async () => {
    setLoading(true); setGalat("");
    try { setData((await axios.get(`${api}/admin/rekon-bank/bukti-supplier/${encodeURIComponent(supplierId)}`, { headers })).data); }
    catch (e) { setGalat(e?.response?.data?.detail || e?.message || "Gagal memuat"); }
    finally { setLoading(false); }
  };

  return (
    <details style={{ background: "#161b22", border: "1px solid #21262d", borderRadius: 12, padding: "10px 12px", marginBottom: 12, color: "#e6edf3" }}
      onToggle={(e) => { if (e.target.open) muat(); }} data-testid="sup-bukti-bank">
      <summary style={{ cursor: "pointer", fontWeight: 800, fontSize: 13 }}>🏦 Bukti transfer bank (dari Rekon-Audit)</summary>
      <div style={{ fontSize: 11.5, color: "#8b949e", margin: "6px 0 8px" }}>
        Transfer bank yang sudah ditautkan ke supplier ini (uang keluar dan pengembalian dana). Ini bukti saja: tagihan dan sisa transfer di atas tidak berubah. Tautkan dari menu Keuangan → Rekon-Audit.
      </div>
      {loading ? <div style={{ fontSize: 12 }}>⏳ Memuat…</div> : null}
      {galat ? <div style={{ fontSize: 12, color: "#f85149" }}>{galat}</div> : null}
      {data && !loading ? (
        data.jumlah === 0 ? (
          <div style={{ fontSize: 12.5, color: "#d29922" }}>Belum ada transfer bank yang ditautkan. Ini bukan berarti belum dibayar: bisa jadi memang belum ditautkan.</div>
        ) : (
          <>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 8 }}>
              {data.total_per_entitas.map((x) => (
                <div key={x.entitas} style={{ background: "#0d1117", borderRadius: 8, padding: "6px 10px" }}>
                  <div style={{ fontSize: 10.5, color: "#8b949e" }}>{x.label}</div>
                  <div style={{ fontSize: 12 }}>Keluar <b style={{ color: "#f85149" }}>{rp(x.keluar)}</b></div>
                  {x.masuk > 0 ? <div style={{ fontSize: 12 }}>Pengembalian <b style={{ color: "#3fb950" }}>{rp(x.masuk)}</b></div> : null}
                  {x.masuk > 0 ? <div style={{ fontSize: 12 }}>Bersih <b>{rp(x.bersih)}</b></div> : null}
                </div>
              ))}
              <div style={{ background: "#0d1117", borderRadius: 8, padding: "6px 10px" }}><div style={{ fontSize: 10.5, color: "#8b949e" }}>Jumlah transfer</div><b>{data.jumlah}</b></div>
            </div>
            <div style={{ overflowX: "auto" }}>
              <table style={{ borderCollapse: "collapse", width: "100%", minWidth: 480, fontSize: 12.5 }}>
                <tbody>
                  {data.items.map((t) => (
                    <tr key={t.transaksi_id}>
                      <td style={{ padding: "5px 6px", borderTop: "1px solid #21262d", whiteSpace: "nowrap" }}>{fTgl(t.tanggal)}</td>
                      <td style={{ padding: "5px 6px", borderTop: "1px solid #21262d" }}>{t.keterangan}{t.catatan ? <div style={{ fontSize: 11, color: "#8b949e" }}>{t.catatan}</div> : null}</td>
                      <td style={{ padding: "5px 6px", borderTop: "1px solid #21262d", textAlign: "right", whiteSpace: "nowrap", color: t.arah === "masuk" ? "#3fb950" : "#f85149" }}>{t.arah === "masuk" ? "+ " : "− "}{rp(t.nominal)}</td>
                      <td style={{ padding: "5px 6px", borderTop: "1px solid #21262d", fontSize: 11, color: "#8b949e" }}>{t.entitas === "CV_ALYSSA_TRANS_UTAMA" ? "CV" : "PT"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )
      ) : null}
    </details>
  );
}
