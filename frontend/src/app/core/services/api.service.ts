import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import {
  AlertChannelType,
  AlertChannelView,
  AlertDeliveryView,
  ApiKeyView,
  ChaosConfig,
  ChaosMode,
  ChaosStateView,
  CreatedApiKeyResponse,
  IncidentStatus,
  IncidentView,
  MonitorMetricsView,
  MonitorPayload,
  MonitorView,
  PublicStatusPageResponse,
  WorkspaceOverview,
  WorkspaceSummary,
} from '../models/api.models';

@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly http = inject(HttpClient);

  // Workspace & Fleet
  getOverview(): Observable<WorkspaceOverview> {
    return this.http.get<WorkspaceOverview>('/api/v1/workspace/overview');
  }

  updateWorkspace(payload: { name?: string; slug?: string; customDomain?: string }): Observable<WorkspaceSummary> {
    return this.http.patch<WorkspaceSummary>('/api/v1/workspace', payload);
  }

  // API Keys
  listApiKeys(): Observable<ApiKeyView[]> {
    return this.http.get<ApiKeyView[]>('/api/v1/auth/api-keys');
  }

  createApiKey(name: string): Observable<CreatedApiKeyResponse> {
    return this.http.post<CreatedApiKeyResponse>('/api/v1/auth/api-keys', { name });
  }

  revokeApiKey(keyId: string): Observable<{ revoked: string }> {
    return this.http.delete<{ revoked: string }>(`/api/v1/auth/api-keys/${keyId}`);
  }

  // Monitors
  listMonitors(): Observable<MonitorView[]> {
    return this.http.get<MonitorView[]>('/api/v1/monitors');
  }

  getMonitor(id: string): Observable<MonitorView> {
    return this.http.get<MonitorView>(`/api/v1/monitors/${id}`);
  }

  createMonitor(payload: MonitorPayload): Observable<MonitorView> {
    return this.http.post<MonitorView>('/api/v1/monitors', payload);
  }

  updateMonitor(id: string, payload: MonitorPayload): Observable<MonitorView> {
    return this.http.put<MonitorView>(`/api/v1/monitors/${id}`, payload);
  }

  togglePauseMonitor(id: string): Observable<MonitorView> {
    return this.http.post<MonitorView>(`/api/v1/monitors/${id}/toggle-pause`, {});
  }

  triggerMonitorNow(id: string): Observable<{ triggered: boolean; monitorId: string; regions: string[] }> {
    return this.http.post<{ triggered: boolean; monitorId: string; regions: string[] }>(
      `/api/v1/monitors/${id}/trigger`,
      {}
    );
  }

  deleteMonitor(id: string): Observable<{ deleted: string }> {
    return this.http.delete<{ deleted: string }>(`/api/v1/monitors/${id}`);
  }

  getMonitorMetrics(id: string, range = '24h', region = 'all'): Observable<MonitorMetricsView> {
    const params = new HttpParams().set('range', range).set('region', region);
    return this.http.get<MonitorMetricsView>(`/api/v1/monitors/${id}/metrics`, { params });
  }

  // Incidents
  listIncidents(status?: IncidentStatus): Observable<IncidentView[]> {
    let params = new HttpParams();
    if (status) params = params.set('status', status);
    return this.http.get<IncidentView[]>('/api/v1/incidents', { params });
  }

  acknowledgeIncident(id: string): Observable<IncidentView> {
    return this.http.post<IncidentView>(`/api/v1/incidents/${id}/acknowledge`, {});
  }

  resolveIncident(id: string, note?: string): Observable<IncidentView> {
    return this.http.post<IncidentView>(`/api/v1/incidents/${id}/resolve`, { note: note ?? '' });
  }

  addIncidentNote(id: string, message: string): Observable<IncidentView> {
    return this.http.post<IncidentView>(`/api/v1/incidents/${id}/notes`, { message });
  }

  // Alert Channels
  listAlertChannels(): Observable<AlertChannelView[]> {
    return this.http.get<AlertChannelView[]>('/api/v1/alert-channels');
  }

  createAlertChannel(payload: {
    name: string;
    type: AlertChannelType;
    config: Record<string, unknown>;
    enabled: boolean;
  }): Observable<AlertChannelView> {
    return this.http.post<AlertChannelView>('/api/v1/alert-channels', payload);
  }

  updateAlertChannel(
    id: string,
    payload: {
      name: string;
      type: AlertChannelType;
      config: Record<string, unknown>;
      enabled: boolean;
    }
  ): Observable<AlertChannelView> {
    return this.http.put<AlertChannelView>(`/api/v1/alert-channels/${id}`, payload);
  }

  deleteAlertChannel(id: string): Observable<{ deleted: string }> {
    return this.http.delete<{ deleted: string }>(`/api/v1/alert-channels/${id}`);
  }

  testAlertChannel(id: string): Observable<AlertDeliveryView> {
    return this.http.post<AlertDeliveryView>(`/api/v1/alert-channels/${id}/test`, {});
  }

  // Chaos Lab
  getChaosState(): Observable<ChaosStateView> {
    return this.http.get<ChaosStateView>('/api/v1/chaos/state');
  }

  updateChaosConfig(
    targetName: string,
    mode: ChaosMode,
    artificialLatencyMs: number,
    triggerProbesNow = true
  ): Observable<ChaosConfig> {
    return this.http.put<ChaosConfig>(`/api/v1/chaos/configs/${targetName}`, {
      mode,
      artificialLatencyMs,
      triggerProbesNow,
    });
  }

  applyChaosPreset(preset: string): Observable<ChaosStateView> {
    return this.http.post<ChaosStateView>(`/api/v1/chaos/presets/${preset}`, {});
  }

  // Public Status Page
  getPublicStatusBySlug(slug: string): Observable<PublicStatusPageResponse> {
    return this.http.get<PublicStatusPageResponse>(`/api/v1/public/status/${encodeURIComponent(slug)}`);
  }

  resolvePublicStatusByHost(host?: string): Observable<PublicStatusPageResponse> {
    let params = new HttpParams();
    if (host) params = params.set('host', host);
    return this.http.get<PublicStatusPageResponse>('/api/v1/public/status/resolve', { params });
  }
}
