package com.arco.stride;

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.os.Build;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * Updates from inside the app. Stride isn't on the Play Store, so new versions are published as
 * GitHub releases with Stride.apk attached. When the app is opened (at most every 15 minutes, or when
 * the user taps Check) it asks GitHub for the latest release; nothing about the user is sent.
 * Install: download to the cache, check it really is a newer Stride, then hand it to Android's
 * PackageInstaller, which shows its own "Update this app?" prompt. Android refuses the update
 * unless it is signed with the same key as the installed app.
 */
final class Updater {
    static final String REPO = "apj21-s/android-step-counter";
    static final String ACTION = "com.arco.stride.INSTALL_STATUS";
    private static final String API = "https://api.github.com/repos/" + REPO + "/releases/latest";
    private static final long EVERY_MS = 15 * 60_000L;

    /** idle | checking | none | ready | downloading | permission | installing | error */
    static volatile String status = "idle";
    static volatile int percent;
    static volatile String error = "";

    private Updater() {}

    private static SharedPreferences prefs(Context c) { return StepStore.prefs(c); }

    static String current(Context c) {
        try {
            return c.getPackageManager().getPackageInfo(c.getPackageName(), 0).versionName;
        } catch (Exception e) {
            return "0";
        }
    }

    /** True if version a ("3.16") is newer than b ("3.15"); numbers compared part by part. */
    static boolean newer(String a, String b) {
        String[] x = a.replaceAll("[^0-9.]", "").split("\\."), y = b.replaceAll("[^0-9.]", "").split("\\.");
        for (int i = 0; i < Math.max(x.length, y.length); i++) {
            int p = i < x.length && !x[i].isEmpty() ? Integer.parseInt(x[i]) : 0;
            int q = i < y.length && !y[i].isEmpty() ? Integer.parseInt(y[i]) : 0;
            if (p != q) return p > q;
        }
        return false;
    }

    static boolean available(Context c) {
        String latest = prefs(c).getString("updLatest", "");
        return !latest.isEmpty() && newer(latest, current(c)) && !prefs(c).getString("updUrl", "").isEmpty();
    }

    static String json(Context c) {
        SharedPreferences p = prefs(c);
        try {
            String s = status;
            if (s.equals("idle") || s.equals("none") || s.equals("ready")) s = available(c) ? "ready" : p.getLong("updChecked", 0) > 0 ? "none" : "idle";
            return new JSONObject()
                    .put("current", current(c))
                    .put("latest", p.getString("updLatest", ""))
                    .put("notes", p.getString("updNotes", ""))
                    .put("checked", p.getLong("updChecked", 0))
                    .put("status", s)
                    .put("percent", percent)
                    .put("error", error)
                    .toString();
        } catch (Exception e) {
            return "{}";
        }
    }

    /** Ask GitHub for the latest release, unless asked within the last 15 minutes (force skips that). */
    static void check(Context c, boolean force, Runnable done) {
        Context app = c.getApplicationContext();
        if (!force && System.currentTimeMillis() - prefs(app).getLong("updChecked", 0) < EVERY_MS) return;
        if (status.equals("checking") || status.equals("downloading") || status.equals("installing")) return;
        status = "checking";
        error = "";
        new Thread(() -> {
            try {
                JSONObject r = new JSONObject(get(API));
                String tag = r.optString("tag_name", ""), url = "";
                JSONArray assets = r.optJSONArray("assets");
                for (int i = 0; assets != null && i < assets.length(); i++) {
                    JSONObject a = assets.getJSONObject(i);
                    if (a.optString("name").endsWith(".apk")) { url = a.optString("browser_download_url"); break; }
                }
                prefs(app).edit().putString("updLatest", tag.replaceFirst("^v", "")).putString("updUrl", url)
                        .putString("updNotes", r.optString("body", "").trim()).putLong("updChecked", System.currentTimeMillis()).apply();
                status = "idle";
            } catch (Exception e) {
                status = "error";
                error = "Couldn't reach GitHub";
            }
            if (done != null) done.run();
        }, "stride-update-check").start();
    }

