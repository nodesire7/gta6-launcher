// Pins are the publishers' release digests. The two GitHub projects also
// publish read-only mirrors on GTA HUB. Do not parse a game path as a command.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;

namespace LarpZhLauncher
{
    internal static class NativeCatalog
    {
        const string Darner = "https://git.gtahub.st/TrustNo1/Darner/releases";
        const string Tequila = "https://github.com/recompdev/tequila/releases";
        const string TequilaMirror = "https://git.gtahub.st/github/recompdev--tequila/releases";
        const string Suspect = "https://github.com/DKSus17/Suspect/releases";
        const string SuspectMirror = "https://git.gtahub.st/github/DKSus17--Suspect/releases";
        const string DarnerTag = "v2026.12.30.01", TequilaTag = "v1.0.0", SuspectTag = "v3.2.0";
        const string DarnerSha = "10e2be88d255610645ba0de22007c2ef467d7689828574c399b92e1bae2d0713";
        const string SuspectLauncherSha = "b224e7e71df8a49353fb61bb58d09c5a5b259cc2093f217a1035560f4c0b6755";

        static NativeAsset Mirrored(string repo, string mirror, string tag, string file, long length, string sha)
        {
            string relative = "/download/" + tag + "/" + file;
            return new NativeAsset(file, length, sha, repo + relative, mirror + relative);
        }

        public static readonly NativeRelease[] All = {
            new NativeRelease {
                Id = "darner", Name = "Darner", Folder = "Darner", Tag = DarnerTag, Source = Darner,
                Description = "直接启动原生渲染器，支持中文菜单。首次运行在控制台确认可选运行库，NVIDIA 驱动设置可能需要管理员确认。",
                Data = @"首次启动生成 native 目录。默认存档在 %LOCALAPPDATA%\darner\data，着色器缓存 cache-next 需数 GB。",
                Mods = @"原生模组放在 Darner\mods。请核对 DLL 和 ASI 的兼容性，避免重复加载。",
                Exe = "darner.exe", ExeSha = DarnerSha,
                Files = new[] {
                    new NativeAsset("darner.exe", 41314304L, DarnerSha, Darner + "/download/" + DarnerTag + "/darner.exe")
                }
            },
            new NativeRelease {
                Id = "tequila", Name = "Tequila", Folder = "Tequila", Tag = TequilaTag, Source = Tequila,
                Description = "首次在 Runtimes 安装运行库。默认使用 Classic，可在 Play 中开启 Native PC renderer。",
                Data = @"Native 首次准备需在安装盘预留 7.5 GB，缓存盘另需最多 3 GB。转换文件保存在 Tequila\native。",
                Mods = "通过 Tequila 的 Mods 页面管理。Classic 和 Native 共用本线路的存档和模组，请确认模组支持所选渲染器。",
                Exe = "tequila-launcher.exe", ExeSha = "22d44759caa4e5aad6f7477223c0115c30f70ce3e6b84a59a2c6499705795baf",
                RequiredFiles = new Dictionary<string,string> {
                    { "tequila.exe", "a66959132ced9b140ac7fb92a4d37578949227238c0cb5080751b906bed7dd1a" },
                    { @"native\tequila_native.dll", "c691fb3a883b64655e2dca88e5d277a3f96446f465f45575b7fc392e3e96ef1e" },
                    { @"native\tequila-native.exe", "7ca6b4176cb591977a242097174205b0f66ece4ce25f9d3cda53d9de1e697752" },
                    { @"native\D3D12\D3D12Core.dll", "70a6d47d335b4a15180544c01a35b84474522a369dc582d85fe057313a3aeaa0" },
                    { @"scripts\get-runtimes.ps1", "bb70a005f23647c0ae188c6e7bd5049b5a8b5a2ac7dc06d445cfdfa6f5f407c7" }
                },
                Files = new[] {
                    Mirrored(Tequila, TequilaMirror, TequilaTag, "tequila-win64.zip", 75747711L,
                        "fa83e5d848ab4515a8db3a1ff28c05edd40586eb131fa777269af8dbef4d3111")
                }
            },
            new NativeRelease {
                Id = "suspect-native", Name = "Suspect Native", Folder = "Suspect-Native", Tag = SuspectTag, Source = Suspect,
                Description = "打开 Suspect，先选游戏目录，再到 Library → Versions 安装 SUSPECT NATIVE。已随附本地引擎包，无需安装 Classic。",
                Data = @"默认存档和缓存位于 %LOCALAPPDATA%\Suspect。首次打开可能迁移原 VIctorySuspect 目录，已有用户请先备份。",
                Mods = "通过 Suspect 的 Mods 页面管理。Native 和 Classic 的模组兼容性可能不同。",
                Exe = "Suspect-Launcher.exe", ExeSha = SuspectLauncherSha,
                Files = new[] {
                    Mirrored(Suspect, SuspectMirror, SuspectTag, "Suspect-Launcher.exe", 22375936L, SuspectLauncherSha),
                    Mirrored(Suspect, SuspectMirror, SuspectTag, "Suspect-Native-3.2.0.exe", 40722944L,
                        "3b566c05e225ca0a5ada2d522c352c2d040990ef96137e946d10685195f7faf6")
                }
            }
        };

