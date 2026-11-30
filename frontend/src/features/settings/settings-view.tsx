"use client";

import { LogOut, Monitor, Moon, Sun, type IconComponent } from "@/components/icons";
import { useShell } from "@/components/layout/shell-context";
import { Avatar, Button, Card, PageContainer, PageHeader, RadioGroup, Switch } from "@/components/ui";
import { Icon } from "@/components/icons";
import type { ThemePreference } from "@/lib/preferences";
import { useAuth } from "@/providers/auth-provider";
import { useTheme } from "@/providers/theme-provider";

const themeOptions: { value: ThemePreference; label: string; description: string; icon: IconComponent }[] = [
  { value: "light", label: "Light", description: "Bright surfaces for well-lit rooms.", icon: Sun },
  { value: "dark", label: "Dark", description: "Dimmed surfaces for low light and long sessions.", icon: Moon },
  { value: "system", label: "System", description: "Follow the operating system setting.", icon: Monitor },
];

export function SettingsView() {
  const { preference, setPreference } = useTheme();
  const { collapsed, setCollapsed, requestLogout } = useShell();
  const { user } = useAuth();

  return (
    <PageContainer width="narrow">
      <PageHeader title="Settings" description="Preferences are saved in this browser." />

      <div className="flex flex-col gap-6">
        <Card title="Appearance" description="Choose how the interface looks.">
          <RadioGroup<ThemePreference>
            legend={<span className="sr-only">Theme</span>}
            value={preference}
            onChange={setPreference}
            options={themeOptions.map((option) => ({
              value: option.value,
              description: option.description,
              label: (
                <span className="inline-flex items-center gap-2">
                  <Icon icon={option.icon} size={16} className="text-fg-muted" />
                  {option.label}
                </span>
              ),
            }))}
          />
        </Card>

        <Card title="Layout">
          <Switch
            label="Compact sidebar"
            description="Show only icons in the sidebar on large screens."
            checked={collapsed}
            onChange={setCollapsed}
          />
        </Card>

        {user && (
          <Card title="Account">
            <div className="flex flex-wrap items-center gap-4">
              <Avatar name={user.name} src={user.avatarUrl} size="md" />
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{user.name}</p>
                <p className="truncate text-sm text-fg-muted">{user.email}</p>
              </div>
              <Button variant="danger-soft" leftIcon={LogOut} iconMotion="nudge" onClick={requestLogout}>
                Log out
              </Button>
            </div>
          </Card>
        )}
      </div>
    </PageContainer>
  );
}
