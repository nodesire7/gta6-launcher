// Delusion 2.0 builds its engine locally. Its launcher, data and cache-v06
// must stay separate from the legacy Larp-Delusion / DelusionFix installation.
using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;

namespace LarpZhLauncher
{
    internal static class DelusionRuntime
    {
        public const string Repo = "DelusionalWizard/Delusion";
        public const string Tag = "v2.0.0-rc.1";
        const string Url = "https://github.com/" + Repo + "/releases/download/" + Tag + "/Delusion-2.0.0-rc.1-win64.zip";
        // The maintainer refreshed RC1 in place. Only accept the Windows ZIP
        // identified by the published checksum, never an arbitrary tag asset.
        const long ZipSize = 1340812;
        const string ZipSha = "bcb24a0e6507af994a70862a8fbd8475f4eb2bad1047f3d180aeea5390017e6a";
        const string ExeSha = "5dd24170dec19d5a1a4f50e2656d44b506d742bd38f77928ffbc7bc7bc892d07";
        const string BuilderSha = "95cd9d90ca634c23b2d4086fca9025701682bd6d1b3e18b5857befb76a1a655f";
        const string SetupSha = "ce7c4510a20fb4495bc84564f20af22debf29f80fdb31b15a1e45d9f8cdaaa37";
        const string Instructions = "请确认后手动运行 Setup.cmd，在本机编译引擎。需要联网、Git、Rust 和 Visual Studio C++ 生成工具。完成后打开 Delusion.exe 配置运行库和游戏目录。";

        static string Root(string baseDir)
        {
            if (string.IsNullOrWhiteSpace(baseDir) || !Directory.Exists(baseDir))
                throw new IOException("找不到启动器所在目录。");
            return Path.Combine(Path.GetFullPath(baseDir), "Delusion");
        }

        static bool RegularFile(string path)
        {
            var file = new FileInfo(path);
            return file.Exists && (file.Attributes & FileAttributes.ReparsePoint) == 0 && file.Length > 0;
        }

        static bool Matches(string path, string digest)
        {
            return RegularFile(path) && string.Equals(Updater.Hash(path), digest, StringComparison.OrdinalIgnoreCase);
        }

        static bool Installed(string root)
        {
            string version = Path.Combine(root, "VERSION");
            return Directory.Exists(root) && (File.GetAttributes(root) & FileAttributes.ReparsePoint) == 0
                && RegularFile(version) && new FileInfo(version).Length < 64
                && "v" + File.ReadAllText(version).Trim() == Tag
                && Matches(Path.Combine(root, "Delusion.exe"), ExeSha)
                && Matches(Path.Combine(root, "BuildEngine.exe"), BuilderSha)
                && Matches(Path.Combine(root, "Setup.cmd"), SetupSha);
        }

        static bool Built(string root)
        {
            string bin = Path.Combine(root, "bin");
            return Directory.Exists(bin) && (File.GetAttributes(bin) & FileAttributes.ReparsePoint) == 0
                && RegularFile(Path.Combine(bin, "larp.exe"))
                && RegularFile(Path.Combine(bin, "launch.ps1"))
                && RegularFile(Path.Combine(bin, "bcpack-tables.bin"))
                && RegularFile(Path.Combine(bin, "shader_tune_table.json"));
        }

        public static object Status(string baseDir)
        {
            string root = "";
            bool installed = false, built = false;
            try
            {
                root = Root(baseDir);
                installed = Installed(root);
                built = installed && Built(root);
            }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
            return new { root, installed, built, version = installed ? Tag : "" };
        }

        public static string Install(string baseDir, Action<long, long> progress)
        {
            string root = Root(baseDir);
            if (Directory.Exists(root) || File.Exists(root))
                throw new IOException("已存在同名文件或文件夹，未覆盖。请先检查 " + root);

            string work = root + ".install-" + Guid.NewGuid().ToString("N");
            string zip = Path.Combine(work, "Delusion.zip");
            string stage = Path.Combine(work, "stage");
            Directory.CreateDirectory(work);
            try
            {
                Updater.DownloadVerified(Url, zip, ZipSha, 30000, delegate(long done, long total) {
                    if (done > ZipSize || total > ZipSize) throw new IOException("Delusion 安装包大小异常。");
                    if (progress != null) progress(done, ZipSize);
                });
                // Keep the checked archive read-only until extraction finishes.
                using (var file = File.OpenRead(zip))
                {
                    if (!Matches(zip, ZipSha)) throw new IOException("Delusion 安装包 SHA-256 校验失败。");
                    ZipFile.ExtractToDirectory(zip, stage);
                }
                if (!Installed(stage)) throw new IOException("Delusion 安装包缺少官方文件或版本不匹配。");
                Directory.Move(stage, root); // Never merge with a folder created during the download.
                return "Delusion " + Tag + " 已单独解压到 " + root + "。" + Instructions;
            }
            finally
            {
                try { Directory.Delete(work, true); }
                catch (IOException) { }
                catch (UnauthorizedAccessException) { }
            }
        }

        public static string Open(string baseDir)
        {
            string root = Root(baseDir);
            if (!Installed(root)) throw new IOException("未找到校验通过的 Delusion " + Tag + "，请检查 " + root);
            if (!Built(root))
            {
                using (Process.Start(new ProcessStartInfo(root) { UseShellExecute = true })) { }
                return Instructions;
            }
            string exe = Path.Combine(root, "Delusion.exe");
            using (var file = File.OpenRead(exe))
            {
                if (!Matches(exe, ExeSha)) throw new IOException("Delusion.exe SHA-256 校验失败。");
                using (Process.Start(new ProcessStartInfo(exe) { WorkingDirectory = root, UseShellExecute = false })) { }
            }
            return "已打开独立的 Delusion 启动器。请在其中管理存档、设置并启动游戏。";
        }
    }
}
