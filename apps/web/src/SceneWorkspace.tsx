import { useEffect, useMemo, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import type { SceneLayers, SceneSummary } from '@mesa-viva/protocol';
import type { CharacterSummary, LibraryAssetSummary, ParticipantSummary, SceneTokenSummary } from '@mesa-viva/protocol';
import { ApiError, api, errorMessage } from './api';
import { SceneViewport } from './SceneViewport';
import { CharacterSheetDialog } from './CharacterSheetDialog';
import { ObstacleEditor } from './ObstacleEditor';
import { ManualFogEditor } from './ManualFogEditor';
import { PlayerPreviewControls } from './PlayerPreviewControls';
import { LightingEditor } from './LightingEditor';
import { DicePanel } from './DicePanel';
import { ChatPanel } from './ChatPanel';
import { SoundPanel } from './SoundPanel';
import { VoicePanel } from './VoicePanel';
import { CombatWindow } from './CombatWindow';
import type { TokenMoveRequest } from '@mesa-viva/protocol';

import type { FogRegion } from '@mesa-viva/protocol';
import type { SceneObstacle } from '@mesa-viva/protocol';

const tools = [
  ['map', '▧', 'Mapa'],
  ['library', '▤', 'Biblioteca'],
  ['grid', '#', 'Grid'],
  ['tokens', '●', 'Tokens'],
  ['walls', '╱', 'Paredes'],
  ['light', '✦', 'Luz'],
  ['fog', '◒', 'Névoa'],
  ['dice', '⚄', 'Dados'],
  ['chat', '☏', 'Chat'],
  ['sounds', '♫', 'Sons'],
  ['voice', '♬', 'Voz'],
  ['layers', '▱', 'Camadas'],
  ['combat', '⚔', 'Combate'],
  ['ruler', '↔', 'Régua']
] as const;

const layerLabels: Record<keyof SceneLayers, string> = { background: 'Fundo', objects: 'Objetos', grid: 'Grid', tokens: 'Tokens', effects: 'Efeitos e medidas', lighting: 'Iluminação e névoa', privateMarks: 'Marcações privadas' };
async function imageDimensions(file: File) {
  const bitmap = await createImageBitmap(file);
  const dimensions = { width: bitmap.width, height: bitmap.height };
  bitmap.close();
  return dimensions;
}

export function SceneWorkspace({ initialSceneId }: { initialSceneId: string }) {
  const [sceneId, setSceneId] = useState(initialSceneId);
  const [scene, setScene] = useState<SceneSummary | null>(null);
  const [scenes, setScenes] = useState<SceneSummary[]>([]);
  const [characters, setCharacters] = useState<CharacterSummary[]>([]);
  const [npcTemplates, setNpcTemplates] = useState<CharacterSummary[]>([]);
  const [npcTemplateId, setNpcTemplateId] = useState('');
  const [npcCount, setNpcCount] = useState(1);
  const [npcsHidden, setNpcsHidden] = useState(true);
  const [editingCharacter, setEditingCharacter] = useState<CharacterSummary | null>(null);
  const characterSheetRef = useRef<HTMLDivElement>(null);
  const [participants, setParticipants] = useState<ParticipantSummary[]>([]);
  const [assets, setAssets] = useState<LibraryAssetSummary[]>([]);
  const [activeTool, setActiveTool] = useState('map');
  const [combatOpenRequest, setCombatOpenRequest] = useState(0);
  const [pointerMode, setPointerMode] = useState<'pan' | 'select'>('pan');
  const [countMasterMovement, setCountMasterMovement] = useState(true);
  const [pendingMasterMove, setPendingMasterMove] = useState<{ tokenId: string; request: TokenMoveRequest } | null>(null);
  const [previewParticipantId, setPreviewParticipantId] = useState('');
  const [previewTokenId, setPreviewTokenId] = useState('');
  const [previewSnapshot, setPreviewSnapshot] = useState<{ key: string; scene: SceneSummary } | null>(null);
  const [previewError, setPreviewError] = useState('');
  const [obstacleKind, setObstacleKind] = useState<SceneObstacle['kind']>('wall');
  const [drawingObstacles, setDrawingObstacles] = useState(false);
  const [fogDrawMode, setFogDrawMode] = useState<FogRegion['mode'] | null>(null);
  const [lightPositioning, setLightPositioning] = useState(false);
  const [lightPoint, setLightPoint] = useState<{ x: number; y: number } | null>(null);
  const [selectedObstacleId, setSelectedObstacleId] = useState('');
  const [assetSearch, setAssetSearch] = useState('');
  const [assetCategory, setAssetCategory] = useState<'map' | 'token' | 'portrait' | 'illustration'>('map');
  const [assetName, setAssetName] = useState('');
  const [tokenCharacterId, setTokenCharacterId] = useState('');
  const [tokenName, setTokenName] = useState('');
  const [tokenControllerId, setTokenControllerId] = useState('');
  const [tokenAssetId, setTokenAssetId] = useState('');
  const [tokenFootprint, setTokenFootprint] = useState(1);
  const [tokenVisualSize, setTokenVisualSize] = useState(1);
  const [selectedTokenId, setSelectedTokenId] = useState('');
  const [calibrationCells, setCalibrationCells] = useState(1);
  const [calibrationMeters, setCalibrationMeters] = useState(1.5);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [fullscreen, setFullscreen] = useState(Boolean(document.fullscreenElement));
  const fileRef = useRef<HTMLInputElement>(null);
  const libraryFileRef = useRef<HTMLInputElement>(null);
  const socketRef = useRef<Socket | null>(null);
  const previewActive = Boolean(previewParticipantId || previewTokenId);

  useEffect(() => {
    if (previewTokenId && scene?.tokens.some(token => token.id === previewTokenId && token.controllerId)) {
      setPreviewTokenId(''); setPreviewSnapshot(null); setPreviewError('');
    }
  }, [scene, previewTokenId]);

  useEffect(() => {
    if (!scene || !previewActive) { setPreviewSnapshot(null); setPreviewError(''); return; }
    const key = JSON.stringify([scene.id, previewParticipantId, previewTokenId]);
    const params = new URLSearchParams(previewTokenId ? { tokenId: previewTokenId } : { participantId: previewParticipantId });
    let current = true;
    const controller = new AbortController();
    setPreviewError('');
    api<{ scene: SceneSummary }>(`/api/scenes/${scene.id}/${previewTokenId ? 'token-preview' : 'player-preview'}?${params}`, { signal: controller.signal }).then(result => {
      if (current) setPreviewSnapshot({ key, scene: result.scene });
    }).catch(error => { if (current) { setPreviewSnapshot(null); setPreviewError(errorMessage(error)); } });
    return () => { current = false; controller.abort(); };
  }, [scene, previewParticipantId, previewTokenId, previewActive]);

  async function obstacleRequest(method: 'POST' | 'PATCH' | 'DELETE', obstacle?: Omit<SceneObstacle, 'id'>, id?: string) {
    if (!scene) return;
    setBusy(true);
    try {
      const result = await api<{ obstacles: SceneObstacle[] }>(`/api/scenes/${scene.id}/obstacles${id ? `/${id}` : ''}`, { method, ...(obstacle ? { body: JSON.stringify(obstacle) } : {}) });
      setScene(current => current?.id === scene.id ? { ...current, obstacles: result.obstacles } : current);
      setScenes(current => current.map(item => item.id === scene.id ? { ...item, obstacles: result.obstacles } : item));
      setSelectedObstacleId(method === 'DELETE' ? '' : id ?? result.obstacles[result.obstacles.length - 1]?.id ?? '');
      setMessage('Obstáculos salvos');
    } catch (error) { setMessage(errorMessage(error)); }
    finally { setBusy(false); }
  }
  function drawObstacle(line: Pick<SceneObstacle, 'a' | 'b'>) {
    void obstacleRequest('POST', { ...line, kind: obstacleKind, open: false });
  }

  async function saveSceneVision(enabled: boolean, memoryEnabled = Boolean(scene?.vision?.memoryEnabled), manualEnabled = Boolean(scene?.vision?.manualEnabled)) {
    if (!scene) return;
    setBusy(true);
    try {
      const result = await api<{ scene: SceneSummary }>(`/api/scenes/${scene.id}/vision`, { method: 'PUT', body: JSON.stringify({ enabled, memoryEnabled, manualEnabled }) });
      setScene(result.scene); setMessage('Configuração de visão salva');
    } catch (error) { setMessage(errorMessage(error)); }
    finally { setBusy(false); }
  }
  async function clearExploration(tokenId?: string) {
    if (!scene) return;
    if (!window.confirm(tokenId ? 'Limpar a exploração deste observador? A área atualmente visível continuará revelada.' : 'Limpar a exploração de todos os observadores desta cena? As áreas atualmente visíveis continuarão reveladas.')) return;
    setBusy(true);
    try {
      await api(`/api/scenes/${scene.id}/exploration/reset`, { method: 'POST', body: JSON.stringify(tokenId ? { tokenId } : {}) });
      setMessage('Memória de exploração limpa');
    } catch (error) { setMessage(errorMessage(error)); }
    finally { setBusy(false); }
  }
  async function changeManualFog(region?: Omit<FogRegion, 'id'>, removeId?: string) {
    if (!scene) return;
    setBusy(true);
    try {
      const result = await api<{ scene: SceneSummary }>(`/api/scenes/${scene.id}/fog-regions${removeId ? `/${removeId}` : ''}`, { method: removeId ? 'DELETE' : 'POST', ...(region ? { body: JSON.stringify(region) } : {}) });
      setScene(current => current?.id === result.scene.id ? { ...current, vision: result.scene.vision! } : current);
      setScenes(current => current.map(item => item.id === result.scene.id ? { ...item, vision: result.scene.vision! } : item));
      setMessage('Névoa manual salva');
    } catch (error) { setMessage(errorMessage(error)); }
    finally { setBusy(false); }
  }
  function drawFogRegion(line: Pick<FogRegion, 'a' | 'b'>) {
    if (fogDrawMode) void changeManualFog({ ...line, mode: fogDrawMode });
  }
  async function saveObserverVision() {
    if (!scene || !selectedToken) return;
    setBusy(true);
    try {
      const result = await api<{ scene: SceneSummary }>(`/api/tokens/${selectedToken.id}/vision`, { method: 'PUT', body: JSON.stringify({ grantsVision: Boolean(selectedToken.grantsVision), rangeMeters: selectedToken.visionRangeMeters ?? 18, darkvisionMeters: selectedToken.darkvisionMeters ?? 0 }) });
      setScene(result.scene); setMessage('Permissão e alcance de visão salvos');
    } catch (error) { setMessage(errorMessage(error)); }
    finally { setBusy(false); }
  }
  async function lightingRequest(method: 'PUT' | 'POST' | 'PATCH' | 'DELETE', suffix: string, body?: unknown) {
    if (!scene) return false;
    setBusy(true);
    try {
      const result = await api<{ scene: SceneSummary }>(`/api/scenes/${scene.id}/${suffix}`, { method, ...(body ? { body: JSON.stringify(body) } : {}) });
      setScene(current => current?.id === result.scene.id ? { ...current, lighting: result.scene.lighting! } : current);
      setMessage('Iluminação salva'); return true;
    } catch (error) { setMessage(errorMessage(error)); return false; }
    finally { setBusy(false); }
  }

  useEffect(() => {
    if (editingCharacter) characterSheetRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [editingCharacter?.id]);

  useEffect(() => {
    if (!scene || activeTool !== 'tokens') return;
    let current = true;
    api<{ templates: CharacterSummary[] }>(`/api/campaigns/${scene.campaignId}/npc-templates`).then(result => { if (current) setNpcTemplates(result.templates); }).catch(error => { if (current) setMessage(errorMessage(error)); });
    return () => { current = false; };
  }, [scene?.campaignId, activeTool]);

  useEffect(() => {
    const listener = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', listener);
    return () => document.removeEventListener('fullscreenchange', listener);
  }, []);

  useEffect(() => {
    let current = true;
    // Keep campaign-scoped panels mounted while another scene is fetched.
    // Clearing scene here unmounted VoicePanel and disconnected the call.
    setLightPoint(null); setLightPositioning(false);
    api<{ scene: SceneSummary }>(`/api/scenes/${sceneId}`).then(async result => {
      if (!current) return;
      setScene(result.scene);
      const list = await api<{ scenes: SceneSummary[] }>(`/api/campaigns/${result.scene.campaignId}/scenes`);
      if (current) setScenes(list.scenes);
      const access = await api<{ characters: CharacterSummary[]; participants: ParticipantSummary[] }>(`/api/campaigns/${result.scene.campaignId}/access`);
      if (current) { setCharacters(access.characters); setParticipants(access.participants); }
    }).catch(error => { if (current) setMessage(errorMessage(error)); });
    return () => { current = false; };
  }, [sceneId]);

  useEffect(() => {
    if (!scene) return;
    const socket = io({ transports: ['websocket', 'polling'] });
    socketRef.current = socket;
    socket.on('session:ready', role => { if (role.role === 'admin') socket.emit('admin:watch', scene.campaignId); });
    socket.on('campaign:access', payload => { if (payload.campaignId === scene.campaignId) { setCharacters(payload.characters); setParticipants(payload.participants); } });
    socket.on('scene:tokens', payload => {
      if (payload.sceneId !== scene.id) return;
      setScene(current => !current || current.id !== payload.sceneId ? current : { ...current, tokens: payload.tokens, lighting: payload.lighting });
      setScenes(current => current.map(item => item.id === payload.sceneId ? { ...item, tokens: payload.tokens, lighting: payload.lighting } : item));
    });
    socket.on('scene:active', payload => {
      if (payload?.campaignId === scene.campaignId) {
        setScenes(current => current.map(item => ({ ...item, status: item.id === payload.id ? 'active' : 'prepared' })));
        if (payload.id === scene.id) setScene(payload);
      }
    });
    return () => { socket.disconnect(); socketRef.current = null; };
  }, [scene?.id, scene?.campaignId]);

  useEffect(() => {
    if (!scene || (activeTool !== 'library' && activeTool !== 'tokens')) return;
    const params = new URLSearchParams();
    if (activeTool === 'library' && assetSearch.trim()) params.set('search', assetSearch.trim());
    if (activeTool === 'library' && assetCategory) params.set('category', assetCategory);
    api<{ assets: LibraryAssetSummary[] }>(`/api/campaigns/${scene.campaignId}/library?${params}`).then(result => setAssets(result.assets)).catch(error => setMessage(errorMessage(error)));
  }, [scene?.campaignId, activeTool, assetSearch, assetCategory]);

  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(() => setMessage(''), 3500);
    return () => window.clearTimeout(timer);
  }, [message]);

  const activeScene = useMemo(() => scenes.find(item => item.status === 'active') ?? null, [scenes]);
  const selectedToken = scene?.tokens.find(token => token.id === selectedTokenId) ?? null;
  const visibleAssets = assets.filter(asset => `${asset.name} ${asset.fileName}`.toLocaleLowerCase().includes(assetSearch.toLocaleLowerCase()));
  const tokenAssets = assets.filter(asset => asset.category === 'token' || asset.category === 'portrait');
  const imageUrl = scene?.imageName ? `/api/scenes/${scene.id}/image?v=${encodeURIComponent(scene.updatedAt)}` : '';
  const previewKey = JSON.stringify([scene?.id, previewParticipantId, previewTokenId]);
  const viewportScene = previewActive ? previewSnapshot?.key === previewKey ? previewSnapshot.scene : null : scene;

  function chooseScene(id: string) {
    if (id === sceneId) return;
    window.history.replaceState(null, '', `/cenas/${id}`);
    setSceneId(id);
    setPreviewTokenId('');
  }

  function patchLayer(key: keyof SceneLayers, change: Partial<SceneLayers[typeof key]>) {
    if (!scene) return;
    setScene({ ...scene, layers: { ...scene.layers, [key]: { ...scene.layers[key], ...change } } });
  }

  async function save() {
    if (!scene) return;
    setBusy(true);
    try {
      const result = await api<{ scene: SceneSummary }>(`/api/scenes/${scene.id}`, { method: 'PATCH', body: JSON.stringify(scene) });
      setScene(result.scene);
      setScenes(current => current.map(item => item.id === result.scene.id ? result.scene : item));
      setMessage('Cena salva');
    } catch (error) { setMessage(errorMessage(error)); }
    finally { setBusy(false); }
  }

  async function activate() {
    if (!scene) return;
    setBusy(true);
    try {
      const result = await api<{ scene: SceneSummary }>(`/api/scenes/${scene.id}/activate`, { method: 'POST' });
      setScene(result.scene);
      setScenes(current => current.map(item => ({ ...item, status: item.id === result.scene.id ? 'active' : 'prepared' })));
      setMessage('Cena exibida para a sala');
    } catch (error) { setMessage(errorMessage(error)); }
    finally { setBusy(false); }
  }

  async function deleteCurrentScene() {
    if (!scene) return;
    if (scene.status === 'active') { setMessage('Ative outra cena antes de excluir a cena em exibição'); return; }
    if (!window.confirm(`Excluir a cena “${scene.name}” e todos os tokens posicionados nela?`)) return;
    setBusy(true);
    try {
      await api(`/api/scenes/${scene.id}`, { method: 'DELETE' });
      const remaining = scenes.filter(item => item.id !== scene.id);
      const next = remaining.find(item => item.status === 'active') ?? remaining[0];
      if (!next) { window.location.assign('/'); return; }
      window.history.replaceState(null, '', `/cenas/${next.id}`);
      setScenes(remaining);
      setSceneId(next.id);
      setMessage('Cena excluída');
    } catch (error) { setMessage(errorMessage(error)); }
    finally { setBusy(false); }
  }

  async function upload(file: File) {
    if (!scene) return;
    if (file.size > 25 * 1024 * 1024) { setMessage('A imagem deve ter no máximo 25 MB'); return; }
    setBusy(true);
    try {
      const size = await imageDimensions(file);
      const assetResult = await uploadAsset(file, 'map', file.name.replace(/\.[^.]+$/, ''), size);
      const result = await api<{ scene: SceneSummary }>(`/api/scenes/${scene.id}/image-asset`, { method: 'POST', body: JSON.stringify({ assetId: assetResult.id }) });
      setScene(result.scene);
      setScenes(current => current.map(item => item.id === result.scene.id ? result.scene : item));
      setMessage('Imagem do mapa atualizada');
    } catch (error) { setMessage(errorMessage(error)); }
    finally { setBusy(false); }
  }

  async function uploadAsset(file: File, category: 'map' | 'token' | 'portrait' | 'illustration', name: string, dimensions?: { width: number; height: number }) {
    const size = dimensions ?? await imageDimensions(file);
    const response = await fetch(`/api/campaigns/${scene!.campaignId}/library`, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': file.type, 'x-file-name': encodeURIComponent(file.name), 'x-asset-name': encodeURIComponent(name), 'x-asset-category': category, 'x-image-width': String(size.width), 'x-image-height': String(size.height) }, body: file });
    const result = await response.json() as { asset?: LibraryAssetSummary; error?: string };
    if (!response.ok || !result.asset) throw new ApiError(result.error ?? 'request_failed', response.status);
    setAssets(current => [result.asset!, ...current.filter(asset => asset.id !== result.asset!.id)]);
    return result.asset;
  }

  async function uploadLibraryFile(file: File) {
    if (!scene) return;
    if (file.size > 25 * 1024 * 1024) { setMessage('A imagem deve ter no máximo 25 MB'); return; }
    setBusy(true);
    try {
      await uploadAsset(file, assetCategory, assetName.trim() || file.name.replace(/\.[^.]+$/, ''));
      setAssetName(''); setMessage('Imagem adicionada à biblioteca');
    } catch (error) { setMessage(errorMessage(error)); }
    finally { setBusy(false); }
  }

  async function deleteAsset(asset: LibraryAssetSummary) {
    if (!scene || !window.confirm(`Remover “${asset.name}” da biblioteca?`)) return;
    try {
      await api(`/api/campaigns/${scene.campaignId}/library/${asset.id}`, { method: 'DELETE' });
      setAssets(current => current.filter(item => item.id !== asset.id));
      if (tokenAssetId === asset.id) setTokenAssetId('');
      setMessage('Imagem removida da biblioteca');
    } catch (error) { setMessage(errorMessage(error)); }
  }

  async function assignLibraryMap(asset: LibraryAssetSummary) {
    if (!scene) return;
    setBusy(true);
    try {
      const result = await api<{ scene: SceneSummary }>(`/api/scenes/${scene.id}/image-asset`, { method: 'POST', body: JSON.stringify({ assetId: asset.id }) });
      setScene(result.scene); setScenes(current => current.map(item => item.id === result.scene.id ? result.scene : item)); setActiveTool('map'); setMessage(`Mapa definido: ${asset.name}`);
    } catch (error) { setMessage(errorMessage(error)); }
    finally { setBusy(false); }
  }

  async function createToken() {
    if (!scene) return;
    setBusy(true);
    try {
      const chosenCharacter = characters.find(character => character.id === tokenCharacterId);
      const result = await api<{ token: SceneTokenSummary }>(`/api/scenes/${scene.id}/tokens`, { method: 'POST', body: JSON.stringify({ name: tokenName, characterId: tokenCharacterId || null, controllerId: tokenControllerId || chosenCharacter?.participantId || null, assetId: tokenAssetId || null, footprint: tokenFootprint, visualSize: tokenVisualSize }) });
      setScene(current => current ? { ...current, tokens: [...current.tokens, result.token] } : current);
      setTokenName(''); setTokenCharacterId(''); setTokenControllerId(''); setTokenAssetId(''); setMessage('Token adicionado à cena');
    } catch (error) { setMessage(errorMessage(error)); }
    finally { setBusy(false); }
  }

  async function createNpcs() {
    if (!scene || !npcTemplateId) return;
    setBusy(true);
    try {
      const result = await api<{ tokens: SceneTokenSummary[]; characters: CharacterSummary[] }>(`/api/scenes/${scene.id}/npcs`, { method: 'POST', body: JSON.stringify({ templateId: npcTemplateId, count: npcCount, hidden: npcsHidden }) });
      // The socket can deliver the same tokens before this HTTP response.
      setScene(current => current ? { ...current, tokens: [...current.tokens.filter(token => !result.tokens.some(created => created.id === token.id)), ...result.tokens] } : current);
      setCharacters(result.characters); setSelectedTokenId(result.tokens[0]?.id ?? ''); setMessage(`${result.tokens.length} NPC(s) criado(s) com fichas independentes`);
    } catch (error) { setMessage(errorMessage(error)); }
    finally { setBusy(false); }
  }

  async function updateToken(token: SceneTokenSummary, changes: Partial<SceneTokenSummary>) {
    if (!scene) return;
    const next = { ...token, ...changes };
    setScene(current => current ? { ...current, tokens: current.tokens.map(item => item.id === token.id ? next : item) } : current);
    try {
      const result = await api<{ token: SceneTokenSummary }>(`/api/tokens/${token.id}`, { method: 'PATCH', body: JSON.stringify(next) });
      setScene(current => current ? { ...current, tokens: current.tokens.map(item => item.id === token.id ? result.token : item) } : current);
      setMessage('Token atualizado');
    } catch (error) {
      setScene(current => current ? { ...current, tokens: current.tokens.map(item => item.id === token.id ? token : item) } : current);
      setMessage(errorMessage(error));
    }
  }

  async function moveToken(tokenId: string, x: number, y: number, request: TokenMoveRequest) {
    const countMovement = pendingMasterMove?.request.commandId === request.commandId || Boolean(countMasterMovement && scene?.status === 'active');
    if (countMovement && request.phase === 'commit') setPendingMasterMove({ tokenId, request });
    try {
      const result = await api<{ token: SceneTokenSummary; distance?: number; remaining?: number | null }>(`/api/tokens/${tokenId}/position`, { method: 'PATCH', body: JSON.stringify({ ...request, x, y, countMovement }) });
      setScene(current => current ? { ...current, tokens: current.tokens.map(item => item.id === tokenId ? result.token : item) } : current);
      if (countMovement && request.phase === 'commit') setPendingMasterMove(null);
      if (countMovement && result.distance !== undefined) setMessage(request.phase === 'cancel' ? 'Movimento cancelado' : `${request.phase === 'preview' ? 'Prévia' : 'Confirmado'}: ${Number(result.distance.toFixed(2))} m${result.remaining == null ? '' : ` · restante ${Number(result.remaining.toFixed(2))} m`}`);
      return true;
    } catch (error) {
      if (countMovement && request.phase === 'commit' && error instanceof ApiError && error.status < 500 && error.code !== 'invalid_response') setPendingMasterMove(null);
      setMessage(errorMessage(error)); return false;
    }
  }

  async function removeToken(tokenId: string) {
    if (!scene) return;
    try { await api(`/api/tokens/${tokenId}`, { method: 'DELETE' }); setScene(current => current ? { ...current, tokens: current.tokens.filter(item => item.id !== tokenId) } : current); }
    catch (error) { setMessage(errorMessage(error)); }
  }

  function calibrate() {
    if (!scene || calibrationCells <= 0 || calibrationMeters <= 0) return;
    setScene({ ...scene, metersPerCell: calibrationMeters / calibrationCells });
    setMessage(`Escala calibrada: ${(calibrationMeters / calibrationCells).toFixed(2)} m por célula`);
  }

  async function toggleFullscreen() {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  }

  if (!scene) return <div className="scene-workspace-loading"><div className="loading-line"/><p>{message || 'Abrindo a cena...'}</p></div>;

  return <><div className="scene-workspace">
    <header className="scene-workspace-topbar">
      <button className="scene-back" onClick={() => window.location.assign('/')}>← Campanhas</button>
      <div><small>{previewTokenId ? `Prévia do token: ${scene.tokens.find(token => token.id === previewTokenId)?.name ?? 'token'}` : previewParticipantId ? `Prévia: ${participants.find(participant => participant.id === previewParticipantId)?.displayName ?? 'jogador'}` : scene.status === 'active' ? 'Cena em exibição' : 'Editando em preparação'}</small><strong>{scene.name}</strong></div>
      <div className="scene-live-summary"><span>NA SALA</span><b>{activeScene?.name ?? 'Nenhuma cena ativa'}</b></div>
      <button className="scene-fullscreen" onClick={() => void toggleFullscreen()}>{fullscreen ? 'Sair da tela cheia' : 'Tela cheia'}</button>
    </header>

    <div className="scene-workspace-body">
      <aside className="scene-toolrail" aria-label="Ferramentas da cena">
        <div className="scene-pointer-tools" role="group" aria-label="Modo do ponteiro">
          <button type="button" className="active" aria-label={pointerMode === 'pan' ? 'Modo Mão ativo. Alternar para Cursor' : 'Modo Cursor ativo. Alternar para Mão'} title={pointerMode === 'pan' ? 'Mão: arrastar a cena. Clique para usar o Cursor' : 'Cursor: selecionar e editar. Clique para usar a Mão'} onClick={() => {
            setPointerMode(current => current === 'pan' ? 'select' : 'pan');
            if (pointerMode === 'select') { setDrawingObstacles(false); setFogDrawMode(null); setLightPositioning(false); }
          }}><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{pointerMode === 'pan' ? <path d="M8 12V6a1.5 1.5 0 0 1 3 0v5-7a1.5 1.5 0 0 1 3 0v7-5a1.5 1.5 0 0 1 3 0v6-3a1.5 1.5 0 0 1 3 0v6c0 4-2 7-6 7h-2c-2 0-3-1-4-3l-4-6a1.5 1.5 0 0 1 2.5-1.5L8 14"/> : <path d="m5 3 14 11-7 1-3 6-4-18Z"/>}</svg><small>{pointerMode === 'pan' ? 'Mão' : 'Cursor'}</small></button>
        </div>
        {tools.map(([id, icon, label]) => <button key={id} className={activeTool === id ? 'active' : ''} onClick={() => { setActiveTool(id); if (id === 'ruler') setPointerMode('select'); if (id === 'combat') setCombatOpenRequest(current => current + 1); }} title={label}><span>{icon}</span><small>{label}</small></button>)}
      </aside>

      {previewActive && !viewportScene ? <main className="scene-stage"><div className="scene-preview-loading">{previewError || 'Calculando visão do observador...'}</div></main> : imageUrl ? <SceneViewport key={`${scene.id}-${previewParticipantId}-${previewTokenId}`} scene={viewportScene ?? scene} imageUrl={imageUrl} storageKey={`mesa-viva-camera-${previewActive ? `preview-${previewParticipantId}-${previewTokenId}` : 'admin'}-${scene.id}`} panEnabled={previewActive || pointerMode === 'pan'} showObstacles={!previewActive && activeTool === 'walls'} showFogRegions={!previewActive && activeTool === 'fog'} showLights={!previewActive && activeTool === 'light'} {...(!previewActive && activeTool === 'light' && pointerMode === 'select' && lightPositioning && !busy && !scene.layers.lighting.locked ? { onMapPoint: (point: { x: number; y: number }) => { setLightPoint(point); setLightPositioning(false); } } : {})} drawShape={activeTool === 'fog' ? 'rectangle' : 'line'} selectedObstacleId={selectedObstacleId} {...(!previewActive && pointerMode === 'select' ? { onSelectObstacle: setSelectedObstacleId } : {})} {...(!previewActive && pointerMode === 'select' && activeTool === 'walls' && drawingObstacles && !busy && !scene.layers.objects.locked && scene.layers.objects.visible ? { onDrawObstacle: drawObstacle } : {})} {...(!previewActive && pointerMode === 'select' && activeTool === 'fog' && fogDrawMode && !busy && !scene.layers.lighting.locked ? { onDrawObstacle: drawFogRegion } : {})} tokens={(viewportScene ?? scene).tokens} movableTokenIds={!previewActive && pointerMode === 'select' && activeTool !== 'ruler' && !pendingMasterMove && !(activeTool === 'walls' && drawingObstacles) && !(activeTool === 'fog' && fogDrawMode) && !(activeTool === 'light' && lightPositioning) && !scene.layers.tokens.locked ? scene.tokens.filter(token => !token.locked).map(token => token.id) : []} rulerEnabled={activeTool === 'ruler' && pointerMode === 'select'} onRulerEnabledChange={enabled => { setActiveTool(enabled ? 'ruler' : 'map'); if (enabled) setPointerMode('select'); }} onMoveToken={moveToken}/> : <main className="scene-stage"><button className="scene-upload-empty" disabled={scene.layers.background.locked} onClick={() => fileRef.current?.click()}><span>＋</span><strong>{scene.layers.background.locked ? 'Desbloqueie o Fundo para enviar imagem' : 'Adicionar imagem do mapa'}</strong><small>PNG, JPEG, WebP ou GIF · até 25 MB</small></button></main>}

      <aside className="scene-inspector">
        <label className="scene-master-movement">Ao arrastar tokens<select value={countMasterMovement ? 'count' : 'free'} disabled={Boolean(previewActive || pendingMasterMove)} onChange={event => { setCountMasterMovement(event.target.value === 'count'); setPointerMode('select'); }}><option value="count">Contabilizar movimento</option><option value="free">Reposicionar livremente (sem gasto)</option></select></label>
        <p className="scene-editor-help">Use o Cursor em qualquer ferramenta. Contabilizar respeita turno, saldo e obstáculos. Em cenas preparadas, o reposicionamento é livre.</p>
        {pendingMasterMove && <button type="button" className="scene-upload-button" onClick={() => { const point = pendingMasterMove.request.path.at(-1) ?? pendingMasterMove.request.origin; void moveToken(pendingMasterMove.tokenId, point.x, point.y, pendingMasterMove.request); }}>Confirmar movimento pendente (sem repetir gasto)</button>}
        <PlayerPreviewControls scene={scene} participants={participants} participantId={previewParticipantId} tokenId={previewTokenId} error={previewError} onParticipant={id => { setPreviewParticipantId(id); setPreviewTokenId(''); setPreviewSnapshot(null); setPreviewError(''); }} onToken={id => { setPreviewTokenId(id); setPreviewParticipantId(''); setPreviewSnapshot(null); setPreviewError(''); }}/>
        <fieldset className="scene-editor-fieldset" disabled={previewActive}>
        <p className="eyebrow">Ferramenta atual</p><h2>{tools.find(item => item[0] === activeTool)?.[2]}</h2>
        {activeTool === 'dice' && !previewActive && <DicePanel key={scene.campaignId} campaignId={scene.campaignId} participants={participants} characters={characters} admin/>}
        <div hidden={activeTool !== 'chat' || previewActive}><ChatPanel key={scene.campaignId} campaignId={scene.campaignId} participants={participants} admin/></div>
        <div hidden={activeTool !== 'sounds' || previewActive}><SoundPanel key={scene.campaignId} campaignId={scene.campaignId} sceneId={scene.id} admin/></div>
        <div hidden={activeTool !== 'voice' || previewActive}><VoicePanel key={scene.campaignId} campaignId={scene.campaignId}/></div>
        {activeTool === 'combat' && !previewActive && <div className="scene-combat-launch"><p>Prepare participantes e iniciativas na janela de combate. Ao iniciar, ela permanece sobre o mapa sem bloquear as outras ferramentas.</p><button type="button" className="scene-upload-button" onClick={() => setCombatOpenRequest(current => current + 1)}>Abrir janela de combate</button><p>Minimizar não encerra o encontro. Clique novamente em Combate para reabrir.</p></div>}
        {activeTool === 'ruler' && <div className="scene-editor-help">Use o Cursor para medir e clique nos pontos do caminho. Conclua pela barra da régua ou Enter. A medição é privada e não gasta movimento. A Mão permite voltar a arrastar a cena.</div>}
        {activeTool === 'map' ? <>
          <button className="scene-upload-button" disabled={busy || scene.layers.background.locked} title={scene.layers.background.locked ? 'Desbloqueie a camada Fundo para alterar a imagem' : undefined} onClick={() => fileRef.current?.click()}>{scene.layers.background.locked ? 'Fundo bloqueado' : scene.imageName ? 'Trocar imagem' : 'Enviar imagem'}</button>
          <input ref={fileRef} hidden type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={event => { const file = event.target.files?.[0]; if (file) void upload(file); event.target.value = ''; }}/>
          {scene.imageName && <p className="scene-file-name">{scene.imageName}</p>}
        </> : null}
        {activeTool === 'library' && <div className="scene-editor-section">
          <p className="scene-editor-help">Mapas, tokens, retratos e ilustrações reutilizáveis nesta campanha.</p>
          <label>Categoria<select value={assetCategory} onChange={event => setAssetCategory(event.target.value as typeof assetCategory)}><option value="map">Mapas</option><option value="token">Tokens</option><option value="portrait">Retratos</option><option value="illustration">Ilustrações</option></select></label>
          <label>Nome<input value={assetName} onChange={event => setAssetName(event.target.value)} placeholder="Nome da imagem"/></label>
          <button className="scene-upload-button" disabled={busy} onClick={() => libraryFileRef.current?.click()}>Adicionar à biblioteca</button>
          <input ref={libraryFileRef} hidden type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={event => { const file = event.target.files?.[0]; if (file) void uploadLibraryFile(file); event.target.value = ''; }}/>
          <label>Buscar<input value={assetSearch} onChange={event => setAssetSearch(event.target.value)} placeholder="Nome do arquivo"/></label>
          <div className="scene-asset-list">{visibleAssets.map(asset => <article key={asset.id} className="scene-asset-card"><img src={`/api/library/${asset.id}/image`} alt=""/><div><strong>{asset.name}</strong><small>{asset.category} · {asset.fileName}</small>{asset.category === 'map' && <button disabled={scene.layers.background.locked} title={scene.layers.background.locked ? 'Desbloqueie a camada Fundo' : undefined} onClick={() => void assignLibraryMap(asset)}>Usar nesta cena</button>}</div><button className="scene-delete-button" title={`Remover ${asset.name}`} onClick={() => void deleteAsset(asset)}>×</button></article>)}{visibleAssets.length === 0 && <p className="scene-editor-help">Nenhuma imagem nesta categoria.</p>}</div>
        </div>}
        {activeTool === 'grid' && <div className="scene-editor-section scene-inspector-fields">
          <label>Tipo<select disabled={scene.layers.grid.locked} value={scene.gridKind} onChange={event => setScene({ ...scene, gridKind: event.target.value as SceneSummary['gridKind'] })}><option value="square">Quadrado</option><option value="hex-pointy">Hex vertical</option><option value="hex-flat">Hex horizontal</option><option value="none">Sem grid</option></select></label>
          <label>Tamanho da célula (px)<input disabled={scene.layers.grid.locked} type="number" min="16" max="256" value={scene.gridSize} onChange={event => setScene({ ...scene, gridSize: Number(event.target.value) })}/></label>
          <div className="scene-field-pair"><label>Deslocamento X<input disabled={scene.layers.grid.locked} type="number" value={scene.gridOffsetX} onChange={event => setScene({ ...scene, gridOffsetX: Number(event.target.value) })}/></label><label>Deslocamento Y<input disabled={scene.layers.grid.locked} type="number" value={scene.gridOffsetY} onChange={event => setScene({ ...scene, gridOffsetY: Number(event.target.value) })}/></label></div>
          <label>Cor<input disabled={scene.layers.grid.locked} type="color" value={scene.gridColor} onChange={event => setScene({ ...scene, gridColor: event.target.value })}/></label>
          <label>Opacidade · {Math.round(scene.gridOpacity * 100)}%<input disabled={scene.layers.grid.locked} type="range" min="0.05" max="1" step="0.05" value={scene.gridOpacity} onChange={event => setScene({ ...scene, gridOpacity: Number(event.target.value) })}/></label>
          <label>Espessura<input disabled={scene.layers.grid.locked} type="number" min="0.5" max="8" step="0.5" value={scene.gridThickness} onChange={event => setScene({ ...scene, gridThickness: Number(event.target.value) })}/></label>
          <label>Metros por célula<input disabled={scene.layers.grid.locked} type="number" min="0.1" step="0.1" value={scene.metersPerCell} onChange={event => setScene({ ...scene, metersPerCell: Number(event.target.value) })}/></label>
          <label className="workspace-snap"><input disabled={scene.layers.grid.locked} type="checkbox" checked={scene.snapEnabled} onChange={event => setScene({ ...scene, snapEnabled: event.target.checked })}/> Encaixar tokens no grid</label>
          <div className="scene-calibrate"><strong>Calibrar por distância conhecida</strong><p>Informe quantas células cobrem uma distância do mapa.</p><div className="scene-field-pair"><label>Células<input type="number" min="0.1" step="0.1" value={calibrationCells} onChange={event => setCalibrationCells(Number(event.target.value))}/></label><label>Metros<input type="number" min="0.1" step="0.1" value={calibrationMeters} onChange={event => setCalibrationMeters(Number(event.target.value))}/></label></div><button className="scene-upload-button" disabled={scene.layers.grid.locked} onClick={calibrate}>Aplicar escala</button></div>
          {scene.layers.grid.locked && <p className="scene-editor-help">Camada Grid bloqueada. Desbloqueie e salve para editar.</p>}
        </div>}
        {activeTool === 'tokens' && <><fieldset className="scene-editor-fieldset" disabled={scene.layers.tokens.locked}><div className="scene-editor-section">
          <section className="npc-scene-create"><strong>Criar NPCs de um modelo</strong><label>Modelo<select value={npcTemplateId} onChange={event => setNpcTemplateId(event.target.value)}><option value="">Selecione um modelo</option>{npcTemplates.map(template => <option key={template.id} value={template.id}>{template.name}</option>)}</select></label><label>Quantidade<input type="number" min="1" max="20" step="1" value={npcCount} onChange={event => setNpcCount(Number(event.target.value))}/></label><label className="workspace-snap"><input type="checkbox" checked={npcsHidden} onChange={event => setNpcsHidden(event.target.checked)}/> Ocultos dos jogadores</label><button type="button" className="scene-upload-button" disabled={busy || !npcTemplateId || !Number.isInteger(npcCount) || npcCount < 1 || npcCount > 20} onClick={() => void createNpcs()}>Criar cópias na cena</button>{npcTemplates.length === 0 && <p className="scene-editor-help">Crie um modelo em Campanhas → Modelos de NPC.</p>}</section>
          <p className="scene-editor-help">Posição lógica e tamanho visual são independentes. Tokens ocultos só aparecem para o mestre.</p>
          <label>Personagem<select value={tokenCharacterId} onChange={event => { const id = event.target.value; setTokenCharacterId(id); const character = characters.find(item => item.id === id); if (character) { setTokenName(character.name); setTokenControllerId(character.participantId ?? ''); } }}><option value="">Token livre / NPC</option>{characters.map(character => <option key={character.id} value={character.id}>{character.name}</option>)}</select></label>
          <label>Nome do token<input value={tokenName} onChange={event => setTokenName(event.target.value)} placeholder="Ex.: Guarda da ponte"/></label>
          <label>Controlado por<select value={tokenControllerId} onChange={event => setTokenControllerId(event.target.value)}><option value="">Mestre</option>{participants.map(person => <option key={person.id} value={person.id}>{person.displayName}</option>)}</select></label>
          <label>Imagem<select value={tokenAssetId} onChange={event => setTokenAssetId(event.target.value)}><option value="">Retrato da ficha ou iniciais do nome</option>{tokenAssets.map(asset => <option key={asset.id} value={asset.id}>{asset.name}</option>)}</select></label>
          <div className="scene-field-pair"><label>Ocupação (células)<input type="number" min="1" max="20" step="1" value={tokenFootprint} onChange={event => setTokenFootprint(Number(event.target.value))}/></label><label>Tamanho visual<input type="number" min="0.5" max="5" step="0.25" value={tokenVisualSize} onChange={event => setTokenVisualSize(Number(event.target.value))}/></label></div>
          <button className="scene-upload-button" disabled={busy || !tokenName.trim()} onClick={() => void createToken()}>Adicionar token</button>
          <div className="scene-token-list">{scene.tokens.map(token => <button key={token.id} className={selectedTokenId === token.id ? 'selected' : ''} onClick={() => setSelectedTokenId(token.id)}><span>{token.hidden ? '◌' : '●'}</span><strong>{token.name}</strong><small>{token.locked ? 'Bloqueado' : 'Editável'}</small></button>)}</div>
          {selectedToken && <div className="scene-token-editor">
            <strong>Editar: {selectedToken.name}</strong>
            {selectedToken.characterId && characters.some(character => character.id === selectedToken.characterId) && <button type="button" className="scene-upload-button" onClick={() => setEditingCharacter(characters.find(character => character.id === selectedToken.characterId)!)}>Abrir ficha abaixo da cena</button>}
            <label>Nome<input disabled={selectedToken.locked} value={selectedToken.name} onChange={event => setScene({ ...scene, tokens: scene.tokens.map(token => token.id === selectedToken.id ? { ...token, name: event.target.value } : token) })}/></label>
            <label>Controlado por<select disabled={selectedToken.locked} value={selectedToken.controllerId ?? ''} onChange={event => void updateToken(selectedToken, { controllerId: event.target.value || null })}><option value="">Mestre</option>{participants.map(person => <option key={person.id} value={person.id}>{person.displayName}</option>)}</select></label>
            <label>Imagem<select disabled={selectedToken.locked} value={selectedToken.assetId ?? ''} onChange={event => void updateToken(selectedToken, { assetId: event.target.value || null })}><option value="">Iniciais do nome</option>{tokenAssets.map(asset => <option key={asset.id} value={asset.id}>{asset.name}</option>)}</select></label>
            <div className="scene-field-pair"><label>Ocupação<input disabled={selectedToken.locked} type="number" min="1" max="20" step="1" value={selectedToken.footprint} onChange={event => setScene({ ...scene, tokens: scene.tokens.map(token => token.id === selectedToken.id ? { ...token, footprint: Number(event.target.value) } : token) })}/></label><label>Tamanho visual<input disabled={selectedToken.locked} type="number" min="0.5" max="5" step="0.25" value={selectedToken.visualSize} onChange={event => setScene({ ...scene, tokens: scene.tokens.map(token => token.id === selectedToken.id ? { ...token, visualSize: Number(event.target.value) } : token) })}/></label></div>
            <label>Rotação<input disabled={selectedToken.locked} type="number" value={selectedToken.rotation} onChange={event => setScene({ ...scene, tokens: scene.tokens.map(token => token.id === selectedToken.id ? { ...token, rotation: Number(event.target.value) } : token) })}/></label>
            <label className="workspace-snap"><input disabled={selectedToken.locked} type="checkbox" checked={selectedToken.hidden} onChange={event => void updateToken(selectedToken, { hidden: event.target.checked })}/> Oculto dos jogadores</label>
            <label className="workspace-snap"><input type="checkbox" checked={selectedToken.locked} onChange={event => void updateToken(selectedToken, { locked: event.target.checked })}/> Bloquear movimentação</label>
            <button className="scene-upload-button" disabled={selectedToken.locked} onClick={() => void updateToken(selectedToken, { name: selectedToken.name, footprint: selectedToken.footprint, visualSize: selectedToken.visualSize, rotation: selectedToken.rotation })}>Salvar token</button>
            <button className="scene-delete-token" disabled={selectedToken.locked} onClick={() => void removeToken(selectedToken.id)}>Remover token</button>
          </div>}
        </div></fieldset>{scene.layers.tokens.locked && <p className="scene-editor-help">Camada Tokens bloqueada. Desbloqueie e salve no painel Camadas.</p>}</>}
        {activeTool === 'walls' && <ObstacleEditor scene={scene} kind={obstacleKind} drawing={drawingObstacles} selectedId={selectedObstacleId} busy={busy} onKind={setObstacleKind} onDrawing={drawing => { setPointerMode('select'); setDrawingObstacles(drawing); }} onSelect={setSelectedObstacleId} onUpdate={obstacle => void obstacleRequest('PATCH', obstacle, obstacle.id)} onDelete={id => void obstacleRequest('DELETE', undefined, id)}/>}
        {activeTool === 'fog' && <div className="scene-vision-settings"><ManualFogEditor scene={scene} busy={busy} mode={fogDrawMode} onEnabled={enabled => void saveSceneVision(Boolean(scene.vision?.enabled), Boolean(scene.vision?.memoryEnabled), enabled)} onMode={mode => { setPointerMode('select'); setFogDrawMode(mode); }} onRemove={id => void changeManualFog(undefined, id)}/><label className="workspace-snap"><input type="checkbox" disabled={busy || scene.layers.lighting.locked} checked={Boolean(scene.vision?.enabled)} onChange={event => void saveSceneVision(event.target.checked)}/> Visão individual</label><label className="workspace-snap"><input type="checkbox" disabled={busy || scene.layers.lighting.locked} checked={Boolean(scene.vision?.memoryEnabled)} onChange={event => void saveSceneVision(Boolean(scene.vision?.enabled), event.target.checked)}/> Memorizar áreas exploradas</label><p className="scene-editor-help">Áreas exploradas ficam escurecidas. A memória é individual por observador e não mostra criaturas fora da visão atual.</p><p className="scene-editor-help">Cada jogador vê pelo observador autorizado. Sem observador, o mapa fica oculto. Paredes e portas fechadas bloqueiam visão; janelas permitem ver.</p><label>Token observador<select value={selectedTokenId} onChange={event => setSelectedTokenId(event.target.value)}><option value="">Selecione um token</option>{scene.tokens.map(token => <option key={token.id} value={token.id}>{token.name}</option>)}</select></label>{selectedToken && <><label className="workspace-snap"><input type="checkbox" disabled={busy || scene.layers.lighting.locked} checked={Boolean(selectedToken.grantsVision)} onChange={event => setScene(current => current ? { ...current, tokens: current.tokens.map(token => token.id === selectedToken.id ? { ...token, grantsVision: event.target.checked } : token) } : current)}/> Autorizar visão por este token</label><label>Alcance (m)<input type="number" min="0.1" max="1000" step="0.5" disabled={busy || scene.layers.lighting.locked} value={selectedToken.visionRangeMeters ?? 18} onChange={event => setScene(current => current ? { ...current, tokens: current.tokens.map(token => token.id === selectedToken.id ? { ...token, visionRangeMeters: Number(event.target.value) } : token) } : current)}/></label><label>Visão no escuro (m; 0 desliga)<input type="number" min="0" max="1000" step="0.5" disabled={busy || scene.layers.lighting.locked} value={selectedToken.darkvisionMeters ?? 0} onChange={event => setScene(current => current ? { ...current, tokens: current.tokens.map(token => token.id === selectedToken.id ? { ...token, darkvisionMeters: Number(event.target.value) } : token) } : current)}/></label><button type="button" className="scene-upload-button" disabled={busy || scene.layers.lighting.locked} onClick={() => void saveObserverVision()}>Salvar visão do token</button><button type="button" className="scene-delete-token" disabled={busy || scene.layers.lighting.locked} onClick={() => void clearExploration(selectedToken.id)}>Limpar exploração deste observador</button>{!selectedToken.controllerId && <p className="scene-editor-help">Atribua o controle deste token a um jogador na ferramenta Tokens.</p>}</>}<button type="button" className="scene-delete-token" disabled={busy || scene.layers.lighting.locked} onClick={() => void clearExploration()}>Limpar exploração da cena</button>{scene.layers.lighting.locked && <p className="scene-editor-help">Desbloqueie Iluminação e névoa e salve para alterar a visão.</p>}<p className="scene-editor-help">O personagem principal recebe visão por padrão ao criar seu token. Familiares e invocações precisam de autorização explícita.</p></div>}
        {activeTool === 'light' && <LightingEditor key={scene.id} scene={scene} busy={busy} pickedPoint={lightPoint} positioning={lightPositioning} onPositioning={enabled => { setLightPositioning(enabled); if (enabled) setPointerMode('select'); }} onAmbient={ambient => void lightingRequest('PUT', 'lighting', { ambient })} onSave={source => lightingRequest(source.id ? 'PATCH' : 'POST', source.id ? `lights/${source.id}` : 'lights', source)} onDelete={id => void lightingRequest('DELETE', `lights/${id}`)}/>}
        {(activeTool === 'map' || activeTool === 'library') && <div className="scene-inspector-fields"><label>Nome da cena<input value={scene.name} onChange={event => setScene({ ...scene, name: event.target.value })}/></label></div>}
        {activeTool === 'layers' && <div className="scene-layer-panel"><div><strong>Camadas</strong><small>Estado salvo nesta cena</small></div><p className="scene-layer-help">O olho mostra ou oculta. O cadeado bloqueia alterações: Fundo protege a imagem, Grid suas configurações e Tokens criação, edição e movimento. Salve para aplicar.</p>{(Object.keys(layerLabels) as Array<keyof SceneLayers>).map(key => <div className="scene-layer-row" key={key}><button className={scene.layers[key].visible ? 'visible' : ''} onClick={() => patchLayer(key, { visible: !scene.layers[key].visible })} title={scene.layers[key].visible ? 'Ocultar camada' : 'Mostrar camada'} aria-label={`${scene.layers[key].visible ? 'Ocultar' : 'Mostrar'} ${layerLabels[key]}`}>{scene.layers[key].visible ? '◉' : '○'}</button><span>{layerLabels[key]}</span><button className={scene.layers[key].locked ? 'locked' : ''} onClick={() => patchLayer(key, { locked: !scene.layers[key].locked })} title={scene.layers[key].locked ? 'Desbloquear camada' : 'Bloquear camada'} aria-label={`${scene.layers[key].locked ? 'Desbloquear' : 'Bloquear'} ${layerLabels[key]}`}>{scene.layers[key].locked ? '🔒' : '🔓'}</button></div>)}</div>}
        <button className="scene-save" disabled={busy} onClick={() => void save()}>Salvar alterações</button>
        <button className="scene-activate" disabled={busy || scene.status === 'active'} onClick={() => void activate()}>{scene.status === 'active' ? 'Cena já está na sala' : 'Ativar na sala'}</button>
        <button className="scene-delete" disabled={busy || scene.status === 'active'} title={scene.status === 'active' ? 'Ative outra cena antes de excluir esta' : `Excluir ${scene.name}`} onClick={() => void deleteCurrentScene()}>Excluir cena</button>
        </fieldset>
      </aside>
    </div>

    <nav className="scene-switcher" aria-label="Cenas da campanha">
      <div className="scene-switcher-label"><span>CENAS</span><small>Edite sem alterar o que está na sala</small></div>
      <div className="scene-switcher-list">{scenes.map(item => <button key={item.id} className={`${item.id === scene.id ? 'editing' : ''} ${item.status === 'active' ? 'live' : ''}`} onClick={() => chooseScene(item.id)}><span className="scene-thumb">{item.imageName ? '▧' : '◇'}</span><span><strong>{item.name}</strong><small>{item.status === 'active' ? 'EM EXIBIÇÃO' : item.id === scene.id ? 'EDITANDO' : 'PREPARADA'}</small></span></button>)}</div>
    </nav>
    <CombatWindow key={scene.id} scene={scene} openRequest={combatOpenRequest} blocked={previewActive}/>
    {message && <div className="toast"><span>✓</span>{message}</div>}
  </div>{editingCharacter && <div className="scene-character-sheet" ref={characterSheetRef}><CharacterSheetDialog key={editingCharacter.id} character={editingCharacter} onClose={() => setEditingCharacter(null)}/></div>}</>;
}
