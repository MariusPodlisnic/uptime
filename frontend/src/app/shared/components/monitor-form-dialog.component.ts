import { Component, inject, signal } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { FormArray, FormBuilder, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MonitorPayload, MonitorProtocol, MonitorView } from '../../core/models/api.models';

export interface MonitorDialogData {
  monitor?: MonitorView;
}

const ALL_REGIONS = [
  { id: 'eu-central', label: 'EU Central (Frankfurt)' },
  { id: 'us-east', label: 'US East (Virginia)' },
  { id: 'ap-south', label: 'AP South (Mumbai)' },
];

@Component({
  selector: 'up-monitor-form-dialog',
  standalone: true,
  imports: [ReactiveFormsModule],
  template: `
    <div class="w-[680px] max-w-[95vw] max-h-[90vh] overflow-y-auto rounded-2xl border border-slate-700/80 bg-surface-900 shadow-2xl">
      <div class="sticky top-0 z-10 flex items-center justify-between border-b border-slate-800 bg-surface-900/95 px-6 py-4 backdrop-blur">
        <div>
          <h2 class="text-lg font-semibold text-white">
            {{ isEdit ? 'Edit Monitor & Assertions' : 'Register New Endpoint Monitor' }}
          </h2>
          <p class="text-xs text-slate-400">Configure multi-region probes, custom headers, and SLA assertions</p>
        </div>
        <button
          type="button"
          (click)="close()"
          class="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
        >
          ✕
        </button>
      </div>

      <form [formGroup]="form" (ngSubmit)="submit()" class="space-y-5 p-6">
        <!-- Name & Protocol -->
        <div class="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div class="sm:col-span-2">
            <label class="mb-1.5 block text-xs font-medium text-slate-300">Monitor Name</label>
            <input
              formControlName="name"
              placeholder="e.g. Checkout API"
              class="w-full rounded-lg border border-slate-700 bg-surface-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
            />
          </div>
          <div>
            <label class="mb-1.5 block text-xs font-medium text-slate-300">Protocol</label>
            <div class="grid grid-cols-2 gap-1 rounded-lg border border-slate-700 bg-surface-950 p-1">
              @for (proto of ['HTTP', 'TCP']; track proto) {
                <button
                  type="button"
                  (click)="setProtocol(proto)"
                  class="rounded-md py-1.5 text-xs font-semibold transition"
                  [class]="form.value.protocol === proto ? 'bg-emerald-500 text-slate-950' : 'text-slate-400 hover:text-white'"
                >
                  {{ proto }}
                </button>
              }
            </div>
          </div>
        </div>

        <!-- Method + URL -->
        <div class="grid grid-cols-1 gap-4 sm:grid-cols-4">
          @if (form.value.protocol === 'HTTP') {
            <div>
              <label class="mb-1.5 block text-xs font-medium text-slate-300">HTTP Method</label>
              <select
                formControlName="method"
                class="w-full rounded-lg border border-slate-700 bg-surface-950 px-3 py-2 text-sm text-white focus:border-emerald-500 focus:outline-none"
              >
                <option value="GET">GET</option>
                <option value="HEAD">HEAD</option>
                <option value="POST">POST</option>
                <option value="PUT">PUT</option>
              </select>
            </div>
          }
          <div [class]="form.value.protocol === 'HTTP' ? 'sm:col-span-3' : 'sm:col-span-4'">
            <label class="mb-1.5 block text-xs font-medium text-slate-300">
              {{ form.value.protocol === 'HTTP' ? 'Target URL (HTTP/HTTPS)' : 'TCP Target (host:port)' }}
            </label>
            <input
              formControlName="url"
              [placeholder]="form.value.protocol === 'HTTP' ? 'https://api.example.com/health' : 'redis:6379'"
              class="w-full rounded-lg border border-slate-700 bg-surface-950 px-3 py-2 font-mono text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
            />
          </div>
        </div>

        <!-- Schedule & Timeout -->
        <div class="grid grid-cols-2 gap-4 sm:grid-cols-3">
          <div>
            <label class="mb-1.5 block text-xs font-medium text-slate-300">Check Interval (sec)</label>
            <input
              type="number"
              formControlName="intervalSeconds"
              min="10"
              max="3600"
              class="w-full rounded-lg border border-slate-700 bg-surface-950 px-3 py-2 font-mono text-sm text-white focus:border-emerald-500 focus:outline-none"
            />
          </div>
          <div>
            <label class="mb-1.5 block text-xs font-medium text-slate-300">Timeout (ms)</label>
            <input
              type="number"
              formControlName="timeoutMs"
              min="500"
              max="30000"
              class="w-full rounded-lg border border-slate-700 bg-surface-950 px-3 py-2 font-mono text-sm text-white focus:border-emerald-500 focus:outline-none"
            />
          </div>
          <div class="col-span-2 sm:col-span-1">
            <label class="mb-1.5 block text-xs font-medium text-slate-300">Max Latency SLA (ms)</label>
            <input
              type="number"
              formControlName="maxLatencyMs"
              placeholder="400"
              class="w-full rounded-lg border border-slate-700 bg-surface-950 px-3 py-2 font-mono text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
            />
          </div>
        </div>

        <!-- Regions -->
        <div>
          <label class="mb-2 block text-xs font-medium text-slate-300">Distributed Probe Worker Regions</label>
          <div class="grid grid-cols-1 gap-2 sm:grid-cols-3">
            @for (reg of availableRegions; track reg.id) {
              <button
                type="button"
                (click)="toggleRegion(reg.id)"
                class="flex items-center justify-between rounded-lg border px-3 py-2 text-left text-xs transition"
                [class]="isRegionSelected(reg.id)
                  ? 'border-emerald-500/60 bg-emerald-500/10 text-emerald-200'
                  : 'border-slate-800 bg-surface-950 text-slate-400 hover:border-slate-700'"
              >
                <div>
                  <div class="font-mono font-semibold">{{ reg.id }}</div>
                  <div class="text-[10px] opacity-75">{{ reg.label }}</div>
                </div>
                <span class="text-sm">{{ isRegionSelected(reg.id) ? '✓' : '+' }}</span>
              </button>
            }
          </div>
        </div>

        <!-- HTTP Assertions -->
        @if (form.value.protocol === 'HTTP') {
          <div class="rounded-xl border border-slate-800 bg-surface-950/70 p-4 space-y-4">
            <div class="flex items-center justify-between">
              <h3 class="text-xs font-semibold uppercase tracking-wider text-emerald-400">Assertion Builder</h3>
              <span class="text-[11px] text-slate-500">All configured assertions must pass</span>
            </div>

            <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label class="mb-1 block text-xs text-slate-400">Expected HTTP Status</label>
                <input
                  type="number"
                  formControlName="expectedStatus"
                  placeholder="200"
                  class="w-full rounded-lg border border-slate-700 bg-surface-900 px-3 py-1.5 font-mono text-sm text-white focus:border-emerald-500 focus:outline-none"
                />
              </div>
              <div>
                <label class="mb-1 block text-xs text-slate-400">Response Body Contains</label>
                <input
                  formControlName="bodySubstring"
                  placeholder="e.g. healthy"
                  class="w-full rounded-lg border border-slate-700 bg-surface-900 px-3 py-1.5 font-mono text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
                />
              </div>
              <div>
                <label class="mb-1 block text-xs text-slate-400">JSON Dot-Path Key</label>
                <input
                  formControlName="jsonKey"
                  placeholder="e.g. ok or data.status"
                  class="w-full rounded-lg border border-slate-700 bg-surface-900 px-3 py-1.5 font-mono text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
                />
              </div>
              <div>
                <label class="mb-1 block text-xs text-slate-400">JSON Expected Value</label>
                <input
                  formControlName="jsonExpectedValue"
                  placeholder="e.g. true"
                  class="w-full rounded-lg border border-slate-700 bg-surface-900 px-3 py-1.5 font-mono text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
                />
              </div>
            </div>

            <!-- Custom Headers -->
            <div class="pt-2 border-t border-slate-800/80">
              <div class="mb-2 flex items-center justify-between">
                <span class="text-xs font-medium text-slate-300">Custom HTTP Headers</span>
                <button
                  type="button"
                  (click)="addHeader()"
                  class="rounded-md border border-slate-700 px-2 py-1 text-[11px] font-medium text-slate-300 hover:bg-slate-800"
                >
                  + Add Header
                </button>
              </div>
              <div formArrayName="headers" class="space-y-2">
                @for (ctrl of headersArray.controls; track $index) {
                  <div [formGroupName]="$index" class="flex items-center gap-2">
                    <input
                      formControlName="key"
                      placeholder="Header-Name"
                      class="w-2/5 rounded-lg border border-slate-700 bg-surface-900 px-2.5 py-1.5 font-mono text-xs text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
                    />
                    <input
                      formControlName="value"
                      placeholder="Value"
                      class="flex-1 rounded-lg border border-slate-700 bg-surface-900 px-2.5 py-1.5 font-mono text-xs text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
                    />
                    <button
                      type="button"
                      (click)="removeHeader($index)"
                      class="rounded-lg px-2 py-1.5 text-xs text-slate-400 hover:bg-rose-500/15 hover:text-rose-300"
                    >
                      ✕
                    </button>
                  </div>
                }
              </div>
            </div>
          </div>
        }

        <div class="flex items-center justify-end gap-3 border-t border-slate-800 pt-4">
          <button
            type="button"
            (click)="close()"
            class="rounded-lg border border-slate-700 px-4 py-2 text-sm font-medium text-slate-300 hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            type="submit"
            [disabled]="form.invalid || selectedRegions().length === 0"
            class="rounded-lg bg-emerald-500 px-5 py-2 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-40"
          >
            {{ isEdit ? 'Save Changes' : 'Create Monitor' }}
          </button>
        </div>
      </form>
    </div>
  `,
})
export class MonitorFormDialogComponent {
  private readonly fb = inject(FormBuilder);
  private readonly dialogRef = inject(DialogRef<MonitorPayload | null>);
  private readonly data = inject<MonitorDialogData | null>(DIALOG_DATA, { optional: true });

