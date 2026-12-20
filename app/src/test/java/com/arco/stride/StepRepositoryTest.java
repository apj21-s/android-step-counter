package com.arco.stride;

import static org.junit.Assert.assertEquals;

import android.content.Context;
import android.content.SharedPreferences;

import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 34)
public class StepRepositoryTest {
    private static final ZoneId KOLKATA = ZoneId.of("Asia/Kolkata");      // UTC+5:30
    private static final ZoneId KATHMANDU = ZoneId.of("Asia/Kathmandu");  // UTC+5:45
    private static final ZoneId NEW_YORK = ZoneId.of("America/New_York"); // DST
    private StepRepository repo;

    @Before public void setUp() {
        repo = new StepRepository(RuntimeEnvironment.getApplication(), null);   // in-memory database
    }

    private static long at(String localDateTime, ZoneId zone) {
        return LocalDateTime.parse(localDateTime).atZone(zone).toInstant().toEpochMilli();
    }

    @Test public void repeatedSyncsDoNotChangeTotals() {
        long from = at("2026-11-05T00:00", KOLKATA), to = at("2026-11-06T00:00", KOLKATA);
        long[] starts = {at("2026-11-05T08:00", KOLKATA), at("2026-11-05T08:15", KOLKATA), at("2026-11-05T18:30", KOLKATA)};
        long[] steps = {400, 350, 1200};
        for (int i = 0; i < 5; i++) repo.replaceRange("recording", from, to, starts, steps, KOLKATA, 1000 + i);
        assertEquals(1950, repo.day("2026-11-05"));
        // a later sync with a bigger value for one bucket replaces it, it does not add
        repo.replaceRange("recording", from, to, starts, new long[]{400, 360, 1200}, KOLKATA, 2000);
        assertEquals(1960, repo.day("2026-11-05"));
    }

    @Test public void vehicleStepsAreTakenOffNeverBelowZero() {
        long from = at("2026-11-05T00:00", KOLKATA), to = at("2026-11-06T00:00", KOLKATA);
        long bus = at("2026-11-05T09:00", KOLKATA);
        repo.replaceRange("recording", from, to, new long[]{bus, at("2026-11-05T10:00", KOLKATA)}, new long[]{300, 500}, KOLKATA, 1);
        repo.addMinus(bus + 60_000, 120, KOLKATA, 2);           // 120 fake chip steps on the bus
        assertEquals(680, repo.day("2026-11-05"));
        assertEquals(180, repo.hours(LocalDate.parse("2026-11-05"), KOLKATA)[9]);
        repo.addMinus(bus + 120_000, 1000, KOLKATA, 3);         // more than the bucket holds: bucket is 0, not negative
        assertEquals(500, repo.day("2026-11-05"));
        // a later sync of the same bucket keeps the subtraction
        repo.replaceRange("recording", from, to, new long[]{bus, at("2026-11-05T10:00", KOLKATA)}, new long[]{310, 500}, KOLKATA, 4);
        assertEquals(500, repo.day("2026-11-05"));
        assertEquals(0, repo.changedForHealth(from).stream().filter(b -> b[0] == bus).findFirst().get()[1]);
    }

    @Test public void counterReadingKnowsWhenThePreviousOneWasTaken() {
        long t0 = at("2026-12-20T08:00", KOLKATA), t1 = at("2026-12-20T09:00", KOLKATA), boot = at("2026-12-20T07:00", KOLKATA);
        assertEquals(-1, repo.counterReading(5000, 7, t0, boot)[0]);           // no previous reading
        long[] r = repo.counterReading(5600, 7, t1, boot);
        assertEquals(600, r[0]);
        assertEquals(t0, r[1]);
        r = repo.counterReading(40, 8, t1 + 60_000, boot);                       // rebooted: steps since boot
        assertEquals(40, r[0]);
        assertEquals(boot, r[1]);
    }

