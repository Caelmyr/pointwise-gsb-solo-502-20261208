import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import {axisName, axisVectors, cross, dot, initialPose, poseNames, rollPose, rotateVector} from '../src/cube.mjs';
import {acceptFollowUp, acceptSource, BOARD, cellKey, imageKeys, INK_LIMIT, newGame, roll, rollMany, stampPixelKeys} from '../src/stamp.mjs';
import {completionPlans, defaultPlan, inkSavingPlan, isDominated, pareto, verifyPlan} from '../src/planner.mjs';
import {assertReplayMatches, contactLedger, packGame, reopenGame} from '../src/rollarchive.mjs';
import {boardPixels, encodePng} from '../src/png.mjs';
import {newPointer} from '../src/bench.mjs';

const sourceArchive = (serial='RP-700', log=[]) => JSON.stringify({
  version:1, work:false,
  pointer:{serial, face:'U', arrow:'E', wear:0, log:log.map(to => ({from:'U', to, prior:'E', arrow:'E', axis:'N', rim:'EU', contact:1, drag:1}))},
  order:{maxMoves:8, maxWear:9, guard:''}, sealed:null, receivers:{}, active:null,
});
const start = () => newGame(acceptSource(sourceArchive()));

// ---- 刚体几何 ----
test('cube | 初始姿态为墨面朝 U、针朝 E、短支朝 S，且三轴两两垂直', () => {
  const pose = initialPose();
  assert.deepEqual(poseNames(pose), {u:'U', e:'E', s:'S'});
  assert.equal(dot(pose.u, pose.e), 0);
  assert.equal(dot(pose.e, pose.s), 0);
  assert.deepEqual(cross(pose.e, pose.u), axisVectors.S);
});

test('cube | 两次向东滚：墨面 U→E→D，针 E→D→W，短支 S 始终不镜向', () => {
  const p1 = rollPose(initialPose(), 'E');
  assert.deepEqual(poseNames(p1), {u:'E', e:'D', s:'S'});
  const p2 = rollPose(p1, 'E');
  assert.deepEqual(poseNames(p2), {u:'D', e:'W', s:'S'});
  // 四个方向的逆滚都回到原姿态
  for (const d of ['E','W','N','S']) {
    const back = {E:'W', W:'E', N:'S', S:'N'}[d];
    assert.deepEqual(rollPose(rollPose(initialPose(), d), back), initialPose());
  }
});

test('cube | 旋转保持刚体正交性，针永远在墨面切平面内', () => {
  let pose = initialPose();
  for (const d of ['E','N','W','S','S','E']) {
    pose = rollPose(pose, d);
    assert.equal(dot(pose.u, pose.e), 0);
    assert.equal(dot(pose.e, pose.s), 0);
    assert.deepEqual(cross(pose.e, pose.u), pose.s);  // 短支 = 针 × 墨面法向，刚体保持
  }
});

// ---- 开局与接触账 ----
test('stamp | 首两滚的真实姿态、墨量与 (2,1) 实印像素完全符合规格', () => {
  let g = start();
  g = roll(g, 'E');
  assert.deepEqual(g.position, [1,1]);
  assert.deepEqual(poseNames(g.pose), {u:'E', e:'D', s:'S'});
  assert.equal(g.ink, 2);
  assert.deepEqual(imageKeys(g), []);
  g = roll(g, 'E');
  assert.deepEqual(g.position, [2,1]);
  assert.deepEqual(poseNames(g.pose), {u:'D', e:'W', s:'S'});
  assert.equal(g.ink, 1);
  const contact = g.rolls[1];
  assert.equal(contact.contact, 'wet');
  assert.deepEqual(contact.pixelKeys, [488,489,490,526]);
  assert.deepEqual(imageKeys(g), [488,489,490,526]);
  // 本格局部像素 (4,4),(3,4),(2,4),(4,5)
  assert.deepEqual(stampPixelKeys(g, [2,1]), [488,489,490,526]);
});

