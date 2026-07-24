<script lang="ts">
  import { Circle, Download, Trash2, X } from "@lucide/svelte";
  import { BUILTIN_TEMPLATES } from "./gesture/builtin-templates";
  import { IDLE_LABEL } from "./gesture/dtw";
  import type { Detection } from "./gesture/recognizer.svelte";
  import { CONFIRM_COUNT, recognizer } from "./gesture/recognizer.svelte";
  import { rawRecorder } from "./gesture/raw-recorder.svelte";
  import { GESTURE_COMMANDS } from "./gesture/types";
  import { store } from "./store.svelte";

  const CAPTURE_OPTIONS = [
    ...Object.entries(GESTURE_COMMANDS).map(([value, command]) => ({
      value,
      label: `${value} — ${command}`,
    })),
    { value: IDLE_LABEL, label: `${IDLE_LABEL} — negative samples` },
  ];
  let captureChoice = $state("slide");

  const capturing = $derived(recognizer.captureLabel !== null);
  const labelCounts = $derived.by(() => {
    const counts: Record<string, number> = {};
    for (const c of recognizer.captures) {
      const label = c.label ?? "?";
      counts[label] = (counts[label] ?? 0) + 1;
    }
    return Object.entries(counts);
  });

  function toggleCapture(): void {
    recognizer.captureLabel = capturing ? null : captureChoice;
  }

  function summary(d: Detection): string {
    const f = d.features;
    const net = Math.round(f.netAngle[f.dominantAxis]);
    const base =
      `${f.dominantAxis.toUpperCase()} ${net >= 0 ? "+" : ""}${net}° · ` +
      `${f.peakAccelDev.toFixed(1)}g · ${Math.round(f.durationMs)}ms`;
    return d.nearest
      ? `${base} · ≈${d.nearest.label} d=${d.nearest.distance.toFixed(2)}`
      : base;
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
      {#if recognizer.ready}
        slide = switch · allow = confirm · {recognizer.templateCount} templates
      {:else}
        record slide / allow templates to start
      {/if}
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
    {#if recognizer.pending}
      <div class="text-2xl font-bold text-gray-400">
        {recognizer.pending.gesture} ({recognizer.pending
          .count}/{CONFIRM_COUNT})
      </div>
      <div class="text-xs text-gray-500">repeat the gesture to trigger</div>
    {:else if recognizer.lastGesture?.gesture}
      <div class="text-2xl font-bold">
        {recognizer.lastGesture.gesture} →
        {GESTURE_COMMANDS[recognizer.lastGesture.gesture]}
      </div>
      <div class="text-xs text-gray-500">
        {summary(recognizer.lastGesture)} ·
        {timeAgo(recognizer.lastGesture.detectedAt)}
      </div>
    {:else}
      <div class="text-sm text-gray-400">
        No gesture recognized yet. A command fires when its gesture is
        recognized {CONFIRM_COUNT}× in a row.
      </div>
    {/if}
  </div>

  <div class="grid gap-4 sm:grid-cols-2">
    <!-- Capture tool -->
    <div>
      <h3 class="mb-2 text-sm font-medium text-gray-700">Gesture templates</h3>
      <div class="mb-2 flex items-center gap-2">
        <select
          class="min-w-0 flex-1 rounded border border-gray-300 px-2 py-1 text-sm"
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
          perform the gesture a few times with short pauses, then Stop.
        {:else}
          Pick a gesture, hit Record, perform it 3–5 times (pause between reps).
          Recorded segments become matching templates immediately.
        {/if}
      </p>

      {#if labelCounts.length > 0}
        <ul class="mb-2 flex flex-wrap gap-1">
          {#each labelCounts as [label, count] (label)}
            <li
              class="flex items-center gap-1 rounded-full bg-gray-100 py-0.5 pr-1 pl-2 text-xs text-gray-700"
            >
              {label} × {count}
              <button
                class="rounded-full p-0.5 text-gray-400 hover:bg-gray-200 hover:text-red-600"
                aria-label={`Delete templates for ${label}`}
                onclick={() => {
                  recognizer.removeLabel(label);
                }}
              >
                <X size={12} />
              </button>
            </li>
          {/each}
        </ul>
      {/if}

      <p class="mb-2 text-xs text-gray-400">
        {BUILTIN_TEMPLATES.length} built-in templates are always active; recorded
        ones add on top.
      </p>

      <div class="flex items-center gap-3 text-sm">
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
          <Trash2 size={14} /> Clear all
        </button>
      </div>

      <h3 class="mt-4 mb-2 text-sm font-medium text-gray-700">Raw capture</h3>
      <p class="mb-2 text-xs text-gray-500">
        Logs the full IMU stream unmodified — raw i16 counts, device timestamps,
        and sensor ranges — with no segmentation or trimming.
      </p>
      <div class="mb-2 flex items-center gap-2">
        <button
          class="flex items-center gap-1 rounded px-3 py-1 text-sm font-medium text-white
            {rawRecorder.recording
            ? 'bg-red-500 hover:bg-red-600'
            : 'bg-gray-800 hover:bg-black'}"
          onclick={() => {
            rawRecorder.toggle();
          }}
        >
          <Circle
            size={12}
            fill={rawRecorder.recording ? "currentColor" : "none"}
          />
          {rawRecorder.recording ? "Stop" : "Record raw"}
        </button>
        <span class="text-xs text-gray-500">
          {rawRecorder.sampleCount} samples · {(
            rawRecorder.durationMs / 1000
          ).toFixed(1)}s
        </span>
      </div>
      <div class="flex items-center gap-3 text-sm">
        <button
          class="flex items-center gap-1 text-gray-500 hover:text-gray-800 disabled:opacity-40"
          disabled={rawRecorder.recording || rawRecorder.sampleCount === 0}
          onclick={() => {
            rawRecorder.export();
          }}
        >
          <Download size={14} /> Export raw
        </button>
        <button
          class="flex items-center gap-1 text-gray-500 hover:text-red-600 disabled:opacity-40"
          disabled={rawRecorder.recording || rawRecorder.sampleCount === 0}
          onclick={() => {
            rawRecorder.clear();
          }}
        >
          <Trash2 size={14} /> Clear raw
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
        Match strictness: d ≤ {recognizer.rejectDistance.toFixed(2)}
        <input
          type="range"
          min="1"
          max="2.5"
          step="0.05"
          class="w-full"
          bind:value={recognizer.rejectDistance}
        />
      </label>
      <p class="mt-1 text-xs text-gray-400">
        Auto-calibrated whenever templates change; drag to override.
      </p>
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
          <span class="font-medium {d.fired ? '' : 'text-gray-400'}">
            {#if d.gesture}
              {d.fired
                ? `${d.gesture} → ${GESTURE_COMMANDS[d.gesture]}`
                : `${d.gesture} (pending)`}
            {:else}
              no match
            {/if}
          </span>
          <span class="flex-1 truncate text-gray-500">{summary(d)}</span>
          <span class="shrink-0 text-xs text-gray-400">
            {timeAgo(d.detectedAt)}
          </span>
        </li>
      {/each}
    </ul>
  {/if}
</section>
