// VIctory Bogdy (AMD) 引擎：直接下载、校验、解压上游引擎包，并准备启动所需的 PowerShell 7。
// 不再安装/启动上游的 VIctory-Bogdy-Launcher.exe："套娃"改为本启动器直接启动引擎。
using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Text;
using System.Web.Script.Serialization;

namespace LarpZhLauncher
{
    internal static class VictoryRuntime
    {
        public const string Repo = "git.victorybogdy.com/victory-bogdy/victory-bogdy";
        const string Releases = "https://git.victorybogdy.com/victory-bogdy/victory-bogdy/releases/";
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
            public string Tag, Name, Notes, ZipName, ZipSha;
            public long ZipSize;
            public List<string> PartNames = new List<string>();
            public List<long> PartSizes = new List<long>();
            public List<string> PartShas = new List<string>();
        }

        static Endpoint Direct()
        {
            return new Endpoint { Name = "VIctory Bogdy 官方直连", Prefix = "", ElapsedMs = 0 };
        }

        /// <summary>上游 Releases 偶尔会在连接后停顿；分段重试，避免整次安装失败。</summary>
        static void DownloadWithRetry(string url, string file, int timeoutMs, Action<long, long> progress)
        {
            Exception last = null;
            for (int attempt = 0; attempt < 3; attempt++)
            {
                try
                {
                    Updater.Download(Direct(), url, file, timeoutMs, progress);
                    return;
                }
                catch (Exception ex)
                {
                    last = ex;
                    try { File.Delete(file); } catch { }
                    if (attempt < 2) System.Threading.Thread.Sleep(1500);
                }
            }
            throw new IOException("下载失败（已重试 3 次）：" + (last == null ? "" : last.Message), last);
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
            if (string.IsNullOrEmpty(tag)) return null;
            string text = tag.Trim();
            if (text.StartsWith("v", StringComparison.OrdinalIgnoreCase)) text = text.Substring(1);
            Version version;
            return Version.TryParse(text, out version) ? version : null;
        }

        /// <summary>读取 engine-catalog 发行版里的 catalog.json，选出最新的引擎版本。</summary>
        public static Engine LatestEngine()
        {
            string catalogTemp = Path.Combine(Path.GetTempPath(), "gbt-victory-catalog-" + Guid.NewGuid().ToString("N") + ".json");
            try
            {
                DownloadWithRetry(AssetUrl(CatalogTag, "catalog.json"), catalogTemp, 30000, null);
                string actual = Updater.Hash(catalogTemp);
                string shaText = FetchText(AssetUrl(CatalogTag, "catalog.json.sha256"), 30000);
                string expected = (shaText.Trim().Split(new[] { ' ', '\t', '\r', '\n' }, StringSplitOptions.RemoveEmptyEntries).FirstOrDefault() ?? "").ToLowerInvariant();
                if (!string.Equals(actual, expected, StringComparison.OrdinalIgnoreCase))
                    throw new IOException("VIctory Bogdy 引擎目录 SHA-256 校验失败");
                string text = File.ReadAllText(catalogTemp, Encoding.UTF8);
                var serializer = new JavaScriptSerializer();
                serializer.MaxJsonLength = int.MaxValue;
                var root = serializer.DeserializeObject(text) as Dictionary<string, object>;
                var engines = root != null && root.ContainsKey("engines") ? root["engines"] as object[] : null;
                if (engines == null) throw new IOException("VIctory Bogdy 引擎目录格式异常");
                Engine best = null;
                Version bestVersion = null;
                foreach (object row in engines)
                {
                    var item = row as Dictionary<string, object>;
                    if (item == null) continue;
                    var engine = new Engine();
                    engine.Tag = item.ContainsKey("tag") ? Convert.ToString(item["tag"]) : "";
                    engine.Name = item.ContainsKey("name") ? Convert.ToString(item["name"]) : engine.Tag;
                    engine.ZipName = item.ContainsKey("zip_name") ? Convert.ToString(item["zip_name"]) : "";
                    engine.ZipSha = item.ContainsKey("zip_sha256") ? Convert.ToString(item["zip_sha256"]) : "";
                    engine.ZipSize = item.ContainsKey("zip_size") ? Convert.ToInt64(item["zip_size"]) : 0;
                    var notes = item.ContainsKey("notes") ? item["notes"] as Dictionary<string, object> : null;
                    if (notes != null)
                    {
                        string en = notes.ContainsKey("en") ? Convert.ToString(notes["en"]) : "";
                        string es = notes.ContainsKey("es") ? Convert.ToString(notes["es"]) : "";
                        engine.Notes = string.IsNullOrEmpty(en) ? es : en;
                    }
                    var parts = item.ContainsKey("parts") ? item["parts"] as object[] : null;
                    if (parts != null)
                        foreach (object partRow in parts)
                        {
                            var part = partRow as Dictionary<string, object>;
                            if (part == null) continue;
                            engine.PartNames.Add(part.ContainsKey("name") ? Convert.ToString(part["name"]) : "");
                            engine.PartSizes.Add(part.ContainsKey("size") ? Convert.ToInt64(part["size"]) : 0);
                            engine.PartShas.Add(part.ContainsKey("sha256") ? Convert.ToString(part["sha256"]) : "");
                        }
                    Version version = ParseTag(engine.Tag);
                    if (best == null || (version != null && (bestVersion == null || version > bestVersion)))
                    {
                        best = engine;
                        bestVersion = version;
                    }
                }
                if (best == null || best.PartNames.Count == 0) throw new IOException("VIctory Bogdy 引擎目录为空");
                return best;
            }
            finally { try { File.Delete(catalogTemp); } catch { } }
        }

