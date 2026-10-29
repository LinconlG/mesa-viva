import type { DiceRoll } from '@mesa-viva/protocol';

export function DiceResult({ roll }: { roll: DiceRoll }) {
  if (roll.effectText !== undefined) return <section className="dice-result-damage"><h4>Efeito · sem rolagem de dano</h4><p style={{ whiteSpace: 'pre-wrap' }}>{roll.effectText || 'Consulte a descrição da magia.'}</p></section>;
  if (roll.additionalAttacks?.length) return <div>{[roll, ...roll.additionalAttacks].map((result, index) => <section key={index}><h4>Ataque / raio {index + 1}</h4><DiceResult roll={{ ...roll, ...result, additionalAttacks: [] }}/></section>)}</div>;
  const attack = roll.attackResult; const damage = roll.damageResult;
  if (!attack || !damage) return <><p><span>{roll.expression}</span><b>{roll.total}</b></p><div className="dice-breakdown">{roll.breakdown}</div></>;
  return <div className="dice-attack-results">
    <section className={'dice-result-hit' + (attack.critical ? ' is-critical' : '') + (attack.automaticMiss ? ' is-miss' : '')} aria-label="Resultado de acerto">
      <h4>Acerto</h4><output>{roll.total}</output>
      <strong>{attack.automaticMiss ? '1 natural · erro automático' : attack.critical ? 'Acerto crítico!' : `d20 natural: ${attack.natural}`}</strong>
      <code>{roll.expression}</code><div className="dice-breakdown">{roll.breakdown}</div>
      {!attack.automaticMiss && !attack.critical && <small>Compare o total com a CA do alvo.</small>}
    </section>
    <section className={'dice-result-damage' + (attack.automaticMiss ? ' is-miss' : '')} aria-label="Resultado de dano">
      <h4>{attack.automaticMiss ? 'Dano descartado' : attack.critical ? 'Dano crítico' : 'Dano preparado'}</h4><output>{damage.total}</output>
      <small>{damage.label}</small><code>{damage.expression}</code><div className="dice-breakdown">{damage.breakdown}</div>
      <small>{attack.automaticMiss ? 'Não aplicar: o ataque errou.' : attack.critical ? 'Dados dobrados; bônus fixos somados uma vez.' : 'Aplicar somente se o ataque acertar.'}</small>
    </section>
  </div>;
}
