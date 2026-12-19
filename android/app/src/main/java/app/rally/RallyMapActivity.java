package app.rally;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.speech.tts.TextToSpeech;
import android.view.WindowManager;
import android.webkit.*;
import android.widget.Toast;
import org.json.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.concurrent.Executors;
import java.util.concurrent.ExecutorService;

/** Bundled interface on a secure local origin; no desktop server required. */
public class RallyMapActivity extends Activity {
    static final String ORIGIN="https://appassets.androidplatform.net";
    private WebView web;
    private NativeApi api;
    private ValueCallback<Uri[]> chooser;
    private GeolocationPermissions.Callback geoCallback;
    private String geoOrigin, exportText;
    private TextToSpeech speech;
    private boolean speechReady;
    private final ExecutorService tasks=Executors.newFixedThreadPool(3);

    @Override public void onCreate(Bundle state){
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        getWindow().setStatusBarColor(0xfff4f7f9);
        getWindow().setNavigationBarColor(0xfff4f7f9);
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
                requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION,Manifest.permission.ACCESS_COARSE_LOCATION},12);
            }
        });
        setContentView(web);web.loadUrl(ORIGIN+"/index.html");
    }
    @Override public void onRequestPermissionsResult(int code,String[] permissions,int[] results){
        super.onRequestPermissionsResult(code,permissions,results);
        if(code==12&&geoCallback!=null){boolean granted=checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION)==PackageManager.PERMISSION_GRANTED;geoCallback.invoke(geoOrigin,granted,false);geoCallback=null;if(!granted)toast("Activa ubicación precisa para seguir el GPX.");}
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
        @JavascriptInterface public void testWatch(){runOnUiThread(()->{RallyNotifier.ensureChannels(RallyMapActivity.this);new RallyNotifier(RallyMapActivity.this).sendTest();});}
    }
    @Override protected void onNewIntent(Intent intent){super.onNewIntent(intent);setIntent(intent);web.evaluateJavascript("window.rallyApp?.loadSampleOrServer()",null);}
    @Override public void onBackPressed(){web.evaluateJavascript("(()=>{const p=document.getElementById('customize-panel');if(p&&!p.hidden){p.hidden=true;return true;}const n=document.getElementById('navigation-panel');if(n&&!n.hidden){n.hidden=true;return true;}const m=document.getElementById('modal-load');if(m?.classList.contains('open')){m.classList.remove('open');return true;}return false;})()",r->{if(!"true".equals(r))moveTaskToBack(true);});}
    private void toast(String text){Toast.makeText(this,text,Toast.LENGTH_LONG).show();}
    @Override protected void onDestroy(){if(chooser!=null)chooser.onReceiveValue(null);if(geoCallback!=null)geoCallback.invoke(geoOrigin,false,false);speech.stop();speech.shutdown();tasks.shutdownNow();web.destroy();super.onDestroy();}
}
