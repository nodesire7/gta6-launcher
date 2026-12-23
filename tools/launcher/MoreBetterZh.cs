using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;

namespace LarpZhLauncher
{
    // Launcher-owned Simplified Chinese overlay for More Better's in-game UI.
    // Official More Better files are never rewritten: the localized runtime is
    // a separate executable in bin\ and reads the translation table from the
    // launcher cache. A missing or stale runtime falls back to the official exe.
    internal static class MoreBetterZh
    {
        public const string EngineVersion = "0.7.0-experimental";
        public const string EngineCommit = "e6c0b959cc6245a8529f6a7f3e51dfee25bdc610";
        public const string RuntimeName = "larp-more-better-v0.7.0-experimental-zh.exe";
        const string RuntimeSha = "38b92a798c8a955aa1c338cca6dbb64f5ebed87f621892489370bd9259a4dbc8";
        const long RuntimeSize = 39485952;
        const string DownloadUrl = "https://github.com/nodesire7/gta6-launcher/releases/download/morebetter-zh-0.7.0-experimental/" + RuntimeName;
        const string OverlayResource = "MoreBetterZhOverlay";
        const string OverlayName = "zh-CN.tsv";
        const string TargetExe = "larp-zh.exe";

        // GTA HUB publishes the full archive in numbered volumes. The standalone
        // drop-in ZIP only works on one specific prior release.
        internal static string FullArchive(UpstreamRelease release)
        {
            if (release == null || release.AllAssets == null ||
                !Regex.IsMatch(release.Tag ?? "", @"\A[vV]?\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?\z") ||
                release.Tag.IndexOf("dropin", StringComparison.OrdinalIgnoreCase) >= 0) return null;
            string name = "LarpMoreBetter-" + release.Tag.TrimStart('v', 'V');
            if (!release.AllAssets.Contains(name + ".SHA256SUMS.txt")) return null;
            string archive = name + ".zip";
            if (release.AllAssets.Contains(archive)) return archive;
            int parts = release.AllAssets.FindAll(a => a != null && a.StartsWith(archive + ".", StringComparison.Ordinal)).Count;
            if (parts == 0 || parts > 999 || (name == "LarpMoreBetter-0.8.1" && parts != 4)) return null;
            for (int n = 1; n <= parts; n++)
                if (!release.AllAssets.Contains(archive + "." + n.ToString("D3"))) return null;
            return archive;
        }

