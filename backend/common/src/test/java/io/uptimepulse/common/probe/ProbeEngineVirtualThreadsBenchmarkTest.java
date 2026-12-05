package io.uptimepulse.common.probe;

import com.sun.net.httpserver.HttpServer;
import io.uptimepulse.common.model.MonitorProtocol;
import io.uptimepulse.common.model.ProbeJob;
import io.uptimepulse.common.model.ProbeResultEvent;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Reproducible concurrency benchmark comparing Java 21 Virtual Threads against a traditional
 * fixed platform thread pool when executing 500 concurrent I/O-bound HTTP health probes with
 * JSON body assertions.
 *
 * Run standalone:
 *   ./mvnw -pl common test -Dtest=ProbeEngineVirtualThreadsBenchmarkTest
 */
class ProbeEngineVirtualThreadsBenchmarkTest {

    private static final int TOTAL_PROBES = 500;
    private static final int SIMULATED_IO_DELAY_MS = 50;
    private static final byte[] OK_JSON = "{\"ok\":true,\"status\":\"healthy\"}".getBytes(StandardCharsets.UTF_8);

    private static HttpServer server;
    private static String endpointUrl;

    @BeforeAll
    static void startTargetServer() throws Exception {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 2048);
        server.setExecutor(Executors.newVirtualThreadPerTaskExecutor());
        server.createContext("/bench-health", exchange -> {
            try {
                Thread.sleep(SIMULATED_IO_DELAY_MS);
            } catch (InterruptedException ie) {
                Thread.currentThread().interrupt();
            }
            exchange.getResponseHeaders().add("Content-Type", "application/json");
            exchange.sendResponseHeaders(200, OK_JSON.length);
            try (OutputStream os = exchange.getResponseBody()) {
                os.write(OK_JSON);
            }
        });
        server.start();
        endpointUrl = "http://127.0.0.1:" + server.getAddress().getPort() + "/bench-health";
    }

    @AfterAll
    static void stopTargetServer() {
        if (server != null) {
            server.stop(0);
        }
    }

    @Test
    void virtualThreadsOutperformFixedPlatformPoolForConcurrentHttpProbes() throws Exception {
        ProbeEngine engine = new ProbeEngine(0, false);
        ProbeJob job = new ProbeJob(
                UUID.randomUUID(),
                UUID.randomUUID(),
                "acme-corp",
                "Benchmark Target",
                MonitorProtocol.HTTP,
                endpointUrl,
                "GET",
                Map.of(),
                30,
                5000,
                200,
                2000,
                null,
                "ok",
                "true",
                List.of("eu-central"),
                false
        );

        // Warm up JIT & HttpClient connection setup
        for (int i = 0; i < 20; i++) {
            assertThat(engine.execute(job, "eu-central").up()).isTrue();
        }

        BenchmarkResult platformResult;
        try (ExecutorService fixedPool = Executors.newFixedThreadPool(16)) {
            platformResult = runBatch("Fixed Platform Pool (16 threads)", engine, job, fixedPool, TOTAL_PROBES);
        }

        BenchmarkResult virtualResult;
        try (ExecutorService vtPool = Executors.newVirtualThreadPerTaskExecutor()) {
            virtualResult = runBatch("Java 21 Virtual Threads", engine, job, vtPool, TOTAL_PROBES);
        }

        double speedup = virtualResult.probesPerSec() / Math.max(1.0, platformResult.probesPerSec());

        System.out.println("\n================ UptimePulse Probe Concurrency Benchmark ================");
        System.out.printf("Workload: %d concurrent HTTP+JSON probes (%dms target I/O latency)%n", TOTAL_PROBES, SIMULATED_IO_DELAY_MS);
        System.out.printf("| %-34s | %8s | %12s | %6s | %6s | %6s | %8s |%n",
                "Executor", "Wall ms", "Probes/sec", "p50ms", "p95ms", "p99ms", "Heap MB");
        printRow(platformResult);
        printRow(virtualResult);
        System.out.printf("Speedup (Virtual Threads vs 16 Platform Threads): %.2fx%n", speedup);
        System.out.println("=========================================================================\n");

        assertThat(platformResult.successCount()).isEqualTo(TOTAL_PROBES);
        assertThat(virtualResult.successCount()).isEqualTo(TOTAL_PROBES);
        assertThat(virtualResult.probesPerSec()).isGreaterThan(platformResult.probesPerSec() * 1.5);
    }

    private BenchmarkResult runBatch(
            String label,
            ProbeEngine engine,
            ProbeJob job,
            ExecutorService executor,
            int count
    ) throws Exception {
        List<Callable<ProbeResultEvent>> tasks = new ArrayList<>(count);
        for (int i = 0; i < count; i++) {
            tasks.add(() -> engine.execute(job, "eu-central"));
        }

        long startNs = System.nanoTime();
        List<Future<ProbeResultEvent>> futures = executor.invokeAll(tasks);
        int[] latencies = new int[count];
        int ok = 0;
        for (int i = 0; i < count; i++) {
            ProbeResultEvent ev = futures.get(i).get();
            if (ev.up()) ok++;
            latencies[i] = ev.totalMs();
        }
        long elapsedMs = Math.max(1, (System.nanoTime() - startNs) / 1_000_000L);
        Arrays.sort(latencies);

        double throughput = (count * 1000.0) / elapsedMs;
        Runtime rt = Runtime.getRuntime();
        long heapUsedMb = (rt.totalMemory() - rt.freeMemory()) / (1024 * 1024);

        return new BenchmarkResult(
                label,
                elapsedMs,
                throughput,
                ok,
                percentile(latencies, 0.50),
                percentile(latencies, 0.95),
                percentile(latencies, 0.99),
                heapUsedMb
        );
    }

    private static int percentile(int[] sorted, double p) {
        int idx = Math.min(sorted.length - 1, Math.max(0, (int) Math.ceil(p * sorted.length) - 1));
        return sorted[idx];
    }

    private static void printRow(BenchmarkResult r) {
        System.out.printf("| %-34s | %8d | %12.1f | %6d | %6d | %6d | %8d |%n",
                r.label(), r.elapsedMs(), r.probesPerSec(), r.p50Ms(), r.p95Ms(), r.p99Ms(), r.heapUsedMb());
    }

    private record BenchmarkResult(
            String label,
            long elapsedMs,
            double probesPerSec,
            int successCount,
            int p50Ms,
            int p95Ms,
            int p99Ms,
            long heapUsedMb
    ) {}
}
