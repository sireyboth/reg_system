"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useState, useSyncExternalStore } from "react";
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
import { useIsClient } from "@/hooks/use-is-client";
import { FOLDED_BOOT_STYLE_ID, foldedSectionsStore } from "@/lib/preferences";
import { useShell } from "./shell-context";

function isSectionActive(section: NavSection, pathname: string): boolean {
  return section.items.some((item) => (item.type === "group" ? isGroupActive(item, pathname) : isLinkActive(item, pathname)));
}

/** Renders navigation sections from config. Knows nothing about specific modules. */
export function SidebarNav({ sections, searching = false }: { sections: NavSection[]; /** Search results: every section stays open. */ searching?: boolean }) {
  const pathname = usePathname();
  const folded = useSyncExternalStore(foldedSectionsStore.subscribe, foldedSectionsStore.get, foldedSectionsStore.getServerSnapshot);
  const foldedIds = useMemo(() => new Set(folded.split(",").filter(Boolean)), [folded]);
  const isClient = useIsClient();

  // The boot script folds saved sections with a temporary <style> so they never flash open on
  // reload. Once React renders with the stored value (isClient), it takes over and the style goes.
  useLayoutEffect(() => {
    if (isClient) document.getElementById(FOLDED_BOOT_STYLE_ID)?.remove();
  }, [isClient]);

  const setFolded = useCallback(
    (id: string, fold: boolean) => {
      const next = new Set(foldedIds);
      if (fold) next.add(id);
      else next.delete(id);
      foldedSectionsStore.set([...next].join(","));
    },
    [foldedIds],
  );

  // Landing on a page inside a folded section unfolds it, so the current page is always visible.
  const active = sections.find((section) => isSectionActive(section, pathname));
  useEffect(() => {
    if (active && foldedIds.has(active.id)) setFolded(active.id, false);
    // Only on navigation: the person may fold the current section afterwards.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  return (
    <div className="flex flex-col gap-3">
      {sections.map((section) =>
        section.label ? (
          <NavSectionFold
            key={section.id}
            section={section}
            open={searching || !foldedIds.has(section.id)}
            onToggle={() => !searching && setFolded(section.id, !foldedIds.has(section.id))}
          />
        ) : (
          <div key={section.id} className="flex flex-col gap-0.5">
            <NavItems section={section} />
          </div>
        ),
      )}
    </div>
  );
}

function NavItems({ section }: { section: NavSection }) {
  return section.items.map((item) =>
    item.type === "group" ? <NavGroup key={item.id} group={item} /> : <NavLink key={item.id} item={item} />,
  );
}

/** A labelled section whose heading folds its links away. The icon rail always shows every icon. */
function NavSectionFold({ section, open, onToggle }: { section: NavSection; open: boolean; onToggle: () => void }) {
  const panelId = useId();
  const { isRail } = useShell();
  const shown = open || isRail;

  return (
    <div className="flex flex-col" data-nav-section={section.id}>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-controls={panelId}
        tabIndex={isRail ? -1 : undefined}
        className="sidebar-section-label sidebar-fade nav-section-toggle"
      >
        {section.icon && <Icon icon={section.icon} size={14} />}
        <span className="truncate">{section.label}</span>
        <Icon icon={ChevronRight} size={13} className="nav-chevron" />
      </button>
      <div id={panelId} className="nav-section-panel" data-open={shown || undefined}>
        <div>
          <div className="nav-section-items flex flex-col gap-0.5 pt-0.5" inert={!shown}>
            <NavItems section={section} />
          </div>
        </div>
      </div>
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
