/**
 * Penerima pesan masuk: menentukan perintah apa yang diketik, lalu
 * menyerahkannya ke fitur yang sesuai (lihat folder fitur/).
 */
import { CONFIG } from '../config.js';
import { getText, resolveMessage } from './pesan.js';
import { buatLog } from './log.js';

const log = buatLog('router');

export function buatRouter(registry) {
  return async function onMessage(client, ev) {
    const key = ev?.key;
    const jid = key?.remoteJid;
    if (!jid || !key.id || jid === 'status@broadcast' || jid.endsWith('@newsletter')) return;

    const content = resolveMessage(ev.message);
    if (!content) return;

    const dasar = { client, ev, key, content, jid, fitur: registry.daftar };

    // Fitur yang perlu melihat SEMUA pesan (mis. mencatat stiker yang lewat).
    for (const f of registry.daftar) {
      if (typeof f.amati !== 'function') continue;
      try {
        f.amati(dasar);
      } catch (error) {
        log.error(`amati ${f.nama}: ${error?.message || error}`);
      }
    }

    // Abaikan pesan lama yang menumpuk saat bot offline.
    const ts = Number(ev.timestampSeconds || 0);
    if (ts && Date.now() / 1000 - ts > CONFIG.umurPesanMaksDetik) return;

    const hit = CONFIG.prefix.exec(getText(content).trim());
    if (!hit) return;
    const cmd = hit[2].toLowerCase();

    const fitur = registry.cari(cmd);
    if (!fitur) return;

    log.info(`${cmd} -> fitur ${fitur.nama}`);
    try {
      await fitur.jalankan({ ...dasar, cmd, args: hit[3] ?? '' });
    } catch (error) {
      log.error(`fitur ${fitur.nama}: ${error?.message || error}`);
    }
  };
}
