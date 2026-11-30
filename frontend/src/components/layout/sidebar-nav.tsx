"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useId, useState } from "react";
import { ChevronRight, Icon } from "@/components/icons";
import { Tooltip } from "@/components/ui/tooltip";
import {
  isGroupActive,
  isLinkActive,
  type NavGroupItem,
  type NavLinkItem,
  type NavSection,
} from "@/config/navigation";
import { cn } from "@/lib/cn";
import { matchesMedia, MEDIA } from "@/hooks/use-media-query";
import { useShell } from "./shell-context";

/** Renders navigation sections from config. Knows nothing about specific modules. */
export function SidebarNav({ sections }: { sections: NavSection[] }) {
  return (
    <div className="flex flex-col gap-4">
      {sections.map((section) => (
        <div key={section.id} className="flex flex-col gap-0.5">
          {section.label && (
            <p className="sidebar-section-label sidebar-fade px-2.5 pt-0.5 text-[11.5px] font-semibold uppercase tracking-[0.05em] text-fg-muted">
              {section.label}
            </p>
          )}
          {section.items.map((item) =>
            item.type === "group" ? <NavGroup key={item.id} group={item} /> : <NavLink key={item.id} item={item} />,
          )}
        </div>
      ))}
    </div>
  );
}

function NavLink({ item, nested = false }: { item: NavLinkItem; nested?: boolean }) {
  const pathname = usePathname();
  const { isRail, setMobileOpen } = useShell();
  const active = isLinkActive(item, pathname);

  const link = (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      data-active={active || undefined}
      onNavigate={() => setMobileOpen(false)}
      className={cn("nav-item motion-host", nested && "nav-subitem")}
    >
      {item.icon && <Icon icon={item.icon} size={16} />}
      <span className="sidebar-fade truncate">{item.label}</span>
      {item.badge && (
        <span className="sidebar-fade ml-auto rounded-md bg-surface-active px-2 text-[11.5px] font-semibold leading-5">
          {item.badge}
        </span>
      )}
    </Link>
  );

  if (nested) return link;
  return (
    <Tooltip content={item.label} side="right" disabled={!isRail} className="flex w-full">
      {link}
    </Tooltip>
  );
}

function NavGroup({ group }: { group: NavGroupItem }) {
  const pathname = usePathname();
  const panelId = useId();
  const { isRail, setCollapsed, setMobileOpen } = useShell();
  const childActive = isGroupActive(group, pathname);
  const [open, setOpen] = useState(childActive);

  // Auto-expand when navigation lands inside this group.
  const [lastPath, setLastPath] = useState(pathname);
  if (pathname !== lastPath) {
    setLastPath(pathname);
    if (childActive && !open) setOpen(true);
  }

  const onClick = () => {
    if (isRail) {
      // In the icon rail there is no room for children: expand the sidebar and open the group.
      if (matchesMedia(MEDIA.desktop)) setCollapsed(false);
      else setMobileOpen(true);
      setOpen(true);
      return;
    }
    setOpen((o) => !o);
  };

  return (
    <div>
      <Tooltip content={group.label} side="right" disabled={!isRail} className="flex w-full">
        <button
          type="button"
          onClick={onClick}
          aria-expanded={open}
          aria-controls={panelId}
          data-child-active={childActive || undefined}
          data-active={(isRail && childActive) || undefined}
          className="nav-item motion-host"
        >
          <Icon icon={group.icon} size={16} />
          <span className="sidebar-fade truncate">{group.label}</span>
          <Icon icon={ChevronRight} size={15} className="nav-chevron sidebar-fade text-fg-muted" />
        </button>
      </Tooltip>
      <div id={panelId} className="nav-group-panel" data-open={open || undefined}>
        <div>
          <div className="nav-subtree flex flex-col gap-0.5 pt-0.5" inert={!open}>
            {group.children.map((child) => (
              <NavLink key={child.id} item={child} nested />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
