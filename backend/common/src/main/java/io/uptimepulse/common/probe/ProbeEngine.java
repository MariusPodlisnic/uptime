package io.uptimepulse.common.probe;

import io.uptimepulse.common.model.MonitorProtocol;
import io.uptimepulse.common.model.ProbeJob;
import io.uptimepulse.common.model.ProbeResultEvent;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import javax.net.ssl.SSLContext;
import javax.net.ssl.TrustManager;
import javax.net.ssl.X509TrustManager;
import java.io.InputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.net.http.HttpTimeoutException;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.security.cert.X509Certificate;
import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import java.util.concurrent.Executors;
import java.util.concurrent.ThreadLocalRandom;

public class ProbeEngine {

    private final HttpClient httpClient;
    private final SslCertificateInspector sslInspector;
    private final JsonMapper jsonMapper;
    private final int simulatedLocalJitterMs;

    public ProbeEngine() {
        this(0, false);
    }

    public ProbeEngine(int simulatedLocalJitterMs, boolean trustSelfSignedForTests) {
        this.simulatedLocalJitterMs = Math.max(0, simulatedLocalJitterMs);
        this.sslInspector = new SslCertificateInspector();
        this.jsonMapper = JsonMapper.builder().build();

        HttpClient.Builder builder = HttpClient.newBuilder()
                .executor(Executors.newVirtualThreadPerTaskExecutor())
                .followRedirects(HttpClient.Redirect.NORMAL)
                .connectTimeout(Duration.ofSeconds(10));

        if (trustSelfSignedForTests) {
            builder.sslContext(buildPermissiveSslContext());
        }
        this.httpClient = builder.build();
    }

    public ProbeResultEvent execute(ProbeJob job, String region) {
        if (job.protocol() == MonitorProtocol.TCP) {
            return executeTcpProbe(job, region);
        }
        return executeHttpProbe(job, region);
    }

    private ProbeResultEvent executeTcpProbe(ProbeJob job, String region) {
        Instant startedAt = Instant.now();
        long totalStartNs = System.nanoTime();
        int dnsMs = 0;
        try {
            HostPort target = parseTcpTarget(job.url());
            long dnsStartNs = System.nanoTime();
            InetAddress address = InetAddress.getByName(target.host());
            dnsMs = toMillis(System.nanoTime() - dnsStartNs);

            int timeoutMs = Math.max(500, job.timeoutMs());
            long connectStartNs = System.nanoTime();
            try (Socket socket = new Socket()) {
                socket.connect(new InetSocketAddress(address, target.port()), timeoutMs);
            }
            int connectMs = toMillis(System.nanoTime() - connectStartNs);
            int jitter = computeLocalJitter(target.host());
            int totalMs = Math.max(1, toMillis(System.nanoTime() - totalStartNs) + jitter);

            boolean degraded = job.maxLatencyMs() != null && job.maxLatencyMs() > 0 && totalMs > job.maxLatencyMs();
            String reason = degraded
                    ? "TCP connect latency " + totalMs + "ms exceeded threshold " + job.maxLatencyMs() + "ms"
                    : null;

            return new ProbeResultEvent(
                    startedAt, job.monitorId(), job.workspaceId(), job.workspaceSlug(), job.monitorName(),
                    region, null, dnsMs, 0, connectMs + jitter, totalMs,
                    true, degraded, reason, null, null, null
            );
        } catch (Exception ex) {
            int totalMs = toMillis(System.nanoTime() - totalStartNs);
            return new ProbeResultEvent(
                    startedAt, job.monitorId(), job.workspaceId(), job.workspaceSlug(), job.monitorName(),
                    region, null, dnsMs, 0, 0, totalMs,
                    false, false, "TCP probe failed: " + summarizeError(ex),
                    null, null, null
            );
        }
    }

