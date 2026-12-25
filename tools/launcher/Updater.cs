// 独立站点直接读取发行清单。只有 GitHub 下载使用 GitHub 代理测速。
//
// 汉化 / 整合：A-FEI-     网盘：https://pan.gbtgame.me
// 许可：GPL-3.0-or-later（上游 https://git.larpcity.xyz/larpcity/larp）

using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;

namespace LarpZhLauncher
{
    /// <summary>一个下载源：官方直连或某个代理前缀。</summary>
    internal sealed class Endpoint
    {
        public string Name;
        public string Prefix;
        public int ElapsedMs = -1;
        public long Bytes;
        public string Error;

        public bool Ok { get { return ElapsedMs >= 0; } }
    }

    /// <summary>上游的一个发行版。</summary>
    internal sealed class UpstreamRelease
    {
        public string Repo;         // owner/name（解析时填）
        public string Tag;          // v1.1.11
        public string Version;      // 1.1.11
        public string Notes;
        public string Title;        // v1.1.11 - Windows (NVIDIA) + Linux/Proton [Stable]
        public bool Amd;
        public bool Linux;
        public bool Stable;
        public DateTime Updated;
        public string PageUrl;
        public string Digest;
        public long AssetSize;
        public string DirectAssetUrl;
        public string HostBase;       // Forgejo/Gitea: https://host/owner/name/releases/
        public string AssetName;      // 真实资产名（从 releases/expanded_assets 读到）
        public string CacheImpact;    // NONE / PARTIAL / FULL

        public string ChannelName
        {
            get
            {
                if (Linux) return "Linux / Proton";
                return Amd ? "AMD Radeon" : "Windows NVIDIA";
            }
        }

        /// <summary>该 release 提供的全部文件名（从页面读到的真实列表）。</summary>
        public List<string> AllAssets = new List<string>();

        /// <summary>下载地址只由“真实资产名”拼出；不知道文件名就返回空，绝不猜。</summary>
        public string UpdateUrl
        {
            get
            {
                if (!string.IsNullOrEmpty(DirectAssetUrl)) return DirectAssetUrl;
                if (string.IsNullOrEmpty(AssetName)) return "";
                if (!string.IsNullOrEmpty(HostBase)) return HostBase + "download/" + Tag + "/" + AssetName;
                string repo = string.IsNullOrEmpty(Repo) ? Updater.Repo : Repo;
                return Updater.WebBase(repo) + "releases/download/" + Tag + "/" + AssetName;
            }
        }

        /// <summary>更新对缓存的影响，给界面用。</summary>
        public string CacheImpactText
        {
            get
            {
                if (string.Equals(CacheImpact, "FULL", StringComparison.OrdinalIgnoreCase)) return "首次启动会重编译着色器（几分钟）";
                if (string.Equals(CacheImpact, "PARTIAL", StringComparison.OrdinalIgnoreCase)) return "首次启动会补建部分管线";
                if (string.Equals(CacheImpact, "NONE", StringComparison.OrdinalIgnoreCase)) return "无需重编译，直接替换";
                return "";
            }
        }
    }

    internal static class Updater
    {
        public const string Repo = "git.larpcity.xyz/larpcity/larp";
        public const string AmdArchive = "git.gtahub.st/github/iceboerg00--larp-amd";
        public const string AmdAsset = "larp-amd-4.7.4.zip";
        const string AmdDigest = "1772b62d63a89a7c2e8fe85d65cc4e100f298ec2b8088d387006bc4c9e9ed1f8";
        public const string MoreBetterRepo = "git.gtahub.st/larp-more-better/larp-more-better";
        public const string ReleasesPage = "https://" + Repo + "/releases";

        // GitHub connectivity is unrelated to the availability of an independent forge.
        public static Endpoint RouteFor(string repo)
        {
            if (IsHosted(repo) || IsWorldSmith(repo))
                return new Endpoint { Name = IsWorldSmith(repo) ? "git.gtahub.st" : repo.Split('/')[0],
                                      Prefix = "", ElapsedMs = 0 };
            return BestRoute() ?? new Endpoint { Name = "GitHub", Prefix = "" };
        }

        /// <summary>测速探针：选一个长期存在、与线路无关的 releases.atom。</summary>
        public const string ProbeUrl = "https://github.com/cli/cli/releases.atom";

        public const string WorldSmithRepo = "WorldSmith/WorldSmithTrainerVI";
        public static bool IsWorldSmith(string repo)
        {
            return string.Equals(repo, WorldSmithRepo, StringComparison.OrdinalIgnoreCase)
                || string.Equals(repo, "worldsmithh/WorldSmithTrainerVI", StringComparison.OrdinalIgnoreCase);
        }

        /// <summary>Self-hosted Forgejo/Gitea repositories are written "host/owner/name".</summary>
        public static bool IsHosted(string repo)
        {
            if (string.IsNullOrEmpty(repo)) return false;
            string[] parts = repo.Split('/');
            return parts.Length == 3 && parts[0].IndexOf('.') >= 0
                && !string.Equals(parts[0], "github.com", StringComparison.OrdinalIgnoreCase);
        }

        public static string WebBase(string repo)
        {
            return IsHosted(repo) ? "https://" + repo + "/" : "https://github.com/" + repo + "/";
        }

