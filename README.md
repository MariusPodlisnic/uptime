# UptimePulse — Distributed Status Page & Incident Manager

[![CI](https://github.com/MariusPodlisnic/uptime/actions/workflows/ci.yml/badge.svg)](https://github.com/MariusPodlisnic/uptime/actions/workflows/ci.yml)

A production-grade, multi-region API monitoring, incident management, and live public status page platform built with **Java 21 (Virtual Threads)**, **Spring Boot 4.2**, **PostgreSQL 17 + TimescaleDB**, **Redis 7**, and **Angular (Standalone + Zoneless + Signals + Tailwind CSS + Apache ECharts)**.

---

## System Architecture

```mermaid
flowchart LR
    subgraph Client["Frontend (Angular Zoneless + Signals)"]
        Admin["Admin Console\n(/dashboard, /monitors/:id, /chaos)"]
        Public["Public Status Page\n(/status/:slug & Custom Domain)"]
    end

    subgraph Edge["Nginx Reverse Proxy (:4200)"]
        SPA["Static SPA + SSE Unbuffered Proxy"]
    end

    subgraph ControlPlane["Control Plane API (Spring Boot 4.2 · Java 21 VT · :8080)"]
        REST["REST API + OpenAPI 3\nJWT & X-API-Key Auth"]
        Ingestor["Virtual-Thread Result Ingestor"]
        FSM["Incident State Machine\n(Anti-Flapping 2+ Regions)"]
        Alerts["HMAC-SHA256 Alert Dispatcher\n(Webhook / Discord / Email)"]
        SSEHub["SSE Fan-Out Hub"]
        Chaos["Built-in Chaos Target & Webhook Sink"]
    end

    subgraph Redis["Redis 7"]
        ZSET["Regional ZSET Schedulers\n(Atomic Lua Claim)"]
        Queue["Probe Results Queue (LIST)"]
        PubSub["Live Events Channel (Pub/Sub)"]
    end

    subgraph Workers["Distributed Probe Workers (Java 21 Virtual Threads)"]
        W1["worker-eu-central"]
        W2["worker-us-east"]
        W3["worker-ap-south"]
    end

    subgraph DB["PostgreSQL 17 + TimescaleDB"]
        Rel["Relational Tables\n(workspaces, monitors, incidents, alerts)"]
        Hyper["check_results Hypertable\n+ Continuous Aggregates (daily/hourly)"]
    end

    Admin --> SPA
    Public --> SPA
    SPA -->|REST & SSE| REST
    SPA -->|SSE EventSource| SSEHub

    REST --> Rel
    REST --> ZSET
    W1 & W2 & W3 -->|Lua ZRANGEBYSCORE + ZADD| ZSET
    W1 & W2 & W3 -->|LPUSH check result| Queue
    Queue -->|BRPOP| Ingestor
    Ingestor --> FSM
    FSM --> Hyper
    FSM --> Rel
    FSM --> Alerts
    FSM -->|PUBLISH| PubSub
    PubSub --> SSEHub
```

---

## Core Capabilities

- **Multi-Region Distributed Probe Engine**: 3 independent Spring Boot worker containers (`eu-central`, `us-east`, `ap-south`) claim due checks atomically from per-region Redis ZSETs via Lua scripts and execute thousands of concurrent HTTP/HTTPS/TCP probes using **Java 21 Virtual Threads** (`spring.threads.virtual.enabled=true`).
- **Deep Telemetry & Custom Assertions**: Measures phase timings (`DNS`, `TLS Handshake`, `TTFB`, `Total`), inspects X.509 SSL certificate chains for expiry countdowns, and validates expected HTTP status codes, max latency SLA thresholds, body substrings, and JSON dot-path assertions (e.g., `ok == true`).
- **TimescaleDB Time-Series Analytics**: Raw probe telemetry lands in a `check_results` hypertable with real-time continuous aggregates (`check_results_daily`, `check_results_hourly`) and `PERCENTILE_CONT` SQL queries powering `p50` / `p95` / `p99` multi-region charts and 90-day uptime bars.
- **Anti-Flapping Incident State Machine**:
  ```mermaid
  stateDiagram-v2
      [*] --> OPERATIONAL
      OPERATIONAL --> DEGRADED: 1st failure OR latency > SLA
      DEGRADED --> OPERATIONAL: Healthy probe
      DEGRADED --> OUTAGE: 2+ consecutive failures across regions\n(Opens Incident + Fires Alert)
      OUTAGE --> OPERATIONAL: Healthy recovery across regions\n(Resolves Incident + Fires Resolved Alert)
  ```
- **Signed Outbound Alerts**: Dispatches **HMAC-SHA256 signed Webhooks** (`X-UptimePulse-Signature`), rich **Discord embeds**, and **Email notifications** on `INCIDENT_OPENED` and `INCIDENT_RESOLVED` transitions, with delivery audit logs and one-click test alerts.
- **Multi-Tenant Public Status Pages & Live SVG Badges**: Unauthenticated `/status/:slug` pages, automatic custom domain / subdomain routing (`/api/v1/public/status/resolve?host=...`), and embeddable live SVG status badges (`GET /api/v1/public/status/{slug}/badge.svg`) with interactive 90-day SVG uptime bars and incident timelines.
- **Real-Time SSE Streaming & Toasts**: Redis Pub/Sub fans out live probe checks, status changes, and incident transitions to both the authenticated Admin Console (with slide-in incident & webhook toast notifications) and unauthenticated Public Status Pages over native browser `EventSource` without polling.
- **Interactive Chaos Engineering Demo Lab**: Built-in `/api/v1/chaos/*` endpoints and UI presets let evaluators inject HTTP 500 outages, 1.45s latency spikes, corrupted JSON payloads, or flapping failures with one click—and watch verified HMAC-SHA256 webhooks arrive live.

---

## Database Schema (ERD)

```mermaid
erDiagram
    WORKSPACES ||--o{ USERS : contains
    WORKSPACES ||--o{ API_KEYS : owns
    WORKSPACES ||--o{ MONITORS : configures
    WORKSPACES ||--o{ INCIDENTS : tracks
    WORKSPACES ||--o{ ALERT_CHANNELS : routes
    MONITORS ||--o{ CHECK_RESULTS : "records (Hypertable)"
    MONITORS ||--o{ INCIDENTS : triggers
    INCIDENTS ||--o{ INCIDENT_EVENTS : timeline
    ALERT_CHANNELS ||--o{ ALERT_DELIVERIES : audits

    WORKSPACES {
        uuid id PK
        varchar name
        varchar slug UK
        varchar plan
        varchar custom_domain
    }
    MONITORS {
        uuid id PK
        uuid workspace_id FK
        varchar name
        varchar protocol
        varchar url
        int interval_seconds
        int expected_status
        int max_latency_ms
        varchar json_key
        varchar regions_csv
        varchar current_status
        int ssl_days_remaining
    }
    CHECK_RESULTS {
        timestamptz time
        uuid monitor_id
        varchar region
        int status_code
        int dns_ms
        int tls_ms
        int ttfb_ms
        int total_ms
        boolean is_up
        boolean is_degraded
    }
    INCIDENTS {
        uuid id PK
        uuid monitor_id FK
        varchar status
        varchar severity
        varchar title
        timestamptz started_at
        timestamptz resolved_at
    }
```

---

## Quick Start (One Command)

```bash
docker compose up --build
```

Once all services are healthy (~30–45s on first build):

| Service | URL | Notes |
| --- | --- | --- |
| **Admin Console (Angular)** | http://localhost:4200 | Click **One-Click Demo Login** (`demo@acme.dev` / `DemoPass123!`) |
| **Public Status Page** | http://localhost:4200/status/acme-corp | Unauthenticated, live SSE updates |
| **Control Plane API** | http://localhost:8080 | Spring Boot 4.2 + Java 21 Virtual Threads |
| **Swagger / OpenAPI UI** | http://localhost:8080/swagger-ui.html | OpenAPI JSON at `/v3/api-docs` |
| **Prometheus Metrics** | http://localhost:8080/actuator/prometheus | Micrometer + worker probe counters |

### 60-Second Interactive Chaos Demo

1. Open http://localhost:4200 and click **One-Click Demo Login**.
2. Open the public status page in a second tab: http://localhost:4200/status/acme-corp.
3. Navigate to **Chaos Demo Lab** (`/chaos`) and click **Inject 500 Outage (Checkout API)**.
4. Watch `eu-central`, `us-east`, and `ap-south` workers immediately re-probe, transition `Checkout API` through `DEGRADED -> OUTAGE`, open an incident, deliver an **HMAC-SHA256 verified** webhook into the live sink, and flip `/status/acme-corp` to **Partial Service Outage** in real time.
5. Click **Restore All Healthy** to watch automatic incident resolution and recovery alerts.

---

## Development & Testing

### Backend Unit, WireMock & Testcontainers Integration Tests

```bash
cd backend
./mvnw test
```

Includes:
- `ProbeEngineIntegrationTest` (WireMock): HTTP 200 + JSON assertions, HTTP 503 failure, latency SLA degradation, read timeouts, TCP socket probe, and expired X.509 SSL certificate detection.
- `IncidentStateMachineServiceTest`: Anti-flapping single-failure `DEGRADED` behavior, multi-region 2-failure `OUTAGE` + incident opening + alert dispatch, and automatic recovery resolution.
- `ControlPlaneIntegrationTest` (Testcontainers): Spins up real `timescale/timescaledb:latest-pg17` and `redis:7-alpine` containers to verify Flyway hypertable/continuous-aggregate migrations, atomic Lua ZSET claiming, JWT + `X-API-Key` auth, anti-flapping state transitions, TimescaleDB latency percentiles, public status pages, and `/badge.svg`.
- `HmacSignerTest`: Constant-time HMAC-SHA256 webhook signature verification.

### Frontend Development & OpenAPI Typegen

```bash
cd frontend
npm install
npm start                 # Dev server on :4200 with proxy to :8080
npm run build             # Production zoneless Angular build
npm run generate:api      # Regenerate TypeScript types from /v3/api-docs
```

### Java 21 Virtual Threads Probe Benchmark

Measured reproducibly inside `eclipse-temurin:21-alpine` via `ProbeEngineVirtualThreadsBenchmarkTest` (**500 concurrent HTTP+JSON probes** against a `50ms` I/O-bound target):

| Executor | Wall Time | Throughput | p50 | p95 | p99 | Heap Used |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Fixed Platform Pool (16 threads) | 3,013 ms | 165.9 probes/sec | 94 ms | 99 ms | 100 ms | 28 MB |
| **Java 21 Virtual Threads** | **132 ms** | **3,787.9 probes/sec** | **94 ms** | **108 ms** | **120 ms** | **51 MB** |

- **22.83x speedup** over a fixed 16-thread platform pool with only 51 MB heap, because blocking HTTP/TLS socket waits unmount virtual threads from carrier OS threads.
- Run it yourself:
  ```bash
  cd backend && ./mvnw -pl common test -Dtest=ProbeEngineVirtualThreadsBenchmarkTest
  ```
