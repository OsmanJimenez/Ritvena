import { Capacitor } from '@capacitor/core';
import { Component, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { AtralumeButton } from '@osmanjimenez/atralume/button';
import { AtralumeIcon } from '@osmanjimenez/atralume/icon';
import { CapabilitiesService } from '../../core/capabilities/capabilities.service';
import { RITVENA_TOOL_CATALOG } from '../../domain/operations/operation.models';
import { formatFileSize, formatTimecode } from '../../domain/time/timecode';
import { MediabunnyEngine } from '../../engines/video/mediabunny.engine';
import { WorkspaceStateService } from '../../infrastructure/storage/workspace-state.service';
import { MediaDropzoneComponent } from '../../shared/components/media-dropzone.component';

@Component({
  selector: 'rv-home',
  standalone: true,
  imports: [RouterLink, AtralumeButton, AtralumeIcon, MediaDropzoneComponent],
  template: `
    <div class="rv-page rv-stack">
      <section class="rv-hero">
        <div class="rv-hero-copy">
          <span class="rv-badge rv-badge--accent">
            <atr-icon name="shield"></atr-icon>
            Sin cuentas · Sin servidores · Sin marcas de agua
          </span>
          <h1>Simplifica la edición. Automatiza la creación.</h1>
          <p>
            Edita, divide, mezcla música, une vídeos y adapta formatos directamente en tu {{ native ? "dispositivo" : "navegador" }} con procesamiento 100 % local.
          </p>
        </div>

        <rv-media-dropzone
          title="Arrastra o elige uno o varios vídeos"
          subtitle="MP4, MOV, WebM, MKV · Ningún archivo sale de tu dispositivo."
          buttonLabel="Importar archivos"
          [multiple]="true"
          [loading]="loading()"
          [errorMessage]="error()"
          (filesSelected)="onFilesImported($event)"
        />
      </section>

      @if (workspace.videoAssets().length > 0) {
        <section class="rv-card rv-stack">
          <div class="rv-card-title">
            <span>Archivos cargados en esta sesión ({{ workspace.videoAssets().length }})</span>
            <button atrButton appearance="text" size="small" type="button" (click)="workspace.clearAll()">
              <atr-icon name="trash"></atr-icon>
              Limpiar
            </button>
          </div>

          <div class="rv-loaded-strip">
            @for (asset of workspace.videoAssets(); track asset.id) {
              <div
                class="rv-loaded-item"
                [class.is-active]="workspace.activeVideoId() === asset.id"
                (click)="workspace.activeVideoId.set(asset.id)"
              >
                @if (asset.thumbnailUrl) {
                  <img [src]="asset.thumbnailUrl" [alt]="asset.name" class="rv-thumb" />
                } @else {
                  <div class="rv-thumb rv-thumb--placeholder">
                    <atr-icon name="film"></atr-icon>
                  </div>
                }
                <div class="rv-loaded-info">
                  <strong [title]="asset.name">{{ asset.name }}</strong>
                  <span class="rv-mono">
                    {{ formatTime(asset.metadata.duration) }} · {{ formatSize(asset.metadata.sizeBytes) }}
                  </span>
                </div>
              </div>
            }
          </div>
        </section>
      }

      <section class="rv-stack">
        <div class="rv-section-head">
          <h2>Elige una herramienta</h2>
          <span class="rv-section-sub">Flujo directo: Importar → Configurar → Exportar</span>
        </div>

        <div class="rv-tool-grid">
          @for (tool of tools; track tool.id) {
            <a [routerLink]="tool.route" class="rv-tool-card">
              <div class="rv-tool-icon">
                <atr-icon [name]="tool.icon"></atr-icon>
              </div>
              <div class="rv-tool-body">
                <h3>{{ tool.title }}</h3>
                <p>{{ tool.description }}</p>
              </div>
            </a>
          }
        </div>
      </section>

      <footer class="rv-home-footer">
        <div class="rv-row">
          <span class="rv-badge">
            WebCodecs: {{ caps.capabilities().webCodecs ? 'Activo' : 'Solo copia directa' }}
          </span>
          <span class="rv-badge">
            Formatos: {{ caps.capabilities().supportedFormats.join(', ').toUpperCase() }}
          </span>
          <span class="rv-badge">{{ native ? "Aplicación local" : "Offline PWA lista" }}</span>
          @if (native && !caps.capabilities().webCodecs) { <p>Este dispositivo no ofrece codificación WebCodecs. Algunas conversiones pueden no estar disponibles.</p> }
        </div>
      </footer>
    </div>
  `,
  styles: `
    .rv-hero {
      display: grid;
      grid-template-columns: minmax(0, 1.05fr) minmax(0, 1fr);
      gap: 1.5rem;
      align-items: center;
      padding: 1.25rem 0 0.5rem;
    }

    @media (max-width: 860px) {
      .rv-hero {
        grid-template-columns: minmax(0, 1fr);
        padding: 0.4rem 0;
        gap: 1rem;
      }
    }

    .rv-hero-copy {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 0.7rem;

      h1 {
        margin: 0;
        font-size: clamp(1.55rem, 3.6vw, 2.35rem);
        line-height: 1.15;
        font-weight: 800;
        letter-spacing: -0.03em;
      }

      p {
        margin: 0;
        font-size: 0.98rem;
        color: var(--rv-text-muted);
        max-width: 52ch;
      }
    }

    .rv-section-head {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      justify-content: space-between;
      gap: 0.5rem;

      h2 {
        margin: 0;
        font-size: 1.1rem;
        font-weight: 700;
      }
    }

    .rv-section-sub {
      font-size: 0.84rem;
      color: var(--rv-text-muted);
    }

    .rv-tool-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
      gap: 0.9rem;
    }

    @media (max-width: 520px) {
      .rv-tool-grid {
        grid-template-columns: minmax(0, 1fr);
      }
    }

    .rv-tool-card {
      display: flex;
      align-items: flex-start;
      gap: 0.85rem;
      padding: 1.05rem;
      border-radius: var(--rv-radius-lg);
      border: 1px solid var(--rv-border);
      background: var(--rv-bg-elevated);
      text-decoration: none;
      color: inherit;
      box-shadow: var(--rv-shadow-sm);
      transition: border-color 0.16s ease, transform 0.14s ease, box-shadow 0.16s ease;

      &:hover {
        border-color: var(--rv-accent);
        transform: translateY(-2px);
        box-shadow: var(--rv-shadow-md);
      }
    }

    .rv-tool-icon {
      width: 42px;
      height: 42px;
      border-radius: 12px;
      background: var(--rv-accent-soft);
      color: var(--rv-accent);
      display: grid;
      place-items: center;
      flex-shrink: 0;

      atr-icon {
        width: 22px;
        height: 22px;
      }
    }

    .rv-tool-body {
      display: flex;
      flex-direction: column;
      gap: 0.25rem;

      h3 {
        margin: 0;
        font-size: 0.96rem;
        font-weight: 700;
      }

      p {
        margin: 0;
        font-size: 0.84rem;
        color: var(--rv-text-muted);
        line-height: 1.45;
      }
    }

    .rv-loaded-strip {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
      gap: 0.65rem;
    }

    .rv-loaded-item {
      display: flex;
      align-items: center;
      gap: 0.65rem;
      padding: 0.5rem;
      border-radius: var(--rv-radius-md);
      border: 1px solid var(--rv-border);
      background: var(--rv-bg-subtle);
      cursor: pointer;

      &.is-active {
        border-color: var(--rv-accent);
        background: var(--rv-accent-soft);
      }
    }

    .rv-thumb {
      width: 56px;
      height: 40px;
      object-fit: cover;
      border-radius: 6px;
      background: #000;
      flex-shrink: 0;
    }

    .rv-thumb--placeholder {
      display: grid;
      place-items: center;
      color: var(--rv-text-muted);
    }

    .rv-loaded-info {
      min-width: 0;
      display: flex;
      flex-direction: column;

      strong {
        font-size: 0.82rem;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }

      span {
        font-size: 0.74rem;
        color: var(--rv-text-muted);
      }
    }

    .rv-home-footer {
      padding-top: 0.5rem;
      border-top: 1px solid var(--rv-border);
    }
  `,
})
export class HomeComponent {
  readonly native = Capacitor.isNativePlatform();
  readonly workspace = inject(WorkspaceStateService);
  readonly caps = inject(CapabilitiesService);
  private readonly engine = inject(MediabunnyEngine);
  private readonly router = inject(Router);

  readonly tools = RITVENA_TOOL_CATALOG;
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);

  async onFilesImported(files: File[]): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    let importedCount = 0;

    try {
      for (const file of files) {
        const asset = await this.engine.inspectFile(file);
        this.workspace.addAsset(asset);
        importedCount++;
      }
      if (importedCount > 1) {
        void this.router.navigate(['/merge']);
      } else if (importedCount === 1) {
        void this.router.navigate(['/trim']);
      }
    } catch (err) {
      this.error.set(
        err instanceof Error
          ? err.message
          : 'No se pudo leer el archivo multimedia seleccionado.',
      );
    } finally {
      this.loading.set(false);
    }
  }

  formatTime(sec: number): string {
    return formatTimecode(sec, false);
  }

  formatSize(bytes: number): string {
    return formatFileSize(bytes);
  }
}
