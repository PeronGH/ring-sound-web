<script lang="ts">
  import { Circle, Download, Trash2, X } from "@lucide/svelte";
  import { IDLE_LABEL } from "./gesture/dtw";
  import type { Detection } from "./gesture/recognizer.svelte";
  import { recognizer } from "./gesture/recognizer.svelte";
  import { store } from "./store.svelte";

  let captureChoice = $state("");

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
    recognizer.captureLabel = capturing ? null : captureChoice.trim();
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
      {#if recognizer.templateMode}
        template matching · {recognizer.templateCount} templates
      {:else}
        built-in rules · record templates to use custom gestures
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
    {#if recognizer.lastGesture?.gesture}
      <div class="text-2xl font-bold">{recognizer.lastGesture.gesture}</div>
      <div class="text-xs text-gray-500">
        {summary(recognizer.lastGesture)} ·
        {timeAgo(recognizer.lastGesture.detectedAt)}
      </div>
    {:else}
      <div class="text-sm text-gray-400">No gesture recognized yet.</div>
    {/if}
  </div>

  <div class="grid gap-4 sm:grid-cols-2">
    <!-- Capture tool -->
    <div>
      <h3 class="mb-2 text-sm font-medium text-gray-700">Gesture templates</h3>
      <div class="mb-2 flex items-center gap-2">
        <input
          type="text"
          list="gesture-labels"
          placeholder="gesture name, e.g. circle"
          class="min-w-0 flex-1 rounded border border-gray-300 px-2 py-1 text-sm"
          bind:value={captureChoice}
          disabled={capturing}
        />
        <datalist id="gesture-labels">
          {#each labelCounts as [label] (label)}
            <option value={label}></option>
          {/each}
          <option value={IDLE_LABEL}></option>
        </datalist>
        <button
          class="flex items-center gap-1 rounded px-3 py-1 text-sm font-medium text-white disabled:opacity-40
            {capturing
            ? 'bg-red-500 hover:bg-red-600'
            : 'bg-gray-800 hover:bg-black'}"
          disabled={!capturing && captureChoice.trim() === ""}
          onclick={toggleCapture}
        >
          <Circle size={12} fill={capturing ? "currentColor" : "none"} />
          {capturing ? "Stop" : "Record"}
        </button>
      </div>
      <p class="mb-2 text-xs text-gray-500">
        {#if capturing}
          Recording every detected segment as “{recognizer.captureLabel}”…
          perform the gesture a few times, then Stop.
        {:else}
          Name a gesture, hit Record, perform it 3–5 times. Recorded segments
          become matching templates immediately. Label “{IDLE_LABEL}” records
          negative templates.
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
      {#if recognizer.templateMode}
        <label class="block text-xs text-gray-500">
          Match strictness: d ≤ {recognizer.rejectDistance.toFixed(1)}
          <input
            type="range"
            min="1"
            max="4"
            step="0.1"
            class="w-full"
            bind:value={recognizer.rejectDistance}
          />
        </label>
      {:else}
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
      {/if}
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
            {d.gesture ?? "no match"}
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
