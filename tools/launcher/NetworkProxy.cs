using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;

namespace LarpZhLauncher
{
    // Each helper invocation takes a consistent snapshot. Saving a new configuration
    // affects the next operation; an ongoing download keeps its original transport.
    internal sealed class NetworkProxy
    {
        // The .NET Framework helper can start a route before Updater is
        // initialized. Some legacy runtimes default to SSL3/TLS 1.0. Keep
        // Windows system defaults (zero) and existing modern policies intact.
        static NetworkProxy()
        {
            var current = ServicePointManager.SecurityProtocol;
            if (current != 0 && (current & (SecurityProtocolType.Tls12 | (SecurityProtocolType)12288)) == 0)
                ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12;
        }

        sealed class Input
        {
            public string mode { get; set; }
            public string url { get; set; }
            public bool keepCredentials { get; set; }
        }

        static readonly Lazy<NetworkProxy> Current = new Lazy<NetworkProxy>(Load);
        readonly string mode, endpoint, secretUrl;
        readonly NetworkCredential login;
        readonly Lazy<IWebProxy> proxy;

        NetworkProxy(string mode, string endpoint = "", string secretUrl = "", NetworkCredential login = null)
        {
            this.mode = mode;
            this.endpoint = endpoint;
            this.secretUrl = secretUrl;
            this.login = login;
            proxy = new Lazy<IWebProxy>(CreateProxy);
        }

        static string ConfigPath
        {
            get
            {
                string dir = Environment.GetEnvironmentVariable("LOCALAPPDATA");
                if (string.IsNullOrEmpty(dir)) dir = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
                if (string.IsNullOrEmpty(dir)) throw new IOException("无法定位本地用户目录。");
                return Path.Combine(dir, "GBTGame", "Launcher", "network-proxy.dat");
            }
        }

        static NetworkProxy Load()
        {
            try
            {
                byte[] bytes = File.ReadAllBytes(ConfigPath);
                byte[] raw = ProtectedData.Unprotect(bytes, null, DataProtectionScope.CurrentUser);
                return Parse(new JavaScriptSerializer().Deserialize<Input>(Encoding.UTF8.GetString(raw)));
            }
            catch (FileNotFoundException) { return new NetworkProxy("system"); }
            catch (DirectoryNotFoundException) { return new NetworkProxy("system"); }
            catch (Exception) { throw new IOException("无法读取线路代理设置，请重新选择代理并保存。"); }
        }

        void Save()
        {
            string path = ConfigPath;
            string tmp = path + "." + Guid.NewGuid().ToString("N") + ".tmp";
            try
            {
                var bytes = Encoding.UTF8.GetBytes(new JavaScriptSerializer().Serialize(new { mode, url = secretUrl }));
                Directory.CreateDirectory(Path.GetDirectoryName(path));
                File.WriteAllBytes(tmp, ProtectedData.Protect(bytes, null, DataProtectionScope.CurrentUser));
                if (File.Exists(path)) File.Replace(tmp, path, null);
                else File.Move(tmp, path);
            }
            catch (Exception) { throw new IOException("无法保存线路代理设置。"); }
            finally { try { File.Delete(tmp); } catch { } }
        }

        static string Decode(string value)
        {
            if (Regex.IsMatch(value, "%(?![0-9A-Fa-f]{2})")) throw new IOException("请检查代理认证信息中的百分号编码。");
            string decoded = Uri.UnescapeDataString(value);
            if (decoded.Any(char.IsControl) || Encoding.UTF8.GetByteCount(decoded) > 255)
                throw new IOException("代理用户名及密码不能含控制字符，各自最多为 255 字节。");
            return decoded;
        }

