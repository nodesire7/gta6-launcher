using System;
using System.Collections.Generic;
using System.IO;
using System.Text;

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
