package com.attendsmart.resource;

import com.attendsmart.model.ClassSession;
import jakarta.annotation.security.RolesAllowed;
import jakarta.inject.Inject;
import jakarta.transaction.Transactional;
import jakarta.ws.rs.*;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import org.bson.types.ObjectId;
import org.eclipse.microprofile.jwt.JsonWebToken;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

@Path("/api/sessions")
@Produces(MediaType.APPLICATION_JSON)
@Consumes(MediaType.APPLICATION_JSON)
public class ClassSessionResource {

    @Inject
    JsonWebToken jwt;

    public static class CreateSessionRequest {
        public String courseName;
        public String floor;
        public String room;
    }

    @POST
    @RolesAllowed({"LECTURER", "ADMIN"})
    public Response createSession(CreateSessionRequest request) {
        if (request.courseName == null) {
            return Response.status(Response.Status.BAD_REQUEST)
                    .entity(new ErrorResponse("Course name is required"))
                    .build();
        }

        // Get lecturerId from JWT
        String lecturerId = jwt.getClaim("id");
        if (lecturerId == null) {
            return Response.status(Response.Status.UNAUTHORIZED)
                    .entity(new ErrorResponse("Lecturer identity not found in token"))
                    .build();
        }

        ClassSession session = new ClassSession();
        session.courseName = request.courseName;
        session.lecturerId = lecturerId;
        session.floor = request.floor != null && !request.floor.isBlank() ? request.floor : "Floor 2";
        session.room = request.room != null && !request.room.isBlank() ? request.room : "Class A";
        session.qrCodePayload = "ATTEND-" + UUID.randomUUID().toString().substring(0, 8).toUpperCase();
        session.isActive = true;
        session.createdAt = Instant.now();

        session.persist();
        return Response.status(Response.Status.CREATED).entity(session).build();
    }

    @GET
    @Path("/active")
    public List<ClassSession> getActiveSessions() {
        return ClassSession.list("isActive", true);
    }

    @GET
    @Path("/{id}")
    public Response getSessionDetails(@PathParam("id") String id) {
        try {
            ClassSession session = ClassSession.findById(new ObjectId(id));
            if (session == null) {
                return Response.status(Response.Status.NOT_FOUND).build();
            }
            return Response.ok(session).build();
        } catch (IllegalArgumentException e) {
            return Response.status(Response.Status.BAD_REQUEST).build();
        }
    }

    @POST
    @Path("/{id}/close")
    @RolesAllowed({"LECTURER", "ADMIN"})
    @Transactional
    public Response closeSession(@PathParam("id") String id) {
        try {
            ClassSession session = ClassSession.findById(new ObjectId(id));
            if (session == null) {
                return Response.status(Response.Status.NOT_FOUND).build();
            }

            session.isActive = false;
            session.update();
            return Response.ok(session).build();
        } catch (IllegalArgumentException e) {
            return Response.status(Response.Status.BAD_REQUEST).build();
        }
    }

    public static class ErrorResponse {
        public String message;
        public ErrorResponse(String message) {
            this.message = message;
        }
    }
}
