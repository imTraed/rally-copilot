# Objetivos automáticos por posición

1. Reinicia `abrir_gps.bat` para activar `/api/race-results`. Recarga el navegador con Ctrl+F5.
2. Abre Rutas. Se incluye una copia de Baja Tungurahua, con Joshua #56, Cuadrones y corte tras Prime 1. El enlace y el botón Actualizar descargan la publicación nueva; la última copia se guarda en el navegador.
3. Elige tu dorsal, categoría/general y último prime terminado. La clasificación solo compara pilotos con todos los primes de ese corte. Las penalizaciones sin asignación por prime hacen provisional el corte intermedio; al final se usa el total publicado.
4. Carga el GPX y marca inicio/fin (km acumulados en el GPX) de al menos un prime anterior y el siguiente. No se pueden deducir estos límites de los tiempos publicados. Puedes usar la misma geometría para primes que repiten recorrido. Si cargas otro GPX, los límites deben confirmarse de nuevo.
5. Mantén referencia Automático y objetivo Subir un puesto. Activa GPS o simulador y pulsa Iniciar próximo prime al cruzar la salida. En simulación se coloca el vehículo en el inicio asignado; la velocidad se cambia con la barra o +/-.

## Qué significa la pantalla

- P oficial: clasificación según resultados descargados, nunca ubicación física de los rivales.
- P estimada: orden proyectado al terminar el próximo prime, si mantienes tu ritmo observado y los demás cumplen la proyección.
- Objetivo automático: el puesto inmediatamente mejor que tu puesto proyectado. Si proyectas P1, compara contra la mejor proyección rival para defenderlo. Los botones permiten fijar otro puesto.
- El tiempo objetivo para cada puesto es la proyección de ese piloto en el siguiente prime menos tu brecha acumulada y un milisegundo para evitar empatar.
- Buen ritmo / falta recuperar: compara tu llegada proyectada con el objetivo; los km/h son promedios requeridos, no recomendaciones de seguridad.

## Modelo y límites

Se integra una distancia ponderada por cambios de dirección en ventanas de 60 m y pendiente absoluta cuando el GPX contiene elevación. Curvas y pendientes reciben más peso. Los tiempos anteriores de cada piloto calibran milisegundos por unidad ponderada; ese ritmo proyecta su próximo prime. Tu tiempo transcurrido y fracción ponderada recorrida proyectan tu llegada. El ritmo objetivo local usa los próximos 50 m como referencia geométrica.

Es una heurística inicial, no un modelo validado de conducción: no conoce adherencia, firme, obstáculos, clima, tráfico ni cambios de rendimiento. El GPX irregular puede afectar el resultado. No prescribe velocidades seguras. No simula ubicaciones reales de otros competidores. No utiliza tiempos futuros publicados en modo Automático; la opción Referencia publicada los usa explícitamente para análisis retrospectivo. La opción manual sirve cuando faltan tracks anteriores, pero no proyecta todas las posiciones automáticamente.

Las proyecciones se suspenden sin posición reciente o fuera de ruta. Antes de 20 m se espera para estimar el ritmo. Solo nuevos resultados oficiales confirman posiciones. No se ejecutan notificaciones automáticas de resultados ni actualizaciones de la web en segundo plano.

Pruebas: `node test/race.test.cjs` y `node test/web-simulation.test.cjs`.
