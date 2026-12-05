package io.uptimepulse.controlplane.service;

import io.uptimepulse.common.model.MonitorProtocol;
import io.uptimepulse.common.model.MonitorStatus;
import io.uptimepulse.common.model.ProbeJob;
import io.uptimepulse.common.redis.DistributedScheduler;
import io.uptimepulse.common.redis.RedisKeys;
import io.uptimepulse.controlplane.domain.Monitor;
import io.uptimepulse.controlplane.domain.Workspace;
import io.uptimepulse.controlplane.repository.CheckResultJdbcRepository;
import io.uptimepulse.controlplane.repository.MonitorRepository;
import io.uptimepulse.controlplane.repository.WorkspaceRepository;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

@Service
public class MonitorService {

    public record WorkerNodeStatus(String region, boolean online, String lastHeartbeat) {}

    public record MonitorUpsertRequest(
            String name,
            MonitorProtocol protocol,
            String url,
            String method,
            Map<String, String> headers,
            Integer intervalSeconds,
            Integer timeoutMs,
            Integer expectedStatus,
            Integer maxLatencyMs,
            String bodySubstring,
            String jsonKey,
            String jsonExpectedValue,
            List<String> regions,
            Boolean paused
    ) {}

    private final MonitorRepository monitorRepository;
    private final WorkspaceRepository workspaceRepository;
    private final CheckResultJdbcRepository checkResultRepository;
    private final DistributedScheduler scheduler;
    private final StringRedisTemplate redisTemplate;
    private final JsonMapper jsonMapper;

    public MonitorService(
            MonitorRepository monitorRepository,
            WorkspaceRepository workspaceRepository,
            CheckResultJdbcRepository checkResultRepository,
            DistributedScheduler scheduler,
            StringRedisTemplate redisTemplate,
            JsonMapper jsonMapper
    ) {
        this.monitorRepository = monitorRepository;
        this.workspaceRepository = workspaceRepository;
        this.checkResultRepository = checkResultRepository;
        this.scheduler = scheduler;
        this.redisTemplate = redisTemplate;
        this.jsonMapper = jsonMapper;
    }

    public List<Monitor> listByWorkspace(UUID workspaceId) {
        return monitorRepository.findByWorkspaceIdOrderByCreatedAtAsc(workspaceId);
    }

    public Monitor getRequired(UUID workspaceId, UUID monitorId) {
        return monitorRepository.findByIdAndWorkspaceId(monitorId, workspaceId)
                .orElseThrow(() -> new IllegalArgumentException("Monitor not found: " + monitorId));
    }

    @Transactional
    public Monitor create(UUID workspaceId, MonitorUpsertRequest req) {
        Monitor m = new Monitor();
        m.setId(UUID.randomUUID());
        m.setWorkspaceId(workspaceId);
        applyRequest(m, req);
        m.setCurrentStatus(m.isPaused() ? MonitorStatus.PAUSED : MonitorStatus.PENDING);
        m.setCreatedAt(Instant.now());
        m.setUpdatedAt(Instant.now());
        Monitor saved = monitorRepository.save(m);
        syncMonitorToScheduler(saved);
        return saved;
    }

    @Transactional
    public Monitor update(UUID workspaceId, UUID monitorId, MonitorUpsertRequest req) {
        Monitor m = getRequired(workspaceId, monitorId);
        applyRequest(m, req);
        if (m.isPaused()) {
            m.setCurrentStatus(MonitorStatus.PAUSED);
        } else if (m.getCurrentStatus() == MonitorStatus.PAUSED) {
            m.setCurrentStatus(MonitorStatus.PENDING);
        }
        m.setUpdatedAt(Instant.now());
        Monitor saved = monitorRepository.save(m);
        syncMonitorToScheduler(saved);
        return saved;
    }

    @Transactional
    public Monitor togglePause(UUID workspaceId, UUID monitorId) {
        Monitor m = getRequired(workspaceId, monitorId);
        boolean nextPaused = !m.isPaused();
        m.setPaused(nextPaused);
        m.setCurrentStatus(nextPaused ? MonitorStatus.PAUSED : MonitorStatus.PENDING);
        m.setUpdatedAt(Instant.now());
        Monitor saved = monitorRepository.save(m);
        syncMonitorToScheduler(saved);
        return saved;
    }

