package com.attendsmart.resource;

import com.attendsmart.model.ClassSession;
import com.attendsmart.model.Subject;
import com.attendsmart.security.QrSecurityService;
import com.attendsmart.service.ClassCohortService;
import io.quarkus.panache.common.Sort;
import jakarta.annotation.security.RolesAllowed;
import jakarta.inject.Inject;
import jakarta.transaction.Transactional;
import jakarta.ws.rs.*;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import org.bson.types.ObjectId;
import org.eclipse.microprofile.jwt.JsonWebToken;

import java.time.Instant;
import java.util.*;
import java.util.stream.Collectors;

@Path("/api/sessions")
@Produces(MediaType.APPLICATION_JSON)
@Consumes(MediaType.APPLICATION_JSON)
public class ClassSessionResource {

    @Inject
    JsonWebToken jwt;

    @Inject
    QrSecurityService qrSecurityService;

    @Inject
    ClassCohortService classCohortService;

    public static class CreateSessionRequest {
        public String subjectId;
        public String courseName;
        public String floor;
        public String room;
    }

    @POST
    @RolesAllowed({"LECTURER", "ADMIN"})
    public Response createSession(CreateSessionRequest request) {
        if (request == null || ((request.subjectId == null || request.subjectId.isBlank())
                && (request.courseName == null || request.courseName.isBlank()))) {
            return Response.status(Response.Status.BAD_REQUEST)
                    .entity(new ErrorResponse("A subject or course name is required"))
                    .build();
        }

        String callerId = jwt.getClaim("id");
        if (callerId == null) {
            return Response.status(Response.Status.UNAUTHORIZED)
                    .entity(new ErrorResponse("Lecturer identity not found in token"))
                    .build();
        }

        Set<String> groups = jwt.getGroups() != null ? jwt.getGroups() : Collections.emptySet();
        boolean isAdmin = groups.contains("ADMIN");

        Subject subject = null;
        if (request.subjectId != null && !request.subjectId.isBlank()) {
            try {
                subject = Subject.findById(new ObjectId(request.subjectId.trim()));
            } catch (IllegalArgumentException e) {
                return Response.status(Response.Status.BAD_REQUEST)
                        .entity(new ErrorResponse("Invalid subjectId format"))
                        .build();
            }
            if (subject == null) {
                return Response.status(Response.Status.NOT_FOUND)
                        .entity(new ErrorResponse("Selected subject not found"))
                        .build();
            }
            if (!isAdmin && !callerId.equals(subject.lecturerId)) {
                return Response.status(Response.Status.FORBIDDEN)
                        .entity(new ErrorResponse("You can only broadcast sessions for your assigned subjects"))
                        .build();
            }
        } else if (request.courseName != null && !request.courseName.isBlank()) {
            // Best-effort match to lecturer's assigned subject by name
            List<Subject> candidates = isAdmin
                    ? Subject.listAll()
                    : Subject.findByLecturer(callerId);
            subject = candidates.stream()
                    .filter(s -> request.courseName.trim().equalsIgnoreCase(s.name))
                    .findFirst()
                    .orElse(null);
        }

        if (subject != null && !classCohortService.isActivePeriodSubject(subject)) {
            return Response.status(Response.Status.FORBIDDEN)
                    .entity(new ErrorResponse(
                            "Live sessions can only be started for subjects in the current active academic period ("
                                    + classCohortService.getActivePeriod()
                                    + "). Past and queued terms are read-only."
                    ))
                    .build();
        }

        ClassSession session = new ClassSession();
        if (subject != null) {
            session.subjectId = subject.id.toString();
            session.courseCode = subject.code;
            session.courseName = subject.name;
            session.lecturerId = subject.lecturerId;
            session.floor = request.floor != null && !request.floor.isBlank()
                    ? request.floor : (subject.defaultFloor != null ? subject.defaultFloor : "Floor 2");
            session.room = request.room != null && !request.room.isBlank()
                    ? request.room : (subject.defaultRoom != null ? subject.defaultRoom : "Class A");
        } else {
            session.courseName = request.courseName.trim();
            session.lecturerId = callerId;
            session.floor = request.floor != null && !request.floor.isBlank() ? request.floor : "Floor 2";
            session.room = request.room != null && !request.room.isBlank() ? request.room : "Class A";
        }

        Instant now = Instant.now();

        // Close any prior open active sessions for this same subject so students never see duplicate live cards
        if (session.subjectId != null && !session.subjectId.isBlank()) {
            List<ClassSession> priorOpen = ClassSession.list("subjectId = ?1 and isActive = ?2", session.subjectId, true);
            for (ClassSession prior : priorOpen) {
                prior.isActive = false;
                if (prior.closedAt == null) {
                    prior.closedAt = now;
                }
                prior.update();
            }
        } else if (session.lecturerId != null && session.courseName != null) {
            List<ClassSession> priorOpen = ClassSession.list(
                    "lecturerId = ?1 and courseName = ?2 and isActive = ?3",
                    session.lecturerId, session.courseName, true
            );
            for (ClassSession prior : priorOpen) {
                prior.isActive = false;
                if (prior.closedAt == null) {
                    prior.closedAt = now;
                }
                prior.update();
            }
        }

        session.qrCodePayload = "ATTEND-" + UUID.randomUUID().toString().substring(0, 8).toUpperCase();
        session.qrSecret = qrSecurityService.generateSessionSecret();
        session.isActive = true;
        session.createdAt = now;
        session.expiresAt = session.createdAt.plus(ClassSession.DEFAULT_DURATION);

        session.persist();
        return Response.status(Response.Status.CREATED).entity(session).build();
    }

