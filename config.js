/**
 * Pengaturan bot. Semua yang sering diubah ada di sini.
 */
export const CONFIG = {
  // Prefix: . ! #  (total 3)
  prefix: /^([.!#])\s*([^\s]+)(?:\s+([\s\S]*))?$/,
  // Nama paket stiker (yang muncul di dekat tombol favorit). Setelah nama diisi
  // enter sebanyak `jumlahEnter` supaya tombol favorit turun keluar layar.
  namaPaket: 'ngapain deck? \nBot: +62 882-7120-8984',
  jumlahEnter: 80, // naikkan kalau tombol favorit masih kelihatan
  author: '',
  detikSuaraMaks: 8, // batas durasi suara stiker (detik), fitur stikersuara
  detikVideoStikerMaks: 8, // batas durasi video/GIF jadi stiker (detik), fitur stiker
  umurPesanMaksDetik: 120, // pesan yang lebih lama dari ini (saat bot offline) diabaikan
  folderSesi: './session',
};

// Zero-width space di ujung supaya enter-enter di akhir tidak "dipangkas" (trim).
const PACK_NAME = CONFIG.namaPaket + '\n'.repeat(CONFIG.jumlahEnter) + '\u200b';

/** Metadata EXIF yang dipasang ke setiap stiker. */
export const META = { packname: PACK_NAME, author: CONFIG.author };

export const MIME_AUDIO = 'audio/ogg; codecs=opus';
