export type CampaignSummary = {
  id: string;
  name: string;
  summary: string;
  inviteCode: string;
  roomOpen: boolean;
  archivedAt: string | null;
  participantCount: number;
  pendingCount: number;
};

export type JoinRequestSummary = {
  id: string;
  displayName: string;
  status: 'pending' | 'approved' | 'rejected';
  createdAt: string;
};

export type ParticipantSummary = {
  id: string;
  displayName: string;
  createdAt: string;
};

export type CharacterSummary = {
  kind?: 'character' | 'familiar' | 'summon';
  parentCharacterId?: string | null;
  portraitAssetId?: string | null;
  id: string;
  campaignId: string;
  participantId: string | null;
  name: string;
  createdAt: string;
  updatedAt: string;
};

export type AbilityKey = 'strength' | 'dexterity' | 'constitution' | 'intelligence' | 'wisdom' | 'charisma';
export type AbilityScores = Record<AbilityKey, number>;
export type SkillKey = 'acrobatics' | 'animalHandling' | 'arcana' | 'athletics' | 'deception' | 'history' | 'insight' | 'intimidation' | 'investigation' | 'medicine' | 'nature' | 'perception' | 'performance' | 'persuasion' | 'religion' | 'sleightOfHand' | 'stealth' | 'survival';
export type ProficiencyLevel = 0 | 1 | 2;
export type SpellSlot = { level: number; maximum: number; expended: number };
export type SpellLevelNotes = { level: number; spells: string };
export type DamageType = '' | 'acid' | 'bludgeoning' | 'cold' | 'fire' | 'force' | 'lightning' | 'necrotic' | 'piercing' | 'poison' | 'psychic' | 'radiant' | 'slashing' | 'thunder';
export type DamageDice = { count: number; die: 4 | 6 | 8 | 10 | 12 | 20 | 100; type: DamageType; bonus: number; ability: AbilityKey | ''; linkedAbility?: boolean; upcastDice?: number; cantripScaling?: boolean };
export type CharacterAttack = { id: string; name: string; available: boolean; ability: AbilityKey | ''; proficient: boolean; attackBonus: number; criticalFrom?: 18 | 19 | 20; range: string; notes: string; damage: DamageDice[] };
export type SpellRoll = { kind: 'none' | 'attack' | 'save' | 'damage' | 'healing' | 'effect'; available: boolean; attackBonus: number; saveAbility: AbilityKey; damage: DamageDice[]; ability?: AbilityKey | ''; saveBonus?: number; attacks?: number; upcastAttacks?: number; cantripAttacks?: boolean; preparation?: 'known' | 'prepared' | 'always'; onSave?: 'none' | 'half' | 'description' };
export type SheetRollSource = { characterId: string; type: 'attack' | 'spell'; itemId: string; phase: 'attack' | 'effect' | 'combined'; temporaryBonus: number; bonusDice: { count: number; die: DamageDice['die'] }; critical: boolean; effectBonus?: number; effectBonusDice?: { count: number; die: DamageDice['die'] }; castLevel?: number; spendSlot?: boolean };
export type CharacterSpell = {
  id: string; level: number; name: string; school: string; castingTime: string; range: string; duration: string;
  components: { verbal: boolean; somatic: boolean; material: boolean; materials: string };
  ritual: boolean; concentration: boolean; prepared: boolean; description: string; higherLevels: string;
  roll?: SpellRoll;
};
export type CharacterSheet = {
  automation?: { initiativeBonus: number; proficiencyBonus: number; armor: 'manual' | 'unarmored' | 'light' | 'medium' | 'heavy' | 'monk' | 'barbarian'; armorBase: number; shield: number; armorBonus: number; skillBonuses: Partial<Record<SkillKey, number>>; saveBonuses: Partial<Record<AbilityKey, number>>; passiveBonuses: { perception: number; investigation: number; insight: number } };
  inventory: Array<{ id: string; name: string; quantity: number; equipped: boolean; attuned: boolean; notes: string }>;
  resources: Array<{ id: string; name: string; maximum: number; current: number; recovery: 'manual' | 'short-rest' | 'long-rest'; notes: string }>;
  age: string; height: string; weight: string; eyes: string; skin: string; hair: string;
  attackRows: Array<{ name: string; bonus: string; damageType: string }>;
  combatAttacks?: CharacterAttack[];
  allies: string; organizationSymbol: string; treasure: string; additionalFeatures: string;
  playerName: string; species: string; background: string; className: string; subclass: string; alignment: string;
  level: number; experience: number; inspiration: boolean; proficiencyBonus: number;
  abilities: AbilityScores; savingThrowProficiencies: Record<AbilityKey, boolean>; skillProficiencies: Record<SkillKey, ProficiencyLevel>;
  armorClass: number; initiative: number; speed: { walking: number; flying: number; swimming: number; climbing: number; burrowing: number };
  hitPoints: { current: number; maximum: number; temporary: number }; hitDice: { die: string; total: number; remaining: number };
  deathSaves: { successes: number; failures: number }; exhaustion: number;
  passivePerception: number; passiveInvestigation: number; passiveInsight: number;
  defensesAndConditions: string; proficienciesAndLanguages: string; attacks: string; features: string;
  equipment: string; currency: { copper: number; silver: number; electrum: number; gold: number; platinum: number };
  personalityTraits: string; ideals: string; bonds: string; flaws: string; appearance: string; backstory: string; alliesAndTreasure: string; notes: string;
  spellcasting: { className: string; ability: AbilityKey | ''; saveDC: number; attackBonus: number; automaticBonuses?: boolean; preparationNotes: string; slots: SpellSlot[]; levels: SpellLevelNotes[]; activeLevels: number[]; spells: CharacterSpell[] };
};

