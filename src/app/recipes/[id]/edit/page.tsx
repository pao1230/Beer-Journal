import { notFound } from "next/navigation";
import { PageHeader } from "@/components/ui";
import { db } from "@/lib/db";
import { updateRecipe } from "../../actions";
import { editorOptions } from "../../editor-data";
import { RecipeEditor } from "../../recipe-editor";
import { getI18n } from "@/lib/i18n/server";

export async function generateMetadata() {
  const { t } = await getI18n();
  return { title: t("Edit recipe") };
}

export default async function EditRecipePage(props: PageProps<"/recipes/[id]/edit">) {
  const { t } = await getI18n();
  const id = Number((await props.params).id);
  const recipe = Number.isInteger(id)
    ? await db.recipe.findUnique({
        where: { id },
        include: {
          _count: { select: { sessions: true } },
          versions: {
            orderBy: { version: "desc" },
            take: 1,
            include: {
              ingredients: { orderBy: { sortOrder: "asc" } },
              mashSteps: { orderBy: { stepOrder: "asc" } },
              fermentationSteps: { orderBy: { stepOrder: "asc" } },
              _count: { select: { sessions: true } },
            },
          },
        },
      })
    : null;
  const latest = recipe?.versions[0];
  if (!recipe || !latest) notFound();

  const { ingredients, equipment, stock } = await editorOptions(latest.ingredients.map((i) => i.ingredientId));
  const s = (n: number | null) => (n == null ? "" : String(n));

  return (
    <>
      <PageHeader title={t("Edit {name}", { name: recipe.name })} subtitle={t("Currently v{n}", { n: latest.version })} />
      <RecipeEditor
        action={updateRecipe.bind(null, id)}
        ingredients={ingredients}
        equipment={equipment}
        stock={stock}
        cancelHref={`/recipes/${id}`}
        versionInfo={{ current: latest.version, brewed: latest._count.sessions > 0 }}
        kindLocked={recipe._count.sessions > 0}
        initial={{
          kind: recipe.kind,
          name: recipe.name,
          style: recipe.style ?? "",
          notes: recipe.notes ?? "",
          equipmentProfileId: latest.equipmentProfileId,
          batchSize: latest.batchSize,
          boilTime: latest.boilTime,
          targetOg: latest.targetOg,
          targetFg: latest.targetFg,
          targetIbu: latest.targetIbu,
          targetSrm: latest.targetSrm,
          targetCarbonation: latest.targetCarbonation,
          waterSource: latest.waterSource ?? "",
          mashWaterL: latest.mashWaterL,
          spargeWaterL: latest.spargeWaterL,
          targetMashPh: latest.targetMashPh,
          ingredients: latest.ingredients.map((i) => ({
            key: `i${i.id}`,
            ingredientId: i.ingredientId,
            amount: String(i.amount),
            unit: i.unit,
            stage: i.stage,
            additionTime: s(i.additionTime),
            notes: i.notes ?? "",
          })),
          mashSteps: latest.mashSteps.map((m) => ({
            key: `m${m.id}`,
            name: m.name,
            temperature: String(m.temperature),
            timeMin: String(m.timeMin),
          })),
          fermentationSteps: latest.fermentationSteps.map((f) => ({
            key: `f${f.id}`,
            name: f.name,
            temperature: s(f.temperature),
            days: s(f.days),
            notes: f.notes ?? "",
          })),
        }}
      />
    </>
  );
}
