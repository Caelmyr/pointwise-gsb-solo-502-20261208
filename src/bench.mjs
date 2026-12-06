import {transport, wear} from './hinge.mjs';

export function newPointer(serial=globalThis.crypto.randomUUID()) {
  if (typeof serial!=='string' || !serial.trim()) throw new RangeError('原针号不能为空。');
  return {serial,face:'U',arrow:'E',log:[],wear:0};
}

export function fold(pointer,to) {
  const step = transport(pointer.face,to,pointer.arrow);
  const drag = wear(step);
  return {...pointer,face:step.to,arrow:step.arrow,wear:pointer.wear+drag,log:[...pointer.log,{...step,drag}]};
}

export function replay(serial,steps) {
  return steps.reduce(fold,newPointer(serial));
}

export function oldCounts(pointer) {
  const records = Object.fromEntries([...new Set(pointer.log.map(step=>step.rim))].sort().map(id=>[id,0]));
  for (const step of pointer.log) records[step.rim]++;
  return {from:'U',end:pointer.face,folds:pointer.log.length,rims:records};
}

export function sealPointer(pointer) {
  if (pointer.face!=='U' || pointer.arrow!=='E' || pointer.log.length===0) throw new RangeError('先让原针沿真折回U并向E。');
  const real=replay(pointer.serial,pointer.log.map(row=>row.to));
  if (real.arrow!==pointer.arrow || real.wear!==pointer.wear) throw new RangeError('封针与真实跨棱记录冲突。');
  return {...real,seal:`${pointer.serial}/UE/${real.log.map(step=>step.to).join('')}`};
}
