package io.uptimepulse.common.probe;

import com.github.tomakehurst.wiremock.WireMockServer;
import com.github.tomakehurst.wiremock.core.WireMockConfiguration;
import io.uptimepulse.common.model.MonitorProtocol;
import io.uptimepulse.common.model.ProbeJob;
import io.uptimepulse.common.model.ProbeResultEvent;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.net.ServerSocket;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static com.github.tomakehurst.wiremock.client.WireMock.aResponse;
import static com.github.tomakehurst.wiremock.client.WireMock.get;
import static com.github.tomakehurst.wiremock.client.WireMock.urlEqualTo;
import static org.assertj.core.api.Assertions.assertThat;

class ProbeEngineIntegrationTest {

    private WireMockServer wireMock;
    private ProbeEngine probeEngine;

    @BeforeEach
    void setUp() {
        wireMock = new WireMockServer(WireMockConfiguration.options().dynamicPort());
        wireMock.start();
        probeEngine = new ProbeEngine(0, true);
    }

    @AfterEach
    void tearDown() {
        if (wireMock != null) {
            wireMock.stop();
        }
    }

    @Test
    void shouldPassHttp200WithBodyAndJsonAssertions() {
        wireMock.stubFor(get(urlEqualTo("/health"))
                .willReturn(aResponse()
                        .withStatus(200)
                        .withHeader("Content-Type", "application/json")
                        .withBody("{\"ok\":true,\"service\":\"checkout\",\"meta\":{\"region\":\"eu\"}}")));

        ProbeJob job = httpJob(wireMock.baseUrl() + "/health", 200, 1000, "checkout", "ok", "true", 3000);
        ProbeResultEvent result = probeEngine.execute(job, "eu-central");

        assertThat(result.up()).isTrue();
        assertThat(result.degraded()).isFalse();
        assertThat(result.statusCode()).isEqualTo(200);
        assertThat(result.errorReason()).isNull();
        assertThat(result.totalMs()).isGreaterThanOrEqualTo(1);
    }

    @Test
    void shouldFailOnHttp503ServiceUnavailable() {
        wireMock.stubFor(get(urlEqualTo("/outage"))
                .willReturn(aResponse()
                        .withStatus(503)
                        .withBody("{\"ok\":false}")));

        ProbeJob job = httpJob(wireMock.baseUrl() + "/outage", 200, 500, null, null, null, 3000);
        ProbeResultEvent result = probeEngine.execute(job, "us-east");

        assertThat(result.up()).isFalse();
        assertThat(result.statusCode()).isEqualTo(503);
        assertThat(result.errorReason()).contains("Expected HTTP 200").contains("503");
    }

    @Test
    void shouldMarkDegradedWhenLatencyExceedsThreshold() {
        wireMock.stubFor(get(urlEqualTo("/slow"))
                .willReturn(aResponse()
                        .withStatus(200)
                        .withFixedDelay(220)
                        .withBody("{\"ok\":true}")));

        ProbeJob job = httpJob(wireMock.baseUrl() + "/slow", 200, 100, null, "ok", "true", 3000);
        ProbeResultEvent result = probeEngine.execute(job, "ap-south");

        assertThat(result.up()).isTrue();
        assertThat(result.degraded()).isTrue();
        assertThat(result.totalMs()).isGreaterThanOrEqualTo(200);
        assertThat(result.errorReason()).contains("exceeded threshold 100ms");
    }

    @Test
    void shouldFailOnReadTimeout() {
        wireMock.stubFor(get(urlEqualTo("/timeout"))
                .willReturn(aResponse()
                        .withStatus(200)
                        .withFixedDelay(1500)
                        .withBody("{\"ok\":true}")));

        ProbeJob job = httpJob(wireMock.baseUrl() + "/timeout", 200, 400, null, null, null, 550);
        ProbeResultEvent result = probeEngine.execute(job, "eu-central");

        assertThat(result.up()).isFalse();
        assertThat(result.statusCode()).isNull();
        assertThat(result.errorReason()).containsIgnoringCase("timed out");
    }

