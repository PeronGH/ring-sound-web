import {
  NUS_RX_UUID,
  NUS_SERVICE_UUID,
  NUS_TX_UUID,
  NUS_WRITE_CHUNK_SIZE,
} from "../protocol/constants";
import { TransportError } from "../protocol/errors";
import { isWebBluetoothSupported, unsupportedReason } from "./support";

export type RxCallback = (chunk: Uint8Array) => void;
export type DisconnectCallback = () => void;

/**
 * Web Bluetooth transport over the Nordic UART Service.
 *
 * Unlike the Python SDK (which connects by MAC address), Web Bluetooth hides
 * MAC addresses and requires a user-gesture chooser. `connect()` must therefore
 * be called from within a click handler.
 */
export class NusTransport {
  private device: BluetoothDevice | null = null;
  private rxChar: BluetoothRemoteGATTCharacteristic | null = null;
  private txChar: BluetoothRemoteGATTCharacteristic | null = null;
  private rxCallback: RxCallback | null = null;
  private disconnectCallback: DisconnectCallback | null = null;
  private writeChain: Promise<void> = Promise.resolve();

  private readonly onNotify = (event: Event) => {
    const value = (event.target as BluetoothRemoteGATTCharacteristic).value;
    if (value && this.rxCallback) {
      this.rxCallback(
        new Uint8Array(value.buffer, value.byteOffset, value.byteLength),
      );
    }
  };

  private readonly onDisconnected = () => {
    this.rxChar = null;
    this.txChar = null;
    this.disconnectCallback?.();
  };

  get isConnected(): boolean {
    return this.device?.gatt?.connected === true && this.rxChar !== null;
  }

  get deviceName(): string | null {
    return this.device?.name ?? null;
  }

  setRxCallback(callback: RxCallback | null): void {
    this.rxCallback = callback;
  }

  setDisconnectCallback(callback: DisconnectCallback | null): void {
    this.disconnectCallback = callback;
  }

  async connect(): Promise<void> {
    if (!isWebBluetoothSupported()) {
      throw new TransportError(
        unsupportedReason() ?? "Web Bluetooth is unavailable",
      );
    }

    // Prefer filtering on the advertised NUS service; fall back to showing all
    // devices for rings that don't advertise the service UUID.
    let device: BluetoothDevice;
    try {
      device = await navigator.bluetooth.requestDevice({
        filters: [{ services: [NUS_SERVICE_UUID] }],
        optionalServices: [NUS_SERVICE_UUID],
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === "NotFoundError") {
        // NotFoundError also fires when the user dismisses the chooser; retry
        // with acceptAllDevices so rings that hide the service are reachable.
        device = await navigator.bluetooth.requestDevice({
          acceptAllDevices: true,
          optionalServices: [NUS_SERVICE_UUID],
        });
      } else {
        throw err;
      }
    }

    this.device = device;
    device.addEventListener("gattserverdisconnected", this.onDisconnected);

    const server = device.gatt;
    if (!server) throw new TransportError("Selected device has no GATT server");

    try {
      await server.connect();
      const service = await server.getPrimaryService(NUS_SERVICE_UUID);
      this.rxChar = await service.getCharacteristic(NUS_RX_UUID);
      this.txChar = await service.getCharacteristic(NUS_TX_UUID);
      this.txChar.addEventListener("characteristicvaluechanged", this.onNotify);
      await this.txChar.startNotifications();
    } catch (err) {
      this.cleanup();
      throw new TransportError(`BLE connect failed: ${(err as Error).message}`);
    }
  }

  async disconnect(): Promise<void> {
    const device = this.device;
    const tx = this.txChar;
    this.cleanup();
    try {
      await tx?.stopNotifications();
    } catch {
      // Best-effort; the link may already be gone.
    }
    if (device?.gatt?.connected) device.gatt.disconnect();
  }

  async write(data: Uint8Array): Promise<void> {
    // Serialise writes: concurrent callers (e.g. a request and the time-sync or
    // auto-IMU replies) must not interleave 20-byte chunks on the characteristic.
    const run = this.writeChain.then(() => this.writeChunks(data));
    this.writeChain = run.catch(() => undefined);
    return run;
  }

  private async writeChunks(data: Uint8Array): Promise<void> {
    const rxChar = this.rxChar;
    if (!rxChar || !this.isConnected) {
      throw new TransportError("BLE client is not connected");
    }
    for (let offset = 0; offset < data.length; offset += NUS_WRITE_CHUNK_SIZE) {
      // Copy each chunk into a fresh ArrayBuffer-backed view for BufferSource.
      const chunk = new Uint8Array(
        data.subarray(offset, offset + NUS_WRITE_CHUNK_SIZE),
      );
      await rxChar.writeValueWithoutResponse(chunk);
    }
  }

  private cleanup(): void {
    this.txChar?.removeEventListener(
      "characteristicvaluechanged",
      this.onNotify,
    );
    this.device?.removeEventListener(
      "gattserverdisconnected",
      this.onDisconnected,
    );
    this.rxChar = null;
    this.txChar = null;
    this.device = null;
  }
}
