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

        static List<Dictionary<string, object>> BasketballEntries()
        {
            var list = new List<Dictionary<string, object>>();
            using (Stream s = Assembly.GetExecutingAssembly().GetManifestResourceStream("MenyooBasketball"))
            {
                if (s == null) return list;
                using (var r = new StreamReader(s, Encoding.UTF8, true))
                {
                    string line;
                    while ((line = r.ReadLine()) != null)
                    {
                        if (line.Length == 0 || line.StartsWith("#")) continue;
                        string[] f = line.Split('\t');
                        if (f.Length < 4) continue;
                        int id;
                        float x, y, z;
                        if (!int.TryParse(f[0], out id)) continue;
                        if (!float.TryParse(f[1], System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out x)) continue;
                        if (!float.TryParse(f[2], System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out y)) continue;
                        if (!float.TryParse(f[3], System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out z)) continue;
                        list.Add(new Dictionary<string, object> {
                            { "category", "篮球场 GBT" },
                            { "name", "打篮球 " + id.ToString(System.Globalization.CultureInfo.InvariantCulture) },
                            { "x", x }, { "y", y }, { "z", z },
                            { "desc", "打篮球传送点 " + id.ToString(System.Globalization.CultureInfo.InvariantCulture) + "（GBT 启动器内置）" }
                        });
                    }
                }
            }
            return list;
        }

        /// <summary>
        /// Adds launcher-owned basketball posts to Menyoo's names.json locations[] so they appear
        /// in 传送 -> World Landmarks -> 全部 / 篮球场 GBT. Menyoo updates replace names.json,
        /// so this is re-applied from our embedded TSV (which cannot be overwritten).
        /// </summary>
        internal static int EnsureLocations(string mods)
        {
            string file = Path.Combine(mods, "menyooStuff", "names.json");
            if (!File.Exists(file)) return 0;
            string text = File.ReadAllText(file, Encoding.UTF8);
            // ASCII marker in notes survives any JSON escaping; no need to parse every launch.
            if (text.IndexOf("GBT-BASKETBALL-LOCATIONS v3", StringComparison.Ordinal) >= 0) return 0;
            var entries = BasketballEntries();
            if (entries.Count == 0) return 0;
            var namesZh = new Dictionary<string, string[]>();
            using (Stream rs = Assembly.GetExecutingAssembly().GetManifestResourceStream("MenyooLocationsZh"))
            using (var sr = rs == null ? null : new StreamReader(rs, Encoding.UTF8, true))
            {
                string row;
                while (sr != null && (row = sr.ReadLine()) != null)
                {
                    if (row.Length == 0 || row.StartsWith("#")) continue;
                    string[] c = row.Split('\t');
                    if (c.Length == 4) namesZh[c[0]] = new[] { c[1], c[2] };
                }
            }
            var catsZh = new Dictionary<string, string>(StringComparer.Ordinal);
            using (Stream rs = Assembly.GetExecutingAssembly().GetManifestResourceStream("MenyooLocationCategoriesZh"))
            using (var sr = rs == null ? null : new StreamReader(rs, Encoding.UTF8, true))
            {
                string row;
                while (sr != null && (row = sr.ReadLine()) != null)
                {
                    if (row.Length == 0 || row.StartsWith("#")) continue;
                    string[] c = row.Split('\t');
                    if (c.Length == 2) catsZh[c[0]] = c[1];
                }
            }
            var ser = Serializer();
            var root = ser.DeserializeObject(text) as Dictionary<string, object>;
            if (root == null) return 0;
            object locValue;
            if (!root.TryGetValue("locations", out locValue)) return 0;
            var arr = locValue as object[];
            if (arr == null) return 0;
            var merged = new List<object>(arr.Length + entries.Count);
            merged.AddRange(arr);
            // Also strip a previous launcher insertion if an older build wrote one.
            foreach (var item in arr)
            {
                var d = item as Dictionary<string, object>;
                object cat;
                if (d == null || !d.TryGetValue("category", out cat)) continue;
                if (string.Equals(Convert.ToString(cat), "篮球场 GBT", StringComparison.Ordinal))
                {
                    merged.Remove(item);
                    continue;
                }
                // Translate the upstream 152 World Landmarks themselves (names, descriptions,
                // and category folders), not just the Menyoo UI strings.
                object nameValue;
                string[] zh;
                if (d.TryGetValue("name", out nameValue) && namesZh.TryGetValue(Convert.ToString(nameValue), out zh))
                {
                    d["name"] = zh[0];
                    d["desc"] = zh[1];
                }
                string catZh;
                if (catsZh.TryGetValue(Convert.ToString(cat), out catZh)) d["category"] = catZh;
            }
            foreach (var e in entries) merged.Add(e);
            root["locations"] = merged.ToArray();
            object notesValue;
            string notes = root.TryGetValue("notes", out notesValue) ? Convert.ToString(notesValue) : "";
            notes = (notes ?? "").Replace(" | GBT-BASKETBALL-LOCATIONS v1 (101)", "").Replace(" | GBT-BASKETBALL-LOCATIONS v2 (101 + 152 zh)", "");
            root["notes"] = (notes ?? "") + " | GBT-BASKETBALL-LOCATIONS v3 (100 + 152 zh)";
            string backup = file + ".gbt-before-basketball.bak";
            try { if (!File.Exists(backup)) File.Copy(file, backup); } catch { }
            File.WriteAllText(file, ser.Serialize(root), new UTF8Encoding(false));
            return entries.Count;
        }
    }
}
