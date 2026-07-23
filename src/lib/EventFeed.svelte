<script lang="ts">
  import { store } from "./store.svelte";

  function timeAgo(ms: number): string {
    const secs = Math.round((Date.now() - ms) / 1000);
    if (secs < 1) return "now";
    if (secs < 60) return `${secs}s ago`;
    return `${Math.round(secs / 60)}m ago`;
  }
</script>

<section class="rounded-lg border border-gray-200 p-4">
  <h2 class="mb-3 font-semibold">Events</h2>

  {#if store.events.length === 0}
    <p class="text-sm text-gray-400">
      Gesture, tap, and key events appear here while connected.
    </p>
  {:else}
    <ul class="max-h-72 space-y-1 overflow-y-auto text-sm">
      {#each store.events as event (event.id)}
        <li
          class="flex items-baseline justify-between gap-3 border-b border-gray-100 py-1"
        >
          <span class="font-medium">{event.kind}</span>
          <span class="flex-1 truncate text-gray-500">{event.detail}</span>
          <span class="shrink-0 text-xs text-gray-400"
            >{timeAgo(event.receivedAt)}</span
          >
        </li>
      {/each}
    </ul>
  {/if}
</section>
