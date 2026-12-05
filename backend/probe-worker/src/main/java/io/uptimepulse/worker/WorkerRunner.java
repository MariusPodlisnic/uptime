package io.uptimepulse.worker;

import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.MeterRegistry;
import io.uptimepulse.common.model.ProbeJob;
import io.uptimepulse.common.model.ProbeResultEvent;
import io.uptimepulse.common.probe.ProbeEngine;
import io.uptimepulse.common.redis.DistributedScheduler;
import io.uptimepulse.common.redis.RedisKeys;
import jakarta.annotation.PreDestroy;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import tools.jackson.databind.json.JsonMapper;

import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@Component
public class WorkerRunner {

    private static final Logger log = LoggerFactory.getLogger(WorkerRunner.class);

    private final WorkerProperties properties;
    private final StringRedisTemplate redisTemplate;
    private final JsonMapper jsonMapper;
    private final DistributedScheduler scheduler;
    private final ProbeEngine probeEngine;
    private final ExecutorService virtualExecutor;
    private final MeterRegistry meterRegistry;

    public WorkerRunner(
            WorkerProperties properties,
            StringRedisTemplate redisTemplate,
            JsonMapper jsonMapper,
            MeterRegistry meterRegistry
    ) {
        this.properties = properties;
        this.redisTemplate = redisTemplate;
        this.jsonMapper = jsonMapper;
        this.meterRegistry = meterRegistry;
        this.scheduler = new DistributedScheduler(redisTemplate, jsonMapper);
        this.probeEngine = new ProbeEngine(properties.simulatedJitterMs(), false);
        this.virtualExecutor = Executors.newVirtualThreadPerTaskExecutor();
        log.info("UptimePulse Probe Worker initialized for region={} (Java Virtual Threads enabled)", properties.region());
    }

    @Scheduled(fixedDelayString = "${uptimepulse.worker.poll-interval-ms:1000}")
    public void pollAndExecute() {
        try {
            // Publish worker liveness heartbeat for Control Plane fleet status
            redisTemplate.opsForValue().set(
                    RedisKeys.workerHeartbeat(properties.region()),
                    Instant.now().toString(),
                    Duration.ofSeconds(15)
            );

            List<ProbeJob> dueJobs = scheduler.claimDueJobs(properties.region(), properties.batchSize());
            if (dueJobs.isEmpty()) {
                return;
            }
            for (ProbeJob job : dueJobs) {
                virtualExecutor.submit(() -> executeAndReport(job));
            }
        } catch (Exception ex) {
            log.warn("Worker [{}] poll loop error: {}", properties.region(), ex.getMessage());
        }
    }

    private void executeAndReport(ProbeJob job) {
        try {
            ProbeResultEvent event = probeEngine.execute(job, properties.region());
            String payload = jsonMapper.writeValueAsString(event);

            // Reliable queue for Control Plane persistence + incident state machine
            redisTemplate.opsForList().leftPush(RedisKeys.RESULTS_QUEUE_LIST, payload);

            Counter.builder("uptimepulse_worker_probes_total")
                    .tag("region", properties.region())
                    .tag("outcome", !event.up() ? "down" : (event.degraded() ? "degraded" : "up"))
                    .register(meterRegistry)
                    .increment();

            log.debug("Worker [{}] probed '{}' -> up={} degraded={} status={} totalMs={}",
                    properties.region(), job.monitorName(), event.up(), event.degraded(), event.statusCode(), event.totalMs());
        } catch (Exception ex) {
            log.error("Worker [{}] failed probing monitor {}: {}", properties.region(), job.monitorId(), ex.getMessage());
        }
    }

    @PreDestroy
    public void shutdown() {
        virtualExecutor.shutdown();
    }
}
