// 实体滚印关 · 棋盘、实体、真实接触墨账与订单状态机
import {axisName, cross, initialPose, poseNames, rollPose, stepOffset} from './cube.mjs';
import {replay} from './bench.mjs';

export const BOARD = Object.freeze({width:4, depth:3, start:[0,1], port:[3,1], target:[1,1]});
export const INK_LIMIT = 2;
export const CELL = 9;                 // 每格 9×9 原生像素
export const IMAGE_WIDTH = BOARD.width*CELL;   // 36
export const IMAGE_HEIGHT = BOARD.depth*CELL;  // 27
export const ORDER1 = Object.freeze({id:'首单', target:[1,1]});
export const ORDER2 = Object.freeze({id:'续单', target:[2,1]});

const cellKey = (x,y) => `${x},${y}`;
const eqCell = (a,b) => a[0]===b[0] && a[1]===b[1];
const clone = pose => ({u:pose.u.slice(), e:pose.e.slice(), s:pose.s.slice()});

// 从普通原档复演核实：同一真实原针，U 面朝 E、无已走折。
// 不信文件名、终向自报，也不接受把别人的跨路抹掉。
export function acceptSource(archive) {
  const raw = JSON.parse(archive);
  if (raw.version !== 1 || typeof raw.work !== 'boolean') throw new RangeError('未识别此普通原档。');
  const pointer = raw.pointer;
  if (!pointer || typeof pointer.serial !== 'string' || !pointer.serial.trim()) throw new RangeError('普通原档缺少真实原针号。');
  if (!Array.isArray(pointer.log)) throw new RangeError('普通原档缺少真实跨棱历史。');
  if (pointer.log.length !== 0) throw new RangeError('只接受无已走折的普通原针，旧台跨路不能抹掉。');
  const actual = replay(pointer.serial, pointer.log.map(step => step.to));
  if (actual.face !== pointer.face || actual.arrow !== pointer.arrow
    || actual.wear !== pointer.wear || JSON.stringify(actual.log) !== JSON.stringify(pointer.log)) {
    throw new RangeError('原针姿态或跨棱历史复演冲突，拒绝作为本局起点。');
  }
  if (pointer.face !== 'U' || pointer.arrow !== 'E') throw new RangeError('本局起点必须是 U 面朝 E 的真实原针。');
  return {serial:pointer.serial, history:pointer.log};
}

export function newGame(source) {
  const verified = typeof source === 'string' ? acceptSource(source) : source;
  if (!verified || typeof verified.serial !== 'string') throw new RangeError('本局必须从一份核实过的普通原件开局。');
  return {
    version:1,
    serial:verified.serial,
    sourceHistory:Array.isArray(verified.history) ? verified.history : [],
    position:BOARD.start.slice(),
    pose:initialPose(),
    ink:INK_LIMIT,
    rolls:[],          // 每次真实滚落的完整接触账
    ground:{},         // cellKey -> 像素 key 并集（只用于显示，不用于耗墨统计）
    order1:{...ORDER1, stamped:false, delivered:false, stampRolls:[], deliveryRoll:null},
    order2:null,       // {id,target,stamped,delivered,stampRolls,deliveryRoll}
  };
}

// 固定 L 墨头触印时的四个黑像素（世界平面偏移：0、a、2a、a×n）。
// 触印瞬间 n=D，a 为固定针当前世界向量。短支随刚体转，不做镜向或默认重置。
export function stampPixelKeys(game, cell, pose = game.pose) {
  if (axisName(pose.u) !== 'D') throw new RangeError('只有材料 U 墨面真实朝下时才可转印。');
  const n = pose.u, a = pose.e;
  const offsets = [[0,0,0], a, [2*a[0],2*a[1],2*a[2]], cross(a,n)];
  const [gx,gy] = cell;
  // 世界格 (x,y) 的像素原点为 (9x, 9(2-y))；E 映射像素右、N 映射像素上；格中心局部 (4,4)。
  const originX = CELL*gx, originY = CELL*(BOARD.depth-1-gy);
  return offsets
    .map(([ox,oy]) => {
      const localX = 4+ox, localY = 4-oy;
      const px = originX+localX, py = originY+localY;
      return py*IMAGE_WIDTH+px;
    })
    .sort((p,q) => p-q);
}
export const imageKeys = game => [...new Set(Object.values(game.ground).flat())].sort((a,b) => a-b);

