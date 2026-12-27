package com.arco.stride;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;

import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZonedDateTime;
import java.util.Locale;

/**
 * Evening nudge (off by default): one notification a day at most, and only when a short walk would
 * finish the goal. From the chosen hour it looks every half hour until 9:30 pm, then waits for tomorrow.
 * Uses inexact alarms, so Android may deliver a check late and no exact-alarm permission is needed.
 */
public class Nudge extends BroadcastReceiver {
    static final String CHANNEL = "nudge";
    static final int NID = 2, DEFAULT_HOUR = 19, FIRST_HOUR = 17, LAST_HOUR = 21;
    static final long CLOSE = 1500;                       // about 15 minutes of walking
    static final int STEPS_PER_MIN = 105;                 // same figure as "active min" on Today
    static final LocalTime LAST_CHECK = LocalTime.of(21, 30), QUIET = LocalTime.of(22, 0);

    static boolean on(Context c) { return StepStore.prefs(c).getBoolean("nudge", false); }
    static int hour(Context c) { return clampHour(StepStore.prefs(c).getInt("nudgeHour", DEFAULT_HOUR)); }
    static int clampHour(int h) { return Math.max(FIRST_HOUR, Math.min(LAST_HOUR, h)); }

    static boolean close(long steps, long goal) { return steps < goal && goal - steps <= CLOSE; }
    static long minutes(long left) { return Math.max(1, Math.round(left / (double) STEPS_PER_MIN)); }

    /** When to look next. `done`: already sent today, or the goal is reached. */
    static ZonedDateTime next(ZonedDateTime now, int hour, boolean done) {
        ZonedDateTime start = now.toLocalDate().atTime(hour, 0).atZone(now.getZone());
        if (!done && now.isBefore(start)) return start;
        ZonedDateTime again = now.plusMinutes(30);
        if (!done && again.toLocalDate().equals(now.toLocalDate()) && !again.toLocalTime().isAfter(LAST_CHECK)) return again;
        return now.toLocalDate().plusDays(1).atTime(hour, 0).atZone(now.getZone());
    }

    /** Set (or clear) the next alarm. Safe to call often: it never pushes back a check already planned. */
    static void schedule(Context c) {
        AlarmManager am = c.getSystemService(AlarmManager.class);
        PendingIntent pi = PendingIntent.getBroadcast(c, 0, new Intent(c, Nudge.class),
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        SharedPreferences p = StepStore.prefs(c);
        if (!on(c)) {
            am.cancel(pi);
            p.edit().remove("nudgeAt").apply();
            return;
        }
        ZonedDateTime now = ZonedDateTime.now();
        boolean done = now.toLocalDate().toString().equals(p.getString("nudgeDate", "")) || StepEngine.today(c) >= StepStore.goal(c);
        long at = next(now, hour(c), done).toInstant().toEpochMilli(), planned = p.getLong("nudgeAt", 0);
        if (planned > System.currentTimeMillis()) at = Math.min(at, planned);
        p.edit().putLong("nudgeAt", at).apply();
        am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi);
    }

    /** The hour, the switch or the clock changed: forget the planned check and plan again. */
    static void reschedule(Context c) {
        StepStore.prefs(c).edit().remove("nudgeAt").apply();
        schedule(c);
    }

    @Override public void onReceive(Context c, Intent i) {
        if (!on(c)) return;
        PendingResult pr = goAsync();
        Context app = c.getApplicationContext();
        StepRecordingManager.sync(app, () -> {            // fresh steps first
            try {
                check(app, LocalTime.now());
                reschedule(app);
            } finally {
                pr.finish();
            }
        });
    }

    static void check(Context c, LocalTime t) {
        String today = LocalDate.now().toString();
        SharedPreferences p = StepStore.prefs(c);
        if (t.getHour() < hour(c) || t.isAfter(QUIET) || today.equals(p.getString("nudgeDate", ""))) return;
        long steps = StepEngine.today(c), goal = StepStore.goal(c);
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (!close(steps, goal) || !nm.areNotificationsEnabled()) return;
        p.edit().putString("nudgeDate", today).apply();
        nm.createNotificationChannel(new NotificationChannel(CHANNEL, "Evening nudge", NotificationManager.IMPORTANCE_DEFAULT));
        nm.notify(NID, build(c, steps, goal));
    }

    static Notification build(Context c, long steps, long goal) {
        long left = goal - steps, min = minutes(left);
        String text = String.format(Locale.US, "About %d %s of walking", min, min == 1 ? "minute" : "minutes");
        PendingIntent open = PendingIntent.getActivity(c, 0, new Intent(c, MainActivity.class),
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        return new Notification.Builder(c, CHANNEL)
                .setSmallIcon(R.drawable.ic_stat)
                .setContentTitle(String.format(Locale.US, "%,d %s left", left, left == 1 ? "step" : "steps"))
                .setContentText(text)
                .setColor(StepStore.a1(c))
                .setAutoCancel(true)
                .setTimeoutAfter(3 * 60 * 60_000L)        // gone by the next day
                .setContentIntent(open)
                .build();
    }
}
