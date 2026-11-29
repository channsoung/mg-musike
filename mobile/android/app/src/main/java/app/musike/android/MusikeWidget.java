package app.musike.android;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.util.TypedValue;
import android.widget.RemoteViews;

/**
 * The home-screen player: cover, title and channel, with previous / play-pause / next. PlaybackService redraws it
 * whenever the track or play state changes (not on every progress tick).
 *
 * The buttons are broadcasts back to this provider, which passes them to the app the same way the notification's
 * buttons do. While Musike isn't running there's no music to control, so every tap just opens the app.
 */
public class MusikeWidget extends AppWidgetProvider {

    private static final String ACTION = "app.musike.android.widget.";
    /** What the widgets show now, so identical redraws are skipped. */
    private static String shown = null;

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        shown = null;
        update(context, PlaybackService.listener != null ? PlaybackService.state : null, null);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        String action = intent.getAction();
        if (action != null && action.startsWith(ACTION)) {
            String name = action.substring(ACTION.length());
            if (PlaybackService.listener != null) {
                PlaybackService.listener.onAction(name, -1);
            } else {
                context.startActivity(openAppIntent(context).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            }
            return;
        }
        super.onReceive(context, intent);
    }

    /** Redraws every Musike widget. A null `state` (or one with no title) shows the idle widget. */
    static void update(Context context, PlaybackService.NowPlaying state, Bitmap artwork) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        ComponentName component = new ComponentName(context, MusikeWidget.class);
        int[] ids = manager.getAppWidgetIds(component);
        if (ids == null || ids.length == 0) return;

        boolean active = state != null && !state.title.isEmpty();
        boolean playing = active && state.playing;
        String key = active
            ? state.title + "\u0000" + state.artist + "\u0000" + playing + "\u0000" + System.identityHashCode(artwork)
            : "idle";
        if (key.equals(shown)) return;
        shown = key;

        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_player);
        views.setTextViewText(R.id.widget_title, active ? state.title : context.getString(R.string.app_name));
        views.setTextViewText(R.id.widget_artist, active ? state.artist : context.getString(R.string.widget_idle));

        if (artwork != null) {
            views.setImageViewBitmap(R.id.widget_art, small(artwork));
            views.setViewPadding(R.id.widget_art, 0, 0, 0, 0);
        } else {
            views.setImageViewResource(R.id.widget_art, R.drawable.ic_stat_musike);
            int pad = Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, 14, context.getResources().getDisplayMetrics()));
            views.setViewPadding(R.id.widget_art, pad, pad, pad, pad);
        }

        views.setImageViewResource(R.id.widget_play, playing ? R.drawable.widget_pause_dark : R.drawable.widget_play_dark);
        views.setContentDescription(R.id.widget_play, context.getString(playing ? R.string.playback_pause : R.string.playback_play));

        PendingIntent open = PendingIntent.getActivity(
            context,
            0,
            openAppIntent(context),
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT
        );
        views.setOnClickPendingIntent(R.id.widget_root, open);
        if (active) {
            views.setOnClickPendingIntent(R.id.widget_previous, command(context, "previous"));
            views.setOnClickPendingIntent(R.id.widget_play, command(context, playing ? "pause" : "play"));
            views.setOnClickPendingIntent(R.id.widget_next, command(context, "next"));
        } else {
            views.setOnClickPendingIntent(R.id.widget_previous, open);
            views.setOnClickPendingIntent(R.id.widget_play, open);
            views.setOnClickPendingIntent(R.id.widget_next, open);
        }
        manager.updateAppWidget(component, views);
    }

    private static PendingIntent command(Context context, String name) {
        Intent intent = new Intent(context, MusikeWidget.class).setAction(ACTION + name);
        return PendingIntent.getBroadcast(context, name.hashCode(), intent, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private static Intent openAppIntent(Context context) {
        return new Intent(context, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
    }

    /** Widgets have a small memory budget for pictures: a cover this size is plenty at 52dp. */
    private static Bitmap small(Bitmap bitmap) {
        int max = 256;
        int w = bitmap.getWidth();
        int h = bitmap.getHeight();
        if (w <= max && h <= max) return bitmap;
        float scale = (float) max / Math.max(w, h);
        return Bitmap.createScaledBitmap(bitmap, Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale)), true);
    }
}