  readonly availableRegions = ALL_REGIONS;
  readonly isEdit = !!this.data?.monitor;
  readonly selectedRegions = signal<string[]>(
    this.data?.monitor?.regions?.length ? [...this.data.monitor.regions] : ['eu-central', 'us-east', 'ap-south']
  );

  readonly form: FormGroup;

  constructor() {
    const m = this.data?.monitor;
    const headerGroups = Object.entries(m?.headers ?? {}).map(([k, v]) =>
      this.fb.group({ key: [k], value: [v] })
    );

    this.form = this.fb.group({
      name: [m?.name ?? '', [Validators.required, Validators.maxLength(120)]],
      protocol: [m?.protocol ?? ('HTTP' as MonitorProtocol), Validators.required],
      url: [m?.url ?? '', Validators.required],
      method: [m?.method ?? 'GET'],
      intervalSeconds: [m?.intervalSeconds ?? 30, [Validators.required, Validators.min(10)]],
      timeoutMs: [m?.timeoutMs ?? 5000, [Validators.required, Validators.min(500)]],
      expectedStatus: [m ? m.expectedStatus : 200],
      maxLatencyMs: [m ? m.maxLatencyMs : 400],
      bodySubstring: [m?.bodySubstring ?? ''],
      jsonKey: [m?.jsonKey ?? ''],
      jsonExpectedValue: [m?.jsonExpectedValue ?? ''],
      paused: [m?.paused ?? false],
      headers: this.fb.array(headerGroups),
    });
  }