        static NetworkProxy Parse(Input input)
        {
            if (input == null) throw new IOException("请输入线路代理设置。");
            if (input.mode == "system" || input.mode == "direct" || input.mode == "fastgithub" || input.mode == "auto")
                return new NetworkProxy(input.mode);
            if (input.mode != "custom") throw new IOException("请选择有效的线路连接方式。");
            string value = (input.url ?? "").Trim();
            var match = Regex.Match(value, @"\A(?<scheme>http|socks|socks4a?|socks5h?)://(?:(?<user>[^:/@?#\\\s]+)(?::(?<pass>[^/@?#\\\s]*))?@)?(?<host>\[[0-9a-fA-F:.]+\]|[A-Za-z0-9.-]+):(?<port>[0-9]{1,5})/?\z",
                                    RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
            if (!match.Success || value.Any(char.IsControl))
                throw new IOException("请输入完整的代理网址，例如 http://127.0.0.1:7890 或 socks5://127.0.0.1:1080。");
            string scheme = match.Groups["scheme"].Value.ToLowerInvariant();
            if (scheme == "socks") scheme = "socks5h";
            int port = int.Parse(match.Groups["port"].Value);
            string host = match.Groups["host"].Value.ToLowerInvariant();
            if (port == 0 || port > 65535 || Uri.CheckHostName(host) == UriHostNameType.Unknown)
                throw new IOException("请检查代理服务器地址和端口，端口应在 1 到 65535 之间。");
            string authority = host + ":" + port;
            string endpoint = scheme + "://" + authority;
            if (!match.Groups["user"].Success)
            {
                if (!input.keepCredentials) return new NetworkProxy("custom", endpoint, endpoint);
                var saved = Current.Value;
                if (saved.endpoint != endpoint || saved.login == null)
                    throw new IOException("代理地址已更改，请重新输入代理认证信息。");
                return saved;
            }
            string user = Decode(match.Groups["user"].Value);
            string password = Decode(match.Groups["pass"].Value);
            if (user.IndexOf(':') >= 0) throw new IOException("代理用户名不可含冒号。");
            if (scheme.StartsWith("socks4") && password.Length > 0)
                throw new IOException("SOCKS4 仅支持用户 ID，需要密码时请选择 SOCKS5。");
            if (scheme.StartsWith("socks5") && password.Length == 0)
                throw new IOException("SOCKS5 使用账号认证时必须填写密码。");
            string auth = Uri.EscapeDataString(user) + (password.Length == 0 ? "" : ":" + Uri.EscapeDataString(password));
            return new NetworkProxy("custom", endpoint, scheme + "://" + auth + "@" + authority,
                                    new NetworkCredential(user, password));
        }

        object PublicSettings()
        {
            return new { mode, url = endpoint, hasCredentials = login != null };
        }

        // Re-evaluate every redirect. Never send loopback credentials to a system proxy.
        sealed class GithubProxy : IWebProxy, ICredentials
        {
            readonly bool automatic;
            readonly IWebProxy system = WebRequest.GetSystemWebProxy();

            internal GithubProxy(bool automatic) { this.automatic = automatic; }

            internal bool Accelerate(Uri target)
            {
                return FastGithubAcceleration.Eligible(target) && (!automatic || system == null || system.IsBypassed(target));
            }

            public bool IsBypassed(Uri target)
            {
                return !Accelerate(target) && (system == null || system.IsBypassed(target));
            }

            public Uri GetProxy(Uri target)
            {
                if (Accelerate(target)) return FastGithubAcceleration.Address;
                return system == null ? target : system.GetProxy(target);
            }

            public ICredentials Credentials { get { return this; } set { throw new NotSupportedException(); } }

            public NetworkCredential GetCredential(Uri uri, string authType)
            {
                if (uri.IsLoopback && uri.GetLeftPart(UriPartial.Authority) == FastGithubAcceleration.Address.GetLeftPart(UriPartial.Authority))
                    return FastGithubAcceleration.Login;
                return system == null || system.Credentials == null ? null : system.Credentials.GetCredential(uri, authType);
            }
        }

        static Uri Target(string destination)
        {
            Uri target;
            if (!Uri.TryCreate(destination, UriKind.Absolute, out target) ||
                (target.Scheme != "http" && target.Scheme != "https")) throw new IOException("测试地址无效。");
            return target;
        }

        // These private operations are not exposed to the WebView. Only the Rust
        // client receives authenticated proxy URLs, over its own anonymous pipes.
        object Resolve(string destination)
        {
            if (mode == "custom" || mode == "direct" || string.IsNullOrEmpty(destination)) return new { mode, url = secretUrl };
            Uri target = Target(destination);
            var github = proxy.Value as GithubProxy;
            if (github != null && github.Accelerate(target)) return new { mode = "fastgithub", url = "" };
            string server = SystemServer(target);
            return new { mode = server.Length == 0 ? "direct" : "custom", url = server };
        }

        string SystemServer(Uri target)
        {
            IWebProxy system = proxy.Value;
            Uri server = system == null || system.IsBypassed(target) ? null : system.GetProxy(target);
            return server == null || server == target ? "" : server.AbsoluteUri;
        }

        object Client()
        {
            if (mode == "custom" || mode == "direct") return new { mode, url = secretUrl };
            var serializer = new JavaScriptSerializer();
            Console.WriteLine(serializer.Serialize(new { mode }));
            using (var reader = new StreamReader(Console.OpenStandardInput(), Encoding.UTF8))
            {
                string origin;
                while ((origin = reader.ReadLine()) != null)
                {
                    Uri target = Target(origin);
                    var github = proxy.Value as GithubProxy;
                    string address = github != null && github.Accelerate(target)
                        ? new UriBuilder(FastGithubAcceleration.Address) { UserName = "gbt", Password = FastGithubAcceleration.Login.Password }.Uri.AbsoluteUri
                        : SystemServer(target);
                    Console.WriteLine(serializer.Serialize(new { url = address }));
                }
            }
            return null;
        }

        internal static object Bridge(string action, string destination)
        {
            if (action == "network-client") return Current.Value.Client();
            if (action == "network-get") return Current.Value.PublicSettings();
            if (action == "network-resolve") return Current.Value.Resolve(destination);
            if (action != "network-save" && action != "network-test") throw new IOException("未知的线路代理操作。");
            // Secrets never travel in a command line, typed argument, config.ini or diagnostic text.
            Input input;
            try
            {
                using (var reader = new StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false, true)))
                {
                    var chars = new char[8193];
                    int count = reader.ReadBlock(chars, 0, chars.Length);
                    if (count >= chars.Length) throw new InvalidDataException();
                    input = new JavaScriptSerializer().Deserialize<Input>(new string(chars, 0, count));
                }
            }
            catch { throw new IOException("无法读取线路代理参数，请检查输入。"); }
            var settings = Parse(input);
            if (action == "network-test") return settings.Test();
            settings.Save();
            return settings.PublicSettings();
        }

