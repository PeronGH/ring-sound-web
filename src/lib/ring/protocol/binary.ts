import { ProtocolError } from "./errors";

const decoder = new TextDecoder("utf-8");
const encoder = new TextEncoder();

/** Reads network byte order (big-endian) fields from a byte buffer. */
export class BinaryReader {
  private readonly data: Uint8Array;
  private readonly view: DataView;
  offset = 0;

  constructor(data: Uint8Array) {
    this.data = data;
    this.view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  }

  get remaining(): number {
    return this.data.length - this.offset;
  }

  private require(size: number): void {
    if (this.remaining < size) {
      throw new ProtocolError(
        `Need ${size} bytes, only ${this.remaining} left`,
      );
    }
  }

  u8(): number {
    this.require(1);
    return this.view.getUint8(this.offset++);
  }

  u16(): number {
    this.require(2);
    const value = this.view.getUint16(this.offset, false);
    this.offset += 2;
    return value;
  }

  i16(): number {
    this.require(2);
    const value = this.view.getInt16(this.offset, false);
    this.offset += 2;
    return value;
  }

  u32(): number {
    this.require(4);
    const value = this.view.getUint32(this.offset, false);
    this.offset += 4;
    return value;
  }

  bytes(size: number): Uint8Array {
    this.require(size);
    const value = this.data.subarray(this.offset, this.offset + size);
    this.offset += size;
    return value;
  }

  stringU16(): string {
    return decoder.decode(this.bytes(this.u16()));
  }
}

/** Builds big-endian byte-order protocol bodies. */
export class BinaryWriter {
  private readonly parts: number[] = [];

  u8(value: number): this {
    this.parts.push(value & 0xff);
    return this;
  }

  u16(value: number): this {
    this.parts.push((value >>> 8) & 0xff, value & 0xff);
    return this;
  }

  i16(value: number): this {
    return this.u16(value);
  }

  u32(value: number): this {
    this.parts.push(
      (value >>> 24) & 0xff,
      (value >>> 16) & 0xff,
      (value >>> 8) & 0xff,
      value & 0xff,
    );
    return this;
  }

  bytes(value: Uint8Array): this {
    this.parts.push(...value);
    return this;
  }

  string(value: string): this {
    return this.bytes(encoder.encode(value));
  }

  build(): Uint8Array {
    return Uint8Array.from(this.parts);
  }
}
