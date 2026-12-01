package com.attendsmart.resource;

import com.attendsmart.model.Subject;
import com.attendsmart.model.User;
import com.attendsmart.service.ClassCohortService;
import io.quarkus.panache.common.Sort;
import jakarta.annotation.security.RolesAllowed;
import jakarta.inject.Inject;
import jakarta.ws.rs.*;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import org.bson.types.ObjectId;
import org.eclipse.microprofile.jwt.JsonWebToken;

import java.util.*;

@Path("/api/subjects")
@Produces(MediaType.APPLICATION_JSON)
@Consumes(MediaType.APPLICATION_JSON)
public class SubjectResource {

    @Inject
    JsonWebToken jwt;

    @Inject
    ClassCohortService classCohortService;

    public static class CreateSubjectRequest {
        public String code;
        public String name;
        public String lecturerId;
        public String defaultFloor;
        public String defaultRoom;
        public String schedule;
        public String academicPeriod;
        public List<String> classCodes;
        public List<String> enrolledStudentIds;
    }

    public static class UpdateEnrollmentsRequest {
        public List<String> enrolledStudentIds;
    }

    public static class UpdateSubjectRequest {
        public String name;
        public String lecturerId;
        public String defaultFloor;
        public String defaultRoom;
        public String schedule;
    }

    public static class StudentOption {
        public String id;
        public String name;
        public String email;
        public String role;
        public String classCode;

        public StudentOption(String id, String name, String email, String role, String classCode) {
            this.id = id;
            this.name = name;
            this.email = email;
            this.role = role;
            this.classCode = classCode;
        }
    }

    public static class ErrorResponse {
        public String message;
        public ErrorResponse(String message) {
            this.message = message;
        }
    }

    /**
     * GET /api/subjects
     * Role-filtered subject list with optional academic period filter (`?period=2026/2027 Gasal` or `ALL`):
     * - ADMIN: all subjects (optionally filtered by period)
     * - LECTURER: subjects assigned to the logged-in lecturer
     * - STUDENT: defaults to enrolled subjects in the active period (2026/2027 Gasal); when querying
     *   a past semester (e.g. 2025/2026 Genap or 2025/2026 Gasal), returns subjects linked to the
     *   student's class cohort (or explicit enrollment) for that semester.
     */
    @GET
    @RolesAllowed({"STUDENT", "LECTURER", "ADMIN"})
    public List<Subject> listSubjects(@QueryParam("period") String period) {
        String userId = jwt.getClaim("id");
        Set<String> groups = jwt.getGroups() != null ? jwt.getGroups() : Collections.emptySet();
        String requestedPeriod = period != null ? period.trim() : "";
        String activePeriod = classCohortService.getActivePeriod();

        List<Subject> subjects;
        if (groups.contains("ADMIN")) {
            List<Subject> all = Subject.listAll(Sort.ascending("code"));
            subjects = filterByPeriod(all, requestedPeriod);
        } else if (groups.contains("LECTURER")) {
            List<Subject> assigned = userId != null
                    ? Subject.list("lecturerId", Sort.ascending("code"), userId)
                    : Collections.emptyList();
            subjects = filterByPeriod(assigned, requestedPeriod);
        } else {
            if (userId == null) {
                subjects = Collections.emptyList();
            } else {
                User student = null;
                try {
                    student = User.findById(new ObjectId(userId));
                } catch (IllegalArgumentException ignored) {
                }

                // Ensure active enrollment is synced if the student has a recognized 24/25 classCode
                if (student != null && classCohortService.parseClassCode(student.classCode) != null) {
                    classCohortService.syncActiveEnrollmentForStudent(student);
                }

                if (requestedPeriod.isEmpty() || activePeriod.equalsIgnoreCase(requestedPeriod)) {
                    // Default view: strictly active odd (Gasal) enrolled subjects (2026/2027 Gasal);
                    // even (Genap) subjects remain staged for after Gasal and are not returned as active.
                    subjects = Subject.<Subject>list("enrolledStudentIds", Sort.ascending("code"), userId)
                            .stream()
                            .filter(s -> {
                                if (s.academicPeriod == null || s.academicPeriod.isBlank()) {
                                    return true;
                                }
                                return activePeriod.equalsIgnoreCase(s.academicPeriod)
                                        && classCohortService.isOddTerm(s.academicPeriod);
                            })
                            .toList();
                } else if ("ALL".equalsIgnoreCase(requestedPeriod)) {
                    String stuClass = student != null ? student.classCode : null;
                    subjects = Subject.<Subject>listAll(Sort.ascending("code"))
                            .stream()
                            .filter(s -> s.isStudentEnrolled(userId)
                                    || (stuClass != null && classCohortService.subjectMatchesClass(s, stuClass)))
                            .toList();
                } else {
                    // Specific archived semester (e.g. 2025/2026 Genap or 2025/2026 Gasal)
                    String stuClass = student != null ? student.classCode : null;
                    subjects = Subject.<Subject>listAll(Sort.ascending("code"))
                            .stream()
                            .filter(s -> requestedPeriod.equalsIgnoreCase(s.academicPeriod))
                            .filter(s -> s.isStudentEnrolled(userId)
                                    || (stuClass != null && classCohortService.subjectMatchesClass(s, stuClass)))
                            .toList();
                }
            }
        }

        enrichLecturers(subjects);
        return subjects;
    }