        // Retain older GitHub mirror racing only for automatic connections with no
        // configured GitHub proxy. Never race a mirror for direct or custom routes.
        internal static bool AllowMirrors
        {
            get
            {
                var settings = Current.Value;
                if (settings.mode != "auto") return false;
                return ((GithubProxy)settings.proxy.Value).Accelerate(new Uri(Updater.ProbeUrl));
            }
        }

        internal static string GitHubRouteName
        {
            get
            {
                var github = Current.Value.proxy.Value as GithubProxy;
                return github != null && github.Accelerate(new Uri(Updater.ProbeUrl)) ? "GitHub（FastGithub 优选 IP）" : "GitHub";
            }
        }

        internal static HttpWebRequest Create(string url)
        {
            return Current.Value.Request(url);
        }

        HttpWebRequest Request(string url)
        {
            var request = (HttpWebRequest)WebRequest.Create(url);
            request.Proxy = proxy.Value;
            request.UserAgent = "larp-launcher/" + AppInfo.Version;
            return request;
        }

        string Test()
        {
            try
            {
                var timer = Stopwatch.StartNew();
                var req = Request("https://github.com/nodesire7/gta6-launcher/releases/latest");
                req.Method = "HEAD";
                req.AllowAutoRedirect = false;
                req.Timeout = req.ReadWriteTimeout = 12000;
                using (var response = (HttpWebResponse)req.GetResponse())
                {
                    if ((int)response.StatusCode < 200 || (int)response.StatusCode >= 400) throw new IOException();
                    var github = proxy.Value as GithubProxy;
                    string via = github != null && github.Accelerate(req.RequestUri) ? "（FastGithub 优选 IP）" : "";
                    return "已连接 GitHub" + via + "，耗时 " + timer.ElapsedMilliseconds + " 毫秒。";
                }
            }
            catch (WebException ex)
            {
                var response = ex.Response as HttpWebResponse;
                if (response != null && response.StatusCode == HttpStatusCode.ProxyAuthenticationRequired)
                    throw new IOException("代理服务器拒绝认证，请检查用户名和密码。");
                if (ex.Status == WebExceptionStatus.Timeout) throw new IOException("连接 GitHub 超时，请检查代理地址及网络。");
                throw new IOException("无法通过当前设置连接 GitHub，请检查代理协议、地址和认证信息。");
            }
            catch (Exception) { throw new IOException("代理连接测试失败，请检查线路代理设置。"); }
        }

        // Fixed endpoints never consult Windows' exception list or bypass hosts on the LAN.
        sealed class FixedProxy : IWebProxy
        {
            readonly Uri server;
            public ICredentials Credentials { get; set; }

            internal FixedProxy(Uri server, NetworkCredential credentials)
            {
                this.server = server;
                Credentials = credentials;
            }

            public Uri GetProxy(Uri destination) { return server; }
            public bool IsBypassed(Uri destination) { return false; }
        }

