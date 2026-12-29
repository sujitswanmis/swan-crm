package com.supujacreations.workspace;

import java.util.*;
import org.junit.Test;
import static org.junit.Assert.*;

public class AttendanceDisciplineMonitorTest {
    private final AttendanceDisciplineMonitor monitor = new AttendanceDisciplineMonitor();
    private final List<String> events = new ArrayList<>();
    private final int[] limits = {3,10,15,25,30};
    private void sample(long seconds, long fix, int flags) {
        monitor.tick(seconds*1000, 1000000+seconds*1000, fix*1000, flags, limits, 3, true,
            (kind, reason, stage) -> events.add(kind+reason+stage));
    }
    @Test public void internetAloneDoesNotCountAsGpsOff() {
        for(int i=0;i<=1800;i+=25) sample(i,i,4);
        assertEquals(0,monitor.gpsMs);
        assertEquals(5,monitor.offlineStage);
        assertEquals(0,monitor.missingStage);
        assertTrue(events.contains("ALERTOFFLINE1"));
        sample(1825,1825,0);
        assertEquals(0,monitor.offlineStage);
    }
    @Test public void missingAndRecovery() {
        for(int i=0;i<=200;i+=20) sample(i,0,0);
        assertEquals(1,Collections.frequency(events,"ALERTMISSING1"));
        sample(220,220,0);
        assertFalse(monitor.missing);
        assertTrue(events.contains("FIX_RESTORED0"));
    }
    @Test public void permissionOverlapAndRepeatedToggles() {
        sample(0,0,1); sample(25,0,3); sample(50,0,2); sample(75,75,0);
        sample(100,75,1); sample(125,125,0); sample(150,125,1);
        assertEquals(3,monitor.count);
        assertEquals(100000L,monitor.gpsMs);
        assertEquals(1,Collections.frequency(events,"ALERTGPS3"));
        sample(500,0,1);
        assertEquals(100000L,monitor.gpsMs);
    }
    @Test public void clockAndRebootDoNotCreateViolations() {
        sample(200,200,1); sample(225,200,1);
        monitor.tick(250000, 99000000, 200000, 1, limits, 3, true,
            (kind,reason,stage)->events.add(kind));
        assertTrue(events.contains("CLOCK_CHANGED"));
        sample(2,2,0);
        assertTrue(events.contains("REBOOT0"));
        assertEquals(50000L,monitor.gpsMs);
    }
}
