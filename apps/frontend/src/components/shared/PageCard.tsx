import * as React from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { STABLE_SCROLLBAR } from "@/lib/pageLayout";

interface PageCardProps {
  title: React.ReactNode;
  action?: React.ReactNode;
  headerExtra?: React.ReactNode;
  // Below the content, at the card's bottom edge (e.g. the queue's page buttons).
  footer?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  headerClassName?: string;
  contentClassName?: string;
  // Marks the card for the guided tour (lib/guide/steps.ts).
  tour?: string;
  // Extra data-* attributes on the card (e.g. data-queue-compact, see lib/pageLayout.ts).
  data?: Record<`data-${string}`, string | undefined>;
  // The heading level of the title, when it is a heading of the page (e.g. "h1" for the page's
  // main title). Plain text by default.
  titleAs?: "h1" | "h2";
}

export function PageCard({
  title,
  action,
  headerExtra,
  footer,
  children,
  className,
  headerClassName,
  contentClassName,
  tour,
  data,
  titleAs,
}: PageCardProps) {
  const Title = titleAs ?? "span";
  return (
    <Card data-tour={tour} {...data} className={cn("border-border xl:min-h-0 xl:max-h-full", className)}>
      <CardHeader className={cn("border-b border-border", headerClassName)}>
        <CardTitle className="flex items-center justify-between text-foreground">
          <Title className="min-w-0">{title}</Title>
          {action}
        </CardTitle>
        {headerExtra}
      </CardHeader>
      <CardContent className={cn("xl:min-h-0 xl:flex-1 xl:overflow-y-auto", STABLE_SCROLLBAR, contentClassName)}>{children}</CardContent>
      {footer}
    </Card>
  );
}