    @Test
    void shouldFailWhenJsonAssertionDoesNotMatch() {
        wireMock.stubFor(get(urlEqualTo("/bad-json"))
                .willReturn(aResponse()
                        .withStatus(200)
                        .withBody("{\"ok\":false}")));

        ProbeJob job = httpJob(wireMock.baseUrl() + "/bad-json", 200, 500, null, "ok", "true", 3000);
        ProbeResultEvent result = probeEngine.execute(job, "eu-central");

        assertThat(result.up()).isFalse();
        assertThat(result.errorReason()).contains("JSON assertion failed");
    }

    @Test
    void shouldExecuteTcpProbeAgainstOpenPort() throws Exception {
        try (ServerSocket serverSocket = new ServerSocket(0)) {
            int port = serverSocket.getLocalPort();
            ProbeJob job = new ProbeJob(
                    UUID.randomUUID(), UUID.randomUUID(), "acme-corp", "TCP Socket",
                    MonitorProtocol.TCP, "127.0.0.1:" + port, "TCP", Map.of(),
                    30, 2000, null, 500, null, null, null, List.of("eu-central"), false
            );

            ProbeResultEvent result = probeEngine.execute(job, "eu-central");
            assertThat(result.up()).isTrue();
            assertThat(result.errorReason()).isNull();
        }
    }

    @Test
    void shouldDetectExpiredSslCertificate(@TempDir Path tempDir) throws Exception {
        Path keystore = tempDir.resolve("expired.p12");
        Process process = new ProcessBuilder(
                "keytool", "-genkeypair",
                "-alias", "expired",
                "-keyalg", "RSA",
                "-keysize", "2048",
                "-storetype", "PKCS12",
                "-keystore", keystore.toString(),
                "-storepass", "changeit",
                "-dname", "CN=localhost, O=UptimePulseTest",
                "-startdate", "-10d",
                "-validity", "1"
        ).redirectErrorStream(true).start();

        int exit = process.waitFor();
        assertThat(exit).as("keytool should generate an expired self-signed test certificate").isZero();

        WireMockServer httpsWireMock = new WireMockServer(WireMockConfiguration.options()
                .dynamicHttpsPort()
                .httpDisabled(true)
                .keystorePath(keystore.toString())
                .keystorePassword("changeit")
                .keyManagerPassword("changeit")
                .keystoreType("PKCS12"));
        httpsWireMock.start();
        try {
            httpsWireMock.stubFor(get(urlEqualTo("/tls"))
                    .willReturn(aResponse().withStatus(200).withBody("{\"ok\":true}")));

            ProbeJob job = httpJob("https://localhost:" + httpsWireMock.httpsPort() + "/tls",
                    200, 1000, null, null, null, 3000);
            ProbeResultEvent result = probeEngine.execute(job, "eu-central");

            assertThat(result.up()).isFalse();
            assertThat(result.sslDaysRemaining()).isNotNull().isNegative();
            assertThat(result.errorReason()).contains("SSL certificate expired");
        } finally {
            httpsWireMock.stop();
        }
    }

    private static ProbeJob httpJob(
            String url,
            Integer expectedStatus,
            Integer maxLatencyMs,
            String bodySubstring,
            String jsonKey,
            String jsonExpectedValue,
            int timeoutMs
    ) {
        return new ProbeJob(
                UUID.randomUUID(),
                UUID.randomUUID(),
                "acme-corp",
                "Test Monitor",
                MonitorProtocol.HTTP,
                url,
                "GET",
                Map.of("X-Test", "uptimepulse"),
                30,
                timeoutMs,
                expectedStatus,
                maxLatencyMs,
                bodySubstring,
                jsonKey,
                jsonExpectedValue,
                List.of("eu-central"),
                false
        );
    }
}
