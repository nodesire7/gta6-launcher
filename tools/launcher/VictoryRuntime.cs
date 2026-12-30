// VIctory Bogdy (AMD) 引擎：直接下载、校验、解压上游引擎包，并准备启动所需的 PowerShell 7。
// 不再安装/启动上游的 VIctory-Bogdy-Launcher.exe："套娃"改为本启动器直接启动引擎。
using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Net;
using System.Text.RegularExpressions;
using System.Text;
using System.Web.Script.Serialization;

namespace LarpZhLauncher
{
    internal static class VictoryRuntime
    {
        public const string Repo = "victorybogdy.xyz/git/victory-bogdy/victory-bogdy";
        const string Releases = "https://" + Repo + "/releases/";
        // Published separately from the AMD engine. This is the upstream launch
        // contract supported here, not a version to advertise as an engine.
        const string SupportedLauncher = "2.11.0";
        // Cross-checked against both the Radicle README (rad:zAcnoYcDAjaT2pVwiEwrtdHZ2DRk,
        // b7ba3a7d7195aa2f3e1e736bebd2733ae3aec9e4) and the official SHA256SUMS.txt.
        const string PinnedTag = "v3.4.1";
        const string PinnedZip = "658af11608a08081d857fa0986de5eb59aca0ca368271a7c3b38da9e4c8495ac";
        const string PinnedExe = "92cd0d9e43ae2077f9f6e7936f51533f5defd2887576c01fb307438039e6d86f";
        const string Marker = ".gbt-victory-version";
        const string CatalogTag = "engine-catalog";
        const string PwshTag = "launcher-v1.7.2";
        const string PwshFolder = "PowerShell-7.7.1-win-x64";
        const string PwshArchiveSha = "d540e4f74293d43ae0b8d533d716af30297adf784bb547a46a739c906daf7207";
        const string PwshExeSha = "1d95a10b09d3d2de2afbd95b2094a7de1c4c7196381b73c4a47cb3338109861d";
        static readonly long[] PwshPartSizes = { 41943040L, 41943040L, 41943040L, 3160015L };
        const string EngineExe = "victory-amd.exe";
        const string PlayScript = @"scripts\PLAY_AMD.ps1";

        internal sealed class Engine
        {
            public string Tag, Name, Notes, ZipName, ZipSha, MinLauncher;
            public long ZipSize;
            public List<string> PartNames = new List<string>();
            public List<long> PartSizes = new List<long>();
            public List<string> PartShas = new List<string>();
        }

        // Keep the same proxy for resumed requests. Only append to a response
        // covering the exact remainder of this part, then check the full hash.
        static void DownloadWithRetry(string url, string file, int timeoutMs, Action<long, long> progress,
                                      long size = 0)
        {
            Exception last = null;
            for (int attempt = 0; attempt < 3; attempt++)
            {
                try
                {
                    long offset = size > 0 && File.Exists(file) ? new FileInfo(file).Length : 0;
                    if (offset >= size) offset = 0;
                    var request = NetworkProxy.Create(url);
                    request.Timeout = Math.Min(30000, timeoutMs);
                    request.ReadWriteTimeout = Math.Min(45000, timeoutMs);
                    request.AllowAutoRedirect = false;
                    if (offset > 0) request.AddRange(offset, size - 1);
                    using (var response = (HttpWebResponse)request.GetResponse())
                    {
                        if (response.StatusCode == HttpStatusCode.OK) offset = 0;
                        else if (response.StatusCode != HttpStatusCode.PartialContent || offset == 0 ||
                                 response.Headers["Content-Range"] != "bytes " + offset + "-" + (size - 1) + "/" + size)
                            throw new InvalidDataException("VIctory Bogdy 的服务器返回了错误的分卷范围");
                        long limit = size > 0 ? size : 2L << 20;
                        if (response.ContentLength > limit - offset)
                            throw new InvalidDataException("VIctory Bogdy 的下载文件过大");
                        using (var stream = response.GetResponseStream())
                        using (var output = new FileStream(file, offset > 0 ? FileMode.Append : FileMode.Create, FileAccess.Write, FileShare.None))
                        {
                            byte[] buffer = new byte[81920];
                            int read;
                            long done = offset;
                            while ((read = stream.Read(buffer, 0, buffer.Length)) > 0)
                            {
                                done += read;
                                if (done > limit) throw new InvalidDataException("VIctory Bogdy 的下载文件过大");
                                output.Write(buffer, 0, read);
                                if (progress != null) progress(done, size);
                            }
                            if ((size > 0 && done != size) || (response.ContentLength >= 0 && done != offset + response.ContentLength))
                                throw new IOException("VIctory Bogdy 分卷连接已中断");
                        }
                    }
                    return;
                }
                catch (WebException ex)
                {
                    if (ex.Response != null) ex.Response.Close();
                    last = ex;
                }
                catch (IOException ex) { last = ex; }
                if (attempt < 2) System.Threading.Thread.Sleep(500 * (attempt + 1));
            }
            throw new IOException("VIctory Bogdy 下载失败，请检查线路统一代理和网络连接。", last);
        }

