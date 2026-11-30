import unittest

from gravity_marbles.model import Planet
from gravity_marbles.physics import compute_acceleration, integrate
from gravity_marbles.vec2 import Vec2


class TestPhysics(unittest.TestCase):
    def test_single_planet_acceleration_direction(self):
        # 行星在正 x 方向，小球在原点，无速度、无阻尼
        planet = Planet(id=1, position=Vec2(10, 0), mass=2.0, radius=1.0)
        a = compute_acceleration(Vec2(0, 0), Vec2(0, 0), [planet], G=1.0, damping=0.0)
        # 指向行星方向，即 +x
        self.assertGreater(a.x, 0)
        self.assertAlmostEqual(a.y, 0.0)

    def test_superposition(self):
        # 两个等质量行星，对称置于 x 轴两侧，y 分量应相互抵消
        p1 = Planet(id=1, position=Vec2(0, 10), mass=1.0, radius=1.0)
        p2 = Planet(id=2, position=Vec2(0, -10), mass=1.0, radius=1.0)
        a = compute_acceleration(Vec2(0, 0), Vec2(0, 0), [p1, p2], G=1.0, damping=0.0)
        self.assertAlmostEqual(a.x, 0.0)
        self.assertAlmostEqual(a.y, 0.0)

    def test_superposition_magnitude_doubles(self):
        # 两个相同行星在相同方向，合力应为单个的两倍
        p1 = Planet(id=1, position=Vec2(10, 0), mass=1.0, radius=1.0)
        p2 = Planet(id=2, position=Vec2(10, 0), mass=1.0, radius=1.0)
        single = compute_acceleration(Vec2(0, 0), Vec2(0, 0), [p1], G=1.0, damping=0.0)
        double = compute_acceleration(Vec2(0, 0), Vec2(0, 0), [p1, p2], G=1.0, damping=0.0)
        self.assertAlmostEqual(double.x, 2 * single.x)

    def test_damping(self):
        planet = Planet(id=1, position=Vec2(10, 0), mass=0.0, radius=1.0)
        v = Vec2(5, 0)
        a = compute_acceleration(Vec2(0, 0), v, [planet], G=1.0, damping=0.5)
        # 无引力（质量 0），仅阻尼：-damping*v = (-2.5, 0)
        self.assertAlmostEqual(a.x, -2.5)
        self.assertAlmostEqual(a.y, 0.0)

    def test_integrate_semi_implicit(self):
        pos = Vec2(0, 0)
        vel = Vec2(1, 0)
        accel = Vec2(1, 0)
        new_pos, new_vel = integrate(pos, vel, accel, dt=1.0)
        self.assertEqual(new_vel, Vec2(2, 0))
        self.assertEqual(new_pos, Vec2(2, 0))


if __name__ == "__main__":
    unittest.main()
