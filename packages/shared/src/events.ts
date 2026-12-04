import type { Ack, RoomPlaybackState, PlaybackStatus } from './types.js';
type Room = { roomId: string };
type Command = Room & { commandId: string; version: number };
type Reply = (result: Ack) => void;
// Contract declarations only; future-phase handlers are intentionally not registered.
export interface ClientToServerEvents {
 'room:create': (data: { mediaId: string }, ack: Reply) => void;
 'room:join': (data: { roomCode: string }, ack: Reply) => void;
 'room:leave': (data: Room, ack: Reply) => void;
 'agent:connect': (data: { deviceId: string }, ack: Reply) => void;
 'agent:ready': (data: Room) => void;
 'agent:disconnect': () => void;
 'playback:play': (data: Command, ack: Reply) => void;
 'playback:pause': (data: Command, ack: Reply) => void;
 'playback:seek': (data: Command & { position: number }, ack: Reply) => void;
 'playback:report': (data: Room & PlaybackStatus) => void;
 'sync:ping': (data: { clientTimestamp: number }) => void;
 'player:buffering': (data: Room) => void;
 'player:ready': (data: Room) => void;
 'chat:message': (data: Room & { content: string }, ack: Reply) => void;
}
export interface ServerToClientEvents {
 'room:state': (data: RoomPlaybackState) => void;
 'playback:command': (data: Command & { action: 'play' | 'pause' | 'seek'; position?: number; executeAt: number }, ack: Reply) => void;
 'sync:pong': (data: { clientTimestamp: number; serverTimestamp: number }) => void;
 'sync:correction': (data: Room & { position: number; playbackRate: number }) => void;
 'chat:message': (data: Room & { userId: string; content: string; timestamp: number }) => void;
 'user:joined': (data: Room & { userId: string }) => void;
 'user:left': (data: Room & { userId: string }) => void;
}
