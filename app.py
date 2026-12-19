#!/usr/bin/env python3
"""
Rally Copilot - Servidor Local y API para Carrera Off-Road (Ecuador Edition)
100% Libre y Sin Marcas de Agua (Sin API Key)
"""

import os
import sys
import math
import socket
import urllib.request
from pathlib import Path
from flask import Flask, send_from_directory, jsonify, request, send_file, Response
from race_results import fetch_results
from navigation_api import navigation_api

BASE_DIR = Path(__file__).parent.resolve()
WEB_DIR = BASE_DIR / "web"
RUTAS_DIR = BASE_DIR / "rutas"
EJEMPLOS_DIR = BASE_DIR / "ejemplos"
CACHE_DIR = BASE_DIR / "cache_mapas"

# Ensure folders exist
RUTAS_DIR.mkdir(exist_ok=True)
WEB_DIR.mkdir(exist_ok=True)
EJEMPLOS_DIR.mkdir(exist_ok=True)
CACHE_DIR.mkdir(exist_ok=True)

app = Flask(__name__, static_folder=str(WEB_DIR), static_url_path="")
app.register_blueprint(navigation_api)

# 100% Free, Unwatermarked Providers (NO API KEY REQUIRED)
TILE_PROVIDERS = {
    "satellite": "https://mt1.google.com/vt/lyrs=y&x={x}&y={y}&z={z}",
    "topo": "https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}",
    "terrain": "https://mt1.google.com/vt/lyrs=p&x={x}&y={y}&z={z}",
    "osm": "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
    "esri_sat": "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
}

def get_local_ip():
    """Detect local LAN IP address to display URL for mobile devices."""
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except Exception:
        return "127.0.0.1"

# --- LOCAL TILE PROXY & DISK CACHE (ULTRA FAST & NO API KEY) ---

@app.route("/api/tiles/<provider>/<int:z>/<int:x>/<int:y>.png")
def get_tile(provider, z, x, y):
    """
    Serve tile directly from local disk cache (< 5ms).
    If missing, download once, save to disk forever, and serve.
    """
    if provider not in TILE_PROVIDERS or z > 23 or x >= 2 ** z or y >= 2 ** z:
        return jsonify(error='Tesela no válida'), 400
    prov_dir = CACHE_DIR / provider
    prov_dir.mkdir(exist_ok=True)
    tile_file = prov_dir / f"{z}_{x}_{y}.png"

    # 1. Disk cache hit: Instant response
    if tile_file.exists() and tile_file.stat().st_size > 0:
        return send_file(str(tile_file), mimetype="image/png", max_age=2592000)

    # 2. Build upstream URL
    template = TILE_PROVIDERS.get(provider, TILE_PROVIDERS["satellite"])
    if provider in ["topo", "esri_sat"]:
        url = template.format(z=z, y=y, x=x)
    else:
        url = template.format(z=z, x=x, y=y)

    try:
        req = urllib.request.Request(url, headers={"User-Agent": "RallyCopilot/1.0 (Ecuador Offroad)"})
        with urllib.request.urlopen(req, timeout=4) as response:
            data = response.read()
            if not (data.startswith(b'\x89PNG\r\n\x1a\n') or data.startswith(b'\xff\xd8\xff')
                    or (data.startswith(b'RIFF') and data[8:12] == b'WEBP')):
                raise ValueError('El proveedor no devolvió una imagen')
            with open(tile_file, "wb") as f:
                f.write(data)
            return send_file(str(tile_file), mimetype="image/png", max_age=2592000)
    except Exception:
        # A transparent success hides outages and leaves an apparently empty map.
        return jsonify(error='No se pudo cargar la tesela'), 502, {'Cache-Control': 'no-store'}

# --- PRE-CACHE ROUTE FOR OFFLINE RACING ---

def deg2num(lat_deg, lon_deg, zoom):
    lat_rad = math.radians(lat_deg)
    n = 2.0 ** zoom
    xtile = int((lon_deg + 180.0) / 360.0 * n)
    ytile = int((1.0 - math.asinh(math.tan(lat_rad)) / math.pi) / 2.0 * n)
    return (xtile, ytile)

