import test from 'node:test';
import assert from 'node:assert/strict';
import {adjacent,dot,faces,pictureAxes,rims,transport,vector,wear} from '../src/hinge.mjs';
import {fold,newPointer,oldCounts,replay,sealPointer} from '../src/bench.mjs';
import {guidedFold,inOrder,orderLimits} from '../src/order.mjs';
import {checkReceiver,fixtures,mountReceiver,readReceiver,stepReceiver} from '../src/receiving.mjs';
import {pack,reopen} from '../src/archive.mjs';
import {logCsv,receipt} from '../src/app.mjs';

const make=(route='',serial='P-400')=>replay(serial,[...route]);
const accepted=()=>sealPointer(make('ENUSWU'));
const measured=trial=>readReceiver(stepReceiver(trial));
const checks=(trial,n=3)=>Array.from({length:n}).reduce(measured,trial);
const saved=(pointer,order=orderLimits(),sealed=null,receivers={},active=null)=>({pointer,order,sealed,receivers,active,work:true});

// Hinge geometry
test('hinge | a carried tip turns with its source hinge while an axial tip stays',()=>{
  assert.deepEqual(transport('U','E','E'),{from:'U',to:'E',prior:'E',arrow:'D',axis:'N',rim:'EU',contact:1});
  assert.equal(transport('U','E','N').arrow,'N');
  assert.equal(transport('U','E','W').arrow,'U');
});
test('hinge | every two-step undo reverses the actual signed hinge rotation',()=>{
  for (const from of faces) for (const to of adjacent(from)) for (const tip of adjacent(from)) {
    const forward=transport(from,to,tip);
    assert.equal(transport(to,from,forward.arrow).arrow,tip,`${from}/${to}/${tip}`);
    assert.equal(dot(vector(forward.axis),vector(transport(to,from,forward.arrow).axis)),-1);
  }
});
test('hinge | twelve rims join distinct perpendicular cube panels',()=>{
  assert.equal(rims.length,12);
  assert(faces.every(face=>adjacent(face).length===4));
  assert.throws(()=>transport('U','D','E'));
  assert.throws(()=>transport('U','U','E'));
  assert.throws(()=>transport('U','E','U'));
});
test('hinge | the same hard rim measures load from the actual carried pointer',()=>{
  assert.deepEqual(['D','N','S'].map(tip=>wear(transport('E','N',tip))),[4,2,0]);
  assert.deepEqual(['D','N','S'].map(tip=>wear(transport('W','N',tip))),[2,1,0]);
});
test('hinge | screen arrows use tangent world axes on all six panels',()=>{
  for(const face of faces) {
    const {up,right}=pictureAxes(face);
    for(const [a,b] of [[face,up],[face,right],[up,right]]) assert.equal(dot(vector(a),vector(b)),0);
  }
});

// Native records
test('bench | equal unsigned physical old records close with opposite heads',()=>{
  const first=make('ENUENU'),second=make('ENUNEU');
  assert.deepEqual(oldCounts(first),oldCounts(second));
  assert.deepEqual(oldCounts(first),{from:'U',end:'U',folds:6,rims:{EN:2,EU:2,NU:2}});
  assert.deepEqual([first.arrow,second.arrow],['W','E']);
});
test('bench | from the first two moves the real position is N D and wear five',()=>{
  const prefix=make('EN');
  assert.deepEqual([prefix.face,prefix.arrow,prefix.wear],['N','D',5]);
  assert.deepEqual(prefix.log.map(row=>row.drag),[1,4]);
});
test('bench | drawing a new physical move never mutates the earlier source record',()=>{
  const prefix=make('EN');
  const next=fold(prefix,'U');
  assert.notEqual(prefix.log,next.log);
  assert.deepEqual([prefix.face,prefix.arrow,prefix.log.length],['N','D',2]);
});
test('bench | a physical seal requires an actual nonempty return with east heading',()=>{
  assert.throws(()=>sealPointer(make()));
  assert.throws(()=>sealPointer(make('ENUENU')));
  assert.equal(accepted().seal,'P-400/UE/ENUSWU');
});
test('bench | every individual fold reports the old and new arrow with signed axis',()=>{
  const moves=make('ENU').log;
  assert.deepEqual(moves.map(({prior,arrow,axis})=>[prior,arrow,axis]),[['E','D','N'],['D','D','U'],['D','N','E']]);
});

