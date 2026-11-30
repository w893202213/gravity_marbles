/**
 * Pyodide 桥接：启动 Pyodide，把本地 gravity_marbles 包源码写到 Pyodide FS，
 * 然后通过 pyodide.runPython 调用 Python Engine。
 *
 * 关卡自适应：loadLevel/reloadLevel 接受 canvasW/canvasH，把关卡内所有
 * 坐标按比例缩放到画布尺寸。这样物理边界（出界判定）和渲染边界完全重合，
 * scale ≈ 1，offset ≈ 0，游戏场铺满整个 canvas。
 *
 * Python 基本类型（int/float/str/bool/None）和 list/dict/tuple 被 Pyodide 自动
 * 转换成 JS 对应值；只有自定义类实例（Vec2/Planet）返回 PyProxy，访问属性时
 * PyProxy 自动解包标量属性值。
 */

let pyodide = null;
let readyPromise = null;

const PY_MODULE_FILES = [
  "__init__.py", "vec2.py", "model.py", "physics.py", "level.py", "engine.py",
];

// ---------- 内部状态 ----------
let _engineReady = false;
let _originalLevelData = null;   // 关卡文件原始 JSON（未缩放）
let _levelName = null;
let _scaleSX = 1;                // 当前关卡 x 缩放（原始 width → canvasW）
let _scaleSY = 1;                // 当前关卡 y 缩放
let _playerPlanets = [];         // 玩家放置的行星（保存原始坐标系相对位置）

function _checkReady() {
  if (!pyodide) throw new Error("Pyodide 未初始化");
  if (!_engineReady) throw new Error("关卡未加载，请先调用 loadLevel()");
}

// ---------- 工具：缩放关卡 JSON ----------

function _scaleLevelData(data, canvasW, canvasH) {
  const sx = canvasW / data.width;
  const sy = canvasH / data.height;
  const sMin = Math.min(sx, sy);

  const d = JSON.parse(JSON.stringify(data));  // 深拷贝
  d.width = canvasW;
  d.height = canvasH;
  d.start.x *= sx; d.start.y *= sy;
  d.goal.x *= sx; d.goal.y *= sy;
  d.goal_radius *= sMin;
  for (const p of d.planets) {
    p.position.x *= sx;
    p.position.y *= sy;
    p.radius *= sMin;
    // mass 不变；id 保持不变（Python 端只在 reset 时用到）
  }
  return d;
}

// ---------- init ----------

export async function init() {
  if (readyPromise) return readyPromise;

  readyPromise = (async () => {
    if (typeof loadPyodide === "undefined") {
      throw new Error("Pyodide 尚未加载 —— 检查 index.html 的 <script src>");
    }
    console.log("[bridge] 开始加载 Pyodide ...");
    pyodide = await loadPyodide({ indexURL: "pyodide/" });
    console.log("[bridge] Pyodide ready");

    // 准备 sys.path 和 FS
    pyodide.runPython(`
import sys
sys.path.insert(0, "/home/pyodide")
`);
    pyodide.FS.mkdir("/home/pyodide/gravity_marbles");

    // 逐个 fetch 并写文件
    for (const fname of PY_MODULE_FILES) {
      const resp = await fetch(`/gravity_marbles/${fname}`);
      if (!resp.ok) throw new Error(`无法获取 gravity_marbles/${fname}: ${resp.status}`);
      const text = await resp.text();
      pyodide.FS.writeFile(`/home/pyodide/gravity_marbles/${fname}`, text);
    }
    console.log("[bridge] 6 个 Python 文件写入 FS");

    // 逐步 import
    const STEPS = [
      ["__init__",   "import gravity_marbles"],
      ["Vec2",       "from gravity_marbles.vec2 import Vec2"],
      ["model",      "from gravity_marbles.model import Planet, SimStatus"],
      ["level",      "from gravity_marbles.level import level_from_dict"],
      ["engine",     "from gravity_marbles.engine import Engine"],
    ];
    for (const [name, code] of STEPS) {
      try {
        pyodide.runPython(code);
        console.log(`[bridge] import OK: ${name}`);
      } catch (e) {
        try {
          const tb = pyodide.runPython("import traceback; traceback.format_exc()");
          console.error("[bridge] import FAIL:", name, "\nPython traceback:\n", tb);
        } catch (_) { /* ignore */ }
        throw new Error(`导入 ${name} 失败: ${e.message || e}`);
      }
    }
    console.log("[bridge] 所有模块导入成功");
  })();

  return readyPromise;
}

// ---------- 关卡 ----------

export async function loadLevel(levelName, canvasW, canvasH) {
  if (!pyodide) throw new Error("Pyodide 未初始化");
  _levelName = levelName;
  _playerPlanets = [];  // 切换关卡时清空玩家行星

  const resp = await fetch(`/web/levels/${levelName}.json`);
  if (!resp.ok) throw new Error(`无法获取关卡 levels/${levelName}.json: ${resp.status}`);
  const data = await resp.json();
  _originalLevelData = JSON.parse(JSON.stringify(data));

  await _applyLevelData(data, canvasW, canvasH);
  console.log("[bridge] loadLevel OK:", levelName, "canvas=", canvasW, "x", canvasH);
}

