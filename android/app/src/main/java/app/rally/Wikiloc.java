package app.rally;

import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;

import app.rally.core.WikilocLink;

/**
 * Puente con la app de Wikiloc del teléfono. Aquí no se inicia sesión: se usa la cuenta que ya
 * está abierta en Wikiloc y es ella quien entrega el GPX al compartir la ruta como archivo.
 */
final class Wikiloc {
    private static final String APP = "com.wikiloc.wikilocandroid";
    static final String HOW = "En Wikiloc: Compartir → «Compartir ruta como archivo» → Rally Copilot";

    static boolean installed(Context c) { return c.getPackageManager().getLaunchIntentForPackage(APP) != null; }

    static boolean owns(Uri uri) { return uri != null && uri.getAuthority() != null && uri.getAuthority().startsWith(APP); }

    /** La trae al frente tal como estaba; sin ella, abre su web en el navegador. */
    static boolean open(Context c) {
        Intent app = c.getPackageManager().getLaunchIntentForPackage(APP);
        return start(c, app != null ? app : web("https://es.wikiloc.com/"));
    }

    /** Abre esa ruta en la app de Wikiloc o, si no está, la descarga oficial en el navegador. */
    static boolean open(Context c, WikilocLink link) {
        if (!installed(c)) return start(c, web(link.trailId != null ? link.downloadPage() : link.url));
        if (start(c, web(link.url).setPackage(APP))) return true;
        return link.trailId != null && start(c, web("https://loc.wiki/t/" + link.trailId).setPackage(APP)) || open(c);
    }

    private static Intent web(String url) { return new Intent(Intent.ACTION_VIEW, Uri.parse(url)).addCategory(Intent.CATEGORY_BROWSABLE); }

    private static boolean start(Context c, Intent i) {
        try {
            c.startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            return true;
        } catch (ActivityNotFoundException | SecurityException e) {
            return false;
        }
    }

    private Wikiloc() {}
}
