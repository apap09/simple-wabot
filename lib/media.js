// Helper media: konversi lewat ffmpeg SISTEM (pkg install ffmpeg), tanpa sharp/canvas.
// Logika EXIF & stiker suara diadaptasi dari RESBOT MD 5.5.0 (lib/exif.js, lib/stickerSuara.js).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import webpmux from 'node-webpmux';
import { buatLog } from './log.js';

const log = buatLog('media');

const WebpImage = (webpmux.default || webpmux).Image;

export const TMP = path.resolve('./tmp');
fs.mkdirSync(TMP, { recursive: true });

const tmpFile = (ext) => path.join(TMP, `${crypto.randomBytes(6).toString('hex')}.${ext}`);
const rm = (...f) => f.forEach((x) => x && fs.rmSync(x, { force: true }));

/* ------------------------------ ffmpeg ------------------------------ */

export function cekFfmpeg() {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-encoders'], { encoding: 'utf8' });
  if (r.error || r.status !== 0) {
    return { ok: false, pesan: 'ffmpeg tidak ditemukan. Jalankan: pkg install ffmpeg' };
  }
  const out = r.stdout || '';
  const kurang = ['libwebp', 'libopus'].filter((e) => !out.includes(e));
  if (kurang.length) return { ok: false, pesan: `ffmpeg kamu tidak punya encoder: ${kurang.join(', ')}` };
  return { ok: true };
}

/** Error ffmpeg yang disebabkan proses dimatikan/kehabisan waktu (bukan file rusak). */
class FfmpegDibunuh extends Error {}

function ffmpeg(args, timeoutMs = 90_000) {
  return new Promise((resolve, reject) => {
    const p = spawn('ffmpeg', ['-nostdin', '-y', '-hide_banner', '-loglevel', 'error', ...args], {
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    let err = '';
    let timeout = false;
    p.stderr.on('data', (d) => (err += d));
    const t = setTimeout(() => {
      timeout = true;
      p.kill('SIGKILL');
    }, timeoutMs);
    p.on('error', (e) => {
      clearTimeout(t);
      reject(new Error(`ffmpeg gagal dijalankan: ${e.message}`));
    });
    p.on('close', (code, signal) => {
      clearTimeout(t);
      if (code === 0) return resolve();
      const pesanFfmpeg = err.trim().split('\n').slice(-3).join(' | ');
      // Tanpa pesan dari ffmpeg: prosesnya dimatikan dari luar. Sebutkan sebabnya.
      if (timeout) return reject(new FfmpegDibunuh(`ffmpeg kehabisan waktu (${timeoutMs / 1000} dtk), dihentikan`));
      if (code === null) return reject(new FfmpegDibunuh(`ffmpeg dimatikan sistem (sinyal ${signal})`));
      reject(new Error(pesanFfmpeg || `ffmpeg exit ${code}`));
    });
  });
}

function durasi(file) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], {
    encoding: 'utf8',
  });
  const d = parseFloat((r.stdout || '').trim());
  return Number.isFinite(d) ? d : null;
}

/* ------------------------- gambar/video -> webp ------------------------- */

const FIT = 'scale=512:512:force_original_aspect_ratio=decrease:flags=lanczos,format=rgba,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000';

export async function imageToWebp(buffer) {
  const inp = tmpFile('bin');
  const out = tmpFile('webp');
  try {
    fs.writeFileSync(inp, buffer);
    await ffmpeg(['-i', inp, '-vf', FIT, '-frames:v', '1', '-vcodec', 'libwebp', '-lossless', '0', '-q:v', '70', '-compression_level', '6', '-an', out]);
    return fs.readFileSync(out);
  } finally {
    rm(inp, out);
  }
}

/**
 * Video/GIF -> webp animasi. Dicoba dari setelan RINGAN ke yang lebih ringan lagi.
 * (compression_level tinggi di libwebp bisa 10x lebih lambat; di HP itu berarti
 * timeout lalu ffmpeg dimatikan.) Kalau satu percobaan gagal karena kehabisan waktu/
 * dimatikan, lanjut ke percobaan berikutnya yang lebih ringan.
 */
const PERCOBAAN_VIDEO = [
  { fps: 12, q: 45, cl: 2, batas: 75_000 },
  { fps: 10, q: 35, cl: 1, batas: 75_000 },
  { fps: 8, q: 25, cl: 0, batas: 75_000, potong: 0.6 },
];
const UKURAN_MAKS_STIKER = 700 * 1024;

