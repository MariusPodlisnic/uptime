package io.uptimepulse.controlplane.service;

import io.uptimepulse.common.model.IncidentStatus;
import io.uptimepulse.common.model.MonitorStatus;
import io.uptimepulse.common.model.ProbeResultEvent;
import io.uptimepulse.controlplane.domain.Incident;
import io.uptimepulse.controlplane.domain.IncidentEvent;
import io.uptimepulse.controlplane.domain.Monitor;
import io.uptimepulse.controlplane.domain.Workspace;
import io.uptimepulse.controlplane.repository.CheckResultJdbcRepository;
import io.uptimepulse.controlplane.repository.IncidentEventRepository;
import io.uptimepulse.controlplane.repository.IncidentRepository;
import io.uptimepulse.controlplane.repository.MonitorRepository;
import io.uptimepulse.controlplane.repository.WorkspaceRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

/**
 * Incident State Machine:
 *   OPERATIONAL -> DEGRADED -> OUTAGE -> RESOLVED (OPERATIONAL)
 *
 * Anti-flapping policy:
 *   - 1 failure transitions monitor to DEGRADED (no incident spam)
 *   - >= 2 consecutive failures (confirmed across multiple regions when multi-region enabled)
 *     transitions monitor to OUTAGE, creates an OPEN incident, and dispatches alerts.
 *   - Recovery from a healthy probe resets failure counters, transitions back to OPERATIONAL,
 *     resolves any active incident, and dispatches INCIDENT_RESOLVED alerts.
 */
@Service
public class IncidentStateMachineService {

    private static final Logger log = LoggerFactory.getLogger(IncidentStateMachineService.class);
    private static final List<IncidentStatus> ACTIVE_STATUSES = List.of(IncidentStatus.OPEN, IncidentStatus.ACKNOWLEDGED);

    private final MonitorRepository monitorRepository;
    private final WorkspaceRepository workspaceRepository;
    private final IncidentRepository incidentRepository;
    private final IncidentEventRepository incidentEventRepository;
    private final CheckResultJdbcRepository checkResultRepository;
    private final AlertDispatcherService alertDispatcher;
    private final SseHubService sseHub;

    public IncidentStateMachineService(
            MonitorRepository monitorRepository,
            WorkspaceRepository workspaceRepository,
            IncidentRepository incidentRepository,
            IncidentEventRepository incidentEventRepository,
            CheckResultJdbcRepository checkResultRepository,
            AlertDispatcherService alertDispatcher,
            SseHubService sseHub
    ) {
        this.monitorRepository = monitorRepository;
        this.workspaceRepository = workspaceRepository;
        this.incidentRepository = incidentRepository;
        this.incidentEventRepository = incidentEventRepository;
        this.checkResultRepository = checkResultRepository;
        this.alertDispatcher = alertDispatcher;
        this.sseHub = sseHub;
    }

