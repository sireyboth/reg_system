"use client";

import type { ReactNode } from "react";
import { BookOpen, Clock, GraduationCap, Layers, MapPin, Users, type IconComponent } from "@/components/icons";
import { usePublicLang } from "@/components/public";
import { STUDENT_CARD } from "@/components/student";
import { cn } from "@/lib/cn";
import type { PublicStudent } from "./api";

/** What the student studies, as in the student list. Only what is printed on the card, plus the year: never a payment or semester status. */
export function StudyDetails({ student }: { student: PublicStudent }) {
  const { t } = usePublicLang();
  const name = (item: PublicStudent["major"]) => item && t(item.name_en, item.name_kh || item.name_en);
  return (
    <dl className={cn(STUDENT_CARD, "grid grid-cols-2 gap-x-3 gap-y-4 py-4")}>
      <Detail icon={GraduationCap} tint="bg-(--app-mint)" label={t("Faculty", "មហាវិទ្យាល័យ")} className="col-span-2">{name(student.faculty)}</Detail>
      <Detail icon={BookOpen} tint="bg-(--app-pink)" label={t("Major", "ជំនាញ")} className="col-span-2">{name(student.major)}</Detail>
      <Detail icon={Users} tint="bg-(--app-butter)" label={t("Batch", "ជំនាន់")}>{name(student.batch)}</Detail>
      <Detail icon={Layers} tint="bg-(--app-peach)" label={t("Year", "ឆ្នាំសិក្សា")}>
        {student.year_level && student.semester && t(`Year ${student.year_level}, Sem. ${student.semester}`, `ឆ្នាំទី${student.year_level} ឆមាសទី${student.semester}`)}
      </Detail>
      <Detail icon={Clock} tint="bg-(--app-peach)" label={t("Shift", "វេន")}>{name(student.shift)}</Detail>
      <Detail icon={MapPin} tint="bg-(--app-butter)" label={t("Campus", "សាខា")}>{name(student.campus)}</Detail>
    </dl>
  );
}

function Detail({ icon: DetailIcon, tint, label, className, children }: { icon: IconComponent; tint: string; label: string; className?: string; children: ReactNode }) {
  return (
    <div className={cn("flex min-w-0 items-start gap-2.5", className)}>
      <span aria-hidden="true" className={cn("grid size-10 shrink-0 place-items-center rounded-full text-(--app-on)", tint)}>
        <DetailIcon size={18} />
      </span>
      <div className="min-w-0">
        <dt className="text-[13px] leading-[1.6] text-fg-muted">{label}</dt>
        <dd className="text-[15px] leading-[1.6] font-semibold break-words">{children || "—"}</dd>
      </div>
    </div>
  );
}