@app.route("/api/cache_route", methods=["POST"])
def cache_route_tiles():
    """Pre-download tiles along a bounding box for full offline use."""
    body = request.get_json() or {}
    lat_min = float(body.get("lat_min", -1.3))
    lat_max = float(body.get("lat_max", -0.7))
    lon_min = float(body.get("lon_min", -78.6))
    lon_max = float(body.get("lon_max", -78.2))
    provider = body.get("provider", "satellite")

    zooms = body.get("zooms", [11, 12, 13, 14])
    total_downloaded = 0

    prov_dir = CACHE_DIR / provider
    prov_dir.mkdir(exist_ok=True)
    template = TILE_PROVIDERS.get(provider, TILE_PROVIDERS["satellite"])

    for z in zooms:
        x_min, y_max = deg2num(lat_min, lon_min, z)
        x_max, y_min = deg2num(lat_max, lon_max, z)
        for x in range(min(x_min, x_max) - 1, max(x_min, x_max) + 2):
            for y in range(min(y_min, y_max) - 1, max(y_min, y_max) + 2):
                tile_file = prov_dir / f"{z}_{x}_{y}.png"
                if not tile_file.exists():
                    if provider in ["topo", "esri_sat"]:
                        url = template.format(z=z, y=y, x=x)
                    else:
                        url = template.format(z=z, x=x, y=y)
                    try:
                        req = urllib.request.Request(url, headers={"User-Agent": "RallyCopilot/1.0"})
                        with urllib.request.urlopen(req, timeout=3) as resp:
                            with open(tile_file, "wb") as f:
                                f.write(resp.read())
                            total_downloaded += 1
                    except Exception:
                        pass

    return jsonify({"status": "ok", "downloaded_tiles": total_downloaded})

# --- API ROUTES ---

@app.route("/api/race-results", methods=["POST"])
def import_race_results():
    body = request.get_json(silent=True) or {}
    try:
        return jsonify(fetch_results(str(body.get('url', '')).strip()))
    except ValueError as exc:
        return jsonify(error=str(exc)), 400
    except Exception:
        return jsonify(error='No se pudieron descargar los resultados. Conservamos la última copia; vuelve a intentar con conexión.'), 502

@app.route("/api/routes", methods=["GET"])
def list_routes():
    files = [f.name for f in RUTAS_DIR.glob("*.gpx")]
    return jsonify({"routes": files})

@app.route("/api/routes/<path:filename>", methods=["GET"])
def get_route(filename):
    file_path = RUTAS_DIR / filename
    if not file_path.exists():
        return jsonify({"error": "Archivo no encontrado"}), 404
    return send_file(str(file_path), mimetype="application/gpx+xml")

@app.route("/api/upload_gpx", methods=["POST"])
def upload_gpx():
    if "file" not in request.files:
        return jsonify({"error": "No se envió archivo"}), 400
    f = request.files["file"]
    if not f.filename.lower().endswith(".gpx"):
        return jsonify({"error": "El archivo debe ser .gpx"}), 400
    
    dest = RUTAS_DIR / f.filename
    f.save(str(dest))
    return jsonify({"status": "ok", "filename": f.filename})

@app.route("/api/times", methods=["GET"])
def get_times():
    active_csv = RUTAS_DIR / "tiempos.csv"
    if not active_csv.exists():
        active_csv = EJEMPLOS_DIR / "tiempos_ejemplo.csv"
    if not active_csv.exists():
        return "dorsal,piloto,checkpoint,km,hora\n", 200, {"Content-Type": "text/csv"}
    return send_file(str(active_csv), mimetype="text/csv")

@app.route("/api/upload_times", methods=["POST"])
def upload_times():
    if "file" not in request.files:
        return jsonify({"error": "No se envió archivo"}), 400
    f = request.files["file"]
    dest = RUTAS_DIR / "tiempos.csv"
    f.save(str(dest))
    return jsonify({"status": "ok"})

# --- STATIC & FRONTEND ROUTES ---

@app.route("/")
def serve_index():
    return send_from_directory(str(WEB_DIR), "index.html")

@app.route("/<path:path>")
def serve_static(path):
    target = WEB_DIR / path
    if target.exists() and not target.is_dir():
        return send_from_directory(str(WEB_DIR), path)
    return send_from_directory(str(WEB_DIR), "index.html")

if __name__ == "__main__":
    port = 8055
    local_ip = get_local_ip()
    print("=" * 65)
    print("🏁 RALLY COPILOT - MAPA OFF-ROAD 100% LIBRE (SIN API KEY) 🏁")
    print("=" * 65)
    print(f" En tu PC:          http://localhost:{port}")
    print(f" En tu Teléfono:    http://{local_ip}:{port}")
    print(f" Caché local:       {CACHE_DIR}")
    print("=" * 65)
    
    app.run(host="0.0.0.0", port=port, debug=False)
