package io.uptimepulse.controlplane.service;

import io.uptimepulse.common.model.IncidentStatus;
import io.uptimepulse.common.model.MonitorProtocol;
import io.uptimepulse.common.model.MonitorStatus;
import io.uptimepulse.common.model.ProbeResultEvent;
import io.uptimepulse.controlplane.domain.Incident;
import io.uptimepulse.controlplane.domain.Monitor;
import io.uptimepulse.controlplane.repository.CheckResultJdbcRepository;
import io.uptimepulse.controlplane.repository.IncidentEventRepository;
import io.uptimepulse.controlplane.repository.IncidentRepository;
import io.uptimepulse.controlplane.repository.MonitorRepository;
import io.uptimepulse.controlplane.repository.WorkspaceRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class IncidentStateMachineServiceTest {

    @Mock private MonitorRepository monitorRepository;
    @Mock private WorkspaceRepository workspaceRepository;
    @Mock private IncidentRepository incidentRepository;
    @Mock private IncidentEventRepository incidentEventRepository;
    @Mock private CheckResultJdbcRepository checkResultRepository;
    @Mock private AlertDispatcherService alertDispatcher;
    @Mock private SseHubService sseHub;

    private IncidentStateMachineService service;
    private Monitor monitor;
    private UUID workspaceId;

    @BeforeEach
    void setUp() {
        service = new IncidentStateMachineService(
                monitorRepository,
                workspaceRepository,
                incidentRepository,
                incidentEventRepository,
                checkResultRepository,
                alertDispatcher,
                sseHub
        );
        workspaceId = UUID.randomUUID();
        monitor = new Monitor();
        monitor.setId(UUID.randomUUID());
        monitor.setWorkspaceId(workspaceId);
        monitor.setName("Checkout API");
        monitor.setProtocol(MonitorProtocol.HTTP);
        monitor.setUrl("https://checkout.acme.dev/health");
        monitor.setRegionsCsv("eu-central,us-east,ap-south");
        monitor.setCurrentStatus(MonitorStatus.OPERATIONAL);
    }

    @Test
    void singleFailureTransitionsToDegradedWithoutOpeningIncident() {
        when(monitorRepository.findById(monitor.getId())).thenReturn(Optional.of(monitor));

        service.processProbeResult(failureEvent("eu-central", 503, "Expected HTTP 200 but got 503"));

        assertThat(monitor.getCurrentStatus()).isEqualTo(MonitorStatus.DEGRADED);
        assertThat(monitor.getConsecutiveFailures()).isEqualTo(1);
        assertThat(monitor.getFailingRegionsList()).containsExactly("eu-central");
        verify(incidentRepository, never()).save(any(Incident.class));
        verify(alertDispatcher, never()).dispatchIncidentAlert(any(), any(), any(), any());
    }

    @Test
    void twoConsecutiveFailuresAcrossTwoRegionsOpensIncidentAndDispatchesAlert() {
        when(monitorRepository.findById(monitor.getId())).thenReturn(Optional.of(monitor));
        when(incidentRepository.findFirstByMonitorIdAndStatusInOrderByStartedAtDesc(eq(monitor.getId()), any()))
                .thenReturn(Optional.empty());

        service.processProbeResult(failureEvent("eu-central", 500, "HTTP 500"));
        service.processProbeResult(failureEvent("us-east", 500, "HTTP 500"));

        assertThat(monitor.getCurrentStatus()).isEqualTo(MonitorStatus.OUTAGE);
        assertThat(monitor.getConsecutiveFailures()).isEqualTo(2);
        assertThat(monitor.getFailingRegionsList()).containsExactly("eu-central", "us-east");

        ArgumentCaptor<Incident> incCaptor = ArgumentCaptor.forClass(Incident.class);
        verify(incidentRepository).save(incCaptor.capture());
        assertThat(incCaptor.getValue().getStatus()).isEqualTo(IncidentStatus.OPEN);
        assertThat(incCaptor.getValue().getAffectedRegionsCsv()).isEqualTo("eu-central,us-east");

        verify(alertDispatcher).dispatchIncidentAlert(eq(workspaceId), eq(monitor), any(Incident.class), eq("INCIDENT_OPENED"));
    }

    @Test
    void healthyRecoveryResolvesActiveIncidentAndDispatchesResolvedAlert() {
        monitor.setCurrentStatus(MonitorStatus.OUTAGE);
        monitor.setConsecutiveFailures(2);
        monitor.setFailingRegionsList(List.of("eu-central"));

        Incident active = new Incident();
        active.setId(UUID.randomUUID());
        active.setWorkspaceId(workspaceId);
        active.setMonitorId(monitor.getId());
        active.setStatus(IncidentStatus.OPEN);
        active.setTitle("Checkout API outage");
        active.setStartedAt(Instant.now().minusSeconds(120));

        when(monitorRepository.findById(monitor.getId())).thenReturn(Optional.of(monitor));
        when(incidentRepository.findFirstByMonitorIdAndStatusInOrderByStartedAtDesc(eq(monitor.getId()), any()))
                .thenReturn(Optional.of(active));

        service.processProbeResult(healthyEvent("eu-central", 65));

        assertThat(monitor.getCurrentStatus()).isEqualTo(MonitorStatus.OPERATIONAL);
        assertThat(monitor.getConsecutiveFailures()).isZero();
        assertThat(active.getStatus()).isEqualTo(IncidentStatus.RESOLVED);
        assertThat(active.getResolvedAt()).isNotNull();
        verify(alertDispatcher).dispatchIncidentAlert(eq(workspaceId), eq(monitor), eq(active), eq("INCIDENT_RESOLVED"));
    }

    private ProbeResultEvent failureEvent(String region, int status, String reason) {
        return new ProbeResultEvent(
                Instant.now(), monitor.getId(), workspaceId, "acme-corp", monitor.getName(),
                region, status, 5, 12, 80, 120, false, false, reason, 70, "CN=acme", "CN=CA"
        );
    }

    private ProbeResultEvent healthyEvent(String region, int totalMs) {
        return new ProbeResultEvent(
                Instant.now(), monitor.getId(), workspaceId, "acme-corp", monitor.getName(),
                region, 200, 4, 10, 45, totalMs, true, false, null, 70, "CN=acme", "CN=CA"
        );
    }
}
