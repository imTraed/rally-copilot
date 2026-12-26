package app.rally;

import android.content.Context;
import android.location.Location;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.BufferedWriter;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStreamWriter;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Arrays;
import java.util.Date;
import java.util.Locale;

import app.rally.core.GpxParser;
import app.rally.core.RallyEngine;
import app.rally.core.Route;
import app.rally.core.TrackLog;

/**
 * Respaldo del recorrido, aparte de Wikiloc. Mientras graba escribe "activo.track"; al terminar se aparta como
 * "fin-*.track" y se convierte en GPX. El original solo se borra cuando el GPX ya está escrito.
 */
final class Recorder {
    /** Un recorrido cortado se puede continuar durante este tiempo. */
    private static final long RESUME_MS = 3 * 60 * 60_000L;
    private static TrackLog log;
    private static boolean failed;

    private Recorder() {}

    private static File dir(Context c) {
        File d = new File(c.getFilesDir(), "rally/recorridos");
        //noinspection ResultOfMethodCallIgnored
        d.mkdirs();
        return d;
    }
    private static File active(Context c) { return new File(dir(c), "activo.track"); }
    private static File routeOf(File track) { return new File(track.getParentFile(), track.getName().replace(".track", ".ruta")); }

    static synchronized boolean recording() { return log != null; }
    static synchronized double meters() { return log == null ? 0 : log.data.meters; }

    /** Graba la ruta activa. Si quedó un recorrido reciente de esa misma ruta, lo continúa. */
    static synchronized void start(Context c, Route route) throws IOException {
        if (route == null) throw new IOException("sin ruta");
        if (log != null && log.data.isFor(route)) return;
        if (log != null || (active(c).exists() && !resumable(c, route))) stop(c);
        File f = active(c);
        if (!f.exists()) copy(RallyStore.routeFile(c), routeOf(f));    // para comparar al final aunque cambies de ruta
        log = new TrackLog(f, route);
        failed = false;
    }

    static synchronized boolean resumable(Context c, Route route) {
        File f = active(c);
        try {
            return f.exists() && System.currentTimeMillis() - f.lastModified() < RESUME_MS && TrackLog.header(f).isFor(route);
        } catch (IOException e) { return false; }
    }

    /** false la primera vez que no se puede escribir (por ejemplo, sin espacio): hay que avisar. */
    static synchronized boolean add(Location l) {
        if (log == null) return true;
        try {
            log.add(l.getTime(), l.getLatitude(), l.getLongitude(), l.hasAltitude() ? l.getAltitude() : Double.NaN, l.hasAccuracy() ? l.getAccuracy() : 10f);
            failed = false;
            return true;
        } catch (IOException e) {
            boolean first = !failed;
            failed = true;
            return !first;
        }
    }
    static synchronized boolean failing() { return failed; }

    /** Cierra el recorrido. Es inmediato; el GPX se escribe después con {@link #convert}. */
    static synchronized void stop(Context c) {
        if (log != null) try { log.close(); } catch (IOException ignored) { }
        log = null;
        failed = false;
        File f = active(c), done = new File(dir(c), "fin-" + System.currentTimeMillis() + ".track");
        if (!f.exists()) return;
        //noinspection ResultOfMethodCallIgnored
        routeOf(f).renameTo(routeOf(done));
        //noinspection ResultOfMethodCallIgnored
        f.renameTo(done);
    }

    /** Al abrir la app: guarda lo que quedó cortado y ya no se va a continuar. */
    static void recover(Context c) {
        synchronized (Recorder.class) {
            File f = active(c);
            if (log == null && f.exists() && System.currentTimeMillis() - f.lastModified() >= RESUME_MS) stop(c);
        }
        convert(c);
    }

    private static final Object CONVERT = new Object();

    static void convert(Context c) {
        synchronized (CONVERT) {
            File[] all = pending(c);
            for (File f : all) try { convert(c, f); } catch (IOException | JSONException | RuntimeException ignored) { }   // se conserva y se reintenta
        }
    }
    private static File[] pending(Context c) {
        File[] all = dir(c).listFiles((d, n) -> n.startsWith("fin-") && n.endsWith(".track"));
        return all == null ? new File[0] : all;
    }

