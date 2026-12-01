package com.attendsmart.security;

import com.attendsmart.model.ClassSession;
import jakarta.enterprise.context.ApplicationScoped;
import org.bson.types.ObjectId;
import org.eclipse.microprofile.config.inject.ConfigProperty;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.Arrays;
import java.util.Base64;
import java.util.Locale;

/**
 * Handles rotating QR code derivation/validation and HMAC-SHA256 signed short-lived tokens
 * (both {@code qrVerificationToken} and {@code faceMatchToken}).
 *
 * Rotating QR payload format:
 *   {@code ATTEND:<sessionId>:<bucket>:<base64url(HMAC-SHA256(qrSecret, sessionId + ":" + bucket)[0..16])>}
 */
@ApplicationScoped
public class QrSecurityService {

    private static final String HMAC_ALGORITHM = "HmacSHA256";
    private static final String QR_PREFIX = "ATTEND";
    private static final int QR_SIGNATURE_BYTES = 16; // 128-bit truncated HMAC (22 Base64URL chars)
    private static final int FACE_TOKEN_TTL_SECONDS = 300; // 5 minutes
    private static final SecureRandom SECURE_RANDOM = new SecureRandom();
    private static final Base64.Encoder B64_URL_ENC = Base64.getUrlEncoder().withoutPadding();
    private static final Base64.Decoder B64_URL_DEC = Base64.getUrlDecoder();

    @ConfigProperty(name = "attendsmart.qr.rotation-enabled", defaultValue = "true")
    boolean rotationEnabled;

    @ConfigProperty(name = "attendsmart.qr.step-seconds", defaultValue = "20")
    long stepSeconds;

    @ConfigProperty(name = "attendsmart.qr.grace-buckets", defaultValue = "1")
    long graceBuckets;

    @ConfigProperty(name = "attendsmart.qr.verification-token-ttl-seconds", defaultValue = "300")
    long verificationTokenTtlSeconds;

    @ConfigProperty(
            name = "attendsmart.token.hmac-secret",
            defaultValue = "attendsmart-dev-hmac-secret-change-in-production-2026"
    )
    String tokenHmacSecret;

    // ─── DTOs ────────────────────────────────────────────────────────────────

    public static class LiveQrResponse {
        public String sessionId;
        public String qrCodePayload;
        public boolean rotationEnabled;
        public long stepSeconds;
        public long graceBuckets;
        public long bucket;
        public Instant issuedAt;
        public Instant expiresAt;
        public long secondsRemaining;

        public LiveQrResponse(
                String sessionId,
                String qrCodePayload,
                boolean rotationEnabled,
                long stepSeconds,
                long graceBuckets,
                long bucket,
                Instant issuedAt,
                Instant expiresAt,
                long secondsRemaining
        ) {
            this.sessionId = sessionId;
            this.qrCodePayload = qrCodePayload;
            this.rotationEnabled = rotationEnabled;
            this.stepSeconds = stepSeconds;
            this.graceBuckets = graceBuckets;
            this.bucket = bucket;
            this.issuedAt = issuedAt;
            this.expiresAt = expiresAt;
            this.secondsRemaining = secondsRemaining;
        }
    }

    public enum QrValidationStatus {
        VALID,
        EXPIRED,
        INVALID,
        SESSION_INACTIVE
    }

    public static class QrValidationResult {
        public final QrValidationStatus status;
        public final ClassSession session;
        public final String message;

        private QrValidationResult(QrValidationStatus status, ClassSession session, String message) {
            this.status = status;
            this.session = session;
            this.message = message;
        }

        public static QrValidationResult valid(ClassSession session) {
            return new QrValidationResult(QrValidationStatus.VALID, session, null);
        }

        public static QrValidationResult error(QrValidationStatus status, String message) {
            return new QrValidationResult(status, null, message);
        }
    }

    public static class SignedToken {
        public final String token;
        public final Instant expiresAt;

        public SignedToken(String token, Instant expiresAt) {
            this.token = token;
            this.expiresAt = expiresAt;
        }
    }

