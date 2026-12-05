package io.uptimepulse.controlplane.repository;

import io.uptimepulse.controlplane.domain.AlertDelivery;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.UUID;

public interface AlertDeliveryRepository extends JpaRepository<AlertDelivery, UUID> {
    List<AlertDelivery> findTop30ByAlertChannelIdOrderByDeliveredAtDesc(UUID alertChannelId);
}