    @Test public void lateBatchIsSpreadNotPiledIntoOneBucket() {
        long from = at("2026-12-20T08:00", KOLKATA), to = at("2026-12-20T09:00", KOLKATA);
        // Google has the walk spread evenly over the hour; the chip batch arrives at 09:00
        long[] starts = {from, from + 900_000, from + 1_800_000, from + 2_700_000};
        repo.replaceRange("recording", from, to, starts, new long[]{250, 250, 250, 250}, KOLKATA, 1);
        repo.addSpread("counter", from, to, 1000, KOLKATA, 2);
        assertEquals(1000, repo.day("2026-12-20"));                                // largest per bucket, not 1000 + piled 1000
        repo.addSpread("counter", to, to + 60_000, 30, KOLKATA, 3);                // short gap: one bucket
        assertEquals(1030, repo.day("2026-12-20"));
    }

    @Test public void topUpAddsOnTopOfTheChipInsteadOfCompetingWithIt() {
        long b1 = at("2026-12-20T08:00", KOLKATA), b2 = b1 + StepRepository.BUCKET_MS;
        // one walk across a bucket boundary: Google splits it 600/400, motion found 50 extra steps
        repo.replaceRange("recording", b1, b2 + StepRepository.BUCKET_MS, new long[]{b1, b2}, new long[]{600, 400}, KOLKATA, 1);
        repo.addSteps("topup", b1, 20, KOLKATA, 2);
        repo.addSteps("topup", b2, 30, KOLKATA, 2);
        assertEquals(1050, repo.day("2026-12-20"));
        // the old rule with full motion counts (400/650) gave 600 + 650 = 1250; old rows keep that rule
        repo.addSteps("boost", b2, 650, KOLKATA, 3);
        assertEquals(600 + 20 + 650 + 30, repo.day("2026-12-20"));
    }

    @Test public void sourceTotalSumsOneSourceInRange() {
        long from = at("2026-12-20T00:00", KOLKATA), to = at("2026-12-21T00:00", KOLKATA);
        repo.replaceRange("recording", from, to, new long[]{from, from + 900_000}, new long[]{100, 200}, KOLKATA, 1);
        repo.addSteps("counter", from, 999, KOLKATA, 2);
        assertEquals(300, repo.sourceTotal("recording", from, to));
    }

    @Test public void counterResetAfterReboot() {
        assertEquals(0, repo.counterDelta(5000, 7));      // first reading: nothing to add yet
        assertEquals(120, repo.counterDelta(5120, 7));
        assertEquals(0, repo.counterDelta(5120, 7));      // same value again
        assertEquals(30, repo.counterDelta(30, 8));       // rebooted: counter restarted, 30 steps since boot
        assertEquals(15, repo.counterDelta(45, 8));
        assertEquals(9000, repo.counterDelta(9000, 9));   // rebooted and already walked more than before
        assertEquals(10, repo.counterDelta(10, -1));      // boot count unknown: value went down = reboot
    }

    @Test public void halfHourZoneDayBoundary() {
        // 23:45 and 00:00 local in India are different days, though only 15 minutes apart
        repo.addSteps("counter", at("2026-11-05T23:50", KOLKATA), 100, KOLKATA, 1);
        repo.addSteps("counter", at("2026-11-06T00:05", KOLKATA), 40, KOLKATA, 1);
        assertEquals(100, repo.day("2026-11-05"));
        assertEquals(40, repo.day("2026-11-06"));
        assertEquals(at("2026-11-06T00:00", KOLKATA), StepRepository.bucketStart(at("2026-11-06T00:05", KOLKATA)));
    }

    @Test public void quarterHourZoneDayBoundary() {
        repo.addSteps("counter", at("2026-11-05T23:59", KATHMANDU), 7, KATHMANDU, 1);
        repo.addSteps("counter", at("2026-11-06T00:00", KATHMANDU), 9, KATHMANDU, 1);
        assertEquals(7, repo.day("2026-11-05"));
        assertEquals(9, repo.day("2026-11-06"));
    }

