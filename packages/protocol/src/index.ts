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
  id: string;
  campaignId: string;
  participantId: string | null;
  name: string;
  createdAt: string;
  updatedAt: string;
};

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

export type ClientToServerEvents = {
  ping: (sentAt: number, acknowledge: (serverAt: number) => void) => void;
  'admin:watch': (campaignId: string, acknowledge?: (result: { ok: true } | { ok: false; error: string }) => void) => void;
  'admin:unwatch': () => void;
};

export type ServerToClientEvents = {
  foundationStatus: (payload: { revision: number; stage: number }) => void;
  'session:ready': (payload: { role: 'admin' } | { role: 'participant'; participantId: string; campaignId: string; displayName: string }) => void;
  'campaigns:updated': (campaigns: CampaignSummary[]) => void;
  'campaign:access': (snapshot: AccessSnapshot) => void;
  'campaign:presence': (payload: { campaignId: string; onlineParticipantIds: string[] }) => void;
};