        static List<UpstreamRelease> FetchHosted(string repo, int timeoutMs)
        {
            string[] parts = repo.Split('/');
            string host = parts[0], owner = parts[1], name = parts[2];
            string baseUrl = "https://" + host + "/" + owner + "/" + name + "/releases/";
            string json = GetText("https://" + host + "/api/v1/repos/" + owner + "/" + name + "/releases?limit=20", timeoutMs);
            var serializer = new System.Web.Script.Serialization.JavaScriptSerializer();
            serializer.MaxJsonLength = int.MaxValue;
            var rows = serializer.DeserializeObject(json) as object[];
            if (rows == null) throw new IOException("发行版响应异常：" + host);
            var result = new List<UpstreamRelease>();
            foreach (object row in rows)
            {
                var item = row as Dictionary<string, object>;
                if (item == null || !item.ContainsKey("tag_name")) continue;
                if (item.ContainsKey("draft") && object.Equals(item["draft"], true)) continue;
                var release = new UpstreamRelease();
                release.Repo = repo;
                release.HostBase = baseUrl;
                release.Tag = Convert.ToString(item["tag_name"]);
                if (!Regex.IsMatch(release.Tag ?? "", @"^[A-Za-z0-9][A-Za-z0-9._+-]{0,119}\z")) continue;
                if (repo == AmdArchive && release.Tag != "amd-4.7.4") continue;
                release.Title = item.ContainsKey("name") ? Convert.ToString(item["name"]) : release.Tag;
                release.Notes = item.ContainsKey("body") ? Convert.ToString(item["body"]) : "";
                release.Version = NormalizeVersion(release.Tag);
                release.Stable = !item.ContainsKey("prerelease") || !object.Equals(item["prerelease"], true);
                if (repo == VodkaContinuedRuntime.Repo && (!release.Stable
                    || !Regex.IsMatch(release.Tag ?? "", @"\Avodka-continued-[0-9]+\.[0-9]+\.[0-9]+\z"))) continue;
                release.PageUrl = baseUrl + "tag/" + release.Tag;
                release.Amd = release.Tag.EndsWith("-amd", StringComparison.OrdinalIgnoreCase);
                release.Linux = release.Tag.EndsWith("-linux", StringComparison.OrdinalIgnoreCase);
                var assets = item.ContainsKey("assets") ? item["assets"] as object[] : null;
                if (assets != null)
                    foreach (object entry in assets)
                    {
                        var asset = entry as Dictionary<string, object>;
                        if (asset == null || !asset.ContainsKey("name")) continue;
                        string assetName = Convert.ToString(asset["name"]);
                        if (!Regex.IsMatch(assetName ?? "", @"^[A-Za-z0-9][A-Za-z0-9._+-]{0,199}\z")) continue;
                        release.AllAssets.Add(assetName);
                    }
                if (repo == AmdArchive && !release.AllAssets.Contains(AmdAsset)) continue;
                if (repo == Repo && Tracks.PickOfficial(release.AllAssets, false) == null) continue;
                if (repo == VodkaRdnaRuntime.Repo && !release.AllAssets.Contains(VodkaRdnaRuntime.Asset)) continue;
                if (repo == MoreBetterRepo && MoreBetterZh.FullArchive(release) == null) continue;
                result.Add(release);
            }
            if (result.Count == 0) throw new IOException("没有可用的发行版");
            return result;
        }

        public static bool IsDowngrade(TrackInfo track, string current, string offered)
        {
            if (track.Id != "nvidia" && track.Id != "amd" && track.Id != VodkaRdnaRuntime.Id && track.Id != "morebetter"
                && track.Id != VodkaContinuedRuntime.Id)
                return false;
            string pattern = track.Id == "amd" ? @"(?:^|-)amd-(\d+\.\d+(?:\.\d+)?)" : @"^v?(\d+\.\d+\.\d+)";
            var local = Regex.Match(current ?? "", pattern, RegexOptions.IgnoreCase);
            var remote = Regex.Match(offered ?? "", pattern, RegexOptions.IgnoreCase);
            Version a, b;
            return local.Success && remote.Success && Version.TryParse(local.Groups[1].Value, out a)
                && Version.TryParse(remote.Groups[1].Value, out b) && a > b;
        }

        public static void DownloadTrack(Endpoint route, UpstreamRelease release, string file, Action<long,long> progress)
        {
            if (release.Repo == MoreBetterRepo) {
                MoreBetterZh.DownloadFull(release, file, progress);
                return;
            }
            string hash = null;
            if (release.Repo == AmdArchive)
            {
                if (release.Tag != "amd-4.7.4" || release.AssetName != AmdAsset)
                    throw new IOException("AMD 归档包与受支持的版本不匹配");
                hash = AmdDigest;
            }
            else if (release.Repo == Repo || release.Repo == VodkaRdnaRuntime.Repo)
            {
                if (!release.AllAssets.Contains("SHA256SUMS.txt"))
                    throw new IOException("上游未提供校验清单，已取消安装");
                string manifest = GetText(release.HostBase + "download/" + release.Tag + "/SHA256SUMS.txt", 20000);
                foreach (string line in manifest.TrimStart('\ufeff').Split('\n')) {
                    var match = Regex.Match(line.Trim(), @"^([0-9a-fA-F]{64})\s+\*?(.+)$");
                    if (!match.Success || match.Groups[2].Value != release.AssetName) continue;
                    if (hash != null) throw new IOException("校验清单中存在重复条目");
                    hash = match.Groups[1].Value;
                }
                if (hash == null) throw new IOException("校验清单缺少 " + release.AssetName);
            }
            Download(route, release.UpdateUrl, file, 600000, progress);
            if (hash != null && !string.Equals(hash, Hash(file), StringComparison.OrdinalIgnoreCase))
                throw new IOException("下载包 SHA256 校验失败，已取消安装");
        }

