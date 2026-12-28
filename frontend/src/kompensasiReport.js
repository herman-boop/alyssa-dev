/* eslint-disable */
/* Nomor dokumen Kompensasi. */


export function kompensasiAutoDocNo(d) {
  const now = d ? new Date(d) : new Date();
  return `KMP/AAL/${String(now.getDate()).padStart(2, "0")}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getFullYear()).slice(2)}/${now.getFullYear()}`;
}
