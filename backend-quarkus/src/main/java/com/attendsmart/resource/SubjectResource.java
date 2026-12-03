package com.attendsmart.resource;

import com.attendsmart.model.ClassOffering;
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
        public String academicTerm;
        public Integer semesterNumber;
        public List<String> classCodes;
        public List<String> batchCodes;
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
        public String academicPeriod;
        public String academicTerm;
        public Integer semesterNumber;
        public List<String> classCodes;
        public List<String> batchCodes;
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
     * Role-filtered subject list with optional filters:
     * - `period` / `academicTerm` (e.g. `2026/2027 Gasal`, `2025/2026 Genap`, `ALL`)
     * - `batchYear` (strictly `2024` or `2025`; rejects `2026` or others with 400)
     * - `batchCode` (strictly TI batch 24/25 e.g. `TI24T`, `TI25T`, `TI25I`; rejects non-TI/26 with 400)
     * - `currentTermOnly` (`true` to filter strictly to `isCurrentTerm = true`)
     */
    @GET
    @RolesAllowed({"STUDENT", "LECTURER", "ADMIN"})
    public Response listSubjects(
            @QueryParam("period") String period,
            @QueryParam("academicTerm") String academicTerm,
            @QueryParam("batchYear") Integer batchYear,
            @QueryParam("batchCode") String batchCode,
            @QueryParam("currentTermOnly") Boolean currentTermOnly
    ) {
        if (batchYear != null && !classCohortService.isSupportedBatchYear(batchYear)) {
            return Response.status(Response.Status.BAD_REQUEST)
                    .entity(new ErrorResponse("Only Batch 2024 (TI24*) is currently active. Batch 2025 and Batch 2026 are excluded."))
                    .build();
        }
        String normalizedBatchCode = null;
        if (batchCode != null && !batchCode.isBlank()) {
            String err = classCohortService.validateClassCode(batchCode);
            if (err != null) {
                return Response.status(Response.Status.BAD_REQUEST)
                        .entity(new ErrorResponse(err))
                        .build();
            }
            normalizedBatchCode = classCohortService.parseClassCode(batchCode).normalizedCode;
        }

        String userId = jwt.getClaim("id");
        Set<String> groups = jwt.getGroups() != null ? jwt.getGroups() : Collections.emptySet();
        String rawPeriod = (period != null && !period.isBlank())
                ? period.trim()
                : (academicTerm != null ? academicTerm.trim() : "");
        String activePeriod = classCohortService.getActivePeriod();

        List<Subject> subjects;
        if (groups.contains("ADMIN")) {
            List<Subject> all = Subject.listAll(Sort.ascending("code"));
            subjects = filterByPeriod(all, rawPeriod);
        } else if (groups.contains("LECTURER")) {
            List<Subject> assigned = userId != null
                    ? Subject.list("lecturerId", Sort.ascending("code"), userId)
                    : Collections.emptyList();
            subjects = filterByPeriod(assigned, rawPeriod);
        } else {
            if (userId == null) {
                subjects = Collections.emptyList();
            } else {
                User student = null;
                try {
                    student = User.findById(new ObjectId(userId));
                } catch (IllegalArgumentException ignored) {
                }

                if (student != null && classCohortService.parseClassCode(student.classCode) != null) {
                    classCohortService.syncActiveEnrollmentForStudent(student);
                }

                if (rawPeriod.isEmpty() || activePeriod.equalsIgnoreCase(rawPeriod)) {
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
                } else if ("ALL".equalsIgnoreCase(rawPeriod)) {
                    String stuClass = student != null ? student.classCode : null;
                    subjects = Subject.<Subject>listAll(Sort.ascending("code"))
                            .stream()
                            .filter(s -> s.isStudentEnrolled(userId)
                                    || (stuClass != null && classCohortService.subjectMatchesClass(s, stuClass)))
                            .toList();
                } else {
                    String stuClass = student != null ? student.classCode : null;
                    subjects = Subject.<Subject>listAll(Sort.ascending("code"))
                            .stream()
                            .filter(s -> rawPeriod.equalsIgnoreCase(s.academicPeriod))
                            .filter(s -> s.isStudentEnrolled(userId)
                                    || (stuClass != null && classCohortService.subjectMatchesClass(s, stuClass)))
                            .toList();
                }
            }
        }

        enrichLecturers(subjects);

        if (Boolean.TRUE.equals(currentTermOnly)) {
            subjects = subjects.stream().filter(s -> s.isCurrentTerm).toList();
        }
        if (batchYear != null) {
            final int targetYear = batchYear;
            subjects = subjects.stream()
                    .filter(s -> s.batchYears != null && s.batchYears.contains(targetYear))
                    .toList();
        }
        if (normalizedBatchCode != null) {
            final String targetCode = normalizedBatchCode;
            subjects = subjects.stream()
                    .filter(s -> (s.classCodes != null && s.classCodes.stream().anyMatch(c -> targetCode.equalsIgnoreCase(c)))
                            || (s.offerings != null && s.offerings.stream().anyMatch(o -> targetCode.equalsIgnoreCase(o.batchCode))))
                    .toList();
        }

        return Response.ok(subjects).build();
    }

    /**
     * GET /api/subjects/offerings
     * Returns class_offerings records (Batch 2024 and Batch 2025 only) for the logged-in
     * Lecturer or Admin, defaulting to `isCurrentTerm = true` when no academicTerm is provided.
     */
    @GET
    @Path("/offerings")
    @RolesAllowed({"LECTURER", "ADMIN"})
    public Response listOfferings(
            @QueryParam("academicTerm") String academicTerm,
            @QueryParam("batchYear") Integer batchYear,
            @QueryParam("currentTermOnly") Boolean currentTermOnly
    ) {
        if (batchYear != null && !classCohortService.isSupportedBatchYear(batchYear)) {
            return Response.status(Response.Status.BAD_REQUEST)
                    .entity(new ErrorResponse("Only Batch 2024 (TI24*) is currently active. Batch 2025 and Batch 2026 are excluded."))
                    .build();
        }

        String userId = jwt.getClaim("id");
        Set<String> groups = jwt.getGroups() != null ? jwt.getGroups() : Collections.emptySet();
        List<ClassOffering> offerings = groups.contains("ADMIN")
                ? ClassOffering.listAll(Sort.ascending("subjectCode"))
                : (userId != null ? ClassOffering.findByLecturerId(userId) : Collections.emptyList());

        boolean filterCurrentOnly = Boolean.TRUE.equals(currentTermOnly)
                || (currentTermOnly == null && (academicTerm == null || academicTerm.isBlank()));

        List<ClassOffering> filtered = offerings.stream()
                .filter(o -> o.batchYear != null && o.batchYear == 2024)
                .filter(o -> !filterCurrentOnly || o.isCurrentTerm)
                .filter(o -> academicTerm == null || academicTerm.isBlank()
                        || "ALL".equalsIgnoreCase(academicTerm.trim())
                        || academicTerm.trim().equalsIgnoreCase(o.academicTerm))
                .filter(o -> batchYear == null || batchYear.equals(o.batchYear))
                .toList();

        return Response.ok(filtered).build();
    }

    private List<Subject> filterByPeriod(List<Subject> subjects, String requestedPeriod) {
        if (requestedPeriod == null || requestedPeriod.isBlank() || "ALL".equalsIgnoreCase(requestedPeriod)) {
            return subjects;
        }
        String activePeriod = classCohortService.getActivePeriod();
        return subjects.stream()
                .filter(s -> {
                    String effectivePeriod = (s.academicPeriod == null || s.academicPeriod.isBlank())
                            ? activePeriod
                            : s.academicPeriod.trim();
                    return requestedPeriod.equalsIgnoreCase(effectivePeriod);
                })
                .toList();
    }

    /**
     * GET /api/subjects/students
     * Returns active Batch 2024 (TI24*) student accounts so Admin or assigned Lecturers
     * can manage subject enrollment rosters without Batch 2025/2026 clutter.
     */
    @GET
    @Path("/students")
    @RolesAllowed({"ADMIN", "LECTURER"})
    public List<StudentOption> listStudentsForRoster() {
        List<User> students = User.list("role", Sort.ascending("name"), "STUDENT");
        List<StudentOption> result = new ArrayList<>();
        for (User u : students) {
            if (u.classCode != null && classCohortService.parseClassCode(u.classCode) == null) {
                continue;
            }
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
        String requestedTerm = (request.academicTerm != null && !request.academicTerm.isBlank())
                ? request.academicTerm.trim()
                : (request.academicPeriod != null && !request.academicPeriod.isBlank()
                ? request.academicPeriod.trim()
                : activePeriod);

        if (!classCohortService.isSchedulableTermForCreate(requestedTerm)) {
            return Response.status(Response.Status.FORBIDDEN)
                    .entity(new ErrorResponse(
                            "New subjects can only be created for the active academic term ("
                                    + activePeriod + ") or the upcoming queued Even term ("
                                    + classCohortService.getNextQueuedPeriod() + "). Past terms are read-only."
                    ))
                    .build();
        }

        List<String> incomingBatchCodes = (request.batchCodes != null && !request.batchCodes.isEmpty())
                ? request.batchCodes
                : request.classCodes;
        List<String> validCodes = new ArrayList<>();
        if (incomingBatchCodes != null && !incomingBatchCodes.isEmpty()) {
            for (String code : incomingBatchCodes) {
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
        subject.academicPeriod = requestedTerm;
        subject.activePeriod = activePeriod.equalsIgnoreCase(requestedTerm)
                && classCohortService.isOddTerm(requestedTerm);
        subject.classCodes = validCodes;
        if (request.semesterNumber != null && request.semesterNumber > 0) {
            subject.semester = request.semesterNumber;
        } else if (!validCodes.isEmpty()) {
            subject.semester = classCohortService.computeSemesterForPeriod(validCodes.get(0), requestedTerm);
        }
        subject.enrolledStudentIds = sanitizeStudentIds(request.enrolledStudentIds);
        subject.persist();

        classCohortService.syncOfferingsForSubject(subject);

        if (subject.activePeriod && !validCodes.isEmpty()) {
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

            List<String> incomingBatchCodes = request.batchCodes != null
                    ? request.batchCodes
                    : request.classCodes;
            boolean cohortsUpdated = false;
            if (incomingBatchCodes != null) {
                List<String> validCodes = new ArrayList<>();
                for (String code : incomingBatchCodes) {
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
                cohortsUpdated = true;
            }

            if (request.semesterNumber != null && request.semesterNumber > 0) {
                subject.semester = request.semesterNumber;
            } else if (cohortsUpdated && !subject.classCodes.isEmpty()) {
                subject.semester = classCohortService.computeSemesterForPeriod(
                        subject.classCodes.get(0),
                        subject.academicPeriod
                );
            }

            subject.update();
            classCohortService.syncOfferingsForSubject(subject);

            if (cohortsUpdated && classCohortService.isActivePeriodSubject(subject)) {
                classCohortService.syncAllStudentsForActivePeriod();
                subject = Subject.findById(subject.id);
            }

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
        if (subjects == null || subjects.isEmpty()) {
            return;
        }
        Map<String, String> nameCache = new HashMap<>();
        Map<String, List<ClassOffering>> offeringsBySubject = new HashMap<>();
        for (ClassOffering off : ClassOffering.<ClassOffering>listAll()) {
            if (off.subjectId != null) {
                offeringsBySubject.computeIfAbsent(off.subjectId, k -> new ArrayList<>()).add(off);
            }
        }

        // Pre-index student batchYears for demo subjects that have explicit rosters without classCodes
        Map<String, Integer> studentBatchYearMap = null;

        for (Subject s : subjects) {
            List<ClassOffering> subjectOfferings = s.id != null
                    ? offeringsBySubject.getOrDefault(s.id.toString(), Collections.emptyList())
                    : Collections.emptyList();
            classCohortService.populateSubjectOfferingMetadata(s, subjectOfferings);

            if (s.batchYears.isEmpty() && s.enrolledStudentIds != null && !s.enrolledStudentIds.isEmpty()) {
                if (studentBatchYearMap == null) {
                    studentBatchYearMap = new HashMap<>();
                    for (User stu : User.<User>list("role", "STUDENT")) {
                        ClassCohortService.ParsedClassCode parsed = classCohortService.parseClassCode(stu.classCode);
                        if (parsed != null && stu.id != null) {
                            studentBatchYearMap.put(stu.id.toString(), parsed.entryYear);
                        }
                    }
                }
                LinkedHashSet<Integer> derivedYears = new LinkedHashSet<>();
                for (String sid : s.enrolledStudentIds) {
                    Integer yr = studentBatchYearMap.get(sid);
                    if (yr != null && (yr == 2024 || yr == 2025)) {
                        derivedYears.add(yr);
                    }
                }
                s.batchYears = new ArrayList<>(derivedYears);
                if (!s.batchYears.isEmpty() && s.batchYear == null) {
                    s.batchYear = s.batchYears.get(0);
                }
            }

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
