import type { ParticipantSummary, SceneSummary } from '@mesa-viva/protocol';

export function PlayerPreviewControls({ scene, participants, participantId, tokenId, error, onParticipant, onToken }: {
  scene: SceneSummary; participants: ParticipantSummary[]; participantId: string; tokenId: string; error: string;
  onParticipant: (id: string) => void; onToken: (id: string) => void;
}) {
  const npcTokens = scene.tokens.filter(token => !token.controllerId);
  return <section className="player-preview-controls">
    <h3>Prévia de visão</h3>
    <label>Ver como jogador<select value={participantId} onChange={event => onParticipant(event.target.value)}><option value="">Sem jogador selecionado</option>{participants.map(participant => <option key={participant.id} value={participant.id}>{participant.displayName}</option>)}</select></label>
    <label>Ver pelos olhos de um NPC<select value={tokenId} onChange={event => onToken(event.target.value)}><option value="">Sem NPC selecionado</option>{tokenId && !scene.tokens.some(token => token.id === tokenId) && <option value={tokenId}>Token removido da cena</option>}{npcTokens.map(token => <option key={token.id} value={token.id}>{token.name}{token.hidden ? ' (oculto)' : ''}</option>)}</select></label>
    {participantId && <p className="scene-editor-help">Usando o observador escolhido pelo jogador.</p>}
    {tokenId && <p className="scene-editor-help">Visão individual pelos olhos do token, inclusive NPC sem dono ou oculto. Usa alcance, visão no escuro, luz e paredes. Não aplica memória ou revelações manuais e não muda a visão dos jogadores.</p>}
    {(participantId || tokenId) && <>
      <p className="scene-editor-help">{scene.status === 'active' ? 'A cena está em exibição na sala.' : 'Esta cena continua em preparação.'} Para editar, volte à visão do mestre.</p>
      {error && <p className="preview-error" role="alert">{error}</p>}
      <button type="button" className="scene-upload-button" onClick={() => onParticipant('')}>Voltar à visão do mestre</button>
    </>}
    {!participants.length && <p className="scene-editor-help">Aprove um participante na campanha para conferir a visão dele.</p>}
  </section>;
}
