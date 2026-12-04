import { z } from 'zod';
import { statusSchema } from './agent-protocol.js';
export const timelineSchema=z.object({roomId:z.string().uuid(),version:z.number().int().positive(),media:z.string().regex(/^[A-Za-z0-9_-]+\.(mp4|mkv)$/),state:z.enum(['playing','paused','stopped']),position:z.number().finite().nonnegative(),effectiveAt:z.number().finite().positive()}).strict();
export const syncSnapshotSchema=z.object({serverNow:z.number().finite().positive(),timeline:timelineSchema.nullable(),url:z.string().url().max(2048).nullable()}).strict().refine(x=>Boolean(x.timeline)===Boolean(x.url));
export const syncMetricSchema=z.object({roomId:z.string().uuid(),version:z.number().int().positive(),rttMs:z.number().finite().min(0).max(10000),driftMs:z.number().finite().min(-864000000).max(864000000).nullable(),mode:z.enum(['waiting','loading','buffering','correcting','tracking','offline','ended'])}).strict();
export const syncReportSchema=z.object({metric:syncMetricSchema,status:statusSchema.nullable()}).strict();
export type Timeline=z.infer<typeof timelineSchema>;
export type SyncSnapshot=z.infer<typeof syncSnapshotSchema>;
export type SyncMetric=z.infer<typeof syncMetricSchema>;
export function positionAt(t:Timeline,now:number){return t.position+(t.state==='playing'?Math.max(0,now-t.effectiveAt)/1000:0);}
// Whole-second seek granularity and approximate fractional VLC position: conservative deadband.
export function correction(drift:number,rate:number,playing:boolean,force=false):{kind:'seek'|'rate'|'none';rate?:number}{
 const abs=Math.abs(drift);
 if(abs>=2.5 || (force&&abs>=0.75) || (!playing&&abs>=0.75))return {kind:'seek'};
 const desired=playing&&abs>=0.75?(drift>0?1.05:0.95):1;
 return Math.abs(rate-desired)>0.005?{kind:'rate',rate:desired}:{kind:'none'};
}
