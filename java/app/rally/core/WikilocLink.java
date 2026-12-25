package app.rally.core;

import java.net.URI;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Reconoce enlaces de Wikiloc (web, app y enlaces cortos loc.wiki) dentro de un texto compartido. */
public final class WikilocLink {
    private static final Pattern URL = Pattern.compile("https?://[^\\s<>\"']+", Pattern.CASE_INSENSITIVE);
    private static final Pattern SLUG_ID = Pattern.compile("-(\\d+)/?$");
    private static final Pattern SHORT_ID = Pattern.compile("^/t/(\\d+)/?$");
    private static final Pattern QUERY_ID = Pattern.compile("(?:^|&)id=(\\d+)(?:&|$)");

    /** Enlace siempre en https, listo para abrir. */
    public final String url;
    /** Número de ruta, o null si el enlace no apunta a una ruta concreta. */
    public final String trailId;

    private WikilocLink(String url, String trailId) { this.url = url; this.trailId = trailId; }

    /** Primer enlace de Wikiloc del texto, o null si no hay ninguno. */
    public static WikilocLink find(String text) {
        if (text == null) return null;
        Matcher m = URL.matcher(text);
        while (m.find()) {
            WikilocLink l = parse(m.group().replaceAll("[.,;:!?)\\]]+$", ""));
            if (l != null) return l;
        }
        return null;
    }

    /** true si el host pertenece a Wikiloc. Compara el dominio completo: "wikiloc.com.otro.com" no vale. */
    public static boolean isWikilocHost(String host) {
        if (host == null) return false;
        String h = host.toLowerCase(Locale.ROOT);
        return h.equals("wikiloc.com") || h.endsWith(".wikiloc.com") || h.equals("loc.wiki");
    }

    /** Página oficial de descarga de la ruta, o null si no se conoce su número. */
    public String downloadPage() {
        return trailId == null ? null : "https://es.wikiloc.com/wikiloc/download.do?id=" + trailId + "&event=file";
    }

    private static WikilocLink parse(String raw) {
        try {
            URI u = new URI(raw);
            if (!isWikilocHost(u.getHost()) || u.getRawUserInfo() != null) return null;
            String path = u.getRawPath() == null ? "" : u.getRawPath();
            String query = u.getRawQuery() == null ? "" : u.getRawQuery();
            String id = null;
            for (Matcher m : new Matcher[]{SHORT_ID.matcher(path), SLUG_ID.matcher(path), QUERY_ID.matcher(query)}) {
                if (m.find()) { id = m.group(1); break; }
            }
            return new WikilocLink("https" + raw.substring(raw.indexOf(':')), id);
        } catch (java.net.URISyntaxException e) {
            return null;
        }
    }
}
