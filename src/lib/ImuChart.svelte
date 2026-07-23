<script lang="ts">
  import { onMount } from "svelte";
  import uPlot from "uplot";
  import "uplot/dist/uPlot.min.css";
  import { store } from "./store.svelte";

  // Categorical slots 1–3 (validated, dataviz palette): X, Y, Z.
  const PALETTE = {
    light: ["#2a78d6", "#008300", "#e87ba4"],
    dark: ["#3987e5", "#008300", "#d55181"],
  };
  const INK = { light: "#52514e", dark: "#c3c2b7" };
  const GRID = { light: "#00000014", dark: "#ffffff14" };

  let accelEl: HTMLDivElement;
  let gyroEl: HTMLDivElement;
  let accel: uPlot | undefined;
  let gyro: uPlot | undefined;

  const media =
    typeof matchMedia === "function"
      ? matchMedia("(prefers-color-scheme: dark)")
      : null;

  function options(title: string, width: number): uPlot.Options {
    const dark = media?.matches ?? false;
    const colors = dark ? PALETTE.dark : PALETTE.light;
    const ink = dark ? INK.dark : INK.light;
    const grid = dark ? GRID.dark : GRID.light;
    const axis = {
      stroke: ink,
      grid: { stroke: grid, width: 1 },
      ticks: { stroke: grid },
    };
    return {
      title,
      width,
      height: 200,
      scales: { x: { time: false } },
      legend: { show: true },
      cursor: { points: { size: 6 } },
      series: [
        { label: "t" },
        { label: "X", stroke: colors[0], width: 2, points: { show: false } },
        { label: "Y", stroke: colors[1], width: 2, points: { show: false } },
        { label: "Z", stroke: colors[2], width: 2, points: { show: false } },
      ],
      axes: [axis, axis],
    };
  }

  function data(prefix: "a" | "g"): uPlot.AlignedData {
    const d = store.imu;
    return prefix === "a" ? [d.t, d.ax, d.ay, d.az] : [d.t, d.gx, d.gy, d.gz];
  }

  function build(width: number) {
    accel?.destroy();
    gyro?.destroy();
    accel = new uPlot(options("Accelerometer", width), data("a"), accelEl);
    gyro = new uPlot(options("Gyroscope", width), data("g"), gyroEl);
  }

  onMount(() => {
    build(accelEl.clientWidth);

    const resize = new ResizeObserver(() => {
      const width = accelEl.clientWidth;
      accel?.setSize({ width, height: 200 });
      gyro?.setSize({ width, height: 200 });
    });
    resize.observe(accelEl);

    const onTheme = () => {
      build(accelEl.clientWidth);
    };
    media?.addEventListener("change", onTheme);

    return () => {
      resize.disconnect();
      media?.removeEventListener("change", onTheme);
      accel?.destroy();
      gyro?.destroy();
    };
  });

  // Re-feed both charts whenever a new IMU batch arrives (reading imuRev
  // registers the effect's dependency on it).
  $effect(() => {
    if (store.imuRev < 0) return;
    accel?.setData(data("a"));
    gyro?.setData(data("g"));
  });
</script>

<section class="rounded-lg border border-gray-200 p-4">
  <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
    <h2 class="font-semibold">Live IMU</h2>
    <div class="flex items-center gap-1.5 text-sm text-gray-500">
      {#if store.imuMode === "gesture"}
        <span class="h-2 w-2 rounded-full bg-emerald-500"></span>
        Gesture mode · {store.sampleRateHz} Hz
      {:else if store.imuMode === "recording"}
        <span class="h-2 w-2 rounded-full bg-amber-500"></span>
        Recording mode
      {:else if store.status === "connected"}
        <span class="text-gray-400">Detecting mode…</span>
      {/if}
    </div>
  </div>

  {#if !store.imuRunning}
    <p class="mb-3 text-sm text-gray-500">
      {#if store.imuMode === "recording"}
        The ring is in recording mode. Single-click it to switch to gesture mode
        — live IMU starts automatically.
      {:else if store.status === "connected"}
        Waiting for IMU data…
      {:else}
        Connect the ring to stream live IMU.
      {/if}
    </p>
  {/if}

  <div class="space-y-4">
    <div bind:this={accelEl}></div>
    <div bind:this={gyroEl}></div>
  </div>
</section>
