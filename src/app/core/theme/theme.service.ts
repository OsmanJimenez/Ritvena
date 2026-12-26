import { Capacitor, SystemBars, SystemBarsStyle } from '@capacitor/core';
import { Injectable, signal } from '@angular/core';

export type ThemeMode = 'system' | 'light' | 'dark';

const STORAGE_KEY = 'ritvena-theme-mode';

@Injectable({ providedIn: 'root' })
export class ThemeService {
  readonly mode = signal<ThemeMode>(this.loadInitial());

  constructor() {
    this.apply(this.mode());
  }

  cycle(): void {
    const order: ThemeMode[] = ['system', 'light', 'dark'];
    const next = order[(order.indexOf(this.mode()) + 1) % order.length];
    this.setMode(next);
  }

  setMode(mode: ThemeMode): void {
    this.mode.set(mode);
    this.apply(mode);
    try {
      localStorage.setItem(STORAGE_KEY, mode);
    } catch {
      // ignore storage errors in private mode
    }
  }

  private loadInitial(): ThemeMode {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved === 'light' || saved === 'dark' || saved === 'system') {
        return saved;
      }
    } catch {
      // ignore
    }
    return 'system';
  }

  private apply(mode: ThemeMode): void {
    if (typeof document !== 'undefined') {
      document.documentElement.dataset['atrTheme'] = mode;
      if (Capacitor.isNativePlatform()) {
        const style = mode === 'dark' ? SystemBarsStyle.Dark : mode === 'light' ? SystemBarsStyle.Light : SystemBarsStyle.Default;
        void SystemBars.setStyle({style}).catch(()=>undefined);
      }
    }
  }
}
