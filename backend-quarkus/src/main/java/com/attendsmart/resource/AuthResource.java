package com.attendsmart.resource;

import com.attendsmart.model.User;
import com.attendsmart.service.ClassCohortService;
import io.smallrye.jwt.build.Jwt;
import jakarta.inject.Inject;
import jakarta.ws.rs.*;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.regex.Pattern;

import jakarta.annotation.security.PermitAll;

@Path("/api/auth")
@Produces(MediaType.APPLICATION_JSON)
@Consumes(MediaType.APPLICATION_JSON)
@PermitAll
public class AuthResource {

    @Inject
    ClassCohortService classCohortService;

    // Simple RFC-5322 e-mail pattern (loose but practical)
    private static final Pattern EMAIL_PATTERN =
            Pattern.compile("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$");

    // ─── DTOs ─────────────────────────────────────────────────────────────────

    public static class LoginRequest {
        public String email;
        public String password;
        public String role;
    }

    public static class RegisterRequest {
        public String name;
        public String email;
        public String password;
        /** Student class cohort code — batches 24 (2024) and 25 (2025) only (e.g., TI24T, TI25T). */
        public String classCode;
    }

    public static class AuthResponse {
        public String token;
        public String id;
        public String name;
        public String email;
        public String role;
        public String classCode;
        public Integer batchYear;
        public Integer currentSemester;
        public String activeAcademicPeriod;
        public boolean mustChangePassword;

        public AuthResponse(
                String token,
                String id,
                String name,
                String email,
                String role,
                String classCode,
                Integer batchYear,
                Integer currentSemester,
                String activeAcademicPeriod,
                boolean mustChangePassword
        ) {
            this.token = token;
            this.id    = id;
            this.name  = name;
            this.email = email;
            this.role  = role;
            this.classCode = classCode;
            this.batchYear = batchYear;
            this.currentSemester = currentSemester;
            this.activeAcademicPeriod = activeAcademicPeriod;
            this.mustChangePassword = mustChangePassword;
        }
    }

    // ─── POST /api/auth/login ─────────────────────────────────────────────────

    @POST
    @Path("/login")
    public Response login(LoginRequest request) {
        if (request == null || request.email == null || request.password == null
                || request.email.isBlank() || request.password.isBlank()) {
            return Response.status(Response.Status.BAD_REQUEST)
                    .entity(new ErrorResponse("Email and password are required"))
                    .build();
        }

        String email = request.email.trim().toLowerCase();
        User user = User.findByEmail(email);

        if (user == null || user.passwordHash == null) {
            return Response.status(Response.Status.UNAUTHORIZED)
                    .entity(new ErrorResponse("Invalid email or password"))
                    .build();
        }

        String hashed = hashPassword(request.password);
        if (!hashed.equals(user.passwordHash)) {
            return Response.status(Response.Status.UNAUTHORIZED)
                    .entity(new ErrorResponse("Invalid email or password"))
                    .build();
        }

        // Role-based validation
        if (request.role != null && !request.role.isBlank() && !request.role.equalsIgnoreCase(user.role)) {
            return Response.status(Response.Status.UNAUTHORIZED)
                    .entity(new ErrorResponse("Account exists, but does not have the requested role access"))
                    .build();
        }

        classCohortService.enrichUserCohortMetadata(user);
        String token = buildJwt(user);
        return Response.ok(new AuthResponse(
                token,
                user.id.toString(),
                user.name,
                user.email,
                user.role,
                user.classCode,
                user.batchYear,
                user.currentSemester,
                user.activeAcademicPeriod,
                user.mustChangePassword
        )).build();
    }

    // ─── POST /api/auth/register ──────────────────────────────────────────────

