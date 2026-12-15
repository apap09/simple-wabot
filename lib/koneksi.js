/**
 * Koneksi WhatsApp (zapo-js) dengan login PAIRING CODE + reconnect otomatis.
 * Tidak berisi logika fitur: pesan masuk diserahkan ke `onPesan` (lihat router.js).
 */
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import pino from 'pino';
import { WaClient, createStore } from 'zapo-js';
import { createSqliteStore } from '@zapo-js/store-sqlite';
import { CONFIG } from '../config.js';
import { buatLog } from './log.js';

const log = buatLog('koneksi');
const logger = pino({ level: 'silent' });

let onPesan = null;
let nomorPromise = null;
let sedangReconnect = false;
let percobaan = 0;
let clientAktif = null;

/* ------------------------------ nomor bot ------------------------------ */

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

/* ------------------------------ penyimpanan sesi ------------------------------ */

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

/* ------------------------------ koneksi ------------------------------ */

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
      log.error('Gagal meminta kode pairing:', e?.message || e);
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
      log.info('✅ Bot tersambung.');
      return;
    }
    if (e.isLogout || e.code === 401 || e.code === 516) {
      log.error(`❌ Sesi keluar/terlepas (${e.reason ?? e.code}). Hapus folder "${CONFIG.folderSesi}" lalu jalankan ulang untuk pairing baru.`);
      process.exit(1);
    }
    if (sedangReconnect) return;
    sedangReconnect = true;
    percobaan++;
    const tunggu = Math.min(30, 2 * percobaan) * 1000;
    log.warn(`⚠️ Terputus (${e.reason ?? e.code ?? '?'}). Menyambung ulang dalam ${tunggu / 1000} dtk...`);
    setTimeout(() => start().catch(gagalStart), tunggu);
  });

  client.on('message', (ev) => {
    onPesan(client, ev).catch((err) => log.error('[pesan]', err?.message || err));
  });

  await client.connect();
}

function gagalStart(e) {
  log.error('Gagal start:', e?.message || e);
  sedangReconnect = false;
  if (/sqlite|better-sqlite3|node:sqlite/i.test(String(e?.message || e))) {
    log.error('Driver SQLite tidak tersedia. Pakai Node.js >= 22.13 (pkg upgrade nodejs), atau: pkg install python make clang && npm i better-sqlite3');
    process.exit(1);
  }
  setTimeout(() => {
    sedangReconnect = true;
    start().catch(gagalStart);
  }, 5000);
}

/**
 * Mulai bot. `handler(client, ev)` dipanggil untuk setiap pesan masuk.
 */
export async function mulaiKoneksi(handler) {
  onPesan = handler;

  // Belum ada sesi -> tanya nomor di awal (sebelum konek), lalu kode pairing muncul.
  if (!fs.existsSync(path.join(CONFIG.folderSesi, 'zapo.sqlite'))) {
    await ambilNomor();
  }

  log.info('Memulai bot...');
  start().catch(gagalStart);
}
