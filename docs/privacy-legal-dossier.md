# Italian Rainforest — Dossier privacy per la validazione legale

Stato al 4 dicembre 2026. Documento tecnico preparato per il consulente legale: descrive che cosa il
sito fa **oggi** (verificato nel codice e sull'ambiente di Preview). **Nessun testo è approvato**:
l'informativa pubblicata è una bozza (`draft-2026-11`) e va sostituita con il testo validato.
Lancio previsto: 15 dicembre 2026 su `https://www.italianrainforest.org`.

## 1. Dove si trovano i testi

| Contenuto | File | Note |
|---|---|---|
| Informativa privacy (IT/EN) | `src/app/[locale]/privacy/page.tsx` (costante `BODY`) | bozza, non indicizzata; contiene segnaposto (ragione sociale, P.IVA, destinatari, conservazione) e cita un modulo "Richiedi i contatti" non più attivo |
| Avviso "bozza" sulla pagina privacy | `src/lib/i18n/dictionaries/it.ts` / `en.ts` → `privacy.draft` | da rimuovere alla pubblicazione |
| Consensi modulo newsletter (IT/EN) | dizionari → `newsletter.consentPrivacy`, `newsletter.consentNewsletter`, `newsletter.microcopy` | due caselle obbligatorie |
| Consensi moduli download / embed / segnalazioni | dizionari → `lead.consent`, `lead.marketing` (casella newsletter facoltativa) | i moduli dell'explorer sono in inglese su entrambe le home |
| Testo del consenso salvato come prova | `src/lib/newsletter/service.ts` → `consentText()` | il testo esatto visto dall'utente è salvato in `newsletter_consent_events.consent_text` |
| Versioni | variabili `PRIVACY_POLICY_VERSION`, `NEWSLETTER_CONSENT_VERSION` | salvate su ogni riga; `draft-2026-11` è rifiutata in Production |
| Pagine conferma / disiscrizione | dizionari → `newsletterConfirm`, `newsletterUnsubscribe` | testi approvati dal titolare |
| Email (Brevo) | template 11 (doppio opt-in), 10 (benvenuto registrazione), 2 (benvenuto newsletter); footer campagne in `src/lib/news.ts` → `campaignFooter()` | vedi §8 |

## 2. Titolare e fornitori (da completare dal titolare)

- Titolare: Rainmakers (Milano) — ragione sociale, sede, P.IVA **da indicare**. Contatto: `info@italianrainforest.org`.
- Fornitori coinvolti (responsabili del trattamento da formalizzare):

| Fornitore | Ruolo | Dati |
|---|---|---|
| Vercel Inc. (USA) | hosting del sito e delle API | log tecnici delle richieste (IP, user agent) |
| Supabase Inc. | database delle richieste e delle iscrizioni (fonte di verità) | tutti i dati dei moduli e lo storico dei consensi; regione del progetto da riportare dal pannello Supabase |
| Brevo (Sendinblue SAS, Francia) | invio email (doppio opt-in, benvenuto, newsletter), liste contatti, notifiche interne SMTP | email, nome, cognome, lingua, link di disiscrizione personale |
| Airtable (Formagrid Inc., USA) | copia CRM a senso unico per il team (tre tabelle) | dati delle richieste e delle iscrizioni |

Trasferimenti extra-UE (Vercel, Supabase, Airtable): da valutare (DPF / clausole contrattuali standard).

## 3. Trattamenti, finalità e dati raccolti

| Trattamento | Modulo | Dati | Finalità (proposta, da validare) |
|---|---|---|---|
| Registrazione per download (CSV / Excel / mappa PNG / PDF) | "Scarica" nell'explorer, una sola volta per browser | nome, cognome, email, organizzazione (facoltativa), tipo di file, filtri attivi e numero di righe, lingua, pagina / sezione / pulsante, UTM; poi un "evento" per ogni download successivo | gestire la richiesta e misurare l'uso del database |
| Registrazione per embed ("Sharing is caring") | stesso modulo | come sopra + tipo di embed e lingua | idem |
| Richiesta di aggiornamento del database | "Segnala un aggiornamento" | email, nome / cognome / telefono del referente, organizzazione, sito, dettagli della segnalazione | aggiornare la mappatura |
| Newsletter RAINFOREST RADAR | modulo dedicato o casella facoltativa negli altri moduli | email, nome, cognome, lingua, origine, storico dei consensi (testo, versione, data, IP no*) | invio della newsletter, solo con consenso e doppio opt-in |
| Notifiche interne | automatiche | riepilogo della richiesta inviato a `info@italianrainforest.org` | gestione operativa |

\* Lo storico dei consensi non contiene l'indirizzo IP; IP e user agent compaiono solo nei log tecnici di Vercel e nei limiti di frequenza in memoria (anti-abuso).

Controlli anti-bot: campo nascosto (honeypot) e tempo di compilazione; nessun captcha di terze parti.

## 4. Flussi dei dati

```
Browser ──► API del sito (Vercel) ──► Supabase (registrazione obbligatoria prima di rispondere)
                                         ├──► Airtable base IRF, 3 tabelle CRM (copia a senso unico)
                                         ├──► Brevo lista SIGNUP 14 (registrazioni e segnalazioni)
                                         ├──► Brevo doppio opt-in → lista RADAR 7 (solo dopo la conferma)
                                         └──► notifica SMTP interna (Brevo) a info@
Brevo (disiscrizione da campagna) ──► webhook autenticato ──► Supabase ──► Airtable
Riconciliazione ogni 10 minuti (Supabase Cron) per ritentare gli invii falliti.
```

Il database master dei player (RAINMAKERS OS) contiene dati di organizzazioni; il sito ne pubblica solo
i campi pubblici. Email, telefoni e referenti dei player non sono mai letti né pubblicati.

## 5. Doppio opt-in

1. L'utente spunta le due caselle (presa visione dell'informativa + richiesta di iscrizione). La riga resta
   PENDING; il consenso è registrato con testo, versione e data.
