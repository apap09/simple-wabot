/**
 * FITUR: menu  —  perintah: menu
 *
 * Daftar menu dibuat OTOMATIS dari semua fitur di folder fitur/ yang punya
 * properti `menu`. Fitur baru langsung muncul tanpa mengubah file ini.
 */
import { balas } from '../lib/pesan.js';
import { buatLog } from '../lib/log.js';

const log = buatLog('menu');

function susunMenu(fitur) {
  const bagian = fitur
    .filter((f) => f.menu)
    .map((f, i) => {
      const baris = [`*${i + 1}. ${f.menu.judul}*`, `→  ${f.perintah.join(' / ')}`];
      if (f.menu.petunjuk) baris.push(f.menu.petunjuk);
      return baris.join('\n');
    });
  return `*simple aj dec*\nPrefix: *.*  *!*  *#*\n\n${bagian.join('\n\n')}`;
}

async function jalankan({ client, ev, fitur }) {
  log.info('menu ditampilkan');
  return balas(client, ev, susunMenu(fitur));
}

export default {
  nama: 'menu',
  urutan: 90,
  perintah: ['menu'],
  menu: { judul: 'Menu' },
  jalankan,
};
