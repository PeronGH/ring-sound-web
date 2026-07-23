<script lang="ts">
  import { store } from "./store.svelte";

  const STATUS_LABEL = {
    unsupported: "Unsupported",
    disconnected: "Disconnected",
    connecting: "Connecting…",
    connected: "Connected",
  } as const;

  const STATUS_DOT = {
    unsupported: "bg-gray-400",
    disconnected: "bg-gray-400",
    connecting: "bg-amber-500",
    connected: "bg-emerald-500",
  } as const;
</script>

<header
  class="flex flex-wrap items-center justify-between gap-3 border-b border-gray-200 pb-4"
>
  <div>
    <h1 class="text-2xl font-bold tracking-tight">Ring Sound Dashboard</h1>
    {#if store.deviceName}
      <p class="text-sm text-gray-500">{store.deviceName}</p>
    {/if}
  </div>

  <div class="flex items-center gap-3">
    <span class="flex items-center gap-2 text-sm text-gray-600">
      <span class="h-2.5 w-2.5 rounded-full {STATUS_DOT[store.status]}"></span>
      {STATUS_LABEL[store.status]}
    </span>

    {#if store.status === "connected"}
      <button
        class="rounded bg-gray-800 px-4 py-1.5 text-sm text-white hover:bg-gray-700"
        onclick={() => void store.disconnect()}>Disconnect</button
      >
    {:else}
      <button
        class="rounded bg-blue-600 px-4 py-1.5 text-sm text-white hover:bg-blue-500 disabled:opacity-40"
        disabled={!store.canConnect}
        onclick={() => void store.connect()}>Connect</button
      >
    {/if}
  </div>
</header>

{#if store.error}
  <div
    class="rounded border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700"
  >
    {store.error}
  </div>
{/if}
