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
    <div class="flex min-h-screen bg-surface-950 text-slate-100">
      <!-- Sidebar -->
      <aside class="hidden w-64 shrink-0 flex-col border-r border-slate-800/80 bg-surface-900/90 lg:flex">
        <div class="flex items-center gap-3 border-b border-slate-800/80 px-5 py-4">
          <div class="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-400 to-cyan-500 font-bold text-slate-950 shadow-lg shadow-emerald-500/20">
            UP
          </div>
          <div class="min-w-0">
            <div class="text-sm font-bold tracking-tight text-white">UptimePulse</div>
            <div class="truncate font-mono text-[11px] text-slate-400">
              {{ auth.workspace()?.name || 'Workspace' }}
            </div>
          </div>
        </div>

        <nav class="flex-1 space-y-1 p-3">
          <a
            routerLink="/dashboard"
            routerLinkActive="bg-emerald-500/12 text-emerald-300 border-emerald-500/30"
            class="flex items-center gap-3 rounded-xl border border-transparent px-3.5 py-2.5 text-sm font-medium text-slate-300 transition hover:bg-slate-800/70 hover:text-white"
          >
            <span class="text-base">◉</span>
            <span>Monitors</span>
          </a>

          <a
            routerLink="/incidents"
            routerLinkActive="bg-emerald-500/12 text-emerald-300 border-emerald-500/30"
            class="flex items-center gap-3 rounded-xl border border-transparent px-3.5 py-2.5 text-sm font-medium text-slate-300 transition hover:bg-slate-800/70 hover:text-white"
          >
            <span class="text-base">⚡</span>
            <span>Incidents</span>
          </a>

          <a
            routerLink="/alerts"
            routerLinkActive="bg-emerald-500/12 text-emerald-300 border-emerald-500/30"
            class="flex items-center gap-3 rounded-xl border border-transparent px-3.5 py-2.5 text-sm font-medium text-slate-300 transition hover:bg-slate-800/70 hover:text-white"
          >
            <span class="text-base">🔔</span>
            <span>Alert Channels</span>
          </a>

          <a
            routerLink="/chaos"
            routerLinkActive="bg-amber-500/15 text-amber-300 border-amber-500/30"
            class="flex items-center justify-between rounded-xl border border-transparent px-3.5 py-2.5 text-sm font-medium text-slate-300 transition hover:bg-slate-800/70 hover:text-white"
          >
            <span class="flex items-center gap-3">
              <span class="text-base">🧪</span>
              <span>Chaos Demo Lab</span>
            </span>
            <span class="rounded bg-amber-500/20 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-300">LIVE</span>
          </a>

          <a
            routerLink="/settings"
            routerLinkActive="bg-emerald-500/12 text-emerald-300 border-emerald-500/30"
            class="flex items-center gap-3 rounded-xl border border-transparent px-3.5 py-2.5 text-sm font-medium text-slate-300 transition hover:bg-slate-800/70 hover:text-white"
          >
            <span class="text-base">⚙</span>
            <span>Workspace & Keys</span>
          </a>

          <div class="pt-4 mt-4 border-t border-slate-800/80">
            <div class="px-3 pb-2 text-[10px] font-semibold uppercase tracking-widest text-slate-500">
              Public Status Page
            </div>
            <a
              [routerLink]="['/status', auth.workspace()?.slug || 'acme-corp']"
              target="_blank"
              class="flex items-center justify-between rounded-xl border border-slate-800 bg-surface-950/70 px-3.5 py-2.5 text-xs font-medium text-cyan-300 transition hover:border-cyan-500/40 hover:bg-cyan-500/10"
            >
              <span class="truncate font-mono">/status/{{ auth.workspace()?.slug || 'acme-corp' }}</span>
              <span>↗</span>
            </a>
          </div>
        </nav>

        <!-- Bottom SSE + User -->
        <div class="border-t border-slate-800/80 p-4 space-y-3">
          <div class="flex items-center justify-between rounded-lg border border-slate-800 bg-surface-950 px-3 py-2 text-xs">
            <span class="flex items-center gap-2 text-slate-300">
              <span
                class="h-2 w-2 rounded-full"
                [class]="sse.connected() ? 'bg-emerald-400 shadow-sm shadow-emerald-400' : 'bg-amber-400'"
              ></span>
              SSE Stream
            </span>
            <span class="font-mono text-[11px]" [class]="sse.connected() ? 'text-emerald-400' : 'text-amber-400'">
              {{ sse.connected() ? 'LIVE' : 'CONNECTING' }}
            </span>
          </div>

          <div class="flex items-center justify-between gap-2">
            <div class="min-w-0">
              <div class="truncate text-xs font-medium text-slate-200">{{ auth.user()?.fullName }}</div>
              <div class="truncate text-[11px] text-slate-500">{{ auth.user()?.email }}</div>
            </div>
            <button
              type="button"
              (click)="logout()"
              class="rounded-lg border border-slate-700/80 px-2.5 py-1 text-[11px] font-medium text-slate-300 hover:bg-slate-800 hover:text-white"
            >
              Sign out
            </button>
          </div>
        </div>
      </aside>

      <!-- Main Area -->
      <div class="flex min-w-0 flex-1 flex-col">
        <!-- Mobile top bar -->
        <header class="flex items-center justify-between border-b border-slate-800/80 bg-surface-900 px-4 py-3 lg:hidden">
          <div class="flex items-center gap-2">
            <span class="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-400 text-xs font-bold text-slate-950">UP</span>
            <span class="text-sm font-bold">UptimePulse</span>
          </div>
          <div class="flex items-center gap-2 text-xs">
            <a routerLink="/dashboard" class="rounded px-2 py-1 hover:bg-slate-800">Monitors</a>
            <a routerLink="/incidents" class="rounded px-2 py-1 hover:bg-slate-800">Incidents</a>
            <a routerLink="/chaos" class="rounded px-2 py-1 text-amber-300 hover:bg-slate-800">Chaos</a>
            <a [routerLink]="['/status', auth.workspace()?.slug || 'acme-corp']" class="rounded px-2 py-1 text-cyan-300">Status ↗</a>
          </div>
        </header>

        <main class="flex-1 overflow-y-auto px-4 py-6 sm:px-6 lg:px-8">
          <router-outlet />
        </main>
      </div>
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
        this.toasts.show({
          tone: 'danger',
          title: `Outage Detected · ${inc.monitorName}`,
          message: inc.rootCauseSummary || inc.title,
          link: '/incidents',
          linkLabel: 'Inspect Incident →',
        }, 9000);
      } else if (inc.type === 'incident.resolved') {
        this.toasts.show({
          tone: 'success',
          title: `Incident Resolved · ${inc.monitorName}`,
          message: 'Service probes recovered across active worker regions.',
          link: '/incidents',
          linkLabel: 'View Timeline →',
        }, 7000);
      } else if (inc.type === 'incident.updated') {
        this.toasts.show({
          tone: 'warning',
          title: `Incident ${inc.status} · ${inc.monitorName}`,
          message: inc.title,
          link: '/incidents',
          linkLabel: 'Open Incidents →',
        }, 5000);
      }
    });

    effect(() => {
      const wh = this.sse.latestChaosWebhook();
      if (!wh || this.router.url.startsWith('/chaos')) return;
      this.toasts.show({
        tone: 'info',
        title: `Signed Webhook Delivered (${wh.eventType})`,
        message: wh.signatureValid
          ? 'HMAC-SHA256 signature verified at demo webhook sink.'
          : 'Webhook received with unverified signature.',
        link: '/chaos',
        linkLabel: 'Inspect Webhook Sink →',
      }, 6000);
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
