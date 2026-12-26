// GTA6 中文启动器 —— larp 简体中文整合包
//
// 独立 exe：不需要 .cmd / .ps1 / Python，也不需要安装 .NET 运行时
// （Windows 10/11 自带的 .NET Framework 4.8 就够，编出来只有几十 KB）。
//
// 界面刻意与「游戏内 F10 设置菜单」保持同一套视觉：
//   · 同一个像素网格：单元格 12px、字形 18px、行高 26、标题行 34、分隔行 12、边距 20
//   · 同一套配色：底 #101218、描边 #3A4A66、标题条 #1A202E、选中条 #243656
//   · 同一套字形：ASCII 用上游那套 5x9 点阵（Scale2x 到 10x18），中文用 GDI 微软雅黑
//   · 同一套交互：↑↓ 移动、Enter 确认、Esc 关闭，底部一行键位提示
// 这些参数都取自上游 crates/larp-gpu/src/overlay.rs 与 overlay/font.rs。
//
// 它做了三件事（兼容层本身一行没改）：
//   1. 找到同目录 / Larp 子目录 / 上一级里的 Larp 运行时
//   2. 记住游戏目录（写进 Larp\game-dir.txt，与上游 configure.cmd 同一份约定）
//   3. 按上游 bin\launch.ps1 完全相同的规则设 LARP_* 并启动 bin\larp.exe
//
// 汉化 / 整合：A-FEI-     网盘：https://pan.gbtgame.me
// 许可：GPL-3.0-or-later（上游 https://git.larpcity.xyz/larpcity/larp）
//
// 构建：powershell -File tools\launcher\build.ps1

using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Drawing.Text;
using System.Globalization;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Text;
using System.Text.RegularExpressions;
using System.Windows.Forms;
using System.Threading.Tasks;

[assembly: AssemblyTitle("GTA6 中文启动器")]
[assembly: AssemblyDescription("larp 简体中文整合包 - 独立启动器（GPL-3.0-or-later）")]
[assembly: AssemblyProduct("larp 简体中文整合包")]
[assembly: AssemblyCompany("A-FEI-")]
[assembly: AssemblyCopyright("GPL-3.0-or-later | 上游 git.larpcity.xyz/larpcity/larp | 网盘 pan.gbtgame.me")]
[assembly: AssemblyVersion("2.35.1.0")]
[assembly: AssemblyFileVersion("2.35.1.0")]

namespace LarpZhLauncher
{
    internal static class AppInfo
    {
        public const string Title = "LARP 启动器";
        public const string Author = "A-FEI-";
        public const string NetDisk = "https://pan.gbtgame.me";
        public const string NetDiskText = "pan.gbtgame.me";
        public const string Upstream = "https://git.larpcity.xyz/larpcity/larp";
        public const string DocsUrl = "https://github.com/nodesire7/gta6-launcher/blob/main/zh-cn/README.md";
        public const string Version = "2.35.1";

        /// <summary>这份汉化对齐的上游版本；运行时更新后文档可能滞后，界面上会提示。</summary>
        public const string LocalizedBaseline = "v1.1.11";
        public const string GameExe = "game_scarlett_master.exe";
        public const string LarpExe = "larp.exe";
    }

    /// <summary>与游戏内 F10 菜单完全一致的配色、网格与字距。</summary>
    internal static class Ui
    {
        // 一格的尺寸（未缩放），取自 overlay.rs
        public const int CellW = 12;
        public const int GlyphH = 18;
        public const int RowH = 26;
        public const int TitleH = 34;
        public const int RuleH = 12;
        public const int Margin = 20;
        public const int Border = 1;

        public const int Columns = 72;

        /// <summary>整块画面的缩放倍数，按 DPI 取整（与上游按输出高度取整同理）。</summary>
        public static int S = 1;

        public static int Px(int value) { return value * S; }

        public static readonly Color Background = Color.FromArgb(16, 18, 24);
        public static readonly Color BorderColor = Color.FromArgb(58, 74, 102);
        public static readonly Color TitleBand = Color.FromArgb(26, 32, 46);
        public static readonly Color SelectedBand = Color.FromArgb(36, 54, 86);
        public static readonly Color RuleColor = Color.FromArgb(46, 54, 70);
        public static readonly Color Mark = Color.FromArgb(238, 241, 246);
        public static readonly Color Heading = Color.FromArgb(238, 241, 246);
        public static readonly Color Text = Color.FromArgb(214, 220, 230);
        public static readonly Color Dim = Color.FromArgb(128, 138, 152);
        public static readonly Color Value = Color.FromArgb(146, 210, 255);
        public static readonly Color FixedTone = Color.FromArgb(228, 182, 100);
        public static readonly Color Now = Color.FromArgb(132, 204, 148);
        public static readonly Color Later = Color.FromArgb(212, 170, 112);
        public static readonly Color Error = Color.FromArgb(226, 124, 124);
    }

    /// <summary>字符宽度：中文（含全角标点）占两格，其余一格 —— 与上游 i18n::char_width 一致。</summary>
    internal static class Glyphs
    {
        public static int Cells(char c)
        {
            int cp = c;
            bool wide =
                (cp >= 0x1100 && cp <= 0x115F) ||
                (cp >= 0x2E80 && cp <= 0x303E) ||
                (cp >= 0x3040 && cp <= 0xA4CF) ||
                (cp >= 0xAC00 && cp <= 0xD7A3) ||
                (cp >= 0xF900 && cp <= 0xFAFF) ||
                (cp >= 0xFE10 && cp <= 0xFE6F) ||
                (cp >= 0xFF00 && cp <= 0xFF60) ||
                (cp >= 0xFFE0 && cp <= 0xFFE6) ||
                (cp >= 0x20000 && cp <= 0x2FFFD) ||
                (cp >= 0x30000 && cp <= 0x3FFFD);
            return wide ? 2 : 1;
        }

        public static int Cells(string text)
        {
            int total = 0;
            foreach (char c in text) total += Cells(c);
            return total;
        }

        /// <summary>按格数折行，最多 maxLines 行；最后一行放不下时用 ".." 收尾。</summary>
        public static List<string> Wrap(string text, int cells, int maxLines)
        {
            var lines = new List<string>();
            if (string.IsNullOrEmpty(text) || maxLines <= 0) return lines;
            if (cells < 4) cells = 4;

            var current = new StringBuilder();
            int used = 0;
            int index = 0;
            while (index < text.Length)
            {
                char c = text[index];
                int width = Cells(c);
                if (used + width > cells && current.Length > 0)
                {
                    lines.Add(current.ToString());
                    current.Length = 0;
                    used = 0;
                    if (lines.Count == maxLines - 1)
                    {
                        lines.Add(Fit(text.Substring(index), cells));
                        return lines;
                    }
                    continue;
                }
                current.Append(c);
                used += width;
                index++;
            }
            if (current.Length > 0) lines.Add(current.ToString());
            if (lines.Count == 0) lines.Add("");
            return lines;
        }

        /// <summary>按格数把文字切成两段（第二段可能是空串），用于把长路径换行显示完整。</summary>
        public static void Split(string text, int firstCells, out string head, out string rest)
        {
            var headBuilder = new StringBuilder();
            var restBuilder = new StringBuilder();
            int used = 0;
            bool inRest = false;
            foreach (char c in text)
            {
                int width = Cells(c);
                if (!inRest && used + width > firstCells)
                {
                    inRest = true;
                }
                if (inRest) restBuilder.Append(c);
                else { headBuilder.Append(c); used += width; }
            }
            head = headBuilder.ToString();
            rest = restBuilder.ToString();
        }

        /// <summary>按格数截断，尾部换成 ".."。</summary>
        public static string Fit(string text, int maxCells)
        {
            if (maxCells <= 0) return "";
            if (Cells(text) <= maxCells) return text;
            var builder = new StringBuilder();
            int used = 0;
            foreach (char c in text)
            {
                int w = Cells(c);
                if (used + w > maxCells - 2) break;
                builder.Append(c);
                used += w;
            }
            return builder.ToString() + "..";
        }
    }

    /// <summary>把一段文字画成位图并缓存：ASCII 用上游点阵，中文用 GDI 雅黑。</summary>
    internal static class TextCache
    {
        /// <summary>文字画布上下各留的像素（未缩放）：20px 的字，18px 高的位图会切掉笔锋。</summary>
        public const int PadY = 4;

        /// <summary>ASCII 点阵的基线：9 行里第 7 行，Scale2x 后距字形顶端 14 像素。</summary>
        public const int AsciiBaseline = 14;

        /// <summary>中文墨迹的目标高度（未缩放）。和 18px 的字形带、14px 的大写高搭配起来最接近游戏内观感。</summary>
        const int CjkInk = 14;

        static readonly Dictionary<string, Bitmap> Cache = new Dictionary<string, Bitmap>();
        static readonly Dictionary<string, int[]> PaddingCache = new Dictionary<string, int[]>();
        static Font _cjkFont;
        static int _cjkTop;
        static int _cjkAdvance;

        /// <summary>
        /// 量一次「国」的字形，定下中文的字号和基线位置：
        ///   · 字号让它墨迹高 ≈ CjkInk
        ///   · 画的时候整体上移到「墨迹底边 = ASCII 基线」，这样中英文坐在同一条基线上
        /// 只量一次、只建一个 Font，所有字共用，粗细笔画（比如破折号）不会被单独放大。
        /// </summary>
        static void EnsureCjkMetrics()
        {
            if (_cjkFont != null) return;

            int probeEm = Ui.Px(32);
            Rectangle reference = RenderReference('国', probeEm);
            if (reference.Height <= 0)
            {
                _cjkFont = new Font("Microsoft YaHei UI", CjkInk, FontStyle.Regular, GraphicsUnit.Pixel);
                _cjkTop = PadY;
                _cjkAdvance = CjkInk;
                return;
            }

            float size = probeEm * ((float)Ui.Px(CjkInk) / reference.Height);
            size = Math.Max(6f, Math.Min(size, probeEm * 2f));
            _cjkFont = new Font("Microsoft YaHei UI", size, FontStyle.Regular, GraphicsUnit.Pixel);

            Rectangle scaled = RenderReference('国', _cjkFont);
            int baseline = Ui.Px(PadY + AsciiBaseline);
            _cjkTop = scaled.Height > 0 ? baseline - scaled.Bottom : PadY;
            // 别让字顶被画布裁掉
            if (scaled.Height > 0 && scaled.Top + _cjkTop < 0) _cjkTop = -scaled.Top;
            _cjkAdvance = scaled.Width;
        }

        /// <summary>把一个字画到临时位图上，返回它的墨迹包围盒（坐标相对位图左上角）。</summary>
        static Rectangle RenderReference(char c, int em)
        {
            using (var font = new Font("Microsoft YaHei UI", em, FontStyle.Regular, GraphicsUnit.Pixel))
            {
                return RenderReference(c, font);
            }
        }

        static Rectangle RenderReference(char c, Font font)
        {
            int side = (int)Math.Ceiling(font.Size * 3) + 8;
            using (var probe = new Bitmap(side, side, PixelFormat.Format32bppPArgb))
            {
                using (Graphics scratch = Graphics.FromImage(probe))
                {
                    scratch.Clear(Color.Transparent);
                    scratch.TextRenderingHint = TextRenderingHint.AntiAliasGridFit;
                    TextRenderer.DrawText(scratch, c.ToString(), font, new Point(0, 0), Color.White,
                        TextFormatFlags.NoPadding | TextFormatFlags.SingleLine | TextFormatFlags.NoPrefix);
                }
                return InkBounds(probe);
            }
        }

        /// <summary>墨迹包围盒：alpha 大于阈值的最小矩形。</summary>
        static Rectangle InkBounds(Bitmap bitmap)
        {
            int minX = int.MaxValue, minY = int.MaxValue, maxX = -1, maxY = -1;
            for (int y = 0; y < bitmap.Height; y++)
            {
                for (int x = 0; x < bitmap.Width; x++)
                {
                    if (bitmap.GetPixel(x, y).A <= 8) continue;
                    if (x < minX) minX = x;
                    if (x > maxX) maxX = x;
                    if (y < minY) minY = y;
                    if (y > maxY) maxY = y;
                }
            }
            if (maxX < 0) return Rectangle.Empty;
            return new Rectangle(minX, minY, maxX - minX + 1, maxY - minY + 1);
        }

        /// <summary>调试用：把中文的度量打出来，便于核对基线。</summary>
        public static string Describe()
        {
            EnsureCjkMetrics();
            var report = new System.Text.StringBuilder();
            report.Append("ui_scale=").Append(Ui.S).Append('\n');
            report.Append("font_px=").Append(_cjkFont == null ? -1 : _cjkFont.Size).Append('\n');
            report.Append("cjk_top=").Append(_cjkTop).Append('\n');
            report.Append("canvas_h=").Append(CanvasHeight).Append('\n');
            report.Append("baseline=").Append(Ui.Px(PadY + AsciiBaseline)).Append('\n');

            Rectangle reference = RenderReference('含', _cjkFont);
            report.Append("han_ink=").Append(reference.X).Append(',').Append(reference.Y).Append(',')
                  .Append(reference.Width).Append(',').Append(reference.Height).Append('\n');
            report.Append("han_ink_bottom_at=").Append(_cjkTop + reference.Bottom).Append('\n');

            Bitmap sample = Render("含 game", Ui.Text);
            int minY = int.MaxValue, maxY = -1;
            for (int y = 0; y < sample.Height; y++)
            {
                for (int x = 0; x < sample.Width; x++)
                {
                    if (sample.GetPixel(x, y).A <= 8) continue;
                    if (y < minY) minY = y;
                    if (y > maxY) maxY = y;
                }
            }
            report.Append("sample_ink=").Append(minY).Append("..").Append(maxY).Append('\n');
            return report.ToString();
        }

        /// <summary>文字画布高度：18 的行高 + 上下留白。</summary>
        public static int CanvasHeight
        {
            get { return Ui.Px(Ui.GlyphH + PadY * 2); }
        }

        public static void Reset()
        {
            Cache.Clear();
            PaddingCache.Clear();
            _cjkFont = null;
        }

        public static int Width(string text)
        {
            return Math.Max(1, Glyphs.Cells(text) * Ui.Px(Ui.CellW));
        }

        public static Bitmap Render(string text, Color color)
        {
            string key = color.ToArgb().ToString("X8", CultureInfo.InvariantCulture) + "|" + Ui.S + "|" + text;
            Bitmap cached;
            if (Cache.TryGetValue(key, out cached)) return cached;

            EnsureCjkMetrics();

            var bmp = new Bitmap(Width(text), CanvasHeight, PixelFormat.Format32bppPArgb);
            using (var g = Graphics.FromImage(bmp))
            {
                g.Clear(Color.Transparent);
                g.SmoothingMode = SmoothingMode.None;
                g.TextRenderingHint = TextRenderingHint.AntiAliasGridFit;
                using (var brush = new SolidBrush(color))
                {
                    int column = 0;
                    foreach (char c in text)
                    {
                        int width = Glyphs.Cells(c);
                        if (c != ' ')
                        {
                            if (c < 128) DrawAscii(g, brush, c, column);
                            else DrawCjk(g, color, c, column, width);
                        }
                        column += width;
                    }
                }
            }
            Cache[key] = bmp;
            return bmp;
        }

        /// <summary>
        /// 这段文字在位图里左右各留了多少空白像素。
        /// 中文格子 24px、字只占 ~17px，英文格子 12px、字占 10px，直接按格子对齐时墨迹边缘会差 2-3px，
        /// 看上去就是"值没对齐"。所以对齐时把这些空白补掉，让墨迹正好落在格线上。
        /// </summary>
        public static void Padding(string text, Color color, out int left, out int right)
        {
            string key = color.ToArgb().ToString("X8", CultureInfo.InvariantCulture) + "|" + Ui.S + "|" + text;
            int[] pad;
            if (!PaddingCache.TryGetValue(key, out pad))
            {
                Bitmap bitmap = Render(text, color);
                int minX = bitmap.Width, maxX = -1;
                for (int y = 0; y < bitmap.Height; y++)
                {
                    for (int x = 0; x < bitmap.Width; x++)
                    {
                        if (bitmap.GetPixel(x, y).A <= 8) continue;
                        if (x < minX) minX = x;
                        if (x > maxX) maxX = x;
                    }
                }
                pad = maxX < 0 ? new[] { 0, 0 } : new[] { minX, bitmap.Width - 1 - maxX };
                PaddingCache[key] = pad;
            }
            left = pad[0];
            right = pad[1];
        }

        /// <summary>ASCII：10x18 点阵，左偏 1 像素居中于 12 像素的格子。</summary>
        static void DrawAscii(Graphics g, Brush brush, char c, int column)
        {
            bool[,] pixels = Font5x9.Expand(c);
            int left = Ui.Px(column * Ui.CellW + 1);
            int top = Ui.Px(PadY);
            int size = Ui.S;
            for (int y = 0; y < pixels.GetLength(0); y++)
            {
                for (int x = 0; x < pixels.GetLength(1); x++)
                {
                    if (!pixels[y, x]) continue;
                    g.FillRectangle(brush, left + x * size, top + y * size, size, size);
                }
            }
        }

        /// <summary>
        /// 中文：GDI 雅黑，单一字号、单一基线（见 EnsureCjkMetrics），水平居中于自己的格子。
        /// 上游同样是「一个字体 + 固定顶边」画过去（windows_gdi::rasterize 里 lfWidth = 0 不拉伸），
        /// 所以标点、破折号这些细笔画不会被单独放大，也不会比汉字低一截。
        /// </summary>
        static void DrawCjk(Graphics g, Color color, char c, int column, int cells)
        {
            string text = c.ToString();
            int advance = TextRenderer.MeasureText(g, text, _cjkFont, new Size(int.MaxValue, CanvasHeight),
                TextFormatFlags.NoPadding | TextFormatFlags.SingleLine | TextFormatFlags.NoPrefix).Width;
            if (advance <= 0) advance = _cjkAdvance;

            int cellWidth = Ui.Px(cells * Ui.CellW);
            int left = Ui.Px(column * Ui.CellW) + Math.Max(0, (cellWidth - advance) / 2);
            TextRenderer.DrawText(g, text, _cjkFont, new Point(left, _cjkTop), color,
                TextFormatFlags.NoPadding | TextFormatFlags.SingleLine | TextFormatFlags.NoPrefix);
        }
    }

    /// <summary>路径解析与配置读写。除上游约定的 game-dir.txt 外，不往游戏目录写任何东西。</summary>
    internal static class Paths
    {
        public static string BridgeBase;
        public static string BridgeExe;
        public static string ExeDir
        {
            get { return BridgeBase ?? Path.GetDirectoryName(Application.ExecutablePath); }
        }

        public static string ConfigFile
        {
            get
            {
                return Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
                    "larp-launcher", "config.ini");
            }
        }

        // The .NET helper lives in AppData. Use the calling EXE's directory, never
        // the helper path, working directory, versioned filename or game location.
        static string InstallConfigFile
        {
            get
            {
                using (var sha = System.Security.Cryptography.SHA256.Create())
                {
                    var dir = Path.GetFullPath(ExeDir).TrimEnd('\\').ToUpperInvariant();
                    var id = BitConverter.ToString(sha.ComputeHash(Encoding.UTF8.GetBytes(dir))).Replace("-", "");
                    return Path.Combine(Path.GetDirectoryName(ConfigFile), "installs", id, "paths.ini");
                }
            }
        }

        static bool InstallSetting(string key)
        {
            return key == "vodka_root" || key == "morebetter_root" || key == "manual_root" || key == "larp_root" ||
                   key == "manual_game" || key == "game_dir" || key == SaveDirectory.Key || key == "track";
        }

        static bool InInstallation(string path)
        {
            if (string.IsNullOrWhiteSpace(path) || !Regex.IsMatch(path, @"^(?:[A-Za-z]:[\\/]|\\\\)")) return false;
            string prefix = Path.GetFullPath(ExeDir).TrimEnd('\\') + "\\";
            return (Path.GetFullPath(path).TrimEnd('\\') + "\\").StartsWith(prefix, StringComparison.OrdinalIgnoreCase);
        }

        public static List<string> Nearby(string seed)
        {
            var result = new List<string>();
            var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            string dir = seed;
            // A sibling installation is never an automatic update destination.
            for (int depth = 0; depth < 3 && !string.IsNullOrEmpty(dir) && InInstallation(dir); depth++)
            {
                if (seen.Add(dir)) result.Add(dir);
                if (SafeParent(dir) != null)
                {
                    try {
                        foreach (string child in Directory.GetDirectories(dir))
                            if (seen.Add(child)) result.Add(child);
                    } catch { }
                }
                dir = SafeParent(dir);
            }
            return result;
        }

        public static string TrackIdentity(string root)
        {
            if (!IsLarpRoot(root)) return null;
            if (VodkaContinuedRuntime.Installed(root)) return VodkaContinuedRuntime.Id;
            if (VodkaRdnaRuntime.Installed(root)) return VodkaRdnaRuntime.Id;
            if (VodkaRuntime.Installed(root)) return "vodka";
            try {
                string marker = Path.Combine(root, ".gbt-track");
                if (File.Exists(marker))
                {
                    string id = File.ReadAllText(marker).Trim();
                    foreach (TrackInfo t in Tracks.All)
                        if (t.Id != "trainer" && t.Id == id) return id;
                }
                string name = Path.GetFileName(root.TrimEnd('\\'));
                foreach (TrackInfo t in Tracks.All)
                    if (t.Id != "trainer" && string.Equals(name, t.Folder, StringComparison.OrdinalIgnoreCase)) return t.Id;
                string build = Path.Combine(root, "BUILD.txt");
                if (File.Exists(build))
                {
                    string value = File.ReadAllText(build).ToLowerInvariant();
                    if (value.Contains("delusion")) return "lowvram";
                    if (value.Contains("larp-amd") || value.Contains("iceboerg")) return "amd";
                    if (value.Contains("larpcity/larp")) return "nvidia";
                }
            } catch { }
            return null;
        }

        public static string FindLarpRoot()
        {
            string manual = ReadConfig("manual_root");
            if (IsLarpRoot(manual)) return manual;
            string portable = Path.Combine(ExeDir, "VODKA");
            if (VodkaRuntime.Installed(portable)) return portable;
            if (VodkaRuntime.Installed(ExeDir)) return ExeDir;
            foreach (string candidate in Nearby(ExeDir))
                if (!File.Exists(Path.Combine(candidate, "Delusion.exe")) && IsLarpRoot(candidate) && (!VodkaRuntime.Installed(candidate) || VodkaRuntime.Version(candidate).Length > 0)) return candidate;
            return null;
        }

        static string SafeParent(string dir)
        {
            try
            {
                DirectoryInfo info = Directory.GetParent(dir);
                return info == null ? null : info.FullName;
            }
            catch { return null; }
        }

