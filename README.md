# 🏁 Rally Copilot — Copiloto GPS Off-Road & Modo Fantasma

Sistema integral de navegación para Rally Raid con detección de fuera de ruta, spam de alertas para relojes inteligentes (Infinix Watch 1, HK10 Pro Max) y modo fantasma estilo videojuego contra tiempos de rivales.

---

## 🚀 Inicio Rápido (En 1 minuto)

### Opción 1: Ejecutar la App Interactiva con Mapa Completo
1. Haz doble clic en **`iniciar_rally.bat`** (o ejecuta en terminal `python app.py`).
2. Se abrirá el servidor en el puerto **`8055`**:
   - En tu PC: [`http://localhost:8055`](http://localhost:8055)
   - En tu Teléfono / Tablet (conectado al mismo Wi-Fi): `http://[TU-IP-LOCAL]:8055`
3. ¡Listo! Verás el mapa off-road cargado con la ruta demo de 48 km en Tungurahua/Llanganates y todos los controles listos.

---

## 📍 ¿Cómo poner tu archivo GPX para marcar la ruta?

Tienes **3 formas directas** de cargar tu archivo:

1. **Copiar tu archivo a la carpeta `rutas/`**:
   - Copia tu archivo (ej. `mi_ruta.gpx`) dentro de `GPS/rutas/`.
   - Abre la app, toca **📂 Cargar** y selecciona tu archivo del menú desplegable.
2. **Arrastrar y soltar (Drag & Drop)**:
   - Arrastra tu archivo `.gpx` desde tu explorador de Windows directamente sobre el mapa de la app.
3. **Selector de archivos en pantalla**:
   - Toca el botón **📂 Cargar** → Toca en la zona de subida y elige tu archivo desde tu PC o teléfono.

---

## 🗺️ Mapa Off-Road Profesional (1er, 2do y 3er Nivel)

El visor de mapas incluye selector de capas en la esquina superior derecha:
- **🚵 Trochas & Senderos (CyclOSM)**: Muestra caminos rurales de 3er nivel (`highway=track` clasificados de grado 1 a 5: pavimentado, lastre, tierra, lodo), senderos (`path`), huellas y caminos de herradura.
- **⛰️ Topográfico & Curvas (OpenTopoMap)**: Relieve 3D con curvas de nivel, altitudes, quebradas y pasos de montaña.
- **🛰️ Satélite HD (Esri World Imagery)**: Fotografías satelitales de alta resolución para navegar en dunas, páramos y desiertos donde no existen caminos dibujados.
- **🗺️ Callejero (OpenStreetMap)**: Vías de 1er nivel (carreteras/autopistas) y 2do nivel (secundarias).
- **💾 Modo Offline**: El Service Worker (`sw.js`) almacena en caché las teselas del mapa que navegues para que funcionen en el monte sin señal de celular.

---

## ⚠️ Detección "¡Esa no es la ruta!"

- **Margen de tolerancia**: 40 metros de la traza oficial.
- **Filtro anti falsos positivos**: Requiere **3 lecturas seguidas** fuera de ruta para activar la alarma (evita que rebotes de señal en cañones disparen alarmas falsas).
- **Indicador de retorno**: Muestra una **aguja de brújula dinámica** que apunta exactamente al punto más cercano de la ruta con la distancia y el rumbo cardinal (ej. *Vuelve 85 m hacia el Sur*).
- **Alarma sonora**: Sirena de frecuencia pulsante sintetizada en Web Audio API (no requiere archivos de audio externos y suena alto en el casco/parlante).
- **Recuperación**: Requiere 2 lecturas consecutivas dentro de la traza para confirmar **"✅ ¡DE VUELTA EN RUTA!"** y apagar la alarma.

---

## ⌚ Alertas al Reloj Inteligente (Infinix Watch 1 & HK10 Pro Max)

Los relojes como el Infinix Watch 1 y HK10 Pro Max replican las notificaciones del teléfono vía Bluetooth:
- **Spam controlado cada 6 segundos**: La app despacha notificaciones con un ID único incremental (`rally_off_10001`, `rally_off_10002`...) para que el sistema Android no las agrupe silenciosamente y fuerce al reloj a **vibrar repetidamente**.
- **Texto dinámico**: Cada aviso incluye la distancia actual, dirección cardinal y hora exacta para evitar que el reloj descarte el mensaje por ser idéntico.
- **Botón "🔔 Probar reloj"**: Envía 3 avisos de prueba espaciados por 6s para verificar la vibración en tu muñeca sin salir de casa.
- **Parada automática**: Al volver a la ruta, se cancela el spam y se envía un aviso final de confirmación en verde.

---

## ⏱️ Modo Fantasma (Tiempos de Organizadores / Estilo Videojuego)

Compara tu posición y hora en carrera contra los tiempos oficiales por checkpoint:
- **Formato CSV**: Archivo en `ejemplos/tiempos_ejemplo.csv` con columnas `dorsal,piloto,checkpoint,km,hora`.
- **Cálculo de brecha en vivo**:
  - `+02:15 min`: Vas 2 minutos y 15 segundos detrás del rival seleccionado.
  - `-01:10 min`: Vas liderando con 1 minuto y 10 segundos de ventaja.
- **Velocidad promedio requerida**:
  $$v_{requerida} = \frac{\text{Distancia al siguiente CP}}{T_{rival\_en\_CP} - T_{actual}}$$
  Te indica en el HUD: *“Próximo: CP2 en 4.5 km · necesitas 74 km/h (+12 km/h sobre tu ritmo) para cazarlo”*.

---

## 🎮 Simulador GPS Incorporado

¿Quieres probarlo sentado en tu escritorio?
1. Toca **`▶ Simular`** en la barra del simulador: el piloto virtual empezará a recorrer la ruta GPX a 65 km/h.
2. Toca **`↪ Desviarme 85m`**: el vehículo virtual se desviará a una trocha lateral. Tras 3 lecturas verás la pantalla en rojo con la sirena, la flecha de retorno y las notificaciones saltando en el reloj.
3. Toca **`↩ Volver`**: el vehículo regresa a la traza, la alarma se apaga y aparece el cartel verde de regreso.

---

## 📱 Proyecto Android Nativo (`android/`)

En la carpeta `android/` tienes el proyecto nativo completo de Android listo para abrir en **Android Studio**:
- `RallyMapActivity.java`: Pantalla completa con el mapa off-road integrado en WebView con aceleración por hardware y pantalla siempre encendida (`FLAG_KEEP_SCREEN_ON`).
- `RallyService.java`: Servicio en primer plano con `LocationListener` y `WakeLock` que mantiene el GPS y los avisos vivos incluso con la pantalla apagada.
- `RallyNotifier.java`: Canal de notificaciones de máxima prioridad (`IMPORTANCE_HIGH` / `CATEGORY_ALARM`).
- `CoreTest.java`: 22 pruebas unitarias de la lógica matemática pasan al 100%.

---

## 📂 Estructura de Carpetas

```
GPS/
├── app.py                      # Servidor backend Python (API y mapa)
├── iniciar_rally.bat           # Lanzador directo de 1 clic para Windows
├── rutas/                      # Carpeta donde colocas tus archivos .gpx
│   └── rally_prueba.gpx        # GPX de prueba (Especial 48 km en Tungurahua)
├── web/                        # Aplicación web / PWA con mapa Leaflet
│   ├── index.html              # Interfaz Cockpit HUD de carrera
│   ├── app.js                  # Motor geodésico, detector, modo fantasma y reloj
│   ├── style.css               # Estilos de alto contraste para visibilidad con sol
│   ├── manifest.json           # Manifiesto PWA instalable en celular
│   └── sw.js                   # Service Worker para funcionamiento offline
├── ejemplos/
│   └── tiempos_ejemplo.csv     # CSV de tiempos de organizadores (dorsal 12, 7...)
├── android/                    # Proyecto nativo Gradle para Android Studio
│   ├── app/src/main/java/app/rally/
│   │   ├── RallyMapActivity.java
│   │   ├── RallyService.java
│   │   ├── RallyNotifier.java
│   │   └── core/ (Geo, GpxParser, OffRouteDetector, GhostTracker...)
│   └── build.gradle
├── java/                       # Código fuente Java puro
└── test/
    └── CoreTest.java           # Pruebas unitarias de cálculo geodésico
```
