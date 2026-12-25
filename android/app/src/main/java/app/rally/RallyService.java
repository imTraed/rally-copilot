package app.rally;

import android.Manifest;
import android.app.Notification;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;

import app.rally.core.AlertPolicy;
import app.rally.core.OffRouteDetector;
import app.rally.core.RallyEngine;
import app.rally.core.Route;
import app.rally.core.WatchText;

/**
 * Vigila la ruta en primer plano: el GPS y los avisos siguen vivos con la pantalla apagada
 * o mientras usas otra app, como Wikiloc.
 * Si Android lo mata, intenta reiniciarse (START_STICKY) y restaura la ruta guardada.
 */
public class RallyService extends Service implements LocationListener {
    public static final String ACTION_START = "app.rally.START";
    public static final String ACTION_STOP = "app.rally.STOP";
    public static final String ACTION_SNOOZE = "app.rally.SNOOZE";

    private static final long SLOW_MS = 3000;            // en ruta: ahorra batería
    private static final long FAST_MS = 1000;            // fuera de ruta: reacciona rápido
    private static final long GPS_LOST_MS = 90_000;      // sin lecturas útiles: avisar
    private static final long SNOOZE_MS = 10 * 60_000;

    /** true mientras el servicio corre (para pintar el botón Iniciar/Detener). */
    public static volatile boolean running = false;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final AlertPolicy policy = new AlertPolicy();
    private LocationManager lm;
    private RallyNotifier notifier;
    private PowerManager.WakeLock wakeLock;
    private Route route;
    private OffRouteDetector.Status status;
    private double heading = Double.NaN;
    private long lastGoodFix;
    private boolean gpsLost;
    private long intervalMs = 0;
    private long lastFgUpdate = 0;
    private String lastFgText = "";

    /** Los avisos siguen su propio reloj: se repiten aunque el GPS deje de dar lecturas. */
    private final Runnable tick = new Runnable() {
        @Override public void run() {
            long now = SystemClock.elapsedRealtime();
            if (status != null && policy.due(now)) {
                String side = WatchText.side(status.bearingToRouteDeg, heading);
                notifier.offRoute(status.distM, side, status.direction(), policy.secondsOff(now));
            }
            if (!gpsLost && now - lastGoodFix > GPS_LOST_MS) {
                gpsLost = true;
                notifier.info("⚠️ SIN GPS", "No puedo vigilar la ruta");
                updateForeground("⚠️ Sin señal GPS: la ruta no se está vigilando", true);
            }
            handler.postDelayed(this, policy.alerting() ? 1000 : 10_000);
        }
    };

    public static void start(Context c) {
        ContextCompat.startForegroundService(c, new Intent(c, RallyService.class).setAction(ACTION_START));
    }

    public static void stop(Context c) { c.stopService(new Intent(c, RallyService.class)); }

    @Override public void onCreate() {
        super.onCreate();
        RallyNotifier.ensureChannels(this);
        notifier = new RallyNotifier(this);
        lm = (LocationManager) getSystemService(LOCATION_SERVICE);
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent == null ? ACTION_START : intent.getAction();
        if (ACTION_STOP.equals(action)) {
            stopSelf();
            return START_NOT_STICKY;
        }
        if (ACTION_SNOOZE.equals(action)) {
            if (!running) { stopSelf(); return START_NOT_STICKY; }
            policy.snooze(SystemClock.elapsedRealtime(), SNOOZE_MS);
            notifier.clearAlerts();
            updateForeground("Avisos en silencio 10 min · sigo vigilando", true);
            return START_STICKY;
        }
        // Android 12+ puede prohibir el arranque desde segundo plano, y 14+ exige el permiso de
        // ubicación: en ambos casos lanza una excepción y es mejor cerrar que tumbar la app.
        try {
            startForegroundCompat(buildForeground("Buscando GPS…"));
        } catch (RuntimeException e) {
            stopSelf();
            return START_NOT_STICKY;
        }
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
            stopSelf();
            return START_NOT_STICKY;
        }
        if (running) return START_STICKY;