    public static class VerifiedQrToken {
        public final String studentId;
        public final String sessionId;
        public final Instant issuedAt;
        public final Instant expiresAt;

        public VerifiedQrToken(String studentId, String sessionId, Instant issuedAt, Instant expiresAt) {
            this.studentId = studentId;
            this.sessionId = sessionId;
            this.issuedAt = issuedAt;
            this.expiresAt = expiresAt;
        }
    }

    // ─── Configuration Helpers ───────────────────────────────────────────────

    public boolean isRotationEnabled() {
        return rotationEnabled;
    }

    public long getEffectiveStepSeconds() {
        return Math.max(5L, stepSeconds);
    }

    public long getEffectiveGraceBuckets() {
        return Math.max(0L, graceBuckets);
    }

    public long getEffectiveVerificationTtlSeconds() {
        return Math.max(60L, verificationTokenTtlSeconds);
    }

    // ─── Per-Session Secret ──────────────────────────────────────────────────

    public String generateSessionSecret() {
        byte[] bytes = new byte[32];
        SECURE_RANDOM.nextBytes(bytes);
        return B64_URL_ENC.encodeToString(bytes);
    }

    /**
     * Ensures an existing session (e.g., seeded or pre-migration) has a persisted {@code qrSecret}.
     */
    public String ensureSessionSecret(ClassSession session) {
        if (session.qrSecret == null || session.qrSecret.isBlank()) {
            session.qrSecret = generateSessionSecret();
            session.update();
        }
        return session.qrSecret;
    }

    // ─── Rotating QR Generation & Validation ─────────────────────────────────

    public LiveQrResponse generateLiveQr(ClassSession session) {
        Instant now = Instant.now();
        String sessionId = session.id.toString();

        if (!rotationEnabled) {
            return new LiveQrResponse(
                    sessionId,
                    session.qrCodePayload,
                    false,
                    0,
                    0,
                    0,
                    now,
                    session.expiresAt,
                    0
            );
        }

        String secret = ensureSessionSecret(session);
        long step = getEffectiveStepSeconds();
        long bucket = Math.floorDiv(now.getEpochSecond(), step);
        String payload = buildRotatingPayload(secret, sessionId, bucket);
        Instant bucketExpiresAt = Instant.ofEpochSecond((bucket + 1) * step);
        long secondsRemaining = Math.max(1L, bucketExpiresAt.getEpochSecond() - now.getEpochSecond());

        return new LiveQrResponse(
                sessionId,
                payload,
                true,
                step,
                getEffectiveGraceBuckets(),
                bucket,
                now,
                bucketExpiresAt,
                secondsRemaining
        );
    }

    public String buildRotatingPayload(String qrSecret, String sessionId, long bucket) {
        byte[] sig = computeQrSignature(qrSecret, sessionId, bucket);
        return QR_PREFIX + ":" + sessionId + ":" + bucket + ":" + B64_URL_ENC.encodeToString(sig);
    }

