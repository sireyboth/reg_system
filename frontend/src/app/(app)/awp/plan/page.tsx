import type { Metadata } from "next";
import { PlanView } from "@/features/awp/plan-view";

export const metadata: Metadata = { title: "REG-AWP Work Plan" };

export default function Page() {
  return <PlanView />;
}
