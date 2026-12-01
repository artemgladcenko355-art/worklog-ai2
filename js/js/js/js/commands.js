/* WorkLog — слой действий.
   Единственное место, где команды (от локального разбора или внешнего ИИ) превращаются в изменения данных:
   схема -> проверка -> план с предпросмотром -> выполнение -> отмена. Интерфейс чата и ИИ-провайдеры сюда не лезут в данные напрямую. */
const E=m=>{const e=new Error(m);e.user=true;return e};
const tick=()=>new Promise(r=>setTimeout(r,0));
const clone=o=>o==null?o:JSON.parse(JSON.stringify(o));
const addDays=(k,n)=>{const [y,m,d]=k.split('-').map(Number),x=new Date(Date.UTC(y,m-1,d+n));return x.getUTCFullYear()+'-'+p2(x.getUTCMonth()+1)+'-'+p2(x.getUTCDate())};
const wday=k=>{const [y,m,d]=k.split('-').map(Number);return new Date(Date.UTC(y,m-1,d)).getUTCDay()};
const validKey=k=>{if(!/^\d{4}-\d{2}-\d{2}$/.test(k))return false;const [y,m,d]=k.split('-').map(Number),x=new Date(Date.UTC(y,m-1,d));return x.getUTCMonth()===m-1&&x.getUTCDate()===d};
const hasData=d=>!!(d&&((d.events&&d.events.length)||(d.tasks&&d.tasks.length)||d.note||d.earned!=null||d.xbreak||d.place||d.extra));
const newDay=()=>({events:[],tasks:[],earned:null,note:'',log:[],xbreak:0,place:'',extra:'',orig:''});
const dlog=(d,x)=>{(d.log=d.log||[]).push({at:Date.now(),x})};

/* ---------- Схема команд (единый контракт для локального разбора и внешнего ИИ) ---------- */
const SCHEMA={
 start_shift:{date:'date?',time:'time?'},
 end_shift:{date:'date?',time:'time?'},
 break_start:{time:'time?'},
 break_end:{time:'time?'},
 add_record:{date:'date',start:'time?',end:'time?',breaks:'breaks?',earned:'num?',currency:'cur?',description:'str?',extra:'str?',place:'str?',orig:'str?',onConflict:'conf?'},
 add_break:{date:'date?',start:'time?',end:'time?',minutes:'num?'},
 set_field:{date:'date?',field:'field',value:'any?',mode:'mode?'},
 delete_breaks:{date:'date?'},
 delete_day:{date:'date'},
 move_day:{from:'date',to:'date',mode:'move?'},
 query_summary:{from:'date',to:'date',label:'str?'},
 undo:{}
};
const oneOf=(arr,what)=>v=>{if(!arr.includes(v))throw E(`Недопустимое значение «${v}» (${what})`);return v};
const TYPES={
 date:v=>{if(typeof v!=='string'||!validKey(v))throw E('Некорректная дата «'+v+'»');return v},
 time:v=>{const m=/^(\d{1,2}):(\d{2})$/.exec(String(v).trim());if(!m||+m[1]>23||+m[2]>59)throw E('Некорректное время «'+v+'»');return p2(+m[1])+':'+m[2]},
 num:v=>{const n=typeof v==='string'?Number(v.replace(',','.')):v;if(typeof n!=='number'||!isFinite(n)||n<0||n>1e6)throw E('Некорректное число «'+v+'»');return n},
 str:v=>{if(typeof v!=='string')throw E('Ожидался текст');return v.slice(0,3000)},
 cur:v=>{if(!['PLN','ZŁ','ZL'].includes(String(v).toUpperCase()))throw E('Валюта «'+v+'» не поддерживается: приложение ведёт учёт в PLN');return 'PLN'},
 conf:oneOf(['merge','replace','skip'],'конфликт'),move:oneOf(['merge','replace'],'перенос'),
 field:oneOf(['earned','start','end','description','place','extra'],'поле'),mode:oneOf(['replace','append'],'режим'),
 breaks:v=>{if(!Array.isArray(v)||v.length>20)throw E('Некорректный список перерывов');return v.map(b=>{if(!b||typeof b!=='object')throw E('Некорректный перерыв');return b.minutes!=null?{minutes:TYPES.num(b.minutes)}:{start:TYPES.time(b.start),end:TYPES.time(b.end)}})},
 any:v=>v};