        IWebProxy CreateProxy()
        {
            if (mode == "direct") return null;
            if (mode == "system") return WebRequest.GetSystemWebProxy();
            if (mode == "fastgithub" || mode == "auto") return new GithubProxy(mode == "auto");
            var uri = new Uri(endpoint);
            if (uri.Scheme == "http") return new FixedProxy(uri, login);
            // .NET Framework 4.8 understands only HTTP proxies. Reuse the process-local
            // CONNECT listener for HTTPS, keeping TLS end-to-end and the proxy private.
            var credentials = new NetworkCredential("gbt", Guid.NewGuid().ToString("N"));
            var connector = new FastGithubConnector(new SocksTunnel(uri, login).Connect, credentials);
            return new FixedProxy(new Uri(connector.Address), credentials);
        }
    }

    internal sealed class SocksTunnel
    {
        readonly Uri server;
        readonly NetworkCredential login;

        internal SocksTunnel(Uri server, NetworkCredential login)
        {
            this.server = server;
            this.login = login;
        }

        internal TcpClient Connect(string host, int port)
        {
            var client = server.HostNameType == UriHostNameType.IPv6
                ? new TcpClient(AddressFamily.InterNetworkV6) : new TcpClient();
            try
            {
                IAsyncResult opening = client.BeginConnect(server.DnsSafeHost, server.Port, null, null);
                using (var wait = opening.AsyncWaitHandle)
                    if (!wait.WaitOne(10000)) throw new TimeoutException();
                client.EndConnect(opening);
                client.NoDelay = true;
                client.SendTimeout = client.ReceiveTimeout = 10000;
                using (var packet = new MemoryStream())
                {
                    var stream = client.GetStream();
                    if (server.Scheme.StartsWith("socks4")) Connect4(stream, packet, host, port);
                    else Connect5(stream, packet, host, port);
                }
                return client;
            }
            catch { client.Close(); throw; }
        }

        static void Write(Stream stream, byte[] bytes) { stream.Write(bytes, 0, bytes.Length); }
        static void WritePort(Stream stream, int port) { Write(stream, new byte[] { (byte)(port >> 8), (byte)port }); }

        static void WriteField(Stream stream, string value)
        {
            byte[] bytes = Encoding.UTF8.GetBytes(value);
            if (bytes.Length < 1 || bytes.Length > 255) throw new InvalidDataException();
            stream.WriteByte((byte)bytes.Length);
            Write(stream, bytes);
        }

        static int Read(Stream stream)
        {
            int value = stream.ReadByte();
            if (value < 0) throw new EndOfStreamException();
            return value;
        }

        void Connect4(Stream stream, MemoryStream packet, string host, int port)
        {
            IPAddress address;
            bool remote = !IPAddress.TryParse(host, out address) && server.Scheme == "socks4a";
            if (address == null && !remote)
                address = Dns.GetHostAddresses(host).First(a => a.AddressFamily == AddressFamily.InterNetwork);
            if (!remote && address.AddressFamily != AddressFamily.InterNetwork) throw new IOException();
            Write(packet, new byte[] { 4, 1 });
            WritePort(packet, port);
            Write(packet, remote ? new byte[] { 0, 0, 0, 1 } : address.GetAddressBytes());
            if (login != null) Write(packet, Encoding.UTF8.GetBytes(login.UserName));
            packet.WriteByte(0);
            if (remote) { Write(packet, Encoding.ASCII.GetBytes(host)); packet.WriteByte(0); }
            Write(stream, packet.ToArray());
            if (Read(stream) != 0 || Read(stream) != 90) throw new IOException();
            for (int i = 0; i < 6; i++) Read(stream);
        }

        void Connect5(Stream stream, MemoryStream packet, string host, int port)
        {
            byte method = login == null ? (byte)0 : (byte)2;
            Write(stream, new byte[] { 5, 1, method });
            if (Read(stream) != 5 || Read(stream) != method) throw new IOException();
            if (login != null)
            {
                packet.WriteByte(1);
                WriteField(packet, login.UserName);
                WriteField(packet, login.Password);
                Write(stream, packet.ToArray());
                if (Read(stream) != 1 || Read(stream) != 0) throw new IOException();
                packet.SetLength(0);
            }
            Write(packet, new byte[] { 5, 1, 0 });
            IPAddress address;
            if (!IPAddress.TryParse(host, out address) && server.Scheme == "socks5")
                address = Dns.GetHostAddresses(host).First();
            if (address == null)
            {
                packet.WriteByte(3);
                WriteField(packet, host);
            }
            else
            {
                packet.WriteByte(address.AddressFamily == AddressFamily.InterNetwork ? (byte)1 : (byte)4);
                Write(packet, address.GetAddressBytes());
            }
            WritePort(packet, port);
            Write(stream, packet.ToArray());
            if (Read(stream) != 5 || Read(stream) != 0 || Read(stream) != 0) throw new IOException();
            int type = Read(stream);
            int length = type == 1 ? 4 : type == 4 ? 16 : type == 3 ? Read(stream) : 0;
            if (length == 0) throw new IOException();
            for (int i = 0; i < length + 2; i++) Read(stream);
        }
    }
}
