<script lang="ts">
  import { Circle, Download, Trash2 } from "@lucide/svelte";
  import type { GestureFeatures } from "./gesture/features";
  import { recognizer } from "./gesture/recognizer.svelte";
  import { GESTURE_LABELS } from "./gesture/types";
  import { store } from "./store.svelte";

  const CAPTURE_OPTIONS = [
    ...Object.entries(GESTURE_LABELS).map(([value, label]) => ({
      value,
      label,
    })),
    { value: "idle", label: "Idle / other" },
  ];
  let captureChoice = $state("rotate_front");

  const capturing = $derived(recognizer.captureLabel !== null);
  const captureMatches = $derived(
    recognizer.captures.filter(
      (c) => (c.gesture ?? "idle") === (c.label ?? "idle"),
    ).length,
  );

  function toggleCapture(): void {
    recognizer.captureLabel = capturing ? null : captureChoice;
  }

  function summary(f: GestureFeatures): string {
    const net = Math.round(f.netAngle[f.dominantAxis]);
    return (
      `${f.dominantAxis.toUpperCase()} ${net >= 0 ? "+" : ""}${net}° · ` +
      `rev ${f.reversals} · ${f.peakAccelDev.toFixed(1)}g · ` +
      `${Math.round(f.durationMs)}ms`
    );
  }

  function timeAgo(ms: number): string {
    const secs = Math.round((Date.now() - ms) / 1000);
    if (secs < 1) return "now";
    if (secs < 60) return `${secs}s ago`;
    return `${Math.round(secs / 60)}m ago`;
  }
</script>

<section class="rounded-lg border border-gray-200 p-4">
  <div class="mb-3 flex items-center justify-between">
    <h2 class="font-semibold">Web Gestures</h2>
    <span class="text-xs text-gray-400">
      rule-based · rotate front/back · wave · punch
    </span>
  </div>

  {#if store.imuMode !== "gesture"}
    <p class="mb-3 text-sm text-amber-600">
      Needs live IMU: single-click the ring to enter gesture mode.
    </p>
  {/if}

  <!-- Live energy -->
  <div class="mb-3">
    <div class="mb-1 flex justify-between text-xs text-gray-500">
      <span>Motion energy</span>
      <span>{recognizer.segmentActive ? "capturing segment…" : "idle"}</span>
    </div>
    <div class="relative h-2 overflow-hidden rounded bg-gray-100">
      <div
        class="h-full transition-[width] duration-100 {recognizer.segmentActive
          ? 'bg-emerald-500'
          : 'bg-gray-400'}"
        style="width: {(Math.min(recognizer.energy, 1.5) / 1.5) * 100}%"
      ></div>
      <!-- trigger threshold marker at energy = 1.0 -->
      <div
        class="absolute inset-y-0 border-l border-red-400"
        style="left: 66.7%"
      ></div>
    </div>
  </div>

  <!-- Last recognized gesture -->
  <div class="mb-3 rounded bg-gray-50 p-3 text-center">
    {#if recognizer.lastGesture?.gesture}
      <div class="text-2xl font-bold">
        {GESTURE_LABELS[recognizer.lastGesture.gesture]}
      </div>
      <div class="text-xs text-gray-500">
        {summary(recognizer.lastGesture.features)} ·
        {timeAgo(recognizer.lastGesture.detectedAt)}
      </div>
    {:else}
      <div class="text-sm text-gray-400">No gesture recognized yet.</div>
    {/if}
  </div>

  <div class="grid gap-4 sm:grid-cols-2">
    <!-- Capture tool -->
    <div>
      <h3 class="mb-2 text-sm font-medium text-gray-700">Capture tool</h3>
      <div class="mb-2 flex items-center gap-2">
        <select
          class="flex-1 rounded border border-gray-300 px-2 py-1 text-sm"
          bind:value={captureChoice}
          disabled={capturing}
        >
          {#each CAPTURE_OPTIONS as opt (opt.value)}
            <option value={opt.value}>{opt.label}</option>
          {/each}
        </select>
        <button
          class="flex items-center gap-1 rounded px-3 py-1 text-sm font-medium text-white
            {capturing
            ? 'bg-red-500 hover:bg-red-600'
            : 'bg-gray-800 hover:bg-black'}"
          onclick={toggleCapture}
        >
          <Circle size={12} fill={capturing ? "currentColor" : "none"} />
          {capturing ? "Stop" : "Record"}
        </button>
      </div>
      <p class="mb-2 text-xs text-gray-500">
        {#if capturing}
          Recording every detected segment as “{recognizer.captureLabel}”…
        {:else}
          Pick a label, hit Record, then perform the gesture repeatedly.
        {/if}
      </p>
      <div class="flex items-center gap-3 text-sm">
        <span class="text-gray-600">
          {recognizer.captures.length} captured
          {#if recognizer.captures.length > 0}
            · {captureMatches} match
          {/if}
        </span>
        <button
          class="flex items-center gap-1 text-gray-500 hover:text-gray-800 disabled:opacity-40"
          disabled={recognizer.captures.length === 0}
          onclick={() => {
            recognizer.exportCaptures();
          }}
        >
          <Download size={14} /> Export
        </button>
        <button
          class="flex items-center gap-1 text-gray-500 hover:text-red-600 disabled:opacity-40"
          disabled={recognizer.captures.length === 0}
          onclick={() => {
            recognizer.clearCaptures();
          }}
        >
          <Trash2 size={14} /> Clear
        </button>
      </div>
    </div>

    <!-- Tuning -->
    <div>
      <h3 class="mb-2 text-sm font-medium text-gray-700">Tuning</h3>
      <label class="mb-2 block text-xs text-gray-500">
        Trigger threshold: {recognizer.gyroStartDps} dps
        <input
          type="range"
          min="30"
          max="200"
          step="5"
          class="w-full"
          bind:value={recognizer.gyroStartDps}
        />
      </label>
      <label class="block text-xs text-gray-500">
        Min rotation: {recognizer.minNetAngleDeg}°
        <input
          type="range"
          min="45"
          max="180"
          step="5"
          class="w-full"
          bind:value={recognizer.minNetAngleDeg}
        />
      </label>
    </div>
  </div>

  <!-- Segment history -->
  {#if recognizer.detections.length > 0}
    <h3 class="mt-4 mb-1 text-sm font-medium text-gray-700">Segments</h3>
    <ul class="max-h-48 space-y-1 overflow-y-auto text-sm">
      {#each recognizer.detections as d (d.id)}
        <li
          class="flex items-baseline justify-between gap-3 border-b border-gray-100 py-1"
        >
          <span class="font-medium {d.gesture ? '' : 'text-gray-400'}">
            {d.gesture ? GESTURE_LABELS[d.gesture] : "unknown"}
          </span>
          <span class="flex-1 truncate text-gray-500"
            >{summary(d.features)}</span
          >
          <span class="shrink-0 text-xs text-gray-400">
            {timeAgo(d.detectedAt)}
          </span>
        </li>
      {/each}
    </ul>
  {/if}
</section>
