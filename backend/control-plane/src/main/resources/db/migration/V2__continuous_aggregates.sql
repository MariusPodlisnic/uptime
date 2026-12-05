CREATE MATERIALIZED VIEW IF NOT EXISTS check_results_daily
WITH (timescaledb.continuous) AS
SELECT
    time_bucket('1 day', time) AS day_bucket,
    monitor_id,
    COUNT(*) AS total_checks,
    SUM(CASE WHEN is_up THEN 1 ELSE 0 END) AS up_checks,
    SUM(CASE WHEN is_degraded THEN 1 ELSE 0 END) AS degraded_checks,
    AVG(total_ms)::INT AS avg_ms,
    MAX(total_ms)::INT AS max_ms
FROM check_results
GROUP BY day_bucket, monitor_id
WITH NO DATA;

SELECT add_continuous_aggregate_policy(
    'check_results_daily',
    start_offset => INTERVAL '95 days',
    end_offset => INTERVAL '1 hour',
    schedule_interval => INTERVAL '15 minutes',
    if_not_exists => TRUE
);

CREATE MATERIALIZED VIEW IF NOT EXISTS check_results_hourly
WITH (timescaledb.continuous) AS
SELECT
    time_bucket('1 hour', time) AS hour_bucket,
    monitor_id,
    region,
    COUNT(*) AS total_checks,
    SUM(CASE WHEN is_up THEN 1 ELSE 0 END) AS up_checks,
    SUM(CASE WHEN is_degraded THEN 1 ELSE 0 END) AS degraded_checks,
    AVG(total_ms)::INT AS avg_ms,
    MAX(total_ms)::INT AS max_ms
FROM check_results
GROUP BY hour_bucket, monitor_id, region
WITH NO DATA;

SELECT add_continuous_aggregate_policy(
    'check_results_hourly',
    start_offset => INTERVAL '35 days',
    end_offset => INTERVAL '5 minutes',
    schedule_interval => INTERVAL '5 minutes',
    if_not_exists => TRUE
);