export async function videoToWebp(buffer, maxSec = 8) {
  const inp = tmpFile('bin');
  const out = tmpFile('webp');
  try {
    fs.writeFileSync(inp, buffer);
    let terbaik = null;
    let errorTerakhir = null;
    for (const [i, { fps, q, cl, batas, potong }] of PERCOBAAN_VIDEO.entries()) {
      const detik = Math.max(1, Math.round(maxSec * (potong ?? 1)));
      const t0 = Date.now();
      try {
        await ffmpeg(['-i', inp, '-t', String(detik), '-vf', `fps=${fps},${FIT}`, '-vcodec', 'libwebp', '-lossless', '0', '-q:v', String(q), '-compression_level', String(cl), '-loop', '0', '-an', out], batas);
      } catch (e) {
        errorTerakhir = e;
        log.warn(`video percobaan ${i + 1}/${PERCOBAAN_VIDEO.length} (fps ${fps}, q ${q}, level ${cl}) gagal setelah ${((Date.now() - t0) / 1000).toFixed(1)} dtk: ${e.message}`);
        if (e instanceof FfmpegDibunuh) continue; // coba setelan lebih ringan
        throw e; // file memang tidak bisa dibaca: ulang tidak ada gunanya
      }
      const hasil = fs.readFileSync(out);
      log.info(`video percobaan ${i + 1} (fps ${fps}, q ${q}, level ${cl}, ${detik} dtk): ${(hasil.length / 1024).toFixed(0)}KB dalam ${((Date.now() - t0) / 1000).toFixed(1)} dtk`);
      if (!hasil.length) continue;
      if (!terbaik || hasil.length < terbaik.length) terbaik = hasil;
      if (hasil.length <= UKURAN_MAKS_STIKER) return hasil;
    }
    if (terbaik) return terbaik; // terlalu besar tapi tetap hasil terbaik yang ada
    throw errorTerakhir || new Error('Hasil konversi video kosong');
  } finally {
    rm(inp, out);
  }
}

/* ------------------------------ audio -> opus ------------------------------ */

export async function audioToOpus(buffer, maxSec = 5) {
  const inp = tmpFile('bin');
  const out = tmpFile('ogg');
  try {
    fs.writeFileSync(inp, buffer);
    try {
      await ffmpeg(['-i', inp, '-vn', '-c:a', 'libopus', '-ac', '1', '-ar', '48000', '-b:a', '64k', '-t', String(maxSec), '-f', 'ogg', out], 60_000);
    } catch (e) {
      if (/does not contain any stream|matches no streams|no audio/i.test(e.message)) {
        throw new Error('Audio itu tidak punya suara.');
      }
      throw e;
    }
    if (!fs.existsSync(out) || fs.statSync(out).size === 0) throw new Error('Audio itu tidak punya suara.');
    const d = durasi(out) ?? maxSec;
    return { buffer: fs.readFileSync(out), seconds: Math.max(1, Math.round(Math.min(d, maxSec))) };
  } finally {
    rm(inp, out);
  }
}

/* ------------------------------ audio -> voice note (VN) ------------------------------ */

