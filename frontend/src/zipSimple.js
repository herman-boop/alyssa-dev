/* ZIP sederhana tanpa pustaka tambahan: metode STORE (tanpa kompres). Cukup untuk JPG/PDF karena isinya sudah terkompres.
   files: array File/Blob (nama dari .name). Mengembalikan Blob application/zip. Nama berkas UTF-8. Maks 65535 berkas, tiap berkas < 4 GB. */
let TABEL = null;
function crc32(u8) {
  if (!TABEL) { TABEL = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; TABEL[n] = c >>> 0; } }
  let c = 0xffffffff; for (let i = 0; i < u8.length; i++) c = TABEL[(c ^ u8[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
const enc = new TextEncoder();
const u16 = (n) => [n & 0xff, (n >>> 8) & 0xff];
const u32 = (n) => [n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff];

export async function buatZip(files, tanggal = new Date()) {
  const dosJam = (tanggal.getHours() << 11) | (tanggal.getMinutes() << 5) | (tanggal.getSeconds() >> 1);
  const dosTgl = (((tanggal.getFullYear() - 1980) & 0x7f) << 9) | ((tanggal.getMonth() + 1) << 5) | tanggal.getDate();
  const bagian = [], pusat = []; let pos = 0;
  for (const f of files) {
    const data = new Uint8Array(await f.arrayBuffer()), nama = enc.encode(f.name || "berkas"), crc = crc32(data);
    const lokal = new Uint8Array([...u32(0x04034b50), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(dosJam), ...u16(dosTgl), ...u32(crc), ...u32(data.length), ...u32(data.length), ...u16(nama.length), ...u16(0)]);
    bagian.push(lokal, nama, data);
    pusat.push(new Uint8Array([...u32(0x02014b50), ...u16(20), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(dosJam), ...u16(dosTgl), ...u32(crc), ...u32(data.length), ...u32(data.length), ...u16(nama.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(pos)]), nama);
    pos += lokal.length + nama.length + data.length;
  }
  const ukuranPusat = pusat.reduce((t, x) => t + x.length, 0);
  const akhir = new Uint8Array([...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(files.length), ...u16(files.length), ...u32(ukuranPusat), ...u32(pos), ...u16(0)]);
  return new Blob([...bagian, ...pusat, akhir], { type: "application/zip" });
}