        static string AssetUrl(string tag, string name)
        {
            return Releases + "download/" + tag + "/" + name;
        }

        static string FetchText(string url, int timeoutMs)
        {
            string temp = Path.Combine(Path.GetTempPath(), "gbt-victory-" + Guid.NewGuid().ToString("N"));
            try
            {
                DownloadWithRetry(url, temp, timeoutMs, null);
                return File.ReadAllText(temp, Encoding.UTF8);
            }
            finally { try { File.Delete(temp); } catch { } }
        }

        static Version ParseTag(string tag)
        {
            Version version;
            if (string.IsNullOrEmpty(tag) || !Regex.IsMatch(tag, @"\A[vV]?[0-9]+\.[0-9]+\.[0-9]+\z")) return null;
            return Version.TryParse(tag.TrimStart('v', 'V'), out version) ? version : null;
        }

        public static bool IsNewer(string tag, string currentVersion)
        {
            Version candidate = ParseTag(tag);
            Version current = ParseTag(currentVersion);
            return candidate != null && (string.IsNullOrEmpty(currentVersion) || (current != null && candidate > current));
        }

        static string Field(Dictionary<string, object> row, string name)
        {
            object value;
            return row != null && row.TryGetValue(name, out value) ? Convert.ToString(value) : "";
        }

        static bool HashValid(string value)
        {
            return value != null && Regex.IsMatch(value, @"\A[0-9a-fA-F]{64}\z");
        }

