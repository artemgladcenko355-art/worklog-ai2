/* WorkLog — раздел «AI-чат» (интерфейс). Данные меняет только слой действий (commands.js),
   команды приходят от активного AI-провайдера (ai-provider.js). */
let chatBusy=false,chatPlan=null,chatProg='',chatDraft='',chatPanel=false,chatAll=false;
const cmsg=(r,t,extra)=>{D.chat.push({id:uid(),r,t,at:Date.now(),...extra});if(D.chat.length>100)D.chat.splice(0,D.chat.length-100);save()};
const lastUndoId=()=>D.undo.length?D.undo[D.undo.length-1].id:null;
const QUICK=[['Начал работу','send'],['Закончил работу','send'],['Сколько я заработал за прошлую неделю?','send'],['Вчера работали с 9 до 17, заработал 180 злотых','fill'],['Измени заработок за вчера на 250 злотых','fill'],['Перенеси все данные с 18 ноября на 17 ноября','fill']];

function chatPending(){
 if(!chatPlan)return'';const p=chatPlan.plan,lim=chatAll?1e9:12,ch=p.changes.slice(0,lim);
 const kc={new:'+',edit:'~',del:'−'};
 return`<div class="card pv"><b>Предпросмотр: данные ещё не изменены</b>
 ${p.conflicts.map((c,ci)=>`<div class="cf"><div>${esc(c.text)}</div><div class="r" style="flex-wrap:wrap;margin-top:6px">${c.options.map(o=>`<button class="btn s sm" data-c-res="${c.i}|${c.key}|${o[0]}">${esc(o[1])}</button>`).join('')}<button class="btn s sm" data-c-res="x|x|cancel">Отмена</button></div></div>`).join('')}
 ${ch.map(c=>`<div class="chg ${c.kind}"><b>${kc[c.kind]} ${Dt(c.k)}</b><div>${c.kind==='new'?'':`<span class="mu">было: ${esc(c.was)}</span><br>`}<span>${c.kind==='del'?'будет: ':'станет: '}${esc(c.now)}</span></div></div>`).join('')}
 ${p.changes.length>lim?`<button class="btn s sm" data-c-all style="margin:8px 0">Показать все (${p.changes.length})</button>`:''}
 ${p.x.trash.length?`<div class="mu" style="font-size:12px;margin-top:6px">В корзину (хранится 30 дней, можно восстановить): ${p.x.trash.map(t=>Dt(t.k)).join(', ')}</div>`:''}
 ${p.warn.map(w=>`<div class="wrn">⚠ ${esc(w)}</div>`).join('')}
 ${p.errors.map(e=>`<div class="wrn" style="color:var(--bad)">✕ Команда ${e.i+1} будет пропущена: ${esc(e.msg)}</div>`).join('')}
 <div class="r" style="margin-top:10px"><button class="btn" data-c-conf ${p.conflicts.length||!p.changes.length?'disabled':''}>${p.errors.length?`Сохранить без ошибочных (${p.changes.length})`:'Подтвердить'}</button><button class="btn s" data-c-cancel>Отмена</button></div></div>`}

function chatPanelHTML(){
 const pr=D.set.aiProvider||'local';
 return`<div class="card"><h2>AI-провайдер</h2>
 <select data-c-prov><option value="local" ${pr==='local'?'selected':''}>Демо-режим (локальный разбор, не ИИ)</option><option value="proxy" ${pr==='proxy'?'selected':''}>Внешний ИИ через ваш прокси</option></select>
 ${pr==='proxy'?`<label>HTTPS-адрес прокси (API-ключ хранится только на нём, не в приложении)</label><input data-c-url value="${esc(D.set.aiProxy||'')}" placeholder="https://ваш-прокси.example.workers.dev">`:''}
 <div class="mu" style="font-size:12px;margin-top:6px">Подключение внешнего ИИ описано в docs/AI-INTEGRATION.md. Без прокси работает только демо-режим.</div>
 <div class="row"><span>Подтверждать изменения</span><input type="checkbox" data-s="confirm" ${D.set.confirm!==false?'checked':''} style="width:22px;height:22px"></div>
 <div class="mu" style="font-size:12px">Удаления, переносы, замены и пакеты из нескольких записей подтверждаются всегда.</div></div>
 <div class="card"><h2>Журнал действий</h2>${D.actions.slice(0,15).map(a=>`<div class="row" style="font-size:13px;align-items:flex-start"><span>${esc(a.label)}${a.undone?' <i class="mu">(отменено)</i>':''}</span><span class="mu" style="white-space:nowrap">${Dt(dk(a.at))} ${T(a.at)}</span></div>`).join('')||'<div class="mu">Действий пока нет</div>'}</div>
 <div class="card"><h2>Корзина (30 дней)</h2>${D.trash.map(t=>`<div class="row" style="align-items:flex-start"><div><b>${Dt(t.k)}</b> <span class="mu" style="font-size:12px">${esc(t.why)}</span><div class="mu" style="font-size:12px">${esc(Actions.daySum(t.snap))}</div></div><button class="btn s sm" data-c-rest="${t.id}">Восстановить</button></div>`).join('')||'<div class="mu">Корзина пуста</div>'}</div>`}

