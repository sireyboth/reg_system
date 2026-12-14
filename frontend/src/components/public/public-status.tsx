import type { ReactNode } from "react";
import { Icon, type IconComponent } from "@/components/icons";
import { cn } from "@/lib/cn";

type Props = {
  icon: IconComponent;
  title: ReactNode;
  description?: ReactNode;
  /** neutral = gradient (coming soon, info); warning/danger tint the icon. */
  tone?: "neutral" | "warning" | "danger";
  action?: ReactNode;
};

/** Full-card message for a public page: "not published yet", "link not valid", "nothing found" … */
export function PublicStatus({ icon, title, description, tone = "neutral", action }: Props) {
  return (
    <div className="public-card exam-rise flex flex-col items-center px-6 py-10 text-center">
      <span className="relative mb-5 grid size-20 place-items-center">
        <span
          className={cn(
            "absolute inset-0 rounded-full",
            tone === "neutral" && "bg-primary-soft",
            tone === "warning" && "bg-warning-soft",
            tone === "danger" && "bg-danger-soft",
          )}
        />
        <span
          className={cn(
            "relative grid size-12 place-items-center rounded-2xl",
            tone === "neutral" && "public-icon",
            tone === "warning" && "bg-warning text-white",
            tone === "danger" && "bg-danger text-white",
          )}
        >
          <Icon icon={icon} size={22} />
        </span>
      </span>
      <h2 className="text-lg font-bold">{title}</h2>
      {description && <p className="mt-1.5 max-w-sm text-sm text-fg-muted">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
