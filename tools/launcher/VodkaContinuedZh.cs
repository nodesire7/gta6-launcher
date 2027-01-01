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
    // Launcher-owned Simplified Chinese overlay for Vodka Continued's in-game UI.
    // Official Vodka Continued files are never rewritten: a separate
    // vodka-continued-zh.exe lives beside vodka-continued.exe and reads the
    // translation table from the launcher cache.
    // An unsupported official version keeps using the untouched official exe.
    internal static class VodkaContinuedZh
    {
        sealed class Pack
        {
            public string Version, OfficialSha, RuntimeSha, Resource, DownloadUrl, Commit;
            public long OfficialSize, RuntimeSize;
            public string Revision { get { return Version == "1.1.5" ? "-r2" : ""; } }
            public string RuntimeName { get { return "vodka-continued-zh-" + Version + Revision + ".exe"; } }
        }

        // Keep both sides of each pairing pinned. A downgrade must never
        // reuse the localized executable left beside a different release.
        static readonly Pack[] Packs = {
            new Pack {
                Version = "1.1.5",
                OfficialSha = "70414a14a0ca3fe88d0a6420f4a66acbef43332f0f5714fa4583eb1ff790c9ed",
                OfficialSize = 45882880,
                RuntimeSha = "a406c411e27b51c8d0ff69e32ec9eff9c1c189996e87e86e83fb31c725736b9f",
                RuntimeSize = 44430848,
                Resource = "VodkaContinuedZhRuntime115",
                Commit = "c978c8851fe6"
            },
            new Pack {
                Version = "1.1.4",
                OfficialSha = "59fa0bfb3f60358a9092093cff8f998de7a8219fa8295036833a3883dd54cbbd",
                OfficialSize = 44947968,
                RuntimeSha = "be07d032fd18d9a69a130381ab2a029315e4d9442054a6667dd7d9194dbd71a6",
                RuntimeSize = 44429312,
                Resource = "VodkaContinuedZhRuntime114",
                Commit = "0209b943fd2b"
            },
            new Pack {
                Version = "1.1.3",
                OfficialSha = "ac3d36b67a41988170afa00452b36c09badc64d01a2bb0816cd497492b492c01",
                OfficialSize = 41789952,
                RuntimeSha = "f05d1e69a2968919979ad1b8e165a4220e1bda169c9107beaca169b86586a95d",
                RuntimeSize = 41248256,
                Resource = "VodkaContinuedZhRuntime113",
                Commit = "b2676aa62d76"
            },
            new Pack {
                Version = "1.1.2",
                OfficialSha = "1cea9e15cf47e930297e5386fab7e66aac7677a175269cd1683990597d12654f",
                OfficialSize = 41742336,
                RuntimeSha = "c83be6970e8507013c5f682e8183f55ce5c1de32dff4435a3820999f5e97cc15",
                RuntimeSize = 41240064,
                Resource = "VodkaContinuedZhRuntime112",
                Commit = "8d539d402e1c"
            },
            new Pack {
                Version = "1.1.1",
                OfficialSha = "6f61e79bbba9353613f206ed05c78e200d4d56f3ad1a351ea3d859d420bea131",
                OfficialSize = 40763392,
                RuntimeSha = "6fee06aa247e1687839fa9a263271f7b0090dada7dc08c238ee87760463fb424",
                RuntimeSize = 41025024,
                Resource = "VodkaContinuedZhRuntime111",
                Commit = "aeb1a96139ed"
            },
            new Pack {
                Version = "1.0.2",
                OfficialSha = "275ab512ab7f507ea26ed8a25ec9fa61727b102b6615cd6d3289751a6b6f2453",
                OfficialSize = 40568320,
                RuntimeSha = "4f4aac0649e8908873f73f694ccebc1471cdc87522cddef4b3c6af8188a21ca7",
                RuntimeSize = 40242176,
                Commit = "b585238aa3ea",
                DownloadUrl = "https://github.com/nodesire7/gta6-launcher/releases/download/vodka-continued-zh-1.0.2/vodka-continued-zh-1.0.2-275ab512ab7f507ea26ed8a25ec9fa61727b102b6615cd6d3289751a6b6f2453.exe"
            }
        };
        const string OverlayResource = "VodkaContinuedZhOverlay";
        const string OverlayName = "zh-CN.tsv";
        const string TargetExe = "vodka-continued-zh.exe";

        static string BaseDir()
        {
            string local = Environment.GetEnvironmentVariable("LOCALAPPDATA");
            if (string.IsNullOrEmpty(local)) local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            if (string.IsNullOrEmpty(local)) local = Path.GetTempPath();
            return Path.Combine(local, "GBTGame", "Launcher", "vodka-continued-zh");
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
        const string Pending = "[VODKA_CONTINUED_ZH_PENDING] ";

        // Same upstream binary, revised overlay. Keep caches separate from the original publication.
        static string ReleaseTag(Pack pack)
        {
            return "vodka-continued-zh-" + pack.Version + pack.Revision;
        }

        static string AssetName(Pack pack)
        {
            return "vodka-continued-zh-" + pack.Version + "-" + pack.OfficialSha + ".exe";
        }

        static string Receipt(Pack pack)
        {
            return Path.Combine(CacheDir(pack), AssetName(pack) + pack.Revision + ".verified");
        }

        static string CacheFile(Pack pack)
        {
            // Keep existing offline caches usable. A reissued version with a
            // different official SHA must not replace a previous build's cache.
            string legacy = Path.Combine(CacheDir(pack), pack.RuntimeName);
            if (pack.OfficialSize > 0 || Matches(legacy, pack.RuntimeSize, pack.RuntimeSha)) return legacy;
            return Path.Combine(CacheDir(pack), Path.GetFileNameWithoutExtension(AssetName(pack)) + pack.Revision + ".exe");
        }

        // The upstream ZIP cannot point us to an executable. Only a release published
        // by this launcher repository can supply a matching runtime and its digest.
        static void ReadRelease(Pack pack, string json)
        {
            string tag = ReleaseTag(pack);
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
            string path = "/" + Repo + "/releases/download/" + ReleaseTag(pack) + "/" + AssetName(pack);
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
            if (!VodkaContinuedRuntime.Installed(root)) return null;
            string tag = VodkaContinuedRuntime.Version(root);
            string official = Paths.RuntimeExe(root);
            foreach (Pack pinned in Packs)
            {
                if ("v" + pinned.Version != tag) continue;
                if (!Matches(official, pinned.OfficialSize, pinned.OfficialSha)) return null;
                if (pinned.Resource == null || typeof(VodkaContinuedZh).Assembly.GetManifestResourceInfo(pinned.Resource) != null ||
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
                version < new Version(1, 0, 0)) return null;
            string commit = VodkaContinuedRuntime.BuildStamp(official).Substring(0, 12);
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

        // Record only HTTP codes or transport status, never a proxy URL or credentials.
        static string LookupStatus(System.Net.WebException error)
        {
            using (var response = error.Response as System.Net.HttpWebResponse)
            {
                return response == null ? error.Status.ToString() : "HTTP " + (int)response.StatusCode;
            }
        }

        static void FetchRelease(Pack pack)
        {
            try {
                ReadRelease(pack, Updater.GetText("https://api.github.com/repos/" + Repo +
                    "/releases/tags/" + ReleaseTag(pack), 9000));
            }
            catch (System.Net.WebException apiError)
            {
                string api = LookupStatus(apiError);
                try
                {
                    ReadAssetPage(pack, Updater.GetText("https://github.com/" + Repo +
                        "/releases/expanded_assets/" + ReleaseTag(pack), 12000));
                }
                catch (System.Net.WebException pageError)
                {
                    string page = LookupStatus(pageError);
                    AppendLog("Continued " + pack.Version + " · GitHub API " + api + " · 发行页 " + page);
                    string reason = page == "HTTP 404" ? " 的中文包尚未发布。"
                        : " 暂时无法获取中文包信息，请检查线路统一代理或稍后再试。";
                    throw new ZhRepairException("Vodka Continued " + pack.Version + reason);
                }
            }
        }

        // Keep both the launcher dictionary and optional local additions outside
        // the game and version directories. A local key takes precedence.
        static byte[] OverlayBytes()
        {
            using (Stream stream = typeof(VodkaContinuedZh).Assembly.GetManifestResourceStream(OverlayResource))
            {
                if (stream == null) throw new IOException("缺少内置 Vodka Continued 中文覆盖表");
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
                        using (Stream stream = typeof(VodkaContinuedZh).Assembly.GetManifestResourceStream(pack.Resource))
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
                        (pack.Commit != null && !VodkaContinuedRuntime.BuildStamp(tmp).StartsWith(pack.Commit + "-", StringComparison.Ordinal)))
                        throw new InvalidDataException("Vodka Continued 中文运行时校验失败");
                    using (ZhRepair.PinOfficial(root, pack.Version, pack.OfficialSha, VodkaContinuedRuntime.Version))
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
                if (cache == null) throw new IOException("缺少 Vodka Continued 配套的中文程序。");
                string staged = target + "." + Guid.NewGuid().ToString("N") + ".new";
                try
                {
                    File.Copy(cache, staged);
                    if (!Matches(staged, pack.RuntimeSize, pack.RuntimeSha) ||
                        (pack.Commit != null && !VodkaContinuedRuntime.BuildStamp(staged).StartsWith(pack.Commit + "-", StringComparison.Ordinal)))
                        throw new InvalidDataException("Vodka Continued 中文程序与上游构建不匹配。");
                    using (ZhRepair.PinOfficial(root, pack.Version, pack.OfficialSha, VodkaContinuedRuntime.Version))
                    {
                        if (File.Exists(target)) File.Replace(staged, target, null);
                        else File.Move(staged, target);
                    }
                }
                finally { try { if (File.Exists(staged)) File.Delete(staged); } catch { } }
            }
            // A cached receipt describes the download. Check its build again before launch.
            if (pack.Commit != null && !VodkaContinuedRuntime.BuildStamp(target).StartsWith(pack.Commit + "-", StringComparison.Ordinal))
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
                    (pack.Commit == null || VodkaContinuedRuntime.BuildStamp(Path.Combine(root, TargetExe)).StartsWith(pack.Commit + "-", StringComparison.Ordinal))) {
                    byte[] bytes = OverlayBytes();
                    if (Matches(Path.Combine(BaseDir(), OverlayName), bytes.Length, HashBytes(bytes)))
                        return new { ready = true, message = "Legacy 游戏内中文已就绪，新词条保留英文" };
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
                throw new IOException(Pending + "Vodka Continued " + VodkaContinuedRuntime.Version(root) +
                    " 暂时无法加载游戏内中文。配套程序可能仍在构建，或下载、校验失败。", ex);
            }
        }

        // Launch is offline. A separate repair can prepare matching files for a later launch.
        public static string Ensure(string root, IDictionary<string, string> env, Action<long, long> progress)
        {
            try {
                string overlay;
                string target = Prepare(root, false, progress, out overlay);
                // Native uses the same external dictionary even when its independent
                // companion is ready before the Legacy program is available.
                if (target == null) {
                    overlay = WriteOverlay();
                    target = Paths.RuntimeExe(root);
                }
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
                File.AppendAllText(Path.Combine(dir, "vodka-continued-zh.log"),
                    DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + " " + line + "\r\n",
                    new UTF8Encoding(false));
            }
            catch { }
        }
    }
}
