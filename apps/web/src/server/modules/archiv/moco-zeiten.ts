import { isMocoActivityBilled, mapMocoActivity, type MocoProject } from "@haben/import";
import { schema } from "../../db/index.ts";
import { withMocoRequest } from "./moco.ts";
import { createTimes, sortTimes, type TimesPlan, timesPlan } from "./umzug-zeiten.ts";

/*
 * Offene Zeiten aus MOCO als Zeiteinträge (docs/moco.md#offene-zeiten), wie bei FastBill: Die Vorschau holt Projekte und
 * die abrechenbaren, noch nicht abgerechneten Zeiten und zeigt je Kunde Anzahl, Dauer und Summe, dazu was nicht geht.
 * Übernehmen holt sie noch einmal und legt die Einträge an (Quelle moco, Kennung der Zeit). Abgerechnete Zeiten filtert
 * schon MOCO heraus (billed=false), sie stecken in den archivierten Rechnungen; deshalb nennt die Vorschau keine Anzahl.
 */

const SOURCE = "moco";

async function load() {
  const { activities, projects } = await withMocoRequest("Zeiten", async (client) => {
    const projectList = new Map<string, MocoProject>();
    for await (const p of client.projects()) projectList.set(String(p.id), p);
    const activityList = [];
    for await (const a of client.openActivities()) activityList.push(a);
    return { activities: activityList, projects: projectList };
  });
  return sortTimes(
    SOURCE,
    schema.contacts.mocoId,
    activities.filter((a) => !isMocoActivityBilled(a)).map((a) => mapMocoActivity(a, projects)),
  );
}

export async function previewMocoTimes(): Promise<TimesPlan> {
  return timesPlan(null, await load());
}

export async function importMocoTimes(actor: string) {
  return createTimes(actor, SOURCE, await load());
}
