// Run against the compiled release with Windows PowerShell (see test.ps1).
using System;
using System.Collections;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Windows.Forms;

public static class TestControls
{
    const BindingFlags Flags =
        BindingFlags.NonPublic | BindingFlags.Public | BindingFlags.Instance | BindingFlags.Static;
    static object Call(object target, string method, params object[] args)
    {
        Type t = target as Type ?? target.GetType();
        return t.GetMethod(method, Flags).Invoke(target is Type ? null : target, args);
    }
    static T Field<T>(object target, string name)
    {
        return (T)target.GetType().GetField(name, Flags).GetValue(target);
    }
    static void Require(bool result, string check)
    {
        if (!result)
            throw new Exception(check);
    }
    [DllImport("SDL3.dll")]
    static extern uint SDL_AttachVirtualJoystick(byte[] desc);
    [DllImport("SDL3.dll")]
    static extern IntPtr SDL_GetJoystickFromID(uint id);
    [DllImport("SDL3.dll")]
    static extern byte SDL_SetJoystickVirtualButton(IntPtr joystick, int button, byte pressed);
    [DllImport("SDL3.dll")]
    static extern byte SDL_DetachVirtualJoystick(uint id);
    [DllImport("SDL3.dll")]
    static extern int SDL_AddGamepadMapping(string map);
    [DllImport("SDL3.dll")]
    static extern IntPtr SDL_OpenGamepad(uint id);
    [DllImport("SDL3.dll")]
    static extern byte SDL_GetGamepadButton(IntPtr pad, int button);
    [DllImport("SDL3.dll")]
    static extern void SDL_CloseGamepad(IntPtr pad);

    static void TestConsoleMode(Assembly asm, string tmp)
    {
        var config = Path.Combine(tmp, "config.ini");
        File.WriteAllLines(config, new[] { "# existing configuration", "track=amd" });
        var main = Enum.Parse(asm.GetType("LarpZhLauncher.Page", true), "Main");
        var type = asm.GetType("LarpZhLauncher.LauncherForm", true);
        var activate = type.GetMethod("Activate", Flags, null, new[] { typeof(string) }, null);
        var planType = asm.GetType("LarpZhLauncher.LaunchPlan", true);
        bool[] expectedModes = { false, true, false };
        for (int visit = 0; visit < expectedModes.Length; visit++)
        {
            bool expectedS = expectedModes[visit];
            using (var form = (Form)Activator.CreateInstance(type, Flags, null, new[] { main, config }, null))
            {
                var row = Field<IEnumerable>(form, "_rows").Cast<object>().Single(r => Field<string>(r, "Action") == "series");
                string model = expectedS ? "S" : "X";
                Require(Field<string>(row, "Value").StartsWith("Xbox Series " + model), "restore displayed Series " + model);
                var plan = Call(planType, "Build", tmp, tmp, Field<bool>(form, "_seriesS"));
                var args = Field<string>(plan, "Arguments").Split(' ').ToList();
                Require(args.Count(a => a == "--console") == 1 && args[args.IndexOf("--console") + 1] ==
                        (expectedS ? "series-s" : "series-x"), "launch restored Series " + model);
                if (visit + 1 < expectedModes.Length)
                    activate.Invoke(form, new object[] { "series" });
            }
        }
        Require(File.ReadAllLines(config).SequenceEqual(new[] { "# existing configuration", "track=amd", "console=series-x" }),
                "mode switches preserve existing preferences");
    }

