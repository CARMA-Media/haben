import { z } from "zod";
import { row, text } from "./layout-schema-text.ts";

/** Feldvertrag: Summenblock der laufenden Positionen im Angebot (#4218) */
export const laufendBlock = z
  .strictObject({
    title: text("Überschrift mit dem Intervall, z. B. „Laufende Leistungen, monatlich“"),
    rows: z.array(row).describe("Netto und Umsatzsteuer je Satz, bei Bruttopreisen die enthaltenen Beträge"),
    gross: row.describe("Gesamtbetrag je Intervall"),
    term: text("Mindestlaufzeit und Kündigungsfrist; null ohne").nullable(),
  })
  .nullable()
  .optional()
  .describe("Angebot: eigener Summenblock der laufenden Positionen, nicht Teil von totals; null oder fehlt ohne");
