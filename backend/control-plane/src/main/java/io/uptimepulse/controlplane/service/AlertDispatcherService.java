package io.uptimepulse.controlplane.service;

import io.uptimepulse.common.model.AlertChannelType;
import io.uptimepulse.common.security.HmacSigner;
import io.uptimepulse.controlplane.domain.AlertChannel;
import io.uptimepulse.controlplane.domain.AlertDelivery;
import io.uptimepulse.controlplane.domain.Incident;
import io.uptimepulse.controlplane.domain.Monitor;
import io.uptimepulse.controlplane.repository.AlertChannelRepository;
import io.uptimepulse.controlplane.repository.AlertDeliveryRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@Service
public class AlertDispatcherService {

    private static final Logger log = LoggerFactory.getLogger(AlertDispatcherService.class);

    private final AlertChannelRepository channelRepository;
    private final AlertDeliveryRepository deliveryRepository;
    private final JsonMapper jsonMapper;
    private final HttpClient httpClient;
    private final ExecutorService virtualExecutor;

    public AlertDispatcherService(
            AlertChannelRepository channelRepository,
            AlertDeliveryRepository deliveryRepository,
            JsonMapper jsonMapper
    ) {
        this.channelRepository = channelRepository;
        this.deliveryRepository = deliveryRepository;
        this.jsonMapper = jsonMapper;
        this.virtualExecutor = Executors.newVirtualThreadPerTaskExecutor();
        this.httpClient = HttpClient.newBuilder()
                .executor(this.virtualExecutor)
                .connectTimeout(Duration.ofSeconds(5))
                .build();
    }

    public void dispatchIncidentAlert(UUID workspaceId, Monitor monitor, Incident incident, String eventType) {
        List<AlertChannel> channels = channelRepository.findByWorkspaceIdAndEnabledTrue(workspaceId);
        for (AlertChannel channel : channels) {
            virtualExecutor.submit(() -> deliver(channel, monitor, incident, eventType));
        }
    }

    public AlertDelivery sendTestAlert(AlertChannel channel) {
        Monitor dummyMonitor = new Monitor();
        dummyMonitor.setId(UUID.randomUUID());
        dummyMonitor.setName("Test Synthetic Monitor");
        dummyMonitor.setUrl("https://api.acme-corp.example/health");

        Incident dummyIncident = new Incident();
        dummyIncident.setId(null);
        dummyIncident.setTitle("UptimePulse Test Alert Notification");
        dummyIncident.setRootCauseSummary("This is a test notification verifying your " + channel.getType() + " alert integration.");
        dummyIncident.setAffectedRegionsCsv("eu-central,us-east");
        dummyIncident.setStartedAt(Instant.now());

        return deliver(channel, dummyMonitor, dummyIncident, "TEST_ALERT");
    }

    private AlertDelivery deliver(AlertChannel channel, Monitor monitor, Incident incident, String eventType) {
        AlertDelivery delivery = new AlertDelivery();
        delivery.setId(UUID.randomUUID());
        delivery.setAlertChannelId(channel.getId());
        delivery.setIncidentId(incident != null ? incident.getId() : null);
        delivery.setEventType(eventType);
        delivery.setDeliveredAt(Instant.now());

        try {
            JsonNode cfg = jsonMapper.readTree(channel.getConfigJson() == null ? "{}" : channel.getConfigJson());
            if (channel.getType() == AlertChannelType.EMAIL) {
                String to = cfg.path("email").asString("ops@acme.dev");
                log.info("[EMAIL ALERT] To={} | Event={} | Monitor={} | Reason={}",
                        to, eventType, monitor.getName(), incident.getRootCauseSummary());
                delivery.setSuccess(true);
                delivery.setResponseStatus(202);
            } else if (channel.getType() == AlertChannelType.DISCORD) {
                String url = cfg.path("webhookUrl").asString("");
                if (url.isBlank()) {
                    throw new IllegalArgumentException("Discord webhookUrl is missing");
                }
                String payload = buildDiscordPayload(monitor, incident, eventType);
                sendHttpPost(url, payload, null, delivery);
            } else {
                String url = cfg.path("url").asString("");
                if (url.isBlank()) {
                    throw new IllegalArgumentException("Webhook URL is missing");
                }
                String secret = cfg.path("secret").asString("uptimepulse-default-secret");
                String payload = buildWebhookPayload(monitor, incident, eventType);
                String signature = HmacSigner.sign(payload, secret);
                sendHttpPost(url, payload, signature, delivery);
            }
        } catch (Exception ex) {
            delivery.setSuccess(false);
            delivery.setErrorMessage(ex.getMessage());
            log.warn("Alert delivery failed for channel '{}' ({}): {}", channel.getName(), channel.getType(), ex.getMessage());
        }

        return deliveryRepository.save(delivery);
    }

