
const $ = s => document.querySelector(s);
const stateKey = "ats_v2_state", chatsKey = "ats_v2_chats", historyKey = "ats_v2_history";
let state, characters = [], rooms = [], chats = {}, history = [], currentRoom = "main", busy = false;

async function init() {
  const savedState = localStorage.getItem(stateKey), savedChats = localStorage.getItem(chatsKey), savedHistory = localStorage.getItem(historyKey);
  const base = await fetch("/api/bootstrap").then(r => r.json());
  state = savedState ? JSON.parse(savedState) : base.state;

  if (!state.storyPhase) {
    state.storyPhase = base.state.storyPhase || "daily_life";
    state.storyPhaseLabel = base.state.storyPhaseLabel || "Обычная университетская жизнь";
    state.phaseHistory = base.state.phaseHistory || [];
  }

  const oldIntro = "Университет жил в привычном предсессионном ритме. В холле главного корпуса уже собирали стойки для афиш, кто-то спорил о расписании репетиций, а волонтёры таскали коробки с декорациями. До большого университетского мероприятия оставалось несколько дней.";

  if (!savedState || state.narrative === oldIntro) {
    state.narrative = base.state.narrative;
    state.scene = base.state.scene;
    state.mood = base.state.mood;
  }

  characters = base.characters;
  rooms = base.rooms;
  chats = savedChats ? JSON.parse(savedChats) : base.chats;

  const oldLukaChat = chats.luka?.some(m => m.text === "Ты сегодня уже поела?");

  if (!savedChats || oldLukaChat) chats.luka = base.chats.luka;

  const lukaRoom = base.rooms.find(r => r.id === "luka");
  const existingLukaRoom = rooms.find(r => r.id === "luka");

  if (lukaRoom && existingLukaRoom && (!savedChats || oldLukaChat)) {
    existingLukaRoom.preview = lukaRoom.preview;
  }

  history = savedHistory ? JSON.parse(savedHistory) : [];

  installHistoryStyles();
  renderAll();
  bind();
  save();
}

function save() {
  localStorage.setItem(stateKey, JSON.stringify(state));
  localStorage.setItem(chatsKey, JSON.stringify(chats));
  localStorage.setItem(historyKey, JSON.stringify(history));
  $("#save-status").textContent = "Сохранено локально";
}

function bind() {
  document.querySelectorAll("[data-tab]").forEach(b =>
    b.addEventListener("click", () => {
      showTab(b.dataset.tab);
      if (b.dataset.room) openRoom(b.dataset.room);
    })
  );

  $("#story-send").onclick = sendStory;
  $("#chat-send").onclick = sendChat;

  $("#story-input").addEventListener("keydown", e => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendStory();
    }
  });

  $("#chat-input").addEventListener("keydown", e => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendChat();
    }
  });

  $("#reset-btn").onclick = () => {
    if (confirm("Сбросить историю, чаты и локальные изменения?")) {
      localStorage.removeItem(stateKey);
      localStorage.removeItem(chatsKey);
      localStorage.removeItem(historyKey);
      location.reload();
    }
  };
}

function showTab(id) {
  document.querySelectorAll(".view").forEach(v =>
    v.classList.toggle("active", v.id === id)
  );

  document.querySelectorAll(".nav-item").forEach(v =>
    v.classList.toggle("active", v.dataset.tab === id)
  );
}

function renderAll() {
  renderStory();
  renderRooms();
  renderCharacters();
  renderInvestigation();
  renderLuka();
  $("#memory-count").textContent = `${state.recentEvents.length} событий`;
}

function renderStory() {
  $("#chapter-number").textContent = String(state.chapter).padStart(2, "0");
  $("#side-chapter").textContent = String(state.chapter).padStart(2, "0");

  $("#story-title").textContent = state.scene || "Текущая сцена";
  $("#scene-label").textContent = state.scene || "Университет";
  $("#side-scene").textContent = (state.scene || "").split("—")[0].trim();

  $("#story-text").textContent = state.narrative || "";
  $("#mood-label").textContent = (state.mood || "campus").toUpperCase();
  document.body.dataset.mood = state.mood || "campus";

  const storyPosts = history
    .map((post, index) => ({ post, index }))
    .filter(item => item.post.mode === "story");

  $("#story-log").innerHTML = storyPosts.length
    ? `<div class="archive-heading">
         <span class="eyebrow">ПОЛНАЯ ИСТОРИЯ · ${storyPosts.length} ПОСТОВ</span>
       </div>` +
      storyPosts.map(({ post, index }) => `
        <article class="archive-entry">
          <div class="archive-entry-head">
            <span class="archive-author">
              ${post.from === "Хёна" ? "ТВОЙ ПОСТ · ХЁНА" : "ПРОДОЛЖЕНИЕ СЦЕНЫ"}
            </span>

            ${post.from === "Хёна"
              ? `<button class="edit-post-btn" data-edit-story="${index}">Редактировать</button>`
              : ""}
          </div>

          <div class="log-entry">${esc(post.text)}</div>
        </article>
      `).join("")
    : '<div class="archive-heading"><span class="eyebrow">ИСТОРИЯ ПОКА ПУСТА</span></div>';

  document.querySelectorAll("[data-edit-story]").forEach(button => {
    button.addEventListener("click", () =>
      editStoryPost(Number(button.dataset.editStory))
    );
  });

  $("#clue-count").textContent = state.clues.length;
}

