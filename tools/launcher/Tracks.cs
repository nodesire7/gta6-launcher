// 显卡识别 + 运行线路定义。
//
// 八条线路的来源和安装目录由 Tracks.All 定义。AMD 旧版使用只读归档，
// Delusion 2 独立安装。WorldSmith 是修改器，不计入启动线路。

using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using Microsoft.Win32;

namespace LarpZhLauncher
{

    internal enum Dx12Support { Available, Unsupported, RuntimeMissing, Unknown }

    internal static class Dx12Probe
    {
        const int NotFound = unchecked((int)0x887A0002), Unsupported = unchecked((int)0x887A0004);
        const int FeatureLevel120 = 0xc000;
        static readonly Guid Factory1 = new Guid("770aae78-f26f-4dba-a829-253c83d1b387");
        static readonly Guid Device = new Guid("189819f1-1db6-4b57-be54-1821339b85f7");

        [DllImport("dxgi.dll"), DefaultDllImportSearchPaths(DllImportSearchPath.System32)]
        static extern int CreateDXGIFactory1(ref Guid iid, out IntPtr factory);
        [DllImport("d3d12.dll"), DefaultDllImportSearchPaths(DllImportSearchPath.System32)]
        static extern int D3D12CreateDevice(IntPtr adapter, int level, ref Guid iid, IntPtr noDevice);

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        struct AdapterDesc1
        {
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string Description;
            public uint VendorId, DeviceId, SubSystemId, Revision;
            public UIntPtr VideoMemory, SystemMemory, SharedMemory;
            public uint LuidLow, LuidHigh, Flags;
        }

        [UnmanagedFunctionPointer(CallingConvention.StdCall)]
        delegate int EnumAdapters1(IntPtr factory, uint index, out IntPtr adapter);
        [UnmanagedFunctionPointer(CallingConvention.StdCall)]
        delegate int GetDesc1(IntPtr adapter, out AdapterDesc1 desc);

        // IDXGIFactory1::EnumAdapters1 (slot 12), IDXGIAdapter1::GetDesc1 (slot 10).
        static Delegate Method(IntPtr instance, int slot, Type type)
        {
            return Marshal.GetDelegateForFunctionPointer(Marshal.ReadIntPtr(Marshal.ReadIntPtr(instance), slot * IntPtr.Size), type);
        }

        public static Dx12Support Check()
        {
            IntPtr factory = IntPtr.Zero;
            try
            {
                Guid factoryId = Factory1, deviceId = Device;
                if (CreateDXGIFactory1(ref factoryId, out factory) < 0) return Dx12Support.Unknown;
                var next = (EnumAdapters1)Method(factory, 12, typeof(EnumAdapters1));
                bool inconclusive = false;
                for (uint index = 0; ; index++)
                {
                    IntPtr adapter;
                    int status = next(factory, index, out adapter);
                    if (status == NotFound) break;
                    if (status < 0) return Dx12Support.Unknown;
                    try
                    {
                        AdapterDesc1 desc;
                        if (((GetDesc1)Method(adapter, 10, typeof(GetDesc1)))(adapter, out desc) < 0)
                        { inconclusive = true; continue; }
                        if ((desc.Flags & 2) != 0) continue; // DXGI_ADAPTER_FLAG_SOFTWARE
                        // A null output pointer tests capability without allocating a device.
                        int hr = D3D12CreateDevice(adapter, FeatureLevel120, ref deviceId, IntPtr.Zero);
                        if (hr >= 0) return Dx12Support.Available;
                        if (hr != Unsupported) inconclusive = true;
                    }
                    finally { Marshal.Release(adapter); }
                }
                return inconclusive ? Dx12Support.Unknown : Dx12Support.Unsupported;
            }
            catch (DllNotFoundException) { return Dx12Support.RuntimeMissing; }
            catch (EntryPointNotFoundException) { return Dx12Support.RuntimeMissing; }
            catch (COMException) { return Dx12Support.Unknown; }
            catch (BadImageFormatException) { return Dx12Support.Unknown; }
            finally { if (factory != IntPtr.Zero) Marshal.Release(factory); }
        }
    }

    internal enum GpuVendor { Unknown, Nvidia, Amd, Intel }

    /// <summary>本机显卡信息（只用注册表/ WMI 的只读查询）。</summary>
    internal sealed class GpuInfo
    {
        public string Name = "";
        public int MemoryMb;
        public GpuVendor Vendor = GpuVendor.Unknown;

        public bool Known { get { return Name.Length > 0; } }

