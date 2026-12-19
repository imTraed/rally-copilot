package app.rally;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.Uri;
import android.provider.OpenableColumns;
import android.database.Cursor;

import app.rally.core.GpxParser;
import app.rally.core.Route;
import app.rally.core.RallyEngine;
import app.rally.core.TimesCsv;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;

/**
 * Guarda en el almacenamiento interno del teléfono el GPX activo y el CSV de tiempos,
 * para que todo funcione sin internet durante la carrera y sobreviva si Android mata el proceso.
 */
public final class RallyStore {
    private static final int MAX_BYTES = 30 * 1024 * 1024;
    private static final String PREFS = "rally";

    private RallyStore() {}

    private static File dir(Context c) {
        File d = new File(c.getFilesDir(), "rally");
        //noinspection ResultOfMethodCallIgnored
        d.mkdirs();
        return d;
    }

    // ---------------------------------------------------------------- GPX

    /** Importa un GPX desde un Uri (selector de archivos, "Abrir con", compartir). */
    public static Route importGpx(Context c, Uri uri) throws IOException {
        byte[] data = readAll(c.getContentResolver().openInputStream(uri));
        return importGpx(c, data, displayName(c, uri));
    }

    /** Importa un GPX en bytes (por ejemplo, el que descarga el WebView de Wikiloc). */
    public static Route importGpx(Context c, byte[] data, String fallbackName) throws IOException {
        Route r = GpxParser.parse(new ByteArrayInputStream(data), fallbackName);   // valida antes de guardar
        write(new File(dir(c), "route.gpx"), data);
        RallyEngine.get().setRoute(r);
        return r;
    }

    // ---------------------------------------------------------------- CSV de tiempos

    /** Importa el CSV del organizador. Devuelve el resultado con filas válidas y errores. */
    public static TimesCsv.Result importTimes(Context c, Uri uri) throws IOException {
        byte[] data = readAll(c.getContentResolver().openInputStream(uri));
        TimesCsv.Result res = TimesCsv.parse(new InputStreamReader(new ByteArrayInputStream(data), StandardCharsets.UTF_8));
        if (!res.entries.isEmpty()) {
            write(new File(dir(c), "times.csv"), data);
            RallyEngine.get().setTimes(res.entries);
        }
        return res;
    }

    // ---------------------------------------------------------------- Rival

    public static void saveRival(Context c, String bib) {
        prefs(c).edit().putString("rival", bib == null ? "" : bib.trim()).apply();
        RallyEngine.get().selectRival(bib);
    }

    public static String rival(Context c) { return prefs(c).getString("rival", ""); }

    // ---------------------------------------------------------------- Restaurar

    /** Recarga ruta, tiempos y rival guardados (al abrir la app o si Android reinicia el servicio). */
    public static void restore(Context c) {
        RallyEngine e = RallyEngine.get();
        try {
            if (e.route() == null) {
                File t = new File(dir(c), "times.csv");
                if (t.exists()) {
                    TimesCsv.Result r = TimesCsv.parse(new InputStreamReader(new FileInputStream(t), StandardCharsets.UTF_8));
                    e.setTimes(r.entries);
                }
                File g = new File(dir(c), "route.gpx");
                if (g.exists()) e.setRoute(GpxParser.parse(new FileInputStream(g), "Ruta"));
                e.selectRival(rival(c));
            }
        } catch (IOException ignored) {
            // archivo dañado: el usuario tendrá que volver a importarlo
        }
    }

    // ---------------------------------------------------------------- utilidades

    private static SharedPreferences prefs(Context c) { return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE); }

    public static byte[] readAll(InputStream in) throws IOException {
        if (in == null) throw new IOException("No se pudo abrir el archivo");
        try {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[16 * 1024];
            int n;
            while ((n = in.read(buf)) > 0) {
                out.write(buf, 0, n);
                if (out.size() > MAX_BYTES) throw new IOException("Archivo demasiado grande (> 30 MB)");
            }
            return out.toByteArray();
        } finally {
            in.close();
        }
    }

    private static void write(File f, byte[] data) throws IOException {
        FileOutputStream o = new FileOutputStream(f);
        try { o.write(data); } finally { o.close(); }
    }

    private static String displayName(Context c, Uri uri) {
        try (Cursor q = c.getContentResolver().query(uri, null, null, null, null)) {
            if (q != null && q.moveToFirst()) {
                int i = q.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (i >= 0) return q.getString(i).replaceAll("(?i)\\.gpx$", "");
            }
        } catch (RuntimeException ignored) { }
        return "Ruta";
    }
}
