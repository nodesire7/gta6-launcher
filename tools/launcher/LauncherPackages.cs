using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Net;
using System.Security.Cryptography;
using System.Text.RegularExpressions;

namespace LarpZhLauncher
{
    internal sealed class LauncherPackage
    {
        public string Tag, Url, Digest;

        // GitHub's latest redirect excludes drafts and prereleases. Read the digest from
        // the official asset row even when the actual download goes through a mirror.
        public static LauncherPackage Latest(string repo, bool launcher)
        {
            string baseUrl = "https://github.com/" + repo + "/releases/";
            ServicePointManager.SecurityProtocol |= SecurityProtocolType.Tls12;
            var request = (HttpWebRequest)WebRequest.Create(baseUrl + "latest");
            request.UserAgent = "larp-launcher/" + AppInfo.Version;
            request.Method = "HEAD";
            request.AllowAutoRedirect = false;
            request.Timeout = 15000;
            FastGithubAcceleration.Apply(request);
            string location;
            using (var response = (HttpWebResponse)request.GetResponse())
                location = response.Headers["Location"];
            Uri tagUri;
            if (!Uri.TryCreate(new Uri(baseUrl), location, out tagUri) ||
                !tagUri.AbsoluteUri.StartsWith(baseUrl + "tag/", StringComparison.Ordinal))
                throw new IOException("无法识别 GitHub 正式发行版");
            string tag = tagUri.Segments[tagUri.Segments.Length - 1];
            if (!Regex.IsMatch(tag, @"^v\d+\.\d+\.\d+$")) throw new IOException("最新发行标签：" + tag);
            string html = Updater.GetText(baseUrl + "expanded_assets/" + tag, 20000);
            string filenamePattern = launcher ? @"^GTA6-Launcher-.*\.exe$" : @"^Menyoo.*Windows.*x64.*\.zip$";
            foreach (Match row in Regex.Matches(html, @"<li\b[^>]*>.*?</li>", RegexOptions.Singleline))
            {
                Match href = Regex.Match(row.Value, "href=\"/" + Regex.Escape(repo + "/releases/download/" + tag + "/") + "([A-Za-z0-9._-]+)\"");
                if (!href.Success || !Regex.IsMatch(href.Groups[1].Value, filenamePattern, RegexOptions.IgnoreCase)) continue;
                Match hash = Regex.Match(row.Value, @"\bsha256:([a-fA-F0-9]{64})\b");
                if (!hash.Success) throw new IOException("发行文件缺少 SHA256");
                return new LauncherPackage { Tag = tag, Url = baseUrl + "download/" + tag + "/" + href.Groups[1].Value, Digest = hash.Groups[1].Value };
            }
            throw new IOException("此发行版没有匹配的 Windows 文件：" + tag);
        }
    }

    internal static class Menyoo
    {
        public const string Repo = "joeplenty/menyoo-dx12";
        public const string Dll = "MenyooDX12.dll";
        const string Parked = "worldsmith.dll.gbt-menyoo-off";

        public static bool ValidMode(string mode) { return mode == "trainer" || mode == "online" || mode == "both"; }

        public static string InstalledMode(string mods)
        {
            string marker = Path.Combine(mods, "menyooStuff", "install_mode.txt");
            if (!File.Exists(marker)) return "trainer"; // Older managed installations were trainer-only.
            string mode = File.ReadAllText(marker).Trim().ToLowerInvariant();
            return ValidMode(mode) ? mode : null;
        }

        public static string ModeLabel(string mode)
        {
            return mode == "both" ? "修改器＋联机" : mode == "online" ? "仅联机" : mode == "trainer" ? "仅修改器" : "模式未知";
        }

        public static string InstalledTag(string mods)
        {
            try { return File.ReadAllText(Path.Combine(mods, "menyooStuff", "version.txt")).Trim(); }
            catch (IOException) { return ""; }
            catch (UnauthorizedAccessException) { return ""; }
        }

        public static string WorldSmithPath(string mods)
        {
            return Path.Combine(mods, File.Exists(Path.Combine(mods, Dll)) || File.Exists(Path.Combine(mods,Parked)) ? Parked : "worldsmith.dll");
        }

        public static bool WorldSmithParked(string mods) { return File.Exists(Path.Combine(mods,Parked)); }

        public static void SetWorldSmithParked(string mods, bool park)
        {
            using (LockMods(mods))
                File.Move(Path.Combine(mods, park ? "worldsmith.dll" : Parked), Path.Combine(mods, park ? Parked : "worldsmith.dll"));
        }

