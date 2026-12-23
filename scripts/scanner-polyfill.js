import { BarcodeDetector, prepareZXingModule } from "barcode-detector/ponyfill";

// Keep the matching ZXing WebAssembly file inside the APK so scanning works offline.
const localWasmUrl = new URL("./zxing_reader.wasm", window.location.href).href;
prepareZXingModule({
  overrides: {
    locateFile: (path, prefix) => path.endsWith(".wasm") ? localWasmUrl : prefix + path
  }
});

// Preserve native BarcodeDetector when available; otherwise use the bundled offline polyfill.
globalThis.BarcodeDetector ??= BarcodeDetector;
