using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Net;
using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;

namespace LarpZhLauncher
{
    internal static class VodkaRuntime
    {
        public const string Repo = "git.vodka.build/skuza/vodka";
        const string Mirror = "git.gtahub.st/skuza/vodka";
        static readonly string[] Sources = { Repo, Mirror };
        const string Checksums = "SHA256SUMS.txt";
        public const string Asset = "vodka-win64.zip";
        const string Exe = "vodka.exe";
        const string TagFile = ".gbt-vodka-version";

        public static bool Installed(string root)
        {
            return !string.IsNullOrEmpty(root) && !VodkaRdnaRuntime.Installed(root) &&
                   File.Exists(Path.Combine(root, Exe)) &&
                   !File.Exists(Path.Combine(root, "bin", AppInfo.LarpExe));
        }

        public static string Version(string root)
        {
            if (string.IsNullOrEmpty(root)) return "";
            try {
                string log = Path.Combine(root, "CHANGELOG.md");
                if (File.Exists(log)) {
                    foreach (string line in File.ReadLines(log).Take(80)) {
                        var heading = Regex.Match(line, @"^##\s+\[?v?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)(?=[\]\s]|$)");
                        if (heading.Success) return "v" + heading.Groups[1].Value;
                    }
                }
            } catch (IOException) { } catch (UnauthorizedAccessException) { }
            // Extracting an official portable ZIP replaces its changelog, but leaves our previous install marker.
            try {
                string marker = Path.Combine(root, TagFile);
                if (File.Exists(marker)) {
                    string tag = File.ReadAllText(marker).Trim();
                    if (ValidTag(tag)) return tag;
                }
            } catch (IOException) { } catch (UnauthorizedAccessException) { }
            return "";
        }

        static bool ValidTag(string tag)
        {
            return Regex.IsMatch(tag ?? "", @"\Av[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?\z");
        }

        static System.Version PairedVersion(string tag)
        {
            System.Version version;
            if (tag == null || !tag.StartsWith("v", StringComparison.Ordinal) ||
                !System.Version.TryParse(tag.Substring(1), out version) || version.Build < 0 ||
                version.Revision >= 0 || tag != "v" + version || version < new System.Version(0, 4, 15)) return null;
            return version;
        }

        public static bool IsPrevious(string current, string tag)
        {
            var version = PairedVersion(tag);
            var installed = PairedVersion(current);
            return installed != null && version != null && version < installed;
        }

        static string Api(string source)
        {
            return "https://" + source.Insert(source.IndexOf('/'), "/api/v1/repos") + "/releases";
        }

        static string Releases(string source)
        {
            return "https://" + source + "/releases/";
        }

        // Both Forgejo instances publish SHA256SUMS.txt separately, without GitHub's
        // inline digest. Accept a single matching filename from the same release.
        static string PackageDigest(string manifest, string tag)
        {
            var matches = Regex.Matches((manifest ?? "").TrimStart('\uFEFF'),
                @"(?m)^([a-fA-F0-9]{64})[ \t]+\*?vodka-win64\.zip[ \t]*\r?$");
            if (matches.Count != 1) throw new InvalidDataException("VODKA 发行包校验项缺失或重复");
            string actual = matches[0].Groups[1].Value.ToLowerInvariant();
            // The two localized builds and regression fixture predate the host move.
            string pinned = tag == "v0.9.1" ? "4d03d6493c246b33a69490f38fe852b56cd525ea1ff137b9d4b28b870410e068"
                : tag == "v0.9.0" ? "c748557fd805ee45d5ee331cae6b08790b490f0882333018be9ce4759eaa437e"
                : tag == "v0.8.1" ? "e12bd35aa927ef22825e6ae130b85f83de66baf06bf6e869c755f0d3662de040"
                : tag == "v0.6.3" ? "648141989cbd35a587e784c62411f35020a91a6a2b477e69dbe3951f2b952786"
                : null;
            if (pinned != null && actual != pinned)
                throw new InvalidDataException("VODKA 校验清单与已知正式版不一致");
            return actual;
        }

