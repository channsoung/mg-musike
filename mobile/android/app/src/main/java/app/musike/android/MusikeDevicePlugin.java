package app.musike.android;

import android.app.UiModeManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * What kind of device the app runs on (web/src/native/android.ts): the same APK serves phones and Android TV.
 * Also hands the page the YouTube links shared to the app or opened with it (see the intent filters in the manifest).
 */
@CapacitorPlugin(name = "MusikeDevice")
public class MusikeDevicePlugin extends Plugin {

    /** The link the app was started with, until the page asks for it. */
    private String launchLink;

    @Override
    public void load() {
        if (getActivity() != null) launchLink = linkOf(getActivity().getIntent());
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
