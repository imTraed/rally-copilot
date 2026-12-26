package app.rally.core;

import java.text.Normalizer;
import java.util.Locale;

/**
 * Texto de las alertas pensado para la pantalla de cualquier reloj. Los relojes económicos suelen
 * cortar el mensaje y no traen emojis ni tildes en su tipografía, así que lo importante va primero
 * y el modo compatible deja solo caracteres básicos.
 */
public final class WatchText {
    private WatchText() {}

    public static String title(double distM) { return "⚠️ FUERA DE RUTA " + distance(distM); }

    public static String body(String side, String cardinal, long secOff, String clock) {
        String where = side == null || side.isEmpty() ? "Ruta al " + cardinal : "Ruta " + side + " (" + cardinal + ")";
        // La hora hace distinto cada aviso: algunos relojes descartan mensajes repetidos.
        return where + " · fuera " + secOff / 60 + ":" + String.format(Locale.US, "%02d", secOff % 60) + " · " + clock;
    }

    public static String distance(double m) {
        return m < 1000 ? Math.round(m) + " m" : String.format(Locale.US, "%.1f km", m / 1000);
    }

    /**
     * Los metros como número de llamada: muchos relojes solo muestran el número. Siempre seis cifras, para
     * que nunca coincida con uno de emergencias (911, 112…) si alguien devuelve la llamada desde el reloj.
     */
    public static String callNumber(double m) {
        return String.format(Locale.US, "%06d", Math.max(0, Math.min(999999, Math.round(m))));
    }

    /** Hacia dónde queda la ruta según tu sentido de marcha. Vacío si no se conoce el rumbo. */
    public static String side(double bearingToRoute, double heading) {
        if (Double.isNaN(heading)) return "";
        double d = ((bearingToRoute - heading) % 360 + 540) % 360 - 180;
        if (Math.abs(d) <= 45) return "de frente";
        if (Math.abs(d) >= 135) return "detrás";
        return d > 0 ? "a tu derecha" : "a tu izquierda";
    }

    /** Quita tildes, emojis y símbolos que muchos relojes muestran como cuadros. */
    public static String plain(String s) {
        return Normalizer.normalize(s.replace("·", "-").replace("→", ">"), Normalizer.Form.NFD)
                .replaceAll("[^\\x20-\\x7E]", "").replaceAll(" +", " ").trim();
    }
}
