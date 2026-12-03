"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { UserProfile } from "@/lib/api";

const PROGRAM_LABELS: Record<string, string> = {
  TI: "Teknik Informatika",
};

const CLASS_ORDER = ["TI24T", "TI24I"];
const ACTIVE_BATCH_2024_REGEX = /^TI24[A-Z]$/;

export interface ClassGroup {
  classCode: string;
  label: string;
  students: UserProfile[];
}

export function getClassSubtitle(classCode: string): string {
  if (classCode === "UNASSIGNED") return "No class assigned";
  const match = classCode.match(/^([A-Z]+)(\d{2})([A-Z0-9]*)$/);
  if (!match) return "Class cohort";
  const [, prefix, year, track] = match;
  const program = PROGRAM_LABELS[prefix] || prefix;
  const trackLabel =
    prefix === "TI" && track === "I"
      ? " (Int'l)"
      : prefix === "TI" && track === "T"
      ? " (Regular)"
      : track
      ? ` (${track})`
      : "";
  const semLabel = year === "24" ? " · Sem 5" : "";
  return `${program}${trackLabel} · Batch 20${year}${semLabel}`;
}

export function groupStudentsByClass(students: UserProfile[]): ClassGroup[] {
  const buckets = new Map<string, UserProfile[]>();

  students.forEach((st) => {
    const rawCode = st.classCode?.trim().toUpperCase();
    // Strictly focus active class lists on Batch 2024 (TI24*) cohorts; hide Batch 2025 & 2026
    if (rawCode && !ACTIVE_BATCH_2024_REGEX.test(rawCode)) {
      return;
    }
    const code = rawCode || "UNASSIGNED";
    const list = buckets.get(code) || [];
    list.push(st);
    buckets.set(code, list);
  });

  const keys = Array.from(buckets.keys()).sort((a, b) => {
    if (a === "UNASSIGNED") return 1;
    if (b === "UNASSIGNED") return -1;
    const ia = CLASS_ORDER.indexOf(a);
    const ib = CLASS_ORDER.indexOf(b);
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1) return -1;
    if (ib !== -1) return 1;
    return a.localeCompare(b);
  });

  return keys.map((code) => ({
    classCode: code,
    label: code === "UNASSIGNED" ? "Unassigned" : code,
    students: (buckets.get(code) || []).sort((a, b) => a.name.localeCompare(b.name)),
  }));
}

export function summarizeEnrolledClasses(
  enrolledStudentIds: string[],
  allStudents: UserProfile[]
): { classCode: string; label: string; enrolled: number; total: number }[] {
  if (!enrolledStudentIds || enrolledStudentIds.length === 0) return [];
  const enrolledSet = new Set(enrolledStudentIds);
  const groups = groupStudentsByClass(allStudents);

  return groups
    .map((g) => {
      const enrolled = g.students.filter((s) => enrolledSet.has(s.id)).length;
      return {
        classCode: g.classCode,
        label: g.label,
        enrolled,
        total: g.students.length,
      };
    })
    .filter((item) => item.enrolled > 0);
}

function TriStateCheckbox({
  checked,
  indeterminate,
  onChange,
  ariaLabel,
  dark,
}: {
  checked: boolean;
  indeterminate: boolean;
  onChange: () => void;
  ariaLabel: string;
  dark: boolean;
}) {
  const ref = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (ref.current) {
      ref.current.indeterminate = indeterminate;
    }
  }, [indeterminate]);

  return (
    <input
      ref={ref}
      type="checkbox"
      checked={checked}
      onChange={onChange}
      aria-label={ariaLabel}
      className={`w-4 h-4 rounded cursor-pointer shrink-0 ${
        dark ? "accent-sky-400" : "accent-[#0D1B3E]"
      }`}
    />
  );
}

interface ClassRosterSelectorProps {
  students: UserProfile[];
  selectedStudentIds: string[];
  onChange: (nextIds: string[]) => void;
  theme?: "dark" | "light";
  maxHeightClass?: string;
}

