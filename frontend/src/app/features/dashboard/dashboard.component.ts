import { Component, OnInit, computed, effect, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Dialog, DialogModule } from '@angular/cdk/dialog';
import { ApiService } from '../../core/services/api.service';
import { SseService } from '../../core/services/sse.service';
import { MonitorPayload, MonitorView, WorkspaceOverview } from '../../core/models/api.models';
import { StatusBadgeComponent } from '../../shared/components/status-badge.component';
import { UptimeBarComponent } from '../../shared/components/uptime-bar.component';
import { MonitorFormDialogComponent } from '../../shared/components/monitor-form-dialog.component';

@Component({
  selector: 'up-dashboard',
  standalone: true,
  imports: [RouterLink, DialogModule, StatusBadgeComponent, UptimeBarComponent],
  template: `
    <div class="mx-auto max-w-7xl space-y-6">
      <!-- Header -->
      <div class="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 class="text-2xl font-bold tracking-tight text-white">Endpoint Monitors</h1>
          <p class="text-sm text-slate-400">
            Real-time multi-region HTTP/TCP probes, SSL countdowns &amp; 90-day uptime telemetry
          </p>
        </div>
        <div class="flex flex-wrap items-center gap-2.5">
          <a
            routerLink="/chaos"
            class="rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2 text-xs font-semibold text-amber-300 transition hover:bg-amber-500/20"
          >
            🧪 Trigger Chaos Demo
          </a>
          <button
            type="button"
            (click)="openCreateDialog()"
            class="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 shadow-lg shadow-emerald-500/20 transition hover:bg-emerald-400"
          >
            + Add Monitor
          </button>
        </div>
      </div>

      <!-- KPI Strip -->
      <div class="grid grid-cols-2 gap-4 lg:grid-cols-5">
        <div class="rounded-2xl border border-slate-800/90 bg-surface-900/90 p-4">
          <div class="text-xs text-slate-400">24h Global Uptime</div>
          <div class="mt-1 font-mono text-2xl font-bold text-emerald-400">
            {{ overview()?.overallUptimePct?.toFixed(2) ?? '100.00' }}%
          </div>
          <div class="mt-1 text-[11px] text-slate-500">
            {{ overview()?.operationalCount ?? 0 }}/{{ overview()?.totalMonitors ?? 0 }} operational
          </div>
        </div>

        <div class="rounded-2xl border border-slate-800/90 bg-surface-900/90 p-4">
          <div class="text-xs text-slate-400">Avg p95 Latency</div>
          <div class="mt-1 font-mono text-2xl font-bold text-cyan-400">
            {{ overview()?.avgP95Ms ?? 0 }}<span class="ml-0.5 text-sm font-normal text-slate-400">ms</span>
          </div>
          <div class="mt-1 text-[11px] text-slate-500">TimescaleDB 24h aggregate</div>
        </div>

        <div class="rounded-2xl border border-slate-800/90 bg-surface-900/90 p-4">
          <div class="text-xs text-slate-400">Active Incidents</div>
          <div
            class="mt-1 font-mono text-2xl font-bold"
            [class]="(overview()?.activeIncidents ?? 0) > 0 ? 'text-rose-400' : 'text-slate-100'"
          >
            {{ overview()?.activeIncidents ?? 0 }}
          </div>
          <div class="mt-1 text-[11px] text-slate-500">
            {{ (overview()?.activeIncidents ?? 0) > 0 ? 'Action required' : 'All clear' }}
          </div>
        </div>

        <div class="rounded-2xl border border-slate-800/90 bg-surface-900/90 p-4">
          <div class="text-xs text-slate-400">Nearest SSL Expiry</div>
          <div
            class="mt-1 font-mono text-2xl font-bold"
            [class]="sslColorClass(overview()?.minSslDaysRemaining ?? null)"
          >
            @if (overview()?.minSslDaysRemaining !== null && overview()?.minSslDaysRemaining !== undefined) {
              {{ overview()!.minSslDaysRemaining }}<span class="ml-0.5 text-sm font-normal text-slate-400">d</span>
            } @else {
              —
            }
          </div>
          <div class="mt-1 text-[11px] text-slate-500">X.509 TLS inspection</div>
        </div>

        <div class="col-span-2 rounded-2xl border border-slate-800/90 bg-surface-900/90 p-4 lg:col-span-1">
          <div class="text-xs text-slate-400">Worker Fleet</div>
          <div class="mt-2 flex flex-wrap gap-1.5">
            @for (node of overview()?.workerFleet ?? []; track node.region) {
              <span
                class="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[10px]"
                [class]="node.online
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                  : 'border-slate-700 bg-slate-800 text-slate-400'"
              >
                <span class="h-1.5 w-1.5 rounded-full" [class]="node.online ? 'bg-emerald-400' : 'bg-slate-500'"></span>
                {{ node.region }}
              </span>
            }
          </div>
        </div>
      </div>

      <!-- Live SSE Probe Stream Strip -->
      @if (sse.liveFeed().length > 0) {
        <div class="flex items-center gap-3 overflow-x-auto rounded-xl border border-slate-800/80 bg-surface-900/60 px-4 py-2.5 text-xs">
          <span class="shrink-0 flex items-center gap-1.5 font-mono text-[11px] font-semibold text-emerald-400">
            <span class="h-2 w-2 rounded-full bg-emerald-400 animate-pulse"></span>
            LIVE PROBES
          </span>
          <div class="flex items-center gap-2">
            @for (ev of sse.liveFeed().slice(0, 6); track ev.time + ev.monitorId + ev.region) {
              <span
                class="shrink-0 inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-mono text-[11px]"
                [class]="!ev.up
                  ? 'border-rose-500/30 bg-rose-500/10 text-rose-300'
                  : ev.degraded
                    ? 'border-amber-500/30 bg-amber-500/10 text-amber-300'
                    : 'border-slate-800 bg-surface-950 text-slate-300'"
              >
                <span class="text-slate-500">{{ ev.region }}</span>
                <span class="font-sans font-medium text-white">{{ ev.monitorName }}</span>
                <span>{{ ev.statusCode || 'TCP' }}</span>
                <span class="text-cyan-300">{{ ev.totalMs }}ms</span>
              </span>
            }
          </div>
        </div>
      }

      <!-- Filter Bar -->
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="flex items-center gap-1.5">
          @for (f of ['ALL', 'OPERATIONAL', 'DEGRADED', 'OUTAGE', 'PAUSED']; track f) {
            <button
              type="button"
              (click)="statusFilter.set(f)"
              class="rounded-lg px-3 py-1.5 text-xs font-medium transition"
              [class]="statusFilter() === f
                ? 'bg-slate-800 text-white'
                : 'text-slate-400 hover:bg-slate-900 hover:text-slate-200'"
            >
              {{ f === 'ALL' ? 'All (' + monitors().length + ')' : f }}
            </button>
          }
        </div>
        <input
          type="search"
          [value]="searchQuery()"
          (input)="searchQuery.set($any($event.target).value)"
          placeholder="Search monitors or URLs..."
          class="w-full rounded-xl border border-slate-800 bg-surface-900 px-3.5 py-1.5 text-xs text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none sm:w-64"
        />
      </div>

      <!-- Monitor Cards -->
      @if (loading()) {
        <div class="rounded-2xl border border-slate-800 bg-surface-900/60 p-12 text-center text-sm text-slate-400">
          Loading multi-region telemetry...
        </div>
      } @else if (filteredMonitors().length === 0) {
        <div class="rounded-2xl border border-dashed border-slate-800 bg-surface-900/40 p-12 text-center space-y-3">
          <div class="text-slate-300 font-medium">No monitors match this filter</div>
          <button
            type="button"
            (click)="openCreateDialog()"
            class="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
          >
            + Register First Monitor
          </button>
        </div>
      } @else {
        <div class="space-y-4">
          @for (m of filteredMonitors(); track m.id) {
            <div class="group rounded-2xl border border-slate-800/90 bg-surface-900/90 p-5 transition hover:border-slate-700">
              <div class="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                <div class="min-w-0 space-y-1.5">
                  <div class="flex flex-wrap items-center gap-2.5">
                    <up-status-badge [status]="m.currentStatus" />
                    <a
                      [routerLink]="['/monitors', m.id]"
                      class="text-base font-semibold text-white transition hover:text-emerald-300"
                    >
                      {{ m.name }}
                    </a>
                    <span class="rounded border border-slate-700 bg-surface-950 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                      {{ m.protocol === 'TCP' ? 'TCP' : m.method }}
                    </span>
                    @if (m.sslDaysRemaining !== null) {
                      <span
                        class="rounded border px-1.5 py-0.5 font-mono text-[10px]"
                        [class]="m.sslDaysRemaining < 14
                          ? 'border-rose-500/40 bg-rose-500/10 text-rose-300'
                          : m.sslDaysRemaining < 30
                            ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                            : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'"
                      >
                        🔒 SSL {{ m.sslDaysRemaining }}d
                      </span>
                    }
                  </div>
                  <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-400">
                    <span class="truncate font-mono text-slate-400">{{ m.url }}</span>
                    <span class="text-slate-600">•</span>
                    <span>Every {{ m.intervalSeconds }}s</span>
                    <span class="text-slate-600">•</span>
                    <span class="font-mono text-[11px] text-slate-400">{{ m.regions.join(', ') }}</span>
                    @if (m.jsonKey) {
                      <span class="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-cyan-300">
                        JSON {{ m.jsonKey }}={{ m.jsonExpectedValue || '*' }}
                      </span>
                    }
                  </div>
                </div>

                <!-- Right metrics + actions -->
                <div class="flex flex-wrap items-center gap-4">
                  <div class="flex items-center gap-4 font-mono text-xs">
                    <div class="text-right">
                      <div class="text-[10px] uppercase text-slate-500">Last</div>
                      <div class="font-semibold text-white">{{ m.lastLatencyMs ?? '—' }}ms</div>
                    </div>
                    <div class="text-right">
                      <div class="text-[10px] uppercase text-slate-500">p95</div>
                      <div class="font-semibold text-cyan-300">{{ m.p95Ms }}ms</div>
                    </div>
                    <div class="text-right">
                      <div class="text-[10px] uppercase text-slate-500">90d</div>
                      <div class="font-semibold text-emerald-400">{{ m.uptime90dPct.toFixed(2) }}%</div>
                    </div>
                  </div>

                  <div class="flex items-center gap-1.5">
                    <button
                      type="button"
                      (click)="triggerNow(m)"
                      title="Run immediate probe across all regions"
                      class="rounded-lg border border-slate-700 bg-surface-950 px-2.5 py-1.5 text-[11px] font-medium text-slate-200 transition hover:border-emerald-500/50 hover:text-emerald-300"
                    >
                      ▶ Check
                    </button>
                    <button
                      type="button"
                      (click)="togglePause(m)"
                      class="rounded-lg border border-slate-700 bg-surface-950 px-2.5 py-1.5 text-[11px] font-medium text-slate-300 transition hover:bg-slate-800"
                    >
                      {{ m.paused ? 'Resume' : 'Pause' }}
                    </button>
                    <a
                      [routerLink]="['/monitors', m.id]"
                      class="rounded-lg border border-slate-700 bg-surface-950 px-2.5 py-1.5 text-[11px] font-medium text-cyan-300 transition hover:border-cyan-500/50"
                    >
                      Metrics →
                    </a>
                    <button
                      type="button"
                      (click)="deleteMonitor(m)"
                      title="Delete monitor"
                      class="rounded-lg border border-slate-800 px-2 py-1.5 text-[11px] text-slate-500 transition hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-300"
                    >
                      ✕
                    </button>
                  </div>
                </div>
              </div>

              <!-- 90-day Uptime Bar -->
              <div class="mt-4 pt-3 border-t border-slate-800/70">
                <up-uptime-bar
                  [bars]="m.dailyBars"
                  [uptimePct]="m.uptime90dPct"
                  [height]="26"
                />
              </div>
            </div>
          }
        </div>
      }
    </div>
  `,
})
export class DashboardComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly dialog = inject(Dialog);
  readonly sse = inject(SseService);

  readonly loading = signal(true);
  readonly overview = signal<WorkspaceOverview | null>(null);
  readonly monitors = signal<MonitorView[]>([]);
  readonly statusFilter = signal<string>('ALL');
  readonly searchQuery = signal<string>('');

  readonly filteredMonitors = computed(() => {
    const filter = this.statusFilter();
    const q = this.searchQuery().trim().toLowerCase();
    return this.monitors().filter((m) => {
      if (filter !== 'ALL' && m.currentStatus !== filter) return false;
      if (q && !m.name.toLowerCase().includes(q) && !m.url.toLowerCase().includes(q)) return false;
      return true;
    });
  });

  constructor() {
    // Live-patch monitor cards whenever a real-time SSE probe arrives
    effect(() => {
      const ev = this.sse.latestProbe();
      if (!ev) return;
      this.monitors.update((list) =>
        list.map((m) =>
          m.id === ev.monitorId
            ? {
                ...m,
                currentStatus: ev.monitorStatus,
                lastLatencyMs: ev.totalMs,
                lastCheckedAt: ev.time,
                consecutiveFailures: ev.consecutiveFailures,
                sslDaysRemaining: ev.sslDaysRemaining > -9000 ? ev.sslDaysRemaining : m.sslDaysRemaining,
              }
            : m
        )
      );
    });

    // Refresh overview counts whenever an incident state changes
    effect(() => {
      const inc = this.sse.latestIncident();
      if (!inc) return;
      this.loadOverview();
    });
  }

  ngOnInit(): void {
    this.loadAll();
  }

  loadAll(): void {
    this.loading.set(true);
    this.loadOverview();
    this.api.listMonitors().subscribe({
      next: (list) => {
        this.monitors.set(list);
        this.loading.set(false);
      },
      error: () => this.loading.set(false),
    });
  }

  loadOverview(): void {
    this.api.getOverview().subscribe({
      next: (ov) => this.overview.set(ov),
    });
  }

  openCreateDialog(): void {
    const ref = this.dialog.open<MonitorPayload | null>(MonitorFormDialogComponent);
    ref.closed.subscribe((payload) => {
      if (!payload) return;
      this.api.createMonitor(payload).subscribe({
        next: (created) => {
          this.monitors.update((list) => [...list, created]);
          this.loadOverview();
        },
      });
    });
  }

  triggerNow(m: MonitorView): void {
    this.api.triggerMonitorNow(m.id).subscribe();
  }

  togglePause(m: MonitorView): void {
    this.api.togglePauseMonitor(m.id).subscribe({
      next: (updated) => {
        this.monitors.update((list) => list.map((item) => (item.id === updated.id ? updated : item)));
        this.loadOverview();
      },
    });
  }

  deleteMonitor(m: MonitorView): void {
    if (!confirm(`Delete monitor "${m.name}" and its check history?`)) return;
    this.api.deleteMonitor(m.id).subscribe({
      next: () => {
        this.monitors.update((list) => list.filter((item) => item.id !== m.id));
        this.loadOverview();
      },
    });
  }

  sslColorClass(days: number | null): string {
    if (days === null) return 'text-slate-400';
    if (days < 14) return 'text-rose-400';
    if (days < 30) return 'text-amber-400';
    return 'text-emerald-400';
  }
}
