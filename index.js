/**
 * Bot WhatsApp mini (zapo-js). Login: PAIRING CODE (bukan QR). Ringan di Termux.
 *
 * File ini hanya menyalakan bot. Fitur ada di folder fitur/ (satu file = satu fitur),
 * kode pendukung bersama ada di lib/, pengaturan di config.js.
 *
 * Logika stiker/stiker-suara diadaptasi dari RESBOT MD 5.5.0 (Autoresbot, open source).
 */
import fs from 'node:fs';
import path from 'node:path';
import { TMP, cekFfmpeg } from './lib/media.js';
import { muatFitur } from './lib/loader.js';
import { buatRouter } from './lib/router.js';
import { mulaiKoneksi } from './lib/koneksi.js';

process.on('unhandledRejection', (e) => console.error('[unhandledRejection]', e?.message || e));
process.on('uncaughtException', (e) => console.error('[uncaughtException]', e?.message || e));

const cek = cekFfmpeg();
if (!cek.ok) {
  console.error(`❌ ${cek.pesan}`);
  process.exit(1);
}
for (const f of fs.readdirSync(TMP)) fs.rmSync(path.join(TMP, f), { force: true }); // bersihkan sisa lama

const registry = await muatFitur();
if (registry.daftar.length === 0) {
  console.error('❌ Tidak ada fitur di folder fitur/.');
  process.exit(1);
}

try {
  await mulaiKoneksi(buatRouter(registry));
} catch (e) {
  console.error(`❌ ${e.message}`);
  process.exit(1);
}