    static void TestVodkaTrack(Assembly asm, string tmp)
    {
        var tracks = asm.GetType("LarpZhLauncher.Tracks", true);
        var vodka = Call(tracks, "ById", "vodka");
        Require(Field<string>(vodka, "Repo") == "skuza-oss/vodka", "VODKA registry");
        var names = new List<string> { "sources.zip", "SHA256SUMS.txt", "vodka-win64.zip" };
        Require((string)Call(tracks, "PickFor", vodka, names, 0, false) == "vodka-win64.zip", "VODKA Windows asset");
        var root = Directory.CreateDirectory(Path.Combine(tmp, "renamed-vodka")).FullName;
        File.WriteAllText(Path.Combine(root, "vodka.exe"), "");
        var paths = asm.GetType("LarpZhLauncher.Paths", true);
        Require((string)Call(paths, "TrackIdentity", root) == "vodka", "recognise moved VODKA runtime");
        Require((string)Call(paths, "RuntimeExe", root) == Path.Combine(root, "vodka.exe"), "VODKA executable");
        var vodkaPlan = Call(asm.GetType("LarpZhLauncher.LaunchPlan", true), "Build", root, tmp, true);
        Require(Field<IDictionary<string,string>>(vodkaPlan, "Env")["LARP_SHADER_REPLACE"] ==
                    Path.Combine(root, "shader-replace"), "VODKA uses its own shader directory");
    }

    static void TestSharedSaves(Assembly asm, string tmp)
    {
        var saves = asm.GetType("LarpZhLauncher.SaveDirectory", true);
        var plan = asm.GetType("LarpZhLauncher.LaunchPlan", true);
        string config = Path.Combine(tmp, "save selection.ini");
        string data = Path.Combine(tmp, "共享 进度");
        string child = Directory.CreateDirectory(Path.Combine(data, "7952987A", "saves")).FullName;
        Require((string)Call(saves, "Normalize", child) == data, "normalise an existing saves folder");
        Require((string)Call(saves, "Resolve", tmp, config) == Path.Combine(tmp, "data"), "legacy default data root");
        Call(saves, "Remember", data, config);
        foreach (string route in new[] { "Larp", "Larp-AMD", "Larp-Delusion", "Larp-VODKA" })
        {
            string root = Path.Combine(tmp, route);
            var launch = Call(plan, "BuildForConfig", root, tmp, true, config);
            var env = Field<IDictionary<string, string>>(launch, "Env");
            Require(env["LARP_DATA_DIR"] == data && env["LARP_CACHE_DIR"] == Path.Combine(root, "cache"), "shared data, local cache " + route);
        }
        Directory.Move(data, data + ".moved");
        bool missing = false;
        try { Call(saves, "Resolve", tmp, config); }
        catch (TargetInvocationException ex) { missing = ex.InnerException is DirectoryNotFoundException; }
        Require(missing && !Directory.Exists(data), "missing save path cannot silently start a new profile");
    }

    static void TestUpdateFilename(Assembly asm, string tmp)
    {
        var updater = asm.GetType("LarpZhLauncher.LauncherSelfUpdate", true);
        var version = asm.GetType("LarpZhLauncher.AppInfo").GetField("Version", Flags).GetRawConstantValue();
        string old = Path.Combine(tmp, "GTA6中文启动器 v2.3.26.exe");
        string next = Path.Combine(tmp, "GTA6中文启动器 v" + version + ".exe");
        string staged = Path.Combine(tmp, ".gbt-launcher-test.exe");
        Require((string)Call(updater, "UpdatedPath", old) == next, "old version suffix");
        Require((string)Call(updater, "UpdatedPath", Path.Combine(tmp,"GTA6中文启动器.exe")) == next, "unversioned filename");
        Require((string)Call(updater, "UpdatedPath", next) == next, "current version suffix");
        File.WriteAllText(old, "previous");
        File.WriteAllText(staged, "new");
        Action<string> checkStart = path => Require(path == next && !File.Exists(old) && File.ReadAllText(next) == "new", "restart renamed file");
        Action<string> failStart = path => { checkStart(path); throw new IOException("simulated restart failure"); };
        try { Call(updater, "InstallAndRestart", staged, old, failStart); throw new Exception("expected rollback"); }
        catch (TargetInvocationException e) { Require(e.InnerException.Message == "simulated restart failure", "restart error"); }
        Require(File.ReadAllText(old) == "previous" && !File.Exists(next), "restore original filename on failure");
        File.WriteAllText(next, "different");
        try { Call(updater, "InstallAndRestart", staged, old, checkStart); throw new Exception("expected conflict"); }
        catch (TargetInvocationException e) { Require(e.InnerException is IOException, "conflict error"); }
        Require(File.ReadAllText(next) == "different" && File.ReadAllText(old) == "previous", "preserve colliding files");
        File.WriteAllText(next, "new");
        Call(updater, "InstallAndRestart", staged, old, checkStart);
        Require(File.ReadAllText(old + ".gbt-backup") == "previous", "reuse identical download and back up original");
    }

