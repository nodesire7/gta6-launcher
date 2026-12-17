using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;

namespace LarpZhLauncher
{
    // The unified input profile is the single user-facing key configuration for all six
    // tracks. It lives under <game parent>\seting\input-profile.ini (for this launcher's
    // F:\Game\GTA 6\Gamefile that is F:\Game\GTA 6\seting\input-profile.ini). Each track
    // adapter translates the semantic profile into the native files its engine reads.
    internal sealed class UnifiedField
    {
        public string Section;
        public string Key;
        public string Label;
        public string Default;
        public string Id { get { return Section + "." + Key; } }
    }

    internal sealed class UnifiedReport
    {
        public string id = "";
        public string name = "";
        public bool installed;
        public string status = "ok";
        public string file = "";
        public string message = "";
        public List<string> unsupported = new List<string>();
        public List<string> notes = new List<string>();
    }

    internal sealed class UnifiedStatus
    {
        public bool enabled = true;
        public string profile = "";
        public string directory = "";
        public string version = "1";
        public string error = "";
        public List<UnifiedReport> tracks = new List<UnifiedReport>();
        public List<UnifiedRow> rows = new List<UnifiedRow>();
    }

    internal sealed class UnifiedRow
    {
        public string id;
        public string label;
        public string value;
        public string kind = "key";
    }

    internal static class UnifiedInput
    {
        internal const string Marker = "GTA6 Launcher unified input";
        internal const string Version = "1";
        static readonly Regex TokenRegex = new Regex(@"^(?:[A-Za-z0-9_]+|0x[0-9A-Fa-f]{1,2})$");
        static readonly string[] TrackOrder = { "vodka", "morebetter", "nvidia", "victory", "amd", "lowvram" };

        internal static readonly UnifiedField[] Fields = BuildFields();
        static readonly Dictionary<string, string> Defaults = BuildDefaults();
        static readonly string[] KeyAliases = { "a","b","x","y","lb","rb","ls","rs","lt","rt","menu","view",
            "dpadup","dpaddown","dpadleft","dpadright","focus","rightstickmouse","headlights","quickthrow",
            "switchshoulder","dive","vehicleaim","horn","handbrake","aircraftyawleft","aircraftyawright",
            "aircraftpitchforward","aircraftpitchback","aircraftgear","lookup","lookdown","lookleft","lookright",
            "moveup","movedown","moveleft","moveright","sprint","cursor" };

        static UnifiedField F(string section, string key, string label, string def)
        {
            UnifiedField f = new UnifiedField();
            f.Section = section; f.Key = key; f.Label = label; f.Default = def;
            return f;
        }

        static UnifiedField[] BuildFields()
        {
            return new UnifiedField[] {
                F("Movement", "move_forward", "前进（步行；驾驶默认油门）", "W"),
                F("Movement", "move_backward", "后退（步行；驾驶默认刹车/倒车）", "S"),
                F("Movement", "move_left", "向左（步行；驾驶默认左转）", "A"),
                F("Movement", "move_right", "向右（步行；驾驶默认右转）", "D"),
                F("Movement", "sprint", "奔跑 / 冲刺", "Shift"),
                F("Movement", "jump", "跳跃", "Space"),
                F("Vehicle", "accelerate", "载具油门（加速）", "W"),
                F("Vehicle", "brake", "载具刹车 / 倒车", "S"),
                F("Vehicle", "steer_left", "载具左转", "A"),
                F("Vehicle", "steer_right", "载具右转", "D"),
                F("Vehicle", "handbrake", "载具手刹", "Space"),
                F("Vehicle", "lean_forward", "载具前倾（引擎固定 Shift）", "Shift"),
                F("Vehicle", "lean_backward", "载具后倾（引擎固定 Ctrl）", "Ctrl"),
                F("VehicleExtra", "horn", "鸣笛", "G"),
                F("VehicleExtra", "radio", "电台 / 载具菜单", "Q"),
                F("VehicleExtra", "headlights", "车灯", "H"),
                F("Mouse", "aim", "瞄准", "Mouse2"),
                F("Mouse", "shoot", "射击", "Mouse1"),
                F("Actions", "melee", "近战", "X"),
                F("Actions", "reload", "装弹", "R"),
                F("Actions", "cancel", "取消 / 返回", "Backspace"),
                F("Actions", "confirm", "确认", "Enter"),
                F("Actions", "enter_vehicle", "进入 / 离开载具", "F"),
                F("Actions", "interact", "互动", "E"),
                F("Actions", "cover", "掩体", "Q, Mouse5"),
                F("Actions", "weapon_wheel", "武器轮盘", "Tab"),
                F("Actions", "look_behind", "回头看", "C, Mouse3"),
                F("Actions", "focus", "特殊能力 / Focus", "CapsLock, Mouse4"),
                F("Actions", "crouch", "蹲下 / 潜行", "Ctrl"),
                F("Actions", "walk", "慢走", "none"),
                F("Actions", "pause", "暂停", "P"),
                F("Actions", "map", "地图", "M"),
                F("Actions", "view", "视角 / 视图", "V"),
                F("Actions", "menu", "菜单", "Esc"),
                F("Actions", "dpad_up", "十字键上", "Up"),
                F("Actions", "dpad_down", "十字键下", "Down"),
                F("Actions", "dpad_left", "十字键左", "Left"),
                F("Actions", "dpad_right", "十字键右", "Right"),
                F("Actions", "partial_trigger", "半按扳机（软扳机）", "N"),
                F("Actions", "right_stick_mouse", "鼠标控制右摇杆", "Alt"),
                F("Actions", "left_stick_drag", "鼠标拖动左摇杆", "none"),
                F("Actions", "right_stick_drag", "鼠标拖动右摇杆", "none"),
                F("Actions", "look_up", "右摇杆上 / 视角上", "I"),
                F("Actions", "look_down", "右摇杆下 / 视角下", "K"),
                F("Actions", "look_left", "右摇杆左 / 视角左", "J"),
                F("Actions", "look_right", "右摇杆右 / 视角右", "L"),
                F("Extras", "quick_throw", "快速投掷 / 引爆", "G"),
                F("Extras", "switch_shoulder", "切换肩视角", "X"),
                F("Extras", "dive", "扑倒 / 俯冲", "Ctrl"),
                F("Extras", "vehicle_aim", "载具瞄准（驾车射击）", "Mouse2"),
                F("Aircraft", "throttle_up", "飞机加速 / 爬升", "W"),
                F("Aircraft", "throttle_down", "飞机减速 / 下降", "S"),
                F("Aircraft", "yaw_left", "飞机左偏航", "Q"),
                F("Aircraft", "yaw_right", "飞机右偏航", "E"),
                F("Aircraft", "pitch_up", "飞机抬头", "Ctrl"),
                F("Aircraft", "pitch_down", "飞机低头", "Shift"),
                F("Aircraft", "roll_left", "飞机左滚", "A"),
                F("Aircraft", "roll_right", "飞机右滚", "D"),
                F("Aircraft", "fire", "飞机开火", "Space"),
                F("Aircraft", "gear", "起落架", "G")
            };
        }

        static Dictionary<string, string> BuildDefaults()
        {
            Dictionary<string, string> d = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            foreach (UnifiedField f in Fields) d[f.Id] = f.Default;
            d["General.enabled"] = "1";
            d["General.version"] = Version;
            d["General.default_profile"] = "keyboard_mouse";
            d["Vehicle.keyboard_driving"] = "1";
            d["Controller.enabled"] = "1";
            d["Controller.profile"] = "shared";
            return d;
        }

        static string Default(string section, string key)
        {
            string v;
            return Defaults.TryGetValue(section + "." + key, out v) ? v : "";
        }

        internal static UnifiedField Field(string section, string key)
        {
            foreach (UnifiedField f in Fields)
                if (string.Equals(f.Section, section, StringComparison.OrdinalIgnoreCase) &&
                    string.Equals(f.Key, key, StringComparison.OrdinalIgnoreCase)) return f;
            return null;
        }

        internal static UnifiedField FieldById(string id)
        {
            foreach (UnifiedField f in Fields)
                if (string.Equals(f.Id, id, StringComparison.OrdinalIgnoreCase) ||
                    string.Equals(f.Key, id, StringComparison.OrdinalIgnoreCase)) return f;
            return null;
        }

        internal static string ProfileDir(string gameDir)
        {
            if (string.IsNullOrEmpty(gameDir)) throw new IOException("请先设置游戏目录");
            string full = Path.GetFullPath(gameDir.TrimEnd('\\', '/'));
            string name = Path.GetFileName(full);
            if (string.Equals(name, "Gamefile", StringComparison.OrdinalIgnoreCase)) full = Path.GetDirectoryName(full);
            return Path.Combine(full, "seting");
        }

        internal static string ProfilePath(string gameDir)
        {
            return Path.Combine(ProfileDir(gameDir), "input-profile.ini");
        }

        // ---------- INI document (sections + comments preserved) ----------
        sealed class IniSection
        {
            public string Name = "";
            public List<string> Lines = new List<string>();
        }

        sealed class IniDoc
        {
            readonly List<IniSection> sections = new List<IniSection>();
            static readonly Regex KeyLine = new Regex(@"^(\s*)([A-Za-z0-9_]+)(\s*=\s*)([^#;]*?)(\s*(?:[#;].*)?)$");

            internal static IniDoc Parse(string text)
            {
                IniDoc doc = new IniDoc();
                IniSection current = new IniSection();
                doc.sections.Add(current);
                if (text != null)
                {
                    foreach (string raw in text.Replace("\r\n", "\n").Split('\n'))
                    {
                        string t = raw.Trim();
                        if (t.StartsWith("[") && t.EndsWith("]"))
                        {
                            current = new IniSection();
                            current.Name = t.Substring(1, t.Length - 2).Trim();
                            doc.sections.Add(current);
                        }
                        else current.Lines.Add(raw);
                    }
                }
                return doc;
            }

            internal string Get(string section, string key)
            {
                IniSection s = Find(section);
                if (s == null) return null;
                string last = null;
                foreach (string line in s.Lines)
                {
                    Match m = KeyLine.Match(line);
                    if (m.Success && string.Equals(m.Groups[2].Value, key, StringComparison.OrdinalIgnoreCase))
                        last = m.Groups[4].Value.Trim();
                }
                return last;
            }

            internal string GetAny(string key)
            {
                string v = null;
                foreach (IniSection s in sections)
                {
                    string x = Get(s.Name, key);
                    if (x != null) v = x;
                }
                return v;
            }

            IniSection Find(string section)
            {
                foreach (IniSection s in sections)
                    if (string.Equals(s.Name, section, StringComparison.OrdinalIgnoreCase)) return s;
                return null;
            }

            internal void Set(string section, string key, string value)
            {
                IniSection s = Find(section);
                if (s == null)
                {
                    s = new IniSection();
                    s.Name = section;
                    sections.Add(s);
                }
                for (int i = 0; i < s.Lines.Count; i++)
                {
                    Match m = KeyLine.Match(s.Lines[i]);
                    if (m.Success && string.Equals(m.Groups[2].Value, key, StringComparison.OrdinalIgnoreCase))
                    {
                        s.Lines[i] = m.Groups[1].Value + key + m.Groups[3].Value + value + m.Groups[5].Value;
                        return;
                    }
                }
                s.Lines.Add(key + " = " + value);
            }

