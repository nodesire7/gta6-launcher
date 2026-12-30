using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;

namespace LarpZhLauncher
{
    // Released portable builds keep enginehook.toml and data/ beside the EXE.
    // Never feed these packages into a VODKA installer or share its mod directory.
    internal static class EngineHookRuntime
    {
        const string Official = "https://git.gtahub.st/SavageCore/EngineHook/releases/";
        const string Chinese = "https://git.gtahub.st/Canglangzi/EngineHook_V2/releases/";
        const string Exe = "enginehook.exe";
        const long InstallSpace = 200L << 20;
        const long ConversionSpace = 190000000000L; // Approximate, per docs/getting-started.md.

        sealed class Edition
        {
            public readonly string Id, Label, Version, Url, Source, ZipSha, ExeSha;
            public readonly long Size, ExeSize;
            public readonly GpuVendor Gpu;

            public Edition(string id, string label, GpuVendor gpu, long size, string zipSha, long exeSize, string exeSha)
            {
                Id = id; Label = label; Gpu = gpu;
                Size = size; ZipSha = zipSha; ExeSize = exeSize; ExeSha = exeSha;
                Version = id == "zh" ? "v3.3.1-zh" : "3.3";
                string project = id == "zh" ? Chinese : Official;
                string asset = id == "zh" ? "enginehook-win64-zh.zip" : "enginehook-3.3-" + id + ".zip";
                Source = project + "tag/" + Version;
                Url = project + "download/" + Version + "/" + asset;
            }
        }

        // Only published Windows packages with upstream SHA256SUMS.txt entries.
        // The newer, unqualified Canglangzi/v3.3.2 is source-only.
        static readonly Edition[] Editions = {
            new Edition("nvidia", "NVIDIA 实验版", GpuVendor.Nvidia, 49325252,
                "9293a6ccd624ccfd9535400c69d4f5cdb446f4f0e2b95b1fcb4508afc20f651f",
                20384256, "9e69c85e309628dc74674355695568d07acd3804d0d7210776accc51f8111094"),
            new Edition("amd", "AMD AGS", GpuVendor.Amd, 49425044,
                "14c805a71d74a5a4b9c938c3dda1a5e729f195b8ff2dece17a3512c6c4ae5cab",
                20369920, "7e071b31b752725ae00869a7f483c9c98a47f41bbc42042dab1aeb720040669a"),
            new Edition("standard", "AMD 标准版（D3D12）", GpuVendor.Amd, 49291963,
                "f5399ca8bc556eb3756d04a80ff88b4f702b971ba86eb0d4ece3490524d881bf",
                20296192, "1016ff9bae004c51bc9d54a19aa43ee6eb50db1f6c3b1eb3bf28338490914c2e"),
            new Edition("zh", "NVIDIA RTX 中文核心包", GpuVendor.Nvidia, 46731196,
                "0965543806145067f4f91a510091842938b8d5395a4f12ee70c24cbea8213b3d",
                20297728, "75962fd4b3c124b3a27c189718d767318a3da0ee181358c4417c23dbbe74fabd")
        };

        static string Parent(string baseDir)
        {
            if (string.IsNullOrWhiteSpace(baseDir) || !Path.IsPathRooted(baseDir))
                throw new IOException("找不到 EngineHook 安装目录。");
            return Path.Combine(Path.GetFullPath(baseDir), "EngineHook");
        }

        static bool Valid(string root, Edition item, bool verify)
        {
            if (!NativePackage.IsPlainDirectory(root) || !NativePackage.IsPlainDirectory(Path.Combine(root, "D3D12"))) return false;
            Func<string, string, bool> check = delegate(string name, string hash) {
                string file = Path.Combine(root, name);
                return verify ? NativePackage.Match(file, hash) : NativePackage.Regular(file);
            };
            if (!check(Exe, item.ExeSha) || new FileInfo(Path.Combine(root, Exe)).Length != item.ExeSize) return false;
            if (item.Id == "zh") {
                if (!check("amd_fidelityfx_dx12.dll", "e2191d3c0828be45eb8affd4e3ec0378f2293adc345b772a7170edcf3b021ecb")
                    || !check("msvcp140.dll", "0f885b509a685d2bbfa652fed26b5fb31d88fbdab0a978c641d1c7b8aa460aa9")
                    || !check("vcruntime140.dll", "d5e4d9a3e835fa679450145d6a7d94e36573a509317111904d9b3712c30d9066")
                    || !check("vcruntime140_1.dll", "1f2d41c4aa5db0bc33ebf7b66d72943a817d7ce6cbe880502a9403823633093f")) return false;
            }
            else if (!check("D3D12/d3d12SDKLayers.dll", "c88965578df1e99c12beb178c77aee0c0359c85f0f50e506cb08afe12ec10cdd")) return false;
            if (item.Id == "amd" && !check("amd_ags_x64.dll", "482b241ea855fdd59aaa7687c385ce4165b5340857e6a0e6d15ba27ecb65ee70")) return false;
            return check("D3D12/D3D12Core.dll", "156098a8827828f378fc62d1a148b44cd062429e7dec14f109540f7b5b2048df")
                && check("dstorage.dll", "7f8d110fff4aaba15ba50135daf0584faa098942dc24f5853abfc66bd617e19d")
                && check("dstoragecore.dll", "7a5d3c9b5dee9ac9ac10af6761f5bb46b498f57c45b87bfa50aaf95210490cd8")
                && check("amd_fidelityfx_loader_dx12.dll", "e2191d3c0828be45eb8affd4e3ec0378f2293adc345b772a7170edcf3b021ecb")
                && check("amd_fidelityfx_upscaler_dx12.dll", "aad4fccccb29084a655f9a4f9f613bd22c8c03fb4a0f8840148cc6543b4ccace");
        }

