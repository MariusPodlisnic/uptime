export type MonitorProtocol = 'HTTP' | 'TCP';
export type MonitorStatus = 'OPERATIONAL' | 'DEGRADED' | 'OUTAGE' | 'PAUSED' | 'PENDING';
export type IncidentStatus = 'OPEN' | 'ACKNOWLEDGED' | 'RESOLVED';
export type AlertChannelType = 'WEBHOOK' | 'DISCORD' | 'EMAIL';
export type ChaosMode = 'HEALTHY' | 'DEGRADED' | 'OUTAGE_500' | 'OUTAGE_503' | 'BAD_BODY' | 'FLAPPING';

export interface UserSummary {
  id: string;
  email: string;
  fullName: string;
  role: string;
}

export interface WorkspaceSummary {
  id: string;
  name: string;
  slug: string;
  plan: string;
  customDomain: string | null;
}

export interface AuthResponse {
  accessToken: string;
  refreshToken: string;
  user: UserSummary;
  workspace: WorkspaceSummary;
}

export interface ApiKeyView {
  id: string;
  name: string;
  keyPrefix: string;
  lastUsedAt: string | null;
  createdAt: string;
}

export interface CreatedApiKeyResponse {
  id: string;
  name: string;
  prefix: string;
  plainTextKey: string;
  createdAt: string;
}

export interface WorkerNodeStatus {
  region: string;
  online: boolean;
  lastHeartbeat: string | null;
}

export interface DailyUptimePoint {
  date: string;
  uptimePct: number;
  totalChecks: number;
  failedChecks: number;
  degradedChecks: number;
  avgLatencyMs: number;
  status: 'OPERATIONAL' | 'DEGRADED' | 'OUTAGE' | 'NO_DATA';
}

export interface LatencyPercentilePoint {
  bucket: string;
  region: string;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  avgMs: number;
  sampleCount: number;
}

export interface LatencySummary {
  uptimePct: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  avgDnsMs: number;
  avgTlsMs: number;
  avgTtfbMs: number;
  avgTotalMs: number;
  totalChecks: number;
}

export interface RecentCheckRow {
  time: string;
  region: string;
  statusCode: number | null;
  dnsMs: number;
  tlsMs: number;
  ttfbMs: number;
  totalMs: number;
  up: boolean;
  degraded: boolean;
  errorReason: string | null;
  sslDaysRemaining: number | null;
}

export interface MonitorView {
  id: string;
  workspaceId: string;
  name: string;
  protocol: MonitorProtocol;
  url: string;
  method: string;
  headers: Record<string, string>;
  intervalSeconds: number;
  timeoutMs: number;
  expectedStatus: number | null;
  maxLatencyMs: number | null;
  bodySubstring: string | null;
  jsonKey: string | null;
  jsonExpectedValue: string | null;
  regions: string[];
  paused: boolean;
  currentStatus: MonitorStatus;
  consecutiveFailures: number;
  failingRegions: string[];
  lastCheckedAt: string | null;
  lastLatencyMs: number | null;
  sslDaysRemaining: number | null;
  sslSubject: string | null;
  sslIssuer: string | null;
  createdAt: string;
  updatedAt: string;
  uptime90dPct: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  dailyBars: DailyUptimePoint[];
}

export interface MonitorPayload {
  name: string;
  protocol: MonitorProtocol;
  url: string;
  method: string;
  headers: Record<string, string>;
  intervalSeconds: number;
  timeoutMs: number;
  expectedStatus: number | null;
  maxLatencyMs: number | null;
  bodySubstring: string | null;
  jsonKey: string | null;
  jsonExpectedValue: string | null;
  regions: string[];
  paused: boolean;
}

export interface MonitorMetricsView {
  monitor: MonitorView;
  range: string;
  region: string;
  summary: LatencySummary;
  latencySeries: LatencyPercentilePoint[];
  regionalSeries: Record<string, LatencyPercentilePoint[]>;
  dailyBars: DailyUptimePoint[];
  recentChecks: RecentCheckRow[];
}

