# Airtable — dedicated technical user for the CRM integrations (operational guide)

**Not executed.** Nothing here has been created, changed or rotated. Every step needs the
owner's approval (paid seat, permissions, token swap). Base and tables are never moved.

## 1. Current situation (verified 2026-12-04, read-only)

- Both tokens (`AIRTABLE_TOKEN`, data read; `AIRTABLE_SYNC_PAT`, CRM write) belong to the **same
  Airtable user**, the owner (`usrRVaMc49HgZTJ3k`), with Creator access on base IRF
  `appvqTL4nbC6uzOQ6` (workspace "Rainmakers"). A token can do what its user can do in the bases it
  was given, within its scopes: `AIRTABLE_SYNC_PAT` can technically write the master.
- Protection today = the application only: `assertWritableTable()` (three CRM table ids, master
  refused before any HTTP call) + GET-only data reader + separate tokens.
- **Plan**: the API does not expose it outside Enterprise. Check: Airtable → workspace "Rainmakers" →
  Settings / Billing. Table editing permissions need **Team, Business or Enterprise Scale**; on Free
  they are not available and this guide cannot be applied (keep the application control, §7).
- **Cost**: one extra collaborator with edit access = one paid seat on paid plans (list price
  around USD 20–24 per seat/month on Team, 45–54 on Business, annual vs monthly billing; check the
  Billing page for the current price and currency). Read-only collaborators are free, but a read-only
  user cannot write the CRM tables.

## 2. Target model

| | Owner (today) | Technical user `irf-integrations@…` (new) |
|---|---|---|
| Base IRF role | Creator | **Editor** (cannot change schema, permissions or create tokens with schema write) |
| Master `tblrIdWOLLeGADUuP` | edits | **cannot create, edit or delete** (table editing permission) |
| 3 CRM tables | edits | create / edit / delete records |
| Other tables of base IRF | edits | **cannot edit** (same table permission) |
| Tokens | data read token (`AIRTABLE_TOKEN`) can stay with the owner | new `AIRTABLE_SYNC_PAT`, base IRF only |

## 3. Procedure (owner, Airtable UI)

1. **Mailbox**: a dedicated address the team controls (e.g. an alias of info@italianrainforest.org).
   Not a personal mailbox.
2. **Invite** it to base IRF only (not to the workspace) as **Editor**. Accept the invitation and set a
   strong password + 2FA in the password manager.
3. **Protect the master**: base IRF → table RAINMAKERS OS → table menu → "Edit table permissions":
   - "Who can create records" / "edit records" / "delete records" → **Creators and up** (or "Specific
     users" = the people who maintain the master). Editors, including the technical user, lose write
     access to the master. Check first that no human Editor needs to edit it.
   - Field permissions are not needed once the table is restricted.
4. **Same restriction** on every other non-CRM table of base IRF.
5. **CRM tables** (IRF - USERS REQUESTS `tblFGREkyT3gpoW6p`, NEWSLETTER IRF SUBSCRIBED USERS
   `tblMRZyQpeLFVW7ee`, NEWSLETTER IRF UNSUBSCRIBED USERS `tblvsJE7InoUjWiBg`): leave "Editors and up".
6. **Create the token** while logged in as the technical user: airtable.com/create/tokens →
   name `IRF CRM sync (Production)`, scopes `data.records:read`, `data.records:write`,
   `schema.bases:read` (used by `npm run airtable:schema-check` / `integrations:discover`), access: **base
   IRF only**. Copy it directly into the password manager.

## 4. Verification through the API (before the swap)

With the NEW token in a local shell variable only (never committed, never printed):
1. `GET /v0/meta/whoami` → id of the technical user (not the owner).
2. `GET /v0/meta/bases` → only `appvqTL4nbC6uzOQ6`.
3. CRM write: create one record `test-irf-qa+airtable@example.com` in IRF - USERS REQUESTS, read it,
   delete it → 200 / 200 / 200.
4. Master refusal, harmless: `PATCH /v0/appvqTL4nbC6uzOQ6/tblrIdWOLLeGADUuP` with a **non-existent**
   record id (`recXXXXXXXXXXXXXX`) and an empty `fields` object → expected **403**
   (`INVALID_PERMISSIONS…`), proving the token cannot write the master. Nothing can be modified: the
   record does not exist and no field is sent. Run it only with this approval.
5. `npm run airtable:schema-check` with the new token → same result as today.

## 5. Swap (rotation without downtime)

1. Vercel Production (and Preview if still used): replace `AIRTABLE_SYNC_PAT` with the new token,
   redeploy. `.env.local`: replace the value locally.
2. Trigger one reconciliation (`/api/newsletter/reconcile` with the bearer) and check that the report has
   no Airtable error; check one real CRM write on the next submission.
3. **Revoke** the old `AIRTABLE_SYNC_PAT` (airtable.com/create/tokens, owner account) only after step 2.
4. Optional, later: the data read token can also move to the technical user (scope `data.records:read`
   + view access); the master stays read-only for it by the table permission.

## 6. Rollback

- New token failing: put the old `AIRTABLE_SYNC_PAT` value back in Vercel and redeploy (keep the old
  token until §5 step 2 is verified).
- Table permissions blocking a person: table menu → "Edit table permissions" → back to "Editors and up".
- Technical user: remove it from the base (its tokens stop working immediately).

## 7. Residual risk

- With the technical user: a leaked CRM token can alter only the three CRM tables (restorable from
  Airtable history / the CSV backup of the release procedure); the master stays protected by Airtable.
- Without it (Free plan or no extra seat): the risk described in `docs/production-release.md` §13 remains;
  the application control and token separation stay in place.
