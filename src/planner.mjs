// 实体滚印关 · 从当前真实现场构造可执行完成路线的有限状态搜索
// 状态空间有限：12 格 × 24 种刚体姿态 × 3 档余墨 × 本单新印与否 ≈ 2592。
// 搜索只产出非支配方案；默认取舍与相反损益安排都由现场实时算出，不预制。
import {BOARD} from './stamp.mjs';
import {roll, canRoll} from './stamp.mjs';
import {directions} from './cube.mjs';

function activeOrderKey(game) {
  if (!game.order1.delivered) return 'order1';
  return game.order2 && !game.order2.delivered ? 'order2' : null;
}

function signature(game, stamped) {
  return [game.position.join(','),
    `${game.pose.u.join('.')}|${game.pose.e.join('.')}|${game.pose.s.join('.')}`,
    game.ink, stamped ? 1 : 0].join('#');
}

// BFS 搜索：先拿到所有到达「本单目标已新印且实体进入交付口」的最短可达状态。
export function completionPlans(game) {
  const orderKey = activeOrderKey(game);
  if (!orderKey) return [];
  const order = game[orderKey];
  const startStamped = !!order.stamped;
  const startSig = signature(game, startStamped);
  const seen = new Set([startSig]);
  const parents = new Map();   // sig -> {parent, direction}
  const queue = [game];
  const goals = new Map();     // sig -> 代表状态
  let head = 0;
  while (head < queue.length) {
    const current = queue[head++];
    const stamped = current[orderKey].stamped;
    const atPort = current.position[0]===BOARD.port[0] && current.position[1]===BOARD.port[1];
    if (stamped && atPort) { goals.set(signature(current, stamped), current); continue; }
    for (const direction of directions) {
      if (!canRoll(current, direction)) continue;
      const next = roll(current, direction);
      const sig = signature(next, next[orderKey].stamped);
      if (seen.has(sig)) continue;
      seen.add(sig);
      parents.set(sig, {parent:signature(current, stamped), direction});
      queue.push(next);
    }
  }
  const plans = [...goals.values()].map(goal => {
    const moves = [];
    let sig = signature(goal, true);
    while (sig !== startSig) {
      const link = parents.get(sig);
      if (!link) throw new Error('搜索回链断裂。');
      moves.push(link.direction);
      sig = link.parent;
    }
    moves.reverse();
    return {
      directions:moves,
      rolls:moves.length,
      inkLeft:goal.ink,
      wetContacts:game.ink-goal.ink,
    };
  });
  return pareto(plans);
}

// 损益轴：滚动数（少=较早交付）与余墨（多=保留实墨续接）。
// 被「更快且留墨不少」的方案压住的方案不得采用。
export function pareto(plans) {
  return plans.filter(candidate => !plans.some(other =>
    other !== candidate
    && other.rolls <= candidate.rolls
    && other.inkLeft >= candidate.inkLeft
    && (other.rolls < candidate.rolls || other.inkLeft > candidate.inkLeft)));
}

// candidate 是否被 plans 中任一方案压住（更快且留墨不少）。
export const isDominated = (plans, candidate) => plans.some(other =>
  other.rolls <= candidate.rolls
  && other.inkLeft >= candidate.inkLeft
  && (other.rolls < candidate.rolls || other.inkLeft > candidate.inkLeft));

// 默认取舍声明：先保较早交付（滚动数最少），平局再取留墨较多，再平局取字典序以便复现。
export function defaultPlan(plans) {
  if (!plans.length) return null;
  return [...plans].sort((a,b) =>
    a.rolls-b.rolls || b.inkLeft-a.inkLeft || a.directions.join('').localeCompare(b.directions.join('')))[0];
}

// 相反损益安排：留墨最多（平局滚动数最少）；若与默认方案完全同损益则无第二选择。
export function inkSavingPlan(plans) {
  if (plans.length < 2) return null;
  const ranked = [...plans].sort((a,b) =>
    b.inkLeft-a.inkLeft || a.rolls-b.rolls || a.directions.join('').localeCompare(b.directions.join('')));
  const first = ranked[0], fallback = defaultPlan(plans);
  if (first.rolls===fallback.rolls && first.inkLeft===fallback.inkLeft) return null;
  return first;
}

// 沿一条真实可采用的路线复算，确认与当前现场严丝合缝（采用/重排不重置任何已发生事实）。
export function verifyPlan(game, directions) {
  const orderKey = activeOrderKey(game);
  if (!orderKey) throw new RangeError('当前没有待完成的订单。');
  let current = game;
  for (const direction of directions) {
    if (!canRoll(current, direction)) throw new RangeError('该路线含棋盘外原子，不能采用。');
    current = roll(current, direction);
  }
  if (!current[orderKey].delivered) throw new RangeError('该路线没有真实完成当前订单。');
  return current;
}
