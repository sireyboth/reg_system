"use client";

import { useState } from "react";
import {
  ChevronRight,
  Download,
  Ellipsis,
  Pencil,
  Plus,
  RefreshCw,
  Settings,
  Trash,
  User,
} from "@/components/icons";
import {
  Avatar,
  Badge,
  Breadcrumb,
  Button,
  ConfirmationDialog,
  Drawer,
  Dropdown,
  IconButton,
  IconTile,
  Input,
  Modal,
  PageContainer,
  PageHeader,
  RowActions,
  Tabs,
  Tooltip,
  useToast,
} from "@/components/ui";
import { DemoRow, DemoSection } from "./demo-section";
import { wait } from "./demo-data";

export function ActionsView() {
  const toast = useToast();
  const [modalOpen, setModalOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const simulateSave = async () => {
    setSaving(true);
    await wait(1200);
    setSaving(false);
    toast.success("Changes saved");
  };

  return (
    <PageContainer>
      <PageHeader
        title="Actions & Overlays"
        description="Buttons, menus, dialogs and navigation primitives. Every module should compose these instead of building its own."
        actions={
          <Button leftIcon={Plus} iconMotion="rotate">
            Primary action
          </Button>
        }
      />

      <div className="grid gap-6">
        <DemoSection title="Typography" description="Kantumruy Pro is the only typeface, for Khmer and Latin text alike.">
          <div className="flex flex-col gap-2">
            <p className="text-3xl font-semibold tracking-tight">ប្រព័ន្ធគ្រប់គ្រងការចុះឈ្មោះ</p>
            <p className="text-xl font-medium">Registration management system</p>
            <p className="text-base text-fg-muted">
              Body text at 16px. សូមស្វាគមន៍មកកាន់ប្រព័ន្ធ — regular weight with comfortable line height for long reading.
            </p>
            <p className="text-sm text-fg-muted">Small text at 14px is the default interface size.</p>
            <p className="flex flex-wrap gap-x-4 text-sm">
              <span className="font-light">Light 300</span>
              <span className="font-normal">Regular 400</span>
              <span className="font-medium">Medium 500</span>
              <span className="font-semibold">Semibold 600</span>
              <span className="font-bold">Bold 700</span>
            </p>
          </div>
        </DemoSection>

        <DemoSection title="Buttons" description="Variants, sizes, icons and loading. Loading disables the button and keeps its width.">
          <div className="flex flex-col gap-4">
            <DemoRow>
              <Button>Primary</Button>
              <Button variant="secondary">Secondary</Button>
              <Button variant="outline">Outline</Button>
              <Button variant="ghost">Ghost</Button>
              <Button variant="danger">Danger</Button>
              <Button variant="danger-soft">Danger soft</Button>
            </DemoRow>
            <DemoRow>
              <Button size="sm">Small</Button>
              <Button size="md">Medium</Button>
              <Button size="lg">Large</Button>
              <Button disabled>Disabled</Button>
            </DemoRow>
            <DemoRow>
              <Button variant="outline" leftIcon={Download} iconMotion="nudge-down">
                Export
              </Button>
              <Button variant="outline" rightIcon={ChevronRight}>
                Continue
              </Button>
              <Button loading={saving} loadingText="Saving…" onClick={simulateSave}>
                Save changes
              </Button>
            </DemoRow>
          </div>
        </DemoSection>

        <div className="grid gap-6 lg:grid-cols-2">
          <DemoSection title="Icon buttons & tooltips" description="Icon-only actions always carry a label for screen readers.">
            <DemoRow>
              <IconButton icon={Pencil} label="Edit" tooltip />
              <IconButton icon={Settings} label="Settings" motion="rotate" variant="outline" tooltip />
              <IconButton icon={RefreshCw} label="Refresh" motion="spin" variant="secondary" tooltip />
              <IconButton icon={Trash} label="Delete" variant="danger" motion="wiggle" tooltip />
              <IconButton icon={RefreshCw} label="Loading" loading />
              <Tooltip content="Tooltips work on any element" side="right">
                <Badge tone="info">Hover me</Badge>
              </Tooltip>
            </DemoRow>
          </DemoSection>

          <DemoSection title="Dropdown menu" description="Arrow keys, Home/End, Escape and outside click supported.">
            <DemoRow>
              <Dropdown
                items={[
                  { type: "label", id: "l", label: "Record" },
                  { id: "edit", label: "Edit", icon: Pencil, onSelect: () => toast.info("Edit selected") },
                  { id: "export", label: "Export", icon: Download, description: "CSV or PDF", onSelect: () => toast.info("Export selected") },
                  { id: "disabled", label: "Archive (no permission)", icon: Settings, disabled: true, onSelect: () => {} },
                  { type: "separator", id: "s" },
                  { id: "delete", label: "Delete", icon: Trash, danger: true, onSelect: () => setConfirmOpen(true) },
                ]}
                trigger={(props) => (
                  <Button {...props} variant="outline" rightIcon={ChevronRight} iconMotion="rotate">
                    Options
                  </Button>
                )}
              />
              <Dropdown
                align="end"
                items={[
                  { id: "profile", label: "View profile", icon: User, onSelect: () => toast.info("Profile") },
                  { id: "delete", label: "Remove", icon: Trash, danger: true, onSelect: () => setConfirmOpen(true) },
                ]}
                trigger={({ ref, ...props }) => (
                  <IconButton ref={ref} {...props} icon={Ellipsis} label="More actions" variant="outline" />
                )}
              />
            </DemoRow>
            <DemoRow>
              <span className="text-[13px] text-fg-muted">Table rows use RowActions: up to 2 actions inline,</span>
              <RowActions
                subject="Sokha Chan"
                actions={[
                  { id: "edit", label: "Edit", icon: Pencil, onSelect: () => toast.info("Edit selected") },
                  { id: "delete", label: "Delete", icon: Trash, danger: true, onSelect: () => setConfirmOpen(true) },
                ]}
              />
              <span className="text-[13px] text-fg-muted">3 or more in a menu</span>
              <RowActions
                subject="Dara Kim"
                actions={[
                  { id: "view", label: "View profile", icon: User, onSelect: () => toast.info("Profile") },
                  { id: "edit", label: "Edit", icon: Pencil, onSelect: () => toast.info("Edit selected") },
                  { id: "export", label: "Export", icon: Download, onSelect: () => toast.info("Export selected") },
                  { id: "delete", label: "Delete", icon: Trash, danger: true, onSelect: () => setConfirmOpen(true) },
                ]}
              />
            </DemoRow>
          </DemoSection>
        </div>

        <DemoSection title="Dialogs" description="shadcn/ui Dialog, Sheet and AlertDialog (Radix): focus is trapped and restored, background is inert, Escape closes.">
          <DemoRow>
            <Button variant="outline" onClick={() => setModalOpen(true)}>
              Open modal
            </Button>
            <Button variant="outline" onClick={() => setDrawerOpen(true)}>
              Open drawer
            </Button>
            <Button variant="danger-soft" leftIcon={Trash} iconMotion="wiggle" onClick={() => setConfirmOpen(true)}>
              Delete record
            </Button>
          </DemoRow>
        </DemoSection>

        <div className="grid gap-6 lg:grid-cols-2">
          <DemoSection title="Tabs">
            <Tabs
              label="Example tabs"
              items={[
                { value: "overview", label: "Overview", content: <p className="text-sm text-fg-muted">Overview content. Use arrow keys to move between tabs.</p> },
                { value: "activity", label: "Activity", content: <p className="text-sm text-fg-muted">Activity content.</p> },
                { value: "settings", label: "Settings", icon: Settings, content: <p className="text-sm text-fg-muted">Settings content.</p> },
                { value: "disabled", label: "Disabled", disabled: true },
              ]}
            />
          </DemoSection>

          <DemoSection title="Badges, avatars, icon tiles & breadcrumb">
            <div className="flex flex-col gap-4">
              <DemoRow>
                <Badge>Neutral</Badge>
                <Badge tone="primary">Primary</Badge>
                <Badge tone="success" dot>
                  Active
                </Badge>
                <Badge tone="warning" dot>
                  Pending
                </Badge>
                <Badge tone="danger" dot>
                  Suspended
                </Badge>
                <Badge tone="info">Info</Badge>
              </DemoRow>
              <DemoRow>
                <Avatar name="Sokha Chan" size="xs" />
                <Avatar name="Dara Kim" size="sm" />
                <Avatar name="Vanna Sok" size="md" />
                <Avatar name="Bopha Heng" size="lg" />
                <Avatar name="Broken Image" src="/missing-avatar.png" size="md" />
              </DemoRow>
              <DemoRow>
                <IconTile icon={User} />
                <IconTile icon={User} tone="blue" />
                <IconTile icon={Download} tone="green" />
                <IconTile icon={Settings} tone="orange" />
                <IconTile icon={Pencil} tone="purple" />
                <IconTile icon={Trash} tone="rose" />
              </DemoRow>
              <Breadcrumb items={[{ label: "Students", href: "/" }, { label: "Profile", href: "/" }, { label: "Sokha Chan" }]} />
            </div>
          </DemoSection>
        </div>
      </div>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Edit details"
        description="Modals are for short, focused tasks."
        footer={
          <>
            <Button variant="outline" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => {
                setModalOpen(false);
                toast.success("Details updated");
              }}
            >
              Save
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <Input label="Display name" defaultValue="Sokha Chan" />
          <Input label="Email" type="email" defaultValue="sokha.chan@example.com" />
        </div>
      </Modal>

      <Drawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title="Record details"
        description="Drawers keep the page context visible."
        footer={
          <Button variant="outline" onClick={() => setDrawerOpen(false)}>
            Close
          </Button>
        }
      >
        <div className="flex flex-col gap-4">
          <div className="flex items-center gap-3">
            <Avatar name="Sokha Chan" size="md" />
            <div>
              <p className="font-medium">Sokha Chan</p>
              <p className="text-sm text-fg-muted">sokha.chan@example.com</p>
            </div>
          </div>
          <Badge tone="success" dot>
            Active
          </Badge>
        </div>
      </Drawer>

      <ConfirmationDialog
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirm={async () => {
          await wait(1200);
          toast.success("Record deleted");
        }}
        title="Delete this record?"
        description="This action cannot be undone. The record will be permanently removed."
        confirmLabel="Delete"
        pendingLabel="Deleting…"
        tone="danger"
      />
    </PageContainer>
  );
}
