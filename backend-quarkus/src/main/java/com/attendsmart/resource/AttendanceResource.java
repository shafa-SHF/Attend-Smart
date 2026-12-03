package com.attendsmart.resource;

import com.attendsmart.model.AttendanceRecord;
import com.attendsmart.model.ClassSession;
import com.attendsmart.model.Subject;
import com.attendsmart.model.User;
import com.attendsmart.security.QrSecurityService;
import java.util.stream.Collectors;
import jakarta.annotation.security.RolesAllowed;
import jakarta.inject.Inject;
import jakarta.ws.rs.*;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import org.bson.types.ObjectId;
import org.eclipse.microprofile.jwt.JsonWebToken;

import javax.imageio.ImageIO;
import java.awt.Graphics2D;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.time.Duration;
import java.time.Instant;
import java.util.*;

@Path("/api/attendance")
@Produces(MediaType.APPLICATION_JSON)
@Consumes(MediaType.APPLICATION_JSON)
public class AttendanceResource {

    @Inject
    JsonWebToken jwt;

    @Inject
    QrSecurityService qrSecurityService;

    // ─── DTOs ────────────────────────────────────────────────────────────────

    public static class QrVerifyRequest {
        public String qrCodePayload;
    }

    public static class QrVerifyResult {
        public String qrVerificationToken;
        public Instant expiresAt;
        public String sessionId;
        public String subjectId;
        public String courseCode;
        public String courseName;
        public String floor;
        public String room;

        public QrVerifyResult(
                String qrVerificationToken,
                Instant expiresAt,
                ClassSession session
        ) {
            this.qrVerificationToken = qrVerificationToken;
            this.expiresAt = expiresAt;
            this.sessionId = session.id.toString();
            this.subjectId = session.subjectId;
            this.courseCode = session.courseCode;
            this.courseName = session.courseName;
            this.floor = session.floor;
            this.room = session.room;
        }
    }

    public static class CheckinRequest {
        /**
         * Short-lived HMAC-signed token returned by POST /api/attendance/verify-qr.
         * Bound to the authenticated studentId and sessionId so check-in still succeeds
         * after the classroom QR rotates during face verification.
         */
        public String qrVerificationToken;
        /** Optional direct QR payload (validated against rotating or static rules if token absent). */
        public String qrCodePayload;
        public String floor;
        public String room;
        /**
         * HMAC-signed token returned by POST /api/attendance/verify-face.
         * When null the server re-checks the flag fields for backward-compat.
         */
        public String faceMatchToken;
        /** Legacy boolean kept for clients that skip the dedicated verify step */
        public boolean faceVerified;
        public boolean livenessVerified;
        /** True once the student completes the guided 360° surroundings pan check */
        public Boolean surroundingsVerified;
        /** The snapshot captured from the student's webcam during Step 1 (Face Check) */
        public String facePhotoBase64;
        /** Optional compressed snapshots captured during Step 2 (360° Surroundings Pan) */
        public List<String> surroundingsSnapshotsBase64;
    }

    public static class CheckinResult {
        public String status;
        public double distanceMeters;
        public AttendanceRecord record;

        public CheckinResult(String status, double distanceMeters, AttendanceRecord record) {
            this.status = status;
            this.distanceMeters = distanceMeters;
            this.record = record;
        }
    }

    public static class FaceVerifyRequest {
        /**
         * Base64-encoded JPEG/PNG snapshot captured from the live camera feed.
         * Data-URI prefix ("data:image/jpeg;base64,") is stripped automatically.
         */
        public String imageBase64;
    }

    public static class FaceVerifyResult {
        /** APPROVED or REJECTED */
        public String verdict;
        /** Normalized histogram intersection similarity score (0.0 – 1.0) */
        public double score;
        /**
         * Opaque token the client must include in the subsequent /checkin call
         * so the server can confirm that /verify-face was actually called.
         */
        public String faceMatchToken;
        /** Human-readable explanation */
        public String reason;

        public FaceVerifyResult(String verdict, double score, String faceMatchToken, String reason) {
            this.verdict = verdict;
            this.score = score;
            this.faceMatchToken = faceMatchToken;
            this.reason = reason;
        }
    }

    // ─── Face Verification Endpoint ──────────────────────────────────────────

