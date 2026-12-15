/**
 * FITUR: stiker  —  perintah: s / sticker / stiker
 *
 * Alur:
 *   1. Cari sumber: foto/video ber-caption perintah, ATAU pesan yang dibalas
 *      (foto, video/GIF, atau stiker).
 *   2. Unduh media.
 *   3. Konversi ke webp 512x512 (ffmpeg). Stiker yang dibalas dipakai apa adanya.
 *   4. Pasang nama paket stiker (EXIF).
 *   5. Kirim stiker.
 *
 * Pengaturan terkait ada di config.js: namaPaket, author, detikVideoStikerMaks.
 * Konversi (imageToWebp / videoToWebp / addExif) ada di lib/media.js.
 */
import { CONFIG, META } from '../config.js';
import { getMedia, getContext, balas, react, quoteOf } from '../lib/pesan.js';
import { unduh } from '../lib/unduh.js';
import { enqueue } from '../lib/antrean.js';
import { imageToWebp, videoToWebp, addExif, isAnimatedWebp } from '../lib/media.js';
import { buatLog } from '../lib/log.js';

const log = buatLog('stiker');

const BANTUAN = '⚠️ Balas foto / video / GIF dengan *.s*, atau kirim foto/video dengan caption *.s*';

/** Tentukan sumber media: pesan ini sendiri (caption) atau pesan yang dibalas. */
function cariSumber(ev, content, jid) {
  const langsung = getMedia(content);
  if (langsung && (langsung.type === 'image' || langsung.type === 'video')) {
    return {
      m: langsung,
      proto: ev.message,
      stanzaId: ev.key.id,
      participant: ev.key.participant || jid,
    };
  }

  const ctx = getContext(content);
  const q = ctx?.quotedMessage;
  const m = q ? getMedia(q) : null;
  if (!m || !['image', 'video', 'sticker'].includes(m.type)) return null;
  return { m, proto: q, stanzaId: ctx.stanzaId, participant: ctx.participant };
}

async function jalankan({ client, ev, content, jid }) {
  const sumber = cariSumber(ev, content, jid);
  if (!sumber) {
    log.info('tidak ada media, kirim petunjuk');
    return balas(client, ev, BANTUAN);
  }

  const { m, proto, stanzaId, participant } = sumber;
  const jejak = log.jejak();
  await react(client, ev, '⏳');

  try {
    const buf = await jejak.langkah('unduh', () => unduh(client, jid, proto, stanzaId, participant));

    const webp = await jejak.langkah('konversi', () =>
      enqueue(async () => {
        if (m.type === 'sticker') return buf; // stiker dipakai apa adanya
        if (m.type === 'video') return videoToWebp(buf, CONFIG.detikVideoStikerMaks);
        return imageToWebp(buf);
      }),
    );

    const final = await jejak.langkah('exif', () => addExif(webp, META));

    await jejak.langkah('kirim', () =>
      client.message.send(
        jid,
        { type: 'sticker', media: final, mimetype: 'image/webp', isAnimated: isAnimatedWebp(final) },
        { quote: quoteOf(ev) },
      ),
    );

    jejak.berhasil(`${m.type} -> ${(final.length / 1024).toFixed(0)}KB`);
    await react(client, ev, '✅');
  } catch (e) {
    jejak.gagal(e, m.type);
    await react(client, ev, '❌');
    await balas(client, ev, `❌ Gagal membuat stiker.\n${e?.message || e}`);
  }
}

export default {
  nama: 'stiker',
  urutan: 10,
  perintah: ['s', 'sticker', 'stiker'],
  menu: {
    judul: 'Stiker',
    petunjuk: 'Balas foto/video/GIF dengan perintahnya, atau kirim foto/video dengan caption perintahnya.',
  },
  jalankan,
};
