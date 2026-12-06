import {fold} from './bench.mjs';
import {rims} from './hinge.mjs';

export function orderLimits({maxMoves=8,maxWear=9,guard=''}={}) {
  if (!Number.isInteger(maxMoves) || maxMoves<1 || maxMoves>14) throw new RangeError('总跨次需为1到14。');
  if (!Number.isInteger(maxWear) || maxWear<0 || maxWear>56) throw new RangeError('总磨量需为0到56。');
  if (guard && !rims.includes(guard)) throw new RangeError('请选择真保护棱。');
  return {maxMoves,maxWear,guard};
}

export function guidedFold(pointer,to,order) {
  const next=fold(pointer,to);
  if (next.log.at(-1).rim===order.guard) throw new RangeError('此棱当前受保护。');
  if (next.log.length>order.maxMoves || next.wear>order.maxWear) throw new RangeError('该跨步超过当前工单限制。');
  return next;
}

export function inOrder(pointer,order) {
  const moves=pointer.log.length;
  const finished=pointer.face==='U'&&pointer.arrow==='E'&&moves>2&&pointer.log[0]?.to==='E'&&pointer.log[1]?.to==='N';
  return {moves,wear:pointer.wear,finished:finished&&moves<=order.maxMoves&&pointer.wear<=order.maxWear};
}
