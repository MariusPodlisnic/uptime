package io.uptimepulse.controlplane.web;

import io.swagger.v3.oas.annotations.tags.Tag;
import io.uptimepulse.controlplane.domain.Workspace;
import io.uptimepulse.controlplane.repository.WorkspaceRepository;
import io.uptimepulse.controlplane.security.WorkspacePrincipal;
import io.uptimepulse.controlplane.service.AuthService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/auth")
@Tag(name = "Auth & Workspace Keys")
public class AuthController {

    public record SignUpPayload(
            @NotBlank String workspaceName,
            String workspaceSlug,
            @NotBlank String fullName,
            @NotBlank @Email String email,
            @NotBlank @Size(min = 6) String password
    ) {}

    public record SignInPayload(@NotBlank @Email String email, @NotBlank String password) {}
    public record RefreshPayload(@NotBlank String refreshToken) {}
    public record NewKeyPayload(@NotBlank String name) {}
    public record KeyView(UUID id, String name, String keyPrefix, Instant lastUsedAt, Instant createdAt) {}

    private final AuthService authService;
    private final WorkspaceRepository workspaceRepository;

    public AuthController(AuthService authService, WorkspaceRepository workspaceRepository) {
        this.authService = authService;
        this.workspaceRepository = workspaceRepository;
    }

    @PostMapping("/register")
    public AuthService.AuthResponse register(@Valid @RequestBody SignUpPayload body) {
        return authService.register(body.workspaceName(), body.workspaceSlug(), body.fullName(), body.email(), body.password());
    }

    @PostMapping("/login")
    public AuthService.AuthResponse login(@Valid @RequestBody SignInPayload body) {
        return authService.login(body.email(), body.password());
    }

    @PostMapping("/refresh")
    public AuthService.AuthResponse refresh(@Valid @RequestBody RefreshPayload body) {
        return authService.refresh(body.refreshToken());
    }

    @GetMapping("/me")
    public Map<String, Object> profile(@AuthenticationPrincipal WorkspacePrincipal principal) {
        Workspace ws = workspaceRepository.findById(principal.workspaceId())
                .orElseThrow(() -> new IllegalArgumentException("Workspace does not exist"));
        return Map.of(
                "user", Map.of(
                        "id", principal.userId(),
                        "email", principal.email(),
                        "role", principal.role(),
                        "authType", principal.authType()
                ),
                "workspace", new AuthService.WorkspaceSummary(
                        ws.getId(), ws.getName(), ws.getSlug(), ws.getPlan(), ws.getCustomDomain()
                )
        );
    }

    @GetMapping("/api-keys")
    public List<KeyView> listKeys(@AuthenticationPrincipal WorkspacePrincipal principal) {
        return authService.listApiKeys(principal.workspaceId()).stream()
                .map(k -> new KeyView(k.getId(), k.getName(), k.getKeyPrefix(), k.getLastUsedAt(), k.getCreatedAt()))
                .toList();
    }

    @PostMapping("/api-keys")
    public AuthService.CreatedApiKeyResponse createKey(
            @AuthenticationPrincipal WorkspacePrincipal principal,
            @Valid @RequestBody NewKeyPayload body
    ) {
        return authService.createApiKey(principal.workspaceId(), body.name());
    }

    @DeleteMapping("/api-keys/{keyId}")
    public Map<String, String> deleteKey(
            @AuthenticationPrincipal WorkspacePrincipal principal,
            @PathVariable UUID keyId
    ) {
        authService.revokeApiKey(principal.workspaceId(), keyId);
        return Map.of("revoked", keyId.toString());
    }
}
