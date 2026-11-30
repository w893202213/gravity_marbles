"""生成内联 JS：把 Python 源码和关卡 JSON 写成 _inline-data.js"""
import json, os

ROOT = "/home/wanglizhou/gravity_marbles"
PYDIR = os.path.join(ROOT, "gravity_marbles")
LEVELS_DIR = os.path.join(ROOT, "web", "levels")
OUT = os.path.join(ROOT, "web", "js", "_inline-data.js")

# 把 Python 源码安全地放进 JS 模板字符串：
#   \  → \\  (模板字符串里反斜杠需要转义)
#   `  → \`  (模板字符串里反引号需要转义)
#   ${ → \${ (防止模板插值)
def py_to_tpl(s: str) -> str:
    s = s.replace("\\", "\\\\")
    s = s.replace("`", "\\`")
    s = s.replace("${", "\\${")
    return s

# 1. Python 源码
PY_MODULE_FILES = ["__init__.py", "vec2.py", "model.py",
                   "physics.py", "level.py", "engine.py"]

py_parts = []
for fname in PY_MODULE_FILES:
    with open(os.path.join(PYDIR, fname), encoding="utf-8") as f:
        content = py_to_tpl(f.read())
    py_parts.append(f'  "{fname}": `{content}`')

# 2. 关卡 JSON
level_files = ["easy.json", "medium.json", "hard.json"]
label_map = {"easy": "简单", "medium": "中等", "hard": "困难"}
level_parts = []
for fname in level_files:
    sid = fname.replace(".json", "")
    with open(os.path.join(LEVELS_DIR, fname), encoding="utf-8") as f:
        data = json.load(f)
    label = label_map[sid]
    level_parts.append(f'  {{ id: "{sid}", label: "{label}", data: {json.dumps(data, ensure_ascii=False)} }}')

js = """/**
 * 内联数据：Python 引擎源码 + 关卡 JSON
 * 由 scripts/build_inline.py 自动生成，不要手动改
 * 修改 Python 源码或关卡后运行: python3 scripts/build_inline.py
 */

// ---------- Python 引擎 ----------
export const PY_MODULE_CONTENTS = {
""" + ",\n".join(py_parts) + """
};

// ---------- 关卡清单 ----------
export const LEVELS = [
""" + ",\n".join(level_parts) + """
];

export const DEFAULT_LEVEL = "easy";
"""

with open(OUT, "w", encoding="utf-8") as f:
    f.write(js)

py_total = sum(os.path.getsize(os.path.join(PYDIR, n)) for n in PY_MODULE_FILES)
print(f"✅ 生成 {OUT}")
print(f"   Python 源码: {py_total} bytes → 内联 {', '.join(PY_MODULE_FILES)}")
print(f"   关卡: {len(level_files)} 个 ({', '.join(level_files)})")
print(f"   JS 输出: {len(js):,} chars")