    /**
     * Open registration endpoint — available to the public, no authentication
     * required. Creates a brand-new User document with the role ALWAYS set to
     * "STUDENT". The role field is intentionally ignored even if the caller
     * includes one in the request body; LECTURER and ADMIN accounts must be
     * provisioned directly in the database by a system administrator.
     */
    @POST
    @Path("/register")
    public Response register(RegisterRequest request) {

        // ── Input validation ──────────────────────────────────────────────────
        if (request == null) {
            return Response.status(Response.Status.BAD_REQUEST)
                    .entity(new ErrorResponse("Request body is required"))
                    .build();
        }

        if (request.name == null || request.name.isBlank()) {
            return Response.status(Response.Status.BAD_REQUEST)
                    .entity(new ErrorResponse("Full name is required"))
                    .build();
        }

        if (request.name.trim().length() < 2) {
            return Response.status(Response.Status.BAD_REQUEST)
                    .entity(new ErrorResponse("Name must be at least 2 characters"))
                    .build();
        }

        if (request.email == null || request.email.isBlank()) {
            return Response.status(Response.Status.BAD_REQUEST)
                    .entity(new ErrorResponse("Email address is required"))
                    .build();
        }

        String normalizedEmail = request.email.trim().toLowerCase();
        if (!EMAIL_PATTERN.matcher(normalizedEmail).matches()) {
            return Response.status(Response.Status.BAD_REQUEST)
                    .entity(new ErrorResponse("Please enter a valid email address"))
                    .build();
        }

        if (request.password == null || request.password.isBlank()) {
            return Response.status(Response.Status.BAD_REQUEST)
                    .entity(new ErrorResponse("Password is required"))
                    .build();
        }

        if (request.password.length() < 8) {
            return Response.status(Response.Status.BAD_REQUEST)
                    .entity(new ErrorResponse("Password must be at least 8 characters"))
                    .build();
        }

        // ── Class cohort validation (strictly batches 24 & 25; no 26 batch) ──
        String classError = classCohortService.validateClassCode(request.classCode);
        if (classError != null) {
            return Response.status(Response.Status.BAD_REQUEST)
                    .entity(new ErrorResponse(classError))
                    .build();
        }
        ClassCohortService.ParsedClassCode parsedClass = classCohortService.parseClassCode(request.classCode);

        // ── Reserved system account guard ─────────────────────────────────────
        // The canonical admin email is a fixed system identity; it cannot be claimed
        // through the public registration flow under any circumstances.
        if ("admin@attendsmart.com".equals(normalizedEmail)) {
            return Response.status(Response.Status.FORBIDDEN)
                    .entity(new ErrorResponse("This email address is reserved and cannot be registered."))
                    .build();
        }

        // ── Duplicate e-mail check ────────────────────────────────────────────
        if (User.findByEmail(normalizedEmail) != null) {
            return Response.status(Response.Status.BAD_REQUEST)
                    .entity(new ErrorResponse("Email already registered"))
                    .build();
        }

        // ── Persist the new student & auto-enroll into active-period subjects ─
        User student = new User();
        student.name               = request.name.trim();
        student.email              = normalizedEmail;
        student.passwordHash       = hashPassword(request.password);
        student.role               = "STUDENT"; // Always fixed — never trust a client-supplied role
        student.classCode          = parsedClass.normalizedCode;
        student.mustChangePassword = false;

        student.persist();
        classCohortService.syncActiveEnrollmentForStudent(student);

        // ── Return a signed JWT so the user is immediately signed in ──────────
        classCohortService.enrichUserCohortMetadata(student);
        String token = buildJwt(student);
        return Response
                .status(Response.Status.CREATED)
                .entity(new AuthResponse(
                        token,
                        student.id.toString(),
                        student.name,
                        student.email,
                        student.role,
                        student.classCode,
                        student.batchYear,
                        student.currentSemester,
                        student.activeAcademicPeriod,
                        false
                ))
                .build();
    }

    // ─── Helpers ──────────────────────────────────────────────────────────────

    private String buildJwt(User user) {
        return Jwt.issuer("https://attendsmart.com")
                .upn(user.email)
                .groups(user.role)
                .claim("id", user.id.toString())
                .claim("name", user.name)
                .expiresIn(java.time.Duration.ofDays(7))
                .sign();
    }

    public static String hashPassword(String password) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] hash = digest.digest(password.getBytes(StandardCharsets.UTF_8));
            StringBuilder hexString = new StringBuilder();
            for (byte b : hash) {
                String hex = Integer.toHexString(0xff & b);
                if (hex.length() == 1) hexString.append('0');
                hexString.append(hex);
            }
            return hexString.toString();
        } catch (Exception e) {
            throw new RuntimeException("Error hashing password", e);
        }
    }

    public static class ErrorResponse {
        public String message;
        public ErrorResponse(String message) { this.message = message; }
    }
}
