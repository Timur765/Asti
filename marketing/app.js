const $=s=>document.querySelector(s);
const states={draft:'Черновик',queued:'В очереди',sending:'Отправляем',published:'Опубликовано',failed:'Ошибка подготовки',check:'Проверьте публикацию в Instagram',expired:'Время пропущено'};
function append(parent,tag,value){
  const node=document.createElement(tag);
  node.textContent=value;
  parent.append(node);
  return node;
}
async function load(){
  const {active,account,rows}=await (await fetch('api')).json();
  $('#status').textContent=active?'@'+account+' · отправка включена в настройках':'Только черновики · автопубликация выключена';
  const list=$('#list');
  list.replaceChildren();
  if(!rows.length) append(list,'p','Здесь появятся сохранённые ролики.');
  for(const row of rows){
    const card=append(list,'article','');
    append(card,'b',states[row.state]);
    append(card,'p',new Date(row.due*1000).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})+' МСК');
    append(card,'p',row.caption);
    const link=append(card,'a','Открыть видео ↗');
    link.href=row.video;
    link.target='_blank';
    link.rel='noopener noreferrer';
    function action(name,label){
      append(card,'button',label).onclick=()=>{
        if(confirm(label+'?')) save({action:name,id:row.id,account});
      };
    }
    if(row.state==='draft'){
      if(active) action('queue','Запланировать в @'+account);
      action('delete','Удалить черновик');
    }
    if(row.state==='queued') action('cancel','Вернуть в черновики');
  }
}
async function save(data){
  $('#error').textContent='';
  try{
    const r=await fetch('api',{method:'POST',headers:{'X-Asti':'reels','Content-Type':'application/json'},body:JSON.stringify(data)});
    if(!r.ok) throw Error();
    if(data.action==='add') $('form').reset();
    await load();
  }catch{$('#error').textContent='Обновите страницу и проверьте статус, ссылку и время публикации.'}
}
$('form').onsubmit=e=>{
  e.preventDefault();
  const data=Object.fromEntries(new FormData(e.target));
  save({...data,action:'add',due:Date.parse(data.due+':00+03:00')/1000});
};
function refresh(){load().catch(()=>{$('#status').textContent='Нет связи с сервером'})}
refresh();
setInterval(refresh,30000);
for(const button of document.querySelectorAll('[data-slot]')){
  button.onclick=()=>{
    const now=new Date(Date.now()+3*3600000);
    const slot=new Date(now);
    slot.setUTCHours(Number(button.dataset.slot),0,0,0);
    if(slot<=now) slot.setUTCDate(slot.getUTCDate()+1);
    $('input[name=due]').value=slot.toISOString().slice(0,16);
  };
}
