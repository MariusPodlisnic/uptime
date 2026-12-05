package io.uptimepulse.controlplane.domain;

import io.uptimepulse.common.model.MonitorProtocol;
import io.uptimepulse.common.model.MonitorStatus;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

import java.time.Instant;
import java.util.Arrays;
import java.util.List;
import java.util.UUID;

@Entity
@Table(name = "monitors")
public class Monitor {

    @Id
    private UUID id;

    @Column(name = "workspace_id", nullable = false)
    private UUID workspaceId;

    @Column(nullable = false, length = 160)
    private String name;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 16)
    private MonitorProtocol protocol = MonitorProtocol.HTTP;

    @Column(nullable = false, length = 1024)
    private String url;

    @Column(nullable = false, length = 16)
    private String method = "GET";

    @Column(name = "headers_json", nullable = false, columnDefinition = "TEXT")
    private String headersJson = "{}";

    @Column(name = "interval_seconds", nullable = false)
    private int intervalSeconds = 30;

    @Column(name = "timeout_ms", nullable = false)
    private int timeoutMs = 5000;

    @Column(name = "expected_status")
    private Integer expectedStatus = 200;

    @Column(name = "max_latency_ms")
    private Integer maxLatencyMs;

    @Column(name = "body_substring", length = 512)
    private String bodySubstring;

    @Column(name = "json_key", length = 160)
    private String jsonKey;

    @Column(name = "json_expected_value", length = 255)
    private String jsonExpectedValue;

    @Column(name = "regions_csv", nullable = false, length = 255)
    private String regionsCsv = "eu-central,us-east,ap-south";

    @Column(name = "is_paused", nullable = false)
    private boolean paused = false;

    @Enumerated(EnumType.STRING)
    @Column(name = "current_status", nullable = false, length = 24)
    private MonitorStatus currentStatus = MonitorStatus.PENDING;

    @Column(name = "consecutive_failures", nullable = false)
    private int consecutiveFailures = 0;

    @Column(name = "failing_regions_csv", nullable = false, length = 255)
    private String failingRegionsCsv = "";

    @Column(name = "last_checked_at")
    private Instant lastCheckedAt;

    @Column(name = "last_latency_ms")
    private Integer lastLatencyMs;

    @Column(name = "ssl_days_remaining")
    private Integer sslDaysRemaining;

    @Column(name = "ssl_subject", length = 512)
    private String sslSubject;

    @Column(name = "ssl_issuer", length = 512)
    private String sslIssuer;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt = Instant.now();

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt = Instant.now();

    public List<String> getRegionsList() {
        if (regionsCsv == null || regionsCsv.isBlank()) return List.of();
        return Arrays.stream(regionsCsv.split(","))
                .map(String::trim)
                .filter(s -> !s.isBlank())
                .toList();
    }

    public void setRegionsList(List<String> regions) {
        this.regionsCsv = (regions == null || regions.isEmpty())
                ? "eu-central"
                : String.join(",", regions);
    }

    public List<String> getFailingRegionsList() {
        if (failingRegionsCsv == null || failingRegionsCsv.isBlank()) return List.of();
        return Arrays.stream(failingRegionsCsv.split(","))
                .map(String::trim)
                .filter(s -> !s.isBlank())
                .toList();
    }

    public void setFailingRegionsList(List<String> regions) {
        this.failingRegionsCsv = (regions == null || regions.isEmpty())
                ? ""
                : String.join(",", regions);
    }

    public UUID getId() { return id; }
    public void setId(UUID id) { this.id = id; }
    public UUID getWorkspaceId() { return workspaceId; }
    public void setWorkspaceId(UUID workspaceId) { this.workspaceId = workspaceId; }
    public String getName() { return name; }
    public void setName(String name) { this.name = name; }
    public MonitorProtocol getProtocol() { return protocol; }
    public void setProtocol(MonitorProtocol protocol) { this.protocol = protocol; }
    public String getUrl() { return url; }
    public void setUrl(String url) { this.url = url; }
    public String getMethod() { return method; }
    public void setMethod(String method) { this.method = method; }
    public String getHeadersJson() { return headersJson; }
    public void setHeadersJson(String headersJson) { this.headersJson = headersJson; }
    public int getIntervalSeconds() { return intervalSeconds; }
    public void setIntervalSeconds(int intervalSeconds) { this.intervalSeconds = intervalSeconds; }
    public int getTimeoutMs() { return timeoutMs; }
    public void setTimeoutMs(int timeoutMs) { this.timeoutMs = timeoutMs; }
    public Integer getExpectedStatus() { return expectedStatus; }
    public void setExpectedStatus(Integer expectedStatus) { this.expectedStatus = expectedStatus; }
    public Integer getMaxLatencyMs() { return maxLatencyMs; }
    public void setMaxLatencyMs(Integer maxLatencyMs) { this.maxLatencyMs = maxLatencyMs; }
    public String getBodySubstring() { return bodySubstring; }
    public void setBodySubstring(String bodySubstring) { this.bodySubstring = bodySubstring; }
    public String getJsonKey() { return jsonKey; }
    public void setJsonKey(String jsonKey) { this.jsonKey = jsonKey; }
    public String getJsonExpectedValue() { return jsonExpectedValue; }
    public void setJsonExpectedValue(String jsonExpectedValue) { this.jsonExpectedValue = jsonExpectedValue; }
    public String getRegionsCsv() { return regionsCsv; }
    public void setRegionsCsv(String regionsCsv) { this.regionsCsv = regionsCsv; }
    public boolean isPaused() { return paused; }
    public void setPaused(boolean paused) { this.paused = paused; }
    public MonitorStatus getCurrentStatus() { return currentStatus; }
    public void setCurrentStatus(MonitorStatus currentStatus) { this.currentStatus = currentStatus; }
    public int getConsecutiveFailures() { return consecutiveFailures; }
    public void setConsecutiveFailures(int consecutiveFailures) { this.consecutiveFailures = consecutiveFailures; }
    public String getFailingRegionsCsv() { return failingRegionsCsv; }
    public void setFailingRegionsCsv(String failingRegionsCsv) { this.failingRegionsCsv = failingRegionsCsv; }
    public Instant getLastCheckedAt() { return lastCheckedAt; }
    public void setLastCheckedAt(Instant lastCheckedAt) { this.lastCheckedAt = lastCheckedAt; }
    public Integer getLastLatencyMs() { return lastLatencyMs; }
    public void setLastLatencyMs(Integer lastLatencyMs) { this.lastLatencyMs = lastLatencyMs; }
    public Integer getSslDaysRemaining() { return sslDaysRemaining; }
    public void setSslDaysRemaining(Integer sslDaysRemaining) { this.sslDaysRemaining = sslDaysRemaining; }
    public String getSslSubject() { return sslSubject; }
    public void setSslSubject(String sslSubject) { this.sslSubject = sslSubject; }
    public String getSslIssuer() { return sslIssuer; }
    public void setSslIssuer(String sslIssuer) { this.sslIssuer = sslIssuer; }
    public Instant getCreatedAt() { return createdAt; }
    public void setCreatedAt(Instant createdAt) { this.createdAt = createdAt; }
    public Instant getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(Instant updatedAt) { this.updatedAt = updatedAt; }
}