    private void sendHttpPost(String url, String payload, String signature, AlertDelivery delivery) throws Exception {
        HttpRequest.Builder req = HttpRequest.newBuilder()
                .uri(URI.create(url))
                .timeout(Duration.ofSeconds(6))
                .header("Content-Type", "application/json")
                .header("User-Agent", "UptimePulse-AlertDispatcher/1.0")
                .header("X-UptimePulse-Event", delivery.getEventType())
                .POST(HttpRequest.BodyPublishers.ofString(payload));

        if (signature != null) {
            req.header("X-UptimePulse-Signature", signature);
        }

        HttpResponse<String> response = httpClient.send(req.build(), HttpResponse.BodyHandlers.ofString());
        delivery.setResponseStatus(response.statusCode());
        delivery.setSuccess(response.statusCode() >= 200 && response.statusCode() < 300);
        if (!delivery.isSuccess()) {
            delivery.setErrorMessage("HTTP " + response.statusCode() + ": " + truncate(response.body(), 240));
        }
    }

    private String buildWebhookPayload(Monitor monitor, Incident incident, String eventType) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("event", eventType);
        body.put("timestamp", Instant.now().toString());
        body.put("monitor", Map.of(
                "id", monitor.getId() != null ? monitor.getId().toString() : "",
                "name", monitor.getName(),
                "url", monitor.getUrl()
        ));
        body.put("incident", Map.of(
                "id", incident.getId() != null ? incident.getId().toString() : "test",
                "title", incident.getTitle(),
                "status", incident.getStatus() != null ? incident.getStatus().name() : "TEST",
                "affectedRegions", incident.getAffectedRegionsCsv(),
                "rootCause", incident.getRootCauseSummary() != null ? incident.getRootCauseSummary() : ""
        ));
        return jsonMapper.writeValueAsString(body);
    }

    private String buildDiscordPayload(Monitor monitor, Incident incident, String eventType) {
        int color = switch (eventType) {
            case "INCIDENT_RESOLVED" -> 0x10B981; // emerald
            case "TEST_ALERT" -> 0x3B82F6;        // blue
            default -> 0xEF4444;                  // red
        };
        Map<String, Object> embed = new LinkedHashMap<>();
        embed.put("title", "[" + eventType + "] " + monitor.getName());
        embed.put("description", incident.getRootCauseSummary());
        embed.put("color", color);
        embed.put("fields", List.of(
                Map.of("name", "Endpoint", "value", monitor.getUrl(), "inline", false),
                Map.of("name", "Affected Regions", "value",
                        incident.getAffectedRegionsCsv().isBlank() ? "global" : incident.getAffectedRegionsCsv(), "inline", true),
                Map.of("name", "Status", "value", incident.getStatus() != null ? incident.getStatus().name() : "TEST", "inline", true)
        ));
        embed.put("timestamp", Instant.now().toString());
        return jsonMapper.writeValueAsString(Map.of("username", "UptimePulse", "embeds", List.of(embed)));
    }

    private static String truncate(String s, int max) {
        if (s == null) return "";
        return s.length() <= max ? s : s.substring(0, max) + "...";
    }
}
