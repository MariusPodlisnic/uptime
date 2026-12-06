import { Component, OnDestroy, OnInit, effect, inject } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { SseService } from '../../core/services/sse.service';
import { ToastService } from '../../core/services/toast.service';
import { ToastContainerComponent } from './toast-container.component';

@Component({
  selector: 'up-app-shell',
  standalone: true,
  imports: [RouterOutlet, RouterLink, RouterLinkActive, ToastContainerComponent],
  template: `
    <div class="flex min-h-screen flex-col bg-surface-950 text-slate-100">
      <!-- Clean Top Navigation Bar -->
      <header class="sticky top-0 z-30 border-b border-slate-800/80 bg-surface-900/90 backdrop-blur-md">
        <div class="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <!-- Brand -->
          <a routerLink="/statistics" class="flex items-center gap-2.5 shrink-0">
            <div class="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-400 to-cyan-500 text-xs font-extrabold text-slate-950 shadow-md shadow-emerald-500/20">
              UP
            </div>
            <div class="leading-tight">
              <div class="text-sm font-bold tracking-tight text-white">UptimePulse</div>
              <div class="hidden font-mono text-[10px] text-slate-400 sm:block">
                {{ auth.workspace()?.name || 'Workspace' }}
              </div>
            </div>
          </a>

          <!-- Primary 3-Section Navigation -->
          <nav class="flex items-center gap-1 rounded-xl border border-slate-800/90 bg-surface-950/90 p-1">
            <a
              routerLink="/statistics"
              routerLinkActive="bg-slate-800 text-white shadow-sm"
              class="rounded-lg px-3.5 py-1.5 text-xs font-semibold text-slate-400 transition hover:text-white sm:px-4 sm:text-sm"
            >
              Statistics
            </a>
            <a
              routerLink="/monitoring"
              routerLinkActive="bg-slate-800 text-white shadow-sm"
              class="rounded-lg px-3.5 py-1.5 text-xs font-semibold text-slate-400 transition hover:text-white sm:px-4 sm:text-sm"
            >
              Monitoring
            </a>
            <a
              routerLink="/alerting"
              routerLinkActive="bg-slate-800 text-white shadow-sm"
              class="rounded-lg px-3.5 py-1.5 text-xs font-semibold text-slate-400 transition hover:text-white sm:px-4 sm:text-sm"
            >
              Alerting
            </a>
          </nav>

          <!-- Subtle Right Utilities -->
          <div class="flex items-center gap-2 shrink-0">
            <span
              class="hidden items-center gap-1.5 rounded-full border border-slate-800 bg-surface-950 px-2.5 py-1 font-mono text-[10px] md:inline-flex"
              [title]="sse.connected() ? 'Real-time SSE stream connected' : 'Connecting to SSE stream'"
            >
              <span
                class="h-1.5 w-1.5 rounded-full"
                [class]="sse.connected() ? 'bg-emerald-400' : 'bg-amber-400'"
              ></span>
              <span [class]="sse.connected() ? 'text-emerald-300' : 'text-amber-300'">
                {{ sse.connected() ? 'Live' : '...' }}
              </span>
            </span>

            <a
              [routerLink]="['/status', auth.workspace()?.slug || 'acme-corp']"
              target="_blank"
              class="hidden rounded-lg border border-slate-800 bg-surface-950 px-2.5 py-1.5 text-xs font-medium text-cyan-300 transition hover:border-cyan-500/40 sm:inline-flex"
            >
              Status Page ↗
            </a>

            <a
              routerLink="/settings"
              routerLinkActive="border-emerald-500/40 text-emerald-300"
              title="Workspace Settings & API Keys"
              class="rounded-lg border border-slate-800 bg-surface-950 px-2.5 py-1.5 text-xs text-slate-300 transition hover:border-slate-700 hover:text-white"
            >
              ⚙
            </a>

            <button
              type="button"
              (click)="logout()"
              class="rounded-lg border border-slate-800 px-2.5 py-1.5 text-xs text-slate-400 transition hover:bg-slate-800 hover:text-white"
            >
              Sign out
            </button>
          </div>
        </div>
      </header>

      <!-- Main Content -->
      <main class="flex-1 px-4 py-7 sm:px-6">
        <router-outlet />
      </main>

      <up-toast-container />
    </div>
  `,
})
export class AppShellComponent implements OnInit, OnDestroy {
  readonly auth = inject(AuthService);
  readonly sse = inject(SseService);
  private readonly toasts = inject(ToastService);
  private readonly router = inject(Router);

  constructor() {
    effect(() => {
      const inc = this.sse.latestIncident();
      if (!inc) return;
      if (inc.type === 'incident.opened') {
        this.toasts.show(
          {
            tone: 'danger',
            title: `Outage Detected · ${inc.monitorName}`,
            message: inc.rootCauseSummary || inc.title,
            link: '/alerting',
            linkLabel: 'View in Alerting →',
          },
          9000
        );
      } else if (inc.type === 'incident.resolved') {
        this.toasts.show(
          {
            tone: 'success',
            title: `Incident Resolved · ${inc.monitorName}`,
            message: 'Service probes recovered across active worker regions.',
            link: '/alerting',
            linkLabel: 'View Timeline →',
          },
          7000
        );
      } else if (inc.type === 'incident.updated') {
        this.toasts.show(
          {
            tone: 'warning',
            title: `Incident ${inc.status} · ${inc.monitorName}`,
            message: inc.title,
            link: '/alerting',
            linkLabel: 'Open Alerting →',
          },
          5000
        );
      }
    });

    effect(() => {
      const wh = this.sse.latestChaosWebhook();
      if (!wh || this.router.url.startsWith('/chaos')) return;
      this.toasts.show(
        {
          tone: 'info',
          title: `Alert Webhook Delivered (${wh.eventType})`,
          message: wh.signatureValid
            ? 'HMAC-SHA256 signature verified.'
            : 'Webhook received with unverified signature.',
          link: '/alerting',
          linkLabel: 'View Alerting →',
        },
        6000
      );
    });
  }

  ngOnInit(): void {
    this.sse.connectWorkspace();
  }

  ngOnDestroy(): void {
    this.sse.disconnect();
  }

  logout(): void {
    this.sse.disconnect();
    this.auth.logout();
  }
}
