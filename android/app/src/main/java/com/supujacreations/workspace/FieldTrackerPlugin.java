package com.supujacreations.workspace;

import android.Manifest;
import android.app.Activity;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.IntentSender;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.provider.Settings;
import androidx.core.app.ActivityCompat;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import androidx.core.content.pm.PackageInfoCompat;
import androidx.core.location.LocationManagerCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.google.android.gms.common.api.ResolvableApiException;
import com.google.android.gms.location.CurrentLocationRequest;
import com.google.android.gms.location.FusedLocationProviderClient;
import com.google.android.gms.location.LocationRequest;
import com.google.android.gms.location.LocationServices;
import com.google.android.gms.location.LocationSettingsRequest;
import com.google.android.gms.location.Priority;
import com.google.android.gms.location.SettingsClient;
import com.google.android.gms.tasks.CancellationTokenSource;
import com.google.firebase.messaging.FirebaseMessaging;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.atomic.AtomicBoolean;

@CapacitorPlugin(
    name = "FieldTracker",
    permissions = {
        @Permission(
            strings = {
                Manifest.permission.ACCESS_FINE_LOCATION,
                Manifest.permission.ACCESS_COARSE_LOCATION
            },
            alias = "location"
        ),
        @Permission(
            strings = {
                Manifest.permission.ACCESS_BACKGROUND_LOCATION
            },
            alias = "background_location"
        ),
        @Permission(
            strings = {
                Manifest.permission.CAMERA
            },
            alias = "camera"
        ),
        @Permission(
            strings = {
                Manifest.permission.RECORD_AUDIO,
                Manifest.permission.MODIFY_AUDIO_SETTINGS
            },
            alias = "microphone"
        ),
        @Permission(
            strings = {
                Manifest.permission.POST_NOTIFICATIONS
            },
            alias = "notifications"
        ),
        @Permission(
            strings = {
                Manifest.permission.READ_MEDIA_IMAGES,
                Manifest.permission.READ_MEDIA_VIDEO
            },
            alias = "storage_media"
        ),
        @Permission(
            strings = {
                Manifest.permission.READ_EXTERNAL_STORAGE
            },
            alias = "storage_legacy"
        ),
        @Permission(
            strings = {
                Manifest.permission.CALL_PHONE
            },
            alias = "phone_call"
        ),
        @Permission(
            strings = {
                Manifest.permission.BLUETOOTH_CONNECT
            },
            alias = "bluetooth"
        )
    }
)
public class FieldTrackerPlugin extends Plugin {

    private static final int BG_PERM_REQ_CODE = 1002;
    private static final int HIGH_ACCURACY_REQ_CODE = 1003;
    private static final String[] SUPPORTED_PERMISSION_KEYS = new String[] {
        "camera",
        "microphone",
        "location",
        "background_location",
        "notifications",
        "storage_media",
        "battery_unrestricted",
        "phone_call",
        "bluetooth"
    };

    @Override public void load() {
        FieldDeviceStatusReporter.get(getContext()).ensureScheduled();
        FieldDeviceStatusReporter.get(getContext()).reportNow(true);
    }

    @Override protected void handleOnResume() {
        FieldDeviceStatusReporter.get(getContext()).onForeground();
    }

    @Override protected void handleOnPause() {
        FieldDeviceStatusReporter.get(getContext()).onBackground();
    }

    @Override protected void handleOnDestroy() {
        FieldDeviceStatusReporter.get(getContext()).onBackground();
    }