        static UpstreamRelease ParseRelease(Dictionary<string, object> json, string source)
        {
            string tag = Convert.ToString(json["tag_name"]);
            string page = Releases(source);
            if (!ValidTag(tag) || tag.Contains("-") || !object.Equals(json["draft"], false) ||
                !object.Equals(json["prerelease"], false) || Convert.ToString(json["html_url"]) != page + "tag/" + tag)
                throw new InvalidDataException("无效的 VODKA 正式发行记录");
            var assets = ((System.Collections.IEnumerable)json["assets"]).Cast<Dictionary<string, object>>().ToList();
            var zip = assets.Single(a => Convert.ToString(a["name"]) == Asset);
            var checksums = assets.Single(a => Convert.ToString(a["name"]) == Checksums);
            string folder = page + "download/" + tag + "/";
            long size = Convert.ToInt64(zip["size"]);
            long manifestSize = Convert.ToInt64(checksums["size"]);
            if (Convert.ToString(zip["browser_download_url"]) != folder + Asset ||
                Convert.ToString(checksums["browser_download_url"]) != folder + Checksums ||
                size <= 0 || size > (256L << 20) || manifestSize <= 0 || manifestSize > 65536)
                throw new InvalidDataException("VODKA 下载地址或大小无效");
            var release = new UpstreamRelease { Repo = Repo, Tag = tag, Stable = true, Title = Convert.ToString(json["name"]),
                Notes = json.ContainsKey("body") ? Convert.ToString(json["body"]) : "", HostBase = page,
                PageUrl = page + "tag/" + tag, DirectAssetUrl = folder + Asset, AssetName = Asset, AssetSize = size };
            release.AllAssets.Add(Asset);
            return release;
        }

        static string Checksum(string source, string tag, int timeout)
        {
            return PackageDigest(Updater.GetText(Releases(source) + "download/" + tag + "/" + Checksums, timeout), tag);
        }

        public static List<UpstreamRelease> Previous(string current)
        {
            if (PairedVersion(current) == null) throw new IOException("无法识别当前 VODKA 正式版，无法选择旧版本。");
            Exception last = null;
            foreach (string source in Sources)
            {
                try
                {
                    string json = Updater.GetText(Api(source) + "?limit=100", 10000);
                    var records = new JavaScriptSerializer().Deserialize<List<Dictionary<string, object>>>(json);
                    var releases = new SortedDictionary<System.Version, UpstreamRelease>();
                    foreach (var record in records)
                    {
                        try
                        {
                            if (!IsPrevious(current, Convert.ToString(record["tag_name"]))) continue;
                            var release = ParseRelease(record, source);
                            // Resolve only the selected checksum at download time.
                            releases[PairedVersion(release.Tag)] = release;
                        }
                        catch (InvalidDataException) { continue; }
                        catch (InvalidOperationException) { continue; }
                        catch (KeyNotFoundException) { continue; }
                    }
                    if (releases.Count == 0 && current != "v0.4.15")
                        throw new IOException("此站点未返回可用的旧版本");
                    return releases.Values.Reverse().ToList();
                }
                catch (Exception ex) { last = ex; }
            }
            throw new IOException("无法从 VODKA 官方站点获取旧版本。", last);
        }

