package io.uptimepulse.controlplane.web;

import io.swagger.v3.oas.annotations.tags.Tag;
import io.uptimepulse.common.model.IncidentStatus;
import io.uptimepulse.common.model.MonitorProtocol;
import io.uptimepulse.common.model.MonitorStatus;
import io.uptimepulse.controlplane.domain.Incident;
import io.uptimepulse.controlplane.domain.Monitor;
import io.uptimepulse.controlplane.domain.Workspace;
import io.uptimepulse.controlplane.repository.CheckResultJdbcRepository;
import io.uptimepulse.controlplane.repository.IncidentEventRepository;
import io.uptimepulse.controlplane.repository.IncidentRepository;
import io.uptimepulse.controlplane.repository.MonitorRepository;
import io.uptimepulse.controlplane.repository.WorkspaceRepository;
import io.uptimepulse.controlplane.service.MonitorService;
import io.uptimepulse.controlplane.service.SseHubService;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.time.Duration;
import java.time.Instant;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

@RestController
@RequestMapping("/api/v1/public")
@Tag(name = "Public Status Page")
public class PublicStatusController {

    public record PublicWorkspaceInfo(String name, String slug, String customDomain, String plan) {}

    public record PublicComponentView(
            UUID id,
            String name,
            MonitorProtocol protocol,
            MonitorStatus status,
            Integer lastLatencyMs,
            Instant lastCheckedAt,
            Integer sslDaysRemaining,
            List<String> regions,
            double uptime90dPct,
            int p50Ms,
            int p95Ms,
            List<CheckResultJdbcRepository.DailyUptimePoint> dailyBars
    ) {}

    public record PublicIncidentEventView(String eventType, String message, Instant createdAt) {}

    public record PublicIncidentView(
            UUID id,
            String monitorName,
            IncidentStatus status,
            String severity,
            String title,
            String rootCauseSummary,
            List<String> affectedRegions,
            Instant startedAt,
            Instant resolvedAt,
            long durationSeconds,
            List<PublicIncidentEventView> events
    ) {}

    public record PublicStatusPageResponse(
            PublicWorkspaceInfo workspace,
            String overallStatus,
            String overallBanner,
            double overallUptime90dPct,
            Instant updatedAt,
            List<MonitorService.WorkerNodeStatus> workerFleet,
            List<PublicComponentView> components,
            List<PublicIncidentView> activeIncidents,
            List<PublicIncidentView> recentIncidents
    ) {}

    private final WorkspaceRepository workspaceRepository;
    private final MonitorRepository monitorRepository;
    private final IncidentRepository incidentRepository;
    private final IncidentEventRepository incidentEventRepository;
    private final CheckResultJdbcRepository checkResultRepository;
    private final MonitorService monitorService;
    private final SseHubService sseHubService;

    public PublicStatusController(
            WorkspaceRepository workspaceRepository,
            MonitorRepository monitorRepository,
            IncidentRepository incidentRepository,
            IncidentEventRepository incidentEventRepository,
            CheckResultJdbcRepository checkResultRepository,
            MonitorService monitorService,
            SseHubService sseHubService
    ) {
        this.workspaceRepository = workspaceRepository;
        this.monitorRepository = monitorRepository;
        this.incidentRepository = incidentRepository;
        this.incidentEventRepository = incidentEventRepository;
        this.checkResultRepository = checkResultRepository;
        this.monitorService = monitorService;
        this.sseHubService = sseHubService;
    }

    @GetMapping("/status/{slug}")
    public PublicStatusPageResponse bySlug(@PathVariable String slug) {
        Workspace ws = workspaceRepository.findBySlug(slug.trim().toLowerCase())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Status page not found for slug: " + slug));
        return buildStatusPage(ws);
    }

    @GetMapping("/status/resolve")
    public PublicStatusPageResponse byCustomDomain(
            @RequestParam(required = false) String host,
            HttpServletRequest request
    ) {
        String candidate = (host != null && !host.isBlank()) ? host.trim() : request.getServerName();
        if (candidate != null && candidate.contains(":")) {
            candidate = candidate.substring(0, candidate.indexOf(':'));
        }
        String normalized = candidate != null ? candidate.toLowerCase() : "";

        Optional<Workspace> wsOpt = workspaceRepository.findByCustomDomainIgnoreCase(normalized);
        if (wsOpt.isEmpty() && normalized.contains(".")) {
            // Subdomain routing support: e.g. acme-corp.uptimepulse.local -> slug "acme-corp"
            String subdomain = normalized.substring(0, normalized.indexOf('.'));
            wsOpt = workspaceRepository.findBySlug(subdomain);
        }

        Workspace ws = wsOpt.orElseThrow(() ->
                new ResponseStatusException(HttpStatus.NOT_FOUND, "No status page mapped to host: " + normalized));
        return buildStatusPage(ws);
    }

