/**
 * 应用主入口：状态机、坐标映射、事件监听、主循环。
 */
import * as bridge from "./pyodide-bridge.js";
import { draw } from "./render.js";
import { LEVELS, DEFAULT_LEVEL } from "./levels.js";
import * as bgm from "./bgm.js";

// ---------- 全局配置 ----------

const PLANET_DEFAULTS = {
  mass: 60,
  radius: 10,
};

const STATUS_TO_BANNER = {
  win: { text: "胜 利", cls: "win" },
  lose_out_of_bounds: { text: "失败：小球出界", cls: "lose" },
  lose_collision: { text: "失败：撞上行星", cls: "lose" },
  lose_timeout: { text: "失败：超时", cls: "lose" },
};

// ---------- 应用状态 ----------

const STORAGE_KEY_PASSED = "gm_passed_levels";  // localStorage：已通关关卡
const app = {
  mode: "paused",                // "paused" | "running"
  level: null,
  scale: 1,
  offset: { x: 0, y: 0 },
  canvasW: 0,
  canvasH: 0,
  dpr: 1,
  massMax: 1,

  // 行星与状态（从 bridge 拉取缓存）
  planets: [],
  state: null,
  trajectory: [],

  // 交互态
  selectedPlanetId: null,
  ghost: null,
  hints: null,                   // 推荐方案提示行星（drawHints 渲染）
  isDragging: false,
  draggedPlanetId: null,
};

// ---------- 关卡解锁 ----------

function loadPassedLevels() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY_PASSED) || "[]");
  } catch { return []; }
}

function savePassedLevels(passed) {
  try { localStorage.setItem(STORAGE_KEY_PASSED, JSON.stringify(passed)); } catch {}
}

// 当前关卡是否解锁：
//   已在 passed 里 → 解锁
//   是前一关的 direct next → 解锁
//   否则 → 锁定
function isLevelUnlocked(targetId) {
  const passed = loadPassedLevels();
  if (passed.includes(targetId)) return true;
  const targetIdx = LEVELS.findIndex(l => l.id === targetId);
  if (targetIdx <= 0) return true;  // 第一关默认解锁
  // 前一关已通关？
  const prevId = LEVELS[targetIdx - 1].id;
  if (passed.includes(prevId)) return true;
  return false;
}

function markLevelPassed(levelId) {
  const passed = loadPassedLevels();
  if (!passed.includes(levelId)) {
    passed.push(levelId);
    savePassedLevels(passed);
  }
}

// 找关卡 solution（推荐方案数据）
function getLevelSolution(levelId) {
  const entry = LEVELS.find(l => l.id === levelId);
  return entry ? entry.solution : null;
}

// ---------- DOM 引用 ----------

const canvas = document.getElementById("game-canvas");
const ctx = canvas.getContext("2d");
const levelSelect = document.getElementById("level-select");
const btnRun = document.getElementById("btn-run");
const btnPause = document.getElementById("btn-pause");
const btnReset = document.getElementById("btn-reset");
const btnDelete = document.getElementById("btn-delete");
const statusText = document.getElementById("status-text");
const banner = document.getElementById("status-banner");
const bannerText = document.getElementById("status-banner-text");
const loading = document.getElementById("loading");
const loadingText = document.getElementById("loading-text");

// 帮助弹窗
const helpModal = document.getElementById("help-modal");
const btnHelp = document.getElementById("btn-help");
const btnHelpClose = document.getElementById("btn-help-close");
const btnHelpStart = document.getElementById("btn-help-start");

const btnBgm = document.getElementById("btn-bgm");
const bgmOnIcon = document.getElementById("bgm-on");
const bgmOffIcon = document.getElementById("bgm-off");
const btnHint = document.getElementById("btn-hint");
let hintActive = false;

let helpShownThisSession = false;
let bgmAutoEnabled = false;

// ---------- 启动 ----------