test('stamp | 棋盘外滚动原子被拒绝，不耗墨、不改姿态、步数、旧印和交付', () => {
  const g = start();
  assert.throws(() => roll(g, 'W'), /棋盘外/); // (0,1) 向西出界
  assert.deepEqual(g.position, [0,1]);
  assert.equal(g.rolls.length, 0);
  assert.equal(g.ink, 2);
  assert.throws(() => roll(g, 'X'), /E\/W\/N\/S/);
  const corner = rollMany(start(), ['E','E','N']);   // (2,2) 已贴北边界
  assert.throws(() => roll(corner, 'N'), /棋盘外/);
  assert.equal(corner.rolls.length, 3);
  assert.equal(corner.ink, 1);
});

test('stamp | 墨面朝下但墨干为合法干滚落，不产生新墨，旧印不变', () => {
  let g = rollMany(start(), ['E','E','W','E']); // EE 后 W 回 (1,1) 再 E 回 (2,1)
  assert.equal(g.ink, 0);
  assert.deepEqual(g.position, [2,1]);
  const last = g.rolls.at(-1);
  assert.equal(last.contact, 'wet');       // 第二次湿印同格
  assert.deepEqual(last.pixelKeys, [488,489,490,526]);
  const before = imageKeys(g);
  g = rollMany(g, ['W','E']);              // 墨尽后离开再滚落同格
  assert.equal(g.rolls.at(-1).contact, 'dry');
  assert.equal(g.ink, 0);
  assert.deepEqual(imageKeys(g), before);
  // 干滚落仍是真实刚体转动：中间姿态确实变过，终姿态与离格前不同再转回
  assert.notDeepEqual(g.rolls.at(-2).poseAfter, g.rolls.at(-1).poseAfter);
  assert.equal(g.rolls.at(-1).pixelKeys.length, 0);  // 干接触不产生像素
});

// ---- EE vs EEWE 反例 ----
test('counterexample | EE 与 EEWE 终位置、姿态、地面像素完全相同，耗墨与接触账不同', () => {
  const a = rollMany(start(), ['E','E']);
  const b = rollMany(start(), ['E','E','W','E']);
  assert.deepEqual(b.position, a.position);
  assert.deepEqual(b.pose, a.pose);
  assert.deepEqual(imageKeys(b), imageKeys(a));
  assert.equal(a.ink, 1);
  assert.equal(b.ink, 0);
  assert.equal(a.rolls.filter(r => r.contact==='wet').length, 1);
  assert.equal(b.rolls.filter(r => r.contact==='wet').length, 2);
  // 不能按墨格并集统计耗墨：同格重复湿接触必须各自扣墨
  const ledger = contactLedger(b);
  assert.equal(ledger.groundPixels.length, 4);
  assert.equal(ledger.contacts.filter(c => c.contact==='wet').length, 2);
  assert.equal(ledger.inkLeft, 0);
  // 几何与并集相同也不能白造墨：后续真实滚落只能留干接触，旧印不变
  const dried = rollMany(b, ['W','E']);
  assert.equal(dried.rolls.at(-1).contact, 'dry');
  assert.deepEqual(imageKeys(dried), [488,489,490,526]);
});

// ---- 两条可核首单 ----
test('orders | EESWNEE 七滚两实印到口余零，SEEENWWEE 九滚一实印到口余一', () => {
  const a = rollMany(start(), [...'EESWNEE']);
  assert.equal(a.rolls.length, 7);
  assert.deepEqual(a.position, BOARD.port);
  assert.equal(a.ink, 0);
  assert.deepEqual(a.order1.stampRolls, [2,5]);
  assert.equal(a.order1.deliveryRoll, 7);
  assert.equal(a.order1.delivered, true);
  const wetA = a.rolls.filter(r => r.contact==='wet');
  assert.deepEqual(wetA.map(r => r.to.join(',')), ['2,1','1,1']);

  const b = rollMany(start(), [...'SEEENWWEE']);
  assert.equal(b.rolls.length, 9);
  assert.deepEqual(b.position, BOARD.port);
  assert.equal(b.ink, 1);
  assert.deepEqual(b.order1.stampRolls, [7]);
  assert.equal(b.order1.deliveryRoll, 9);
  assert.deepEqual(b.rolls.filter(r => r.contact==='wet').map(r => r.step), [7]);
});

