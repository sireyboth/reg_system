import type { Metadata } from "next";
import { CampusTransfersView } from "@/features/campus-transfers/campus-transfers-view";

export const metadata: Metadata = { title: "Campus Transfer" };

export default function CampusTransfersPage() {
  return <CampusTransfersView />;
}
