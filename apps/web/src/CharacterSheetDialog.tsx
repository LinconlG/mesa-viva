import { useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import type { AbilityKey, CharacterSheet, CharacterSummary, SkillKey } from '@mesa-viva/protocol';
import { api, errorMessage } from './api';
import './character-sheet.css';
import { deriveSheet } from '@mesa-viva/domain';
import { SheetAutomation, defaultAutomation } from './SheetAutomation';
import { SpellSheet } from './SpellSheet';
import { CombatAttacks } from './AttackEditor';
import { InventorySheet, ResourceSheet } from './InventorySheet';
import { CharacterPortrait } from './CharacterPortrait';

const abilities: Array<[AbilityKey, string]> = [['strength', 'Força'], ['dexterity', 'Destreza'], ['constitution', 'Constituição'], ['intelligence', 'Inteligência'], ['wisdom', 'Sabedoria'], ['charisma', 'Carisma']];
const skills: Array<[SkillKey, string, AbilityKey]> = [
  ['acrobatics', 'Acrobacia', 'dexterity'], ['animalHandling', 'Adestrar Animais', 'wisdom'], ['arcana', 'Arcanismo', 'intelligence'], ['athletics', 'Atletismo', 'strength'], ['deception', 'Enganação', 'charisma'], ['history', 'História', 'intelligence'], ['insight', 'Intuição', 'wisdom'], ['intimidation', 'Intimidação', 'charisma'], ['investigation', 'Investigação', 'intelligence'], ['medicine', 'Medicina', 'wisdom'], ['nature', 'Natureza', 'intelligence'], ['perception', 'Percepção', 'wisdom'], ['performance', 'Atuação', 'charisma'], ['persuasion', 'Persuasão', 'charisma'], ['religion', 'Religião', 'intelligence'], ['sleightOfHand', 'Prestidigitação', 'dexterity'], ['stealth', 'Furtividade', 'dexterity'], ['survival', 'Sobrevivência', 'wisdom']
];
const emptySheet: CharacterSheet = {
  automation: defaultAutomation,
  inventory: [], resources: [], combatAttacks: [],
  age: '', height: '', weight: '', eyes: '', skin: '', hair: '', attackRows: Array.from({ length: 3 }, () => ({ name: '', bonus: '', damageType: '' })), allies: '', organizationSymbol: '', treasure: '', additionalFeatures: '',
  playerName: '', species: '', background: '', className: '', subclass: '', alignment: '', level: 1, experience: 0, inspiration: false, proficiencyBonus: 2,
  abilities: { strength: 10, dexterity: 10, constitution: 10, intelligence: 10, wisdom: 10, charisma: 10 }, savingThrowProficiencies: { strength: false, dexterity: false, constitution: false, intelligence: false, wisdom: false, charisma: false }, skillProficiencies: Object.fromEntries(skills.map(([key]) => [key, 0])) as CharacterSheet['skillProficiencies'],
  armorClass: 10, initiative: 0, speed: { walking: 9, flying: 0, swimming: 0, climbing: 0, burrowing: 0 }, hitPoints: { current: 1, maximum: 1, temporary: 0 }, hitDice: { die: 'd8', total: 1, remaining: 1 }, deathSaves: { successes: 0, failures: 0 }, exhaustion: 0,
  passivePerception: 10, passiveInvestigation: 10, passiveInsight: 10, defensesAndConditions: '', proficienciesAndLanguages: '', attacks: '', features: '', equipment: '', currency: { copper: 0, silver: 0, electrum: 0, gold: 0, platinum: 0 }, personalityTraits: '', ideals: '', bonds: '', flaws: '', appearance: '', backstory: '', alliesAndTreasure: '', notes: '',
  spellcasting: { automaticBonuses: true, activeLevels: [], spells: [], className: '', ability: '', saveDC: 10, attackBonus: 0, preparationNotes: '', slots: Array.from({ length: 9 }, (_, i) => ({ level: i + 1, maximum: 0, expended: 0 })), levels: Array.from({ length: 10 }, (_, level) => ({ level, spells: '' })) }
};
type Tab = 'main' | 'skills' | 'combat' | 'spells' | 'inventory' | 'resources' | 'story';
const mod = (score: number) => Math.floor((score - 10) / 2);
const signed = (value: number) => `${value >= 0 ? '+' : ''}${value}`;

export function CharacterSheetDialog({ character, demo = false, sheetPath = `/api/characters/${character.id}/sheet`, onClose }: { character: CharacterSummary; demo?: boolean; sheetPath?: string; onClose: () => void }) {
  const [sheet, setRawSheet] = useState<CharacterSheet>(() => deriveSheet(emptySheet));
  const setSheet: React.Dispatch<React.SetStateAction<CharacterSheet>> = update => setRawSheet(current => deriveSheet(typeof update === 'function' ? update(current) : update));
  const [loadedCharacter, setLoadedCharacter] = useState(character);
  const [tab, setTab] = useState<Tab>('main');
  const [loading, setLoading] = useState(!demo);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const baseSlots = useRef(emptySheet.spellcasting.slots);
  const baseHitPoints = useRef({ ...emptySheet.hitPoints });
  const sheetRef = useRef(sheet);
  sheetRef.current = sheet;
  function editHitPoints(key: keyof CharacterSheet['hitPoints'], value: number) {
    const next = { ...sheetRef.current, hitPoints: { ...sheetRef.current.hitPoints, [key]: value } };
    sheetRef.current = next; setSheet(next);
  }
  async function refreshHitPoints() {
    try {
      const result = await api<{ sheet: CharacterSheet }>(sheetPath);
      baseSlots.current = result.sheet.spellcasting.slots; baseHitPoints.current = result.sheet.hitPoints;
      sheetRef.current = { ...sheetRef.current, hitPoints: result.sheet.hitPoints, spellcasting: { ...sheetRef.current.spellcasting, slots: result.sheet.spellcasting.slots } };
      setSheet(current => ({ ...current, hitPoints: result.sheet.hitPoints, spellcasting: { ...current.spellcasting, slots: result.sheet.spellcasting.slots } }));
      setMessage('PV e espaços atualizados. Os demais campos foram preservados.');
    } catch (error) { setMessage(errorMessage(error)); }
  }
  useEffect(() => {
    if (demo || sheetPath !== `/api/characters/${character.id}/sheet`) return;
    const socket = io({ transports: ['websocket', 'polling'] });
    let active = true;
    socket.on('character:sheet', async payload => {
      if (payload.characterId !== character.id) return;
      try {
        const result = await api<{ sheet: CharacterSheet }>(sheetPath);
        if (!active) return;
        if (JSON.stringify(sheetRef.current.spellcasting.slots) !== JSON.stringify(baseSlots.current)) {
          if (JSON.stringify(result.sheet.spellcasting.slots) !== JSON.stringify(baseSlots.current)) setMessage('Espaços alterados em outra tela. Use Atualizar PV e espaços antes de salvar.');
          return;
        }
        baseSlots.current = result.sheet.spellcasting.slots;
        sheetRef.current = { ...sheetRef.current, spellcasting: { ...sheetRef.current.spellcasting, slots: result.sheet.spellcasting.slots } };
        setSheet(current => ({ ...current, spellcasting: { ...current.spellcasting, slots: result.sheet.spellcasting.slots } }));
      } catch { setMessage('Não foi possível atualizar os espaços. Use Atualizar PV e espaços.'); }
    });
    socket.on('session:ready', role => { if (role.role === 'admin') socket.emit('admin:watch', character.campaignId); });
    socket.on('character:hitpoints', payload => {
      if (payload.characterId !== character.id) return;
      if (JSON.stringify(sheetRef.current.hitPoints) === JSON.stringify(baseHitPoints.current)) {
        baseHitPoints.current = payload.hitPoints;
        sheetRef.current = { ...sheetRef.current, hitPoints: payload.hitPoints };
        setSheet(current => ({ ...current, hitPoints: payload.hitPoints }));
      } else setMessage('PV alterados em outra tela. Sua edição foi preservada; use Atualizar PV para carregar os valores confirmados.');
    });
    return () => { active = false; socket.disconnect(); };
  }, [character.id, character.campaignId, demo, sheetPath]);

  useEffect(() => {
    if (demo) return;
    let current = true;
    api<{ sheet: CharacterSheet; character: CharacterSummary }>(sheetPath).then(result => { if (current) { baseSlots.current = result.sheet.spellcasting.slots; baseHitPoints.current = result.sheet.hitPoints; setSheet(result.sheet); setLoadedCharacter(result.character); } }).catch(error => { if (current) setMessage(errorMessage(error)); }).finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [character.id, demo, sheetPath]);

  function topNumber(key: 'level' | 'experience' | 'proficiencyBonus' | 'armorClass' | 'initiative' | 'exhaustion' | 'passivePerception' | 'passiveInvestigation' | 'passiveInsight', value: string) { setSheet(current => ({ ...current, [key]: Number(value) })); }
  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (demo) { setMessage('Ficha demonstrativa atualizada neste painel.'); return; }
    setSaving(true); setMessage('');
    try { const result = await api<{ sheet: CharacterSheet }>(sheetPath, { method: 'PATCH', body: JSON.stringify({ sheet, baseHitPoints: baseHitPoints.current, baseSlots: baseSlots.current }) }); baseSlots.current = result.sheet.spellcasting.slots; baseHitPoints.current = result.sheet.hitPoints; setSheet(result.sheet); setMessage('Ficha salva'); window.dispatchEvent(new CustomEvent('mesa-viva:sheet-saved', { detail: { characterId: character.id } })); }
    catch (error) { setMessage(errorMessage(error)); }
    finally { setSaving(false); }
  }

  return <section className="character-sheet-inline" aria-label={`Ficha de ${character.name}`}><form className="character-sheet-modal" onSubmit={save}>
    <header><div><p className="eyebrow">Ficha Dungeons &amp; Dragons 5e</p><h2>{character.name}</h2></div><button type="button" className="character-sheet-collapse" onClick={onClose}>Recolher ficha</button></header>
    <nav className="character-sheet-tabs">{([['main', 'Principal'], ['skills', 'Atributos e perícias'], ['combat', 'Combate'], ['spells', 'Ficha de magias'], ['inventory', 'Inventário'], ['resources', 'Recursos'], ['story', 'História e notas']] as Array<[Tab, string]>).map(([key, label]) => <button type="button" key={key} className={tab === key ? 'active' : ''} onClick={() => setTab(key)}>{label}</button>)}</nav>{!demo && sheetPath === `/api/characters/${character.id}/sheet` && <button type="button" className="ghost-button" disabled={loading || saving} onClick={() => void refreshHitPoints()}>Atualizar PV e espaços</button>}
    {loading ? <div className="character-sheet-loading">Carregando ficha...</div> : <div className="character-sheet-body">
      {tab === 'main' && <>{!demo && sheetPath === `/api/characters/${character.id}/sheet` && <CharacterPortrait key={`${loadedCharacter.id}-${loadedCharacter.portraitAssetId ?? ''}`} character={loadedCharacter}/>}<section className="sheet-identity">
        <label>Nome do jogador<input value={sheet.playerName} onChange={event => setSheet({ ...sheet, playerName: event.target.value })}/></label><label>Classe<input value={sheet.className} onChange={event => setSheet({ ...sheet, className: event.target.value })}/></label><label>Nível<input type="number" min="1" max="20" value={sheet.level} onChange={event => topNumber('level', event.target.value)}/></label>
        <label>Raça<input value={sheet.species} onChange={event => setSheet({ ...sheet, species: event.target.value })}/></label><label>Antecedente<input value={sheet.background} onChange={event => setSheet({ ...sheet, background: event.target.value })}/></label><label>Alinhamento<input value={sheet.alignment} onChange={event => setSheet({ ...sheet, alignment: event.target.value })}/></label><label>Experiência<input type="number" min="0" value={sheet.experience} onChange={event => topNumber('experience', event.target.value)}/></label>
      </section><section className="sheet-quick-stats"><label className="sheet-check"><input type="checkbox" checked={sheet.inspiration} onChange={event => setSheet({ ...sheet, inspiration: event.target.checked })}/> Inspiração</label><label>Bônus de proficiência<input type="number" value={sheet.proficiencyBonus} readOnly title="Calculado pelo nível + bônus extra"/></label><label>Percepção passiva<input type="number" value={sheet.passivePerception} readOnly/></label></section><section className="sheet-notes"><label>Proficiências e idiomas<textarea value={sheet.proficienciesAndLanguages} onChange={event => setSheet({ ...sheet, proficienciesAndLanguages: event.target.value })}/></label><label>Características e talentos<textarea value={sheet.features} onChange={event => setSheet({ ...sheet, features: event.target.value })}/></label></section></>}
      {tab === 'skills' && <div className="sheet-rules-grid"><section className="sheet-abilities">{abilities.map(([key, label]) => { const save = mod(sheet.abilities[key]) + (sheet.savingThrowProficiencies[key] ? sheet.proficiencyBonus : 0) + (sheet.automation?.saveBonuses[key] ?? 0); return <label key={key}><span>{label}</span><input type="number" min="1" max="30" value={sheet.abilities[key]} onChange={event => setSheet({ ...sheet, abilities: { ...sheet.abilities, [key]: Number(event.target.value) } })}/><b>{signed(mod(sheet.abilities[key]))}</b><i><input type="checkbox" checked={sheet.savingThrowProficiencies[key]} onChange={event => setSheet({ ...sheet, savingThrowProficiencies: { ...sheet.savingThrowProficiencies, [key]: event.target.checked } })}/> Resistência {signed(save)}</i><span>Bônus extra de resistência<input type="number" value={sheet.automation?.saveBonuses[key] ?? 0} onChange={e => setSheet({ ...sheet, automation: { ...(sheet.automation ?? defaultAutomation), saveBonuses: { ...sheet.automation?.saveBonuses, [key]: Number(e.target.value) } } })}/></span></label>; })}</section><section className="sheet-skill-list"><h3>Perícias</h3>{skills.map(([key, label, ability]) => { const rank = sheet.skillProficiencies[key]; return <label key={key}><select value={rank} onChange={event => setSheet({ ...sheet, skillProficiencies: { ...sheet.skillProficiencies, [key]: Number(event.target.value) as 0 | 1 | 2 } })}><option value="0">Sem proficiência</option><option value="1">Proficiente</option><option value="2">Especialista</option></select><span>{label} <small>({abilities.find(item => item[0] === ability)?.[1]})</small></span><b>{signed(mod(sheet.abilities[ability]) + rank * sheet.proficiencyBonus + (sheet.automation?.skillBonuses[key] ?? 0))}</b><input aria-label={`Bônus extra de ${label}`} title="Bônus extra da perícia" type="number" value={sheet.automation?.skillBonuses[key] ?? 0} onChange={e => setSheet({ ...sheet, automation: { ...(sheet.automation ?? defaultAutomation), skillBonuses: { ...sheet.automation?.skillBonuses, [key]: Number(e.target.value) } } })}/></label>; })}</section></div>}
      {tab === 'combat' && <><SheetAutomation sheet={sheet} onChange={automation => setSheet({ ...sheet, automation })}/><div className="sheet-combat-summary"><span>CA<b>{sheet.armorClass}</b></span><span>PV<b>{sheet.hitPoints.current}/{sheet.hitPoints.maximum}</b></span><span>PV temporários<b>{sheet.hitPoints.temporary}</b></span><span>Iniciativa<b>{signed(sheet.initiative)}</b></span><span>Deslocamento<b>{sheet.speed.walking} m</b></span><span>Proficiência<b>{signed(sheet.proficiencyBonus)}</b></span></div><section className="sheet-combat"><label>Classe de armadura<input type="number" value={sheet.armorClass} readOnly={sheet.automation?.armor !== 'manual'} onChange={event => topNumber('armorClass', event.target.value)}/></label><label>Iniciativa<input type="number" value={sheet.initiative} readOnly/></label><label>Deslocamento (m)<input type="number" min="0" step="0.5" value={sheet.speed.walking} onChange={event => setSheet({ ...sheet, speed: { ...sheet.speed, walking: Number(event.target.value) } })}/></label><label>PV atuais<input type="number" value={sheet.hitPoints.current} onChange={event => editHitPoints('current', Number(event.target.value))}/></label><label>PV máximos<input type="number" min="1" value={sheet.hitPoints.maximum} onChange={event => editHitPoints('maximum', Number(event.target.value))}/></label><label>PV temporários<input type="number" min="0" value={sheet.hitPoints.temporary} onChange={event => editHitPoints('temporary', Number(event.target.value))}/></label><label>Dado de vida<input value={sheet.hitDice.die} onChange={event => setSheet({ ...sheet, hitDice: { ...sheet.hitDice, die: event.target.value } })}/></label><label>Dados totais<input type="number" value={sheet.hitDice.total} onChange={event => setSheet({ ...sheet, hitDice: { ...sheet.hitDice, total: Number(event.target.value) } })}/></label><label>Dados restantes<input type="number" value={sheet.hitDice.remaining} onChange={event => setSheet({ ...sheet, hitDice: { ...sheet.hitDice, remaining: Number(event.target.value) } })}/></label><label>Sucessos contra a morte<input type="number" min="0" max="3" value={sheet.deathSaves.successes} onChange={event => setSheet({ ...sheet, deathSaves: { ...sheet.deathSaves, successes: Number(event.target.value) } })}/></label><label>Falhas contra a morte<input type="number" min="0" max="3" value={sheet.deathSaves.failures} onChange={event => setSheet({ ...sheet, deathSaves: { ...sheet.deathSaves, failures: Number(event.target.value) } })}/></label></section><CombatAttacks sheet={sheet} setSheet={setSheet}/>{sheet.attackRows.some(row => row.name || row.bonus || row.damageType) && <details><summary>Ataques anteriores · texto preservado</summary><p>Cadastre os ataques acima para habilitar rolagens automáticas. Estes campos antigos foram preservados sem interpretação automática.</p><section className="sheet-attack-rows"><h3>Ataques e conjuração</h3>{sheet.attackRows.map((row, index) => <div key={index}>{([['name', 'Nome'], ['bonus', 'Bônus de ataque'], ['damageType', 'Dano / tipo']] as const).map(([key, label]) => <label key={key}>{label}<input value={row[key]} onChange={event => setSheet({ ...sheet, attackRows: sheet.attackRows.map((item, i) => i === index ? { ...item, [key]: event.target.value } : item) })}/></label>)}</div>)}</section></details>}<section className="sheet-notes"><label>Ataques e conjuração — detalhes<textarea value={sheet.attacks} onChange={event => setSheet({ ...sheet, attacks: event.target.value })}/></label></section></>}
      {tab === 'spells' && <SpellSheet sheet={sheet} setSheet={setSheet}/>} 
      {tab === 'inventory' && <InventorySheet sheet={sheet} setSheet={setSheet}/>}
      {tab === 'resources' && <ResourceSheet sheet={sheet} setSheet={setSheet}/>}
      {tab === 'story' && <><section className="sheet-identity">{([['age', 'Idade'], ['height', 'Altura'], ['weight', 'Peso'], ['eyes', 'Olhos'], ['skin', 'Pele'], ['hair', 'Cabelo']] as const).map(([key, label]) => <label key={key}>{label}<input value={sheet[key]} onChange={event => setSheet({ ...sheet, [key]: event.target.value })}/></label>)}</section><section className="sheet-notes">{([['personalityTraits', 'Traços de personalidade'], ['ideals', 'Ideais'], ['bonds', 'Vínculos'], ['flaws', 'Defeitos'], ['appearance', 'Aparência'], ['backstory', 'História do personagem'], ['allies', 'Aliados e organizações'], ['organizationSymbol', 'Símbolo da organização'], ['additionalFeatures', 'Características e traços adicionais'], ['notes', 'Anotações']] as Array<[keyof CharacterSheet, string]>).map(([key, label]) => <label key={key}>{label}<textarea value={sheet[key] as string} onChange={event => setSheet({ ...sheet, [key]: event.target.value })}/></label>)}</section></>}
    </div>}
    <footer>{message && <span className={message === 'Ficha salva' ? 'saved' : ''}>{message}</span>}<button className="primary-button" disabled={loading || saving}>{saving ? 'Salvando...' : 'Salvar ficha'}</button></footer>
  </form></section>;
}