test('orders | 未先目标新印就进交付口不交付，标签无法伪造；交付后锁单', () => {
  const early = rollMany(start(), ['E','E','E']); // 直达 (3,1)，无目标新印
  assert.deepEqual(early.position, BOARD.port);
  assert.equal(early.order1.delivered, false);
  assert.equal(early.order1.deliveryRoll, null);
  const done = rollMany(start(), [...'EESWNEE']);
  const locked = roll(done, 'W'); // 已锁单后继续滚也不能补印/重复交付
  assert.equal(locked.order1.deliveryRoll, 7);
  assert.deepEqual(locked.order1.stampRolls, [2,5]);
  assert.equal(locked.rolls.at(-1).delivery, undefined);
});

test('orders | 续单沿用同实体与余墨，省墨首单后 NWWWSEEE 第17滚才交付', () => {
  let g = rollMany(start(), [...'SEEENWWEE']);      // 9 滚，余 1
  g = acceptFollowUp(g);
  assert.equal(g.order2.stamped, false);
  g = rollMany(g, [...'NWWWSEEE']);
  assert.equal(g.rolls.length, 17);
  assert.deepEqual(g.order2.stampRolls, [16]);
  assert.equal(g.order2.deliveryRoll, 17);
  assert.equal(g.ink, 0);
  // 前 16 滚结束时尚未交付
  const mid = rollMany(acceptFollowUp(rollMany(start(), [...'SEEENWWEE'])), [...'NWWWSEEE'].slice(0,7));
  assert.equal(mid.rolls.length, 16);
  assert.equal(mid.order2.stamped, true);
  assert.equal(mid.order2.delivered, false);
});

test('orders | 无墨拒绝承诺续单并保留首单现场，旧章不能充本单新印', () => {
  const dry = rollMany(start(), [...'EESWNEE']);
  assert.equal(dry.ink, 0);
  assert.throws(() => acceptFollowUp(dry), /无墨/);
  assert.equal(dry.order1.delivered, true);
  assert.equal(dry.order2, null);
});

// ---- 规划器 ----
test('planner | 实时搜索给出 7 滚/余0 与 9 滚/余1 两个互不支配方案并可真实采用', () => {
  const plans = completionPlans(start());
  const d = defaultPlan(plans), s = inkSavingPlan(plans);
  assert.equal(d.rolls, 7); assert.equal(d.inkLeft, 0);     // 默认：较早交付
  assert.equal(s.rolls, 9); assert.equal(s.inkLeft, 1);     // 相反损益：留墨续接
  for (const plan of plans) assert.equal(isDominated(plans, plan), false);
  const executed = verifyPlan(start(), d.directions);
  assert.equal(executed.order1.delivered, true);
  assert.equal(executed.ink, 0);
  // 规格给出的两条示例真路线同样可被真实采用并兑现各自损益
  const early = verifyPlan(start(), [...'EESWNEE']);
  assert.deepEqual([early.order1.stampRolls, early.order1.deliveryRoll, early.ink], [[2,5], 7, 0]);
  const saving = verifyPlan(start(), [...'SEEENWWEE']);
  assert.deepEqual([saving.order1.stampRolls, saving.order1.deliveryRoll, saving.ink], [[7], 9, 1]);
  // 两条示例损益必须都出现在非支配前沿里
  const front = plans.map(p => `${p.rolls}/${p.inkLeft}`);
  assert(front.includes('7/0') && front.includes('9/1'));
});

test('planner | 被更快且留墨不少的方案压住的方案不得进入采用集', () => {
  const plans = [{directions:['E'], rolls:7, inkLeft:0, wetContacts:2},
    {directions:['W'], rolls:9, inkLeft:0, wetContacts:2},
    {directions:['N'], rolls:9, inkLeft:1, wetContacts:1}];
  const front = pareto(plans);
  assert.deepEqual(front.map(p => p.directions[0]), ['E','N']);
  assert.equal(isDominated(plans, plans[1]), true);
});