        static List<UpstreamRelease> FetchWorldSmith(int timeoutMs)
        {
            string json = GetText("https://git.gtahub.st/api/v1/repos/" + WorldSmithRepo + "/releases", timeoutMs);
            var serializer = new System.Web.Script.Serialization.JavaScriptSerializer();
            serializer.MaxJsonLength = int.MaxValue;
            var rows = serializer.DeserializeObject(json) as object[];
            var result = new List<UpstreamRelease>();
            if (rows == null) throw new IOException("GTA HUB 发行版响应异常");
            foreach (object row in rows)
            {
                var item = row as Dictionary<string, object>;
                if (item == null || !item.ContainsKey("tag_name") || !item.ContainsKey("assets")) continue;
                if (item.ContainsKey("draft") && object.Equals(item["draft"], true)) continue;
                var release = new UpstreamRelease();
                release.Repo = WorldSmithRepo;
                release.Tag = Convert.ToString(item["tag_name"]);
                release.Title = item.ContainsKey("name") ? Convert.ToString(item["name"]) : release.Tag;
                release.Notes = item.ContainsKey("body") ? Convert.ToString(item["body"]) : "";
                release.Version = NormalizeVersion(release.Tag);
                release.Stable = !item.ContainsKey("prerelease") || !object.Equals(item["prerelease"], true);
                var assets = item["assets"] as object[];
                if (assets == null) continue;
                foreach (object entry in assets)
                {
                    var asset = entry as Dictionary<string, object>;
                    if (asset == null || !asset.ContainsKey("name") || !asset.ContainsKey("browser_download_url")) continue;
                    if (!string.Equals(Convert.ToString(asset["name"]), "worldsmith.dll", StringComparison.OrdinalIgnoreCase)) continue;
                    string url = Convert.ToString(asset["browser_download_url"]);
                    Uri uri;
                    if (!Uri.TryCreate(url, UriKind.Absolute, out uri) || uri.Scheme != "https" || uri.Host != "git.gtahub.st") continue;
                    release.AllAssets.Add("worldsmith.dll");
                    release.DirectAssetUrl = url;
                }
                if (release.AllAssets.Count > 0) result.Add(release);
            }
            if (result.Count == 0) throw new IOException("GTA HUB 没有可用的 WorldSmith DLL");
            return result;
        }

        static Updater()
        {
            try { ServicePointManager.SecurityProtocol |= SecurityProtocolType.Tls12; } catch { }
            try { ServicePointManager.DefaultConnectionLimit = 16; } catch { }
        }

        /// <summary>候选下载源：官方在最前，其余是常用 GitHub 代理。</summary>
        public static List<Endpoint> Endpoints(string customPrefix)
        {
            var list = new List<Endpoint>();
            list.Add(new Endpoint { Name = "GitHub 官方直连（FastGithub 优选 IP）", Prefix = "" });
            list.Add(new Endpoint { Name = "gh-proxy.com", Prefix = "https://gh-proxy.com/" });
            list.Add(new Endpoint { Name = "gh-proxy.org", Prefix = "https://gh-proxy.org/" });
            list.Add(new Endpoint { Name = "ghproxy.net", Prefix = "https://ghproxy.net/" });
            list.Add(new Endpoint { Name = "ghfast.top", Prefix = "https://ghfast.top/" });
            list.Add(new Endpoint { Name = "github.moeyy.xyz", Prefix = "https://github.moeyy.xyz/" });
            list.Add(new Endpoint { Name = "hub.gitmirror.com", Prefix = "https://hub.gitmirror.com/" });
            if (!string.IsNullOrEmpty(customPrefix))
                list.Add(new Endpoint { Name = "自定义代理", Prefix = customPrefix });
            return list;
        }

        static readonly object RouteLock = new object();
        static List<Endpoint> cachedRoutes;
        static DateTime routesUntil;
        static string cachedProxy;

        public static List<Endpoint> Routes()
        {
            lock (RouteLock)
            {
                string proxy = Paths.ReadConfig("github_proxy") ?? "";
                // 一次运行只测一次：配置不变就一直复用
                if (cachedRoutes != null && cachedProxy == proxy)
                    return new List<Endpoint>(cachedRoutes);
                var routes = Endpoints(proxy);
                // FastGithub's first clean-DNS + TCP latency pass takes longer
                // than the 4s probe; do it once before racing the routes.
                FastGithubAcceleration.Prewarm();
                SpeedTest(routes, 4000);
                // 4 秒太紧时（慢网）可能一个源都测不出来，再来一轮更宽的
                bool anyOk = false;
                foreach (Endpoint route in routes) if (route.Ok) { anyOk = true; break; }
                if (!anyOk) SpeedTest(routes, 12000);
                routes.Sort(delegate(Endpoint a, Endpoint b) {
                    return (a.Ok ? a.ElapsedMs : int.MaxValue).CompareTo(b.Ok ? b.ElapsedMs : int.MaxValue);
                });
                cachedRoutes = routes;
                cachedProxy = proxy;
                return new List<Endpoint>(routes);
            }
        }

        public static Endpoint BestRoute()
        {
            foreach (Endpoint route in Routes()) if (route.Ok) return route;
            return null;
        }

        internal static string NotesFromHtml(string html)
        {
            string lines = Regex.Replace(html, @"</(?:p|li|h[1-6]|div|pre)>|<br\s*/?>", "\n", RegexOptions.IgnoreCase);
            return Unescape(Regex.Replace(lines, @"<[^>]+>", "")).Trim();
        }

        internal static string NotesFromPage(string html)
        {
            Match start = Regex.Match(html, @"<div\b[^>]*data-test-selector=""body-content""[^>]*>");
            if (start.Success)
            {
                int offset = start.Index + start.Length;
                int depth = 1;
                foreach (Match tag in Regex.Matches(html.Substring(offset), @"</?div\b[^>]*>", RegexOptions.IgnoreCase))
                {
                    depth += tag.Value[1] == '/' ? -1 : 1;
                    if (depth == 0) return NotesFromHtml(html.Substring(offset, tag.Index));
                }
            }
            Match meta = Regex.Match(html, @"property=""og:description""\s+content=""([^""]*)""");
            return meta.Success ? Unescape(meta.Groups[1].Value).Trim() : "";
        }

        internal static string ReleaseNotes(string repo, string tag, string prefix)
        {
            // Missing notes must never prevent an otherwise verified update.
            try
            {
                string url = prefix + "https://github.com/" + repo + "/releases/tag/" + Uri.EscapeDataString(tag);
                return NotesFromPage(GetText(url, 6000));
            }
            catch (Exception) { }
            return "";
        }

        public static string ReleaseJson(string repo, string suffix)
        {
            if (!Regex.IsMatch(repo, @"^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$"))
                throw new ArgumentException("Invalid repository");
            return GetText("https://api.github.com/repos/" + repo + "/releases" + suffix, 15000);
        }