function normCmd(c){
 if(!c||typeof c!=='object'||!Object.prototype.hasOwnProperty.call(SCHEMA,c.type))throw E('Неизвестная команда: '+(c&&c.type));
 const o={type:c.type};
 for(const [k,t] of Object.entries(SCHEMA[c.type])){const opt=t.endsWith('?'),ty=t.replace('?','');let v=c[k];
  if(v==null||v===''){if(!opt)throw E(`В команде «${c.type}» не указано поле «${k}»`);continue}o[k]=TYPES[ty](v)}
 if(c.type==='set_field'){const v=c.value,f=o.field;
  if(f==='earned')o.value=v===null?null:TYPES.num(v);
  else if(f==='start'||f==='end')o.value=TYPES.time(v);
  else{if(typeof v!=='string'||!v.trim())throw E('Пустое значение поля');o.value=v.trim().slice(0,3000)}}
 return o}

/* ---------- Вспомогательные операции над днём ---------- */
function seqOk(ev){let st='idle',pv='work';for(const e of [...ev].sort((a,b)=>a.t-b.t)){if(e.type==='bend'){if(st!=='brk')return false;st=pv}else{const n=(NEXT[e.type]||{})[st];if(!n)return false;if(e.type==='bstart')pv=st;st=n}}return true}
const FN={earned:'заработок',start:'время начала',end:'время окончания',description:'описание',place:'адрес / этаж',extra:'примечания'};
function daySum(d){if(!hasData(d))return 'пусто';const c=calc(d),he=d.events.some(e=>e.type==='end');
 return[c.n?`${T(c.s)}–${he?T(c.en):'…'}`:'без времени',d.earned!=null?M(d.earned):'сумма не указана',d.xbreak?`перерыв ${d.xbreak} мин`:'',d.note?'«'+d.note.slice(0,70)+(d.note.length>70?'…':'')+'»':'',d.place||''].filter(Boolean).join(' · ')}
function shiftDay(d,from,to){const r=clone(d);r.events.forEach(e=>{e.t=stamp(to,T(e.t))});dlog(r,'Перенесено с '+Dt(from));return r}
function mergeDays(a,b,x){
 const r=clone(a),ev=[...a.events,...clone(b.events).map(e=>({...e,id:uid()}))].sort((p,q)=>p.t-q.t),out=[];let pend=null;
 for(const e of ev){
  if(e.type==='end'){if(pend)out.push(pend);pend=e;continue}
  if(pend){if(e.type==='start'){out.push({id:uid(),t:pend.t,type:'bstart',note:''},{id:uid(),t:e.t,type:'bend',note:''});x.warn.push(`Промежуток ${T(pend.t)}–${T(e.t)} между сменами записан как перерыв`);pend=null;continue}out.push(pend);pend=null}
  out.push(e)}
 if(pend)out.push(pend);
 if(!seqOk(out))throw E('Не удалось объединить: времена записей пересекаются');
 r.events=out;
 if(a.earned!=null||b.earned!=null){r.earned=(a.earned||0)+(b.earned||0);if((a.earned==null)!==(b.earned==null))x.warn.push('Заработок есть только у одной из записей: итог равен ему, у второй суммы нет')}
 r.tasks=[...(a.tasks||[]),...(b.tasks||[])];r.note=[a.note,b.note].filter(Boolean).join('\n');r.xbreak=(a.xbreak||0)+(b.xbreak||0);
 r.place=[...new Set([a.place,b.place].filter(Boolean))].join(' · ');r.extra=[a.extra,b.extra].filter(Boolean).join('; ');r.orig=[a.orig,b.orig].filter(Boolean).join('\n');
 dlog(r,'Данные объединены');return r}
