import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import type { AddressInfo } from 'node:net';
import { io, type Socket } from 'socket.io-client';
import type { AccessSnapshot, ClientToServerEvents, ServerToClientEvents } from '@mesa-viva/protocol';
import { buildApp } from '../src/index.js';

const temporaryDirectories: string[] = [];
afterEach(() => { for (const directory of temporaryDirectories.splice(0)) rmSync(directory, { recursive: true, force: true }); });

type Campaign = { id: string; inviteCode: string };

async function setupApp() {
  const directory = mkdtempSync(join(tmpdir(), 'mesa-viva-'));
  temporaryDirectories.push(directory);
  const app = await buildApp({ databasePath: join(directory, 'test.sqlite'), serveStatic: false });
  const setup = await app.inject({ method: 'POST', url: '/api/admin/setup', payload: { password: 'uma-senha-segura' } });
  const adminCookie = setup.headers['set-cookie']!.split(';')[0]!;
  const created = await app.inject({ method: 'POST', url: '/api/campaigns', headers: { cookie: adminCookie }, payload: { name: 'Vale Nebuloso' } });
  const campaign = created.json().campaign as Campaign;
  await app.inject({ method: 'POST', url: `/api/campaigns/${campaign.id}/room`, headers: { cookie: adminCookie }, payload: { open: true } });
  return { app, adminCookie, campaign };
}

