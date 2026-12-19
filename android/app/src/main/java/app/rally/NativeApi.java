package app.rally;

import android.content.Context;
import android.net.Uri;
import android.webkit.WebResourceResponse;
import org.json.*;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;

/** Native adapters for bundled web requests and independently cached map tiles. */
final class NativeApi {
    private final Context context;
    private long lastSearch;
    NativeApi(Context context){this.context=context;}
    static byte[] read(InputStream in,int limit)throws IOException{try(InputStream stream=in;ByteArrayOutputStream out=new ByteArrayOutputStream()){byte[] buffer=new byte[8192];int n;while((n=stream.read(buffer))!=-1){if(out.size()+n>limit)throw new IOException("Archivo demasiado grande");out.write(buffer,0,n);}return out.toByteArray();}}
    private byte[] get(String url,int limit)throws IOException{
        HttpURLConnection c=(HttpURLConnection)new URL(url).openConnection();c.setConnectTimeout(15000);c.setReadTimeout(20000);c.setRequestProperty("User-Agent","RallyCopilot/1.0 Android (user-requested navigation)");c.setRequestProperty("Accept-Language","es");
        try{if(c.getResponseCode()!=200)throw new IOException("El servicio no está disponible");return read(c.getInputStream(),limit);}finally{c.disconnect();}
    }
    private JSONObject json(String url)throws Exception{return new JSONObject(new String(get(url,6000000),StandardCharsets.UTF_8));}
    private WebResourceResponse response(String mime,byte[] data,int status){WebResourceResponse r=new WebResourceResponse(mime,"UTF-8",new ByteArrayInputStream(data));r.setStatusCodeAndReasonPhrase(status,status==200?"OK":"Unavailable");return r;}
    WebResourceResponse resource(Uri uri){
        String path=uri.getPath();
        try{
            if(path.startsWith("/api/tiles/")){
                String[] p=path.split("/");if(p.length!=7)throw new IOException();String provider=p[3];int z=Integer.parseInt(p[4]),x=Integer.parseInt(p[5]),y=Integer.parseInt(p[6].replace(".png",""));
                if(z<0||z>23||x<0||y<0||x>=1L<<z||y>=1L<<z)throw new IOException();
                String target;
                switch(provider){case "satellite":target="https://mt1.google.com/vt/lyrs=y&x="+x+"&y="+y+"&z="+z;break;case "terrain":target="https://mt1.google.com/vt/lyrs=p&x="+x+"&y="+y+"&z="+z;break;case "topo":target="https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/"+z+"/"+y+"/"+x;break;case "osm":target="https://tile.openstreetmap.org/"+z+"/"+x+"/"+y+".png";break;default:throw new IOException();}
                File dir=new File(context.getCacheDir(),"tiles/"+provider+"/"+z+"/"+x);File file=new File(dir,y+".tile");
                byte[] bytes;if(file.exists())bytes=read(new FileInputStream(file),4000000);else{bytes=get(target,4000000);dir.mkdirs();try(FileOutputStream out=new FileOutputStream(file)){out.write(bytes);}}
                return response(bytes.length>2&&(bytes[0]&255)==255?"image/jpeg":"image/png",bytes,200);
            }
            if(path.equals("/api/routes")){File file=new File(context.getFilesDir(),"rally/route.gpx");return response("application/json",("{\"routes\":"+(file.exists()?"[\"route.gpx\"]":"[]")+"}").getBytes(StandardCharsets.UTF_8),200);}
            if(path.equals("/api/routes/route.gpx"))return response("application/gpx+xml",read(new FileInputStream(new File(context.getFilesDir(),"rally/route.gpx")),30000000),200);
            if(path.equals("/api/times"))return response("text/plain",new byte[0],200);
            if(path.startsWith("/api/"))return response("application/json","{\"error\":\"Función no disponible en esta APK de prueba.\"}".getBytes(StandardCharsets.UTF_8),501);
            if(path.contains(".."))throw new IOException();
            if(path.equals("/"))path="/index.html";
            String mime=path.endsWith(".js")?"application/javascript":path.endsWith(".css")?"text/css":path.endsWith(".json")?"application/json":path.endsWith(".png")?"image/png":path.endsWith(".svg")?"image/svg+xml":"text/html";
            return response(mime,read(context.getAssets().open("web"+path),30000000),200);
        }catch(Exception e){return response("text/plain","No disponible".getBytes(StandardCharsets.UTF_8),404);}
    }
    synchronized private JSONArray search(String q)throws Exception{
        if(q.length()<3||q.length()>180)throw new Exception("Escribe entre 3 y 180 caracteres.");
        Thread.sleep(Math.max(0,1100-(System.currentTimeMillis()-lastSearch)));lastSearch=System.currentTimeMillis();
        return new JSONArray(new String(get("https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&accept-language=es&q="+URLEncoder.encode(q,"UTF-8"),6000000),StandardCharsets.UTF_8));
    }
    String request(String path,String body){
        try{
            JSONObject data;
            if(path.startsWith("/api/navigation/search?")){
                JSONArray rows=search(Uri.parse(path).getQueryParameter("q")),results=new JSONArray();
                for(int i=0;i<rows.length();i++){JSONObject r=rows.getJSONObject(i);results.put(new JSONObject().put("lat",r.getDouble("lat")).put("lon",r.getDouble("lon")).put("name",r.getString("display_name")));}
                data=new JSONObject().put("results",results);
            }else if(path.equals("/api/navigation/route")){
                JSONArray points=new JSONObject(body).getJSONArray("points");if(points.length()<2||points.length()>8)throw new Exception("Elige entre dos y ocho puntos.");
                StringBuilder coords=new StringBuilder(),radii=new StringBuilder();
                for(int i=0;i<points.length();i++){JSONObject p=points.getJSONObject(i);double lat=p.getDouble("lat"),lon=p.getDouble("lon");if(!Double.isFinite(lat)||!Double.isFinite(lon)||Math.abs(lat)>85.051129||Math.abs(lon)>180)throw new Exception("Coordenadas inválidas.");if(i>0){coords.append(';');radii.append(';');}coords.append(lon).append(',').append(lat);radii.append("100");}
                JSONObject reply=json("https://router.project-osrm.org/route/v1/driving/"+coords+"?overview=full&geometries=geojson&steps=true&alternatives=false&radiuses="+radii);
                if(!reply.optString("code").equals("Ok"))throw new Exception("No hay recorrido por caminos cartografiados. Usa el GPX oficial para trochas.");
                JSONObject route=reply.getJSONArray("routes").getJSONObject(0);JSONArray legs=route.getJSONArray("legs"),steps=new JSONArray();
                for(int i=0;i<legs.length();i++){JSONArray list=legs.getJSONObject(i).getJSONArray("steps");for(int j=0;j<list.length();j++)steps.put(list.get(j));}
                data=new JSONObject().put("geometry",route.getJSONObject("geometry")).put("distance",route.getDouble("distance")).put("duration",route.getDouble("duration")).put("steps",steps).put("notice","Vías conocidas; no certifica la transitabilidad de trochas.");
            }else if(path.equals("/api/race-results")){
                String source=new JSONObject(body).getString("url");URI u=new URI(source);
                if(!"https".equals(u.getScheme())||!"cronometrajeinstantaneo.com".equals(u.getHost())||u.getUserInfo()!=null||u.getPort()!=-1||!u.getPath().startsWith("/resultados/"))throw new Exception("Usa el enlace HTTPS directo de resultados del organizador.");
                HttpURLConnection connection=(HttpURLConnection)u.toURL().openConnection();connection.setInstanceFollowRedirects(false);connection.setConnectTimeout(15000);connection.setReadTimeout(20000);connection.setRequestProperty("User-Agent","RallyCopilot/1.1");
                try{if(connection.getResponseCode()!=200)throw new Exception("No se pudo abrir la carrera. Revisa el enlace y la conexión.");String markup=new String(read(connection.getInputStream(),3000000),StandardCharsets.UTF_8);data=new JSONObject().put("markup",markup).put("url",source);}finally{connection.disconnect();}

            }else{throw new Exception("Esta función requiere una actualización de la APK.");}
            return new JSONObject().put("ok",true).put("data",data).toString();
        }catch(Exception e){try{return new JSONObject().put("ok",false).put("error",e.getMessage()==null?"Revisa la conexión e inténtalo de nuevo.":e.getMessage()).toString();}catch(Exception ignored){return "{\"ok\":false,\"error\":\"No disponible\"}";}}
    }
}