let initialized = false;  // init + loadLevel 完成后才允许刷新状态

// 浏览器强制用户交互后才能启动音频上下文 —— 这里监听第一次 click/keydown
// 静默解锁 BGM（如果用户没手动关掉）
function unlockBGM() {
  if (bgmAutoEnabled) return;
  bgmAutoEnabled = true;
  bgm.startBGM();
  updateBGMButton();
  window.removeEventListener("click", unlockBGM);
  window.removeEventListener("keydown", unlockBGM);
  canvas.removeEventListener("mousedown", unlockBGM);
}

async function bootstrap() {
  setupLevelSelect();
  resizeCanvas();  // 只调整尺寸，此时 initialized=false，不会触发 refreshState
  window.addEventListener("resize", resizeCanvas);

  try {
    loadingText.textContent = "加载 Python 引擎中…";
    await bridge.init();
    console.log("[init] Pyodide ready");

    loadingText.textContent = "加载关卡…";
    await loadLevel(DEFAULT_LEVEL);
    console.log("[init] Level loaded, status=", bridge.status());

    initialized = true;
    recomputeScale();

    enableControls(true);
    hideLoading();

    // 初始渲染一帧
    refreshState();
    draw(ctx, app);

    // 绑定事件
    bindEvents();

    // 监听首次用户交互解锁 BGM（必须有 click/keydown 后 AudioContext 才能 start）
    window.addEventListener("click", unlockBGM, { once: true });
    window.addEventListener("keydown", unlockBGM, { once: true });
    canvas.addEventListener("mousedown", unlockBGM, { once: true });

    // 首次自动弹出玩法说明
    showHelp();
  } catch (err) {
    console.error("[init] FAILED:", err);
    loadingText.textContent = "加载失败：" + err.message;
  }
}

// ---------- 关卡 ----------

function setupLevelSelect() {
  const passed = loadPassedLevels();
  for (const l of LEVELS) {
    const opt = document.createElement("option");
    opt.value = l.id;
    let label = l.label;
    if (passed.includes(l.id)) label = "✅ " + label;
    opt.textContent = label;

    if (!isLevelUnlocked(l.id)) {
      opt.textContent = "🔒 " + l.label;
      opt.disabled = true;
      opt.title = "通关上一关解锁";
    }

    if (l.id === DEFAULT_LEVEL) opt.selected = true;
    levelSelect.appendChild(opt);
  }
}

// 下拉里的锁态/通关标记需要动态更新（通关后重新刷新）
function refreshLevelSelectState() {
  const passed = loadPassedLevels();
  const currentId = levelSelect.value;
  const prevValue = currentId;
  levelSelect.innerHTML = "";
  for (const l of LEVELS) {
    const opt = document.createElement("option");
    opt.value = l.id;
    let label = l.label;
    if (passed.includes(l.id)) label = "✅ " + label;
    opt.textContent = label;
    if (!isLevelUnlocked(l.id)) {
      opt.textContent = "🔒 " + l.label;
      opt.disabled = true;
      opt.title = "通关上一关解锁";
    }
    if (l.id === prevValue) opt.selected = true;
    levelSelect.appendChild(opt);
  }
}

async function loadLevel(name) {
  if (!isLevelUnlocked(name)) {
    // 理论上 disabled 的 option 点不到，这里是双重保险
    console.warn("[loadLevel] 关卡未解锁:", name);
    return;
  }
  await bridge.loadLevel(name, app.canvasW, app.canvasH);
  app.level = bridge.level();
  app.hints = null;     // 切关清空推荐提示
  recomputeScale();
  refreshState();
  app.mode = "paused";
  hideBanner();
  draw(ctx, app);
}

// ---------- 画布 / 坐标 ----------

