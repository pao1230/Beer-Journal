import Link from "next/link";
import { INGREDIENT_TYPES } from "@/lib/brewing";
import { filterHref, toggleType } from "@/lib/list-filter";
import { getI18n } from "@/lib/i18n/server";
import { cn } from "@/lib/utils";
import type { IngredientType } from "@/generated/prisma/enums";

const chip = "rounded-full px-4 py-2 text-sm whitespace-nowrap transition";
const off = "bg-muted hover:bg-border";
const allOn = "bg-foreground text-background";
// Each type gets its own fill when selected: malt amber, hop green, yeast yellow, honey orange,
// syrup brown, fruit rose, water blue, other violet.
const typeOn: Record<IngredientType, string> = {
  GRAIN: "bg-amber-700 text-white dark:bg-amber-400 dark:text-amber-950",
  HOP: "bg-green-700 text-white dark:bg-green-400 dark:text-green-950",
  YEAST: "bg-yellow-400 text-yellow-950 dark:bg-yellow-300",
  HONEY: "bg-orange-500 text-orange-950 dark:bg-orange-400",
  SYRUP: "bg-stone-700 text-white dark:bg-stone-300 dark:text-stone-950",
  FRUIT: "bg-rose-600 text-white dark:bg-rose-400 dark:text-rose-950",
  WATER: "bg-sky-700 text-white dark:bg-sky-400 dark:text-sky-950",
  OTHER: "bg-violet-600 text-white dark:bg-violet-400 dark:text-violet-950",
};

/** Tap to add or remove a type; "All" clears the selection. Other filters are kept. */
export async function TypeChips({
  path,
  params,
  selected,
  brewing,
}: {
  path: string;
  params: Record<string, string | undefined>;
  selected: IngredientType[];
  /** Adds an on/off chip for "used in unfinished brews" (the `brewing=1` param). */
  brewing?: { on: boolean; count: number };
}) {
  const { t } = await getI18n();
  return (
    <nav aria-label={t("Filter by type")} className="mb-4 flex flex-wrap gap-2">
      <Link
        href={filterHref(path, params, [])}
        scroll={false}
        aria-current={selected.length === 0 ? "true" : undefined}
        className={cn(chip, selected.length === 0 ? allOn : off)}
      >
        {t("All")}
      </Link>
      {brewing && (
        <Link
          href={filterHref(path, { ...params, brewing: brewing.on ? undefined : "1" }, selected)}
          scroll={false}
          aria-pressed={brewing.on}
          className={cn(chip, brewing.on ? "bg-primary font-medium text-primary-foreground" : off)}
        >
          🍺 {t("In current brews ({n})", { n: brewing.count })}
        </Link>
      )}
      {INGREDIENT_TYPES.map((x) => {
        const active = selected.includes(x.value);
        return (
          <Link
            key={x.value}
            href={filterHref(path, params, toggleType(selected, x.value))}
            scroll={false}
            aria-current={active ? "true" : undefined}
            className={cn(chip, active ? cn(typeOn[x.value], "font-medium") : off)}
          >
            {t(x.label)}
          </Link>
        );
      })}
    </nav>
  );
}
