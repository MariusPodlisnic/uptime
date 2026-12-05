package io.uptimepulse.common.probe;

import javax.net.ssl.SNIHostName;
import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLParameters;
import javax.net.ssl.SSLSession;
import javax.net.ssl.SSLSocket;
import javax.net.ssl.SSLSocketFactory;
import javax.net.ssl.TrustManager;
import javax.net.ssl.X509TrustManager;
import java.net.InetSocketAddress;
import java.security.SecureRandom;
import java.security.cert.Certificate;
import java.security.cert.X509Certificate;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;

public class SslCertificateInspector {

    public record SslInspectionResult(
            int tlsMs,
            Integer daysRemaining,
            String subject,
            String issuer,
            boolean expired,
            String error
    ) {}

    private static final SSLSocketFactory PERMISSIVE_INSPECTION_FACTORY = buildPermissiveFactory();

    public SslInspectionResult inspect(String host, int port, int timeoutMs) {
        long startNs = System.nanoTime();
        try {
            SSLSocketFactory factory = PERMISSIVE_INSPECTION_FACTORY;
            try (SSLSocket socket = (SSLSocket) factory.createSocket()) {
                socket.connect(new InetSocketAddress(host, port), timeoutMs);
                socket.setSoTimeout(timeoutMs);

                SSLParameters params = socket.getSSLParameters();
                if (!isIpAddress(host)) {
                    params.setServerNames(List.of(new SNIHostName(host)));
                }
                socket.setSSLParameters(params);
                socket.startHandshake();

                int tlsMs = (int) Math.max(1, (System.nanoTime() - startNs) / 1_000_000L);
                SSLSession session = socket.getSession();
                Certificate[] peerCertificates = session.getPeerCertificates();
                if (peerCertificates.length > 0 && peerCertificates[0] instanceof X509Certificate x509) {
                    Instant notAfter = x509.getNotAfter().toInstant();
                    Instant now = Instant.now();
                    int daysRemaining = (int) ChronoUnit.DAYS.between(now, notAfter);
                    boolean expired = now.isAfter(notAfter);
                    String subject = x509.getSubjectX500Principal().getName();
                    String issuer = x509.getIssuerX500Principal().getName();
                    return new SslInspectionResult(tlsMs, daysRemaining, subject, issuer, expired, null);
                }
                return new SslInspectionResult(tlsMs, null, null, null, false, null);
            }
        } catch (Exception ex) {
            int tlsMs = (int) Math.max(0, (System.nanoTime() - startNs) / 1_000_000L);
            return new SslInspectionResult(tlsMs, null, null, null, false, "TLS handshake failed: " + ex.getMessage());
        }
    }

    private static boolean isIpAddress(String host) {
        return host.matches("^[0-9.]+$") || host.contains(":");
    }

    private static SSLSocketFactory buildPermissiveFactory() {
        try {
            TrustManager[] trustAll = new TrustManager[]{
                    new X509TrustManager() {
                        @Override
                        public void checkClientTrusted(X509Certificate[] chain, String authType) {}

                        @Override
                        public void checkServerTrusted(X509Certificate[] chain, String authType) {}

                        @Override
                        public X509Certificate[] getAcceptedIssuers() {
                            return new X509Certificate[0];
                        }
                    }
            };
            SSLContext ctx = SSLContext.getInstance("TLS");
            ctx.init(null, trustAll, new SecureRandom());
            return ctx.getSocketFactory();
        } catch (Exception e) {
            return (SSLSocketFactory) SSLSocketFactory.getDefault();
        }
    }
}
