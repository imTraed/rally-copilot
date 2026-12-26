package app.rally;

import android.app.Activity;
import android.content.Context;
import android.content.res.Configuration;
import android.os.Build;
import android.view.View;

/** Modo claro u oscuro de las pantallas propias: el del teléfono, salvo que se fije uno en Personalizar. */
final class AppMode {
    static final int DARK = 0xFF17191E, LIGHT = 0xFFF7F8F3;

    static boolean systemDark(Context c) {
        return (c.getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
    }

    static boolean dark(Context c) {
        String mode = c.getSharedPreferences("mode", Context.MODE_PRIVATE).getString("mode", "auto");
        return "auto".equals(mode) ? systemDark(c) : "dark".equals(mode);
    }

    static void save(Context c, String mode) {
        c.getSharedPreferences("mode", Context.MODE_PRIVATE).edit().putString("mode", mode).apply();
    }

    /** Llamar antes de super.onCreate(). */
    static void applyTheme(Activity a) {
        a.setTheme(dark(a) ? android.R.style.Theme_DeviceDefault_NoActionBar : android.R.style.Theme_DeviceDefault_Light_NoActionBar);
    }

    /** Barras del sistema a juego, con iconos que contrasten. */
    static void applyBars(Activity a) {
        boolean dark = dark(a);
        a.getWindow().setStatusBarColor(dark ? DARK : LIGHT);
        // Antes de Android 8 los iconos de la barra inferior son siempre blancos.
        a.getWindow().setNavigationBarColor(dark || Build.VERSION.SDK_INT < 26 ? DARK : LIGHT);
        int flags = dark ? 0 : View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
        if (!dark && Build.VERSION.SDK_INT >= 26) flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
        a.getWindow().getDecorView().setSystemUiVisibility(flags);
    }

    private AppMode() {}
}
