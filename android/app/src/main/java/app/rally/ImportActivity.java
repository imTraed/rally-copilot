package app.rally;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.widget.Toast;

import app.rally.core.Route;
import app.rally.core.WikilocLink;

/**
 * Puerta de entrada de rutas. Sin pantalla propia: procesa y se cierra.
 *  1) Compartir una ruta desde Wikiloc  -> abre WikilocActivity con esa ruta.
 *  2) Compartir o "Abrir con" un .gpx (también el que te envía otra persona) -> lo importa directo.
 */
public class ImportActivity extends Activity {
    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        final Intent in = getIntent();

        // El archivo manda: WhatsApp y otras apps adjuntan el GPX junto con un texto.
        final Uri uri = fileUri(in);
        if (uri == null) {
            WikilocLink link = WikilocLink.find(in.getStringExtra(Intent.EXTRA_TEXT));
            if (link != null) {
                // NEW_TASK: seguir en la tarea de esta app y no dentro de la de Wikiloc
                startActivity(new Intent(this, WikilocActivity.class)
                        .putExtra(WikilocActivity.EXTRA_URL, link.url)
                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            } else {
                toast("No encontré una ruta de Wikiloc ni un archivo GPX");
            }
            finish();
            return;
        }

        new Thread(new Runnable() {
            @Override public void run() {
                String msg;
                boolean ok = false;
                try {
                    Route r = RallyStore.importGpx(ImportActivity.this, uri);
                    msg = "Ruta cargada: " + r.name;
                    ok = true;
                } catch (Exception e) {
                    msg = "No se pudo importar: " + e.getMessage();
                }
                final String text = msg;
                final boolean success = ok;
                runOnUiThread(new Runnable() {
                    @Override public void run() {
                        toast(text);
                        if (success) startActivity(RallyMapActivity.openImported(ImportActivity.this));
                        finish();
                    }
                });
            }
        }).start();
    }

    private void toast(String m) { Toast.makeText(this, m, Toast.LENGTH_LONG).show(); }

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
