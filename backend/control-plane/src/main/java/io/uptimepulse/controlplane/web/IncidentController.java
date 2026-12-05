package io.uptimepulse.controlplane.web;

import io.swagger.v3.oas.annotations.tags.Tag;
import io.uptimepulse.common.model.IncidentStatus;
import io.uptimepulse.common.model.MonitorStatus;
import io.uptimepulse.controlplane.domain.Incident;
import io.uptimepulse.controlplane.domain.IncidentEvent;
import io.uptimepulse.controlplane.domain.Monitor;
import io.uptimepulse.controlplane.domain.Workspace;
import io.uptimepulse.controlplane.repository.IncidentEventRepository;
import io.uptimepulse.controlplane.repository.IncidentRepository;
import io.uptimepulse.controlplane.repository.MonitorRepository;
import io.uptimepulse.controlplane.repository.WorkspaceRepository;
import io.uptimepulse.controlplane.security.WorkspacePrincipal;
import io.uptimepulse.controlplane.service.AlertDispatcherService;
import io.uptimepulse.controlplane.service.SseHubService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.Duration;
import java.time.Instant;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

@RestController
@RequestMapping("/api/v1/incidents")
@Tag(name = "Incidents & Timeline")
public class IncidentController {

    public record NotePayload(@NotBlank String message) {}

    public record IncidentEventView(UUID id, String eventType, String message, Instant createdAt) {}

    public record IncidentView(
            UUID id,
            UUID workspaceId,
            UUID monitorId,
            String monitorName,
            String monitorUrl,
            IncidentStatus status,
            String severity,
            String title,
            String rootCauseSummary,
            List<String> affectedRegions,
            Instant startedAt,
            Instant acknowledgedAt,
            Instant resolvedAt,
            long durationSeconds,
            List<IncidentEventView> events
    ) {}

    private final IncidentRepository incidentRepository;
    private final IncidentEventRepository incidentEventRepository;
    private final MonitorRepository monitorRepository;
    private final WorkspaceRepository workspaceRepository;
    private final AlertDispatcherService alertDispatcher;
    private final SseHubService sseHub;

    public IncidentController(
            IncidentRepository incidentRepository,
            IncidentEventRepository incidentEventRepository,
            MonitorRepository monitorRepository,
            WorkspaceRepository workspaceRepository,
            AlertDispatcherService alertDispatcher,
            SseHubService sseHub
    ) {
        this.incidentRepository = incidentRepository;
        this.incidentEventRepository = incidentEventRepository;
        this.monitorRepository = monitorRepository;
        this.workspaceRepository = workspaceRepository;
        this.alertDispatcher = alertDispatcher;
        this.sseHub = sseHub;
    }

    @GetMapping
    public List<IncidentView> list(
            @AuthenticationPrincipal WorkspacePrincipal principal,
            @RequestParam(required = false) IncidentStatus status
    ) {
        Map<UUID, Monitor> monitorsById = monitorRepository.findByWorkspaceIdOrderByCreatedAtAsc(principal.workspaceId())
                .stream()
                .collect(Collectors.toMap(Monitor::getId, Function.identity()));

        return incidentRepository.findByWorkspaceIdOrderByStartedAtDesc(principal.workspaceId()).stream()
                .filter(i -> status == null || i.getStatus() == status)
                .map(i -> toView(i, monitorsById.get(i.getMonitorId())))
                .toList();
    }

    @GetMapping("/{incidentId}")
    public IncidentView get(
            @AuthenticationPrincipal WorkspacePrincipal principal,
            @PathVariable UUID incidentId
    ) {
        Incident inc = requireIncident(principal.workspaceId(), incidentId);
        Monitor monitor = monitorRepository.findById(inc.getMonitorId()).orElse(null);
        return toView(inc, monitor);
    }

    @PostMapping("/{incidentId}/acknowledge")
    @Transactional
    public IncidentView acknowledge(
            @AuthenticationPrincipal WorkspacePrincipal principal,
            @PathVariable UUID incidentId
    ) {
        Incident inc = requireIncident(principal.workspaceId(), incidentId);
        if (inc.getStatus() == IncidentStatus.RESOLVED) {
            throw new IllegalArgumentException("Incident is already resolved");
        }
        inc.setStatus(IncidentStatus.ACKNOWLEDGED);
        if (inc.getAcknowledgedAt() == null) {
            inc.setAcknowledgedAt(Instant.now());
        }
        incidentRepository.save(inc);

        appendEvent(inc.getId(), "ACKNOWLEDGED",
                "Incident acknowledged by " + principal.email() + ".");

        Monitor monitor = monitorRepository.findById(inc.getMonitorId()).orElse(null);
        publishSse("incident.updated", principal.workspaceId(), inc, monitor);
        return toView(inc, monitor);
    }

