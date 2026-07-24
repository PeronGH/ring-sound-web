import {
  Command,
  DeviceError,
  ErrorCode,
  RingSoundClient,
  clearAudioFiles,
  downloadAudioFile,
  enableTimeSync,
  getAudioFileCount,
  getSystemInfo,
  isWebBluetoothSupported,
  receiveAutoAudioFile,
  sensorGestureName,
  startSensorReport,
  unsupportedReason,
  type SensorSample,
  type SystemInfo,
} from "./ring";
import { parseSensorDataBatch } from "./ring/protocol/parsers";

export type ConnectionStatus =
  "unsupported" | "disconnected" | "connecting" | "connected";

/** Inferred from the device's response to enabling IMU reports. */
export type ImuMode = "unknown" | "recording" | "gesture";

export interface UiEvent {
  id: number;
  kind: string;
  detail: string;
  deviceTimeMs: number;
  receivedAt: number;
}

export interface SavedRecording {
  fileIndex: number;
  size: number;
  url: string;
  fileName: string;
  savedAt: number;
}

/** Number of IMU samples retained per axis for the rolling charts. */
const IMU_WINDOW = 500;
const MAX_EVENTS = 100;
/** Keep IMU reports on automatically: how often to (re)attempt enabling them. */
const IMU_POLL_MS = 2000;
/** Timeout for a single enable attempt (recording mode replies busy quickly). */
const IMU_START_TIMEOUT_MS = 4000;
/** No 0x0605 frame for this long ⇒ the stream stopped (left gesture mode). */
const IMU_STALE_MS = 1500;

type Axis = "ax" | "ay" | "az" | "gx" | "gy" | "gz";

export class RingStore {
  status = $state<ConnectionStatus>("disconnected");
  error = $state<string | null>(null);
  deviceName = $state<string | null>(null);

  device = $state<SystemInfo | null>(null);

  imuRunning = $state(false);
  imuMode = $state<ImuMode>("unknown");
  sampleRateHz = $state(0);
  accelRangeG = $state(0);
  gyroRangeDps = $state(0);
  /** Bumped on every IMU batch so charts can pull from the ring buffers. */
  imuRev = $state(0);

  events = $state<UiEvent[]>([]);

  recordingCount = $state<number | null>(null);
  busy = $state(false);
  downloadProgress = $state<{ received: number; total: number } | null>(null);
  recordings = $state<SavedRecording[]>([]);

  /** Non-reactive rolling buffers; consumers react to `imuRev`. */
  readonly imu = {
    t: [] as number[],
    ax: [] as number[],
    ay: [] as number[],
    az: [] as number[],
    gx: [] as number[],
    gy: [] as number[],
    gz: [] as number[],
  };

  private client: RingSoundClient | null = null;
  private eventSeq = 0;
  private imuListeners: ((samples: SensorSample[]) => void)[] = [];
  private imuPollTimer: ReturnType<typeof setInterval> | null = null;
  private imuStarting = false;
  private lastImuSampleAt = 0;

  constructor() {
    if (!isWebBluetoothSupported()) {
      this.status = "unsupported";
      this.error = unsupportedReason();
    }
  }

  get canConnect(): boolean {
    return this.status === "disconnected";
  }

  async connect(): Promise<void> {
    if (this.status === "unsupported" || this.status === "connecting") return;
    this.status = "connecting";
    this.error = null;
    const client = new RingSoundClient();
    try {
      await client.connect();
    } catch (err) {
      this.status = "disconnected";
      this.error = errorMessage(err);
      return;
    }

    this.client = client;
    this.deviceName = client.deviceName;
    client.onDisconnected = () => {
      this.handleDisconnect();
    };
    enableTimeSync(client);
    this.registerLiveHandlers(client);
    this.status = "connected";
    this.startImuAuto();

    await this.refreshInfo();
    await this.refreshRecordingCount();
  }

