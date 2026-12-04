import { Component, ElementRef, ViewChild, input, output, signal } from '@angular/core';
import { AtralumeButton } from '@osmanjimenez/atralume/button';
import { AtralumeIcon } from '@osmanjimenez/atralume/icon';

@Component({
  selector: 'rv-media-dropzone',
  standalone: true,
  imports: [AtralumeButton, AtralumeIcon],
  template: `
    <div
      class="rv-dropzone"
      [class.is-dragging]="isDragging()"
      [class.is-compact]="compact()"
      (dragover)="onDragOver($event)"
      (dragleave)="isDragging.set(false)"
      (drop)="onDrop($event)"
      (click)="openPicker()"
      role="button"
      tabindex="0"
      (keydown.enter)="openPicker()"
      (keydown.space)="$event.preventDefault(); openPicker()"
      [attr.aria-label]="title()"
    >
      <input
        #fileInput
        type="file"
        class="rv-sr-only"
        [attr.accept]="accept()"
        [attr.multiple]="multiple() ? '' : null"
        (change)="onFileSelected($event)"
      />

      <div class="rv-dropzone-icon">
        <atr-icon [name]="icon()"></atr-icon>
      </div>

      <div class="rv-dropzone-copy">
        <strong>{{ title() }}</strong>
        <span>{{ subtitle() }}</span>
      </div>

      <button
        atrButton
        appearance="filled"
        type="button"
        [disabled]="loading()"
        (click)="$event.stopPropagation(); openPicker()"
      >
        <atr-icon name="upload"></atr-icon>
        {{ loading() ? 'Analizando archivo…' : buttonLabel() }}
      </button>
    </div>

    @if (errorMessage()) {
      <div class="rv-alert rv-alert--danger" role="alert" style="margin-top: 0.65rem;">
        {{ errorMessage() }}
      </div>
    }
  `,
  styles: `
    .rv-dropzone {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      text-align: center;
      gap: 0.75rem;
      padding: 2rem 1.25rem;
      border-radius: var(--rv-radius-lg);
      border: 2px dashed var(--rv-border-strong);
      background: var(--rv-bg-elevated);
      cursor: pointer;
      transition: border-color 0.16s ease, background 0.16s ease, transform 0.12s ease;

      &:hover,
      &.is-dragging {
        border-color: var(--rv-accent);
        background: var(--rv-accent-soft);
      }

      &.is-compact {
        flex-direction: row;
        flex-wrap: wrap;
        justify-content: space-between;
        text-align: left;
        padding: 0.9rem 1rem;
      }
    }

    .rv-dropzone-icon {
      width: 48px;
      height: 48px;
      border-radius: 14px;
      display: grid;
      place-items: center;
      background: var(--rv-accent-soft);
      color: var(--rv-accent);
      flex-shrink: 0;

      atr-icon {
        width: 24px;
        height: 24px;
      }
    }

    .rv-dropzone-copy {
      display: flex;
      flex-direction: column;
      gap: 0.2rem;
      flex: 1;
      min-width: 180px;

      strong {
        font-size: 0.98rem;
        color: var(--rv-text);
      }

      span {
        font-size: 0.84rem;
        color: var(--rv-text-muted);
      }
    }
  `,
})
export class MediaDropzoneComponent {
  readonly title = input('Importa tu vídeo desde el dispositivo');
  readonly subtitle = input('MP4, MOV, WebM, MKV · Procesamiento 100 % local, sin subir nada.');
  readonly buttonLabel = input('Seleccionar archivo');
  readonly accept = input('video/*,.mp4,.mov,.webm,.mkv');
  readonly icon = input('upload');
  readonly multiple = input(false);
  readonly compact = input(false);
  readonly loading = input(false);
  readonly errorMessage = input<string | null>(null);

  readonly filesSelected = output<File[]>();

  @ViewChild('fileInput') private fileInput?: ElementRef<HTMLInputElement>;
  readonly isDragging = signal(false);

  openPicker(): void {
    if (this.loading()) {
      return;
    }
    this.fileInput?.nativeElement.click();
  }

  onDragOver(event: DragEvent): void {
    event.preventDefault();
    this.isDragging.set(true);
  }

  onDrop(event: DragEvent): void {
    event.preventDefault();
    this.isDragging.set(false);
    const files = Array.from(event.dataTransfer?.files ?? []);
    if (files.length > 0) {
      this.filesSelected.emit(this.multiple() ? files : [files[0]]);
    }
  }

  onFileSelected(event: Event): void {
    const inputEl = event.target as HTMLInputElement;
    const files = Array.from(inputEl.files ?? []);
    if (files.length > 0) {
      this.filesSelected.emit(this.multiple() ? files : [files[0]]);
    }
    inputEl.value = '';
  }
}
