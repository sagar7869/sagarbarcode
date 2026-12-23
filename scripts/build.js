const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const root = process.cwd();
const out = path.join(root, "www");
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
fs.mkdirSync(path.join(out, "vendor"), { recursive: true });

for (const file of ["index.html", "style.css", "app.js", "manifest.json", "sw.js"]) {
  fs.copyFileSync(path.join(root, file), path.join(out, file));
}

fs.copyFileSync(
  require.resolve("xlsx/dist/xlsx.full.min.js"),
  path.join(out, "vendor", "xlsx.full.min.js")
);

const readerEntry = require.resolve("zxing-wasm/reader");
const wasmPath = path.resolve(path.dirname(readerEntry), "../../reader/zxing_reader.wasm");
if (!fs.existsSync(wasmPath)) {
  throw new Error("ZXing offline WebAssembly file not found: " + wasmPath);
}
fs.copyFileSync(wasmPath, path.join(out, "zxing_reader.wasm"));

execFileSync(
  process.execPath,
  [
    require.resolve("esbuild/bin/esbuild"),
    path.join(root, "scripts", "scanner-polyfill.js"),
    "--bundle",
    "--platform=browser",
    "--format=iife",
    "--target=es2020",
    "--outfile=" + path.join(out, "scanner-polyfill.js")
  ],
  { stdio: "inherit" }
);

console.log("Offline web assets prepared in ./www");
