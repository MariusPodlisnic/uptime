import { Component, OnInit, computed, effect, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { FormBuilder, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { ApiService } from '../../core/services/api.service';
import { SseService } from '../../core/services/sse.service';
import {
  AlertChannelType,
  AlertChannelView,
  AlertDeliveryView,
  IncidentView,
  WebhookSinkRecord,
} from '../../core/models/api.models';
import { StatusBadgeComponent } from '../../shared/components/status-badge.component';

@Component({
  selector: 'up-alerting',
  standalone: true,
  imports: [DatePipe, RouterLink, FormsModule, ReactiveFormsModule, StatusBadgeComponent],
  template: `
    <div class="mx-auto max-w-6xl space-y-6">
      <!-- Clean Header + 2-Tab Switcher -->
      <div class="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 class="text-2xl font-bold tracking-tight text-white">Alerting</h1>
          <p class="mt-0.5 text-sm text-slate-400">
            Manage active incidents and configure Webhook, Discord, or Email alert destinations
          </p>
        </div>

        <div class="inline-flex rounded-xl border border-slate-800 bg-surface-900 p-1 text-xs">
          <button
            type="button"
            (click)="activeTab.set('incidents')"
            class="flex items-center gap-2 rounded-lg px-4 py-2 font-semibold transition"
            [class]="activeTab() === 'incidents' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-white'"
          >
            <span>Incidents</span>
            @if (openIncidentCount() > 0) {
              <span class="rounded-full bg-rose-500 px-1.5 py-0.5 font-mono text-[10px] text-white">
                {{ openIncidentCount() }}
              </span>
            }
          </button>
          <button
            type="button"
            (click)="activeTab.set('channels')"
            class="flex items-center gap-2 rounded-lg px-4 py-2 font-semibold transition"
            [class]="activeTab() === 'channels' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-white'"
          >
            <span>Notification Channels</span>
            <span class="rounded-full bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
              {{ channels().length }}
            </span>
          </button>
        </div>
      </div>

      <!-- TAB 1: INCIDENTS -->
      @if (activeTab() === 'incidents') {
        <div class="space-y-4">
          <div class="flex items-center gap-1.5">
            @for (tab of ['ALL', 'OPEN', 'ACKNOWLEDGED', 'RESOLVED']; track tab) {
              <button
                type="button"
                (click)="incidentFilter.set(tab)"
                class="rounded-lg px-3 py-1.5 text-xs font-medium transition"
                [class]="incidentFilter() === tab ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-white'"
              >
                {{ tab }}
              </button>
            }
          </div>

          @if (filteredIncidents().length === 0) {
            <div class="rounded-2xl border border-slate-800 bg-surface-900/60 p-12 text-center space-y-2">
              <div class="text-sm font-semibold text-emerald-400">No matching incidents</div>
              <p class="text-xs text-slate-400">
                Incidents open automatically after 2+ consecutive multi-region failures and resolve when probes recover.
              </p>
            </div>
          } @else {
            <div class="space-y-4">
              @for (inc of filteredIncidents(); track inc.id) {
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
                        <h2 class="text-base font-semibold text-white">{{ inc.title }}</h2>
                      </div>
                      <div class="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                        <a [routerLink]="['/monitors', inc.monitorId]" class="font-medium text-cyan-300 hover:underline">
                          {{ inc.monitorName }}
                        </a>
                        <span>·</span>
                        <span>{{ inc.startedAt | date:'MMM d, HH:mm:ss' }}</span>
                        <span>·</span>
                        <span class="font-mono text-slate-300">{{ formatDuration(inc.durationSeconds) }}</span>
                        @if (inc.affectedRegions.length > 0) {
                          <span>·</span>
                          <span class="font-mono">{{ inc.affectedRegions.join(', ') }}</span>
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

                  <!-- Timeline -->
                  <div class="border-t border-slate-800/80 pt-3">
                    <ol class="space-y-2 border-l border-slate-800 pl-4 ml-1.5">
                      @for (ev of inc.events; track ev.id) {
                        <li class="relative text-xs">
                          <span
                            class="absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full border-2 border-surface-900"
                            [class]="eventDotClass(ev.eventType)"
                          ></span>
                          <span class="font-mono text-[10px] font-semibold uppercase text-slate-400">{{ ev.eventType }}</span>
                          <span class="ml-2 font-mono text-[10px] text-slate-500">{{ ev.createdAt | date:'MMM d, HH:mm:ss' }}</span>
                          <p class="mt-0.5 text-slate-200">{{ ev.message }}</p>
                        </li>
                      }
                    </ol>

                    <div class="mt-3 flex items-center gap-2">
                      <input
                        type="text"
                        [ngModel]="noteDrafts()[inc.id] || ''"
                        (ngModelChange)="setNoteDraft(inc.id, $event)"
                        (keyup.enter)="submitNote(inc)"
                        placeholder="Add a timeline note..."
                        class="flex-1 rounded-lg border border-slate-800 bg-surface-950 px-3 py-1.5 text-xs text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
                      />
                      <button
                        type="button"
                        (click)="submitNote(inc)"
                        [disabled]="!(noteDrafts()[inc.id] || '').trim()"
                        class="rounded-lg border border-slate-700 bg-surface-950 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-40"
                      >
                        Post
                      </button>
                    </div>
                  </div>
                </div>
              }
            </div>
          }
        </div>
      }

      <!-- TAB 2: NOTIFICATION CHANNELS -->
      @if (activeTab() === 'channels') {
        <div class="space-y-5">
          <div class="flex justify-end">
            <button
              type="button"
              (click)="showChannelForm.set(!showChannelForm())"
              class="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
            >
              {{ showChannelForm() ? 'Cancel' : '+ Add Alert Channel' }}
            </button>
          </div>

          @if (showChannelForm()) {
            <form
              [formGroup]="channelForm"
              (ngSubmit)="createChannel()"
              class="rounded-2xl border border-slate-700 bg-surface-900 p-5 space-y-4"
            >
              <h2 class="text-sm font-semibold text-white">New Notification Channel</h2>
              <div class="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label class="mb-1 block text-xs text-slate-300">Name</label>
                  <input
                    formControlName="name"
                    placeholder="e.g. Ops Discord"
                    class="w-full rounded-lg border border-slate-700 bg-surface-950 px-3 py-2 text-sm text-white focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label class="mb-1 block text-xs text-slate-300">Type</label>
                  <select
                    formControlName="type"
                    class="w-full rounded-lg border border-slate-700 bg-surface-950 px-3 py-2 text-sm text-white focus:border-emerald-500 focus:outline-none"
                  >
                    <option value="WEBHOOK">Webhook (HMAC-SHA256)</option>
                    <option value="DISCORD">Discord Webhook</option>
                    <option value="EMAIL">Email</option>
                  </select>
                </div>
                <div>
                  <label class="mb-1 block text-xs text-slate-300">
                    {{ channelForm.value.type === 'EMAIL' ? 'Email Address' : 'Webhook URL' }}
                  </label>
                  <input
                    formControlName="target"
                    [placeholder]="channelForm.value.type === 'EMAIL' ? 'oncall@acme.dev' : 'https://...'"
                    class="w-full rounded-lg border border-slate-700 bg-surface-950 px-3 py-2 font-mono text-sm text-white focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              </div>

              @if (channelForm.value.type === 'WEBHOOK') {
                <div>
                  <label class="mb-1 block text-xs text-slate-300">HMAC-SHA256 Secret</label>
                  <input
                    formControlName="secret"
                    class="w-full rounded-lg border border-slate-700 bg-surface-950 px-3 py-2 font-mono text-sm text-white focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              }

              @if (channelError()) {
                <div class="text-xs text-rose-400">{{ channelError() }}</div>
              }

              <div class="flex justify-end">
                <button
                  type="submit"
                  [disabled]="channelForm.invalid"
                  class="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-40"
                >
                  Save Channel
                </button>
              </div>
            </form>
          }

          <div class="space-y-3.5">
            @for (ch of channels(); track ch.id) {
              <div class="rounded-2xl border border-slate-800 bg-surface-900/90 p-5 space-y-3">
                <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div class="space-y-1">
                    <div class="flex items-center gap-2">
                      <span
                        class="rounded px-2 py-0.5 font-mono text-[10px] font-semibold"
                        [class]="ch.type === 'WEBHOOK'
                          ? 'bg-cyan-500/15 text-cyan-300'
                          : ch.type === 'DISCORD'
                            ? 'bg-indigo-500/20 text-indigo-300'
                            : 'bg-emerald-500/15 text-emerald-300'"
                      >
                        {{ ch.type }}
                      </span>
                      <h3 class="text-sm font-semibold text-white">{{ ch.name }}</h3>
                      <span
                        class="rounded-full px-2 py-0.5 text-[10px]"
                        [class]="ch.enabled ? 'bg-emerald-500/10 text-emerald-300' : 'bg-slate-800 text-slate-400'"
                      >
                        {{ ch.enabled ? 'Active' : 'Disabled' }}
                      </span>
                    </div>
                    <div class="font-mono text-xs text-slate-400">{{ configSummary(ch) }}</div>
                  </div>

                  <div class="flex items-center gap-2">
                    <button
                      type="button"
                      (click)="sendTest(ch)"
                      [disabled]="testingId() === ch.id"
                      class="rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-3 py-1.5 text-xs font-medium text-cyan-300 hover:bg-cyan-500/20 disabled:opacity-50"
                    >
                      {{ testingId() === ch.id ? 'Sending...' : 'Send Test' }}
                    </button>
                    <button
                      type="button"
                      (click)="toggleChannel(ch)"
                      class="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
                    >
                      {{ ch.enabled ? 'Disable' : 'Enable' }}
                    </button>
                    <button
                      type="button"
                      (click)="deleteChannel(ch)"
                      class="rounded-lg px-2 py-1.5 text-xs text-slate-500 hover:bg-rose-500/10 hover:text-rose-300"
                    >
                      ✕
                    </button>
                  </div>
                </div>

                @if (lastTestResult()[ch.id]; as res) {
                  <div
                    class="rounded-lg border px-3 py-2 text-xs"
                    [class]="res.success
                      ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                      : 'border-rose-500/30 bg-rose-500/10 text-rose-200'"
                  >
                    Test alert: <strong>{{ res.success ? 'Delivered' : 'Failed' }}</strong>
                    @if (res.responseStatus) {
                      <span> (HTTP {{ res.responseStatus }})</span>
                    }
                    @if (res.errorMessage) {
                      <span> — {{ res.errorMessage }}</span>
                    }
                  </div>
                }

                @if (ch.recentDeliveries.length > 0) {
                  <div class="border-t border-slate-800/70 pt-2.5 space-y-1">
                    @for (d of ch.recentDeliveries.slice(0, 3); track d.id) {
                      <div class="flex items-center justify-between font-mono text-[11px] text-slate-400">
                        <span>
                          <span [class]="d.success ? 'text-emerald-400' : 'text-rose-400'">{{ d.success ? '✓' : '✕' }}</span>
                          {{ d.eventType }}
                          @if (d.responseStatus) { · HTTP {{ d.responseStatus }} }
                        </span>
                        <span>{{ d.deliveredAt | date:'MMM d, HH:mm:ss' }}</span>
                      </div>
                    }
                  </div>
                }
              </div>
            }
          </div>

          <!-- Recent Captured Demo Webhook Deliveries (when present) -->
          @if (recentWebhooks().length > 0) {
            <div class="rounded-2xl border border-slate-800 bg-surface-900/80 p-5 space-y-3">
              <div class="flex items-center justify-between">
                <h3 class="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Recent Verified Webhook Payloads ({{ recentWebhooks().length }})
                </h3>
                <a routerLink="/chaos" class="text-xs text-cyan-300 hover:underline">Full Chaos Lab →</a>
              </div>
              <div class="space-y-2">
                @for (wh of recentWebhooks().slice(0, 3); track wh.receivedAt + wh.eventType) {
                  <div class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-surface-950 px-3 py-2 text-xs">
                    <div class="flex items-center gap-2 font-mono">
                      <span class="text-slate-200">{{ wh.eventType }}</span>
                      <span
                        class="rounded px-1.5 py-0.5 text-[10px]"
                        [class]="wh.signatureValid ? 'bg-emerald-500/15 text-emerald-300' : 'bg-rose-500/15 text-rose-300'"
                      >
                        {{ wh.signatureValid ? '✓ HMAC-SHA256 Verified' : '✕ Invalid' }}
                      </span>
                    </div>
                    <span class="font-mono text-[11px] text-slate-500">{{ wh.receivedAt | date:'MMM d, HH:mm:ss' }}</span>
                  </div>
                }
              </div>
            </div>
          }
        </div>
      }
    </div>
  `,
})
export class AlertingComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly sse = inject(SseService);
  private readonly fb = inject(FormBuilder);

  readonly activeTab = signal<'incidents' | 'channels'>('incidents');
  readonly incidents = signal<IncidentView[]>([]);
  readonly incidentFilter = signal<string>('ALL');
  readonly noteDrafts = signal<Record<string, string>>({});

  readonly channels = signal<AlertChannelView[]>([]);
  readonly recentWebhooks = signal<WebhookSinkRecord[]>([]);
  readonly showChannelForm = signal(false);
  readonly channelError = signal<string | null>(null);
  readonly testingId = signal<string | null>(null);
  readonly lastTestResult = signal<Record<string, AlertDeliveryView>>({});

  readonly openIncidentCount = computed(
    () => this.incidents().filter((i) => i.status !== 'RESOLVED').length
  );

  readonly filteredIncidents = computed(() => {
    const f = this.incidentFilter();
    return this.incidents().filter((i) => f === 'ALL' || i.status === f);
  });

  readonly channelForm = this.fb.nonNullable.group({
    name: ['', Validators.required],
    type: ['WEBHOOK' as AlertChannelType, Validators.required],
    target: ['', Validators.required],
    secret: ['whsec_uptimepulse_secret'],
  });

  constructor() {
    effect(() => {
      if (this.sse.latestIncident()) {
        this.loadIncidents();
      }
    });
    effect(() => {
      if (this.sse.latestChaosWebhook()) {
        this.loadWebhooks();
      }
    });
  }

  ngOnInit(): void {
    this.loadIncidents();
    this.loadChannels();
    this.loadWebhooks();
  }

  loadIncidents(): void {
    this.api.listIncidents().subscribe({ next: (list) => this.incidents.set(list) });
  }

  loadChannels(): void {
    this.api.listAlertChannels().subscribe({ next: (list) => this.channels.set(list) });
  }

  loadWebhooks(): void {
    this.api.getChaosState().subscribe({ next: (st) => this.recentWebhooks.set(st.webhooks) });
  }

  acknowledge(inc: IncidentView): void {
    this.api.acknowledgeIncident(inc.id).subscribe({
      next: (u) => this.incidents.update((l) => l.map((x) => (x.id === u.id ? u : x))),
    });
  }

  resolve(inc: IncidentView): void {
    this.api.resolveIncident(inc.id).subscribe({
      next: (u) => this.incidents.update((l) => l.map((x) => (x.id === u.id ? u : x))),
    });
  }

  setNoteDraft(id: string, val: string): void {
    this.noteDrafts.update((d) => ({ ...d, [id]: val }));
  }

  submitNote(inc: IncidentView): void {
    const text = (this.noteDrafts()[inc.id] || '').trim();
    if (!text) return;
    this.api.addIncidentNote(inc.id, text).subscribe({
      next: (u) => {
        this.incidents.update((l) => l.map((x) => (x.id === u.id ? u : x)));
        this.setNoteDraft(inc.id, '');
      },
    });
  }

  createChannel(): void {
    if (this.channelForm.invalid) return;
    this.channelError.set(null);
    const { name, type, target, secret } = this.channelForm.getRawValue();
    const config: Record<string, unknown> =
      type === 'EMAIL'
        ? { email: target.trim() }
        : type === 'DISCORD'
          ? { webhookUrl: target.trim() }
          : { url: target.trim(), secret: secret.trim() || 'whsec_uptimepulse_default' };

    this.api.createAlertChannel({ name: name.trim(), type, config, enabled: true }).subscribe({
      next: (created) => {
        this.channels.update((l) => [created, ...l]);
        this.showChannelForm.set(false);
        this.channelForm.reset({ name: '', type: 'WEBHOOK', target: '', secret: 'whsec_uptimepulse_secret' });
      },
      error: (err) => this.channelError.set(err?.error?.message || 'Unable to create channel'),
    });
  }

  toggleChannel(ch: AlertChannelView): void {
    this.api
      .updateAlertChannel(ch.id, { name: ch.name, type: ch.type, config: ch.config, enabled: !ch.enabled })
      .subscribe({
        next: (u) => this.channels.update((l) => l.map((x) => (x.id === u.id ? u : x))),
      });
  }

  sendTest(ch: AlertChannelView): void {
    this.testingId.set(ch.id);
    this.api.testAlertChannel(ch.id).subscribe({
      next: (d) => {
        this.testingId.set(null);
        this.lastTestResult.update((m) => ({ ...m, [ch.id]: d }));
        this.loadChannels();
        this.loadWebhooks();
      },
      error: () => this.testingId.set(null),
    });
  }

  deleteChannel(ch: AlertChannelView): void {
    if (!confirm(`Delete alert channel "${ch.name}"?`)) return;
    this.api.deleteAlertChannel(ch.id).subscribe({
      next: () => this.channels.update((l) => l.filter((x) => x.id !== ch.id)),
    });
  }

  configSummary(ch: AlertChannelView): string {
    if (ch.type === 'EMAIL') return `mailto:${ch.config['email'] ?? ''}`;
    if (ch.type === 'DISCORD') return String(ch.config['webhookUrl'] ?? '');
    return `${ch.config['url'] ?? ''} (HMAC-SHA256)`;
  }

  formatDuration(seconds: number): string {
    if (seconds < 60) return `${seconds}s`;
    const mins = Math.floor(seconds / 60);
    if (mins < 60) return `${mins}m ${seconds % 60}s`;
    return `${Math.floor(mins / 60)}h ${mins % 60}m`;
  }

  eventDotClass(type: string): string {
    switch (type) {
      case 'OPENED':
      case 'REGION_CONFIRMED':
        return 'bg-rose-500';
      case 'ACKNOWLEDGED':
        return 'bg-amber-400';
      case 'RESOLVED':
        return 'bg-emerald-400';
      default:
        return 'bg-cyan-400';
    }
  }
}
