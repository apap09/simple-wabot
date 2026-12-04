# Bot Stiker WA (Termux, pairing code)

Fitur: `menu`, `s/sticker/stiker`, `ss/stikersuara/stickersuara` — prefix `.` `!` `#`

## Install (Termux)
```
pkg update && pkg upgrade -y

pkg install -y nodejs-lts git ffmpeg python make clang pkg-config

git clone https://github.com/apap09/simple-wabot 

cd simple-wabot

npm install

node index.js
# lalu ketik nomor bot (pakai kode negara, mis. 6281234567890, tanpa 0/+)
```
Kode pairing muncul di terminal → WhatsApp → Perangkat Tertaut → Tautkan dengan nomor telepon.
Sesi tersimpan di `./session` (kalau mau pairing ulang, hapus folder itu).

## Cara pakai
- Stiker: balas foto/video/GIF dengan `.s`, atau kirim dengan caption `.s`
- Stiker suara: kirim stiker → balas stiker itu dengan audio (mp3/VN) → balas audionya dengan `.ss`
  (cadangan: balas stikernya dengan `.ss`, lalu balas audionya dengan `.ss`)

## Nama paket "ngapain deck?"
Diatur di `index.js` bagian `CONFIG` (`namaPaket`, `jumlahEnter`). Kalau tombol favorit
masih kelihatan, naikkan `jumlahEnter`.

## Kalau error
- `ffmpeg tidak ditemukan` → `pkg install ffmpeg`
- error sqlite → `pkg upgrade nodejs` (butuh Node >= 22.13), atau
  `pkg install python make clang binutils && npm i better-sqlite3`

Logika stiker diadaptasi dari RESBOT MD 5.5.0 (Autoresbot, open source — jangan diperjualbelikan).
