<script lang="ts">
  import DeviceInfoPanel from "./lib/DeviceInfoPanel.svelte";
  import EventFeed from "./lib/EventFeed.svelte";
  import ImuChart from "./lib/ImuChart.svelte";
  import RecordingsPanel from "./lib/RecordingsPanel.svelte";
  import RingModel3D from "./lib/RingModel3D.svelte";
  import TopBar from "./lib/TopBar.svelte";
</script>

<main class="mx-auto max-w-5xl space-y-4 px-4 py-8">
  <TopBar />

  <div class="grid gap-4 lg:grid-cols-2">
    <DeviceInfoPanel />
    <EventFeed />
    <div class="lg:col-span-2">
      <RingModel3D />
    </div>
    <div class="lg:col-span-2">
      <ImuChart />
    </div>
    <div class="lg:col-span-2">
      <RecordingsPanel />
    </div>
  </div>
</main>
