# Despliegue en GitHub Pages y PWA

## Requisitos cubiertos

- **100 % estático:** no requiere backend, proxies ni cabeceras `COOP`/`COEP`.
- **Rutas compatibles:** utiliza `withHashLocation()` en Angular Router para que cualquier recarga directa en GitHub Pages funcione sin errores 404.
- **URL de despliegue:** `https://osmanjimenez.github.io/Ritvena/` (`--base-href=/Ritvena/`).
- **PWA Offline:** `ngsw-config.json` y `@angular/service-worker` precachean el shell de la aplicación y cachean bajo demanda los chunks diferidos de cada herramienta.
- **Política CSP estricta:** `src/index.html` restringe orígenes a `'self'` y `blob:` para medios/workers, sin scripts ni fuentes externas.

## Pipeline CI/CD

El flujo `.github/workflows/deploy-pages.yml` ejecuta en cada push a `main`:

1. `npm ci`
2. `npm run typecheck`
3. `npm run test`
4. `npm run build:pages`
5. Publicación del directorio `dist/ritvena/browser` en GitHub Pages.