        public static void DownloadVerified(string url, string file, string digest, int timeoutMs, Action<long,long> progress)
        {
            if (!Regex.IsMatch(digest ?? "", @"^[a-fA-F0-9]{64}$")) throw new IOException("缺少可信 SHA256");
            Exception last = null;
            foreach (Endpoint route in Routes())
            {
                try
                {
                    Download(route, url, file, timeoutMs, progress);
                    if (!string.Equals(Hash(file), digest, StringComparison.OrdinalIgnoreCase))
                        throw new IOException("SHA256 校验失败");
                    return;
                }
                catch (Exception ex) { last = ex; try { File.Delete(file); } catch { } }
            }
            throw new IOException("所有下载源均失败", last);
        }

        /// <summary>并发测速：每个源拉一次 atom，用时最短且成功的胜出。</summary>
        public static Endpoint SpeedTest(List<Endpoint> endpoints, int timeoutMs)
        {
            var threads = new List<Thread>();
            foreach (Endpoint endpoint in endpoints)
            {
                Endpoint captured = endpoint;
                var worker = new Thread(delegate()
                {
                    var watch = Stopwatch.StartNew();
                    try
                    {
                        byte[] body = GetBytes(captured.Prefix + ProbeUrl, timeoutMs);
                        string text = body == null ? "" : Encoding.UTF8.GetString(body);
                        if (text.IndexOf("<feed", StringComparison.Ordinal) < 0)
                            throw new IOException("测速响应不是 releases.atom（可能是代理错误页）");
                        captured.ElapsedMs = (int)watch.ElapsedMilliseconds;
                        captured.Bytes = body == null ? 0 : body.Length;
                    }
                    catch (Exception ex)
                    {
                        captured.ElapsedMs = -1;
                        captured.Error = Short(ex);
                    }
                });
                worker.IsBackground = true;
                worker.Name = "speed-" + captured.Name;
                worker.Start();
                threads.Add(worker);
            }

            foreach (Thread thread in threads)
            {
                try { thread.Join(timeoutMs + 3000); } catch { }
            }

            Endpoint best = null;
            foreach (Endpoint endpoint in endpoints)
            {
                if (!endpoint.Ok) continue;
                if (best == null || endpoint.ElapsedMs < best.ElapsedMs) best = endpoint;
            }
            return best;
        }

        /// <summary>读 atom，解析成发行版列表（新的在前）。</summary>
        public static List<UpstreamRelease> FetchReleases(Endpoint endpoint, int timeoutMs)
        {
            return FetchReleases(Repo, endpoint, timeoutMs);
        }

        /// <summary>任意仓库的发行版列表（新的在前）。</summary>
        public static List<UpstreamRelease> FetchReleases(string repo, Endpoint endpoint, int timeoutMs)
        {
            if (repo == VodkaRuntime.Repo) return new List<UpstreamRelease> { VodkaRuntime.Latest(endpoint, timeoutMs) };
            if (IsHosted(repo)) return FetchHosted(repo, timeoutMs);
            if (IsWorldSmith(repo)) return FetchWorldSmith(timeoutMs);
            var feed = GetText(endpoint.Prefix + WebBase(repo) + "releases.atom", timeoutMs);
            var github = ParseAtom(feed, repo);
            if (github.Count == 0) throw new IOException("未找到可用的发行版 " + repo);
            return github;
        }

        /// <summary>atom 是“最新在前”的顺序，第一条非预发布就是最新版——完全不看 tag 格式。</summary>
        public static UpstreamRelease NewestByFeed(List<UpstreamRelease> list)
        {
            foreach (UpstreamRelease release in list)
                if (release.Stable) return release;
            return null;
        }

        public static List<UpstreamRelease> ParseAtom(string xml)
        {
            return ParseAtom(xml, Repo);
        }

        public static List<UpstreamRelease> ParseAtom(string xml, string repo)
        {
            var list = new List<UpstreamRelease>();
            if (string.IsNullOrEmpty(xml)) return list;

            foreach (Match entry in Regex.Matches(xml, "<entry>(.*?)</entry>", RegexOptions.Singleline))
            {
                string body = entry.Groups[1].Value;
                Match title = Regex.Match(body, "<title>(.*?)</title>", RegexOptions.Singleline);
                Match link = Regex.Match(body, "href=\"([^\"]*releases/tag/[^\"]+)\"");
                Match updated = Regex.Match(body, "<updated>(.*?)</updated>");

                string tag = "";
                if (link.Success)
                {
                    string href = link.Groups[1].Value;
                    int at = href.IndexOf("/releases/tag/", StringComparison.OrdinalIgnoreCase);
                    if (at >= 0) tag = href.Substring(at + "/releases/tag/".Length).TrimEnd('/');
                }
                if (tag.Length == 0) continue;
                // 不再按 tag 格式筛：feed 是“最新在前”，第一项就是最新的。

                var release = new UpstreamRelease();
                release.Repo = repo;
                release.Tag = tag;
                release.Title = title.Success ? Unescape(title.Groups[1].Value) : tag;
                Match description = Regex.Match(body, @"<content\b[^>]*>(.*?)</content>", RegexOptions.Singleline);
                if (description.Success)
                {
                    release.Notes = NotesFromHtml(Unescape(description.Groups[1].Value));
                }
                release.Linux = tag.EndsWith("-linux", StringComparison.OrdinalIgnoreCase);
                release.Amd = tag.EndsWith("-amd", StringComparison.OrdinalIgnoreCase);

                // 版本号只留数字段：v1.2.6-rc.1 → 1.2.6。
                // 之前把整串拿来比，int.TryParse("6-rc") 失败当成 0，于是 1.2.6-rc.1 被判得比 1.2.5 还旧。
                Match numeric = Regex.Match(tag, @"\d+(?:\.\d+)+");
                release.Version = numeric.Success ? numeric.Value : tag.TrimStart('v', 'V');

                bool pre = Regex.IsMatch(tag, @"-(rc|beta|alpha|preview|pre)", RegexOptions.IgnoreCase)
                    || Regex.IsMatch(release.Title,
                        @"pre-release|release candidate|\brc\b|\[Test\]|\(test\)|\[Pre-release",
                        RegexOptions.IgnoreCase);
                release.Stable = !pre;
                if (updated.Success) DateTime.TryParse(updated.Groups[1].Value, out release.Updated);
                release.PageUrl = link.Success ? link.Groups[1].Value : ReleasesPage;

                // 标题里的 "(Cache: NONE)" 或正文里的 "Shader Cache Impact ...: FULL."
                Match cached = Regex.Match(release.Title, @"Cache:\s*(NONE|PARTIAL|FULL)", RegexOptions.IgnoreCase);
                if (!cached.Success)
                {
                    Match content = Regex.Match(body, @"Shader Cache Impact[^<]*?(NONE|PARTIAL|FULL)", RegexOptions.IgnoreCase);
                    if (content.Success) cached = content;
                }
                release.CacheImpact = cached.Success ? cached.Groups[1].Value.ToUpperInvariant() : "";
                list.Add(release);
            }
            return list;
        }

