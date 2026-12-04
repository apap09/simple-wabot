/**
 * Bot WhatsApp mini (zapo-js) — fitur: menu, sticker (s), stiker suara (ss).
 * Login: PAIRING CODE (bukan QR). Dibuat agar ringan di Termux.
 *
 * Logika stiker/stiker-suara diadaptasi dari RESBOT MD 5.5.0 (Autoresbot, open source).
 */
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import pino from 'pino';
import { WaClient, createStore } from 'zapo-js';
import { createSqliteStore } from '@zapo-js/store-sqlite';
import {
  TMP,
  cekFfmpeg,
  imageToWebp,
  videoToWebp,
  audioToOpus,
  addExif,
  staticToAnimated,
  isAnimatedWebp,
  ukuranWebp,
} from './media.js';

/* ============================== PENGATURAN ============================== */
const CONFIG = {
  // Prefix: . ! #  (total 3)
  prefix: /^([.!#])\s*([^\s]+)(?:\s+([\s\S]*))?$/,
  // Nama paket stiker (yang muncul di dekat tombol favorit). Setelah nama diisi
  // enter sebanyak `jumlahEnter` supaya tombol favorit turun keluar layar.
  namaPaket: 'ngapain deck? \nBot: +62 882-7120-8984',
  jumlahEnter: 80, // naikkan kalau tombol favorit masih kelihatan
  author: '',
  detikSuaraMaks: 5, // batas durasi suara stiker (detik)
  folderSesi: './session',
};
// Zero-width space di ujung supaya enter-enter di akhir tidak "dipangkas" (trim).
const PACK_NAME = CONFIG.namaPaket + '\n'.repeat(CONFIG.jumlahEnter) + '\u200B';
const META = { packname: PACK_NAME, author: CONFIG.author };
const MIME_AUDIO = 'audio/ogg; codecs=opus';

const CMD_STIKER = new Set(['s', 'sticker', 'stiker']);
const CMD_SUARA = new Set(['ss', 'stikersuara', 'stickersuara']);
const CMD_MENU = new Set(['menu']);

/* ============================== UTIL PESAN ============================== */

/** Buka pembungkus (ephemeral, viewOnce, dll) sampai ketemu isi pesan aslinya. */
function resolveMessage(input) {
  let c = input?.message ? input.message : input;
  if (!c || typeof c !== 'object') return null;
  for (let i = 0; i < 10; i++) {
    const next =
      c.ephemeralMessage?.message ||
      c.viewOnceMessage?.message ||
      c.viewOnceMessageV2?.message ||
      c.viewOnceMessageV2Extension?.message ||
      c.documentWithCaptionMessage?.message ||
      c.editedMessage?.message ||
      null;
    if (!next) break;
    c = next;
  }
  return c;
}

const MEDIA_FIELDS = {
  imageMessage: 'image',
  videoMessage: 'video',
  audioMessage: 'audio',
  stickerMessage: 'sticker',
  documentMessage: 'document',
};
const EKSTENSI_AUDIO = /\.(mp3|m4a|aac|ogg|oga|opus|wav|flac|amr|wma|3gp)$/i;

/** Jenis media; file mp3 yang dikirim sebagai DOKUMEN dianggap 'audio'. */
function getMedia(input) {
  const c = resolveMessage(input);
  if (!c) return null;
  for (const [field, type] of Object.entries(MEDIA_FIELDS)) {
    if (!c[field]) continue;
    const m = c[field];
    if (type === 'document') {
      const audio = /^audio\//i.test(m.mimetype || '') || EKSTENSI_AUDIO.test(m.fileName || '');
      return { type: audio ? 'audio' : 'document', media: m };
    }
    return { type, media: m };
  }
  return null;
}

function getContext(input) {
  const c = resolveMessage(input);
  if (!c) return null;
  for (const k of Object.keys(c)) {
    const ci = c[k]?.contextInfo;
    if (ci) return ci;
  }
  return null;
}

function getText(c) {
  return (
    c?.conversation ||
    c?.extendedTextMessage?.text ||
    c?.imageMessage?.caption ||
    c?.videoMessage?.caption ||
    c?.documentMessage?.caption ||
    ''
  );
}

/** Media bisa diunduh ulang hanya kalau punya kunci + lokasi CDN. */
const bisaDiunduh = (m) => !!m?.mediaKey && !!(m.directPath || m.url);

/* ============================== INGATAN ============================== */

function boundedMap(max, ttlMs) {
  const m = new Map();
  return {
    set(k, v) {
      m.delete(k);
      m.set(k, { v, t: Date.now() });
      while (m.size > max) m.delete(m.keys().next().value);
    },
    get(k) {
      const e = m.get(k);
      if (!e) return null;
      if (Date.now() - e.t > ttlMs) {
        m.delete(k);
        return null;
      }
      return e.v;
    },
    delete: (k) => m.delete(k),
  };
}

const JAM6 = 6 * 60 * 60 * 1000;
const kunci = (jid, id) => `${jid}|${id}`;
// stiker/gambar/video yang pernah lewat: id pesan -> proto (untuk diunduh ulang)
const cacheVisual = boundedMap(1000, JAM6);
// audio yang membalas pesan lain: id audio -> { stanzaId, participant, quoted }
const cacheAudioBalas = boundedMap(1000, JAM6);
// pilihan 2 langkah (cadangan): sender mem-balas stiker dengan .ss lebih dulu
const cachePilihan = boundedMap(300, 2 * 60 * 1000);

const VISUAL = new Set(['sticker', 'image', 'video']);

function ingat(jid, key, content) {
  const m = getMedia(content);
  if (!m || !key?.id) return;
  if (VISUAL.has(m.type) && bisaDiunduh(m.media)) {
    cacheVisual.set(kunci(jid, key.id), {
      quoted: content,
      stanzaId: key.id,
      participant: key.participant || jid,
      type: m.type,
    });
  } else if (m.type === 'audio') {
    const ctx = m.media.contextInfo ?? getContext(content);
    if (ctx?.stanzaId) {
      cacheAudioBalas.set(kunci(jid, key.id), {
        stanzaId: ctx.stanzaId,
        participant: ctx.participant,
        quoted: ctx.quotedMessage ?? null,
      });
    }
  }
}

/** Cari stiker/gambar/video yang DIBALAS oleh sebuah pesan audio. */
function visualDariAudio(jid, audioContent, audioId) {
  const m = getMedia(audioContent);
  // 1) langsung di dalam proto audio yang di-quote
  const ctxLangsung = m?.media?.contextInfo;
  const kandidat = [];
  if (ctxLangsung?.quotedMessage) {
    kandidat.push({ quoted: ctxLangsung.quotedMessage, stanzaId: ctxLangsung.stanzaId, participant: ctxLangsung.participant });
  }
  // 2) dari ingatan saat audio itu masuk
  const ing = cacheAudioBalas.get(kunci(jid, audioId));
  if (ing) {
    if (ing.quoted) kandidat.push(ing);
    // 3) proto stiker yang tidak disertakan WA -> cari lewat id stiker yang pernah lewat
    const cv = cacheVisual.get(kunci(jid, ing.stanzaId));
    if (cv) kandidat.push(cv);
  }
  for (const k of kandidat) {
    const v = getMedia(k.quoted);
    if (v && VISUAL.has(v.type) && bisaDiunduh(v.media)) {
      return { quoted: k.quoted, stanzaId: k.stanzaId, participant: k.participant, type: v.type };
    }
  }
  return null;
}

/* ============================== DOWNLOAD & KIRIM ============================== */

async function unduh(client, jid, proto, stanzaId, participant) {
  const media = getMedia(proto)?.media;
  const coba = async () => {
    const buf = Buffer.from(await client.message.downloadBytes(proto));
    if (!buf.length) throw new Error('Media kosong');
    return buf;
  };
  try {
    return await coba();
  } catch (err) {
    // URL bisa kedaluwarsa -> minta WhatsApp upload ulang, lalu coba lagi.
    const full = { key: { remoteJid: jid, fromMe: false, id: stanzaId, participant }, message: proto };
    const retry = await client.message.requestMediaReupload(full).catch(() => null);
    if (!retry?.directPath || !media) throw err;
    media.directPath = retry.directPath;
    delete media.url;
    return await coba();
  }
}

const quoteOf = (ev) => ({
  id: ev.key.id,
  participant: ev.key.participant ?? undefined,
  remoteJid: ev.key.remoteJid ?? undefined,
  message: ev.message ?? undefined,
});

const balas = (client, ev, text) =>
  client.message.send(ev.key.remoteJid, { type: 'text', text }, { quote: quoteOf(ev) });

const react = (client, ev, emoji) =>
  client.message.send(ev.key.remoteJid, { type: 'reaction', emoji, target: ev.key }).catch(() => {});

// ffmpeg dijalankan satu-satu supaya HP tidak kewalahan.
let antrean = Promise.resolve();
function enqueue(fn) {
  const run = antrean.then(fn);
  antrean = run.catch(() => {});
  return run;
}

/* ============================== FITUR: MENU ============================== */

const TEKS_MENU =
  `*simple aj dec*\n` +
  `Prefix: *.*  *!*  *#*\n\n` +
  `*1. Stiker*\n` +
  `→  s / sticker / stiker\n` +
  `Balas foto/video/GIF dengan perintahnya, atau kirim foto/video dengan caption perintahnya.\n\n` +
  `*2. Stiker Suara*\n` +
  `→  ss / stikersuara / stickersuara\n` +
  `a) Kirim stikernya dulu\n` +
  `b) Balas stikernya dengan audio (mp3 / VN)\n` +
  `c) Balas audionya dengan *.ss*\n` +
  `_Suara maksimal ${CONFIG.detikSuaraMaks} detik._\n\n` +
  `*3. Menu*\n` +
  `→  menu`;

/* ============================== FITUR: STIKER (s) ============================== */

async function fiturStiker(client, ev, content) {
  const jid = ev.key.remoteJid;

  // Sumber: pesan itu sendiri (caption) ATAU pesan yang dibalas.
  let proto;
  let m = getMedia(content);
  let stanzaId = ev.key.id;
  let participant = ev.key.participant || jid;
  if (m && (m.type === 'image' || m.type === 'video')) {
    proto = ev.message;
  } else {
    const ctx = getContext(content);
    const q = ctx?.quotedMessage;
    m = q ? getMedia(q) : null;
    if (!m || !['image', 'video', 'sticker'].includes(m.type)) {
      return balas(client, ev, '⚠️ Balas foto / video / GIF dengan *.s*, atau kirim foto/video dengan caption *.s*');
    }
    proto = q;
    stanzaId = ctx.stanzaId;
    participant = ctx.participant;
  }

  await react(client, ev, '⏳');
  try {
    const buf = await unduh(client, jid, proto, stanzaId, participant);
    const webp = await enqueue(async () => {
      if (m.type === 'sticker') return buf;
      if (m.type === 'video') return videoToWebp(buf);
      return imageToWebp(buf);
    });
    const final = await addExif(webp, META);
    await client.message.send(
      jid,
      { type: 'sticker', media: final, mimetype: 'image/webp', isAnimated: isAnimatedWebp(final) },
      { quote: quoteOf(ev) },
    );
    await react(client, ev, '✅');
  } catch (e) {
    console.error('[s] gagal:', e?.message || e);
    await react(client, ev, '❌');
    await balas(client, ev, `❌ Gagal membuat stiker.\n${e?.message || e}`);
  }
}

/* ============================== FITUR: STIKER SUARA (ss) ============================== */

const fieldMedia = (up, mimetype) => ({
  url: up.url,
  directPath: up.directPath,
  mediaKey: up.mediaKey,
  fileSha256: up.fileSha256,
  fileEncSha256: up.fileEncSha256,
  fileLength: up.fileLength,
  mediaKeyTimestamp: up.mediaKeyTimestamp,
  mimetype,
});

async function fiturStikerSuara(client, ev, content) {
  const jid = ev.key.remoteJid;
  const pengirim = kunci(jid, ev.key.participant || jid);
  const ctx = getContext(content);
  const q = ctx?.quotedMessage;
  const qm = q ? getMedia(q) : null;
  const bantuan =
    '🔊 *Cara stiker suara*\n1. Kirim stikernya\n2. Balas stikernya dengan audio (mp3 / VN)\n3. Balas audionya dengan *.ss*';

  if (!qm) return balas(client, ev, `⚠️ Balas audionya dengan *.ss*\n\n${bantuan}`);

  let visual = null;
  let audio = null;

  if (qm.type === 'audio') {
    audio = { proto: q, stanzaId: ctx.stanzaId, participant: ctx.participant };
    visual = visualDariAudio(jid, q, ctx.stanzaId);
    if (!visual) {
      const p = cachePilihan.get(pengirim);
      if (p) visual = p;
    }
    if (!visual) {
      return balas(
        client,
        ev,
        '⚠️ Stikernya tidak ditemukan. Pastikan audionya dikirim sebagai *balasan ke stiker* ' +
          '(saat bot sudah menyala), lalu balas audionya dengan *.ss*.\n\n' +
          'Atau cara cepat: balas *stikernya* dengan *.ss*, lalu balas *audionya* dengan *.ss*.',
      );
    }
  } else if (VISUAL.has(qm.type)) {
    // Cadangan 2 langkah: balas stiker dulu, baru audio.
    cachePilihan.set(pengirim, { quoted: q, stanzaId: ctx.stanzaId, participant: ctx.participant, type: qm.type });
    return balas(client, ev, '✅ Stiker dipilih. Sekarang balas *audio / VN*-nya dengan *.ss* (dalam 2 menit).');
  } else {
    return balas(client, ev, bantuan);
  }

  await react(client, ev, '⏳');
  try {
    const [bufAudio, bufVisual] = await Promise.all([
      unduh(client, jid, audio.proto, audio.stanzaId, audio.participant),
      unduh(client, jid, visual.quoted, visual.stanzaId, visual.participant),
    ]);

    const { opus, webp, seconds } = await enqueue(async () => {
      const a = await audioToOpus(bufAudio, CONFIG.detikSuaraMaks);
      let w;
      if (visual.type === 'video') w = await videoToWebp(bufVisual, CONFIG.detikSuaraMaks);
      else if (visual.type === 'image') w = await imageToWebp(bufVisual);
      else w = bufVisual; // stiker
      // Stiker diam dibungkus animasi supaya suaranya diputar.
      if (!isAnimatedWebp(w)) w = await staticToAnimated(w, a.seconds);
      return { opus: a.buffer, webp: w, seconds: a.seconds };
    });

    const stikerFinal = await addExif(webp, META);

    const upSticker = await client.message.upload(stikerFinal, { type: 'sticker', mimetype: 'image/webp' });
    const upAudio = await client.message.upload(opus, { type: 'audio', mimetype: MIME_AUDIO });

    const stickerMessage = {
      ...fieldMedia(upSticker, 'image/webp'),
      ...ukuranWebp(stikerFinal),
      isAnimated: true,
      audioMessage: {
        ...fieldMedia(upAudio, MIME_AUDIO),
        seconds,
        ptt: false,
        ...(upAudio.streamingSidecar ? { streamingSidecar: upAudio.streamingSidecar } : {}),
      },
    };

    await client.message.send(jid, { stickerMessage }, { quote: quoteOf(ev) });
    cachePilihan.delete(pengirim);
    await react(client, ev, '✅');
  } catch (e) {
    console.error('[ss] gagal:', e?.message || e);
    await react(client, ev, '❌');
    await balas(client, ev, `❌ Gagal membuat stiker suara.\n${e?.message || e}`);
  }
}

/* ============================== HANDLER PESAN ============================== */

async function onMessage(client, ev) {
  const key = ev?.key;
  const jid = key?.remoteJid;
  if (!jid || !key.id || jid === 'status@broadcast' || jid.endsWith('@newsletter')) return;

  const content = resolveMessage(ev.message);
  if (!content) return;

  // Selalu dicatat (walau bukan perintah) — dipakai fitur stiker suara.
  ingat(jid, key, content);

  // Abaikan pesan lama yang menumpuk saat bot offline.
  const ts = Number(ev.timestampSeconds || 0);
  if (ts && Date.now() / 1000 - ts > 120) return;

  const hit = CONFIG.prefix.exec(getText(content).trim());
  if (!hit) return;
  const cmd = hit[2].toLowerCase();

  if (CMD_MENU.has(cmd)) return balas(client, ev, TEKS_MENU);
  if (CMD_STIKER.has(cmd)) return fiturStiker(client, ev, content);
  if (CMD_SUARA.has(cmd)) return fiturStikerSuara(client, ev, content);
}

/* ============================== KONEKSI (PAIRING CODE) ============================== */

const logger = pino({ level: 'silent' });
let nomorPromise = null;

function ambilNomor() {
  nomorPromise ??= (async () => {
    let n = (process.env.NOMOR || process.argv[2] || '').replace(/\D/g, '');
    if (!n) {
      const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
      n = (await rl.question('Masukkan nomor WA bot (format: 6281234567890): ')).replace(/\D/g, '');
      rl.close();
    }
    if (n.startsWith('0')) throw new Error('Nomor harus diawali kode negara, mis. 62812..., bukan 0812...');
    if (n.length < 8 || n.length > 15) throw new Error('Nomor tidak valid.');
    return n;
  })().catch((e) => {
    nomorPromise = null;
    throw e;
  });
  return nomorPromise;
}

function buatStore() {
  fs.mkdirSync(CONFIG.folderSesi, { recursive: true });
  return createStore({
    backends: { sqlite: createSqliteStore({ path: path.join(CONFIG.folderSesi, 'zapo.sqlite'), driver: 'auto' }) },
    providers: {
      auth: 'sqlite',
      signal: 'sqlite',
      preKey: 'sqlite',
      session: 'sqlite',
      identity: 'sqlite',
      senderKey: 'sqlite',
      appState: 'sqlite',
      privacyToken: 'sqlite',
      messages: 'none',
      threads: 'none',
      contacts: 'none',
    },
  });
}

let sedangReconnect = false;
let percobaan = 0;
let clientAktif = null;

async function start() {
  if (clientAktif) await clientAktif.disconnect().catch(() => {});

  const client = new WaClient(
    {
      store: buatStore(),
      sessionId: 'default',
      auth: { deviceBrowser: 'chrome', deviceOsDisplayName: 'Ubuntu' },
      connectTimeoutMs: 30000,
      iqTimeoutMs: 30000,
      nodeQueryTimeoutMs: 30000,
      signalFetchKeyBundlesTimeoutMs: 30000,
      history: { enabled: false },
      keepAliveIntervalMs: 20000,
      markOnlineOnConnect: false,
    },
    logger,
  );
  clientAktif = client;

  // Kode pairing diminta saat event auth_qr PERTAMA (server siap menerima nomor).
  let sudahMinta = false;
  const mintaKode = async () => {
    if (sudahMinta) return;
    sudahMinta = true;
    try {
      const nomor = await ambilNomor();
      const code = await client.auth.requestPairingCode(nomor, undefined, undefined);
      console.log(`\nNOMOR        : ${nomor}\nKODE PAIRING : ${code.slice(0, 4)}-${code.slice(4)}`);
      console.log('Buka WhatsApp → Perangkat Tertaut → Tautkan Perangkat → "Tautkan dengan nomor telepon saja"\n');
    } catch (e) {
      sudahMinta = false;
      console.error('Gagal meminta kode pairing:', e?.message || e);
    }
  };
  client.on('auth_qr', mintaKode);
  client.on('auth_pairing_required', ({ forceManual } = {}) => {
    if (!forceManual) return;
    sudahMinta = false;
    mintaKode();
  });

  client.on('connection', (e) => {
    if (e.status === 'open') {
      percobaan = 0;
      sedangReconnect = false;
      console.log('✅ Bot tersambung.');
      return;
    }
    if (e.isLogout || e.code === 401 || e.code === 516) {
      console.log(`❌ Sesi keluar/terlepas (${e.reason ?? e.code}). Hapus folder "${CONFIG.folderSesi}" lalu jalankan ulang untuk pairing baru.`);
      process.exit(1);
    }
    if (sedangReconnect) return;
    sedangReconnect = true;
    percobaan++;
    const tunggu = Math.min(30, 2 * percobaan) * 1000;
    console.log(`⚠️ Terputus (${e.reason ?? e.code ?? '?'}). Menyambung ulang dalam ${tunggu / 1000} dtk...`);
    setTimeout(() => start().catch(gagalStart), tunggu);
  });

  client.on('message', (ev) => {
    onMessage(client, ev).catch((err) => console.error('[pesan]', err?.message || err));
  });

  await client.connect();
}

function gagalStart(e) {
  console.error('Gagal start:', e?.message || e);
  sedangReconnect = false;
  if (/sqlite|better-sqlite3|node:sqlite/i.test(String(e?.message || e))) {
    console.error('\nDriver SQLite tidak tersedia. Pakai Node.js >= 22.13 (pkg upgrade nodejs), atau: pkg install python make clang && npm i better-sqlite3');
    process.exit(1);
  }
  setTimeout(() => {
    sedangReconnect = true;
    start().catch(gagalStart);
  }, 5000);
}

process.on('unhandledRejection', (e) => console.error('[unhandledRejection]', e?.message || e));
process.on('uncaughtException', (e) => console.error('[uncaughtException]', e?.message || e));

/* ============================== MULAI ============================== */

const cek = cekFfmpeg();
if (!cek.ok) {
  console.error(`❌ ${cek.pesan}`);
  process.exit(1);
}
for (const f of fs.readdirSync(TMP)) fs.rmSync(path.join(TMP, f), { force: true }); // bersihkan sisa lama

// Belum ada sesi -> tanya nomor di awal (sebelum konek), lalu kode pairing muncul.
if (!fs.existsSync(path.join(CONFIG.folderSesi, 'zapo.sqlite'))) {
  try {
    await ambilNomor();
  } catch (e) {
    console.error(`❌ ${e.message}`);
    process.exit(1);
  }
}

console.log('Memulai bot...');
start().catch(gagalStart);
