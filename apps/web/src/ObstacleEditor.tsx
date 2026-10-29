import type { SceneObstacle, SceneSummary } from '@mesa-viva/protocol';
const labels = { wall: 'Parede', door: 'Porta', window: 'Janela' };
export function ObstacleEditor({ scene, kind, drawing, selectedId, busy, onKind, onDrawing, onSelect, onUpdate, onDelete }: {
  scene: SceneSummary; kind: SceneObstacle['kind']; drawing: boolean; selectedId: string; busy: boolean;
  onKind: (kind: SceneObstacle['kind']) => void; onDrawing: (value: boolean) => void; onSelect: (id: string) => void;
  onUpdate: (obstacle: SceneObstacle) => void; onDelete: (id: string) => void;
}) {
  const selected = scene.obstacles?.find(obstacle => obstacle.id === selectedId);
  return <div className="scene-editor-section obstacle-editor"><p className="scene-editor-help">Escolha o tipo e clique em dois pontos do mapa. Esc cancela o segmento. Use a roda para zoom e o botão do meio para mover a câmera. Cada alteração é salva imediatamente.</p>
    <fieldset className="scene-editor-fieldset" disabled={busy || scene.layers.objects.locked}>
      <label>Tipo<select value={kind} onChange={event => onKind(event.target.value as SceneObstacle['kind'])}><option value="wall">Parede</option><option value="door">Porta</option><option value="window">Janela</option></select></label>
      <button type="button" className="scene-upload-button" onClick={() => onDrawing(!drawing)}>{drawing ? 'Parar de desenhar / selecionar' : 'Desenhar segmentos'}</button>
      <p className="scene-editor-help">Crie um vão entre as paredes para encaixar a porta ou janela. O mestre pode mover tokens através dos obstáculos.</p>
      <div className="scene-token-list">{(scene.obstacles ?? []).map((obstacle, index) => <button type="button" key={obstacle.id} className={selectedId === obstacle.id ? 'selected' : ''} onClick={() => { onDrawing(false); onSelect(obstacle.id); }}><span>╱</span><strong>{labels[obstacle.kind]} {index + 1}</strong><small>{obstacle.kind !== 'wall' ? obstacle.open ? 'Aberta' : 'Fechada' : ''}</small></button>)}</div>
      {selected && <div className="scene-token-editor"><strong>{labels[selected.kind]} selecionada</strong><label>Tipo<select value={selected.kind} onChange={event => onUpdate({ ...selected, kind: event.target.value as SceneObstacle['kind'], open: false })}>{Object.entries(labels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        {selected.kind !== 'wall' && <button type="button" className="scene-upload-button" onClick={() => onUpdate({ ...selected, open: !selected.open })}>{selected.open ? 'Fechar' : 'Abrir'} {selected.kind === 'door' ? 'porta' : 'janela'}</button>}
        <button type="button" className="scene-delete-token" onClick={() => onDelete(selected.id)}>Remover segmento</button>
      </div>}
    </fieldset>
    {scene.layers.objects.locked && <p className="scene-editor-help">Desbloqueie a camada Objetos e salve para editar os obstáculos.</p>}
    {!scene.layers.objects.visible && <p className="scene-editor-help">Ative a visibilidade de Objetos para ver e desenhar os segmentos.</p>}
  </div>;
}