            internal string Render()
            {
                StringBuilder sb = new StringBuilder();
                bool first = true;
                foreach (IniSection s in sections)
                {
                    if (s.Name.Length > 0)
                    {
                        if (!first) sb.Append("\r\n");
                        sb.Append("[").Append(s.Name).Append("]\r\n");
                    }
                    foreach (string line in s.Lines) sb.Append(line).Append("\r\n");
                    first = false;
                }
                return sb.ToString();
            }
        }

        sealed class View
        {
            internal IniDoc Doc;
            internal string Path;
            internal string Dir;
            internal bool Enabled;
            internal int Version;

            internal string V(string section, string key)
            {
                string raw = Doc.Get(section, key);
                if (raw == null) raw = Default(section, key);
                if (raw == null) raw = "";
                if (string.Equals(section, "General", StringComparison.OrdinalIgnoreCase) ||
                    string.Equals(section, "Controller", StringComparison.OrdinalIgnoreCase) ||
                    (string.Equals(section, "Vehicle", StringComparison.OrdinalIgnoreCase) &&
                     string.Equals(key, "keyboard_driving", StringComparison.OrdinalIgnoreCase)))
                    return NormalizeFlagOrText(key, raw);
                UnifiedField f = Field(section, key);
                if (f == null) return raw.Trim();
                return NormalizeKeys(raw);
            }

            internal bool Flag(string section, string key)
            {
                string v = Doc.Get(section, key);
                if (v == null) v = Default(section, key);
                return FlagOn(v);
            }
        }