function buildDay(c,k){
 const d=newDay();if(c.end&&!c.start)throw E('Указано время окончания без начала');
 const add=(type,hm)=>d.events.push({id:uid(),t:stamp(k,hm),type,note:''});
 if(c.start)add('start',c.start);
 (c.breaks||[]).forEach(b=>{if(b.minutes!=null)d.xbreak+=b.minutes;else{if(stamp(k,b.end)<=stamp(k,b.start))throw E('Конец перерыва раньше начала');add('bstart',b.start);add('bend',b.end)}});
 if(c.end){if(stamp(k,c.end)<=stamp(k,c.start))throw E(`Окончание ${c.end} не позже начала ${c.start} (смены через полночь не поддерживаются)`);add('end',c.end)}
 d.events.sort((a,b)=>a.t-b.t);
 if(!seqOk(d.events))throw E('Перерывы не укладываются в рабочее время');
 if(d.events.some(e=>e.t>Date.now()+6e4))throw E('Время ещё не наступило');
 if(c.earned!=null)d.earned=c.earned;d.note=c.description||'';d.extra=c.extra||'';d.place=c.place||'';d.orig=c.orig||'';
 dlog(d,'Создано через чат');return d}

/* ---------- Контекст плана ---------- */
function mkCtx(){const before=new Map(),cur=new Map();
 return{before,cur,trash:[],warn:[],say:[],info:[],errors:[],conflicts:[],tag:{},i:0,
  get(k){if(!cur.has(k)){const o=D.days[k]?clone(D.days[k]):null;before.set(k,o?JSON.stringify(o):null);cur.set(k,o)}return cur.get(k)},
  put(k,v){this.get(k);cur.set(k,v)},
  edit(k){const o=this.get(k);return o?clone(o):newDay()},
  toTrash(k,d,why){this.trash.push({id:uid(),k,snap:clone(d),at:Date.now(),why})},
  ask(key,text,options){this.conflicts.push({i:this.i,key,text,options})}}}

/* ---------- Обработчики команд ---------- */
const HX={};
const MSG_INVALID=(type,st,k)=>({start:`Смена за ${Dt(k)} уже ${st==='done'?'завершена':'начата'} (одна запись на дату)`,
 end:st==='idle'?`За ${Dt(k)} нет начатой смены`:st==='brk'?'Сначала закончите перерыв':'Смена уже завершена',
 bstart:st==='brk'?'Перерыв уже идёт':'Перерыв можно начать только во время смены',bend:'Сейчас нет начатого перерыва'}[type]||'Действие невозможно');
function realtime(x,c,type,say){
 const k=c.date||tk();if(k>tk())throw E('Дата в будущем');
 const d=x.edit(k),cc=calc(d),t=c.time?stamp(k,c.time):Date.now();
 if(t>Date.now()+6e4)throw E(`Время ${c.time} ещё не наступило`);
 const ev=[...d.events].sort((a,b)=>a.t-b.t),last=ev[ev.length-1];
 if(last&&t<last.t)throw E(`Время ${T(t)} раньше последнего события (${T(last.t)})`);
 if(!valid(type,cc.st))throw E(MSG_INVALID(type,cc.st,k));
 d.events.push({id:uid(),t,type,note:''});dlog(d,'Чат: '+LBL[type]+' в '+T(t));x.put(k,d);x.say.push(say(d,t,last,k))}
HX.start_shift=(x,c)=>realtime(x,c,'start',(d,t,l,k)=>`Смена начата в ${T(t)} (${Dt(k)}).`);
HX.end_shift=(x,c)=>realtime(x,c,'end',d=>{const q=calc(d);return `Смена закончена в ${T(q.en)}. Всего ${H(q.shift)}, чистая работа ${H(q.w)}, перерывы ${H(q.br)}.`});
HX.break_start=(x,c)=>realtime(x,c,'bstart',(d,t)=>`Перерыв начат в ${T(t)}.`);
HX.break_end=(x,c)=>realtime(x,c,'bend',(d,t,l)=>`Перерыв закончен в ${T(t)}. Длительность: ${H(t-l.t)}.`);

