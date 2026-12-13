/* Template "Surat Pengantar Driver" (desain premium, gaya minimalis).
   Fungsi murni: menghasilkan HTML satu kolom 700px untuk dirender ke gambar/PDF (html2canvas + jsPDF).
   mode: "pasangan" = Foto KTP + Foto SIM berdampingan | "sim" = hanya Foto SIM (di tengah).
   Kalau mode "pasangan" tetapi hanya satu foto yang ada, foto itu tampil sendiri di tengah (tanpa kotak kosong). */

const C = { canvas: "#F6F4F0", card: "#FFFFFF", cardSoft: "#FAF9F6", border: "#E5E2DC", text: "#1D242B", muted: "#6B7280", accent: "#0F2942", okBg: "#DCFCE7", okText: "#166534", badBg: "#FEE2E2", badText: "#991B1B" };
const FONT = "Inter,'SF Pro Text','SF Pro Display',-apple-system,'Segoe UI',Roboto,Arial,sans-serif";

export const esc = (v) => String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");

/* Mode awal yang paling masuk akal dari data: ada foto KTP dan SIM -> pasangan; selain itu -> SIM saja. */
export function modeSuratAwal(drv) {
  return drv && drv.foto_ktp && drv.foto_sim ? "pasangan" : "sim";
}

/* Foto yang ditampilkan menurut mode: [{src, label}] (urutan KTP lalu SIM). */
export function fotoSurat(drv, mode) {
  const d = drv || {};
  if (mode === "sim") return d.foto_sim ? [{ src: d.foto_sim, label: "Foto SIM" }] : [];
  return [d.foto_ktp ? { src: d.foto_ktp, label: "Foto KTP" } : null, d.foto_sim ? { src: d.foto_sim, label: "Foto SIM" } : null].filter(Boolean);
}

export function htmlSuratPengantar(drv, { mode = "pasangan", tgl = "", logoUrl = "/logo.png" } = {}) {
  const d = drv || {};
  const fotos = fotoSurat(d, mode);
  const statusOk = String(d.status || "").toLowerCase() === "aktif";
  const status = String(d.status || "—").toUpperCase();
  const nSec = (() => { let n = 1; return () => n++; })();

  const secHead = (num, title) => `
    <div style="display:flex;align-items:center;gap:12px;margin-bottom:16px">
      <div style="width:26px;height:26px;border-radius:8px;background:${C.accent};color:#fff;font-weight:700;font-size:13px;line-height:26px;text-align:center;flex-shrink:0">${num}</div>
      <div style="font-weight:700;font-size:16px;color:${C.text};letter-spacing:-0.2px">${title}</div>
    </div>`;
  const card = (inner, bg = C.card) => `<div style="background:${bg};border:1px solid ${C.border};border-radius:18px;padding:22px 24px;margin-bottom:16px;box-shadow:0 2px 10px rgba(29,36,43,0.06)">${inner}</div>`;
  const row = (k, v, last) => `
    <div style="display:flex;justify-content:space-between;align-items:center;padding:11px 0;${last ? "" : `border-bottom:1px solid ${C.border}`}">
      <span style="color:${C.muted};font-size:13px">${k}</span>
      <span style="font-weight:600;font-size:14px;color:${C.text};text-align:right">${v}</span>
    </div>`;

  const lebar = fotos.length === 2 ? 290 : 360;
  const tinggi = Math.round(lebar / 1.586); // rasio kartu identitas
  const fotoBox = (f) => `
    <div style="width:${lebar}px;text-align:center">
      <div style="width:${lebar}px;height:${tinggi}px;border:1px solid ${C.border};border-radius:14px;background:${C.cardSoft};overflow:hidden">
        <img src="${esc(f.src)}" crossorigin="anonymous" style="width:${lebar}px;height:${tinggi}px;object-fit:cover;display:block" />
      </div>
      <div style="font-size:12px;color:${C.muted};margin-top:8px;font-weight:500">${f.label}</div>
    </div>`;

  const s1 = nSec();
  const sDok = fotos.length ? nSec() : null;
  const sPer = nSec();
  const sPen = nSec();

  return `
  <div style="background:${C.canvas};padding:26px;font-family:${FONT};color:${C.text};width:700px;box-sizing:border-box">
    <div style="display:flex;justify-content:space-between;align-items:flex-start;padding-bottom:16px;margin-bottom:20px;border-bottom:3px solid ${C.accent}">
      <div style="padding-right:16px">
        <div style="font-size:24px;font-weight:800;color:${C.text};letter-spacing:-0.4px">SURAT PENGANTAR DRIVER</div>
        <div style="font-size:12.5px;color:${C.muted};margin-top:5px">PT Alyssa Auto Logistik – Solusi Transportasi &amp; Logistik Kendaraan</div>
      </div>
      <div style="border-left:1px solid ${C.border};padding-left:16px;text-align:right;flex-shrink:0">
        <div style="font-size:11px;color:${C.muted}">Diterbitkan</div>
        <div style="font-weight:700;font-size:14px;margin-top:3px">${esc(tgl)}</div>
      </div>
    </div>

    ${card(`${secHead(s1, "Data Driver")}
      ${row("Nama Driver", `<b style="font-size:16px;letter-spacing:0.3px">${esc(String(d.nama || "—").toUpperCase())}</b>`)}
      ${row("No. KTP", esc(d.no_ktp || "—"))}
      ${row("No. SIM", `${esc(d.no_sim || "—")}${d.tipe_sim ? ` (SIM ${esc(d.tipe_sim)})` : ""}`)}
      ${row("Status", `<span style="display:inline-block;font-weight:700;font-size:12px;padding:4px 14px;border-radius:999px;background:${statusOk ? C.okBg : C.badBg};color:${statusOk ? C.okText : C.badText}">${esc(status)}</span>`, true)}`)}

    ${fotos.length ? card(`${secHead(sDok, "Dokumen &amp; Foto")}
      <div style="display:flex;justify-content:center;gap:20px">${fotos.map(fotoBox).join("")}</div>`) : ""}

    ${card(`${secHead(sPer, "Pernyataan")}
      <div style="font-size:13.5px;color:${C.text};line-height:1.7">Surat ini menyatakan bahwa driver tersebut di atas adalah tenaga pengiriman resmi dari PT Alyssa Auto Logistik dan berwenang untuk melakukan pengiriman kendaraan atas nama perusahaan.</div>`, C.cardSoft)}

    ${card(`${secHead(sPen, "Pengesahan")}
      <div style="display:flex;align-items:center">
        <div style="flex:1;font-size:13px;color:${C.muted};line-height:1.8">
          Diterbitkan oleh<br/><b style="color:${C.text};font-size:15px">PT Alyssa Auto Logistik</b><br/>${esc(tgl)}
        </div>
        <div style="border-left:1px solid ${C.border};padding-left:24px;margin-left:16px">
          <div style="border:2px solid ${C.accent};border-radius:50%;width:84px;height:84px;background:#fff;text-align:center;overflow:hidden">
            <img src="${esc(logoUrl)}" crossorigin="anonymous" style="width:58px;height:58px;object-fit:contain;margin-top:12px" />
          </div>
        </div>
      </div>`)}
  </div>`;
}
