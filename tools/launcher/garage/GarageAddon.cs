using System;
using System.Collections.Generic;
using System.IO;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;

namespace LarpZhLauncher
{
internal static class GarageAddon
{
    static readonly Dictionary<string, string> Files = new Dictionary<string, string>(
        StringComparer.OrdinalIgnoreCase) { { @"plugins\GBTGarage.dll", "GaragePlugin" },
                                            { @"plugins\GBTGarageDisplay.exe", "GarageDisplay" },
                                            { @"plugins\GBTGarage-NOTICE.txt", "GarageNotice" },
                                            { @"plugins\GBTGarage-LICENSE.txt", "GarageLicense" },
                                            { @"plugins\GBTGarage-SDK-LICENSE.txt", "GarageSdkLicense" } };

    public static bool IsAddonFile(string relative)
    {
        return Files.ContainsKey(relative.Replace('/', '\\'));
    }

    static bool Same(string path, Stream resource)
    {
        if (!File.Exists(path) || new FileInfo(path).Length != resource.Length)
            return false;
        using (var sha = SHA256.Create()) using (var existing = File.OpenRead(path)) return Convert.ToBase64String(
            sha.ComputeHash(existing)) == Convert.ToBase64String(sha.ComputeHash(resource));
    }

    public static void Stage(string data)
    {
        foreach (var pair in Files)
            using (var resource = Assembly.GetExecutingAssembly().GetManifestResourceStream(pair.Value))
            {
                if (resource == null)
                    throw new IOException("缺少内置车库文件 " + pair.Value);
                string path = Path.Combine(data, pair.Key);
                if (Same(path, resource))
                    continue;
                resource.Position = 0;
                Directory.CreateDirectory(Path.GetDirectoryName(path));
                string tmp = path + "." + Guid.NewGuid().ToString("N") + ".tmp";
                try
                {
                    using (var output = File.Create(tmp)) resource.CopyTo(output);
                    if (File.Exists(path))
                        File.Replace(tmp, path, null);
                    else
                        try
                        {
                            File.Move(tmp, path);
                        }
                        catch (IOException)
                        {
                            resource.Position = 0;
                            if (!Same(path, resource))
                                throw;
                        }
                }
                finally
                {
                    if (File.Exists(tmp))
                        File.Delete(tmp);
                }
            }
    }

    internal static bool IsMenyooProxy(string path)
    {
        if (!File.Exists(path))
            return false;
        var info = new FileInfo(path);
        if (info.Length < 4096 || info.Length > 64 * 1024 * 1024)
            return false;
        string content = Encoding.ASCII.GetString(File.ReadAllBytes(path));
        return content.Contains("MenyooDX12ProxyMarker") || content.Contains("menyoo_proxy.log");
    }

    internal static string ExternalLoader(string root)
    {
        foreach (string runner in new[] { Path.Combine(root, "bin"), root })
        {
            if (IsMenyooProxy(Path.Combine(runner, "dxgi.dll")) || IsMenyooProxy(Path.Combine(runner, "version.dll")))
                return runner;
            string mods = Path.Combine(runner, "mods");
            if (File.Exists(Path.Combine(mods, "menyoo.dll")) ||
                (runner != root && File.Exists(Path.Combine(mods, Menyoo.Dll))))
                return mods;
        }
        return null;
    }

    public static int Sync(string root)
    {
        var loaders = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        string mods = Path.Combine(root, "mods");
        if (File.Exists(Path.Combine(mods, Menyoo.Dll)))
            loaders.Add(mods);
        string external = ExternalLoader(root);
        if (external != null)
            loaders.Add(external);
        var installed = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (string loader in loaders)
        {
            string data = Path.Combine(loader, "menyooStuff");
            if (!Directory.Exists(data))
                data = Path.Combine(Path.GetDirectoryName(loader), "menyooStuff");
            if (!File.Exists(Path.Combine(data, "names.json")))
                continue;
            string modeFile = Path.Combine(data, "install_mode.txt");
            string mode = File.Exists(modeFile) ? File.ReadAllText(modeFile).Trim().ToLowerInvariant() : "trainer";
            if (mode != "trainer" && mode != "both")
                continue;
            if (installed.Add(data))
                Stage(data);
        }
        return installed.Count;
    }
}
}
