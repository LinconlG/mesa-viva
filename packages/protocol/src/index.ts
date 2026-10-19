export type ClientToServerEvents = { ping: (sentAt: number, acknowledge: (serverAt: number) => void) => void };
export type ServerToClientEvents = { foundationStatus: (payload: { revision: number; stage: 0 }) => void };
