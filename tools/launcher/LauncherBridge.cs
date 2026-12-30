using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Text;
using System.Web.Script.Serialization;
using System.Windows.Forms;

namespace LarpZhLauncher
{
    // The official Tauri window owns navigation and the game process. This helper reuses
    // the existing track installer, settings, mod management and release integrity checks.
    internal sealed partial class LauncherForm
    {
        void EnsureWorldSmith()
        {
            try { WorldSmithZh.Ensure(); } catch { }
            foreach (TrackInfo track in Tracks.All)
            {
                if (track.Id == "trainer") continue;
                try
                {
                    string root = TrackRoot(track);
                    if (root == null) continue;
                    string mods = Path.Combine(root, "mods");
                    try { MenyooZh.Ensure(mods); } catch { }
                    try { MenyooZh.EnsureLocations(mods); } catch { }
                    try { MenyooZh.EnsureDataTranslations(mods); } catch { }
                    string dll = Menyoo.WorldSmithPath(mods);
                    if (File.Exists(dll)) WorldSmithZh.PatchFile(dll);
                }
                catch { }
            }
        }

        internal object BridgeCall(string action, string arg, string game, string model)
        {
            if (action != "state" && Paths.HasGame(game)) _gameDir = game;
            // Keep the launcher-owned places list in the shared WorldSmith data folder. The
            // trainer replaces only its DLL on update, so this survives every update.
            if (action == "prepare") EnsureWorldSmith();
            if (action == "zh-prefetch")
            {
                if (arg != "vodka" && arg != VodkaContinuedRuntime.Id) throw new IOException("无效的中文包线路");
                if (CurrentTrack.Id != arg) throw new IOException("当前线路已变更");
                return NativeTool(new JavaScriptSerializer().Serialize(new { op = arg + "-zh-repair", track = arg }));
            }
            if (action == "vodka-zh-status") return VodkaZh.Status(TrackRoot(Tracks.ById("vodka")));
            if (action == "vodka-continued-zh-status") return VodkaContinuedZh.Status(TrackRoot(Tracks.ById(VodkaContinuedRuntime.Id)));
            if (action == "state")
            {
                var primary = Tracks.Recommended(_gpu);
                var secondary = Tracks.SecondaryRecommendation(_gpu);
                var tracks = Tracks.All.Where(t => t.Id != "trainer").Select(t => new {
                    id = t.Id, name = t.Project, repo = t.Repo, root = TrackRoot(t), version = TrackVersion(t),
                    installed = TrackInstalled(t), title = TitleOf(t), recommended = t == primary,
                    secondaryRecommended = t == secondary,
                    officialKeys = TrackRoot(t) != null && InputProfile.OfficialKeys(TrackRoot(t))
                }).ToList();
                return new { tracks, nativeRoutes = NativeRoutes.List(InstallBase(), _gameDir, _gpu.Vendor), gpuVendor = _gpu.Vendor.ToString(), delusion = DelusionRuntime.Status(InstallBase()), installDir = Paths.ExeDir, game = _gameDir, track = CurrentTrack.Id,
                    save = Paths.ReadConfig(SaveDirectory.Key), saveAvailable = Directory.Exists(Paths.ReadConfig(SaveDirectory.Key)), console = Paths.ConsoleName(_seriesS) };
            }
            if (action == "coop-require")
            {
                var track = Tracks.All.Single(t => t.Id == arg && t.Id != "trainer");
                if (!TrackInstalled(track)) throw new IOException("请先安装所选线路。");
                return Menyoo.RequireLatestOnline(TrackRoot(track));
            }
            if (action == "meritline-target")
            {
                var selected = Tracks.All.Single(t => t.Id == arg && t.Id != "trainer");
                if ((Paths.ReadConfig("track") ?? CurrentTrack.Id) != arg || !TrackInstalled(selected))
                    throw new IOException("线路已变化，请重新选择线路");
                var root = TrackRoot(selected);
                var exe = Paths.RuntimeExe(root);
                foreach (var process in Process.GetProcessesByName(Path.GetFileNameWithoutExtension(exe)))
                {
                    using (process)
                    {
                        try
                        {
                            if (!string.Equals(process.MainModule.FileName, exe, StringComparison.OrdinalIgnoreCase)) continue;
                            // PC Setup briefly runs the same executable with "nvprofile" on startup.
                            // Allow that check to finish without disturbing a running game.
                            if (!process.WaitForExit(2500))
                                throw new IOException("请先关闭所选线路正在运行的游戏，再更改成就模组。");
                        }
                        catch (InvalidOperationException) { continue; } // already exited
                        catch (System.ComponentModel.Win32Exception) { continue; }
                    }
                }
                return root;
            }
            if (action == "trainer-status")
            {
                EnsureWorldSmith();
                var track = Tracks.All.Single(t => t.Id == arg && t.Id != "trainer");
                string root = TrackRoot(track);
                var status = new Dictionary<string,string> { { "menyoo", "线路未安装" }, { "coop", "线路未安装" }, { "trainer", "线路未安装" },
                    { "trainer-hotfix", File.Exists(Path.Combine(HotfixDir(),"gbt-data-hotfix.manifest")) ? "已应用" : "未应用" } };
                if (Paths.IsLarpRoot(root)) {
                    string mods = Path.Combine(root, "mods");
                    string loader = Path.Combine(mods, Menyoo.Dll);
                    string tag = Menyoo.InstalledTag(mods);
                    bool external = GarageAddon.ExternalLoader(root) != null;
                    status["coop"] = external ? "外部安装" : File.Exists(loader) ? Menyoo.ModeLabel(Menyoo.InstalledMode(mods)) :
                        File.Exists(loader + ".disabled") ? "已停用" : "未安装";
                    status["menyoo"] = external ? "外部安装" :
                        File.Exists(loader) ? ("已启用 " + tag).TrimEnd() :
                        File.Exists(loader + ".disabled") ? ("已停用 " + tag).TrimEnd() : "未安装";
                    status["trainer"] = File.Exists(Path.Combine(mods,"worldsmith.dll")) ? ("已安装 " + ReadTrainerTag(root)).TrimEnd() :
                        Menyoo.WorldSmithParked(mods) ? "已暂停" : "未安装";
                    foreach (var extra in ExtraTrainers.Statuses(track.Id, root)) status[extra.Key] = extra.Value;
                }
                return status;
            }
            if (action == "sources") return SaveSources(_larpRoot).Select(source => new { path = source.Path, label = source.Label }).ToList();
            if (action == "workspace") return NativeTool(arg);
            if (action == "check-save") {
                string path = SaveDirectory.Normalize(arg);
                return new { path, exists = Directory.Exists(path) };
            }
            if (action == "set-save")
            {
                string data = SaveDirectory.Normalize(arg);
                SaveDirectory.Remember(data, Paths.ConfigFile);
                return data;
            }
            if (action == "set-core")
            {
                var folder = Path.GetDirectoryName(Path.GetFullPath(arg));
                if (!VodkaRuntime.Installed(folder) || !string.Equals(Path.GetFileName(arg), "vodka.exe", StringComparison.OrdinalIgnoreCase))
                    throw new IOException("请选择 VODKA 运行时 vodka.exe");
                if (!Paths.WriteConfig("vodka_root", folder)) throw new IOException("无法保存 VODKA 路径");
                return arg;
            }
            if (action == "sync-components")
            {
                if (!Tracks.All.Any(t => t.Id == arg && t.Id != "trainer" && t.Id != "vodka" && t.Id != VodkaRdnaRuntime.Id && t.Id != VodkaContinuedRuntime.Id)) throw new ArgumentException("未知线路");
                var root = TrackRoot(Tracks.ById(arg));
                if (Paths.IsLarpRoot(root)) foreach (bool ditto in new[] { false, true }) try { FrameComponents.Sync(root,ditto); } catch { }
                return null;
            }
            if (action == "set-game")
            {
                if (!Paths.HasGame(arg)) throw new IOException("目录中没有游戏主程序");
                Paths.WriteConfig("manual_game",arg);
                return arg;
            }
            if (action == "shader-target")
            {
                var track = Tracks.All.Single(t => t.Id == arg && t.Id != "trainer");
                string root = TrackRoot(track);
                if (!TrackInstalled(track)) throw new IOException("请先安装 " + track.Project + " 线路。");
                if (!Paths.HasGame(_gameDir)) throw new IOException("请先设置游戏目录。");
                return new { root, exe = Paths.RuntimeExe(root), game = _gameDir, data = Paths.ReadConfig(SaveDirectory.Key) ?? "",
                    args = new string[0], env = new Dictionary<string,string>() };
            }
            if (action == "prepare" || action == "install" || action == "select")
            {
                var track = Tracks.All.Single(t => t.Id == arg && t.Id != "trainer");
                if (action == "select") { if (!Paths.WriteConfig("track",arg)) throw new IOException("无法记住线路"); return arg; }
                if (!(action == "install" && arg == "vodka") && !Paths.HasGame(_gameDir)) throw new IOException("请在游戏路径设置中选择游戏目录");
                string root = TrackRoot(track);
                if (root == null) throw new IOException("找不到本线路的安装位置");
                bool install = action == "install" || !TrackInstalled(track);
                if (install)
                {
                    string result = UpdateOne(track, NativeDownloadProgress);
                    RememberTag(track.Repo,CurrentUpstreamTag);
                    UnifiedInput.ApplyIfEnabled(_gameDir, TrackRoot);
                    if (action == "install") return result;
                }
                // Generate every installed track's native key file before building env/plan.
                if (!string.IsNullOrEmpty(_gameDir)) UnifiedInput.ApplyIfEnabled(_gameDir, TrackRoot);
                if (track.Id == "victory")
                {
                    string engineExe = Path.Combine(root, "victory-amd.exe");
                    string playScript = Path.Combine(root, "scripts", "PLAY_AMD.ps1");
                    if (!File.Exists(engineExe) || !File.Exists(playScript)) throw new IOException("VIctory Bogdy 引擎未安装完整，请重新安装该线路");
                    if (!Paths.HasGame(_gameDir)) throw new IOException("请先选择游戏目录");
                    string pwsh = VictoryRuntime.EnsurePwsh(NativeDownloadProgress);
                    Paths.WriteConfig("track", arg);
                    Paths.SaveLarpRoot(root);
                    var vargs = new List<string> {
                        "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", playScript,
                        "-Executable", engineExe, "-GameDirectory", _gameDir, "-Console", model, "-NoConsole"
                    };
                    Directory.CreateDirectory(Path.Combine(root, "logs"));
                    // The engine keeps its hotkey actions in bindings.ini; BOGDY_MNK_BINDINGS points it at
                    // the same shared bindings.ini the launcher's keybind editor (and every larp track) uses.
                    var venv = new Dictionary<string, string>();
                    string victoryKeys = InputProfile.GameKeyFile(root, _gameDir);
                    if (File.Exists(victoryKeys)) venv["BOGDY_MNK_BINDINGS"] = victoryKeys;
                    ExtraTrainers.ApplyX3GpsChineseEnvironment(track.Id, root, venv);
                    return new { root, exe = pwsh, args = vargs, env = venv, game = _gameDir, data = _gameDir };
                }
                if (!Paths.IsLarpRoot(root)) throw new IOException("未检测到安装好的运行时");
                if (!Directory.Exists(Paths.ReadConfig(SaveDirectory.Key))) throw new IOException("共用存档目录不可用，请重新选择。");
                bool seriesS = model == "series-s";
                if (!SetConsoleMode(seriesS)) throw new IOException("无法保存主机模拟设置");
                Paths.WriteConfig("track",arg);
                Paths.SaveLarpRoot(root);
                if (track.Id == VodkaRdnaRuntime.Id)
                {
                    if (!VodkaRdnaRuntime.Installed(root)) throw new IOException("VODKA RDNA 运行时未安装完整，请重新安装该线路");
                    string rdnaData = SaveDirectory.Resolve(root, Paths.ConfigFile);
                    string rdnaCache = Path.Combine(root, "cache");
                    Directory.CreateDirectory(Path.Combine(root, "logs"));
                    Directory.CreateDirectory(rdnaCache);
                    // Match the parameters and environment contract of the official
                    // VODKA RDNA play.ps1. The script itself fetches shaders/runtimes,
                    // sets LARP_FSR_PATH and runs vodka.exe run <game> --execute --console.
                    var rdnaEnv = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase) {
                        { "LARP_DATA_DIR", rdnaData }, { "LARP_CACHE_DIR", rdnaCache }
                    };
                    InputProfile.EnvironmentFor(root, rdnaEnv, _gameDir);
                    ExtraTrainers.ApplyX3GpsChineseEnvironment(track.Id, root, rdnaEnv);
                    string rdnaShell = Path.Combine(Environment.SystemDirectory, "WindowsPowerShell", "v1.0", "powershell.exe");
                    if (!File.Exists(rdnaShell)) throw new IOException("找不到 Windows PowerShell");
                    var rdnaArgs = new List<string> {
                        "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", Path.Combine(root, "play.ps1"),
                        "-Game", _gameDir, "-Console", seriesS ? "series-s" : "series-x"
                    };
                    return new { root, exe = rdnaShell, args = rdnaArgs, env = rdnaEnv, game = _gameDir, data = rdnaData };
                }
                GarageAddon.Sync(root);
                var plan = LaunchPlan.Build(root,_gameDir,seriesS);
                ExtraTrainers.ApplyX3GpsChineseEnvironment(track.Id, root, plan.Env);
                Directory.CreateDirectory(Path.Combine(root,"logs"));
                Directory.CreateDirectory(plan.Env["LARP_CACHE_DIR"]);
                var args = new List<string> { "run",plan.GameExe,"--execute","--console",model };
                if (plan.StreamBudget != "default") {args.Add("--stream-budget");args.Add(plan.StreamBudget);}
                args.Add("--");args.Add("-skipToIIS");
                string runtimeExe = Paths.RuntimeExe(root);
                if (track.Id == "morebetter")
                {
                    runtimeExe = MoreBetterZh.Ensure(root, plan.Env, NativeDownloadProgress);
                    string frontierExe;
                    List<string> frontierArgs;
                    if (MoreBetterZh.TryFrontierLaunch(root, _gameDir, seriesS, plan.Env,
                        plan.Env["LARP_DATA_DIR"], runtimeExe, out frontierExe, out frontierArgs))
                        return new { root, exe=frontierExe, args=frontierArgs, env=plan.Env, game=_gameDir, data=plan.Env["LARP_DATA_DIR"] };
                }
                if (track.Id == "vodka") runtimeExe = VodkaZh.Ensure(root, plan.Env, NativeDownloadProgress);
                else if (track.Id == VodkaContinuedRuntime.Id) runtimeExe = VodkaContinuedZh.Ensure(root, plan.Env, NativeDownloadProgress);
                return new { root, exe=runtimeExe, args, env=plan.Env, game=_gameDir, data=plan.Env["LARP_DATA_DIR"] };
            }
            throw new ArgumentException("未知操作");
        }
    }

    internal static class LauncherBridge
    {
        // Only the pinned upstream release is fetched. Never put a partial download in mods.
        static string FetchMeritline(string release)
        {
            string[] parts = release.Split('/');
            if (parts.Length != 2 || !System.Text.RegularExpressions.Regex.IsMatch(parts[0], @"^v[0-9]+\.[0-9]+\.[0-9]+\z")
                || !System.Text.RegularExpressions.Regex.IsMatch(parts[1], @"^[a-f0-9]{64}\z"))
                throw new IOException("成就模组版本无效");
            string dir = Path.Combine(Environment.GetEnvironmentVariable("LOCALAPPDATA"), "GBTGame", "Launcher");
            Directory.CreateDirectory(dir);
            string cache = Path.Combine(dir, "meritline-" + parts[1] + ".bin");
            if (File.Exists(cache) && new FileInfo(cache).Length <= 4 * 1024 * 1024
                && string.Equals(Updater.Hash(cache), parts[1], StringComparison.OrdinalIgnoreCase)) return cache;
            string tmp = Path.Combine(dir, Guid.NewGuid().ToString("N") + ".tmp");
            try
            {
                Updater.DownloadVerified("https://github.com/iamdopamine/Meritline/releases/download/" + parts[0] + "/Achievements.dll",
                    tmp, parts[1], 20000, delegate(long done, long total) {
                        if (done > 4 * 1024 * 1024 || total > 4 * 1024 * 1024) throw new IOException("成就模组文件过大");
                    });
                if (File.Exists(cache)) File.Replace(tmp, cache, null);
                else File.Move(tmp, cache);
                return cache;
            }
            finally { if (File.Exists(tmp)) File.Delete(tmp); }
        }

        public static void Run(string[] args)
        {
            Console.SetOut(new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false)) { AutoFlush = true });
            Console.SetError(new StreamWriter(Console.OpenStandardError(), new UTF8Encoding(false)) { AutoFlush = true });
            try
            {
                Paths.BridgeBase = Path.GetDirectoryName(Path.GetFullPath(args[1]));
                Paths.BridgeExe = Path.GetFullPath(args[1]);
                string action = args[2];
                string arg = args.Length>3 ? args[3] : "";
                object result;
                if (action.StartsWith("network-", StringComparison.Ordinal)) result = NetworkProxy.Bridge(action, arg);
                else if (action == "meritline-fetch") result = FetchMeritline(arg);
                else if (action == "vodka-latest")
                {
                    var release = VodkaRuntime.Latest(null, 20000);
                    result = new { tag = release.Tag, title = release.Title, notes = release.Notes };
                }
                else if (action == "self-check" || action == "self-info" || action == "self-prepare")
                {
                    var offer = LauncherSelfUpdate.Check();
                    if (action == "self-prepare" && offer == null) throw new IOException("当前已是最新版");
                    if (action == "self-info") {
                        result = new { tag = offer == null ? "" : offer.Tag,
                            notes = offer == null ? "" : Updater.ReleaseNotes("nodesire7/gta6-launcher", offer.Tag, "") };
                    } else if (action == "self-check") result = offer == null ? "" : offer.Tag;
                    else {
                        if (arg.Length > 0 && arg != offer.Tag) throw new IOException("发行版本已变更，请重新检查更新");
                        result = LauncherSelfUpdate.Prepare(offer);
                    }
                }
                else if (action == "self-swap")
                {
                    LauncherSelfUpdate.Apply(new[] { "",arg,args[4] }, args[1]);
                    result = "";
                }
                else if (action == "morebetter-zh")
                {
                    var zhEnv = new Dictionary<string, string>();
                    string zhExe = MoreBetterZh.Ensure(arg, zhEnv, null);
                    result = new { exe = zhExe, env = zhEnv };
                }
                else if (action == "vodka-zh")
                {
                    var zhEnv = new Dictionary<string, string>();
                    string zhExe = VodkaZh.Ensure(arg, zhEnv, null);
                    result = new { exe = zhExe, env = zhEnv };
                }
                else
                {
                    Application.EnableVisualStyles();
                    Application.SetCompatibleTextRenderingDefault(false);
                    using (var form = new LauncherForm(Page.Main))
                        result = form.BridgeCall(action,arg,args.Length>4 ? args[4] : "",args.Length>5 ? args[5] : "series-x");
                }
                Console.Write(new JavaScriptSerializer().Serialize(result));
            }
            catch (Exception ex) { Console.Error.Write(Environment.GetEnvironmentVariable("GBT_STACK") == "1" ? ex.ToString() : ex.Message); Environment.ExitCode=1; }
        }
    }
}
