import { House, SearchX } from "@/components/icons";
import { ButtonLink, EmptyState } from "@/components/ui";

export default function NotFound() {
  return (
    <main className="flex min-h-dvh items-center justify-center p-6">
      <EmptyState
        icon={SearchX}
        title="Page not found"
        description="The page you are looking for does not exist or has been moved."
        action={
          <ButtonLink href="/" variant="outline" leftIcon={House}>
            Back to dashboard
          </ButtonLink>
        }
      />
    </main>
  );
}
