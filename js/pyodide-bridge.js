/**
 * Pyodide 桥接：启动 Pyodide，把本地 gravity_marbles 包源码写到 Pyodide FS，
 * 然后通过 pyodide.runPython 调用 Python Engine。
 *
 * 所有行星管理 / 物理调用都在 Python 侧同步执行，app.js 以 async 形式 await。
 */

let pyodide = null;
let levelData = null;
let readyPromise = null;

const PY_MODULE_FILES = [
  "__init__.py", "vec2.py", "model.py", "physics.py", "level.py", "engine.py",
];

// ---------- init ----------

export async function init() {
  if (readyPromise) return readyPromise;

  readyPromise = (async () => {
    if (typeof loadPyodide === "undefined") {
      throw new Error("Pyodide CDN 尚未加载 —— 检查 index.html 的 <script src>");
    }
    pyodide = await loadPyodide({
      indexURL: "https://cdn.jsdelivr.net/pyodide/v0.27.7/full/",
    });
    pyodide.FS.mkdir("/home/pyodide/gravity_marbles");

    for (const fname of PY_MODULE_FILES) {
      const resp = await fetch(`/gravity_marbles/${fname}`);
      if (!resp.ok) {
        throw new Error(`无法获取 gravity_marbles/${fname}: ${resp.status}`);
      }
      pyodide.FS.writeFile(
        `/home/pyodide/gravity_marbles/${fname}`,
        await resp.text(),
      );
    }
    pyodide.runPython("import gravity_marbles; from gravity_marbles.vec2 import Vec2; from gravity_marbles.model import Planet; from gravity_marbles.level import level_from_dict; from gravity_marbles.engine import Engine");
  })();

  return readyPromise;
}

// ---------- 内部工具 ----------

function _checkReady() {
  if (!pyodide) throw new Error("Pyodide 未初始化");
  const status = pyodide.runPython("engine is not None").toJs();
  if (!status) throw new Error("关卡未加载，请先调用 loadLevel()");
}

/**
 * 跑一段单行 Python 表达式（有返回值），把 Vec2 / Planet 列表序列化为 JS 对象。
 */
function _runPy(expr) {
  return pyodide.runPython(expr);
}

// ---------- 关卡 ----------

export async function loadLevel(levelName) {
  if (!pyodide) throw new Error("Pyodide 未初始化，请先调用 init()");
  const resp = await fetch(`/web/levels/${levelName}.json`);
  if (!resp.ok) throw new Error(`无法获取关卡 levels/${levelName}.json: ${resp.status}`);
  levelData = await resp.json();
  // JSON 嵌入 Python，避免 ffi 对象转换
  pyodide.runPython(`
import json
_dict = json.loads(${JSON.stringify(JSON.stringify(levelData))})
_level = level_from_dict(_dict)
engine = Engine(_level)
`);
}

// ---------- 物理 ----------

export async function step() {
  _checkReady();
  pyodide.runPython("engine.step()");
}

export async function reset() {
  _checkReady();
  pyodide.runPython("engine.reset()");
}

// ---------- 行星管理 ----------

export async function placePlanet(x, y, mass, radius) {
  _checkReady();
  const pyCode = `
_p = engine.place_planet(Vec2(${x}, ${y}), ${mass}, ${radius})
_p.id
`;
  return _runPy(pyCode).toJs();
}

export async function movePlanet(id, x, y) {
  _checkReady();
  pyodide.runPython(`engine.move_planet(${id}, Vec2(${x}, ${y}))`);
}

export async function removePlanet(id) {
  _checkReady();
  pyodide.runPython(`engine.remove_planet(${id})`);
}

// ---------- 查询 ----------

export function status() {
  _checkReady();
  return _runPy("engine.status().value").toJs();
}

export function state() {
  _checkReady();
  const r = _runPy(`
_s = engine.state()
(_s.position.x, _s.position.y, _s.velocity.x, _s.velocity.y, _s.step, _s.status.value)
`).toJs();
  return {
    position: { x: r[0], y: r[1] },
    velocity: { x: r[2], y: r[3] },
    step: r[4],
    status: r[5],
  };
}

export function planets() {
  _checkReady();
  const list = _runPy(`engine.planets()`);
  const out = [];
  for (const p of list.toJs()) {
    out.push({
      id: p.id.toJs(),
      position: { x: p.position.x.toJs(), y: p.position.y.toJs() },
      mass: p.mass.toJs(),
      radius: p.radius.toJs(),
    });
  }
  return out;
}

export function trajectory() {
  _checkReady();
  const list = _runPy(`engine.trajectory()`);
  const out = [];
  for (const v of list.toJs()) {
    out.push({ x: v.x.toJs(), y: v.y.toJs() });
  }
  return out;
}

export function level() {
  _checkReady();
  const r = _runPy(`
l = engine.level
(l.width, l.height,
 l.start.x, l.start.y,
 l.goal.x, l.goal.y, l.goal_radius,
 l.initial_velocity.x, l.initial_velocity.y,
 l.damping, l.gravity_constant, l.dt, l.max_steps)
`).toJs();
  return {
    width: r[0], height: r[1],
    start: { x: r[2], y: r[3] },
    goal: { x: r[4], y: r[5] },
    goal_radius: r[6],
    initial_velocity: { x: r[7], y: r[8] },
    damping: r[9], gravity_constant: r[10], dt: r[11], max_steps: r[12],
  };
}
