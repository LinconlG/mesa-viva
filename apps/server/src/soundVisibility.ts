import type { SoundState, SoundTrack } from '@mesa-viva/protocol';

export function publicSoundTrack(track: SoundTrack): SoundTrack {
  const { tags: _tags, archived: _archived, revision: _revision, ...asset } = track.asset;
  return { ...track, asset };
}

export function publicSoundState(state: SoundState): SoundState {
  const { queue: _queue, ...result } = state;
  return { ...result, music: state.music ? publicSoundTrack(state.music) : null, ambients: state.ambients.map(publicSoundTrack), fade: state.fade ? { ...state.fade, track: publicSoundTrack(state.fade.track) } : null };
}
