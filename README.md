# ring-sound-web

A browser dashboard for the Ring Sound voice ring, talking to it directly over
**Web Bluetooth** — no backend. A pure-frontend [Svelte 5](https://svelte.dev)
SPA bundled by [Bun](https://bun.com) and styled with
[Tailwind CSS v4](https://tailwindcss.com). It ports the device protocol from the
Python `ring_sound.py` SDK (protocol v4, Nordic UART Service) to TypeScript.

Discover and connect to the ring, then view device info and battery, stream live
IMU (accelerometer/gyroscope) charts, watch gesture/tap/key events, and download
recordings as raw `.bin`. A browser-side recognizer detects two custom gestures
from the live IMU stream in real time — **slide** (switch) and **allow**
(confirm) — via DTW template matching, no training step. A pre-recorded
template set is baked into `src/lib/gesture/builtin-templates.ts`, so
recognition works out of the box; the capture tool can record additional
templates (persisted in localStorage, exportable as JSON). The reject
threshold auto-calibrates from the template library, and as a debounce against
false triggers a command fires only when its gesture is recognized twice in a
row within 3 s.

To re-bake the built-in templates from a capture export (datasets live in
`records/`):

```sh
bun scripts/bake-templates.ts records/<export>.json && bun run format
```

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
- `src/lib/gesture/` — browser-side gesture recognition: energy-based segment
  detector, DTW template matcher, feature extraction (all unit-tested), and
  the live recognizer with capture tool and recognize-twice debounce.
- `src/lib/store.svelte.ts` — runes store bridging the client to the UI.
- `src/lib/*.svelte` — dashboard panels; `src/App.svelte` composes them.
- `index.html` / `src/main.ts` / `src/app.css` — entry, mount, Tailwind.

Charts use [uPlot](https://github.com/leeoniya/uPlot); icons via
[`@lucide/svelte`](https://lucide.dev).

## License

[Apache-2.0](LICENSE) © 2026 PeronGH