V.chat=function(){
 const pv=AI.get(),demo=!pv.isReal;
 const msgs=D.chat.map(m=>`<div class="m ${m.r}">${esc(m.t).replace(/\n/g,'<br>')}${m.act&&m.act===lastUndoId()?` <button class="lnk" data-c-undo>Отменить</button>`:''}<small>${T(m.at)}</small></div>`).join('')
  ||`<div class="mu" style="text-align:center;padding:18px 8px">Пишите, что произошло на работе. Примеры ниже.</div>`;
 return`<div class="top"><h1>AI-чат</h1><div class="r"><button class="btn s sm" data-c-undo aria-label="Отменить последнее действие" ${D.undo.length?'':'disabled'}>↶ Отменить</button><button class="btn s sm" data-c-panel aria-label="Журнал и настройки">${chatPanel?'Чат':'Журнал'}</button></div></div>
 <div class="demo ${demo?'':'real'}">${demo?'Демо-режим: ИИ не подключён. Работает локальный разбор нескольких шаблонных фраз, произвольный текст не понимается.':'Внешний ИИ через прокси. Команды проверяются перед выполнением.'}</div>
 ${chatPanel?chatPanelHTML():`${msgs}${chatBusy?`<div class="m a typing">Обрабатываю запрос${chatProg?' · '+chatProg:''}<span>.</span><span>.</span><span>.</span></div>`:''}${chatPending()}
 <div class="comp"><div class="chips">${QUICK.map(q=>`<button class="btn s sm" data-c-chip="${esc(q[0])}" data-c-mode="${q[1]}" ${chatBusy?'disabled':''}>${esc(q[0].length>34?q[0].slice(0,32)+'…':q[0])}</button>`).join('')}<button class="btn s sm" data-c-clear ${D.chat.length?'':'disabled'}>Очистить историю</button></div>
 <div class="r"><textarea id="ci" rows="1" placeholder="Сообщение" enterkeyhint="send">${esc(chatDraft)}</textarea><button class="btn" data-c-send aria-label="Отправить" ${chatBusy?'disabled':''}>↑</button></div></div>`}`};

async function chatSend(txt){
 const text=String(txt!==undefined?txt:chatDraft).trim();if(chatBusy||!text)return;
 chatBusy=true;chatPlan=null;chatProg='';chatDraft='';chatAll=false;cmsg('u',text);render();
 try{
  const res=await AI.get().interpret({text,history:D.chat.filter(m=>m.r==='u'||m.r==='a').slice(-11,-1).map(m=>({role:m.r==='u'?'user':'assistant',content:m.t})),context:Actions.appContext(),schema:SCHEMA});
  if(res.clarify)cmsg('a',res.clarify);
  if(!res.commands||!res.commands.length){if(res.reply&&res.reply!==res.clarify)cmsg('a',res.reply);if(!res.clarify&&!res.reply)cmsg('a','Не нашёл действий в сообщении.')}
  else{
   if(res.reply)cmsg('a',res.reply);
   const cmds=[],bad=[];res.commands.forEach((c,i)=>{try{cmds.push(Actions.normCmd(c))}catch(e){if(!e.user)throw e;bad.push(`Команда ${i+1}: ${e.message}`)}});
   if(bad.length)cmsg('err','Команды отклонены проверкой, данные не изменены:\n'+bad.slice(0,8).join('\n')+(bad.length>8?`\n…и ещё ${bad.length-8}`:''));
   else if(cmds.some(c=>c.type==='undo')){if(cmds.length>1)cmsg('err','«Отмена» не сочетается с другими действиями.');else{const l=Actions.undoLast();cmsg('a','Отменено: '+l)}}
   else await chatReplan(cmds)}
 }catch(e){cmsg('err',e.user?e.message:'Ошибка: '+e.message)}
 finally{chatBusy=false;chatProg='';save();render()}}

