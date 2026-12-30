/* Template "Surat Pengantar Driver": satu halaman A4 (794 x 1123 px) untuk html2canvas + jsPDF. Fungsi murni.
   mode "pasangan" = KTP + SIM, "sim" = SIM saja. Kartu foto hanya tampil untuk foto yang ada (tidak ada kotak kosong).
   html2canvas tidak mendukung clip-path dan object-fit, jadi pita miring digambar dengan SVG dan foto memakai background-size. */
import { DOC_BRAND } from "./docTheme";

const C = { navy: "#0b1f3a", teal: "#12a5b5", tinta: "#111a28", redup: "#475569", garis: "#cbd5e1", lembut: "#f5f8fb" };
const FONT = "Inter,'Segoe UI',Arial,sans-serif";
export const LEBAR_SURAT = 794, TINGGI_SURAT = 1123;

export const esc = (v) => String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
const url = (s) => esc(encodeURI(decodeURI(s)).replace(/[()']/g, (c) => `%${c.charCodeAt(0).toString(16)}`));
const svg = (w, h, isi) => `<img src="data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${isi}</svg>`)}" width="${w}" height="${h}" style="display:block;width:${w}px;height:${h}px;max-width:none" />`;
/* Nomor identitas hanya 4 angka terakhir; nomor lengkap sudah ada di foto kartunya. */
export const samar = (v) => { const s = String(v || "").replace(/\s/g, ""); return s ? "*".repeat(Math.max(4, Math.min(12, s.length - 4))) + s.slice(-4) : "-"; };
const NAMA_SIM = { A: "SIM A", B1: "SIM B I", B2: "SIM B II", C: "SIM C", D: "SIM D" };

/* Mode awal yang paling masuk akal dari data: ada foto KTP dan SIM -> pasangan; selain itu -> SIM saja. */
export function modeSuratAwal(drv) {
  return drv && drv.foto_ktp && drv.foto_sim ? "pasangan" : "sim";
}

/* Kartu foto yang dicetak, urutan KTP, SIM, STNK, mobil. */
export function fotoSurat(drv, mode, { mobil = true, stnk = true } = {}) {
  const d = drv || {};
  return [mode !== "sim" && ["ktp", "KTP"], ["sim", "SIM"], stnk && ["stnk", "STNK"], mobil && ["mobil", "FOTO KENDARAAN"]].filter((x) => x && d[`foto_${x[0]}`]).map(([k, label]) => ({ k, src: d[`foto_${k}`], label }));
}

const IKON = {
  orang: '<circle cx="9" cy="6" r="3.6"/><path d="M2 17c0-4 3-6 7-6s7 2 7 6z"/>',
  foto: '<path fill-rule="evenodd" d="M1 3h16v12H1zM3 5v7l3.500-3.500 2.500 2.500 3-3L15 11V5z"/>',
  pena: '<path d="M2 16l1-4L12 3l3 3-9 9z"/><path d="M9 16h7v1.500H9z"/>',
  cap: '<path d="M6 8a3.500 3.500 0 1 1 6 0c-.6 1-.6 2 0 3h3v3H3v-3h3c.6-1 .6-2 0-3zM3 15.500h12V17H3z"/>',
};
/* Judul bagian: pita navy berujung miring dengan aksen teal, garis tipis sampai tepi. */
function judul(teks, ikon, lebar) {
  const h = 32;
  return `<div style="position:relative;height:${h}px;margin-bottom:12px">
    <div style="position:absolute;left:0;right:0;top:${h / 2}px;height:1px;background:${C.garis}"></div>
    <div style="position:absolute;left:0;top:0;background:#fff">${svg(lebar + 26, h, `<path d="M6 0H${lebar}L${lebar - 16} ${h}H0V6Q0 0 6 0z" fill="${C.navy}"/><path d="M${lebar + 6} 0h9L${lebar - 1} ${h}h-9z" fill="${C.teal}"/><g transform="translate(16 7)" fill="#fff">${IKON[ikon]}</g>`)}</div>
    <div style="position:absolute;left:46px;top:0;line-height:${h}px;font-size:15px;font-weight:700;color:#fff;white-space:nowrap">${teks}</div>
  </div>`;
}

export function htmlSuratPengantar(drv, { mode = "pasangan", tgl = "", nomor = "", logoUrl = "/logo.png", kendaraan = {} } = {}) {
  const d = drv || {}, foto = fotoSurat(d, mode, kendaraan), aktif = String(d.status || "").toLowerCase() === "aktif";
  const baris = (k, v) => `<div style="display:flex;align-items:center;min-height:26px;font-size:15px"><div style="width:120px;color:${C.redup}">${k}</div><div style="width:18px;color:${C.redup}">:</div><div style="font-weight:700">${v}</div></div>`;
  const meta = (k, v) => `<div style="font-size:12px;color:${C.redup};line-height:16px">${k}</div><div style="font-size:14px;font-weight:700;line-height:19px;white-space:nowrap">${v}</div>`;
  // 1 foto: satu kartu besar di tengah; 2 atau lebih: dua kolom
  const W = 714, lk = foto.length === 1 ? 470 : (W - 16) / 2, padat = foto.length > 2, tf = foto.length === 1 ? 285 : padat ? 150 : 212, sela = padat ? 13 : 18;   // padat: 2 baris kartu tetap muat satu halaman
  const kartu = foto.map((f) => `
    <div style="width:${lk}px;box-sizing:border-box;border:1px solid ${C.garis};border-radius:10px;background:#fff;padding:${padat ? 6 : 8}px 8px 0">
      <div style="height:${tf}px;border-radius:6px;background:${C.lembut} url(&quot;${url(f.src)}&quot;) center/contain no-repeat"></div>
      <div style="height:${padat ? 26 : 32}px;line-height:${padat ? 26 : 32}px;text-align:center;font-size:14px;font-weight:700">${f.label}</div>
    </div>`).join("");
  const nopol = String(d.nopol_mobil || "").trim(), noSim = [d.no_sim && samar(d.no_sim), NAMA_SIM[d.tipe_sim] || (d.tipe_sim && `SIM ${esc(d.tipe_sim)}`)].filter(Boolean);

  return `
  <div style="position:relative;width:${LEBAR_SURAT}px;height:${TINGGI_SURAT}px;box-sizing:border-box;background:#fff;color:${C.tinta};font-family:${FONT};overflow:hidden">
    <div style="position:absolute;right:0;top:0">${svg(330, 22, `<path d="M0 0h70l22 22H22z" fill="${C.teal}"/><path d="M70 0h260v22H92z" fill="${C.navy}"/>`)}</div>
    <div style="position:absolute;left:40px;right:40px;top:38px">
      <div style="display:flex;align-items:center;justify-content:space-between">
        <div style="display:flex;align-items:center">
          <img src="${esc(logoUrl)}" crossorigin="anonymous" style="width:78px;height:78px;display:block" />
          <div style="border-left:1px solid ${C.garis};margin-left:16px;padding:8px 0 8px 16px">
            <div style="font-size:22px;font-weight:700;color:${C.navy};line-height:28px;white-space:nowrap">PT. ALYSSA AUTO LOGISTIK</div>
            <div style="font-size:13px;color:${C.redup};line-height:18px">Solusi Transportasi &amp; Logistik Kendaraan</div>
          </div>
        </div>
        <div style="border-left:1px solid ${C.garis};padding-left:18px">${nomor ? meta("No. Dokumen", esc(nomor)) + '<div style="height:6px"></div>' : ""}${meta("Tanggal", esc(tgl))}</div>
      </div>
      <div style="font-size:30px;font-weight:700;color:${C.navy};line-height:38px;margin-top:14px">SURAT PENGANTAR DRIVER</div>
      <div style="position:relative;height:4px;margin:6px 0 18px"><div style="position:absolute;left:0;right:0;top:2px;height:1px;background:${C.garis}"></div><div style="position:absolute;left:0;top:0;width:130px;height:4px;background:${C.teal}"></div></div>

      ${judul("DATA DRIVER", "orang", 200)}
      <div style="display:flex;align-items:center;border:1px solid ${C.garis};border-radius:10px;padding:${padat ? 10 : 14}px 20px;margin-bottom:${sela}px">
        ${d.foto_selfie ? `<div style="width:104px;height:130px;flex-shrink:0;border-radius:8px;background:${C.lembut} url(&quot;${url(d.foto_selfie)}&quot;) center/cover no-repeat"></div><div style="width:1px;height:120px;background:${C.garis};margin:0 22px;flex-shrink:0"></div>` : ""}
        <div style="min-width:0">
          <div style="font-size:${String(d.nama || "").length > 34 ? 16 : 21}px;font-weight:700;color:${C.navy};line-height:27px;margin-bottom:4px">${esc(String(d.nama || "-").toUpperCase())}</div>
          ${baris("No. Identitas", samar(d.no_ktp))}
          ${baris("No. SIM", noSim.join(", ") || "-")}
          ${nopol ? baris("No. Polisi", esc(nopol)) : ""}
          ${baris("Status", `<div style="padding:0 16px;line-height:24px;border-radius:6px;font-size:14px;background:${aktif ? "#d3f5dc" : "#fee2e2"};color:${aktif ? "#14532d" : "#991b1b"}">${esc(String(d.status || "-").toUpperCase())}</div>`)}
        </div>
      </div>

      ${foto.length ? `${judul("DOKUMEN &amp; FOTO", "foto", 226)}<div style="display:flex;flex-wrap:wrap;justify-content:center;gap:12px 16px;margin-bottom:${sela}px">${kartu}</div>` : ""}

      ${judul("PERNYATAAN", "pena", 190)}
      <div style="font-size:15px;line-height:23px;margin-bottom:${sela}px">Driver yang tercantum merupakan mitra pengiriman yang ditunjuk untuk melaksanakan pengiriman melalui koordinasi PT Alyssa Auto Logistik.</div>

      ${judul("PENGESAHAN", "cap", 194)}
      <div style="display:flex;align-items:flex-end;height:${padat ? 72 : 84}px">
        <div style="flex:1;align-self:flex-start"><div style="font-size:16px;font-weight:700;color:${C.navy};line-height:24px">PT Alyssa Auto Logistik</div><div style="font-size:14px;color:${C.redup};line-height:20px">${esc(tgl)}</div></div>
        <div style="width:1px;height:${padat ? 66 : 76}px;background:${C.garis}"></div>
        <div style="flex:1;padding-left:40px"><div style="border-bottom:1px solid ${C.tinta}"></div></div>
      </div>
    </div>
    <div style="position:absolute;left:0;bottom:0">${svg(LEBAR_SURAT, 34, `<path d="M0 0h${LEBAR_SURAT}v34H0z" fill="${C.navy}"/><path d="M700 34l26-34h30l-26 34z" fill="${C.teal}"/>`)}</div>
    <div style="position:absolute;left:40px;bottom:0;line-height:34px;font-size:13px;color:#fff">alyssalogistik.co.id &nbsp;|&nbsp; ${esc(DOC_BRAND.phone)}</div>
  </div>`;
}
