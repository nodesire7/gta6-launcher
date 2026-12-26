using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;
using System.Text;

namespace LarpZhLauncher
{
    // Both VODKA tracks share these rules. Never hold an engine handle during a
    // network request: an update may finish while an older repair is downloading.
    internal sealed class ZhRepairException : IOException
    {
        internal ZhRepairException(string message) : base(message) { }
    }

    internal static class ZhRepair
    {
        internal static FileStream Acquire(string versionDirectory, string officialSha)
        {
            Directory.CreateDirectory(versionDirectory);
            try
            {
                return new FileStream(Path.Combine(versionDirectory, officialSha + ".repair-lock"),
                    FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.None, 1, FileOptions.DeleteOnClose);
            }
            catch (IOException ex)
            {
                if ((ex.HResult & 0xffff) != 32 && (ex.HResult & 0xffff) != 33) throw;
                throw new ZhRepairException("此版本的中文包正在其他任务中修复，请稍后重试。");
            }
        }

        // Pin the exact official file only while committing the cache or installing
        // the companion. FileShare.Read excludes writers and renames on Windows.
        internal static FileStream PinOfficial(string root, string version, string sha, Func<string, string> versionOf)
        {
            string path = Paths.RuntimeExe(root);
            var handle = File.Open(path, FileMode.Open, FileAccess.Read, FileShare.Read);
            try
            {
                if (versionOf(root) != "v" + version || !string.Equals(Updater.Hash(path), sha, StringComparison.OrdinalIgnoreCase))
                    throw new ZhRepairException("修复期间官方版本已改变，已取消本次修复。请重新选择线路后重试。");
                return handle;
            }
            catch { handle.Dispose(); throw; }
        }
    }

    // Launcher-owned Simplified Chinese overlay for VODKA's in-game UI.
    // Official VODKA files are never rewritten: a separate vodka-zh.exe lives
    // beside vodka.exe and reads the translation table from the launcher cache.
    // An unsupported official version keeps using the untouched official exe.
    internal static class VodkaZh
    {
        sealed class Pack
        {
            public string Version, OfficialSha, RuntimeSha, Resource, DownloadUrl, Commit;
            public long OfficialSize, RuntimeSize;
            public string RuntimeName { get { return "vodka-zh-" + Version + ".exe"; } }
        }

        // Keep both sides of each pairing pinned. A downgrade must never
        // reuse the localized executable left beside a different release.
        static readonly Pack[] Packs = {
            new Pack {
                Version = "0.9.1",
                OfficialSha = "b9df5fb8354f0c940c2549e86c330996f026f0b571927f3e58c8b7a2148aa346",
                OfficialSize = 41388032,
                RuntimeSha = "cb5828dac31fe9b2fd9f56a12021721a4c30435570fb40e9aa7f54e537f9ffc7",
                RuntimeSize = 39977472,
                Resource = "VodkaZhRuntime091"
            },
            new Pack {
                Version = "0.9.0",
                OfficialSha = "815b6ab5012f08f1cb6d917ce56204da7303aa794b2c5ef74b22354ab74ecb87",
                OfficialSize = 40726528,
                RuntimeSha = "c2902671bd3a406c08f19d870eb2d3dcf7d7ace4a045abd266420527565b205f",
                RuntimeSize = 38953472,
                Resource = "VodkaZhRuntime090"
            },
            new Pack {
                Version = "0.8.1",
                OfficialSha = "f48d913f99a127c7f398f8f8f375a77fc6ed1d9192754c05b188052cdefda0a5",
                OfficialSize = 37704704,
                RuntimeSha = "224088179c5297298e133a01923edbc7a946dd057ae57ea673a5aa2455ec33be",
                RuntimeSize = 36131840,
                DownloadUrl = "https://github.com/nodesire7/gta6-launcher/releases/download/vodka-zh-0.8.1/vodka-zh-0.8.1.exe"
            }
        };
        const string OverlayResource = "VodkaZhOverlay";
        const string OverlayName = "zh-CN.tsv";
        const string TargetExe = "vodka-zh.exe";

