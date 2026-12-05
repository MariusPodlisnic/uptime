package io.uptimepulse.worker;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.scheduling.annotation.EnableScheduling;

@SpringBootApplication
@EnableScheduling
@EnableConfigurationProperties(WorkerProperties.class)
public class ProbeWorkerApplication {

    public static void main(String[] args) {
        SpringApplication.run(ProbeWorkerApplication.class, args);
    }
}
