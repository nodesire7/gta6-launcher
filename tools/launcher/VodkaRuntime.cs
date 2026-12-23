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
        public const string Repo = "skuza-oss/vodka";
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
            return Regex.IsMatch(tag ?? "", @"^v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$");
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

        static UpstreamRelease ParseRelease(Dictionary<string, object> json)
        {
            string tag = Convert.ToString(json["tag_name"]);
            string page = "https://github.com/" + Repo + "/releases/";
            if (!ValidTag(tag) || Convert.ToBoolean(json["draft"]) || Convert.ToBoolean(json["prerelease"]) ||
                Convert.ToString(json["html_url"]) != page + "tag/" + tag)
                throw new InvalidDataException("无效的 VODKA 正式发行记录");
            var assets = ((System.Collections.IEnumerable)json["assets"]).Cast<Dictionary<string,object>>().ToList();
            var asset = assets.Single(a => string.Equals(Convert.ToString(a["name"]), Asset, StringComparison.OrdinalIgnoreCase));
            string url = page + "download/" + tag + "/" + Asset;
            string digest = Convert.ToString(asset["digest"]);
            long size = Convert.ToInt64(asset["size"]);
            if (Convert.ToString(asset["name"]) != Asset || Convert.ToString(asset["browser_download_url"]) != url ||
                !Regex.IsMatch(digest, @"^sha256:[0-9a-fA-F]{64}$") || size <= 0 || size > (256L << 20))
                throw new InvalidDataException("VODKA 下载地址、大小或 SHA256 无效");
            return new UpstreamRelease { Repo = Repo, Tag = tag, Stable = true, Title = Convert.ToString(json["name"]),
                Notes = json.ContainsKey("body") ? Convert.ToString(json["body"]) : "", DirectAssetUrl = url,
                Digest = digest.Substring(7), AssetName = Asset, AssetSize = size };
        }

        public static List<UpstreamRelease> Previous(string current)
        {
            if (PairedVersion(current) == null) throw new IOException("无法识别当前 VODKA 正式版，无法选择旧版本。");
            string proxy = Paths.ReadConfig("github_proxy") ?? "";
            Exception last = null;
            var prefixes = new[] { proxy, "", "https://gh-proxy.com/" }.Concat(Updater.Endpoints(proxy).Select(r => r.Prefix)).Distinct();
            foreach (string prefix in prefixes)
            {
                try
                {
                    string json = Updater.GetText(prefix + "https://api.github.com/repos/" + Repo + "/releases?per_page=100", 6000);
                    var records = new JavaScriptSerializer().Deserialize<List<Dictionary<string, object>>>(json);
                    var releases = new SortedDictionary<System.Version, UpstreamRelease>();
                    foreach (var record in records)
                    {
                        if (!IsPrevious(current, Convert.ToString(record["tag_name"]))) continue;
                        UpstreamRelease release;
                        try { release = ParseRelease(record); }
                        catch (InvalidDataException) { continue; }
                        catch (InvalidOperationException) { continue; }
                        catch (KeyNotFoundException) { continue; }
                        releases[PairedVersion(release.Tag)] = release;
                    }
                    return releases.Values.Reverse().ToList();
                }
                catch (Exception ex) { last = ex; }
            }
            throw new IOException("无法获取 VODKA 旧版本，请检查更新代理后重试。", last);
        }

        public static UpstreamRelease Latest(Endpoint preferred, int timeout, string requestedTag = null)
        {
            if (requestedTag != null && !ValidTag(requestedTag)) throw new IOException("无效的 VODKA 版本号");
            string api = "https://api.github.com/repos/" + Repo + "/releases/" +
                         (requestedTag == null ? "latest" : "tags/" + requestedTag);
            Exception last = null;
            string custom = Paths.ReadConfig("github_proxy") ?? "";
            var prefixes = new[] { preferred == null ? custom : preferred.Prefix, "" }
                               .Concat(Updater.Endpoints(custom).Select(r => r.Prefix)).Distinct();
            var clock = System.Diagnostics.Stopwatch.StartNew();
            int budget = timeout;
            timeout = Math.Min(timeout, 3500);
            foreach (string prefix in prefixes)
            {
                if (clock.ElapsedMilliseconds >= budget) break;
                try
                {
                    var json = new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(
                        Updater.GetText(prefix + api, timeout));
                    var release = ParseRelease(json);
                    if (requestedTag != null && requestedTag != release.Tag)
                        throw new IOException("无法识别 VODKA 版本");
                    return release;
                }
                catch (Exception ex)
                {
                    last = ex;
                }
                try
                {
                    string baseUrl = "https://github.com/" + Repo + "/releases/";
                    string page = "";
                    string tag = requestedTag;
                    if (tag == null) {
                        page = Updater.GetText(prefix + baseUrl + "latest", timeout);
                        Match tagMatch = Regex.Match(page, @"/skuza-oss/vodka/releases/expanded_assets/(v[0-9][\w.-]*)");
                        tag = tagMatch.Groups[1].Value;
                        if (!ValidTag(tag)) throw new IOException("无法读取正式发行标签");
                    }
                    string html = Updater.GetText(prefix + baseUrl + "expanded_assets/" + tag, timeout);
                    string path = "/" + Repo + "/releases/download/" + tag + "/" + Asset;
                    foreach (Match row in Regex.Matches(html, @"<li\b[^>]*>.*?</li>", RegexOptions.Singleline))
                    {
                        if (!row.Value.Contains("href=\"" + path + "\""))
                            continue;
                        Match hash = Regex.Match(row.Value, @"sha256:([0-9a-fA-F]{64})\b");
                        if (!hash.Success)
                            throw new IOException("发行文件缺少 SHA256");
                        Match title = Regex.Match(page, "property=\"og:title\" content=\"Release ([^\"]+?) ·");
                        return new UpstreamRelease { Repo = Repo,
                                                     Tag = tag,
                                                     Stable = true,
                                                     AssetName = Asset,
                                                     Notes = page.Length > 0 ? Updater.NotesFromPage(page) : Updater.ReleaseNotes(Repo, tag, prefix),
                                                     Title = title.Success
                                                                 ? WebUtility.HtmlDecode(title.Groups[1].Value)
                                                                 : "VODKA " + tag,
                                                     DirectAssetUrl = "https://github.com" + path,
                                                     Digest = hash.Groups[1].Value };
                    }
                    throw new IOException("上游没有发布 " + Asset);
                }
                catch (Exception ex)
                {
                    last = ex;
                }
            }
            throw new IOException("无法读取 VODKA 正式发行版", last);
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

        // Some GitHub proxies close long transfers early. Resume at the last byte written,
        // validate Content-Range before appending, and hash the completed file before extraction.
        static void DownloadPackage(UpstreamRelease release, string path, Action<long, long> progress)
        {
            long size = release.AssetSize;
            Exception last = null;
            using (var output = File.Create(path))
            {
                foreach (var route in Updater.Routes())
                {
                    int failures = 0;
                    while (size == 0 || output.Position < size)
                    {
                        long start = output.Position;
                        long end = size == 0 ? 0 : Math.Min(start + 1024 * 1024 - 1, size - 1);
                        try
                        {
                            var request = (HttpWebRequest)WebRequest.Create(route.Prefix + release.UpdateUrl);
                            request.UserAgent = "larp-launcher/" + AppInfo.Version;
                            request.Timeout = 40000;
                            request.ReadWriteTimeout = 45000;
                            request.AddRange(start, end);
                            FastGithubAcceleration.Apply(request);
                            using (var response = (HttpWebResponse)request.GetResponse()) using (
                                var stream = response.GetResponseStream())
                            {
                                if (response.StatusCode == HttpStatusCode.OK)
                                {
                                    if (size == 0 && response.ContentLength > 0)
                                        size = response.ContentLength;
                                    if (size == 0)
                                        throw new IOException("无法读取下载大小");
                                    if (response.ContentLength >= 0 && response.ContentLength != size)
                                        throw new IOException("下载源返回的文件大小错误");
                                    output.SetLength(0);
                                    end = size - 1;
                                }
                                else
                                {
                                    if (size == 0)
                                    {
                                        string header = response.Headers["Content-Range"] ?? "";
                                        Match total = Regex.Match(header, @"^bytes 0-0/(\d+)$");
                                        if (!total.Success || !long.TryParse(total.Groups[1].Value, out size) ||
                                            size <= 0)
                                            throw new IOException("下载源未提供文件大小");
                                    }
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
                    if (size <= 0 || output.Position != size)
                        continue;
                    output.Flush();
                    output.Position = 0;
                    using (var sha = System.Security.Cryptography.SHA256.Create())
                    {
                        string actual = BitConverter.ToString(sha.ComputeHash(output)).Replace("-", "");
                        if (string.Equals(actual, release.Digest, StringComparison.OrdinalIgnoreCase))
                            return;
                    }
                    last = new IOException("VODKA 发行包 SHA256 校验失败");
                    output.SetLength(0);
                }
            }
            throw new IOException("VODKA 下载失败：" + (last == null ? "没有可用的下载源" : last.Message), last);
        }

        public static string Install(string target, UpstreamRelease release, Action<long, long> progress, string expectedCurrent = null)
        {
            if (string.IsNullOrEmpty(target))
                throw new IOException("找不到 VODKA 安装目录");
            string temp = Path.Combine(Path.GetTempPath(), Guid.NewGuid().ToString("N") + ".zip");
            try
            {
                DownloadPackage(release, temp, progress);
                return InstallArchive(target, temp, release.Tag, expectedCurrent);
            }
            finally
            {
                if (File.Exists(temp))
                    File.Delete(temp);
            }
        }

        static string BuildStamp(string path)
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
