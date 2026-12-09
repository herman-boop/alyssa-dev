/* Tab Rekon-Audit: pintu masuk ke sistem audit & rekonsiliasi bank (Felis-Alyssa).
   Felis memakai login sendiri (cookie SameSite=Lax), jadi tidak bisa ditanam di iframe di domain lain
   tanpa melemahkan keamanannya. Halamannya dibuka di tab baru, langsung ke menu yang dipilih. */
const FELIS = (process.env.REACT_APP_FELIS_URL || "https://felis-alyssa-production.up.railway.app").replace(/\/+$/, "");
const card = { color: "#e6edf3", background: "#161b22", border: "1px solid #30363d", borderRadius: 12, padding: 14, marginBottom: 12 };
const MENU = [
  { ic: "🔍", t: "Audit Pembayaran Supplier", d: "Import rekening koran BCA (PDF, maks. 12 file) dan cocokkan dengan pembayaran supplier.", h: "#/audit" },
  { ic: "🏦", t: "Rekonsiliasi Bank", d: "Pencarian dan rekonsiliasi transaksi rekening koran.", h: "#/rekonsiliasi" },
  { ic: "🧾", t: "Audit Mekari", d: "Audit transaksi Mekari terhadap data bank.", h: "#/mekari" },
];

export default function RekonAuditPage() {
  return (
    <div data-testid="rekon-audit-page" style={{ color: "#e6edf3" }}>
      <div style={{ ...card, fontSize: 12.5, color: "#8b949e" }}>
        Sistem audit &amp; rekonsiliasi bank berjalan di aplikasi Felis (login terpisah). Pilih menu di bawah; halaman terbuka di tab baru.
      </div>
      {MENU.map((m) => (
        <a key={m.h} href={`${FELIS}/${m.h}`} target="_blank" rel="noopener noreferrer" data-testid={`rekon-audit-${m.h.slice(2)}`}
           style={{ ...card, display: "flex", gap: 12, alignItems: "center", textDecoration: "none", color: "inherit" }}>
          <span style={{ fontSize: 28 }}>{m.ic}</span>
          <span style={{ flex: 1 }}><b style={{ display: "block", fontSize: 14.5 }}>{m.t}</b><span style={{ fontSize: 12.5, color: "#8b949e" }}>{m.d}</span></span>
          <span style={{ color: "#58a6ff", fontWeight: 800, fontSize: 12.5 }}>Buka ↗</span>
        </a>
      ))}
    </div>
  );
}
