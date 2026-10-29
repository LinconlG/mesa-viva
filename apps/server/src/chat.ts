import { randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ChatMessage, ChatHistory } from '@mesa-viva/protocol';
import type { Database } from './database.js';
import type { RealtimeHub } from './realtime.js';
import { recoverSession } from './campaigns.js';
import { parseCookies, validAdminToken } from './session.js';

type ChatSession = { id: string; messages: ChatMessage[]; commands: Map<string, { payload: string; message: ChatMessage }> };

export function registerChatRoutes(app: FastifyInstance, db: Database, secret: string, hub: RealtimeHub) {
  // Intentionally never written to SQLite, logs, browser storage or campaign backups.
  const sessions = new Map<string, ChatSession>();
  function clear(campaignId: string) { sessions.delete(campaignId); hub.chatCleared(campaignId); }
  function authorize(request: FastifyRequest) {
    const campaignId = (request.params as { id: string }).id;
    const campaign = db.prepare('SELECT room_open roomOpen FROM campaigns WHERE id=? AND archived_at IS NULL').get(campaignId) as { roomOpen: number } | undefined;
    if (!campaign) throw new Error('campaign_not_found');
    const cookies = parseCookies(request.headers.cookie);
    const admin = validAdminToken(secret, cookies.mesa_admin);
    const session = admin ? null : recoverSession(db, cookies.mesa_session ?? '');
    if (!admin && (!session || session.campaignId !== campaignId)) throw new Error('session_required');
    if (!campaign.roomOpen) sessions.delete(campaignId);
    return { campaignId, admin, authorId: session?.participantId ?? null, authorName: session?.displayName ?? 'Mestre', roomOpen: Boolean(campaign.roomOpen) };
  }
  function currentSession(campaignId: string) {
    let session = sessions.get(campaignId);
    if (!session) { session = { id: randomUUID(), messages: [], commands: new Map() }; sessions.set(campaignId, session); }
    return session;
  }
  const statuses: Record<string, number> = { campaign_not_found: 404, session_required: 403, room_closed: 409, invalid_chat_request: 400, chat_recipient_invalid: 400, chat_cursor_invalid: 400, chat_rate_limit: 429, chat_command_conflict: 409, chat_session_changed: 409, chat_session_limit: 409 };
  function failure(error: unknown) {
    const code = error instanceof Error ? error.message : 'unknown_error';
    return { status: statuses[code] ?? 500, error: statuses[code] ? code : 'unknown_error' };
  }
  app.get('/api/campaigns/:id/chat', async (request, reply) => {
    reply.header('cache-control', 'no-store');
    try {
      const actor = authorize(request);
      if (!actor.roomOpen) return { sessionId: null, messages: [], hasMore: false, nextBefore: null } satisfies ChatHistory;
      const session = currentSession(actor.campaignId);
      const allowed = session.messages.filter(message => actor.admin || message.visibility === 'public' || message.recipientId === actor.authorId);
      const before = (request.query as { before?: unknown }).before;
      const end = before === undefined ? allowed.length : allowed.findIndex(message => message.id === before);
      if (end < 0) throw new Error('chat_cursor_invalid');
      const start = Math.max(0, end - 50); const messages = allowed.slice(start, end);
      return { sessionId: session.id, messages, hasMore: start > 0, nextBefore: messages[0]?.id ?? null } satisfies ChatHistory;
    } catch (error) { const result = failure(error); return reply.code(result.status).send({ error: result.error }); }
  });
  app.post('/api/campaigns/:id/chat', async (request, reply) => {
    reply.header('cache-control', 'no-store');
    try {
      const actor = authorize(request);
      if (!actor.roomOpen) throw new Error('room_closed');
      const body = request.body as { commandId?: unknown; sessionId?: unknown; text?: unknown; visibility?: unknown; recipientId?: unknown } | null;
      if (!body || typeof body.commandId !== 'string' || !/^[\w-]{16,80}$/.test(body.commandId) || typeof body.text !== 'string' || body.text.length > 4000 || !body.text.trim() || !['public', 'private'].includes(String(body.visibility))) throw new Error('invalid_chat_request');
      const session = currentSession(actor.campaignId);
      if (body.sessionId !== session.id) throw new Error('chat_session_changed');
      const text = body.text.trim(); const visibility = body.visibility as ChatMessage['visibility'];
      const recipientId = visibility === 'private' ? actor.admin ? body.recipientId : actor.authorId : null;
      if (visibility === 'private' && (typeof recipientId !== 'string' || !recipientId || recipientId.length > 80)) throw new Error('chat_recipient_invalid');
      if (!actor.admin && body.recipientId != null && body.recipientId !== actor.authorId) throw new Error('chat_recipient_invalid');
      const key = `${actor.authorId ?? 'admin'}:${body.commandId}`;
      const payload = JSON.stringify({ text, visibility, recipientId });
      const previous = session.commands.get(key);
      if (previous) {
        if (previous.payload !== payload) throw new Error('chat_command_conflict');
        return { message: previous.message };
      }
      const recipient = recipientId ? db.prepare('SELECT display_name name FROM participants WHERE id=? AND campaign_id=? AND access_revoked_at IS NULL').get(recipientId as string, actor.campaignId) as { name: string } | undefined : undefined;
      if (recipientId && !recipient) throw new Error('chat_recipient_invalid');
      const since = new Date(Date.now() - 10000).toISOString();
      if (session.messages.filter(message => message.authorId === actor.authorId && message.createdAt > since).length >= 10) throw new Error('chat_rate_limit');
      if (session.messages.length >= 5000) throw new Error('chat_session_limit');
      const message: ChatMessage = { id: randomUUID(), campaignId: actor.campaignId, sessionId: session.id, authorId: actor.authorId, authorName: actor.authorName, recipientId: recipientId as string | null, recipientName: recipient?.name ?? null, visibility, text, createdAt: new Date().toISOString() };
      session.messages.push(message); session.commands.set(key, { payload, message }); hub.chatSent(message);
      return { message };
    } catch (error) { const result = failure(error); return reply.code(result.status).send({ error: result.error }); }
  });
  app.addHook('onClose', async () => { sessions.clear(); });
  return { clear };
}
