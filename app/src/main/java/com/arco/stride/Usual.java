package com.arco.stride;

import android.content.Context;
import android.os.SystemClock;

import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.TextStyle;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * How many steps you usually have by a given time of day: the median of the same weekday over the last
 * 8 weeks, or of the last 4 weeks (any day) while there are fewer than 3 such weekdays. The median, so
 * one long hike or one day in bed doesn't move it. Days under 500 steps are left out: they are nearly
 * always a phone left at home or a day the step feed was down.
 */
final class Usual {
    static final int SLOTS = 96;                 // quarter hours, the size of a stored bucket
    static final int WEEKS = 8, MIN_SAME = 3, RECENT_DAYS = 28, MIN_RECENT = 5;
    static final long MIN_STEPS = 500;
    private static final long CACHE_MS = 60 * 60_000L;

    /** "Sunday", or "day" when it's based on every weekday. */
    final String name;
    final int days;
    /** curve[i] = usual steps by i quarter hours after midnight, 97 values. */
    final long[] curve;

    private static String cacheKey = "";
    private static long cachedAt;
    private static Usual cache;

    private Usual(String name, int days, long[] curve) {
        this.name = name;
        this.days = days;
        this.curve = curve;
    }

    /** Null until there are enough days. Kept for an hour: past days hardly change. */
    static synchronized Usual get(Context c) {
        ZoneId zone = ZoneId.systemDefault();
        LocalDate today = LocalDate.now(zone);
        String key = today + " " + zone;
        long now = SystemClock.elapsedRealtime();
        if (key.equals(cacheKey) && now - cachedAt < CACHE_MS) return cache;
        cache = of(StepRepository.get(c).quarters(today.minusWeeks(WEEKS), today, zone), today);
        cacheKey = key;
        cachedAt = now;
        return cache;
    }

    static Usual of(Map<LocalDate, long[]> quarters, LocalDate today) {
        List<long[]> same = new ArrayList<>(), recent = new ArrayList<>();
        for (Map.Entry<LocalDate, long[]> e : quarters.entrySet()) {
            LocalDate d = e.getKey();
            if (!d.isBefore(today) || Arrays.stream(e.getValue()).sum() < MIN_STEPS) continue;
            if (d.getDayOfWeek() == today.getDayOfWeek() && !d.isBefore(today.minusWeeks(WEEKS))) same.add(running(e.getValue()));
            if (!d.isBefore(today.minusDays(RECENT_DAYS))) recent.add(running(e.getValue()));
        }
        if (same.size() >= MIN_SAME)
            return new Usual(today.getDayOfWeek().getDisplayName(TextStyle.FULL, Locale.ENGLISH), same.size(), median(same));
        if (recent.size() >= MIN_RECENT) return new Usual("day", recent.size(), median(recent));
        return null;
    }

    /** Usual steps by this minute of the day, straight line inside each quarter hour. */
    long at(int minute) {
        double x = Math.max(0, Math.min(SLOTS, minute / 15.0));
        int i = Math.min(SLOTS - 1, (int) x);
        return Math.round(curve[i] + (curve[i + 1] - curve[i]) * (x - i));
    }

    private static long[] running(long[] q) {
        long[] r = new long[SLOTS + 1];
        for (int i = 0; i < SLOTS; i++) r[i + 1] = r[i] + q[i];
        return r;
    }

    private static long[] median(List<long[]> days) {
        long[] out = new long[SLOTS + 1], v = new long[days.size()];
        for (int i = 0; i <= SLOTS; i++) {
            for (int k = 0; k < v.length; k++) v[k] = days.get(k)[i];
            Arrays.sort(v);
            int m = v.length / 2;
            out[i] = v.length % 2 == 1 ? v[m] : (v[m - 1] + v[m]) / 2;
        }
        return out;
    }
}
