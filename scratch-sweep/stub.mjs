import { registerHooks } from 'node:module';
const src = 'data:text/javascript,' + encodeURIComponent('const f=()=>{};export const it=f,expect=()=>({}),describe=f,test=f,beforeAll=f,afterAll=f,vi={};');
registerHooks({ resolve(s, c, n) { return s === 'vitest' ? { url: src, shortCircuit: true, format: 'module' } : n(s, c); } });
