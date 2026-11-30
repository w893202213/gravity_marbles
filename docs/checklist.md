# 引力弹珠（Gravity Marbles）后端 Checklist

> 每一项通过运行代码或观察行为来验证，聚焦系统行为。

## 实现完整性
- [ ] `Vec2` 加/减/数乘/除/模长/归一化/点积结果正确（验证：`test_vec2` 通过，对应 AC2/AC3 前置）
- [ ] 数据模型 `Planet`/`Level`/`SimState`/`SimStatus`/`SimResult` 可实例化（验证：import 后构造无异常）
- [ ] `compute_acceleration` 单行星方向正确、双行星矢量和正确、阻尼生效（验证：`test_physics` 通过，对应 AC2/AC3）
- [ ] `load_level`/`level_from_dict` 能从 JSON 加载并校验（验证：`test_level` 通过，对应 AC1）
- [ ] `Engine.step` 判定：出界负、进终点胜、撞行星负、超时负（验证：`test_engine` 通过，对应 AC4/AC5/AC6）
- [ ] 行星放置/移动/移除后，下一步按新行星列表计算（验证：`test_engine` 通过，对应 AC7）
- [ ] `trajectory()` 返回按采样间隔记录的小球轨迹（验证：`test_engine` 通过，对应 AC8）
- [ ] `status()` 能查询「进行中/胜/负」，支持逐步推进（验证：`test_engine` 通过，对应 AC9）
- [ ] 包导出 `Engine`、`load_level` 等公共 API 可正常 import（验证：`python -c "import gravity_marbles as g; print(g.Engine, g.load_level)"` 无 `ImportError`）

## 集成
- [ ] `Engine` 正确调用 `physics.compute_acceleration`、`physics.integrate` 与判定逻辑（验证：全部测试通过）
- [ ] 所有公开接口至少被一个真实调用方使用（验证：全部测试通过，无孤立接口）

## 编译与测试
- [ ] `python -m unittest discover -s tests -v` 全部通过（对应 N4）

## 端到端场景
- [ ] 场景 1：加载 `tests/fixtures/level1.json` → `run()` → 小球被行星引力牵引进终点，`status == WIN`，轨迹非空（验证：`test_engine` 端到端用例）
- [ ] 场景 2：无行星、初速度指向场外 → `run()` → `status == LOSE_OUT_OF_BOUNDS`（验证：`test_engine` 出界用例）
- [ ] 场景 3：相同关卡 `run()` 两次 → 两次 `trajectory` 完全一致（验证：确定性用例，对应 AC10/N1）
