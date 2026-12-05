package io.uptimepulse.controlplane.repository;

import io.uptimepulse.common.model.ProbeResultEvent;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

@Repository
public class CheckResultJdbcRepository {

    public record DailyUptimePoint(
            LocalDate date,
            double uptimePct,
            long totalChecks,
            long failedChecks,
            long degradedChecks,
            int avgLatencyMs,
            String status
    ) {}

    public record LatencyPercentilePoint(
            Instant bucket,
            String region,
            int p50Ms,
            int p95Ms,
            int p99Ms,
            int avgMs,
            long sampleCount
    ) {}

    public record LatencySummary(
            double uptimePct,
            int p50Ms,
            int p95Ms,
            int p99Ms,
            int avgDnsMs,
            int avgTlsMs,
            int avgTtfbMs,
            int avgTotalMs,
            long totalChecks
    ) {}

    public record RecentCheckRow(
            Instant time,
            String region,
            Integer statusCode,
            int dnsMs,
            int tlsMs,
            int ttfbMs,
            int totalMs,
            boolean up,
            boolean degraded,
            String errorReason,
            Integer sslDaysRemaining
    ) {}

    private final JdbcTemplate jdbcTemplate;

    public CheckResultJdbcRepository(JdbcTemplate jdbcTemplate) {
        this.jdbcTemplate = jdbcTemplate;
    }

    public void insert(ProbeResultEvent event) {
        jdbcTemplate.update("""
                INSERT INTO check_results
                (time, monitor_id, region, status_code, dns_ms, tls_ms, ttfb_ms, total_ms, is_up, is_degraded, error_reason, ssl_days_remaining)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                Timestamp.from(event.time()),
                event.monitorId(),
                event.region(),
                event.statusCode(),
                event.dnsMs(),
                event.tlsMs(),
                event.ttfbMs(),
                event.totalMs(),
                event.up(),
                event.degraded(),
                event.errorReason(),
                event.sslDaysRemaining()
        );
    }

    public void batchInsert(List<ProbeResultEvent> events) {
        if (events.isEmpty()) return;
        jdbcTemplate.batchUpdate("""
                INSERT INTO check_results
                (time, monitor_id, region, status_code, dns_ms, tls_ms, ttfb_ms, total_ms, is_up, is_degraded, error_reason, ssl_days_remaining)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                events,
                500,
                (ps, e) -> {
                    ps.setTimestamp(1, Timestamp.from(e.time()));
                    ps.setObject(2, e.monitorId());
                    ps.setString(3, e.region());
                    if (e.statusCode() != null) ps.setInt(4, e.statusCode());
                    else ps.setNull(4, java.sql.Types.INTEGER);
                    ps.setInt(5, e.dnsMs());
                    ps.setInt(6, e.tlsMs());
                    ps.setInt(7, e.ttfbMs());
                    ps.setInt(8, e.totalMs());
                    ps.setBoolean(9, e.up());
                    ps.setBoolean(10, e.degraded());
                    ps.setString(11, e.errorReason());
                    if (e.sslDaysRemaining() != null) ps.setInt(12, e.sslDaysRemaining());
                    else ps.setNull(12, java.sql.Types.INTEGER);
                }
        );
    }

    public void deleteByMonitorId(UUID monitorId) {
        jdbcTemplate.update("DELETE FROM check_results WHERE monitor_id = ?", monitorId);
    }

    public List<DailyUptimePoint> getDailyUptimeBars(UUID monitorId, int days) {
        int clampedDays = Math.max(7, Math.min(days, 90));
        // Queries TimescaleDB continuous aggregate (real-time view includes latest unmaterialized rows)
        String sql = """
                SELECT
                    day_bucket::date AS day_date,
                    total_checks,
                    up_checks,
                    degraded_checks,
                    COALESCE(avg_ms, 0) AS avg_ms
                FROM check_results_daily
                WHERE monitor_id = ?
                  AND day_bucket >= NOW() - (? * INTERVAL '1 day')
                ORDER BY day_date ASC
                """;

        Map<LocalDate, DailyUptimePoint> byDate = new HashMap<>();
        jdbcTemplate.query(sql, rs -> {
            LocalDate date = rs.getObject("day_date", LocalDate.class);
            long total = rs.getLong("total_checks");
            long up = rs.getLong("up_checks");
            long degraded = rs.getLong("degraded_checks");
            int avgMs = rs.getInt("avg_ms");
            long failed = Math.max(0, total - up);
            double uptimePct = total > 0 ? Math.round((up * 10000.0) / total) / 100.0 : 100.0;
            String status;
            if (total == 0) {
                status = "NO_DATA";
            } else if (uptimePct < 99.0 || failed >= 2) {
                status = "OUTAGE";
            } else if (failed > 0 || degraded > 0) {
                status = "DEGRADED";
            } else {
                status = "OPERATIONAL";
            }
            byDate.put(date, new DailyUptimePoint(date, uptimePct, total, failed, degraded, avgMs, status));
        }, monitorId, clampedDays);

        LocalDate today = LocalDate.now(ZoneOffset.UTC);
        List<DailyUptimePoint> series = new ArrayList<>(clampedDays);
        for (int i = clampedDays - 1; i >= 0; i--) {
            LocalDate d = today.minusDays(i);
            series.add(byDate.getOrDefault(d, new DailyUptimePoint(d, 100.0, 0, 0, 0, 0, "NO_DATA")));
        }
        return series;
    }

