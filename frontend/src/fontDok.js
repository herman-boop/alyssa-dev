/* Font Inter yang dipasang di aplikasi (public/fonts, lisensi OFL), angka selalu selebar (tabular). Dipakai semua dokumen cetak. */
export const asalSitus = () => (typeof window !== "undefined" ? `${window.location.origin}${process.env.PUBLIC_URL || ""}` : "");
export const fontInter = (nama = "Inter Dok") => [["Regular", "400 500"], ["SemiBold", 600], ["Bold", "700 900"]].map(([n, w]) => `@font-face{font-family:"${nama}";font-weight:${w};font-display:block;src:url("${asalSitus()}/fonts/Inter-${n}.ttf") format("truetype")}`).join("");
