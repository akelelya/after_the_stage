const $ = s => document.querySelector(s);
const stateKey = "ats_v2_state", chatsKey = "ats_v2_chats", historyKey = "ats_v2_history";
let state, characters = [], rooms = [], chats = {}, history = [], currentRoom = "main", busy = false;
let autonomyTimer = null, autonomyBusy = false;
let lastAutonomyId = Number(localStorage.getItem("ats_v2_autonomy_id") || 0);

async function init() {
  const savedState = localStorage.getItem(stateKey), savedChats = localStorage.getItem(chatsKey), savedHistory = localStorage.getItem(historyKey);
  const base = await fetch("/api/bootstrap").then(r => r.json());
  state = savedState ? JSON.parse(savedState) : base.state;
  // Миграция сохранений, созданных до появления этапов сюжета.
  if (!state.storyPhase) {
    state.storyPhase = base.state.storyPhase || "daily_life";
    state.storyPhaseLabel = base.state.storyPhaseLabel || "Обычная университетская жизнь";
    state.phaseHistory = base.state.phaseHistory || [];
  }
  // Обновляем только нетронутые стартовые данные старой версии, сохраняя прохождение.
  const oldIntro = "Университет жил в привычном предсессионном ритме. В холле главного корпуса уже собирали стойки для афиш, кто-то спорил о расписании репетиций, а волонтёры таскали коробки с декорациями. До большого университетского мероприятия оставалось несколько дней.";
  if (!savedState || state.narrative === oldIntro) {
    state.narrative = base.state.narrative;
    state.scene = base.state.scene;
    state.mood = base.state.mood;
  }
  characters = base.characters; rooms = base.rooms;
  chats = savedChats ? JSON.parse(savedChats) : base.chats;
  const oldLukaChat = chats.luka?.some(m => m.text === "Ты сегодня уже поела?");
  if (!savedChats || oldLukaChat) chats.luka = base.chats.luka;
  const lukaRoom = base.rooms.find(r => r.id === "luka");
  const existingLukaRoom = rooms.find(r => r.id === "luka");
  if (lukaRoom && existingLukaRoom && (!savedChats || oldLukaChat)) existingLukaRoom.preview = lukaRoom.preview;
  history = savedHistory ? JSON.parse(savedHistory) : [];
  renderAll(); bind(); save();
}
function save(){localStorage.setItem(stateKey,JSON.stringify(state));localStorage.setItem(chatsKey,JSON.stringify(chats));localStorage.setItem(historyKey,JSON.stringify(history));$("#save-status").textContent="Сохранено локально";}
function bind(){
  document.querySelectorAll("[data-tab]").forEach(b=>b.addEventListener("click",()=>{showTab(b.dataset.tab);if(b.dataset.room)openRoom(b.dataset.room)}));
  $("#story-send").onclick=sendStory;$("#chat-send").onclick=sendChat;
  $("#story-log").addEventListener("click",e=>{const button=e.target.closest("[data-edit-story-index]");if(button)editStoryPost(Number(button.dataset.editStoryIndex));});
  $("#story-input").addEventListener("keydown",e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();sendStory()}});
  $("#chat-input").addEventListener("keydown",e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();sendChat()}});
  $("#reset-btn").onclick=()=>{if(confirm("Сбросить историю, чаты и локальные изменения?")){localStorage.removeItem(stateKey);localStorage.removeItem(chatsKey);localStorage.removeItem(historyKey);localStorage.removeItem("ats_v2_autonomy_id");location.reload()}};
  document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible")pollAutonomy();});
  startAutonomyPolling();
}
function showTab(id){document.querySelectorAll(".view").forEach(v=>v.classList.toggle("active",v.id===id));document.querySelectorAll(".nav-item").forEach(v=>v.classList.toggle("active",v.dataset.tab===id));}
function renderAll(){renderStory();renderRooms();renderCharacters();renderInvestigation();renderLuka();$("#memory-count").textContent=`${state.recentEvents.length} событий`;}
function renderStory(){
  $("#chapter-number").textContent=String(state.chapter).padStart(2,"0");$("#side-chapter").textContent=String(state.chapter).padStart(2,"0");
  $("#story-title").textContent=state.scene||"Текущая сцена";$("#scene-label").textContent=state.scene||"Университет";$("#side-scene").textContent=(state.scene||"").split("—")[0].trim();
  $("#story-text").textContent=state.narrative||"";$("#mood-label").textContent=(state.mood||"campus").toUpperCase();document.body.dataset.mood=state.mood||"campus";
  $("#story-log").innerHTML=history.map((entry,index)=>({entry,index})).filter(x=>x.entry.mode==="story").map(({entry,index})=>`<div class="log-entry"><small>${esc(entry.from||"Сцена")}</small><div>${esc(entry.text)}</div>${entry.from==="Хёна"?`<button type="button" class="story-edit-btn" data-edit-story-index="${index}">Редактировать</button>`:""}</div>`).join("");
  $("#clue-count").textContent=state.clues.length;
}
function renderLuka(){const n=Math.max(0,Math.min(10,state.luka?.intensity??3));$("#luka-meter").style.width=(n*10)+"%";$("#luka-level").textContent=n+" / 10";}
function renderRooms(){
  $("#room-list").innerHTML=rooms.map(r=>`<button class="room-item ${r.id===currentRoom?"active":""}" data-room-id="${r.id}"><span class="avatar">${r.kind==="group"?"#":r.title[0]}</span><span class="room-info"><b>${esc(r.title)}</b><small>${esc(r.preview)}</small></span>${r.unread?`<span class="unread">${r.unread}</span>`:""}</button>`).join("");
  document.querySelectorAll("[data-room-id]").forEach(b=>b.onclick=()=>openRoom(b.dataset.roomId));
  renderMessages();
}
function openRoom(id){currentRoom=id;const r=rooms.find(x=>x.id===id);if(!r)return;r.unread=0;$("#chat-name").textContent=r.title;$("#chat-subtitle").textContent=r.kind==="group"?`групповой чат · ${r.members.length} участников`:"личная переписка";$("#chat-avatar").textContent=r.kind==="group"?"#":r.title[0];renderRooms();}
function renderMessages(){const list=chats[currentRoom]||[];$("#messages").innerHTML=list.map(m=>`<div class="message ${m.from==="Хёна"?"mine":""}">${m.from!=="Хёна"?`<div class="sender">${esc(m.from)}</div>`:""}<div class="bubble">${esc(m.text)}</div><div class="time">${esc(m.time||"")}</div></div>`).join("");$("#messages").scrollTop=$("#messages").scrollHeight;}
function renderCharacters(){$("#character-grid").innerHTML=characters.map(c=>`<article class="character-card"><div class="character-top"><span class="eyebrow">PROFILE / ${c.id.toUpperCase()}</span><span class="avatar">${c.name[0]}</span></div><h2>${esc(c.name)}</h2><div class="role">${esc(c.role)}</div><p>${esc(c.about)}</p><div class="status">${esc(c.status)}</div></article>`).join("");}
function renderInvestigation(){
  const records=(items,empty)=>items?.length?items.map(x=>typeof x==="string"?`<div class="record"><p>${esc(x)}</p></div>`:`<div class="record"><b>${esc(x.title||"Событие")}</b><p>${esc(x.detail||"")}</p><small>${esc(x.time||x.confidence||"")}</small></div>`).join(""):`<div class="empty-note">${empty}</div>`;
  $("#timeline-list").innerHTML=records(state.timeline,"Хронология пока пуста.");$("#clue-list").innerHTML=records(state.clues,"Пока нет обнаруженных улик.");$("#theory-list").innerHTML=records(state.theories,"Пока нет сформированных версий.");$("#question-list").innerHTML=records(state.questions,"Открытые вопросы появятся позже.");
  $("#timeline-count").textContent=`${state.timeline.length} событий`;$("#clue-count-2").textContent=state.clues.length;
}
function esc(s){return String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
function cloneData(value){return JSON.parse(JSON.stringify(value));}
function timeNow(){return new Date().toLocaleTimeString("ru-RU",{hour:"2-digit",minute:"2-digit"});}
function toast(s){const t=$("#toast");t.textContent=s;t.classList.add("show");setTimeout(()=>t.classList.remove("show"),2200);}
async function request(mode,message,room){
  const res=await fetch("/api/turn",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({mode,message,room,state,history:history.slice(-24)})});
  const data=await res.json();if(!res.ok)throw new Error(data.error||"Ошибка запроса");return data;
}

