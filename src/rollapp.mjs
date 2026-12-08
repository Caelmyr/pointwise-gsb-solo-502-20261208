// 实体滚印关 · 原生页面应用：棋盘、真实滚落、路线采用、订单与冷开
import {roll, canRoll, acceptSource, newGame, acceptFollowUp, imageKeys, currentPoseNames,
  BOARD, IMAGE_WIDTH, IMAGE_HEIGHT, cellKey} from './stamp.mjs';
import {completionPlans, defaultPlan, inkSavingPlan, verifyPlan} from './planner.mjs';
import {packGame, reopenGame, contactLedger} from './rollarchive.mjs';
import {encodePng, boardPixels} from './png.mjs';

const SHELF = 'edge-pointer-roll-v1-cold';
if (typeof document !== 'undefined') mount();

function mount() {
  const $ = id => document.getElementById(id);
  let game = null;
  let queue = [];          // 已采用路线的剩余真实滚动
  let plans = [];
  let message = '先在实跨台用普通来料换原针、下载原档，再从下方上传该普通档开局。';

  const say = text => { message = text; render(); };
  const fail = error => { message = error.message; render(); };
  const act = fn => { try { fn(); } catch (error) { fail(error); } render(); };

  function download(name, content, type) {
    const url = URL.createObjectURL(content instanceof Blob ? content : new Blob([content], {type}));
    const link = document.createElement('a');
    link.href = url; link.download = name; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }
  const pngBytes = () => encodePng(IMAGE_WIDTH, IMAGE_HEIGHT, boardPixels(IMAGE_WIDTH, IMAGE_HEIGHT, imageKeys(game ?? {ground:{}})));

  function setGame(next, note) {
    game = next;
    queue = [];
    plans = [];
    if (note) message = note;
    localStorage.setItem(SHELF, packGame(game));
    render();
  }

  // manual=true 表示玩家手动滚落或换局，旧的已采用队列作废（中局重排）；
  // 采用路线内部的连续执行 manual=false，队列由调用方推进，不能被中途清空。
  function doRoll(direction, manual=true) {
    if (!game) throw new RangeError('请先上传普通原件开局。');
    if (!canRoll(game, direction)) throw new RangeError('棋盘外的滚动原子已拒绝：不耗墨、不改姿态、步数、旧印和交付。');
    const before = game.rolls.length;
    const next = roll(game, direction);
    const entry = next.rolls[before];
    game = next;
    plans = [];
    if (manual) queue = [];
    localStorage.setItem(SHELF, packGame(game));
    const contact = entry.contact === 'wet' ? `湿接触转印（余墨 ${entry.inkAfter}）`
      : entry.contact === 'dry' ? '干接触：墨面朝下但墨已干，不留新墨' : '其他面着地，不印不扣';
    message = `第 ${entry.step} 滚向 ${direction} → (${entry.to.join(',')})，${contact}${entry.delivery ? `，${entry.delivery}入交付口完成` : ''}。`;
  }

  function drawBoard() {
    const canvas = $('roll-board');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const scale = 10;
    ctx.fillStyle = '#eef5ee';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const cellAt = (x, y) => [x*9*scale, (BOARD.depth-1-y)*9*scale];

    for (let y=0; y<BOARD.depth; y++) for (let x=0; x<BOARD.width; x++) {
      const [px, py] = cellAt(x, y);
      const isTarget = x===BOARD.target[0] && y===BOARD.target[1];
      const isPort = x===BOARD.port[0] && y===BOARD.port[1];
      ctx.fillStyle = isPort ? '#f3d9a4' : isTarget ? '#dcebd8' : '#fbfcf5';
      ctx.fillRect(px+1, py+1, 9*scale-2, 9*scale-2);
      ctx.strokeStyle = '#9db4a6';
      ctx.strokeRect(px+1.5, py+1.5, 9*scale-3, 9*scale-3);
      ctx.fillStyle = '#5d7268';
      ctx.font = '12px monospace';
      ctx.fillText(`(${x},${y})${isTarget ? ' 目标' : ''}${isPort ? ' 交付口' : ''}`, px+5, py+15);
      const keys = game?.ground[cellKey(x,y)] ?? [];
      ctx.fillStyle = '#10140f';
      for (const key of keys) {
        const gx = key % IMAGE_WIDTH, gy = Math.floor(key / IMAGE_WIDTH);
        ctx.fillRect(gx*scale, gy*scale, scale, scale);
      }
    }

    if (game) {
      const [cx, cy] = cellAt(game.position[0], game.position[1]);
      ctx.fillStyle = 'rgba(32,76,64,.92)';
      ctx.fillRect(cx+22, cy+26, 46, 46);
      ctx.strokeStyle = '#f0cb78';
      ctx.lineWidth = 2;
      ctx.strokeRect(cx+22, cy+26, 46, 46);
      const pose = currentPoseNames(game);
      ctx.fillStyle = '#f7e5b5';
      ctx.font = 'bold 13px monospace';
      ctx.fillText(`实体 (${game.position.join(',')})`, cx+4, cy+22);
      ctx.font = '11px monospace';
      ctx.fillText(`墨面→${pose.u}`, cx+25, cy+44);
      ctx.fillText(`针→${pose.e}`, cx+25, cy+58);
      ctx.fillText(`短支→${pose.s}`, cx+25, cy+72);
      ctx.lineWidth = 1;
    }
  }

  function planText(plan, label) {
    return `${label}：${plan.directions.join('')}（${plan.rolls} 滚 · 湿接触 ${plan.wetContacts} 次 · 到口余墨 ${plan.inkLeft}）`;
  }

  function drawPreview() {
    const canvas = $('roll-preview');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const scale = 6;  // 36×27 → 216×162 的纯放大预览
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#000000';
    for (const key of imageKeys(game ?? {ground:{}})) {
      const gx = key % IMAGE_WIDTH, gy = Math.floor(key / IMAGE_WIDTH);
      ctx.fillRect(gx*scale, gy*scale, scale, scale);
    }
  }

  function render() {
    drawBoard();
    drawPreview();
    $('roll-message').textContent = message;
    if (!game) {
      $('roll-status').textContent = '尚未开局。';
      $('roll-contact-log').replaceChildren();
      $('plan-default').disabled = true;
      $('plan-saving').disabled = true;
      $('plan-step').disabled = true;
      $('plan-finish').disabled = true;
      $('plan-search').disabled = true;
      $('followup').disabled = true;
      $('plan-queue').textContent = '';
      for (const direction of ['E','W','N','S']) $(`roll-${direction}`).disabled = true;
      return;
    }
    const pose = currentPoseNames(game);
    const o1 = game.order1, o2 = game.order2;
    $('roll-status').textContent =
      `原针 ${game.serial} · 步数 ${game.rolls.length} · 余墨 ${game.ink}/2 · 位置 (${game.position.join(',')}) · `
      + `墨面法向 ${pose.u} · 固定针 ${pose.e} · 短支 ${pose.s}\n`
      + `首单：目标新印 ${o1.stampRolls.length ? '第 '+o1.stampRolls.join('/')+' 滚' : '未印'} · `
      + `${o1.delivered ? '已于第 '+o1.deliveryRoll+' 滚交付（已锁单）' : '未交付'}`
      + (o2 ? `\n续单：目标新印 ${o2.stampRolls.length ? '第 '+o2.stampRolls.join('/')+' 滚' : '未印'} · `
        + `${o2.delivered ? '已于第 '+o2.deliveryRoll+' 滚交付' : '未交付'}` : '');

    $('roll-contact-log').replaceChildren(...game.rolls.map(entry => {
      const li = document.createElement('li');
      li.textContent = `#${entry.step} ${entry.direction} (${entry.from.join(',')})→(${entry.to.join(',')}) `
        + `墨面${entry.inkFace} ${entry.contact === 'wet' ? '湿印' : entry.contact === 'dry' ? '干落' : '不印'} 余墨${entry.inkAfter}`
        + (entry.order ? ` 【${entry.order}新印】` : '') + (entry.delivery ? ` 【${entry.delivery}交付】` : '');
      return li;
    }));

    for (const direction of ['E','W','N','S']) $(`roll-${direction}`).disabled = !canRoll(game, direction);
    const d = defaultPlan(plans), s = inkSavingPlan(plans);
    $('plan-search').disabled = false;
    $('plan-default').disabled = !d;
    $('plan-saving').disabled = !s;
    $('plan-default').textContent = d ? planText(d, '默认·较早交付') : '默认·较早交付（无可执行单）';
    $('plan-saving').textContent = s ? planText(s, '相反取舍·留墨续接') : '相反取舍·留墨续接（无第二损益）';
    $('plan-step').disabled = !queue.length;
    $('plan-finish').disabled = !queue.length;
    $('plan-queue').textContent = queue.length ? `已采用剩余真实滚动：${queue.join('')}` : '尚未采用路线；预览不盖章，只有真实滚落才接触。';
    $('followup').disabled = o1.delivered === false || !!o2;
    $('followup').textContent = !o1.delivered ? '承接续单（首单交付后开启）'
      : o2 ? '续单已承接' : game.ink === 0 ? '续单不可承接：已无墨（现场保留）' : '承接续单（不补墨、不重置实体）';
  }

  function adopt(plan) {
    verifyPlan(game, plan.directions);   // 先真实复算整条路线
    const remaining = plan.directions.slice(1);
    doRoll(plan.directions[0], false);   // 采用即实际执行第一滚（不动队列）
    queue = remaining;                   // 再接上本方案剩余真实滚动
    message = `已采用并实际执行第一滚 ${plan.directions[0]}，剩余路线 ${queue.join('') || '（已完成）'}；采用不重置墨、姿态、旧章与交付。`;
    render();
  }

  for (const direction of ['E','W','N','S']) {
    $(`roll-${direction}`).addEventListener('click', () => act(() => doRoll(direction)));
  }
  $('plan-search').addEventListener('click', () => act(() => {
    if (!game) throw new RangeError('请先上传普通原件开局。');
    plans = completionPlans(game);
    message = plans.length
      ? `从当前真实现场搜出 ${plans.length} 个互不支配方案。默认先保较早交付；另一按钮给出相反损益安排。`
      : '当前订单已无真实可完成路线（或已全部交付）。';
  }));
  $('plan-default').addEventListener('click', () => act(() => adopt(defaultPlan(plans))));
  $('plan-saving').addEventListener('click', () => act(() => adopt(inkSavingPlan(plans))));
  $('plan-step').addEventListener('click', () => act(() => {
    const direction = queue.shift();
    doRoll(direction, false);
  }));
  $('plan-finish').addEventListener('click', () => act(() => {
    while (queue.length) doRoll(queue.shift(), false);
  }));
  $('followup').addEventListener('click', () => act(() => setGame(acceptFollowUp(game), '续单已承接：沿用同一实体、原地墨迹和实际余墨。')));
  $('roll-cold-save').addEventListener('click', () => act(() => {
    localStorage.setItem(SHELF, packGame(game));
    message = '冷页现场已存入本机；下载的冷档可在独立 390px 冷页面打开继续。';
  }));
  $('roll-cold-reopen').addEventListener('click', () => act(() => {
    const text = localStorage.getItem(SHELF);
    if (!text) throw new RangeError('本机还没有冷存现场。');
    setGame(reopenGame(text), '已从真实动作复演冷开，墨、姿态、旧章与交付均由接触账重建。');
  }));
  $('roll-download-cold').addEventListener('click', () => act(() =>
    download(`roll-cold-step${game.rolls.length}.json`, packGame(game), 'application/json')));
  $('roll-download-png').addEventListener('click', () => act(() =>
    download('roll-ground-36x27.png', new Blob([pngBytes()], {type:'image/png'}), 'image/png')));
  $('roll-download-ledger').addEventListener('click', () => act(() =>
    download('roll-contacts.json', JSON.stringify(contactLedger(game), null, 2), 'application/json')));
  $('roll-source').addEventListener('change', async event => {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const source = acceptSource(text);
      setGame(newGame(source), `已复演核实普通原件：原针号 ${source.serial}，U/E 无跨折，本局只接受此针姿态为起点。`);
    } catch (error) { fail(error); }
  });
  $('roll-cold-file').addEventListener('change', async event => {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      setGame(reopenGame(text), '冷档已通过原输入与真实动作复演验真并冷开。');
    } catch (error) { fail(error); }
  });
  $('roll-reset').addEventListener('click', () => act(() => {
    if (!game) throw new RangeError('尚未开局。');
    setGame(newGame({serial:game.serial, history:game.sourceHistory}), '已用同一核实原件重开本局；旧局现场未被带进新局。');
  }));

  const saved = localStorage.getItem(SHELF);
  if (saved) {
    try { game = reopenGame(saved); message = '已从本机冷存复演恢复现场；也可上传普通原件另开新局。'; }
    catch { game = null; }
  }
  render();
}