        public static UpstreamRelease Latest(Endpoint preferred, int timeout, string requestedTag = null)
        {
            if (requestedTag != null && (!ValidTag(requestedTag) || requestedTag.Contains("-")))
                throw new IOException("无效的 VODKA 版本号");
            // A GitHub proxy cannot route these hosts. Keep the original public
            // signature for callers sharing their update path with other tracks.
            string suffix = requestedTag == null ? "/latest" : "/tags/" + requestedTag;
            var clock = System.Diagnostics.Stopwatch.StartNew();
            Exception last = null;
            foreach (string source in Sources)
            {
                int remaining = timeout - (int)clock.ElapsedMilliseconds;
                if (remaining <= 0) break;
                try
                {
                    var json = new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(
                        Updater.GetText(Api(source) + suffix, Math.Min(remaining, Math.Max(1000, timeout / 2))));
                    var release = ParseRelease(json, source);
                    if (requestedTag != null && release.Tag != requestedTag)
                        throw new InvalidDataException("VODKA 返回的版本号与所选版本不符");
                    remaining = timeout - (int)clock.ElapsedMilliseconds;
                    if (remaining <= 0) throw new TimeoutException();
                    release.Digest = Checksum(source, release.Tag, Math.Min(remaining, 5500));
                    return release;
                }
                catch (Exception ex) { last = ex; }
            }
            throw new IOException("无法从 VODKA 官方站点读取正式发行版", last);
        }

        // Keep the mandatory Agility SDK beside vodka.exe. Reuse only the exact vendor binary.
        static void PrepareCore(string stage, string root)
        {
            // Read pins as data from this release's manifest. The script itself is never run.
            string script = File.ReadAllText(Path.Combine(stage, "scripts", "get-runtimes.ps1"));
            Match block = Regex.Match(script, @"(?ms)^\s*D3D12\s*=\s*@\{(?<body>.*?)^\s*\}");
            string body = block.Groups["body"].Value;
            Match url =
                Regex.Match(body, @"Archive\s*=\s*'(https://api\.nuget\.org/v3-flatcontainer/" +
                                  @"microsoft\.direct3d\.d3d12/[0-9.]+/microsoft\.direct3d\.d3d12\.[0-9.]+\.nupkg)'");
            Match archiveHash = Regex.Match(body, @"ArchiveSha256\s*=\s*'([a-fA-F0-9]{64})'");
            Match coreHash = Regex.Match(body, @"'D3D12Core\.dll'\s+'([a-fA-F0-9]{64})'");
            if (!url.Success || !archiveHash.Success || !coreHash.Success)
                throw new InvalidDataException("无法识别此发行版要求的 Direct3D 12 Agility SDK");
            string relative = Path.Combine("D3D12", "D3D12Core.dll");
            string dest = Path.Combine(stage, relative);
            Directory.CreateDirectory(Path.GetDirectoryName(dest));
            foreach (string baseDir in new[] { root, Path.Combine(Path.GetDirectoryName(root), "Larp", "bin"),
                                               Path.Combine(Path.GetDirectoryName(root), "Larp-AMD", "bin") })
            {
                string file = Path.Combine(baseDir, relative);
                if (!File.Exists(file) ||
                    !string.Equals(Updater.Hash(file), coreHash.Groups[1].Value, StringComparison.OrdinalIgnoreCase))
                    continue;
                File.Copy(file, dest);
                return;
            }
            string package = Path.Combine(stage, "sdk.nupkg");
            Updater.Download(new Endpoint { Prefix = "" }, url.Groups[1].Value, package, 120000, null);
            if (!string.Equals(Updater.Hash(package), archiveHash.Groups[1].Value,
                               StringComparison.OrdinalIgnoreCase))
                throw new IOException("Direct3D 12 Agility SDK 校验失败");
            using (var zip = ZipFile.OpenRead(package))
            {
                zip.GetEntry("build/native/bin/x64/D3D12Core.dll").ExtractToFile(dest);
                foreach (string name in new[] { "LICENSE.txt", "LICENSE-CODE.txt" })
                    zip.GetEntry(name).ExtractToFile(Path.Combine(stage, "D3D12", name));
            }
            File.Delete(package);
        }