// Order limits
test('order | true continuations from the same physical prefix trade moves against wear',()=>{
  const start=make('EN');
  const data=[['EU',4,9],['USWU',6,8],['USWDEU',8,7]];
  for (const [suffix,moves,wear] of data) {
    const finished=[...suffix].reduce((p,to)=>guidedFold(p,to,orderLimits()),start);
    assert.deepEqual(inOrder(finished,orderLimits()),{moves,wear,finished:true});
  }
  assert.equal(start.wear,5);
});
test('order | protecting EU blocks a future hinge without removing the true prefix',()=>{
  const source=make('ENE'),order=orderLimits({guard:'EU'});
  assert.throws(()=>guidedFold(source,'U',order),/保护/);
  assert.equal(source.log.length,3);
  const alternative=[...'USWU'].reduce((p,to)=>guidedFold(p,to,order),make('EN'));
  assert.equal(alternative.arrow,'E');
});
test('order | limit change cannot reset already spent wear or moves',()=>{
  const source=make('EN'), order=orderLimits({maxWear:3,maxMoves:5});
  assert.throws(()=>guidedFold(source,'U',order),/限制/);
  assert.deepEqual(inOrder(source,order),{moves:2,wear:5,finished:false});
});
test('order | a quick route satisfying orientation is refused under the smaller wear cap',()=>{
  assert.equal(inOrder(make('ENEU'),orderLimits({maxWear:8})).finished,false);
  assert.equal(inOrder(make('ENUSWU'),orderLimits({maxWear:8})).finished,true);
});
test('order | invalid nonphysical guard and negative allowance are both refused',()=>{
  assert.throws(()=>orderLimits({guard:'UD'}));
  assert.throws(()=>orderLimits({maxMoves:0}));
  assert.throws(()=>orderLimits({maxWear:-1}));
});

// Independent yokes
test('receiving | equal old fold-card decisions hide real opposite final key checks',()=>{
  const seal=accepted(),a=checks(mountReceiver(seal,'open')),b=checks(mountReceiver(seal,'reverse'));
  assert.equal(a.source,b.source);
  assert.notEqual(a.fixture,b.fixture);
  assert.deepEqual([checkReceiver(a),checkReceiver(b)],[{old:'signed',result:'accept'},{old:'signed',result:'reject'}]);
  assert.deepEqual(a.reads.map(row=>row.arrow),['D','D','N']);
  assert.deepEqual(b.reads.map(row=>row.arrow),['E','S','S']);
  assert.equal(seal.arrow,'E');
});
test('receiving | a visible point and hidden final key must preserve pending independently',()=>{
  const sample=checks(mountReceiver(accepted(),'covered'));
  assert.deepEqual([sample.reads.at(-1).arrow,sample.reads.at(-1).expected,sample.reads.at(-1).result],['N',null,'pending']);
  assert.equal(checkReceiver(sample).result,'pending');
});
test('receiving | advancing and pressing are independent physical actions',()=>{
  const sample=mountReceiver(accepted(),'open'), staged=stepReceiver(sample);
  assert.throws(()=>readReceiver(sample));
  assert.throws(()=>stepReceiver(staged));
  assert.deepEqual([staged.face,staged.arrow,staged.reads.length],['E','D',0]);
  assert.equal(readReceiver(staged).reads[0].expected,'D');
});
test('receiving | each true fixture chooses independent track and detents',()=>{
  const seal=accepted(), a=checks(mountReceiver(seal,'open')), b=checks(mountReceiver(seal,'reverse'));
  assert.deepEqual(a.reads.map(row=>row.to),fixtures.open.track);
  assert.deepEqual(b.reads.map(row=>row.to),fixtures.reverse.track);
  assert.deepEqual(a.reads.map(row=>row.expected),fixtures.open.keys);
  assert.deepEqual(b.reads.map(row=>row.expected),fixtures.reverse.keys);
});
test('receiving | physically unsealed or falsely named originals are refused',()=>{
  const seal=accepted();
  assert.throws(()=>mountReceiver(make('ENUSWU'),'open'));
  assert.throws(()=>mountReceiver({...seal,seal:'different'},'reverse'));
});

