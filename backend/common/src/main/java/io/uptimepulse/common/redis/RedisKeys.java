package io.uptimepulse.common.redis;

public final class RedisKeys {

    private RedisKeys() {}

    public static final String MONITOR_JOBS_HASH = "uptimepulse:jobs";
    public static final String RESULTS_QUEUE_LIST = "uptimepulse:results:queue";
    public static final String LIVE_EVENTS_CHANNEL = "uptimepulse:live-events";
    public static final String WORKER_HEARTBEAT_PREFIX = "uptimepulse:worker:hb:";

    public static String scheduleZset(String region) {
        return "uptimepulse:schedule:" + region;
    }

    public static String workerHeartbeat(String region) {
        return WORKER_HEARTBEAT_PREFIX + region;
    }
}
