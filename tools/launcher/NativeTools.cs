using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;

namespace LarpZhLauncher
{
    internal sealed partial class LauncherForm
    {
        sealed class ToolRequest {
            public string op {get;set;}
            public string track {get;set;}
            public string value {get;set;}
            public string key {get;set;}
            public string device {get;set;}
            public string bindings {get;set;}
            public Dictionary<string,string> changes {get;set;}
        }

        int _nativePercent = -1;
        void NativeDownloadProgress(long done, long total) {
            if (total <= 0) return;
            int pct = (int)(100 * done / total);
            if (pct != _nativePercent) { _nativePercent = pct; ReportNative("下载 " + pct + "%"); }
        }
        static void ReportNative(string line) {
            if (Environment.GetEnvironmentVariable("GBT_UI_PROGRESS") == "1")
                Console.Error.WriteLine("GBT " + new JavaScriptSerializer().Serialize(line));
        }
        object NativeTool(string json) {
            var q = new JavaScriptSerializer().Deserialize<ToolRequest>(json);
            if (q.op != null && q.op.StartsWith("native-", StringComparison.Ordinal))
                return NativeRoutes.Run(InstallBase(), _gameDir, q.track, q.op, q.value, NativeDownloadProgress);
            var track = Tracks.All.Single(t => t.Id == q.track && t.Id != "trainer");
            string root = TrackRoot(track);
            _trackId = track.Id;
            if (Paths.IsLarpRoot(root)) _larpRoot = root;
            switch (q.op) {
                case "proxy": return Paths.ReadConfig("github_proxy") ?? "";
                case "proxy-save":
                    string proxy = (q.value ?? "").Trim();
                    Uri uri;
                    if (proxy.Length>0 && (!Uri.TryCreate(proxy, UriKind.Absolute, out uri) || (uri.Scheme!="https" && uri.Scheme!="http") || !string.IsNullOrEmpty(uri.UserInfo) || !string.IsNullOrEmpty(uri.Fragment) || !string.IsNullOrEmpty(uri.Query))) throw new IOException("请输入完整的代理前缀网址");
                    if (proxy.Length>0) proxy=proxy.TrimEnd('/')+"/";
                    if (!Paths.WriteConfig("github_proxy",proxy)) throw new IOException("无法保存代理");
                    return proxy;
                case "docs": Shell(AppInfo.DocsUrl); return "";
                case "track-source":
                    Shell(Updater.WebBase(track.Repo) + "releases");
                    return "";
                case "delusion-install":
                case "delusion-open":
                    if (track.Id != "lowvram") throw new IOException("请选择低显存线路");
                    return q.op == "delusion-install"
                        ? DelusionRuntime.Install(InstallBase(), NativeDownloadProgress)
                        : DelusionRuntime.Open(InstallBase());
                case "reset-paths":
                    foreach (var key in new[] { "manual_game", "manual_root", "morebetter_root", "vodka_root", "larp_root", "game_dir" })
                        if (!Paths.WriteConfig(key, "")) throw new IOException("无法重置当前启动器的路径");
                    return "";
                case "relocate":
                    if (!Paths.IsLarpRoot(q.value)) throw new IOException("请选择包含 bin\\larp.exe 或 vodka.exe 的运行时目录。");
                    string identity = Paths.TrackIdentity(q.value);
                    if (identity != null && identity != track.Id) throw new IOException("该目录属于 " + Tracks.ById(identity).Project + "，请先切换线路。");
                    if (identity == null) File.WriteAllText(Path.Combine(q.value,".gbt-track"),track.Id);
                    if (!Paths.WriteConfig(track.Id == "vodka" ? "vodka_root" : track.Id == "morebetter" ? "morebetter_root" : "manual_root", q.value)) throw new IOException("保存路径失败");
                    return q.value;
                case "vodka-zh-repair":
                    if (track.Id != "vodka" || !VodkaRuntime.Installed(root)) throw new IOException("请先安装 VODKA 主线。");
                    VodkaZh.Require(root, NativeDownloadProgress);
                    return "已恢复游戏内中文，未翻译的新词条保留英文。";
                case "vodka-continued-zh-repair":
                    if (track.Id != VodkaContinuedRuntime.Id || !VodkaContinuedRuntime.Installed(root)) throw new IOException("请先安装 Vodka Continued 线路。");
                    VodkaContinuedZh.Require(root, NativeDownloadProgress);
                    return "已恢复 Vodka Continued Legacy 游戏内中文，未翻译的新词条保留英文。";
                case "install-vodka-original":
                case "install-vodka":
                    if (track.Id != "vodka" || string.IsNullOrEmpty(q.value)) throw new IOException("请选择 VODKA 发行版本");
                    var confirmed = VodkaRuntime.Latest(null, 20000, q.value);
                    return VodkaRuntime.Install(root, confirmed, NativeDownloadProgress, null, q.op == "install-vodka-original");
                case "vodka-history":
                    if (track.Id != "vodka" || !VodkaRuntime.Installed(root)) throw new IOException("请先安装 VODKA 线路。");
                    return VodkaRuntime.Previous(VodkaRuntime.Version(root)).Select(item =>
                        new { tag = item.Tag, title = item.Title, notes = item.Notes }).ToList();
                case "vodka-rollback-original":
                case "vodka-rollback":
                    if (track.Id != "vodka" || !VodkaRuntime.Installed(root)) throw new IOException("请先安装 VODKA 线路。");
                    var installed = VodkaRuntime.Version(root);
                    if (!VodkaRuntime.IsPrevious(installed, q.value)) throw new IOException("请选择比当前 VODKA 更早的正式版本。");
                    var older = VodkaRuntime.Previous(installed).SingleOrDefault(item => item.Tag == q.value);
                    if (older == null) throw new IOException("所选发行版已不可用，请重新加载旧版本列表。");
                    return VodkaRuntime.Install(root, older, NativeDownloadProgress, installed, q.op == "vodka-rollback-original");
                case "offer": {
                    bool manual = string.Equals(q.value, "manual", StringComparison.OrdinalIgnoreCase);
                    bool isInstalled = TrackInstalled(track);
                    if (!isInstalled && !manual) return "";
                    try {
                        string currentVersion = TrackVersion(track);
                        if (track.Id == "victory") {
                            var engine = VictoryRuntime.LatestEngine();
                            if (engine == null) {
                                if (manual) throw new IOException("无法获取 VIctory 最新版本");
                                return "";
                            }
                            if (isInstalled && !VictoryRuntime.IsNewer(engine.Tag, currentVersion)) return "";
                            if (!manual && SeenTag(track.Repo) == engine.Tag) return "";
                            return new { tag = engine.Tag, stamp = engine.Tag, title = engine.Name, notes = engine.Notes, installed = isInstalled, currentVersion };
                        }
                        // The old 1.x runtime stays usable. Delusion 2 requires its own setup.
                        if (track.Id == "lowvram") return "";
                        if (track.Id == VodkaContinuedRuntime.Id) {
                            var continued = VodkaContinuedRuntime.LatestStable(20000);
                            if (isInstalled && HasTag(track, continued.Tag)) return "";
                            if (!manual && SeenTag(track.Repo) == continued.Tag) return "";
                            return new { tag=continued.Tag, stamp=continued.Tag, title=continued.Title, notes=continued.Notes, installed=isInstalled, currentVersion };
                        }
                        var route = Updater.RouteFor(track.Repo);
                        if (route == null) throw new IOException("无法连接更新源");
                        var release = Updater.Newest(Updater.FetchReleases(track.Repo, route, 15000));
                        if (release == null) throw new IOException("没有找到可用的上游版本");
                        if (isInstalled && Updater.IsDowngrade(track, currentVersion, release.Tag)) return "";
                        string stamp = release.Tag;
                        if (track.Id == "morebetter") {
                            // The release tag's commit is the packaging repo commit while the
                            // engine build records its own engine_commit, so compare the
                            // version written by More Better itself instead.
                            if (isInstalled && HasTag(track, stamp)) return "";
                        } else if (track.Id != "vodka" && track.Id != VodkaRdnaRuntime.Id) {
                            string commit = Updater.ReleaseCommit(route,track.Repo,release.Tag,15000);
                            if (!string.IsNullOrEmpty(commit)) {
                                stamp = commit.Substring(0, Math.Min(7,commit.Length));
                                if (isInstalled && InstalledHasCommit(track,stamp)) return "";
                            } else if (isInstalled && HasTag(track,stamp)) return "";
                        } else if (isInstalled && HasTag(track,stamp)) return "";
                        if (!manual && SeenTag(track.Repo) == stamp) return "";
                        bool zhSupported = track.Id != "morebetter" || MoreBetterZh.SupportsVersion(release.Tag);
                        return new { tag=release.Tag, stamp, title=release.Title, notes=release.Notes, installed = isInstalled, currentVersion, zhSupported };
                    } catch {
                        if (manual) throw;
                        return "";
                    }
                }
                case "skip": RememberTag(track.Repo,q.value); return "";
                case "unified-input": {
                    if (string.IsNullOrEmpty(_gameDir)) throw new IOException("请先设置游戏目录");
                    return new { rows = UnifiedInput.Rows(_gameDir, TrackRoot), file = UnifiedInput.ProfilePath(_gameDir) };
                }
                case "unified-input-save":
                    if (string.IsNullOrEmpty(_gameDir)) throw new IOException("请先设置游戏目录");
                    return UnifiedInput.Save(_gameDir, q.changes, TrackRoot);
                case "unified-input-reset":
                    if (string.IsNullOrEmpty(_gameDir)) throw new IOException("请先设置游戏目录");
                    return UnifiedInput.Reset(_gameDir, TrackRoot);
                case "unified-input-toggle":
                    if (string.IsNullOrEmpty(_gameDir)) throw new IOException("请先设置游戏目录");
                    return UnifiedInput.SetEnabled(_gameDir, q.value == "1", TrackRoot);
                case "unified-input-status": case "unified-input-apply":
                    if (string.IsNullOrEmpty(_gameDir)) throw new IOException("请先设置游戏目录");
                    return UnifiedInput.ApplyIfEnabled(_gameDir, TrackRoot);
                case "unified-input-inspect":
                    if (string.IsNullOrEmpty(_gameDir)) throw new IOException("请先设置游戏目录");
                    return UnifiedInput.Inspect(_gameDir, TrackRoot);
                case "trainer-info": return ReadTrainerTag(_larpRoot);
                case "trainer-install": return UpdateOne(Tracks.ById("trainer"), NativeDownloadProgress);
                case "hotfix": case "hotfix-install": case "hotfix-remove":
                    TrainerHotfixCommand();
                    if (q.op=="hotfix-install" && _dialog.Mode=="hotfix") { var handle=Handle; ApplyTrainerHotfix(); }
                    if (q.op=="hotfix-remove" && _dialog.Mode=="hotfix-undo") { RemoveTrainerHotfix(); ShowResult("WorldSmith 数据修复","已撤销修复。"); }
                    return NativeResult();
            }
            if (!Paths.IsLarpRoot(root)) throw new IOException("请先安装所选线路。");
            switch (q.op) {
                case "extra-trainer-info":
                    return ExtraTrainers.Info(q.value, track.Id, root);
                case "extra-trainer-install":
                    return ExtraTrainers.Install(q.value, track.Id, root, NativeDownloadProgress);
                case "extra-trainer-toggle":
                    if (q.key != "on" && q.key != "off") throw new IOException("无效的修改器开关");
                    return ExtraTrainers.SetEnabled(q.value, track.Id, root, q.key == "on");
                case "extra-trainer-autostart":
                    return ExtraTrainers.AutoStart(q.value, track.Id, root);
                case "coop": case "coop-apply": {
                    string mods = Path.Combine(root, "mods");
                    bool external = GarageAddon.ExternalLoader(root) != null;
                    if (q.op == "coop-apply") {
                        if (!Menyoo.ValidMode(q.value)) throw new IOException("请选择联机或修改器模式");
                        if (Dx12Unavailable) throw new IOException(Dx12Message());
                        ReportNative("正在检查 Menyoo 正式版并校验所选模式…");
                        Menyoo.InstallLatest(root, q.value, NativeDownloadProgress);
                    }
                    string dll = Path.Combine(mods, Menyoo.Dll);
                    bool enabled = File.Exists(dll);
                    return new { external, enabled, mode = enabled || File.Exists(dll + ".disabled") ? Menyoo.InstalledMode(mods) : null,
                        tag = Menyoo.InstalledTag(mods) };
                }
                case "menyoo": case "menyoo-change": {
                    MenyooOptions(track.Id);
                    if (q.op=="menyoo-change") {
                        if (q.value=="garage-sync") return new { message = GarageAddon.Sync(root) > 0 ? "车库插件已同步。" : "未找到已安装的 Menyoo。" };
                        if (!_rows.Any(r => r.Action=="dlg:menyoo-"+q.value) || q.value=="back") throw new IOException("此操作在当前安装状态下不可用");
                        var handle = Handle;
                        ChangeMenyoo(q.value,track.Id);
                    }
                    return NativeResult();
                }
                case "heap": case "defender": {
                    if (q.op=="heap" && q.value!="2048" && q.value!="1024" || q.op=="defender" && q.value!="add" && q.value!="remove") throw new ArgumentException();
                    int mb = q.op=="heap" ? int.Parse(q.value) : 0;
                    if (!Elevation.IsAdmin()) RequestElevation(q.op=="heap" ? "nvheap" : "defender", mb, q.value=="add");
                    else if (q.op=="heap") ExecuteHeap(mb);
                    else ExecuteDefender(q.value=="add");
                    return NativeResult();
                }
                case "input": case "input-save": return NativeKeys(root, q);
                case "pad-list": case "pad-info": case "pad-capture": case "pad-save": return NativePad(root,q);
                default: throw new ArgumentException("未知工具");
            }
        }

