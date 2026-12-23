using System;
using System.Collections.Generic;
using System.IO;
using System.Reflection;
using System.Text;
using System.Web.Script.Serialization;

namespace LarpZhLauncher
{
    /// <summary>
    /// Launcher-owned Menyoo DX12 zh-CN baseline. Menyoo updater copies a new DLL but preserves
    /// the existing languages\zh-CN.json, so an older translation misses keys of new screens.
    /// We merge missing keys from our v4.3.2 baseline without overwriting user/old translations.
    /// This resource lives in the launcher, so a trainer update cannot take it away.
    /// </summary>
    internal static class MenyooZh
    {
        static string ResourceText()
        {
            using (Stream s = Assembly.GetExecutingAssembly().GetManifestResourceStream("MenyooZhCN"))
            {
                if (s == null) throw new IOException("缺少 Menyoo 中文翻译资源");
                using (var r = new StreamReader(s, Encoding.UTF8, true)) return r.ReadToEnd();
            }
        }

        static JavaScriptSerializer Serializer()
        {
            return new JavaScriptSerializer { MaxJsonLength = int.MaxValue, RecursionLimit = 100 };
        }

        static Dictionary<string, object> Strings(Dictionary<string, object> root, string what)
        {
            object value;
            if (!root.TryGetValue("strings", out value)) throw new IOException("Menyoo 翻译缺少 strings：" + what);
            var strings = value as Dictionary<string, object>;
            if (strings == null) throw new IOException("Menyoo 翻译 strings 格式异常：" + what);
            return strings;
        }

        /// <summary>Adds missing keys from the launcher baseline. Returns how many were added.</summary>
        internal static int Ensure(string mods)
        {
            string dir = Path.Combine(mods, "menyooStuff", "languages");
            if (!Directory.Exists(dir)) return 0;
            string file = Path.Combine(dir, "zh-CN.json");
            var ser = Serializer();
            string baselineText = ResourceText();
            if (!File.Exists(file))
            {
                File.WriteAllText(file, baselineText, new UTF8Encoding(false));
                var fresh = (Dictionary<string, object>)ser.DeserializeObject(baselineText);
                return Strings(fresh, "baseline").Count;
            }
            Dictionary<string, object> existing;
            try
            {
                existing = (Dictionary<string, object>)ser.DeserializeObject(File.ReadAllText(file, Encoding.UTF8));
                if (existing == null) return 0;
            }
            catch { return 0; } // Never overwrite a file we cannot parse.
            var baseline = (Dictionary<string, object>)ser.DeserializeObject(baselineText);
            Dictionary<string, object> es = Strings(existing, file);
            Dictionary<string, object> bs = Strings(baseline, "baseline");
            int added = 0;
            foreach (var pair in bs)
            {
                if (es.ContainsKey(pair.Key)) continue;
                es.Add(pair.Key, pair.Value);
                added++;
            }
            if (added == 0 || !File.Exists(file)) return added;
            // Keep a one-time-ish backup when we change an existing file.
            string backup = file + ".gbt-before-merge.bak";
            try { if (!File.Exists(backup)) File.Copy(file, backup); } catch { }
            File.WriteAllText(file, ser.Serialize(existing), new UTF8Encoding(false));
            return added;
        }
    }
}
