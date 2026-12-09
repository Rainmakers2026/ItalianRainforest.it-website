/**
 * The CRM tables share base IRF with the Rainmakers OS master (owner decision 2026-12-04).
 * An Airtable token cannot be limited to some tables of a base, so the application blocks
 * every CRM request that is not aimed at one of the three allowlisted CRM tables — before
 * any HTTP call. These tests prove that no write (nor read) can reach the master.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
import { airtableSyncConfig, airtableUserRequestsConfig } from '@/lib/newsletter/config';
import { AirtableError, assertWritableTable, deleteRecord, findBySupabaseId, upsertBySupabaseId, writableTableIds } from '@/lib/newsletter/airtable';

const BASE = 'appvqTL4nbC6uzOQ6';
const MASTER = 'tblrIdWOLLeGADUuP';
const UR = 'tblFGREkyT3gpoW6p';
const SUBS = 'tblMRZyQpeLFVW7ee';
const UNSUBS = 'tblvsJE7InoUjWiBg';
const OTHER = 'tblEqAtJKrziauUJd'; // INNOVATE YOUR COMPANY (Rainmakers.it): never written by this site
const ENV = {
  AIRTABLE_BASE_ID: BASE,
  AIRTABLE_TABLE: MASTER,
  AIRTABLE_TOKEN: 'patREADONLY.test',
  AIRTABLE_SYNC_PAT: 'patCRMWRITE.test',
  AIRTABLE_SYNC_BASE_ID: BASE,
  AIRTABLE_USER_REQUESTS_TABLE_ID: UR,
  AIRTABLE_NEWSLETTER_SUBSCRIBERS_TABLE_ID: SUBS,
  AIRTABLE_NEWSLETTER_UNSUBSCRIBERS_TABLE_ID: UNSUBS,
  INTEGRATIONS_DISABLED: '',
};
const cfg = { pat: ENV.AIRTABLE_SYNC_PAT, baseUrl: 'https://api.airtable.com', baseId: BASE };
let saved: NodeJS.ProcessEnv;
let fetchSpy: ReturnType<typeof vi.fn>;

beforeEach(() => {
  saved = { ...process.env };
  Object.assign(process.env, ENV);
  fetchSpy = vi.fn(async () => Response.json({ records: [{ id: 'recAAAAAAAAAAAAAA', fields: { 'SUPABASE ID': 'x' } }] }));
  vi.stubGlobal('fetch', fetchSpy);
});
afterEach(() => {
  process.env = saved;
  vi.unstubAllGlobals();
});

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return 'no error';
  } catch (e) {
    return e instanceof AirtableError ? e.code : String(e);
  }
};

describe('CRM client: writes only to the allowlisted CRM tables, never to RAINMAKERS OS', () => {
  it('the allowlist is exactly the three CRM tables (the master is never in it)', () => {
    expect(writableTableIds().sort()).toEqual([UR, SUBS, UNSUBS].sort());
    process.env.AIRTABLE_USER_REQUESTS_TABLE_ID = MASTER;
    expect(writableTableIds()).not.toContain(MASTER);
  });

  it('upsert to the master table is blocked before the API call', async () => {
    expect(await code(upsertBySupabaseId(cfg, MASTER, { 'SUPABASE ID': 'x', 'COMPANY NAME': 'Hacked' }))).toBe('forbidden_master_table');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('delete and read on the master table are blocked before the API call', async () => {
    expect(await code(deleteRecord(cfg, MASTER, 'recAAAAAAAAAAAAAA'))).toBe('forbidden_master_table');
    expect(await code(findBySupabaseId(cfg, MASTER, '11111111-1111-1111-1111-111111111111'))).toBe('forbidden_master_table');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('any other table of the base (e.g. INNOVATE YOUR COMPANY), a table name or another base is blocked', async () => {
    expect(await code(upsertBySupabaseId(cfg, OTHER, { 'SUPABASE ID': 'x' }))).toBe('forbidden_table');
    expect(await code(upsertBySupabaseId(cfg, 'RAINMAKERS OS', { 'SUPABASE ID': 'x' }))).toBe('forbidden_table');
    expect(await code(upsertBySupabaseId({ ...cfg, baseId: 'appUNDlLcUVMhC31V' }, UR, { 'SUPABASE ID': 'x' }))).toBe('forbidden_table');
    expect(() => assertWritableTable(cfg, `/v0/${BASE}/${MASTER}?records%5B%5D=recAAAAAAAAAAAAAA`)).toThrow(AirtableError);
    expect(() => assertWritableTable(cfg, `/v0/${BASE}/${MASTER}/recAAAAAAAAAAAAAA`)).toThrow(AirtableError);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('the allowlisted CRM tables are reachable (Production; outside it the production tables are refused: environment-separation tests)', async () => {
    process.env.VERCEL_ENV = 'production';
    expect(await code(upsertBySupabaseId(cfg, UR, { 'SUPABASE ID': 'x' }))).toBe('no error');
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(String(fetchSpy.mock.calls[0]![0])).toBe(`https://api.airtable.com/v0/${BASE}/${UR}`);
  });

  it('configuration: a CRM table id equal to the master table, duplicated ids or the data token are refused', () => {
    expect(airtableSyncConfig()).toMatchObject({ baseId: BASE, userRequestsTableId: UR });
    process.env.AIRTABLE_NEWSLETTER_SUBSCRIBERS_TABLE_ID = MASTER;
    expect(() => airtableSyncConfig()).toThrow(/master table/);
    process.env.AIRTABLE_NEWSLETTER_SUBSCRIBERS_TABLE_ID = UNSUBS;
    expect(() => airtableSyncConfig()).toThrow(/distinct/);
    process.env.AIRTABLE_NEWSLETTER_SUBSCRIBERS_TABLE_ID = SUBS;
    process.env.AIRTABLE_USER_REQUESTS_TABLE_ID = MASTER;
    expect(() => airtableUserRequestsConfig()).toThrow(/master table/);
    process.env.AIRTABLE_USER_REQUESTS_TABLE_ID = UR;
    process.env.AIRTABLE_SYNC_PAT = ENV.AIRTABLE_TOKEN;
    expect(() => airtableUserRequestsConfig()).toThrow(/read-only data token/);
  });

  it('the kill switch still stops everything, CRM tables included', async () => {
    process.env.INTEGRATIONS_DISABLED = 'all';
    expect(await code(upsertBySupabaseId(cfg, UR, { 'SUPABASE ID': 'x' }))).not.toBe('no error');
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
