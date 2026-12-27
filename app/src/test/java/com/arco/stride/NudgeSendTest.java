package com.arco.stride;

import static org.junit.Assert.assertEquals;
import static org.robolectric.Shadows.shadowOf;

import android.app.Notification;
import android.app.NotificationManager;
import android.content.Context;

import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;

import java.time.LocalDate;
import java.time.LocalTime;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 34)
public class NudgeSendTest {
    private final Context c = RuntimeEnvironment.getApplication();
    private final NotificationManager nm = c.getSystemService(NotificationManager.class);

    @Before public void setUp() {
        StepStore.prefs(c).edit().clear().putBoolean("nudge", true).putInt("goal", 8000).commit();
    }

    private void steps(long n) {
        StepStore.prefs(c).edit().putString("liveDate", LocalDate.now().toString()).putLong("liveSteps", n).commit();
    }

    private int sentAt(String time) {
        Nudge.check(c, LocalTime.parse(time));
        return shadowOf(nm).size();
    }

    @Test public void waitsUntilCloseThenSendsOnce() {
        steps(5000);
        assertEquals(0, sentAt("19:00"));                 // too far
        steps(7100);
        assertEquals(0, sentAt("18:59"));                 // too early
        assertEquals(0, sentAt("22:01"));                 // alarm came very late
        assertEquals(1, sentAt("19:30"));
        Notification n = shadowOf(nm).getNotification(Nudge.NID);
        assertEquals("900 steps left", n.extras.getString(Notification.EXTRA_TITLE));
        assertEquals("About 9 minutes of walking", n.extras.getString(Notification.EXTRA_TEXT));
        nm.cancelAll();
        steps(7300);
        assertEquals(0, sentAt("20:00"));                 // once a day
    }

    @Test public void quietOnceTheGoalIsReached() {
        steps(8000);
        assertEquals(0, sentAt("19:30"));
    }
}
