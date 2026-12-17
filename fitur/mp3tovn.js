/**
 * FITUR: mp3tovn  —  perintah: mp3tovn
 *
 * Cara pakai (pengguna):
 *   Balas audio mp3 (dikirim sebagai AUDIO, bukan dokumen) dengan perintah ini.
 *   Bot mengirim ulang audio itu sebagai voice note (VN), durasi PENUH (tidak dipotong).
 *
 * Alur di kode:
 *   1. Pastikan pesan yang dibalas adalah audioMessage (dokumen ditolak).
 *   2. Unduh audio.
 *   3. Konversi ke opus/ogg tanpa memotong durasi (audioToVn di lib/media.js).
 *   4. Kirim sebagai audio ptt (voice note) lengkap dengan durasi + gelombang suara.
 */
import { MIME_AUDIO } from '../config.js';
import { getContext, resolveMessage, balas, react, quoteOf } from '../lib/pesan.js';
import { unduh } from '../lib/unduh.js';
import { enqueue } from '../lib/antrean.js';
import { audioToVn } from '../lib/media.js';
import { buatLog } from '../lib/log.js';

const log = buatLog('mp3tovn');

const BATAS_UKURAN = 16 * 1024 * 1024; // batas file audio WhatsApp

const BANTUAN = '⚠️ Balas *audio mp3* (bukan dokumen) dengan *.mp3tovn*';

async function jalankan({ client, ev, content, jid }) {
  const ctx = getContext(content);
  const q = ctx?.quotedMessage;
  if (!q) return balas(client, ev, BANTUAN);

  const isi = resolveMessage(q);
  if (!isi?.audioMessage) {
    log.info('pesan yang dibalas bukan audio');
    const dokumen = !!isi?.documentMessage;
    return balas(
      client,
      ev,
      dokumen ? '⚠️ File dikirim sebagai *dokumen*. Kirim ulang sebagai *audio*, lalu balas dengan *.mp3tovn*.' : BANTUAN,
    );
  }

  const jejak = log.jejak();
  await react(client, ev, '⏳');
  try {
    const buf = await jejak.langkah('unduh', () => unduh(client, jid, q, ctx.stanzaId, ctx.participant));

    const vn = await jejak.langkah('konversi', () => enqueue(() => audioToVn(buf)));
    if (vn.buffer.length > BATAS_UKURAN) {
      throw new Error(`Hasil ${(vn.buffer.length / 1048576).toFixed(1)}MB, melebihi batas WhatsApp 16MB.`);
    }

    await jejak.langkah('kirim', () =>
      client.message.send(
        jid,
        {
          type: 'audio',
          media: vn.buffer,
          mimetype: MIME_AUDIO,
          ptt: true,
          seconds: vn.seconds,
          ...(vn.waveform ? { waveform: vn.waveform } : {}),
        },
        { quote: quoteOf(ev) },
      ),
    );

    jejak.berhasil(`${vn.seconds} dtk, ${(vn.buffer.length / 1024).toFixed(0)}KB`);
    await react(client, ev, '✅');
  } catch (e) {
    jejak.gagal(e);
    await react(client, ev, '❌');
    await balas(client, ev, `❌ Gagal mengubah ke VN.\n${e?.message || e}`);
  }
}

export default {
  nama: 'mp3tovn',
  urutan: 30,
  perintah: ['mp3tovn'],
  menu: {
    judul: 'MP3 ke VN',
    petunjuk: 'Balas audio mp3 (bukan dokumen) dengan perintahnya. Durasi tidak dipotong.',
  },
  jalankan,
};