test('planner | 中局重排不重置已耗墨、姿态、旧章与交付，续单也能从实际姿态构造', () => {
  let g = rollMany(start(), ['E','E']);            // 已印一次余 1
  const plans = completionPlans(g);
  const d = defaultPlan(plans);
  const finished = verifyPlan(g, d.directions);
  assert.equal(finished.rolls.length, 2+d.rolls);
  assert.equal(finished.order1.stampRolls[0], 2);  // 旧印保留
  assert.equal(finished.ink, 0);
  assert.equal(finished.order1.delivered, true);
  let withFollow = acceptFollowUp(rollMany(start(), [...'SEEENWWEE']));
  const followPlans = completionPlans(withFollow);
  const follow = defaultPlan(followPlans);
  const done = verifyPlan(withFollow, follow.directions);
  assert.equal(done.order2.delivered, true);
  assert.ok(done.order2.stampRolls.includes(16));
  assert.equal(done.order2.deliveryRoll, 17);
});

// ---- 冷开档案 ----
test('archive | 冷档只存真实动作，复演重建全部现场且逐字段对账', () => {
  const g = rollMany(start(), [...'EESWNEE']);
  const text = packGame(g);
  const reopened = assertReplayMatches(text, g);
  assert.equal(reopened.serial, g.serial);
  assert.deepEqual(reopened.ground, g.ground);
});

test('archive | 篡改墨量、姿态、像素、提前交付标签均被拒绝', () => {
  const g = rollMany(start(), ['E','E']);
  const tampered = JSON.parse(packGame(g));
  tampered.route = ['E'];
  assert.throws(() => assertReplayMatches(JSON.stringify(tampered), g), /接触|冲突|像素/);
  const fake = JSON.parse(packGame(rollMany(start(), [...'EESWNEE'])));
  delete fake.route;
  assert.throws(() => reopenGame(JSON.stringify(fake)), /结构/);
  const wrongSerial = JSON.parse(packGame(g));
  wrongSerial.serial = 'FAKE';
  // 冷开时与当前真实现场对账：针号被篡改必须被抓
  assert.throws(() => assertReplayMatches(JSON.stringify(wrongSerial), g), /serial 冲突|原针/);
  // 冷档结构损坏直接拒绝
  const broken = JSON.parse(packGame(g));
  broken.order2OpenedAt = '9';
  assert.throws(() => reopenGame(JSON.stringify(broken)), /结构/);
});

test('archive | 续单已新印未交付的中局冷开保持未交付，最后一滚才办成', () => {
  let g = acceptFollowUp(rollMany(start(), [...'SEEENWWEE']));
  g = rollMany(g, [...'NWWWSEEE'].slice(0,7));
  assert.equal(g.order2.delivered, false);
  const reopened = assertReplayMatches(packGame(g), g);
  assert.equal(reopened.order2.delivered, false);
  const finished = roll(reopened, 'E');
  assert.equal(finished.order2.deliveryRoll, 17);
  assert.equal(finished.order2.delivered, true);
});

test('archive | 两个指定冷开中局独立复演：早交两滚已印、省墨印中目标未到口', () => {
  // 中局甲：早交方案实际两滚，已在 (2,1) 实印一次，余 1，未交付
  const early = rollMany(start(), ['E','E']);
  const earlyCold = assertReplayMatches(packGame(early), early);
  assert.equal(earlyCold.ink, 1);
  assert.deepEqual(earlyCold.order1.stampRolls, [2]);
  assert.equal(earlyCold.order1.delivered, false);
  assert.deepEqual(imageKeys(earlyCold), [488,489,490,526]);
  // 冷页继续真实交付
  const earlyDone = rollMany(earlyCold, ['S','W','N','E','E']);
  assert.equal(earlyDone.order1.delivered, true);
  assert.equal(earlyDone.order1.deliveryRoll, 7);

  // 中局乙：省墨方案走到第 7 滚，目标 (1,1) 已实印但实体尚未进交付口，余 1
  const saving = rollMany(start(), [...'SEEENWWEE'].slice(0,7));
  assert.deepEqual(saving.position, [1,1]);
  assert.equal(saving.order1.stamped, true);
  assert.equal(saving.order1.delivered, false);
  const savingCold = assertReplayMatches(packGame(saving), saving);
  assert.equal(savingCold.order1.delivered, false);
  const savingDone = rollMany(savingCold, ['E','E']);
  assert.equal(savingDone.order1.deliveryRoll, 9);
  assert.equal(savingDone.ink, 1);
});

