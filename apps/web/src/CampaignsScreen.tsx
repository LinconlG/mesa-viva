import { useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import type {
  AccessSnapshot,
  CampaignSummary,
  CharacterSummary,
  ClientToServerEvents,
  JoinRequestSummary,
  ParticipantSummary,
  SceneSummary,
  ServerToClientEvents
} from '@mesa-viva/protocol';
import { api, ApiError, errorMessage } from './api';
import { CharacterSheetDialog } from './CharacterSheetDialog';
import { NpcTemplatesPanel } from './NpcTemplatesPanel';

type AdminSocket = Socket<ServerToClientEvents, ClientToServerEvents>;
type ApproveOptions = { participantId?: string | undefined; characterId?: string | undefined; characterName?: string | undefined };
type ConnectionStatus = 'live' | 'connecting' | 'offline' | 'demo';

const DEMO_KEY = 'mesa-viva-demo-v2';
const DEFAULT_SCENE_LAYERS = { background: { visible: true, locked: false }, objects: { visible: true, locked: false }, grid: { visible: true, locked: false }, tokens: { visible: true, locked: false }, effects: { visible: true, locked: false }, lighting: { visible: true, locked: false }, privateMarks: { visible: true, locked: false } };

function emptyAccess(campaignId = ''): AccessSnapshot {
  return { campaignId, requests: [], participants: [], characters: [], onlineParticipantIds: [] };
}

type DemoStore = { campaigns: CampaignSummary[]; access: Record<string, AccessSnapshot> };

function demoSeed(): DemoStore {
  const campaignId = 'vale-nebuloso';
  const createdAt = new Date().toISOString();
  return {
    campaigns: [{
      id: campaignId,
      name: 'O Vale Nebuloso',
      summary: 'Uma fronteira antiga desperta sob as ruínas de Khar-Mor.',
      inviteCode: 'vale-7K9P',
      roomOpen: true,
      archivedAt: null,
      participantCount: 2,
      pendingCount: 1
    }],
    access: {
      [campaignId]: {
        campaignId,
        requests: [{ id: 'r1', displayName: 'Marina', status: 'pending', createdAt }],
        participants: [
          { id: 'p1', displayName: 'Caio', createdAt },
          { id: 'p2', displayName: 'Bia', createdAt }
        ],
        characters: [
          { id: 'c1', campaignId, participantId: 'p1', name: 'Lysander', createdAt, updatedAt: createdAt },
          { id: 'c2', campaignId, participantId: 'p2', name: 'Nimue', createdAt, updatedAt: createdAt }
        ],
        onlineParticipantIds: ['p1']
      }
    }
  };
}

function loadDemo(): DemoStore {
  try {
    const raw = localStorage.getItem(DEMO_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as DemoStore;
      if (Array.isArray(parsed.campaigns) && parsed.access && typeof parsed.access === 'object') return parsed;
    }
  } catch { /* seed demo */ }
  return demoSeed();
}

function timeAgo(value: string) {
  const timestamp = new Date(value).getTime();
  if (Number.isNaN(timestamp)) return value;
  const minutes = Math.floor((Date.now() - timestamp) / 60000);
  if (minutes < 1) return 'agora';
  if (minutes < 60) return `há ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `há ${hours} h`;
  return new Date(value).toLocaleDateString('pt-BR');
}

function initials(value: string) {
  return value.trim().slice(0, 2).toUpperCase() || '?';
}

function downloadJson(value: unknown, filename: string) {
  const blob = new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

function CampaignSettingsDialog(props: {
  campaign: CampaignSummary;
  busy: boolean;
  canRestore: boolean;
  onClose: () => void;
  onSave: (input: { name: string; summary: string }) => void;
  onExport: () => void;
  onArchive: () => void;
  onRestore: () => void;
  onDelete: () => void;
}) {
  const [name, setName] = useState(props.campaign.name);
  const [summary, setSummary] = useState(props.campaign.summary);
  const valid = name.trim().length >= 3;

  return <div className="modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) props.onClose(); }}>
    <form className="modal campaign-settings-modal" onSubmit={event => { event.preventDefault(); if (valid) props.onSave({ name: name.trim(), summary: summary.trim() }); }}>
      <button type="button" className="modal-close" onClick={props.onClose}>×</button>
      <p className="eyebrow">Configurações</p>
      <h2>Gerenciar campanha</h2>
      <label>Nome da campanha<input autoFocus value={name} onChange={event => setName(event.target.value)} maxLength={80}/></label>
      <label>Resumo<textarea value={summary} onChange={event => setSummary(event.target.value)} maxLength={240}/></label>
      <button className="primary-button" disabled={props.busy || !valid}>{props.busy ? 'Salvando...' : 'Salvar alterações'} <span>→</span></button>
      <div className="campaign-settings-actions">
        <button type="button" disabled={props.busy} onClick={props.onExport}>↓ Exportar JSON</button>
        {props.campaign.archivedAt
          ? <button type="button" className="restore" disabled={props.busy || !props.canRestore} onClick={props.onRestore}>Restaurar campanha</button>
          : <button type="button" className="archive" disabled={props.busy} onClick={props.onArchive}>Arquivar campanha</button>}
      </div>
      <small className="settings-note">A exportação não inclui senhas, cookies nem tokens. Arquivar fecha a sala sem apagar personagens ou histórico.</small>
      <button type="button" className="campaign-delete-button" disabled={props.busy} onClick={props.onDelete}>Excluir campanha definitivamente</button>
    </form>
  </div>;
}

function DeleteCampaignDialog(props: {
  campaign: CampaignSummary;
  busy: boolean;
  error: string;
  onClose: () => void;
  onConfirm: (confirmationName: string) => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [confirmationName, setConfirmationName] = useState('');
  const valid = confirmationName === props.campaign.name;

  useEffect(() => {
    const dialog = dialogRef.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return <dialog ref={dialogRef} className="modal campaign-delete-modal" aria-labelledby="delete-campaign-title" aria-describedby="delete-campaign-description" aria-busy={props.busy} onCancel={event => { event.preventDefault(); if (!props.busy) props.onClose(); }} onClick={event => {
    if (props.busy || event.target !== event.currentTarget) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) props.onClose();
  }}>
    <form onSubmit={event => { event.preventDefault(); if (valid && !props.busy) props.onConfirm(confirmationName); }}>
      <button type="button" className="modal-close" aria-label="Cancelar exclusão" disabled={props.busy} onClick={props.onClose}>×</button>
      <p className="eyebrow">Exclusão definitiva</p>
      <h2 id="delete-campaign-title">Excluir campanha?</h2>
      <div id="delete-campaign-description" className="campaign-delete-description">
        <p>A campanha <strong>{props.campaign.name}</strong> e todos os seus dados serão removidos: personagens, participantes, acessos, cenas, mapas, imagens, áudios e históricos.</p>
        <p>Os jogadores serão desconectados. Esta ação não pode ser desfeita pelo site.</p>
        <small>Backups e exportações existentes não são apagados.</small>
      </div>
      <label>Para confirmar, digite <strong>{props.campaign.name}</strong><input autoFocus value={confirmationName} disabled={props.busy} onChange={event => setConfirmationName(event.target.value)} maxLength={80} autoComplete="off" spellCheck={false}/></label>
      {props.error && <p className="campaign-delete-error" role="alert">{props.error}</p>}
      <div className="campaign-delete-actions">
        <button type="button" className="campaign-cancel-button" disabled={props.busy} onClick={props.onClose}>Cancelar</button>
        <button type="submit" className="campaign-delete-button" disabled={props.busy || !valid}>{props.busy ? <><span className="campaign-delete-spinner" aria-hidden="true"/> Excluindo...</> : 'Excluir tudo'}</button>
      </div>
      {props.busy && <p className="settings-note" role="status">Removendo a campanha e seus dados. Aguarde a conclusão.</p>}
    </form>
  </dialog>;
}

function ApprovalDialog(props: {
  request: JoinRequestSummary;
  participants: ParticipantSummary[];
  characters: CharacterSummary[];
  busy: boolean;
  onClose: () => void;
  onSubmit: (options: ApproveOptions) => void;
}) {
  const [participantId, setParticipantId] = useState('');
  const [characterMode, setCharacterMode] = useState<'new' | 'existing' | 'none'>('new');
  const [characterId, setCharacterId] = useState('');
  const [characterName, setCharacterName] = useState(props.request.displayName);
  const availableCharacters = props.characters.filter(character => !character.participantId || character.participantId === participantId);
  const valid = characterMode !== 'new' || characterName.trim().length >= 2;

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!valid) return;
    props.onSubmit({
      participantId: participantId || undefined,
      characterId: characterMode === 'existing' ? characterId || undefined : undefined,
      characterName: characterMode === 'new' ? characterName.trim() : undefined
    });
  }

  return <div className="modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) props.onClose(); }}>
    <form className="modal approval-modal" onSubmit={submit}>
      <button type="button" className="modal-close" onClick={props.onClose}>×</button>
      <p className="eyebrow">Aprovar entrada</p>
      <h2>{props.request.displayName}</h2>
      <p className="modal-copy">As solicitações de {timeAgo(props.request.createdAt)} podem ser vinculadas a um participante e a um personagem.</p>
      <label>Participante
        <select value={participantId} onChange={event => { setParticipantId(event.target.value); setCharacterId(''); }}>
          <option value="">Criar novo participante</option>
          {props.participants.map(participant => <option key={participant.id} value={participant.id}>Recuperar {participant.displayName}</option>)}
        </select>
      </label>
      <label>Personagem
        <select value={characterMode} onChange={event => setCharacterMode(event.target.value as typeof characterMode)}>
          <option value="new">Criar personagem</option>
          <option value="existing" disabled={availableCharacters.length === 0}>Vincular personagem existente</option>
          <option value="none">Deixar sem personagem</option>
        </select>
      </label>
      {characterMode === 'new' && <label>Nome do personagem<input autoFocus value={characterName} onChange={event => setCharacterName(event.target.value)} maxLength={60}/></label>}
      {characterMode === 'existing' && <label>Personagem existente
        <select value={characterId} onChange={event => setCharacterId(event.target.value)}>
          <option value="">Selecione um personagem</option>
          {availableCharacters.map(character => <option key={character.id} value={character.id}>{character.name}</option>)}
        </select>
      </label>}
      <button className="primary-button" disabled={props.busy || !valid || (characterMode === 'existing' && !characterId)}>{props.busy ? 'Aprovando...' : 'Aprovar e associar'} <span>→</span></button>
    </form>
  </div>;
}

function RequestList(props: { requests: JoinRequestSummary[]; busy: boolean; onApprove: (request: JoinRequestSummary) => void; onReject: (request: JoinRequestSummary) => void }) {
  return <div className="request-list">
    {props.requests.length === 0 ? <div className="empty-state"><span>✓</span><p>Nenhuma solicitação pendente</p></div> : props.requests.map(request => <article key={request.id}>
      <div className="avatar pending">{initials(request.displayName)}</div>
      <div><strong>{request.displayName}</strong><small>Solicitou entrada {timeAgo(request.createdAt)}</small></div>
      <button className="deny" title="Recusar solicitação" disabled={props.busy} onClick={() => props.onReject(request)}>×</button>
      <button className="approve" disabled={props.busy} onClick={() => props.onApprove(request)}>Aprovar</button>
    </article>)}
  </div>;
}

function ParticipantList(props: { participants: ParticipantSummary[]; characters: CharacterSummary[]; onlineParticipantIds: string[]; busy: boolean; onRevoke: (participant: ParticipantSummary) => void }) {
  return <div className="player-list">
    {props.participants.length === 0 ? <div className="empty-state"><span>◇</span><p>Os jogadores aprovados aparecerão aqui</p></div> : props.participants.map(participant => {
      const names = props.characters.filter(character => character.participantId === participant.id).map(character => character.name);
      return <article key={participant.id}>
        <div className="avatar">{initials(participant.displayName)}<i className={props.onlineParticipantIds.includes(participant.id) ? 'online' : ''}/></div>
        <div><strong>{participant.displayName}</strong><small>{names.length ? names.join(' · ') : 'Sem personagem associado'}</small></div>
        <button disabled={props.busy} onClick={() => props.onRevoke(participant)}>Revogar</button>
      </article>;
    })}
  </div>;
}

function CharacterPanel(props: {
  characters: CharacterSummary[];
  participants: ParticipantSummary[];
  busy: boolean;
  demo: boolean;
  onCreate: (name: string, options?: { kind: NonNullable<CharacterSummary['kind']>; parentCharacterId: string | null }) => Promise<boolean> | boolean;
  onAssign: (characterId: string, participantId: string | null) => void;
}) {
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState<CharacterSummary | null>(null);
  const [kind, setKind] = useState<NonNullable<CharacterSummary['kind']>>('character');
  const [parentCharacterId, setParentCharacterId] = useState('');

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (name.trim().length < 2 || (kind !== 'character' && !parentCharacterId)) return;
    setSaving(true);
    const created = await props.onCreate(name.trim(), { kind, parentCharacterId: kind === 'character' ? null : parentCharacterId });
    setSaving(false);
    if (created) setName('');
  }

  return <section className="characters-panel">
    <div className="section-heading"><div><p className="eyebrow">Fichas em preparação</p><h3>Personagens</h3></div><span>{props.characters.length}</span></div>
    <form className="character-create" onSubmit={submit}>
      <input value={name} onChange={event => setName(event.target.value)} placeholder="Nome do novo personagem" maxLength={60}/>
      <select aria-label="Tipo de personagem" value={kind} onChange={event => setKind(event.target.value as NonNullable<CharacterSummary['kind']>)}><option value="character">Personagem</option><option value="familiar">Familiar</option><option value="summon">Invocação</option></select>
      {kind !== 'character' && <select aria-label="Personagem vinculado" value={parentCharacterId} onChange={event => setParentCharacterId(event.target.value)}><option value="">Personagem principal</option>{props.characters.filter(character => !character.kind || character.kind === 'character').map(character => <option key={character.id} value={character.id}>{character.name}</option>)}</select>}
      <button disabled={saving || props.busy || name.trim().length < 2 || (kind !== 'character' && !parentCharacterId)}>{saving ? 'Salvando...' : 'Adicionar'}</button>
    </form>
    <div className="character-list">
      {props.characters.length === 0 ? <div className="empty-state"><span>✦</span><p>Crie o primeiro personagem da campanha</p></div> : props.characters.map(character => {
        const owner = props.participants.find(participant => participant.id === character.participantId);
        return <article key={character.id}>
          <div className="character-mark">✦</div>
          <strong>{character.name}{character.kind && character.kind !== 'character' && <small className="character-kind-label">{character.kind === 'familiar' ? 'Familiar' : 'Invocação'} de {props.characters.find(item => item.id === character.parentCharacterId)?.name ?? 'personagem'}</small>}</strong>
          <button className="character-sheet-button" disabled={props.busy} onClick={() => setEditing(character)}>Abrir ficha</button>
          <select aria-label={`Jogador de ${character.name}`} value={character.participantId ?? ''} disabled={props.busy} onChange={event => props.onAssign(character.id, event.target.value || null)}>
            <option value="">Sem jogador</option>
            {props.participants.map(participant => <option key={participant.id} value={participant.id}>{participant.displayName}</option>)}
            {character.participantId && !owner && <option value={character.participantId}>Participante revogado</option>}
          </select>
        </article>;
      })}
    </div>
    {editing && props.characters.some(character => character.id === editing.id) && <CharacterSheetDialog key={editing.id} character={editing} demo={props.demo} onClose={() => setEditing(null)}/>}
  </section>;
}

function ScenesPanel({ campaignId, demo, disabled, notify }: { campaignId: string; demo: boolean; disabled: boolean; notify: (message: string) => void }) {
  const [scenes, setScenes] = useState<SceneSummary[]>([]);
  const [name, setName] = useState('');
  const [gridKind, setGridKind] = useState<SceneSummary['gridKind']>('square');

  useEffect(() => {
    if (demo) {
      try { setScenes(JSON.parse(localStorage.getItem(`mesa-viva-scenes-${campaignId}`) ?? '[]') as SceneSummary[]); } catch { setScenes([]); }
      return;
    }
    let active = true;
    api<{ scenes: SceneSummary[] }>(`/api/campaigns/${campaignId}/scenes`).then(result => { if (active) setScenes(result.scenes); }).catch(error => notify(errorMessage(error)));
    return () => { active = false; };
  }, [campaignId, demo]);

  function persist(next: SceneSummary[]) {
    setScenes(next);
    if (demo) localStorage.setItem(`mesa-viva-scenes-${campaignId}`, JSON.stringify(next));
  }

  async function create(event: React.FormEvent) {
    event.preventDefault();
    if (name.trim().length < 2) return;
    if (demo) {
      const stamp = new Date().toISOString();
      persist([...scenes, { id: crypto.randomUUID(), campaignId, name: name.trim(), status: 'prepared', gridKind, gridSize: 48, gridOffsetX: 0, gridOffsetY: 0, gridColor: '#d8c484', gridOpacity: 0.48, gridThickness: 1, imageWidth: 1000, imageHeight: 700, metersPerCell: 1.5, snapEnabled: true, imageName: null, imageAssetId: null, layers: DEFAULT_SCENE_LAYERS, tokens: [], createdAt: stamp, updatedAt: stamp }]);
    } else {
      try { const result = await api<{ scene: SceneSummary }>(`/api/campaigns/${campaignId}/scenes`, { method: 'POST', body: JSON.stringify({ name: name.trim(), gridKind }) }); persist([...scenes, result.scene]); }
      catch (error) { notify(errorMessage(error)); return; }
    }
    setName(''); notify('Cena criada em preparação');
  }

  async function activate(scene: SceneSummary) {
    if (demo) { persist(scenes.map(item => ({ ...item, status: item.id === scene.id ? 'active' : 'prepared' }))); notify('Cena ativada para a sala'); return; }
    try { const result = await api<{ scene: SceneSummary }>(`/api/scenes/${scene.id}/activate`, { method: 'POST' }); persist(scenes.map(item => ({ ...item, status: item.id === result.scene.id ? 'active' : 'prepared' }))); notify('Cena ativada para a sala'); }
    catch (error) { notify(errorMessage(error)); }
  }

  async function remove(scene: SceneSummary) {
    if (scene.status === 'active') { notify('Ative outra cena antes de excluir a cena em exibição'); return; }
    if (!window.confirm(`Excluir a cena “${scene.name}” e todos os tokens posicionados nela?`)) return;
    if (demo) { persist(scenes.filter(item => item.id !== scene.id)); notify('Cena excluída'); return; }
    try {
      await api(`/api/scenes/${scene.id}`, { method: 'DELETE' });
      persist(scenes.filter(item => item.id !== scene.id));
      notify('Cena excluída');
    } catch (error) { notify(errorMessage(error)); }
  }

  return <section className="scenes-panel">
    <div className="section-heading"><div><p className="eyebrow">Etapa 2 · preparação</p><h3>Cenas e grid</h3></div><span>{scenes.length}</span></div>
    <form className="scene-create" onSubmit={create}><input value={name} onChange={event => setName(event.target.value)} placeholder="Nome da nova cena" maxLength={80}/><select value={gridKind} onChange={event => setGridKind(event.target.value as SceneSummary['gridKind'])}><option value="square">Quadrado</option><option value="hex-pointy">Hex vertical</option><option value="hex-flat">Hex horizontal</option><option value="none">Sem grid</option></select><button disabled={disabled || name.trim().length < 2}>Criar cena</button></form>
    <div className="scene-list">{scenes.length === 0 ? <div className="empty-state"><span>▧</span><p>Crie uma cena para preparar o mapa</p></div> : scenes.map(scene => <article key={scene.id} className={scene.status === 'active' ? 'active' : ''}>
      <div className="scene-card-summary"><span className="scene-card-mark">{scene.imageName ? '▧' : '◇'}</span><div><span>{scene.status === 'active' ? 'EM EXIBIÇÃO' : 'PREPARADA'}</span><strong>{scene.name}</strong><small>{scene.imageName ?? 'Sem imagem de mapa'} · {scene.gridKind === 'none' ? 'sem grid' : scene.gridKind}</small></div></div>
      <div className="scene-actions"><button onClick={() => window.location.assign(`/cenas/${scene.id}`)}>Abrir e editar</button><button className="activate" disabled={disabled || scene.status === 'active'} onClick={() => void activate(scene)}>{scene.status === 'active' ? 'Em exibição' : 'Ativar na sala'}</button><button className="delete" disabled={disabled || scene.status === 'active'} title={scene.status === 'active' ? 'Ative outra cena antes de excluir esta' : `Excluir ${scene.name}`} onClick={() => void remove(scene)}>Excluir</button></div>
    </article>)}</div>
  </section>;
}

export function CampaignsScreen({ mode }: { mode: 'live' | 'demo' }) {
  const demo = mode === 'demo';
  const [campaigns, setCampaigns] = useState<CampaignSummary[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [demoAccess, setDemoAccess] = useState<Record<string, AccessSnapshot>>({});
  const [apiAccess, setApiAccess] = useState<AccessSnapshot>(emptyAccess());
  const [apiAccessReady, setApiAccessReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [connection, setConnection] = useState<ConnectionStatus>(demo ? 'demo' : 'connecting');
  const [creating, setCreating] = useState(false);
  const [managing, setManaging] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<CampaignSummary | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const deleteInFlight = useRef(false);
  const [approval, setApproval] = useState<JoinRequestSummary | null>(null);
  const [name, setName] = useState('');
  const [summary, setSummary] = useState('');
  const [toast, setToast] = useState('');
  const socketRef = useRef<AdminSocket | null>(null);
  const selectedRef = useRef('');

  const access = demo ? demoAccess[selectedId] ?? emptyAccess(selectedId) : apiAccess;
  const selected = campaigns.find(campaign => campaign.id === selectedId) ?? campaigns[0];
  const effectiveId = selected?.id ?? '';
  const onlineCount = access.onlineParticipantIds.length;
  const activeCount = campaigns.filter(campaign => !campaign.archivedAt).length;

  useEffect(() => { selectedRef.current = effectiveId; }, [effectiveId]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(''), 3000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    if (!demo) return;
    const stored = loadDemo();
    setCampaigns(stored.campaigns);
    setDemoAccess(stored.access);
    setSelectedId(stored.campaigns[0]?.id ?? '');
    setLoading(false);
  }, [demo]);

  useEffect(() => {
    if (demo || loading) return;
    localStorage.removeItem('mesa-viva-campaigns-v1');
  }, [demo, loading]);

  useEffect(() => {
    if (!demo || loading) return;
    localStorage.setItem(DEMO_KEY, JSON.stringify({ campaigns, access: demoAccess }));
  }, [demo, loading, campaigns, demoAccess]);

  useEffect(() => {
    if (!demo) return;
    setCampaigns(current => current.map(campaign => {
      const snapshot = demoAccess[campaign.id];
      if (!snapshot) return campaign;
      return snapshot.participants.length === campaign.participantCount && snapshot.requests.length === campaign.pendingCount
        ? campaign
        : { ...campaign, participantCount: snapshot.participants.length, pendingCount: snapshot.requests.length };
    }));
  }, [demo, demoAccess]);

  useEffect(() => {
    if (demo || !apiAccessReady || !access.campaignId) return;
    setCampaigns(current => current.map(campaign => campaign.id === access.campaignId && (campaign.participantCount !== access.participants.length || campaign.pendingCount !== access.requests.length)
      ? { ...campaign, participantCount: access.participants.length, pendingCount: access.requests.length }
      : campaign));
  }, [demo, apiAccessReady, access]);

  useEffect(() => {
    if (demo) return;
    let active = true;
    api<{ campaigns: CampaignSummary[] }>('/api/campaigns')
      .then(result => {
        if (!active) return;
        setCampaigns(result.campaigns);
        setSelectedId(current => result.campaigns.some(campaign => campaign.id === current) ? current : result.campaigns[0]?.id ?? '');
      })
      .catch(error => { if (active) setToast(errorMessage(error)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [demo]);

  useEffect(() => {
    if (demo) return;
    const socket: AdminSocket = io({ transports: ['websocket', 'polling'] });
    socketRef.current = socket;
    socket.on('connect', () => {
      setConnection('live');
      if (selectedRef.current) socket.emit('admin:watch', selectedRef.current);
    });
    socket.on('disconnect', () => setConnection('connecting'));
    socket.on('connect_error', () => setConnection('offline'));
    socket.on('campaigns:updated', setCampaigns);
    socket.on('campaign:access', snapshot => {
      if (snapshot.campaignId !== selectedRef.current) return;
      setApiAccess(snapshot);
      setApiAccessReady(true);
    });
    socket.on('campaign:presence', payload => {
      if (payload.campaignId !== selectedRef.current) return;
      setApiAccess(current => current.campaignId === payload.campaignId ? { ...current, onlineParticipantIds: payload.onlineParticipantIds } : current);
    });
    return () => { socket.disconnect(); socketRef.current = null; };
  }, [demo]);

  useEffect(() => {
    if (demo) return;
    let active = true;
    setApiAccess(emptyAccess(effectiveId));
    setApiAccessReady(false);
    if (!effectiveId) { socketRef.current?.emit('admin:unwatch'); return; }
    api<Omit<AccessSnapshot, 'campaignId'>>(`/api/campaigns/${effectiveId}/access`)
      .then(result => {
        if (!active) return;
        setApiAccess({ ...result, campaignId: effectiveId });
        setApiAccessReady(true);
      })
      .catch(error => { if (active) setToast(errorMessage(error)); });
    socketRef.current?.emit('admin:watch', effectiveId);
    return () => { active = false; };
  }, [demo, effectiveId]);

  async function refreshAccess(campaignId = effectiveId) {
    if (demo || !campaignId) return;
    try {
      const result = await api<Omit<AccessSnapshot, 'campaignId'>>(`/api/campaigns/${campaignId}/access`);
      setApiAccess({ ...result, campaignId });
      setApiAccessReady(true);
    } catch { /* the realtime channel will retry */ }
  }

  function updateDemo(campaignId: string, change: (snapshot: AccessSnapshot) => AccessSnapshot) {
    setDemoAccess(current => {
      const previous = current[campaignId] ?? emptyAccess(campaignId);
      return { ...current, [campaignId]: change(previous) };
    });
  }

  function updateCampaign(campaignId: string, patch: Partial<CampaignSummary>) {
    setCampaigns(current => current.map(campaign => campaign.id === campaignId ? { ...campaign, ...patch } : campaign));
  }

  async function run(action: () => Promise<void>, success?: string) {
    setBusy(true);
    try {
      await action();
      if (success) setToast(success);
    } catch (error) {
      setToast(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  async function createCampaign(event: React.FormEvent) {
    event.preventDefault();
    if (name.trim().length < 3 || activeCount >= 2) return;
    const payload = { name: name.trim(), summary: summary.trim() };
    if (demo) {
      const campaign: CampaignSummary = {
        id: crypto.randomUUID(), name: payload.name, summary: payload.summary || 'Uma nova história pronta para ser preparada.',
        roomOpen: false, inviteCode: Math.random().toString(36).slice(2, 10), archivedAt: null, participantCount: 0, pendingCount: 0
      };
      setCampaigns(current => [...current, campaign]);
      setDemoAccess(current => ({ ...current, [campaign.id]: emptyAccess(campaign.id) }));
      setSelectedId(campaign.id);
      setCreating(false); setName(''); setSummary(''); setToast('Campanha criada e salva');
      return;
    }
    await run(async () => {
      const result = await api<{ campaign: CampaignSummary }>('/api/campaigns', { method: 'POST', body: JSON.stringify(payload) });
      setCampaigns(current => [...current.filter(campaign => campaign.id !== result.campaign.id), result.campaign]);
      setSelectedId(result.campaign.id);
      setCreating(false); setName(''); setSummary('');
    }, 'Campanha criada e salva');
  }

  function saveCampaign(input: { name: string; summary: string }) {
    if (!selected) return;
    if (demo) {
      updateCampaign(selected.id, input);
      setManaging(false);
      setToast('Campanha atualizada');
      return;
    }
    void run(async () => {
      const result = await api<{ campaign: CampaignSummary }>(`/api/campaigns/${selected.id}`, { method: 'PATCH', body: JSON.stringify(input) });
      updateCampaign(result.campaign.id, result.campaign);
      setManaging(false);
    }, 'Campanha atualizada');
  }

  function archiveSelected() {
    if (!selected || selected.archivedAt) return;
    if (demo) {
      updateCampaign(selected.id, { archivedAt: new Date().toISOString(), roomOpen: false });
      setManaging(false);
      setToast('Campanha arquivada sem apagar seus dados');
      return;
    }
    void run(async () => {
      const result = await api<{ campaign: CampaignSummary }>(`/api/campaigns/${selected.id}/archive`, { method: 'POST' });
      updateCampaign(result.campaign.id, result.campaign);
      setManaging(false);
    }, 'Campanha arquivada sem apagar seus dados');
  }

  async function deleteSelected(confirmationName: string) {
    if (!deleteTarget || deleteInFlight.current || confirmationName !== deleteTarget.name) return;
    const campaign = deleteTarget;
    deleteInFlight.current = true;
    setDeleting(true);
    setBusy(true);
    setDeleteError('');
    try {
      if (demo) {
        localStorage.removeItem(`mesa-viva-scenes-${campaign.id}`);
        setDemoAccess(current => { const next = { ...current }; delete next[campaign.id]; return next; });
      } else {
        try {
          await api(`/api/campaigns/${campaign.id}`, { method: 'DELETE', body: JSON.stringify({ confirmationName }), signal: AbortSignal.timeout(60_000) });
        } catch (error) {
          // Another admin, or an earlier request with a lost response, may have
          // already deleted it. Retrying must still finish the local cleanup.
          if (!(error instanceof ApiError && error.code === 'campaign_not_found')) throw error;
        }
      }
      setCampaigns(current => current.filter(item => item.id !== campaign.id));
      setSelectedId(current => current === campaign.id ? '' : current);
      setDeleteTarget(null);
      setToast('Campanha e todos os seus dados excluídos');
    } catch (error) {
      setDeleteError(error instanceof DOMException && error.name === 'TimeoutError'
        ? 'A confirmação demorou mais que o esperado. Tente novamente para confirmar se a campanha foi excluída.'
        : errorMessage(error));
    } finally {
      deleteInFlight.current = false;
      setDeleting(false);
      setBusy(false);
    }
  }

  function restoreSelected() {
    if (!selected?.archivedAt || activeCount >= 2) return;
    if (demo) {
      updateCampaign(selected.id, { archivedAt: null });
      setManaging(false);
      setToast('Campanha restaurada');
      return;
    }
    void run(async () => {
      const result = await api<{ campaign: CampaignSummary }>(`/api/campaigns/${selected.id}/restore`, { method: 'POST' });
      updateCampaign(result.campaign.id, result.campaign);
      setManaging(false);
    }, 'Campanha restaurada');
  }

  function exportSelected() {
    if (!selected) return;
    const filename = `${selected.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'campanha'}.mesa-viva.json`;
    if (demo) {
      downloadJson({
        format: 'mesa-viva-campaign', version: 1, exportedAt: new Date().toISOString(), campaign: selected,
        participants: access.participants, characters: access.characters, joinRequests: access.requests
      }, filename);
      setToast('Campanha exportada');
      return;
    }
    void run(async () => {
      const exported = await api<unknown>(`/api/campaigns/${selected.id}/export`);
      downloadJson(exported, filename);
    }, 'Campanha exportada');
  }

  async function toggleRoom() {
    if (!selected || selected.archivedAt) return;
    if (demo) {
      updateCampaign(selected.id, { roomOpen: !selected.roomOpen });
      setToast(selected.roomOpen ? 'Sala fechada' : 'Sala aberta para jogadores');
      return;
    }
    await run(async () => {
      const result = await api<{ campaign: CampaignSummary }>(`/api/campaigns/${selected.id}/room`, { method: 'POST', body: JSON.stringify({ open: !selected.roomOpen }) });
      updateCampaign(result.campaign.id, result.campaign);
    }, selected.roomOpen ? 'Sala fechada' : 'Sala aberta para jogadores');
  }

  async function rotateInvite() {
    if (!selected) return;
    if (demo) {
      updateCampaign(selected.id, { inviteCode: Math.random().toString(36).slice(2, 10) });
      setToast('Novo link de convite gerado');
      return;
    }
    await run(async () => {
      const result = await api<{ campaign: CampaignSummary }>(`/api/campaigns/${selected.id}/invite/rotate`, { method: 'POST' });
      updateCampaign(result.campaign.id, result.campaign);
    }, 'Novo link de convite gerado');
  }

  function copyInvite() {
    if (!selected) return;
    const invite = `${window.location.origin}/entrar/${selected.inviteCode}`;
    void navigator.clipboard?.writeText(invite);
    setToast('Link de convite copiado');
  }

  function approve(request: JoinRequestSummary, options: ApproveOptions) {
    if (!selected) return;
    if (demo) {
      if (!options.participantId && access.participants.length >= 6) {
        setToast('O limite de seis jogadores desta campanha foi atingido');
        return;
      }
      const createdAt = new Date().toISOString();
      const participantId = options.participantId ?? crypto.randomUUID();
      updateDemo(selected.id, snapshot => {
        const participants = options.participantId ? snapshot.participants : [...snapshot.participants, { id: participantId, displayName: request.displayName, createdAt }];
        let characters = snapshot.characters;
        if (options.characterId) characters = characters.map(character => character.id === options.characterId ? { ...character, participantId, updatedAt: createdAt } : character);
        if (options.characterName) characters = [...characters, { id: crypto.randomUUID(), campaignId: selected.id, participantId, name: options.characterName, createdAt, updatedAt: createdAt }];
        return {
          ...snapshot,
          participants,
          characters,
          requests: snapshot.requests.filter(item => item.id !== request.id),
          onlineParticipantIds: options.participantId ? snapshot.onlineParticipantIds : [...snapshot.onlineParticipantIds, participantId]
        };
      });
      setApproval(null);
      setToast(`${request.displayName} entrou na campanha`);
      return;
    }
    void run(async () => {
      await api(`/api/join-requests/${request.id}/approve`, { method: 'POST', body: JSON.stringify(options) });
      setApproval(null);
      await refreshAccess();
    }, `${request.displayName} entrou na campanha`);
  }

  function reject(request: JoinRequestSummary) {
    if (!selected) return;
    if (demo) {
      updateDemo(selected.id, snapshot => ({ ...snapshot, requests: snapshot.requests.filter(item => item.id !== request.id) }));
      setToast('Solicitação recusada');
      return;
    }
    void run(async () => {
      await api(`/api/join-requests/${request.id}/reject`, { method: 'POST' });
      await refreshAccess();
    }, 'Solicitação recusada');
  }

  function revoke(participant: ParticipantSummary) {
    if (!selected) return;
    if (!window.confirm(`Revogar o acesso de ${participant.displayName}?`)) return;
    if (demo) {
      updateDemo(selected.id, snapshot => ({
        ...snapshot,
        participants: snapshot.participants.filter(item => item.id !== participant.id),
        onlineParticipantIds: snapshot.onlineParticipantIds.filter(id => id !== participant.id),
        characters: snapshot.characters.map(character => character.participantId === participant.id ? { ...character, participantId: null } : character)
      }));
      setToast('Acesso revogado');
      return;
    }
    void run(async () => {
      await api(`/api/participants/${participant.id}/revoke`, { method: 'POST' });
      await refreshAccess();
    }, 'Acesso revogado');
  }

  async function createCharacter(characterName: string, options?: { kind: NonNullable<CharacterSummary['kind']>; parentCharacterId: string | null }) {
    if (!selected) return false;
    if (demo) {
      const createdAt = new Date().toISOString();
      updateDemo(selected.id, snapshot => ({ ...snapshot, characters: [...snapshot.characters, { id: crypto.randomUUID(), campaignId: selected.id, participantId: snapshot.characters.find(character => character.id === options?.parentCharacterId)?.participantId ?? null, kind: options?.kind ?? 'character', parentCharacterId: options?.parentCharacterId ?? null, name: characterName, createdAt, updatedAt: createdAt }] }));
      setToast('Personagem criado');
      return true;
    }
    try {
      await api(`/api/campaigns/${selected.id}/characters`, { method: 'POST', body: JSON.stringify({ name: characterName, ...options }) });
      await refreshAccess();
      setToast('Personagem criado');
      return true;
    } catch (error) {
      setToast(errorMessage(error));
      return false;
    }
  }

  function assignCharacter(characterId: string, participantId: string | null) {
    if (!selected) return;
    if (demo) {
      updateDemo(selected.id, snapshot => ({ ...snapshot, characters: snapshot.characters.map(character => character.id === characterId ? { ...character, participantId, updatedAt: new Date().toISOString() } : character) }));
      setToast(participantId ? 'Personagem associado ao jogador' : 'Personagem liberado');
      return;
    }
    void run(async () => {
      await api(`/api/characters/${characterId}/assign`, { method: 'POST', body: JSON.stringify({ participantId }) });
      await refreshAccess();
    }, participantId ? 'Personagem associado ao jogador' : 'Personagem liberado');
  }

  function simulateRequest() {
    if (!selected) return;
    if (!selected.roomOpen) { setToast('Abra a sala antes de receber jogadores'); return; }
    const names = ['Rafael', 'Joana', 'Davi', 'Cecília'];
    const used = new Set([...access.requests.map(request => request.displayName), ...access.participants.map(participant => participant.displayName)]);
    const displayName = names.find(item => !used.has(item)) ?? `Jogador ${access.requests.length + 1}`;
    updateDemo(selected.id, snapshot => ({ ...snapshot, requests: [...snapshot.requests, { id: crypto.randomUUID(), displayName, status: 'pending', createdAt: new Date().toISOString() }] }));
    setToast('Nova solicitação recebida');
  }

  const connectionLabel = connection === 'live' ? 'Tempo real conectado' : connection === 'demo' ? 'Prévia demonstrável' : connection === 'offline' ? 'Tempo real indisponível' : 'Reconectando presença...';

  return <div className="dashboard">
    <section className="hero">
      <div><p className="eyebrow">Central do mestre</p><h1>Suas mesas,<br/><em>sempre prontas.</em></h1><p className="hero-copy">Organize campanhas independentes, abra a sala somente quando quiser e mantenha cada jogador ligado ao seu personagem.</p></div>
      <div className="stage-card"><span>INCREMENTO ATUAL</span><strong>1.2</strong><p>Ciclo da campanha</p><div><i /></div><small>{connectionLabel}</small></div>
    </section>

    {demo && <div className="demo-banner"><span>Prévia estática</span> Os dados desta demonstração ficam apenas neste navegador. Com o servidor ativo, solicitações e presença são sincronizadas em tempo real.</div>}

    <section className="campaign-layout">
      <aside className="campaign-rail">
        <div className="rail-heading"><div><p className="eyebrow">Campanhas</p><strong>{activeCount} de 2 ativas{campaigns.length > activeCount ? ` · ${campaigns.length - activeCount} arquivada${campaigns.length - activeCount > 1 ? 's' : ''}` : ''}</strong></div><button disabled={activeCount >= 2} onClick={() => setCreating(true)} aria-label="Criar campanha">＋</button></div>
        <div className="capacity"><i style={{ width: `${activeCount * 50}%` }} /></div>
        {campaigns.map((campaign, index) => <button key={campaign.id} className={`campaign-card ${campaign.id === effectiveId ? 'selected' : ''} ${campaign.archivedAt ? 'archived' : ''}`} onClick={() => setSelectedId(campaign.id)}>
          <span className="campaign-number">0{index + 1}</span><div><strong>{campaign.name}</strong><small>{campaign.archivedAt ? 'Arquivada' : `${campaign.participantCount} jogadores · ${campaign.pendingCount} pendentes`}</small></div>{!campaign.archivedAt && campaign.pendingCount > 0 && <b>{campaign.pendingCount}</b>}
        </button>)}
        {activeCount < 2 && <button className="empty-slot" onClick={() => setCreating(true)}><span>＋</span><strong>Novo mundo</strong><small>Um espaço ativo ainda disponível</small></button>}
        <div className="rail-note"><span>●</span><p><strong>{demo ? 'Salvamento local' : 'Salvamento automático'}</strong>{demo ? 'Alterações guardadas neste navegador.' : 'Campanhas, personagens e acessos ficam no SQLite.'}</p></div>
      </aside>

      {selected ? <main className="campaign-detail">
        <div className="campaign-topline"><div><span className={`status-dot ${selected.roomOpen ? 'open' : ''}`} />{selected.archivedAt ? 'Campanha arquivada' : selected.roomOpen ? 'Sala aberta' : 'Sala fechada'}</div><div className="campaign-top-actions"><span className={`live-pill ${connection}`}><i />{connection === 'live' ? 'ao vivo' : connection === 'demo' ? 'demonstração' : connection === 'offline' ? 'offline' : 'conectando'}</span><button className="manage-button" onClick={() => setManaging(true)}>Gerenciar</button></div></div>
        <div className="campaign-title"><div><p className="eyebrow">{selected.archivedAt ? 'Campanha preservada' : 'Campanha ativa'}</p><h2>{selected.name}</h2><p>{selected.summary}</p></div>{selected.archivedAt ? <button className="primary-button" disabled={busy || activeCount >= 2} onClick={restoreSelected}>Restaurar <span>↻</span></button> : <button className="primary-button" disabled={busy} onClick={toggleRoom}>{selected.roomOpen ? 'Fechar sala' : 'Abrir sala'} <span>→</span></button>}</div>

        <div className="stat-grid">
          <article><span>JOGADORES</span><strong>{access.participants.length}<small> / 6</small></strong><p>{onlineCount} online agora</p></article>
          <article><span>SOLICITAÇÕES</span><strong>{access.requests.length}</strong><p>{access.requests.length ? 'Aguardando sua decisão' : 'Nenhuma pendência'}</p></article>
          <article><span>PERSONAGENS</span><strong>{access.characters.length}</strong><p>{access.characters.filter(character => !character.participantId).length} sem jogador</p></article>
        </div>

        {selected.archivedAt ? <section className="archived-notice"><strong>Conteúdo preservado</strong><span>Jogadores, personagens e histórico continuam disponíveis para exportação ou restauração.</span></section> : <section className="invite-panel"><div><p className="eyebrow">Convite da sala</p><div className="invite-field"><code>{window.location.origin}/entrar/{selected.inviteCode}</code><button onClick={copyInvite}>Copiar link</button></div><small>O link não contém sua senha. Cada novo navegador ainda precisa de aprovação.</small></div><button className="test-request" disabled={busy} onClick={demo ? simulateRequest : rotateInvite}>{demo ? 'Simular entrada' : 'Gerar novo link'}</button></section>}

        <div className="access-columns">
          <section><div className="section-heading"><div><p className="eyebrow">Aguardando aprovação</p><h3>Solicitações</h3></div><span>{access.requests.length}</span></div>
            <RequestList requests={access.requests} busy={busy || Boolean(selected.archivedAt)} onApprove={setApproval} onReject={reject}/>
          </section>
          <section><div className="section-heading"><div><p className="eyebrow">Acesso persistente</p><h3>Participantes</h3></div><span>{access.participants.length}</span></div>
            <ParticipantList participants={access.participants} characters={access.characters} onlineParticipantIds={access.onlineParticipantIds} busy={busy || Boolean(selected.archivedAt)} onRevoke={revoke}/>
          </section>
        </div>

        <CharacterPanel characters={access.characters} participants={access.participants} busy={busy || Boolean(selected.archivedAt)} demo={demo} onCreate={createCharacter} onAssign={assignCharacter}/>
        <ScenesPanel campaignId={selected.id} demo={demo} disabled={busy || Boolean(selected.archivedAt)} notify={setToast}/>
        <NpcTemplatesPanel key={selected.id} campaignId={selected.id} demo={demo} disabled={busy || Boolean(selected.archivedAt)} notify={setToast}/>
      </main> : <main className="campaign-detail"><div className="empty-state tall"><span>◇</span><p>{loading ? 'Carregando campanhas...' : 'Crie a primeira campanha para começar'}</p></div></main>}
    </section>

    {creating && <div className="modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) setCreating(false); }}><form className="modal" onSubmit={createCampaign}><button type="button" className="modal-close" onClick={() => setCreating(false)}>×</button><p className="eyebrow">Novo mundo</p><h2>Criar campanha</h2><label>Nome da campanha<input autoFocus value={name} onChange={event => setName(event.target.value)} placeholder="Ex.: Mar de Cinzas" maxLength={80}/></label><label>Resumo<textarea value={summary} onChange={event => setSummary(event.target.value)} placeholder="Uma frase para reconhecer esta aventura" maxLength={240}/></label><button className="primary-button" disabled={busy || name.trim().length < 3}>Criar e continuar <span>→</span></button></form></div>}
    {approval && <ApprovalDialog request={approval} participants={access.participants} characters={access.characters} busy={busy} onClose={() => setApproval(null)} onSubmit={options => approve(approval, options)}/>} 
    {managing && selected && <CampaignSettingsDialog campaign={selected} busy={busy} canRestore={activeCount < 2} onClose={() => setManaging(false)} onSave={saveCampaign} onExport={exportSelected} onArchive={archiveSelected} onRestore={restoreSelected} onDelete={() => { setDeleteTarget(selected); setDeleteError(''); setManaging(false); }}/>}
    {deleteTarget && <DeleteCampaignDialog key={deleteTarget.id} campaign={deleteTarget} busy={deleting} error={deleteError} onClose={() => { if (!deleteInFlight.current) setDeleteTarget(null); }} onConfirm={confirmationName => void deleteSelected(confirmationName)}/>}
    {toast && <div className="toast"><span>✓</span>{toast}</div>}
  </div>;
}
