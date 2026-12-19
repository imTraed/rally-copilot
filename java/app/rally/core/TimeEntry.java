package app.rally.core;

/** Un tiempo de paso publicado por el organizador: piloto X pasó por el checkpoint Y a la hora Z. */
public final class TimeEntry {
    public final String bib;        // dorsal (texto: "12", "12A")
    public final String rider;      // nombre (opcional)
    public final String checkpoint; // nombre del checkpoint (debe coincidir con el <wpt> del GPX)
    public final double km;         // km sobre la ruta (opcional, NaN si no viene)
    public final int secOfDay;      // hora del día en segundos (puede pasar de 86400 si cruza medianoche)

    public TimeEntry(String bib, String rider, String checkpoint, double km, int secOfDay) {
        this.bib = bib; this.rider = rider; this.checkpoint = checkpoint;
        this.km = km; this.secOfDay = secOfDay;
    }
}
