"use client";

import { useCallback, useEffect, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { backend_url } from "@/constants/env_variable";
import { apiFetch, readError } from "@/lib/api/request";
import { useUserStore } from "@/stores/useUserStore";

type Point = {
  id: string;
  source: string;
  generation: string;
  snapshotAt: string;
  ageSeconds: number;
  size?: number;
  durationMs?: number;
};
type Status = {
  enabled: boolean;
  role: string;
  source?: string;
  generation?: string;
  local?: Point | null;
  spare?: { connected: boolean; latest: Point | null };
  cloud?: {
    state: string;
    queued: number;
    bytes: number;
    latest: Point | null;
  };
  restoreTest?: { id: string; at: string; passed: boolean } | null;
  warnings: string[];
};
function RecoveryPoint({ value }: { value?: Point | null }) {
  if (!value)
    return (
      <p className="text-sm text-muted-foreground">
        No verified recovery point recorded.
      </p>
    );
  return (
    <div className="space-y-1 text-sm">
      <p>
        {new Date(value.snapshotAt).toLocaleString()} ·{" "}
        {Math.floor(value.ageSeconds / 60)} minutes old
      </p>
      <p className="break-all text-xs text-muted-foreground">
        Backup {value.id}
      </p>
      {value.size !== undefined && (
        <p>
          {(value.size / 1024 / 1024).toFixed(2)} MiB
          {value.durationMs !== undefined
            ? ` · ${(value.durationMs / 1000).toFixed(1)} seconds to create`
            : ""}
        </p>
      )}
    </div>
  );
}
export default function BackupsPage() {
  const [status, setStatus] = useState<Status | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    const token = useUserStore.getState().user?.token;
    if (!token) return;
    try {
      const response = await apiFetch(`${backend_url}/api/recovery/status`, {
        cache: "no-store",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok)
        throw new Error(
          await readError(response, "Could not read backup status"),
        );
      setStatus(await response.json());
      setError("");
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Could not read backup status.",
      );
    }
  }, []);
  useEffect(() => {
    void load();
    const timer = setInterval(() => {
      void load();
    }, 15000);
    return () => clearInterval(timer);
  }, [load]);
  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6 pb-8">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold">Backups</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Protection status. Clinical saves remain available during backup
            failures.
          </p>
        </div>
        <Button
          variant="outline"
          onClick={() => {
            void load();
          }}
        >
          Refresh
        </Button>
      </header>
      {error && (
        <p role="alert" className="text-destructive">
          {error} Displayed information may be out of date.
        </p>
      )}
      {status && (
        <>
          <p className="text-sm">
            Recovery {status.enabled ? "enabled" : "disabled"} · Role:{" "}
            {status.role}
          </p>
          <div aria-live="polite" className="space-y-2">
            {status.warnings.map((message) => (
              <p
                key={message}
                className="rounded-lg border border-amber-500/50 bg-amber-50 p-3 text-sm text-amber-950"
              >
                {message}
              </p>
            ))}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Local snapshot</CardTitle>
              </CardHeader>
              <CardContent>
                <RecoveryPoint value={status.local} />
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>
                  Spare {status.spare?.connected ? "connected" : "disconnected"}
                </CardTitle>
              </CardHeader>
              <CardContent>
                <RecoveryPoint value={status.spare?.latest} />
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>
                  Cloud: {status.cloud?.state || "disabled"}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                <RecoveryPoint value={status.cloud?.latest} />
                <p className="text-sm text-muted-foreground">
                  {status.cloud?.queued || 0} queued ·{" "}
                  {((status.cloud?.bytes || 0) / 1024 / 1024).toFixed(2)} MiB
                  uploaded for current job
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>Restore test</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                {status.restoreTest ? (
                  <>
                    <p>
                      {status.restoreTest.passed ? "Passed" : "Failed"} ·{" "}
                      {new Date(status.restoreTest.at).toLocaleString()}
                    </p>
                    <p className="break-all text-xs">
                      Backup {status.restoreTest.id}
                    </p>
                  </>
                ) : (
                  <p>No restore test recorded on this host.</p>
                )}
                <p className="text-muted-foreground">
                  Transfer verification checks artifact integrity. A restore
                  test separately checks the database. Run a recovery drill
                  before each trip.
                </p>
              </CardContent>
            </Card>
          </div>
          <p className="text-sm text-muted-foreground">
            Five minutes is the target cadence. Copy time and disconnections can
            make protection older. Changes after the newest usable off-device
            snapshot may be lost if primary storage is lost.
          </p>
          {status.source && (
            <p className="break-all text-xs text-muted-foreground">
              Active source {status.source} · History {status.generation}
            </p>
          )}
        </>
      )}
    </div>
  );
}
