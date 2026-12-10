export const PY_MODULE_CONTENTS = {
  "gravity_marbles/__init__.py": "\"\"\"\u5f15\u529b\u5f39\u73e0\uff08Gravity Marbles\uff09\u6a21\u62df\u5f15\u64ce\u3002\"\"\"\n\nfrom .engine import Engine\nfrom .level import level_from_dict, load_level\nfrom .model import Level, Planet, SimResult, SimState, SimStatus\nfrom .physics import compute_acceleration, integrate\nfrom .vec2 import Vec2\n\n__all__ = [\n    \"Engine\",\n    \"Level\",\n    \"Planet\",\n    \"SimResult\",\n    \"SimState\",\n    \"SimStatus\",\n    \"Vec2\",\n    \"compute_acceleration\",\n    \"integrate\",\n    \"level_from_dict\",\n    \"load_level\",\n]\n",
  "gravity_marbles/engine.py": "\"\"\"\u6709\u72b6\u6001\u6a21\u62df\u5f15\u64ce\uff1a\u7f16\u6392\u7269\u7406\u4e0e\u5224\u5b9a\uff0c\u7ba1\u7406\u884c\u661f\u4e0e\u8f68\u8ff9\u3002\"\"\"\n\nfrom __future__ import annotations\n\nfrom .model import Level, Planet, SimResult, SimState, SimStatus\nfrom .physics import compute_acceleration, integrate\nfrom .vec2 import Vec2\n\n\nclass Engine:\n    def __init__(self, level: Level, sample_interval: int = 1):\n        self.level = level\n        self.sample_interval = sample_interval\n        self._planets: list[Planet] = []\n        self._state = SimState(\n            position=Vec2(0.0, 0.0),\n            velocity=Vec2(0.0, 0.0),\n            step=0,\n            status=SimStatus.RUNNING,\n        )\n        self._trajectory: list[Vec2] = []\n        self._next_id = 1\n        self.reset()\n\n    def reset(self) -> None:\n        self._planets = [\n            Planet(id=p.id, position=p.position, mass=p.mass, radius=p.radius)\n            for p in self.level.planets\n        ]\n        self._state = SimState(\n            position=self.level.start,\n            velocity=self.level.initial_velocity,\n            step=0,\n            status=SimStatus.RUNNING,\n        )\n        self._trajectory = [self.level.start]\n        self._next_id = max((p.id for p in self._planets), default=0) + 1\n\n    def step(self) -> None:\n        if self._state.status != SimStatus.RUNNING:\n            return\n        state = self._state\n        state.step += 1\n\n        accel = compute_acceleration(\n            state.position,\n            state.velocity,\n            self._planets,\n            self.level.gravity_constant,\n            self.level.damping,\n        )\n        pos, vel = integrate(state.position, state.velocity, accel, self.level.dt)\n        state.position = pos\n        state.velocity = vel\n\n        state.status = self._judge(pos)\n\n        if state.step % self.sample_interval == 0:\n            self._trajectory.append(pos)\n\n    def run(self, max_steps: int | None = None) -> SimResult:\n        limit = max_steps if max_steps is not None else self.level.max_steps\n        while self._state.status == SimStatus.RUNNING and self._state.step < limit:\n            self.step()\n        return self.result()\n\n    def status(self) -> SimStatus:\n        return self._state.status\n\n    def state(self) -> SimState:\n        return self._state\n\n    def trajectory(self) -> list[Vec2]:\n        return list(self._trajectory)\n\n    def result(self) -> SimResult:\n        return SimResult(\n            status=self._state.status,\n            steps=self._state.step,\n            trajectory=list(self._trajectory),\n        )\n\n    def place_planet(self, position: Vec2, mass: float, radius: float) -> Planet:\n        planet = Planet(id=self._next_id, position=position, mass=mass, radius=radius)\n        self._next_id += 1\n        self._planets.append(planet)\n        return planet\n\n    def move_planet(self, planet_id: int, position: Vec2) -> None:\n        for i, planet in enumerate(self._planets):\n            if planet.id == planet_id:\n                self._planets[i] = Planet(\n                    id=planet.id,\n                    position=position,\n                    mass=planet.mass,\n                    radius=planet.radius,\n                )\n                return\n        raise KeyError(f\"\u884c\u661f {planet_id} \u4e0d\u5b58\u5728\")\n\n    def remove_planet(self, planet_id: int) -> None:\n        for i, planet in enumerate(self._planets):\n            if planet.id == planet_id:\n                del self._planets[i]\n                return\n        raise KeyError(f\"\u884c\u661f {planet_id} \u4e0d\u5b58\u5728\")\n\n    def planets(self) -> list[Planet]:\n        return list(self._planets)\n\n    def _judge(self, pos: Vec2) -> SimStatus:\n        for planet in self._planets:\n            if (pos - planet.position).mag() <= planet.radius:\n                return SimStatus.LOSE_COLLISION\n        if (\n            pos.x < 0.0\n            or pos.x > self.level.width\n            or pos.y < 0.0\n            or pos.y > self.level.height\n        ):\n            return SimStatus.LOSE_OUT_OF_BOUNDS\n        if (pos - self.level.goal).mag() <= self.level.goal_radius:\n            return SimStatus.WIN\n        if self._state.step >= self.level.max_steps:\n            return SimStatus.LOSE_TIMEOUT\n        return SimStatus.RUNNING\n",
  "gravity_marbles/level.py": "\"\"\"JSON \u5173\u5361\u52a0\u8f7d\u4e0e\u6821\u9a8c\u3002\"\"\"\n\nfrom __future__ import annotations\n\nimport json\nfrom typing import Any\n\nfrom .model import Level, Planet\nfrom .vec2 import Vec2\n\n\ndef _vec2(data: Any) -> Vec2:\n    if not isinstance(data, dict) or \"x\" not in data or \"y\" not in data:\n        raise ValueError(\"\u5411\u91cf\u5b57\u6bb5\u5fc5\u987b\u4e3a {'x': float, 'y': float}\")\n    return Vec2(float(data[\"x\"]), float(data[\"y\"]))\n\n\ndef level_from_dict(data: dict) -> Level:\n    \"\"\"\u4ece\u5b57\u5178\u6784\u9020 Level\uff0c\u5b57\u6bb5\u7f3a\u5931\u6216\u975e\u6cd5\u65f6\u629b\u51fa ValueError\u3002\"\"\"\n    try:\n        width = float(data[\"width\"])\n        height = float(data[\"height\"])\n        start = _vec2(data[\"start\"])\n        goal = _vec2(data[\"goal\"])\n        goal_radius = float(data[\"goal_radius\"])\n        initial_velocity = _vec2(data.get(\"initial_velocity\", {\"x\": 0.0, \"y\": 0.0}))\n        damping = float(data[\"damping\"])\n        gravity_constant = float(data[\"gravity_constant\"])\n        dt = float(data[\"dt\"])\n        max_steps = int(data[\"max_steps\"])\n    except KeyError as e:\n        raise ValueError(f\"\u5173\u5361\u7f3a\u5c11\u5b57\u6bb5: {e.args[0]}\") from e\n    except (TypeError, ValueError) as e:\n        raise ValueError(f\"\u5173\u5361\u5b57\u6bb5\u7c7b\u578b\u9519\u8bef: {e}\") from e\n\n    if width <= 0 or height <= 0:\n        raise ValueError(\"\u573a\u5bbd\u548c\u573a\u9ad8\u5fc5\u987b\u5927\u4e8e 0\")\n    if goal_radius <= 0:\n        raise ValueError(\"goal_radius \u5fc5\u987b\u5927\u4e8e 0\")\n    if not 0.0 <= damping <= 1.0:\n        raise ValueError(\"damping \u5fc5\u987b\u5728 [0, 1] \u533a\u95f4\")\n    if dt <= 0:\n        raise ValueError(\"dt \u5fc5\u987b\u5927\u4e8e 0\")\n    if max_steps <= 0:\n        raise ValueError(\"max_steps \u5fc5\u987b\u5927\u4e8e 0\")\n\n    planets: list[Planet] = []\n    for i, p in enumerate(data.get(\"planets\", [])):\n        pos = _vec2(p[\"position\"])\n        mass = float(p[\"mass\"])\n        radius = float(p[\"radius\"])\n        if mass <= 0:\n            raise ValueError(f\"\u884c\u661f {i} \u7684 mass \u5fc5\u987b\u5927\u4e8e 0\")\n        if radius <= 0:\n            raise ValueError(f\"\u884c\u661f {i} \u7684 radius \u5fc5\u987b\u5927\u4e8e 0\")\n        pid = int(p.get(\"id\", i + 1))\n        planets.append(Planet(id=pid, position=pos, mass=mass, radius=radius))\n\n    return Level(\n        width=width,\n        height=height,\n        start=start,\n        goal=goal,\n        goal_radius=goal_radius,\n        initial_velocity=initial_velocity,\n        damping=damping,\n        gravity_constant=gravity_constant,\n        dt=dt,\n        max_steps=max_steps,\n        planets=planets,\n    )\n\n\ndef load_level(path: str) -> Level:\n    \"\"\"\u4ece JSON \u6587\u4ef6\u52a0\u8f7d\u5173\u5361\u3002\"\"\"\n    with open(path, \"r\", encoding=\"utf-8\") as f:\n        data = json.load(f)\n    return level_from_dict(data)\n",
  "gravity_marbles/model.py": "\"\"\"\u7eaf\u6570\u636e\u6a21\u578b\u4e0e\u72b6\u6001\u679a\u4e3e\u3002\"\"\"\n\nfrom __future__ import annotations\n\nfrom dataclasses import dataclass, field\nfrom enum import Enum\n\nfrom .vec2 import Vec2\n\n\n@dataclass\nclass Planet:\n    id: int\n    position: Vec2\n    mass: float  # > 0\n    radius: float  # > 0\n\n\n@dataclass\nclass Level:\n    width: float  # \u573a\u5bbd\n    height: float  # \u573a\u9ad8\n    start: Vec2  # \u5c0f\u7403\u8d77\u70b9\n    goal: Vec2  # \u7ec8\u70b9\u4e2d\u5fc3\n    goal_radius: float  # \u7ec8\u70b9\u5224\u5b9a\u534a\u5f84\n    initial_velocity: Vec2  # \u5c0f\u7403\u521d\u901f\u5ea6\n    damping: float  # \u6bcf\u6b65\u963b\u5c3c\u7cfb\u6570\uff080..1\uff09\n    gravity_constant: float  # \u5f15\u529b\u5e38\u6570 G\n    dt: float  # \u56fa\u5b9a\u6b65\u957f\uff08\u79d2\uff09\n    max_steps: int  # \u6700\u5927\u6b65\u6570\uff0c\u8d85\u65f6\u5224\u8d1f\n    planets: list[Planet] = field(default_factory=list)  # \u521d\u59cb\u884c\u661f\n\n\nclass SimStatus(Enum):\n    RUNNING = \"running\"\n    WIN = \"win\"\n    LOSE_OUT_OF_BOUNDS = \"lose_out_of_bounds\"\n    LOSE_COLLISION = \"lose_collision\"\n    LOSE_TIMEOUT = \"lose_timeout\"\n\n\n@dataclass\nclass SimState:\n    position: Vec2\n    velocity: Vec2\n    step: int\n    status: SimStatus\n\n\n@dataclass\nclass SimResult:\n    status: SimStatus\n    steps: int\n    trajectory: list[Vec2]\n",
  "gravity_marbles/physics.py": "\"\"\"\u7eaf\u51fd\u6570\u7269\u7406\uff1a\u5f15\u529b\u53e0\u52a0\u4e0e\u6570\u503c\u79ef\u5206\u3002\"\"\"\n\nfrom __future__ import annotations\n\nfrom typing import Sequence\n\nfrom .model import Planet\nfrom .vec2 import Vec2\n\n_EPS = 1e-12\n\n\ndef compute_acceleration(\n    pos: Vec2,\n    velocity: Vec2,\n    planets: Sequence[Planet],\n    G: float,\n    damping: float,\n) -> Vec2:\n    \"\"\"\u8ba1\u7b97\u5c0f\u7403\u52a0\u901f\u5ea6\uff1a\u6240\u6709\u884c\u661f\u53cd\u5e73\u65b9\u5f15\u529b\u77e2\u91cf\u548c\uff0c\u51cf\u53bb\u963b\u5c3c\u9879\u3002\n\n    \u6309\u884c\u661f\u5217\u8868\u987a\u5e8f\u6c42\u548c\uff0c\u4fdd\u8bc1\u786e\u5b9a\u6027\u3002\n    \"\"\"\n    accel = Vec2(0.0, 0.0)\n    for planet in planets:\n        delta = planet.position - pos\n        d2 = delta.mag2()\n        if d2 < _EPS:\n            continue  # \u592a\u8fd1\u5219\u8df3\u8fc7\uff0c\u9632\u6b62\u9664\u96f6\n        d = delta.mag()\n        direction = delta / d\n        accel = accel + direction * (G * planet.mass / d2)\n    accel = accel - velocity * damping\n    return accel\n\n\ndef integrate(pos: Vec2, velocity: Vec2, accel: Vec2, dt: float) -> tuple[Vec2, Vec2]:\n    \"\"\"\u534a\u9690\u5f0f\u6b27\u62c9\uff1a\u5148\u66f4\u65b0\u901f\u5ea6\uff0c\u518d\u7528\u65b0\u901f\u5ea6\u66f4\u65b0\u4f4d\u7f6e\u3002\"\"\"\n    new_velocity = velocity + accel * dt\n    new_pos = pos + new_velocity * dt\n    return new_pos, new_velocity\n",
  "gravity_marbles/vec2.py": "\"\"\"\u4e8c\u7ef4\u5411\u91cf\u4e0e\u57fa\u7840\u8fd0\u7b97\u3002\"\"\"\n\nfrom __future__ import annotations\n\nimport math\nfrom dataclasses import dataclass\n\n\n@dataclass(frozen=True)\nclass Vec2:\n    x: float\n    y: float\n\n    def __add__(self, other: \"Vec2\") -> \"Vec2\":\n        return Vec2(self.x + other.x, self.y + other.y)\n\n    def __sub__(self, other: \"Vec2\") -> \"Vec2\":\n        return Vec2(self.x - other.x, self.y - other.y)\n\n    def __mul__(self, scalar: float) -> \"Vec2\":\n        return Vec2(self.x * scalar, self.y * scalar)\n\n    __rmul__ = __mul__\n\n    def __truediv__(self, scalar: float) -> \"Vec2\":\n        return Vec2(self.x / scalar, self.y / scalar)\n\n    def __neg__(self) -> \"Vec2\":\n        return Vec2(-self.x, -self.y)\n\n    def mag2(self) -> float:\n        return self.x * self.x + self.y * self.y\n\n    def mag(self) -> float:\n        return math.sqrt(self.mag2())\n\n    def normalized(self) -> \"Vec2\":\n        m = self.mag()\n        if m == 0.0:\n            return Vec2(0.0, 0.0)\n        return self / m\n\n    def dot(self, other: \"Vec2\") -> float:\n        return self.x * other.x + self.y * other.y\n"
};