    private List<Subject> filterByPeriod(List<Subject> subjects, String requestedPeriod) {
        if (requestedPeriod == null || requestedPeriod.isBlank() || "ALL".equalsIgnoreCase(requestedPeriod)) {
            return subjects;
        }
        return subjects.stream()
                .filter(s -> requestedPeriod.equalsIgnoreCase(s.academicPeriod))
                .toList();
    }

    /**
     * GET /api/subjects/students
     * Returns all registered student accounts so Admin or assigned Lecturers
     * can manage subject enrollment rosters.
     */
    @GET
    @Path("/students")
    @RolesAllowed({"ADMIN", "LECTURER"})
    public List<StudentOption> listStudentsForRoster() {
        List<User> students = User.list("role", Sort.ascending("name"), "STUDENT");
        List<StudentOption> result = new ArrayList<>();
        for (User u : students) {
            result.add(new StudentOption(u.id.toString(), u.name, u.email, u.role, u.classCode));
        }
        return result;
    }

    /**
     * GET /api/subjects/{id}
     */
    @GET
    @Path("/{id}")
    @RolesAllowed({"STUDENT", "LECTURER", "ADMIN"})
    public Response getSubject(@PathParam("id") String id) {
        try {
            Subject subject = Subject.findById(new ObjectId(id));
            if (subject == null) {
                return Response.status(Response.Status.NOT_FOUND)
                        .entity(new ErrorResponse("Subject not found"))
                        .build();
            }

            String userId = jwt.getClaim("id");
            Set<String> groups = jwt.getGroups() != null ? jwt.getGroups() : Collections.emptySet();

            boolean allowed = groups.contains("ADMIN")
                    || (groups.contains("LECTURER") && userId != null && userId.equals(subject.lecturerId))
                    || (groups.contains("STUDENT") && subject.isStudentEnrolled(userId));

            if (!allowed && groups.contains("STUDENT") && userId != null) {
                try {
                    User student = User.findById(new ObjectId(userId));
                    if (student != null && classCohortService.subjectMatchesClass(subject, student.classCode)) {
                        allowed = true;
                    }
                } catch (IllegalArgumentException ignored) {
                }
            }

            if (!allowed) {
                return Response.status(Response.Status.FORBIDDEN)
                        .entity(new ErrorResponse("You do not have access to this subject"))
                        .build();
            }

            enrichLecturers(Collections.singletonList(subject));
            return Response.ok(subject).build();
        } catch (IllegalArgumentException e) {
            return Response.status(Response.Status.BAD_REQUEST)
                    .entity(new ErrorResponse("Invalid subject ID"))
                    .build();
        }
    }

