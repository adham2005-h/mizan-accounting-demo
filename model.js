(function(root){
  'use strict';
  const D = root.MizanData || (typeof require === 'function' ? require('./data.js') : null);
  let sequence = 100;
  function uid(prefix){return prefix+'-'+Date.now().toString(36)+'-'+(++sequence);}
  function createState(){return {tenantId:'afaq',role:'admin',branch:'all',tenants:JSON.parse(JSON.stringify(D.tenants))};}
  function tenant(s){return s.tenants[s.tenantId];}
  function userContext(s){
    const t=tenant(s),u=s.userId&&t?(t.users||[]).find(x=>x.id===s.userId):null;
    const valid=!s.userId||!!u&&u.status==='active';
    return {user:u,valid,role:u?u.role:s.role};
  }
  function branchAllowed(s,branch){
    const c=userContext(s);if(!c.valid)return false;
    const assigned=c.user?c.user.branch:'all';
    if(assigned!=='all'&&s.branch!=='all'&&s.branch!==assigned)return false;
    if(assigned!=='all'&&branch&&branch!=='all'&&branch!==assigned)return false;
    return s.branch==='all'||!branch||branch==='all'||s.branch===branch;
  }
  function can(s,action,mod,branch){
    const t=tenant(s),c=userContext(s),role=c.role; if(!t || !c.valid || !D.roles[role] || !['view','add','edit','approve','export','delete'].includes(action))return false;
    if(role==='owner'&&!c.user)return true;
    if(t.status==='suspended' && action!=='view')return false;
    if(!t.features[mod] || !(D.roleModules[role]||[]).includes(mod) || !branchAllowed(s,branch))return false;
    if(role==='admin' && !(t.adminPermissions||[]).includes(action))return false;
    if(c.user&&!((c.user.actions||c.user.permissions||[]).includes(action)))return false;
    const policy=D.permissions[role];return ((policy[mod]||policy['*']||[]).includes(action));
  }
  function actor(s){
    const c=userContext(s),t=tenant(s),seeded=(t.users||[]).find(u=>u.role===c.role&&u.status==='active');
    return {id:c.user?c.user.id:'demo-'+c.role,name:c.user?c.user.name:c.role==='owner'?'مالك المنصة':c.role==='admin'?t.adminName:seeded?seeded.name:c.role==='employee'?'الموظف التجريبي':D.roles[c.role]+' التجريبي',role:c.role};
  }
  function scoped(s,arrayName){
    const t=tenant(s);if(!t)return [];
    const rows=t[arrayName]||[],c=userContext(s),a=actor(s);
    const modules={batches:'inventory',movements:'inventory',warehouses:'inventory',journals:'accounting',users:'settings',expenses:'expenses',projects:'projects',payroll:'payroll',bankTransactions:'banking'};
    return rows.filter(x=>branchAllowed(s,x.branch)).filter(x=>{
      if(modules[arrayName]&&!can(s,'view',modules[arrayName],x.branch))return false;
      if(arrayName==='docs')return can(s,'view',docModule(x.type),x.branch);
      if(arrayName==='contacts')return can(s,'view',x.type==='supplier'?'purchasing':'sales',x.branch);
      if(arrayName==='accounts')return can(s,'view','accounting',x.branch)||(['bank','cash'].includes(x.type)&&can(s,'view','banking',x.branch));
      if(arrayName==='products')return can(s,'view','inventory')||can(s,'view','sales')||can(s,'view','purchasing');
      if(arrayName==='notifications')return (x.roles||[]).includes(c.role)&&can(s,'view',x.module,x.branch)&&(c.role!=='employee'||x.employeeId===a.id||(x.assignedUserIds||[]).includes(a.id));
      if(arrayName==='expenses'&&c.role==='employee')return (x.employeeId||x.employee)===a.id;
      if(arrayName==='projects'&&c.role==='employee')return (x.assignedUserIds||[]).includes(a.id);
      if(arrayName==='payroll'&&c.role==='employee')return x.employeeId===a.id;
      if(arrayName==='audit'&&!['owner','admin','manager'].includes(c.role))return x.actorId?x.actorId===a.id:x.actor===a.name;
      if(arrayName==='support')return c.role==='owner'||c.role==='admin';
      return true;
    });
  }
  function log(s,action,entity){
    const c=userContext(s),a=actor(s);
    const entry={id:uid('a'),actor:a.name,actorId:a.id,role:c.role,action,entity:String(entity),date:new Date().toISOString(),branch:c.user&&c.user.branch!=='all'?c.user.branch:s.branch};tenant(s).audit.unshift(entry);return entry;
  }
  const docModule = type=>['purchase','goodsReceipt','bill','payment','purchaseReturn'].includes(type)?'purchasing':'sales';
  const nextType={quote:'invoice',invoice:'receipt',purchase:'goodsReceipt',goodsReceipt:'bill',bill:'payment'};
  const prefixes={quote:'QT',invoice:'INV',receipt:'RC',purchase:'PO',goodsReceipt:'GR',bill:'BILL',payment:'PAY',credit:'CN',return:'RET',purchaseReturn:'PRET'};
  function transition(s,id){
    const t=tenant(s),doc=t.docs.find(x=>x.id===id);if(!doc||!branchAllowed(s,doc.branch))return {ok:false,message:'السجل غير متاح في سياق الشركة أو الفرع.'};
    const mod=docModule(doc.type);
    if(!can(s,'approve',mod,doc.branch))return {ok:false,message:'هذا الإجراء يتطلب صلاحية الاعتماد ضمن الوحدة والفرع.'};
    if(doc.status==='paid')return {ok:false,message:'المستند مدفوع بالفعل.'};
    if(doc.status==='draft'){
      if(doc.type==='goodsReceipt'){
        if(!can(s,'approve','inventory',doc.branch))return {ok:false,message:'اعتماد الاستلام يحتاج أيضاً إلى صلاحية المخزون.'};
        const warehouse=t.warehouses.find(w=>w.branch===doc.branch);
        const movement=applyMovement(s,{productId:doc.productId,qty:doc.qty,type:'receive',branch:doc.branch,location:warehouse?warehouse.name+' / استلام':'موقع الاستلام',reference:doc.number,note:'استلام من دورة طلب الشراء'});
        if(!movement.ok)return movement;
      }
      doc.status=['receipt','payment'].includes(doc.type)?'paid':'approved';
      if(['receipt','payment'].includes(doc.type)){const p=t.docs.find(x=>x.id===doc.parentId);if(p)p.status='paid';}
      log(s,'اعتماد مستند تجريبي',doc.number);return {ok:true,message:doc.status==='paid'?'تم تسجيل الدفعة محلياً؛ لم تحدث حركة مصرفية حقيقية.':'تم اعتماد المستند محلياً.',doc};
    }
    const type=nextType[doc.type];if(!type)return {ok:false,message:'لا توجد مرحلة تالية لهذا المستند.'};
    const exists=t.docs.find(x=>x.parentId===doc.id&&x.type===type);if(exists)return {ok:true,message:'المرحلة التالية موجودة بالفعل.',doc:exists,created:exists};
    if(type==='goodsReceipt'&&!t.features.inventory)return {ok:false,message:'وحدة المخزون غير مفعّلة للشركة.'};
    const child={...doc,id:uid('d'),type,number:prefixes[type]+'-DEMO-'+(++sequence),status:'draft',date:D.today,parentId:doc.id};
    t.docs.unshift(child);log(s,'إنشاء مرحلة مرتبطة تجريبياً',doc.number+' ← '+child.number);
    return {ok:true,message:'تم إنشاء مستند مرتبط كمسودة؛ افتحه لاعتماده.',doc:child,created:child};
  }
  function quantities(s,productId,warehouseId){
    const batches=scoped(s,'batches').filter(b=>b.productId===productId&&(!warehouseId||b.warehouseId===warehouseId));
    const physical=batches.reduce((n,b)=>n+Number(b.qty||0),0),reserved=batches.reduce((n,b)=>n+Number(b.reserved||0),0);
    return {physical,reserved,available:physical-reserved};
  }
  function addMovement(s,p){
    if(!can(s,'add','inventory',p.branch))return {ok:false,message:'إضافة حركة مخزون غير مسموحة في هذا السياق.'};
    return applyMovement(s,p);
  }
  function applyMovement(s,p){
    const t=tenant(s);
    const product=t.products.find(x=>x.id===p.productId);
    if(!product||product.type==='service'||product.status==='archived')return {ok:false,message:'اختر منتجاً مخزنياً فعالاً من الشركة الحالية.'};
    if(!Number.isFinite(Number(p.qty))||Number(p.qty)<0||(p.type!=='count'&&Number(p.qty)===0))return {ok:false,message:'أدخل كمية موجبة، أو صفراً لنتيجة الجرد.'};
    if(!['receive','issue','transfer','return','adjust','count'].includes(p.type))return {ok:false,message:'نوع الحركة غير صالح.'};
    if(!p.branch||p.branch==='all'||!t.branches.some(b=>b.id===p.branch))return {ok:false,message:'حدّد فرعاً صالحاً للحركة.'};
    const qty=Number(p.qty);let source=t.batches.find(b=>b.productId===p.productId&&b.branch===p.branch&&(!p.batchId||b.id===p.batchId)&&(!p.location||b.location===p.location));
    if(['issue','transfer'].includes(p.type)){
      if(!source||source.qty-(source.reserved||0)<qty)return {ok:false,message:'الكمية تتجاوز المتاح في الموقع والدفعة المحددين.'};
      if(p.type==='transfer'&&(!p.toLocation||p.toLocation===source.location))return {ok:false,message:'حدّد موقع وجهة مختلفاً.'};
    }
    if(p.type==='count'&&source&&qty<(source.reserved||0))return {ok:false,message:'نتيجة الجرد أقل من الكمية المحجوزة.'};
    const makeBatch=()=>{const wh=t.warehouses.find(w=>w.branch===p.branch);const b={id:uid('b'),productId:p.productId,code:p.batchCode||'DEMO-'+sequence,location:p.location||(wh?wh.name:'مستودع')+' / استلام',warehouseId:wh?wh.id:null,branch:p.branch,qty:0,reserved:0,expiry:p.expiry||null};t.batches.push(b);return b;};
    if(p.type==='receive'&&!p.batchId)source=null;
    if(['receive','return','adjust'].includes(p.type)){source=source||makeBatch();source.qty+=qty;}
    if(p.type==='count'){source=source||makeBatch();source.qty=qty;}
    if(['issue','transfer'].includes(p.type))source.qty-=qty;
    if(p.type==='transfer'){
      let target=t.batches.find(b=>b.productId===p.productId&&b.location===p.toLocation&&b.branch===p.branch&&b.code===source.code);
      if(!target){target={...source,id:uid('b'),location:p.toLocation,qty:0,reserved:0};t.batches.push(target);}target.qty+=qty;
    }
    const currentActor=actor(s);
    const entry={id:uid('m'),productId:p.productId,type:p.type,qty,branch:p.branch,location:source.location,toLocation:p.toLocation||null,batchId:source.id,date:D.today,reference:p.reference||'MOV-DEMO-'+(++sequence),actor:currentActor.name,actorId:currentActor.id,note:p.note||'حركة محلية تجريبية'};
    t.movements.unshift(entry);log(s,'حركة مخزون تجريبية: '+p.type,product.name+' / '+entry.reference);return {ok:true,message:'تم تحديث الرصيد وسجل الحركة محلياً.',movement:entry};
  }
  const model={createState,can,transition,addMovement,log,scoped,quantities,docModule,uid};root.MizanModel=model;
  if(typeof module!=='undefined'&&module.exports)module.exports=model;
})(typeof window!=='undefined'?window:globalThis);