        // Resume interrupted transfers at the last byte written,
        // validate Content-Range before appending, and hash the completed file before extraction.
        static void DownloadPackage(UpstreamRelease release, string path, Action<long, long> progress)
        {
            long size = release.AssetSize;
            if (!ValidTag(release.Tag) || release.Tag.Contains("-") || size <= 0 || size > (256L << 20))
                throw new InvalidDataException("VODKA 正式发行记录无效");
            string digest = release.Digest;
            Exception last = null;
            using (var output = File.Create(path))
            {
                foreach (string source in Sources.OrderByDescending(s => Releases(s) == release.HostBase))
                {
                    // Reuse the selected release's checksum across retries, including
                    // cross-host resumes. Never accept a newly computed digest of the ZIP.
                    if (string.IsNullOrEmpty(digest))
                    {
                        try { digest = Checksum(source, release.Tag, 10000); }
                        catch (Exception ex) { last = ex; continue; }
                    }
                    string url = Releases(source) + "download/" + release.Tag + "/" + Asset;
                    int failures = 0;
                    while (output.Position < size)
                    {
                        long start = output.Position;
                        long end = size - 1;
                        try
                        {
                            var request = (HttpWebRequest)WebRequest.Create(url);
                            request.UserAgent = "larp-launcher/" + AppInfo.Version;
                            request.Timeout = 40000;
                            request.ReadWriteTimeout = 45000;
                            if (start > 0) request.AddRange(start, end);
                            using (var response = (HttpWebResponse)request.GetResponse()) using (
                                var stream = response.GetResponseStream())
                            {
                                if (response.StatusCode == HttpStatusCode.OK)
                                {
                                    if (response.ContentLength >= 0 && response.ContentLength != size)
                                        throw new IOException("下载源返回的文件大小错误");
                                    output.SetLength(0);
                                }
                                else
                                {
                                    string range = string.Format(CultureInfo.InvariantCulture, "bytes {0}-{1}/{2}",
                                                                 start, end, size);
                                    if (response.StatusCode != HttpStatusCode.PartialContent ||
                                        response.Headers["Content-Range"] != range)
                                        throw new IOException("下载源返回了错误的文件分段");
                                }
                                byte[] buffer = new byte[81920];
                                while (output.Position <= end)
                                {
                                    int n = stream.Read(buffer, 0,
                                                        (int)Math.Min(buffer.Length, end + 1 - output.Position));
                                    if (n == 0)
                                        throw new EndOfStreamException("下载连接提前结束");
                                    output.Write(buffer, 0, n);
                                    if (progress != null)
                                        progress(output.Position, size);
                                }
                            }
                            failures = 0;
                        }
                        catch (Exception ex)
                        {
                            last = ex;
                            if (++failures >= 2 || output.Position <= start)
                                break;
                        }
                    }
                    if (output.Position != size)
                        continue;
                    output.Flush();
                    output.Position = 0;
                    using (var sha = System.Security.Cryptography.SHA256.Create())
                    {
                        string actual = BitConverter.ToString(sha.ComputeHash(output)).Replace("-", "");
                        if (string.Equals(actual, digest, StringComparison.OrdinalIgnoreCase))
                            return;
                    }
                    last = new IOException("VODKA 发行包 SHA256 校验失败");
                    output.SetLength(0);
                }
            }
            throw new IOException("VODKA 下载失败：" + (last == null ? "没有可用的下载源" : last.Message), last);
        }

        public static string Install(string target, UpstreamRelease release, Action<long, long> progress, string expectedCurrent = null, bool original = false)
        {
            if (string.IsNullOrEmpty(target))
                throw new IOException("找不到 VODKA 安装目录");
            string temp = Path.Combine(Path.GetTempPath(), Guid.NewGuid().ToString("N") + ".zip");
            try
            {
                DownloadPackage(release, temp, progress);
                return InstallStaged(target, temp, release.Tag, expectedCurrent, original, progress);
            }
            finally
            {
                if (File.Exists(temp))
                    File.Delete(temp);
            }
        }

        internal static string BuildStamp(string path)
        {
            if (new FileInfo(path).Length > (128L << 20)) throw new InvalidDataException("VODKA 运行文件过大。");
            var buildIds = Regex.Matches(Encoding.ASCII.GetString(File.ReadAllBytes(path)), "VODKA-BUILD-ID:([A-Fa-f0-9]{12}-[0-9]{14});")
                .Cast<Match>().Select(m => m.Groups[1].Value).Distinct().ToArray();
            if (buildIds.Length != 1) throw new InvalidDataException("VODKA 发行文件的构建编号缺失或不一致。");
            return buildIds[0];
        }

