/**
 * Antrean konversi: ffmpeg dijalankan satu-satu supaya HP tidak kewalahan.
 * Pakai: `const hasil = await enqueue(async () => { ... })`.
 */
let antrean = Promise.resolve();

export function enqueue(fn) {
  const run = antrean.then(fn);
  antrean = run.catch(() => {});
  return run;
}
