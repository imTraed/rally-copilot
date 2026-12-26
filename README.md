# Rally Copilot

Open-source off-road GPS copilot for rally raid: off-route detection, ghost mode against rival times, smartwatch alerts, GPX and Wikiloc routes.

**[⬇ Descargar APK para Android / Download the Android APK](https://github.com/imTraed/rally-copilot/releases/latest)**

[English](#english) | [Español](#español)

<p align="center">
  <img src="screenshots/desktop.png" alt="Rally Copilot on desktop" width="72%">
  <img src="screenshots/mobile.png" alt="Rally Copilot on mobile" width="24%">
</p>

<p align="center">
  <img src="screenshots/carrera-dia.png" alt="Race screen, black for daylight / Pantalla de carrera, negra de día" width="24%">
  <img src="screenshots/fuera-de-ruta.png" alt="Off-route alert on the white night screen / Aviso de desvío en la pantalla blanca de noche" width="24%">
  <img src="screenshots/grabar.png" alt="Record or just follow / Grabar o solo seguir" width="24%">
  <img src="screenshots/reloj.png" alt="Watch alert settings / Ajustes de avisos en el reloj" width="24%">
</p>

---

## English

Rally Copilot is a navigation system built for off-road racing. You load the official route (GPX or a Wikiloc link) and it guides you along the track. It warns you the moment you leave it and tells you how fast you need to go to beat the rival ahead of you.

It runs as a web app / PWA served by a small Python backend, and there is also a native Android project.

### Features

- **Maps**: Light (own style on OpenFreeMap data, can be saved along your route for offline use), Technical (OpenTopoMap: contour lines and trails), satellite, or just your route. Light and dark mode follow the phone or can be fixed in Settings.
- **"That's not the route!" detection**: 20 m tolerance by default (10 to 150 m), confirmed over a few readings (one if you keep moving away with good GPS), so weaving across a 10 m wide track or GPS bounces don't set it off. A compass needle points back to the closest point of the route ("Go back 85 m south"), and a siren is synthesized with the Web Audio API.
- **Alerts on cheap smartwatches, without the watch app**: pair the watch over Bluetooth and it rings like an incoming call, with a siren, until you are back on the route. No number is dialled. It needs a watch that takes Bluetooth calls and Android 8+ (tested on an Infinix Watch 1). Watches whose app mirrors phone notifications also get the text. The Android app keeps watching the route with the screen off or while you use another app. You choose the tolerance (10–150 m), how insistent it is, and a plain-text mode for basic watches. It also warns you if GPS is lost. A built-in drill leaves your route and comes back, to check phone and watch.
- **Race screen**: only the route, the next turn and three figures. Black in daylight, white at night, always on.
- **Backup recording**: asks whether to record or just follow. The track is saved as GPX, survives the app being closed, and tells you how much of the route you covered. It can run alongside a Wikiloc recording.
- **Wikiloc Premium companion**: share a trail as a file from the Wikiloc app and Rally Copilot starts the off-route alerts without leaving Wikiloc. It uses the account already open there: no login inside Rally Copilot. Not affiliated with Wikiloc; it does not bypass the subscription.
- **Share a route**: send the loaded GPX to someone else; they open it in Rally Copilot and get the same alerts on their watch.
- **Elevation profile**: climb, descent and progress along the route.
- **Ghost mode**: compares your position and time against official checkpoint times (CSV) and shows the live gap (`+02:15`) and the average speed you need to catch the next rival.
- **Automatic race targets**: imports published race results, projects your position at the end of the next stage and sets the next place up as your target.
- **Routes to any point**: road, then mountain trail and, where nothing is mapped, a separate dotted stretch with bearing guidance.
- **Normal navigation**: tap the map to drop a pin, name it, save it or go to it; search places, up to six stops, GPX import/export and track recording.
- **Built-in simulator**: drive the route virtually, force an 85 m detour and watch the full alarm flow from your desk.
- **Native Android project**: map in a hardware-accelerated WebView, foreground GPS service with WakeLock, high-priority notification channel and Wikiloc route import.

### Tech stack

| Layer | Technology |
|---|---|
| Backend | Python, Flask (tile proxy and cache, race results API) |
| Web / PWA | JavaScript, MapLibre GL, Service Worker, Web Audio API |
| Android | Java, Gradle, WebView, foreground service |
| Tests | Python (unittest), Node test scripts, Java (`CoreTest`) |

### Install on Android

Download the APK from the [latest release](https://github.com/imTraed/rally-copilot/releases/latest), open it on your phone and allow installs from your browser. Android 6 or later. Test build: alerts have been checked with a simulated drill, not yet in a race.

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

- **Mapas**: Ligero (diseño propio sobre datos de OpenFreeMap; se puede guardar a lo largo de tu ruta para usarlo sin internet), Técnico (OpenTopoMap: curvas de nivel y senderos), satélite o solo tu ruta. El modo claro u oscuro sigue al teléfono o se fija en Ajustes.
- **Detección "¡Esa no es la ruta!"**: tolerancia de 20 m por defecto (de 10 a 150 m), confirmada con varias lecturas (una si te alejas cada vez más con buen GPS), para que no suene al moverte en una pista de 10 m de ancho ni con los rebotes del GPS. Una aguja de brújula apunta al punto más cercano de la ruta ("Vuelve 85 m hacia el Sur") y una sirena se genera con la Web Audio API.
- **Avisos en relojes económicos, sin instalar su app**: vincula el reloj por Bluetooth y suena como una llamada, con sirena, hasta que vuelves a la ruta. No llama a nadie. Requiere un reloj que reciba llamadas por Bluetooth y Android 8 o superior (probado en un Infinix Watch 1). Si la app del reloj muestra las notificaciones del teléfono, también llega el texto. La app de Android sigue vigilando con la pantalla apagada o mientras usas otra app. Eliges la tolerancia (10–150 m), la insistencia y un modo de texto simple para relojes básicos. También avisa si se pierde el GPS. Un simulacro se sale de tu ruta y vuelve, para comprobar teléfono y reloj.
- **Pantalla de carrera**: solo la ruta, la próxima curva y tres datos. Negra de día, blanca de noche y siempre encendida.
- **Grabación de respaldo**: pregunta si quieres grabar o solo seguir. El recorrido se guarda en GPX, resiste que se cierre la app y dice qué parte de la ruta hiciste. Puede funcionar a la vez que la grabación de Wikiloc.
- **Complemento de Wikiloc Premium**: comparte una ruta como archivo desde la app de Wikiloc y Rally Copilot activa los avisos sin salir de Wikiloc. Usa la cuenta que ya tienes abierta allí: no se inicia sesión en Rally Copilot. No está afiliado a Wikiloc ni salta la suscripción.
- **Compartir ruta**: envía el GPX cargado a otra persona; lo abre en Rally Copilot y recibe los mismos avisos en su reloj.
- **Perfil de altitud**: subida, bajada y avance sobre la ruta.
- **Modo fantasma**: compara tu posición y hora con los tiempos oficiales por checkpoint (CSV) y muestra la brecha en vivo (`+02:15`) y la velocidad promedio que necesitas para alcanzar al siguiente rival.
- **Objetivos automáticos de carrera**: importa los resultados publicados, proyecta tu puesto al final del siguiente prime y te pone como objetivo subir un puesto.
- **Rutas a cualquier punto**: carretera, después sendero de montaña y, si no hay camino hasta el pin, un tramo punteado aparte con guía por rumbo.
- **Navegación normal**: toca el mapa para poner un pin, ponle nombre, guárdalo o ve hacia él; búsqueda de lugares, hasta seis paradas, importar/exportar GPX y grabar tu recorrido.
- **Simulador incorporado**: recorre la ruta de forma virtual, fuerza un desvío de 85 m y mira todo el flujo de la alarma desde tu escritorio.
- **Proyecto Android nativo**: mapa en WebView con aceleración por hardware, servicio de GPS en primer plano con WakeLock, canal de notificaciones de máxima prioridad e importación de rutas de Wikiloc.

### Tecnologías

| Capa | Tecnología |
|---|---|
| Backend | Python, Flask (proxy y caché de teselas, API de resultados) |
| Web / PWA | JavaScript, MapLibre GL, Service Worker, Web Audio API |
| Android | Java, Gradle, WebView, servicio en primer plano |
| Pruebas | Python (unittest), scripts de Node, Java (`CoreTest`) |

### Instalar en Android

Descarga el APK de la [última versión](https://github.com/imTraed/rally-copilot/releases/latest), ábrelo en el celular y permite instalar apps desde tu navegador. Android 6 o superior. Versión de prueba: los avisos se comprobaron con un simulacro, todavía no en una carrera.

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
