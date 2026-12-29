package com.supujacreations.workspace;

import android.app.*;
import android.content.*;
import android.database.Cursor;
import android.database.sqlite.*;
import android.os.*;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import java.util.UUID;
import org.json.*;

/** Separate offline outbox, scoped by the signed-in user. Only called by the diagnostic executor. */
final class AttendanceAlertDbHelper extends SQLiteOpenHelper {
    private static final String CHANNEL = "spc_attendance_warnings";
    private static final int NOTICE = 18362;
    private final Context ctx;
    private final SharedPreferences prefs;
    private long afterRow;
    private String cursorOwner;

    AttendanceAlertDbHelper(Context context) {
        super(context, "attendance_alerts.db", null, 1);
        ctx = context.getApplicationContext();
        prefs = ctx.getSharedPreferences("attendance_alerts", Context.MODE_PRIVATE);
        if (!prefs.contains("installation")) prefs.edit().putString("installation", UUID.randomUUID().toString()).apply();
    }
    @Override public void onCreate(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE IF NOT EXISTS pending (id TEXT PRIMARY KEY, owner TEXT NOT NULL, payload TEXT NOT NULL)");
        db.execSQL("CREATE INDEX IF NOT EXISTS pending_owner ON pending(owner)");
    }
    @Override public void onUpgrade(SQLiteDatabase db, int from, int to) { onCreate(db); }

    static void stop(Context ctx) {
        ctx.getSharedPreferences("attendance_alerts", Context.MODE_PRIVATE).edit().remove("policy").apply();
        NotificationManagerCompat.from(ctx).cancel(NOTICE);
    }

    static void fix(Context ctx, String user, long at, boolean mock) {
        SharedPreferences p = ctx.getSharedPreferences("attendance_alerts", Context.MODE_PRIVATE);
        if (mock) p.edit().putBoolean("mock:" + user, true).apply();
        else if (at > p.getLong("fix:" + user, 0L)) p.edit().putLong("fix:" + user, at).apply();
    }

    private boolean post(String reason, int stage) {
        try {
            NotificationManager nm = (NotificationManager)ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null || !NotificationManagerCompat.from(ctx).areNotificationsEnabled()) return false;
            if (Build.VERSION.SDK_INT >= 26) {
                NotificationChannel c = new NotificationChannel(CHANNEL, "Attendance warnings", NotificationManager.IMPORTANCE_HIGH);
                c.enableVibration(true);
                nm.createNotificationChannel(c);
                if (nm.getNotificationChannel(CHANNEL).getImportance() == NotificationManager.IMPORTANCE_NONE) return false;
            }
            Intent open = ctx.getPackageManager().getLaunchIntentForPackage(ctx.getPackageName());
            if (open == null) return false;
            PendingIntent tap = PendingIntent.getActivity(ctx, NOTICE, open,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            String message = "GPS".equals(reason) ? "GPS aur location permission ON karein." :
                "OFFLINE".equals(reason) ? "Internet check karein. Pending records sync honge." :
                "Nayi location nahi mili. App khol kar GPS aur internet check karein.";
            nm.notify(NOTICE, new NotificationCompat.Builder(ctx, CHANNEL)
                .setSmallIcon(R.drawable.ic_stat_notification).setAutoCancel(true)
                .setPriority(NotificationCompat.PRIORITY_HIGH).setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
                .setContentTitle(stage == 5 ? "Attendance • Tracking review" : "Attendance alert " + stage + "/4")
                .setContentText(message).setStyle(new NotificationCompat.BigTextStyle().bigText(message))
                .setContentIntent(tap).build());
            return true;
        } catch (Exception blocked) { return false; }
    }

    private void store(String user, String duty, long time, String kind, String reason, int stage) {
        try {
            String id = UUID.randomUUID().toString();
            JSONObject ev = new JSONObject().put("id", id).put("attendanceId", duty)
                .put("time", time).put("kind", kind).put("stage", stage).put("reason", reason);
            getWritableDatabase().execSQL("INSERT INTO pending(id,owner,payload) VALUES (?,?,?)",
                new Object[]{id,user,ev.toString()});
        } catch (Exception e) { android.util.Log.w("Attendance", "Could not store tracking event"); }
    }

