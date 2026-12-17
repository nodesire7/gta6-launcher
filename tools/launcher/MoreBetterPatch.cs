using System;
using System.IO;
using System.Text;

namespace LarpZhLauncher
{
    // More Better's new Dusk Settings overlay is English-only in the official v0.6.3
    // engine. This launcher ships a build with Chinese Dusk Settings compiled from the
    // official GPL-3.0-or-later source (see the launcher release's source archive) and
    // swaps it in after the official engine is installed. Only the exact official
    // v0.6.3 engine binary is replaced; other builds are left untouched.
    internal static class MoreBetterPatch
    {
        public const string OfficialSha = "516ab4598a7ffec2cd3be7a88606a6dc07d7fd79845cc230afef5a9852207405";
        public const string PatchedSha = "f14377e2cfd97f7a04314791a93f7e3b16258d6518d80707bc42c5fd5c1eb664";
        public const string PatchedName = "morebetter-0.6.3-zh-" + PatchedSha + ".exe";
        const long PatchedSize = 28262400;
        // The engine asset lives in the launcher v2.28.14 release. Keep this tag fixed
        // when newer launcher releases are made.
        const string DownloadUrl = "https://github.com/nodesire7/gta6-launcher/releases/download/v2.28.14/larp-more-better-v0.6.3-zh.exe";

        static string CacheDir()
        {
            string local = Environment.GetEnvironmentVariable("LOCALAPPDATA");
            if (string.IsNullOrEmpty(local)) local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            if (string.IsNullOrEmpty(local)) local = Path.GetTempPath();
            return Path.Combine(local, "GBTGame", "Launcher");
        }

        public static void Ensure(string root, Action<long, long> progress)
        {
            string log = Path.Combine(CacheDir(), "morebetter-zh.log");
            try
            {
                if (string.IsNullOrEmpty(root)) return;
                string bin = Path.Combine(root, "bin");
                string exe = Path.Combine(bin, "larp.exe");
                if (!File.Exists(exe)) return;
                string hash = Updater.Hash(exe);
                if (string.Equals(hash, PatchedSha, StringComparison.OrdinalIgnoreCase)) return;
                if (!string.Equals(hash, OfficialSha, StringComparison.OrdinalIgnoreCase))
                {
                    Append(log, "skip: unknown larp.exe " + hash);
                    return;
                }
                string dir = CacheDir();
                Directory.CreateDirectory(dir);
                string cache = Path.Combine(dir, PatchedName);
                if (!(File.Exists(cache) && new FileInfo(cache).Length == PatchedSize
                    && string.Equals(Updater.Hash(cache), PatchedSha, StringComparison.OrdinalIgnoreCase)))
                {
                    string tmp = cache + "." + Guid.NewGuid().ToString("N") + ".tmp";
                    try
                    {
                        Updater.DownloadVerified(DownloadUrl, tmp, PatchedSha, 180000, progress);
                        if (File.Exists(cache)) File.Delete(cache);
                        File.Move(tmp, cache);
                    }
                    finally
                    {
                        try { if (File.Exists(tmp)) File.Delete(tmp); } catch { }
                    }
                }
                string backup = Path.Combine(bin, "larp.exe.v0.6.3-official.bak");
                if (!File.Exists(backup)) File.Copy(exe, backup, false);
                string staged = Path.Combine(bin, "larp.exe." + Guid.NewGuid().ToString("N") + ".new");
                try
                {
                    File.Copy(cache, staged, true);
                    if (File.Exists(exe)) File.Replace(staged, exe, null);
                    else File.Move(staged, exe);
                }
                finally
                {
                    try { if (File.Exists(staged)) File.Delete(staged); } catch { }
                }
                Append(log, "applied " + PatchedSha);
            }
            catch (Exception ex)
            {
                // Keep the official engine when the patch cannot be downloaded or swapped
                // (offline, game still running, ...). The next prepare/install retries.
                Append(log, "failed: " + ex.Message);
            }
        }

        static void Append(string path, string line)
        {
            try
            {
                Directory.CreateDirectory(Path.GetDirectoryName(path));
                File.AppendAllText(path, DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + " " + line + "\r\n",
                    new UTF8Encoding(false));
            }
            catch { }
        }
    }
}
