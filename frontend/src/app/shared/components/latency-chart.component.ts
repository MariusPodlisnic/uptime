import {
  AfterViewInit,
  Component,
  ElementRef,
  OnDestroy,
  effect,
  input,
  viewChild,
} from '@angular/core';
import * as echarts from 'echarts';
import { LatencyPercentilePoint } from '../../core/models/api.models';

@Component({
  selector: 'up-latency-chart',
  standalone: true,
  template: `
    <div #chartContainer class="w-full" [style.height.px]="height()"></div>
  `,
})
export class LatencyChartComponent implements AfterViewInit, OnDestroy {
  readonly mode = input<'percentiles' | 'regions'>('percentiles');
  readonly series = input<LatencyPercentilePoint[]>([]);
  readonly regionalSeries = input<Record<string, LatencyPercentilePoint[]>>({});
  readonly maxLatencyMs = input<number | null>(null);
  readonly height = input<number>(300);

  private readonly container = viewChild.required<ElementRef<HTMLDivElement>>('chartContainer');
  private chart: echarts.ECharts | null = null;
  private resizeObserver: ResizeObserver | null = null;

  constructor() {
    effect(() => {
      // Track reactive signal dependencies
      const m = this.mode();
      const s = this.series();
      const r = this.regionalSeries();
      const threshold = this.maxLatencyMs();
      if (this.chart) {
        this.renderChart(m, s, r, threshold);
      }
    });
  }

  ngAfterViewInit(): void {
    const el = this.container().nativeElement;
    this.chart = echarts.init(el);
    this.renderChart(this.mode(), this.series(), this.regionalSeries(), this.maxLatencyMs());

    this.resizeObserver = new ResizeObserver(() => {
      this.chart?.resize();
    });
    this.resizeObserver.observe(el);
  }

  ngOnDestroy(): void {
    this.resizeObserver?.disconnect();
    this.chart?.dispose();
    this.chart = null;
  }

  private renderChart(
    mode: 'percentiles' | 'regions',
    points: LatencyPercentilePoint[],
    regional: Record<string, LatencyPercentilePoint[]>,
    maxLatencyMs: number | null
  ): void {
    if (!this.chart) return;

    const formatTime = (iso: string) => {
      const d = new Date(iso);
      return d.toLocaleTimeString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    };

    const markLine =
      maxLatencyMs && maxLatencyMs > 0
        ? {
            silent: true,
            symbol: 'none',
            lineStyle: { color: '#f59e0b', type: 'dashed' as const, width: 1.5 },
            label: {
              formatter: `SLA ${maxLatencyMs}ms`,
              color: '#fbbf24',
              fontSize: 10,
              position: 'insideEndTop' as const,
            },
            data: [{ yAxis: maxLatencyMs }],
          }
        : undefined;

    if (mode === 'regions') {
      const regionColors: Record<string, string> = {
        'eu-central': '#38bdf8',
        'us-east': '#a78bfa',
        'ap-south': '#34d399',
      };
      const allBuckets = Array.from(
        new Set(
          Object.values(regional)
            .flat()
            .map((p) => p.bucket)
        )
      ).sort();

      const regionEntries = Object.entries(regional);
      const echartSeries: echarts.SeriesOption[] = regionEntries.map(([reg, pts], idx) => {
        const byBucket = new Map(pts.map((p) => [p.bucket, p.p95Ms]));
        const color = regionColors[reg] ?? '#60a5fa';
        return {
          name: `${reg} (p95)`,
          type: 'line',
          smooth: 0.3,
          showSymbol: false,
          connectNulls: true,
          lineStyle: { width: 2, color },
          itemStyle: { color },
          data: allBuckets.map((b) => byBucket.get(b) ?? null),
          markLine: idx === 0 ? markLine : undefined,
        };
      });

      this.chart.setOption(
        {
          backgroundColor: 'transparent',
          tooltip: {
            trigger: 'axis',
            backgroundColor: '#0b1120',
            borderColor: '#1e2c48',
            textStyle: { color: '#e2e8f0', fontSize: 12 },
          },
          legend: {
            top: 0,
            right: 8,
            textStyle: { color: '#94a3b8', fontSize: 11 },
          },
          grid: { top: 36, right: 16, bottom: 28, left: 48 },
          xAxis: {
            type: 'category',
            data: allBuckets.map(formatTime),
            axisLine: { lineStyle: { color: '#1e293b' } },
            axisLabel: { color: '#64748b', fontSize: 10 },
          },
          yAxis: {
            type: 'value',
            name: 'ms',
            nameTextStyle: { color: '#64748b', fontSize: 10 },
            splitLine: { lineStyle: { color: '#1e293b', type: 'dashed' } },
            axisLabel: { color: '#64748b', fontSize: 10 },
          },
          series: echartSeries,
        },
        true
      );
      return;
    }

    // Percentiles mode: p50, p95, p99
    const labels = points.map((p) => formatTime(p.bucket));
    this.chart.setOption(
      {
        backgroundColor: 'transparent',
        tooltip: {
          trigger: 'axis',
          backgroundColor: '#0b1120',
          borderColor: '#1e2c48',
          textStyle: { color: '#e2e8f0', fontSize: 12 },
        },
        legend: {
          top: 0,
          right: 8,
          textStyle: { color: '#94a3b8', fontSize: 11 },
        },
        grid: { top: 36, right: 16, bottom: 28, left: 48 },
        xAxis: {
          type: 'category',
          boundaryGap: false,
          data: labels,
          axisLine: { lineStyle: { color: '#1e293b' } },
          axisLabel: { color: '#64748b', fontSize: 10 },
        },
        yAxis: {
          type: 'value',
          name: 'ms',
          nameTextStyle: { color: '#64748b', fontSize: 10 },
          splitLine: { lineStyle: { color: '#1e293b', type: 'dashed' } },
          axisLabel: { color: '#64748b', fontSize: 10 },
        },
        series: [
          {
            name: 'p50',
            type: 'line',
            smooth: 0.35,
            showSymbol: false,
            lineStyle: { width: 2, color: '#10b981' },
            itemStyle: { color: '#10b981' },
            areaStyle: {
              color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
                { offset: 0, color: 'rgba(16, 185, 129, 0.25)' },
                { offset: 1, color: 'rgba(16, 185, 129, 0.01)' },
              ]),
            },
            data: points.map((p) => p.p50Ms),
            markLine,
          },
          {
            name: 'p95',
            type: 'line',
            smooth: 0.35,
            showSymbol: false,
            lineStyle: { width: 2, color: '#38bdf8' },
            itemStyle: { color: '#38bdf8' },
            data: points.map((p) => p.p95Ms),
          },
          {
            name: 'p99',
            type: 'line',
            smooth: 0.35,
            showSymbol: false,
            lineStyle: { width: 1.75, color: '#f43f5e', type: 'dashed' },
            itemStyle: { color: '#f43f5e' },
            data: points.map((p) => p.p99Ms),
          },
        ],
      },
      true
    );
  }
}
