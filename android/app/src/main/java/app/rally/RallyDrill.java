package app.rally;

import android.content.Context;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;

import app.rally.core.AlertPolicy;
import app.rally.core.OffRouteDetector;
import app.rally.core.RallyEngine;
import app.rally.core.Route;
import app.rally.core.WatchText;

import org.json.JSONException;
import org.json.JSONObject;

/**
 * Simulacro: la app manda posiciones inventadas sobre tu ruta y aquí pasan por el mismo detector, las mismas
 * reglas y los mismos avisos que en un recorrido real. No toca la posición guardada ni las grabaciones.
 */
final class RallyDrill {
    private static final long LOST_MS = 5000;      // si la app deja de mandar posiciones, no dejar el reloj sonando
    private static final Handler HANDLER = new Handler(Looper.getMainLooper());
    private static final Runnable WATCHDOG = RallyDrill::stop;
    private static RallyDrill current;
    private static volatile String report = "{}";

    private final RallyNotifier notifier;
    private final Route route;
    private final OffRouteDetector detector;
    private final AlertPolicy policy = new AlertPolicy();
    private int alerts;
    private boolean rang, back, ringingAfterBack;

    private RallyDrill(Context c, Route r) {
        notifier = new RallyNotifier(c);
        route = r;
        detector = new OffRouteDetector(r);
    }

    /** Una posición por segundo, desde el hilo principal. */
    static void fix(Context c, double lat, double lon, double heading) {
        Route r = RallyEngine.get().route();
        if (r == null || RallyService.running) return;       // nunca mezclar con un recorrido de verdad
        if (current == null || current.route != r) { stop(); current = new RallyDrill(c, r); }
        HANDLER.removeCallbacks(WATCHDOG);
        HANDLER.postDelayed(WATCHDOG, LOST_MS);
        current.step(AlertPrefs.load(c), lat, lon, heading);
    }

    private void step(AlertPrefs prefs, double lat, double lon, double heading) {
        long now = SystemClock.elapsedRealtime();
        detector.setTolerance(prefs.toleranceM);
        policy.setRhythm(prefs.rhythm);
        OffRouteDetector.Status s = detector.update(lat, lon, 5);
        if (policy.onFix(s.offRoute, s.distM, prefs.toleranceM, now) == AlertPolicy.Event.BACK) {
            back = true;
            notifier.clearAlerts();
            notifier.info("✅ EN RUTA", "Vuelves a la traza");
        }
        if (policy.due(now)) {
            alerts++;
            notifier.offRoute(s.distM, WatchText.side(s.bearingToRouteDeg, heading), s.direction(), policy.secondsOff(now));
        } else if (policy.insisting(now)) notifier.insist(s.distM);
        boolean ringing = Build.VERSION.SDK_INT >= 26 && WatchCall.ringing();
        if (policy.alerting()) rang |= ringing; else if (back) ringingAfterBack = ringing;
        try {
            report = new JSONObject().put("alerting", policy.alerting()).put("alerts", alerts).put("rang", rang)
                    .put("ringing", ringing).put("back", back).put("quiet", back && !ringingAfterBack).toString();
        } catch (JSONException ignored) { }
    }

    static void stop() {
        HANDLER.removeCallbacks(WATCHDOG);
        if (current != null) current.notifier.clearAlerts();
        current = null;
    }

    static void clearReport() { report = "{}"; }
    static String report() { return report; }
}
