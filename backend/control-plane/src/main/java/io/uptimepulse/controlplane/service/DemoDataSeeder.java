package io.uptimepulse.controlplane.service;

import io.uptimepulse.common.model.AlertChannelType;
import io.uptimepulse.common.model.IncidentStatus;
import io.uptimepulse.common.model.MonitorProtocol;
import io.uptimepulse.common.model.MonitorStatus;
import io.uptimepulse.common.model.ProbeResultEvent;
import io.uptimepulse.controlplane.domain.AlertChannel;
import io.uptimepulse.controlplane.domain.Incident;
import io.uptimepulse.controlplane.domain.IncidentEvent;
import io.uptimepulse.controlplane.domain.Monitor;
import io.uptimepulse.controlplane.domain.User;
import io.uptimepulse.controlplane.domain.Workspace;
import io.uptimepulse.controlplane.repository.AlertChannelRepository;
import io.uptimepulse.controlplane.repository.CheckResultJdbcRepository;
import io.uptimepulse.controlplane.repository.IncidentEventRepository;
import io.uptimepulse.controlplane.repository.IncidentRepository;
import io.uptimepulse.controlplane.repository.MonitorRepository;
import io.uptimepulse.controlplane.repository.UserRepository;
import io.uptimepulse.controlplane.repository.WorkspaceRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;
import tools.jackson.databind.json.JsonMapper;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.UUID;

@Component
public class DemoDataSeeder {

    private static final Logger log = LoggerFactory.getLogger(DemoDataSeeder.class);

    private final boolean seedEnabled;
    private final String chaosBaseUrl;
    private final WorkspaceRepository workspaceRepository;
    private final UserRepository userRepository;
    private final MonitorRepository monitorRepository;
    private final IncidentRepository incidentRepository;
    private final IncidentEventRepository incidentEventRepository;
    private final AlertChannelRepository alertChannelRepository;
    private final CheckResultJdbcRepository checkResultRepository;
    private final MonitorService monitorService;
    private final PasswordEncoder passwordEncoder;
    private final JsonMapper jsonMapper;

    public DemoDataSeeder(
            @Value("${uptimepulse.seed-demo:true}") boolean seedEnabled,
            @Value("${uptimepulse.chaos-base-url:http://localhost:8080}") String chaosBaseUrl,
            WorkspaceRepository workspaceRepository,
            UserRepository userRepository,
            MonitorRepository monitorRepository,
            IncidentRepository incidentRepository,
            IncidentEventRepository incidentEventRepository,
            AlertChannelRepository alertChannelRepository,
            CheckResultJdbcRepository checkResultRepository,
            MonitorService monitorService,
            PasswordEncoder passwordEncoder,
            JsonMapper jsonMapper
    ) {
        this.seedEnabled = seedEnabled;
        this.chaosBaseUrl = chaosBaseUrl;
        this.workspaceRepository = workspaceRepository;
        this.userRepository = userRepository;
        this.monitorRepository = monitorRepository;
        this.incidentRepository = incidentRepository;
        this.incidentEventRepository = incidentEventRepository;
        this.alertChannelRepository = alertChannelRepository;
        this.checkResultRepository = checkResultRepository;
        this.monitorService = monitorService;
        this.passwordEncoder = passwordEncoder;
        this.jsonMapper = jsonMapper;
    }

    @EventListener(ApplicationReadyEvent.class)
    public void onReady() {
        if (seedEnabled && !workspaceRepository.existsBySlug("acme-corp")) {
            seedAcmeDemoWorkspace();
        }
        monitorService.syncAllActiveMonitorsToScheduler();
        log.info("Synchronized all active monitors to Redis distributed ZSET scheduler");
    }

