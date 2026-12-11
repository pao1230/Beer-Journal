"use client";

import { Info } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { useI18n } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";

/**
 * Its children, followed by an ⓘ button that shows or hides a short explanation underneath.
 * Spans only, so it can sit inside a heading.
 */
export function InfoToggle({ children, info, className }: { children: ReactNode; info: string; className?: string }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <span className="block">
      <span className={cn("flex items-center gap-1", className)}>
        {children}
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          aria-controls={id}
          aria-label={t("What happens in this step")}
          title={t("What happens in this step")}
          className={cn(
            "inline-flex size-9 shrink-0 items-center justify-center rounded-full text-muted-foreground transition hover:bg-muted hover:text-foreground",
            open && "text-primary",
          )}
        >
          <Info className="size-[18px]" aria-hidden />
        </button>
      </span>
      <span id={id} hidden={!open} className="mb-2 block rounded-md bg-muted px-3 py-2 text-sm font-normal text-muted-foreground">
        {info}
      </span>
    </span>
  );
}
