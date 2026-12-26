"""Online geocoding/routing adapters, separate from the immutable rally GPX."""
import json
import math
import os
import threading
import time
import urllib.parse
import urllib.request
from flask import Blueprint, request, jsonify

navigation_api = Blueprint('navigation_api', __name__)
_lock = threading.Lock()
_last_search = 0.0
_search_cache = {}
_route_cache = {}
USER_AGENT = 'RallyCopilot/1.0 (user-requested navigation)'
GEOCODER = os.environ.get('RALLY_GEOCODER_URL', 'https://nominatim.openstreetmap.org/search')
ROUTER = os.environ.get('RALLY_ROUTER_URL', 'https://router.project-osrm.org/route/v1/driving')

# Senderos: Valhalla de FOSSGIS, que admite como máximo una consulta por segundo.
# Dificultad 4 (sac_scale): incluye senderos de montaña, no escalada.
FOOT_ROUTER = os.environ.get('RALLY_FOOT_ROUTER_URL', 'https://valhalla1.openstreetmap.de/route')
_foot_lock = threading.Lock()
_last_foot = 0.0

def fetch_route(profile, points):
    global _last_foot
    if profile != 'foot':
        # Sin radio máximo: llega a la vía más cercana y el mapa marca aparte lo que quede sin camino.
        coords=';'.join(f'{lon},{lat}' for lon,lat in points)
        return fetch_json(ROUTER.rstrip('/')+'/'+coords+'?overview=full&geometries=geojson&steps=true&alternatives=false')
    query={'locations':[{'lat':lat,'lon':lon} for lon,lat in points],'costing':'pedestrian',
      'costing_options':{'pedestrian':{'max_hiking_difficulty':4}},'format':'osrm','shape_format':'geojson'}
    with _foot_lock:
        time.sleep(max(0,1.1-(time.monotonic()-_last_foot)))
        try: return fetch_json(FOOT_ROUTER+'?'+urllib.parse.urlencode({'json':json.dumps(query,separators=(',',':'))}))
        finally: _last_foot=time.monotonic()

def coordinate(p):
    if not isinstance(p, dict): raise ValueError('Punto no válido.')
    lat, lon = float(p.get('lat')), float(p.get('lon'))
    if not math.isfinite(lat) or not math.isfinite(lon) or abs(lat)>85.051129 or abs(lon)>180:
        raise ValueError('Coordenadas fuera de rango.')
    return {'lat':lat, 'lon':lon}

def fetch_json(url):
    req = urllib.request.Request(url, headers={'User-Agent':USER_AGENT,'Accept':'application/json'})
    with urllib.request.urlopen(req, timeout=18) as response:
        body = response.read(6_000_001)
        if len(body)>6_000_000: raise ValueError('Respuesta demasiado grande.')
        return json.loads(body)

@navigation_api.get('/api/navigation/search')
def search():
    global _last_search
    q = request.args.get('q','').strip()
    if len(q)<3 or len(q)>180: return jsonify(error='Escribe entre 3 y 180 caracteres.'),400
    key = q.casefold()
    try:
        # Explicit searches only, cached and globally serialized at <= 1 req/s.
        with _lock:
            cached = _search_cache.get(key)
            if cached and time.monotonic()-cached[0]<86400: return jsonify(results=cached[1])
            time.sleep(max(0,1.1-(time.monotonic()-_last_search)))
            _last_search=time.monotonic()
            rows=fetch_json(GEOCODER+'?'+urllib.parse.urlencode({'q':q,'format':'jsonv2','limit':6,'accept-language':'es'}))
            results=[{**coordinate(r),'name':r.get('display_name','Lugar')} for r in rows]
            if len(_search_cache)>500: _search_cache.clear()
            _search_cache[key]=(time.monotonic(),results)
            return jsonify(results=results,attribution='© OpenStreetMap contributors')
    except Exception:
        return jsonify(error='No se pudo buscar. Comprueba internet o marca el punto directamente en el mapa.'),502

@navigation_api.post('/api/navigation/route')
def route():
    try:
        body=request.get_json(silent=True) or {}
        raw=body.get('points')
        if not isinstance(raw,list) or not 2<=len(raw)<=8: raise ValueError('Elige origen, destino y hasta seis paradas.')
        points=[coordinate(p) for p in raw]
        profile='foot' if body.get('profile')=='foot' else 'car'
    except (ValueError,TypeError): return jsonify(error='Revisa origen, destino y paradas: coordenadas no válidas.'),400
    path=tuple((round(p['lon'],6),round(p['lat'],6)) for p in points)
    key=(profile,path)
    cached=_route_cache.get(key)
    if cached and time.monotonic()-cached[0]<600: return jsonify(cached[1])
    try:
        data=fetch_route(profile,path)
        if data.get('code')!='Ok' or not data.get('routes'):
            return jsonify(error='No hay recorrido por vías cartografiadas cerca de esos puntos. Usa el GPX oficial para trochas; no se dibujará una recta como carretera.'),422
        r=data['routes'][0]; geometry=r.get('geometry',{})
        if geometry.get('type')!='LineString' or len(geometry.get('coordinates',[]))<2: raise ValueError('Invalid geometry')
        steps=[]
        for leg in r.get('legs',[]):
            for step in leg.get('steps',[]):
                steps.append({k:step.get(k) for k in ['name','distance','duration','maneuver','geometry']})
        result={'geometry':geometry,'distance':r['distance'],'duration':r['duration'],'steps':steps,
          'waypoints':data.get('waypoints',[]),'provider':'OSRM · OpenStreetMap','profile':profile,
          'notice':'Vías conocidas; no certifica que una trocha sea transitable.'}
        if len(_route_cache)>100: _route_cache.clear()
        _route_cache[key]=(time.monotonic(),result)
        return jsonify(result)
    except Exception:
        return jsonify(error='No se pudo calcular el recorrido. Reintenta con conexión; tu GPX de carrera no se ha cambiado.'),502
