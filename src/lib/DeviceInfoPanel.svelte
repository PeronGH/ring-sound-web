<script lang="ts">
  import { BatteryCharging, RefreshCw } from "@lucide/svelte";
  import { store } from "./store.svelte";

  function formatBytes(n: number): string {
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / 1024 / 1024).toFixed(1)} MB`;
  }

  const info = $derived(store.device);
  const usedPct = $derived(
    info && info.audioStorageTotal > 0
      ? Math.round(
          ((info.audioStorageTotal - info.audioStorageAvailable) /
            info.audioStorageTotal) *
            100,
        )
      : 0,
  );
</script>

<section class="rounded-lg border border-gray-200 p-4">
  <div class="mb-3 flex items-center justify-between">
    <h2 class="font-semibold">Device</h2>
    <button
      class="flex items-center gap-1 text-sm text-gray-500 hover:text-gray-800 disabled:opacity-40"
      disabled={store.status !== "connected"}
      onclick={() => void store.refreshInfo()}
    >
      <RefreshCw size={14} /> Refresh
    </button>
  </div>

  {#if info}
    <dl class="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
      <dt class="text-gray-500">Battery</dt>
      <dd class="flex items-center gap-1 font-medium">
        {info.batteryPercent}%
        {#if info.batteryCharging}
          <BatteryCharging size={14} class="text-emerald-600" />
        {/if}
      </dd>

      <dt class="text-gray-500">Storage</dt>
      <dd class="font-medium">
        {usedPct}% used · {formatBytes(info.audioStorageAvailable)} free
      </dd>

      <dt class="text-gray-500">Firmware</dt>
      <dd class="font-medium">{info.firmwareVersion}</dd>

      <dt class="text-gray-500">Model</dt>
      <dd class="font-medium">{info.model}</dd>

      <dt class="text-gray-500">Serial</dt>
      <dd class="truncate font-medium" title={info.sn}>{info.sn}</dd>

      <dt class="text-gray-500">CPU ID</dt>
      <dd class="truncate font-medium" title={info.cpuid}>{info.cpuid}</dd>
    </dl>
  {:else}
    <p class="text-sm text-gray-400">Connect to read device information.</p>
  {/if}
</section>
