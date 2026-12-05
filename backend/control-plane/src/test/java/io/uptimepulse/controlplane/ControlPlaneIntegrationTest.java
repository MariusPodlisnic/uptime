package io.uptimepulse.controlplane;

import io.uptimepulse.common.model.MonitorStatus;
import io.uptimepulse.common.model.ProbeJob;
import io.uptimepulse.common.model.ProbeResultEvent;
import io.uptimepulse.common.redis.DistributedScheduler;
import io.uptimepulse.controlplane.service.IncidentStateMachineService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * End-to-end integration test backed by real TimescaleDB (PostgreSQL 17) and Redis 7 containers.
 * Validates Flyway hypertable & continuous aggregate migrations, Redis ZSET atomic Lua scheduling,
 * multi-region anti-flapping incident state machine, JWT + API key auth, and public status pages.
 */
@SpringBootTest(
        webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = {
                "uptimepulse.seed-demo=false"
        }
)
@Testcontainers(disabledWithoutDocker = true)
class ControlPlaneIntegrationTest {

    @Container
    static final PostgreSQLContainer TIMESCALEDB = new PostgreSQLContainer(
            DockerImageName.parse("timescale/timescaledb:latest-pg17").asCompatibleSubstituteFor("postgres")
    )
            .withDatabaseName("uptimepulse_test")
            .withUsername("uptimepulse")
            .withPassword("uptimepulse_test");

    @Container
    @SuppressWarnings("resource")
    static final GenericContainer<?> REDIS = new GenericContainer<>(DockerImageName.parse("redis:7-alpine"))
            .withExposedPorts(6379);

    @DynamicPropertySource
    static void registerProperties(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", TIMESCALEDB::getJdbcUrl);
        registry.add("spring.datasource.username", TIMESCALEDB::getUsername);
        registry.add("spring.datasource.password", TIMESCALEDB::getPassword);
        registry.add("spring.data.redis.host", REDIS::getHost);
        registry.add("spring.data.redis.port", () -> REDIS.getMappedPort(6379));
    }

    @LocalServerPort
    private int port;

    @Autowired
    private DistributedScheduler distributedScheduler;

    @Autowired
    private IncidentStateMachineService incidentStateMachine;

    @Autowired
    private JsonMapper jsonMapper;

    private final HttpClient http = HttpClient.newHttpClient();

