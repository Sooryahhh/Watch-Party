import { z } from 'zod';
export const tokenSchema = z.string().regex(/^[a-fA-F0-9]{64}$/);
export const deviceSchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
export const statusSchema = z.object({state:z.enum(['playing','paused','stopped','unknown']),position:z.number().finite().nonnegative(),duration:z.number().finite().nonnegative(),rate:z.number().finite().positive()}).strict();
export const actionSchema = z.discriminatedUnion('action',[
 z.object({action:z.literal('pause')}).strict(), z.object({action:z.literal('resume')}).strict(), z.object({action:z.literal('stop')}).strict(),
 z.object({action:z.literal('seek'),position:z.number().int().nonnegative().max(864000)}).strict(),
 z.object({action:z.literal('play'),url:z.string().max(2048).url()}).strict()
]);
export const commandSchema = z.object({id:z.string().uuid(),sequence:z.number().int().positive().max(Number.MAX_SAFE_INTEGER),expiresAt:z.number().int().positive(),operation:actionSchema}).strict();
export const resultSchema = z.discriminatedUnion('ok',[z.object({ok:z.literal(true),status:statusSchema}).strict(),z.object({ok:z.literal(false),error:z.enum(['invalid','stale','busy','failed','offline'])}).strict()]);
export const reportSchema = z.object({status:statusSchema.nullable()}).strict();
export type Command = z.infer<typeof commandSchema>;
export type CommandResult = z.infer<typeof resultSchema>;
export type AgentStatus = z.infer<typeof statusSchema>;