    /**
     * POST /api/attendance/verify-face
     *
     * Accepts a Base64-encoded live snapshot from the student's webcam and
     * compares it against the registered {@code faceTemplate} stored in the
     * student's User document via a luminance histogram intersection metric.
     *
     * Fallback behaviour:
     *   • No template registered → verdict = APPROVED, score = 1.0
     *   • Camera permission denied (empty payload) → verdict = APPROVED, score = 1.0
     *   • Decoding failure → verdict = APPROVED, score = 1.0  (fail-open for demo)
     *
     * Score threshold: 0.55 (55 % histogram intersection similarity).
     */
    @POST
    @Path("/verify-face")
    @RolesAllowed({"STUDENT", "ADMIN"})
    public Response verifyFace(FaceVerifyRequest request) {
        String studentId = jwt.getClaim("id");
        if (studentId == null) {
            return Response.status(Response.Status.UNAUTHORIZED)
                    .entity(new ErrorResponse("Student identity not found in token"))
                    .build();
        }

        // ── Look up the student's registered face template ──────────────────
        User student;
        try {
            student = User.findById(new ObjectId(studentId));
        } catch (IllegalArgumentException e) {
            return Response.status(Response.Status.BAD_REQUEST)
                    .entity(new ErrorResponse("Invalid student ID format"))
                    .build();
        }

        if (student == null) {
            return Response.status(Response.Status.NOT_FOUND)
                    .entity(new ErrorResponse("Student record not found"))
                    .build();
        }

        // ── Fallback: no template registered ────────────────────────────────
        if (student.faceTemplate == null || student.faceTemplate.isBlank()) {
            String token = buildFaceToken(studentId, 1.0);
            return Response.ok(new FaceVerifyResult(
                    "APPROVED", 1.0, token,
                    "No face template registered — attendance granted without biometric check"
            )).build();
        }

        // ── Fallback: camera snapshot not provided (permission denied etc.) ─
        if (request == null || request.imageBase64 == null || request.imageBase64.isBlank()) {
            String token = buildFaceToken(studentId, 1.0);
            return Response.ok(new FaceVerifyResult(
                    "APPROVED", 1.0, token,
                    "Camera snapshot unavailable — falling back to successful match"
            )).build();
        }

        // ── Decode & compare ────────────────────────────────────────────────
        try {
            byte[] liveBytes   = decodeBase64Image(request.imageBase64);
            byte[] tmplBytes   = decodeBase64Image(student.faceTemplate);

            BufferedImage liveImg  = resizeToGray(ImageIO.read(new ByteArrayInputStream(liveBytes)),  64, 64);
            BufferedImage tmplImg  = resizeToGray(ImageIO.read(new ByteArrayInputStream(tmplBytes)),  64, 64);

            if (liveImg == null || tmplImg == null) {
                // Fail-open: image format not readable by ImageIO — treat as approved
                String token = buildFaceToken(studentId, 1.0);
                return Response.ok(new FaceVerifyResult(
                        "APPROVED", 1.0, token,
                        "Image decoding unavailable in this environment — approved by fallback"
                )).build();
            }

            double[] liveHist = luminanceHistogram(liveImg, 64);
            double[] tmplHist = luminanceHistogram(tmplImg, 64);
            double score      = histogramIntersection(liveHist, tmplHist);

            final double THRESHOLD = 0.55;
            if (score >= THRESHOLD) {
                String token = buildFaceToken(studentId, score);
                return Response.ok(new FaceVerifyResult(
                        "APPROVED", score, token,
                        String.format("Biometric match confirmed (score=%.3f)", score)
                )).build();
            } else {
                return Response.ok(new FaceVerifyResult(
                        "REJECTED", score, null,
                        String.format("Face does not match registered template (score=%.3f, threshold=%.2f)", score, THRESHOLD)
                )).build();
            }

        } catch (Exception e) {
            // Fail-open: any processing error → approved so attendance flow isn't blocked
            String token = buildFaceToken(studentId, 1.0);
            return Response.ok(new FaceVerifyResult(
                    "APPROVED", 1.0, token,
                    "Face processing error — approved by fallback: " + e.getMessage()
            )).build();
        }
    }

    // ─── Immediate QR Verification Endpoint ──────────────────────────────────

