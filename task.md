# 引力弹珠（Gravity Marbles）后端 Tasks

## 文件清单

| 操作 | 文件 | 职责 |
|------|------|------|
| 新建 | `gravity_marbles/vec2.py` | `Vec2` 向量类型与运算 |
| 新建 | `gravity_marbles/model.py` | `Planet`、`Level`、`SimState`、`SimStatus`、`SimResult` |
| 新建 | `gravity_marbles/physics.py` | `compute_acceleration`、`integrate` |
| 新建 | `gravity_marbles/level.py` | `load_level`、`level_from_dict` |
| 新建 | `gravity_marbles/engine.py` | `Engine` 类 |
| 新建 | `gravity_marbles/__init__.py` | 导出公共 API |
| 新建 | `tests/test_vec2.py` | Vec2 单元测试 |
| 新建 | `tests/test_physics.py` | 物理核心单元测试 |
| 新建 | `tests/test_level.py` | 关卡加载单元测试 |
| 新建 | `tests/test_engine.py` | 引擎单元测试 |
| 新建 | `tests/fixtures/level1.json` | 关卡加载测试用的示例关卡 |

## T1: Vec2 向量类型

**文件：** `gravity_marbles/vec2.py`、`tests/test_vec2.py`
**依赖：** 无
**步骤：**
1. 定义 `@dataclass(frozen=True) class Vec2`，字段 `x: float`、`y: float`。
2. 实现 `__add__`、`__sub__`、`__mul__`（标量）、`__truediv__`（标量）、`__neg__`。
3. 实现 `mag2()`（x²+y²）、`mag()`、`normalized()`、`dot(other)`。

**验证：** `python -m unittest tests.test_vec2 -v` 全部通过。

## T2: 数据模型

**文件：** `gravity_marbles/model.py`
**依赖：** T1
**步骤：**
1. 定义 `Planet`（id、position、mass、radius）。
2. 定义 `Level`（width、height、start、goal、goal_radius、initial_velocity、damping、gravity_constant、dt、max_steps、planets）。
3. 定义 `SimStatus` 枚举：RUNNING / WIN / LOSE_OUT_OF_BOUNDS / LOSE_COLLISION / LOSE_TIMEOUT。
4. 定义 `SimState`（position、velocity、step、status）与 `SimResult`（status、steps、trajectory）。

**验证：** `python -c "from gravity_marbles.model import Planet, Level, SimStatus; print(SimStatus.WIN.value)"` 输出 `win`。

## T3: 物理核心

**文件：** `gravity_marbles/physics.py`、`tests/test_physics.py`
**依赖：** T1、T2
**步骤：**
1. 实现 `compute_acceleration(pos, velocity, planets, G, damping) -> Vec2`：遍历行星按 `G*m/d²` 乘以指向行星的单位向量求和，再减去 `damping * velocity`；`d² < 1e-12` 时跳过该行星防止除零。
2. 实现 `integrate(pos, velocity, accel, dt) -> (Vec2, Vec2)`：半隐式欧拉，先 `v += a*dt` 再 `p += v*dt`。

**验证：** `python -m unittest tests.test_physics -v` 通过（单行星方向、双行星叠加、阻尼生效）。

## T4: 关卡加载

**文件：** `gravity_marbles/level.py`、`tests/test_level.py`、`tests/fixtures/level1.json`
**依赖：** T1、T2
**步骤：**
1. 实现 `level_from_dict(data) -> Level`：解析各字段并构造 `Vec2`/`Planet`。
2. 实现 `load_level(path) -> Level`：读 JSON 文件后调 `level_from_dict`。
3. 校验：宽高 > 0、质量 > 0、半径 > 0、`damping ∈ [0,1]`、`dt > 0`、`max_steps > 0`；不合法抛出 `ValueError`。
4. 编写示例关卡 `tests/fixtures/level1.json`。

**验证：** `python -m unittest tests.test_level -v` 通过（加载字段正确、非法输入抛错）。

## T5: 引擎核心

**文件：** `gravity_marbles/engine.py`、`tests/test_engine.py`
**依赖：** T3、T4
**步骤：**
1. `Engine(level, sample_interval=1)` 构造，`reset()` 初始化 `SimState`（位置=start、速度=initial_velocity、step=0、status=RUNNING），并清空轨迹。
2. `step()`：`step+=1` → 调 `compute_acceleration` + `integrate` → 按固定顺序判定：撞行星 → 出界 → 进终点 → `step >= max_steps` 超时；命中即置终态。
3. 每 `sample_interval` 步写入一个轨迹点；`run(max_steps=None)` 循环 `step()` 直到非 RUNNING。
4. `status()`、`state()`、`trajectory()` 读取接口。

**验证：** `python -m unittest tests.test_engine -v` 通过（胜、出界负、撞行星负、超时负、轨迹采样）。

## T6: 行星布置接口

**文件：** `gravity_marbles/engine.py`、`tests/test_engine.py`
**依赖：** T5
**步骤：**
1. `place_planet(position, mass, radius) -> Planet`：自动分配自增 id 并加入行星列表。
2. `move_planet(planet_id, position)`：按 id 更新位置；id 不存在抛 `KeyError`。
3. `remove_planet(planet_id)`：按 id 移除；id 不存在抛 `KeyError`。
4. `planets()`：返回当前行星列表副本。

**验证：** `python -m unittest tests.test_engine -v` 通过（放置后下一步按新列表计算、移动/移除生效、无效 id 抛错）。

## T7: 包导出

**文件：** `gravity_marbles/__init__.py`
**依赖：** T1–T6
**步骤：**
1. 导出 `Vec2`、`Planet`、`Level`、`SimState`、`SimStatus`、`SimResult`、`Engine`、`load_level`、`level_from_dict`、`compute_acceleration`、`integrate`。

**验证：** `python -c "import gravity_marbles as g; print(g.Engine, g.load_level)"` 无 `ImportError`。

## 执行顺序

```
T1 → T2 → T3 ↘
              → T5 → T6 → T7
         T4 ↗
```
