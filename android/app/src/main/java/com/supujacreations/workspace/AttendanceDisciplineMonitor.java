package com.supujacreations.workspace;

/** Pure interval accounting. Inputs use elapsedRealtime, never the editable phone clock. */
final class AttendanceDisciplineMonitor {
    static final int GPS = 1, DENIED = 2, OFFLINE = 4, STOPPED = 8, BACKGROUND = 16,
        BATTERY = 32, NOTIFICATIONS = 64;
    static final String[][] EVENTS = {
        {"GPS_ON","GPS_OFF"}, {"PERM_RESTORED","PERM_DENIED"}, {"ONLINE","OFFLINE"},
        {"SERVICE_STARTED","SERVICE_STOPPED"}, {"BACKGROUND_RESTORED","BACKGROUND_LIMITED"},
        {"BATTERY_RESTORED","BATTERY_RESTRICTED"}, {"NOTIFICATIONS_ON","NOTIFICATIONS_OFF"}
    };
    interface Sink { void emit(String kind, String reason, int stage); }
    long last = -1, gpsMs, offlineSince = -1, lastFix = -1, wallOffset;
    int flags = -1, count, gpsStage, offlineStage, missingStage;
    boolean missing;
    private static int level(long elapsed, int[] limits) {
        int stage = 0;
        while (stage < limits.length && elapsed >= limits[stage] * 60000L) stage++;
        return stage;
    }
    void resetSession() {
        last = offlineSince = lastFix = -1;
        flags = -1;
        offlineStage = missingStage = 0;
        missing = false;
    }
    void tick(long now, long wall, long fix, int state, int[] limits, int maxOff, boolean detectGap, Sink sink) {
        if (last > now) {
            resetSession();
            sink.emit("REBOOT", "", 0);
        }
        if (last >= 0 && Math.abs(wall - now - wallOffset) > 120000L) sink.emit("CLOCK_CHANGED", "", 0);
        wallOffset = wall - now;
        int before = flags < 0 ? 0 : flags;
        for (int i = 0; i < EVENTS.length; i++) {
            int bit = 1 << i;
            if (((before ^ state) & bit) != 0) sink.emit(EVENTS[i][(state & bit) == 0 ? 0 : 1], "", 0);
        }
        boolean off = (state & (GPS | DENIED)) != 0;
        boolean wasOff = (before & (GPS | DENIED)) != 0;
        if (wasOff && last >= 0 && now - last <= 100000L) gpsMs += now - last;
        if (off && !wasOff) count++;
        if (lastFix < 0) lastFix = now;
        if (fix > lastFix && fix <= now) lastFix = fix;
        if ((state & OFFLINE) != 0) {
            if (offlineSince < 0) offlineSince = now;
        } else {
            offlineSince = -1;
            offlineStage = 0;
        }
        int gap = detectGap ? level(now - lastFix, limits) : 0;
        if (missing != (gap > 0)) {
            missing = gap > 0;
            sink.emit(missing ? "FIX_MISSING" : "FIX_RESTORED", "", 0);
        }
        if (gap == 0) missingStage = 0;
        int gps = Math.max(level(gpsMs, limits), count >= maxOff ? 3 : 0);
        int network = offlineSince < 0 || !detectGap ? 0 : level(now - offlineSince, limits);
        if (off && gps > gpsStage) {
            gpsStage = gps;
            sink.emit("ALERT", "GPS", gps);
        } else if (!off && gap > missingStage) {
            missingStage = gap;
            offlineStage = Math.max(offlineStage, network);
            sink.emit("ALERT", "MISSING", gap);
        } else if (!off && network > offlineStage && gap == 0) {
            offlineStage = network;
            sink.emit("ALERT", "OFFLINE", network);
        }
        flags = state;
        last = now;
    }
}