function startAutonomyPolling(){
  if(autonomyTimer)clearInterval(autonomyTimer);
  // Частый лёгкий опрос; сервер ограничивает вызовы модели одним разом в 75 секунд.
  autonomyTimer=setInterval(pollAutonomy,40000);
  setTimeout(pollAutonomy,12000);
}
async function pollAutonomy(){
  if(autonomyBusy||document.visibilityState!=="visible"||!state)return;
  autonomyBusy=true;
  try{
    const res=await fetch("/api/autonomy",{
      method:"POST",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify({visible:true,afterId:lastAutonomyId,state,history:history.slice(-24),chats,currentRoom})
    });
    if(!res.ok)return;
    const data=await res.json();
    let changed=false;
    for(const event of (data.events||[]).sort((a,b)=>a.id-b.id)){
      if(!event.id||event.id<=lastAutonomyId)continue;
      lastAutonomyId=event.id;
      localStorage.setItem("ats_v2_autonomy_id",String(lastAutonomyId));
      if(event.type==="chat_message"){
        const room=rooms.find(r=>r.id===event.room);
        if(!room||!event.text)continue;
        chats[event.room]=chats[event.room]||[];
        chats[event.room].push({from:event.from||"Персонаж",text:event.text,time:timeNow(),autonomous:true});
        room.preview=event.text;
        const roomIsVisible=currentRoom===event.room&&$("#messages")?.getClientRects().length>0;
        if(!roomIsVisible)room.unread=(room.unread||0)+1;
        else renderMessages();
        if(!roomIsVisible)toast(`Новое сообщение · ${event.from||room.title}`);
        changed=true;
      }else if(event.type==="scene_post"&&event.text){
        history.push({mode:"story",from:"Автономное событие",text:event.text,nearby:event.nearby_characters||[]});
        toast("Персонажи продолжают разговор рядом");
        changed=true;
      }
    }
    if(changed){renderAll();save();}
  }catch(error){
    console.warn("Autonomy polling failed:",error);
  }finally{
    autonomyBusy=false;
  }
}