    /**
     * POST /api/subjects
     * Admin-only subject creation.
     */
    @POST
    @RolesAllowed({"ADMIN"})
    public Response createSubject(CreateSubjectRequest request) {
        if (request == null || request.code == null || request.code.isBlank()
                || request.name == null || request.name.isBlank()
                || request.lecturerId == null || request.lecturerId.isBlank()) {
            return Response.status(Response.Status.BAD_REQUEST)
                    .entity(new ErrorResponse("Subject code, name, and lecturerId are required"))
                    .build();
        }

        String normalizedCode = request.code.trim().toUpperCase();
        if (Subject.findByCode(normalizedCode) != null) {
            return Response.status(Response.Status.CONFLICT)
                    .entity(new ErrorResponse("Subject code already exists"))
                    .build();
        }

        User lecturer = findValidLecturer(request.lecturerId);
        if (lecturer == null) {
            return Response.status(Response.Status.BAD_REQUEST)
                    .entity(new ErrorResponse("Assigned lecturer must be an existing LECTURER account"))
                    .build();
        }

        String activePeriod = classCohortService.getActivePeriod();
        if (request.academicPeriod != null && !request.academicPeriod.isBlank()
                && !activePeriod.equalsIgnoreCase(request.academicPeriod.trim())) {
            return Response.status(Response.Status.FORBIDDEN)
                    .entity(new ErrorResponse(
                            "New subjects can only be created for the current active academic period ("
                                    + activePeriod + "). Past and queued terms are read-only."
                    ))
                    .build();
        }

        Subject subject = new Subject();
        subject.code = normalizedCode;
        subject.name = request.name.trim();
        subject.lecturerId = lecturer.id.toString();
        subject.defaultFloor = request.defaultFloor != null && !request.defaultFloor.isBlank()
                ? request.defaultFloor.trim() : "Floor 2";
        subject.defaultRoom = request.defaultRoom != null && !request.defaultRoom.isBlank()
                ? request.defaultRoom.trim() : "Class A";
        subject.schedule = request.schedule != null ? request.schedule.trim() : "";
        subject.academicPeriod = activePeriod;
        subject.activePeriod = true;
        if (request.classCodes != null && !request.classCodes.isEmpty()) {
            List<String> validCodes = new ArrayList<>();
            for (String code : request.classCodes) {
                ClassCohortService.ParsedClassCode parsed = classCohortService.parseClassCode(code);
                if (parsed == null) {
                    return Response.status(Response.Status.BAD_REQUEST)
                            .entity(new ErrorResponse(classCohortService.validateClassCode(code)))
                            .build();
                }
                if (!validCodes.contains(parsed.normalizedCode)) {
                    validCodes.add(parsed.normalizedCode);
                }
            }
            subject.classCodes = validCodes;
        }
        subject.enrolledStudentIds = sanitizeStudentIds(request.enrolledStudentIds);
        subject.persist();

        if (subject.activePeriod && subject.classCodes != null && !subject.classCodes.isEmpty()) {
            classCohortService.syncAllStudentsForActivePeriod();
            subject = Subject.findById(subject.id);
        }

        enrichLecturers(Collections.singletonList(subject));
        return Response.status(Response.Status.CREATED).entity(subject).build();
    }

    /**
     * PUT /api/subjects/{id}
     * Admin-only subject update (assign/reassign lecturer and edit details).
     */
    @PUT
    @Path("/{id}")
    @RolesAllowed({"ADMIN"})
    public Response updateSubject(@PathParam("id") String id, UpdateSubjectRequest request) {
        if (request == null) {
            return Response.status(Response.Status.BAD_REQUEST)
                    .entity(new ErrorResponse("Request body is required"))
                    .build();
        }

        try {
            Subject subject = Subject.findById(new ObjectId(id));
            if (subject == null) {
                return Response.status(Response.Status.NOT_FOUND)
                        .entity(new ErrorResponse("Subject not found"))
                        .build();
            }

            if (!classCohortService.isActivePeriodSubject(subject)) {
                return Response.status(Response.Status.FORBIDDEN)
                        .entity(new ErrorResponse(
                                "Read-only term: only subjects in the current active academic period ("
                                        + classCohortService.getActivePeriod()
                                        + ") can be modified. Past and queued terms cannot be altered."
                        ))
                        .build();
            }

            if (request.lecturerId != null && !request.lecturerId.isBlank()) {
                User lecturer = findValidLecturer(request.lecturerId);
                if (lecturer == null) {
                    return Response.status(Response.Status.BAD_REQUEST)
                            .entity(new ErrorResponse("Selected user is not a valid LECTURER account"))
                            .build();
                }
                subject.lecturerId = lecturer.id.toString();
            }

            if (request.name != null && !request.name.isBlank()) {
                subject.name = request.name.trim();
            }
            if (request.defaultFloor != null && !request.defaultFloor.isBlank()) {
                subject.defaultFloor = request.defaultFloor.trim();
            }
            if (request.defaultRoom != null && !request.defaultRoom.isBlank()) {
                subject.defaultRoom = request.defaultRoom.trim();
            }
            if (request.schedule != null) {
                subject.schedule = request.schedule.trim();
            }

            subject.update();
            enrichLecturers(Collections.singletonList(subject));
            return Response.ok(subject).build();
        } catch (IllegalArgumentException e) {
            return Response.status(Response.Status.BAD_REQUEST)
                    .entity(new ErrorResponse("Invalid subject ID"))
                    .build();
        }
    }

