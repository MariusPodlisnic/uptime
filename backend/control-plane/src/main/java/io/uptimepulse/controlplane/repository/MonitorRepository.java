package io.uptimepulse.controlplane.repository;

import io.uptimepulse.controlplane.domain.Monitor;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface MonitorRepository extends JpaRepository<Monitor, UUID> {
    List<Monitor> findByWorkspaceIdOrderByCreatedAtAsc(UUID workspaceId);
    Optional<Monitor> findByIdAndWorkspaceId(UUID id, UUID workspaceId);
    List<Monitor> findByPausedFalse();
}