    @GetMapping(value = "/status/{slug}/stream", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    public SseEmitter publicStream(@PathVariable String slug) {
        String normalized = slug.trim().toLowerCase();
        if (!workspaceRepository.existsBySlug(normalized)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Status page not found for slug: " + slug);
        }
        return sseHubService.subscribePublicStatus(normalized);
    }

    @GetMapping(value = "/status/{slug}/badge.svg", produces = "image/svg+xml;charset=UTF-8")
    public ResponseEntity<String> statusBadgeSvg(
            @PathVariable String slug,
            @RequestParam(required = false) String label
    ) {
        Workspace ws = workspaceRepository.findBySlug(slug.trim().toLowerCase())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Status page not found for slug: " + slug));

        PublicStatusPageResponse page = buildStatusPage(ws);
        String leftText = (label != null && !label.isBlank()) ? label.trim() : ws.getName();
        String statusWord = switch (page.overallStatus()) {
            case "OPERATIONAL" -> "operational";
            case "DEGRADED" -> "degraded";
            case "PARTIAL_OUTAGE" -> "partial outage";
            default -> "major outage";
        };
        String rightText = String.format("%s · %.2f%%", statusWord, page.overallUptime90dPct());
        String rightColor = switch (page.overallStatus()) {
            case "OPERATIONAL" -> "#10b981";
            case "DEGRADED" -> "#f59e0b";
            default -> "#f43f5e";
        };

        String svg = renderStatusBadgeSvg(leftText, rightText, rightColor);
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noCache().mustRevalidate())
                .header("Content-Type", "image/svg+xml;charset=UTF-8")
                .body(svg);
    }

    static String renderStatusBadgeSvg(String leftLabel, String rightLabel, String rightHexColor) {
        String leftEsc = escapeXml(leftLabel);
        String rightEsc = escapeXml(rightLabel);
        int leftWidth = Math.max(54, leftLabel.length() * 7 + 18);
        int rightWidth = Math.max(88, rightLabel.length() * 6 + 26);
        int totalWidth = leftWidth + rightWidth;
        int leftCenter = leftWidth / 2;
        int rightCenter = leftWidth + (rightWidth / 2);

        return """
                <svg xmlns="http://www.w3.org/2000/svg" width="%d" height="22" role="img" aria-label="%s: %s">
                  <title>%s: %s</title>
                  <linearGradient id="s" x2="0" y2="100%%">
                    <stop offset="0" stop-color="#fff" stop-opacity=".12"/>
                    <stop offset="1" stop-opacity=".12"/>
                  </linearGradient>
                  <clipPath id="r">
                    <rect width="%d" height="22" rx="4" fill="#fff"/>
                  </clipPath>
                  <g clip-path="url(#r)">
                    <rect width="%d" height="22" fill="#0f172a"/>
                    <rect x="%d" width="%d" height="22" fill="%s"/>
                    <rect width="%d" height="22" fill="url(#s)"/>
                  </g>
                  <g fill="#fff" text-anchor="middle" font-family="Verdana,Geneva,DejaVu Sans,sans-serif" text-rendering="geometricPrecision" font-size="11">
                    <text x="%d" y="15" fill="#010101" fill-opacity=".3">%s</text>
                    <text x="%d" y="14" fill="#e2e8f0">%s</text>
                    <text x="%d" y="15" fill="#010101" fill-opacity=".35">%s</text>
                    <text x="%d" y="14" fill="#ffffff" font-weight="600">%s</text>
                  </g>
                </svg>
                """.formatted(
                totalWidth, leftEsc, rightEsc,
                leftEsc, rightEsc,
                totalWidth,
                leftWidth,
                leftWidth, rightWidth, rightHexColor,
                totalWidth,
                leftCenter, leftEsc,
                leftCenter, leftEsc,
                rightCenter, rightEsc,
                rightCenter, rightEsc
        );
    }

    private static String escapeXml(String input) {
        if (input == null) return "";
        return input.replace("&", "&amp;")
                .replace("<", "&lt;")
                .replace(">", "&gt;")
                .replace("\"", "&quot;")
                .replace("'", "&apos;");
    }

