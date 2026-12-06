import { Routes } from '@angular/router';
import { authGuard } from './core/guards/auth.guard';
import { customDomainGuard } from './core/guards/custom-domain.guard';
import { AppShellComponent } from './shared/components/app-shell.component';

export const routes: Routes = [
  {
    path: 'login',
    canActivate: [customDomainGuard],
    loadComponent: () => import('./features/auth/login.component').then((m) => m.LoginComponent),
  },
  {
    path: 'status/:slug',
    loadComponent: () =>
      import('./features/public-status/public-status.component').then((m) => m.PublicStatusComponent),
  },
  {
    path: 'custom-status',
    loadComponent: () =>
      import('./features/public-status/public-status.component').then((m) => m.PublicStatusComponent),
  },
  {
    path: '',
    component: AppShellComponent,
    canActivate: [customDomainGuard, authGuard],
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'statistics' },
      { path: 'dashboard', redirectTo: 'statistics', pathMatch: 'full' },
      {
        path: 'statistics',
        loadComponent: () =>
          import('./features/statistics/statistics.component').then((m) => m.StatisticsComponent),
      },
      {
        path: 'monitoring',
        loadComponent: () =>
          import('./features/monitoring/monitoring.component').then((m) => m.MonitoringComponent),
      },
      {
        path: 'alerting',
        loadComponent: () =>
          import('./features/alerting/alerting.component').then((m) => m.AlertingComponent),
      },
      {
        path: 'monitors/:id',
        loadComponent: () =>
          import('./features/monitor-detail/monitor-detail.component').then(
            (m) => m.MonitorDetailComponent
          ),
      },
      { path: 'incidents', redirectTo: 'alerting', pathMatch: 'full' },
      { path: 'alerts', redirectTo: 'alerting', pathMatch: 'full' },
      {
        path: 'chaos',
        loadComponent: () =>
          import('./features/chaos/chaos.component').then((m) => m.ChaosComponent),
      },
      {
        path: 'settings',
        loadComponent: () =>
          import('./features/settings/settings.component').then((m) => m.SettingsComponent),
      },
    ],
  },
  { path: '**', redirectTo: 'statistics' },
];
