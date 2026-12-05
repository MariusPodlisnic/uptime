package io.uptimepulse.controlplane.service;

import io.uptimepulse.controlplane.domain.ApiKey;
import io.uptimepulse.controlplane.domain.User;
import io.uptimepulse.controlplane.domain.Workspace;
import io.uptimepulse.controlplane.repository.ApiKeyRepository;
import io.uptimepulse.controlplane.repository.UserRepository;
import io.uptimepulse.controlplane.repository.WorkspaceRepository;
import io.uptimepulse.controlplane.security.JwtAndApiKeyAuthFilter;
import io.uptimepulse.controlplane.security.JwtService;
import io.uptimepulse.controlplane.security.WorkspacePrincipal;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.security.SecureRandom;
import java.time.Instant;
import java.util.HexFormat;
import java.util.List;
import java.util.UUID;

@Service
public class AuthService {

    public record AuthResponse(
            String accessToken,
            String refreshToken,
            UserSummary user,
            WorkspaceSummary workspace
    ) {}

    public record UserSummary(UUID id, String email, String fullName, String role) {}
    public record WorkspaceSummary(UUID id, String name, String slug, String plan, String customDomain) {}
    public record CreatedApiKeyResponse(UUID id, String name, String prefix, String plainTextKey, Instant createdAt) {}

    private final WorkspaceRepository workspaceRepository;
    private final UserRepository userRepository;
    private final ApiKeyRepository apiKeyRepository;
    private final PasswordEncoder passwordEncoder;
    private final JwtService jwtService;
    private final SecureRandom secureRandom = new SecureRandom();

    public AuthService(
            WorkspaceRepository workspaceRepository,
            UserRepository userRepository,
            ApiKeyRepository apiKeyRepository,
            PasswordEncoder passwordEncoder,
            JwtService jwtService
    ) {
        this.workspaceRepository = workspaceRepository;
        this.userRepository = userRepository;
        this.apiKeyRepository = apiKeyRepository;
        this.passwordEncoder = passwordEncoder;
        this.jwtService = jwtService;
    }

    @Transactional
    public AuthResponse register(String workspaceName, String requestedSlug, String fullName, String email, String password) {
        if (userRepository.existsByEmailIgnoreCase(email)) {
            throw new IllegalArgumentException("An account with this email already exists");
        }
        String slug = sanitizeSlug(requestedSlug != null && !requestedSlug.isBlank() ? requestedSlug : workspaceName);
        if (workspaceRepository.existsBySlug(slug)) {
            slug = slug + "-" + UUID.randomUUID().toString().substring(0, 4);
        }

        Workspace ws = new Workspace();
        ws.setId(UUID.randomUUID());
        ws.setName(workspaceName.trim());
        ws.setSlug(slug);
        ws.setPlan("PRO");
        ws.setCreatedAt(Instant.now());
        workspaceRepository.save(ws);

        User user = new User();
        user.setId(UUID.randomUUID());
        user.setWorkspaceId(ws.getId());
        user.setEmail(email.trim().toLowerCase());
        user.setFullName(fullName.trim());
        user.setPasswordHash(passwordEncoder.encode(password));
        user.setRole("OWNER");
        user.setCreatedAt(Instant.now());
        userRepository.save(user);

        return issueTokens(user, ws);
    }

    public AuthResponse login(String email, String password) {
        User user = userRepository.findByEmailIgnoreCase(email.trim())
                .orElseThrow(() -> new IllegalArgumentException("Invalid email or password"));
        if (!passwordEncoder.matches(password, user.getPasswordHash())) {
            throw new IllegalArgumentException("Invalid email or password");
        }
        Workspace ws = workspaceRepository.findById(user.getWorkspaceId())
                .orElseThrow(() -> new IllegalStateException("Workspace missing"));
        return issueTokens(user, ws);
    }

    public AuthResponse refresh(String refreshToken) {
        WorkspacePrincipal principal = jwtService.parseRefreshToken(refreshToken)
                .orElseThrow(() -> new IllegalArgumentException("Invalid or expired refresh token"));
        User user = userRepository.findById(principal.userId())
                .orElseThrow(() -> new IllegalArgumentException("User not found"));
        Workspace ws = workspaceRepository.findById(user.getWorkspaceId())
                .orElseThrow(() -> new IllegalArgumentException("Workspace not found"));
        return issueTokens(user, ws);
    }

    public List<ApiKey> listApiKeys(UUID workspaceId) {
        return apiKeyRepository.findByWorkspaceIdOrderByCreatedAtDesc(workspaceId);
    }

    @Transactional
    public CreatedApiKeyResponse createApiKey(UUID workspaceId, String name) {
        byte[] randomBytes = new byte[24];
        secureRandom.nextBytes(randomBytes);
        String rawKey = "up_live_" + HexFormat.of().formatHex(randomBytes);
        String prefix = rawKey.substring(0, 14) + "...";

        ApiKey entity = new ApiKey();
        entity.setId(UUID.randomUUID());
        entity.setWorkspaceId(workspaceId);
        entity.setName(name.trim());
        entity.setKeyPrefix(prefix);
        entity.setKeyHash(JwtAndApiKeyAuthFilter.sha256Hex(rawKey));
        entity.setCreatedAt(Instant.now());
        apiKeyRepository.save(entity);

        return new CreatedApiKeyResponse(entity.getId(), entity.getName(), prefix, rawKey, entity.getCreatedAt());
    }

    @Transactional
    public void revokeApiKey(UUID workspaceId, UUID keyId) {
        ApiKey key = apiKeyRepository.findById(keyId)
                .filter(k -> k.getWorkspaceId().equals(workspaceId))
                .orElseThrow(() -> new IllegalArgumentException("API key not found"));
        apiKeyRepository.delete(key);
    }

    private AuthResponse issueTokens(User user, Workspace ws) {
        String access = jwtService.createAccessToken(user.getId(), ws.getId(), ws.getSlug(), user.getEmail(), user.getRole());
        String refresh = jwtService.createRefreshToken(user.getId(), ws.getId(), ws.getSlug(), user.getEmail(), user.getRole());
        return new AuthResponse(
                access,
                refresh,
                new UserSummary(user.getId(), user.getEmail(), user.getFullName(), user.getRole()),
                new WorkspaceSummary(ws.getId(), ws.getName(), ws.getSlug(), ws.getPlan(), ws.getCustomDomain())
        );
    }

    private static String sanitizeSlug(String raw) {
        String cleaned = raw.toLowerCase().replaceAll("[^a-z0-9]+", "-").replaceAll("(^-|-$)", "");
        return cleaned.isBlank() ? "workspace" : cleaned;
    }
}
