package app.rally;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.widget.Toast;

import app.rally.core.Route;

import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Puerta de entrada de rutas. Sin pantalla propia: procesa y se cierra.
 *  1) Compartir un enlace de Wikiloc a la app  -> abre WikilocActivity con ese sendero.
 *  2) Compartir o "Abrir con" un archivo .gpx  -> lo importa directo.
 */
public class ImportActivity extends Activity {
    private static final Pattern WIKILOC = Pattern.compile("https?://[^\\s/]*wikiloc[^\\s/]*/[^\\s]*", Pattern.CASE_INSENSITIVE);

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        final Intent in = getIntent();
        String action = in.getAction();

        // Caso 1: texto compartido con un enlace (WhatsApp, navegador, app de Wikiloc)
        if (Intent.ACTION_SEND.equals(action) && in.getStringExtra(Intent.EXTRA_TEXT) != null) {
            Matcher m = WIKILOC.matcher(in.getStringExtra(Intent.EXTRA_TEXT));
            if (m.find()) {
                startActivity(new Intent(this, WikilocActivity.class).putExtra(WikilocActivity.EXTRA_URL, m.group()));
            } else {
                Toast.makeText(this, "No encontré un enlace de Wikiloc en el texto", Toast.LENGTH_LONG).show();
            }
            finish();
            return;
        }

        // Caso 2: archivo GPX (VIEW o SEND con stream)
        final Uri uri = fileUri(in);
        if (uri == null) { finish(); return; }
        new Thread(new Runnable() {
            @Override public void run() {
                String msg;
                boolean ok = false;
                try {
                    Route r = RallyStore.importGpx(ImportActivity.this, uri);
                    msg = "Ruta cargada: " + r.name + " (" + Math.round(r.totalM / 100.0) / 10.0 + " km, "
                            + r.waypoints.size() + " checkpoints)";
                    ok = true;
                } catch (Exception e) {
                    msg = "No se pudo importar: " + e.getMessage();
                }
                final String text = msg;
                final boolean success = ok;
                runOnUiThread(new Runnable() {
                    @Override public void run() {
                        Toast.makeText(ImportActivity.this, text, Toast.LENGTH_LONG).show();
                        if (success) startActivity(new Intent(ImportActivity.this, RallyMapActivity.class));
                        finish();
                    }
                });
            }
        }).start();
    }

    @SuppressWarnings("deprecation")
    private static Uri fileUri(Intent in) {
        if (Intent.ACTION_VIEW.equals(in.getAction())) return in.getData();
        if (Intent.ACTION_SEND.equals(in.getAction())) {
            return Build.VERSION.SDK_INT >= 33
                    ? in.getParcelableExtra(Intent.EXTRA_STREAM, Uri.class)
                    : (Uri) in.getParcelableExtra(Intent.EXTRA_STREAM);
        }
        return null;
    }
}