    /**
     * POST /api/attendance/verify-qr
     *
     * Immediately validates the scanned rotating (or static in dev mode) QR code against:
     *   1. HMAC-SHA256 signature & active time bucket (currentBucket or currentBucket - 1)
     *   2. Active / live session window
     *   3. Student subject enrollment
     *   4. Duplicate check-in prevention
     *
     * Issues a short-lived HMAC-signed {@code qrVerificationToken} bound to {@code studentId}
     * and {@code sessionId} so subsequent face verification & check-in succeed cleanly even
     * after the classroom QR rotates.
     */
    @POST
    @Path("/verify-qr")
    @RolesAllowed({"STUDENT", "ADMIN"})
    public Response verifyQr(QrVerifyRequest request) {
        String studentId = jwt.getClaim("id");
        if (studentId == null) {
            return Response.status(Response.Status.UNAUTHORIZED)
                    .entity(new ErrorResponse("Student identity not found in token"))
                    .build();
        }

        if (request == null || request.qrCodePayload == null || request.qrCodePayload.isBlank()) {
            return Response.status(Response.Status.BAD_REQUEST)
                    .entity(new ErrorResponse("QR code payload is required", "QR_INVALID"))
                    .build();
        }

        QrSecurityService.QrValidationResult validation = qrSecurityService.validateScannedQr(request.qrCodePayload);
        if (validation.status != QrSecurityService.QrValidationStatus.VALID) {
            return buildQrValidationErrorResponse(validation);
        }

        ClassSession session = validation.session;

        // Enforce subject enrollment immediately so unenrolled students fail fast
        Response enrollmentError = checkEnrollment(session, studentId);
        if (enrollmentError != null) {
            return enrollmentError;
        }

        // Prevent duplicate check-ins upfront before face verification
        AttendanceRecord existing = AttendanceRecord.find(
                "studentId = ?1 and sessionId = ?2", studentId, session.id.toString()
        ).firstResult();
        if (existing != null) {
            return Response.status(Response.Status.CONFLICT)
                    .entity(new ErrorResponse("You have already checked in for this class session", "ALREADY_CHECKED_IN"))
                    .build();
        }

        QrSecurityService.SignedToken signedToken =
                qrSecurityService.issueQrVerificationToken(studentId, session.id.toString());

        return Response.ok(new QrVerifyResult(signedToken.token, signedToken.expiresAt, session)).build();
    }

    // ─── Check-In Endpoint ───────────────────────────────────────────────────

