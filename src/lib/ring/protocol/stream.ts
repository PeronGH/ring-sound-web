import { HEADER_MAGIC, HEADER_SIZE, MAX_BODY_LENGTH } from "./constants";
import { ProtocolError } from "./errors";
import { decodePacket, peekBodyLength, type Packet } from "./packet";

/**
 * Reassembles BLE notification chunks into complete protocol packets.
 * A single notification is not a packet: one packet may span several chunks,
 * and several packets may arrive in one chunk.
 */
export class PacketStream {
  private buffer = new Uint8Array(0);

  clear(): void {
    this.buffer = new Uint8Array(0);
  }

  feed(chunk: Uint8Array): Packet[] {
    const merged = new Uint8Array(this.buffer.length + chunk.length);
    merged.set(this.buffer);
    merged.set(chunk, this.buffer.length);
    this.buffer = merged;

    const packets: Packet[] = [];
    for (;;) {
      if (this.buffer.length === 0) return packets;

      const magicIndex = this.buffer.indexOf(HEADER_MAGIC);
      if (magicIndex < 0) {
        this.buffer = new Uint8Array(0);
        return packets;
      }
      if (magicIndex > 0) {
        this.buffer = this.buffer.subarray(magicIndex);
      }

      if (this.buffer.length < HEADER_SIZE) return packets;

      const bodyLength = peekBodyLength(this.buffer);
      if (bodyLength > MAX_BODY_LENGTH) {
        this.buffer = new Uint8Array(0);
        throw new ProtocolError(`Body too large: ${bodyLength} bytes`);
      }

      const packetLength = HEADER_SIZE + bodyLength;
      if (this.buffer.length < packetLength) return packets;

      // Copy out so the emitted packet doesn't alias the shrinking buffer.
      packets.push(decodePacket(this.buffer.slice(0, packetLength)));
      this.buffer = this.buffer.subarray(packetLength);
    }
  }
}
