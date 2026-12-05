package io.uptimepulse.controlplane.web;

import io.swagger.v3.oas.annotations.tags.Tag;
import io.uptimepulse.common.model.IncidentStatus;
import io.uptimepulse.common.model.MonitorStatus;
import io.uptimepulse.controlplane.domain.Monitor;
import io.uptimepulse.controlplane.domain.Workspace;
import io.uptimepulse.controlplane.repository.CheckResultJdbcRepository;
import io.uptimepulse.controlplane.repository.IncidentRepository;
import io.uptimepulse.controlplane.repository.WorkspaceRepository;
import io.uptimepulse.controlplane.security.WorkspacePrincipal;
import io.uptimepulse.controlplane.service.AuthService;
import io.uptimepulse.controlplane.service.MonitorService;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.time.Instant;
import java.util.List;

@RestController
@RequestMapping("/api/v1/workspace")
@Tag(name = "Workspace & Fleet Overview")
public class WorkspaceController {

    public record UpdateWorkspacePayload(String name, String slug, String customDomain) {}

    public record WorkspaceOverview(
            AuthService.WorkspaceSummary workspace,
            int totalMonitors,
            int operationalCount,
            int degradedCount,
            int outageCount,
            int pausedCount,
            long activeIncidents,
            double overallUptimePct,
            int avgP95Ms,
            Integer minSslDaysRemaining,
            List<MonitorService.WorkerNodeStatus> workerFleet,
            Instant generatedAt
    ) {}

    private final WorkspaceRepository workspaceRepository;
    private final MonitorService monitorService;
    private final IncidentRepository incidentRepository;
    private final CheckResultJdbcRepository checkResultRepository;

    public WorkspaceController(
            WorkspaceRepository workspaceRepository,
            MonitorService monitorService,
            IncidentRepository incidentRepository,
            CheckResultJdbcRepository checkResultRepository
    ) {
        this.workspaceRepository = workspaceRepository;
        this.monitorService = monitorService;
        this.incidentRepository = incidentRepository;
        this.checkResultRepository = checkResultRepository;
    }

    @GetMapping("/overview")
    public WorkspaceOverview overview(@AuthenticationPrincipal WorkspacePrincipal principal) {
        Workspace ws = workspaceRepository.findById(principal.workspaceId())
                .orElseThrow(() -> new IllegalArgumentException("Workspace not found"));

        List<Monitor> monitors = monitorService.listByWorkspace(ws.getId());
        int operational = 0;
        int degraded = 0;
        int outage = 0;
        int paused = 0;
        double uptimeSum = 0.0;
        int uptimeCount = 0;
        int p95Sum = 0;
        int p95Count = 0;
        Integer minSsl = null;

        for (Monitor m : monitors) {
            if (m.isPaused() || m.getCurrentStatus() == MonitorStatus.PAUSED) {
                paused++;
            } else if (m.getCurrentStatus() == MonitorStatus.OUTAGE) {
                outage++;
            } else if (m.getCurrentStatus() == MonitorStatus.DEGRADED) {
                degraded++;
            } else {
                operational++;
            }

            if (m.getSslDaysRemaining() != null) {
                minSsl = (minSsl == null) ? m.getSslDaysRemaining() : Math.min(minSsl, m.getSslDaysRemaining());
            }

            CheckResultJdbcRepository.LatencySummary summary = checkResultRepository.getLatencySummary(m.getId(), "24h");
            if (summary.totalChecks() > 0) {
                uptimeSum += summary.uptimePct();
                uptimeCount++;
                p95Sum += summary.p95Ms();
                p95Count++;
            }
        }

        long activeIncidents = incidentRepository.countByWorkspaceIdAndStatusIn(
                ws.getId(), List.of(IncidentStatus.OPEN, IncidentStatus.ACKNOWLEDGED));

        double overallUptime = uptimeCount > 0
                ? Math.round((uptimeSum / uptimeCount) * 100.0) / 100.0
                : 100.0;
        int avgP95 = p95Count > 0 ? Math.round((float) p95Sum / p95Count) : 0;

        return new WorkspaceOverview(
                new AuthService.WorkspaceSummary(ws.getId(), ws.getName(), ws.getSlug(), ws.getPlan(), ws.getCustomDomain()),
                monitors.size(),
                operational,
                degraded,
                outage,
                paused,
                activeIncidents,
                overallUptime,
                avgP95,
                minSsl,
                monitorService.getWorkerFleetStatus(),
                Instant.now()
        );
    }

    @PatchMapping
    @Transactional
    public AuthService.WorkspaceSummary update(
            @AuthenticationPrincipal WorkspacePrincipal principal,
            @RequestBody UpdateWorkspacePayload body
    ) {
        Workspace ws = workspaceRepository.findById(principal.workspaceId())
                .orElseThrow(() -> new IllegalArgumentException("Workspace not found"));

        if (body.name() != null && !body.name().isBlank()) {
            ws.setName(body.name().trim());
        }
        if (body.slug() != null && !body.slug().isBlank()) {
            String normalized = body.slug().trim().toLowerCase()
                    .replaceAll("[^a-z0-9]+", "-")
                    .replaceAll("(^-|-$)", "");
            if (normalized.isBlank()) {
                throw new IllegalArgumentException("Slug must contain alphanumeric characters");
            }
            if (!normalized.equals(ws.getSlug()) && workspaceRepository.existsBySlug(normalized)) {
                throw new IllegalArgumentException("Workspace slug '" + normalized + "' is already taken");
            }
            ws.setSlug(normalized);
        }
        if (body.customDomain() != null) {
            String domain = body.customDomain().trim().toLowerCase();
            ws.setCustomDomain(domain.isBlank() ? null : domain);
        }
        workspaceRepository.save(ws);
        return new AuthService.WorkspaceSummary(ws.getId(), ws.getName(), ws.getSlug(), ws.getPlan(), ws.getCustomDomain());
    }
}
