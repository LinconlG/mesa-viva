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

  it('edita, arquiva, restaura e exporta uma campanha sem expor segredos', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'mesa-viva-lifecycle-'));
    temporaryDirectories.push(directory);
    const databasePath = join(directory, 'test.sqlite');
    const app = await buildApp({ databasePath, serveStatic: false });
    const setup = await app.inject({ method: 'POST', url: '/api/admin/setup', payload: { password: 'uma-senha-segura' } });
    const adminCookie = setup.headers['set-cookie']!.split(';')[0]!;

    const first = await app.inject({ method: 'POST', url: '/api/campaigns', headers: { cookie: adminCookie }, payload: { name: 'Vale Nebuloso' } });
    const second = await app.inject({ method: 'POST', url: '/api/campaigns', headers: { cookie: adminCookie }, payload: { name: 'Mar de Cinzas' } });
    const firstCampaign = first.json().campaign as { id: string; inviteCode: string };
    const secondCampaign = second.json().campaign as { id: string };

    const renamed = await app.inject({ method: 'PATCH', url: `/api/campaigns/${firstCampaign.id}`, headers: { cookie: adminCookie }, payload: { name: 'Vale Restaurado', summary: 'Resumo atualizado' } });
    expect(renamed.json().campaign).toEqual(expect.objectContaining({ name: 'Vale Restaurado', summary: 'Resumo atualizado' }));
    await app.inject({ method: 'POST', url: `/api/campaigns/${firstCampaign.id}/room`, headers: { cookie: adminCookie }, payload: { open: true } });
    const joinResponse = await app.inject({ method: 'POST', url: `/api/join/${firstCampaign.inviteCode}`, payload: { displayName: 'Lia' } });
    expect(joinResponse.statusCode).toBe(200);
    const joinRequest = joinResponse.json() as { id: string; claimCode: string };
    await app.inject({ method: 'POST', url: `/api/join-requests/${joinRequest.id}/approve`, headers: { cookie: adminCookie }, payload: {} });
    const claim = await app.inject({ method: 'POST', url: `/api/join-requests/${joinRequest.id}/claim`, payload: { claimCode: joinRequest.claimCode } });
    const playerCookie = claim.headers['set-cookie']!.split(';')[0]!;

    const exported = await app.inject({ method: 'GET', url: `/api/campaigns/${firstCampaign.id}/export`, headers: { cookie: adminCookie } });
    expect(exported.statusCode).toBe(200);
    expect(exported.headers['content-disposition']).toContain('vale-restaurado.mesa-viva.json');
    expect(exported.json()).toEqual(expect.objectContaining({ format: 'mesa-viva-campaign', version: 1, campaign: expect.objectContaining({ name: 'Vale Restaurado' }) }));
    expect(exported.json().joinRequests).toHaveLength(1);
    expect(exported.body).not.toContain('claim_hash');
    expect(exported.body).not.toContain('claimCode');
    expect(exported.body).not.toContain('token');

    const archived = await app.inject({ method: 'POST', url: `/api/campaigns/${firstCampaign.id}/archive`, headers: { cookie: adminCookie } });
    expect(archived.json().campaign.archivedAt).toBeTruthy();
    expect(archived.json().campaign.roomOpen).toBe(false);
    const archivedSession = await app.inject({ method: 'GET', url: '/api/session', headers: { cookie: playerCookie } });
    expect(archivedSession.json().session).toBeNull();
    const third = await app.inject({ method: 'POST', url: '/api/campaigns', headers: { cookie: adminCookie }, payload: { name: 'Terceira campanha' } });
    expect(third.statusCode).toBe(200);
    const blockedRestore = await app.inject({ method: 'POST', url: `/api/campaigns/${firstCampaign.id}/restore`, headers: { cookie: adminCookie } });
    expect(blockedRestore.statusCode).toBe(409);
    await app.inject({ method: 'POST', url: `/api/campaigns/${secondCampaign.id}/archive`, headers: { cookie: adminCookie } });
    const restored = await app.inject({ method: 'POST', url: `/api/campaigns/${firstCampaign.id}/restore`, headers: { cookie: adminCookie } });
    expect(restored.statusCode).toBe(200);
    expect(restored.json().campaign.archivedAt).toBeNull();
    const restoredSession = await app.inject({ method: 'GET', url: '/api/session', headers: { cookie: playerCookie } });
    expect(restoredSession.json().session.displayName).toBe('Lia');

    await app.close();
    const restarted = await buildApp({ databasePath, serveStatic: false });
    const login = await restarted.inject({ method: 'POST', url: '/api/admin/login', payload: { password: 'uma-senha-segura' } });
    const restartedCookie = login.headers['set-cookie']!.split(';')[0]!;
    const persisted = await restarted.inject({ method: 'GET', url: '/api/campaigns', headers: { cookie: restartedCookie } });
    expect(persisted.json().campaigns).toEqual(expect.arrayContaining([expect.objectContaining({ id: firstCampaign.id, name: 'Vale Restaurado', archivedAt: null })]));
    await restarted.close();
  });
});
