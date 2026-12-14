"use client";

import Link from "next/link";
import * as Menu from "@radix-ui/react-dropdown-menu";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

export interface PageLink {
  href: string;
  label: string;
}

/**
 * The top bar's page links folded into one button, for phones: the button names the page you are
 * on, and opens the same links in the same order as the row shown on wider screens.
 */
export default function PageMenu({ links, isActive, className }: {
  links: readonly PageLink[];
  isActive: (href: string) => boolean;
  className?: string;
}) {
  const current = links.find(link => isActive(link.href));

  return (
    <Menu.Root modal={false}>
      <Menu.Trigger asChild>
        <button type="button" data-tour="nav"
          className={cn(
            "group inline-flex h-9 min-w-0 items-center gap-1.5 rounded-lg bg-primary/10 px-3 text-sm font-semibold text-primary outline-none pointer-coarse:h-11",
            "transition-[background-color,transform] duration-200 active:scale-95 focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transform-none",
            className,
          )}>
          <span className="truncate">{current?.label ?? "Pages"}</span>
          <ChevronDown className="size-4 shrink-0 transition-transform duration-200 group-data-[state=open]:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
        </button>
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content align="start" sideOffset={6} collisionPadding={8}
          className="z-50 min-w-[14rem] max-w-[calc(100vw-1rem)] rounded-xl border border-border bg-popover p-1.5 text-popover-foreground shadow-lg outline-none">
          {links.map(link => {
            const active = isActive(link.href);
            return (
              <Menu.Item key={link.href} asChild>
                <Link href={link.href} aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex min-h-11 select-none items-center justify-between gap-3 rounded-lg px-3 text-sm font-semibold outline-none",
                    "data-[highlighted]:bg-accent",
                    active ? "text-primary" : "text-foreground",
                  )}>
                  {link.label}
                  {active && <Check className="size-4 shrink-0" aria-hidden="true" />}
                </Link>
              </Menu.Item>
            );
          })}
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}
