<script lang="ts">
  import { onMount } from "svelte";
  import {
    AmbientLight,
    BoxGeometry,
    DirectionalLight,
    GridHelper,
    Group,
    Mesh,
    MeshStandardMaterial,
    PerspectiveCamera,
    Quaternion,
    Scene,
    TorusGeometry,
    WebGLRenderer,
  } from "three";
  import { store } from "./store.svelte";

  let canvasEl: HTMLCanvasElement;

  onMount(() => {
    const scene = new Scene();
    const camera = new PerspectiveCamera(45, 1, 0.1, 100);
    camera.position.set(3.2, 2.4, 4);
    camera.lookAt(0, 0, 0);

    scene.add(new AmbientLight(0xffffff, 0.65));
    const dir = new DirectionalLight(0xffffff, 1.3);
    dir.position.set(4, 6, 5);
    scene.add(dir);
    scene.add(new GridHelper(8, 8, 0xc9c9c9, 0xe6e6e6).translateY(-1.4));

    // Procedural ring: a band in the XZ plane plus a raised button marker so the
    // model's attitude (which way is "up"/"front") is legible as it rotates.
    const ring = new Group();
    const bandGeo = new TorusGeometry(1, 0.34, 28, 72);
    const bandMat = new MeshStandardMaterial({
      color: 0x2a78d6,
      metalness: 0.45,
      roughness: 0.35,
      emissive: 0x3987e5,
      emissiveIntensity: 0,
    });
    const band = new Mesh(bandGeo, bandMat);
    band.rotation.x = Math.PI / 2;
    ring.add(band);

    const markerGeo = new BoxGeometry(0.5, 0.34, 0.62);
    const markerMat = new MeshStandardMaterial({
      color: 0xe87ba4,
      metalness: 0.3,
      roughness: 0.45,
    });
    const marker = new Mesh(markerGeo, markerMat);
    marker.position.y = 1.18;
    ring.add(marker);
    scene.add(ring);

    const renderer = new WebGLRenderer({
      canvas: canvasEl,
      antialias: true,
      alpha: true,
    });
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));

    const resize = () => {
      const { clientWidth: w, clientHeight: h } = canvasEl;
      if (w === 0 || h === 0) return;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(canvasEl);
    resize();

    const target = new Quaternion();
    let raf = 0;
    const render = () => {
      const [w, x, y, z] = store.orientationQuat;
      target.set(x, y, z, w); // three.js quaternion order is (x, y, z, w)
      ring.quaternion.slerp(target, 0.35);
      bandMat.emissiveIntensity = Math.min(1, store.motionIntensity);
      renderer.render(scene, camera);
      raf = requestAnimationFrame(render);
    };
    render();

    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      renderer.dispose();
      bandGeo.dispose();
      bandMat.dispose();
      markerGeo.dispose();
      markerMat.dispose();
    };
  });
</script>

<section class="rounded-lg border border-gray-200 p-4">
  <div class="mb-3 flex items-center justify-between gap-2">
    <h2 class="font-semibold">3D Orientation</h2>
    {#if store.imuRunning}
      <div class="flex items-center gap-3 text-sm">
        <span class="flex items-center gap-1.5 text-gray-500">
          <span class="h-2 w-2 rounded-full bg-emerald-500"></span> live
        </span>
        <button
          class="rounded border border-gray-300 px-3 py-1 hover:bg-gray-50 disabled:opacity-40"
          disabled={store.imuCalibrating}
          onclick={() => {
            store.calibrateImu();
          }}
        >
          {store.imuCalibrating ? "Calibrating…" : "Calibrate"}
        </button>
      </div>
    {/if}
  </div>

  <div class="relative h-72 overflow-hidden rounded bg-gray-50">
    <canvas bind:this={canvasEl} class="h-full w-full"></canvas>
    {#if !store.imuRunning}
      <div
        class="absolute inset-0 flex items-center justify-center px-6 text-center text-sm text-gray-500"
      >
        Single-click the ring to enter gesture mode, then press Start IMU to see
        it move.
      </div>
    {:else if store.imuCalibrating}
      <div
        class="absolute inset-x-0 top-2 mx-auto w-fit rounded bg-gray-900/80 px-3 py-1 text-xs text-white"
      >
        Calibrating — hold the ring still
      </div>
    {/if}
  </div>

  <p class="mt-2 text-xs text-gray-400">
    Shows orientation (pitch/roll/yaw) from the IMU, not absolute position. The
    gyroscope has a zero-rate bias — press Calibrate while holding the ring
    still to remove the drift. Yaw still drifts slowly (no magnetometer).
  </p>
</section>
