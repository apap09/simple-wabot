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

## Feature
```
menu (open menu)
ss/stikersuara/stickersuara
s/stiker/sticker
```

## error?
- `ffmpeg tidak ditemukan` → `pkg install ffmpeg`
- error sqlite → `pkg upgrade nodejs` (kudu Node >= 22.13), atau coba
  `pkg install python make clang binutils && npm i better-sqlite3`

adaptasi RESBOT MD 5.5.0 (Autoresbot, open source - jangan diperjualbelikan).
