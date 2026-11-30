"""把 AI 生成的视觉素材批量转成透明 PNG，并抹掉右下角「AI生成」水印。

项目运行时保持零依赖，本脚本仅作离线素材工具，通过 uv 临时装 Pillow：

    uv run --with pillow python scripts/transparent_png.py

处理流程：
1. 按固定比例定位右下角水印框，用其左侧同尺寸的镜像区域覆盖（保留纹理，不留空洞）；
2. 以四边像素的中位色估计背景色；
3. 用「与背景色的最大通道差」生成 alpha 软阈值：差越大越不透明，暗淡光晕保留半透明；
4. 3x3 形态学开运算去掉星点噪点，边缘轻微模糊；
5. 对半透明像素做反预乘，把混进去的深色背景色还原成前景色，避免叠到亮背景时出现黑边；
6. 输出 RGBA PNG，同名放在 images/ 下。
"""

from __future__ import annotations

import argparse
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageFilter

# 水印几何（相对图片高度）：实测该生成器在不同尺寸下按高度等比缩放
WATERMARK_WIDTH_RATIO = 0.1575
WATERMARK_HEIGHT_RATIO = 0.0592
WATERMARK_MARGIN_RATIO = 0.0366

# 整幅背景类素材不做抠图，只去水印
OPAQUE_FILES = {"01-field.jpg"}

# alpha 软阈值：差值低于 LOW 视为纯背景，高于 HIGH 视为完全不透明
ALPHA_LOW = 10
ALPHA_HIGH = 52
# 低于该 alpha 的像素直接归零，压掉 JPEG 噪声
ALPHA_FLOOR = 6
# 开运算后仍保留 alpha 的下限，用于判定「像素属于素材本体」
SUPPORT_THRESHOLD = 26
# 反预乘时原色最多放大倍数，避免低 alpha 的暗色区域被放大成灰白色噪声
MAX_GAIN = 2.5


def watermark_box(width: int, height: int) -> tuple[int, int, int, int]:
    """按高度比例推算右下角水印外接框。"""
    box_w = round(height * WATERMARK_WIDTH_RATIO)
    box_h = round(height * WATERMARK_HEIGHT_RATIO)
    margin = round(height * WATERMARK_MARGIN_RATIO)
    return width - margin - box_w, height - margin - box_h, width - margin, height - margin


