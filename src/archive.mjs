import {replay,sealPointer} from './bench.mjs';
import {orderLimits} from './order.mjs';
import {mountReceiver,readReceiver,stepReceiver} from './receiving.mjs';

export function pack({pointer,order,work,sealed,receivers,active}) {
  return JSON.stringify({version:1,pointer,order,work,sealed,receivers,active});
}

function reloadPointer(raw) {
  const actual=replay(raw.serial,raw.log.map(step=>step.to));
  if (JSON.stringify(actual.log)!==JSON.stringify(raw.log)||actual.face!==raw.face||actual.arrow!==raw.arrow||actual.wear!==raw.wear) {
    throw new RangeError('原动作、针向或已磨记录冲突。');
  }
  return actual;
}

export function reopen(text) {
  const raw=JSON.parse(text);
  if (raw.version!==1 || typeof raw.work!=='boolean') throw new RangeError('未识别此原档。');
  const pointer=reloadPointer(raw.pointer);
  const sealed=raw.sealed?sealPointer(reloadPointer(raw.sealed)):null;
  if (sealed && sealed.seal!==raw.sealed.seal) throw new RangeError('封针来路冲突。');
  const receivers={};
  for (const [key,archive] of Object.entries(raw.receivers)) {
    let trial=mountReceiver(sealed,key);
    if (trial.source!==archive.source||trial.fixture!==archive.fixture||trial.key!==archive.key) throw new RangeError('原封或独立夹号冲突。');
    for (const logged of archive.reads) {
      trial=readReceiver(stepReceiver(trial));
      if (JSON.stringify(trial.reads.at(-1))!==JSON.stringify(logged)) throw new RangeError('载针或实槽原证冲突。');
    }
    if (archive.staged) trial=stepReceiver(trial);
    if (trial.arrow!==archive.arrow||trial.face!==archive.face||JSON.stringify(trial.staged)!==JSON.stringify(archive.staged)) {
      throw new RangeError('半夹真档冲突。');
    }
    receivers[key]=trial;
  }
  if (raw.active!==null&&!Object.hasOwn(receivers,raw.active)) throw new RangeError('当前折座没有实档。');
  return {pointer,order:orderLimits(raw.order),work:raw.work,sealed,receivers,active:raw.active};
}
