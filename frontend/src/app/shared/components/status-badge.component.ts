import { Component, computed, input } from '@angular/core';

@Component({
  selector: 'up-status-badge',
  standalone: true,
  template: `
    <span
      class="inline-flex items-center gap-1.5 rounded-full font-medium tracking-wide border"
      [class]="badgeClasses()"
    >
      <span class="relative flex h-2 w-2">
        @if (shouldPulse()) {
          <span
            class="animate-pulse-ring absolute inline-flex h-full w-full rounded-full opacity-75"
            [class]="dotClass()"
          ></span>
        }
        <span class="relative inline-flex rounded-full h-2 w-2" [class]="dotClass()"></span>
      </span>
      {{ label() }}
    </span>
  `,
})
export class StatusBadgeComponent {
  readonly status = input.required<string>();
  readonly size = input<'sm' | 'md'>('sm');

  readonly label = computed(() => {
    switch (this.status()) {
      case 'OPERATIONAL': return 'Operational';
      case 'DEGRADED': return 'Degraded';
      case 'OUTAGE': return 'Outage';
      case 'PAUSED': return 'Paused';
      case 'PENDING': return 'Pending';
      case 'OPEN': return 'Open';
      case 'ACKNOWLEDGED': return 'Acknowledged';
      case 'RESOLVED': return 'Resolved';
      default: return this.status();
    }
  });

  readonly shouldPulse = computed(() => {
    const s = this.status();
    return s === 'OPERATIONAL' || s === 'OUTAGE' || s === 'OPEN';
  });

  readonly dotClass = computed(() => {
    switch (this.status()) {
      case 'OPERATIONAL':
      case 'RESOLVED':
        return 'bg-emerald-400';
      case 'DEGRADED':
      case 'ACKNOWLEDGED':
        return 'bg-amber-400';
      case 'OUTAGE':
      case 'OPEN':
        return 'bg-rose-500';
      default:
        return 'bg-slate-400';
    }
  });

  readonly badgeClasses = computed(() => {
    const pad = this.size() === 'md' ? 'px-3 py-1 text-xs' : 'px-2.5 py-0.5 text-[11px]';
    switch (this.status()) {
      case 'OPERATIONAL':
      case 'RESOLVED':
        return `${pad} bg-emerald-500/10 text-emerald-300 border-emerald-500/25`;
      case 'DEGRADED':
      case 'ACKNOWLEDGED':
        return `${pad} bg-amber-500/10 text-amber-300 border-amber-500/25`;
      case 'OUTAGE':
      case 'OPEN':
        return `${pad} bg-rose-500/15 text-rose-300 border-rose-500/30`;
      default:
        return `${pad} bg-slate-500/10 text-slate-300 border-slate-600/30`;
    }
  });
}