def estimate_background(img: Image.Image, strip: int = 6) -> tuple[int, int, int]:
    """取四边窄条像素的中位色作为背景色。"""
    w, h = img.size
    samples = []
    for x in range(0, w, 3):
        for y in list(range(0, strip, 2)) + list(range(h - strip, h, 2)):
            samples.append(img.getpixel((x, y)))
    channels = []
    for i in range(3):
        values = sorted(pixel[i] for pixel in samples)
        channels.append(values[len(values) // 2])
    return channels[0], channels[1], channels[2]


def erase_watermark(img: Image.Image, box: tuple[int, int, int, int]) -> Image.Image:
    """用水印框左侧的镜像区域覆盖水印，边缘羽化避免硬接缝。"""
    w, h = img.size
    x0, y0, x1, y1 = box
    pad = max(16, round(h * 0.030))
    x0, y0 = max(0, x0 - pad), max(0, y0 - pad)
    x1, y1 = min(w, x1 + pad), min(h, y1 + pad)
    patch_w, patch_h = x1 - x0, y1 - y0
    gap = max(4, patch_w // 8)

    if x0 - gap - patch_w >= 0:
        source = img.crop((x0 - gap - patch_w, y0, x0 - gap, y1)).transpose(Image.FLIP_LEFT_RIGHT)
        paste_at = (x0, y0)
    else:  # 左侧空间不足时退化为从上方取样
        bottom = max(patch_h, y0 - gap)
        source = img.crop((x0, max(0, bottom - patch_h), x1, bottom))
        paste_at = (x0, y0)

    source = source.resize((patch_w, patch_h), Image.BICUBIC)
    inset = max(4, round(pad * 0.6))
    mask = Image.new("L", (patch_w, patch_h), 0)
    inner = Image.new("L", (max(1, patch_w - 2 * inset), max(1, patch_h - 2 * inset)), 255)
    mask.paste(inner, (inset, inset))
    mask = mask.filter(ImageFilter.GaussianBlur(max(3, pad / 4)))

    patched = img.copy()
    patched.paste(source, paste_at, mask)
    return patched


def unpremultiply(img: Image.Image, bg: tuple[int, int, int], alpha: Image.Image) -> Image.Image:
    """已知 alpha 与背景色，反解出纯前景色：fg = (src - bg*(1-a)) / a。

    只有半透明像素需要换算，全透明/完全不透明像素保持原值，用查表法一次算完。
    """
    src = img.tobytes()
    alpha_bytes = alpha.tobytes()
    tables = []
    for channel in bg:
        table = [0] * 65536
        for a in range(1, 256):
            inv = 255 - a
            base = a << 8
            for s in range(256):
                value = int((s - channel * inv / 255) * 255 / a)
                ceiling = int(s * MAX_GAIN)
                if value > ceiling:
                    value = ceiling
                table[base + s] = 0 if value < 0 else 255 if value > 255 else value
        tables.append(table)

    out = bytearray(src)
    for i, a in enumerate(alpha_bytes):
        if 0 < a < 255:
            j = i * 3
            base = a << 8
            out[j] = tables[0][base + src[j]]
            out[j + 1] = tables[1][base + src[j + 1]]
            out[j + 2] = tables[2][base + src[j + 2]]
    return Image.frombytes("RGB", img.size, bytes(out))


def build_alpha(img: Image.Image, bg: tuple[int, int, int]) -> Image.Image:
    """按背景色差值生成 alpha 通道。"""
    bg_layer = Image.new("RGB", img.size, bg)
    diff = ImageChops.difference(img, bg_layer)
    r, g, b = diff.split()
    diff_max = ImageChops.lighter(ImageChops.lighter(r, g), b)

    span = ALPHA_HIGH - ALPHA_LOW

    def to_alpha(value: int) -> int:
        ratio = (value - ALPHA_LOW) / span
        ratio = 0.0 if ratio < 0 else 1.0 if ratio > 1 else ratio
        alpha = round(255 * ratio ** 0.9)
        return 0 if alpha < ALPHA_FLOOR else alpha

    alpha = diff_max.point([to_alpha(v) for v in range(256)])

    # 开运算去掉背景上的星点噪点，再羽化边缘；细线、箭头等细长元素经腐蚀+膨胀后仍能保留
    support = alpha.point(lambda v: 255 if v > SUPPORT_THRESHOLD else 0)
    support = support.filter(ImageFilter.MinFilter(3)).filter(ImageFilter.MaxFilter(3))
    support = support.filter(ImageFilter.GaussianBlur(0.7))
    return ImageChops.multiply(alpha, support)


def rounded_mask(img: Image.Image, bg: tuple[int, int, int]) -> Image.Image:
    """识别圆角矩形底板，按几何重绘 alpha，避免水印压边导致的破角。"""
    diff = ImageChops.difference(img, Image.new("RGB", img.size, bg))
    r, g, b = diff.split()
    shape = ImageChops.lighter(ImageChops.lighter(r, g), b).point(lambda v: 255 if v > 12 else 0)
    box = shape.getbbox()
    if box is None:
        return Image.new("L", img.size, 255)
    x0, y0, x1, y1 = box
    px = shape.load()

    def first_x(y: int) -> int:
        for x in range(x0, x1):
            if px[x, y] > 128:
                return x
        return x1

    def first_y(x: int) -> int:
        for y in range(y0, y1):
            if px[x, y] > 128:
                return y
        return y1

    radius = round(((first_x(y0) - x0) + (first_y(x0) - y0)) / 2)
    scale = 4
    mask = Image.new("L", ((x1 - x0) * scale, (y1 - y0) * scale), 0)
    ImageDraw.Draw(mask).rounded_rectangle(
        [0, 0, (x1 - x0) * scale - 1, (y1 - y0) * scale - 1], radius=radius * scale, fill=255
    )
    mask = mask.resize((x1 - x0, y1 - y0), Image.LANCZOS)
    full = Image.new("L", img.size, 0)
    full.paste(mask, (x0, y0))
    return full


def inpaint_region(
    img: Image.Image, box: tuple[int, int, int, int], mask: Image.Image, factor: int = 8
) -> Image.Image:
    """用水印框四周最近的有效像素做反距离插值，平滑填补，且不越过底板边界。"""
    w, h = img.size
    sw, sh = max(1, w // factor), max(1, h // factor)
    small = img.resize((sw, sh), Image.BOX)
    small_mask = mask.resize((sw, sh), Image.BOX)
    bx0, by0, bx1, by1 = (round(v / factor) for v in box)
    bx0, by0 = max(0, bx0), max(0, by0)
    bx1, by1 = min(sw, bx1), min(sh, by1)
    px, mp = small.load(), small_mask.load()

    def nearest(x: int, y: int, dx: int, dy: int):
        cx, cy, dist = x + dx, y + dy, 1
        while 0 <= cx < sw and 0 <= cy < sh:
            if mp[cx, cy] > 128 and not (bx0 <= cx < bx1 and by0 <= cy < by1):
                return px[cx, cy], dist
            cx, cy, dist = cx + dx, cy + dy, dist + 1
        return None, 0

    filled = small.copy()
    fp = filled.load()
    for y in range(by0, by1):
        for x in range(bx0, bx1):
            total, weight = [0.0, 0.0, 0.0], 0.0
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                color, dist = nearest(x, y, dx, dy)
                if color is None:
                    continue
                step = 1.0 / dist
                for i in range(3):
                    total[i] += color[i] * step
                weight += step
            if weight:
                fp[x, y] = tuple(int(round(c / weight)) for c in total)

    patch = filled.crop((bx0, by0, bx1, by1))
    patch = patch.resize(((bx1 - bx0) * factor, (by1 - by0) * factor), Image.BICUBIC)
    patch = patch.filter(ImageFilter.GaussianBlur(factor * 0.5))
    out = img.copy()
    out.paste(patch, (bx0 * factor, by0 * factor))
    return out


def convert(
    src: Path,
    dst: Path,
    keyed: bool,
    bg_override: tuple[int, int, int] | None = None,
    tile: bool = False,
) -> tuple[float, tuple[int, int, int, int]]:
    img = Image.open(src).convert("RGB")
    box = watermark_box(*img.size)

    if tile:
        bg = bg_override or estimate_background(img)
        alpha = rounded_mask(img, bg)
        img = inpaint_region(img, box, alpha)
        out = unpremultiply(img, bg, alpha).convert("RGBA")
        out.putalpha(alpha)
        coverage = sum(alpha.histogram()[16:]) / (img.size[0] * img.size[1])
    else:
        img = erase_watermark(img, box)
        if keyed:
            bg = bg_override or estimate_background(img)
            alpha = build_alpha(img, bg)
            out = unpremultiply(img, bg, alpha).convert("RGBA")
            out.putalpha(alpha)
            coverage = sum(alpha.histogram()[16:]) / (img.size[0] * img.size[1])
        else:
            out = img.convert("RGBA")
            coverage = 1.0

    dst.parent.mkdir(parents=True, exist_ok=True)
    out.save(dst, "PNG", optimize=True)
    return coverage, box


def main() -> None:
    parser = argparse.ArgumentParser(description="转透明 PNG 并去水印")
    parser.add_argument("--src-dir", default="images", help="源 JPG 目录")
    parser.add_argument("--out-dir", default="images", help="输出 PNG 目录")
    parser.add_argument("--files", nargs="*", help="只处理指定文件名，默认处理目录下全部 JPG")
    parser.add_argument("--opaque", nargs="*", default=sorted(OPAQUE_FILES), help="保持不透明的文件名")
    parser.add_argument("--bg", help="覆盖背景色估计，格式 R,G,B（背景明显偏白等场景使用）")
    parser.add_argument("--tile", action="store_true", help="圆角矩形底板模式：几何重建 alpha，并内插填补水印")
    args = parser.parse_args()

    src_dir = Path(args.src_dir)
    out_dir = Path(args.out_dir)
    targets = args.files or sorted(p.name for p in src_dir.glob("*.jpg"))
    opaque = set(args.opaque)
    bg_override = tuple(int(v) for v in args.bg.split(",")) if args.bg else None

    for name in targets:
        src = src_dir / name
        if not src.exists():
            print(f"跳过（不存在）：{src}")
            continue
        coverage, box = convert(
            src,
            out_dir / f"{src.stem}.png",
            keyed=name not in opaque,
            bg_override=bg_override,
            tile=args.tile,
        )
        mode = "圆角底板" if args.tile else ("不透明" if name in opaque else "透明")
        print(f"{name} -> {src.stem}.png [{mode}] 水印框={box} 有效像素={coverage:.1%}")


if __name__ == "__main__":
    main()