        public string VendorName
        {
            get
            {
                switch (Vendor)
                {
                    case GpuVendor.Nvidia: return "NVIDIA";
                    case GpuVendor.Amd: return "AMD";
                    case GpuVendor.Intel: return "Intel";
                    default: return "未知";
                }
            }
        }

        public string Display
        {
            get
            {
                if (!Known) return "（识别不到显卡）";
                return Name + (MemoryMb > 0 ? "  " + MemoryMb + " MB" : "");
            }
        }

        static bool IsVirtual(string name)
        {
            string lower = name.ToLowerInvariant();
            string[] bad = { "virtual", "remote", "idd", "parsec", "oray", "todesk", "gameviewer",
                             "microsoft basic", "mirror", "display link", "sunlogin", "anydesk" };
            foreach (string word in bad) if (lower.Contains(word)) return true;
            return false;
        }

        static GpuVendor VendorOf(string name)
        {
            string lower = name.ToLowerInvariant();
            if (lower.Contains("nvidia") || lower.Contains("geforce") || lower.Contains("quadro")
                || lower.Contains("rtx") || lower.Contains("gtx") || lower.Contains("tesla")) return GpuVendor.Nvidia;
            if (lower.Contains("amd") || lower.Contains("radeon") || lower.Contains("ati ")) return GpuVendor.Amd;
            if (lower.Contains("intel") || lower.Contains("arc ") || lower.Contains("iris") || lower.Contains("uhd graphics")) return GpuVendor.Intel;
            return GpuVendor.Unknown;
        }

        /// <summary>先查显示适配器类的注册表项（能拿到显存），再退回 WMI。</summary>
        public static GpuInfo Detect()
        {
            var found = new List<GpuInfo>();

            try
            {
                const string classKey = @"SYSTEM\CurrentControlSet\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}";
                using (RegistryKey root = Registry.LocalMachine.OpenSubKey(classKey))
                {
                    if (root != null)
                    {
                        foreach (string sub in root.GetSubKeyNames())
                        {
                            using (RegistryKey key = root.OpenSubKey(sub))
                            {
                                if (key == null) continue;
                                string desc = key.GetValue("DriverDesc") as string;
                                if (string.IsNullOrEmpty(desc) || IsVirtual(desc)) continue;

                                GpuVendor vendor = VendorOf(desc);
                                if (vendor == GpuVendor.Unknown) continue;

                                int mb = 0;
                                object qword = key.GetValue("HardwareInformation.qwMemorySize");
                                if (qword is long) mb = (int)((long)qword / 1048576);
                                if (mb == 0)
                                {
                                    object dword = key.GetValue("HardwareInformation.MemorySize");
                                    if (dword is int) mb = (int)((long)(int)dword / 1048576);
                                }

                                found.Add(new GpuInfo { Name = desc, MemoryMb = mb, Vendor = vendor });
                            }
                        }
                    }
                }
            }
            catch { }

            if (found.Count == 0) found = DetectWmi();
            if (found.Count == 0) return new GpuInfo();

            // 显存最大的那块就是主显卡（独显优先于核显）
            GpuInfo best = found[0];
            foreach (GpuInfo gpu in found) if (gpu.MemoryMb > best.MemoryMb) best = gpu;
            return best;
        }

        static List<GpuInfo> DetectWmi()
        {
            var list = new List<GpuInfo>();
            try
            {
                using (var searcher = new System.Management.ManagementObjectSearcher(
                    "SELECT Name, AdapterRAM FROM Win32_VideoController"))
                {
                    foreach (System.Management.ManagementObject item in searcher.Get())
                    {
                        string name = item["Name"] as string;
                        if (string.IsNullOrEmpty(name) || IsVirtual(name)) continue;
                        GpuVendor vendor = VendorOf(name);
                        if (vendor == GpuVendor.Unknown) continue;

                        int mb = 0;
                        object ram = item["AdapterRAM"];
                        if (ram != null) { try { mb = (int)(Convert.ToInt64(ram) / 1048576); } catch { } }
                        list.Add(new GpuInfo { Name = name, MemoryMb = mb, Vendor = vendor });
                    }
                }
            }
            catch { }
            return list;
        }
    }

    /// <summary>一条运行线路。</summary>
    internal sealed class TrackInfo
    {
        public string Id;          // nvidia / amd / lowvram / trainer
        public string Project;     // 左列显示的项目名（Larp / larp-amd / ...）
        public string Name;        // 官方（NVIDIA）
        public string Repo;        // owner/name
        public string Folder;      // 安装目录名
        public string Blurb;       // 一行为说明
        public GpuVendor Targets;  // 面向的显卡品牌，与线路推荐顺序分开
        public bool NeedsLarpFiles; // 是否要在已有 larp 目录上覆盖

