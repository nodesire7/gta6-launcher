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
        sealed class Pack
        {
            public string Version, OfficialSha, RuntimeSha, Resource, DownloadUrl;
            public long OfficialSize, RuntimeSize;
            public string RuntimeName { get { return "vodka-zh-" + Version + ".exe"; } }
        }

        // Keep both sides of each pairing pinned. A downgrade must never
        // reuse the localized executable left beside a different release.
        static readonly Pack[] Packs = {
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

        static string CacheDir(Pack pack)
        {
            string local = Environment.GetEnvironmentVariable("LOCALAPPDATA");
            if (string.IsNullOrEmpty(local)) local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            if (string.IsNullOrEmpty(local)) local = Path.GetTempPath();
            return Path.Combine(local, "GBTGame", "Launcher", "vodka-zh", pack.Version);
        }

        static bool Matches(string path, long size, string sha)
        {
            return File.Exists(path) && new FileInfo(path).Length == size
                && string.Equals(Updater.Hash(path), sha, StringComparison.OrdinalIgnoreCase);
        }

        static Pack OfficialPack(string root)
        {
            if (!VodkaRuntime.Installed(root)) return null;
            string tag = VodkaRuntime.Version(root).TrimStart('v', 'V');
            foreach (Pack pack in Packs)
                if (pack.Version == tag && Matches(Paths.RuntimeExe(root), pack.OfficialSize, pack.OfficialSha))
                    return pack;
            return null;
        }

        static void WriteOverlay(string path)
        {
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

        static string EnsureRuntime(Pack pack, Action<long, long> progress)
        {
            string cache = Path.Combine(CacheDir(pack), pack.RuntimeName);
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
                            using (var file = new FileStream(tmp, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                                stream.CopyTo(file);
                        }
                    }
                    else Updater.DownloadVerified(pack.DownloadUrl, tmp, pack.RuntimeSha, 180000, progress);
                    if (!Matches(tmp, pack.RuntimeSize, pack.RuntimeSha))
                        throw new InvalidDataException("VODKA 中文运行时校验失败");
                    if (File.Exists(cache)) File.Replace(tmp, cache, null);
                    else File.Move(tmp, cache);
                }
                finally { try { if (File.Exists(tmp)) File.Delete(tmp); } catch { } }
            }
            return cache;
        }

        /// <summary>
        /// Returns the executable to launch. On any failure to match official
        /// releases or prepare the overlay, the official executable is used and
        /// left untouched.
        /// </summary>
        public static string Ensure(string root, IDictionary<string, string> env, Action<long, long> progress)
        {
            Pack pack = null;
            try
            {
                pack = OfficialPack(root);
                if (pack == null) return Paths.RuntimeExe(root);
                string target = Path.Combine(root, TargetExe);
                if (!Matches(target, pack.RuntimeSize, pack.RuntimeSha))
                {
                    string cache = EnsureRuntime(pack, progress);
                    if (cache == null) return Paths.RuntimeExe(root);
                    string staged = target + "." + Guid.NewGuid().ToString("N") + ".new";
                    try
                    {
                        File.Copy(cache, staged);
                        if (!Matches(staged, pack.RuntimeSize, pack.RuntimeSha))
                            throw new InvalidDataException("VODKA 中文运行时副本校验失败");
                        if (File.Exists(target)) File.Replace(staged, target, null);
                        else File.Move(staged, target);
                    }
                    finally { try { if (File.Exists(staged)) File.Delete(staged); } catch { } }
                }
                string overlay = Path.Combine(CacheDir(pack), OverlayName);
                WriteOverlay(overlay);
                if (env != null)
                {
                    env["LARP_ZH_OVERLAY"] = overlay;
                    env["LARP_LANGUAGE"] = "zh-CN";
                }
                return target;
            }
            catch (Exception ex)
            {
                if (pack != null) AppendLog(pack, "failed: " + ex.Message);
                return Paths.RuntimeExe(root);
            }
        }

        static void AppendLog(Pack pack, string line)
        {
            try
            {
                string dir = CacheDir(pack);
                Directory.CreateDirectory(dir);
                File.AppendAllText(Path.Combine(dir, "vodka-zh.log"),
                    DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + " " + line + "\r\n",
                    new UTF8Encoding(false));
            }
            catch { }
        }
    }
}
