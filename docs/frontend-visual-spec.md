# 引力弹珠（Gravity Marbles）前端视觉元素需求

> 本文档定义前端需要绘制的所有视觉元素及其要求。技术选型：**Canvas 2D**。
> 数据全部来自后端引擎（`gravity_marbles` 包），前端不重复实现物理，仅做渲染与交互。

## 坐标映射

- 后端世界坐标：原点在**左上角**，x 向右、y 向下；合法范围 `x ∈ [0, width]`、`y ∈ [0, height]`。
- Canvas 屏幕坐标同样是左上原点、y 向下，因此**直接等比缩放 + 平移**即可，无需翻转。
- 缩放：`scale = min((canvasW - 2·padding) / width, (canvasH - 2·padding) / height)`，取较小者保证整场可见，并居中显示。
- 所有「世界单位 → 屏幕像素」的换算统一通过这一个 `scale`，避免不同元素比例不一致。

## 视觉元素清单

| # | 元素 | 数据来源 | 核心要求 |
|---|------|---------|---------|
| 1 | 游戏场 Field | `Level.width/height` | 边界清晰（出界判负） |
| 2 | 小球 Marble | `SimState.position` | 醒目、平滑运动 |
| 3 | 行星 Planet | `Planet.position/radius/mass` | 尺寸=半径、颜色=质量、可拖拽 |
| 4 | 起点 Start | `Level.start` | 标记起始位置 |
| 5 | 终点 Goal | `Level.goal/goal_radius` | 醒目表示目标 |
| 6 | 轨迹 Trail | `Engine.trajectory()` | 复盘路径 |
| 7 | 引力场 Gravity Field | 由行星 + `gravity_constant` 计算 | 展示叠加引力（默认显示） |
| 8 | 状态提示 Status | `SimStatus` | 胜/负/超时/进行中/暂停 |
| 9 | 放置预览 Ghost | 拖拽中的待放置行星 | 半透明预览 |
| 10 | 控制条 Controls | 前端交互 | 运行/暂停/重置 |

---

## 1. 游戏场 Field

- **绘制**：矩形，尺寸 = `Level.width × height`，按 `scale` 映射到画布，居中。
- **背景**：深色（如近黑/深蓝），与小球和行星形成高对比。
- **边界**：用亮色描边或外发光强调，因为小球越过边界即失败（`LOSE_OUT_OF_BOUNDS`），边界必须一眼可辨。

## 2. 小球 Marble

- **绘制**：圆形；后端是质点，视觉半径用**固定常量**（建议 `10px`，与 `scale` 无关，保证任意缩放下都可见）。
- **颜色**：亮色（如亮青/白），与深色背景、行星颜色形成强对比；可加高光提升质感。
- **运动**：按后端 `step()` 推进逐帧渲染，保证平滑；状态为 `RUNNING` 时持续更新位置。

## 3. 行星 Planet

- **绘制**：圆形，视觉半径 = `planet.radius × scale`（与碰撞判定一致，玩家能看到真实碰撞范围）。
- **质量编码（尺寸 + 颜色）**：
  - 尺寸 → 碰撞半径（`radius`）。
  - 颜色 → 质量（`mass`）：质量越大颜色越亮/越深（如从暗红到亮黄，或色相偏移），让「引力强弱」一目了然。
- **交互**：可拖拽/放置（在暂停布置状态下）；拖拽时显示 ghost 预览。

## 4. 起点 Start

- **绘制**：一个小圆点/图标，位于 `Level.start`。
- **要求**：用中性淡色（如半透明白/灰），明确「小球从这里出发」，不可交互。

## 5. 终点 Goal

- **绘制**：以 `Level.goal` 为圆心、`goal_radius × scale` 为半径的圆形区域。
- **要求**：醒目（如绿色环 + 内部高亮/脉动动画），明确「目标」；小球进入该区域即胜利（`WIN`）。

## 6. 轨迹 Trail

- **绘制**：把 `Engine.trajectory()` 返回的点按顺序连成折线。
- **要求**：细线、颜色与小球一致但更淡（或渐隐），默认显示，便于玩家复盘并调整行星位置。

## 7. 引力场 Gravity Field

- **绘制**：在场上按网格采样点，绘制每个点的叠加引力**方向与强度**（箭头：方向 = 引力方向，长度 = 强度），或绘制成色块热力图。
- **计算**：镜像后端的 `compute_acceleration` 公式（反平方叠加），前端只算采样点的加速度方向/模长，用于显示，不参与真实物理。
- **要求**：默认显示；需能直观看出「多行星叠加」的效果（本游戏的核心难点）。

## 8. 状态提示 Status

- **绘制**：覆盖层或顶部横幅，映射 `SimStatus`：
  - `RUNNING` → 「运行中」（可弱化）
  - `WIN` → 「胜利」
  - `LOSE_OUT_OF_BOUNDS` → 「失败：出界」
  - `LOSE_COLLISION` → 「失败：撞上行星」
  - `LOSE_TIMEOUT` → 「失败：超时」
- **要求**：终态（胜/负）时明显提示，并可一键重置。

## 9. 放置预览 Ghost

- **绘制**：拖拽行星时，在鼠标位置绘制半透明行星（尺寸/颜色与实际一致，透明度降低）。
- **要求**：可选展示该行星加入后的引力场变化预览，帮助玩家判断落点。

## 10. 控制条 Controls

- **元素**：`运行` / `暂停` / `重置` 按钮，以及当前状态文字。
- **要求**：暂停（布置）状态下才允许放置/拖拽行星；运行中禁用行星编辑，只允许暂停/重置。

