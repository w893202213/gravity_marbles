/**
 * 引力场采样 —— 与 Python gravity_marbles.physics.compute_acceleration 公式一致
 * 反平方引力叠加，不带阻尼（阻尼是速度衰减，不是空间力场）。
 */

const SOFTENING = 1.0; // 防止除零的软化半径（世界单位）

/**
 * 计算场上 cols × rows 个采样点的叠加加速度矢量。
 *
 * @param {Array<{position:{x:number,y:number}, mass:number, radius:number}>} planets
 * @param {number} G          —— 引力常数
 * @param {number} width      —— 场宽度（世界单位）
 * @param {number} height     —— 场高度（世界单位）
 * @param {number} [cols=20]
 * @param {number} [rows=15]
 * @returns {Array<Array<{ax:number, ay:number}>>}  rows 行 × cols 列
 */
export function sampleGrid(planets, G, width, height, cols = 20, rows = 15) {
  const grid = [];
  const cellW = width / (cols - 1 || 1);
  const cellH = height / (rows - 1 || 1);

  for (let r = 0; r < rows; r++) {
    const row = [];
    const y = r * cellH;
    for (let c = 0; c < cols; c++) {
      const x = c * cellW;
      let ax = 0;
      let ay = 0;
      for (const p of planets) {
        const dx = p.position.x - x;
        const dy = p.position.y - y;
        const distSq = dx * dx + dy * dy + SOFTENING * SOFTENING;
        const invDist = 1 / Math.sqrt(distSq);
        const invDistCubed = invDist * invDist * invDist;
        const f = G * p.mass * invDistCubed;
        ax += f * dx;
        ay += f * dy;
      }
      row.push({ ax, ay });
    }
    grid.push(row);
  }
  return grid;
}