        static string BaseDir()
        {
            string local = Environment.GetEnvironmentVariable("LOCALAPPDATA");
            if (string.IsNullOrEmpty(local)) local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            if (string.IsNullOrEmpty(local)) local = Path.GetTempPath();
            return Path.Combine(local, "GBTGame", "Launcher", "vodka-zh");
        }

        static string CacheDir(Pack pack)
        {
            return Path.Combine(BaseDir(), pack.Version);
        }

        static bool Matches(string path, long size, string sha)
        {
            return File.Exists(path) && new FileInfo(path).Length == size
                && string.Equals(Updater.Hash(path), sha, StringComparison.OrdinalIgnoreCase);
        }

        const string Repo = "nodesire7/gta6-launcher";
        const string Pending = "[VODKA_ZH_PENDING] ";

        static string AssetName(Pack pack)
        {
            return "vodka-zh-" + pack.Version + "-" + pack.OfficialSha + ".exe";
        }

        static string Receipt(Pack pack)
        {
            return Path.Combine(CacheDir(pack), AssetName(pack) + ".verified");
        }

        static string CacheFile(Pack pack)
        {
            // Keep existing offline caches usable. A reissued version with a
            // different official SHA must not replace a previous build's cache.
            string legacy = Path.Combine(CacheDir(pack), pack.RuntimeName);
            if (pack.OfficialSize > 0 || Matches(legacy, pack.RuntimeSize, pack.RuntimeSha)) return legacy;
            return Path.Combine(CacheDir(pack), AssetName(pack));
        }

        // The upstream ZIP cannot point us to an executable. Only a release published
        // by this launcher repository can supply a matching runtime and its digest.
        static void ReadRelease(Pack pack, string json)
        {
            string tag = "vodka-zh-" + pack.Version;
            string assetName = AssetName(pack);
            var release = new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(json);
            if (!object.Equals(release["draft"], false) || !object.Equals(release["tag_name"], tag))
                throw new InvalidDataException("中文包标签不匹配。");
            var asset = ((System.Collections.IEnumerable)release["assets"]).Cast<Dictionary<string, object>>()
                .Single(a => object.Equals(a["name"], assetName));
            string url = "https://github.com/" + Repo + "/releases/download/" + tag + "/" + assetName;
            string digest = Convert.ToString(asset["digest"]);
            long size = Convert.ToInt64(asset["size"]);
            if (!object.Equals(asset["browser_download_url"], url) || !object.Equals(asset["state"], "uploaded") ||
                !Regex.IsMatch(digest ?? "", @"\Asha256:[0-9a-f]{64}\z") || size < 1 || size > (128L << 20))
                throw new InvalidDataException("中文包校验信息不完整。");
            pack.RuntimeSize = size;
            pack.RuntimeSha = digest.Substring(7);
            pack.DownloadUrl = url;
        }

        // GitHub can rate-limit anonymous API calls from shared networks.
        // Use only the exact asset row on our own public release page.
        static void ReadAssetPage(Pack pack, string html)
        {
            string path = "/" + Repo + "/releases/download/vodka-zh-" + pack.Version + "/" + AssetName(pack);
            string href = "href=\"" + path + "\"";
            var row = Regex.Matches(html, @"<li\b[^>]*>.*?</li>", RegexOptions.Singleline).Cast<Match>()
                .Single(m => m.Value.Contains(href)).Value;
            pack.RuntimeSha = Regex.Matches(row, @"\bsha256:([a-f0-9]{64})\b").Cast<Match>()
                .Select(m => m.Groups[1].Value).Distinct().Single();
            pack.DownloadUrl = "https://github.com" + path;
            pack.RuntimeSize = 0; // The public page rounds sizes. Record the verified download length.
        }

