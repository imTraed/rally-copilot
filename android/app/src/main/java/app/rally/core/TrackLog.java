package app.rally.core;

import java.io.BufferedReader;
import java.io.Closeable;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.Writer;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.TimeZone;

/**
 * Grabación del recorrido, punto a punto y siempre añadiendo al final del archivo: si la app se cierra o
 * el teléfono se apaga se conserva lo ya escrito. Cada línea termina en ";" para descartar la que quedó a medias.
 */
public final class TrackLog implements Closeable {
    private static final double MOVE_M = 5;             // un punto cada 5 m basta para dibujarlo
    private static final double COUNT_M = 15;           // la distancia solo suma desde aquí: parado, el GPS baila unos metros
    private static final long STILL_MS = 30_000;        // parado: un punto de vez en cuando prueba que seguía grabando
    private static final long GAP_MS = 90_000;          // hueco mayor: se perdió la señal
    private static final long SYNC_MS = 20_000;
    private static final float MAX_ACCURACY_M = 50;

    public static final class Point {
        public final long ms;
        public final double lat, lon, ele;
        Point(long ms, double lat, double lon, double ele) { this.ms = ms; this.lat = lat; this.lon = lon; this.ele = ele; }
    }

    /** Lo grabado hasta ahora, con los mismos criterios al grabar y al leer. */
    public static final class Data {
        public String route = "Ruta";
        public double routeM;
        public final List<Point> points = new ArrayList<>();
        public double meters;
        private Point anchor;

        private boolean add(Point p) {
            Point last = points.isEmpty() ? null : points.get(points.size() - 1);
            if (last != null && p.ms <= last.ms) return false;
            if (last != null && Geo.haversine(last.lat, last.lon, p.lat, p.lon) < MOVE_M && p.ms - last.ms < STILL_MS) return false;
            double moved = anchor == null ? 0 : Geo.haversine(anchor.lat, anchor.lon, p.lat, p.lon);
            if (anchor == null || moved >= COUNT_M) { meters += moved; anchor = p; }
            points.add(p);
            return true;
        }

        public long millis() { return points.isEmpty() ? 0 : points.get(points.size() - 1).ms - points.get(0).ms; }
        public long lastMs() { return points.isEmpty() ? 0 : points.get(points.size() - 1).ms; }
        public boolean isFor(Route r) { return r != null && route.equals(clean(r.name)) && Math.abs(routeM - r.totalM) < 1; }
    }

    /** Cuánto de la ruta quedó recorrido de verdad. */
    public static final class Result {
        public int percent;
        public boolean finished;
    }

    public final Data data;
    private final FileOutputStream out;
    private long synced;

    /** Continúa el archivo si ya existe; si no, empieza uno para esa ruta. */
    public TrackLog(File f, Route route) throws IOException {
        boolean resume = f.exists() && f.length() > 0;
        data = resume ? read(f) : new Data();
        out = new FileOutputStream(f, true);
        if (resume) write("\n");
        else {
            data.route = clean(route.name);
            data.routeM = route.totalM;
            write("#" + String.format(Locale.US, "%.1f", route.totalM) + "," + data.route + ";\n");
            out.getFD().sync();
        }
    }

    /** true si el punto quedó guardado; false si no aportaba nada o era impreciso. */
    public boolean add(long ms, double lat, double lon, double ele, float accuracyM) throws IOException {
        if (accuracyM > MAX_ACCURACY_M) return false;
        Point p = new Point(ms, lat, lon, ele);
        if (!data.add(p)) return false;
        write(ms + String.format(Locale.US, ",%.6f,%.6f,", lat, lon) + (Double.isNaN(ele) ? "" : String.format(Locale.US, "%.1f", ele)) + ";\n");
        if (ms - synced > SYNC_MS) { synced = ms; out.getFD().sync(); }     // que sobreviva a quedarse sin batería
        return true;
    }

    private void write(String line) throws IOException { out.write(line.getBytes(StandardCharsets.UTF_8)); }

    @Override public void close() throws IOException {
        try { out.getFD().sync(); } finally { out.close(); }
    }

    private static String clean(String name) { return name.replaceAll("[;\\r\\n]", " ").trim(); }

    public static Data read(File f) throws IOException { return read(f, Integer.MAX_VALUE); }

