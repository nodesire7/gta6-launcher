"""Check the official RC1 archive in a private folder. Never run its setup or launcher."""
import argparse
import hashlib
import os
from pathlib import Path
import subprocess
import tempfile
from urllib.request import urlopen

SOURCE = Path(__file__).resolve().parents[3] / "DelusionRuntime.cs"
URL = ("https://github.com/DelusionalWizard/Delusion/releases/download/"
       "v2.0.0-rc.1/Delusion-2.0.0-rc.1-win64.zip")
SHA = "bcb24a0e6507af994a70862a8fbd8475f4eb2bad1047f3d180aeea5390017e6a"

# The real installer is compiled with a fixture download and a process recorder.
# This also tests the .NET Framework compiler used by the Windows release.
HARNESS = r'''
using System;
using System.Diagnostics;
using System.IO;
using System.Security.Cryptography;
using System.Web.Script.Serialization;
namespace LarpZhLauncher {
    static class Process {
        internal static ProcessStartInfo Last;
        public static IDisposable Start(ProcessStartInfo p) { Last = p; return null; }
    }
    static class Updater {
        public static string Hash(string file) {
            using (var sha = SHA256.Create())
                return BitConverter.ToString(sha.ComputeHash(File.ReadAllBytes(file))).Replace("-", "");
        }
        public static void DownloadVerified(string url, string file, string sha, int timeout, Action<long,long> progress) {
            if (url != "@URL@" || sha != "@SHA@") throw new Exception("Unexpected source");
            File.Copy("official.zip", file);
        }
    }
    class Check {
        static void Require(bool value) { if (!value) throw new Exception("Unexpected installer state"); }
        static void Reject(Action action) {
            try { action(); } catch (IOException) { return; }
            throw new Exception("Unexpected success");
        }
        static void Main() {
            string root = Path.Combine(Environment.CurrentDirectory, "Delusion");
            Action install = () => DelusionRuntime.Install(".", null);
            Action open = () => DelusionRuntime.Open(".");
            var state = new JavaScriptSerializer();
            Func<string> status = () => state.Serialize(DelusionRuntime.Status("."));
            Require(status().Contains("\"installed\":false"));
            Reject(open);
            Directory.CreateDirectory("Larp-Delusion");
            File.WriteAllText(@"Larp-Delusion\old", "keep");
            install();
            Require(status().Contains("\"version\":\"v2.0.0-rc.1\"") && status().Contains("\"built\":false"));
            open();
            Require(Process.Last.FileName == root && Process.Last.UseShellExecute);
            Reject(install);
            Require(File.ReadAllText(@"Larp-Delusion\old") == "keep");
            Directory.CreateDirectory(@"Delusion\bin");
            File.WriteAllText(@"Delusion\bin\larp.exe", "fixture");
            Require(status().Contains("\"built\":false"));
            foreach (var name in new[] { "launch.ps1", "bcpack-tables.bin", "shader_tune_table.json" })
                File.WriteAllText(Path.Combine(root, "bin", name), "fixture");
            Require(status().Contains("\"built\":true"));
            open();
            Require(Process.Last.FileName == Path.Combine(root, "Delusion.exe") && !Process.Last.UseShellExecute);
            File.AppendAllText(@"Delusion\Delusion.exe", "changed");
            Reject(open);
            Require(status().Contains("\"installed\":false"));
            Directory.Move(root, "previous");
            File.AppendAllText("official.zip", "changed");
            Reject(install);
            Require(!Directory.Exists(root) && Directory.GetDirectories(".", "Delusion.install-*").Length == 0);
        }
    }
}
'''


def check(archive):
    compiler = Path(os.environ["WINDIR"]) / "Microsoft.NET/Framework64/v4.0.30319/csc.exe"
    if archive:
        data = archive.read_bytes()
    else:
        with urlopen(URL, timeout=45) as response:
            data = response.read(2_000_000)
    assert hashlib.sha256(data).hexdigest() == SHA
    with tempfile.TemporaryDirectory(prefix="gbt-delusion-") as tmp:
        base = Path(tmp)
        (base / "official.zip").write_bytes(data)
        (base / "check.cs").write_text(HARNESS.replace("@URL@", URL).replace("@SHA@", SHA), encoding="utf-8")
        subprocess.run([compiler, "/nologo", "/codepage:65001", "/out:check.exe",
                        "/r:System.IO.Compression.FileSystem.dll", "/r:System.Web.Extensions.dll",
                        SOURCE, "check.cs"], cwd=base, check=True)
        subprocess.run([base / "check.exe"], cwd=base, check=True, timeout=15)
    print("PASS Delusion RC1 SHA-256, isolated setup, partial build, launch target and no-overwrite guards")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--archive", type=Path, help="Verified upstream RC1 Windows ZIP for offline testing")
    check(parser.parse_args().archive)
