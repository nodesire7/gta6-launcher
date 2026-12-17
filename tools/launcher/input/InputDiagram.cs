using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Windows.Forms;

namespace LarpZhLauncher
{
internal sealed class InputDiagram : Control
{
    [DllImport("user32.dll")]
    static extern short GetAsyncKeyState(int key);
    public bool Pad;
    public string Selected = "";
    public bool Listening;
    public readonly Dictionary<string, List<string>> Bound =
        new Dictionary<string, List<string>>(StringComparer.OrdinalIgnoreCase);
    string hover;
    public HashSet<string> Live = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
    public event Action<string> InputClick;
    readonly Dictionary<string, Rectangle> zones = new Dictionary<string, Rectangle>(StringComparer.OrdinalIgnoreCase);
    Image padArt;
    string model;
    string[][] parts;
    public void ShowModel(string name)
    {
        if (model == name)
            return;
        var asm = Assembly.GetExecutingAssembly();
        using (var stream = asm.GetManifestResourceStream("Pad_" + name)) using (var bitmap = Image.FromStream(stream))
        {
            if (padArt != null)
                padArt.Dispose();
            padArt = new Bitmap(bitmap);
        }
        using (var reader = new System.IO.StreamReader(asm.GetManifestResourceStream("PadLayout"))) parts =
            reader.ReadToEnd()
                .Split('\n')
                .Select(line => line.TrimEnd('\r').Split('\t'))
                .Where(row => row[0] == name)
                .ToArray();
        model = name;
        Invalidate();
    }
    // Rows follow a desktop keyboard. An empty key is spacing between blocks.
    static readonly string[][] keyboard = { "Esc _ F1 F2 F3 F4 _ F5 F6 F7 F8 _ F9 F10 F11 F12".Split(),
                                            "~ 1 2 3 4 5 6 7 8 9 0 - = Backspace".Split(),
                                            "Tab Q W E R T Y U I O P [ ] \\".Split(),
                                            "CapsLock A S D F G H J K L ; ' Enter".Split(),
                                            "Shift Z X C V B N M , . / RShift".Split(),
                                            "Ctrl LWin Alt Space RAlt RWin Apps RCtrl".Split() };
    static readonly string[][] navigation = { "PrintScreen Scroll Pause".Split(),
                                              "Insert Home PageUp".Split(),
                                              "Delete End PageDown".Split(),
                                              "_ _ _".Split(),
                                              "_ Up _".Split(),
                                              "Left Down Right".Split() };
    static readonly string[][] numpad = { "_ _ _ _".Split(),
                                          "NumLock NumDivide NumMultiply NumSubtract".Split(),
                                          "Num7 Num8 Num9 NumAdd".Split(),
                                          "Num4 Num5 Num6 _".Split(),
                                          "Num1 Num2 Num3 _".Split(),
                                          "Num0 NumDecimal _ _".Split() };
    static readonly string[] mouse = "Mouse1 Mouse2 Mouse3 Mouse4 Mouse5".Split();
    static readonly Dictionary<string, Keys> named =
        new Dictionary<string, Keys>(StringComparer.OrdinalIgnoreCase) { { "RShift", Keys.RShiftKey },
                                                                         { "RAlt", Keys.RMenu },
                                                                         { "RCtrl", Keys.RControlKey },
                                                                         { "NumDivide", Keys.Divide },
                                                                         { "NumMultiply", Keys.Multiply },
                                                                         { "NumDecimal", Keys.Decimal },
                                                                         { "Esc", Keys.Escape },
                                                                         { "Backspace", Keys.Back },
                                                                         { "Ctrl", Keys.ControlKey },
                                                                         { "Shift", Keys.ShiftKey },
                                                                         { "Alt", Keys.Menu },
                                                                         { "CapsLock", Keys.CapsLock },
                                                                         { "Mouse1", Keys.LButton },
                                                                         { "Mouse2", Keys.RButton },
                                                                         { "Mouse3", Keys.MButton },
                                                                         { "Mouse4", Keys.XButton1 },
                                                                         { "Mouse5", Keys.XButton2 },
                                                                         { "~", Keys.Oemtilde },
                                                                         { "-", Keys.OemMinus },
                                                                         { "=", Keys.Oemplus },
                                                                         { "[", Keys.OemOpenBrackets },
                                                                         { "]", Keys.OemCloseBrackets },
                                                                         { "\\", Keys.OemPipe },
                                                                         { ";", Keys.OemSemicolon },
                                                                         { "'", Keys.OemQuotes },
                                                                         { ",", Keys.Oemcomma },
                                                                         { ".", Keys.OemPeriod },
                                                                         { "/", Keys.OemQuestion },
                                                                         { "NumAdd", Keys.Add },
                                                                         { "NumSubtract", Keys.Subtract } };
    public InputDiagram()
    {
        DoubleBuffered = true;
        TabStop = true;
        BackColor = Ui.Background;
        ShowModel("xbox");
    }
    static Keys Code(string s)
    {
        Keys k;
        if (named.TryGetValue(s, out k))
            return k;
        if (s.Length == 1 && char.IsDigit(s[0]))
            return (Keys)s[0];
        if (s.StartsWith("Num", StringComparison.OrdinalIgnoreCase) && s.Length == 4 && char.IsDigit(s[3]))
            return (Keys)((int)Keys.NumPad0 + s[3] - '0');
        return Enum.TryParse<Keys>(s, true, out k) ? k : Keys.None;
    }
    public static string Token(Keys key)
    {
        if (key >= Keys.A && key <= Keys.Z || key >= Keys.F1 && key <= Keys.F12)
            return key.ToString();
        if (key >= Keys.D0 && key <= Keys.D9)
            return ((int)key - (int)Keys.D0).ToString();
        if (key >= Keys.NumPad0 && key <= Keys.NumPad9)
            return "Num" + ((int)key - (int)Keys.NumPad0);
        foreach (var pair in named)
            if (pair.Value == key)
                return pair.Key.Length == 1 ? "0x" + ((int)key).ToString("X2") : pair.Key;
        switch (key)
        {
        case Keys.Space:
            return "Space";
        case Keys.Enter:
            return "Enter";
        case Keys.Tab:
        case Keys.Up:
        case Keys.Down:
        case Keys.Left:
        case Keys.Right:
            return key.ToString();
        }
        return "0x" + ((int)key).ToString("X2");
    }
    internal static string Normalize(string value)
    {
        string s = value.Trim().ToUpperInvariant();
        if (s == "" || s == "NONE")
            return "";
        int vk;
        if (s.StartsWith("0X") &&
            int.TryParse(s.Substring(2), System.Globalization.NumberStyles.HexNumber,
                         System.Globalization.CultureInfo.InvariantCulture, out vk) &&
            vk > 0 && vk < 256)
            return Token((Keys)vk);
        switch (s)
        {
        case "LMB":
        case "LEFTMOUSE":
            return "Mouse1";
        case "RMB":
        case "RIGHTMOUSE":
            return "Mouse2";
        case "MMB":
        case "MIDDLEMOUSE":
            return "Mouse3";
        case "XBUTTON1":
            return "Mouse4";
        case "XBUTTON2":
            return "Mouse5";
        case "CONTROL":
            return "Ctrl";
        case "MENU":
            return "Alt";
        case "SPACEBAR":
            return "Space";
        case "RETURN":
            return "Enter";
        case "INS":
            s = "Insert";
            break;
        case "DEL":
            s = "Delete";
            break;
        case "PGUP":
            s = "PageUp";
            break;
        case "PGDN":
            s = "PageDown";
            break;
        case "CAPS":
            return "CapsLock";
        }
        if (s.StartsWith("ARROW_"))
            s = s.Substring(6);
        if (s.StartsWith("NUMPAD"))
            s = "Num" + s.Substring(6);
        Keys key = Code(s);
        return key == Keys.None ? s : Token(key);
    }

