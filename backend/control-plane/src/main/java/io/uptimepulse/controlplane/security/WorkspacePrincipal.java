package io.uptimepulse.controlplane.security;

import java.util.UUID;

public record WorkspacePrincipal(
        UUID userId,
        UUID workspaceId,
        String workspaceSlug,
        String email,
        String role,
        String authType
) {}
