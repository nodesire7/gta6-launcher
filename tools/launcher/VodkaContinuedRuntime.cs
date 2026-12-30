using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Net;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;

namespace LarpZhLauncher
{
    // Vodka Continued is a maintained fork of VODKA with its own release names
    // and a new executable name. Only its stable, non-prerelease releases are
    // admitted: beta/rc/test tags are never offered or used for installation.
    internal static class VodkaContinuedRuntime
    {
        public const string Id = "vodka-continued";
        public const string Repo = "git.gtahub.st/ClemEsBot1/vodka-continued";
        const string BaseUrl = "https://git.gtahub.st/ClemEsBot1/vodka-continued/";
        const string ApiUrl = "https://git.gtahub.st/api/v1/repos/ClemEsBot1/vodka-continued/releases?limit=100";
        const string Checksums = "SHA256SUMS.txt";
        public const string Asset = "vodka-continued-win64.zip";
        public const string Exe = "vodka-continued.exe";
        const string LauncherExe = "vodka-continued-launcher.exe";
        const string TagFile = ".gbt-vodka-continued-version";

        public static bool Installed(string root)
        {
            return !string.IsNullOrEmpty(root) &&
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
                        // The Beta releases use "1.1.4 Beta 3" in the changelog and
                        // "1.1.4-beta.3" on the server. Never pair a beta with a stable overlay.
                        var heading = Regex.Match(line, @"^##\s+\[?v?([0-9]+\.[0-9]+\.[0-9]+)(?:(?:\s+Beta\s+|-beta\.)([0-9]+))?(?=[\]\s]|$)", RegexOptions.IgnoreCase);
                        if (heading.Success) return "v" + heading.Groups[1].Value +
                            (heading.Groups[2].Success ? "-beta." + heading.Groups[2].Value : "");
                    }
                }
            } catch (IOException) { } catch (UnauthorizedAccessException) { }
            try {
                string marker = Path.Combine(root, TagFile);
                if (File.Exists(marker)) {
                    string tag = File.ReadAllText(marker).Trim();
                    if (ValidTag(tag)) return tag;
                }
            } catch (IOException) { } catch (UnauthorizedAccessException) { }
            return "";
        }

        internal static bool ValidTag(string tag)
        {
            return Regex.IsMatch(tag ?? "", @"\Av[0-9]+\.[0-9]+\.[0-9]+\z");
        }

        static System.Version StableVersion(string rawTag)
        {
            Match match = Regex.Match(rawTag ?? "", @"\Avodka-continued-([0-9]+)\.([0-9]+)\.([0-9]+)\z");
            if (!match.Success) return null;
            int major, minor, patch;
            if (!int.TryParse(match.Groups[1].Value, out major) || !int.TryParse(match.Groups[2].Value, out minor)
                || !int.TryParse(match.Groups[3].Value, out patch)) return null;
            return new System.Version(major, minor, patch);
        }

        static string DigestFor(UpstreamRelease release)
        {
            string rawTag = "vodka-continued-" + release.Tag.TrimStart('v');
            string manifest = null;
            Exception last = null;
            for (int attempt = 0; attempt < 3 && manifest == null; attempt++)
            {
                try { manifest = Updater.GetText(BaseUrl + "releases/download/" + rawTag + "/" + Checksums, 20000); }
                catch (Exception ex) { last = ex; System.Threading.Thread.Sleep(300); }
            }
            if (manifest == null) throw new IOException("无法读取 Vodka Continued 校验清单", last);
            var matches = Regex.Matches((manifest ?? "").TrimStart('\uFEFF'), @"(?m)^([a-fA-F0-9]{64})[ \t]+\*?vodka-continued-win64\.zip[ \t]*\r?$");
            if (matches.Count != 1) throw new InvalidDataException("Vodka Continued 校验项缺失或重复");
            return matches[0].Groups[1].Value.ToLowerInvariant();
        }

        static UpstreamRelease ParseStableRelease(Dictionary<string, object> json, System.Version number)
        {
            string rawTag = Convert.ToString(json["tag_name"]);
            if (!json.ContainsKey("draft") || !object.Equals(json["draft"], false) ||
                !json.ContainsKey("prerelease") || !object.Equals(json["prerelease"], false)) return null;
            System.Version actual;
            if (!System.Version.TryParse(rawTag.Substring("vodka-continued-".Length), out actual) || actual != number) return null;
            if (Convert.ToString(json.ContainsKey("html_url") ? json["html_url"] : "") != BaseUrl + "releases/tag/" + rawTag) return null;
            var assets = json["assets"] as object[];
            if (assets == null) return null;
            long zipSize = 0;
            int zip = 0, sums = 0;
            foreach (object entry in assets) {
                var asset = entry as Dictionary<string, object>;
                if (asset == null) continue;
                string name = Convert.ToString(asset["name"]);
                if (name == Asset) { zip++; zipSize = Convert.ToInt64(asset["size"]); }
                if (name == Checksums) sums++;
            }
            if (zip != 1 || sums != 1 || zipSize <= 0 || zipSize > (256L << 20)) throw new InvalidDataException("Vodka Continued 发行包附件无效");
            string releaseBase = BaseUrl + "releases/download/" + rawTag + "/";
            var release = new UpstreamRelease {
                Repo = Repo, Tag = "v" + number, Stable = true,
                Title = json.ContainsKey("name") ? Convert.ToString(json["name"]) : rawTag,
                Notes = json.ContainsKey("body") ? Convert.ToString(json["body"]) : "",
                HostBase = BaseUrl + "releases/", PageUrl = BaseUrl + "releases/tag/" + rawTag,
                DirectAssetUrl = releaseBase + Asset, AssetName = Asset, AssetSize = zipSize
            };
            release.AllAssets.Add(Asset);
            release.AllAssets.Add(Checksums);
            return release;
        }

        // Returns the greatest stable release whose tag is exactly
        // vodka-continued-MAJOR.MINOR.PATCH and whose API prerelease flag is false.
        public static UpstreamRelease LatestStable(int timeout)
        {
            string json = Updater.GetText(ApiUrl, timeout);
            var records = new JavaScriptSerializer { MaxJsonLength = int.MaxValue }.DeserializeObject(json) as object[];
            if (records == null) throw new IOException("Vodka Continued 发行版响应异常");
            UpstreamRelease best = null;
            System.Version bestVersion = null;
            foreach (object row in records) {
                var record = row as Dictionary<string, object>;
                if (record == null) continue;
                string rawTag = Convert.ToString(record["tag_name"]);
                System.Version number = StableVersion(rawTag);
                if (number == null) continue;
                if (bestVersion != null && number <= bestVersion) continue;
                var release = ParseStableRelease(record, number);
                if (release == null) continue;
                best = release; bestVersion = number;
            }
            if (best == null) throw new IOException("没有找到 Vodka Continued 的非测试稳定版本");
            // Only read the checksum for the winner. A transient network error must
            // never make us silently offer an older version instead.
            best.Digest = DigestFor(best);
            return best;
        }

        static void DownloadPackage(UpstreamRelease release, string path, Action<long, long> progress)
        {
            if (!ValidTag(release.Tag) || release.AssetSize <= 0 || release.AssetSize > (256L << 20))
                throw new InvalidDataException("Vodka Continued 正式发行记录无效");
            Updater.Download(new Endpoint { Prefix = "" }, release.UpdateUrl, path, 600000, progress);
            if (new FileInfo(path).Length != release.AssetSize || string.IsNullOrEmpty(release.Digest)
                || !string.Equals(Updater.Hash(path), release.Digest, StringComparison.OrdinalIgnoreCase))
                throw new IOException("Vodka Continued 发行包 SHA256 校验失败");
        }

        public static string Install(string target, UpstreamRelease release, Action<long, long> progress, string expectedCurrent = null)
        {
            if (string.IsNullOrEmpty(target)) throw new IOException("找不到 Vodka Continued 安装目录");
            string temp = Path.Combine(Path.GetTempPath(), Guid.NewGuid().ToString("N") + ".zip");
            try
            {
                DownloadPackage(release, temp, progress);
                return InstallStaged(target, temp, release.Tag, expectedCurrent, false, progress);
            }
            finally { if (File.Exists(temp)) File.Delete(temp); }
        }

        const long MaxCoreSize = 128L << 20;

        // Keep the verified handle open through extraction. Cache entries and
        // files in another route may be in use or untrusted.
        static FileStream OpenVerifiedCoreFile(string path, string digest, string root = null)
        {
            if (!File.Exists(path)) return null;
            try
            {
                CheckInstallPath(root ?? Path.GetPathRoot(path), path);
                FileStream stream = File.OpenRead(path);
                bool verified = false;
                try
                {
                    if (stream.Length <= 0 || stream.Length > MaxCoreSize) return null;
                    using (var sha = System.Security.Cryptography.SHA256.Create())
                    {
                        string actual = BitConverter.ToString(sha.ComputeHash(stream)).Replace("-", "");
                        if (!string.Equals(actual, digest, StringComparison.OrdinalIgnoreCase)) return null;
                    }
                    stream.Position = 0;
                    verified = true;
                    return stream;
                }
                finally { if (!verified) stream.Dispose(); }
            }
            catch (IOException) { return null; }
            catch (UnauthorizedAccessException) { return null; }
        }

        static string CoreCachePath(string digest)
        {
            try
            {
                string local = Environment.GetEnvironmentVariable("LOCALAPPDATA");
                if (string.IsNullOrEmpty(local) || !Path.IsPathRooted(local)) return null;
                string path = Path.GetFullPath(Path.Combine(local, @"GBTGame\Launcher\runtime-cache", digest.ToLowerInvariant() + ".zip"));
                CheckInstallPath(Path.GetPathRoot(path), path);
                return path;
            }
            catch (IOException) { return null; }
            catch (UnauthorizedAccessException) { return null; }
            catch (ArgumentException) { return null; }
            catch (NotSupportedException) { return null; }
        }

        static void PublishCoreCache(string cache, FileStream source)
        {
            if (cache == null || File.Exists(cache)) return;
            // Publish only complete archives, even across volumes. Never replace
            // a preexisting file (including an invalid cache or another writer).
            try
            {
                CheckInstallPath(Path.GetPathRoot(cache), cache);
                string dir = Path.GetDirectoryName(cache);
                Directory.CreateDirectory(dir);
                string temp = Path.Combine(dir, Guid.NewGuid().ToString("N") + ".part");
                source.Position = 0;
                var output = new FileStream(temp, FileMode.CreateNew, FileAccess.Write, FileShare.None);
                try
                {
                    using (output) { source.CopyTo(output); }
                    File.Move(temp, cache);
                }
                finally { if (File.Exists(temp)) File.Delete(temp); }
            }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
        }

        static bool TransientCoreFailure(Exception ex)
        {
            var web = ex as WebException;
            if (web != null)
            {
                var response = web.Response as HttpWebResponse;
                if (response != null)
                {
                    int code = (int)response.StatusCode;
                    response.Close();
                    return code == 408 || code == 429 || code == 500 || code == 502 || code == 503 || code == 504;
                }
                switch (web.Status)
                {
                    case WebExceptionStatus.Timeout:
                    case WebExceptionStatus.ConnectFailure:
                    case WebExceptionStatus.NameResolutionFailure:
                    case WebExceptionStatus.ConnectionClosed:
                    case WebExceptionStatus.KeepAliveFailure:
                    case WebExceptionStatus.ReceiveFailure:
                    case WebExceptionStatus.SendFailure:
                    case WebExceptionStatus.SecureChannelFailure:
                        return true;
                    default: return false;
                }
            }
            // Updater.Download reports a clean EOF before Content-Length this way.
            if (ex is IOException && ex.Message.StartsWith("下载不完整", StringComparison.Ordinal)) return true;
            return ex is System.Net.Sockets.SocketException ||
                (ex.InnerException != null && TransientCoreFailure(ex.InnerException));
        }

        static void DownloadCore(string url, string package)
        {
            for (int attempt = 0; ; attempt++)
            {
                try
                {
                    Updater.Download(new Endpoint { Prefix = "" }, url, package, 120000, delegate(long done, long total)
                    {
                        if (done > MaxCoreSize || total > MaxCoreSize)
                            throw new InvalidDataException("Direct3D 12 Agility SDK 下载超出大小限制。");
                    });
                    return;
                }
                catch (Exception ex)
                {
                    if (!TransientCoreFailure(ex) || attempt >= 2) throw;
                    System.Threading.Thread.Sleep(attempt == 0 ? 350 : 1500);
                }
            }
        }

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
                using (var source = OpenVerifiedCoreFile(file, coreHash.Groups[1].Value, baseDir))
                {
                    if (source == null) continue;
                    using (var output = new FileStream(dest, FileMode.CreateNew, FileAccess.Write))
                        source.CopyTo(output);
                    return;
                }
            }

            string digest = archiveHash.Groups[1].Value;
            string cache = CoreCachePath(digest);
            string package = null;
            try
            {
                var source = OpenVerifiedCoreFile(cache, digest);
                if (source == null)
                {
                    package = Path.Combine(stage, Guid.NewGuid().ToString("N") + ".nupkg");
                    DownloadCore(url.Groups[1].Value, package);
                    source = OpenVerifiedCoreFile(package, digest, stage);
                    if (source == null) throw new IOException("Direct3D 12 Agility SDK 压缩包 SHA256 校验失败。");
                }
                using (source)
                {
                    using (var zip = new ZipArchive(source, ZipArchiveMode.Read, true))
                    {
                        var core = zip.GetEntry("build/native/bin/x64/D3D12Core.dll");
                        if (core == null || core.Length <= 0 || core.Length > MaxCoreSize)
                            throw new InvalidDataException("Direct3D 12 Agility SDK 缺少有效的 x64 D3D12Core.dll。");
                        core.ExtractToFile(dest);
                        if (!string.Equals(Updater.Hash(dest), coreHash.Groups[1].Value, StringComparison.OrdinalIgnoreCase))
                            throw new InvalidDataException("D3D12Core.dll SHA256 校验失败。");
                        foreach (string name in new[] { "LICENSE.txt", "LICENSE-CODE.txt" })
                        {
                            var license = zip.GetEntry(name);
                            if (license != null && license.Length <= (1L << 20))
                                license.ExtractToFile(Path.Combine(stage, "D3D12", name));
                        }
                    }
                    if (package != null) PublishCoreCache(cache, source);
                }
            }
            finally { if (package != null && File.Exists(package)) File.Delete(package); }
        }

        internal static string BuildStamp(string path)
        {
            if (new FileInfo(path).Length > (128L << 20)) throw new InvalidDataException("VODKA 运行文件过大。");
            var buildIds = Regex.Matches(Encoding.ASCII.GetString(File.ReadAllBytes(path)), "VODKA-BUILD-ID:([A-Fa-f0-9]{12}-[0-9]{14});")
                .Cast<Match>().Select(m => m.Groups[1].Value).Distinct().ToArray();
            if (buildIds.Length != 1) throw new InvalidDataException("VODKA 发行文件的构建编号缺失或不一致。");
            return buildIds[0];
        }

        static readonly string[] NativeFiles = {
            "vodka-native.exe", "hustler.exe", "hustler_game.dll", "shadermaker.exe", "packtool.exe",
            "README.md", "NOTICE.md", "CREDITS.md", "THIRD-PARTY-LICENSES.txt"
        };

        static void Unpack(string zipFile, string stage)
        {
            var allowed = new Regex(@"\A(?:vodka-continued(?:-launcher)?\.exe|LICENSE|(?:README|CHANGELOG)\.md|scripts/get-runtimes\.ps1|" +
                @"linux/(?:common\.sh|run\.sh|setup\.sh|README\.md)|licenses/(?:Archivo-OFL|Outfit-OFL|NIS-LICENSE|D3D12MA-(?:LICENSE|NOTICES)|VI-Ultrawide-CREDITS)\.txt|" +
                @"shader-replace/(?:[0-9a-f]{16}\.(?:compute|pixel|vertex|mesh)\.(?:dxil|interface|views|cbvs|srvs|tsrvs|tuavs)|nvidia-od/191ecaed66eea3b1\.compute\.dxil))\z");
            using (var zip = ZipFile.OpenRead(zipFile)) {
                long total = 0;
                foreach (var entry in zip.Entries) {
                    string name = entry.FullName.Replace('\\', '/');
                    bool native = name.StartsWith("native/", StringComparison.Ordinal) &&
                        NativeFiles.Contains(name.Substring("native/".Length), StringComparer.Ordinal);
                    if (!native && !allowed.IsMatch(name)) continue;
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
                    throw new InvalidDataException("发行包缺少 vodka-continued.exe 或替换着色器");
                Updater.VerifyPe(Path.Combine(stage, Exe));
                // Initial installs and upgrades both require the official binary pair.
                string gui = Path.Combine(stage, LauncherExe);
                Updater.VerifyPe(gui);
                var file = System.Diagnostics.FileVersionInfo.GetVersionInfo(gui);
                var version = new System.Version(file.FileMajorPart, file.FileMinorPart, file.FileBuildPart);
                if (tag != "v" + version || file.FilePrivatePart != 0 || BuildStamp(gui) != BuildStamp(Path.Combine(stage, Exe)))
                    throw new InvalidDataException("发行包的启动器版本或构建编号与所选 Vodka Continued 版本不匹配。");
                string native = Path.Combine(stage, "native");
                if (Directory.Exists(native) || version >= new System.Version(1, 1, 4))
                {
                    foreach (var name in NativeFiles)
                    {
                        var member = new FileInfo(Path.Combine(native, name));
                        if (!member.Exists || member.Length == 0) throw new InvalidDataException("Native 目录缺少 " + name);
                        if (member.Extension == ".exe" || member.Extension == ".dll") Updater.VerifyPe(member.FullName);
                    }
                }
                PrepareCore(stage, target);
                File.WriteAllText(Path.Combine(stage, TagFile), tag);
                File.WriteAllText(Path.Combine(stage, ".gbt-track"), Id);
                // The Chinese companion is resolved separately by its exact official hash.
                if (Version(stage) != tag) throw new InvalidDataException("Vodka Continued 版本与所选发行版不符。");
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
                return "Vodka Continued " + tag;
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
