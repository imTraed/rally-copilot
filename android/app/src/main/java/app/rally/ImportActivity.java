package app.rally;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import androidx.core.app.NotificationManagerCompat;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

import app.rally.core.Route;
import app.rally.core.WikilocLink;

/**
 * Puerta de entrada de rutas, como panel sobre la app desde la que se comparte.
 *  1) Ruta como archivo desde Wikiloc -> un toque activa los avisos y te deja en Wikiloc.
 *  2) Enlace de Wikiloc -> abre esa ruta en la app de Wikiloc, con la cuenta que ya tiene.
 *  3) Cualquier otro .gpx (también el que te envía otra persona) -> al mapa.
 */
public class ImportActivity extends Activity {
    private Boolean record;       // null: seguir como estaba
    private static final int LIME = 0xFFD8F34A, INK = 0xFF15170D;

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        Intent in = getIntent();

        // El archivo manda: WhatsApp y otras apps adjuntan el GPX junto con un texto.
        Uri uri = fileUri(in);
        if (uri != null) { importFile(uri); return; }
        WikilocLink link = WikilocLink.find(in.getStringExtra(Intent.EXTRA_TEXT));
        if (link == null) {
            toast("No encontré una ruta de Wikiloc ni un archivo GPX");
            finish();
        } else if (Wikiloc.installed(this)) {
            panel("Comparte la ruta como archivo", Wikiloc.HOW + ". Se usa la cuenta que ya tienes en Wikiloc.",
                    "Abrir ruta en Wikiloc", () -> openLink(link), "Cancelar", this::finish);
        } else {
            panel("Descarga la ruta en tu navegador", "No tienes la app de Wikiloc. Descarga el GPX en su web y ábrelo con Rally Copilot.",
                    "Abrir navegador", () -> openLink(link), "Cancelar", this::finish);
        }
    }

    private void openLink(WikilocLink link) {
        if (!Wikiloc.open(this, link)) toast("No se pudo abrir la ruta");
        finish();
    }

    private void importFile(Uri uri) {
        new Thread(() -> {
            Route r = null;
            String error = null;
            try {
                r = RallyStore.importGpx(this, uri);
            } catch (Exception e) {
                error = "No se pudo importar: " + e.getMessage();
            }
            final Route route = r;
            final String problem = error;
            runOnUiThread(() -> {
                if (isFinishing() || isDestroyed()) return;
                if (route == null) { toast(problem); finish(); }
                else if (Wikiloc.owns(uri)) askGuard(route);
                else openMap(route);
            });
        }).start();
    }

    private void askGuard(Route r) {
        RallyMapActivity.routeStale = true;       // si el mapa ya estaba abierto, que muestre esta ruta
        // Cada persona usa siempre la misma forma: la última elegida queda como botón principal.
        SharedPreferences prefs = getSharedPreferences("wikiloc", MODE_PRIVATE);
        Runnable stay = () -> { prefs.edit().putBoolean("mapa", false).apply(); askRecord(r); };
        Runnable map = () -> { prefs.edit().putBoolean("mapa", true).apply(); openMap(r); };
        String km = String.format(Locale.forLanguageTag("es"), "%.1f km", r.totalM / 1000);
        String text = km + " · Te aviso en el teléfono y el reloj si te sales. Wikiloc sigue grabando en los dos casos si ya iniciaste la grabación.";
        if (prefs.getBoolean("mapa", false)) panel(r.name, text, "Ver en Rally Copilot", map, "Quedarme en Wikiloc con avisos", stay);
        else panel(r.name, text, "Quedarme en Wikiloc con avisos", stay, "Ver en Rally Copilot", map);
    }

    /** Si ya se está grabando esta misma ruta no hay nada que preguntar. */
    private void askRecord(Route r) {
        boolean busy, cut;
        try {
            org.json.JSONObject s = Recorder.status(this);
            busy = s.getBoolean("same");
            cut = s.getBoolean("unfinished");
        } catch (org.json.JSONException e) { busy = cut = false; }
        if (busy) { startGuard(); return; }
        panel(cut ? "¿Continuar la grabación?" : "¿Grabar también aquí?",
                (cut ? "Quedó un recorrido de esta ruta sin terminar. " : "") + "Es una copia de respaldo por si Wikiloc falla. La de Wikiloc se inicia allí: «Sigue esta ruta» y después «Iniciar».",
                cut ? "Continuar grabando" : "Grabar y seguir", () -> { record = true; startGuard(); },
                "Solo seguir la ruta", () -> { record = false; startGuard(); });
    }

    private void openMap(Route r) {
        toast("Ruta cargada: " + r.name);
        startActivity(RallyMapActivity.openImported(this));
        finish();
    }

    // ------------------------------------------------------------------ Avisos

    private boolean granted(String p) { return checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED; }

    private void startGuard() {
        List<String> missing = new ArrayList<>();
        if (!granted(Manifest.permission.ACCESS_FINE_LOCATION)) {
            missing.add(Manifest.permission.ACCESS_FINE_LOCATION);
            missing.add(Manifest.permission.ACCESS_COARSE_LOCATION);
        }
        if (Build.VERSION.SDK_INT >= 33 && !granted(Manifest.permission.POST_NOTIFICATIONS)) missing.add(Manifest.permission.POST_NOTIFICATIONS);
        if (missing.isEmpty()) guardReady();
        else requestPermissions(missing.toArray(new String[0]), 1);
    }

    @Override public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(code, permissions, results);
        if (results.length > 0) guardReady();     // vacío: el diálogo se interrumpió
    }

    /** Sin ubicación o sin notificaciones no hay avisos: se dice y no se finge que vigila. */
    private void guardReady() {
        if (!granted(Manifest.permission.ACCESS_FINE_LOCATION)) { toast("Sin la ubicación precisa no puedo avisarte"); return; }
        if (!NotificationManagerCompat.from(this).areNotificationsEnabled()) { toast("Activa las notificaciones de Rally Copilot para recibir los avisos"); return; }
        try {
            if (record == null) RallyService.start(this); else RallyService.start(this, record);
        } catch (RuntimeException e) {
            toast("No se pudieron activar los avisos. Inténtalo otra vez.");
            return;
        }
        toast(Boolean.TRUE.equals(record) ? "Avisos y grabación en marcha. En Wikiloc toca «Sigue esta ruta» e «Iniciar»" : "Avisos en marcha. Ya puedes seguir la ruta en Wikiloc");
        finish();
    }

    // ------------------------------------------------------------------ Panel

    private void panel(String title, String text, String yes, Runnable onYes, String no, Runnable onNo) {
        boolean dark = AppMode.dark(this);
        int ink = dark ? Color.WHITE : INK;
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(0x99000000);
        root.setOnClickListener(v -> finish());

        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setPadding(dp(22), dp(22), dp(22), dp(14));
        card.setBackground(round(dark ? AppMode.DARK : AppMode.LIGHT, 26));
        card.setClickable(true);                  // tocar el panel no lo cierra
        card.addView(label(title, 21, ink, true));
        TextView body = label(text, 15, dark ? 0xFFB9BEC6 : 0xFF565C4C, false);
        body.setPadding(0, dp(8), 0, dp(18));
        card.addView(body);
        card.addView(button(yes, INK, round(LIME, 18), onYes));
        card.addView(button(no, ink, round(Color.TRANSPARENT, 18), onNo));

        FrameLayout.LayoutParams at = new FrameLayout.LayoutParams(Math.min(getResources().getDisplayMetrics().widthPixels - dp(24), dp(460)),
                ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL);
        root.addView(card, at);
        root.setOnApplyWindowInsetsListener((v, insets) -> {   // por encima de la barra de gestos
            at.bottomMargin = insets.getSystemWindowInsetBottom() + dp(12);
            card.setLayoutParams(at);
            return insets;
        });
        at.bottomMargin = dp(12);
        setContentView(root);
    }

    private TextView label(String text, int size, int color, boolean bold) {
        TextView t = new TextView(this);
        t.setText(text);
        t.setTextSize(size);
        t.setTextColor(color);
        if (bold) t.setTypeface(Typeface.DEFAULT_BOLD);
        return t;
    }

    private View button(String text, int color, GradientDrawable background, Runnable action) {
        Button b = new Button(this);
        b.setText(text);
        b.setTextSize(17);
        b.setAllCaps(false);
        b.setTextColor(color);
        b.setTypeface(Typeface.DEFAULT_BOLD);
        b.setBackground(background);
        b.setMinimumHeight(dp(56));
        b.setOnClickListener(v -> action.run());
        return b;
    }

    private GradientDrawable round(int color, int radius) {
        GradientDrawable d = new GradientDrawable();
        d.setColor(color);
        d.setCornerRadius(dp(radius));
        return d;
    }

    private int dp(int v) { return Math.round(v * getResources().getDisplayMetrics().density); }
    private void toast(String m) { Toast.makeText(this, m, Toast.LENGTH_LONG).show(); }

    @SuppressWarnings("deprecation")
    private static Uri fileUri(Intent in) {
        if (Intent.ACTION_VIEW.equals(in.getAction())) return in.getData();
        if (Intent.ACTION_SEND.equals(in.getAction())) {
            return Build.VERSION.SDK_INT >= 33
                    ? in.getParcelableExtra(Intent.EXTRA_STREAM, Uri.class)
                    : (Uri) in.getParcelableExtra(Intent.EXTRA_STREAM);
        }
        if (Intent.ACTION_SEND_MULTIPLE.equals(in.getAction())) {
            ArrayList<Uri> all = in.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
            return all == null || all.isEmpty() ? null : all.get(0);
        }
        return null;
    }
}
