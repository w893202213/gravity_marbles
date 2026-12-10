/**
 * Canvas 2D 渲染：10 个视觉元素全部原生绘制。
 *
 * 关键约定：
 *   - 世界坐标系（通过 ctx.setTransform(scale,0,0,scale,offsetX,offsetY) 进入）：
 *     行星半径、goal_radius 等场景数据保持世界单位值。
 *   - 屏幕像素固定：所有线宽/描边/小 marker 的 radius 都使用
 *     screenPixel / scale 换算到世界坐标系，确保不同 scale 下视觉粗细一致。
 *   - 小球用固定屏幕半径（不用世界单位），绘制在屏幕坐标系段内。
 */

import { sampleGrid } from "./gravity-field.js";

// ---------- 常量（屏幕像素） ----------
const MARBLE_PX = 11;               // 小球视觉半径（固定屏幕像素）
const LINE_BASE = 1.8;              // 所有线的基础屏幕宽度（世界坐标系里会除以 scale）
const START_RADIUS_PX = 14;         // 起点 marker 屏幕半径
const GOAL_STROKE_PX = 3;           // goal 外描边屏幕宽度
const GOAL_RING_PX = 1.5;           // goal 内描边屏幕宽度
const GHOST_STROKE_PX = 2;          // ghost 描边屏幕宽度
const GRAVITY_FIELD_MIN_PX = 6;     // 箭头最小像素长度（避免太近行星方向模糊）

// ---------- 主入口 ----------

export function draw(ctx, app) {
  const { scale, offset, canvasW, canvasH, dpr, level, planets, state, trajectory } = app;
  if (!level) return;

  // ====== 段 1：CSS 逻辑像素坐标系 ======
  // setTransform(dpr, 0, 0, dpr, 0, 0) → 1 绘制单位 = 1 CSS 逻辑像素
  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, canvasW, canvasH);
  drawBackground(ctx, canvasW, canvasH);
  ctx.restore();

  // ====== 段 2：世界坐标系 ======
  // 1 世界单位 = scale * dpr 物理像素 = scale CSS 逻辑像素
  ctx.save();
  ctx.setTransform(scale * dpr, 0, 0, scale * dpr, offset.x * dpr, offset.y * dpr);

  drawGravityField(ctx, planets, level, scale);
  drawTrajectory(ctx, trajectory, scale);
  drawStart(ctx, level.start, scale);
  drawGoal(ctx, level.goal, level.goal_radius, scale);
  drawPlanets(ctx, planets, app.massMax, scale);
  drawGhost(ctx, app.ghost, scale, app.massMax);
  drawHints(ctx, app.hints, scale, app.massMax);   // 推荐方案提示（半透明虚线行星，按 mass 色阶）
  drawBoundary(ctx, level, scale);

  ctx.restore();

  // ====== 段 3：CSS 逻辑像素坐标系 ======
  // 小球画在 CSS 像素，和 worldToScreen 一致
  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (state && state.position &&
      isFinite(state.position.x) && isFinite(state.position.y) &&
      isFinite(scale) && isFinite(offset.x) && isFinite(offset.y)) {
    const sx = state.position.x * scale + offset.x;
    const sy = state.position.y * scale + offset.y;
    if (isFinite(sx) && isFinite(sy)) {
      drawMarble(ctx, sx, sy);
    }
  }
  ctx.restore();
}

// ---------- 背景 ----------

function drawBackground(ctx, w, h) {
  // 深蓝渐变
  const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.1, w / 2, h / 2, Math.max(w, h) * 0.7);
  g.addColorStop(0, "#0a1a2e");
  g.addColorStop(1, "#040810");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  // 固定种子散点星（伪随机，可重现）
  ctx.fillStyle = "rgba(200, 230, 255, 0.55)";
  let x = 1, y = 1;
  for (let i = 0; i < 180; i++) {
    x = (x * 1103515245 + 12345) & 0x7fffffff;
    y = (y * 1103515245 + 12345) & 0x7fffffff;
    const px = (x % w);
    const py = (y % h);
    const r = ((x >> 3) % 3) + 0.5;  // 0.5, 1.5, 2.5
    ctx.globalAlpha = 0.3 + ((x >> 5) & 0x7) * 0.08;
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1.0;
}

