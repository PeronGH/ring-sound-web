<script lang="ts">
  import { Download, RefreshCw, Trash2 } from "@lucide/svelte";
  import { store } from "./store.svelte";

  const connected = $derived(store.status === "connected");

  const progress = $derived(
    store.downloadProgress && store.downloadProgress.total > 0
      ? Math.round(
          (store.downloadProgress.received / store.downloadProgress.total) *
            100,
        )
      : null,
  );

  async function clearAll() {
    if (confirm("Delete ALL recordings on the ring? This cannot be undone.")) {
      await store.clearAll();
    }
  }
</script>

<section class="rounded-lg border border-gray-200 p-4">
  <div class="mb-3 flex items-center justify-between">
    <h2 class="font-semibold">
      Recordings
      {#if store.recordingCount !== null}
        <span class="text-gray-400">({store.recordingCount})</span>
      {/if}
    </h2>
    <button
      class="flex items-center gap-1 text-sm text-gray-500 hover:text-gray-800 disabled:opacity-40"
      disabled={!connected || store.busy}
      onclick={() => void store.refreshRecordingCount()}
    >
      <RefreshCw size={14} /> Refresh
    </button>
  </div>

  <div class="flex flex-wrap gap-2">
    <button
      class="rounded bg-blue-600 px-3 py-1.5 text-sm text-white hover:bg-blue-500 disabled:opacity-40"
      disabled={!connected || store.busy || !store.recordingCount}
      onclick={() => void store.download(0)}
    >
      Download #0
    </button>
    <button
      class="rounded border border-gray-300 px-3 py-1.5 text-sm hover:bg-gray-50 disabled:opacity-40"
      disabled={!connected || store.busy}
      onclick={() => void store.receiveNext()}
    >
      Receive next recording
    </button>
    <button
      class="ml-auto flex items-center gap-1 rounded border border-red-300 px-3 py-1.5 text-sm text-red-600 hover:bg-red-50 disabled:opacity-40"
      disabled={!connected || store.busy || !store.recordingCount}
      onclick={() => void clearAll()}
    >
      <Trash2 size={14} /> Clear all
    </button>
  </div>

  {#if progress !== null}
    <div class="mt-3 h-1.5 overflow-hidden rounded bg-gray-100">
      <div
        class="h-full bg-blue-500 transition-all"
        style="width: {progress}%"
      ></div>
    </div>
  {:else if store.busy}
    <p class="mt-3 text-sm text-gray-500">Waiting for the ring…</p>
  {/if}

  {#if store.recordings.length > 0}
    <ul class="mt-4 space-y-1 text-sm">
      {#each store.recordings as rec (rec.savedAt)}
        <li
          class="flex items-center justify-between border-b border-gray-100 py-1"
        >
          <span>#{rec.fileIndex} · {(rec.size / 1024).toFixed(1)} KB</span>
          <a
            class="flex items-center gap-1 text-blue-600 hover:underline"
            href={rec.url}
            download={rec.fileName}
          >
            <Download size={14} />
            {rec.fileName}
          </a>
        </li>
      {/each}
    </ul>
    <p class="mt-2 text-xs text-gray-400">
      Raw length-prefixed Speex (.bin). Decoding to WAV is not yet supported
      in-browser.
    </p>
  {/if}
</section>
