package io.uptimepulse.controlplane.web;

import io.swagger.v3.oas.annotations.tags.Tag;
import io.uptimepulse.controlplane.domain.Monitor;
import io.uptimepulse.controlplane.repository.WorkspaceRepository;
import io.uptimepulse.controlplane.security.WorkspacePrincipal;
import io.uptimepulse.controlplane.service.ChaosTargetService;
import io.uptimepulse.controlplane.service.MonitorService;
import io.uptimepulse.controlplane.service.SseHubService;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/chaos")
@Tag(name = "Chaos Engineering Demo Target")
public class ChaosController {

    public record ChaosUpdatePayload(
            ChaosTargetService.ChaosMode mode,
            Integer artificialLatencyMs,
            Boolean triggerProbesNow
    ) {}

    public record ChaosStateView(
            List<ChaosTargetService.ChaosConfig> configs,
            List<ChaosTargetService.WebhookSinkRecord> webhooks
    ) {}

    private final ChaosTargetService chaosService;
    private final MonitorService monitorService;
    private final WorkspaceRepository workspaceRepository;
    private final SseHubService sseHubService;

    public ChaosController(
            ChaosTargetService chaosService,
            MonitorService monitorService,
            WorkspaceRepository workspaceRepository,
            SseHubService sseHubService
    ) {
        this.chaosService = chaosService;
        this.monitorService = monitorService;
        this.workspaceRepository = workspaceRepository;
        this.sseHubService = sseHubService;
    }

    @GetMapping("/target")
    public ResponseEntity<Map<String, Object>> checkoutTarget(
            @RequestParam(required = false) ChaosTargetService.ChaosMode mode,
            @RequestParam(required = false) Integer delayMs
    ) {
        return serveTarget("checkout", mode, delayMs);
    }

    @GetMapping("/payments")
    public ResponseEntity<Map<String, Object>> paymentsTarget(
            @RequestParam(required = false) ChaosTargetService.ChaosMode mode,
            @RequestParam(required = false) Integer delayMs
    ) {
        return serveTarget("payments", mode, delayMs);
    }

    @PostMapping("/webhook-sink")
    public Map<String, Object> receiveWebhook(
            @RequestHeader(value = "X-UptimePulse-Event", defaultValue = "UNKNOWN") String eventType,
            @RequestHeader(value = "X-UptimePulse-Signature", required = false) String signature,
            @RequestBody String rawPayload
    ) {
        ChaosTargetService.WebhookSinkRecord rec = chaosService.recordWebhook(eventType, signature, rawPayload);
        workspaceRepository.findBySlug("acme-corp").ifPresent(ws ->
                sseHubService.publishEvent("chaos.webhook", ws.getId(), ws.getSlug(), Map.of(
                        "receivedAt", rec.receivedAt().toString(),
                        "eventType", rec.eventType(),
                        "signatureValid", rec.signatureValid(),
                        "payload", rec.payload()
                ))
        );
        return Map.of(
                "accepted", true,
                "eventType", rec.eventType(),
                "signatureValid", rec.signatureValid(),
                "receivedAt", rec.receivedAt().toString()
        );
    }

    @GetMapping("/state")
    public ChaosStateView getState(@AuthenticationPrincipal WorkspacePrincipal principal) {
        return new ChaosStateView(chaosService.getAllConfigs(), chaosService.getRecentWebhooks());
    }

    @PutMapping("/configs/{targetName}")
    public ChaosTargetService.ChaosConfig updateConfig(
            @AuthenticationPrincipal WorkspacePrincipal principal,
            @PathVariable String targetName,
            @RequestBody ChaosUpdatePayload body
    ) {
        String normalized = targetName.trim().toLowerCase();
        ChaosTargetService.ChaosMode mode = body.mode() != null ? body.mode() : ChaosTargetService.ChaosMode.HEALTHY;
        int latency = body.artificialLatencyMs() != null ? body.artificialLatencyMs() : defaultLatencyFor(mode);
        ChaosTargetService.ChaosConfig updated = chaosService.updateConfig(normalized, mode, latency);

        if (body.triggerProbesNow() == null || body.triggerProbesNow()) {
            triggerMatchingChaosMonitors(principal.workspaceId(), normalized);
        }
        return updated;
    }