export type SceneLayerState = { visible: boolean; locked: boolean };
export type SceneLayers = {
  background: SceneLayerState;
  objects: SceneLayerState;
  grid: SceneLayerState;
  tokens: SceneLayerState;
  effects: SceneLayerState;
  lighting: SceneLayerState;
  privateMarks: SceneLayerState;
};

export type SceneSummary = {
  lighting?: { ambient: 'bright' | 'dim' | 'dark'; sources: SceneLight[] };
  vision?: { enabled: boolean; illumination?: { ambient: 'bright' | 'dim' | 'dark'; bright: Array<Array<{ x: number; y: number }>>; dim: Array<Array<{ x: number; y: number }>>; darkvision: Array<{ x: number; y: number }> }; memoryEnabled?: boolean; manualEnabled?: boolean; regions?: FogRegion[]; explored?: Array<{ x: number; y: number; width: number; height: number }>; observerTokenId?: string | null; rangeMeters?: number; polygon?: Array<{ x: number; y: number }>; observers?: Array<{ id: string; name: string }> };
  obstacles?: SceneObstacle[];
  id: string;
  campaignId: string;
  name: string;
  status: 'prepared' | 'active';
  gridKind: 'square' | 'hex-pointy' | 'hex-flat' | 'none';
  gridSize: number;
  gridOffsetX: number;
  gridOffsetY: number;
  gridColor: string;
  gridOpacity: number;
  gridThickness: number;
  imageWidth: number;
  imageHeight: number;
  metersPerCell: number;
  snapEnabled: boolean;
  imageName: string | null;
  imageAssetId: string | null;
  layers: SceneLayers;
  tokens: SceneTokenSummary[];
  createdAt: string;
  updatedAt: string;
};

export type SceneObstacle = { id: string; kind: 'wall' | 'door' | 'window'; a: { x: number; y: number }; b: { x: number; y: number }; open: boolean };
export type FogRegion = { id: string; mode: 'reveal' | 'hide'; a: { x: number; y: number }; b: { x: number; y: number } };
export type SceneLight = { id: string; name: string; tokenId: string | null; x: number; y: number; brightMeters: number; dimMeters: number; enabled: boolean };

export type LibraryCategory = 'map' | 'token' | 'portrait' | 'illustration';
export type LibraryAssetSummary = { id: string; campaignId: string; name: string; fileName: string; mime: string; category: LibraryCategory; size: number; createdAt: string };
export type SceneTokenSummary = { id: string; sceneId: string; characterId: string | null; controllerId: string | null; assetId: string | null; name: string; x: number; y: number; footprint: number; visualSize: number; rotation: number; hidden: boolean; locked: boolean; imageName: string | null; assetMime: string | null; grantsVision?: boolean; visionRangeMeters?: number; darkvisionMeters?: number; monochrome?: boolean };

