import { Component, OnInit, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ApiService } from '../../core/services/api.service';
import { AuthService } from '../../core/services/auth.service';
import { ApiKeyView, CreatedApiKeyResponse } from '../../core/models/api.models';

@Component({
  selector: 'up-settings',
  standalone: true,
  imports: [DatePipe, RouterLink, ReactiveFormsModule],
  template: `
    <div class="mx-auto max-w-5xl space-y-6">
      <div>
        <h1 class="text-2xl font-bold tracking-tight text-white">Workspace &amp; API Keys</h1>
        <p class="text-sm text-slate-400">
          Configure multi-tenant public status page routing (slug + custom domain) and headless CI/CD API keys
        </p>
      </div>

      <!-- Workspace Branding & Multi-Tenant Custom Domain -->
      <form
        [formGroup]="wsForm"
        (ngSubmit)="saveWorkspace()"
        class="rounded-2xl border border-slate-800 bg-surface-900 p-6 space-y-4"
      >
        <div class="flex items-center justify-between">
          <div>
            <h2 class="text-base font-semibold text-white">Multi-Tenant Public Status Routing</h2>
            <p class="text-xs text-slate-400">
              Publish at <span class="font-mono text-cyan-300">/status/{{ wsForm.value.slug || 'acme-corp' }}</span> or map a custom domain/subdomain
            </p>
          </div>
          <span class="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 font-mono text-[11px] text-emerald-300">
            {{ auth.workspace()?.plan || 'PRO' }}
          </span>
        </div>

        <div class="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <label class="mb-1.5 block text-xs font-medium text-slate-300">Workspace Name</label>
            <input
              formControlName="name"
              class="w-full rounded-lg border border-slate-700 bg-surface-950 px-3 py-2 text-sm text-white focus:border-emerald-500 focus:outline-none"
            />
          </div>
          <div>
            <label class="mb-1.5 block text-xs font-medium text-slate-300">Public Status Slug</label>
            <input
              formControlName="slug"
              class="w-full rounded-lg border border-slate-700 bg-surface-950 px-3 py-2 font-mono text-sm text-white focus:border-emerald-500 focus:outline-none"
            />
          </div>
          <div>
            <label class="mb-1.5 block text-xs font-medium text-slate-300">Custom Domain (CNAME)</label>
            <input
              formControlName="customDomain"
              placeholder="status.acme.dev"
              class="w-full rounded-lg border border-slate-700 bg-surface-950 px-3 py-2 font-mono text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
            />
          </div>
        </div>

        @if (wsSaved()) {
          <div class="text-xs text-emerald-400">✓ Workspace settings saved.</div>
        }
        @if (wsError()) {
          <div class="text-xs text-rose-400">{{ wsError() }}</div>
        }

        <div class="flex flex-wrap items-center justify-between gap-3">
          @if (auth.workspace()?.customDomain; as domain) {
            <a
              [routerLink]="['/custom-status']"
              [queryParams]="{ host: domain }"
              target="_blank"
              class="rounded-xl border border-cyan-500/35 bg-cyan-500/10 px-3.5 py-2 text-xs font-medium text-cyan-300 transition hover:bg-cyan-500/20"
            >
              Test Custom Domain ({{ domain }}) ↗
            </a>
          } @else {
            <span></span>
          }
          <button
            type="submit"
            [disabled]="wsForm.invalid"
            class="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-40"
          >
            Save Workspace
          </button>
        </div>
      </form>

      <!-- Embeddable Live Status Badge -->
      <div class="rounded-2xl border border-slate-800 bg-surface-900 p-6 space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 class="text-base font-semibold text-white">Embeddable Live Status Badge</h2>
            <p class="text-xs text-slate-400">
              Drop a live, auto-updating SVG badge into your GitHub README or documentation
            </p>
          </div>
          <img
            [src]="badgePreviewUrl()"
            alt="Live Status Badge Preview"
            class="h-[22px] rounded shadow"
          />
        </div>

        <div class="space-y-2.5">
          <div>
            <div class="mb-1 flex items-center justify-between text-[11px] text-slate-400">
              <span>Markdown</span>
              <button
                type="button"
                (click)="copy(badgeMarkdown())"
                class="rounded bg-slate-800 px-2 py-0.5 font-mono text-[10px] text-emerald-300 hover:bg-slate-700"
              >
                Copy Markdown
              </button>
            </div>
            <pre class="overflow-x-auto rounded-lg border border-slate-800 bg-surface-950 p-2.5 font-mono text-[11px] text-slate-300">{{ badgeMarkdown() }}</pre>
          </div>
          <div>
            <div class="mb-1 flex items-center justify-between text-[11px] text-slate-400">
              <span>HTML</span>
              <button
                type="button"
                (click)="copy(badgeHtml())"
                class="rounded bg-slate-800 px-2 py-0.5 font-mono text-[10px] text-cyan-300 hover:bg-slate-700"
              >
                Copy HTML
              </button>
            </div>
            <pre class="overflow-x-auto rounded-lg border border-slate-800 bg-surface-950 p-2.5 font-mono text-[11px] text-slate-300">{{ badgeHtml() }}</pre>
          </div>
        </div>
      </div>

      <!-- Headless CI/CD API Keys -->
      <div class="rounded-2xl border border-slate-800 bg-surface-900 p-6 space-y-5">
        <div>
          <h2 class="text-base font-semibold text-white">Headless CI/CD API Keys</h2>
          <p class="text-xs text-slate-400">
            Authenticate programmatic scripts or GitHub Actions using the <span class="font-mono text-slate-200">X-API-Key</span> HTTP header.
          </p>
        </div>

        <form [formGroup]="keyForm" (ngSubmit)="generateKey()" class="flex flex-col gap-3 sm:flex-row">
          <input
            formControlName="name"
            placeholder="e.g. GitHub Actions Production Deploy"
            class="flex-1 rounded-lg border border-slate-700 bg-surface-950 px-3.5 py-2 text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
          />
          <button
            type="submit"
            [disabled]="keyForm.invalid"
            class="rounded-xl bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-40"
          >
            Generate API Key
          </button>
        </form>

        @if (newlyCreatedKey(); as created) {
          <div class="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4 space-y-2">
            <div class="text-xs font-semibold text-emerald-300">
              API Key Created — copy it now, it will not be shown again!
            </div>
            <div class="flex items-center justify-between gap-2 rounded-lg bg-surface-950 px-3 py-2 font-mono text-xs text-white">
              <span class="break-all">{{ created.plainTextKey }}</span>
              <button
                type="button"
                (click)="copy(created.plainTextKey)"
                class="shrink-0 rounded bg-slate-800 px-2.5 py-1 text-[11px] text-emerald-300 hover:bg-slate-700"
              >
                Copy
              </button>
            </div>
            <pre class="overflow-x-auto rounded-lg bg-surface-950 p-2.5 font-mono text-[11px] text-slate-300">curl -H "X-API-Key: {{ created.plainTextKey }}" http://localhost:8080/api/v1/monitors</pre>
          </div>
        }

        <div class="divide-y divide-slate-800/80 rounded-xl border border-slate-800 bg-surface-950/60">
          @if (keys().length === 0) {
            <div class="p-6 text-center text-xs text-slate-500">No API keys created yet.</div>
          } @else {
            @for (k of keys(); track k.id) {
              <div class="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs">
                <div class="space-y-0.5">
                  <div class="font-medium text-white">{{ k.name }}</div>
                  <div class="font-mono text-[11px] text-slate-400">
                    {{ k.keyPrefix }} · Created {{ k.createdAt | date:'MMM d, y' }}
                    @if (k.lastUsedAt) {
                      · Last used {{ k.lastUsedAt | date:'MMM d, HH:mm' }}
                    }
                  </div>
                </div>
                <button
                  type="button"
                  (click)="revokeKey(k)"
                  class="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-1 text-[11px] font-medium text-rose-300 hover:bg-rose-500/20"
                >
                  Revoke
                </button>
              </div>
            }
          }
        </div>
      </div>
    </div>
  `,
})
export class SettingsComponent implements OnInit {
  private readonly fb = inject(FormBuilder);
  private readonly api = inject(ApiService);
  readonly auth = inject(AuthService);

