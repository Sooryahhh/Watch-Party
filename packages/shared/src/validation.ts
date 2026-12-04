import { z } from 'zod';
export const roomIdSchema = z.string().uuid();
export const positionSchema = z.number().finite().nonnegative();
export const healthSchema = z.object({ status: z.literal('ok'), service: z.literal('watch-party-server'), phase: z.literal(1) }).strict();
export const playbackStateSchema = z.object({roomId: roomIdSchema, mediaId: z.string().uuid(), position: positionSchema, isPlaying: z.boolean(), playbackRate: z.number().finite().positive(), serverTimestamp: z.number().finite().nonnegative(), version: z.number().int().nonnegative()}).strict();
