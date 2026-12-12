"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { run } from "@/lib/action";
import { validateGravity } from "@/lib/brewing";
import { str, type ActionState } from "@/lib/form";
import { listHydrometers, raptApiConfigured, syncBrew } from "@/lib/rapt-api";
import { UserError } from "@/lib/user-error";

const touch = () => revalidatePath("/", "layout");

/** Links a RAPT Pill: picked from the API list, or typed (name and/or id) for webhook-only setups. */
export async function linkRapt(sessionId: number, _: ActionState, fd: FormData) {
  return run(async () => {
    const id = str(fd, "hydrometerId");
    let name = str(fd, "hydrometerName");
    if (id && !name && raptApiConfigured()) {
      name = (await listHydrometers()).find((h) => h.id === id)?.name ?? null;
    }
    if (!id && !name) throw new UserError("{name} is required", { name: "RAPT Pill" });
    await db.brewSession.update({ where: { id: sessionId }, data: { raptHydrometerId: id, raptHydrometerName: name } });
    if (id && raptApiConfigured()) await syncBrew(sessionId);
    touch();
  });
}

/** Unlinks the Pill; readings already stored stay with the brew. */
export async function unlinkRapt(sessionId: number) {
  await db.brewSession.update({ where: { id: sessionId }, data: { raptHydrometerId: null, raptHydrometerName: null } });
  touch();
}

export async function syncRapt(sessionId: number, _: ActionState) {
  return run(async () => {
    await syncBrew(sessionId);
    touch();
  });
}

export async function clearRaptReadings(sessionId: number, _: ActionState) {
  return run(async () => {
    await db.hydrometerReading.deleteMany({ where: { brewSessionId: sessionId } });
    touch();
  });
}

/** "Use as FG": saves the Pill's latest gravity as the brew's actual FG. */
export async function useRaptAsFg(sessionId: number, gravity: number, _: ActionState) {
  return run(async () => {
    const brew = await db.brewSession.findUniqueOrThrow({ where: { id: sessionId }, select: { actualOg: true } });
    const fg = Math.round(gravity * 1000) / 1000;
    const error = validateGravity(brew.actualOg, fg);
    if (error) throw error;
    await db.brewSession.update({ where: { id: sessionId }, data: { actualFg: fg } });
    touch();
  });
}