export const LEVELS = [
  {
    id: "level1",
    label: "\u7b2c 1 \u5173",
    max_fails: 0,
    data: {
      width: 800,
      height: 600,
      start: {
        x: 100,
        y: 300
      },
      goal: {
        x: 650,
        y: 300
      },
      goal_radius: 55,
      initial_velocity: {
        x: 6.0,
        y: 1.62
      },
      damping: 0.025,
      gravity_constant: 26,
      dt: 1.0,
      max_steps: 4000,
      planets: [

      ]
    },
    solution: {
      hint: "G=26 \u5f15\u529b\u4e0b\uff0c\u628a\u884c\u661f\u653e\u5230\u80fd\u628a\u5f39\u73e0\u5438\u8fdb\u7eff\u8272\u7ec8\u70b9\u7684\u4f4d\u7f6e",
      planets: [
        {
          x: 612,
          y: 308,
          mass: 60,
          radius: 10,
          label: "\u63a8\u8350"
        }
      ],
      size_solutions: {
        small: [
          {
            x: 626,
            y: 266,
            mass: 35,
            radius: 7,
            label: "\u63a8\u8350"
          }
        ],
        medium: [
          {
            x: 612,
            y: 308,
            mass: 60,
            radius: 10,
            label: "\u63a8\u8350"
          }
        ],
        large: [
          {
            x: 626,
            y: 308,
            mass: 90,
            radius: 13,
            label: "\u63a8\u8350"
          }
        ]
      }
    }
  },
  {
    id: "level2",
    label: "\u7b2c 2 \u5173",
    max_fails: 0,
    data: {
      width: 800,
      height: 600,
      start: {
        x: 100,
        y: 300
      },
      goal: {
        x: 650,
        y: 300
      },
      goal_radius: 54,
      initial_velocity: {
        x: 6.05,
        y: 2.73
      },
      damping: 0.02391,
      gravity_constant: 33,
      dt: 1.0,
      max_steps: 4000,
      planets: [

      ]
    },
    solution: {
      hint: "G=33 \u5f15\u529b\u4e0b\uff0c\u628a\u884c\u661f\u653e\u5230\u80fd\u628a\u5f39\u73e0\u5438\u8fdb\u7eff\u8272\u7ec8\u70b9\u7684\u4f4d\u7f6e",
      planets: [
        {
          x: 626,
          y: 266,
          mass: 60,
          radius: 10,
          label: "\u63a8\u8350"
        }
      ],
      size_solutions: {
        small: [
          {
            x: 626,
            y: 266,
            mass: 35,
            radius: 7,
            label: "\u63a8\u8350"
          }
        ],
        medium: [
          {
            x: 626,
            y: 266,
            mass: 60,
            radius: 10,
            label: "\u63a8\u8350"
          }
        ],
        large: [
          {
            x: 626,
            y: 280,
            mass: 90,
            radius: 13,
            label: "\u63a8\u8350"
          }
        ]
      }
    }
  },
  {
    id: "level3",
    label: "\u7b2c 3 \u5173",
    max_fails: 0,
    data: {
      width: 800,
      height: 600,
      start: {
        x: 100,
        y: 300
      },
      goal: {
        x: 650,
        y: 300
      },
      goal_radius: 54,
      initial_velocity: {
        x: 6.1,
        y: 2.97
      },
      damping: 0.0231,
      gravity_constant: 41,
      dt: 1.0,
      max_steps: 4000,
      planets: [

      ]
    },
    solution: {
      hint: "G=41 \u5f15\u529b\u4e0b\uff0c\u628a\u884c\u661f\u653e\u5230\u80fd\u628a\u5f39\u73e0\u5438\u8fdb\u7eff\u8272\u7ec8\u70b9\u7684\u4f4d\u7f6e",
      planets: [
        {
          x: 626,
          y: 280,
          mass: 60,
          radius: 10,
          label: "\u63a8\u8350"
        }
      ],
      size_solutions: {
        small: [
          {
            x: 626,
            y: 266,
            mass: 35,
            radius: 7,
            label: "\u63a8\u8350"
          }
        ],
        medium: [
          {
            x: 626,
            y: 280,
            mass: 60,
            radius: 10,
            label: "\u63a8\u8350"
          }
        ],
        large: [
          {
            x: 626,
            y: 294,
            mass: 90,
            radius: 13,
            label: "\u63a8\u8350"
          }
        ]
      }
    }
  },
  {
    id: "level4",
    label: "\u7b2c 4 \u5173",
    max_fails: 0,
    data: {
      width: 800,
      height: 600,
      start: {
        x: 100,
        y: 300
      },
      goal: {
        x: 650,
        y: 300
      },
      goal_radius: 53,
      initial_velocity: {
        x: 6.15,
        y: 2.28
      },
      damping: 0.02238,
      gravity_constant: 48,
      dt: 1.0,
      max_steps: 4000,
      planets: [
        {
          id: 1,
          position: {
            x: 694,
            y: 489
          },
          mass: 108,
          radius: 11
        }
      ]
    },
    solution: {
      hint: "G=48 \u5f15\u529b\u4e0b\uff0c\u628a\u884c\u661f\u653e\u5230\u80fd\u628a\u5f39\u73e0\u5438\u8fdb\u7eff\u8272\u7ec8\u70b9\u7684\u4f4d\u7f6e",
      planets: [
        {
          x: 472,
          y: 140,
          mass: 60,
          radius: 10,
          label: "\u63a8\u8350"
        }
      ],
      size_solutions: {
        small: [
          {
            x: 574,
            y: 340,
            mass: 35,
            radius: 7,
            label: "\u63a8\u8350"
          }
        ],
        medium: [
          {
            x: 472,
            y: 140,
            mass: 60,
            radius: 10,
            label: "\u63a8\u8350"
          }
        ],
        large: [
          {
            x: 574,
            y: 200,
            mass: 90,
            radius: 13,
            label: "\u63a8\u8350"
          }
        ]
      }
    }
  },
  {
    id: "level5",
    label: "\u7b2c 5 \u5173",
    max_fails: 0,
    data: {
      width: 800,
      height: 600,
      start: {
        x: 100,
        y: 300
      },
      goal: {
        x: 650,
        y: 300
      },
      goal_radius: 52,
      initial_velocity: {
        x: 6.2,
        y: 0.86
      },
      damping: 0.0217,
      gravity_constant: 56,
      dt: 1.0,
      max_steps: 4000,
      planets: [
        {
          id: 1,
          position: {
            x: 419,
            y: 134
          },
          mass: 115,
          radius: 14
        }
      ]
    },
    solution: {
      hint: "G=56 \u5f15\u529b\u4e0b\uff0c\u628a\u884c\u661f\u653e\u5230\u80fd\u628a\u5f39\u73e0\u5438\u8fdb\u7eff\u8272\u7ec8\u70b9\u7684\u4f4d\u7f6e",
      planets: [
        {
          x: 408,
          y: 272,
          mass: 60,
          radius: 10,
          label: "\u63a8\u8350"
        }
      ],
      size_solutions: {
        small: [
          {
            x: 406,
            y: 270,
            mass: 35,
            radius: 7,
            label: "\u63a8\u8350"
          }
        ],
        medium: [
          {
            x: 408,
            y: 272,
            mass: 60,
            radius: 10,
            label: "\u63a8\u8350"
          }
        ],
        large: [
          {
            x: 456,
            y: 250,
            mass: 90,
            radius: 13,
            label: "\u63a8\u8350"
          }
        ]
      }
    }
  },
  {
    id: "level6",
    label: "\u7b2c 6 \u5173",
    max_fails: 0,
    data: {
      width: 800,
      height: 600,
      start: {
        x: 100,
        y: 300
      },
      goal: {
        x: 650,
        y: 300
      },
      goal_radius: 52,
      initial_velocity: {
        x: 6.26,
        y: -0.82
      },
      damping: 0.02105,
      gravity_constant: 64,
      dt: 1.0,
      max_steps: 4000,
      planets: [

      ]
    },
    solution: {
      hint: "G=64 \u5f15\u529b\u4e0b\uff0c\u628a\u884c\u661f\u653e\u5230\u80fd\u628a\u5f39\u73e0\u5438\u8fdb\u7eff\u8272\u7ec8\u70b9\u7684\u4f4d\u7f6e",
      planets: [
        {
          x: 626,
          y: 308,
          mass: 60,
          radius: 10,
          label: "\u63a8\u8350"
        }
      ],
      size_solutions: {
        small: [
          {
            x: 626,
            y: 280,
            mass: 35,
            radius: 7,
            label: "\u63a8\u8350"
          }
        ],
        medium: [
          {
            x: 626,
            y: 308,
            mass: 60,
            radius: 10,
            label: "\u63a8\u8350"
          }
        ],
        large: [
          {
            x: 640,
            y: 280,
            mass: 90,
            radius: 13,
            label: "\u63a8\u8350"
          }
        ]
      }
    }
  },
  {
    id: "level7",
    label: "\u7b2c 7 \u5173",
    max_fails: 0,
    data: {
      width: 800,
      height: 600,
      start: {
        x: 100,
        y: 300
      },
      goal: {
        x: 650,
        y: 300
      },
      goal_radius: 51,
      initial_velocity: {
        x: 6.31,
        y: -2.25
      },
      damping: 0.02043,
      gravity_constant: 71,
      dt: 1.0,
      max_steps: 4000,
      planets: [
        {
          id: 1,
          position: {
            x: 381,
            y: 456
          },
          mass: 89,
          radius: 12
        },
        {
          id: 2,
          position: {
            x: 174,
            y: 479
          },
          mass: 102,
          radius: 13
        }
      ]
    },
    solution: {
      hint: "G=71 \u5f15\u529b\u4e0b\uff0c\u628a\u884c\u661f\u653e\u5230\u80fd\u628a\u5f39\u73e0\u5438\u8fdb\u7eff\u8272\u7ec8\u70b9\u7684\u4f4d\u7f6e",
      planets: [
        {
          x: 732,
          y: 124,
          mass: 60,
          radius: 10,
          label: "\u63a8\u8350"
        }
      ],
      size_solutions: {
        small: [
          {
            x: 630,
            y: 200,
            mass: 35,
            radius: 7,
            label: "\u63a8\u8350"
          }
        ],
        medium: [
          {
            x: 732,
            y: 124,
            mass: 60,
            radius: 10,
            label: "\u63a8\u8350"
          }
        ],
        large: [
          {
            x: 700,
            y: 536,
            mass: 90,
            radius: 13,
            label: "\u63a8\u8350"
          }
        ]
      }
    }
  },
  {
    id: "level8",
    label: "\u7b2c 8 \u5173",
    max_fails: 0,
    data: {
      width: 800,
      height: 600,
      start: {
        x: 100,
        y: 300
      },
      goal: {
        x: 650,
        y: 300
      },
      goal_radius: 50,
      initial_velocity: {
        x: 6.36,
        y: -2.97
      },
      damping: 0.01983,
      gravity_constant: 79,
      dt: 1.0,
      max_steps: 4000,
      planets: [

      ]
    },
    solution: {
      hint: "G=79 \u5f15\u529b\u4e0b\uff0c\u628a\u884c\u661f\u653e\u5230\u80fd\u628a\u5f39\u73e0\u5438\u8fdb\u7eff\u8272\u7ec8\u70b9\u7684\u4f4d\u7f6e",
      planets: [
        {
          x: 598,
          y: 252,
          mass: 60,
          radius: 10,
          label: "\u63a8\u8350"
        }
      ],
      size_solutions: {
        small: [
          {
            x: 616,
            y: 298,
            mass: 35,
            radius: 7,
            label: "\u63a8\u8350"
          }
        ],
        medium: [
          {
            x: 598,
            y: 252,
            mass: 60,
            radius: 10,
            label: "\u63a8\u8350"
          }
        ],
        large: [
          {
            x: 612,
            y: 336,
            mass: 90,
            radius: 13,
            label: "\u63a8\u8350"
          }
        ]
      }
    }
  },
  {
    id: "level9",
    label: "\u7b2c 9 \u5173",
    max_fails: 0,
    data: {
      width: 800,
      height: 600,
      start: {
        x: 100,
        y: 300
      },
      goal: {
        x: 650,
        y: 300
      },
      goal_radius: 49,
      initial_velocity: {
        x: 6.41,
        y: -2.74
      },
      damping: 0.01925,
      gravity_constant: 87,
      dt: 1.0,
      max_steps: 4000,
      planets: [
        {
          id: 1,
          position: {
            x: 343,
            y: 338
          },
          mass: 103,
          radius: 14
        }
      ]
    },
    solution: {
      hint: "G=87 \u5f15\u529b\u4e0b\uff0c\u628a\u884c\u661f\u653e\u5230\u80fd\u628a\u5f39\u73e0\u5438\u8fdb\u7eff\u8272\u7ec8\u70b9\u7684\u4f4d\u7f6e",
      planets: [
        {
          x: 554,
          y: 142,
          mass: 60,
          radius: 10,
          label: "\u63a8\u8350"
        }
      ],
      size_solutions: {
        small: [
          {
            x: 474,
            y: 258,
            mass: 35,
            radius: 7,
            label: "\u63a8\u8350"
          }
        ],
        medium: [
          {
            x: 554,
            y: 142,
            mass: 60,
            radius: 10,
            label: "\u63a8\u8350"
          }
        ],
        large: [
          {
            x: 616,
            y: 256,
            mass: 90,
            radius: 13,
            label: "\u63a8\u8350"
          }
        ]
      }
    }
  },
  {
    id: "level10",
    label: "\u7b2c 10 \u5173",
    max_fails: 0,
    data: {
      width: 800,
      height: 600,
      start: {
        x: 100,
        y: 300
      },
      goal: {
        x: 650,
        y: 300
      },
      goal_radius: 49,
      initial_velocity: {
        x: 6.46,
        y: -1.65
      },
      damping: 0.01868,
      gravity_constant: 94,
      dt: 1.0,
      max_steps: 4000,
      planets: [
        {
          id: 1,
          position: {
            x: 580,
            y: 135
          },
          mass: 110,
          radius: 13
        },
        {
          id: 2,
          position: {
            x: 373,
            y: 158
          },
          mass: 83,
          radius: 14
        }
      ]
    },
    solution: {
      hint: "G=94 \u5f15\u529b\u4e0b\uff0c\u628a\u884c\u661f\u653e\u5230\u80fd\u628a\u5f39\u73e0\u5438\u8fdb\u7eff\u8272\u7ec8\u70b9\u7684\u4f4d\u7f6e",
      planets: [
        {
          x: 360,
          y: 238,
          mass: 60,
          radius: 10,
          label: "\u63a8\u8350"
        }
      ],
      size_solutions: {
        small: [
          {
            x: 366,
            y: 284,
            mass: 35,
            radius: 7,
            label: "\u63a8\u8350"
          }
        ],
        medium: [
          {
            x: 360,
            y: 238,
            mass: 60,
            radius: 10,
            label: "\u63a8\u8350"
          }
        ],
        large: [
          {
            x: 438,
            y: 298,
            mass: 90,
            radius: 13,
            label: "\u63a8\u8350"
          }
        ]
      }
    }
  },
  {
    id: "level11",
    label: "\u7b2c 11 \u5173",
    max_fails: 0,
    data: {
      width: 800,
      height: 600,
      start: {
        x: 100,
        y: 300
      },
      goal: {
        x: 650,
        y: 300
      },
      goal_radius: 48,
      initial_velocity: {
        x: 6.51,
        y: -0.04
      },
      damping: 0.01813,
      gravity_constant: 102,
      dt: 1.0,
      max_steps: 4000,
      planets: [
        {
          id: 1,
          position: {
            x: 305,
            y: 220
          },
          mass: 117,
          radius: 12
        }
      ]
    },
    solution: {
      hint: "G=102 \u5f15\u529b\u4e0b\uff0c\u628a\u884c\u661f\u653e\u5230\u80fd\u628a\u5f39\u73e0\u5438\u8fdb\u7eff\u8272\u7ec8\u70b9\u7684\u4f4d\u7f6e",
      planets: [
        {
          x: 494,
          y: 278,
          mass: 60,
          radius: 10,
          label: "\u63a8\u8350"
        }
      ],
      size_solutions: {
        small: [
          {
            x: 250,
            y: 552,
            mass: 35,
            radius: 7,
            label: "\u63a8\u8350"
          }
        ],
        medium: [
          {
            x: 494,
            y: 278,
            mass: 60,
            radius: 10,
            label: "\u63a8\u8350"
          }
        ],
        large: [
          {
            x: 598,
            y: 304,
            mass: 90,
            radius: 13,
            label: "\u63a8\u8350"
          }
        ]
      }
    }
  },
  {
    id: "level12",
    label: "\u7b2c 12 \u5173",
    max_fails: 0,
    data: {
      width: 800,
      height: 600,
      start: {
        x: 100,
        y: 300
      },
      goal: {
        x: 650,
        y: 300
      },
      goal_radius: 47,
      initial_velocity: {
        x: 6.56,
        y: 1.59
      },
      damping: 0.01758,
      gravity_constant: 109,
      dt: 1.0,
      max_steps: 4000,
      planets: [
        {
          id: 1,
          position: {
            x: 542,
            y: 457
          },
          mass: 84,
          radius: 11
        },
        {
          id: 2,
          position: {
            x: 335,
            y: 480
          },
          mass: 97,
          radius: 12
        },
        {
          id: 3,
          position: {
            x: 128,
            y: 503
          },
          mass: 110,
          radius: 13
        }
      ]
    },
    solution: {
      hint: "G=109 \u5f15\u529b\u4e0b\uff0c\u628a\u884c\u661f\u653e\u5230\u80fd\u628a\u5f39\u73e0\u5438\u8fdb\u7eff\u8272\u7ec8\u70b9\u7684\u4f4d\u7f6e",
      planets: [
        {
          x: 288,
          y: 72,
          mass: 60,
          radius: 10,
          label: "\u63a8\u8350"
        }
      ],
      size_solutions: {
        small: [
          {
            x: 288,
            y: 114,
            mass: 35,
            radius: 7,
            label: "\u63a8\u8350"
          }
        ],
        medium: [
          {
            x: 288,
            y: 72,
            mass: 60,
            radius: 10,
            label: "\u63a8\u8350"
          }
        ],
        large: [
          {
            x: 588,
            y: 312,
            mass: 90,
            radius: 13,
            label: "\u63a8\u8350"
          }
        ]
      }
    }
  },
  {
    id: "level13",
    label: "\u7b2c 13 \u5173",
    max_fails: 0,
    data: {
      width: 800,
      height: 600,
      start: {
        x: 100,
        y: 300
      },
      goal: {
        x: 650,
        y: 300
      },
      goal_radius: 46,
      initial_velocity: {
        x: 6.61,
        y: 2.71
      },
      damping: 0.01705,
      gravity_constant: 117,
      dt: 1.0,
      max_steps: 4000,
      planets: [
        {
          id: 1,
          position: {
            x: 267,
            y: 102
          },
          mass: 91,
          radius: 14
        },
        {
          id: 2,
          position: {
            x: 700,
            y: 125
          },
          mass: 104,
          radius: 11
        },
        {
          id: 3,
          position: {
            x: 365,
            y: 148
          },
          mass: 117,
          radius: 12
        }
      ]
    },
    solution: {
      hint: "G=117 \u5f15\u529b\u4e0b\uff0c\u628a\u884c\u661f\u653e\u5230\u80fd\u628a\u5f39\u73e0\u5438\u8fdb\u7eff\u8272\u7ec8\u70b9\u7684\u4f4d\u7f6e",
      planets: [
        {
          x: 326,
          y: 292,
          mass: 60,
          radius: 10,
          label: "\u63a8\u8350"
        }
      ],
      size_solutions: {
        small: [
          {
            x: 298,
            y: 298,
            mass: 35,
            radius: 7,
            label: "\u63a8\u8350"
          }
        ],
        medium: [
          {
            x: 326,
            y: 292,
            mass: 60,
            radius: 10,
            label: "\u63a8\u8350"
          }
        ],
        large: [
          {
            x: 342,
            y: 296,
            mass: 90,
            radius: 13,
            label: "\u63a8\u8350"
          }
        ]
      }
    }
  },
  {
    id: "level14",
    label: "\u7b2c 14 \u5173",
    max_fails: 0,
    data: {
      width: 800,
      height: 600,
      start: {
        x: 100,
        y: 300
      },
      goal: {
        x: 650,
        y: 300
      },
      goal_radius: 45,
      initial_velocity: {
        x: 6.66,
        y: 2.98
      },
      damping: 0.01652,
      gravity_constant: 125,
      dt: 1.0,
      max_steps: 4000,
      planets: [
        {
          id: 1,
          position: {
            x: 504,
            y: 339
          },
          mass: 98,
          radius: 13
        },
        {
          id: 2,
          position: {
            x: 297,
            y: 362
          },
          mass: 111,
          radius: 14
        },
        {
          id: 3,
          position: {
            x: 90,
            y: 385
          },
          mass: 84,
          radius: 11
        }
      ]
    },
    solution: {
      hint: "G=125 \u5f15\u529b\u4e0b\uff0c\u628a\u884c\u661f\u653e\u5230\u80fd\u628a\u5f39\u73e0\u5438\u8fdb\u7eff\u8272\u7ec8\u70b9\u7684\u4f4d\u7f6e",
      planets: [
        {
          x: 438,
          y: 540,
          mass: 60,
          radius: 10,
          label: "\u63a8\u8350"
        }
      ],
      size_solutions: {
        small: [
          {
            x: 354,
            y: 508,
            mass: 35,
            radius: 7,
            label: "\u63a8\u8350"
          }
        ],
        medium: [
          {
            x: 438,
            y: 540,
            mass: 60,
            radius: 10,
            label: "\u63a8\u8350"
          }
        ],
        large: [
          {
            x: 536,
            y: 554,
            mass: 90,
            radius: 13,
            label: "\u63a8\u8350"
          }
        ]
      }
    }
  },
  {
    id: "level15",
    label: "\u7b2c 15 \u5173",
    max_fails: 0,
    data: {
      width: 800,
      height: 600,
      start: {
        x: 100,
        y: 300
      },
      goal: {
        x: 650,
        y: 300
      },
      goal_radius: 44,
      initial_velocity: {
        x: 6.71,
        y: 2.3
      },
      damping: 0.01601,
      gravity_constant: 132,
      dt: 1.0,
      max_steps: 4000,
      planets: [
        {
          id: 1,
          position: {
            x: 229,
            y: 424
          },
          mass: 105,
          radius: 12
        },
        {
          id: 2,
          position: {
            x: 662,
            y: 447
          },
          mass: 118,
          radius: 13
        },
        {
          id: 3,
          position: {
            x: 327,
            y: 470
          },
          mass: 91,
          radius: 14
        },
        {
          id: 4,
          position: {
            x: 120,
            y: 493
          },
          mass: 104,
          radius: 11
        }
      ]
    },
    solution: {
      hint: "G=132 \u5f15\u529b\u4e0b\uff0c\u628a\u884c\u661f\u653e\u5230\u80fd\u628a\u5f39\u73e0\u5438\u8fdb\u7eff\u8272\u7ec8\u70b9\u7684\u4f4d\u7f6e",
      planets: [
        {
          x: 142,
          y: 558,
          mass: 60,
          radius: 10,
          label: "\u63a8\u8350"
        }
      ],
      size_solutions: {
        small: [
          {
            x: 160,
            y: 318,
            mass: 35,
            radius: 7,
            label: "\u63a8\u8350"
          }
        ],
        medium: [
          {
            x: 142,
            y: 558,
            mass: 60,
            radius: 10,
            label: "\u63a8\u8350"
          }
        ],
        large: [
          {
            x: 128,
            y: 480,
            mass: 90,
            radius: 13,
            label: "\u63a8\u8350"
          }
        ]
      }
    }
  },
  {
    id: "level16",
    label: "\u7b2c 16 \u5173",
    max_fails: 5,
    data: {
      width: 800,
      height: 600,
      start: {
        x: 100,
        y: 300
      },
      goal: {
        x: 650,
        y: 300
      },
      goal_radius: 43,
      initial_velocity: {
        x: 6.77,
        y: 0.9
      },
      damping: 0.0155,
      gravity_constant: 140,
      dt: 1.0,
      max_steps: 4000,
      planets: [
        {
          id: 1,
          position: {
            x: 466,
            y: 221
          },
          mass: 112,
          radius: 11
        },
        {
          id: 2,
          position: {
            x: 259,
            y: 244
          },
          mass: 85,
          radius: 12
        }
      ]
    },
    solution: {
      hint: "G=140 \u5f15\u529b\u4e0b\uff0c\u628a\u884c\u661f\u653e\u5230\u80fd\u628a\u5f39\u73e0\u5438\u8fdb\u7eff\u8272\u7ec8\u70b9\u7684\u4f4d\u7f6e",
      planets: [
        {
          x: 444,
          y: 378,
          mass: 60,
          radius: 10,
          label: "\u63a8\u8350"
        }
      ],
      size_solutions: {
        small: [
          {
            x: 408,
            y: 270,
            mass: 35,
            radius: 7,
            label: "\u63a8\u8350"
          }
        ],
        medium: [
          {
            x: 444,
            y: 378,
            mass: 60,
            radius: 10,
            label: "\u63a8\u8350"
          }
        ],
        large: [
          {
            x: 502,
            y: 398,
            mass: 90,
            radius: 13,
            label: "\u63a8\u8350"
          }
        ]
      }
    }
  },
  {
    id: "level17",
    label: "\u7b2c 17 \u5173",
    max_fails: 5,
    data: {
      width: 800,
      height: 600,
      start: {
        x: 100,
        y: 300
      },
      goal: {
        x: 650,
        y: 300
      },
      goal_radius: 42,
      initial_velocity: {
        x: 6.82,
        y: -0.79
      },
      damping: 0.01499,
      gravity_constant: 148,
      dt: 1.0,
      max_steps: 4000,
      planets: [
        {
          id: 1,
          position: {
            x: 191,
            y: 306
          },
          mass: 119,
          radius: 14
        }
      ]
    },
    solution: {
      hint: "G=148 \u5f15\u529b\u4e0b\uff0c\u628a\u884c\u661f\u653e\u5230\u80fd\u628a\u5f39\u73e0\u5438\u8fdb\u7eff\u8272\u7ec8\u70b9\u7684\u4f4d\u7f6e",
      planets: [
        {
          x: 44,
          y: 370,
          mass: 60,
          radius: 10,
          label: "\u63a8\u8350"
        }
      ],
      size_solutions: {
        small: [
          {
            x: 48,
            y: 346,
            mass: 35,
            radius: 7,
            label: "\u63a8\u8350"
          }
        ],
        medium: [
          {
            x: 44,
            y: 370,
            mass: 60,
            radius: 10,
            label: "\u63a8\u8350"
          }
        ],
        large: [
          {
            x: 170,
            y: 354,
            mass: 90,
            radius: 13,
            label: "\u63a8\u8350"
          }
        ]
      }
    }
  },
  {
    id: "level18",
    label: "\u7b2c 18 \u5173",
    max_fails: 5,
    data: {
      width: 800,
      height: 600,
      start: {
        x: 100,
        y: 300
      },
      goal: {
        x: 650,
        y: 300
      },
      goal_radius: 41,
      initial_velocity: {
        x: 6.87,
        y: -2.22
      },
      damping: 0.0145,
      gravity_constant: 155,
      dt: 1.0,
      max_steps: 4000,
      planets: [
        {
          id: 1,
          position: {
            x: 428,
            y: 103
          },
          mass: 86,
          radius: 13
        },
        {
          id: 2,
          position: {
            x: 221,
            y: 126
          },
          mass: 99,
          radius: 14
        },
        {
          id: 3,
          position: {
            x: 654,
            y: 149
          },
          mass: 112,
          radius: 11
        },
        {
          id: 4,
          position: {
            x: 447,
            y: 172
          },
          mass: 85,
          radius: 12
        }
      ]
    },
    solution: {
      hint: "G=155 \u5f15\u529b\u4e0b\uff0c\u628a\u884c\u661f\u653e\u5230\u80fd\u628a\u5f39\u73e0\u5438\u8fdb\u7eff\u8272\u7ec8\u70b9\u7684\u4f4d\u7f6e",
      planets: [
        {
          x: 186,
          y: 460,
          mass: 60,
          radius: 10,
          label: "\u63a8\u8350"
        }
      ],
      size_solutions: {
        small: [
          {
            x: 288,
            y: 338,
            mass: 35,
            radius: 7,
            label: "\u63a8\u8350"
          }
        ],
        medium: [
          {
            x: 186,
            y: 460,
            mass: 60,
            radius: 10,
            label: "\u63a8\u8350"
          }
        ],
        large: [
          {
            x: 394,
            y: 228,
            mass: 90,
            radius: 13,
            label: "\u63a8\u8350"
          }
        ]
      }
    }
  },
  {
    id: "level19",
    label: "\u7b2c 19 \u5173",
    max_fails: 5,
    data: {
      width: 800,
      height: 600,
      start: {
        x: 100,
        y: 300
      },
      goal: {
        x: 650,
        y: 300
      },
      goal_radius: 40,
      initial_velocity: {
        x: 6.92,
        y: -2.96
      },
      damping: 0.014,
      gravity_constant: 163,
      dt: 1.0,
      max_steps: 4000,
      planets: [
        {
          id: 1,
          position: {
            x: 153,
            y: 188
          },
          mass: 93,
          radius: 12
        },
        {
          id: 2,
          position: {
            x: 586,
            y: 211
          },
          mass: 106,
          radius: 13
        },
        {
          id: 3,
          position: {
            x: 251,
            y: 234
          },
          mass: 119,
          radius: 14
        }
      ]
    },
    solution: {
      hint: "G=163 \u5f15\u529b\u4e0b\uff0c\u628a\u884c\u661f\u653e\u5230\u80fd\u628a\u5f39\u73e0\u5438\u8fdb\u7eff\u8272\u7ec8\u70b9\u7684\u4f4d\u7f6e",
      planets: [
        {
          x: 236,
          y: 308,
          mass: 60,
          radius: 10,
          label: "\u63a8\u8350"
        }
      ],
      size_solutions: {
        small: [
          {
            x: 596,
            y: 278,
            mass: 35,
            radius: 7,
            label: "\u63a8\u8350"
          }
        ],
        medium: [
          {
            x: 236,
            y: 308,
            mass: 60,
            radius: 10,
            label: "\u63a8\u8350"
          }
        ],
        large: [
          {
            x: 250,
            y: 336,
            mass: 90,
            radius: 13,
            label: "\u63a8\u8350"
          }
        ]
      }
    }
  },
  {
    id: "level20",
    label: "\u7b2c 20 \u5173",
    max_fails: 5,
    data: {
      width: 800,
      height: 600,
      start: {
        x: 100,
        y: 300
      },
      goal: {
        x: 650,
        y: 300
      },
      goal_radius: 40,
      initial_velocity: {
        x: 6.97,
        y: -2.76
      },
      damping: 0.01352,
      gravity_constant: 171,
      dt: 1.0,
      max_steps: 4000,
      planets: [
        {
          id: 1,
          position: {
            x: 390,
            y: 425
          },
          mass: 100,
          radius: 11
        },
        {
          id: 2,
          position: {
            x: 183,
            y: 448
          },
          mass: 113,
          radius: 12
        },
        {
          id: 3,
          position: {
            x: 616,
            y: 471
          },
          mass: 86,
          radius: 13
        },
        {
          id: 4,
          position: {
            x: 409,
            y: 494
          },
          mass: 99,
          radius: 14
        },
        {
          id: 5,
          position: {
            x: 714,
            y: 517
          },
          mass: 112,
          radius: 11
        }
      ]
    },
    solution: {
      hint: "G=171 \u5f15\u529b\u4e0b\uff0c\u628a\u884c\u661f\u653e\u5230\u80fd\u628a\u5f39\u73e0\u5438\u8fdb\u7eff\u8272\u7ec8\u70b9\u7684\u4f4d\u7f6e",
      planets: [
        {
          x: 640,
          y: 546,
          mass: 60,
          radius: 10,
          label: "\u63a8\u8350"
        }
      ],
      size_solutions: {
        small: [
          {
            x: 490,
            y: 536,
            mass: 35,
            radius: 7,
            label: "\u63a8\u8350"
          }
        ],
        medium: [
          {
            x: 640,
            y: 546,
            mass: 60,
            radius: 10,
            label: "\u63a8\u8350"
          }
        ],
        large: [
          {
            x: 666,
            y: 324,
            mass: 90,
            radius: 13,
            label: "\u63a8\u8350"
          }
        ]
      }
    }
  },
  {
    id: "level21",
    label: "\u7b2c 21 \u5173",
    max_fails: 5,
    data: {
      width: 800,
      height: 600,
      start: {
        x: 100,
        y: 300
      },
      goal: {
        x: 650,
        y: 300
      },
      goal_radius: 39,
      initial_velocity: {
        x: 7.02,
        y: -1.68
      },
      damping: 0.01304,
      gravity_constant: 178,
      dt: 1.0,
      max_steps: 4000,
      planets: [
        {
          id: 1,
          position: {
            x: 115,
            y: 510
          },
          mass: 107,
          radius: 14
        },
        {
          id: 2,
          position: {
            x: 420,
            y: 93
          },
          mass: 80,
          radius: 11
        },
        {
          id: 3,
          position: {
            x: 213,
            y: 116
          },
          mass: 93,
          radius: 12
        },
        {
          id: 4,
          position: {
            x: 646,
            y: 139
          },
          mass: 106,
          radius: 13
        }
      ]
    },
    solution: {
      hint: "G=178 \u5f15\u529b\u4e0b\uff0c\u628a\u884c\u661f\u653e\u5230\u80fd\u628a\u5f39\u73e0\u5438\u8fdb\u7eff\u8272\u7ec8\u70b9\u7684\u4f4d\u7f6e",
      planets: [
        {
          x: 612,
          y: 336,
          mass: 60,
          radius: 10,
          label: "\u63a8\u8350"
        }
      ],
      size_solutions: {
        small: [
          {
            x: 474,
            y: 202,
            mass: 35,
            radius: 7,
            label: "\u63a8\u8350"
          }
        ],
        medium: [
          {
            x: 612,
            y: 336,
            mass: 60,
            radius: 10,
            label: "\u63a8\u8350"
          }
        ],
        large: [
          {
            x: 700,
            y: 340,
            mass: 90,
            radius: 13,
            label: "\u63a8\u8350"
          }
        ]
      }
    }
  },
  {
    id: "level22",
    label: "\u7b2c 22 \u5173",
    max_fails: 5,
    data: {
      width: 800,
      height: 600,
      start: {
        x: 100,
        y: 300
      },
      goal: {
        x: 650,
        y: 300
      },
      goal_radius: 38,
      initial_velocity: {
        x: 7.07,
        y: -0.08
      },
      damping: 0.01256,
      gravity_constant: 186,
      dt: 1.0,
      max_steps: 4000,
      planets: [
        {
          id: 1,
          position: {
            x: 352,
            y: 307
          },
          mass: 114,
          radius: 13
        }
      ]
    },
    solution: {
      hint: "G=186 \u5f15\u529b\u4e0b\uff0c\u628a\u884c\u661f\u653e\u5230\u80fd\u628a\u5f39\u73e0\u5438\u8fdb\u7eff\u8272\u7ec8\u70b9\u7684\u4f4d\u7f6e",
      planets: [
        {
          x: 388,
          y: 406,
          mass: 60,
          radius: 10,
          label: "\u63a8\u8350"
        }
      ],
      size_solutions: {
        small: [
          {
            x: 364,
            y: 550,
            mass: 35,
            radius: 7,
            label: "\u63a8\u8350"
          }
        ],
        medium: [
          {
            x: 388,
            y: 406,
            mass: 60,
            radius: 10,
            label: "\u63a8\u8350"
          }
        ],
        large: [
          {
            x: 434,
            y: 452,
            mass: 90,
            radius: 13,
            label: "\u63a8\u8350"
          }
        ]
      }
    }
  },
  {
    id: "level23",
    label: "\u7b2c 23 \u5173",
    max_fails: 5,
    data: {
      width: 800,
      height: 600,
      start: {
        x: 100,
        y: 300
      },
      goal: {
        x: 650,
        y: 300
      },
      goal_radius: 36,
      initial_velocity: {
        x: 7.12,
        y: 1.55
      },
      damping: 0.01209,
      gravity_constant: 193,
      dt: 1.0,
      max_steps: 4000,
      planets: [
        {
          id: 1,
          position: {
            x: 717,
            y: 392
          },
          mass: 81,
          radius: 12
        },
        {
          id: 2,
          position: {
            x: 382,
            y: 415
          },
          mass: 94,
          radius: 13
        },
        {
          id: 3,
          position: {
            x: 175,
            y: 438
          },
          mass: 107,
          radius: 14
        },
        {
          id: 4,
          position: {
            x: 608,
            y: 461
          },
          mass: 80,
          radius: 11
        }
      ]
    },
    solution: {
      hint: "G=193 \u5f15\u529b\u4e0b\uff0c\u628a\u884c\u661f\u653e\u5230\u80fd\u628a\u5f39\u73e0\u5438\u8fdb\u7eff\u8272\u7ec8\u70b9\u7684\u4f4d\u7f6e",
      planets: [
        {
          x: 494,
          y: 428,
          mass: 60,
          radius: 10,
          label: "\u63a8\u8350"
        }
      ],
      size_solutions: {
        small: [
          {
            x: 398,
            y: 394,
            mass: 35,
            radius: 7,
            label: "\u63a8\u8350"
          }
        ],
        medium: [
          {
            x: 494,
            y: 428,
            mass: 60,
            radius: 10,
            label: "\u63a8\u8350"
          }
        ],
        large: [
          {
            x: 708,
            y: 114,
            mass: 90,
            radius: 13,
            label: "\u63a8\u8350"
          }
        ]
      }
    }
  },
  {
    id: "level24",
    label: "\u7b2c 24 \u5173",
    max_fails: 5,
    data: {
      width: 800,
      height: 600,
      start: {
        x: 100,
        y: 300
      },
      goal: {
        x: 650,
        y: 300
      },
      goal_radius: 35,
      initial_velocity: {
        x: 7.17,
        y: 2.69
      },
      damping: 0.01162,
      gravity_constant: 201,
      dt: 1.0,
      max_steps: 4000,
      planets: [
        {
          id: 1,
          position: {
            x: 314,
            y: 189
          },
          mass: 88,
          radius: 11
        },
        {
          id: 2,
          position: {
            x: 107,
            y: 212
          },
          mass: 101,
          radius: 12
        },
        {
          id: 3,
          position: {
            x: 540,
            y: 235
          },
          mass: 114,
          radius: 13
        },
        {
          id: 4,
          position: {
            x: 205,
            y: 258
          },
          mass: 87,
          radius: 14
        }
      ]
    },
    solution: {
      hint: "G=201 \u5f15\u529b\u4e0b\uff0c\u628a\u884c\u661f\u653e\u5230\u80fd\u628a\u5f39\u73e0\u5438\u8fdb\u7eff\u8272\u7ec8\u70b9\u7684\u4f4d\u7f6e",
      planets: [
        {
          x: 192,
          y: 490,
          mass: 60,
          radius: 10,
          label: "\u63a8\u8350"
        }
      ],
      size_solutions: {
        small: [
          {
            x: 338,
            y: 326,
            mass: 35,
            radius: 7,
            label: "\u63a8\u8350"
          }
        ],
        medium: [
          {
            x: 192,
            y: 490,
            mass: 60,
            radius: 10,
            label: "\u63a8\u8350"
          }
        ],
        large: [
          {
            x: 350,
            y: 508,
            mass: 90,
            radius: 13,
            label: "\u63a8\u8350"
          }
        ]
      }
    }
  },
  {
    id: "level25",
    label: "\u7b2c 25 \u5173",
    max_fails: 5,
    data: {
      width: 800,
      height: 600,
      start: {
        x: 100,
        y: 300
      },
      goal: {
        x: 650,
        y: 300
      },
      goal_radius: 34,
      initial_velocity: {
        x: 7.22,
        y: 2.98
      },
      damping: 0.01116,
      gravity_constant: 209,
      dt: 1.0,
      max_steps: 4000,
      planets: [

      ]
    },
    solution: {
      hint: "G=209 \u5f15\u529b\u4e0b\uff0c\u628a\u884c\u661f\u653e\u5230\u80fd\u628a\u5f39\u73e0\u5438\u8fdb\u7eff\u8272\u7ec8\u70b9\u7684\u4f4d\u7f6e",
      planets: [
        {
          x: 598,
          y: 84,
          mass: 60,
          radius: 10,
          label: "\u63a8\u8350"
        }
      ],
      size_solutions: {
        small: [
          {
            x: 528,
            y: 84,
            mass: 35,
            radius: 7,
            label: "\u63a8\u8350"
          }
        ],
        medium: [
          {
            x: 598,
            y: 84,
            mass: 60,
            radius: 10,
            label: "\u63a8\u8350"
          }
        ],
        large: [
          {
            x: 602,
            y: 270,
            mass: 90,
            radius: 13,
            label: "\u63a8\u8350"
          }
        ]
      }
    }
  },
  {
    id: "level26",
    label: "\u7b2c 26 \u5173",
    max_fails: 5,
    data: {
      width: 800,
      height: 600,
      start: {
        x: 100,
        y: 300
      },
      goal: {
        x: 650,
        y: 300
      },
      goal_radius: 33,
      initial_velocity: {
        x: 7.28,
        y: 2.33
      },
      damping: 0.0107,
      gravity_constant: 216,
      dt: 1.0,
      max_steps: 4000,
      planets: [
        {
          id: 1,
          position: {
            x: 276,
            y: 511
          },
          mass: 102,
          radius: 13
        },
        {
          id: 2,
          position: {
            x: 709,
            y: 94
          },
          mass: 115,
          radius: 14
        },
        {
          id: 3,
          position: {
            x: 502,
            y: 117
          },
          mass: 88,
          radius: 11
        },
        {
          id: 4,
          position: {
            x: 167,
            y: 140
          },
          mass: 101,
          radius: 12
        },
        {
          id: 5,
          position: {
            x: 600,
            y: 163
          },
          mass: 114,
          radius: 13
        }
      ]
    },
    solution: {
      hint: "G=216 \u5f15\u529b\u4e0b\uff0c\u628a\u884c\u661f\u653e\u5230\u80fd\u628a\u5f39\u73e0\u5438\u8fdb\u7eff\u8272\u7ec8\u70b9\u7684\u4f4d\u7f6e",
      planets: [
        {
          x: 396,
          y: 250,
          mass: 60,
          radius: 10,
          label: "\u63a8\u8350"
        }
      ],
      size_solutions: {
        small: [
          {
            x: 142,
            y: 56,
            mass: 35,
            radius: 7,
            label: "\u63a8\u8350"
          }
        ],
        medium: [
          {
            x: 396,
            y: 250,
            mass: 60,
            radius: 10,
            label: "\u63a8\u8350"
          }
        ],
        large: [
          {
            x: 434,
            y: 242,
            mass: 90,
            radius: 13,
            label: "\u63a8\u8350"
          }
        ]
      }
    }
  },
  {
    id: "level27",
    label: "\u7b2c 27 \u5173",
    max_fails: 5,
    data: {
      width: 800,
      height: 600,
      start: {
        x: 100,
        y: 300
      },
      goal: {
        x: 650,
        y: 300
      },
      goal_radius: 32,
      initial_velocity: {
        x: 7.33,
        y: 0.94
      },
      damping: 0.01024,
      gravity_constant: 224,
      dt: 1.0,
      max_steps: 4000,
      planets: [
        {
          id: 1,
          position: {
            x: 641,
            y: 156
          },
          mass: 109,
          radius: 12
        },
        {
          id: 2,
          position: {
            x: 306,
            y: 179
          },
          mass: 82,
          radius: 13
        },
        {
          id: 3,
          position: {
            x: 99,
            y: 202
          },
          mass: 95,
          radius: 14
        },
        {
          id: 4,
          position: {
            x: 532,
            y: 225
          },
          mass: 108,
          radius: 11
        },
        {
          id: 5,
          position: {
            x: 325,
            y: 248
          },
          mass: 81,
          radius: 12
        }
      ]
    },
    solution: {
      hint: "G=224 \u5f15\u529b\u4e0b\uff0c\u628a\u884c\u661f\u653e\u5230\u80fd\u628a\u5f39\u73e0\u5438\u8fdb\u7eff\u8272\u7ec8\u70b9\u7684\u4f4d\u7f6e",
      planets: [
        {
          x: 82,
          y: 402,
          mass: 60,
          radius: 10,
          label: "\u63a8\u8350"
        }
      ],
      size_solutions: {
        small: [
          {
            x: 328,
            y: 346,
            mass: 35,
            radius: 7,
            label: "\u63a8\u8350"
          }
        ],
        medium: [
          {
            x: 82,
            y: 402,
            mass: 60,
            radius: 10,
            label: "\u63a8\u8350"
          }
        ],
        large: [
          {
            x: 454,
            y: 282,
            mass: 90,
            radius: 13,
            label: "\u63a8\u8350"
          }
        ]
      }
    }
  },
  {
    id: "level28",
    label: "\u7b2c 28 \u5173",
    max_fails: 5,
    data: {
      width: 800,
      height: 600,
      start: {
        x: 100,
        y: 300
      },
      goal: {
        x: 650,
        y: 300
      },
      goal_radius: 31,
      initial_velocity: {
        x: 7.38,
        y: -0.75
      },
      damping: 0.00979,
      gravity_constant: 232,
      dt: 1.0,
      max_steps: 4000,
      planets: [
        {
          id: 1,
          position: {
            x: 238,
            y: 393
          },
          mass: 116,
          radius: 11
        },
        {
          id: 2,
          position: {
            x: 671,
            y: 416
          },
          mass: 89,
          radius: 12
        },
        {
          id: 3,
          position: {
            x: 464,
            y: 439
          },
          mass: 102,
          radius: 13
        },
        {
          id: 4,
          position: {
            x: 129,
            y: 462
          },
          mass: 115,
          radius: 14
        },
        {
          id: 5,
          position: {
            x: 562,
            y: 485
          },
          mass: 88,
          radius: 11
        }
      ]
    },
    solution: {
      hint: "G=232 \u5f15\u529b\u4e0b\uff0c\u628a\u884c\u661f\u653e\u5230\u80fd\u628a\u5f39\u73e0\u5438\u8fdb\u7eff\u8272\u7ec8\u70b9\u7684\u4f4d\u7f6e",
      planets: [
        {
          x: 542,
          y: 434,
          mass: 60,
          radius: 10,
          label: "\u63a8\u8350"
        }
      ],
      size_solutions: {
        small: [
          {
            x: 400,
            y: 380,
            mass: 35,
            radius: 7,
            label: "\u63a8\u8350"
          }
        ],
        medium: [
          {
            x: 542,
            y: 434,
            mass: 60,
            radius: 10,
            label: "\u63a8\u8350"
          }
        ],
        large: [
          {
            x: 568,
            y: 408,
            mass: 90,
            radius: 13,
            label: "\u63a8\u8350"
          }
        ]
      }
    }
  },
  {
    id: "level29",
    label: "\u7b2c 29 \u5173",
    max_fails: 5,
    data: {
      width: 800,
      height: 600,
      start: {
        x: 100,
        y: 300
      },
      goal: {
        x: 650,
        y: 300
      },
      goal_radius: 30,
      initial_velocity: {
        x: 7.43,
        y: -2.2
      },
      damping: 0.00934,
      gravity_constant: 239,
      dt: 1.0,
      max_steps: 4000,
      planets: [
        {
          id: 1,
          position: {
            x: 603,
            y: 478
          },
          mass: 83,
          radius: 14
        },
        {
          id: 2,
          position: {
            x: 268,
            y: 501
          },
          mass: 96,
          radius: 11
        },
        {
          id: 3,
          position: {
            x: 701,
            y: 84
          },
          mass: 109,
          radius: 12
        },
        {
          id: 4,
          position: {
            x: 494,
            y: 107
          },
          mass: 82,
          radius: 13
        },
        {
          id: 5,
          position: {
            x: 287,
            y: 130
          },
          mass: 95,
          radius: 14
        }
      ]
    },
    solution: {
      hint: "G=239 \u5f15\u529b\u4e0b\uff0c\u628a\u884c\u661f\u653e\u5230\u80fd\u628a\u5f39\u73e0\u5438\u8fdb\u7eff\u8272\u7ec8\u70b9\u7684\u4f4d\u7f6e",
      planets: [
        {
          x: 620,
          y: 82,
          mass: 60,
          radius: 10,
          label: "\u63a8\u8350"
        }
      ],
      size_solutions: {
        small: [
          {
            x: 268,
            y: 368,
            mass: 35,
            radius: 7,
            label: "\u63a8\u8350"
          }
        ],
        medium: [
          {
            x: 620,
            y: 82,
            mass: 60,
            radius: 10,
            label: "\u63a8\u8350"
          }
        ],
        large: [
          {
            x: 330,
            y: 450,
            mass: 90,
            radius: 13,
            label: "\u63a8\u8350"
          }
        ]
      }
    }
  },
  {
    id: "level30",
    label: "\u7b2c 30 \u5173",
    max_fails: 5,
    data: {
      width: 800,
      height: 600,
      start: {
        x: 100,
        y: 300
      },
      goal: {
        x: 650,
        y: 300
      },
      goal_radius: 29,
      initial_velocity: {
        x: 7.48,
        y: -2.95
      },
      damping: 0.0089,
      gravity_constant: 247,
      dt: 1.0,
      max_steps: 4000,
      planets: [
        {
          id: 1,
          position: {
            x: 200,
            y: 275
          },
          mass: 90,
          radius: 13
        }
      ]
    },
    solution: {
      hint: "G=247 \u5f15\u529b\u4e0b\uff0c\u628a\u884c\u661f\u653e\u5230\u80fd\u628a\u5f39\u73e0\u5438\u8fdb\u7eff\u8272\u7ec8\u70b9\u7684\u4f4d\u7f6e",
      planets: [
        {
          x: 44,
          y: 188,
          mass: 60,
          radius: 10,
          label: "\u63a8\u8350"
        }
      ],
      size_solutions: {
        small: [
          {
            x: 48,
            y: 206,
            mass: 35,
            radius: 7,
            label: "\u63a8\u8350"
          }
        ],
        medium: [
          {
            x: 44,
            y: 188,
            mass: 60,
            radius: 10,
            label: "\u63a8\u8350"
          }
        ],
        large: [
          {
            x: 230,
            y: 304,
            mass: 90,
            radius: 13,
            label: "\u63a8\u8350"
          }
        ]
      }
    }
  },
  {
    id: "level31",
    label: "\u7b2c 31 \u5173",
    max_fails: 4,
    data: {
      width: 800,
      height: 600,
      start: {
        x: 100,
        y: 300
      },
      goal: {
        x: 650,
        y: 300
      },
      goal_radius: 28,
      initial_velocity: {
        x: 7.53,
        y: -2.77
      },
      damping: 0.00845,
      gravity_constant: 254,
      dt: 1.0,
      max_steps: 4000,
      planets: [
        {
          id: 1,
          position: {
            x: 565,
            y: 360
          },
          mass: 97,
          radius: 12
        },
        {
          id: 2,
          position: {
            x: 230,
            y: 383
          },
          mass: 110,
          radius: 13
        },
        {
          id: 3,
          position: {
            x: 663,
            y: 406
          },
          mass: 83,
          radius: 14
        },
        {
          id: 4,
          position: {
            x: 456,
            y: 429
          },
          mass: 96,
          radius: 11
        },
        {
          id: 5,
          position: {
            x: 249,
            y: 452
          },
          mass: 109,
          radius: 12
        }
      ]
    },
    solution: {
      hint: "G=254 \u5f15\u529b\u4e0b\uff0c\u628a\u884c\u661f\u653e\u5230\u80fd\u628a\u5f39\u73e0\u5438\u8fdb\u7eff\u8272\u7ec8\u70b9\u7684\u4f4d\u7f6e",
      planets: [
        {
          x: 78,
          y: 380,
          mass: 60,
          radius: 10,
          label: "\u63a8\u8350"
        }
      ],
      size_solutions: {
        small: [
          {
            x: 488,
            y: 426,
            mass: 35,
            radius: 7,
            label: "\u63a8\u8350"
          }
        ],
        medium: [
          {
            x: 78,
            y: 380,
            mass: 60,
            radius: 10,
            label: "\u63a8\u8350"
          }
        ],
        large: [
          {
            x: 638,
            y: 422,
            mass: 90,
            radius: 13,
            label: "\u63a8\u8350"
          }
        ]
      }
    }
  },
  {
    id: "level32",
    label: "\u7b2c 32 \u5173",
    max_fails: 4,
    data: {
      width: 800,
      height: 600,
      start: {
        x: 100,
        y: 300
      },
      goal: {
        x: 650,
        y: 300
      },
      goal_radius: 27,
      initial_velocity: {
        x: 7.58,
        y: -1.72
      },
      damping: 0.00801,
      gravity_constant: 262,
      dt: 1.0,
      max_steps: 4000,
      planets: [
        {
          id: 1,
          position: {
            x: 162,
            y: 157
          },
          mass: 104,
          radius: 11
        },
        {
          id: 2,
          position: {
            x: 595,
            y: 180
          },
          mass: 117,
          radius: 12
        },
        {
          id: 3,
          position: {
            x: 388,
            y: 203
          },
          mass: 90,
          radius: 13
        },
        {
          id: 4,
          position: {
            x: 693,
            y: 226
          },
          mass: 103,
          radius: 14
        },
        {
          id: 5,
          position: {
            x: 486,
            y: 249
          },
          mass: 116,
          radius: 11
        }
      ]
    },
    solution: {
      hint: "G=262 \u5f15\u529b\u4e0b\uff0c\u628a\u884c\u661f\u653e\u5230\u80fd\u628a\u5f39\u73e0\u5438\u8fdb\u7eff\u8272\u7ec8\u70b9\u7684\u4f4d\u7f6e",
      planets: [
        {
          x: 242,
          y: 558,
          mass: 60,
          radius: 10,
          label: "\u63a8\u8350"
        }
      ],
      size_solutions: {
        small: [
          {
            x: 338,
            y: 438,
            mass: 35,
            radius: 7,
            label: "\u63a8\u8350"
          }
        ],
        medium: [
          {
            x: 242,
            y: 558,
            mass: 60,
            radius: 10,
            label: "\u63a8\u8350"
          }
        ],
        large: [
          {
            x: 462,
            y: 550,
            mass: 90,
            radius: 13,
            label: "\u63a8\u8350"
          }
        ]
      }
    }
  },
  {
    id: "level33",
    label: "\u7b2c 33 \u5173",
    max_fails: 4,
    data: {
      width: 800,
      height: 600,
      start: {
        x: 100,
        y: 300
      },
      goal: {
        x: 650,
        y: 300
      },
      goal_radius: 26,
      initial_velocity: {
        x: 7.63,
        y: -0.12
      },
      damping: 0.00758,
      gravity_constant: 270,
      dt: 1.0,
      max_steps: 4000,
      planets: [
        {
          id: 1,
          position: {
            x: 527,
            y: 242
          },
          mass: 111,
          radius: 14
        },
        {
          id: 2,
          position: {
            x: 192,
            y: 265
          },
          mass: 84,
          radius: 11
        }
      ]
    },
    solution: {
      hint: "G=270 \u5f15\u529b\u4e0b\uff0c\u628a\u884c\u661f\u653e\u5230\u80fd\u628a\u5f39\u73e0\u5438\u8fdb\u7eff\u8272\u7ec8\u70b9\u7684\u4f4d\u7f6e",
      planets: [
        {
          x: 68,
          y: 350,
          mass: 60,
          radius: 10,
          label: "\u63a8\u8350"
        }
      ],
      size_solutions: {
        small: [
          {
            x: 176,
            y: 338,
            mass: 35,
            radius: 7,
            label: "\u63a8\u8350"
          }
        ],
        medium: [
          {
            x: 68,
            y: 350,
            mass: 60,
            radius: 10,
            label: "\u63a8\u8350"
          }
        ],
        large: [
          {
            x: 258,
            y: 290,
            mass: 90,
            radius: 13,
            label: "\u63a8\u8350"
          }
        ]
      }
    }
  },
  {
    id: "level34",
    label: "\u7b2c 34 \u5173",
    max_fails: 4,
    data: {
      width: 800,
      height: 600,
      start: {
        x: 100,
        y: 300
      },
      goal: {
        x: 650,
        y: 300
      },
      goal_radius: 25,
      initial_velocity: {
        x: 7.68,
        y: 1.52
      },
      damping: 0.00714,
      gravity_constant: 277,
      dt: 1.0,
      max_steps: 4000,
      planets: [
        {
          id: 1,
          position: {
            x: 124,
            y: 479
          },
          mass: 118,
          radius: 13
        },
        {
          id: 2,
          position: {
            x: 557,
            y: 502
          },
          mass: 91,
          radius: 14
        },
        {
          id: 3,
          position: {
            x: 350,
            y: 85
          },
          mass: 104,
          radius: 11
        },
        {
          id: 4,
          position: {
            x: 655,
            y: 108
          },
          mass: 117,
          radius: 12
        },
        {
          id: 5,
          position: {
            x: 448,
            y: 131
          },
          mass: 90,
          radius: 13
        }
      ]
    },
    solution: {
      hint: "G=277 \u5f15\u529b\u4e0b\uff0c\u628a\u884c\u661f\u653e\u5230\u80fd\u628a\u5f39\u73e0\u5438\u8fdb\u7eff\u8272\u7ec8\u70b9\u7684\u4f4d\u7f6e",
      planets: [
        {
          x: 360,
          y: 420,
          mass: 60,
          radius: 10,
          label: "\u63a8\u8350"
        }
      ],
      size_solutions: {
        small: [
          {
            x: 406,
            y: 228,
            mass: 35,
            radius: 7,
            label: "\u63a8\u8350"
          }
        ],
        medium: [
          {
            x: 360,
            y: 420,
            mass: 60,
            radius: 10,
            label: "\u63a8\u8350"
          }
        ],
        large: [
          {
            x: 644,
            y: 326,
            mass: 90,
            radius: 13,
            label: "\u63a8\u8350"
          }
        ]
      }
    }
  },
  {
    id: "level35",
    label: "\u7b2c 35 \u5173",
    max_fails: 4,
    data: {
      width: 800,
      height: 600,
      start: {
        x: 100,
        y: 300
      },
      goal: {
        x: 650,
        y: 300
      },
      goal_radius: 23,
      initial_velocity: {
        x: 7.73,
        y: 2.67
      },
      damping: 0.00671,
      gravity_constant: 285,
      dt: 1.0,
      max_steps: 4000,
      planets: [
        {
          id: 1,
          position: {
            x: 489,
            y: 124
          },
          mass: 85,
          radius: 12
        },
        {
          id: 2,
          position: {
            x: 154,
            y: 147
          },
          mass: 98,
          radius: 13
        },
        {
          id: 3,
          position: {
            x: 587,
            y: 170
          },
          mass: 111,
          radius: 14
        },
        {
          id: 4,
          position: {
            x: 380,
            y: 193
          },
          mass: 84,
          radius: 11
        },
        {
          id: 5,
          position: {
            x: 173,
            y: 216
          },
          mass: 97,
          radius: 12
        },
        {
          id: 6,
          position: {
            x: 478,
            y: 239
          },
          mass: 110,
          radius: 13
        }
      ]
    },
    solution: {
      hint: "G=285 \u5f15\u529b\u4e0b\uff0c\u628a\u884c\u661f\u653e\u5230\u80fd\u628a\u5f39\u73e0\u5438\u8fdb\u7eff\u8272\u7ec8\u70b9\u7684\u4f4d\u7f6e",
      planets: [
        {
          x: 74,
          y: 236,
          mass: 60,
          radius: 10,
          label: "\u63a8\u8350"
        }
      ],
      size_solutions: {
        small: [
          {
            x: 260,
            y: 128,
            mass: 35,
            radius: 7,
            label: "\u63a8\u8350"
          }
        ],
        medium: [
          {
            x: 74,
            y: 236,
            mass: 60,
            radius: 10,
            label: "\u63a8\u8350"
          }
        ],
        large: [
          {
            x: 288,
            y: 310,
            mass: 90,
            radius: 13,
            label: "\u63a8\u8350"
          }
        ]
      }
    }
  },
  {
    id: "level36",
    label: "\u7b2c 36 \u5173",
    max_fails: 4,
    data: {
      width: 800,
      height: 600,
      start: {
        x: 100,
        y: 300
      },
      goal: {
        x: 650,
        y: 300
      },
      goal_radius: 22,
      initial_velocity: {
        x: 7.79,
        y: 2.99
      },
      damping: 0.00628,
      gravity_constant: 293,
      dt: 1.0,
      max_steps: 4000,
      planets: [

      ]
    },
    solution: {
      hint: "G=293 \u5f15\u529b\u4e0b\uff0c\u628a\u884c\u661f\u653e\u5230\u80fd\u628a\u5f39\u73e0\u5438\u8fdb\u7eff\u8272\u7ec8\u70b9\u7684\u4f4d\u7f6e",
      planets: [
        {
          x: 556,
          y: 42,
          mass: 60,
          radius: 10,
          label: "\u63a8\u8350"
        }
      ],
      size_solutions: {
        small: [
          {
            x: 546,
            y: 200,
            mass: 35,
            radius: 7,
            label: "\u63a8\u8350"
          }
        ],
        medium: [
          {
            x: 556,
            y: 42,
            mass: 60,
            radius: 10,
            label: "\u63a8\u8350"
          }
        ],
        large: [
          {
            x: 602,
            y: 270,
            mass: 90,
            radius: 13,
            label: "\u63a8\u8350"
          }
        ]
      }
    }
  },
  {
    id: "level37",
    label: "\u7b2c 37 \u5173",
    max_fails: 4,
    data: {
      width: 800,
      height: 600,
      start: {
        x: 100,
        y: 300
      },
      goal: {
        x: 650,
        y: 300
      },
      goal_radius: 21,
      initial_velocity: {
        x: 7.84,
        y: 2.35
      },
      damping: 0.00586,
      gravity_constant: 300,
      dt: 1.0,
      max_steps: 4000,
      planets: [
        {
          id: 1,
          position: {
            x: 323,
            y: 158
          },
          mass: 99,
          radius: 14
        },
        {
          id: 2,
          position: {
            x: 116,
            y: 181
          },
          mass: 112,
          radius: 11
        },
        {
          id: 3,
          position: {
            x: 549,
            y: 204
          },
          mass: 85,
          radius: 12
        },
        {
          id: 4,
          position: {
            x: 342,
            y: 227
          },
          mass: 98,
          radius: 13
        }
      ]
    },
    solution: {
      hint: "G=300 \u5f15\u529b\u4e0b\uff0c\u628a\u884c\u661f\u653e\u5230\u80fd\u628a\u5f39\u73e0\u5438\u8fdb\u7eff\u8272\u7ec8\u70b9\u7684\u4f4d\u7f6e",
      planets: [
        {
          x: 692,
          y: 538,
          mass: 60,
          radius: 10,
          label: "\u63a8\u8350"
        }
      ],
      size_solutions: {
        small: [
          {
            x: 582,
            y: 366,
            mass: 35,
            radius: 7,
            label: "\u63a8\u8350"
          }
        ],
        medium: [
          {
            x: 692,
            y: 538,
            mass: 60,
            radius: 10,
            label: "\u63a8\u8350"
          }
        ],
        large: [
          {
            x: 310,
            y: 252,
            mass: 90,
            radius: 13,
            label: "\u63a8\u8350"
          }
        ]
      }
    }
  },
  {
    id: "level38",
    label: "\u7b2c 38 \u5173",
    max_fails: 4,
    data: {
      width: 800,
      height: 600,
      start: {
        x: 100,
        y: 300
      },
      goal: {
        x: 650,
        y: 300
      },
      goal_radius: 20,
      initial_velocity: {
        x: 7.89,
        y: 0.98
      },
      damping: 0.00543,
      gravity_constant: 308,
      dt: 1.0,
      max_steps: 4000,
      planets: [

      ]
    },
    solution: {
      hint: "G=308 \u5f15\u529b\u4e0b\uff0c\u628a\u884c\u661f\u653e\u5230\u80fd\u628a\u5f39\u73e0\u5438\u8fdb\u7eff\u8272\u7ec8\u70b9\u7684\u4f4d\u7f6e",
      planets: [
        {
          x: 640,
          y: 280,
          mass: 60,
          radius: 10,
          label: "\u63a8\u8350"
        }
      ],
      size_solutions: {
        small: [
          {
            x: 640,
            y: 266,
            mass: 35,
            radius: 7,
            label: "\u63a8\u8350"
          }
        ],
        medium: [
          {
            x: 640,
            y: 280,
            mass: 60,
            radius: 10,
            label: "\u63a8\u8350"
          }
        ],
        large: [
          {
            x: 654,
            y: 266,
            mass: 90,
            radius: 13,
            label: "\u63a8\u8350"
          }
        ]
      }
    }
  },
  {
    id: "level39",
    label: "\u7b2c 39 \u5173",
    max_fails: 4,
    data: {
      width: 800,
      height: 600,
      start: {
        x: 100,
        y: 300
      },
      goal: {
        x: 650,
        y: 300
      },
      goal_radius: 19,
      initial_velocity: {
        x: 7.94,
        y: -0.71
      },
      damping: 0.00501,
      gravity_constant: 316,
      dt: 1.0,
      max_steps: 4000,
      planets: [
        {
          id: 1,
          position: {
            x: 285,
            y: 480
          },
          mass: 113,
          radius: 12
        },
        {
          id: 2,
          position: {
            x: 718,
            y: 503
          },
          mass: 86,
          radius: 13
        },
        {
          id: 3,
          position: {
            x: 511,
            y: 86
          },
          mass: 99,
          radius: 14
        },
        {
          id: 4,
          position: {
            x: 304,
            y: 109
          },
          mass: 112,
          radius: 11
        },
        {
          id: 5,
          position: {
            x: 97,
            y: 132
          },
          mass: 85,
          radius: 12
        },
        {
          id: 6,
          position: {
            x: 402,
            y: 155
          },
          mass: 98,
          radius: 13
        }
      ]
    },
    solution: {
      hint: "G=316 \u5f15\u529b\u4e0b\uff0c\u628a\u884c\u661f\u653e\u5230\u80fd\u628a\u5f39\u73e0\u5438\u8fdb\u7eff\u8272\u7ec8\u70b9\u7684\u4f4d\u7f6e",
      planets: [
        {
          x: 214,
          y: 502,
          mass: 60,
          radius: 10,
          label: "\u63a8\u8350"
        }
      ],
      size_solutions: {
        small: [
          {
            x: 392,
            y: 368,
            mass: 35,
            radius: 7,
            label: "\u63a8\u8350"
          }
        ],
        medium: [
          {
            x: 214,
            y: 502,
            mass: 60,
            radius: 10,
            label: "\u63a8\u8350"
          }
        ],
        large: [
          {
            x: 578,
            y: 242,
            mass: 90,
            radius: 13,
            label: "\u63a8\u8350"
          }
        ]
      }
    }
  },
  {
    id: "level40",
    label: "\u7b2c 40 \u5173",
    max_fails: 4,
    data: {
      width: 800,
      height: 600,
      start: {
        x: 100,
        y: 300
      },
      goal: {
        x: 650,
        y: 300
      },
      goal_radius: 18,
      initial_velocity: {
        x: 7.99,
        y: -2.17
      },
      damping: 0.00459,
      gravity_constant: 323,
      dt: 1.0,
      max_steps: 4000,
      planets: [
        {
          id: 1,
          position: {
            x: 650,
            y: 125
          },
          mass: 80,
          radius: 11
        },
        {
          id: 2,
          position: {
            x: 443,
            y: 148
          },
          mass: 93,
          radius: 12
        },
        {
          id: 3,
          position: {
            x: 108,
            y: 171
          },
          mass: 106,
          radius: 13
        },
        {
          id: 4,
          position: {
            x: 541,
            y: 194
          },
          mass: 119,
          radius: 14
        },
        {
          id: 5,
          position: {
            x: 334,
            y: 217
          },
          mass: 92,
          radius: 11
        }
      ]
    },
    solution: {
      hint: "G=323 \u5f15\u529b\u4e0b\uff0c\u628a\u884c\u661f\u653e\u5230\u80fd\u628a\u5f39\u73e0\u5438\u8fdb\u7eff\u8272\u7ec8\u70b9\u7684\u4f4d\u7f6e",
      planets: [
        {
          x: 306,
          y: 210,
          mass: 60,
          radius: 10,
          label: "\u63a8\u8350"
        }
      ],
      size_solutions: {
        small: [
          {
            x: 240,
            y: 256,
            mass: 35,
            radius: 7,
            label: "\u63a8\u8350"
          }
        ],
        medium: [
          {
            x: 306,
            y: 210,
            mass: 60,
            radius: 10,
            label: "\u63a8\u8350"
          }
        ],
        large: [
          {
            x: 324,
            y: 280,
            mass: 90,
            radius: 13,
            label: "\u63a8\u8350"
          }
        ]
      }
    }
  },
  {
    id: "level41",
    label: "\u7b2c 41 \u5173",
    max_fails: 4,
    data: {
      width: 800,
      height: 600,
      start: {
        x: 100,
        y: 300
      },
      goal: {
        x: 650,
        y: 300
      },
      goal_radius: 16,
      initial_velocity: {
        x: 8.04,
        y: -2.94
      },
      damping: 0.00417,
      gravity_constant: 331,
      dt: 1.0,
      max_steps: 4000,
      planets: [
        {
          id: 1,
          position: {
            x: 247,
            y: 362
          },
          mass: 87,
          radius: 14
        },
        {
          id: 2,
          position: {
            x: 680,
            y: 385
          },
          mass: 100,
          radius: 11
        },
        {
          id: 3,
          position: {
            x: 473,
            y: 408
          },
          mass: 113,
          radius: 12
        },
        {
          id: 4,
          position: {
            x: 266,
            y: 431
          },
          mass: 86,
          radius: 13
        },
        {
          id: 5,
          position: {
            x: 571,
            y: 454
          },
          mass: 99,
          radius: 14
        },
        {
          id: 6,
          position: {
            x: 364,
            y: 477
          },
          mass: 112,
          radius: 11
        }
      ]
    },
    solution: {
      hint: "G=331 \u5f15\u529b\u4e0b\uff0c\u628a\u884c\u661f\u653e\u5230\u80fd\u628a\u5f39\u73e0\u5438\u8fdb\u7eff\u8272\u7ec8\u70b9\u7684\u4f4d\u7f6e",
      planets: [
        {
          x: 124,
          y: 238,
          mass: 60,
          radius: 10,
          label: "\u63a8\u8350"
        }
      ],
      size_solutions: {
        small: [
          {
            x: 174,
            y: 248,
            mass: 35,
            radius: 7,
            label: "\u63a8\u8350"
          }
        ],
        medium: [
          {
            x: 124,
            y: 238,
            mass: 60,
            radius: 10,
            label: "\u63a8\u8350"
          }
        ],
        large: [
          {
            x: 146,
            y: 192,
            mass: 90,
            radius: 13,
            label: "\u63a8\u8350"
          }
        ]
      }
    }
  },
  {
    id: "level42",
    label: "\u7b2c 42 \u5173",
    max_fails: 4,
    data: {
      width: 800,
      height: 600,
      start: {
        x: 100,
        y: 300
      },
      goal: {
        x: 650,
        y: 300
      },
      goal_radius: 15,
      initial_velocity: {
        x: 8.09,
        y: -2.79
      },
      damping: 0.00376,
      gravity_constant: 338,
      dt: 1.0,
      max_steps: 4000,
      planets: [
        {
          id: 1,
          position: {
            x: 300,
            y: 150
          },
          mass: 95,
          radius: 13
        },
        {
          id: 2,
          position: {
            x: 500,
            y: 180
          },
          mass: 95,
          radius: 13
        },
        {
          id: 3,
          position: {
            x: 200,
            y: 500
          },
          mass: 95,
          radius: 13
        },
        {
          id: 4,
          position: {
            x: 550,
            y: 500
          },
          mass: 95,
          radius: 13
        },
        {
          id: 5,
          position: {
            x: 700,
            y: 200
          },
          mass: 95,
          radius: 13
        },
        {
          id: 6,
          position: {
            x: 700,
            y: 450
          },
          mass: 95,
          radius: 13
        }
      ]
    },
    solution: {
      hint: "G=338 \u5f15\u529b\u4e0b\uff0c\u628a\u884c\u661f\u653e\u5230\u80fd\u628a\u5f39\u73e0\u5438\u8fdb\u7eff\u8272\u7ec8\u70b9\u7684\u4f4d\u7f6e",
      planets: [
        {
          x: 266,
          y: 464,
          mass: 60,
          radius: 10,
          label: "\u63a8\u8350"
        }
      ],
      size_solutions: {
        small: [
          {
            x: 320,
            y: 86,
            mass: 35,
            radius: 7,
            label: "\u63a8\u8350"
          }
        ],
        medium: [
          {
            x: 266,
            y: 464,
            mass: 60,
            radius: 10,
            label: "\u63a8\u8350"
          }
        ],
        large: [
          {
            x: 446,
            y: 284,
            mass: 90,
            radius: 13,
            label: "\u63a8\u8350"
          }
        ]
      }
    }
  },
  {
    id: "level43",
    label: "\u7b2c 43 \u5173",
    max_fails: 3,
    data: {
      width: 800,
      height: 600,
      start: {
        x: 100,
        y: 300
      },
      goal: {
        x: 650,
        y: 300
      },
      goal_radius: 14,
      initial_velocity: {
        x: 8.14,
        y: -1.75
      },
      damping: 0.00334,
      gravity_constant: 346,
      dt: 1.0,
      max_steps: 4000,
      planets: [
        {
          id: 1,
          position: {
            x: 720,
            y: 500
          },
          mass: 100,
          radius: 13
        }
      ]
    },
    solution: {
      hint: "G=346 \u5f15\u529b\u4e0b\uff0c\u628a\u884c\u661f\u653e\u5230\u80fd\u628a\u5f39\u73e0\u5438\u8fdb\u7eff\u8272\u7ec8\u70b9\u7684\u4f4d\u7f6e",
      planets: [
        {
          x: 680,
          y: 302,
          mass: 60,
          radius: 10,
          label: "\u63a8\u8350"
        }
      ],
      size_solutions: {
        small: [
          {
            x: 680,
            y: 284,
            mass: 35,
            radius: 7,
            label: "\u63a8\u8350"
          }
        ],
        medium: [
          {
            x: 680,
            y: 302,
            mass: 60,
            radius: 10,
            label: "\u63a8\u8350"
          }
        ],
        large: [
          {
            x: 734,
            y: 302,
            mass: 90,
            radius: 13,
            label: "\u63a8\u8350"
          }
        ]
      }
    }
  },
  {
    id: "level44",
    label: "\u7b2c 44 \u5173",
    max_fails: 3,
    data: {
      width: 800,
      height: 600,
      start: {
        x: 100,
        y: 300
      },
      goal: {
        x: 650,
        y: 300
      },
      goal_radius: 13,
      initial_velocity: {
        x: 8.19,
        y: -0.16
      },
      damping: 0.00293,
      gravity_constant: 354,
      dt: 1.0,
      max_steps: 4000,
      planets: [
        {
          id: 1,
          position: {
            x: 574,
            y: 329
          },
          mass: 108,
          radius: 11
        },
        {
          id: 2,
          position: {
            x: 367,
            y: 352
          },
          mass: 81,
          radius: 12
        }
      ]
    },
    solution: {
      hint: "G=354 \u5f15\u529b\u4e0b\uff0c\u628a\u884c\u661f\u653e\u5230\u80fd\u628a\u5f39\u73e0\u5438\u8fdb\u7eff\u8272\u7ec8\u70b9\u7684\u4f4d\u7f6e",
      planets: [
        {
          x: 74,
          y: 166,
          mass: 60,
          radius: 10,
          label: "\u63a8\u8350"
        }
      ],
      size_solutions: {
        small: [
          {
            x: 144,
            y: 152,
            mass: 35,
            radius: 7,
            label: "\u63a8\u8350"
          }
        ],
        medium: [
          {
            x: 74,
            y: 166,
            mass: 60,
            radius: 10,
            label: "\u63a8\u8350"
          }
        ],
        large: [
          {
            x: 428,
            y: 184,
            mass: 90,
            radius: 13,
            label: "\u63a8\u8350"
          }
        ]
      }
    }
  },
  {
    id: "level45",
    label: "\u7b2c 45 \u5173",
    max_fails: 3,
    data: {
      width: 800,
      height: 600,
      start: {
        x: 100,
        y: 300
      },
      goal: {
        x: 650,
        y: 300
      },
      goal_radius: 12,
      initial_velocity: {
        x: 8.24,
        y: 1.48
      },
      damping: 0.00252,
      gravity_constant: 361,
      dt: 1.0,
      max_steps: 4000,
      planets: [
        {
          id: 1,
          position: {
            x: 171,
            y: 126
          },
          mass: 115,
          radius: 14
        },
        {
          id: 2,
          position: {
            x: 604,
            y: 149
          },
          mass: 88,
          radius: 11
        },
        {
          id: 3,
          position: {
            x: 397,
            y: 172
          },
          mass: 101,
          radius: 12
        },
        {
          id: 4,
          position: {
            x: 190,
            y: 195
          },
          mass: 114,
          radius: 13
        },
        {
          id: 5,
          position: {
            x: 495,
            y: 218
          },
          mass: 87,
          radius: 14
        },
        {
          id: 6,
          position: {
            x: 288,
            y: 241
          },
          mass: 100,
          radius: 11
        }
      ]
    },
    solution: {
      hint: "G=361 \u5f15\u529b\u4e0b\uff0c\u628a\u884c\u661f\u653e\u5230\u80fd\u628a\u5f39\u73e0\u5438\u8fdb\u7eff\u8272\u7ec8\u70b9\u7684\u4f4d\u7f6e",
      planets: [
        {
          x: 654,
          y: 504,
          mass: 60,
          radius: 10,
          label: "\u63a8\u8350"
        }
      ],
      size_solutions: {
        small: [
          {
            x: 560,
            y: 438,
            mass: 35,
            radius: 7,
            label: "\u63a8\u8350"
          }
        ],
        medium: [
          {
            x: 654,
            y: 504,
            mass: 60,
            radius: 10,
            label: "\u63a8\u8350"
          }
        ],
        large: [
          {
            x: 76,
            y: 416,
            mass: 90,
            radius: 13,
            label: "\u63a8\u8350"
          }
        ]
      }
    }
  },
  {
    id: "level46",
    label: "\u7b2c 46 \u5173",
    max_fails: 3,
    data: {
      width: 800,
      height: 600,
      start: {
        x: 100,
        y: 300
      },
      goal: {
        x: 650,
        y: 300
      },
      goal_radius: 10,
      initial_velocity: {
        x: 8.3,
        y: 2.66
      },
      damping: 0.00211,
      gravity_constant: 369,
      dt: 1.0,
      max_steps: 4000,
      planets: [
        {
          id: 1,
          position: {
            x: 536,
            y: 211
          },
          mass: 82,
          radius: 13
        },
        {
          id: 2,
          position: {
            x: 329,
            y: 234
          },
          mass: 95,
          radius: 14
        }
      ]
    },
    solution: {
      hint: "G=369 \u5f15\u529b\u4e0b\uff0c\u628a\u884c\u661f\u653e\u5230\u80fd\u628a\u5f39\u73e0\u5438\u8fdb\u7eff\u8272\u7ec8\u70b9\u7684\u4f4d\u7f6e",
      planets: [
        {
          x: 312,
          y: 460,
          mass: 60,
          radius: 10,
          label: "\u63a8\u8350"
        }
      ],
      size_solutions: {
        small: [
          {
            x: 296,
            y: 410,
            mass: 35,
            radius: 7,
            label: "\u63a8\u8350"
          }
        ],
        medium: [
          {
            x: 312,
            y: 460,
            mass: 60,
            radius: 10,
            label: "\u63a8\u8350"
          }
        ],
        large: [
          {
            x: 338,
            y: 508,
            mass: 90,
            radius: 13,
            label: "\u63a8\u8350"
          }
        ]
      }
    }
  },
  {
    id: "level47",
    label: "\u7b2c 47 \u5173",
    max_fails: 3,
    data: {
      width: 800,
      height: 600,
      start: {
        x: 100,
        y: 300
      },
      goal: {
        x: 650,
        y: 300
      },
      goal_radius: 9,
      initial_velocity: {
        x: 8.35,
        y: 2.99
      },
      damping: 0.00171,
      gravity_constant: 377,
      dt: 1.0,
      max_steps: 4000,
      planets: [
        {
          id: 1,
          position: {
            x: 133,
            y: 448
          },
          mass: 89,
          radius: 12
        },
        {
          id: 2,
          position: {
            x: 566,
            y: 471
          },
          mass: 102,
          radius: 13
        },
        {
          id: 3,
          position: {
            x: 359,
            y: 494
          },
          mass: 115,
          radius: 14
        },
        {
          id: 4,
          position: {
            x: 152,
            y: 517
          },
          mass: 88,
          radius: 11
        },
        {
          id: 5,
          position: {
            x: 457,
            y: 100
          },
          mass: 101,
          radius: 12
        },
        {
          id: 6,
          position: {
            x: 250,
            y: 123
          },
          mass: 114,
          radius: 13
        },
        {
          id: 7,
          position: {
            x: 683,
            y: 146
          },
          mass: 87,
          radius: 14
        }
      ]
    },
    solution: {
      hint: "G=377 \u5f15\u529b\u4e0b\uff0c\u628a\u884c\u661f\u653e\u5230\u80fd\u628a\u5f39\u73e0\u5438\u8fdb\u7eff\u8272\u7ec8\u70b9\u7684\u4f4d\u7f6e",
      planets: [
        {
          x: 82,
          y: 406,
          mass: 60,
          radius: 10,
          label: "\u63a8\u8350"
        }
      ],
      size_solutions: {
        small: [
          {
            x: 202,
            y: 206,
            mass: 35,
            radius: 7,
            label: "\u63a8\u8350"
          }
        ],
        medium: [
          {
            x: 82,
            y: 406,
            mass: 60,
            radius: 10,
            label: "\u63a8\u8350"
          }
        ],
        large: [
          {
            x: 420,
            y: 326,
            mass: 90,
            radius: 13,
            label: "\u63a8\u8350"
          }
        ]
      }
    }
  },
  {
    id: "level48",
    label: "\u7b2c 48 \u5173",
    max_fails: 3,
    data: {
      width: 800,
      height: 600,
      start: {
        x: 100,
        y: 300
      },
      goal: {
        x: 650,
        y: 300
      },
      goal_radius: 8,
      initial_velocity: {
        x: 8.4,
        y: 2.38
      },
      damping: 0.0013,
      gravity_constant: 384,
      dt: 1.0,
      max_steps: 4000,
      planets: [
        {
          id: 1,
          position: {
            x: 498,
            y: 93
          },
          mass: 96,
          radius: 11
        },
        {
          id: 2,
          position: {
            x: 291,
            y: 116
          },
          mass: 109,
          radius: 12
        },
        {
          id: 3,
          position: {
            x: 596,
            y: 139
          },
          mass: 82,
          radius: 13
        },
        {
          id: 4,
          position: {
            x: 389,
            y: 162
          },
          mass: 95,
          radius: 14
        },
        {
          id: 5,
          position: {
            x: 182,
            y: 185
          },
          mass: 108,
          radius: 11
        },
        {
          id: 6,
          position: {
            x: 615,
            y: 208
          },
          mass: 81,
          radius: 12
        },
        {
          id: 7,
          position: {
            x: 280,
            y: 231
          },
          mass: 94,
          radius: 13
        }
      ]
    },
    solution: {
      hint: "G=384 \u5f15\u529b\u4e0b\uff0c\u628a\u884c\u661f\u653e\u5230\u80fd\u628a\u5f39\u73e0\u5438\u8fdb\u7eff\u8272\u7ec8\u70b9\u7684\u4f4d\u7f6e",
      planets: [
        {
          x: 464,
          y: 236,
          mass: 60,
          radius: 10,
          label: "\u63a8\u8350"
        }
      ],
      size_solutions: {
        small: [
          {
            x: 422,
            y: 382,
            mass: 35,
            radius: 7,
            label: "\u63a8\u8350"
          }
        ],
        medium: [
          {
            x: 464,
            y: 236,
            mass: 60,
            radius: 10,
            label: "\u63a8\u8350"
          }
        ],
        large: [
          {
            x: 558,
            y: 286,
            mass: 90,
            radius: 13,
            label: "\u63a8\u8350"
          }
        ]
      }
    }
  },
  {
    id: "level49",
    label: "\u7b2c 49 \u5173",
    max_fails: 3,
    data: {
      width: 800,
      height: 600,
      start: {
        x: 100,
        y: 300
      },
      goal: {
        x: 650,
        y: 300
      },
      goal_radius: 7,
      initial_velocity: {
        x: 8.45,
        y: 1.01
      },
      damping: 0.0009,
      gravity_constant: 392,
      dt: 1.0,
      max_steps: 4000,
      planets: [

      ]
    },
    solution: {
      hint: "G=392 \u5f15\u529b\u4e0b\uff0c\u628a\u884c\u661f\u653e\u5230\u80fd\u628a\u5f39\u73e0\u5438\u8fdb\u7eff\u8272\u7ec8\u70b9\u7684\u4f4d\u7f6e",
      planets: [
        {
          x: 732,
          y: 180,
          mass: 60,
          radius: 10,
          label: "\u63a8\u8350"
        }
      ],
      size_solutions: {
        small: [
          {
            x: 694,
            y: 184,
            mass: 35,
            radius: 7,
            label: "\u63a8\u8350"
          }
        ],
        medium: [
          {
            x: 732,
            y: 180,
            mass: 60,
            radius: 10,
            label: "\u63a8\u8350"
          }
        ],
        large: [
          {
            x: 722,
            y: 240,
            mass: 90,
            radius: 13,
            label: "\u63a8\u8350"
          }
        ]
      }
    }
  },
  {
    id: "level50",
    label: "\u7b2c 50 \u5173",
    max_fails: 3,
    data: {
      width: 800,
      height: 600,
      start: {
        x: 100,
        y: 300
      },
      goal: {
        x: 650,
        y: 300
      },
      goal_radius: 6,
      initial_velocity: {
        x: 8.5,
        y: -0.67
      },
      damping: 0.0005,
      gravity_constant: 400,
      dt: 1.0,
      max_steps: 4000,
      planets: [
        {
          id: 1,
          position: {
            x: 460,
            y: 415
          },
          mass: 110,
          radius: 13
        },
        {
          id: 2,
          position: {
            x: 253,
            y: 438
          },
          mass: 83,
          radius: 14
        },
        {
          id: 3,
          position: {
            x: 558,
            y: 461
          },
          mass: 96,
          radius: 11
        },
        {
          id: 4,
          position: {
            x: 351,
            y: 484
          },
          mass: 109,
          radius: 12
        },
        {
          id: 5,
          position: {
            x: 144,
            y: 507
          },
          mass: 82,
          radius: 13
        },
        {
          id: 6,
          position: {
            x: 577,
            y: 90
          },
          mass: 95,
          radius: 14
        },
        {
          id: 7,
          position: {
            x: 242,
            y: 113
          },
          mass: 108,
          radius: 11
        },
        {
          id: 8,
          position: {
            x: 675,
            y: 136
          },
          mass: 81,
          radius: 12
        }
      ]
    },
    solution: {
      hint: "G=400 \u5f15\u529b\u4e0b\uff0c\u628a\u884c\u661f\u653e\u5230\u80fd\u628a\u5f39\u73e0\u5438\u8fdb\u7eff\u8272\u7ec8\u70b9\u7684\u4f4d\u7f6e",
      planets: [
        {
          x: 222,
          y: 224,
          mass: 60,
          radius: 10,
          label: "\u63a8\u8350"
        }
      ],
      size_solutions: {
        small: [
          {
            x: 170,
            y: 228,
            mass: 35,
            radius: 7,
            label: "\u63a8\u8350"
          }
        ],
        medium: [
          {
            x: 222,
            y: 224,
            mass: 60,
            radius: 10,
            label: "\u63a8\u8350"
          }
        ],
        large: [
          {
            x: 242,
            y: 200,
            mass: 90,
            radius: 13,
            label: "\u63a8\u8350"
          }
        ]
      }
    }
  }
];
export const DEFAULT_LEVEL = "level1";