        static long FreeBytes(string dir)
        {
            try { return new DriveInfo(Path.GetPathRoot(dir)).AvailableFreeSpace; }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
            catch (ArgumentException) { }
            return -1;
        }

        // A player can relocate data and cache in EngineHook. Never follow an
        // arbitrary path from their TOML in the file manager or scan the cache.
        static bool CustomFolders(string root)
        {
            string path = Path.Combine(root, "enginehook.toml");
            if (!File.Exists(path)) return false;
            try {
                if (!NativePackage.Regular(path) || new FileInfo(path).Length > 65536) return true;
                return Regex.IsMatch(File.ReadAllText(path), @"(?m)^[ \t]*(data_dir|cache_dir)[ \t]*=");
            }
            catch (IOException) { return true; }
            catch (UnauthorizedAccessException) { return true; }
        }

        static string Space(long available, bool custom, bool cache)
        {
            if (custom) return "转换约需 190 GB。已修改数据或缓存位置，请在 EngineHook「文件夹」中核对目标盘空间。";
            if (available < 0) return "无法读取磁盘空间。首次转换前请确认缓存盘约有 190 GB 空间。";
            string free = (available / 1000000000.0).ToString("F1") + " GB";
            if (!cache && available < ConversionSpace)
                return "当前盘剩余 " + free + "，首次转换约需 190 GB。请先在 EngineHook「文件夹」中更换缓存盘或释放空间。";
            return "当前盘剩余 " + free + "。首次完整转换约需 190 GB，各变体独立占用。";
        }

        static string Description(Edition item, GpuVendor vendor)
        {
            string note = vendor == GpuVendor.Intel ? "上游 Intel 实验版暂不能进入游戏。"
                : vendor != GpuVendor.Unknown && vendor != item.Gpu ? "此版本与检测到的显卡不匹配。" : "";
            if (item.Id == "zh") note += "Canglangzi 中文核心包，中文通道已冻结。新版仅有源码，OptiScaler、DLSS/XeSS 和帧生成组件需另装。";
            else note += item.Id == "nvidia" ? "SavageCore NVIDIA 实验版。" : "SavageCore AMD 版。";
            return note + "需 AVX2、光追及 Resizable BAR。打开独立界面后手动准备，首次转换可能超过 45 分钟。";
        }

        static bool CanCreate(string path)
        {
            try { File.GetAttributes(path); return false; }
            catch (FileNotFoundException) { return true; }
            catch (DirectoryNotFoundException) { return true; }
            catch (IOException) { return false; }
            catch (UnauthorizedAccessException) { return false; }
        }

        public static object Status(string baseDir, string game, GpuVendor vendor)
        {
            string parent = Parent(baseDir);
            bool plain = NativePackage.IsPlainDirectory(parent);
            bool usable = plain || CanCreate(parent);
            long available = FreeBytes(parent);
            var variants = Editions.Select(item => {
                string root = Path.Combine(parent, item.Id);
                bool installed = plain && Valid(root, item, false);
                bool empty = usable && CanCreate(root);
                bool custom = installed && CustomFolders(root);
                string dataDir = Path.Combine(root, "data");
                bool hasData = installed && !custom && NativePackage.IsPlainDirectory(dataDir);
                bool cache = hasData && NativePackage.IsPlainDirectory(Path.Combine(dataDir, "cache"));
                string data = !installed && !empty ? "目录已占用或文件不完整，保留现有内容。"
                    : custom ? "已自定义路径。请在 EngineHook 中管理转换数据和存档。"
                    : cache ? "检测到 data/cache。转换进度及完整性由 EngineHook 核对。"
                    : "转换数据在 data/cache，存档在 data/saves。已有进度可在独立界面继续。";
                return new {
                    id = item.Id, label = item.Label, root, installed,
                    version = installed ? item.Version : "", latest = item.Version, source = item.Source,
                    description = Description(item, vendor), data, space = Space(available, custom, cache),
                    mods = item.Id == "zh" ? "模组兼容性请核对中文包内的 modding.md，不导入其他线路的插件。"
                        : "3.3 支持 VISE、ASI 和 DLL。仅使用可信的兼容插件，数据模组放在本版 data/mods，不与其他线路共用。",
                    canInstall = empty && (available < 0 || available >= InstallSpace),
                    canOpen = installed, canFolder = plain && NativePackage.IsPlainDirectory(root), canOpenData = hasData, sameGpu = item.Gpu == vendor
                };
            }).OrderByDescending(x => x.sameGpu).ThenByDescending(x => x.installed).ToArray();
            var first = variants[0];
            return new {
                id = "enginehook", name = "EngineHook", first.source, first.root, first.installed,
                first.version, first.latest, first.description, first.mods, first.data, first.space,
                first.canInstall, first.canOpen, first.canFolder, first.canOpenData, variants
            };
        }

