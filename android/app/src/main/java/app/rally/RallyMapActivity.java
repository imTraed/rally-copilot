package app.rally;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.speech.tts.TextToSpeech;
import android.view.WindowManager;
import android.webkit.*;
import android.widget.Toast;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.FileProvider;
import app.rally.core.WikilocLink;
import org.json.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Locale;
import java.util.concurrent.Executors;
import java.util.concurrent.ExecutorService;

/** Bundled interface on a secure local origin; no desktop server required. */
public class RallyMapActivity extends Activity {
    static final String ORIGIN="https://appassets.androidplatform.net";
    private static final String EXTRA_IMPORTED="imported";
    private static final String WIKILOC_APP="com.wikiloc.wikilocandroid";
    /** El mapa está en pantalla (su propia sirena ya suena). */
    static volatile boolean visible;
    private boolean guardWanted,asking;
    private volatile boolean imported;
    private WebView web;
    private NativeApi api;
    private ValueCallback<Uri[]> chooser;
    private GeolocationPermissions.Callback geoCallback;
    private String geoOrigin, exportText;
    private TextToSpeech speech;
    private boolean speechReady;
    private final ExecutorService tasks=Executors.newFixedThreadPool(3);

    static Intent open(Context c){return new Intent(c,RallyMapActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK|Intent.FLAG_ACTIVITY_CLEAR_TOP|Intent.FLAG_ACTIVITY_SINGLE_TOP);}
    static Intent openImported(Context c){return open(c).putExtra(EXTRA_IMPORTED,true);}
    private boolean granted(String permission){return checkSelfPermission(permission)==PackageManager.PERMISSION_GRANTED;}

