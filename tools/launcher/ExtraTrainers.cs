using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;

namespace LarpZhLauncher
{
    // Optional third-party trainers installed from their official GitHub releases.
    // Only the tracks for which the upstream project documents support are offered.
    internal static class ExtraTrainers
    {
        internal sealed class Definition
        {
            public string Id, Name, Repo, Detail, Keys;
            public string[] Tracks;
        }

        static readonly string[] LarpTracks = { "nvidia", "amd", "morebetter", "vodka", "vodka-rdna", "victory" };

        internal static readonly Definition[] All =
        {
            new Definition {
                Id = "kerosene", Name = "Kerosene", Repo = "ACDevkit/Kerosene",
                Detail = "开源剧情修改器，基于 ViceHook。菜单键 F4（VIctory 上为 F7）。",
                Keys = "F4", Tracks = LarpTracks
            },
            new Definition {
                Id = "vise", Name = "VISE", Repo = "letilav0/VISE",
                Detail = "VI Script Extender：脚本扩展、自带修改器菜单和插件加载器。菜单键通常为 Insert / F4。",
                Keys = "Insert / F4", Tracks = LarpTracks
            },
            new Definition {
                Id = "modmee", Name = "Modmee Character Editor", Repo = "Modmee/modmee-character-editor",
                Detail = "角色外观编辑器（是 VISE 插件，安装时会先确保 VISE 已安装）。菜单键 F5。",
                Keys = "F5", Tracks = LarpTracks
            },
            new Definition {
                Id = "gta6master", Name = "GTA6Master-Vodka", Repo = "dliedke/gta6master-vodka",
                Detail = "独立注入式 GTA VI 剧情修改器，支持 VODKA 系列。菜单键 Insert / Home；安装后启动 VODKA 时自动启动加载器。",
                Keys = "Insert / Home", Tracks = new[] { "vodka", "vodka-rdna" }
            },
            new Definition {
                Id = "vicehook", Name = "ViceHook", Repo = "0x000NULL/vicehook",
                Detail = "ASI 脚本钩子、Lua 模组加载器和自带 ViceMenu 修改器。菜单键 F4。",
                Keys = "F4", Tracks = LarpTracks
            },
            new Definition {
                Id = "leonida", Name = "Leonida Map Tracker", Repo = "dimouch-design/Leonida-Map-Tracker",
                Detail = "在游戏大地图和迷你地图上显示收藏品与探索进度并自动勾选。使用 VISE 插件；安装时若缺 VISE 会先自动安装。",
                Keys = "地图标记", Tracks = LarpTracks
            },
            new Definition {
                Id = "nativequit", Name = "NativeQuit", Repo = "0xAuro/NativeQuit",
                Detail = "在暂停菜单加入原版风格的退出游戏和保存确认窗口（VISE 插件，安装时若缺 VISE 会先自动安装）。",
                Keys = "暂停菜单", Tracks = LarpTracks
            },
            new Definition {
                Id = "x3gps", Name = "x3GPS", Repo = "Alexr03/x3GPS",
                Detail = "改进 GPS 导航：更好的路线、小地图缩放和道路箭头。独立的 DLL，不需要脚本扩展；菜单键 Home。",
                Keys = "Home", Tracks = LarpTracks
            }
        };

        // Launcher-owned x3GPS menu localization. The upstream x3GPS.dll in the
        // game's mods folder is never edited. Only a launcher process gets a
        // higher-priority LARP_MODS_DIR with this same-named DLL, so direct
        // starts and upstream launchers continue to show the original English UI.
        const string X3GpsZhTag = "v0.3.2";
        const string X3GpsZhHash = "ee218afb6ecfc5828f3f63ec6557765e55a9ed6aad9c8ca99e4db6600023b053";
        const string X3GpsOfficialHash = "075e4fdcfb0af129bb8b6f912ba8070999fe050463b98128a1d4fb615df71502";

        static string X3GpsShadowDir()
        {
            string local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            if (string.IsNullOrEmpty(local)) local = Environment.GetEnvironmentVariable("LOCALAPPDATA");
            return Path.Combine(local, "GBTGame", "Launcher", "x3gps-zh", "0.3.2");
        }

