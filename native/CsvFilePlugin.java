package com.sagar.sagarbarcode;

import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.content.ClipData;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

@CapacitorPlugin(name = "CsvFile")
public class CsvFilePlugin extends Plugin {
    private Uri saveToDownloads(String requestedName, String content) throws Exception {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            throw new IllegalStateException("CSV download requires Android 10 or later.");
        }
        String safeName = (requestedName == null ? "SagarBarcode_Data" : requestedName)
            .replaceAll("[\\\\/:*?\"<>|]", "_").replaceAll("(?i)\\\\.csv$", "").trim();
        if (safeName.isEmpty()) safeName = "SagarBarcode_Data";
        ContentValues values = new ContentValues();
        values.put(MediaStore.MediaColumns.DISPLAY_NAME, safeName + ".csv");
        values.put(MediaStore.MediaColumns.MIME_TYPE, "text/csv");
        values.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/SagarBarcode");
        values.put(MediaStore.MediaColumns.IS_PENDING, 1);
        Uri uri = getContext().getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
        if (uri == null) throw new IllegalStateException("Could not create CSV in Downloads.");
        try (OutputStream out = getContext().getContentResolver().openOutputStream(uri)) {
            if (out == null) throw new IllegalStateException("Could not open CSV file.");
            out.write((content == null ? "" : content).getBytes(StandardCharsets.UTF_8));
            out.flush();
        } catch (Exception error) {
            getContext().getContentResolver().delete(uri, null, null);
            throw error;
        }
        ContentValues ready = new ContentValues();
        ready.put(MediaStore.MediaColumns.IS_PENDING, 0);
        getContext().getContentResolver().update(uri, ready, null, null);
        return uri;
    }

    @PluginMethod
    public void saveCsv(PluginCall call) {
        try {
            Uri uri = saveToDownloads(call.getString("fileName", "SagarBarcode_Data"), call.getString("content", ""));
            JSObject result = new JSObject();
            result.put("uri", uri.toString());
            result.put("folder", "Downloads/SagarBarcode");
            call.resolve(result);
        } catch (Exception error) {
            call.reject("CSV save failed: " + error.getMessage(), error);
        }
    }

    @PluginMethod
    public void shareCsv(PluginCall call) {
        try {
            String fileName = call.getString("fileName", "SagarBarcode_Data");
            Uri uri = saveToDownloads(fileName, call.getString("content", ""));
            Intent send = new Intent(Intent.ACTION_SEND);
            send.setType("text/csv");
            send.putExtra(Intent.EXTRA_STREAM, uri);
            send.putExtra(Intent.EXTRA_SUBJECT, call.getString("title", "SagarBarcode CSV"));
            send.putExtra(Intent.EXTRA_TEXT, call.getString("text", "Scanned data CSV file attached."));
            send.setClipData(ClipData.newUri(getContext().getContentResolver(), fileName + ".csv", uri));
            send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            getActivity().startActivity(Intent.createChooser(send, "Share CSV file"));
            call.resolve();
        } catch (Exception error) {
            call.reject("CSV share failed: " + error.getMessage(), error);
        }
    }
}
