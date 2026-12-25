package app.rally;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.net.Uri;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import app.rally.core.Route;
import app.rally.core.WikilocLink;

import java.io.IOException;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * Complemento de Wikiloc Premium: abre la ruta en la web oficial con tu propia cuenta y, cuando tú
 * descargas el GPX, lo carga solo. No extrae la traza de la página ni salta el pago: si tu cuenta
 * no puede descargar esa ruta, aquí tampoco se podrá.
 */
public class WikilocActivity extends Activity {
    public static final String EXTRA_URL = "url";
    private static final int PINE = 0xFF0F4D38, ORANGE = 0xFFFF7A1A;

    private WebView web;
    private Button download;

    @SuppressLint("SetJavaScriptEnabled")
    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        getWindow().setStatusBarColor(PINE);
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(PINE);

        TextView title = new TextView(this);
        title.setText("Traer ruta de Wikiloc");
        title.setTextColor(Color.WHITE);
        title.setTextSize(18);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        title.setPadding(dp(16), dp(12), dp(16), 0);
        root.addView(title);

        TextView hint = new TextView(this);
        hint.setText("Entra con tu cuenta Premium y descarga el GPX: se carga solo. "
                + "¿No tienes Premium? Pide a quien la tenga que te comparta la ruta.");
        hint.setTextColor(0xFFD5E8DF);
        hint.setTextSize(13);
        hint.setPadding(dp(16), dp(4), dp(16), dp(10));
        root.addView(hint);

        web = new WebView(this);
        WebSettings ws = web.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(true);
        ws.setAllowFileAccess(false);
        CookieManager.getInstance().setAcceptCookie(true);
        web.setWebViewClient(new WebViewClient() {
            // Los enlaces web siguen aquí dentro; los de abrir otra app (intent:, market:) se ignoran.
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                String s = r.getUrl().getScheme();
                return !"https".equals(s) && !"http".equals(s);
            }
            @Override public void doUpdateVisitedHistory(WebView v, String url, boolean reload) { refreshButtons(url); }
        });
        web.setDownloadListener((url, ua, disposition, mime, length) -> fetchGpx(url, ua));
        root.addView(web, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));

        LinearLayout bar = new LinearLayout(this);
        bar.setGravity(Gravity.CENTER_VERTICAL);
        bar.setPadding(dp(10), dp(6), dp(10), dp(6));
        Button browser = new Button(this);
        browser.setText("Usar navegador");
        browser.setAllCaps(false);
        browser.setTextColor(Color.WHITE);
        browser.setBackgroundColor(Color.TRANSPARENT);
        // Google bloquea su inicio de sesión dentro de otras apps: en el navegador sí funciona.
        browser.setOnClickListener(v -> openInBrowser());
        bar.addView(browser);
        download = new Button(this);
        download.setText("Ir a la descarga");
        download.setAllCaps(false);
        download.setTextColor(0xFF1B1206);
        download.setTypeface(Typeface.DEFAULT_BOLD);
        download.setBackgroundColor(ORANGE);
        download.setOnClickListener(v -> {
            WikilocLink link = WikilocLink.find(web.getUrl());
            if (link != null && link.downloadPage() != null) web.loadUrl(link.downloadPage());
        });
        bar.addView(download, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        root.addView(bar);
        setContentView(root);

        WikilocLink link = WikilocLink.find(getIntent().getStringExtra(EXTRA_URL));
        String url = link != null ? link.url : "https://es.wikiloc.com/";
        refreshButtons(url);
        web.loadUrl(url);
    }

    /** El botón de descarga solo aparece cuando la página es una ruta concreta. */
    private void refreshButtons(String url) {
        WikilocLink link = WikilocLink.find(url);
        boolean trail = link != null && link.trailId != null && !url.contains("/download.do");
        download.setVisibility(trail ? View.VISIBLE : View.INVISIBLE);
    }

    private void openInBrowser() {
        String url = web.getUrl();
        if (url == null) return;
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)).addCategory(Intent.CATEGORY_BROWSABLE));
            toast("Al descargar el GPX, ábrelo con Rally Copilot");
        } catch (android.content.ActivityNotFoundException e) {
            toast("No hay un navegador disponible");
        }
    }

    private void fetchGpx(final String url, final String ua) {
        if (!url.startsWith("https://")) { toast("Descarga no compatible. Usa el navegador."); return; }
        toast("Descargando ruta…");
        new Thread(() -> {
            try {
                HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
                byte[] data;
                try {
                    c.setRequestProperty("User-Agent", ua);
                    String cookies = CookieManager.getInstance().getCookie(url);   // tu sesión de Wikiloc
                    if (cookies != null) c.setRequestProperty("Cookie", cookies);
                    c.setConnectTimeout(15000);
                    c.setReadTimeout(30000);
                    if (c.getResponseCode() != 200) throw new IOException("Wikiloc respondió " + c.getResponseCode());
                    String type = c.getContentType();
                    if (type != null && type.startsWith("text/html"))
                        throw new IOException("Wikiloc no entregó el archivo; revisa tu sesión y tu cuenta Premium");
                    data = RallyStore.readAll(c.getInputStream());
                } finally {
                    c.disconnect();
                }
                final Route r = RallyStore.importGpx(this, data, "Ruta Wikiloc");
                runOnUiThread(() -> {
                    if (isFinishing()) return;
                    toast("Ruta cargada: " + r.name);
                    startActivity(RallyMapActivity.openImported(this));
                    finish();
                });
            } catch (Exception e) {
                runOnUiThread(() -> toast("No se pudo cargar el GPX: " + e.getMessage()));
            }
        }).start();
    }

    private int dp(int v) { return (int) (v * getResources().getDisplayMetrics().density); }
    private void toast(String m) { Toast.makeText(this, m, Toast.LENGTH_LONG).show(); }

    @Override public void onBackPressed() {
        if (web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    @Override protected void onDestroy() {
        web.destroy();
        super.onDestroy();
    }
}
