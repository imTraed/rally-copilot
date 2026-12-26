# APK de prueba Android

La interfaz, preferencias, importación GPX, puntos guardados y simulador están incluidos en la APK. No requiere abrir_gps.bat ni la PC.

- Autoriza ubicación precisa al tocar Centrar o Seguir ruta.
- Importar ruta abre el selector de archivos Android. El último GPX se guarda en el teléfono.
- La búsqueda y el cálculo de caminos requieren internet. Para tener mapa sin señal: Mapa > Guardar mapa de mi ruta (mapa Ligero). Los demás mapas solo guardan lo que ya viste, y Android puede borrarlo.
- Exportar puntos o grabaciones abre Guardar archivo de Android.
- La voz utiliza el motor de texto a voz del teléfono.
- Los resultados de ejemplo están incluidos. La actualización desde la web de cronometraje aún no está portada a Android.
- Al tocar Seguir ruta se inicia un servicio que vigila con la pantalla apagada o usando otra app. Falta validarlo en recorridos reales; algunos fabricantes cierran apps en segundo plano, así que quita el ahorro de batería desde Personalizar > Avisos en el reloj.

## Avisos en el reloj

### Sin instalar la app del reloj

1. Vincula el reloj en Ajustes > Bluetooth del teléfono, con "Llamadas" activado.
2. En Rally Copilot toca Reloj y luego Probar en mi reloj. La app hace una prueba de 40 segundos sobre tu ruta: va por ella, se sale 15 m más de lo que elegiste (suenan la app y el reloj, y el teléfono vibra a golpes) y vuelve (todo se calla). Al final dice si funcionó. Sin ruta cargada, solo suena 30 segundos.

Al salirte de la ruta, el reloj suena como si entrara una llamada. No llama a nadie ni usa la línea. Además de vibrar, suena una sirena en el altavoz del reloj, si tiene. No para hasta que vuelvas a la ruta; con la insistencia "Suave" suena solo con cada aviso. Si la rechazas o contestas en el reloj, calla 30 segundos y vuelve a insistir. No sale si estás en una llamada de verdad. También suena en un casco o un auto conectado como manos libres. Probado en un Infinix Watch 1. Solo sirve con relojes que reciben llamadas por Bluetooth y desde Android 8. Se apaga en "Avisar al reloj como llamada".

### A cuántos metros avisa

Se elige en Reloj > Avisar si me alejo más de. Recomendado: 20 m, que deja usar todo el ancho de una pista de 10 m y avisa unos 2 o 3 segundos después de salirte a 60 km/h (simulado). Con 10 o 15 m puede sonar dentro de la pista. Si el GPS da mala precisión, la app exige más distancia para no equivocarse.

### Con la app del reloj (muestra el texto completo)

1. Vincula el reloj con su app habitual (Da Fit, FitPro, Zepp, Mi Fitness, Galaxy Wearable…).
2. En esa app activa las notificaciones de Rally Copilot. Si no aparece, activa "Otras apps".
3. En Rally Copilot toca el botón del reloj y luego Probar en mi reloj. Durante el desvío deben llegar varios avisos.

Si la app del reloj solo admite una lista cerrada (WhatsApp, SMS…) sin "Otras apps", ese reloj no podrá mostrar los avisos.

## Wikiloc Premium y rutas compartidas

- Con Premium: en la app de Wikiloc abre la ruta, toca Compartir > "Compartir ruta como archivo" > Rally Copilot. Elige "Quedarme en Wikiloc con avisos" (vuelves a Wikiloc y los avisos llegan al teléfono y al reloj) o "Ver en Rally Copilot" (nuestro mapa al frente). La app recuerda tu elección. No hay que iniciar sesión en Rally Copilot.
- Si te pasan un enlace: compártelo o pégalo en Rally Copilot y se abre en tu app de Wikiloc. Sin esa app, se abre en el navegador.
- Sin Premium: pide a quien lo tenga que use Mi ruta > Compartir. Abre el archivo recibido con Rally Copilot.

## Compilar

Desde esta carpeta: `.android-tools/gradle-8.2.1/bin/gradle.bat -p android assembleDebug`.
La compilación copia sola la carpeta web al APK: edita siempre en web/, nunca en android/app/src/main/assets/web.
Salida: android/app/build/outputs/apk/debug/app-debug.apk.

## Instalar por USB

Activa Depuración USB y autoriza esta PC. `.android-tools/sdk/platform-tools/adb.exe devices -l` debe mostrar el móvil con estado device.
Instala con `.android-tools/sdk/platform-tools/adb.exe install -r dist/Rally-Copilot-prueba.apk`.

## Pantalla de carrera

Al seguir una ruta GPX se abre una pantalla con lo justo: tu ruta, los caminos, la próxima curva o control, los km que faltan, la velocidad y el desvío.

- Es negra de 6:00 a 18:00 y blanca el resto. El botón del círculo la cambia.
- "Wikiloc" abre tu app de Wikiloc y "Mapa" muestra el mapa completo durante esa salida; "Carrera" regresa a esta pantalla.
- La pantalla no se apaga. En blanco baja el brillo para no deslumbrar, y también lo baja tras un minuto parado.
- Inicia la grabación en Wikiloc antes de salir: Rally Copilot no puede iniciarla por ti ni saber si está activa.
- En competición, usa la app solo si la organización la autoriza.

## Grabación de respaldo

Al empezar a seguir una ruta, la app pregunta si también quieres grabarla aquí. Si dices que no, solo la sigue y te avisa.

- Es una copia aparte de Wikiloc: cada app se inicia y se termina por separado.
- Sigue grabando con la pantalla apagada o con Wikiloc al frente. Si la app se cierra o el teléfono se apaga, conserva lo grabado y durante 3 horas permite continuarlo.
- Al tocar la notificación o abrir la app en plena ruta vuelves a la pantalla de recorrido.
- Para terminar toca "Terminar" ahí o en la notificación. Verás los kilómetros, el tiempo y por qué parte de la ruta pasaste.
- Los recorridos quedan en "Mi ruta", en "Mis recorridos". "Enviar" comparte el archivo GPX. Se borran si desinstalas la app.
- En una carrera, la organización decide si acepta este respaldo: el registro que pide es el de Wikiloc.

### Las dos grabaciones, paso a paso

1. En Rally Copilot toca "Seguir ruta" y elige "Grabar y seguir".
2. Toca "Abrir Wikiloc". Allí toca "Sigue esta ruta" y después "Iniciar": sin "Iniciar" no graba. Debe verse "GRABANDO" y el tiempo corriendo.
3. Vuelve a Rally Copilot. Las dos siguen grabando.
4. Al llegar, toca "Wikiloc", luego el cuadrado rojo, "Finaliza" y "Guardar ruta". No toques la papelera de al lado: borra la grabación sin preguntar.
5. Vuelve a Rally Copilot y toca "Terminar" y "Terminar y guardar".
