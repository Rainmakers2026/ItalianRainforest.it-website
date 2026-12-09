/**
 * `next build` on the committed snapshot: the live source (AIRTABLE_*) is blanked, so no page is
 * prerendered from Airtable and no Airtable request is made (local checks, e2e). Empty values
 * win over .env.local (Next never overrides a variable that is already defined).
 * Google Tag Manager is blanked too: local checks and e2e never load gtm.js nor send events to Google.
 */
import { spawnSync } from 'node:child_process';

const env = { ...process.env, AIRTABLE_TOKEN: '', AIRTABLE_BASE_ID: '', AIRTABLE_TABLE: '', AIRTABLE_VIEW: '', NEXT_PUBLIC_GTM_ID: '' };
const run = (args) => spawnSync(process.execPath, args, { stdio: 'inherit', env }).status ?? 1;
const code = run(['scripts/check-airtable-readonly.mjs']) || run(['scripts/copy-vendor.mjs']) || run(['node_modules/next/dist/bin/next', 'build']);
process.exit(code);
