const fs = require("fs");
const path = require("path");
const root = process.cwd();
const androidDir = path.join(root, "android");
const manifestPath = path.join(androidDir, "app", "src", "main", "AndroidManifest.xml");
let manifest = fs.readFileSync(manifestPath, "utf8");
if (!manifest.includes('android.permission.POST_NOTIFICATIONS')) {
  manifest = manifest.replace(/<manifest([^>]*)>/,
    '<manifest$1>\\n    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />');
}
if (!manifest.includes('android.permission.CAMERA')) {
  manifest = manifest.replace(/<manifest([^>]*)>/,
    '<manifest$1>\n    <uses-permission android:name="android.permission.CAMERA" />\n    <uses-feature android:name="android.hardware.camera" android:required="false" />');
}
fs.writeFileSync(manifestPath, manifest);

const gradlePath = path.join(androidDir, "app", "build.gradle");
let gradle = fs.readFileSync(gradlePath, "utf8");
if (!gradle.includes("com.google.mlkit:barcode-scanning")) {
  gradle = gradle.replace(/dependencies\s*\{/, match => match +
    '\n    implementation "androidx.camera:camera-camera2:1.4.2"\n    implementation "androidx.camera:camera-lifecycle:1.4.2"\n    implementation "androidx.camera:camera-view:1.4.2"\n    implementation "com.google.mlkit:barcode-scanning:17.3.0"');
}
fs.writeFileSync(gradlePath, gradle);

const javaDir = path.join(androidDir, "app", "src", "main", "java", "com", "sagar", "sagarbarcode");
fs.mkdirSync(javaDir, { recursive: true });
fs.copyFileSync(path.join(root, "native", "NativeScannerPlugin.java"), path.join(javaDir, "NativeScannerPlugin.java"));
fs.copyFileSync(path.join(root, "native", "CsvFilePlugin.java"), path.join(javaDir, "CsvFilePlugin.java"));
const activityPath = path.join(javaDir, "MainActivity.java");
if (!fs.existsSync(activityPath)) throw new Error("Generated MainActivity.java not found");
let activity = fs.readFileSync(activityPath, "utf8");
if (!activity.includes("NativeScannerPlugin")) {
  activity = activity.replace(/(package\s+com\.sagar\.sagarbarcode;)/, '$1\n\nimport com.sagar.sagarbarcode.NativeScannerPlugin;');
  activity = activity.replace(/(public class MainActivity extends BridgeActivity\s*\{)/,
    '$1\n    @Override\n    public void onCreate(android.os.Bundle savedInstanceState) {\n        registerPlugin(NativeScannerPlugin.class);\n        super.onCreate(savedInstanceState);\n        getOnBackPressedDispatcher().addCallback(this, new androidx.activity.OnBackPressedCallback(true) {\n            @Override\n            public void handleOnBackPressed() {\n                android.webkit.WebView webView = getBridge().getWebView();\n                if (NativeScannerPlugin.isScannerActiveForBack()) {\n                    NativeScannerPlugin.stopForBack();\n                    // Return to the SagarBarcode app screen; do not close the Android task.\n                    if (webView != null) {\n                        webView.post(() -> webView.evaluateJavascript(\n                            "document.dispatchEvent(new Event(\'nativeScannerBack\'))", null));\n                    }\n                } else if (webView != null && webView.canGoBack()) {\n                    webView.goBack();\n                } else {\n                    finish();\n                }\n            }\n        });\n    }');
}

if (!activity.includes("CsvFilePlugin")) {
  activity = activity.replace(/(package\s+com\.sagar\.sagarbarcode;)/, '$1\n\nimport com.sagar.sagarbarcode.CsvFilePlugin;');
  activity = activity.replace(/registerPlugin\(NativeScannerPlugin\.class\);/, 'registerPlugin(NativeScannerPlugin.class);\n        registerPlugin(CsvFilePlugin.class);');
}
fs.writeFileSync(activityPath, activity);
console.log("Native CameraX + ML Kit scanner configured.");
