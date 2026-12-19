# APK de prueba Android

La interfaz, preferencias, importación GPX, puntos guardados y simulador están incluidos en la APK. No requiere abrir_gps.bat ni la PC.

- Autoriza ubicación precisa al tocar Centrar o Seguir ruta.
- Importar ruta abre el selector de archivos Android. El último GPX se guarda en el teléfono.
- Mapas, búsqueda y cálculo de caminos requieren internet; las teselas consultadas se almacenan en caché, que Android puede borrar.
- Exportar puntos o grabaciones abre Guardar archivo de Android.
- La voz utiliza el motor de texto a voz del teléfono.
- Los resultados de ejemplo están incluidos. La actualización desde la web de cronometraje y la descarga masiva de mapas aún no están portadas a Android.
- Esta integración usa el GPS con la pantalla de la app abierta. No se ha validado la continuidad de alertas con la pantalla apagada o la app en segundo plano.

## Compilar

Desde esta carpeta: `.android-tools/gradle-8.2.1/bin/gradle.bat -p android assembleDebug`.
Antes de compilar, copiar los archivos de web a android/app/src/main/assets/web.
Salida: android/app/build/outputs/apk/debug/app-debug.apk.

## Instalar por USB

Activa Depuración USB y autoriza esta PC. `.android-tools/sdk/platform-tools/adb.exe devices -l` debe mostrar el móvil con estado device.
Instala con `.android-tools/sdk/platform-tools/adb.exe install -r dist/Rally-Copilot-prueba.apk`.
