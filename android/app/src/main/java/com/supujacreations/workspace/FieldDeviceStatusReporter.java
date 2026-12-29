package com.supujacreations.workspace;

import android.Manifest;
import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.location.LocationManager;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.wifi.WifiInfo;
import android.net.wifi.WifiManager;
import android.os.BatteryManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.telephony.CellSignalStrength;
import android.telephony.SignalStrength;
import android.telephony.TelephonyManager;
import java.util.List;
import androidx.core.content.ContextCompat;
import androidx.core.content.pm.PackageInfoCompat;
import androidx.core.location.LocationManagerCompat;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import org.json.JSONArray;
import org.json.JSONObject;

/** Permission/connectivity diagnostics only. Never requests a fix or reads/writes the GPS queue. */
public final class FieldDeviceStatusReporter {
    private static final long HEARTBEAT_MS = 25000L;
    private static final long BACKGROUND_PERIOD_MS = 15 * 60 * 1000L;
    private static final int STATUS_JOB_ID = 9402;
    private static FieldDeviceStatusReporter instance;
    private final Context context;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final AtomicBoolean queued = new AtomicBoolean(false);
    private boolean foreground;
    private long lastSentMs;
    private String lastSignature = "";
    private String lastScope = "";
    private AttendanceAlertDbHelper alerts;
    private long lastIntegrityRequest;

    public static synchronized FieldDeviceStatusReporter get(Context context) {
        if (instance == null) instance = new FieldDeviceStatusReporter(context.getApplicationContext());
        return instance;
    }

    private FieldDeviceStatusReporter(Context context) { this.context = context; }

    private SharedPreferences preferences() {
        return context.getSharedPreferences(FieldTrackingService.PREFS_NAME, Context.MODE_PRIVATE);
    }

    private boolean configured() {
        SharedPreferences prefs = preferences();
        return prefs.getBoolean("enabled", false) && !prefs.getString("userId", "").isEmpty()
            && !prefs.getString("token", "").isEmpty() && !prefs.getString("endpointUrl", "").isEmpty();
    }

    private String scope() {
        SharedPreferences prefs = preferences();
        return prefs.getString("userId", "") + ":" + prefs.getString("company", "") + ":" + prefs.getString("token", "");
    }

    private final Runnable foregroundTick = new Runnable() {
        @Override public void run() {
            if (!foreground) return;
            reportNow(false);
            main.postDelayed(this, HEARTBEAT_MS);
        }
    };

    public void onForeground() {
        foreground = true;
        main.removeCallbacks(foregroundTick);
        ensureScheduled();
        reportNow(true);
        main.postDelayed(foregroundTick, HEARTBEAT_MS);
    }

    public void onBackground() {
        foreground = false;
        main.removeCallbacks(foregroundTick);
        reportNow(true);
    }

    public void credentialsChanged() {
        ensureScheduled();
        reportNow(true);
    }

    public void ensureScheduled() {
        if (!configured()) return;
        try {
            JobScheduler scheduler = (JobScheduler) context.getSystemService(Context.JOB_SCHEDULER_SERVICE);
            if (scheduler == null) return;
            ComponentName service = new ComponentName(context, FieldDeviceStatusJobService.class);
            JobInfo pending = scheduler.getPendingJob(STATUS_JOB_ID);
            if (pending != null && service.equals(pending.getService()) && pending.isPeriodic()) return;
            scheduler.schedule(new JobInfo.Builder(STATUS_JOB_ID, service)
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .setPeriodic(BACKGROUND_PERIOD_MS)
                .setPersisted(true)
                .build());
        } catch (Exception ignored) { /* Foreground reporting remains independent of scheduler availability. */ }
    }

    public void stop() {
        foreground = false;
        main.removeCallbacks(foregroundTick);
        try {
            JobScheduler scheduler = (JobScheduler) context.getSystemService(Context.JOB_SCHEDULER_SERVICE);
            if (scheduler != null) scheduler.cancel(STATUS_JOB_ID);
        } catch (Exception ignored) {}
    }

    public static final class NetworkSnapshot {
        public final boolean available;
        public final boolean validated;
        public final String type; // "wifi" | "mobile" | "ethernet" | "vpn" | "other" | "offline"
        public final int signalBars; // 0..4, or -1 if unknown
        public final int signalDbm;  // dBm, or Integer.MIN_VALUE if unknown

