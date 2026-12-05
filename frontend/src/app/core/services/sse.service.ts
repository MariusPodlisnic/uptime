import { Injectable, OnDestroy, inject, signal } from '@angular/core';
import { AuthService } from './auth.service';
import { LiveIncidentEvent, LiveProbeEvent } from '../models/api.models';

export interface LiveWebhookEvent {
  receivedAt: string;
  eventType: string;
  signatureValid: boolean;
  payload: string;
}

@Injectable({ providedIn: 'root' })
export class SseService implements OnDestroy {
  private readonly auth = inject(AuthService);

  private source: EventSource | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private activeToken: string | null = null;

  readonly connected = signal(false);
  readonly lastHeartbeat = signal<string | null>(null);
  readonly latestProbe = signal<LiveProbeEvent | null>(null);
  readonly liveFeed = signal<LiveProbeEvent[]>([]);
  readonly latestIncident = signal<LiveIncidentEvent | null>(null);
  readonly latestChaosWebhook = signal<LiveWebhookEvent | null>(null);

  connectWorkspace(): void {
    const token = this.auth.accessToken();
    if (!token) {
      this.disconnect();
      return;
    }
    if (this.source && this.activeToken === token && this.source.readyState !== EventSource.CLOSED) {
      return;
    }
    this.disconnect();
    this.activeToken = token;

    const url = `/api/v1/stream/events?token=${encodeURIComponent(token)}`;
    const es = new EventSource(url);
    this.source = es;

    es.addEventListener('connected', () => {
      this.connected.set(true);
    });

    es.addEventListener('heartbeat', (ev: MessageEvent) => {
      this.connected.set(true);
      this.lastHeartbeat.set(ev.data);
    });

    es.addEventListener('probe.result', (ev: MessageEvent) => {
      try {
        const parsed = JSON.parse(ev.data) as LiveProbeEvent;
        this.latestProbe.set(parsed);
        this.liveFeed.update((items) => [parsed, ...items].slice(0, 30));
      } catch {
        // ignore malformed frame
      }
    });

    const handleIncident = (type: LiveIncidentEvent['type']) => (ev: MessageEvent) => {
      try {
        const parsed = JSON.parse(ev.data);
        this.latestIncident.set({ ...parsed, type });
      } catch {
        // ignore
      }
    };

    es.addEventListener('incident.opened', handleIncident('incident.opened'));
    es.addEventListener('incident.updated', handleIncident('incident.updated'));
    es.addEventListener('incident.resolved', handleIncident('incident.resolved'));

    es.addEventListener('chaos.webhook', (ev: MessageEvent) => {
      try {
        this.latestChaosWebhook.set(JSON.parse(ev.data) as LiveWebhookEvent);
      } catch {
        // ignore
      }
    });

    es.onerror = () => {
      this.connected.set(false);
      es.close();
      this.source = null;
      if (this.auth.isAuthenticated() && !this.reconnectTimer) {
        this.reconnectTimer = setTimeout(() => {
          this.reconnectTimer = null;
          this.connectWorkspace();
        }, 3500);
      }
    };
  }

  disconnect(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.source) {
      this.source.close();
      this.source = null;
    }
    this.activeToken = null;
    this.connected.set(false);
  }

  openPublicStream(
    slug: string,
    handlers: {
      onConnected?: () => void;
      onProbe?: (ev: LiveProbeEvent) => void;
      onIncident?: (ev: LiveIncidentEvent) => void;
      onError?: () => void;
    }
  ): EventSource {
    const es = new EventSource(`/api/v1/public/status/${encodeURIComponent(slug)}/stream`);
    es.addEventListener('connected', () => handlers.onConnected?.());
    es.addEventListener('heartbeat', () => handlers.onConnected?.());
    es.addEventListener('probe.result', (ev: MessageEvent) => {
      try {
        handlers.onProbe?.(JSON.parse(ev.data) as LiveProbeEvent);
      } catch {
        // ignore
      }
    });
    for (const type of ['incident.opened', 'incident.updated', 'incident.resolved'] as const) {
      es.addEventListener(type, (ev: MessageEvent) => {
        try {
          handlers.onIncident?.({ ...JSON.parse(ev.data), type });
        } catch {
          // ignore
        }
      });
    }
    es.onerror = () => handlers.onError?.();
    return es;
  }

  ngOnDestroy(): void {
    this.disconnect();
  }
}