async function resizeCanvas() {
  const wrap = canvas.parentElement;
  const w = wrap.clientWidth;
  const h = wrap.clientHeight;

  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.floor(w * dpr);
  canvas.height = Math.floor(h * dpr);
  canvas.style.width = w + "px";
  canvas.style.height = h + "px";

  app.canvasW = w;
  app.canvasH = h;
  app.dpr = dpr;

  if (initialized) {
    // 关卡物理尺寸 = canvas 尺寸：resize 时需要重建 engine，
    // 保留玩家行星相对位置
    try {
      await bridge.reloadLevel(w, h);
      app.level = bridge.level();
      recomputeScale();
      refreshState();
    } catch (err) {
      console.error("[resize] reload failed:", err);
    }
    draw(ctx, app);
  }
}

function recomputeScale() {
  // level.width == canvasW, level.height == canvasH（由 bridge.reloadLevel 保证）
  // 所以 scale 恒为 1，offset 为 0
  app.scale = 1;
  app.offset = { x: 0, y: 0 };
}

function worldToScreen(wx, wy) {
  return {
    x: wx * app.scale + app.offset.x,
    y: wy * app.scale + app.offset.y,
  };
}

function screenToWorld(sx, sy) {
  return {
    x: (sx - app.offset.x) / app.scale,
    y: (sy - app.offset.y) / app.scale,
  };
}

// ---------- 状态刷新 ----------

function refreshState() {
  app.state = bridge.state();
  app.planets = bridge.planets();
  app.trajectory = bridge.trajectory();
  // 验证轨迹最后一个点 == 当前 state.position（同一时刻拉取，应该一致）
  if (app.trajectory.length > 0) {
    const last = app.trajectory[app.trajectory.length - 1];
    const dx = last.x - app.state.position.x;
    const dy = last.y - app.state.position.y;
    if (Math.abs(dx) + Math.abs(dy) > 1e-6) {
      console.warn("[state] trajectory last != state.position",
        "traj=(" + last.x.toFixed(3) + "," + last.y.toFixed(3) + ")",
        "state=(" + app.state.position.x.toFixed(3) + "," + app.state.position.y.toFixed(3) + ")");
    }
  }
  // massMax 取所有行星 + 默认 mass 里的最大值（避免空数组时为 0）
  let mMax = PLANET_DEFAULTS.mass;
  for (const p of app.planets) if (p.mass > mMax) mMax = p.mass;
  app.massMax = mMax;
}

// ---------- 行星交互 ----------

function hitTestPlanet(worldX, worldY) {
  for (const p of app.planets) {
    const dx = p.position.x - worldX;
    const dy = p.position.y - worldY;
    if (dx * dx + dy * dy <= p.radius * p.radius) return p;
  }
  return null;
}

function hitTestField(worldX, worldY) {
  return (
    worldX >= 0 && worldX <= app.level.width &&
    worldY >= 0 && worldY <= app.level.height
  );
}

// ---------- 事件绑定 ----------

// ---------- 帮助弹窗 ----------

function showHelp() {
  helpModal.classList.remove("hidden");
  helpShownThisSession = true;
}

function hideHelp() {
  helpModal.classList.add("hidden");
}

// ---------- 事件 ----------

function bindEvents() {
  // BGM 按钮
  btnBgm.addEventListener("click", toggleBGM);
  btnHint.addEventListener("click", toggleHint);

  // 帮助弹窗
  btnHelp.addEventListener("click", showHelp);
  btnHelpClose.addEventListener("click", hideHelp);
  btnHelpStart.addEventListener("click", hideHelp);
  helpModal.addEventListener("click", (e) => {
    if (e.target === helpModal) hideHelp();
  });

  // 按钮
  btnRun.addEventListener("click", onClickRun);
  btnPause.addEventListener("click", onClickPause);
  btnReset.addEventListener("click", onClickReset);
  btnDelete.addEventListener("click", onClickDelete);
  levelSelect.addEventListener("change", async () => {
    enableControls(false);
    hideBanner();
    await loadLevel(levelSelect.value);
    enableControls(true);
    draw(ctx, app);
  });

  // 键盘
  window.addEventListener("keydown", onKeyDown);

  // 画布
  canvas.addEventListener("mousedown", onCanvasMouseDown);
  canvas.addEventListener("mousemove", onCanvasMouseMove);
  canvas.addEventListener("mouseup", onCanvasMouseUp);
  canvas.addEventListener("mouseleave", onCanvasMouseLeave);
}