    @PostMapping("/presets/{preset}")
    public ChaosStateView applyPreset(
            @AuthenticationPrincipal WorkspacePrincipal principal,
            @PathVariable String preset
    ) {
        switch (preset.trim().toLowerCase()) {
            case "all-healthy" -> {
                chaosService.updateConfig("checkout", ChaosTargetService.ChaosMode.HEALTHY, 35);
                chaosService.updateConfig("payments", ChaosTargetService.ChaosMode.HEALTHY, 48);
            }
            case "checkout-outage" -> {
                chaosService.updateConfig("checkout", ChaosTargetService.ChaosMode.OUTAGE_500, 90);
            }
            case "latency-spike" -> {
                chaosService.updateConfig("checkout", ChaosTargetService.ChaosMode.DEGRADED, 1450);
            }
            case "bad-json" -> {
                chaosService.updateConfig("payments", ChaosTargetService.ChaosMode.BAD_BODY, 65);
            }
            case "flapping" -> {
                chaosService.updateConfig("checkout", ChaosTargetService.ChaosMode.FLAPPING, 120);
            }
            case "full-outage" -> {
                chaosService.updateConfig("checkout", ChaosTargetService.ChaosMode.OUTAGE_503, 120);
                chaosService.updateConfig("payments", ChaosTargetService.ChaosMode.OUTAGE_500, 140);
            }
            default -> throw new IllegalArgumentException("Unknown chaos preset: " + preset);
        }

        triggerMatchingChaosMonitors(principal.workspaceId(), "checkout");
        triggerMatchingChaosMonitors(principal.workspaceId(), "payments");
        return new ChaosStateView(chaosService.getAllConfigs(), chaosService.getRecentWebhooks());
    }

    private ResponseEntity<Map<String, Object>> serveTarget(
            String targetName,
            ChaosTargetService.ChaosMode overrideMode,
            Integer overrideDelayMs
    ) {
        ChaosTargetService.ChaosConfig cfg = chaosService.getConfig(targetName);
        ChaosTargetService.ChaosMode mode = overrideMode != null ? overrideMode : cfg.mode();
        int delayMs = overrideDelayMs != null ? Math.max(0, Math.min(overrideDelayMs, 8000)) : cfg.artificialLatencyMs();

        if (delayMs > 0) {
            try {
                Thread.sleep(delayMs);
            } catch (InterruptedException ie) {
                Thread.currentThread().interrupt();
            }
        }

        if (mode == ChaosTargetService.ChaosMode.FLAPPING) {
            mode = chaosService.nextFlapIsError(targetName)
                    ? ChaosTargetService.ChaosMode.OUTAGE_503
                    : ChaosTargetService.ChaosMode.HEALTHY;
        }

        return switch (mode) {
            case OUTAGE_500 -> ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR).body(Map.of(
                    "ok", false,
                    "service", targetName,
                    "mode", mode.name(),
                    "error", "Simulated 500 Internal Server Error",
                    "timestamp", Instant.now().toString()
            ));
            case OUTAGE_503 -> ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE).body(Map.of(
                    "ok", false,
                    "service", targetName,
                    "mode", mode.name(),
                    "error", "Simulated 503 Service Unavailable — downstream overloaded",
                    "timestamp", Instant.now().toString()
            ));
            case BAD_BODY -> ResponseEntity.ok(Map.of(
                    "ok", false,
                    "service", targetName,
                    "mode", mode.name(),
                    "error", "JSON assertion mismatch (ok=false)",
                    "timestamp", Instant.now().toString()
            ));
            case DEGRADED, HEALTHY, FLAPPING -> ResponseEntity.ok(Map.of(
                    "ok", true,
                    "service", targetName,
                    "mode", mode.name(),
                    "artificialLatencyMs", delayMs,
                    "timestamp", Instant.now().toString()
            ));
        };
    }

    private void triggerMatchingChaosMonitors(UUID workspaceId, String targetName) {
        String urlHint = "checkout".equals(targetName) ? "/api/v1/chaos/target" : "/api/v1/chaos/" + targetName;
        for (Monitor m : monitorService.listByWorkspace(workspaceId)) {
            if (!m.isPaused() && m.getUrl() != null && m.getUrl().contains(urlHint)) {
                monitorService.triggerNow(workspaceId, m.getId());
            }
        }
    }

    private static int defaultLatencyFor(ChaosTargetService.ChaosMode mode) {
        return switch (mode) {
            case DEGRADED -> 1400;
            case OUTAGE_500, OUTAGE_503 -> 85;
            case BAD_BODY -> 55;
            case FLAPPING -> 110;
            case HEALTHY -> 35;
        };
    }
}