        static string NormalizeFlagOrText(string key, string value)
        {
            string v = (value ?? "").Trim();
            if (string.Equals(key, "enabled", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(key, "keyboard_driving", StringComparison.OrdinalIgnoreCase))
                return FlagOn(v) ? "1" : "0";
            if (string.Equals(key, "version", StringComparison.OrdinalIgnoreCase)) return v;
            return v;
        }

        static bool FlagOn(string value)
        {
            string v = (value ?? "").Trim().ToLowerInvariant();
            if (v == "1" || v == "on" || v == "true" || v == "yes") return true;
            if (v == "0" || v == "off" || v == "false" || v == "no") return false;
            throw new IOException("统一键位配置无效：" + value + "（应为 1/0）");
        }

        static string NormalizeKeys(string value)
        {
            string v = (value ?? "").Trim();
            if (v.Length == 0) return "none";
            List<string> parts = new List<string>();
            foreach (string raw in v.Split(','))
            {
                string p = raw.Trim();
                if (p.Length == 0) continue;
                if (p.Equals("unbound", StringComparison.OrdinalIgnoreCase)) p = "none";
                if (p.Equals("off", StringComparison.OrdinalIgnoreCase)) p = "none";
                parts.Add(p);
            }
            if (parts.Count == 0) return "none";
            bool hasNone = parts.Any(p => p.Equals("none", StringComparison.OrdinalIgnoreCase));
            if (hasNone)
            {
                if (parts.Count == 1) return "none";
                throw new IOException("统一键位配置无效：" + value + "（none 不能与其他键混用）");
            }
            foreach (string p in parts)
                if (!TokenRegex.IsMatch(p)) throw new IOException("统一键位配置无效：" + value + "（无法识别的按键：" + p + "）");
            return string.Join(", ", parts);
        }

        static string FirstKey(string value)
        {
            string v = NormalizeKeys(value);
            if (v == "none") return v;
            string[] parts = v.Split(new[] { ',' }, StringSplitOptions.RemoveEmptyEntries);
            return parts.Length == 0 ? "none" : parts[0].Trim();
        }

        static string Combine(params string[] values)
        {
            List<string> parts = new List<string>();
            HashSet<string> seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (string value in values)
            {
                string v = NormalizeKeys(value);
                if (v == "none") continue;
                foreach (string raw in v.Split(','))
                {
                    string p = raw.Trim();
                    if (p.Length == 0 || p.Equals("none", StringComparison.OrdinalIgnoreCase)) continue;
                    if (seen.Add(p)) parts.Add(p);
                }
            }
            return parts.Count == 0 ? "none" : string.Join(", ", parts);
        }

        static bool SameKeys(string a, string b)
        {
            string x = Combine(a); string y = Combine(b);
            return string.Equals(x, y, StringComparison.OrdinalIgnoreCase);
        }

        // controls.ini engines hard-claim LMB/RMB for RT/LT. Writing Mouse1/Mouse2 into
        // shoot_key/aim_key would free that claim and the keyboard fallback (X/Z) can collide
        // with other unified actions. For the default mouse pair we therefore clear the
        // fallback and let the hard claim do its job; any custom value is written as-is.
        static string TriggerFallback(string value, string mouseDefault)
        {
            return SameKeys(value, mouseDefault) ? "none" : NormalizeKeys(value);
        }

        static void SplitKeys(string value, string secondaryDefault, out string primary, out string secondary)
        {
            List<string> p = new List<string>();
            List<string> s = new List<string>();
            string v = NormalizeKeys(value);
            HashSet<string> sec = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            if (NormalizeKeys(secondaryDefault) != "none")
                foreach (string part in NormalizeKeys(secondaryDefault).Split(','))
                    sec.Add(part.Trim());
            if (v != "none")
                foreach (string raw in v.Split(','))
                {
                    string t = raw.Trim();
                    if (t.Length == 0) continue;
                    if (sec.Contains(t)) s.Add(t); else p.Add(t);
                }
            primary = p.Count == 0 ? "none" : string.Join(", ", p);
            secondary = s.Count == 0 ? "none" : string.Join(", ", s);
        }

        // ---------- load / save / status ----------
        internal static void EnsureProfile(string gameDir, Func<TrackInfo, string> rootResolver)
        {
            string dir = ProfileDir(gameDir);
            string path = ProfilePath(gameDir);
            Directory.CreateDirectory(dir);
            if (File.Exists(path)) return;
            Dictionary<string, string> values = new Dictionary<string, string>(Defaults, StringComparer.OrdinalIgnoreCase);
            try { Migrate(gameDir, values, rootResolver); }
            catch { /* a malformed legacy file must not stop the unified profile being created */ }
            string text = BuildProfileText(values);
            WriteAtomic(path, text);
        }

        static string BuildProfileText(Dictionary<string, string> values)
        {
            StringBuilder sb = new StringBuilder();
            sb.Append("# GTA6 Launcher unified input profile\r\n");
            sb.Append("# All six GTA6 tracks use this one key configuration.\r\n");
            sb.Append("# Edit this file or use Settings -> Keybindings -> Edit unified keys.\r\n");
            string[] order = { "General", "Movement", "Vehicle", "VehicleExtra", "Mouse", "Actions", "Extras", "Aircraft", "Controller" };
            foreach (string section in order)
            {
                sb.Append("\r\n[").Append(section).Append("]\r\n");
                if (section == "General")
                {
                    sb.Append("enabled = ").Append(Val(values, "General", "enabled")).Append("\r\n");
                    sb.Append("version = ").Append(Val(values, "General", "version")).Append("\r\n");
                    sb.Append("default_profile = ").Append(Val(values, "General", "default_profile")).Append("\r\n");
                }
                else if (section == "Vehicle")
                {
                    sb.Append("keyboard_driving = ").Append(Val(values, "Vehicle", "keyboard_driving")).Append("\r\n");
                }
                else if (section == "Controller")
                {
                    sb.Append("enabled = ").Append(Val(values, "Controller", "enabled")).Append("\r\n");
                    sb.Append("profile = ").Append(Val(values, "Controller", "profile")).Append("\r\n");
                }
                foreach (UnifiedField f in Fields)
                    if (f.Section == section)
                        sb.Append(f.Key).Append(" = ").Append(Val(values, section, f.Key)).Append("\r\n");
            }
            return sb.ToString();
        }

        static string Val(Dictionary<string, string> values, string section, string key)
        {
            string v;
            if (values.TryGetValue(section + "." + key, out v) && !string.IsNullOrEmpty(v)) return v;
            v = Default(section, key);
            return string.IsNullOrEmpty(v) ? "none" : v;
        }

        static View LoadView(string gameDir, Func<TrackInfo, string> rootResolver)
        {
            EnsureProfile(gameDir, rootResolver);
            string path = ProfilePath(gameDir);
            string text;
            try { text = File.ReadAllText(path, Encoding.UTF8); }
            catch (Exception ex) { throw new IOException("无法读取统一键位配置：" + path, ex); }
            IniDoc doc = IniDoc.Parse(text);
            View view = new View();
            view.Doc = doc; view.Path = path; view.Dir = ProfileDir(gameDir);
            string enabled = doc.Get("General", "enabled");
            view.Enabled = enabled == null || FlagOn(enabled);
            string version = doc.Get("General", "version");
            int v;
            if (!int.TryParse(version ?? Version, out v) || v < 1) throw new IOException("统一键位配置无效：版本号 " + version);
            if (v > int.Parse(Version)) throw new IOException("统一键位配置的版本 " + v + " 高于本启动器支持的版本 " + Version);
            view.Version = v;
            foreach (UnifiedField f in Fields)
            {
                string raw = doc.Get(f.Section, f.Key);
                if (raw == null) continue;
                try { NormalizeKeys(raw); }
                catch (IOException ex) { throw new IOException("统一键位配置无效：[" + f.Section + "] " + f.Key + "：" + ex.Message); }
            }
            string kd = doc.Get("Vehicle", "keyboard_driving");
            if (kd != null) FlagOn(kd);
            string gen = doc.Get("General", "enabled");
            if (gen != null) FlagOn(gen);
            string ctl = doc.Get("Controller", "enabled");
            if (ctl != null) FlagOn(ctl);
            return view;
        }

        static void SaveView(View view, string text)
        {
            WriteAtomic(view.Path, text);
        }

        internal static List<UnifiedRow> Rows(string gameDir, Func<TrackInfo, string> rootResolver)
        {
            View view = LoadView(gameDir, rootResolver);
            List<UnifiedRow> rows = new List<UnifiedRow>();
            foreach (UnifiedField f in Fields)
            {
                UnifiedRow r = new UnifiedRow();
                r.id = f.Id; r.label = f.Label; r.value = view.V(f.Section, f.Key); r.kind = "key";
                rows.Add(r);
            }
            UnifiedRow driving = new UnifiedRow();
            driving.id = "Vehicle.keyboard_driving";
            driving.label = "键盘驾驶（载具）";
            driving.value = FlagOn(view.V("Vehicle", "keyboard_driving")) ? "1" : "0";
            driving.kind = "flag";
            rows.Add(driving);
            return rows;
        }

        internal static UnifiedStatus Save(string gameDir, Dictionary<string, string> changes, Func<TrackInfo, string> rootResolver)
        {
            View view = LoadView(gameDir, rootResolver);
            if (changes != null)
            {
                foreach (KeyValuePair<string, string> pair in changes)
                {
                    if (string.Equals(pair.Key, "Vehicle.keyboard_driving", StringComparison.OrdinalIgnoreCase) ||
                        string.Equals(pair.Key, "keyboard_driving", StringComparison.OrdinalIgnoreCase))
                    {
                        view.Doc.Set("Vehicle", "keyboard_driving", FlagOn(pair.Value) ? "1" : "0");
                        continue;
                    }
                    UnifiedField f = FieldById(pair.Key);
                    if (f == null) throw new IOException("未知的统一键位项：" + pair.Key);
                    view.Doc.Set(f.Section, f.Key, NormalizeKeys(pair.Value));
                }
            }
            SaveView(view, view.Doc.Render());
            return Status(gameDir, rootResolver);
        }

        internal static UnifiedStatus Reset(string gameDir, Func<TrackInfo, string> rootResolver)
        {
            View view = LoadView(gameDir, rootResolver);
            foreach (UnifiedField f in Fields) view.Doc.Set(f.Section, f.Key, f.Default);
            view.Doc.Set("Vehicle", "keyboard_driving", "1");
            view.Doc.Set("General", "version", Version);
            SaveView(view, view.Doc.Render());
            return Status(gameDir, rootResolver);
        }

        internal static UnifiedStatus SetEnabled(string gameDir, bool enabled, Func<TrackInfo, string> rootResolver)
        {
            View view = LoadView(gameDir, rootResolver);
            view.Doc.Set("General", "enabled", enabled ? "1" : "0");
            SaveView(view, view.Doc.Render());
            if (!enabled) RestoreAll(gameDir, rootResolver);
            return Status(gameDir, rootResolver);
        }

        internal static UnifiedStatus Status(string gameDir, Func<TrackInfo, string> rootResolver)
        {
            View view = LoadView(gameDir, rootResolver);
            UnifiedStatus status = new UnifiedStatus();
            status.enabled = view.Enabled;
            status.profile = view.Path;
            status.directory = view.Dir;
            status.version = view.Version.ToString();
            if (view.Enabled)
            {
                try { ApplyNative(gameDir, view, rootResolver, status, true); }
                catch (Exception ex) { status.error = ex.Message; throw; }
            }
            else
            {
                RestoreIfManaged(gameDir, rootResolver);
                foreach (string id in TrackOrder)
                {
                    TrackInfo track = Tracks.ById(id);
                    UnifiedReport rep = NewReport(id);
                    string root = Root(rootResolver, track);
                    rep.installed = Installed(root);
                    rep.status = "disabled";
                    rep.message = "统一键位已关闭，使用该线路原有键位文件";
                    status.tracks.Add(rep);
                }
            }
            status.rows = Rows(gameDir, rootResolver);
            return status;
        }

        internal static UnifiedStatus ApplyIfEnabled(string gameDir, Func<TrackInfo, string> rootResolver)
        {
            if (string.IsNullOrEmpty(gameDir)) return new UnifiedStatus();
            View view = LoadView(gameDir, rootResolver);
            UnifiedStatus status = new UnifiedStatus();
            status.enabled = view.Enabled;
            status.profile = view.Path;
            status.directory = view.Dir;
            status.version = view.Version.ToString();
            if (view.Enabled) ApplyNative(gameDir, view, rootResolver, status, true);
            else RestoreIfManaged(gameDir, rootResolver);
            status.rows = Rows(gameDir, rootResolver);
            return status;
        }

        internal static UnifiedStatus StatusForEditor(string gameDir, Func<TrackInfo, string> rootResolver)
        {
            return Status(gameDir, rootResolver);
        }

        // Read-only inspection for the settings UI: no native config file is written. The
        // "pending"/+message reflects whether each managed native file already exists with
        // our marker; a save, reset, toggle or launch applies it.
        internal static UnifiedStatus Inspect(string gameDir, Func<TrackInfo, string> rootResolver)
        {
            View view = LoadView(gameDir, rootResolver);
            UnifiedStatus status = new UnifiedStatus();
            status.enabled = view.Enabled;
            status.profile = view.Path;
            status.directory = view.Dir;
            status.version = view.Version.ToString();
            if (view.Enabled)
            {
                ApplyNative(gameDir, view, rootResolver, status, false);
                foreach (UnifiedReport rep in status.tracks)
                {
                    if (!rep.installed || rep.status != "ok") continue;
                    bool managed = false;
                    try
                    {
                        if (!string.IsNullOrEmpty(rep.file) && File.Exists(rep.file))
                            managed = File.ReadAllText(rep.file, Encoding.UTF8).IndexOf(Marker, StringComparison.Ordinal) >= 0;
                    }
                    catch { }
                    if (!managed)
                    {
                        rep.status = "pending";
                        rep.message = "尚未写入原生键位文件；保存、重新生成或启动游戏时自动写入";
                    }
                }
            }
            else
            {
                foreach (string id in TrackOrder)
                {
                    TrackInfo track = Tracks.ById(id);
                    UnifiedReport rep = NewReport(id);
                    rep.installed = Installed(Root(rootResolver, track));
                    rep.status = "disabled";
                    rep.message = "统一键位已关闭，使用该线路原有键位文件";
                    status.tracks.Add(rep);
                }
            }
            status.rows = Rows(gameDir, rootResolver);
            return status;
        }

        static UnifiedReport NewReport(string id)
        {
            TrackInfo track = Tracks.ById(id);
            UnifiedReport rep = new UnifiedReport();
            rep.id = id;
            rep.name = track == null ? id : (track.Name + " (" + track.Project + ")");
            return rep;
        }

        static string Root(Func<TrackInfo, string> rootResolver, TrackInfo track)
        {
            if (track == null) return null;
            try
            {
                string r = rootResolver != null ? rootResolver(track) : null;
                if (!string.IsNullOrEmpty(r)) return r;
            }
            catch { }
            return null;
        }

        static bool Installed(string root)
        {
            return !string.IsNullOrEmpty(root) && Directory.Exists(root) && Paths.IsLarpRoot(root);
        }

        static void ApplyNative(string gameDir, View view, Func<TrackInfo, string> rootResolver, UnifiedStatus status, bool write)
        {
            string sharedPath = Path.Combine(gameDir, "bindings.ini");
            Dictionary<string, TrackInfo> tracks = new Dictionary<string, TrackInfo>(StringComparer.OrdinalIgnoreCase);
            Dictionary<string, string> roots = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            bool anyInstalled = false;
            foreach (string id in TrackOrder)
            {
                TrackInfo t = Tracks.ById(id);
                tracks[id] = t;
                roots[id] = Root(rootResolver, t);
                if (Installed(roots[id])) anyInstalled = true;
            }

            // The VODKA-format bindings file serves VODKA, Victory and as the legacy base
            // for More Better. Always write it when any track is installed.
            UnifiedReport vodkaReport = NewReport("vodka");
            vodkaReport.installed = Installed(roots["vodka"]);
            if (anyInstalled)
            {
                Dictionary<string, string> existing = InputProfile.Ini(sharedPath);
                Dictionary<string, string> changes = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
                Dictionary<string, string> defaults = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
                VodkaMapping(view, existing, changes, defaults, vodkaReport);
                if (write) WriteNative(gameDir, "shared", sharedPath, changes, defaults, '#');
                vodkaReport.file = sharedPath;
                if (vodkaReport.installed) vodkaReport.status = "ok";
                else { vodkaReport.status = "not-installed"; vodkaReport.message = "未安装；已生成 VODKA 兼容键位文件供其他线路作为基础"; }
            }
            else
            {
                vodkaReport.status = "not-installed";
                vodkaReport.message = "未安装任何线路，未生成统一键位文件";
            }
            status.tracks.Add(vodkaReport);

            // Victory reads the shared VODKA-format bindings.ini through BOGDY_MNK_BINDINGS.
            UnifiedReport vcReport = NewReport("victory");
            vcReport.installed = Installed(roots["victory"]);
            if (vcReport.installed)
            {
                vcReport.status = "ok";
                vcReport.file = sharedPath;
                vcReport.notes.Add("使用 VODKA 格式 bindings.ini（BOGDY_MNK_BINDINGS 指向该文件）；AutoPadLayout=1 跟随游戏控制器方案");
                AddVodkaLimitations(view, vcReport);
            }
            else
            {
                vcReport.status = "not-installed";
                vcReport.message = "未安装";
            }
            status.tracks.Add(vcReport);

            // AMD: only the Darner 20-button bindings.ini in its own root is documented.
            UnifiedReport amdReport = NewReport("amd");
            amdReport.installed = Installed(roots["amd"]);
            if (amdReport.installed)
            {
                string path = Path.Combine(roots["amd"], "bindings.ini");
                Dictionary<string, string> changes = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
                Dictionary<string, string> defaults = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
                AmdMapping(view, changes, defaults, amdReport);
                if (write) WriteNative(gameDir, "amd", path, changes, defaults, '#');
                Dictionary<string, string> optChanges = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
                optChanges["darner_mouse"] = "on";
                if (write) WriteNative(gameDir, "amd-options", Path.Combine(roots["amd"], "options.ini"), optChanges, new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase), ';');
                amdReport.file = path;
                amdReport.status = "ok";
                amdReport.notes.Add("写入线路根目录 bindings.ini（Darner 20 键）；options.ini 设为 darner_mouse=on；LARP_MNK_BINDINGS 指向该文件");
                amdReport.notes.Add("物理按键按当前游戏手柄方案映射（A=奔跑/确认、X=跳跃、B=装弹/取消/近战、LS=蹲下）；AMD 4.5.1 未暴露控制器方案切换");
            }
            else
            {
                amdReport.status = "not-installed";
                amdReport.message = "未安装";
            }
            status.tracks.Add(amdReport);

            // More Better: lmb controls.ini in its own root; the shared VODKA-format file
            // is still passed as the legacy base (inherit_bindings=0 ignores its bindings).
            UnifiedReport mbReport = NewReport("morebetter");
            mbReport.installed = Installed(roots["morebetter"]);
            if (mbReport.installed)
            {
                string path = Path.Combine(roots["morebetter"], "controls.ini");
                Dictionary<string, string> existing = InputProfile.Ini(path);
                Dictionary<string, string> changes = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
                Dictionary<string, string> defaults = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
                LmbMapping(view, existing, changes, defaults, mbReport);
                if (write) WriteNative(gameDir, "morebetter", path, changes, defaults, '#');
                mbReport.file = path;
                mbReport.status = "ok";
                mbReport.notes.Add("载具油门/刹车写入 vehicle_throttle/vehicle_brake，转向使用 move_left/move_right；keyboard_driving=1");
            }
            else
            {
                mbReport.status = "not-installed";
                mbReport.message = "未安装";
            }
            status.tracks.Add(mbReport);

            // Official LARP (NVIDIA) always uses larpcity controls.ini.
            UnifiedReport nvReport = NewReport("nvidia");
            nvReport.installed = Installed(roots["nvidia"]);
            if (nvReport.installed)
            {
                string path = Path.Combine(roots["nvidia"], "controls.ini");
                Dictionary<string, string> existing = InputProfile.Ini(path);
                Dictionary<string, string> changes = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
                Dictionary<string, string> defaults = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
                LarpCityMapping(view, existing, changes, defaults, nvReport);
                if (write) WriteNative(gameDir, "nvidia", path, changes, defaults, ';');
                nvReport.file = path;
                nvReport.status = "ok";
            }
            else
            {
                nvReport.status = "not-installed";
                nvReport.message = "未安装";
            }
            status.tracks.Add(nvReport);

            // Low-vram: always write the DelusionFix controls.ini subset so its
            // keyboard_driving support can be used (creating controls.ini also switches the
            // launcher to the official-style controls env for this track).
            UnifiedReport lvReport = NewReport("lowvram");
            string lvRoot = roots["lowvram"];
            lvReport.installed = Installed(lvRoot);
            if (lvReport.installed)
            {
                string path = Path.Combine(lvRoot, "controls.ini");
                Dictionary<string, string> existing = InputProfile.Ini(path);
                Dictionary<string, string> changes = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
                Dictionary<string, string> defaults = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
                LowVramMapping(view, existing, changes, defaults, lvReport);
                if (write) WriteNative(gameDir, "lowvram", path, changes, defaults, ';');
                lvReport.file = path;
                lvReport.status = "ok";
                lvReport.notes.Add("写入 DelusionFix controls.ini（该版本支持的字段子集）；keyboard_driving=1，载具方向使用 move_* 字段");
            }
            else
            {
                lvReport.status = "not-installed";
                lvReport.message = "未安装";
            }
            status.tracks.Add(lvReport);
        }

