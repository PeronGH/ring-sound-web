/* eslint-disable @typescript-eslint/no-unnecessary-condition --
   Runtime feature detection of browser APIs the type system assumes are always
   present. These guards matter on Firefox/Safari where `navigator.bluetooth`
   does not exist. */

/** Web Bluetooth needs a secure context and a Chromium-based browser. */
export function isWebBluetoothSupported(): boolean {
  return (
    typeof navigator !== "undefined" &&
    "bluetooth" in navigator &&
    typeof navigator.bluetooth?.requestDevice === "function" &&
    (typeof isSecureContext !== "boolean" || isSecureContext)
  );
}

export function unsupportedReason(): string | null {
  if (typeof navigator === "undefined")
    return "This page must run in a browser.";
  if (typeof isSecureContext === "boolean" && !isSecureContext) {
    return "Web Bluetooth requires a secure context (HTTPS or localhost).";
  }
  if (
    !("bluetooth" in navigator) ||
    typeof navigator.bluetooth?.requestDevice !== "function"
  ) {
    return "Web Bluetooth is unavailable. Use Chrome or Edge on desktop or Android (Firefox and Safari/iOS are unsupported).";
  }
  return null;
}
