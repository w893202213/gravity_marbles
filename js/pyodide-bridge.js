/**
 * pyodide-bridge.js — 连接浏览器前端与 Python 物理引擎（Pyodide）。
 *
 * 关键设计：
 *   关卡物理世界**永远保持原始尺寸**（默认 800×600）。
 *   浏览器 canvas 尺寸可变，由 app.js 的 scale/offset 做等比缩放 + 居中。
 *   这样 sweet spot 在任何屏幕上都成立，物理世界不自欺欺人。
 */

import { PY_MODULE_CONTENTS } from "./_inline-data.js";
import { LEVELS } from "./_inline-data.js";

let pyodide = null;
let readyPromise = null;
let _engineReady = false;

let _currentLevelData = null;   // 当前关卡原始 JSON（800×600，不变）
let _levelName = null;
let _playerPlanets = [];        // 玩家行星的物理世界坐标（永远在 800×600 里）
let _initialPlanetIds = new Set();  // 关卡初始行星的 id（这些是障碍物，不能拖动/删除）

const PY_MODULE_FILES = [
  "__init__.py", "vec2.py", "model.py", "physics.py", "level.py", "engine.py",
];

function _checkReady() {
  if (!pyodide) throw new Error("Pyodide 未初始化");
  if (!_engineReady) throw new Error("关卡未加载，请先调用 loadLevel()");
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

    // 逐个写入（Python 源码内联在 PY_MODULE_CONTENTS）
    for (const fname of PY_MODULE_FILES) {
      const text = PY_MODULE_CONTENTS[fname];
      if (!text) throw new Error(`内联数据缺少 ${fname}`);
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

export async function loadLevel(levelName, /* canvasW, canvasH — 不再需要 */) {
  if (!pyodide) throw new Error("Pyodide 未初始化");
  _levelName = levelName;
  _playerPlanets = [];  // 切换关卡时清空玩家行星
  _initialPlanetIds = new Set();  // 重置初始行星标记

  const entry = LEVELS.find(l => l.id === levelName);
  if (!entry) throw new Error(`未知关卡: ${levelName}`);
  const data = JSON.parse(JSON.stringify(entry.data));

  // 关卡永远保持原始尺寸（默认 800×600），不做任何缩放
  _currentLevelData = data;

  // 给 Python Engine 构建关卡
  // 让引擎先跑起来一次 planets() 拉取初始 id，记录到 _initialPlanetIds
  pyodide.runPython(`
import json
_dict = json.loads(${JSON.stringify(JSON.stringify(data))})
_level = level_from_dict(_dict)
engine = Engine(_level)
print("[py] level:", _level.width, "x", _level.height,
      "goal=(", _level.goal.x, _level.goal.y, ")")
`);

  // 拉取初始行星 id 并标记（关卡初始的障碍物永远是"不可动"的）
  const initIdsJson = pyodide.runPython(`
import json
json.dumps([p.id for p in engine.planets()])
`);
  try {
    const ids = JSON.parse(initIdsJson);
    for (const id of ids) _initialPlanetIds.add(id);
    console.log(`[bridge] 初始障碍物行星 ${ids.length} 个: ids=${ids}`);
  } catch (e) {
    console.warn("[bridge] 解析初始行星 id 失败:", e);
  }

  _engineReady = true;
  console.log("[bridge] loadLevel OK:", levelName);
}

// resize 时 —— 物理世界不变，玩家行星坐标不变，只是不重建
export async function reloadLevel(/* canvasW, canvasH — 都不再需要 */) {
  // 关卡物理世界不变，Python Engine 状态不变，玩家行星不变
  // 所以这里什么都不用做（app.js 会自己 recomputeScale + draw）
  console.log("[bridge] reloadLevel — 物理世界不变，跳过");
}

// ---------- 物理 ----------

export async function step() {
  _checkReady();
  pyodide.runPython("engine.step()");
}

// 一次 runPython 做 step + 拉取所有数据 → 避免多帧并发 loop
export async function stepAndSnapshot() {
  _checkReady();
  const jsonStr = pyodide.runPython(`
import json
engine.step()
_status = engine.status().value
_state = engine.state()
_planets = engine.planets()
_trajectory = engine.trajectory()
json.dumps({
  "status": _status,
  "state": {
    "x": _state.position.x, "y": _state.position.y,
    "vx": _state.velocity.x, "vy": _state.velocity.y,
    "step": _state.step,
  },
  "planets": [
    {"id": p.id, "position": {"x": p.position.x, "y": p.position.y},
     "mass": p.mass, "radius": p.radius}
    for p in _planets
  ],
  "trajectory": [{"x": v.x, "y": v.y} for v in _trajectory],
})
`);
  return JSON.parse(jsonStr);
}

export async function reset() {
  _checkReady();
  pyodide.runPython("engine.reset()");
  _playerPlanets = [];
  // reset 不清除 _initialPlanetIds —— 关卡没变，初始障碍物还是那批
}

// ---------- 行星管理 ----------

export async function placePlanet(x, y, mass, radius) {
  _checkReady();
  // x, y, radius 都是物理世界单位（800×600 里的值）
  const id = pyodide.runPython(`
engine.place_planet(Vec2(${x}, ${y}), ${mass}, ${radius}).id
`);
  _playerPlanets.push({ position: { x, y }, mass, radius, id });
  return id;
}

export async function movePlanet(id, x, y) {
  _checkReady();
  pyodide.runPython(`engine.move_planet(${id}, Vec2(${x}, ${y}))`);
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

export function level() {
  return _currentLevelData;  // 800×600 原始数据
}

// 判断某个 planet id 是关卡初始障碍物（不可拖动/删除）还是玩家放置的
export function isInitialPlanet(id) {
  return _initialPlanetIds.has(id);
}

export async function state() {
  _checkReady();
  // 用 Python json.dumps + JS JSON.parse 彻底绕过 Pyodide PyProxy 层
  // 之前直接用 runPython dict 返回 PyProxy，虽然标量自动转但有边缘情况
  const jsonStr = pyodide.runPython(`
import json
_state = engine.state()
json.dumps({
  "x": _state.position.x,
  "y": _state.position.y,
  "vx": _state.velocity.x,
  "vy": _state.velocity.y,
  "step": _state.step,
  "status": _state.status.value,
})
`);
  const js = JSON.parse(jsonStr);
  return {
    position: { x: js.x, y: js.y },
    velocity: { x: js.vx, y: js.vy },
    step: js.step,
    status: js.status,
  };
}

export async function status() {
  _checkReady();
  // 同样用 json.dumps 确保是纯 JS 字符串
  return pyodide.runPython(`import json; json.dumps({"s": engine.status().value})`).then(j => JSON.parse(j).s);
}

export async function planets() {
  _checkReady();
  const jsonStr = pyodide.runPython(`
import json
json.dumps([
  {"id": p.id, "position": {"x": p.position.x, "y": p.position.y},
   "mass": p.mass, "radius": p.radius}
  for p in engine.planets()
])
`);
  return JSON.parse(jsonStr);
}

export async function trajectory() {
  _checkReady();
  const jsonStr = pyodide.runPython(`
import json
json.dumps([{"x": v.x, "y": v.y} for v in engine.trajectory()])
`);
  return JSON.parse(jsonStr);
}