        // ---------- VODKA-format adapter ----------
        static void AddVodkaLimitations(View view, UnifiedReport rep)
        {
            rep.unsupported.Add("载具油门/刹车/转向分别设置（VODKA 只能与步行方向键共用 MoveUp/MoveDown/MoveLeft/MoveRight）");
            if (!SameKeys(view.V("Vehicle", "accelerate"), view.V("Movement", "move_forward")) ||
                !SameKeys(view.V("Vehicle", "brake"), view.V("Movement", "move_backward")) ||
                !SameKeys(view.V("Vehicle", "steer_left"), view.V("Movement", "move_left")) ||
                !SameKeys(view.V("Vehicle", "steer_right"), view.V("Movement", "move_right")))
                rep.notes.Add("当前统一配置中载具方向键与步行方向键不同，VODKA 将使用步行方向键");
            rep.unsupported.Add("载具前倾/后倾自定义键（VODKA 固定 Shift/Ctrl）");
            if (!SameKeys(view.V("Vehicle", "lean_forward"), "Shift") || !SameKeys(view.V("Vehicle", "lean_backward"), "Ctrl"))
                rep.notes.Add("当前统一配置的前倾/后倾不是 Shift/Ctrl，VODKA 无法应用");
            rep.unsupported.Add("慢走、半按扳机、鼠标拖动摇杆");
            if (view.V("Actions", "walk") != "none" || view.V("Actions", "partial_trigger") != "none" ||
                view.V("Actions", "left_stick_drag") != "none" || view.V("Actions", "right_stick_drag") != "none")
                rep.notes.Add("VODKA 没有慢走/半按扳机/摇杆拖动字段，这些键不会生效");
            if (!SameKeys(view.V("Aircraft", "throttle_up"), view.V("Movement", "move_forward")) ||
                !SameKeys(view.V("Aircraft", "throttle_down"), view.V("Movement", "move_backward")) ||
                !SameKeys(view.V("Aircraft", "roll_left"), view.V("Movement", "move_left")) ||
                !SameKeys(view.V("Aircraft", "roll_right"), view.V("Movement", "move_right")) ||
                !SameKeys(view.V("Aircraft", "fire"), view.V("Movement", "jump")))
            {
                rep.unsupported.Add("飞机油门/滚转/开火独立按键（VODKA 使用步行方向键、X/RB）");
                rep.notes.Add("当前统一配置的飞机油门/滚转/开火与默认映射不同，VODKA 无法单独应用");
            }
        }

        static void VodkaMapping(View view, Dictionary<string, string> existing, Dictionary<string, string> changes, Dictionary<string, string> defaults, UnifiedReport rep)
        {
            string mvF = view.V("Movement", "move_forward");
            string mvB = view.V("Movement", "move_backward");
            string mvL = view.V("Movement", "move_left");
            string mvR = view.V("Movement", "move_right");
            changes["MoveUp"] = mvF;
            changes["MoveDown"] = mvB;
            changes["MoveLeft"] = mvL;
            changes["MoveRight"] = mvR;
            changes["A"] = Combine(view.V("Movement", "sprint"), view.V("Actions", "confirm"));
            changes["B"] = Combine(view.V("Actions", "reload"), view.V("Actions", "cancel"), view.V("Actions", "melee"));
            changes["X"] = view.V("Movement", "jump");
            changes["Y"] = view.V("Actions", "enter_vehicle");
            changes["LB"] = view.V("Actions", "weapon_wheel");
            changes["RB"] = view.V("Actions", "cover");
            changes["LS"] = view.V("Actions", "crouch");
            changes["RS"] = view.V("Actions", "look_behind");
            changes["Menu"] = Combine(view.V("Actions", "menu"), view.V("Actions", "pause"));
            changes["View"] = Combine(view.V("Actions", "view"), view.V("Actions", "map"));
            changes["DpadUp"] = view.V("Actions", "dpad_up");
            changes["DpadDown"] = view.V("Actions", "dpad_down");
            changes["DpadLeft"] = Combine(view.V("Actions", "dpad_left"), view.V("VehicleExtra", "radio"));
            changes["DpadRight"] = Combine(view.V("Actions", "dpad_right"), view.V("Actions", "interact"));
            changes["Focus"] = view.V("Actions", "focus");
            changes["RightStickMouse"] = FirstKey(view.V("Actions", "right_stick_mouse"));
            changes["Headlights"] = FirstKey(view.V("VehicleExtra", "headlights"));
            changes["QuickThrow"] = FirstKey(view.V("Extras", "quick_throw"));
            changes["SwitchShoulder"] = FirstKey(view.V("Extras", "switch_shoulder"));
            changes["Dive"] = FirstKey(view.V("Extras", "dive"));
            changes["VehicleAim"] = FirstKey(view.V("Extras", "vehicle_aim"));
            changes["Horn"] = FirstKey(view.V("VehicleExtra", "horn"));
            changes["Handbrake"] = FirstKey(view.V("Vehicle", "handbrake"));
            changes["RT"] = view.V("Mouse", "shoot");
            changes["LT"] = view.V("Mouse", "aim");
            changes["AircraftYawLeft"] = FirstKey(view.V("Aircraft", "yaw_left"));
            changes["AircraftYawRight"] = FirstKey(view.V("Aircraft", "yaw_right"));
            changes["AircraftPitchForward"] = view.V("Aircraft", "pitch_down");
            changes["AircraftPitchBack"] = view.V("Aircraft", "pitch_up");
            changes["AircraftGear"] = FirstKey(view.V("Aircraft", "gear"));
            changes["LookUp"] = view.V("Actions", "look_up");
            changes["LookDown"] = view.V("Actions", "look_down");
            changes["LookLeft"] = view.V("Actions", "look_left");
            changes["LookRight"] = view.V("Actions", "look_right");
            string sprintKey;
            if (!existing.TryGetValue("Sprint", out sprintKey) || string.IsNullOrEmpty(sprintKey)) sprintKey = "none";
            changes["Sprint"] = FirstKey(sprintKey);
            changes["KeyboardDriving"] = FlagOn(view.V("Vehicle", "keyboard_driving")) ? "1" : "0";
            changes["AutoPadLayout"] = "1";

            defaults["Enabled"] = "1";
            defaults["Sensitivity"] = "0.135";
            defaults["NativeAim"] = "1";
            defaults["AimSensitivity"] = "0.0015";
            defaults["InvertY"] = "0";
            defaults["MenuMouse"] = "1";
            defaults["Prompts"] = "auto";
            defaults["VehicleAutoCenter"] = "auto";
            defaults["NativeActions"] = "1";
            defaults["WheelWeaponSwitch"] = "1";
            defaults["SprintMode"] = "tap";
            defaults["Sensitivity"] = "0.135";
            rep.notes.Add("Keybindings written as VODKA bindings.ini; KeyboardDriving=" + changes["KeyboardDriving"] + "; AutoPadLayout=1");
            AddVodkaLimitations(view, rep);
        }

        // ---------- More Better (lmb) adapter ----------
        static void LmbMapping(View view, Dictionary<string, string> existing, Dictionary<string, string> changes, Dictionary<string, string> defaults, UnifiedReport rep)
        {
            changes["profile"] = "custom";
            changes["inherit_bindings"] = "0";
            changes["keyboard_driving"] = FlagOn(view.V("Vehicle", "keyboard_driving")) ? "1" : "0";
            changes["move_up"] = view.V("Movement", "move_forward");
            changes["move_down"] = view.V("Movement", "move_backward");
            changes["move_left"] = view.V("Movement", "move_left");
            changes["move_right"] = view.V("Movement", "move_right");
            // Current game scheme: A = sprint/confirm, X = jump, B = reload/cancel/melee,
            // LS = crouch. lmb names its fields after the pads (Modern PC labels).
            changes["sprint"] = Combine(view.V("Movement", "sprint"), view.V("Actions", "confirm"));
            changes["crouch"] = view.V("Actions", "crouch");
            changes["jump"] = view.V("Movement", "jump");
            changes["melee"] = "none";
            changes["reload"] = Combine(view.V("Actions", "reload"), view.V("Actions", "cancel"), view.V("Actions", "melee"));
            changes["cancel"] = view.V("Actions", "cancel");
            changes["confirm"] = view.V("Actions", "confirm");
            changes["enter_vehicle"] = view.V("Actions", "enter_vehicle");
            changes["interact"] = view.V("Actions", "interact");
            changes["cover"] = view.V("Actions", "cover");
            changes["weapon_wheel"] = view.V("Actions", "weapon_wheel");
            changes["look_behind"] = view.V("Actions", "look_behind");
            changes["focus"] = view.V("Actions", "focus");
            changes["walk"] = view.V("Actions", "walk");
            changes["pause"] = view.V("Actions", "pause");
            changes["map"] = view.V("Actions", "map");
            changes["view"] = view.V("Actions", "view");
            changes["menu"] = view.V("Actions", "menu");
            changes["dpad_up"] = view.V("Actions", "dpad_up");
            changes["dpad_down"] = view.V("Actions", "dpad_down");
            changes["dpad_left"] = view.V("Actions", "dpad_left");
            changes["dpad_right"] = view.V("Actions", "dpad_right");
            changes["partial_trigger"] = view.V("Actions", "partial_trigger");
            changes["right_stick_mouse"] = view.V("Actions", "right_stick_mouse");
            changes["left_stick_drag"] = view.V("Actions", "left_stick_drag");
            changes["right_stick_drag"] = view.V("Actions", "right_stick_drag");
            changes["horn"] = view.V("VehicleExtra", "horn");
            changes["radio_wheel"] = view.V("VehicleExtra", "radio");
            changes["headlights"] = view.V("VehicleExtra", "headlights");
            changes["vehicle_throttle"] = view.V("Vehicle", "accelerate");
            changes["vehicle_brake"] = view.V("Vehicle", "brake");
            changes["handbrake"] = view.V("Vehicle", "handbrake");
            changes["aim_key"] = TriggerFallback(view.V("Mouse", "aim"), "Mouse2");
            changes["shoot_key"] = TriggerFallback(view.V("Mouse", "shoot"), "Mouse1");
            changes["flight_throttle_up"] = view.V("Aircraft", "throttle_up");
            changes["flight_throttle_down"] = view.V("Aircraft", "throttle_down");
            changes["flight_yaw_left"] = view.V("Aircraft", "yaw_left");
            changes["flight_yaw_right"] = view.V("Aircraft", "yaw_right");
            changes["flight_pitch_up"] = view.V("Aircraft", "pitch_up");
            changes["flight_pitch_down"] = view.V("Aircraft", "pitch_down");
            changes["flight_roll_left"] = view.V("Aircraft", "roll_left");
            changes["flight_roll_right"] = view.V("Aircraft", "roll_right");
            changes["flight_fire"] = view.V("Aircraft", "fire");
            changes["flight_gear"] = view.V("Aircraft", "gear");
            defaults["enabled"] = "1";

            rep.unsupported.Add("载具左转/右转分别设置（More Better 转向使用 move_left/move_right）");
            rep.unsupported.Add("载具前倾/后倾自定义键（固定 Shift/Ctrl）");
            rep.unsupported.Add("视角右摇杆键（使用鼠标视角）");
            rep.unsupported.Add("快速投掷/切换肩视角/扑倒/载具瞄准（该引擎 controls.ini 未暴露这些字段）");
            if (!SameKeys(view.V("Vehicle", "steer_left"), view.V("Movement", "move_left")) ||
                !SameKeys(view.V("Vehicle", "steer_right"), view.V("Movement", "move_right")))
                rep.notes.Add("当前统一配置的载具转向键与步行方向键不同，ReBetter 使用步行方向键");
            if (!SameKeys(view.V("Vehicle", "lean_forward"), "Shift") || !SameKeys(view.V("Vehicle", "lean_backward"), "Ctrl"))
                rep.notes.Add("当前统一配置的前倾/后倾不是 Shift/Ctrl，ReBetter 无法应用");
            rep.notes.Add("inherit_bindings=0、profile=custom；按键按当前游戏手柄方案映射（sprint 字段=手柄 A=奔跑/确认、jump 字段=X=跳跃、crouch 字段=LS=蹲下、reload 字段=B=装弹/取消/近战）；近战键并入 B 字段，不再加入 X 跳跃键");
            rep.notes.Add("统一 Mouse.aim/shoot 为默认 Mouse2/Mouse1 时，清除键盘 fallback 并保留引擎 LMB/RMB 硬绑定，避免与近战等键冲突");
        }

