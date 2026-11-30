/**
 * Canvas 2D 渲染 —— 10 个视觉元素全部原生绘制。
 * 绘制顺序（按坐标系分两段）：
 *   [屏幕坐标系] 清屏 → 背景星空 → 边界 → 小球 → 恢复
 *   [世界坐标系] 引力场 → 起点/终点 → 行星 → ghost → 轨迹
 */
import { sampleGrid } from "./gravity-field.js";

// ---------- 常量 ----------

const COLORS = {
  fieldBgTop: "#040812",
  fieldBgMid: "#070c1a",
  fieldBgBot: "#040610",
  fieldBorder: "#00e6ff",
  marbleInner: "#ffffff",
  marbleMid: "#8afffb",
  marbleOuter: "#00d4e0",
  marbleGlow: "rgba(0, 230, 255, 0.6)",
  trail: "rgba(138, 255, 251, 0.75)",
  startFill: "#6a7588",
  startStroke: "#6a7588",
  goal: "#00f5a0",
  star: "rgba(255, 255, 255, 0.7)",
  ghostDash: "#ff8844",
  ghostFill: "rgba(255, 136, 68, 0.18)",
  arrow: "rgba(160, 220, 255, 0.65)",
  arrowHead: "rgba(180, 240, 255, 0.85)",
};

const MARBLE_PX = 10;        // 小球固定屏幕半径
const STAR_SEED = 20261130;  // 固定种子，保证星空可重现

// ---------- 工具 ----------

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 行星 mass → HSL。
 * 低 mass：色相 280（紫），亮度 30%
 * 高 mass：色相 0 → 50（红/黄），亮度 70%
 */
function massToColor(mass, massMax) {
  if (massMax <= 0) massMax = 1;
  const t = Math.min(1, Math.max(0, mass / massMax));
  let h;
  if (t < 0.5) h = 280 - 560 * t;
  else         h = 0 + 100 * (t - 0.5);
  const l = 30 + 40 * t;
  return { h, s: 85, l };
}

function hsl(h, s, l) { return `hsl(${h.toFixed(1)}, ${s}%, ${l}%)`; }

// ---------- 入口 ----------

/**
 * 单帧绘制。
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} app  —— 含 level, scale, offset, planets, trajectory, ghost, state, massMax
 */
export function draw(ctx, app) {
  const canvas = ctx.canvas;
  const { level, scale, offset } = app;
  if (!level) return;

  // ---------- 段 1：屏幕坐标系 ----------
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  drawBackground(ctx, canvas);
  drawBorder(ctx, level, scale, offset);

  if (app.state) drawMarble(ctx, app.state.position, scale, offset);

  ctx.restore();

  // ---------- 段 2：世界坐标系 ----------
  ctx.save();
  ctx.translate(offset.x, offset.y);
  ctx.scale(scale, scale);

  drawGravityField(ctx, app);
  drawStart(ctx, level.start);
  drawGoal(ctx, level.goal, level.goal_radius);
  drawPlanets(ctx, app.planets || [], app.massMax || 1);
  if (app.ghost) drawGhost(ctx, app.ghost);
  drawTrajectory(ctx, app.trajectory || []);

  ctx.restore();
}

// ---------- 屏幕坐标系绘制 ----------

