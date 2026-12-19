package app.rally.core;

import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;

/**
 * Ruta oficial como polilínea ordenada, con distancia acumulada y waypoints (checkpoints)
 * ya "pegados" a la traza. Es la fuente única para detector y modo fantasma.
 */
public final class Route {

    /** Punto de interés del GPX (checkpoint, prime, etc.). */
    public static final class Waypoint {
        public final String name;
        public final double lat, lon;
        /** Distancia sobre la ruta desde el inicio (m). Se calcula al crear la Route. */
        public double alongM = Double.NaN;
        /** Distancia del waypoint a la traza (m). */
        public double offRouteM = Double.NaN;

        public Waypoint(String name, double lat, double lon) {
            this.name = name == null ? "" : name.trim();
            this.lat = lat;
            this.lon = lon;
        }
    }

    /** Resultado de proyectar un punto sobre la traza. */
    public static final class Projection {
        /** Distancia del punto a la traza (m). */
        public double distM = Double.MAX_VALUE;
        /** Índice del segmento más cercano. */
        public int seg = 0;
        /** Distancia recorrida sobre la ruta hasta el punto proyectado (m). */
        public double alongM;
        /** Punto más cercano sobre la traza. */
        public double lat, lon;
    }

    public final String name;
    public final double[] lat, lon, cum;
    public final double totalM;
    public final List<Waypoint> waypoints;

    /** @param pts lista de {lat, lon}. Se descartan puntos duplicados (< 0,5 m). */
    public Route(String name, List<double[]> pts, List<Waypoint> wps) {
        List<double[]> clean = new ArrayList<>(pts.size());
        for (double[] p : pts) {
            if (clean.isEmpty()) {
                clean.add(p);
            } else {
                double[] q = clean.get(clean.size() - 1);
                if (Geo.haversine(q[0], q[1], p[0], p[1]) >= 0.5) clean.add(p);
            }
        }
        if (clean.size() < 2) throw new IllegalArgumentException("La traza necesita al menos 2 puntos distintos");

        int n = clean.size();
        lat = new double[n];
        lon = new double[n];
        cum = new double[n];
        for (int i = 0; i < n; i++) {
            lat[i] = clean.get(i)[0];
            lon[i] = clean.get(i)[1];
            cum[i] = i == 0 ? 0 : cum[i - 1] + Geo.haversine(lat[i - 1], lon[i - 1], lat[i], lon[i]);
        }
        totalM = cum[n - 1];
        this.name = (name == null || name.trim().isEmpty()) ? "Ruta" : name.trim();

        // Pegar cada waypoint a la traza y ordenarlos por avance
        List<Waypoint> w = new ArrayList<>(wps);
        for (Waypoint wp : w) {
            Projection p = projectAll(wp.lat, wp.lon);
            wp.alongM = p.alongM;
            wp.offRouteM = p.distM;
        }
        Collections.sort(w, new Comparator<Waypoint>() {
            @Override public int compare(Waypoint a, Waypoint b) { return Double.compare(a.alongM, b.alongM); }
        });
        waypoints = Collections.unmodifiableList(w);
    }

    public int segments() { return lat.length - 1; }

    /** Proyección sobre toda la traza (el punto más cercano de todo el recorrido). */
    public Projection projectAll(double qLat, double qLon) {
        return project(qLat, qLon, 0, segments() - 1);
    }

    /**
     * Proyección cerca de un segmento conocido. Evita que, en rutas que se cruzan
     * o van y vuelven, el avance salte a otra parte del recorrido.
     */
    public Projection projectNear(double qLat, double qLon, int hintSeg, int window) {
        return project(qLat, qLon, Math.max(0, hintSeg - window), Math.min(segments() - 1, hintSeg + window));
    }

    private Projection project(double qLat, double qLon, int from, int to) {
        // Plano local centrado en el punto consultado (válido para distancias de cientos de metros)
        double kx = Math.toRadians(1.0) * Geo.R * Math.cos(Math.toRadians(qLat));
        double ky = Math.toRadians(1.0) * Geo.R;

        Projection best = new Projection();
        double bestT = 0;
        for (int i = from; i <= to; i++) {
            double ax = (lon[i] - qLon) * kx, ay = (lat[i] - qLat) * ky;
            double bx = (lon[i + 1] - qLon) * kx, by = (lat[i + 1] - qLat) * ky;
            double dx = bx - ax, dy = by - ay;
            double len2 = dx * dx + dy * dy;
            double t = len2 == 0 ? 0 : (-ax * dx - ay * dy) / len2;
            t = Math.max(0, Math.min(1, t));
            double px = ax + t * dx, py = ay + t * dy;
            double d = Math.sqrt(px * px + py * py);
            if (d < best.distM) {
                best.distM = d;
                best.seg = i;
                bestT = t;
            }
        }
        int s = best.seg;
        best.alongM = cum[s] + bestT * (cum[s + 1] - cum[s]);
        best.lat = lat[s] + bestT * (lat[s + 1] - lat[s]);
        best.lon = lon[s] + bestT * (lon[s + 1] - lon[s]);
        return best;
    }

    /** Busca un waypoint por nombre (sin mayúsculas, tildes ni espacios sobrantes). */
    public Waypoint findWaypoint(String wanted) {
        String key = norm(wanted);
        for (Waypoint w : waypoints) if (norm(w.name).equals(key)) return w;
        return null;
    }

    static String norm(String s) {
        if (s == null) return "";
        String t = java.text.Normalizer.normalize(s, java.text.Normalizer.Form.NFD)
                .replaceAll("\\p{M}+", "");
        return t.toLowerCase(Locale.ROOT).replaceAll("\\s+", " ").trim();
    }
}