        static string EnsureX3GpsShadow()
        {
            string dir = X3GpsShadowDir();
            string path = Path.Combine(dir, "x3GPS.dll");
            if (File.Exists(path) && string.Equals(Updater.Hash(path), X3GpsZhHash, StringComparison.OrdinalIgnoreCase))
                return path;
            using (Stream source = typeof(ExtraTrainers).Assembly.GetManifestResourceStream("X3GpsZhRuntime"))
            {
                if (source == null) throw new IOException("启动器未内置 x3GPS 独立汉化文件");
                Directory.CreateDirectory(dir);
                string temp = path + ".tmp";
                using (var target = File.Create(temp)) source.CopyTo(target);
                if (File.Exists(path)) File.Delete(path);
                File.Move(temp, path);
            }
            return path;
        }

        internal static Definition Find(string id)
        {
            Definition def = All.FirstOrDefault(item => item.Id == id);
            if (def == null) throw new IOException("未知修改器");
            return def;
        }

        internal static bool Supports(Definition def, string track)
        {
            return def.Tracks.Contains(track, StringComparer.OrdinalIgnoreCase);
        }

        static string Mods(string root) { return Path.Combine(root, "mods"); }

        static string ViseDir(string root)
        {
            // Larp/larp-amd keep the runner in bin\; VODKA/Victory keep it at the root.
            return Path.GetDirectoryName(Paths.RuntimeExe(root));
        }

        static string Gta6Dir()
        {
            string local = Environment.GetEnvironmentVariable("LOCALAPPDATA");
            if (string.IsNullOrEmpty(local)) local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            return Path.Combine(local, "GBTGame", "Launcher", "trainers", "gta6master");
        }

        static string TagPath(string id, string root)
        {
            if (id == "gta6master") return Path.Combine(Gta6Dir(), "gbt-gta6master.tag");
            return Path.Combine(Mods(root), ".gbt-" + id + ".tag");
        }

        static string ReadTag(string path)
        {
            try { return File.Exists(path) ? File.ReadAllText(path, Encoding.UTF8).Trim() : ""; }
            catch { return ""; }
        }

        static void WriteTag(string id, string root, string tag)
        {
            string path = TagPath(id, root);
            Directory.CreateDirectory(Path.GetDirectoryName(path));
            File.WriteAllText(path, tag, new UTF8Encoding(false));
        }

        static bool Present(string id, string root, string track = null)
        {
            switch (id)
            {
                case "kerosene": return File.Exists(Path.Combine(Mods(root), "Kerosene.asi"));
                case "vise": return File.Exists(Path.Combine(ViseDir(root), "vise_core.dll"));
                case "modmee": return File.Exists(Path.Combine(ViseDir(root), "plugins", "modmee.asi"))
                    && File.Exists(Path.Combine(ViseDir(root), "plugins", "modmee_core", "modmee_core.dll"));
                case "gta6master": return File.Exists(Path.Combine(Gta6Dir(), "gta6master.exe"));
                case "vicehook": return File.Exists(Path.Combine(Mods(root), "ViceHook.dll"));
                case "leonida": return File.Exists(Path.Combine(ViseDir(root), "plugins", "LeonidaNativeMap.asi"));
                case "nativequit": return File.Exists(Path.Combine(ViseDir(root), "plugins", "NativeQuit.asi"));
                case "x3gps": return File.Exists(Path.Combine(X3GpsModsDir(track, root), "x3GPS.dll"));
                default: return false;
            }
        }

        static bool Parked(string id, string root, string track = null)
        {
            string active = ActivePath(id, root, track);
            return !string.IsNullOrEmpty(active) && File.Exists(active + ".disabled");
        }

        static string X3GpsModsDir(string track, string root)
        {
            // x3GPS documents larp's runner mods folder as the AppData location.
            if (track == "nvidia" || track == "amd")
                return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "larp", "mods");
            return Mods(root);
        }

        static string ActivePath(string id, string root, string track = null)
        {
            switch (id)
            {
                case "kerosene": return Path.Combine(Mods(root), "Kerosene.asi");
                case "vise": return Path.Combine(ViseDir(root), "vise_core.dll");
                case "modmee": return Path.Combine(ViseDir(root), "plugins", "modmee.asi");
                case "gta6master": return Path.Combine(Gta6Dir(), "gta6master.exe");
                case "vicehook": return Path.Combine(Mods(root), "ViceHook.dll");
                case "leonida": return Path.Combine(ViseDir(root), "plugins", "LeonidaNativeMap.asi");
                case "nativequit": return Path.Combine(ViseDir(root), "plugins", "NativeQuit.asi");
                case "x3gps": return Path.Combine(X3GpsModsDir(track, root), "x3GPS.dll");
                default: return "";
            }
        }