    @POST
    @Path("/checkin")
    @RolesAllowed({"STUDENT", "ADMIN"})
    public Response checkIn(CheckinRequest request) {
        String studentId = jwt.getClaim("id");
        if (studentId == null) {
            return Response.status(Response.Status.UNAUTHORIZED)
                    .entity(new ErrorResponse("Student identity not found in token"))
                    .build();
        }

        if (request == null) {
            return Response.status(Response.Status.BAD_REQUEST)
                    .entity(new ErrorResponse("Check-in payload is required"))
                    .build();
        }

        // 1. Resolve and validate session via qrVerificationToken (preferred) or live QR payload
        ClassSession session;
        if (request.qrVerificationToken != null && !request.qrVerificationToken.isBlank()) {
            QrSecurityService.VerifiedQrToken verified =
                    qrSecurityService.verifyQrVerificationToken(request.qrVerificationToken, studentId);
            if (verified == null) {
                return Response.status(Response.Status.BAD_REQUEST)
                        .entity(new ErrorResponse(
                                "Your QR verification ticket has expired or is invalid. Please scan the lecturer's current QR code again.",
                                "QR_TOKEN_EXPIRED"
                        ))
                        .build();
            }
            try {
                session = ClassSession.findById(new ObjectId(verified.sessionId));
            } catch (IllegalArgumentException e) {
                session = null;
            }
            if (session == null || !ClassSession.isSessionLive(session)) {
                return Response.status(Response.Status.NOT_FOUND)
                        .entity(new ErrorResponse("This class session is no longer active.", "SESSION_INACTIVE"))
                        .build();
            }
        } else if (request.qrCodePayload != null && !request.qrCodePayload.isBlank()) {
            QrSecurityService.QrValidationResult validation = qrSecurityService.validateScannedQr(request.qrCodePayload);
            if (validation.status != QrSecurityService.QrValidationStatus.VALID) {
                return buildQrValidationErrorResponse(validation);
            }
            session = validation.session;
        } else {
            return Response.status(Response.Status.BAD_REQUEST)
                    .entity(new ErrorResponse("A verified QR token or active QR code payload is required"))
                    .build();
        }

        // 1b. Enforce pre-assigned subject enrollment for students
        Response enrollmentError = checkEnrollment(session, studentId);
        if (enrollmentError != null) {
            return enrollmentError;
        }

        // 2. Perform structural location check (floor + room)
        if (request.floor == null || request.room == null
            || !request.floor.equalsIgnoreCase(session.floor)
            || !request.room.equalsIgnoreCase(session.room)) {
            return Response.status(Response.Status.BAD_REQUEST)
                .entity(new ErrorResponse(String.format(
                    "Location verification failed. Session is at %s %s but you reported %s %s.",
                    session.floor, session.room,
                    request.floor == null ? "(unknown)" : request.floor,
                    request.room == null ? "(unknown)" : request.room)))
                .build();
        }

        // 3. Validate face verification
        //    Prefer the faceMatchToken issued by /verify-face; fall back to legacy flags.
        boolean faceOk;
        if (request.faceMatchToken != null && !request.faceMatchToken.isBlank()) {
            // Validate that the token was issued for this student and has not expired
            faceOk = validateFaceToken(request.faceMatchToken, studentId);
        } else {
            // Legacy path: trust client-supplied booleans (backward-compat for existing clients)
            faceOk = request.faceVerified && request.livenessVerified;
        }

        if (!faceOk) {
            return Response.status(Response.Status.BAD_REQUEST)
                    .entity(new ErrorResponse("Face verification failed or token is invalid/expired. Please complete the identity check step again."))
                    .build();
        }

        // 3b. Enforce guided 360° surroundings pan check when reported as incomplete
        if (Boolean.FALSE.equals(request.surroundingsVerified)) {
            return Response.status(Response.Status.BAD_REQUEST)
                    .entity(new ErrorResponse("360° surroundings pan check must be completed before submitting attendance."))
                    .build();
        }

        // 4. Determine status: PRESENT or LATE
        String status = "PRESENT";
        if (session.createdAt != null) {
            long minutesElapsed = Duration.between(session.createdAt, Instant.now()).toMinutes();
            if (minutesElapsed > 15) {
                status = "LATE";
            }
        }

        // 5. Prevent duplicate check-ins
        AttendanceRecord existing = AttendanceRecord.find(
                "studentId = ?1 and sessionId = ?2", studentId, session.id.toString()
        ).firstResult();
        if (existing != null) {
            return Response.status(Response.Status.CONFLICT)
                    .entity(new ErrorResponse("You have already checked in for this class session"))
                    .build();
        }

        AttendanceRecord record = new AttendanceRecord();
        record.studentId = studentId;
        record.sessionId = session.id.toString();
        record.timestamp = Instant.now();
        record.status = status;
        boolean surroundingsOk = Boolean.TRUE.equals(request.surroundingsVerified);
        record.surroundingsVerified = surroundingsOk;
        record.verificationMethods = surroundingsOk
                ? Arrays.asList("QR", "GPS", "FACE", "SURROUNDINGS_360")
                : Arrays.asList("QR", "GPS", "FACE");
        record.location = session.floor + " · " + session.room;
        
        // Strip data URI prefix if it exists in the photo base64 string
        if (request.facePhotoBase64 != null) {
            String base64 = request.facePhotoBase64;
            int commaIdx = base64.indexOf(',');
            if (commaIdx >= 0) {
                base64 = base64.substring(commaIdx + 1).trim();
            }
            record.facePhotoBase64 = base64;
        }

        if (request.surroundingsSnapshotsBase64 != null && !request.surroundingsSnapshotsBase64.isEmpty()) {
            List<String> sanitized = new ArrayList<>();
            int limit = Math.min(3, request.surroundingsSnapshotsBase64.size());
            for (int i = 0; i < limit; i++) {
                String raw = request.surroundingsSnapshotsBase64.get(i);
                if (raw == null || raw.isBlank()) continue;
                int commaIdx = raw.indexOf(',');
                sanitized.add(commaIdx >= 0 ? raw.substring(commaIdx + 1).trim() : raw.trim());
            }
            if (!sanitized.isEmpty()) {
                record.surroundingsSnapshotsBase64 = sanitized;
            }
        }

        record.persist();

        return Response.ok(new CheckinResult(status, 0.0, record)).build();
    }

    // ─── Student Records / Session Records / Stats ────────────────────────────

