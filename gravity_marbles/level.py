"""JSON 关卡加载与校验。"""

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
