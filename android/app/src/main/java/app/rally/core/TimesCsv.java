package app.rally.core;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.Reader;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * CSV de tiempos del organizador. Una fila por piloto y checkpoint. Ejemplo:
 *
 *   dorsal,piloto,checkpoint,km,hora
 *   12,Juan Perez,CP1,12.4,10:03:25
 *   12,Juan Perez,CP2,30.1,10:41:02
 *
 * Reglas: separador "," o ";" (se detecta solo); encabezado obligatorio; columnas requeridas:
 * dorsal, checkpoint, hora. "piloto" y "km" son opcionales. Si no hay km, el checkpoint se ubica
 * por su nombre contra los waypoints del GPX.
 */
public final class TimesCsv {
    private TimesCsv() {}

    public static final class Result {
        public final List<TimeEntry> entries = new ArrayList<>();
        public final List<String> errors = new ArrayList<>();
    }

    private static final Pattern TIME = Pattern.compile("^(\\d{1,2}):(\\d{2})(?::(\\d{2})(?:[.,]\\d+)?)?$");

    public static Result parse(Reader reader) throws IOException {
        Result res = new Result();
        BufferedReader br = new BufferedReader(reader);
        String header = br.readLine();
        if (header == null) { res.errors.add("Archivo vacío"); return res; }
        if (header.startsWith("\uFEFF")) header = header.substring(1);   // BOM de Excel

        char delim = count(header, ';') > count(header, ',') ? ';' : ',';
        List<String> cols = split(header, delim);
        int cBib = -1, cRider = -1, cCp = -1, cKm = -1, cTime = -1;
        for (int i = 0; i < cols.size(); i++) {
            String k = key(cols.get(i));
            if (k.equals("dorsal") || k.equals("numero") || k.equals("nro") || k.equals("bib") || k.equals("number") || k.equals("no")) cBib = i;
            else if (k.equals("piloto") || k.equals("nombre") || k.equals("rider") || k.equals("name") || k.equals("competidor")) cRider = i;
            else if (k.equals("checkpoint") || k.equals("cp") || k.equals("punto") || k.equals("control") || k.equals("prime")) cCp = i;
            else if (k.equals("km") || k.equals("distancia") || k.equals("distance")) cKm = i;
            else if (k.equals("hora") || k.equals("tiempo") || k.equals("time") || k.equals("horapaso")) cTime = i;
        }
        if (cBib < 0 || cCp < 0 || cTime < 0) {
            res.errors.add("Encabezado no reconocido. Usa: dorsal,piloto,checkpoint,km,hora");
            return res;
        }

        String line;
        int n = 1;
        while ((line = br.readLine()) != null) {
            n++;
            if (line.trim().isEmpty()) continue;
            List<String> f = split(line, delim);
            try {
                String bib = get(f, cBib), cp = get(f, cCp), t = get(f, cTime);
                if (bib.isEmpty() || cp.isEmpty()) throw new IllegalArgumentException("dorsal o checkpoint vacío");
                Matcher m = TIME.matcher(t);
                if (!m.matches()) throw new IllegalArgumentException("hora inválida '" + t + "' (usa HH:MM:SS)");
                int sec = Integer.parseInt(m.group(1)) * 3600 + Integer.parseInt(m.group(2)) * 60
                        + (m.group(3) == null ? 0 : Integer.parseInt(m.group(3)));
                double km = Double.NaN;
                if (cKm >= 0 && !get(f, cKm).isEmpty()) km = Double.parseDouble(get(f, cKm).replace(',', '.'));
                res.entries.add(new TimeEntry(bib, cRider >= 0 ? get(f, cRider) : "", cp, km, sec));
            } catch (RuntimeException e) {
                res.errors.add("Línea " + n + ": " + e.getMessage());
            }
        }
        return res;
    }

    private static String get(List<String> f, int i) { return i < f.size() ? f.get(i).trim() : ""; }

    private static int count(String s, char c) {
        int n = 0;
        for (int i = 0; i < s.length(); i++) if (s.charAt(i) == c) n++;
        return n;
    }

    /** Normaliza un nombre de columna: sin tildes, minúsculas, solo letras y números. */
    private static String key(String s) {
        String t = Normalizer.normalize(s, Normalizer.Form.NFD).replaceAll("\\p{M}+", "");
        return t.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]", "");
    }

    /** Divide una línea respetando comillas dobles. */
    private static List<String> split(String line, char delim) {
        List<String> out = new ArrayList<>();
        StringBuilder cur = new StringBuilder();
        boolean q = false;
        for (int i = 0; i < line.length(); i++) {
            char c = line.charAt(i);
            if (c == '"') {
                if (q && i + 1 < line.length() && line.charAt(i + 1) == '"') { cur.append('"'); i++; }
                else q = !q;
            } else if (c == delim && !q) { out.add(cur.toString()); cur.setLength(0); }
            else cur.append(c);
        }
        out.add(cur.toString());
        return out;
    }
}