    private void seedAcmeDemoWorkspace() {
        log.info("Seeding Acme Corp demo workspace with 90-day TimescaleDB telemetry & Chaos Target...");

        Workspace ws = new Workspace();
        ws.setId(UUID.randomUUID());
        ws.setName("Acme Corp");
        ws.setSlug("acme-corp");
        ws.setPlan("ENTERPRISE");
        ws.setCustomDomain("status.acme.dev");
        ws.setCreatedAt(Instant.now().minus(95, ChronoUnit.DAYS));
        workspaceRepository.save(ws);

        User demoUser = new User();
        demoUser.setId(UUID.randomUUID());
        demoUser.setWorkspaceId(ws.getId());
        demoUser.setEmail("demo@acme.dev");
        demoUser.setFullName("Alex Rivera (SRE Lead)");
        demoUser.setPasswordHash(passwordEncoder.encode("DemoPass123!"));
        demoUser.setRole("OWNER");
        demoUser.setCreatedAt(Instant.now().minus(95, ChronoUnit.DAYS));
        userRepository.save(demoUser);

        // 5 monitors demonstrating HTTP+JSON assertions, Chaos Target, TCP socket, and HTTPS/X.509 SSL
        Monitor checkout = buildMonitor(ws.getId(), "Checkout API", MonitorProtocol.HTTP,
                chaosBaseUrl + "/api/v1/chaos/target", "GET", 15, 3500, 200, 450, null, "ok", "true",
                "eu-central,us-east,ap-south", null);

        Monitor payments = buildMonitor(ws.getId(), "Payments Service", MonitorProtocol.HTTP,
                chaosBaseUrl + "/api/v1/chaos/payments", "GET", 20, 3500, 200, 500, null, "ok", "true",
                "eu-central,us-east,ap-south", null);

        Monitor cacheTcp = buildMonitor(ws.getId(), "Core Cache Cluster (TCP)", MonitorProtocol.TCP,
                "redis:6379", "TCP", 30, 2000, null, 150, null, null, null,
                "eu-central,us-east,ap-south", null);

        Monitor githubApi = buildMonitor(ws.getId(), "GitHub Public API", MonitorProtocol.HTTP,
                "https://api.github.com/zen", "GET", 60, 5000, 200, 1200, null, null, null,
                "eu-central,us-east", 74);

        Monitor cloudflareEdge = buildMonitor(ws.getId(), "Cloudflare Edge DNS", MonitorProtocol.HTTP,
                "https://1.1.1.1/cdn-cgi/trace", "GET", 60, 5000, 200, 800, "loc=", null, null,
                "eu-central,us-east,ap-south", 52);

        List<Monitor> monitors = List.of(checkout, payments, cacheTcp, githubApi, cloudflareEdge);
        monitorRepository.saveAll(monitors);

        // Seed built-in HMAC-SHA256 Webhook alert channel pointing to Chaos Webhook Sink
        AlertChannel webhookChannel = new AlertChannel();
        webhookChannel.setId(UUID.randomUUID());
        webhookChannel.setWorkspaceId(ws.getId());
        webhookChannel.setName("Ops Webhook (HMAC-SHA256 Demo Sink)");
        webhookChannel.setType(AlertChannelType.WEBHOOK);
        webhookChannel.setConfigJson(jsonMapper.writeValueAsString(Map.of(
                "url", chaosBaseUrl + "/api/v1/chaos/webhook-sink",
                "secret", ChaosTargetService.DEMO_WEBHOOK_SECRET
        )));
        webhookChannel.setEnabled(true);
        alertChannelRepository.save(webhookChannel);

        AlertChannel emailChannel = new AlertChannel();
        emailChannel.setId(UUID.randomUUID());
        emailChannel.setWorkspaceId(ws.getId());
        emailChannel.setName("On-Call SRE Email");
        emailChannel.setType(AlertChannelType.EMAIL);
        emailChannel.setConfigJson(jsonMapper.writeValueAsString(Map.of("email", "oncall@acme.dev")));
        emailChannel.setEnabled(true);
        alertChannelRepository.save(emailChannel);

        // Generate 90 days of synthetic realistic history for crisp uptime bars & p50/p95/p99 latency charts
        Random rng = new Random(42L);
        List<ProbeResultEvent> historicalEvents = new ArrayList<>(12_000);
        Instant now = Instant.now();

        for (Monitor m : monitors) {
            int baseMs = switch (m.getName()) {
                case "Checkout API" -> 62;
                case "Payments Service" -> 88;
                case "Core Cache Cluster (TCP)" -> 18;
                case "GitHub Public API" -> 165;
                default -> 44;
            };
            List<String> regions = m.getRegionsList();

            // Days 90..2 ago: 6 samples/day across regions (populates 90-day uptime bar & 30d/7d charts)
            for (int dayAgo = 89; dayAgo >= 2; dayAgo--) {
                boolean isOutageDay = (m == checkout && (dayAgo == 18 || dayAgo == 53))
                        || (m == payments && dayAgo == 31);
                boolean isDegradedDay = (m == checkout && (dayAgo == 7 || dayAgo == 39))
                        || (m == githubApi && dayAgo == 12)
                        || (m == payments && dayAgo == 5);

                for (int slot = 0; slot < 6; slot++) {
                    Instant ts = now.minus(dayAgo, ChronoUnit.DAYS).minus(slot * 4L, ChronoUnit.HOURS);
                    for (String region : regions) {
                        int regionOffset = regionLatencyOffset(region);
                        boolean down = isOutageDay && slot == 2;
                        boolean degraded = !down && isDegradedDay && slot == 3;
                        int totalMs = down ? 1850
                                : (degraded ? baseMs + regionOffset + 480 + rng.nextInt(300)
                                : baseMs + regionOffset + rng.nextInt(Math.max(12, baseMs / 2)));
                        int dnsMs = 3 + rng.nextInt(8);
                        int tlsMs = m.getUrl().startsWith("https") ? (12 + rng.nextInt(18)) : 0;
                        int ttfbMs = Math.max(5, totalMs - dnsMs - tlsMs - 4);
                        historicalEvents.add(new ProbeResultEvent(
                                ts, m.getId(), ws.getId(), ws.getSlug(), m.getName(), region,
                                m.getProtocol() == MonitorProtocol.TCP ? null : (down ? 503 : 200),
                                dnsMs, tlsMs, ttfbMs, totalMs, !down, degraded,
                                down ? "HTTP 503 Service Unavailable" : (degraded ? "Latency exceeded threshold" : null),
                                m.getSslDaysRemaining(), m.getSslSubject(), m.getSslIssuer()
                        ));
                    }
                }
            }

            // Last 48 hours: dense 15-minute points for super smooth 24h & 1h ECharts curves
            for (int step = 192; step >= 1; step--) {
                Instant ts = now.minus(step * 15L, ChronoUnit.MINUTES);
                for (String region : regions) {
                    int regionOffset = regionLatencyOffset(region);
                    double wave = Math.sin(step / 9.0) * 14.0;
                    boolean tailSpike = rng.nextDouble() < 0.06;
                    int totalMs = Math.max(8, (int) (baseMs + regionOffset + wave + rng.nextInt(22) + (tailSpike ? 140 : 0)));
                    int dnsMs = 2 + rng.nextInt(6);
                    int tlsMs = m.getUrl().startsWith("https") ? (10 + rng.nextInt(15)) : 0;
                    int ttfbMs = Math.max(4, totalMs - dnsMs - tlsMs - 3);
                    historicalEvents.add(new ProbeResultEvent(
                            ts, m.getId(), ws.getId(), ws.getSlug(), m.getName(), region,
                            m.getProtocol() == MonitorProtocol.TCP ? null : 200,
                            dnsMs, tlsMs, ttfbMs, totalMs, true, false, null,
                            m.getSslDaysRemaining(), m.getSslSubject(), m.getSslIssuer()
                    ));
                }
            }

            m.setCurrentStatus(MonitorStatus.OPERATIONAL);
            m.setLastCheckedAt(now.minusSeconds(15));
            m.setLastLatencyMs(baseMs + 14);
        }

        monitorRepository.saveAll(monitors);
        checkResultRepository.batchInsert(historicalEvents);
        checkResultRepository.refreshContinuousAggregates();

        // Seed 2 realistic resolved historical incidents
        seedResolvedIncident(ws.getId(), checkout.getId(),
                "Checkout API elevated 503 error rate",
                "Upstream payment ledger connection pool saturated across eu-central and us-east.",
                "eu-central,us-east",
                now.minus(18, ChronoUnit.DAYS).minus(40, ChronoUnit.MINUTES),
                now.minus(18, ChronoUnit.DAYS).minus(22, ChronoUnit.MINUTES));

        seedResolvedIncident(ws.getId(), payments.getId(),
                "Payments Service TLS handshake timeout",
                "Edge load balancer certificate rotation caused intermittent 503 responses in ap-south and us-east.",
                "ap-south,us-east",
                now.minus(31, ChronoUnit.DAYS).minus(90, ChronoUnit.MINUTES),
                now.minus(31, ChronoUnit.DAYS).minus(78, ChronoUnit.MINUTES));

        log.info("Seeded Acme Corp demo workspace ({} historical check rows, 5 monitors, 2 resolved incidents)", historicalEvents.size());
    }

