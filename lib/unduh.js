import { getMedia } from './pesan.js';

/**
 * Unduh media dari proto pesan. Kalau URL kedaluwarsa, minta WhatsApp
 * mengunggah ulang lalu coba lagi.
 */
export async function unduh(client, jid, proto, stanzaId, participant) {
  const media = getMedia(proto)?.media;
  const coba = async () => {
    const buf = Buffer.from(await client.message.downloadBytes(proto));
    if (!buf.length) throw new Error('Media kosong');
    return buf;
  };
  try {
    return await coba();
  } catch (err) {
    const full = { key: { remoteJid: jid, fromMe: false, id: stanzaId, participant }, message: proto };
    const retry = await client.message.requestMediaReupload(full).catch(() => null);
    if (!retry?.directPath || !media) throw err;
    media.directPath = retry.directPath;
    delete media.url;
    return await coba();
  }
}
