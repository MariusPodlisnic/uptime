package io.uptimepulse.controlplane.repository;

import io.uptimepulse.controlplane.domain.Workspace;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Optional;
import java.util.UUID;

public interface WorkspaceRepository extends JpaRepository<Workspace, UUID> {
    Optional<Workspace> findBySlug(String slug);
    Optional<Workspace> findByCustomDomainIgnoreCase(String customDomain);
    boolean existsBySlug(String slug);
}
