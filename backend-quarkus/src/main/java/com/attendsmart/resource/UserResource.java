package com.attendsmart.resource;

import com.attendsmart.model.User;
import com.attendsmart.service.ClassCohortService;
import jakarta.annotation.security.RolesAllowed;
import jakarta.inject.Inject;
import jakarta.ws.rs.*;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import org.bson.types.ObjectId;
import org.eclipse.microprofile.jwt.JsonWebToken;

import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;

@Path("/api/users")
@Produces(MediaType.APPLICATION_JSON)
@Consumes(MediaType.APPLICATION_JSON)
public class UserResource {

    @Inject
    JsonWebToken jwt;

    @Inject
    ClassCohortService classCohortService;

    /**
     * GET /api/users/me
     * Returns the currently authenticated user's profile.
     * Accessible by all authenticated roles.
     */
    @GET
    @Path("/me")
    @RolesAllowed({"STUDENT", "LECTURER", "ADMIN"})
    public Response getMe() {
        String userId = jwt.getClaim("id");
        if (userId == null) {
            return Response.status(Response.Status.UNAUTHORIZED)
                    .entity(new ErrorResponse("Identity not found in token"))
                    .build();
        }

        try {
            User user = User.findById(new ObjectId(userId));
            if (user == null) {
                return Response.status(Response.Status.NOT_FOUND)
                        .entity(new ErrorResponse("User not found"))
                        .build();
            }
            // Never return the password hash
            user.passwordHash = null;
            classCohortService.enrichUserCohortMetadata(user);
            return Response.ok(user).build();
        } catch (IllegalArgumentException e) {
            return Response.status(Response.Status.BAD_REQUEST)
                    .entity(new ErrorResponse("Invalid user ID format"))
                    .build();
        }
    }

    /**
     * GET /api/users
     * Returns a list of all users. Admin only.
     */
    @GET
    @RolesAllowed("ADMIN")
    public List<User> getAllUsers() {
        List<User> users = User.listAll();
        // Strip password hashes and enrich cohort metadata before sending
        users.forEach(u -> {
            u.passwordHash = null;
            classCohortService.enrichUserCohortMetadata(u);
        });
        return users;
    }

    /**
     * GET /api/users/{id}
     * Returns a single user by ID. Admin only.
     */
    @GET
    @Path("/{id}")
    @RolesAllowed("ADMIN")
    public Response getUserById(@PathParam("id") String id) {
        try {
            User user = User.findById(new ObjectId(id));
            if (user == null) {
                return Response.status(Response.Status.NOT_FOUND)
                        .entity(new ErrorResponse("User not found"))
                        .build();
            }
            user.passwordHash = null;
            classCohortService.enrichUserCohortMetadata(user);
            return Response.ok(user).build();
        } catch (IllegalArgumentException e) {
            return Response.status(Response.Status.BAD_REQUEST)
                    .entity(new ErrorResponse("Invalid user ID format"))
                    .build();
        }
    }

    /**
     * PUT /api/users/me/class
     * Disabled for self-service: class cohort changes are restricted strictly to ADMIN via PUT /api/users/{id}.
     */
    @PUT
    @Path("/me/class")
    @RolesAllowed({"STUDENT", "LECTURER", "ADMIN"})
    public Response updateMyClass(UpdateClassRequest request) {
        return Response.status(Response.Status.FORBIDDEN)
                .entity(new ErrorResponse(
                        "Class cohort changes are restricted to system administrators. "
                                + "Your class assignment is read-only; contact an administrator for changes."
                ))
                .build();
    }

