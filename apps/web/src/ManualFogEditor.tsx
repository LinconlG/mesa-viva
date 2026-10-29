import type { FogRegion, SceneSummary } from '@mesa-viva/protocol';

export function ManualFogEditor({ scene, busy, mode, onEnabled, onMode, onRemove }: { scene: SceneSummary; busy: boolean; mode: FogRegion['mode'] | null; onEnabled: (enabled: boolean) => void; onMode: (mode: FogRegion['mode'] | null) => void; onRemove: (id: string) => void }) {
  const regions = scene.vision?.regions ?? [];
  return <section className="manual-fog-editor">
    <h3>Névoa manual</h3>
    <label className="workspace-snap"><input type="checkbox" disabled={busy || scene.layers.lighting.locked} checked={Boolean(scene.vision?.manualEnabled)} onChange={event => onEnabled(event.target.checked)}/> Ativar névoa manual</label>
    <p className="scene-editor-help">Clique em dois cantos opostos para marcar um retângulo. A região mais recente prevalece. Você pode usar a névoa manual sozinha ou sobre a visão individual.</p>
    <fieldset className="scene-editor-fieldset" disabled={busy || scene.layers.lighting.locked}>
      <div className="manual-fog-actions"><button type="button" className="scene-upload-button" aria-pressed={mode === 'reveal'} onClick={() => onMode(mode === 'reveal' ? null : 'reveal')}>{mode === 'reveal' ? 'Parar de revelar' : 'Revelar área'}</button><button type="button" className="scene-delete-token" aria-pressed={mode === 'hide'} onClick={() => onMode(mode === 'hide' ? null : 'hide')}>{mode === 'hide' ? 'Parar de ocultar' : 'Ocultar área'}</button></div>
      {!scene.vision?.manualEnabled && <p className="scene-editor-help">As regiões podem ser preparadas agora. Ative a névoa manual para aplicá-las aos jogadores.</p>}
      {mode && <p className="scene-editor-help">Marcando área para {mode === 'reveal' ? 'revelar' : 'ocultar'}. Esc cancela o retângulo. Use Mão para mover a cena.</p>}
      <div className="scene-token-list">{regions.map((region, index) => <div className="manual-fog-region" key={region.id}><span>{index + 1}. {region.mode === 'reveal' ? 'Revelar' : 'Ocultar'}</span><button type="button" onClick={() => onRemove(region.id)} aria-label={`Remover região ${index + 1}`}>Remover</button></div>)}</div>
      {regions.length > 0 && <button type="button" className="scene-upload-button" onClick={() => onRemove(regions[regions.length - 1]!.id)}>Desfazer última região</button>}
    </fieldset>
  </section>;
}