    @PluginMethod
    public void startTracking(PluginCall call) {
        String userId = call.getString("userId", "");
        if (userId == null || userId.trim().isEmpty()) {
            call.reject("userId is required");
            return;
        }
        String company = call.getString("company", "TNT00001");
        String branchCode = call.getString("branchCode", "");
        String endpointUrl = call.getString("endpointUrl", "https://app.supujacreations.com");
        String token = call.getString("token", "");

        Context ctx = getContext();
        SharedPreferences prefs = ctx.getSharedPreferences(FieldTrackingService.PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit()
            .putBoolean("enabled", true)
            .putString("userId", userId.trim())
            .putString("company", company != null ? company.trim() : "TNT00001")
            .putString("branchCode", branchCode != null ? branchCode.trim() : "")
            .putString("endpointUrl", endpointUrl != null ? endpointUrl.trim() : "https://app.supujacreations.com")
            .putString("token", token != null ? token.trim() : "")
            .apply();

        // Persisted credentials and diagnostics are available even if the GPS prompt is denied/pending.
        FieldDeviceStatusReporter.get(ctx).credentialsChanged();

        if (!hasLocationPermission()) {
            requestPermissionForAlias("location", call, "locationPermissionCallback");
            return;
        }

        boolean started = launchService(FieldTrackingService.ACTION_START);
        maybeRequestBackgroundPermissionOnce(prefs);
        maybeRequestBatteryExemptionOnce(prefs);

        JSObject res = new JSObject();
        res.put("started", started);
        res.put("running", FieldTrackingService.isServiceRunning || started);
        call.resolve(res);
    }

    @PermissionCallback
    private void locationPermissionCallback(PluginCall call) {
        FieldDeviceStatusReporter.get(getContext()).reportNow(true);
        if (getPermissionState("location") == PermissionState.GRANTED || hasLocationPermission()) {
            boolean started = launchService(FieldTrackingService.ACTION_START);
            SharedPreferences prefs = getContext().getSharedPreferences(FieldTrackingService.PREFS_NAME, Context.MODE_PRIVATE);
            maybeRequestBackgroundPermissionOnce(prefs);
            maybeRequestBatteryExemptionOnce(prefs);

            JSObject res = new JSObject();
            res.put("started", started);
            res.put("running", FieldTrackingService.isServiceRunning || started);
            call.resolve(res);
        } else {
            JSObject res = new JSObject();
            res.put("started", false);
            res.put("permissionDenied", true);
            call.resolve(res);
        }
    }

    private void appendExtendedDiagnostics(JSObject res, Context ctx, boolean hasFg, boolean hasBg) {
        String locationMode = !hasFg ? "denied" : (hasBg ? "all_the_time" : "while_using");
        res.put("locationMode", locationMode);

        long versionCode = -1L;
        String versionName = "";
        try {
            @SuppressWarnings("deprecation")
            PackageInfo pInfo = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0);
            if (pInfo != null) {
                versionCode = PackageInfoCompat.getLongVersionCode(pInfo);
                versionName = pInfo.versionName != null ? pInfo.versionName : "";
            }
        } catch (Exception ignored) {}
        if (versionCode > 0) {
            res.put("appVersionCode", (int) versionCode);
        }
        res.put("appVersionName", versionName);
        res.put("osVersion", Build.VERSION.RELEASE != null ? Build.VERSION.RELEASE : "");
        res.put("sdkInt", Build.VERSION.SDK_INT);
        res.put("deviceManufacturer", Build.MANUFACTURER != null ? Build.MANUFACTURER : "");
        res.put("deviceModel", Build.MODEL != null ? Build.MODEL : "");

        boolean batteryUnrestricted = true;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
                if (pm != null) {
                    batteryUnrestricted = pm.isIgnoringBatteryOptimizations(ctx.getPackageName());
                }
            }
        } catch (Exception ignored) {}
        res.put("batteryUnrestricted", batteryUnrestricted);

        boolean notificationsEnabled = true;
        try {
            notificationsEnabled = NotificationManagerCompat.from(ctx).areNotificationsEnabled();
        } catch (Exception ignored) {}
        res.put("notificationsEnabled", notificationsEnabled);

        boolean gpsProviderEnabled = true;
        try {
            LocationManager lm = (LocationManager) ctx.getSystemService(Context.LOCATION_SERVICE);
            if (lm != null) {
                gpsProviderEnabled = LocationManagerCompat.isLocationEnabled(lm);
            }
        } catch (Exception ignored) {}
        res.put("gpsProviderEnabled", gpsProviderEnabled);

        FieldDeviceStatusReporter.BatterySnapshot bat = FieldDeviceStatusReporter.readBatterySnapshot(ctx);
        FieldDeviceStatusReporter.NetworkSnapshot net = FieldDeviceStatusReporter.readNetworkSnapshot(ctx);
        if (bat.pct >= 0) res.put("batteryPct", bat.pct);
        res.put("isCharging", bat.isCharging);
        res.put("chargingType", bat.chargingType);
        res.put("isPowerSaveMode", bat.isPowerSave);
        res.put("networkType", net.type);
        res.put("internetValidated", net.validated);
        if (net.signalBars >= 0) res.put("signalBars", net.signalBars);
        if (net.signalDbm != Integer.MIN_VALUE) res.put("signalDbm", net.signalDbm);
    }

    private boolean openIntentSafely(Intent intent) {
        try {
            Activity act = getActivity();
            if (act != null && !act.isFinishing()) {
                act.startActivity(intent);
                return true;
            }
            Context ctx = getContext();
            if (ctx != null) {
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(intent);
                return true;
            }
        } catch (Exception ignored) {}
        return false;
    }

    @PluginMethod
    public void openAppSettings(PluginCall call) {
        Context ctx = getContext();
        boolean opened = false;
        if (ctx != null) {
            Intent intent = new Intent(
                Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                Uri.fromParts("package", ctx.getPackageName(), null)
            );
            opened = openIntentSafely(intent);
            if (!opened) {
                opened = openIntentSafely(new Intent(Settings.ACTION_SETTINGS));
            }
        }
        JSObject res = new JSObject();
        res.put("opened", opened);
        call.resolve(res);
    }

    @PluginMethod
    public void requestBatteryExemption(PluginCall call) {
        Context ctx = getContext();
        if (ctx == null) {
            JSObject res = new JSObject();
            res.put("opened", false);
            res.put("batteryUnrestricted", false);
            call.resolve(res);
            return;
        }

        boolean alreadyUnrestricted = false;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
                alreadyUnrestricted = pm != null && pm.isIgnoringBatteryOptimizations(ctx.getPackageName());
            } else {
                alreadyUnrestricted = true;
            }
        } catch (Exception ignored) {}

        boolean opened = false;
        if (!alreadyUnrestricted && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            opened = openIntentSafely(new Intent(
                Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                Uri.parse("package:" + ctx.getPackageName())
            ));
            if (!opened) {
                opened = openIntentSafely(new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS));
            }
            if (!opened) {
                opened = openIntentSafely(new Intent(
                    Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                    Uri.fromParts("package", ctx.getPackageName(), null)
                ));
            }
        }

        JSObject res = new JSObject();
        res.put("alreadyUnrestricted", alreadyUnrestricted);
        res.put("opened", opened);
        res.put("batteryUnrestricted", alreadyUnrestricted);
        call.resolve(res);
    }

    @PluginMethod
    public void openLocationSettings(PluginCall call) {
        boolean opened = openIntentSafely(new Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS));
        if (!opened) {
            opened = openIntentSafely(new Intent(Settings.ACTION_SETTINGS));
        }
        JSObject res = new JSObject();
        res.put("opened", opened);
        call.resolve(res);
    }

    @PluginMethod
    public void openNotificationSettings(PluginCall call) {
        Context ctx = getContext();
        boolean opened = false;
        if (ctx != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Intent intent = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                .putExtra(Settings.EXTRA_APP_PACKAGE, ctx.getPackageName());
            opened = openIntentSafely(intent);
        }
        if (!opened && ctx != null) {
            opened = openIntentSafely(new Intent(
                Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                Uri.fromParts("package", ctx.getPackageName(), null)
            ));
        }
        JSObject res = new JSObject();
        res.put("opened", opened);
        call.resolve(res);
    }

    @PluginMethod
    public void openExternalUrl(PluginCall call) {
        String raw = call.getString("url", "");
        if (raw == null || raw.trim().isEmpty()) {
            call.reject("url is required");
            return;
        }
        String url = raw.trim();
        String lower = url.toLowerCase(Locale.US);
        if (!lower.startsWith("https://") && !lower.startsWith("http://")) {
            call.reject("Only http/https URLs are supported");
            return;
        }
        Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
        intent.addCategory(Intent.CATEGORY_BROWSABLE);
        boolean opened = openIntentSafely(intent);
        JSObject res = new JSObject();
        res.put("opened", opened);
        call.resolve(res);
    }

    @PluginMethod
    public void openOemAutostartSettings(PluginCall call) {
        Context ctx = getContext();
        String mfr = Build.MANUFACTURER != null ? Build.MANUFACTURER.toLowerCase(Locale.US) : "";
        List<Intent> candidates = new ArrayList<>();
        if (mfr.contains("xiaomi") || mfr.contains("redmi") || mfr.contains("poco")) {
            candidates.add(new Intent().setComponent(new ComponentName("com.miui.securitycenter", "com.miui.permcenter.autostart.AutoStartManagementActivity")));
            candidates.add(new Intent().setComponent(new ComponentName("com.miui.securitycenter", "com.miui.powercenter.PowerSettings")));
        } else if (mfr.contains("oppo") || mfr.contains("realme")) {
            candidates.add(new Intent().setComponent(new ComponentName("com.coloros.safecenter", "com.coloros.safecenter.permission.startup.StartupAppListActivity")));
            candidates.add(new Intent().setComponent(new ComponentName("com.coloros.safecenter", "com.coloros.safecenter.startupapp.StartupAppListActivity")));
            candidates.add(new Intent().setComponent(new ComponentName("com.oplus.safecenter", "com.oplus.safecenter.permission.startup.StartupAppListActivity")));
        } else if (mfr.contains("vivo") || mfr.contains("iqoo")) {
            candidates.add(new Intent().setComponent(new ComponentName("com.iqoo.secure", "com.iqoo.secure.ui.phoneoptimize.AddWhiteListActivity")));
            candidates.add(new Intent().setComponent(new ComponentName("com.vivo.permissionmanager", "com.vivo.permissionmanager.activity.BgStartUpManagerActivity")));
        } else if (mfr.contains("oneplus")) {
            candidates.add(new Intent().setComponent(new ComponentName("com.oneplus.security", "com.oneplus.security.chainlaunch.view.ChainLaunchAppListActivity")));
        } else if (mfr.contains("huawei") || mfr.contains("honor")) {
            candidates.add(new Intent().setComponent(new ComponentName("com.huawei.systemmanager", "com.huawei.systemmanager.startupmgr.ui.StartupNormalAppListActivity")));
        } else if (mfr.contains("asus")) {
            candidates.add(new Intent().setComponent(new ComponentName("com.asus.mobilemanager", "com.asus.mobilemanager.autostart.AutoStartActivity")));
        }
        boolean opened = false;
        // Do NOT gate on resolveActivity(): Android 11+ package visibility returns null without <queries>.
        for (Intent intent : candidates) {
            opened = openIntentSafely(intent);
            if (opened) break;
        }
        if (!opened && ctx != null) {
            opened = openIntentSafely(new Intent(
                Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                Uri.fromParts("package", ctx.getPackageName(), null)
            ));
        }
        JSObject res = new JSObject();
        res.put("opened", opened);
        res.put("manufacturer", mfr);
        call.resolve(res);
    }

    @PluginMethod
    public void promptHighAccuracyLocation(PluginCall call) {
        Context ctx = getContext();
        Activity act = getActivity();
        if (ctx == null) {
            JSObject res = new JSObject();
            res.put("ok", false);
            call.resolve(res);
            return;
        }
        try {
            LocationRequest req = new LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, 15000L).build();
            LocationSettingsRequest settingsReq = new LocationSettingsRequest.Builder()
                .addLocationRequest(req)
                .setAlwaysShow(true)
                .build();
            SettingsClient client = LocationServices.getSettingsClient(ctx);
            client.checkLocationSettings(settingsReq)
                .addOnSuccessListener(resp -> {
                    JSObject res = new JSObject();
                    res.put("ok", true);
                    res.put("alreadyEnabled", true);
                    call.resolve(res);
                })
                .addOnFailureListener(err -> {
                    if (err instanceof ResolvableApiException && act != null && !act.isFinishing()) {
                        try {
                            ((ResolvableApiException) err).startResolutionForResult(act, HIGH_ACCURACY_REQ_CODE);
                            JSObject res = new JSObject();
                            res.put("ok", false);
                            res.put("prompted", true);
                            call.resolve(res);
                            return;
                        } catch (IntentSender.SendIntentException ignored) {}
                    }
                    boolean opened = openIntentSafely(new Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS));
                    JSObject res = new JSObject();
                    res.put("ok", false);
                    res.put("openedSettings", opened);
                    call.resolve(res);
                });
        } catch (Exception e) {
            boolean opened = openIntentSafely(new Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS));
            JSObject res = new JSObject();
            res.put("ok", false);
            res.put("openedSettings", opened);
            call.resolve(res);
        }
    }

    @PluginMethod
    public void resetPermissionFlags(PluginCall call) {
        Context ctx = getContext();
        if (ctx != null) {
            SharedPreferences prefs = ctx.getSharedPreferences(FieldTrackingService.PREFS_NAME, Context.MODE_PRIVATE);
            SharedPreferences.Editor ed = prefs.edit();
            ed.remove("bg_perm_prompted").remove("battery_exemption_prompted").remove("dyn_bg_followup_done");
            for (String key : SUPPORTED_PERMISSION_KEYS) {
                ed.remove("perm_asked_" + key);
            }
            ed.apply();
        }
        JSObject res = new JSObject();
        res.put("reset", true);
        call.resolve(res);
    }

    @PluginMethod
    public void getCurrentLocation(PluginCall call) {
        Context ctx = getContext();
        if (ctx == null) {
            call.resolve(buildLocError("unavailable", "Context unavailable", null));
            return;
        }
        if (!hasLocationPermission()) {
            call.resolve(buildLocError("denied", "Location permission not granted", findBestLastKnown(ctx)));
            return;
        }
        LocationManager lm = (LocationManager) ctx.getSystemService(Context.LOCATION_SERVICE);
        if (lm != null && !LocationManagerCompat.isLocationEnabled(lm)) {
            call.resolve(buildLocError("gps_off", "Phone GPS switch is OFF", findBestLastKnown(ctx)));
            return;
        }

        int rawTimeout = call.getInt("timeoutMs", 8000);
        final long timeoutMs = Math.max(3000L, Math.min(15000L, rawTimeout));
        final AtomicBoolean settled = new AtomicBoolean(false);
        final Handler handler = new Handler(Looper.getMainLooper());
        final CancellationTokenSource cts = new CancellationTokenSource();

        final Runnable timeoutTask = () -> {
            if (settled.compareAndSet(false, true)) {
                cts.cancel();
                Location stale = findBestLastKnown(ctx);
                if (stale != null && (System.currentTimeMillis() - stale.getTime() <= 45000L)) {
                    call.resolve(buildLocOk(stale));
                } else {
                    call.resolve(buildLocError("timeout", "Could not acquire fresh GPS fix", stale));
                }
            }
        };
        handler.postDelayed(timeoutTask, timeoutMs);

        try {
            FusedLocationProviderClient fused = LocationServices.getFusedLocationProviderClient(ctx);
            CurrentLocationRequest req = new CurrentLocationRequest.Builder()
                .setPriority(Priority.PRIORITY_HIGH_ACCURACY)
                .setMaxUpdateAgeMillis(30000L)
                .setDurationMillis(Math.max(2500L, timeoutMs - 500L))
                .build();
            fused.getCurrentLocation(req, cts.getToken())
                .addOnSuccessListener(loc -> {
                    if (loc != null && settled.compareAndSet(false, true)) {
                        handler.removeCallbacks(timeoutTask);
                        call.resolve(buildLocOk(loc));
                    } else if (!settled.get()) {
                        tryLocationManagerFallback(ctx, lm, settled, handler, timeoutTask, call);
                    }
                })
                .addOnFailureListener(err -> {
                    if (!settled.get()) {
                        tryLocationManagerFallback(ctx, lm, settled, handler, timeoutTask, call);
                    }
                });
        } catch (Exception e) {
            tryLocationManagerFallback(ctx, lm, settled, handler, timeoutTask, call);
        }
    }

    @SuppressWarnings("deprecation")
    private void tryLocationManagerFallback(Context ctx, LocationManager lm, AtomicBoolean settled, Handler handler, Runnable timeoutTask, PluginCall call) {
        if (lm == null || !hasLocationPermission()) return;
        try {
            String provider = lm.isProviderEnabled(LocationManager.GPS_PROVIDER)
                ? LocationManager.GPS_PROVIDER
                : (lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER) ? LocationManager.NETWORK_PROVIDER : null);
            if (provider == null) return;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                lm.getCurrentLocation(provider, null, ContextCompat.getMainExecutor(ctx), loc -> {
                    if (loc != null && settled.compareAndSet(false, true)) {
                        handler.removeCallbacks(timeoutTask);
                        call.resolve(buildLocOk(loc));
                    }
                });
            } else {
                lm.requestSingleUpdate(provider, new LocationListener() {
                    @Override public void onLocationChanged(Location loc) {
                        if (loc != null && settled.compareAndSet(false, true)) {
                            handler.removeCallbacks(timeoutTask);
                            call.resolve(buildLocOk(loc));
                        }
                    }
                    @Override public void onStatusChanged(String p, int s, Bundle e) {}
                    @Override public void onProviderEnabled(String p) {}
                    @Override public void onProviderDisabled(String p) {}
                }, Looper.getMainLooper());
            }
        } catch (Exception ignored) {}
    }

    private Location findBestLastKnown(Context ctx) {
        if (!hasLocationPermission()) return null;
        try {
            LocationManager lm = (LocationManager) ctx.getSystemService(Context.LOCATION_SERVICE);
            if (lm == null) return null;
            Location best = null;
            for (String p : new String[]{ LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER, LocationManager.PASSIVE_PROVIDER }) {
                try {
                    if (!lm.isProviderEnabled(p)) continue;
                    Location cand = lm.getLastKnownLocation(p);
                    if (cand == null) continue;
                    if (best == null || cand.getTime() > best.getTime()) best = cand;
                } catch (SecurityException | IllegalArgumentException ignored) {}
            }
            return best;
        } catch (Exception ignored) {
            return null;
        }
    }

    private JSObject buildLocOk(Location loc) {
        long now = System.currentTimeMillis();
        long ageMs = loc.getTime() > 0L ? Math.max(0L, now - loc.getTime()) : 0L;
        JSObject res = new JSObject();
        res.put("ok", true);
        res.put("lat", loc.getLatitude());
        res.put("lng", loc.getLongitude());
        if (loc.hasAccuracy()) res.put("accuracy", loc.getAccuracy());
        res.put("provider", loc.getProvider() != null ? loc.getProvider() : "unknown");
        res.put("timestamp", loc.getTime() > 0L ? loc.getTime() : now);
        res.put("ageMs", ageMs);
        res.put("isStale", ageMs > 45000L);
        return res;
    }

    private JSObject buildLocError(String reason, String error, Location stale) {
        JSObject res = new JSObject();
        res.put("ok", false);
        res.put("reason", reason);
        res.put("error", error);
        if (stale != null) {
            long now = System.currentTimeMillis();
            long ageMs = stale.getTime() > 0L ? Math.max(0L, now - stale.getTime()) : -1L;
            JSObject fix = new JSObject();
            fix.put("lat", stale.getLatitude());
            fix.put("lng", stale.getLongitude());
            if (stale.hasAccuracy()) fix.put("accuracy", stale.getAccuracy());
            fix.put("provider", stale.getProvider() != null ? stale.getProvider() : "unknown");
            fix.put("timestamp", stale.getTime());
            fix.put("ageMs", ageMs);
            fix.put("isStale", true);
            res.put("lastKnownFix", fix);
        }
        return res;
    }

    @PluginMethod
    public void stopTracking(PluginCall call) {
        boolean clearCredentials = Boolean.TRUE.equals(call.getBoolean("clearCredentials", false));
        Context ctx = getContext();
        SharedPreferences prefs = ctx.getSharedPreferences(FieldTrackingService.PREFS_NAME, Context.MODE_PRIVATE);
        SharedPreferences.Editor ed = prefs.edit().putBoolean("enabled", false);
        try { AttendanceAlertDbHelper.stop(ctx); } catch (Exception ignored) {}
        if (clearCredentials) {
            ed.remove("token").remove("userId").remove("branchCode");
        }
        ed.apply();
        FieldDeviceStatusReporter.get(ctx).stop();

        try {
            Intent stopIntent = new Intent(ctx, FieldTrackingService.class);
            stopIntent.setAction(FieldTrackingService.ACTION_STOP);
            ctx.startService(stopIntent);
        } catch (Exception ignored) {}

        JSObject res = new JSObject();
        res.put("stopped", true);
        res.put("clearedCredentials", clearCredentials);
        call.resolve(res);
    }

    @PluginMethod
    public void flushNow(PluginCall call) {
        FieldDeviceStatusReporter.get(getContext()).reportNow(true);
        boolean triggered = false;
        if (hasLocationPermission()) {
            triggered = launchService(FieldTrackingService.ACTION_FLUSH);
        }
        JSObject res = new JSObject();
        res.put("triggered", triggered);
        call.resolve(res);
    }

    @PluginMethod
    public void showNotification(PluginCall call) {
        String title = call.getString("title", "SPC Workspace");
        String message = call.getString("message", "");
        String rawRoute = call.getString("url", call.getString("route", ""));
        String route = rawRoute != null ? rawRoute.trim() : "";
        Context ctx = getContext();
        if (ctx == null) {
            call.reject("Context is null");
            return;
        }

        try {
            SpcFirebaseMessagingService.ensureAlertChannel(ctx);
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            String channelId = SpcFirebaseMessagingService.CHANNEL_ID;

            Intent intent = new Intent(ctx, MainActivity.class);
            intent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            if (!route.isEmpty()) {
                intent.putExtra("spc_route", route);
                intent.putExtra("url", route);
            }
            int flags = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                flags |= PendingIntent.FLAG_IMMUTABLE;
            }
            int notifId = (int) (System.currentTimeMillis() % 100000);
            PendingIntent pi = PendingIntent.getActivity(ctx, notifId, intent, flags);

            int smallIconRes = R.drawable.ic_stat_notification;
            NotificationCompat.Builder builder = new NotificationCompat.Builder(ctx, channelId)
                .setSmallIcon(smallIconRes)
                .setContentTitle(title)
                .setContentText(message)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(message))
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setDefaults(NotificationCompat.DEFAULT_ALL)
                .setAutoCancel(true)
                .setContentIntent(pi);

            if (nm != null) {
                nm.notify(notifId, builder.build());
            }

            JSObject res = new JSObject();
            res.put("success", true);
            res.put("id", notifId);
            call.resolve(res);
        } catch (Exception e) {
            call.reject("Failed to show notification: " + e.getMessage());
        }
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        Context ctx = getContext();
        OfflinePingDbHelper helper = new OfflinePingDbHelper(ctx);
        long pendingCount = helper.getPendingCount();
        boolean hasFg = hasLocationPermission();
        boolean hasBg = Build.VERSION.SDK_INT < Build.VERSION_CODES.Q
            || ContextCompat.checkSelfPermission(ctx, Manifest.permission.ACCESS_BACKGROUND_LOCATION) == PackageManager.PERMISSION_GRANTED;

        JSObject res = new JSObject();
        res.put("running", FieldTrackingService.isServiceRunning);
        res.put("pendingCount", pendingCount);
        res.put("hasForegroundLocation", hasFg);
        res.put("hasBackgroundLocation", hasBg);
        appendExtendedDiagnostics(res, ctx, hasFg, hasBg);
        call.resolve(res);
    }

    @PluginMethod
    public void getCapabilities(PluginCall call) {
        Context ctx = getContext();
        long versionCode = 11L;
        String versionName = "";
        try {
            @SuppressWarnings("deprecation")
            PackageInfo pInfo = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0);
            if (pInfo != null) {
                versionCode = PackageInfoCompat.getLongVersionCode(pInfo);
                versionName = pInfo.versionName != null ? pInfo.versionName : "";
            }
        } catch (Exception ignored) {}

        JSArray keys = new JSArray();
        for (String k : SUPPORTED_PERMISSION_KEYS) {
            keys.put(k);
        }
        JSObject res = new JSObject();
        res.put("supportsDynamicPermissions", true);
        res.put("appVersionCode", (int) versionCode);
        res.put("appVersionName", versionName);
        res.put("sdkInt", Build.VERSION.SDK_INT);
        res.put("supportedKeys", keys);
        call.resolve(res);
    }

    @PluginMethod
    public void getFcmToken(PluginCall call) {
        Context ctx = getContext();
        try {
            FirebaseMessaging.getInstance().getToken().addOnCompleteListener(task -> {
                if (task.isSuccessful() && task.getResult() != null && !task.getResult().isEmpty()) {
                    String token = task.getResult();
                    if (ctx != null) {
                        ctx.getSharedPreferences(FieldTrackingService.PREFS_NAME, Context.MODE_PRIVATE)
                            .edit()
                            .putString(SpcFirebaseMessagingService.PREF_FCM_TOKEN, token)
                            .apply();
                    }
                    JSObject res = new JSObject();
                    res.put("token", token);
                    res.put("available", true);
                    call.resolve(res);
                    return;
                }
                String cached = ctx != null
                    ? ctx.getSharedPreferences(FieldTrackingService.PREFS_NAME, Context.MODE_PRIVATE)
                        .getString(SpcFirebaseMessagingService.PREF_FCM_TOKEN, "")
                    : "";
                JSObject res = new JSObject();
                res.put("token", cached);
                res.put("available", cached != null && !cached.isEmpty());
                call.resolve(res);
            });
        } catch (Exception e) {
            JSObject res = new JSObject();
            res.put("token", "");
            res.put("available", false);
            call.resolve(res);
        }
    }

    @PluginMethod
    public void checkModulePermissions(PluginCall call) {
        List<String> keys = extractRequestedKeys(call);
        JSObject result = buildModulePermissionSnapshot(keys);
        call.resolve(result);
    }

    @PluginMethod
    public void requestModulePermissions(PluginCall call) {
        Context ctx = getContext();
        if (ctx == null) {
            call.reject("Context is null");
            return;
        }

        List<String> keys = extractRequestedKeys(call);
        if (keys.isEmpty()) {
            call.resolve(buildModulePermissionSnapshot(keys));
            return;
        }

        SharedPreferences prefs = ctx.getSharedPreferences(FieldTrackingService.PREFS_NAME, Context.MODE_PRIVATE);
        Set<String> aliasesToRequest = new LinkedHashSet<>();

        for (String key : keys) {
            if (isLogicalPermissionGranted(ctx, key)) continue;
            if ("battery_unrestricted".equals(key)) continue;
            if ("background_location".equals(key)) continue; // Handled separately after foreground location
            String alias = resolveCapacitorAlias(key);
            if (alias != null && canRequestAliasDirectly(ctx, prefs, key)) {
                aliasesToRequest.add(alias);
                markPermissionAsked(prefs, key);
            }
        }

        // Handle foreground permissions first via Capacitor ActivityResultLauncher
        if (!aliasesToRequest.isEmpty()) {
            requestPermissionForAliases(aliasesToRequest.toArray(new String[0]), call, "modulePermissionsCallback");
            return;
        }

        // If foreground location is already granted and only background_location is pending
        if (keys.contains("background_location")
                && !isLogicalPermissionGranted(ctx, "background_location")
                && isLogicalPermissionGranted(ctx, "location")
                && Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                && canRequestAliasDirectly(ctx, prefs, "background_location")) {
            markPermissionAsked(prefs, "background_location");
            requestPermissionForAlias("background_location", call, "modulePermissionsCallback");
            return;
        }

        // If battery_unrestricted is requested and still restricted, launch exemption dialog
        if (keys.contains("battery_unrestricted") && !isLogicalPermissionGranted(ctx, "battery_unrestricted")) {
            triggerBatteryExemptionDialog(ctx);
        }

        call.resolve(buildModulePermissionSnapshot(keys));
    }

    @PermissionCallback
    private void modulePermissionsCallback(PluginCall call) {
        Context ctx = getContext();
        if (ctx == null) {
            call.reject("Context is null");
            return;
        }

        List<String> keys = extractRequestedKeys(call);
        SharedPreferences prefs = ctx.getSharedPreferences(FieldTrackingService.PREFS_NAME, Context.MODE_PRIVATE);

        // If background_location was also requested and foreground location just got granted, prompt once for background_location
        if (keys.contains("background_location")
                && !isLogicalPermissionGranted(ctx, "background_location")
                && isLogicalPermissionGranted(ctx, "location")
                && Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                && !prefs.getBoolean("dyn_bg_followup_done", false)
                && canRequestAliasDirectly(ctx, prefs, "background_location")) {
            prefs.edit().putBoolean("dyn_bg_followup_done", true).apply();
            markPermissionAsked(prefs, "background_location");
            requestPermissionForAlias("background_location", call, "modulePermissionsCallback");
            return;
        }

        prefs.edit().remove("dyn_bg_followup_done").apply();

        if (keys.contains("battery_unrestricted") && !isLogicalPermissionGranted(ctx, "battery_unrestricted")) {
            triggerBatteryExemptionDialog(ctx);
        }

        FieldDeviceStatusReporter.get(ctx).reportNow(true);
        call.resolve(buildModulePermissionSnapshot(keys));
    }

    private List<String> extractRequestedKeys(PluginCall call) {
        List<String> keys = new ArrayList<>();
        JSArray arr = call.getArray("permissions");
        if (arr == null) return keys;
        for (int i = 0; i < arr.length(); i++) {
            String raw = arr.optString(i, "").trim().toLowerCase();
            if (!raw.isEmpty() && !keys.contains(raw)) {
                keys.add(raw);
            }
        }
        return keys;
    }

    private String resolveCapacitorAlias(String key) {
        switch (key) {
            case "camera":
                return "camera";
            case "microphone":
                return "microphone";
            case "location":
                return "location";
            case "background_location":
                return Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q ? "background_location" : null;
            case "notifications":
                return Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU ? "notifications" : null;
            case "storage_media":
                return Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU ? "storage_media" : "storage_legacy";
            case "phone_call":
                return "phone_call";
            case "bluetooth":
                return Build.VERSION.SDK_INT >= Build.VERSION_CODES.S ? "bluetooth" : null;
            default:
                return null;
        }
    }

    private String[] androidPermissionsForKey(String key) {
        switch (key) {
            case "camera":
                return new String[] { Manifest.permission.CAMERA };
            case "microphone":
                return new String[] { Manifest.permission.RECORD_AUDIO };
            case "location":
                return new String[] { Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION };
            case "background_location":
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    return new String[] { Manifest.permission.ACCESS_BACKGROUND_LOCATION };
                }
                return new String[0];
            case "notifications":
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    return new String[] { Manifest.permission.POST_NOTIFICATIONS };
                }
                return new String[0];
            case "storage_media":
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    return new String[] { Manifest.permission.READ_MEDIA_IMAGES, Manifest.permission.READ_MEDIA_VIDEO };
                }
                return new String[] { Manifest.permission.READ_EXTERNAL_STORAGE };
            case "phone_call":
                return new String[] { Manifest.permission.CALL_PHONE };
            case "bluetooth":
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    return new String[] { Manifest.permission.BLUETOOTH_CONNECT };
                }
                return new String[0];
            default:
                return new String[0];
        }
    }

    private boolean isLogicalPermissionGranted(Context ctx, String key) {
        if ("location".equals(key)) {
            return hasLocationPermission();
        }
        if ("background_location".equals(key)) {
            return hasLocationPermission() && (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q
                || ContextCompat.checkSelfPermission(ctx, Manifest.permission.ACCESS_BACKGROUND_LOCATION) == PackageManager.PERMISSION_GRANTED);
        }
        if ("notifications".equals(key)) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
                return NotificationManagerCompat.from(ctx).areNotificationsEnabled();
            }
            return ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
                && NotificationManagerCompat.from(ctx).areNotificationsEnabled();
        }
        if ("battery_unrestricted".equals(key)) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return true;
            try {
                PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
                return pm == null || pm.isIgnoringBatteryOptimizations(ctx.getPackageName());
            } catch (Exception ignored) {
                return true;
            }
        }
        String[] perms = androidPermissionsForKey(key);
        if (perms.length == 0) return true;
        for (String p : perms) {
            if (ContextCompat.checkSelfPermission(ctx, p) != PackageManager.PERMISSION_GRANTED) {
                return false;
            }
        }
        return true;
    }

    private boolean canRequestAliasDirectly(Context ctx, SharedPreferences prefs, String key) {
        if ("battery_unrestricted".equals(key)) return true;
        String[] perms = androidPermissionsForKey(key);
        if (perms.length == 0) return false;
        boolean askedBefore = prefs.getBoolean("perm_asked_" + key, false);
        if (!askedBefore) return true;
        Activity act = getActivity();
        if (act == null) return false;
        for (String p : perms) {
            if (ContextCompat.checkSelfPermission(ctx, p) != PackageManager.PERMISSION_GRANTED
                    && ActivityCompat.shouldShowRequestPermissionRationale(act, p)) {
                return true;
            }
        }
        return false;
    }

    private void markPermissionAsked(SharedPreferences prefs, String key) {
        prefs.edit().putBoolean("perm_asked_" + key, true).apply();
    }

    private JSObject buildModulePermissionSnapshot(List<String> keys) {
        Context ctx = getContext();
        SharedPreferences prefs = ctx.getSharedPreferences(FieldTrackingService.PREFS_NAME, Context.MODE_PRIVATE);
        JSObject statuses = new JSObject();
        boolean allGranted = true;
        boolean requiresAppSettings = false;

        for (String key : keys) {
            boolean granted = isLogicalPermissionGranted(ctx, key);
            String state;
            boolean canRequestDirectly = false;
            if (granted) {
                state = "granted";
            } else if ("battery_unrestricted".equals(key)) {
                state = "prompt";
                canRequestDirectly = true;
            } else if (canRequestAliasDirectly(ctx, prefs, key)) {
                state = "prompt";
                canRequestDirectly = true;
            } else {
                state = "permanently_denied";
                requiresAppSettings = true;
            }
            if (!granted) allGranted = false;

            JSObject entry = new JSObject();
            entry.put("granted", granted);
            entry.put("state", state);
            entry.put("canRequestDirectly", canRequestDirectly);
            statuses.put(key, entry);
        }

        JSObject res = new JSObject();
        res.put("allGranted", allGranted);
        res.put("requiresAppSettings", requiresAppSettings);
        res.put("statuses", statuses);
        return res;
    }

    private void triggerBatteryExemptionDialog(Context ctx) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return;
        boolean opened = openIntentSafely(new Intent(
            Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
            Uri.parse("package:" + ctx.getPackageName())
        ));
        if (!opened) {
            openIntentSafely(new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS));
        }
    }

    private boolean hasLocationPermission() {
        Context ctx = getContext();
        return ContextCompat.checkSelfPermission(ctx, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
            || ContextCompat.checkSelfPermission(ctx, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    private boolean launchService(String action) {
        try {
            Context ctx = getContext();
            Intent intent = new Intent(ctx, FieldTrackingService.class);
            intent.setAction(action);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                ctx.startForegroundService(intent);
            } else {
                ctx.startService(intent);
            }
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    private void maybeRequestBackgroundPermissionOnce(SharedPreferences prefs) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q || getActivity() == null) return;
        if (ContextCompat.checkSelfPermission(getContext(), Manifest.permission.ACCESS_BACKGROUND_LOCATION) == PackageManager.PERMISSION_GRANTED) {
            return;
        }
        if (prefs.getBoolean("bg_perm_prompted", false)) return;
        prefs.edit().putBoolean("bg_perm_prompted", true).apply();
        try {
            ActivityCompat.requestPermissions(
                getActivity(),
                new String[]{ Manifest.permission.ACCESS_BACKGROUND_LOCATION },
                BG_PERM_REQ_CODE
            );
        } catch (Exception ignored) {}
    }

    private void maybeRequestBatteryExemptionOnce(SharedPreferences prefs) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M || getActivity() == null) return;
        Context ctx = getContext();
        try {
            PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
            if (pm != null && pm.isIgnoringBatteryOptimizations(ctx.getPackageName())) {
                return;
            }
        } catch (Exception ignored) {}

        if (prefs.getBoolean("battery_exemption_prompted", false)) return;
        prefs.edit().putBoolean("battery_exemption_prompted", true).apply();
        try {
            Intent intent = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
            intent.setData(Uri.parse("package:" + ctx.getPackageName()));
            openIntentSafely(intent);
        } catch (Exception ignored) {}
    }
}
