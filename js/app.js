/**
 * 应用主入口：状态机、坐标映射、事件监听、主循环。
 */
import * as bridge from "./pyodide-bridge.js";
import { draw } from "./render.js";
import { LEVELS, DEFAULT_LEVEL } from "./levels.js";
import * as bgm from "./bgm.js";

// ---------- 全局配置 ----------

// 玩家行星三档尺寸：质量比例拉大到 1 : 2.8 : 6.4
// 引力 F = G·m/d² → 质量差直接转引力差
// radius 也跟质量联动拉大，视觉上小/中/大一目了然
const PLANET_SIZES = {
  small:  { mass: 25, radius: 7,  label: "小" },  // 微弱引力，精细调整轨迹
  medium: { mass: 70, radius: 10, label: "中" },  // 中等引力，平衡
  large:  { mass: 160, radius: 14, label: "大" },  // 强力引力，能剧烈改变轨迹
};
const PLANET_SIZE_ORDER = ["small", "medium", "large"];
let currentPlanetSize = "small";  // 默认小档

function currentPlanetParams() { return PLANET_SIZES[currentPlanetSize]; }
const PLANET_DEFAULTS = currentPlanetParams;  // 兼容层，已废弃，新代码用 currentPlanetParams()

const STATUS_TO_BANNER = {
  win: { text: "胜 利", cls: "win" },
  lose_out_of_bounds: { text: "失败：小球出界", cls: "lose" },
  lose_collision: { text: "失败：撞上行星", cls: "lose" },
  lose_timeout: { text: "失败：超时", cls: "lose" },
};

// ---------- 应用状态 ----------

const STORAGE_KEY_PASSED = "gm_passed_levels";  // localStorage：已通关关卡
const STORAGE_KEY_FAILS = "gm_failed_counts";   // localStorage：每关累计失败次数

function loadPassedLevels() {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY_PASSED) || "[]"); }
  catch { return []; }
}
function savePassedLevels(passed) {
  try { localStorage.setItem(STORAGE_KEY_PASSED, JSON.stringify(passed)); } catch {}
}

function loadFailCounts() {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY_FAILS) || "{}"); }
  catch { return {}; }
}
function saveFailCounts(fails) {
  try { localStorage.setItem(STORAGE_KEY_FAILS, JSON.stringify(fails)); } catch {}
}

function getFailCount(levelId) {
  return loadFailCounts()[levelId] || 0;
}
function incrementFailCount(levelId) {
  const f = loadFailCounts();
  f[levelId] = (f[levelId] || 0) + 1;
  saveFailCounts(f);
  return f[levelId];
}
function resetFailCount(levelId) {
  const f = loadFailCounts();
  if (f[levelId]) { delete f[levelId]; saveFailCounts(f); }
}

function getLevelMaxFails(levelId) {
  const lv = LEVELS.find(l => l.id === levelId);
  return lv ? (lv.max_fails || 0) : 0;  // 0 = 无限
}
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
// loadPassedLevels/savePassedLevels 已在上方定义（L37-43）

// 当前关卡是否解锁：
//   第一关 → 默认解锁
//   前一关已通关 → 解锁
//   本关之前被锁过（passed 里没了但还想进）→ 看前一关状态
function isLevelUnlocked(targetId) {
  const passed = loadPassedLevels();
  const targetIdx = LEVELS.findIndex(l => l.id === targetId);
  if (targetIdx <= 0) return true;  // 第一关默认解锁
  const prevId = LEVELS[targetIdx - 1].id;
  return passed.includes(prevId);
}

function markLevelPassed(levelId) {
  const passed = loadPassedLevels();
  if (!passed.includes(levelId)) {
    passed.push(levelId);
    savePassedLevels(passed);
  }
  // 通关 → 清失败计数
  resetFailCount(levelId);
}

