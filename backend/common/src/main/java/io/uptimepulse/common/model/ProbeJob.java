package io.uptimepulse.common.model;

import java.util.List;
import java.util.Map;
import java.util.UUID;

public record ProbeJob(
        UUID monitorId,
        UUID workspaceId,
        String workspaceSlug,
        String monitorName,
        MonitorProtocol protocol,
        String url,
        String method,
        Map<String, String> headers,
        int intervalSeconds,
        int timeoutMs,
        Integer expectedStatus,
        Integer maxLatencyMs,
        String bodySubstring,
        String jsonKey,
        String jsonExpectedValue,
        List<String> regions,
        boolean paused
) {}
