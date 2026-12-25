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
  const codes = await unitCodes(tx);
  if (codes[article.unit] !== HOUR_CODE) {
    throw new ServiceEntryError("Der Artikel rechnet nicht in Stunden. Wähle einen mit der Einheit Std.");
  }
}

const unitCodes = async (q: typeof db | Tx = db): Promise<Record<string, string>> => ({ ...(await loadUnitCodes(q)), ...UNITS });

/** Wirft vor dem Abrechnen: Die Einheit kann sich nach dem Zuweisen geändert haben, ein Tagessatz gälte dann je Stunde */
export async function assertStillHourly(q: typeof db | Tx, articles: readonly { description: string; unit: string }[]): Promise<void> {
  if (articles.length === 0) return;
  const codes = await unitCodes(q);
  const other = articles.find((a) => codes[a.unit] !== HOUR_CODE);
  if (other) {
    throw new ServiceEntryError(
      `Der Artikel „${other.description}“ rechnet nicht mehr in Stunden. Stelle seine Einheit zurück auf Std. oder wähle an den Einträgen einen anderen Artikel.`,
    );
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
  // „in“ statt „exists“: Drizzle schreibt a.id hier ohne Tabellennamen, in einer Unterabfrage mit where träfe das deren id
  const used = sql<boolean>`${a.id} in (select ${schema.serviceEntries.articleId} from ${schema.serviceEntries})`;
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
  const codes = await unitCodes();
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
