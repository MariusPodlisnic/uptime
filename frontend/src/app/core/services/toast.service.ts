import { Injectable, signal } from '@angular/core';

export type ToastTone = 'danger' | 'warning' | 'success' | 'info';

export interface ToastItem {
  id: string;
  tone: ToastTone;
  title: string;
  message: string;
  link?: string;
  linkLabel?: string;
}

@Injectable({ providedIn: 'root' })
export class ToastService {
  private readonly itemsSignal = signal<ToastItem[]>([]);
  readonly items = this.itemsSignal.asReadonly();

  show(toast: Omit<ToastItem, 'id'>, durationMs = 7000): void {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const entry: ToastItem = { id, ...toast };
    this.itemsSignal.update((list) => [entry, ...list].slice(0, 4));
    if (durationMs > 0) {
      setTimeout(() => this.dismiss(id), durationMs);
    }
  }

  dismiss(id: string): void {
    this.itemsSignal.update((list) => list.filter((t) => t.id !== id));
  }
}
