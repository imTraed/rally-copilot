package app.rally.core;

/** Utilidades geodésicas básicas. Entradas en grados, salidas en metros / grados. */
public final class Geo {
    /** Radio medio de la Tierra (m). */
    public static final double R = 6371008.8;

    private static final String[] DIRS = {"N", "NE", "E", "SE", "S", "SO", "O", "NO"};

    private Geo() {}

    /** Distancia entre dos puntos (fórmula de haversine). */
    public static double haversine(double lat1, double lon1, double lat2, double lon2) {
        double p1 = Math.toRadians(lat1), p2 = Math.toRadians(lat2);
        double dp = p2 - p1, dl = Math.toRadians(lon2 - lon1);
        double a = Math.sin(dp / 2) * Math.sin(dp / 2)
                + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) * Math.sin(dl / 2);
        return 2 * R * Math.asin(Math.min(1.0, Math.sqrt(a)));
    }

    /** Rumbo inicial de A hacia B, 0..360 (0 = norte, 90 = este). */
    public static double bearing(double lat1, double lon1, double lat2, double lon2) {
        double p1 = Math.toRadians(lat1), p2 = Math.toRadians(lat2);
        double dl = Math.toRadians(lon2 - lon1);
        double y = Math.sin(dl) * Math.cos(p2);
        double x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
        return (Math.toDegrees(Math.atan2(y, x)) + 360.0) % 360.0;
    }

    /** Rumbo en texto: N, NE, E, SE, S, SO, O, NO. */
    public static String cardinal(double bearingDeg) {
        return DIRS[(int) Math.round(bearingDeg / 45.0) % 8];
    }
}