        object NativeResult() {
            string last = "";
            while (_updateBusy) {
                Application.DoEvents();
                string line = _dialog == null ? "" : string.Join(" ",_dialog.Body);
                if (line != last) { ReportNative(line); last=line; }
                Thread.Sleep(30);
            }
            return new { mode=_dialog.Mode, message=string.Join("\n",_dialog.Body), actions=_rows.Where(r => r.Action.StartsWith("dlg:menyoo-") && r.Action!="dlg:menyoo-back").Select(r=>r.Action.Substring(11)).ToArray() };
        }

        object NativeKeys(string root, ToolRequest q) {
            var file = InputProfile.GameKeyFile(root, _gameDir);
            if (q.track=="vodka" && !string.IsNullOrEmpty(q.bindings)) {
                var requested = Path.GetFullPath(q.bindings);
                if (!requested.EndsWith(".ini",StringComparison.OrdinalIgnoreCase)) throw new IOException("请选择 INI 按键配置文件");
                file=requested;
            }
            var vals = InputProfile.Ini(file);
            var options = InputProfile.Ini(Path.Combine(root,"options.ini"));
            bool official = InputProfile.OfficialKeys(root);
            var keys = BindingEditor.KeyRows(official).ToList();
            if (!official && Paths.TrackIdentity(root)=="lowvram") keys.AddRange("Sprint|冲刺|Shift;LookUp|视角向上|none;LookDown|视角向下|none;LookLeft|视角向左|none;LookRight|视角向右|none".Split(';'));
            foreach (var key in vals.Keys.Where(k=>k.StartsWith("flight_",StringComparison.OrdinalIgnoreCase) && k!="flight_mouse"))
                keys.Add(key+"|"+BindingEditor.FlightName(key)+"|none");
            var rows = keys.Select(entry=>entry.Split('|')).Select(parts=>new { id=parts[0],label=parts[1],value=vals.ContainsKey(parts[0]) ? vals[parts[0]] : parts[2] }).ToList();
            if (q.op=="input-save") {
                var edits=q.changes ?? new Dictionary<string,string>();
                var opts=new Dictionary<string,string>();
                foreach(var pair in edits) if (!rows.Any(r=>r.id==pair.Key) || !Regex.IsMatch(pair.Value,@"^[A-Za-z0-9 ,]+$") || pair.Value.Length>200) throw new IOException("按键格式无效");
                if (edits.Count>0) {
                    if(official) { edits["profile"]="custom"; edits["enabled"]="1"; }
                    else if(Paths.TrackIdentity(root)=="amd") opts["darner_mouse"]="on";
                    InputProfile.Patch(file,edits);
                }
                if (!InputProfile.Prompts.Contains(q.value)) throw new IOException("按键提示无效");
                opts["prompts"]=q.value;
                InputProfile.Patch(Path.Combine(root,"options.ini"),opts);
                return "";
            }
            return new { rows, file, prompt=options.ContainsKey("prompts")?options["prompts"]:"auto" };
        }