        static void ClearParked(string active)
        {
            string parked = active + ".disabled";
            if (File.Exists(parked)) File.Delete(parked);
        }

        internal static string Status(string id, string track, string root)
        {
            Definition def = Find(id);
            if (!Supports(def, track)) return "当前线路不支持";
            if (string.IsNullOrEmpty(root) || !File.Exists(Paths.RuntimeExe(root))) return "线路未安装";
            string tag = ReadTag(TagPath(id, root));
            if (Present(id, root, track))
            {
                if (id == "vicehook" && tag.Length == 0 && File.Exists(Path.Combine(Mods(root), "Kerosene.asi")))
                    return "已启用（随 Kerosene 附带）";
                if (id == "x3gps" && tag == X3GpsZhTag) return "已启用 " + tag + " · 启动器汉化";
                return tag.Length > 0 ? "已启用 " + tag : "已启用（版本未知）";
            }
            if (Parked(id, root, track))
            {
                if (id == "x3gps" && tag == X3GpsZhTag) return "已停用 " + tag + " · 启动器汉化";
                return tag.Length > 0 ? "已停用 " + tag : "已停用（版本未知）";
            }
            return "未安装";
        }

        internal static Dictionary<string, string> Statuses(string track, string root)
        {
            var values = new Dictionary<string, string>();
            foreach (Definition def in All) if (Supports(def, track)) values[def.Id] = Status(def.Id, track, root);
            return values;
        }

        // Called by the launcher's prepared launch environment.  VODKA accepts
        // LARP_MODS_DIR through its explicit helper allow-list; the other larp
        // family engines receive the same environment from their prepared plan.
        internal static void ApplyX3GpsChineseEnvironment(string track, string root, IDictionary<string, string> environment)
        {
            try
            {
                if (!Supports(Find("x3gps"), track)) return;
                if (!Present("x3gps", root, track)) return;
                if (ReadTag(TagPath("x3gps", root)) != X3GpsZhTag) return;
                string installed = Path.Combine(X3GpsModsDir(track, root), "x3GPS.dll");
                if (!string.Equals(Updater.Hash(installed), X3GpsOfficialHash, StringComparison.OrdinalIgnoreCase)) return;
                string shadow = EnsureX3GpsShadow();
                environment["LARP_MODS_DIR"] = Path.GetDirectoryName(shadow);
            }
            catch { /* x3GPS still works in English if localization is unavailable */ }
        }

        internal static string SetEnabled(string id, string track, string root, bool enable)
        {
            Definition def = Find(id);
            if (!Supports(def, track)) throw new IOException("当前线路不支持 " + def.Name);
            if (string.IsNullOrEmpty(root) || !File.Exists(Paths.RuntimeExe(root))) throw new IOException("请先安装所选线路");
            string active = ActivePath(id, root, track);
            string parked = active + ".disabled";
            if (enable)
            {
                if (!File.Exists(parked)) throw new IOException(def.Name + " 尚未安装或已经是启用状态");
                File.Move(parked, active);
                return "已启用 " + def.Name + "。";
            }
            if (!File.Exists(active)) throw new IOException(def.Name + " 尚未安装或已经是停用状态");
            if (id == "vicehook" && File.Exists(Path.Combine(Mods(root), "Kerosene.asi")))
                throw new IOException("Kerosene 正在使用 ViceHook，请先停用 Kerosene。");
            if (id == "vise" && (File.Exists(Path.Combine(ViseDir(root), "plugins", "modmee.asi"))
                || File.Exists(Path.Combine(ViseDir(root), "plugins", "NativeQuit.asi"))
                || File.Exists(Path.Combine(ViseDir(root), "plugins", "LeonidaNativeMap.asi"))))
                throw new IOException("Modmee / NativeQuit / Leonida Map Tracker 需要 VISE，请先停用这些插件。");
            if (id == "vise" && File.Exists(Path.Combine(Mods(root), "Kerosene.asi")))
                throw new IOException("Kerosene 可能正在使用 VISE 加载器，请先停用 Kerosene。");
            if (id == "gta6master" && Process.GetProcessesByName("gta6master").Length > 0)
                throw new IOException("请先关闭 GTA6Master 再停用。");
            try { File.Move(active, parked); }
            catch (IOException)
            {
                throw new IOException("无法停用 " + def.Name + "，文件正被游戏或修改器占用，请先关闭游戏。");
            }
            return "已停用 " + def.Name + "。";
        }

