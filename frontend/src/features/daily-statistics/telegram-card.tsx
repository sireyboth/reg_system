"use client";

import { useState } from "react";
import { Badge, Button, Card, Input, Switch, useToast } from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useRequest } from "@/hooks/use-request";
import { getErrorMessage } from "@/lib/api";
import { dailyApi, type TelegramSettings } from "./api";

/** Who gets the evening message, and a button to try it now. */
export function TelegramCard() {
  const { data, error } = useRequest((signal) => dailyApi.telegram(signal), {});
  // A campus user is refused, and then there is nothing to set up.
  if (error || !data) return null;
  return <TelegramForm saved={data} />;
}

function TelegramForm({ saved }: { saved: TelegramSettings }) {
  const toast = useToast();
  const [settings, setSettings] = useState(saved);
  const [to, setTo] = useState(saved.to);
  const [enabled, setEnabled] = useState(saved.enabled);
  const changed = to.trim() !== settings.to || enabled !== settings.enabled;
  const onError = (title: string) => (err: unknown) => {
    toast.error(title, { description: getErrorMessage(err) });
  };

  const save = useAsyncAction(
    async () => {
      const next = await dailyApi.saveTelegram({ to, enabled });
      setSettings(next);
      toast.success("Saved");
    },
    { onError: onError("Could not save") },
  );
  const send = useAsyncAction(
    async () => {
      await dailyApi.sendTelegram();
      toast.success("Sent to Telegram");
    },
    { onError: onError("Could not send") },
  );

  return (
    <Card>
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">Telegram report, every day at {settings.send_at} (Phnom Penh)</h2>
          {settings.to && <Badge tone={settings.ready ? "success" : "warning"}>{settings.ready ? "Connected to the bot" : "Has not started the bot yet"}</Badge>}
        </div>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <Input id="dt-to" label="Phone number or @username" value={to} onChange={(e) => setTo(e.target.value)} containerClassName="sm:w-72" />
          <Switch label="Send every day" checked={enabled} onChange={setEnabled} className="h-9 items-center justify-start" />
          <div className="flex gap-2">
            <Button loading={save.pending} loadingText="Saving…" disabled={!changed} onClick={() => void save.run()}>
              Save
            </Button>
            <Button variant="outline" loading={send.pending} loadingText="Sending…" disabled={changed || !settings.to} onClick={() => void send.run()}>
              Send now
            </Button>
          </div>
        </div>
        <p className="text-xs text-fg-muted">The person must first open the office bot, press Start and share their phone number. The message has totals only, no student names.</p>
      </div>
    </Card>
  );
}