        // Resolve local identity only. Missing release metadata is fetched by explicit repair.
        static Pack OfficialPack(string root)
        {
            if (!VodkaRuntime.Installed(root)) return null;
            string tag = VodkaRuntime.Version(root);
            string official = Paths.RuntimeExe(root);
            foreach (Pack pinned in Packs)
            {
                if ("v" + pinned.Version != tag) continue;
                if (!Matches(official, pinned.OfficialSize, pinned.OfficialSha)) return null;
                if (pinned.Resource == null || typeof(VodkaZh).Assembly.GetManifestResourceInfo(pinned.Resource) != null ||
                    Matches(Path.Combine(root, TargetExe), pinned.RuntimeSize, pinned.RuntimeSha) ||
                    Matches(Path.Combine(CacheDir(pinned), pinned.RuntimeName), pinned.RuntimeSize, pinned.RuntimeSha))
                    return pinned;
                // A source build may omit embedded engines and use the same published packages.
                break;
            }

            // New stable releases share the same dictionary. The binary pair is
            // identified by the official executable, never by a user-editable marker alone.
            Version version;
            if (!Regex.IsMatch(tag, @"\Av[0-9]+\.[0-9]+\.[0-9]+\z") ||
                !Version.TryParse(tag.Substring(1), out version) || tag != "v" + version ||
                version < new Version(0, 9, 0)) return null;
            string commit = VodkaRuntime.BuildStamp(official).Substring(0, 12);
            var pack = new Pack { Version = version.ToString(), Commit = commit,
                OfficialSha = Updater.Hash(official).ToLowerInvariant() };
            ReadReceipt(root, pack);
            return pack;
        }

        static bool ReadReceipt(string root, Pack pack)
        {
            string receipt = Receipt(pack);
            if (File.Exists(receipt) && new FileInfo(receipt).Length <= 128)
            {
                var fields = File.ReadAllText(receipt).Trim().Split(' ');
                if (fields.Length == 2 && Regex.IsMatch(fields[0], @"\A[0-9a-f]{64}\z") &&
                    long.TryParse(fields[1], out pack.RuntimeSize) && pack.RuntimeSize > 0 && pack.RuntimeSize <= (128L << 20))
                {
                    pack.RuntimeSha = fields[0];
                    if (Matches(Path.Combine(root, TargetExe), pack.RuntimeSize, pack.RuntimeSha) ||
                        Matches(CacheFile(pack), pack.RuntimeSize, pack.RuntimeSha)) return true;
                }
            }
            pack.RuntimeSha = null;
            pack.RuntimeSize = 0;
            return false;
        }

        static void FetchRelease(Pack pack)
        {
            try {
                ReadRelease(pack, Updater.GetText("https://api.github.com/repos/" + Repo +
                    "/releases/tags/vodka-zh-" + pack.Version, 9000));
            }
            catch (System.Net.WebException) {
                ReadAssetPage(pack, Updater.GetText("https://github.com/" + Repo +
                    "/releases/expanded_assets/vodka-zh-" + pack.Version, 12000));
            }
        }

        // Keep both the launcher dictionary and optional local additions outside
        // the game and version directories. A local key takes precedence.
        static byte[] OverlayBytes()
        {
            using (Stream stream = typeof(VodkaZh).Assembly.GetManifestResourceStream(OverlayResource))
            {
                if (stream == null) throw new IOException("缺少内置 VODKA 中文覆盖表");
                using (var memory = new MemoryStream())
                {
                    stream.CopyTo(memory);
                    byte[] bytes = memory.ToArray();
                    string user = Path.Combine(BaseDir(), "zh-CN.user.tsv");
                    if (!File.Exists(user)) return bytes;
                    if (new FileInfo(user).Length > (2 << 20)) throw new IOException("自定义词库超过 2 MB。");
                    var rows = new Dictionary<string, string>(StringComparer.Ordinal);
                    foreach (string line in File.ReadLines(user, Encoding.UTF8))
                    {
                        var fields = line.Split('\t');
                        if ((fields.Length == 2 || (fields.Length == 3 && fields[2] == "p" && fields[0].Contains("{}")))
                            && fields[0].Length > 0 && fields[1].Length > 0)
                            rows[fields[0]] = line;
                    }
                    if (rows.Count == 0) return bytes;
                    var merged = new List<string>(rows.Values);
                    using (var reader = new StringReader(Encoding.UTF8.GetString(bytes))) {
                        string line;
                        while ((line = reader.ReadLine()) != null)
                            if (!rows.ContainsKey(line.Split('\t')[0])) merged.Add(line);
                    }
                    return new UTF8Encoding(false).GetBytes(string.Join("\n", merged) + "\n");
                }
            }
        }

