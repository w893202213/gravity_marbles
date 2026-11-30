# 引力弹珠 · 前端技术方案（plan.md）

## 1. 架构概览

前端是纯静态页面，三层职责分离：

```
┌─────────────────────────────────────────────┐
│              index.html（DOM 层）              │
│  容器 + Canvas + 控制条 + 关卡下拉 + 状态横幅  │
└──────────────┬──────────────────────────────┘
               │ 事件（click / drag / keydown / 运行按钮）
               ▼
┌─────────────────────────────────────────────┐
│          app.js（编排层 / 状态机）             │
│  管理状态（Paused / Running）                  │
│  坐标映射（世界 ↔ 屏幕）、交互分发              │
│  驱动：每帧渲染 + 物理 step                    │
└──────────────┬──────────────────────────────┘
               │ 调用渲染 / 调用物理
     ┌─────────┴──────────┐
     ▼                     ▼
┌──────────────┐   ┌──────────────────────────┐
│ render.js    │   │ pyodide-bridge.js         │
│ Canvas 绘制   │   │ Pyodide 启动 / Python 调用 │
│ 10 个视觉元素│   │ engine.load_level()        │
│ 全部原生绘制  │   │ engine.step() / planets   │
└──────────────┘   └──────────────────────────┘
```

数据流：
- 关卡 JSON → `pyodide-bridge.loadLevel()` → Python `Engine` 实例
- 每帧：`pyodide-bridge.step()` → 读取 `engine.state()` / `engine.planets()` / `engine.trajectory()` → `render.js` 绘制
- 交互（放置 / 拖拽行星）→ 世界坐标换算 → `pyodide-bridge.placePlanet() / movePlanet() / removePlanet()`

## 2. 文件组织与职责

```
gravity_marbles/
├── docs/                          # 文档
│   ├── frontend-spec.md
│   └── frontend-visual-spec.md
├── gravity_marbles/               # Python 后端（已有）
├── images/                        # 视觉参考（不直接用在运行时）
├── tests/                         # Python 后端测试（已有）
└── web/                           # 前端新增目录（纯静态）
    ├── index.html                 # 页面入口：Canvas 容器 + 控制条 + 关卡下拉 + 状态横幅
    ├── css/
    │   └── main.css               # 页面布局、控制条样式、状态横幅样式
    ├── js/
    │   ├── pyodide-bridge.js      # Pyodide 启动 + Python 引擎调用桥接
    │   ├── app.js                 # 状态机（Paused / Running）、坐标映射、事件分发
    │   ├── render.js              # Canvas 2D 绘制（10 个元素全部原生画）
    │   ├── gravity-field.js       # 引力场采样 + 箭头绘制算法（前端独立实现）
    │   └── levels.js              # 关卡文件清单 + 默认关卡名
    └── levels/                    # 内置关卡（JSON）
        └── level1.json            # 复用后端已验证的关卡（从 tests/fixtures 拷）
```

| 文件 | 职责 | 依赖 |
|------|------|------|
| `web/index.html` | DOM 结构：Canvas 容器、控制条、关卡下拉、状态横幅、loading 遮罩 | — |
| `web/css/main.css` | 页面布局、控件样式、横幅 / loading 遮罩 | index.html |
| `web/js/pyodide-bridge.js` | `async init()` 加载 Pyodide、`install(gravity_marbles)`；封装 `loadLevel / step / reset / placePlanet / movePlanet / removePlanet / planets / trajectory / state / status` | Pyodide CDN |
| `web/js/app.js` | 全局状态（mode, engine, scale, offset, selectedPlanet, ghost）；`worldToScreen / screenToWorld` 坐标变换；事件监听（mouse / drag / keydown / 按钮）；`requestAnimationFrame` 主循环 | pyodide-bridge, render |
| `web/js/render.js` | `draw(ctx, world, state)` 单帧绘制：场、起点、终点、行星（含质量颜色映射）、ghost、引力场、轨迹、小球 | gravity-field |
| `web/js/gravity-field.js` | `sampleGrid(positions, masses, G, cols, rows, fieldW, fieldH)` — 给定行星列表和物理常数，返回采样点的加速度矢量网格 | — |
| `web/js/levels.js` | 关卡文件名数组 + 默认关卡名常量 | — |

## 3. 核心接口与数据结构

### pyodide-bridge.js（对 app.js 暴露）

```javascript
export async function init(): Promise<void>
export async function loadLevel(levelName: string): Promise<void>
export async function step(): Promise<void>
export async function reset(): Promise<void>
export async function placePlanet(x: number, y: number, mass: number, radius: number): Promise<int>
export async function movePlanet(id: int, x: number, y: number): Promise<void>
export async function removePlanet(id: int): Promise<void>
export function state(): { position:{x,y}, velocity:{x,y}, step:int, status:string }
export function status(): string           // "running" | "win" | "lose_*"
export function planets(): Array<{ id:int, position:{x,y}, mass:number, radius:number }>
export function trajectory(): Array<{x,y}>
export function level(): {
  width, height, start:{x,y}, goal:{x,y}, goal_radius,
  initial_velocity:{x,y}, damping, gravity_constant, dt, max_steps
}
```

### app.js 全局状态

```javascript
const app = {
  mode: "paused" | "running",
  level: null,
  scale: 1,
  offset: {x:0, y:0},
  canvasW: 0, canvasH: 0,
  selectedPlanetId: null,
  ghost: null,
  isDragging: false,
  draggedPlanetId: null,
}
```

