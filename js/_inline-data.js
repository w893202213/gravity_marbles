/**
 * 内联数据：Python 引擎源码 + 关卡 JSON（含 solution 推荐通关方案）
 * 所有 solution.planets 统一 mass=60, radius=10，与 PLANET_DEFAULTS 一致
 */

export const PY_MODULE_CONTENTS = {
  "__init__.py": `"""引力弹珠（Gravity Marbles）模拟引擎。"""

from .engine import Engine
from .level import level_from_dict, load_level
from .model import Level, Planet, SimResult, SimState, SimStatus
from .physics import compute_acceleration, integrate
from .vec2 import Vec2

__all__ = [
    "Engine",
    "Level",
    "Planet",
    "SimResult",
    "SimState",
    "SimStatus",
    "Vec2",
    "compute_acceleration",
    "integrate",
    "level_from_dict",
    "load_level",
]
`,
  "vec2.py": `"""二维向量与基础运算。"""

from __future__ import annotations

import math
from dataclasses import dataclass


@dataclass(frozen=True)
class Vec2:
    x: float
    y: float

    def __add__(self, other: "Vec2") -> "Vec2":
        return Vec2(self.x + other.x, self.y + other.y)

    def __sub__(self, other: "Vec2") -> "Vec2":
        return Vec2(self.x - other.x, self.y - other.y)

    def __mul__(self, scalar: float) -> "Vec2":
        return Vec2(self.x * scalar, self.y * scalar)

    __rmul__ = __mul__

    def __truediv__(self, scalar: float) -> "Vec2":
        return Vec2(self.x / scalar, self.y / scalar)

    def __neg__(self) -> "Vec2":
        return Vec2(-self.x, -self.y)

    def mag2(self) -> float:
        return self.x * self.x + self.y * self.y

    def mag(self) -> float:
        return math.sqrt(self.mag2())

    def normalized(self) -> "Vec2":
        m = self.mag()
        if m == 0.0:
            return Vec2(0.0, 0.0)
        return self / m

    def dot(self, other: "Vec2") -> float:
        return self.x * other.x + self.y * other.y
`,
  "model.py": `"""纯数据模型与状态枚举。"""

from __future__ import annotations

from dataclasses import dataclass, field
from enum import Enum

from .vec2 import Vec2


@dataclass
class Planet:
    id: int
    position: Vec2
    mass: float  # > 0
    radius: float  # > 0


@dataclass
class Level:
    width: float  # 场宽
    height: float  # 场高
    start: Vec2  # 小球起点
    goal: Vec2  # 终点中心
    goal_radius: float  # 终点判定半径
    initial_velocity: Vec2  # 小球初速度
    damping: float  # 每步阻尼系数（0..1）
    gravity_constant: float  # 引力常数 G
    dt: float  # 固定步长（秒）
    max_steps: int  # 最大步数，超时判负
    planets: list[Planet] = field(default_factory=list)  # 初始行星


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
    trajectory: list[Vec2]
`,
  "physics.py": `"""纯函数物理：引力叠加与数值积分。"""

from __future__ import annotations

from typing import Sequence

from .model import Planet
from .vec2 import Vec2

_EPS = 1e-12


def compute_acceleration(
    pos: Vec2,
    velocity: Vec2,
    planets: Sequence[Planet],
    G: float,
    damping: float,
) -> Vec2:
    """计算小球加速度：所有行星反平方引力矢量和，减去阻尼项。

    按行星列表顺序求和，保证确定性。
    """
    accel = Vec2(0.0, 0.0)
    for planet in planets:
        delta = planet.position - pos
        d2 = delta.mag2()
        if d2 < _EPS:
            continue  # 太近则跳过，防止除零
        d = delta.mag()
        direction = delta / d
        accel = accel + direction * (G * planet.mass / d2)
    accel = accel - velocity * damping
    return accel


def integrate(pos: Vec2, velocity: Vec2, accel: Vec2, dt: float) -> tuple[Vec2, Vec2]:
    """半隐式欧拉：先更新速度，再用新速度更新位置。"""
    new_velocity = velocity + accel * dt
    new_pos = pos + new_velocity * dt
    return new_pos, new_velocity
`,
  "level.py": `"""JSON 关卡加载与校验。"""

from __future__ import annotations

import json
from typing import Any

from .model import Level, Planet
from .vec2 import Vec2


def _vec2(data: Any) -> Vec2:
    if not isinstance(data, dict) or "x" not in data or "y" not in data:
        raise ValueError("向量字段必须为 {'x': float, 'y': float}")
    return Vec2(float(data["x"]), float(data["y"]))


def level_from_dict(data: dict) -> Level:
    """从字典构造 Level，字段缺失或非法时抛出 ValueError。"""
    try:
        width = float(data["width"])
        height = float(data["height"])
        start = _vec2(data["start"])
        goal = _vec2(data["goal"])
        goal_radius = float(data["goal_radius"])
        initial_velocity = _vec2(data.get("initial_velocity", {"x": 0.0, "y": 0.0}))
        damping = float(data["damping"])
        gravity_constant = float(data["gravity_constant"])
        dt = float(data["dt"])
        max_steps = int(data["max_steps"])
    except KeyError as e:
        raise ValueError(f"关卡缺少字段: {e.args[0]}") from e
    except (TypeError, ValueError) as e:
        raise ValueError(f"关卡字段类型错误: {e}") from e

    if width <= 0 or height <= 0:
        raise ValueError("场宽和场高必须大于 0")
    if goal_radius <= 0:
        raise ValueError("goal_radius 必须大于 0")
    if not 0.0 <= damping <= 1.0:
        raise ValueError("damping 必须在 [0, 1] 区间")
    if dt <= 0:
        raise ValueError("dt 必须大于 0")
    if max_steps <= 0:
        raise ValueError("max_steps 必须大于 0")

    planets: list[Planet] = []
    for i, p in enumerate(data.get("planets", [])):
        pos = _vec2(p["position"])
        mass = float(p["mass"])
        radius = float(p["radius"])
        if mass <= 0:
            raise ValueError(f"行星 {i} 的 mass 必须大于 0")
        if radius <= 0:
            raise ValueError(f"行星 {i} 的 radius 必须大于 0")
        pid = int(p.get("id", i + 1))
        planets.append(Planet(id=pid, position=pos, mass=mass, radius=radius))

    return Level(
        width=width,
        height=height,
        start=start,
        goal=goal,
        goal_radius=goal_radius,
        initial_velocity=initial_velocity,
        damping=damping,
        gravity_constant=gravity_constant,
        dt=dt,
        max_steps=max_steps,
        planets=planets,
    )


def load_level(path: str) -> Level:
    """从 JSON 文件加载关卡。"""
    with open(path, "r", encoding="utf-8") as f:
        data = json.load(f)
    return level_from_dict(data)
`,
  "engine.py": `"""有状态模拟引擎：编排物理与判定，管理行星与轨迹。"""

from __future__ import annotations

from .model import Level, Planet, SimResult, SimState, SimStatus
from .physics import compute_acceleration, integrate
from .vec2 import Vec2


class Engine:
    def __init__(self, level: Level, sample_interval: int = 1):
        self.level = level
        self.sample_interval = sample_interval
        self._planets: list[Planet] = []
        self._state = SimState(
            position=Vec2(0.0, 0.0),
            velocity=Vec2(0.0, 0.0),
            step=0,
            status=SimStatus.RUNNING,
        )
        self._trajectory: list[Vec2] = []
        self._next_id = 1
        self.reset()

    def reset(self) -> None:
        self._planets = [
            Planet(id=p.id, position=p.position, mass=p.mass, radius=p.radius)
            for p in self.level.planets
        ]
        self._state = SimState(
            position=self.level.start,
            velocity=self.level.initial_velocity,
            step=0,
            status=SimStatus.RUNNING,
        )
        self._trajectory = [self.level.start]
        self._next_id = max((p.id for p in self._planets), default=0) + 1

    def step(self) -> None:
        if self._state.status != SimStatus.RUNNING:
            return
        state = self._state
        state.step += 1

        accel = compute_acceleration(
            state.position,
            state.velocity,
            self._planets,
            self.level.gravity_constant,
            self.level.damping,
        )
        pos, vel = integrate(state.position, state.velocity, accel, self.level.dt)
        state.position = pos
        state.velocity = vel

        state.status = self._judge(pos)

        if state.step % self.sample_interval == 0:
            self._trajectory.append(pos)

    def run(self, max_steps: int | None = None) -> SimResult:
        limit = max_steps if max_steps is not None else self.level.max_steps
        while self._state.status == SimStatus.RUNNING and self._state.step < limit:
            self.step()
        return self.result()

    def status(self) -> SimStatus:
        return self._state.status

    def state(self) -> SimState:
        return self._state

    def trajectory(self) -> list[Vec2]:
        return list(self._trajectory)

    def result(self) -> SimResult:
        return SimResult(
            status=self._state.status,
            steps=self._state.step,
            trajectory=list(self._trajectory),
        )

    def place_planet(self, position: Vec2, mass: float, radius: float) -> Planet:
        planet = Planet(id=self._next_id, position=position, mass=mass, radius=radius)
        self._next_id += 1
        self._planets.append(planet)
        return planet

    def move_planet(self, planet_id: int, position: Vec2) -> None:
        for i, planet in enumerate(self._planets):
            if planet.id == planet_id:
                self._planets[i] = Planet(
                    id=planet.id,
                    position=position,
                    mass=planet.mass,
                    radius=planet.radius,
                )
                return
        raise KeyError(f"行星 {planet_id} 不存在")

    def remove_planet(self, planet_id: int) -> None:
        for i, planet in enumerate(self._planets):
            if planet.id == planet_id:
                del self._planets[i]
                return
        raise KeyError(f"行星 {planet_id} 不存在")

    def planets(self) -> list[Planet]:
        return list(self._planets)

    def _judge(self, pos: Vec2) -> SimStatus:
        for planet in self._planets:
            if (pos - planet.position).mag() <= planet.radius:
                return SimStatus.LOSE_COLLISION
        if (
            pos.x < 0.0
            or pos.x > self.level.width
            or pos.y < 0.0
            or pos.y > self.level.height
        ):
            return SimStatus.LOSE_OUT_OF_BOUNDS
        if (pos - self.level.goal).mag() <= self.level.goal_radius:
            return SimStatus.WIN
        if self._state.step >= self.level.max_steps:
            return SimStatus.LOSE_TIMEOUT
        return SimStatus.RUNNING
`
};