// resize 时重建关卡（保留玩家行星的相对位置）
export async function reloadLevel(canvasW, canvasH) {
  if (!_originalLevelData) return;

  // 先把当前玩家行星（JS 世界坐标）转成新 canvas 尺寸下的坐标
  // 玩家行星坐标是在上一次 _scaleSX/_scaleSY 下缩放后的，
  // 现在要转成新的 canvasW/canvasH：
  //   newX = oldX * (canvasW / (_originalLevelData.width * _scaleSX))
  // 简化：直接用 _scaleSX / _scaleSY 的倒数乘新 canvasW/canvasH 的比例
  const oldSX = _scaleSX, oldSY = _scaleSY;
  const newSX = canvasW / _originalLevelData.width;
  const newSY = canvasH / _originalLevelData.height;
  const sMinOld = Math.min(oldSX, oldSY);
  const sMinNew = Math.min(newSX, newSY);

  const migrated = _playerPlanets.map(p => ({
    // p.position.x 是旧 canvas 尺寸下的世界坐标
    // 原始关卡 width 下的相对坐标 = p.position.x / oldSX
    // 新 canvas 下的坐标 = 原始相对 * newSX
    x: p.position.x / oldSX * newSX,
    y: p.position.y / oldSY * newSY,
    radius: p.radius / sMinOld * sMinNew,
    mass: p.mass,
  }));

  await _applyLevelData(_originalLevelData, canvasW, canvasH);

  // 把迁移后的玩家行星重新放回 engine
  for (const p of migrated) {
    pyodide.runPython(`
engine.place_planet(Vec2(${p.x}, ${p.y}), ${p.mass}, ${p.radius})
`);
  }
  _playerPlanets = migrated;  // 坐标已更新为新 canvas 尺寸
  console.log("[bridge] reloadLevel OK:", canvasW, "x", canvasH,
    "planets kept:", migrated.length);
}

async function _applyLevelData(originalData, canvasW, canvasH) {
  const scaled = _scaleLevelData(originalData, canvasW, canvasH);
  _scaleSX = canvasW / originalData.width;
  _scaleSY = canvasH / originalData.height;

  pyodide.runPython(`
import json
_dict = json.loads(${JSON.stringify(JSON.stringify(scaled))})
_level = level_from_dict(_dict)
engine = Engine(_level)
print("[py] level:", _level.width, _level.height,
      "goal=(", _level.goal.x, _level.goal.y, ")",
      "planets=", len(engine.planets()))
`);
  _engineReady = true;
}

// ---------- 物理 ----------

export async function step() {
  _checkReady();
  pyodide.runPython("engine.step()");
}

export async function reset() {
  _checkReady();
  pyodide.runPython("engine.reset()");
  // reset 会把 engine 里的行星恢复为关卡自带的，玩家行星丢失
  // 所以需要重新 place 回玩家行星
  for (const p of _playerPlanets) {
    pyodide.runPython(`
engine.place_planet(Vec2(${p.position.x}, ${p.position.y}), ${p.mass}, ${p.radius})
`);
  }
}

// ---------- 行星管理 ----------

export async function placePlanet(x, y, mass, radius) {
  _checkReady();
  const id = pyodide.runPython(`
engine.place_planet(Vec2(${x}, ${y}), ${mass}, ${radius}).id
`);
  // 记录玩家行星（保存当前世界坐标，resize 时用于迁移）
  _playerPlanets.push({ position: { x, y }, mass, radius, id });
  return id;
}

export async function movePlanet(id, x, y) {
  _checkReady();
  pyodide.runPython(`engine.move_planet(${id}, Vec2(${x}, ${y}))`);
  // 更新记录
  for (const p of _playerPlanets) {
    if (p.id === id) { p.position = { x, y }; break; }
  }
}

export async function removePlanet(id) {
  _checkReady();
  pyodide.runPython(`engine.remove_planet(${id})`);
  _playerPlanets = _playerPlanets.filter(p => p.id !== id);
}

// ---------- 查询 ----------

export function status() {
  _checkReady();
  return pyodide.runPython("engine.status().value");
}

export function state() {
  _checkReady();
  const r = pyodide.runPython(`
_s = engine.state()
(_s.position.x, _s.position.y, _s.velocity.x, _s.velocity.y, _s.step, _s.status.value)
`);
  return {
    position: { x: r[0], y: r[1] },
    velocity: { x: r[2], y: r[3] },
    step: r[4],
    status: r[5],
  };
}

export function planets() {
  _checkReady();
  const list = pyodide.runPython("engine.planets()");
  const out = [];
  for (const p of list) {
    out.push({
      id: p.id,
      position: { x: p.position.x, y: p.position.y },
      mass: p.mass,
      radius: p.radius,
    });
  }
  return out;
}

export function trajectory() {
  _checkReady();
  const list = pyodide.runPython("engine.trajectory()");
  const out = [];
  for (const v of list) {
    out.push({ x: v.x, y: v.y });
  }
  return out;
}

export function level() {
  _checkReady();
  const r = pyodide.runPython(`
l = engine.level
(l.width, l.height,
 l.start.x, l.start.y,
 l.goal.x, l.goal.y, l.goal_radius,
 l.initial_velocity.x, l.initial_velocity.y,
 l.damping, l.gravity_constant, l.dt, l.max_steps)
`);
  return {
    width: r[0], height: r[1],
    start: { x: r[2], y: r[3] },
    goal: { x: r[4], y: r[5] },
    goal_radius: r[6],
    initial_velocity: { x: r[7], y: r[8] },
    damping: r[9], gravity_constant: r[10], dt: r[11], max_steps: r[12],
  };
}
