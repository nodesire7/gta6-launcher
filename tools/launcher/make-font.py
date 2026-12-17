"""Generate tools/launcher/Font5x9.cs from the upstream overlay font table."""
import io
import re

SRC = r"F:\Code\larp\crates\larp-gpu\src\overlay\font.rs"
OUT = r"F:\Code\larp\tools\launcher\Font5x9.cs"

src = io.open(SRC, encoding="utf-8").read()
start = src.index("const GLYPHS: [&str; 95] = [")
end = src.index("];", start)
rows = re.findall(r'"([.#/]+)"', src[start:end])
assert len(rows) == 95, len(rows)
for r in rows:
    cells = r.split("/")
    assert len(cells) == 9 and all(len(c) == 5 for c in cells), r

body = ",\n".join('            "%s"' % r for r in rows)

text = '''// 5x9 位图字体：与游戏内 F10 菜单用的字形完全一致。
//
// 数据取自上游 crates/larp-gpu/src/overlay/font.rs（GPL-3.0-or-later），
// 覆盖 0x20..0x7E 共 95 个可打印 ASCII 字符；运行时用 Scale2x 放大到 10x18，
// 与上游 overlay.rs 的 raster() 一致。中文不走这里，用 GDI 的微软雅黑（同上游）。
//
// 由 tools/launcher/make-font.py 生成，不要手改。

namespace LarpZhLauncher
{
    internal static class Font5x9
    {
        public const int Width = 5;
        public const int Height = 9;

        /// <summary>0x20 (空格) 到 0x7E (~)，每个字符 9 行 x 5 列，'#' 为实心。</summary>
        static readonly string[] Glyphs =
        {
%s
        };

        /// <summary>取字符的 5x9 原始点阵；不支持的字符返回空（画成空白）。</summary>
        public static bool[,] Raw(char c)
        {
            var pixels = new bool[Height, Width];
            int index = c - 0x20;
            if (index < 0 || index >= Glyphs.Length) return pixels;
            string[] rows = Glyphs[index].Split('/');
            for (int y = 0; y < Height; y++)
            {
                string row = rows[y];
                for (int x = 0; x < Width; x++) pixels[y, x] = row[x] == '#';
            }
            return pixels;
        }

        /// <summary>Scale2x 放大到 10x18，规则与上游 font::glyph() 相同。</summary>
        public static bool[,] Expand(char c)
        {
            bool[,] raw = Raw(c);
            var outPixels = new bool[Height * 2, Width * 2];
            for (int y = 0; y < Height; y++)
            {
                for (int x = 0; x < Width; x++)
                {
                    bool p = At(raw, x, y);
                    bool up = At(raw, x, y - 1);
                    bool left = At(raw, x - 1, y);
                    bool right = At(raw, x + 1, y);
                    bool down = At(raw, x, y + 1);

                    bool e0 = (left == up && left != down && up != right) ? up : p;
                    bool e1 = (up == right && up != left && right != down) ? right : p;
                    bool e2 = (left == down && left != up && down != right) ? left : p;
                    bool e3 = (down == right && down != left && right != up) ? down : p;

                    outPixels[y * 2, x * 2] = e0;
                    outPixels[y * 2, x * 2 + 1] = e1;
                    outPixels[y * 2 + 1, x * 2] = e2;
                    outPixels[y * 2 + 1, x * 2 + 1] = e3;
                }
            }
            return outPixels;
        }

        static bool At(bool[,] pixels, int x, int y)
        {
            if (x < 0 || y < 0 || x >= Width || y >= Height) return false;
            return pixels[y, x];
        }
    }
}
''' % body

io.open(OUT, "w", encoding="utf-8", newline="\r\n").write(text)
print(OUT, len(text), "chars")
