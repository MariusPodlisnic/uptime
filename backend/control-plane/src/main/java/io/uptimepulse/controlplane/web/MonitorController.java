package io.uptimepulse.controlplane.web;

import io.swagger.v3.oas.annotations.tags.Tag;
import io.uptimepulse.common.model.MonitorProtocol;
import io.uptimepulse.common.model.MonitorStatus;
import io.uptimepulse.controlplane.domain.Monitor;
import io.uptimepulse.controlplane.repository.CheckResultJdbcRepository;
import io.uptimepulse.controlplane.security.WorkspacePrincipal;
import io.uptimepulse.controlplane.service.MonitorService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/monitors")
@Tag(name = "Monitors & Telemetry")
public class MonitorController {

    public record MonitorPayload(
            @NotBlank String name,
            MonitorProtocol protocol,
            @NotBlank String url,
            String method,
            Map<String, String> headers,
            Integer intervalSeconds,
            Integer timeoutMs,
            Integer expectedStatus,
            Integer maxLatencyMs,
            String bodySubstring,
            String jsonKey,
            String jsonExpectedValue,
            List<String> regions,
            Boolean paused
    ) {
        public MonitorService.MonitorUpsertRequest toServiceRequest() {
            return new MonitorService.MonitorUpsertRequest(
                    name, protocol, url, method, headers,
                    intervalSeconds, timeoutMs, expectedStatus, maxLatencyMs,
                    bodySubstring, jsonKey, jsonExpectedValue, regions, paused
            );
        }
    }

    public record MonitorView(
            UUID id,
            UUID workspaceId,
            String name,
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
            boolean paused,
            MonitorStatus currentStatus,
            int consecutiveFailures,
            List<String> failingRegions,
            Instant lastCheckedAt,
            Integer lastLatencyMs,
            Integer sslDaysRemaining,
            String sslSubject,
            String sslIssuer,
            Instant createdAt,
            Instant updatedAt,
            double uptime90dPct,
            int p50Ms,
            int p95Ms,
            int p99Ms,
            List<CheckResultJdbcRepository.DailyUptimePoint> dailyBars
    ) {}

    public record MonitorMetricsView(
            MonitorView monitor,
            String range,
            String region,
            CheckResultJdbcRepository.LatencySummary summary,
            List<CheckResultJdbcRepository.LatencyPercentilePoint> latencySeries,
            Map<String, List<CheckResultJdbcRepository.LatencyPercentilePoint>> regionalSeries,
            List<CheckResultJdbcRepository.DailyUptimePoint> dailyBars,
            List<CheckResultJdbcRepository.RecentCheckRow> recentChecks
    ) {}

    private final MonitorService monitorService;
    private final CheckResultJdbcRepository checkResultRepository;

    public MonitorController(MonitorService monitorService, CheckResultJdbcRepository checkResultRepository) {
        this.monitorService = monitorService;
        this.checkResultRepository = checkResultRepository;
    }

    @GetMapping
    public List<MonitorView> list(@AuthenticationPrincipal WorkspacePrincipal principal) {
        return monitorService.listByWorkspace(principal.workspaceId()).stream()
                .map(m -> toView(m, true))
                .toList();
    }