        /// <summary>“对齐最新”就是 feed 的第一条——不看稳定/预发布，不看 tag 格式。</summary>
        public static UpstreamRelease Newest(List<UpstreamRelease> list)
        {
            if (list == null || list.Count == 0) return null;
            // A newer preview must never silently replace a stable installation.
            string repo = list[0].Repo;
            if (repo == Repo || repo == AmdArchive || repo == MoreBetterRepo || repo == VodkaRdnaRuntime.Repo)
                return NewestByFeed(list);
            return list[0];
        }

        /// <summary>最新一条里属于这张卡的构建：只要不是 Linux 的（Windows 上装 Linux 包没意义）。</summary>
        public static UpstreamRelease NewestFor(UpstreamRelease newest, List<UpstreamRelease> list, bool linux)
        {
            if (newest == null) return null;
            if (newest.Linux == linux) return newest;
            foreach (UpstreamRelease release in list)
                if (release.Linux == linux) return release;
            return newest;
        }

        /// <summary>
        /// 从真实文件列表里拿 zip：只排除 Linux 包，其余都算候选。
        /// 有 UPDATE 优先 UPDATE，其次 FULL；都没有就直接用第一个（DelusionFix 的包名两种都没有）。
        /// </summary>
        public static string PickZip(List<string> names, bool preferUpdate)
        {
            return PickZip(names, preferUpdate, false);
        }

        public static string PickZip(List<string> names, bool preferUpdate, bool preferEightGb)
        {
            var zips = new List<string>();
            foreach (string name in names)
            {
                string lower = name.ToLowerInvariant();
                if (!lower.EndsWith(".zip")) continue;
                if (lower.Contains("linux")) continue;
                zips.Add(name);
            }
            if (zips.Count == 0) return null;

            // 低显存卡优先 8GB 包；高显存卡优先非 8GB 包
            var preferred = new List<string>();
            foreach (string name in zips)
            {
                bool eight = name.ToLowerInvariant().Contains("8gb");
                if (eight == preferEightGb) preferred.Add(name);
            }
            if (preferred.Count > 0) zips = preferred;

            string wanted = preferUpdate ? "update" : "full";
            string other = preferUpdate ? "full" : "update";
            foreach (string name in zips)
                if (name.ToLowerInvariant().Contains(wanted)) return name;
            foreach (string name in zips)
                if (name.ToLowerInvariant().Contains(other)) return name;
            return zips[0];
        }

        /// <summary>
        /// 读 release 的资产名列表。GitHub 会把资产名改来改去
        /// （v1.1.x 是 larp-vX-windows-nvidia-UPDATE.zip，v1.2.0 变成 larp-vX-windows-UPDATE.zip），
        /// 所以不能拼，必须从 releases/expanded_assets/&lt;tag&gt; 里取。
        /// </summary>
        public static List<string> FetchAssetNames(Endpoint endpoint, string tag, int timeoutMs)
        {
            return FetchAssetNames(endpoint, Repo, tag, timeoutMs);
        }

        public static List<string> FetchAssetNames(Endpoint endpoint, string repo, string tag, int timeoutMs)
        {
            if (IsWorldSmith(repo))
            {
                foreach (UpstreamRelease release in FetchWorldSmith(timeoutMs))
                    if (release.Tag == tag) return release.AllAssets;
                return new List<string>();
            }
            if (IsHosted(repo))
            {
                foreach (UpstreamRelease release in FetchHosted(repo, timeoutMs))
                    if (release.Tag == tag) return release.AllAssets;
                return new List<string>();
            }
            var names = new List<string>();
            string path = "https://github.com/" + repo + "/releases/expanded_assets/" + tag;

            // 先用测速选出的源，不行再退回官方（代理对 expanded_assets 有时会 404）
            string html = null;
            foreach (string url in new string[] { endpoint.Prefix + path, path })
            {
                try
                {
                    string body = GetText(url, timeoutMs);
                    if (!string.IsNullOrEmpty(body) && body.IndexOf("releases/download/", StringComparison.Ordinal) >= 0)
                    {
                        html = body;
                        break;
                    }
                }
                catch { }
            }
            if (html == null) return names;

            foreach (Match match in Regex.Matches(html, "releases/download/[^\"]+"))
            {
                string value = match.Value;
                int slash = value.LastIndexOf('/');
                if (slash < 0) continue;
                string name = value.Substring(slash + 1);
                if (name.Length > 0 && !names.Contains(name)) names.Add(name);
            }
            return names;
        }

        /// <summary>
        /// 从 release 的真实文件列表里挑更新包。
        /// 返回 true 表示有把握（渠道关键词能明确对上）；false 表示需要让用户自己选。
        /// 永远不拼文件名——上游改过命名规则（v1.2.0 把 -windows-nvidia- 改成了 -windows-）。
        /// </summary>
        public static bool ResolveUpdateAsset(Endpoint endpoint, UpstreamRelease release, bool amd, bool linux, int timeoutMs)
        {
            var names = release.AllAssets.Count > 0 ? release.AllAssets : FetchAssetNames(endpoint, release.Repo, release.Tag, timeoutMs);
            release.AllAssets = names;
            if (release.Repo == Repo)
            {
                release.AssetName = linux || amd ? null : Tracks.PickOfficial(names, true);
                return release.AssetName != null;
            }
            release.AssetName = PickZip(names, true);
            return release.AssetName != null;
        }