        static void Report(string message)
        {
            if (Environment.GetEnvironmentVariable("GBT_UI_PROGRESS") != "1") return;
            Console.Error.WriteLine("GBT " + new System.Web.Script.Serialization.JavaScriptSerializer().Serialize(message));
        }

        static UpstreamRelease Latest(Definition def, string track, out Endpoint route, out string asset)
        {
            route = Updater.RouteFor(def.Repo);
            List<UpstreamRelease> releases = Updater.FetchReleases(def.Repo, route, 30000);
            foreach (UpstreamRelease release in releases)
            {
                if (release.AllAssets.Count == 0)
                    release.AllAssets = Updater.FetchAssetNames(route, def.Repo, release.Tag, 30000);
                asset = PickAsset(def.Id, track, release.AllAssets);
                if (asset != null) { release.AssetName = asset; return release; }
            }
            throw new IOException("最新发行版中没有找到 Windows 安装包");
        }

        static string PickAsset(string id, string track, List<string> names)
        {
            switch (id)
            {
                case "kerosene":
                    string suffix = track == "victory" ? "-victory-darner.zip" : "-larp.zip";
                    return names.FirstOrDefault(name => name.StartsWith("Kerosene-", StringComparison.OrdinalIgnoreCase)
                        && name.EndsWith(suffix, StringComparison.OrdinalIgnoreCase));
                case "vise":
                    return names.FirstOrDefault(name => name.StartsWith("VISE-Runner-Bundle-", StringComparison.OrdinalIgnoreCase)
                        && name.EndsWith("-windows-x64.zip", StringComparison.OrdinalIgnoreCase));
                case "modmee":
                    return names.FirstOrDefault(name => name.StartsWith("ModmeeCharacterEditor-", StringComparison.OrdinalIgnoreCase)
                        && name.EndsWith("-Universal.zip", StringComparison.OrdinalIgnoreCase));
                case "gta6master":
                    return names.FirstOrDefault(name => string.Equals(name, "gta6master-vodka-x64.zip", StringComparison.OrdinalIgnoreCase));
                case "vicehook":
                    return names.FirstOrDefault(name => name.StartsWith("ViceHook-", StringComparison.OrdinalIgnoreCase)
                        && name.EndsWith("-windows-x64.zip", StringComparison.OrdinalIgnoreCase));
                case "leonida":
                    return names.FirstOrDefault(name => name.StartsWith("Leonida-Map-Tracker-", StringComparison.OrdinalIgnoreCase)
                        && name.EndsWith(".zip", StringComparison.OrdinalIgnoreCase));
                case "nativequit":
                    return names.FirstOrDefault(name => name.StartsWith("NativeQuit-", StringComparison.OrdinalIgnoreCase)
                        && name.EndsWith(".zip", StringComparison.OrdinalIgnoreCase));
                case "x3gps":
                    return names.FirstOrDefault(name => name.StartsWith("x3GPS-", StringComparison.OrdinalIgnoreCase)
                        && name.EndsWith(".zip", StringComparison.OrdinalIgnoreCase));
                default: return null;
            }
        }

        static void ExtractZip(string zipFile, string directory)
        {
            Directory.CreateDirectory(directory);
            string root = Path.GetFullPath(directory).TrimEnd('\\') + "\\";
            using (var zip = ZipFile.OpenRead(zipFile))
            {
                foreach (ZipArchiveEntry entry in zip.Entries)
                {
                    if (entry.FullName.EndsWith("/", StringComparison.Ordinal)) continue;
                    string relative = entry.FullName.Replace('/', Path.DirectorySeparatorChar);
                    string destination = Path.GetFullPath(Path.Combine(directory, relative));
                    if (!destination.StartsWith(root, StringComparison.OrdinalIgnoreCase)) throw new InvalidDataException("ZIP 路径越界");
                    Directory.CreateDirectory(Path.GetDirectoryName(destination));
                    entry.ExtractToFile(destination, true);
                }
            }
        }

