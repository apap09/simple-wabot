/**
 * Util membaca & membalas pesan WhatsApp. Dipakai semua fitur.
 */

/** Buka pembungkus (ephemeral, viewOnce, dll) sampai ketemu isi pesan aslinya. */
export function resolveMessage(input) {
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
export function getMedia(input) {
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

/** contextInfo (info pesan yang dibalas) dari jenis pesan apa pun. */
export function getContext(input) {
  const c = resolveMessage(input);
  if (!c) return null;
  for (const k of Object.keys(c)) {
    const ci = c[k]?.contextInfo;
    if (ci) return ci;
  }
  return null;
}

export function getText(c) {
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
export const bisaDiunduh = (m) => !!m?.mediaKey && !!(m.directPath || m.url);

/** Format `quote` yang diminta zapo-js untuk membalas sebuah pesan. */
export const quoteOf = (ev) => ({
  id: ev.key.id,
  participant: ev.key.participant ?? undefined,
  remoteJid: ev.key.remoteJid ?? undefined,
  message: ev.message ?? undefined,
});

export const balas = (client, ev, text) =>
  client.message.send(ev.key.remoteJid, { type: 'text', text }, { quote: quoteOf(ev) });

export const react = (client, ev, emoji) =>
  client.message.send(ev.key.remoteJid, { type: 'reaction', emoji, target: ev.key }).catch(() => {});
