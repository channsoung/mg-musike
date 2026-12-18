package app.musike.android;

import android.app.UiModeManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.media.AudioDeviceCallback;
import android.media.AudioDeviceInfo;
import android.media.AudioManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.view.Window;
import android.view.WindowManager;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import java.io.File;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * What kind of device the app runs on (web/src/native/android.ts): the same APK serves phones and Android TV.
 * Also hands the page the YouTube links shared to the app or opened with it (see the intent filters in the manifest),
 * tells it when headphones connect and when the media volume changes (for "Resume when headphones connect" and
 * "Pause at zero volume"), measures and clears the app's cache, and puts the screen in full-screen video mode.
 */
@CapacitorPlugin(name = "MusikeDevice")
public class MusikeDevicePlugin extends Plugin {

    /** The link the app was started with, until the page asks for it. */
    private String launchLink;

    private AudioManager audio;
    /** Devices already there when listening began are reported once at registration: those aren't "connected". */
    private boolean devicesSettled;

    private final AudioDeviceCallback devices = new AudioDeviceCallback() {
        @Override
        public void onAudioDevicesAdded(AudioDeviceInfo[] added) {
            if (!devicesSettled) return;
            for (AudioDeviceInfo d : added) {
                if (isHeadphones(d.getType())) {
                    JSObject data = new JSObject();
                    data.put("connected", true);
                    notifyListeners("headphones", data);
                    return;
                }
            }
        }
    };

