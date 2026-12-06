import { Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';

@Component({
  selector: 'up-login',
  standalone: true,
  imports: [ReactiveFormsModule, RouterLink],
  template: `
    <div class="flex min-h-screen flex-col items-center justify-center bg-surface-950 px-4 py-12">
      <div class="w-full max-w-md space-y-6">
        <!-- Brand Header -->
        <div class="text-center space-y-2">
          <div class="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-400 to-cyan-500 text-lg font-extrabold text-slate-950 shadow-xl shadow-emerald-500/20">
            UP
          </div>
          <h1 class="text-2xl font-bold tracking-tight text-white">UptimePulse</h1>
          <p class="text-sm text-slate-400">
            Multi-region API monitoring, incident state machines & live status pages
          </p>
        </div>

        <!-- Card -->
        <div class="rounded-2xl border border-slate-800 bg-surface-900/90 p-6 shadow-2xl">
          <!-- Mode toggle -->
          <div class="mb-5 grid grid-cols-2 gap-1 rounded-xl border border-slate-800 bg-surface-950 p-1">
            <button
              type="button"
              (click)="mode.set('login'); error.set(null)"
              class="rounded-lg py-2 text-xs font-semibold transition"
              [class]="mode() === 'login' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'"
            >
              Sign In
            </button>
            <button
              type="button"
              (click)="mode.set('register'); error.set(null)"
              class="rounded-lg py-2 text-xs font-semibold transition"
              [class]="mode() === 'register' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'"
            >
              Create Workspace
            </button>
          </div>

          @if (error()) {
            <div class="mb-4 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300">
              {{ error() }}
            </div>
          }

          @if (mode() === 'login') {
            <form [formGroup]="loginForm" (ngSubmit)="submitLogin()" class="space-y-4">
              <div>
                <label class="mb-1.5 block text-xs font-medium text-slate-300">Work Email</label>
                <input
                  type="email"
                  formControlName="email"
                  placeholder="demo@acme.dev"
                  class="w-full rounded-lg border border-slate-700 bg-surface-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
                />
              </div>
              <div>
                <label class="mb-1.5 block text-xs font-medium text-slate-300">Password</label>
                <input
                  type="password"
                  formControlName="password"
                  placeholder="••••••••"
                  class="w-full rounded-lg border border-slate-700 bg-surface-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
                />
              </div>
              <button
                type="submit"
                [disabled]="loading() || loginForm.invalid"
                class="w-full rounded-xl bg-emerald-500 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50"
              >
                {{ loading() ? 'Signing in...' : 'Sign In' }}
              </button>
            </form>

            <div class="mt-4 pt-4 border-t border-slate-800 space-y-2.5">
              <button
                type="button"
                (click)="signInDemo()"
                [disabled]="loading()"
                class="w-full rounded-xl border border-cyan-500/40 bg-cyan-500/10 py-2.5 text-xs font-semibold text-cyan-200 transition hover:bg-cyan-500/20 disabled:opacity-50"
              >
                ⚡ One-Click Demo Login (Acme Corp · demo&#64;acme.dev)
              </button>
              <a
                routerLink="/status/acme-corp"
                class="block w-full rounded-xl border border-slate-800 bg-surface-950 py-2 text-center text-xs font-medium text-slate-300 transition hover:border-slate-700 hover:text-white"
              >
                View Public Status Page (/status/acme-corp) ↗
              </a>
            </div>
          } @else {
            <form [formGroup]="registerForm" (ngSubmit)="submitRegister()" class="space-y-3.5">
              <div>
                <label class="mb-1 block text-xs font-medium text-slate-300">Workspace Name</label>
                <input
                  formControlName="workspaceName"
                  placeholder="Nova Cloud Inc."
                  class="w-full rounded-lg border border-slate-700 bg-surface-950 px-3.5 py-2 text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
                />
              </div>
              <div>
                <label class="mb-1 block text-xs font-medium text-slate-300">Public Status Slug</label>
                <div class="flex items-center rounded-lg border border-slate-700 bg-surface-950 px-3 text-sm">
                  <span class="font-mono text-xs text-slate-500">/status/</span>
                  <input
                    formControlName="workspaceSlug"
                    placeholder="nova-cloud"
                    class="flex-1 bg-transparent py-2 pl-1 font-mono text-sm text-white placeholder-slate-500 focus:outline-none"
                  />
                </div>
              </div>
              <div>
                <label class="mb-1 block text-xs font-medium text-slate-300">Full Name</label>
                <input
                  formControlName="fullName"
                  placeholder="Jordan Taylor"
                  class="w-full rounded-lg border border-slate-700 bg-surface-950 px-3.5 py-2 text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
                />
              </div>
              <div>
                <label class="mb-1 block text-xs font-medium text-slate-300">Email</label>
                <input
                  type="email"
                  formControlName="email"
                  placeholder="jordan@novacloud.dev"
                  class="w-full rounded-lg border border-slate-700 bg-surface-950 px-3.5 py-2 text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
                />
              </div>
              <div>
                <label class="mb-1 block text-xs font-medium text-slate-300">Password (min 6 chars)</label>
                <input
                  type="password"
                  formControlName="password"
                  placeholder="••••••••"
                  class="w-full rounded-lg border border-slate-700 bg-surface-950 px-3.5 py-2 text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
                />
              </div>
              <button
                type="submit"
                [disabled]="loading() || registerForm.invalid"
                class="w-full rounded-xl bg-emerald-500 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50"
              >
                {{ loading() ? 'Creating workspace...' : 'Create Workspace' }}
              </button>
            </form>
          }
        </div>
      </div>
    </div>
  `,
})
export class LoginComponent {
  private readonly fb = inject(FormBuilder);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  readonly mode = signal<'login' | 'register'>('login');
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);

  readonly loginForm = this.fb.nonNullable.group({
    email: ['demo@acme.dev', [Validators.required, Validators.email]],
    password: ['DemoPass123!', [Validators.required]],
  });

  readonly registerForm = this.fb.nonNullable.group({
    workspaceName: ['', Validators.required],
    workspaceSlug: [''],
    fullName: ['', Validators.required],
    email: ['', [Validators.required, Validators.email]],
    password: ['', [Validators.required, Validators.minLength(6)]],
  });

  signInDemo(): void {
    this.loginForm.setValue({ email: 'demo@acme.dev', password: 'DemoPass123!' });
    this.submitLogin();
  }

  submitLogin(): void {
    if (this.loginForm.invalid) return;
    this.loading.set(true);
    this.error.set(null);
    const { email, password } = this.loginForm.getRawValue();
    this.auth.login(email, password).subscribe({
      next: () => {
        this.loading.set(false);
        this.router.navigateByUrl('/statistics');
      },
      error: (err) => {
        this.loading.set(false);
        this.error.set(err?.error?.message || 'Invalid email or password');
      },
    });
  }

  submitRegister(): void {
    if (this.registerForm.invalid) return;
    this.loading.set(true);
    this.error.set(null);
    this.auth.register(this.registerForm.getRawValue()).subscribe({
      next: () => {
        this.loading.set(false);
        this.router.navigateByUrl('/statistics');
      },
      error: (err) => {
        this.loading.set(false);
        this.error.set(err?.error?.message || 'Unable to register workspace');
      },
    });
  }
}