    @Transactional
    public void processProbeResult(ProbeResultEvent event) {
        Optional<Monitor> monitorOpt = monitorRepository.findById(event.monitorId());
        if (monitorOpt.isEmpty()) {
            return;
        }
        Monitor monitor = monitorOpt.get();
        if (monitor.isPaused()) {
            return;
        }

        // 1. Persist raw probe check into TimescaleDB hypertable
        checkResultRepository.insert(event);

        // 2. Update live telemetry snapshot on monitor
        monitor.setLastCheckedAt(event.time());
        monitor.setLastLatencyMs(event.totalMs());
        if (event.sslDaysRemaining() != null) {
            monitor.setSslDaysRemaining(event.sslDaysRemaining());
            monitor.setSslSubject(event.sslSubject());
            monitor.setSslIssuer(event.sslIssuer());
        }

        String workspaceSlug = event.workspaceSlug();
        if (workspaceSlug == null || workspaceSlug.isBlank()) {
            workspaceSlug = workspaceRepository.findById(monitor.getWorkspaceId())
                    .map(Workspace::getSlug)
                    .orElse("");
        }

        MonitorStatus previousStatus = monitor.getCurrentStatus();

        // 3. State Machine transitions
        if (!event.up()) {
            handleHardFailure(monitor, event, workspaceSlug);
        } else if (event.degraded()) {
            handleDegradedProbe(monitor, event, workspaceSlug);
        } else {
            handleHealthyProbe(monitor, event, workspaceSlug);
        }

        monitor.setUpdatedAt(Instant.now());
        monitorRepository.save(monitor);

        // 4. Fan out live probe result over Redis Pub/Sub -> SSE
        sseHub.publishEvent("probe.result", monitor.getWorkspaceId(), workspaceSlug, Map.ofEntries(
                Map.entry("monitorId", monitor.getId().toString()),
                Map.entry("monitorName", monitor.getName()),
                Map.entry("region", event.region()),
                Map.entry("time", event.time().toString()),
                Map.entry("statusCode", event.statusCode() != null ? event.statusCode() : 0),
                Map.entry("dnsMs", event.dnsMs()),
                Map.entry("tlsMs", event.tlsMs()),
                Map.entry("ttfbMs", event.ttfbMs()),
                Map.entry("totalMs", event.totalMs()),
                Map.entry("up", event.up()),
                Map.entry("degraded", event.degraded()),
                Map.entry("errorReason", event.errorReason() != null ? event.errorReason() : ""),
                Map.entry("sslDaysRemaining", event.sslDaysRemaining() != null ? event.sslDaysRemaining() : -9999),
                Map.entry("monitorStatus", monitor.getCurrentStatus().name()),
                Map.entry("consecutiveFailures", monitor.getConsecutiveFailures())
        ));

        if (previousStatus != monitor.getCurrentStatus()) {
            sseHub.publishEvent("monitor.status", monitor.getWorkspaceId(), workspaceSlug, Map.of(
                    "monitorId", monitor.getId().toString(),
                    "monitorName", monitor.getName(),
                    "previousStatus", previousStatus.name(),
                    "currentStatus", monitor.getCurrentStatus().name()
            ));
        }
    }

    private void handleHardFailure(Monitor monitor, ProbeResultEvent event, String workspaceSlug) {
        int failures = monitor.getConsecutiveFailures() + 1;
        monitor.setConsecutiveFailures(failures);

        Set<String> failingRegions = new LinkedHashSet<>(monitor.getFailingRegionsList());
        failingRegions.add(event.region());
        monitor.setFailingRegionsList(List.copyOf(failingRegions));

        int configuredRegionCount = Math.max(1, monitor.getRegionsList().size());
        boolean multiRegionConfirmed = configuredRegionCount == 1 || failingRegions.size() >= 2 || failures >= 3;

        if (failures >= 2 && multiRegionConfirmed) {
            monitor.setCurrentStatus(MonitorStatus.OUTAGE);
            Optional<Incident> activeOpt = incidentRepository.findFirstByMonitorIdAndStatusInOrderByStartedAtDesc(
                    monitor.getId(), ACTIVE_STATUSES);

            if (activeOpt.isEmpty()) {
                Incident incident = new Incident();
                incident.setId(UUID.randomUUID());
                incident.setWorkspaceId(monitor.getWorkspaceId());
                incident.setMonitorId(monitor.getId());
                incident.setStatus(IncidentStatus.OPEN);
                incident.setSeverity("CRITICAL");
                incident.setTitle(monitor.getName() + " is experiencing an outage");
                incident.setRootCauseSummary(event.errorReason() != null ? event.errorReason() : "Endpoint failed health checks");
                incident.setAffectedRegionsCsv(String.join(",", failingRegions));
                incident.setStartedAt(event.time());
                incidentRepository.save(incident);

                recordEvent(incident.getId(), "OPENED",
                        "Outage confirmed after " + failures + " consecutive failures across regions ["
                                + String.join(", ", failingRegions) + "]. Cause: " + incident.getRootCauseSummary());

                log.warn("INCIDENT OPENED for monitor '{}' ({}): {}", monitor.getName(), failingRegions, incident.getRootCauseSummary());
                alertDispatcher.dispatchIncidentAlert(monitor.getWorkspaceId(), monitor, incident, "INCIDENT_OPENED");
                publishIncidentSse("incident.opened", monitor, incident, workspaceSlug);
            } else {
                Incident active = activeOpt.get();
                Set<String> affected = new LinkedHashSet<>(List.of(active.getAffectedRegionsCsv().split(",")));
                affected.removeIf(String::isBlank);
                if (affected.add(event.region())) {
                    active.setAffectedRegionsCsv(String.join(",", affected));
                    incidentRepository.save(active);
                    recordEvent(active.getId(), "REGION_CONFIRMED",
                            "Additional worker region '" + event.region() + "' confirmed failure: " + event.errorReason());
                }
            }
        } else {
            // Failure #1 (or awaiting cross-region confirmation): DEGRADED, no alert spam
            if (monitor.getCurrentStatus() != MonitorStatus.OUTAGE) {
                monitor.setCurrentStatus(MonitorStatus.DEGRADED);
            }
        }
    }

