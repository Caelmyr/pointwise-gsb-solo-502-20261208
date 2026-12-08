// 实体滚印关 · 冷开档案：只存原件与真实动作，现场一律从动作复演重建。
// 篡改墨量、姿态、少一个真实墨像素、提前交付标签或在已锁单里追加动作，均拒绝。
import {acceptFollowUp, acceptSource, BOARD, imageKeys, newGame, roll} from './stamp.mjs';

export function packGame(game) {
  return JSON.stringify({
    format:'edge-pointer-roll-v1',
    serial:game.serial,
    sourceHistory:game.sourceHistory,
    route:game.rolls.map(entry => entry.direction),
    // 续单承接发生在首单交付之后、下一滚之前；记录承接时已完成的真实滚数。
    order2OpenedAt:game.order2 ? game.order1.deliveryRoll : null,
  });
}

export function reopenGame(text) {
  const raw = JSON.parse(text);
  if (raw.format !== 'edge-pointer-roll-v1') throw new RangeError('未识别此滚印关冷档。');
  if (typeof raw.serial !== 'string' || !raw.serial.trim()) throw new RangeError('冷档缺少真实原针号。');
  if (!Array.isArray(raw.route)
    || !(raw.order2OpenedAt === null || Number.isInteger(raw.order2OpenedAt))) {
    throw new RangeError('冷档结构不完整。');
  }

  // 1. 原件复演核实（不信文件名、终向自报，旧跨路不可抹）。
  const sourceArchive = JSON.stringify({
    version:1, work:false,
    pointer:{serial:raw.serial, face:'U', arrow:'E', wear:0, log:Array.isArray(raw.sourceHistory)?raw.sourceHistory:[]},
  });
  const source = acceptSource(sourceArchive);
  if (source.serial !== raw.serial) throw new RangeError('冷档原针号与普通原件复演结果冲突。');
  let game = newGame(source);

  // 2. 逐滚真实复演，在真实承接点插入续单；承接只发生在首单交付且仍有墨的时刻。
  for (let i=0; i<raw.route.length; i++) {
    if (raw.order2OpenedAt !== null && i === raw.order2OpenedAt) game = acceptFollowUp(game);
    game = roll(game, raw.route[i]);
  }
  if (raw.order2OpenedAt !== null && raw.order2OpenedAt === raw.route.length) game = acceptFollowUp(game);
  if ((raw.order2OpenedAt !== null) !== !!game.order2) throw new RangeError('续单开单时机与真实动作冲突。');
  return game;
}

// 与一份内存现场对账：冷开复演结果必须逐字段相同（含同格重复湿接触与干接触）。
export function assertReplayMatches(archiveText, live) {
  const reopened = reopenGame(archiveText);
  for (const key of ['serial','position','ink']) {
    if (JSON.stringify(reopened[key]) !== JSON.stringify(live[key])) throw new RangeError(`冷档复演与现场在 ${key} 冲突。`);
  }
  if (JSON.stringify(reopened.pose) !== JSON.stringify(live.pose)) throw new RangeError('冷档复演姿态冲突。');
  if (reopened.rolls.length !== live.rolls.length) throw new RangeError('冷档真实接触步数冲突。');
  reopened.rolls.forEach((entry, i) => {
    const actual = live.rolls[i];
    for (const field of ['step','direction','from','to','inkFace','contact','inkAfter','pixelKeys']) {
      if (JSON.stringify(entry[field]) !== JSON.stringify(actual[field])) throw new RangeError(`第 ${i+1} 滚 ${field} 被篡改，拒绝冷开。`);
    }
    if (entry.order !== actual.order || entry.delivery !== actual.delivery) throw new RangeError(`第 ${i+1} 滚订单标签冲突。`);
  });
  if (JSON.stringify(imageKeys(reopened)) !== JSON.stringify(imageKeys(live))) throw new RangeError('地面真实墨像素少一个或多一个，拒绝冷开。');
  for (const orderKey of ['order1','order2']) {
    if (JSON.stringify(reopened[orderKey]) !== JSON.stringify(live[orderKey])) throw new RangeError(`${orderKey} 交付/新印状态与真实动作冲突。`);
  }
  return reopened;
}

export function contactLedger(game) {
  return {
    serial:game.serial,
    board:{width:BOARD.width, depth:BOARD.depth, cell:9, image:[BOARD.width*9, BOARD.depth*9]},
    start:BOARD.start, port:BOARD.port, targetOrder1:BOARD.target,
    inkLimit:2, inkLeft:game.ink,
    groundPixels:imageKeys(game),
    groundByCell:game.ground,
    contacts:game.rolls.map(entry => ({
      step:entry.step, direction:entry.direction, from:entry.from, to:entry.to,
      inkFace:entry.inkFace, contact:entry.contact, inkAfter:entry.inkAfter,
      pixelKeys:entry.pixelKeys, order:entry.order ?? null, delivery:entry.delivery ?? null,
    })),
    order1:game.order1, order2:game.order2,
  };
}
