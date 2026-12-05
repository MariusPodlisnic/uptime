package io.uptimepulse.controlplane.repository;

import io.uptimepulse.common.model.IncidentStatus;
import io.uptimepulse.controlplane.domain.Incident;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface IncidentRepository extends JpaRepository<Incident, UUID> {
    List<Incident> findByWorkspaceIdOrderByStartedAtDesc(UUID workspaceId);
    List<Incident> findByMonitorIdOrderByStartedAtDesc(UUID monitorId);
    Optional<Incident> findFirstByMonitorIdAndStatusInOrderByStartedAtDesc(UUID monitorId, Collection<IncidentStatus> statuses);
    Optional<Incident> findByIdAndWorkspaceId(UUID id, UUID workspaceId);
    long countByWorkspaceIdAndStatusIn(UUID workspaceId, Collection<IncidentStatus> statuses);
}
