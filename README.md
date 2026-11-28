# simple-wabot

A minimal WhatsApp bot intended to run in Termux. Commands: `menu`, `s/stiker/sticker`, and `ss/stikersuara/stickersuara`. Prefixes: `.`, `!`, `#`.

## Termux setup

1. Install Node.js in Termux: `pkg update && pkg upgrade && pkg install nodejs git ffmpeg`
2. Upload/extract this project folder in Termux.
3. Enter the project folder and run: `npm install`
4. Start: `npm start`
5. Pair/login using the QR shown in the terminal (WhatsApp > Linked devices).

## Commands

- `.menu`, `!menu`, `#menu`
- Reply to photo/GIF with `.s`, `!s`, `#s`, or add the command as media caption. Aliases: `stiker`, `sticker`.
- Sticker-audio pairing: send a sticker; reply to it with an audio/voice note; then reply to that audio with `.ss`, `!ss`, or `#ss`. Aliases: `stikersuara`, `stickersuara`.

**Note:** Standard WhatsApp stickers do not carry embedded audio. The `ss` command sends the stored sticker and audio separately as a pair. The media cache is memory-only and resets when the bot restarts.

## Notes / limitations

- Uses an unofficial WhatsApp Web client library. It may stop working if WhatsApp changes its protocol and use may carry account/terms risks. Use only with an account you control and for personal, consent-based use; avoid spam or unsolicited messaging.
- Keep `auth_info/` private. Do not upload it to GitHub or share QR/session data.
- Media size is limited to 15 MB in this sample. Animated GIF/video sticker conversion requires FFmpeg (`pkg install ffmpeg`).
- This is a minimal starter; test in a private chat first.