        public NetworkSnapshot(boolean available, boolean validated, String type, int signalBars, int signalDbm) {
            this.available = available;
            this.validated = validated;
            this.type = type;
            this.signalBars = signalBars;
            this.signalDbm = signalDbm;
        }
    }

    public static final class BatterySnapshot {
        public final int pct; // 0..100, or -1 if unknown
        public final boolean isCharging;
        public final String chargingType; // "ac" | "usb" | "wireless" | "dock" | "none"
        public final boolean isPowerSave;

        public BatterySnapshot(int pct, boolean isCharging, String chargingType, boolean isPowerSave) {
            this.pct = pct;
            this.isCharging = isCharging;
            this.chargingType = chargingType;
            this.isPowerSave = isPowerSave;
        }
    }

    private static int rssiToBars(int dbm) {
        if (dbm >= -55) return 4;
        if (dbm >= -67) return 3;
        if (dbm >= -76) return 2;
        if (dbm >= -85) return 1;
        return 0;
    }

    @SuppressWarnings("deprecation")
    public static NetworkSnapshot readNetworkSnapshot(Context ctx) {
        if (ctx == null) return new NetworkSnapshot(false, false, "offline", 0, Integer.MIN_VALUE);
        try {
            ConnectivityManager cm = (ConnectivityManager) ctx.getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm == null) return new NetworkSnapshot(false, false, "offline", 0, Integer.MIN_VALUE);
            Network net = cm.getActiveNetwork();
            if (net == null) return new NetworkSnapshot(false, false, "offline", 0, Integer.MIN_VALUE);
            NetworkCapabilities caps = cm.getNetworkCapabilities(net);
            if (caps == null) return new NetworkSnapshot(false, false, "offline", 0, Integer.MIN_VALUE);

            boolean available = caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET);
            boolean validated = available && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED);
            if (!available) return new NetworkSnapshot(false, false, "offline", 0, Integer.MIN_VALUE);

            String type = "other";
            int bars = -1;
            int dbm = Integer.MIN_VALUE;

            if (caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) {
                type = "wifi";
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    int capRssi = caps.getSignalStrength();
                    if (capRssi != NetworkCapabilities.SIGNAL_STRENGTH_UNSPECIFIED && capRssi < 0 && capRssi > -140) {
                        dbm = capRssi;
                        bars = rssiToBars(dbm);
                    }
                    if (dbm == Integer.MIN_VALUE && caps.getTransportInfo() instanceof WifiInfo) {
                        int infoRssi = ((WifiInfo) caps.getTransportInfo()).getRssi();
                        if (infoRssi < 0 && infoRssi > -140 && infoRssi != -127) {
                            dbm = infoRssi;
                            bars = rssiToBars(dbm);
                        }
                    }
                }
                if (dbm == Integer.MIN_VALUE) {
                    try {
                        WifiManager wm = (WifiManager) ctx.getApplicationContext().getSystemService(Context.WIFI_SERVICE);
                        if (wm != null) {
                            WifiInfo wi = wm.getConnectionInfo();
                            if (wi != null) {
                                int infoRssi = wi.getRssi();
                                if (infoRssi < 0 && infoRssi > -140 && infoRssi != -127) {
                                    dbm = infoRssi;
                                    bars = rssiToBars(dbm);
                                }
                            }
                        }
                    } catch (Exception ignored) {}
                }
            } else if (caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR)) {
                type = "mobile";
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                    try {
                        TelephonyManager tm = (TelephonyManager) ctx.getSystemService(Context.TELEPHONY_SERVICE);
                        SignalStrength ss = tm != null ? tm.getSignalStrength() : null;
                        if (ss != null) {
                            int lvl = ss.getLevel();
                            if (lvl >= 0 && lvl <= 4) bars = lvl;
                            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                                List<CellSignalStrength> list = ss.getCellSignalStrengths();
                                if (list != null) {
                                    for (CellSignalStrength css : list) {
                                        if (css == null) continue;
                                        int cDbm = css.getDbm();
                                        if (cDbm >= -145 && cDbm <= -30) {
                                            dbm = cDbm;
                                            break;
                                        }
                                    }
                                }
                            }
                        }
                    } catch (Exception ignored) {}
                }
            } else if (caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)) {
                type = "ethernet";
                bars = 4;
            } else if (caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN)) {
                type = "vpn";
            }

            return new NetworkSnapshot(available, validated, type, bars, dbm);
        } catch (Exception ignored) {
            return new NetworkSnapshot(false, false, "offline", 0, Integer.MIN_VALUE);
        }
    }

    public static BatterySnapshot readBatterySnapshot(Context ctx) {
        int pct = -1;
        boolean charging = false;
        String chargingType = "none";
        boolean powerSave = false;
        if (ctx == null) return new BatterySnapshot(pct, charging, chargingType, powerSave);
        try {
            PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
            if (pm != null) powerSave = pm.isPowerSaveMode();
        } catch (Exception ignored) {}
        try {
            Intent batIntent = ctx.registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
            if (batIntent != null) {
                int level = batIntent.getIntExtra(BatteryManager.EXTRA_LEVEL, -1);
                int scale = batIntent.getIntExtra(BatteryManager.EXTRA_SCALE, -1);
                if (level >= 0 && scale > 0) pct = Math.max(0, Math.min(100, Math.round((level * 100f) / scale)));
                int status = batIntent.getIntExtra(BatteryManager.EXTRA_STATUS, -1);
                charging = status == BatteryManager.BATTERY_STATUS_CHARGING || status == BatteryManager.BATTERY_STATUS_FULL;
                int plugged = batIntent.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0);
                if (plugged == BatteryManager.BATTERY_PLUGGED_AC) chargingType = "ac";
                else if (plugged == BatteryManager.BATTERY_PLUGGED_USB) chargingType = "usb";
                else if (plugged == BatteryManager.BATTERY_PLUGGED_WIRELESS) chargingType = "wireless";
                else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE && plugged == BatteryManager.BATTERY_PLUGGED_DOCK) chargingType = "dock";
            }
        } catch (Exception ignored) {}
        return new BatterySnapshot(pct, charging, chargingType, powerSave);
    }

    public JSONObject snapshot() throws Exception {
        boolean hasForeground = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
            || ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
        boolean hasBackground = hasForeground && (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q
            || ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_BACKGROUND_LOCATION) == PackageManager.PERMISSION_GRANTED);
        LocationManager manager = (LocationManager) context.getSystemService(Context.LOCATION_SERVICE);
        if (manager == null) throw new IllegalStateException("Location switch status unavailable");
        @SuppressWarnings("deprecation")
        PackageInfo info = context.getPackageManager().getPackageInfo(context.getPackageName(), 0);
        JSONObject status = new JSONObject();
        status.put("capturedAtMs", System.currentTimeMillis());
        status.put("hasForegroundLocation", hasForeground);
        status.put("hasBackgroundLocation", hasBackground);
        status.put("gpsProviderEnabled", LocationManagerCompat.isLocationEnabled(manager));
        status.put("running", FieldTrackingService.isServiceRunning);
        status.put("appVersionCode", PackageInfoCompat.getLongVersionCode(info));
        status.put("appVersionName", info.versionName);
        PowerManager pm = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
        boolean isUnrestricted = pm != null && (Build.VERSION.SDK_INT < Build.VERSION_CODES.M || pm.isIgnoringBatteryOptimizations(context.getPackageName()));
        BatterySnapshot bat = readBatterySnapshot(context);
        NetworkSnapshot net = readNetworkSnapshot(context);
        status.put("isPowerSaveMode", bat.isPowerSave);
        status.put("batteryUnrestricted", isUnrestricted);
        if (bat.pct >= 0) status.put("batteryPct", bat.pct);
        status.put("isCharging", bat.isCharging);
        status.put("chargingType", bat.chargingType);
        status.put("networkType", net.type);
        status.put("internetValidated", net.validated);
        if (net.signalBars >= 0) status.put("signalBars", net.signalBars);
        if (net.signalDbm != Integer.MIN_VALUE) status.put("signalDbm", net.signalDbm);
        return status;
    }

    private String signature(JSONObject status) {
        return status.optBoolean("hasForegroundLocation") + ":" + status.optBoolean("hasBackgroundLocation")
            + ":" + status.optBoolean("gpsProviderEnabled") + ":" + status.optBoolean("running")
            + ":" + status.optBoolean("isPowerSaveMode") + ":" + status.optBoolean("batteryUnrestricted")
            + ":" + status.optString("networkType", "") + ":" + status.optInt("signalBars", -1)
            + ":" + status.optBoolean("isCharging") + ":" + status.optBoolean("internetValidated");
    }

    public synchronized boolean statusDue(JSONObject status) {
        return !scope().equals(lastScope) || System.currentTimeMillis() - lastSentMs >= HEARTBEAT_MS
            || !signature(status).equals(lastSignature);
    }

    public synchronized void markAccepted(JSONObject status) {
        lastSentMs = System.currentTimeMillis();
        lastSignature = signature(status);
        lastScope = scope();
    }

    public void reportNow(boolean force) { reportNow(force, null); }

    // Completion is posted to the main thread so JobService never finishes before onStartJob returns.
    public void reportNow(boolean force, Runnable completion) {
        if (!queued.compareAndSet(false, true)) {
            if (completion != null) main.post(completion);
            return;
        }
        try {
            executor.execute(() -> {
                try { sendStatus(force); }
                finally {
                    queued.set(false);
                    if (completion != null) main.post(completion);
                }
            });
        } catch (Exception ignored) {
            queued.set(false);
            if (completion != null) main.post(completion);
        }
    }

    private boolean networkAvailable() {
        try {
            ConnectivityManager manager = (ConnectivityManager) context.getSystemService(Context.CONNECTIVITY_SERVICE);
            Network network = manager != null ? manager.getActiveNetwork() : null;
            NetworkCapabilities caps = network != null ? manager.getNetworkCapabilities(network) : null;
            return caps != null && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET);
        } catch (Exception ignored) { return false; }
    }

    private void sendStatus(boolean force) {
        HttpURLConnection connection = null;
        try {
            if (!configured()) return;
            String requestScope = scope();
            JSONObject status = snapshot();
            SharedPreferences prefs = preferences();
            String owner = prefs.getString("userId", "");
            JSONObject integrity = null;
            try {
                if (alerts == null) alerts = new AttendanceAlertDbHelper(context);
                integrity = alerts.collect(owner, status);
            } catch (Exception ignored) { /* Attendance must never interrupt health reporting. */ }
            if (!networkAvailable()) return;
            long elapsed = android.os.SystemClock.elapsedRealtime();
            if (!force && !statusDue(status) && elapsed - lastIntegrityRequest < HEARTBEAT_MS) return;
            String token = prefs.getString("token", "");
            String endpoint = prefs.getString("endpointUrl", "");
            // stopTracking/account changes must not schedule new diagnostic uploads for the old identity.
            if (!configured() || !requestScope.equals(scope())) return;
            JSONObject body = new JSONObject();
            body.put("token", token);
            body.put("pings", new JSONArray());
            body.put("deviceStatus", status);
            if (integrity != null) body.put("integrity", integrity);
            connection = (HttpURLConnection) new URL(endpoint.replaceAll("/+$", "") + "/api/field-force/telemetry").openConnection();
            connection.setRequestMethod("POST");
            connection.setConnectTimeout(10000);
            connection.setReadTimeout(15000);
            connection.setDoOutput(true);
            connection.setRequestProperty("Content-Type", "application/json; charset=UTF-8");
            connection.setRequestProperty("Authorization", "Bearer " + token);
            try (OutputStream stream = connection.getOutputStream()) {
                stream.write(body.toString().getBytes(StandardCharsets.UTF_8));
            }
            int code = connection.getResponseCode();
            if (code >= 200 && code < 300) {
                StringBuilder response = new StringBuilder();
                try (BufferedReader reader = new BufferedReader(new InputStreamReader(connection.getInputStream(), StandardCharsets.UTF_8))) {
                    String line;
                    while ((line = reader.readLine()) != null) response.append(line);
                }
                JSONObject result = new JSONObject(response.toString());
                if (configured() && requestScope.equals(scope())) {
                    if (result.optBoolean("statusAccepted", false)) markAccepted(status);
                    if (alerts != null && result.has("integrity")) {
                        alerts.accept(owner, result.optJSONObject("integrity"));
                        lastIntegrityRequest = elapsed;
                    }
                }
            }
        } catch (Exception ignored) { /* Retry current state on resume, the next tick or a scheduled job. */ }
        finally { if (connection != null) connection.disconnect(); }
    }
}
