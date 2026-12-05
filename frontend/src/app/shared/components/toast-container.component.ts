import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ToastService, ToastTone } from '../../core/services/toast.service';

@Component({
  selector: 'up-toast-container',
  standalone: true,
  imports: [RouterLink],
  template: `
    <div
      class="pointer-events-none fixed bottom-5 right-5 z-50 flex w-96 max-w-[calc(100vw-2rem)] flex-col gap-2.5"
      aria-live="polite"
    >
      @for (toast of toasts.items(); track toast.id) {
        <div
          class="pointer-events-auto rounded-xl border p-4 shadow-2xl backdrop-blur-md transition"
          [class]="cardClass(toast.tone)"
        >
          <div class="flex items-start justify-between gap-3">
            <div class="space-y-1 min-w-0">
              <div class="flex items-center gap-2">
                <span class="h-2 w-2 shrink-0 rounded-full" [class]="dotClass(toast.tone)"></span>
                <span class="text-xs font-semibold text-white">{{ toast.title }}</span>
              </div>
              <p class="text-xs text-slate-300 leading-relaxed">{{ toast.message }}</p>
              @if (toast.link) {
                <a
                  [routerLink]="toast.link"
                  (click)="toasts.dismiss(toast.id)"
                  class="inline-block pt-1 text-[11px] font-semibold text-cyan-300 hover:underline"
                >
                  {{ toast.linkLabel || 'View details →' }}
                </a>
              }
            </div>
            <button
              type="button"
              (click)="toasts.dismiss(toast.id)"
              class="shrink-0 rounded p-1 text-xs text-slate-400 hover:bg-slate-800 hover:text-white"
              aria-label="Dismiss notification"
            >
              ✕
            </button>
          </div>
        </div>
      }
    </div>
  `,
})
export class ToastContainerComponent {
  readonly toasts = inject(ToastService);

  cardClass(tone: ToastTone): string {
    switch (tone) {
      case 'danger':
        return 'border-rose-500/45 bg-surface-900/95 shadow-rose-950/50';
      case 'warning':
        return 'border-amber-500/45 bg-surface-900/95 shadow-amber-950/40';
      case 'success':
        return 'border-emerald-500/45 bg-surface-900/95 shadow-emerald-950/40';
      default:
        return 'border-cyan-500/40 bg-surface-900/95';
    }
  }

  dotClass(tone: ToastTone): string {
    switch (tone) {
      case 'danger': return 'bg-rose-500 animate-pulse';
      case 'warning': return 'bg-amber-400';
      case 'success': return 'bg-emerald-400';
      default: return 'bg-cyan-400';
    }
  }
}
