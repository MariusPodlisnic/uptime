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
      { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
      {
        path: 'dashboard',
        loadComponent: () =>
          import('./features/dashboard/dashboard.component').then((m) => m.DashboardComponent),
      },
      {
        path: 'monitors/:id',
        loadComponent: () =>
          import('./features/monitor-detail/monitor-detail.component').then(
            (m) => m.MonitorDetailComponent
          ),
      },
      {
        path: 'incidents',
        loadComponent: () =>
          import('./features/incidents/incidents.component').then((m) => m.IncidentsComponent),
      },
      {
        path: 'alerts',
        loadComponent: () =>
          import('./features/alerts/alerts.component').then((m) => m.AlertsComponent),
      },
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
  { path: '**', redirectTo: 'dashboard' },
];