  readonly keys = signal<ApiKeyView[]>([]);
  readonly newlyCreatedKey = signal<CreatedApiKeyResponse | null>(null);
  readonly wsSaved = signal(false);
  readonly wsError = signal<string | null>(null);

  readonly wsForm = this.fb.nonNullable.group({
    name: [this.auth.workspace()?.name ?? '', Validators.required],
    slug: [this.auth.workspace()?.slug ?? '', Validators.required],
    customDomain: [this.auth.workspace()?.customDomain ?? ''],
  });

  readonly keyForm = this.fb.nonNullable.group({
    name: ['', Validators.required],
  });

  ngOnInit(): void {
    this.api.listApiKeys().subscribe({
      next: (list) => this.keys.set(list),
    });
  }

  saveWorkspace(): void {
    if (this.wsForm.invalid) return;
    this.wsSaved.set(false);
    this.wsError.set(null);
    this.api.updateWorkspace(this.wsForm.getRawValue()).subscribe({
      next: (ws) => {
        this.auth.updateWorkspaceSummary(ws);
        this.wsSaved.set(true);
      },
      error: (err) => this.wsError.set(err?.error?.message || 'Failed to update workspace'),
    });
  }

  generateKey(): void {
    if (this.keyForm.invalid) return;
    const name = this.keyForm.getRawValue().name.trim();
    this.api.createApiKey(name).subscribe({
      next: (created) => {
        this.newlyCreatedKey.set(created);
        this.keyForm.reset({ name: '' });
        this.api.listApiKeys().subscribe((list) => this.keys.set(list));
      },
    });
  }

  revokeKey(k: ApiKeyView): void {
    if (!confirm(`Revoke API key "${k.name}"?`)) return;
    this.api.revokeApiKey(k.id).subscribe({
      next: () => this.keys.update((l) => l.filter((item) => item.id !== k.id)),
    });
  }

  copy(text: string): void {
    navigator.clipboard?.writeText(text);
  }

  badgePreviewUrl(): string {
    const slug = this.auth.workspace()?.slug || 'acme-corp';
    return `/api/v1/public/status/${encodeURIComponent(slug)}/badge.svg`;
  }

  badgeMarkdown(): string {
    const slug = this.auth.workspace()?.slug || 'acme-corp';
    const origin = window.location.origin;
    return `[![Status](${origin}/api/v1/public/status/${slug}/badge.svg)](${origin}/status/${slug})`;
  }

  badgeHtml(): string {
    const slug = this.auth.workspace()?.slug || 'acme-corp';
    const origin = window.location.origin;
    return `<a href="${origin}/status/${slug}"><img src="${origin}/api/v1/public/status/${slug}/badge.svg" alt="Service Status" /></a>`;
  }
}
