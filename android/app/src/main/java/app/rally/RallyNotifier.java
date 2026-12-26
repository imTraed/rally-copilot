package app.rally;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.VibrationEffect;
import android.os.Vibrator;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;

import app.rally.core.RallyEngine;
import app.rally.core.WatchText;

import java.util.ArrayDeque;
import java.util.Locale;

/**
 * Publica los avisos que el reloj refleja. No usa el SDK de ninguna marca: cualquier reloj o pulsera
 * cuya app muestre notificaciones del teléfono (Wear OS, Amazfit, Xiaomi, Da Fit, FitPro…) los recibe.
 *
 * Claves para que el reloj vibre con todos:
 *  - ID distinto en cada aviso (si se repite, Android solo actualiza y el reloj no vuelve a vibrar).
 *  - Texto distinto en cada aviso (hora y distancia), porque algunos relojes descartan duplicados.
 *  - Notificación normal, no fija: muchas apps de reloj ignoran las permanentes.
 *  - Ticker además de título y texto: algunas apps de relojes económicos solo leen ese campo.
 */
public final class RallyNotifier {
    public static final String CH_ALERT = "rally_off_route_v1";
    public static final String CH_ALERT_QUIET = "rally_off_route_quiet_v1";
    public static final String CH_STATUS = "rally_status_v1";
    public static final int ID_FOREGROUND = 9001;

    private static final int KEEP_IN_SHADE = 3;       // cuántas alertas dejar visibles a la vez
    private static final long[] VIBRATION = {0, 500, 200, 500};
    private static final int FIRST_ID = 10000;
    private static int nextId = FIRST_ID;             // compartido: la prueba y el servicio no deben pisarse

    private final Context ctx;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final ArrayDeque<Integer> shown = new ArrayDeque<>();

    public RallyNotifier(Context context) { this.ctx = context.getApplicationContext(); }

    /** Crear los canales (Android 8+). */
    public static void ensureChannels(Context c) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = c.getSystemService(NotificationManager.class);

