// VODKA RDNA is a separate AMD fork (VGLALALA/vodka-rdna), not the
// skuza-oss/vodka package. Its flat zip has vodka.exe + play.ps1 at the root.
using System;
using System.IO;
using System.Text.RegularExpressions;

namespace LarpZhLauncher
{
    internal static class VodkaRdnaRuntime
    {
        public const string Id = "vodka-rdna";
        public const string Repo = "git.gtahub.st/VGLALALA/vodka-rdna";
        public const string Asset = "vodka-rdna-win64.zip";
        public const string Exe = "vodka.exe";

        /// <summary>
        /// The official RDNA zip is flat (vodka.exe + play.ps1 at the root), while
        /// VODKA v0.8.1 has a different root and no play.ps1/scripts/get-runtimes.ps1.
        /// Test the files so freshly extracted staging directories are recognized too.
        /// </summary>
        public static bool Installed(string root)
        {
            if (string.IsNullOrEmpty(root)) return false;
            return File.Exists(Path.Combine(root, Exe))
                && File.Exists(Path.Combine(root, "play.ps1"))
                && File.Exists(Path.Combine(root, "scripts", "get-runtimes.ps1"));
        }

        public static string Version(string root)
        {
            if (string.IsNullOrEmpty(root)) return "";
            try
            {
                string log = Path.Combine(root, "CHANGELOG.md");
                if (File.Exists(log))
                {
                    int lines = 0;
                    foreach (string line in File.ReadLines(log))
                    {
                        var heading = Regex.Match(line, @"^##\s+\[?v?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)(?=[\]\s]|$)");
                        if (heading.Success) return "v" + heading.Groups[1].Value;
                        if (++lines >= 80) break;
                    }
                }
            }
            catch (IOException) { } catch (UnauthorizedAccessException) { }
            return "";
        }
    }
}