    public void triggerNow(UUID workspaceId, UUID monitorId) {
        Monitor m = getRequired(workspaceId, monitorId);
        if (!m.isPaused()) {
            syncMonitorToScheduler(m);
            scheduler.triggerImmediateRun(m.getId(), m.getRegionsList());
        }
    }

    @Transactional
    public void delete(UUID workspaceId, UUID monitorId) {
        Monitor m = getRequired(workspaceId, monitorId);
        scheduler.removeMonitor(m.getId());
        checkResultRepository.deleteByMonitorId(m.getId());
        monitorRepository.delete(m);
    }

    public void syncAllActiveMonitorsToScheduler() {
        List<Monitor> active = monitorRepository.findByPausedFalse();
        for (Monitor m : active) {
            syncMonitorToScheduler(m);
        }
    }

    public void syncMonitorToScheduler(Monitor m) {
        String slug = workspaceRepository.findById(m.getWorkspaceId())
                .map(Workspace::getSlug)
                .orElse("");
        ProbeJob job = toProbeJob(m, slug);
        scheduler.scheduleOrUpdate(job);
    }

    public List<WorkerNodeStatus> getWorkerFleetStatus() {
        return DistributedScheduler.SUPPORTED_REGIONS.stream().map(region -> {
            String hb = redisTemplate.opsForValue().get(RedisKeys.workerHeartbeat(region));
            return new WorkerNodeStatus(region, hb != null && !hb.isBlank(), hb);
        }).toList();
    }

    public Map<String, String> parseHeaders(String headersJson) {
        if (headersJson == null || headersJson.isBlank()) return Map.of();
        try {
            return jsonMapper.readValue(headersJson, new TypeReference<LinkedHashMap<String, String>>() {});
        } catch (Exception ex) {
            return Map.of();
        }
    }

    private void applyRequest(Monitor m, MonitorUpsertRequest req) {
        if (req.name() == null || req.name().isBlank()) throw new IllegalArgumentException("Monitor name is required");
        if (req.url() == null || req.url().isBlank()) throw new IllegalArgumentException("Monitor URL is required");

        m.setName(req.name().trim());
        m.setProtocol(req.protocol() != null ? req.protocol() : MonitorProtocol.HTTP);
        m.setUrl(req.url().trim());
        m.setMethod((req.method() == null || req.method().isBlank()) ? "GET" : req.method().toUpperCase());
        m.setHeadersJson(req.headers() != null ? jsonMapper.writeValueAsString(req.headers()) : "{}");
        m.setIntervalSeconds(req.intervalSeconds() != null ? Math.max(10, Math.min(req.intervalSeconds(), 3600)) : 30);
        m.setTimeoutMs(req.timeoutMs() != null ? Math.max(500, Math.min(req.timeoutMs(), 30000)) : 5000);
        m.setExpectedStatus(req.expectedStatus());
        m.setMaxLatencyMs(req.maxLatencyMs());
        m.setBodySubstring(blankToNull(req.bodySubstring()));
        m.setJsonKey(blankToNull(req.jsonKey()));
        m.setJsonExpectedValue(blankToNull(req.jsonExpectedValue()));
        List<String> regions = (req.regions() == null || req.regions().isEmpty())
                ? DistributedScheduler.SUPPORTED_REGIONS
                : req.regions().stream().filter(DistributedScheduler.SUPPORTED_REGIONS::contains).distinct().toList();
        m.setRegionsList(regions.isEmpty() ? List.of("eu-central") : regions);
        if (req.paused() != null) {
            m.setPaused(req.paused());
        }
    }

    private ProbeJob toProbeJob(Monitor m, String workspaceSlug) {
        return new ProbeJob(
                m.getId(),
                m.getWorkspaceId(),
                workspaceSlug,
                m.getName(),
                m.getProtocol(),
                m.getUrl(),
                m.getMethod(),
                parseHeaders(m.getHeadersJson()),
                m.getIntervalSeconds(),
                m.getTimeoutMs(),
                m.getExpectedStatus(),
                m.getMaxLatencyMs(),
                m.getBodySubstring(),
                m.getJsonKey(),
                m.getJsonExpectedValue(),
                m.getRegionsList(),
                m.isPaused()
        );
    }

    private static String blankToNull(String val) {
        return (val == null || val.isBlank()) ? null : val.trim();
    }
}
