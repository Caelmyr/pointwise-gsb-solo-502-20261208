import {sealPointer} from './bench.mjs';
import {transport} from './hinge.mjs';

const fixture=(id,name,track,keys)=>Object.freeze({id,name,track:Object.freeze(track),keys:Object.freeze(keys)});
export const fixtures = Object.freeze({
  open:fixture('LEA-303','Lead yoke',['E','N','U'],['D','D','N']),
  reverse:fixture('REV-321','Reverse yoke',['N','E','U'],['E','S','N']),
  covered:fixture('COV-309','Covered yoke',['E','N','U'],['D','D',null]),
});

export function mountReceiver(seal,key) {
  if (!Object.hasOwn(fixtures,key)) throw new RangeError('请装真实的折座。');
  const checked=sealPointer(seal);
  if (seal.seal!==checked.seal) throw new RangeError('本次封针号、路线或原真针不一致。');
  return {source:seal.seal,key,fixture:fixtures[key].id,face:seal.face,arrow:seal.arrow,staged:null,reads:[]};
}

export function stepReceiver(trial) {
  const guide=fixtures[trial.key];
  if (trial.staged || trial.reads.length>=guide.track.length) throw new RangeError('先测当前槽或已走完原折座。');
  const staged=transport(trial.face,guide.track[trial.reads.length],trial.arrow);
  return {...trial,face:staged.to,arrow:staged.arrow,staged};
}

export function readReceiver(trial) {
  if (!trial.staged) throw new RangeError('未扳到下一面，不能量锁槽。');
  const expected=fixtures[trial.key].keys[trial.reads.length];
  const read={...trial.staged,expected,result:expected===null?'pending':expected===trial.arrow?'clear':'blocked'};
  return {...trial,staged:null,reads:[...trial.reads,read]};
}

export function checkReceiver(trial) {
  const done=!trial.staged&&trial.reads.length===3;
  const old=done&&trial.face==='U'?'signed':'pending';
  const result=!done||trial.reads.some(row=>row.result==='pending')?'pending':trial.reads.some(row=>row.result==='blocked')?'reject':'accept';
  return {old,result};
}
