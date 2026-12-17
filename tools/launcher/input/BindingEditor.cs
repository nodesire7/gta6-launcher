using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Windows.Forms;

namespace LarpZhLauncher
{
internal sealed class BindingEditor : Form
{
    readonly string root;
    readonly Button keyTab = new Button(), padTab = new Button();
    readonly Button refresh = new Button();
    bool IsPad;
    string editingToken;
    readonly ContextMenuStrip choices = new ContextMenuStrip { ShowImageMargin = false };
    readonly DataGridView grid = new DataGridView();
    readonly ComboBox devices = new ComboBox(), prompts = new ComboBox();
    readonly Label status =
        new Label { AutoSize = false, Dock = DockStyle.Bottom, Height = 32, TextAlign = ContentAlignment.MiddleLeft };
    readonly Timer timer = new Timer { Interval = 36 };
    readonly InputDiagram diagram = new InputDiagram();
    readonly Dictionary<string, string> changes = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
    readonly Dictionary<string, string> padMap = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
    readonly Dictionary<string, string> standardPad = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
    readonly List<uint> ids = new List<uint>();
    readonly CheckBox addKey = new CheckBox { Text = "追加备用键", AutoSize = true };
    PadDevice device;
    int openedIndex = -1;
    bool capture, armed, padDirty, promptDirty, loading;
    string Key
    {
        get {
            return grid.CurrentRow == null ? null : (string)grid.CurrentRow.Tag;
        }
    }
    internal BindingEditor(string root, string title)
    {
        this.root = root;
        Text = "按键设置 · " + title;
        Font = new Font("Microsoft YaHei UI", 9);
        StartPosition = FormStartPosition.CenterParent;
        ClientSize = new Size(1080, 640);
        MinimumSize = new Size(820, 570);
        KeyPreview = true;
        BackColor = Ui.Background;
        ForeColor = Ui.Text;
        Padding = new Padding(12, 8, 12, 8);
        var head = new FlowLayoutPanel { Dock = DockStyle.Top, Height = 45, BackColor = Ui.TitleBand,
                                         Padding = new Padding(6, 4, 0, 0) };
        StyleButton(keyTab, "键盘和鼠标", delegate { SelectInput(false); });
        StyleButton(padTab, "手柄", delegate { SelectInput(true); });
        head.Controls.AddRange(new Control[] { keyTab, padTab });
        head.Controls.Add(new Label { Text = "游戏内按键提示", AutoSize = true, Margin = new Padding(22, 7, 4, 0) });
        prompts.DropDownStyle = ComboBoxStyle.DropDownList;
        prompts.Items.AddRange(InputProfile.PromptNames);
        string val;
        InputProfile.Ini(Path.Combine(root, "options.ini")).TryGetValue("prompts", out val);
        prompts.SelectedIndex = Math.Max(0, Array.IndexOf(InputProfile.Prompts, val));
        head.Controls.Add(prompts);
        prompts.SelectedIndexChanged += delegate
        {
            promptDirty = true;
        };
        FormBorderStyle = FormBorderStyle.None;
        var titleBar = new Panel { Dock = DockStyle.Top, Height = 38, BackColor = Ui.TitleBand };
        titleBar.Paint += delegate(object sender, PaintEventArgs e)
        {
            e.Graphics.DrawImageUnscaled(TextCache.Render(Text, Ui.Heading), 12, 5);
        };
        titleBar.MouseDown += delegate(object sender, MouseEventArgs e)
        {
            if (e.Button == MouseButtons.Left)
            {
                Native.ReleaseCapture();
                Native.SendMessage(Handle, 0xA1, (IntPtr)2, IntPtr.Zero);
            }
        };
        var dismiss = Button("×", delegate { Close(); });
        dismiss.AutoSize = false;
        dismiss.Dock = DockStyle.Right;
        dismiss.Width = 38;
        titleBar.Controls.Add(dismiss);
        var body = new Panel { Dock = DockStyle.Fill };
        var top = new FlowLayoutPanel { Dock = DockStyle.Top, Height = 39, Padding = new Padding(0, 4, 0, 0) };
        top.Controls.Add(addKey);
        devices.Width = 200;
        devices.DropDownStyle = ComboBoxStyle.DropDownList;
        top.Controls.Add(devices);
        StyleButton(refresh, "刷新手柄", delegate { Rescan(); });
        top.Controls.Add(refresh);
        var panel = new TableLayoutPanel { Dock = DockStyle.Fill, ColumnCount = 2, RowCount = 1 };
        panel.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 32));
        panel.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 68));
        grid.Dock = DockStyle.Fill;
        grid.ReadOnly = true;
        grid.AllowUserToAddRows = false;
        grid.AllowUserToDeleteRows = false;
        grid.MultiSelect = false;
        grid.RowHeadersVisible = false;
        grid.SelectionMode = DataGridViewSelectionMode.FullRowSelect;
        grid.AutoSizeColumnsMode = DataGridViewAutoSizeColumnsMode.Fill;
        grid.Columns.Add("action", "游戏操作");
        grid.Columns.Add("binding", "当前按键");
        foreach (DataGridViewColumn c in grid.Columns)
            c.SortMode = DataGridViewColumnSortMode.NotSortable;
        grid.BackgroundColor = Ui.Background;
        grid.BorderStyle = BorderStyle.None;
        grid.CellBorderStyle = DataGridViewCellBorderStyle.SingleHorizontal;
        grid.GridColor = Ui.RuleColor;
        grid.EnableHeadersVisualStyles = false;
        grid.ColumnHeadersBorderStyle = DataGridViewHeaderBorderStyle.None;
        grid.ColumnHeadersDefaultCellStyle.BackColor = Ui.TitleBand;
        grid.ColumnHeadersDefaultCellStyle.ForeColor = Ui.Dim;
        grid.DefaultCellStyle.BackColor = Ui.Background;
        grid.DefaultCellStyle.ForeColor = Ui.Text;
        grid.DefaultCellStyle.SelectionBackColor = Ui.SelectedBand;
        grid.DefaultCellStyle.SelectionForeColor = Ui.Heading;
        grid.Columns[1].DefaultCellStyle.ForeColor = Ui.Value;
        grid.Columns[0].FillWeight = 54;
        grid.Columns[1].FillWeight = 46;
        grid.RowTemplate.Height = Ui.RowH;
        grid.CellFormatting += delegate(object sender, DataGridViewCellFormattingEventArgs e)
        {
            if (!IsPad || e.RowIndex < 0 || e.ColumnIndex != 1)
                return;
            string action = grid.Rows[e.RowIndex].Tag as string;
            if (action == null || !padMap.ContainsKey(action))
                return;
            e.Value = diagram.PartLabel(PadPart(action)) + "  ·  " + padMap[action];
            e.FormattingApplied = true;
        };
        grid.SelectionChanged += delegate
        {
            capture = false;
            editingToken = null;
            ShowSelection();
        };
        grid.CellClick += delegate(object sender, DataGridViewCellEventArgs e)
        {
            if (e.RowIndex >= 0)
                BeginRow(grid.Rows[e.RowIndex], null);
        };
        grid.KeyDown += delegate(object sender, KeyEventArgs e)
        {
            if (e.KeyCode == Keys.Enter && !capture)
            {
                e.SuppressKeyPress = true;
                StartCapture();
            }
        };
        panel.Controls.Add(grid, 0, 0);
        diagram.Dock = DockStyle.Fill;
        var chart = new Panel { Dock = DockStyle.Fill, AutoScroll = true };
        diagram.Dock = DockStyle.Top;
        chart.Controls.Add(diagram);
        chart.Resize += delegate
        {
            SizeDiagram();
        };
        panel.Controls.Add(chart, 1, 0);
        diagram.InputClick += ClickDiagram;
        body.Controls.Add(panel);
        body.Controls.Add(top);

        var bottom =
            new FlowLayoutPanel { Dock = DockStyle.Bottom, Height = 42, FlowDirection = FlowDirection.RightToLeft };
        bottom.Controls.Add(Button("保存设置", delegate { Save(); }));
        bottom.Controls.Add(Button("关闭", delegate { Close(); }));
        bottom.Controls.Add(Button("取消录入", delegate {
            capture = false;
            editingToken = null;
            ShowSelection();
            status.Text = "已取消录入";
        }));
        Controls.Add(body);
        Controls.Add(head);
        Controls.Add(titleBar);
        Controls.Add(status);
        Controls.Add(bottom);
        foreach (var box in new[] { devices, prompts })
        {
            box.FlatStyle = FlatStyle.Flat;
            box.BackColor = Ui.TitleBand;
            box.ForeColor = Ui.Text;
        }
        choices.BackColor = Ui.TitleBand;
        choices.ForeColor = Ui.Text;

        devices.SelectedIndexChanged += delegate
        {
            if (!loading && devices.SelectedIndex >= 0)
                OpenDevice();
        };
        devices.Visible = refresh.Visible = false;
        FormClosing += delegate(object o, FormClosingEventArgs e)
        {
            if ((changes.Count != 0 || padDirty || promptDirty) &&
                MessageBox.Show(this, "放弃尚未保存的改动？", Text, MessageBoxButtons.YesNo) != DialogResult.Yes)
                e.Cancel = true;
        };
        FormClosed += delegate
        {
            choices.Dispose();
            timer.Stop();
            timer.Dispose();
            if (device != null)
                device.Dispose();
        };
        timer.Tick += delegate
        {
            Poll();
        };
        timer.Start();
        SelectInput(false);
    }
    static Button Button(string text, Action click)
    {
        var button = new Button();
        StyleButton(button, text, click);
        return button;
    }

    static void StyleButton(Button button, string text, Action click)
    {
        button.Text = text;
        button.AutoSize = true;
        button.FlatStyle = FlatStyle.Flat;
        button.FlatAppearance.BorderColor = Ui.BorderColor;
        button.FlatAppearance.MouseOverBackColor = Ui.SelectedBand;
        button.BackColor = Ui.TitleBand;
        button.ForeColor = Ui.Text;
        button.Click += delegate
        {
            click();
        };
    }

    protected override void WndProc(ref Message m)
    {
        base.WndProc(ref m);
        if (m.Msg != 0x84 || (int)m.Result != 1)
            return;
        var point =
            PointToClient(new Point(unchecked((short)(long)m.LParam), unchecked((short)((long)m.LParam >> 16))));
        bool right = point.X >= Width - 6, bottom = point.Y >= Height - 6;
        if (right || bottom)
            m.Result = (IntPtr)(right && bottom ? 17 : right ? 11 : 15);
    }

    string PadPart(string action)
    {
        string binding;
        if (padMap.TryGetValue(action, out binding))
        {
            if (standardPad.ContainsKey(action) && standardPad[action] == binding)
                return action;
            foreach (var part in standardPad)
                if (part.Value == binding)
                    return part.Key;
            if (standardPad.Count > 0)
                return binding;
        }
        return action;
    }

    void SelectInput(bool pad)
    {
        capture = false;
        editingToken = null;
        choices.Close();
        IsPad = pad;
        keyTab.BackColor = pad ? Ui.TitleBand : Ui.SelectedBand;
        padTab.BackColor = pad ? Ui.SelectedBand : Ui.TitleBand;
        keyTab.ForeColor = pad ? Ui.Dim : Ui.Value;
        padTab.ForeColor = pad ? Ui.Value : Ui.Dim;
        devices.Visible = refresh.Visible = pad;
        addKey.Visible = !pad;
        if (pad && device == null)
            Rescan();
        else
            ReloadGrid();
    }

    void BeginRow(DataGridViewRow row, string token)
    {
        grid.CurrentCell = row.Cells[1];
        editingToken = token;
        if (token == null && !IsPad && !addKey.Checked)
            editingToken = InputDiagram.Tokens(Convert.ToString(row.Cells[1].Value)).FirstOrDefault();
        StartCapture();
    }

    void ClickDiagram(string token)
    {
        if (capture && !IsPad)
        {
            SetKey(token);
            return;
        }
        var rows = grid.Rows.Cast<DataGridViewRow>()
                       .Where(row => IsPad ? PadPart((string)row.Tag) == token && padMap.ContainsKey((string)row.Tag)
                                           : InputDiagram.Tokens(Convert.ToString(row.Cells[1].Value))
                                                 .Contains(token, StringComparer.OrdinalIgnoreCase))
                       .ToList();
        if (rows.Count == 1)
        {
            BeginRow(rows[0], token);
            return;
        }
        if (rows.Count == 0 && !IsPad && token == "F10" && InputProfile.OfficialKeys(root))
        {
            status.Text = "F10 打开游戏内设置，是此线路固定的快捷键。";
            return;
        }
        if (rows.Count == 0 && IsPad)
        {
            var row = grid.Rows.Cast<DataGridViewRow>().FirstOrDefault(r => (string)r.Tag == token);
            if (row != null)
                BeginRow(row, null);
            return;
        }
        if (rows.Count == 0 && InputProfile.OfficialKeys(root) && (token == "Mouse1" || token == "Mouse2"))
        {
            string action = token == "Mouse1" ? "shoot_key" : "aim_key";
            BeginRow(grid.Rows.Cast<DataGridViewRow>().First(r => (string)r.Tag == action), null);
            status.Text = "鼠标主键由游戏固定；请按新的键盘备用键。";
            return;
        }
        choices.Items.Clear();
        // An unused key can be assigned directly. Shared keys need an explicit action.
        foreach (var row in rows.Count == 0 ? grid.Rows.Cast<DataGridViewRow>() : rows)
        {
            var target = row;
            var item = choices.Items.Add(Convert.ToString(target.Cells[0].Value));
            item.Click += delegate
            {
                BeginRow(target, rows.Count == 0 ? null : token);
                if (rows.Count == 0)
                    SetKey(token);
            };
        }
        choices.Show(diagram, diagram.PointToClient(Cursor.Position));
    }

    void UpdateBindings()
    {
        diagram.Bound.Clear();
        foreach (DataGridViewRow row in grid.Rows)
        {
            string value = Convert.ToString(row.Cells[1].Value);
            if (row.Tag == null || value == "待录入")
                continue;
            string action = Convert.ToString(row.Cells[0].Value);
            foreach (string token in IsPad ? new[] { PadPart((string)row.Tag) } : InputDiagram.Tokens(value))
            {
                List<string> actions;
                if (!diagram.Bound.TryGetValue(token, out actions))
                    diagram.Bound[token] = actions = new List<string>();
                actions.Add(action);
            }
        }
        if (!IsPad && InputProfile.OfficialKeys(root))
        {
            foreach (string key in new[] { "Mouse1", "Mouse2", "F10" })
            {
                List<string> actions;
                if (!diagram.Bound.TryGetValue(key, out actions))
                    diagram.Bound[key] = actions = new List<string>();
                actions.Add(key == "F10"      ? "游戏设置（固定）"
                            : key == "Mouse1" ? "射击／油门（固定）"
                                              : "瞄准／刹车（固定）");
            }
        }
        SizeDiagram();
        diagram.Invalidate();
    }

    void SizeDiagram()
    {
        if (diagram.Parent == null)
            return;
        int extras = diagram.ExtraKeys().Length;
        diagram.Height = Math.Max(diagram.Parent.ClientSize.Height, (IsPad ? 370 : 420) + 24 * ((extras + 9) / 10));
    }

    void Rescan()
    {
        if (padDirty && !Save())
            return;
        try
        {
            if (device == null)
                device = new PadDevice();
            loading = true;
            devices.Items.Clear();
            ids.Clear();
            foreach (var pair in device.Devices())
            {
                ids.Add(pair.Key);
                devices.Items.Add(pair.Value);
            }
            if (ids.Count > 0)
            {
                devices.SelectedIndex = 0;
                OpenDevice();
            }
            else
            {
                padMap.Clear();
                standardPad.Clear();
                diagram.ShowModel("xbox");
                status.Text = "连接手柄后点“刷新手柄”；可先点图查看游戏按键。";
            }
        }
        catch (Exception ex)
        {
            status.Text = "读取手柄失败：" + ex.Message;
        }
        finally
        {
            loading = false;
            ReloadGrid();
        }
    }
    void OpenDevice()
    {
        try
        {
            if (padDirty && !Save())
            {
                loading = true;
                devices.SelectedIndex = openedIndex;
                loading = false;
                return;
            }
            openedIndex = -1;
            padMap.Clear();
            device.Open(ids[devices.SelectedIndex]);
            diagram.ShowModel(device.ArtModel);
            standardPad.Clear();
            foreach (string entry in device.DefaultMap.Split(',').Skip(2))
            {
                var fields = entry.Split(':');
                if (fields.Length == 2 &&
                    System.Text.RegularExpressions.Regex.IsMatch(fields[1], @"^([+-]?a\d+~?|b\d+|h\d+\.\d+)$"))
                    standardPad[fields[0]] = fields[1];
            }
            openedIndex = devices.SelectedIndex;
            string file = InputProfile.PadFile(root);
            string row =
                (File.Exists(file) ? File.ReadAllLines(file) : new string[0])
                    .LastOrDefault(x => x.StartsWith(device.Guid + ",", StringComparison.OrdinalIgnoreCase)) ??
                device.DefaultMap;
            foreach (string token in row.Split(',').Skip(2))
            {
                int p = token.IndexOf(':');
                if (p > 0)
                    padMap[token.Substring(0, p)] = token.Substring(p + 1);
            }
            status.Text = "点手柄图上的按钮或左侧操作，然后按下新的手柄键。";
            ReloadGrid();
        }
        catch (Exception ex)
        {
            status.Text = ex.Message;
        }
    }
    internal static string[] KeyRows(bool official)
    {
        if (!official)
            return ("MoveUp|向前|W;MoveDown|向后|S;MoveLeft|向左|A;MoveRight|向右|D;A|A／确认|Enter;B|B／返回|" +
                    "Backspace;X|X|Space;Y|Y／上下车|F;LB|LB|Tab;RB|RB|Q;LT|LT／瞄准|Mouse2;RT|RT／射击|Mouse1;LS|" +
                    "左摇杆按下|Ctrl;RS|右摇杆按下|Mouse3;Menu|菜单|Esc;View|视图|V;DpadUp|十字键上|Up;DpadDown|" +
                    "十字键下|Down;DpadLeft|十字键左|Left;DpadRight|十字键右|Right")
                .Split(';');
        return ("move_up|向前|W;move_down|向后|S;move_left|向左|A;move_right|向右|D;sprint|跳跃／A|Space;jump|" +
                "近战／X|B;crouch|冲刺／LS|Shift;reload|蹲下／B|Ctrl;enter_vehicle|上下车|F, " +
                "E;interact|互动|none;cover|掩体|Q, " +
                "Mouse3;weapon_wheel|武器轮盘|Tab;aim_key|瞄准|Z;shoot_key|射击|X;look_behind|回头|C;focus|特殊能力|" +
                "CapsLock;confirm|确认|Enter;cancel|返回|Backspace;view|视图|V, " +
                "M;menu|菜单|Esc;pause|暂停|P;map|地图|none;dpad_up|十字键上|Up, " +
                "T;dpad_down|十字键下|Down;dpad_left|十字键左|Left;dpad_right|十字键右|Right;handbrake|手刹|Space;" +
                "walk|行走|G;horn|鸣笛|G;radio_wheel|电台|Q;headlights|车灯|H;left_stick_drag|左摇杆拖动|Mouse4;" +
                "right_stick_drag|右摇杆拖动|R, Mouse5;right_stick_mouse|鼠标控制右摇杆|Alt")
            .Split(';');
    }
    internal static string FlightName(string key)
    {
        switch (key.ToLowerInvariant())
        {
        case "flight_throttle_up":
            return "飞行加速";
        case "flight_throttle_down":
            return "飞行减速";
        case "flight_yaw_left":
            return "向左偏航";
        case "flight_yaw_right":
            return "向右偏航";
        case "flight_pitch_up":
            return "抬高机头";
        case "flight_pitch_down":
            return "压低机头";
        case "flight_roll_left":
            return "向左翻滚";
        case "flight_roll_right":
            return "向右翻滚";
        case "flight_fire":
            return "飞行射击";
        case "flight_gear":
            return "起落架";
        default:
            return "飞行 " + key.Substring(7);
        }
    }
    void ReloadGrid()
    {
        grid.Rows.Clear();
        diagram.Live.Clear();
        diagram.Pad = IsPad;
        if (IsPad)
        {
            for (int i = 0; i < InputProfile.Pad.Length; i++)
            {
                string key = InputProfile.Pad[i], val;
                padMap.TryGetValue(key, out val);
                Row(key, InputProfile.Caps[i] + " · " + InputProfile.Labels[i], val ?? "待录入");
            }
            foreach (var extra in padMap.Where(
                         p => !InputProfile.Pad.Contains(p.Key) &&
                              System.Text.RegularExpressions.Regex.IsMatch(p.Value, @"^([+-]?a\d+~?|b\d+|h\d+\.\d+)$")))
                Row(extra.Key, extra.Key, extra.Value);
        }
        else
        {
            var values = InputProfile.Ini(InputProfile.KeyFile(root));
            bool official = InputProfile.OfficialKeys(root);
            var entries = KeyRows(official).ToList();
            if (!official && Paths.TrackIdentity(root) == "lowvram")
                entries.AddRange(("Sprint|冲刺|Shift;LookUp|视角向上|none;LookDown|视角向下|none;LookLeft|视角向左|" +
                                  "none;LookRight|视角向右|none")
                                     .Split(';'));
            foreach (var k in values.Keys.Where(x => x.StartsWith("flight_", StringComparison.OrdinalIgnoreCase) &&
                                                     x != "flight_mouse"))
                entries.Add(k + "|" + FlightName(k) + "|none");
            foreach (string item in entries)
            {
                var a = item.Split('|');
                string val;
                if (!changes.TryGetValue(a[0], out val) && !values.TryGetValue(a[0], out val))
                    val = a[2];
                Row(a[0], a[1], val);
            }
            status.Text = "点已绑定键或左侧操作，再按新键。一个键有多个用途时可选择要修改的操作。";
        }
        UpdateBindings();
        ShowSelection();
    }
    void Row(string key, string name, string value)
    {
        int i = grid.Rows.Add(name, value);
        grid.Rows[i].Tag = key;
    }
    void ShowSelection()
    {
        diagram.Selected = Key == null ? ""
                           : IsPad     ? PadPart(Key)
                                       : editingToken ?? Convert.ToString(grid.CurrentRow.Cells[1].Value);
        diagram.Listening = capture;
        diagram.Invalidate();
    }
    void StartCapture()
    {
        if (Key == null)
            return;
        if (IsPad && (device == null || ids.Count == 0 || !device.Connected))
        {
            status.Text = "请连接手柄并点击刷新";
            return;
        }
        capture = true;
        armed = false;
        status.Text = IsPad ? "松开手柄按钮，再按目标键；摇杆横轴向右、纵轴向下推。"
                            : "请按键盘键或点击右侧键盘图，也可在图中按鼠标右键／中键。";
        ShowSelection();
        diagram.Focus();
    }
    void SetKey(string value)
    {
        if (Key == null)
            return;
        string old = Convert.ToString(grid.CurrentRow.Cells[1].Value);
        if (editingToken != null)
        {
            var replaced = old.Split(',').Select(x => InputDiagram.Normalize(x) == editingToken ? value : x.Trim());
            value = string.Join(", ", replaced.Distinct(StringComparer.OrdinalIgnoreCase));
        }
        else if (addKey.Checked && old != "none" && old.Length > 0)
            value = string.Join(", ", old.Split(',')
                                          .Select(x => x.Trim())
                                          .Concat(new[] { value })
                                          .Distinct(StringComparer.OrdinalIgnoreCase));
        changes[Key] = value;
        grid.CurrentRow.Cells[1].Value = value;
        capture = false;
        editingToken = null;
        UpdateBindings();
        ShowSelection();
        status.Text = "已修改「" + grid.CurrentRow.Cells[0].Value + "」，保存设置后生效。";
    }
    protected override bool ProcessCmdKey(ref Message m, Keys data)
    {
        if (capture && !IsPad)
        {
            SetKey(InputDiagram.Token(data & Keys.KeyCode));
            return true;
        }
        return base.ProcessCmdKey(ref m, data);
    }
    void Poll()
    {
        if (!ContainsFocus || !Visible)
            return;
        if (!IsPad)
        {
            diagram.PollKeyboard();
            return;
        }
        if (device == null || ids.Count == 0)
            return;
        if (!device.Connected)
        {
            diagram.Live.Clear();
            diagram.Invalidate();
            capture = false;
            status.Text = "手柄已断开，请重连后刷新";
            return;
        }
        ApplyPadInput(device.Pressed());
    }
    void ApplyPadInput(List<string> inputs)
    {
        diagram.Live.Clear();
        foreach (var pair in padMap)
            if (inputs.Any(v => v == pair.Value || (v.StartsWith("+a") || v.StartsWith("-a")) &&
                                                       v.Substring(1) == pair.Value.TrimEnd('~')))
                diagram.Live.Add(PadPart(pair.Key));
        if (capture && inputs.Count == 0)
            armed = true;
        if (capture && armed && inputs.Count == 1 && Key != null)
        {
            string v = inputs[0];
            bool stick = Key.EndsWith("x") && Key.Length > 1 || Key.EndsWith("y") && Key.Length > 1;
            if (stick && !(v.StartsWith("+a") || v.StartsWith("-a")))
                return;
            v = device.AxisBinding(v, stick, Key.EndsWith("trigger"));
            padMap[Key] = v;
            grid.CurrentRow.Cells[1].Value = v;
            padDirty = true;
            capture = false;
            editingToken = null;
            UpdateBindings();
            ShowSelection();
            status.Text = "已录入 " + v + "，保存后生效。";
        }
        diagram.Invalidate();
    }
    bool Save()
    {
        try
        {
            var opts = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            if (promptDirty)
                opts["prompts"] = InputProfile.Prompts[prompts.SelectedIndex];
            if (changes.Count > 0)
            {
                if (InputProfile.OfficialKeys(root))
                {
                    changes["profile"] = "custom";
                    changes["enabled"] = "1";
                }
                else if (Paths.TrackIdentity(root) == "amd")
                    opts["darner_mouse"] = "on";
                InputProfile.Patch(InputProfile.KeyFile(root), changes);
            }
            if (padDirty)
            {
                if (!padMap.ContainsKey("a"))
                    throw new IOException("请先设置手柄 A／确认键");
                string path = InputProfile.PadFile(root);
                var lines = File.Exists(path) ? File.ReadAllLines(path).ToList() : new List<string>();
                lines.RemoveAll(x => x.StartsWith(device.Guid + ",", StringComparison.OrdinalIgnoreCase));
                padMap["platform"] = "Windows";
                lines.Add(device.Guid + "," + device.Name + "," +
                          string.Join(",", padMap.Select(p => p.Key + ":" + p.Value)) + ",");
                InputProfile.Write(path, string.Join("\r\n", lines) + "\r\n");
                padDirty = false;
            }
            InputProfile.Patch(Path.Combine(root, "options.ini"), opts);
            changes.Clear();
            promptDirty = false;
            capture = false;
            editingToken = null;
            ShowSelection();
            status.Text = "已保存到 " + Path.GetFileName(root) + "，下次启动游戏生效。";
            return true;
        }
        catch (Exception ex)
        {
            MessageBox.Show(this, ex.Message, "保存按键失败");
            return false;
        }
    }
}
}