/** 64 nilai (0-100) bentuk gelombang untuk tampilan VN di WhatsApp. */
function waveform(file) {
  return new Promise((resolve) => {
    const p = spawn('ffmpeg', ['-nostdin', '-v', 'error', '-i', file, '-ac', '1', '-ar', '8000', '-f', 's16le', '-'], {
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const bagian = [];
    p.stdout.on('data', (d) => bagian.push(d));
    p.on('error', () => resolve(null));
    p.on('close', (code) => {
      if (code !== 0) return resolve(null);
      const pcm = Buffer.concat(bagian);
      const n = Math.floor(pcm.length / 2);
      if (n < 64) return resolve(null);
      const jumlah = 64;
      const per = Math.floor(n / jumlah);
      const puncak = [];
      for (let b = 0; b < jumlah; b++) {
        let sum = 0;
        for (let i = b * per; i < (b + 1) * per; i++) sum += Math.abs(pcm.readInt16LE(i * 2));
        puncak.push(sum / per);
      }
      const maks = Math.max(...puncak, 1);
      resolve(Buffer.from(puncak.map((v) => Math.round((v / maks) * 100))));
    });
  });
}

/**
 * Audio apa pun -> opus (ogg) untuk voice note. TIDAK dipotong: durasi penuh.
 * Batas waktu ffmpeg menyesuaikan durasi audio.
 */
export async function audioToVn(buffer) {
  const inp = tmpFile('bin');
  const out = tmpFile('ogg');
  try {
    fs.writeFileSync(inp, buffer);
    const durasiMasuk = durasi(inp);
    const batas = Math.max(60_000, Math.ceil((durasiMasuk ?? 300) * 1000 * 0.5));
    try {
      await ffmpeg(['-i', inp, '-vn', '-c:a', 'libopus', '-ac', '1', '-ar', '48000', '-b:a', '48k', '-application', 'audio', '-f', 'ogg', out], batas);
    } catch (e) {
      if (/does not contain any stream|matches no streams|no audio/i.test(e.message)) {
        throw new Error('Audio itu tidak punya suara.');
      }
      throw e;
    }
    if (!fs.existsSync(out) || fs.statSync(out).size === 0) throw new Error('Audio itu tidak punya suara.');
    const hasil = fs.readFileSync(out);
    const d = durasi(out) ?? durasiMasuk ?? 1;
    return { buffer: hasil, seconds: Math.max(1, Math.round(d)), waveform: await waveform(out) };
  } finally {
    rm(inp, out);
  }
}

/* ------------------------------ webp: chunk & EXIF ------------------------------ */

function bacaChunk(buf) {
  if (buf.length < 12 || buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WEBP') return null;
  const chunks = [];
  let o = 12;
  while (o + 8 <= buf.length) {
    const tag = buf.toString('ascii', o, o + 4);
    const size = buf.readUInt32LE(o + 4);
    const end = o + 8 + size + (size % 2);
    if (end > buf.length) return null;
    chunks.push({ tag, data: buf.subarray(o + 8, o + 8 + size) });
    o = end;
  }
  return chunks.length ? chunks : null;
}

function susunChunk(chunks) {
  const body = Buffer.concat(
    chunks.flatMap(({ tag, data }) => {
      const h = Buffer.alloc(8);
      h.write(tag, 0, 'ascii');
      h.writeUInt32LE(data.length, 4);
      return data.length % 2 ? [h, data, Buffer.alloc(1)] : [h, data];
    }),
  );
  const h = Buffer.alloc(12);
  h.write('RIFF', 0, 'ascii');
  h.writeUInt32LE(4 + body.length, 4);
  h.write('WEBP', 8, 'ascii');
  return Buffer.concat([h, body]);
}

export function isAnimatedWebp(buf) {
  return !!bacaChunk(buf)?.some((c) => c.tag === 'ANIM');
}

export function ukuranWebp(buf) {
  const v = bacaChunk(buf)?.find((c) => c.tag === 'VP8X');
  if (v && v.data.length >= 10) return { width: v.data.readUIntLE(4, 3) + 1, height: v.data.readUIntLE(7, 3) + 1 };
  return { width: 512, height: 512 };
}

/** Blok EXIF yang dibaca WhatsApp untuk nama paket stiker. */
function bangunExif({ packname, author }) {
  const json = {
    'sticker-pack-id': crypto.createHash('sha256').update(`${packname}|${author}`).digest('hex'),
    'sticker-pack-name': packname,
    'sticker-pack-publisher': author,
    emojis: [''],
  };
  const head = Buffer.from([0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00, 0x00, 0x00, 0x16, 0x00, 0x00, 0x00]);
  const j = Buffer.from(JSON.stringify(json), 'utf-8');
  const exif = Buffer.concat([head, j]);
  exif.writeUIntLE(j.length, 14, 4);
  return exif;
}

/** Pasang nama paket/author ke webp (frame & transparansi tidak disentuh). */
export async function addExif(webp, meta) {
  const exif = bangunExif(meta);
  const chunks = bacaChunk(webp);
  const vp8x = chunks?.find((c) => c.tag === 'VP8X');
  if (vp8x && vp8x.data.length >= 1) {
    const hasil = chunks.filter((c) => c.tag !== 'EXIF');
    const flags = Buffer.from(vp8x.data);
    flags[0] |= 0x08; // bit "punya EXIF"
    vp8x.data = flags;
    hasil.push({ tag: 'EXIF', data: exif });
    return susunChunk(hasil);
  }
  // webp sederhana tanpa VP8X: node-webpmux yang membuatkan header-nya.
  const img = new WebpImage();
  await img.load(webp);
  img.exif = exif;
  return Buffer.from(await img.save(null));
}

/** Stiker diam -> animasi 2 frame identik selama `seconds` (syarat stiker suara). */
export async function staticToAnimated(webp, seconds) {
  const frame = await WebpImage.generateFrame({ buffer: webp, delay: Math.max(100, Math.round((seconds * 1000) / 2)) });
  return Buffer.from(
    await WebpImage.save(null, { width: 512, height: 512, frames: [frame, { ...frame }], loops: 0, bgColor: [0, 0, 0, 0] }),
  );
}
