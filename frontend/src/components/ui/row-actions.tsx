"use client";

import { Ellipsis, type IconComponent } from "@/components/icons";
import { Dropdown } from "./dropdown";
import { IconButton } from "./icon-button";

export type RowAction = {
  id: string;
  label: string;
  icon: IconComponent;
  onSelect: () => void;
  danger?: boolean;
  disabled?: boolean;
  /**
   * Not allowed on this row (permission, protected record). Shown inline it keeps an empty slot so
   * the icons stay in the same column on every row; in the menu it is left out.
   */
  hidden?: boolean;
};

export type RowActionsProps = {
  /** What the row is, used in accessible names: "Edit user, Sokha Chan". */
  subject: string;
  /** Every action the table offers, in a fixed order; mark the ones this row lacks as `hidden`. */
  actions: RowAction[];
  /** Up to this many actions show as icon buttons; more collapse into a "⋯" menu. */
  inlineLimit?: number;
};

/**
 * The one way to put actions on a table row.
 * - Few actions (default up to 2): icon buttons with tooltips, one click, aligned across rows.
 * - Many actions: a single "⋯" menu, danger actions last after a separator.
 */
export function RowActions({ subject, actions, inlineLimit = 2 }: RowActionsProps) {
  const visible = actions.filter((a) => !a.hidden);
  if (visible.length === 0) return null;

  if (actions.length <= inlineLimit) {
    return (
      <div className="row-actions flex justify-end gap-1">
        {actions.map((a) =>
          a.hidden ? (
            <span key={a.id} className="size-8 shrink-0" aria-hidden="true" />
          ) : (
            <IconButton
              key={a.id}
              icon={a.icon}
              label={`${a.label}, ${subject}`}
              variant={a.danger ? "danger" : "ghost"}
              size="sm"
              motion="none"
              disabled={a.disabled}
              tooltip
              onClick={a.onSelect}
            />
          ),
        )}
      </div>
    );
  }

  const safe = visible.filter((a) => !a.danger);
  const danger = visible.filter((a) => a.danger);
  return (
    <div className="row-actions flex justify-end">
      <Dropdown
        align="end"
        items={[
          ...safe.map((a) => ({ ...a, type: "item" as const })),
          ...(safe.length && danger.length ? [{ type: "separator" as const, id: "sep" }] : []),
          ...danger.map((a) => ({ ...a, type: "item" as const })),
        ]}
        trigger={(props) => <IconButton {...props} icon={Ellipsis} label={`Actions for ${subject}`} size="sm" motion="none" />}
      />
    </div>
  );
}
