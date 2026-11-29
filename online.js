/* 房主開房間。房間密碼就是房號，有密碼的人都能加入。房主出題並判定誰先猜對。
   連線不走瀏覽器對瀏覽器：PeerJS 內建的中繼位址已經不存在，換網路時會加不進房間。
   這裡改由公開的 MQTT 中繼轉送猜題訊息。 */
(function () {
  var MODES = { active: "現役", hof: "名人堂", all: "全部" };
  var ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
  var BROKERS = [
    "wss://broker.emqx.io:8084/mqtt",
    "wss://broker.hivemq.com:8884/mqtt",
    "wss://test.mosquitto.org:8081"
  ];
  var prepared = Game.prepare(PLAYERS);
  var room = null;
  var preferJoin = false;

  var homeScreen = document.getElementById("screen-home");
  var onlineScreen = document.getElementById("screen-online");
  var homeBtn = document.getElementById("home-btn");
  var setup = document.getElementById("online-setup");
  var hostPanel = document.getElementById("online-host-panel");
  var joinPanel = document.getElementById("online-join-panel");
  var waiting = document.getElementById("room-waiting");
  var gamePanel = document.getElementById("online-game");
  var statusNode = document.getElementById("online-status");
  var switcher = document.querySelector(".online-switch");
  var startBtn = document.getElementById("start-room");
  var modal = document.getElementById("online-modal");
  var modalBody = document.getElementById("online-modal-body");
  var guessInput = document.getElementById("online-guess");
  var giveupBtn = document.getElementById("online-giveup");

  document.getElementById("open-online").addEventListener("click", function () {
    openOnline();
  });

  document.querySelectorAll("[data-online-tab]").forEach(function (button) {
    button.addEventListener("click", function () {
      selectTab(button.getAttribute("data-online-tab"));
    });
  });

  document.getElementById("host-modes").addEventListener("click", function (event) {
    var button = event.target.closest("[data-room-mode]");
    if (!button) return;
    document.querySelectorAll("[data-room-mode]").forEach(function (chip) {
      chip.classList.toggle("is-on", chip === button);
    });
  });

  document.getElementById("create-room").addEventListener("click", createRoom);
  document.getElementById("join-room").addEventListener("click", joinRoom);
  document.getElementById("join-code").addEventListener("keydown", function (event) {
    if (event.key === "Enter") joinRoom();
  });
  document.getElementById("copy-code").addEventListener("click", copyInvite);
  startBtn.addEventListener("click", startMatch);
  document.getElementById("online-form").addEventListener("submit", function (event) {
    event.preventDefault();
    submitGuess();
  });
  giveupBtn.addEventListener("click", giveUp);
  modal.addEventListener("click", function (event) {
    if (event.target === modal && modal.dataset.kind === "error") closeError();
  });
  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape" && !modal.hidden && modal.dataset.kind === "error") closeError();
  });

  var preset = parseCode(new URLSearchParams(location.search).get("room") || "");
  if (preset.length === 5) {
    openOnline();
    preferJoin = true;
    selectTab("join");
    document.getElementById("join-code").value = preset.toUpperCase();
    joinRoom();
  }

  window.OnlineRoom = {
    leave: function () {
      preferJoin = false;
      closeRoom();
    }
  };

  function openOnline() {
    homeScreen.hidden = true;
    document.getElementById("screen-game").hidden = true;
    onlineScreen.hidden = false;
    homeBtn.hidden = false;
  }

  function selectTab(tab) {
    document.querySelectorAll("[data-online-tab]").forEach(function (button) {
      button.classList.toggle("is-on", button.getAttribute("data-online-tab") === tab);
    });
    hostPanel.hidden = tab !== "host";
    joinPanel.hidden = tab !== "join";
  }

  function selectedMode() {
    var chip = document.querySelector("[data-room-mode].is-on");
    return chip ? chip.getAttribute("data-room-mode") : "active";
  }

  function cleanName(value, fallback) {
    var name = String(value || "").replace(/\s+/g, " ").trim().slice(0, 12);
    return name || fallback;
  }

  function makeCode() {
    var code = "";
    for (var i = 0; i < 5; i++) code += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
    return code;
  }

  function makeId(prefix) {
    var id = prefix;
    while (id.length < 12) id += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
    return id;
  }

  function parseCode(raw) {
    var text = String(raw || "").trim();
    var fromLink = text.match(/[?&]room=([a-z0-9]{5})/i);
    if (fromLink) return fromLink[1].toLowerCase();
    var marked = text.match(/密碼[:：\s]*([a-z0-9]{5})/i);
    if (marked) return marked[1].toLowerCase();
    var compact = text.toLowerCase().replace(/[^a-z0-9]/g, "");
    return compact.length === 5 ? compact : "";
  }

  function setStatus(message) {
    var text = message || "";
    statusNode.textContent = text;
    var gameStatus = document.getElementById("online-game-status");
    if (gameStatus) gameStatus.textContent = text;
  }

  function resetSetup() {
    switcher.hidden = false;
    hostPanel.hidden = false;
    joinPanel.hidden = true;
    waiting.hidden = true;
    gamePanel.hidden = true;
    setup.hidden = false;
    selectTab(preferJoin ? "join" : "host");
    document.getElementById("create-room").disabled = false;
    document.getElementById("join-room").disabled = false;
    startBtn.disabled = true;
    startBtn.hidden = false;
  }

  function createRoom() {
    if (typeof WebSocket === "undefined") {
      setStatus("這個瀏覽器不能連線，請換一個瀏覽器再試。");
      return;
    }
    preferJoin = false;
    closeRoom();
    var code = makeCode();
    room = baseRoom("host", code, selectedMode());
    room.selfId = "host";
    room.names.host = cleanName(document.getElementById("host-name").value, "房主");
    room.scores.host = 0;
    document.getElementById("create-room").disabled = true;
    setStatus("正在建立房間…");
    openLink(false);
  }

  function joinRoom() {
    if (typeof WebSocket === "undefined") {
      setStatus("這個瀏覽器不能連線，請換一個瀏覽器再試。");
      return;
    }
    var code = parseCode(document.getElementById("join-code").value);
    if (code.length !== 5) {
      setStatus("請輸入五位房間密碼。");
      return;
    }
    document.getElementById("join-code").value = code.toUpperCase();
    preferJoin = true;
    closeRoom();
    room = baseRoom("guest", code, "active");
    room.selfId = makeId("g");
    room.names[room.selfId] = cleanName(document.getElementById("join-name").value, "玩家");
    document.getElementById("join-room").disabled = true;
    setStatus("正在加入房間…");
    openLink(true);
  }

  function openLink(isGuest) {
    var topic = "nba-nameguess/" + room.code;
    var clientId = isGuest ? room.selfId : makeId("h");
    var will = isGuest
      ? JSON.stringify({ t: "leave", from: room.selfId })
      : JSON.stringify({ t: "closed", from: "host" });
    var link = openBroker(topic, clientId, will, {
      ready: function () {
        if (!room || room.link !== link) return;
        room.live = true;
        if (room.role === "host") {
          showWaitingRoom();
          setStatus("房間已開。把密碼給其他人就能加入。");
          pushLobby();
          return;
        }
        announceJoin();
        room.joinTimer = setInterval(announceJoin, 1500);
        room.waitTimer = setTimeout(function () {
          if (!room || room.joined) return;
          abortRoom("找不到這個房間，請確認密碼，或請房主重新建立。");
        }, 8000);
      },
      message: handleNet,
      down: function () {
        if (!room || room.link !== link) return;
        if (!room.live) abortRoom("連線伺服器暫時連不上，請再試一次。");
        else if (room.role === "host") abortRoom("房間連線中斷，請重新建立。");
        else abortRoom("連線中斷，請再加入一次。");
      }
    });
    room.link = link;
  }

  function announceJoin() {
    broadcast({ t: "join", name: room.names[room.selfId] });
  }

  function baseRoom(role, code, mode) {
    return {
      role: role,
      code: code,
      mode: mode,
      pool: Game.poolFor(mode, prepared),
      link: null,
      selfId: "",
      live: false,
      joined: false,
      joinTimer: null,
      waitTimer: null,
      conns: {},
      names: {},
      scores: {},
      phase: "lobby",
      initials: "",
      current: null,
      locked: false,
      gaveUp: {},
      lastResult: null
    };
  }

  function closeRoom() {
    var current = room;
    room = null;
    if (!current) return;
    if (current.joinTimer) clearInterval(current.joinTimer);
    if (current.waitTimer) clearTimeout(current.waitTimer);
    if (current.link) {
      if (current.live) {
        if (current.role === "host") current.link.publish({ t: "closed", from: "host" });
        else current.link.publish({ t: "leave", from: current.selfId });
      }
      current.link.close();
    }
    closeOnlineModal();
    resetSetup();
    setStatus("");
  }

  function abortRoom(message) {
    closeRoom();
    setStatus(message);
  }

  function showWaitingRoom() {
    switcher.hidden = true;
    hostPanel.hidden = true;
    joinPanel.hidden = true;
    waiting.hidden = false;
    document.getElementById("room-code").textContent = room.code.toUpperCase();
    startBtn.hidden = room.role !== "host";
  }

  function markJoined() {
    room.joined = true;
    if (room.joinTimer) clearInterval(room.joinTimer);
    if (room.waitTimer) clearTimeout(room.waitTimer);
    room.joinTimer = null;
    room.waitTimer = null;
  }

  function handleNet(msg) {
    if (!room || !msg || msg.from === room.selfId) return;
    if (msg.t === "closed") {
      abortRoom("房主已離開，房間關閉。");
      return;
    }
    if (room.role === "host") onGuestMessage(msg);
    else onHostMessage(msg);
  }

  function onGuestMessage(msg) {
    if (!room || room.role !== "host" || !msg) return;
    if (msg.t === "leave") {
      removeGuest(msg.from);
      return;
    }
    if (msg.t === "join") {
      if (!room.conns[msg.from] && Object.keys(room.conns).length >= 15) {
        sendTo(msg.from, { t: "full" });
        return;
      }
      var known = !!room.conns[msg.from];
      room.conns[msg.from] = true;
      room.names[msg.from] = cleanName(msg.name, "玩家");
      if (!known) room.scores[msg.from] = 0;
      if (room.phase === "lobby") pushLobby();
      else sendSnapshot(msg.from);
      return;
    }
    if (!room.conns[msg.from]) return;
    if (msg.t === "guess") handleGuess(msg.from, msg.text);
    if (msg.t === "giveup") handleGiveUp(msg.from);
  }

  function onHostMessage(msg) {
    if (!room || room.role !== "guest" || !msg) return;
    if (msg.to && msg.to !== room.selfId) return;
    if (msg.t === "full") {
      markJoined();
      abortRoom("這間房間已滿。");
      return;
    }
    if (msg.t === "lobby" || msg.t === "question" || msg.t === "round" || msg.t === "reveal") markJoined();
    if (msg.t === "lobby") {
      showWaitingRoom();
      renderMembers(msg.members);
      setStatus("已加入。等待房主開始。");
      return;
    }
    if (msg.t === "question") {
      enterQuestion(msg.initials, msg.scores, msg.modeLabel);
      return;
    }
    if (msg.t === "reject") {
      showError(msg.message);
      return;
    }
    if (msg.t === "wait") {
      guessInput.disabled = true;
      giveupBtn.disabled = true;
      setStatus(msg.message);
      return;
    }
    if (msg.t === "round" || msg.t === "reveal") {
      room.locked = true;
      setup.hidden = true;
      gamePanel.hidden = false;
      document.getElementById("online-mode").textContent = "連線 · " + (msg.modeLabel || "");
      document.getElementById("online-code-label").textContent = "密碼 " + room.code.toUpperCase();
      showOutcome(msg, false);
      return;
    }
    if (msg.t === "scores") renderScores(msg.scores);
  }

  function pushLobby() {
    renderMembers(publicScores());
    broadcast({
      t: "lobby",
      members: publicScores(),
      code: room.code,
      modeLabel: MODES[room.mode]
    });
    startBtn.disabled = Object.keys(room.conns).length < 1;
  }

  function startMatch() {
    if (!room || room.role !== "host" || Object.keys(room.conns).length < 1) return;
    room.phase = "play";
    room.current = null;
    nextQuestion();
  }

  function nextQuestion() {
    if (!room || room.role !== "host") return;
    closeOnlineModal();
    var next = pickPlayer(room.pool, room.current);
    room.current = next;
    room.initials = next.initials;
    room.locked = false;
    room.gaveUp = {};
    room.lastResult = null;
    enterQuestion(room.initials, publicScores(), MODES[room.mode]);
    broadcast({
      t: "question",
      initials: room.initials,
      scores: publicScores(),
      modeLabel: MODES[room.mode]
    });
  }

  function enterQuestion(initials, scores, modeLabel) {
    setup.hidden = true;
    gamePanel.hidden = false;
    document.getElementById("online-mode").textContent = "連線 · " + (modeLabel || MODES[room.mode] || "");
    document.getElementById("online-code-label").textContent = "密碼 " + room.code.toUpperCase();
    renderLetters(initials);
    renderScores(scores);
    guessInput.value = "";
    guessInput.disabled = false;
    giveupBtn.disabled = false;
    setStatus("");
    closeOnlineModal();
    guessInput.focus();
  }

  function submitGuess() {
    if (!room || guessInput.disabled) return;
    var text = guessInput.value;
    if (room.role === "host") handleGuess("host", text);
    else broadcast({ t: "guess", text: text });
  }

  function giveUp() {
    if (!room || giveupBtn.disabled) return;
    if (room.role === "host") handleGiveUp("host");
    else broadcast({ t: "giveup" });
  }

  function handleGuess(playerId, text) {
    if (!room || room.phase !== "play" || room.locked || room.gaveUp[playerId]) return;
    var result = Game.judge(text, room.initials, room.pool, prepared);
    if (result.type === "empty") return;
    if (result.type !== "correct") {
      var message = result.type === "unknown" ? "查無此球員(請檢查拼字是否正確)" : "錯誤 再接再厲";
      tell(playerId, { t: "reject", message: message });
      return;
    }
    room.locked = true;
    room.scores[playerId] = (room.scores[playerId] || 0) + 1;
    var others = Game.matches(room.pool, room.initials, result.player.name).map(function (player) {
      return player.name;
    });
    var payload = {
      t: "round",
      winnerId: playerId,
      winnerName: room.names[playerId],
      title: result.player.name,
      names: others,
      listLabel: "其他也符合這個題目答案的球員",
      emptyText: "沒有其他符合的球員"
    };
    room.lastResult = payload;
    publish(payload);
  }

  function handleGiveUp(playerId) {
    if (!room || room.phase !== "play" || room.locked || room.gaveUp[playerId]) return;
    room.gaveUp[playerId] = true;
    if (allGaveUp()) {
      reveal();
      return;
    }
    tell(playerId, { t: "wait", message: "你已放棄，這一題還能由其他人搶答。" });
  }

  function reveal() {
    room.locked = true;
    var payload = {
      t: "reveal",
      kicker: "這一題沒有人答對",
      title: "符合答案的球員",
      names: Game.matches(room.pool, room.initials).map(function (player) { return player.name; }),
      listLabel: "",
      emptyText: ""
    };
    room.lastResult = payload;
    publish(payload);
  }

  function publish(payload) {
    var extra = {
      scores: publicScores(),
      modeLabel: MODES[room.mode],
      initials: room.initials
    };
    showOutcome(Object.assign({}, extra, payload), true);
    broadcast(Object.assign({}, extra, payload));
  }

  function tell(playerId, payload) {
    if (playerId === "host") {
      if (payload.t === "reject") showError(payload.message);
      if (payload.t === "wait") {
        guessInput.disabled = true;
        giveupBtn.disabled = true;
        setStatus(payload.message);
      }
      return;
    }
    sendTo(playerId, payload);
  }

  function sendSnapshot(id) {
    if (room.phase !== "play") {
      sendTo(id, { t: "lobby", members: publicScores(), code: room.code, modeLabel: MODES[room.mode] });
      return;
    }
    if (room.locked && room.lastResult) {
      sendTo(id, Object.assign({
        scores: publicScores(),
        initials: room.initials,
        modeLabel: MODES[room.mode]
      }, room.lastResult));
      return;
    }
    sendTo(id, {
      t: "question",
      initials: room.initials,
      scores: publicScores(),
      modeLabel: MODES[room.mode]
    });
  }

  function broadcast(payload) {
    if (!room || !room.link) return;
    room.link.publish(Object.assign({ from: room.selfId }, payload));
  }

  function sendTo(id, payload) {
    broadcast(Object.assign({ to: id }, payload));
  }

  function removeGuest(id) {
    if (!room || !room.conns[id]) return;
    delete room.conns[id];
    delete room.names[id];
    delete room.scores[id];
    delete room.gaveUp[id];
    if (room.phase === "lobby") pushLobby();
    else {
      renderScores(publicScores());
      broadcast({ t: "scores", scores: publicScores() });
      if (!room.locked && allGaveUp()) reveal();
    }
  }

  function allGaveUp() {
    return playerIds().every(function (id) { return room.gaveUp[id]; });
  }

  function playerIds() {
    return ["host"].concat(Object.keys(room.conns));
  }

  function publicScores() {
    return playerIds().map(function (id) {
      return {
        id: id,
        name: room.names[id] || "玩家",
        score: room.scores[id] || 0
      };
    });
  }

  function renderMembers(rows) {
    var list = document.getElementById("room-members");
    list.innerHTML = "";
    (rows || []).forEach(function (row) {
      var item = document.createElement("li");
      var you = row.id === room.selfId;
      item.textContent = you ? row.name + "（你）" : row.name;
      list.appendChild(item);
    });
  }

  function renderScores(rows) {
    var board = document.getElementById("scoreboard");
    board.innerHTML = "";
    (rows || []).forEach(function (row) {
      var you = row.id === room.selfId;
      var pill = document.createElement("div");
      pill.className = "score-pill" + (you ? " is-you" : "");
      var name = document.createElement("span");
      name.textContent = you ? row.name + "（你）" : row.name;
      var score = document.createElement("b");
      score.textContent = String(row.score || 0);
      pill.appendChild(name);
      pill.appendChild(score);
      board.appendChild(pill);
    });
  }

  function renderLetters(initials) {
    var pair = document.getElementById("online-letters");
    pair.innerHTML = "";
    pair.setAttribute("aria-label", "名的字首 " + initials[0] + "，姓的字首 " + initials[1]);
    [{ glyph: initials[0], pos: "名" }, { glyph: initials[1], pos: "姓" }].forEach(function (item) {
      var col = document.createElement("div");
      col.className = "letter";
      var glyph = document.createElement("span");
      glyph.className = "glyph";
      glyph.textContent = item.glyph;
      var pos = document.createElement("span");
      pos.className = "pos";
      pos.textContent = item.pos;
      col.appendChild(glyph);
      col.appendChild(pos);
      pair.appendChild(col);
    });
  }

  function showError(message) {
    modal.dataset.kind = "error";
    modalBody.innerHTML = "";
    var text = document.createElement("p");
    text.className = "modal-message";
    text.textContent = message;
    var button = document.createElement("button");
    button.type = "button";
    button.className = "btn btn-ghost";
    button.textContent = "再試一次";
    button.addEventListener("click", closeError);
    modalBody.appendChild(text);
    modalBody.appendChild(button);
    modal.hidden = false;
    document.body.classList.add("modal-open");
    button.focus();
  }

  function showOutcome(payload, isHost) {
    if (payload.scores) renderScores(payload.scores);
    if (payload.initials) renderLetters(payload.initials);
    guessInput.disabled = true;
    giveupBtn.disabled = true;
    modal.dataset.kind = payload.t === "reveal" ? "giveup" : "correct";
    modalBody.innerHTML = "";
    var kicker = document.createElement("p");
    kicker.className = "modal-kicker";
    if (payload.t === "reveal") kicker.textContent = payload.kicker;
    else {
      var mine = payload.winnerId === room.selfId;
      kicker.textContent = mine ? "你搶先答對" : payload.winnerName + " 搶先答對";
    }
    var title = document.createElement("h2");
    title.className = "modal-name";
    title.textContent = payload.title;
    var rule = document.createElement("hr");
    rule.className = "modal-rule";
    modalBody.appendChild(kicker);
    modalBody.appendChild(title);
    modalBody.appendChild(rule);
    if (payload.listLabel) {
      var label = document.createElement("p");
      label.className = "modal-sub";
      label.textContent = payload.listLabel;
      modalBody.appendChild(label);
    }
    if (payload.names && payload.names.length) {
      var list = document.createElement("ul");
      list.className = "answer-list";
      payload.names.forEach(function (name) {
        var item = document.createElement("li");
        item.textContent = name;
        list.appendChild(item);
      });
      modalBody.appendChild(list);
    } else if (payload.emptyText) {
      var empty = document.createElement("p");
      empty.className = "modal-empty";
      empty.textContent = payload.emptyText;
      modalBody.appendChild(empty);
    }
    if (isHost) {
      var next = document.createElement("button");
      next.type = "button";
      next.className = "btn btn-next";
      next.textContent = "下一題";
      next.addEventListener("click", nextQuestion);
      modalBody.appendChild(next);
      next.focus();
    } else {
      var wait = document.createElement("p");
      wait.className = "modal-sub wait-note";
      wait.textContent = "等待房主出下一題";
      modalBody.appendChild(wait);
    }
    modal.hidden = false;
    document.body.classList.add("modal-open");
  }

  function closeError() {
    closeOnlineModal();
    if (guessInput && !guessInput.disabled) {
      guessInput.focus();
      guessInput.select();
    }
  }

  function closeOnlineModal() {
    modal.hidden = true;
    modal.dataset.kind = "";
    modalBody.innerHTML = "";
    if (document.getElementById("modal").hidden) document.body.classList.remove("modal-open");
  }

  function pickPlayer(pool, previous) {
    if (!pool.length) return { initials: "A B", name: "" };
    if (pool.length === 1) return pool[0];
    var choice = pool[Math.floor(Math.random() * pool.length)];
    var guard = 0;
    while (previous && choice.name === previous.name && guard < 8) {
      choice = pool[Math.floor(Math.random() * pool.length)];
      guard += 1;
    }
    return choice;
  }

  function copyInvite() {
    if (!room) return;
    var link = new URL(location.href);
    link.search = "?room=" + room.code;
    link.hash = "";
    var text = "房間密碼 " + room.code.toUpperCase() + "\n" + link.href;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () {
        setStatus("已複製密碼和連結。");
      }, function () {
        setStatus("請手動複製密碼 " + room.code.toUpperCase());
      });
      return;
    }
    setStatus("請手動複製密碼 " + room.code.toUpperCase());
  }

  function concatBytes(parts) {
    var len = 0;
    parts.forEach(function (part) { len += part.length; });
    var out = new Uint8Array(len);
    var offset = 0;
    parts.forEach(function (part) {
      out.set(part, offset);
      offset += part.length;
    });
    return out;
  }

  function utfField(text) {
    var body = new TextEncoder().encode(text);
    var out = new Uint8Array(2 + body.length);
    out[0] = body.length >> 8;
    out[1] = body.length & 255;
    out.set(body, 2);
    return out;
  }

  function mqttPacket(type, flags, body) {
    var remaining = [];
    var length = body.length;
    do {
      var digit = length % 128;
      length = Math.floor(length / 128);
      if (length > 0) digit |= 128;
      remaining.push(digit);
    } while (length > 0);
    var out = new Uint8Array(1 + remaining.length + body.length);
    out[0] = (type << 4) | (flags & 15);
    remaining.forEach(function (digit, index) { out[1 + index] = digit; });
    out.set(body, 1 + remaining.length);
    return out;
  }

  function connectBody(clientId, willTopic, willText) {
    var parts = [
      utfField("MQTT"),
      new Uint8Array([4, willTopic ? 0x06 : 0x02, 0x00, 0x3c]),
      utfField(clientId)
    ];
    if (willTopic) {
      parts.push(utfField(willTopic));
      parts.push(utfField(willText));
    }
    return concatBytes(parts);
  }

  function subscribeBody(topic) {
    return concatBytes([new Uint8Array([0x00, 0x01]), utfField(topic), new Uint8Array([0])]);
  }

  function publishBody(topic, text) {
    return concatBytes([utfField(topic), new TextEncoder().encode(text)]);
  }

  function decodePackets(bytes) {
    var packets = [];
    var index = 0;
    while (index < bytes.length) {
      var type = bytes[index] >> 4;
      var multiplier = 1;
      var length = 0;
      var used = 0;
      var digit;
      do {
        if (index + 1 + used >= bytes.length) return packets;
        digit = bytes[index + 1 + used];
        length += (digit & 127) * multiplier;
        multiplier *= 128;
        used += 1;
      } while (digit & 128);
      var start = index + 1 + used;
      packets.push({ type: type, body: bytes.slice(start, start + length) });
      index = start + length;
    }
    return packets;
  }

  function decodePublish(body) {
    if (body.length < 2) return null;
    var topicLength = (body[0] << 8) | body[1];
    var payload = new TextDecoder().decode(body.slice(2 + topicLength));
    if (!payload) return null;
    try { return JSON.parse(payload); } catch (e) { return null; }
  }

  function openBroker(topic, clientId, willText, hooks) {
    var urlIndex = 0;
    var ws = null;
    var ping = null;
    var ended = false;
    var ready = false;

    function clearPing() {
      if (ping) clearInterval(ping);
      ping = null;
    }

    function start() {
      if (ended || ready) return;
      var attemptDone = false;
      var url = BROKERS[urlIndex];
      ws = new WebSocket(url, ["mqtt"]);
      ws.binaryType = "arraybuffer";
      var timer = setTimeout(function () { failOnce(); }, 6000);
      function failOnce() {
        if (attemptDone || ended || ready) return;
        attemptDone = true;
        clearTimeout(timer);
        clearPing();
        try { ws.onclose = null; ws.close(); } catch (e) {}
        urlIndex += 1;
        if (urlIndex < BROKERS.length) start();
        else {
          ended = true;
          hooks.down();
        }
      }
      ws.onopen = function () {
        ws.send(mqttPacket(1, 0, connectBody(clientId, topic, willText)));
      };
      ws.onmessage = function (ev) {
        var bytes = new Uint8Array(ev.data);
        decodePackets(bytes).forEach(function (pkt) {
          if (pkt.type === 2) {
            if (pkt.body.length < 2 || pkt.body[1] !== 0) failOnce();
            else ws.send(mqttPacket(8, 2, subscribeBody(topic)));
          } else if (pkt.type === 9) {
            if (attemptDone || ready) return;
            clearTimeout(timer);
            ready = true;
            ping = setInterval(function () {
              if (ws && ws.readyState === 1) ws.send(new Uint8Array([0xc0, 0x00]));
            }, 20000);
            hooks.ready();
          } else if (pkt.type === 3) {
            var msg = decodePublish(pkt.body);
            if (msg) hooks.message(msg);
          }
        });
      };
      ws.onerror = function () {};
      ws.onclose = function () {
        clearTimeout(timer);
        if (ended) return;
        if (!ready) failOnce();
        else {
          clearPing();
          ready = false;
          ended = true;
          hooks.down();
        }
      };
    }

    start();
    return {
      publish: function (obj) {
        if (!ready || !ws || ws.readyState !== 1) return;
        ws.send(mqttPacket(3, 0, publishBody(topic, JSON.stringify(obj))));
      },
      close: function () {
        ended = true;
        clearPing();
        try {
          if (ws && ws.readyState === 1) ws.send(new Uint8Array([0xe0, 0x00]));
        } catch (e) {}
        try { if (ws) ws.close(); } catch (e) {}
      }
    };
  }
})();