    private PublicStatusPageResponse buildStatusPage(Workspace ws) {
        List<Monitor> allMonitors = monitorRepository.findByWorkspaceIdOrderByCreatedAtAsc(ws.getId());
        Map<UUID, Monitor> monitorMap = allMonitors.stream()
                .collect(Collectors.toMap(Monitor::getId, Function.identity()));

        List<Monitor> visibleMonitors = allMonitors.stream()
                .filter(m -> !m.isPaused())
                .toList();

        int outageCount = 0;
        int degradedCount = 0;
        double uptimeSum = 0.0;

        List<PublicComponentView> components = visibleMonitors.stream().map(m -> {
            List<CheckResultJdbcRepository.DailyUptimePoint> bars = checkResultRepository.getDailyUptimeBars(m.getId(), 90);
            CheckResultJdbcRepository.LatencySummary summary = checkResultRepository.getLatencySummary(m.getId(), "24h");
            double uptime90d = MonitorController.computeUptimeFromBars(bars, summary.uptimePct());
            return new PublicComponentView(
                    m.getId(),
                    m.getName(),
                    m.getProtocol(),
                    m.getCurrentStatus(),
                    m.getLastLatencyMs(),
                    m.getLastCheckedAt(),
                    m.getSslDaysRemaining(),
                    m.getRegionsList(),
                    uptime90d,
                    summary.p50Ms(),
                    summary.p95Ms(),
                    bars
            );
        }).toList();

        for (PublicComponentView c : components) {
            if (c.status() == MonitorStatus.OUTAGE) outageCount++;
            else if (c.status() == MonitorStatus.DEGRADED) degradedCount++;
            uptimeSum += c.uptime90dPct();
        }

        String overallStatus;
        String overallBanner;
        if (outageCount > 0) {
            overallStatus = outageCount == components.size() && components.size() > 1 ? "MAJOR_OUTAGE" : "PARTIAL_OUTAGE";
            overallBanner = outageCount == 1
                    ? "Partial Service Outage — 1 component disrupted"
                    : "Major Service Outage — " + outageCount + " components disrupted";
        } else if (degradedCount > 0) {
            overallStatus = "DEGRADED";
            overallBanner = "Degraded Performance — elevated latency or transient check failure";
        } else {
            overallStatus = "OPERATIONAL";
            overallBanner = "All Systems Operational";
        }

        double overallUptime = components.isEmpty()
                ? 100.0
                : Math.round((uptimeSum / components.size()) * 100.0) / 100.0;

        List<Incident> allIncidents = incidentRepository.findByWorkspaceIdOrderByStartedAtDesc(ws.getId());
        List<PublicIncidentView> active = allIncidents.stream()
                .filter(i -> i.getStatus() != IncidentStatus.RESOLVED)
                .map(i -> toPublicIncident(i, monitorMap.get(i.getMonitorId())))
                .toList();

        List<PublicIncidentView> recent = allIncidents.stream()
                .filter(i -> i.getStatus() == IncidentStatus.RESOLVED)
                .limit(15)
                .map(i -> toPublicIncident(i, monitorMap.get(i.getMonitorId())))
                .toList();

        return new PublicStatusPageResponse(
                new PublicWorkspaceInfo(ws.getName(), ws.getSlug(), ws.getCustomDomain(), ws.getPlan()),
                overallStatus,
                overallBanner,
                overallUptime,
                Instant.now(),
                monitorService.getWorkerFleetStatus(),
                components,
                active,
                recent
        );
    }

    private PublicIncidentView toPublicIncident(Incident inc, Monitor monitor) {
        List<PublicIncidentEventView> events = incidentEventRepository.findByIncidentIdOrderByCreatedAtAsc(inc.getId())
                .stream()
                .map(e -> new PublicIncidentEventView(e.getEventType(), e.getMessage(), e.getCreatedAt()))
                .toList();

        List<String> regions = (inc.getAffectedRegionsCsv() == null || inc.getAffectedRegionsCsv().isBlank())
                ? List.of()
                : Arrays.stream(inc.getAffectedRegionsCsv().split(","))
                        .map(String::trim)
                        .filter(s -> !s.isBlank())
                        .toList();

        Instant end = inc.getResolvedAt() != null ? inc.getResolvedAt() : Instant.now();
        long duration = Math.max(0, Duration.between(inc.getStartedAt(), end).getSeconds());

        return new PublicIncidentView(
                inc.getId(),
                monitor != null ? monitor.getName() : "Component",
                inc.getStatus(),
                inc.getSeverity(),
                inc.getTitle(),
                inc.getRootCauseSummary(),
                regions,
                inc.getStartedAt(),
                inc.getResolvedAt(),
                duration,
                events
        );
    }
}