// 超过 max_fails 后锁回上一关
function lockLevel(levelId) {
  const passed = loadPassedLevels();
  if (!passed.includes(levelId)) return;  // 已经锁了
  const idx = LEVELS.findIndex(l => l.id === levelId);
  // 清掉本关及之后所有 passed（锁回上一关）
  passed.splice(passed.indexOf(levelId));
  savePassedLevels(passed);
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

// 行星大小三档切换按钮
const btnSizeSmall = document.getElementById("btn-size-small");
const btnSizeMedium = document.getElementById("btn-size-medium");
const btnSizeLarge = document.getElementById("btn-size-large");
const SIZE_BUTTONS = { small: btnSizeSmall, medium: btnSizeMedium, large: btnSizeLarge };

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
    await refreshState();
    draw(ctx, app);

    // 绑定事件
    bindEvents();

    // 行星大小切换按钮：默认选中 small，设置初始高亮
    for (const [key, btn] of Object.entries(SIZE_BUTTONS)) {
      if (!btn) continue;
      btn.classList.toggle("active", key === currentPlanetSize);
    }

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

// 状态栏显示当前关卡的失败计数（重置后/切关后刷新）
function showFailStatus() {
  const curId = levelSelect.value;
  const maxFails = getLevelMaxFails(curId);
  const cnt = getFailCount(curId);
  if (cnt > 0 && maxFails > 0) {
    statusText.textContent = `就绪 · 失败 ${cnt}/${maxFails}`;
  } else if (cnt > 0) {
    statusText.textContent = `就绪 · 已失败 ${cnt} 次`;
  } else {
    statusText.textContent = "就绪";
  }
}

function setupLevelSelect() {
  const passed = loadPassedLevels();
  const fails = loadFailCounts();
  for (const l of LEVELS) {
    const opt = document.createElement("option");
    opt.value = l.id;
    let label = l.label;

    if (!isLevelUnlocked(l.id)) {
      label = "🔒 " + l.label;
      opt.disabled = true;
      opt.title = "通关上一关解锁";
    } else {
      if (passed.includes(l.id)) label = "✅ " + l.label;
      const mf = l.max_fails || 0;
      const fc = fails[l.id] || 0;
      if (mf > 0) {
        label += ` [${fc}/${mf}]`;  // 显示失败计数
      } else if (fc > 0) {
        label += ` [${fc}]`;
      }
    }
    opt.textContent = label;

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
    console.warn("[loadLevel] 关卡未解锁:", name);
    return;
  }
  await bridge.loadLevel(name);
  app.level = bridge.level();
  // 切关卡时完整复位提示状态：数据 + 标志位 + 按钮样式
  // 只清 app.hints 会导致 hintActive 残留为 true，下一关首次点击误触发 hideHint（需点两次）
  app.hints = null;
  hintActive = false;
  btnHint.classList.remove("btn-primary");
  recomputeScale();
    await refreshState();
  app.mode = "paused";
  hideBanner();
  draw(ctx, app);
  showFailStatus();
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
    // 关卡物理世界永远不变，resize 只需要重新算 scale/offset
    try {
      app.level = bridge.level();
      recomputeScale();
    await refreshState();
    } catch (err) {
      console.error("[resize] reload failed:", err);
    }
    draw(ctx, app);
  }
}