        public static string RuntimeExe(string dir)
        {
            if (VodkaContinuedRuntime.Installed(dir)) return Path.Combine(dir, VodkaContinuedRuntime.Exe);
            if (VodkaRdnaRuntime.Installed(dir)) return Path.Combine(dir, VodkaRdnaRuntime.Exe);
            if (VodkaRuntime.Installed(dir)) return Path.Combine(dir, "vodka.exe");
            string victory = Path.Combine(dir, "victory-amd.exe");
            if (File.Exists(victory)) return victory;
            return Path.Combine(dir, "bin", AppInfo.LarpExe);
        }

        public static bool IsLarpRoot(string dir)
        {
            if (string.IsNullOrEmpty(dir)) return false;
            try { return File.Exists(RuntimeExe(dir)); }
            catch { return false; }
        }

        public static bool HasGame(string dir)
        {
            if (string.IsNullOrEmpty(dir)) return false;
            try { return File.Exists(Path.Combine(dir, AppInfo.GameExe)); }
            catch { return false; }
        }

        public static string ReadGameDir(string root)
        {
            string manual = ReadConfig("manual_game");
            if (HasGame(manual)) return manual;
            foreach (string common in new[] { "Gamefile", "Gamefiles", "Game", "GTA6", "." }) {
                string folder = Path.GetFullPath(Path.Combine(ExeDir, common));
                if (HasGame(folder)) return folder;
            }
            foreach (string candidate in Nearby(ExeDir))
                if (HasGame(candidate)) return candidate;
            if (IsLarpRoot(ExeDir))
            {
                var parent = SafeParent(ExeDir);
                if (parent != null && HasGame(Path.Combine(parent, "Gamefile"))) return Path.Combine(parent, "Gamefile");
            }
            if (root != null)
            {
                foreach (string candidate in Nearby(root))
                    if (HasGame(candidate)) return candidate;
                try {
                    string file = Path.Combine(root, "game-dir.txt");
                    if (File.Exists(file))
                    {
                        string value = File.ReadAllText(file, Encoding.UTF8).Trim().Trim('"');
                        if (!Path.IsPathRooted(value)) value = Path.Combine(root, value);
                        if (InInstallation(value) && HasGame(value)) return Path.GetFullPath(value);
                    }
                } catch { }
            }
            string configured = ReadConfig("game_dir");
            return HasGame(configured) ? configured : null;
        }

        public static void SaveGameDir(string root, string gameDir)
        {
            try { File.WriteAllText(Path.Combine(root, "game-dir.txt"), gameDir + "\r\n", new UTF8Encoding(false)); }
            catch { }
            WriteConfig("game_dir", gameDir);
        }

        public static void SaveLarpRoot(string root) { WriteConfig("larp_root", root); }

        public static string ReadConfig(string key, string file = null)
        {
            try
            {
                file = file ?? ConfigFile;
                if (!InstallSetting(key) || file != ConfigFile) return ReadValue(file, key);
                string scoped = ReadValue(InstallConfigFile, key);
                if (scoped != null) return scoped;
                // Old versions shared one INI. Import only this copy's paths.
                // A new explicit directory choice may still point to another drive.
                string legacy = ReadValue(file, key);
                if (key == "track" || InInstallation(legacy)) return legacy;
                if (key == SaveDirectory.Key && new[] { "vodka_root", "larp_root", "manual_root", "manual_game", "game_dir" }
                    .Any(k => InInstallation(ReadValue(file, k)))) return legacy;
            }
            catch { }
            return null;
        }

        static string ReadValue(string file, string key)
        {
            if (!File.Exists(file)) return null;
            foreach (string line in File.ReadAllLines(file, Encoding.UTF8))
            {
                int eq = line.IndexOf('=');
                if (eq > 0 && string.Equals(line.Substring(0, eq).Trim(), key, StringComparison.OrdinalIgnoreCase))
                    return line.Substring(eq + 1).Trim();
            }
            return null;
        }

        public static bool SeriesSSelected(string file = null)
        {
            return string.Equals(ReadConfig("console", file), "series-s", StringComparison.OrdinalIgnoreCase);
        }

        public static string ConsoleName(bool seriesS) { return seriesS ? "series-s" : "series-x"; }

