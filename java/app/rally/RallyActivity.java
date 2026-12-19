package app.rally;

import android.Manifest;
import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Typeface;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.text.InputType;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;

import app.rally.core.RallyEngine;
import app.rally.core.Route;
import app.rally.core.TimesCsv;

import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Pantalla de control (UI por código, sin XML): cargar ruta y tiempos, elegir rival,
 * iniciar/detener la carrera, probar el reloj y ver el estado en vivo.
 */
public class RallyActivity extends Activity {
    private static final int REQ_GPX = 1, REQ_CSV = 2, REQ_PERMS = 3;
    private static final Pattern WIKILOC = Pattern.compile("https?://[^\\s/]*wikiloc[^\\s/]*/[^\\s]*", Pattern.CASE_INSENSITIVE);

    private final Handler ui = new Handler(Looper.getMainLooper());
    private TextView status;
    private EditText rival;
    private Button toggle;
    private RallyNotifier notifier;

    private final Runnable refresh = new Runnable() {
        @Override public void run() {
            status.setText(RallyEngine.get().snapshot().text());
            toggle.setText(RallyService.running ? "⏹  Detener carrera" : "▶  Iniciar carrera");
            ui.postDelayed(this, 1000);
        }
    };

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        RallyNotifier.ensureChannels(this);
        notifier = new RallyNotifier(this);
        RallyStore.restore(this);
        buildUi();
    }

    @Override protected void onResume() { super.onResume(); ui.post(refresh); }
    @Override protected void onPause() { ui.removeCallbacks(refresh); super.onPause(); }

    // ------------------------------------------------------------------ UI

    private void buildUi() {
        LinearLayout col = new LinearLayout(this);
        col.setOrientation(LinearLayout.VERTICAL);
        col.setPadding(dp(16), dp(16), dp(16), dp(24));

        TextView title = new TextView(this);
        title.setText("Rally Copilot");
        title.setTextSize(24);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        col.addView(title);

        status = new TextView(this);
        status.setTextSize(16);
        status.setTypeface(Typeface.MONOSPACE);
        status.setPadding(0, dp(12), 0, dp(12));
        col.addView(status);

        col.addView(button("📂  Cargar ruta (.gpx)", new View.OnClickListener() {
            @Override public void onClick(View v) { pickFile(REQ_GPX); }
        }));
        col.addView(button("🔗  Abrir enlace de Wikiloc (del portapapeles)", new View.OnClickListener() {
            @Override public void onClick(View v) { openWikilocFromClipboard(); }
        }));
        col.addView(button("📊  Cargar tiempos del organizador (.csv)", new View.OnClickListener() {
            @Override public void onClick(View v) { pickFile(REQ_CSV); }
        }));

        rival = new EditText(this);
        rival.setHint("Dorsal del rival (modo fantasma)");
        rival.setInputType(InputType.TYPE_CLASS_TEXT);
        rival.setText(RallyStore.rival(this));
        col.addView(rival);
        col.addView(button("🎯  Guardar rival", new View.OnClickListener() {
            @Override public void onClick(View v) { saveRival(); }
        }));

        toggle = button("▶  Iniciar carrera", new View.OnClickListener() {
            @Override public void onClick(View v) { toggleRace(); }
        });
        col.addView(toggle);

        col.addView(button("🔔  Probar alerta en el reloj (3 avisos)", new View.OnClickListener() {
            @Override public void onClick(View v) { notifier.sendTest(); toast("Mira tu reloj: llegan 3 avisos, uno cada 6 s"); }
        }));
        col.addView(button("🔋  Quitar restricción de batería", new View.OnClickListener() {
            @Override public void onClick(View v) {
                if (Build.VERSION.SDK_INT >= 23) startActivity(new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS));
                else toast("En esta versión de Android no hay restricción de batería por app");
            }
        }));

        ScrollView sv = new ScrollView(this);
        sv.addView(col);
        setContentView(sv);
    }

    private Button button(String text, View.OnClickListener l) {
        Button bt = new Button(this);
        bt.setText(text);
        bt.setAllCaps(false);
        bt.setOnClickListener(l);
        bt.setLayoutParams(new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        return bt;
    }

    private int dp(int v) { return (int) (v * getResources().getDisplayMetrics().density); }
    private void toast(String m) { Toast.makeText(this, m, Toast.LENGTH_LONG).show(); }

    // ------------------------------------------------------------------ Acciones

    private void pickFile(int req) {
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
        startActivityForResult(i, req);
    }

    @Override protected void onActivityResult(int req, int res, final Intent data) {
        super.onActivityResult(req, res, data);
        if (res != RESULT_OK || data == null || data.getData() == null) return;
        final Uri uri = data.getData();
        final boolean gpx = req == REQ_GPX;
        new Thread(new Runnable() {
            @Override public void run() {
                String msg;
                try {
                    if (gpx) {
                        Route r = RallyStore.importGpx(RallyActivity.this, uri);
                        msg = "Ruta cargada: " + r.name + " · " + Math.round(r.totalM / 100.0) / 10.0 + " km · "
                                + r.waypoints.size() + " checkpoints";
                    } else {
                        TimesCsv.Result t = RallyStore.importTimes(RallyActivity.this, uri);
                        msg = t.entries.size() + " tiempos cargados"
                                + (t.errors.isEmpty() ? "" : " · " + t.errors.size() + " filas con error: " + t.errors.get(0));
                    }
                } catch (Exception e) {
                    msg = "No se pudo importar: " + e.getMessage();
                }
                final String m = msg;
                runOnUiThread(new Runnable() { @Override public void run() { toast(m); } });
            }
        }).start();
    }

    private void openWikilocFromClipboard() {
        ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
        ClipData d = cm.getPrimaryClip();
        CharSequence t = (d != null && d.getItemCount() > 0) ? d.getItemAt(0).coerceToText(this) : null;
        Matcher m = t == null ? null : WIKILOC.matcher(t);
        if (m != null && m.find()) {
            startActivity(new Intent(this, WikilocActivity.class).putExtra(WikilocActivity.EXTRA_URL, m.group()));
        } else {
            toast("Copia primero un enlace de Wikiloc (o compártelo directo a esta app)");
        }
    }

    private void saveRival() {
        String bib = rival.getText().toString().trim();
        RallyStore.saveRival(this, bib);
        if (bib.isEmpty()) { toast("Rival quitado"); return; }
        RallyEngine e = RallyEngine.get();
        if (e.route() == null) { toast("Rival guardado. Carga primero la ruta y los tiempos."); return; }
        int n = e.selectRival(bib);
        String extra = e.unresolvedCheckpoints().isEmpty() ? ""
                : " · sin ubicar en el GPX: " + e.unresolvedCheckpoints();
        toast(n == 0 ? "Sin tiempos para el dorsal " + bib + " (revisa el CSV y los nombres de checkpoint)" + extra
                     : "Rival " + bib + ": " + n + " checkpoints" + extra);
    }

    private void toggleRace() {
        if (RallyService.running) { RallyService.stop(this); return; }
        if (RallyEngine.get().route() == null) { toast("Carga primero una ruta"); return; }
        saveRival();
        boolean loc = ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
        // Android 13+: sin permiso de notificaciones no llegan las alertas ni al teléfono ni al reloj
        boolean notif = Build.VERSION.SDK_INT < 33
                || ContextCompat.checkSelfPermission(this, "android.permission.POST_NOTIFICATIONS") == PackageManager.PERMISSION_GRANTED;
        if (loc && notif) { RallyService.start(this); return; }
        if (Build.VERSION.SDK_INT >= 33) {
            ActivityCompat.requestPermissions(this, new String[]{Manifest.permission.ACCESS_FINE_LOCATION, "android.permission.POST_NOTIFICATIONS"}, REQ_PERMS);
        } else {
            ActivityCompat.requestPermissions(this, new String[]{Manifest.permission.ACCESS_FINE_LOCATION}, REQ_PERMS);
        }
    }

    @Override public void onRequestPermissionsResult(int req, String[] perms, int[] results) {
        super.onRequestPermissionsResult(req, perms, results);
        if (req != REQ_PERMS) return;
        boolean loc = ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
        if (!loc) { toast("Sin permiso de ubicación no se puede seguir la ruta"); return; }
        if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(this, "android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED) {
            toast("Sin permiso de notificaciones no llegarán las alertas al reloj");
        }
        RallyService.start(this);
    }
}
