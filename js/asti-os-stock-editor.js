'use strict';
(function(){
const $=s=>document.querySelector(s);
let rows=[],canEdit=false,version=0,api=null,busy=false,loaded=false,pendingSale=null,variantCosts=[];
const validCount=n=>Number.isSafeInteger(n)&&n>=0;
function variants(p){
 const c=Array.isArray(p.colors)?p.colors:[];
 const mapped=c.filter(x=>x&&x.stock_by_size&&typeof x.stock_by_size==='object'&&!Array.isArray(x.stock_by_size));
 if(mapped.length){
  if(mapped.length!==c.length)return null;
  const result=[];
  for(let i=0;i<c.length;i++){
   for(const [size,n] of Object.entries(c[i].stock_by_size)){
    if(!size||!validCount(n))return null;
    result.push({index:i,size,n,label:(c[i].name||'Цвет')+' · '+size});
   }
  }
  return result.length&&result.reduce((a,v)=>a+v.n,0)===p.stock?result:null;
 }
 if(c.length>1)return null;
 // Legacy card: multiple labels can be aliases of one physical size.
 if(p.sizes?.length>1&&!p.sizes.slice(1).every(s=>typeof s==='string'&&/^\(.+\)$/.test(s)))return null;
 return [{index:-1,size:null,n:p.stock,label:[c[0]?.name,...(p.sizes||[])].filter(Boolean).join(' · ')||'Общий остаток'}];
}
function change(p,v,delta){
 if(![-1,1].includes(delta)||!validCount(p.stock))throw Error('invalid');
 const a=variants(p),match=a?.find(x=>x.index===v.index&&x.size===v.size);
 if(!match||match.n!==v.n||match.n+delta<0||p.stock+delta<0||p.stock+delta>2147483647)throw Error('invalid');
 const result={stock:p.stock+delta,status:p.stock+delta===0?'out_of_stock':'in_stock'};
 if(v.index!==-1){
  const c=JSON.parse(JSON.stringify(p.colors));
  c[v.index].stock_by_size[v.size]=v.n+delta;
  result.colors=c;
 }
 return result;
}
function picture(p){
 const u=p.images?.[0]||p.colors?.[0]?.image;
 if(typeof u!=='string')return null;
 try{const a=new URL(u,location.origin);if(a.protocol==='https:'&&(a.origin===location.origin||a.hostname==='cdn.jsdelivr.net'||a.hostname==='asti-shop.ru'||a.hostname==='vmxpylqftsjyzlavoqfj.supabase.co'))return a.href}catch{}
 return null;
}
function el(tag,txt,cls){const n=document.createElement(tag);if(txt!==undefined)n.textContent=txt;if(cls)n.className=cls;return n}
function price(value,decimal=false){
 const v=String(value??'').trim().replace(',','.');
 if(!v)return null;
 if(!(decimal?/^\d{1,9}(?:\.\d{1,2})?$/:/^\d{1,10}$/).test(v))throw Error('price');
 const n=Number(v);
 if(!Number.isFinite(n)||n<0||n>2147483647)throw Error('price');
 return n;
}
function money(n,unit){return n==null?'—':new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2}).format(n)+' '+unit}
function detailsPatch(values){
 const name=String(values.name??'').trim();
 if(!name||name.length>200)throw Error('name');
 return {name,price:price(values.price),old_price:price(values.old_price),source_price_cny:price(values.source_price_cny,true)};
}
function allocationPatch(p,groups){
 if(!Array.isArray(p.colors)||!p.colors.length||groups.length!==p.colors.length)throw Error('colors');
 const colors=JSON.parse(JSON.stringify(p.colors)),allSizes=new Set();let total=0;
 for(let i=0;i<groups.length;i++){
  const group=groups[i],name=String(group.name??'').trim();
  if(!name||name.length>100||!group.entries.length)throw Error('color');
  const map=Object.create(null),sizes=[];
  for(const entry of group.entries){
   const size=String(entry.size??'').trim(),raw=String(entry.n??'').trim();
   if(!size||size.length>40||Object.hasOwn(map,size)||!/^\d{1,10}$/.test(raw))throw Error('size');
   const n=Number(raw);if(!validCount(n)||n>2147483647)throw Error('count');
   map[size]=n;sizes.push(size);allSizes.add(size);total+=n;
  }
  colors[i].name=name;colors[i].sizes=sizes;colors[i].stock_by_size=map;
 }
 if(new Set(colors.map(c=>c.name.toLocaleLowerCase('ru'))).size!==colors.length||total!==p.stock)throw Error('total');
 return {colors,sizes:[...allSizes]};
}
function field(form,label,value,type='text'){
 const l=el('label',label),input=el('input');input.type=type;input.value=value??'';
 if(type==='number'){input.min='0';input.step='any';input.inputMode='decimal'}
 l.append(input);form.append(l);return input;
}
function action(txt,fn,primary=false){const b=el('button',txt,primary?'primary':undefined);b.type='button';b.disabled=busy||!canEdit;b.addEventListener('click',fn);return b}
function photoUrls(value,required=true){
 const images=String(value||'').split(/\s+/).filter(Boolean);
 if((required&&!images.length)||images.length>15||new Set(images).size!==images.length)throw Error('images');
 for(const url of images){const u=new URL(url);if(u.protocol!=='https:'||u.username||u.password||!['cdn.jsdelivr.net','vmxpylqftsjyzlavoqfj.supabase.co','asti-shop.ru'].includes(u.hostname))throw Error('image')}
 return images;
}
async function uploadProductPhoto(file,session){
 if(!file.type.startsWith('image/')||file.size>30*1024*1024)throw Error('file');
 const bmp=await createImageBitmap(file,{imageOrientation:'from-image'});
 const k=Math.min(1,1800/Math.max(bmp.width,bmp.height)),canvas=document.createElement('canvas');
 canvas.width=Math.max(1,Math.round(bmp.width*k));canvas.height=Math.max(1,Math.round(bmp.height*k));
 const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bmp,0,0,canvas.width,canvas.height);bmp.close?.();
 const blob=await new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('image')),'image/jpeg',.86));
 const key=crypto.randomUUID()+'.jpg';
 await session.request('/storage/v1/object/products/'+key,'POST',blob,undefined,{'x-upsert':'false','cache-control':'31536000'});
 return 'https://vmxpylqftsjyzlavoqfj.supabase.co/storage/v1/object/public/products/'+key;
}
function galleryEditor(raw,host,submit=null){
 const root=el('div'),picker=el('input');picker.type='file';picker.accept='image/*';picker.multiple=true;picker.hidden=true;
 const upload=el('button','Загрузить фото');upload.type='button';upload.onclick=()=>picker.click();
 const list=el('div'),msg=el('p','','hint');list.style.cssText='display:flex;flex-wrap:wrap;gap:8px;margin-top:8px';root.append(picker,upload,list,msg);host.append(root);
 raw.required=false;raw.parentNode.hidden=true;
 let uploading=false,drag=null;
 function draw(){
  upload.disabled=uploading;list.replaceChildren();let urls;try{urls=photoUrls(raw.value,false)}catch{msg.textContent='Проверьте ссылки на фото.';return}
  function commit(){raw.value=urls.join('\n');raw.dispatchEvent(new Event('input'))}
  function move(i,j){if(uploading||i===j||j<0||j>=urls.length)return;urls.splice(j,0,...urls.splice(i,1));commit()}
  urls.forEach((url,i)=>{
   const item=el('div'),img=el('img'),handle=el('button',i===0?'Главное · ↕':String(i+1)+' · ↕'),remove=el('button','×');
   item.dataset.photoIndex=String(i);item.style.cssText='position:relative;width:96px;min-width:0';img.src=url;img.alt='Фото '+(i+1);img.width=96;img.height=96;img.loading='lazy';img.draggable=false;img.style.cssText='display:block;object-fit:cover;border-radius:8px';
   handle.type=remove.type='button';handle.disabled=remove.disabled=uploading;handle.style.cssText='width:100%;padding:5px 2px;font-size:12px;touch-action:none;cursor:grab';handle.setAttribute('aria-label','Переместить фото '+(i+1)+'; стрелки влево и вправо');
   remove.style.cssText='position:absolute;top:3px;right:3px;padding:2px 8px;min-height:28px';remove.setAttribute('aria-label','Удалить фото '+(i+1));remove.onclick=()=>{urls.splice(i,1);commit()};
   handle.addEventListener('keydown',e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();const j=i+(e.key==='ArrowLeft'?-1:1);move(i,j);list.children[j]?.querySelector('button')?.focus()}});
   handle.addEventListener('pointerdown',e=>{if(uploading||e.button!==0)return;drag={i,id:e.pointerId};handle.setPointerCapture(e.pointerId);item.style.opacity='.55'});
   handle.addEventListener('pointerup',e=>{if(drag?.id!==e.pointerId)return;const target=document.elementFromPoint(e.clientX,e.clientY)?.closest('[data-photo-index]');drag=null;item.style.opacity='';if(target&&list.contains(target))move(i,Number(target.dataset.photoIndex))});
   handle.addEventListener('pointercancel',()=>{drag=null;item.style.opacity=''});item.append(img,handle,remove);list.append(item);
  });
 }
 raw.addEventListener('input',draw);raw.form?.addEventListener('reset',()=>queueMicrotask(draw));
 picker.addEventListener('change',async()=>{
  if(uploading||busy||!canEdit||!api)return;const ticket=version,session=api;let urls;
  try{urls=photoUrls(raw.value,false)}catch{msg.textContent='Исправьте ссылки на фото.';return}
  const files=[...picker.files];if(!files.length)return;
  if(urls.length+files.length>15){msg.textContent='Максимум 15 фото.';picker.value='';return}
  uploading=true;picker.disabled=true;raw.disabled=true;if(submit)submit.disabled=true;draw();
  try{for(const file of files){if(version!==ticket||!canEdit)throw Error('session');msg.textContent='Загрузка '+(urls.length+1)+'…';const url=await uploadProductPhoto(file,session);if(version!==ticket)throw Error('session');urls.push(url);raw.value=urls.join('\n');raw.dispatchEvent(new Event('input'));draw()}msg.textContent='Фото загружены. Сохраните карточку.'}
  catch{msg.textContent='Не все фото загрузились. Попробуйте JPG/PNG или повторите загрузку.'}
  finally{uploading=false;picker.disabled=false;raw.disabled=false;if(submit)submit.disabled=busy||!canEdit;picker.value='';draw()}
 });draw();return {get uploading(){return uploading},draw};
}
function colorPhotoPicker(host,initial=[],globalPhotos,names){
 const root=el('details',undefined,'inventory-details'),title=el('summary','Фотографии по цветам'),body=el('div'),choices=new Map();
 root.append(title,body);host.append(root);
 for(const color of initial){const urls=Array.isArray(color.images)&&color.images.length?color.images:color.image?[color.image]:[];choices.set(String(color.name||'').trim().toLocaleLowerCase('ru'),[...urls])}
 function render(){
  body.replaceChildren();let all=[];try{all=photoUrls(globalPhotos.value,false)}catch{}
  const colors=[...new Set(names().map(n=>String(n||'').trim()).filter(Boolean))];
  if(!colors.length){body.append(el('p','Сначала укажите цвета товара.','hint'));return}
  for(const name of colors){
   const key=name.toLocaleLowerCase('ru'),selected=choices.get(key)||[],box=el('div',undefined,'allocation-group');box.append(el('strong',name));
   const urls=[...new Set([...all,...selected])];
   if(!urls.length)box.append(el('p','Загрузите фотографии в общую галерею.','hint'));
   for(const url of urls){
    const row=el('label'),check=el('input');check.type='checkbox';check.checked=selected.includes(url);
    const img=el('img');img.src=url;img.alt='Фото';img.width=64;img.height=64;img.style.objectFit='cover';
    check.onchange=()=>{const old=choices.get(key)||[];choices.set(key,check.checked?[...new Set([...old,url])]:old.filter(x=>x!==url))};
    row.append(check,img);box.append(row)
   }
   body.append(box)
  }
 }
 globalPhotos.addEventListener('input',render);root.addEventListener('toggle',()=>{if(root.open)render()});render();
 return {render,apply(colors){return colors.map(color=>{const key=String(color.name||'').trim().toLocaleLowerCase('ru');if(!choices.has(key))return color;const urls=photoUrls((choices.get(key)||[]).join('\n'),false);const result={...color};if(urls.length){result.images=urls;result.image=urls[0]}else{delete result.images;delete result.image}return result})},reset(){choices.clear();render()}};
}
function editor(p){
 const d=el('details',undefined,'inventory-details'),sum=el('summary','Изменить карточку'),body=el('div');
 const name=field(body,'Название',p.name),retail=field(body,'Цена продажи, ₽',p.price,'number'),old=field(body,'Старая цена, ₽',p.old_price,'number'),source=field(body,'Цена закупки, ¥',p.source_price_cny,'number');
 const catLabel=el('label','Тип вещи'),cat=el('select');for(const [key,name] of Object.entries(CATEGORY_NAMES)){const o=el('option',name);o.value=key;cat.append(o)}if(!Object.hasOwn(CATEGORY_NAMES,p.category)){const o=el('option',p.category||'Не указан');o.value=p.category||'';cat.append(o)}cat.value=p.category||'';catLabel.append(cat);body.append(catLabel);
 const descLabel=el('label','Описание и характеристики'),desc=el('textarea');desc.value=p.description||'';desc.maxLength=3000;descLabel.append(desc);body.append(descLabel);
 const photosLabel=el('label','Ссылки на фото (по одной на строку)'),photos=el('textarea');photos.value=(p.images||[]).join('\n');photosLabel.append(photos);body.append(photosLabel);
 const publishLabel=el('label','Показывать на ASTI Shop'),publish=el('input');publish.type='checkbox';publish.checked=p.is_published!==false;publishLabel.prepend(publish);body.append(publishLabel);
 const note=el('p','','hint');let gallery;const submit=action('Сохранить карточку',()=>{
  try{const patch=detailsPatch({name:name.value,price:retail.value,old_price:old.value,source_price_cny:source.value});if(gallery.uploading)throw Error('upload');if(desc.value.trim().length>3000)throw Error('description');if(cat.value&&cat.value!==p.category)patch.category=cat.value;patch.description=desc.value.trim();patch.images=photoUrls(photos.value,publish.checked);patch.is_published=publish.checked;patch.colors=colorPhotos.apply(p.colors||[]);save(p,()=>patch)}
  catch(e){note.textContent='Проверьте название и цены. Рубли — целые числа, юани — до двух знаков после запятой.'}
 },true);gallery=galleryEditor(photos,body,submit);const colorPhotos=colorPhotoPicker(body,p.colors||[],photos,()=> (p.colors||[]).map(c=>c.name));body.append(submit,note);
 d.append(sum,body);return d;
}
function allocationEditor(p){
 const colors=Array.isArray(p.colors)?p.colors:[];
 // Legacy cards can use two size labels for one physical size: do not split aliases automatically.
 if(!colors.length||(!variants(p)?.some(v=>v.index>=0)&&colors.length===1))return null;
 const d=el('details',undefined,'inventory-details'),sum=el('summary','Редактировать цвета и размеры'),body=el('div'),groups=[];
 body.append(el('p','Укажите фактические количества для каждого размера. Сумма должна равняться '+p.stock+' шт. Пустое поле не считается нулём.','hint'));
 for(const c of colors){
  const block=el('div',undefined,'allocation-group'),name=field(block,'Цвет',c.name),entries=[];
  const opts=Array.isArray(c.sizes)&&c.sizes.length?c.sizes:p.sizes||[];
  const known=c.stock_by_size&&typeof c.stock_by_size==='object'?c.stock_by_size:{};
  const add=(size='',n='')=>{
   const line=el('div',undefined,'allocation-line'),sizeInput=field(line,'Размер',size),count=field(line,'Количество',n,'number');count.step='1';
   const e={sizeInput,count};const remove=action('Убрать',()=>{entries.splice(entries.indexOf(e),1);line.remove()});line.append(remove);entries.push(e);block.insertBefore(line,more);
  };
  const more=action('+ Размер',()=>add());block.append(more);
  for(const size of new Set([...opts,...Object.keys(known)]))add(size,Object.hasOwn(known,size)?known[size]:'');
  groups.push({name,entries});body.append(block);
 }
 const note=el('p','','hint');
 body.append(action('Сохранить цвета и размеры',()=>{
  try{const patch=allocationPatch(p,groups.map(g=>({name:g.name.value,entries:g.entries.map(e=>({size:e.sizeInput.value,n:e.count.value}))})));save(p,()=>patch)}
  catch(e){note.textContent='Проверьте уникальность цветов и размеров, заполните все количества. Сумма должна равняться общему остатку.'}
 },true),note);d.append(sum,body);return d;
}
const CATEGORY_NAMES={jackets:'Куртки и пуховики',tshirts:'Футболки',polo:'Поло',zip:'Зипки',hoodies:'Худи',sweaters:'Свитера',jeans:'Джинсы',pants:'Брюки',shorts:'Шорты',shirts:'Рубашки',suits:'Костюмы',shoes:'Обувь',hats:'Головные уборы',bags:'Сумки и аксессуары'};
function newProduct(values,id){
 const base=detailsPatch(values),category=values.category;
 if(!Object.hasOwn(CATEGORY_NAMES,category)||base.price==null||base.price<=0)throw Error('category_or_price');
 const desc=String(values.description||'').trim();
 if(desc.length>3000)throw Error('description');
 const images=photoUrls(values.images,values.publish===true);
 const colors=[],map=new Map(),sizes=new Set();let stock=0;
 for(const line of String(values.variants||'').split(/\n/).map(x=>x.trim()).filter(Boolean)){
  const fields=line.split('|').map(x=>x.trim());
  if(fields.length!==3)throw Error('variant');
  const [name,size,qty]=fields;
  if(!name||name.length>100||!size||size.length>40||!/^\d{1,5}$/.test(qty))throw Error('variant');
  const n=Number(qty),key=name.toLocaleLowerCase('ru');let color=map.get(key);
  if(!color){color={name,sizes:[],stock_by_size:Object.create(null)};map.set(key,color);colors.push(color)}
  if(Object.hasOwn(color.stock_by_size,size))throw Error('duplicate');
  color.stock_by_size[size]=n;color.sizes.push(size);sizes.add(size);stock+=n;
 }
 if(!colors.length||stock<=0||stock>100000)throw Error('stock');
 return {id,...base,description:desc,category,images,colors,sizes:[...sizes],stock,status:'in_stock',is_published:values.publish===true,is_external:false,is_new:true};
}
let pendingProduct=null;
function setupProductForm(){
 const form=$('#new-product-form');const cat=form.elements.category;form.elements.publish.required=false;form.elements.publish.checked=true;form.elements.images.required=false;const galleryHost=el('div',undefined,'wide');form.prepend(galleryHost);const gallery=galleryEditor(form.elements.images,galleryHost,form.elements.submit);
 for(const [key,name] of Object.entries(CATEGORY_NAMES)){const o=el('option',name);o.value=key;cat.append(o)}
 const raw=form.elements.variants,editorRoot=el('div',undefined,'quick-variants');
 raw.parentNode.after(editorRoot);editorRoot.classList.add('wide');
 raw.parentNode.hidden=true;raw.required=false;
 let entries=[];
 let colorPhotos=null;
 function syncVariants(){raw.value=entries.map(e=>[e.color.value.trim(),e.size.value.trim(),e.qty.value.trim()].join(' | ')).join('\n');colorPhotos?.render()}
 function addVariant(color='',size='',qty='1'){
  const box=el('div',undefined,'allocation-group'),c=field(box,'Цвет',color),sz=field(box,'Размер',size),n=field(box,'Количество',qty,'number');n.min='0';n.step='1';
  const chips=el('div',undefined,'quick-chips');
  for(const val of ['XS','S','M','L','XL','XXL','ONE SIZE']){const b=el('button',val,'quick-chip');b.type='button';b.onclick=()=>{sz.value=val;syncVariants()};chips.append(b)}
  sz.parentNode.after(chips);
  const colors=el('div',undefined,'quick-chips');
  for(const val of ['Чёрный','Белый','Серый','Коричневый','Синий','Зелёный','Бежевый']){const b=el('button',val,'quick-chip');b.type='button';b.onclick=()=>{c.value=val;syncVariants()};colors.append(b)}
  c.parentNode.after(colors);
  const record={box,color:c,size:sz,qty:n};entries.push(record);
  const controls=el('div',undefined,'quick-chips');
  for(const delta of [-1,1]){const b=el('button',delta===-1?'−':'+','quick-chip');b.type='button';b.onclick=()=>{n.value=String(Math.max(0,Math.min(99999,(Number(n.value)||0)+delta)));syncVariants()};controls.append(b)}
  const remove=el('button','Убрать');remove.type='button';remove.onclick=()=>{if(entries.length>1){entries=entries.filter(x=>x!==record);box.remove();syncVariants()}};controls.append(remove);box.append(controls);
  for(const input of [c,sz,n])input.addEventListener('input',syncVariants);
  editorRoot.insertBefore(box,add);syncVariants();
 }
 const add=el('button','+ Другой цвет / размер','quick-chip');add.type='button';add.onclick=()=>addVariant(entries.at(-1)?.color.value||'');editorRoot.append(el('small','Цвета, размеры и количество'),add);colorPhotos=colorPhotoPicker(editorRoot,[],form.elements.images,()=>entries.map(e=>e.color.value));
 function resetVariants(){for(const e of entries)e.box.remove();entries=[];addVariant()}
 form.addEventListener('reset',()=>queueMicrotask(()=>{resetVariants();form.elements.publish.checked=true;gallery.draw();colorPhotos.reset()}));resetVariants();
 form.addEventListener('submit',async e=>{
  e.preventDefault();if(!canEdit||busy||!api||pendingSale||gallery.uploading)return;
  const fields=form.elements,msg=$('#new-product-status');let payload;
  try{
   const values={};for(const k of ['name','category','description','price','old_price','source_price_cny','images','variants'])values[k]=fields[k].value;values.publish=fields.publish.checked;
   payload=newProduct(values,pendingProduct?.id||crypto.randomUUID());payload.colors=colorPhotos.apply(payload.colors);
   if(pendingProduct&&JSON.stringify(payload)!==JSON.stringify(pendingProduct))throw Error('pending');
  }catch{msg.textContent='Проверьте все поля, ссылки на фото и варианты. При повторе неподтверждённой отправки не меняйте данные.';return}
  pendingProduct=payload;const ticket=version,session=api;busy=true;fields.submit.disabled=true;msg.textContent='Добавляем товар…';
  let ok=false;
  try{
   const res=await (await session.request('/rest/v1/products?on_conflict=id','POST',payload,undefined,{Prefer:'resolution=ignore-duplicates,return=representation'})).json();
   if(ticket!==version)return;
   if(!Array.isArray(res))throw Error('response');
   if(res.length===0){const check=await (await session.request('/rest/v1/products?id=eq.'+payload.id+'&select=id')).json();if(!Array.isArray(check)||check.length!==1)throw Error('missing')}
   else if(res.length!==1||res[0].id!==payload.id)throw Error('response');
   if(ticket!==version)return;
   pendingProduct=null;ok=true;form.reset();msg.textContent=payload.is_published?'Товар опубликован в ASTI Shop.':'Товар сохранён в ASTI OS без публикации.';
  }catch{if(ticket===version)msg.textContent='Публикация не подтверждена. Повторите с теми же данными, чтобы не создать дубль.'}
  finally{if(ticket===version){busy=false;fields.submit.disabled=false}}
  if(!ok||ticket!==version)return;
  await load(session.request,session.refresh);
  if(version===ticket+1)await session.refresh();
 });
}
let layout='cards';
const selection=new Map();
function filterProducts(items,q,filter,category,sort){
 const result=items.filter(p=>q.split(/\s+/).every(term=>[p.name,p.category,CATEGORY_NAMES[p.category],...(p.sizes||[]),...(p.colors||[]).map(c=>c.name)].filter(Boolean).join(' ').toLocaleLowerCase('ru').includes(term))&&(!category||p.category===category)&&(filter==='all'||(filter==='zero'?p.stock===0:filter==='low'?p.stock>0&&p.stock<=2:p.stock>0)));
 const byName=(a,b)=>a.name.localeCompare(b.name,'ru');
 return result.sort((a,b)=>sort==='low'?a.stock-b.stock||byName(a,b):sort==='price-low'||sort==='price-high'?(a.price==null?1:0)-(b.price==null?1:0)||(a.price==null||b.price==null?0:(sort==='price-low'?a.price-b.price:b.price-a.price))||byName(a,b):byName(a,b));
}
function updateCategories(){
 const sel=$('#inventory-category'),prev=sel.value,values=[...new Set(rows.map(p=>p.category).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'ru'));
 sel.replaceChildren();const all=el('option','Все категории');all.value='';sel.append(all);
 for(const v of values){const opt=el('option',CATEGORY_NAMES[v]||v);opt.value=v;sel.append(opt)}
 sel.value=values.includes(prev)?prev:'';
}
function setLayout(mode){
 layout=mode==='list'?'list':'cards';
 $('#stock-editor-list').classList.toggle('list-mode',layout==='list');
 $('#inventory-cards-mode').setAttribute('aria-pressed',String(layout==='cards'));
 $('#inventory-list-mode').setAttribute('aria-pressed',String(layout==='list'));
}
function saleMinor(value){
 const raw=String(value??'').trim().replace(',','.');
 const m=raw.match(/^(\d{1,10})(?:\.(\d{1,2}))?$/);
 if(!m)throw Error('amount');
 const n=Number(m[1])*100+Number((m[2]||'').padEnd(2,'0'));
 if(!Number.isSafeInteger(n)||n<=0||n>100000000000)throw Error('amount');
 return n;
}
function saleBody(p,v,revenue,cost,id){
 if(!v||v.n<1||p.status!=='in_stock')throw Error('variant');
 return {p_request:id,p_product:p.id,p_version:p.updated_at,p_color:v.index,p_size:v.size,p_revenue:saleMinor(revenue),p_cost:saleMinor(cost)};
}
function knownUnitCost(p,v,costs){
 if(!v||v.index<0||!Number.isSafeInteger(v.n)||v.n<1)return null;
 const c=costs.find(c=>c.product_id===p.id&&c.color_index===v.index&&c.size===v.size&&c.stock_version===p.updated_at&&c.units===v.n);
 if(!c||!Number.isSafeInteger(c.cost_minor)||c.cost_minor<1)return null;
 const n=Math.round(c.cost_minor/c.units);return n>0?n:null;
}
function saleEditor(p,options,onSaved=null){
 const d=el('details',undefined,'inventory-details sale-details'),sum=el('summary','Продать 1 шт.'),body=el('div'),select=el('select'),label=el('label','Цвет и размер');
 const available=options.filter(v=>v.n>0);
 for(const [i,v] of available.entries()){const o=el('option',v.label+' · '+v.n+' шт.');o.value=String(i);select.append(o)}
 const chosen=selection.get(p.id);const chosenIndex=available.findIndex(v=>v.index===chosen?.index&&v.size===chosen?.size);select.value=String(chosenIndex>=0?chosenIndex:0);d.addEventListener('toggle',()=>{if(d.open){const pick=selection.get(p.id),i=available.findIndex(v=>v.index===pick?.index&&v.size===pick?.size);if(i>=0)select.value=String(i)}});label.append(select);body.append(label);
 label.hidden=true;
 const choices=el('div',undefined,'quick-variants'),buttons=[];
 choices.append(el('small','Цвет и размер'));const chipRow=el('div',undefined,'quick-chips');choices.append(chipRow);
 let applyCost=()=>{};function syncChoice(){for(const [i,b] of buttons)b.setAttribute('aria-pressed',String(select.value===String(i)));applyCost()}
 for(const [i,v] of available.entries()){const b=el('button',v.label+' · '+v.n+' шт.','quick-chip');b.type='button';b.disabled=busy||!canEdit;b.onclick=()=>{if(busy)return;select.value=String(i);syncChoice()};buttons.push([i,b]);chipRow.append(b)}
 d.addEventListener('toggle',syncChoice);syncChoice();body.append(choices);
 const revenue=field(body,'Фактически получено, ₽',p.price,'number'),cost=field(body,'Себестоимость с доставкой, ₽','','number');
 const costNote=el('p','','hint');body.append(costNote);
 const info=el('p','Списание произойдёт только после подтверждения оплаченной продажи.','hint'),profit=el('p','Валовая прибыль: —','sale-profit'),note=el('p','','hint');
 function calc(){try{const sale=saleMinor(revenue.value),cogs=saleMinor(cost.value),net=sale-cogs;profit.textContent='Валовая прибыль: '+money(net/100,'₽')+' · Маржа: '+(net/sale*100).toLocaleString('ru-RU',{maximumFractionDigits:1})+'%'}catch{profit.textContent='Валовая прибыль: — · Маржа: —'}}
 let quoted=null,lastChoice=null;
 applyCost=()=>{
  const v=available[Number(select.value)],key=v?.index+':'+v?.size;
  if(key===lastChoice)return;lastChoice=key;quoted=knownUnitCost(p,v,variantCosts);
  cost.value=quoted===null?'':(quoted/100).toFixed(2);
  costNote.textContent=quoted===null?'Себестоимость не подтверждена закупками. Введите фактическую сумму с доставкой.':'Подставлена средняя фактическая себестоимость оставшихся вещей этого варианта.';
  calc();
 };
 revenue.addEventListener('input',calc);cost.addEventListener('input',()=>{calc();costNote.textContent=quoted!==null&&Number(cost.value)===quoted/100?'Себестоимость из учтённых поставок.':'Вручную введённая себестоимость.'});applyCost();
 const submit=action('Подтвердить продажу',async()=>{
  if(busy||!api||!canEdit)return;
  if(pendingProduct){note.textContent='Сначала проверьте публикацию нового товара.';return}
  let payload;
  try{
   const candidate={...saleBody(p,available[Number(select.value)],revenue.value,cost.value,pendingSale?.p_request||crypto.randomUUID()),p_auto:quoted!==null&&saleMinor(cost.value)===quoted};
   if(pendingSale&&JSON.stringify(candidate)!==JSON.stringify(pendingSale)){note.textContent='Есть неподтверждённая продажа. Повторите прежние данные или проверьте историю после обновления.';return}
   payload=candidate;
  }catch{note.textContent='Введите фактическую цену и себестоимость больше нуля.';return}
  pendingSale=payload;
  const ticket=version,session=api;busy=true;submit.disabled=true;select.disabled=revenue.disabled=cost.disabled=true;note.textContent='Сохраняем продажу…';
  let ok=false;
  try{
   const result=await (await session.request('/rest/v1/rpc/asti_os_sell_costed','POST',payload)).json();
   if(ticket!==version)return;
   if(result?.id!==payload.p_request||!validCount(result.stock_after))throw Error('response');
   pendingSale=null;ok=true;
   note.textContent='Продажа записана.';
  }catch(e){if(ticket===version)note.textContent='Не удалось подтвердить продажу. Не создавайте новую: повторите этот запрос или проверьте историю.'}
  finally{if(ticket===version){busy=false;submit.disabled=false;select.disabled=revenue.disabled=cost.disabled=false}}
  if(!ok||ticket!==version)return;
  await load(session.request,session.refresh);
  if(version!==ticket+1)return;
  await session.refresh(true);
  if(version===ticket+1){$('#stock-editor-status').textContent='Продажа сохранена: остаток, выручка и себестоимость обновлены.';if(onSaved)onSaved();}
 },true);
 body.append(info,profit,submit,note);d.append(sum,body);return d;
}
let quickSaleId=null;
function sellableProducts(items,query){
 const q=String(query||'').trim().toLocaleLowerCase('ru').split(/\s+/).filter(Boolean);
 return items.filter(p=>p.status==='in_stock'&&p.stock>0&&variants(p)?.some(v=>v.n>0)&&q.every(t=>[p.name,CATEGORY_NAMES[p.category],...(p.sizes||[]),...(p.colors||[]).map(c=>c.name)].filter(Boolean).join(' ').toLocaleLowerCase('ru').includes(t)));
}
function renderQuickSale(){
 const root=$('#quick-sale-products'),form=$('#quick-sale-fields'),msg=$('#quick-sale-message'),search=$('#quick-sale-search');
 if(!root||!form||!msg||!search)return;
 root.replaceChildren();form.replaceChildren();
 if(!loaded||!canEdit){msg.textContent=loaded?'Для продажи нужны права администратора.':'Склад загружается или недоступен.';return}
 msg.textContent='';
 const available=sellableProducts(rows,search.value);
 if(!available.length){msg.textContent='Нет подходящих товаров с уточнённым остатком.';return}
 const p=available.find(x=>x.id===quickSaleId)||null;
 for(const product of available){
  const button=el('button',undefined,'sale-product-choice');button.type='button';button.disabled=busy;button.setAttribute('aria-pressed',String(product.id===p?.id));
  const img=picture(product);if(img){const i=el('img');i.src=img;i.alt='';i.loading='lazy';i.referrerPolicy='no-referrer';button.append(i)}
  const info=el('span');info.append(el('strong',product.name),el('small',money(product.price,'₽')+' · '+product.stock+' шт.'));button.append(info);
  button.onclick=()=>{quickSaleId=product.id;renderQuickSale()};root.append(button);
 }
 if(!p){form.append(el('p','Выбери товар из списка.','hint'));return}
 form.append(el('h3',p.name));
 const editor=saleEditor(p,variants(p),()=>{quickSaleId=null;search.value='';renderQuickSale();msg.textContent='Продажа записана. Остаток и финансы обновлены.'});
 editor.open=true;form.append(editor);
}
function openQuickSale(){
 const panel=$('#quick-sale-panel');if(!panel)return;
 panel.hidden=false;renderQuickSale();panel.scrollIntoView({block:'start'});$('#quick-sale-search').focus({preventScroll:true});
}
$('#quick-sale-search')?.addEventListener('input',()=>{quickSaleId=null;renderQuickSale()});
function render(){
 const out=$('#stock-editor-list');out.replaceChildren();$('#new-product-panel').hidden=!canEdit;$('#new-product-form').elements.submit.disabled=busy||!canEdit;
 const q=$('#stock-editor-search').value.trim().toLocaleLowerCase('ru'),filter=$('#stock-editor-filter').value;
 const filtered=filterProducts(rows,q,filter,$('#inventory-category').value,$('#inventory-sort').value);
 for(const [id,value] of [['inventory-total',rows.length],['inventory-units',rows.reduce((n,p)=>n+p.stock,0)],['inventory-low',rows.filter(p=>p.stock>0&&p.stock<=2).length]])$('#'+id).textContent=loaded?String(value):'—';
 $('#inventory-shown').textContent=loaded?'Показано '+filtered.length+' из '+rows.length:'';
 for(const p of filtered){
  const card=el('article',undefined,'inventory-item'),media=el('div',undefined,'inventory-media'),body=el('div',undefined,'inventory-body'),head=el('div',undefined,'inventory-head'),img=picture(p);
  media.append(el('span','A S T I','no-photo'));
  if(img){const i=el('img');i.src=img;i.alt='';i.loading='lazy';i.referrerPolicy='no-referrer';i.addEventListener('error',()=>i.remove());media.append(i)}
  const title=el('div');title.append(el('strong',p.name),el('small',(CATEGORY_NAMES[p.category]||p.category||'Товар')+' · '+p.stock+' шт.'));if(p.is_published===false)title.append(el('small','Скрыт с сайта'));head.append(title);media.append(el('span',p.stock===0?'Нет в наличии':p.stock<=2?'Осталось '+p.stock:'В наличии','inventory-stock-state'+(p.stock===0?' zero':p.stock<=2?' low':'')));card.append(media,body);body.append(head);
  const prices=el('div',undefined,'inventory-prices');const retail=el('div');retail.append(el('small','Продажа'),el('strong',money(p.price,'₽')));if(p.old_price!=null)retail.append(el('s',money(p.old_price,'₽')));
  const source=el('div');source.append(el('small','Закупка'),el('strong',money(p.source_price_cny,'¥')));prices.append(retail,source);body.append(prices);
  const tags=el('div',undefined,'inventory-tags');for(const size of p.sizes||[])tags.append(el('span',size));for(const c of p.colors||[]){const tag=el('span',c.name||'Цвет');if(/^#[0-9a-f]{6}$/i.test(c.hex||'')){const dot=el('i');dot.style.backgroundColor=c.hex;tag.prepend(dot)}tags.append(tag)}body.append(tags);
  const edits=el('div',undefined,'inventory-edits');if(canEdit){edits.append(editor(p));const alloc=allocationEditor(p);if(alloc)edits.append(alloc)}
  const a=variants(p),panel=el('div',undefined,'variant-panel');body.append(panel);
  if(!a){panel.append(el('p','Уточните остатки по цветам и размерам.','inventory-hint'));if(canEdit)body.append(edits);out.append(card);continue}
  // Keep selection when refreshing the catalogue after each successful edit.
  const groups=[...new Set(a.map(v=>v.index))];
  const saved=selection.get(p.id)||{};
  let color=groups.includes(saved.index)?saved.index:groups[0];
  let active=a.find(v=>v.index===color&&v.size===saved.size)||a.find(v=>v.index===color);
  const controlsRoot=el('div',undefined,'quick-variants');panel.append(controlsRoot);
  function draw(){
   selection.set(p.id,{index:color,size:active.size});
   controlsRoot.replaceChildren();
   const colors=el('div',undefined,'quick-chips');
   for(const idx of groups){
    const c=p.colors?.[idx<0?0:idx],b=el('button',c?.name||'Общий остаток','quick-chip');
    b.type='button';b.setAttribute('aria-pressed',String(idx===color));
    if(/^#[0-9a-f]{6}$/i.test(c?.hex||'')){const dot=el('i');dot.style.backgroundColor=c.hex;b.prepend(dot)}
    b.onclick=()=>{color=idx;active=a.find(v=>v.index===idx&&v.size===active.size)||a.find(v=>v.index===idx);draw()};
    colors.append(b);
   }
   controlsRoot.append(el('small','Цвет'),colors);
   const sizes=el('div',undefined,'quick-chips');
   for(const v of a.filter(x=>x.index===color)){
    const b=el('button',v.size||p.sizes?.join(' ')||'ONE SIZE','quick-chip size-chip');
    b.append(el('small',v.n+' шт.'));b.type='button';b.setAttribute('aria-pressed',String(active===v));b.onclick=()=>{active=v;draw()};sizes.append(b);
   }
   controlsRoot.append(el('small','Размер'),sizes);
   const line=el('div',undefined,'inventory-variant'),label=el('span',active.label),minus=el('button','−'),count=el('strong',String(active.n)),plus=el('button','+');
   minus.type=plus.type='button';minus.disabled=busy||!canEdit||active.n===0;plus.disabled=busy||!canEdit;
   minus.setAttribute('aria-label','Убрать одну единицу: '+p.name+' '+active.label);plus.setAttribute('aria-label','Добавить одну единицу: '+p.name+' '+active.label);
   minus.onclick=()=>mutate(p,active,-1);plus.onclick=()=>mutate(p,active,1);
   const controls=el('div',undefined,'inventory-controls');controls.append(minus,count,plus);line.append(label,controls);controlsRoot.append(line);
  }
  draw();
  if(canEdit){if(p.status==='in_stock'&&a.some(v=>v.n>0))edits.prepend(saleEditor(p,a));body.append(edits)}out.append(card)
 }
 if(!out.children.length)out.append(el('p',busy?'Загружаем каталог…':loaded?'Нет товаров по выбранному фильтру.':'Каталог недоступен.','hint'));
}
async function load(request,refresh){
 const ticket=++version;api={request,refresh};busy=true;canEdit=false;loaded=false;rows=[];variantCosts=[];render();
 $('#stock-editor-status').textContent='Загрузка склада…';
 try{
  const admin=await (await request('/rest/v1/rpc/is_admin','POST',{})).json();
  if(ticket!==version)return;
  canEdit=admin===true;
  const all=[];let complete=false;
  for(let offset=0;offset<100000;offset+=200){
   const q=new URLSearchParams({select:'id,name,description,category,price,old_price,source_price_cny,stock,status,colors,sizes,images,is_published,updated_at',...(canEdit?{}:{is_published:'eq.true'}),is_external:'eq.false',status:'in.(in_stock,out_of_stock)',order:'name.asc,id.asc',limit:200,offset});
   const batch=await (await request('/rest/v1/products?'+q)).json();
   if(ticket!==version)return;
   if(!Array.isArray(batch)||!batch.every(p=>typeof p.id==='string'&&typeof p.name==='string'&&typeof p.updated_at==='string'&&validCount(p.stock)))throw Error('format');
   all.push(...batch);if(batch.length<200){complete=true;break}
  }
  if(!complete)throw Error('limit');rows=all;loaded=true;updateCategories();
 if(canEdit){try{const costs=[];for(let offset=0;offset<100000;offset+=200){const q=new URLSearchParams({select:'product_id,color_index,size,stock_version,units,cost_minor',order:'product_id.asc,color_index.asc,size.asc',limit:200,offset});const batch=await(await request('/rest/v1/asti_os_variant_costs?'+q)).json();if(ticket!==version)return;if(!Array.isArray(batch))throw Error('format');costs.push(...batch);if(batch.length<200){variantCosts=costs;break}}}catch{variantCosts=[]}}
  if(pendingSale){const check=await (await request('/rest/v1/asti_os_sales?id=eq.'+pendingSale.p_request+'&select=id')).json();if(ticket!==version)return;if(Array.isArray(check)&&check.length===1){pendingSale=null;await refresh(true);if(ticket!==version)return;}}
  if(pendingProduct&&rows.some(r=>r.id===pendingProduct.id)){pendingProduct=null;$('#new-product-form').reset();$('#new-product-status').textContent='Товар сохранён в базе.';}
  $('#stock-editor-status').textContent=canEdit?'Изменения сохраняются в каталоге ASTI Shop.':'Просмотр: для изменения остатков нужны права администратора магазина.';
 }catch(e){if(ticket===version){rows=[];loaded=false;canEdit=false;$('#stock-editor-status').textContent='Не удалось загрузить склад. Обновите страницу.'}}
 finally{if(ticket===version){busy=false;render();renderQuickSale()}}
}
async function mutate(p,v,delta){return save(p,()=>change(p,v,delta))}
async function save(p,makePatch){
 if(busy||!canEdit||!api)return;
 if(pendingSale||pendingProduct){$('#stock-editor-status').textContent='Сначала подтвердите или проверьте предыдущую операцию.';return;}
 const ticket=version,session=api;busy=true;render();
 let message='';
 try{
  const patch=makePatch();
  const q=new URLSearchParams({id:'eq.'+p.id,updated_at:'eq.'+p.updated_at,stock:'eq.'+p.stock,is_published:'eq.'+String(p.is_published!==false),is_external:'eq.false',status:'eq.'+p.status});
  const result=await (await session.request('/rest/v1/products?'+q,'PATCH',patch,undefined,{Prefer:'return=representation'})).json();
  if(ticket!==version)return;
  if(!Array.isArray(result)||result.length!==1)throw Error('conflict');
  message='Сохранено в каталоге: '+p.name+' · '+result[0].stock+' шт.';
 }catch(e){if(ticket===version)message='Изменение не подтверждено. Остатки обновлены из базы; проверьте число перед повтором.'}
 if(ticket!==version)return;
 await load(session.request,session.refresh);
 if(version!==ticket+1)return;
 await session.refresh();
 if(version===ticket+1)$('#stock-editor-status').textContent=message;
}
function clear(){variantCosts=[];quickSaleId=null;if($('#quick-sale-panel'))$('#quick-sale-panel').hidden=true;if($('#quick-sale-search'))$('#quick-sale-search').value='';for(const id of ['#quick-sale-products','#quick-sale-fields'])$('#'+id.slice(1))?.replaceChildren?.();if($('#quick-sale-message'))$('#quick-sale-message').textContent='';selection.clear();pendingSale=null;pendingProduct=null;$('#new-product-form').reset();$('#new-product-panel').hidden=true;$('#new-product-panel').open=false;$('#new-product-status').textContent='';version++;rows=[];loaded=false;api=null;busy=false;canEdit=false;$('#stock-editor-list').replaceChildren();$('#stock-editor-status').textContent='';$('#stock-editor-search').value='';for(const id of ['inventory-total','inventory-units','inventory-low'])$('#'+id).textContent='—';$('#inventory-shown').textContent='';updateCategories();$('#inventory-sort').value='name';$('#stock-editor-filter').value='all';}
$('#stock-editor-search').addEventListener('input',render);
$('#stock-editor-filter').addEventListener('change',render);
$('#inventory-category').addEventListener('change',render);
$('#inventory-sort').addEventListener('change',render);
$('#inventory-cards-mode').addEventListener('click',()=>setLayout('cards'));
$('#inventory-list-mode').addEventListener('click',()=>setLayout('list'));
if($('#new-product-form').elements)setupProductForm();
window.ASTIStockEditor={load,clear,variants,change,detailsPatch,allocationPatch,filterProducts,saleMinor,saleBody,newProduct,openQuickSale,sellableProducts,knownUnitCost};
})();
