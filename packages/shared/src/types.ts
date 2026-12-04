export interface RoomPlaybackState {
  roomId: string; mediaId: string; position: number; isPlaying: boolean;
  playbackRate: number; serverTimestamp: number; version: number;
}
export interface PlaybackStatus { position: number; duration: number; isPlaying: boolean; playbackRate: number; buffering: boolean }
export interface HealthResponse { status: 'ok'; service: 'watch-party-server'; phase: 1 }
export type Ack = { ok: true } | { ok: false; error: string };
