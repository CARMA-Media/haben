import { type BasisPoints, type Cents, convertPrice, UNITS } from "@haben/core";
import { eq } from "drizzle-orm";
import { schema, type Tx } from "../../db/index.ts";
import { loadUnitCodes } from "../stammdaten/index.ts";
import { ServiceEntryError } from "./fehler.ts";

/* Artikel am Zeiteintrag (#2920): Er gibt Stundensatz, Texte und Steuersatz. Zur Wahl stehen Artikel mit dem UN/ECE-Code für Stunden. */

const HOUR_CODE = "HUR";

/** Nettopreis eines Artikels je Stunde; ein Bruttopreis wird mit seinem Steuersatz umgerechnet */
export const articleNetPrice = (article: { unitPrice: Cents; taxRate: BasisPoints; priceIncludesTax: boolean }): Cents =>
  convertPrice(article.unitPrice, article.taxRate, article.priceIncludesTax ? "brutto" : "netto", "netto");

/** Wirft, wenn der Artikel nicht neu an einen Zeiteintrag darf */
export async function assertHourArticle(tx: Tx, articleId: string): Promise<void> {
  const a = schema.articles;
  const [article] = await tx.select({ unit: a.unit, archivedAt: a.archivedAt }).from(a).where(eq(a.id, articleId));
  if (!article) throw new ServiceEntryError("Artikel nicht gefunden.");
  if (article.archivedAt !== null) throw new ServiceEntryError("Der Artikel ist archiviert.");
  const codes: Record<string, string> = { ...(await loadUnitCodes(tx)), ...UNITS };
  if (codes[article.unit] !== HOUR_CODE) {
    throw new ServiceEntryError("Der Artikel rechnet nicht in Stunden. Wähle einen mit der Einheit Std.");
  }
}
