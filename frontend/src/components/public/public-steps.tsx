import { Icon, type IconComponent } from "@/components/icons";

/**
 * "How it works" list under the hero of a public page: icon, text and step number per row. Only on a
 * computer (lg+), where the hero has a column of its own; a phone goes straight to the form.
 */
export function PublicSteps({ steps }: { steps: { icon: IconComponent; text: string }[] }) {
  return (
    <ol className="exam-rise mt-10 hidden max-w-md gap-3 lg:grid" style={{ animationDelay: "120ms" }}>
      {steps.map((step, i) => (
        <li key={step.text} className="flex items-center gap-4 rounded-2xl border border-border/70 bg-surface/50 px-4 py-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary-soft text-primary-soft-fg">
            <Icon icon={step.icon} size={20} />
          </span>
          <span className="text-base font-medium">{step.text}</span>
          <span className="ml-auto text-sm font-semibold text-fg-subtle tabular-nums">0{i + 1}</span>
        </li>
      ))}
    </ol>
  );
}
