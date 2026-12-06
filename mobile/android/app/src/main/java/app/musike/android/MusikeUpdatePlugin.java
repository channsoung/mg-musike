package app.musike.android;

import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * Updating the app from inside it (web/src/native/api.ts, appUpdater): the page finds a newer release on GitHub,
 * this downloads its APK into the cache, checks that it is Musike and newer than what's installed, and hands it to
 * Android's installer, which asks the user to confirm. Android itself refuses an APK signed with another key.
 */
@CapacitorPlugin(name = "MusikeUpdate")
public class MusikeUpdatePlugin extends Plugin {

    /** Where the downloaded update waits for the installer (inside the cache, shared through the FileProvider). */
    private File target() {
        File dir = new File(getContext().getCacheDir(), "updates");
        //noinspection ResultOfMethodCallIgnored
        dir.mkdirs();
        return new File(dir, "musike-update.apk");
    }

    @SuppressWarnings("deprecation")
    private PackageInfo installed() throws PackageManager.NameNotFoundException {
        Context context = getContext();
        return context.getPackageManager().getPackageInfo(context.getPackageName(), 0);
    }

    @SuppressWarnings("deprecation")
    private static long codeOf(PackageInfo info) {
        return Build.VERSION.SDK_INT >= 28 ? info.getLongVersionCode() : info.versionCode;
    }

    /** The installed version, as Settings shows it ("2.0.4"), and its number for Android (20004). */
    @PluginMethod
    public void version(PluginCall call) {
        try {
            PackageInfo info = installed();
            JSObject result = new JSObject();
            result.put("name", info.versionName);
            result.put("code", codeOf(info));
            call.resolve(result);
        } catch (PackageManager.NameNotFoundException e) {
            call.reject("No version", e);
        }
    }

    /**
     * Downloads the APK at `url` (GitHub's asset link, which redirects to its file server), with "progress" events
     * along the way. Resolves once the file is complete and checked.
     */
    @PluginMethod
    public void download(PluginCall call) {
        String url = call.getString("url");
        if (url == null || !url.startsWith("https://")) {
            call.reject("An https link is needed");
            return;
        }
        new Thread(() -> {
            File file = target();
            File part = new File(file.getPath() + ".part");
            try {
                HttpURLConnection conn = open(url);
                long total = conn.getContentLengthLong();
                long received = 0;
                long lastSent = 0;
                try (InputStream in = conn.getInputStream(); OutputStream out = new FileOutputStream(part)) {
                    byte[] buffer = new byte[64 * 1024];
                    int n;
                    while ((n = in.read(buffer)) > 0) {
                        out.write(buffer, 0, n);
                        received += n;
                        long now = System.currentTimeMillis();
                        if (now - lastSent > 150) {
                            lastSent = now;
                            JSObject event = new JSObject();
                            event.put("received", received);
                            event.put("total", total);
                            notifyListeners("progress", event);
                        }
                    }
                } finally {
                    conn.disconnect();
                }
                if (total > 0 && received != total) throw new Exception("The download was cut short");
                //noinspection ResultOfMethodCallIgnored
                file.delete();
                if (!part.renameTo(file)) throw new Exception("Couldn't save the update");
                check(file);
                JSObject result = new JSObject();
                result.put("path", file.getAbsolutePath());
                call.resolve(result);
            } catch (Exception e) {
                //noinspection ResultOfMethodCallIgnored
                part.delete();
                call.reject(e.getMessage() != null ? e.getMessage() : "Download failed", e);
            }
        }).start();
    }

    /** Follows redirects by hand too, since HttpURLConnection doesn't follow one to another host's https. */
    private static HttpURLConnection open(String url) throws Exception {
        String at = url;
        for (int hops = 0; hops < 6; hops++) {
            HttpURLConnection conn = (HttpURLConnection) new URL(at).openConnection();
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(30000);
            conn.setRequestProperty("Accept", "application/octet-stream");
            int code = conn.getResponseCode();
            if (code >= 300 && code < 400) {
                String next = conn.getHeaderField("Location");
                conn.disconnect();
                if (next == null || !next.startsWith("https://")) throw new Exception("Unexpected redirect");
                at = next;
                continue;
            }
            if (code != 200) {
                conn.disconnect();
                throw new Exception("The server answered " + code);
            }
            return conn;
        }
        throw new Exception("Too many redirects");
    }

    /** The file must be an APK of this app, newer than the one installed: anything else is thrown away. */
    @SuppressWarnings("deprecation")
    private void check(File file) throws Exception {
        PackageManager pm = getContext().getPackageManager();
        PackageInfo apk = pm.getPackageArchiveInfo(file.getAbsolutePath(), 0);
        if (apk == null || !getContext().getPackageName().equals(apk.packageName)) {
            //noinspection ResultOfMethodCallIgnored
            file.delete();
            throw new Exception("That file isn't a Musike update");
        }
        if (codeOf(apk) <= codeOf(installed())) {
            //noinspection ResultOfMethodCallIgnored
            file.delete();
            throw new Exception("That version is already installed");
        }
    }

    /** Whether Android lets this app install updates (Settings → Apps → Musike → Install unknown apps). */
    @PluginMethod
    public void canInstall(PluginCall call) {
        JSObject result = new JSObject();
        result.put("allowed", Build.VERSION.SDK_INT < 26 || getContext().getPackageManager().canRequestPackageInstalls());
        call.resolve(result);
    }

    /** Opens that setting for Musike, for the user to switch on. */
    @PluginMethod
    public void allowInstalls(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 26) {
            Intent intent = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getContext().getPackageName()));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
        }
        call.resolve();
    }

    /** Hands the downloaded update to Android's installer, which shows "Do you want to install this update?". */
    @PluginMethod
    public void install(PluginCall call) {
        File file = target();
        if (!file.exists()) {
            call.reject("Download the update first");
            return;
        }
        Context context = getContext();
        Uri uri = FileProvider.getUriForFile(context, context.getPackageName() + ".fileprovider", file);
        Intent intent = new Intent(Intent.ACTION_VIEW);
        intent.setDataAndType(uri, "application/vnd.android.package-archive");
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
        context.startActivity(intent);
        call.resolve();
    }
}