function activeOrder(game) {
  if (!game.order1.delivered) return 'order1';
  return game.order2 && !game.order2.delivered ? 'order2' : null;
}

function nextCell(game, direction) {
  const [dx,dy] = stepOffset[direction];
  return [game.position[0]+dx, game.position[1]+dy];
}

export function canRoll(game, direction) {
  if (!Object.hasOwn(stepOffset, direction)) return false;
  const [x,y] = nextCell(game, direction);
  return x>=0 && x<BOARD.width && y>=0 && y<BOARD.depth;
}

// 一次真实滚落原子。棋盘外拒绝：不耗墨、不改姿态、步数、旧印和交付。
export function roll(game, direction) {
  if (!Object.hasOwn(stepOffset, direction)) throw new RangeError('只能向 E/W/N/S 相邻格滚落。');
  if (!canRoll(game, direction)) throw new RangeError('棋盘外的滚动原子已拒绝，现场未改。');
  const pose = rollPose(game.pose, direction);
  const position = nextCell(game, direction);
  const stepNo = game.rolls.length+1;
  const faceDown = axisName(pose.u);
  const wet = faceDown==='D' && game.ink>0;
  const dry = faceDown==='D' && game.ink===0;
  const contact = wet ? 'wet' : dry ? 'dry' : 'none';
  const pixelKeys = wet ? stampPixelKeys({...game, pose}, position) : [];
  const next = {
    ...game,
    position,
    pose,
    ink: wet ? game.ink-1 : game.ink,
    ground: wet
      ? {...game.ground, [cellKey(...position)]:[...new Set([...(game.ground[cellKey(...position)] ?? []), ...pixelKeys])].sort((a,b)=>a-b)}
      : game.ground,
    order1:{...game.order1},
    order2:game.order2 ? {...game.order2} : null,
  };
  const active = activeOrder(game);   // 注意：用滚落前的活动单判断本接触归属
  const entry = {
    step:stepNo, direction, from:game.position.slice(), to:position.slice(),
    poseBefore:clone(game.pose), poseAfter:clone(pose),
    inkFace:faceDown, contact, inkAfter:next.ink,
    pixelKeys, order:null,
  };
  if (wet && active) {
    // 活动单期间的每次真实湿接触都是本单新印，全部留痕；
    // 其中落在本单目标格的那次才满足交付前置，旧章不能冒充。
    const order = next[active];
    order.stampRolls = [...order.stampRolls, stepNo];
    entry.order = order.id;
    if (eqCell(position, order.target)) order.stamped = true;
  }
  // 真实走到目标新印之后，再入交付口才交付；早到不交付，标签不能伪造。
  const activeAfter = activeOrder(next);
  if (activeAfter && eqCell(position, BOARD.port)) {
    const order = next[activeAfter];
    if (order.stamped && order.deliveryRoll===null) {
      order.delivered = true;
      order.deliveryRoll = stepNo;
      entry.delivery = order.id;
    }
  }
  next.rolls = [...game.rolls, entry];
  return next;
}

export function rollMany(game, directions) {
  return [...directions].reduce((current, direction) => roll(current, direction), game);
}

// 首单交付后承接同一笔续单：不补墨、不重置实体；无墨则拒绝承诺并保留现场。
export function acceptFollowUp(game) {
  if (!game.order1.delivered) throw new RangeError('首单尚未真实交付，不能提前接续单。');
  if (game.order2) throw new RangeError('续单已承接，不能重复开单。');
  if (game.ink === 0) throw new RangeError('实体已无墨，拒绝承诺续单；首单完成现场保留。');
  return {...game, order2:{...ORDER2, stamped:false, delivered:false, stampRolls:[], deliveryRoll:null}};
}

export function currentPoseNames(game) { return poseNames(game.pose); }
export {cellKey};