function onKeyDown(e) {
  // 帮助弹窗拦截 Escape 和 F1
  if (!helpModal.classList.contains("hidden")) {
    if (e.key === "Escape") { hideHelp(); e.preventDefault(); }
    return;  // 弹窗打开时忽略其他快捷键
  }

  if (e.key === "Escape") { showHelp(); e.preventDefault(); return; }

  if (e.key === "Delete" || e.key === "Backspace") {
    if (app.selectedPlanetId !== null && app.mode === "paused") {
      bridge.removePlanet(app.selectedPlanetId).then(() => {
        refreshState();
        app.selectedPlanetId = null;
        updateDeleteBtn();
        draw(ctx, app);
      });
      e.preventDefault();
    }
  } else if (e.key === " ") {
    // 空格：暂停/运行切换
    if (app.mode === "running") onClickPause();
    else if (app.mode === "paused") onClickRun();
    e.preventDefault();
  }
}

function onCanvasMouseDown(e) {
  if (app.mode !== "paused") return;
  const rect = canvas.getBoundingClientRect();
  const sx = e.clientX - rect.left;
  const sy = e.clientY - rect.top;
  const { x: wx, y: wy } = screenToWorld(sx, sy);

  // 1) 命中已有行星 → 选中 + 拖拽
  const hit = hitTestPlanet(wx, wy);
  if (hit) {
    app.selectedPlanetId = hit.id;
    app.isDragging = true;
    app.draggedPlanetId = hit.id;
    app.ghost = { position: { x: wx, y: wy }, radius: hit.radius };
    updateDeleteBtn();
    draw(ctx, app);
    return;
  }

  // 2) 空白场 → 放置新行星
  if (hitTestField(wx, wy)) {
    app.selectedPlanetId = null;
    app.isDragging = true;
    // 新行星用默认参数，拖拽中 ghost 跟随鼠标
    app.ghost = { position: { x: wx, y: wy }, radius: PLANET_DEFAULTS.radius, isNew: true };
    updateDeleteBtn();
    draw(ctx, app);
  }
}

function onCanvasMouseMove(e) {
  const rect = canvas.getBoundingClientRect();
  const sx = e.clientX - rect.left;
  const sy = e.clientY - rect.top;
  const { x: wx, y: wy } = screenToWorld(sx, sy);

  if (app.isDragging) {
    // ghost 位置跟随鼠标，但 clamp 到场内
    const cx = Math.max(0, Math.min(app.level.width, wx));
    const cy = Math.max(0, Math.min(app.level.height, wy));
    app.ghost.position = { x: cx, y: cy };
    // 实时标记是否重叠（用于 render 时变红）
    const excludeId = app.ghost.isNew ? null : app.draggedPlanetId;
    app.ghost.overlapping = isPlanetOverlapping(cx, cy, app.ghost.radius, excludeId);
    draw(ctx, app);
  }
}

// 行星重叠检测：两行星圆心距 < r1 + r2（严格小于，擦边也不行）
// excludeId 用于拖拽时排除自己
function isPlanetOverlapping(x, y, radius, excludeId = null) {
  const planets = app.planets;
  for (const p of planets) {
    if (excludeId !== null && p.id === excludeId) continue;
    const dx = x - p.position.x;
    const dy = y - p.position.y;
    const minDist = radius + p.radius;
    if (dx * dx + dy * dy < minDist * minDist) return true;
  }
  return false;
}

