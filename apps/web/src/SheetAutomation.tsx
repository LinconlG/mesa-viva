import type { CharacterSheet } from '@mesa-viva/protocol';
export const defaultAutomation: NonNullable<CharacterSheet['automation']> = { initiativeBonus: 0, proficiencyBonus: 0, armor: 'manual', armorBase: 10, shield: 0, armorBonus: 0, skillBonuses: {}, saveBonuses: {}, passiveBonuses: { perception: 0, investigation: 0, insight: 0 } };
export function SheetAutomation({ sheet, onChange }: { sheet: CharacterSheet; onChange: (value: NonNullable<CharacterSheet['automation']>) => void }) {
  const a = sheet.automation ?? defaultAutomation;
  const edit = (change: Partial<typeof a>) => onChange({ ...a, ...change });
  return <details className="sheet-action-card"><summary>Cálculos automáticos · armadura e bônus adicionais</summary><div className="sheet-action-content">
    <p>Atributos e nível atualizam proficiência, perícias, resistências, iniciativa, valores passivos e ataques. Informe apenas bônus extras abaixo. Salve para atualizar as demais telas.</p>
    <div className="sheet-action-fields">
      <label>Bônus extra de proficiência<input type="number" value={a.proficiencyBonus} onChange={e => edit({ proficiencyBonus: Number(e.target.value) })}/></label>
      <label>Bônus extra de iniciativa<input type="number" value={a.initiativeBonus} onChange={e => edit({ initiativeBonus: Number(e.target.value) })}/></label>
      <label>Cálculo da CA<select value={a.armor} onChange={e => edit({ armor: e.target.value as typeof a.armor })}><option value="manual">CA manual / regra especial</option><option value="unarmored">Sem armadura · 10 + DES</option><option value="light">Armadura leve · base + DES</option><option value="medium">Armadura média · base + DES (máximo +2)</option><option value="heavy">Armadura pesada · somente base</option><option value="monk">Monge · 10 + DES + SAB, sem escudo</option><option value="barbarian">Bárbaro · 10 + DES + CON</option></select></label>
      {a.armor !== 'manual' && <>{['light', 'medium', 'heavy'].includes(a.armor) && <label>CA base da armadura<input type="number" min="0" max="99" value={a.armorBase} onChange={e => edit({ armorBase: Number(e.target.value) })}/></label>}{a.armor !== 'monk' && <label>Bônus do escudo equipado (normal: 2)<input type="number" min="0" max="99" value={a.shield} onChange={e => edit({ shield: Number(e.target.value) })}/></label>}<label>Outros bônus de CA<input type="number" value={a.armorBonus} onChange={e => edit({ armorBonus: Number(e.target.value) })}/></label></>}
      {(['perception', 'investigation', 'insight'] as const).map((key, i) => <label key={key}>Bônus passivo de {['Percepção', 'Investigação', 'Intuição'][i]}<input type="number" value={a.passiveBonuses[key]} onChange={e => edit({ passiveBonuses: { ...a.passiveBonuses, [key]: Number(e.target.value) } })}/></label>)}
    </div><output>CA {sheet.armorClass} · iniciativa {sheet.initiative >= 0 ? '+' : ''}{sheet.initiative} · passivos: Percepção {sheet.passivePerception}, Investigação {sheet.passiveInvestigation}, Intuição {sheet.passiveInsight}</output>
    <small>A CA manual existente é preservada. Selecione a regra de armadura para automatizá-la; o texto do inventário não equipa uma armadura automaticamente.</small>
  </div></details>;
}
