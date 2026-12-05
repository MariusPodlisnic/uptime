package io.uptimepulse.controlplane.security;

import io.uptimepulse.controlplane.domain.ApiKey;
import io.uptimepulse.controlplane.domain.Workspace;
import io.uptimepulse.controlplane.repository.ApiKeyRepository;
import io.uptimepulse.controlplane.repository.WorkspaceRepository;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.HexFormat;
import java.util.List;
import java.util.Optional;

@Component
public class JwtAndApiKeyAuthFilter extends OncePerRequestFilter {

    private final JwtService jwtService;
    private final ApiKeyRepository apiKeyRepository;
    private final WorkspaceRepository workspaceRepository;

    public JwtAndApiKeyAuthFilter(
            JwtService jwtService,
            ApiKeyRepository apiKeyRepository,
            WorkspaceRepository workspaceRepository
    ) {
        this.jwtService = jwtService;
        this.apiKeyRepository = apiKeyRepository;
        this.workspaceRepository = workspaceRepository;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain filterChain)
            throws ServletException, IOException {

        if (SecurityContextHolder.getContext().getAuthentication() == null) {
            String authHeader = request.getHeader("Authorization");
            String apiKeyHeader = request.getHeader("X-API-Key");
            String queryToken = request.getParameter("token");

            if (authHeader != null && authHeader.startsWith("Bearer ")) {
                authenticateJwt(authHeader.substring(7).trim());
            } else if (queryToken != null && !queryToken.isBlank()) {
                authenticateJwt(queryToken.trim());
            } else if (apiKeyHeader != null && !apiKeyHeader.isBlank()) {
                authenticateApiKey(apiKeyHeader.trim());
            }
        }

        filterChain.doFilter(request, response);
    }

    private void authenticateJwt(String token) {
        jwtService.parseAccessToken(token).ifPresent(this::setAuthentication);
    }

    private void authenticateApiKey(String rawKey) {
        String hash = sha256Hex(rawKey);
        Optional<ApiKey> keyOpt = apiKeyRepository.findByKeyHash(hash);
        if (keyOpt.isPresent()) {
            ApiKey key = keyOpt.get();
            key.setLastUsedAt(Instant.now());
            apiKeyRepository.save(key);
            String slug = workspaceRepository.findById(key.getWorkspaceId())
                    .map(Workspace::getSlug)
                    .orElse("workspace");
            setAuthentication(new WorkspacePrincipal(
                    key.getId(),
                    key.getWorkspaceId(),
                    slug,
                    "api-key:" + key.getName(),
                    "API_KEY",
                    "API_KEY"
            ));
        }
    }

    private void setAuthentication(WorkspacePrincipal principal) {
        var auth = new UsernamePasswordAuthenticationToken(
                principal,
                null,
                List.of(new SimpleGrantedAuthority("ROLE_" + principal.role()))
        );
        SecurityContextHolder.getContext().setAuthentication(auth);
    }

    public static String sha256Hex(String input) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(input.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest);
        } catch (Exception ex) {
            throw new IllegalStateException(ex);
        }
    }
}
