(function () {
  "use strict";

  var globalScope = typeof GameGlobal !== "undefined" ? GameGlobal :
    typeof window !== "undefined" ? window :
    typeof self !== "undefined" ? self :
    typeof global !== "undefined" ? global : this;
  var ttApi = typeof tt !== "undefined" ? tt : null;

  var GAME_NAME = "Meme Beat Ball";
  var STAGE_WIDTH = 450;
  var STAGE_HEIGHT = 720;
  var LANES = [-1, 0, 1];
  var LANE_LABELS = ["左", "中", "右"];
  var BASE_SPEED = 11.2;
  var MAX_SPEED = 28;
  var DRAW_DISTANCE = 88;
  var HIT_WINDOW = 1.45;
  var MISS_WINDOW = 1.15;
  var TILE_BASE_GAP = 7.7;
  var TILE_MIN_GAP = 4.7;
  var MAX_REVIVE_COUNT = 2;
  var PROTECT_MS = 3000;
  var REWARD_VIDEO_AD_TYPE = 1;
  var REWARD_VIDEO_STATUS_REWARDED = 4;
  var REWARD_AD_TIMEOUT_MS = 120000;

  // 与 MemePlay 项目保持同一 CloudBase 排行榜接口；通过独立 channel 隔离榜单。
  var LEADERBOARD_URL = "https://poloball-analytics-d1cgr97b043f9-1431279216.ap-shanghai.app.tcloudbase.com/game/leaderboard";
  var LEADERBOARD_CHANNEL = "MemeBeatBall";
  var LEADERBOARD_TITLE = "Meme Beat Ball 排行榜";
  var LEADERBOARD_TOP_LIMIT = 50;
  var STORAGE_PREFIX = "jiezou-gengqiu";
  var PLAYER_ID_KEY = STORAGE_PREFIX + "-leaderboard-player-id";
  var NICKNAME_KEY = STORAGE_PREFIX + "-leaderboard-nickname";
  var BEST_DISTANCE_KEY = STORAGE_PREFIX + "-best-distance";
  var LAST_SUBMITTED_SCORE_KEY = STORAGE_PREFIX + "-leaderboard-submitted-distance";
  var NICKNAME_MAX_LENGTH = 10;
  var SENSITIVE_WORDS = [
    "广告", "代充", "卖号", "买号", "外挂", "脚本", "色情", "暴力", "赌博", "毒品", "诈骗", "二维码",
    "官方", "客服", "管理员", "admin", "fuck", "shit"
  ];

  var canvas = document.getElementById("game-canvas");
  var ctx = canvas.getContext("2d", { alpha: false });
  var bootTip = document.getElementById("boot-tip");
  var nicknamePanel = document.getElementById("nickname-panel");
  var nicknameInput = document.getElementById("nickname-input");
  var nicknameMessage = document.getElementById("nickname-message");
  var nicknameCancel = document.getElementById("nickname-cancel");
  var nicknameSave = document.getElementById("nickname-save");

  var dpr = 1;
  var viewWidth = 0;
  var viewHeight = 0;
  var stageScale = 1;
  var stageOffsetX = 0;
  var stageOffsetY = 0;

  var mode = "home";
  var lastTime = 0;
  var nowMs = 0;
  var rngSeed = (Date.now() ^ Math.floor(Math.random() * 99999999)) >>> 0;
  var particles = [];
  var floatTexts = [];
  var bgDots = [];
  var buttons = {};
  var pointer = {
    active: false,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
    downTime: 0,
    moved: false
  };

  var state = createInitialRunState();
  var leaderboard = {
    status: "idle",
    message: "",
    error: "",
    list: [],
    scrollY: 0,
    dragActive: false,
    dragStartY: 0,
    dragStartScrollY: 0,
    lastLoadedAt: 0,
    submitPromise: null,
    lastSubmittedScore: readNumberStorage(LAST_SUBMITTED_SCORE_KEY, 0)
  };

  function createInitialRunState() {
    return {
      distance: 0,
      visualDistance: 0,
      speed: BASE_SPEED,
      score: 0,
      combo: 0,
      maxCombo: 0,
      currentLane: 1,
      targetLane: 1,
      laneVisual: 1,
      tiles: [],
      nextTileZ: 8,
      lastTileLane: 1,
      reviveCount: 0,
      protectUntil: 0,
      failedTile: null,
      adBusy: false,
      adMessage: "",
      runStartedAt: 0,
      justRecord: false,
      pulse: 0,
      beat: 0
    };
  }

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function easeOutCubic(t) {
    return 1 - Math.pow(1 - clamp(t, 0, 1), 3);
  }

  function random() {
    rngSeed = (1664525 * rngSeed + 1013904223) >>> 0;
    return rngSeed / 4294967296;
  }

  function readStorage(key) {
    try {
      if (globalScope && globalScope.localStorage) {
        return globalScope.localStorage.getItem(key);
      }
    } catch (error) {}
    return null;
  }

  function writeStorage(key, value) {
    try {
      if (globalScope && globalScope.localStorage) {
        globalScope.localStorage.setItem(key, String(value));
      }
    } catch (error) {}
  }

  function readNumberStorage(key, fallbackValue) {
    var n = Number(readStorage(key));
    return Number.isFinite(n) ? n : fallbackValue;
  }

  function getBestDistance() {
    return Math.max(0, Math.floor(readNumberStorage(BEST_DISTANCE_KEY, 0)));
  }

  function setBestDistance(value) {
    writeStorage(BEST_DISTANCE_KEY, Math.max(0, Math.floor(value)));
  }

  function getOrCreatePlayerId() {
    var id = readStorage(PLAYER_ID_KEY);
    if (id) return id;
    id = "jzgq_" + Date.now().toString(36) + "_" + Math.floor(Math.random() * 0xffffffff).toString(36);
    writeStorage(PLAYER_ID_KEY, id);
    return id;
  }

  function normalizeNickname(value) {
    value = String(value || "").replace(/[\r\n\t]/g, " ").replace(/\s+/g, " ").trim();
    if (value.length > NICKNAME_MAX_LENGTH) value = value.slice(0, NICKNAME_MAX_LENGTH);
    return value;
  }

  function getOrCreateNickname() {
    var nickname = normalizeNickname(readStorage(NICKNAME_KEY));
    if (nickname) return nickname;
    nickname = "梗球玩家" + String(Math.floor(1000 + Math.random() * 9000));
    writeStorage(NICKNAME_KEY, nickname);
    return nickname;
  }

  function validateNickname(value) {
    var name = normalizeNickname(value);
    var lower = name.toLowerCase();
    if (!name) return { ok: false, message: "名字不能为空" };
    if (name.length > NICKNAME_MAX_LENGTH) return { ok: false, message: "名字最多 10 个字" };
    for (var i = 0; i < SENSITIVE_WORDS.length; i += 1) {
      if (lower.indexOf(SENSITIVE_WORDS[i].toLowerCase()) >= 0) {
        return { ok: false, message: "名字包含不合适内容" };
      }
    }
    return { ok: true, value: name };
  }

  function safeNickname(value) {
    var name = normalizeNickname(value);
    if (!name) return "匿名玩家";
    return name.replace(/[<>]/g, "");
  }

  function formatDistance(value) {
    return Math.max(0, Math.floor(Number(value) || 0)) + "m";
  }

  function resize() {
    viewWidth = Math.max(1, window.innerWidth || document.documentElement.clientWidth || STAGE_WIDTH);
    viewHeight = Math.max(1, window.innerHeight || document.documentElement.clientHeight || STAGE_HEIGHT);
    dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
    canvas.width = Math.floor(viewWidth * dpr);
    canvas.height = Math.floor(viewHeight * dpr);
    canvas.style.width = viewWidth + "px";
    canvas.style.height = viewHeight + "px";
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    stageScale = Math.min(viewWidth / STAGE_WIDTH, viewHeight / STAGE_HEIGHT);
    stageOffsetX = (viewWidth - STAGE_WIDTH * stageScale) * 0.5;
    stageOffsetY = (viewHeight - STAGE_HEIGHT * stageScale) * 0.5;
  }

  function screenToStage(x, y) {
    return {
      x: clamp((x - stageOffsetX) / stageScale, 0, STAGE_WIDTH),
      y: clamp((y - stageOffsetY) / stageScale, 0, STAGE_HEIGHT)
    };
  }

  function isPointInRect(point, rect) {
    return point.x >= rect.x && point.x <= rect.x + rect.w && point.y >= rect.y && point.y <= rect.y + rect.h;
  }

  function getLaneX(laneIndex, zRel) {
    var t = clamp(1 - zRel / DRAW_DISTANCE, 0, 1);
    var roadHalf = lerp(36, 176, Math.pow(t, 0.82));
    return STAGE_WIDTH * 0.5 + (Number(laneIndex) - 1) * roadHalf * 0.56;
  }

  function getPerspectiveY(zRel) {
    var t = clamp(1 - zRel / DRAW_DISTANCE, 0, 1);
    return lerp(132, 604, Math.pow(t, 1.22));
  }

  function getPerspectiveScale(zRel) {
    var t = clamp(1 - zRel / DRAW_DISTANCE, 0, 1);
    return lerp(0.18, 1.12, Math.pow(t, 1.08));
  }

  function getCurrentGap() {
    return Math.max(TILE_MIN_GAP, TILE_BASE_GAP - state.distance / 620);
  }

  function getCurrentSpeed() {
    return Math.min(MAX_SPEED, BASE_SPEED + state.distance / 135);
  }

  function chooseNextLane() {
    var distance = state.distance;
    var lane = state.lastTileLane;
    var roll = random();
    if (distance < 100) {
      if (roll < 0.48) return lane;
      return clamp(lane + (random() < 0.5 ? -1 : 1), 0, 2);
    }
    if (distance < 360) {
      var delta = random() < 0.65 ? (random() < 0.5 ? -1 : 1) : 0;
      return clamp(lane + delta, 0, 2);
    }
    if (distance < 900) {
      if (roll < 0.18) return lane;
      if (roll < 0.78) return clamp(lane + (random() < 0.5 ? -1 : 1), 0, 2);
      return 2 - lane;
    }
    if (roll < 0.1) return lane;
    return Math.floor(random() * 3);
  }

  function getTileKind(distance) {
    if (distance > 420 && random() < 0.1) return "gold";
    if (distance > 820 && random() < 0.08) return "perfect";
    return "normal";
  }

  function spawnTilesAhead() {
    while (state.nextTileZ < state.distance + DRAW_DISTANCE) {
      var lane = chooseNextLane();
      var gap = getCurrentGap();
      var z = state.nextTileZ;
      state.tiles.push({
        id: "tile_" + z.toFixed(2) + "_" + lane,
        z: z,
        lane: lane,
        kind: getTileKind(z),
        hit: false,
        judged: false,
        bornAt: nowMs,
        pulseSeed: random() * Math.PI * 2
      });
      state.lastTileLane = lane;
      state.nextTileZ += gap;
    }
  }

  function resetRun() {
    state = createInitialRunState();
    state.runStartedAt = nowMs || Date.now();
    spawnTilesAhead();
    mode = "playing";
    hideNicknamePanel();
    if (bootTip) bootTip.style.display = "none";
  }

  function endRun(failedTile) {
    if (mode !== "playing") return;
    mode = "gameover";
    state.failedTile = failedTile || null;
    state.adBusy = false;
    state.adMessage = "";
    state.justRecord = state.distance > getBestDistance();
    if (state.justRecord) {
      setBestDistance(state.distance);
      submitLeaderboardScoreIfNeeded(false).catch(function () {});
    }
    addFloatText("掉下去了！", STAGE_WIDTH / 2, 342, "#ff5f8f", 28);
  }

  function reviveRun() {
    if (!state.failedTile) return;
    state.reviveCount += 1;
    state.combo = 0;
    state.protectUntil = nowMs + PROTECT_MS;
    state.currentLane = state.failedTile.lane;
    state.targetLane = state.failedTile.lane;
    state.laneVisual = state.failedTile.lane;
    state.distance = Math.max(0, state.failedTile.z - 0.2);
    state.failedTile.hit = true;
    state.failedTile.judged = true;
    state.adBusy = false;
    state.adMessage = "续命成功，3 秒保护！";
    mode = "playing";
    spawnTilesAhead();
    addFloatText("继续跑！", STAGE_WIDTH / 2, 310, "#67e8f9", 30);
  }

  function hitTile(tile) {
    tile.hit = true;
    tile.judged = true;
    state.combo += 1;
    state.maxCombo = Math.max(state.maxCombo, state.combo);
    var bonus = tile.kind === "gold" ? 240 : tile.kind === "perfect" ? 180 : 100;
    state.score += bonus + Math.floor(state.combo * 3.5);
    state.pulse = 1;
    var zRel = tile.z - state.distance;
    var x = getLaneX(tile.lane, Math.max(0, zRel));
    var y = getPerspectiveY(Math.max(0, zRel));
    burstParticles(x, y, tile.kind === "gold" ? "#fff23b" : "#33f7ff", tile.kind === "perfect" ? 18 : 12);
    if (state.combo > 0 && state.combo % 10 === 0) {
      addFloatText(state.combo + " 连击", STAGE_WIDTH / 2, 212, "#fff23b", 24);
    }
  }

  function updatePlaying(dt) {
    var protect = nowMs < state.protectUntil;
    state.speed = getCurrentSpeed();
    state.distance += state.speed * dt;
    state.visualDistance = lerp(state.visualDistance, state.distance, 0.22);
    state.laneVisual = lerp(state.laneVisual, state.targetLane, 1 - Math.pow(0.0001, dt));
    state.beat += dt * (1.85 + state.speed * 0.05);
    state.pulse = Math.max(0, state.pulse - dt * 4);
    spawnTilesAhead();

    for (var i = 0; i < state.tiles.length; i += 1) {
      var tile = state.tiles[i];
      if (tile.judged) continue;
      var diff = tile.z - state.distance;
      if (Math.abs(diff) <= HIT_WINDOW && state.currentLane === tile.lane) {
        hitTile(tile);
        continue;
      }
      if (diff < -MISS_WINDOW) {
        if (protect) {
          tile.judged = true;
          tile.hit = true;
          state.combo = 0;
        } else {
          state.combo = 0;
          endRun(tile);
          return;
        }
      }
    }

    var keepFrom = state.distance - 14;
    if (state.tiles.length > 0 && state.tiles[0].z < keepFrom) {
      state.tiles = state.tiles.filter(function (tile) { return tile.z >= keepFrom; });
    }
  }

  function burstParticles(x, y, color, count) {
    for (var i = 0; i < count; i += 1) {
      var angle = random() * Math.PI * 2;
      var speed = 60 + random() * 180;
      particles.push({
        x: x,
        y: y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 50,
        life: 0.38 + random() * 0.34,
        age: 0,
        size: 3 + random() * 5,
        color: color
      });
    }
  }

  function addFloatText(text, x, y, color, size) {
    floatTexts.push({ text: text, x: x, y: y, color: color, size: size, age: 0, life: 1.15 });
  }

  function updateEffects(dt) {
    for (var i = particles.length - 1; i >= 0; i -= 1) {
      var p = particles[i];
      p.age += dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 420 * dt;
      if (p.age >= p.life) particles.splice(i, 1);
    }
    for (var j = floatTexts.length - 1; j >= 0; j -= 1) {
      var f = floatTexts[j];
      f.age += dt;
      f.y -= 44 * dt;
      if (f.age >= f.life) floatTexts.splice(j, 1);
    }
  }

  function update(dt) {
    updateEffects(dt);
    if (mode === "playing") updatePlaying(dt);
  }

  function setButton(name, x, y, w, h, label, action) {
    buttons[name] = { x: x, y: y, w: w, h: h, label: label, action: action };
    return buttons[name];
  }

  function clearButtons() {
    buttons = {};
  }

  function drawText(text, x, y, font, fill, stroke, lineWidth, align) {
    ctx.save();
    ctx.font = font;
    ctx.textAlign = align || "left";
    ctx.textBaseline = "middle";
    if (stroke && lineWidth) {
      ctx.lineWidth = lineWidth;
      ctx.lineJoin = "round";
      ctx.strokeStyle = stroke;
      ctx.strokeText(text, x, y);
    }
    ctx.fillStyle = fill;
    ctx.fillText(text, x, y);
    ctx.restore();
  }

  function roundRectPath(x, y, w, h, r) {
    r = Math.min(r, w * 0.5, h * 0.5);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function fillRoundRect(x, y, w, h, r, fill) {
    ctx.save();
    roundRectPath(x, y, w, h, r);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.restore();
  }

  function strokeRoundRect(x, y, w, h, r, stroke, lineWidth) {
    ctx.save();
    roundRectPath(x, y, w, h, r);
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth || 1;
    ctx.stroke();
    ctx.restore();
  }

  function drawGradientBackground() {
    var g = ctx.createLinearGradient(0, 0, 0, STAGE_HEIGHT);
    g.addColorStop(0, "#09032b");
    g.addColorStop(0.45, "#101c52");
    g.addColorStop(1, "#04040d");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, STAGE_WIDTH, STAGE_HEIGHT);

    ctx.save();
    ctx.globalAlpha = 0.28;
    for (var i = 0; i < bgDots.length; i += 1) {
      var dot = bgDots[i];
      var y = (dot.y + state.visualDistance * dot.speed) % STAGE_HEIGHT;
      ctx.fillStyle = dot.color;
      ctx.beginPath();
      ctx.arc(dot.x, y, dot.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    var radial = ctx.createRadialGradient(STAGE_WIDTH / 2, 190, 16, STAGE_WIDTH / 2, 220, 360);
    radial.addColorStop(0, "rgba(255, 79, 216, 0.28)");
    radial.addColorStop(0.55, "rgba(35, 247, 255, 0.10)");
    radial.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = radial;
    ctx.fillRect(0, 0, STAGE_WIDTH, STAGE_HEIGHT);
  }

  function drawRoad() {
    var horizonY = 128;
    var bottomY = 642;
    var leftTop = STAGE_WIDTH / 2 - 42;
    var rightTop = STAGE_WIDTH / 2 + 42;
    var leftBottom = 54;
    var rightBottom = STAGE_WIDTH - 54;

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(leftTop, horizonY);
    ctx.lineTo(rightTop, horizonY);
    ctx.lineTo(rightBottom, bottomY);
    ctx.lineTo(leftBottom, bottomY);
    ctx.closePath();
    var roadG = ctx.createLinearGradient(0, horizonY, 0, bottomY);
    roadG.addColorStop(0, "rgba(56, 26, 116, 0.50)");
    roadG.addColorStop(0.55, "rgba(10, 23, 72, 0.76)");
    roadG.addColorStop(1, "rgba(5, 7, 20, 0.92)");
    ctx.fillStyle = roadG;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = "rgba(103, 232, 249, 0.42)";
    ctx.stroke();

    for (var laneLine = 1; laneLine <= 2; laneLine += 1) {
      var p = laneLine / 3;
      ctx.beginPath();
      ctx.moveTo(lerp(leftTop, rightTop, p), horizonY);
      ctx.lineTo(lerp(leftBottom, rightBottom, p), bottomY);
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = "rgba(255,255,255,0.16)";
      ctx.stroke();
    }

    for (var z = 0; z < DRAW_DISTANCE; z += 7.8) {
      var zr = (z + (state.visualDistance % 7.8));
      var y = getPerspectiveY(zr);
      var t = clamp(1 - zr / DRAW_DISTANCE, 0, 1);
      var w = lerp(68, 344, Math.pow(t, 0.84));
      ctx.beginPath();
      ctx.moveTo(STAGE_WIDTH / 2 - w / 2, y);
      ctx.lineTo(STAGE_WIDTH / 2 + w / 2, y);
      ctx.lineWidth = lerp(0.5, 2.5, t);
      ctx.strokeStyle = "rgba(255,255,255," + lerp(0.03, 0.18, t).toFixed(3) + ")";
      ctx.stroke();
    }

    ctx.restore();
  }

  function drawTile(tile) {
    var zRel = tile.z - state.visualDistance;
    if (zRel < -4 || zRel > DRAW_DISTANCE) return;
    var x = getLaneX(tile.lane, zRel);
    var y = getPerspectiveY(zRel);
    var s = getPerspectiveScale(zRel);
    var w = 70 * s;
    var h = 30 * s;
    var pulse = Math.sin(nowMs / 130 + tile.pulseSeed) * 0.08 + 1;
    var fill = tile.kind === "gold" ? "#fff23b" : tile.kind === "perfect" ? "#ff4fd8" : "#23f7ff";
    var glow = tile.kind === "gold" ? "rgba(255,242,59,0.68)" : tile.kind === "perfect" ? "rgba(255,79,216,0.62)" : "rgba(35,247,255,0.58)";
    if (tile.hit) {
      fill = "rgba(255,255,255,0.18)";
      glow = "rgba(255,255,255,0.12)";
    }
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(pulse, pulse);
    ctx.shadowBlur = 22 * s;
    ctx.shadowColor = glow;
    roundRectPath(-w / 2, -h / 2, w, h, 8 * s);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.lineWidth = 2 * s;
    ctx.strokeStyle = "rgba(255,255,255,0.75)";
    ctx.stroke();
    if (!tile.hit && tile.kind !== "normal" && s > 0.35) {
      drawText(tile.kind === "gold" ? "梗" : "P", 0, 1 * s, "900 " + Math.floor(19 * s) + "px sans-serif", "#111", null, 0, "center");
    }
    ctx.restore();
  }

  function drawTiles() {
    var sorted = state.tiles.slice().sort(function (a, b) { return b.z - a.z; });
    for (var i = 0; i < sorted.length; i += 1) drawTile(sorted[i]);
  }

  function drawBall() {
    var ballZ = 0;
    var x = getLaneX(state.laneVisual, ballZ);
    var y = 600;
    var radius = 25 + state.pulse * 4;
    var protect = nowMs < state.protectUntil;
    ctx.save();
    ctx.globalAlpha = protect && Math.floor(nowMs / 100) % 2 === 0 ? 0.78 : 1;
    ctx.shadowBlur = protect ? 28 : 22;
    ctx.shadowColor = protect ? "#fff23b" : "#23f7ff";
    var g = ctx.createRadialGradient(x - 8, y - 10, 3, x, y, radius);
    g.addColorStop(0, "#ffffff");
    g.addColorStop(0.25, protect ? "#fff23b" : "#67e8f9");
    g.addColorStop(1, "#8d20ff");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.lineWidth = 4;
    ctx.strokeStyle = "rgba(255,255,255,0.86)";
    ctx.stroke();

    ctx.globalAlpha = 0.38;
    ctx.fillStyle = "#23f7ff";
    ctx.beginPath();
    ctx.ellipse(x, y + radius + 10, radius * 1.35, 8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawParticles() {
    ctx.save();
    for (var i = 0; i < particles.length; i += 1) {
      var p = particles[i];
      var alpha = 1 - p.age / p.life;
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * alpha, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawFloatTexts() {
    ctx.save();
    for (var i = 0; i < floatTexts.length; i += 1) {
      var f = floatTexts[i];
      var alpha = 1 - f.age / f.life;
      ctx.globalAlpha = alpha;
      drawText(f.text, f.x, f.y, "900 " + f.size + "px sans-serif", f.color, "#000", 5, "center");
    }
    ctx.restore();
  }

  function drawGameButton(rect, label, from, to, fontSize) {
    ctx.save();
    var g = ctx.createLinearGradient(rect.x, rect.y, rect.x, rect.y + rect.h);
    g.addColorStop(0, from || "#ff4fd8");
    g.addColorStop(1, to || "#8d20ff");
    ctx.shadowBlur = 18;
    ctx.shadowColor = "rgba(255,79,216,0.38)";
    fillRoundRect(rect.x, rect.y, rect.w, rect.h, rect.h / 2, g);
    ctx.shadowBlur = 0;
    strokeRoundRect(rect.x + 1, rect.y + 1, rect.w - 2, rect.h - 2, rect.h / 2, "rgba(255,255,255,0.36)", 2);
    drawText(label, rect.x + rect.w / 2, rect.y + rect.h / 2 + 1, "900 " + (fontSize || 20) + "px sans-serif", "#fff", "#111", 4, "center");
    ctx.restore();
  }

  function drawHome() {
    clearButtons();
    drawGradientBackground();
    drawRoad();
    drawTiles();
    drawBall();
    drawParticles();

    var bob = Math.sin(nowMs / 420) * 5;
    drawText(GAME_NAME, STAGE_WIDTH / 2, 118 + bob, "900 50px sans-serif", "#fff23b", "#111", 8, "center");
    drawText("无限踩块 · 跑远上榜", STAGE_WIDTH / 2, 166 + bob, "900 19px sans-serif", "#67e8f9", "#111", 4, "center");

    fillRoundRect(70, 214, 310, 96, 22, "rgba(255,255,255,0.10)");
    strokeRoundRect(70, 214, 310, 96, 22, "rgba(255,255,255,0.22)", 2);
    drawText("历史最远", STAGE_WIDTH / 2, 242, "800 18px sans-serif", "rgba(255,255,255,0.78)", null, 0, "center");
    drawText(formatDistance(getBestDistance()), STAGE_WIDTH / 2, 280, "900 38px sans-serif", "#ffffff", "#111", 5, "center");

    var start = setButton("start", 72, 382, 306, 62, "开始挑战", resetRun);
    var rank = setButton("leaderboard", 72, 462, 146, 50, "排行榜", openLeaderboard);
    var name = setButton("name", 232, 462, 146, 50, "改名字", showNicknamePanel);
    drawGameButton(start, start.label, "#fff23b", "#ff7a18", 24);
    drawGameButton(rank, rank.label, "#23f7ff", "#246bff", 18);
    drawGameButton(name, name.label, "#ff4fd8", "#8d20ff", 18);

    drawText("玩法：左右滑动 / 点左右半屏，踩中发光块，踩空失败", STAGE_WIDTH / 2, 558, "700 14px sans-serif", "rgba(255,255,255,0.72)", "#000", 3, "center");
    drawText("榜单 channel：" + LEADERBOARD_CHANNEL, STAGE_WIDTH / 2, 584, "700 12px sans-serif", "rgba(255,255,255,0.42)", null, 0, "center");
  }

  function drawHUD() {
    ctx.save();
    fillRoundRect(16, 18, 132, 54, 16, "rgba(0,0,0,0.38)");
    drawText(formatDistance(state.distance), 30, 42, "900 26px sans-serif", "#fff", "#000", 4, "left");
    drawText("距离", 30, 64, "700 11px sans-serif", "rgba(255,255,255,0.65)", null, 0, "left");

    fillRoundRect(302, 18, 132, 54, 16, "rgba(0,0,0,0.38)");
    drawText("x" + state.combo, 420, 42, "900 25px sans-serif", state.combo >= 30 ? "#fff23b" : "#fff", "#000", 4, "right");
    drawText("COMBO", 420, 64, "700 11px sans-serif", "rgba(255,255,255,0.65)", null, 0, "right");

    var protectLeft = Math.max(0, state.protectUntil - nowMs);
    if (protectLeft > 0) {
      fillRoundRect(152, 24, 146, 40, 20, "rgba(255,242,59,0.18)");
      strokeRoundRect(152, 24, 146, 40, 20, "rgba(255,242,59,0.58)", 2);
      drawText("保护 " + Math.ceil(protectLeft / 1000) + "s", 225, 45, "900 17px sans-serif", "#fff23b", "#000", 4, "center");
    } else {
      drawText("速度 " + state.speed.toFixed(1), STAGE_WIDTH / 2, 45, "800 15px sans-serif", "rgba(255,255,255,0.62)", "#000", 3, "center");
    }

    drawText("当前轨道：" + LANE_LABELS[state.currentLane], STAGE_WIDTH / 2, 680, "800 14px sans-serif", "rgba(255,255,255,0.52)", "#000", 3, "center");
    ctx.restore();
  }

  function drawPlaying() {
    clearButtons();
    drawGradientBackground();
    drawRoad();
    drawTiles();
    drawBall();
    drawParticles();
    drawFloatTexts();
    drawHUD();
  }

  function drawGameOver() {
    clearButtons();
    drawGradientBackground();
    drawRoad();
    drawTiles();
    drawBall();
    drawParticles();
    drawFloatTexts();

    ctx.save();
    ctx.fillStyle = "rgba(0,0,0,0.54)";
    ctx.fillRect(0, 0, STAGE_WIDTH, STAGE_HEIGHT);
    fillRoundRect(38, 132, 374, 474, 28, "rgba(14, 12, 36, 0.96)");
    strokeRoundRect(38, 132, 374, 474, 28, "rgba(255,255,255,0.22)", 2);
    drawText(state.justRecord ? "新纪录！" : "挑战结束", STAGE_WIDTH / 2, 178, "900 38px sans-serif", state.justRecord ? "#fff23b" : "#ffffff", "#111", 6, "center");

    drawStatCard(68, 224, 142, 68, "本次距离", formatDistance(state.distance));
    drawStatCard(240, 224, 142, 68, "历史最远", formatDistance(getBestDistance()));
    drawStatCard(68, 310, 142, 68, "最高连击", "x" + state.maxCombo);
    drawStatCard(240, 310, 142, 68, "本局分数", String(Math.floor(state.score)));

    var leftRevives = Math.max(0, MAX_REVIVE_COUNT - state.reviveCount);
    var reviveText = state.adBusy ? "广告确认中..." : leftRevives > 0 ? "看广告继续（" + leftRevives + "）" : "续命已用完";
    var revive = setButton("revive", 70, 414, 310, 52, reviveText, onReviveButton);
    var retry = setButton("retry", 70, 482, 146, 48, "再来一局", resetRun);
    var rank = setButton("rankFromOver", 234, 482, 146, 48, "排行榜", openLeaderboard);
    var home = setButton("home", 70, 544, 310, 44, "返回首页", function () { mode = "home"; if (bootTip) bootTip.style.display = "block"; });

    drawGameButton(revive, revive.label, leftRevives > 0 ? "#fff23b" : "#6b6b78", leftRevives > 0 ? "#ff7a18" : "#333344", 19);
    drawGameButton(retry, retry.label, "#23f7ff", "#246bff", 17);
    drawGameButton(rank, rank.label, "#ff4fd8", "#8d20ff", 17);
    drawGameButton(home, home.label, "#4b4b64", "#25263d", 17);

    if (state.adMessage) {
      drawText(state.adMessage, STAGE_WIDTH / 2, 394, "700 13px sans-serif", "#67e8f9", null, 0, "center");
    } else if (leftRevives > 0) {
      drawText("踩空后可续命，距离和分数保留，连击清零", STAGE_WIDTH / 2, 394, "700 13px sans-serif", "rgba(255,255,255,0.62)", null, 0, "center");
    }
    ctx.restore();
  }

  function drawStatCard(x, y, w, h, label, value) {
    fillRoundRect(x, y, w, h, 18, "rgba(255,255,255,0.09)");
    strokeRoundRect(x, y, w, h, 18, "rgba(255,255,255,0.13)", 1);
    drawText(label, x + w / 2, y + 22, "700 13px sans-serif", "rgba(255,255,255,0.62)", null, 0, "center");
    drawText(value, x + w / 2, y + 48, "900 24px sans-serif", "#fff", "#111", 4, "center");
  }

  function drawLeaderboard() {
    clearButtons();
    drawGradientBackground();
    drawRoad();

    fillRoundRect(28, 44, 394, 612, 28, "rgba(8, 8, 24, 0.94)");
    strokeRoundRect(28, 44, 394, 612, 28, "rgba(255,255,255,0.22)", 2);
    drawText(LEADERBOARD_TITLE, 190, 84, "900 28px sans-serif", "#fff23b", "#111", 5, "center");
    drawText("TOP50 · 按最远距离排序", 190, 114, "800 13px sans-serif", "rgba(255,255,255,0.58)", null, 0, "center");

    var close = setButton("rankClose", 370, 62, 34, 34, "×", function () { mode = "home"; if (bootTip) bootTip.style.display = "block"; });
    var refresh = setButton("rankRefresh", 48, 596, 126, 42, "刷新", function () { loadLeaderboard(true); });
    var name = setButton("rankName", 188, 596, 126, 42, "改名字", showNicknamePanel);
    var retry = setButton("rankPlay", 328, 596, 72, 42, "开跑", resetRun);

    drawGameButton(close, close.label, "#4b4b64", "#25263d", 21);
    drawGameButton(refresh, refresh.label, "#23f7ff", "#246bff", 16);
    drawGameButton(name, name.label, "#ff4fd8", "#8d20ff", 16);
    drawGameButton(retry, retry.label, "#fff23b", "#ff7a18", 15);

    drawText("我的名字：" + getOrCreateNickname(), 52, 140, "800 14px sans-serif", "rgba(255,255,255,0.74)", null, 0, "left");
    drawText("我的最远：" + formatDistance(getBestDistance()), 398, 140, "800 14px sans-serif", "rgba(255,255,255,0.74)", null, 0, "right");

    var listRect = { x: 48, y: 162, w: 354, h: 408 };
    fillRoundRect(listRect.x, listRect.y, listRect.w, listRect.h, 18, "rgba(255,255,255,0.06)");
    strokeRoundRect(listRect.x, listRect.y, listRect.w, listRect.h, 18, "rgba(255,255,255,0.12)", 1);

    if (leaderboard.status === "loading") {
      drawText(leaderboard.message || "加载中...", STAGE_WIDTH / 2, 360, "900 26px sans-serif", "#fff", "#111", 5, "center");
      return;
    }
    if (leaderboard.status === "error") {
      drawText("排行榜加载失败", STAGE_WIDTH / 2, 328, "900 24px sans-serif", "#ff6b8a", "#111", 5, "center");
      drawText(leaderboard.error || "请稍后重试", STAGE_WIDTH / 2, 362, "700 14px sans-serif", "rgba(255,255,255,0.72)", null, 0, "center");
      return;
    }

    var rowH = 40;
    var list = leaderboard.list || [];
    var maxScroll = Math.max(0, list.length * rowH - listRect.h + 10);
    leaderboard.scrollY = clamp(leaderboard.scrollY, 0, maxScroll);
    ctx.save();
    ctx.beginPath();
    roundRectPath(listRect.x, listRect.y + 6, listRect.w, listRect.h - 12, 14);
    ctx.clip();
    for (var i = 0; i < list.length; i += 1) {
      var y = listRect.y + 8 + i * rowH - leaderboard.scrollY;
      if (y + rowH < listRect.y || y > listRect.y + listRect.h) continue;
      drawRankRow(list[i], i, listRect.x + 8, y, listRect.w - 16, rowH - 4);
    }
    ctx.restore();

    if (!list.length) {
      drawText("还没人上榜", STAGE_WIDTH / 2, 338, "900 25px sans-serif", "#fff", "#111", 5, "center");
      drawText("刷新历史最远后会自动提交", STAGE_WIDTH / 2, 372, "700 14px sans-serif", "rgba(255,255,255,0.62)", null, 0, "center");
    }

    if (maxScroll > 0) {
      var barH = Math.max(38, listRect.h * listRect.h / (listRect.h + maxScroll));
      var barY = listRect.y + 9 + (listRect.h - 18 - barH) * (leaderboard.scrollY / maxScroll);
      fillRoundRect(listRect.x + listRect.w - 9, barY, 5, barH, 3, "rgba(255,242,59,0.72)");
    }
  }

  function drawRankRow(item, index, x, y, w, h) {
    var top = item.rank <= 3;
    fillRoundRect(x, y, w, h, 12, index % 2 === 0 ? "rgba(255,255,255,0.08)" : "rgba(255,255,255,0.045)");
    if (top) {
      fillRoundRect(x + 4, y + 5, 42, h - 10, 10, item.rank === 1 ? "#fff23b" : item.rank === 2 ? "#23f7ff" : "#ff4fd8");
      drawText(String(item.rank), x + 25, y + h / 2 + 1, "900 16px sans-serif", "#111", null, 0, "center");
    } else {
      drawText(String(item.rank), x + 25, y + h / 2 + 1, "900 15px sans-serif", "rgba(255,255,255,0.72)", null, 0, "center");
    }
    drawText(safeNickname(item.nickname), x + 58, y + h / 2 + 1, "800 15px sans-serif", "#fff", null, 0, "left");
    drawText(formatDistance(item.score), x + w - 12, y + h / 2 + 1, "900 16px sans-serif", "#fff23b", "#111", 3, "right");
  }

  function render() {
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#050816";
    ctx.fillRect(0, 0, viewWidth, viewHeight);
    ctx.translate(stageOffsetX, stageOffsetY);
    ctx.scale(stageScale, stageScale);

    if (mode === "home") drawHome();
    else if (mode === "playing") drawPlaying();
    else if (mode === "gameover") drawGameOver();
    else if (mode === "leaderboard") drawLeaderboard();

    ctx.restore();
  }

  function loop(timestamp) {
    nowMs = timestamp || Date.now();
    if (!lastTime) lastTime = nowMs;
    var dt = clamp((nowMs - lastTime) / 1000, 0, 0.05);
    lastTime = nowMs;
    update(dt);
    render();
    requestAnimationFrame(loop);
  }

  function setLane(index) {
    index = clamp(Math.round(index), 0, 2);
    if (state.currentLane !== index) {
      state.currentLane = index;
      state.targetLane = index;
      state.pulse = Math.max(state.pulse, 0.34);
    }
  }

  function moveLane(delta) {
    setLane(state.currentLane + delta);
  }

  function handleStageTap(point) {
    var names = Object.keys(buttons);
    for (var i = names.length - 1; i >= 0; i -= 1) {
      var button = buttons[names[i]];
      if (isPointInRect(point, button)) {
        if (typeof button.action === "function") button.action();
        return true;
      }
    }

    if (mode === "playing") {
      if (point.x < STAGE_WIDTH / 2) moveLane(-1);
      else moveLane(1);
      return true;
    }
    return false;
  }

  function onPointerDown(event) {
    if (nicknamePanel.classList.contains("is-open")) return;
    var touch = event.touches && event.touches[0] ? event.touches[0] : event;
    pointer.active = true;
    pointer.startX = touch.clientX;
    pointer.startY = touch.clientY;
    pointer.lastX = touch.clientX;
    pointer.lastY = touch.clientY;
    pointer.downTime = Date.now();
    pointer.moved = false;
    if (mode === "leaderboard") {
      var point = screenToStage(touch.clientX, touch.clientY);
      var listRect = { x: 48, y: 162, w: 354, h: 408 };
      if (isPointInRect(point, listRect)) {
        leaderboard.dragActive = true;
        leaderboard.dragStartY = point.y;
        leaderboard.dragStartScrollY = leaderboard.scrollY;
      }
    }
    event.preventDefault();
  }

  function onPointerMove(event) {
    if (!pointer.active) return;
    var touch = event.touches && event.touches[0] ? event.touches[0] : event;
    var dx = touch.clientX - pointer.startX;
    var dy = touch.clientY - pointer.startY;
    if (Math.abs(dx) > 12 || Math.abs(dy) > 12) pointer.moved = true;

    if (mode === "leaderboard" && leaderboard.dragActive) {
      var p = screenToStage(touch.clientX, touch.clientY);
      leaderboard.scrollY = Math.max(0, leaderboard.dragStartScrollY - (p.y - leaderboard.dragStartY));
    } else if (mode === "playing" && Math.abs(dx) > 34 && Math.abs(dx) > Math.abs(dy) * 0.75) {
      if (dx > 0) moveLane(1);
      else moveLane(-1);
      pointer.startX = touch.clientX;
      pointer.startY = touch.clientY;
    }
    pointer.lastX = touch.clientX;
    pointer.lastY = touch.clientY;
    event.preventDefault();
  }

  function onPointerUp(event) {
    if (!pointer.active) return;
    var point = screenToStage(pointer.lastX, pointer.lastY);
    var wasDrag = pointer.moved;
    pointer.active = false;
    leaderboard.dragActive = false;
    if (!wasDrag) handleStageTap(point);
    event.preventDefault();
  }

  function onKeyDown(event) {
    if (nicknamePanel.classList.contains("is-open")) return;
    if (event.key === "ArrowLeft" || event.key === "a" || event.key === "A") moveLane(-1);
    if (event.key === "ArrowRight" || event.key === "d" || event.key === "D") moveLane(1);
    if (event.key === " " && mode === "home") resetRun();
  }

  function onWheel(event) {
    if (mode !== "leaderboard") return;
    leaderboard.scrollY += event.deltaY * 0.6;
    event.preventDefault();
  }

  function toNumber(value) {
    if (value === null || typeof value === "undefined" || value === "") return null;
    var n = Number(value);
    return Number.isFinite(n) ? n : null;
  }

  function getMetaH5AdApi() {
    return globalScope && globalScope.MetaH5Ad ? globalScope.MetaH5Ad : null;
  }

  function isLocalDebug() {
    return /^localhost$|^127\.|^192\.168\.|^10\.|^172\.(1[6-9]|2\d|3[0-1])\./.test(location.hostname) || location.protocol === "file:";
  }

  function installMetaH5AdLogFallback() {
    ["logBlue", "logGreen", "logRed", "logYellow"].forEach(function (name) {
      if (typeof globalScope[name] !== "function") globalScope[name] = function () {};
    });
  }

  function normalizeRewardAdResult(result) {
    var data = result && typeof result.data !== "undefined" ? result.data : null;
    var dataIsObject = data && typeof data === "object";
    var rawStatus = dataIsObject
      ? data.status != null ? data.status : data.rewardStatus != null ? data.rewardStatus : data.state
      : data != null ? data : result && result.status != null ? result.status : result && result.rewardStatus != null ? result.rewardStatus : result && result.state;
    var status = toNumber(rawStatus);
    var code = toNumber(result && result.code != null ? result.code : result && result.errCode);
    var explicitRewardFlag = Boolean(
      result && (result.rewarded === true || result.reward === true || result.completed === true) ||
      dataIsObject && (data.rewarded === true || data.reward === true || data.completed === true)
    );
    return {
      code: code,
      status: status,
      isApiFailed: code !== null && code !== 0,
      isRewarded: status === REWARD_VIDEO_STATUS_REWARDED || explicitRewardFlag
    };
  }

  function checkRewardAdSupport() {
    var adApi = getMetaH5AdApi();
    if (!adApi || typeof adApi.isAdSupport !== "function") {
      return Promise.resolve({ supported: false, reason: "MetaH5Ad.isAdSupport 不存在" });
    }
    return new Promise(function (resolve) {
      var done = false;
      var timer = setTimeout(function () {
        if (!done) {
          done = true;
          resolve({ supported: false, reason: "isAdSupport 超时" });
        }
      }, 3000);
      try {
        adApi.isAdSupport(REWARD_VIDEO_AD_TYPE, function (result) {
          if (done) return;
          done = true;
          clearTimeout(timer);
          resolve({ supported: !!(result && result.code === 0 && Number(result.data) === 1), raw: result });
        });
      } catch (error) {
        if (!done) {
          done = true;
          clearTimeout(timer);
          resolve({ supported: false, reason: error && error.message ? error.message : String(error) });
        }
      }
    });
  }

  function showRewardAd(supportInfo) {
    installMetaH5AdLogFallback();
    if (globalScope.__JZGQ_DEBUG_AD_PASS__ === true || isLocalDebug()) {
      return new Promise(function (resolve) {
        setTimeout(function () {
          resolve({ success: true, reason: "debug_pass", message: "本地调试模拟广告完成" });
        }, 450);
      });
    }

    var adApi = getMetaH5AdApi();
    if (!adApi || typeof adApi.showAd !== "function") {
      return Promise.resolve({ success: false, support: supportInfo, reason: "sdk_missing", message: "当前环境不支持广告继续" });
    }

    return new Promise(function (resolve) {
      var settled = false;
      var lastRaw = null;
      var lastStatus = null;
      function finish(payload) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        payload.support = supportInfo;
        resolve(payload);
      }
      var timer = setTimeout(function () {
        finish({ success: false, raw: lastRaw, status: lastStatus, reason: "timeout", message: "广告确认超时，请稍后重试" });
      }, REWARD_AD_TIMEOUT_MS);

      try {
        adApi.showAd(REWARD_VIDEO_AD_TYPE, function (result) {
          if (settled) return;
          lastRaw = result;
          var normalized = normalizeRewardAdResult(result);
          lastStatus = normalized.status;
          if (!result || normalized.isApiFailed) {
            finish({ success: false, raw: result, code: normalized.code, status: normalized.status, reason: "failed", message: "广告播放失败，请稍后重试" });
            return;
          }
          if (normalized.isRewarded) {
            finish({ success: true, raw: result, code: normalized.code, status: REWARD_VIDEO_STATUS_REWARDED, reason: "rewarded" });
            return;
          }
          if (normalized.status === 0 || normalized.status === 3 || normalized.status === null) return;
          if (normalized.status === 1 || normalized.status === 2) {
            finish({ success: false, raw: result, code: normalized.code, status: normalized.status, reason: "closed", message: "需要完整观看广告才能继续" });
            return;
          }
          finish({ success: false, raw: result, code: normalized.code, status: normalized.status, reason: "unknown", message: "广告未完成，请重试" });
        });
      } catch (error) {
        finish({ success: false, reason: "exception", message: error && error.message ? error.message : "广告调用异常" });
      }
    });
  }

  function onReviveButton() {
    if (mode !== "gameover" || state.adBusy) return;
    var left = Math.max(0, MAX_REVIVE_COUNT - state.reviveCount);
    if (left <= 0) {
      state.adMessage = "本局续命次数已用完";
      return;
    }
    state.adBusy = true;
    state.adMessage = "正在检查广告环境...";
    checkRewardAdSupport().then(function (supportInfo) {
      state.adMessage = "正在播放广告...";
      return showRewardAd(supportInfo);
    }).then(function (result) {
      if (result && result.success) {
        reviveRun();
      } else {
        state.adBusy = false;
        state.adMessage = result && result.message ? result.message : "广告未完成，无法继续";
      }
    }).catch(function (error) {
      state.adBusy = false;
      state.adMessage = error && error.message ? error.message : "广告异常，请稍后重试";
    });
  }

  function requestJson(method, url, payload) {
    method = method || "GET";
    if (ttApi && typeof ttApi.request === "function") {
      return new Promise(function (resolve, reject) {
        ttApi.request({
          url: url,
          method: method,
          data: payload || undefined,
          header: { "Content-Type": "application/json" },
          success: function (res) {
            var status = Number(res && res.statusCode) || 0;
            if (status < 200 || status >= 300) {
              reject(new Error("排行榜请求失败：" + status));
              return;
            }
            var data = res.data;
            if (typeof data === "string") {
              try { data = JSON.parse(data); } catch (error) {}
            }
            resolve(data);
          },
          fail: function (error) {
            reject(new Error(error && error.errMsg ? error.errMsg : "排行榜网络异常"));
          }
        });
      });
    }
    if (typeof fetch === "function") {
      return fetch(url, {
        method: method,
        headers: { "Content-Type": "application/json" },
        body: payload ? JSON.stringify(payload) : undefined
      }).then(function (res) {
        if (!res.ok) throw new Error("排行榜请求失败：" + res.status);
        return res.json();
      });
    }
    return new Promise(function (resolve, reject) {
      if (typeof XMLHttpRequest === "undefined") {
        reject(new Error("当前环境不支持排行榜请求"));
        return;
      }
      var xhr = new XMLHttpRequest();
      xhr.open(method, url, true);
      xhr.setRequestHeader("Content-Type", "application/json");
      xhr.onreadystatechange = function () {
        if (xhr.readyState !== 4) return;
        if (xhr.status >= 200 && xhr.status < 300) {
          try { resolve(JSON.parse(xhr.responseText)); } catch (error) { reject(error); }
        } else {
          reject(new Error("排行榜请求失败：" + xhr.status));
        }
      };
      xhr.onerror = function () { reject(new Error("排行榜网络异常")); };
      xhr.send(payload ? JSON.stringify(payload) : null);
    });
  }

  function assertOkResponse(json, fallbackMessage) {
    if (Number(json && json.code) !== 0) {
      var error = new Error(json && json.message ? json.message : fallbackMessage);
      error.code = json && json.code ? String(json.code) : "";
      throw error;
    }
    return json;
  }

  function isUnknownActionError(error) {
    var msg = String(error && error.message ? error.message : "").toUpperCase();
    var code = String(error && error.code ? error.code : "").toUpperCase();
    return msg.indexOf("UNKNOWN_ACTION") >= 0 || code.indexOf("UNKNOWN_ACTION") >= 0;
  }

  function submitLeaderboardScoreIfNeeded(force) {
    var submitScore = Math.max(0, Math.floor(getBestDistance()));
    if (submitScore <= 0) return Promise.resolve({ skipped: true, reason: "empty" });
    if (!force && leaderboard.lastSubmittedScore >= submitScore) return Promise.resolve({ skipped: true, reason: "submitted" });
    if (leaderboard.submitPromise) return leaderboard.submitPromise;
    var payload = {
      action: "submitScore",
      channel: LEADERBOARD_CHANNEL,
      playerId: getOrCreatePlayerId(),
      id: getOrCreatePlayerId(),
      nickname: getOrCreateNickname(),
      name: getOrCreateNickname(),
      score: submitScore,
      distance: submitScore,
      game: GAME_NAME,
      maxCombo: state.maxCombo || 0,
      reviveCount: state.reviveCount || 0
    };
    leaderboard.submitPromise = requestJson("POST", LEADERBOARD_URL, payload).then(function (json) {
      assertOkResponse(json, "最远距离提交失败");
      var data = json.data || {};
      var cloudScore = Math.max(Number(data.highScore) || 0, Number(data.score) || 0, submitScore);
      leaderboard.lastSubmittedScore = Math.max(leaderboard.lastSubmittedScore, cloudScore);
      writeStorage(LAST_SUBMITTED_SCORE_KEY, leaderboard.lastSubmittedScore);
      return json;
    });
    leaderboard.submitPromise = leaderboard.submitPromise.then(function (result) {
      leaderboard.submitPromise = null;
      return result;
    }, function (error) {
      leaderboard.submitPromise = null;
      throw error;
    });
    return leaderboard.submitPromise;
  }

  function buildTopUrl() {
    return LEADERBOARD_URL + "?action=getTop&channel=" + encodeURIComponent(LEADERBOARD_CHANNEL) + "&limit=" + encodeURIComponent(LEADERBOARD_TOP_LIMIT);
  }

  function fetchLeaderboardTop() {
    return requestJson("GET", buildTopUrl(), null).then(function (json) {
      assertOkResponse(json, "排行榜加载失败");
      var list = json.data && json.data.list ? json.data.list : [];
      return list.slice(0, LEADERBOARD_TOP_LIMIT).map(function (item, index) {
        return {
          rank: Number(item.rank) || index + 1,
          nickname: safeNickname(item.nickname || item.name || "匿名玩家"),
          score: Math.max(0, Math.floor(Number(item.score) || Number(item.distance) || 0))
        };
      });
    });
  }

  function loadLeaderboard(force) {
    leaderboard.status = "loading";
    leaderboard.message = "正在同步最远距离...";
    leaderboard.error = "";
    if (force) leaderboard.scrollY = 0;
    submitLeaderboardScoreIfNeeded(false).catch(function () {}).then(function () {
      leaderboard.message = "正在拉取 TOP50...";
      return fetchLeaderboardTop();
    }).then(function (list) {
      leaderboard.status = "loaded";
      leaderboard.message = "";
      leaderboard.error = "";
      leaderboard.list = list;
      leaderboard.lastLoadedAt = Date.now();
    }).catch(function (error) {
      leaderboard.status = "error";
      leaderboard.message = "";
      leaderboard.error = error && error.message ? error.message : "排行榜加载失败，请稍后重试";
      leaderboard.list = [];
    });
  }

  function openLeaderboard() {
    mode = "leaderboard";
    if (bootTip) bootTip.style.display = "none";
    loadLeaderboard(false);
  }

  function updateLeaderboardNickname(nickname) {
    var payload = {
      action: "updateNickname",
      channel: LEADERBOARD_CHANNEL,
      playerId: getOrCreatePlayerId(),
      id: getOrCreatePlayerId(),
      nickname: nickname,
      name: nickname,
      score: Math.max(0, Math.floor(getBestDistance() || 0)),
      distance: Math.max(0, Math.floor(getBestDistance() || 0))
    };
    return requestJson("POST", LEADERBOARD_URL, payload).then(function (json) {
      return assertOkResponse(json, "名字同步失败");
    }).catch(function (error) {
      if (!isUnknownActionError(error)) throw error;
      payload.action = "rename";
      return requestJson("POST", LEADERBOARD_URL, payload).then(function (json) {
        return assertOkResponse(json, "名字同步失败");
      });
    });
  }

  function showNicknamePanel() {
    nicknameInput.value = getOrCreateNickname();
    nicknameMessage.textContent = "修改后会同步你的最远距离";
    nicknameMessage.style.color = "#67e8f9";
    nicknamePanel.classList.add("is-open");
    setTimeout(function () { nicknameInput.focus(); nicknameInput.select(); }, 60);
  }

  function hideNicknamePanel() {
    nicknamePanel.classList.remove("is-open");
    nicknameInput.blur();
  }

  function saveNickname() {
    var validation = validateNickname(nicknameInput.value);
    if (!validation.ok) {
      nicknameMessage.textContent = validation.message;
      nicknameMessage.style.color = "#ff6b8a";
      return;
    }
    var nickname = validation.value;
    writeStorage(NICKNAME_KEY, nickname);
    nicknameMessage.textContent = "正在同步名字...";
    nicknameMessage.style.color = "#67e8f9";
    nicknameSave.disabled = true;
    updateLeaderboardNickname(nickname).then(function () {
      nicknameSave.disabled = false;
      hideNicknamePanel();
      if (mode === "leaderboard") loadLeaderboard(true);
    }).catch(function (error) {
      nicknameSave.disabled = false;
      nicknameMessage.textContent = "已保存本机，同步失败：" + (error && error.message ? error.message : "网络异常");
      nicknameMessage.style.color = "#fff23b";
    });
  }

  function initBackgroundDots() {
    bgDots = [];
    var colors = ["#23f7ff", "#ff4fd8", "#fff23b", "#8d20ff"];
    for (var i = 0; i < 80; i += 1) {
      bgDots.push({
        x: random() * STAGE_WIDTH,
        y: random() * STAGE_HEIGHT,
        r: 0.8 + random() * 2.2,
        speed: 0.04 + random() * 0.16,
        color: colors[Math.floor(random() * colors.length)]
      });
    }
  }

  function initDemoTiles() {
    state.tiles = [];
    state.distance = 0;
    state.visualDistance = 0;
    state.nextTileZ = 8;
    state.lastTileLane = 1;
    spawnTilesAhead();
  }

  function init() {
    resize();
    initBackgroundDots();
    initDemoTiles();
    window.addEventListener("resize", resize);
    canvas.addEventListener("touchstart", onPointerDown, { passive: false });
    canvas.addEventListener("touchmove", onPointerMove, { passive: false });
    canvas.addEventListener("touchend", onPointerUp, { passive: false });
    canvas.addEventListener("mousedown", onPointerDown);
    window.addEventListener("mousemove", onPointerMove, { passive: false });
    window.addEventListener("mouseup", onPointerUp, { passive: false });
    canvas.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("keydown", onKeyDown);
    nicknameCancel.addEventListener("click", hideNicknamePanel);
    nicknameSave.addEventListener("click", saveNickname);
    nicknameInput.addEventListener("input", function () {
      var normalized = normalizeNickname(nicknameInput.value);
      if (nicknameInput.value !== normalized) nicknameInput.value = normalized;
      nicknameMessage.textContent = "修改后会同步你的最远距离";
      nicknameMessage.style.color = "#67e8f9";
    });
    nicknameInput.addEventListener("keydown", function (event) {
      if (event.key === "Enter") saveNickname();
      if (event.key === "Escape") hideNicknamePanel();
    });
    requestAnimationFrame(loop);
  }

  init();
})();