export type VoiceSettings = { revision: number; fullVolumeMeters: number; maximumMeters: number; curve: 'linear' | 'smooth' | 'squared' };
export type VoiceState = { campaignId: string; room: string | null; serverAt: number; admin: boolean; mode: 'distance' | 'global'; settings: VoiceSettings; canSpeak: boolean; observerId: string | null; observerName: string | null; observers: { id: string; name: string }[]; gains: Record<string, number> };

export type AccessSnapshot = {
  campaignId: string;
  requests: JoinRequestSummary[];
  participants: ParticipantSummary[];
  characters: CharacterSummary[];
  onlineParticipantIds: string[];
};

export type ParticipantSession = {
  sessionId: string;
  participantId: string;
  displayName: string;
  campaignId: string;
  campaignName: string;
  inviteCode: string;
  roomOpen: boolean;
  characters: CharacterSummary[];
};

export type TableArea = { id: string; sceneId: string; authorId: string; kind: 'circle' | 'cone' | 'line' | 'rectangle'; x: number; y: number; size: number; width: number; angle: number; color: string };
export type TablePing = { id: string; sceneId: string; x: number; y: number };
export type TableReply = { ok: boolean; error?: string; areas?: TableArea[]; authorId?: string; admin?: boolean };
export type ChatMessage = { id: string; campaignId: string; sessionId: string; authorId: string | null; authorName: string; recipientId: string | null; recipientName: string | null; visibility: 'public' | 'private'; text: string; createdAt: string };
export type ChatRequest = { commandId: string; sessionId: string; text: string; visibility: ChatMessage['visibility']; recipientId?: string };
export type ChatHistory = { sessionId: string | null; messages: ChatMessage[]; hasMore: boolean; nextBefore: string | null };
export type SoundAsset = { id: string; name: string; kind: 'music' | 'effect' | 'ambient'; mime: string; duration: number; bytes: number; tags?: string[]; archived?: boolean; revision?: number };
export type SceneSoundSettings = { sceneId: string; playlistId: string | null; autoplay: boolean; revision: number };
export type SoundTrack = { id: string; asset: SoundAsset; startedAt: number; offset: number; paused: boolean; loop: boolean; volume: number; fadeInSeconds?: number };
export type SoundPlaylist = { id: string; name: string; assetIds: string[]; repeat: boolean; transitionSeconds: number; revision: number; archived: boolean };
export type SoundQueue = { name: string; assetIds: string[]; index: number; repeat: boolean; transitionSeconds: number };
export type SoundState = { campaignId: string; revision: number; effectEpoch: number; serverAt: number; music: SoundTrack | null; ambients: SoundTrack[]; queue?: SoundQueue | null; fade?: { track: SoundTrack; startedAt: number; duration: number } | null };
export type SoundCommand = { commandId: string; revision: number; action: 'music' | 'pause' | 'resume' | 'stop-music' | 'effect' | 'stop-effect' | 'stop-all' | 'volume' | 'playlist' | 'next' | 'enqueue' | 'queue-remove' | 'queue-move' | 'queue-clear'; assetId?: string; instanceId?: string; loop?: boolean; volume?: number; playlistId?: string; transitionSeconds?: number; index?: number; target?: number };
export type ClientToServerEvents = {
  'table:watch': (sceneId: string, reply: (result: TableReply) => void) => void;
  'table:area': (input: { sceneId: string; area?: Omit<TableArea, 'sceneId' | 'authorId'>; removeId?: string }, reply: (result: TableReply) => void) => void;
  'table:ping': (input: { sceneId: string; x: number; y: number }, reply: (result: TableReply) => void) => void;
  ping: (sentAt: number, acknowledge: (serverAt: number) => void) => void;
  'admin:watch': (campaignId: string, acknowledge?: (result: { ok: true } | { ok: false; error: string }) => void) => void;
  'admin:unwatch': () => void;
};

