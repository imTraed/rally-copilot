package app.rally;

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

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;

import java.util.ArrayDeque;
import java.util.Locale;

/**
 * Spam controlado de notificaciones para que los relojes que solo "reflejan" notificaciones
 * (Infinix Watch 1, HK10 Pro Max, etc.) vibren cada pocos segundos mientras estés fuera de ruta.
 *
 * Claves para que el reloj las muestre todas:
 *  - ID distinto en cada aviso (si repites ID, Android solo actualiza y el reloj no vuelve a vibrar).
 *  - Texto distinto en cada aviso (hora y distancia), porque algunos relojes descartan duplicados.
 *  - Canal de importancia máxima y categoría ALARM.
 *  - Ritmo de 6 s: más rápido y Android empieza a descartar notificaciones.
 */
public final class RallyNotifier {
    public static final String CH_ALERT = "rally_off_route_v1";
    public static final String CH_STATUS = "rally_status_v1";
    public static final int ID_FOREGROUND = 9001;

    private static final long REPEAT_MS = 6000;
    private static final int KEEP_IN_SHADE = 3;       // cuántas alertas dejar visibles a la vez

    private final Context ctx;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final ArrayDeque<Integer> shown = new ArrayDeque<>();
    private boolean running = false;
    private int nextId = 10000;
    private long startMs;
    private volatile double distM;
    private volatile String dir = "";

    private final Runnable tick = new Runnable() {
        @Override public void run() {
            if (!running) return;
            fireAlert();
            handler.postDelayed(this, REPEAT_MS);
        }
    };

    public RallyNotifier(Context context) { this.ctx = context.getApplicationContext(); }

    /** Crear los canales (Android 8+). Llamar una vez al iniciar el servicio. */
    public static void ensureChannels(Context c) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = c.getSystemService(NotificationManager.class);

        NotificationChannel alert = new NotificationChannel(CH_ALERT, "Alerta fuera de ruta", NotificationManager.IMPORTANCE_HIGH);
        alert.setDescription("Avisos repetidos cuando te sales de la ruta oficial");
        alert.enableVibration(true);
        alert.setVibrationPattern(new long[]{0, 500, 200, 500});
        alert.setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM),
                new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).build());
        alert.setLockscreenVisibility(android.app.Notification.VISIBILITY_PUBLIC);
        nm.createNotificationChannel(alert);

        NotificationChannel status = new NotificationChannel(CH_STATUS, "Estado de la carrera", NotificationManager.IMPORTANCE_LOW);
        status.setDescription("Notificación fija mientras la app sigue tu ruta");
        status.setSound(null, null);
        nm.createNotificationChannel(status);
    }

    /** Empieza el spam (si ya está activo solo actualiza distancia y rumbo). */
    public void startAlert(double distanceM, String direction) {
        updateAlert(distanceM, direction);
        if (running) return;
        running = true;
        startMs = System.currentTimeMillis();
        handler.post(tick);          // primera notificación inmediata
    }

    public void updateAlert(double distanceM, String direction) {
        this.distM = distanceM;
        this.dir = direction == null ? "" : direction;
    }

    /** Termina el spam y avisa que volviste a la ruta. */
    public void stopAlert() {
        if (!running) return;
        stopSilently();
        post("✅ De vuelta en ruta", "Sigues la traza oficial", false);
    }

    /** Termina el spam sin avisar (al detener el servicio). */
    public void stopSilently() {
        running = false;
        handler.removeCallbacks(tick);
        NotificationManagerCompat nm = NotificationManagerCompat.from(ctx);
        for (int id : shown) nm.cancel(id);
        shown.clear();
    }

    /** Prueba: 3 avisos seguidos para comprobar que el reloj los refleja. */
    public void sendTest() {
        for (int i = 0; i < 3; i++) {
            final int n = i + 1;
            handler.postDelayed(new Runnable() {
                @Override public void run() {
                    post("🔔 Prueba de alerta " + n + "/3", "Hora " + hhmmss(System.currentTimeMillis()), true);
                }
            }, i * REPEAT_MS);
        }
    }

    private void fireAlert() {
        long secOff = (System.currentTimeMillis() - startMs) / 1000;
        String title = "⚠️ FUERA DE RUTA · " + Math.round(distM) + " m";
        String body = (dir.isEmpty() ? "Vuelve a la traza" : "Vuelve hacia el " + dir)
                + " · hace " + (secOff / 60) + ":" + String.format(Locale.US, "%02d", secOff % 60)
                + " · " + hhmmss(System.currentTimeMillis());
        post(title, body, true);
    }

    private void post(String title, String body, boolean tracked) {
        NotificationManagerCompat nm = NotificationManagerCompat.from(ctx);
        if (!nm.areNotificationsEnabled()) return;   // sin permiso en Android 13+

        int id = nextId++;
        Intent open = new Intent(ctx, RallyActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_NEW_TASK);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        PendingIntent pi = PendingIntent.getActivity(ctx, 0, open, flags);

        NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, CH_ALERT)
                .setSmallIcon(android.R.drawable.ic_dialog_alert)
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
                .setPriority(NotificationCompat.PRIORITY_MAX)
                .setCategory(NotificationCompat.CATEGORY_ALARM)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setDefaults(NotificationCompat.DEFAULT_ALL)    // Android < 8 (en 8+ manda el canal)
                .setOnlyAlertOnce(false)
                .setAutoCancel(true)
                .setContentIntent(pi);
        try {
            nm.notify(id, b.build());
        } catch (SecurityException ignored) {
            return;
        }
        if (tracked) {
            shown.addLast(id);
            while (shown.size() > KEEP_IN_SHADE) nm.cancel(shown.removeFirst());   // no llenar la barra
        }
    }

    private static String hhmmss(long ms) {
        int s = app.rally.core.RallyEngine.secOfDay(ms);
        return String.format(Locale.US, "%02d:%02d:%02d", s / 3600, (s % 3600) / 60, s % 60);
    }
}