    private User findValidLecturer(String lecturerId) {
        if (lecturerId == null || lecturerId.isBlank()) return null;
        try {
            User u = User.findById(new ObjectId(lecturerId.trim()));
            return (u != null && "LECTURER".equalsIgnoreCase(u.role)) ? u : null;
        } catch (IllegalArgumentException e) {
            return null;
        }
    }

    /**
     * PUT /api/subjects/{id}/enrollments
     * Updates the enrolled student roster for a subject.
     * Allowed for ADMIN and the subject's assigned LECTURER.
     */
    @PUT
    @Path("/{id}/enrollments")
    @RolesAllowed({"ADMIN", "LECTURER"})
    public Response updateEnrollments(@PathParam("id") String id, UpdateEnrollmentsRequest request) {
        if (request == null || request.enrolledStudentIds == null) {
            return Response.status(Response.Status.BAD_REQUEST)
                    .entity(new ErrorResponse("enrolledStudentIds list is required"))
                    .build();
        }

        try {
            Subject subject = Subject.findById(new ObjectId(id));
            if (subject == null) {
                return Response.status(Response.Status.NOT_FOUND)
                        .entity(new ErrorResponse("Subject not found"))
                        .build();
            }

            String userId = jwt.getClaim("id");
            Set<String> groups = jwt.getGroups() != null ? jwt.getGroups() : Collections.emptySet();
            boolean isAdmin = groups.contains("ADMIN");
            boolean isAssignedLecturer = groups.contains("LECTURER")
                    && userId != null
                    && userId.equals(subject.lecturerId);

            if (!isAdmin && !isAssignedLecturer) {
                return Response.status(Response.Status.FORBIDDEN)
                        .entity(new ErrorResponse("Only an administrator or the assigned lecturer can manage enrollments for this subject"))
                        .build();
            }

            if (!classCohortService.isActivePeriodSubject(subject)) {
                return Response.status(Response.Status.FORBIDDEN)
                        .entity(new ErrorResponse(
                                "Roster changes are only allowed for the current active academic period ("
                                        + classCohortService.getActivePeriod()
                                        + "). Past and queued terms are strictly read-only."
                        ))
                        .build();
            }

            subject.enrolledStudentIds = sanitizeStudentIds(request.enrolledStudentIds);
            subject.update();

            enrichLecturers(Collections.singletonList(subject));
            return Response.ok(subject).build();
        } catch (IllegalArgumentException e) {
            return Response.status(Response.Status.BAD_REQUEST)
                    .entity(new ErrorResponse("Invalid subject ID"))
                    .build();
        }
    }

    private List<String> sanitizeStudentIds(List<String> ids) {
        if (ids == null) return new ArrayList<>();
        LinkedHashSet<String> valid = new LinkedHashSet<>();
        for (String rawId : ids) {
            if (rawId == null || rawId.isBlank()) continue;
            try {
                User u = User.findById(new ObjectId(rawId.trim()));
                if (u != null && "STUDENT".equalsIgnoreCase(u.role)) {
                    valid.add(u.id.toString());
                }
            } catch (IllegalArgumentException ignored) {
                // ignore malformed IDs
            }
        }
        return new ArrayList<>(valid);
    }

    private void enrichLecturers(List<Subject> subjects) {
        Map<String, String> nameCache = new HashMap<>();
        for (Subject s : subjects) {
            s.termType = classCohortService.getTermType(s.academicPeriod);
            s.termStatus = classCohortService.classifyTermStatus(s.academicPeriod);
            if (s.lecturerId == null || s.lecturerId.isBlank()) continue;
            s.lecturerName = nameCache.computeIfAbsent(s.lecturerId, lid -> {
                try {
                    User u = User.findById(new ObjectId(lid));
                    return u != null ? u.name : "Assigned Lecturer";
                } catch (IllegalArgumentException e) {
                    return "Assigned Lecturer";
                }
            });
        }
    }
}
