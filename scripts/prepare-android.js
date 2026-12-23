const fs = require("fs");
const path = require("path");

const manifestPath = path.join(process.cwd(), "android", "app", "src", "main", "AndroidManifest.xml");
let manifest = fs.readFileSync(manifestPath, "utf8");

if (!manifest.includes('android.permission.CAMERA')) {
  manifest = manifest.replace(
    /<manifest([^>]*)>/,
    '<manifest$1>\n    <uses-permission android:name="android.permission.CAMERA" />\n    <uses-feature android:name="android.hardware.camera" android:required="false" />'
  );
}
fs.writeFileSync(manifestPath, manifest);
console.log("Android camera permission configured.");
