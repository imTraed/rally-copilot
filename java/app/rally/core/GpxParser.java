package app.rally.core;

import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;
import javax.xml.parsers.ParserConfigurationException;
import javax.xml.parsers.SAXParser;
import javax.xml.parsers.SAXParserFactory;
import org.xml.sax.Attributes;
import org.xml.sax.SAXException;
import org.xml.sax.helpers.DefaultHandler;

/**
 * Lee un GPX (Wikiloc, organizadores, etc.) y lo convierte en una Route.
 * - Une todos los <trk>/<trkseg> en una sola polilínea, en el orden del archivo.
 * - Si no hay track, usa la ruta <rte>.
 * - Los <wpt> pasan a ser checkpoints.
 */
public final class GpxParser {
    private GpxParser() {}

    public static Route parse(InputStream in, String fallbackName) throws IOException {
        Handler h = new Handler();
        try {
            SAXParserFactory f = SAXParserFactory.newInstance();
            f.setNamespaceAware(false);
            // Evitar entidades externas (XXE); algunos parsers no soportan la opción, se ignora
            try { f.setFeature("http://apache.org/xml/features/disallow-doctype-decl", true); }
            catch (Exception ignored) { }
            SAXParser p = f.newSAXParser();
            p.parse(in, h);
        } catch (ParserConfigurationException | SAXException e) {
            throw new IOException("GPX inválido: " + e.getMessage(), e);
        }

        List<double[]> pts = !h.track.isEmpty() ? h.track : h.route;
        if (pts.size() < 2) throw new IOException("El GPX no tiene una traza con puntos (<trkpt>)");
        String name = h.trackName != null ? h.trackName : (h.metaName != null ? h.metaName : fallbackName);
        return new Route(name, pts, h.waypoints);
    }

    private static final class Handler extends DefaultHandler {
        final List<double[]> track = new ArrayList<>();
        final List<double[]> route = new ArrayList<>();
        final List<Route.Waypoint> waypoints = new ArrayList<>();
        String trackName;      // <trk><name>, tiene prioridad
        String metaName;       // <metadata><name>, respaldo

        private final StringBuilder text = new StringBuilder();
        private final List<String> stack = new ArrayList<>();
        private double wLat, wLon;
        private String wName;

        @Override
        public void startElement(String uri, String local, String q, Attributes a) {
            stack.add(q);
            text.setLength(0);
            if (q.equals("trkpt") || q.equals("rtept")) {
                double[] p = latLon(a);
                if (p != null) (q.equals("trkpt") ? track : route).add(p);
            } else if (q.equals("wpt")) {
                double[] p = latLon(a);
                wLat = p == null ? Double.NaN : p[0];
                wLon = p == null ? Double.NaN : p[1];
                wName = null;
            }
        }

        @Override
        public void characters(char[] ch, int s, int l) { text.append(ch, s, l); }

        @Override
        public void endElement(String uri, String local, String q) {
            String parent = stack.size() >= 2 ? stack.get(stack.size() - 2) : "";
            if (q.equals("name")) {
                String t = text.toString().trim();
                if (parent.equals("wpt")) wName = t;
                else if (parent.equals("trk") && trackName == null && !t.isEmpty()) trackName = t;
                else if (parent.equals("metadata") && metaName == null && !t.isEmpty()) metaName = t;
            } else if (q.equals("wpt") && !Double.isNaN(wLat)) {
                waypoints.add(new Route.Waypoint(wName == null ? "WPT" + (waypoints.size() + 1) : wName, wLat, wLon));
            }
            stack.remove(stack.size() - 1);
            text.setLength(0);
        }

        private static double[] latLon(Attributes a) {
            try {
                String la = a.getValue("lat"), lo = a.getValue("lon");
                if (la == null || lo == null) return null;
                return new double[]{Double.parseDouble(la), Double.parseDouble(lo)};
            } catch (NumberFormatException e) {
                return null;
            }
        }
    }
}
