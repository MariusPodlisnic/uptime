import { Component, OnInit, computed, effect, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Dialog, DialogModule } from '@angular/cdk/dialog';
import { ApiService } from '../../core/services/api.service';
import { SseService } from '../../core/services/sse.service';
import { MonitorPayload, MonitorView } from '../../core/models/api.models';
import { StatusBadgeComponent } from '../../shared/components/status-badge.component';
import { UptimeBarComponent } from '../../shared/components/uptime-bar.component';
import { MonitorFormDialogComponent } from '../../shared/components/monitor-form-dialog.component';

@Component({
  selector: 'up-monitoring',
  standalone: true,
  imports: [RouterLink, DialogModule, StatusBadgeComponent, UptimeBarComponent],
  template: `
    <div class="mx-auto max-w-6xl space-y-6">
      <!-- Clean Header -->
      <div class="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 class="text-2xl font-bold tracking-tight text-white">Monitoring</h1>
          <p class="mt-0.5 text-sm text-slate-400">
            Configure HTTP/TCP endpoints, assertions, and multi-region health checks
          </p>
        </div>

        <div class="flex items-center gap-2.5">
          <button
            type="button"
            (click)="showSimulator.set(!showSimulator())"
            class="rounded-xl border border-slate-700 bg-surface-900 px-3.5 py-2 text-xs font-medium text-slate-300 transition hover:border-amber-500/40 hover:text-amber-300"
          >
            {{ showSimulator() ? 'Hide Outage Simulator' : 'Test Outage' }}
          </button>
          <button
            type="button"
            (click)="openCreateDialog()"
            class="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 shadow-lg shadow-emerald-500/20 transition hover:bg-emerald-400"
          >
            + Add Monitor
          </button>
        </div>
      </div>

      <!-- Optional Collapsible Outage Simulator (Clean Demo Controls) -->
      @if (showSimulator()) {
        <div class="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-4 space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div class="text-xs font-semibold text-amber-300">Quick Outage Simulator (Demo Targets)</div>
              <div class="text-xs text-slate-400">
                Trigger a live fault on Checkout API to test incident detection, alerts, and the public status page.
              </div>
            </div>
            <a routerLink="/chaos" class="text-xs font-medium text-cyan-300 hover:underline">
              Advanced Chaos Lab →
            </a>
          </div>

          <div class="flex flex-wrap gap-2">
            <button
              type="button"
              (click)="runPreset('checkout-outage')"
              [disabled]="simBusy()"
              class="rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 py-1.5 text-xs font-semibold text-rose-200 hover:bg-rose-500/25 disabled:opacity-50"
            >
              Simulate 500 Outage
            </button>
            <button
              type="button"
              (click)="runPreset('latency-spike')"
              [disabled]="simBusy()"
              class="rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-200 hover:bg-amber-500/25 disabled:opacity-50"
            >
              Simulate Latency Spike
            </button>
            <button
              type="button"
              (click)="runPreset('all-healthy')"
              [disabled]="simBusy()"
              class="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
            >
              Restore All Healthy
            </button>
          </div>

          @if (simMessage()) {
            <div class="text-xs text-emerald-300">{{ simMessage() }}</div>
          }
        </div>
      }

      <!-- Compact Live Probe Activity Strip -->
      @if (sse.liveFeed().length > 0) {
        <div class="flex items-center gap-3 overflow-x-auto rounded-xl border border-slate-800 bg-surface-900/60 px-4 py-2 text-xs">
          <span class="shrink-0 flex items-center gap-1.5 font-mono text-[11px] font-semibold text-emerald-400">
            <span class="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
            LIVE
          </span>
          <div class="flex items-center gap-2">
            @for (ev of sse.liveFeed().slice(0, 5); track ev.time + ev.monitorId + ev.region) {
              <span
                class="shrink-0 inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 font-mono text-[11px]"
                [class]="!ev.up
                  ? 'border-rose-500/30 bg-rose-500/10 text-rose-300'
                  : ev.degraded
                    ? 'border-amber-500/30 bg-amber-500/10 text-amber-300'
                    : 'border-slate-800 bg-surface-950 text-slate-300'"
              >
                <span class="text-slate-500">{{ ev.region }}</span>
                <span class="font-sans text-white">{{ ev.monitorName }}</span>
                <span class="text-cyan-300">{{ ev.totalMs }}ms</span>
              </span>
            }
          </div>
        </div>
      }

      <!-- Simple Filter & Search -->
      <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div class="flex flex-wrap items-center gap-1">
          @for (f of ['ALL', 'OPERATIONAL', 'DEGRADED', 'OUTAGE', 'PAUSED']; track f) {
            <button
              type="button"
              (click)="statusFilter.set(f)"
              class="rounded-lg px-3 py-1.5 text-xs font-medium transition"
              [class]="statusFilter() === f ? 'bg-slate-800 text-white' : 'text-slate-400 hover:bg-slate-900 hover:text-slate-200'"
            >
              {{ f === 'ALL' ? 'All (' + monitors().length + ')' : f }}
            </button>
          }
        </div>
        <input
          type="search"
          [value]="searchQuery()"
          (input)="searchQuery.set($any($event.target).value)"
          placeholder="Search monitors..."
          class="w-full rounded-xl border border-slate-800 bg-surface-900 px-3.5 py-2 text-xs text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none sm:w-64"
        />
      </div>

      <!-- Monitors List -->
      @if (loading()) {
        <div class="rounded-2xl border border-slate-800 bg-surface-900/60 p-12 text-center text-sm text-slate-400">
          Loading monitors...
        </div>
      } @else if (filteredMonitors().length === 0) {
        <div class="rounded-2xl border border-dashed border-slate-800 bg-surface-900/40 p-12 text-center space-y-3">
          <div class="text-sm font-medium text-slate-300">No monitors match your filter</div>
          <button
            type="button"
            (click)="openCreateDialog()"
            class="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
          >
            + Add Monitor
          </button>
        </div>
      } @else {
        <div class="space-y-3.5">
          @for (m of filteredMonitors(); track m.id) {
            <div class="rounded-2xl border border-slate-800 bg-surface-900/90 p-5 transition hover:border-slate-700">
              <div class="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                <div class="min-w-0 space-y-1">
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
                          : 'border-slate-700 bg-surface-950 text-slate-300'"
                      >
                        SSL {{ m.sslDaysRemaining }}d
                      </span>
                    }
                  </div>
                  <div class="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-400">
                    <span class="truncate font-mono">{{ m.url }}</span>
                    <span class="text-slate-600">·</span>
                    <span>Every {{ m.intervalSeconds }}s</span>
                    <span class="text-slate-600">·</span>
                    <span class="font-mono text-[11px]">{{ m.regions.join(', ') }}</span>
                  </div>
                </div>

                <div class="flex flex-wrap items-center gap-4">
                  <div class="flex items-center gap-4 font-mono text-xs">
                    <div class="text-right">
                      <div class="text-[10px] uppercase text-slate-500">Latency</div>
                      <div class="font-semibold text-white">{{ m.lastLatencyMs ?? '—' }}ms</div>
                    </div>
                    <div class="text-right">
                      <div class="text-[10px] uppercase text-slate-500">90d Uptime</div>
                      <div class="font-semibold text-emerald-400">{{ m.uptime90dPct.toFixed(2) }}%</div>
                    </div>
                  </div>

                  <div class="flex items-center gap-1.5">
                    <button
                      type="button"
                      (click)="triggerNow(m)"
                      class="rounded-lg border border-slate-700 bg-surface-950 px-2.5 py-1.5 text-xs text-slate-200 hover:border-emerald-500/50 hover:text-emerald-300"
                    >
                      Check
                    </button>
                    <button
                      type="button"
                      (click)="openEditDialog(m)"
                      class="rounded-lg border border-slate-700 bg-surface-950 px-2.5 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      (click)="togglePause(m)"
                      class="rounded-lg border border-slate-700 bg-surface-950 px-2.5 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
                    >
                      {{ m.paused ? 'Resume' : 'Pause' }}
                    </button>
                    <a
                      [routerLink]="['/monitors', m.id]"
                      class="rounded-lg border border-slate-700 bg-surface-950 px-2.5 py-1.5 text-xs font-medium text-cyan-300 hover:border-cyan-500/50"
                    >
                      Details →
                    </a>
                    <button
                      type="button"
                      (click)="deleteMonitor(m)"
                      title="Delete monitor"
                      class="rounded-lg px-2 py-1.5 text-xs text-slate-500 hover:bg-rose-500/10 hover:text-rose-300"
                    >
                      ✕
                    </button>
                  </div>
                </div>
              </div>

              <div class="mt-4 pt-3 border-t border-slate-800/70">
                <up-uptime-bar [bars]="m.dailyBars" [uptimePct]="m.uptime90dPct" [height]="24" />
              </div>
            </div>
          }
        </div>
      }
    </div>
  `,
})
export class MonitoringComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly dialog = inject(Dialog);
  readonly sse = inject(SseService);

  readonly loading = signal(true);
  readonly monitors = signal<MonitorView[]>([]);
  readonly statusFilter = signal<string>('ALL');
  readonly searchQuery = signal<string>('');
  readonly showSimulator = signal(false);
  readonly simBusy = signal(false);
  readonly simMessage = signal<string | null>(null);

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
  }

  ngOnInit(): void {
    this.api.listMonitors().subscribe({
      next: (list) => {
        this.monitors.set(list);
        this.loading.set(false);
      },
      error: () => this.loading.set(false),
    });
  }

  openCreateDialog(): void {
    const ref = this.dialog.open<MonitorPayload | null>(MonitorFormDialogComponent);
    ref.closed.subscribe((payload) => {
      if (!payload) return;
      this.api.createMonitor(payload).subscribe({
        next: (created) => this.monitors.update((list) => [...list, created]),
      });
    });
  }

  openEditDialog(monitor: MonitorView): void {
    const ref = this.dialog.open<MonitorPayload | null>(MonitorFormDialogComponent, {
      data: { monitor },
    });
    ref.closed.subscribe((payload) => {
      if (!payload) return;
      this.api.updateMonitor(monitor.id, payload).subscribe({
        next: (updated) =>
          this.monitors.update((list) => list.map((item) => (item.id === updated.id ? updated : item))),
      });
    });
  }

  triggerNow(m: MonitorView): void {
    this.api.triggerMonitorNow(m.id).subscribe();
  }

  togglePause(m: MonitorView): void {
    this.api.togglePauseMonitor(m.id).subscribe({
      next: (updated) =>
        this.monitors.update((list) => list.map((item) => (item.id === updated.id ? updated : item))),
    });
  }

  deleteMonitor(m: MonitorView): void {
    if (!confirm(`Delete monitor "${m.name}" and its check history?`)) return;
    this.api.deleteMonitor(m.id).subscribe({
      next: () => this.monitors.update((list) => list.filter((item) => item.id !== m.id)),
    });
  }

  runPreset(preset: string): void {
    this.simBusy.set(true);
    this.simMessage.set(null);
    this.api.applyChaosPreset(preset).subscribe({
      next: () => {
        this.simBusy.set(false);
        this.simMessage.set(`Applied "${preset}" and triggered immediate probes across all regions.`);
      },
      error: () => this.simBusy.set(false),
    });
  }
}