        static void CopyTree(string source, string destination)
        {
            Directory.CreateDirectory(destination);
            foreach (string file in Directory.GetFiles(source, "*", SearchOption.AllDirectories))
            {
                string relative = file.Substring(source.Length).TrimStart('\\', '/');
                string target = Path.Combine(destination, relative);
                Directory.CreateDirectory(Path.GetDirectoryName(target));
                File.Copy(file, target, true);
            }
        }

        static string SingleFolder(string directory)
        {
            string[] files = Directory.GetFiles(directory);
            string[] dirs = Directory.GetDirectories(directory);
            return files.Length == 0 && dirs.Length == 1 ? dirs[0] : directory;
        }

        static void WriteDefaultViseConfig(string directory, string bundle)
        {
            string ini = Path.Combine(directory, "vise.ini");
            string bundleIni = Path.Combine(bundle, "vise.ini");
            // The official installer replaces its own unchanged ini with defaults
            // that enable overlays (needed for Kerosene/Modmee) and raises the Luau
            // script cap. Preserve a user-edited ini on updates.
            bool unchanged = !File.Exists(ini) || (File.Exists(bundleIni)
                && string.Equals(File.ReadAllText(ini).Trim(), File.ReadAllText(bundleIni).Trim(), StringComparison.Ordinal));
            if (unchanged)
                File.WriteAllText(ini, "[vise]\r\ntick_hz = 60\r\ngame_tick = frame\r\nlog_level = info\r\n" +
                    "enable_luau_watch = true\r\nenable_overlay = true\r\nhide_cursor = false\r\nauto_skip_intro = false\r\n" +
                    "\r\n[luau]\r\nmax_scripts = 64\r\n", new UTF8Encoding(false));
            string viceHook = Path.Combine(directory, "ViceHook.ini");
            if (!File.Exists(viceHook)) File.WriteAllText(viceHook, "[keys]\r\nreload_key=145\r\n", new UTF8Encoding(false));
        }

        static string ApplyVise(string stage, string root)
        {
            string bundle = SingleFolder(stage);
            string target = ViseDir(root);
            Directory.CreateDirectory(target);
            string[] roots = { "ViceHook.dll", "vise-bundle.json", "vise.ini", "vise_core.dll", "xinput1_4.dll" };
            foreach (string name in roots)
            {
                string source = Path.Combine(bundle, name);
                if (!File.Exists(source)) continue;
                string dest = Path.Combine(target, name);
                if (name == "vise.ini" && File.Exists(dest)) continue;
                File.Copy(source, dest, true);
            }
            foreach (string folder in new[] { "mods", "plugins", "profiles", "scripts" })
            {
                string source = Path.Combine(bundle, folder);
                if (Directory.Exists(source)) CopyTree(source, Path.Combine(target, folder));
            }
            WriteDefaultViseConfig(target, bundle);
            return target;
        }