        public static bool WriteConfig(string key, string value, string file = null)
        {
            try
            {
                file = file ?? ConfigFile;
                if (InstallSetting(key) && file == ConfigFile) file = InstallConfigFile;
                Directory.CreateDirectory(Path.GetDirectoryName(file));
                // Several launcher windows or tasks may update different keys in the same file.
                using (var gate = new System.Threading.Mutex(false, @"Local\LarpZhLauncher.ConfigWrite"))
                {
                    try { if (!gate.WaitOne(3000)) return false; }
                    catch (System.Threading.AbandonedMutexException) { }
                    try
                    {
                        var lines = File.Exists(file) ? File.ReadAllLines(file, Encoding.UTF8).ToList() : new List<string>();
                        lines.RemoveAll(line => {
                            int eq = line.IndexOf('=');
                            return eq > 0 && string.Equals(line.Substring(0, eq).Trim(), key, StringComparison.OrdinalIgnoreCase);
                        });
                        lines.Add(key + "=" + value);
                        InputProfile.Write(file, string.Join("\r\n", lines) + "\r\n");
                        return true;
                    }
                    finally { gate.ReleaseMutex(); }
                }
            }
            catch (IOException) { return false; }
            catch (UnauthorizedAccessException) { return false; }
            catch (System.Security.SecurityException) { return false; }
        }
    }

    internal static class LauncherSelfUpdate
    {
        /// <summary>版本号取自正在运行的启动器 EXE，而不是内嵌工具的编译常量。</summary>
        static string CurrentVersion()
        {
            try
            {
                string exe = Paths.BridgeExe;
                if (!string.IsNullOrEmpty(exe) && File.Exists(exe))
                {
                    var info = FileVersionInfo.GetVersionInfo(exe);
                    if (info.FileMajorPart > 0 || info.FileMinorPart > 0 || info.FileBuildPart > 0)
                        return info.FileMajorPart + "." + info.FileMinorPart + "." + info.FileBuildPart;
                }
            }
            catch { }
            return AppInfo.Version;
        }

        public static LauncherPackage Check()
        {
            // The fork also publishes data hotfixes. If latest points at one, search
            // stable launcher releases by their actual executable asset.
            try
            {
                var package = LauncherPackage.Latest("nodesire7/gta6-launcher", true);
                return new Version(package.Tag.Substring(1)) > new Version(CurrentVersion()) ? package : null;
            }
            catch (Exception) { return CheckReleaseList(); }
        }

        static LauncherPackage CheckReleaseList()
        {
            // The atom feed and the release page are available without the GitHub API,
            // which is rate-limited for unauthenticated clients.
            const string repo = "nodesire7/gta6-launcher";
            Version latest = new Version(CurrentVersion());
            List<UpstreamRelease> releases;
            try
            {
                releases = Updater.FetchReleases(repo, new Endpoint { Name = "GitHub", Prefix = "" }, 20000);
            }
            catch (Exception) { throw new IOException("无法检查中文启动器更新，请检查线路统一代理和网络连接后重试。"); }
            string baseUrl = "https://github.com/" + repo + "/releases/";
            foreach (UpstreamRelease release in releases)
            {
                string tag = release.Tag;
                Version candidate;
                if (tag == null || !Regex.IsMatch(tag, @"^v[0-9]+\.[0-9]+\.[0-9]+$") ||
                    !Version.TryParse(tag.Substring(1), out candidate) || candidate.CompareTo(latest) <= 0) continue;
                string html;
                try { html = Updater.GetText(baseUrl + "expanded_assets/" + tag, 20000); }
                catch (Exception) { throw new IOException("无法获取中文启动器更新文件列表，请检查线路统一代理和网络连接后重试。"); }
                foreach (Match row in Regex.Matches(html, @"<li\b[^>]*>.*?</li>", RegexOptions.Singleline))
                {
                    Match href = Regex.Match(row.Value, "href=\"/" + Regex.Escape(repo + "/releases/download/" + tag + "/") + "([A-Za-z0-9._-]+)\"");
                    if (!href.Success || !Regex.IsMatch(href.Groups[1].Value, @"^GTA6-Launcher-.*\.exe$", RegexOptions.IgnoreCase)) continue;
                    Match hash = Regex.Match(row.Value, @"\bsha256:([a-fA-F0-9]{64})\b");
                    if (!hash.Success) throw new IOException("最新版启动器缺少可信 SHA256");
                    return new LauncherPackage { Tag = tag,
                        Url = baseUrl + "download/" + tag + "/" + href.Groups[1].Value,
                        Digest = hash.Groups[1].Value };
                }
            }
            return null;
        }

        public static string Prepare(LauncherPackage package)
        {
            string staged = Path.Combine(Paths.ExeDir, ".gbt-launcher-" + Guid.NewGuid().ToString("N") + ".exe");
            try
            {
                Updater.DownloadVerified(package.Url, staged, package.Digest, 30000, null);
                var info = FileVersionInfo.GetVersionInfo(staged);
                if (new Version(info.FileMajorPart, info.FileMinorPart, info.FileBuildPart, info.FilePrivatePart) != new Version(package.Tag.Substring(1) + ".0")) throw new IOException("启动器版本不匹配");
                return staged;
            }
            catch { try { File.Delete(staged); } catch { } throw; }
        }

        internal static string UpdatedPath(string target, string version = null)
        {
            version = version ?? AppInfo.Version;
            string name = Path.GetFileNameWithoutExtension(target);
            // Match the version at the end only. Keep prefixes like "GTA6" intact.
            var suffix = Regex.Match(name, @"(?<![\d.])\d+(?:\.\d+){2,3}(?=[)）\]]?$)");
            name = suffix.Success
                ? name.Remove(suffix.Index, suffix.Length).Insert(suffix.Index, version)
                : name + " v" + version;
            return Path.Combine(Path.GetDirectoryName(target), name + Path.GetExtension(target));
        }

        public static void Apply(string[] args, string source = null)
        {
            if (args.Length != 3) return;
            string target = Path.GetFullPath(args[1]);
            string self = source ?? Application.ExecutablePath;
            if (!string.Equals(Path.GetDirectoryName(target), Path.GetDirectoryName(self), StringComparison.OrdinalIgnoreCase) ||
                !Path.GetFileName(self).StartsWith(".gbt-launcher-", StringComparison.OrdinalIgnoreCase) ||
                !File.Exists(target) || !target.EndsWith(".exe", StringComparison.OrdinalIgnoreCase)) return;
            int pid;
            if (!int.TryParse(args[2], out pid)) return;
            try
            {
                try { using (Process parent = Process.GetProcessById(pid)) { if (!parent.WaitForExit(15000)) throw new IOException("旧启动器未退出"); } }
                catch (ArgumentException) { }
                InstallAndRestart(self, target, path => Process.Start(new ProcessStartInfo(path, "--updated") {
                    WorkingDirectory = Path.GetDirectoryName(path), UseShellExecute = false
                }));
            }
            catch (Exception ex)
            {
                Environment.ExitCode = 1;
                MessageBox.Show("启动器更新失败：" + ex.Message, AppInfo.Title);
            }
        }

        internal static void InstallAndRestart(string self, string target, Action<string> restart)
        {
            string staged = self + ".swap";
            string backup = target + ".gbt-backup";
            string nextVersion = AppInfo.Version;
            try
            {
                var info = FileVersionInfo.GetVersionInfo(self);
                if (info.FileMajorPart > 0 || info.FileMinorPart > 0 || info.FileBuildPart > 0)
                    nextVersion = info.FileMajorPart + "." + info.FileMinorPart + "." + info.FileBuildPart;
            }
            catch { }
            string destination = UpdatedPath(target, nextVersion);
            bool rename = !string.Equals(target, destination, StringComparison.OrdinalIgnoreCase);
            try
            {
                using (new FileStream(destination + ".update-lock", FileMode.OpenOrCreate, FileAccess.ReadWrite,
                                      FileShare.None, 1, FileOptions.DeleteOnClose))
                {
                    bool created = false, backedUp = false;
                    try
                    {
                        if (File.Exists(backup)) backup += "." + Guid.NewGuid().ToString("N");
                        if (rename && File.Exists(destination))
                        {
                            if (!string.Equals(Updater.Hash(self), Updater.Hash(destination), StringComparison.OrdinalIgnoreCase))
                                throw new IOException("目标文件已存在且内容不同，请先移开该文件，再重新更新：" + destination);
                        }
                        else
                        {
                            File.Copy(self, staged, false);
                            if (rename) { File.Move(staged, destination); created = true; }
                            else { File.Replace(staged, target, backup, true); backedUp = true; }
                        }
                        if (rename) { File.Move(target, backup); backedUp = true; }
                        restart(destination);
                    }
                    catch
                    {
                        if (backedUp)
                        {
                            if (rename) File.Move(backup, target);
                            else File.Replace(backup, target, null, true);
                        }
                        if (created) File.Delete(destination);
                        throw;
                    }
                }
            }
            finally { try { File.Delete(staged); } catch { } }
        }
    }

    internal static class FrameComponents
    {
        /// <summary>
        /// 把 DLSS FG / DittoSR 的 DLL 放进线路目录。
        /// 已有合法 DLL 就直接返回（不发任何请求）；否则用 atom + 资产列表定位包，走测速源下载。
        /// 不走 api.github.com（那台机器上常被 403）。
        /// </summary>
        public static void Sync(string root, bool ditto)
        {
            if (string.IsNullOrEmpty(root)) return;

            string repo = ditto ? "Vancete/DittoSR" : Tracks.ById("nvidia").Repo;
            string leaf = ditto ? "amd_fidelityfx_dx12.dll" : "nvngx_dlssg.dll";
            string folder = Path.Combine(root, "bin", ditto ? "dittosr" : "dlss");
            string dest = Path.Combine(folder, leaf);

            // 已经有了就不动（FULL 包里本来就带 nvngx_dlssg.dll）
            if (File.Exists(dest))
            {
                try { Updater.VerifyPe(dest); return; } catch { }
            }

            Endpoint best = Updater.RouteFor(repo);
            if (best == null) throw new IOException("没有可用的下载源");

            List<UpstreamRelease> releases = Updater.FetchReleases(repo, best, 20000);
            UpstreamRelease newest = Updater.Newest(releases);
            if (newest == null) throw new IOException("无法读取组件版本");

            List<string> names = newest.AllAssets.Count > 0 ? newest.AllAssets : Updater.FetchAssetNames(best, repo, newest.Tag, 20000);
            string asset = null;
            if (ditto)
            {
                foreach (string name in names)
                    if (name.EndsWith(".zip", StringComparison.OrdinalIgnoreCase)) { asset = name; break; }
            }
            else
            {
                asset = Tracks.PickFor(Tracks.ById("nvidia"), names, 0, false);
            }
            if (asset == null) throw new IOException("发行包里没有可用文件");

            newest.AssetName = asset;
            string url = newest.UpdateUrl;
            string temp = Path.Combine(Path.GetTempPath(), Guid.NewGuid().ToString("N") + ".zip");
            string staged = dest + "." + Guid.NewGuid().ToString("N") + ".tmp";
            try
            {
                Exception last = null;
                if (!ditto) Updater.DownloadTrack(best, newest, temp, null);
                else foreach (Endpoint route in Updater.Routes())
                {
                    try { Updater.Download(route, url, temp, 180000, null); last = null; break; }
                    catch (Exception ex) { last = ex; try { File.Delete(temp); } catch { } }
                }
                if (last != null) throw new IOException("下载失败：" + last.Message);

                Directory.CreateDirectory(folder);
                using (var zip = ZipFile.OpenRead(temp))
                {
                    ZipArchiveEntry selected = null;
                    foreach (var entry in zip.Entries)
                    {
                        string name = entry.FullName.Replace('\\', '/');
                        if (ditto
                            ? (name.EndsWith("/build/" + leaf, StringComparison.OrdinalIgnoreCase)
                               || name.EndsWith("build/" + leaf, StringComparison.OrdinalIgnoreCase)
                               || name == leaf)
                            : name.EndsWith("/bin/dlss/" + leaf, StringComparison.OrdinalIgnoreCase) || name == "bin/dlss/" + leaf)
                        {
                            if (selected != null) throw new IOException("组件包内存在重复 DLL");
                            selected = entry;
                        }
                    }
                    if (selected == null) throw new IOException("发行包未包含 " + leaf);
                    selected.ExtractToFile(staged, false);
                }

                Updater.VerifyPe(staged);
                if (File.Exists(dest)) File.Replace(staged, dest, dest + ".gbt-backup", true);
                else File.Move(staged, dest);
                File.WriteAllText(Path.Combine(folder, ".gbt-" + leaf + ".version"), newest.Tag, new UTF8Encoding(false));
            }
            finally
            {
                try { File.Delete(temp); } catch { }
                try { File.Delete(staged); } catch { }
            }
        }
    }

    internal static class Options
    {
        public static Dictionary<string, string> Read(string root)
        {
            var map = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            string file = Path.Combine(root, "options.ini");
            if (!File.Exists(file)) return map;
            try
            {
                foreach (string raw in File.ReadAllLines(file, Encoding.UTF8))
                {
                    string line = raw;
                    int comment = line.IndexOf(';');
                    if (comment >= 0) line = line.Substring(0, comment);
                    int hash = line.IndexOf('#');
                    if (hash >= 0) line = line.Substring(0, hash);
                    line = line.Trim();
                    if (line.Length == 0) continue;
                    int eq = line.IndexOf('=');
                    if (eq <= 0) continue;
                    map[line.Substring(0, eq).Trim().ToLowerInvariant()] = line.Substring(eq + 1).Trim();
                }
            }
            catch { }
            return map;
        }

        public static string FrameRate(Dictionary<string, string> options, out bool valid)
        {
            string value = "60";
            if (options.ContainsKey("frame_rate") && options["frame_rate"].Length > 0) value = options["frame_rate"];
            valid = value == "30" || value == "40" || value == "60";
            return valid ? value : "60";
        }

        public static string StreamBudget(Dictionary<string, string> options, out bool valid)
        {
            string value = "default";
            if (options.ContainsKey("stream_budget") && options["stream_budget"].Length > 0)
                value = options["stream_budget"].ToLowerInvariant();
            if (string.Equals(value, "default", StringComparison.OrdinalIgnoreCase))
            {
                valid = true;
                return "default";
            }
            int number;
            valid = int.TryParse(value, NumberStyles.Integer, CultureInfo.InvariantCulture, out number) && number > 0;
            return valid ? value : "default";
        }
    }

    /// <summary>一次启动要设的环境变量、参数和日志路径，与上游 bin\launch.ps1 逐项一致。</summary>
    internal sealed class LaunchPlan
    {
        public string LarpRoot;
        public string GameDir;
        public string GameExe;
        public string Arguments;
        public string LogPath;
        public string FrameRate;
        public string StreamBudget;
        public bool FrameRateValid;
        public bool StreamBudgetValid;
        public readonly SortedDictionary<string, string> Env = new SortedDictionary<string, string>(StringComparer.OrdinalIgnoreCase);

        public static LaunchPlan Build(string root, string gameDir, bool seriesS)
        {
            return BuildForConfig(root, gameDir, seriesS, Paths.ConfigFile);
        }

        public static LaunchPlan BuildForConfig(string root, string gameDir, bool seriesS, string config)
        {
            var plan = new LaunchPlan();
            plan.LarpRoot = root;
            plan.GameDir = gameDir;
            plan.GameExe = Path.Combine(gameDir, AppInfo.GameExe);
            plan.LogPath = Path.Combine(root, "logs\\play.log");

            Dictionary<string, string> options = Options.Read(root);
            plan.FrameRate = Options.FrameRate(options, out plan.FrameRateValid);
            plan.StreamBudget = Options.StreamBudget(options, out plan.StreamBudgetValid);
            bool moreBetter = Paths.TrackIdentity(root) == "morebetter";

            string cacheDir = Path.Combine(root, "cache-v06");
            plan.Env["LARP_CACHE_DIR"] = Directory.Exists(cacheDir) ? cacheDir : Path.Combine(root, "cache");
            plan.Env["LARP_DATA_DIR"] = SaveDirectory.Resolve(root, config);
            if (moreBetter)
            {
                // larp-more-better's options.ini uses menu/default for "follow the title".
                int numericRate;
                if (options.ContainsKey("frame_rate") && int.TryParse(options["frame_rate"], out numericRate) && numericRate > 0)
                    plan.Env["LARP_FRAME_RATE"] = numericRate.ToString();
                string dlssDir = Path.Combine(root, "bin\\dlss");
                if (Directory.Exists(dlssDir)) plan.Env["LARP_DLSS_PATH"] = dlssDir;
                string dittoDir = Path.Combine(root, "bin\\dittosr");
                if (Directory.Exists(dittoDir)) plan.Env["LARP_DITTOSR_PATH"] = dittoDir;
                string fsrDir = Path.Combine(root, "bin\\fsr");
                if (Directory.Exists(fsrDir)) plan.Env["LARP_FSR_PATH"] = fsrDir;
                string streamlineDir = Path.Combine(root, "bin\\streamline");
                if (Directory.Exists(streamlineDir)) plan.Env["LARP_STREAMLINE_DIR"] = streamlineDir;
            }
            else
            {
                plan.Env["LARP_FRAME_RATE"] = plan.FrameRate;
                plan.Env["LARP_DLSS_PATH"] = Path.Combine(root, "bin\\dlss");
                plan.Env["LARP_DITTOSR_PATH"] = Path.Combine(root, "bin\\dittosr");
                plan.Env["LARP_FSR_PATH"] = Path.Combine(root, "bin\\fsr");
            }
            plan.Env["LARP_DS_TRIGGERS"] = "1";
            plan.Env["LARP_PROMPTS"] = "auto";
            InputProfile.EnvironmentFor(root,plan.Env,gameDir);
            if (VodkaRuntime.Installed(root) || VodkaContinuedRuntime.Installed(root))
            {
                plan.Env["LARP_GAME_DIR"] = gameDir;
                plan.Env["LARP_SHADER_REPLACE"] = Path.Combine(root, "shader-replace");
                foreach (string component in new[] { "dlss", "fsr", "xess", "streamline" })
                {
                    string key = component == "streamline" ? "LARP_STREAMLINE_DIR" : "LARP_" + component.ToUpperInvariant() + "_PATH";
                    string folder = Path.Combine(root, component);
                    if (!Directory.Exists(folder)) folder = Path.Combine(gameDir, "bin", component);
                    if (Directory.Exists(folder)) plan.Env[key] = folder;
                    else plan.Env.Remove(key);
                }
            }
            plan.Env["LARP_TRAINER"] = "1";

            var args = new StringBuilder();
            args.Append("run \"").Append(plan.GameExe).Append("\" --execute");
            args.Append(" --console ").Append(Paths.ConsoleName(seriesS));
            if (!string.Equals(plan.StreamBudget, "default", StringComparison.OrdinalIgnoreCase))
                args.Append(" --stream-budget ").Append(plan.StreamBudget);
            args.Append(" -- -skipToIIS");
            plan.Arguments = args.ToString();
            return plan;
        }
    }

    internal static class Hints
    {
        public static string For(int code)
        {
            if (code == 0) return "游戏已正常退出。";
            string hex = unchecked((uint)code).ToString("X8", CultureInfo.InvariantCulture);
            switch (hex)
            {
                case "887A0005":
                    return "GPU 设备移除（0x887A0005）。先把着色器堆设为 2048（8G 显存用 1024），再用 Series S 启动，并把 stream_budget 调到 2000 左右。";
                case "C0000005":
                    return "访问冲突（0xC0000005）。AMD 常见于 amdxc64 编译器崩溃：换最新 larp.exe，删掉整个 Larp\\cache 再启动。";
                case "C0000904":
                    return "栈溢出（0xC0000904）。多为内存/显存不足，降低分辨率或改用 Series S 启动。";
                case "80000003":
                    return "资源缺失或断言（0x80000003）。检查游戏文件完整性，特别是 data\\ttdb\\graphics\\ttdb_graphics.ttpf（34,411,776 字节）。";
                case "C0000409":
                    return "栈缓冲溢出（0xC0000409）。先删 Larp\\cache 再试，并更新显卡驱动。";
                case "C0000006":
                    return "内存映射失败（0xC0000006）。检查页面文件是否足够、游戏是否在掉线的移动硬盘上。";
            }
            return "异常退出（0x" + hex + "）。可到「运行日志」页查看 Larp\\logs\\play.log。";
        }
    }

    internal static class Native
    {
        [DllImport("user32.dll")]
        public static extern bool SetProcessDPIAware();

        [DllImport("user32.dll")]
        public static extern bool ReleaseCapture();

        [DllImport("user32.dll")]
        public static extern IntPtr SendMessage(IntPtr hWnd, int msg, IntPtr wParam, IntPtr lParam);
    }

    internal static class Elevation
    {
        public static bool IsAdmin()
        {
            try
            {
                using (WindowsIdentity id = WindowsIdentity.GetCurrent())
                {
                    return new WindowsPrincipal(id).IsInRole(WindowsBuiltInRole.Administrator);
                }
            }
            catch { return false; }
        }

        public static bool Relaunch(string arguments)
        {
            try
            {
                var psi = new ProcessStartInfo(Application.ExecutablePath, arguments);
                psi.UseShellExecute = true;
                psi.Verb = "runas";
                Process.Start(psi);
                return true;
            }
            catch { return false; }
        }
    }

    /// <summary>一条整理好的日志：显示文字 + 颜色。</summary>
    internal sealed class LogRow
    {
        public string Text;
        public Color Tone;

        public LogRow(string text, Color tone) { Text = text; Tone = tone; }
    }

    /// <summary>
    /// 把 larp.exe 的输出整理成人能看的样子：
    ///   · 去掉 ANSI 颜色转义（play.log 里每行好几个 ESC[..m，直接显示就是一堆 [2m）
    ///   · 识别 tracing 行 `2026-12-06T16:14:13.005863Z  INFO larp::mods: ...`，
    ///     压成 `16:14:13 INFO winmm.dll path=...`
    ///   · 按空格断词折行，续行缩进对齐到正文，不再是字符级硬切
    ///   · 按级别上色：INFO 常规、WARN 橙、ERROR 红、DEBUG/TRACE 灰
    /// </summary>
    internal static class LogFormat
    {
        static readonly Regex Ansi = new Regex("\u001B\\[[0-9;?]*[A-Za-z]", RegexOptions.Compiled);
        static readonly Regex Tracing = new Regex(
            @"^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}:\d{2})(?:\.\d+)?Z\s+(\w+)\s+([\w:]+):\s?(.*)$",
            RegexOptions.Compiled);

        public static string Strip(string line)
        {
            if (string.IsNullOrEmpty(line)) return "";
            string clean = Ansi.Replace(line, string.Empty).Replace("\r", "");
            var builder = new StringBuilder(clean.Length);
            foreach (char c in clean)
            {
                if (c == '\t') builder.Append("    ");
                else if (!char.IsControl(c)) builder.Append(c);
            }
            return builder.ToString().TrimEnd();
        }

        /// <summary>整理一行，返回它要占的显示行（已折行）。</summary>
        public static void Append(string rawLine, int width, Color normal, Color warning, Color error, Color quiet,
            List<LogRow> into)
        {
            string line = Strip(rawLine);
            if (line.Length == 0)
            {
                into.Add(new LogRow("", normal));
                return;
            }

            string prefix = "";
            string message = line;
            Color tone = normal;

            Match match = Tracing.Match(line);
            if (match.Success)
            {
                string time = match.Groups[2].Value;
                string level = match.Groups[3].Value.ToUpperInvariant();
                message = match.Groups[5].Value;

                if (level == "ERROR" || level == "WARN") tone = level == "ERROR" ? error : warning;
                else if (level == "DEBUG" || level == "TRACE") tone = quiet;

                string shortLevel = level.Length > 5 ? level.Substring(0, 5) : level.PadRight(5);
                prefix = time + " " + shortLevel + " ";
            }

            int indent = prefix.Length > 0 ? Glyphs.Cells(prefix) : 0;
            int body = Math.Max(12, width - indent);

            List<string> pieces = WrapWords(message, body);
            for (int i = 0; i < pieces.Count; i++)
            {
                if (i == 0) into.Add(new LogRow(prefix + pieces[i], tone));
                else into.Add(new LogRow(new string(' ', indent) + pieces[i], tone));
            }
        }

        /// <summary>按空格断词折行；单词本身超长时才硬切。</summary>
        public static List<string> WrapWords(string text, int width)
        {
            var lines = new List<string>();
            if (string.IsNullOrEmpty(text)) { lines.Add(""); return lines; }

            var current = new StringBuilder();
            int used = 0;
            foreach (string word in text.Split(' '))
            {
                int wordCells = Glyphs.Cells(word);
                if (current.Length == 0)
                {
                    if (wordCells <= width) { current.Append(word); used = wordCells; continue; }
                    // 单个单词比整行还长：硬切
                    string rest = word;
                    while (Glyphs.Cells(rest) > width)
                    {
                        string head;
                        string tail;
                        Glyphs.Split(rest, width, out head, out tail);
                        if (head.Length == 0) break;
                        lines.Add(head);
                        rest = tail;
                    }
                    current.Append(rest);
                    used = Glyphs.Cells(rest);
                    continue;
                }

                if (used + 1 + wordCells <= width)
                {
                    current.Append(' ').Append(word);
                    used += 1 + wordCells;
                }
                else
                {
                    lines.Add(current.ToString());
                    current.Length = 0;
                    used = 0;
                    if (wordCells <= width) { current.Append(word); used = wordCells; }
                    else
                    {
                        string rest = word;
                        while (Glyphs.Cells(rest) > width)
                        {
                            string head;
                            string tail;
                            Glyphs.Split(rest, width, out head, out tail);
                            if (head.Length == 0) break;
                            lines.Add(head);
                            rest = tail;
                        }
                        current.Append(rest);
                        used = Glyphs.Cells(rest);
                    }
                }
            }
            if (current.Length > 0) lines.Add(current.ToString());
            if (lines.Count == 0) lines.Add("");
            return lines;
        }
    }

    internal enum RowKind { Title, Info, Item, Rule, Hint, Spacer, Image, TextLine }

    internal sealed class Row
    {
        public RowKind Kind;
        public string Label = "";
        public string Value = "";
        public string Action = "";
        public Color Tone = Ui.Text;
        public int Height;

        public static Row Title(string text) { return new Row { Kind = RowKind.Title, Label = text }; }
        public static Row Info(string label, string value) { return new Row { Kind = RowKind.Info, Label = label, Value = value }; }
        public static Row Item(string label, string value, string action)
        {
            return new Row { Kind = RowKind.Item, Label = label, Value = value, Action = action };
        }
        public static Row Line() { return new Row { Kind = RowKind.Rule }; }
        public static Row Spacer() { return new Row { Kind = RowKind.Spacer, Height = Ui.RowH }; }
        public static Row Hint(string text) { return new Row { Kind = RowKind.Hint, Label = text }; }
        public static Row Picture(int height) { return new Row { Kind = RowKind.Image, Height = height }; }
        public static Row LogLine(string text, Color tone) { return new Row { Kind = RowKind.TextLine, Label = text, Tone = tone }; }

        public int HeightPx
        {
            get
            {
                switch (Kind)
                {
                    case RowKind.Title: return Ui.TitleH;
                    case RowKind.Rule: return Ui.RuleH;
                    case RowKind.Image: return Height;
                    case RowKind.Spacer: return Height;
                    default: return Ui.RowH;
                }
            }
        }
    }

    internal enum Page { Main, Log, About }

    /// <summary>
    /// 面板内的对话框。和主菜单共用一套 Row、配色和按键，所以弹窗不会突然变成系统样式。
    /// </summary>
    internal sealed class DialogPage
    {
        public string Mode = "";          // message | heap | defender | folder | export | confirm | assets
        public string Title = "";
        public readonly List<string> Body = new List<string>();
        public readonly List<string> Items = new List<string>();   // 选择页的候选（资产名等）
        public string Path = "";
        public string Purpose = "";       // game | larp
        public int Page;
    }

    /// <summary>中文启动器窗口及原有线路操作。</summary>
    internal sealed partial class LauncherForm : Form
    {
        readonly List<Row> _rows = new List<Row>();
        readonly List<string> _log = new List<string>();
        readonly List<LogRow> _logView = new List<LogRow>();   // 整理后的显示行（带颜色）
        readonly List<Rectangle> _rects = new List<Rectangle>();

        Page _page = Page.Main;
        Page _returnPage = Page.Main;
        DialogPage _dialog;
        DialogPage _previousDialog;
        string _pendingTask;
        int _pendingMb;
        bool _pendingAdd;
        int _cursor;             // 当前高亮的动作行
        int _logOffset;          // 日志页向上滚动的行数
        UpstreamRelease _latest;      // 当前渠道的上游最新
        bool _includePre;             // 兼容旧配置，已不再影响选包
        GpuInfo _gpu;            // 本机显卡
        string _trackId;         // 当前线路 official / amd / delusion
        readonly string _consoleConfigFile;
        bool _seriesS;           // 主页的“主机模拟”开关：false=X，true=S
        Endpoint _bestEndpoint;  // 测速胜出的下载源
        string _updateNote = "未检查";
        string _checkTrackId;    // 版本页里选中的线路
        string _latestFor;       // _latest 属于哪条线路（防止串台）
        int _checkGen;           // 检查代次：过期结果直接丢掉
        string _currentTitle;    // 当前已装版本在 Releases 上的原始标题
        bool _updateBusy;
        string _status = "准备就绪";
        Color _statusTone = Ui.Dim;

        string _larpRoot;
        string _gameDir;
        Process _process;
        StreamWriter _logWriter;
        Bitmap _qr;
        Rectangle _closeBox;
        bool _closeHover;
        Point _dragStart;
        bool _draggingTitle;

        public LauncherForm(Page page, string consoleConfigFile = null)
        {
            _consoleConfigFile = consoleConfigFile ?? Paths.ConfigFile;
            _seriesS = Paths.SeriesSSelected(_consoleConfigFile);
            _page = page;
            FormBorderStyle = FormBorderStyle.None;
            StartPosition = FormStartPosition.CenterScreen;
            BackColor = Ui.Background;
            DoubleBuffered = true;
            KeyPreview = true;
            Text = AppInfo.Title;
            try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); }
            catch { }

            Load += delegate { Detect(); ExecutePendingTask(); };

            ResizeWindow();
            Detect();
            Rebuild();
        }

        int Columns { get { return Ui.Columns; } }
        int ContentWidth { get { return Ui.Px(2 * Ui.Margin + Columns * Ui.CellW); } }

        void ResizeWindow()
        {
            int rowsHeight = 0;
            foreach (Row row in _rows) rowsHeight += Ui.Px(row.HeightPx);
            int height = Ui.Px(Ui.Border) + rowsHeight + Ui.Px(Ui.Margin);
            ClientSize = new Size(ContentWidth, Math.Max(Ui.Px(Ui.TitleH + Ui.RowH * 8), height));
        }

        // ------------------------------------------------------------ 数据

        void Detect()
        {
            if (_larpRoot == null) _larpRoot = Paths.FindLarpRoot();
            _gameDir = Paths.ReadGameDir(_larpRoot);

            // 显卡 + 线路：选了非官方线路且它已装好，就切到它的目录
            _includePre = string.Equals(Paths.ReadConfig("channel"), "preview", StringComparison.OrdinalIgnoreCase);
            LoadTitles();
            LoadSeenTags();
            _gpu = GpuInfo.Detect();
            string savedTrack = Paths.ReadConfig("track");
            _trackId = Tracks.All.Any(t => t.Id == savedTrack && t.Id != "trainer") ? savedTrack : Paths.TrackIdentity(_larpRoot);
            if (string.IsNullOrEmpty(_trackId)) _trackId = Tracks.Recommended(_gpu).Id;
            ApplyTrackRoot();
        }

        void Rebuild()
        {
            _rows.Clear();
            _rects.Clear();

            if (_dialog != null) BuildDialogPage();
            else if (_page == Page.Log) BuildLogPage();
            else if (_page == Page.About) BuildAboutPage();
            else BuildMainPage();

            int height = Ui.Px(Ui.Border) + Ui.Px(Ui.Margin);
            foreach (Row row in _rows) height += Ui.Px(row.HeightPx);
            int floor = _dialog != null ? 0 : Ui.Px(Ui.TitleH + Ui.RowH * 8);
            if (ClientSize.Height != Math.Max(height, floor))
                ClientSize = new Size(ContentWidth, Math.Max(height, floor));

            ClampCursor();
            LayoutRows();
            Invalidate();
        }

        /// <summary>
        /// 算好每一行的矩形。绘制和点击命中都用这一份，避免"画的位置"和"点得到的位置"错开。
        /// </summary>
        void LayoutRows()
        {
            _rects.Clear();
            int width = ClientSize.Width;
            int y = Ui.Px(Ui.Border);
            foreach (Row row in _rows)
            {
                int height = Ui.Px(row.HeightPx);
                _rects.Add(new Rectangle(0, y, width, height));
                y += height;
            }

            int box = Ui.Px(Ui.GlyphH + 6);
            int titleTop = Ui.Px(Ui.Border);
            _closeBox = new Rectangle(
                width - Ui.Px(Ui.Margin) - box,
                titleTop + (Ui.Px(Ui.TitleH) - box) / 2,
                box, box);
        }

        protected override void OnShown(EventArgs e)
        {
            base.OnShown(e);
            // 窗口一出现就抢到前台，避免第一次点击只用于激活窗口
            Activate();
            BringToFront();
            RefreshTitles();
            if (_page == Page.Main) CheckLauncherSelfUpdate(false);
        }

        LauncherPackage _launcherOffer;
        Task<LauncherPackage> _checkingLauncher;
        bool _manualCheck;
        bool _packageBusy;

        async void CheckLauncherSelfUpdate(bool manual)
        {
            if (_checkingLauncher != null)
            {
                _manualCheck |= manual;
                if (manual) Rebuild();
                return;
            }
            _manualCheck = manual;
            _checkingLauncher = Task.Run((Func<LauncherPackage>)LauncherSelfUpdate.Check);
            if (manual) Rebuild();
            try
            {
                _launcherOffer = await _checkingLauncher;
                if (IsDisposed || Disposing) return;
                Rebuild();
                if (_process != null || _updateBusy || _dialog != null || _page != Page.Main) return;
                if (_launcherOffer != null) OfferLauncherUpdate();
                else if (_manualCheck) ShowResult("启动器更新", "当前 v" + AppInfo.Version + " 已是最新版本。");
            }
            catch (Exception ex)
            {
                if (_manualCheck && !IsDisposed && !Disposing && _dialog == null)
                    ShowResult("无法检查启动器更新", ex.Message);
            }
            finally
            {
                _checkingLauncher = null;
                if (!IsDisposed && !Disposing && _page == Page.Main && _dialog == null) Rebuild();
            }
        }

        void OfferLauncherUpdate()
        {
            var dialog = new DialogPage { Mode = "launcher-update", Title = "发现新版启动器" };
            dialog.Body.Add("当前 v" + AppInfo.Version + "    最新 " + _launcherOffer.Tag);
            dialog.Body.Add("现在下载并重启启动器吗？");
            OpenDialog(dialog);
        }

        async void ApplyLauncherUpdate()
        {
            if (_updateBusy || _process != null || _launcherOffer == null) return;
            _packageBusy = _updateBusy = true;
            string staged = null;
            var offer = _launcherOffer;
            ShowProgress("更新启动器", "正在下载并校验 " + offer.Tag + "…");
            try
            {
                staged = await Task.Run(() => LauncherSelfUpdate.Prepare(offer));
                Process.Start(new ProcessStartInfo(staged, "--apply-launcher-update \"" + Application.ExecutablePath + "\" " + Process.GetCurrentProcess().Id) { UseShellExecute = false });
                staged = null;
                Close();
            }
            catch (Exception ex) { ShowResult("启动器更新失败", ex.Message); }
            finally
            {
                _packageBusy = _updateBusy = false;
                if (staged != null) try { File.Delete(staged); } catch (IOException) { }
            }
        }

        Dx12Support? _dx12;
        Dx12Support GraphicsSupport
        {
            get
            {
                if (!_dx12.HasValue) _dx12 = Dx12Probe.Check();
                return _dx12.Value;
            }
        }
        bool Dx12Unavailable { get { return GraphicsSupport == Dx12Support.RuntimeMissing || GraphicsSupport == Dx12Support.Unsupported; } }

        string Dx12Message()
        {
            switch (GraphicsSupport)
            {
                case Dx12Support.RuntimeMissing: return "缺少系统图形组件。请通过 Windows 更新安装系统更新和显卡驱动，再重启启动器。";
                case Dx12Support.Unsupported: return "当前显卡驱动未提供 D3D12 功能级别 12_0。请更新显卡驱动；若显卡仅支持 DX11，需要使用支持 DX12 的显卡。";
                case Dx12Support.Unknown: return "暂时无法确认显卡能力。可在 dxdiag 的“显示”页查看功能级别是否包含 12_0。";
                default: return "检测到硬件支持 D3D12 功能级别 12_0。";
            }
        }

        void ChooseMenyooTrack()
        {
            if (_updateBusy || _process != null) { ShowMessage("Menyoo DX12", "请等待运行中的任务或游戏结束。"); return; }
            var dialog = new DialogPage { Mode = "menyoo-tracks", Title = "Menyoo DX12 · 选择线路" };
            foreach (var track in Tracks.All)
                if (track.Id != "trainer" && TrackInstalled(track)) dialog.Items.Add(track.Id);
            if (dialog.Items.Count == 0) dialog.Body.Add("请先安装一条游戏线路。");
            OpenDialog(dialog);
        }

        void MenyooOptions(string id)
        {
            var track = Tracks.ById(id);
            if (!TrackInstalled(track)) { ChooseMenyooTrack(); return; }
            string mods = Path.Combine(TrackRoot(track), "mods");
            string dll = Path.Combine(mods, Menyoo.Dll);
            var dialog = new DialogPage { Mode = "menyoo-options", Title = "Menyoo DX12 · " + track.Project, Purpose = id };
            dialog.Path = GarageAddon.ExternalLoader(TrackRoot(track));
            bool external = dialog.Path != null;
            bool active = File.Exists(dll), off = File.Exists(dll + ".disabled");
            string tag = Menyoo.InstalledTag(mods);
            dialog.Body.Add(external ? "已检测到外部安装的 Menyoo，可同步原生车库插件。" : active ? "已启用 " + tag : off ? "已停用 " + tag : "尚未安装");
            if (external) dialog.Body.Add("更新请使用该安装附带的 Update-Menyoo.cmd，再从启动器启动游戏。");
            else {
                dialog.Body.Add(@"MOD 安装位置：本线路的 mods\MenyooDX12.dll。");
                if (active || off) dialog.Body.Add("安装模式：" + Menyoo.ModeLabel(Menyoo.InstalledMode(mods)));
            }
            dialog.Body.Add(Dx12Message());
            dialog.Body.Add("游戏内按 F7 或 RB + 十字键下打开修改器。");
            dialog.Body.Add("我的车库需要 Menyoo 3.6.1+ 和游戏 1.0.2.1。");
            if ((external || (!active && !off)) && Menyoo.WorldSmithParked(mods)) dialog.Items.Add("restore-world");
            else if (external && File.Exists(Path.Combine(mods, "worldsmith.dll"))) dialog.Items.Add("park-world");
            if (!external) dialog.Body.Add("启用时会暂停本线路 mods 中的 WorldSmith，停用后恢复。");
            if (!external && (active || (off && !Dx12Unavailable))) dialog.Items.Add(active ? "off" : "on");
            OpenDialog(dialog);
        }

        async void ChangeMenyoo(string action, string id)
        {
            if (_updateBusy || _process != null) return;
            var track = Tracks.ById(id);
            string root = TrackRoot(track);
            if (!Paths.IsLarpRoot(root)) { ChooseMenyooTrack(); return; }
            if (action != "off" && action != "restore-world" && Dx12Unavailable) { ShowMessage("Menyoo 需要 DirectX 12", Dx12Message()); return; }
            _packageBusy = _updateBusy = true;
            try
            {
                string mods = Path.Combine(root, "mods");
                if (action == "install")
                {
                    ShowProgress("安装或更新 Menyoo DX12", "正在检查正式版并保留当前模式…");
                    await Task.Run(() => Menyoo.InstallLatest(root, null, null));
                }
                else if (action == "park-world" || action == "restore-world") Menyoo.SetWorldSmithParked(mods, action == "park-world");
                else Menyoo.Switch(mods, action == "on");
                if (action != "off") GarageAddon.Sync(root);
                MenyooOptions(id);
            }
            catch (Exception ex) { ShowResult("Menyoo DX12", ex.Message); }
            finally { _packageBusy = _updateBusy = false; }
        }

        protected override void OnResize(EventArgs e)
        {
            base.OnResize(e);
            LayoutRows();
            Invalidate();
        }

        /// <summary>左侧项目名 + 右侧上游标题；标题太长就换行完整显示，不截断。</summary>
        void AddTitleRow(string label, string title, string action)
        {
            int room = Columns - 4 - Glyphs.Cells(label) - 2;
            if (Glyphs.Cells(title) <= room)
            {
                _rows.Add(Row.Item(label, title, action));
                return;
            }
            _rows.Add(Row.Item(label, "", action));
            AddWrappedLines(title, 2, Ui.Dim);
        }

        void BuildMainPage()
        {
            Dictionary<string, string> options = _larpRoot == null
                ? new Dictionary<string, string>()
                : Options.Read(_larpRoot);
            bool frameOk;
            bool budgetOk;
            string frame = Options.FrameRate(options, out frameOk);
            string budget = Options.StreamBudget(options, out budgetOk);

            int ValueCells = Math.Max(8, Columns - 22);
            _rows.Add(Row.Title("LARP 启动器   GTA6 简体中文整合包"));
            _rows.Add(Row.LogLine("游戏内按 F10 打开设置 · 调整画面、帧率和操作", Ui.Now));
            AddPathRows("游戏目录", _gameDir == null ? "（还没选）" : _gameDir, ValueCells);
            AddPathRows("兼容层", _larpRoot == null ? "（没找到 bin\\larp.exe）" : _larpRoot, ValueCells);
            _rows.Add(Row.Info("帧率上限", frame + " 帧/秒" + (frameOk ? "" : "（options.ini 不合法，按 60）")));
            _rows.Add(Row.Info("流式预算", budget + (budgetOk ? "" : "（不合法，按默认）")));
            _rows.Add(Row.Line());

            bool ready = _larpRoot != null && _gameDir != null && Paths.HasGame(_gameDir);

            // 每条已安装的线路一行，直接启动它——不用先去别的页面“切换”
            bool anyTrack = false;
            foreach (TrackInfo track in Tracks.All)
            {
                if (track.Id == "trainer") continue;
                anyTrack = true;

                AddTitleRow(track.Project, TrackInstalled(track) ? TitleOf(track) : "未安装 · 下载并启动", "launch:" + track.Id);
            }
            if (!anyTrack)
                _rows.Add(Row.Item("启动游戏", "还没装线路，去「显卡与线路」", "tracks"));

            _rows.Add(Row.Item("主机模拟", _seriesS ? "Xbox Series S（Enter 切到 X）" : "Xbox Series X（Enter 切到 S）", "series"));
            _rows.Add(Row.Line());
            _rows.Add(Row.Item("键盘与手柄", "按键图示、改键与提示", "input"));
            _rows.Add(Row.Item("选择游戏目录", AppInfo.GameExe, "choose"));
            _rows.Add(Row.Item("恢复自动识别", "", "auto-path"));
            _rows.Add(Row.Item("重新定位兼容层", "bin\\larp.exe", "relocate"));
            _rows.Add(Row.Item("修复 NVIDIA 着色器堆", "0x887A0005", "heap"));
            _rows.Add(Row.Item("Defender 白名单", "可选，编译更快", "defender"));
            _rows.Add(Row.Line());
            _rows.Add(Row.Item("运行日志", _process == null ? "" : "运行中", "log"));
            _rows.Add(Row.Item("导出运行日志", "写入 logs 目录", "export"));
            TrackInfo trainerTrack = Tracks.ById("trainer");
            AddTitleRow(trainerTrack.Project + " [修改器]", TitleOf(trainerTrack), "trainer");
            _rows.Add(Row.Item("车辆及模型列表修复", "可选 · 12.09", "trainer-hotfix"));
            _rows.Add(Row.Item("Menyoo DX12 [修改器]", "MOD 模式 · F7", "menyoo"));
            _rows.Add(Row.Item("检查启动器更新", _manualCheck && _checkingLauncher != null ? "正在检查…" :
                _launcherOffer == null ? "v" + AppInfo.Version : "可更新至 " + _launcherOffer.Tag, "launcher-update"));
            _rows.Add(Row.Item("中文说明", "在线", "docs"));
            _rows.Add(Row.Item("关于与二维码", AppInfo.NetDiskText, "about"));

            // 与游戏内 F10 菜单一致：选中项下面固定两行说明，再一行键位提示（ABOUT_ROWS = 2）
            _rows.Add(Row.Line());
            AddWrappedLines(Description(ActionOf(_rows, _cursor)), 2, Ui.Dim);
            _rows.Add(Row.Hint("↑↓ 选择   Enter 执行   Esc 关闭"));

            _status = _process != null ? "游戏运行中" : (ready ? "准备就绪" : "先选游戏目录");
            _statusTone = _process != null ? Ui.Now : (ready ? Ui.Dim : Ui.Later);
        }

        /// <summary>每个动作一句话说明，显示在选中项下面（对应上游 setting.*.about）。</summary>
        static string Description(string action)
        {
            switch (action)
            {
                case "series":
                    return "每台主机两种档位：Series X 按 6236 MB 流式预算，16 GB 显存最稳；Series S 按 3977 MB，8-12 GB 更稳。Enter 切换。";
                case "choose":
                    return "指定游戏本体所在文件夹（含 game_scarlett_master.exe），结果写入 Larp 下的 game-dir.txt。";
                case "relocate":
                    return "Larp 文件夹被移动或改名后，用它重新指向含 bin 目录的运行时。";
                case "heap":
                    return "NVIDIA 驱动默认只给已编译着色器 512 MiB，过场后常报 0x887A0005。这里改成 1024 或 2048 MiB。";
                case "defender":
                    return "把 cache 里的 pipelines 加进 Defender 排除项：首次编译写 7.5 万个小文件，排除后明显更快。";
                case "launcher-update": return "检查中文启动器的新版本，确认后下载、校验并重启。";
                case "menyoo": return "选择一条已安装线路，安装、更新或切换单人修改器。";
                case "trainer":
                    return "[修改器] WorldSmith：装进每条已装线路的 mods 目录，进游戏按 F8（手柄 RB + 十字键左）打开；修改器自己有新版时会先问你要不要更新。";
                case "log":
                    return "查看 larp.exe 的实时输出；游戏退出后这里会给出退出码的中文解释。";
                case "docs":
                    return "打开在线中文说明（GitHub）。本包 zh-cn 目录里也有离线版。";
                case "about":
                    return "汉化作者、资源网盘与二维码、许可信息。";
                default:
                    if (action.StartsWith("launch:", StringComparison.OrdinalIgnoreCase))
                    {
                        TrackInfo track = Tracks.ById(action.Substring("launch:".Length));
                        return "用 " + track.Name + " 启动本游戏：" + track.Blurb
                            + " 各线路的 cache/data 互不干扰，可随时换。";
                    }
                    if (action.StartsWith("track:", StringComparison.OrdinalIgnoreCase))
                        return "切换到这条线路：之后启动、日志、设置、更新都跟着它走。没装的话会先下载安装。";
                    return "↑↓ 选择，Enter 执行。";
            }
        }

        /// <summary>当前该描述哪个动作：光标在动作行上就用它，否则用第一个动作行。</summary>
        static string ActionOf(List<Row> rows, int cursor)
        {
            if (cursor >= 0 && cursor < rows.Count && rows[cursor].Kind == RowKind.Item) return rows[cursor].Action;
            foreach (Row row in rows)
            {
                if (row.Kind == RowKind.Item) return row.Action;
            }
            return "";
        }

        /// <summary>折行后固定输出 maxLines 行，行数不变，窗口高度就不会跟着跳。</summary>
        void AddWrappedLines(string value, int maxLines, Color tone)
        {
            List<string> lines = Glyphs.Wrap(value, Math.Max(8, Columns - 4), maxLines);
            for (int i = 0; i < maxLines; i++)
            {
                _rows.Add(Row.LogLine(i < lines.Count ? lines[i] : "", tone));
            }
        }

        /// <summary>
        /// 一行信息：值放得下就一行，放不下就换行显示完整（第二行从值的列开始，缩进 18 格）。
        /// 不截断成 ".."，路径不会被藏掉。
        /// </summary>
        void AddPathRows(string label, string value, int valueCells)
        {
            string head;
            string rest;
            Glyphs.Split(value, valueCells, out head, out rest);
            _rows.Add(Row.Info(label, head));
            if (rest.Length == 0) return;

            const int indent = 18;
            int cellsPerLine = Math.Max(8, Columns - 2 - indent - 2);
            while (rest.Length > 0)
            {
                string part;
                string tail;
                Glyphs.Split(rest, cellsPerLine, out part, out tail);
                bool last = tail.Length == 0;
                if (!last && Glyphs.Cells(tail) > cellsPerLine)
                {
                    // 极少见（路径超过两行），第二行截断并标注
                    part = Glyphs.Fit(rest, cellsPerLine);
                    tail = "";
                }
                _rows.Add(Row.LogLine(new string(' ', indent) + part, Ui.Dim));
                rest = tail;
                if (tail.Length == 0) break;
            }
        }

        /// <summary>对话框页：标题 + 说明 + 选项，全部是同一套行。</summary>
        void BuildDialogPage()
        {
            DialogPage dialog = _dialog;
            _rows.Add(Row.Title(dialog.Title));

            if (dialog.Mode == "folder")
            {
                BuildFolderRows(dialog);
                return;
            }

            foreach (string line in dialog.Body)
            {
                foreach (string wrapped in Glyphs.Wrap(line, Math.Max(16, Columns - 4), 3))
                    _rows.Add(Row.LogLine(wrapped, Ui.Text));
            }

            _rows.Add(Row.Line());
            if (dialog.Mode == "heap")
            {
                _rows.Add(Row.Item("2048 MiB    12 GB 及以上显存（推荐）", "", "dlg:heap:2048"));
                _rows.Add(Row.Item("1024 MiB    8 GB 显存", "", "dlg:heap:1024"));
                _rows.Add(Row.Item("取消", "", "dlg:cancel"));
            }
            else if (dialog.Mode == "defender")
            {
                _rows.Add(Row.Item("添加排除项", "", "dlg:def:add"));
                _rows.Add(Row.Item("移除排除项", "", "dlg:def:remove"));
                _rows.Add(Row.Item("取消", "", "dlg:cancel"));
            }
            else if (dialog.Mode == "dx12-launch")
            {
                _rows.Add(Row.Item("返回启动器", "", "dlg:cancel"));
                _rows.Add(Row.Item("仍然尝试启动", "", "dlg:dx12-continue"));
            }
            else if (dialog.Mode == "launcher-update")
            {
                _rows.Add(Row.Item("下载并重启", "", "dlg:launcher-install"));
                _rows.Add(Row.Item("稍后再说", "", "dlg:cancel"));
            }
            else if (dialog.Mode == "menyoo-tracks" || dialog.Mode == "input-tracks")
            {
                foreach (string id in dialog.Items)
                    _rows.Add(Row.Item(Tracks.ById(id).Project, "", (dialog.Mode=="input-tracks" ? "dlg:input-track:" : "dlg:menyoo-track:") + id));
                _rows.Add(Row.Item("返回", "", "dlg:cancel"));
            }
            else if (dialog.Mode == "menyoo-options")
            {
                if (!Dx12Unavailable && dialog.Path == null)
                    _rows.Add(Row.Item("安装或更新并启用", "原生 MOD 模式", "dlg:menyoo-install"));
                foreach (string action in dialog.Items)
                    _rows.Add(Row.Item(action == "park-world" ? "暂停独立 WorldSmith 以使用车库" : action == "restore-world" ? "恢复独立 WorldSmith" : action == "on" ? "启用" : "停用", "使用已安装文件", "dlg:menyoo-" + action));
                _rows.Add(Row.Item("同步原生车库插件", "MOD / Hook", "dlg:garage-sync"));
                _rows.Add(Row.Item("返回线路选择", "", "dlg:menyoo-back"));
            }
            else if (dialog.Mode == "assets")
            {
                for (int i = 0; i < dialog.Items.Count; i++)
                    _rows.Add(Row.Item(dialog.Items[i], "", "dlg:asset:" + i));
            }
            else if (dialog.Mode == "confirm")
            {
                _rows.Add(Row.Item("继续更新", "", "dlg:apply"));
                _rows.Add(Row.Item("取消", "", "dlg:cancel"));
            }
            else if (dialog.Mode == "hotfix")
            {
                _rows.Add(Row.Item("应用修复", "下载并部署", "dlg:hotfix-yes"));
                _rows.Add(Row.Item("取消", "", "dlg:cancel"));
            }
            else if (dialog.Mode == "hotfix-undo")
            {
                _rows.Add(Row.Item("撤销修复", "删除 19 个数据文件", "dlg:hotfix-undo-yes"));
                _rows.Add(Row.Item("取消", "", "dlg:cancel"));
            }
            else if (dialog.Mode == "progress")
            {
                _rows.Add(Row.Hint("请稍候…"));
            }
            else if (dialog.Mode == "trainer")
            {
                _rows.Add(Row.Item("更新", "", "dlg:trainer-yes"));
                _rows.Add(Row.Item("取消", "", "dlg:cancel"));
            }
            else if (dialog.Mode == "updates")
            {
                _rows.Add(Row.Item("更新并启动", "", "dlg:updates-all"));
                _rows.Add(Row.Item("跳过，直接启动", "", "dlg:updates-skip"));
            }
            else if (dialog.Mode == "export")
            {
                _rows.Add(Row.Item("打开所在文件夹", "", "dlg:reveal"));
                _rows.Add(Row.Item("确定", "", "dlg:ok"));
            }
            else
            {
                _rows.Add(Row.Item("确定", "", "dlg:ok"));
            }

            bool cancelling = dialog.Mode == "heap" || dialog.Mode == "defender" || dialog.Mode == "confirm";
            _rows.Add(Row.Hint(cancelling
                ? "↑↓ 选择   Enter 确认   Esc 取消"
                : "↑↓ 选择   Enter 确认   Esc 关闭"));
            _status = "";
            _statusTone = Ui.Dim;
        }

        const int FolderPageSize = 8;

        /// <summary>文件夹浏览器：分页列出子目录，翻页、上一级、选定都是普通可选行。</summary>
        void BuildFolderRows(DialogPage dialog)
        {
            AddPathRows("当前", dialog.Path, Math.Max(8, Columns - 22));
            _rows.Add(Row.Line());

            List<string> entries = FolderEntries(dialog.Path);
            int pages = Math.Max(1, (entries.Count + FolderPageSize - 1) / FolderPageSize);
            if (dialog.Page >= pages) dialog.Page = pages - 1;
            if (dialog.Page < 0) dialog.Page = 0;

            int start = dialog.Page * FolderPageSize;
            int end = Math.Min(start + FolderPageSize, entries.Count);
            for (int i = start; i < end; i++)
            {
                string name = entries[i];
                try { name = Path.GetFileName(name); } catch { }
                _rows.Add(Row.Item(Glyphs.Fit(name, Columns - 6), "", "dlg:dir:" + i));
            }
            if (entries.Count == 0) _rows.Add(Row.LogLine("（这一层没有子文件夹）", Ui.Dim));

            if (pages > 1)
            {
                if (dialog.Page > 0) _rows.Add(Row.Item("上一页", (dialog.Page) + "/" + pages, "dlg:page:-1"));
                if (dialog.Page + 1 < pages) _rows.Add(Row.Item("下一页", (dialog.Page + 2) + "/" + pages, "dlg:page:1"));
            }

            _rows.Add(Row.Line());
            _rows.Add(Row.Item("就选这个文件夹", "", "dlg:pick"));
            _rows.Add(Row.Item("上一级", "", "dlg:up"));
            _rows.Add(Row.Hint("↑↓ 选择   Enter 进入 / 确认   Esc 取消"));
            _status = entries.Count + " 个子文件夹";
            _statusTone = Ui.Dim;
        }

        const int LogVisibleLines = 16;

        void BuildLogPage()
        {
            _rows.Add(Row.Title("运行日志"));

            int total = _logView.Count;
            int end = Math.Max(0, total - _logOffset);
            int start = Math.Max(0, end - LogVisibleLines);
            for (int i = 0; i < LogVisibleLines; i++)
            {
                int index = start + i;
                if (index < end) _rows.Add(Row.LogLine(_logView[index].Text, _logView[index].Tone));
                else _rows.Add(Row.LogLine("", Ui.Text));
            }

            if (_process != null) _rows.Add(Row.LogLine("游戏内按 F10 打开设置", Ui.Now));
            _rows.Add(Row.Hint("↑↓ 滚动   F2 导出   Esc 返回"));
            _status = total == 0 ? "还没有输出" : ((start + 1) + "-" + end + " / " + total);
            if (_logOffset > 0) _status += " ↑";
            _statusTone = _logOffset > 0 ? Ui.Later : Ui.Dim;
        }

        /// <summary>把新输出折行后追加到显示行，长行不再被截断。</summary>
        /// <summary>整理一行并追加到显示区。</summary>
        void AppendLogView(string line)
        {
            LogFormat.Append(line, Math.Max(20, Columns - 4), Ui.Text, Ui.Later, Ui.Error, Ui.Dim, _logView);
        }

        /// <summary>一键导出：把整理前的原始行（去掉 ANSI）写成一个带抬头的 txt。</summary>
        void ExportLog()
        {
            string dir = _larpRoot == null ? null : Path.Combine(_larpRoot, "logs");
            if (dir == null)
            {
                ShowMessage("导出日志", "还没找到 Larp 运行时，无法确定导出位置。");
                return;
            }

            if (_log.Count == 0)
            {
                ShowMessage("导出日志", "还没有任何输出。先启动一次游戏再来导出。");
                return;
            }

            try { Directory.CreateDirectory(dir); } catch { }

            string file = Path.Combine(dir, "launcher-" + DateTime.Now.ToString("yyyyMMdd-HHmmss") + ".log");
            var builder = new StringBuilder();
            builder.AppendLine("larp 启动器 v" + AppInfo.Version + " 日志导出");
            builder.AppendLine("时间     : " + DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss"));
            builder.AppendLine("兼容层   : " + (_larpRoot ?? "(未知)"));
            builder.AppendLine("游戏目录 : " + (_gameDir ?? "(未设置)"));
            builder.AppendLine("汉化     : " + AppInfo.Author + " / " + AppInfo.NetDiskText);
            builder.AppendLine(new string('-', 64));
            foreach (string raw in _log) builder.AppendLine(LogFormat.Strip(raw));

            try
            {
                File.WriteAllText(file, builder.ToString(), new UTF8Encoding(false));
            }
            catch (Exception ex)
            {
                ShowMessage("导出日志", "写入失败：" + ex.Message);
                return;
            }

            var dialog = new DialogPage();
            dialog.Mode = "export";
            dialog.Title = "导出日志";
            dialog.Body.Add("已导出 " + _log.Count + " 行：");
            dialog.Body.Add(file);
            dialog.Path = dir;
            OpenDialog(dialog);
        }

        void BuildAboutPage()
        {
            _rows.Add(Row.Title("关于"));
            _rows.Add(Row.Picture(Ui.RowH * 9));
            _rows.Add(Row.Line());
            _rows.Add(Row.Info("汉化 / 整合", AppInfo.Author));
            _rows.Add(Row.Info("资源网盘", AppInfo.NetDiskText));
            _rows.Add(Row.Info("上游项目", "git.larpcity.xyz/larpcity/larp"));
            _rows.Add(Row.Info("车库功能", "worldsmith by worldsmithh"));
            _rows.Add(Row.Info("许可", "GPL-3.0-or-later"));
            _rows.Add(Row.Info("版本", "v" + AppInfo.Version));
            _rows.Add(Row.Hint("本程序不含任何游戏文件   Esc 返回"));
            _status = "";
            _statusTone = Ui.Dim;
        }

        // ------------------------------------------------------------ 版本与更新

        // ------------------------------------------------------------ 显卡与线路

        TrackInfo CurrentTrack { get { return Tracks.ById(_trackId); } }

        /// <summary>
        /// 新线路始终安装在这份启动器旁边。单独指定的运行器只影响对应线路。
        /// </summary>
        string InstallBase()
        {
            return Paths.ExeDir;
        }

        /// <summary>
        /// 一条线路该落在哪个目录：
        ///   · 官方线优先用当前正在用的运行时（用户可能把它改名过，不能硬拼 Larp）
        ///   · 其它线用 &lt;基座&gt;\&lt;线路目录&gt;，不存在也算——安装/更新时负责创建
        /// </summary>
        string TrackRoot(TrackInfo track)
        {
            if (track == null) return null;
            // 只有当前正在用的线路就是官方线时才用 _larpRoot；否则会写进别人家的目录
            if (track.Id == "trainer") return null;
            if (track.Id == "morebetter")
            {
                string active = Paths.ReadConfig("morebetter_root");
                if (Paths.TrackIdentity(active) == "morebetter") return active;
            }
            string vodka = Paths.ReadConfig("vodka_root");
            if (track.Id == "vodka" && VodkaRuntime.Installed(vodka)) return vodka;
            string manual = Paths.ReadConfig("manual_root");
            if (Paths.TrackIdentity(manual) == track.Id) return manual;
            string local = Path.Combine(Paths.ExeDir, track.Folder);
            if (Paths.TrackIdentity(local) == track.Id) return local;
            foreach (string candidate in Paths.Nearby(Paths.ExeDir))
                if (Paths.TrackIdentity(candidate) == track.Id) return candidate;

            string baseDir = InstallBase();
            if (baseDir == null) return null;
            string target = Path.Combine(baseDir, track.Folder);
            if (Paths.IsLarpRoot(target) && Paths.TrackIdentity(target) != track.Id) return null;
            return target;
        }

        /// <summary>把 _larpRoot 指到当前线路的目录（存在才算）。</summary>
        void ApplyTrackRoot()
        {
            string baseDir = InstallBase();
            if (baseDir == null) return;
            TrackInfo track = CurrentTrack;
            string root = TrackRoot(track);
            _larpRoot = root != null && Paths.IsLarpRoot(root) ? root : null;
        }

        bool TrackInstalled(TrackInfo track)
        {
            string baseDir = InstallBase();
            if (baseDir == null) return false;
            string root = TrackRoot(track);
            return root != null && Paths.IsLarpRoot(root);
        }

        string TrackVersion(TrackInfo track)
        {
            string baseDir = InstallBase();
            if (baseDir == null) return "";
            string root = TrackRoot(track);
            if (root == null || !Paths.IsLarpRoot(root)) return "";
            if (track.Id == "morebetter")
            {
                string current = Updater.MoreBetterVersion(root);
                if (current.Length > 0) return current;
            }
            if (track.Id == VodkaRdnaRuntime.Id) return VodkaRdnaRuntime.Version(root);
            if (track.Id == VodkaContinuedRuntime.Id) return VodkaContinuedRuntime.Version(root);
            string channel;
            return Updater.CurrentVersion(root, out channel);
        }

        void SwitchTrack(TrackInfo track)
        {
            _trackId = track.Id;
            Paths.WriteConfig("track", track.Id);
            ApplyTrackRoot();
            if (_larpRoot != null) Paths.SaveLarpRoot(_larpRoot);
            _status = "线路：" + track.Name;
            _statusTone = Ui.Value;
            Rebuild();
        }


        /// <summary>装一条线路：测速 → 读该仓库 release → 从真实文件列表选包 → 下载 → 解压到自己的目录。</summary>

        /// <summary>修改器：worldsmith.dll 放进当前线路的 mods\。</summary>
        /// <summary>记录在 mods\worldsmith.tag 里的已装版本（DLL 本身没有版本资源）。</summary>
        static string ReadTrainerTag(string trackRoot)
        {
            if (string.IsNullOrEmpty(trackRoot)) return "";
            string tagFile = Path.Combine(trackRoot, "mods", "worldsmith.tag");
            try { return File.Exists(tagFile) ? File.ReadAllText(tagFile, Encoding.UTF8).Trim() : ""; }
            catch { return ""; }
        }

        /// <summary>当前线路的修改器版本，给界面显示。</summary>
        string TrainerTagForUi()
        {
            string root = _larpRoot;
            string tag = ReadTrainerTag(root);
            if (tag.Length == 0) return "";
            return tag;
        }

        /// <summary>修改器：worldsmith.dll 一次装进**所有已安装线路**的 mods\（三条线的加载器都认）。</summary>
        /// <summary>本地检查：每条已装线路的 worldsmith.dll 是否存在、是不是完整 PE。</summary>



        /// <summary>把 zip 解到目录；如果压缩包里带一层外壳（Larp/bin/larp.exe），把外壳去掉。</summary>
        static int ExtractSmart(string zipPath, string targetDir)
        {
            Directory.CreateDirectory(targetDir);
            int count = 0;
            using (var archive = System.IO.Compression.ZipFile.OpenRead(zipPath))
            {
                string prefix = "";
                foreach (var probe in archive.Entries)
                {
                    string name = probe.FullName.Replace('\\', '/');
                    if (name.EndsWith("bin/larp.exe", StringComparison.OrdinalIgnoreCase))
                    {
                        prefix = name.Substring(0, name.Length - "bin/larp.exe".Length);
                        break;
                    }
                }

                foreach (var entry in archive.Entries)
                {
                    if (entry.FullName.EndsWith("/", StringComparison.Ordinal)) continue;
                    string name = entry.FullName.Replace('\\', '/');
                    if (prefix.Length > 0)
                    {
                        if (!name.StartsWith(prefix, StringComparison.OrdinalIgnoreCase)) continue;
                        name = name.Substring(prefix.Length);
                    }
                    if (name.Length == 0) continue;

                    string destination = Path.GetFullPath(Path.Combine(targetDir, name.Replace('/', '\\')));
                    if (!destination.StartsWith(Path.GetFullPath(targetDir).TrimEnd('\\') + "\\", StringComparison.OrdinalIgnoreCase))
                        throw new InvalidDataException("ZIP 路径越界");
                    if (InputProfile.PreserveOnUpdate(name,destination)) continue;
                    Directory.CreateDirectory(Path.GetDirectoryName(destination));
                    entry.ExtractToFile(destination, true);
                    count++;
                }
            }
            return count;
        }

        /// <summary>一条上游：取最新一次发布 -> 按上游文件名下载 -> 覆盖到对应目录。</summary>
        string UpdateOne(TrackInfo track)
        {
            return UpdateOne(track, null);
        }

        string UpdateOne(TrackInfo track, Action<long, long> progress)
        {
            if (track.Id == VodkaContinuedRuntime.Id)
            {
                var release = VodkaContinuedRuntime.LatestStable(20000);
                string result = VodkaContinuedRuntime.Install(TrackRoot(track), release, progress);
                CurrentUpstreamTag = release.Tag;
                CurrentUpstreamCommit = "";
                return result;
            }
            if (track.Id == "vodka")
            {
                var release = VodkaRuntime.Latest(null, 15000);
                string result = VodkaRuntime.Install(TrackRoot(track), release, progress);
                CurrentUpstreamTag = release.Tag;
                CurrentUpstreamCommit = "";
                return result;
            }
            if (track.Id == "victory")
            {
                VictoryRuntime.Engine engine = VictoryRuntime.Install(TrackRoot(track), progress);
                CurrentUpstreamTag = engine.Tag;
                CurrentUpstreamCommit = "";
                return "VIctory Bogdy 引擎 " + engine.Tag + " 已安装（游戏内 F10 设置 / F9 性能面板）";
            }
            if (track.Id == "lowvram") throw new IOException("Delusion 2 需要单独安装，请在线路页打开独立安装向导。");
            Endpoint best = Updater.RouteFor(track.Repo);
            if (best == null) throw new InvalidOperationException("所有下载源都不可达");

            List<UpstreamRelease> releases = Updater.FetchReleases(track.Repo, best, 20000);
            UpstreamRelease newest = Updater.Newest(releases);
            if (newest == null) throw new InvalidOperationException("没有拿到发行版");
            CurrentUpstreamTag = newest.Tag;
            CurrentUpstreamCommit = Updater.ReleaseCommit(best, track.Repo, newest.Tag, 20000);

            List<string> names = track.Id == "trainer" || newest.AllAssets.Count > 0 ? newest.AllAssets : Updater.FetchAssetNames(best, track.Repo, newest.Tag, 20000);
            if (track.Id != "trainer" && !TrackInstalled(track))
                names.RemoveAll(n => n.IndexOf("update", StringComparison.OrdinalIgnoreCase) >= 0 || n.IndexOf("patch", StringComparison.OrdinalIgnoreCase) >= 0);
            if (TrackInstalled(track) && Updater.IsDowngrade(track, TrackVersion(track), newest.Tag))
                throw new IOException("本地版本高于当前稳定版，已保留本地版本。");
            string asset = track.Id == "morebetter" ? MoreBetterZh.FullArchive(newest)
                : Tracks.PickFor(track, names, _gpu == null ? 0 : _gpu.MemoryMb, TrackInstalled(track));
            if (asset == null) throw new InvalidOperationException("这个 release 里没有可用的包");

            newest.AssetName = asset;
            string file = Path.Combine(Path.GetTempPath(), Guid.NewGuid().ToString("N") + "-" + Path.GetFileName(asset));
            try
            {
                Updater.DownloadTrack(best, newest, file, progress);

                if (track.Id == "trainer")
                {
                    Updater.VerifyPe(file);
                    // 外置数据与 DLL 版本无关（2026.12.09.2 + 热修数据实机验证通过），
                    // 换 DLL 时不要顺手删掉它，否则用户会莫名回到"列表为空"。
                    int copied = 0;
                    foreach (TrackInfo other in Tracks.All)
                    {
                        if (other.Id == "trainer") continue;
                        string root = TrackRoot(other);
                        if (root == null || !Paths.IsLarpRoot(root)) continue;
                        string mods = Path.Combine(root, "mods");
                        Directory.CreateDirectory(mods);
                        File.Copy(file, Menyoo.WorldSmithPath(mods), true);
                        File.WriteAllText(Path.Combine(mods, "worldsmith.tag"), newest.Tag, new UTF8Encoding(false));
                        copied++;
                    }
                    EnsureWorldSmith();
                    return "修改器 " + newest.Tag + " → " + copied + " 条线路";
                }

                string target = TrackRoot(track);
                // 0.8 uses a new native launcher and cache. Keep the old localized 0.7 installation intact.
                bool separate = track.Id == "morebetter" && TrackInstalled(track)
                    && !TrackVersion(track).StartsWith("v0.8.", StringComparison.OrdinalIgnoreCase);
                if (separate) target = Path.Combine(InstallBase(), "Larp-MoreBetter-" + newest.Tag.TrimStart('v'));
                if (target == null) throw new InvalidOperationException("找不到安装位置");
                if (separate && Directory.Exists(target))
                    throw new IOException("独立目录已存在，请在路径设置中选择该版本 " + target);
                int count;
                if (!Paths.IsLarpRoot(target))
                {
                    if (Directory.Exists(target)) throw new InvalidOperationException("安装目录已存在但不完整，请先备份并移走：" + target);
                    string staging = target + ".install-" + Guid.NewGuid().ToString("N");
                    try {
                        count = ExtractSmart(file, staging);
                        if (!Paths.IsLarpRoot(staging)) throw new InvalidOperationException("发行包缺少 bin/larp.exe");
                        File.WriteAllText(Path.Combine(staging, ".gbt-track"), track.Id);
                        Paths.SaveGameDir(staging, _gameDir);
                        Directory.Move(staging, target);
                    } finally { if (Directory.Exists(staging)) Directory.Delete(staging, true); }
                }
                else
                {
                    count = ExtractSmart(file, target);
                    GarageAddon.Sync(target);
                    File.WriteAllText(Path.Combine(target, ".gbt-track"), track.Id);
                }
                if (separate && !Paths.WriteConfig("morebetter_root", target))
                    throw new IOException("已安装新版，请在路径设置中选择 " + target);
                return track.Name + " " + newest.Tag + " → " + count + " 个文件";
            }
            finally { try { File.Delete(file); } catch { } }
        }



        /// <summary>测速 + 拉 atom + 比对版本，全在后台线程，完成后回主线程刷新。</summary>

        /// <summary>下载 UPDATE 包并覆盖（不碰 cache/data/zh-cn）。</summary>

        void StartApplyUpdate()
        {
            _updateBusy = true;
            _updateNote = "正在下载…";
            _dialog = null;
            Rebuild();

            string root = _larpRoot;
            Endpoint endpoint = _bestEndpoint;
            UpstreamRelease target = _latest;
            var worker = new System.Threading.Thread(delegate()
            {
                string result;
                int lastPercent = -1;
                try
                {
                    // 文件名一律来自 release 的真实文件列表，绝不拼
                    bool confident = Updater.ResolveUpdateAsset(endpoint, target, target.Amd, target.Linux, 20000);
                    if (!confident || target.AssetName == null)
                        throw new InvalidOperationException("无法自动确定要下载哪个文件。\n请在「选择更新包」里手动挑一个。");

                    int status = Updater.HeadStatus(endpoint, target.UpdateUrl, 30000);
                    if (status != 200)
                        throw new InvalidOperationException("下载地址不可用（HTTP " + status + "）：\n" + target.UpdateUrl);

                    string file = Path.Combine(root, "update", target.AssetName);
                    Updater.DownloadTrack(endpoint, target, file, delegate(long done, long total)
                    {
                        if (total <= 0) return;
                        int percent = (int)(done * 100 / total);
                        if (percent == lastPercent) return;
                        lastPercent = percent;
                        BeginInvoke(new Action(delegate()
                        {
                            _updateNote = "正在下载 " + percent + "%";
                            Rebuild();
                        }));
                    });

                    result = "已下载 " + Math.Round(new FileInfo(file).Length / 1048576.0, 1) + " MB\n";
                    result += Updater.ApplyZip(file, root);
                    try { File.Delete(file); } catch { }
                    string afterChannel;
                    string after = Updater.CurrentVersion(root, out afterChannel);
                    result += "\n\n当前运行时：" + after + " " + afterChannel;
                }
                catch (Exception ex)
                {
                    result = "更新失败：" + ex.Message;
                }

                BeginInvoke(new Action(delegate()
                {
                    _updateBusy = false;
                    _updateNote = "更新结束";
                    _latest = null;
                    Rebuild();
                    ShowResult("更新", result);
                }));
            });
            worker.IsBackground = true;
            worker.Start();
        }

        void ClampCursor()
        {
            var items = new List<int>();
            for (int i = 0; i < _rows.Count; i++)
            {
                if (_rows[i].Kind == RowKind.Item) items.Add(i);
            }
            if (items.Count == 0) { _cursor = -1; return; }
            if (!items.Contains(_cursor)) _cursor = items[0];
        }

        List<int> ItemIndices()
        {
            var items = new List<int>();
            for (int i = 0; i < _rows.Count; i++)
            {
                if (_rows[i].Kind == RowKind.Item) items.Add(i);
            }
            return items;
        }

        // ------------------------------------------------------------ 绘制

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.SmoothingMode = SmoothingMode.None;
            g.InterpolationMode = InterpolationMode.NearestNeighbor;
            g.PixelOffsetMode = PixelOffsetMode.Half;

            using (var back = new SolidBrush(Ui.Background)) g.FillRectangle(back, ClientRectangle);

            int width = ClientSize.Width;
            int one = Math.Max(1, Ui.Px(Ui.Border));
            using (var border = new SolidBrush(Ui.BorderColor))
            {
                g.FillRectangle(border, 0, 0, width, one);
                g.FillRectangle(border, 0, ClientSize.Height - one, width, one);
                g.FillRectangle(border, 0, 0, one, ClientSize.Height);
                g.FillRectangle(border, width - one, 0, one, ClientSize.Height);
            }

            for (int i = 0; i < _rows.Count && i < _rects.Count; i++)
            {
                var rect = new Rectangle(0, _rects[i].Y, width, _rects[i].Height);
                DrawRow(g, _rows[i], rect);
            }
        }

        void DrawRow(Graphics g, Row row, Rectangle rect)
        {
            switch (row.Kind)
            {
                case RowKind.Title:
                    FillBand(g, Ui.TitleBand, rect.X + Ui.Px(Ui.Border), rect.Y, rect.Width - 2 * Ui.Px(Ui.Border), rect.Height);
                    DrawText(g, row.Label, Ui.Px(Ui.Margin) + Ui.Px(2 * Ui.CellW), rect, Ui.Heading);
                    DrawCloseBox(g, rect);
                    break;

                case RowKind.Info:
                    DrawText(g, row.Label, Ui.Px(Ui.Margin) + Ui.Px(2 * Ui.CellW), rect, Ui.Dim);
                    DrawText(g, row.Value, Ui.Px(Ui.Margin) + Ui.Px(20 * Ui.CellW), rect, Ui.Value);
                    break;

                case RowKind.Item:
                {
                    bool selected = _rows.IndexOf(row) == _cursor;
                    if (selected)
                    {
                        FillBand(g, Ui.SelectedBand,
                            rect.X + Ui.Px(Ui.Margin / 2),
                            rect.Y,
                            rect.Width - Ui.Px(Ui.Margin),
                            rect.Height);
                    }
                    DrawText(g, row.Label, Ui.Px(Ui.Margin) + Ui.Px(2 * Ui.CellW), rect,
                        selected ? Ui.Heading : Ui.Text);
                    if (row.Value.Length > 0)
                    {
                        string value = Glyphs.Fit(row.Value, Columns - 6);
                        Color tone = selected ? Ui.Text : Ui.Dim;
                        DrawText(g, value, RightAlignedX(value, tone), rect, tone);
                    }
                    break;
                }

                case RowKind.Rule:
                    using (var brush = new SolidBrush(Ui.RuleColor))
                    {
                        g.FillRectangle(brush,
                            Ui.Px(Ui.Margin),
                            rect.Y + rect.Height / 2,
                            rect.Width - Ui.Px(2 * Ui.Margin),
                            Math.Max(1, Ui.Px(1)));
                    }
                    break;

                case RowKind.Hint:
                {
                    // 键位提示和右侧状态共用一行：先给状态留位置，提示再按剩余宽度截断，避免叠字
                    string status = Glyphs.Fit(_status, Columns - 8);
                    int statusCells = status.Length > 0 ? Glyphs.Cells(status) : 0;
                    int reserved = statusCells > 0 ? statusCells + 3 : 0;
                    int hintCells = Math.Max(8, Columns - 4 - reserved);

                    DrawText(g, Glyphs.Fit(row.Label, hintCells),
                        Ui.Px(Ui.Margin) + Ui.Px(2 * Ui.CellW), rect, Ui.Dim);

                    if (statusCells > 0)
                    {
                        DrawText(g, status, RightAlignedX(status, _statusTone), rect, _statusTone);
                    }
                    break;
                }

                case RowKind.TextLine:
                    if (row.Label.Length > 0)
                    {
                        DrawText(g, Glyphs.Fit(row.Label, Columns - 4),
                            Ui.Px(Ui.Margin) + Ui.Px(2 * Ui.CellW), rect, row.Tone);
                    }
                    break;

                case RowKind.Image:
                    DrawQr(g, rect);
                    break;
            }
        }

        void DrawCloseBox(Graphics g, Rectangle titleRect)
        {
            // 画的位置必须就是可点的位置：之前这里往左偏了 3 格，看到 ✕ 却点不到
            int glyph = Ui.Px(10);
            int x = _closeBox.X + (_closeBox.Width - glyph) / 2;
            DrawText(g, "X", x, titleRect, _closeHover ? Ui.Heading : Ui.Dim);
        }

        void DrawQr(Graphics g, Rectangle rect)
        {
            if (_qr == null)
            {
                try
                {
                    using (Stream stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("GBTGameQr"))
                    {
                        if (stream != null) using (Image image = Image.FromStream(stream)) _qr = new Bitmap(image);
                    }
                }
                catch { }
            }
            if (_qr == null) return;

            int side = Math.Min(rect.Height - Ui.Px(Ui.Margin), rect.Width - Ui.Px(2 * Ui.Margin));
            side = Math.Max(Ui.Px(64), side);
            int x = rect.X + (rect.Width - side) / 2;
            int y = rect.Y + (rect.Height - side) / 2;
            using (var card = new SolidBrush(Color.White)) g.FillRectangle(card, x, y, side, side);
            g.InterpolationMode = InterpolationMode.HighQualityBicubic;
            g.DrawImage(_qr, new Rectangle(x, y, side, side));
            g.InterpolationMode = InterpolationMode.NearestNeighbor;
        }

        void FillBand(Graphics g, Color color, int x, int y, int width, int height)
        {
            using (var brush = new SolidBrush(color)) g.FillRectangle(brush, x, y, width, height);
        }

        /// <summary>文字在行内垂直居中：与上游 (行高 - 字形高) / 2 一致。</summary>
        void DrawText(Graphics g, string text, int x, Rectangle rect, Color color)
        {
            if (string.IsNullOrEmpty(text)) return;
            Bitmap bitmap = TextCache.Render(text, color);
            int padLeft;
            int padRight;
            TextCache.Padding(text, color, out padLeft, out padRight);
            int y = rect.Y + (rect.Height - bitmap.Height) / 2;
            // 左边缘贴格线；右对齐的那一侧由调用方用 RightEdgeOffset 补
            g.DrawImageUnscaled(bitmap, x - padLeft, y);
        }

        /// <summary>
        /// 右对齐时用：让墨迹右边缘正好落在右边距那条线上（与文字以中文还是英文结尾无关）。
        /// DrawText 会把位图左移 padLeft，所以这里把两边留白一起补掉。
        /// </summary>
        int RightAlignedX(string text, Color color)
        {
            int padLeft;
            int padRight;
            TextCache.Padding(text, color, out padLeft, out padRight);
            Bitmap bitmap = TextCache.Render(text, color);
            int rightEdge = Ui.Px(Ui.Margin + (Columns - 2) * Ui.CellW);
            return rightEdge - bitmap.Width + 1 + padRight + padLeft;
        }

        // ------------------------------------------------------------ 输入

        protected override void OnMouseMove(MouseEventArgs e)
        {
            base.OnMouseMove(e);

            if (_draggingTitle && (e.Button & MouseButtons.Left) != 0)
            {
                Point delta = new Point(e.X - _dragStart.X, e.Y - _dragStart.Y);
                Location = new Point(Location.X + delta.X, Location.Y + delta.Y);
                return;
            }

            bool overClose = _closeBox.Contains(e.Location);
            if (overClose != _closeHover) { _closeHover = overClose; Invalidate(); }

            if (_page != Page.Main) return;
            int index = HitItem(e.Location);
            if (index >= 0 && index != _cursor)
            {
                _cursor = index;
                Rebuild();
            }
        }

        protected override void OnMouseDown(MouseEventArgs e)
        {
            base.OnMouseDown(e);
            if (e.Button != MouseButtons.Left) return;

            if (_closeBox.Contains(e.Location)) { RequestClose(); return; }

            if (e.Y < Ui.Px(Ui.Border) + Ui.Px(Ui.TitleH))
            {
                _draggingTitle = true;
                _dragStart = e.Location;
                return;
            }

            // 按下即执行：不再等抬起，避免"按下/抬起"没配上导致点了没反应
            int index = HitItem(e.Location);
            if (index < 0) return;

            _cursor = index;
            Activate(_rows[index].Action);
        }

        protected override void OnMouseUp(MouseEventArgs e)
        {
            base.OnMouseUp(e);
            _draggingTitle = false;
        }

        protected override void OnMouseLeave(EventArgs e)
        {
            base.OnMouseLeave(e);
            _draggingTitle = false;
        }

        int HitItem(Point point)
        {
            for (int i = 0; i < _rows.Count && i < _rects.Count; i++)
            {
                if (_rows[i].Kind != RowKind.Item) continue;
                if (_rects[i].Contains(point)) return i;
            }
            return -1;
        }

        protected override bool ProcessCmdKey(ref Message msg, Keys keyData)
        {
            switch (keyData)
            {
                case Keys.Escape:
                    if (_packageBusy) return true;
                    if (_dialog != null) { CloseDialog(); return true; }
                    if (_page == Page.Main) RequestClose();
                    else { _page = Page.Main; Rebuild(); }
                    return true;

                case Keys.Up:
                    MoveCursor(-1);
                    return true;

                case Keys.Down:
                    MoveCursor(1);
                    return true;

                case Keys.F2:
                    ExportLog();
                    return true;

                case Keys.PageUp:
                    ScrollLog(LogVisibleLines);
                    return true;

                case Keys.PageDown:
                    ScrollLog(-LogVisibleLines);
                    return true;

                case Keys.Home:
                    ScrollLog(int.MaxValue);
                    return true;

                case Keys.End:
                    ScrollLog(int.MinValue);
                    return true;

                case Keys.Enter:
                case Keys.Space:
                    if (_cursor >= 0 && _cursor < _rows.Count && _rows[_cursor].Kind == RowKind.Item)
                        Activate(_rows[_cursor].Action);
                    return true;
            }
            return base.ProcessCmdKey(ref msg, keyData);
        }

        /// <summary>日志滚动：正数往上翻，负数往下翻。</summary>
        void ScrollLog(int delta)
        {
            if (_page != Page.Log) return;
            if (delta == int.MaxValue) _logOffset = Math.Max(0, _logView.Count - 1);
            else if (delta == int.MinValue) _logOffset = 0;
            else _logOffset = Math.Max(0, Math.Min(Math.Max(0, _logView.Count - 1), _logOffset + delta));
            Rebuild();
        }

        protected override void OnMouseWheel(MouseEventArgs e)
        {
            base.OnMouseWheel(e);
            if (_page == Page.Log && _dialog == null)
            {
                ScrollLog(e.Delta > 0 ? 3 : -3);
            }
        }

        void MoveCursor(int direction)
        {
            if (_page == Page.Log)
            {
                ScrollLog(direction);
                return;
            }

            List<int> items = ItemIndices();
            if (items.Count == 0) return;
            int at = items.IndexOf(_cursor);
            at = (at + direction + items.Count) % items.Count;
            _cursor = items[at];
            Rebuild();
        }

        bool SetConsoleMode(bool seriesS)
        {
            if (!Paths.WriteConfig("console", Paths.ConsoleName(seriesS), _consoleConfigFile))
            {
                ShowMessage("无法保存主机模拟设置", "请检查配置文件的写入权限，然后重试。\n" + _consoleConfigFile);
                return false;
            }
            _seriesS = seriesS;
            return true;
        }

        void Activate(string action)
        {
            if (action.StartsWith("dlg:", StringComparison.OrdinalIgnoreCase))
            {
                ActivateDialog(action.Substring(4));
                return;
            }

            // 启动行：直接按那条线路启动
            if (action.StartsWith("launch:", StringComparison.OrdinalIgnoreCase))
            {
                LaunchAnyway(action.Substring("launch:".Length));
                return;
            }

            if (action == "series")
            {
                if (SetConsoleMode(!_seriesS)) Rebuild();
                return;
            }

            switch (action)
            {
                case "launch-x":
                case "launch-s":
                    if (SetConsoleMode(action == "launch-s")) LaunchTrack(_trackId);
                    break;
                case "launch-legacy":
                    if (_process != null)
                    {
                        ShowMessage("游戏已经在运行", "同一个 Larp 目录同时只能跑一个实例。\n等当前这个退出，或者先关掉游戏窗口。");
                        break;
                    }
                    Launch(_seriesS);
                    break;
                case "auto-path": Paths.WriteConfig("manual_game", ""); Paths.WriteConfig("manual_root", ""); _larpRoot = null; Detect(); Rebuild(); break;
                case "save-dir": ChooseSaveDirectory(_larpRoot); break;
                case "choose": OpenFolder("game"); break;
                case "relocate": OpenFolder("larp"); break;
                case "heap": ShowHeapDialog(); break;
                case "defender": ShowDefenderDialog(); break;
                case "log": _page = Page.Log; Rebuild(); break;
                case "export": ExportLog(); break;
                case "launcher-update":
                    if (_process != null || _updateBusy) { ShowMessage("启动器更新", "请等待运行中的任务或游戏结束。"); break; }
                    if (_launcherOffer != null) OfferLauncherUpdate(); else CheckLauncherSelfUpdate(true);
                    break;
                case "input":
                    if (_process != null || _updateBusy) { ShowMessage("按键设置","请先关闭游戏或等待更新完成。"); break; }
                    var input = new DialogPage { Mode="input-tracks", Title="按键设置 · 选择线路" };
                    foreach (var track in Tracks.All) if(track.Id!="trainer" && TrackInstalled(track)) input.Items.Add(track.Id);
                    if(input.Items.Count==0) input.Body.Add("请先安装一条游戏线路。");
                    OpenDialog(input);
                    break;
                case "menyoo": ChooseMenyooTrack(); break;
                case "trainer": TrainerCommand(); break;
                case "trainer-hotfix": TrainerHotfixCommand(); break;
                case "docs": Shell(AppInfo.DocsUrl); break;
                case "about": _page = Page.About; Rebuild(); break;
            }
        }

        // ------------------------------------------------------------ 面板内对话框

        void OpenDialog(DialogPage dialog)
        {
            _dialog = dialog;

            _previousDialog = null;
            if (_returnPage == Page.Main) _returnPage = _page;
            _cursor = -1;
            Rebuild();
        }

        void CloseDialog()
        {
            if (_previousDialog != null)
            {
                _dialog = _previousDialog;
                _previousDialog = null;
                _cursor = -1;
                Rebuild();
                return;
            }
            _dialog = null;
            _page = _returnPage;
            Rebuild();
        }

        void ShowMessage(string title, string body)
        {
            var dialog = new DialogPage();
            dialog.Mode = "message";
            dialog.Title = title;
            foreach (string line in body.Replace("\r\n", "\n").Split('\n'))
            {
                if (line.Length > 0) dialog.Body.Add(line);
            }

            _previousDialog = _dialog;
            _dialog = dialog;
            _cursor = -1;
            Rebuild();
        }

        /// <summary>先画一页"处理中"，让用户知道窗口还活着（UAC 可能要等一会儿）。</summary>
        void ShowBusy(string title, string body)
        {
            var dialog = new DialogPage();
            dialog.Mode = "message";
            dialog.Title = title;
            dialog.Body.Add(body);
            _previousDialog = null;
            _dialog = dialog;
            _cursor = -1;
            Rebuild();
            Application.DoEvents();
        }

        /// <summary>显示结果页；Esc 直接关掉这一页（不回到"处理中"）。</summary>
        void ShowResult(string title, string body)
        {
            var dialog = new DialogPage();
            dialog.Mode = "message";
            dialog.Title = title;
            foreach (string line in body.Replace("\r\n", "\n").Split('\n'))
            {
                if (line.Length > 0) dialog.Body.Add(line);
            }
            _previousDialog = null;
            _dialog = dialog;
            _cursor = -1;
            Rebuild();
        }

        /// <summary>提权后的独立进程用：不开主菜单，直接显示一页结果。</summary>
        public void ShowResultPage(string title, string body)
        {
            if (_larpRoot == null) _larpRoot = Paths.FindLarpRoot();
            ShowResult(title, body);
        }

        void ShowHeapDialog()
        {
            if (_larpRoot == null) { ShowMessage("修复 NVIDIA 着色器堆", "还没找到 Larp 运行时（bin 目录里的 larp.exe）。"); return; }
            var dialog = new DialogPage();
            dialog.Mode = "heap";
            dialog.Title = "修复 NVIDIA 着色器堆";
            dialog.Body.Add("着色器堆是驱动给已编译着色器分配的内存，默认 512 MiB 时游戏可能因设备移除而闪退。");
            dialog.Body.Add("改完在游戏下次启动时生效，需要管理员权限。");
            OpenDialog(dialog);
        }

        void ShowDefenderDialog()
        {
            if (_larpRoot == null) { ShowMessage("Defender 白名单", "还没找到 Larp 运行时（bin 目录里的 larp.exe）。"); return; }
            var dialog = new DialogPage();
            dialog.Mode = "defender";
            dialog.Title = "Defender 白名单";
            dialog.Body.Add("把 cache 里的 pipelines 目录加进 Windows Defender 排除项，首次编译会明显更快。");
            dialog.Body.Add("里面只有编译后的着色器数据，不含程序。需要管理员权限。");
            OpenDialog(dialog);
        }

        void ActivateDialog(string code)
        {
            if (_dialog == null) return;

            if (code == "dx12-continue" && _dialog.Mode == "dx12-launch")
            {
                string trackId = _dialog.Purpose;
                CloseDialog();
                LaunchAnyway(trackId, true);
                return;
            }
            if (code == "launcher-install") { ApplyLauncherUpdate(); return; }
            if (code.StartsWith("input-track:")) {
                var track=Tracks.ById(code.Substring("input-track:".Length));
                if(!TrackInstalled(track)) { ShowMessage("按键设置","线路已移动。");return; }
                try { using(var editor=new BindingEditor(TrackRoot(track),track.Project)) editor.ShowDialog(this); }
                catch(Exception ex) { ShowMessage("按键设置",ex.Message); }
                return;
            }
            if (code == "garage-sync") {
                try {
                    int n=GarageAddon.Sync(TrackRoot(Tracks.ById(_dialog.Purpose)));
                    ShowResult("我的车库",n==0?"请先安装 Menyoo 单人版。":"车库插件已同步。请使用 Menyoo 3.6.1+，打开「插件 → 我的车库」。");
                } catch(Exception ex) {ShowMessage("车库插件",ex.Message);}
                return;
            }
            if (code == "menyoo-back") { ChooseMenyooTrack(); return; }
            if (code.StartsWith("menyoo-track:")) { MenyooOptions(code.Substring("menyoo-track:".Length)); return; }
            if (code.StartsWith("menyoo-")) { ChangeMenyoo(code.Substring("menyoo-".Length), _dialog.Purpose); return; }
            if (code == "cancel" || code == "ok") { CloseDialog(); return; }

            if (code.StartsWith("page:", StringComparison.OrdinalIgnoreCase))
            {
                int delta;
                if (_dialog.Mode == "folder" && int.TryParse(code.Substring(5), out delta))
                {
                    _dialog.Page += delta;
                    _cursor = -1;
                    Rebuild();
                }
                return;
            }

            if (code == "reveal")
            {
                try { Process.Start("explorer.exe", "/select,\"" + Path.Combine(_dialog.Path, "") + "\""); } catch { }
                return;
            }

            if (code.StartsWith("asset:", StringComparison.Ordinal))
            {
                int index;
                if (int.TryParse(code.Substring("asset:".Length), out index)
                    && _dialog != null && index >= 0 && index < _dialog.Items.Count)
                {
                    _latest.AssetName = _dialog.Items[index];
                    _dialog = null;
                    StartApplyUpdate();
                }
                return;
            }

            if (code == "trainer-yes") { RunTrainerInstall("正在安装修改器…"); return; }
            if (code == "hotfix-yes") { ApplyTrainerHotfix(); return; }
            if (code == "hotfix-undo-yes")
            {
                _dialog = null;
                Rebuild();
                RemoveTrainerHotfix();
                ShowResult("修改器修复", "已撤销");
                return;
            }
            if (code == "updates-skip")
            {
                string pending = _pendingLaunchTrack;
                _dialog = null;
                Rebuild();
                if (pending != null) LaunchTrack(pending);
                return;
            }
            if (code == "updates-all")
            {
                string pending = _pendingLaunchTrack;
                _dialog = null;
                Rebuild();
                UpdateThenLaunch(pending);
                return;
            }

            if (code == "apply") { StartApplyUpdate(); return; }
            if (code == "up") { FolderUp(); return; }
            if (code == "pick") { FolderPick(); return; }
            if (code.StartsWith("dir:", StringComparison.OrdinalIgnoreCase))
            {
                int index;
                if (int.TryParse(code.Substring(4), out index)) FolderEnter(index);
                return;
            }

            if (code.StartsWith("heap:", StringComparison.OrdinalIgnoreCase))
            {
                int mb;
                if (!int.TryParse(code.Substring(5), out mb)) return;
                if (!Elevation.IsAdmin()) { RequestElevation("nvheap", mb, false); return; }
                ExecuteHeap(mb);
                return;
            }

            if (code == "def:add" || code == "def:remove")
            {
                bool add = code == "def:add";
                if (!Elevation.IsAdmin()) { RequestElevation("defender", 0, add); return; }
                ExecuteDefender(add);
                return;
            }
        }

        /// <summary>需要管理员权限：重新拉起自己（带 --task），当前窗口关掉。</summary>
        /// <summary>
        /// 需要管理员权限的步骤：拉起一个**无界面**的自身副本（--task --quiet），它做完写结果文件就退出，
        /// 这里读回结果显示。这样不会出现第二个可见窗口（之前就是在这里"套娃"的）。
        /// </summary>
        void RequestElevation(string task, int mb, bool add)
        {
            string title = task == "nvheap" ? "修复 NVIDIA 着色器堆" : "Defender 白名单";
            string resultFile = Path.Combine(Path.GetTempPath(), "larp-elevated.txt");
            try { if (File.Exists(resultFile)) File.Delete(resultFile); } catch { }

            string arguments = "--task " + task + " --quiet --result \"" + resultFile + "\""
                + " --root \"" + (_larpRoot ?? "") + "\""
                + (task == "nvheap" ? " --mb " + mb : (add ? " --add" : " --remove"));

            ShowBusy(title, "正在请求管理员权限，请在系统弹窗里选择「是」。");

            try
            {
                var psi = new ProcessStartInfo(Application.ExecutablePath, arguments);
                psi.UseShellExecute = true;
                psi.Verb = "runas";
                using (Process process = Process.Start(psi))
                {
                    if (process != null) process.WaitForExit();
                }
            }
            catch
            {
                ShowResult(title, "已取消：没有取得管理员权限。\n可以右键本程序，选择「以管理员身份运行」再做这一步。");
                return;
            }

            string text;
            try
            {
                text = File.Exists(resultFile) ? File.ReadAllText(resultFile, Encoding.UTF8) : "（没有收到结果）";
            }
            catch (Exception ex) { text = ex.Message; }
            ShowResult(title, text.Trim());
        }

        /// <summary>提权后的子进程用：直接执行任务，结果用面板消息显示。</summary>
        public void RunTask(string task, int mb, bool add)
        {
            _pendingTask = task;
            _pendingMb = mb;
            _pendingAdd = add;
        }

        void ExecutePendingTask()
        {
            if (_pendingTask == null) return;
            if (_larpRoot == null) _larpRoot = Paths.FindLarpRoot();
            if (_pendingTask == "nvheap") { if (_pendingMb > 0) ExecuteHeap(_pendingMb); else ShowHeapDialog(); }
            else if (_pendingTask == "defender") ExecuteDefender(_pendingAdd);
            _pendingTask = null;
        }

        void ExecuteHeap(int mb)
        {
            ShowBusy("修复 NVIDIA 着色器堆", "正在设置着色器堆，请稍候…");
            ShowResult("修复 NVIDIA 着色器堆", RunHeapCore(_larpRoot, mb));
        }

        /// <summary>真正设置着色器堆，返回给界面显示的文字（父窗口与提权子进程共用）。</summary>
        internal static string RunHeapCore(string root, int mb)
        {
            if (root == null || !Paths.IsLarpRoot(root)) return "找不到 Larp 运行时。";

            var psi = new ProcessStartInfo(Paths.RuntimeExe(root), VodkaRuntime.Installed(root) || VodkaContinuedRuntime.Installed(root) ? "nvprofile" : "nv-profile --mb " + mb);
            psi.WorkingDirectory = root;
            psi.UseShellExecute = false;
            psi.CreateNoWindow = true;
            psi.RedirectStandardOutput = true;
            psi.RedirectStandardError = true;

            string output = "";
            int code = -1;
            try
            {
                using (Process process = Process.Start(psi))
                {
                    output = (process.StandardOutput.ReadToEnd() + process.StandardError.ReadToEnd()).Trim();
                    process.WaitForExit();
                    code = process.ExitCode;
                }
            }
            catch (Exception ex) { output = ex.Message; }

            string head = code == 0
                ? "已请求 " + mb + " MiB，游戏下次启动生效。"
                : "设置失败（退出码 " + code + "）。请确认是 NVIDIA 显卡且驱动为最新。";
            return output.Length > 0 ? head + "\n\n" + output : head;
        }

        void ExecuteDefender(bool add)
        {
            ShowBusy("Defender 白名单", add ? "正在添加排除项…" : "正在移除排除项…");
            ShowResult("Defender 白名单", RunDefenderCore(_larpRoot, add));
        }

        /// <summary>真正增删 Defender 排除项，返回文字。</summary>
        internal static string RunDefenderCore(string root, bool add)
        {
            string pipelines = root == null ? "" : Path.Combine(root, "cache", "pipelines");
            string custom = Environment.GetEnvironmentVariable("LARP_PIPELINE_CACHE_DIR");
            if (!string.IsNullOrEmpty(custom)) pipelines = custom;

            string verb = add ? "Add-MpPreference" : "Remove-MpPreference";
            string script = verb + " -ExclusionPath '" + pipelines.Replace("'", "''") + "'";

            var psi = new ProcessStartInfo("powershell.exe",
                "-NoProfile -NonInteractive -ExecutionPolicy Bypass -Command \"" + script + "\"");
            psi.UseShellExecute = false;
            psi.CreateNoWindow = true;
            psi.RedirectStandardOutput = true;
            psi.RedirectStandardError = true;

            string output = "";
            int code = -1;
            try
            {
                using (Process process = Process.Start(psi))
                {
                    output = (process.StandardOutput.ReadToEnd() + process.StandardError.ReadToEnd()).Trim();
                    process.WaitForExit();
                    code = process.ExitCode;
                }
            }
            catch (Exception ex) { output = ex.Message; }

            string head = code == 0
                ? (add ? "已添加排除项：\n" + pipelines : "已移除排除项：\n" + pipelines)
                : "操作失败（退出码 " + code + "）。";
            return output.Length > 0 ? head + "\n\n" + output : head;
        }

        // ------------------------------------------------------------ 文件夹浏览器

        static List<string> FolderEntries(string path)
        {
            var list = new List<string>();
            try
            {
                string[] dirs = Directory.GetDirectories(path);
                Array.Sort(dirs, StringComparer.OrdinalIgnoreCase);
                list.AddRange(dirs);
            }
            catch { }
            return list;
        }

        void OpenFolder(string purpose)
        {
            using (var picker = new FolderBrowserDialog())
            {
                picker.Description = purpose == "game" ? "选择游戏本体目录" : "选择当前线路运行时目录";
                picker.ShowNewFolderButton = false;
                picker.SelectedPath = (purpose == "game" ? _gameDir : _larpRoot) ?? Paths.ExeDir;
                if (picker.ShowDialog(this) != DialogResult.OK) return;
                string path = picker.SelectedPath;
                if (purpose == "game")
                {
                    if (!Paths.HasGame(path)) { ShowMessage("路径无效", "找不到 " + AppInfo.GameExe); return; }
                    Paths.WriteConfig("manual_game", path);
                    Paths.SaveGameDir(_larpRoot, path);
                    _gameDir = path;
                }
                else
                {
                    if (!Paths.IsLarpRoot(path)) { ShowMessage("路径无效", "找不到 bin/larp.exe 或 vodka.exe"); return; }
                    string id = Paths.TrackIdentity(path);
                    if (id == null)
                    {
                        if (MessageBox.Show(this, "无法识别上游。确认此目录属于 " + CurrentTrack.Name + "？", "确认线路", MessageBoxButtons.YesNo, MessageBoxIcon.Question) != DialogResult.Yes) return;
                        id = CurrentTrack.Id;
                        try { File.WriteAllText(Path.Combine(path, ".gbt-track"), id); }
                        catch (Exception ex) { ShowMessage("无法保存线路", ex.Message); return; }
                    }
                    Paths.WriteConfig("manual_root", path);
                    _larpRoot = path;
                    _trackId = id;
                    Paths.WriteConfig("track", id);
                }
                Rebuild();
            }
        }

        void FolderEnter(int index)
        {
            List<string> entries = FolderEntries(_dialog.Path);
            if (index < 0 || index >= entries.Count) return;
            _dialog.Path = entries[index];
            _dialog.Page = 0;
            _cursor = -1;
            Rebuild();
        }

        void FolderUp()
        {
            DirectoryInfo parent = null;
            try { parent = Directory.GetParent(_dialog.Path); } catch { }
            if (parent == null) return;
            _dialog.Path = parent.FullName;
            _dialog.Page = 0;
            _cursor = -1;
            Rebuild();
        }

        void FolderPick()
        {
            string path = _dialog.Path;
            if (_dialog.Purpose == "game")
            {
                if (!Paths.HasGame(path))
                {
                    ShowMessage("选择游戏目录", "这个文件夹里没有 " + AppInfo.GameExe + "。请选游戏本体的根目录（不是 Larp 文件夹，也不是 bin 文件夹）。");
                    return;
                }
                Paths.SaveGameDir(_larpRoot, path);
                _gameDir = path;
                _log.Add("[配置] 游戏目录已保存：" + path);
                CloseDialog();
                return;
            }

            if (!Paths.IsLarpRoot(path))
            {
                ShowMessage("重新定位兼容层", "这个文件夹里没有 bin 目录里的 larp.exe。请选 Larp 运行时的根目录。");
                return;
            }
            Paths.SaveLarpRoot(path);
            _larpRoot = path;
            Detect();
            CloseDialog();
        }

        void RequestClose()
        {
            if (_packageBusy) return;
            if (_process != null)
            {
                WindowState = FormWindowState.Minimized;
                _status = "游戏运行中，已最小化";
                _statusTone = Ui.Now;
                Invalidate();
                return;
            }
            Close();
        }

        // ------------------------------------------------------------ 动作


        void ShowProgress(string title, params string[] lines)
        {
            if (_dialog == null || _dialog.Mode != "progress")
            {
                var dialog = new DialogPage();
                dialog.Mode = "progress";
                dialog.Title = title;
                foreach (string line in lines) dialog.Body.Add(line);
                OpenDialog(dialog);
                return;
            }

            _dialog.Title = title;
            _dialog.Body.Clear();
            foreach (string line in lines) _dialog.Body.Add(line);
            Rebuild();
        }

        void ProgressLine(string line)
        {
            if (_dialog == null || _dialog.Mode != "progress") return;
            _dialog.Body.Add(line);
            Rebuild();
        }

        /// <summary>启动前静默检查四条上游；有更新就弹窗问，没有就直接启动。</summary>
        void LaunchAnyway(string trackId, bool continueAfterWarning = false)
        {
            if (_updateBusy || _process != null) return;
            if (!continueAfterWarning && Dx12Unavailable)
            {
                var dialog = new DialogPage { Mode = "dx12-launch", Title = "游戏线路需要 DirectX 12", Purpose = trackId };
                dialog.Body.Add(Dx12Message());
                OpenDialog(dialog);
                return;
            }
            if (!Paths.HasGame(_gameDir)) { OpenFolder("game"); if (!Paths.HasGame(_gameDir)) return; }
            if (!EnsureSaveDirectory(TrackRoot(Tracks.ById(trackId)))) return;
            if (!TrackInstalled(Tracks.ById(trackId))) { UpdateThenLaunch(trackId); return; }
            _updateBusy = true;
            _pendingLaunchTrack = trackId;

            TrackInfo track = Tracks.ById(trackId);
            string project = track.Project;
            ShowProgress("检查更新", "正在检查 " + project + "…");

            var worker = new System.Threading.Thread(delegate()
            {
                bool newer = false;
                try
                {
                    Endpoint best = Updater.RouteFor(track.Repo);
                    if (best != null || track.Id == "vodka")
                    {
                        string sourceName = best == null ? "GitHub" : best.Name + "  " + best.ElapsedMs + " ms";
                        BeginInvoke(new Action(delegate() { ShowProgress("检查更新", "下载源：" + sourceName, "正在读取 " + project + " 的上游版本…"); }));
                        List<UpstreamRelease> releases = Updater.FetchReleases(track.Repo, best, 20000);
                        UpstreamRelease newest = Updater.Newest(releases);
                        if (newest != null)
                        {
                            if (track.Id == "vodka" || track.Id == VodkaRdnaRuntime.Id) newer = !HasTag(track, newest.Tag);
                            else
                            {
                                string commit = Updater.ReleaseCommit(best, track.Repo, newest.Tag, 20000);
                                if (commit.Length > 0)
                                {
                                    string shortCommit = commit.Length > 7 ? commit.Substring(0, 7) : commit;
                                    newer = !string.Equals(SeenTag(track.Repo), shortCommit, StringComparison.OrdinalIgnoreCase)
                                        && !InstalledHasCommit(track, shortCommit);
                                    if (newer) RememberTag(track.Repo, shortCommit);
                                }
                                else
                                {
                                    // 拿不到 commit 就退回比版本串
                                    newer = !string.Equals(SeenTag(track.Repo), newest.Tag, StringComparison.OrdinalIgnoreCase)
                                        && !HasTag(track, newest.Tag);
                                    if (newer) RememberTag(track.Repo, newest.Tag);
                                }
                            }
                        }
                    }
                }
                catch { }

                BeginInvoke(new Action(delegate()
                {
                    _updateBusy = false;
                    if (!newer)
                    {
                        _dialog = null;
                        Rebuild();
                        LaunchTrack(trackId);
                        return;
                    }

                    var dialog = new DialogPage();
                    dialog.Mode = "updates";
                    dialog.Title = project + " 有新版本";
                    dialog.Body.Add(TitleOf(track));
                    OpenDialog(dialog);
                }));
            });
            worker.IsBackground = true;
            worker.Start();
        }

        string _latestTagCache;

        /// <summary>该线路是否已经是这个 tag（BUILD.txt 里出现这个版本串，或 tag 文件相同）。</summary>
        /// <summary>本地运行时 BUILD.txt 里是否写着这个 commit（说明已经是这一版）。</summary>
        bool InstalledHasCommit(TrackInfo track, string commit)
        {
            if (track == null || string.IsNullOrEmpty(commit)) return false;
            if (track.Id == "trainer")
                return string.Equals(SeenTag(track.Repo), commit, StringComparison.OrdinalIgnoreCase);

            string root = TrackRoot(track);
            if (root == null || !Paths.IsLarpRoot(root)) return false;
            try
            {
                string victoryMarker = Path.Combine(root, ".gbt-victory-version");
                if (File.Exists(victoryMarker))
                    return string.Equals(File.ReadAllText(victoryMarker, Encoding.UTF8).Trim(), commit, StringComparison.OrdinalIgnoreCase);
                if (track.Id == "morebetter")
                {
                    string binBuild = Path.Combine(root, "bin", "BUILD.txt");
                    if (File.Exists(binBuild) && File.ReadAllText(binBuild, Encoding.UTF8).IndexOf(commit, StringComparison.OrdinalIgnoreCase) >= 0)
                        return true;
                }
                string build = Path.Combine(root, "BUILD.txt");
                if (!File.Exists(build)) return false;
                return File.ReadAllText(build, Encoding.UTF8).IndexOf(commit, StringComparison.OrdinalIgnoreCase) >= 0;
            }
            catch { return false; }
        }

        bool HasTag(TrackInfo track, string tag)
        {
            if (track == null || string.IsNullOrEmpty(tag)) return true;
            if (track.Id == "trainer")
                return string.Equals(ReadTrainerTag(_larpRoot), tag, StringComparison.OrdinalIgnoreCase);

            string root = TrackRoot(track);
            if (root == null || !Paths.IsLarpRoot(root)) return false;
            if (track.Id == "vodka") return string.Equals(VodkaRuntime.Version(root), tag, StringComparison.OrdinalIgnoreCase);
            if (track.Id == VodkaContinuedRuntime.Id) return string.Equals(VodkaContinuedRuntime.Version(root), tag, StringComparison.OrdinalIgnoreCase);
            if (track.Id == VodkaRdnaRuntime.Id) return string.Equals(VodkaRdnaRuntime.Version(root), tag, StringComparison.OrdinalIgnoreCase);
            if (track.Id == "morebetter")
            {
                string current = Updater.MoreBetterVersion(root);
                if (current.Length > 0) return string.Equals(
                    current.TrimStart('v', 'V'), (tag ?? "").TrimStart('v', 'V'), StringComparison.OrdinalIgnoreCase);
            }
            try
            {
                string victoryMarker = Path.Combine(root, ".gbt-victory-version");
                if (File.Exists(victoryMarker))
                    return string.Equals(File.ReadAllText(victoryMarker, Encoding.UTF8).Trim(), tag, StringComparison.OrdinalIgnoreCase);
                string build = Path.Combine(root, "BUILD.txt");
                if (!File.Exists(build)) return false;
                return Regex.IsMatch(File.ReadAllText(build, Encoding.UTF8),
                    @"(?<![0-9A-Za-z._-])" + Regex.Escape(tag) + @"(?![0-9A-Za-z._-])", RegexOptions.IgnoreCase);
            }
            catch { return false; }
        }

        string InstalledTagOf(TrackInfo track)
        {
            if (track == null) return "";
            if (track.Id == "trainer")
            {
                string tag = ReadTrainerTag(_larpRoot);
                return tag.Length > 0 ? tag : "未安装";
            }
            string version = TrackVersion(track);
            return version.Length > 0 ? version : "未安装";
        }

        string LatestTagOf(string trackId)
        {
            try
            {
                Endpoint best = Updater.RouteFor(Tracks.ById(trackId).Repo);
                if (best == null) return "?";
                List<UpstreamRelease> releases = Updater.FetchReleases(Tracks.ById(trackId).Repo, best, 20000);
                UpstreamRelease newest = Updater.Newest(releases);
                return newest == null ? "?" : newest.Tag;
            }
            catch { return "?"; }
        }

        /// <summary>主界面上的“安装 / 更新修改器”：没装就装，有新版本先问。</summary>
        // Optional data workaround; worldsmith by worldsmithh (GPL-3.0-or-later).
        static readonly string[] HotfixNames = ("animals.tsv appearance.txt emotes.tsv ipl-names.tsv liveries.tsv names.txt names2.txt ped-models.tsv prop-catalogue.tsv property-names.tsv props.txt unique-variants.tsv vehicle-names.txt vehicle-presets.tsv vehicle-slots.tsv vehicles.txt wardrobe.txt weapon-models.txt weapon-presets.txt").Split(' ');
        const string HotfixDllHash = "B2B2F15FEC4677BBEB984B124B8EA81C2DAEF38562C70DD67ADC1DFA87231456";
        const string HotfixZipHash = "E4B8264949A28D107FF3C01F5A7FC021DC113DC35BF8D0A73585D5195A14930C";
        /// <summary>外置数据与 DLL 版本无关：只要求它是一张合法 DLL，大小合理。</summary>
        static bool LooksLikeWorldsmith(string path)
        {
            try
            {
                var info = new FileInfo(path);
                if (!info.Exists || info.Length < 1000000 || info.Length > 40000000) return false;
                Updater.VerifyPe(path);
                return true;
            }
            catch { return false; }
        }

        static string HotfixHash(string path)
        {
            using (var stream = File.OpenRead(path))
            using (var sha = System.Security.Cryptography.SHA256.Create())
                return BitConverter.ToString(sha.ComputeHash(stream)).Replace("-", "");
        }
        static string HotfixDir()
        {
            return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "worldsmith");
        }
        static void RemoveTrainerHotfix()
        {
            string dir = HotfixDir(), marker = Path.Combine(dir, "gbt-data-hotfix.manifest");
            if (!File.Exists(marker)) return;
            var owned = new Dictionary<string,string>();
            foreach (string line in File.ReadAllLines(marker))
            {
                string[] pair = line.Split('|');
                if (pair.Length != 2 || Array.IndexOf(HotfixNames, pair[0]) < 0 || !Regex.IsMatch(pair[1], "^[A-F0-9]{64}$"))
                    throw new IOException("修复清单异常，请手动检查：" + marker);
                owned.Add(pair[0], pair[1]);
            }
            foreach (var pair in owned)
            {
                string p = Path.Combine(dir, pair.Key);
                if (File.Exists(p) && HotfixHash(p) != pair.Value)
                    throw new IOException("修复文件已被修改，请先手动备份：" + p);
            }
            foreach (var pair in owned) File.Delete(Path.Combine(dir, pair.Key));
            File.Delete(marker);
        }
        void TrainerHotfixCommand()
        {
            if (_updateBusy || _process != null) return;

            string dir = HotfixDir(), marker = Path.Combine(dir, "gbt-data-hotfix.manifest");
            if (File.Exists(marker))
            {
                var undo = new DialogPage();
                undo.Mode = "hotfix-undo";
                undo.Title = "WorldSmith 数据修复";
                undo.Body.Add("已安装临时数据修复（19 个文件）。");
                undo.Body.Add("现在撤销吗？");
                OpenDialog(undo);
                return;
            }

            try
            {
                int found = 0;
                foreach (TrackInfo track in Tracks.All)
                {
                    if (track.Id == "trainer") continue;
                    string trackRoot = TrackRoot(track);
                    if (trackRoot == null) continue;
                    string dll = Menyoo.WorldSmithPath(Path.Combine(trackRoot, "mods"));
                    if (!File.Exists(dll)) continue;
                    if (!LooksLikeWorldsmith(dll))
                        throw new IOException("检测到的不是 worldsmith.dll（PE 校验失败）。");
                    found++;
                }
                if (found == 0) throw new IOException("未检测到受影响的修改器 DLL。");
            }
            catch (Exception ex) { ShowResult("修改器修复", ex.Message); return; }

            var confirm = new DialogPage();
            confirm.Mode = "hotfix";
            confirm.Title = "WorldSmith 数据修复";
            confirm.Body.Add("车辆/模型等列表为空是上游数据溢出导致的。");
            confirm.Body.Add("应用实验性数据修复？不会替换 DLL 或存档。");
            confirm.Body.Add("worldsmith by worldsmithh");
            OpenDialog(confirm);
        }

        /// <summary>真正下载并部署修复包（在后台跑，界面显示百分比）。</summary>
        void ApplyTrainerHotfix()
        {
            if (_updateBusy) return;
            _updateBusy = true;
            _dialog = null;
            ShowProgress("正在下载修复包", "正在测速…");

            var worker = new System.Threading.Thread(delegate()
            {
                string result;
                string hotfixFile = Path.Combine(Path.GetTempPath(), Guid.NewGuid().ToString("N") + "-worldsmith-hotfix.zip");
                try
                {
                    Endpoint route = Updater.BestRoute();
                    if (route == null) throw new IOException("所有下载源都不可达");
                    BeginInvoke(new Action(delegate() { ShowProgress("正在下载修复包", "下载源：" + route.Name + "  " + route.ElapsedMs + " ms"); }));

                    int lastPercent = -1;
                    Updater.Download(route,
                        "https://github.com/nodesire7/gta6-launcher/releases/download/worldsmith-hotfix-2026.12.09/worldsmith-hotfix.zip",
                        hotfixFile, 600000, delegate(long done, long total)
                        {
                            if (total <= 0) return;
                            int percent = (int)(done * 100 / total);
                            if (percent == lastPercent) return;
                            lastPercent = percent;
                            BeginInvoke(new Action(delegate() { ShowProgress("正在下载修复包", "已下载 " + percent + "%"); }));
                        });

                    if (HotfixHash(hotfixFile) != HotfixZipHash) throw new IOException("修复包 SHA256 不匹配。");

                    string dir = HotfixDir(), marker = Path.Combine(dir, "gbt-data-hotfix.manifest");
                    Directory.CreateDirectory(dir);
                    foreach (string name in HotfixNames)
                        if (File.Exists(Path.Combine(dir, name))) throw new IOException("已有外置数据，不覆盖：" + name);

                    string stage = Path.Combine(dir, "gbt-stage-" + Guid.NewGuid().ToString("N"));
                    Directory.CreateDirectory(stage);
                    var installed = new List<string>();
                    try
                    {
                        var manifest = new List<string>();
                        using (var zip = ZipFile.OpenRead(hotfixFile))
                        {
                            foreach (string name in HotfixNames)
                            {
                                var entry = zip.GetEntry(name);
                                if (entry == null || entry.Length <= 0 || entry.Length > 4000000) throw new IOException("数据文件异常：" + name);
                                string p = Path.Combine(stage, name);
                                entry.ExtractToFile(p);
                                new UTF8Encoding(false, true).GetString(File.ReadAllBytes(p));
                                manifest.Add(name + "|" + HotfixHash(p));
                            }
                        }
                        foreach (string name in HotfixNames)
                        {
                            File.Move(Path.Combine(stage, name), Path.Combine(dir, name));
                            installed.Add(name);
                        }
                        File.WriteAllLines(marker, manifest.ToArray());
                        result = "已部署 " + installed.Count + " 个数据文件到\n" + dir + "\n\n请启动游戏验证；再次点击可撤销。";
                    }
                    catch
                    {
                        foreach (string name in installed) File.Delete(Path.Combine(dir, name));
                        File.Delete(marker);
                        throw;
                    }
                    finally { Directory.Delete(stage, true); }
                }
                catch (Exception ex) { result = "失败：" + ex.Message; }
                finally { try { if (File.Exists(hotfixFile)) File.Delete(hotfixFile); } catch { } }

                BeginInvoke(new Action(delegate()
                {
                    _updateBusy = false;
                    _dialog = null;
                    Rebuild();
                    ShowResult("WorldSmith 数据修复", result);
                }));
            });
            worker.IsBackground = true;
            worker.Start();
        }

        void TrainerCommand()
        {
            if (_updateBusy) return;
            _updateBusy = true;
            ShowProgress("检查修改器", "正在测速…");

            TrackInfo trainer = Tracks.ById("trainer");
            var worker = new System.Threading.Thread(delegate()
            {
                string installed = ReadTrainerTag(_larpRoot);
                string latest = "?";
                try
                {
                    Endpoint best = new Endpoint { Name = "GTA HUB 官方直连", Prefix = "", ElapsedMs = 0 };

                    BeginInvoke(new Action(delegate() { ShowProgress("检查修改器", "正在读取上游版本…"); }));
                    List<UpstreamRelease> releases = Updater.FetchReleases(trainer.Repo, best, 20000);
                    UpstreamRelease newest = Updater.Newest(releases);
                    if (newest == null) throw new InvalidOperationException("没有拿到发行版");
                    latest = newest.Tag;
                }
                catch (Exception ex)
                {
                    BeginInvoke(new Action(delegate()
                    {
                        _updateBusy = false;
                        _dialog = null;
                        Rebuild();
                        ShowResult("修改器", "检查失败：" + ex.Message);
                    }));
                    return;
                }

                BeginInvoke(new Action(delegate()
                {
                    _updateBusy = false;
                    if (installed.Length == 0)
                    {
                        RunTrainerInstall("正在安装 " + latest + "…");
                    }
                    else if (string.Equals(installed, latest, StringComparison.OrdinalIgnoreCase))
                    {
                        _dialog = null;
                        Rebuild();
                        ShowResult("修改器", "已是最新：" + installed);
                    }
                    else
                    {
                        var dialog = new DialogPage();
                        dialog.Mode = "trainer";
                        dialog.Title = "修改器有新版本";
                        dialog.Body.Add("当前 " + installed + "，最新 " + latest + "。");
                        dialog.Body.Add("现在更新吗？");
                        OpenDialog(dialog);
                    }
                }));
            });
            worker.IsBackground = true;
            worker.Start();
        }

        /// <summary>把四条上游都更新一遍，然后启动。</summary>
        void UpdateThenLaunch(string trackId)
        {
            _updateBusy = true;
            if (trackId == "vodka") _packageBusy = true;
            TrackInfo track = Tracks.ById(trackId);
            string project = track.Project;
            ShowProgress("正在更新", "正在更新 " + project + "…");

            var worker = new System.Threading.Thread(delegate()
            {
                int lastPercent = -1;
                try
                {
                    string result = UpdateOne(track, delegate(long done, long total)
                    {
                        if (total <= 0) return;
                        int percent = (int)(done * 100 / total);
                        if (percent == lastPercent) return;
                        lastPercent = percent;
                        BeginInvoke(new Action(delegate()
                        {
                            ShowProgress("正在更新", "正在更新 " + project + "…  " + percent + "%");
                        }));
                    });
                    if (track.Id != "vodka") SyncFrameComponents(TrackRoot(track));
                    RememberTag(track.Repo, CurrentUpstreamCommit.Length > 7 ? CurrentUpstreamCommit.Substring(0, 7)
                        : (CurrentUpstreamCommit.Length > 0 ? CurrentUpstreamCommit : CurrentUpstreamTag));
                    BeginInvoke(new Action(delegate() { ShowProgress("正在更新", "✓ " + result); }));
                }
                catch (Exception ex)
                {
                    BeginInvoke(new Action(delegate() { ShowProgress("正在更新", "✗ " + project + "：" + ex.Message); }));
                    BeginInvoke(new Action(delegate() { _packageBusy = _updateBusy = false; _dialog = null; Rebuild(); ShowResult("安装或更新失败", ex.Message); }));
                    return;
                }

                BeginInvoke(new Action(delegate()
                {
                    _packageBusy = _updateBusy = false;
                    _dialog = null;
                    Rebuild();
                    LaunchTrack(trackId);
                }));
            });
            worker.IsBackground = true;
            worker.Start();
        }

        void RunTrainerInstall(string note)
        {
            _updateBusy = true;
            ShowProgress("更新修改器", note.Length > 0 ? note : "正在下载…");

            TrackInfo trainer = Tracks.ById("trainer");
            var worker = new System.Threading.Thread(delegate()
            {
                string result;
                int lastPercent = -1;
                try
                {
                    result = "已更新 " + UpdateOne(trainer, delegate(long done, long total)
                    {
                        if (total <= 0) return;
                        int percent = (int)(done * 100 / total);
                        if (percent == lastPercent) return;
                        lastPercent = percent;
                        BeginInvoke(new Action(delegate()
                        {
                            ShowProgress("更新修改器", "正在下载… " + percent + "%");
                        }));
                    });
                }
                catch (Exception ex)
                {
                    result = "更新失败：" + ex.Message;
                }

                BeginInvoke(new Action(delegate()
                {
                    _updateBusy = false;
                    _dialog = null;
                    Rebuild();
                    ShowResult("修改器", result);
                }));
            });
            worker.IsBackground = true;
            worker.Start();
        }

        /// <summary>按指定线路启动（会先把该线路设为当前，日志/设置跟着走）。</summary>
        string _pendingLaunchTrack;
        string CurrentUpstreamTag = "";
        string CurrentUpstreamCommit = "";
        readonly Dictionary<string, string> _titles = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);

        readonly Dictionary<string, string> _seenTags = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);

        string VersionsFile
        {
            get
            {
                return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
                    "larp-launcher", "upstream-versions.txt");
            }
        }

        void LoadSeenTags()
        {
            try
            {
                if (!File.Exists(VersionsFile)) return;
                foreach (string line in File.ReadAllLines(VersionsFile, Encoding.UTF8))
                {
                    int tab = line.IndexOf('\t');
                    if (tab <= 0) continue;
                    _seenTags[line.Substring(0, tab)] = line.Substring(tab + 1);
                }
            }
            catch { }
        }

        void SaveSeenTags()
        {
            try
            {
                Directory.CreateDirectory(Path.GetDirectoryName(VersionsFile));
                var lines = new List<string>();
                foreach (var pair in _seenTags) lines.Add(pair.Key + "\t" + pair.Value);
                File.WriteAllLines(VersionsFile, lines.ToArray(), new UTF8Encoding(false));
            }
            catch { }
        }

        string SeenTag(string repo)
        {
            string tag;
            return repo != null && _seenTags.TryGetValue(repo, out tag) ? tag : "";
        }

        /// <summary>记住“这个上游的这个版本已经处理过（装过或用户跳过）”，下次不再提示。</summary>
        void RememberTag(string repo, string tag)
        {
            if (string.IsNullOrEmpty(repo) || string.IsNullOrEmpty(tag)) return;
            if (SeenTag(repo) == tag) return;
            _seenTags[repo] = tag;
            SaveSeenTags();
        }

        string TitlesFile
        {
            get
            {
                return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
                    "larp-launcher", "upstream-titles.txt");
            }
        }

        void LoadTitles()
        {
            try
            {
                if (!File.Exists(TitlesFile)) return;
                foreach (string line in File.ReadAllLines(TitlesFile, Encoding.UTF8))
                {
                    int tab = line.IndexOf('\t');
                    if (tab <= 0) continue;
                    _titles[line.Substring(0, tab)] = line.Substring(tab + 1);
                }
            }
            catch { }
        }

        void SaveTitles()
        {
            try
            {
                Directory.CreateDirectory(Path.GetDirectoryName(TitlesFile));
                var lines = new List<string>();
                foreach (var pair in _titles) lines.Add(pair.Key + "\t" + pair.Value);
                File.WriteAllLines(TitlesFile, lines.ToArray(), new UTF8Encoding(false));
            }
            catch { }
        }

        /// <summary>后台拉四个仓库最新一次发布的标题（上游原文，不改写）。</summary>
        void RefreshTitles()
        {
            var worker = new System.Threading.Thread(delegate()
            {
                bool changed = false;
                try
                {
                    foreach (TrackInfo track in Tracks.All)
                    {
                        try
                        {
                            if (track.Id == "lowvram") continue;
                            Endpoint best = Updater.RouteFor(track.Repo);
                            List<UpstreamRelease> releases = Updater.FetchReleases(track.Repo, best, 20000);
                            UpstreamRelease newest = Updater.Newest(releases);
                            if (newest == null || newest.Title.Length == 0) continue;
                            if (!_titles.ContainsKey(track.Repo) || _titles[track.Repo] != newest.Title)
                            {
                                _titles[track.Repo] = newest.Title;
                                changed = true;
                            }
                        }
                        catch { }
                    }
                }
                catch { }

                if (changed)
                {
                    SaveTitles();
                    BeginInvoke(new Action(delegate()
                    {
                        if (_page == Page.Main) Rebuild();
                    }));
                }
            });
            worker.IsBackground = true;
            worker.Start();
        }

        string TitleOf(TrackInfo track)
        {
            string title;
            return track != null && _titles.TryGetValue(track.Repo, out title) ? title : "…";
        }

        void SyncFrameComponents(string root)
        {
            foreach (bool ditto in new bool[] { false, true })
            {
                try { FrameComponents.Sync(root, ditto); }
                catch (Exception ex) { string note = (ditto ? "DittoSR" : "DLSS FG") + " 更新失败：" + ex.Message; BeginInvoke(new Action(delegate { _log.Add(note); AppendLogView(note); })); }
            }
        }

        void LaunchTrack(string trackId)
        {
            TrackInfo track = Tracks.ById(trackId);
            string baseDir = InstallBase();
            string root = TrackRoot(track);
            if (root == null || !Paths.IsLarpRoot(root))
            {
                ShowMessage("启动游戏", track.Name + " 还没有安装。\n去「显卡与线路」里点它一装就好。");
                return;
            }

            _trackId = track.Id;
            Paths.WriteConfig("track", track.Id);
            _larpRoot = root;
            Paths.SaveLarpRoot(root);
            Launch(_seriesS);
            if (track.Id == "vodka" || track.Id == VodkaContinuedRuntime.Id) return;

            // 组件（DLSS FG / DittoSR）放到启动之后在后台补齐，绝不挡启动
            string syncRoot = root;
            var sync = new System.Threading.Thread(delegate()
            {
                try { SyncFrameComponents(syncRoot); } catch { }
            });
            sync.IsBackground = true;
            sync.Start();
        }

        void Launch(bool seriesS)
        {
            if (_process != null) return;

            if (_larpRoot == null)
            {
                ShowMessage("启动游戏", "还没找到 Larp 运行时（bin 目录里的 larp.exe）。请先把本程序放到 Larp 文件夹旁边。");
                return;
            }
            if (_gameDir == null || !Paths.HasGame(_gameDir))
            {
                ShowMessage("启动游戏", "还没有指定游戏目录。先选「选择游戏目录」，指向含 " + AppInfo.GameExe + " 的文件夹。");
                return;
            }

            if (!EnsureSaveDirectory(_larpRoot)) return;
            LaunchPlan plan;
            try { GarageAddon.Sync(_larpRoot); plan=LaunchPlan.BuildForConfig(_larpRoot,_gameDir,seriesS,_consoleConfigFile); }
            catch(Exception ex) { ShowMessage("启动前检查",ex.Message); return; }
            if (!plan.FrameRateValid)
            {
                _log.Add("[提示] options.ini 的 frame_rate 不是 30/40/60，本次按 60 帧启动。");
            AppendLogView("[提示] options.ini 的 frame_rate 不是 30/40/60，本次按 60 帧启动。");
            }

            try
            {
                Directory.CreateDirectory(Path.Combine(_larpRoot, "cache"));
                Directory.CreateDirectory(plan.Env["LARP_DATA_DIR"]);
                Directory.CreateDirectory(Path.Combine(_larpRoot, "logs"));
            }
            catch { }

            _log.Clear();
            _logView.Clear();
            _log.Add("=== " + AppInfo.Title + " v" + AppInfo.Version + " ===");
            AppendLogView("=== " + AppInfo.Title + " v" + AppInfo.Version + " ===");
            string runLine = "主机模拟：Xbox Series " + (seriesS ? "S" : "X") + "    帧率 " + plan.FrameRate
                + "    流式预算 " + plan.StreamBudget;
            _log.Add(runLine);
            AppendLogView(runLine);
            _log.Add("存档目录：" + plan.Env["LARP_DATA_DIR"]);
            AppendLogView("存档目录：" + plan.Env["LARP_DATA_DIR"]);
            _log.Add("游戏目录：" + plan.GameDir);
            AppendLogView("游戏目录：" + plan.GameDir);
            _log.Add("日志文件：" + plan.LogPath);
            AppendLogView("日志文件：" + plan.LogPath);
            _log.Add("首次启动会编译着色器；进度到 100% 前键鼠手柄会被锁定，属正常现象。");
            AppendLogView("首次启动会编译着色器；进度到 100% 前键鼠手柄会被锁定，属正常现象。");
            _log.Add("");

            try { _logWriter = new StreamWriter(plan.LogPath, false, new UTF8Encoding(false)); }
            catch { _logWriter = null; }

            var psi = new ProcessStartInfo(Paths.RuntimeExe(_larpRoot), plan.Arguments);
            psi.WorkingDirectory = _larpRoot;
            psi.UseShellExecute = false;
            psi.CreateNoWindow = true;
            psi.RedirectStandardOutput = true;
            psi.RedirectStandardError = true;
            psi.StandardOutputEncoding = Encoding.UTF8;
            psi.StandardErrorEncoding = Encoding.UTF8;

            var inherited = new List<string>();
            foreach (string key in psi.EnvironmentVariables.Keys) inherited.Add(key);
            foreach (string key in inherited)
            {
                if (key.StartsWith("LARP_", StringComparison.OrdinalIgnoreCase))
                    psi.EnvironmentVariables.Remove(key);
            }
            foreach (KeyValuePair<string, string> pair in plan.Env)
                psi.EnvironmentVariables[pair.Key] = pair.Value;

            var process = new Process();
            process.StartInfo = psi;
            process.OutputDataReceived += delegate(object sender, DataReceivedEventArgs e) { OnOutput(e.Data); };
            process.ErrorDataReceived += delegate(object sender, DataReceivedEventArgs e) { OnOutput(e.Data); };
            process.EnableRaisingEvents = true;
            process.Exited += delegate { BeginInvoke(new MethodInvoker(OnExited)); };

            try
            {
                process.Start();
            }
            catch (Exception ex)
            {
                _log.Add("[错误] 启动失败：" + ex.Message);
                AppendLogView("[错误] 启动失败：" + ex.Message);
                _page = Page.Log;
                Rebuild();
                return;
            }

            _process = process;
            _page = Page.Log;
            _logOffset = 0;
            Rebuild();

            process.BeginOutputReadLine();
            process.BeginErrorReadLine();
        }

        void OnOutput(string line)
        {
            if (line == null) return;
            _log.Add(line);
            AppendLogView(line);
            try { if (_logWriter != null) { _logWriter.WriteLine(line); _logWriter.Flush(); } }
            catch { }

            if (_page == Page.Log && _logOffset == 0) Rebuild();
        }

        void OnExited()
        {
            int code = 0;
            try { if (_process != null) code = _process.ExitCode; }
            catch { }
            _process = null;

            try { if (_logWriter != null) { _logWriter.Dispose(); _logWriter = null; } }
            catch { }

            _log.Add("");
            _log.Add("=== 游戏已退出，退出码 " + code + " ===");
            _log.Add(Hints.For(code));
            AppendLogView("");
            AppendLogView("=== 游戏已退出，退出码 " + code + " ===");
            AppendLogView(Hints.For(code));

            _status = code == 0 ? "已退出" : "退出码 " + code;
            _statusTone = code == 0 ? Ui.Now : Ui.Later;
            _page = Page.Log;
            Rebuild();

            if (WindowState == FormWindowState.Minimized)
            {
                WindowState = FormWindowState.Normal;
                Activate();
            }
        }


        void Shell(string target)
        {
            try { Process.Start(new ProcessStartInfo(target) { UseShellExecute = true }); }
            catch (Exception ex) { ShowMessage("打开失败", ex.Message); }
        }
    }

    internal static class Program
    {
        [STAThread]
        static void Main(string[] args)
        {
            Paths.BridgeBase = Environment.GetEnvironmentVariable("GBT_LAUNCHER_BASE");
            if (args.Length > 0 && args[0] == "--apply-launcher-update") { LauncherSelfUpdate.Apply(args); return; }
            if (args.Length > 0 && args[0] == "--updated")
            {
                try { foreach (string file in Directory.GetFiles(Paths.ExeDir, ".gbt-launcher-*.exe")) { try { File.Delete(file); } catch { } } } catch { }
            }
            try { Native.SetProcessDPIAware(); }
            catch { }

            try
            {
                using (Graphics g = Graphics.FromHwnd(IntPtr.Zero))
                {
                    Ui.S = Math.Max(1, (int)Math.Round(g.DpiX / 96.0));
                }
            }
            catch { Ui.S = 1; }

            if (args.Length > 0)
            {
                if (args[0] == "--gbt") { LauncherBridge.Run(args); return; }
                if (args[0] == "--task")
                {
                    if (Array.IndexOf(args, "--quiet") >= 0) RunQuietTask(args);
                    else RunTask(args);
                    return;
                }
                if (args[0] == "--selftest") { SelfTest(args.Length > 1 ? args[1] : null); return; }
                if (args[0] == "--read-version")
                {
                    string channel;
                    string version = Updater.CurrentVersion(args.Length > 1 ? args[1] : null, out channel);
                    string target = args.Length > 2 ? args[2] : Path.Combine(Path.GetTempPath(), "larp-version.txt");
                    File.WriteAllText(target, "version=" + version + " channel=" + channel + "\n", new UTF8Encoding(false));
                    return;
                }
                if (args[0] == "--diag")
                {
                    Diag(args.Length > 1 ? args[1] : null);
                    return;
                }
                if (args[0] == "--check-update") { CheckUpdate(args.Length > 1 ? args[1] : null); return; }
                if (args[0] == "--update-now") { UpdateNow(args.Length > 1 ? args[1] : null); return; }
                if (args[0] == "--metrics")
                {
                    string target = args.Length > 1 ? args[1] : Path.Combine(Path.GetTempPath(), "larp-metrics.txt");
                    File.WriteAllText(target, TextCache.Describe(), new UTF8Encoding(false));
                    return;
                }
                if (args[0] == "--dry-run")
                {
                    bool explicitMode = args.Length > 2 && (args[2] == "--series-s" || args[2] == "--series-x");
                    bool seriesS = explicitMode ? args[2] == "--series-s" : Paths.SeriesSSelected();
                    DryRun(args.Length > 1 ? args[1] : null, seriesS);
                    return;
                }
            }

            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Page start = Page.Main;
            string pageArg = ArgValue(args, "--page");
            if (string.Equals(pageArg, "log", StringComparison.OrdinalIgnoreCase)) start = Page.Log;
            else if (string.Equals(pageArg, "about", StringComparison.OrdinalIgnoreCase)) start = Page.About;
            Application.Run(new LauncherForm(start));
        }

        static string ArgValue(string[] args, string name)
        {
            for (int i = 0; i < args.Length - 1; i++)
            {
                if (string.Equals(args[i], name, StringComparison.OrdinalIgnoreCase)) return args[i + 1];
            }
            return null;
        }

        static void RunTask(string[] args)
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);

            string task = args.Length > 1 ? args[1] : "";
            string root = ArgValue(args, "--root");
            if (string.IsNullOrEmpty(root) || !Paths.IsLarpRoot(root)) root = Paths.FindLarpRoot();

            int mb = 0;
            string raw = ArgValue(args, "--mb");
            if (raw != null) int.TryParse(raw, out mb);
            bool add = Array.IndexOf(args, "--add") >= 0;
            bool remove = Array.IndexOf(args, "--remove") >= 0;

            string title = task == "nvheap" ? "修复 NVIDIA 着色器堆" : "Defender 白名单";
            string text = task == "nvheap"
                ? LauncherForm.RunHeapCore(root, mb)
                : LauncherForm.RunDefenderCore(root, add || !remove);

            var form = new LauncherForm(Page.Main);
            form.ShowResultPage(title, text);
            Application.Run(form);
        }

        /// <summary>提权子进程的静默模式：做事、写结果、退出，不建任何窗口。</summary>
        static void RunQuietTask(string[] args)
        {
            string task = args.Length > 1 ? args[1] : "";
            string root = ArgValue(args, "--root");
            if (string.IsNullOrEmpty(root) || !Paths.IsLarpRoot(root)) root = Paths.FindLarpRoot();

            int mb = 0;
            string raw = ArgValue(args, "--mb");
            if (raw != null) int.TryParse(raw, out mb);
            bool add = Array.IndexOf(args, "--add") >= 0;
            bool remove = Array.IndexOf(args, "--remove") >= 0;

            string text = task == "nvheap"
                ? LauncherForm.RunHeapCore(root, mb)
                : LauncherForm.RunDefenderCore(root, add || !remove);

            string resultFile = ArgValue(args, "--result");
            if (!string.IsNullOrEmpty(resultFile))
            {
                try { File.WriteAllText(resultFile, text, new UTF8Encoding(false)); } catch { }
            }
            Environment.Exit(0);
        }

        /// <summary>命令行：检查上游版本（测速 + 解析 atom），把结果写到文件。</summary>
        static void CheckUpdate(string outFile)
        {
            var report = new StringBuilder();
            string root = Paths.FindLarpRoot();
            if (VodkaRuntime.Installed(root))
            {
                VodkaReport(root, outFile, false);
                return;
            }
            string channel;
            string current = Updater.CurrentVersion(root, out channel);

            report.AppendLine("root=" + (root ?? "(not found)"));
            report.AppendLine("current=" + (current.Length > 0 ? current : "(unknown)") + " [" + channel + "]");

            Endpoint best = Updater.RouteFor(Updater.Repo);
            foreach (Endpoint endpoint in new[] { best })
            {
                report.AppendLine("  " + endpoint.Name.PadRight(20) + " " +
                    (endpoint.Ok ? endpoint.ElapsedMs + " ms" : "失败: " + endpoint.Error));
            }
            report.AppendLine("best=" + (best == null ? "(none)" : best.Name + " " + best.ElapsedMs + " ms"));

            if (best != null)
            {
                bool amd = channel.IndexOf("AMD", StringComparison.OrdinalIgnoreCase) >= 0;
                bool linux = channel.IndexOf("Linux", StringComparison.OrdinalIgnoreCase) >= 0;
                try
                {
                    List<UpstreamRelease> releases = Updater.FetchReleases(best, 20000);
                    UpstreamRelease newest = Updater.NewestFor(Updater.Newest(releases), releases, linux);
                    report.AppendLine("releases=" + releases.Count);
                    report.AppendLine("track=" + (linux ? "linux" : (amd ? "amd" : "nvidia/stable")));
                    report.AppendLine("newest=" + (newest == null ? "(none)" : newest.Tag + " | " + newest.Title));
                    if (newest != null)
                    {
                        bool confident = Updater.ResolveUpdateAsset(best, newest, amd, linux, 20000);
                        report.AppendLine("assets=" + newest.AllAssets.Count);
                        foreach (string name in newest.AllAssets) report.AppendLine("  file: " + name);
                        report.AppendLine("picked=" + (newest.AssetName ?? "(需要手动选)"));
                        report.AppendLine("confident=" + confident);
                        if (newest.AssetName != null)
                        {
                            report.AppendLine("url=" + newest.UpdateUrl);
                            report.AppendLine("head=" + Updater.HeadStatus(best, newest.UpdateUrl, 30000));
                        }
                        report.AppendLine("cache=" + newest.CacheImpact);
                        if (current.Length > 0)
                            report.AppendLine("compare=" + Updater.CompareVersion(newest.Version, current.TrimStart('v', 'V')));
                    }
                }
                catch (Exception ex)
                {
                    report.AppendLine("fetch-error=" + ex.Message);
                }
            }

            string content = report.ToString();
            string target = string.IsNullOrEmpty(outFile) ? Path.Combine(Path.GetTempPath(), "larp-update-check.txt") : outFile;
            File.WriteAllText(target, content, new UTF8Encoding(false));
        }

        /// <summary>命令行：真的执行一次更新（下载 UPDATE 包并覆盖），把过程写到文件。</summary>
        static void UpdateNow(string outFile)
        {
            var report = new StringBuilder();
            string root = Paths.FindLarpRoot();
            if (VodkaRuntime.Installed(root))
            {
                VodkaReport(root, outFile, true);
                return;
            }
            string channel;
            string current = Updater.CurrentVersion(root, out channel);
            report.AppendLine("root=" + (root ?? "(not found)"));
            report.AppendLine("current=" + current + " [" + channel + "]");
            if (root == null) { report.AppendLine("error=no larp root"); WriteReport(report, outFile); return; }

            Endpoint best = Updater.RouteFor(Updater.Repo);
            report.AppendLine("best=" + (best == null ? "(none)" : best.Name + " " + best.ElapsedMs + " ms"));
            if (best == null) { report.AppendLine("error=no reachable endpoint"); WriteReport(report, outFile); return; }

            bool amd = channel.IndexOf("AMD", StringComparison.OrdinalIgnoreCase) >= 0;
            bool linux = channel.IndexOf("Linux", StringComparison.OrdinalIgnoreCase) >= 0;
            List<UpstreamRelease> releases = Updater.FetchReleases(best, 20000);
            UpstreamRelease newest = Updater.NewestFor(Updater.Newest(releases), releases, linux);
            if (newest == null) { report.AppendLine("error=no release"); WriteReport(report, outFile); return; }
            report.AppendLine("newest=" + newest.Tag);

            if (current.Length > 0 && Updater.CompareVersion(newest.Version, current.TrimStart('v', 'V')) <= 0)
            {
                report.AppendLine("result=already latest");
                WriteReport(report, outFile);
                return;
            }

            bool confident = Updater.ResolveUpdateAsset(best, newest, amd, linux, 20000);
            report.AppendLine("asset=" + (newest.AssetName ?? "(none)") + " confident=" + confident);
            if (!confident || newest.AssetName == null)
            {
                report.AppendLine("error=无法确定要下载哪个文件，请在界面里手动选择");
                WriteReport(report, outFile);
                return;
            }
            string file = Path.Combine(root, "update", newest.AssetName);
            Updater.DownloadTrack(best, newest, file, null);
            report.AppendLine("downloaded=" + new FileInfo(file).Length + " bytes -> " + file);

            string notes = Updater.ApplyZip(file, root);
            report.AppendLine("applied=" + notes.Replace("\n", " | "));

            string afterChannel;
            string after = Updater.CurrentVersion(root, out afterChannel);
            report.AppendLine("after=" + after + " [" + afterChannel + "]");
            report.AppendLine("result=ok");
            WriteReport(report, outFile);
        }

        static void VodkaReport(string root, string outFile, bool install)
        {
            var report = new StringBuilder();
            report.AppendLine("root=" + root);
            report.AppendLine("track=vodka");
            try
            {
                var release = VodkaRuntime.Latest(null, 15000);
                string current = VodkaRuntime.Version(root);
                report.AppendLine("current=" + current);
                report.AppendLine("newest=" + release.Tag);
                report.AppendLine("asset=" + release.AssetName);
                if (current == release.Tag) report.AppendLine("result=already latest");
                else if (install) report.AppendLine("applied=" + VodkaRuntime.Install(root, release, null));
            }
            catch (Exception ex) { report.AppendLine("error=" + ex.Message); }
            WriteReport(report, outFile);
        }

        static void WriteReport(StringBuilder report, string outFile)
        {
            string target = string.IsNullOrEmpty(outFile) ? Path.Combine(Path.GetTempPath(), "larp-update.txt") : outFile;
            File.WriteAllText(target, report.ToString(), new UTF8Encoding(false));
        }

        /// <summary>诊断：测速是否只跑一次、代理是否落地、组件能否装进线路目录。</summary>
        static void Diag(string outFile)
        {
            var report = new StringBuilder();
            string root = Paths.FindLarpRoot();
            report.AppendLine("root=" + (root ?? "(none)"));

            var first = Stopwatch.StartNew();
            Endpoint best = Updater.BestRoute();
            first.Stop();
            report.AppendLine("best=" + (best == null ? "(none)" : best.Name + " " + best.ElapsedMs + " ms"));
            report.AppendLine("first-call=" + first.ElapsedMilliseconds + " ms");

            var second = Stopwatch.StartNew();
            Endpoint again = Updater.BestRoute();
            second.Stop();
            report.AppendLine("second-call=" + second.ElapsedMilliseconds + " ms (" + (again == null ? "none" : again.Name) + ")");

            if (root != null && !VodkaRuntime.Installed(root))
            {
                foreach (bool ditto in new bool[] { false, true })
                {
                    var watch = Stopwatch.StartNew();
                    string line;
                    try { FrameComponents.Sync(root, ditto); line = "ok"; }
                    catch (Exception ex) { line = "failed: " + ex.Message; }
                    watch.Stop();
                    string leaf = ditto ? "amd_fidelityfx_dx12.dll" : "nvngx_dlssg.dll";
                    string dest = Path.Combine(root, "bin", ditto ? "dittosr" : "dlss", leaf);
                    report.AppendLine((ditto ? "dittosr=" : "dlssfg=") + line
                        + "  " + watch.ElapsedMilliseconds + " ms  present=" + File.Exists(dest));
                }
            }

            string target = string.IsNullOrEmpty(outFile) ? Path.Combine(Path.GetTempPath(), "larp-diag.txt") : outFile;
            File.WriteAllText(target, report.ToString(), new UTF8Encoding(false));
        }

        static void SelfTest(string outFile)
        {
            string root = Paths.FindLarpRoot();
            string gameDir = root == null ? null : Paths.ReadGameDir(root);
            var lines = new List<string>();
            lines.Add("version=" + AppInfo.Version);
            lines.Add("ui_scale=" + Ui.S);
            lines.Add("exe=" + Application.ExecutablePath);
            lines.Add("larp_root=" + (root ?? "(not found)"));
            lines.Add("larp_exe_exists=" + (root != null && File.Exists(Paths.RuntimeExe(root))));
            lines.Add("game_dir=" + (gameDir ?? "(not set)"));
            lines.Add("game_exe_exists=" + (gameDir != null && Paths.HasGame(gameDir)));
            lines.Add("is_admin=" + Elevation.IsAdmin());

            bool qr = false;
            try { qr = Assembly.GetExecutingAssembly().GetManifestResourceStream("GBTGameQr") != null; }
            catch { }
            lines.Add("qr_resource=" + qr);

            if (root != null)
            {
                Dictionary<string, string> options = Options.Read(root);
                bool frameOk;
                bool budgetOk;
                lines.Add("frame_rate=" + Options.FrameRate(options, out frameOk) + " (valid=" + frameOk + ")");
                lines.Add("stream_budget=" + Options.StreamBudget(options, out budgetOk) + " (valid=" + budgetOk + ")");
            }

            string text = string.Join("\r\n", lines.ToArray()) + "\r\n";
            if (string.IsNullOrEmpty(outFile))
            {
                MessageBox.Show(text, "自检结果", MessageBoxButtons.OK, MessageBoxIcon.Information);
                return;
            }
            File.WriteAllText(outFile, text, new UTF8Encoding(false));
        }

        static void DryRun(string outFile, bool seriesS)
        {
            string root = Paths.FindLarpRoot();
            string gameDir = root == null ? null : Paths.ReadGameDir(root);
            var lines = new List<string>();
            if (root == null || gameDir == null)
            {
                lines.Add("error=missing root or game dir");
            }
            else
            {
                LaunchPlan plan = LaunchPlan.Build(root, gameDir, seriesS);
                lines.Add("larp_root=" + plan.LarpRoot);
                lines.Add("game_dir=" + plan.GameDir);
                lines.Add("game_exe=" + plan.GameExe);
                lines.Add("arguments=" + plan.Arguments);
                lines.Add("log=" + plan.LogPath);
                foreach (KeyValuePair<string, string> pair in plan.Env)
                    lines.Add("env." + pair.Key + "=" + pair.Value);
            }
            string text = string.Join("\r\n", lines.ToArray()) + "\r\n";
            string target = string.IsNullOrEmpty(outFile)
                ? Path.Combine(Path.GetTempPath(), "larp-dryrun.txt")
                : outFile;
            File.WriteAllText(target, text, new UTF8Encoding(false));
        }
    }
}
