/**
 * CRC16 used by the ring protocol, ported byte-for-byte from the device's
 * `crc16_compute`. Covers the packet body only; initial value 0xFFFF.
 */
export function crc16Compute(data: Uint8Array, initial = 0xffff): number {
  let crc = initial & 0xffff;
  for (const byte of data) {
    crc = ((crc >> 8) | ((crc << 8) & 0xffff)) & 0xffff;
    crc ^= byte;
    crc &= 0xffff;
    crc ^= (crc & 0xff) >> 4;
    crc &= 0xffff;
    crc ^= (crc << 12) & 0xffff;
    crc &= 0xffff;
    crc ^= ((crc & 0xff) << 5) & 0xffff;
    crc &= 0xffff;
  }
  return crc;
}
