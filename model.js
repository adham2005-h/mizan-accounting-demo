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
    return rows.filter(x=>branchAllowed(s,x.branch)||(arrayName==='movements'&&x.type==='transfer'&&branchAllowed(s,x.toBranch))).filter(x=>{
      if(modules[arrayName]&&!can(s,'view',modules[arrayName],x.branch)&&!(arrayName==='movements'&&x.type==='transfer'&&can(s,'view','inventory',x.toBranch)))return false;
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
        const warehouse=t.warehouses.find(w=>w.branch===doc.branch&&w.status!=='archived'&&(!doc.warehouseId||w.id===doc.warehouseId));
        if(!warehouse)return {ok:false,message:'اختر مخزناً فعالاً للاستلام ضمن الفرع.'};
        const movement=applyMovement(s,{productId:doc.productId,qty:doc.qty,type:'receive',branch:doc.branch,warehouseId:warehouse.id,location:doc.location||warehouse.locations[0],reference:doc.number,note:'استلام من دورة طلب الشراء'});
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
  function warehouseInput(s,p={},existing){
    const t=tenant(s);if(!t)return {ok:false,message:'الشركة غير متاحة.'};
    const name=String(p.name||'').trim(),nameEn=String(p.nameEn||'').trim(),code=String(p.code||'').trim().toUpperCase(),branch=p.branch||existing?.branch;
    if(!name||!nameEn||!code||name.length>120||nameEn.length>120||code.length>30||!/^[-A-Z0-9_]+$/.test(code))return {ok:false,message:'أدخل اسم المخزن بالعربية والإنجليزية ورمزاً من الحروف والأرقام والشرطة.'};
    if(!t.branches.some(b=>b.id===branch)||!can(s,existing?'edit':'add','inventory',branch))return {ok:false,message:'الفرع غير صالح أو خارج صلاحيتك.'};
    if(t.warehouses.some(w=>w.id!==existing?.id&&(w.code||'').toUpperCase()===code))return {ok:false,message:'رمز المخزن مستخدم داخل الشركة.'};
    if(!['distribution','store','returns'].includes(p.type||existing?.type||'distribution'))return {ok:false,message:'نوع المخزن غير صالح.'};
    return {ok:true,data:{name,nameEn,code,branch,type:p.type||existing?.type||'distribution',address:String(p.address??existing?.address??'').trim().slice(0,250),addressEn:String(p.addressEn??existing?.addressEn??'').trim().slice(0,250),manager:String(p.manager??existing?.manager??'').trim().slice(0,100),managerEn:String(p.managerEn??existing?.managerEn??'').trim().slice(0,100)}};
  }
  function createWarehouse(s,p={}){
    const t=tenant(s);if(!t||!can(s,'add','inventory',p.branch))return {ok:false,message:'إنشاء مخزن غير مسموح في هذا السياق.'};
    if(t.warehouses.length>=Number(t.limits.warehouses??5))return {ok:false,message:'تم بلوغ عدد المخازن المسموح في الباقة.'};
    const check=warehouseInput(s,p);if(!check.ok)return check;
    let locations=Array.isArray(p.locations)?p.locations:String(p.location||'MAIN').split(',');locations=locations.map(x=>String(x).trim()).filter(Boolean);
    if(!locations.length||locations.length>50||locations.some(x=>x.length>40||/[<>/\\]/.test(x))||new Set(locations.map(x=>x.toUpperCase())).size!==locations.length)return {ok:false,message:'أدخل مواقع قصيرة وفريدة داخل المخزن.'};
    const w={id:uid('w'),...check.data,status:'active',locations};t.warehouses.push(w);log({...s,branch:w.branch},'إنشاء مخزن تجريبي',w.code);return {ok:true,message:'تم إنشاء المخزن محلياً.',warehouse:w};
  }
  function updateWarehouse(s,id,p={}){
    const t=tenant(s),w=t?.warehouses.find(w=>w.id===id);if(!w||!can(s,'edit','inventory',w.branch))return {ok:false,message:'المخزن غير متاح للتعديل.'};
    const check=warehouseInput(s,{...w,...p},w);if(!check.ok)return check;
    if(p.status&&p.status!==w.status)return {ok:false,message:'تغيير حالة المخزن يتم من إجراء الأرشفة المخصص.'};
    if(check.data.branch!==w.branch&&(t.batches.some(b=>b.warehouseId===id)||t.movements.some(m=>m.warehouseId===id||m.toWarehouseId===id)))return {ok:false,message:'لا يمكن نقل مخزن له أرصدة أو حركات إلى فرع آخر.'};
    const linkedBatches=t.batches.filter(b=>b.warehouseId===id).map(b=>({batch:b,code:b.locationCode||resolveLocation(w,b.location)?.code}));
    Object.assign(w,check.data);linkedBatches.forEach(({batch,code})=>{if(code){batch.location=w.name+' / '+code;batch.locationEn=w.nameEn+' / '+code;batch.locationCode=code;}});
    log({...s,branch:w.branch},'تعديل مخزن تجريبي',w.code);return {ok:true,message:'تم تعديل المخزن محلياً.',warehouse:w};
  }
  function archiveWarehouse(s,id){
    const t=tenant(s),w=t?.warehouses.find(w=>w.id===id);if(!w||!can(s,'delete','inventory',w.branch))return {ok:false,message:'أرشفة المخزن غير مسموحة.'};
    if(w.status==='archived'){w.status='active';log({...s,branch:w.branch},'إعادة تفعيل مخزن',w.code);return {ok:true,message:'تم تفعيل المخزن محلياً.',warehouse:w};}
    if(t.batches.some(b=>b.warehouseId===id&&(Number(b.qty)>0||Number(b.reserved)>0)))return {ok:false,message:'المخزن يحتوي مخزوناً أو حجوزات؛ انقل أرصدته قبل الأرشفة.'};
    w.status='archived';log({...s,branch:w.branch},'أرشفة مخزن تجريبي',w.code);return {ok:true,message:'تمت أرشفة المخزن مع حفظ سجله.',warehouse:w};
  }
  function addLocation(s,warehouseId,p={}){
    const w=tenant(s)?.warehouses.find(w=>w.id===warehouseId);if(!w||w.status==='archived'||!can(s,'edit','inventory',w.branch))return {ok:false,message:'إضافة موقع غير مسموحة لهذا المخزن.'};
    const code=String(typeof p==='string'?p:p.code||p.name||'').trim();
    if(!code||code.length>40||/[<>/\\]/.test(code)||w.locations.some(l=>l.toUpperCase()===code.toUpperCase()))return {ok:false,message:'رمز الموقع مطلوب ويجب أن يكون فريداً داخل المخزن.'};
    w.locations.push(code);log({...s,branch:w.branch},'إضافة موقع تخزين',w.code+' / '+code);return {ok:true,message:'أضيف الموقع محلياً.',warehouse:w,location:code};
  }
  function addMovement(s,p={}){
    const t=tenant(s);if(!t)return {ok:false,message:'الشركة غير متاحة.'};
    const batch=t.batches.find(b=>b.id===p.batchId),wh=t.warehouses.find(w=>w.id===p.warehouseId);
    const branch=p.branch||wh?.branch||batch?.branch;
    if(!can(s,'add','inventory',branch))return {ok:false,message:'إضافة حركة مخزون غير مسموحة في هذا السياق.'};
    return applyMovement(s,{...p,branch});
  }
  function resolveLocation(w,value){
    const raw=String(value||w.locations[0]||'').trim();
    const code=w.locations.find(code=>code===raw||w.name+' / '+code===raw||(w.nameEn||w.name)+' / '+code===raw);
    return code?{code,full:w.name+' / '+code,en:(w.nameEn||w.name)+' / '+code}:null;
  }
  function applyMovement(s,p){
    const t=tenant(s),product=t.products.find(x=>x.id===p.productId);
    if(!product||!['stock'].includes(product.type)||product.status==='archived')return {ok:false,message:'اختر منتجاً مخزنياً فعالاً من الشركة الحالية.'};
    if(p.qty===null||String(p.qty??'').trim()===''||!Number.isFinite(Number(p.qty))||Number(p.qty)<0||(p.type!=='count'&&Number(p.qty)===0))return {ok:false,message:'أدخل كمية موجبة، أو صفراً لنتيجة الجرد.'};
    if(!['receive','issue','transfer','return','adjust','count','opening'].includes(p.type))return {ok:false,message:'نوع الحركة غير صالح.'};
    if(!p.branch||p.branch==='all'||!t.branches.some(b=>b.id===p.branch)||!can(s,'view','inventory',p.branch))return {ok:false,message:'حدّد فرعاً متاحاً وصالحاً للحركة.'};
    const batch=p.batchId?t.batches.find(b=>b.id===p.batchId):null;
    if(p.batchId&&(!batch||batch.productId!==p.productId||batch.branch!==p.branch))return {ok:false,message:'الدفعة لا تطابق المنتج والفرع.'};
    const w=t.warehouses.find(w=>w.id===(p.warehouseId||batch?.warehouseId))||(!p.warehouseId&&!batch?t.warehouses.find(w=>w.branch===p.branch&&w.status!=='archived'):null);
    if(!w||w.branch!==p.branch||w.status==='archived'||batch&&batch.warehouseId!==w.id)return {ok:false,message:'اختر مخزناً فعالاً يطابق الفرع والدفعة.'};
    const place=resolveLocation(w,p.location||(batch?.locationCode||batch?.location));
    if(!place)return {ok:false,message:'الموقع غير موجود داخل المخزن المحدد.'};
    if(batch&&resolveLocation(w,batch.location)?.code!==place.code)return {ok:false,message:'الموقع لا يطابق الدفعة المصدر.'};
    const qty=Number(p.qty);let source=batch;
    if(!source&&!['receive','opening'].includes(p.type))source=t.batches.find(b=>b.productId===p.productId&&b.branch===p.branch&&b.warehouseId===w.id&&resolveLocation(w,b.location)?.code===place.code);
    if(['issue','transfer','count'].includes(p.type)&&!source)return {ok:false,message:'اختر دفعة مصدر موجودة داخل المخزن.'};
    if(['issue','transfer'].includes(p.type)&&Number(source.qty)-Number(source.reserved||0)<qty)return {ok:false,message:'الكمية تتجاوز المتاح في الموقع والدفعة المحددين.'};
    if(p.type==='count'&&qty<Number(source.reserved||0))return {ok:false,message:'نتيجة الجرد أقل من الكمية المحجوزة.'};
    let targetWarehouse=null,targetPlace=null;
    if(p.type==='transfer'){
      targetWarehouse=t.warehouses.find(wh=>wh.id===(p.toWarehouseId||w.id));
      if(!targetWarehouse||targetWarehouse.status==='archived'||p.toBranch&&p.toBranch!==targetWarehouse.branch||!can(s,'add','inventory',targetWarehouse.branch))return {ok:false,message:'مخزن الوجهة أو فرعه غير متاح للتحويل.'};
      targetPlace=resolveLocation(targetWarehouse,p.toLocation);
      if(!p.toLocation||!targetPlace||(targetWarehouse.id===w.id&&targetPlace.code===place.code))return {ok:false,message:'اختر مخزناً أو موقع وجهة مختلفاً وصالحاً.'};
    }
    if(p.expiry&&(!/^\d{4}-\d{2}-\d{2}$/.test(p.expiry)||!Number.isFinite(new Date(p.expiry).getTime())))return {ok:false,message:'تاريخ انتهاء الدفعة غير صالح.'};
    const makeBatch=()=>{const b={id:uid('b'),productId:p.productId,code:String(p.batchCode||'DEMO-'+sequence).slice(0,80),location:place.full,locationEn:place.en,locationCode:place.code,warehouseId:w.id,branch:w.branch,qty:0,reserved:0,expiry:p.expiry||null};t.batches.push(b);return b;};
    if(['receive','opening','return','adjust'].includes(p.type)){source=source||makeBatch();source.qty=Number(source.qty)+qty;}
    if(p.type==='count')source.qty=qty;
    if(['issue','transfer'].includes(p.type))source.qty=Number(source.qty)-qty;
    let target=null;
    if(p.type==='transfer'){
      target=t.batches.find(b=>b.productId===p.productId&&b.warehouseId===targetWarehouse.id&&b.branch===targetWarehouse.branch&&resolveLocation(targetWarehouse,b.location)?.code===targetPlace.code&&b.code===source.code&&b.expiry===source.expiry);
      if(!target){target={...source,id:uid('b'),warehouseId:targetWarehouse.id,branch:targetWarehouse.branch,location:targetPlace.full,locationEn:targetPlace.en,locationCode:targetPlace.code,qty:0,reserved:0};t.batches.push(target);}
      target.qty=Number(target.qty)+qty;
    }
    const currentActor=actor(s);
    const entry={id:uid('m'),productId:p.productId,type:p.type,qty,branch:w.branch,warehouseId:w.id,location:place.full,locationEn:place.en,locationCode:place.code,toWarehouseId:targetWarehouse?.id||null,toBranch:targetWarehouse?.branch||null,toLocation:targetPlace?.full||null,toLocationEn:targetPlace?.en||null,toLocationCode:targetPlace?.code||null,batchId:source.id,toBatchId:target?.id||null,date:D.today,reference:String(p.reference||'MOV-DEMO-'+(++sequence)).slice(0,100),actor:currentActor.name,actorId:currentActor.id,note:String(p.note||'حركة محلية تجريبية').slice(0,500)};
    t.movements.unshift(entry);log({...s,branch:w.branch},'حركة مخزون تجريبية: '+p.type,product.name+' / '+entry.reference);return {ok:true,message:'تم تحديث رصيد المخزن وسجل الحركة محلياً.',movement:entry};
  }
  const model={createState,can,transition,addMovement,log,scoped,quantities,docModule,uid,createWarehouse,updateWarehouse,archiveWarehouse,addLocation};root.MizanModel=model;
  if(typeof module!=='undefined'&&module.exports)module.exports=model;
})(typeof window!=='undefined'?window:globalThis);
