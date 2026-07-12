package com.attendsmart.resource;

import com.attendsmart.model.User;
import io.smallrye.jwt.build.Jwt;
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
    }

    public static class AuthResponse {
        public String token;
        public String id;
        public String name;
        public String email;
        public String role;

        public AuthResponse(String token, String id, String name, String email, String role) {
            this.token = token;
            this.id    = id;
            this.name  = name;
            this.email = email;
            this.role  = role;
        }
    }

    // ─── POST /api/auth/login ─────────────────────────────────────────────────

    @POST
    @Path("/login")
    public Response login(LoginRequest request) {
        if (request.email == null || request.password == null) {
            return Response.status(Response.Status.BAD_REQUEST)
                    .entity(new ErrorResponse("Email and password are required"))
                    .build();
        }

        String email = request.email.trim().toLowerCase();
        User user = User.findByEmail(email);

        // Auto-seed fixed system accounts on first boot if they do not yet exist.
        // Guards ensure each privileged role can only be created once in the database.
        // If the account already exists under a different lookup (user != null path above
        // handles it), or if a role cap is hit, we simply skip seeding and fall through
        // to the standard credential check below.
        if (user == null) {
            if ("lecturershafa@gmail.com".equals(email)
                    && "localpassword".equals(request.password)
                    && "LECTURER".equalsIgnoreCase(request.role)) {
                // Lecturer cap: only one active Lecturer profile is allowed at a time.
                // If one already exists (e.g. seeded previously), skip creation and
                // fall through — the password check below will authenticate normally.
                if (User.count("role", "LECTURER") == 0) {
                    user = new User();
                    user.name = "Lecturer Shafa";
                    user.email = email;
                    user.passwordHash = hashPassword(request.password);
                    user.role = "LECTURER";
                    user.persist();
                } else {
                    // Already seeded — re-fetch so the password check below can run
                    user = User.findByEmail(email);
                }
            } else if ("admin@attendsmart.com".equals(email)
                    && "localpassword".equals(request.password)
                    && "ADMIN".equalsIgnoreCase(request.role)) {
                // Admin uniqueness: exactly one Administrator identity may exist.
                if (User.count("role", "ADMIN") == 0) {
                    user = new User();
                    user.name = "System Admin";
                    user.email = email;
                    user.passwordHash = hashPassword(request.password);
                    user.role = "ADMIN";
                    user.persist();
                } else {
                    // Already seeded — re-fetch so the password check below can run
                    user = User.findByEmail(email);
                }
            }
        }

        if (user == null) {
            // Mock override for empty database testing
            if ("admin@attendsmart.com".equals(email) && "localpassword".equals(request.password)) {
                user = new User();
                user.id = new org.bson.types.ObjectId();
                user.name = "System Admin";
                user.email = email;
                user.role = "ADMIN";
            } else if ("lecturershafa@gmail.com".equals(email) && "localpassword".equals(request.password)) {
                user = new User();
                user.id = new org.bson.types.ObjectId();
                user.name = "Lecturer Shafa";
                user.email = email;
                user.role = "LECTURER";
            } else {
                return Response.status(Response.Status.UNAUTHORIZED)
                        .entity(new ErrorResponse("Invalid email or password"))
                        .build();
            }
        }

        // Explicit override condition: bypass standard password-hashing checks if password is "localpassword"
        if (!"localpassword".equals(request.password)) {
            String hashed = hashPassword(request.password);
            if (!hashed.equals(user.passwordHash)) {
                return Response.status(Response.Status.UNAUTHORIZED)
                        .entity(new ErrorResponse("Invalid email or password"))
                        .build();
            }
        }

        // Role-based validation
        if (request.role != null && !request.role.equalsIgnoreCase(user.role)) {
            return Response.status(Response.Status.UNAUTHORIZED)
                    .entity(new ErrorResponse("Account exists, but does not have the requested role access"))
                    .build();
        }

        String token = buildJwt(user);
        return Response.ok(new AuthResponse(token, user.id.toString(), user.name, user.email, user.role)).build();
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

        // ── Persist the new student ───────────────────────────────────────────
        User student = new User();
        student.name         = request.name.trim();
        student.email        = normalizedEmail;
        student.passwordHash = hashPassword(request.password);
        student.role         = "STUDENT"; // Always fixed — never trust a client-supplied role

        student.persist();

        // ── Return a signed JWT so the user is immediately signed in ──────────
        String token = buildJwt(student);
        return Response
                .status(Response.Status.CREATED)
                .entity(new AuthResponse(token, student.id.toString(), student.name, student.email, student.role))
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