    public List<LatencyPercentilePoint> getLatencyPercentilesSeries(UUID monitorId, String range, String region) {
        BucketConfig cfg = resolveBucketConfig(range);
        boolean filterRegion = region != null && !region.isBlank() && !"all".equalsIgnoreCase(region);

        String sql = filterRegion ? """
                SELECT
                    time_bucket(CAST(? AS INTERVAL), time) AS bucket,
                    region,
                    COALESCE(PERCENTILE_CONT(0.50) WITHIN GROUP (ORDER BY total_ms), 0)::INT AS p50,
                    COALESCE(PERCENTILE_CONT(0.95) WITHIN GROUP (ORDER BY total_ms), 0)::INT AS p95,
                    COALESCE(PERCENTILE_CONT(0.99) WITHIN GROUP (ORDER BY total_ms), 0)::INT AS p99,
                    COALESCE(AVG(total_ms), 0)::INT AS avg_ms,
                    COUNT(*) AS samples
                FROM check_results
                WHERE monitor_id = ?
                  AND region = ?
                  AND time >= NOW() - CAST(? AS INTERVAL)
                GROUP BY bucket, region
                ORDER BY bucket ASC
                """ : """
                SELECT
                    time_bucket(CAST(? AS INTERVAL), time) AS bucket,
                    'all' AS region,
                    COALESCE(PERCENTILE_CONT(0.50) WITHIN GROUP (ORDER BY total_ms), 0)::INT AS p50,
                    COALESCE(PERCENTILE_CONT(0.95) WITHIN GROUP (ORDER BY total_ms), 0)::INT AS p95,
                    COALESCE(PERCENTILE_CONT(0.99) WITHIN GROUP (ORDER BY total_ms), 0)::INT AS p99,
                    COALESCE(AVG(total_ms), 0)::INT AS avg_ms,
                    COUNT(*) AS samples
                FROM check_results
                WHERE monitor_id = ?
                  AND time >= NOW() - CAST(? AS INTERVAL)
                GROUP BY bucket
                ORDER BY bucket ASC
                """;

        Object[] params = filterRegion
                ? new Object[]{cfg.bucketInterval(), monitorId, region, cfg.lookbackInterval()}
                : new Object[]{cfg.bucketInterval(), monitorId, cfg.lookbackInterval()};

        return jdbcTemplate.query(sql, (rs, rowNum) -> new LatencyPercentilePoint(
                rs.getTimestamp("bucket").toInstant(),
                rs.getString("region"),
                rs.getInt("p50"),
                rs.getInt("p95"),
                rs.getInt("p99"),
                rs.getInt("avg_ms"),
                rs.getLong("samples")
        ), params);
    }

    public Map<String, List<LatencyPercentilePoint>> getRegionalLatencySeries(UUID monitorId, String range) {
        BucketConfig cfg = resolveBucketConfig(range);
        String sql = """
                SELECT
                    time_bucket(CAST(? AS INTERVAL), time) AS bucket,
                    region,
                    COALESCE(PERCENTILE_CONT(0.50) WITHIN GROUP (ORDER BY total_ms), 0)::INT AS p50,
                    COALESCE(PERCENTILE_CONT(0.95) WITHIN GROUP (ORDER BY total_ms), 0)::INT AS p95,
                    COALESCE(PERCENTILE_CONT(0.99) WITHIN GROUP (ORDER BY total_ms), 0)::INT AS p99,
                    COALESCE(AVG(total_ms), 0)::INT AS avg_ms,
                    COUNT(*) AS samples
                FROM check_results
                WHERE monitor_id = ?
                  AND time >= NOW() - CAST(? AS INTERVAL)
                GROUP BY bucket, region
                ORDER BY region ASC, bucket ASC
                """;

        Map<String, List<LatencyPercentilePoint>> grouped = new HashMap<>();
        jdbcTemplate.query(sql, rs -> {
            String reg = rs.getString("region");
            grouped.computeIfAbsent(reg, k -> new ArrayList<>()).add(new LatencyPercentilePoint(
                    rs.getTimestamp("bucket").toInstant(),
                    reg,
                    rs.getInt("p50"),
                    rs.getInt("p95"),
                    rs.getInt("p99"),
                    rs.getInt("avg_ms"),
                    rs.getLong("samples")
            ));
        }, cfg.bucketInterval(), monitorId, cfg.lookbackInterval());
        return grouped;
    }

