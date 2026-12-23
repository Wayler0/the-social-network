import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import pg from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { createSession } from '../auth/sessions.js';
import { loadConfig } from '../config.js';
import { seed, seedId } from '../seed.js';
import { rollbackPool } from '../testing/rollback-pool.js';

/** Channels against the seed data (npm run test:db -w apps/api); each test rolled back. */
const url = process.env.TEST_DATABASE_URL;
const U = (key: string) => seedId(`user:${key}`);
const G = (key: string) => seedId(`group:${key}`);

describe.skipIf(!url)('Channels (real database, seed data)', () => {
  let client: pg.Client;
  let app: FastifyInstance;
  let mediaDir: string;
  const tokens = new Map<string, string>();

  beforeAll(async () => {
    mediaDir = await mkdtemp(path.join(tmpdir(), 'hatua-channels-'));
    client = new pg.Client({ connectionString: url });
    await client.connect();
    app = buildApp(loadConfig({ NODE_ENV: 'test', DATABASE_URL: url!, MEDIA_DIR: mediaDir }), rollbackPool(client));
    await app.ready();
  });
  afterAll(async () => { await app.close(); await client.end(); await rm(mediaDir, { recursive: true, force: true }); });
  beforeEach(async () => { await client.query('begin'); await seed(client, { mediaDir }); tokens.clear(); });
  afterEach(async () => { await client.query('rollback'); });

  async function as(who: string, method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, payload?: object) {
    let token = tokens.get(who);
    if (!token) { token = await createSession(client, U(who), { userAgent: 'test', ip: '10.12.0.2' }); tokens.set(who, token); }
    return app.inject({ method, url, cookies: { hatua_session: token }, ...(payload ? { payload } : {}) });
  }
  const make = (who: string, name = 'Amina Talks', description?: string) =>
    as(who, 'POST', '/api/channels', { name, ...(description ? { description } : {}) });

  it('makes one channel per member, public, owner-only posting, followable', async () => {
    const res = await make('amina', '  Amina   Talks ', 'Campus life, weekly.');
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({
      name: 'Amina Talks', description: 'Campus life, weekly.', kind: 'channel', visibility: 'public',
      posting: 'admins_only', myRole: 'admin', canFollow: true, followerCount: 0,
    });
    const again = await make('amina', 'Second');
    expect([again.statusCode, again.json().error]).toEqual([409, 'already_has_channel']);
    expect((await make('amina', '')).statusCode).toBe(400);
  });

  it('lists your channel first, then the others by followers; not in the groups lists or search', async () => {
    const mine = (await make('amina')).json();
    const other = (await make('brian', 'Brian Builds')).json();
    expect((await as('cynthia', 'PUT', `/api/follows/group/${other.id}`)).statusCode).toBe(200);

    const forAmina = (await as('amina', 'GET', '/api/channels')).json();
    expect(forAmina.mine.id).toBe(mine.id);
    expect(forAmina.items.map((c: { id: string }) => c.id)).toEqual([other.id]);
    expect(forAmina.items[0].followerCount).toBe(1);

    const forCynthia = (await as('cynthia', 'GET', '/api/channels')).json();
    expect(forCynthia.mine).toBeNull();
    expect(forCynthia.items[0]).toMatchObject({ id: other.id, following: true });

    const groups = (await as('cynthia', 'GET', '/api/groups')).json().items.map((g: { id: string }) => g.id);
    expect(groups).not.toContain(other.id);
    const search = (await as('cynthia', 'GET', '/api/search?q=Brian%20Builds')).json();
    expect((search.groups ?? []).map((g: { id: string }) => g.id)).not.toContain(other.id);
  });

  it('only the owner posts; posts reach followers\' feeds and anyone who opens the channel', async () => {
    const ch = (await make('amina')).json();
    const posted = await as('amina', 'POST', '/api/posts', { body: 'First channel post', groupId: ch.id });
    expect(posted.statusCode).toBe(201);
    expect(posted.json().announcement).toBe(true);

    expect((await as('brian', 'POST', '/api/posts', { body: 'Not mine', groupId: ch.id })).statusCode).toBe(403);
    expect((await as('brian', 'PUT', `/api/groups/${ch.id}/membership`)).statusCode).toBe(403);

    // Anyone on the campus may open the channel and read it.
    const page = await as('brian', 'GET', `/api/groups/${ch.id}/posts`);
    expect(page.statusCode).toBe(200);
    expect(page.json().items.map((p: { body: string }) => p.body)).toEqual(['First channel post']);

    // Followers see it in their feed; others don't.
    const feedBefore = (await as('brian', 'GET', '/api/feed')).json().items.map((p: { id: string }) => p.id);
    expect(feedBefore).not.toContain(posted.json().id);
    await as('brian', 'PUT', `/api/follows/group/${ch.id}`);
    const feedAfter = (await as('brian', 'GET', '/api/feed')).json().items.map((p: { id: string }) => p.id);
    expect(feedAfter).toContain(posted.json().id);

    // Comments from readers work like any post.
    expect((await as('brian', 'POST', `/api/posts/${posted.json().id}/comments`, { body: 'Nice' })).statusCode).toBe(201);
  });

  it('finds channels by name or about line, in the Channels list and in search', async () => {
    const talk = (await make('amina', 'Amina Talks', 'Hostel news and exams')).json();
    await make('brian', 'Brian Builds', 'Robots and code');
    const found = (await as('cynthia', 'GET', '/api/channels?q=hostel')).json();
    expect(found.items.map((c: { id: string }) => c.id)).toEqual([talk.id]);
    expect((await as('cynthia', 'GET', '/api/channels?q=x')).statusCode).toBe(400);
    const search = (await as('cynthia', 'GET', '/api/search?q=Amina%20Talks&type=channels')).json();
    expect(search.channels).toEqual([{ id: talk.id, name: 'Amina Talks', description: 'Hostel news and exams', followerCount: 0 }]);
    expect((await as('cynthia', 'GET', '/api/search?q=Talks')).json().channels.map((c: { id: string }) => c.id)).toEqual([talk.id]);
  });

  it('polls: the owner asks, each member picks one answer, can change or take it back', async () => {
    const ch = (await make('amina')).json();
    const asked = await as('amina', 'POST', '/api/posts',
      { body: 'Best time for the Friday session?', groupId: ch.id, poll: { options: [' 2 PM ', '4 PM', '6  PM'] } });
    expect(asked.statusCode).toBe(201);
    const poll = asked.json().poll;
    expect(poll).toMatchObject({ totalVotes: 0, myVote: null });
    expect(poll.options.map((o: { label: string }) => o.label)).toEqual(['2 PM', '4 PM', '6 PM']);
    const [two, four] = poll.options;
    const url = `/api/posts/${asked.json().id}/vote`;

    expect((await as('brian', 'PUT', url, { optionId: two.id })).json()).toMatchObject({ totalVotes: 1, myVote: two.id });
    const changed = (await as('brian', 'PUT', url, { optionId: four.id })).json();
    expect([changed.totalVotes, changed.myVote, changed.options[1].votes]).toEqual([1, four.id, 1]);
    expect((await as('cynthia', 'PUT', url, { optionId: four.id })).json().totalVotes).toBe(2);
    // Others see the counts, and only their own pick.
    const seen = (await as('david', 'GET', `/api/posts/${asked.json().id}`)).json().poll;
    expect([seen.totalVotes, seen.myVote, seen.options[1].votes]).toEqual([2, null, 2]);
    expect((await as('brian', 'DELETE', url)).json()).toMatchObject({ totalVotes: 1, myVote: null });

    // Not an answer of this poll; not a poll at all.
    expect((await as('brian', 'PUT', url, { optionId: ch.id })).statusCode).toBe(400);
    const plain = (await as('amina', 'POST', '/api/posts', { body: 'Just text', groupId: ch.id })).json();
    expect(plain.poll).toBeNull();
    expect((await as('brian', 'PUT', `/api/posts/${plain.id}/vote`, { optionId: two.id })).statusCode).toBe(404);

    // The question stays as people answered it.
    expect((await as('amina', 'PATCH', `/api/posts/${asked.json().id}`, { body: 'Changed?' })).json().error).toBe('poll_has_votes');
  });

  it('polls: 2 to 4 different answers, a question, and only in channels', async () => {
    const ch = (await make('amina')).json();
    const ask = (who: string, extra: object) => as(who, 'POST', '/api/posts', { body: 'Q?', groupId: ch.id, ...extra });
    expect((await ask('amina', { poll: { options: ['Yes'] } })).statusCode).toBe(400);
    expect((await ask('amina', { poll: { options: ['A', 'B', 'C', 'D', 'E'] } })).statusCode).toBe(400);
    expect((await ask('amina', { poll: { options: ['Yes', 'yes'] } })).statusCode).toBe(400);
    expect((await ask('amina', { body: '', poll: { options: ['Yes', 'No'] } })).statusCode).toBe(400);
    expect((await as('brian', 'POST', '/api/posts', { body: 'Q?', groupId: G('football'), poll: { options: ['Yes', 'No'] } })).statusCode).toBe(400);
    expect((await as('brian', 'POST', '/api/posts', { body: 'Q?', poll: { options: ['Yes', 'No'] } })).statusCode).toBe(400);
  });

  it('the owner cannot leave their channel', async () => {
    const ch = (await make('amina')).json();
    expect((await as('amina', 'DELETE', `/api/groups/${ch.id}/membership`)).statusCode).toBe(403);
  });
});
