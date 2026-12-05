package io.uptimepulse.controlplane.service;

import io.uptimepulse.common.security.HmacSigner;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;

@Service
public class ChaosTargetService {

    public enum ChaosMode {
        HEALTHY,
        DEGRADED,
        OUTAGE_500,
        OUTAGE_503,
        BAD_BODY,
        FLAPPING
    }

    public record ChaosConfig(
            String targetName,
            ChaosMode mode,
            int artificialLatencyMs,
            Instant updatedAt
    ) {}

    public record WebhookSinkRecord(
            Instant receivedAt,
            String eventType,
            String signatureHeader,
            boolean signatureValid,
            String payload
    ) {}

    public static final String DEMO_WEBHOOK_SECRET = "whsec_uptimepulse_acme_demo_2026";

    private final Map<String, ChaosConfig> configs = new ConcurrentHashMap<>();
    private final Map<String, AtomicInteger> flapCounters = new ConcurrentHashMap<>();
    private final Deque<WebhookSinkRecord> webhookSink = new ArrayDeque<>();

    public ChaosTargetService() {
        configs.put("checkout", new ChaosConfig("checkout", ChaosMode.HEALTHY, 35, Instant.now()));
        configs.put("payments", new ChaosConfig("payments", ChaosMode.HEALTHY, 48, Instant.now()));
    }

    public List<ChaosConfig> getAllConfigs() {
        return List.of(getConfig("checkout"), getConfig("payments"));
    }

    public ChaosConfig getConfig(String targetName) {
        return configs.computeIfAbsent(targetName,
                k -> new ChaosConfig(k, ChaosMode.HEALTHY, 35, Instant.now()));
    }

    public ChaosConfig updateConfig(String targetName, ChaosMode mode, int latencyMs) {
        int clamped = Math.max(0, Math.min(latencyMs, 8000));
        ChaosConfig updated = new ChaosConfig(targetName, mode, clamped, Instant.now());
        configs.put(targetName, updated);
        return updated;
    }

    public boolean nextFlapIsError(String targetName) {
        int count = flapCounters.computeIfAbsent(targetName, k -> new AtomicInteger()).incrementAndGet();
        return count % 2 == 0;
    }

    public synchronized WebhookSinkRecord recordWebhook(String eventType, String signatureHeader, String payload) {
        boolean valid = HmacSigner.verify(payload, DEMO_WEBHOOK_SECRET, signatureHeader);
        WebhookSinkRecord rec = new WebhookSinkRecord(Instant.now(), eventType, signatureHeader, valid, payload);
        webhookSink.addFirst(rec);
        while (webhookSink.size() > 25) {
            webhookSink.removeLast();
        }
        return rec;
    }

    public synchronized List<WebhookSinkRecord> getRecentWebhooks() {
        return new ArrayList<>(webhookSink);
    }
}