    /**
     * Validates a raw QR code string scanned by a student.
     *
     * When {@code attendsmart.qr.rotation-enabled=true}:
     *   - Parses {@code ATTEND:<sessionId>:<bucket>:<sig>}
     *   - Verifies HMAC-SHA256 in constant time
     *   - Accepts {@code currentBucket} through {@code currentBucket - graceBuckets}
     *   - Distinguishes expired signed QR codes ({@link QrValidationStatus#EXPIRED}) from invalid ones
     *
     * When {@code attendsmart.qr.rotation-enabled=false}:
     *   - Accepts static {@code ClassSession.qrCodePayload} (and also accepts a valid rotating QR if provided)
     */
    public QrValidationResult validateScannedQr(String rawPayload) {
        if (rawPayload == null || rawPayload.isBlank()) {
            return QrValidationResult.error(QrValidationStatus.INVALID, "QR code payload is required.");
        }

        String trimmed = rawPayload.trim();
        boolean looksRotating = trimmed.startsWith(QR_PREFIX + ":");

        if (rotationEnabled || looksRotating) {
            if (!looksRotating) {
                return QrValidationResult.error(
                        QrValidationStatus.INVALID,
                        "Invalid QR code. Please scan the live rotating QR code displayed by your lecturer."
                );
            }

            String[] parts = trimmed.split(":");
            if (parts.length != 4 || !QR_PREFIX.equals(parts[0])) {
                return QrValidationResult.error(
                        QrValidationStatus.INVALID,
                        "Malformed QR code. Please scan the live QR code displayed by your lecturer."
                );
            }

            String sessionId = parts[1];
            long bucket;
            byte[] providedSig;
            ObjectId objectId;
            try {
                objectId = new ObjectId(sessionId);
                bucket = Long.parseLong(parts[2]);
                providedSig = B64_URL_DEC.decode(parts[3]);
            } catch (IllegalArgumentException e) {
                return QrValidationResult.error(
                        QrValidationStatus.INVALID,
                        "Unrecognized QR code format. Please scan the lecturer's current QR code."
                );
            }

            ClassSession session = ClassSession.findById(objectId);
            if (session == null || !ClassSession.isSessionLive(session)) {
                return QrValidationResult.error(
                        QrValidationStatus.SESSION_INACTIVE,
                        "This class session is no longer active. Please scan an active class session."
                );
            }

            if (session.qrSecret == null || session.qrSecret.isBlank()) {
                return QrValidationResult.error(
                        QrValidationStatus.INVALID,
                        "Session QR secret is not initialized. Ask your lecturer to refresh the QR display."
                );
            }

            byte[] expectedSig = computeQrSignature(session.qrSecret, sessionId, bucket);
            if (!MessageDigest.isEqual(expectedSig, providedSig)) {
                return QrValidationResult.error(
                        QrValidationStatus.INVALID,
                        "Invalid QR code signature. Please scan the live QR code on the lecturer's screen."
                );
            }

            long currentBucket = Math.floorDiv(Instant.now().getEpochSecond(), getEffectiveStepSeconds());
            long minAllowedBucket = currentBucket - getEffectiveGraceBuckets();

            if (bucket < minAllowedBucket) {
                return QrValidationResult.error(
                        QrValidationStatus.EXPIRED,
                        "This QR code has expired. Please scan the current QR code on the lecturer's screen."
                );
            }
            if (bucket > currentBucket) {
                return QrValidationResult.error(
                        QrValidationStatus.INVALID,
                        "This QR code is not valid yet. Please scan the live QR code on the lecturer's screen."
                );
            }

            return QrValidationResult.valid(session);
        }

        // Static dev fallback (only reachable when attendsmart.qr.rotation-enabled=false)
        ClassSession session = ClassSession.findActiveByQrPayload(trimmed);
        if (session == null) {
            return QrValidationResult.error(
                    QrValidationStatus.SESSION_INACTIVE,
                    "No active session matches that QR code. Please scan an active class session."
            );
        }
        return QrValidationResult.valid(session);
    }

    // ─── Signed qrVerificationToken ──────────────────────────────────────────

    /**
     * Issues a short-lived HMAC-SHA256 signed token proving that {@code studentId}
     * successfully scanned a fresh QR code for {@code sessionId}.
     */
    public SignedToken issueQrVerificationToken(String studentId, String sessionId) {
        Instant now = Instant.now();
        Instant expiresAt = now.plusSeconds(getEffectiveVerificationTtlSeconds());
        String payload = "qr|" + studentId + "|" + sessionId + "|" + now.getEpochSecond() + "|" + expiresAt.getEpochSecond();
        return new SignedToken(signToken(payload), expiresAt);
    }

    public VerifiedQrToken verifyQrVerificationToken(String token, String expectedStudentId) {
        String payload = verifyAndExtractTokenPayload(token);
        if (payload == null) {
            return null;
        }
        String[] parts = payload.split("\\|");
        if (parts.length != 5 || !"qr".equals(parts[0])) {
            return null;
        }

        String tokenStudentId = parts[1];
        String sessionId = parts[2];
        if (!tokenStudentId.equals(expectedStudentId) || sessionId.isBlank()) {
            return null;
        }

        try {
            long issuedEpoch = Long.parseLong(parts[3]);
            long expiryEpoch = Long.parseLong(parts[4]);
            if (Instant.now().getEpochSecond() > expiryEpoch) {
                return null;
            }
            return new VerifiedQrToken(
                    tokenStudentId,
                    sessionId,
                    Instant.ofEpochSecond(issuedEpoch),
                    Instant.ofEpochSecond(expiryEpoch)
            );
        } catch (NumberFormatException e) {
            return null;
        }
    }

