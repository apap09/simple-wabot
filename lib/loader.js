/**
 * Memuat semua fitur dari folder `fitur/`.
 * Satu file = satu fitur. File berawalan "_" diabaikan (dipakai untuk template).
 *
 * Bentuk fitur (export default):
 *   {
 *     nama: 'stiker',                 // wajib, nama fitur (juga label log)
 *     perintah: ['s', 'stiker'],      // wajib, semua alias perintah (tanpa prefix)
 *     jalankan: async (ctx) => {},    // wajib, dipanggil saat perintah diketik
 *     amati: (ctx) => {},             // opsional, dipanggil untuk SETIAP pesan masuk
 *     menu: { judul, petunjuk },      // opsional, tampil di perintah menu
 *     urutan: 10,                     // opsional, urutan di menu (kecil = atas)
 *   }
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buatLog } from './log.js';

const log = buatLog('loader');
const FOLDER_FITUR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../fitur');

function valid(f) {
  return (
    f &&
    typeof f.nama === 'string' &&
    Array.isArray(f.perintah) &&
    f.perintah.length > 0 &&
    typeof f.jalankan === 'function'
  );
}

export async function muatFitur() {
  const berkas = fs
    .readdirSync(FOLDER_FITUR)
    .filter((f) => f.endsWith('.js') && !f.startsWith('_'))
    .sort();

  const daftar = [];
  const peta = new Map();

  for (const file of berkas) {
    try {
      const mod = await import(pathToFileURL(path.join(FOLDER_FITUR, file)).href);
      const fitur = mod.default;
      if (!valid(fitur)) {
        log.warn(`fitur/${file} dilewati: wajib punya nama, perintah[], dan jalankan()`);
        continue;
      }
      const perintah = fitur.perintah.map((p) => String(p).toLowerCase());
      const bentrok = perintah.filter((p) => peta.has(p));
      if (bentrok.length) {
        log.warn(`fitur/${file} dilewati: perintah "${bentrok.join(', ')}" sudah dipakai fitur lain`);
        continue;
      }
      const lengkap = { ...fitur, perintah, file };
      for (const p of perintah) peta.set(p, lengkap);
      daftar.push(lengkap);
    } catch (error) {
      log.error(`Gagal memuat fitur/${file}: ${error?.message || error}`);
    }
  }

  daftar.sort((a, b) => (a.urutan ?? 50) - (b.urutan ?? 50));
  log.info(`${daftar.length} fitur dimuat: ${daftar.map((f) => f.nama).join(', ') || '(kosong)'}`);

  return { daftar, cari: (perintah) => peta.get(perintah) ?? null };
}
