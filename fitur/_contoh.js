/**
 * TEMPLATE FITUR BARU.
 *
 * Cara pakai:
 *   1. Salin file ini jadi fitur/namafitur.js (hapus awalan "_").
 *   2. Ubah nama, perintah, menu, dan isi jalankan().
 *   3. Jalankan ulang bot. Fitur otomatis termuat dan muncul di menu.
 *
 * File berawalan "_" tidak dimuat bot.
 *
 * Isi `ctx` yang diterima jalankan() dan amati():
 *   client  -> koneksi zapo-js (client.message.send, .upload, .downloadBytes)
 *   ev      -> pesan masuk lengkap
 *   key     -> ev.key
 *   content -> isi pesan (pembungkus ephemeral/viewOnce sudah dibuka)
 *   jid     -> id chat
 *   fitur   -> daftar semua fitur yang termuat
 *   cmd     -> perintah yang diketik, huruf kecil (hanya di jalankan)
 *   args    -> teks setelah perintah, mis. ".ping halo" -> "halo" (hanya di jalankan)
 *
 * Helper siap pakai:
 *   lib/pesan.js   -> balas, react, quoteOf, getMedia, getContext, getText
 *   lib/unduh.js   -> unduh media dari pesan
 *   lib/media.js   -> imageToWebp, videoToWebp, audioToOpus, addExif
 *   lib/antrean.js -> enqueue (jalankan ffmpeg satu-satu)
 *   lib/ingatan.js -> boundedMap (penyimpanan sementara berbatas)
 *   lib/log.js     -> buatLog (log berlabel + jejak durasi per langkah)
 */
import { balas } from '../lib/pesan.js';
import { buatLog } from '../lib/log.js';

const log = buatLog('contoh');

async function jalankan({ client, ev, args }) {
  log.info(`dipanggil dengan args: "${args}"`);
  await balas(client, ev, args ? `Kamu menulis: ${args}` : 'Pong!');
}

export default {
  nama: 'contoh',
  urutan: 50,
  perintah: ['contoh', 'ping'],
  menu: { judul: 'Contoh', petunjuk: 'Balas pesanmu sendiri.' },
  jalankan,
  // amati: ({ jid, key, content }) => {},  // aktifkan jika perlu melihat SEMUA pesan
};