    internal static string[] Tokens(string text)
    {
        return (text ?? "").Split(',').Select(Normalize).Where(x => x.Length > 0).Distinct().ToArray();
    }

    public void PollKeyboard()
    {
        var now = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        for (int vk = 1; vk < 255; vk++)
            if ((GetAsyncKeyState(vk) & 0x8000) != 0)
                now.Add(Token((Keys)vk));
        if (!Live.SetEquals(now))
        {
            Live = now;
            Invalidate();
        }
    }

    internal string PartLabel(string id)
    {
        if (id == null)
            return "";
        var part = parts.FirstOrDefault(row => row[1] == id);
        return part == null ? id : part[2];
    }

    internal string[] ExtraKeys()
    {
        var covered = Pad ? parts.Select(row => row[1]).Concat(new[] { "leftx", "lefty", "rightx", "righty" })
                          : keyboard.Concat(navigation)
                                .Concat(numpad)
                                .SelectMany(row => row)
                                .Concat(mouse)
                                .Where(k => k != "_")
                                .Select(Normalize);
        return Bound.Keys.Except(covered, StringComparer.OrdinalIgnoreCase).ToArray();
    }

    const TextFormatFlags Align = TextFormatFlags.VerticalCenter | TextFormatFlags.NoPrefix |
                                  TextFormatFlags.EndEllipsis | TextFormatFlags.SingleLine;
    protected override void OnPaint(PaintEventArgs e)
    {
        base.OnPaint(e);
        zones.Clear();
        var g = e.Graphics;
        int x = 12, width = Width - 24;
        if (width < 20 || Height < 100)
            return;
        var title = TextCache.Render(Pad ? "手柄按键" : "键盘与鼠标", Ui.Heading);
        g.DrawImageUnscaled(title, x, 5);
        int legendX = x + title.Width + 16;
        foreach (var part in new[] { "已绑定", "选中", "按下" })
        {
            Color color = part == "按下" ? Ui.Now : part == "选中" ? Ui.FixedTone : Ui.Value;
            using (var brush = new SolidBrush(color)) g.FillRectangle(brush, legendX, 16, 8, 8);
            TextRenderer.DrawText(g, part, Font, new Rectangle(legendX + 11, 6, 50, 28), Ui.Text, Align);
            legendX += 66;
        }
        int y = 48;
        if (Pad)
        {
            int extrasHeight = 24 * ((ExtraKeys().Length + 9) / 10);
            int w = Math.Min(width, (Height - 155 - extrasHeight) * padArt.Width / padArt.Height);
            int h = w * padArt.Height / padArt.Width, left = (Width - w) / 2;
            if (w <= 0)
                return;
            g.DrawImage(padArt, left, y, w, h);
            foreach (var part in parts)
            {
                float scale = w / (float)padArt.Width;
                int cx = left + (int)((int.Parse(part[3]) + int.Parse(part[5]) / 2f) * scale);
                int cy = y + (int)((int.Parse(part[4]) + int.Parse(part[6]) / 2f) * scale);
                int keyWidth = Math.Max(part[2].Length > 1 ? 33 : 18, Math.Min(52, (int)(int.Parse(part[5]) * scale)));
                int keyHeight = Math.Max(16, Math.Min(24, (int)(int.Parse(part[6]) * scale)));
                Keycap(g, new Rectangle(cx - keyWidth / 2, cy - keyHeight / 2, keyWidth, keyHeight), part[1], part[2]);
            }
            y += h;
            DrawRow(g, new[] { "leftx", "lefty", "rightx", "righty" },
                    new[] { "左摇杆 ↔", "左摇杆 ↕", "右摇杆 ↔", "右摇杆 ↕" }, y, 25);
            y += 29;
        }
        else
        {
            int rowHeight = Math.Min(45, Math.Max(30, (Height - 148 - 24 * ((ExtraKeys().Length + 9) / 10)) / 7));
            int mainWidth = (int)(width * 0.65f), navWidth = (int)(width * 0.15f);
            for (int i = 0; i < keyboard.Length; i++)
            {
                DrawKeyboardGroup(g, keyboard[i], x, mainWidth - 5, y, rowHeight - 3);
                DrawKeyboardGroup(g, navigation[i], x + mainWidth, navWidth - 4, y, rowHeight - 3);
                DrawKeyboardGroup(g, numpad[i], x + mainWidth + navWidth, width - mainWidth - navWidth, y,
                                  rowHeight - 3);
                y += rowHeight;
            }
            y += 8;
            DrawRow(g, mouse, mouse.Select(ShortLabel).ToArray(), y, rowHeight - 3);
            y += rowHeight;
        }
        var extra = Bound.Keys.Where(k => !zones.ContainsKey(k)).ToArray();
        if (extra.Length > 0)
        {
            for (int i = 0; i < extra.Length; i += 10)
            {
                var group = extra.Skip(i).Take(10).ToArray();
                DrawRow(g, group, group, y, 22);
                y += 24;
            }
        }
        string focus = hover;
        if (focus == null && Live.Count > 0)
            focus = Live.FirstOrDefault(k => Bound.ContainsKey(k));
        if (focus == null)
            focus = Pad ? Selected : Tokens(Selected).FirstOrDefault();
        List<string> names;
        string detail = focus != null && Bound.TryGetValue(focus, out names) ? string.Join(" ／ ", names) : "未绑定";
        int footer = Math.Max(y + 3, Height - 65);
        TextRenderer.DrawText(g, (Pad ? PartLabel(focus) : focus ?? "") + "   " + detail, Font,
                              new Rectangle(x, footer, width, 27), Ui.Value, Align);
        string hint = Listening ? "正在录入   请按新键"
                                : "当前按下   " +
                                      (Live.Count == 0 ? "—" : string.Join(" + ", Pad ? Live.Select(PartLabel) : Live));
        TextRenderer.DrawText(g, hint, Font, new Rectangle(x, footer + 28, width, 25),
                              Listening ? Ui.FixedTone : Ui.Now, Align);
    }

