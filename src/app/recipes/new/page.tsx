import { PageHeader } from "@/components/ui";
import { createRecipe } from "../actions";
import { editorOptions } from "../editor-data";
import { RecipeEditor } from "../recipe-editor";
import { getI18n } from "@/lib/i18n/server";

export async function generateMetadata() {
  const { t } = await getI18n();
  return { title: t("New recipe") };
}

export default async function NewRecipePage(props: PageProps<"/recipes/new">) {
  const { t } = await getI18n();
  const { ingredients, equipment, stock } = await editorOptions();
  const eq = equipment[0];
  const mead = (await props.searchParams).kind === "MEAD";
  return (
    <>
      <PageHeader title={t("New recipe")} />
      <RecipeEditor
        action={createRecipe}
        ingredients={ingredients}
        equipment={equipment}
        stock={stock}
        cancelHref="/recipes"
        initial={{
          kind: mead ? "MEAD" : "BEER",
          name: "",
          style: "",
          notes: "",
          equipmentProfileId: eq?.id ?? null,
          batchSize: eq?.batchSize ?? (mead ? 10 : 20),
          boilTime: mead ? 0 : 60,
          targetOg: null,
          targetFg: null,
          targetIbu: null,
          targetSrm: null,
          targetCarbonation: null,
          waterSource: "",
          mashWaterL: null,
          spargeWaterL: null,
          targetMashPh: null,
          ingredients: [],
          mashSteps: [
            { key: "m1", name: "Saccharification", temperature: "67", timeMin: "60" },
            { key: "m2", name: "Mash out", temperature: "75", timeMin: "10" },
          ],
          fermentationSteps: mead
            ? [
                { key: "f1", name: t("Primary"), temperature: "18", days: "21", notes: "" },
                { key: "f2", name: t("Secondary"), temperature: "18", days: "30", notes: "" },
                { key: "f3", name: t("Aging"), temperature: "15", days: "90", notes: "" },
              ]
            : [
                { key: "f1", name: t("Primary"), temperature: "19", days: "10", notes: "" },
                { key: "f2", name: t("Cold crash"), temperature: "3", days: "2", notes: "" },
              ],
        }}
      />
    </>
  );
}