export const LEVELS = [
  { id: "level1", label: "第 1 关", data: {"width": 800, "height": 600, "start": {"x": 100, "y": 300}, "goal": {"x": 500, "y": 300}, "goal_radius": 55, "initial_velocity": {"x": 7, "y": -1.2}, "damping": 0.025, "gravity_constant": 26, "dt": 1.0, "max_steps": 4000, "planets": []}, solution: {"hint": "小球初速度偏上，在终点左下方放一颗行星，把轨迹压回终点圆（区域很宽，放心放）", "planets": [{"x": 520, "y": 310, "mass": 60, "radius": 10, "label": "推荐"}]} },
  { id: "level2", label: "第 2 关", data: {"width": 800, "height": 600, "start": {"x": 100, "y": 300}, "goal": {"x": 500, "y": 300}, "goal_radius": 50, "initial_velocity": {"x": 7, "y": -1.2}, "damping": 0.022, "gravity_constant": 45, "dt": 1.0, "max_steps": 4000, "planets": []}, solution: {"hint": "同样是偏上的轨迹，引力更强一些，在终点下方放行星拉回", "planets": [{"x": 520, "y": 310, "mass": 60, "radius": 10, "label": "推荐"}]} },
  { id: "level3", label: "第 3 关", data: {"width": 800, "height": 600, "start": {"x": 120, "y": 460}, "goal": {"x": 620, "y": 160}, "goal_radius": 45, "initial_velocity": {"x": 6.0, "y": -3.6}, "damping": 0.018, "gravity_constant": 52, "dt": 1.0, "max_steps": 4000, "planets": []}, solution: {"hint": "对角线关卡，在终点附近放行星修正偏航，把小球吸进终点", "planets": [{"x": 640, "y": 150, "mass": 60, "radius": 10, "label": "推荐"}]} },
  { id: "level4", label: "第 4 关", data: {"width": 800, "height": 600, "start": {"x": 100, "y": 150}, "goal": {"x": 660, "y": 460}, "goal_radius": 40, "initial_velocity": {"x": 5.4, "y": 2.6}, "damping": 0.015, "gravity_constant": 55, "dt": 1.0, "max_steps": 4000, "planets": [{"id": 1, "position": {"x": 650, "y": 100}, "mass": 60, "radius": 12}]}, solution: {"hint": "右上角有一颗干扰行星会带偏小球，在终点下方放行星抵消扰动", "planets": [{"x": 640, "y": 470, "mass": 60, "radius": 10, "label": "推荐"}]} },
  { id: "level5", label: "第 5 关", data: {"width": 800, "height": 600, "start": {"x": 100, "y": 150}, "goal": {"x": 650, "y": 450}, "goal_radius": 36, "initial_velocity": {"x": 5.2, "y": 2.5}, "damping": 0.012, "gravity_constant": 76, "dt": 1.0, "max_steps": 4000, "planets": [{"id": 1, "position": {"x": 380, "y": 300}, "mass": 100, "radius": 14}]}, solution: {"hint": "中央障碍会挡下小球，在下方放一颗行星牵引小球绕过障碍", "planets": [{"x": 560, "y": 550, "mass": 60, "radius": 10, "label": "推荐"}]} },
  { id: "level6", label: "第 6 关", data: {"width": 800, "height": 600, "start": {"x": 150, "y": 500}, "goal": {"x": 700, "y": 120}, "goal_radius": 32, "initial_velocity": {"x": 5.0, "y": -3.4}, "damping": 0.01, "gravity_constant": 92, "dt": 1.0, "max_steps": 4000, "planets": [{"id": 1, "position": {"x": 420, "y": 300}, "mass": 95, "radius": 14}]}, solution: {"hint": "反向大对角，挡路行星截断直线路径，在上方放行星牵引绕行", "planets": [{"x": 440, "y": 110, "mass": 60, "radius": 10, "label": "推荐"}]} },
  { id: "level7", label: "第 7 关", data: {"width": 800, "height": 600, "start": {"x": 80, "y": 300}, "goal": {"x": 720, "y": 300}, "goal_radius": 28, "initial_velocity": {"x": 7.2, "y": 0.8}, "damping": 0.008, "gravity_constant": 102, "dt": 1.0, "max_steps": 4000, "planets": [{"id": 1, "position": {"x": 330, "y": 150}, "mass": 75, "radius": 12}, {"id": 2, "position": {"x": 500, "y": 460}, "mass": 75, "radius": 12}]}, solution: {"hint": "两颗行星上下夹击，在走廊右侧放行星稳住小球，穿过夹缝", "planets": [{"x": 640, "y": 350, "mass": 60, "radius": 10, "label": "推荐"}]} },
  { id: "level8", label: "第 8 关", data: {"width": 800, "height": 600, "start": {"x": 100, "y": 100}, "goal": {"x": 700, "y": 500}, "goal_radius": 24, "initial_velocity": {"x": 5.8, "y": 3.4}, "damping": 0.006, "gravity_constant": 112, "dt": 1.0, "max_steps": 4000, "planets": [{"id": 1, "position": {"x": 280, "y": 430}, "mass": 100, "radius": 13}, {"id": 2, "position": {"x": 600, "y": 180}, "mass": 100, "radius": 13}]}, solution: {"hint": "双侧引力扰动，在中场放一颗行星修正被带偏的轨迹", "planets": [{"x": 600, "y": 390, "mass": 60, "radius": 10, "label": "推荐"}]} },
  { id: "level9", label: "第 9 关", data: {"width": 800, "height": 600, "start": {"x": 80, "y": 80}, "goal": {"x": 720, "y": 520}, "goal_radius": 21, "initial_velocity": {"x": 6.5, "y": 3.8}, "damping": 0.005, "gravity_constant": 126, "dt": 1.0, "max_steps": 4000, "planets": [{"id": 1, "position": {"x": 280, "y": 420}, "mass": 140, "radius": 14}, {"id": 2, "position": {"x": 550, "y": 200}, "mass": 140, "radius": 14}, {"id": 3, "position": {"x": 640, "y": 380}, "mass": 120, "radius": 12}]}, solution: {"hint": "三颗行星连环偏转、终点很小，在终点旁放行星做最后微调", "planets": [{"x": 680, "y": 550, "mass": 60, "radius": 10, "label": "推荐"}]} },
  { id: "level10", label: "第 10 关", data: {"width": 800, "height": 600, "start": {"x": 60, "y": 540}, "goal": {"x": 740, "y": 80}, "goal_radius": 18, "initial_velocity": {"x": 6.2, "y": -3.9}, "damping": 0.004, "gravity_constant": 142, "dt": 1.0, "max_steps": 4000, "planets": [{"id": 1, "position": {"x": 260, "y": 260}, "mass": 140, "radius": 14}, {"id": 2, "position": {"x": 470, "y": 420}, "mass": 140, "radius": 14}, {"id": 3, "position": {"x": 620, "y": 200}, "mass": 130, "radius": 13}]}, solution: {"hint": "终极挑战：极小终点 + 三星引力场，在终点上方精准微调入环", "planets": [{"x": 640, "y": 230, "mass": 60, "radius": 10, "label": "推荐"}]} }
];

export const DEFAULT_LEVEL = "level1";