    /**
     * GET /api/sessions
     * Role-filtered session list:
     * - ADMIN: all sessions
     * - LECTURER: only sessions belonging to this lecturer or their assigned subjects
     * - STUDENT: only sessions for subjects the student is enrolled in
     */
    @GET
    @RolesAllowed({"STUDENT", "LECTURER", "ADMIN"})
    public List<ClassSession> getAllSessions() {
        List<ClassSession> all = ClassSession.listAll(Sort.descending("createdAt"));
        return filterForCurrentUser(all);
    }

    /**
     * GET /api/sessions/active
     * Returns only genuinely live sessions visible to the caller's role/enrollments.
     */
    @GET
    @Path("/active")
    @RolesAllowed({"STUDENT", "LECTURER", "ADMIN"})
    public List<ClassSession> getActiveSessions() {
        List<ClassSession> live = ClassSession.<ClassSession>list("isActive", Sort.descending("createdAt"), true)
                .stream()
                .filter(ClassSession::isSessionLive)
                .toList();
        return filterForCurrentUser(live);
    }

    @GET
    @Path("/{id}")
    @RolesAllowed({"STUDENT", "LECTURER", "ADMIN"})
    public Response getSessionDetails(@PathParam("id") String id) {
        try {
            ClassSession session = ClassSession.findById(new ObjectId(id));
            if (session == null) {
                return Response.status(Response.Status.NOT_FOUND).build();
            }
            List<ClassSession> allowed = filterForCurrentUser(Collections.singletonList(session));
            if (allowed.isEmpty()) {
                return Response.status(Response.Status.FORBIDDEN)
                        .entity(new ErrorResponse("You do not have access to this session"))
                        .build();
            }
            return Response.ok(allowed.get(0)).build();
        } catch (IllegalArgumentException e) {
            return Response.status(Response.Status.BAD_REQUEST).build();
        }
    }

    /**
     * GET /api/sessions/{id}/qr
     * Lecturer/Admin-only endpoint returning the current rotating QR payload (or static payload when
     * {@code attendsmart.qr.rotation-enabled=false}) plus bucket timing metadata.
     */
    @GET
    @Path("/{id}/qr")
    @RolesAllowed({"LECTURER", "ADMIN"})
    public Response getLiveSessionQr(@PathParam("id") String id) {
        try {
            ClassSession session = ClassSession.findById(new ObjectId(id));
            if (session == null) {
                return Response.status(Response.Status.NOT_FOUND)
                        .entity(new ErrorResponse("Session not found"))
                        .build();
            }

            if (!canManageSession(session)) {
                return Response.status(Response.Status.FORBIDDEN)
                        .entity(new ErrorResponse("You can only view live QR codes for your own sessions"))
                        .build();
            }

            if (!ClassSession.isSessionLive(session)) {
                return Response.status(Response.Status.CONFLICT)
                        .entity(new ErrorResponse("This class session is no longer active"))
                        .build();
            }

            return Response.ok(qrSecurityService.generateLiveQr(session)).build();
        } catch (IllegalArgumentException e) {
            return Response.status(Response.Status.BAD_REQUEST)
                    .entity(new ErrorResponse("Invalid session ID format"))
                    .build();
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

            if (!canManageSession(session)) {
                return Response.status(Response.Status.FORBIDDEN)
                        .entity(new ErrorResponse("You can only close your own sessions"))
                        .build();
            }

            session.isActive = false;
            session.closedAt = Instant.now();
            session.update();
            return Response.ok(session).build();
        } catch (IllegalArgumentException e) {
            return Response.status(Response.Status.BAD_REQUEST).build();
        }
    }

    private boolean canManageSession(ClassSession session) {
        Set<String> groups = jwt.getGroups() != null ? jwt.getGroups() : Collections.emptySet();
        if (groups.contains("ADMIN")) {
            return true;
        }
        String callerId = jwt.getClaim("id");
        if (callerId == null) {
            return false;
        }
        if (callerId.equals(session.lecturerId)) {
            return true;
        }
        if (session.subjectId != null && !session.subjectId.isBlank()) {
            try {
                Subject subject = Subject.findById(new ObjectId(session.subjectId));
                if (subject != null && callerId.equals(subject.lecturerId)) {
                    return true;
                }
            } catch (IllegalArgumentException ignored) {
                // ignore malformed legacy subjectId
            }
        }
        return false;
    }

    private List<ClassSession> filterForCurrentUser(List<ClassSession> sessions) {
        String userId = jwt.getClaim("id");
        Set<String> groups = jwt.getGroups() != null ? jwt.getGroups() : Collections.emptySet();

        if (groups.contains("ADMIN")) {
            return sessions;
        }

        if (userId == null) {
            return Collections.emptyList();
        }

        if (groups.contains("LECTURER")) {
            Set<String> lecturerSubjectIds = Subject.findByLecturer(userId)
                    .stream()
                    .map(s -> s.id.toString())
                    .collect(Collectors.toSet());

            return sessions.stream()
                    .filter(s -> userId.equals(s.lecturerId)
                            || (s.subjectId != null && lecturerSubjectIds.contains(s.subjectId)))
                    .toList();
        }

        // STUDENT: strictly sessions for enrolled subjects, with qrCodePayload & qrSecret stripped
        Set<String> enrolledSubjectIds = Subject.findByEnrolledStudent(userId)
                .stream()
                .map(s -> s.id.toString())
                .collect(Collectors.toSet());

        return sessions.stream()
                .filter(s -> s.subjectId != null && enrolledSubjectIds.contains(s.subjectId))
                .map(ClassSession::redactedForStudent)
                .toList();
    }

    public static class ErrorResponse {
        public String message;
        public ErrorResponse(String message) {
            this.message = message;
        }
    }
}