// Persistent state
test('archive | original prefix, actual contact wear and current world heading survive reopening',()=>{
  const original=make('EN'), wide=saved(original);
  const narrow=reopen(pack(wide));
  assert.deepEqual(narrow.pointer,original);
  assert.equal(narrow.pointer.wear,5);
  assert.equal(narrow.pointer.arrow,'D');
});
test('archive | archived source and receiver identities cannot be replaced',()=>{
  const seal=accepted(),sample=measured(mountReceiver(seal,'open'));
  const wrongId={...sample,fixture:fixtures.reverse.id};
  assert.throws(()=>reopen(pack(saved(make(),orderLimits(),seal,{open:wrongId},'open'))),/夹号/);
  assert.throws(()=>reopen(pack(saved(make(),orderLimits(),seal,{open:{...sample,source:'stray/UE/ENUSWU'}},'open'))),/原封/);
});
test('archive | reopen at one real slot with the next hinge engaged',()=>{
  const seal=accepted(), sample=stepReceiver(measured(mountReceiver(seal,'open')));
  const open=reopen(pack(saved(make(),orderLimits(),seal,{open:sample},'open'))).receivers.open;
  assert.deepEqual(open,sample);
  assert.equal(checkReceiver(measured(readReceiver(open))).result,'accept');
});
test('archive | edited historical pointer direction conflicts on replay',()=>{
  const state=saved(make('EN'));
  state.pointer.log[0].arrow='U';
  assert.throws(()=>reopen(pack(state)),/冲突/);
});
test('archive | camera-hidden slot imported as measured evidence is rejected',()=>{
  const seal=accepted(), sample=checks(mountReceiver(seal,'covered'));
  sample.reads[2].expected='N';
  assert.throws(()=>reopen(pack(saved(make(),orderLimits(),seal,{covered:sample},'covered'))),/原证/);
});

// App exports
test('app | native export preserves signed hinge directions and total per stroke',()=>{
  const exportText=logCsv(make('EN','P"X'));
  assert(exportText.includes('"P""X","1","U","E","E","D","N","EU","1","1"'));
  assert(exportText.includes('"2","E","N","D","D","U","EN","0","4"'));
});
test('app | independently exported recipients share the source and not the gauge ID',()=>{
  const seal=accepted();
  const a=receipt(checks(mountReceiver(seal,'open'))),b=receipt(checks(mountReceiver(seal,'reverse')));
  assert.equal(a.source,b.source);
  assert.notEqual(a.fixture,b.fixture);
  assert.deepEqual([a.result,b.result],['accept','reject']);
});
test('app | unread final key goes into original receipt as null with retained sighted pointer',()=>{
  const end=receipt(checks(mountReceiver(accepted(),'covered')));
  assert.equal(end.result,'pending');
  assert.equal(end.reads[2].arrow,'N');
  assert.equal(end.reads[2].expected,null);
});
test('app | empty native pointer log contains no fabricated event',()=>{
  assert.equal(logCsv(newPointer('Z')).trim(),'pointer,step,from,to,old_arrow,arrow,hinge,rim,contact,drag');
});
test('app | archive reopens live settings and untouched actual prefix together',()=>{
  const original=saved(make('EN'),orderLimits({maxMoves:5,maxWear:8,guard:'EU'}));
  const copy=reopen(pack(original));
  assert.deepEqual(copy.order,{maxMoves:5,maxWear:8,guard:'EU'});
  assert.equal(copy.pointer.log.length,2);
});