  get headersArray(): FormArray {
    return this.form.get('headers') as FormArray;
  }

  setProtocol(proto: string): void {
    this.form.patchValue({ protocol: proto as MonitorProtocol });
  }

  toggleRegion(regionId: string): void {
    this.selectedRegions.update((curr) =>
      curr.includes(regionId)
        ? curr.length > 1
          ? curr.filter((r) => r !== regionId)
          : curr
        : [...curr, regionId]
    );
  }

  isRegionSelected(regionId: string): boolean {
    return this.selectedRegions().includes(regionId);
  }

  addHeader(): void {
    this.headersArray.push(this.fb.group({ key: [''], value: [''] }));
  }

  removeHeader(index: number): void {
    this.headersArray.removeAt(index);
  }

  close(): void {
    this.dialogRef.close(null);
  }

  submit(): void {
    if (this.form.invalid) return;
    const raw = this.form.getRawValue();
    const headers: Record<string, string> = {};
    for (const h of raw.headers as Array<{ key: string; value: string }>) {
      if (h.key?.trim()) {
        headers[h.key.trim()] = h.value ?? '';
      }
    }

    const payload: MonitorPayload = {
      name: raw.name.trim(),
      protocol: raw.protocol,
      url: raw.url.trim(),
      method: raw.protocol === 'TCP' ? 'TCP' : raw.method,
      headers,
      intervalSeconds: Number(raw.intervalSeconds) || 30,
      timeoutMs: Number(raw.timeoutMs) || 5000,
      expectedStatus: raw.protocol === 'HTTP' && raw.expectedStatus ? Number(raw.expectedStatus) : null,
      maxLatencyMs: raw.maxLatencyMs ? Number(raw.maxLatencyMs) : null,
      bodySubstring: raw.bodySubstring?.trim() || null,
      jsonKey: raw.jsonKey?.trim() || null,
      jsonExpectedValue: raw.jsonExpectedValue?.trim() || null,
      regions: this.selectedRegions(),
      paused: !!raw.paused,
    };

    this.dialogRef.close(payload);
  }
}