    static float KeyWidth(string id)
    {
        switch (id)
        {
        case "Space":
            return 6;
        case "Shift":
        case "RShift":
        case "Enter":
        case "Backspace":
            return 2;
        case "Tab":
        case "CapsLock":
        case "Ctrl":
        case "RCtrl":
            return 1.5f;
        default:
            return 1;
        }
    }
    void DrawKeyboardGroup(Graphics g, string[] row, int x, int width, int y, int height)
    {
        float total = row.Sum(id => KeyWidth(id));
        float at = x;
        foreach (string id in row)
        {
            float next = at + width * KeyWidth(id) / total;
            if (id != "_")
                Keycap(g, new Rectangle((int)at, y, Math.Max(1, (int)next - (int)at - 2), height), Normalize(id),
                       ShortLabel(id));
            at = next;
        }
    }
    static string ShortLabel(string key)
    {
        if (key.StartsWith("Num") && key.Length == 4 && char.IsDigit(key[3]))
            return key.Substring(3);
        switch (key)
        {
        case "LWin":
        case "RWin":
            return "Win";
        case "RCtrl":
            return "Ctrl";
        case "RAlt":
            return "Alt";
        case "RShift":
            return "Shift";
        case "PageUp":
            return "Pg↑";
        case "PageDown":
            return "Pg↓";
        case "PrintScreen":
            return "Prt";
        case "Insert":
            return "Ins";
        case "Delete":
            return "Del";
        case "NumLock":
            return "Num";
        case "NumDivide":
            return "/";
        case "NumMultiply":
            return "*";
        case "NumDecimal":
            return ".";
        case "Backspace":
            return "退格";
        case "CapsLock":
            return "Caps";
        case "Space":
            return "空格";
        case "Up":
            return "↑";
        case "Down":
            return "↓";
        case "Left":
            return "←";
        case "Right":
            return "→";
        case "NumSubtract":
            return "−";
        case "NumAdd":
            return "+";
        case "Mouse1":
            return "鼠标左";
        case "Mouse2":
            return "鼠标右";
        case "Mouse3":
            return "中键";
        case "Mouse4":
            return "侧键 1";
        case "Mouse5":
            return "侧键 2";
        default:
            return key;
        }
    }

