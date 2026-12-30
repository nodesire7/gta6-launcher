// Installs are staged beside their final directory. A versioned asset is
// accepted only when its size and published SHA-256 agree, even on a mirror.
using System;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Threading;
using System.Text.RegularExpressions;

namespace LarpZhLauncher
{
    internal static class NativePackage
    {
        public static bool IsPlainDirectory(string dir)
        {
            if (string.IsNullOrWhiteSpace(dir)) return false;
            var d = new DirectoryInfo(dir);
            return d.Exists && (d.Attributes & FileAttributes.ReparsePoint) == 0;
        }

        public static bool Regular(string path)
        {
            var file = new FileInfo(path);
            return file.Exists && file.Length > 0 && (file.Attributes & FileAttributes.ReparsePoint) == 0;
        }

        public static bool Match(string path, string sha256)
        {
            try {
                return Regular(path) && string.Equals(Updater.Hash(path), sha256, StringComparison.OrdinalIgnoreCase);
            }
            catch (IOException) { return false; }
            catch (UnauthorizedAccessException) { return false; }
        }

        static bool Allowed(Uri url)
        {
            if (url.Scheme != "https" || !url.IsDefaultPort || url.UserInfo.Length > 0) return false;
            switch (url.Host) {
                case "github.com":
                case "release-assets.githubusercontent.com":
                case "objects.githubusercontent.com":
                case "git.gtahub.st":
                case "lucia.st":
                    return true;
                default: return false;
            }
        }

        static HttpWebResponse Request(string url, long offset)
        {
            Uri current = new Uri(url);
            for (int n = 0; n < 6 && Allowed(current); n++) {
                var req = NetworkProxy.Create(current.AbsoluteUri);
                req.Timeout = 30000;
                req.ReadWriteTimeout = 60000;
                req.AllowAutoRedirect = false;
                if (offset > 0) req.AddRange(offset);
                var response = (HttpWebResponse)req.GetResponse();
                if (response.StatusCode == HttpStatusCode.OK || response.StatusCode == HttpStatusCode.PartialContent) return response;
                using (response) {
                    int code = (int)response.StatusCode;
                    Uri next;
                    if (code < 300 || code >= 400 ||
                        !Uri.TryCreate(current, response.Headers["Location"], out next)) break;
                    current = next;
                }
            }
            throw new IOException("发行包下载地址不受支持，请到上游发行页核对。");
        }

        public static void Fetch(string url, string path, long size, string sha256, Action<long,long> progress)
        {
            if (size <= 0 || size > 512L * 1024 * 1024 ||
                !Regex.IsMatch(sha256 ?? "", @"\A[0-9a-fA-F]{64}\z"))
                throw new InvalidDataException("缺少发行包大小或校验值。");
            string partial = path + "." + Guid.NewGuid().ToString("N") + ".part";
            try {
                using (var output = new FileStream(partial, FileMode.CreateNew, FileAccess.Write, FileShare.None)) {
                    for (int attempt = 0; ; attempt++) {
                        try {
                            long offset = output.Length;
                            using (var response = Request(url, offset))
                            using (var input = response.GetResponseStream()) {
                                if (response.StatusCode == HttpStatusCode.PartialContent) {
                                    string range = "bytes " + offset + "-" + (size - 1) + "/" + size;
                                    if (response.Headers["Content-Range"] != range)
                                        throw new InvalidDataException("下载分段范围不匹配。");
                                } else {
                                    // The server may ignore Range. Never append a full response.
                                    output.SetLength(0);
                                    offset = 0;
                                }
                                output.Position = offset;
                                if (response.ContentLength >= 0 && response.ContentLength != size - offset)
                                    throw new InvalidDataException("上游文件大小发生变化，已停止安装。");
                                byte[] buf = new byte[128 * 1024];
                                int read;
                                while ((read = input.Read(buf, 0, buf.Length)) > 0) {
                                    if (output.Position + read > size) throw new InvalidDataException("下载超过发行包大小。");
                                    output.Write(buf, 0, read);
                                    if (progress != null) progress(output.Position, size);
                                }
                                if (output.Length != size) throw new EndOfStreamException("下载中断，文件不完整。");
                            }
                            break;
                        }
                        catch (WebException error) {
                            using (var res = error.Response as HttpWebResponse) {
                                int status = res == null ? 0 : (int)res.StatusCode;
                                if (attempt < 2 && output.Length > 0 && (status == 416 || status == 403)) {
                                    output.SetLength(0);
                                } else if (attempt >= 2 || (status > 0 && status < 500 && status != 408 && status != 429)
                                    || error.Status == WebExceptionStatus.TrustFailure)
                                    throw new IOException("下载失败，请检查线路统一代理或发行页（" +
                                        (status == 0 ? error.Status.ToString() : "HTTP " + status) + "）。");
                            }
                        }
                        catch (IOException error) {
                            if (attempt >= 2 || (!(error is EndOfStreamException) && !(error.InnerException is WebException)
                                && !(error.InnerException is System.Net.Sockets.SocketException))) throw;
                        }
                        Thread.Sleep(attempt == 0 ? 450 : 1500);
                    }
                }
                if (!Match(partial, sha256))
                    throw new InvalidDataException("发行包 SHA-256 不匹配，已停止安装。");
                File.Move(partial, path);
            }
            finally { if (File.Exists(partial)) File.Delete(partial); }
        }

        static readonly Regex Device = new Regex(@"\A(?:CON|PRN|AUX|NUL|COM[0-9]|LPT[0-9])(?:\.|\z)",
            RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);

        public static void Extract(string archive, string emptyDir)
        {
            string dir = Path.GetFullPath(emptyDir);
            Directory.CreateDirectory(dir);
            if (!IsPlainDirectory(dir) || Directory.GetFileSystemEntries(dir).Length != 0)
                throw new IOException("需要独立的空安装目录。");
            using (var z = ZipFile.OpenRead(archive)) {
                long remaining = 2L * 1024 * 1024 * 1024;
                if (z.Entries.Count > 12000) throw new InvalidDataException("发行包文件过多。");
                foreach (var entry in z.Entries) {
                    var rel = entry.FullName.Replace('\\', '/');
                    bool folder = rel.EndsWith("/", StringComparison.Ordinal);
                    if (folder) rel = rel.Substring(0, rel.Length - 1);
                    foreach (var part in rel.Split('/')) {
                        if (part.Length == 0 || part.EndsWith(".") || part.EndsWith(" ") ||
                            part.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0 || Device.IsMatch(part))
                            throw new InvalidDataException("发行包包含无效路径。");
                    }
                    var dest = Path.GetFullPath(Path.Combine(dir, rel));
                    if (!dest.StartsWith(dir + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase) ||
                        entry.Length > 512L * 1024 * 1024 || entry.Length > remaining)
                        throw new InvalidDataException("发行包解压位置或大小异常。");
                    remaining -= entry.Length;
                    Directory.CreateDirectory(folder ? dest : Path.GetDirectoryName(dest));
                    if (folder) continue;
                    using (var input = entry.Open())
                    using (var output = new FileStream(dest, FileMode.CreateNew, FileAccess.Write, FileShare.None)) {
                        byte[] buffer = new byte[32768];
                        long left = entry.Length;
                        int n;
                        while ((n = input.Read(buffer, 0, buffer.Length)) > 0) {
                            if (n > left) throw new InvalidDataException("解压文件超过预期大小。");
                            output.Write(buffer, 0, n);
                            left -= n;
                        }
                        if (left != 0) throw new InvalidDataException("解压文件不完整。");
                    }
                }
            }
        }
    }
}