        // Switching only touches the selected track's two known DLLs.
        public static void Switch(string mods, bool enable)
        {
            using (LockMods(mods)) SwitchFiles(mods, enable);
        }

        static FileStream LockMods(string mods)
        {
            return new FileStream(Path.Combine(mods, ".gbt-menyoo.lock"), FileMode.OpenOrCreate,
                FileAccess.ReadWrite, FileShare.None, 1, FileOptions.DeleteOnClose);
        }

        static void SwitchFiles(string mods, bool enable)
        {
            string active = Path.Combine(mods, Dll);
            string inactive = active + ".disabled";
            string world = Path.Combine(mods, "worldsmith.dll");
            string parked = Path.Combine(mods, Parked);
            string source = enable ? world : parked;
            string dest = enable ? parked : world;
            bool moved = File.Exists(source);
            if (moved) File.Move(source, dest);
            try { File.Move(enable ? inactive : active, enable ? active : inactive); }
            catch { if (moved) File.Move(dest, source); throw; }
        }

        // Keep one official archive. Recheck its digest against the current release
        // before using it, retaining the same read handle through ZIP verification.
        static ZipArchive OpenOfficialArchive(LauncherPackage package, Action<long,long> progress)
        {
            string cache = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "GBTGame", "Launcher", "Menyoo");
            Directory.CreateDirectory(cache);
            string current = Path.Combine(cache, "release.zip");
            FileStream stream = null;
            string staged = null;
            try
            {
                if (File.Exists(current))
                {
                    stream = File.Open(current, FileMode.Open, FileAccess.Read, FileShare.Read | FileShare.Delete);
                    if (!String.Equals(StreamHash(stream), package.Digest, StringComparison.OrdinalIgnoreCase))
                    {
                        stream.Dispose();
                        stream = null;
                    }
                }
                if (stream == null)
                {
                    staged = Path.Combine(cache, Guid.NewGuid().ToString("N") + ".zip");
                    Updater.DownloadVerified(package.Url, staged, package.Digest, 180000, progress);
                    stream = File.Open(staged, FileMode.Open, FileAccess.Read, FileShare.Read | FileShare.Delete);
                    try
                    {
                        if (File.Exists(current)) File.Replace(staged, current, null);
                        else File.Move(staged, current);
                    }
                    catch (IOException) { /* A concurrent verification can publish its copy first. */ }
                }
                stream.Position = 0;
                var archive = new ZipArchive(stream, ZipArchiveMode.Read);
                stream = null; // The returned archive now owns the handle.
                return archive;
            }
            finally
            {
                if (stream != null) stream.Dispose();
                if (staged != null && File.Exists(staged)) File.Delete(staged);
            }
        }

        static string StreamHash(Stream stream)
        {
            using (var sha = SHA256.Create()) return BitConverter.ToString(sha.ComputeHash(stream)).Replace("-", "");
        }

        static ZipArchiveEntry ModeBinary(ZipArchive zip, string mode)
        {
            string variant = "bins/" + mode + "/dxgi.dll";
            var matches = zip.Entries.Where(e => e.FullName == variant || e.FullName.EndsWith("/" + variant, StringComparison.Ordinal)).ToList();
            if (matches.Count != 1) throw new InvalidDataException("发行包未包含唯一的模式文件：" + variant);
            return matches[0];
        }

        static bool MatchesBinary(string dll, ZipArchiveEntry official)
        {
            var file = new FileInfo(dll);
            if (!file.Exists || file.Length != official.Length) return false;
            using (var expected = official.Open())
                return String.Equals(Updater.Hash(dll), StreamHash(expected), StringComparison.OrdinalIgnoreCase);
        }

        static ushort GamePort(string directory)
        {
            string path = Path.Combine(directory, "menyooStuff", "menyooConfig.ini");
            ushort port = 7788;
            if (!File.Exists(path)) return port;
            bool coop = false;
            foreach (string raw in File.ReadLines(path))
            {
                string line = raw.Split(new[] { ';', '#' }, 2)[0].Trim();
                if (line.StartsWith("["))
                {
                    coop = String.Equals(line, "[coop]", StringComparison.OrdinalIgnoreCase);
                    continue;
                }
                if (!coop) continue;
                int separator = line.IndexOf('=');
                if (separator < 0 || !String.Equals(line.Substring(0, separator).Trim(), "port", StringComparison.OrdinalIgnoreCase)) continue;
                if (!ushort.TryParse(line.Substring(separator + 1).Trim(), out port) || port == 0)
                    throw new InvalidDataException("Menyoo 的联机端口无效，请检查 menyooConfig.ini 中 [coop] 的 port。");
            }
            return port;
        }