        RallyStore.restore(this);
        if (wakeLock == null) {
            PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
            wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "rally:gps");
            wakeLock.acquire(12 * 60 * 60 * 1000L);     // máximo 12 h por seguridad
        }
        running = true;
        lastGoodFix = SystemClock.elapsedRealtime();
        requestUpdates(SLOW_MS);
        handler.post(tick);
        return START_STICKY;
    }

    // ------------------------------------------------------------------ GPS

    private void requestUpdates(long ms) {
        if (ms == intervalMs) return;
        try {
            lm.removeUpdates(this);
            lm.requestLocationUpdates(LocationManager.GPS_PROVIDER, ms, 0f, this, Looper.getMainLooper());
            intervalMs = ms;
        } catch (SecurityException | IllegalArgumentException e) {
            stopSelf();
        }
    }

    @Override public void onLocationChanged(Location l) {
        AlertPrefs prefs = AlertPrefs.load(this);
        RallyEngine engine = RallyEngine.get();
        if (engine.tolerance() != prefs.toleranceM) engine.setTolerance(prefs.toleranceM);
        policy.setRhythm(prefs.rhythm);
        if (engine.route() != route) {               // cambiaste de ruta sin detener la vigilancia
            route = engine.route();
            policy.reset();
            notifier.clearAlerts();
        }

        RallyEngine.Snapshot s = engine.onLocation(
                l.getLatitude(), l.getLongitude(),
                l.hasAccuracy() ? l.getAccuracy() : 10f,
                l.hasSpeed() ? l.getSpeed() : -1f,
                System.currentTimeMillis());
        if (s.route == null || s.route.ignored) return;

        long now = SystemClock.elapsedRealtime();
        lastGoodFix = now;
        boolean recovered = gpsLost;
        gpsLost = false;
        status = s.route;
        // El rumbo del GPS solo es fiable en movimiento.
        heading = l.hasBearing() && l.hasSpeed() && l.getSpeed() > 0.7f ? l.getBearing() : Double.NaN;

        boolean was = policy.alerting();
        AlertPolicy.Event event = policy.onFix(status.offRoute, status.distM, prefs.toleranceM, now);
        if (event == AlertPolicy.Event.BACK) {
            notifier.clearAlerts();
            notifier.info("✅ EN RUTA", "Vuelves a la traza");
        } else if (event == AlertPolicy.Event.FAR_FROM_START) {
            notifier.info("Ruta a " + WatchText.distance(status.distM), "Avisaré cuando llegues y te salgas");
        }
        boolean changed = was != policy.alerting();
        if (changed) {
            requestUpdates(policy.alerting() ? FAST_MS : SLOW_MS);
            handler.removeCallbacks(tick);
            handler.post(tick);
        }
        String text = !policy.armed() ? "Vas hacia la ruta · a " + WatchText.distance(status.distM)
                : policy.snoozed(now) ? "Avisos en silencio · " + s.shortText() : s.shortText();
        updateForeground(text, changed || recovered);
    }

    @Override public void onProviderDisabled(String provider) {
        if (LocationManager.GPS_PROVIDER.equals(provider)) updateForeground("⚠️ GPS apagado", true);
    }
    @Override public void onProviderEnabled(String provider) { }
    @SuppressWarnings("deprecation")
    @Override public void onStatusChanged(String provider, int status, Bundle extras) { }   // requerido en API < 29

    // ------------------------------------------------------------------ Notificación fija

    private Notification buildForeground(String text) {
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        Intent stop = new Intent(this, RallyService.class).setAction(ACTION_STOP);
        return new NotificationCompat.Builder(this, RallyNotifier.CH_STATUS)
                .setSmallIcon(R.drawable.ic_notification)
                .setColor(0xFF0F6B4A)
                .setContentTitle("Vigilando tu ruta")
                .setContentText(text)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(text))
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .setContentIntent(PendingIntent.getActivity(this, 0, RallyMapActivity.open(this), flags))
                .addAction(0, "Detener", PendingIntent.getService(this, 1, stop, flags))
                .build();
    }

    /** Actualiza la notificación fija sin saturar: máximo una cada 5 s salvo cambios importantes. */
    private void updateForeground(String text, boolean force) {
        long now = SystemClock.elapsedRealtime();
        if (text.equals(lastFgText) || (!force && now - lastFgUpdate < 5000)) return;
        lastFgText = text;
        lastFgUpdate = now;
        try {
            NotificationManagerCompat.from(this).notify(RallyNotifier.ID_FOREGROUND, buildForeground(text));
        } catch (SecurityException ignored) { }
    }

    private void startForegroundCompat(Notification n) {
        if (Build.VERSION.SDK_INT >= 29) {
            startForeground(RallyNotifier.ID_FOREGROUND, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION);
        } else {
            startForeground(RallyNotifier.ID_FOREGROUND, n);
        }
    }

    @Override public void onDestroy() {
        running = false;
        handler.removeCallbacks(tick);
        try { lm.removeUpdates(this); } catch (SecurityException ignored) { }
        notifier.clearAlerts();
        if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
        super.onDestroy();
    }

    @Override public IBinder onBind(Intent intent) { return null; }
}