// ---------- 边界（霓虹描边） ----------

function drawBoundary(ctx, level, scale) {
  const lw = LINE_BASE / scale;  // 世界单位线宽

  ctx.save();
  ctx.shadowColor = "#4ad8ff";
  ctx.shadowBlur = 16 / scale;  // 世界单位 glow 大小
  ctx.strokeStyle = "#4ad8ff";
  ctx.lineWidth = lw;
  ctx.strokeRect(0, 0, level.width, level.height);
  ctx.restore();

  // 内侧第二道更淡的描边，增强霓虹感
  ctx.strokeStyle = "rgba(120, 220, 255, 0.25)";
  ctx.lineWidth = (LINE_BASE * 0.35) / scale;
  ctx.strokeRect(lw, lw, level.width - lw * 2, level.height - lw * 2);
}

// ---------- 引力场网格 ----------

function drawGravityField(ctx, planets, level, scale) {
  if (!planets || planets.length === 0) return;

  const cols = 20, rows = 15;
  const gridW = sampleGrid(planets, level.gravity_constant, level.width, level.height, cols, rows);

  // 找最大模长做归一化（让箭头长度分布在 6–28 px 之间）
  let maxMag = 0;
  for (let i = 0; i < rows; i++)
    for (let j = 0; j < cols; j++) {
      const m = Math.hypot(gridW[i][j].ax, gridW[i][j].ay);
      if (m > maxMag) maxMag = m;
    }
  if (maxMag < 1e-12) return;  // 零场

  const cellW = level.width / cols;
  const cellH = level.height / rows;
  const arrowLenPxMax = 26;
  const arrowLenWMax = arrowLenPxMax / scale;

  ctx.save();
  ctx.strokeStyle = "rgba(160, 220, 255, 0.75)";
  ctx.fillStyle = "rgba(160, 220, 255, 0.75)";
  ctx.lineWidth = (LINE_BASE * 0.5) / scale;  // 比主线更细
  ctx.lineCap = "round";

  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < cols; j++) {
      const { ax, ay } = gridW[i][j];
      const mag = Math.hypot(ax, ay);
      if (mag < 1e-10) continue;

      const cx = (j + 0.5) * cellW;
      const cy = (i + 0.5) * cellH;
      const ux = ax / mag, uy = ay / mag;

      // 箭头长度：6–26 px（屏幕），世界单位 = px / scale
      const t = Math.min(1, mag / maxMag);
      const lenW = (GRAVITY_FIELD_MIN_PX + t * (arrowLenPxMax - GRAVITY_FIELD_MIN_PX)) / scale;

      const ex = cx + ux * lenW;
      const ey = cy + uy * lenW;

      // 只画在游戏场内部且离行星表面 ≥ 1 格的箭头（避免行星周围一团乱）
      let blocked = false;
      for (const p of planets) {
        const d2 = (cx - p.position.x) ** 2 + (cy - p.position.y) ** 2;
        if (d2 < (p.radius + cellW * 0.6) ** 2) { blocked = true; break; }
      }
      if (blocked) continue;

      // 线段
      ctx.beginPath();
      ctx.moveTo(cx - ux * lenW * 0.35, cy - uy * lenW * 0.35);
      ctx.lineTo(ex, ey);
      ctx.stroke();

      // 箭头头部（小三角，世界单位）
      const headW = Math.max(3 / scale, lenW * 0.3);
      const hx = -uy, hy = ux;  // 旋转 90°
      ctx.beginPath();
      ctx.moveTo(ex, ey);
      ctx.lineTo(ex - ux * headW + hx * headW * 0.5,
                 ey - uy * headW + hy * headW * 0.5);
      ctx.lineTo(ex - ux * headW - hx * headW * 0.5,
                 ey - uy * headW - hy * headW * 0.5);
      ctx.closePath();
      ctx.fill();
    }
  }
  ctx.restore();
}