        static string WriteOverlay()
        {
            string path = Path.Combine(BaseDir(), OverlayName);
            byte[] bytes = OverlayBytes();
            if (!Matches(path, bytes.Length, HashBytes(bytes))) WriteAtomic(path, bytes);
            return path;
        }

        static string HashBytes(byte[] bytes)
        {
            using (var sha = System.Security.Cryptography.SHA256.Create())
            {
                byte[] hash = sha.ComputeHash(bytes);
                var text = new StringBuilder(hash.Length * 2);
                foreach (byte b in hash) text.Append(b.ToString("x2"));
                return text.ToString();
            }
        }

        static void WriteAtomic(string path, byte[] bytes)
        {
            string dir = Path.GetDirectoryName(path);
            if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
            string tmp = path + "." + Guid.NewGuid().ToString("N") + ".tmp";
            try
            {
                File.WriteAllBytes(tmp, bytes);
                if (File.Exists(path)) File.Replace(tmp, path, null);
                else File.Move(tmp, path);
            }
            finally { try { if (File.Exists(tmp)) File.Delete(tmp); } catch { } }
        }

        static string EnsureRuntime(string root, Pack pack, bool online, Action<long, long> progress)
        {
            string cache = CacheFile(pack);
            if (!Matches(cache, pack.RuntimeSize, pack.RuntimeSha))
            {
                string tmp = cache + "." + Guid.NewGuid().ToString("N") + ".tmp";
                try
                {
                    Directory.CreateDirectory(CacheDir(pack));
                    if (pack.Resource != null)
                    {
                        using (Stream stream = typeof(VodkaZh).Assembly.GetManifestResourceStream(pack.Resource))
                        {
                            // A build without the optional pack runs the official engine offline.
                            if (stream == null) return null;
                            using (var gzip = new GZipStream(stream, CompressionMode.Decompress))
                            using (var file = new FileStream(tmp, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                                gzip.CopyTo(file);
                        }
                    }
                    else {
                        if (!online) return null;
                        if (string.IsNullOrEmpty(pack.DownloadUrl)) throw new IOException("需要重新获取已验证的中文包。");
                        Updater.DownloadVerified(pack.DownloadUrl, tmp, pack.RuntimeSha, 180000, progress);
                    }
                    if (pack.RuntimeSize == 0) pack.RuntimeSize = new FileInfo(tmp).Length;
                    if (pack.RuntimeSize <= 0 || pack.RuntimeSize > (128L << 20) ||
                        !Matches(tmp, pack.RuntimeSize, pack.RuntimeSha) ||
                        (pack.Commit != null && !VodkaRuntime.BuildStamp(tmp).StartsWith(pack.Commit + "-", StringComparison.Ordinal)))
                        throw new InvalidDataException("VODKA 中文运行时校验失败");
                    using (ZhRepair.PinOfficial(root, pack.Version, pack.OfficialSha, VodkaRuntime.Version))
                    {
                        if (File.Exists(cache)) File.Replace(tmp, cache, null);
                        else File.Move(tmp, cache);
                    }
                }
                finally { try { if (File.Exists(tmp)) File.Delete(tmp); } catch { } }
            }
            return cache;
        }

        static string Prepare(string root, bool online, Action<long, long> progress, out string overlay)
        {
            overlay = null;
            Pack pack = OfficialPack(root);
            if (!online && (pack == null || pack.RuntimeSha == null)) return null;
            if (pack == null) throw new IOException("当前官方版本没有匹配的中文程序，或官方文件校验不符。");
            using (online ? ZhRepair.Acquire(CacheDir(pack), pack.OfficialSha) : null)
            {
                // A concurrent repair may have finished between discovery and taking the lock.
                if (online && pack.RuntimeSha == null && !ReadReceipt(root, pack)) FetchRelease(pack);
                return Install(root, pack, online, progress, out overlay);
            }
        }

        static string Install(string root, Pack pack, bool online, Action<long, long> progress, out string overlay)
        {
            overlay = null;
            string target = Path.Combine(root, TargetExe);
            if (!Matches(target, pack.RuntimeSize, pack.RuntimeSha))
            {
                string cache = EnsureRuntime(root, pack, online, progress);
                if (!online && cache == null) return null;
                if (cache == null) throw new IOException("缺少配套的中文程序。");
                string staged = target + "." + Guid.NewGuid().ToString("N") + ".new";
                try
                {
                    File.Copy(cache, staged);
                    if (!Matches(staged, pack.RuntimeSize, pack.RuntimeSha) ||
                        (pack.Commit != null && !VodkaRuntime.BuildStamp(staged).StartsWith(pack.Commit + "-", StringComparison.Ordinal)))
                        throw new InvalidDataException("VODKA 中文程序与上游构建不匹配。");
                    using (ZhRepair.PinOfficial(root, pack.Version, pack.OfficialSha, VodkaRuntime.Version))
                    {
                        if (File.Exists(target)) File.Replace(staged, target, null);
                        else File.Move(staged, target);
                    }
                }
                finally { try { if (File.Exists(staged)) File.Delete(staged); } catch { } }
            }
            if (pack.Commit != null && !VodkaRuntime.BuildStamp(target).StartsWith(pack.Commit + "-", StringComparison.Ordinal))
                throw new InvalidDataException("中文程序与上游构建不匹配。");
            if (pack.Commit != null && pack.DownloadUrl != null)
                WriteAtomic(Receipt(pack), Encoding.ASCII.GetBytes(pack.RuntimeSha + " " + pack.RuntimeSize));
            overlay = WriteOverlay();
            return target;
        }

        public static object Status(string root)
        {
            try {
                var pack = OfficialPack(root);
                if (pack != null && Matches(Path.Combine(root, TargetExe), pack.RuntimeSize, pack.RuntimeSha) &&
                    (pack.Commit == null || VodkaRuntime.BuildStamp(Path.Combine(root, TargetExe)).StartsWith(pack.Commit + "-", StringComparison.Ordinal))) {
                    byte[] bytes = OverlayBytes();
                    if (Matches(Path.Combine(BaseDir(), OverlayName), bytes.Length, HashBytes(bytes)))
                        return new { ready = true, message = "游戏内中文已就绪，新词条保留英文" };
                }
                if (pack != null && File.Exists(Path.Combine(CacheDir(pack), pack.OfficialSha + ".repair-lock")))
                    return new { ready = false, message = "正在后台修复游戏内中文，可先使用官方原版。" };
            } catch (Exception ex) { AppendLog(ex.Message); }
            return new { ready = false, message = "游戏内中文尚未就绪，可在后台修复。" };
        }

        public static void Require(string root, Action<long, long> progress)
        {
            try {
                string overlay;
                Prepare(root, true, progress, out overlay);
            }
            catch (ZhRepairException ex) { throw new IOException(Pending + ex.Message, ex); }
            catch (Exception ex)
            {
                AppendLog(ex.Message);
                throw new IOException(Pending + "VODKA " + VodkaRuntime.Version(root) +
                    " 暂时无法加载游戏内中文。配套程序可能仍在构建，或下载、校验失败。", ex);
            }
        }

        // Launch is offline. A separate repair can prepare matching files for a later launch.
        public static string Ensure(string root, IDictionary<string, string> env, Action<long, long> progress)
        {
            try {
                string overlay;
                string target = Prepare(root, false, progress, out overlay);
                if (target == null) return Paths.RuntimeExe(root);
                if (env != null)
                {
                    env["LARP_ZH_OVERLAY"] = overlay;
                    env["LARP_LANGUAGE"] = "zh-CN";
                }
                return target;
            }
            catch (Exception ex)
            {
                AppendLog(ex.Message);
                return Paths.RuntimeExe(root);
            }
        }

        static void AppendLog(string line)
        {
            try
            {
                string dir = BaseDir();
                Directory.CreateDirectory(dir);
                File.AppendAllText(Path.Combine(dir, "vodka-zh.log"),
                    DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + " " + line + "\r\n",
                    new UTF8Encoding(false));
            }
            catch { }
        }
    }
}
