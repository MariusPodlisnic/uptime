import { Component, OnInit, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ApiService } from '../../core/services/api.service';
import { AlertChannelType, AlertChannelView, AlertDeliveryView } from '../../core/models/api.models';

@Component({
  selector: 'up-alerts',
  standalone: true,
  imports: [DatePipe, ReactiveFormsModule],
  template: `
    <div class="mx-auto max-w-6xl space-y-6">
      <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 class="text-2xl font-bold tracking-tight text-white">Alert Channels</h1>
          <p class="text-sm text-slate-400">
            Outbound HMAC-SHA256 signed Webhooks, Discord embeds, and SRE email alerts triggered on incident transitions
          </p>
        </div>
        <button
          type="button"
          (click)="showForm.set(!showForm())"
          class="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
        >
          {{ showForm() ? 'Close Form' : '+ New Alert Channel' }}
        </button>
      </div>

      <!-- Create Channel Form -->
      @if (showForm()) {
        <form
          [formGroup]="form"
          (ngSubmit)="createChannel()"
          class="rounded-2xl border border-slate-700 bg-surface-900 p-5 space-y-4"
        >
          <h2 class="text-sm font-semibold text-white">Add Notification Destination</h2>
          <div class="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label class="mb-1 block text-xs text-slate-300">Channel Name</label>
              <input
                formControlName="name"
                placeholder="e.g. #sre-alerts Discord"
                class="w-full rounded-lg border border-slate-700 bg-surface-950 px-3 py-2 text-sm text-white focus:border-emerald-500 focus:outline-none"
              />
            </div>
            <div>
              <label class="mb-1 block text-xs text-slate-300">Type</label>
              <select
                formControlName="type"
                class="w-full rounded-lg border border-slate-700 bg-surface-950 px-3 py-2 text-sm text-white focus:border-emerald-500 focus:outline-none"
              >
                <option value="WEBHOOK">Webhook (HMAC-SHA256 Signed)</option>
                <option value="DISCORD">Discord Webhook</option>
                <option value="EMAIL">Email Notification</option>
              </select>
            </div>
            @if (form.value.type === 'EMAIL') {
              <div>
                <label class="mb-1 block text-xs text-slate-300">Recipient Email</label>
                <input
                  formControlName="target"
                  placeholder="oncall@acme.dev"
                  class="w-full rounded-lg border border-slate-700 bg-surface-950 px-3 py-2 text-sm text-white focus:border-emerald-500 focus:outline-none"
                />
              </div>
            } @else {
              <div>
                <label class="mb-1 block text-xs text-slate-300">
                  {{ form.value.type === 'DISCORD' ? 'Discord Webhook URL' : 'Webhook Endpoint URL' }}
                </label>
                <input
                  formControlName="target"
                  placeholder="https://..."
                  class="w-full rounded-lg border border-slate-700 bg-surface-950 px-3 py-2 font-mono text-sm text-white focus:border-emerald-500 focus:outline-none"
                />
              </div>
            }
          </div>

          @if (form.value.type === 'WEBHOOK') {
            <div>
              <label class="mb-1 block text-xs text-slate-300">HMAC-SHA256 Signing Secret (sent in X-UptimePulse-Signature)</label>
              <input
                formControlName="secret"
                placeholder="whsec_your_signing_secret"
                class="w-full rounded-lg border border-slate-700 bg-surface-950 px-3 py-2 font-mono text-sm text-white focus:border-emerald-500 focus:outline-none"
              />
            </div>
          }

          @if (formError()) {
            <div class="text-xs text-rose-400">{{ formError() }}</div>
          }

          <div class="flex justify-end gap-2">
            <button
              type="button"
              (click)="showForm.set(false)"
              class="rounded-lg border border-slate-700 px-3.5 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              [disabled]="form.invalid"
              class="rounded-lg bg-emerald-500 px-4 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-40"
            >
              Save Channel
            </button>
          </div>
        </form>
      }

      <!-- Channels List -->
      <div class="space-y-4">
        @for (ch of channels(); track ch.id) {
          <div class="rounded-2xl border border-slate-800 bg-surface-900 p-5 space-y-4">
            <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div class="space-y-1">
                <div class="flex items-center gap-2.5">
                  <span
                    class="rounded-md px-2 py-0.5 font-mono text-[10px] font-semibold"
                    [class]="ch.type === 'WEBHOOK'
                      ? 'bg-cyan-500/15 text-cyan-300'
                      : ch.type === 'DISCORD'
                        ? 'bg-indigo-500/20 text-indigo-300'
                        : 'bg-emerald-500/15 text-emerald-300'"
                  >
                    {{ ch.type }}
                  </span>
                  <h3 class="text-base font-semibold text-white">{{ ch.name }}</h3>
                  <span
                    class="rounded-full px-2 py-0.5 text-[10px] font-medium"
                    [class]="ch.enabled ? 'bg-emerald-500/10 text-emerald-300' : 'bg-slate-800 text-slate-400'"
                  >
                    {{ ch.enabled ? 'Enabled' : 'Disabled' }}
                  </span>
                </div>
                <div class="font-mono text-xs text-slate-400">
                  {{ configSummary(ch) }}
                </div>
              </div>

              <div class="flex items-center gap-2">
                <button
                  type="button"
                  (click)="sendTest(ch)"
                  [disabled]="testingId() === ch.id"
                  class="rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-3 py-1.5 text-xs font-semibold text-cyan-300 hover:bg-cyan-500/20 disabled:opacity-50"
                >
                  {{ testingId() === ch.id ? 'Sending...' : 'Send Test Alert' }}
                </button>
                <button
                  type="button"
                  (click)="toggleEnabled(ch)"
                  class="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
                >
                  {{ ch.enabled ? 'Disable' : 'Enable' }}
                </button>
                <button
                  type="button"
                  (click)="deleteChannel(ch)"
                  class="rounded-lg border border-slate-800 px-2.5 py-1.5 text-xs text-slate-500 hover:border-rose-500/40 hover:text-rose-300"
                >
                  Delete
                </button>
              </div>
            </div>

            @if (lastTestResult()[ch.id]; as testRes) {
              <div
                class="rounded-xl border px-3.5 py-2 text-xs"
                [class]="testRes.success
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                  : 'border-rose-500/30 bg-rose-500/10 text-rose-200'"
              >
                Test delivery: <strong>{{ testRes.success ? 'SUCCEEDED' : 'FAILED' }}</strong>
                @if (testRes.responseStatus) {
                  <span> (HTTP {{ testRes.responseStatus }})</span>
                }
                @if (testRes.errorMessage) {
                  <span> — {{ testRes.errorMessage }}</span>
                }
              </div>
            }

            <!-- Recent Deliveries -->
            @if (ch.recentDeliveries.length > 0) {
              <div class="border-t border-slate-800/80 pt-3">
                <div class="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Recent Deliveries
                </div>
                <div class="space-y-1.5">
                  @for (d of ch.recentDeliveries.slice(0, 5); track d.id) {
                    <div class="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface-950 px-3 py-1.5 font-mono text-[11px]">
                      <div class="flex items-center gap-2">
                        <span [class]="d.success ? 'text-emerald-400' : 'text-rose-400'">
                          {{ d.success ? '✓' : '✕' }}
                        </span>
                        <span class="text-slate-200">{{ d.eventType }}</span>
                        @if (d.responseStatus) {
                          <span class="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300">HTTP {{ d.responseStatus }}</span>
                        }
                        @if (d.errorMessage) {
                          <span class="font-sans text-rose-300">{{ d.errorMessage }}</span>
                        }
                      </div>
                      <span class="text-slate-500">{{ d.deliveredAt | date:'MMM d, HH:mm:ss' }}</span>
                    </div>
                  }
                </div>
              </div>
            }
          </div>
        }
      </div>
    </div>
  `,
})
export class AlertsComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly fb = inject(FormBuilder);

  readonly channels = signal<AlertChannelView[]>([]);
  readonly showForm = signal(false);
  readonly formError = signal<string | null>(null);
  readonly testingId = signal<string | null>(null);
  readonly lastTestResult = signal<Record<string, AlertDeliveryView>>({});

  readonly form = this.fb.nonNullable.group({
    name: ['', Validators.required],
    type: ['WEBHOOK' as AlertChannelType, Validators.required],
    target: ['', Validators.required],
    secret: ['whsec_uptimepulse_secret'],
  });

  ngOnInit(): void {
    this.loadChannels();
  }

  loadChannels(): void {
    this.api.listAlertChannels().subscribe({
      next: (list) => this.channels.set(list),
    });
  }

  createChannel(): void {
    if (this.form.invalid) return;
    this.formError.set(null);
    const { name, type, target, secret } = this.form.getRawValue();
    const config: Record<string, unknown> =
      type === 'EMAIL'
        ? { email: target.trim() }
        : type === 'DISCORD'
          ? { webhookUrl: target.trim() }
          : { url: target.trim(), secret: secret.trim() || 'whsec_uptimepulse_default' };

    this.api.createAlertChannel({ name: name.trim(), type, config, enabled: true }).subscribe({
      next: (created) => {
        this.channels.update((list) => [created, ...list]);
        this.showForm.set(false);
        this.form.reset({ name: '', type: 'WEBHOOK', target: '', secret: 'whsec_uptimepulse_secret' });
      },
      error: (err) => this.formError.set(err?.error?.message || 'Unable to create channel'),
    });
  }

  toggleEnabled(ch: AlertChannelView): void {
    this.api
      .updateAlertChannel(ch.id, {
        name: ch.name,
        type: ch.type,
        config: ch.config,
        enabled: !ch.enabled,
      })
      .subscribe({
        next: (updated) => this.channels.update((l) => l.map((x) => (x.id === updated.id ? updated : x))),
      });
  }

  sendTest(ch: AlertChannelView): void {
    this.testingId.set(ch.id);
    this.api.testAlertChannel(ch.id).subscribe({
      next: (delivery) => {
        this.testingId.set(null);
        this.lastTestResult.update((m) => ({ ...m, [ch.id]: delivery }));
        this.loadChannels();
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
    return `${ch.config['url'] ?? ''} (HMAC-SHA256 signed)`;
  }
}
