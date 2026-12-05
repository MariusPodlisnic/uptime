package io.uptimepulse.common.security;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class HmacSignerTest {

    @Test
    void shouldSignAndVerifyPayload() {
        String payload = "{\"event\":\"incident.opened\",\"monitor\":\"Checkout API\"}";
        String secret = "whsec_uptimepulse_test_123";

        String signature = HmacSigner.sign(payload, secret);

        assertThat(signature).startsWith("sha256=");
        assertThat(HmacSigner.verify(payload, secret, signature)).isTrue();
        assertThat(HmacSigner.verify(payload + " ", secret, signature)).isFalse();
        assertThat(HmacSigner.verify(payload, "wrong-secret", signature)).isFalse();
    }
}
