package com.arco.stride;

import java.util.Map;

/**
 * The one rule for a 15-minute bucket's value. Plain Java so tools can use the exact same rule.
 *
 * Sources: recording / counter / detector come from the phone's step chip; boost (motion steps from
 * Max accuracy bouts, versions before 3.6) and accel (motion detector on phones without a chip) don't.
 * Vehicle steps (bucket_minus) are fake CHIP steps, so they come off the chip sources only;
 * then the bucket is the largest source, never below zero, plus "topup": what Max accuracy bouts
 * found on top of the chip (3.6 on), which is extra by definition, so it adds.
 */
final class Buckets {
    private Buckets() {}

    static final String TOPUP = "topup";

    static boolean fromChip(String source) { return !source.equals("boost") && !source.equals("accel") && !source.equals(TOPUP); }

    static long value(Map<String, Long> sources, long minus) {
        long best = 0, add = 0;
        for (Map.Entry<String, Long> e : sources.entrySet()) {
            if (e.getKey().equals(TOPUP)) { add += e.getValue(); continue; }
            long v = fromChip(e.getKey()) ? e.getValue() - minus : e.getValue();
            if (v > best) best = v;
        }
        return best + add;
    }

    /** Source that gives the bucket its value (for the debug/"source" label), or null if the bucket is 0. */
    static String winner(Map<String, Long> sources, long minus) {
        String w = null;
        long best = 0;
        for (Map.Entry<String, Long> e : sources.entrySet()) {
            if (e.getKey().equals(TOPUP)) continue;
            long v = fromChip(e.getKey()) ? e.getValue() - minus : e.getValue();
            if (v > best || (v == best && w != null && e.getKey().compareTo(w) < 0)) { best = v; w = e.getKey(); }
        }
        return best > 0 ? w : null;
    }
}