HX.add_record=(x,c)=>{
 const k=c.date;if(k>tk())throw E(`Дата ${Dt(k)} в будущем: записи за будущие дни не создаются`);
 if(c.start==null&&c.end==null&&c.earned==null&&!c.description&&!(c.breaks||[]).length)throw E(`За ${Dt(k)} не указано ни времени, ни суммы, ни описания`);
 const nd=buildDay(c,k),cur=x.get(k);
 if(hasData(cur)){
  if(!c.onConflict){x.ask('onConflict',`За ${Dt(k)} уже есть запись: ${daySum(cur)}`,[['merge','Объединить'],['replace','Заменить (старая — в корзину)'],['skip','Пропустить']]);return}
  if(c.onConflict==='skip'){x.info.push(`${Dt(k)}: пропущено, запись оставлена как есть`);return}
  if(c.onConflict==='replace'){x.toTrash(k,cur,'заменено записью из чата');x.put(k,nd)}else x.put(k,mergeDays(cur,nd,x))}
 else x.put(k,nd)};
HX.add_break=(x,c)=>{
 const k=c.date||tk(),cur=x.get(k);if(!hasData(cur))throw E(`За ${Dt(k)} записи нет`);const d=clone(cur);
 if(c.start&&c.end){const a=stamp(k,c.start),b=stamp(k,c.end);if(b<=a)throw E('Конец перерыва раньше начала');
  d.events.push({id:uid(),t:a,type:'bstart',note:''},{id:uid(),t:b,type:'bend',note:''});d.events.sort((p,q)=>p.t-q.t);
  if(!seqOk(d.events))throw E(`Перерыв ${c.start}–${c.end} не укладывается в смену или пересекается с другим перерывом`)}
 else if(c.minutes!=null&&!c.start&&!c.end)d.xbreak=(d.xbreak||0)+c.minutes;
 else throw E('Укажите начало и конец перерыва либо его длительность');
 dlog(d,'Чат: добавлен перерыв');x.put(k,d)};
HX.set_field=(x,c)=>{
 const k=c.date||tk(),cur=x.get(k);if(!hasData(cur))throw E(`За ${Dt(k)} записи нет`);
 const d=clone(cur),f=c.field,v=c.value,ev=d.events.sort((a,b)=>a.t-b.t);
 if(f==='earned')d.earned=v;
 else if(f==='description')d.note=c.mode==='append'&&d.note?d.note+'\n'+v:v;
 else if(f==='place'||f==='extra')d[f]=c.mode==='append'&&d[f]?d[f]+'; '+v:v;
 else{const t=stamp(k,v);if(t>Date.now()+6e4)throw E(`Время ${v} ещё не наступило`);
  if(f==='start'){const i=ev.findIndex(e=>e.type==='start');if(i<0)throw E(`У записи за ${Dt(k)} нет времени начала`);if(ev[i+1]&&t>ev[i+1].t)throw E(`Начало ${v} позже следующего события (${T(ev[i+1].t)})`);ev[i].t=t}
  else{const i=ev.findIndex(e=>e.type==='end');
   if(i>=0){if(ev[i-1]&&t<ev[i-1].t)throw E(`Окончание ${v} раньше предыдущего события (${T(ev[i-1].t)})`);ev[i].t=t}
   else{ev.push({id:uid(),t,type:'end',note:''});ev.sort((a,b)=>a.t-b.t);if(!seqOk(ev))throw E('Нельзя добавить окончание: смена не начата, идёт перерыв или время раньше последнего события')}}}
 dlog(d,'Чат: изменено поле «'+FN[f]+'»');x.put(k,d);x.say.push(`Изменено только поле «${FN[f]}» за ${Dt(k)}`)};
HX.delete_breaks=(x,c)=>{
 const k=c.date||tk(),cur=x.get(k);if(!hasData(cur))throw E(`За ${Dt(k)} записи нет`);const d=clone(cur);
 if(!d.events.some(e=>e.type==='bstart'||e.type==='bend')&&!d.xbreak)throw E(`У записи за ${Dt(k)} нет перерывов`);
 d.events=d.events.filter(e=>e.type!=='bstart'&&e.type!=='bend');d.xbreak=0;dlog(d,'Чат: перерывы удалены');x.put(k,d)};
