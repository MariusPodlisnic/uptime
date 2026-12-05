package io.uptimepulse.controlplane.config;

import io.uptimepulse.common.redis.DistributedScheduler;
import io.uptimepulse.common.redis.RedisKeys;
import io.uptimepulse.controlplane.service.SseHubService;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.data.redis.connection.RedisConnectionFactory;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.listener.ChannelTopic;
import org.springframework.data.redis.listener.RedisMessageListenerContainer;
import tools.jackson.databind.json.JsonMapper;

@Configuration
public class RedisConfig {

    @Bean
    public DistributedScheduler distributedScheduler(StringRedisTemplate redisTemplate, JsonMapper jsonMapper) {
        return new DistributedScheduler(redisTemplate, jsonMapper);
    }

    @Bean
    public RedisMessageListenerContainer redisMessageListenerContainer(
            RedisConnectionFactory connectionFactory,
            SseHubService sseHubService
    ) {
        RedisMessageListenerContainer container = new RedisMessageListenerContainer();
        container.setConnectionFactory(connectionFactory);
        container.addMessageListener(
                (message, pattern) -> sseHubService.onRedisPubSubMessage(new String(message.getBody())),
                new ChannelTopic(RedisKeys.LIVE_EVENTS_CHANNEL)
        );
        return container;
    }
}
