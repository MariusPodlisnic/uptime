package io.uptimepulse.controlplane.service;

import io.uptimepulse.common.model.ProbeResultEvent;
import io.uptimepulse.common.redis.RedisKeys;
import jakarta.annotation.PostConstruct;
import jakarta.annotation.PreDestroy;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Component;
import tools.jackson.databind.json.JsonMapper;

import java.time.Duration;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Continuously drains probe results from the Redis queue on a dedicated virtual thread
 * and feeds them sequentially into the Incident State Machine to avoid race conditions.
 */
@Component
public class ProbeResultIngestionWorker {

    private static final Logger log = LoggerFactory.getLogger(ProbeResultIngestionWorker.class);

    private final StringRedisTemplate redisTemplate;
    private final JsonMapper jsonMapper;
    private final IncidentStateMachineService stateMachine;
    private final AtomicBoolean running = new AtomicBoolean(true);
    private Thread consumerThread;

    public ProbeResultIngestionWorker(
            StringRedisTemplate redisTemplate,
            JsonMapper jsonMapper,
            IncidentStateMachineService stateMachine
    ) {
        this.redisTemplate = redisTemplate;
        this.jsonMapper = jsonMapper;
        this.stateMachine = stateMachine;
    }

    @PostConstruct
    public void start() {
        consumerThread = Thread.ofVirtual().name("probe-result-ingestor").start(this::consumeLoop);
        log.info("Started Redis probe-result ingestion worker on virtual thread");
    }

    private void consumeLoop() {
        while (running.get()) {
            try {
                String json = redisTemplate.opsForList().rightPop(RedisKeys.RESULTS_QUEUE_LIST, Duration.ofSeconds(2));
                if (json == null || json.isBlank()) {
                    continue;
                }
                ProbeResultEvent event = jsonMapper.readValue(json, ProbeResultEvent.class);
                stateMachine.processProbeResult(event);
            } catch (Exception ex) {
                if (running.get()) {
                    log.warn("Probe result ingestion error: {}", ex.getMessage());
                    try {
                        Thread.sleep(1000);
                    } catch (InterruptedException ie) {
                        Thread.currentThread().interrupt();
                        break;
                    }
                }
            }
        }
    }

    @PreDestroy
    public void stop() {
        running.set(false);
        if (consumerThread != null) {
            consumerThread.interrupt();
        }
    }
}
