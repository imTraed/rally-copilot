import app.rally.core.*;
import java.io.*;
import java.util.*;

public class CoreTest {
    static int fails = 0;
    static void check(String name, boolean ok, String info) {
        System.out.println((ok ? "OK   " : "FAIL ") + name + (info.isEmpty() ? "" : "  -> " + info));
        if (!ok) fails++;
    }

    public static void main(String[] a) throws Exception {
        // Ruta recta hacia el este, 10 km, punto cada 10 m (a ~1.25 grados sur, Ecuador)
        double lat0 = -1.25, lon0 = -78.6;
        double mPerDegLon = Math.toRadians(1) * Geo.R * Math.cos(Math.toRadians(lat0));
        StringBuilder gpx = new StringBuilder("<?xml version=\"1.0\"?><gpx version=\"1.1\"><metadata><name>Prueba</name></metadata>");
        double[] cpKm = {2, 5, 9};
        for (int i = 0; i < cpKm.length; i++)
            gpx.append(String.format(Locale.US, "<wpt lat=\"%.6f\" lon=\"%.6f\"><name>CP%d</name></wpt>", lat0 + 0.00001, lon0 + cpKm[i] * 1000 / mPerDegLon, i + 1));
        gpx.append("<trk><name>Ruta de prueba</name><trkseg>");
        for (int i = 0; i <= 1000; i++)
            gpx.append(String.format(Locale.US, "<trkpt lat=\"%.6f\" lon=\"%.6f\"><ele>3000</ele></trkpt>", lat0, lon0 + i * 10 / mPerDegLon));
        gpx.append("</trkseg></trk></gpx>");

        Route r = GpxParser.parse(new ByteArrayInputStream(gpx.toString().getBytes("UTF-8")), "x");
        check("GPX: nombre", r.name.equals("Ruta de prueba"), r.name);
        check("GPX: largo ~10 km", Math.abs(r.totalM - 10000) < 20, String.format("%.1f m", r.totalM));
        check("GPX: 3 waypoints ordenados", r.waypoints.size() == 3 && Math.abs(r.waypoints.get(1).alongM - 5000) < 20,
              String.format("CP2 en %.0f m", r.waypoints.get(1).alongM));

        // ---- Detector fuera de ruta ----
        OffRouteDetector d = new OffRouteDetector(r);
        double latOff = lat0 + 100.0 / (Math.toRadians(1) * Geo.R); // 100 m al norte
        double lonAt3km = lon0 + 3000 / mPerDegLon;
        OffRouteDetector.Status s = d.update(lat0, lonAt3km, 5);
        check("Detector: en ruta, avance 3 km", !s.offRoute && Math.abs(s.alongM - 3000) < 15, String.format("avance %.0f m", s.alongM));
        s = d.update(latOff, lonAt3km, 5); check("Detector: 1ª lectura fuera no alerta", !s.offRoute, "");
        s = d.update(latOff, lonAt3km, 5); check("Detector: 2ª lectura muy lejos ALERTA", s.offRoute && s.changed && Math.abs(s.distM - 100) < 3, String.format("dist %.1f m, dir %s", s.distM, s.direction()));
        check("Detector: rumbo de regreso = S", s.direction().equals("S"), s.direction());
        s = d.update(latOff, lonAt3km, 5); check("Detector: sigue fuera sin 'changed'", s.offRoute && !s.changed, "");
        double lat35 = lat0 + 35.0 / (Math.toRadians(1) * Geo.R);
        s = d.update(lat35, lonAt3km, 5); check("Detector: a 35 m aún fuera (histéresis)", s.offRoute, "");
        s = d.update(lat0, lonAt3km, 5); check("Detector: 1 lectura en ruta aún fuera", s.offRoute, "");
        s = d.update(lat0, lonAt3km, 5); check("Detector: 2 lecturas en ruta -> vuelve", !s.offRoute && s.changed, "");
        OffRouteDetector near = new OffRouteDetector(r);
        double lat48 = lat0 + 48.0 / (Math.toRadians(1) * Geo.R);
        boolean two = near.update(lat48, lonAt3km, 5).offRoute | near.update(lat48, lonAt3km, 5).offRoute;
        check("Detector: apenas fuera exige 3 lecturas", !two && near.update(lat48, lonAt3km, 5).offRoute, "");
        // Pista de 10 m de ancho, zigzag de borde a borde, con el error lento del GPS y el GPX grabado al centro o a un lado.
        for (int side : new int[]{0, 5}) {
            java.util.Random rnd = new java.util.Random(3);
            OffRouteDetector q = new OffRouteDetector(r); q.setTolerance(20);
            int alarms = 0; double drift = 0, phase = 0;
            for (int sec = 0; sec < 20 * 3600; sec++) {
                phase += 2 * Math.PI / (8 + 4 * Math.sin(sec / 50.0));
                drift = drift * 0.95 + rnd.nextGaussian() * 2 * Math.sqrt(1 - 0.95 * 0.95);
                double lateral = side + 4.5 * Math.sin(phase) + drift + rnd.nextGaussian() * 0.7;
                OffRouteDetector.Status z = q.update(lat0 + lateral / (Math.toRadians(1) * Geo.R), lon0 + (500 + sec * 15 % 8000) / mPerDegLon, 4);
                if (z.changed && z.offRoute) alarms++;
            }
            check("Detector: 20 h moviéndote en una pista de 10 m sin avisar", alarms == 0, alarms + " avisos, GPX a " + side + " m del centro");
        }
        for (int deg : new int[]{30, 60}) {
            OffRouteDetector q = new OffRouteDetector(r); q.setTolerance(20);
            for (int k = 0; k < 5; k++) q.update(lat0, lonAt3km, 4);
            double v = 16.7, turn = Math.toRadians(deg); int took = 1;
            while (!q.update(lat0 + v * Math.sin(turn) * took / (Math.toRadians(1) * Geo.R), lonAt3km + v * Math.cos(turn) * took / mPerDegLon, 4).offRoute) took++;
            check("Detector: a 60 km/h avisa en 3 s o menos", took <= 3, "desvío de " + deg + "°: " + took + " s");
        }
        // Mala precisión se ignora
        s = d.update(latOff, lonAt3km, 120); check("Detector: GPS impreciso se ignora", s.ignored && !s.offRoute, "");
        // Precisión mala-moderada sube el umbral (60 m de error, a 50 m de la traza = no alerta)
        OffRouteDetector d2 = new OffRouteDetector(r);
        double lat50 = lat0 + 50.0 / (Math.toRadians(1) * Geo.R);
        boolean any = false;
        for (int i = 0; i < 5; i++) any |= d2.update(lat50, lonAt3km, 45).offRoute;
        check("Detector: precisión 45 m a 50 m de la traza no alerta", !any, "");

        // ---- CSV ----
        String csv = "\uFEFFdorsal;piloto;checkpoint;hora\n12;Juan Pérez;CP1;10:00:00\n12;Juan Pérez;CP2;10:05:00\n12;Juan Pérez;cp3;10:17:00\n7;Otro;CP1;10:01:00\n99;Mal;CP1;25x\n";
        TimesCsv.Result cr = TimesCsv.parse(new StringReader(csv));
        check("CSV: 4 filas válidas, 1 error", cr.entries.size() == 4 && cr.errors.size() == 1, cr.entries.size() + " filas, errores=" + cr.errors);

        // ---- Fantasma ----
        GhostTracker g = new GhostTracker();
        g.setData(r, cr.entries);
        int n = g.select("12");
        check("Fantasma: 3 checkpoints ubicados (cp3 minúscula)", n == 3, "n=" + n);
        // Rival: CP1(2km)=10:00:00, CP2(5km)=10:05:00 -> 36 km/h. Yo a 3.5 km, ahora 10:04:00
        GhostTracker.Status gs = g.update(3500, 10 * 3600 + 4 * 60, 30);
        check("Fantasma: brecha 90 s atrás", gs.hasGap && gs.gapSec == 90, "gap=" + gs.gapSec);
        check("Fantasma: necesito 90 km/h (1.5 km en 60 s)", Math.abs(gs.requiredKmh - 90) < 0.5, String.format("%.1f", gs.requiredKmh));
        System.out.println("      texto: " + gs.text);
        // Ya pasó la hora del rival en el CP: no alcanzable
        gs = g.update(3500, 10 * 3600 + 7 * 60, 30);
        check("Fantasma: sin alcance cuando ya pasó su hora", Double.isNaN(gs.requiredKmh) && gs.gapSec > 0, "gap=" + gs.gapSec);
        System.out.println("      texto: " + gs.text);
        // Voy adelante: a 3.5 km a las 10:01:00 (él estuvo ahí 10:02:30)
        gs = g.update(3500, 10 * 3600 + 60, 40);
        check("Fantasma: adelante 90 s", gs.gapSec == -90, "gap=" + gs.gapSec);
        System.out.println("      texto: " + gs.text);
        gs = g.update(9500, 10 * 3600 + 20 * 60, 40);
        check("Fantasma: tras el último CP = terminado", gs.finished, gs.text);

        // ---- Motor completo ----
        RallyEngine e = RallyEngine.get();
        e.setTimes(cr.entries); e.setRoute(r); e.selectRival("12");
        RallyEngine.Snapshot sn = e.onLocation(lat0, lonAt3km, 5, 8f, 10 * 3600 + 4 * 60);
        check("Motor: snapshot con ruta+fantasma", sn.hasFix && sn.ghost.active, "");
        System.out.println("---- pantalla ----\n" + sn.text() + "\n---- notificación fija ----\n" + sn.shortText());

        // ---- Enlaces de Wikiloc ----
        WikilocLink w = WikilocLink.find("Mira esta ruta: https://loc.wiki/t/123456789?wa=sc.");
        check("Wikiloc: enlace corto dentro de un texto", w != null && "123456789".equals(w.trailId), w == null ? "null" : w.url);
        w = WikilocLink.find("http://es.wikiloc.com/rutas-senderismo/laguna-quilotoa-9876543");
        check("Wikiloc: enlace largo, pasa a https", w != null && "9876543".equals(w.trailId) && w.url.startsWith("https://"), "");
        check("Wikiloc: rechaza dominios parecidos", WikilocLink.find("https://wikiloc.com.malo.com/ruta-1") == null
                && WikilocLink.find("https://evilwikiloc.com/ruta-1") == null && WikilocLink.find("https://wikiloc.com@malo.com/x-1") == null, "");
        check("Wikiloc: página sin ruta no ofrece descarga", WikilocLink.find("https://es.wikiloc.com/").downloadPage() == null, "");
        check("Wikiloc: texto nulo o sin enlace", WikilocLink.find(null) == null && WikilocLink.find("hola") == null, "");

        // ---- Texto para relojes ----
        String wt = WatchText.plain(WatchText.title(85));
        check("Reloj: título simple", wt.equals("FUERA DE RUTA 85 m"), wt);
        String wb = WatchText.plain(WatchText.body(WatchText.side(0, 180), "N", 65, "10:00:00"));
        check("Reloj: cuerpo sin tildes ni símbolos", wb.equals("Ruta detras (N) - fuera 1:05 - 10:00:00"), wb);
        check("Reloj sin app: los metros nunca forman un número de emergencias", WatchText.callNumber(911).equals("000911")
                && WatchText.callNumber(112.4).equals("000112") && WatchText.callNumber(-3).equals("000000") && WatchText.callNumber(5e7).length() == 6, "");
        check("Reloj: derecha/izquierda cruzando el norte", WatchText.side(80, 350).equals("a tu derecha") && WatchText.side(260, 10).equals("a tu izquierda")
                && WatchText.side(10, 350).equals("de frente") && WatchText.side(10, Double.NaN).isEmpty(), "");

        // ---- Ritmo de avisos ----
        AlertPolicy ap = new AlertPolicy();
        ap.onFix(false, 5, 40, 0);
        check("Avisos: en ruta no avisa", !ap.due(0), "");
        ap.onFix(true, 90, 40, 1000);
        int count = 0;
        for (long t = 1000; t < 121_000; t += 1000) if (ap.due(t)) count++;
        check("Avisos: ritmo normal en 2 min = 8", count == 8, "n=" + count);
        ap.snooze(121_000, 600_000);
        check("Avisos: silenciado", !ap.due(400_000) && ap.alerting(), "");
        check("Avisos: vuelve a avisar al acabar el silencio", ap.due(721_000), "");
        check("Avisos: ruta recuperada una sola vez", ap.onFix(false, 5, 40, 722_000) == AlertPolicy.Event.BACK
                && ap.onFix(false, 5, 40, 723_000) == AlertPolicy.Event.NONE && !ap.due(800_000), "");
        AlertPolicy ring = new AlertPolicy();
        ring.onFix(false, 5, 40, 0);
        boolean quietOnRoute = !ring.insisting(1000);
        ring.onFix(true, 90, 40, 2000);
        boolean rings = ring.insisting(3000) && ring.insisting(400_000);
        ring.setRhythm(AlertPolicy.Rhythm.GENTLE);
        boolean gentle = !ring.insisting(401_000);
        ring.setRhythm(AlertPolicy.Rhythm.NORMAL);
        ring.snooze(402_000, 10_000);
        boolean snoozed = !ring.insisting(403_000) && ring.insisting(413_000);
        ring.onFix(false, 5, 40, 414_000);
        check("Reloj: suena sin parar hasta volver, salvo suave o en silencio", quietOnRoute && rings && gentle && snoozed && !ring.insisting(415_000), "");
        AlertPolicy far = new AlertPolicy();
        check("Avisos: lejos del inicio avisa una vez", far.onFix(false, 3000, 40, 0) == AlertPolicy.Event.FAR_FROM_START
                && far.onFix(true, 2900, 40, 3000) == AlertPolicy.Event.NONE && !far.due(3000), "");
        far.onFix(true, 20, 40, 6000); far.onFix(false, 10, 40, 9000); far.onFix(true, 90, 40, 12000);
        check("Avisos: al llegar a la ruta empieza a vigilar", far.due(12000), "");
        OffRouteDetector wide = new OffRouteDetector(r);
        wide.setTolerance(150);
        boolean wideOff = false;
        for (int i = 0; i < 5; i++) wideOff |= wide.update(latOff, lonAt3km, 5).offRoute;
        check("Detector: tolerancia 150 m admite 100 m", !wideOff, "");

        // ---- Grabación de respaldo ----
        File tf = File.createTempFile("recorrido", ".track"); tf.delete();
        TrackLog tl = new TrackLog(tf, r);
        for (int i = 0; i <= 500; i++) tl.add(1_000_000L + i * 1000L, lat0, lon0 + i * 10 / mPerDegLon, 3000, 5);
        check("Grabación: 5 km", Math.abs(tl.data.meters - 5000) < 10, String.format("%.0f m", tl.data.meters));
        check("Grabación: descarta puntos imprecisos y repetidos", !tl.add(1_600_000L, lat0 + 1, lon0, 0, 80) && !tl.add(1_500_000L, lat0, lon0, 0, 5), "");
        // Sin cerrar: así queda si Android mata la app a mitad de una línea.
        try (FileOutputStream cut = new FileOutputStream(tf, true)) { cut.write("1501000,-1.25,-78.5".getBytes()); }
        TrackLog.Result half = TrackLog.compare(TrackLog.read(tf), r);
        check("Grabación: media ruta no es ruta completa", half.percent >= 49 && half.percent <= 52 && !half.finished, half.percent + " %");
        TrackLog t2 = new TrackLog(tf, r);
        check("Grabación: tras un corte continúa sin perder nada", t2.data.points.size() == 501 && t2.data.isFor(r), "n=" + t2.data.points.size());
        for (int i = 501; i <= 1000; i++) t2.add(1_000_000L + i * 1000L, lat0, lon0 + i * 10 / mPerDegLon, 3000, 5);
        for (int i = 0; i < 300; i++) t2.add(2_001_000L + i * 1000L, lat0 + (i % 2) * 0.00007, lon0 + 10000 / mPerDegLon, 3000, 5);
        t2.close();
        TrackLog.Data all = TrackLog.read(tf);
        TrackLog.Result full = TrackLog.compare(all, r);
        check("Grabación: ruta completa", full.percent == 100 && full.finished, full.percent + " %");
        check("Grabación: parado no suma distancia", Math.abs(all.meters - 10000) < 20 && all.points.size() < 1400, String.format("%.0f m, %d puntos", all.meters, all.points.size()));
        StringWriter gw = new StringWriter();
        TrackLog.gpx(all, "A & <B>", gw);
        Route back = GpxParser.parse(new ByteArrayInputStream(gw.toString().getBytes("UTF-8")), "x");
        check("Grabación: el GPX se vuelve a leer igual", back.name.equals("A & <B>") && back.lat.length == all.points.size() && gw.toString().contains("<time>1970-01-01T00:16:40Z</time>"), back.name);
        // Un hueco largo sin señal no cuenta como recorrido.
        File gf = File.createTempFile("hueco", ".track"); gf.delete();
        TrackLog gap = new TrackLog(gf, r);
        for (int i = 0; i <= 1000; i++) if (i < 300 || i > 600) gap.add(1_000_000L + i * 1000L, lat0, lon0 + i * 10 / mPerDegLon, 3000, 5);
        gap.close();
        TrackLog.Result holes = TrackLog.compare(TrackLog.read(gf), r);
        check("Grabación: 3 km sin señal no se dan por hechos", holes.percent < 75 && !holes.finished, holes.percent + " %");
        tf.delete(); gf.delete();

        System.out.println(fails == 0 ? "\nTODO OK" : "\nFALLAS: " + fails);
        System.exit(fails == 0 ? 0 : 1);
    }
}