    /**
     * PUT /api/users/{id}
     * Updates a user's name, role, and/or classCode (batches 24 & 25 only). Admin only.
     * Automatically syncs active-period subject enrollments when a student's classCode is updated.
     */
    @PUT
    @Path("/{id}")
    @RolesAllowed("ADMIN")
    public Response updateUser(@PathParam("id") String id, UpdateUserRequest request) {
        try {
            User user = User.findById(new ObjectId(id));
            if (user == null) {
                return Response.status(Response.Status.NOT_FOUND)
                        .entity(new ErrorResponse("User not found"))
                        .build();
            }

            if (request.name != null && !request.name.isBlank()) {
                user.name = request.name.trim();
            }
            if (request.role != null && !request.role.isBlank()) {
                user.role = request.role.trim().toUpperCase();
            }

            String previousClassCode = user.classCode;
            boolean classUpdated = false;
            if (request.classCode != null && !request.classCode.isBlank()) {
                String classError = classCohortService.validateClassCode(request.classCode);
                if (classError != null) {
                    return Response.status(Response.Status.BAD_REQUEST)
                            .entity(new ErrorResponse(classError))
                            .build();
                }
                user.classCode = classCohortService.parseClassCode(request.classCode).normalizedCode;
                classUpdated = true;
            }

            user.update();

            if (classUpdated && "STUDENT".equalsIgnoreCase(user.role)) {
                classCohortService.reassignStudentClassAndSync(user, previousClassCode);
            }

            user.passwordHash = null;
            classCohortService.enrichUserCohortMetadata(user);
            return Response.ok(user).build();
        } catch (IllegalArgumentException e) {
            return Response.status(Response.Status.BAD_REQUEST)
                    .entity(new ErrorResponse("Invalid user ID format"))
                    .build();
        }
    }

    /**
     * DELETE /api/users/{id}
     * Deletes a user by ID. Admin only.
     */
    @DELETE
    @Path("/{id}")
    @RolesAllowed("ADMIN")
    public Response deleteUser(@PathParam("id") String id) {
        try {
            boolean deleted = User.deleteById(new ObjectId(id));
            if (!deleted) {
                return Response.status(Response.Status.NOT_FOUND)
                        .entity(new ErrorResponse("User not found"))
                        .build();
            }
            return Response.noContent().build();
        } catch (IllegalArgumentException e) {
            return Response.status(Response.Status.BAD_REQUEST)
                    .entity(new ErrorResponse("Invalid user ID format"))
                    .build();
        }
    }

    private static final Pattern EMAIL_PATTERN =
            Pattern.compile("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$");

    /**
     * POST /api/users/me/password
     * Authenticated password update endpoint (used when mustChangePassword is true
     * or for voluntary password rotation). Never logs passwords.
     */
    @POST
    @Path("/me/password")
    @RolesAllowed({"STUDENT", "LECTURER", "ADMIN"})
    public Response changeMyPassword(ChangePasswordRequest request) {
        String userId = jwt.getClaim("id");
        if (userId == null) {
            return Response.status(Response.Status.UNAUTHORIZED)
                    .entity(new ErrorResponse("Identity not found in token"))
                    .build();
        }

        if (request == null || request.currentPassword == null || request.newPassword == null
                || request.currentPassword.isBlank() || request.newPassword.isBlank()) {
            return Response.status(Response.Status.BAD_REQUEST)
                    .entity(new ErrorResponse("Current password and new password are required"))
                    .build();
        }

        if (request.newPassword.length() < 8) {
            return Response.status(Response.Status.BAD_REQUEST)
                    .entity(new ErrorResponse("New password must be at least 8 characters long"))
                    .build();
        }

        if (request.newPassword.equals(request.currentPassword)) {
            return Response.status(Response.Status.BAD_REQUEST)
                    .entity(new ErrorResponse("New password must be different from your current password"))
                    .build();
        }

        try {
            User user = User.findById(new ObjectId(userId));
            if (user == null) {
                return Response.status(Response.Status.NOT_FOUND)
                        .entity(new ErrorResponse("User not found"))
                        .build();
            }

            String currentHash = AuthResource.hashPassword(request.currentPassword);
            if (!currentHash.equals(user.passwordHash)) {
                return Response.status(Response.Status.UNAUTHORIZED)
                        .entity(new ErrorResponse("Current password is incorrect"))
                        .build();
            }

            user.passwordHash = AuthResource.hashPassword(request.newPassword);
            user.mustChangePassword = false;
            user.update();

            user.passwordHash = null;
            classCohortService.enrichUserCohortMetadata(user);
            return Response.ok(user).build();
        } catch (IllegalArgumentException e) {
            return Response.status(Response.Status.BAD_REQUEST)
                    .entity(new ErrorResponse("Invalid user ID format"))
                    .build();
        }
    }

