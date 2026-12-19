using System;
using System.Collections.Generic;
using System.IO;
using System.Text;

namespace LarpZhLauncher
{
    // Launcher-owned Simplified Chinese overlay for VODKA's in-game UI.
    // Official VODKA files are never rewritten: a separate vodka-zh.exe lives
    // beside vodka.exe and reads the translation table from the launcher cache.
    // An unsupported official version keeps using the untouched official exe.
    internal static class VodkaZh
    {
        public const string EngineVersion = "0.8.1";
        public const string RuntimeName = "vodka-zh-0.8.1.exe";
        public const string RuntimeSha = "224088179c5297298e133a01923edbc7a946dd057ae57ea673a5aa2455ec33be";
        public const long RuntimeSize = 36131840;
        public const string OfficialSha = "f48d913f99a127c7f398f8f8f375a77fc6ed1d9192754c05b188052cdefda0a5";
        public const long OfficialSize = 37704704;
        public const string DownloadUrl = "https://github.com/nodesire7/gta6-launcher/releases/download/vodka-zh-0.8.1/" + RuntimeName;
        const string OverlayResource = "VodkaZhOverlay";
        const string OverlayName = "zh-CN.tsv";
        const string TargetExe = "vodka-zh.exe";

        static string CacheDir()
        {
            string local = Environment.GetEnvironmentVariable("LOCALAPPDATA");
            if (string.IsNullOrEmpty(local)) local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            if (string.IsNullOrEmpty(local)) local = Path.GetTempPath();
            return Path.Combine(local, "GBTGame", "Launcher", "vodka-zh", EngineVersion);
        }

        public static bool SupportsVersion(string version)
        {
            return string.Equals((version ?? "").Trim().TrimStart('v', 'V'), EngineVersion, StringComparison.OrdinalIgnoreCase);
        }

        static bool OfficialMatches(string root)
        {
            try
            {
                if (string.IsNullOrEmpty(root) || !SupportsVersion(VodkaRuntime.Version(root))) return false;
                string exe = Paths.RuntimeExe(root);
                return File.Exists(exe) && new FileInfo(exe).Length == OfficialSize
                    && string.Equals(Updater.Hash(exe), OfficialSha, StringComparison.OrdinalIgnoreCase);
            }
            catch { return false; }
        }

        static void WriteOverlay()
        {
            string path = Path.Combine(CacheDir(), OverlayName);
            using (Stream stream = typeof(VodkaZh).Assembly.GetManifestResourceStream(OverlayResource))
            {
                if (stream == null) throw new IOException("缺少内置 VODKA 中文覆盖表");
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
        /// v0.8.1 or prepare the overlay, the official executable is used and
        /// left untouched.
        /// </summary>
        public static string Ensure(string root, IDictionary<string, string> env, Action<long, long> progress)
        {
            try
            {
                if (string.IsNullOrEmpty(root) || !OfficialMatches(root)) return Paths.RuntimeExe(root);
                WriteOverlay();
                string cache = EnsureRuntime(progress);
                string target = Path.Combine(root, TargetExe);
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
                File.AppendAllText(Path.Combine(dir, "vodka-zh.log"),
                    DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + " " + line + "\r\n",
                    new UTF8Encoding(false));
            }
            catch { }
        }
    }
}