---

## 渲染与交互状态机

```
布置态（Paused）
  ├─ 可放置 / 拖拽 / 移除行星
  ├─ 可点击「运行」进入运行态
  └─ 可「重置」恢复初始关卡

运行态（Running）
  ├─ 每帧调用 engine.step() 推进
  ├─ 渲染小球、轨迹、行星、引力场
  ├─ 行星编辑禁用
  └─ 命中终态（胜/负）或手动「暂停」→ 回到布置态
```

## 不涉及

- 不做关卡编辑器 UI、不做音效、不做移动端手势适配（本期仅桌面浏览器）。
- 前端不重写物理逻辑，只做渲染与交互编排。

---

## 附录：AI 绘制 Prompt（10 个视觉元素）

> 使用说明：
> - 以下 10 段 prompt 面向 AI 图像生成工具（Midjourney / Stable Diffusion / 即梦 / 通义万相等）。
> - 每段 prompt 均内嵌相同的**公共风格前缀**，保证 10 个元素风格统一；建议生成后再统一调色、导出透明 PNG 供 Canvas 2D 的 `drawImage` 使用。
> - 元素 8（状态提示）与 10（控制条）中的文字/按钮文字，AI 生成容易出错，建议只生成「底板/按钮底图」素材，实际文字仍由 Canvas 文本或 DOM 叠加渲染。
> - 建议附加的通用负向 prompt（negative prompt）：`text, watermark, logo, photo, 3d render, blurry, busy background`。

### 公共风格前缀（每段已内嵌，无需额外添加）

```
flat vector 2D game art, dark deep-space background (near-black navy #0a0e1a), neon cyan glow accents, crisp edges, high contrast, centered composition, isolated on solid dark background, no text, no watermark
```

### 1. 游戏场 Field

```
A dark rectangular game arena playfield on a near-black deep navy background, subtle faint starfield texture inside, the rectangle edges outlined with a sharp bright cyan-white neon glow border, the glowing border strongly emphasizes the out-of-bounds edge, flat vector 2D game art, dark deep-space background (near-black navy #0a0e1a), neon cyan glow accents, crisp edges, high contrast, centered composition, isolated on solid dark background, no text, no watermark
```

### 2. 小球 Marble

```
A small bright glowing sphere marble, luminous cyan-white ball with one sharp white specular highlight on the upper-left, soft inner glow and subtle outer halo, isolated on solid dark background, flat vector 2D game art, dark deep-space background (near-black navy #0a0e1a), neon cyan glow accents, crisp edges, high contrast, centered composition, no text, no watermark
```

### 3. 行星 Planet

```
A round planet sphere with a warm radial gradient that encodes mass, ranging from deep dark red (low mass) to bright yellow-white (high mass), soft neon glow rim, smooth surface, isolated on solid dark background, flat vector 2D game art, dark deep-space background (near-black navy #0a0e1a), neon glow accents, crisp edges, high contrast, centered composition, no text, no watermark
```

### 4. 起点 Start

```
A small neutral start marker dot, tiny translucent white-gray circle with a soft thin ring around it, subtle and unobtrusive, isolated on solid dark background, flat vector 2D game art, dark deep-space background (near-black navy #0a0e1a), neon cyan glow accents, crisp edges, high contrast, centered composition, no text, no watermark
```

### 5. 终点 Goal

```
A glowing green goal target ring, bright emerald circular ring with soft pulsing inner glow and faint radial light rays, clearly reads as a destination goal zone, isolated on solid dark background, flat vector 2D game art, dark deep-space background (near-black navy #0a0e1a), neon glow accents, crisp edges, high contrast, centered composition, no text, no watermark
```

### 6. 轨迹 Trail

```
A thin faint cyan trajectory line, a smooth curved polyline that gradually fades out toward its tail, subtle neon glow, isolated on solid dark background, flat vector 2D game art, dark deep-space background (near-black navy #0a0e1a), neon cyan glow accents, crisp edges, high contrast, centered composition, no text, no watermark
```

### 7. 引力场 Gravity Field

```
A 2D gravity field visualization on a dark background, a grid of small arrows whose direction points toward attractor planets and whose length represents field strength, cyan-to-magenta heatmap overlay, multiple overlapping gravity wells, flat vector 2D game art, dark deep-space background (near-black navy #0a0e1a), neon glow accents, crisp edges, high contrast, centered composition, no text, no watermark
```

### 8. 状态提示 Status

```
A minimal game status banner panel, translucent dark rounded rectangle with a soft neon edge glow, empty center area reserved for a status label, green glow variant for win and red glow variant for lose, isolated on solid dark background, flat vector 2D game art, dark deep-space background (near-black navy #0a0e1a), neon glow accents, crisp edges, high contrast, centered composition, no text, no watermark
```

### 9. 放置预览 Ghost

```
A semi-transparent ghost preview of a planet, warm glowing sphere at about 40% opacity with a dashed thin outline ring around it, ghostly see-through preview of a planet being placed, isolated on solid dark background, flat vector 2D game art, dark deep-space background (near-black navy #0a0e1a), neon glow accents, crisp edges, high contrast, centered composition, no text, no watermark
```

### 10. 控制条 Controls

```
A minimal game control bar with three neon-outlined buttons on a translucent dark panel: a play button (triangle icon), a pause button (two vertical bars icon), and a reset button (circular arrow icon), flat vector 2D game art, dark deep-space background (near-black navy #0a0e1a), neon cyan glow accents, crisp edges, high contrast, centered composition, no text, no watermark
```
