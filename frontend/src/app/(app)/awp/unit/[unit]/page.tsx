import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { UNITS } from "@/features/awp/api";
import { PlanView } from "@/features/awp/plan-view";

// The unit is only known at request time, so this route renders on request.
export const instant = false;

export const metadata: Metadata = { title: "REG-AWP" };

export default async function AwpUnitPage({ params }: { params: Promise<{ unit: string }> }) {
  const unit = Number((await params).unit);
  if (!UNITS[unit]) notFound();
  return <PlanView key={unit} unit={unit} />;
}