    @PostMapping("/{incidentId}/resolve")
    @Transactional
    public IncidentView resolve(
            @AuthenticationPrincipal WorkspacePrincipal principal,
            @PathVariable UUID incidentId,
            @RequestBody(required = false) Map<String, String> payload
    ) {
        Incident inc = requireIncident(principal.workspaceId(), incidentId);
        if (inc.getStatus() == IncidentStatus.RESOLVED) {
            Monitor m = monitorRepository.findById(inc.getMonitorId()).orElse(null);
            return toView(inc, m);
        }

        inc.setStatus(IncidentStatus.RESOLVED);
        inc.setResolvedAt(Instant.now());
        incidentRepository.save(inc);

        String note = payload != null ? payload.getOrDefault("note", "").trim() : "";
        String msg = note.isBlank()
                ? "Manually resolved by " + principal.email() + "."
                : "Resolved by " + principal.email() + ": " + note;
        appendEvent(inc.getId(), "RESOLVED", msg);

        Monitor monitor = monitorRepository.findById(inc.getMonitorId()).orElse(null);
        if (monitor != null && !monitor.isPaused() && monitor.getCurrentStatus() == MonitorStatus.OUTAGE) {
            monitor.setCurrentStatus(MonitorStatus.OPERATIONAL);
            monitor.setConsecutiveFailures(0);
            monitor.setFailingRegionsList(List.of());
            monitor.setUpdatedAt(Instant.now());
            monitorRepository.save(monitor);
            alertDispatcher.dispatchIncidentAlert(principal.workspaceId(), monitor, inc, "INCIDENT_RESOLVED");
        }

        publishSse("incident.resolved", principal.workspaceId(), inc, monitor);
        return toView(inc, monitor);
    }

    @PostMapping("/{incidentId}/notes")
    @Transactional
    public IncidentView addNote(
            @AuthenticationPrincipal WorkspacePrincipal principal,
            @PathVariable UUID incidentId,
            @Valid @RequestBody NotePayload body
    ) {
        Incident inc = requireIncident(principal.workspaceId(), incidentId);
        appendEvent(inc.getId(), "NOTE", principal.email() + ": " + body.message().trim());
        Monitor monitor = monitorRepository.findById(inc.getMonitorId()).orElse(null);
        publishSse("incident.updated", principal.workspaceId(), inc, monitor);
        return toView(inc, monitor);
    }

    private Incident requireIncident(UUID workspaceId, UUID incidentId) {
        return incidentRepository.findByIdAndWorkspaceId(incidentId, workspaceId)
                .orElseThrow(() -> new IllegalArgumentException("Incident not found: " + incidentId));
    }

    private void appendEvent(UUID incidentId, String type, String message) {
        IncidentEvent ev = new IncidentEvent();
        ev.setId(UUID.randomUUID());
        ev.setIncidentId(incidentId);
        ev.setEventType(type);
        ev.setMessage(message);
        ev.setCreatedAt(Instant.now());
        incidentEventRepository.save(ev);
    }

    private void publishSse(String eventType, UUID workspaceId, Incident inc, Monitor monitor) {
        String slug = workspaceRepository.findById(workspaceId).map(Workspace::getSlug).orElse("");
        sseHub.publishEvent(eventType, workspaceId, slug, Map.of(
                "incidentId", inc.getId().toString(),
                "monitorId", inc.getMonitorId().toString(),
                "monitorName", monitor != null ? monitor.getName() : "Monitor",
                "status", inc.getStatus().name(),
                "title", inc.getTitle(),
                "rootCauseSummary", inc.getRootCauseSummary() != null ? inc.getRootCauseSummary() : "",
                "affectedRegions", inc.getAffectedRegionsCsv(),
                "startedAt", inc.getStartedAt().toString(),
                "resolvedAt", inc.getResolvedAt() != null ? inc.getResolvedAt().toString() : ""
        ));
    }

    public IncidentView toView(Incident inc, Monitor monitor) {
        List<IncidentEventView> events = incidentEventRepository.findByIncidentIdOrderByCreatedAtAsc(inc.getId())
                .stream()
                .map(e -> new IncidentEventView(e.getId(), e.getEventType(), e.getMessage(), e.getCreatedAt()))
                .toList();

        List<String> regions = (inc.getAffectedRegionsCsv() == null || inc.getAffectedRegionsCsv().isBlank())
                ? List.of()
                : Arrays.stream(inc.getAffectedRegionsCsv().split(","))
                        .map(String::trim)
                        .filter(s -> !s.isBlank())
                        .toList();

        Instant end = inc.getResolvedAt() != null ? inc.getResolvedAt() : Instant.now();
        long durationSec = Math.max(0, Duration.between(inc.getStartedAt(), end).getSeconds());

        return new IncidentView(
                inc.getId(),
                inc.getWorkspaceId(),
                inc.getMonitorId(),
                monitor != null ? monitor.getName() : "Deleted Monitor",
                monitor != null ? monitor.getUrl() : "",
                inc.getStatus(),
                inc.getSeverity(),
                inc.getTitle(),
                inc.getRootCauseSummary(),
                regions,
                inc.getStartedAt(),
                inc.getAcknowledgedAt(),
                inc.getResolvedAt(),
                durationSec,
                events
        );
    }
}
