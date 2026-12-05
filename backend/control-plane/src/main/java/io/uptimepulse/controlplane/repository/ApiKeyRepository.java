package io.uptimepulse.controlplane.repository;

import io.uptimepulse.controlplane.domain.ApiKey;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface ApiKeyRepository extends JpaRepository<ApiKey, UUID> {
    List<ApiKey> findByWorkspaceIdOrderByCreatedAtDesc(UUID workspaceId);
    Optional<ApiKey> findByKeyHash(String keyHash);
}