        static void Unpack(string zipFile, string stage)
        {
            var allowed = new Regex(@"\A(?:vodka(?:-launcher)?\.exe|LICENSE|(?:README|CHANGELOG)\.md|scripts/get-runtimes\.ps1|" +
                @"linux/(?:common\.sh|run\.sh|setup\.sh|README\.md)|licenses/(?:Archivo-OFL|NIS-LICENSE|D3D12MA-(?:LICENSE|NOTICES)|VI-Ultrawide-CREDITS)\.txt|" +
                @"shader-replace/(?:[0-9a-f]{16}\.(?:compute|pixel|vertex|mesh)\.(?:dxil|interface|views|cbvs|srvs|tsrvs|tuavs)|nvidia-od/191ecaed66eea3b1\.compute\.dxil))\z");
            using (var zip = ZipFile.OpenRead(zipFile)) {
                long total = 0;
                foreach (var entry in zip.Entries) {
                    string name = entry.FullName.Replace('\\', '/');
                    if (!allowed.IsMatch(name)) continue;
                    total += entry.Length;
                    if (entry.Length > (128L << 20) || total > (512L << 20)) throw new InvalidDataException("VODKA 发行包超出大小限制。");
                    string dest = Path.Combine(stage, name.Replace('/', Path.DirectorySeparatorChar));
                    Directory.CreateDirectory(Path.GetDirectoryName(dest));
                    entry.ExtractToFile(dest);
                }
            }
        }

        public static string InstallArchive(string target, string zipFile, string tag, string expectedCurrent = null)
        {
            return InstallStaged(target, zipFile, tag, expectedCurrent, false, null);
        }

        static string InstallStaged(string target, string zipFile, string tag, string expectedCurrent,
                                    bool original, Action<long, long> progress)
        {
            target = Path.GetFullPath(target);
            string stage = target + ".install-" + Guid.NewGuid().ToString("N");
            string backup = stage + ".previous";
            Directory.CreateDirectory(stage);
            try
            {
                Unpack(zipFile, stage);
                if (!Installed(stage) || !Directory.Exists(Path.Combine(stage, "shader-replace")) ||
                    Directory.GetFiles(Path.Combine(stage, "shader-replace"), "*.dxil").Length == 0)
                    throw new InvalidDataException("发行包缺少 vodka.exe 或替换着色器");
                Updater.VerifyPe(Path.Combine(stage, Exe));
                if (expectedCurrent != null) {
                    string gui = Path.Combine(stage, "vodka-launcher.exe");
                    var file = System.Diagnostics.FileVersionInfo.GetVersionInfo(gui);
                    var version = new System.Version(file.FileMajorPart, file.FileMinorPart, file.FileBuildPart);
                    if (tag != "v" + version || BuildStamp(gui) != BuildStamp(Path.Combine(stage, Exe)))
                        throw new InvalidDataException("发行包的启动器版本或构建编号与所选 VODKA 版本不匹配。");
                }
                PrepareCore(stage, target);
                File.WriteAllText(Path.Combine(stage, TagFile), tag);
                File.WriteAllText(Path.Combine(stage, ".gbt-track"), "vodka");
                // Validate both engines in the temporary directory. The existing installation
                // stays intact if the matching Chinese build is not yet available.
                if (!original) {
                    if (Version(stage) != tag) throw new InvalidDataException("VODKA 版本与所选发行版不符。");
                    VodkaZh.Require(stage, progress);
                }
                using (new FileStream(target + ".update-lock", FileMode.OpenOrCreate, FileAccess.ReadWrite,
                                      FileShare.None, 1, FileOptions.DeleteOnClose))
                {
                    if (expectedCurrent != null && (!Installed(target) || Version(target) != expectedCurrent))
                        throw new IOException("下载期间 VODKA 安装版本已改变，请重新选择版本。");
                    if (!Directory.Exists(target))
                        Directory.Move(stage, target);
                    else
                    {
                        if (!Installed(target) || File.Exists(Path.Combine(target, "bin", "larp.exe")))
                            throw new IOException("安装目录已被其他文件占用：" + target);
                        ApplyFiles(stage, target, backup);
                    }
                }
                return "VODKA " + tag;
            }
            finally
            {
                if (Directory.Exists(stage))
                    Directory.Delete(stage, true);
            }
        }