function onCanvasMouseUp() {
  if (!app.isDragging) return;

  if (app.ghost.isNew) {
    // 放置新行星 — 先检查重叠
    const g = app.ghost;
    if (isPlanetOverlapping(g.position.x, g.position.y, g.radius)) {
      // 重叠 → 取消放置，给个视觉反馈
      statusText.textContent = "⚠️ 行星重叠，请换个位置";
      draw(ctx, app);
      app.isDragging = false;
      app.ghost = null;
      return;
    }

    bridge.placePlanet(
      g.position.x,
      g.position.y,
      PLANET_DEFAULTS.mass,
      PLANET_DEFAULTS.radius,
    ).then((newId) => {
      refreshState();
      app.selectedPlanetId = newId;
      updateDeleteBtn();
      draw(ctx, app);
    });
  } else if (app.draggedPlanetId !== null) {
    // 拖拽已有行星 — 检查重叠
    const g = app.ghost;
    const dragId = app.draggedPlanetId;
    if (isPlanetOverlapping(g.position.x, g.position.y, g.radius, dragId)) {
      // 重叠 → 取消拖拽，恢复原位
      statusText.textContent = "⚠️ 行星重叠，已恢复原位";
      draw(ctx, app);
      app.isDragging = false;
      app.draggedPlanetId = null;
      app.ghost = null;
      return;
    }
    bridge.movePlanet(
      dragId,
      g.position.x,
      g.position.y,
    ).then(() => {
      refreshState();
      draw(ctx, app);
    });
  }

  app.isDragging = false;
  app.draggedPlanetId = null;
  app.ghost = null;
}

function onCanvasMouseLeave() {
  if (app.isDragging) onCanvasMouseUp();
}

// ---------- 按钮 ----------

function onClickRun() {
  if (app.mode === "running") return;
  hideBanner();
  app.mode = "running";
  updateControlsState();
  statusText.textContent = "运行中";
  loop();
}

function onClickPause() {
  if (app.mode !== "running") return;
  app.mode = "paused";
  updateControlsState();
  statusText.textContent = "已暂停";
  draw(ctx, app);
}

function onClickReset() {
  bridge.reset().then(() => {
    refreshState();
    app.mode = "paused";
    hideBanner();
    updateControlsState();
    statusText.textContent = "就绪";
    app.selectedPlanetId = null;
    app.isDragging = false;
    app.ghost = null;
    app.draggedPlanetId = null;

    // Reset = 强制回到最干净状态：无条件清空推荐提示
    app.hints = null;
    hintActive = false;
    btnHint.classList.remove("btn-primary");

    updateDeleteBtn();
    draw(ctx, app);
  });
}

function onClickDelete() {
  if (app.selectedPlanetId !== null && app.mode === "paused") {
    bridge.removePlanet(app.selectedPlanetId).then(() => {
      refreshState();
      app.selectedPlanetId = null;
      updateDeleteBtn();
      draw(ctx, app);
    });
  }
}

// ---------- 主循环 ----------

function loop() {
  if (app.mode !== "running") return;

  // 推进 1 步
  bridge.step();
  refreshState();
  draw(ctx, app);

  const status = bridge.status();
  if (status !== "running") {
    app.mode = "paused";
    showBannerForStatus(status);
    updateControlsState();
    statusText.textContent = "结束";

    if (status === "win") {
      // 1. 标记通关 + 刷新下拉锁态（让下一关解锁立即生效）
      markLevelPassed(levelSelect.value);
      refreshLevelSelectState();

      // 2. 自动进下一关（如果存在且已解锁）
      const idx = LEVELS.findIndex(l => l.id === levelSelect.value);
      if (idx >= 0 && idx < LEVELS.length - 1) {
        setTimeout(async () => {
          const next = LEVELS[idx + 1].id;
          levelSelect.value = next;
          hideBanner();
          statusText.textContent = "解锁 " + LEVELS[idx + 1].label + "…";
          await loadLevel(next);
          draw(ctx, app);
          statusText.textContent = "已解锁 " + LEVELS[idx + 1].label;
        }, 800);
      } else if (idx === LEVELS.length - 1) {
        statusText.textContent = "🏆 全部通关！";
      }
    }
    return;
  }

  requestAnimationFrame(loop);
}