        public static object RequireLatestOnline(string root)
        {
            LauncherPackage package;
            try { package = LauncherPackage.Latest(Repo, false); }
            catch (WebException ex) { throw new IOException("无法向 GitHub 确认 Menyoo 最新正式版，请检查网络后重试。", ex); }
            return CheckOnlineInstall(root, package.Tag, () => OpenOfficialArchive(package, null));
        }

        static object CheckOnlineInstall(string root, string tag, Func<ZipArchive> openArchive)
        {
            string runner = Path.GetDirectoryName(Paths.RuntimeExe(root));
            var candidates = new List<string>();
            foreach (string mods in new[] { Path.Combine(root, "mods"), Path.Combine(runner, "mods") }.Distinct(StringComparer.OrdinalIgnoreCase))
                foreach (string name in new[] { Dll, "menyoo.dll" })
                    if (File.Exists(Path.Combine(mods, name))) candidates.Add(Path.Combine(mods, name));
            foreach (string name in new[] { "dxgi.dll", "version.dll" })
                if (GarageAddon.IsMenyooProxy(Path.Combine(runner, name))) candidates.Add(Path.Combine(runner, name));
            if (candidates.Count == 0) throw new IOException("所选线路未启用 Menyoo。联机需要 " + tag + " 的联机组件。");
            if (candidates.Count != 1) throw new IOException("所选线路同时启用了多个 Menyoo 文件。请仅保留一个联机组件。");
            string dll = candidates[0];
            string directory = Path.GetDirectoryName(dll);
            if (!Directory.Exists(Path.Combine(directory, "menyooStuff")) && directory != runner)
                directory = Path.GetDirectoryName(directory);
            string installed = InstalledTag(directory);
            if (!String.Equals(installed.TrimStart('v','V'), tag.TrimStart('v','V'), StringComparison.Ordinal))
                throw new IOException("本机 Menyoo " + (installed.Length == 0 ? "版本未知" : installed) + "，联机需要 " + tag + "。请更新所选线路的联机组件。");
            string mode = InstalledMode(directory);
            if (mode != "both" && mode != "online")
                throw new IOException("所选线路为" + ModeLabel(mode) + "。联机需要 " + tag + " 的“仅联机”或“修改器＋联机”组件。");
            if (!File.Exists(Path.Combine(directory, "menyooStuff", "names.json"))) throw new IOException("Menyoo 数据缺失，请重新安装联机组件。");
            using (var zip = openArchive())
                if (!MatchesBinary(dll, ModeBinary(zip, mode)))
                    throw new IOException("本机联机组件与官方 " + tag + " 的" + ModeLabel(mode) + "文件不符，请重新安装。");
            return new { version = tag, gamePort = GamePort(directory),
                inviteFile = Path.Combine(directory, "menyooStuff", "coop_invite.txt") };
        }

        public static string InstallLatest(string root, string requestedMode, Action<long,long> progress)
        {
            string mods = Path.Combine(root, "mods");
            if (requestedMode != null && !ValidMode(requestedMode)) throw new ArgumentException("请选择有效的安装模式");
            if (GarageAddon.ExternalLoader(root) != null) throw new IOException("此线路使用外部 Menyoo，请使用原安装器切换模式。");
            Directory.CreateDirectory(mods);
            using (LockMods(mods))
            {
                string previous = InstalledMode(mods);
                string mode = requestedMode ?? previous;
                if (!ValidMode(mode)) throw new InvalidDataException("无法识别当前模式，请在联机模式中重新选择。");
                var package = LauncherPackage.Latest(Repo, false);
                string dll = Path.Combine(mods, Dll);
                bool current = previous == mode && InstalledTag(mods) == package.Tag
                    && File.Exists(Path.Combine(mods, "menyooStuff", "names.json"))
                    && (File.Exists(dll) || File.Exists(dll + ".disabled"));
                if (current)
                {
                    // Already on the latest tag in this mode. Do not download the 50 MB package
                    // again just to compare a binary; the old path made a second click look hung.
                    if (!File.Exists(dll)) SwitchFiles(mods, true);
                }
                else
                using (var zip = OpenOfficialArchive(package, progress))
                {
                    InstallLocked(mods, zip, package.Tag, mode);
                }
                try { MenyooZh.Ensure(mods); } catch { }
                try { MenyooZh.EnsureLocations(mods); } catch { }
                try { MenyooZh.EnsureDataTranslations(mods); } catch { }
                return package.Tag;
            }
        }