    /**
     * POST /api/users/lecturers
     * Admin-only lecturer provisioning endpoint. Creates a LECTURER account with
     * an initial temporary password and sets mustChangePassword = true.
     */
    @POST
    @Path("/lecturers")
    @RolesAllowed("ADMIN")
    public Response provisionLecturer(ProvisionLecturerRequest request) {
        if (request == null || request.name == null || request.name.trim().length() < 2) {
            return Response.status(Response.Status.BAD_REQUEST)
                    .entity(new ErrorResponse("Lecturer full name (at least 2 characters) is required"))
                    .build();
        }
        if (request.email == null || !EMAIL_PATTERN.matcher(request.email.trim().toLowerCase()).matches()) {
            return Response.status(Response.Status.BAD_REQUEST)
                    .entity(new ErrorResponse("A valid lecturer email address is required"))
                    .build();
        }
        if (request.temporaryPassword == null || request.temporaryPassword.length() < 8) {
            return Response.status(Response.Status.BAD_REQUEST)
                    .entity(new ErrorResponse("Initial temporary password must be at least 8 characters"))
                    .build();
        }

        String normalizedEmail = request.email.trim().toLowerCase();
        if (User.findByEmail(normalizedEmail) != null) {
            return Response.status(Response.Status.CONFLICT)
                    .entity(new ErrorResponse("An account with that email already exists"))
                    .build();
        }

        User lecturer = new User();
        lecturer.name = request.name.trim();
        lecturer.email = normalizedEmail;
        lecturer.passwordHash = AuthResource.hashPassword(request.temporaryPassword);
        lecturer.role = "LECTURER";
        lecturer.mustChangePassword = true;
        lecturer.persist();

        lecturer.passwordHash = null;
        return Response.status(Response.Status.CREATED).entity(lecturer).build();
    }

    /**
     * POST /api/users/{id}/reset-password
     * Admin-only password reset endpoint. Issues a fresh temporary password (min 8 chars)
     * and sets mustChangePassword = true so the lecturer/user sets a new personal password on next login.
     */
    @POST
    @Path("/{id}/reset-password")
    @RolesAllowed("ADMIN")
    public Response resetUserPassword(@PathParam("id") String id, ResetPasswordRequest request) {
        if (request == null || request.temporaryPassword == null || request.temporaryPassword.length() < 8) {
            return Response.status(Response.Status.BAD_REQUEST)
                    .entity(new ErrorResponse("Temporary password must be at least 8 characters"))
                    .build();
        }
        try {
            User user = User.findById(new ObjectId(id));
            if (user == null) {
                return Response.status(Response.Status.NOT_FOUND)
                        .entity(new ErrorResponse("User not found"))
                        .build();
            }
            user.passwordHash = AuthResource.hashPassword(request.temporaryPassword);
            user.mustChangePassword = true;
            user.update();
            user.passwordHash = null;
            classCohortService.enrichUserCohortMetadata(user);
            return Response.ok(user).build();
        } catch (IllegalArgumentException e) {
            return Response.status(Response.Status.BAD_REQUEST)
                    .entity(new ErrorResponse("Invalid user ID format"))
                    .build();
        }
    }

    public static class ResetPasswordRequest {
        public String temporaryPassword;
    }

    public static class ChangePasswordRequest {
        public String currentPassword;
        public String newPassword;
    }

    public static class ProvisionLecturerRequest {
        public String name;
        public String email;
        public String temporaryPassword;
    }

    public static class UpdateClassRequest {
        public String classCode;
    }

    public static class UpdateUserRequest {
        public String name;
        public String role;
        public String classCode;
    }

    public static class ErrorResponse {
        public String message;
        public ErrorResponse(String message) {
            this.message = message;
        }
    }
}
