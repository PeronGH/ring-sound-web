import { DEFAULT_COMMAND_TIMEOUT_MS } from "./protocol/constants";
import {
  ProtocolError,
  RingTimeoutError,
  TransportError,
} from "./protocol/errors";
import { encodePacket, type Packet } from "./protocol/packet";
import { PacketStream } from "./protocol/stream";
import { NusTransport } from "./transport/nus";

export type PacketHandler = (packet: Packet) => void;

interface Waiter {
  resolve: (packet: Packet) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

/**
 * High-level protocol client: reassembles notifications into packets, matches
 * requests to responses, and dispatches unsolicited device events to handlers.
 */
export class RingSoundClient {
  readonly transport = new NusTransport();
  readonly commandTimeoutMs: number;

  /** Invoked whenever the link drops (explicit or unexpected). */
  onDisconnected: (() => void) | null = null;

  private readonly stream = new PacketStream();
  private readonly buffers = new Map<number, Packet[]>();
  private readonly waiters = new Map<number, Waiter[]>();
  private readonly handlers = new Map<number, Set<PacketHandler>>();
  private disconnected = true;

  constructor(commandTimeoutMs = DEFAULT_COMMAND_TIMEOUT_MS) {
    this.commandTimeoutMs = commandTimeoutMs;
  }

  get isConnected(): boolean {
    return this.transport.isConnected;
  }

  get deviceName(): string | null {
    return this.transport.deviceName;
  }

  async connect(): Promise<void> {
    this.resetReceiveState();
    this.disconnected = false;
    this.transport.setRxCallback((chunk) => {
      this.onRx(chunk);
    });
    this.transport.setDisconnectCallback(() => {
      this.onDisconnect();
    });
    try {
      await this.transport.connect();
    } catch (err) {
      this.disconnected = true;
      throw err;
    }
  }

  async disconnect(): Promise<void> {
    try {
      await this.transport.disconnect();
    } finally {
      this.onDisconnect();
    }
  }

  async sendCommand(command: number, body?: Uint8Array): Promise<void> {
    await this.transport.write(encodePacket(command, body));
  }

  async request(
    command: number,
    responseCommand: number,
    body?: Uint8Array,
    timeoutMs?: number,
  ): Promise<Packet> {
    this.buffers.delete(responseCommand);
    await this.sendCommand(command, body);
    return this.waitForCommand(responseCommand, timeoutMs);
  }

  waitForCommand(command: number, timeoutMs?: number): Promise<Packet> {
    if (this.disconnected) {
      return Promise.reject(
        new TransportError(
          `BLE disconnected while waiting for command 0x${command.toString(16)}`,
        ),
      );
    }

    const buffered = this.buffers.get(command);
    const packet = buffered?.shift();
    if (packet) {
      if (!buffered?.length) this.buffers.delete(command);
      return Promise.resolve(packet);
    }

    const timeout = timeoutMs ?? this.commandTimeoutMs;
    return new Promise<Packet>((resolve, reject) => {
      const list = this.waiters.get(command) ?? [];
      const waiter: Waiter = {
        resolve,
        reject,
        timer: setTimeout(
          () => {
            const current = this.waiters.get(command);
            if (current) {
              const idx = current.indexOf(waiter);
              if (idx >= 0) current.splice(idx, 1);
            }
            reject(
              new RingTimeoutError(
                `Timed out waiting for command 0x${command.toString(16)}`,
              ),
            );
          },
          Math.max(0, timeout),
        ),
      };
      list.push(waiter);
      this.waiters.set(command, list);
    });
  }

  addPacketHandler(command: number, handler: PacketHandler): void {
    const set = this.handlers.get(command) ?? new Set();
    set.add(handler);
    this.handlers.set(command, set);
  }

  removePacketHandler(command: number, handler: PacketHandler): void {
    this.handlers.get(command)?.delete(handler);
  }

  private onRx(chunk: Uint8Array): void {
    let packets: Packet[];
    try {
      packets = this.stream.feed(chunk);
    } catch (err) {
      this.stream.clear();
      this.rejectAllWaiters(
        err instanceof ProtocolError ? err : new ProtocolError(String(err)),
      );
      return;
    }

    for (const packet of packets) {
      const list = this.waiters.get(packet.command);
      const handlers = this.handlers.get(packet.command);
      const waiter = list?.shift();
      if (waiter) {
        clearTimeout(waiter.timer);
        waiter.resolve(packet);
      } else if (!handlers || handlers.size === 0) {
        // Buffer only unclaimed commands; handler-driven streams (IMU, events)
        // are consumed by their handlers and must not accumulate.
        const buffer = this.buffers.get(packet.command) ?? [];
        buffer.push(packet);
        this.buffers.set(packet.command, buffer);
      }
      if (handlers) for (const handler of [...handlers]) handler(packet);
    }
  }

  private onDisconnect(): void {
    const wasConnected = !this.disconnected;
    this.disconnected = true;
    this.rejectAllWaiters(new TransportError("BLE disconnected"));
    this.stream.clear();
    if (wasConnected) this.onDisconnected?.();
  }

  private rejectAllWaiters(error: Error): void {
    for (const list of this.waiters.values()) {
      for (const waiter of list) {
        clearTimeout(waiter.timer);
        waiter.reject(error);
      }
    }
    this.waiters.clear();
  }

  private resetReceiveState(): void {
    this.stream.clear();
    this.buffers.clear();
    this.rejectAllWaiters(new TransportError("Receive state reset"));
  }
}