export interface WorkspaceOverview {
  workspace: WorkspaceSummary;
  totalMonitors: number;
  operationalCount: number;
  degradedCount: number;
  outageCount: number;
  pausedCount: number;
  activeIncidents: number;
  overallUptimePct: number;
  avgP95Ms: number;
  minSslDaysRemaining: number | null;
  workerFleet: WorkerNodeStatus[];
  generatedAt: string;
}

export interface IncidentEventView {
  id: string;
  eventType: string;
  message: string;
  createdAt: string;
}

export interface IncidentView {
  id: string;
  workspaceId: string;
  monitorId: string;
  monitorName: string;
  monitorUrl: string;
  status: IncidentStatus;
  severity: string;
  title: string;
  rootCauseSummary: string | null;
  affectedRegions: string[];
  startedAt: string;
  acknowledgedAt: string | null;
  resolvedAt: string | null;
  durationSeconds: number;
  events: IncidentEventView[];
}

export interface AlertDeliveryView {
  id: string;
  alertChannelId: string;
  incidentId: string | null;
  eventType: string;
  success: boolean;
  responseStatus: number | null;
  errorMessage: string | null;
  deliveredAt: string;
}

export interface AlertChannelView {
  id: string;
  workspaceId: string;
  name: string;
  type: AlertChannelType;
  config: Record<string, unknown>;
  enabled: boolean;
  createdAt: string;
  recentDeliveries: AlertDeliveryView[];
}

export interface ChaosConfig {
  targetName: string;
  mode: ChaosMode;
  artificialLatencyMs: number;
  updatedAt: string;
}

export interface WebhookSinkRecord {
  receivedAt: string;
  eventType: string;
  signatureHeader: string | null;
  signatureValid: boolean;
  payload: string;
}

export interface ChaosStateView {
  configs: ChaosConfig[];
  webhooks: WebhookSinkRecord[];
}

export interface PublicComponentView {
  id: string;
  name: string;
  protocol: MonitorProtocol;
  status: MonitorStatus;
  lastLatencyMs: number | null;
  lastCheckedAt: string | null;
  sslDaysRemaining: number | null;
  regions: string[];
  uptime90dPct: number;
  p50Ms: number;
  p95Ms: number;
  dailyBars: DailyUptimePoint[];
}

export interface PublicIncidentEventView {
  eventType: string;
  message: string;
  createdAt: string;
}

export interface PublicIncidentView {
  id: string;
  monitorName: string;
  status: IncidentStatus;
  severity: string;
  title: string;
  rootCauseSummary: string | null;
  affectedRegions: string[];
  startedAt: string;
  resolvedAt: string | null;
  durationSeconds: number;
  events: PublicIncidentEventView[];
}

export interface PublicStatusPageResponse {
  workspace: {
    name: string;
    slug: string;
    customDomain: string | null;
    plan: string;
  };
  overallStatus: 'OPERATIONAL' | 'DEGRADED' | 'PARTIAL_OUTAGE' | 'MAJOR_OUTAGE';
  overallBanner: string;
  overallUptime90dPct: number;
  updatedAt: string;
  workerFleet: WorkerNodeStatus[];
  components: PublicComponentView[];
  activeIncidents: PublicIncidentView[];
  recentIncidents: PublicIncidentView[];
}

export interface LiveProbeEvent {
  monitorId: string;
  monitorName: string;
  region: string;
  time: string;
  statusCode: number;
  dnsMs: number;
  tlsMs: number;
  ttfbMs: number;
  totalMs: number;
  up: boolean;
  degraded: boolean;
  errorReason: string;
  sslDaysRemaining: number;
  monitorStatus: MonitorStatus;
  consecutiveFailures: number;
}

export interface LiveIncidentEvent {
  type: 'incident.opened' | 'incident.updated' | 'incident.resolved';
  incidentId: string;
  monitorId: string;
  monitorName: string;
  status: IncidentStatus;
  title: string;
  rootCauseSummary: string;
  affectedRegions: string;
  startedAt: string;
  resolvedAt: string;
}
