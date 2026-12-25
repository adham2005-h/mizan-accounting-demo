/* Rendering/handler smoke tests in a DOM stub. Not a real-browser or layout test. */
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const listeners={},nodes={};let current;
function node(){return {innerHTML:'',textContent:'',value:'',open:false,isConnected:true,classList:{add(){},remove(){}},focus(){},setSelectionRange(){},showModal(){this.open=true;},close(){this.open=false;},addEventListener(){}};}
['#app','#modal','#toast','#main','#form-error','#doc-estimate','#report-scope','#report-body'].forEach(k=>nodes[k]=node());
const document={documentElement:{dataset:{}},activeElement:node(),addEventListener:(k,fn)=>listeners[k]=fn,querySelector:q=>{
 if(q==='#doc-form'&&nodes['#modal'].innerHTML.includes('id="doc-form"')){
  const html=nodes['#modal'].innerHTML,els={};
  for(const m of html.matchAll(/<input\b([^>]+)>/g)){const n=/name="([^"]+)"/.exec(m[1]),v=/value="([^"]*)"/.exec(m[1]);if(n)els[n[1]]={value:v?.[1]||''};}
  for(const m of html.matchAll(/<select\b[^>]*name="([^"]+)"[^>]*>([\s\S]*?)<\/select>/g)){const opts=[...m[2].matchAll(/<option value="([^"]*)"([^>]*)>/g)];els[m[1]]={value:(opts.find(o=>o[2].includes('selected'))||opts[0])?.[1]||''};}
  return {elements:els};
 }
 return nodes[q]||null;
},createElement:()=>({click(){},set href(v){},set download(v){}})};
class FormDataStub{constructor(f){this.entriesData=Object.entries(f.values).flatMap(([k,v])=>(Array.isArray(v)?v:[v]).map(v=>[k,v]));}*[Symbol.iterator](){yield* this.entriesData;}getAll(k){return this.entriesData.filter(([n])=>n===k).map(([,v])=>v);}has(k){return this.entriesData.some(([n])=>n===k);}}
const ctx={document,console,Intl,Date,JSON,Number,String,Object,Array,Set,Math,Blob,URL,FormData:FormDataStub,setTimeout:()=>0,clearTimeout(){}};ctx.window=ctx;ctx.globalThis=ctx;ctx.scrollTo=()=>{};vm.createContext(ctx);
for(const file of ['data.js','model.js'])vm.runInContext(fs.readFileSync(__dirname+'/'+file,'utf8'),ctx);
const create=ctx.MizanModel.createState;ctx.MizanModel.createState=()=>current=create();
vm.runInContext(fs.readFileSync(__dirname+'/inventory-ui.js','utf8'),ctx);
vm.runInContext(fs.readFileSync(__dirname+'/app.js','utf8'),ctx);
const click=(action,id,extra={})=>listeners.click({target:{closest:()=>({disabled:false,dataset:{action,id,...extra}})}});
const change=(control,value)=>listeners.change({target:{dataset:{control},value}});
const submit=(id,values)=>listeners.submit({preventDefault(){},target:{id:{value:'hidden-record-id'},values,getAttribute:key=>key==='id'?id:null}});
const html=()=>nodes['#app'].innerHTML;
assert.match(html(),/نظرة عامة/);assert.equal(document.documentElement.dir,'rtl');
change('role','owner');click('navigate','platform');assert.match(html(),/أفق للتجارة/);assert.match(html(),/مدار للخدمات/);
click('company-preview','madar');click('navigate','inventory');assert.match(html(),/الوحدة غير مفعّلة/);assert.doesNotMatch(html(),/COF-0500/);
change('tenant','afaq');change('role','inventory');click('navigate','inventory:products');assert.match(html(),/COF-0500/);click('product-detail','p1');assert.match(nodes['#modal'].innerHTML,/COF-0500/);
click('product-tab','p1',{tab:'batches'});assert.match(nodes['#modal'].innerHTML,/CF-2610-A/);
change('role','admin');click('navigate','sales');click('doc-detail','d1');click('doc-transition','d1');assert.equal(current.tenants.afaq.docs.find(d=>d.id==='d1').status,'approved');click('doc-transition','d1');assert(current.tenants.afaq.docs.some(d=>d.parentId==='d1'&&d.type==='invoice'));
click('navigate','settings');click('user-form');submit('user-form',{id:'',name:'اختبار',nameEn:'Test user',email:'test@example.test',role:'purchasing',branch:'riyadh',status:'active',perm:['view','add']});const u=current.tenants.afaq.users.find(u=>u.email==='test@example.test');assert(u);click('user-preview',u.id);assert.equal(current.userId,u.id);click('navigate','purchasing');assert.match(html(),/PO-2026-0036/);assert.doesNotMatch(html(),/BILL-2026-0088/);
change('role','viewer');click('navigate','sales');assert.match(html(),/الإضافة غير مسموحة/);click('navigate','dashboard');assert.doesNotMatch(html(),/600<\/|180<\/|420<\//);
change('role','admin');click('navigate','inventory');click('product-form');submit('product-form',{id:'',name:'اختبار منتج',nameEn:'Test product',sku:'TEST-01',barcode:'TEST-01',category:'Test',unit:'unit',type:'stock',status:'active',description:'test',salePrice:'10',purchasePrice:'5',tax:'15',reorder:'0',opening:'0',salesAccount:'4101',purchaseAccount:'5101',stockAccount:'1301',branch:'riyadh'});const p=current.tenants.afaq.products.find(p=>p.sku==='TEST-01');assert(p);click('product-delete',p.id);click('product-delete-confirm',p.id);assert(!current.tenants.afaq.products.some(p=>p.id===p.id&&p.sku==='TEST-01'));
for(const tenant of ['afaq','madar'])for(const role of Object.keys(ctx.MizanData.roles)){
 change('tenant',tenant);change('role',role);
 for(const page of role==='owner'?['platform','plans','support','audit']:['dashboard',...Object.keys(ctx.MizanData.moduleLabels),'notifications','audit']){
  click('navigate',page);assert(html().includes('<main'),tenant+' '+role+' '+page);
 }
}
// English and dark-mode render paths, including dialogs; this still does not check layout.
click('language');click('theme');
for(const tenant of ['afaq','madar'])for(const role of Object.keys(ctx.MizanData.roles)){
 change('tenant',tenant);change('role',role);
 for(const page of role==='owner'?['platform','plans','support','audit']:['dashboard',...Object.keys(ctx.MizanData.moduleLabels),'notifications','audit'])click('navigate',page);
}
click('theme');click('language');
change('tenant','afaq');change('role','admin');
for(const [page,tabs] of Object.entries({inventory:['products','batches','warehouses','movements','value'],sales:['quote','invoice','receipt','credit','return','contacts','aging'],purchasing:['purchase','goodsReceipt','bill','payment','purchaseReturn','contacts','aging'],banking:['accounts','transactions','reconcile'],accounting:['journals','chart','ledger','trial','periods','assets'],settings:['users','roles','branches','features','general']})){
 click('navigate',page);for(const tab of tabs){click('tab',tab);assert(html().length>1000);}
}
for(const [action,id,extra] of [['product-form','p1'],['product-detail','p1'],['product-tab','p1',{tab:'reviews'}],['doc-form',undefined,{type:'quote'}],['user-form','u2'],['movement-form'],['barcode'],['contact-form'],['warehouse-detail','w1'],['bank-form'],['journal-form'],['journal-detail','j1'],['account-detail','1101'],['asset-detail'],['expense-form'],['branch-form'],['report-open','pnl']])click(action,id,extra||{});
// Context separation in reconciliation must not show Afaq receipts inside Madar.
change('tenant','madar');click('navigate','banking:reconcile');assert.doesNotMatch(html(),/RC-2026-0063/);
change('tenant','afaq');click('navigate','banking:reconcile');assert.match(html(),/RC-2026-0063/);change('branch','riyadh');assert.doesNotMatch(html(),/RC-2026-0063/);change('branch','all');
// Personal grants cannot archive via edit form. Role edit alone is insufficient.
const limited={id:'limit-test',name:'مستخدم محدود',nameEn:'Limited user',email:'limited@example.test',role:'inventory',branch:'riyadh',status:'active',permissions:['view','edit']};current.tenants.afaq.users.push(limited);click('user-preview',limited.id);const original=current.tenants.afaq.products.find(p=>p.id==='p1');submit('product-form',{id:'p1',name:original.name,nameEn:original.nameEn,sku:original.sku,barcode:original.barcode,status:'archived'});assert.equal(original.status,'active');assert.match(nodes['#form-error'].textContent,/الأرشفة/);
change('role','admin');
click('language');assert.equal(document.documentElement.dir,'ltr');assert.equal(document.documentElement.lang,'en');click('navigate','dashboard');assert.match(html(),/Company overview/);click('theme');assert.equal(document.documentElement.dataset.theme,'dark');click('theme');assert.equal(document.documentElement.dataset.theme,'light');click('language');assert.equal(document.documentElement.dir,'rtl');
// Warehouse-first UI: separate catalog, drill-down, create/bin/receive/transfer/count.
change('tenant','afaq');change('role','admin');click('navigate','inventory');assert.match(html(),/نظرة المخزون/);assert.match(html(),/إنشاء مخزن/);
click('inv-go','warehouses');assert.match(html(),/RUH-STORE/);assert.match(html(),/إنشاء مخزن/);click('inv-warehouse-open','w3');assert.match(html(),/منتجات المخزن/);assert.match(html(),/COF-0500/);assert.doesNotMatch(html(),/SN-MCH-001/);
click('inv-detail-tab','locations');assert.match(html(),/SHOP-01/);assert.doesNotMatch(html(),/A-03/);
click('inv-go','products');assert.match(html(),/كل المنتجات والخدمات/);assert.match(html(),/MCH-200/);const invChange=(control,value)=>listeners.change({target:{dataset:{invControl:control},value}});
invChange('warehouse','w3');assert.match(html(),/COF-0500/);assert.doesNotMatch(html(),/MCH-200/);click('inv-clear');
click('inv-warehouse-form');submit('inv-warehouse-form',{id:'',name:'مخزن الاختبار',nameEn:'Test warehouse',code:'TEST-WH',branch:'riyadh',type:'distribution',manager:'Demo',address:'Demo address',locations:'RECEIVING, R-01'});
const nw=current.tenants.afaq.warehouses.find(w=>w.code==='TEST-WH');assert(nw);assert.match(html(),/مخزن الاختبار/);assert.equal(nw.locations.length,2);
click('inv-location-form',nw.id);submit('inv-location-form',{warehouseId:nw.id,code:'R-02'});assert(nw.locations.includes('R-02'));
const before=current.tenants.afaq.batches.filter(b=>b.productId==='p1').reduce((n,b)=>n+b.qty,0);
submit('inv-movement-form',{kind:'receive',warehouseId:nw.id,productId:'p1',location:'RECEIVING',qty:'10',batchCode:'TEST-RCV',expiry:'2027-02-01',reference:'TEST-RECEIVE',note:'Demo receipt'});
assert.equal(ctx.MizanModel.quantities(current,'p1',nw.id).physical,10);
const targetBefore=ctx.MizanModel.quantities(current,'p1','w3').physical;const newBatch=current.tenants.afaq.batches.find(b=>b.code==='TEST-RCV');
submit('inv-movement-form',{kind:'transfer',warehouseId:nw.id,batchId:newBatch.id,productId:'p1',toWarehouseId:'w3',toLocation:'SHOP-01',qty:'4',reference:'TEST-TRANSFER',note:'Demo transfer'});
assert.equal(ctx.MizanModel.quantities(current,'p1',nw.id).physical,6);assert.equal(ctx.MizanModel.quantities(current,'p1','w3').physical,targetBefore+4);assert.equal(ctx.MizanModel.quantities(current,'p1').physical,before+10);
submit('inv-movement-form',{kind:'count',warehouseId:nw.id,batchId:newBatch.id,productId:'p1',qty:'0',reference:'TEST-COUNT'});assert.equal(ctx.MizanModel.quantities(current,'p1',nw.id).physical,0);
click('inv-warehouse-status',nw.id);click('inv-warehouse-status-confirm',nw.id);assert.equal(nw.status,'archived');
click('inv-go','transfers');assert.match(html(),/TEST-TRANSFER/);assert.doesNotMatch(html(),/TEST-RECEIVE/);click('inv-operation-filter','receive');assert.match(html(),/TEST-RECEIVE/);assert.doesNotMatch(html(),/TEST-TRANSFER/);
click('inv-warehouse-open','w1');change('branch','jeddah');assert.doesNotMatch(html(),/COF-0500/);assert.match(html(),/المخزن غير متاح/);
change('branch','all');change('tenant','madar');click('navigate','inventory');assert.match(html(),/الوحدة غير مفعّلة/);assert.doesNotMatch(html(),/TEST-WH/);
console.log('PASS: DOM-stub routes, roles, AR/EN and themes; warehouse list/detail/catalog filters; create warehouse/location, receive, transfer, zero count, archive, feature/branch separation. NOT browser or responsive verification.');