// ---------- UI 辅助 ----------

function enableControls(enabled) {
  btnRun.disabled = !enabled;
  btnPause.disabled = !enabled;
  btnReset.disabled = !enabled;
  levelSelect.disabled = !enabled;
  updateDeleteBtn();
}

function updateControlsState() {
  const running = app.mode === "running";
  btnRun.disabled = running || !bridgeReady();
  btnPause.disabled = !running || !bridgeReady();
  btnReset.disabled = !bridgeReady();
  levelSelect.disabled = running || !bridgeReady();
  updateDeleteBtn();
}

function updateDeleteBtn() {
  const canDelete = app.mode === "paused" && app.selectedPlanetId !== null && bridgeReady();
  btnDelete.disabled = !canDelete;
}

function bridgeReady() {
  return bridge.level() !== null;
}

function showBannerForStatus(status) {
  const info = STATUS_TO_BANNER[status];
  if (!info) return;
  banner.className = "status-banner " + info.cls;
  bannerText.textContent = info.text;
}

function hideBanner() {
  banner.className = "status-banner hidden";
}

function hideLoading() {
  loading.classList.add("hidden");
  setTimeout(() => loading.remove(), 400);
}

// ---------- BGM 控制 ----------

function toggleBGM() {
  // 还没开始过 → 直接 start
  if (!bgmAutoEnabled) {
    bgmAutoEnabled = true;
    bgm.startBGM();
    updateBGMButton();
    return;
  }
  if (bgm.isBGMPaused()) {
    bgm.resumeBGM();
  } else {
    bgm.pauseBGM();
  }
  updateBGMButton();
}

function updateBGMButton() {
  const paused = bgm.isBGMPaused();
  bgmOnIcon.style.display = paused ? "none" : "";
  bgmOffIcon.style.display = paused ? "" : "none";
  btnBgm.classList.toggle("btn-primary", !paused);
}

// ---------- 推荐方案提示 ----------

function toggleHint() {
  if (hintActive) { hideHint(); } else { showHint(); }
}

function showHint() {
  const entry = LEVELS.find(l => l.id === levelSelect.value);
  if (!entry) return;
  const sol = entry.solution;
  if (!sol) return;

  // 把 solution 里的原始关卡坐标缩放到当前 canvas 物理尺寸
  // bridge.js loadLevel 已把关卡缩到 canvas 尺寸，Python Engine 里所有值都是 canvas 像素
  // solution 里的坐标 x,y 是原始 800×600 → 要乘 sx/sy
  // 但 radius 要和玩家实际放行星时一致（PLANET_DEFAULTS.radius），不能再缩
  const origW = entry.data.width || 800;
  const origH = entry.data.height || 600;
  const sx = app.canvasW / origW;
  const sy = app.canvasH / origH;

  const hints = sol.planets.map(p => ({
    position: { x: p.x * sx, y: p.y * sy },
    radius: PLANET_DEFAULTS.radius,  // 和玩家点击放行星时的圈大小完全一致
    mass: PLANET_DEFAULTS.mass,      // 也统一用默认质量
    label: p.label,
  }));

  app.hints = hints;
  hintActive = true;
  btnHint.classList.add("btn-primary");
  // 状态栏显示提示文字
  statusText.textContent = `💡 ${sol.hint}`;
  draw(ctx, app);
}

function hideHint() {
  app.hints = null;
  hintActive = false;
  btnHint.classList.remove("btn-primary");
  // 恢复状态栏默认文字
  const base = app.mode === "running" ? "运行中" : (app.mode === "paused" ? "就绪" : "结束");
  statusText.textContent = base;
  draw(ctx, app);
}

// ---------- 启动 ----------

bootstrap();