        public string PageUrl { get { return Updater.WebBase(Repo) + "releases/latest"; } }
    }

    internal static class Tracks
    {
        public static readonly TrackInfo[] All =
        {
            // Source identifiers are fixed here. Independent hosts never depend on a GitHub speed test.
            new TrackInfo
            {
                Id = "nvidia", Project = "Larp", Name = "官方 NVIDIA", Repo = Updater.Repo, Folder = "Larp",
                Targets = GpuVendor.Nvidia, Blurb = "git.larpcity.xyz/larpcity/larp"
            },
            new TrackInfo
            {
                Id = "amd", Project = "larp-amd", Name = "AMD", Repo = Updater.AmdArchive, Folder = "Larp-AMD",
                Targets = GpuVendor.Amd, Blurb = "GTA HUB · iceboerg00 官方包只读归档"
            },
            new TrackInfo
            {
                Id = VodkaRdnaRuntime.Id, Project = "VODKA RDNA", Name = "VODKA RDNA（AMD）", Repo = VodkaRdnaRuntime.Repo,
                Folder = "VODKA-RDNA", Targets = GpuVendor.Amd, Blurb = VodkaRdnaRuntime.Repo
            },
            new TrackInfo
            {
                Id = "victory", Project = "VIctory Bogdy", Name = "VIctory Bogdy（AMD）", Repo = "git.victorybogdy.com/victory-bogdy/victory-bogdy",
                Folder = "Larp-Victory", Targets = GpuVendor.Amd, Blurb = "git.victorybogdy.com/victory-bogdy/victory-bogdy"
            },
            new TrackInfo
            {
                Id = "lowvram", Project = "DelusionFix", Name = "低配显存", Repo = DelusionRuntime.Repo, Folder = "Larp-Delusion",
                Targets = GpuVendor.Nvidia, Blurb = "Delusion 2 · 独立安装"
            },
            new TrackInfo
            {
                Id = "morebetter", Project = "More Better", Name = "More Better（通用）", Repo = Updater.MoreBetterRepo,
                Folder = "Larp-MoreBetter", Targets = GpuVendor.Unknown, Blurb = "larp-more-better（larp-frontier）"
            },
            new TrackInfo
            {
                Id = "vodka", Project = "VODKA", Name = "VODKA（NVIDIA RTX）", Repo = VodkaRuntime.Repo, Folder = "VODKA",
                Targets = GpuVendor.Nvidia, Blurb = VodkaRuntime.Repo
            },
            new TrackInfo
            {
                Id = VodkaContinuedRuntime.Id, Project = "Vodka Continued", Name = "Vodka Continued（稳定版）", Repo = VodkaContinuedRuntime.Repo, Folder = "VODKA-CONTINUED",
                Targets = GpuVendor.Unknown, Blurb = "VODKA 社区维护分支 · 仅稳定版"
            },
            new TrackInfo
            {
                Id = "trainer", Project = "WorldSmith", Name = "修改器", Repo = "WorldSmith/WorldSmithTrainerVI", Folder = "",
                Targets = GpuVendor.Unknown, Blurb = "WorldSmith/WorldSmithTrainerVI"
            },
        };

        public static TrackInfo ById(string id)
        {
            foreach (TrackInfo track in All) if (track.Id == id) return track;
            return All[0];
        }

        public static TrackInfo Recommended(GpuInfo gpu)
        {
            if (gpu != null && gpu.Vendor == GpuVendor.Nvidia) return ById(VodkaContinuedRuntime.Id);
            if (gpu != null && gpu.Vendor == GpuVendor.Amd) return ById("victory");
            return ById("nvidia");
        }

        public static TrackInfo SecondaryRecommendation(GpuInfo gpu)
        {
            return gpu != null && gpu.Vendor == GpuVendor.Nvidia ? ById("morebetter") : null;
        }

        static bool IsTrack(string id)
        {
            return id != "trainer" && All.Any(t => t.Id == id);
        }

        // Respect explicit choices first. Only use the directory scan as a fallback.
        public static string InitialTrack(GpuInfo gpu, string saved, string manual, string detected,
                                          Func<TrackInfo, bool> installed)
        {
            if (IsTrack(saved)) return saved;
            if (IsTrack(manual)) return manual;
            var primary = Recommended(gpu);
            if (gpu != null && (gpu.Vendor == GpuVendor.Nvidia || gpu.Vendor == GpuVendor.Amd))
            {
                if (installed(primary)) return primary.Id;
                var secondary = SecondaryRecommendation(gpu);
                if (secondary != null && installed(secondary)) return secondary.Id;
            }
            return IsTrack(detected) ? detected : primary.Id;
        }