        static string DownloadRelease(Definition def, string track, Action<long, long> progress, out string temp, out UpstreamRelease release)
        {
            Endpoint route; string asset;
            release = Latest(def, track, out route, out asset);
            temp = Path.Combine(Path.GetTempPath(), "gbt-trainer-" + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(temp);
            try
            {
                string zip = Path.Combine(temp, asset);
                Report("正在下载 " + def.Name + " " + release.Tag + "…");
                Updater.Download(route, release.UpdateUrl, zip, 900000, progress);
                string stage = Path.Combine(temp, "unpacked");
                ExtractZip(zip, stage);
                return stage;
            }
            catch
            {
                try { Directory.Delete(temp, true); } catch { }
                throw;
            }
        }

        internal static string Install(string id, string track, string root, Action<long, long> progress)
        {
            Definition def = Find(id);
            if (!Supports(def, track)) throw new IOException("当前线路不支持 " + def.Name);
            if (string.IsNullOrEmpty(root) || !File.Exists(Paths.RuntimeExe(root))) throw new IOException("请先安装所选线路");

            if ((id == "modmee" || id == "leonida" || id == "nativequit") && !Present("vise", root))
            {
                Report(def.Name + " 需要 VISE，正在先安装 VISE…");
                Install("vise", track, root, progress);
            }

            string temp = null;
            try
            {
                UpstreamRelease release;
                string stage = DownloadRelease(def, track, progress, out temp, out release);
                if (id == "kerosene")
                {
                    string mods = Mods(root);
                    CopyTree(Path.Combine(stage, "mods"), mods);
                    // Larp/larp-amd/VODKA/VODKA RDNA use the loader beside the runner exe.
                    // More Better and Victory load mods natively; their upstream installer
                    // deliberately does not add the xinput loader. If VISE is already the
                    // active loader, keep it: VISE can host ViceHook/Kerosene plugins.
                    bool needsLoader = track == "nvidia" || track == "amd" || track == "vodka" || track == "vodka-rdna";
                    if (needsLoader && !Present("vise", root))
                    {
                        string loader = Path.Combine(stage, "bin", "xinput1_4.dll");
                        if (!File.Exists(loader)) throw new IOException("Kerosene 压缩包缺少 xinput1_4.dll");
                        string destDir = Path.GetDirectoryName(Paths.RuntimeExe(root));
                        File.Copy(loader, Path.Combine(destDir, "xinput1_4.dll"), true);
                    }
                    ClearParked(Path.Combine(Mods(root), "Kerosene.asi"));
                    WriteTag(id, root, release.Tag);
                    return "Kerosene " + release.Tag + " 已安装到 " + track + "。按 " + def.Keys + " 打开菜单。";
                }
                if (id == "vise")
                {
                    string target = ApplyVise(stage, root);
                    ClearParked(Path.Combine(ViseDir(root), "vise_core.dll"));
                    WriteTag(id, root, release.Tag);
                    return "VISE " + release.Tag + " 已安装到 " + target + "。按 Insert / F4 打开菜单。";
                }
                if (id == "modmee")
                {
                    string pluginSource = Path.Combine(stage, "payload", "editor", "plugins");
                    if (!Directory.Exists(pluginSource)) throw new IOException("Modmee 压缩包缺少 payload\\editor\\plugins");
                    string target = Path.Combine(ViseDir(root), "plugins");
                    CopyTree(pluginSource, target);
                    ClearParked(Path.Combine(target, "modmee.asi"));
                    WriteTag(id, root, release.Tag);
                    return "Modmee Character Editor " + release.Tag + " 已安装。按 F5 打开。";
                }
                if (id == "leonida")
                {
                    string source = Path.Combine(SingleFolder(stage), "mods");
                    if (!File.Exists(Path.Combine(source, "LeonidaNativeMap.asi"))
                        || !Directory.Exists(Path.Combine(source, "LeonidaMap")))
                        throw new IOException("Leonida Map Tracker 压缩包缺少 mods 内容");
                    string target = Path.Combine(ViseDir(root), "plugins");
                    CopyTree(source, target);
                    ClearParked(Path.Combine(target, "LeonidaNativeMap.asi"));
                    WriteTag(id, root, release.Tag);
                    return "Leonida Map Tracker " + release.Tag + " 已安装到 VISE 插件。地图上会显示收藏品进度。";
                }
                if (id == "nativequit")
                {
                    string target = Path.Combine(ViseDir(root), "plugins");
                    Directory.CreateDirectory(target);
                    foreach (string file in Directory.GetFiles(stage))
                    {
                        string name = Path.GetFileName(file);
                        string destination = Path.Combine(target, name);
                        // NativeQuit.ini holds the user's save-before-quit preference.
                        if (name == "NativeQuit.ini" && File.Exists(destination)) continue;
                        File.Copy(file, destination, true);
                    }
                    if (!File.Exists(Path.Combine(target, "NativeQuit.asi"))) throw new IOException("NativeQuit 压缩包缺少 NativeQuit.asi");
                    ClearParked(Path.Combine(target, "NativeQuit.asi"));
                    WriteTag(id, root, release.Tag);
                    return "NativeQuit " + release.Tag + " 已安装到 VISE 插件。暂停菜单会出现 Quit Game。";
                }
                if (id == "x3gps")
                {
                    if (release.Tag != X3GpsZhTag)
                        throw new IOException("最新 x3GPS " + release.Tag + " 尚未适配独立汉化，已保留当前版本。");
                    string source = Path.Combine(stage, "x3GPS.dll");
                    if (!File.Exists(source)) throw new IOException("x3GPS 压缩包缺少 x3GPS.dll");
                    string target = X3GpsModsDir(track, root);
                    Directory.CreateDirectory(target);
                    string destination = Path.Combine(target, "x3GPS.dll");
                    File.Copy(source, destination, true);
                    ClearParked(destination);
                    WriteTag(id, root, release.Tag);
                    EnsureX3GpsShadow();
                    return "x3GPS " + release.Tag + " 已安装到 " + target + "。通过启动器启动游戏时使用独立中文菜单；游戏内按 Home 打开。";
                }
                if (id == "gta6master")
                {
                    string target = Gta6Dir();
                    if (Directory.Exists(target)) Directory.Delete(target, true);
                    CopyTree(SingleFolder(stage), target);
                    if (!File.Exists(Path.Combine(target, "gta6master.exe"))) throw new IOException("GTA6Master 压缩包缺少 gta6master.exe");
                    Directory.CreateDirectory(Path.GetDirectoryName(TagPath(id, root)));
                    File.WriteAllText(TagPath(id, root), release.Tag, new UTF8Encoding(false));
                    return "GTA6Master " + release.Tag + " 已安装。启动 VODKA 时会自动启动它；菜单键 Insert / Home。";
                }
                // ViceHook standalone: copy its bin payload into mods\ beside the runner.
                string bin = Path.Combine(stage, "bin");
                if (!Directory.Exists(bin)) throw new IOException("ViceHook 压缩包缺少 bin 目录");
                CopyTree(bin, Mods(root));
                ClearParked(Path.Combine(Mods(root), "ViceHook.dll"));
                if ((track == "nvidia" || track == "amd") && !Present("vise", root))
                {
                    string destDir = Path.GetDirectoryName(Paths.RuntimeExe(root));
                    string activeLoader = Path.Combine(destDir, "xinput1_4.dll");
                    if (!File.Exists(activeLoader))
                    {
                        string loaderName = release.AllAssets.FirstOrDefault(name => name.StartsWith("ViceHook-loader-", StringComparison.OrdinalIgnoreCase)
                            && name.EndsWith("-x64.zip", StringComparison.OrdinalIgnoreCase));
                        if (loaderName != null)
                        {
                            Endpoint route = Updater.RouteFor(def.Repo);
                            release.AssetName = loaderName;
                            string loaderZip = Path.Combine(temp, loaderName);
                            Updater.Download(route, release.UpdateUrl, loaderZip, 300000, progress);
                            string loaderStage = Path.Combine(temp, "loader");
                            ExtractZip(loaderZip, loaderStage);
                            string loader = Path.Combine(loaderStage, "xinput1_4.dll");
                            if (File.Exists(loader)) File.Copy(loader, activeLoader, true);
                        }
                    }
                }
                WriteTag(id, root, release.Tag);
                return "ViceHook " + release.Tag + " 已安装。按 F4 打开 ViceMenu。";
            }
            finally
            {
                if (!string.IsNullOrEmpty(temp)) try { Directory.Delete(temp, true); } catch { }
            }
        }

        // Called just before starting a supported VODKA runtime. The injector waits
        // for vodka.exe itself, so launching it first is safe and means no separate
        // click is needed in normal play.
        internal static string AutoStart(string id, string track, string root)
        {
            if (id != "gta6master") return "";
            Definition def = Find(id);
            if (!Supports(def, track) || !Present(id, null)) return "";
            string exe = Path.Combine(Gta6Dir(), "gta6master.exe");
            if (!File.Exists(exe)) return "";
            try
            {
                if (Process.GetProcessesByName("gta6master").Length > 0) return "";
                Process.Start(new ProcessStartInfo(exe) { WorkingDirectory = Gta6Dir(), UseShellExecute = true });
                return "已启动 GTA6Master，等待游戏窗口自动注入。";
            }
            catch { return ""; }
        }

        internal static object Info(string id, string track, string root)
        {
            Definition def = Find(id);
            if (!Supports(def, track)) return new { message = def.Name + " 不支持当前线路。", enabled = false, installed = false, canToggle = false };
            bool enabled = Present(id, root, track);
            bool installed = enabled || Parked(id, root, track);
            string detail = def.Detail;
            if (id == "x3gps")
                detail += "\n独立汉化：通过本启动器启动时显示中文菜单；直接启动游戏或上游启动器仍是英文。上游 x3GPS.dll 保持原样，汉化由启动器独立保存。";
            return new {
                message = Status(id, track, root) + "\n" + detail + "\n上游仓库：https://github.com/" + def.Repo,
                enabled = enabled, installed = installed, canToggle = installed
            };
        }
    }
}
