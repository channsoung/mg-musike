package app.musike.android;

import android.media.audiofx.Equalizer;
import android.util.Log;
import com.getcapacitor.JSArray;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONException;

/**
 * The equalizer in the Android app (web/src/stores/equalizer.ts). The music plays inside the web view, whose audio
 * session the app can't name, so the phone's equalizer is opened on the output mix (session 0): it shapes what the
 * app plays. The page's ten bands (dB) are spread onto however many bands this phone's equalizer has (usually five).
 * A few phones refuse an equalizer on the output mix; the call then fails and the page says so.
 */
@CapacitorPlugin(name = "MusikeEqualizer")
public class MusikeEqualizerPlugin extends Plugin {

    private static final String TAG = "MusikeEqualizer";
    private Equalizer equalizer;

    @PluginMethod
    public void apply(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        JSArray bandsJs = call.getArray("bands");
        JSArray gainsJs = call.getArray("gains");
        try {
            if (!enabled) {
                release();
                call.resolve();
                return;
            }
            int n = bandsJs == null ? 0 : bandsJs.length();
            double[] bands = new double[n];
            double[] gains = new double[n];
            for (int i = 0; i < n; i++) {
                bands[i] = bandsJs.getDouble(i);
                gains[i] = gainsJs != null && i < gainsJs.length() ? gainsJs.getDouble(i) : 0;
            }
            if (equalizer == null) equalizer = new Equalizer(0, 0);
            short[] range = equalizer.getBandLevelRange();
            short count = equalizer.getNumberOfBands();
            for (short b = 0; b < count; b++) {
                double hz = equalizer.getCenterFreq(b) / 1000.0;
                double db = gainAt(hz, bands, gains);
                int mb = (int) Math.round(db * 100);
                mb = Math.max(range[0], Math.min(range[1], mb));
                equalizer.setBandLevel(b, (short) mb);
            }
            equalizer.setEnabled(true);
            call.resolve();
        } catch (JSONException | RuntimeException e) {
            Log.w(TAG, "equalizer unavailable", e);
            release();
            call.reject("This phone doesn't let apps use its equalizer.");
        }
    }

    /** The page's curve at `hz`: between the two nearest bands, on a log scale of frequency. */
    private static double gainAt(double hz, double[] bands, double[] gains) {
        if (bands.length == 0) return 0;
        if (hz <= bands[0]) return gains[0];
        for (int i = 1; i < bands.length; i++) {
            if (hz <= bands[i]) {
                double t = (Math.log(hz) - Math.log(bands[i - 1])) / (Math.log(bands[i]) - Math.log(bands[i - 1]));
                return gains[i - 1] + t * (gains[i] - gains[i - 1]);
            }
        }
        return gains[gains.length - 1];
    }

    private void release() {
        if (equalizer == null) return;
        try {
            equalizer.setEnabled(false);
            equalizer.release();
        } catch (RuntimeException ignored) {
            // already gone
        }
        equalizer = null;
    }

    @Override
    protected void handleOnDestroy() {
        release();
    }
}
