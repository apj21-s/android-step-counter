package com.arco.stride;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

import java.time.ZonedDateTime;

public class NudgeTest {
    private static ZonedDateTime t(String s) { return ZonedDateTime.parse("2026-12-" + s + "+05:30"); }

    @Test public void onlyWhenAShortWalkFinishesTheGoal() {
        assertTrue(Nudge.close(7100, 8000));
        assertTrue(Nudge.close(6500, 8000));
        assertFalse(Nudge.close(6499, 8000));
        assertFalse(Nudge.close(8000, 8000));
        assertFalse(Nudge.close(9000, 8000));
        assertEquals(9, Nudge.minutes(900));
        assertEquals(1, Nudge.minutes(20));
    }

    @Test public void checksEveryHalfHourFromTheChosenHour() {
        assertEquals(t("27T19:00:00"), Nudge.next(t("27T08:12:00"), 19, false));
        assertEquals(t("27T19:32:00"), Nudge.next(t("27T19:02:00"), 19, false));
        assertEquals(t("27T21:30:00"), Nudge.next(t("27T21:00:00"), 19, false));
        assertEquals(t("28T19:00:00"), Nudge.next(t("27T21:01:00"), 19, false));
        assertEquals(t("28T19:00:00"), Nudge.next(t("27T23:50:00"), 19, false));
    }

    @Test public void onceSentWaitsForTomorrow() {
        assertEquals(t("28T19:00:00"), Nudge.next(t("27T19:02:00"), 19, true));
        assertEquals(t("28T19:00:00"), Nudge.next(t("27T10:00:00"), 19, true));
    }
}