        static Engine ReadCatalog(string text)
        {
            var root = new JavaScriptSerializer().DeserializeObject(text) as Dictionary<string, object>;
            object entries;
            if (Field(root, "schema") != "1" || !root.TryGetValue("engines", out entries) || !(entries is object[]))
                throw new IOException("VIctory Bogdy 引擎目录格式异常");
            Engine best = null;
            Version bestVersion = null;
            foreach (object row in (object[])entries)
            {
                var item = row as Dictionary<string, object>;
                string tag = Field(item, "tag");
                Version version = ParseTag(tag);
                // Never mix launcher-v*, NVIDIA, Deluxe or prerelease packages into AMD.
                if (version == null || tag != "v" + version || version < ParseTag(PinnedTag) ||
                    (bestVersion != null && version <= bestVersion) || Field(item, "draft") == "True" ||
                    Field(item, "prerelease") == "True") continue;
                var engine = new Engine { Tag = tag, Name = Field(item, "name"), ZipName = Field(item, "zip_name"),
                    ZipSha = Field(item, "zip_sha256"), MinLauncher = Field(item, "min_launcher") };
                string expectedName = "victory-bogdy-" + tag + "-windows-x64-x86-64-v3.zip";
                if (engine.ZipName != expectedName) continue;
                if (!HashValid(engine.ZipSha) || (tag == PinnedTag && !engine.ZipSha.Equals(PinnedZip, StringComparison.OrdinalIgnoreCase)) ||
                    !long.TryParse(Field(item, "zip_size"), out engine.ZipSize) || engine.ZipSize <= 0 || engine.ZipSize > (1024L << 20))
                    throw new IOException("VIctory Bogdy 引擎大小或 SHA-256 与正式版不符");
                var notes = item.ContainsKey("notes") ? item["notes"] as Dictionary<string, object> : null;
                engine.Notes = Field(notes, "en");
                if (string.IsNullOrEmpty(engine.Notes)) engine.Notes = Field(notes, "es");
                if (tag == PinnedTag) engine.Notes = "适用 AMD Radeon RX 6000 及以上。修复 RX 7000 人物皮肤显示异常。首次启动重新准备图形，建议预留 12 GB 空间，可能需要约 25 分钟。使用独立的 Deluxe 存档和缓存，旧线路目录保留为备份。";
                object[] parts = item.ContainsKey("parts") ? item["parts"] as object[] : null;
                if (parts == null || parts.Length == 0 || parts.Length > 32)
                    throw new IOException("VIctory Bogdy 分卷列表异常");
                foreach (object partRow in parts)
                {
                    var part = partRow as Dictionary<string, object>;
                    string name = Field(part, "name"), sha = Field(part, "sha256");
                    long size;
                    if (name != expectedName + "." + (engine.PartNames.Count + 1).ToString("D3") || !HashValid(sha) ||
                        !long.TryParse(Field(part, "size"), out size) || size <= 0 || size > (128L << 20))
                        throw new IOException("VIctory Bogdy 分卷信息异常");
                    engine.PartNames.Add(name);
                    engine.PartSizes.Add(size);
                    engine.PartShas.Add(sha);
                }
                if (engine.PartSizes.Sum() != engine.ZipSize) throw new IOException("VIctory Bogdy 分卷总大小不匹配");
                best = engine;
                bestVersion = version;
            }
            if (best == null) throw new IOException("VIctory Bogdy 目录中未找到兼容的 AMD 正式版");
            Version minimum = ParseTag(best.MinLauncher);
            if (minimum == null || minimum > ParseTag(SupportedLauncher))
                throw new IOException("VIctory Bogdy 已更改启动要求，请先更新中文启动器。");
            return best;
        }

        public static Engine LatestEngine()
        {
            string temp = Path.Combine(Path.GetTempPath(), "gbt-victory-catalog-" + Guid.NewGuid().ToString("N") + ".json");
            try
            {
                DownloadWithRetry(AssetUrl(CatalogTag, "catalog.json"), temp, 30000, null);
                string shaText = FetchText(AssetUrl(CatalogTag, "catalog.json.sha256"), 30000);
                string[] fields = shaText.Split((char[])null, StringSplitOptions.RemoveEmptyEntries);
                if (fields.Length != 2 || fields[1] != "catalog.json" || !HashValid(fields[0]) ||
                    !Updater.Hash(temp).Equals(fields[0], StringComparison.OrdinalIgnoreCase))
                    throw new IOException("VIctory Bogdy 引擎目录 SHA-256 校验失败");
                return ReadCatalog(File.ReadAllText(temp, Encoding.UTF8));
            }
            finally { try { File.Delete(temp); } catch { } }
        }

        static void ExtractZip(string zip, string dest)
        {
            Directory.CreateDirectory(dest);
            string full = Path.GetFullPath(dest);
            if (!full.EndsWith(Path.DirectorySeparatorChar.ToString())) full += Path.DirectorySeparatorChar;
            using (ZipArchive archive = ZipFile.OpenRead(zip))
            {
                long unpacked = 0;
                foreach (ZipArchiveEntry entry in archive.Entries)
                {
                    if (string.IsNullOrEmpty(entry.Name)) continue;
                    if (entry.Length > (512L << 20) || (unpacked += entry.Length) > (2048L << 20) ||
                        entry.FullName.Contains(":") || Path.IsPathRooted(entry.FullName))
                        throw new IOException("压缩包包含异常文件");
                    string relative = entry.FullName.Replace('/', Path.DirectorySeparatorChar);
                    string target = Path.GetFullPath(Path.Combine(dest, relative));
                    if (!target.StartsWith(full, StringComparison.OrdinalIgnoreCase))
                        throw new IOException("压缩包路径异常：" + entry.FullName);
                    Directory.CreateDirectory(Path.GetDirectoryName(target));
                    entry.ExtractToFile(target, false);
                }
            }
        }

