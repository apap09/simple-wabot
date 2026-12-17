## Install (Termux)
```
pkg update && pkg upgrade -y

pkg install -y nodejs-lts git ffmpeg python make clang pkg-config

git clone https://github.com/apap09/simple-wabot 

cd simple-wabot

npm install

node index.js
# ketik nomor (format. 6281234567890)
# via pairing code
```

## Struktur
```
index.js        menyalakan bot (cek ffmpeg, muat fitur, sambung WhatsApp)
config.js       semua pengaturan: prefix, nama paket stiker, batas durasi
fitur/          SATU FILE = SATU FITUR (logika + log fitur itu)
  stiker.js       perintah s / sticker / stiker
  stikersuara.js  perintah ss / stikersuara / stickersuara (suara maks 8 detik)
  mp3tovn.js      perintah mp3tovn (balas audio mp3 -> voice note, durasi penuh)
  menu.js         perintah menu (daftar dibuat otomatis dari semua fitur)
  _contoh.js      template fitur baru (tidak dimuat bot)
lib/            kode pendukung bersama
  koneksi.js      koneksi WhatsApp, pairing code, reconnect
  router.js       membaca pesan masuk lalu memanggil fitur yang cocok
  loader.js       memuat semua file di fitur/
  pesan.js        util membaca/membalas pesan
  unduh.js        unduh media
  media.js        konversi ffmpeg, webp, EXIF
  antrean.js      antrean ffmpeg (satu-satu)
  ingatan.js      penyimpanan sementara berbatas
  log.js          log berlabel [nama-fitur] + durasi tiap langkah
session/        data login (tidak ikut git)
```

## Menambah fitur
1. Salin `fitur/_contoh.js` jadi `fitur/namafitur.js`.
2. Ubah `nama`, `perintah`, `menu`, dan isi `jalankan()`.
3. Jalankan ulang bot. Fitur otomatis termuat dan muncul di perintah `menu`.

Mencari kode sebuah fitur: buka `fitur/<nama>.js`. Log tiap fitur berlabel
`[nama]`, mis. `10:21:05 [stiker] ✔ video -> 180KB | 3.2 dtk (unduh 800ms · konversi 2100ms · ...)`.

## error?
- `ffmpeg tidak ditemukan` → `pkg install ffmpeg`
- error sqlite → `pkg upgrade nodejs` (kudu Node >= 22.13), atau coba
  `pkg install python make clang binutils && npm i better-sqlite3`
- `ffmpeg dimatikan sistem` / `kehabisan waktu` → video/GIF dicoba ulang otomatis dengan
  setelan lebih ringan (lihat log `[media]`). Kalau semua percobaan gagal, kecilkan
  `detikVideoStikerMaks` di `config.js` dan jalankan `termux-wake-lock`.

adaptasi RESBOT MD 5.5.0 (Autoresbot, open source - jangan diperjualbelikan).
