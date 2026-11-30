"""纯函数物理：引力叠加与数值积分。"""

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
