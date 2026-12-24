package com.sagar.sagarbarcode;

import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.content.ClipData;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.pm.PackageManager;
import android.widget.Toast;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

@CapacitorPlugin(
    name = "CsvFile",
    permissions = {
        @Permission(alias = "notifications", strings = { android.Manifest.permission.POST_NOTIFICATIONS })
    }
)
public class CsvFilePlugin extends Plugin {
    private void showSavedNotification(Uri uri, String fileName, String mimeType) {
        String channelId = "sagarbarcode_downloads";
        NotificationManager manager = (NotificationManager) getContext().getSystemService(Context.NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(channelId, "File downloads", NotificationManager.IMPORTANCE_DEFAULT);
            channel.setDescription("Notifications when SagarBarcode files are saved");
            manager.createNotificationChannel(channel);
        }
        try {
            Intent open = new Intent(Intent.ACTION_VIEW);
            open.setDataAndType(uri, mimeType);
            open.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            PendingIntent pending = PendingIntent.getActivity(getContext(), (int) System.currentTimeMillis(), open,
                PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0));
            Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? new Notification.Builder(getContext(), channelId) : new Notification.Builder(getContext());
            builder.setSmallIcon(android.R.drawable.stat_sys_download_done)
                .setContentTitle("Download complete")
                .setContentText(fileName + " saved in Downloads/SagarBarcode")
                .setAutoCancel(true)
                .setContentIntent(pending);
            if (Build.VERSION.SDK_INT < 33 || getContext().checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) {
                manager.notify((int) (System.currentTimeMillis() & 0x7fffffff), builder.build());
            }
        } catch (Exception ignored) {
            // File save succeeded; Toast remains as an immediate confirmation.
        }
        Toast.makeText(getContext(), fileName + " saved in Downloads/SagarBarcode", Toast.LENGTH_LONG).show();
    }

    @PluginMethod
    public void requestNotificationPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT < 33 || getContext().checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) {
            call.resolve();
            return;
        }
        requestPermissionForAlias("notifications", call, "notificationPermissionResult");
    }

    @PermissionCallback
    private void notificationPermissionResult(PluginCall call) {
        call.resolve();
    }

    private Uri saveToDownloads(String requestedName, String content) throws Exception {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            throw new IllegalStateException("CSV download requires Android 10 or later.");
        }
        String safeName = (requestedName == null ? "SagarBarcode_Data" : requestedName)
            .replaceAll("[\\\\/:*?\"<>|]", "_").replaceAll("(?i)\\.csv$", "").trim();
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
        showSavedNotification(uri, safeName + ".csv", "text/csv");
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

    private Uri saveXlsxToDownloads(String requestedName, String base64) throws Exception {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            throw new IllegalStateException("Excel download requires Android 10 or later.");
        }
        String safeName = (requestedName == null ? "SagarBarcode_Data" : requestedName)
            .replaceAll("[\\\\/:*?\"<>|]", "_").replaceAll("(?i)\\.xlsx$", "").trim();
        if (safeName.isEmpty()) safeName = "SagarBarcode_Data";
        ContentValues values = new ContentValues();
        values.put(MediaStore.MediaColumns.DISPLAY_NAME, safeName + ".xlsx");
        values.put(MediaStore.MediaColumns.MIME_TYPE, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
        values.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/SagarBarcode");
        values.put(MediaStore.MediaColumns.IS_PENDING, 1);
        Uri uri = getContext().getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
        if (uri == null) throw new IllegalStateException("Could not create Excel file in Downloads.");
        try (OutputStream out = getContext().getContentResolver().openOutputStream(uri)) {
            if (out == null) throw new IllegalStateException("Could not open Excel file.");
            out.write(java.util.Base64.getDecoder().decode(base64 == null ? "" : base64));
            out.flush();
        } catch (Exception error) {
            getContext().getContentResolver().delete(uri, null, null);
            throw error;
        }
        ContentValues ready = new ContentValues();
        ready.put(MediaStore.MediaColumns.IS_PENDING, 0);
        getContext().getContentResolver().update(uri, ready, null, null);
        showSavedNotification(uri, safeName + ".xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
        return uri;
    }

    @PluginMethod
    public void saveXlsx(PluginCall call) {
        try {
            Uri uri = saveXlsxToDownloads(call.getString("fileName", "SagarBarcode_Data"), call.getString("contentBase64", ""));
            JSObject result = new JSObject();
            result.put("uri", uri.toString());
            result.put("folder", "Downloads/SagarBarcode");
            call.resolve(result);
        } catch (Exception error) {
            call.reject("Excel save failed: " + error.getMessage(), error);
        }
    }

    @PluginMethod
    public void shareXlsx(PluginCall call) {
        try {
            String fileName = call.getString("fileName", "SagarBarcode_Data");
            Uri uri = saveXlsxToDownloads(fileName, call.getString("contentBase64", ""));
            Intent send = new Intent(Intent.ACTION_SEND);
            send.setType("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
            send.putExtra(Intent.EXTRA_STREAM, uri);
            send.putExtra(Intent.EXTRA_SUBJECT, call.getString("title", "SagarBarcode Excel Data"));
            send.putExtra(Intent.EXTRA_TEXT, call.getString("text", "Scanned data Excel file attached."));
            send.setClipData(ClipData.newUri(getContext().getContentResolver(), fileName + ".xlsx", uri));
            send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            getActivity().startActivity(Intent.createChooser(send, "Share Excel file"));
            call.resolve();
        } catch (Exception error) {
            call.reject("Excel share failed: " + error.getMessage(), error);
        }
    }

}
