import { Component, OnInit, computed, effect, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ApiService } from '../../core/services/api.service';
import { SseService } from '../../core/services/sse.service';
import { MonitorMetricsView, MonitorView, WorkspaceOverview } from '../../core/models/api.models';
import { StatusBadgeComponent } from '../../shared/components/status-badge.component';
import { UptimeBarComponent } from '../../shared/components/uptime-bar.component';
import { LatencyChartComponent } from '../../shared/components/latency-chart.component';

@Component({
  selector: 'up-statistics',
  standalone: true,
  imports: [RouterLink, StatusBadgeComponent, UptimeBarComponent, LatencyChartComponent],
  template: `
    <div class="mx-auto max-w-6xl space-y-6">
      <!-- Page Title & Overall Health -->
      <div class="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 class="text-2xl font-bold tracking-tight text-white">Statistics</h1>
          <p class="mt-0.5 text-sm text-slate-400">
            System availability, response latency percentiles, and regional probe health
          </p>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          @for (node of overview()?.workerFleet ?? []; track node.region) {
            <span
              class="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-[11px]"
              [class]="node.online
                ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-300'
                : 'border-slate-800 bg-surface-900 text-slate-500'"
            >
              <span class="h-1.5 w-1.5 rounded-full" [class]="node.online ? 'bg-emerald-400' : 'bg-slate-600'"></span>
              {{ node.region }}
            </span>
          }
        </div>
      </div>

      <!-- 4 Clean KPI Cards -->
      <div class="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div class="rounded-2xl border border-slate-800 bg-surface-900/90 p-5">
          <div class="text-xs font-medium text-slate-400">24h Uptime</div>
          <div class="mt-2 font-mono text-3xl font-bold text-emerald-400">
            {{ overview()?.overallUptimePct?.toFixed(2) ?? '100.00' }}%
          </div>
          <div class="mt-1 text-xs text-slate-500">Across all active monitors</div>
        </div>

        <div class="rounded-2xl border border-slate-800 bg-surface-900/90 p-5">
          <div class="text-xs font-medium text-slate-400">Avg p95 Latency</div>
          <div class="mt-2 font-mono text-3xl font-bold text-cyan-400">
            {{ overview()?.avgP95Ms ?? 0 }}<span class="ml-1 text-base font-normal text-slate-400">ms</span>
          </div>
          <div class="mt-1 text-xs text-slate-500">95th percentile response</div>
        </div>

        <div class="rounded-2xl border border-slate-800 bg-surface-900/90 p-5">
          <div class="text-xs font-medium text-slate-400">Healthy Services</div>
          <div class="mt-2 font-mono text-3xl font-bold text-white">
            {{ overview()?.operationalCount ?? 0 }}<span class="text-lg font-normal text-slate-500"> / {{ overview()?.totalMonitors ?? 0 }}</span>
          </div>
          <div class="mt-1 text-xs text-slate-500">
            @if ((overview()?.outageCount ?? 0) > 0) {
              <span class="text-rose-400">{{ overview()!.outageCount }} outage</span>
            } @else if ((overview()?.degradedCount ?? 0) > 0) {
              <span class="text-amber-400">{{ overview()!.degradedCount }} degraded</span>
            } @else {
              All services operational
            }
          </div>
        </div>

        <a
          routerLink="/alerting"
          class="rounded-2xl border border-slate-800 bg-surface-900/90 p-5 transition hover:border-slate-700"
        >
          <div class="text-xs font-medium text-slate-400">Active Incidents</div>
          <div
            class="mt-2 font-mono text-3xl font-bold"
            [class]="(overview()?.activeIncidents ?? 0) > 0 ? 'text-rose-400' : 'text-emerald-400'"
          >
            {{ overview()?.activeIncidents ?? 0 }}
          </div>
          <div class="mt-1 text-xs text-slate-500">
            @if (overview()?.minSslDaysRemaining !== null && overview()?.minSslDaysRemaining !== undefined) {
              Nearest SSL expiry: {{ overview()!.minSslDaysRemaining }}d
            } @else {
              View Alerting →
            }
          </div>
        </a>
      </div>

      <!-- Interactive Latency Chart -->
      <div class="rounded-2xl border border-slate-800 bg-surface-900/90 p-5 space-y-4">
        <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div class="flex flex-wrap items-center gap-3">
            <h2 class="text-sm font-semibold text-white">Latency Trends</h2>
            @if (monitors().length > 0) {
              <select
                [value]="selectedMonitorId()"
                (change)="selectMonitor($any($event.target).value)"
                class="rounded-lg border border-slate-700 bg-surface-950 px-3 py-1.5 text-xs font-medium text-white focus:border-emerald-500 focus:outline-none"
              >
                @for (m of monitors(); track m.id) {
                  <option [value]="m.id">{{ m.name }}</option>
                }
              </select>
            }
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <div class="flex rounded-lg border border-slate-800 bg-surface-950 p-0.5 text-xs">
              <button
                type="button"
                (click)="chartMode.set('percentiles')"
                class="rounded-md px-2.5 py-1 font-medium transition"
                [class]="chartMode() === 'percentiles' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-white'"
              >
                p50 / p95 / p99
              </button>
              <button
                type="button"
                (click)="chartMode.set('regions')"
                class="rounded-md px-2.5 py-1 font-medium transition"
                [class]="chartMode() === 'regions' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-white'"
              >
                By Region
              </button>
            </div>

            <div class="flex rounded-lg border border-slate-800 bg-surface-950 p-0.5 font-mono text-xs">
              @for (r of ['1h', '24h', '7d', '30d']; track r) {
                <button
                  type="button"
                  (click)="changeRange(r)"
                  class="rounded-md px-2.5 py-1 transition"
                  [class]="range() === r ? 'bg-emerald-500 font-semibold text-slate-950' : 'text-slate-400 hover:text-white'"
                >
                  {{ r }}
                </button>
              }
            </div>
          </div>
        </div>

        @if (selectedMetrics(); as metrics) {
          <up-latency-chart
            [mode]="chartMode()"
            [series]="metrics.latencySeries"
            [regionalSeries]="metrics.regionalSeries"
            [maxLatencyMs]="metrics.monitor.maxLatencyMs"
            [height]="270"
          />
        } @else {
          <div class="flex h-[270px] items-center justify-center text-xs text-slate-500">
            {{ loading() ? 'Loading latency chart...' : 'Add a monitor to view latency trends' }}
          </div>
        }
      </div>

      <!-- Service Reliability Breakdown Table -->
      <div class="rounded-2xl border border-slate-800 bg-surface-900/90 overflow-hidden">
        <div class="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <h2 class="text-sm font-semibold text-white">Service Reliability (90 Days)</h2>
          <a routerLink="/monitoring" class="text-xs font-medium text-emerald-400 hover:text-emerald-300">
            Manage Monitors →
          </a>
        </div>

        @if (monitors().length === 0 && !loading()) {
          <div class="p-10 text-center text-sm text-slate-400">
            No monitors yet. Head to <a routerLink="/monitoring" class="text-emerald-400 underline">Monitoring</a> to add your first endpoint.
          </div>
        } @else {
          <div class="overflow-x-auto">
            <table class="w-full text-left text-xs">
              <thead class="border-b border-slate-800 bg-surface-950/60 text-[11px] uppercase tracking-wider text-slate-500">
                <tr>
                  <th class="px-5 py-3">Service</th>
                  <th class="px-4 py-3">Status</th>
                  <th class="px-4 py-3 text-right">90d Uptime</th>
                  <th class="px-4 py-3 text-right">p50</th>
                  <th class="px-4 py-3 text-right">p95</th>
                  <th class="px-4 py-3 text-right">SSL</th>
                  <th class="px-5 py-3 w-56">90-Day History</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-800/70">
                @for (m of monitors(); track m.id) {
                  <tr class="transition hover:bg-slate-800/30">
                    <td class="px-5 py-3.5">
                      <a [routerLink]="['/monitors', m.id]" class="font-semibold text-white hover:text-emerald-300">
                        {{ m.name }}
                      </a>
                      <div class="max-w-[220px] truncate font-mono text-[11px] text-slate-500">{{ m.url }}</div>
                    </td>
                    <td class="px-4 py-3.5">
                      <up-status-badge [status]="m.currentStatus" />
                    </td>
                    <td class="px-4 py-3.5 text-right font-mono font-semibold text-emerald-400">
                      {{ m.uptime90dPct.toFixed(2) }}%
                    </td>
                    <td class="px-4 py-3.5 text-right font-mono text-slate-300">{{ m.p50Ms }}ms</td>
                    <td class="px-4 py-3.5 text-right font-mono text-cyan-300">{{ m.p95Ms }}ms</td>
                    <td class="px-4 py-3.5 text-right font-mono">
                      @if (m.sslDaysRemaining !== null) {
                        <span [class]="m.sslDaysRemaining < 14 ? 'text-rose-400' : 'text-slate-300'">
                          {{ m.sslDaysRemaining }}d
                        </span>
                      } @else {
                        <span class="text-slate-600">—</span>
                      }
                    </td>
                    <td class="px-5 py-3.5">
                      <up-uptime-bar [bars]="m.dailyBars" [showLegend]="false" [height]="18" />
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      </div>
    </div>
  `,
})
export class StatisticsComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly sse = inject(SseService);

  readonly loading = signal(true);
  readonly overview = signal<WorkspaceOverview | null>(null);
  readonly monitors = signal<MonitorView[]>([]);
  readonly selectedMonitorId = signal<string>('');
  readonly selectedMetrics = signal<MonitorMetricsView | null>(null);
  readonly range = signal<string>('24h');
  readonly chartMode = signal<'percentiles' | 'regions'>('percentiles');

  readonly hasData = computed(() => this.monitors().length > 0);

  constructor() {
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
              }
            : m
        )
      );
    });

    effect(() => {
      if (this.sse.latestIncident()) {
        this.loadOverview();
      }
    });
  }

  ngOnInit(): void {
    this.loadOverview();
    this.api.listMonitors().subscribe({
      next: (list) => {
        this.monitors.set(list);
        this.loading.set(false);
        if (list.length > 0) {
          this.selectMonitor(list[0].id);
        }
      },
      error: () => this.loading.set(false),
    });
  }

  loadOverview(): void {
    this.api.getOverview().subscribe({
      next: (ov) => this.overview.set(ov),
    });
  }

  selectMonitor(monitorId: string): void {
    this.selectedMonitorId.set(monitorId);
    this.loadMetrics();
  }

  changeRange(r: string): void {
    this.range.set(r);
    this.loadMetrics();
  }

  private loadMetrics(): void {
    const id = this.selectedMonitorId();
    if (!id) return;
    this.api.getMonitorMetrics(id, this.range(), 'all').subscribe({
      next: (res) => this.selectedMetrics.set(res),
    });
  }
}
