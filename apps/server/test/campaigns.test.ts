import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { buildApp } from '../src/index.js';

const temporaryDirectories: string[] = [];
afterEach(() => { for (const directory of temporaryDirectories.splice(0)) rmSync(directory, { recursive: true, force: true }); });

describe('campanhas e acesso', () => {
  it('limita campanhas ativas e conclui o fluxo de aprovação, sessão e revogação', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'mesa-viva-'));
    temporaryDirectories.push(directory);
    const app = await buildApp({ databasePath: join(directory, 'test.sqlite'), serveStatic: false });

    const setup = await app.inject({ method: 'POST', url: '/api/admin/setup', payload: { password: 'uma-senha-segura' } });
    expect(setup.statusCode).toBe(200);
    const adminCookie = setup.headers['set-cookie']!.split(';')[0]!;

    const first = await app.inject({ method: 'POST', url: '/api/campaigns', headers: { cookie: adminCookie }, payload: { name: 'Vale Nebuloso' } });
    const second = await app.inject({ method: 'POST', url: '/api/campaigns', headers: { cookie: adminCookie }, payload: { name: 'Mar de Cinzas' } });
    const third = await app.inject({ method: 'POST', url: '/api/campaigns', headers: { cookie: adminCookie }, payload: { name: 'Terceira campanha' } });
    expect(first.statusCode).toBe(200);
    expect(second.statusCode).toBe(200);
    expect(third.statusCode).toBe(409);

    const campaign = first.json().campaign as { id: string; inviteCode: string };
    await app.inject({ method: 'POST', url: `/api/campaigns/${campaign.id}/room`, headers: { cookie: adminCookie }, payload: { open: true } });
    const joinResponse = await app.inject({ method: 'POST', url: `/api/join/${campaign.inviteCode}`, payload: { displayName: 'Lia' } });
    expect(joinResponse.statusCode).toBe(200);
    const joinRequest = joinResponse.json() as { id: string; claimCode: string };

    const pending = await app.inject({ method: 'POST', url: `/api/join-requests/${joinRequest.id}/claim`, payload: { claimCode: joinRequest.claimCode } });
    expect(pending.json().status).toBe('pending');
    const approval = await app.inject({ method: 'POST', url: `/api/join-requests/${joinRequest.id}/approve`, headers: { cookie: adminCookie }, payload: {} });
    expect(approval.statusCode).toBe(200);

    const claim = await app.inject({ method: 'POST', url: `/api/join-requests/${joinRequest.id}/claim`, payload: { claimCode: joinRequest.claimCode } });
    expect(claim.json().status).toBe('approved');
    const playerCookie = claim.headers['set-cookie']!.split(';')[0]!;
    const session = await app.inject({ method: 'GET', url: '/api/session', headers: { cookie: playerCookie } });
    expect(session.json().session.displayName).toBe('Lia');

    await app.inject({ method: 'POST', url: `/api/participants/${approval.json().participantId}/revoke`, headers: { cookie: adminCookie } });
    const revoked = await app.inject({ method: 'GET', url: '/api/session', headers: { cookie: playerCookie } });
    expect(revoked.json().session).toBeNull();
    await app.close();
  });
});