    private Monitor buildMonitor(
            UUID wsId, String name, MonitorProtocol protocol, String url, String method,
            int intervalSec, int timeoutMs, Integer expectedStatus, Integer maxLatencyMs,
            String bodySubstring, String jsonKey, String jsonExpectedValue,
            String regionsCsv, Integer sslDays
    ) {
        Monitor m = new Monitor();
        m.setId(UUID.randomUUID());
        m.setWorkspaceId(wsId);
        m.setName(name);
        m.setProtocol(protocol);
        m.setUrl(url);
        m.setMethod(method);
        m.setIntervalSeconds(intervalSec);
        m.setTimeoutMs(timeoutMs);
        m.setExpectedStatus(expectedStatus);
        m.setMaxLatencyMs(maxLatencyMs);
        m.setBodySubstring(bodySubstring);
        m.setJsonKey(jsonKey);
        m.setJsonExpectedValue(jsonExpectedValue);
        m.setRegionsCsv(regionsCsv);
        m.setCurrentStatus(MonitorStatus.OPERATIONAL);
        m.setSslDaysRemaining(sslDays);
        if (sslDays != null) {
            m.setSslSubject("CN=" + name.toLowerCase().replace(" ", "-") + ".example");
            m.setSslIssuer("CN=DigiCert Global G2 TLS RSA SHA256");
        }
        m.setCreatedAt(Instant.now().minus(90, ChronoUnit.DAYS));
        m.setUpdatedAt(Instant.now());
        return m;
    }

