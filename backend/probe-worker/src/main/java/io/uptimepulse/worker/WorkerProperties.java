package io.uptimepulse.worker;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "uptimepulse.worker")
public record WorkerProperties(
        String region,
        long pollIntervalMs,
        int batchSize,
        int simulatedJitterMs
) {
    public WorkerProperties {
        if (region == null || region.isBlank()) region = "eu-central";
        if (pollIntervalMs <= 0) pollIntervalMs = 1000;
        if (batchSize <= 0) batchSize = 50;
        if (simulatedJitterMs < 0) simulatedJitterMs = 0;
    }
}
