import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import pg from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { createSession } from '../auth/sessions.js';
import { loadConfig } from '../config.js';
import type { Db } from '../db.js';
import { normaliseMemberNumber, profileComplete } from './profile.js';
import { requireCompleteProfile } from './routes.js';

describe('member numbers', () => {
  it('normalises: upper-case, no spaces or dashes, slashes kept', () => {
    expect(normaliseMemberNumber(' abt5 / 09919-23 ')).toBe('ABT5/0991923');
    expect(normaliseMemberNumber('ABT5/09919/23')).toBe('ABT5/09919/23');
    expect(normaliseMemberNumber('ts-1042')).toBe('TS1042');
  });
  it('refuses what cannot be a number', () => {
    for (const bad of ['', 'ab', 'ABCDEF', 'ABT5/0991<23', 'é123', '1'.repeat(41)]) expect(normaliseMemberNumber(bad), bad).toBeNull();
  });
});

describe('profileComplete', () => {
  const base = { name: 'A', member_type: 'continuing', member_number: 'X1', is_under_18: false, year_of_study: 2, graduation_year: null };
  it('needs name, the under-18 answer, a staff number for staff, and a year for students or a graduation year for alumni', () => {
    expect(profileComplete(base)).toBe(true);
    expect(profileComplete({ ...base, name: null })).toBe(false);
    expect(profileComplete({ ...base, member_number: null })).toBe(true);    // optional for students (25 Nov 2026)
    expect(profileComplete({ ...base, member_type: 'staff', member_number: null })).toBe(false);
    expect(profileComplete({ ...base, is_under_18: null })).toBe(false);
    expect(profileComplete({ ...base, year_of_study: null })).toBe(false);
    expect(profileComplete({ ...base, member_type: 'alumni', year_of_study: null })).toBe(false);
    expect(profileComplete({ ...base, member_type: 'alumni', year_of_study: null, graduation_year: 2023 })).toBe(true);
    expect(profileComplete({ ...base, member_type: 'staff', year_of_study: null })).toBe(true);
  });
});