HX.delete_day=(x,c)=>{const k=c.date,cur=x.get(k);if(!hasData(cur))throw E(`За ${Dt(k)} записей нет`);
 if(k===tk()&&['work','travel','brk'].includes(calc(cur).st))throw E('Смена за сегодня ещё идёт: сначала завершите её');
 x.toTrash(k,cur,'удалено через чат');x.put(k,null)};
HX.move_day=(x,c)=>{
 const {from,to}=c;if(from===to)throw E('Даты совпадают');if(to>tk())throw E(`Дата ${Dt(to)} в будущем`);
 const src=x.get(from),dst=x.get(to);if(!hasData(src))throw E(`За ${Dt(from)} записей нет`);
 if(from===tk()&&['work','travel','brk'].includes(calc(src).st))throw E('Смена за сегодня ещё идёт: сначала завершите её');
 if(hasData(dst)&&!c.mode){x.ask('mode',`За ${Dt(to)} уже есть запись: ${daySum(dst)}`,[['replace','Заменить (старая — в корзину)'],['merge','Объединить с переносимой']]);return}
 const moved=shiftDay(src,from,to);
 if(hasData(dst)){if(c.mode==='replace'){x.toTrash(to,dst,`заменено переносом с ${Dt(from)}`);x.put(to,moved)}else x.put(to,mergeDays(dst,moved,x))}
 else x.put(to,moved);
 x.put(from,null);x.tag[from]=`перенесено на ${Dt(to)}`};
function summarize(A,B){const ks=Object.keys(D.days).filter(k=>k>=A&&k<=B&&hasData(D.days[k])).sort();let earn=0,sh=0,w=0,tr=0,br=0;
 ks.forEach(k=>{const c=calc(D.days[k]);earn+=c.earned;sh+=c.shift;w+=c.w;tr+=c.tr;br+=c.br});return{n:ks.length,earn,sh,w,tr,br,rate:sh?earn/(sh/36e5):0}}
HX.query_summary=(x,c)=>{if(c.to<c.from)throw E('Конец периода раньше начала');const s=summarize(c.from,c.to);
 x.info.push(s.n?`${c.label||Dt(c.from)+' – '+Dt(c.to)}: рабочих дней ${s.n}, заработок ${M(s.earn)}, в смене ${H(s.sh)}, чистая работа ${H(s.w)}, в пути ${H(s.tr)}, отдых ${H(s.br)}, средняя ставка ${M(s.rate)}/ч.`:`${c.label||Dt(c.from)+' – '+Dt(c.to)}: записей нет.`)};
HX.undo=()=>{};

/* ---------- План: расчёт результата на копиях, без записи в данные ---------- */
const RT=['start_shift','end_shift','break_start','break_end'];
async function planCmds(cmds,onProgress){
 const x=mkCtx();
 for(let i=0;i<cmds.length;i++){x.i=i;try{HX[cmds[i].type](x,cmds[i])}catch(e){if(!e.user)throw e;x.errors.push({i,msg:e.message})}
  if(i%25===24){onProgress&&onProgress(i+1,cmds.length);await tick()}}
 const changes=[...x.cur].filter(([k,v])=>JSON.stringify(v)!==x.before.get(k)).map(([k,v])=>{
  const was=x.before.get(k)?JSON.parse(x.before.get(k)):null;
  return{k,kind:!hasData(was)?'new':!hasData(v)?'del':'edit',was:daySum(was),now:x.tag[k]||(hasData(v)?daySum(v):'удалено')}}).sort((a,b)=>a.k<b.k?-1:1);
 const p={cmds,x,changes,errors:x.errors,conflicts:x.conflicts,warn:x.warn,say:x.say,info:x.info,done:false};
 p.destructive=changes.some(c=>c.kind==='del')||x.trash.length>0||cmds.some(c=>c.mode==='merge'||c.onConflict==='merge');
 p.realtime=cmds.length>0&&cmds.every(c=>RT.includes(c.type));p.readonly=cmds.every(c=>c.type==='query_summary');return p}