function renderLuka() {
  const n = Math.max(0, Math.min(10, state.luka?.intensity ?? 3));
  $("#luka-meter").style.width = (n * 10) + "%";
  $("#luka-level").textContent = n + " / 10";
}

function renderRooms() {
  $("#room-list").innerHTML = rooms.map(r => `
    <button class="room-item ${r.id === currentRoom ? "active" : ""}" data-room-id="${r.id}">
      <span class="avatar">${r.kind === "group" ? "#" : r.title[0]}</span>

      <span class="room-info">
        <b>${esc(r.title)}</b>
        <small>${esc(r.preview)}</small>
      </span>

      ${r.unread ? `<span class="unread">${r.unread}</span>` : ""}
    </button>
  `).join("");

  document.querySelectorAll("[data-room-id]").forEach(b =>
    b.onclick = () => openRoom(b.dataset.roomId)
  );

  renderMessages();
}

function openRoom(id) {
  currentRoom = id;

  const r = rooms.find(x => x.id === id);
  if (!r) return;

  r.unread = 0;

  $("#chat-name").textContent = r.title;
  $("#chat-subtitle").textContent = r.kind === "group"
    ? `групповой чат · ${r.members.length} участников`
    : "личная переписка";

  $("#chat-avatar").textContent = r.kind === "group" ? "#" : r.title[0];

  renderRooms();
}

function renderMessages() {
  const list = chats[currentRoom] || [];

  $("#messages").innerHTML = list.map((m, index) => `
    <div class="message ${m.from === "Хёна" ? "mine" : ""}">
      ${m.from !== "Хёна"
        ? `<div class="sender">${esc(m.from)}</div>`
        : ""}

      <div class="bubble">${esc(m.text)}</div>

      <div class="message-footer">
        <div class="time">${esc(m.time || "")}</div>

        ${m.from === "Хёна"
          ? `<button class="edit-post-btn" data-edit-chat="${index}">Изменить</button>`
          : ""}
      </div>
    </div>
  `).join("");

  document.querySelectorAll("[data-edit-chat]").forEach(button => {
    button.addEventListener("click", () =>
      editChatPost(Number(button.dataset.editChat))
    );
  });

  $("#messages").scrollTop = $("#messages").scrollHeight;
}

function renderCharacters() {
  $("#character-grid").innerHTML = characters.map(c => `
    <article class="character-card">
      <div class="character-top">
        <span class="eyebrow">PROFILE / ${c.id.toUpperCase()}</span>
        <span class="avatar">${c.name[0]}</span>
      </div>

      <h2>${esc(c.name)}</h2>
      <div class="role">${esc(c.role)}</div>
      <p>${esc(c.about)}</p>
      <div class="status">${esc(c.status)}</div>
    </article>
  `).join("");
}

function renderInvestigation() {
  const records = (items, empty) =>
    items?.length
      ? items.map(x =>
          typeof x === "string"
            ? `<div class="record"><p>${esc(x)}</p></div>`
            : `
              <div class="record">
                <b>${esc(x.title || "Событие")}</b>
                <p>${esc(x.detail || "")}</p>
                <small>${esc(x.time || x.confidence || "")}</small>
              </div>
            `
        ).join("")
      : `<div class="empty-note">${empty}</div>`;

  $("#timeline-list").innerHTML = records(state.timeline, "Хронология пока пуста.");
  $("#clue-list").innerHTML = records(state.clues, "Пока нет обнаруженных улик.");
  $("#theory-list").innerHTML = records(state.theories, "Пока нет сформированных версий.");
  $("#question-list").innerHTML = records(state.questions, "Открытые вопросы появятся позже.");

  $("#timeline-count").textContent = `${state.timeline.length} событий`;
  $("#clue-count-2").textContent = state.clues.length;
}

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[c]));
}

