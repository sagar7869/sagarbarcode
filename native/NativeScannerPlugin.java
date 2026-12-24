package com.sagar.sagarbarcode;

import android.Manifest;
import android.graphics.Color;
import android.util.Size;
import android.view.View;
import android.view.ViewGroup;
import androidx.camera.core.Camera;
import androidx.camera.core.CameraSelector;
import androidx.camera.core.ImageAnalysis;
import androidx.camera.core.ImageProxy;
import androidx.camera.core.Preview;
import androidx.camera.core.resolutionselector.ResolutionSelector;
import androidx.camera.core.resolutionselector.ResolutionStrategy;
import androidx.camera.lifecycle.ProcessCameraProvider;
import androidx.camera.view.PreviewView;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.PermissionState;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.google.common.util.concurrent.ListenableFuture;
import com.google.mlkit.vision.barcode.BarcodeScanner;
import com.google.mlkit.vision.barcode.BarcodeScannerOptions;
import com.google.mlkit.vision.barcode.BarcodeScanning;
import com.google.mlkit.vision.barcode.common.Barcode;
import com.google.mlkit.vision.common.InputImage;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(name = "NativeScanner", permissions = {@Permission(alias = "camera", strings = {Manifest.permission.CAMERA})})
public class NativeScannerPlugin extends Plugin {
    private static volatile boolean scannerActiveForBack = false;
    private static volatile NativeScannerPlugin activePlugin;

    public static boolean isScannerActiveForBack() {
        return scannerActiveForBack;
    }

    public static void stopForBack() {
        NativeScannerPlugin plugin = activePlugin;
        if (plugin != null) plugin.stopCameraForBack();
    }

    private void stopCameraForBack() {
        active = false;
        scannerActiveForBack = false;
        getActivity().runOnUiThread(() -> {
            try {
                if (provider != null) provider.unbindAll();
                if (scanner != null) { scanner.close(); scanner = null; }
                detachPreview();
            } catch (Exception e) {
                android.util.Log.e("NativeScanner", "Back button camera stop failed", e);
            }
        });
    }

    private ProcessCameraProvider provider;
    private Camera camera;
    private PreviewView previewView;
    private ViewGroup webParent;
    private View webView;
    private int oldBackground = Color.WHITE;
    private BarcodeScanner scanner;
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private volatile boolean active = false;
    private volatile boolean singleResultSent = false;
    private String mode = "barcode";

    @PluginMethod
    public void start(PluginCall call) {
        if (getPermissionState("camera") != PermissionState.GRANTED) {
            requestPermissionForAlias("camera", call, "cameraPermissionCallback");
            return;
        }
        startWithPermission(call);
    }

    @PermissionCallback
    private void cameraPermissionCallback(PluginCall call) {
        if (getPermissionState("camera") == PermissionState.GRANTED) startWithPermission(call);
        else call.reject("Camera permission is required to scan.");
    }

