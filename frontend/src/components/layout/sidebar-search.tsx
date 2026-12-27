"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Icon, Search } from "@/components/icons";
import { SearchInput } from "@/components/ui/search-input";
import { Tooltip } from "@/components/ui/tooltip";
import { MEDIA, matchesMedia } from "@/hooks/use-media-query";
import { useShell } from "./shell-context";

type SidebarSearchProps = {
  query: string;
  onSearch: (query: string) => void;
  /** Page opened with Enter: the best match for `query`. */
  bestHref: string | null;
};

/** Search box above the menu. The icon rail has no room for it: there, an icon opens the sidebar and starts the search. */
export function SidebarSearch({ query, onSearch, bestHref }: SidebarSearchProps) {
  const router = useRouter();
  const { isRail, setCollapsed, setMobileOpen } = useShell();
  const [focusOnOpen, setFocusOnOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  // Not autoFocus: the box is still hidden by the rail's CSS when it is added to the page, and a hidden input takes no focus.
  useEffect(() => {
    if (!isRail && focusOnOpen) boxRef.current?.querySelector("input")?.focus();
  }, [isRail, focusOnOpen]);

  if (isRail) {
    const open = () => {
      setFocusOnOpen(true);
      if (matchesMedia(MEDIA.desktop)) setCollapsed(false);
      else setMobileOpen(true);
    };
    return (
      <Tooltip content="Search menu" side="right" className="flex w-full">
        <button type="button" onClick={open} aria-label="Search menu" className="nav-item motion-host">
          <Icon icon={Search} size={16} />
        </button>
      </Tooltip>
    );
  }

  return (
    <div
      ref={boxRef}
      role="search"
      className="sidebar-fade"
      // On the wrapper: an onKeyDown given to SearchInput would replace its own Escape-to-clear.
      onKeyDown={(e) => {
        if (e.key !== "Enter" || e.nativeEvent.isComposing || !(e.target instanceof HTMLInputElement) || !bestHref) return;
        e.preventDefault();
        setMobileOpen(false);
        router.push(bestHref);
      }}
    >
      <SearchInput defaultValue={query} onSearch={onSearch} debounceMs={0} label="Search menu" placeholder="Search menu…" />
    </div>
  );
}
