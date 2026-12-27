package com.arco.stride;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;

import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;

import java.time.LocalDate;
import java.time.ZoneId;
import java.util.HashMap;
import java.util.Map;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 34)
public class UsualTest {
    private static final LocalDate SUNDAY = LocalDate.parse("2026-12-27");
    private final Map<LocalDate, long[]> q = new HashMap<>();

    /** `steps` walked between 8:00 and 8:15. */
    private void day(LocalDate d, long steps) {
        long[] a = new long[Usual.SLOTS];
        a[32] = steps;
        q.put(d, a);
    }

    @Test public void medianOfTheSameWeekday() {
        day(SUNDAY.minusWeeks(1), 4000);
        day(SUNDAY.minusWeeks(2), 5000);
        day(SUNDAY.minusWeeks(3), 30000);                 // one long hike doesn't move it
        for (int i = 1; i <= 6; i++) day(SUNDAY.minusDays(i), 9000);
        Usual u = Usual.of(q, SUNDAY);
        assertEquals("Sunday", u.name);
        assertEquals(3, u.days);
        assertEquals(0, u.at(8 * 60));
        assertEquals(2500, u.at(8 * 60 + 7) + 167, 1);    // 7 of 15 minutes in: 2333
        assertEquals(5000, u.at(8 * 60 + 15));
        assertEquals(5000, u.at(24 * 60));
    }

    @Test public void fallsBackToRecentDaysThenNothing() {
        day(SUNDAY.minusWeeks(1), 4000);
        day(SUNDAY.minusWeeks(2), 0);                     // feed was down: not a real Sunday
        day(SUNDAY.minusWeeks(3), 499);
        for (int i = 1; i <= 3; i++) day(SUNDAY.minusDays(i), 8000);
        assertNull(Usual.of(q, SUNDAY));                  // 4 usable days
        day(SUNDAY.minusDays(4), 8000);
        assertEquals("day", Usual.of(q, SUNDAY).name);
        assertEquals(8000, Usual.of(q, SUNDAY).at(600));
    }

    @Test public void todayAndOldDaysAreIgnored() {
        day(SUNDAY, 9000);
        for (int i = 9; i <= 14; i++) day(SUNDAY.minusWeeks(i), 9000);
        assertNull(Usual.of(q, SUNDAY));
    }

    @Test public void quartersComeFromStoredBucketsInLocalTime() {
        for (String z : new String[]{"Asia/Kolkata", "Asia/Kathmandu", "America/New_York"}) {
            ZoneId zone = ZoneId.of(z);
            StepRepository repo = new StepRepository(RuntimeEnvironment.getApplication(), null);
            LocalDate d = SUNDAY.minusWeeks(1);
            long from = StepRepository.midnight(d, zone), to = StepRepository.midnight(d.plusDays(1), zone);
            long at = d.atTime(18, 30).atZone(zone).toInstant().toEpochMilli();
            repo.replaceRange("recording", from, to, new long[]{at}, new long[]{700}, zone, 1);
            repo.addMinus(at, 100, zone, 2);              // vehicle steps stay out
            assertEquals(z, 600, repo.quarters(d, SUNDAY, zone).get(d)[74]);
            repo.close();
        }
    }
}
