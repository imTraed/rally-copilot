package app.rally;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.os.Bundle;
import android.view.Gravity;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import app.rally.core.Route;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/**
 * Abre el enlace de Wikiloc dentro de la app. Inicias sesión una vez (con tu cuenta) y,
 * cuando tocas "Descargar" y eliges GPX, la app intercepta el archivo y lo carga sola.
 * No scrapea nada: usa tu sesión y solo funciona si el autor permite la descarga.
 */
public class WikilocActivity extends Activity {
    public static final String EXTRA_URL = "url";

    private WebView web;

    @SuppressLint("SetJavaScriptEnabled")
    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);

        TextView hint = new TextView(this);
        hint.setText("1) Inicia sesión en Wikiloc  2) Toca Descargar → GPX. La app lo carga sola.");
        hint.setTextColor(Color.WHITE);
        hint.setBackgroundColor(0xFF1B5E20);
        hint.setGravity(Gravity.CENTER);
        int pad = (int) (10 * getResources().getDisplayMetrics().density);
        hint.setPadding(pad, pad, pad, pad);
        root.addView(hint, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        web = new WebView(this);
        WebSettings ws = web.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(true);
        CookieManager.getInstance().setAcceptCookie(true);
        web.setWebViewClient(new WebViewClient());     // mantener la navegación dentro de la app
        web.setDownloadListener(new android.webkit.DownloadListener() {
            @Override public void onDownloadStart(String url, String ua, String disp, String mime, long len) {
                download(url, ua);
            }
        });
        root.addView(web, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));
        setContentView(root);

        String url = getIntent().getStringExtra(EXTRA_URL);
        web.loadUrl(url != null ? url : "https://www.wikiloc.com");
    }

    private void download(final String url, final String ua) {
        toast("Descargando ruta…");
        new Thread(new Runnable() {
            @Override public void run() {
                try {
                    HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
                    c.setRequestProperty("User-Agent", ua);
                    String cookies = CookieManager.getInstance().getCookie(url);   // tu sesión de Wikiloc
                    if (cookies != null) c.setRequestProperty("Cookie", cookies);
                    c.setConnectTimeout(15000);
                    c.setReadTimeout(30000);
                    byte[] data = RallyStore.readAll(c.getInputStream());

                    // Si viene comprimido (.zip), sacar el primer .gpx
                    if (data.length > 4 && data[0] == 'P' && data[1] == 'K') data = firstGpxInZip(data);
                    final Route r = RallyStore.importGpx(WikilocActivity.this, data, "Ruta Wikiloc");

                    runOnUiThread(new Runnable() {
                        @Override public void run() {
                            toast("Ruta cargada: " + r.name + " (" + Math.round(r.totalM / 100.0) / 10.0 + " km)");
                            startActivity(new Intent(WikilocActivity.this, RallyMapActivity.class)
                                    .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP));
                            finish();
                        }
                    });
                } catch (final Exception e) {
                    runOnUiThread(new Runnable() {
                        @Override public void run() {
                            toast("No se pudo cargar el GPX: " + e.getMessage()
                                    + ". Descárgalo desde Wikiloc y ábrelo con esta app.");
                        }
                    });
                }
            }
        }).start();
    }

    private static byte[] firstGpxInZip(byte[] zip) throws IOException {
        ZipInputStream z = new ZipInputStream(new ByteArrayInputStream(zip));
        ZipEntry e;
        while ((e = z.getNextEntry()) != null) {
            if (e.getName().toLowerCase().endsWith(".gpx")) return RallyStore.readAll(z);
        }
        throw new IOException("El archivo descargado no trae un .gpx");
    }

    private void toast(String m) { Toast.makeText(this, m, Toast.LENGTH_LONG).show(); }

    @Override public void onBackPressed() {
        if (web != null && web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    @Override protected void onDestroy() {
        if (web != null) web.destroy();
        super.onDestroy();
    }
}
