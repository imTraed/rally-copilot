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
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;

import app.rally.core.OffRouteDetector;
import app.rally.core.RallyEngine;

/**
 * Servicio en primer plano: mantiene el GPS y la lógica viva con la pantalla apagada.
 * Usa su propio LocationManager, así funciona sin tocar el código de CoMaps.
 * Si Android lo mata, se reinicia solo (START_STICKY) y restaura la ruta guardada.
 */
public class RallyService extends Service implements LocationListener {
    public static final String ACTION_START = "app.rally.START";
    public static final String ACTION_STOP = "app.rally.STOP";

    private static final long SLOW_MS = 3000;   // en ruta: ahorra batería
    private static final long FAST_MS = 1000;   // fuera de ruta: reacciona rápido

    /** true mientras el servicio corre (para pintar el botón Iniciar/Detener). */
    public static volatile boolean running = false;

    private LocationManager lm;
    private RallyNotifier notifier;
    private PowerManager.WakeLock wakeLock;
    private long intervalMs = 0;
    private long lastFgUpdate = 0;
    private String lastFgText = "";

    public static void start(Context c) {
        Intent i = new Intent(c, RallyService.class).setAction(ACTION_START);
        ContextCompat.startForegroundService(c, i);
    }

    public static void stop(Context c) {
        c.startService(new Intent(c, RallyService.class).setAction(ACTION_STOP));
    }

    @Override public void onCreate() {
        super.onCreate();
        RallyNotifier.ensureChannels(this);
        notifier = new RallyNotifier(this);
        lm = (LocationManager) getSystemService(LOCATION_SERVICE);
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_STOP.equals(intent.getAction())) {
            stopForegroundCompat();
            stopSelf();
            return START_NOT_STICKY;
        }
        // intent == null: Android reinició el servicio tras matarlo; seguimos igual que un START
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
            // Android exige llamar startForeground tras startForegroundService; si no, la app se cierra
            try { startForegroundCompat(buildForeground("Falta el permiso de ubicación")); } catch (RuntimeException ignored) { }
            stopSelf();
            return START_NOT_STICKY;
        }

        startForegroundCompat(buildForeground("Buscando GPS…"));
        RallyStore.restore(this);

        if (wakeLock == null) {
            PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
            wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "rally:gps");
            wakeLock.acquire(12 * 60 * 60 * 1000L);     // máximo 12 h por seguridad
        }
        requestUpdates(SLOW_MS);
        running = true;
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
        RallyEngine.Snapshot s = RallyEngine.get().onLocation(
                l.getLatitude(), l.getLongitude(),
                l.hasAccuracy() ? l.getAccuracy() : 10f,
                l.hasSpeed() ? l.getSpeed() : -1f,
                System.currentTimeMillis());
        if (s.route == null) return;

        OffRouteDetector.Status st = s.route;
        if (st.changed) {
            if (st.offRoute) notifier.startAlert(st.distM, st.direction());
            else notifier.stopAlert();
            requestUpdates(st.offRoute ? FAST_MS : SLOW_MS);
        } else if (st.offRoute && !st.ignored) {
            notifier.updateAlert(st.distM, st.direction());
        }
        updateForeground(s.shortText(), st.changed);
    }

    @Override public void onProviderDisabled(String provider) {
        if (LocationManager.GPS_PROVIDER.equals(provider)) updateForeground("⚠️ GPS apagado", true);
    }
    @Override public void onProviderEnabled(String provider) { }
    @SuppressWarnings("deprecation")
    @Override public void onStatusChanged(String provider, int status, Bundle extras) { }   // requerido en API < 29

    // ------------------------------------------------------------------ Notificación fija

    private Notification buildForeground(String text) {
        Intent open = new Intent(this, RallyActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_NEW_TASK);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        Intent stop = new Intent(this, RallyService.class).setAction(ACTION_STOP);
        PendingIntent stopPi = PendingIntent.getService(this, 1, stop, flags);
        return new NotificationCompat.Builder(this, RallyNotifier.CH_STATUS)
                .setSmallIcon(android.R.drawable.ic_menu_mylocation)
                .setContentTitle("Rally en curso")
                .setContentText(text)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(text))
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .setContentIntent(PendingIntent.getActivity(this, 0, open, flags))
                .addAction(android.R.drawable.ic_menu_close_clear_cancel, "Detener", stopPi)
                .build();
    }

    /** Actualiza la notificación fija sin saturar: máximo una cada 5 s salvo cambios importantes. */
    private void updateForeground(String text, boolean force) {
        long now = System.currentTimeMillis();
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

    private void stopForegroundCompat() {
        if (Build.VERSION.SDK_INT >= 24) stopForeground(STOP_FOREGROUND_REMOVE);
        else stopForeground(true);
    }

    @Override public void onDestroy() {
        running = false;
        try { lm.removeUpdates(this); } catch (SecurityException ignored) { }
        notifier.stopSilently();
        if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
        super.onDestroy();
    }

    @Override public IBinder onBind(Intent intent) { return null; }
}