    /** Download the new APK, check it, then ask Android to install it. */
    static void install(Context c, Runnable changed) {
        Context app = c.getApplicationContext();
        if (!available(app) || status.equals("downloading") || status.equals("installing")) return;
        if (!app.getPackageManager().canRequestPackageInstalls()) { status = "permission"; changed.run(); return; }
        status = "downloading";
        percent = 0;
        error = "";
        changed.run();
        new Thread(() -> {
            File f = new File(app.getCacheDir(), "update.apk");
            try {
                download(prefs(app).getString("updUrl", ""), f, changed);
                PackageInfo pi = app.getPackageManager().getPackageArchiveInfo(f.getPath(), 0);
                PackageInfo me = app.getPackageManager().getPackageInfo(app.getPackageName(), 0);
                if (pi == null || !app.getPackageName().equals(pi.packageName) || pi.getLongVersionCode() <= me.getLongVersionCode())
                    throw new IllegalStateException("The download isn't a newer Stride");
                status = "installing";
                changed.run();
                commit(app, f);
            } catch (Exception e) {
                status = "error";
                error = e instanceof IllegalStateException ? e.getMessage() : "Download failed";
                f.delete();
            }
            changed.run();
        }, "stride-update-install").start();
    }

    private static void commit(Context c, File f) throws Exception {
        PackageInstaller pi = c.getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams sp = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        sp.setAppPackageName(c.getPackageName());
        int id = pi.createSession(sp);
        try (PackageInstaller.Session s = pi.openSession(id)) {
            try (InputStream in = new FileInputStream(f); OutputStream out = s.openWrite("stride.apk", 0, f.length())) {
                copy(in, out, null, 0);
                s.fsync(out);
            }
            Intent i = new Intent(ACTION).setPackage(c.getPackageName());
            int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
            s.commit(PendingIntent.getBroadcast(c, id, i, flags).getIntentSender());
        }
    }

    /** Result of the install session (sent to MainActivity's receiver). */
    static void failed(String message) {
        status = "error";
        error = message == null || message.isEmpty() ? "Update was not installed" : message;
    }

    static void cancelled() { status = "idle"; }

    private static HttpURLConnection open(String url) throws Exception {
        HttpURLConnection h = (HttpURLConnection) new URL(url).openConnection();
        h.setConnectTimeout(10_000);
        h.setReadTimeout(20_000);
        h.setRequestProperty("User-Agent", "Stride-app");
        h.setRequestProperty("Accept", "application/vnd.github+json");
        if (h.getResponseCode() != 200) throw new java.io.IOException("HTTP " + h.getResponseCode());
        return h;
    }

    private static String get(String url) throws Exception {
        HttpURLConnection h = open(url);
        try (InputStream in = h.getInputStream()) {
            ByteArrayOutputStream b = new ByteArrayOutputStream();
            copy(in, b, null, 0);
            return b.toString("UTF-8");
        } finally {
            h.disconnect();
        }
    }

    private static void download(String url, File f, Runnable changed) throws Exception {
        HttpURLConnection h = open(url);
        try (InputStream in = h.getInputStream(); OutputStream out = new FileOutputStream(f)) {
            copy(in, out, changed, h.getContentLengthLong());
        } finally {
            h.disconnect();
        }
    }

    private static void copy(InputStream in, OutputStream out, Runnable changed, long total) throws Exception {
        byte[] buf = new byte[64 * 1024];
        long done = 0;
        for (int n; (n = in.read(buf)) > 0; ) {
            out.write(buf, 0, n);
            done += n;
            if (changed != null && total > 0) {
                int p = (int) (done * 100 / total);
                if (p != percent) { percent = p; changed.run(); }
            }
        }
    }
}
