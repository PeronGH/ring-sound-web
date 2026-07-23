import {
  HEADER_MAGIC,
  HEADER_SIZE,
  MAX_BODY_LENGTH,
  PROTOCOL_VERSION,
} from "./constants";
import { crc16Compute } from "./crc";
import { ProtocolError } from "./errors";

export interface Packet {
  command: number;
  body: Uint8Array;
  version: number;
  bodyCrc: number;
}

/** Build a complete packet (11-byte header + body) with CRC. */
export function encodePacket(
  command: number,
  body: Uint8Array = new Uint8Array(0),
): Uint8Array {
  const bodyCrc = body.length ? crc16Compute(body) : 0;
  const out = new Uint8Array(HEADER_SIZE + body.length);
  const view = new DataView(out.buffer);
  view.setUint8(0, HEADER_MAGIC);
  view.setUint16(1, PROTOCOL_VERSION, false);
  view.setUint16(3, command & 0xffff, false);
  view.setUint32(5, body.length, false);
  view.setUint16(9, bodyCrc, false);
  out.set(body, HEADER_SIZE);
  return out;
}

export function peekBodyLength(data: Uint8Array): number {
  if (data.length < HEADER_SIZE) {
    throw new ProtocolError("Not enough bytes to read packet header");
  }
  return new DataView(data.buffer, data.byteOffset, HEADER_SIZE).getUint32(
    5,
    false,
  );
}

/** Parse one complete packet, validating header, size, and CRC. */
export function decodePacket(data: Uint8Array): Packet {
  if (data.length < HEADER_SIZE) {
    throw new ProtocolError(`Packet too short: ${data.length} bytes`);
  }
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const magic = view.getUint8(0);
  const version = view.getUint16(1, false);
  const command = view.getUint16(3, false);
  const bodyLength = view.getUint32(5, false);
  const bodyCrc = view.getUint16(9, false);

  if (magic !== HEADER_MAGIC) {
    throw new ProtocolError(`Invalid packet magic: 0x${magic.toString(16)}`);
  }
  if (version > PROTOCOL_VERSION) {
    throw new ProtocolError(`Unsupported protocol version: ${version}`);
  }
  if (bodyLength > MAX_BODY_LENGTH) {
    throw new ProtocolError(`Body too large: ${bodyLength} bytes`);
  }
  if (data.length < HEADER_SIZE + bodyLength) {
    throw new ProtocolError(
      `Incomplete packet: need ${HEADER_SIZE + bodyLength}, got ${data.length}`,
    );
  }

  const body = data.subarray(HEADER_SIZE, HEADER_SIZE + bodyLength);
  if (bodyLength) {
    const actualCrc = crc16Compute(body);
    if (actualCrc !== bodyCrc) {
      throw new ProtocolError(
        `Body CRC mismatch: expected 0x${bodyCrc.toString(16)}, got 0x${actualCrc.toString(16)}`,
      );
    }
  }

  return { command, body, version, bodyCrc };
}
