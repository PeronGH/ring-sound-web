/** Growable byte buffer with random-access slicing, for audio reassembly. */
export class ByteBuffer {
  private buf = new Uint8Array(1024);
  private len = 0;

  get length(): number {
    return this.len;
  }

  private ensure(capacity: number): void {
    if (capacity <= this.buf.length) return;
    let next = this.buf.length * 2;
    while (next < capacity) next *= 2;
    const grown = new Uint8Array(next);
    grown.set(this.buf.subarray(0, this.len));
    this.buf = grown;
  }

  append(data: Uint8Array): void {
    this.ensure(this.len + data.length);
    this.buf.set(data, this.len);
    this.len += data.length;
  }

  /** View into the buffer; valid until the next append/truncate. */
  slice(start: number, end: number): Uint8Array {
    return this.buf.subarray(start, Math.min(end, this.len));
  }

  truncate(length: number): void {
    if (length < this.len) this.len = length;
  }

  toUint8Array(): Uint8Array {
    return this.buf.slice(0, this.len);
  }
}

export function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
