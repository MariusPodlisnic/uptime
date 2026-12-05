package io.uptimepulse.controlplane.service;

import io.uptimepulse.common.redis.RedisKeys;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.io.IOException;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;

@Service
public class SseHubService {

    private static final Logger log = LoggerFactory.getLogger(SseHubService.class);

    private final StringRedisTemplate redisTemplate;
    private final JsonMapper jsonMapper;

    private final Map<UUID, CopyOnWriteArrayList<SseEmitter>> workspaceEmitters = new ConcurrentHashMap<>();
    private final Map<String, CopyOnWriteArrayList<SseEmitter>> publicSlugEmitters = new ConcurrentHashMap<>();

    public SseHubService(StringRedisTemplate redisTemplate, JsonMapper jsonMapper) {
        this.redisTemplate = redisTemplate;
        this.jsonMapper = jsonMapper;
    }

    public SseEmitter subscribeWorkspace(UUID workspaceId) {
        SseEmitter emitter = new SseEmitter(0L);
        List<SseEmitter> list = workspaceEmitters.computeIfAbsent(workspaceId, k -> new CopyOnWriteArrayList<>());
        list.add(emitter);

        Runnable cleanup = () -> list.remove(emitter);
        emitter.onCompletion(cleanup);
        emitter.onTimeout(cleanup);
        emitter.onError(e -> cleanup.run());

        try {
            emitter.send(SseEmitter.event()
                    .name("connected")
                    .data(Map.of("workspaceId", workspaceId.toString(), "timestamp", Instant.now().toString())));
        } catch (IOException ex) {
            list.remove(emitter);
        }
        return emitter;
    }

    public SseEmitter subscribePublicStatus(String slug) {
        SseEmitter emitter = new SseEmitter(0L);
        List<SseEmitter> list = publicSlugEmitters.computeIfAbsent(slug, k -> new CopyOnWriteArrayList<>());
        list.add(emitter);

        Runnable cleanup = () -> list.remove(emitter);
        emitter.onCompletion(cleanup);
        emitter.onTimeout(cleanup);
        emitter.onError(e -> cleanup.run());

        try {
            emitter.send(SseEmitter.event()
                    .name("connected")
                    .data(Map.of("slug", slug, "timestamp", Instant.now().toString())));
        } catch (IOException ex) {
            list.remove(emitter);
        }
        return emitter;
    }

    public void publishEvent(String eventType, UUID workspaceId, String workspaceSlug, Object payload) {
        try {
            Map<String, Object> envelope = Map.of(
                    "type", eventType,
                    "workspaceId", workspaceId.toString(),
                    "workspaceSlug", workspaceSlug != null ? workspaceSlug : "",
                    "timestamp", Instant.now().toString(),
                    "data", payload
            );
            String json = jsonMapper.writeValueAsString(envelope);
            redisTemplate.convertAndSend(RedisKeys.LIVE_EVENTS_CHANNEL, json);
        } catch (Exception ex) {
            log.warn("Failed to publish live SSE event to Redis Pub/Sub: {}", ex.getMessage());
        }
    }

    public void onRedisPubSubMessage(String json) {
        try {
            JsonNode root = jsonMapper.readTree(json);
            String type = root.path("type").asString("update");
            String widStr = root.path("workspaceId").asString("");
            String slug = root.path("workspaceSlug").asString("");
            String dataJson = jsonMapper.writeValueAsString(root.path("data"));

            if (!widStr.isBlank()) {
                UUID workspaceId = UUID.fromString(widStr);
                dispatchToEmitters(workspaceEmitters.get(workspaceId), type, dataJson);
            }
            if (!slug.isBlank()) {
                dispatchToEmitters(publicSlugEmitters.get(slug), type, dataJson);
            }
        } catch (Exception ex) {
            log.debug("Error fanning out Redis Pub/Sub event: {}", ex.getMessage());
        }
    }

    private void dispatchToEmitters(CopyOnWriteArrayList<SseEmitter> emitters, String eventName, String jsonPayload) {
        if (emitters == null || emitters.isEmpty()) return;
        for (SseEmitter emitter : emitters) {
            try {
                emitter.send(SseEmitter.event().name(eventName).data(jsonPayload));
            } catch (Exception ex) {
                emitters.remove(emitter);
            }
        }
    }

    @Scheduled(fixedRate = 25000)
    public void sendHeartbeats() {
        String beat = "{\"ts\":\"" + Instant.now() + "\"}";
        workspaceEmitters.values().forEach(list -> dispatchToEmitters(list, "heartbeat", beat));
        publicSlugEmitters.values().forEach(list -> dispatchToEmitters(list, "heartbeat", beat));
    }
}
