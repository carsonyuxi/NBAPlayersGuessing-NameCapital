(function () {
  var MODES = {
    active: "現役",
    hof: "名人堂",
    all: "全部"
  };

  var players = Game.prepare(PLAYERS);
  var state = {
    mode: null,
    pool: [],
    current: null,
    locked: false
  };

  var homeScreen = document.getElementById("screen-home");
  var gameScreen = document.getElementById("screen-game");
  var homeBtn = document.getElementById("home-btn");
  var modeLabel = document.getElementById("mode-label");
  var letterPair = document.getElementById("letter-pair");
  var form = document.getElementById("guess-form");
  var input = document.getElementById("guess");
  var giveupBtn = document.getElementById("giveup");
  var modal = document.getElementById("modal");
  var modalCard = document.getElementById("modal-card");
  var modalBody = document.getElementById("modal-body");

  document.querySelectorAll("[data-count]").forEach(function (node) {
    var mode = node.getAttribute("data-count");
    node.textContent = "共 " + Game.poolFor(mode, players).length + " 人";
  });

  document.querySelectorAll("[data-mode]").forEach(function (button) {
    button.addEventListener("click", function () {
      start(button.getAttribute("data-mode"));
    });
  });

  homeBtn.addEventListener("click", showHome);
  form.addEventListener("submit", function (event) {
    event.preventDefault();
    submitGuess();
  });
  giveupBtn.addEventListener("click", giveUp);
  modal.addEventListener("click", function (event) {
    if (event.target === modal && modal.dataset.kind === "error") closeError();
  });
  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape" && !modal.hidden && modal.dataset.kind === "error") {
      closeError();
    }
  });

  function start(mode) {
    state.mode = mode;
    state.pool = Game.poolFor(mode, players);
    state.current = null;
    homeScreen.hidden = true;
    gameScreen.hidden = false;
    homeBtn.hidden = false;
    modeLabel.textContent = MODES[mode];
    nextQuestion();
  }

  function showHome() {
    closeModal();
    state.locked = false;
    homeScreen.hidden = false;
    gameScreen.hidden = true;
    var onlineScreen = document.getElementById("screen-online");
    if (onlineScreen) onlineScreen.hidden = true;
    homeBtn.hidden = true;
    input.value = "";
    if (window.OnlineRoom) window.OnlineRoom.leave();
  }

  function nextQuestion() {
    closeModal();
    var next = pickPlayer(state.pool, state.current);
    state.current = next;
    state.locked = false;
    renderLetters(next.initials);
    input.value = "";
    input.disabled = false;
    giveupBtn.disabled = false;
    input.focus();
  }

  function pickPlayer(pool, previous) {
    if (pool.length === 1) return pool[0];
    var choice = pool[Math.floor(Math.random() * pool.length)];
    var guard = 0;
    while (previous && choice.name === previous.name && guard < 8) {
      choice = pool[Math.floor(Math.random() * pool.length)];
      guard += 1;
    }
    return choice;
  }

  function renderLetters(initials) {
    letterPair.innerHTML = "";
    letterPair.setAttribute("aria-label", "名的字首 " + initials[0] + "，姓的字首 " + initials[1]);
    [
      { glyph: initials[0], pos: "名" },
      { glyph: initials[1], pos: "姓" }
    ].forEach(function (item) {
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
      letterPair.appendChild(col);
    });
  }

  function submitGuess() {
    if (state.locked) return;
    var result = Game.judge(input.value, state.current.initials, state.pool, players);
    if (result.type === "empty") return;
    if (result.type === "unknown") {
      openError("查無此球員(請檢查拼字是否正確)");
      return;
    }
    if (result.type === "wrong") {
      openError("錯誤 再接再厲");
      return;
    }
    state.locked = true;
    input.disabled = true;
    giveupBtn.disabled = true;
    openAnswer({
      kind: "correct",
      kicker: "答對了",
      title: result.player.name,
      listLabel: "其他也符合這個題目答案的球員",
      names: Game.matches(state.pool, state.current.initials, result.player.name).map(function (p) {
        return p.name;
      }),
      emptyText: "沒有其他符合的球員"
    });
  }

  function giveUp() {
    if (state.locked) return;
    state.locked = true;
    input.disabled = true;
    giveupBtn.disabled = true;
    openAnswer({
      kind: "giveup",
      kicker: "已放棄",
      title: "符合答案的球員",
      listLabel: "",
      names: Game.matches(state.pool, state.current.initials).map(function (p) {
        return p.name;
      }),
      emptyText: ""
    });
  }

  function openError(message) {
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
    showModal();
    button.focus();
  }

  function openAnswer(options) {
    modal.dataset.kind = options.kind;
    modalBody.innerHTML = "";

    var kicker = document.createElement("p");
    kicker.className = "modal-kicker";
    kicker.textContent = options.kicker;

    var title = document.createElement("h2");
    title.className = "modal-name";
    title.textContent = options.title;

    var rule = document.createElement("hr");
    rule.className = "modal-rule";

    modalBody.appendChild(kicker);
    modalBody.appendChild(title);
    modalBody.appendChild(rule);

    if (options.listLabel) {
      var label = document.createElement("p");
      label.className = "modal-sub";
      label.textContent = options.listLabel;
      modalBody.appendChild(label);
    }

    if (options.names.length) {
      var list = document.createElement("ul");
      list.className = "answer-list";
      options.names.forEach(function (name) {
        var item = document.createElement("li");
        item.textContent = name;
        list.appendChild(item);
      });
      modalBody.appendChild(list);
    } else if (options.emptyText) {
      var empty = document.createElement("p");
      empty.className = "modal-empty";
      empty.textContent = options.emptyText;
      modalBody.appendChild(empty);
    }

    var next = document.createElement("button");
    next.type = "button";
    next.className = "btn btn-next";
    next.textContent = "下一題";
    next.addEventListener("click", nextQuestion);
    modalBody.appendChild(next);
    showModal();
    next.focus();
  }

  function showModal() {
    modal.hidden = false;
    document.body.classList.add("modal-open");
  }

  function closeModal() {
    modal.hidden = true;
    modal.dataset.kind = "";
    modalBody.innerHTML = "";
    document.body.classList.remove("modal-open");
  }

  function closeError() {
    closeModal();
    input.focus();
    input.select();
  }
})();