        // ---------- LARP (larpcity) adapter ----------
        static void LarpCityMapping(View view, Dictionary<string, string> existing, Dictionary<string, string> changes, Dictionary<string, string> defaults, UnifiedReport rep)
        {
            changes["profile"] = "custom";
            changes["pad_layout"] = "classic";
            changes["keyboard_driving"] = FlagOn(view.V("Vehicle", "keyboard_driving")) ? "1" : "0";
            changes["move_up"] = view.V("Movement", "move_forward");
            changes["move_down"] = view.V("Movement", "move_backward");
            changes["move_left"] = view.V("Movement", "move_left");
            changes["move_right"] = view.V("Movement", "move_right");
            // Current game scheme: A = sprint/confirm, X = jump, B = reload/cancel/melee,
            // LS = crouch. larpcity names its controls fields after the pads.
            changes["sprint"] = Combine(view.V("Movement", "sprint"), view.V("Actions", "confirm"));
            changes["crouch"] = view.V("Actions", "crouch");
            changes["reload"] = Combine(view.V("Actions", "reload"), view.V("Actions", "cancel"), view.V("Actions", "melee"));
            changes["jump"] = view.V("Movement", "jump");
            changes["melee"] = "none";
            changes["confirm"] = view.V("Actions", "confirm");
            changes["cancel"] = view.V("Actions", "cancel");
            changes["enter_vehicle"] = view.V("Actions", "enter_vehicle");
            changes["interact"] = view.V("Actions", "interact");
            changes["cover"] = view.V("Actions", "cover");
            changes["weapon_wheel"] = view.V("Actions", "weapon_wheel");
            changes["look_behind"] = view.V("Actions", "look_behind");
            changes["focus"] = view.V("Actions", "focus");
            changes["walk"] = view.V("Actions", "walk");
            changes["pause"] = view.V("Actions", "pause");
            changes["map"] = view.V("Actions", "map");
            changes["view"] = view.V("Actions", "view");
            changes["menu"] = view.V("Actions", "menu");
            changes["dpad_up"] = view.V("Actions", "dpad_up");
            changes["dpad_down"] = view.V("Actions", "dpad_down");
            changes["dpad_left"] = view.V("Actions", "dpad_left");
            changes["dpad_right"] = view.V("Actions", "dpad_right");
            changes["soft_trigger"] = view.V("Actions", "partial_trigger");
            changes["right_stick_mouse"] = view.V("Actions", "right_stick_mouse");
            changes["left_stick_drag"] = view.V("Actions", "left_stick_drag");
            changes["right_stick_drag"] = view.V("Actions", "right_stick_drag");
            changes["right_stick_up"] = view.V("Actions", "look_up");
            changes["right_stick_down"] = view.V("Actions", "look_down");
            changes["right_stick_left"] = view.V("Actions", "look_left");
            changes["right_stick_right"] = view.V("Actions", "look_right");
            changes["horn"] = view.V("VehicleExtra", "horn");
            changes["radio_wheel"] = view.V("VehicleExtra", "radio");
            changes["headlights"] = view.V("VehicleExtra", "headlights");
            changes["handbrake"] = view.V("Vehicle", "handbrake");
            changes["aim_key"] = TriggerFallback(view.V("Mouse", "aim"), "Mouse2");
            changes["shoot_key"] = TriggerFallback(view.V("Mouse", "shoot"), "Mouse1");
            changes["flight_throttle_up"] = view.V("Aircraft", "throttle_up");
            changes["flight_throttle_down"] = view.V("Aircraft", "throttle_down");
            changes["flight_yaw_left"] = view.V("Aircraft", "yaw_left");
            changes["flight_yaw_right"] = view.V("Aircraft", "yaw_right");
            changes["flight_pitch_up"] = view.V("Aircraft", "pitch_up");
            changes["flight_pitch_down"] = view.V("Aircraft", "pitch_down");
            changes["flight_roll_left"] = view.V("Aircraft", "roll_left");
            changes["flight_roll_right"] = view.V("Aircraft", "roll_right");
            changes["flight_fire"] = view.V("Aircraft", "fire");
            changes["flight_gear"] = view.V("Aircraft", "gear");
            defaults["enabled"] = "1";

            rep.unsupported.Add("载具油门/刹车/转向分别设置（LARP 只能与步行方向键共用 move_up/move_down/move_left/move_right）");
            rep.unsupported.Add("载具前倾/后倾自定义键（固定 Shift/Ctrl）");
            rep.unsupported.Add("快速投掷/切换肩视角/扑倒/载具瞄准（该引擎 controls.ini 未暴露这些字段）");
            if (!SameKeys(view.V("Vehicle", "accelerate"), view.V("Movement", "move_forward")) ||
                !SameKeys(view.V("Vehicle", "brake"), view.V("Movement", "move_backward")) ||
                !SameKeys(view.V("Vehicle", "steer_left"), view.V("Movement", "move_left")) ||
                !SameKeys(view.V("Vehicle", "steer_right"), view.V("Movement", "move_right")))
                rep.notes.Add("当前统一配置的载具方向键与步行方向键不同，LARP 将使用步行方向键");
            if (!SameKeys(view.V("Vehicle", "lean_forward"), "Shift") || !SameKeys(view.V("Vehicle", "lean_backward"), "Ctrl"))
                rep.notes.Add("当前统一配置的前倾/后倾不是 Shift/Ctrl，LARP 无法应用");
            rep.notes.Add("profile=custom、pad_layout=classic；sprint(A)=奔跑+确认，jump(X)=跳跃，crouch(LS)=蹲下，reload(B)=装弹+取消+近战；近战并入 B 字段，X 仅跳跃");
            rep.notes.Add("统一 Mouse.aim/shoot 为默认 Mouse2/Mouse1 时，清除键盘 fallback 并保留引擎 LMB/RMB 硬绑定，避免与近战等键冲突");
        }

        // ---------- AMD (larp-amd 4.5.1) adapter: documented Darner 20-button file ----------
        static void AmdMapping(View view, Dictionary<string, string> changes, Dictionary<string, string> defaults, UnifiedReport rep)
        {
            changes["MoveUp"] = view.V("Movement", "move_forward");
            changes["MoveDown"] = view.V("Movement", "move_backward");
            changes["MoveLeft"] = view.V("Movement", "move_left");
            changes["MoveRight"] = view.V("Movement", "move_right");
            // Current game scheme: A = sprint/confirm, X = jump, B = reload/cancel/melee, LS = crouch.
            changes["A"] = Combine(view.V("Movement", "sprint"), view.V("Actions", "confirm"));
            changes["B"] = Combine(view.V("Actions", "reload"), view.V("Actions", "cancel"), view.V("Actions", "melee"));
            changes["X"] = view.V("Movement", "jump");
            changes["Y"] = view.V("Actions", "enter_vehicle");
            changes["LS"] = view.V("Actions", "crouch");
            changes["LB"] = view.V("Actions", "weapon_wheel");
            changes["RB"] = view.V("Actions", "cover");
            changes["RS"] = view.V("Actions", "look_behind");
            changes["RT"] = view.V("Mouse", "shoot");
            changes["LT"] = view.V("Mouse", "aim");
            changes["Menu"] = Combine(view.V("Actions", "menu"), view.V("Actions", "pause"));
            changes["View"] = Combine(view.V("Actions", "view"), view.V("Actions", "map"));
            changes["DpadUp"] = view.V("Actions", "dpad_up");
            changes["DpadDown"] = view.V("Actions", "dpad_down");
            changes["DpadLeft"] = Combine(view.V("Actions", "dpad_left"), view.V("VehicleExtra", "radio"));
            changes["DpadRight"] = Combine(view.V("Actions", "dpad_right"), view.V("Actions", "interact"));

            rep.unsupported.Add("键盘驾驶（AMD 4.5.1 未提供 keyboard_driving / handbrake / 倾斜字段；载具 W/S/A/D 键控无法由本适配器启用，UNVERIFIED）");
            rep.unsupported.Add("独立的载具油门/刹车/转向键（Darner 20 键无对应字段）");
            rep.unsupported.Add("确认/取消/暂停/地图独立键（A/B 按钮与 Menu/View 已合并）");
            rep.unsupported.Add("focus、右摇杆/视角、慢走、喇叭、电台、车灯、半按扳机、摇杆拖动、飞机与 Extras（AMD 4.5.1 仅暴露 Darner 20 键）");
            rep.notes.Add("按当前游戏手柄方案映射；AMD 4.5.1 的物理按键语义取自其文档/启动脚本/二进制字符串，无法从完整源码核对（UNVERIFIED）");
            rep.notes.Add("AMD 4.5.1 没有 keyboard_driving 字符串，因此本适配器不声称已修复其载具鼠标问题");
        }