    public LatencySummary getLatencySummary(UUID monitorId, String range) {
        BucketConfig cfg = resolveBucketConfig(range);
        String sql = """
                SELECT
                    COUNT(*) AS total_checks,
                    SUM(CASE WHEN is_up THEN 1 ELSE 0 END) AS up_checks,
                    COALESCE(PERCENTILE_CONT(0.50) WITHIN GROUP (ORDER BY total_ms), 0)::INT AS p50,
                    COALESCE(PERCENTILE_CONT(0.95) WITHIN GROUP (ORDER BY total_ms), 0)::INT AS p95,
                    COALESCE(PERCENTILE_CONT(0.99) WITHIN GROUP (ORDER BY total_ms), 0)::INT AS p99,
                    COALESCE(AVG(dns_ms), 0)::INT AS avg_dns,
                    COALESCE(AVG(tls_ms), 0)::INT AS avg_tls,
                    COALESCE(AVG(ttfb_ms), 0)::INT AS avg_ttfb,
                    COALESCE(AVG(total_ms), 0)::INT AS avg_total
                FROM check_results
                WHERE monitor_id = ?
                  AND time >= NOW() - CAST(? AS INTERVAL)
                """;

        return jdbcTemplate.queryForObject(sql, (rs, rowNum) -> {
            long total = rs.getLong("total_checks");
            long up = rs.getLong("up_checks");
            double uptime = total > 0 ? Math.round((up * 10000.0) / total) / 100.0 : 100.0;
            return new LatencySummary(
                    uptime,
                    rs.getInt("p50"),
                    rs.getInt("p95"),
                    rs.getInt("p99"),
                    rs.getInt("avg_dns"),
                    rs.getInt("avg_tls"),
                    rs.getInt("avg_ttfb"),
                    rs.getInt("avg_total"),
                    total
            );
        }, monitorId, cfg.lookbackInterval());
    }

    public List<RecentCheckRow> getRecentChecks(UUID monitorId, int limit) {
        int clamped = Math.max(1, Math.min(limit, 100));
        String sql = """
                SELECT time, region, status_code, dns_ms, tls_ms, ttfb_ms, total_ms, is_up, is_degraded, error_reason, ssl_days_remaining
                FROM check_results
                WHERE monitor_id = ?
                ORDER BY time DESC
                LIMIT ?
                """;
        return jdbcTemplate.query(sql, (rs, rowNum) -> {
            int sc = rs.getInt("status_code");
            Integer statusCode = rs.wasNull() ? null : sc;
            int ssl = rs.getInt("ssl_days_remaining");
            Integer sslDays = rs.wasNull() ? null : ssl;
            return new RecentCheckRow(
                    rs.getTimestamp("time").toInstant(),
                    rs.getString("region"),
                    statusCode,
                    rs.getInt("dns_ms"),
                    rs.getInt("tls_ms"),
                    rs.getInt("ttfb_ms"),
                    rs.getInt("total_ms"),
                    rs.getBoolean("is_up"),
                    rs.getBoolean("is_degraded"),
                    rs.getString("error_reason"),
                    sslDays
            );
        }, monitorId, clamped);
    }

    public void refreshContinuousAggregates() {
        try {
            jdbcTemplate.execute("CALL refresh_continuous_aggregate('check_results_daily', NOW() - INTERVAL '95 days', NOW() - INTERVAL '1 hour')");
            jdbcTemplate.execute("CALL refresh_continuous_aggregate('check_results_hourly', NOW() - INTERVAL '35 days', NOW() - INTERVAL '5 minutes')");
        } catch (Exception ignored) {
            // Best-effort refresh after demo seeding; TimescaleDB real-time aggregates still serve live rows.
        }
    }

    private BucketConfig resolveBucketConfig(String range) {
        if (range == null) return new BucketConfig("15 minutes", "24 hours");
        return switch (range.toLowerCase()) {
            case "1h" -> new BucketConfig("2 minutes", "1 hour");
            case "7d" -> new BucketConfig("2 hours", "7 days");
            case "30d" -> new BucketConfig("6 hours", "30 days");
            default -> new BucketConfig("30 minutes", "24 hours");
        };
    }

    private record BucketConfig(String bucketInterval, String lookbackInterval) {}
}
