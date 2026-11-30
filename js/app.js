/**
 * 应用主入口：状态机、坐标映射、事件监听、主循环。
 */
import * as bridge from "./pyodide-bridge.js";
import { draw } from "./render.js";
import { LEVELS, DEFAULT_LEVEL } from "./levels.js";

// ---------- 全局配置 ----------

const PLANET_DEFAULTS = {
  mass: 50,
  radius: 15,
};

const STATUS_TO_BANNER = {
  win: { text: "胜 利", cls: "win" },
  lose_out_of_bounds: { text: "失败：小球出界", cls: "lose" },
  lose_collision: { text: "失败：撞上行星", cls: "lose" },
  lose_timeout: { text: "失败：超时", cls: "lose" },
};

// ---------- 应用状态 ----------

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
  isDragging: false,
  draggedPlanetId: null,
};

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

// ---------- 启动 ----------

let initialized = false;  // init + loadLevel 完成后才允许刷新状态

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
  } catch (err) {
    console.error("[init] FAILED:", err);
    loadingText.textContent = "加载失败：" + err.message;
  }
}

// ---------- 关卡 ----------

function setupLevelSelect() {
  for (const name of LEVELS) {
    const opt = document.createElement("option");
    opt.value = name;
    opt.textContent = name;
    if (name === DEFAULT_LEVEL) opt.selected = true;
    levelSelect.appendChild(opt);
  }
}

async function loadLevel(name) {
  await bridge.loadLevel(name);
  app.level = bridge.level();
  recomputeScale();
  refreshState();
  app.mode = "paused";
  hideBanner();
}

// ---------- 画布 / 坐标 ----------

function resizeCanvas() {
  const wrap = canvas.parentElement;
  const w = wrap.clientWidth;
  const h = wrap.clientHeight;

  // 根据 devicePixelRatio 放高清
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.floor(w * dpr);
  canvas.height = Math.floor(h * dpr);
  canvas.style.width = w + "px";
  canvas.style.height = h + "px";

  app.canvasW = w;   // CSS 逻辑像素
  app.canvasH = h;
  app.dpr = dpr;

  if (app.level) recomputeScale();
  // 立即重绘（否则 resize 会留残影）—— 但初始化未完成时跳过
  if (initialized) {
    refreshState();
    draw(ctx, app);
  }
}

function recomputeScale() {
  // 直接让 level 铺满 canvas，不做居中留白
  const sW = app.canvasW / app.level.width;
  const sH = app.canvasH / app.level.height;
  app.scale = Math.min(sW, sH);  // 保持 level 宽高比
  const drawW = app.level.width * app.scale;
  const drawH = app.level.height * app.scale;
  // 居中平移（如果宽高比不完全匹配，会在长轴留黑边）
  app.offset = {
    x: (app.canvasW - drawW) / 2,
    y: (app.canvasH - drawH) / 2,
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

function bindEvents() {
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
    draw(ctx, app);
  }
}

function onCanvasMouseUp() {
  if (!app.isDragging) return;

  if (app.ghost.isNew) {
    // 放置新行星
    bridge.placePlanet(
      app.ghost.position.x,
      app.ghost.position.y,
      PLANET_DEFAULTS.mass,
      PLANET_DEFAULTS.radius,
    ).then((newId) => {
      refreshState();
      app.selectedPlanetId = newId;
      updateDeleteBtn();
      draw(ctx, app);
    });
  } else if (app.draggedPlanetId !== null) {
    bridge.movePlanet(
      app.draggedPlanetId,
      app.ghost.position.x,
      app.ghost.position.y,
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

// ---------- 启动 ----------

bootstrap();
