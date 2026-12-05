import { Component, computed, input, output, signal } from '@angular/core';
import { DailyUptimePoint } from '../../core/models/api.models';

@Component({
  selector: 'up-uptime-bar',
  standalone: true,
  template: `
    <div class="relative select-none" (mouseleave)="hoveredIndex.set(null)">
      <svg
        class="w-full overflow-visible"
        [attr.height]="height()"
        [attr.viewBox]="'0 0 ' + viewBoxWidth() + ' ' + height()"
        preserveAspectRatio="none"
        role="img"
        aria-label="90-day uptime history"
      >
        @for (bar of bars(); track bar.date; let i = $index) {
          <rect
            [attr.x]="i * step"
            y="0"
            [attr.width]="barWidth"
            [attr.height]="height()"
            rx="1.5"
            [attr.fill]="fillColor(bar.status)"
            [attr.opacity]="hoveredIndex() === null || hoveredIndex() === i ? 1 : 0.45"
            class="cursor-pointer transition-opacity duration-100"
            (mouseenter)="hoveredIndex.set(i)"
            (click)="selectDay(bar)"
          />
        }
      </svg>

      @if (hoveredBar(); as day) {
        <div
          class="pointer-events-none absolute -top-2 z-30 -translate-y-full rounded-lg border border-slate-700/90 bg-surface-900/95 px-3 py-2 text-xs shadow-2xl backdrop-blur-md min-w-[205px]"
          [style.left.%]="tooltipLeftPct()"
          [style.transform]="'translate(' + tooltipTranslateX() + ', -100%)'"
        >
          <div class="flex items-center justify-between gap-3 border-b border-slate-800 pb-1.5 mb-1.5">
            <span class="font-mono font-medium text-slate-200">{{ day.date }}</span>
            <span
              class="font-semibold text-[11px]"
              [class]="statusTextClass(day.status)"
            >
              {{ statusLabel(day.status) }}
            </span>
          </div>
          @if (day.totalChecks > 0) {
            <div class="grid grid-cols-2 gap-x-4 gap-y-1 text-[11px]">
              <span class="text-slate-400">Uptime</span>
              <span class="text-right font-mono font-semibold text-slate-100">{{ day.uptimePct.toFixed(2) }}%</span>
              <span class="text-slate-400">Avg Latency</span>
              <span class="text-right font-mono text-slate-200">{{ day.avgLatencyMs }} ms</span>
              <span class="text-slate-400">Probes</span>
              <span class="text-right font-mono text-slate-200">{{ day.totalChecks }}</span>
              @if (day.failedChecks > 0) {
                <span class="text-rose-400">Failed</span>
                <span class="text-right font-mono text-rose-300">{{ day.failedChecks }}</span>
              }
              @if (day.degradedChecks > 0) {
                <span class="text-amber-400">Degraded</span>
                <span class="text-right font-mono text-amber-300">{{ day.degradedChecks }}</span>
              }
            </div>
          } @else {
            <div class="text-[11px] text-slate-400">No probe checks recorded</div>
          }
        </div>
      }

      @if (showLegend()) {
        <div class="mt-1.5 flex items-center justify-between text-[11px] text-slate-500">
          <span>{{ bars().length }} days ago</span>
          <span class="font-mono text-slate-400">{{ uptimeLabel() }}</span>
          <span>Today</span>
        </div>
      }
    </div>
  `,
})
export class UptimeBarComponent {
  readonly bars = input<DailyUptimePoint[]>([]);
  readonly height = input<number>(28);
  readonly showLegend = input<boolean>(true);
  readonly uptimePct = input<number | null>(null);
  readonly daySelected = output<DailyUptimePoint>();

  readonly barWidth = 6;
  readonly gap = 2.5;
  readonly step = this.barWidth + this.gap;

  readonly hoveredIndex = signal<number | null>(null);

  readonly viewBoxWidth = computed(() => {
    const count = Math.max(1, this.bars().length);
    return count * this.step - this.gap;
  });

  readonly hoveredBar = computed(() => {
    const idx = this.hoveredIndex();
    const list = this.bars();
    if (idx === null || idx < 0 || idx >= list.length) return null;
    return list[idx];
  });

  readonly tooltipLeftPct = computed(() => {
    const idx = this.hoveredIndex() ?? 0;
    const count = Math.max(1, this.bars().length);
    return ((idx + 0.5) / count) * 100;
  });

  readonly tooltipTranslateX = computed(() => {
    const pct = this.tooltipLeftPct();
    if (pct < 16) return '0%';
    if (pct > 84) return '-100%';
    return '-50%';
  });

  readonly uptimeLabel = computed(() => {
    const val = this.uptimePct();
    return val !== null ? `${val.toFixed(2)}% uptime` : '';
  });

  selectDay(bar: DailyUptimePoint): void {
    this.daySelected.emit(bar);
  }

  fillColor(status: DailyUptimePoint['status']): string {
    switch (status) {
      case 'OPERATIONAL': return '#10b981';
      case 'DEGRADED': return '#f59e0b';
      case 'OUTAGE': return '#f43f5e';
      default: return '#1e293b';
    }
  }

  statusLabel(status: DailyUptimePoint['status']): string {
    switch (status) {
      case 'OPERATIONAL': return 'Operational';
      case 'DEGRADED': return 'Degraded';
      case 'OUTAGE': return 'Outage';
      default: return 'No Data';
    }
  }

  statusTextClass(status: DailyUptimePoint['status']): string {
    switch (status) {
      case 'OPERATIONAL': return 'text-emerald-400';
      case 'DEGRADED': return 'text-amber-400';
      case 'OUTAGE': return 'text-rose-400';
      default: return 'text-slate-400';
    }
  }
}
