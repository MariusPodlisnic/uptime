CREATE EXTENSION IF NOT EXISTS timescaledb;

CREATE TABLE workspaces (
    id UUID PRIMARY KEY,
    name VARCHAR(120) NOT NULL,
    slug VARCHAR(80) NOT NULL UNIQUE,
    plan VARCHAR(32) NOT NULL DEFAULT 'PRO',
    custom_domain VARCHAR(255),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE users (
    id UUID PRIMARY KEY,
    workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    email VARCHAR(255) NOT NULL UNIQUE,
    full_name VARCHAR(120) NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    role VARCHAR(32) NOT NULL DEFAULT 'OWNER',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE api_keys (
    id UUID PRIMARY KEY,
    workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    name VARCHAR(120) NOT NULL,
    key_prefix VARCHAR(24) NOT NULL,
    key_hash VARCHAR(128) NOT NULL UNIQUE,
    last_used_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE monitors (
    id UUID PRIMARY KEY,
    workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    name VARCHAR(160) NOT NULL,
    protocol VARCHAR(16) NOT NULL DEFAULT 'HTTP',
    url VARCHAR(1024) NOT NULL,
    method VARCHAR(16) NOT NULL DEFAULT 'GET',
    headers_json TEXT NOT NULL DEFAULT '{}',
    interval_seconds INT NOT NULL DEFAULT 30,
    timeout_ms INT NOT NULL DEFAULT 5000,
    expected_status INT,
    max_latency_ms INT,
    body_substring VARCHAR(512),
    json_key VARCHAR(160),
    json_expected_value VARCHAR(255),
    regions_csv VARCHAR(255) NOT NULL DEFAULT 'eu-central,us-east,ap-south',
    is_paused BOOLEAN NOT NULL DEFAULT FALSE,
    current_status VARCHAR(24) NOT NULL DEFAULT 'PENDING',
    consecutive_failures INT NOT NULL DEFAULT 0,
    failing_regions_csv VARCHAR(255) NOT NULL DEFAULT '',
    last_checked_at TIMESTAMPTZ,
    last_latency_ms INT,
    ssl_days_remaining INT,
    ssl_subject VARCHAR(512),
    ssl_issuer VARCHAR(512),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_monitors_workspace ON monitors(workspace_id);

CREATE TABLE check_results (
    time TIMESTAMPTZ NOT NULL,
    monitor_id UUID NOT NULL,
    region VARCHAR(32) NOT NULL,
    status_code INT,
    dns_ms INT NOT NULL DEFAULT 0,
    tls_ms INT NOT NULL DEFAULT 0,
    ttfb_ms INT NOT NULL DEFAULT 0,
    total_ms INT NOT NULL DEFAULT 0,
    is_up BOOLEAN NOT NULL,
    is_degraded BOOLEAN NOT NULL DEFAULT FALSE,
    error_reason TEXT,
    ssl_days_remaining INT
);

SELECT create_hypertable('check_results', 'time', if_not_exists => TRUE);

CREATE INDEX idx_check_results_monitor_time ON check_results(monitor_id, time DESC);
CREATE INDEX idx_check_results_monitor_region_time ON check_results(monitor_id, region, time DESC);

CREATE TABLE incidents (
    id UUID PRIMARY KEY,
    workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    monitor_id UUID NOT NULL REFERENCES monitors(id) ON DELETE CASCADE,
    status VARCHAR(24) NOT NULL DEFAULT 'OPEN',
    severity VARCHAR(24) NOT NULL DEFAULT 'CRITICAL',
    title VARCHAR(255) NOT NULL,
    root_cause_summary TEXT,
    affected_regions_csv VARCHAR(255) NOT NULL DEFAULT '',
    started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    acknowledged_at TIMESTAMPTZ,
    resolved_at TIMESTAMPTZ
);

CREATE INDEX idx_incidents_workspace_started ON incidents(workspace_id, started_at DESC);
CREATE INDEX idx_incidents_monitor_status ON incidents(monitor_id, status);

CREATE TABLE incident_events (
    id UUID PRIMARY KEY,
    incident_id UUID NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
    event_type VARCHAR(32) NOT NULL,
    message TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_incident_events_incident ON incident_events(incident_id, created_at ASC);

CREATE TABLE alert_channels (
    id UUID PRIMARY KEY,
    workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    name VARCHAR(120) NOT NULL,
    type VARCHAR(24) NOT NULL,
    config_json TEXT NOT NULL DEFAULT '{}',
    is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_alert_channels_workspace ON alert_channels(workspace_id);

CREATE TABLE alert_deliveries (
    id UUID PRIMARY KEY,
    alert_channel_id UUID NOT NULL REFERENCES alert_channels(id) ON DELETE CASCADE,
    incident_id UUID REFERENCES incidents(id) ON DELETE SET NULL,
    event_type VARCHAR(48) NOT NULL,
    success BOOLEAN NOT NULL,
    response_status INT,
    error_message TEXT,
    delivered_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_alert_deliveries_channel ON alert_deliveries(alert_channel_id, delivered_at DESC);