        NotificationChannel alert = new NotificationChannel(CH_ALERT, "Alerta fuera de ruta", NotificationManager.IMPORTANCE_HIGH);
        alert.setDescription("Avisos cuando te sales de la ruta, con sonido en el teléfono");
        alert.enableVibration(true);
        alert.setVibrationPattern(VIBRATION);
        alert.setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM),
                new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).build());
        alert.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        nm.createNotificationChannel(alert);

        NotificationChannel quiet = new NotificationChannel(CH_ALERT_QUIET, "Alerta fuera de ruta (sin sonido)", NotificationManager.IMPORTANCE_HIGH);
        quiet.setDescription("Los mismos avisos: vibran en el teléfono y llegan al reloj, sin sonar");
        quiet.enableVibration(true);
        quiet.setVibrationPattern(VIBRATION);
        quiet.setSound(null, null);
        quiet.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        nm.createNotificationChannel(quiet);

        NotificationChannel status = new NotificationChannel(CH_STATUS, "Vigilancia de la ruta", NotificationManager.IMPORTANCE_LOW);
        status.setDescription("Notificación fija mientras la app sigue tu ruta");
        status.setSound(null, null);
        nm.createNotificationChannel(status);
    }

    /** Aviso de desvío, con botón para silenciarlo un rato. */
    public void offRoute(double distM, String side, String cardinal, long secOff) {
        post(WatchText.title(distM), WatchText.body(side, cardinal, secOff, clock()), true);
        insist(distM);
    }

    /** Se llama cada segundo mientras sigas fuera: el teléfono vibra a golpes y el reloj no calla hasta {@link #clearAlerts}. */
    public void insist(double distM) {
        pulse();
        if (Build.VERSION.SDK_INT >= 26 && AlertPrefs.load(ctx).call) WatchCall.ring(ctx, WatchText.title(distM), distM);
    }

    /** Aviso suelto: ruta recuperada, sin GPS, lejos del inicio… */
    public void info(String title, String body) { post(title, body + " · " + clock(), false); }

    /** Un golpe largo a máxima fuerza. Como alarma, vibra también en silencio y con la pantalla apagada. */
    @SuppressWarnings("deprecation")
    private void pulse() {
        Vibrator v = (Vibrator) ctx.getSystemService(Context.VIBRATOR_SERVICE);
        if (v == null || !v.hasVibrator()) return;
        AudioAttributes alarm = new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).build();
        if (Build.VERSION.SDK_INT >= 26) v.vibrate(VibrationEffect.createOneShot(700, 255), alarm);
        else v.vibrate(700, alarm);
    }

    /** Quita las alertas de desvío que sigan en la barra. */
    public void clearAlerts() {
        if (Build.VERSION.SDK_INT >= 26) WatchCall.stop();
        NotificationManagerCompat nm = NotificationManagerCompat.from(ctx);
        for (int id : shown) nm.cancel(id);
        shown.clear();
    }

    private static final int TEST_SECONDS = 30;
    private static RallyNotifier testing;
    private int testSecond;

    /** Lo mismo que un desvío real durante 30 s, alejándote cada vez más. Tocar otra vez lo detiene. */
    public void sendTest() {
        if (testing != null) { testing.endTest(); return; }
        testing = this;
        testSecond = 0;
        handler.post(testStep);
    }

    public static boolean testing() { return testing != null; }

    private final Runnable testStep = new Runnable() {
        @Override public void run() {
            boolean seen = Build.VERSION.SDK_INT >= 26 && testSecond > 0 && WatchCall.seen();
            if (testSecond >= TEST_SECONDS || seen) { endTest(); return; }
            double dist = 45 + testSecond * 5;
            if (testSecond % 6 == 0) offRoute(dist, "a tu derecha", "N", testSecond);
            else insist(dist);
            testSecond++;
            handler.postDelayed(this, 1000);
        }
    };

    private void endTest() {
        testing = null;
        handler.removeCallbacks(testStep);
        clearAlerts();
        info("✅ PRUEBA TERMINADA", "Así te avisaré si te sales");
    }

    private void post(String title, String body, boolean offRoute) {
        NotificationManagerCompat nm = NotificationManagerCompat.from(ctx);
        if (!nm.areNotificationsEnabled()) return;   // sin permiso en Android 13+
        AlertPrefs prefs = AlertPrefs.load(ctx);
        if (prefs.plain) { title = WatchText.plain(title); body = WatchText.plain(body); }
        // Con el mapa a la vista ya suena la sirena de la app; no duplicar el sonido.
        boolean sound = prefs.sound && offRoute && !RallyMapActivity.visible;

        int id = nextId++;
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, sound ? CH_ALERT : CH_ALERT_QUIET)
                .setSmallIcon(R.drawable.ic_notification)
                .setColor(0xFFD8F34A)
                .setContentTitle(title)
                .setContentText(body)
                .setTicker(title + ". " + body)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
                .setPriority(NotificationCompat.PRIORITY_MAX)
                .setCategory(NotificationCompat.CATEGORY_ALARM)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setVibrate(VIBRATION)                       // Android < 8 (en 8+ manda el canal)
                .setOnlyAlertOnce(false)
                .setAutoCancel(true)
                .setContentIntent(PendingIntent.getActivity(ctx, 0, RallyMapActivity.open(ctx), flags));
        if (sound) b.setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM));
        if (offRoute) {
            Intent snooze = new Intent(ctx, RallyService.class).setAction(RallyService.ACTION_SNOOZE);
            b.addAction(0, "Silenciar 10 min", PendingIntent.getService(ctx, 2, snooze, flags));
        }
        try {
            nm.notify(id, b.build());
        } catch (SecurityException ignored) {
            return;
        }
        if (offRoute) {
            shown.addLast(id);
            while (shown.size() > KEEP_IN_SHADE) nm.cancel(shown.removeFirst());   // no llenar la barra
        }
    }

    private static String clock() {
        int s = RallyEngine.secOfDay(System.currentTimeMillis());
        return String.format(Locale.US, "%02d:%02d:%02d", s / 3600, (s % 3600) / 60, s % 60);
    }
}
