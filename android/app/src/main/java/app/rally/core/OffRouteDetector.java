package app.rally.core;

/**
 * Detecta si el piloto se salió de la traza oficial.
 *
 * Anti falsos positivos:
 *  - Umbral dinámico: nunca menor que 1,5 veces el error que reporta el GPS.
 *  - Se exigen 3 lecturas seguidas fuera antes de alertar, o 2 si ya estás claramente lejos.
 *  - Basta una lectura si vienes alejándote en las tres últimas y el GPS es bueno: eso es un desvío, no
 *    un cambio de lado en la pista. Con tolerancias menores de 20 m no se aplica: sonaría dentro del camino.
 *  - Histéresis: para volver a "en ruta" hay que acercarse más (backM) que el umbral de salida.
 *  - Lecturas con precisión muy mala se ignoran.
 */
public final class OffRouteDetector {

    /** Estado calculado tras cada lectura GPS. */
    public static final class Status {
        public boolean offRoute;
        /** true solo en la lectura que cambia el estado (en ruta <-> fuera de ruta). */
        public boolean changed;
        /** Distancia a la traza (m). */
        public double distM;
        /** Avance sobre la ruta (m). */
        public double alongM;
        /** Rumbo desde tu posición hacia el punto más cercano de la traza. */
        public double bearingToRouteDeg;
        public double nearLat, nearLon;
        /** Lecturas consecutivas fuera de umbral (para depurar). */
        public int outCount;
        /** La lectura se descartó por mala precisión. */
        public boolean ignored;

        public String direction() { return Geo.cardinal(bearingToRouteDeg); }
    }

    public double offM = 40;          // distancia para considerar "fuera de ruta"
    public double backM = 25;         // distancia para considerar que volviste
    public int needOut = 3;           // lecturas seguidas fuera antes de alertar
    public int needBack = 2;          // lecturas seguidas dentro antes de cancelar
    public double maxAccuracyM = 50;  // precisión peor que esto se ignora
    public int window = 400;          // segmentos de búsqueda alrededor del avance actual

    /** Metros que debe crecer la distancia entre lecturas para contar como alejarse. */
    private static final double GROW_M = 3;

    private final Route route;
    private int lastSeg = 0;
    private boolean off = false;
    private int outCount = 0, backCount = 0, growing = 0;
    private double lastDist = Double.NaN;
    private Status last = new Status();

    public OffRouteDetector(Route route) { this.route = route; }

    public Status last() { return last; }

    /** Cambia la tolerancia sin perder el avance ni el estado actual. */
    public void setTolerance(double meters) {
        offM = meters;
        // 40 -> 25 m. Con tolerancias cortas, más holgura: el GPX tiene su propio error y nunca callaría.
        backM = Math.max(meters * 0.625, Math.min(meters * 0.8, 12));
        maxAccuracyM = Math.max(50, meters);
    }

    public Status update(double lat, double lon, double accuracyM) {
        // Mala precisión: no cambiar el estado, devolver el anterior marcado como ignorado
        if (accuracyM > maxAccuracyM) {
            Status s = copy(last);
            s.changed = false;
            s.ignored = true;
            return s;
        }

        // 1) Buscar cerca del avance actual; 2) si queda lejos, buscar en toda la ruta
        Route.Projection p = route.projectNear(lat, lon, lastSeg, window);
        double thrOff = Math.max(offM, accuracyM * 1.5);   // con GPS impreciso se exige más distancia
        if (p.distM > thrOff) {
            Route.Projection all = route.projectAll(lat, lon);
            if (all.distM < p.distM) p = all;
        }

        Status s = new Status();
        s.distM = p.distM;
        s.alongM = p.alongM;
        s.nearLat = p.lat;
        s.nearLon = p.lon;
        s.bearingToRouteDeg = Geo.bearing(lat, lon, p.lat, p.lon);

        growing = p.distM - lastDist >= GROW_M ? growing + 1 : 0;      // NaN al empezar: no cuenta
        lastDist = p.distM;
        boolean leaving = growing >= 2 && offM >= 20 && accuracyM <= 8;

        boolean was = off;
        if (!off) {
            outCount = p.distM > thrOff ? outCount + 1 : 0;
            if (outCount >= needOut || (outCount == needOut - 1 && p.distM > thrOff * 1.5) || (outCount > 0 && leaving)) { off = true; backCount = 0; }
        } else {
            backCount = p.distM <= Math.max(backM, accuracyM) ? backCount + 1 : 0;
            if (backCount >= needBack) { off = false; outCount = 0; }
        }

        if (p.distM <= thrOff) lastSeg = p.seg;   // solo avanzamos el "puntero" cuando estamos sobre la traza
        s.offRoute = off;
        s.changed = off != was;
        s.outCount = outCount;
        last = s;
        return s;
    }

    private static Status copy(Status o) {
        Status s = new Status();
        s.offRoute = o.offRoute; s.distM = o.distM; s.alongM = o.alongM;
        s.bearingToRouteDeg = o.bearingToRouteDeg; s.nearLat = o.nearLat; s.nearLon = o.nearLon;
        s.outCount = o.outCount;
        return s;
    }
}
