package io.uptimepulse.controlplane.web;

import io.swagger.v3.oas.annotations.tags.Tag;
import io.uptimepulse.common.model.AlertChannelType;
import io.uptimepulse.controlplane.domain.AlertChannel;
import io.uptimepulse.controlplane.domain.AlertDelivery;
import io.uptimepulse.controlplane.repository.AlertChannelRepository;
import io.uptimepulse.controlplane.repository.AlertDeliveryRepository;
import io.uptimepulse.controlplane.security.WorkspacePrincipal;
import io.uptimepulse.controlplane.service.AlertDispatcherService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/alert-channels")
@Tag(name = "Alert Channels")
public class AlertChannelController {

    public record ChannelPayload(
            @NotBlank String name,
            @NotNull AlertChannelType type,
            Map<String, Object> config,
            Boolean enabled
    ) {}

    public record AlertDeliveryView(
            UUID id,
            UUID alertChannelId,
            UUID incidentId,
            String eventType,
            boolean success,
            Integer responseStatus,
            String errorMessage,
            Instant deliveredAt
    ) {}

    public record AlertChannelView(
            UUID id,
            UUID workspaceId,
            String name,
            AlertChannelType type,
            Map<String, Object> config,
            boolean enabled,
            Instant createdAt,
            List<AlertDeliveryView> recentDeliveries
    ) {}

    private final AlertChannelRepository channelRepository;
    private final AlertDeliveryRepository deliveryRepository;
    private final AlertDispatcherService alertDispatcher;
    private final JsonMapper jsonMapper;

    public AlertChannelController(
            AlertChannelRepository channelRepository,
            AlertDeliveryRepository deliveryRepository,
            AlertDispatcherService alertDispatcher,
            JsonMapper jsonMapper
    ) {
        this.channelRepository = channelRepository;
        this.deliveryRepository = deliveryRepository;
        this.alertDispatcher = alertDispatcher;
        this.jsonMapper = jsonMapper;
    }

    @GetMapping
    public List<AlertChannelView> list(@AuthenticationPrincipal WorkspacePrincipal principal) {
        return channelRepository.findByWorkspaceIdOrderByCreatedAtDesc(principal.workspaceId()).stream()
                .map(this::toView)
                .toList();
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    public AlertChannelView create(
            @AuthenticationPrincipal WorkspacePrincipal principal,
            @Valid @RequestBody ChannelPayload body
    ) {
        validateConfig(body.type(), body.config());
        AlertChannel channel = new AlertChannel();
        channel.setId(UUID.randomUUID());
        channel.setWorkspaceId(principal.workspaceId());
        channel.setName(body.name().trim());
        channel.setType(body.type());
        channel.setConfigJson(jsonMapper.writeValueAsString(body.config() != null ? body.config() : Map.of()));
        channel.setEnabled(body.enabled() == null || body.enabled());
        channel.setCreatedAt(Instant.now());
        channelRepository.save(channel);
        return toView(channel);
    }

    @PutMapping("/{channelId}")
    @Transactional
    public AlertChannelView update(
            @AuthenticationPrincipal WorkspacePrincipal principal,
            @PathVariable UUID channelId,
            @Valid @RequestBody ChannelPayload body
    ) {
        AlertChannel channel = requireChannel(principal.workspaceId(), channelId);
        validateConfig(body.type(), body.config());
        channel.setName(body.name().trim());
        channel.setType(body.type());
        channel.setConfigJson(jsonMapper.writeValueAsString(body.config() != null ? body.config() : Map.of()));
        if (body.enabled() != null) {
            channel.setEnabled(body.enabled());
        }
        channelRepository.save(channel);
        return toView(channel);
    }

    @DeleteMapping("/{channelId}")
    @Transactional
    public Map<String, String> delete(
            @AuthenticationPrincipal WorkspacePrincipal principal,
            @PathVariable UUID channelId
    ) {
        AlertChannel channel = requireChannel(principal.workspaceId(), channelId);
        channelRepository.delete(channel);
        return Map.of("deleted", channelId.toString());
    }

    @PostMapping("/{channelId}/test")
    public AlertDeliveryView testChannel(
            @AuthenticationPrincipal WorkspacePrincipal principal,
            @PathVariable UUID channelId
    ) {
        AlertChannel channel = requireChannel(principal.workspaceId(), channelId);
        AlertDelivery delivery = alertDispatcher.sendTestAlert(channel);
        return toDeliveryView(delivery);
    }

    @GetMapping("/{channelId}/deliveries")
    public List<AlertDeliveryView> deliveries(
            @AuthenticationPrincipal WorkspacePrincipal principal,
            @PathVariable UUID channelId
    ) {
        requireChannel(principal.workspaceId(), channelId);
        return deliveryRepository.findTop30ByAlertChannelIdOrderByDeliveredAtDesc(channelId).stream()
                .map(this::toDeliveryView)
                .toList();
    }

    private AlertChannel requireChannel(UUID workspaceId, UUID channelId) {
        return channelRepository.findByIdAndWorkspaceId(channelId, workspaceId)
                .orElseThrow(() -> new IllegalArgumentException("Alert channel not found: " + channelId));
    }

    private void validateConfig(AlertChannelType type, Map<String, Object> config) {
        Map<String, Object> safe = config != null ? config : Map.of();
        switch (type) {
            case WEBHOOK -> {
                String url = String.valueOf(safe.getOrDefault("url", "")).trim();
                if (url.isBlank()) throw new IllegalArgumentException("Webhook channel requires 'url'");
            }
            case DISCORD -> {
                String url = String.valueOf(safe.getOrDefault("webhookUrl", "")).trim();
                if (url.isBlank()) throw new IllegalArgumentException("Discord channel requires 'webhookUrl'");
            }
            case EMAIL -> {
                String email = String.valueOf(safe.getOrDefault("email", "")).trim();
                if (email.isBlank() || !email.contains("@")) {
                    throw new IllegalArgumentException("Email channel requires a valid 'email'");
                }
            }
        }
    }

    private AlertChannelView toView(AlertChannel ch) {
        Map<String, Object> cfg = parseConfig(ch.getConfigJson());
        List<AlertDeliveryView> deliveries = deliveryRepository
                .findTop30ByAlertChannelIdOrderByDeliveredAtDesc(ch.getId()).stream()
                .limit(10)
                .map(this::toDeliveryView)
                .toList();
        return new AlertChannelView(
                ch.getId(),
                ch.getWorkspaceId(),
                ch.getName(),
                ch.getType(),
                cfg,
                ch.isEnabled(),
                ch.getCreatedAt(),
                deliveries
        );
    }

    private AlertDeliveryView toDeliveryView(AlertDelivery d) {
        return new AlertDeliveryView(
                d.getId(),
                d.getAlertChannelId(),
                d.getIncidentId(),
                d.getEventType(),
                d.isSuccess(),
                d.getResponseStatus(),
                d.getErrorMessage(),
                d.getDeliveredAt()
        );
    }

    private Map<String, Object> parseConfig(String json) {
        if (json == null || json.isBlank()) return Map.of();
        try {
            return jsonMapper.readValue(json, new TypeReference<LinkedHashMap<String, Object>>() {});
        } catch (Exception ex) {
            return Map.of();
        }
    }
}
