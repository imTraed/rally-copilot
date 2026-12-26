package app.rally.core;

/**
 * Decide cuándo avisar. No depende de Android: recibe cada lectura con su hora y dice qué toca.
 *
 *  - Repite el aviso mientras sigas fuera, con el ritmo elegido.
 *  - Si empiezas lejos de la ruta (camino al inicio), avisa una vez y espera a que la alcances.
 *  - Permite silenciar un rato sin dejar de vigilar.
 */
public final class AlertPolicy {
    public enum Rhythm {
        /** Cada 6 s hasta volver: competición. */
        CONSTANT,
        /** Cinco avisos seguidos y luego uno cada 30 s. */
        NORMAL,
        /** Un aviso cada 2 min. */
        GENTLE;

        long delayMs(int sent) {
            switch (this) {
                case CONSTANT: return 6_000;
                case GENTLE: return 120_000;
                default: return sent < 5 ? 6_000 : 30_000;
            }
        }

        public static Rhythm of(String s) {
            for (Rhythm r : values()) if (r.name().equalsIgnoreCase(s)) return r;
            return NORMAL;
        }
    }

    public enum Event { NONE, OFF_ROUTE, BACK, FAR_FROM_START }

    /** A más de esta distancia al iniciar se entiende que aún vas hacia la ruta. */
    public static final double FAR_START_M = 500;

    private Rhythm rhythm = Rhythm.NORMAL;
    private boolean started, armed, alerting;
    private int sent;
    private long offSinceMs, nextMs, snoozeUntilMs;

    public void setRhythm(Rhythm r) {
        if (r == rhythm) return;
        rhythm = r;
        nextMs = 0;      // el ritmo nuevo se aplica ya, no al vencer la espera anterior
    }

    public boolean alerting() { return alerting; }
    public boolean armed() { return armed; }
    public long secondsOff(long now) { return alerting ? (now - offSinceMs) / 1000 : 0; }
    public void snooze(long now, long ms) { snoozeUntilMs = now + ms; }
    public boolean snoozed(long now) { return now < snoozeUntilMs; }

    /** Olvida el recorrido anterior (ruta nueva). */
    public void reset() {
        started = armed = alerting = false;
        sent = 0;
        snoozeUntilMs = nextMs = 0;
    }

    /** Procesa una lectura válida. {@code off} viene ya filtrado por {@link OffRouteDetector}. */
    public Event onFix(boolean off, double distM, double thresholdM, long now) {
        if (!started) {
            started = true;
            armed = distM <= FAR_START_M;
            if (!armed) return Event.FAR_FROM_START;
        }
        if (!armed) {
            if (distM > Math.max(thresholdM, 30)) return Event.NONE;   // llegar al inicio no exige clavar la traza
            armed = true;
        }
        if (!off) {
            if (!alerting) return Event.NONE;
            alerting = false;
            snoozeUntilMs = 0;
            return Event.BACK;
        }
        if (!alerting) {
            alerting = true;
            offSinceMs = now;
            sent = 0;
            nextMs = now;
        }
        return Event.NONE;
    }

    /** El reloj debe seguir sonando entre aviso y aviso. En el ritmo suave solo suena con cada aviso. */
    public boolean insisting(long now) { return alerting && !snoozed(now) && rhythm != Rhythm.GENTLE; }

    /** true si toca mandar un aviso ahora; cuenta el aviso como enviado. */
    public boolean due(long now) {
        if (!alerting || snoozed(now) || now < nextMs) return false;
        sent++;
        nextMs = now + rhythm.delayMs(sent);
        return true;
    }
}
