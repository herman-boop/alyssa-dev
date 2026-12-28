// Menu "Dokumen": arsip berkas perusahaan yang siap diambil. Isinya file statis di /public/arsip,
// jadi tidak menyentuh database. Tambah berkas baru = tambah satu entri di ARSIP di bawah.
const BASE = `${process.env.PUBLIC_URL || ""}/arsip`;

const ARSIP = [
  {
    id: "kop-surat",
    judul: "Kop Surat",
    ket: "Kosong, ukuran A4, siap diketik.",
    catatan: "Halaman 1 memakai kop lengkap (logo, alamat, telepon, NPWP). Halaman berikutnya otomatis memakai kop ringkas. Untuk mengetik kontrak atau surat sendiri, pakai file Word. Untuk dikirim ke pelanggan atau dicetak, pakai PDF atau gambar.",
    pratinjau: `${BASE}/kop-surat-pt-alyssa-auto-logistik.png`,
    format: [
      { k: "pdf", label: "PDF", ikon: "📄", href: `${BASE}/kop-surat-pt-alyssa-auto-logistik.pdf`, buka: true },
      { k: "png", label: "Gambar", ikon: "🖼️", href: `${BASE}/kop-surat-pt-alyssa-auto-logistik.png`, unduh: "Kop-Surat-PT-Alyssa-Auto-Logistik.png" },
      { k: "docx", label: "Word", ikon: "📝", href: `${BASE}/kop-surat-pt-alyssa-auto-logistik.docx`, unduh: "Kop-Surat-PT-Alyssa-Auto-Logistik.docx" },
    ],
  },
];

export default function ArsipDokumen() {
  return (
    <div style={{ maxWidth: 720, margin: "0 auto", padding: "6px 4px 40px" }} data-testid="arsip-dokumen">
      <div style={{ fontSize: 19, fontWeight: 800, color: "#e6edf3" }}>Dokumen</div>
      <div style={{ fontSize: 12.5, color: "#8b97ab", margin: "4px 0 16px", lineHeight: 1.6 }}>
        Arsip berkas perusahaan. Tap berkasnya untuk membuka, atau pilih format di bawahnya.
      </div>

      {ARSIP.map((a) => (
        <div key={a.id} data-testid={`arsip-${a.id}`} style={{ background: "#111a2c", border: "1px solid #1f2b44", borderRadius: 16, padding: 14, display: "flex", gap: 14, flexWrap: "wrap" }}>
          <a href={a.format[0].href} target="_blank" rel="noreferrer" data-testid={`arsip-${a.id}-buka`} title="Buka"
            style={{ flex: "0 0 132px", display: "block", borderRadius: 8, overflow: "hidden", border: "1px solid #2a3858", background: "#fff", lineHeight: 0 }}>
            <img src={a.pratinjau} alt={`Pratinjau ${a.judul}`} style={{ width: "100%", height: "auto", display: "block" }} />
          </a>
          <div style={{ flex: "1 1 220px", minWidth: 0 }}>
            <div style={{ fontSize: 16, fontWeight: 800, color: "#fff" }}>{a.judul}</div>
            <div style={{ fontSize: 12.5, color: "#c9973a", fontWeight: 700, margin: "3px 0 8px" }}>{a.ket}</div>
            <div style={{ fontSize: 12, color: "#9aa7bd", lineHeight: 1.6 }} data-testid={`arsip-${a.id}-catatan`}>
              <b style={{ color: "#c8d2e4" }}>Catatan:</b> {a.catatan}
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 12 }}>
              {a.format.map((f) => (
                <a key={f.k} href={f.href} {...(f.buka ? { target: "_blank", rel: "noreferrer" } : { download: f.unduh })} data-testid={`arsip-${a.id}-${f.k}`}
                  style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "10px 14px", borderRadius: 11, border: "1px solid #c9973a", background: f.k === "pdf" ? "#c9973a" : "transparent", color: f.k === "pdf" ? "#0a1628" : "#e9c987", fontSize: 13, fontWeight: 800, textDecoration: "none" }}>
                  <span aria-hidden="true">{f.ikon}</span>{f.label}
                </a>
              ))}
            </div>
          </div>
        </div>
      ))}

      <div style={{ fontSize: 11.5, color: "#6b7688", marginTop: 16, lineHeight: 1.6 }}>
        Dokumen BASTK dan resi tiap pengiriman ada di tab Dokumen pada “Detail Pengiriman” di masing-masing pesanan.
      </div>
    </div>
  );
}
