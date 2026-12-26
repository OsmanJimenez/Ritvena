import { Routes } from '@angular/router';

export const routes: Routes = [
  {
    path: '',
    loadComponent: () => import('./features/home/home.component').then((m) => m.HomeComponent),
  },
  {
    path: 'trim',
    loadComponent: () => import('./features/trim/trim.component').then((m) => m.TrimComponent),
  },
  {
    path: 'split',
    loadComponent: () => import('./features/split/split.component').then((m) => m.SplitComponent),
  },
  {
    path: 'music',
    loadComponent: () => import('./features/music/music.component').then((m) => m.MusicComponent),
  },
  {
    path: 'merge',
    loadComponent: () => import('./features/merge/merge.component').then((m) => m.MergeComponent),
  },
  {
    path: 'audio',
    loadComponent: () => import('./features/audio/audio.component').then((m) => m.AudioComponent),
  },
  {
    path: 'resize',
    loadComponent: () =>
      import('./features/resize/resize.component').then((m) => m.ResizeComponent),
  },
  {
    path: 'privacidad',
    loadComponent: () => import('./features/privacy/privacy.component').then(m=>m.PrivacyComponent),
  },
  {
    path: '**',
    redirectTo: '',
  },
];
