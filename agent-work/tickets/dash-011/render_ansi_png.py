#!/usr/bin/env python3
from __future__ import annotations

import re
import sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ANSI = re.compile(r"\x1b\[([0-9;]*)m")
DEFAULT_FG = (214, 222, 234)
DEFAULT_BG = (7, 11, 16)


def xterm_color(index: int) -> tuple[int, int, int]:
    if index < 16:
        table = [
            (0, 0, 0), (205, 49, 49), (13, 188, 121), (229, 229, 16),
            (36, 114, 200), (188, 63, 188), (17, 168, 205), (229, 229, 229),
            (102, 102, 102), (241, 76, 76), (35, 209, 139), (245, 245, 67),
            (59, 142, 234), (214, 112, 214), (41, 184, 219), (255, 255, 255),
        ]
        return table[index]
    if 16 <= index <= 231:
        index -= 16
        levels = [0, 95, 135, 175, 215, 255]
        return (levels[index // 36], levels[(index // 6) % 6], levels[index % 6])
    gray = 8 + (index - 232) * 10
    return (gray, gray, gray)


def parse_sgr(codes: list[int], fg: tuple[int, int, int], bg: tuple[int, int, int]) -> tuple[tuple[int, int, int], tuple[int, int, int]]:
    if not codes:
        codes = [0]
    i = 0
    while i < len(codes):
        code = codes[i]
        if code == 0:
            fg, bg = DEFAULT_FG, DEFAULT_BG
        elif code == 39:
            fg = DEFAULT_FG
        elif code == 49:
            bg = DEFAULT_BG
        elif code in (38, 48):
            target_fg = code == 38
            mode = codes[i + 1] if i + 1 < len(codes) else None
            if mode == 2 and i + 4 < len(codes):
                color = (codes[i + 2], codes[i + 3], codes[i + 4])
                if target_fg:
                    fg = color
                else:
                    bg = color
                i += 4
            elif mode == 5 and i + 2 < len(codes):
                color = xterm_color(codes[i + 2])
                if target_fg:
                    fg = color
                else:
                    bg = color
                i += 2
        i += 1
    return fg, bg


def render_line(line: str):
    cells = []
    fg, bg = DEFAULT_FG, DEFAULT_BG
    pos = 0
    for match in ANSI.finditer(line):
        for ch in line[pos:match.start()]:
            if ch == "\r":
                continue
            cells.append((ch, fg, bg))
        codes = [int(part) for part in match.group(1).split(";") if part != ""]
        fg, bg = parse_sgr(codes, fg, bg)
        pos = match.end()
    for ch in line[pos:]:
        if ch != "\r":
            cells.append((ch, fg, bg))
    return cells


def main() -> None:
    if len(sys.argv) != 3:
        raise SystemExit("usage: render_ansi_png.py input.ansi output.png")
    source = Path(sys.argv[1])
    target = Path(sys.argv[2])
    lines = source.read_text(encoding="utf-8", errors="replace").splitlines()
    rendered = [render_line(line) for line in lines]
    cols = max(150, max((len(line) for line in rendered), default=0))
    rows = max(45, len(rendered))

    font_path = "/System/Library/Fonts/Menlo.ttc"
    font = ImageFont.truetype(font_path, 20)
    cell_w = 10
    cell_h = 23
    image = Image.new("RGB", (cols * cell_w, rows * cell_h), DEFAULT_BG)
    draw = ImageDraw.Draw(image)

    for y, line in enumerate(rendered):
        row_bg = line[0][2] if line else DEFAULT_BG
        draw.rectangle((0, y * cell_h, cols * cell_w, (y + 1) * cell_h), fill=row_bg)
        for x, (ch, fg, bg) in enumerate(line[:cols]):
            x0 = x * cell_w
            y0 = y * cell_h
            draw.rectangle((x0, y0, x0 + cell_w, y0 + cell_h), fill=bg)
            if ch != " ":
                draw.text((x0, y0 - 1), ch, fill=fg, font=font)
    target.parent.mkdir(parents=True, exist_ok=True)
    image.save(target)


if __name__ == "__main__":
    main()