function waitFor<T>(socket: Socket<ServerToClientEvents, ClientToServerEvents>, event: keyof ServerToClientEvents, predicate: (payload: T) => boolean = () => true): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timeout aguardando ${String(event)}`)), 5000);
    const handler = (payload: T) => {
      if (!predicate(payload)) return;
      clearTimeout(timer);
      (socket as unknown as { off: (name: string, callback: (payload: T) => void) => void }).off(event, handler);
      resolve(payload);
    };
    (socket as unknown as { on: (name: string, callback: (payload: T) => void) => void }).on(event, handler);
  });
}

describe('personagens e tempo real', () => {
  it('associa personagens na aprovação, permite desvincular e rejeita solicitações', async () => {
    const { app, adminCookie, campaign } = await setupApp();
    const characterResponse = await app.inject({ method: 'POST', url: `/api/campaigns/${campaign.id}/characters`, headers: { cookie: adminCookie }, payload: { name: 'Lysander' } });
    expect(characterResponse.statusCode).toBe(200);
    const character = characterResponse.json().character as { id: string; participantId: string | null };
    expect(character.participantId).toBeNull();

    const joinResponse = await app.inject({ method: 'POST', url: `/api/join/${campaign.inviteCode}`, payload: { displayName: 'Lia' } });
    const joinRequest = joinResponse.json() as { id: string; claimCode: string };
    const approval = await app.inject({
      method: 'POST', url: `/api/join-requests/${joinRequest.id}/approve`, headers: { cookie: adminCookie }, payload: { characterId: character.id }
    });
    expect(approval.statusCode).toBe(200);
    expect(approval.json().characterId).toBe(character.id);

    const claim = await app.inject({ method: 'POST', url: `/api/join-requests/${joinRequest.id}/claim`, payload: { claimCode: joinRequest.claimCode } });
    const playerCookie = claim.headers['set-cookie']!.split(';')[0]!;
    const session = await app.inject({ method: 'GET', url: '/api/session', headers: { cookie: playerCookie } });
    expect(session.json().session.characters).toEqual([expect.objectContaining({ name: 'Lysander', participantId: approval.json().participantId })]);

    const unassign = await app.inject({ method: 'POST', url: `/api/characters/${character.id}/assign`, headers: { cookie: adminCookie }, payload: { participantId: null } });
    expect(unassign.json().character.participantId).toBeNull();
    const detached = await app.inject({ method: 'GET', url: '/api/session', headers: { cookie: playerCookie } });
    expect(detached.json().session.characters).toEqual([]);

    const secondJoin = await app.inject({ method: 'POST', url: `/api/join/${campaign.inviteCode}`, payload: { displayName: 'Davi' } });
    const secondRequest = secondJoin.json() as { id: string; claimCode: string };
    const rejected = await app.inject({ method: 'POST', url: `/api/join-requests/${secondRequest.id}/reject`, headers: { cookie: adminCookie } });
    expect(rejected.statusCode).toBe(200);
    const rejectedClaim = await app.inject({ method: 'POST', url: `/api/join-requests/${secondRequest.id}/claim`, payload: { claimCode: secondRequest.claimCode } });
    expect(rejectedClaim.statusCode).toBe(409);

    const access = await app.inject({ method: 'GET', url: `/api/campaigns/${campaign.id}/access`, headers: { cookie: adminCookie } });
    expect(access.json().characters).toHaveLength(1);
    expect(access.json().requests).toHaveLength(0);
    await app.close();
  });

  it('limita a campanha a seis participantes ativos', async () => {
    const { app, adminCookie, campaign } = await setupApp();
    for (let index = 1; index <= 6; index++) {
      const join = await app.inject({ method: 'POST', url: `/api/join/${campaign.inviteCode}`, payload: { displayName: `Jogador ${index}` } });
      const request = join.json() as { id: string };
      const approval = await app.inject({ method: 'POST', url: `/api/join-requests/${request.id}/approve`, headers: { cookie: adminCookie }, payload: {} });
      expect(approval.statusCode).toBe(200);
    }
    const extraJoin = await app.inject({ method: 'POST', url: `/api/join/${campaign.inviteCode}`, payload: { displayName: 'Sétimo jogador' } });
    const extraRequest = extraJoin.json() as { id: string };
    const extraApproval = await app.inject({ method: 'POST', url: `/api/join-requests/${extraRequest.id}/approve`, headers: { cookie: adminCookie }, payload: {} });
    expect(extraApproval.statusCode).toBe(409);
    expect(extraApproval.json().error).toBe('participant_limit');
    await app.close();
  });

  it('propaga solicitações, presença e revogação por Socket.IO', async () => {
    const { app, adminCookie, campaign } = await setupApp();
    await app.listen({ port: 0, host: '127.0.0.1' });
    const { port } = app.server.address() as AddressInfo;
    const url = `http://127.0.0.1:${port}`;

    const joinResponse = await app.inject({ method: 'POST', url: `/api/join/${campaign.inviteCode}`, payload: { displayName: 'Lia' } });
    const joinRequest = joinResponse.json() as { id: string; claimCode: string };
    const approval = await app.inject({ method: 'POST', url: `/api/join-requests/${joinRequest.id}/approve`, headers: { cookie: adminCookie }, payload: { characterName: 'Nimue' } });
    const participantId = approval.json().participantId as string;
    const claim = await app.inject({ method: 'POST', url: `/api/join-requests/${joinRequest.id}/claim`, payload: { claimCode: joinRequest.claimCode } });
    const playerCookie = claim.headers['set-cookie']!.split(';')[0]!;

    const adminSocket = io(url, { autoConnect: false, transports: ['websocket'], extraHeaders: { cookie: adminCookie }, reconnection: false });
    const adminReady = waitFor<{ role: string }>(adminSocket, 'session:ready');
    adminSocket.connect();
    expect((await adminReady).role).toBe('admin');
    const watched = waitFor<AccessSnapshot>(adminSocket, 'campaign:access', snapshot => snapshot.campaignId === campaign.id);
    adminSocket.emit('admin:watch', campaign.id);
    const snapshot = await watched;
    expect(snapshot.participants).toHaveLength(1);
    expect(snapshot.characters[0]).toEqual(expect.objectContaining({ name: 'Nimue', participantId }));

    const playerSocket = io(url, { autoConnect: false, transports: ['websocket'], extraHeaders: { cookie: playerCookie }, reconnection: false });
    const presence = waitFor<{ campaignId: string; onlineParticipantIds: string[] }>(adminSocket, 'campaign:presence', payload => payload.campaignId === campaign.id && payload.onlineParticipantIds.includes(participantId));
    const presenceAccess = waitFor<AccessSnapshot>(adminSocket, 'campaign:access', payload => payload.campaignId === campaign.id && payload.onlineParticipantIds.includes(participantId));
    const playerReady = waitFor<{ role: string }>(playerSocket, 'session:ready');
    playerSocket.connect();
    expect((await playerReady).role).toBe('participant');
    await presence;
    await presenceAccess;

    const requestEvent = waitFor<AccessSnapshot>(adminSocket, 'campaign:access', payload => payload.campaignId === campaign.id && payload.requests.some(request => request.displayName === 'Marina'));
    await app.inject({ method: 'POST', url: `/api/join/${campaign.inviteCode}`, payload: { displayName: 'Marina' } });
    expect((await requestEvent).requests[0]?.displayName).toBe('Marina');

    const disconnected = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Timeout aguardando revogação')), 5000);
      playerSocket.on('disconnect', () => { clearTimeout(timer); resolve(); });
    });
    await app.inject({ method: 'POST', url: `/api/participants/${participantId}/revoke`, headers: { cookie: adminCookie } });
    await disconnected;

    adminSocket.disconnect();
    await app.close();
  });
});