    private ProbeResultEvent executeHttpProbe(ProbeJob job, String region) {
        Instant startedAt = Instant.now();
        long totalStartNs = System.nanoTime();
        int dnsMs = 0;
        int tlsMs = 0;
        Integer sslDaysRemaining = null;
        String sslSubject = null;
        String sslIssuer = null;

        try {
            URI uri = URI.create(job.url().trim());
            String host = uri.getHost();
            if (host == null || host.isBlank()) {
                throw new IllegalArgumentException("Invalid monitor URL: " + job.url());
            }
            int timeoutMs = Math.max(500, job.timeoutMs());

            // Phase 1: DNS resolution timing
            long dnsStartNs = System.nanoTime();
            InetAddress.getByName(host);
            dnsMs = toMillis(System.nanoTime() - dnsStartNs);

            // Phase 2: TLS handshake + X.509 certificate inspection for HTTPS
            if ("https".equalsIgnoreCase(uri.getScheme())) {
                int port = uri.getPort() > 0 ? uri.getPort() : 443;
                SslCertificateInspector.SslInspectionResult ssl = sslInspector.inspect(host, port, timeoutMs);
                tlsMs = ssl.tlsMs();
                sslDaysRemaining = ssl.daysRemaining();
                sslSubject = ssl.subject();
                sslIssuer = ssl.issuer();

                if (ssl.expired()) {
                    int totalMs = Math.max(1, toMillis(System.nanoTime() - totalStartNs));
                    String reason = "SSL certificate expired (" + Math.abs(sslDaysRemaining != null ? sslDaysRemaining : 0) + " days ago)";
                    return new ProbeResultEvent(
                            startedAt, job.monitorId(), job.workspaceId(), job.workspaceSlug(), job.monitorName(),
                            region, null, dnsMs, tlsMs, 0, totalMs,
                            false, false, reason, sslDaysRemaining, sslSubject, sslIssuer
                    );
                }
                if (ssl.error() != null) {
                    int totalMs = Math.max(1, toMillis(System.nanoTime() - totalStartNs));
                    return new ProbeResultEvent(
                            startedAt, job.monitorId(), job.workspaceId(), job.workspaceSlug(), job.monitorName(),
                            region, null, dnsMs, tlsMs, 0, totalMs,
                            false, false, ssl.error(), null, null, null
                    );
                }
            }

            // Phase 3: HTTP request + TTFB + Body assertions
            String method = (job.method() == null || job.method().isBlank()) ? "GET" : job.method().toUpperCase();
            HttpRequest.Builder reqBuilder = HttpRequest.newBuilder()
                    .uri(uri)
                    .timeout(Duration.ofMillis(timeoutMs))
                    .header("User-Agent", "UptimePulse-Probe/1.0 (" + region + ")");

            if (job.headers() != null) {
                for (Map.Entry<String, String> entry : job.headers().entrySet()) {
                    if (entry.getKey() != null && !entry.getKey().isBlank() && entry.getValue() != null) {
                        reqBuilder.header(entry.getKey(), entry.getValue());
                    }
                }
            }

            switch (method) {
                case "HEAD" -> reqBuilder.method("HEAD", HttpRequest.BodyPublishers.noBody());
                case "POST" -> reqBuilder.POST(HttpRequest.BodyPublishers.noBody());
                case "PUT" -> reqBuilder.PUT(HttpRequest.BodyPublishers.noBody());
                default -> reqBuilder.GET();
            }

            long httpStartNs = System.nanoTime();
            HttpResponse<InputStream> response = httpClient.send(reqBuilder.build(), HttpResponse.BodyHandlers.ofInputStream());
            int ttfbMs = toMillis(System.nanoTime() - httpStartNs);

            String body;
            try (InputStream in = response.body()) {
                byte[] raw = in.readNBytes(262_144); // cap at 256 KB
                body = new String(raw, StandardCharsets.UTF_8);
            }

            int jitter = computeLocalJitter(host);
            int totalMs = Math.max(1, toMillis(System.nanoTime() - totalStartNs) + jitter);
            int statusCode = response.statusCode();

            // Assertion 1: HTTP Status Code
            if (job.expectedStatus() != null && job.expectedStatus() > 0) {
                if (statusCode != job.expectedStatus()) {
                    return new ProbeResultEvent(
                            startedAt, job.monitorId(), job.workspaceId(), job.workspaceSlug(), job.monitorName(),
                            region, statusCode, dnsMs, tlsMs, ttfbMs + jitter, totalMs,
                            false, false, "Expected HTTP " + job.expectedStatus() + " but got " + statusCode,
                            sslDaysRemaining, sslSubject, sslIssuer
                    );
                }
            } else if (statusCode < 200 || statusCode >= 400) {
                return new ProbeResultEvent(
                        startedAt, job.monitorId(), job.workspaceId(), job.workspaceSlug(), job.monitorName(),
                        region, statusCode, dnsMs, tlsMs, ttfbMs + jitter, totalMs,
                        false, false, "HTTP status " + statusCode + " outside healthy 2xx/3xx range",
                        sslDaysRemaining, sslSubject, sslIssuer
                );
            }

            // Assertion 2: Body Substring
            if (job.bodySubstring() != null && !job.bodySubstring().isBlank()) {
                if (!body.contains(job.bodySubstring())) {
                    return new ProbeResultEvent(
                            startedAt, job.monitorId(), job.workspaceId(), job.workspaceSlug(), job.monitorName(),
                            region, statusCode, dnsMs, tlsMs, ttfbMs + jitter, totalMs,
                            false, false, "Response body missing substring: \"" + job.bodySubstring() + "\"",
                            sslDaysRemaining, sslSubject, sslIssuer
                    );
                }
            }

            // Assertion 3: JSON dot-path key/value assertion (e.g. "ok" == "true")
            if (job.jsonKey() != null && !job.jsonKey().isBlank()) {
                String jsonError = validateJsonAssertion(body, job.jsonKey(), job.jsonExpectedValue());
                if (jsonError != null) {
                    return new ProbeResultEvent(
                            startedAt, job.monitorId(), job.workspaceId(), job.workspaceSlug(), job.monitorName(),
                            region, statusCode, dnsMs, tlsMs, ttfbMs + jitter, totalMs,
                            false, false, jsonError,
                            sslDaysRemaining, sslSubject, sslIssuer
                    );
                }
            }

            // Assertion 4: Latency Threshold (triggers Degraded state)
            boolean degraded = false;
            String degradedReason = null;
            if (job.maxLatencyMs() != null && job.maxLatencyMs() > 0 && totalMs > job.maxLatencyMs()) {
                degraded = true;
                degradedReason = "Response latency " + totalMs + "ms exceeded threshold " + job.maxLatencyMs() + "ms";
            }

            return new ProbeResultEvent(
                    startedAt, job.monitorId(), job.workspaceId(), job.workspaceSlug(), job.monitorName(),
                    region, statusCode, dnsMs, tlsMs, ttfbMs + jitter, totalMs,
                    true, degraded, degradedReason,
                    sslDaysRemaining, sslSubject, sslIssuer
            );

        } catch (HttpTimeoutException ex) {
            int totalMs = toMillis(System.nanoTime() - totalStartNs);
            return new ProbeResultEvent(
                    startedAt, job.monitorId(), job.workspaceId(), job.workspaceSlug(), job.monitorName(),
                    region, null, dnsMs, tlsMs, 0, totalMs,
                    false, false, "Request timed out after " + job.timeoutMs() + "ms",
                    sslDaysRemaining, sslSubject, sslIssuer
            );
        } catch (Exception ex) {
            int totalMs = toMillis(System.nanoTime() - totalStartNs);
            return new ProbeResultEvent(
                    startedAt, job.monitorId(), job.workspaceId(), job.workspaceSlug(), job.monitorName(),
                    region, null, dnsMs, tlsMs, 0, totalMs,
                    false, false, "Probe error: " + summarizeError(ex),
                    sslDaysRemaining, sslSubject, sslIssuer
            );
        }
    }

