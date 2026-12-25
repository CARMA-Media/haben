import { type BasisPoints, type Cents, convertPrice, type Discount, discountFromColumns, UNITS } from "@haben/core";
import { asc, eq, sql } from "drizzle-orm";
import { db, schema, type Tx } from "../../db/index.ts";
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

/** Rabatt des Kunden auf den Artikel, wie beim Einfügen aus dem Katalog; ein fester Betrag netto je Stunde */
export function hourDiscount(article: { taxRate: BasisPoints; priceIncludesTax: boolean }, percent: BasisPoints | null, amount: Cents | null): Discount | null {
  const discount = discountFromColumns(percent, amount);
  if (discount?.kind !== "betrag" || !article.priceIncludesTax) return discount;
  return { kind: "betrag", value: convertPrice(discount.value, article.taxRate, "brutto", "netto") };
}

export interface HourArticle {
  id: string;
  number: string;
  description: string;
  rateCents: Cents;
  /** Für neue Einträge nicht mehr wählbar */
  archived: boolean;
}

/** Artikel für die Zeiteinträge: alle in Stunden, dazu jeder, der schon an einem Eintrag steht */
export async function listHourArticles(): Promise<HourArticle[]> {
  const a = schema.articles;
  const used = sql<boolean>`exists (select 1 from ${schema.serviceEntries} where ${schema.serviceEntries.articleId} = ${a.id})`;
  const rows = await db
    .select({
      id: a.id,
      number: a.number,
      description: a.description,
      unit: a.unit,
      unitPrice: a.unitPrice,
      taxRate: a.taxRate,
      priceIncludesTax: a.priceIncludesTax,
      archivedAt: a.archivedAt,
      used,
    })
    .from(a)
    .orderBy(asc(a.number), asc(a.description));
  const codes: Record<string, string> = { ...(await loadUnitCodes()), ...UNITS };
  return rows
    .filter((row) => row.used || (row.archivedAt === null && codes[row.unit] === HOUR_CODE))
    .map((row) => ({
      id: row.id,
      number: row.number,
      description: row.description,
      rateCents: articleNetPrice(row),
      archived: row.archivedAt !== null || codes[row.unit] !== HOUR_CODE,
    }));
}