        public static string RootFor(string gameDir, TrackInfo track)
        {
            if (string.IsNullOrEmpty(gameDir) || track == null) return null;
            return Path.Combine(gameDir, track.Folder);
        }

        // ------------------------------------------------------------------ 选包
        // 全部基于 release 的真实文件列表，按名字里的关键词挑，不按模板拼。

        public static string PickOfficial(List<string> names, bool updateOnly)
        {
            string wanted = updateOnly ? "update" : "full";
            var windows = names.Where(n => Regex.IsMatch(n,
                @"^larp-[A-Za-z0-9._-]+-windows(?:-nvidia)?-(?:full|update)\.zip\z",
                RegexOptions.IgnoreCase) && !Regex.IsMatch(n, @"-(?:amd|arc|linux)-", RegexOptions.IgnoreCase)).ToList();
            return windows.FirstOrDefault(n => n.EndsWith("-" + wanted + ".zip", StringComparison.OrdinalIgnoreCase))
                ?? windows.FirstOrDefault(n => n.EndsWith("-full.zip", StringComparison.OrdinalIgnoreCase));
        }

        public static string PickAmd(List<string> names)
        {
            var pool = names.Where(n => n.ToLowerInvariant().EndsWith(".zip")).ToList();
            string hit = pool.FirstOrDefault(n => n.ToLowerInvariant().Contains("amd-fix"));
            if (hit != null) return hit;
            hit = pool.FirstOrDefault(n => n.ToLowerInvariant().Contains("amd"));
            if (hit != null) return hit;
            return pool.FirstOrDefault();
        }

        public static string PickDelusion(List<string> names, int vramMb)
        {
            var pool = names.Where(n => n.ToLowerInvariant().EndsWith(".zip")).ToList();
            bool lowVram = vramMb > 0 && vramMb < 10240;
            if (lowVram)
            {
                string eight = pool.FirstOrDefault(n => n.ToLowerInvariant().Contains("8gb"));
                if (eight != null) return eight;
            }
            string normal = pool.FirstOrDefault(n => !n.ToLowerInvariant().Contains("8gb"));
            if (normal != null) return normal;
            return pool.FirstOrDefault();
        }

        /// <summary>给界面看的一句话：这个 release 该下哪个文件。</summary>
        /// <summary>选包：按上游给的文件名挑，不做任何改名/拼名。</summary>
        public static string PickFor(TrackInfo track, List<string> names, int vramMb, bool updateOnly)
        {
            if (track == null || names == null || names.Count == 0) return null;
            var lower = new List<string>();
            foreach (string name in names) lower.Add(name.ToLowerInvariant());

            if (track.Id == "vodka") return names.FirstOrDefault(n => string.Equals(n, VodkaRuntime.Asset, StringComparison.OrdinalIgnoreCase));
            if (track.Id == VodkaContinuedRuntime.Id) return names.FirstOrDefault(n => string.Equals(n, VodkaContinuedRuntime.Asset, StringComparison.OrdinalIgnoreCase));
            if (track.Id == VodkaRdnaRuntime.Id) return names.FirstOrDefault(n => string.Equals(n, VodkaRdnaRuntime.Asset, StringComparison.OrdinalIgnoreCase));
            if (track.Id == "trainer")
            {
                int i = lower.IndexOf("worldsmith.dll");
                if (i >= 0) return names[i];
                for (int k = 0; k < names.Count; k++)
                    if (lower[k].EndsWith(".dll") && lower[k] != "winmm.dll") return names[k];
                for (int k = 0; k < names.Count; k++)
                    if (lower[k].EndsWith(".dll")) return names[k];
                return null;
            }

            // 目录：排除 linux，其余 zip 都算
            var zips = new List<int>();
            for (int k = 0; k < names.Count; k++)
                if (lower[k].EndsWith(".zip") && !lower[k].Contains("linux")) zips.Add(k);
            if (zips.Count == 0) return null;

            if (track.Id == "nvidia") return PickOfficial(names, updateOnly);
            if (track.Id == "amd") return names.FirstOrDefault(n => n.Equals(Updater.AmdAsset, StringComparison.OrdinalIgnoreCase));
            if (track.Id == "lowvram") return null; // Delusion 2 has its own installer.
            if (track.Id == "morebetter")
                return names.FirstOrDefault(n => Regex.IsMatch(n, @"^LarpMoreBetter-[0-9.]+\.zip\z", RegexOptions.IgnoreCase));
            return names[zips[0]];
        }
    }
}
