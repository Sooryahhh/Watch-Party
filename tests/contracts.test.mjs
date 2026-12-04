import test from 'node:test';
import assert from 'node:assert/strict';
import { healthSchema, positionSchema, playbackStateSchema } from '@watch/shared';
test('health response validates',()=>assert.equal(healthSchema.safeParse({status:'ok',service:'watch-party-server',phase:1}).success,true));
test('invalid positions rejected',()=>{for(const value of [-1,Infinity,NaN,'1'])assert.equal(positionSchema.safeParse(value).success,false);});
test('incomplete room state rejected',()=>assert.equal(playbackStateSchema.safeParse({position:0}).success,false));