    // ─── Signed faceMatchToken ───────────────────────────────────────────────

    /**
     * Issues a short-lived HMAC-SHA256 signed token proving that {@code studentId}
     * passed {@code /api/attendance/verify-face}.
     */
    public String issueFaceMatchToken(String studentId, double score) {
        long expiryEpoch = Instant.now().plusSeconds(FACE_TOKEN_TTL_SECONDS).getEpochSecond();
        String payload = "face|" + studentId + "|" + String.format(Locale.US, "%.4f", score) + "|" + expiryEpoch;
        return signToken(payload);
    }

    public boolean verifyFaceMatchToken(String token, String expectedStudentId) {
        String payload = verifyAndExtractTokenPayload(token);
        if (payload == null) {
            return false;
        }
        String[] parts = payload.split("\\|");
        if (parts.length != 4 || !"face".equals(parts[0])) {
            return false;
        }
        if (!parts[1].equals(expectedStudentId)) {
            return false;
        }
        try {
            long expiryEpoch = Long.parseLong(parts[3]);
            return Instant.now().getEpochSecond() <= expiryEpoch;
        } catch (NumberFormatException e) {
            return false;
        }
    }

    // ─── Low-level HMAC Primitives ───────────────────────────────────────────

    private byte[] computeQrSignature(String qrSecret, String sessionId, long bucket) {
        byte[] fullMac = hmacSha256(
                qrSecret.getBytes(StandardCharsets.UTF_8),
                (sessionId + ":" + bucket).getBytes(StandardCharsets.UTF_8)
        );
        return Arrays.copyOf(fullMac, QR_SIGNATURE_BYTES);
    }

    private String signToken(String rawPayload) {
        String encodedPayload = B64_URL_ENC.encodeToString(rawPayload.getBytes(StandardCharsets.UTF_8));
        byte[] mac = hmacSha256(
                tokenHmacSecret.getBytes(StandardCharsets.UTF_8),
                encodedPayload.getBytes(StandardCharsets.UTF_8)
        );
        return encodedPayload + "." + B64_URL_ENC.encodeToString(mac);
    }

    private String verifyAndExtractTokenPayload(String token) {
        if (token == null || token.isBlank()) {
            return null;
        }
        int dotIdx = token.indexOf('.');
        if (dotIdx <= 0 || dotIdx != token.lastIndexOf('.') || dotIdx == token.length() - 1) {
            return null;
        }

        String encodedPayload = token.substring(0, dotIdx);
        String encodedSig = token.substring(dotIdx + 1);
        byte[] providedSig;
        try {
            providedSig = B64_URL_DEC.decode(encodedSig);
        } catch (IllegalArgumentException e) {
            return null;
        }

        byte[] expectedSig = hmacSha256(
                tokenHmacSecret.getBytes(StandardCharsets.UTF_8),
                encodedPayload.getBytes(StandardCharsets.UTF_8)
        );

        if (!MessageDigest.isEqual(expectedSig, providedSig)) {
            return null;
        }

        try {
            return new String(B64_URL_DEC.decode(encodedPayload), StandardCharsets.UTF_8);
        } catch (IllegalArgumentException e) {
            return null;
        }
    }

    private byte[] hmacSha256(byte[] key, byte[] message) {
        try {
            Mac mac = Mac.getInstance(HMAC_ALGORITHM);
            mac.init(new SecretKeySpec(key, HMAC_ALGORITHM));
            return mac.doFinal(message);
        } catch (Exception e) {
            throw new IllegalStateException("Failed to compute HMAC-SHA256", e);
        }
    }
}