    static void TestOnlineAdmission(Assembly asm, string tmp)
    {
        var gate = asm.GetType("LarpZhLauncher.Menyoo", true);
        var root = Directory.CreateDirectory(Path.Combine(tmp, "coop-track")).FullName;
        File.WriteAllText(Path.Combine(root, "vodka.exe"), "");
        string mods = Path.Combine(root, "mods");
        string data = Directory.CreateDirectory(Path.Combine(mods, "menyooStuff")).FullName;
        string active = Path.Combine(mods, "MenyooDX12.dll");
        string mode = Path.Combine(data, "install_mode.txt");
        string version = Path.Combine(data, "version.txt");
        string config = Path.Combine(data, "menyooConfig.ini");
        File.WriteAllText(Path.Combine(data, "names.json"), "{}");
        File.WriteAllText(version, "v1.2.3");

        byte[] package;
        using (var bytes = new MemoryStream())
        {
            using (var zip = new ZipArchive(bytes, ZipArchiveMode.Create, true))
                foreach (string variant in new[] { "both", "online", "trainer" })
                    using (var file = zip.CreateEntry("payload/bins/" + variant + "/dxgi.dll").Open())
                        file.WriteByte((byte)variant[0]);
            package = bytes.ToArray();
        }
        Func<ZipArchive> archive = () => new ZipArchive(new MemoryStream(package), ZipArchiveMode.Read);
        Func<object> check = () => Call(gate, "CheckOnlineInstall", root, "v1.2.3", archive);
        Action<string> denied = reason => {
            try { check(); }
            catch (TargetInvocationException ex) { if (ex.InnerException is IOException || ex.InnerException is InvalidDataException) return; throw; }
            throw new Exception(reason);
        };
        foreach (string variant in new[] { "both", "online" })
        {
            File.WriteAllText(mode, variant);
            File.WriteAllBytes(active, new[] { (byte)variant[0] });
            var admission = check();
            Require((ushort)admission.GetType().GetProperty("gamePort").GetValue(admission, null) == 7788, "official default game port");
        }
        File.WriteAllText(config, "[other]\nport=42\n[coop]\nPort = 22600 # custom\n[relay]\nport=27019");
        var custom = check();
        Require((ushort)custom.GetType().GetProperty("gamePort").GetValue(custom, null) == 22600, "selected track custom gameplay port");
        File.WriteAllText(config, "[coop]\nport=70000");
        denied("invalid direct gameplay port");
        File.Delete(config);
        File.WriteAllBytes(active, new[] { (byte)'b' });
        denied("different mode DLL with same length and current version marker");
        File.WriteAllText(mode, "both");
        File.WriteAllText(version, "v1.2.2");
        denied("obsolete release with the same DLL");
        File.WriteAllText(version, "v1.2.3");
        File.WriteAllText(mode, "trainer");
        denied("trainer-only configuration");
        File.WriteAllText(mode, "both");
        File.Move(active, active + ".disabled");
        denied("disabled mod");
    }