        static void ExtractZip(string zip, string dest)
        {
            Directory.CreateDirectory(dest);
            string full = Path.GetFullPath(dest);
            if (!full.EndsWith(Path.DirectorySeparatorChar.ToString())) full += Path.DirectorySeparatorChar;
            using (ZipArchive archive = ZipFile.OpenRead(zip))
            {
                foreach (ZipArchiveEntry entry in archive.Entries)
                {
                    if (string.IsNullOrEmpty(entry.Name)) continue;
                    string relative = entry.FullName.Replace('/', Path.DirectorySeparatorChar);
                    string target = Path.GetFullPath(Path.Combine(dest, relative));
                    if (!target.StartsWith(full, StringComparison.OrdinalIgnoreCase))
                        throw new IOException("压缩包路径异常：" + entry.FullName);
                    Directory.CreateDirectory(Path.GetDirectoryName(target));
                    entry.ExtractToFile(target, true);
                }
            }
        }

        static void CopyDirectory(string source, string dest)
        {
            Directory.CreateDirectory(dest);
            foreach (string file in Directory.GetFiles(source, "*", SearchOption.AllDirectories))
            {
                string relative = file.Substring(source.Length).TrimStart(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
                string target = Path.Combine(dest, relative);
                Directory.CreateDirectory(Path.GetDirectoryName(target));
                File.Copy(file, target, true);
            }
        }

        /// <summary>下载并拼接分卷，校验每一卷与合并后的 ZIP，再解压替换到 root。</summary>
        public static Engine Install(string root, Action<long, long> progress)
        {
            if (string.IsNullOrEmpty(root)) throw new IOException("找不到 Larp-Victory 安装位置");
            Engine engine = LatestEngine();
            long total = engine.PartSizes.Sum();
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
                        long expected = expectedSize;
                        DownloadWithRetry(AssetUrl(engine.Tag, engine.PartNames[i]), partFile, 180000,
                            delegate(long done, long partTotal) { if (progress != null) progress(offset + Math.Min(done, expected), total); });
                        long got = new FileInfo(partFile).Length;
                        if (got != expectedSize) throw new IOException("下载不完整：" + engine.PartNames[i] + "（" + got + "/" + expectedSize + "）");
                        string sha = Updater.Hash(partFile);
                        if (!string.Equals(sha, engine.PartShas[i], StringComparison.OrdinalIgnoreCase))
                            throw new IOException("分卷 SHA-256 校验失败：" + engine.PartNames[i]);
                        using (var input = File.OpenRead(partFile)) input.CopyTo(output);
                        File.Delete(partFile);
                        doneBase += expectedSize;
                        if (progress != null) progress(doneBase, total);
                    }
                }
                long zipLength = new FileInfo(zip).Length;
                if (engine.ZipSize > 0 && zipLength != engine.ZipSize)
                    throw new IOException("引擎包大小不符：" + zipLength + " / " + engine.ZipSize);
                if (!string.IsNullOrEmpty(engine.ZipSha) && !string.Equals(Updater.Hash(zip), engine.ZipSha, StringComparison.OrdinalIgnoreCase))
                    throw new IOException("引擎包 SHA-256 校验失败");

                string staging = root + ".install-" + Guid.NewGuid().ToString("N");
                try
                {
                    ExtractZip(zip, staging);
                    if (!File.Exists(Path.Combine(staging, EngineExe)) || !File.Exists(Path.Combine(staging, PlayScript)))
                        throw new IOException("引擎包里缺少 victory-amd.exe 或 scripts\\PLAY_AMD.ps1");
                    // Keep runtimes/caches that are downloaded outside the engine ZIP (NVIDIA DLSS,
                    // Streamline) and the shader cache, so replacing the engine does not throw them away.
                    if (Directory.Exists(root))
                    {
                        foreach (string keep in new[] { "dlss", "streamline", "bogdy-cache" })
                        {
                            string old = Path.Combine(root, keep);
                            string fresh = Path.Combine(staging, keep);
                            if (Directory.Exists(old) && !Directory.Exists(fresh))
                            {
                                try { CopyDirectory(old, fresh); } catch { }
                            }
                        }
                    }
                    if (Directory.Exists(root))
                    {
                        string backup = root + ".old-" + Guid.NewGuid().ToString("N");
                        try { Directory.Move(root, backup); }
                        catch (Exception ex) { throw new IOException("无法替换 Larp-Victory（文件被占用？请先退出游戏和 VIctory Bogdy 启动器）", ex); }
                        try { Directory.Move(staging, root); }
                        catch { try { Directory.Move(backup, root); } catch { } throw; }
                        try { Directory.Delete(backup, true); } catch { }
                    }
                    else
                    {
                        Directory.CreateDirectory(Path.GetDirectoryName(root));
                        Directory.Move(staging, root);
                    }
                }
                finally { if (Directory.Exists(staging)) { try { Directory.Delete(staging, true); } catch { } } }
                File.WriteAllText(Path.Combine(root, ".gbt-victory-version"), engine.Tag, new UTF8Encoding(false));
                File.WriteAllText(Path.Combine(root, ".gbt-track"), "victory", new UTF8Encoding(false));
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
                            delegate(long done, long partTotal) { if (progress != null) progress(offset + Math.Min(done, expected), total); });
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
