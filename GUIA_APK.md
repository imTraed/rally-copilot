# APK de prueba Android

La interfaz, preferencias, importación GPX, puntos guardados y simulador están incluidos en la APK. No requiere abrir_gps.bat ni la PC.

- Autoriza ubicación precisa al tocar Centrar o Seguir ruta.
- Importar ruta abre el selector de archivos Android. El último GPX se guarda en el teléfono.
- Mapas, búsqueda y cálculo de caminos requieren internet; las teselas consultadas se almacenan en caché, que Android puede borrar.
- Exportar puntos o grabaciones abre Guardar archivo de Android.
- La voz utiliza el motor de texto a voz del teléfono.
- Los resultados de ejemplo están incluidos. La actualización desde la web de cronometraje y la descarga masiva de mapas aún no están portadas a Android.
- Al tocar Seguir ruta se inicia un servicio que vigila con la pantalla apagada o usando otra app. Falta validarlo en recorridos reales; algunos fabricantes cierran apps en segundo plano, así que quita el ahorro de batería desde Personalizar > Avisos en el reloj.

## Avisos en el reloj

1. Vincula el reloj con su app habitual (Da Fit, FitPro, Zepp, Mi Fitness, Galaxy Wearable…).
2. En esa app activa las notificaciones de Rally Copilot. Si no aparece, activa "Otras apps".
3. En Rally Copilot toca el botón del reloj y luego Probar en mi reloj. Bloquea la pantalla: deben llegar 3 avisos.

Si la app del reloj solo admite una lista cerrada (WhatsApp, SMS…) sin "Otras apps", ese reloj no podrá mostrar los avisos.

## Wikiloc Premium y rutas compartidas

- Con Premium: en la app de Wikiloc abre la ruta, toca Compartir, elige "Seguir con Rally Copilot" y descarga el GPX con tu cuenta. Se carga solo.
- Si el inicio de sesión con Google no funciona ahí dentro, toca Usar navegador y abre el GPX descargado con Rally Copilot.
- Sin Premium: pide a quien lo tenga que use Mi ruta > Compartir. Abre el archivo recibido con Rally Copilot.

## Compilar

Desde esta carpeta: `.android-tools/gradle-8.2.1/bin/gradle.bat -p android assembleDebug`.
La compilación copia sola la carpeta web al APK: edita siempre en web/, nunca en android/app/src/main/assets/web.
Salida: android/app/build/outputs/apk/debug/app-debug.apk.

## Instalar por USB

Activa Depuración USB y autoriza esta PC. `.android-tools/sdk/platform-tools/adb.exe devices -l` debe mostrar el móvil con estado device.
Instala con `.android-tools/sdk/platform-tools/adb.exe install -r dist/Rally-Copilot-prueba.apk`.
