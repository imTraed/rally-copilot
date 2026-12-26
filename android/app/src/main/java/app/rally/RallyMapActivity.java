package app.rally;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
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
import java.util.concurrent.Callable;
import java.util.concurrent.Executors;
import java.util.concurrent.ExecutorService;

/** Bundled interface on a secure local origin; no desktop server required. */
public class RallyMapActivity extends Activity {
    static final String ORIGIN="https://appassets.androidplatform.net";
    private static final String EXTRA_IMPORTED="imported";
    /** El mapa está en pantalla (su propia sirena ya suena). */
    static volatile boolean visible;
    /** Llegó otra ruta sin pasar por el mapa: hay que mostrarla al volver a él. */
    static volatile boolean routeStale;
    private static final String EXTRA_FINISH="terminar";
    private boolean guardWanted,asking;
    private Boolean recordWanted;                 // null: no cambiar lo que ya se está haciendo
    private volatile boolean finishAsked;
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
    /** Desde la notificación: pregunta si se termina la grabación. */
    static Intent openFinish(Context c){return open(c).putExtra(EXTRA_FINISH,true);}
    private boolean granted(String permission){return checkSelfPermission(permission)==PackageManager.PERMISSION_GRANTED;}

    @Override public void onCreate(Bundle state){
        AppMode.applyTheme(this);
        super.onCreate(state);
        routeStale=false;
        imported=state==null&&getIntent().getBooleanExtra(EXTRA_IMPORTED,false);
        finishAsked=state==null&&getIntent().getBooleanExtra(EXTRA_FINISH,false);
        RallyNotifier.ensureChannels(this);
        tasks.execute(()->{RallyStore.restore(this);Recorder.recover(getApplicationContext());});
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        AppMode.applyBars(this);
        showOverLock(RallyService.running);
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
    /** En ruta, si se pulsa el botón de bloqueo basta encender la pantalla para ver el mapa, sin desbloquear. */
    @SuppressWarnings("deprecation")
    private void showOverLock(boolean on){
        if(Build.VERSION.SDK_INT>=27)setShowWhenLocked(on);
        else if(on)getWindow().addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED);
        else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED);
    }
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
        try{if(recordWanted==null)RallyService.start(this);else RallyService.start(this,recordWanted);recordWanted=null;}catch(RuntimeException e){toast("No se pudo iniciar la vigilancia. Vuelve a tocar Seguir ruta.");}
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
        /** Respuesta a «¿Grabar también aquí?»; se aplica al empezar a seguir la ruta. */
        @JavascriptInterface public void wantRecording(boolean on){runOnUiThread(()->recordWanted=on);}
        @JavascriptInterface public String recordStatus(){try{return Recorder.status(RallyMapActivity.this).toString();}catch(JSONException e){return "{}";}}
        @JavascriptInterface public String tracks(){return Recorder.list(RallyMapActivity.this).toString();}
        @JavascriptInterface public boolean consumeFinish(){boolean was=finishAsked;finishAsked=false;return was;}
        @JavascriptInterface public void deleteTrack(String file){try{Recorder.delete(RallyMapActivity.this,file);}catch(IOException e){runOnUiThread(()->toast("No se pudo borrar: "+e.getMessage()));}}
        @JavascriptInterface public void shareTrack(String file){share("Enviar mi recorrido",()->RallyStore.copyForSharing(RallyMapActivity.this,Recorder.find(RallyMapActivity.this,file),file));}
        @JavascriptInterface public void startGuard(){runOnUiThread(()->{guardWanted=true;showOverLock(true);askPermissions();});}
        @JavascriptInterface public void stopGuard(){runOnUiThread(()->{guardWanted=false;showOverLock(false);RallyService.stop(RallyMapActivity.this);});}
        @JavascriptInterface public boolean guardRunning(){return RallyService.running;}
        @JavascriptInterface public boolean guardWatching(){return RallyService.running&&RallyService.watching;}
        @JavascriptInterface public void saveAlerts(String json){try{AlertPrefs.save(RallyMapActivity.this,json);}catch(JSONException e){runOnUiThread(()->toast("No se pudieron guardar los avisos."));}}
        /** Simulacro de desvío: posiciones inventadas, avisos de verdad. */
        @JavascriptInterface public void drillFix(double lat,double lon,double heading){runOnUiThread(()->RallyDrill.fix(RallyMapActivity.this,lat,lon,heading));}
        @JavascriptInterface public void drillReset(){runOnUiThread(RallyDrill::stop);RallyDrill.clearReport();}
        @JavascriptInterface public void drillStop(){runOnUiThread(RallyDrill::stop);}
        @JavascriptInterface public String drillReport(){return RallyDrill.report();}
        @JavascriptInterface public boolean testingWatch(){return RallyNotifier.testing();}
        @JavascriptInterface public boolean watchConnected(){return Build.VERSION.SDK_INT>=26&&WatchCall.connected(RallyMapActivity.this);}
        @JavascriptInterface public void notificationSettings(){runOnUiThread(RallyMapActivity.this::openNotificationSettings);}
        @JavascriptInterface public void batterySettings(){runOnUiThread(()->launch(new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)));}
        @JavascriptInterface public boolean systemDark(){return AppMode.systemDark(RallyMapActivity.this);}
        /** Brillo solo de esta ventana (-1: el del teléfono) y 60 cuadros por segundo: no toca los ajustes del sistema. */
        @JavascriptInterface public void raceScreen(boolean on,float level){runOnUiThread(()->{
            WindowManager.LayoutParams w=getWindow().getAttributes();
            w.screenBrightness=on&&level>0?Math.min(1f,level):WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE;
            w.preferredRefreshRate=on?60f:0f;
            getWindow().setAttributes(w);
        });}
        @JavascriptInterface public void saveMode(String mode){AppMode.save(RallyMapActivity.this,mode);runOnUiThread(()->AppMode.applyBars(RallyMapActivity.this));}
        @JavascriptInterface public void raceConsole(){runOnUiThread(()->startActivity(new Intent(RallyMapActivity.this,RallyActivity.class)));}
        /** true una sola vez tras recibir una ruta de Wikiloc o de otra persona. */
        @JavascriptInterface public boolean consumeImport(){boolean was=imported;imported=false;return was;}
        @JavascriptInterface public void openWikilocLink(String url){WikilocLink link=WikilocLink.find(url);runOnUiThread(()->{if(link==null)return;if(!Wikiloc.open(RallyMapActivity.this,link))toast("No se pudo abrir la ruta.");else toast(Wikiloc.installed(RallyMapActivity.this)?Wikiloc.HOW:"Descarga el GPX y ábrelo con Rally Copilot");});}
        /** Abre la app de Wikiloc y, si no está instalada, su web en el navegador. */
        @JavascriptInterface public void openWikiloc(){runOnUiThread(()->{if(!Wikiloc.open(RallyMapActivity.this))toast("No se pudo abrir Wikiloc.");});}
        @JavascriptInterface public void shareRoute(){share("Compartir ruta",()->RallyStore.copyForSharing(RallyMapActivity.this));}
        private void share(String title,Callable<File> file){tasks.execute(()->{try{
            Uri uri=FileProvider.getUriForFile(RallyMapActivity.this,getPackageName()+".compartir",file.call());
            Intent send=new Intent(Intent.ACTION_SEND).setType("application/gpx+xml").putExtra(Intent.EXTRA_STREAM,uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            send.setClipData(ClipData.newRawUri("Ruta GPX",uri));
            runOnUiThread(()->startActivity(Intent.createChooser(send,title)));
        }catch(Exception e){runOnUiThread(()->toast("No se pudo compartir: "+e.getMessage()));}});}
    }
    @Override protected void onNewIntent(Intent intent){super.onNewIntent(intent);setIntent(intent);
        // Al volver desde una notificación no se recarga nada: se perdería el estado del recorrido.
        if(intent.getBooleanExtra(EXTRA_FINISH,false)){finishAsked=true;web.evaluateJavascript("window.rallyApp?.recording?.fromNotification()",null);return;}
        if(!intent.getBooleanExtra(EXTRA_IMPORTED,false))return;
        routeStale=false;imported=true;web.evaluateJavascript("window.rallyApp?.loadSampleOrServer()",null);
    }
    @Override protected void onResume(){super.onResume();visible=true;if(routeStale){routeStale=false;web.evaluateJavascript("window.rallyApp?.loadSampleOrServer()",null);}}
    /** El teléfono pasó a claro u oscuro: se cambian los colores sin recargar, para no cortar el recorrido. */
    @Override public void onConfigurationChanged(Configuration config){super.onConfigurationChanged(config);AppMode.applyBars(this);web.evaluateJavascript("window.rallyMode?.refresh()",null);}
    @Override protected void onPause(){visible=false;super.onPause();}
    private void launch(Intent intent){try{startActivity(intent);}catch(ActivityNotFoundException e){toast("Tu teléfono no tiene esta pantalla de ajustes.");}}
    private void openNotificationSettings(){
        launch(Build.VERSION.SDK_INT>=26?new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE,getPackageName())
                :new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,Uri.fromParts("package",getPackageName(),null)));
    }
    @Override public void onBackPressed(){web.evaluateJavascript("(()=>{const q=document.getElementById('ask-sheet');if(q&&!q.hidden){window.rallyApp?.recording?.answer(null);return true;}const p=document.getElementById('customize-panel');if(p&&!p.hidden){p.hidden=true;return true;}const n=document.getElementById('navigation-panel');if(n&&!n.hidden){n.hidden=true;return true;}const m=document.getElementById('modal-load');if(m?.classList.contains('open')){m.classList.remove('open');return true;}return false;})()",r->{if(!"true".equals(r))moveTaskToBack(true);});}
    private void toast(String text){Toast.makeText(this,text,Toast.LENGTH_LONG).show();}
    @Override protected void onDestroy(){if(chooser!=null)chooser.onReceiveValue(null);if(geoCallback!=null)geoCallback.invoke(geoOrigin,false,false);speech.stop();speech.shutdown();tasks.shutdownNow();web.destroy();super.onDestroy();}
}
