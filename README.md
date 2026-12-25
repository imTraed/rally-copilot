# Rally Copilot

Open-source off-road GPS copilot for rally raid: off-route detection, ghost mode against rival times, smartwatch alerts, GPX and Wikiloc routes.

[English](#english) | [Español](#español)

<p align="center">
  <img src="screenshots/desktop.png" alt="Rally Copilot on desktop" width="72%">
  <img src="screenshots/mobile.png" alt="Rally Copilot on mobile" width="24%">
</p>

---

## English

Rally Copilot is a navigation system built for off-road racing. You load the official route (GPX or a Wikiloc link) and it guides you along the track. It warns you the moment you leave it and tells you how fast you need to go to beat the rival ahead of you.

It runs as a web app / PWA served by a small Python backend, and there is also a native Android project.

### Features

- **Off-road maps**: satellite, topographic (contour lines), trails and tracks (CyclOSM) and street layers. Tiles you view are cached so the map keeps working without signal.
- **"That's not the route!" detection**: 40 m tolerance from the official track and 3 consecutive readings needed before the alarm fires, so GPS bounces in canyons don't cause false alarms. A compass needle points back to the closest point of the route ("Go back 85 m south"), and a siren is synthesized with the Web Audio API.
- **Alerts on any smartwatch**: works with any watch or band whose app mirrors phone notifications, no expensive brand needed. The Android app keeps watching the route with the screen off or while you use another app. You choose the tolerance (25–150 m), how insistent it is, and a plain-text mode for basic watches. It also warns you if GPS is lost.
- **Wikiloc Premium companion**: share a trail from the Wikiloc app to Rally Copilot, download the GPX with your own Premium account and it loads by itself. Not affiliated with Wikiloc; it does not bypass the subscription.
- **Share a route**: send the loaded GPX to someone else; they open it in Rally Copilot and get the same alerts on their watch.
- **Elevation profile**: climb, descent and progress along the route.
- **Ghost mode**: compares your position and time against official checkpoint times (CSV) and shows the live gap (`+02:15`) and the average speed you need to catch the next rival.
- **Automatic race targets**: imports published race results, projects your position at the end of the next stage and sets the next place up as your target.
- **Normal navigation**: search places, mark points, up to six stops, favorites, GPX import/export and track recording.
- **Built-in simulator**: drive the route virtually, force an 85 m detour and watch the full alarm flow from your desk.
- **Native Android project**: map in a hardware-accelerated WebView, foreground GPS service with WakeLock, high-priority notification channel and Wikiloc route import.

### Tech stack

| Layer | Technology |
|---|---|
| Backend | Python, Flask (tile proxy and cache, race results API) |
| Web / PWA | JavaScript, MapLibre GL, Service Worker, Web Audio API |
| Android | Java, Gradle, WebView, foreground service |
| Tests | Python (unittest), Node test scripts, Java (`CoreTest`) |

### Getting started

```bash
pip install flask
python app.py
```

Open `http://localhost:8055` on your PC, or `http://<your-local-ip>:8055` on your phone (same Wi-Fi). On Windows you can also double-click `iniciar_rally.bat`.

Load a route by copying a `.gpx` file into `rutas/`, dragging it onto the map, or pasting a Wikiloc link into the search bar.

To build the Android app, open the `android/` folder in Android Studio.

### Project structure

```
app.py               Python backend (tiles, cache, race results)
navigation_api.py    Routing and search API
race_results.py      Race results import
web/                 Web app / PWA (map, cockpit HUD, ghost mode)
android/             Native Android project (Gradle)
java/                Pure Java core (geodesy, GPX, off-route, ghost)
rutas/               GPX routes
ejemplos/            Example checkpoint times (CSV)
test/                Tests
```

### Contributing

The goal is to turn this into a complete GPS for off-road riders and drivers, and an add-on for Wikiloc routes. Issues and pull requests are welcome.

### License

Rally Copilot is free software licensed under the [GNU General Public License v3.0](LICENSE). You can use, study, modify and share it, but any distributed version must also be open source under GPL-3.0.

Copyright (C) 2026 Joshua Jácome

---

## Español

Rally Copilot es un sistema de navegación pensado para carreras off-road. Cargas la ruta oficial (GPX o un enlace de Wikiloc) y te guía por la traza. Te avisa en el momento en que te sales y te dice a qué velocidad tienes que ir para superar al rival que va delante.

Funciona como app web / PWA servida por un pequeño backend en Python, y además tiene un proyecto nativo de Android.

### Funciones

- **Mapas off-road**: capas satelital, topográfica (curvas de nivel), trochas y senderos (CyclOSM) y callejero. Las teselas que ves se guardan en caché para que el mapa funcione sin señal.
- **Detección "¡Esa no es la ruta!"**: tolerancia de 40 m respecto a la traza oficial y 3 lecturas seguidas antes de activar la alarma, para que los rebotes del GPS en cañones no den falsas alarmas. Una aguja de brújula apunta al punto más cercano de la ruta ("Vuelve 85 m hacia el Sur") y una sirena se genera con la Web Audio API.
- **Alertas en cualquier reloj**: sirve cualquier reloj o pulsera cuya app muestre las notificaciones del teléfono, sin pagar una marca cara. La app de Android sigue vigilando con la pantalla apagada o mientras usas otra app. Eliges la tolerancia (25–150 m), la insistencia y un modo de texto simple para relojes básicos. También avisa si se pierde el GPS.
- **Complemento de Wikiloc Premium**: comparte una ruta desde la app de Wikiloc a Rally Copilot, descarga el GPX con tu cuenta Premium y se carga solo. No está afiliado a Wikiloc ni salta la suscripción.
- **Compartir ruta**: envía el GPX cargado a otra persona; lo abre en Rally Copilot y recibe los mismos avisos en su reloj.
- **Perfil de altitud**: subida, bajada y avance sobre la ruta.
- **Modo fantasma**: compara tu posición y hora con los tiempos oficiales por checkpoint (CSV) y muestra la brecha en vivo (`+02:15`) y la velocidad promedio que necesitas para alcanzar al siguiente rival.
- **Objetivos automáticos de carrera**: importa los resultados publicados, proyecta tu puesto al final del siguiente prime y te pone como objetivo subir un puesto.
- **Navegación normal**: búsqueda de lugares, marcar puntos, hasta seis paradas, favoritos, importar/exportar GPX y grabar tu recorrido.
- **Simulador incorporado**: recorre la ruta de forma virtual, fuerza un desvío de 85 m y mira todo el flujo de la alarma desde tu escritorio.
- **Proyecto Android nativo**: mapa en WebView con aceleración por hardware, servicio de GPS en primer plano con WakeLock, canal de notificaciones de máxima prioridad e importación de rutas de Wikiloc.

### Tecnologías

| Capa | Tecnología |
|---|---|
| Backend | Python, Flask (proxy y caché de teselas, API de resultados) |
| Web / PWA | JavaScript, MapLibre GL, Service Worker, Web Audio API |
| Android | Java, Gradle, WebView, servicio en primer plano |
| Pruebas | Python (unittest), scripts de Node, Java (`CoreTest`) |

### Cómo empezar

```bash
pip install flask
python app.py
```

Abre `http://localhost:8055` en tu PC, o `http://<tu-ip-local>:8055` en el teléfono (misma red Wi-Fi). En Windows también puedes hacer doble clic en `iniciar_rally.bat`.

Para cargar una ruta copia un `.gpx` en `rutas/`, arrástralo sobre el mapa o pega un enlace de Wikiloc en la barra de búsqueda.

Para compilar la app de Android abre la carpeta `android/` en Android Studio.

### Estructura

```
app.py               Backend en Python (teselas, caché, resultados)
navigation_api.py    API de rutas y búsqueda
race_results.py      Importación de resultados de carrera
web/                 App web / PWA (mapa, HUD, modo fantasma)
android/             Proyecto Android nativo (Gradle)
java/                Núcleo en Java puro (geodesia, GPX, fuera de ruta, fantasma)
rutas/               Rutas GPX
ejemplos/            Tiempos de ejemplo por checkpoint (CSV)
test/                Pruebas
```

### Contribuir

La meta es convertirlo en un GPS completo para pilotos off-road y en un complemento para las rutas de Wikiloc. Se aceptan issues y pull requests.

### Licencia

Rally Copilot es software libre bajo la [Licencia Pública General GNU v3.0](LICENSE). Puedes usarlo, estudiarlo, modificarlo y compartirlo, pero cualquier versión que distribuyas también debe ser de código abierto bajo GPL-3.0.

Copyright (C) 2026 Joshua Jácome
