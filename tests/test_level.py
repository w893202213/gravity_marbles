import os
import unittest

from gravity_marbles.level import level_from_dict, load_level
from gravity_marbles.vec2 import Vec2

FIXTURE = os.path.join(os.path.dirname(__file__), "fixtures", "level1.json")


class TestLevel(unittest.TestCase):
    def test_load_level_fields(self):
        level = load_level(FIXTURE)
        self.assertEqual(level.width, 800.0)
        self.assertEqual(level.height, 600.0)
        self.assertEqual(level.start, Vec2(100, 300))
        self.assertEqual(level.goal, Vec2(700, 300))
        self.assertEqual(level.goal_radius, 50.0)
        self.assertEqual(level.initial_velocity, Vec2(0, 0))
        self.assertEqual(level.damping, 0.05)
        self.assertEqual(level.gravity_constant, 100.0)
        self.assertEqual(level.dt, 1.0)
        self.assertEqual(level.max_steps, 5000)
        self.assertEqual(len(level.planets), 1)
        self.assertEqual(level.planets[0].id, 1)
        self.assertEqual(level.planets[0].position, Vec2(790, 300))
        self.assertEqual(level.planets[0].mass, 5000.0)
        self.assertEqual(level.planets[0].radius, 10.0)

    def test_defaults(self):
        level = level_from_dict(
            {
                "width": 10,
                "height": 10,
                "start": {"x": 0, "y": 0},
                "goal": {"x": 5, "y": 5},
                "goal_radius": 1,
                "damping": 0.1,
                "gravity_constant": 1,
                "dt": 0.1,
                "max_steps": 10,
            }
        )
        self.assertEqual(level.initial_velocity, Vec2(0, 0))
        self.assertEqual(level.planets, [])

    def test_invalid_negative_width(self):
        with self.assertRaises(ValueError):
            level_from_dict(
                {
                    "width": -1,
                    "height": 10,
                    "start": {"x": 0, "y": 0},
                    "goal": {"x": 5, "y": 5},
                    "goal_radius": 1,
                    "damping": 0.1,
                    "gravity_constant": 1,
                    "dt": 0.1,
                    "max_steps": 10,
                }
            )

    def test_invalid_damping_out_of_range(self):
        with self.assertRaises(ValueError):
            level_from_dict(
                {
                    "width": 10,
                    "height": 10,
                    "start": {"x": 0, "y": 0},
                    "goal": {"x": 5, "y": 5},
                    "goal_radius": 1,
                    "damping": 1.5,
                    "gravity_constant": 1,
                    "dt": 0.1,
                    "max_steps": 10,
                }
            )

    def test_missing_field(self):
        with self.assertRaises(ValueError):
            level_from_dict({"width": 10})

    def test_invalid_planet_mass(self):
        with self.assertRaises(ValueError):
            level_from_dict(
                {
                    "width": 10,
                    "height": 10,
                    "start": {"x": 0, "y": 0},
                    "goal": {"x": 5, "y": 5},
                    "goal_radius": 1,
                    "damping": 0.1,
                    "gravity_constant": 1,
                    "dt": 0.1,
                    "max_steps": 10,
                    "planets": [{"position": {"x": 1, "y": 1}, "mass": -1, "radius": 1}],
                }
            )


if __name__ == "__main__":
    unittest.main()