    private static void convert(Context c, File raw) throws IOException, JSONException {
        TrackLog.Data d = TrackLog.read(raw);
        File plan = routeOf(raw);
        if (d.points.size() >= 2) {
            Date from = new Date(d.points.get(0).ms);
            String when = new SimpleDateFormat("yyyy-MM-dd HH.mm.ss", Locale.US).format(from);
            String base = RallyStore.fileName(d.route) + " " + when;
            JSONObject info = new JSONObject().put("file", base + ".gpx").put("name", d.route).put("start", from.getTime())
                    .put("meters", Math.round(d.meters)).put("seconds", d.millis() / 1000);
            try {
                TrackLog.Result r = TrackLog.compare(d, GpxParser.parse(new FileInputStream(plan), d.route));
                info.put("percent", r.percent).put("finished", r.finished);
            } catch (IOException | RuntimeException ignored) { }       // sin la ruta no se puede comparar, pero el recorrido vale igual
            File part = new File(dir(c), base + ".parte");
            try (FileOutputStream out = new FileOutputStream(part)) {
                BufferedWriter w = new BufferedWriter(new OutputStreamWriter(out, StandardCharsets.UTF_8));
                TrackLog.gpx(d, "Mi recorrido · " + d.route, w);
                w.flush();
                out.getFD().sync();
            }
            if (!part.renameTo(new File(dir(c), base + ".gpx"))) throw new IOException("no se pudo guardar");
            try (FileOutputStream out = new FileOutputStream(new File(dir(c), base + ".json"))) { out.write(info.toString().getBytes(StandardCharsets.UTF_8)); }
        }
        //noinspection ResultOfMethodCallIgnored
        raw.delete();
        //noinspection ResultOfMethodCallIgnored
        plan.delete();
    }

    /** Recorridos guardados, el más reciente primero. */
    static JSONArray list(Context c) {
        File[] all = dir(c).listFiles((d, n) -> n.endsWith(".gpx"));
        JSONArray out = new JSONArray();
        if (all == null) return out;
        Arrays.sort(all, (a, b) -> Long.compare(b.lastModified(), a.lastModified()));
        for (File f : all) try {
            File info = new File(dir(c), f.getName().replace(".gpx", ".json"));
            out.put(info.exists() ? new JSONObject(new String(RallyStore.readAll(new FileInputStream(info)), StandardCharsets.UTF_8))
                    : new JSONObject().put("file", f.getName()).put("name", f.getName().replace(".gpx", "")).put("start", f.lastModified()));
        } catch (IOException | JSONException ignored) { }
        return out;
    }

    static JSONObject status(Context c) throws JSONException {
        Route route = RallyEngine.get().route();
        JSONObject s = new JSONObject().put("route", route == null ? "" : route.name);
        synchronized (Recorder.class) {
            s.put("recording", log != null).put("failing", failed).put("meters", Math.round(meters()))
             .put("same", log != null && log.data.isFor(route)).put("unfinished", log == null && resumable(c, route));
        }
        return s.put("saving", pending(c).length > 0);
    }

    /** Solo nombres que están en la carpeta: nunca otra ruta del teléfono. */
    static File find(Context c, String name) throws IOException {
        File[] all = dir(c).listFiles((d, n) -> n.endsWith(".gpx") && n.equals(name));
        if (all == null || all.length != 1) throw new IOException("no encontré ese recorrido");
        return all[0];
    }

    static void delete(Context c, String name) throws IOException {
        File f = find(c, name);
        //noinspection ResultOfMethodCallIgnored
        f.delete();
        //noinspection ResultOfMethodCallIgnored
        new File(dir(c), name.replace(".gpx", ".json")).delete();
    }

    private static void copy(File from, File to) throws IOException {
        byte[] data = RallyStore.readAll(new FileInputStream(from));
        try (FileOutputStream out = new FileOutputStream(to)) { out.write(data); }
    }
}
