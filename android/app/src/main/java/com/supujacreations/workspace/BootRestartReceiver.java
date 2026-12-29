package com.supujacreations.workspace;

import android.Manifest;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

/**
 * Automatically resumes FieldTrackingService after device reboot or APK upgrade
 * if the field executive was actively tracking before restart.
 * Handles Android 14/15 ForegroundServiceStartNotAllowedException cleanly.
 */
public class BootRestartReceiver extends BroadcastReceiver {
    private static final int BOOT_RESUME_NOTIF_ID = 9403;

    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null || intent == null) return;
        String action = intent.getAction();
        if (!Intent.ACTION_BOOT_COMPLETED.equals(action)
                && !Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)
                && !"android.intent.action.QUICKBOOT_POWERON".equals(action)) {
            return;
        }

        try {
            SpcFirebaseMessagingService.ensureAlertChannel(context);
            FieldDeviceStatusReporter.get(context).ensureScheduled();
            SharedPreferences prefs = context.getSharedPreferences(FieldTrackingService.PREFS_NAME, Context.MODE_PRIVATE);
            boolean enabled = prefs.getBoolean("enabled", false);
            String userId = prefs.getString("userId", "");
            if (!Intent.ACTION_MY_PACKAGE_REPLACED.equals(action) && enabled && userId != null) {
                context.getSharedPreferences("attendance_alerts", Context.MODE_PRIVATE).edit()
                    .remove("policy").remove("fix:" + userId).putBoolean("boot:" + userId, true).apply();
            }
            if (!enabled || userId == null || userId.trim().isEmpty()) {
                return;
            }

            boolean hasLocation = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
                    || ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
            if (!hasLocation) {
                return;
            }

            Intent serviceIntent = new Intent(context, FieldTrackingService.class);
            serviceIntent.setAction(FieldTrackingService.ACTION_START);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(serviceIntent);
            } else {
                context.startService(serviceIntent);
            }
        } catch (Exception ex) {
            // Android 12–15 may block starting a location FGS directly from BOOT_COMPLETED.
            // Schedule status heartbeat recovery and alert the user to tap once to resume tracking.
            try {
                FieldDeviceStatusReporter.get(context).reportNow(true);
                postResumeNotification(context);
            } catch (Exception ignored) {}
        }
    }

    private void postResumeNotification(Context context) {
        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        SpcFirebaseMessagingService.ensureAlertChannel(context);
        Intent openIntent = new Intent(context, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        openIntent.putExtra("spc_route", "/field_force");
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            piFlags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent pi = PendingIntent.getActivity(context, BOOT_RESUME_NOTIF_ID, openIntent, piFlags);
        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, SpcFirebaseMessagingService.CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_notification)
            .setContentTitle("Resume Live GPS Tracking")
            .setContentText("Phone restart ke baad tracking pause hai. Tap karke SPC Workspace open karein.")
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .setContentIntent(pi);
        nm.notify(BOOT_RESUME_NOTIF_ID, builder.build());
    }
}
