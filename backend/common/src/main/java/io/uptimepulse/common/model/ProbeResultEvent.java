package io.uptimepulse.common.model;

import java.time.Instant;
import java.util.UUID;

public record ProbeResultEvent(
        Instant time,
        UUID monitorId,
        UUID workspaceId,
        String workspaceSlug,
        String monitorName,
        String region,
        Integer statusCode,
        int dnsMs,
        int tlsMs,
        int ttfbMs,
        int totalMs,
        boolean up,
        boolean degraded,
        String errorReason,
        Integer sslDaysRemaining,
        String sslSubject,
        String sslIssuer
) {}
