import { recoverSession } from './campaigns.js';
import { parseCookies, validAdminToken } from './session.js';
const entry = (row) => ({ id: row.id, campaignId: row.campaign_id, kind: row.kind, title: row.title, sessionLabel: row.session_label, text: row.text, visibility: row.visibility, archived: Boolean(row.archived), revision: row.revision, createdAt: row.created_at, updatedAt: row.updated_at });
export function registerNotebookRoutes(app, db, secret, hub) {
    function authorize(request) {
        const campaignId = request.params.id;
        if (!db.prepare('SELECT id FROM campaigns WHERE id=? AND archived_at IS NULL').get(campaignId))
            throw new Error('campaign_not_found');
        const cookies = parseCookies(request.headers.cookie);
        const admin = validAdminToken(secret, cookies.mesa_admin);
        const session = admin ? null : recoverSession(db, cookies.mesa_session ?? '');
        if (!admin && (!session || session.campaignId !== campaignId))
            throw new Error('session_required');
        return { campaignId, admin, key: admin ? 'admin' : session.participantId };
    }
    function read(actor, id) {
        const row = db.prepare(`SELECT * FROM notebook_entries WHERE id=? AND campaign_id=? AND ((kind='note' AND owner_key=?) OR (kind='journal' AND (?=1 OR (visibility='public' AND archived=0))))`).get(id, actor.campaignId, actor.key, actor.admin ? 1 : 0);
        if (!row)
            throw new Error('notebook_not_found');
        return row;
    }
    const status = { campaign_not_found: 404, session_required: 403, notebook_not_found: 404, notebook_readonly: 403, invalid_notebook_entry: 400, notebook_conflict: 409, notebook_limit: 409 };
    const fail = (error) => { const code = error.message; return { status: status[code] ?? 500, error: status[code] ? code : 'unknown_error' }; };
    function notify(actor, row, previous) {
        const audience = row.kind === 'note' ? row.owner_key : (row.visibility === 'public' || previous?.visibility === 'public') ? 'public' : 'admin';
        hub.notebookChanged(actor.campaignId, audience);
    }
    app.get('/api/campaigns/:id/notebook', async (request, reply) => {
        reply.header('cache-control', 'no-store');
        try {
            const actor = authorize(request);
            const rows = db.prepare(`SELECT * FROM notebook_entries WHERE campaign_id=? AND ((kind='note' AND owner_key=?) OR (kind='journal' AND (?=1 OR (visibility='public' AND archived=0)))) ORDER BY updated_at DESC,id`).all(actor.campaignId, actor.key, actor.admin ? 1 : 0);
            return { entries: rows.map(entry) };
        }
        catch (error) {
            const result = fail(error);
            return reply.code(result.status).send({ error: result.error });
        }
    });
    app.post('/api/campaigns/:id/notebook', async (request, reply) => {
        reply.header('cache-control', 'no-store');
        try {
            const actor = authorize(request);
            const body = request.body;
            if (!body || typeof body.id !== 'string' || !/^[\w-]{16,80}$/.test(body.id) || !['journal', 'note'].includes(String(body.kind)))
                throw new Error('invalid_notebook_entry');
            if (body.kind === 'journal' && !actor.admin)
                throw new Error('notebook_readonly');
            const previous = db.prepare('SELECT * FROM notebook_entries WHERE id=?').get(body.id);
            if (previous) {
                if (previous.campaign_id !== actor.campaignId || previous.owner_key !== actor.key || previous.kind !== body.kind)
                    throw new Error('notebook_conflict');
                return { entry: entry(previous) };
            }
            const count = db.prepare('SELECT COUNT(*) count FROM notebook_entries WHERE campaign_id=? AND owner_key=?').get(actor.campaignId, actor.key);
            if (count.count >= 500)
                throw new Error('notebook_limit');
            const stamp = new Date().toISOString();
            db.prepare(`INSERT INTO notebook_entries(id,campaign_id,owner_key,kind,title,visibility,created_at,updated_at) VALUES (?,?,?,?,?,'private',?,?)`).run(body.id, actor.campaignId, actor.key, body.kind, body.kind === 'journal' ? 'Nova entrada' : 'Nova nota', stamp, stamp);
            const row = read(actor, body.id);
            notify(actor, row);
            return { entry: entry(row) };
        }
        catch (error) {
            const result = fail(error);
            return reply.code(result.status).send({ error: result.error });
        }
    });
    app.patch('/api/campaigns/:id/notebook/:entryId', async (request, reply) => {
        reply.header('cache-control', 'no-store');
        try {
            const actor = authorize(request);
            const id = request.params.entryId;
            const previous = read(actor, id);
            if (previous.kind === 'journal' && !actor.admin)
                throw new Error('notebook_readonly');
            const body = request.body;
            if (!body || typeof body.title !== 'string' || !body.title.trim() || body.title.length > 100 || typeof body.text !== 'string' || body.text.length > 50000 || typeof body.sessionLabel !== 'string' || body.sessionLabel.length > 80 || !Number.isInteger(body.revision) || typeof body.archived !== 'boolean' || !['private', 'public'].includes(String(body.visibility)) || (previous.kind === 'note' && body.visibility !== 'private'))
                throw new Error('invalid_notebook_entry');
            const result = db.prepare(`UPDATE notebook_entries SET title=?,text=?,session_label=?,visibility=?,archived=?,revision=revision+1,updated_at=? WHERE id=? AND revision=?`).run(body.title.trim(), body.text, body.sessionLabel.trim(), body.visibility, body.archived ? 1 : 0, new Date().toISOString(), id, body.revision);
            if (!result.changes) {
                // An identical retry is harmless; a genuinely newer edit must not be overwritten.
                const row = read(actor, id);
                if (row.revision === body.revision + 1 && row.title === body.title.trim() && row.text === body.text && row.session_label === body.sessionLabel.trim() && row.visibility === body.visibility && Boolean(row.archived) === body.archived)
                    return { entry: entry(row) };
                throw new Error('notebook_conflict');
            }
            const row = read(actor, id);
            notify(actor, row, previous);
            return { entry: entry(row) };
        }
        catch (error) {
            const result = fail(error);
            return reply.code(result.status).send({ error: result.error });
        }
    });
}