        static void InstallLocked(string mods, ZipArchive zip, string tag, string mode)
        {
            string temp = Path.Combine(mods, ".gbt-menyoo-" + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(temp);
            var added = new List<string>();
            var backups = new Dictionary<string, string>();
            bool committed = false;
            try
            {
                string variant = "bins/" + mode + "/dxgi.dll";
                var binary = ModeBinary(zip, mode);
                string prefix = binary.FullName.Substring(0, binary.FullName.Length - variant.Length) + "menyooStuff/";
                if (zip.GetEntry(prefix + "names.json") == null) throw new IOException("修改器数据不完整");
                string payload = Path.Combine(temp, "payload");
                Directory.CreateDirectory(payload);
                binary.ExtractToFile(Path.Combine(payload, Dll));
                Updater.VerifyPe(Path.Combine(payload, Dll));
                foreach (var entry in zip.Entries)
                {
                    if (!entry.FullName.StartsWith(prefix, StringComparison.Ordinal) || entry.Name.Length == 0) continue;
                    string relative = entry.FullName.Substring(prefix.Length);
                    foreach (string part in relative.Split('/'))
                        if (part.Length == 0 || part == "." || part == ".." || part.EndsWith(".") || part.EndsWith(" ") ||
                            part.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0) throw new IOException("包内路径无效");
                    string target = Path.Combine(payload, "menyooStuff", relative.Replace('/', Path.DirectorySeparatorChar));
                    Directory.CreateDirectory(Path.GetDirectoryName(target));
                    entry.ExtractToFile(target);
                }
                string data = Path.Combine(payload, "menyooStuff");
                File.WriteAllText(Path.Combine(data, "version.txt"), tag);
                File.WriteAllText(Path.Combine(data, "install_mode.txt"), mode);
                if (mode != "online") GarageAddon.Stage(data);
                else
                {
                    string garage = Path.Combine(mods, "menyooStuff", "plugins", "GBTGarage.dll");
                    if (File.Exists(garage))
                    {
                        string backup = Path.Combine(temp, "previous-garage.dll");
                        File.Move(garage, backup);
                        backups.Add(garage, backup);
                    }
                }
                foreach (string file in Directory.GetFiles(data, "*", SearchOption.AllDirectories))
                {
                    string relative = file.Substring(data.Length + 1);
                    string dest = Path.Combine(mods, "menyooStuff", relative);
                    // Keep saves, settings, edited translations and plugin files on upgrades.
                    if (File.Exists(dest) && !IsBundledData(relative)) continue;
                    Put(file, dest, temp, backups, added);
                }
                string active = Path.Combine(mods, Dll);
                bool enabled = File.Exists(active);
                Put(Path.Combine(payload, Dll), enabled ? active : active + ".disabled", temp, backups, added);
                if (!enabled) SwitchFiles(mods, true);
                committed = true;
            }
            catch
            {
                foreach (string file in added) File.Delete(file);
                foreach (var pair in backups)
                {
                    if (File.Exists(pair.Key)) File.Replace(pair.Value, pair.Key, null);
                    else File.Move(pair.Value, pair.Key);
                }
                throw;
            }
            finally
            {
                // Keep remaining backups if a rollback itself encountered an I/O error.
                if (committed || !ContainsBackup(backups))
                    try { Directory.Delete(temp, true); } catch (IOException) { }
            }
        }

        static bool ContainsBackup(Dictionary<string, string> backups)
        {
            foreach (string path in backups.Values) if (File.Exists(path)) return true;
            return false;
        }

        static bool IsBundledData(string path)
        {
            return GarageAddon.IsAddonFile(path) || path == "names.json" || path == "version.txt" || path == "install_mode.txt" ||
                path.StartsWith(@"Cards\", StringComparison.OrdinalIgnoreCase);
        }

        static void Put(string source, string target, string temp, Dictionary<string, string> backups, List<string> added)
        {
            Directory.CreateDirectory(Path.GetDirectoryName(target));
            if (File.Exists(target))
            {
                string backup = Path.Combine(temp, Guid.NewGuid().ToString("N"));
                File.Replace(source, target, backup);
                backups.Add(target, backup);
            }
            else { File.Move(source, target); added.Add(target); }
        }
    }
}
