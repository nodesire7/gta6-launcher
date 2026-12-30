// Keep standalone launchers out of the shared Larp install, save, input,
// trainer and renderer pipelines. Only catalog constants can select an asset.
using System;
using System.IO;
using System.Linq;
using System.Diagnostics;
using System.Collections.Generic;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;

namespace LarpZhLauncher
{
    internal sealed class NativeAsset
    {
        public readonly string FileName, Sha;
        public readonly long Size;
        public readonly string[] Sources;
        public NativeAsset(string file, long size, string sha, params string[] urls)
        { FileName = file; Size = size; Sha = sha; Sources = urls; }

        public bool Archive { get { return FileName.EndsWith(".zip", StringComparison.OrdinalIgnoreCase); } }
    }

    internal sealed class NativeRelease
    {
        public string Id, Name, Folder, Tag, Source, Description, Mods, Data, Exe, ExeSha;
        public NativeAsset[] Files;
        public Dictionary<string,string> RequiredFiles = new Dictionary<string,string>();

        bool Valid(string root, bool full)
        {
            root = Path.GetFullPath(root).TrimEnd('\\', '/');
            if (!NativePackage.IsPlainDirectory(root)) return false;
            Func<string,string,bool> check = delegate(string name, string sha) {
                string path = Path.Combine(root, name);
                for (var dir = Path.GetDirectoryName(path); !string.Equals(dir, root, StringComparison.OrdinalIgnoreCase); dir = Path.GetDirectoryName(dir))
                    if (!NativePackage.IsPlainDirectory(dir)) return false;
                return full ? NativePackage.Match(path, sha) : NativePackage.Regular(path);
            };
            return check(Exe, ExeSha) && Files.All(f => f.Archive || f.FileName == Exe || check(f.FileName, f.Sha))
                && RequiredFiles.All(p => check(p.Key,p.Value));
        }

        public object Status(string baseDir)
        {
            string root = Path.Combine(baseDir, Folder);
            bool installed = Valid(root, false);
            bool occupied = Directory.Exists(root) || File.Exists(root);
            string version = "";
            string receipt = Path.Combine(root, ".gbt-native-version");
            if (installed && NativePackage.Regular(receipt) && new FileInfo(receipt).Length < 80) {
                var text = File.ReadAllText(receipt).Trim();
                if (Regex.IsMatch(text, @"\Av?\d+(?:\.\d+){1,4}\z")) version = text;
            }
            return new { id = Id, name = Name, source = Source, root, installed, version, latest = Tag,
                description = occupied && !installed ? "目录已存在，未覆盖原有文件。请打开目录核对。" : Description,
                mods = Mods, data = Data, space = "下载约 " + (long)Math.Ceiling(Files.Sum(f=>f.Size) / 1048576.0) + " MiB",
                canInstall = !occupied, canOpen = installed, canFolder = NativePackage.IsPlainDirectory(root) };
        }

        static void Fetch(NativeAsset asset, string path, Action<long,long> progress)
        {
            for (int i = 0; i < asset.Sources.Length; ++i) {
                try {
                    NativePackage.Fetch(asset.Sources[i], path, asset.Size, asset.Sha, progress);
                    return;
                }
                catch (IOException) { if (i + 1 == asset.Sources.Length) throw; }
            }
            throw new IOException("该版本没有已核实的下载源。");
        }

        string Install(string root, Action<long,long> progress)
        {
            if (Directory.Exists(root) || File.Exists(root))
                throw new IOException("安装位置已被占用。已保留原文件，请打开目录核对。");
            long size = Files.Sum(f => f.Size), done = 0;
            var drive = new DriveInfo(Path.GetPathRoot(root));
            if (drive.IsReady && drive.AvailableFreeSpace < (size * 2 + (128L << 20)))
                throw new IOException("安装盘空间不足，请先释放空间。");
            string stage = root + ".install-" + Guid.NewGuid().ToString("N");
            string payload = Path.Combine(stage, "files");
            Directory.CreateDirectory(payload);
            try {
                foreach (NativeAsset file in Files) {
                    string path = Path.Combine(file.Archive ? stage : payload, file.FileName);
                    Fetch(file, path, delegate(long n, long ignored) {
                        if (progress != null) progress(done + n, size);
                    });
                    if (file.Archive) NativePackage.Extract(path, payload);
                    done += file.Size;
                }
                if (!Valid(payload, true)) throw new InvalidDataException("线路组件与发行版不匹配。");
                Updater.VerifyPe(Path.Combine(payload, Exe));
                File.WriteAllText(Path.Combine(payload, ".gbt-native-version"), Tag);
                Directory.Move(payload, root);
                return Name + " " + Tag + " 已安装，原线路保持不变。";
            }
            finally {
                if (NativePackage.IsPlainDirectory(stage)) Directory.Delete(stage, true);
            }
        }

        public string Run(string baseDir, string game, string op, Action<long,long> progress)
        {
            string root = Path.Combine(baseDir, Folder);
            switch (op) {
                case "native-install": return Install(root, progress);
                case "native-open":
                    if (!Valid(root, true)) throw new IOException("版本或文件已变化。已保留现有安装，请打开目录核对上游更新。");
                    return NativeCatalog.Open(this, root, game);
                case "native-folder":
                    if (!NativePackage.IsPlainDirectory(root)) throw new IOException("找不到该线路的独立安装目录。");
                    Process.Start(new ProcessStartInfo(root) { UseShellExecute = true });
                    return "";
                case "native-source":
                    Process.Start(new ProcessStartInfo(Source) { UseShellExecute = true });
                    return "";
                case "native-verify":
                    if (!Valid(root, true)) throw new IOException("程序与当前收录版本不同，可能已由上游更新。已保留现有文件。");
                    return Name + " " + Tag + " 文件校验通过。";
                default: throw new ArgumentException("未知的独立线路操作。");
            }
        }
    }