    /** Solo la cabecera: para saber de qué ruta es sin leerlo todo. */
    public static Data header(File f) throws IOException { return read(f, 1); }

    private static Data read(File f, int lines) throws IOException {
        Data d = new Data();
        try (BufferedReader in = new BufferedReader(new InputStreamReader(new FileInputStream(f), StandardCharsets.UTF_8))) {
            String s;
            while (lines-- > 0 && (s = in.readLine()) != null) {
                if (!s.endsWith(";")) continue;
                s = s.substring(0, s.length() - 1);
                try {
                    if (s.startsWith("#")) {
                        int c = s.indexOf(',');
                        d.routeM = Double.parseDouble(s.substring(1, c));
                        d.route = s.substring(c + 1);
                        continue;
                    }
                    String[] v = s.split(",", -1);
                    d.add(new Point(Long.parseLong(v[0]), Double.parseDouble(v[1]), Double.parseDouble(v[2]), v[3].isEmpty() ? Double.NaN : Double.parseDouble(v[3])));
                } catch (RuntimeException ignored) { }      // una línea dañada no estropea el resto
            }
        }
        return d;
    }

    /** Recorre la ruta cada 50 m y mira si la grabación pasó a menos de 60 m. Un hueco sin señal no cuenta. */
    public static Result compare(Data d, Route r) {
        final double near = 60, step = 50;
        int stations = 0, hit = 0;
        boolean end = false;
        double ky = Math.toRadians(1) * Geo.R, kx = ky * Math.cos(Math.toRadians(r.lat[0]));
        int n = d.points.size();
        double[] x = new double[n], y = new double[n];
        for (int i = 0; i < n; i++) { x[i] = d.points.get(i).lon * kx; y[i] = d.points.get(i).lat * ky; }
        int seg = 0;
        for (double m = 0; ; m += step) {
            boolean last = m >= r.totalM;
            double at = Math.min(m, r.totalM);
            while (seg < r.cum.length - 2 && r.cum[seg + 1] < at) seg++;
            double t = (at - r.cum[seg]) / Math.max(1e-9, r.cum[seg + 1] - r.cum[seg]);
            double px = (r.lon[seg] + t * (r.lon[seg + 1] - r.lon[seg])) * kx, py = (r.lat[seg] + t * (r.lat[seg + 1] - r.lat[seg])) * ky;
            boolean ok = false;
            for (int i = 0; i < n && !ok; i++) {
                double ax = x[i] - px, ay = y[i] - py;
                if (ax * ax + ay * ay <= near * near) { ok = true; break; }
                if (i + 1 >= n || d.points.get(i + 1).ms - d.points.get(i).ms > 15_000) continue;
                double dx = x[i + 1] - x[i], dy = y[i + 1] - y[i], len = dx * dx + dy * dy;
                double u = len == 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len));
                double qx = ax + u * dx, qy = ay + u * dy;
                ok = qx * qx + qy * qy <= near * near;
            }
            stations++;
            if (ok) hit++;
            if (last) { end = ok; break; }
        }
        Result res = new Result();
        res.percent = (int) Math.floor(100.0 * hit / stations);
        res.finished = end && res.percent >= 95;
        return res;
    }

    public static void gpx(Data d, String name, Writer w) throws IOException {
        SimpleDateFormat iso = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.US);
        iso.setTimeZone(TimeZone.getTimeZone("UTC"));
        String safe = name.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replaceAll("[\\x00-\\x08\\x0B\\x0C\\x0E-\\x1F]", "");
        w.write("<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<gpx version=\"1.1\" creator=\"Rally Copilot\" xmlns=\"http://www.topografix.com/GPX/1/1\">\n<trk><name>" + safe + "</name><trkseg>\n");
        Point before = null;
        for (Point p : d.points) {
            if (before != null && p.ms - before.ms > GAP_MS) w.write("</trkseg><trkseg>\n");    // el hueco se ve, no se disimula
            w.write(String.format(Locale.US, "<trkpt lat=\"%.6f\" lon=\"%.6f\">", p.lat, p.lon));
            if (!Double.isNaN(p.ele)) w.write(String.format(Locale.US, "<ele>%.1f</ele>", p.ele));
            w.write("<time>" + iso.format(new Date(p.ms)) + "</time></trkpt>\n");
            before = p;
        }
        w.write("</trkseg></trk>\n</gpx>\n");
    }
}
