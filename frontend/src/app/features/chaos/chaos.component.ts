import { Component, OnInit, effect, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { ApiService } from '../../core/services/api.service';
import { AuthService } from '../../core/services/auth.service';
import { SseService } from '../../core/services/sse.service';
import { ChaosConfig, ChaosMode, WebhookSinkRecord } from '../../core/models/api.models';

@Component({
  selector: 'up-chaos-lab',
  standalone: true,
  imports: [DatePipe, RouterLink],
  template: `
    <div class="mx-auto max-w-6xl space-y-6">
      <!-- Hero Banner -->
      <div class="rounded-2xl border border-amber-500/30 bg-gradient-to-br from-amber-500/10 via-surface-900 to-surface-900 p-6">
        <div class="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div class="space-y-1.5">
            <div class="inline-flex items-center gap-2 rounded-full border border-amber-500/30 bg-amber-500/15 px-3 py-0.5 text-[11px] font-semibold text-amber-300">
              🧪 INTERACTIVE CHAOS ENGINEERING LAB
            </div>
            <h1 class="text-2xl font-bold tracking-tight text-white">Simulate Outages &amp; Watch UptimePulse React Live</h1>
            <p class="max-w-2xl text-sm text-slate-300">
              Click any fault-injection preset below to inject HTTP 500s, latency spikes, or corrupted JSON into the built-in
              <span class="font-mono text-amber-200">Checkout API</span> &amp; <span class="font-mono text-amber-200">Payments Service</span> targets.
              Regional workers immediately re-probe, trigger the incident state machine, dispatch an HMAC-SHA256 webhook, and update the public status page.
            </p>
          </div>
          <a
            [routerLink]="['/status', auth.workspace()?.slug || 'acme-corp']"
            target="_blank"
            class="shrink-0 rounded-xl border border-cyan-500/40 bg-cyan-500/15 px-4 py-2.5 text-xs font-semibold text-cyan-200 transition hover:bg-cyan-500/25"
          >
            Open Live Status Page ↗
          </a>
        </div>

        <!-- One-Click Scenario Buttons -->
        <div class="mt-5 flex flex-wrap gap-2.5">
          <button
            type="button"
            (click)="applyPreset('checkout-outage')"
            [disabled]="busy()"
            class="rounded-xl border border-rose-500/40 bg-rose-500/15 px-4 py-2 text-xs font-semibold text-rose-200 transition hover:bg-rose-500/25 disabled:opacity-50"
          >
            🔥 Inject 500 Outage (Checkout API)
          </button>
          <button
            type="button"
            (click)="applyPreset('latency-spike')"
            [disabled]="busy()"
            class="rounded-xl border border-amber-500/40 bg-amber-500/15 px-4 py-2 text-xs font-semibold text-amber-200 transition hover:bg-amber-500/25 disabled:opacity-50"
          >
            🐢 Inject 1.45s Latency Spike (Degraded)
          </button>
          <button
            type="button"
            (click)="applyPreset('bad-json')"
            [disabled]="busy()"
            class="rounded-xl border border-purple-500/40 bg-purple-500/15 px-4 py-2 text-xs font-semibold text-purple-200 transition hover:bg-purple-500/25 disabled:opacity-50"
          >
            🧬 Corrupt JSON Assertion (ok: false)
          </button>
          <button
            type="button"
            (click)="applyPreset('flapping')"
            [disabled]="busy()"
            class="rounded-xl border border-sky-500/40 bg-sky-500/15 px-4 py-2 text-xs font-semibold text-sky-200 transition hover:bg-sky-500/25 disabled:opacity-50"
          >
            🔀 Flapping Mode (Anti-Flapping Demo)
          </button>
          <button
            type="button"
            (click)="applyPreset('all-healthy')"
            [disabled]="busy()"
            class="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50"
          >
            ✓ Restore All Healthy
          </button>
        </div>

        @if (statusToast()) {
          <div class="mt-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
            {{ statusToast() }}
          </div>
        }
      </div>

      <!-- Per-Target Fine-Grained Controls -->
      <div class="grid grid-cols-1 gap-4 md:grid-cols-2">
        @for (cfg of configs(); track cfg.targetName) {
          <div class="rounded-2xl border border-slate-800 bg-surface-900 p-5 space-y-4">
            <div class="flex items-center justify-between">
              <div>
                <h2 class="text-base font-semibold capitalize text-white">{{ cfg.targetName }} Chaos Target</h2>
                <div class="font-mono text-[11px] text-slate-400">
                  /api/v1/chaos/{{ cfg.targetName === 'checkout' ? 'target' : cfg.targetName }}
                </div>
              </div>
              <span
                class="rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-semibold"
                [class]="modeBadgeClass(cfg.mode)"
              >
                {{ cfg.mode }}
              </span>
            </div>

            <div class="grid grid-cols-3 gap-1.5">
              @for (m of modes; track m) {
                <button
                  type="button"
                  (click)="setTargetMode(cfg, m)"
                  class="rounded-lg border px-2 py-1.5 font-mono text-[11px] transition"
                  [class]="cfg.mode === m
                    ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-200 font-semibold'
                    : 'border-slate-800 bg-surface-950 text-slate-400 hover:border-slate-700 hover:text-white'"
                >
                  {{ m }}
                </button>
              }
            </div>

            <div class="space-y-1.5">
              <div class="flex items-center justify-between text-xs">
                <span class="text-slate-400">Artificial Latency Injection</span>
                <span class="font-mono font-semibold text-cyan-300">{{ cfg.artificialLatencyMs }} ms</span>
              </div>
              <input
                type="range"
                min="0"
                max="3000"
                step="50"
                [value]="cfg.artificialLatencyMs"
                (change)="setTargetLatency(cfg, +$any($event.target).value)"
                class="w-full accent-emerald-500"
              />
            </div>
          </div>
        }
      </div>

      <!-- Live HMAC-SHA256 Verified Webhook Sink -->
      <div class="rounded-2xl border border-slate-800 bg-surface-900 overflow-hidden">
        <div class="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <div>
            <h2 class="text-sm font-semibold text-white">Live HMAC-SHA256 Alert Webhook Sink</h2>
            <p class="text-xs text-slate-400">
              Receives outbound alerts at <span class="font-mono text-slate-300">POST /api/v1/chaos/webhook-sink</span> and verifies <span class="font-mono text-slate-300">X-UptimePulse-Signature</span>
            </p>
          </div>
          <span class="font-mono text-xs text-slate-400">{{ webhooks().length }} captured</span>
        </div>

        @if (webhooks().length === 0) {
          <div class="p-8 text-center text-xs text-slate-500">
            No alerts received yet. Trigger an outage above or click "Send Test Alert" on the Alert Channels page to watch signed webhooks arrive live.
          </div>
        } @else {
          <div class="divide-y divide-slate-800/80">
            @for (wh of webhooks(); track wh.receivedAt + wh.eventType) {
              <div class="p-4 space-y-2">
                <div class="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div class="flex items-center gap-2">
                    <span
                      class="rounded px-2 py-0.5 font-mono text-[11px] font-semibold"
                      [class]="wh.eventType === 'INCIDENT_OPENED'
                        ? 'bg-rose-500/15 text-rose-300'
                        : wh.eventType === 'INCIDENT_RESOLVED'
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : 'bg-cyan-500/15 text-cyan-300'"
                    >
                      {{ wh.eventType }}
                    </span>
                    <span
                      class="rounded border px-2 py-0.5 font-mono text-[10px]"
                      [class]="wh.signatureValid
                        ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                        : 'border-rose-500/30 bg-rose-500/10 text-rose-300'"
                    >
                      {{ wh.signatureValid ? '✓ HMAC-SHA256 VERIFIED' : '✕ INVALID SIGNATURE' }}
                    </span>
                  </div>
                  <span class="font-mono text-[11px] text-slate-500">{{ wh.receivedAt | date:'MMM d, HH:mm:ss' }}</span>
                </div>
                <pre class="overflow-x-auto rounded-lg border border-slate-800 bg-surface-950 p-3 font-mono text-[11px] text-slate-300">{{ formatJson(wh.payload) }}</pre>
              </div>
            }
          </div>
        }
      </div>
    </div>
  `,
})
export class ChaosComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly sse = inject(SseService);
  readonly auth = inject(AuthService);

  readonly modes: ChaosMode[] = ['HEALTHY', 'DEGRADED', 'OUTAGE_500', 'OUTAGE_503', 'BAD_BODY', 'FLAPPING'];
  readonly configs = signal<ChaosConfig[]>([]);
  readonly webhooks = signal<WebhookSinkRecord[]>([]);
  readonly busy = signal(false);
  readonly statusToast = signal<string | null>(null);

  constructor() {
    effect(() => {
      const liveWh = this.sse.latestChaosWebhook();
      if (!liveWh) return;
      this.loadState();
    });
  }

  ngOnInit(): void {
    this.loadState();
  }

  loadState(): void {
    this.api.getChaosState().subscribe({
      next: (st) => {
        this.configs.set(st.configs);
        this.webhooks.set(st.webhooks);
      },
    });
  }

  applyPreset(preset: string): void {
    this.busy.set(true);
    this.api.applyChaosPreset(preset).subscribe({
      next: (st) => {
        this.configs.set(st.configs);
        this.webhooks.set(st.webhooks);
        this.busy.set(false);
        this.statusToast.set(
          `Applied preset "${preset}" and triggered immediate probes across eu-central, us-east, and ap-south.`
        );
      },
      error: () => this.busy.set(false),
    });
  }

  setTargetMode(cfg: ChaosConfig, mode: ChaosMode): void {
    const latency = mode === 'DEGRADED' ? Math.max(cfg.artificialLatencyMs, 1200) : mode === 'HEALTHY' ? 35 : cfg.artificialLatencyMs;
    this.api.updateChaosConfig(cfg.targetName, mode, latency, true).subscribe({
      next: (updated) => {
        this.configs.update((list) => list.map((c) => (c.targetName === updated.targetName ? updated : c)));
        this.statusToast.set(`Updated ${updated.targetName} → ${updated.mode} (${updated.artificialLatencyMs}ms) and triggered workers.`);
      },
    });
  }

  setTargetLatency(cfg: ChaosConfig, latencyMs: number): void {
    this.api.updateChaosConfig(cfg.targetName, cfg.mode, latencyMs, true).subscribe({
      next: (updated) => {
        this.configs.update((list) => list.map((c) => (c.targetName === updated.targetName ? updated : c)));
      },
    });
  }

  modeBadgeClass(mode: ChaosMode): string {
    switch (mode) {
      case 'HEALTHY': return 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300';
      case 'DEGRADED':
      case 'FLAPPING':
        return 'border-amber-500/30 bg-amber-500/10 text-amber-300';
      default:
        return 'border-rose-500/30 bg-rose-500/10 text-rose-300';
    }
  }

  formatJson(raw: string): string {
    try {
      return JSON.stringify(JSON.parse(raw), null, 2);
    } catch {
      return raw;
    }
  }
}