2. Brevo invia l'email di conferma (template 11). Senza clic non succede nient'altro.
3. Il clic porta a una pagina del sito che verifica il link firmato; solo allora lo stato diventa SUBSCRIBED
   e il contatto entra nella lista 7. Segue un'unica email di benvenuto (template 2).
4. Un nuovo consenso dopo una disiscrizione apre un nuovo ciclo di doppio opt-in; il consenso originario non
   viene mai sovrascritto.

## 6. Comunicazioni di servizio e newsletter

| Email | Categoria proposta | Meccanismo di disiscrizione |
|---|---|---|
| Conferma iscrizione (11) | servizio (conferma di una richiesta) | nessuno: senza conferma l'iscrizione non avviene |
| Benvenuto dopo la registrazione (10) | servizio, una volta per registrazione; non iscrive a nessuna newsletter | contatto `info@italianrainforest.org` per richieste e opposizione |
| Benvenuto newsletter (2) | primo invio della newsletter | link del sito: toglie solo da Rainforest Radar |
| Campagne Rainforest Radar | newsletter | 1) link del sito (solo Rainforest Radar); 2) link Brevo obbligatorio (blocca tutte le email marketing dell'account Brevo, condiviso con altre iniziative Rainmakers) |
| Notifiche interne | solo al team | — |

Da valutare: la qualificazione del template 10 come comunicazione di servizio; l'uso della lista Brevo
SIGNUP (14) per eventuali comunicazioni future a chi si è registrato senza consenso newsletter (oggi nessun
invio è previsto oltre al benvenuto).

## 7. Disiscrizione

- Dal link del sito: pagina di conferma (nessuna modifica alla sola apertura), poi stato UNSUBSCRIBED
  (canale WEBSITE), rimozione dalla lista 7, spostamento nella tabella Airtable dei disiscritti.
- Dal link Brevo o dal pulsante di disiscrizione del client di posta: Brevo blocca il contatto e avvisa il
  sito (webhook autenticato) → UNSUBSCRIBED (canale BREVO).
- Un contatto UNSUBSCRIBED o BLOCKED non viene mai riattivato senza un nuovo consenso e un nuovo doppio
  opt-in. Le risposte del sito non rivelano mai se un indirizzo è già noto.

## 8. Footer delle email (testi attuali, da validare)

- Template 10: "Email di servizio inviata in seguito alla registrazione sul sito ItalianRainforest.it: non
  comporta l'iscrizione a Rainforest Radar né ad altre newsletter." + EN; "Domande sui tuoi dati o richieste di
  non essere più contattato: info@italianrainforest.org". Indirizzo: Via Giosuè Carducci 8, 20123 Milano.
- Template 11: "Ricevi questa email perché con questo indirizzo è stata richiesta l'iscrizione a Rainforest
  Radar. Senza la tua conferma non verrai iscritto e non riceverai altre email." + EN; "Assistenza:
  info@italianrainforest.org".
- Template 2: link di disiscrizione al sito.
- Campagne: "Ricevi Rainforest Radar perché ti sei iscritto con doppia conferma su ItalianRainforest.it." —
  "Disiscriviti da Rainforest Radar (le altre comunicazioni non cambiano) · Disiscriviti da tutte le email marketing".

## 9. Conservazione e cancellazione

- **Nessun periodo di conservazione è oggi definito né applicato automaticamente.** Da stabilire per:
  registrazioni download / embed, segnalazioni, iscrizioni non confermate (PENDING), disiscritti (prova del
  consenso e della revoca), log tecnici.
- La cancellazione su richiesta oggi è manuale (Supabase, Airtable, Brevo).

## 10. Iscrizioni avvenute in Preview

- La Preview era raggiungibile pubblicamente. Una persona reale (indirizzo gmail.com) si è iscritta il
  4/12/2026 con l'informativa in bozza: nessuna email inviata, dati solo in Supabase.
- Dopo il lancio questa iscrizione resta bloccata per sempre (consenso precedente alla data di attivazione).
  Se la persona si iscrive di nuovo sul sito definitivo, riceve un normale doppio opt-in con l'informativa
  definitiva. Da decidere: termine di cancellazione.
- Altre righe presenti: indirizzi di test interni e una registrazione del 3/12 non verificabile, mai trasmesse.

## 11. Cookie e strumenti di tracciamento (verificati sulla Preview)

- **Nessun cookie** impostato dal sito; nessuno script di terze parti caricato; mappa e caratteri serviti dal
  sito stesso (nessuna chiamata a Google Fonts o a fornitori di mappe in esecuzione).
- **Analytics: nessuno attivo** (`NEXT_PUBLIC_ANALYTICS_PROVIDER` non impostato). Il codice supporta Plausible
  o Umami (senza cookie) se in futuro attivati: da indicare nell'informativa in quel caso.
- Memoria del browser:
  - `localStorage` `irf-lead-v1`: il profilo della registrazione (nome, cognome, email, organizzazione, id della
    registrazione) per non richiedere di nuovo il modulo a ogni download; resta nel browser finché l'utente non
    lo cancella. Da valutare come strumento tecnico necessario al servizio richiesto.
  - `sessionStorage` `irf_utm`: parametri UTM della visita (campagna di provenienza), cancellati alla chiusura
    della scheda, inviati con i moduli. Da valutare (finalità di misurazione).
- Log tecnici di hosting (Vercel) e limiti di frequenza anti-abuso.

## 12. Domande aperte per il legale

1. Basi giuridiche: registrazione per download/embed (contratto / misure precontrattuali / legittimo interesse?).
2. Qualificazione del template 10 e necessità di un meccanismo di opposizione più strutturato.
3. Periodi di conservazione per ogni categoria (§9).
4. Trasferimenti extra-UE e nomine dei responsabili (§2).
5. `localStorage` / `sessionStorage` (§11): informativa sufficiente o consenso necessario.
6. Trattamento dell'iscrizione avvenuta in Preview (§10).
7. Testo definitivo dell'informativa e dei consensi; nuova versione da impostare in Production.