    private void handleDegradedProbe(Monitor monitor, ProbeResultEvent event, String workspaceSlug) {
        monitor.setConsecutiveFailures(0);
        monitor.setFailingRegionsList(List.of());
        monitor.setCurrentStatus(MonitorStatus.DEGRADED);
        resolveActiveIncidentIfAny(monitor, event, workspaceSlug,
                "Endpoint recovered from outage but latency remains elevated (" + event.totalMs() + "ms).");
    }

    private void handleHealthyProbe(Monitor monitor, ProbeResultEvent event, String workspaceSlug) {
        monitor.setConsecutiveFailures(0);
        Set<String> failingRegions = new LinkedHashSet<>(monitor.getFailingRegionsList());
        failingRegions.remove(event.region());
        monitor.setFailingRegionsList(List.copyOf(failingRegions));

        if (failingRegions.isEmpty()) {
            monitor.setCurrentStatus(MonitorStatus.OPERATIONAL);
            resolveActiveIncidentIfAny(monitor, event, workspaceSlug,
                    "Healthy probe confirmed from region '" + event.region() + "' (" + event.totalMs() + "ms). Service operational.");
        }
    }

    private void resolveActiveIncidentIfAny(Monitor monitor, ProbeResultEvent event, String workspaceSlug, String resolutionMsg) {
        Optional<Incident> activeOpt = incidentRepository.findFirstByMonitorIdAndStatusInOrderByStartedAtDesc(
                monitor.getId(), ACTIVE_STATUSES);
        if (activeOpt.isPresent()) {
            Incident incident = activeOpt.get();
            incident.setStatus(IncidentStatus.RESOLVED);
            incident.setResolvedAt(event.time());
            incidentRepository.save(incident);

            recordEvent(incident.getId(), "RESOLVED", resolutionMsg);
            log.info("INCIDENT RESOLVED for monitor '{}': {}", monitor.getName(), resolutionMsg);
            alertDispatcher.dispatchIncidentAlert(monitor.getWorkspaceId(), monitor, incident, "INCIDENT_RESOLVED");
            publishIncidentSse("incident.resolved", monitor, incident, workspaceSlug);
        }
    }

    private void recordEvent(UUID incidentId, String type, String message) {
        IncidentEvent ev = new IncidentEvent();
        ev.setId(UUID.randomUUID());
        ev.setIncidentId(incidentId);
        ev.setEventType(type);
        ev.setMessage(message);
        ev.setCreatedAt(Instant.now());
        incidentEventRepository.save(ev);
    }

    private void publishIncidentSse(String eventType, Monitor monitor, Incident incident, String workspaceSlug) {
        sseHub.publishEvent(eventType, monitor.getWorkspaceId(), workspaceSlug, Map.of(
                "incidentId", incident.getId().toString(),
                "monitorId", monitor.getId().toString(),
                "monitorName", monitor.getName(),
                "status", incident.getStatus().name(),
                "title", incident.getTitle(),
                "rootCauseSummary", incident.getRootCauseSummary() != null ? incident.getRootCauseSummary() : "",
                "affectedRegions", incident.getAffectedRegionsCsv(),
                "startedAt", incident.getStartedAt().toString(),
                "resolvedAt", incident.getResolvedAt() != null ? incident.getResolvedAt().toString() : ""
        ));
    }
}
