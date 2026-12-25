// Share codes for levels and replays: a prefix, a dot, and the bytes in base64url with a checksum at the end, so
// that a code that was mistyped or cut off is refused instead of read as something else.

/** FNV-1a over bytes. */
export function checksum(bytes) {
  let hash = 2166136261;
  for (const b of bytes) hash = Math.imul(hash ^ b, 16777619);
  return hash >>> 0;
}

export class Writer {
  #out = [];
  u8(v) { this.#out.push(v & 255); return this; }
  u16(v) { return this.u8(v).u8(v >>> 8); }
  u32(v) { return this.u16(v).u16(v >>> 16); }
  /** A whole number from -32768 to 32767. */
  i16(v) { return this.u16(v & 0xffff); }
  /** A whole number from 0 up, in as few bytes as it needs. */
  varint(v) {
    let n = Math.max(0, Math.floor(v));
    while (n >= 128) { this.u8((n % 128) | 128); n = Math.floor(n / 128); }
    return this.u8(n);
  }
  bytes(list) { for (const b of list) this.u8(b); return this; }
  done() { return Uint8Array.from(this.#out); }
}

/** Reads what a Writer wrote. Reading past the end throws a RangeError: codes come from strangers. */
export class Reader {
  #at = 0;
  constructor(bytes) { this.data = bytes; }
  get left() { return this.data.length - this.#at; }
  u8() {
    if (this.#at >= this.data.length) throw new RangeError('code ends too soon');
    return this.data[this.#at++];
  }
  u16() { return this.u8() | (this.u8() << 8); }
  u32() { return (this.u16() | (this.u16() << 16)) >>> 0; }
  i16() { const v = this.u16(); return v > 32767 ? v - 65536 : v; }
  varint() {
    let value = 0, scale = 1;
    for (let i = 0; i < 5; i += 1) {
      const b = this.u8();
      value += (b & 127) * scale;
      if (b < 128) return value;
      scale *= 128;
    }
    throw new RangeError('number too long');
  }
  bytes(n) { return Uint8Array.from({ length: n }, () => this.u8()); }
}

const toText = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** `${prefix}.${bytes and their checksum}`. */
export function pack(prefix, bytes) {
  const sum = new Writer().u32(checksum(bytes)).done();
  return `${prefix}.${toText([...bytes, ...sum])}`;
}

/** The bytes of a code with this prefix, or null if it is not one, is too long, or its checksum is wrong. */
export function unpack(prefix, text, maxBytes = 4096) {
  const clean = String(text ?? '').replace(/\s+/g, '');
  if (!clean.startsWith(prefix + '.') || clean.length > maxBytes * 2) return null;
  const body = clean.slice(prefix.length + 1);
  if (!/^[A-Za-z0-9_-]+$/.test(body)) return null;
  let raw;
  try { raw = atob(body.replace(/-/g, '+').replace(/_/g, '/')); } catch (e) { return null; }
  if (raw.length < 5 || raw.length > maxBytes + 4) return null;
  const all = Uint8Array.from(raw, (c) => c.charCodeAt(0)), bytes = all.subarray(0, all.length - 4);
  return new Reader(all.subarray(all.length - 4)).u32() === checksum(bytes) ? bytes : null;
}