        /// <summary>选包规则：先用 UPDATE 包，没有再用 FULL；渠道词对得上就算有把握。</summary>
        public static bool PickAsset(List<string> names, bool amd, bool linux, out string chosen)
        {
            chosen = null;
            var updates = new List<string>();
            var fulls = new List<string>();
            foreach (string name in names)
            {
                string lower = name.ToLowerInvariant();
                if (!lower.EndsWith(".zip")) continue;
                if (lower.Contains("update")) updates.Add(name);
                else if (lower.Contains("full")) fulls.Add(name);
            }

            List<string> pool = updates.Count > 0 ? updates : fulls;
            if (pool.Count == 0) return false;
            if (pool.Count == 1 && updates.Count > 0) { chosen = pool[0]; return true; }

            string best = null;
            int bestScore = 0;
            int ties = 0;
            foreach (string name in pool)
            {
                string lower = name.ToLowerInvariant();
                int score = 0;
                if (amd)
                {
                    if (lower.Contains("amd")) score += 4;
                    if (lower.Contains("windows")) score += 2;
                }
                else if (linux)
                {
                    if (lower.Contains("linux")) score += 4;
                    if (lower.Contains("proton")) score += 1;
                }
                else
                {
                    if (lower.Contains("windows")) score += 4;
                    if (!lower.Contains("amd")) score += 2;
                    if (lower.Contains("nvidia")) score += 1;
                }
                if (score > bestScore) { bestScore = score; best = name; ties = 1; }
                else if (score == bestScore && score > 0) ties++;
            }

            chosen = best;
            // 胜出者必须比其它候选明确更高分，否则交给用户选
            return bestScore > 0 && ties == 1;
        }

        /// <summary>release 页面上挂着的那次提交（例如 f2d29fea48a9...），用来判断本地是否已经是这一版。</summary>
        public static string ReleaseCommit(Endpoint endpoint, string repo, string tag, int timeoutMs)
        {
            if (IsWorldSmith(repo) || repo == VodkaRuntime.Repo || IsHosted(repo)) return "";
            if (string.IsNullOrEmpty(repo) || string.IsNullOrEmpty(tag)) return "";
            string path = "https://github.com/" + repo + "/releases/tag/" + tag;
            foreach (string url in new string[] { endpoint.Prefix + path, path })
            {
                try
                {
                    string html = GetText(url, timeoutMs);
                    Match match = Regex.Match(html, "(?:commit|commits)/([0-9a-f]{7,40})", RegexOptions.IgnoreCase);
                    if (match.Success) return match.Groups[1].Value.ToLowerInvariant();
                }
                catch { }
            }
            return "";
        }

        /// <summary>HEAD 一下，确认这个地址真能下载（用来在更新前发现 404）。</summary>
        public static int HeadStatus(Endpoint endpoint, string url, int timeoutMs)
        {
            try
            {
                string target = url.StartsWith("https://github.com/", StringComparison.OrdinalIgnoreCase) ? endpoint.Prefix + url : url;
                var request = (HttpWebRequest)WebRequest.Create(target);
                request.Method = "HEAD";
                request.UserAgent = "larp-launcher/" + AppInfo.Version;
                request.Timeout = timeoutMs;
                request.AllowAutoRedirect = true;
                FastGithubAcceleration.Apply(request);
                using (var response = (HttpWebResponse)request.GetResponse()) return (int)response.StatusCode;
            }
            catch (Exception ex)
            {
                var response = ex as WebException;
                if (response != null && response.Response is HttpWebResponse)
                    return (int)((HttpWebResponse)response.Response).StatusCode;
                return -1;
            }
        }

        /// <summary>只留数字部分：v1.2.6-rc.1 → 1.2.6</summary>
        public static string NormalizeVersion(string version)
        {
            Match match = Regex.Match(version ?? "", @"\d+(?:\.\d+)*");
            return match.Success ? match.Value : (version ?? "").Trim();
        }

        public static int CompareVersion(string a, string b)
        {
            string[] left = NormalizeVersion(a).Split('.');
            string[] right = NormalizeVersion(b).Split('.');
            int length = Math.Max(left.Length, right.Length);
            for (int i = 0; i < length; i++)
            {
                int x = LeadingNumber(i < left.Length ? left[i] : "0");
                int y = LeadingNumber(i < right.Length ? right[i] : "0");
                if (x != y) return x < y ? -1 : 1;
            }
            return 0;
        }

        static int UnusedCompareVersion(string a, string b)
        {
            string[] left = (a ?? "").Split('.');
            string[] right = (b ?? "").TrimStart('v', 'V').Split('.');
            int length = Math.Max(left.Length, right.Length);
            for (int i = 0; i < length; i++)
            {
                int x = LeadingNumber(i < left.Length ? left[i] : "0");
                int y = LeadingNumber(i < right.Length ? right[i] : "0");
                if (x != y) return x < y ? -1 : 1;
            }
            return 0;
        }

        static int LeadingNumber(string part)
        {
            int value = 0;
            int digits = 0;
            foreach (char c in part ?? "")
            {
                if (c < '0' || c > '9') break;
                value = value * 10 + (c - '0');
                digits++;
                if (digits > 9) break;
            }
            return value;
        }

