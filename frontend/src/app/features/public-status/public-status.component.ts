import { Component, OnDestroy, OnInit, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { DatePipe } from '@angular/common';
import { ApiService } from '../../core/services/api.service';
import { SseService } from '../../core/services/sse.service';
import { PublicStatusPageResponse } from '../../core/models/api.models';
import { StatusBadgeComponent } from '../../shared/components/status-badge.component';
import { UptimeBarComponent } from '../../shared/components/uptime-bar.component';

@Component({
  selector: 'up-public-status',
  standalone: true,
  imports: [DatePipe, RouterLink, StatusBadgeComponent, UptimeBarComponent],
  template: `
    <div class="min-h-screen bg-surface-950 text-slate-100">
      <!-- Top Bar -->
      <header class="border-b border-slate-800/80 bg-surface-900/80 backdrop-blur">
        <div class="mx-auto flex max-w-5xl items-center justify-between px-4 py-4 sm:px-6">
          <div class="flex items-center gap-3">
            <div class="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-400 to-cyan-500 text-sm font-extrabold text-slate-950">
              UP
            </div>
            <div>
              <div class="text-base font-bold text-white">{{ page()?.workspace?.name || 'System Status' }}</div>
              <div class="font-mono text-[11px] text-slate-400">
                {{ page()?.workspace?.customDomain || ('/status/' + (page()?.workspace?.slug || slug())) }}
              </div>
            </div>
          </div>
          <div class="flex items-center gap-3">
            <span class="inline-flex items-center gap-1.5 rounded-full border border-slate-800 bg-surface-950 px-3 py-1 font-mono text-[11px]">
              <span class="h-2 w-2 rounded-full" [class]="liveConnected() ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'"></span>
              <span [class]="liveConnected() ? 'text-emerald-300' : 'text-amber-300'">
                {{ liveConnected() ? 'Live SSE Updates' : 'Reconnecting...' }}
              </span>
            </span>
            <a
              routerLink="/statistics"
              class="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-white"
            >
              Console →
            </a>
          </div>
        </div>
      </header>

      <main class="mx-auto max-w-5xl space-y-8 px-4 py-8 sm:px-6">
        @if (loading() && !page()) {
          <div class="rounded-2xl border border-slate-800 bg-surface-900 p-12 text-center text-sm text-slate-400">
            Loading live status telemetry...
          </div>
        } @else if (notFound()) {
          <div class="rounded-2xl border border-slate-800 bg-surface-900 p-12 text-center space-y-3">
            <h1 class="text-xl font-bold text-white">Status Page Not Found</h1>
            <p class="text-sm text-slate-400">No workspace matches this slug or custom domain.</p>
            <a routerLink="/status/acme-corp" class="inline-block rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950">
              View Demo Status Page (acme-corp)
            </a>
          </div>
        } @else if (page(); as data) {
          <!-- Overall Health Banner -->
          <div class="rounded-2xl border p-6 shadow-xl" [class]="bannerClasses(data.overallStatus)">
            <div class="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div class="flex items-center gap-4">
                <div class="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-2xl" [class]="bannerIconBg(data.overallStatus)">
                  {{ data.overallStatus === 'OPERATIONAL' ? '✓' : data.overallStatus === 'DEGRADED' ? '!' : '✕' }}
                </div>
                <div>
                  <h1 class="text-xl font-bold text-white sm:text-2xl">{{ data.overallBanner }}</h1>
                  <p class="mt-0.5 text-xs text-slate-300/80">
                    90-Day Composite Availability: <strong class="font-mono text-white">{{ data.overallUptime90dPct.toFixed(2) }}%</strong>
                    · Updated {{ data.updatedAt | date:'MMM d, HH:mm:ss' }} UTC
                  </p>
                </div>
              </div>
              <div class="flex flex-wrap gap-1.5">
                @for (node of data.workerFleet; track node.region) {
                  <span
                    class="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[10px]"
                    [class]="node.online
                      ? 'border-emerald-400/30 bg-surface-950/60 text-emerald-200'
                      : 'border-slate-700 bg-surface-950/60 text-slate-400'"
                  >
                    <span class="h-1.5 w-1.5 rounded-full" [class]="node.online ? 'bg-emerald-400' : 'bg-slate-500'"></span>
                    {{ node.region }}
                  </span>
                }
              </div>
            </div>
          </div>

          <!-- Active Incidents Banner -->
          @if (data.activeIncidents.length > 0) {
            <section class="space-y-3">
              <h2 class="text-sm font-semibold uppercase tracking-wider text-rose-400">Active Incidents</h2>
              @for (inc of data.activeIncidents; track inc.id) {
                <div class="rounded-2xl border border-rose-500/40 bg-rose-500/10 p-5 space-y-3">
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <div class="flex items-center gap-2.5">
                      <up-status-badge [status]="inc.status" size="md" />
                      <h3 class="text-base font-semibold text-white">{{ inc.title }}</h3>
                    </div>
                    <span class="font-mono text-xs text-rose-200">
                      Started {{ inc.startedAt | date:'MMM d, HH:mm:ss' }}
                    </span>
                  </div>
                  @if (inc.rootCauseSummary) {
                    <p class="text-xs text-rose-100/90">{{ inc.rootCauseSummary }}</p>
                  }
                  <ol class="space-y-1.5 border-l border-rose-500/40 pl-3 text-xs">
                    @for (ev of inc.events; track ev.createdAt + ev.eventType) {
                      <li>
                        <span class="font-mono text-[10px] text-rose-300">{{ ev.createdAt | date:'HH:mm:ss' }} [{{ ev.eventType }}]</span>
                        <span class="ml-2 text-slate-200">{{ ev.message }}</span>
                      </li>
                    }
                  </ol>
                </div>
              }
            </section>
          }

          <!-- Components + 90-Day Uptime Bars -->
          <section class="space-y-3">
            <div class="flex items-center justify-between">
              <h2 class="text-sm font-semibold uppercase tracking-wider text-slate-400">Monitored Components</h2>
              <span class="text-xs text-slate-500">90-day daily availability · hover any segment</span>
            </div>

            <div class="divide-y divide-slate-800/80 rounded-2xl border border-slate-800 bg-surface-900">
              @for (comp of data.components; track comp.id) {
                <div class="p-5 space-y-3">
                  <div class="flex flex-wrap items-center justify-between gap-3">
                    <div class="flex flex-wrap items-center gap-2.5">
                      <span class="text-sm font-semibold text-white">{{ comp.name }}</span>
                      <span class="rounded border border-slate-800 bg-surface-950 px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
                        {{ comp.protocol }}
                      </span>
                      @if (comp.sslDaysRemaining !== null) {
                        <span class="font-mono text-[10px] text-slate-400">🔒 SSL {{ comp.sslDaysRemaining }}d</span>
                      }
                    </div>

                    <div class="flex items-center gap-4">
                      <span class="font-mono text-xs text-slate-400">
                        p95 <strong class="text-slate-200">{{ comp.p95Ms }}ms</strong>
                      </span>
                      <span class="font-mono text-xs font-semibold text-emerald-400">
                        {{ comp.uptime90dPct.toFixed(2) }}%
                      </span>
                      <up-status-badge [status]="comp.status" />
                    </div>
                  </div>

                  <up-uptime-bar
                    [bars]="comp.dailyBars"
                    [uptimePct]="comp.uptime90dPct"
                    [height]="30"
                  />
                </div>
              }
            </div>
          </section>

          <!-- Incident History Timeline -->
          <section class="space-y-3">
            <h2 class="text-sm font-semibold uppercase tracking-wider text-slate-400">Past Incident History</h2>
            @if (data.recentIncidents.length === 0) {
              <div class="rounded-2xl border border-slate-800 bg-surface-900/60 p-6 text-center text-xs text-slate-400">
                No past incidents recorded in the last 90 days.
              </div>
            } @else {
              <div class="space-y-3">
                @for (inc of data.recentIncidents; track inc.id) {
                  <div class="rounded-2xl border border-slate-800 bg-surface-900 p-5 space-y-3">
                    <div class="flex flex-wrap items-center justify-between gap-2">
                      <div class="flex items-center gap-2.5">
                        <up-status-badge [status]="inc.status" />
                        <h3 class="text-sm font-semibold text-white">{{ inc.title }}</h3>
                      </div>
                      <span class="font-mono text-[11px] text-slate-400">
                        {{ inc.startedAt | date:'MMM d, y HH:mm' }} · {{ formatDuration(inc.durationSeconds) }}
                      </span>
                    </div>
                    @if (inc.rootCauseSummary) {
                      <p class="text-xs text-slate-300">{{ inc.rootCauseSummary }}</p>
                    }
                    <ol class="space-y-1.5 border-l border-slate-800 pl-3 text-xs">
                      @for (ev of inc.events; track ev.createdAt + ev.eventType) {
                        <li>
                          <span class="font-mono text-[10px] text-slate-500">{{ ev.createdAt | date:'MMM d HH:mm' }}</span>
                          <span class="ml-2 font-mono text-[10px] font-semibold text-slate-400">{{ ev.eventType }}</span>
                          <span class="ml-2 text-slate-300">{{ ev.message }}</span>
                        </li>
                      }
                    </ol>
                  </div>
                }
              </div>
            }
          </section>
        }
      </main>

      <footer class="border-t border-slate-800/80 py-6 text-center text-xs text-slate-500">
        <div class="mx-auto flex max-w-5xl flex-col items-center justify-between gap-3 px-4 sm:flex-row sm:px-6">
          <span>
            Powered by <span class="font-semibold text-slate-300">UptimePulse</span> · Multi-Region Distributed Probes &amp; TimescaleDB
          </span>
          @if (page(); as data) {
            <button
              type="button"
              (click)="copyBadgeMarkdown(data.workspace.slug)"
              class="inline-flex items-center gap-2 rounded-lg border border-slate-800 bg-surface-900 px-2.5 py-1 text-[11px] text-slate-300 transition hover:border-slate-700 hover:text-white"
            >
              <img
                [src]="'/api/v1/public/status/' + data.workspace.slug + '/badge.svg'"
                alt="Live status badge"
                class="h-[18px] rounded"
              />
              <span>{{ badgeCopied() ? '✓ Markdown Copied' : 'Copy Badge' }}</span>
            </button>
          }
        </div>
      </footer>
    </div>
  `,
})
export class PublicStatusComponent implements OnInit, OnDestroy {
  private readonly route = inject(ActivatedRoute);
  private readonly api = inject(ApiService);
  private readonly sse = inject(SseService);

  readonly slug = signal<string>('acme-corp');
  readonly loading = signal(true);
  readonly notFound = signal(false);
  readonly page = signal<PublicStatusPageResponse | null>(null);
  readonly liveConnected = signal(false);
  readonly badgeCopied = signal(false);

  private stream: EventSource | null = null;

  ngOnInit(): void {
    const paramSlug = this.route.snapshot.paramMap.get('slug');
    const customHost = this.route.snapshot.queryParamMap.get('host');

    if (paramSlug) {
      this.slug.set(paramSlug);
      this.loadBySlug(paramSlug);
    } else {
      this.loadByDomain(customHost || window.location.hostname);
    }
  }

  ngOnDestroy(): void {
    this.stream?.close();
    this.stream = null;
  }

  private loadBySlug(slug: string): void {
    this.loading.set(true);
    this.api.getPublicStatusBySlug(slug).subscribe({
      next: (res) => {
        this.page.set(res);
        this.notFound.set(false);
        this.loading.set(false);
        this.connectPublicSse(res.workspace.slug);
      },
      error: () => {
        this.notFound.set(true);
        this.loading.set(false);
      },
    });
  }

  private loadByDomain(host: string): void {
    this.loading.set(true);
    this.api.resolvePublicStatusByHost(host).subscribe({
      next: (res) => {
        this.slug.set(res.workspace.slug);
        this.page.set(res);
        this.notFound.set(false);
        this.loading.set(false);
        this.connectPublicSse(res.workspace.slug);
      },
      error: () => {
        this.notFound.set(true);
        this.loading.set(false);
      },
    });
  }

  private connectPublicSse(slug: string): void {
    if (this.stream) return;
    this.stream = this.sse.openPublicStream(slug, {
      onConnected: () => this.liveConnected.set(true),
      onError: () => this.liveConnected.set(false),
      onProbe: (ev) => {
        this.page.update((curr) => {
          if (!curr) return curr;
          const components = curr.components.map((c) =>
            c.id === ev.monitorId
              ? {
                  ...c,
                  status: ev.monitorStatus,
                  lastLatencyMs: ev.totalMs,
                  lastCheckedAt: ev.time,
                  sslDaysRemaining: ev.sslDaysRemaining > -9000 ? ev.sslDaysRemaining : c.sslDaysRemaining,
                }
              : c
          );
          return this.recomputeOverall({ ...curr, components, updatedAt: new Date().toISOString() });
        });
      },
      onIncident: () => {
        // Reload full status snapshot to pick up new/resolved incident timelines
        this.api.getPublicStatusBySlug(slug).subscribe({
          next: (res) => this.page.set(res),
        });
      },
    });
  }

  private recomputeOverall(data: PublicStatusPageResponse): PublicStatusPageResponse {
    const outages = data.components.filter((c) => c.status === 'OUTAGE').length;
    const degraded = data.components.filter((c) => c.status === 'DEGRADED').length;
    if (outages > 0) {
      return {
        ...data,
        overallStatus: outages === data.components.length && data.components.length > 1 ? 'MAJOR_OUTAGE' : 'PARTIAL_OUTAGE',
        overallBanner:
          outages === 1
            ? 'Partial Service Outage — 1 component disrupted'
            : `Major Service Outage — ${outages} components disrupted`,
      };
    }
    if (degraded > 0) {
      return {
        ...data,
        overallStatus: 'DEGRADED',
        overallBanner: 'Degraded Performance — elevated latency or transient check failure',
      };
    }
    return {
      ...data,
      overallStatus: 'OPERATIONAL',
      overallBanner: 'All Systems Operational',
    };
  }

  bannerClasses(status: PublicStatusPageResponse['overallStatus']): string {
    switch (status) {
      case 'OPERATIONAL':
        return 'border-emerald-500/35 bg-gradient-to-r from-emerald-500/15 via-emerald-500/5 to-surface-900';
      case 'DEGRADED':
        return 'border-amber-500/40 bg-gradient-to-r from-amber-500/15 via-amber-500/5 to-surface-900';
      default:
        return 'border-rose-500/45 bg-gradient-to-r from-rose-500/20 via-rose-500/5 to-surface-900';
    }
  }

  bannerIconBg(status: PublicStatusPageResponse['overallStatus']): string {
    switch (status) {
      case 'OPERATIONAL': return 'bg-emerald-500 text-slate-950 font-bold';
      case 'DEGRADED': return 'bg-amber-500 text-slate-950 font-bold';
      default: return 'bg-rose-500 text-white font-bold';
    }
  }

  formatDuration(seconds: number): string {
    if (seconds < 60) return `${seconds}s`;
    const mins = Math.floor(seconds / 60);
    if (mins < 60) return `${mins}m`;
    return `${Math.floor(mins / 60)}h ${mins % 60}m`;
  }

  copyBadgeMarkdown(slug: string): void {
    const origin = window.location.origin;
    const md = `[![Status](${origin}/api/v1/public/status/${slug}/badge.svg)](${origin}/status/${slug})`;
    navigator.clipboard?.writeText(md);
    this.badgeCopied.set(true);
    setTimeout(() => this.badgeCopied.set(false), 2000);
  }
}