    @Test public void dstDaysHave23And25Hours() {
        assertEquals(23, repo.hours(LocalDate.parse("2026-03-08"), NEW_YORK).length);   // clocks go forward
        assertEquals(25, repo.hours(LocalDate.parse("2026-11-01"), NEW_YORK).length);   // clocks go back
        // 01:30 happens twice on the fall-back day; both count, in different hours
        long first = LocalDateTime.parse("2026-11-01T01:30").atZone(NEW_YORK).withEarlierOffsetAtOverlap().toInstant().toEpochMilli();
        long second = LocalDateTime.parse("2026-11-01T01:30").atZone(NEW_YORK).withLaterOffsetAtOverlap().toInstant().toEpochMilli();
        repo.addSteps("counter", first, 50, NEW_YORK, 1);
        repo.addSteps("counter", second, 70, NEW_YORK, 1);
        assertEquals(120, repo.day("2026-11-01"));
        long[] h = repo.hours(LocalDate.parse("2026-11-01"), NEW_YORK);
        assertEquals(50, h[1]);
        assertEquals(70, h[2]);
    }

    @Test public void timezoneChangeBetweenSyncsDoesNotDoubleCount() {
        long from = at("2026-11-05T00:00", KOLKATA), to = from + 24 * 3_600_000L;
        long[] starts = {at("2026-11-05T10:00", KOLKATA)};
        repo.replaceRange("recording", from, to, starts, new long[]{800}, KOLKATA, 1);
        // the same Play services data read again after travelling to Kathmandu
        repo.replaceRange("recording", from, to, starts, new long[]{800}, KATHMANDU, 2);
        long total = 0;
        for (long v : repo.daysFrom("2026-11-01").values()) total += v;
        assertEquals(800, total);
    }

    @Test public void sourceSwitchMidDayTakesLargerPerBucketNeverSum() {
        long from = at("2026-11-05T00:00", KOLKATA), to = from + 24 * 3_600_000L;
        // morning from the Recording API
        repo.replaceRange("recording", from, to, new long[]{at("2026-11-05T09:00", KOLKATA), at("2026-11-05T12:00", KOLKATA)},
                new long[]{1000, 300}, KOLKATA, 1);
        // Play services went away: the phone counter takes over from 12:00 (same 12:00 bucket overlaps)
        repo.addSteps("counter", at("2026-11-05T12:05", KOLKATA), 280, KOLKATA, 2);
        repo.addSteps("counter", at("2026-11-05T15:00", KOLKATA), 500, KOLKATA, 2);
        assertEquals(1000 + 300 + 500, repo.day("2026-11-05"));      // 12:00 bucket: max(300, 280), not 580
        // Max accuracy found more steps in the 09:00 bucket: max(1000, 1150)
        repo.addSteps("boost", at("2026-11-05T09:10", KOLKATA), 1150, KOLKATA, 3);
        assertEquals(1150 + 300 + 500, repo.day("2026-11-05"));
        assertEquals("boost", repo.daySource("2026-11-05"));
    }

    @Test public void legacyHistoryMigratesWithoutDoubleCounting() {
        Context c = RuntimeEnvironment.getApplication();
        SharedPreferences p = c.getSharedPreferences("test-legacy", Context.MODE_PRIVATE);
        p.edit().putString("history", "{\"2026-11-03\": 6400, \"2026-11-04\": 9100}")
                .putString("day", "2026-11-05").putLong("steps", 2500).apply();
        repo.migrateLegacy(p);
        repo.migrateLegacy(p);                                        // runs only once
        assertEquals(6400, repo.day("2026-11-03"));
        assertEquals(9100, repo.day("2026-11-04"));
        assertEquals(2500, repo.day("2026-11-05"));
        // today the Recording API also has those same steps (and a few more): larger wins, no sum
        long from = at("2026-11-05T00:00", KOLKATA);
        repo.replaceRange("recording", from, from + 86_400_000L, new long[]{at("2026-11-05T08:00", KOLKATA)}, new long[]{2600}, KOLKATA, 5);
        assertEquals(2600, repo.day("2026-11-05"));
    }
}
