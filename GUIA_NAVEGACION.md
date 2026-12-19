# Navegación normal y referencia OsmAnd

## Uso

Reinicia `abrir_gps.bat` y recarga con Ctrl+F5. Usa el botón Navegar.

- Busca un lugar por nombre o dirección (búsqueda explícita con conexión).
- Marca un punto con el botón Marcar, clic derecho o pulsación larga. También puedes introducir latitud, longitud.
- Asigna origen, destino y hasta seis paradas. Origen puede ser tu posición GPS real reciente.
- Guarda puntos como favoritos. Exporta/importa puntos GPX y graba/exporta tu recorrido real.
- Calcula por caminos y pulsa Iniciar navegación. Se muestran indicaciones y distancia restante. Si te apartas, pulsa Recalcular; no se cambia silenciosamente el GPX oficial.
- Brújula al punto es una orientación en línea recta, sin carreteras calculadas, y admite solo destino.
- Volver al GPX de carrera recupera la traza y los paneles de rally. La navegación normal no sustituye la ruta del rally.

La tabla de carrera mantiene un máximo de cuatro filas. Cada posición muestra el aumento de promedio requerido (+km/h) respecto al promedio observado desde el inicio del prime. Tu fila muestra ese promedio, incluyendo paradas. Mantén significa que ese promedio alcanza la referencia; Sin margen indica tiempo objetivo agotado; Sin datos evita inventar cifras con GPS viejo, fuera de ruta, sin referencia o sin avance suficiente. Es una estimación de tiempos, no una velocidad segura.

## Servicios y funcionamiento sin conexión

Búsqueda: Nominatim / OpenStreetMap, solo al pulsar Buscar, caché y máximo una petición por segundo. Cálculo: OSRM con perfil coche, geometría e indicaciones; no es un perfil de quad/off-road. Los puntos se envían a dichos proveedores al pedir búsquedas/cálculos. Los proveedores pueden no tener trochas, restricciones recientes o cobertura de todos los caminos. Un fallo de cálculo no se convierte en una línea recta disfrazada de carretera.

Puntos y último recorrido se conservan en localStorage del navegador. La geometría ya guardada permite seguirla sin recalcular por internet; el mapa solo estará disponible donde existan imágenes en la caché local. El cálculo de nuevas rutas y la búsqueda necesitan conexión. No hay motor de mapas OBF ni ruteo offline de OsmAnd en esta versión. El navegador requiere un contexto seguro para ubicación; en el PC funciona localhost, pero un teléfono por HTTP de red local puede bloquear GPS. La app Android de la carpeta todavía necesita integración/compilación nativa; sincronizar sus recursos web no genera un APK funcional.

`RALLY_GEOCODER_URL` y `RALLY_ROUTER_URL` permiten configurar otros servidores compatibles antes de iniciar Flask. Se eliminó la restricción artificial a Ecuador del visor; la cobertura sigue dependiendo de cada proveedor. No se inventan caminos ni se ajusta el GPX a las carreteras de fondo.

## Inspección REA del APK suministrado

Archivo: `osmand-5-5-0.apk`
SHA-256: `25333619a6c27b90d7ee8d638d855821f5ecfb78be77036ea3588cb1ae8b3c76`

REA abrió e inventarió el APK (17 435 ocurrencias). Resumen: `ev_33fa1142b0104e2e13f19b295c7c6f1e25aef304f4625c330cf83dd08d676fca`, padre `ev_6349c5a3b9da1d8c90e39d53713a78607268a667327c4650982f93d4a94f13f4`; evidencia completa exportada en `osmand-rea-evidence.json`. Sesión cerrada al terminar.

La inspección Android de clases falló por ausencia de `REA_JADX_MCP_JAR` (JADX MCP 0.7.1). No se ejecutó el APK ni se afirmó equivalencia de comportamiento.

Revisión adicional directa del recurso `assets/OsmAndCore_ResourcesBundle/routing/routing.xml.qz`: contenedor Qt con longitud declarada y zlib, longitud verificada. SHA-256 XML descomprimido: `df05dc28f4c80a66eb1eeb90da81794e4a57fbd07bd390f91bb68b60c3d1bf65`. Declara perfiles car, bicycle, pedestrian, horsebackriding, boat y ski; para coche declara atención a restricciones y sentidos únicos, además de parámetros como avoid_unpaved, prefer_unpaved, avoid_4wd_only y allow_private. Son declaraciones estáticas, no prueba de ejecución ni una especificación completa de su motor.

Decisión de implementación: navegación normal y rally separados, puntos guardados, origen/paradas/destino y perfil coche explícito. Implementación propia sobre los servicios anteriores; no se copiaron clases, iconos ni mapas privados del APK. Las preferencias off-road del recurso no se simulan con opciones que el proveedor OSRM utilizado no soporta.

Documentación consultada: https://project-osrm.org/docs/v26.4.0/http y https://operations.osmfoundation.org/policies/nominatim/.

## Comprobación

`node test/navigation.test.cjs`, `node test/race.test.cjs`, `node test/web-simulation.test.cjs`.
`python -m unittest discover -s test -p test_navigation.py`.

Se verificó además una respuesta real del servicio OSRM sobre coordenadas públicas de ejemplo: HTTP 200, 1888 m y cuatro indicaciones. Esto verifica el adaptador, no la cobertura de tu carrera ni precisión de navegación en campo.