    private void seedResolvedIncident(
            UUID wsId, UUID monitorId, String title, String rootCause, String regions, Instant startedAt, Instant resolvedAt
    ) {
        Incident inc = new Incident();
        inc.setId(UUID.randomUUID());
        inc.setWorkspaceId(wsId);
        inc.setMonitorId(monitorId);
        inc.setStatus(IncidentStatus.RESOLVED);
        inc.setSeverity("CRITICAL");
        inc.setTitle(title);
        inc.setRootCauseSummary(rootCause);
        inc.setAffectedRegionsCsv(regions);
        inc.setStartedAt(startedAt);
        inc.setAcknowledgedAt(startedAt.plus(4, ChronoUnit.MINUTES));
        inc.setResolvedAt(resolvedAt);
        incidentRepository.save(inc);

        saveEvent(inc.getId(), "OPENED", "Outage confirmed across regions [" + regions + "]. " + rootCause, startedAt);
        saveEvent(inc.getId(), "ACKNOWLEDGED", "SRE on-call acknowledged incident and initiated failover.", startedAt.plus(4, ChronoUnit.MINUTES));
        saveEvent(inc.getId(), "RESOLVED", "All regional probes returned HTTP 200 within SLA latency thresholds.", resolvedAt);
    }

    private void saveEvent(UUID incidentId, String type, String msg, Instant ts) {
        IncidentEvent ev = new IncidentEvent();
        ev.setId(UUID.randomUUID());
        ev.setIncidentId(incidentId);
        ev.setEventType(type);
        ev.setMessage(msg);
        ev.setCreatedAt(ts);
        incidentEventRepository.save(ev);
    }

    private static int regionLatencyOffset(String region) {
        return switch (region) {
            case "eu-central" -> 0;
            case "us-east" -> 26;
            case "ap-south" -> 58;
            default -> 15;
        };
    }
}