test('archive | 锁单后追加动作的冷档与现场对账失败', () => {
  const done = rollMany(start(), [...'EESWNEE']);
  const extra = roll(done, 'W');
  assert.throws(() => assertReplayMatches(packGame(extra), done), /冲突|步数/);
});

// ---- 原件验真 ----
test('source | 只接受 U/E 无折普通原件，拒绝有跨路、错姿态与坏历史', () => {
  assert.throws(() => acceptSource(sourceArchive('X', ['E'])), /无已走折/);
  const bad = JSON.parse(sourceArchive());
  bad.pointer.arrow = 'N';
  assert.throws(() => acceptSource(JSON.stringify(bad)), /复演冲突|起点/);
  const broken = JSON.parse(sourceArchive());
  broken.pointer.log = [{from:'U', to:'E'}];
  assert.throws(() => acceptSource(JSON.stringify(broken)), /无已走折/);
  assert.equal(acceptSource(sourceArchive('NEEDLE-1')).serial, 'NEEDLE-1');
  assert.throws(() => acceptSource('{'), /JSON|未识别/);
});

// ---- 原生 PNG ----
test('png | 36×27 RGBA 编码可被标准解码器还原，无墨透明、有墨纯黑并集', () => {
  const g = rollMany(start(), ['E','E']);
  const bytes = encodePng(36, 27, boardPixels(36, 27, imageKeys(g)));
  assert.deepEqual([...bytes.slice(0,8)], [137,80,78,71,13,10,26,10]);
  const idat = extractIdat(bytes);
  const decoded = zlib.inflateSync(idat);
  // 解码长度 = height 个过滤字节 + 36*27*4
  assert.equal(decoded.length, 27 + 36*27*4);
  const pixels = boardPixels(36, 27, imageKeys(g));
  for (const key of [488,489,490,526]) assert.deepEqual([...pixels.slice(key*4, key*4+4)], [0,0,0,255]);
  assert.deepEqual([...pixels.slice(0,4)], [0,0,0,0]);
});

function extractIdat(bytes) {
  let offset = 8;
  const u32be = index => (bytes[index]<<24 | bytes[index+1]<<16 | bytes[index+2]<<8 | bytes[index+3]) >>> 0;
  while (offset < bytes.length) {
    const length = u32be(offset);
    const type = String.fromCharCode(...bytes.subarray(offset+4, offset+8));
    if (type === 'IDAT') return bytes.subarray(offset+8, offset+8+length);
    offset += 12 + length;
  }
  throw new Error('IDAT not found');
}

test('png | 同像素重叠按并集显示，重复湿印不扩大地面墨像', () => {
  const g = rollMany(start(), ['E','E','W','E']);
  assert.deepEqual(imageKeys(g), [488,489,490,526]);
  const pixels = boardPixels(36, 27, imageKeys(g));
  let black = 0;
  for (let i=3; i<pixels.length; i+=4) if (pixels[i]===255) black++;
  assert.equal(black, 4);
});

test('ledger | 两个完成记录分别保存原件、新接触步号与入交付口步号', () => {
  const a = contactLedger(rollMany(start(), [...'EESWNEE']));
  assert.equal(a.serial, 'RP-700');
  assert.deepEqual(a.order1.stampRolls, [2,5]);
  assert.equal(a.order1.deliveryRoll, 7);
  const b0 = acceptFollowUp(rollMany(start(), [...'SEEENWWEE']));
  const b = contactLedger(rollMany(b0, [...'NWWWSEEE']));
  assert.deepEqual(b.order1.stampRolls, [7]);
  assert.equal(b.order1.deliveryRoll, 9);
  assert.deepEqual(b.order2.stampRolls, [16]);
  assert.equal(b.order2.deliveryRoll, 17);
});

test('stamp | 新关不动原台：原针自身跨折模型仍是独立 API', () => {
  const p = newPointer('K');
  assert.deepEqual([p.face, p.arrow, p.log.length], ['U','E',0]);
  assert.equal(rotateVector('E', axisVectors.U).join(','), axisVectors.E.join(','));
  assert.equal(axisName(axisVectors.N), 'N');
});
