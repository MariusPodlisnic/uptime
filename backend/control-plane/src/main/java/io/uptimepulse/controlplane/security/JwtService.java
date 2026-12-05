package io.uptimepulse.controlplane.security;

import com.nimbusds.jose.JWSAlgorithm;
import com.nimbusds.jose.JWSHeader;
import com.nimbusds.jose.crypto.MACSigner;
import com.nimbusds.jose.crypto.MACVerifier;
import com.nimbusds.jwt.JWTClaimsSet;
import com.nimbusds.jwt.SignedJWT;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Date;
import java.util.Optional;
import java.util.UUID;

@Service
public class JwtService {

    private final byte[] secretBytes;
    private final long accessTtlMinutes;
    private final long refreshTtlDays;

    public JwtService(
            @Value("${uptimepulse.jwt.secret}") String secret,
            @Value("${uptimepulse.jwt.access-ttl-minutes:60}") long accessTtlMinutes,
            @Value("${uptimepulse.jwt.refresh-ttl-days:14}") long refreshTtlDays
    ) {
        this.secretBytes = normalizeKey(secret);
        this.accessTtlMinutes = accessTtlMinutes;
        this.refreshTtlDays = refreshTtlDays;
    }

    public String createAccessToken(UUID userId, UUID workspaceId, String workspaceSlug, String email, String role) {
        return createToken(userId, workspaceId, workspaceSlug, email, role, "access",
                Instant.now().plus(accessTtlMinutes, ChronoUnit.MINUTES));
    }

    public String createRefreshToken(UUID userId, UUID workspaceId, String workspaceSlug, String email, String role) {
        return createToken(userId, workspaceId, workspaceSlug, email, role, "refresh",
                Instant.now().plus(refreshTtlDays, ChronoUnit.DAYS));
    }

    private String createToken(
            UUID userId, UUID workspaceId, String workspaceSlug, String email, String role, String tokenType, Instant expiresAt
    ) {
        try {
            JWTClaimsSet claims = new JWTClaimsSet.Builder()
                    .subject(userId.toString())
                    .issuer("uptimepulse")
                    .issueTime(new Date())
                    .expirationTime(Date.from(expiresAt))
                    .claim("wid", workspaceId.toString())
                    .claim("wslug", workspaceSlug)
                    .claim("email", email)
                    .claim("role", role)
                    .claim("typ", tokenType)
                    .build();

            SignedJWT jwt = new SignedJWT(new JWSHeader(JWSAlgorithm.HS256), claims);
            jwt.sign(new MACSigner(secretBytes));
            return jwt.serialize();
        } catch (Exception ex) {
            throw new IllegalStateException("Failed to sign JWT", ex);
        }
    }

    public Optional<WorkspacePrincipal> parseAccessToken(String token) {
        return parseToken(token, "access");
    }

    public Optional<WorkspacePrincipal> parseRefreshToken(String token) {
        return parseToken(token, "refresh");
    }

    private Optional<WorkspacePrincipal> parseToken(String token, String expectedType) {
        try {
            SignedJWT jwt = SignedJWT.parse(token);
            if (!jwt.verify(new MACVerifier(secretBytes))) {
                return Optional.empty();
            }
            JWTClaimsSet claims = jwt.getJWTClaimsSet();
            if (claims.getExpirationTime() == null || claims.getExpirationTime().before(new Date())) {
                return Optional.empty();
            }
            String type = claims.getStringClaim("typ");
            if (!expectedType.equals(type)) {
                return Optional.empty();
            }
            return Optional.of(new WorkspacePrincipal(
                    UUID.fromString(claims.getSubject()),
                    UUID.fromString(claims.getStringClaim("wid")),
                    claims.getStringClaim("wslug"),
                    claims.getStringClaim("email"),
                    claims.getStringClaim("role"),
                    "JWT"
            ));
        } catch (Exception ex) {
            return Optional.empty();
        }
    }

    private static byte[] normalizeKey(String secret) {
        try {
            return MessageDigest.getInstance("SHA-256").digest(secret.getBytes(StandardCharsets.UTF_8));
        } catch (Exception ex) {
            throw new IllegalStateException(ex);
        }
    }
}
