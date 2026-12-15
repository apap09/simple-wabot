/**
 * Penyimpanan sementara berbatas (jumlah maksimum + masa hidup).
 * Dipakai fitur yang perlu mengingat pesan yang sudah lewat.
 */
export function boundedMap(max, ttlMs) {
  const m = new Map();
  return {
    set(k, v) {
      m.delete(k);
      m.set(k, { v, t: Date.now() });
      while (m.size > max) m.delete(m.keys().next().value);
    },
    get(k) {
      const e = m.get(k);
      if (!e) return null;
      if (Date.now() - e.t > ttlMs) {
        m.delete(k);
        return null;
      }
      return e.v;
    },
    delete: (k) => m.delete(k),
  };
}

export const JAM6 = 6 * 60 * 60 * 1000;

/** Kunci gabungan chat + id pesan. */
export const kunci = (jid, id) => `${jid}|${id}`;