### 坐标变换（app.js）

```javascript
worldToScreen(wx: number, wy: number): {x: number, y: number}
screenToWorld(sx: number, sy: number): {x: number, y: number}
```

### render.js

```javascript
draw(ctx: CanvasRenderingContext2D, app: object): void
// 内部固定顺序：背景 → 引力场 → 起点/终点 → 行星 → ghost → 轨迹 → 小球 → 边界
```

### gravity-field.js

```javascript
sampleGrid(
  planets: Array<{position:{x,y}, mass, radius}>,
  G: number,
  width: number,
  height: number,
  cols: number = 20,
  rows: number = 15
): Array<Array<{ax: number, ay: number}>>
```

注意：**阻尼不参与引力场显示**（阻尼是每步对速度的衰减，不是空间力场）。

## 4. Pyodide 安装策略

`gravity_marbles` 是本地包（不在 PyPI 上），Pyodide 需要把它加到浏览器的 Python sys.path。

**方案**：页面加载时 `fetch('../../gravity_marbles/*.py')` — 把后端包目录下每个 `.py` 文件读成字符串，在 Pyodide 的虚拟文件系统（`pyodide.FS`）里写到 `/home/pyodide/gravity_marbles/` 目录，然后即可 `import gravity_marbles`。

具体步骤（`pyodide-bridge.init()` 内部）：

```
1. 加载 Pyodide CDN（版本 0.26.x，稳定版）
2. 用 pyodide.FS.mkdir 创建 /home/pyodide/gravity_marbles/
3. fetch gravity_marbles/__init__.py → 写入 FS
   fetch gravity_marbles/vec2.py     → 写入 FS
   fetch gravity_marbles/model.py    → 写入 FS
   fetch gravity_marbles/physics.py  → 写入 FS
   fetch gravity_marbles/level.py    → 写入 FS
   fetch gravity_marbles/engine.py   → 写入 FS
4. pyodide.runPython("import gravity_marbles") — 验证导入成功
5. 标记 ready = true，隐藏 loading 遮罩
```

**为什么不用 micropip 装 wheel**：本项目只有 6 个 `.py` 小文件，打 wheel + 注册 PyPI 都不必要；直接 fetch 源码更简单，且 Pyodide 的 FS 写入是同步 API，浏览器端包加载一次就常驻内存，无后续开销。

**相对路径**：前端文件在 `web/` 子目录，fetch 路径是 `../gravity_marbles/xxx.py`。关卡 JSON 在 `web/levels/`，fetch 路径是 `levels/level1.json`。

**注意**：Pyodide 的 `.runPython()` 是同步的（单线程模拟），所以每次 call 之后 Promise 才 resolve，天然不会出现 JS 和 Python 并发问题。

## 5. 主循环与技术决策

### 主循环（app.js）

```
requestAnimationFrame → 每帧：
  1. 若 mode === "running"：调用 pyodide-bridge.step()
     - Python 内部 dt 已固定（关卡配置），前端不做额外插值
     - 如果引擎返回终态（status !== "running"）：切 mode → "paused"，显示横幅
  2. render.js.draw(ctx, app) — 清屏 + 绘制全部 10 个元素
  3. if mode === "running"：继续下一帧
     else（paused）：仅渲染一次，不循环（避免空转 CPU）
```

**为什么 Running 态一帧只做一次 step**：Python 引擎已经按固定 dt 积分，一帧一 step 与后端物理完全同步。如果前端 fps > 关卡 1/dt（常见），则部分帧渲染重复状态，这是可接受的（视觉上就是匀速运动）；反之外界 dt 较大（低 fps），也不会丢步，Python 内部 step 计数真实反映仿真时间。

### 行星默认参数（app.js 常量）

```javascript
const DEFAULTS = {
  planetMass: 50,
  planetRadius: 15,
  ghostMassMultiplier: 1.0,
}
```

### 质量颜色映射（render.js）

行星颜色按 `mass` 在 `[0, mass_max]` 上做归一化，映射到 HSL 色轮：
- `mass = 0`（不存在）→ 跳过
- `mass` 从低到高 → HSL 色相从冷（紫红 / 蓝）到暖（红 / 橙 / 黄），亮度从 30% → 70%
- `mass_max` 取当前关卡内所有初始行星 mass 的最大值（运行中玩家放置的行星也参与更新）

### 技术决策表

| 决策点 | 选择 | 理由 |
|--------|------|------|
| Python 包加载方式 | fetch 源码 → Pyodide.FS | 只有 6 个 .py 文件，无需 wheel 打包 |
| 引力场计算位置 | 前端独立 JS（gravity-field.js） | 显示层只需要加速度矢量，无需 Python step 的积分，避免每帧 round-trip |
| 主循环驱动 | requestAnimationFrame + 每帧 1 step | 与 Python 固定 dt 完全对齐，确定性保真 |
| 画布适配 | 监听 resize，重算 scale / offset | 保证整场可见、居中 |
| 重力常数 G | 读取 `level.gravity_constant` | 与后端完全一致 |
| 阻尼 | 不参与引力场显示 | 阻尼是速度衰减，不是空间力场 |
| Pyodide 版本 | 0.26.x（最新稳定） | 稳定、文档齐全 |
| 构建方式 | 无构建 | 用户已定纯 HTML + CDN |
| 模块组织 | ES Modules（`<script type="module">`） | 浏览器原生支持，零工具链 |