        // ---------- low-vram (DelusionFix 1.5.2) adapter: controls.ini supported subset ----------
        static void LowVramMapping(View view, Dictionary<string, string> existing, Dictionary<string, string> changes, Dictionary<string, string> defaults, UnifiedReport rep)
        {
            changes["move_up"] = view.V("Movement", "move_forward");
            changes["move_down"] = view.V("Movement", "move_backward");
            changes["move_left"] = view.V("Movement", "move_left");
            changes["move_right"] = view.V("Movement", "move_right");
            // DF 1.5.2 uses the older larpcity field names; current game scheme:
            // A = sprint, X = jump, B = reload/cancel/melee, LS = crouch.
            changes["sprint"] = Combine(view.V("Movement", "sprint"), view.V("Actions", "confirm"));
            changes["crouch"] = view.V("Actions", "crouch");
            changes["reload"] = Combine(view.V("Actions", "reload"), view.V("Actions", "cancel"), view.V("Actions", "melee"));
            changes["jump"] = view.V("Movement", "jump");
            changes["enter_vehicle"] = view.V("Actions", "enter_vehicle");
            changes["interact"] = view.V("Actions", "interact");
            changes["weapon_wheel"] = view.V("Actions", "weapon_wheel");
            changes["cover"] = view.V("Actions", "cover");
            changes["look_behind"] = view.V("Actions", "look_behind");
            changes["focus"] = view.V("Actions", "focus");
            changes["menu"] = view.V("Actions", "menu");
            changes["view"] = view.V("Actions", "view");
            changes["shoot_key"] = TriggerFallback(view.V("Mouse", "shoot"), "Mouse1");
            changes["aim_key"] = TriggerFallback(view.V("Mouse", "aim"), "Mouse2");
            changes["handbrake"] = view.V("Vehicle", "handbrake");
            changes["right_stick_mouse"] = view.V("Actions", "right_stick_mouse");
            changes["dpad_up"] = view.V("Actions", "dpad_up");
            changes["dpad_down"] = view.V("Actions", "dpad_down");
            changes["dpad_left"] = view.V("Actions", "dpad_left");
            changes["dpad_right"] = view.V("Actions", "dpad_right");
            changes["keyboard_driving"] = FlagOn(view.V("Vehicle", "keyboard_driving")) ? "1" : "0";

            rep.unsupported.Add("确认/取消/暂停/地图独立键（DF 1.5.2 controls.ini 未暴露；A/B 按钮本身仍确认/取消）");
            rep.unsupported.Add("载具油门/刹车/转向独立键（DF 与步行共用 move_*）与自定义倾斜键（实现 UNVERIFIED）");
            rep.unsupported.Add("慢走、喇叭、电台、车灯、半按扳机、右摇杆视角、摇杆拖动、飞机与 Extras（DF 1.5.2 controls.ini 未暴露）");
            rep.notes.Add("DelusionFix 1.5.2 的 controls.ini 读取、字段子集与 keyboard_driving 来自其启动脚本/二进制字符串；精确合并与倾斜行为 UNVERIFIED");
            rep.notes.Add("写入 controls.ini 后启动器按 official 路径传 LARP_CONTROLS_INI；原先的 bindings.ini 模式会在关闭统一键位时恢复");
            rep.notes.Add("按当前游戏手柄方案映射（sprint 字段=A=奔跑/确认、crouch 字段=LS=蹲下、reload 字段=B=装弹/取消/近战、jump 字段=X=跳跃）");
            rep.notes.Add("统一 Mouse.aim/shoot 为默认 Mouse2/Mouse1 时，清除键盘 fallback 并保留引擎 LMB/RMB 硬绑定，避免与近战等键冲突");
        }

        // ---------- legacy migration ----------
        static void Fill(Dictionary<string, string> values, HashSet<string> filled, string section, string key, string value)
        {
            string id = section + "." + key;
            if (filled.Contains(id) || string.IsNullOrEmpty(value)) return;
            try
            {
                string n = NormalizeKeys(value);
                values[id] = n;
                filled.Add(id);
            }
            catch { }
        }

        // Split fields can lack one of their semantic parts (e.g. Classic More Better's
        // reload=Ctrl has no reload key). Do not turn the missing part into "none";
        // keep the unified default for it.
        static void FillPart(Dictionary<string, string> values, HashSet<string> filled, string section, string key, string value)
        {
            if (string.IsNullOrEmpty(value)) return;
            try { if (NormalizeKeys(value) == "none") return; } catch { return; }
            Fill(values, filled, section, key, value);
        }

        static void FillFlag(Dictionary<string, string> values, HashSet<string> filled, string section, string key, string value)
        {
            string id = section + "." + key;
            if (filled.Contains(id) || string.IsNullOrEmpty(value)) return;
            try
            {
                values[id] = FlagOn(value) ? "1" : "0";
                filled.Add(id);
            }
            catch { }
        }

        static void Migrate(string gameDir, Dictionary<string, string> values, Func<TrackInfo, string> rootResolver)
        {
            HashSet<string> filled = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            string shared = Path.Combine(gameDir, "bindings.ini");
            if (File.Exists(shared))
                MigrateVodka(InputProfile.Ini(shared), values, filled);
            string mbRoot = TrackDir(rootResolver, "morebetter", gameDir);
            if (mbRoot != null)
            {
                string ctl = Path.Combine(mbRoot, "controls.ini");
                if (File.Exists(ctl)) MigrateLmb(InputProfile.Ini(ctl), values, filled);
                string legacy = Path.Combine(mbRoot, "bindings.ini");
                if (!File.Exists(shared) && File.Exists(legacy))
                    MigrateVodka(InputProfile.Ini(legacy), values, filled);
            }
            string nvRoot = TrackDir(rootResolver, "nvidia", gameDir);
            if (nvRoot != null)
            {
                string ctl = Path.Combine(nvRoot, "controls.ini");
                if (File.Exists(ctl)) MigrateLarpCity(InputProfile.Ini(ctl), values, filled);
            }
            string lvRoot = TrackDir(rootResolver, "lowvram", gameDir);
            if (lvRoot != null)
            {
                string ctl = Path.Combine(lvRoot, "controls.ini");
                if (File.Exists(ctl)) MigrateLarpCity(InputProfile.Ini(ctl), values, filled);
                string leg = Path.Combine(lvRoot, "bindings.ini");
                if (!File.Exists(shared) && File.Exists(leg)) MigrateVodka(InputProfile.Ini(leg), values, filled);
            }
            foreach (string id in new[] { "victory", "amd" })
            {
                string root = TrackDir(rootResolver, id, gameDir);
                if (root == null) continue;
                string leg = Path.Combine(root, "bindings.ini");
                if (!File.Exists(shared) && File.Exists(leg)) MigrateVodka(InputProfile.Ini(leg), values, filled);
            }
        }

        static string TrackDir(Func<TrackInfo, string> rootResolver, string id, string gameDir)
        {
            TrackInfo track = Tracks.ById(id);
            string r = Root(rootResolver, track);
            if (!string.IsNullOrEmpty(r)) return r;
            string parent = Path.GetDirectoryName(Path.GetFullPath(gameDir.TrimEnd('\\', '/')).TrimEnd('\\', '/'));
            if (track != null && !string.IsNullOrEmpty(track.Folder))
            {
                string candidate = Path.Combine(parent, track.Folder);
                if (Directory.Exists(candidate)) return candidate;
            }
            return null;
        }

        static void MigrateVodka(Dictionary<string, string> v, Dictionary<string, string> values, HashSet<string> filled)
        {
            string x; string p; string s;
            v.TryGetValue("MoveUp", out x); Fill(values, filled, "Movement", "move_forward", x);
            v.TryGetValue("MoveDown", out x); Fill(values, filled, "Movement", "move_backward", x);
            v.TryGetValue("MoveLeft", out x); Fill(values, filled, "Movement", "move_left", x);
            v.TryGetValue("MoveRight", out x); Fill(values, filled, "Movement", "move_right", x);
            v.TryGetValue("MoveUp", out x); Fill(values, filled, "Vehicle", "accelerate", x);
            v.TryGetValue("MoveDown", out x); Fill(values, filled, "Vehicle", "brake", x);
            v.TryGetValue("MoveLeft", out x); Fill(values, filled, "Vehicle", "steer_left", x);
            v.TryGetValue("MoveRight", out x); Fill(values, filled, "Vehicle", "steer_right", x);
            v.TryGetValue("A", out x); SplitKeys(x, Default("Actions", "confirm"), out p, out s); FillPart(values, filled, "Movement", "sprint", p); FillPart(values, filled, "Actions", "confirm", s);
            v.TryGetValue("B", out x); SplitKeys(x, Default("Actions", "cancel"), out p, out s); FillPart(values, filled, "Actions", "reload", p); FillPart(values, filled, "Actions", "cancel", s);
            v.TryGetValue("X", out x); SplitKeys(x, Default("Actions", "melee"), out p, out s); FillPart(values, filled, "Movement", "jump", p); FillPart(values, filled, "Actions", "melee", s);
            v.TryGetValue("Y", out x); Fill(values, filled, "Actions", "enter_vehicle", x);
            v.TryGetValue("LB", out x); Fill(values, filled, "Actions", "weapon_wheel", x);
            v.TryGetValue("RB", out x); Fill(values, filled, "Actions", "cover", x);
            v.TryGetValue("LS", out x); Fill(values, filled, "Actions", "crouch", x);
            v.TryGetValue("RS", out x); Fill(values, filled, "Actions", "look_behind", x);
            v.TryGetValue("Focus", out x); Fill(values, filled, "Actions", "focus", x);
            v.TryGetValue("Menu", out x); Fill(values, filled, "Actions", "menu", x);
            v.TryGetValue("View", out x); Fill(values, filled, "Actions", "view", x);
            v.TryGetValue("DpadUp", out x); Fill(values, filled, "Actions", "dpad_up", x);
            v.TryGetValue("DpadDown", out x); Fill(values, filled, "Actions", "dpad_down", x);
            v.TryGetValue("DpadLeft", out x); Fill(values, filled, "Actions", "dpad_left", x);
            v.TryGetValue("DpadRight", out x); SplitKeys(x, Default("Actions", "interact"), out p, out s); FillPart(values, filled, "Actions", "dpad_right", p); FillPart(values, filled, "Actions", "interact", s);
            v.TryGetValue("RT", out x); Fill(values, filled, "Mouse", "shoot", x);
            v.TryGetValue("LT", out x); Fill(values, filled, "Mouse", "aim", x);
            v.TryGetValue("Handbrake", out x); Fill(values, filled, "Vehicle", "handbrake", x);
            v.TryGetValue("Horn", out x); Fill(values, filled, "VehicleExtra", "horn", x);
            v.TryGetValue("Headlights", out x); Fill(values, filled, "VehicleExtra", "headlights", x);
            v.TryGetValue("QuickThrow", out x); Fill(values, filled, "Extras", "quick_throw", x);
            v.TryGetValue("SwitchShoulder", out x); Fill(values, filled, "Extras", "switch_shoulder", x);
            v.TryGetValue("Dive", out x); Fill(values, filled, "Extras", "dive", x);
            v.TryGetValue("VehicleAim", out x); Fill(values, filled, "Extras", "vehicle_aim", x);
            v.TryGetValue("RightStickMouse", out x); Fill(values, filled, "Actions", "right_stick_mouse", x);
            v.TryGetValue("LookUp", out x); Fill(values, filled, "Actions", "look_up", x);
            v.TryGetValue("LookDown", out x); Fill(values, filled, "Actions", "look_down", x);
            v.TryGetValue("LookLeft", out x); Fill(values, filled, "Actions", "look_left", x);
            v.TryGetValue("LookRight", out x); Fill(values, filled, "Actions", "look_right", x);
            v.TryGetValue("AircraftYawLeft", out x); Fill(values, filled, "Aircraft", "yaw_left", x);
            v.TryGetValue("AircraftYawRight", out x); Fill(values, filled, "Aircraft", "yaw_right", x);
            v.TryGetValue("AircraftPitchForward", out x); Fill(values, filled, "Aircraft", "pitch_down", x);
            v.TryGetValue("AircraftPitchBack", out x); Fill(values, filled, "Aircraft", "pitch_up", x);
            v.TryGetValue("AircraftGear", out x); Fill(values, filled, "Aircraft", "gear", x);
            v.TryGetValue("KeyboardDriving", out x);
            if (x == null) v.TryGetValue("keyboard_driving", out x);
            FillFlag(values, filled, "Vehicle", "keyboard_driving", x);
        }