function needsConfirm(p){
 if(p.readonly||(!p.changes.length&&!p.conflicts.length))return false;
 if(p.conflicts.length||p.errors.length||p.destructive||p.cmds.length>1||p.warn.length)return true;
 return !p.realtime&&D.set.confirm!==false}

/* ---------- Выполнение, журнал, отмена, корзина ---------- */
const ser=k=>D.days[k]?JSON.stringify(D.days[k]):null;
function execPlan(p){
 if(p.done)throw E('Это действие уже выполнено');
 if(p.conflicts.length)throw E('Сначала выберите, что делать с совпадающими датами');
 const x=p.x;p.done=true;
 for(const c of p.changes){if(ser(c.k)!==x.before.get(c.k)){p.done=false;throw E(`Данные за ${Dt(c.k)} изменились после предпросмотра. Повторите запрос`)}}
 const id=uid(),before={},after={};
 p.changes.forEach(c=>{const v=x.cur.get(c.k);before[c.k]=x.before.get(c.k);after[c.k]=v?JSON.stringify(v):null;if(v)D.days[c.k]=v;else delete D.days[c.k]});
 D.trash=[...x.trash,...D.trash];
 const n=k=>p.changes.filter(c=>c.kind===k).length,lab=p.say[0]||[n('new')&&`добавлено ${n('new')}`,n('edit')&&`изменено ${n('edit')}`,n('del')&&`удалено/перенесено ${n('del')}`].filter(Boolean).join(', ')||'без изменений';
 const label=lab.charAt(0).toUpperCase()+lab.slice(1);
 D.undo.push({id,at:Date.now(),label,before,after,trashIds:x.trash.map(t=>t.id)});if(D.undo.length>20)D.undo.shift();
 D.actions.unshift({id,at:Date.now(),label,dates:p.changes.map(c=>c.k).slice(0,50),undone:false});if(D.actions.length>200)D.actions.length=200;
 save();return{id,label,lines:p.say.length?p.say:p.changes.map(c=>`${Dt(c.k)}: ${c.now}`),info:p.info}}
function undoLast(){
 const u=D.undo[D.undo.length-1];if(!u)throw E('Отменять нечего');
 for(const k of Object.keys(u.after))if(ser(k)!==u.after[k])throw E(`Нельзя отменить: запись за ${Dt(k)} изменена после этого действия`);
 for(const [k,b] of Object.entries(u.before)){if(b)D.days[k]=JSON.parse(b);else delete D.days[k]}
 D.trash=D.trash.filter(t=>!u.trashIds.includes(t.id));D.undo.pop();
 const a=D.actions.find(a=>a.id===u.id);if(a)a.undone=true;save();return u.label}
function restoreTrash(id){
 const t=D.trash.find(t=>t.id===id);if(!t)throw E('Запись не найдена в корзине');
 if(hasData(D.days[t.k]))throw E(`За ${Dt(t.k)} уже есть запись: сначала перенесите или удалите её`);
 D.days[t.k]=clone(t.snap);dlog(D.days[t.k],'Восстановлено из корзины');D.trash=D.trash.filter(x=>x.id!==id);
 D.actions.unshift({id:uid(),at:Date.now(),label:`Восстановлено из корзины: ${Dt(t.k)}`,dates:[t.k],undone:false});save()}
function appContext(){
 const t=tk(),c=calc(D.days[t]),days=Object.keys(D.days).filter(k=>hasData(D.days[k])).sort().slice(-31).map(k=>{const d=D.days[k],q=calc(d);
  return{date:k,start:q.n?T(q.s):null,end:d.events.some(e=>e.type==='end')?T(q.en):null,earned:d.earned,note:(d.note||'').slice(0,120),place:d.place||undefined}});
 return{app:'WorkLog',tz:TZ,now:T(Date.now()),today:t,selected:(typeof view!=='undefined'&&view==='day')?sel:null,currency:'PLN',hourlyRate:D.set.rate,activeShift:{date:t,status:c.st,start:c.n?T(c.s):null},recentDays:days}}
const Actions={normCmd,planCmds,needsConfirm,execPlan,undoLast,restoreTrash,appContext,summarize,hasData,daySum};
