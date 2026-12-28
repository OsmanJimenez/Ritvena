import { OtaService } from './core/native/ota.service';
import { SessionSafetyService } from './core/native/session-safety.service';
import { FileSaverService } from './engines/export/file-saver.service';
import { NativeRuntimeService } from './core/native/native-runtime.service';
import { Component, computed, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AtralumeButton } from '@osmanjimenez/atralume/button';
import { AtralumeIconButton } from '@osmanjimenez/atralume/icon-button';
import { AtralumeIcon } from '@osmanjimenez/atralume/icon';
import { PwaInstallService } from './core/pwa/pwa-install.service';
import { ThemeService } from './core/theme/theme.service';
import { RITVENA_TOOL_CATALOG } from './domain/operations/operation.models';
import { WorkspaceStateService } from './infrastructure/storage/workspace-state.service';
import { PwaInstallComponent } from './shared/components/pwa-install/pwa-install.component';

@Component({
  selector: 'rv-root',
  standalone: true,
  imports: [
    RouterOutlet,
    RouterLink,
    RouterLinkActive,
    AtralumeButton,
    AtralumeIconButton,
    AtralumeIcon,
    PwaInstallComponent,
  ],
  template: `
    <div class="rv-shell">
      <header class="rv-topbar">
        <a routerLink="/" class="rv-brand" aria-label="Ritvena Inicio">
          <img src="favicon.svg" alt="" width="28" height="28" />
          <div class="rv-brand-text">
            <strong>Ritvena</strong>
            <span>Multimedia Studio</span>
          </div>
        </a>

        <nav class="rv-desktop-nav" aria-label="Herramientas principales">
          @for (tool of tools; track tool.id) {
            <a
              [routerLink]="tool.route"
              routerLinkActive="is-active"
              class="rv-nav-pill"
            >
              <atr-icon [name]="tool.icon"></atr-icon>
              <span>{{ tool.shortTitle }}</span>
            </a>
          }
        </nav>

        <div class="rv-topbar-actions">
          @if (!native.native && pwa.updateAvailable()) {
            <button
              atrButton
              appearance="outlined"
              size="small"
              type="button"
              (click)="pwa.applyUpdate()"
            >
              <atr-icon name="refresh"></atr-icon>
              Actualizar
            </button>
          }

          @if (!native.native && pwa.showHeaderInstallButton()) {
            <button
              atrButton
              appearance="outlined"
              size="small"
              type="button"
              (click)="pwa.openInstallDialog()"
            >
              <atr-icon name="download"></atr-icon>
              Instalar
            </button>
          }

          <span class="rv-badge rv-badge--accent rv-hide-mobile" title="Todo se procesa localmente en tu navegador">
            <atr-icon name="shield"></atr-icon>
            100 % Local
          </span>

          @if (videoCount() > 0) {
            <span class="rv-badge" title="Vídeos cargados en la sesión">
              <atr-icon name="film"></atr-icon>
              {{ videoCount() }}
            </span>
          }

          <button
            atrIconButton
            type="button"
            (click)="theme.cycle()"
            [attr.aria-label]="'Cambiar tema: ' + themeLabel()"
            [title]="'Tema: ' + themeLabel()"
          >
            <atr-icon [name]="themeIcon()"></atr-icon>
          </button>
        </div>
      </header>

      @if (safety.notice()) { <div role="status" class="rv-native-notice">{{ safety.notice() }} <button atrButton size="small" (click)="safety.notice.set('')">Cerrar</button></div> }
      @if (videoCount() || audioCount() || safety.unsaved().length) {
        <button atrButton size="small" [disabled]="safety.busy()" data-ota-end (click)="ota.requestEndSession()">Finalizar sesión</button>
      }
      @if (safety.restarting() && !ota.enabled() && ota.message()) { <p role="status">{{ ota.message() }}</p> }
      @if (ota.enabled()) {
        <section aria-label="Actualizaciones en vivo" class="rv-ota">
          <button atrButton size="small" [disabled]="ota.working() || safety.busy()" data-ota-check (click)="ota.check()">Buscar actualización</button>
          @if (ota.offer(); as candidate) {
            <button atrButton size="small" [disabled]="!ota.canRestart()" data-ota-download (click)="ota.download()">Preparar {{ candidate.version }}</button>
          }
          @if (ota.pending()) {
            <button atrButton size="small" [disabled]="!ota.canRestart()" data-ota-activate (click)="ota.restart()">Reiniciar y actualizar</button>
          }
          @if (ota.webVersion(); as version) { <span>Versión web: {{ version }}</span> }
          @if (ota.message()) { <span role="status">{{ ota.message() }}</span> }
        </section>
      }
      @if (ota.endDialog()) {
        <div class="rv-native-overlay"><section class="rv-native-sheet" role="dialog" aria-modal="true" aria-label="Finalizar sesión">
          <h2>Finalizar sesión de edición</h2>
          <p>Se perderán archivos importados, ajustes y resultados que no hayas guardado. Puedes guardar los resultados pendientes antes de descartar la sesión.</p>
          @for (item of safety.unsaved(); track item) {
            <p>{{ item.filename }} <button atrButton size="small" [disabled]="safety.busy()" data-ota-save-pending (click)="savePending(item)">Guardar</button></p>
          }
          <button atrButton appearance="outlined" (click)="ota.endDialog.set(false)">Seguir editando</button>
          <button atrButton [disabled]="safety.busy()" data-ota-confirm-end (click)="ota.confirmEndSession()">Confirmar descartar y finalizar</button>
        </section></div>
      }
      <main class="rv-main">
        <router-outlet />
      </main>

      <footer class="rv-footer">
        <div class="rv-footer-inner">
          <span>
            <a routerLink="/privacidad">Privacidad</a> · © {{ currentYear }} Ritvena · Desarrollado por
            <a href="https://osmanjimenez.dev" target="_blank" rel="noopener noreferrer">
              Osman Jimenez
            </a>
          </span>
        </div>
      </footer>

      <!-- Mobile-specific bottom navigation bar (CA-19) -->
      <nav class="rv-mobile-nav" aria-label="Navegación móvil">
        <a
          routerLink="/"
          [routerLinkActiveOptions]="{ exact: true }"
          routerLinkActive="is-active"
          class="rv-mobile-tab"
        >
          <atr-icon name="home"></atr-icon>
          <span>Inicio</span>
        </a>
        <a routerLink="/trim" routerLinkActive="is-active" class="rv-mobile-tab">
          <atr-icon name="scissors"></atr-icon>
          <span>Cortar</span>
        </a>
        <a routerLink="/split" routerLinkActive="is-active" class="rv-mobile-tab">
          <atr-icon name="split"></atr-icon>
          <span>Dividir</span>
        </a>
        <a routerLink="/music" routerLinkActive="is-active" class="rv-mobile-tab">
          <atr-icon name="music"></atr-icon>
          <span>Música</span>
        </a>
        <a routerLink="/merge" routerLinkActive="is-active" class="rv-mobile-tab">
          <atr-icon name="merge"></atr-icon>
          <span>Unir</span>
        </a>
        <a routerLink="/resize" routerLinkActive="is-active" class="rv-mobile-tab">
          <atr-icon name="aspect"></atr-icon>
          <span>Formato</span>
        </a>
      </nav>
      @if (!native.native) { <rv-pwa-install /> }
      @if (native.message()) {
        <div class="rv-native-notice" role="status">{{ native.message() }} <button atrButton size="small" (click)="native.message.set('')">Cerrar</button></div>
      }
      @if (native.showBackDialog()) {
        <div class="rv-native-overlay">
          <section class="rv-native-sheet" role="dialog" aria-modal="true" aria-labelledby="rv-back-title">
            <h2 id="rv-back-title">¿Volver al inicio?</h2>
            <p>Conservarás los archivos de esta sesión, pero podrías perder los ajustes de esta herramienta.</p>
            <div class="rv-row">
              <button atrButton appearance="outlined" (click)="native.showBackDialog.set(false)">Seguir editando</button>
              <button atrButton appearance="filled" (click)="native.leaveTool()">Volver</button>
            </div>
          </section>
        </div>
      }
    </div>
  `,
  styles: `
    .rv-ota {display:flex;gap:.5rem;flex-wrap:wrap;align-items:center;padding:.5rem 1rem;}
    .rv-native-sheet {max-height:82vh;overflow-y:auto;}
    .rv-native-overlay { position:fixed; inset:0; z-index:100; background:#0008; display:flex; align-items:flex-end; justify-content:center; }
    .rv-native-sheet { padding:1.25rem 1.2rem calc(1.25rem + env(safe-area-inset-bottom,0px)); width:min(100%,480px); color:var(--rv-text); background:var(--rv-bg-elevated); border-radius:20px 20px 0 0; }
    .rv-native-notice { position:fixed; left:12px; right:12px; bottom:calc(75px + env(safe-area-inset-bottom,0px)); z-index:100; border-radius:12px; background:var(--rv-bg-elevated); color:var(--rv-text); padding:12px; box-shadow:0 3px 16px #0003; }
    :host-context(html[data-native="true"][data-keyboard="true"]) .rv-mobile-nav { display:none; }
    :host-context(html[data-native="true"]) .rv-topbar { padding-top:calc(.55rem + env(safe-area-inset-top,0px)); }
    .rv-shell {
      min-height: 100dvh;
      display: flex;
      flex-direction: column;
      background: var(--rv-bg);
    }

    .rv-topbar {
      position: sticky;
      top: 0;
      z-index: 30;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      padding: 0.55rem 1rem;
      background: color-mix(in srgb, var(--rv-bg-elevated) 92%, transparent);
      backdrop-filter: blur(12px);
      border-bottom: 1px solid var(--rv-border);
    }

    .rv-brand {
      display: inline-flex;
      align-items: center;
      gap: 0.6rem;
      text-decoration: none;
      color: var(--rv-text);
      flex-shrink: 0;
    }

    .rv-brand-text {
      display: flex;
      flex-direction: column;
      line-height: 1.1;

      strong {
        font-size: 1rem;
        font-weight: 750;
        letter-spacing: -0.02em;
      }

      span {
        font-size: 0.7rem;
        color: var(--rv-text-muted);
      }
    }

    .rv-desktop-nav {
      display: flex;
      align-items: center;
      gap: 0.25rem;
      overflow-x: auto;
      padding: 0.15rem 0;
    }

    .rv-nav-pill {
      display: inline-flex;
      align-items: center;
      gap: 0.4rem;
      padding: 0.42rem 0.75rem;
      border-radius: 999px;
      text-decoration: none;
      color: var(--rv-text-muted);
      font-size: 0.84rem;
      font-weight: 600;
      white-space: nowrap;
      transition: background 0.15s ease, color 0.15s ease;

      &:hover {
        background: var(--rv-bg-subtle);
        color: var(--rv-text);
      }

      &.is-active {
        background: var(--rv-accent-soft);
        color: var(--rv-accent);
      }
    }

    .rv-topbar-actions {
      display: flex;
      align-items: center;
      gap: 0.45rem;
      flex-shrink: 0;
    }

    .rv-main {
      flex: 1;
      width: 100%;
    }

    .rv-mobile-nav {
      display: none;
    }

    @media (max-width: 767px) {
      .rv-desktop-nav,
      .rv-hide-mobile {
        display: none;
      }

      .rv-mobile-nav {
        position: fixed;
        bottom: 0;
        left: 0;
        right: 0;
        z-index: 40;
        display: grid;
        grid-template-columns: repeat(6, 1fr);
        background: color-mix(in srgb, var(--rv-bg-elevated) 96%, transparent);
        backdrop-filter: blur(14px);
        border-top: 1px solid var(--rv-border);
        padding: 0.3rem 0.2rem calc(0.35rem + env(safe-area-inset-bottom, 0px));
      }

      .rv-mobile-tab {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 0.18rem;
        min-height: 46px;
        text-decoration: none;
        color: var(--rv-text-muted);
        font-size: 0.68rem;
        font-weight: 600;
        border-radius: var(--rv-radius-sm);

        &.is-active {
          color: var(--rv-accent);
          background: var(--rv-accent-soft);
        }
      }
    }

    .rv-footer {
      border-top: 1px solid var(--rv-border);
      background: var(--rv-surface);
      margin-top: auto;
    }

    .rv-footer-inner {
      max-width: 1200px;
      margin: 0 auto;
      padding: 0.85rem 1.25rem;
      display: flex;
      justify-content: center;
      text-align: center;
      font-size: 0.8rem;
      color: var(--rv-text-muted);

      a {
        color: var(--rv-text);
        font-weight: 600;
        text-decoration: none;

        &:hover {
          color: var(--rv-accent);
          text-decoration: underline;
        }
      }
    }

    @media (max-width: 860px) {
      .rv-footer-inner {
        padding-bottom: calc(5.2rem + env(safe-area-inset-bottom, 0px));
      }
    }
  `,
})
export class AppComponent {
  readonly native = inject(NativeRuntimeService);
  readonly safety=inject(SessionSafetyService);
  readonly ota=inject(OtaService);
  private readonly saver=inject(FileSaverService);
  async savePending(item:{blob:Blob;filename:string}):Promise<void>{try{await this.saver.saveBlob(item.blob,item.filename);}catch{/* result retained */}}
  readonly theme = inject(ThemeService);
  readonly pwa = inject(PwaInstallService);
  private readonly workspace = inject(WorkspaceStateService);

  readonly tools = RITVENA_TOOL_CATALOG;
  readonly currentYear = new Date().getFullYear();
  readonly videoCount = computed(() => this.workspace.videoAssets().length);
  readonly audioCount = computed(() => this.workspace.audioAssets().length);

  readonly themeIcon = computed(() => {
    switch (this.theme.mode()) {
      case 'light':
        return 'sun';
      case 'dark':
        return 'moon';
      default:
        return 'monitor';
    }
  });

  readonly themeLabel = computed(() => {
    switch (this.theme.mode()) {
      case 'light':
        return 'Claro';
      case 'dark':
        return 'Oscuro';
      default:
        return 'Sistema';
    }
  });
}
