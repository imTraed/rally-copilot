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
import java.util.Arrays;
import java.util.Locale;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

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

    /** Importa un GPX en bytes (por ejemplo, el que entrega el mapa). */
    public static Route importGpx(Context c, byte[] data, String fallbackName) throws IOException {
        if (data.length > 4 && data[0] == 'P' && data[1] == 'K') data = firstGpxInZip(data);
        // Sin la marca BOM: el mapa devuelve el texto sin ella y parecería otra ruta.
        if (data.length > 3 && (data[0] & 255) == 0xEF && (data[1] & 255) == 0xBB && (data[2] & 255) == 0xBF) data = Arrays.copyOfRange(data, 3, data.length);
        File saved = routeFile(c);
        Route current = RallyEngine.get().route();
        // El mapa vuelve a guardar la ruta al abrirse: si es la misma, no reiniciar la vigilancia.
        if (current != null && saved.exists() && Arrays.equals(data, readAll(new FileInputStream(saved)))) return current;
        Route r = GpxParser.parse(new ByteArrayInputStream(data), fallbackName);   // valida antes de guardar
        write(saved, data);
        keepInLibrary(c, r.name, data);
        RallyEngine.get().setRoute(r);
        return r;
    }

    // ---------------------------------------------------------------- Mis rutas

    private static File library(Context c) {
        File d = new File(dir(c), "rutas");
        //noinspection ResultOfMethodCallIgnored
        d.mkdirs();
        return d;
    }

    /** Conserva cada ruta importada. Si ya había otra distinta con el mismo nombre, no la pisa. */
    private static void keepInLibrary(Context c, String name, byte[] data) throws IOException {
        String base = fileName(name);
        File f = new File(library(c), base + ".gpx");
        for (int i = 2; f.exists() && !Arrays.equals(data, readAll(new FileInputStream(f))); i++) f = new File(library(c), base + " " + i + ".gpx");
        if (!f.exists()) write(f, data);
        //noinspection ResultOfMethodCallIgnored
        f.setLastModified(System.currentTimeMillis());
    }

    /** Rutas guardadas, primero la usada más recientemente. */
    static File[] saved(Context c) {
        File[] all = library(c).listFiles((d, n) -> n.endsWith(".gpx"));
        if (all == null) return new File[0];
        Arrays.sort(all, (a, b) -> Long.compare(b.lastModified(), a.lastModified()));
        return all;
    }

    static String fileName(String route) {
        String name = route.replaceAll("[^\\p{L}\\p{N} _-]", "").trim();
        if (name.length() > 60) name = name.substring(0, 60).trim();
        return name.isEmpty() ? "ruta" : name;
    }

    public static File routeFile(Context c) { return new File(dir(c), "route.gpx"); }

    private static byte[] firstGpxInZip(byte[] zip) throws IOException {
        ZipInputStream z = new ZipInputStream(new ByteArrayInputStream(zip));
        ZipEntry e;
        while ((e = z.getNextEntry()) != null) {
            if (e.getName().toLowerCase(Locale.ROOT).endsWith(".gpx")) return readAll(z);
        }
        throw new IOException("El archivo comprimido no trae un .gpx");
    }

    /** Copia la ruta activa a una carpeta temporal, con un nombre legible, para poder enviarla. */
    public static File copyForSharing(Context c) throws IOException {
        Route r = RallyEngine.get().route();
        if (r == null) throw new IOException("Carga primero una ruta");
        return copyForSharing(c, routeFile(c), fileName(r.name) + ".gpx");
    }

    static File copyForSharing(Context c, File source, String name) throws IOException {
        File d = new File(c.getCacheDir(), "compartir");
        //noinspection ResultOfMethodCallIgnored
        d.mkdirs();
        File[] old = d.listFiles();
        //noinspection ResultOfMethodCallIgnored
        if (old != null) for (File f : old) f.delete();
        File out = new File(d, name);
        write(out, readAll(new FileInputStream(source)));
        return out;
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
