import { readFileSync, writeFileSync, existsSync } from 'node:fs';
const path = 'dist/ritvena/browser/index.html';
let html = readFileSync(path, 'utf8');
if (!/<base\s+href=["']\/["']\s*\/?>/i.test(html)) throw Error('El APK requiere base /.');
html = html.replace(/<link\b[^>]*\brel=["']manifest["'][^>]*>/gi,'').replace(/<script\b[^>]*\bsrc=["']pwa-capture\.js["'][^>]*><\/script>/gi,'');
if (existsSync('dist/ritvena/browser/ngsw.json')) throw Error('Service Worker no permitido en el paquete nativo.');
writeFileSync(path,html);
