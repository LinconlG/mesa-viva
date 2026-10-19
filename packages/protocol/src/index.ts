export type ClientToServerEvents = { ping: (sentAt: number, acknowledge: (serverAt: number) => void) => void };
export type ServerToClientEvents = { foundationStatus: (payload: { revision: number; stage: 0 | 1 }) => void };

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