        static void CheckInstallPath(string root, string dest)
        {
            for (string path = dest; !string.Equals(path, root, StringComparison.OrdinalIgnoreCase); path = Path.GetDirectoryName(path)) {
                if (string.IsNullOrEmpty(path)) throw new InvalidDataException("安装路径超出运行时目录。");
                try { if ((File.GetAttributes(path) & FileAttributes.ReparsePoint) != 0)
                    throw new IOException("更新涉及链接，请检查：" + path); }
                catch (FileNotFoundException) { }
                catch (DirectoryNotFoundException) { }
            }
        }

        static void RetireReleaseFiles(string stage, string target, Stack<Action> undo)
        {
            var owned = new HashSet<string>(StringComparer.OrdinalIgnoreCase) {
                @"shader-replace\nvidia-od\191ecaed66eea3b1.compute.dxil",
                @"linux\run.sh", @"linux\setup.sh", @"linux\common.sh", @"linux\README.md"
            };
            using (var reader = new StreamReader(typeof(VodkaRuntime).Assembly.GetManifestResourceStream("VodkaShippedShaders"))) {
                string line;
                while ((line = reader.ReadLine()) != null) owned.Add(Path.Combine("shader-replace", line.Trim()));
            }
            string retired = Path.Combine(target, "release-backups", Guid.NewGuid().ToString("N"));
            foreach (string name in owned) {
                string path = Path.Combine(target, name);
                if (!File.Exists(path) || File.Exists(Path.Combine(stage, name))) continue;
                CheckInstallPath(target, path);
                string saved = Path.Combine(retired, name);
                CheckInstallPath(target, saved);
                Directory.CreateDirectory(Path.GetDirectoryName(saved));
                File.Move(path, saved);
                undo.Push(() => File.Move(saved, path));
            }
        }

        // Only replace payload files and retire known release shaders. Custom replacements stay active.
        static void ApplyFiles(string stage, string target, string backup)
        {
            var replaced = new Stack<Action>();
            Directory.CreateDirectory(backup);
            try
            {
                RetireReleaseFiles(stage, target, replaced);
                foreach (string file in Directory.GetFiles(stage, "*", SearchOption.AllDirectories))
                {
                    string name = file.Substring(stage.Length + 1);
                    string dest = Path.Combine(target, name);
                    CheckInstallPath(target, dest);
                    if (File.Exists(dest) &&
                        (InputProfile.PreserveOnUpdate(name, dest) || name.EndsWith(".ini", StringComparison.OrdinalIgnoreCase) ||
                         Regex.IsMatch(name, @"^(data|cache|logs|mods)[\\/]", RegexOptions.IgnoreCase))) continue;
                    string old = Path.Combine(backup, name);
                    if (File.Exists(dest))
                    {
                        Directory.CreateDirectory(Path.GetDirectoryName(old));
                        File.Replace(file, dest, old);
                        replaced.Push(() => File.Replace(old, dest, null));
                    }
                    else
                    {
                        Directory.CreateDirectory(Path.GetDirectoryName(dest));
                        File.Move(file, dest);
                        replaced.Push(() => File.Delete(dest));
                    }
                }
            }
            catch
            {
                while (replaced.Count > 0)
                    replaced.Pop()();
                Directory.Delete(backup, true);
                throw;
            }
            if (Directory.Exists(backup))
                Directory.Delete(backup, true);
        }
    }
}
