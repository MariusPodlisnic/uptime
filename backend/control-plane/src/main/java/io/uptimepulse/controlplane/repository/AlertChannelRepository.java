package io.uptimepulse.controlplane.repository;

import io.uptimepulse.controlplane.domain.AlertChannel;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface AlertChannelRepository extends JpaRepository<AlertChannel, UUID> {
    List<AlertChannel> findByWorkspaceIdOrderByCreatedAtDesc(UUID workspaceId);
    List<AlertChannel> findByWorkspaceIdAndEnabledTrue(UUID workspaceId);
    Optional<AlertChannel> findByIdAndWorkspaceId(UUID id, UUID workspaceId);
}
