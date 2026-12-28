# Ritvena en Android

El APK empaqueta el editor real Angular/Atralume y sus motores locales. No abre el sitio alojado en una WebView remota, ni requiere una cuenta, ni declara permiso de Internet en el build ordinario/Play. El modo sideload explícito de LiveUpdate, deshabilitado por defecto, admite únicamente transporte HTTPS del manifiesto fijo y bundle web cifrado/firmado del propietario, sin enviar material multimedia ni telemetría. Conserva el build web original de GitHub Pages.

## Compilar y probar

Requisitos: Node 24, npm 11, JDK 21, Android SDK platform android-37.0, build-tools 36.0.0. Capacitor core/android/CLI 9.2.1, App/Share 9.0.3 y Filesystem 9.0.0 (MIT).

```sh
npm ci
npm run typecheck
npm test
npm run android:sync
cd android
./gradlew assembleDebug
```

Windows: `gradlew.bat assembleDebug`. El APK debug queda en `android/app/build/outputs/apk/debug/app-debug.apk`, no se versiona ni se publica. El proyecto Android incluye su wrapper. La CI independiente Android debug APK compila, comprueba identidad y permisos y exige instrumentación real en emulador AOSP; sin KVM la puerta falla. El APK y los fixtures no se suben ni publican en CI; se conservan evidencias de QA sintéticas. La compilación release/AAB se podrá hacer con `./gradlew bundleRelease`, pero la firma y distribución requieren claves del propietario y revisión previa. No hay claves en Git.

La base nativa es `/`; el service worker y la instalación PWA se desactivan únicamente dentro de la aplicación instalada. La web mantiene `npm run build:pages` y `npm run verify:dist`. Navegación Atrás desde las herramientas retorna a Inicio, confirma salida si hay medios de sesión, bloquea salida durante un proceso y minimiza desde raíz. El tema intenta sincronizar los iconos de sistema según claro/oscuro/sistema; safe areas y teclado requieren verificación física adicional.

El usuario elige archivos mediante el selector estándar. Para guardar, los resultados se escriben por fragmentos en caché privada, y el puente Android usa Storage Access Framework (`ACTION_CREATE_DOCUMENT`) y una copia en segundo plano. Cancelar el selector no crea un destino. Compartir emplea el plugin oficial y permite que la app receptora lea el archivo; la caché antigua propia se elimina en inicios posteriores. No solicita almacenamiento amplio ni usa un servidor.

## Pruebas y alcance

- Se ejecutaron typecheck y 28 pruebas unitarias (incluyen saneamiento de nombres de exportación).
- Chromium 158: todas las siete rutas cargaron a 320, 390, 768 y 1440 px, claro y oscuro; sin excepciones JS ni solicitudes HTTP externas en esas navegaciones. Se importó un MP4 sintético creado para la prueba, se navegó Inicio → Cortar → Dividir y se capturaron pantallas reales. Las capturas web están en `marketing/web-screenshots` (PNG) y `marketing/screenshots` (WebP); no son capturas del APK. El icono Play y feature graphic 1024×500 usan la marca existente.
- CI 51995945229 aprobó la instrumentación en Android 15 API 35, con inicio local, Atrás, importación del clip sintético y navegación a Dividir. Su artifact de capturas fue inválido porque Gradle desinstaló el paquete antes de extraerlas; no se presenta como evidencia visual. El pipeline posterior ejecuta la instrumentación directamente y verifica la cabecera y dimensiones de cuatro PNG reales antes de la publicación debug.
- Pendiente comprobar en hardware físico diferentes codecs WebCodecs/MediaCodec, archivos largos, SAF guardar/cancelar, Share, teclado e insets, rendimiento/térmica, gestos predictivos y retención al pasar a segundo plano. WebCodecs depende de Android System WebView y hardware; algunas operaciones de recodificación podrían no estar disponibles. La detección existente consulta codecs y mantiene copia directa cuando es viable. No declarar compatibilidad universal.

La sesión multimedia es temporal; exporta antes de cerrar. LiveUpdate no puede reiniciar durante medios de sesión, exportación/guardado o una operación activa: la sesión debe estar vacía y se confirma reinicio. La prueba de fixture aislada comprueba la app real, rechazo de alteraciones, descarga, activación y rollback. Solo se permiten claves efímeras en PR; una futura APK estable requiere firma persistente del propietario y autorización manual, sin sustituir la prerelease histórica 0.1.0 ni sus enlaces. El almacenamiento de preferencias y el origen Android no sincronizan los datos con la web. Privacidad en la ruta de la app `#/privacidad` y como HTML público `privacy.html`. Sin SDK de anuncios, telemetría ni facturación. El puerto de anuncios permanece desactivado.

## Google Play

La preparación del APK debug no equivale a aprobación comercial. Faltan revisión de experiencia móvil (algunos controles web preexistentes, navegación inferior, flujos de teclado), pruebas físicas, recursos de ficha de la APK real, política definitiva de privacidad y declaración de seguridad de datos, AAB firmado, clasificación por edad y tests de Play Console. No se envía ni firma una publicación sin autorización. Referencias oficiales: [recursos gráficos](https://support.google.com/googleplay/android-developer/answer/9866151), [nivel API](https://support.google.com/googleplay/android-developer/answer/11926878), [preparación de revisión](https://support.google.com/googleplay/android-developer/answer/9859455).