    public static void Run(string exe, string tmp)
    {
        var asm = Assembly.LoadFile(exe);
        TestUpdateFilename(asm, tmp);
        TestConsoleMode(asm, tmp);
        TestVodkaTrack(asm, tmp);
        TestOnlineAdmission(asm, tmp);
        TestSharedSaves(asm, tmp);
        var garage = asm.GetType("LarpZhLauncher.GarageAddon", true);
        var profile = asm.GetType("LarpZhLauncher.InputProfile", true);
        var mods = Path.Combine(tmp, "mods");
        var data = Path.Combine(mods, "menyooStuff");
        Directory.CreateDirectory(data);
        File.WriteAllText(Path.Combine(mods, "MenyooDX12.dll"), "fixture");
        File.WriteAllText(Path.Combine(data, "names.json"), "{}");
        File.WriteAllText(Path.Combine(data, "install_mode.txt"), "trainer");
        Require((int)Call(garage, "Sync", tmp) == 1, "MOD detection");
        var plugin = Path.Combine(data, "plugins", "GBTGarage.dll");
        var original = File.GetLastWriteTimeUtc(plugin);
        Call(garage, "Sync", tmp);
        Require(original == File.GetLastWriteTimeUtc(plugin), "unnecessary rewrite");
        File.WriteAllText(plugin, "old");
        Call(garage, "Sync", tmp);
        Require(new FileInfo(plugin).Length > 1024, "plugin repair");
        var bin = Directory.CreateDirectory(Path.Combine(tmp, "bin")).FullName;
        File.WriteAllText(Path.Combine(bin, "larp.exe"), "fixture");
        File.WriteAllText(Path.Combine(tmp, ".gbt-track"), "nvidia");
        File.Delete(Path.Combine(mods, "MenyooDX12.dll"));
        Directory.Move(data, Path.Combine(bin, "menyooStuff"));
        data = Path.Combine(bin, "menyooStuff");
        File.Delete(Path.Combine(data, "plugins", "GBTGarage.dll"));
        var proxy = Path.Combine(bin, "dxgi.dll");
        File.WriteAllText(proxy, new string('a', 4096));
        Require((int)Call(garage, "Sync", tmp) == 0, "third-party proxy");
        File.AppendAllText(proxy, "MenyooDX12ProxyMarker");
        Require((int)Call(garage, "Sync", tmp) == 1 && File.Exists(Path.Combine(data, "plugins", "GBTGarage.dll")),
                "proxy repair");
        File.WriteAllText(Path.Combine(data, "install_mode.txt"), "online");
        Require((int)Call(garage, "Sync", tmp) == 0, "online detection");

        var keys = Path.Combine(tmp, "controls.ini");
        File.WriteAllText(keys, "move_up = W, I  # preserve me\r\nsensitivity = 0.8\r\n");
        var editor = (Form)Activator.CreateInstance(asm.GetType("LarpZhLauncher.BindingEditor", true), Flags, null,
                                                    new object[] { tmp, "Test" }, null);
        using (editor)
        {
            editor.Opacity = 0;
            editor.ShowInTaskbar = false;
            editor.Show();
            var grid = Field<DataGridView>(editor, "grid");
            var diagram = Field<Control>(editor, "diagram");
            grid.CurrentCell = grid.Rows[0].Cells[0];
            var bound = Field<Dictionary<string, List<string>>>(diagram, "Bound");
            Require(bound.ContainsKey("W") && bound.ContainsKey("I") && bound.ContainsKey("S"), "all keycaps mapped");
            using (var picture = new Bitmap(diagram.Width, diagram.Height))
                diagram.DrawToBitmap(picture, diagram.ClientRectangle);
            var zones = Field<Dictionary<string, Rectangle>>(diagram, "zones");
            Require(bound.Keys.All(k => zones.ContainsKey(k)), "all bound keys have hit targets");
            var keyW = zones["W"];
            Call(diagram, "OnMouseDown", new MouseEventArgs(MouseButtons.Left, 1, keyW.Left + 2, keyW.Top + 2, 0));
            Require(Field<bool>(editor, "capture"), "single click begins capture");
            Call(editor, "SetKey", "U");
            Require(!bound.ContainsKey("W") && bound.ContainsKey("U") && bound.ContainsKey("I"), "alternate preserved");
            Call(editor, "ClickDiagram", "G");
            Require(Field<ContextMenuStrip>(editor, "choices").Items.Count >= 2 && !Field<bool>(editor, "capture"),
                    "shared key choice");
            Field<ContextMenuStrip>(editor, "choices").Close();
            Field<ComboBox>(editor, "prompts").SelectedIndex = 2;
            Require((bool)Call(editor, "Save"), "save keyboard");
            string saved = File.ReadAllText(keys);
            Require(saved.Contains("move_up = U, I  # preserve me") && saved.Contains("sensitivity = 0.8"),
                    "key round-trip");
            using (var bitmap = new Bitmap(editor.Width, editor.Height))
                editor.DrawToBitmap(bitmap, editor.ClientRectangle);
            Field<Button>(editor, "padTab").PerformClick();
            object reader = Field<object>(editor, "device");
            Require(reader != null, "SDL init");
            var desc = new byte[136];
            desc[0] = 136;
            desc[4] = 1;
            desc[12] = 6;
            desc[14] = 16;
            uint id = SDL_AttachVirtualJoystick(desc);
            Require(id != 0, "virtual device");
            try
            {
                Call(editor, "Rescan");
                Field<ComboBox>(editor, "devices").SelectedIndex = Field<List<uint>>(editor, "ids").IndexOf(id);
                var guid = Field<string>(reader, "Guid");
                Require(guid.Length == 32 && guid != "00000000000000000000000000000000", "device GUID");
                grid.CurrentCell = grid.Rows[0].Cells[0];
                Call(editor, "ClickDiagram", "a");
                Require(Field<bool>(editor, "capture"), "controller diagram capture");
                Call(editor, "ApplyPadInput", new List<string>());
                Require(SDL_SetJoystickVirtualButton(SDL_GetJoystickFromID(id), 2, 1) != 0, "press button");
                var pressed = (List<string>)Call(reader, "Pressed");
                Require(pressed.Contains("b2"), "physical poll");
                Call(editor, "ApplyPadInput", pressed);
                Require((bool)Call(editor, "Save"), "save controller");
                string map = File.ReadAllText(Path.Combine(tmp, "gbt-gamepads.txt")).Trim();
                Require(map.StartsWith(guid + ",") && map.Contains(",a:b2,"), "mapping round-trip");
                Require(SDL_AddGamepadMapping(map) >= 0, "SDL accepts mapping");
                var pad = SDL_OpenGamepad(id);
                Require(pad != IntPtr.Zero, "open remapped device");
                try
                {
                    Call(reader, "Pressed");
                    Require(SDL_GetGamepadButton(pad, 0) != 0, "game receives A from button 2");
                }
                finally
                {
                    SDL_CloseGamepad(pad);
                }
                Call(editor, "Rescan");
                Field<ComboBox>(editor, "devices").SelectedIndex = Field<List<uint>>(editor, "ids").IndexOf(id);
                Require(Convert.ToString(grid.Rows[0].Cells[1].Value) == "b2", "editor reload");
                using (var bitmap = new Bitmap(editor.Width, editor.Height))
                    editor.DrawToBitmap(bitmap, editor.ClientRectangle);
                var env = new Dictionary<string, string>();
                Call(profile, "EnvironmentFor", tmp, env, tmp);
                Require(env["LARP_PROMPTS"] == "xbox" && env["SDL_GAMECONTROLLERCONFIG"].Contains(map) &&
                            env["LARP_CONTROLS_INI"] == keys,
                        "launch environment");
            }
            finally
            {
                SDL_DetachVirtualJoystick(id);
                editor.Close();
            }
        }
    }
}