    @GetMapping("/{monitorId}")
    public MonitorView get(
            @AuthenticationPrincipal WorkspacePrincipal principal,
            @PathVariable UUID monitorId
    ) {
        Monitor monitor = monitorService.getRequired(principal.workspaceId(), monitorId);
        return toView(monitor, true);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public MonitorView create(
            @AuthenticationPrincipal WorkspacePrincipal principal,
            @Valid @RequestBody MonitorPayload body
    ) {
        Monitor created = monitorService.create(principal.workspaceId(), body.toServiceRequest());
        return toView(created, true);
    }

    @PutMapping("/{monitorId}")
    public MonitorView update(
            @AuthenticationPrincipal WorkspacePrincipal principal,
            @PathVariable UUID monitorId,
            @Valid @RequestBody MonitorPayload body
    ) {
        Monitor updated = monitorService.update(principal.workspaceId(), monitorId, body.toServiceRequest());
        return toView(updated, true);
    }

    @PostMapping("/{monitorId}/toggle-pause")
    public MonitorView togglePause(
            @AuthenticationPrincipal WorkspacePrincipal principal,
            @PathVariable UUID monitorId
    ) {
        Monitor updated = monitorService.togglePause(principal.workspaceId(), monitorId);
        return toView(updated, true);
    }

    @PostMapping("/{monitorId}/trigger")
    public Map<String, Object> triggerNow(
            @AuthenticationPrincipal WorkspacePrincipal principal,
            @PathVariable UUID monitorId
    ) {
        Monitor monitor = monitorService.getRequired(principal.workspaceId(), monitorId);
        monitorService.triggerNow(principal.workspaceId(), monitorId);
        return Map.of(
                "triggered", !monitor.isPaused(),
                "monitorId", monitor.getId().toString(),
                "regions", monitor.getRegionsList(),
                "at", Instant.now().toString()
        );
    }

    @DeleteMapping("/{monitorId}")
    public Map<String, String> delete(
            @AuthenticationPrincipal WorkspacePrincipal principal,
            @PathVariable UUID monitorId
    ) {
        monitorService.delete(principal.workspaceId(), monitorId);
        return Map.of("deleted", monitorId.toString());
    }

    @GetMapping("/{monitorId}/metrics")
    public MonitorMetricsView metrics(
            @AuthenticationPrincipal WorkspacePrincipal principal,
            @PathVariable UUID monitorId,
            @RequestParam(defaultValue = "24h") String range,
            @RequestParam(defaultValue = "all") String region
    ) {
        Monitor monitor = monitorService.getRequired(principal.workspaceId(), monitorId);
        List<CheckResultJdbcRepository.DailyUptimePoint> bars = checkResultRepository.getDailyUptimeBars(monitorId, 90);
        CheckResultJdbcRepository.LatencySummary summary = checkResultRepository.getLatencySummary(monitorId, range);
        List<CheckResultJdbcRepository.LatencyPercentilePoint> series =
                checkResultRepository.getLatencyPercentilesSeries(monitorId, range, region);
        Map<String, List<CheckResultJdbcRepository.LatencyPercentilePoint>> regionalSeries =
                checkResultRepository.getRegionalLatencySeries(monitorId, range);
        List<CheckResultJdbcRepository.RecentCheckRow> recent = checkResultRepository.getRecentChecks(monitorId, 40);

        return new MonitorMetricsView(
                toViewWithData(monitor, summary, bars),
                range,
                region,
                summary,
                series,
                regionalSeries,
                bars,
                recent
        );
    }

    @GetMapping("/{monitorId}/uptime-bars")
    public List<CheckResultJdbcRepository.DailyUptimePoint> uptimeBars(
            @AuthenticationPrincipal WorkspacePrincipal principal,
            @PathVariable UUID monitorId,
            @RequestParam(defaultValue = "90") int days
    ) {
        monitorService.getRequired(principal.workspaceId(), monitorId);
        return checkResultRepository.getDailyUptimeBars(monitorId, days);
    }

    @GetMapping("/{monitorId}/checks")
    public List<CheckResultJdbcRepository.RecentCheckRow> recentChecks(
            @AuthenticationPrincipal WorkspacePrincipal principal,
            @PathVariable UUID monitorId,
            @RequestParam(defaultValue = "50") int limit
    ) {
        monitorService.getRequired(principal.workspaceId(), monitorId);
        return checkResultRepository.getRecentChecks(monitorId, limit);
    }

    private MonitorView toView(Monitor m, boolean includeBars) {
        List<CheckResultJdbcRepository.DailyUptimePoint> bars = includeBars
                ? checkResultRepository.getDailyUptimeBars(m.getId(), 90)
                : List.of();
        CheckResultJdbcRepository.LatencySummary summary = checkResultRepository.getLatencySummary(m.getId(), "24h");
        return toViewWithData(m, summary, bars);
    }

    private MonitorView toViewWithData(
            Monitor m,
            CheckResultJdbcRepository.LatencySummary summary,
            List<CheckResultJdbcRepository.DailyUptimePoint> bars
    ) {
        double uptime90d = computeUptimeFromBars(bars, summary.uptimePct());
        return new MonitorView(
                m.getId(),
                m.getWorkspaceId(),
                m.getName(),
                m.getProtocol(),
                m.getUrl(),
                m.getMethod(),
                monitorService.parseHeaders(m.getHeadersJson()),
                m.getIntervalSeconds(),
                m.getTimeoutMs(),
                m.getExpectedStatus(),
                m.getMaxLatencyMs(),
                m.getBodySubstring(),
                m.getJsonKey(),
                m.getJsonExpectedValue(),
                m.getRegionsList(),
                m.isPaused(),
                m.getCurrentStatus(),
                m.getConsecutiveFailures(),
                m.getFailingRegionsList(),
                m.getLastCheckedAt(),
                m.getLastLatencyMs(),
                m.getSslDaysRemaining(),
                m.getSslSubject(),
                m.getSslIssuer(),
                m.getCreatedAt(),
                m.getUpdatedAt(),
                uptime90d,
                summary.p50Ms(),
                summary.p95Ms(),
                summary.p99Ms(),
                bars
        );
    }

    public static double computeUptimeFromBars(List<CheckResultJdbcRepository.DailyUptimePoint> bars, double fallback) {
        long total = 0;
        long failed = 0;
        for (CheckResultJdbcRepository.DailyUptimePoint bar : bars) {
            total += bar.totalChecks();
            failed += bar.failedChecks();
        }
        if (total == 0) return fallback;
        long up = Math.max(0, total - failed);
        return Math.round((up * 10000.0) / total) / 100.0;
    }
}
