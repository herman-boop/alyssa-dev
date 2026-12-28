import HalamanDokumen from "./HalamanDokumen";
import { kompensasiAutoDocNo } from "./kompensasiReport";
import { modelKompensasi } from "./modelLaporan";

export default function KompensasiRingkasan() {
  return <HalamanDokumen modul="kompensasi" buat={(d) => modelKompensasi(d, d.tagihan_grup || [{ items: d.items || [], legacy: true }], d.payments || [], { noDok: kompensasiAutoDocNo() })} />;
}