    // Discover only binary releases. An unreviewed tag is a notice, never a
    // download URL, a replacement for the pinned build or a shell command.
    internal static class NativeUpdates
    {
        internal sealed class Attachment { public string name {get;set;} }
        internal sealed class Release {
            public string tag_name {get;set;}
            public bool draft {get;set;}
            public bool prerelease {get;set;}
            public Attachment[] assets {get;set;}
        }

        internal static string Latest(string id, string variant, string json)
        {
            var items = new JavaScriptSerializer().Deserialize<Release[]>(json);
            string result = "";
            Version best = null;
            foreach (var item in items) {
                if (item == null || item.draft || item.prerelease || item.assets == null) continue;
                string tag = item.tag_name ?? "";
                bool zh = id == "enginehook" && variant == "zh";
                var m = Regex.Match(tag, @"\Av?([0-9]+(?:\.[0-9]+){1,3})" + (zh ? "-zh" : "") + @"\z");
                Version version;
                if (!m.Success || !Version.TryParse(m.Groups[1].Value, out version) ||
                    (best != null && best.CompareTo(version) >= 0)) continue;
                string file = id == "darner" ? "darner.exe" :
                    id == "tequila" ? "tequila-win64.zip" :
                    id == "suspect-native" ? "Suspect-Native-" + m.Groups[1].Value + ".exe" :
                    zh ? "enginehook-win64-zh.zip" : "enginehook-" + m.Groups[1].Value + "-" + variant + ".zip";
                if (!item.assets.Any(a => a != null && a.name == file)) continue;
                if (id == "suspect-native" && !item.assets.Any(a => a != null && a.name == "Suspect-Launcher.exe")) continue;
                best = version;
                result = tag;
            }
            return result;
        }

        public static string Check(string id, string variant)
        {
            const string Hub = "https://git.gtahub.st/api/v1/repos/";
            const string GitHub = "https://api.github.com/repos/";
            string[] projects;
            string known;
            if (id == "enginehook") {
                if (!new[] { "nvidia", "amd", "standard", "zh" }.Contains(variant))
                    throw new ArgumentException("请选择有效的 EngineHook 变体。");
                known = variant == "zh" ? "v3.3.1-zh" : "3.3";
                projects = new[] { Hub + (variant == "zh" ? "Canglangzi/EngineHook_V2" : "SavageCore/EngineHook") };
            } else {
                var item = NativeCatalog.All.SingleOrDefault(i => i.Id == id);
                if (item == null || !string.IsNullOrEmpty(variant)) throw new ArgumentException("无效线路。");
                known = item.Tag;
                projects = id == "darner" ? new[] { Hub + "TrustNo1/Darner" } :
                    id == "tequila" ? new[] { GitHub + "recompdev/tequila", Hub + "github/recompdev--tequila" } :
                    new[] { GitHub + "DKSus17/Suspect", Hub + "github/DKSus17--Suspect" };
            }
            foreach (var project in projects) {
                try {
                    string source = project + (project.StartsWith(Hub) ? "/releases?limit=10" : "/releases?per_page=10");
                    string tag = Latest(id, variant, Updater.GetText(source, 18000));
                    if (tag.Length == 0) continue;
                    return tag == known ? "上游可用发行包为 " + tag + "，与本启动器收录版本一致。"
                        : "上游发行包为 " + tag + "，当前收录 " + known + "。请查看发行页，未改动本地文件。";
                } catch (System.Net.WebException) { }
                  catch (IOException) { }
                  catch (ArgumentException) { }
                  catch (InvalidOperationException) { }
            }
            throw new IOException("未能核实此线路的正式发行包，请检查代理或查看发行页。");
        }
    }

    internal static class NativeRoutes
    {
        public static object[] List(string baseDir, string game, GpuVendor vendor)
        {
            var result = new List<object>();
            try { result.Add(EngineHookRuntime.Status(baseDir, game, vendor)); }
            catch (Exception) { result.Add(Unavailable("enginehook", "EngineHook")); }
            foreach (NativeRelease item in NativeCatalog.All) {
                try { result.Add(item.Status(baseDir)); }
                catch (Exception) { result.Add(Unavailable(item.Id, item.Name)); }
            }
            return result.ToArray();
        }

        static object Unavailable(string id, string name)
        {
            return new { id, name, installed = false, description = "无法读取安装目录，请检查访问权限后重新扫描。" };
        }

        public static string Run(string baseDir, string game, string id, string op, string variant, Action<long,long> progress)
        {
            if (op == "native-check") return NativeUpdates.Check(id, variant);
            if (id == "enginehook") return EngineHookRuntime.Run(baseDir, game, op, variant, progress);
            var item = NativeCatalog.All.SingleOrDefault(r => r.Id == id);
            if (item == null || !string.IsNullOrEmpty(variant))
                throw new ArgumentException("未知的独立线路或版本。");
            return item.Run(baseDir, game, op, progress);
        }
    }
}
