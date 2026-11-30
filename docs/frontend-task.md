# 引力弹珠 · 前端任务拆解（task.md）

**依赖链：T1 → T2/T3/T4 并行 → T5/T6/T7 → T8 → T9**

### T1 · 目录与关卡文件准备
- 在项目根创建 `web/` 及其子目录 `css/`、`js/`、`levels/`
- 把 `tests/fixtures/level1.json` 拷贝到 `web/levels/level1.json`
- 验证：`ls web/levels/` 看到 level1.json

### T2 · HTML 骨架（web/index.html）
- 页面骨架：Canvas 容器、控制条（运行/暂停/重置/删除四按钮）、关卡下拉、状态横幅、loading 遮罩
- `<script type="module" src="js/app.js"></script>` 引用
- Pyodide CDN script 标签：`https://cdn.jsdelivr.net/pyodide/v0.27.7/full/pyodide.js`
- 验证：DOM 结构完整，按钮初始 disabled

### T3 · CSS（web/css/main.css）
- 页面布局：flex 上下结构，控制条在上，Canvas 居中撑满剩余空间
- 霓虹风格按钮样式、关卡下拉样式
- 状态横幅：宽幅，绝对定位覆盖 Canvas，绿色（胜）/ 红色（负）
- loading 遮罩：半透黑 + 居中 loading 圆环 + 文字
- 验证：打开 index.html 看到布局正确、控件样式到位

### T4 · 关卡清单（web/js/levels.js）
- 导出 `LEVELS = ["level1"]`、`DEFAULT_LEVEL = "level1"`
- 验证：`node -e "import('./web/js/levels.js').then(m=>console.log(m.LEVELS))"`

### T5 · 引力场计算（web/js/gravity-field.js）
- 导出 `sampleGrid(planets, G, width, height, cols=20, rows=15)`
- 反平方引力叠加公式（与 Python physics.compute_acceleration 一致）
- 每格返回 `{ax, ay}`；距离过小时 SOFTENING=1.0 防止除零
- 验证：Node 喂一颗行星，topLeft 采样点 ax/ay 指向行星方向（>0）

### T6 · Pyodide 桥接（web/js/pyodide-bridge.js）
- `init()`：`loadPyodide({indexURL: "https://cdn.jsdelivr.net/pyodide/v0.27.7/full/"})` → FS.mkdir → fetch 6 个 .py（`/gravity_marbles/xxx.py`）→ FS.writeFile → `import gravity_marbles`
- `loadLevel(name)`：fetch `/web/levels/<name>.json` → Python `level_from_dict` → `Engine`
- `step() / reset() / placePlanet / movePlanet / removePlanet` — 通过 `pyodide.runPython` 调用 Engine 方法，坐标用 `Vec2(x, y)`
- `state / status / planets / trajectory / level` — 读取后把 Vec2 / Planet 序列化成 plain object 返回
- 验证（手动在浏览器控制台）：`bridge.init()` → `bridge.loadLevel('level1')` → `bridge.step()` → `bridge.status()` → `"running"`

### T7 · Canvas 渲染（web/js/render.js）
- 导出 `draw(ctx, app)`，分两段：
  - 屏幕坐标：清屏 → 背景星空（渐变 + mulberry32 伪随机散点）→ 边界 → 小球
  - 世界坐标（translate + scale）：引力场箭头 → 起点 → 终点 → 行星（HSL mass 颜色映射）→ ghost → 轨迹
- 所有绘制固定顺序；质量颜色映射：低 mass → 冷色相（280°/紫，亮度 30%），高 mass → 暖色相（0→50°/红黄，亮度 70%）
- 验证：在浏览器 mock 一份 app 对象调 draw()，观察 10 个元素是否都呈现

### T8 · 应用编排与交互（web/js/app.js）
- 全局状态 `app`（mode / level / scale / offset / planets / state / trajectory / massMax / ghost / selectedPlanetId / isDragging / draggedPlanetId）
- `worldToScreen / screenToWorld`：scale 按 `min((canvasW-2p)/level.width, (canvasH-2p)/level.height)` 算，居中 offset
- resize 监听：重算 scale / offset
- 事件：
  - mousedown（paused 态）：命中行星 → 选中 + 拖拽开始；空白场 → 放置新行星
  - mousemove（拖拽中）：更新 ghost 位置（clamp 到场内）
  - mouseup：拖拽结束 → `bridge.movePlanet()` 或 `bridge.placePlanet()`
  - Delete 键：删除 `selectedPlanetId`
  - 按钮：运行 → mode="running" + loop；暂停 → mode="paused"；重置 → `bridge.reset()`
  - 关卡下拉切换 → `bridge.loadLevel()`
- 主循环：`requestAnimationFrame`，Running 态每帧先 `bridge.step()` 再 draw；命中终态自动 pause
- Loading 遮罩：`bridge.init()` 完成后隐藏
- 状态横幅：status !== "running" 时显示，按 `STATUS_TO_BANNER` 映射文案
- 验证：完整交互一遍能完成「加载关卡 → 放置行星 → 运行 → 到达终点」流程

### T9 · 端到端验证
- `python -m http.server 8000` 启动静态服务器
- 浏览器打开，重复 AC1–AC16 的每条行为验证
- 记录结果

---

## 实现中修复的 Bug 清单

| # | 位置 | 问题 | 修复 |
|---|------|------|------|
| 1 | pyodide-bridge.js: 69 | `${...!r}` 是 Python f-string 语法，放进 JS 模板字符串导致语法错误 | 删掉 `!r`，`JSON.stringify(JSON.stringify(levelData))` 本身就是合法的 Python 字符串字面量 |
| 2 | pyodide-bridge.js: 29, 63 | `fetch('../gravity_marbles/...')` 从 `/web/js/` 出发解析成 `/web/gravity_marbles/`（404） | 改用根路径 `/gravity_marbles/` 和 `/web/levels/` |
| 3 | pyodide-bridge.js: 25 | `loadPyodide()` 不传 indexURL 时，v0.27.x+ 版本在 CDN 场景下无法正确解析 WASM 相对路径 | 传 `{indexURL: "https://cdn.jsdelivr.net/pyodide/v0.27.7/full/"}` |
| 4 | index.html CDN | v0.26.2 的 `pyodide.asm.js` 在 jsdelivr 上返回 404 | 升级到 v0.27.7（全套 200） |
