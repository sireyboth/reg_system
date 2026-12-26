"use client";

import { CircleCheck } from "@/components/icons";
import { Button } from "@/components/ui";
import { signInPage } from "@/lib/auth/redirect";
import { LecturerFrame } from "./lecturer-frame";

/** The end of a visit for lecturers and office staff. A browser does not let a page close a tab the person opened. */
export function SignedOutView() {
  return (
    <LecturerFrame title="You are signed out" description="You can close this page now.">
      <p lang="km" className="mb-6 flex items-center justify-center gap-2 text-sm font-medium text-success lg:justify-start">
        <CircleCheck size={20} className="shrink-0" />
        អ្នកបានចាកចេញរួចហើយ។ អ្នកអាចបិទទំព័រនេះបាន។
      </p>
      <Button variant="outline" size="lg" fullWidth className="h-12 rounded-xl" onClick={() => window.location.assign(signInPage())}>
        Sign in again
      </Button>
    </LecturerFrame>
  );
}