    @Override public void onCreate(Bundle state){
        super.onCreate(state);
        imported=state==null&&getIntent().getBooleanExtra(EXTRA_IMPORTED,false);
        RallyNotifier.ensureChannels(this);
        tasks.execute(()->RallyStore.restore(this));
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        getWindow().setStatusBarColor(0xff0f4d38);
        getWindow().setNavigationBarColor(0xff0f4d38);
        api=new NativeApi(this);
        speech=new TextToSpeech(this,status->{speechReady=status==TextToSpeech.SUCCESS;if(speechReady)speech.setLanguage(new Locale("es"));});
        web=new WebView(this);
        WebSettings settings=web.getSettings();
        settings.setJavaScriptEnabled(true);settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);settings.setAllowContentAccess(true);
        settings.setGeolocationEnabled(true);settings.setMediaPlaybackRequiresUserGesture(false);
        web.addJavascriptInterface(new Bridge(),"AndroidRally");
        web.setWebViewClient(new WebViewClient(){
            @Override public WebResourceResponse shouldInterceptRequest(WebView view,WebResourceRequest req){
                if(!ORIGIN.equals(req.getUrl().getScheme()+"://"+req.getUrl().getHost()))return null;
                return api.resource(req.getUrl());
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view,WebResourceRequest req){
                Uri uri=req.getUrl();if(ORIGIN.equals(uri.getScheme()+"://"+uri.getHost()))return false;
                if("https".equals(uri.getScheme())||"http".equals(uri.getScheme()))try{startActivity(new Intent(Intent.ACTION_VIEW,uri));}catch(Exception e){toast("No hay navegador disponible.");}
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient(){
            @Override public boolean onShowFileChooser(WebView v,ValueCallback<Uri[]> callback,FileChooserParams params){
                if(chooser!=null)chooser.onReceiveValue(null);chooser=callback;
                Intent intent=new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
                try{startActivityForResult(intent,11);}catch(Exception e){chooser.onReceiveValue(null);chooser=null;toast("No se pudo abrir el selector de archivos.");}return true;
            }
            @Override public void onGeolocationPermissionsShowPrompt(String origin,GeolocationPermissions.Callback callback){
                if(!origin.startsWith(ORIGIN)){callback.invoke(origin,false,false);return;}
                if(checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION)==PackageManager.PERMISSION_GRANTED){callback.invoke(origin,true,false);return;}
                if(geoCallback!=null)geoCallback.invoke(geoOrigin,false,false);
                geoCallback=callback;geoOrigin=origin;
                askPermissions();
            }
        });
        setContentView(web);web.loadUrl(ORIGIN+"/index.html");
    }
    /** Pide en un solo diálogo lo que falte; Android descarta peticiones simultáneas. */
    private void askPermissions(){
        if(asking)return;
        ArrayList<String> missing=new ArrayList<>();
        if(!granted(Manifest.permission.ACCESS_FINE_LOCATION)){missing.add(Manifest.permission.ACCESS_FINE_LOCATION);missing.add(Manifest.permission.ACCESS_COARSE_LOCATION);}
        if(guardWanted&&needsNotificationPermission())missing.add(Manifest.permission.POST_NOTIFICATIONS);
        if(missing.isEmpty()){settlePermissions();return;}
        asking=true;requestPermissions(missing.toArray(new String[0]),12);
    }
    private boolean needsNotificationPermission(){return Build.VERSION.SDK_INT>=33&&!granted(Manifest.permission.POST_NOTIFICATIONS);}
    private void settlePermissions(){
        boolean location=granted(Manifest.permission.ACCESS_FINE_LOCATION);
        if(geoCallback!=null){geoCallback.invoke(geoOrigin,location,false);geoCallback=null;}
        if(!location)toast("Activa la ubicación precisa para seguir la ruta.");
        if(!guardWanted)return;
        guardWanted=false;
        if(!location)return;
        if(!NotificationManagerCompat.from(this).areNotificationsEnabled())toast("Activa las notificaciones de Rally Copilot o el reloj no recibirá avisos.");
        try{RallyService.start(this);}catch(RuntimeException e){toast("No se pudo iniciar la vigilancia. Vuelve a tocar Seguir ruta.");}
    }
    @Override public void onRequestPermissionsResult(int code,String[] permissions,int[] results){
        super.onRequestPermissionsResult(code,permissions,results);
        if(code!=12)return;
        asking=false;
        // Si la vigilancia se pidió con el diálogo de ubicación ya abierto, falta preguntar por las notificaciones.
        boolean asked=Arrays.asList(permissions).contains(Manifest.permission.POST_NOTIFICATIONS);
        if(guardWanted&&!asked&&granted(Manifest.permission.ACCESS_FINE_LOCATION)&&needsNotificationPermission())askPermissions();
        else settlePermissions();
    }
    @Override protected void onActivityResult(int code,int result,Intent data){
        super.onActivityResult(code,result,data);
        if(code==11&&chooser!=null){chooser.onReceiveValue(result==RESULT_OK&&data!=null&&data.getData()!=null?new Uri[]{data.getData()}:null);chooser=null;}
        if(code==13&&result==RESULT_OK&&data!=null&&exportText!=null){try(OutputStream out=getContentResolver().openOutputStream(data.getData())){out.write(exportText.getBytes(StandardCharsets.UTF_8));toast("Archivo guardado.");}catch(Exception e){toast("No se pudo guardar el archivo.");}}
        if(code==13)exportText=null;
    }
    public class Bridge {
        @JavascriptInterface public void request(String id,String path,String body){tasks.execute(()->{String result=api.request(path,body);runOnUiThread(()->web.evaluateJavascript("window.androidReply("+JSONObject.quote(id)+","+result+")",null));});}
        @JavascriptInterface public void saveRoute(String xml){tasks.execute(()->{try{RallyStore.importGpx(RallyMapActivity.this,xml.getBytes(StandardCharsets.UTF_8),"Mi ruta");}catch(Exception e){runOnUiThread(()->toast("No se pudo guardar la ruta en el teléfono."));}});}
        @JavascriptInterface public void speak(String text){runOnUiThread(()->{if(speechReady)speech.speak(text,TextToSpeech.QUEUE_FLUSH,null,"rally");});}
        @JavascriptInterface public void stopSpeech(){runOnUiThread(()->speech.stop());}
        @JavascriptInterface public void exportGpx(String name,String content){runOnUiThread(()->{if(exportText!=null)return;exportText=content;startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("application/gpx+xml").putExtra(Intent.EXTRA_TITLE,name),13);});}
        @JavascriptInterface public void testWatch(){runOnUiThread(()->{RallyNotifier.ensureChannels(RallyMapActivity.this);new RallyNotifier(RallyMapActivity.this).sendTest();if(!NotificationManagerCompat.from(RallyMapActivity.this).areNotificationsEnabled())openNotificationSettings();});}
        /** Vigila la ruta con la pantalla apagada o usando otra app. */
        @JavascriptInterface public void startGuard(){runOnUiThread(()->{guardWanted=true;askPermissions();});}
        @JavascriptInterface public void stopGuard(){runOnUiThread(()->{guardWanted=false;RallyService.stop(RallyMapActivity.this);});}
        @JavascriptInterface public boolean guardRunning(){return RallyService.running;}
        @JavascriptInterface public void saveAlerts(String json){try{AlertPrefs.save(RallyMapActivity.this,json);}catch(JSONException e){runOnUiThread(()->toast("No se pudieron guardar los avisos."));}}
        @JavascriptInterface public void notificationSettings(){runOnUiThread(RallyMapActivity.this::openNotificationSettings);}
        @JavascriptInterface public void batterySettings(){runOnUiThread(()->launch(new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)));}
        @JavascriptInterface public void raceConsole(){runOnUiThread(()->startActivity(new Intent(RallyMapActivity.this,RallyActivity.class)));}
        /** true una sola vez tras recibir una ruta de Wikiloc o de otra persona. */
        @JavascriptInterface public boolean consumeImport(){boolean was=imported;imported=false;return was;}
        @JavascriptInterface public void openWikilocLink(String url){WikilocLink link=WikilocLink.find(url);runOnUiThread(()->{if(link!=null)startActivity(new Intent(RallyMapActivity.this,WikilocActivity.class).putExtra(WikilocActivity.EXTRA_URL,link.url));});}
        /** Abre la app de Wikiloc y, si no está instalada, su web dentro de esta app. */
        @JavascriptInterface public void openWikiloc(){runOnUiThread(()->{Intent app=getPackageManager().getLaunchIntentForPackage(WIKILOC_APP);startActivity(app!=null?app:new Intent(RallyMapActivity.this,WikilocActivity.class));});}
        @JavascriptInterface public void shareRoute(){tasks.execute(()->{try{
            Uri uri=FileProvider.getUriForFile(RallyMapActivity.this,getPackageName()+".compartir",RallyStore.copyForSharing(RallyMapActivity.this));
            Intent send=new Intent(Intent.ACTION_SEND).setType("application/gpx+xml").putExtra(Intent.EXTRA_STREAM,uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            send.setClipData(ClipData.newRawUri("Ruta GPX",uri));
            runOnUiThread(()->startActivity(Intent.createChooser(send,"Compartir ruta")));
        }catch(Exception e){runOnUiThread(()->toast("No se pudo compartir: "+e.getMessage()));}});}
    }
    @Override protected void onNewIntent(Intent intent){super.onNewIntent(intent);setIntent(intent);
        // Al volver desde una notificación no se recarga nada: se perdería el estado del recorrido.
        if(!intent.getBooleanExtra(EXTRA_IMPORTED,false))return;
        imported=true;web.evaluateJavascript("window.rallyApp?.loadSampleOrServer()",null);
    }
    @Override protected void onResume(){super.onResume();visible=true;}
    @Override protected void onPause(){visible=false;super.onPause();}
    private void launch(Intent intent){try{startActivity(intent);}catch(ActivityNotFoundException e){toast("Tu teléfono no tiene esta pantalla de ajustes.");}}
    private void openNotificationSettings(){
        launch(Build.VERSION.SDK_INT>=26?new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE,getPackageName())
                :new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,Uri.fromParts("package",getPackageName(),null)));
    }
    @Override public void onBackPressed(){web.evaluateJavascript("(()=>{const p=document.getElementById('customize-panel');if(p&&!p.hidden){p.hidden=true;return true;}const n=document.getElementById('navigation-panel');if(n&&!n.hidden){n.hidden=true;return true;}const m=document.getElementById('modal-load');if(m?.classList.contains('open')){m.classList.remove('open');return true;}return false;})()",r->{if(!"true".equals(r))moveTaskToBack(true);});}
    private void toast(String text){Toast.makeText(this,text,Toast.LENGTH_LONG).show();}
    @Override protected void onDestroy(){if(chooser!=null)chooser.onReceiveValue(null);if(geoCallback!=null)geoCallback.invoke(geoOrigin,false,false);speech.stop();speech.shutdown();tasks.shutdownNow();web.destroy();super.onDestroy();}
}