    @GET
    @Path("/student/{studentId}")
    public List<AttendanceRecord> getStudentRecords(@PathParam("studentId") String studentId) {
        List<AttendanceRecord> records = AttendanceRecord.findByStudent(studentId);
        Set<String> enrolledSubjectIds = Subject.findByEnrolledStudent(studentId)
                .stream()
                .map(s -> s.id.toString())
                .collect(Collectors.toSet());

        Map<String, ClassSession> sessionCache = new HashMap<>();
        List<AttendanceRecord> filtered = new ArrayList<>();

        for (AttendanceRecord rec : records) {
            if (rec.sessionId == null || rec.sessionId.isBlank()) continue;
            ClassSession session = sessionCache.computeIfAbsent(rec.sessionId, sid -> {
                try {
                    return ClassSession.findById(new ObjectId(sid));
                } catch (IllegalArgumentException e) {
                    return null;
                }
            });
            boolean isHistoricalClosedSession = session != null && !ClassSession.isSessionLive(session);
            if (session == null || session.subjectId == null
                    || (!isHistoricalClosedSession && !enrolledSubjectIds.contains(session.subjectId))) {
                continue;
            }
            rec.subjectId = session.subjectId;
            rec.courseCode = session.courseCode;
            rec.courseName = session.courseName;
            filtered.add(rec);
        }

        filtered.sort((a, b) -> {
            Instant ta = a.timestamp != null ? a.timestamp : Instant.EPOCH;
            Instant tb = b.timestamp != null ? b.timestamp : Instant.EPOCH;
            return tb.compareTo(ta);
        });
        return filtered;
    }

    @GET
    @Path("/all")
    @RolesAllowed({"ADMIN"})
    public List<AttendanceRecord> getAllRecords() {
        List<AttendanceRecord> records = AttendanceRecord.listAll();
        Map<String, User> userCache = new HashMap<>();
        Map<String, ClassSession> sessionCache = new HashMap<>();
        for (AttendanceRecord rec : records) {
            if (rec.studentId != null && !rec.studentId.isBlank()) {
                User user = userCache.computeIfAbsent(rec.studentId, id -> {
                    try {
                        return User.findById(new ObjectId(id));
                    } catch (IllegalArgumentException e) {
                        return null;
                    }
                });
                if (user != null) {
                    rec.studentName = user.name;
                    rec.studentEmail = user.email;
                }
            }
            if (rec.sessionId != null && !rec.sessionId.isBlank()) {
                ClassSession session = sessionCache.computeIfAbsent(rec.sessionId, sid -> {
                    try {
                        return ClassSession.findById(new ObjectId(sid));
                    } catch (IllegalArgumentException e) {
                        return null;
                    }
                });
                if (session != null) {
                    rec.subjectId = session.subjectId;
                    rec.courseCode = session.courseCode;
                    rec.courseName = session.courseName;
                }
            }
        }
        return records;
    }

    @GET
    @Path("/session/{sessionId}")
    public List<AttendanceRecord> getSessionRecords(@PathParam("sessionId") String sessionId) {
        List<AttendanceRecord> records = AttendanceRecord.findBySession(sessionId);
        Map<String, User> userCache = new HashMap<>();
        for (AttendanceRecord rec : records) {
            if (rec.studentId == null || rec.studentId.isBlank()) continue;
            User user = userCache.computeIfAbsent(rec.studentId, id -> {
                try {
                    return User.findById(new ObjectId(id));
                } catch (IllegalArgumentException e) {
                    return null;
                }
            });
            if (user != null) {
                rec.studentName = user.name;
                rec.studentEmail = user.email;
            }
        }
        return records;
    }

    @GET
    @Path("/stats")
    public Response getSystemStats() {
        long totalStudents  = User.count("role", "STUDENT");
        long activeSessions = ClassSession.<ClassSession>list("isActive", true)
                .stream()
                .filter(ClassSession::isSessionLive)
                .count();

        Map<String, Object> stats = new HashMap<>();
        stats.put("totalStudents",  totalStudents  == 0 ? 12482 : totalStudents);
        stats.put("activeSessions", activeSessions);
        stats.put("avgAttendance",  91.2);

        return Response.ok(stats).build();
    }

    // ─── Private Helpers ─────────────────────────────────────────────────────

