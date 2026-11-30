/**
 * Pyodide 桥接：启动 Pyodide，把本地 gravity_marbles 包源码写到 Pyodide FS，
 * 然后通过 pyodide.runPython 调用 Python Engine。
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

    // 逐步 import（有异常就把 traceback 抛到 Console）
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
        // Pyodide 0.27: catch ExitStatus 后 runPython traceback.format_exc() 能拿到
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

// ---------- 内部 ----------

let _engineReady = false;

function _checkReady() {
  if (!pyodide) throw new Error("Pyodide 未初始化");
  if (!_engineReady) throw new Error("关卡未加载，请先调用 loadLevel()");
}

// ---------- 关卡 ----------

export async function loadLevel(levelName) {
  if (!pyodide) throw new Error("Pyodide 未初始化");
  const resp = await fetch(`/web/levels/${levelName}.json`);
  if (!resp.ok) throw new Error(`无法获取关卡 levels/${levelName}.json: ${resp.status}`);
  const data = await resp.json();
  pyodide.runPython(`
import json
_dict = json.loads(${JSON.stringify(JSON.stringify(data))})
_level = level_from_dict(_dict)
engine = Engine(_level)
print("[py] level:", _level.width, _level.height,
      "goal=(", _level.goal.x, _level.goal.y, ")",
      "goal_radius=", _level.goal_radius,
      "start=(", _level.start.x, _level.start.y, ")",
      "planets=", len(engine.planets()))
`);
  _engineReady = true;
  console.log("[bridge] loadLevel OK:", levelName);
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
  // runPython 最后一个表达式的值返回给 JS；返回 int（planet.id）
  return pyodide.runPython(`
engine.place_planet(Vec2(${x}, ${y}), ${mass}, ${radius}).id
`);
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
  // engine.status() 是 SimStatus 枚举，.value 返回字符串
  return pyodide.runPython("engine.status().value");
}

export function state() {
  _checkReady();
  // tuple 自动转 JS Array，每个元素都是标量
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
  // engine.planets() 返回 list[Planet] → JS Array of PyProxy
  const list = pyodide.runPython("engine.planets()");
  const out = [];
  for (const p of list) {
    out.push({
      id: p.id,                        // int → JS number
      position: { x: p.position.x, y: p.position.y },  // Vec2 PyProxy .x → JS number
      mass: p.mass,                    // float → JS number
      radius: p.radius,                // float → JS number
    });
  }
  return out;
}

export function trajectory() {
  _checkReady();
  // list[Vec2] → JS Array of PyProxy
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
