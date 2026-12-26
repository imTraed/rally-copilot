package app.rally.core;

import java.util.ArrayList;
import java.util.Calendar;
import java.util.List;
import java.util.Locale;

/**
 * Cerebro de la app: une ruta, detector fuera de ruta y modo fantasma.
 * No depende de Android (se puede probar en cualquier JVM). Es un singleton compartido
 * entre el servicio en primer plano y la pantalla.
 */
public final class RallyEngine {

    /** Foto del estado actual, lista para pintar en pantalla o notificación. */
    public static final class Snapshot {
        public boolean hasRoute;
        public String routeName = "";
        public double totalM;
        public boolean hasFix;
        public OffRouteDetector.Status route;
        public GhostTracker.Status ghost;
        public double progressPct;
        public long updatedMs;

        /** Texto corto para la notificación fija. */
        public String shortText() {
            if (!hasRoute) return "Sin ruta cargada";
            if (!hasFix || route == null) return "Buscando GPS…";
            String a = route.offRoute
                    ? "⚠️ FUERA DE RUTA " + WatchText.distance(route.distM) + " → " + route.direction()
                    : "En ruta";
            if (ghost != null && ghost.active && !ghost.text.isEmpty()) a += " · " + ghost.text;
            return a;
        }

        /** Texto completo para la pantalla. */
        public String text() {
            if (!hasRoute) return "Carga un GPX para empezar.";
            Locale es = Locale.forLanguageTag("es");
            StringBuilder b = new StringBuilder();
            b.append(routeName).append(" · ").append(String.format(es, "%.1f km", totalM / 1000.0)).append('\n');
            if (!hasFix || route == null) return b.append("Esperando señal GPS…").toString();
            b.append(route.offRoute ? "⚠️ FUERA DE RUTA" : "✅ En ruta")
             .append(String.format(es, " · a %.0f m de la traza", route.distM)).append('\n');
            if (route.offRoute) {
                b.append("Vuelve hacia el ").append(route.direction()).append('\n');
            }
            b.append(String.format(es, "Avance: %.1f km (%.0f%%)", route.alongM / 1000.0, progressPct)).append('\n');
            if (ghost != null && ghost.active) b.append(ghost.text).append('\n');
            return b.toString().trim();
        }
    }

    private static final RallyEngine INSTANCE = new RallyEngine();
    public static RallyEngine get() { return INSTANCE; }

    private Route route;
    private OffRouteDetector detector;
    private final GhostTracker ghost = new GhostTracker();
    private List<TimeEntry> times = new ArrayList<>();
    private String bib = "";
    private Snapshot last = new Snapshot();
    private double toleranceM = 40;

    private RallyEngine() {}

    public synchronized void setRoute(Route r) {
        route = r;
        detector = new OffRouteDetector(r);
        detector.setTolerance(toleranceM);
        ghost.setData(r, times);
        if (!bib.isEmpty()) ghost.select(bib);
        last = new Snapshot();
        last.hasRoute = true;
        last.routeName = r.name;
        last.totalM = r.totalM;
    }

    public synchronized Route route() { return route; }

    /** Metros que puedes apartarte de la traza antes de que se considere un desvío. */
    public synchronized void setTolerance(double meters) {
        toleranceM = meters;
        if (detector != null) detector.setTolerance(meters);
    }

    public synchronized double tolerance() { return toleranceM; }

    public synchronized void setTimes(List<TimeEntry> t) {
        times = t == null ? new ArrayList<TimeEntry>() : t;
        ghost.setData(route, times);
        if (!bib.isEmpty()) ghost.select(bib);
    }

    public synchronized int timesCount() { return times.size(); }

    /** Elige el rival. Devuelve cuántos checkpoints quedaron ubicados en la ruta. */
    public synchronized int selectRival(String dorsal) {
        bib = dorsal == null ? "" : dorsal.trim();
        return ghost.select(bib);
    }

    public synchronized List<String> unresolvedCheckpoints() { return new ArrayList<>(ghost.unresolved()); }

    public synchronized Snapshot snapshot() { return last; }

    /** Hora del día en segundos (hora local del teléfono). */
    public static int secOfDay(long millis) {
        Calendar c = Calendar.getInstance();
        c.setTimeInMillis(millis);
        return c.get(Calendar.HOUR_OF_DAY) * 3600 + c.get(Calendar.MINUTE) * 60 + c.get(Calendar.SECOND);
    }

    /** Procesa una lectura GPS. Llamar desde el servicio en cada fix. */
    public synchronized Snapshot onLocation(double lat, double lon, float accuracyM, float speedMps, long millis) {
        return onLocation(lat, lon, accuracyM, speedMps, secOfDay(millis));
    }

    public synchronized Snapshot onLocation(double lat, double lon, float accuracyM, float speedMps, int nowSec) {
        if (route == null) return last;
        Snapshot s = new Snapshot();
        s.hasRoute = true;
        s.routeName = route.name;
        s.totalM = route.totalM;
        s.hasFix = true;
        s.updatedMs = System.currentTimeMillis();
        s.route = detector.update(lat, lon, accuracyM);
        s.progressPct = route.totalM > 0 ? Math.min(100, s.route.alongM / route.totalM * 100.0) : 0;
        s.ghost = ghost.update(s.route.alongM, nowSec, speedMps >= 0 ? speedMps * 3.6 : -1);
        last = s;
        return s;
    }
}