        /// <summary>从 Larp\BUILD.txt 读当前版本与渠道。</summary>
        public static string CurrentVersion(string larpRoot, out string channel)
        {
            channel = "";
            if (string.IsNullOrEmpty(larpRoot)) return "";
            string victoryMarker = Path.Combine(larpRoot, ".gbt-victory-version");
            if (File.Exists(victoryMarker))
            {
                try { return File.ReadAllText(victoryMarker, Encoding.UTF8).Trim(); } catch { }
            }
            if (VodkaRuntime.Installed(larpRoot)) { channel = "VODKA"; return VodkaRuntime.Version(larpRoot); }
            if (VodkaContinuedRuntime.Installed(larpRoot)) { channel = "Vodka Continued"; return VodkaContinuedRuntime.Version(larpRoot); }
            if (VodkaRdnaRuntime.Installed(larpRoot)) { channel = "VODKA RDNA"; return VodkaRdnaRuntime.Version(larpRoot); }
            string file = Path.Combine(larpRoot, "BUILD.txt");
            if (!File.Exists(file)) return "";

            string text;
            try { text = File.ReadAllText(file, Encoding.UTF8); }
            catch { return ""; }

            // 原样显示上游自己写的版本号，不做任何归一化：
            //   LarpCity v1.2.6-rc.1 - Windows NVIDIA (UPDATE)
            //   larp v1.1.9 [Windows NVIDIA / Stable] - main ...
            //   larp.exe built ... tag v2026.12.06-amd-4.5.1 ...
            //   DelusionFix v1.5.2
            Match match = Regex.Match(text, @"(?:LarpCity|LARP|larp|DelusionFix)[^\r\n]*?(\bv[\w][\w.\-]*)",
                RegexOptions.IgnoreCase);
            if (!match.Success) match = Regex.Match(text, @"\btag\s+(v?[\w][\w.\-]*)", RegexOptions.IgnoreCase);
            if (!match.Success) match = Regex.Match(text, @"(\bv\d[\w.\-]*)");
            if (!match.Success) return "";

            return match.Groups[1].Value;
        }

        /// <summary>
        /// More Better 0.7+ writes its own build identity under bin/. The root
        /// BUILD.txt is not necessarily refreshed by the upstream updater, so read
        /// the new files first and fall back to CurrentVersion only when absent.
        /// </summary>
        public static string MoreBetterVersion(string moreBetterRoot)
        {
            if (string.IsNullOrEmpty(moreBetterRoot)) return "";
            try
            {
                string bin = Path.Combine(moreBetterRoot, "bin");
                string build = Path.Combine(bin, "BUILD.txt");
                if (File.Exists(build))
                {
                    string text = File.ReadAllText(build, Encoding.UTF8);
                    Match versionLine = Regex.Match(text, @"(?im)^\s*version\s*=\s*([^\r\n]+)");
                    if (versionLine.Success) return DisplayVersion(versionLine.Groups[1].Value);
                    Match header = Regex.Match(text, @"(?im)^\s*LarpMoreBetter\s+([^\s]+)");
                    if (header.Success) return DisplayVersion(header.Groups[1].Value);
                }
                string jsonFile = Path.Combine(bin, "version.json");
                if (File.Exists(jsonFile))
                {
                    string json = File.ReadAllText(jsonFile, Encoding.UTF8);
                    int start = json.IndexOf(@"""version""", StringComparison.Ordinal);
                    if (start >= 0)
                    {
                        int colon = json.IndexOf(':', start);
                        int open = colon >= 0 ? json.IndexOf('"', colon) : -1;
                        int close = open >= 0 ? json.IndexOf('"', open + 1) : -1;
                        if (close > open) return DisplayVersion(json.Substring(open + 1, close - open - 1));
                    }
                }
            }
            catch { }
            return "";
        }

        static string DisplayVersion(string version)
        {
            version = (version ?? "").Trim().Trim('"');
            if (version.Length == 0) return "";
            return version[0] == 'v' || version[0] == 'V' ? "v" + version.Substring(1) : "v" + version;
        }

        /// <summary>下载到文件，回调 (已下载字节, 总字节)。</summary>
        public static void Download(Endpoint endpoint, string url, string file, int timeoutMs,
            Action<long, long> progress)
        {
            string target = url.StartsWith("https://github.com/", StringComparison.OrdinalIgnoreCase) ? endpoint.Prefix + url : url;
            var request = (HttpWebRequest)WebRequest.Create(target);
            request.UserAgent = "larp-launcher/" + AppInfo.Version;
            request.Timeout = timeoutMs;
            request.ReadWriteTimeout = timeoutMs;
            request.AllowAutoRedirect = true;
            FastGithubAcceleration.Apply(request);

            Directory.CreateDirectory(Path.GetDirectoryName(file));
            using (var response = (HttpWebResponse)request.GetResponse())
            using (Stream stream = response.GetResponseStream())
            using (var output = new FileStream(file, FileMode.Create, FileAccess.Write, FileShare.None))
            {
                long total = response.ContentLength;
                var buffer = new byte[81920];
                long done = 0;
                int read;
                while ((read = stream.Read(buffer, 0, buffer.Length)) > 0)
                {
                    output.Write(buffer, 0, read);
                    done += read;
                    if (progress != null) progress(done, total);
                }

                // 连接中途断开时 Read 会正常结束，文件却是残缺的；必须自己核对长度
                if (total > 0 && done != total)
                    throw new IOException("下载不完整：收到 " + done + " / " + total + " 字节（" + Path.GetFileName(file) + "）");
            }
        }