// ---------- 轨迹 ----------

function drawTrajectory(ctx, trajectory, scale) {
  if (!trajectory || trajectory.length < 2) return;

  const lw = LINE_BASE / scale;
  ctx.save();
  ctx.shadowColor = "#8afffb";
  ctx.shadowBlur = 8 / scale;
  ctx.strokeStyle = "rgba(138, 255, 251, 0.85)";
  ctx.lineWidth = lw;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  // Catmull-Rom 样条 → 二次贝塞尔（性能好，点少也平滑）
  // 每 4 个相邻点 p0,p1,p2,p3 生成两段平滑曲线覆盖 p1→p2
  ctx.beginPath();
  ctx.moveTo(trajectory[0].x, trajectory[0].y);

  if (trajectory.length === 2) {
    // 只有 2 个点，直接连
    ctx.lineTo(trajectory[1].x, trajectory[1].y);
  } else {
    for (let i = 0; i < trajectory.length - 1; i++) {
      const p0 = trajectory[i - 1] || trajectory[i];
      const p1 = trajectory[i];
      const p2 = trajectory[i + 1];
      const p3 = trajectory[i + 2] || trajectory[i + 1];

      // Catmull-Rom 控制点 → 切线中点 (即二次贝塞尔控制点)
      const cp1x = (p0.x + p2.x) / 2;
      const cp1y = (p0.y + p2.y) / 2;
      const cp2x = (p1.x + p3.x) / 2;
      const cp2y = (p1.y + p3.y) / 2;

      // 分段用 quadraticCurveTo：p1→p2 用 cp2 做控制点
      // 但更平滑的做法是 p1 终点用 cp1，p2 起点用 cp2
      // 实际上直接用 cp1 连到 p2 就能产生 C1 连续的平滑曲线
      ctx.quadraticCurveTo(cp1x, cp1y, p2.x, p2.y);
    }
  }
  ctx.stroke();
  ctx.restore();
}

// ---------- 起点 marker ----------