async function editStoryPost(index){
  if(busy)return;
  const post=history[index];
  if(!post||post.mode!=="story"||post.from!=="Хёна")return;

  const edited=prompt("Изменить сообщение Хёны:",post.text||"");
  if(edited===null)return;
  const text=edited.trim();
  if(!text){toast("Сообщение не может быть пустым");return;}
  if(text===post.text)return;

  // Старые записи не содержат снимка состояния до хода.
  // Их текст можно исправить, но безопасно пересобрать сцену для них нельзя.
  if(!post.stateBefore){
    post.text=text;
    save();
    renderStory();
    toast("Текст изменён. Для старого поста сцена не перегенерирована: снимка состояния нет.");
    return;
  }

  const confirmed=confirm(
    "Перегенерировать сцену по изменённому сообщению?\n\n" +
    "Все последующие сюжетные посты будут удалены из истории, потому что они были созданы после исходной версии. Чаты останутся без изменений."
  );
  if(!confirmed)return;

  const previousState=cloneData(state);
  const previousHistory=cloneData(history);
  const stateBefore=cloneData(post.stateBefore);

  busy=true;
  const sendButton=$("#story-send");
  sendButton.disabled=true;
  const oldButtonText=sendButton.textContent;
  sendButton.textContent="Переписывает…";

  try{
    // Возвращаем состояние к моменту непосредственно перед исходным ходом.
    state=stateBefore;
    post.text=text;

    // Удаляем только сюжетные записи после редактируемого сообщения.
    // Переписки в чатах не трогаем.
    history=history.filter((entry,entryIndex)=>
      entry.mode!=="story" || entryIndex<=index
    );

    const data=await request("story",text);
    applyUpdate(data);
    state.narrative=data.text||state.narrative;
    history.push({mode:"story",from:"Сцена",text:data.text||""});
    renderAll();
    save();
    toast("Сцена перегенерирована по изменённому сообщению.");
  }catch(error){
    state=previousState;
    history=previousHistory;
    renderAll();
    save();
    toast("Не удалось перегенерировать сцену: "+error.message);
  }finally{
    busy=false;
    sendButton.disabled=false;
    sendButton.textContent=oldButtonText||"Продолжить ↗";
  }
}
async function sendStory(){
  const input=$("#story-input"),message=input.value.trim();if(!message||busy)return;busy=true;$("#story-send").disabled=true;$("#story-send").textContent="Пишет…";
  const stateBefore=cloneData(state);
  history.push({mode:"story",from:"Хёна",text:message,stateBefore});input.value="";
  try{const data=await request("story",message);applyUpdate(data);state.narrative=data.text||state.narrative;history.push({mode:"story",from:"Сцена",text:data.text||""});renderAll();save();}
  catch(e){toast(e.message);history.pop();input.value=message}
  finally{busy=false;$("#story-send").disabled=false;$("#story-send").textContent="Продолжить ↗";}
}
async function sendChat(){
  const input=$("#chat-input"),message=input.value.trim();if(!message||busy)return;busy=true;$("#chat-send").disabled=true;const room=currentRoom;
  chats[room]=chats[room]||[];chats[room].push({from:"Хёна",text:message,time:timeNow()});input.value="";renderMessages();history.push({mode:"chat",room,from:"Хёна",text:message});
  try{const data=await request("chat",message,room);applyUpdate(data);(data.chat_messages||[]).forEach(m=>{chats[room].push({from:m.from||"Персонаж",text:m.text||"",time:timeNow()});});if(!(data.chat_messages||[]).length&&data.text)chats[room].push({from:rooms.find(r=>r.id===room)?.title||"Персонаж",text:data.text,time:timeNow()});history.push({mode:"chat",room,from:"Персонажи",text:data.text||""});const r=rooms.find(x=>x.id===room);if(r)r.preview=chats[room].slice(-1)[0].text;renderAll();openRoom(room);save();}
  catch(e){toast(e.message);chats[room].pop();renderMessages();}
  finally{busy=false;$("#chat-send").disabled=false;}
}
function applyUpdate(d){
  // Сервер возвращает state_patch с актуальным этапом сюжета.
  // Сохраняем его в общем состоянии, чтобы этап не сбрасывался между запросами.
  if (d.state_patch && typeof d.state_patch === "object") {
    Object.assign(state, d.state_patch);
  } else if (d.state && typeof d.state === "object") {
    // Совместимость с ответами сервера, возвращающими полный state.
    if (d.state.storyPhase) state.storyPhase = d.state.storyPhase;
    if (d.state.storyPhaseLabel) state.storyPhaseLabel = d.state.storyPhaseLabel;
    if (Array.isArray(d.state.phaseHistory)) state.phaseHistory = d.state.phaseHistory;
  }
  if(d.chapter)state.chapter=d.chapter;if(d.scene)state.scene=d.scene;if(d.mood)state.mood=d.mood;
  (d.timeline_events||[]).forEach(x=>{if(!state.timeline.some(y=>y.title===x.title&&y.detail===x.detail))state.timeline.push(x)});
  (d.new_clues||[]).forEach(x=>{if(!state.clues.some(y=>y.title===x.title))state.clues.push(x)});
  (d.theories||[]).forEach(x=>{if(!state.theories.includes(x))state.theories.push(x)});
  (d.questions||[]).forEach(x=>{if(!state.questions.includes(x))state.questions.push(x)});
  Object.assign(state.relationships,d.relationship_updates||{});
  if(d.luka_update){state.luka.intensity=Math.max(0,Math.min(10,state.luka.intensity+(d.luka_update.intensity_delta||0)));if(d.luka_update.note)state.luka.notes.push(d.luka_update.note)}
  if(d.memory)state.recentEvents.push(d.memory);
  state.recentEvents=state.recentEvents.slice(-40);
}
init().catch(e=>{console.error(e);toast("Не удалось загрузить приложение")});