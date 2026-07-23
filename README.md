# ring-sound-web

A browser dashboard for the Ring Sound voice ring, talking to it directly over
**Web Bluetooth** — no backend. A pure-frontend [Svelte 5](https://svelte.dev)
SPA bundled by [Bun](https://bun.com) and styled with
[Tailwind CSS v4](https://tailwindcss.com). It ports the device protocol from the
Python `ring_sound.py` SDK (protocol v4, Nordic UART Service) to TypeScript.

Discover and connect to the ring, then view device info and battery, stream live
IMU (accelerometer/gyroscope) charts, see a 3D ring model rotate in real time to
match the device's orientation, watch gesture/tap/key events, and download
recordings as raw `.bin`.

> **Requirements:** Web Bluetooth is Chromium-only (Chrome/Edge on desktop or
> Android — no Firefox, no Safari/iOS) and needs a secure context (HTTPS or
> `localhost`). Connecting must be triggered by a click. Recordings download as
> raw length-prefixed Speex (`.bin`); in-browser decoding to WAV is not yet
> implemented.

## Usage

```sh
bun install       # install dependencies
bun run dev       # dev server with HMR at http://localhost:3000
bun run build     # bundle to ./dist
bun run typecheck # svelte-check (.ts + .svelte)
bun run lint      # ESLint + Prettier check
bun run test      # bun test (protocol unit tests)
```

Then open the dev server in Chrome/Edge and click **Connect**.

## Layout

- `src/lib/ring/` — the device library, layered:
  - `protocol/` — pure protocol: constants, CRC16, binary reader/writer, packet
    framing, the `PacketStream` reassembler, and body parsers (unit-tested).
  - `transport/nus.ts` — Web Bluetooth Nordic UART Service transport.
  - `client.ts` — request/response matching and event dispatch.
  - `api.ts` / `audio.ts` — high-level calls (system info, IMU, events, downloads).
  - `orientation.ts` — `OrientationTracker`: Madgwick sensor fusion (`ahrs`) →
    orientation quaternion + motion intensity (orientation only; IMU can't give
    absolute position).
- `src/lib/store.svelte.ts` — runes store bridging the client to the UI.
- `src/lib/*.svelte` — dashboard panels; `src/App.svelte` composes them.
  `RingModel3D.svelte` renders the live 3D ring with three.js.
- `index.html` / `src/main.ts` / `src/app.css` — entry, mount, Tailwind.

Charts use [uPlot](https://github.com/leeoniya/uPlot), the 3D view uses
[three.js](https://threejs.org) with [`ahrs`](https://github.com/psiphi75/ahrs)
for fusion; icons via [`@lucide/svelte`](https://lucide.dev).
