package app.musike.android;

import android.graphics.Color;
import android.os.Bundle;
import android.os.SystemClock;
import androidx.activity.EdgeToEdge;
import androidx.activity.SystemBarStyle;
import androidx.core.splashscreen.SplashScreen;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    /** The splash never stays longer than this, even if the page never says it's ready. */
    private static final long SPLASH_AT_MOST_MS = 4000;

    /** Set by the page once its first screen is drawn (MusikeDevicePlugin.ready), so the splash can go. */
    static volatile boolean pageReady = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Keep the system splash (icon on the app's colour) up until the page has drawn, instead of a dark gap
        // between the icon and the first screen.
        SplashScreen splash = SplashScreen.installSplashScreen(this);
        long started = SystemClock.uptimeMillis();
        pageReady = false;
        splash.setKeepOnScreenCondition(() -> !pageReady && SystemClock.uptimeMillis() - started < SPLASH_AT_MOST_MS);

        registerPlugin(MusikePlaybackPlugin.class);
        registerPlugin(MusikeDevicePlugin.class);
        registerPlugin(MusikeDownloadPlugin.class);
        registerPlugin(MusikeEqualizerPlugin.class);
        registerPlugin(MusikeUpdatePlugin.class);
        super.onCreate(savedInstanceState);
        // Draw behind the status and navigation bars on every Android version; the page pads itself
        // (env(safe-area-inset-*)) and the SystemBars plugin keeps the icons readable for the theme.
        EdgeToEdge.enable(this, SystemBarStyle.dark(Color.TRANSPARENT), SystemBarStyle.dark(Color.TRANSPARENT));
    }
}