export default function ClassRosterSelector({
  students,
  selectedStudentIds,
  onChange,
  theme = "dark",
  maxHeightClass = "max-h-64",
}: ClassRosterSelectorProps) {
  const dark = theme === "dark";
  const [search, setSearch] = useState("");
  const [expandedCodes, setExpandedCodes] = useState<Record<string, boolean>>({});

  const selectedSet = useMemo(() => new Set(selectedStudentIds), [selectedStudentIds]);
  const allGroups = useMemo(() => groupStudentsByClass(students), [students]);

  const filteredGroups = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return allGroups;
    return allGroups
      .map((group) => {
        const classMatch =
          group.classCode.toLowerCase().includes(q) ||
          getClassSubtitle(group.classCode).toLowerCase().includes(q);
        if (classMatch) return group;
        const matchingStudents = group.students.filter(
          (st) =>
            st.name.toLowerCase().includes(q) || st.email.toLowerCase().includes(q)
        );
        return matchingStudents.length > 0 ? { ...group, students: matchingStudents } : null;
      })
      .filter((g): g is ClassGroup => g !== null);
  }, [allGroups, search]);

  const selectedClassCount = useMemo(
    () =>
      allGroups.filter(
        (g) => g.students.length > 0 && g.students.some((s) => selectedSet.has(s.id))
      ).length,
    [allGroups, selectedSet]
  );

  const toggleClassGroup = (group: ClassGroup) => {
    const groupIds = group.students.map((s) => s.id);
    const allSelected = groupIds.every((id) => selectedSet.has(id));
    const next = new Set(selectedStudentIds);
    if (allSelected) {
      groupIds.forEach((id) => next.delete(id));
    } else {
      groupIds.forEach((id) => next.add(id));
    }
    onChange(Array.from(next));
  };

  const toggleIndividualStudent = (studentId: string) => {
    const next = new Set(selectedStudentIds);
    if (next.has(studentId)) next.delete(studentId);
    else next.add(studentId);
    onChange(Array.from(next));
  };

  const toggleExpand = (classCode: string) => {
    setExpandedCodes((prev) => ({ ...prev, [classCode]: !prev[classCode] }));
  };

  return (
    <div className="space-y-2.5">
      {/* Summary & Search Row */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <span className={`text-[11px] font-bold ${dark ? "text-slate-300" : "text-slate-600"}`}>
          {selectedClassCount} {selectedClassCount === 1 ? "class" : "classes"} ·{" "}
          {selectedStudentIds.length} {selectedStudentIds.length === 1 ? "student" : "students"}{" "}
          selected
        </span>
        {selectedStudentIds.length > 0 && (
          <button
            type="button"
            onClick={() => onChange([])}
            className={`text-[11px] font-bold cursor-pointer transition-colors ${
              dark
                ? "text-sky-400 hover:text-sky-300"
                : "text-sky-700 hover:text-sky-900"
            }`}
          >
            Clear selection
          </button>
        )}
      </div>

      {/* Filter input */}
      <input
        type="text"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Filter by Batch 2024 TI class (TI24T, TI24I) or student name…"
        aria-label="Filter classes or students"
        className={`w-full rounded-xl px-3.5 py-2 text-xs font-semibold focus:outline-none transition-colors ${
          dark
            ? "bg-slate-800 border border-slate-700 text-white placeholder-slate-500 focus:border-slate-500"
            : "bg-[#F4F7FC] border border-slate-200 text-[#0D1B3E] placeholder-slate-400 focus:border-[#0D1B3E]"
        }`}
      />

      {/* Class Cohort Accordion List */}
      <div
        className={`${maxHeightClass} overflow-y-auto divide-y rounded-2xl border ${
          dark
            ? "divide-slate-800 border-slate-700 bg-slate-900/50"
            : "divide-slate-100 border-slate-200 bg-white"
        }`}
      >
        {filteredGroups.length === 0 ? (
          <p className={`p-4 text-xs text-center ${dark ? "text-slate-400" : "text-slate-500"}`}>
            No matching classes or students.
          </p>
        ) : (
          filteredGroups.map((group) => {
            const totalInClass = group.students.length;
            const selectedInClass = group.students.filter((s) => selectedSet.has(s.id)).length;
            const allSelected = totalInClass > 0 && selectedInClass === totalInClass;
            const someSelected = selectedInClass > 0 && selectedInClass < totalInClass;
            const isExpanded = !!expandedCodes[group.classCode] || search.trim().length > 0;

            return (
              <div key={group.classCode} data-class-group={group.classCode}>
                {/* Class Header Row */}
                <div
                  className={`flex items-center justify-between gap-2.5 px-3.5 py-3 transition-colors ${
                    dark ? "hover:bg-slate-800/60" : "hover:bg-slate-50"
                  }`}
                >
                  <label className="flex items-center gap-3 min-w-0 flex-1 cursor-pointer">
                    <TriStateCheckbox
                      checked={allSelected}
                      indeterminate={someSelected}
                      onChange={() => toggleClassGroup(group)}
                      ariaLabel={`Select all students in ${group.label}`}
                      dark={dark}
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className={`font-mono text-xs font-extrabold px-2 py-0.5 rounded-md border ${
                            allSelected
                              ? dark
                                ? "bg-sky-500/20 text-sky-300 border-sky-500/40"
                                : "bg-[#0D1B3E] text-white border-[#0D1B3E]"
                              : someSelected
                              ? dark
                                ? "bg-amber-500/15 text-amber-300 border-amber-500/30"
                                : "bg-amber-50 text-amber-800 border-amber-200"
                              : dark
                              ? "bg-slate-800 text-white border-slate-700"
                              : "bg-slate-100 text-[#0D1B3E] border-slate-200"
                          }`}
                        >
                          {group.label}
                        </span>
                        <span
                          className={`text-[11px] font-bold ${
                            selectedInClass > 0
                              ? dark
                                ? "text-sky-300"
                                : "text-[#0D1B3E]"
                              : dark
                              ? "text-slate-400"
                              : "text-slate-500"
                          }`}
                        >
                          {selectedInClass > 0
                            ? `${selectedInClass}/${totalInClass} selected`
                            : `${totalInClass} ${totalInClass === 1 ? "student" : "students"}`}
                        </span>
                      </div>
                      <p
                        className={`text-[11px] font-medium truncate mt-0.5 ${
                          dark ? "text-slate-400" : "text-slate-500"
                        }`}
                      >
                        {getClassSubtitle(group.classCode)}
                      </p>
                    </div>
                  </label>

                  <button
                    type="button"
                    onClick={() => toggleExpand(group.classCode)}
                    aria-expanded={isExpanded}
                    aria-label={`${isExpanded ? "Hide" : "View"} students in ${group.label}`}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer shrink-0 transition-colors ${
                      dark
                        ? "bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700"
                        : "bg-slate-100 hover:bg-slate-200 text-slate-600"
                    }`}
                  >
                    <span>{isExpanded ? "Hide" : "View"}</span>
                    <svg
                      className={`w-3.5 h-3.5 transition-transform duration-150 ${
                        isExpanded ? "rotate-180" : ""
                      }`}
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      viewBox="0 0 24 24"
                    >
                      <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 8.25l-7.5 7.5-7.5-7.5" />
                    </svg>
                  </button>
                </div>

                {/* Expanded Students List */}
                {isExpanded && (
                  <div
                    className={`pl-10 pr-3.5 py-2 space-y-1 border-t ${
                      dark
                        ? "bg-slate-950/50 border-slate-800/80"
                        : "bg-[#F9FAFC] border-slate-100"
                    }`}
                  >
                    {group.students.map((st) => {
                      const isChecked = selectedSet.has(st.id);
                      return (
                        <label
                          key={st.id}
                          className={`flex items-center justify-between gap-2 py-1.5 px-2 rounded-lg cursor-pointer transition-colors ${
                            dark ? "hover:bg-slate-800/50" : "hover:bg-white"
                          }`}
                        >
                          <div className="min-w-0">
                            <p
                              className={`text-xs font-bold truncate ${
                                dark ? "text-slate-200" : "text-[#0D1B3E]"
                              }`}
                            >
                              {st.name}
                            </p>
                            <p
                              className={`text-[10px] truncate ${
                                dark ? "text-slate-400" : "text-slate-500"
                              }`}
                            >
                              {st.email}
                            </p>
                          </div>
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => toggleIndividualStudent(st.id)}
                            className={`w-3.5 h-3.5 rounded cursor-pointer shrink-0 ${
                              dark ? "accent-sky-400" : "accent-[#0D1B3E]"
                            }`}
                          />
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