  async disconnect(): Promise<void> {
    await this.client?.disconnect();
    this.handleDisconnect();
  }

  async refreshInfo(): Promise<void> {
    await this.run(async (client) => {
      this.device = await getSystemInfo(client);
    });
  }

  async refreshRecordingCount(): Promise<void> {
    await this.run(async (client) => {
      this.recordingCount = await getAudioFileCount(client);
    });
  }

  private startImuAuto(): void {
    this.stopImuAuto();
    void this.pollImu();
    this.imuPollTimer = setInterval(() => {
      void this.pollImu();
    }, IMU_POLL_MS);
  }

  private stopImuAuto(): void {
    if (this.imuPollTimer !== null) {
      clearInterval(this.imuPollTimer);
      this.imuPollTimer = null;
    }
  }

  /**
   * Keep IMU streaming on whenever the ring allows it. A successful 0x0601
   * means the ring is in gesture mode; DEVICE_BUSY means recording mode. When a
   * running stream goes quiet (the user single-clicked back to recording) the
   * staleness check drops it so the next tick re-detects the mode.
   */
  private async pollImu(): Promise<void> {
    const client = this.client;
    if (!client || this.imuStarting || this.busy) return;

    if (this.imuRunning) {
      if (Date.now() - this.lastImuSampleAt <= IMU_STALE_MS) return;
      this.imuRunning = false;
      this.imuMode = "unknown";
    }

    this.imuStarting = true;
    try {
      const info = await startSensorReport(client, IMU_START_TIMEOUT_MS);
      this.sampleRateHz = info.sampleRateHz;
      this.accelRangeG = info.accelRangeG;
      this.gyroRangeDps = info.gyroRangeDps;
      this.imuMode = "gesture";
      this.imuRunning = true;
      this.lastImuSampleAt = Date.now();
      this.clearImu();
    } catch (err) {
      if (
        err instanceof DeviceError &&
        err.errorCode === ErrorCode.DEVICE_BUSY
      ) {
        this.imuMode = "recording";
        this.imuRunning = false;
      }
      // Timeouts / transient transport errors: leave the mode as-is and retry.
    } finally {
      this.imuStarting = false;
    }
  }

  async download(fileIndex: number): Promise<void> {
    await this.withBusy(async (client) => {
      this.downloadProgress = { received: 0, total: 0 };
      const { data } = await downloadAudioFile(client, fileIndex, {
        onProgress: (received, total) => {
          this.downloadProgress = { received, total };
        },
      });
      this.saveRecording(fileIndex, data);
    });
    this.downloadProgress = null;
  }

  async receiveNext(): Promise<void> {
    await this.withBusy(async (client) => {
      const { fileIndex, data } = await receiveAutoAudioFile(client, 60_000);
      this.saveRecording(fileIndex, data);
      this.recordingCount = await getAudioFileCount(client);
    });
  }

  async clearAll(): Promise<void> {
    await this.withBusy(async (client) => {
      await clearAudioFiles(client);
      this.recordingCount = await getAudioFileCount(client);
    });
  }

  private saveRecording(fileIndex: number, data: Uint8Array): void {
    // Copy into a fresh ArrayBuffer so the Blob part is a plain ArrayBuffer.
    const copy = new Uint8Array(data);
    const blob = new Blob([copy.buffer], { type: "application/octet-stream" });
    const url = URL.createObjectURL(blob);
    this.recordings = [
      {
        fileIndex,
        size: data.length,
        url,
        fileName: `recording-${fileIndex}.bin`,
        savedAt: Date.now(),
      },
      ...this.recordings,
    ];
  }