/** Against a real PostgreSQL (npm run test:db -w apps/api); each test is rolled back. */
const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)('GET and PATCH /api/me (real database)', () => {
  let client: pg.Client;
  let app: FastifyInstance;
  let mediaDir: string;
  let campusId: string;
  let studentDomain: string;
  let staffDomain: string;

  function rollbackPool(): Db {
    const tx = {
      query: (sql: string, params?: unknown[]) => {
        if (sql === 'begin') return client.query('savepoint api_tx');
        if (sql === 'commit') return client.query('release savepoint api_tx');
        if (sql === 'rollback') return client.query('rollback to savepoint api_tx');
        return client.query(sql, params);
      },
      release: () => {},
    };
    return { query: (sql: string, params?: unknown[]) => client.query(sql, params), connect: async () => tx } as unknown as Db;
  }

  beforeAll(async () => {
    mediaDir = await mkdtemp(path.join(tmpdir(), 'hatua-me-'));
    client = new pg.Client({ connectionString: url });
    await client.connect();
    const domains = (await client.query<{ domain: string; member_type: string; campus_id: string }>(
      `select d.domain, d.member_type, d.campus_id from campus_email_domains d join campuses c on c.id = d.campus_id
        where c.status = 'active' order by c.created_at`)).rows;
    studentDomain = domains.find((d) => d.member_type === 'student')!.domain;
    staffDomain = domains.find((d) => d.member_type === 'staff')!.domain;
    campusId = domains[0]!.campus_id;
    const db = rollbackPool();
    app = buildApp(loadConfig({ NODE_ENV: 'test', DATABASE_URL: url!, MEDIA_DIR: mediaDir }), db);
    app.post('/api/test/needs-profile', async (req, reply) => (await requireCompleteProfile(db, req, reply)) ? { ok: true } : reply);
    await app.ready();
  });
  afterAll(async () => { await app.close(); await client.end(); await rm(mediaDir, { recursive: true, force: true }); });
  beforeEach(async () => { await client.query('begin'); });
  afterEach(async () => { await client.query('rollback'); });

  /** A freshly verified member, as verify-code makes them, and their session cookie. */
  async function member(local: string, type: 'continuing' | 'staff' = 'continuing') {
    const email = `${local}@${type === 'staff' ? staffDomain : studentDomain}`;
    const id = (await client.query<{ id: string }>(
      `insert into users (campus_id, email, member_type, verified, verified_method) values ($1, $2, $3, true, 'email_code') returning id`,
      [campusId, email, type])).rows[0]!.id;
    const token = await createSession(client, id, { userAgent: 'test', ip: '10.7.0.1' });
    const as = (method: 'GET' | 'PATCH' | 'POST' | 'DELETE', url: string, payload?: object) =>
      app.inject({ method, url, cookies: { hatua_session: token }, ...(payload ? { payload } : {}) });
    return { id, email, as };
  }
  const onboarding = { name: 'Wanjiru M.', memberType: 'fresher', course: 'Bachelor of Science (Computer Science)', yearOfStudy: 1, memberNumber: 'ABT5/09919/23', isUnder18: false };
  const classGroupsOf = async (id: string) => (await client.query<{ name: string }>(
    `select g.name from group_members m join groups g on g.id = m.group_id where m.user_id = $1 and g.auto_type = 'course_year'`, [id])).rows.map((r) => r.name);
  async function uploadedImage(owner: string): Promise<string> {
    const id = randomUUID();
    await client.query(`insert into images (id, user_id, path, width, height, bytes) values ($1, $2, $3, 320, 320, 1000)`, [id, owner, `2026/11/${id}`]);
    return id;
  }

  it('GET shows a new member their own profile, private fields included', async () => {
    const m = await member('new.me');
    const res = await m.as('GET', '/api/me');
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      id: m.id, campus: { slug: expect.any(String), name: expect.any(String) }, email: m.email, personalEmail: null, memberType: 'continuing',
      name: null, photoUrl: null, course: null, yearOfStudy: null, graduationYear: null,
      memberNumber: null, memberNumberStatus: 'unverified', isUnder18: null, interests: [], badges: [], isAdmin: false, profileComplete: false,
      memberNumberNeedsFix: false, courseNeedsFix: true, askFeedback: false, yearCheck: null, termsAcceptedAt: null,
    });
  });

  it('interests: tidied, duplicates dropped ignoring case, the whole list replaced; limits enforced', async () => {
    const m = await member('curious');
    const res = await m.as('PATCH', '/api/me', { interests: ['  Web   development ', 'Football', 'football', ''] });
    expect(res.json().interests).toEqual(['Web development', 'Football']);
    expect((await m.as('PATCH', '/api/me', { interests: ['Chess'] })).json().interests).toEqual(['Chess']);
    expect((await m.as('PATCH', '/api/me', { interests: [] })).json().interests).toEqual([]);
    for (const interests of [['x'.repeat(41)], Array.from({ length: 11 }, (_, i) => `Topic ${i}`), 'Chess']) {
      expect((await m.as('PATCH', '/api/me', { interests })).json().error, String(interests)).toBe('invalid_input');
    }
  });

  it('GET without a session is 401', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/me' })).statusCode).toBe(401);
  });

  it('onboarding completes the profile and joins the class group', async () => {
    const m = await member('onboard');
    const res = await m.as('PATCH', '/api/me', onboarding);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      name: 'Wanjiru M.', memberType: 'fresher', course: 'Bachelor of Science (Computer Science)', yearOfStudy: 1,
      memberNumber: 'ABT5/09919/23', memberNumberStatus: 'unverified', isUnder18: false, profileComplete: true,
    });
    expect(await classGroupsOf(m.id)).toEqual(['Bachelor of Science (Computer Science) — Year 1']);
  });

  it('gates other routes with 403 profile_incomplete until onboarding is done', async () => {
    const m = await member('gated');
    expect([(await m.as('POST', '/api/test/needs-profile')).statusCode, (await m.as('POST', '/api/test/needs-profile')).json().error]).toEqual([403, 'profile_incomplete']);
    await m.as('PATCH', '/api/me', onboarding);
    expect((await m.as('POST', '/api/test/needs-profile')).json()).toEqual({ ok: true });
  });

  it('moves the member to the class group of a new course or year', async () => {
    const m = await member('mover');
    await m.as('PATCH', '/api/me', onboarding);
    await m.as('PATCH', '/api/me', { memberType: 'continuing', yearOfStudy: 2 });
    expect(await classGroupsOf(m.id)).toEqual(['Bachelor of Science (Computer Science) — Year 2']);
    await m.as('PATCH', '/api/me', { course: '  Bachelor   of Commerce ' });
    expect((await m.as('GET', '/api/me')).json().course).toBe('Bachelor of Commerce');
    expect(await classGroupsOf(m.id)).toEqual(['Bachelor of Commerce — Year 2']);
  });

  it('takes only a course from the campus list, spelled as listed, and a year it runs (migration 030)', async () => {
    const m = await member('lister');
    const list = (await m.as('GET', '/api/programmes')).json() as { items: Array<{ name: string; level: string; years: number }> };
    expect(list.items.find((p) => p.name === 'Bachelor of Science (Computer Science)')).toMatchObject({ level: 'bachelor', years: 4 });
    expect(list.items.find((p) => p.name.startsWith('Diploma'))).toMatchObject({ level: 'diploma' });

    for (const typed of ['Comp Sci', 'BSc. Computer Science', 'Bsc Computer Science']) {
      const res = await m.as('PATCH', '/api/me', { ...onboarding, course: typed });
      expect([res.statusCode, res.json().message], typed).toEqual([400, 'course: choose your course from the list.']);
    }
    const ok = await m.as('PATCH', '/api/me', { ...onboarding, course: ' bachelor of science  (computer science) ' });
    expect(ok.json()).toMatchObject({ course: 'Bachelor of Science (Computer Science)', courseNeedsFix: false, profileComplete: true });

    const tooFar = await m.as('PATCH', '/api/me', { memberType: 'continuing', yearOfStudy: 5 });
    expect([tooFar.statusCode, tooFar.json().message]).toEqual([400, 'yearOfStudy: Bachelor of Science (Computer Science) runs for 4 years.']);
    const cert = await m.as('PATCH', '/api/me', { course: 'Certificate in Accounting', memberType: 'continuing', yearOfStudy: 2 });
    expect(cert.statusCode).toBe(400);
  });

  it('asks members whose course was typed before the list to pick it again', async () => {
    const m = await member('legacy');
    await m.as('PATCH', '/api/me', onboarding);
    await client.query(`update users set course = 'Comp Sci' where id = $1`, [m.id]);
    expect((await m.as('GET', '/api/me')).json()).toMatchObject({ course: 'Comp Sci', courseNeedsFix: true, profileComplete: false });
    expect((await m.as('POST', '/api/test/needs-profile')).statusCode).toBe(403);
    const fixed = await m.as('PATCH', '/api/me', { course: 'Bachelor of Science (Computer Science)' });
    expect(fixed.json()).toMatchObject({ courseNeedsFix: false, profileComplete: true });
    expect(await classGroupsOf(m.id)).toEqual(['Bachelor of Science (Computer Science) — Year 1']);
  });

  it('alumni keep a graduation year instead of a year of study, and leave their class group', async () => {
    const m = await member('graduate');
    await m.as('PATCH', '/api/me', onboarding);
    const res = await m.as('PATCH', '/api/me', { memberType: 'alumni' });
    expect(res.json()).toMatchObject({ memberType: 'alumni', yearOfStudy: null, profileComplete: false });
    expect(await classGroupsOf(m.id)).toEqual([]);
    expect((await m.as('PATCH', '/api/me', { graduationYear: 2025 })).json()).toMatchObject({ graduationYear: 2025, profileComplete: true });
  });

  it('students cannot become staff, and staff stay staff', async () => {
    const s = await member('not.staff');
    expect((await s.as('PATCH', '/api/me', { memberType: 'staff' })).json().error).toBe('invalid_input');
    const t = await member('lecturer', 'staff');
    expect((await t.as('PATCH', '/api/me', { memberType: 'continuing' })).json().error).toBe('invalid_input');
    const ok = await t.as('PATCH', '/api/me', { name: 'Dr T', memberType: 'staff', memberNumber: 'TS-1042', isUnder18: false, yearOfStudy: 3 });
    expect(ok.json()).toMatchObject({ memberType: 'staff', memberNumber: 'TS-1042', yearOfStudy: null, profileComplete: true });
    expect(await classGroupsOf(t.id)).toEqual([]);
  });

  it('member numbers: one account per number, however it is typed', async () => {
    const a = await member('first.owner');
    const b = await member('second.claimer');
    expect((await a.as('PATCH', '/api/me', { memberNumber: 'ABT5/09919/23' })).statusCode).toBe(200);
    const taken = await b.as('PATCH', '/api/me', { memberNumber: ' abt5/09919/23 ', name: 'B' });
    expect([taken.statusCode, taken.json().error]).toEqual([409, 'member_number_taken']);
    expect((await b.as('GET', '/api/me')).json().name).toBeNull();          // nothing else was saved either
    expect((await a.as('PATCH', '/api/me', { memberNumber: 'ABT5/09919/23' })).statusCode).toBe(200);   // own number again is fine
  });

  it('a deleted account frees its member number', async () => {
    const a = await member('leaver');
    await a.as('PATCH', '/api/me', { memberNumber: 'ABT5/00001/20' });
    await client.query('update users set email = null, deleted_at = now() where id = $1', [a.id]);
    expect((await (await member('rejoiner')).as('PATCH', '/api/me', { memberNumber: 'ABT5/00001/20' })).statusCode).toBe(200);
  });

  it('a changed number goes back to unverified', async () => {
    const m = await member('renumber');
    await m.as('PATCH', '/api/me', { memberNumber: 'ABT5/00001/23' });
    await client.query(`update users set member_number_status = 'verified' where id = $1`, [m.id]);
    expect((await m.as('PATCH', '/api/me', { memberNumber: 'abt5/00001/23' })).json().memberNumberStatus).toBe('verified');   // same number
    expect((await m.as('PATCH', '/api/me', { memberNumber: 'ABT5/00002/23' })).json().memberNumberStatus).toBe('unverified');
  });

  it('rejects bad input, saving nothing', async () => {
    const m = await member('careless');
    for (const body of [{ memberNumber: 'nope' }, { name: '' }, { name: 'x'.repeat(81) }, { yearOfStudy: 9 }, { graduationYear: 1900 },
      { isUnder18: 'no' }, { email: 'other@x.example' }, { memberNumberStatus: 'verified' }, { course: 'c'.repeat(121) }]) {
      const res = await m.as('PATCH', '/api/me', body);
      expect([res.statusCode, res.json().error], JSON.stringify(body)).toEqual([400, 'invalid_input']);
    }
    expect((await m.as('GET', '/api/me')).json()).toMatchObject({ name: null, memberNumber: null, memberNumberStatus: 'unverified' });
  });

  it('checks registration numbers against the campus format; staff numbers are not checked', async () => {
    const m = await member('formatted');
    for (const bad of ['EBT1', 'ebt1', 'ABT5/09919', 'ABT5/0991/23', 'ABT/09919/23', 'ABT5/09919/2023', 'ABCDE5/09919/23']) {
      const res = await m.as('PATCH', '/api/me', { memberNumber: bad });
      expect([res.statusCode, res.json().error], bad).toEqual([400, 'invalid_input']);
      expect(res.json().message, bad).toContain('ABT5/09919/23');   // the example comes from the campus row
    }
    for (const good of ['EB1/12345/21', 'abt5 / 09919 / 23', 'SCIT4/00042/19']) {
      expect((await m.as('PATCH', '/api/me', { memberNumber: good })).statusCode, good).toBe(200);
    }
    const s = await member('staffed', 'staff');
    expect((await s.as('PATCH', '/api/me', { memberNumber: 'TS-1042' })).statusCode).toBe(200);
    // A campus with no pattern has no format check.
    await client.query('update campuses set reg_number_pattern = null');
    expect((await m.as('PATCH', '/api/me', { memberNumber: 'EBT1' })).statusCode).toBe(200);
  });

  it('the registration number is optional for students and alumni; staff keep a staff number', async () => {
    const m = await member('nonumber');
    const { memberNumber: _skip, ...withoutNumber } = onboarding;
    expect((await m.as('PATCH', '/api/me', withoutNumber)).json()).toMatchObject({ memberNumber: null, profileComplete: true });
    expect((await m.as('POST', '/api/posts', { body: 'hello' })).statusCode).toBe(201);
    // Add one, then remove it again with an empty value or null.
    expect((await m.as('PATCH', '/api/me', { memberNumber: 'ABT5/09919/23' })).json().memberNumber).toBe('ABT5/09919/23');
    expect((await m.as('PATCH', '/api/me', { memberNumber: '  ' })).json()).toMatchObject({ memberNumber: null, profileComplete: true });
    await m.as('PATCH', '/api/me', { memberNumber: 'ABT5/09919/23' });
    expect((await m.as('PATCH', '/api/me', { memberNumber: null })).json().memberNumber).toBeNull();
    // A number that IS given must still be in the right format.
    expect((await m.as('PATCH', '/api/me', { memberNumber: 'EBT1' })).json().error).toBe('invalid_input');

    const s = await member('staffnumber', 'staff');
    expect((await s.as('PATCH', '/api/me', { name: 'Dr N', isUnder18: false })).json().profileComplete).toBe(false);
    await s.as('PATCH', '/api/me', { memberNumber: 'TS-1042' });
    expect((await s.as('PATCH', '/api/me', { memberNumber: '' })).json().error).toBe('invalid_input');
  });

  it('a number saved before the format check (e.g. EBT1) must be fixed before posting', async () => {
    const m = await member('oldnumber');
    expect((await m.as('PATCH', '/api/me', onboarding)).json().profileComplete).toBe(true);
    // As if saved before migration 017.
    await client.query(`update users set member_number = 'EBT1', member_number_normalised = 'EBT1' where id = $1`, [m.id]);
    expect((await m.as('GET', '/api/me')).json()).toMatchObject({ memberNumber: 'EBT1', memberNumberNeedsFix: true, profileComplete: false });
    expect((await m.as('POST', '/api/posts', { body: 'hello' })).json().error).toBe('profile_incomplete');
    expect((await m.as('PATCH', '/api/me', { memberNumber: 'EBT1/00123/24' })).json()).toMatchObject({ memberNumberNeedsFix: false, profileComplete: true });
    // Or simply remove it: the number is optional.
    await client.query(`update users set member_number = 'EBT1', member_number_normalised = 'EBT1' where id = $1`, [m.id]);
    expect((await m.as('PATCH', '/api/me', { memberNumber: '' })).json()).toMatchObject({ memberNumber: null, memberNumberNeedsFix: false, profileComplete: true });
    // Staff with any number are fine.
    const s = await member('oldstaff', 'staff');
    await s.as('PATCH', '/api/me', { name: 'Dr S', memberNumber: 'TS-1042', isUnder18: false });
    await client.query(`update users set member_number = 'S1', member_number_normalised = 'S1' where id = $1`, [s.id]);
    expect((await s.as('GET', '/api/me')).json()).toMatchObject({ memberNumberNeedsFix: false, profileComplete: true });
  });

  it('academic years start on the campus start date (1 September), Nairobi time', async () => {
    const ay = async (at: string) => (await client.query<{ y: number }>('select academic_year($1, $2::timestamptz) as y', [campusId, at])).rows[0]!.y;
    expect(await ay('2026-08-31T23:30:00+03:00')).toBe(2025);
    expect(await ay('2026-09-01T00:30:00+03:00')).toBe(2026);
    expect(await ay('2027-01-15T12:00:00+03:00')).toBe(2026);
  });

  it('moves students up a year when a new academic year starts, and asks them to confirm', async () => {
    const m = await member('mover');
    await m.as('PATCH', '/api/me', onboarding);   // fresher, Year 1, Bachelor of Science (Computer Science)
    // As if their year was set last academic year.
    await client.query('update users set study_year_academic_year = study_year_academic_year - 1 where id = $1', [m.id]);
    const moved = (await m.as('GET', '/api/me')).json();
    expect(moved).toMatchObject({ memberType: 'continuing', yearOfStudy: 2, yearCheck: { from: 1, to: 2 }, profileComplete: true });
    expect(await classGroupsOf(m.id)).toEqual(['Bachelor of Science (Computer Science) — Year 2']);
    expect((await m.as('GET', '/api/me')).json().yearOfStudy).toBe(2);   // only once per academic year

    const ok = await m.as('POST', '/api/me/year-check');
    expect(ok.json()).toMatchObject({ yearOfStudy: 2, yearCheck: null });
  });

  it('correcting the year answers the question; two missed years move up two; alumni and staff stay', async () => {
    const m = await member('repeater');
    await m.as('PATCH', '/api/me', { ...onboarding, memberNumber: '', memberType: 'continuing', yearOfStudy: 2 });
    await client.query('update users set study_year_academic_year = study_year_academic_year - 2 where id = $1', [m.id]);
    expect((await m.as('GET', '/api/me')).json()).toMatchObject({ yearOfStudy: 4, yearCheck: { from: 2, to: 4 } });
    const fixed = (await m.as('PATCH', '/api/me', { yearOfStudy: 3 })).json();
    expect(fixed).toMatchObject({ yearOfStudy: 3, yearCheck: null });
    expect((await m.as('GET', '/api/me')).json().yearOfStudy).toBe(3);   // the correction holds this year

    const alum = await member('alum');
    const alumSaved = await alum.as('PATCH', '/api/me', { ...onboarding, memberNumber: '', memberType: 'alumni', yearOfStudy: null, graduationYear: 2024 });
    expect(alumSaved.statusCode, alumSaved.body).toBe(200);
    await client.query('update users set study_year_academic_year = 2000 where id = $1', [alum.id]);
    expect((await alum.as('GET', '/api/me')).json()).toMatchObject({ memberType: 'alumni', yearOfStudy: null, yearCheck: null });
  });

  it('shows current role badges; admin is a permission, not a badge', async () => {
    const m = await member('badged', 'staff');
    await client.query(`insert into roles (user_id, role, starts_at, ends_at) values
      ($1, 'staff', now() - interval '1 day', null), ($1, 'moderator', now() - interval '1 day', null),
      ($1, 'admin', now() - interval '1 day', null), ($1, 'club_leader', now() - interval '2 days', now() - interval '1 day')`, [m.id]);
    expect((await m.as('GET', '/api/me')).json()).toMatchObject({ badges: ['Moderator', 'Staff'], isAdmin: true });
  });

  it('profile photo: set from an upload, replace (old files deleted), remove; never someone else\'s image', async () => {
    const m = await member('photogenic');
    const first = await uploadedImage(m.id);
    const res = await m.as('PATCH', '/api/me', { photoImageId: first });
    expect(res.json().photoUrl).toBe(`/media/2026/11/${first}/320.webp`);

    const second = await uploadedImage(m.id);
    expect((await m.as('PATCH', '/api/me', { photoImageId: second })).json().photoUrl).toContain(second);
    expect((await client.query('select 1 from images where id = $1', [first])).rows).toHaveLength(0);

    expect((await m.as('PATCH', '/api/me', { photoImageId: null })).json().photoUrl).toBeNull();
    expect((await client.query('select 1 from images where id = $1', [second])).rows).toHaveLength(0);

    const other = await member('other.person');
    const theirs = await uploadedImage(other.id);
    expect((await m.as('PATCH', '/api/me', { photoImageId: theirs })).json().error).toBe('invalid_input');
    expect((await m.as('PATCH', '/api/me', { photoImageId: randomUUID() })).json().error).toBe('invalid_input');
  });

  // ---------------------------------------------------------------- disputes (#21)
  const dispute = (m: Awaited<ReturnType<typeof member>>, memberNumber: string, details?: string) =>
    m.as('POST', '/api/me/member-number-dispute', { memberNumber, ...(details ? { details } : {}) });

  it('a dispute goes to the admin queue and flags the unverified holder', async () => {
    const holder = await member('holder');
    await holder.as('PATCH', '/api/me', { memberNumber: 'ABT5/00777/23' });
    const owner = await member('real.owner');
    const res = await dispute(owner, 'abt5-777/23', 'This is my reg number, see my ID.');
    expect([res.statusCode, res.json()]).toEqual([202, { received: true }]);
    const row = (await client.query('select member_number_normalised, reporter_user_id, details, status from member_number_disputes where reporter_user_id = $1', [owner.id])).rows[0];
    expect(row).toEqual({ member_number_normalised: 'ABT5777/23', reporter_user_id: owner.id, details: 'This is my reg number, see my ID.', status: 'open' });
    expect((await client.query('select 1 from users where id = $1', [holder.id])).rows).toHaveLength(1);
    expect((await holder.as('GET', '/api/me')).json().memberNumberStatus).toBe('unverified');   // normalised differently: ABT5/00777/23
    await dispute(owner, 'ABT5/00777/23');
    expect((await holder.as('GET', '/api/me')).json().memberNumberStatus).toBe('disputed');
  });

  it('an admin-verified holder stays verified; nobody learns whether a number is held', async () => {
    const holder = await member('verified.holder');
    await holder.as('PATCH', '/api/me', { memberNumber: 'ABT5/00888/23' });
    await client.query(`update users set member_number_status = 'verified' where id = $1`, [holder.id]);
    const claimer = await member('claimer');
    const held = await dispute(claimer, 'ABT5/00888/23');
    const free = await dispute(claimer, 'ABT5/999/23');
    expect([held.statusCode, held.body]).toEqual([free.statusCode, free.body]);
    expect((await holder.as('GET', '/api/me')).json().memberNumberStatus).toBe('verified');
  });

  it('refuses your own number, nonsense, and more than 3 disputes a day', async () => {
    const m = await member('disputer');
    await m.as('PATCH', '/api/me', { memberNumber: 'ABT5/00001/23' });
    expect((await dispute(m, 'abt5/00001/23')).json().error).toBe('invalid_input');
    expect((await dispute(m, 'nope')).json().error).toBe('invalid_input');
    for (let i = 2; i <= 4; i++) expect((await dispute(m, `ABT5/${i}/23`)).statusCode).toBe(202);
    const fourth = await dispute(m, 'ABT5/5/23');
    expect([fourth.statusCode, fourth.json().error]).toEqual([429, 'rate_limited']);
  });

  // ---------------------------------------------------------------- public profile (#21)
  it('a public profile shows public fields only: never email or member number', async () => {
    const them = await member('public.person');
    await them.as('PATCH', '/api/me', onboarding);
    await client.query(`insert into roles (user_id, role) values ($1, 'student_leader')`, [them.id]);
    const me = await member('looker');
    const res = await me.as('GET', `/api/users/${them.id}`);
    expect(res.json()).toEqual({
      id: them.id, name: 'Wanjiru M.', photoUrl: null, memberType: 'fresher', course: 'Bachelor of Science (Computer Science)',
      yearOfStudy: 1, graduationYear: null, interests: [], badges: ['Student Leader'],
      isFollowing: false, followsYou: false, followerCount: 0, followingCount: 0, likeCount: 0,
    });
    expect(res.body).not.toContain('@');
    expect(res.body).not.toContain('09919');
  });

  it('404 for blocked (either way), deleted, other-campus and made-up members', async () => {
    const me = await member('viewer');
    const blockedByMe = await member('blocked.by.me');
    const blocksMe = await member('blocks.me');
    const gone = await member('gone.member');
    await client.query('insert into blocks (blocker_id, blocked_id) values ($1, $2), ($3, $1)', [me.id, blockedByMe.id, blocksMe.id]);
    await client.query('update users set email = null, deleted_at = now() where id = $1', [gone.id]);
    const other = (await client.query<{ id: string }>(`insert into campuses (slug, name) values ('profile-test', 'Elsewhere') returning id`)).rows[0]!.id;
    const far = (await client.query<{ id: string }>(`insert into users (campus_id, email, member_type) values ($1, 'far@elsewhere.example', 'continuing') returning id`, [other])).rows[0]!.id;
    for (const id of [blockedByMe.id, blocksMe.id, gone.id, far, randomUUID(), 'not-a-uuid']) {
      const res = await me.as('GET', `/api/users/${id}`);
      expect([res.statusCode, res.json().error], id).toEqual([404, 'not_found']);
    }
  });

  // ---------------------------------------------------------------- delete account (#21)
  it('needs { confirm: "DELETE" }', async () => {
    const m = await member('hesitant');
    for (const body of [{}, { confirm: 'delete' }, { confirm: 'DELETE', reason: 'x' }]) {
      expect((await m.as('DELETE', '/api/me', body)).json().error).toBe('invalid_input');
    }
    expect((await m.as('GET', '/api/me')).statusCode).toBe(200);
  });

  it('deletes personal data and files, signs out everywhere, keeps posts as "Deleted member"', async () => {
    const m = await member('leaving');
    await m.as('PATCH', '/api/me', { ...onboarding, memberNumber: 'ABT5/04242/23', interests: ['Chess'] });
    const photo = await uploadedImage(m.id);
    await m.as('PATCH', '/api/me', { photoImageId: photo });
    const postImage = await uploadedImage(m.id);
    const post = (await client.query<{ id: string }>(
      `insert into posts (campus_id, author_user_id, body, image_id) values ($1, $2, 'my last post', $3) returning id`, [campusId, m.id, postImage])).rows[0]!.id;
    const captionless = (await client.query<{ id: string }>(
      `insert into posts (campus_id, author_user_id, body, image_id) values ($1, $2, '', $3) returning id`, [campusId, m.id, await uploadedImage(m.id)])).rows[0]!.id;
    const friend = await member('friend');
    await client.query('insert into likes (user_id, post_id) values ($1, $2)', [m.id, post]);
    await client.query('insert into blocks (blocker_id, blocked_id) values ($1, $2)', [friend.id, m.id]);
    await client.query(`insert into roles (user_id, role) values ($1, 'student_leader')`, [m.id]);
    const otherSession = await createSession(client, m.id, { userAgent: 'laptop', ip: '10.7.0.2' });
    expect(await classGroupsOf(m.id)).toHaveLength(1);

    const res = await m.as('DELETE', '/api/me', { confirm: 'DELETE' });
    expect(res.statusCode).toBe(204);
    expect(res.cookies.find((c) => c.name === 'hatua_session')!.value).toBe('');

    const u = (await client.query('select * from users where id = $1', [m.id])).rows[0];
    expect(u.deleted_at).not.toBeNull();
    for (const col of ['email', 'name', 'photo_url', 'photo_image_id', 'course', 'year_of_study', 'graduation_year', 'member_number', 'member_number_normalised', 'is_under_18']) {
      expect(u[col], col).toBeNull();
    }
    expect(u.interests).toEqual([]);
    expect((await client.query('select 1 from images where user_id = $1', [m.id])).rows).toHaveLength(0);
    expect((await client.query('select body, image_id from posts where id = $1', [post])).rows[0]).toEqual({ body: 'my last post', image_id: null });
    // A photo post with no caption has nothing left without its photo, so it is deleted.
    expect((await client.query('select image_id, deleted_at is not null as gone from posts where id = $1', [captionless])).rows[0]).toEqual({ image_id: null, gone: true });
    expect((await client.query('select 1 from likes where user_id = $1', [m.id])).rows).toHaveLength(0);
    expect((await client.query('select 1 from blocks where blocked_id = $1', [m.id])).rows).toHaveLength(0);
    expect((await client.query('select 1 from roles where user_id = $1 and ends_at > clock_timestamp()', [m.id])).rows).toHaveLength(0);
    expect(await classGroupsOf(m.id)).toEqual([]);
    expect((await client.query('select 1 from sessions where user_id = $1 and revoked_at is null', [m.id])).rows).toHaveLength(0);

    expect((await m.as('GET', '/api/me')).statusCode).toBe(401);
    expect((await app.inject({ method: 'GET', url: '/api/me', cookies: { hatua_session: otherSession } })).statusCode).toBe(401);
    expect((await friend.as('GET', `/api/users/${m.id}`)).statusCode).toBe(404);

    // The email and the reg number are free again.
    const again = await member('leaving');
    expect((await again.as('PATCH', '/api/me', { memberNumber: 'ABT5/04242/23' })).statusCode).toBe(200);
  });

  it('accept-terms records when the member agreed, once', async () => {
    const m = await member('agrees');
    expect((await m.as('GET', '/api/me')).json().termsAcceptedAt).toBeNull();
    const first = (await m.as('POST', '/api/me/accept-terms')).json().termsAcceptedAt;
    expect(first).toEqual(expect.any(String));
    expect((await m.as('POST', '/api/me/accept-terms')).json().termsAcceptedAt).toBe(first);   // the first time stays
    expect((await app.inject({ method: 'POST', url: '/api/me/accept-terms' })).statusCode).toBe(401);
  });

  // ---------------------------------------------------------------- data export (DPA)
  it('export: a JSON download of my data, including what I deleted, never other members\' private data', async () => {
    const m = await member('exporter');
    await m.as('PATCH', '/api/me', { ...onboarding, interests: ['Chess'] });
    const other = await member('other.person');
    await other.as('PATCH', '/api/me', { ...onboarding, memberNumber: 'ABT5/00777/23' });
    const mine = (await client.query<{ id: string }>(
      `insert into posts (campus_id, author_user_id, body) values ($1, $2, 'kept post') returning id`, [campusId, m.id])).rows[0]!.id;
    await client.query(`insert into posts (campus_id, author_user_id, body, deleted_at) values ($1, $2, 'deleted post', now())`, [campusId, m.id]);
    const theirs = (await client.query<{ id: string }>(
      `insert into posts (campus_id, author_user_id, body) values ($1, $2, 'their post') returning id`, [campusId, other.id])).rows[0]!.id;
    await client.query('insert into likes (user_id, post_id) values ($1, $2)', [m.id, theirs]);
    await client.query('insert into blocks (blocker_id, blocked_id) values ($1, $2)', [m.id, other.id]);
    await client.query(`insert into reports (campus_id, reporter_id, target_type, target_id, reason) values ($1, $2, 'post', $3, 'spam')`, [campusId, m.id, theirs]);
    await client.query(`insert into reports (campus_id, reporter_id, target_type, target_id, reason) values ($1, $2, 'post', $3, 'harassment')`, [campusId, other.id, mine]);

    const res = await m.as('GET', '/api/me/export');
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-disposition']).toMatch(/^attachment; filename="[a-z0-9-]+-my-data-\d{4}-\d{2}-\d{2}\.json"$/);
    const data = res.json();
    expect(data.profile).toMatchObject({ id: m.id, email: m.email, memberNumber: 'ABT5/09919/23', interests: ['Chess'] });
    expect(data.posts.map((p: { body: string; deletedAt: string | null }) => [p.body, p.deletedAt !== null]).sort())
      .toEqual([['deleted post', true], ['kept post', false]]);   // same created_at in one transaction: order not fixed
    expect(data.likes).toEqual([{ postId: theirs, reaction: 'like', createdAt: expect.any(String) }]);
    expect(data.blocked).toEqual([{ id: other.id, name: 'Wanjiru M.', since: expect.any(String) }]);
    expect(data.reportsMade).toEqual([expect.objectContaining({ targetId: theirs, reason: 'spam' })]);   // not the report about me
    expect(data.groups).toHaveLength(1);                                                                  // the class group
    expect(data.sessions).toEqual([expect.objectContaining({ device: 'test', ip: '10.7.0.1' })]);
    expect(res.body).not.toContain(other.email);
    // The other member's reg number, in either form. ('777' alone can turn up inside a random id.)
    expect(res.body).not.toContain('00777');
    expect(res.body).not.toContain('ABT5777');
    expect(res.body).not.toContain('harassment');
  });

  it('export works while suspended, and 5 a day', async () => {
    const m = await member('busy.exporter');
    await client.query(`update users set suspended_at = now() where id = $1`, [m.id]);
    for (let i = 0; i < 5; i++) expect((await m.as('GET', '/api/me/export')).statusCode).toBe(200);
    const sixth = await m.as('GET', '/api/me/export');
    expect([sixth.statusCode, sixth.json().error]).toEqual([429, 'rate_limited']);
    expect((await app.inject({ method: 'GET', url: '/api/me/export' })).statusCode).toBe(401);
  });

  it('a suspended member can still delete their account', async () => {
    const m = await member('suspended.leaver');
    await client.query(`update users set suspended_at = now() where id = $1`, [m.id]);
    expect((await m.as('GET', '/api/me')).statusCode).toBe(403);
    expect((await m.as('DELETE', '/api/me', { confirm: 'DELETE' })).statusCode).toBe(204);
  });
});
