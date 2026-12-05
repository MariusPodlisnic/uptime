package io.uptimepulse.common.redis;

import io.uptimepulse.common.model.ProbeJob;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.script.DefaultRedisScript;
import tools.jackson.databind.json.JsonMapper;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

/**
 * Distributed Redis ZSET scheduler backed by an atomic Lua script.
 * Multiple worker containers in the same or different regions can safely claim due jobs
 * without duplicate execution.
 */
public class DistributedScheduler {

    private static final Logger log = LoggerFactory.getLogger(DistributedScheduler.class);

    public static final List<String> SUPPORTED_REGIONS = List.of("eu-central", "us-east", "ap-south");

    /**
     * Atomically selects due monitor IDs from the region ZSET, looks up their job payload
     * from the shared jobs hash, and advances each claimed monitor's next_run_epoch_ms score.
     *
     * KEYS[1] = uptimepulse:schedule:<region> (ZSET)
     * KEYS[2] = uptimepulse:jobs (HASH)
     * ARGV[1] = current epoch ms
     * ARGV[2] = max batch size
     * ARGV[3] = fallback interval ms (if job missing interval)
     */
    private static final String CLAIM_DUE_JOBS_LUA = """
            local due = redis.call('ZRANGEBYSCORE', KEYS[1], '-inf', ARGV[1], 'LIMIT', 0, tonumber(ARGV[2]))
            if #due == 0 then
                return {}
            end
            local claimed = {}
            local now = tonumber(ARGV[1])
            local fallbackMs = tonumber(ARGV[3])
            for _, monitorId in ipairs(due) do
                local jobJson = redis.call('HGET', KEYS[2], monitorId)
                if jobJson then
                    local intervalSec = string.match(jobJson, '"intervalSeconds"%s*:%s*(%d+)')
                    local stepMs = fallbackMs
                    if intervalSec then
                        stepMs = tonumber(intervalSec) * 1000
                        if stepMs < 5000 then
                            stepMs = 5000
                        end
                    end
                    redis.call('ZADD', KEYS[1], now + stepMs, monitorId)
                    table.insert(claimed, jobJson)
                else
                    redis.call('ZREM', KEYS[1], monitorId)
                end
            end
            return claimed
            """;

    private final StringRedisTemplate redisTemplate;
    private final JsonMapper jsonMapper;
    private final DefaultRedisScript<List> claimScript;

    public DistributedScheduler(StringRedisTemplate redisTemplate, JsonMapper jsonMapper) {
        this.redisTemplate = redisTemplate;
        this.jsonMapper = jsonMapper;
        this.claimScript = new DefaultRedisScript<>();
        this.claimScript.setScriptText(CLAIM_DUE_JOBS_LUA);
        this.claimScript.setResultType(List.class);
    }

    public void scheduleOrUpdate(ProbeJob job) {
        String id = job.monitorId().toString();
        if (job.paused() || job.regions() == null || job.regions().isEmpty()) {
            removeMonitor(job.monitorId());
            return;
        }
        String payload = jsonMapper.writeValueAsString(job);
        redisTemplate.opsForHash().put(RedisKeys.MONITOR_JOBS_HASH, id, payload);

        long nowMs = Instant.now().toEpochMilli();
        for (String region : SUPPORTED_REGIONS) {
            String zsetKey = RedisKeys.scheduleZset(region);
            if (job.regions().contains(region)) {
                // Only set initial score if not already scheduled, or schedule immediately for new monitors
                Double existing = redisTemplate.opsForZSet().score(zsetKey, id);
                if (existing == null) {
                    redisTemplate.opsForZSet().add(zsetKey, id, nowMs);
                }
            } else {
                redisTemplate.opsForZSet().remove(zsetKey, id);
            }
        }
    }

    public void triggerImmediateRun(UUID monitorId, List<String> regions) {
        long nowMs = Instant.now().toEpochMilli();
        String id = monitorId.toString();
        for (String region : regions) {
            redisTemplate.opsForZSet().add(RedisKeys.scheduleZset(region), id, nowMs);
        }
    }

    public void removeMonitor(UUID monitorId) {
        String id = monitorId.toString();
        redisTemplate.opsForHash().delete(RedisKeys.MONITOR_JOBS_HASH, id);
        for (String region : SUPPORTED_REGIONS) {
            redisTemplate.opsForZSet().remove(RedisKeys.scheduleZset(region), id);
        }
    }

    @SuppressWarnings("unchecked")
    public List<ProbeJob> claimDueJobs(String region, int batchSize) {
        long nowMs = Instant.now().toEpochMilli();
        List<String> rawJobs = (List<String>) redisTemplate.execute(
                claimScript,
                List.of(RedisKeys.scheduleZset(region), RedisKeys.MONITOR_JOBS_HASH),
                String.valueOf(nowMs),
                String.valueOf(batchSize),
                "30000"
        );
        if (rawJobs == null || rawJobs.isEmpty()) {
            return List.of();
        }
        List<ProbeJob> result = new ArrayList<>(rawJobs.size());
        for (String json : rawJobs) {
            try {
                ProbeJob job = jsonMapper.readValue(json, ProbeJob.class);
                if (!job.paused()) {
                    result.add(job);
                }
            } catch (Exception ex) {
                log.warn("Skipping malformed probe job from Redis: {}", ex.getMessage());
            }
        }
        return result;
    }
}
