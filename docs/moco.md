---
title: "Umzug aus MOCO mit Abgleich je Jahr"
description: >-
  Von MOCO zu Haben wechseln: Rechnungen samt Stornos und Zahlungen, Angebote, Firmen und Ansprechpartner und offene
  Zeiten über die API übernehmen, unveränderlich archivieren und kündigen.
---

# Umzug aus MOCO

Haben übernimmt deine Rechnungen, Angebote, Kontakte und wiederkehrenden Zusatzleistungen aus MOCO, damit du für Rechnungen nur noch Haben nutzt und MOCO kündigen oder nur noch für Projekte und Zeiten behalten kannst; der Abgleich je Jahr zeigt vorher, ob alles da ist. Der Umzug läuft auf der Seite **Archiv** unter „Umzug“: Wähle unter **Bisherige Buchhaltung** „MOCO“. Die Schritte sind dieselben wie beim [Umzug aus Lexoffice](lexoffice.md).

MOCO schreibt Rechnungen, führt aber keine Buchhaltung: Buchungen und Bankumsätze liefert die API nicht, Eingangsrechnungen übernimmt Haben noch nicht ([Schritt 3 bis 5](#schritt-3-bis-5)).

Für eine GmbH oder UG gilt dasselbe wie beim [Umzug aus Lexoffice](lexoffice.md#umzug-einer-gmbh-oder-ug): Die Bestände über die offenen Posten hinaus übernimmst du mit einer Eröffnungsbuchung.

> [!WARNING]
> Der Abruf ist gegen die [API-Dokumentation von MOCO](https://everii-group.github.io/mocoapp-api-docs/) gebaut, mit nachgestellten Antworten getestet und einmal gegen ein echtes Konto gelaufen (Dezember 2026). Prüfe nach dem Abruf den Abgleich je Jahr und kündige erst, wenn er für jedes Jahr aufgeht.

## Voraussetzungen

- Die **Subdomain** deines Kontos, etwa `firma` für `firma.mocoapp.com`.
- Einen **API-Schlüssel**: deinen eigenen aus dem Profil unter „Integrationen“ oder einen Konto-Schlüssel mit Leserechten unter Einstellungen › Erweiterungen › API & Webhooks. Er muss Rechnungen, Angebote und Kontakte lesen dürfen, für die [wiederkehrenden Zusatzleistungen](#wiederkehrende-zusatzleistungen) auch Projekte und für die [offenen Zeiten](#offene-zeiten) Projekte und Zeiten.
- Firmendaten, Kontenrahmen und Versteuerungsart (Ist oder Soll) sind in Haben eingerichtet ([Einrichtung](einrichtung.md)).
- Der Server braucht Zugriff auf `https://<subdomain>.mocoapp.com`.

> [!IMPORTANT]
> Ein Schlüssel mit Schreibrechten kann die Daten in MOCO ändern. Haben liest nur. Entferne den Zugang nach dem Umzug in Haben; das löscht ihn nur in Haben, nicht in MOCO.

## Schritt 1: Verbindung zu MOCO

Trag Subdomain und API-Schlüssel ein und klicke „Prüfen und speichern“. Haben meldet sich damit bei MOCO an; klappt das, stimmen die Angaben. Der Schlüssel wird wie bei Lexoffice mit AES-256-GCM verschlüsselt gespeichert und taucht weder im Änderungsprotokoll noch im Jahresexport auf.

## Schritt 2: Kontakte, Rechnungen, Angebote und Zusatzleistungen abrufen

„Alles abrufen“ startet den Abruf im Hintergrund, mit Fortschritt, Abbrechen und Fortsetzen wie bei Lexoffice. Es läuft immer nur ein Abruf, gleich aus welcher Quelle.

1. **Firmen** als Kontakte: Kunden mit Kundennummer, Lieferanten als Lieferant, dazu Land, E-Mail, Telefon und USt-IdNr. Gibt es in Haben schon einen Kontakt mit demselben Namen und ohne MOCO-Herkunft, verknüpft Haben ihn. Deine eigene Firma, die MOCO als „intern“ führt, bleibt draußen. Archivierte Firmen kommen archiviert an, ein Telefon, das das Kontaktformular ablehnt, bleibt leer. Die **Ansprechpartner** einer Firma kommen mit Name, E-Mail, Telefon und Position als Funktion; eine Person mit gleichem Namen am Kontakt kommt nicht doppelt, eine Person ohne Firma in MOCO bleibt weg.
2. **Zahlungen** aller Rechnungen als eine Liste.
3. **Rechnungen** ohne Entwürfe, je mit PDF. Eine Rechnung, deren PDF nicht kommt, bleibt draußen und steht in der Liste der fehlgeschlagenen Belege; der nächste Abruf versucht sie erneut.
4. **Angebote** samt PDF als Auftragsdokumente ins Archiv, ohne Buchungswirkung. Ein Angebot an einen Interessenten ohne Firma in MOCO trägt den Namen aus der Anschrift. Fehlt das PDF, lässt es sich auf der Seite des Angebots von Hand nachreichen.
5. **Wiederkehrende Zusatzleistungen** als pausierte [wiederkehrende Rechnungen](#wiederkehrende-zusatzleistungen).

Die Antwort der API wird je Rechnung samt ihren Zahlungen gespeichert, zum Nachweis.

MOCO erlaubt etwa eine Anfrage pro Sekunde („120 requests per 2 minutes“); jede Seite mit bis zu 100 Einträgen und jedes PDF ist eine Anfrage. Bei einigen hundert Rechnungen dauert der erste Abruf eine Viertelstunde. Antwortet MOCO mit „zu viele Anfragen“, wartet der Abruf und macht weiter. Ein neuer Abruf überspringt alles, was schon im Archiv liegt.

### Adresse

MOCO führt die Rechnungsadresse als einen Text. Haben zerlegt ihn: Die erste Zeile fällt weg, wenn sie dem Firmennamen gleicht, die letzte mit Postleitzahl und Ort wird PLZ und Ort, die davor die Straße, alles dazwischen der Adresszusatz. Steht am Ende Deutschland, Österreich oder die Schweiz (auch englisch), fällt die Zeile weg; das Land kommt aus dem Ländercode. Steht in der letzten Zeile keine Postleitzahl, etwa weil dort ein anderes Land steht, bleibt die ganze Adresse im Adresszusatz; prüfe solche Kontakte vor der ersten Rechnung.

### Wie MOCO-Rechnungen abgebildet werden

| In MOCO | In Haben |
| --- | --- |
| Rechnung | Rechnung mit dem Steuersatz der Rechnung; MOCO kennt keinen Satz je Position |
| Storno (`reversal`) | Gutschrift mit negativem Betrag, verweist auf die stornierte Rechnung |
| Stornierte Rechnung (`reversed`) | storniert; mit ihrem Storno ausgeglichen, beide heben sich im Umsatz auf |
| Ignoriert, ohne Storno | ausgebucht: gezahlte Beträge zählen, der Rest ist Forderungsverlust |
| Entwurf | bleibt draußen |

Den Tag des Ausbuchens nennt die API nicht. Haben setzt den Forderungsverlust auf das Rechnungsdatum. Hat MOCO die Rechnung aber erst nach dem Stichtag zuletzt geändert, wurde sie vielleicht erst dann ausgebucht und war am Stichtag noch offen: Dann steht sie bei den offenen Posten als „Unklar“ mit dem Grund „Stand am Stichtag unklar“, und du prüfst in MOCO, wann sie ausgebucht wurde.

### Zahlungen

Haben übernimmt jede Zahlung mit Datum und Betrag; bei Ist-Versteuerung zählt der Umsatz im Monat der Zahlung. Ist eine Rechnung nur zum Teil bezahlt, steht sie mit dem Rest offen. Zahlungen an einer stornierten Rechnung bleiben sichtbar, zählen aber nicht als Umsatz.

Tragen die Zahlungen mehr als den Rechnungsbetrag, etwa weil ein Kunde doppelt überwiesen hat, zeigt der Abgleich des Jahres den offenen Punkt „Keine überzahlte Rechnung zu prüfen“. Kläre, ob das Geld erstattet oder verrechnet wurde.

### Steuerarten im Abgleich

MOCO kennt je Rechnung nur die Schalter „Reverse Charge“ und „innergemeinschaftlich“. Sie sagen weder, ob es eine Lieferung oder eine sonstige Leistung war, noch ob EU oder Drittland; eine solche Rechnung steht im Abgleich unter „Andere Sätze“. Ohne beide Schalter zählt sie nach ihrem Satz zu Kz 81 (19 %) oder Kz 86 (7 %), jeder andere Satz unter „Andere Sätze“. Eine Rechnung mit 0 % ohne Schalter bleibt ebenfalls unbekannt: Ob die Leistung nicht steuerbar war, etwa eine Leistung an ein Unternehmen in der Schweiz, oder steuerfrei, sagt MOCO nicht. Im [Gesamtumsatz nach § 19 UStG](auswertungen.md#gesamtumsatz-nach--19-ustg) zählt sie deshalb nicht als Inlandsumsatz, sondern bleibt ungeklärt.

### Wiederkehrende Zusatzleistungen

Wiederkehrende Zusatzleistungen an Projekten, etwa Hosting oder eine Betreuungspauschale, kommen als [wiederkehrende Rechnungen](rechnungen.md#wiederkehrende-rechnungen) an, und zwar **pausiert**, als Entwurf und ohne E-Mail, wie beim [Umzug aus FastBill](fastbill.md#wiederkehrende-rechnungen). So rechnen in der Übergangszeit nicht MOCO und Haben dieselbe Leistung ab. Beende die Zusatzleistungen in MOCO, prüfe die Vorlage in Haben und schalte sie dann auf **Aktiv**. Ein neuer Abruf legt keine Vorlage doppelt an, auch wenn du sie in Haben gelöscht hast.

- **Je Projekt eine Vorlage:** MOCO rechnet alle Zusatzleistungen eines Projekts auf einer Rechnung ab. Zusatzleistungen eines Projekts mit gleichem Intervall, Leistungszeitraum und nächstem Termin werden deshalb eine Vorlage mit einer Position je Zusatzleistung (Titel, Beschreibung, Menge, Einheit, Einzelpreis netto). Sie heißt wie das Projekt, mit der Projektnummer dahinter.
- **Intervall:** wöchentlich, alle 2 Wochen, monatlich, vierteljährlich, halbjährlich und jährlich. **Nächste Rechnung am** ist der nächste Termin in MOCO; liegt er in der Vergangenheit, der erste ab heute. Ein Enddatum übernimmt Haben, wenn alle Zusatzleistungen der Vorlage eins haben, bei verschiedenen das letzte; endet nur ein Teil, hat die Vorlage keins. Beides nennt die Vorlage. Liegt der nächste Termin nach dem Enddatum, ist die Zusatzleistung beendet.
- **Leistungszeitraum:** „vorwärts“ wird **Laufend**, „rückwärts“ **Vergangen**, „keiner“ **Keiner**. Haben rechnet bei Monaten in Kalendermonaten; liegt der Starttag nicht am Monatsersten, bleibt der Leistungszeitraum leer und die Vorlage nennt das.
- **Umsatzsteuer:** Eine Zusatzleistung hat keinen Steuersatz. Haben nimmt den Satz, den MOCO für den Kunden vorgibt: 19, 7 oder 0 % regulär.
- **Nicht übernommen** und mit Grund im Abruf genannt: Zusatzleistungen, die nicht abrechenbar sind, ein unbekanntes Intervall, Projekte in anderer Währung, ohne Kunden oder mit einem Kunden, den Haben nicht übernommen hat, und Kunden ohne Steuerangabe, mit Reverse Charge oder innergemeinschaftlich (siehe [Steuerarten](#steuerarten-im-abgleich)) oder mit einem Steuersatz außer 0, 7 und 19 %. Scheitert eine Zusatzleistung, fehlt die ganze Vorlage ihres Projekts. Lege solche Vorlagen von Hand an. Beendete Zusatzleistungen übernimmt Haben nicht.
- Was zu prüfen ist, steht auf der Seite der Vorlage unter „Aus MOCO übernommen“. Prüfe vor allem den Termin: Liegt er vor dem, was MOCO schon abgerechnet hat, kommt die Rechnung doppelt.

## Schritt 3 bis 5

Offene Posten, Exporte ablegen und Abgleich je Jahr funktionieren wie beim [Umzug aus Lexoffice](lexoffice.md#schritt-3-offene-posten-übernehmen). Unterschiede:

- Offene Posten sind Rechnungen, die am Stichtag noch einen Rest hatten. Eine stornierte Rechnung ist nur offen, wenn das Storno erst nach dem Stichtag kam („Storno nach dem Stichtag“). Eine ausgebuchte ist mit dem offen, was nach dem Stichtag noch gezahlt wurde; hat MOCO sie erst nach dem Stichtag geändert, steht sie als unklar da (siehe [oben](#wie-moco-rechnungen-abgebildet-werden)).
- Lege je Geschäftsjahr den **DATEV-Buchungsstapel** ab: aus dem DATEV-Export in MOCO oder von deiner Steuerberatung, wenn sie die Bücher führt. Dazu die ELSTER-Protokolle und die Kontoauszüge.
- Eingangsrechnungen (in MOCO „Ausgaben“): Lade die Belege in MOCO herunter und lege sie in Schritt 4 je Jahr als „Sonstiges“ ab.
- Einen Export für die Betriebsprüfung (GoBD, IDEA-Format) hat MOCO nicht; die Prüfung „IDEA-Export archiviert“ bleibt deshalb offen, solange ihn nicht deine Steuerberatung liefert.
- Im Jahresexport stehen die Rechnungen aus MOCO unter `lexoffice/`, die Angebote unter `moco/auftraege/`; die Spalte „Quelle“ in `belege.csv` sagt, woher ein Beleg stammt.

## Offene Zeiten

Abrechenbare Zeiten aus MOCO, die noch auf keiner Rechnung stehen, kommen als [Zeiteinträge](leistungen.md) zum Kunden. Den Kasten **Offene Zeiten** gibt es, sobald der API-Schlüssel hinterlegt ist. **Vorschau holen** ruft Zeiten und Projekte ab und zeigt je Kunde Anzahl, Dauer und Summe netto, dazu was nicht geht; erst **Zeiteinträge übernehmen** legt sie an.

- **Übernommen:** Arbeitstag, gearbeitete und abrechenbare Dauer, der Projektname als Text und der Stundensatz der Zeit. Steht dort 0, ist in MOCO kein Satz hinterlegt, und es gilt der des Kunden in Haben; Zeiten, die nichts kosten sollen, sind in MOCO nicht abrechenbar. Mitarbeiter kennt Haben nicht: Name, Leistung und Beschreibung stehen zusammen in der Tätigkeit, etwa „Anna Muster: Konzept – Startseite“. Danach lässt sich die Liste filtern. Unterschiedliche Sätze je Mitarbeiter werden beim Abrechnen eigene Positionen.
- **Nicht übernommen:** Zeiten, die nicht abrechenbar sind oder die MOCO schon abgerechnet hat; abgerechnete stecken in den Rechnungen im Archiv. Zeiten aus archivierten Projekten bleiben ebenfalls draußen, weil ein archiviertes Projekt in MOCO abgeschlossen ist; die Vorschau nennt nur ihre Anzahl. Willst du sie doch abrechnen, hol das Projekt in MOCO aus dem Archiv. Außerdem Zeiten mit laufendem Timer, ohne abrechenbare Dauer, mit mehr als 24 Stunden, aus Festpreisprojekten (MOCO rechnet sie über das Budget ab), aus Projekten in anderer Währung, aus Projekten, die MOCO nicht liefert, und solche, deren Kunde in Haben fehlt (zuerst „Alles abrufen“), archiviert oder kein Kunde ist. Die Vorschau nennt sie je Zeit.
- Ein erneutes Übernehmen aktualisiert offene Einträge über die Kennung der Zeit, statt sie zu verdoppeln. Was in Haben schon abgerechnet ist, bleibt, wie es ist. Rechne übernommene Zeiten danach nur noch in Haben ab, nicht mehr in MOCO, damit keine Zeit zweimal auf eine Rechnung kommt.
- Der Abruf läuft nicht, solange ein Abruf der Belege läuft; je 100 Zeiten oder Projekte eine Anfrage.

## Was nicht übernommen wird

Projekte, nicht abrechenbare Zeiten, Zahlungspläne von Festpreisprojekten, schon erzeugte und noch nicht abgerechnete Zusatzleistungen, Leads und Deals, Planung und Spesen.

## Andere API-Adresse

Haben spricht mit `https://<subdomain>.mocoapp.com/api/v1`. Die Umgebungsvariable `MOCO_API_URL` setzt eine andere Adresse, etwa zum Testen gegen einen nachgestellten Server.

## Vor der Kündigung

- [ ] Abruf ist fertig, die Liste der fehlgeschlagenen Belege ist leer
- [ ] Angebote im Archiv, fehlende PDFs von Hand nachgereicht
- [ ] Kontakte mit Adresse nur im Adresszusatz geprüft
- [ ] Für jedes Geschäftsjahr: DATEV-Buchungsstapel, ELSTER-Protokolle und Kontoauszüge abgelegt, jeweils mit Jahr
- [ ] Umsatz und Umsatzsteuer je Jahr mit MOCO verglichen, überzahlte Rechnungen geklärt
- [ ] Offene Posten übernommen oder die Gründe geklärt
- [ ] Offene Zeiten übernommen oder in MOCO abgerechnet
- [ ] Wiederkehrende Zusatzleistungen in MOCO beendet, die Vorlagen in Haben geprüft und aktiviert
- [ ] Nächste Rechnungsnummer in Haben gesetzt
- [ ] Jahresexport für jedes übernommene Jahr heruntergeladen
- [ ] Zugang zu MOCO in Haben entfernt (das löscht ihn nur in Haben, nicht in MOCO)