        static void Stage(string zip, string stage, Edition item, string game)
        {
            using (var file = File.OpenRead(zip)) {
                if (file.Length != item.Size || !NativePackage.Match(zip, item.ZipSha))
                    throw new IOException("EngineHook 压缩包与官方 SHA-256 不匹配。");
                NativePackage.Extract(zip, stage);
            }
            if (!Valid(stage, item, true)) throw new IOException("EngineHook 包内程序或运行库与所选版本不匹配。");
            if (!string.IsNullOrEmpty(game) && Path.IsPathRooted(game) &&
                File.Exists(Path.Combine(game, "game_scarlett_master.exe"))) {
                // JSON's escaped path string is a TOML basic string too.
                string path = new JavaScriptSerializer().Serialize(Path.GetFullPath(game));
                File.WriteAllText(Path.Combine(stage, "enginehook.toml"), "[paths]\r\ngame_dir = " + path + "\r\n", new UTF8Encoding(false));
            }
        }

        static string Install(string parent, string root, Edition item, string game, Action<long, long> progress)
        {
            if (!CanCreate(root)) throw new IOException("EngineHook 目标目录已存在，未覆盖任何文件。");
            long free = FreeBytes(parent);
            if (free >= 0 && free < InstallSpace) throw new IOException("请预留至少 200 MiB 用于下载和解压 EngineHook。");
            string work = Path.Combine(parent, ".install-" + Guid.NewGuid().ToString("N"));
            string zip = Path.Combine(work, "release.zip");
            string stage = Path.Combine(work, "stage");
            Directory.CreateDirectory(work);
            try {
                NativePackage.Fetch(item.Url, zip, item.Size, item.ZipSha, progress);
                Stage(zip, stage, item, game);
                Directory.Move(stage, root);
                return "EngineHook " + item.Version + " 已独立安装。请打开启动器，核对转换空间和模组后手动准备。";
            }
            finally {
                try { if (NativePackage.IsPlainDirectory(work)) Directory.Delete(work, true); }
                catch (IOException) { }
                catch (UnauthorizedAccessException) { }
            }
        }

        public static string Run(string baseDir, string game, string op, string value, Action<long,long> progress)
        {
            var item = string.IsNullOrEmpty(value) ? Editions[0] : Editions.FirstOrDefault(x => x.Id == value);
            if (item == null) throw new ArgumentException("未知的 EngineHook 版本。");
            if (op == "native-source") {
                using (Process.Start(new ProcessStartInfo(item.Source) { UseShellExecute = true })) { }
                return "已打开 EngineHook 发布页。";
            }
            string parent = Parent(baseDir);
            if (op == "native-install") Directory.CreateDirectory(parent);
            if (!NativePackage.IsPlainDirectory(parent)) throw new IOException("EngineHook 安装目录不存在或为链接。");
            string root = Path.Combine(parent, item.Id);
            if (op == "native-install") return Install(parent, root, item, game, progress);
            if (!NativePackage.IsPlainDirectory(root)) throw new IOException("未找到此 EngineHook 版本的独立目录。");
            if (op == "native-data" || op == "native-folder") {
                string dir = op == "native-data" ? Path.Combine(root, "data") : root;
                if (!NativePackage.IsPlainDirectory(dir) || (op == "native-data" && CustomFolders(root)))
                    throw new IOException("请通过 EngineHook 的文件夹页面管理数据。");
                using (Process.Start(new ProcessStartInfo(dir) { UseShellExecute = true })) { }
                return "已打开目录。";
            }
            if (op == "native-verify") {
                if (!Valid(root, item, true)) throw new IOException("程序或运行库与收录的 EngineHook 版本不符，原目录已保留。");
                return "EngineHook " + item.Version + " " + item.Label + " 文件校验通过。";
            }
            if (op != "native-open") throw new ArgumentException("未知的 EngineHook 操作。");
            string exe = Path.Combine(root, Exe);
            using (var lockFile = File.OpenRead(exe)) {
                if (!Valid(root, item, true)) throw new IOException("EngineHook 程序或运行库校验失败，未启动。请核对安装目录。");
                using (Process.Start(new ProcessStartInfo(exe) { UseShellExecute = false, WorkingDirectory = root })) { }
            }
            return "已打开 EngineHook。请在其界面中准备转换并启动游戏。";
        }
    }
}
