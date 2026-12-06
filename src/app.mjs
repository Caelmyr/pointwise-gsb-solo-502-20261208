import {adjacent, faces, pictureAxes, rims, vector, dot} from './hinge.mjs';
import {fold, newPointer, oldCounts, sealPointer} from './bench.mjs';
import {guidedFold, inOrder, orderLimits} from './order.mjs';
import {checkReceiver, fixtures, mountReceiver, readReceiver, stepReceiver} from './receiving.mjs';
import {pack, reopen} from './archive.mjs';

export function logCsv(pointer) {
  return 'pointer,step,from,to,old_arrow,arrow,hinge,rim,contact,drag\n'+pointer.log.map((row,i)=>
    [pointer.serial,i+1,row.from,row.to,row.prior,row.arrow,row.axis,row.rim,row.contact,row.drag].map(value=>`"${String(value).replaceAll('"','""')}"`).join(',')).join('\n')+'\n';
}

export function receipt(trial) {
  return {source:trial.source,fixture:trial.fixture,old:checkReceiver(trial).old,result:checkReceiver(trial).result,
    staged:trial.staged,reads:trial.reads};
}

if (typeof document!=='undefined') mount();

function mount() {
  const $=id=>document.getElementById(id);
  const shelf='edge-pointer-original-v1';
  let state={pointer:newPointer(),order:orderLimits(),work:false,sealed:null,receivers:{},active:null};
  for (const id of ['',...rims]) $('guard').add(new Option(id||'无',id));
  const text=(id,content)=>{ $(id).textContent=content; };
  const act=fn=>{
    try { text('message',fn()||''); }
    catch(error) { text('message',error.message); }
    render();
  };
  const bind=(id,fn)=>$(id).addEventListener('click',()=>act(fn));
  const button=(label,id,fn)=>{
    const node=document.createElement('button');
    node.id=id;node.textContent=label;node.className='secondary';
    node.addEventListener('click',()=>act(fn));
    return node;
  };
  const li=(row)=>{const node=document.createElement('li'); node.textContent=row; return node;};
  function download(name,content,type) {
    const url=URL.createObjectURL(content instanceof Blob?content:new Blob([content],{type}));
    const link=document.createElement('a'); link.href=url; link.download=name; link.click();
    setTimeout(()=>URL.revokeObjectURL(url),1500);
  }
  function screen(pointer) {
    const net=$('net'), ctx=net.getContext('2d');
    ctx.fillStyle='#eef5ee';ctx.fillRect(0,0,net.width,net.height);
    const slots={U:[151,8],W:[91,70],N:[151,70],E:[211,70],S:[271,70],D:[151,132]};
    for (const face of faces) {
      const [x,y]=slots[face],active=face===pointer.face;
      ctx.fillStyle=active?'#f0cd78':'#dce9e1';ctx.fillRect(x,y,56,56);
      ctx.strokeStyle=active?'#865715':'#9db4a6';ctx.strokeRect(x+.5,y+.5,55,55);
      ctx.fillStyle='#233e33';ctx.font='bold 15px monospace';ctx.fillText(face,x+5,y+16);
      if (!active) continue;
      const {up,right}=pictureAxes(face), p=vector(pointer.arrow);
      const dx=dot(p,vector(right)), dy=-dot(p,vector(up)), cx=x+29, cy=y+30;
      ctx.strokeStyle='#224638';ctx.lineWidth=3;ctx.beginPath();ctx.moveTo(cx-11*dx,cy-11*dy);
      ctx.lineTo(cx+17*dx,cy+17*dy);ctx.lineTo(cx+9*dx+6*dy,cy+9*dy-6*dx);
      ctx.moveTo(cx+17*dx,cy+17*dy);ctx.lineTo(cx+9*dx-6*dy,cy+9*dy+6*dx);ctx.stroke();ctx.lineWidth=1;
    }
  }
  function drawLegacy(pointer) {
    const can=$('old'),ctx=can.getContext('2d');
    const counts=oldCounts(pointer);
    ctx.fillStyle='#edf3e4';ctx.fillRect(0,0,can.width,can.height);
    ctx.fillStyle='#20473a';ctx.font='bold 15px monospace';
    ctx.fillText(`${counts.from} > ${counts.end}    ${counts.folds} FOLDS`,17,24);
    ctx.font='13px monospace';
    for (const [i,key] of rims.entries()) {
      const x=17+62*(i%4),y=53+27*Math.floor(i/4);
      ctx.fillText(`${key} ${counts.rims[key]??0}`,x,y);
    }
  }
  function renderReceiver() {
    text('sealed',state.sealed?`原封 ${state.sealed.seal}`:'先封一枚实际回U且朝E的针。');
    $('seal').disabled=!!state.sealed||state.pointer.face!=='U'||state.pointer.arrow!=='E'||!state.pointer.log.length;
    $('fixtures').replaceChildren(...Object.entries(fixtures).map(([key,jig])=>{
      const node=button(jig.name,`fit-${key}`,()=>{
        state={...state,active:key,receivers:{...state.receivers,[key]:state.receivers[key]??mountReceiver(state.sealed,key)}};
      });
      node.disabled=!state.sealed;node.setAttribute('aria-pressed',String(state.active===key));
      return node;
    }));
    $('receiver-live').hidden=!state.active;
    if (!state.active) return;
    const row=state.receivers[state.active], result=checkReceiver(row);
    text('current-fixture',`${fixtures[row.key].name} · ${row.fixture}`);
    text('receiver-position',`实面 ${row.face} · 针向 ${row.arrow} · 已压 ${row.reads.length} / 3 槽${row.staged?' · 当前待压':''}`);
    text('receiver-old',result.old==='signed'?'旧样签收 · U回U三折':'旧样待证');
    text('receiver-verdict',{accept:'实槽签收',reject:'实槽退回',pending:'实槽待补'}[result.result]);
    $('advance').disabled=!!row.staged||row.reads.length===3;
    $('measure').disabled=!row.staged;
    $('receiver-log').replaceChildren(...row.reads.map(item=>li(`${item.from}→${item.to} · 原轴 ${item.axis} · 真针 ${item.arrow} · ${item.expected===null?'槽罩住':`槽 ${item.expected}`} · ${{clear:'通',blocked:'不合',pending:'待读'}[item.result]}`)));
  }
  function render() {
    const {pointer,order,work}=state;
    text('position',`实面 ${pointer.face} · 针向 ${pointer.arrow} · 实跨 ${pointer.log.length} · 磨 ${pointer.wear}`);
    screen(pointer);drawLegacy(pointer);
    const possible=adjacent(pointer.face);
    $('face-controls').replaceChildren(...faces.map(face=>{
      const node=button(`跨至 ${face}`,`face-${face}`,()=>{
        const moved=state.work?guidedFold(state.pointer,face,state.order):fold(state.pointer,face);
        state={...state,pointer:moved};
      });
      node.disabled=!possible.includes(face);
      return node;
    }));
    $('fold-log').replaceChildren(...pointer.log.map(row=>li(`${row.from}→${row.to} · 铰轴 ${row.axis} · 针 ${row.prior}→${row.arrow} · ${row.rim} 磨${row.drag}`)));
    $('work').checked=work; $('moves').value=order.maxMoves; $('wear').value=order.maxWear; $('guard').value=order.guard;
    const checked=inOrder(pointer,order);
    text('order-review',`${work?'工单限位已开':'自由教学'} · ${checked.finished?'原针实到U/E':'等待实到U/E'}`);
    renderReceiver();
  }
  const moveReceiver=step=>{
    const key=state.active;
    state={...state,receivers:{...state.receivers,[key]:step(state.receivers[key])}};
  };
  bind('reset',()=>{state={...state,pointer:newPointer()};});
  bind('seal',()=>{state={...state,sealed:sealPointer(state.pointer),receivers:{},active:null};});
  bind('advance',()=>moveReceiver(stepReceiver));
  bind('measure',()=>moveReceiver(readReceiver));
  bind('download-receipt',()=>download('yoke-original.json',JSON.stringify(receipt(state.receivers[state.active]),null,2),'application/json'));
  bind('download-log',()=>download('actual-hinges.csv',logCsv(state.pointer),'text/csv'));
  bind('download-old',()=>$('old').toBlob(blob=>{ if (blob) download('old-rims.png',blob,'image/png'); }));
  bind('save',()=>{localStorage.setItem(shelf,pack(state));return '本台已保存。';});
  bind('reopen',()=>{state=reopen(localStorage.getItem(shelf)||'{}');return '已重开原档。';});
  bind('download-work',()=>download('edge-pointer.json',pack(state),'application/json'));
  $('import').addEventListener('change',async event=>{
    const file=event.target.files[0];
    if (!file) return;
    try { const value=await file.text();act(()=>{state=reopen(value);return '已导入原档。';}); }
    catch(error) { text('message',error.message); }
    event.target.value='';
  });
  $('order-form').addEventListener('submit',event=>{
    event.preventDefault();
    act(()=>{
      state={...state,work:$('work').checked,order:orderLimits({maxMoves:$('moves').valueAsNumber,maxWear:$('wear').valueAsNumber,guard:$('guard').value})};
      return '当前原针和已跨折保留。';
    });
  });
  render();
}
