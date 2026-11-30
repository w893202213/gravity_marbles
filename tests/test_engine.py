import os
import unittest

from gravity_marbles.engine import Engine
from gravity_marbles.level import level_from_dict, load_level
from gravity_marbles.model import SimStatus
from gravity_marbles.vec2 import Vec2

FIXTURE = os.path.join(os.path.dirname(__file__), "fixtures", "level1.json")


def _level(**overrides):
    data = {
        "width": 100,
        "height": 100,
        "start": {"x": 0, "y": 50},
        "goal": {"x": 90, "y": 50},
        "goal_radius": 5,
        "initial_velocity": {"x": 10, "y": 0},
        "damping": 0.0,
        "gravity_constant": 1.0,
        "dt": 0.1,
        "max_steps": 100,
        "planets": [],
    }
    data.update(overrides)
    return level_from_dict(data)


class TestEngineCore(unittest.TestCase):
    def test_win(self):
        engine = Engine(_level())
        result = engine.run()
        self.assertEqual(result.status, SimStatus.WIN)

    def test_lose_out_of_bounds(self):
        engine = Engine(
            _level(start={"x": 50, "y": 50}, initial_velocity={"x": -10, "y": 0})
        )
        result = engine.run()
        self.assertEqual(result.status, SimStatus.LOSE_OUT_OF_BOUNDS)

    def test_lose_collision(self):
        engine = Engine(
            _level(
                planets=[
                    {"id": 1, "position": {"x": 30, "y": 50}, "mass": 100, "radius": 5}
                ]
            )
        )
        result = engine.run()
        self.assertEqual(result.status, SimStatus.LOSE_COLLISION)

    def test_lose_timeout(self):
        engine = Engine(
            _level(
                start={"x": 0, "y": 50},
                goal={"x": 90, "y": 50},
                initial_velocity={"x": 0, "y": 0},
                max_steps=10,
            )
        )
        result = engine.run()
        self.assertEqual(result.status, SimStatus.LOSE_TIMEOUT)
        self.assertEqual(result.steps, 10)

    def test_step_advances_state(self):
        engine = Engine(_level(max_steps=100))
        engine.step()
        self.assertEqual(engine.state().step, 1)
        self.assertEqual(engine.status(), SimStatus.RUNNING)

    def test_step_noop_after_terminal(self):
        engine = Engine(
            _level(start={"x": 50, "y": 50}, initial_velocity={"x": -10, "y": 0})
        )
        engine.run()
        final_step = engine.state().step
        engine.step()  # 终态后应无副作用
        self.assertEqual(engine.state().step, final_step)

    def test_trajectory_sampling(self):
        engine = Engine(
            _level(
                start={"x": 0, "y": 50},
                goal={"x": 90, "y": 50},
                initial_velocity={"x": 0, "y": 0},
                max_steps=10,
            ),
            sample_interval=2,
        )
        engine.run()
        # 初始点 + 第 2/4/6/8/10 步 = 6 个点
        self.assertEqual(len(engine.trajectory()), 6)

    def test_determinism(self):
        a = Engine(_level(planets=[{"id": 1, "position": {"x": 50, "y": 50}, "mass": 200, "radius": 5}]))
        b = Engine(_level(planets=[{"id": 1, "position": {"x": 50, "y": 50}, "mass": 200, "radius": 5}]))
        ta = a.run().trajectory
        tb = b.run().trajectory
        self.assertEqual(ta, tb)


class TestPlanetOps(unittest.TestCase):
    def test_place_planet_affects_next_step(self):
        # 小球初速 0，放置一颗大质量行星在正前方，会被吸引而不再原地静止
        engine = Engine(
            _level(start={"x": 0, "y": 50}, goal={"x": 90, "y": 50}, initial_velocity={"x": 0, "y": 0})
        )
        engine.place_planet(Vec2(50, 50), mass=1000, radius=5)
        engine.step()
        # 被行星吸引，位置应发生变化
        self.assertNotEqual(engine.state().position, Vec2(0, 50))

    def test_move_planet(self):
        engine = Engine(_level())
        planet = engine.place_planet(Vec2(10, 10), mass=100, radius=5)
        engine.move_planet(planet.id, Vec2(20, 20))
        moved = next(p for p in engine.planets() if p.id == planet.id)
        self.assertEqual(moved.position, Vec2(20, 20))

    def test_remove_planet(self):
        engine = Engine(_level())
        planet = engine.place_planet(Vec2(10, 10), mass=100, radius=5)
        engine.remove_planet(planet.id)
        self.assertEqual(len(engine.planets()), 0)

    def test_remove_planet_missing(self):
        engine = Engine(_level())
        with self.assertRaises(KeyError):
            engine.remove_planet(999)

    def test_move_planet_missing(self):
        engine = Engine(_level())
        with self.assertRaises(KeyError):
            engine.move_planet(999, Vec2(0, 0))

    def test_reset_restores_initial_planets(self):
        engine = Engine(_level(planets=[{"id": 1, "position": {"x": 30, "y": 50}, "mass": 100, "radius": 5}]))
        engine.place_planet(Vec2(70, 50), mass=100, radius=5)
        self.assertEqual(len(engine.planets()), 2)
        engine.reset()
        self.assertEqual(len(engine.planets()), 1)
        self.assertEqual(engine.planets()[0].id, 1)


class TestEndToEnd(unittest.TestCase):
    def test_level1_reaches_goal(self):
        level = load_level(FIXTURE)
        result = Engine(level).run()
        self.assertEqual(result.status, SimStatus.WIN)
        self.assertGreater(len(result.trajectory), 1)


if __name__ == "__main__":
    unittest.main()
