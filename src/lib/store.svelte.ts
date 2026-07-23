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
  stopSensorReport,
  unsupportedReason,
  type SystemInfo,
} from "./ring";
import { parseSensorDataBatch } from "./ring/protocol/parsers";
import { OrientationTracker, type Quaternion } from "./ring/orientation";

export type ConnectionStatus =
  "unsupported" | "disconnected" | "connecting" | "connected";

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

type Axis = "ax" | "ay" | "az" | "gx" | "gy" | "gz";

export class RingStore {
  status = $state<ConnectionStatus>("disconnected");
  error = $state<string | null>(null);
  deviceName = $state<string | null>(null);

  device = $state<SystemInfo | null>(null);

  imuRunning = $state(false);
  sampleRateHz = $state(0);
  /** Bumped on every IMU batch so charts can pull from the ring buffers. */
  imuRev = $state(0);

  /** Fused orientation (w, x, y, z) and smoothed motion intensity for the 3D view. */
  orientationQuat = $state<Quaternion>([1, 0, 0, 0]);
  motionIntensity = $state(0);
  /** True while averaging the stationary gyro to estimate its zero-rate bias. */
  imuCalibrating = $state(false);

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
  private tracker: OrientationTracker | null = null;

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

  async startImu(): Promise<void> {
    await this.run(async (client) => {
      try {
        const info = await startSensorReport(client);
        this.sampleRateHz = info.sampleRateHz;
        this.tracker = new OrientationTracker(info);
        this.imuRunning = true;
        this.clearImu();
      } catch (err) {
        if (
          err instanceof DeviceError &&
          err.errorCode === ErrorCode.DEVICE_BUSY
        ) {
          throw new Error(
            "Ring is in recording mode. Single-click it to enter gesture mode, then Start.",
            {
              cause: err,
            },
          );
        }
        throw err;
      }
    });
  }

  async stopImu(): Promise<void> {
    await this.run(async (client) => {
      await stopSensorReport(client);
      this.imuRunning = false;
      this.tracker = null;
      this.imuCalibrating = false;
      this.clearImu();
    });
  }

  /** Measure and remove the gyro zero-rate bias; keep the ring still. */
  calibrateImu(): void {
    if (!this.tracker) return;
    this.tracker.calibrate();
    this.imuCalibrating = true;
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
        this.tracker?.pushSample(s);
      }
      this.imuRev++;
      if (this.tracker) {
        this.orientationQuat = [...this.tracker.quaternion];
        this.motionIntensity = this.tracker.motion;
        this.imuCalibrating = this.tracker.isCalibrating;
      }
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
    this.orientationQuat = [1, 0, 0, 0];
    this.motionIntensity = 0;
  }

  private handleDisconnect(): void {
    if (this.status === "unsupported") return;
    this.client = null;
    this.status = "disconnected";
    this.deviceName = null;
    this.device = null;
    this.imuRunning = false;
    this.tracker = null;
    this.imuCalibrating = false;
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
