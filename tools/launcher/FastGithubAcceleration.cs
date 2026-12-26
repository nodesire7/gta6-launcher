using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Threading;

namespace LarpZhLauncher
{
    /// <summary>
    /// In-process version of FastGithub's useful GitHub speed-up idea (MIT,
    /// https://github.com/creazyboyone/FastGithub): ask several clean DNS
    /// providers for GitHub's IPs, rank them by TCP connect latency, and use
    /// the fastest one. Unlike the desktop app this only serves our own
    /// launcher's HTTP requests through a loopback CONNECT proxy, so it needs
    /// no system DNS change, system proxy change or trusted CA certificate.
    /// TLS still goes end-to-end to the selected GitHub edge with the original
    /// host name as SNI. Ordinary DNS is also a candidate if TCP DNS is blocked.
    /// </summary>
    internal static class FastGithubAcceleration
    {
        internal static readonly NetworkCredential Login = new NetworkCredential("gbt", Guid.NewGuid().ToString("N"));
        static readonly Lazy<FastGithubConnector> Connector =
            new Lazy<FastGithubConnector>(delegate { return new FastGithubConnector(null, Login); });

        internal static Uri Address { get { return new Uri(Connector.Value.Address); } }

        internal static bool Eligible(Uri uri)
        {
            return uri.Scheme == Uri.UriSchemeHttps && uri.Port == 443 && IsGitHubHost(uri.Host);
        }

        internal static void Prewarm()
        {
            try
            {
                var uri = new Uri("https://github.com/");
                var system = WebRequest.GetSystemWebProxy();
                if (system != null && !system.IsBypassed(uri)) return;
                Connector.Value.AddressesFor("github.com");
            }
            catch { }
        }

        internal static bool IsGitHubHost(string host)
        {
            if (string.IsNullOrEmpty(host)) return false;
            host = host.ToLowerInvariant();
            return host == "github.com"
                || host.EndsWith(".github.com", StringComparison.Ordinal)
                || host == "githubusercontent.com"
                || host.EndsWith(".githubusercontent.com", StringComparison.Ordinal);
        }
    }

    internal sealed class FastGithubConnector
    {
        // FastGithub's fallback DNS list (TCP-capable). Adding the system DNS
        // result as another candidate means a blocked port 53 still falls back
        // to ordinary resolution rather than failing the update.
        static readonly string[] DnsServers = { "8.8.8.8", "119.29.29.29", "114.114.114.114" };
        static int queryId;

        readonly TcpListener listener;
        readonly Func<string, int, TcpClient> connect;
        readonly string authorization;
        readonly Dictionary<string, AddressCache> cache = new Dictionary<string, AddressCache>(StringComparer.OrdinalIgnoreCase);
        readonly object gate = new object();

        internal string Address { get; private set; }

        internal FastGithubConnector(Func<string, int, TcpClient> connector, NetworkCredential credentials)
        {
            connect = connector ?? ConnectFast;
            authorization = Convert.ToBase64String(
                Encoding.ASCII.GetBytes(credentials.UserName + ":" + credentials.Password));
            listener = new TcpListener(IPAddress.Loopback, 0);
            listener.Start(64);
            Address = "http://127.0.0.1:" + ((IPEndPoint)listener.LocalEndpoint).Port;
            var thread = new Thread(AcceptLoop) { IsBackground = true, Name = "FastGithub-proxy-accept" };
            thread.Start();
        }

        void AcceptLoop()
        {
            while (true)
            {
                try
                {
                    TcpClient client = listener.AcceptTcpClient();
                    ThreadPool.QueueUserWorkItem(delegate { Handle(client); });
                }
                catch { break; }
            }
        }

