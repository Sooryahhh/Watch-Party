import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
const base={...process.env,MEDIA_SECRET:randomBytes(32).toString('hex'),MEDIA_MODE:'development',MEDIA_BIND:'127.0.0.1',MEDIA_PORT:'8080',MEDIA_DIR:'/tmp/wp-movies',MEDIA_RUN_DIR:'/tmp/wp-runtime'};
const cases=[['valid defaults',{},true],['short secret',{MEDIA_SECRET:'abc'},false],['invalid secret',{MEDIA_SECRET:'z'.repeat(64)},false],['external dev listener',{MEDIA_BIND:'0.0.0.0'},false],['invalid bind',{MEDIA_BIND:'example.com'},false],['fractional port',{MEDIA_PORT:'8080.5'},false],['invalid port',{MEDIA_PORT:'65536'},false],['invalid mode',{MEDIA_MODE:'other'},false],['config injection',{MEDIA_DIR:'/tmp/evil;'},false],['overlapping directories',{MEDIA_RUN_DIR:'/tmp/wp-movies/run'},false],['same directories',{MEDIA_RUN_DIR:'/tmp/wp-movies'},false],['missing TLS',{MEDIA_MODE:'production',MEDIA_TLS_CERT:'',MEDIA_TLS_KEY:''},false]];
for(const [name,env,ok] of cases)test(name,()=>{const r=spawnSync(process.execPath,['--input-type=module','-e',"import {config} from './scripts/media-config.mjs'; config();"],{env:{...base,...env}});assert.equal(r.status===0,ok);});