        static void CheckTarget(string root, Engine engine)
        {
            if (!Directory.Exists(root)) return;
            if ((File.GetAttributes(root) & FileAttributes.ReparsePoint) != 0)
                throw new IOException("VIctory Bogdy 安装目录不能是链接");
            string marker = Path.Combine(root, Marker);
            if (!File.Exists(marker))
            {
                if (Directory.EnumerateFileSystemEntries(root).Any() && !File.Exists(Path.Combine(root, EngineExe)))
                    throw new IOException("VIctory Bogdy 安装目录已有其他内容");
                return;
            }
            string current = File.ReadAllText(marker, Encoding.UTF8).Trim();
            if (ParseTag(current) == null || IsNewer(current, engine.Tag))
                throw new IOException("本地 VIctory Bogdy 版本较新或无法识别，已停止覆盖。");
        }

        static void VerifyEngine(string stage, Engine engine)
        {
            string exe = Path.Combine(stage, EngineExe);
            string script = Path.Combine(stage, PlayScript);
            if (!File.Exists(exe) || !File.Exists(script))
                throw new IOException("引擎包里缺少 victory-amd.exe 或 scripts\\PLAY_AMD.ps1");
            Updater.VerifyPe(exe);
            if (engine.Tag == PinnedTag &&
                (!Updater.Hash(exe).Equals(PinnedExe, StringComparison.OrdinalIgnoreCase) ||
                 !Updater.Hash(script).Equals("e25a871a637e914d9610aa70f09733c1f9178d348d48aedd2a9debbe727d85f6", StringComparison.OrdinalIgnoreCase)))
                throw new IOException("VIctory Bogdy 3.4.1 引擎或启动脚本校验失败");
            foreach (string required in new[] { @"scripts\default-settings.ini", @"scripts\first-settings.ps1",
                                                @"D3D12\D3D12Core.dll", "SDL3.dll", "deluxe.json" })
                if (!File.Exists(Path.Combine(stage, required))) throw new IOException("VIctory Bogdy 引擎包缺少 " + required);
        }

        static void Activate(string root, string staging, Engine engine)
        {
            CheckTarget(root, engine);
            File.WriteAllText(Path.Combine(staging, Marker), engine.Tag, new UTF8Encoding(false));
            File.WriteAllText(Path.Combine(staging, ".gbt-track"), "victory", new UTF8Encoding(false));
            if (!Directory.Exists(root)) { Directory.Move(staging, root); return; }

            // The native build regenerates its own programs and cache. Keep the
            // previous directory intact, including custom mods, with no DLL carryover.
            string backup = root + ".previous-" + Guid.NewGuid().ToString("N");
            try { Directory.Move(root, backup); }
            catch (Exception ex) { throw new IOException("请先退出游戏和 VIctory Bogdy 启动器。", ex); }
            try { Directory.Move(staging, root); }
            catch { Directory.Move(backup, root); throw; }
        }

        public static Engine Install(string root, Action<long, long> progress)
        {
            if (string.IsNullOrEmpty(root)) throw new IOException("找不到 Larp-Victory 安装位置");
            root = Path.GetFullPath(root).TrimEnd(Path.DirectorySeparatorChar);
            Directory.CreateDirectory(Path.GetDirectoryName(root));
            using (new FileStream(root + ".update-lock", FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.None, 1, FileOptions.DeleteOnClose))
            {
                Engine engine = LatestEngine();
                CheckTarget(root, engine);
                return InstallVerified(root, engine, progress);
            }
        }