async function chatReplan(cmds){
 const plan=await Actions.planCmds(cmds,(n,t)=>{chatProg=`${n} из ${t}`;render()});
 const only=plan.errors.length&&!plan.changes.length&&!plan.conflicts.length&&!plan.info.length;
 if(only){cmsg('err',plan.errors.map(e=>e.msg).join('\n')+'\nДанные не изменены.');chatPlan=null;return}
 if(plan.readonly||(!plan.changes.length&&!plan.conflicts.length)){cmsg('a',plan.info.join('\n')||'Изменений нет.');chatPlan=null;return}
 if(!Actions.needsConfirm(plan)){const r=Actions.execPlan(plan);cmsg('a',r.lines.join('\n'),{act:r.id});chatPlan=null;return}
 if(plan.info.length)cmsg('a',plan.info.join('\n'));
 chatPlan={plan,cmds}}

function chatConfirm(){
 const cp=chatPlan;if(!cp||cp.plan.done||chatBusy)return;
 try{const r=Actions.execPlan(cp.plan);chatPlan=null;const n=r.lines.length,head=r.lines.slice(0,10).join('\n')+(n>10?`\n…и ещё ${n-10}`:'');
  cmsg('a','Готово.\n'+head,{act:r.id})}
 catch(e){cp.plan.done=false;cmsg('err',e.user?e.message:'Ошибка: '+e.message);if(e.user&&/изменились/.test(e.message))chatPlan=null}
 render()}
async function chatResolve(i,key,val){
 const cp=chatPlan;if(!cp||chatBusy)return;
 if(val==='cancel'){chatPlan=null;cmsg('s','Отменено, данные не изменены.');render();return}
 const cmds=cp.cmds.map(c=>({...c}));cmds[+i][key]=val;chatBusy=true;render();
 try{await chatReplan(cmds)}catch(e){cmsg('err',e.user?e.message:'Ошибка: '+e.message)}finally{chatBusy=false;chatProg='';render()}}

document.addEventListener('click',e=>{
 const b=e.target.closest('[data-c-send],[data-c-chip],[data-c-undo],[data-c-panel],[data-c-clear],[data-c-conf],[data-c-cancel],[data-c-res],[data-c-all],[data-c-rest]');if(!b)return;const s=b.dataset;
 if(s.cSend!==undefined)chatSend();
 else if(s.cChip!==undefined){if(s.cMode==='send')chatSend(s.cChip);else{chatDraft=s.cChip;render();const t=$('ci');if(t)t.focus()}}
 else if(s.cUndo!==undefined){try{const l=Actions.undoLast();cmsg('a','Отменено: '+l)}catch(x){cmsg('err',x.user?x.message:x.message)}chatPlan=null;render()}
 else if(s.cPanel!==undefined){chatPanel=!chatPanel;render()}
 else if(s.cClear!==undefined)dialog('<h2>Очистить историю чата?</h2><div class="mu" style="font-size:13px">Данные смен, журнал действий и корзина не затрагиваются.</div>',()=>{D.chat=[];chatPlan=null;save();render()});
 else if(s.cConf!==undefined)chatConfirm();
 else if(s.cCancel!==undefined){chatPlan=null;cmsg('s','Отменено, данные не изменены.');render()}
 else if(s.cRes!==undefined){const [i,k,v]=s.cRes.split('|');chatResolve(i,k,v)}
 else if(s.cAll!==undefined){chatAll=true;render()}
 else if(s.cRest){try{Actions.restoreTrash(s.cRest);toast('Запись восстановлена')}catch(x){toast(x.message)}render()}});
document.addEventListener('input',e=>{if(e.target.id==='ci'){chatDraft=e.target.value;e.target.style.height='auto';e.target.style.height=Math.min(120,e.target.scrollHeight)+'px'}});
document.addEventListener('keydown',e=>{if(e.target.id==='ci'&&e.key==='Enter'&&!e.shiftKey){e.preventDefault();chatSend()}});
document.addEventListener('change',e=>{const t=e.target;
 if(t.dataset.cProv!==undefined){D.set.aiProvider=t.value;save();render()}
 else if(t.dataset.cUrl!==undefined){D.set.aiProxy=t.value.trim();save();toast('Адрес сохранён')}});

/* подключение раздела к навигации */
ICO.chat='<path d="M4 5h16v11H9l-5 4z"/>';
if(!TABS.some(t=>t[0]==='chat'))TABS.splice(2,0,['chat','AI-чат']);
const _baseRender=render;
render=function(){_baseRender();const a=$('app');if(a&&a.classList){if(view==='chat')a.classList.add('cv');else a.classList.remove('cv')}if(view==='chat'&&!chatPanel)scrollTo(0,document.body.scrollHeight)};
render();