    private final BroadcastReceiver volume = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (audio == null || intent.getIntExtra("android.media.EXTRA_VOLUME_STREAM_TYPE", -1) != AudioManager.STREAM_MUSIC) return;
            JSObject data = new JSObject();
            data.put("level", audio.getStreamVolume(AudioManager.STREAM_MUSIC));
            data.put("max", audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC));
            notifyListeners("volume", data);
        }
    };

    @Override
    public void load() {
        if (getActivity() != null) launchLink = linkOf(getActivity().getIntent());
        Context context = getContext();
        audio = (AudioManager) context.getSystemService(Context.AUDIO_SERVICE);
        if (audio != null) {
            Handler main = new Handler(Looper.getMainLooper());
            audio.registerAudioDeviceCallback(devices, main);
            main.postDelayed(() -> devicesSettled = true, 1500);
        }
        IntentFilter filter = new IntentFilter("android.media.VOLUME_CHANGED_ACTION");
        if (Build.VERSION.SDK_INT >= 33) context.registerReceiver(volume, filter, Context.RECEIVER_NOT_EXPORTED);
        else context.registerReceiver(volume, filter);
    }

    @Override
    protected void handleOnDestroy() {
        if (audio != null) audio.unregisterAudioDeviceCallback(devices);
        try {
            getContext().unregisterReceiver(volume);
        } catch (IllegalArgumentException ignored) {
            // Never registered.
        }
        super.handleOnDestroy();
    }

    private static boolean isHeadphones(int type) {
        switch (type) {
            case AudioDeviceInfo.TYPE_WIRED_HEADSET:
            case AudioDeviceInfo.TYPE_WIRED_HEADPHONES:
            case AudioDeviceInfo.TYPE_BLUETOOTH_A2DP:
            case AudioDeviceInfo.TYPE_USB_HEADSET:
                return true;
            default:
                return Build.VERSION.SDK_INT >= 31 && (type == AudioDeviceInfo.TYPE_BLE_HEADSET || type == AudioDeviceInfo.TYPE_BLE_SPEAKER);
        }
    }

    /** The page's first screen is drawn: the launch splash can go (see MainActivity). */
    @PluginMethod
    public void ready(PluginCall call) {
        MainActivity.pageReady = true;
        call.resolve();
    }

    /**
     * Full-screen video: the status and navigation bars hidden (a swipe from the edge brings them back for a moment)
     * and, for a landscape video, the screen turned sideways whichever way the phone is held. Off: bars back and
     * the screen free to turn again.
     */
    @PluginMethod
    public void immersive(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        boolean landscape = Boolean.TRUE.equals(call.getBoolean("landscape", false));
        if (getActivity() == null) {
            call.resolve();
            return;
        }
        getActivity().runOnUiThread(() -> {
            Window window = getActivity().getWindow();
            WindowInsetsControllerCompat bars = WindowCompat.getInsetsController(window, window.getDecorView());
            if (on) {
                bars.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                bars.hide(WindowInsetsCompat.Type.systemBars());
            } else {
                bars.show(WindowInsetsCompat.Type.systemBars());
            }
            getActivity().setRequestedOrientation(
                on && landscape ? ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE : ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
            );
            call.resolve();
        });
    }

    /**
     * Keeps the screen from dimming and turning off on its own (the screen timeout) while it's on: the page asks for
     * this while lyrics or a full-screen video play, and lets go when they stop. Only while Musike is in front, as
     * the flag belongs to its window.
     */
    @PluginMethod
    public void keepScreenOn(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        if (getActivity() == null) {
            call.resolve();
            return;
        }
        getActivity().runOnUiThread(() -> {
            Window window = getActivity().getWindow();
            if (on) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            call.resolve();
        });
    }

    /** Bytes in the app's cache folder: the web view's images and pages, and files made to share. */
    @PluginMethod
    public void cacheSize(PluginCall call) {
        JSObject result = new JSObject();
        result.put("bytes", sizeOf(getContext().getCacheDir()));
        call.resolve(result);
    }

    /** Empties the cache: the web view's (on its own thread) and the cache folder. Downloads are elsewhere and stay. */
    @PluginMethod
    public void clearCache(PluginCall call) {
        long before = sizeOf(getContext().getCacheDir());
        getActivity().runOnUiThread(() -> {
            getBridge().getWebView().clearCache(true);
            deleteInside(getContext().getCacheDir());
            JSObject result = new JSObject();
            result.put("freed", Math.max(0, before - sizeOf(getContext().getCacheDir())));
            call.resolve(result);
        });
    }

    private static long sizeOf(File f) {
        if (f == null || !f.exists()) return 0;
        if (f.isFile()) return f.length();
        long total = 0;
        File[] children = f.listFiles();
        if (children != null) for (File c : children) total += sizeOf(c);
        return total;
    }

    private static void deleteInside(File dir) {
        File[] children = dir == null ? null : dir.listFiles();
        if (children == null) return;
        for (File c : children) {
            if (c.isDirectory()) deleteInside(c);
            //noinspection ResultOfMethodCallIgnored
            c.delete();
        }
    }

    @PluginMethod
    public void info(PluginCall call) {
        Context context = getContext();
        UiModeManager uiMode = (UiModeManager) context.getSystemService(Context.UI_MODE_SERVICE);
        boolean tv =
            (uiMode != null && uiMode.getCurrentModeType() == Configuration.UI_MODE_TYPE_TELEVISION) ||
            context.getPackageManager().hasSystemFeature(PackageManager.FEATURE_LEANBACK);
        JSObject result = new JSObject();
        result.put("tv", tv);
        call.resolve(result);
    }

    /** The link the app was opened with, once (null when it was opened from the launcher). */
    @PluginMethod
    public void launchLink(PluginCall call) {
        JSObject result = new JSObject();
        result.put("text", launchLink);
        launchLink = null;
        call.resolve(result);
    }

    /** A link shared or opened while the app is already running. */
    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        String link = linkOf(intent);
        if (link == null) return;
        JSObject data = new JSObject();
        data.put("text", link);
        notifyListeners("link", data, true);
    }

    /** The text of a "Share" (which may have words around the link) or the address of a "View". */
    private static String linkOf(Intent intent) {
        if (intent == null) return null;
        if (Intent.ACTION_SEND.equals(intent.getAction())) {
            CharSequence text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
            return text == null ? null : text.toString();
        }
        if (Intent.ACTION_VIEW.equals(intent.getAction()) && intent.getData() != null) return intent.getDataString();
        return null;
    }
}