        // Cache only complete engine parts. Original release filenames are also
        // accepted for manual imports; every hit is checked before concatenation.
        static string EngineCache()
        {
            try
            {
                string local = Environment.GetEnvironmentVariable("LOCALAPPDATA");
                if (string.IsNullOrEmpty(local) || !Path.IsPathRooted(local)) return null;
                string dir = Path.GetFullPath(Path.Combine(local, @"GBTGame\Launcher\runtime-cache\victory"));
                for (var ancestor = new DirectoryInfo(dir); ancestor != null; ancestor = ancestor.Parent)
                {
                    if (ancestor.Exists && (ancestor.Attributes & FileAttributes.ReparsePoint) != 0) return null;
                }
                return dir;
            }
            catch (ArgumentException) { return null; }
            catch (NotSupportedException) { return null; }
            catch (IOException) { return null; }
            catch (UnauthorizedAccessException) { return null; }
        }

        static bool VerifiedPart(string file, long size, string sha)
        {
            var entry = new FileInfo(file);
            return entry.Exists && (entry.Attributes & FileAttributes.ReparsePoint) == 0 &&
                entry.Length == size && Updater.Hash(file).Equals(sha, StringComparison.OrdinalIgnoreCase);
        }

        static bool CopyCachedPart(string dir, string name, string sha, long size, string dest, out bool fromCache)
        {
            fromCache = false;
            if (dir == null) return false;
            foreach (string filename in new[] { sha + ".verified", name })
            {
                try
                {
                    string file = Path.Combine(dir, filename);
                    var entry = new FileInfo(file);
                    if (!entry.Exists || entry.Length != size || (entry.Attributes & FileAttributes.ReparsePoint) != 0) continue;
                    File.Copy(file, dest, true);
                    if (VerifiedPart(dest, size, sha))
                    {
                        fromCache = filename != name;
                        return true;
                    }
                }
                catch (IOException) { }
                catch (UnauthorizedAccessException) { }
                // A corrupt local import is never a prefix for the network transfer.
                try { File.Delete(dest); } catch (IOException) { } catch (UnauthorizedAccessException) { }
            }
            return false;
        }

        static void CacheVerifiedPart(string dir, string source, string sha, long size)
        {
            if (dir == null) return;
            string temp = null;
            try
            {
                Directory.CreateDirectory(dir);
                string cache = Path.Combine(dir, sha + ".verified");
                bool replacing = File.Exists(cache);
                if (replacing && (File.GetAttributes(cache) & FileAttributes.ReparsePoint) != 0) return;
                temp = Path.Combine(dir, Guid.NewGuid().ToString("N") + ".tmp");
                File.Copy(source, temp);
                if (!VerifiedPart(temp, size, sha)) return;
                if (replacing) File.Replace(temp, cache, null);
                else File.Move(temp, cache);
            }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
            finally
            {
                if (temp != null)
                {
                    try { File.Delete(temp); } catch (IOException) { } catch (UnauthorizedAccessException) { }
                }
            }
        }