    void DrawRow(Graphics g, string[] tokens, string[] labels, int y, int h)
    {
        float unit = (Width - 24f) / labels.Sum(k => k == "空格" ? 6 : k.Length > 3 ? 3 : 2), x = 12;
        for (int i = 0; i < labels.Length; i++)
        {
            int units = labels[i] == "空格" ? 6 : labels[i].Length > 3 ? 3 : 2;
            float next = x + unit * units;
            Keycap(g, new Rectangle((int)x, y, Math.Max(1, (int)next - (int)x - 2), h), tokens[i], labels[i]);
            x = next;
        }
    }

    void Keycap(Graphics g, Rectangle r, string token, string label)
    {
        zones[token] = r;
        bool selected = Pad ? Selected == token : Tokens(Selected).Contains(token);
        bool live = Live.Contains(token), bound = Bound.ContainsKey(token);
        Color edge = live ? Ui.Now : selected ? Ui.FixedTone : bound ? Ui.Value : Ui.RuleColor;
        Color fill = live ? Ui.Now : selected ? Ui.FixedTone : bound ? Ui.SelectedBand : Ui.TitleBand;
        using (var brush = new SolidBrush(fill)) g.FillRectangle(brush, r);
        using (var pen = new Pen(token == hover ? Ui.Heading : edge))
            g.DrawRectangle(pen, r.X, r.Y, r.Width - 1, r.Height - 1);
        if (!Pad && bound && r.Height >= 30)
        {
            string action = Bound[token][0].Split('／')[0];
            if (r.Width < 65) {
                if (action.StartsWith("十字键")) action=action.Substring(3);
                else if (action=="上下车") action="乘车";
                else if (action.StartsWith("游戏设置")) action="设置";
                else if (action.StartsWith("飞行")) action=action.Substring(2);
                else if (action.Length>2) action=action.Substring(0,2);
            }
            var desc = new Rectangle(r.X + 1, r.Y + r.Height / 2, r.Width - 2, r.Height / 2);
            TextRenderer.DrawText(g, action, Font, desc, live || selected ? Ui.Background : Ui.Value,
                                  TextFormatFlags.VerticalCenter | TextFormatFlags.SingleLine | TextFormatFlags.HorizontalCenter | TextFormatFlags.NoPadding);
            r.Height /= 2;
        }
        TextRenderer.DrawText(g, label, Font, r,
                              live || selected ? Ui.Background
                              : bound          ? Ui.Heading
                                               : Ui.Dim,
                              Align | TextFormatFlags.HorizontalCenter | TextFormatFlags.NoPadding);
    }