    private String validateJsonAssertion(String body, String dotPath, String expectedValue) {
        try {
            JsonNode current = jsonMapper.readTree(body);
            for (String segment : dotPath.split("\\.")) {
                if (current == null || !current.has(segment)) {
                    return "JSON key \"" + dotPath + "\" not found in response";
                }
                current = current.get(segment);
            }
            if (expectedValue != null && !expectedValue.isBlank()) {
                String actual = current.isString() ? current.asString() : current.toString();
                if (!actual.equals(expectedValue)) {
                    return "JSON assertion failed for \"" + dotPath + "\": expected \"" + expectedValue + "\" but got \"" + actual + "\"";
                }
            }
            return null;
        } catch (Exception ex) {
            return "Invalid JSON response while checking \"" + dotPath + "\": " + ex.getMessage();
        }
    }

    private HostPort parseTcpTarget(String raw) {
        String cleaned = raw.trim();
        if (cleaned.startsWith("tcp://")) {
            URI uri = URI.create(cleaned);
            return new HostPort(uri.getHost(), uri.getPort());
        }
        int idx = cleaned.lastIndexOf(':');
        if (idx <= 0) {
            throw new IllegalArgumentException("TCP URL must be host:port or tcp://host:port");
        }
        return new HostPort(cleaned.substring(0, idx), Integer.parseInt(cleaned.substring(idx + 1)));
    }

    private int computeLocalJitter(String host) {
        if (simulatedLocalJitterMs <= 0) {
            return 0;
        }
        if ("control-plane".equalsIgnoreCase(host) || "redis".equalsIgnoreCase(host)) {
            int half = Math.max(1, simulatedLocalJitterMs / 2);
            return simulatedLocalJitterMs + ThreadLocalRandom.current().nextInt(-half, half + 1);
        }
        return 0;
    }

    private static int toMillis(long nanos) {
        return (int) Math.max(0, nanos / 1_000_000L);
    }

    private static String summarizeError(Throwable ex) {
        Throwable root = ex;
        while (root.getCause() != null) {
            root = root.getCause();
        }
        String msg = root.getMessage();
        return (msg == null || msg.isBlank()) ? root.getClass().getSimpleName() : msg;
    }

    private static SSLContext buildPermissiveSslContext() {
        try {
            TrustManager[] trustAll = new TrustManager[]{
                    new X509TrustManager() {
                        @Override
                        public void checkClientTrusted(X509Certificate[] chain, String authType) {}

                        @Override
                        public void checkServerTrusted(X509Certificate[] chain, String authType) {}

                        @Override
                        public X509Certificate[] getAcceptedIssuers() {
                            return new X509Certificate[0];
                        }
                    }
            };
            SSLContext ctx = SSLContext.getInstance("TLS");
            ctx.init(null, trustAll, new SecureRandom());
            return ctx;
        } catch (Exception e) {
            throw new IllegalStateException("Unable to initialize test SSLContext", e);
        }
    }

    private record HostPort(String host, int port) {}
}