    private void startWithPermission(PluginCall call) {
        activePlugin = this;
        scannerActiveForBack = true;
        mode = call.getString("mode", "barcode");
        singleResultSent = false;
        // QR mode is QR-only; barcode mode enables every format supported by ML Kit.
        int formats = mode.equals("qr") ? Barcode.FORMAT_QR_CODE : Barcode.FORMAT_ALL_FORMATS;
        if (scanner != null) scanner.close();
        scanner = BarcodeScanning.getClient(new BarcodeScannerOptions.Builder().setBarcodeFormats(formats).build());
        getActivity().runOnUiThread(() -> {
            try {
                attachPreview();
                ListenableFuture<ProcessCameraProvider> future = ProcessCameraProvider.getInstance(getContext());
                future.addListener(() -> {
                    try {
                        provider = future.get();
                        ResolutionSelector previewSize = new ResolutionSelector.Builder()
                            .setResolutionStrategy(new ResolutionStrategy(new Size(1920,1080),
                                ResolutionStrategy.FALLBACK_RULE_CLOSEST_HIGHER_THEN_LOWER)).build();
                        Preview preview = new Preview.Builder().setResolutionSelector(previewSize).build();
                        preview.setSurfaceProvider(previewView.getSurfaceProvider());
                        ResolutionSelector analysisSize = new ResolutionSelector.Builder()
                            .setResolutionStrategy(new ResolutionStrategy(new Size(1280,720),
                                ResolutionStrategy.FALLBACK_RULE_CLOSEST_LOWER_THEN_HIGHER)).build();
                        ImageAnalysis analysis = new ImageAnalysis.Builder().setResolutionSelector(analysisSize)
                            .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST).build();
                        analysis.setAnalyzer(executor, this::analyze);
                        provider.unbindAll();
                        camera = provider.bindToLifecycle(getActivity(), CameraSelector.DEFAULT_BACK_CAMERA, preview, analysis);
                        active = true;
                        // Trigger autofocus and auto-exposure at the centre of the scan frame.
                        try {
                            androidx.camera.core.MeteringPoint centre =
                                previewView.getMeteringPointFactory().createPoint(0.5f, 0.5f);
                            androidx.camera.core.FocusMeteringAction focusAction =
                                new androidx.camera.core.FocusMeteringAction.Builder(centre,
                                    androidx.camera.core.FocusMeteringAction.FLAG_AF |
                                    androidx.camera.core.FocusMeteringAction.FLAG_AE)
                                    .setAutoCancelDuration(3, java.util.concurrent.TimeUnit.SECONDS)
                                    .build();
                            camera.getCameraControl().startFocusAndMetering(focusAction);
                        } catch (Exception focusError) {
                            android.util.Log.w("NativeScanner", "Centre autofocus request unavailable", focusError);
                        }
                        androidx.camera.core.ZoomState zoomState = camera.getCameraInfo().getZoomState().getValue();
                        JSObject cameraInfo = new JSObject();
                        cameraInfo.put("zoomMin", zoomState != null ? zoomState.getMinZoomRatio() : 1.0f);
                        cameraInfo.put("zoomMax", zoomState != null ? zoomState.getMaxZoomRatio() : 3.0f);
                        cameraInfo.put("cameraFacing", "back");
                        call.resolve(cameraInfo);
                    } catch (Exception e) { scannerActiveForBack = false; detachPreview(); call.reject("Camera start failed: " + e.getMessage(), e); }
                }, ContextCompat.getMainExecutor(getContext()));
            } catch (Exception e) { scannerActiveForBack = false; detachPreview(); call.reject("Camera preview failed: " + e.getMessage(), e); }
        });
    }

    private void attachPreview() {
        webView = getBridge().getWebView();
        if (!(webView.getParent() instanceof ViewGroup)) throw new IllegalStateException("WebView parent unavailable");
        webParent = (ViewGroup) webView.getParent();
        oldBackground = Color.WHITE;
        webView.setBackgroundColor(Color.TRANSPARENT);
        previewView = new PreviewView(getContext());
        previewView.setImplementationMode(PreviewView.ImplementationMode.COMPATIBLE);
        previewView.setScaleType(PreviewView.ScaleType.FILL_CENTER);
        int index = webParent.indexOfChild(webView);
        webParent.addView(previewView, Math.max(0,index),
            new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        webView.bringToFront();
    }

    private void analyze(ImageProxy proxy) {
        if (!active || scanner == null) { proxy.close(); return; }
        android.media.Image media = proxy.getImage();
        if (media == null) { proxy.close(); return; }
        scanner.process(InputImage.fromMediaImage(media, proxy.getImageInfo().getRotationDegrees()))
            .addOnSuccessListener(executor, codes -> {
                if (codes.isEmpty() || (!"batch".equals(mode) && singleResultSent)) return;
                String value = codes.get(0).getRawValue();
                if (value == null || value.trim().isEmpty()) return;
                if (!"batch".equals(mode)) singleResultSent = true;
                JSObject result = new JSObject();
                result.put("value", value.trim());
                result.put("format", codes.get(0).getFormat());
                notifyListeners("barcodeDetected", result);
            }).addOnCompleteListener(executor, task -> proxy.close());
    }

    @PluginMethod public void setZoom(PluginCall call) {
        if (camera == null) { call.reject("Camera is not running."); return; }
        androidx.camera.core.ZoomState zoomState = camera.getCameraInfo().getZoomState().getValue();
        if (zoomState == null) { call.reject("Camera zoom information is unavailable."); return; }
        float requested = call.getDouble("ratio", 1.0).floatValue();
        float ratio = Math.max(zoomState.getMinZoomRatio(), Math.min(requested, zoomState.getMaxZoomRatio()));
        ListenableFuture<Void> zoomFuture = camera.getCameraControl().setZoomRatio(ratio);
        zoomFuture.addListener(() -> {
            try { zoomFuture.get(); call.resolve(); }
            catch (Exception e) { call.reject("Zoom failed: " + e.getMessage(), e); }
        }, ContextCompat.getMainExecutor(getContext()));
    }
    @PluginMethod public void setTorch(PluginCall call) {
        boolean enabled = call.getBoolean("enabled", false);
        if (camera == null || !camera.getCameraInfo().hasFlashUnit()) { call.reject("Flashlight unavailable"); return; }
        camera.getCameraControl().enableTorch(enabled); call.resolve();
    }
    @PluginMethod public void stop(PluginCall call) {
        active = false;
        scannerActiveForBack = false;
        getActivity().runOnUiThread(() -> {
            try {
                if (provider != null) provider.unbindAll();
                if (scanner != null) { scanner.close(); scanner = null; }
                detachPreview(); call.resolve();
            } catch (Exception e) { call.reject("Camera stop failed: " + e.getMessage(), e); }
        });
    }
    private void detachPreview() {
        if (webParent != null && previewView != null) webParent.removeView(previewView);
        if (webView != null) webView.setBackgroundColor(oldBackground);
        previewView = null; webParent = null; webView = null; camera = null;
    }
    @Override protected void handleOnDestroy() {
        active = false;
        scannerActiveForBack = false;
        if (provider != null) provider.unbindAll();
        if (scanner != null) scanner.close();
        executor.shutdown();
        super.handleOnDestroy();
    }
}