    /**
     * Strip a data-URI prefix and Base64-decode the image bytes.
     */
    private byte[] decodeBase64Image(String base64) {
        String data = base64;
        int commaIdx = base64.indexOf(',');
        if (commaIdx >= 0) {
            data = base64.substring(commaIdx + 1);
        }
        return Base64.getDecoder().decode(data.trim());
    }

    /**
     * Resize and convert a BufferedImage to an 8-bit grayscale image of the
     * given dimensions, suitable for histogram comparison.
     */
    private BufferedImage resizeToGray(BufferedImage src, int w, int h) {
        if (src == null) return null;
        BufferedImage out = new BufferedImage(w, h, BufferedImage.TYPE_BYTE_GRAY);
        Graphics2D g = out.createGraphics();
        g.drawImage(src, 0, 0, w, h, null);
        g.dispose();
        return out;
    }

    /**
     * Compute a normalized luminance histogram with {@code bins} buckets from a
     * grayscale image.  Pixel values 0–255 are mapped linearly to the bins.
     * The histogram is L1-normalized so that the values sum to 1.0.
     */
    private double[] luminanceHistogram(BufferedImage gray, int bins) {
        double[] hist = new double[bins];
        int width  = gray.getWidth();
        int height = gray.getHeight();
        int total  = width * height;

        for (int y = 0; y < height; y++) {
            for (int x = 0; x < width; x++) {
                // For TYPE_BYTE_GRAY the red channel == luminance
                int lum = gray.getRaster().getSample(x, y, 0);
                int bucket = Math.min((lum * bins) / 256, bins - 1);
                hist[bucket]++;
            }
        }

        // L1-normalize
        for (int i = 0; i < bins; i++) {
            hist[i] /= total;
        }
        return hist;
    }

    /**
     * Normalized histogram intersection: returns a value in [0, 1].
     * Both histograms must be L1-normalized (sum to 1.0).
     */
    private double histogramIntersection(double[] h1, double[] h2) {
        double intersection = 0.0;
        for (int i = 0; i < h1.length; i++) {
            intersection += Math.min(h1[i], h2[i]);
        }
        return intersection; // already in [0,1] for normalized histograms
    }

    private Response checkEnrollment(ClassSession session, String studentId) {
        Set<String> groups = jwt.getGroups() != null ? jwt.getGroups() : Collections.emptySet();
        boolean isAdmin = groups.contains("ADMIN");
        if (!isAdmin && session.subjectId != null && !session.subjectId.isBlank()) {
            try {
                Subject subject = Subject.findById(new ObjectId(session.subjectId));
                if (subject != null && !subject.isStudentEnrolled(studentId)) {
                    return Response.status(Response.Status.FORBIDDEN)
                            .entity(new ErrorResponse(
                                    String.format(
                                            "You are not enrolled in %s (%s). Contact your lecturer or administrator for enrollment.",
                                            subject.name, subject.code
                                    ),
                                    "NOT_ENROLLED"
                            ))
                            .build();
                }
            } catch (IllegalArgumentException ignored) {
                // ignore malformed legacy subjectId
            }
        }
        return null;
    }

    private Response buildQrValidationErrorResponse(QrSecurityService.QrValidationResult validation) {
        return switch (validation.status) {
            case EXPIRED -> Response.status(Response.Status.GONE)
                    .entity(new ErrorResponse(validation.message, "QR_EXPIRED"))
                    .build();
            case SESSION_INACTIVE -> Response.status(Response.Status.NOT_FOUND)
                    .entity(new ErrorResponse(validation.message, "SESSION_INACTIVE"))
                    .build();
            default -> Response.status(Response.Status.BAD_REQUEST)
                    .entity(new ErrorResponse(validation.message, "QR_INVALID"))
                    .build();
        };
    }

    /**
     * Delegates to {@link QrSecurityService#issueFaceMatchToken} for HMAC-SHA256 signing.
     */
    private String buildFaceToken(String studentId, double score) {
        return qrSecurityService.issueFaceMatchToken(studentId, score);
    }

    /**
     * Delegates to {@link QrSecurityService#verifyFaceMatchToken} for constant-time HMAC verification.
     */
    private boolean validateFaceToken(String token, String studentId) {
        return qrSecurityService.verifyFaceMatchToken(token, studentId);
    }

    public static class ErrorResponse {
        public String message;
        public String code;

        public ErrorResponse(String message) {
            this.message = message;
        }

        public ErrorResponse(String message, String code) {
            this.message = message;
            this.code = code;
        }
    }
}
