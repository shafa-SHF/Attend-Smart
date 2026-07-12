package com.attendsmart.resource;

import com.attendsmart.model.User;
import jakarta.annotation.security.RolesAllowed;
import jakarta.inject.Inject;
import jakarta.ws.rs.*;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import org.bson.types.ObjectId;
import org.eclipse.microprofile.jwt.JsonWebToken;

import java.util.List;

@Path("/api/users")
@Produces(MediaType.APPLICATION_JSON)
@Consumes(MediaType.APPLICATION_JSON)
public class UserResource {

    @Inject
    JsonWebToken jwt;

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
        // Strip password hashes before sending
        users.forEach(u -> u.passwordHash = null);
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
            return Response.ok(user).build();
        } catch (IllegalArgumentException e) {
            return Response.status(Response.Status.BAD_REQUEST)
                    .entity(new ErrorResponse("Invalid user ID format"))
                    .build();
        }
    }

    /**
     * PUT /api/users/{id}
     * Updates a user's name and/or role. Admin only.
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
                user.name = request.name;
            }
            if (request.role != null && !request.role.isBlank()) {
                user.role = request.role;
            }
            user.update();
            user.passwordHash = null;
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

    public static class UpdateUserRequest {
        public String name;
        public String role;
    }

    public static class ErrorResponse {
        public String message;
        public ErrorResponse(String message) {
            this.message = message;
        }
    }
}