        static bool HasKeyToken(string value, string token)
        {
            string v = NormalizeKeys(value);
            if (v == "none") return false;
            foreach (string part in v.Split(','))
                if (string.Equals(part.Trim(), token, StringComparison.OrdinalIgnoreCase)) return true;
            return false;
        }

        // More Better's fields are pad buttons. Its Classic PC profile and our generated
        // controls.ini target the title's Default layout (Space=A jump, Shift=LS sprint,
        // Ctrl=B crouch); the built-in Modern PC layout (A=Shift, X=Space, LS=Ctrl) is the
        // other scheme. Use the field values to pick the inverse mapping.
        static bool LooksLmbDefaultScheme(Dictionary<string, string> v)
        {
            string a; string c; string r;
            v.TryGetValue("sprint", out a); v.TryGetValue("crouch", out c); v.TryGetValue("reload", out r);
            return HasKeyToken(a, "Space") && HasKeyToken(c, "Shift") && HasKeyToken(r, "Ctrl");
        }

        static void MigrateLmb(Dictionary<string, string> v, Dictionary<string, string> values, HashSet<string> filled)
        {
            string x; string p; string s;
            bool defaultScheme = LooksLmbDefaultScheme(v);
            if (defaultScheme)
            {
                v.TryGetValue("sprint", out x); Fill(values, filled, "Movement", "jump", x);
                v.TryGetValue("crouch", out x); Fill(values, filled, "Movement", "sprint", x);
                v.TryGetValue("reload", out x); SplitKeys(x, Default("Actions", "crouch"), out p, out s);
                FillPart(values, filled, "Actions", "reload", p); FillPart(values, filled, "Actions", "crouch", s);
                v.TryGetValue("jump", out x); Fill(values, filled, "Actions", "melee", x);
            }
            else
            {
                v.TryGetValue("sprint", out x); Fill(values, filled, "Movement", "sprint", x);
                v.TryGetValue("crouch", out x); Fill(values, filled, "Actions", "crouch", x);
                v.TryGetValue("reload", out x); Fill(values, filled, "Actions", "reload", x);
                v.TryGetValue("jump", out x); SplitKeys(x, Default("Actions", "melee"), out p, out s);
                FillPart(values, filled, "Movement", "jump", p); FillPart(values, filled, "Actions", "melee", s);
            }
            string[,] map = {
                { "move_up", "Movement", "move_forward" }, { "move_down", "Movement", "move_backward" },
                { "move_left", "Movement", "move_left" }, { "move_right", "Movement", "move_right" },
                { "cancel", "Actions", "cancel" }, { "confirm", "Actions", "confirm" },
                { "melee", "Actions", "melee" }, { "enter_vehicle", "Actions", "enter_vehicle" },
                { "interact", "Actions", "interact" }, { "cover", "Actions", "cover" },
                { "weapon_wheel", "Actions", "weapon_wheel" }, { "look_behind", "Actions", "look_behind" },
                { "focus", "Actions", "focus" }, { "walk", "Actions", "walk" },
                { "pause", "Actions", "pause" }, { "map", "Actions", "map" }, { "view", "Actions", "view" },
                { "menu", "Actions", "menu" }, { "dpad_up", "Actions", "dpad_up" }, { "dpad_down", "Actions", "dpad_down" },
                { "dpad_left", "Actions", "dpad_left" }, { "dpad_right", "Actions", "dpad_right" },
                { "partial_trigger", "Actions", "partial_trigger" }, { "right_stick_mouse", "Actions", "right_stick_mouse" },
                { "left_stick_drag", "Actions", "left_stick_drag" }, { "right_stick_drag", "Actions", "right_stick_drag" },
                { "horn", "VehicleExtra", "horn" }, { "radio_wheel", "VehicleExtra", "radio" }, { "headlights", "VehicleExtra", "headlights" },
                { "vehicle_throttle", "Vehicle", "accelerate" }, { "vehicle_brake", "Vehicle", "brake" }, { "handbrake", "Vehicle", "handbrake" },
                { "aim_key", "Mouse", "aim" }, { "shoot_key", "Mouse", "shoot" },
                { "flight_throttle_up", "Aircraft", "throttle_up" }, { "flight_throttle_down", "Aircraft", "throttle_down" },
                { "flight_yaw_left", "Aircraft", "yaw_left" }, { "flight_yaw_right", "Aircraft", "yaw_right" },
                { "flight_pitch_up", "Aircraft", "pitch_up" }, { "flight_pitch_down", "Aircraft", "pitch_down" },
                { "flight_roll_left", "Aircraft", "roll_left" }, { "flight_roll_right", "Aircraft", "roll_right" },
                { "flight_fire", "Aircraft", "fire" }, { "flight_gear", "Aircraft", "gear" }
            };
            for (int i = 0; i < map.GetLength(0); i++)
            {
                v.TryGetValue(map[i, 0], out x);
                Fill(values, filled, map[i, 1], map[i, 2], x);
            }
            string kd; v.TryGetValue("keyboard_driving", out kd);
            FillFlag(values, filled, "Vehicle", "keyboard_driving", kd);
        }

        static void MigrateLarpCity(Dictionary<string, string> v, Dictionary<string, string> values, HashSet<string> filled)
        {
            string x; string p; string s;
            v.TryGetValue("move_up", out x); Fill(values, filled, "Movement", "move_forward", x);
            v.TryGetValue("move_down", out x); Fill(values, filled, "Movement", "move_backward", x);
            v.TryGetValue("move_left", out x); Fill(values, filled, "Movement", "move_left", x);
            v.TryGetValue("move_right", out x); Fill(values, filled, "Movement", "move_right", x);
            string sprintRaw; string crouchRaw;
            v.TryGetValue("sprint", out sprintRaw); v.TryGetValue("crouch", out crouchRaw);
            bool modernScheme = HasKeyToken(sprintRaw, "Shift") && HasKeyToken(crouchRaw, "Ctrl");
            if (modernScheme)
            {
                // Actual game scheme fields: A=sprint/confirm, X=jump, LS=crouch, B=reload/cancel/melee.
                SplitKeys(sprintRaw, Default("Actions", "confirm"), out p, out s);
                FillPart(values, filled, "Movement", "sprint", p); FillPart(values, filled, "Actions", "confirm", s);
                Fill(values, filled, "Actions", "crouch", crouchRaw);
                v.TryGetValue("reload", out x); Fill(values, filled, "Actions", "reload", x);
                v.TryGetValue("jump", out x); Fill(values, filled, "Movement", "jump", x);
            }
            else
            {
                // Legacy Default-scheme fields: A=jump/confirm, X=melee, LS=sprint, B=reload/crouch.
                SplitKeys(sprintRaw, Default("Actions", "confirm"), out p, out s);
                FillPart(values, filled, "Movement", "jump", p); FillPart(values, filled, "Actions", "confirm", s);
                Fill(values, filled, "Movement", "sprint", crouchRaw);
                v.TryGetValue("reload", out x); SplitKeys(x, Default("Actions", "crouch"), out p, out s);
                FillPart(values, filled, "Actions", "reload", p); FillPart(values, filled, "Actions", "crouch", s);
                v.TryGetValue("jump", out x); Fill(values, filled, "Actions", "melee", x);
            }
            string[,] map = {
                { "confirm", "Actions", "confirm" }, { "cancel", "Actions", "cancel" }, { "melee", "Actions", "melee" }, { "enter_vehicle", "Actions", "enter_vehicle" },
                { "interact", "Actions", "interact" }, { "cover", "Actions", "cover" }, { "weapon_wheel", "Actions", "weapon_wheel" },
                { "look_behind", "Actions", "look_behind" }, { "focus", "Actions", "focus" }, { "walk", "Actions", "walk" },
                { "pause", "Actions", "pause" }, { "map", "Actions", "map" }, { "view", "Actions", "view" }, { "menu", "Actions", "menu" },
                { "dpad_up", "Actions", "dpad_up" }, { "dpad_down", "Actions", "dpad_down" }, { "dpad_left", "Actions", "dpad_left" }, { "dpad_right", "Actions", "dpad_right" },
                { "soft_trigger", "Actions", "partial_trigger" }, { "right_stick_mouse", "Actions", "right_stick_mouse" },
                { "left_stick_drag", "Actions", "left_stick_drag" }, { "right_stick_drag", "Actions", "right_stick_drag" },
                { "right_stick_up", "Actions", "look_up" }, { "right_stick_down", "Actions", "look_down" },
                { "right_stick_left", "Actions", "look_left" }, { "right_stick_right", "Actions", "look_right" },
                { "horn", "VehicleExtra", "horn" }, { "radio_wheel", "VehicleExtra", "radio" }, { "headlights", "VehicleExtra", "headlights" },
                { "handbrake", "Vehicle", "handbrake" }, { "aim_key", "Mouse", "aim" }, { "shoot_key", "Mouse", "shoot" },
                { "flight_throttle_up", "Aircraft", "throttle_up" }, { "flight_throttle_down", "Aircraft", "throttle_down" },
                { "flight_yaw_left", "Aircraft", "yaw_left" }, { "flight_yaw_right", "Aircraft", "yaw_right" },
                { "flight_pitch_up", "Aircraft", "pitch_up" }, { "flight_pitch_down", "Aircraft", "pitch_down" },
                { "flight_roll_left", "Aircraft", "roll_left" }, { "flight_roll_right", "Aircraft", "roll_right" },
                { "flight_fire", "Aircraft", "fire" }, { "flight_gear", "Aircraft", "gear" }
            };
            for (int i = 0; i < map.GetLength(0); i++)
            {
                v.TryGetValue(map[i, 0], out x);
                Fill(values, filled, map[i, 1], map[i, 2], x);
            }
            v.TryGetValue("keyboard_driving", out x);
            FillFlag(values, filled, "Vehicle", "keyboard_driving", x);
        }

