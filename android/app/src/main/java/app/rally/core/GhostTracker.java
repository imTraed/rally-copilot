package app.rally.core;

import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;

/**
 * Modo "fantasma": compara tu avance con el de un rival usando los tiempos publicados
 * por el organizador. No es tiempo real: interpola entre checkpoints.
 *
 * Con tu avance A (m) entre los checkpoints P y N:
 *   - hora a la que el rival estuvo en A = tP + (A - dP)/(dN - dP) * (tN - tP)
 *   - brecha = ahora - esa hora        (positivo = vas atrás)
 *   - velocidad necesaria para llegar a N a la misma hora que él = (dN - A) / (tN - ahora)
 */
public final class GhostTracker {

    public static final class Checkpoint {
        public final String name;
        public final double alongM;
        public final int sec;
        Checkpoint(String name, double alongM, int sec) { this.name = name; this.alongM = alongM; this.sec = sec; }
    }

    public static final class Status {
        public boolean active;          // hay rival y checkpoints
        public String rider = "";
        public boolean hasGap;
        public int gapSec;              // + atrás, - adelante
        public String nextName = "";
        public double distNextM = Double.NaN;
        public double requiredKmh = Double.NaN;  // NaN = ya no llegas a la hora del rival
        public double rivalSegKmh = Double.NaN;  // velocidad media del rival en este tramo
        public boolean finished;        // ya pasaste el último checkpoint
        public String text = "";
    }

    private static final Locale ES = Locale.forLanguageTag("es");
    private static final int HALF_DAY = 12 * 3600;
    private static final double CP_TOLERANCE_M = 10;   // a menos de esto antes del CP se considera alcanzado

    private Route route;
    private List<TimeEntry> times = new ArrayList<>();
    private String bib = "";
    private String riderName = "";
    private List<Checkpoint> cps = new ArrayList<>();
    private final List<String> unresolved = new ArrayList<>();

    public void setData(Route route, List<TimeEntry> times) {
        this.route = route;
        this.times = times == null ? new ArrayList<TimeEntry>() : times;
        rebuild();
    }

    /** Elige el rival por dorsal. Devuelve cuántos checkpoints se pudieron ubicar en la ruta. */
    public int select(String bib) {
        this.bib = bib == null ? "" : bib.trim();
        rebuild();
        return cps.size();
    }

    /** Checkpoints del CSV que no se encontraron en el GPX (ni por nombre ni por km). */
    public List<String> unresolved() { return Collections.unmodifiableList(unresolved); }

    public int checkpointCount() { return cps.size(); }

    private void rebuild() {
        cps = new ArrayList<>();
        unresolved.clear();
        riderName = "";
        if (route == null || bib.isEmpty()) return;

        for (TimeEntry e : times) {
            if (!e.bib.equalsIgnoreCase(bib)) continue;
            if (!e.rider.isEmpty()) riderName = e.rider;
            double along = Double.NaN;
            Route.Waypoint w = route.findWaypoint(e.checkpoint);
            if (w != null) along = w.alongM;
            else if (!Double.isNaN(e.km)) along = e.km * 1000.0;
            if (Double.isNaN(along)) { unresolved.add(e.checkpoint); continue; }
            cps.add(new Checkpoint(e.checkpoint, along, e.secOfDay));
        }
        Collections.sort(cps, new Comparator<Checkpoint>() {
            @Override public int compare(Checkpoint a, Checkpoint b) { return Double.compare(a.alongM, b.alongM); }
        });
        // Si la carrera cruza medianoche, los segundos siguen creciendo
        for (int i = 1; i < cps.size(); i++) {
            Checkpoint p = cps.get(i - 1), c = cps.get(i);
            int s = c.sec;
            while (s < p.sec - HALF_DAY) s += 86400;
            if (s != c.sec) cps.set(i, new Checkpoint(c.name, c.alongM, s));
        }
    }

    /**
     * @param alongM   avance actual sobre la ruta (m)
     * @param nowSec   hora actual en segundos del día
     * @param speedKmh velocidad actual (km/h), para comparar con la necesaria; <0 si se desconoce
     */
    public Status update(double alongM, int nowSec, double speedKmh) {
        Status s = new Status();
        if (cps.isEmpty()) return s;
        s.active = true;
        s.rider = bib + (riderName.isEmpty() ? "" : " " + riderName);

        int now = nowSec;
        if (now + HALF_DAY < cps.get(0).sec) now += 86400;

        int next = 0;
        while (next < cps.size() && cps.get(next).alongM - CP_TOLERANCE_M <= alongM) next++;
        int prev = next - 1;

        if (next >= cps.size()) {
            s.finished = true;
            s.text = "Pasaste el último checkpoint (" + cps.get(cps.size() - 1).name + ")";
            return s;
        }

        Checkpoint n = cps.get(next);
        s.nextName = n.name;
        s.distNextM = Math.max(0, n.alongM - alongM);

        if (prev >= 0) {
            Checkpoint p = cps.get(prev);
            double span = n.alongM - p.alongM;
            int dt = n.sec - p.sec;
            double frac = span <= 0 ? 0 : Math.max(0, Math.min(1, (alongM - p.alongM) / span));
            double tRival = p.sec + frac * dt;
            s.hasGap = true;
            s.gapSec = (int) Math.round(now - tRival);
            if (dt > 0 && span > 0) s.rivalSegKmh = (span / dt) * 3.6;
        }

        int timeLeft = n.sec - now;
        if (timeLeft > 0) s.requiredKmh = (s.distNextM / timeLeft) * 3.6;

        s.text = describe(s, speedKmh);
        return s;
    }

    private String describe(Status s, double speedKmh) {
        StringBuilder b = new StringBuilder();
        if (s.hasGap) {
            if (s.gapSec > 0) b.append("Vas ").append(mmss(s.gapSec)).append(" atrás de #").append(s.rider);
            else if (s.gapSec < 0) b.append("Vas ").append(mmss(-s.gapSec)).append(" adelante de #").append(s.rider);
            else b.append("Vas a la par de #").append(s.rider);
            b.append(" · ");
        } else {
            b.append("Rival #").append(s.rider).append(" · ");
        }
        b.append(s.nextName).append(" en ").append(km(s.distNextM));
        if (!Double.isNaN(s.requiredKmh)) {
            boolean behind = s.hasGap && s.gapSec > 0;
            b.append(behind ? " · necesitas " : " · mantén ≥ ")
             .append(String.format(ES, "%.0f", s.requiredKmh)).append(" km/h");
            if (behind && speedKmh >= 1) {
                b.append(String.format(ES, " (%+.0f)", s.requiredKmh - speedKmh));
            }
        } else {
            b.append(" · no alcanzas su hora en este tramo");
            if (!Double.isNaN(s.rivalSegKmh)) b.append(String.format(ES, " (él: %.0f km/h)", s.rivalSegKmh));
        }
        return b.toString();
    }

    static String mmss(int sec) {
        sec = Math.abs(sec);
        return sec >= 3600
                ? String.format(ES, "%d:%02d:%02d", sec / 3600, (sec % 3600) / 60, sec % 60)
                : String.format(ES, "%d:%02d", sec / 60, sec % 60);
    }

    static String km(double m) {
        return m >= 1000 ? String.format(ES, "%.1f km", m / 1000.0) : String.format(ES, "%.0f m", m);
    }
}
