import type { ReactNode } from "react";
import { Icon, type IconComponent } from "@/components/icons";

type Props = {
  icon: IconComponent;
  title: ReactNode;
  /** Small pill above the title, e.g. the exam name. */
  eyebrow?: ReactNode;
  description?: ReactNode;
  /** Metadata chips under the description (use PublicChip). */
  chips?: ReactNode;
};

/**
 * Hero at the top of every public student page: glowing icon, gradient title, text and chips.
 * Centered; inside a `.public-wide` layout it aligns left on a computer (lg+), as a side column.
 */
export function PublicPageHeader({ icon, title, eyebrow, description, chips }: Props) {
  return (
    <div className="exam-rise mb-7 text-center lg:in-[.public-wide]:mb-0 lg:in-[.public-wide]:text-left">
      <span className="public-icon mx-auto mb-4 size-14 rounded-2xl lg:in-[.public-wide]:mx-0 lg:in-[.public-wide]:mb-6 lg:in-[.public-wide]:size-16">
        <Icon icon={icon} size={26} />
      </span>
      {eyebrow && (
        <p className="mx-auto mb-2.5 w-fit rounded-full lg:in-[.public-wide]:mx-0 border border-primary/20 bg-primary-soft px-3 py-1 text-xs font-semibold text-primary-soft-fg">
          {eyebrow}
        </p>
      )}
      <h1 className="exam-gradient-text text-[28px] leading-tight font-bold tracking-tight sm:text-[34px] lg:in-[.public-wide]:text-[44px] lg:in-[.public-wide]:leading-[1.15]">{title}</h1>
      {description && <p className="mx-auto mt-2 max-w-md text-base text-fg-muted lg:in-[.public-wide]:mx-0 lg:in-[.public-wide]:mt-3 lg:in-[.public-wide]:text-lg">{description}</p>}
      {chips && <div className="mt-4 flex flex-wrap justify-center gap-2 lg:in-[.public-wide]:mt-6 lg:in-[.public-wide]:justify-start">{chips}</div>}
    </div>
  );
}

/** Glass metadata pill (date, campus, term …). */
export function PublicChip({ icon, children }: { icon?: IconComponent; children: ReactNode }) {
  return (
    <span className="exam-chip">
      {icon && <Icon icon={icon} size={14} />}
      {children}
    </span>
  );
}