function drawStart(ctx, pos, scale) {
  const r = START_RADIUS_PX / scale;
  const lw = (LINE_BASE * 0.7) / scale;
  ctx.save();
  ctx.strokeStyle = "rgba(200, 220, 240, 0.6)";
  ctx.fillStyle = "rgba(200, 220, 240, 0.15)";
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.arc(pos.x, pos.y, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fill();
  ctx.restore();
}

// ---------- 终点（霓虹圆 + 十字辐射光） ----------

function drawGoal(ctx, center, radius, scale) {
  const strokeLw = GOAL_STROKE_PX / scale;
  const ringLw = GOAL_RING_PX / scale;

  ctx.save();
  ctx.shadowColor = "#5dff7a";
  ctx.shadowBlur = 24 / scale;
  ctx.strokeStyle = "#5dff7a";
  ctx.lineWidth = strokeLw;
  ctx.beginPath();
  ctx.arc(center.x, center.y, radius, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // 内侧半透明填充
  ctx.save();
  ctx.fillStyle = "rgba(93, 255, 122, 0.12)";
  ctx.beginPath();
  ctx.arc(center.x, center.y, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // 内侧同心圆（小一圈，暗一些）
  ctx.strokeStyle = "rgba(93, 255, 122, 0.45)";
  ctx.lineWidth = ringLw;
  ctx.beginPath();
  ctx.arc(center.x, center.y, radius * 0.55, 0, Math.PI * 2);
  ctx.stroke();

  // 十字辐射光（4 条短线，世界单位长度 = 80px/scale）
  const rayLen = 80 / scale;
  ctx.strokeStyle = "rgba(93, 255, 122, 0.25)";
  ctx.lineWidth = ringLw * 0.7;
  ctx.beginPath();
  ctx.moveTo(center.x - radius - 6 / scale, center.y);
  ctx.lineTo(center.x - radius - rayLen, center.y);
  ctx.moveTo(center.x + radius + 6 / scale, center.y);
  ctx.lineTo(center.x + radius + rayLen, center.y);
  ctx.moveTo(center.x, center.y - radius - 6 / scale);
  ctx.lineTo(center.x, center.y - radius - rayLen);
  ctx.moveTo(center.x, center.y + radius + 6 / scale);
  ctx.lineTo(center.x, center.y + radius + rayLen);
  ctx.stroke();
}

// ---------- 行星 ----------

function drawPlanets(ctx, planets, massMax, scale) {
  for (const p of planets) {
    const color = massToColor(p.mass, massMax);
    const r = p.radius;  // 世界单位，来自关卡数据
    const strokeLw = (LINE_BASE * 0.8) / scale;

    ctx.save();
    // 发光强度直接与 radius 挂钩：radius 越大发光越弥散
    // 玩家三档 r=7/10/13 → blur=10/14/18（视觉差异显著）
    ctx.shadowColor = color.glow;
    ctx.shadowBlur = r * 1.3;
    ctx.fillStyle = color.fill;
    ctx.beginPath();
    ctx.arc(p.position.x, p.position.y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = color.stroke;
    ctx.lineWidth = strokeLw;
    ctx.stroke();
    ctx.restore();

    // 内侧高光层（径向渐变叠加，增强质感）
    const grd = ctx.createRadialGradient(
      p.position.x - r * 0.25, p.position.y - r * 0.25, r * 0.1,
      p.position.x, p.position.y, r,
    );
    grd.addColorStop(0, "rgba(255,255,255,0.35)");
    grd.addColorStop(0.5, "rgba(255,255,255,0.05)");
    grd.addColorStop(1, "rgba(0,0,0,0.35)");
    ctx.fillStyle = grd;
    ctx.beginPath();
    ctx.arc(p.position.x, p.position.y, r, 0, Math.PI * 2);
    ctx.fill();
  }
}

function massToColor(mass, massMax) {
  const t = Math.min(1, Math.max(0, mass / Math.max(massMax, 1)));
  // t=0 → 冷色（紫红 H=290 L=30），t=1 → 暖色（橙红 H=10 L=70）
  const h = 290 - t * 280;    // 290 → 10
  const l = 28 + t * 42;      // 28% → 70%
  const hsl = `hsl(${h.toFixed(0)}, 85%, ${l.toFixed(0)}%)`;
  const hslStroke = `hsl(${h.toFixed(0)}, 75%, ${(l + 15).toFixed(0)}%)`;
  const hslGlow = `hsl(${h.toFixed(0)}, 90%, ${(l + 20).toFixed(0)}%)`;
  return { fill: hsl, stroke: hslStroke, glow: hslGlow };
}

// ---------- Ghost 预览（半透明虚线圆，按 mass 色阶 + radius 发光） ----------

function drawGhost(ctx, ghost, scale, massMax) {
  if (!ghost) return;
  const r = ghost.radius;
  const lw = GHOST_STROKE_PX / scale;
  const isBad = ghost.overlapping;
  ctx.save();
  ctx.setLineDash([8 / scale, 6 / scale]);

  if (isBad) {
    ctx.strokeStyle = "rgba(255, 80, 80, 0.95)";     // 重叠 → 红色警示
    ctx.fillStyle = "rgba(255, 80, 80, 0.20)";
  } else if (ghost.mass != null) {
    // 正常 → 按 mass 映射色阶（和真实行星冷/暖渐变一致）
    // massMax 默认 90 或当前最大 mass，保证 massToColor 映射有区分度
    const effMax = Math.max(massMax || 90, 90);
    const color = massToColor(ghost.mass, effMax);
    ctx.strokeStyle = color.stroke;
    ctx.fillStyle = color.fill.replace("hsl", "hsla").replace(/\)$/, ", 0.15)");
    ctx.shadowColor = color.glow;
    ctx.shadowBlur = r * 0.8;
  } else {
    ctx.strokeStyle = "rgba(255, 255, 200, 0.8)";
    ctx.fillStyle = "rgba(255, 255, 200, 0.15)";
  }
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.arc(ghost.position.x, ghost.position.y, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fill();

  // 重叠时加一个"禁止"小叉
  if (isBad) {
    ctx.setLineDash([]);
    const xSize = r * 0.4;
    ctx.lineWidth = Math.max(1.5, lw);
    ctx.strokeStyle = "rgba(255, 80, 80, 0.9)";
    ctx.beginPath();
    ctx.moveTo(ghost.position.x - xSize, ghost.position.y - xSize);
    ctx.lineTo(ghost.position.x + xSize, ghost.position.y + xSize);
    ctx.moveTo(ghost.position.x + xSize, ghost.position.y - xSize);
    ctx.lineTo(ghost.position.x - xSize, ghost.position.y + xSize);
    ctx.stroke();
  }
  ctx.restore();
}

// 推荐方案提示行星（半透明虚线圆，带数字标记）
function drawHints(ctx, hints, scale, massMax) {
  if (!hints || hints.length === 0) return;

  for (let i = 0; i < hints.length; i++) {
    const h = hints[i];
    ctx.save();

    // 按 mass 映射色阶（和真实行星冷/暖渐变一致）
    const effMax = Math.max(massMax || 90, 90);
    const color = h.mass != null ? massToColor(h.mass, effMax) : {
      stroke: "rgba(0, 255, 170, 0.85)",
      fill: "rgba(0, 255, 170, 0.18)",
      glow: "rgba(0, 255, 170, 0.95)",
    };

    // 发光与 radius 挂钩（和真实行星一致）
    ctx.shadowColor = color.glow;
    ctx.shadowBlur = h.radius * 0.8;

    // 1. 行星虚线圆
    ctx.setLineDash([10 / scale, 5 / scale]);
    ctx.lineDashOffset = 0;
    ctx.strokeStyle = color.stroke;
    // fill: hsl → hsla 加透明度
    let fillColor = color.fill;
    if (fillColor.startsWith("hsl")) {
      fillColor = fillColor.replace("hsl", "hsla").replace(/\)$/, ", 0.18)");
    }
    ctx.fillStyle = fillColor;
    ctx.lineWidth = 2 / scale;
    ctx.beginPath();
    ctx.arc(h.position.x, h.position.y, h.radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fill();

    // 2. 编号标记（数字圆圈，醒目）
    ctx.setLineDash([]);
    const fontPx = Math.max(11, Math.min(16, h.radius * scale * 0.7));
    ctx.fillStyle = color.glow;
    ctx.font = `${fontPx}px -apple-system, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(String(i + 1), h.position.x, h.position.y);

    ctx.restore();
  }
}

// ---------- 小球（屏幕像素坐标系） ----------

function drawMarble(ctx, sx, sy) {
  ctx.save();
  ctx.shadowColor = "#8afffb";
  ctx.shadowBlur = 22;

  // 径向渐变：中心白 → 青蓝 → 深蓝
  const grd = ctx.createRadialGradient(sx - MARBLE_PX * 0.35, sy - MARBLE_PX * 0.35, 1, sx, sy, MARBLE_PX);
  grd.addColorStop(0.0, "#ffffff");
  grd.addColorStop(0.35, "#8afffb");
  grd.addColorStop(1.0, "#1a4e6e");

  ctx.fillStyle = grd;
  ctx.beginPath();
  ctx.arc(sx, sy, MARBLE_PX, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // 表面高光点
  ctx.fillStyle = "rgba(255,255,255,0.85)";
  ctx.beginPath();
  ctx.arc(sx - MARBLE_PX * 0.4, sy - MARBLE_PX * 0.4, MARBLE_PX * 0.22, 0, Math.PI * 2);
  ctx.fill();
}
