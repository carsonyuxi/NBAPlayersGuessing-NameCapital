/* 房主開房間。房間密碼就是 PeerJS 房號，有密碼的人都能加入。房主出題並判定誰先猜對。 */
(function () {
  var MODES = { active: "現役", hof: "名人堂", all: "全部" };
  var ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
  var prepared = Game.prepare(PLAYERS);
  var room = null;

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

  var preset = new URLSearchParams(location.search).get("room") || "";
  preset = preset.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5);
  if (preset.length === 5) {
    openOnline();
    selectTab("join");
    document.getElementById("join-code").value = preset.toUpperCase();
  }

  window.OnlineRoom = {
    leave: function () {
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

  function roomPeerId(code) {
    return "nbg-" + code;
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
    selectTab("host");
    document.getElementById("create-room").disabled = false;
    document.getElementById("join-room").disabled = false;
    startBtn.disabled = true;
    startBtn.hidden = false;
  }

  function createRoom() {
    if (typeof Peer === "undefined") {
      setStatus("連線元件沒有載入，請重新整理後再試。");
      return;
    }
    closeRoom();
    var code = makeCode();
    room = baseRoom("host", code, selectedMode());
    room.names.host = cleanName(document.getElementById("host-name").value, "房主");
    room.scores.host = 0;
    document.getElementById("create-room").disabled = true;
    setStatus("正在建立房間…");
    openHostPeer(code, false);
  }

  function openHostPeer(code, isRetry) {
    var peer = new Peer(roomPeerId(code));
    room.peer = peer;
    room.code = code;
    peer.on("open", function () {
      if (!room || room.peer !== peer) return;
      showWaitingRoom();
      setStatus("房間已開。把密碼給其他人就能加入。");
      pushLobby();
    });
    peer.on("connection", function (conn) {
      conn.on("data", function (msg) { onGuestMessage(conn, msg); });
      conn.on("close", function () { removeGuest(conn.peer); });
      conn.on("error", function () { removeGuest(conn.peer); });
    });
    peer.on("error", function (err) {
      if (!room || room.peer !== peer) return;
      if (err && err.type === "unavailable-id" && !isRetry) {
        openHostPeer(makeCode(), true);
        try { peer.destroy(); } catch (e) {}
        return;
      }
      abortRoom("房間建立失敗，請再試一次。");
    });
  }

  function joinRoom() {
    if (typeof Peer === "undefined") {
      setStatus("連線元件沒有載入，請重新整理後再試。");
      return;
    }
    var code = document.getElementById("join-code").value.toLowerCase().replace(/[^a-z0-9]/g, "");
    if (code.length !== 5) {
      setStatus("請輸入五位房間密碼。");
      return;
    }
    closeRoom();
    room = baseRoom("guest", code, "active");
    room.names.self = cleanName(document.getElementById("join-name").value, "玩家");
    document.getElementById("join-room").disabled = true;
    setStatus("正在加入房間…");
    var peer = new Peer();
    room.peer = peer;
    peer.on("open", function () {
      if (!room || room.peer !== peer) return;
      var conn = peer.connect(roomPeerId(code), { reliable: true });
      room.conn = conn;
      conn.on("open", function () {
        conn.send({ t: "join", name: room.names.self });
      });
      conn.on("data", onHostMessage);
      conn.on("close", function () {
        if (!room || room.conn !== conn) return;
        abortRoom("房主已離開，房間關閉。");
      });
      conn.on("error", function () {
        if (!room || room.conn !== conn) return;
        abortRoom("連線中斷，請再加入一次。");
      });
    });
    peer.on("error", function (err) {
      if (!room || room.peer !== peer) return;
      if (err && err.type === "peer-unavailable") abortRoom("找不到這個房間，請確認密碼。");
      else abortRoom("連線失敗，請再試一次。");
    });
  }

  function baseRoom(role, code, mode) {
    return {
      role: role,
      code: code,
      mode: mode,
      pool: Game.poolFor(mode, prepared),
      peer: null,
      conn: null,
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
    Object.keys(current.conns).forEach(function (id) {
      try { current.conns[id].close(); } catch (e) {}
    });
    if (current.conn) {
      try { current.conn.close(); } catch (e) {}
    }
    if (current.peer) {
      try { current.peer.destroy(); } catch (e) {}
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

  function onGuestMessage(conn, msg) {
    if (!room || room.role !== "host" || !msg) return;
    if (msg.t === "join") {
      if (room.conns[conn.peer]) return;
      if (Object.keys(room.conns).length >= 15) {
        conn.send({ t: "full" });
        try { conn.close(); } catch (e) {}
        return;
      }
      room.conns[conn.peer] = conn;
      room.names[conn.peer] = cleanName(msg.name, "玩家");
      room.scores[conn.peer] = 0;
      if (room.phase === "lobby") pushLobby();
      else sendSnapshot(conn);
      return;
    }
    if (!room.conns[conn.peer]) return;
    if (msg.t === "guess") handleGuess(conn.peer, msg.text, conn);
    if (msg.t === "giveup") handleGiveUp(conn.peer);
  }

  function onHostMessage(msg) {
    if (!room || room.role !== "guest" || !msg) return;
    if (msg.t === "full") {
      abortRoom("這間房間已滿。");
      return;
    }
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
    renderMembers(scoreView("host"));
    eachGuest(function (conn) {
      conn.send({
        t: "lobby",
        members: scoreView(conn.peer),
        code: room.code,
        modeLabel: MODES[room.mode]
      });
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
    var scores = scoreView("host");
    enterQuestion(room.initials, scores, MODES[room.mode]);
    eachGuest(function (conn) {
      conn.send({
        t: "question",
        initials: room.initials,
        scores: scoreView(conn.peer),
        modeLabel: MODES[room.mode]
      });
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
    if (room.role === "host") handleGuess("host", text, null);
    else if (room.conn) room.conn.send({ t: "guess", text: text });
  }

  function giveUp() {
    if (!room || giveupBtn.disabled) return;
    if (room.role === "host") handleGiveUp("host");
    else if (room.conn) room.conn.send({ t: "giveup" });
  }

  function handleGuess(playerId, text, conn) {
    if (!room || room.phase !== "play" || room.locked || room.gaveUp[playerId]) return;
    var result = Game.judge(text, room.initials, room.pool, prepared);
    if (result.type === "empty") return;
    if (result.type !== "correct") {
      var message = result.type === "unknown" ? "查無此球員(請檢查拼字是否正確)" : "錯誤 再接再厲";
      tell(playerId, conn, { t: "reject", message: message });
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
    tell(playerId, room.conns[playerId], { t: "wait", message: "你已放棄，這一題還能由其他人搶答。" });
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
    showOutcome(Object.assign({ scores: scoreView("host") }, payload), true);
    eachGuest(function (conn) {
      conn.send(Object.assign({
        scores: scoreView(conn.peer),
        youWon: payload.winnerId === conn.peer,
        modeLabel: MODES[room.mode],
        initials: room.initials
      }, payload));
    });
  }

  function tell(playerId, conn, payload) {
    if (playerId === "host") {
      if (payload.t === "reject") showError(payload.message);
      if (payload.t === "wait") {
        guessInput.disabled = true;
        giveupBtn.disabled = true;
        setStatus(payload.message);
      }
      return;
    }
    if (conn) conn.send(payload);
  }

  function sendSnapshot(conn) {
    if (room.phase !== "play") {
      conn.send({ t: "lobby", members: scoreView(conn.peer), code: room.code, modeLabel: MODES[room.mode] });
      return;
    }
    if (room.locked && room.lastResult) {
      conn.send(Object.assign({
        scores: scoreView(conn.peer),
        initials: room.initials,
        modeLabel: MODES[room.mode],
        youWon: room.lastResult.winnerId === conn.peer
      }, room.lastResult));
      return;
    }
    conn.send({
      t: "question",
      initials: room.initials,
      scores: scoreView(conn.peer),
      modeLabel: MODES[room.mode]
    });
  }

  function removeGuest(id) {
    if (!room || !room.conns[id]) return;
    delete room.conns[id];
    delete room.names[id];
    delete room.scores[id];
    delete room.gaveUp[id];
    if (room.phase === "lobby") pushLobby();
    else {
      renderScores(scoreView("host"));
      eachGuest(function (conn) { conn.send({ t: "scores", scores: scoreView(conn.peer) }); });
      if (!room.locked && allGaveUp()) reveal();
    }
  }

  function allGaveUp() {
    return playerIds().every(function (id) { return room.gaveUp[id]; });
  }

  function playerIds() {
    return ["host"].concat(Object.keys(room.conns));
  }

  function eachGuest(fn) {
    Object.keys(room.conns).forEach(function (id) { fn(room.conns[id]); });
  }

  function scoreView(selfId) {
    return playerIds().map(function (id) {
      return {
        name: room.names[id] || "玩家",
        score: room.scores[id] || 0,
        you: id === selfId
      };
    });
  }

  function renderMembers(rows) {
    var list = document.getElementById("room-members");
    list.innerHTML = "";
    rows.forEach(function (row) {
      var item = document.createElement("li");
      item.textContent = row.you ? row.name + "（你）" : row.name;
      list.appendChild(item);
    });
  }

  function renderScores(rows) {
    var board = document.getElementById("scoreboard");
    board.innerHTML = "";
    rows.forEach(function (row) {
      var pill = document.createElement("div");
      pill.className = "score-pill" + (row.you ? " is-you" : "");
      var name = document.createElement("span");
      name.textContent = row.you ? row.name + "（你）" : row.name;
      var score = document.createElement("b");
      score.textContent = String(row.score);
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
      var mine = isHost ? payload.winnerId === "host" : !!payload.youWon;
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
})();
