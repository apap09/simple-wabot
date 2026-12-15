/**
 * Log berlabel per fitur, mis. `10:21:05 [stiker] ...`.
 *
 *   const log = buatLog('stiker');
 *   log.info('halo');
 *
 *   // Satu proses = satu baris ringkasan, lengkap dengan durasi tiap langkah:
 *   const jejak = log.jejak();
 *   const hasil = await jejak.langkah('unduh', () => unduh(...));
 *   jejak.berhasil('video 120KB');   // ✔ video 120KB | 3.2 dtk (unduh 800ms · ...)
 *   jejak.gagal(error);              // ✘ gagal di langkah "unduh" setelah 1.0 dtk: ...
 */
const jam = () => new Date().toLocaleTimeString('id-ID', { hour12: false });

export function buatLog(nama) {
  const cetak = (fn, ...arg) => fn(`${jam()} [${nama}]`, ...arg);

  return {
    info: (...arg) => cetak(console.log, ...arg),
    warn: (...arg) => cetak(console.warn, ...arg),
    error: (...arg) => cetak(console.error, ...arg),

    jejak() {
      const mulai = Date.now();
      const selesai = [];
      let gagalDi = null;
      const detik = () => ((Date.now() - mulai) / 1000).toFixed(1);

      return {
        async langkah(namaLangkah, fn) {
          const t0 = Date.now();
          try {
            const hasil = await fn();
            selesai.push(`${namaLangkah} ${Date.now() - t0}ms`);
            return hasil;
          } catch (error) {
            gagalDi ??= namaLangkah;
            throw error;
          }
        },
        berhasil(ringkas = '') {
          cetak(console.log, `✔ ${ringkas} | ${detik()} dtk (${selesai.join(' · ')})`);
        },
        gagal(error, ringkas = '') {
          const di = gagalDi ? ` di langkah "${gagalDi}"` : '';
          cetak(console.error, `✘ ${ringkas} | gagal${di} setelah ${detik()} dtk: ${error?.message || error}`);
        },
      };
    },
  };
}
