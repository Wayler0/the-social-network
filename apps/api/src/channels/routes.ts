import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Config } from '../config.js';
import { inTransaction, type Db } from '../db.js';
import { fail, parse, useContractErrors } from '../http.js';
import { likePattern } from '../search/routes.js';
import { requireCompleteProfile } from '../me/routes.js';
import { GROUP_SELECT, groupBody, loadGroup, type GroupRow } from '../groups/routes.js';
import { visibleGroup, type ViewerSql } from '../visibility.js';

/** In every query here, $1 is the viewer's id and $2 their campus. */
const V: ViewerSql = { id: '$1', campusId: '$2' };
const LIST_MAX = 100;

/**
 * Channels (PK's list, 19 Dec 2026; first part agreed 21 Dec). A channel is a member's own
 * broadcast page: a group of kind 'channel', always public, where only the owner posts and people
 * follow instead of joining. Posts, comments, reactions, reports and follows reuse groups and posts.
 *   GET  /api/channels?q   → { mine: Group | null, items: Group[] }   your channel, then the others, most followed first;
 *                           with q (2–80 characters), only channels whose name or about line matches
 *   POST /api/channels   { name, description? } → 201 Group          one channel per member
 */
export async function channelRoutes(app: FastifyInstance, { db }: { config: Config; db: Db }) {
  useContractErrors(app);

  app.get('/api/channels', async (req, reply) => {
    const query = parse(z.object({
      q: z.string().transform((s) => s.trim().replace(/\s+/g, ' ')).pipe(z.string().min(2, 'type at least 2 characters').max(80)).optional(),
    }).strict(), req.query, reply);
    if (!query) return;
    const { userId, campusId } = req.auth!;
    const match = query.q ? `and (g.name ilike $3 escape '\\' or g.description ilike $3 escape '\\')` : '';
    const { rows } = await db.query<GroupRow>(
      `select * from (${GROUP_SELECT} where g.kind = 'channel' and ${visibleGroup('g', V)} ${match}) c
        order by (c.my_role = 'admin') desc, c.follower_count desc, c.created_at desc
        limit ${LIST_MAX}`,
      query.q ? [userId, campusId, likePattern(query.q)] : [userId, campusId],
    );
    const mine = rows.find((r) => r.my_role === 'admin') ?? null;
    return { mine: mine ? groupBody(mine) : null, items: rows.filter((r) => r !== mine).map(groupBody) };
  });

  app.post('/api/channels', async (req, reply) => {
    const body = parse(z.object({
      name: z.string().transform((s) => s.replace(/\s+/g, ' ').trim()).pipe(z.string().min(1, 'cannot be empty').max(60)),
      description: z.string().trim().max(300).optional(),
    }).strict(), req.body, reply);
    if (!body) return;
    if (!(await requireCompleteProfile(db, req, reply))) return;
    const viewer = req.auth!;
    const id = await inTransaction(db, async (tx) => {
      // One channel per member: the unique index settles two requests that arrive together.
      const { rows } = await tx.query<{ id: string }>(
        `insert into groups (campus_id, name, description, visibility, student_only, kind, posting, created_by)
         values ($1, $2, $3, 'public', false, 'channel', 'admins_only', $4)
         on conflict (created_by) where kind = 'channel' do nothing
         returning id`,
        [viewer.campusId, body.name, body.description || null, viewer.userId],
      );
      if (!rows[0]) return null;
      await tx.query(`insert into group_members (group_id, user_id, role, status) values ($1, $2, 'admin', 'active')`, [rows[0].id, viewer.userId]);
      return rows[0].id;
    });
    if (!id) return fail(reply, 409, 'already_has_channel', 'You already have a channel.');
    return reply.code(201).send(groupBody((await loadGroup(db, viewer, id))!));
  });
}
