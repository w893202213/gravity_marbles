"""纯数据模型与状态枚举。"""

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
