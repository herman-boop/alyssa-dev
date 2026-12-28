import HalamanDokumen from "./HalamanDokumen";
import { modelSelisih } from "./modelLaporan";
import { susunSelisih } from "./selisihLaporan";
import { selisihAutoDocNo } from "./selisihReport";

export default function SelisihRingkasan() { return <HalamanDokumen modul="selisih" buat={(d) => modelSelisih(susunSelisih(d), { noDok: selisihAutoDocNo() })} />; }