        internal static void DownloadFull(UpstreamRelease release, string file, Action<long, long> progress)
        {
            string archive = FullArchive(release);
            if (archive == null || string.IsNullOrEmpty(release.HostBase))
                throw new IOException("More Better 缺少完整安装包、分卷或校验清单。");
            string root = release.HostBase + "download/" + release.Tag + "/";
            string sums = Updater.GetText(root + Path.ChangeExtension(archive, "SHA256SUMS.txt"), 30000);
            var hashes = new Dictionary<string, string>(StringComparer.Ordinal);
            foreach (string line in sums.TrimStart('\uFEFF').Split('\n'))
            {
                Match m = Regex.Match(line.Trim(), @"^([0-9a-fA-F]{64})[ \t]+\*?(\S+)$");
                if (!m.Success) continue;
                string name = m.Groups[2].Value;
                if (hashes.ContainsKey(name)) throw new IOException("More Better 校验清单重复：" + name);
                hashes.Add(name, m.Groups[1].Value);
            }
            if (!hashes.ContainsKey(archive)) throw new IOException("缺少完整包 SHA256：" + archive);
            bool known = archive == "LarpMoreBetter-0.8.1.zip";
            const string sha081 = "4366518eda1362ad040477a591da75699098dbb70355e000490974cc29d7c724";
            if (known && !string.Equals(hashes[archive], sha081, StringComparison.OrdinalIgnoreCase))
                throw new IOException("More Better v0.8.1 完整包校验值不符。");

            var parts = release.AllAssets.Contains(archive) ? new List<string> { archive }
                : release.AllAssets.FindAll(a => a != null && a.StartsWith(archive + ".", StringComparison.Ordinal));
            parts.Sort(StringComparer.Ordinal);
            foreach (string name in parts)
                if (!hashes.ContainsKey(name)) throw new IOException("缺少分卷 SHA256：" + name);

            string joined = Path.GetFullPath(file) + "." + Guid.NewGuid().ToString("N") + ".tmp";
            string part = joined + ".part";
            try
            {
                Directory.CreateDirectory(Path.GetDirectoryName(joined));
                long done = 0, total = known ? 227701264L : release.AssetSize;
                using (var output = new FileStream(joined, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                {
                    foreach (string name in parts)
                    {
                        Updater.Download(new Endpoint { Prefix = "" }, root + name, part, 600000,
                            delegate(long bytes, long size) {
                                if (progress != null) progress(done + bytes, total);
                            });
                        if (!string.Equals(Updater.Hash(part), hashes[name], StringComparison.OrdinalIgnoreCase))
                            throw new IOException("More Better SHA256 校验失败：" + name);
                        using (var input = File.OpenRead(part)) input.CopyTo(output);
                        done = output.Position;
                        File.Delete(part);
                    }
                }
                if ((known && done != total) || !string.Equals(Updater.Hash(joined), hashes[archive], StringComparison.OrdinalIgnoreCase))
                    throw new IOException("More Better 完整包 SHA256 校验失败：" + archive);
                if (File.Exists(file)) File.Replace(joined, file, null);
                else File.Move(joined, file);
                if (progress != null) progress(done, done);
            }
            finally
            {
                try { File.Delete(part); } catch { }
                try { File.Delete(joined); } catch { }
            }
        }

        static string CacheDir()
        {
            string local = Environment.GetEnvironmentVariable("LOCALAPPDATA");
            if (string.IsNullOrEmpty(local)) local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            if (string.IsNullOrEmpty(local)) local = Path.GetTempPath();
            return Path.Combine(local, "GBTGame", "Launcher", "morebetter-zh", EngineVersion);
        }

        public static bool SupportsVersion(string version)
        {
            return string.Equals((version ?? "").Trim().TrimStart('v', 'V'), EngineVersion, StringComparison.OrdinalIgnoreCase);
        }

        static bool OfficialMatches(string root)
        {
            try
            {
                string build = Path.Combine(root, "bin", "BUILD.txt");
                if (!File.Exists(build)) build = Path.Combine(root, "BUILD.txt");
                if (!File.Exists(build)) return false;
                string version = null, commit = null;
                foreach (string raw in File.ReadAllLines(build, Encoding.UTF8))
                {
                    string line = raw.Trim();
                    if (line.StartsWith("version=", StringComparison.OrdinalIgnoreCase)) version = line.Substring(8).Trim();
                    if (line.StartsWith("engine_commit=", StringComparison.OrdinalIgnoreCase)) commit = line.Substring(14).Trim();
                }
                return SupportsVersion(version)
                    && (string.IsNullOrEmpty(commit) || string.Equals(commit, EngineCommit, StringComparison.OrdinalIgnoreCase));
            }
            catch { return false; }
        }

        static void WriteOverlay()
        {
            string path = Path.Combine(CacheDir(), OverlayName);
            using (Stream stream = typeof(MoreBetterZh).Assembly.GetManifestResourceStream(OverlayResource))
            {
                if (stream == null) throw new IOException("缺少内置中文覆盖表");
                using (var memory = new MemoryStream())
                {
                    stream.CopyTo(memory);
                    byte[] bytes = memory.ToArray();
                    if (File.Exists(path) && string.Equals(Updater.Hash(path), HashBytes(bytes), StringComparison.OrdinalIgnoreCase)) return;
                    WriteAtomic(path, bytes);
                }
            }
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

        static string EnsureRuntime(Action<long, long> progress)
        {
            string cache = Path.Combine(CacheDir(), RuntimeName);
            bool valid = File.Exists(cache) && new FileInfo(cache).Length == RuntimeSize
                && string.Equals(Updater.Hash(cache), RuntimeSha, StringComparison.OrdinalIgnoreCase);
            if (!valid)
            {
                string tmp = cache + "." + Guid.NewGuid().ToString("N") + ".tmp";
                try
                {
                    Directory.CreateDirectory(CacheDir());
                    Updater.DownloadVerified(DownloadUrl, tmp, RuntimeSha, 180000, progress);
                    if (File.Exists(cache)) File.Delete(cache);
                    Directory.CreateDirectory(Path.GetDirectoryName(cache));
                    File.Move(tmp, cache);
                }
                finally { try { if (File.Exists(tmp)) File.Delete(tmp); } catch { } }
            }
            return cache;
        }

        /// <summary>
        /// Returns the executable to launch. On any failure to match official
        /// v0.7.0-experimental or prepare the overlay, the official executable
        /// is used and left untouched.
        /// </summary>
        public static string Ensure(string root, IDictionary<string, string> env, Action<long, long> progress)
        {
            try
            {
                if (string.IsNullOrEmpty(root) || !OfficialMatches(root)) return Paths.RuntimeExe(root);
                WriteOverlay();
                string cache = EnsureRuntime(progress);
                string target = Path.Combine(root, "bin", TargetExe);
                Directory.CreateDirectory(Path.Combine(root, "bin"));
                if (!File.Exists(target) || !string.Equals(Updater.Hash(target), RuntimeSha, StringComparison.OrdinalIgnoreCase))
                {
                    string staged = target + "." + Guid.NewGuid().ToString("N") + ".new";
                    try
                    {
                        File.Copy(cache, staged, true);
                        if (File.Exists(target)) File.Replace(staged, target, null);
                        else File.Move(staged, target);
                    }
                    finally { try { if (File.Exists(staged)) File.Delete(staged); } catch { } }
                }
                if (env != null)
                {
                    env["LARP_ZH_OVERLAY"] = Path.Combine(CacheDir(), OverlayName);
                    env["LARP_LANGUAGE"] = "zh-CN";
                }
                return target;
            }
            catch (Exception ex)
            {
                AppendLog("failed: " + ex.Message);
                return Paths.RuntimeExe(root);
            }
        }

        static string EnsureFrontierSlot(string root, string zhExe)
        {
            // The official 0.7 launch.ps1 owns the complete launch plan (options,
            // frame-generation guard, GPU/runtime defaults). Its -Build bench/diag
            // switches select bin\larp-bench.exe / larp-diag.exe without changing
            // how the game runs. Use a free slot only; never overwrite an official
            // bench or diagnostic binary shipped by a future package.
            foreach (string name in new[] { "larp-bench.exe", "larp-diag.exe" })
            {
                string dest = Path.Combine(root, "bin", name);
                if (File.Exists(dest))
                {
                    if (string.Equals(Updater.Hash(dest), RuntimeSha, StringComparison.OrdinalIgnoreCase)) return name;
                    continue;
                }
                string staged = dest + "." + Guid.NewGuid().ToString("N") + ".new";
                try
                {
                    File.Copy(zhExe, staged, true);
                    if (!string.Equals(Updater.Hash(staged), RuntimeSha, StringComparison.OrdinalIgnoreCase))
                        throw new IOException("中文运行时校验失败");
                    File.Move(staged, dest);
                    return name;
                }
                finally { try { if (File.Exists(staged)) File.Delete(staged); } catch { } }
            }
            return null;
        }

        static string EnsureFrontierDataRoot(string dataDir)
        {
            string full = Path.GetFullPath(dataDir).TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
            if (string.Equals(Path.GetFileName(full), "data", StringComparison.OrdinalIgnoreCase))
                return Path.GetDirectoryName(full);

            // launch.ps1 appends \data to -DataRoot. The launcher's configured data
            // directory can have any name, so expose it through a junction in our
            // own cache directory instead of changing the user's folder layout.
            string root = Path.Combine(CacheDir(), "data-root");
            string link = Path.Combine(root, "data");
            Directory.CreateDirectory(root);
            try { if (Directory.Exists(link)) Directory.Delete(link, false); }
            catch (Exception ex) { throw new IOException("无法更新 More Better 数据目录连接", ex); }
            var psi = new ProcessStartInfo(
                Environment.GetEnvironmentVariable("COMSPEC") ?? "cmd.exe",
                "/c mklink /J \"" + link + "\" \"" + full + "\"")
            {
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
            };
            using (var process = Process.Start(psi))
            {
                if (process == null) throw new IOException("无法创建 More Better 数据目录连接");
                string err = process.StandardError.ReadToEnd();
                process.WaitForExit();
                if (process.ExitCode != 0) throw new IOException("无法创建 More Better 数据目录连接: " + err.Trim());
            }
            return root;
        }

        /// <summary>
        /// More Better 0.7 ships the official Frontier launcher (bin\launch.ps1).
        /// Delegate to it instead of rebuilding its settings from the older 0.6
        /// launch plan. Our localized runtime takes a free -Build bench/diag slot,
        /// and -ToolEnv supplies only the launcher-owned overlay and input paths;
        /// options.ini, settings.ini, frame-generation guards and all runtime
        /// defaults stay owned by the official script.
        /// </summary>
        public static bool TryFrontierLaunch(
            string root,
            string gameDir,
            bool seriesS,
            IDictionary<string, string> env,
            string dataDir,
            string zhExe,
            out string launchExe,
            out List<string> launchArgs)
        {
            launchExe = null;
            launchArgs = null;
            try
            {
                string bin = Path.Combine(root, "bin");
                string script = Path.Combine(bin, "launch.ps1");
                if (string.IsNullOrEmpty(root) || string.IsNullOrEmpty(gameDir) || string.IsNullOrEmpty(dataDir)
                    || !File.Exists(script) || !File.Exists(Path.Combine(bin, "launcher.ps1"))
                    || !File.Exists(Path.Combine(root, "options.ini")) || !File.Exists(zhExe)
                    || !string.Equals(Updater.Hash(zhExe), RuntimeSha, StringComparison.OrdinalIgnoreCase))
                    return false;

                string slot = EnsureFrontierSlot(root, zhExe);
                if (slot == null) return false;

                // The official launch.ps1 reads game-dir.txt from its install root.
                // Mirror the official writer's UTF-8 BOM so paths are read the same.
                string normalizedGame = Path.GetFullPath(gameDir).TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
                File.WriteAllText(Path.Combine(root, "game-dir.txt"), normalizedGame, new UTF8Encoding(true));

                string dataRoot = EnsureFrontierDataRoot(dataDir);
                var toolEnv = new SortedDictionary<string, string>(StringComparer.OrdinalIgnoreCase);
                InputProfile.EnvironmentFor(root, toolEnv, gameDir);
                if (env != null)
                {
                    foreach (string key in new[] { "LARP_ZH_OVERLAY", "LARP_LANGUAGE" })
                    {
                        if (env.ContainsKey(key)) toolEnv[key] = env[key];
                    }
                }
                var text = new StringBuilder();
                foreach (var pair in toolEnv) text.Append(pair.Key).Append('=').Append(pair.Value).Append("\r\n");
                string toolEnvPath = Path.Combine(CacheDir(), "launch-env.txt");
                File.WriteAllText(toolEnvPath, text.ToString(), new UTF8Encoding(true));

                string powershell = Path.Combine(Environment.SystemDirectory, "WindowsPowerShell", "v1.0", "powershell.exe");
                if (!File.Exists(powershell)) return false;
                launchExe = powershell;
                launchArgs = new List<string> {
                    "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script,
                    "-Build", slot == "larp-bench.exe" ? "bench" : "diag",
                    "-DataRoot", dataRoot, "-ToolEnv", toolEnvPath,
                };
                if (seriesS) launchArgs.Add("-SeriesS");
                return true;
            }
            catch (Exception ex)
            {
                AppendLog("frontier launch plan failed: " + ex.Message);
                return false;
            }
        }

        static void AppendLog(string line)
        {
            try
            {
                string dir = CacheDir();
                Directory.CreateDirectory(dir);
                File.AppendAllText(Path.Combine(dir, "morebetter-zh.log"),
                    DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + " " + line + "\r\n",
                    new UTF8Encoding(false));
            }
            catch { }
        }
    }
}
