import math
import unittest

from gravity_marbles.vec2 import Vec2


class TestVec2(unittest.TestCase):
    def test_add(self):
        self.assertEqual(Vec2(1, 2) + Vec2(3, 4), Vec2(4, 6))

    def test_sub(self):
        self.assertEqual(Vec2(3, 4) - Vec2(1, 1), Vec2(2, 3))

    def test_mul_scalar(self):
        self.assertEqual(Vec2(1, -2) * 3, Vec2(3, -6))
        self.assertEqual(3 * Vec2(1, -2), Vec2(3, -6))

    def test_div_scalar(self):
        self.assertEqual(Vec2(4, 2) / 2, Vec2(2, 1))

    def test_neg(self):
        self.assertEqual(-Vec2(1, -2), Vec2(-1, 2))

    def test_mag2(self):
        self.assertEqual(Vec2(3, 4).mag2(), 25.0)

    def test_mag(self):
        self.assertEqual(Vec2(3, 4).mag(), 5.0)

    def test_normalized(self):
        v = Vec2(3, 4).normalized()
        self.assertAlmostEqual(v.x, 0.6)
        self.assertAlmostEqual(v.y, 0.8)

    def test_normalized_zero(self):
        self.assertEqual(Vec2(0, 0).normalized(), Vec2(0, 0))

    def test_dot(self):
        self.assertEqual(Vec2(1, 2).dot(Vec2(3, 4)), 11.0)


if __name__ == "__main__":
    unittest.main()