function drawBackground(ctx, canvas) {
  const g = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
  g.addColorStop(0, COLORS.fieldBgTop);
  g.addColorStop(0.5, COLORS.fieldBgMid);
  g.addColorStop(1, COLORS.fieldBgBot);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const rand = mulberry32(STAR_SEED);
  const w = canvas.width, h = canvas.height;
  const numStars = Math.floor((w * h) / 3500);
  ctx.fillStyle = COLORS.star;
  for (let i = 0; i < numStars; i++) {
    ctx.globalAlpha = 0.3 + rand() * 0.6;
    ctx.beginPath();
    ctx.arc(rand() * w, rand() * h, rand() * 1.2 + 0.3, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawBorder(ctx, level, scale, offset) {
  const w = level.width * scale;
  const h = level.height * scale;
  ctx.save();
  ctx.strokeStyle = COLORS.fieldBorder;
  ctx.shadowColor = COLORS.fieldBorder;
  ctx.shadowBlur = 16;
  ctx.lineWidth = 2.5;
  ctx.strokeRect(offset.x, offset.y, w, h);
  ctx.restore();
}

function drawMarble(ctx, pos, scale, offset) {
  const sx = pos.x * scale + offset.x;
  const sy = pos.y * scale + offset.y;
  ctx.save();
  ctx.shadowColor = COLORS.marbleGlow;
  ctx.shadowBlur = 20;
  const grd = ctx.createRadialGradient(
    sx - MARBLE_PX * 0.35, sy - MARBLE_PX * 0.35, MARBLE_PX * 0.1,
    sx, sy, MARBLE_PX,
  );
  grd.addColorStop(0, COLORS.marbleInner);
  grd.addColorStop(0.4, COLORS.marbleMid);
  grd.addColorStop(1, COLORS.marbleOuter);
  ctx.fillStyle = grd;
  ctx.beginPath();
  ctx.arc(sx, sy, MARBLE_PX, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

// ---------- 世界坐标系绘制 ----------

function drawGravityField(ctx, app) {
  const planets = app.planets || [];
  if (planets.length === 0) return;

  const grid = sampleGrid(
    planets,
    app.level.gravity_constant,
    app.level.width,
    app.level.height,
    20, 15,
  );
  const rows = grid.length;
  const cols = grid[0].length;
  const cellW = app.level.width / (cols - 1 || 1);
  const cellH = app.level.height / (rows - 1 || 1);

  let maxMag = 0;
  for (const row of grid) {
    for (const c of row) {
      const m2 = c.ax * c.ax + c.ay * c.ay;
      if (m2 > maxMag) maxMag = m2;
    }
  }
  maxMag = Math.sqrt(maxMag);
  if (maxMag < 1e-12) return;

  const MAX_LEN = Math.min(cellW, cellH) * 0.45;

  ctx.save();
  ctx.strokeStyle = COLORS.arrow;
  ctx.lineWidth = 0.08;
  ctx.fillStyle = COLORS.arrowHead;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const gx = c * cellW;
      const gy = r * cellH;
      const { ax, ay } = grid[r][c];
      const mag = Math.sqrt(ax * ax + ay * ay);
      if (mag < 1e-12) continue;

      // 跳过落在行星内部的采样点
      let inside = false;
      for (const p of planets) {
        const dx = gx - p.position.x;
        const dy = gy - p.position.y;
        if (dx * dx + dy * dy < p.radius * p.radius) { inside = true; break; }
      }
      if (inside) continue;

      const ux = ax / mag;
      const uy = ay / mag;
      const len = MAX_LEN * (mag / maxMag);
      const ex = gx + ux * len;
      const ey = gy + uy * len;

      ctx.beginPath();
      ctx.moveTo(gx, gy);
      ctx.lineTo(ex, ey);
      ctx.stroke();

      const headLen = Math.max(len * 0.22, cellW * 0.08);
      const ang = Math.atan2(uy, ux);
      ctx.beginPath();
      ctx.moveTo(ex, ey);
      ctx.lineTo(ex - headLen * Math.cos(ang - 0.4), ey - headLen * Math.sin(ang - 0.4));
      ctx.lineTo(ex - headLen * Math.cos(ang + 0.4), ey - headLen * Math.sin(ang + 0.4));
      ctx.closePath();
      ctx.fill();
    }
  }
  ctx.restore();
}

function drawStart(ctx, p) {
  ctx.save();
  ctx.strokeStyle = COLORS.startStroke;
  ctx.lineWidth = 0.4;
  ctx.beginPath();
  ctx.arc(p.x, p.y, 1.2, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = COLORS.startFill;
  ctx.globalAlpha = 0.6;
  ctx.beginPath();
  ctx.arc(p.x, p.y, 0.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawGoal(ctx, goal, radius) {
  ctx.save();
  // 外发光
  const g = ctx.createRadialGradient(
    goal.x, goal.y, radius * 0.2,
    goal.x, goal.y, radius * 1.6,
  );
  g.addColorStop(0, "rgba(0, 245, 160, 0.35)");
  g.addColorStop(1, "rgba(0, 245, 160, 0)");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(goal.x, goal.y, radius * 1.6, 0, Math.PI * 2);
  ctx.fill();

  // 主体圆
  ctx.strokeStyle = COLORS.goal;
  ctx.shadowColor = COLORS.goal;
  ctx.shadowBlur = 12;
  ctx.lineWidth = 0.6;
  ctx.beginPath();
  ctx.arc(goal.x, goal.y, radius, 0, Math.PI * 2);
  ctx.stroke();

  // 十字辐射光
  ctx.lineWidth = 0.25;
  for (let i = 0; i < 8; i++) {
    const ang = (Math.PI / 4) * i;
    const inner = radius * 1.1;
    const outer = radius * 1.5;
    ctx.beginPath();
    ctx.moveTo(goal.x + Math.cos(ang) * inner, goal.y + Math.sin(ang) * inner);
    ctx.lineTo(goal.x + Math.cos(ang) * outer, goal.y + Math.sin(ang) * outer);
    ctx.stroke();
  }
  ctx.restore();
}

function drawPlanets(ctx, planets, massMax) {
  for (const p of planets) {
    const { x, y } = p.position;
    const { h, s, l } = massToColor(p.mass, massMax);
    ctx.save();

    ctx.shadowColor = hsl(h, s, l);
    ctx.shadowBlur = Math.max(6, p.radius * 0.8);

    const grd = ctx.createRadialGradient(
      x - p.radius * 0.3, y - p.radius * 0.3, p.radius * 0.1,
      x, y, p.radius,
    );
    grd.addColorStop(0, hsl(h, s, Math.min(90, l + 30)));
    grd.addColorStop(0.6, hsl(h, s, l));
    grd.addColorStop(1, hsl(h, s, Math.max(15, l - 25)));

    ctx.fillStyle = grd;
    ctx.beginPath();
    ctx.arc(x, y, p.radius, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = hsl(h, s, Math.max(10, l - 35));
    ctx.lineWidth = p.radius * 0.08;
    ctx.stroke();
    ctx.restore();
  }
}

function drawGhost(ctx, ghost) {
  const { position, radius } = ghost;
  ctx.save();
  ctx.strokeStyle = COLORS.ghostDash;
  ctx.setLineDash([6, 4]);
  ctx.lineWidth = 0.5;
  ctx.beginPath();
  ctx.arc(position.x, position.y, radius, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = COLORS.ghostFill;
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.arc(position.x, position.y, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawTrajectory(ctx, trajectory) {
  if (trajectory.length < 2) return;
  ctx.save();
  ctx.strokeStyle = COLORS.trail;
  ctx.lineWidth = 0.35;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(trajectory[0].x, trajectory[0].y);
  for (let i = 1; i < trajectory.length; i++) {
    ctx.lineTo(trajectory[i].x, trajectory[i].y);
  }
  ctx.stroke();
  ctx.restore();
}
