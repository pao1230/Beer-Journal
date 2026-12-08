"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { run } from "@/lib/action";
import { UserError } from "@/lib/user-error";
import { num, required, str, type ActionState } from "@/lib/form";
import { GRAVITY_TYPES, INGREDIENT_TYPES, UNFERMENTABLE_TYPES, UNITS } from "@/lib/brewing";
import { WATER_SALTS } from "@/lib/calc";
import { importCatalog } from "@/lib/catalog";
import type { IngredientType } from "@/generated/prisma/enums";

function oneOf(value: string | null, allowed: string[], name: string) {
  if (value != null && !allowed.includes(value)) throw new UserError("Unknown {name}", { name });
  return value;
}

function parse(fd: FormData) {
  const type = str(fd, "type") as IngredientType | null;
  if (!type || !INGREDIENT_TYPES.some((t) => t.value === type)) throw new Error("Pick a type");
  const pick = <T,>(types: IngredientType[], v: T) => (types.includes(type) ? v : null);
  return {
    name: required(str(fd, "name"), "Name"),
    type,
    brand: str(fd, "brand"),
    supplier: str(fd, "supplier"),
    notes: str(fd, "notes"),
    color: pick(["GRAIN"], num(fd, "color")),
    potential: pick(GRAVITY_TYPES, num(fd, "potential")),
    unfermentable: UNFERMENTABLE_TYPES.includes(type) && fd.get("unfermentable") === "on",
    alphaAcid: pick(["HOP"], num(fd, "alphaAcid")),
    form: pick(["HOP", "YEAST"], str(fd, "form")),
    attenuation: pick(["YEAST"], num(fd, "attenuation")),
    flocculation: pick(["YEAST"], str(fd, "flocculation")),
    waterSalt: pick(["WATER"], oneOf(str(fd, "waterSalt"), Object.keys(WATER_SALTS), "Water salt")),
    stockUnit: oneOf(str(fd, "stockUnit"), UNITS, "Stock unit"),
  };
}

export async function createIngredient(_: ActionState, fd: FormData) {
  return run(async () => {
    await db.ingredient.create({ data: parse(fd) });
    revalidatePath("/ingredients");
    redirect("/ingredients");
  });
}

export async function updateIngredient(id: number, _: ActionState, fd: FormData) {
  return run(async () => {
    await db.ingredient.update({ where: { id }, data: parse(fd) });
    revalidatePath("/ingredients");
    redirect("/ingredients");
  });
}

export async function setArchived(id: number, isArchived: boolean) {
  await db.ingredient.update({ where: { id }, data: { isArchived } });
  revalidatePath("/ingredients");
}

export async function deleteIngredient(id: number, _: ActionState) {
  return run(async () => {
    const used = await db.recipeIngredient.count({ where: { ingredientId: id } });
    if (used > 0) {
      throw new UserError("Used in {n} recipe line(s) — archive it instead so history stays intact.", { n: used });
    }
    await db.ingredient.delete({ where: { id } });
    revalidatePath("/ingredients");
    redirect("/ingredients");
  });
}

export async function importStarterCatalog(_: ActionState) {
  return run(async () => {
    const added = await importCatalog(db);
    revalidatePath("/ingredients");
    redirect(`/ingredients?imported=${added}`);
  });
}

export async function setFavorite(id: number, isFavorite: boolean) {
  await db.ingredient.update({ where: { id }, data: { isFavorite } });
  revalidatePath("/ingredients");
  revalidatePath("/inventory");
}