export type MovementMode = 'walking' | 'flying' | 'swimming' | 'climbing' | 'burrowing';
export type MovementBudget = { mode: MovementMode; budget: number; spent: number; extra: number; multiplier: number; lastResetRound: number };
export type TokenMoveRequest = { commandId: string; phase: 'preview' | 'commit' | 'cancel'; origin: { x: number; y: number }; path: Array<{ x: number; y: number }> };
export type HitPoints = { current: number; maximum: number; temporary: number };
export type CombatEffect = { id: string; name: string; source: string; duration: string; expiresRound: number | null; boundary: 'manual' | 'round' | 'start' | 'end'; due: boolean; sceneId: string; encounterId: string | null };
export type CombatVitals = { version: string; hitPoints: HitPoints; conditions: string[]; concentration: string; concentrationCheck: boolean; notes: string; effects: CombatEffect[]; lastChange: string };
export type VitalsChange =
  | { operation: 'manual'; hitPoints: HitPoints; conditions: string[]; concentration: string; notes: string }
  | { operation: 'set-hp'; hitPoints: HitPoints }
  | { operation: 'damage' | 'heal'; amount: number }
  | { operation: 'status'; conditions: string[]; concentration: string; notes: string }
  | { operation: 'effect-add'; name: string; source: string; duration: string; expiresRound: number | null; boundary: CombatEffect['boundary'] }
  | { operation: 'effect-remove'; effectId: string }
  | { operation: 'concentration-checked' | 'undo' };
export type CombatState = {
  sceneId: string; revision: number; enabled: boolean; paused: boolean; round: number;
  currentTokenId: string | null;
  encounterId?: string;
  movementPaused?: boolean;
  entries: Array<{ tokenId: string; name: string; initiative: number; lastRoll?: string; movement?: MovementBudget; vitals?: CombatVitals }>;
};

export type CombatAction =
  | { type: 'vitals'; tokenId: string; version: string; change: VitalsChange }
  | { type: 'movement'; tokenId: string; budget: number; spent: number; extra: number; multiplier: number }
  | { type: 'mode'; tokenId: string; mode: MovementMode }
  | { type: 'movement-pause'; paused: boolean }
  | { type: 'undo-move'; tokenId: string }
  | { type: 'add'; tokenIds: string[] }
  | { type: 'remove' | 'roll' | 'select'; tokenId: string }
  | { type: 'initiative'; tokenId: string; value: number }
  | { type: 'reorder'; tokenId: string; direction: -1 | 1 }
  | { type: 'round'; value: number }
  | { type: 'start' | 'end' | 'pause' | 'resume' | 'next' | 'previous' | 'sort' };

export type DiceRoll = {
  additionalAttacks?: Array<{ expression: string; total: number; breakdown: string; attackResult?: NonNullable<DiceRoll['attackResult']>; damageResult?: NonNullable<DiceRoll['damageResult']> }>;
  effectText?: string;
  id: string; campaignId: string; authorId: string | null; authorName: string;
  recipientId?: string | null; recipientName?: string | null;
  expression: string; visibility: 'public' | 'gm' | 'private'; mode: 'normal' | 'advantage' | 'disadvantage';
  total: number; breakdown: string; createdAt: string;
  label?: string;
  attackResult?: { natural: number; critical: boolean; automaticMiss: boolean };
  damageResult?: { expression: string; total: number; breakdown: string; label: string };
};

export type ServerToClientEvents = {
  'sound:library': (payload: { campaignId: string }) => void;
  'sound:state': (state: SoundState) => void;
  'sound:effect': (payload: { campaignId: string; track: SoundTrack }) => void;
  'chat:message': (message: ChatMessage) => void;
  'chat:reset': (payload: { campaignId: string }) => void;
  'table:areas': (payload: { sceneId: string; areas: TableArea[] }) => void;
  'table:ping': (payload: TablePing) => void;
  'character:hitpoints': (payload: { characterId: string; hitPoints: HitPoints }) => void;
  'character:sheet': (payload: { characterId: string; campaignId: string }) => void;
  'combat:state': (state: CombatState) => void;
  'dice:roll': (roll: DiceRoll) => void;
  foundationStatus: (payload: { revision: number; stage: number }) => void;
  'session:ready': (payload: { role: 'admin' } | { role: 'participant'; participantId: string; campaignId: string; displayName: string }) => void;
  'campaigns:updated': (campaigns: CampaignSummary[]) => void;
  'campaign:access': (snapshot: AccessSnapshot) => void;
  'campaign:presence': (payload: { campaignId: string; onlineParticipantIds: string[] }) => void;
  'scene:active': (scene: SceneSummary | null) => void;
  'voice:state': (state: VoiceState) => void;
  'scene:tokens': (payload: { sceneId: string; tokens: SceneTokenSummary[]; lighting: NonNullable<SceneSummary['lighting']> }) => void;
};