    protected override void OnMouseMove(MouseEventArgs e)
    {
        base.OnMouseMove(e);
        string key = zones.FirstOrDefault(p => p.Value.Contains(e.Location)).Key;
        if (hover != key)
        {
            hover = key;
            Cursor = key == null ? Cursors.Default : Cursors.Hand;
            Invalidate();
        }
    }
    protected override void OnMouseLeave(EventArgs e)
    {
        base.OnMouseLeave(e);
        hover = null;
        Invalidate();
    }
    protected override void OnMouseDown(MouseEventArgs e)
    {
        base.OnMouseDown(e);
        Focus();
        if (InputClick == null)
            return;
        if (e.Button != MouseButtons.Left && (!Listening || Pad))
            return;
        if (!Pad && e.Button != MouseButtons.Left)
        {
            InputClick(e.Button == MouseButtons.Right      ? "Mouse2"
                       : e.Button == MouseButtons.Middle   ? "Mouse3"
                       : e.Button == MouseButtons.XButton1 ? "Mouse4"
                                                           : "Mouse5");
            return;
        }
        foreach (var p in zones)
            if (p.Value.Contains(e.Location))
            {
                InputClick(p.Key);
                return;
            }
    }
    protected override void Dispose(bool disposing)
    {
        if (disposing)
            padArt.Dispose();
        base.Dispose(disposing);
    }
}
}
