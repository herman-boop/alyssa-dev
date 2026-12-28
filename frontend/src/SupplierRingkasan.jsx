import HalamanDokumen from "./HalamanDokumen";
import { modelSupplierDari } from "./SupplierPage";

export default function SupplierRingkasan() { return <HalamanDokumen modul="suppliers" buat={(d) => modelSupplierDari(d)} />; }