    @Test
    void fullLifecycle_MonitorScheduling_TimescaleMetrics_IncidentStateMachine_AndPublicStatus() throws Exception {
        // 1. Register workspace & obtain JWT
        HttpResponse<String> registerRes = postJson("/api/v1/auth/register", """
                {
                  "workspaceName": "Integration Labs",
                  "workspaceSlug": "integration-labs",
                  "fullName": "Test SRE",
                  "email": "sre@integration-labs.dev",
                  "password": "StrongPassword123!"
                }
                """, null, null);
        assertThat(registerRes.statusCode()).isEqualTo(200);
        JsonNode authJson = jsonMapper.readTree(registerRes.body());
        String accessToken = authJson.path("accessToken").asString();
        UUID workspaceId = UUID.fromString(authJson.path("workspace").path("id").asString());
        assertThat(accessToken).isNotBlank();

        // 2. Create API key and verify headless X-API-Key authentication
        HttpResponse<String> keyRes = postJson("/api/v1/auth/api-keys", """
                {"name": "CI Pipeline Key"}
                """, accessToken, null);
        assertThat(keyRes.statusCode()).isEqualTo(200);
        String plainApiKey = jsonMapper.readTree(keyRes.body()).path("plainTextKey").asString();
        assertThat(plainApiKey).startsWith("up_live_");

        HttpResponse<String> monitorsViaApiKey = get("/api/v1/monitors", null, plainApiKey);
        assertThat(monitorsViaApiKey.statusCode()).isEqualTo(200);

        // 3. Create HTTP monitor across 2 regions
        HttpResponse<String> createMonitorRes = postJson("/api/v1/monitors", """
                {
                  "name": "Core Orders API",
                  "protocol": "HTTP",
                  "url": "https://orders.integration-labs.dev/health",
                  "method": "GET",
                  "intervalSeconds": 30,
                  "timeoutMs": 3000,
                  "expectedStatus": 200,
                  "maxLatencyMs": 400,
                  "jsonKey": "ok",
                  "jsonExpectedValue": "true",
                  "regions": ["eu-central", "us-east"],
                  "paused": false
                }
                """, accessToken, null);
        assertThat(createMonitorRes.statusCode()).isEqualTo(201);
        JsonNode monitorJson = jsonMapper.readTree(createMonitorRes.body());
        UUID monitorId = UUID.fromString(monitorJson.path("id").asString());

        // 4. Verify Redis ZSET Lua atomic claim prevents duplicate runs
        List<ProbeJob> firstClaim = distributedScheduler.claimDueJobs("eu-central", 10);
        assertThat(firstClaim).extracting(ProbeJob::monitorId).contains(monitorId);
        List<ProbeJob> secondClaimImmediate = distributedScheduler.claimDueJobs("eu-central", 10);
        assertThat(secondClaimImmediate).extracting(ProbeJob::monitorId).doesNotContain(monitorId);

        // 5. Anti-flapping: 1st failure -> DEGRADED, 0 incidents opened
        incidentStateMachine.processProbeResult(new ProbeResultEvent(
                Instant.now().minusSeconds(40), monitorId, workspaceId, "integration-labs", "Core Orders API",
                "eu-central", 503, 5, 14, 120, 145, false, false,
                "Expected HTTP 200 but got 503", 60, "CN=orders", "CN=Let's Encrypt"
        ));

        JsonNode afterOneFail = jsonMapper.readTree(get("/api/v1/monitors/" + monitorId, accessToken, null).body());
        assertThat(afterOneFail.path("currentStatus").asString()).isEqualTo(MonitorStatus.DEGRADED.name());
        assertThat(jsonMapper.readTree(get("/api/v1/incidents", accessToken, null).body()).size()).isZero();

        // 6. 2nd consecutive failure from a second region -> OUTAGE + OPEN incident
        incidentStateMachine.processProbeResult(new ProbeResultEvent(
                Instant.now().minusSeconds(20), monitorId, workspaceId, "integration-labs", "Core Orders API",
                "us-east", 503, 7, 18, 160, 195, false, false,
                "Expected HTTP 200 but got 503", 60, "CN=orders", "CN=Let's Encrypt"
        ));

        JsonNode incidents = jsonMapper.readTree(get("/api/v1/incidents", accessToken, null).body());
        assertThat(incidents.size()).isEqualTo(1);
        assertThat(incidents.get(0).path("status").asString()).isEqualTo("OPEN");

        // 7. Public status page reflects PARTIAL_OUTAGE without authentication
        HttpResponse<String> publicOutageRes = get("/api/v1/public/status/integration-labs", null, null);
        assertThat(publicOutageRes.statusCode()).isEqualTo(200);
        JsonNode publicOutage = jsonMapper.readTree(publicOutageRes.body());
        assertThat(publicOutage.path("overallStatus").asString()).isEqualTo("PARTIAL_OUTAGE");
        assertThat(publicOutage.path("activeIncidents").size()).isEqualTo(1);

        // 8. Healthy recovery across both regions -> OPERATIONAL + RESOLVED incident
        incidentStateMachine.processProbeResult(new ProbeResultEvent(
                Instant.now().minusSeconds(10), monitorId, workspaceId, "integration-labs", "Core Orders API",
                "eu-central", 200, 4, 11, 45, 65, true, false,
                null, 60, "CN=orders", "CN=Let's Encrypt"
        ));
        incidentStateMachine.processProbeResult(new ProbeResultEvent(
                Instant.now().minusSeconds(5), monitorId, workspaceId, "integration-labs", "Core Orders API",
                "us-east", 200, 6, 12, 60, 82, true, false,
                null, 60, "CN=orders", "CN=Let's Encrypt"
        ));

        JsonNode publicRecovered = jsonMapper.readTree(get("/api/v1/public/status/integration-labs", null, null).body());
        assertThat(publicRecovered.path("overallStatus").asString()).isEqualTo("OPERATIONAL");
        assertThat(publicRecovered.path("activeIncidents").size()).isZero();
        assertThat(publicRecovered.path("recentIncidents").size()).isEqualTo(1);

        // 8b. Embeddable live SVG status badge
        HttpResponse<String> badgeRes = get("/api/v1/public/status/integration-labs/badge.svg", null, null);
        assertThat(badgeRes.statusCode()).isEqualTo(200);
        assertThat(badgeRes.headers().firstValue("content-type").orElse("")).contains("image/svg+xml");
        assertThat(badgeRes.body())
                .startsWith("<svg")
                .contains("Integration Labs")
                .contains("operational");

        // 9. TimescaleDB time-series metrics query (p50/p95/p99 + 90-day uptime bars)
        HttpResponse<String> metricsRes = get("/api/v1/monitors/" + monitorId + "/metrics?range=24h", accessToken, null);
        assertThat(metricsRes.statusCode()).isEqualTo(200);
        JsonNode metrics = jsonMapper.readTree(metricsRes.body());
        assertThat(metrics.path("summary").path("totalChecks").asLong()).isEqualTo(4L);
        assertThat(metrics.path("summary").path("p50Ms").asInt()).isGreaterThan(0);
        assertThat(metrics.path("dailyBars").size()).isEqualTo(90);
        assertThat(metrics.path("recentChecks").size()).isEqualTo(4);
    }

    private HttpResponse<String> get(String path, String bearerToken, String apiKey) throws Exception {
        HttpRequest.Builder req = HttpRequest.newBuilder()
                .uri(URI.create("http://localhost:" + port + path))
                .GET();
        if (bearerToken != null) req.header("Authorization", "Bearer " + bearerToken);
        if (apiKey != null) req.header("X-API-Key", apiKey);
        return http.send(req.build(), HttpResponse.BodyHandlers.ofString());
    }

    private HttpResponse<String> postJson(String path, String json, String bearerToken, String apiKey) throws Exception {
        HttpRequest.Builder req = HttpRequest.newBuilder()
                .uri(URI.create("http://localhost:" + port + path))
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(json));
        if (bearerToken != null) req.header("Authorization", "Bearer " + bearerToken);
        if (apiKey != null) req.header("X-API-Key", apiKey);
        return http.send(req.build(), HttpResponse.BodyHandlers.ofString());
    }
}
