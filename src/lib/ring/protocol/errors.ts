import { ERROR_MESSAGES, ErrorCode } from "./constants";

export class RingSoundError extends Error {}

/** BLE transport failed (unsupported, not connected, disconnected mid-wait). */
export class TransportError extends RingSoundError {}

/** Packet framing, CRC, or body parsing failed. */
export class ProtocolError extends RingSoundError {}

/** A device response or event did not arrive in time. */
export class RingTimeoutError extends RingSoundError {}

/** The device returned a non-zero protocol error code. */
export class DeviceError extends RingSoundError {
  readonly errorCode: number;

  constructor(errorCode: number, message?: string) {
    super(message ?? `Device returned error code ${errorCode}`);
    this.errorCode = errorCode;
  }
}

export function ensureSuccess(errorCode: number): void {
  if (errorCode === ErrorCode.SUCCESS) return;
  throw new DeviceError(
    errorCode,
    ERROR_MESSAGES[errorCode] ?? `device error ${errorCode}`,
  );
}