        /// <summary>
        /// 把 UPDATE 包解压覆盖到 Larp 目录（只动包里带的文件，cache/data/zh-cn 不碰），
        /// 并用包内 BUILD.txt 里的 SHA-256 校验新的 bin\larp.exe。
        /// </summary>
        public static string ApplyZip(string zipPath, string larpRoot)
        {
            if (!File.Exists(zipPath)) throw new InvalidOperationException("找不到更新包：" + zipPath);

            var notes = new StringBuilder();
            using (ZipArchive archive = ZipFile.OpenRead(zipPath))
            {
                string prefix = "";
                foreach (ZipArchiveEntry probe in archive.Entries)
                {
                    if (probe.FullName.IndexOf("bin/larp.exe", StringComparison.OrdinalIgnoreCase) >= 0)
                    {
                        prefix = probe.FullName.Substring(0, probe.FullName.Length - "bin/larp.exe".Length);
                        break;
                    }
                }

                // 包内 BUILD.txt 记着 larp.exe 的 SHA-256，先核对再覆盖
                string expected = "";
                ZipArchiveEntry buildEntry = archive.GetEntry(prefix + "BUILD.txt");
                if (buildEntry != null)
                {
                    using (var reader = new StreamReader(buildEntry.Open(), Encoding.UTF8))
                    {
                        string text = reader.ReadToEnd();
                        // "bin\larp.exe SHA-256 4102..." 与 "larp.exe SHA-256: F033..." 都认
                        Match hash = Regex.Match(text, "SHA-256\\s*:?\\s*([0-9A-Fa-f]{64})");
                        if (hash.Success) expected = hash.Groups[1].Value.ToUpperInvariant();
                    }
                }

                ZipArchiveEntry exeEntry = archive.GetEntry(prefix + "bin/larp.exe");
                if (exeEntry == null) throw new InvalidOperationException("包里没有 bin/larp.exe，可能下错了文件。");

                string tempExe = Path.Combine(Path.GetTempPath(), "larp-update-check.exe");
                exeEntry.ExtractToFile(tempExe, true);
                string actual = Hash(tempExe);
                try { File.Delete(tempExe); } catch { }

                if (expected.Length > 0 && !string.Equals(expected, actual, StringComparison.OrdinalIgnoreCase))
                    throw new InvalidOperationException("larp.exe 校验不符，已中止。\n包内记录：" + expected + "\n实际：" + actual);

                int extracted = 0;
                foreach (ZipArchiveEntry entry in archive.Entries)
                {
                    if (entry.FullName.EndsWith("/", StringComparison.Ordinal)) continue;
                    if (!entry.FullName.StartsWith(prefix, StringComparison.OrdinalIgnoreCase)) continue;

                    string relative = entry.FullName.Substring(prefix.Length).Replace('/', '\\');
                    if (relative.Length == 0) continue;

                    string destination = Path.GetFullPath(Path.Combine(larpRoot, relative));
                    if (!destination.StartsWith(Path.GetFullPath(larpRoot).TrimEnd('\\') + "\\", StringComparison.OrdinalIgnoreCase))
                        throw new InvalidDataException("ZIP 路径越界");
                    if (InputProfile.PreserveOnUpdate(relative, destination)) continue;
                    Directory.CreateDirectory(Path.GetDirectoryName(destination));
                    entry.ExtractToFile(destination, true);
                    extracted++;
                }

                notes.Append("已更新 ").Append(extracted).Append(" 个文件。");
                if (expected.Length > 0) notes.Append("\nlarp.exe 校验通过：").Append(actual.Substring(0, 16)).Append("…");
            }
            GarageAddon.Sync(larpRoot);
            return notes.ToString();
        }

        /// <summary>把 zip 原样解压到目录（第三方线路用，没有 BUILD.txt 校验）。</summary>
        public static int ExtractAll(string zipPath, string targetDir)
        {
            Directory.CreateDirectory(targetDir);
            int count = 0;
            using (ZipArchive archive = ZipFile.OpenRead(zipPath))
            {
                foreach (ZipArchiveEntry entry in archive.Entries)
                {
                    if (entry.FullName.EndsWith("/", StringComparison.Ordinal)) continue;
                    string relative = entry.FullName.Replace('/', '\\');
                    string destination = Path.Combine(targetDir, relative);
                    Directory.CreateDirectory(Path.GetDirectoryName(destination));
                    entry.ExtractToFile(destination, true);
                    count++;
                }
            }
            return count;
        }

        /// <summary>校验一个 DLL 是不是完整的 PE 文件（截断的 DLL 加载会报 Windows 错误 193）。</summary>
        public static void VerifyPe(string file)
        {
            byte[] head;
            using (var stream = File.OpenRead(file))
            {
                head = new byte[0x200];
                int read = stream.Read(head, 0, head.Length);
                if (read < 0x40) throw new InvalidOperationException("文件太小，不是一个 DLL：" + file);
            }
            if (head[0] != (byte)'M' || head[1] != (byte)'Z')
                throw new InvalidOperationException("不是一个 DLL（缺少 MZ 头）：" + file);

            int peOffset = BitConverter.ToInt32(head, 0x3C);
            if (peOffset <= 0 || peOffset + 6 > head.Length)
                throw new InvalidOperationException("DLL 头损坏（e_lfanew 越界，多半是没下完）：" + file);
            if (head[peOffset] != (byte)'P' || head[peOffset + 1] != (byte)'E')
                throw new InvalidOperationException("DLL 头损坏（缺少 PE 签名，多半是没下完）：" + file);

            ushort machine = BitConverter.ToUInt16(head, peOffset + 4);
            if (machine != 0x8664 && machine != 0x14C)
                throw new InvalidOperationException("DLL 的 PE 机器类型不认识：" + machine);
        }

        public static string Hash(string file)
        {
            using (var sha = System.Security.Cryptography.SHA256.Create())
            using (var stream = File.OpenRead(file))
            {
                byte[] hash = sha.ComputeHash(stream);
                var builder = new StringBuilder(hash.Length * 2);
                foreach (byte b in hash) builder.Append(b.ToString("X2"));
                return builder.ToString();
            }
        }

        // ---------------------------------------------------------------- HTTP

        static byte[] GetBytes(string url, int timeoutMs)
        {
            var request = (HttpWebRequest)WebRequest.Create(url);
            request.UserAgent = "larp-launcher/" + AppInfo.Version;
            request.Timeout = timeoutMs;
            request.ReadWriteTimeout = timeoutMs;
            request.AllowAutoRedirect = true;
            FastGithubAcceleration.Apply(request);
            using (var response = (HttpWebResponse)request.GetResponse())
            using (Stream stream = response.GetResponseStream())
            using (var memory = new MemoryStream())
            {
                stream.ReadTimeout = timeoutMs;
                var buffer = new byte[16384];
                int read;
                while ((read = stream.Read(buffer, 0, buffer.Length)) > 0) memory.Write(buffer, 0, read);
                return memory.ToArray();
            }
        }

        internal static string GetText(string url, int timeoutMs)
        {
            byte[] bytes = GetBytes(url, timeoutMs);
            return Encoding.UTF8.GetString(bytes);
        }

        static string Short(Exception ex)
        {
            string message = ex.Message;
            if (message.Length > 120) message = message.Substring(0, 117) + "…";
            return message;
        }

        static string Unescape(string text)
        {
            try { return WebUtility.HtmlDecode(text); } catch { return text; }
        }
    }
}