        static Engine InstallVerified(string root, Engine engine, Action<long, long> progress)
        {
            long total = engine.PartSizes.Sum();
            string cache = EngineCache();
            string work = Path.Combine(Path.GetTempPath(), "gbt-victory-" + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(work);
            try
            {
                string zip = Path.Combine(work, "engine.zip");
                long doneBase = 0;
                using (var output = new FileStream(zip, FileMode.Create, FileAccess.Write, FileShare.None))
                {
                    for (int i = 0; i < engine.PartNames.Count; i++)
                    {
                        string partFile = Path.Combine(work, "part" + i.ToString("D3"));
                        long expectedSize = engine.PartSizes[i];
                        long offset = doneBase;
                        string sha = engine.PartShas[i].ToLowerInvariant();
                        bool fromCache;
                        if (!CopyCachedPart(cache, engine.PartNames[i], sha, expectedSize, partFile, out fromCache))
                        {
                            DownloadWithRetry(AssetUrl(engine.Tag, engine.PartNames[i]), partFile, 180000,
                                delegate(long done, long partTotal) { if (progress != null) progress(offset + Math.Min(done, expectedSize), total); }, expectedSize);
                            if (!VerifiedPart(partFile, expectedSize, sha))
                                throw new IOException("分卷 SHA-256 或大小校验失败：" + engine.PartNames[i]);
                        }
                        if (!fromCache) CacheVerifiedPart(cache, partFile, sha, expectedSize);
                        using (var input = File.OpenRead(partFile)) input.CopyTo(output);
                        File.Delete(partFile);
                        doneBase += expectedSize;
                        if (progress != null) progress(doneBase, total);
                    }
                }
                long zipLength = new FileInfo(zip).Length;
                if (zipLength != engine.ZipSize)
                    throw new IOException("引擎包大小不符：" + zipLength + " / " + engine.ZipSize);
                if (!string.Equals(Updater.Hash(zip), engine.ZipSha, StringComparison.OrdinalIgnoreCase))
                    throw new IOException("引擎包 SHA-256 校验失败");

                string staging = root + ".install-" + Guid.NewGuid().ToString("N");
                try
                {
                    ExtractZip(zip, staging);
                    VerifyEngine(staging, engine);
                    Activate(root, staging, engine);
                }
                finally { if (Directory.Exists(staging)) { try { Directory.Delete(staging, true); } catch { } } }
                if (progress != null) progress(total, total);
                return engine;
            }
            finally { try { Directory.Delete(work, true); } catch { } }
        }

        static string PortableDir()
        {
            string local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            if (string.IsNullOrEmpty(local)) local = Environment.GetEnvironmentVariable("LOCALAPPDATA") ?? "";
            if (string.IsNullOrEmpty(local)) local = Path.GetTempPath();
            return Path.Combine(local, "GBTGame", "Launcher", "pwsh", PwshFolder);
        }

        static bool PortableOk(string dir)
        {
            string exe = Path.Combine(dir, "pwsh.exe");
            if (!File.Exists(exe)) return false;
            foreach (string name in new[] { "pwsh.dll", "hostfxr.dll", "pwsh.runtimeconfig.json" })
                if (!File.Exists(Path.Combine(dir, name))) return false;
            return true;
        }

        /// <summary>系统里有无 PowerShell 7（PATH、常见安装位置或本启动器下载的便携版）。</summary>
        public static string FindPwsh()
        {
            string portableDir = PortableDir();
            if (Environment.GetEnvironmentVariable("GBT_DEBUG_PWSH") == "1")
                Console.Error.WriteLine("pwsh lookup: portable=" + portableDir + " ok=" + PortableOk(portableDir) + " local=" + Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData));
            if (PortableOk(portableDir)) return Path.Combine(portableDir, "pwsh.exe");
            var candidates = new List<string>();
            string path = Environment.GetEnvironmentVariable("PATH") ?? "";
            foreach (string entry in path.Split(';'))
            {
                if (string.IsNullOrWhiteSpace(entry)) continue;
                try { candidates.Add(Path.Combine(entry.Trim().Trim('"'), "pwsh.exe")); } catch { }
            }
            string local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            if (!string.IsNullOrEmpty(local))
            {
                candidates.Add(Path.Combine(local, @"Programs\PowerShell\7\pwsh.exe"));
                candidates.Add(Path.Combine(local, @"Microsoft\PowerShell\7\pwsh.exe"));
                candidates.Add(Path.Combine(local, @"Microsoft\WindowsApps\pwsh.exe"));
            }
            string programFiles = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
            if (!string.IsNullOrEmpty(programFiles)) candidates.Add(Path.Combine(programFiles, @"PowerShell\7\pwsh.exe"));
            string programFilesX86 = Environment.GetEnvironmentVariable("ProgramFiles(x86)") ?? "";
            if (!string.IsNullOrEmpty(programFilesX86)) candidates.Add(Path.Combine(programFilesX86, @"PowerShell\7\pwsh.exe"));
            foreach (string candidate in candidates)
            {
                try { if (File.Exists(candidate)) return candidate; } catch { }
            }
            return null;
        }