        void Handle(TcpClient client)
        {
            TcpClient upstream = null;
            try
            {
                client.NoDelay = true;
                client.ReceiveTimeout = 15000;
                client.SendTimeout = 15000;
                NetworkStream stream = client.GetStream();
                string header = ReadHeader(stream);
                if (header == null) return;
                string[] lines = header.Split(new[] { "\r\n" }, StringSplitOptions.None);
                if (lines.Length == 0) return;
                string[] first = lines[0].Split(' ');
                if (first.Length < 2 || !string.Equals(first[0], "CONNECT", StringComparison.OrdinalIgnoreCase))
                {
                    WriteAscii(stream, "HTTP/1.1 405 Method Not Allowed\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
                    return;
                }
                const string prefix = "Proxy-Authorization: Basic ";
                if (!Array.Exists(lines, line => line.StartsWith(prefix, StringComparison.OrdinalIgnoreCase)
                                             && line.Substring(prefix.Length) == authorization))
                {
                    WriteAscii(stream, "HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: Basic realm=\"GBT\"\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
                    return;
                }
                string host;
                int port;
                if (!ParseAuthority(first[1], out host, out port)) return;
                try { upstream = connect(host, port); }
                catch { upstream = null; }
                if (upstream == null)
                {
                    WriteAscii(stream, "HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
                    return;
                }
                WriteAscii(stream, "HTTP/1.1 200 Connection Established\r\nProxy-Agent: larp-fastgithub\r\n\r\n");
                client.ReceiveTimeout = 0;
                client.SendTimeout = 0;
                upstream.ReceiveTimeout = 0;
                upstream.SendTimeout = 0;
                NetworkStream up = upstream.GetStream();
                var back = new Thread(delegate()
                {
                    try { Relay(stream, up); } catch { }
                    try { upstream.Close(); } catch { }
                });
                back.IsBackground = true;
                back.Start();
                try
                {
                    Relay(up, stream);
                }
                finally
                {
                    try { client.Close(); } catch { }
                    try { upstream.Close(); } catch { }
                }
            }
            catch { }
            finally
            {
                try { client.Close(); } catch { }
                if (upstream != null) { try { upstream.Close(); } catch { } }
            }
        }

        static string ReadHeader(NetworkStream stream)
        {
            var memory = new MemoryStream();
            int state = 0;
            while (memory.Length < 65536)
            {
                int value = stream.ReadByte();
                if (value < 0) return null;
                memory.WriteByte((byte)value);
                if (state == 0 && value == '\r') state = 1;
                else if (state == 1 && value == '\n') state = 2;
                else if (state == 2 && value == '\r') state = 3;
                else if (state == 3 && value == '\n') return Encoding.ASCII.GetString(memory.ToArray());
                else state = value == '\r' ? 1 : 0;
            }
            return null;
        }

        static bool ParseAuthority(string value, out string host, out int port)
        {
            host = ""; port = 443;
            if (string.IsNullOrEmpty(value)) return false;
            if (value[0] == '[')
            {
                int end = value.IndexOf(']');
                if (end < 0) return false;
                host = value.Substring(1, end - 1);
                if (end + 1 < value.Length && value[end + 1] == ':') int.TryParse(value.Substring(end + 2), out port);
            }
            else
            {
                int colon = value.LastIndexOf(':');
                if (colon > 0)
                {
                    host = value.Substring(0, colon);
                    int.TryParse(value.Substring(colon + 1), out port);
                }
                else host = value;
            }
            return host.Length > 0 && port > 0 && port <= 65535;
        }

        static void WriteAscii(Stream stream, string text)
        {
            byte[] bytes = Encoding.ASCII.GetBytes(text);
            stream.Write(bytes, 0, bytes.Length);
            stream.Flush();
        }

        static void Relay(Stream from, Stream to)
        {
            var buffer = new byte[81920];
            int read;
            while ((read = from.Read(buffer, 0, buffer.Length)) > 0) to.Write(buffer, 0, read);
            try { to.Flush(); } catch { }
        }

        TcpClient ConnectFast(string host, int port)
        {
            if (port != 443 || Uri.CheckHostName(host) != UriHostNameType.Dns || !FastGithubAcceleration.IsGitHubHost(host))
                return null;
            List<IPAddress> addresses = AddressesFor(host);
            foreach (IPAddress address in addresses)
            {
                TcpClient client = TryConnect(address, port, 3000);
                if (client != null) return client;
            }
            return TryConnectHost(host, port, 8000);
        }

        internal List<IPAddress> AddressesFor(string host)
        {
            lock (gate)
            {
                AddressCache cached;
                if (cache.TryGetValue(host, out cached) && cached.Until > DateTime.UtcNow) return cached.Addresses;
                List<IPAddress> resolved = ResolveAll(host);
                List<IPAddress> ranked = Rank(resolved);
                cache[host] = new AddressCache { Addresses = ranked, Until = DateTime.UtcNow.AddMinutes(5) };
                return ranked;
            }
        }

        static List<IPAddress> ResolveAll(string host)
        {
            var found = new List<IPAddress>();
            var seen = new HashSet<string>();
            var gate = new object();
            var threads = new List<Thread>();
            foreach (string server in DnsServers)
            {
                IPAddress dns;
                if (!IPAddress.TryParse(server, out dns)) continue;
                IPAddress captured = dns;
                var thread = new Thread(delegate()
                {
                    try
                    {
                        foreach (IPAddress address in QueryDnsTcp(captured, host, 1600))
                            lock (gate) { if (seen.Add(address.ToString())) found.Add(address); }
                    }
                    catch { }
                }) { IsBackground = true };
                threads.Add(thread);
                thread.Start();
            }
            var system = new Thread(delegate()
            {
                try
                {
                    foreach (IPAddress address in Dns.GetHostAddresses(host))
                        if (address.AddressFamily == AddressFamily.InterNetwork)
                            lock (gate) { if (seen.Add(address.ToString())) found.Add(address); }
                }
                catch { }
            }) { IsBackground = true };
            threads.Add(system);
            system.Start();
            var until = DateTime.UtcNow.AddMilliseconds(2300);
            foreach (Thread thread in threads)
            {
                int left = (int)(until - DateTime.UtcNow).TotalMilliseconds;
                if (left > 0) thread.Join(left);
            }
            lock (gate) return new List<IPAddress>(found);
        }

        static List<IPAddress> Rank(List<IPAddress> candidates)
        {
            var ranked = new List<AddressResult>();
            var gate = new object();
            var threads = new List<Thread>();
            foreach (IPAddress address in candidates)
            {
                if (address.Equals(IPAddress.Any) || address.Equals(IPAddress.None) || address.IsIPv6LinkLocal) continue;
                IPAddress captured = address;
                var thread = new Thread(delegate()
                {
                    var watch = Stopwatch.StartNew();
                    TcpClient client = TryConnect(captured, 443, 1500);
                    watch.Stop();
                    if (client == null) return;
                    try { client.Close(); } catch { }
                    lock (gate) ranked.Add(new AddressResult { Address = captured, Elapsed = watch.ElapsedMilliseconds });
                }) { IsBackground = true };
                threads.Add(thread);
                thread.Start();
                if (threads.Count >= 16) break;
            }
            var until = DateTime.UtcNow.AddMilliseconds(1900);
            foreach (Thread thread in threads)
            {
                int left = (int)(until - DateTime.UtcNow).TotalMilliseconds;
                if (left > 0) thread.Join(left);
            }
            var result = new List<IPAddress>();
            lock (gate)
            {
                ranked.Sort(delegate(AddressResult a, AddressResult b) { return a.Elapsed.CompareTo(b.Elapsed); });
                foreach (AddressResult item in ranked)
                {
                    result.Add(item.Address);
                    if (result.Count >= 3) break;
                }
            }
            return result;
        }

        static TcpClient TryConnect(IPAddress address, int port, int timeoutMs)
        {
            var client = new TcpClient(address.AddressFamily);
            try
            {
                IAsyncResult result = client.BeginConnect(address, port, null, null);
                if (!result.AsyncWaitHandle.WaitOne(timeoutMs))
                {
                    client.Close();
                    return null;
                }
                client.EndConnect(result);
                return client;
            }
            catch
            {
                try { client.Close(); } catch { }
                return null;
            }
        }

        static TcpClient TryConnectHost(string host, int port, int timeoutMs)
        {
            var client = new TcpClient();
            try
            {
                IAsyncResult result = client.BeginConnect(host, port, null, null);
                if (!result.AsyncWaitHandle.WaitOne(timeoutMs))
                {
                    client.Close();
                    return null;
                }
                client.EndConnect(result);
                return client;
            }
            catch
            {
                try { client.Close(); } catch { }
                return null;
            }
        }

        static List<IPAddress> QueryDnsTcp(IPAddress server, string host, int timeoutMs)
        {
            var result = new List<IPAddress>();
            using (var socket = new Socket(server.AddressFamily, SocketType.Stream, ProtocolType.Tcp))
            {
                IAsyncResult connect = socket.BeginConnect(new IPEndPoint(server, 53), null, null);
                if (!connect.AsyncWaitHandle.WaitOne(timeoutMs)) return result;
                try { socket.EndConnect(connect); } catch { return result; }
                socket.SendTimeout = timeoutMs;
                socket.ReceiveTimeout = timeoutMs;
                byte[] query = BuildQuery(host);
                byte[] framed = new byte[query.Length + 2];
                framed[0] = (byte)(query.Length >> 8);
                framed[1] = (byte)query.Length;
                Buffer.BlockCopy(query, 0, framed, 2, query.Length);
                SendAll(socket, framed);
                byte[] length = ReadExactly(socket, 2);
                if (length == null) return result;
                int size = (length[0] << 8) | length[1];
                byte[] response = ReadExactly(socket, size);
                if (response != null) ParseAnswers(response, result);
            }
            return result;
        }

        static byte[] BuildQuery(string host)
        {
            int id = Interlocked.Increment(ref queryId) & 0xFFFF;
            using (var memory = new MemoryStream())
            {
                memory.WriteByte((byte)(id >> 8));
                memory.WriteByte((byte)id);
                memory.WriteByte(0x01); memory.WriteByte(0x00);
                memory.WriteByte(0x00); memory.WriteByte(0x01);
                memory.WriteByte(0); memory.WriteByte(0);
                memory.WriteByte(0); memory.WriteByte(0);
                memory.WriteByte(0); memory.WriteByte(0);
                foreach (string label in host.TrimEnd('.').Split('.'))
                {
                    byte[] bytes = Encoding.ASCII.GetBytes(label);
                    if (bytes.Length == 0 || bytes.Length > 63) continue;
                    memory.WriteByte((byte)bytes.Length);
                    memory.Write(bytes, 0, bytes.Length);
                }
                memory.WriteByte(0);
                memory.WriteByte(0); memory.WriteByte(1);
                memory.WriteByte(0); memory.WriteByte(1);
                return memory.ToArray();
            }
        }

        static void ParseAnswers(byte[] response, List<IPAddress> result)
        {
            if (response == null || response.Length < 12) return;
            int questions = (response[4] << 8) | response[5];
            int answers = (response[6] << 8) | response[7];
            int offset = 12;
            try
            {
                for (int i = 0; i < questions; i++)
                {
                    offset = SkipName(response, offset) + 4;
                }
                for (int i = 0; i < answers; i++)
                {
                    offset = SkipName(response, offset);
                    if (offset + 10 > response.Length) return;
                    int type = (response[offset] << 8) | response[offset + 1];
                    int cls = (response[offset + 2] << 8) | response[offset + 3];
                    int size = (response[offset + 8] << 8) | response[offset + 9];
                    offset += 10;
                    if (offset + size > response.Length) return;
                    if (type == 1 && cls == 1 && size == 4)
                        result.Add(new IPAddress(new[] { response[offset], response[offset + 1], response[offset + 2], response[offset + 3] }));
                    offset += size;
                }
            }
            catch { }
        }

        static int SkipName(byte[] data, int offset)
        {
            int safety = 0;
            while (offset < data.Length && safety++ < 256)
            {
                int length = data[offset];
                if (length == 0) return offset + 1;
                if ((length & 0xC0) == 0xC0) return offset + 2;
                offset += length + 1;
            }
            throw new InvalidDataException();
        }

        static void SendAll(Socket socket, byte[] data)
        {
            int sent = 0;
            while (sent < data.Length)
            {
                int count = socket.Send(data, sent, data.Length - sent, SocketFlags.None);
                if (count <= 0) throw new IOException("DNS send failed");
                sent += count;
            }
        }

        static byte[] ReadExactly(Socket socket, int count)
        {
            byte[] buffer = new byte[count];
            int done = 0;
            while (done < count)
            {
                int read = socket.Receive(buffer, done, count - done, SocketFlags.None);
                if (read <= 0) return null;
                done += read;
            }
            return buffer;
        }

        sealed class AddressCache
        {
            internal List<IPAddress> Addresses;
            internal DateTime Until;
        }

        sealed class AddressResult
        {
            internal IPAddress Address;
            internal long Elapsed;
        }
    }
}
