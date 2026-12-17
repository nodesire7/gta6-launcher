using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Text;
using System.Text.RegularExpressions;

namespace LarpZhLauncher
{
internal static class InputProfile
{
    internal static readonly string[] Pad =
        ("a b x y leftshoulder rightshoulder lefttrigger righttrigger back start leftstick rightstick dpup dpdown " +
         "dpleft dpright leftx lefty rightx righty").Split();
    internal static readonly string[] Caps =
        "A B X Y LB RB LT RT View Menu LS RS ↑ ↓ ← → 左摇杆横轴 左摇杆纵轴 右摇杆横轴 右摇杆纵轴".Split();
    internal static readonly string[] Labels =
        ("跳跃／确认 蹲下／返回 近战 互动／上下车 武器轮盘 掩体 瞄准／刹车 射击／油门 地图 暂停 冲刺 回头 十字键上 " +
         "十字键下 十字键左 十字键右 移动左右 移动前后 视角左右 视角上下").Split();
    internal static bool OfficialKeys(string root)
    {
        return Paths.TrackIdentity(root) == "nvidia" ||
               (Paths.TrackIdentity(root) == "lowvram" && File.Exists(Path.Combine(root, "controls.ini")));
    }
    internal static string KeyFile(string root)
    {
        return Path.Combine(root, OfficialKeys(root) ? "controls.ini" : "bindings.ini");
    }
    internal static string GameKeyFile(string root, string gameDir)
    {
        // AMD's documented and file-UI location is its own root bindings.ini; its engine
        // also honors LARP_MNK_BINDINGS, so point the env at the same file the editor edits.
        if (Paths.TrackIdentity(root) == "amd") return KeyFile(root);
        if (!string.IsNullOrEmpty(gameDir) && !OfficialKeys(root))
            return Path.Combine(gameDir, "bindings.ini");
        return KeyFile(root);
    }
    internal static string PadFile(string root)
    {
        return Path.Combine(root, "gbt-gamepads.txt");
    }
    internal static readonly string[] Prompts = { "auto", "keys", "xbox", "playstation" };
    internal static readonly string[] PromptNames = { "自动识别", "键盘", "Xbox 手柄", "PlayStation 手柄" };
    internal static Dictionary<string, string> Ini(string path)
    {
        var result = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        if (File.Exists(path))
            foreach (string line in File.ReadLines(path))
            {
                Match m = Regex.Match(line, @"^\s*([\w]+)\s*=\s*([^#;]*)");
                if (m.Success)
                    result[m.Groups[1].Value] = m.Groups[2].Value.Trim();
            }
        return result;
    }
    internal static void Write(string path, string text)
    {
        string tmp = path + "." + Guid.NewGuid().ToString("N") + ".tmp";
        try
        {
            File.WriteAllText(tmp, text, new UTF8Encoding(false));
            if (File.Exists(path))
                File.Replace(tmp, path, null);
            else
                File.Move(tmp, path);
        }
        finally
        {
            if (File.Exists(tmp))
                File.Delete(tmp);
        }
    }
    internal static void Patch(string path, Dictionary<string, string> changes)
    {
        if (changes.Count == 0)
            return;
        var rows = File.Exists(path) ? File.ReadAllLines(path).ToList() : new List<string>();
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        for (int i = 0; i < rows.Count; i++)
        {
            var m = Regex.Match(rows[i], @"^(\s*(\w+)\s*=\s*)[^;#]*?(\s*(?:[;#].*)?)$");
            string value;
            if (m.Success && changes.TryGetValue(m.Groups[2].Value, out value))
            {
                rows[i] = m.Groups[1].Value + value + m.Groups[3].Value;
                seen.Add(m.Groups[2].Value);
            }
        }
        foreach (var pair in changes)
            if (!seen.Contains(pair.Key))
                rows.Add(pair.Key + " = " + pair.Value);
        Write(path, string.Join("\r\n", rows) + "\r\n");
    }
    internal static bool PreserveOnUpdate(string relative, string destination)
    {
        if (!File.Exists(destination))
            return false;
        return new[] { "options.ini", "controls.ini", "bindings.ini", "gbt-gamepads.txt" }.Contains(
            relative, StringComparer.OrdinalIgnoreCase);
    }
    internal static void EnvironmentFor(string root, IDictionary<string, string> env, string gameDir)
    {
        string prompt;
        if (Ini(Path.Combine(root, "options.ini")).TryGetValue("prompts", out prompt) && Prompts.Contains(prompt))
            env["LARP_PROMPTS"] = prompt;
        string keys = GameKeyFile(root, gameDir);
        if (File.Exists(keys))
        {
            if (OfficialKeys(root))
                env["LARP_CONTROLS_INI"] = keys;
            else
            {
                env["LARP_MNK_BINDINGS"] = keys;
                string mode;
                if (Ini(Path.Combine(root, "options.ini")).TryGetValue("darner_mouse", out mode) && mode == "on")
                    env["LARP_MNK"] = "1";
            }
        }
        if (!File.Exists(PadFile(root)))
            return;
        string mappings = File.ReadAllText(PadFile(root)).Trim();
        if (mappings.Length == 0)
            return;
        env["SDL_GAMECONTROLLERCONFIG"] =
            (Environment.GetEnvironmentVariable("SDL_GAMECONTROLLERCONFIG") + "\n" + mappings).Trim();
        if (!File.Exists(Path.Combine(root, "bin", "SDL3.dll")))
            env["LARP_SDL_PATH"] = Path.GetDirectoryName(SdlRuntime());
    }
    internal static string SdlRuntime()
    {
        string dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "GBTGame",
                                  "LarpInput", "SDL-3.2.28");
        Directory.CreateDirectory(dir);
        string path = Path.Combine(dir, "SDL3.dll");
        const string hash = "55F17C87B32E07EF46365D604131C063014E4E47CE58DA9EC061720DDFB90D82";
        if (File.Exists(path) && Updater.Hash(path) == hash)
            return path;
        string tmp = path + "." + Guid.NewGuid().ToString("N") + ".tmp";
        try
        {
            using (var input = Assembly.GetExecutingAssembly().GetManifestResourceStream("InputSDL")) using (
                var output = File.Create(tmp)) input.CopyTo(output);
            if (Updater.Hash(tmp) != hash)
                throw new IOException("内置 SDL 校验失败");
            if (File.Exists(path))
                File.Replace(tmp, path, null);
            else
            {
                try
                {
                    File.Move(tmp, path);
                }
                catch (IOException)
                {
                    if (!File.Exists(path) || Updater.Hash(path) != hash)
                        throw;
                }
            }
        }
        finally
        {
            if (File.Exists(tmp))
                File.Delete(tmp);
        }
        return path;
    }
}
}
