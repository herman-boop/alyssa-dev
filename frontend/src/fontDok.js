/* Font Inter yang dipasang di aplikasi (public/fonts, lisensi OFL), angka selalu selebar (tabular). Dipakai semua dokumen cetak. */
export const asalSitus = () => (typeof window !== "undefined" ? `${window.location.origin}${process.env.PUBLIC_URL || ""}` : "");
export const fontInter = (nama = "Inter Dok") => [["Regular", "400 500"], ["SemiBold", 600], ["Bold", "700 900"]].map(([n, w]) => `@font-face{font-family:"${nama}";font-weight:${w};font-display:block;src:url("${asalSitus()}/fonts/Inter-${n}.ttf") format("truetype")}`).join("");

/* Gambar (html2canvas) digambar di kanvas halaman utama, bukan di iframe dokumen, jadi font harus terpasang di sini juga.
   Tanpa ini teks digambar dengan font pengganti dan jarak angkanya jadi renggang / bertumpuk. */
let siap = null;
export function pasangFontKanvas() {
  if (!siap) {
    siap = Promise.all([["Regular", "400 500"], ["SemiBold", "600"], ["Bold", "700 900"]].map(async ([n, weight]) => {
      const f = await new FontFace("Inter Dok", `url("${asalSitus()}/fonts/Inter-${n}.ttf")`, { weight }).load();
      document.fonts.add(f);
    })).catch(() => { siap = null; });   // gagal (mis. sinyal putus): dicoba lagi di gambar berikutnya
  }
  return siap;
}
