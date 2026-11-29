package app.musike.android;

import android.net.Uri;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Saves files into the app's private storage for offline playback (web/src/native/downloads.ts).
 *
 * YouTube's audio comes in pieces: googlevideo slows down one long request for a whole file, so a "ranged" download
 * asks for 1 MB at a time with its own range parameter, appending each piece to a ".part" file. A download that stops
 * (no network, an expired link) resumes from the bytes already there the next time it is asked for. The finished file
 * replaces the ".part" in one step, so a half-written file never counts as downloaded.
 */
@CapacitorPlugin(name = "MusikeDownload")
public class MusikeDownloadPlugin extends Plugin {

    private static final long CHUNK = 1024 * 1024;
    private static final int TRIES = 4;
    private static final String UA =
        "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36";

    private final ExecutorService pool = Executors.newFixedThreadPool(2);
    private final Map<String, AtomicBoolean> running = new ConcurrentHashMap<>();
    /** Downloads stopped with keep: true, whose partial file stays for resuming. */
    private final java.util.Set<String> paused = ConcurrentHashMap.newKeySet();

    private static final class HttpStatus extends IOException {
        final int status;

        HttpStatus(int status) {
            super("HTTP " + status);
            this.status = status;
        }
    }

    private static final class Cancelled extends IOException {
        Cancelled() {
            super("Cancelled");
        }
    }

    @PluginMethod
    public void download(PluginCall call) {
        String id = call.getString("id");
        String url = call.getString("url");
        String path = call.getString("path");
        boolean ranged = Boolean.TRUE.equals(call.getBoolean("ranged", false));
        if (id == null || url == null || path == null || path.contains("..")) {
            call.reject("id, url and a path inside the app's storage are required");
            return;
        }
        AtomicBoolean cancelled = new AtomicBoolean(false);
        running.put(id, cancelled);
        pool.execute(() -> {
            File target = new File(getContext().getFilesDir(), path);
            File part = new File(target.getPath() + ".part");
            try {
                File dir = target.getParentFile();
                if (dir != null && !dir.isDirectory() && !dir.mkdirs()) throw new IOException("Couldn't create " + dir);
                if (ranged) fetchRanged(id, url, part, cancelled);
                else fetchWhole(url, part, cancelled);
                if (target.exists() && !target.delete()) throw new IOException("Couldn't replace " + target);
                if (!part.renameTo(target)) throw new IOException("Couldn't move the download into place");
                JSObject result = new JSObject();
                result.put("size", target.length());
                call.resolve(result);
            } catch (HttpStatus e) {
                call.reject(e.getMessage(), "HTTP_" + e.status);
            } catch (Cancelled e) {
                // Paused: the bytes so far stay, and the next download of this file carries on from them.
                if (paused.remove(id)) {
                    call.reject("Paused", "PAUSED");
                } else {
                    part.delete();
                    call.reject("Cancelled", "CANCELLED");
                }
            } catch (Exception e) {
                call.reject(e.getMessage() != null ? e.getMessage() : e.toString(), "IO");
            } finally {
                running.remove(id);
                paused.remove(id);
            }
        });
    }

    /** Stops a download. With keep: true it's a pause (the partial file stays, to resume); otherwise it's discarded. */
    @PluginMethod
    public void cancel(PluginCall call) {
        String id = call.getString("id");
        AtomicBoolean flag = id != null ? running.get(id) : null;
        if (flag != null) {
            if (Boolean.TRUE.equals(call.getBoolean("keep", false))) paused.add(id);
            flag.set(true);
        }
        call.resolve();
    }

    /** The whole size, from googlevideo's own "clen" parameter; -1 when the link doesn't say. */
    private static long totalOf(String url) {
        try {
            String clen = Uri.parse(url).getQueryParameter("clen");
            return clen != null ? Long.parseLong(clen) : -1;
        } catch (Exception e) {
            return -1;
        }
    }

    private void fetchRanged(String id, String url, File part, AtomicBoolean cancelled) throws IOException {
        long total = totalOf(url);
        long done = part.exists() ? part.length() : 0;
        if (total > 0 && done > total) {
            part.delete();
            done = 0;
        }
        String join = url.contains("?") ? "&" : "?";
        while (total < 0 || done < total) {
            long end = done + CHUNK - 1;
            if (total > 0) end = Math.min(end, total - 1);
            long got = fetchChunk(url + join + "range=" + done + "-" + end, part, cancelled);
            done += got;
            progress(id, done, total);
            // Without a known size, a short (or empty) piece is the last one.
            if (total < 0 && got < CHUNK) break;
            if (got == 0) throw new IOException("The server sent nothing");
        }
    }

    /** One piece, appended to the file. Network errors are retried; HTTP errors (an expired link) are not. */
    private long fetchChunk(String url, File part, AtomicBoolean cancelled) throws IOException {
        IOException last = null;
        for (int attempt = 0; attempt < TRIES; attempt++) {
            if (cancelled.get()) throw new Cancelled();
            long before = part.exists() ? part.length() : 0;
            try {
                return copy(url, part, true, cancelled);
            } catch (HttpStatus | Cancelled e) {
                throw e;
            } catch (IOException e) {
                last = e;
                truncate(part, before);
                try {
                    Thread.sleep(1000L * (attempt + 1));
                } catch (InterruptedException interrupted) {
                    Thread.currentThread().interrupt();
                    throw new Cancelled();
                }
            }
        }
        throw last;
    }

    private void fetchWhole(String url, File part, AtomicBoolean cancelled) throws IOException {
        IOException last = null;
        for (int attempt = 0; attempt < TRIES; attempt++) {
            try {
                copy(url, part, false, cancelled);
                return;
            } catch (HttpStatus | Cancelled e) {
                throw e;
            } catch (IOException e) {
                last = e;
            }
        }
        throw last;
    }

    private static long copy(String url, File part, boolean append, AtomicBoolean cancelled) throws IOException {
        HttpURLConnection conn = (HttpURLConnection) new URL(url).openConnection();
        conn.setConnectTimeout(20000);
        conn.setReadTimeout(20000);
        conn.setRequestProperty("User-Agent", UA);
        try {
            int status = conn.getResponseCode();
            if (status < 200 || status >= 300) throw new HttpStatus(status);
            long count = 0;
            try (InputStream in = conn.getInputStream(); OutputStream out = new FileOutputStream(part, append)) {
                byte[] buffer = new byte[64 * 1024];
                int n;
                while ((n = in.read(buffer)) != -1) {
                    if (cancelled.get()) throw new Cancelled();
                    out.write(buffer, 0, n);
                    count += n;
                }
            }
            return count;
        } finally {
            conn.disconnect();
        }
    }

    /** Drops what a failed attempt appended, so the retry starts from a clean edge. */
    private static void truncate(File file, long length) {
        if (!file.exists() || file.length() <= length) return;
        try (java.io.RandomAccessFile raf = new java.io.RandomAccessFile(file, "rw")) {
            raf.setLength(length);
        } catch (IOException ignored) {
            // The next attempt rewrites from where the file really ends.
        }
    }

    private void progress(String id, long done, long total) {
        JSObject event = new JSObject();
        event.put("id", id);
        event.put("done", done);
        event.put("total", total);
        notifyListeners("progress", event);
    }

    @Override
    protected void handleOnDestroy() {
        for (AtomicBoolean flag : running.values()) flag.set(true);
        pool.shutdownNow();
    }
}
