import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";

/*
 * Artikel am Zeiteintrag (#2920): Der Satz kommt aus dem Artikel, abgerechnet wird je Artikel eine Position mit dessen
 * Texten, Steuersatz und dem Rabatt des Kunden. Maßgeblich ist der Preis beim Abrechnen. Alle Daten sind erfunden.
 */

describe.skipIf(!testDatabaseUrl)("Zeiteinträge mit Artikel (Postgres, #2920)", () => {
  let sql: postgres.Sql;
  let entries: typeof import("./service-entries.ts");
  let abrechnen: typeof import("./abrechnen.ts");
  let articles: typeof import("../stammdaten/articles.ts");
  let contacts: typeof import("../stammdaten/contacts.ts");
  let invoices: typeof import("../rechnungen/index.ts");
  const actor = "test-user";
  const heute = "2026-04-01";
  let kunde: string;
  let beratung: string;
  let software: string;

  beforeAll(async () => {
    sql = await setupTestDb();
    entries = await import("./service-entries.ts");
    abrechnen = await import("./abrechnen.ts");
    articles = await import("../stammdaten/articles.ts");
    contacts = await import("../stammdaten/contacts.ts");
    invoices = await import("../rechnungen/index.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(
      sql,
    )`truncate service_entries, article_discounts, articles, invoice_lines, invoices, invoice_number_counters, contact_versions, contacts, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, ust_id, bundesland, iban, bic, bank)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '198/113/10010', 'DE123456789', 'BY',
              'DE89370400440532013000', 'COBADEFFXXX', 'Commerzbank')`;
    ({ id: kunde } = await contacts.createContact(actor, {
      kundennummer: "",
      name: "Nordwerk Software GmbH",
      strasse: "Hafenstraße 5",
      plz: "20457",
      ort: "Hamburg",
      land: "DE",
      email: "buchhaltung@example.com",
      ustId: "",
      iban: "",
      leitwegId: "",
      defaultFormat: null,
    }));
    await sql`update contacts set hourly_rate_cents = 8000 where id = ${kunde}`;
    beratung = await artikel({ description: "Beratung", descriptionEn: "Consulting", unitPrice: 12_000 });
    software = await artikel({ description: "Softwareentwicklung", unitPrice: 9_500 });
  });

  const artikel = async (werte: Partial<import("../stammdaten/articles.ts").ArticleInput> & { description: string; unitPrice: number }) =>
    (await articles.createArticle(actor, { unit: "Std.", taxRate: 1900, ...werte })).id;
  const eintrag = (overrides: Record<string, unknown> = {}) =>
    entries.createServiceEntry(actor, { contactId: kunde, workedOn: "2026-03-02", minutes: 60, ...overrides });
  const offene = async () => (await entries.listServiceEntries({ contactId: kunde, status: "offen" })).map((e) => e.id);
  const abrechnen_ = async () => (await abrechnen.billServiceEntries(actor, { contactId: kunde, entryIds: await offene() }, heute)).invoiceId;
  const zeilen = (invoiceId: string) =>
    sql`select description, quantity, unit_price, tax_rate, net, discount_percent, discount_amount from invoice_lines where invoice_id = ${invoiceId} order by position`;

  it("Eintrag mit Artikel hat keinen eigenen Satz und zeigt den Nettopreis, auch bei Bruttopreis", async () => {
    const brutto = await artikel({ description: "Schulung", unitPrice: 11_900, priceIncludesTax: true });
    const id = await eintrag({ articleId: brutto });
    expect(await entries.getServiceEntry(id)).toMatchObject({ articleId: brutto, articleName: "Schulung", hourlyRateCents: 10_000 });
    expect((await sql`select hourly_rate_cents from service_entries where id = ${id}`)[0]!.hourly_rate_cents).toBeNull();
    await expect(eintrag({ articleId: brutto, hourlyRateCents: 5_000 })).rejects.toThrow("Satz aus dem Artikel");
  });

  it("nimmt nur vorhandene, nicht archivierte Artikel mit Stunden-Einheit", async () => {
    await expect(eintrag({ articleId: await artikel({ description: "Lizenz", unit: "Stk.", unitPrice: 100 }) })).rejects.toThrow("Stunden");
    await expect(eintrag({ articleId: crypto.randomUUID() })).rejects.toThrow("Artikel nicht gefunden");
    const id = await eintrag({ articleId: software });
    await articles.setArticleArchived(actor, software, true);
    await expect(eintrag({ articleId: software })).rejects.toThrow("archiviert");
    // Ein Eintrag behält seinen Artikel, auch wenn er inzwischen archiviert ist, und wird zum letzten Preis abgerechnet
    await entries.updateServiceEntry(actor, id, { contactId: kunde, workedOn: "2026-03-02", minutes: 120, articleId: software });
    expect(await zeilen(await abrechnen_())).toMatchObject([{ description: "Softwareentwicklung", quantity: 2000, unit_price: 9_500 }]);
  });

  it("Artikel entfernen gibt den Satz des Kunden zurück", async () => {
    const id = await eintrag({ articleId: software });
    await entries.updateServiceEntry(actor, id, { contactId: kunde, workedOn: "2026-03-02", minutes: 60, articleId: null });
    expect(await entries.getServiceEntry(id)).toMatchObject({ articleId: null, hourlyRateCents: 8_000 });
  });

  it("rechnet je Artikel eine Position ab, ohne Artikel je Satz, mit Rabatt und Steuersatz des Artikels", async () => {
    await articles.updateArticle(actor, beratung, { description: "Beratung", unit: "Std.", unitPrice: 12_000, taxRate: 700 }, [
      { contactId: kunde, discount: { kind: "betrag", value: 1_000 } },
    ]);
    await eintrag({ articleId: beratung, minutes: 390 });
    await eintrag({ articleId: software, minutes: 840 });
    await eintrag({ minutes: 60 });
    const invoiceId = await abrechnen_();
    expect(await zeilen(invoiceId)).toEqual([
      { description: "Leistungen", quantity: 1000, unit_price: 8_000, tax_rate: 1900, net: 8_000, discount_percent: null, discount_amount: null },
      { description: "Softwareentwicklung", quantity: 14_000, unit_price: 9_500, tax_rate: 1900, net: 133_000, discount_percent: null, discount_amount: null },
      { description: "Beratung", quantity: 6500, unit_price: 12_000, tax_rate: 700, net: 71_500, discount_percent: null, discount_amount: 6_500 },
    ]);
    expect(await invoices.finalizeIssues(invoiceId)).toEqual([]);
  });

  it("mehrere Kunden in einem Durchgang: auch dort je Artikel eine Position", async () => {
    await eintrag({ articleId: beratung });
    await eintrag({ articleId: software });
    const [ergebnis] = await abrechnen.billManyCustomers(actor, { kunden: [{ contactId: kunde, entryIds: await offene() }] }, heute);
    expect((await zeilen((ergebnis as { invoiceId: string }).invoiceId)).map((z) => z.description)).toEqual(["Softwareentwicklung", "Beratung"]);
  });

  it("nimmt in einen englischen Entwurf den englischen Text, leer den deutschen", async () => {
    await sql`update contacts set language = 'en' where id = ${kunde}`;
    await eintrag({ articleId: beratung });
    await eintrag({ articleId: software });
    expect((await zeilen(await abrechnen_())).map((z) => z.description)).toEqual(["Softwareentwicklung", "Consulting"]);
  });

  it("Preisänderung gilt für offene Einträge, nicht für abgerechnete; der Entwurf bleibt festschreibbar", async () => {
    const abgerechnet = await eintrag({ articleId: software });
    const invoiceId = await abrechnen_();
    const offen = await eintrag({ articleId: software });
    await articles.updateArticle(actor, software, { description: "Entwicklung neu", unit: "Std.", unitPrice: 20_000, taxRate: 1900 });
    expect((await entries.getServiceEntry(abgerechnet))!.hourlyRateCents).toBe(9_500);
    expect((await entries.getServiceEntry(offen))!.hourlyRateCents).toBe(20_000);
    expect(await invoices.finalizeIssues(invoiceId)).toEqual([]);
    // Geänderte Stunden in der Position erkennt die Prüfung wie bisher
    await sql`update invoice_lines set quantity = 2000 where invoice_id = ${invoiceId}`;
    expect(await invoices.finalizeIssues(invoiceId)).toEqual([expect.stringContaining("Stundennachweis passt nicht")]);
    // Ohne den Entwurf gilt wieder der aktuelle Preis
    await invoices.deleteDraft(actor, invoiceId);
    expect((await entries.getServiceEntry(abgerechnet))!.hourlyRateCents).toBe(20_000);
  });

  it("gesperrt: Artikel und abgerechneter Preis eines festgeschriebenen Eintrags bleiben", async () => {
    const id = await eintrag({ articleId: software });
    await invoices.finalizeInvoice(actor, await abrechnen_(), kleinunternehmerStand);
    await expect(sql`update service_entries set article_id = ${beratung} where id = ${id}`).rejects.toThrow("unveränderlich");
    await expect(sql`update service_entries set billed_rate_cents = 1 where id = ${id}`).rejects.toThrow("unveränderlich");
    await expect(sql`update service_entries set billed_description = 'x' where id = ${id}`).rejects.toThrow("unveränderlich");
  });

  it("wiederholtes Senden mit Kennung: Artikel bleibt, eigener Satz daneben wird abgelehnt", async () => {
    const senden = (werte: Record<string, unknown>) =>
      entries.upsertExternalServiceEntry(actor, { contactId: kunde, workedOn: "2026-03-02", minutes: 60, source: "soll", externalId: "1", ...werte });
    const { id } = await senden({ articleId: software });
    await senden({});
    expect(await entries.getServiceEntry(id)).toMatchObject({ articleId: software, hourlyRateCents: 9_500 });
    await expect(senden({ hourlyRateCents: 100 })).rejects.toThrow("Satz aus dem Artikel");
    await senden({ articleId: null });
    expect(await entries.getServiceEntry(id)).toMatchObject({ articleId: null, hourlyRateCents: 8_000 });
    await senden({ articleId: beratung });
    expect(await entries.getServiceEntry(id)).toMatchObject({ articleId: beratung, hourlyRateCents: 12_000 });
  });

  it("zwei Artikel mit gleicher Bezeichnung und gleichem Preis: der Entwurf bleibt festschreibbar", async () => {
    const vorOrt = await artikel({ number: "B-2", description: "Beratung", unitPrice: 12_000 });
    await eintrag({ articleId: beratung, minutes: 20 });
    await eintrag({ articleId: vorOrt, minutes: 20 });
    const invoiceId = await abrechnen_();
    expect((await zeilen(invoiceId)).map((z) => z.quantity)).toEqual([333, 333]);
    expect(await invoices.finalizeIssues(invoiceId)).toEqual([]);
  });

  it("übernimmt Nummer, Beschreibung und Arbeitskosten; ein Rabatt in Prozent oder auf einen Bruttopreis gilt netto", async () => {
    const rabattiert = async (werte: Parameters<typeof artikel>[0], discount: import("@haben/core").Discount) => {
      const id = await artikel(werte);
      await articles.updateArticle(actor, id, { unit: "Std.", taxRate: 1900, ...werte }, [{ contactId: kunde, discount }]);
      return id;
    };
    const schulung = { number: "S-1", description: "Schulung", detail: "Vor Ort", arbeitskosten: true, unitPrice: 11_900, priceIncludesTax: true };
    // 11,90 € brutto Rabatt je Stunde sind 10,00 € netto
    await eintrag({ articleId: await rabattiert(schulung, { kind: "betrag", value: 1_190 }), minutes: 120 });
    await eintrag({ articleId: await rabattiert({ description: "Wartung", unitPrice: 20_000 }, { kind: "prozent", value: 1_000 }) });
    const invoiceId = await abrechnen_();
    const positionen = await sql`select item_number, description, detail, arbeitskosten, unit_price, net, discount_percent, discount_amount
      from invoice_lines where invoice_id = ${invoiceId} order by position`;
    expect(positionen).toMatchObject([
      { item_number: "S-1", description: "Schulung", arbeitskosten: true, unit_price: 10_000, net: 18_000, discount_percent: null, discount_amount: 2_000 },
      { item_number: "", description: "Wartung", arbeitskosten: false, unit_price: 20_000, net: 18_000, discount_percent: 1_000, discount_amount: null },
    ]);
    expect(positionen[0]!.detail).toMatch(/^Vor Ort\n/);
  });

  it("ein Artikel, der nicht mehr in Stunden rechnet, wird nicht stundenweise abgerechnet", async () => {
    await eintrag({ articleId: software });
    await articles.updateArticle(actor, software, { description: "Entwicklung pauschal", unit: "Stk.", unitPrice: 80_000, taxRate: 1900 });
    await expect(abrechnen_()).rejects.toThrow("Stunden");
    expect(await sql`select id from invoices`).toHaveLength(0);
  });

  it("zur Wahl: Artikel in Stunden und die an Einträgen; die Rechnung behält den abgerechneten Satz (#2920)", async () => {
    const lizenz = await artikel({ description: "Lizenz", unit: "Stk.", unitPrice: 100 });
    await eintrag({ articleId: software });
    const invoiceId = await abrechnen_();
    await articles.updateArticle(actor, software, { description: "Softwareentwicklung", unit: "Std.", unitPrice: 20_000, taxRate: 1900 });
    await articles.setArticleArchived(actor, software, true);
    expect((await abrechnen.serviceEntriesOfInvoice(invoiceId)).map((e) => e.hourlyRateCents)).toEqual([9_500]);
    const { listHourArticles } = await import("./artikel.ts");
    expect(await listHourArticles()).toMatchObject([
      { id: beratung, rateCents: 12_000, archived: false },
      { id: software, rateCents: 20_000, archived: true },
    ]);
    expect((await listHourArticles()).map((a) => a.id)).not.toContain(lizenz);
  });

  it("ein benutzter Artikel mit neuer Einheit steht nicht für neue Einträge zur Wahl, die Vorschau lehnt ab", async () => {
    await eintrag({ articleId: software });
    await articles.updateArticle(actor, software, { description: "Entwicklung pauschal", unit: "Stk.", unitPrice: 80_000, taxRate: 1900 });
    const { listHourArticles } = await import("./artikel.ts");
    expect((await listHourArticles()).find((a) => a.id === software)).toMatchObject({ archived: true });
    await expect(abrechnen.previewBilling({ contactId: kunde, entryIds: await offene() })).rejects.toThrow("Stunden");
  });
});
