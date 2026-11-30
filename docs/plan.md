# 引力弹珠（Gravity Marbles）后端 Plan

## 架构概览
后端是一个纯 Python 包 `gravity_marbles`，内部五层，职责单一：

- **vec2** — 二维向量 `Vec2`，封装加/减/数乘/模长/归一化等，全引擎共用。
- **model** — 纯数据模型：`Planet`、`Level`、`SimState`、`SimStatus`（枚举）、`SimResult`。
- **physics** — 纯函数物理：给定「位置 + 速度 + 行星列表 + 参数」算出加速度并积分，不持有任何状态。
- **level** — JSON 关卡加载与校验，产出 `Level`。
- **engine** — 有状态引擎 `Engine`：持有当前状态与行星列表，提供 `step` / `reset` / 放置·移动·移除行星 / 轨迹 / 状态查询，内部按固定顺序调用 physics 与判定。

数据流单向：`level 加载 → Level`，`Engine(Level)` 持有 `SimState`，`step()` 调 `physics` 积分，再调判定更新 `status`，并把采样点写入轨迹。

## 核心数据结构

```python
# vec2.py
@dataclass(frozen=True)
class Vec2:
    x: float
    y: float
    # __add__ __sub__ __mul__ __truediv__ __neg__
    # mag2() -> float, mag() -> float, normalized() -> Vec2
    # dot(other) -> float
```

```python
# model.py
@dataclass
class Planet:
    id: int
    position: Vec2
    mass: float      # > 0
    radius: float    # > 0

@dataclass
class Level:
    width: float            # 场宽
    height: float           # 场高
    start: Vec2             # 小球起点
    goal: Vec2              # 终点中心
    goal_radius: float      # 终点判定半径
    initial_velocity: Vec2  # 小球初速度
    damping: float          # 每步阻尼系数（0..1）
    gravity_constant: float # 引力常数 G
    dt: float               # 固定步长（秒）
    max_steps: int          # 最大步数，超时判负
    planets: list[Planet]   # 初始行星

class SimStatus(Enum):
    RUNNING = "running"
    WIN = "win"
    LOSE_OUT_OF_BOUNDS = "lose_out_of_bounds"
    LOSE_COLLISION = "lose_collision"
    LOSE_TIMEOUT = "lose_timeout"

@dataclass
class SimState:
    position: Vec2
    velocity: Vec2
    step: int
    status: SimStatus

@dataclass
class SimResult:
    status: SimStatus
    steps: int
    trajectory: list[Vec2]   # 按采样间隔记录
```

## 模块设计

### 模块 A：vec2.py
- **职责**：二维向量与运算。
- **对外接口**：`Vec2`（不可变 dataclass），`+ - * /` 运算符重载、`mag2()`、`mag()`、`normalized()`、`dot()`。
- **依赖**：无。

### 模块 B：model.py
- **职责**：定义所有纯数据模型与状态枚举。
- **对外接口**：`Planet`、`Level`、`SimState`、`SimStatus`、`SimResult`。
- **依赖**：`vec2`。

### 模块 C：physics.py
- **职责**：纯函数物理——引力叠加与数值积分，无状态。
- **对外接口**：
  - `compute_acceleration(pos, velocity, planets, G, damping) -> Vec2`（反平方叠加 + 阻尼，按行星列表顺序求和保证确定性）
  - `integrate(pos, velocity, accel, dt) -> (Vec2, Vec2)`（半隐式欧拉）
- **依赖**：`vec2`、`model`。

### 模块 D：level.py
- **职责**：从 JSON 文件/字典加载并校验关卡。
- **对外接口**：
  - `load_level(path: str) -> Level`
  - `level_from_dict(data: dict) -> Level`
- **依赖**：`vec2`、`model`。

### 模块 E：engine.py
- **职责**：有状态引擎，编排物理与判定，管理行星与轨迹。
- **对外接口**（`Engine` 类）：
  - `reset()`、`step()`、`run(max_steps=None)`、`status()`、`state()`、`trajectory()`
  - `place_planet(position, mass, radius)`、`move_planet(planet_id, position)`、`remove_planet(planet_id)`、`planets()`
- **依赖**：`vec2`、`model`、`physics`、`level`。

## 模块交互

**单步调用链（`Engine.step()` 内部，顺序固定）**

```
step += 1
physics.compute_acceleration(pos, vel, planets, G, damping)  → accel
physics.integrate(pos, vel, accel, dt)                        → (new_pos, new_vel)
判定（固定顺序）：
  1. 撞行星表面  → LOSE_COLLISION
  2. 出界        → LOSE_OUT_OF_BOUNDS
  3. 进终点区域  → WIN
  4. step >= max_steps → LOSE_TIMEOUT
命中任一即终止，否则保持 RUNNING 并写轨迹采样点
```

## 文件组织

```
gravity_marbles/
├── __init__.py     # 导出公共 API
├── vec2.py         # Vec2
├── model.py        # Planet、Level、SimState、SimStatus、SimResult
├── physics.py      # compute_acceleration、integrate
├── level.py        # load_level、level_from_dict
└── engine.py       # Engine
tests/
├── test_vec2.py
├── test_physics.py
├── test_level.py
└── test_engine.py
```

## 技术决策

| 决策点 | 选择 | 理由 |
|--------|------|------|
| 数值积分 | 半隐式欧拉（先更新速度再更新位置） | 比显式欧拉稳定、不漂移，实现简单，够用 |
| 向量实现 | 纯 Python `float` + 自定义 `Vec2` | 零依赖；标量 IEEE754 运算可复现，满足确定性 |
| 阻尼模型 | 每步速度乘以 `(1 - damping)` | 简单可控，防无限振荡，`damping ∈ [0,1]` |
| 确定性保证 | 固定 `dt` + 按行星列表顺序求和 | 同一输入→同一输出，可回放、可测试 |
| 小球碰撞 | 小球视为质点，球心距 ≤ 行星半径即判撞 | 无球半径需求，最简单一致 |
| 终点判定 | 球心距终点中心 ≤ `goal_radius` | 与行星碰撞口径一致 |
| 轨迹采样 | `run`/`step` 传入 `sample_interval`，默认每步记录 | 采样间隔可配置，不污染 `Level` 模型 |
| 测试框架 | 标准库 `unittest` | 零依赖，`python -m unittest` 直接跑 |
| 打包 | 暂不引入 `pyproject.toml`，包目录放仓库根 | 保持最小，后续接前端/CLI 时再补 |
