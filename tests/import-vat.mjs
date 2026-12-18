import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const load = name => fs.readFileSync(new URL('../' + name, import.meta.url), 'utf8');
const decode = s => s.replace(/&(?:lt|gt|quot|amp|#x27);/g,
  x => ({'&lt;':'<','&gt;':'>','&quot;':'"','&amp;':'&','&#x27;':"'"})[x]);
const iframe = s => decode(s.match(/data-srcdoc="([^"]+)"/)[1]);
const marker = '// Financial rules shared by the standalone calculator and Feishu plugin.';
const index = iframe(load('index.html'));
const feishu = load('feishu.html');
const plugin = iframe(feishu);
const host = feishu.slice(feishu.lastIndexOf(marker));
const engine = s => s.slice(s.indexOf(marker), s.indexOf("const RECON_DEFAULTS="));
assert.equal(engine(index),engine(plugin));
assert.equal(engine(index),engine(host));
const exposed = ';({MODEL_VERSION,V3_DEFAULTS,calculateV3,solveCnyV3,dailyInputs,validateV3})';
const m = vm.runInNewContext(engine(index)+exposed);
const store = vm.runInNewContext(host.slice(0,host.indexOf('class FeishuNativeQuoteStore'))+';({createRecord})');
const base = {...m.V3_DEFAULTS,name:'Test',categoryId:'1',categoryName:'Test',manualCurrency:'CNY',
  manual:1464,manualCny:122,fx:12,purchase:20,domestic:2,handling:1,other:0,weight:320,
  length:20,width:15,height:5,margin:10,minimum:5,discount:0,commission1:12,commission2:14,commission3:18,
  bank:0,withdraw:0,ads:3,returns:2,days:0,annual:0};
const tariffs=[{priceMax:100,fixed:11,per:.01,group:'small'},{priceMax:22525,fixed:15,per:.01,group:'large'}];
const ship=(p,v)=>({tariff:tariffs.find(t=>p<=t.priceMax),charge:v.weight});
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,`${a} != ${b}`);
const on = {...base,importVatMode:'included22'};
const off=m.calculateV3(1464,base,ship), taxed=m.calculateV3(1464,on,ship);
assert.equal(base.importVatMode,'off');
near(off.importVat,0); near(taxed.importVat,22); near(taxed.importVatBase,122);
near(off.profit-taxed.profit,22); near(taxed.margin,taxed.profit/122);
for(const k of ['commission','electronic','logistics','bank','ads','after','funding','revenue'])near(taxed[k],off[k]);
const {importVatMode,...legacy}=base;
near(m.calculateV3(1464,legacy,ship).profit,off.profit);
assert.match(m.validateV3({...base,importVatMode:'bad'}),/无效/);
near(m.calculateV3(1464,{...on,pointDiscount:60,pointCompensation:0},ship).importVat,22);
near(m.calculateV3(1464,{...on,manualBasis:'cash',pointDiscount:60,pointCompensation:20},ship).commission,off.commission);
const feeOff=m.calculateV3(1464,{...base,withdraw:1.2},ship);
const feeOn=m.calculateV3(1464,{...on,withdraw:1.2},ship);
near(feeOff.profit-feeOn.profit,22*(1-.012));
for (const [goal,min] of [[0,0],[.2,10],[.3,20]]) {
  const a=m.solveCnyV3(base,ship,tariffs,goal,min), b=m.solveCnyV3(on,ship,tariffs,goal,min);
  assert.ok(b.p>a.p && b.profit>=min-1e-8 && b.margin>=goal-1e-8);
  const prior=m.calculateV3((b.p-.01)*12,on,ship);
  assert.ok(prior.profit<min-1e-8 || prior.margin<goal-1e-8);
}
const quote={id:'14306a77-adb0-4b5e-9fd8-04c6a27753ac',saved_at:'2026-12-18T00:00:00Z',mode:'price'};
for(const [inputs,result,fee] of [[base,off,0],[on,taxed,22]]){
  const f=store.createRecord({...quote,inputs,result}).fields;
  assert.equal(JSON.parse(f['输入快照JSON']).inputs.importVatMode,inputs.importVatMode);
  near(JSON.parse(f['结果快照JSON']).result.importVat,fee);
  near(f['预计利润CNY'],result.profit);
}
assert.throws(()=>store.createRecord({...quote,inputs:on,result:{...taxed,importVat:0}}),/试算与报价口径/);
const old={...off,modelVersion:'ozon-pricing-2026-12-02-cny'};
delete old.importVat;
near(store.createRecord({...quote,inputs:legacy,result:old}).fields['预计利润CNY'],off.profit);
for(const source of [index,plugin]){
  assert.match(source,/<input data-v3-key="importVatMode" type="checkbox" role="switch"/);
  assert.match(source,/el.checked=values\[k\]==='included22'/);
  assert.match(source,/key==='importVatMode'\?\(e.target.checked\?'included22':'off'\)/);
  const bits=[...source.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)];
  for(const [,script] of bits)new vm.Script(script);
}
new vm.Script(host.slice(0,host.indexOf('</script>')).replace(/\}\)\(\);\s*$/,''));
console.log('VAT toggle, legacy prices, solver, fee bases, Feishu snapshots and embedded JS passed');