function installHistoryStyles() {
  const storyLog = document.getElementById("story-log");

  if (storyLog && !storyLog.closest(".story-archive")) {
    const archive = document.createElement("details");
    archive.className = "story-archive";
    archive.innerHTML = `
      <summary>АРХИВ ИСТОРИИ <span>Открыть предыдущие события</span></summary>
    `;
    storyLog.parentNode.insertBefore(archive, storyLog);
    archive.appendChild(storyLog);
  }

  if (document.getElementById("archive-edit-styles")) return;

  const style = document.createElement("style");
  style.id = "archive-edit-styles";

  style.textContent = `
    .archive-heading {
      padding: 18px 0 10px;
    }

    .archive-entry {
      border-bottom: 1px solid var(--line);
      padding: 8px 0 12px;
    }

    .archive-entry-head,
    .message-footer {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
    }

    .archive-author {
      color: var(--accent);
      font: 9px 'DM Mono';
      letter-spacing: 1px;
    }

    .archive-entry .log-entry {
      border: 0;
      padding: 10px 0 5px;
    }

    .edit-post-btn {
      border: 1px solid var(--line);
      background: transparent;
      color: var(--accent);
      padding: 4px 8px;
      font-size: 9px;
      cursor: pointer;
    }

    .message-footer {
      margin-top: 5px;
    }

    .message-footer .time {
      margin: 0;
    }

    .message .edit-post-btn {
      opacity: .75;
    }

    .message .edit-post-btn:hover,
    .edit-post-btn:hover {
      background: color-mix(in srgb, var(--accent) 10%, var(--paper));
      opacity: 1;
    }

    .story-archive {
      margin-top: 14px;
      border-top: 1px solid var(--line);
    }

    .story-archive summary {
      display: flex;
      justify-content: space-between;
      gap: 10px;
      padding: 13px 4px;
      cursor: pointer;
      list-style: none;
      color: var(--ink);
      font-size: 11px;
      letter-spacing: 1px;
    }

    .story-archive summary::-webkit-details-marker {
      display: none;
    }

    .story-archive summary span {
      color: var(--muted);
      font-size: 10px;
      letter-spacing: 0;
    }

    .story-archive:not([open]) .story-log {
      display: none;
    }

    .story-archive[open] .story-log {
      max-height: 55vh;
      overflow-y: auto;
      padding: 8px 4px;
    }
  `;

  document.head.appendChild(style);
}

async function editStoryPost(index) {
  const post = history[index];

  if (!post || post.mode !== "story" || post.from !== "Хёна") return;

  if (!post.stateBefore) {
    return toast("Это старое сообщение. Его нельзя переписать автоматически.");
  }

  const edited = prompt("Измени своё сообщение:", post.text);
  if (edited === null) return;

  const text = edited.trim();

  if (!text) return toast("Пост не может быть пустым.");
  if (busy) return;

  const oldHistory = JSON.parse(JSON.stringify(history));
  const oldState = JSON.parse(JSON.stringify(state));

  busy = true;
  $("#story-send").disabled = true;
  $("#story-send").textContent = "Переписываем сцену…";

  try {
    state = JSON.parse(JSON.stringify(post.stateBefore));
    history = history.slice(0, index + 1);
    history[index].text = text;

    renderAll();
    save();

    const data = await request("story", text);

    applyUpdate(data);
    state.narrative = data.text || state.narrative;

    if (data.text) {
      history.push({
        mode: "story",
        from: "Сцена",
        text: data.text,
        time: timeNow()
      });
    }

    renderAll();
    save();

    toast("Сцена переписана.");

  } catch (e) {
    history = oldHistory;
    state = oldState;

    renderAll();
    save();

    toast("Ошибка: " + e.message);

  } finally {
    busy = false;
    $("#story-send").disabled = false;
    $("#story-send").textContent = "Продолжить ↗";
  }
}

function editChatPost(index) {
  const list = chats[currentRoom] || [];
  const post = list[index];

  if (!post || post.from !== "Хёна") return;

  const oldText = post.text;
  const edited = prompt("Измени своё сообщение:", oldText);

  if (edited === null) return;

  const text = edited.trim();

  if (!text) return toast("Сообщение не может быть пустым.");

  post.text = text;

  for (let i = history.length - 1; i >= 0; i--) {
    const item = history[i];

    if (
      item.mode === "chat" &&
      item.room === currentRoom &&
      item.from === "Хёна" &&
      item.text === oldText
    ) {
      item.text = text;
      break;
    }
  }

  const room = rooms.find(r => r.id === currentRoom);

  if (room && index === list.length - 1) {
    room.preview = text;
  }

  save();
  renderMessages();
  renderRooms();

  toast("Сообщение изменено. Ответ собеседника остаётся прежним.");
}

