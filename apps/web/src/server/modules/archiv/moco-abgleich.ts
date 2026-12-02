import { isMocoOverpaid } from "@haben/import";
import { and, eq, sql } from "drizzle-orm";
import { db, schema } from "../../db/index.ts";
import type { ReconciliationCheck } from "./umzug-abgleich.ts";

/* MOCO im Abgleich je Jahr (umzug-abgleich-jahr.ts): Rechnungen, an denen mehr Zahlungen hängen als ihr Betrag. */

/** Je Jahr, wie viele Rechnungen aus MOCO mehr Zahlungen tragen als ihr Betrag (map.ts, isMocoOverpaid) */
export async function mocoOverpaidByYear(): Promise<Map<number, number>> {
  const rows = await db
    .select({ date: schema.lexofficeVouchers.date, gross: schema.lexofficeVouchers.gross, payment: schema.lexofficeVouchers.payment })
    .from(schema.lexofficeVouchers)
    .where(and(eq(schema.lexofficeVouchers.source, "moco"), sql`${schema.lexofficeVouchers.status} <> 'voided'`));
  const byYear = new Map<number, number>();
  for (const r of rows) {
    if (!r.payment || !isMocoOverpaid(r.gross, r.payment)) continue;
    const year = Number(r.date.slice(0, 4));
    byYear.set(year, (byYear.get(year) ?? 0) + 1);
  }
  return byYear;
}

/** Überzahlte Rechnungen: Das Geld ist wohl doppelt gekommen und muss erstattet oder verrechnet werden */
export function mocoOverpaidChecks(count: number | undefined): ReconciliationCheck[] {
  if (!count) return [];
  return [
    {
      ok: false,
      label: "Keine überzahlte Rechnung zu prüfen",
      detail: `${count} ${count === 1 ? "Rechnung" : "Rechnungen"} aus MOCO mit mehr Zahlungen als Rechnungsbetrag: bitte prüfen`,
    },
  ];
}