function recomputeScale() {
  // 关卡物理世界永远是原始尺寸（默认 800×600）
  // 在 canvas 里做等比缩放，保持原始宽高比，居中显示
  const lw = app.level.width || 800;
  const lh = app.level.height || 600;
  const sx = app.canvasW / lw;
  const sy = app.canvasH / lh;
  app.scale = Math.min(sx, sy);
  app.offset = {
    x: (app.canvasW - lw * app.scale) / 2,
    y: (app.canvasH - lh * app.scale) / 2,
  };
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

async function refreshState() {
  app.state = await bridge.state();
  app.planets = await bridge.planets();
  app.trajectory = await bridge.trajectory();
  app.massMax = Math.max(1, ...app.planets.map(p => p.mass));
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
  let mMax = currentPlanetParams().mass;
  for (const p of app.planets) if (p.mass > mMax) mMax = p.mass;
  app.massMax = mMax;
}

// ---------- 行星交互 ----------

function hitTestPlanet(worldX, worldY) {
  for (const p of app.planets) {
    // 关卡初始障碍物（bridge.isInitialPlanet）→ 不能拖动/删除，直接跳过
    if (bridge.isInitialPlanet(p.id)) continue;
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

  // 行星大小切换
  for (const [key, btn] of Object.entries(SIZE_BUTTONS)) {
    btn.addEventListener("click", () => changePlanetSize(key));
  }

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

async function onKeyDown(e) {
  // 帮助弹窗拦截 Escape 和 F1
  if (!helpModal.classList.contains("hidden")) {
    if (e.key === "Escape") { hideHelp(); e.preventDefault(); }
    return;  // 弹窗打开时忽略其他快捷键
  }

  if (e.key === "Escape") { showHelp(); e.preventDefault(); return; }

  if (e.key === "Delete" || e.key === "Backspace") {
    if (app.selectedPlanetId !== null && app.mode === "paused") {
      await bridge.removePlanet(app.selectedPlanetId);
      await refreshState();
      app.selectedPlanetId = null;
      updateDeleteBtn();
      draw(ctx, app);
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
    // 新行星用当前选中的 size，拖拽中 ghost 跟随鼠标
    const cp = currentPlanetParams();
    app.ghost = { position: { x: wx, y: wy }, radius: cp.radius, mass: cp.mass, isNew: true };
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

async function onCanvasMouseUp() {
  if (!app.isDragging) return;

  if (app.ghost.isNew) {
    // 放置新行星 — 先检查重叠
    const g = app.ghost;
    if (isPlanetOverlapping(g.position.x, g.position.y, g.radius)) {
      statusText.textContent = "⚠️ 行星重叠，请换个位置";
      draw(ctx, app);
      app.isDragging = false;
      app.ghost = null;
      return;
    }

    const cp = currentPlanetParams();
    const newId = await bridge.placePlanet(
      g.position.x, g.position.y,
      cp.mass, cp.radius,
    );
    await refreshState();
    app.selectedPlanetId = newId;
    updateDeleteBtn();
    draw(ctx, app);
  } else if (app.draggedPlanetId !== null) {
    // 拖拽已有行星 — 检查重叠
    const g = app.ghost;
    const dragId = app.draggedPlanetId;
    if (isPlanetOverlapping(g.position.x, g.position.y, g.radius, dragId)) {
      statusText.textContent = "⚠️ 行星重叠，已恢复原位";
      draw(ctx, app);
      app.isDragging = false;
      app.draggedPlanetId = null;
      app.ghost = null;
      return;
    }
    await bridge.movePlanet(dragId, g.position.x, g.position.y);
    await refreshState();
    draw(ctx, app);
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

async function onClickReset() {
  await bridge.reset();
  await refreshState();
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
}

async function onClickDelete() {
  if (app.selectedPlanetId !== null && app.mode === "paused") {
    // 双保险：初始障碍物永远不能被删除
    if (bridge.isInitialPlanet(app.selectedPlanetId)) {
      app.selectedPlanetId = null;
      updateDeleteBtn();
      draw(ctx, app);
      return;
    }
    await bridge.removePlanet(app.selectedPlanetId);
    await refreshState();
    app.selectedPlanetId = null;
    updateDeleteBtn();
    draw(ctx, app);
  }
}

// ---------- 主循环 ----------

function loop() {
  if (app.mode !== "running") return;

  // 一次 runPython 做完 step + 拉所有数据（避免多帧并发 loop 导致 step 被调 N 次）
  bridge.stepAndSnapshot().then((snap) => {
    if (app.mode !== "running") return;  // 期间用户可能暂停了

    app.state = {
      position: { x: snap.state.x, y: snap.state.y },
      velocity: { x: snap.state.vx, y: snap.state.vy },
      step: snap.state.step,
      status: snap.status,
    };
    app.planets = snap.planets;
    app.trajectory = snap.trajectory;
    app.massMax = Math.max(1, ...app.planets.map(p => p.mass), currentPlanetParams().mass);

    draw(ctx, app);

    if (snap.status !== "running") {
      app.mode = "paused";
      showBannerForStatus(snap.status);
      updateControlsState();

      const curId = levelSelect.value;
      const maxFails = getLevelMaxFails(curId);

      if (snap.status === "win") {
        markLevelPassed(curId);
        refreshLevelSelectState();

        const idx = LEVELS.findIndex(l => l.id === curId);
        if (idx >= 0 && idx < LEVELS.length - 1) {
          setTimeout(async () => {
            const next = LEVELS[idx + 1].id;
            levelSelect.value = next;
            hideBanner();
            statusText.textContent = "解锁 " + LEVELS[idx + 1].label + "…";
            await loadLevel(next);
            draw(ctx, app);
            showFailStatus();
          }, 800);
        } else {
          statusText.textContent = "🏆 全部通关！";
          setTimeout(() => { hideBanner(); onClickReset(); }, 2000);
        }
      } else {
        // 失败：+1 失败计数，可能触发锁关
        const newCount = incrementFailCount(curId);
        // 下拉里的 [X/Y] 也要更新（普通失败路径之前漏了这个）
        refreshLevelSelectState();

        statusText.textContent = maxFails > 0
          ? `失败 ${newCount}/${maxFails}`
          : `失败 ${newCount}`;

        if (maxFails > 0 && newCount >= maxFails) {
          // 触发锁关！
          lockLevel(curId);
          refreshLevelSelectState();
          const idx = LEVELS.findIndex(l => l.id === curId);
          const prevId = idx > 0 ? LEVELS[idx - 1].id : null;
          setTimeout(async () => {
            hideBanner();
            if (prevId) {
              // 跳回上一关
              levelSelect.value = prevId;
              await loadLevel(prevId);
              draw(ctx, app);
              statusText.textContent = `🔒 本关已锁定，请先通过 ${LEVELS[idx - 1].label}`;
            } else {
              onClickReset();
            }
          }, 1800);
        } else {
          setTimeout(() => { hideBanner(); onClickReset(); }, 1800);
        }
      }
      return;
    }

    requestAnimationFrame(loop);
  });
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

// ---------- 行星大小切换 ----------

function changePlanetSize(newSize) {
  if (!PLANET_SIZES[newSize]) return;
  if (newSize === currentPlanetSize) return;  // 已选中，noop

  currentPlanetSize = newSize;

  // 切换 .btn-size.active（CSS 定义在 btn-size 组上，负责发光高亮）
  // 用 active 而非 btn-primary：CSS 只对 .btn-size.active 有青色发光样式
  for (const [key, btn] of Object.entries(SIZE_BUTTONS)) {
    if (!btn) continue;
    btn.classList.toggle("active", key === newSize);
  }

  // 如果 hint 提示显示中 → 重绘（确保 radius/mass 与当前 size 一致）
  if (hintActive) showHint();

  // ghost 跟随鼠标中 → 立刻更新半径让玩家看到
  const cp = currentPlanetParams();
  if (app.ghost && app.isDragging) app.ghost.radius = cp.radius;

  draw(ctx, app);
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

  // 关卡物理世界永远是原始尺寸（默认 800×600）
  // 每关为三档 size 预搜了独立 sweet spot：size_solutions[small/medium/large]
  // 优先取当前 size 对应的坐标，fallback 到 sol.planets（medium 原始位置）
  const sizeList = sol.size_solutions && sol.size_solutions[currentPlanetSize];
  const planetList = sizeList || sol.planets;
  const cp = currentPlanetParams();
  const hints = planetList.map(p => ({
    position: { x: p.x, y: p.y },
    radius: cp.radius,
    mass: cp.mass,
    label: p.label,
  }));

  app.hints = hints;
  hintActive = true;
  btnHint.classList.add("btn-primary");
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
