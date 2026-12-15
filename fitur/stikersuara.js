/**
 * FITUR: stikersuara  —  perintah: ss / stikersuara / stickersuara
 *
 * Cara pakai (pengguna):
 *   a) Kirim stikernya dulu
 *   b) Balas stikernya dengan audio (mp3 / VN)
 *   c) Balas audionya dengan perintah ini
 *   Cadangan 2 langkah: balas stiker dengan perintah, lalu balas audio dengan perintah.
 *
 * Alur di kode:
 *   amati()   -> mencatat stiker/gambar/video dan audio-balasan yang lewat (ingatan)
 *   jalankan():
 *     1. Cari audio yang dibalas, lalu stiker yang dibalas audio itu
 *        (visualDariAudio: dari proto audio -> ingatan audio -> ingatan stiker)
 *     2. Unduh audio + stiker
 *     3. Audio -> opus (maks detikSuaraMaks), stiker diam dibungkus animasi
 *     4. Pasang nama paket (EXIF)
 *     5. Upload stiker + audio, kirim sebagai stickerMessage ber-audioMessage
 *
 * Pengaturan terkait ada di config.js: detikSuaraMaks, namaPaket, author.
 */
import { CONFIG, META, MIME_AUDIO } from '../config.js';
import { getMedia, getContext, bisaDiunduh, quoteOf, balas, react } from '../lib/pesan.js';
import { unduh } from '../lib/unduh.js';
import { enqueue } from '../lib/antrean.js';
import { boundedMap, kunci, JAM6 } from '../lib/ingatan.js';
import {
  imageToWebp,
  videoToWebp,
  audioToOpus,
  addExif,
  staticToAnimated,
  isAnimatedWebp,
  ukuranWebp,
} from '../lib/media.js';
import { buatLog } from '../lib/log.js';

const log = buatLog('stikersuara');

const VISUAL = new Set(['sticker', 'image', 'video']);

/* ============================== INGATAN ============================== */

// stiker/gambar/video yang pernah lewat: id pesan -> proto (untuk diunduh ulang)
const cacheVisual = boundedMap(1000, JAM6);
// audio yang membalas pesan lain: id audio -> { stanzaId, participant, quoted }
const cacheAudioBalas = boundedMap(1000, JAM6);
// pilihan 2 langkah (cadangan): pengirim membalas stiker dengan perintah lebih dulu
const cachePilihan = boundedMap(300, 2 * 60 * 1000);

/** Dipanggil untuk SETIAP pesan masuk (walau bukan perintah). */
function amati({ jid, key, content }) {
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
  const kandidat = [];
  // 1) langsung di dalam proto audio yang di-quote
  const ctxLangsung = m?.media?.contextInfo;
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

/* ============================== KIRIM ============================== */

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

const BANTUAN =
  '🔊 *Cara stiker suara*\n1. Kirim stikernya\n2. Balas stikernya dengan audio (mp3 / VN)\n3. Balas audionya dengan *.ss*';

/* ============================== PERINTAH ============================== */

async function jalankan({ client, ev, content, jid }) {
  const pengirim = kunci(jid, ev.key.participant || jid);
  const ctx = getContext(content);
  const q = ctx?.quotedMessage;
  const qm = q ? getMedia(q) : null;

  if (!qm) return balas(client, ev, `⚠️ Balas audionya dengan *.ss*\n\n${BANTUAN}`);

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
      log.warn('stiker untuk audio ini tidak ditemukan');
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
    log.info(`stiker dipilih (${qm.type}), menunggu audio`);
    return balas(client, ev, '✅ Stiker dipilih. Sekarang balas *audio / VN*-nya dengan *.ss* (dalam 2 menit).');
  } else {
    return balas(client, ev, BANTUAN);
  }

  const jejak = log.jejak();
  await react(client, ev, '⏳');
  try {
    const [bufAudio, bufVisual] = await jejak.langkah('unduh', () =>
      Promise.all([
        unduh(client, jid, audio.proto, audio.stanzaId, audio.participant),
        unduh(client, jid, visual.quoted, visual.stanzaId, visual.participant),
      ]),
    );

    const { opus, webp, seconds } = await jejak.langkah('konversi', () =>
      enqueue(async () => {
        const a = await audioToOpus(bufAudio, CONFIG.detikSuaraMaks);
        let w;
        if (visual.type === 'video') w = await videoToWebp(bufVisual, CONFIG.detikSuaraMaks);
        else if (visual.type === 'image') w = await imageToWebp(bufVisual);
        else w = bufVisual; // stiker
        // Stiker diam dibungkus animasi supaya suaranya diputar.
        if (!isAnimatedWebp(w)) w = await staticToAnimated(w, a.seconds);
        return { opus: a.buffer, webp: w, seconds: a.seconds };
      }),
    );

    const stikerFinal = await jejak.langkah('exif', () => addExif(webp, META));

    const [upSticker, upAudio] = await jejak.langkah('upload', async () => [
      await client.message.upload(stikerFinal, { type: 'sticker', mimetype: 'image/webp' }),
      await client.message.upload(opus, { type: 'audio', mimetype: MIME_AUDIO }),
    ]);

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

    await jejak.langkah('kirim', () => client.message.send(jid, { stickerMessage }, { quote: quoteOf(ev) }));

    cachePilihan.delete(pengirim);
    jejak.berhasil(`${visual.type} + audio ${seconds} dtk`);
    await react(client, ev, '✅');
  } catch (e) {
    jejak.gagal(e, visual.type);
    await react(client, ev, '❌');
    await balas(client, ev, `❌ Gagal membuat stiker suara.\n${e?.message || e}`);
  }
}

export default {
  nama: 'stikersuara',
  urutan: 20,
  perintah: ['ss', 'stikersuara', 'stickersuara'],
  menu: {
    judul: 'Stiker Suara',
    petunjuk:
      `a) Kirim stikernya dulu\n` +
      `b) Balas stikernya dengan audio (mp3 / VN)\n` +
      `c) Balas audionya dengan *.ss*\n` +
      `_Suara maksimal ${CONFIG.detikSuaraMaks} detik._`,
  },
  amati,
  jalankan,
};