    private void evaluate(String user, JSONObject status) throws Exception {
        JSONObject policy = new JSONObject(prefs.getString("policy","{}"));
        if (!policy.optBoolean("active") || !user.equals(policy.optString("owner"))) return;
        long elapsed = SystemClock.elapsedRealtime();
        long anchor = policy.getLong("anchor");
        long time = policy.getLong("serverTime") + elapsed - anchor;
        if (elapsed < anchor || time >= policy.getLong("expires")) { stop(ctx); return; }
        String duty = policy.getString("attendanceId");
        long start = policy.getLong("sessionStart");
        String key = "monitor:" + user;
        JSONObject saved = new JSONObject(prefs.getString(key, "{}"));
        AttendanceDisciplineMonitor monitor = new AttendanceDisciplineMonitor();
        if (duty.equals(saved.optString("duty"))) {
            monitor.count = saved.optInt("count");
            monitor.gpsStage = saved.optInt("gpsStage");
            monitor.gpsMs = saved.optLong("gpsMs");
            if (start == saved.optLong("start")) {
                monitor.last = saved.optLong("last", -1);
                monitor.lastFix = saved.optLong("fix", -1);
                monitor.flags = saved.optInt("flags", -1);
                monitor.offlineSince = saved.optLong("offlineSince", -1);
                monitor.wallOffset = saved.optLong("wallOffset");
                monitor.offlineStage = saved.optInt("offlineStage");
                monitor.missingStage = saved.optInt("missingStage");
                monitor.missing = saved.optBoolean("missing");
            }
        }
        if (prefs.getBoolean("boot:" + user, false)) {
            monitor.resetSession();
            store(user, duty, time, "REBOOT", "", 0);
            prefs.edit().remove("boot:" + user).apply();
        }
        if (monitor.lastFix < 0) monitor.lastFix = Math.max(0L, elapsed - Math.max(0L,time - start));
        int flags = 0;
        if (!status.getBoolean("gpsProviderEnabled")) flags |= AttendanceDisciplineMonitor.GPS;
        if (!status.getBoolean("hasForegroundLocation")) flags |= AttendanceDisciplineMonitor.DENIED;
        if (!status.optBoolean("internetValidated")) flags |= AttendanceDisciplineMonitor.OFFLINE;
        if (!status.getBoolean("running")) flags |= AttendanceDisciplineMonitor.STOPPED;
        if (!status.getBoolean("hasBackgroundLocation")) flags |= AttendanceDisciplineMonitor.BACKGROUND;
        if (!status.optBoolean("batteryUnrestricted") || status.optBoolean("isPowerSaveMode")) flags |= AttendanceDisciplineMonitor.BATTERY;
        if (!NotificationManagerCompat.from(ctx).areNotificationsEnabled()) flags |= AttendanceDisciplineMonitor.NOTIFICATIONS;
        if (prefs.getBoolean("mock:" + user, false)) {
            store(user, duty, time, "MOCK_FLAG", "", 0);
            prefs.edit().remove("mock:" + user).apply();
        }
        int[] limits = new int[5];
        for (int i=0;i<5;i++) limits[i] = policy.getJSONArray("limits").getInt(i);
        long lastAck = prefs.getLong("ack:" + user, -1L);
        boolean offline = (flags & AttendanceDisciplineMonitor.OFFLINE) != 0 || elapsed - lastAck > 100000L;
        monitor.tick(elapsed, System.currentTimeMillis(), prefs.getLong("fix:" + user, -1L), flags,
            limits, policy.optInt("maxOff", 3), policy.optBoolean("missing"), (kind, reason, stage) -> {
                if ("ALERT".equals(kind)) {
                    // Online employee pushes are owned by the server. Use local fallback on loss of contact.
                    if (!offline) return;
                    kind = post(reason, stage) ? "LOCAL_POSTED" : "LOCAL_BLOCKED";
                }
                store(user, duty, time, kind, reason, stage);
            });
        JSONObject next = new JSONObject().put("duty",duty).put("start",start).put("last",monitor.last)
            .put("gpsMs",monitor.gpsMs).put("flags",monitor.flags).put("count",monitor.count)
            .put("offlineSince",monitor.offlineSince).put("fix",monitor.lastFix).put("wallOffset",monitor.wallOffset)
            .put("gpsStage",monitor.gpsStage).put("offlineStage",monitor.offlineStage)
            .put("missingStage",monitor.missingStage).put("missing",monitor.missing);
        prefs.edit().putString(key,next.toString()).apply();
    }

    JSONObject collect(String user, JSONObject status) throws Exception {
        evaluate(user,status);
        JSONArray events = new JSONArray();
        if (!user.equals(cursorOwner)) afterRow = 0;
        cursorOwner = user;
        try (Cursor c = getReadableDatabase().rawQuery(
            "SELECT payload,rowid FROM pending WHERE owner=? AND rowid>? ORDER BY rowid LIMIT 40",
            new String[]{user,Long.toString(afterRow)})) {
            while (c.moveToNext()) {
                events.put(new JSONObject(c.getString(0)));
                afterRow = c.getLong(1);
            }
        }
        if (events.length() < 40) afterRow = 0;
        return new JSONObject().put("installation", prefs.getString("installation","")).put("events",events);
    }

    void accept(String user, JSONObject response) throws Exception {
        if (response == null) return;
        JSONArray accepted = response.optJSONArray("accepted");
        if (accepted != null) {
            for (int i=0;i<accepted.length();i++) {
                getWritableDatabase().delete("pending","owner=? AND id=?",new String[]{user,accepted.getString(i)});
            }
        }
        if (!response.optBoolean("active")) { stop(ctx); return; }
        long elapsed = SystemClock.elapsedRealtime();
        response.put("anchor",elapsed).put("owner",user).remove("accepted");
        prefs.edit().putString("policy",response.toString()).putLong("ack:" + user,elapsed).apply();
    }
}
