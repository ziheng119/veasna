"use client";

// The "Connect another device" page: the links staff open on other devices, and what to do on each
// kind of device. Reachable without signing in, so it also helps a device that can't sign in yet.
// The main case: a Mac whose Chrome was refused local network access. Chrome then can't reach the
// host at all, but Safari can, so this page (opened in Safari) carries the fix.

import Link from "next/link";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { backend_url } from "@/constants/env_variable";
import {
  ConnectLinks, DeviceKind, HostNetwork, MAC_PRIVACY_SETTINGS_URL, connectLinks, detectDevice,
} from "@/lib/connectDevice";

const HEALTH_TIMEOUT_MS = 5000;

const TABS: { kind: DeviceKind; label: string }[] = [
  { kind: "mac", label: "Mac" },
  { kind: "windows", label: "Windows" },
  { kind: "ios", label: "iPhone or iPad" },
  { kind: "android", label: "Android" },
];

export function DeviceSteps({ kind, onMac }: { kind: DeviceKind; onMac: boolean }) {
  if (kind === "mac") {
    return (
      <div className="space-y-3 text-sm">
        <div>
          <h2 className="font-semibold">Safari</h2>
          <p>Works with no set-up.</p>
        </div>
        <div>
          <h2 className="font-semibold">Chrome</h2>
          <ol className="list-decimal space-y-2 pl-5">
            <li>The first time, macOS asks whether Chrome may find devices on local networks. Click <b>Allow</b>.</li>
            <li>
              Chrome shows <b>ERR_ADDRESS_UNREACHABLE</b>? Someone clicked Don&apos;t Allow earlier. Turn it back on:
              {onMac && (
                <Button asChild size="sm" className="my-2 flex w-fit">
                  <a href={MAC_PRIVACY_SETTINGS_URL}>Open Privacy &amp; Security settings</a>
                </Button>
              )}
              <span className="block">
                In System Settings, go to <b>Privacy &amp; Security</b> and click <b>Local Network</b>. Turn
                on <b>Google Chrome</b>, then quit Chrome (Cmd+Q) and open it again.
              </span>
            </li>
          </ol>
        </div>
      </div>
    );
  }
  const steps: Record<Exclude<DeviceKind, "mac">, string[]> = {
    windows: [
      "Nothing to set up. Open the link above in any browser.",
      "If the name doesn't load, or takes about 10 seconds, use the IP link.",
    ],
    ios: [
      "Open the link above in Safari.",
      "If asked to find devices on the local network, tap Allow.",
    ],
    android: [
      "Many Android phones and tablets can't open .local names.",
      "Use the IP link instead, and bookmark it.",
    ],
  };
  return (
    <ul className="list-disc space-y-2 pl-5 text-sm">
      {steps[kind].map((step) => <li key={step}>{step}</li>)}
    </ul>
  );
}

// Printed before the clinic opens and put up where staff set up devices.
function PrintCard({ links }: { links: ConnectLinks }) {
  return (
    <div className="hidden space-y-4 text-black print:block">
      <p className="text-sm font-bold tracking-wide text-primary">VEASNA</p>
      <h1 className="text-3xl font-bold">Join the clinic app</h1>
      <hr className="border-black" />
      <p>Connect to the clinic Wi-Fi, then open:</p>
      <p className="text-2xl font-bold break-all">{links.primary}</p>
      {links.fallbacks.length > 0 && <p>If that doesn&apos;t load: <b>{links.fallbacks.join(" or ")}</b></p>}
      <hr className="border-black" />
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
        <dt className="font-bold">Mac</dt>
        <dd>
          Use Safari, or click <b>Allow</b> when Chrome asks to find devices on local networks. Chrome
          won&apos;t load? Open <b>{links.primary}/connect</b> in <b>Safari</b> and follow the steps.
        </dd>
        <dt className="font-bold">Windows</dt>
        <dd>Nothing to set up.</dd>
        <dt className="font-bold">iPhone, iPad</dt>
        <dd>Tap <b>Allow</b> if asked about the local network.</dd>
        <dt className="font-bold">Android</dt>
        <dd>Use the IP link.</dd>
      </dl>
    </div>
  );
}

export default function ConnectDevice() {
  // undefined: not known (loading, or the host didn't answer); null: the online demo.
  const [network, setNetwork] = useState<HostNetwork | null | undefined>(undefined);
  const [device, setDevice] = useState<DeviceKind | null>(null);
  const [tab, setTab] = useState<DeviceKind>("mac");
  const [page, setPage] = useState({ protocol: "http:", hostname: "", port: "" });

  useEffect(() => {
    const kind = detectDevice(navigator.userAgent, navigator.maxTouchPoints);
    setDevice(kind);
    if (kind) setTab(kind);
    setPage({ protocol: location.protocol, hostname: location.hostname, port: location.port });

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), HEALTH_TIMEOUT_MS);
    // /health answers 503 with the same body when PostgreSQL is down; the addresses still hold.
    fetch(`${backend_url}/health`, { signal: controller.signal })
      .then((res) => res.json())
      .then((body) => { if ("network" in body) setNetwork(body.network); })
      .catch(() => { /* unknown: show this page's own address */ })
      .finally(() => clearTimeout(timer));
    return () => { clearTimeout(timer); controller.abort(); };
  }, []);

  const links = connectLinks(page, network ?? null);
  const isDemo = network === null;

  return (
    <div className="w-full max-w-xl">
      <div className="space-y-4 print:hidden">
        <Card className="border-border/80 shadow-md">
          <CardHeader className="space-y-2 border-b border-border/70 pb-5">
            <CardTitle className="text-2xl"><h1>Connect another device</h1></CardTitle>
            <CardDescription>
              {isDemo
                ? "This is the online demo. At a clinic, this page shows the links for the clinic Wi-Fi."
                : "On any device connected to the clinic Wi-Fi, open:"}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 pt-5">
            <p className="text-xl font-bold break-all text-primary sm:text-2xl">{page.hostname && links.primary}</p>
            {links.fallbacks.length > 0 && (
              <p className="text-sm text-muted-foreground">
                If that doesn&apos;t load: <b className="break-all text-foreground">{links.fallbacks.join(" or ")}</b>
              </p>
            )}
          </CardContent>
        </Card>

        {!isDemo && (
          <Card className="border-border/80 shadow-md">
            <CardContent className="space-y-4 pt-5">
              <div role="tablist" aria-label="Kind of device" className="flex flex-wrap gap-2">
                {TABS.map(({ kind, label }) => (
                  <Button
                    key={kind}
                    id={`connect-tab-${kind}`}
                    role="tab"
                    aria-selected={tab === kind}
                    aria-controls="connect-steps"
                    variant={tab === kind ? "default" : "outline"}
                    size="sm"
                    className="rounded-full"
                    onClick={() => setTab(kind)}
                  >
                    {label}
                  </Button>
                ))}
              </div>
              {device === tab && (
                <p className="w-fit rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-800">
                  This device
                </p>
              )}
              <div id="connect-steps" role="tabpanel" aria-labelledby={`connect-tab-${tab}`}>
                <DeviceSteps kind={tab} onMac={device === "mac"} />
              </div>
            </CardContent>
          </Card>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link href="/login" className="text-sm font-medium text-primary hover:underline">Back to sign in</Link>
          {!isDemo && <Button variant="outline" onClick={() => window.print()}>Print this as a card</Button>}
        </div>
      </div>
      <PrintCard links={links} />
    </div>
  );
}
