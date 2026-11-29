/* 名字比對：大小寫、空格、句點、撇號、連字號不影響；Jr. / II 這類後綴用來區分同名父子。 */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.Game = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  function normalize(raw) {
    return String(raw || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/['’‘.]/g, "")
      .replace(/[-‐‑‒–—]/g, " ")
      .replace(/[^a-z\s]/g, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  function stripTrailingSuffix(key) {
    return key.replace(/\s+(jr|sr|ii|iii|iv|v)$/g, "").trim();
  }

  function initialsOf(name) {
    var cleaned = String(name)
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/['’‘.]/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .replace(/\s+(Jr|Sr|II|III|IV|V)$/i, "")
      .trim();
    var parts = cleaned.split(" ").filter(Boolean);
    if (parts.length < 2) return "";
    function letter(word) {
      var match = word.match(/[A-Za-z]/);
      return match ? match[0].toUpperCase() : "";
    }
    return letter(parts[0]) + letter(parts[parts.length - 1]);
  }

  function prepare(rawList) {
    var players = rawList.map(function (p) {
      var keys = new Set(
        [normalize(p.name)].concat((p.aliases || []).map(normalize)).filter(Boolean)
      );
      return {
        name: p.name,
        active: !!p.active,
        hof: !!p.hof,
        initials: initialsOf(p.name),
        keys: keys
      };
    });

    var keyOwner = new Map();
    players.forEach(function (p) {
      p.keys.forEach(function (key) {
        if (!keyOwner.has(key)) keyOwner.set(key, []);
        keyOwner.get(key).push(p.name);
      });
    });

    var claimants = new Map();
    players.forEach(function (p) {
      p.keys.forEach(function (key) {
        var shortKey = stripTrailingSuffix(key);
        if (shortKey && shortKey !== key) {
          if (!claimants.has(shortKey)) claimants.set(shortKey, new Set());
          claimants.get(shortKey).add(p);
        }
      });
    });

    claimants.forEach(function (owners, shortKey) {
      if (owners.size === 1 && !keyOwner.has(shortKey)) {
        owners.forEach(function (p) {
          p.keys.add(shortKey);
        });
      }
    });

    return players;
  }

  function poolFor(mode, players) {
    var list = players.filter(function (p) { return p.initials && p.initials.length === 2; });
    if (mode === "active") return list.filter(function (p) { return p.active; });
    if (mode === "hof") return list.filter(function (p) { return p.hof; });
    return list;
  }

  function findByKey(list, key) {
    for (var i = 0; i < list.length; i++) {
      if (list[i].keys.has(key)) return list[i];
    }
    return null;
  }

  function judge(input, puzzleInitials, pool, allPlayers) {
    var key = normalize(input);
    if (!key) return { type: "empty" };
    var known = findByKey(allPlayers || pool, key);
    if (!known) return { type: "unknown" };
    var inPool = findByKey(pool, key);
    if (inPool && inPool.initials === puzzleInitials) return { type: "correct", player: inPool };
    return { type: "wrong" };
  }

  function matches(pool, initials, exceptName) {
    return pool
      .filter(function (p) {
        return p.initials === initials && p.name !== exceptName;
      })
      .sort(function (a, b) {
        return a.name.localeCompare(b.name, "en");
      });
  }

  return {
    normalize: normalize,
    initialsOf: initialsOf,
    prepare: prepare,
    poolFor: poolFor,
    judge: judge,
    matches: matches
  };
});