        /// <summary>找到 PowerShell 7；找不到时从上游同一发行版下载便携版（4 分卷、带 SHA-256 校验）。</summary>
        public static string EnsurePwsh(Action<long, long> progress)
        {
            string found = FindPwsh();
            if (found != null) return found;
            string finalDir = PortableDir();
            string work = Path.Combine(Path.GetTempPath(), "gbt-pwsh-" + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(work);
            long total = PwshPartSizes.Sum();
            string staging = null;
            try
            {
                string zip = Path.Combine(work, "pwsh.zip");
                long doneBase = 0;
                using (var output = new FileStream(zip, FileMode.Create, FileAccess.Write, FileShare.None))
                {
                    for (int i = 0; i < PwshPartSizes.Length; i++)
                    {
                        string partFile = Path.Combine(work, "part" + i.ToString("D3"));
                        long expectedSize = PwshPartSizes[i];
                        long offset = doneBase;
                        long expected = expectedSize;
                        string name = PwshFolder + ".zip." + (i + 1).ToString("D3");
                        DownloadWithRetry(AssetUrl(PwshTag, name), partFile, 180000,
                            delegate(long done, long partTotal) { if (progress != null) progress(offset + Math.Min(done, expected), total); }, expectedSize);
                        long got = new FileInfo(partFile).Length;
                        if (got != expectedSize) throw new IOException("PowerShell 7 分卷不完整：" + name + "（" + got + "/" + expectedSize + "）");
                        using (var input = File.OpenRead(partFile)) input.CopyTo(output);
                        File.Delete(partFile);
                        doneBase += expectedSize;
                        if (progress != null) progress(doneBase, total);
                    }
                }
                if (!string.Equals(Updater.Hash(zip), PwshArchiveSha, StringComparison.OrdinalIgnoreCase))
                    throw new IOException("PowerShell 7 压缩包 SHA-256 校验失败");
                // Extract beside the final folder so Directory.Move never crosses volumes
                // (TEMP may sit on another drive).
                string baseDir = Path.GetDirectoryName(finalDir);
                Directory.CreateDirectory(baseDir);
                staging = Path.Combine(baseDir, ".new-" + Guid.NewGuid().ToString("N"));
                ExtractZip(zip, staging);
                string exe = Path.Combine(staging, "pwsh.exe");
                if (!File.Exists(exe)) throw new IOException("PowerShell 7 压缩包缺少 pwsh.exe");
                if (!string.Equals(Updater.Hash(exe), PwshExeSha, StringComparison.OrdinalIgnoreCase))
                    throw new IOException("PowerShell 7 的 pwsh.exe SHA-256 校验失败");
                foreach (string required in new[] { "pwsh.dll", "hostfxr.dll", "pwsh.runtimeconfig.json" })
                    if (!File.Exists(Path.Combine(staging, required))) throw new IOException("PowerShell 7 解压不完整（缺少 " + required + "）");
                if (Directory.Exists(finalDir))
                {
                    string backup = finalDir + ".old-" + Guid.NewGuid().ToString("N");
                    try { Directory.Move(finalDir, backup); }
                    catch (Exception ex) { throw new IOException("无法替换便携版 PowerShell 7", ex); }
                    try { Directory.Move(staging, finalDir); }
                    catch { try { Directory.Move(backup, finalDir); } catch { } throw; }
                    try { Directory.Delete(backup, true); } catch { }
                }
                else Directory.Move(staging, finalDir);
                if (progress != null) progress(total, total);
                return Path.Combine(finalDir, "pwsh.exe");
            }
            finally
            {
                try { Directory.Delete(work, true); } catch { }
                if (!string.IsNullOrEmpty(staging) && Directory.Exists(staging)) { try { Directory.Delete(staging, true); } catch { } }
            }
        }
    }
}
