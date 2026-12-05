import { Component, OnInit, computed, effect, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { ApiService } from '../../core/services/api.service';
import { SseService } from '../../core/services/sse.service';
import { IncidentView } from '../../core/models/api.models';
import { StatusBadgeComponent } from '../../shared/components/status-badge.component';

@Component({
  selector: 'up-incidents',
  standalone: true,
  imports: [DatePipe, RouterLink, FormsModule, StatusBadgeComponent],
  template: `
    <div class="mx-auto max-w-6xl space-y-6">
      <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 class="text-2xl font-bold tracking-tight text-white">Incidents &amp; State Machine</h1>
          <p class="text-sm text-slate-400">
            Anti-flapping multi-region confirmation (2+ failures) with automatic recovery &amp; audit timelines
          </p>
        </div>
        <div class="flex items-center gap-1.5 rounded-xl border border-slate-800 bg-surface-900 p-1 text-xs">
          @for (tab of ['ALL', 'OPEN', 'ACKNOWLEDGED', 'RESOLVED']; track tab) {
            <button
              type="button"
              (click)="statusFilter.set(tab)"
              class="rounded-lg px-3 py-1.5 font-medium transition"
              [class]="statusFilter() === tab ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-white'"
            >
              {{ tab }}
            </button>
          }
        </div>
      </div>

      @if (loading()) {
        <div class="rounded-2xl border border-slate-800 bg-surface-900 p-12 text-center text-sm text-slate-400">
          Loading incident history...
        </div>
      } @else if (filtered().length === 0) {
        <div class="rounded-2xl border border-slate-800 bg-surface-900/50 p-12 text-center space-y-2">
          <div class="text-base font-semibold text-emerald-400">Zero matching incidents</div>
          <p class="text-xs text-slate-400">
            All monitored endpoints are operating smoothly. Visit the
            <a routerLink="/chaos" class="text-amber-300 underline">Chaos Demo Lab</a>
            to simulate a multi-region outage in real time.
          </p>
        </div>
      } @else {
        <div class="space-y-4">
          @for (inc of filtered(); track inc.id) {
            <div
              class="rounded-2xl border bg-surface-900/90 p-5 space-y-4"
              [class]="inc.status === 'OPEN'
                ? 'border-rose-500/40'
                : inc.status === 'ACKNOWLEDGED'
                  ? 'border-amber-500/40'
                  : 'border-slate-800'"
            >
              <div class="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div class="space-y-1.5">
                  <div class="flex flex-wrap items-center gap-2.5">
                    <up-status-badge [status]="inc.status" size="md" />
                    <span class="rounded bg-rose-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-rose-300">
                      {{ inc.severity }}
                    </span>
                    <h2 class="text-base font-semibold text-white">{{ inc.title }}</h2>
                  </div>
                  <div class="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                    <a [routerLink]="['/monitors', inc.monitorId]" class="font-medium text-cyan-300 hover:underline">
                      {{ inc.monitorName }}
                    </a>
                    <span>•</span>
                    <span>Started {{ inc.startedAt | date:'MMM d, HH:mm:ss' }}</span>
                    <span>•</span>
                    <span class="font-mono text-slate-300">Duration: {{ formatDuration(inc.durationSeconds) }}</span>
                    @if (inc.affectedRegions.length > 0) {
                      <span>•</span>
                      <span>Regions: <strong class="font-mono text-slate-200">{{ inc.affectedRegions.join(', ') }}</strong></span>
                    }
                  </div>
                  @if (inc.rootCauseSummary) {
                    <p class="text-xs text-slate-300">{{ inc.rootCauseSummary }}</p>
                  }
                </div>

                @if (inc.status !== 'RESOLVED') {
                  <div class="flex shrink-0 items-center gap-2">
                    @if (inc.status === 'OPEN') {
                      <button
                        type="button"
                        (click)="acknowledge(inc)"
                        class="rounded-xl border border-amber-500/40 bg-amber-500/15 px-3.5 py-1.5 text-xs font-semibold text-amber-200 hover:bg-amber-500/25"
                      >
                        Acknowledge
                      </button>
                    }
                    <button
                      type="button"
                      (click)="resolve(inc)"
                      class="rounded-xl bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
                    >
                      Resolve
                    </button>
                  </div>
                }
              </div>

              <!-- Event Timeline -->
              <div class="border-t border-slate-800/80 pt-3">
                <div class="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Incident Timeline ({{ inc.events.length }})
                </div>
                <ol class="space-y-2 border-l border-slate-800 pl-4 ml-1.5">
                  @for (ev of inc.events; track ev.id) {
                    <li class="relative text-xs">
                      <span
                        class="absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full border-2 border-surface-900"
                        [class]="eventDotClass(ev.eventType)"
                      ></span>
                      <div class="flex flex-wrap items-baseline gap-2">
                        <span class="font-mono text-[10px] font-semibold uppercase text-slate-400">{{ ev.eventType }}</span>
                        <span class="font-mono text-[10px] text-slate-500">{{ ev.createdAt | date:'MMM d, HH:mm:ss' }}</span>
                      </div>
                      <p class="mt-0.5 text-slate-200">{{ ev.message }}</p>
                    </li>
                  }
                </ol>

                <!-- Add timeline note -->
                <div class="mt-3 flex items-center gap-2">
                  <input
                    type="text"
                    [ngModel]="noteDrafts()[inc.id] || ''"
                    (ngModelChange)="setNoteDraft(inc.id, $event)"
                    (keyup.enter)="submitNote(inc)"
                    placeholder="Post an investigation update to timeline..."
                    class="flex-1 rounded-lg border border-slate-800 bg-surface-950 px-3 py-1.5 text-xs text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    (click)="submitNote(inc)"
                    [disabled]="!(noteDrafts()[inc.id] || '').trim()"
                    class="rounded-lg border border-slate-700 bg-surface-950 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-40"
                  >
                    Add Update
                  </button>
                </div>
              </div>
            </div>
          }
        </div>
      }
    </div>
  `,
})
export class IncidentsComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly sse = inject(SseService);

  readonly loading = signal(true);
  readonly incidents = signal<IncidentView[]>([]);
  readonly statusFilter = signal<string>('ALL');
  readonly noteDrafts = signal<Record<string, string>>({});

  readonly filtered = computed(() => {
    const f = this.statusFilter();
    return this.incidents().filter((i) => f === 'ALL' || i.status === f);
  });

  constructor() {
    effect(() => {
      const ev = this.sse.latestIncident();
      if (ev) {
        this.loadIncidents();
      }
    });
  }

  ngOnInit(): void {
    this.loadIncidents();
  }

  loadIncidents(): void {
    this.api.listIncidents().subscribe({
      next: (list) => {
        this.incidents.set(list);
        this.loading.set(false);
      },
      error: () => this.loading.set(false),
    });
  }

  acknowledge(inc: IncidentView): void {
    this.api.acknowledgeIncident(inc.id).subscribe({
      next: (updated) => this.replaceIncident(updated),
    });
  }

  resolve(inc: IncidentView): void {
    this.api.resolveIncident(inc.id).subscribe({
      next: (updated) => this.replaceIncident(updated),
    });
  }

  setNoteDraft(id: string, val: string): void {
    this.noteDrafts.update((d) => ({ ...d, [id]: val }));
  }

  submitNote(inc: IncidentView): void {
    const text = (this.noteDrafts()[inc.id] || '').trim();
    if (!text) return;
    this.api.addIncidentNote(inc.id, text).subscribe({
      next: (updated) => {
        this.replaceIncident(updated);
        this.setNoteDraft(inc.id, '');
      },
    });
  }

  formatDuration(seconds: number): string {
    if (seconds < 60) return `${seconds}s`;
    const mins = Math.floor(seconds / 60);
    if (mins < 60) return `${mins}m ${seconds % 60}s`;
    const hrs = Math.floor(mins / 60);
    return `${hrs}h ${mins % 60}m`;
  }

  eventDotClass(type: string): string {
    switch (type) {
      case 'OPENED': return 'bg-rose-500';
      case 'REGION_CONFIRMED': return 'bg-rose-400';
      case 'ACKNOWLEDGED': return 'bg-amber-400';
      case 'RESOLVED': return 'bg-emerald-400';
      default: return 'bg-cyan-400';
    }
  }

  private replaceIncident(updated: IncidentView): void {
    this.incidents.update((list) => list.map((i) => (i.id === updated.id ? updated : i)));
  }
}