  private registerLiveHandlers(client: RingSoundClient): void {
    client.addPacketHandler(Command.SENSOR_DATA_FRAME, (packet) => {
      let batch;
      try {
        batch = parseSensorDataBatch(packet.body);
      } catch {
        return; // ignore malformed IMU frames rather than tearing down the stream
      }
      for (const s of batch.samples) {
        push(this.imu.t, s.timestampMs / 1000);
        push(this.imu.ax, s.accelX);
        push(this.imu.ay, s.accelY);
        push(this.imu.az, s.accelZ);
        push(this.imu.gx, s.gyroX);
        push(this.imu.gy, s.gyroY);
        push(this.imu.gz, s.gyroZ);
      }
      this.imuRev++;
      this.lastImuSampleAt = Date.now();
      this.imuRunning = true;
      this.imuMode = "gesture";
      for (const listener of this.imuListeners) listener(batch.samples);
    });

    this.registerEvent(client, Command.EVENT_GESTURE, "Gesture", (body) => {
      return sensorGestureName(body[4] ?? 0);
    });
    this.registerEvent(
      client,
      Command.EVENT_DOUBLE_TAP,
      "Double tap",
      () => "IMU double-tap",
    );
    this.registerEvent(
      client,
      Command.EVENT_KEY_DOUBLE_PRESS,
      "Key double-press",
      () => "",
    );
    this.registerEvent(
      client,
      Command.EVENT_KEY_SINGLE_PRESS,
      "Key single-press",
      () => "mode toggle attempt",
    );
  }

  /** Subscribe to live IMU batches. Returns an unsubscribe function. */
  onImuBatch(listener: (samples: SensorSample[]) => void): () => void {
    this.imuListeners.push(listener);
    return () => {
      this.imuListeners = this.imuListeners.filter((l) => l !== listener);
    };
  }

  /** Append a browser-side event (e.g. web gesture recognition) to the feed. */
  addLocalEvent(kind: string, detail: string, deviceTimeMs = 0): void {
    const event: UiEvent = {
      id: ++this.eventSeq,
      kind,
      detail,
      deviceTimeMs,
      receivedAt: Date.now(),
    };
    this.events = [event, ...this.events].slice(0, MAX_EVENTS);
  }

  private registerEvent(
    client: RingSoundClient,
    command: Command,
    kind: string,
    describe: (body: Uint8Array) => string,
  ): void {
    client.addPacketHandler(command, (packet) => {
      const view = new DataView(
        packet.body.buffer,
        packet.body.byteOffset,
        packet.body.byteLength,
      );
      const deviceTimeMs =
        packet.body.length >= 4 ? view.getUint32(0, false) : 0;
      const event: UiEvent = {
        id: ++this.eventSeq,
        kind,
        detail: describe(packet.body),
        deviceTimeMs,
        receivedAt: Date.now(),
      };
      this.events = [event, ...this.events].slice(0, MAX_EVENTS);
    });
  }

  private clearImu(): void {
    for (const key of [
      "t",
      "ax",
      "ay",
      "az",
      "gx",
      "gy",
      "gz",
    ] as (keyof RingStore["imu"])[]) {
      this.imu[key].length = 0;
    }
    this.imuRev++;
  }

  private handleDisconnect(): void {
    if (this.status === "unsupported") return;
    this.stopImuAuto();
    this.imuStarting = false;
    this.client = null;
    this.status = "disconnected";
    this.deviceName = null;
    this.device = null;
    this.imuRunning = false;
    this.imuMode = "unknown";
    this.recordingCount = null;
    this.downloadProgress = null;
    this.clearImu();
  }

  private async run(
    fn: (client: RingSoundClient) => Promise<void>,
  ): Promise<void> {
    if (!this.client) return;
    try {
      this.error = null;
      await fn(this.client);
    } catch (err) {
      this.error = errorMessage(err);
    }
  }

  private async withBusy(
    fn: (client: RingSoundClient) => Promise<void>,
  ): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      await this.run(fn);
    } finally {
      this.busy = false;
    }
  }
}

function push(arr: number[], value: number): void {
  arr.push(value);
  if (arr.length > IMU_WINDOW) arr.shift();
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export const store = new RingStore();

export type { Axis };
