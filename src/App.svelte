<script lang="ts">
  import { SiGithub } from "@icons-pack/svelte-simple-icons";
  import DeviceInfoPanel from "./lib/DeviceInfoPanel.svelte";
  import EventFeed from "./lib/EventFeed.svelte";
  import GesturePanel from "./lib/GesturePanel.svelte";
  import ImuChart from "./lib/ImuChart.svelte";
  import RecordingsPanel from "./lib/RecordingsPanel.svelte";
  import TopBar from "./lib/TopBar.svelte";

  const REPO_URL = "https://github.com/PeronGH/ring-sound-web";
</script>

<main class="mx-auto max-w-5xl space-y-4 px-4 py-8">
  <TopBar />

  <div class="grid gap-4 lg:grid-cols-2">
    <DeviceInfoPanel />
    <EventFeed />
    <div class="lg:col-span-2">
      <GesturePanel />
    </div>
    <div class="lg:col-span-2">
      <ImuChart />
    </div>
    <div class="lg:col-span-2">
      <RecordingsPanel />
    </div>
  </div>

  <footer class="flex justify-center pt-4 text-gray-400">
    <a
      href={REPO_URL}
      target="_blank"
      rel="noreferrer"
      aria-label="View source on GitHub"
      class="transition-colors hover:text-black"
    >
      <SiGithub size={20} />
    </a>
  </footer>
</main>