        // ---------- atomic native writes / backups / restore ----------
        static void WriteAtomic(string path, string text)
        {
            string dir = Path.GetDirectoryName(path);
            if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
            string tmp = path + "." + Guid.NewGuid().ToString("N") + ".tmp";
            try
            {
                File.WriteAllText(tmp, text, new UTF8Encoding(false));
                if (File.Exists(path)) File.Replace(tmp, path, null);
                else File.Move(tmp, path);
            }
            catch (Exception ex)
            {
                throw new IOException("无法写入 " + path + "：" + ex.Message, ex);
            }
            finally { try { if (File.Exists(tmp)) File.Delete(tmp); } catch { } }
        }

        static string BackupDir(string gameDir, string trackKey)
        {
            return Path.Combine(ProfileDir(gameDir), "backups", trackKey);
        }

        static void BackupBefore(string gameDir, string trackKey, string path)
        {
            string dir = BackupDir(gameDir, trackKey);
            Directory.CreateDirectory(dir);
            string name = Path.GetFileName(path);
            string orig = Path.Combine(dir, name + ".orig");
            string absent = Path.Combine(dir, name + ".absent");
            if (File.Exists(path))
            {
                string current = File.ReadAllText(path, Encoding.UTF8);
                bool generated = current.IndexOf(Marker, StringComparison.Ordinal) >= 0;
                if (File.Exists(absent))
                {
                    // The original file did not exist. Do not promote our own generated file
                    // to .orig (that would stop RestoreAll from removing it again). Only a
                    // real native file the user created while unified input was off becomes
                    // the new original.
                    if (!generated)
                    {
                        try { File.WriteAllText(orig, current, new UTF8Encoding(false)); File.Delete(absent); }
                        catch (Exception ex) { throw new IOException("无法备份原键位文件：" + path, ex); }
                    }
                }
                else if (!File.Exists(orig))
                {
                    try { File.WriteAllText(orig, current, new UTF8Encoding(false)); }
                    catch (Exception ex) { throw new IOException("无法备份原键位文件：" + path, ex); }
                }
                else if (!generated)
                {
                    string original = File.ReadAllText(orig, Encoding.UTF8);
                    if (!string.Equals(original, current, StringComparison.Ordinal))
                    {
                        try
                        {
                            string stamp = Path.Combine(dir, name + "." + DateTime.Now.ToString("yyyyMMdd-HHmmss") + ".orig");
                            if (!File.Exists(stamp)) File.WriteAllText(stamp, current, new UTF8Encoding(false));
                            File.WriteAllText(orig, current, new UTF8Encoding(false));
                        }
                        catch (Exception ex) { throw new IOException("无法更新键位备份：" + path, ex); }
                    }
                }
            }
            else if (!File.Exists(absent))
            {
                try { File.WriteAllText(absent, "", new UTF8Encoding(false)); }
                catch (Exception ex) { throw new IOException("无法记录键位备份：" + path, ex); }
            }
        }

        static void RestoreIfManaged(string gameDir, Func<TrackInfo, string> rootResolver)
        {
            string shared = Path.Combine(gameDir, "bindings.ini");
            if (File.Exists(shared) && File.ReadAllText(shared, Encoding.UTF8).IndexOf(Marker, StringComparison.Ordinal) >= 0)
                RestoreOne(gameDir, "shared", shared);
            foreach (string id in new[] { "morebetter", "nvidia", "lowvram" })
            {
                string root = TrackDir(rootResolver, id, gameDir);
                if (string.IsNullOrEmpty(root)) continue;
                string path = Path.Combine(root, "controls.ini");
                if (File.Exists(path) && File.ReadAllText(path, Encoding.UTF8).IndexOf(Marker, StringComparison.Ordinal) >= 0)
                    RestoreOne(gameDir, id, path);
            }
            string amdRoot = TrackDir(rootResolver, "amd", gameDir);
            if (!string.IsNullOrEmpty(amdRoot))
            {
                string amdBindings = Path.Combine(amdRoot, "bindings.ini");
                if (File.Exists(amdBindings) && File.ReadAllText(amdBindings, Encoding.UTF8).IndexOf(Marker, StringComparison.Ordinal) >= 0)
                    RestoreOne(gameDir, "amd", amdBindings);
                string amdOptions = Path.Combine(amdRoot, "options.ini");
                if (File.Exists(amdOptions) && File.ReadAllText(amdOptions, Encoding.UTF8).IndexOf(Marker, StringComparison.Ordinal) >= 0)
                    RestoreOne(gameDir, "amd-options", amdOptions);
            }
        }

        static void RestoreAll(string gameDir, Func<TrackInfo, string> rootResolver)
        {
            RestoreOne(gameDir, "shared", Path.Combine(gameDir, "bindings.ini"));
            foreach (string id in TrackOrder)
            {
                string root = TrackDir(rootResolver, id, gameDir);
                if (string.IsNullOrEmpty(root)) continue;
                string file = null;
                if (id == "morebetter") file = Path.Combine(root, "controls.ini");
                else if (id == "nvidia") file = Path.Combine(root, "controls.ini");
                else if (id == "lowvram") file = Path.Combine(root, "controls.ini");
                else if (id == "amd")
                {
                    RestoreOne(gameDir, "amd", Path.Combine(root, "bindings.ini"));
                    RestoreOne(gameDir, "amd-options", Path.Combine(root, "options.ini"));
                }
                if (file != null) RestoreOne(gameDir, id, file);
            }
        }

        static void RestoreOne(string gameDir, string trackKey, string path)
        {
            string dir = BackupDir(gameDir, trackKey);
            string name = Path.GetFileName(path);
            string orig = Path.Combine(dir, name + ".orig");
            string absent = Path.Combine(dir, name + ".absent");
            try
            {
                if (File.Exists(absent))
                {
                    // Original state was "file absent"; this wins if both markers ever exist.
                    if (File.Exists(path)) File.Delete(path);
                }
                else if (File.Exists(orig))
                {
                    string tmp = path + "." + Guid.NewGuid().ToString("N") + ".restore";
                    File.Copy(orig, tmp, true);
                    if (File.Exists(path)) File.Replace(tmp, path, null); else File.Move(tmp, path);
                }
            }
            catch (Exception ex)
            {
                throw new IOException("无法恢复线路原有键位文件：" + path + "：" + ex.Message, ex);
            }
        }

        // keys whose existing line may use another spelling (VODKA aliases are case-insensitive)
        static string[] AliasSpellings(string key)
        {
            switch (key.ToLowerInvariant())
            {
                case "keyboarddriving": return new[] { "KeyboardDriving", "keyboard_driving" };
                case "autopadlayout": return new[] { "AutoPadLayout", "auto_pad_layout" };
                case "vehicleautocenter": return new[] { "VehicleAutoCenter", "vehicle_auto_center" };
                case "nativeactions": return new[] { "NativeActions", "native_actions" };
                case "wheelweaponswitch": return new[] { "WheelWeaponSwitch", "wheel_weapon_switch" };
                case "quickthrow": return new[] { "QuickThrow", "quick_throw" };
                case "switchshoulder": return new[] { "SwitchShoulder", "switch_shoulder" };
                case "vehicleaim": return new[] { "VehicleAim", "vehicle_aim" };
                case "aircraftyawleft": return new[] { "AircraftYawLeft", "aircraft_yaw_left", "YawLeft" };
                case "aircraftyawright": return new[] { "AircraftYawRight", "aircraft_yaw_right", "YawRight" };
                case "aircraftgear": return new[] { "AircraftGear", "aircraft_gear", "LandingGear" };
                case "rightstickmouse": return new[] { "RightStickMouse", "right_stick_mouse" };
                case "aimsensitivity": return new[] { "AimSensitivity", "MouseSensitivity" };
            }
            return new[] { key };
        }

        static void WriteNative(string gameDir, string trackKey, string path, Dictionary<string, string> changes, Dictionary<string, string> defaults, char comment)
        {
            BackupBefore(gameDir, trackKey, path);
            string existing = File.Exists(path) ? File.ReadAllText(path, Encoding.UTF8) : null;
            string text;
            if (existing == null) text = PatchFlat("", changes, defaults);
            else text = PatchFlat(existing, changes, defaults);
            string marker = comment + " Generated by GTA6 Launcher unified input (" + ProfilePath(gameDir) + "). Edit that file instead of this one.";
            if (text.IndexOf(Marker, StringComparison.Ordinal) < 0)
            {
                if (text.Length > 0 && text[0] == '\uFEFF') text = text.Substring(1);
                text = marker + "\r\n" + text;
            }
            WriteAtomic(path, text);
        }

        static string PatchFlat(string original, Dictionary<string, string> changes, Dictionary<string, string> defaults)
        {
            List<string> lines = new List<string>();
            if (!string.IsNullOrEmpty(original))
                lines.AddRange(original.Replace("\r\n", "\n").Split('\n'));
                // remove the empty element caused by the trailing newline
            if (lines.Count > 0 && lines[lines.Count - 1].Length == 0) lines.RemoveAt(lines.Count - 1);
            Regex lineRegex = new Regex(@"^(\s*)([A-Za-z0-9_]+)(\s*=\s*)([^#;]*?)(\s*(?:[#;].*)?)$");
            HashSet<string> written = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (KeyValuePair<string, string> pair in changes)
            {
                string[] names = AliasSpellings(pair.Key);
                bool done = false;
                for (int i = 0; i < lines.Count; i++)
                {
                    Match m = lineRegex.Match(lines[i]);
                    if (!m.Success) continue;
                    bool match = false;
                    foreach (string n in names)
                        if (string.Equals(m.Groups[2].Value, n, StringComparison.OrdinalIgnoreCase)) { match = true; break; }
                    if (!match) continue;
                    if (!done)
                    {
                        lines[i] = m.Groups[1].Value + pair.Key + m.Groups[3].Value + pair.Value + m.Groups[5].Value;
                        done = true;
                    }
                    else lines[i] = null;
                }
                lines.RemoveAll(x => x == null);
                if (done) written.Add(pair.Key.ToLowerInvariant());
            }
            foreach (KeyValuePair<string, string> pair in changes)
            {
                if (written.Contains(pair.Key.ToLowerInvariant())) continue;
                lines.Add(pair.Key + " = " + pair.Value);
                written.Add(pair.Key.ToLowerInvariant());
            }
            if (defaults != null)
            {
                foreach (KeyValuePair<string, string> pair in defaults)
                {
                    if (written.Contains(pair.Key.ToLowerInvariant())) continue;
                    string[] names = AliasSpellings(pair.Key);
                    bool exists = false;
                    foreach (string line in lines)
                    {
                        Match m = lineRegex.Match(line);
                        if (!m.Success) continue;
                        foreach (string n in names)
                            if (string.Equals(m.Groups[2].Value, n, StringComparison.OrdinalIgnoreCase)) { exists = true; break; }
                        if (exists) break;
                    }
                    if (!exists)
                    {
                        lines.Add(pair.Key + " = " + pair.Value);
                        written.Add(pair.Key.ToLowerInvariant());
                    }
                }
            }
            StringBuilder sb = new StringBuilder();
            foreach (string line in lines) sb.Append(line).Append("\r\n");
            return sb.ToString();
        }
    }
}