        // Build the command separately so tests can verify it without executing third-party programs.
        internal static ProcessStartInfo StartInfo(NativeRelease item, string dir, string game)
        {
            string path = Path.GetFullPath(dir);
            var start = new ProcessStartInfo(Path.Combine(path, item.Exe)) {
                WorkingDirectory = path, UseShellExecute = false
            };
            if (item.Id == "suspect-native") return start;
            bool selected = !string.IsNullOrWhiteSpace(game)
                && game.IndexOfAny(new[] { '"', '\r', '\n' }) < 0
                && Path.IsPathRooted(game) && File.Exists(Path.Combine(game, "game_scarlett_master.exe"));
            if (item.Id == "darner")
            {
                if (!selected) throw new IOException("请先选择包含 game_scarlett_master.exe 的游戏目录。");
                string target = Path.Combine(Path.GetFullPath(game), "game_scarlett_master.exe");
                // Launch the verified, absolute .exe directly through ShellExecuteEx.
                // Do not inherit the hidden helper's redirected IPC streams: first
                // launch may ask for SDK downloads in Darner's own console.
                start.UseShellExecute = true;
                start.WindowStyle = ProcessWindowStyle.Normal;
                start.Arguments = "--lang zh-CN run \"" + target + "\"";
            }
            else if (item.Id == "tequila")
            {
                // Tequila reads these only when it has no existing configuration.
                // Never use game\data or game\bindings.ini as implicit defaults.
                if (selected) start.EnvironmentVariables["LARP_GAME_DIR"] = Path.GetFullPath(game);
                start.EnvironmentVariables["LARP_DATA_DIR"] = Path.Combine(path, "data");
                start.EnvironmentVariables["LARP_CACHE_DIR"] = Path.Combine(path, "cache");
                start.EnvironmentVariables["LARP_MNK_BINDINGS"] = Path.Combine(path, "bindings.ini");
            }
            else throw new ArgumentException("未知的独立线路。");
            return start;
        }

        public static string Open(NativeRelease item, string dir, string game)
        {
            var info = StartInfo(item, dir, game);
            using (var hold = File.OpenRead(info.FileName))
            {
                if (!NativePackage.Match(info.FileName, item.ExeSha)) throw new IOException("启动程序已变化，请重新校验。");
                using (var child = Process.Start(info))
                    if (child == null) throw new IOException("无法打开 " + item.Name + "。");
            }
            if (item.Id == "darner") return "已启动 Darner。首次准备请留意控制台的运行库提示。";
            if (item.Id == "suspect-native") return "已打开 Suspect。请在 Library → Versions 中选择 SUSPECT NATIVE。";
            return "已打开 Tequila。请在 Play 中选择渲染器。";
        }
    }
}