function timeNow() {
  return new Date().toLocaleTimeString("ru-RU", {
    hour: "2-digit",
    minute: "2-digit"
  });
}

function toast(s) {
  const t = $("#toast");
  t.textContent = s;
  t.classList.add("show");
  setTimeout(() => t.classList.remove("show"), 2200);
}

async function request(mode, message, room) {
  const res = await fetch("/api/turn", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      mode,
      message,
      room,
      state,
      history: history.slice(-24)
    })
  });

  const data = await res.json();

  if (!res.ok) throw new Error(data.error || "Ошибка запроса");

  return data;
}

async function sendStory() {
  const input = $("#story-input");
  const message = input.value.trim();

  if (!message || busy) return;

  busy = true;
  $("#story-send").disabled = true;
  $("#story-send").textContent = "Пишет…";

  const userPost = {
  mode: "story",
  from: "Хёна",
  text: message,
  time: timeNow(),
  stateBefore: JSON.parse(JSON.stringify(state))
};

  history.push(userPost);
  input.value = "";
  renderStory();
  save();

  try {
    const data = await request("story", message);

    applyUpdate(data);
    state.narrative = data.text || state.narrative;

    if (data.text) {
      history.push({
        mode: "story",
        from: "Сцена",
        text: data.text,
        time: timeNow()
      });
    }

    renderAll();
    save();

  } catch (e) {
    toast(e.message);
    renderStory();
    save();

  } finally {
    busy = false;
    $("#story-send").disabled = false;
    $("#story-send").textContent = "Продолжить ↗";
  }
}

async function sendChat() {
  const input = $("#chat-input");
  const message = input.value.trim();

  if (!message || busy) return;

  busy = true;
  $("#chat-send").disabled = true;

  const room = currentRoom;

  chats[room] = chats[room] || [];

  chats[room].push({
    from: "Хёна",
    text: message,
    time: timeNow()
  });

  input.value = "";
  renderMessages();

  history.push({
    mode: "chat",
    room,
    from: "Хёна",
    text: message
  });

  try {
    const data = await request("chat", message, room);

    applyUpdate(data);

    (data.chat_messages || []).forEach(m => {
      chats[room].push({
        from: m.from || "Персонаж",
        text: m.text || "",
        time: timeNow()
      });
    });

    if (!(data.chat_messages || []).length && data.text) {
      chats[room].push({
        from: rooms.find(r => r.id === room)?.title || "Персонаж",
        text: data.text,
        time: timeNow()
      });
    }

    history.push({
      mode: "chat",
      room,
      from: "Персонажи",
      text: data.text || ""
    });

    const r = rooms.find(x => x.id === room);

    if (r) r.preview = chats[room].slice(-1)[0].text;

    renderAll();
    openRoom(room);
    save();

  } catch (e) {
    toast(e.message);
    chats[room].pop();
    renderMessages();

  } finally {
    busy = false;
    $("#chat-send").disabled = false;
  }
}

function applyUpdate(d) {
  if (d.state_patch && typeof d.state_patch === "object") {
    Object.assign(state, d.state_patch);

  } else if (d.state && typeof d.state === "object") {
    if (d.state.storyPhase) state.storyPhase = d.state.storyPhase;
    if (d.state.storyPhaseLabel) state.storyPhaseLabel = d.state.storyPhaseLabel;

    if (Array.isArray(d.state.phaseHistory)) {
      state.phaseHistory = d.state.phaseHistory;
    }
  }

  if (d.chapter) state.chapter = d.chapter;
  if (d.scene) state.scene = d.scene;
  if (d.mood) state.mood = d.mood;

  (d.timeline_events || []).forEach(x => {
    if (!state.timeline.some(y => y.title === x.title && y.detail === x.detail)) {
      state.timeline.push(x);
    }
  });

  (d.new_clues || []).forEach(x => {
    if (!state.clues.some(y => y.title === x.title)) {
      state.clues.push(x);
    }
  });

  (d.theories || []).forEach(x => {
    if (!state.theories.includes(x)) {
      state.theories.push(x);
    }
  });

  (d.questions || []).forEach(x => {
    if (!state.questions.includes(x)) {
      state.questions.push(x);
    }
  });

  Object.assign(state.relationships, d.relationship_updates || {});

  if (d.luka_update) {
    state.luka.intensity = Math.max(
      0,
      Math.min(10, state.luka.intensity + (d.luka_update.intensity_delta || 0))
    );

    if (d.luka_update.note) {
      state.luka.notes.push(d.luka_update.note);
    }
  }

  if (d.memory) state.recentEvents.push(d.memory);

  state.recentEvents = state.recentEvents.slice(-40);
}

init().catch(e => {
  console.error(e);
  toast("Не удалось загрузить приложение");
});
