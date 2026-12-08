import Link from "next/link";
import { FileDown } from "lucide-react";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { IngredientTable } from "@/components/ingredient-table";
import { StatusBadge } from "@/components/status-badge";
import { Badge, Button, ButtonLink, Card, CardTitle, Empty, PageHeader, Stat } from "@/components/ui";
import { db } from "@/lib/db";
import { abv, batchLabel, fmtAbv, fmtFermentStep, fmtNum, fmtSg, kindIcon, preBoilVolume } from "@/lib/brewing";
import { startBrew } from "@/app/brews/actions";
import { deleteRecipe } from "../actions";
import { CalcTable } from "@/components/calc-card";
import { calcVersion, INGREDIENT_SPECS } from "@/lib/recipe-calc";
import { fmtMoney, lineCost, shortfall } from "@/lib/inventory";
import { loadStock } from "@/lib/inventory-data";
import { getI18n } from "@/lib/i18n/server";

export async function generateMetadata(props: PageProps<"/recipes/[id]">) {
  const id = Number((await props.params).id);
  const recipe = Number.isInteger(id) ? await db.recipe.findUnique({ where: { id }, select: { name: true } }) : null;
  return { title: recipe?.name ?? (await getI18n()).t("Recipe") };
}

export default async function RecipePage(props: PageProps<"/recipes/[id]">) {
  const { t, date } = await getI18n();
  const id = Number((await props.params).id);
  const { v } = await props.searchParams;
  const recipe = Number.isInteger(id)
    ? await db.recipe.findUnique({
        where: { id },
        include: {
          versions: {
            orderBy: { version: "desc" },
            include: { _count: { select: { sessions: true } } },
          },
          sessions: { orderBy: { batchNumber: "desc" }, include: { recipeVersion: { select: { version: true } } } },
        },
      })
    : null;
  if (!recipe || recipe.versions.length === 0) notFound();

  const latest = recipe.versions[0];
  const selectedMeta = recipe.versions.find((x) => String(x.version) === v) ?? latest;
  const version = await db.recipeVersion.findUniqueOrThrow({
    where: { id: selectedMeta.id },
    include: {
      equipmentProfile: true,
      ingredients: { orderBy: { sortOrder: "asc" }, include: { ingredient: INGREDIENT_SPECS } },
      mashSteps: { orderBy: { stepOrder: "asc" } },
      fermentationSteps: { orderBy: { stepOrder: "asc" } },
    },
  });
  const calc = calcVersion(version);
  const stock = await loadStock([...new Set(version.ingredients.map((i) => i.ingredientId))]);
  const costs = version.ingredients.map((i) => lineCost(i.amount, i.unit, stock.get(i.ingredientId)));
  const unpriced = costs.filter((c) => c == null).length;
  const totalCost = costs.reduce<number>((sum, c) => sum + (c ?? 0), 0);
  const short = version.ingredients.flatMap((i) => {
    const missing = shortfall(i.amount, i.unit, stock.get(i.ingredientId));
    return missing ? [{ id: i.id, name: i.nameSnapshot, missing, unit: i.unit }] : [];
  });
  const untracked = version.ingredients.filter((i) => !stock.get(i.ingredientId)?.stockUnit).length;
  const isLatest = version.id === latest.id;
  const isMead = recipe.kind === "MEAD";
  const preBoil = isMead ? null : preBoilVolume(version.batchSize, version.boilTime, version.equipmentProfile);

  return (
    <>
      <PageHeader
        title={recipe.name}
        subtitle={
          <>
            {isMead && <span>🍯 {t("Mead")} · </span>}
            {recipe.style && <span>{recipe.style} · </span>}v{version.version}
            {!isLatest && <Badge className="ml-2">{t("Older version — latest is v{n}", { n: latest.version })}</Badge>}
          </>
        }
        actions={
          <>
            <ActionForm action={startBrew.bind(null, version.id)}>
              <Button>{isLatest ? `${kindIcon(recipe.kind)} ${t("Brew Again")}` : t("Brew v{n}", { n: version.version })}</Button>
            </ActionForm>
            <ButtonLink href={`/recipes/${recipe.id}/edit`} variant="secondary">
              {t("Edit")}
            </ButtonLink>
            <ButtonLink href={`/recipes/${recipe.id}/scale${isLatest ? "" : `?v=${version.version}`}`} variant="secondary">
              {t("Scale")}
            </ButtonLink>
            <ButtonLink href={`/recipes/${recipe.id}/export${isLatest ? "" : `?v=${version.version}`}`} variant="secondary">
              <FileDown className="size-4" /> {t("Export")}
            </ButtonLink>
          </>
        }
      />

      <div className="grid gap-4 md:grid-cols-3">
        <div className="flex min-w-0 flex-col gap-4 md:col-span-2">
          <Card>
            <CardTitle>{t("Targets")}</CardTitle>
            <div className="grid grid-cols-3 gap-4 sm:grid-cols-4">
              <Stat label={t("Batch")} value={fmtNum(version.batchSize, "L")} />
              {!isMead && <Stat label={t("Boil")} value={t("{n} min", { n: version.boilTime })} />}
              <Stat label="OG" value={fmtSg(version.targetOg)} />
              <Stat label="FG" value={fmtSg(version.targetFg)} />
              <Stat label="ABV" value={fmtAbv(abv(version.targetOg, version.targetFg))} />
              {!isMead && <Stat label="IBU" value={fmtNum(version.targetIbu)} />}
              {!isMead && <Stat label="SRM" value={fmtNum(version.targetSrm)} />}
              <Stat label="CO2" value={fmtNum(version.targetCarbonation, "vol")} />
            </div>
          </Card>

          <Card>
            <CardTitle>{t("Calculated from ingredients")}</CardTitle>
            <CalcTable
              calc={calc}
              kind={recipe.kind}
              targets={{ og: version.targetOg, fg: version.targetFg, ibu: version.targetIbu, srm: version.targetSrm }}
            />
          </Card>

          <Card>
            <CardTitle>{t("Ingredients")}</CardTitle>
            <IngredientTable
              rows={version.ingredients.map((i) => ({
                id: i.id,
                name: i.nameSnapshot,
                detail: [
                  i.brandSnapshot,
                  i.alphaAcidSnapshot != null && `${i.alphaAcidSnapshot}% AA`,
                  i.colorSnapshot != null && `${i.colorSnapshot}°L`,
                ]
                  .filter(Boolean)
                  .join(" · "),
                stage: i.stage,
                additionTime: i.additionTime,
                amount: fmtNum(i.amount, i.unit),
              }))}
            />
          </Card>

          <div className="grid gap-4 sm:grid-cols-2">
            {!isMead && (
              <Card>
                <CardTitle>{t("Mash")}</CardTitle>
                {version.mashSteps.length === 0 ? (
                  <p className="text-sm text-muted-foreground">{t("No mash steps.")}</p>
                ) : (
                  <ol className="flex flex-col gap-1 text-sm">
                    {version.mashSteps.map((m, idx) => (
                      <li key={m.id} className="flex justify-between gap-2">
                        <span>
                          {idx + 1}. {m.name}
                        </span>
                        <span className="tabular-nums">
                          {m.temperature}°C · {t("{n} min", { n: m.timeMin })}
                        </span>
                      </li>
                    ))}
                  </ol>
                )}
              </Card>
            )}
            <Card>
              <CardTitle>{t("Water & volumes")}</CardTitle>
              <dl className="grid grid-cols-2 gap-y-1 text-sm">
                <dt className="text-muted-foreground">{t("Source")}</dt>
                <dd>{version.waterSource ?? "–"}</dd>
                {!isMead && (
                  <>
                    <dt className="text-muted-foreground">{t("Mash water")}</dt>
                    <dd>{fmtNum(version.mashWaterL, "L")}</dd>
                    <dt className="text-muted-foreground">{t("Sparge water")}</dt>
                    <dd>{fmtNum(version.spargeWaterL, "L")}</dd>
                    <dt className="text-muted-foreground">{t("Target mash pH")}</dt>
                    <dd>{fmtNum(version.targetMashPh)}</dd>
                    <dt className="text-muted-foreground">{t("Est. pre-boil")}</dt>
                    <dd>{preBoil == null ? "–" : `${preBoil.toFixed(1)} L`}</dd>
                  </>
                )}
                <dt className="text-muted-foreground">{t("Equipment")}</dt>
                <dd>{version.equipmentProfile?.name ?? "–"}</dd>
              </dl>
            </Card>
          </div>

          {version.fermentationSteps.length > 0 && (
            <Card>
              <CardTitle>{t("Fermentation & conditioning")}</CardTitle>
              <ol className="flex flex-col gap-1 text-sm">
                {version.fermentationSteps.map((f, idx) => (
                  <li key={f.id} className="flex flex-wrap justify-between gap-x-2">
                    <span>
                      {idx + 1}. {f.name}
                      {f.notes && <span className="ml-2 text-xs text-muted-foreground">{f.notes}</span>}
                    </span>
                    <span className="tabular-nums">{fmtFermentStep(f, t)}</span>
                  </li>
                ))}
              </ol>
            </Card>
          )}

          {(recipe.notes || version.notes) && (
            <Card>
              <CardTitle>{t("Notes")}</CardTitle>
              {recipe.notes && <p className="text-sm whitespace-pre-wrap">{recipe.notes}</p>}
              {version.notes && (
                <p className="mt-2 text-sm text-muted-foreground">
                  v{version.version}: {version.notes}
                </p>
              )}
            </Card>
          )}
        </div>

        <div className="flex flex-col gap-4">
          <Card>
            <CardTitle
              action={
                recipe.sessions.length >= 2 && (
                  <Link className="text-sm underline" href={`/compare?recipe=${recipe.id}`}>
                    {t("Compare")}
                  </Link>
                )
              }
            >
              {t("Brews")}
            </CardTitle>
            {recipe.sessions.length === 0 ? (
              <Empty>{t("Not brewed yet.")}</Empty>
            ) : (
              <ul className="divide-y divide-border text-sm">
                {recipe.sessions.map((s) => (
                  <li key={s.id}>
                    <Link href={`/brews/${s.id}`} className="flex flex-col gap-0.5 py-2 hover:bg-muted/50">
                      <span className="flex items-center justify-between gap-2">
                        <span className="font-medium">{batchLabel(recipe.name, s.batchNumber)}</span>
                        <StatusBadge status={s.status} />
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {date(s.brewDate)} · v{s.recipeVersion.version} · OG {fmtSg(s.actualOg)} · FG {fmtSg(s.actualFg)}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card>
            <CardTitle>{t("Cost & stock")}</CardTitle>
            <div className="text-sm">
              <div className="flex justify-between">
                <span className="text-muted-foreground">{t("Est. cost per batch")}</span>
                <strong className="tabular-nums">{unpriced === version.ingredients.length ? "–" : fmtMoney(totalCost)}</strong>
              </div>
              {unpriced > 0 && unpriced < version.ingredients.length && (
                <p className="text-xs text-muted-foreground">{t("{n} ingredient(s) have no purchase price yet.", { n: unpriced })}</p>
              )}
              {untracked === version.ingredients.length ? (
                <p className="mt-2 text-xs text-muted-foreground">
                  {t("No stock tracked.")}{" "}
                  <Link className="underline" href="/inventory">
                    {t("Set up inventory")}
                  </Link>
                </p>
              ) : short.length === 0 ? (
                <p className="mt-2">✅ {t("Enough in stock")}{untracked > 0 ? ` (${t("{n} untracked", { n: untracked })})` : ""}</p>
              ) : (
                <>
                  <p className="mt-2 font-medium">⚠️ {t("Short for this batch:")}</p>
                  <ul className="mt-1 flex flex-col gap-0.5">
                    {short.map((s) => (
                      <li key={s.id} className="flex justify-between gap-2">
                        <span>{s.name}</span>
                        <span className="tabular-nums">{fmtNum(Number(s.missing.toFixed(3)), s.unit)}</span>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          </Card>

          <Card>
            <CardTitle>{t("Versions")}</CardTitle>
            <ul className="flex flex-col gap-1 text-sm">
              {recipe.versions.map((rv) => (
                <li key={rv.id}>
                  <Link
                    href={`/recipes/${recipe.id}?v=${rv.version}`}
                    className={`block rounded px-2 py-1 hover:bg-muted ${rv.id === version.id ? "bg-muted font-semibold" : ""}`}
                  >
                    v{rv.version} · {date(rv.createdAt)} · {t("{n} brew(s)", { n: rv._count.sessions })}
                    {rv.notes && <span className="block text-xs font-normal text-muted-foreground">{rv.notes}</span>}
                  </Link>
                </li>
              ))}
            </ul>
          </Card>

          {recipe.sessions.length === 0 && (
            <ActionForm action={deleteRecipe.bind(null, recipe.id)} confirm={t("Delete {name} and all its versions?", { name: recipe.name })}>
              <Button variant="danger" className="w-full">
                {t("Delete recipe")}
              </Button>
            </ActionForm>
          )}
        </div>
      </div>
    </>
  );
}
