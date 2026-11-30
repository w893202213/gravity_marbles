"""有状态模拟引擎：编排物理与判定，管理行星与轨迹。"""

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
