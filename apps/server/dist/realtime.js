import { Server } from 'socket.io';
import { listCampaigns, listCharacters, listJoinRequests, listParticipants, recoverSession } from './campaigns.js';
import { parseCookies, validAdminToken } from './session.js';
export function attachRealtime(options) {
    const { db, adminSecret } = options;
    const io = new Server(options.server, { serveClient: false });
    const presence = new Map();
    let closed = false;
    function onlineParticipantIds(campaignId) {
        return [...(presence.get(campaignId)?.keys() ?? [])];
    }
    function snapshot(campaignId) {
        return {
            campaignId,
            requests: listJoinRequests(db, campaignId),
            participants: listParticipants(db, campaignId),
            characters: listCharacters(db, campaignId),
            onlineParticipantIds: onlineParticipantIds(campaignId)
        };
    }
    function emitPresence(campaignId) {
        if (closed)
            return;
        io.to(`campaign:${campaignId}`).emit('campaign:presence', { campaignId, onlineParticipantIds: onlineParticipantIds(campaignId) });
    }
    function accessChanged(campaignId) {
        if (closed)
            return;
        io.to(`admin:campaign:${campaignId}`).emit('campaign:access', snapshot(campaignId));
        campaignsChanged();
    }
    function campaignsChanged() {
        if (closed)
            return;
        io.to('admins').emit('campaigns:updated', listCampaigns(db));
    }
    function presenceChanged(campaignId) {
        if (closed)
            return;
        emitPresence(campaignId);
        io.to(`admin:campaign:${campaignId}`).emit('campaign:access', snapshot(campaignId));
        campaignsChanged();
    }
    io.on('connection', socket => {
        const cookies = parseCookies(socket.handshake.headers.cookie);
        const isAdmin = validAdminToken(adminSecret, cookies.mesa_admin);
        if (isAdmin) {
            socket.data = { role: 'admin' };
            void socket.join('admins');
            socket.emit('session:ready', { role: 'admin' });
            socket.emit('campaigns:updated', listCampaigns(db));
        }
        else {
            const session = recoverSession(db, cookies.mesa_session ?? '');
            if (!session) {
                socket.disconnect(true);
                return;
            }
            socket.data = { role: 'participant', participantId: session.participantId, campaignId: session.campaignId };
            void socket.join(`campaign:${session.campaignId}`);
            void socket.join(`participant:${session.participantId}`);
            const users = presence.get(session.campaignId) ?? new Map();
            users.set(session.participantId, (users.get(session.participantId) ?? 0) + 1);
            presence.set(session.campaignId, users);
            socket.emit('session:ready', { role: 'participant', participantId: session.participantId, campaignId: session.campaignId, displayName: session.displayName });
            presenceChanged(session.campaignId);
        }
        socket.on('ping', (sentAt, acknowledge) => {
            if (typeof sentAt === 'number' && typeof acknowledge === 'function')
                acknowledge(Date.now());
        });
        socket.on('admin:watch', (campaignId, acknowledge) => {
            if (socket.data.role !== 'admin') {
                acknowledge?.({ ok: false, error: 'admin_required' });
                return;
            }
            const campaign = listCampaigns(db).find(item => item.id === campaignId);
            if (!campaign) {
                acknowledge?.({ ok: false, error: 'campaign_not_found' });
                return;
            }
            for (const room of [...socket.rooms]) {
                if (room.startsWith('admin:campaign:'))
                    void socket.leave(room);
                if (room.startsWith('campaign:'))
                    void socket.leave(room);
            }
            void socket.join(`admin:campaign:${campaignId}`);
            void socket.join(`campaign:${campaignId}`);
            socket.emit('campaign:access', snapshot(campaignId));
            acknowledge?.({ ok: true });
        });
        socket.on('admin:unwatch', () => {
            if (socket.data.role !== 'admin')
                return;
            for (const room of [...socket.rooms]) {
                if (room.startsWith('admin:campaign:'))
                    void socket.leave(room);
                if (room.startsWith('campaign:'))
                    void socket.leave(room);
            }
        });
        socket.on('disconnect', () => {
            if (socket.data.role !== 'participant')
                return;
            const users = presence.get(socket.data.campaignId);
            if (!users)
                return;
            const count = (users.get(socket.data.participantId) ?? 1) - 1;
            if (count > 0)
                users.set(socket.data.participantId, count);
            else
                users.delete(socket.data.participantId);
            if (users.size === 0)
                presence.delete(socket.data.campaignId);
            presenceChanged(socket.data.campaignId);
        });
    });
    return {
        accessChanged,
        campaignsChanged,
        disconnectCampaign(campaignId) {
            const participantIds = [...(presence.get(campaignId)?.keys() ?? [])];
            presence.delete(campaignId);
            for (const participantId of participantIds)
                io.in(`participant:${participantId}`).disconnectSockets(true);
            emitPresence(campaignId);
        },
        disconnectParticipant(participantId) {
            for (const [campaignId, users] of presence) {
                if (users.delete(participantId))
                    presenceChanged(campaignId);
            }
            io.in(`participant:${participantId}`).disconnectSockets(true);
        },
        onlineParticipantIds,
        close() { closed = true; io.close(); }
    };
}