        object NativePad(string root, ToolRequest q) {
            using(var dev=new PadDevice()) {
                var devices=dev.Devices();
                var available=new List<object>();
                var counts=new Dictionary<string,int>();
                bool found=false;
                foreach(var entry in devices) {
                    dev.Open(entry.Key);
                    int occurrence; counts.TryGetValue(dev.Guid,out occurrence); counts[dev.Guid]=occurrence+1;
                    string id=dev.Guid+"-"+occurrence;
                    available.Add(new { id,name=dev.Name });
                    if(q.op!="pad-list" && id==q.device) { found=true; break; }
                }
                if(q.op=="pad-list") return available;
                if(!found) throw new IOException("手柄已断开，请刷新列表。");
                string path=InputProfile.PadFile(root);
                var lines=File.Exists(path)?File.ReadAllLines(path).ToList():new List<string>();
                string saved=lines.LastOrDefault(line=>line.StartsWith(dev.Guid+",",StringComparison.OrdinalIgnoreCase)) ?? dev.DefaultMap;
                var map=new Dictionary<string,string>();
                foreach(var item in saved.Split(',').Skip(2)) { int at=item.IndexOf(':'); if(at>0) map[item.Substring(0,at)]=item.Substring(at+1); }
                if(q.op=="pad-capture") {
                    if (!InputProfile.Pad.Contains(q.key) && !map.ContainsKey(q.key)) throw new IOException("无效的手柄操作");
                    bool armed=false;
                    var timer=System.Diagnostics.Stopwatch.StartNew();
                    while(timer.Elapsed.TotalSeconds<8 && dev.Connected) {
                        var pressed=dev.Pressed();
                        if(pressed.Count==0) armed=true;
                        if(armed && pressed.Count==1) {
                            bool stick = new[]{"leftx","lefty","rightx","righty"}.Contains(q.key);
                            if(!stick || Regex.IsMatch(pressed[0],@"^[+-]a")) return dev.AxisBinding(pressed[0],stick,q.key.EndsWith("trigger"));
                        }
                        Thread.Sleep(25);
                    }
                    throw new IOException("未收到手柄输入，请重新录入。");
                }
                if(q.op=="pad-save") {
                    if(q.value!=dev.Guid) throw new IOException("手柄已更换，请重新选择");
                    foreach(var edit in q.changes) {
                        if((!InputProfile.Pad.Contains(edit.Key) && !map.ContainsKey(edit.Key)) || !Regex.IsMatch(edit.Value,@"^([+-]?a\d+~?|b\d+|h\d+\.\d+)$")) throw new IOException("手柄映射无效");
                        map[edit.Key]=edit.Value;
                    }
                    if(!map.ContainsKey("a")) throw new IOException("请先设置 A 键");
                    map["platform"]="Windows";
                    lines.RemoveAll(x=>x.StartsWith(dev.Guid+",",StringComparison.OrdinalIgnoreCase));
                    lines.Add(dev.Guid+","+dev.Name+","+string.Join(",",map.Select(p=>p.Key+":"+p.Value))+",");
                    InputProfile.Write(path,string.Join("\r\n",lines)+"\r\n");
                    return "";
                }
                var controls=InputProfile.Pad.Concat(map.Keys.Where(k=>!InputProfile.Pad.Contains(k) && Regex.IsMatch(map[k],@"^([+-]?a\d+~?|b\d+|h\d+\.\d+)$"))).ToList();
                return new { model=dev.ArtModel, guid=dev.Guid, rows=controls.Select((key,i)=>new {id=key,label=i<InputProfile.Pad.Length?InputProfile.Caps[i]+" · "+InputProfile.Labels[i]:key,value=map.ContainsKey(key)?map[key]:""}).ToList() };
            }
        }
    }
}
