import { Component, OnInit, computed, effect, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { DatePipe } from '@angular/common';
import { Dialog, DialogModule } from '@angular/cdk/dialog';
import { ApiService } from '../../core/services/api.service';
import { SseService } from '../../core/services/sse.service';
import {
  DailyUptimePoint,
  MonitorMetricsView,
  MonitorPayload,
  RecentCheckRow,
} from '../../core/models/api.models';
import { StatusBadgeComponent } from '../../shared/components/status-badge.component';
import { UptimeBarComponent } from '../../shared/components/uptime-bar.component';
import { LatencyChartComponent } from '../../shared/components/latency-chart.component';
import { MonitorFormDialogComponent } from '../../shared/components/monitor-form-dialog.component';

@Component({
  selector: 'up-monitor-detail',
  standalone: true,
  imports: [RouterLink, DatePipe, DialogModule, StatusBadgeComponent, UptimeBarComponent, LatencyChartComponent],
  template: `
    <div class="mx-auto max-w-7xl space-y-6">
      <div class="flex items-center gap-2 text-xs text-slate-400">
        <a routerLink="/monitoring" class="hover:text-white">← Back to Monitoring</a>
      </div>

      @if (loading() && !metrics()) {
        <div class="rounded-2xl border border-slate-800 bg-surface-900 p-12 text-center text-sm text-slate-400">
          Loading TimescaleDB time-series metrics...
        </div>
      } @else if (metrics(); as data) {
        <!-- Title Header -->
        <div class="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div class="space-y-2">
            <div class="flex flex-wrap items-center gap-3">
              <up-status-badge [status]="data.monitor.currentStatus" size="md" />
              <h1 class="text-2xl font-bold tracking-tight text-white">{{ data.monitor.name }}</h1>
              <span class="rounded border border-slate-700 bg-surface-900 px-2 py-0.5 font-mono text-xs text-slate-300">
                {{ data.monitor.protocol }} · {{ data.monitor.method }}
              </span>
            </div>
            <div class="flex flex-wrap items-center gap-3 font-mono text-xs text-slate-400">
              <span>{{ data.monitor.url }}</span>
              <span>•</span>
              <span>Interval {{ data.monitor.intervalSeconds }}s</span>
              <span>•</span>
              <span>Timeout {{ data.monitor.timeoutMs }}ms</span>
              @if (data.monitor.expectedStatus) {
                <span class="rounded bg-slate-800 px-1.5 py-0.5 text-emerald-300">HTTP {{ data.monitor.expectedStatus }}</span>
              }
              @if (data.monitor.maxLatencyMs) {
                <span class="rounded bg-slate-800 px-1.5 py-0.5 text-amber-300">&lt; {{ data.monitor.maxLatencyMs }}ms</span>
              }
              @if (data.monitor.jsonKey) {
                <span class="rounded bg-slate-800 px-1.5 py-0.5 text-cyan-300">
                  JSON {{ data.monitor.jsonKey }}={{ data.monitor.jsonExpectedValue || '*' }}
                </span>
              }
            </div>
          </div>

          <div class="flex items-center gap-2">
            <button
              type="button"
              (click)="triggerNow()"
              class="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20"
            >
              ▶ Run Probe Now
            </button>
            <button
              type="button"
              (click)="openEditDialog()"
              class="rounded-xl border border-slate-700 bg-surface-900 px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800"
            >
              Edit Assertions
            </button>
          </div>
        </div>

        <!-- Percentiles + Phase Breakdown + SSL Cards -->
        <div class="grid grid-cols-2 gap-4 lg:grid-cols-6">
          <div class="rounded-2xl border border-slate-800 bg-surface-900 p-4">
            <div class="text-[11px] text-slate-400">Uptime ({{ range() }})</div>
            <div class="mt-1 font-mono text-2xl font-bold text-emerald-400">{{ data.summary.uptimePct.toFixed(2) }}%</div>
            <div class="mt-1 text-[11px] text-slate-500">{{ data.summary.totalChecks }} probes</div>
          </div>
          <div class="rounded-2xl border border-slate-800 bg-surface-900 p-4">
            <div class="text-[11px] text-slate-400">p50 Median</div>
            <div class="mt-1 font-mono text-2xl font-bold text-emerald-300">{{ data.summary.p50Ms }}ms</div>
            <div class="mt-1 text-[11px] text-slate-500">50th percentile</div>
          </div>
          <div class="rounded-2xl border border-slate-800 bg-surface-900 p-4">
            <div class="text-[11px] text-slate-400">p95 Latency</div>
            <div class="mt-1 font-mono text-2xl font-bold text-cyan-300">{{ data.summary.p95Ms }}ms</div>
            <div class="mt-1 text-[11px] text-slate-500">95th percentile</div>
          </div>
          <div class="rounded-2xl border border-slate-800 bg-surface-900 p-4">
            <div class="text-[11px] text-slate-400">p99 Tail</div>
            <div class="mt-1 font-mono text-2xl font-bold text-rose-300">{{ data.summary.p99Ms }}ms</div>
            <div class="mt-1 text-[11px] text-slate-500">99th percentile</div>
          </div>
          <div class="rounded-2xl border border-slate-800 bg-surface-900 p-4">
            <div class="text-[11px] text-slate-400">Avg Phases</div>
            <div class="mt-2 space-y-1 font-mono text-[11px]">
              <div class="flex justify-between"><span class="text-slate-500">DNS</span><span>{{ data.summary.avgDnsMs }}ms</span></div>
              <div class="flex justify-between"><span class="text-slate-500">TLS</span><span>{{ data.summary.avgTlsMs }}ms</span></div>
              <div class="flex justify-between"><span class="text-slate-500">TTFB</span><span class="text-cyan-300">{{ data.summary.avgTtfbMs }}ms</span></div>
            </div>
          </div>
          <div class="rounded-2xl border border-slate-800 bg-surface-900 p-4">
            <div class="text-[11px] text-slate-400">SSL Certificate</div>
            @if (data.monitor.sslDaysRemaining !== null) {
              <div
                class="mt-1 font-mono text-2xl font-bold"
                [class]="data.monitor.sslDaysRemaining < 14 ? 'text-rose-400' : 'text-emerald-400'"
              >
                {{ data.monitor.sslDaysRemaining }}d
              </div>
              <div class="mt-1 truncate text-[10px] text-slate-500" [title]="data.monitor.sslIssuer || ''">
                {{ data.monitor.sslIssuer || 'Valid X.509 Chain' }}
              </div>
            } @else {
              <div class="mt-2 text-xs text-slate-500">Non-TLS endpoint</div>
            }
          </div>
        </div>

        <!-- ECharts Latency Panel -->
        <div class="rounded-2xl border border-slate-800 bg-surface-900 p-5 space-y-4">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 class="text-sm font-semibold text-white">Latency Percentiles &amp; Regional Distribution</h2>
              <p class="text-xs text-slate-400">Powered by PostgreSQL / TimescaleDB time_bucket() &amp; PERCENTILE_CONT</p>
            </div>
            <div class="flex flex-wrap items-center gap-2">
              <!-- Chart Mode -->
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
                  Multi-Region
                </button>
              </div>

              <!-- Region filter (when in percentiles mode) -->
              @if (chartMode() === 'percentiles') {
                <select
                  [value]="selectedRegion()"
                  (change)="changeRegion($any($event.target).value)"
                  class="rounded-lg border border-slate-700 bg-surface-950 px-2.5 py-1.5 font-mono text-xs text-slate-200 focus:border-emerald-500 focus:outline-none"
                >
                  <option value="all">All Regions</option>
                  @for (r of data.monitor.regions; track r) {
                    <option [value]="r">{{ r }}</option>
                  }
                </select>
              }

              <!-- Range selector -->
              <div class="flex rounded-lg border border-slate-800 bg-surface-950 p-0.5 font-mono text-xs">
                @for (r of ['1h', '24h', '7d', '30d']; track r) {
                  <button
                    type="button"
                    (click)="changeRange(r)"
                    class="rounded-md px-2.5 py-1 transition"
                    [class]="range() === r ? 'bg-emerald-500 text-slate-950 font-semibold' : 'text-slate-400 hover:text-white'"
                  >
                    {{ r }}
                  </button>
                }
              </div>
            </div>
          </div>

          <up-latency-chart
            [mode]="chartMode()"
            [series]="data.latencySeries"
            [regionalSeries]="data.regionalSeries"
            [maxLatencyMs]="data.monitor.maxLatencyMs"
            [height]="320"
          />
        </div>

        <!-- 90-Day Uptime Bar -->
        <div class="rounded-2xl border border-slate-800 bg-surface-900 p-5 space-y-4">
          <div class="flex items-center justify-between">
            <div>
              <h2 class="text-sm font-semibold text-white">90-Day Availability History</h2>
              <p class="text-xs text-slate-400">Click any daily segment to inspect check counts and downtime</p>
            </div>
            <span class="font-mono text-sm font-semibold text-emerald-400">
              {{ data.monitor.uptime90dPct.toFixed(2) }}%
            </span>
          </div>

          <up-uptime-bar
            [bars]="data.dailyBars"
            [uptimePct]="data.monitor.uptime90dPct"
            [height]="38"
            (daySelected)="selectedDay.set($event)"
          />

          @if (selectedDay(); as day) {
            <div class="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-800 bg-surface-950 px-4 py-3 text-xs">
              <div class="flex items-center gap-3">
                <span class="font-mono font-semibold text-white">{{ day.date }}</span>
                <up-status-badge [status]="day.status" />
              </div>
              <div class="flex flex-wrap items-center gap-5 font-mono text-slate-300">
                <span>Uptime: <strong class="text-white">{{ day.uptimePct.toFixed(2) }}%</strong></span>
                <span>Probes: <strong class="text-white">{{ day.totalChecks }}</strong></span>
                <span>Failed: <strong class="text-rose-400">{{ day.failedChecks }}</strong></span>
                <span>Degraded: <strong class="text-amber-400">{{ day.degradedChecks }}</strong></span>
                <span>Avg: <strong class="text-cyan-300">{{ day.avgLatencyMs }}ms</strong></span>
              </div>
            </div>
          }
        </div>

        <!-- Live Recent Checks Table -->
        <div class="rounded-2xl border border-slate-800 bg-surface-900 overflow-hidden">
          <div class="flex items-center justify-between border-b border-slate-800 px-5 py-4">
            <div>
              <h2 class="text-sm font-semibold text-white">Recent Probe Executions</h2>
              <p class="text-xs text-slate-400">Streams live over SSE as regional workers complete checks</p>
            </div>
            <span class="font-mono text-xs text-slate-500">Latest {{ recentChecks().length }} checks</span>
          </div>
          <div class="overflow-x-auto">
            <table class="w-full text-left text-xs">
              <thead class="border-b border-slate-800 bg-surface-950/70 text-[11px] uppercase tracking-wider text-slate-500">
                <tr>
                  <th class="px-4 py-3">Timestamp</th>
                  <th class="px-4 py-3">Region</th>
                  <th class="px-4 py-3">Outcome</th>
                  <th class="px-4 py-3">Code</th>
                  <th class="px-4 py-3 text-right">DNS</th>
                  <th class="px-4 py-3 text-right">TLS</th>
                  <th class="px-4 py-3 text-right">TTFB</th>
                  <th class="px-4 py-3 text-right">Total</th>
                  <th class="px-4 py-3">Assertion Detail</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-800/70 font-mono">
                @for (row of recentChecks(); track row.time + row.region) {
                  <tr class="hover:bg-slate-800/30">
                    <td class="whitespace-nowrap px-4 py-2.5 text-slate-300">{{ row.time | date:'MMM d, HH:mm:ss' }}</td>
                    <td class="px-4 py-2.5">
                      <span class="rounded bg-slate-800 px-2 py-0.5 text-[11px] text-slate-200">{{ row.region }}</span>
                    </td>
                    <td class="px-4 py-2.5 font-sans">
                      <up-status-badge [status]="!row.up ? 'OUTAGE' : (row.degraded ? 'DEGRADED' : 'OPERATIONAL')" />
                    </td>
                    <td class="px-4 py-2.5" [class]="row.up ? 'text-emerald-300' : 'text-rose-400'">
                      {{ row.statusCode ?? 'TCP' }}
                    </td>
                    <td class="px-4 py-2.5 text-right text-slate-400">{{ row.dnsMs }}ms</td>
                    <td class="px-4 py-2.5 text-right text-slate-400">{{ row.tlsMs }}ms</td>
                    <td class="px-4 py-2.5 text-right text-slate-300">{{ row.ttfbMs }}ms</td>
                    <td class="px-4 py-2.5 text-right font-semibold text-white">{{ row.totalMs }}ms</td>
                    <td class="max-w-xs truncate px-4 py-2.5 font-sans text-slate-400" [title]="row.errorReason || 'All assertions passed'">
                      {{ row.errorReason || 'All assertions passed' }}
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </div>
      }
    </div>
  `,
})
export class MonitorDetailComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly api = inject(ApiService);
  private readonly sse = inject(SseService);
  private readonly dialog = inject(Dialog);

  readonly monitorId = signal<string>('');
  readonly loading = signal(true);
  readonly metrics = signal<MonitorMetricsView | null>(null);
  readonly range = signal<string>('24h');
  readonly selectedRegion = signal<string>('all');
  readonly chartMode = signal<'percentiles' | 'regions'>('percentiles');
  readonly selectedDay = signal<DailyUptimePoint | null>(null);
  readonly liveChecks = signal<RecentCheckRow[]>([]);

  readonly recentChecks = computed(() => {
    const base = this.metrics()?.recentChecks ?? [];
    const live = this.liveChecks();
    return [...live, ...base].slice(0, 50);
  });

  constructor() {
    effect(() => {
      const ev = this.sse.latestProbe();
      if (!ev || ev.monitorId !== this.monitorId()) return;

      const row: RecentCheckRow = {
        time: ev.time,
        region: ev.region,
        statusCode: ev.statusCode || null,
        dnsMs: ev.dnsMs,
        tlsMs: ev.tlsMs,
        ttfbMs: ev.ttfbMs,
        totalMs: ev.totalMs,
        up: ev.up,
        degraded: ev.degraded,
        errorReason: ev.errorReason || null,
        sslDaysRemaining: ev.sslDaysRemaining > -9000 ? ev.sslDaysRemaining : null,
      };
      this.liveChecks.update((items) => [row, ...items].slice(0, 20));
      this.metrics.update((m) =>
        m
          ? {
              ...m,
              monitor: {
                ...m.monitor,
                currentStatus: ev.monitorStatus,
                lastLatencyMs: ev.totalMs,
                lastCheckedAt: ev.time,
              },
            }
          : m
      );
    });
  }

  ngOnInit(): void {
    const id = this.route.snapshot.paramMap.get('id') ?? '';
    this.monitorId.set(id);
    this.fetchMetrics();
  }

  fetchMetrics(): void {
    const id = this.monitorId();
    if (!id) return;
    this.loading.set(true);
    this.api.getMonitorMetrics(id, this.range(), this.selectedRegion()).subscribe({
      next: (res) => {
        this.metrics.set(res);
        this.liveChecks.set([]);
        this.loading.set(false);
      },
      error: () => this.loading.set(false),
    });
  }

  changeRange(r: string): void {
    this.range.set(r);
    this.fetchMetrics();
  }

  changeRegion(reg: string): void {
    this.selectedRegion.set(reg);
    this.fetchMetrics();
  }

  triggerNow(): void {
    this.api.triggerMonitorNow(this.monitorId()).subscribe();
  }

  openEditDialog(): void {
    const current = this.metrics()?.monitor;
    if (!current) return;
    const ref = this.dialog.open<MonitorPayload | null>(MonitorFormDialogComponent, {
      data: { monitor: current },
    });
    ref.closed.subscribe((payload) => {
      if (!payload) return;
      this.api.updateMonitor(current.id, payload).subscribe({
        next: () => this.fetchMetrics(),
      });
    });
  }
}
