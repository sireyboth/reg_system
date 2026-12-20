import type { Metadata } from "next";
import { ContractsView } from "@/features/digital-docs/contracts-view";

export const metadata: Metadata = { title: "Contracts" };

export default function ContractsPage() {
  return <ContractsView />;
}
