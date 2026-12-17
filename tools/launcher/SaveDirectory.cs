using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;
using System.Windows.Forms;

namespace LarpZhLauncher
{
    internal static class SaveDirectory
    {
        public const string Key = "save_data_dir";
        const string TitleId = "7952987A";

        public static string Normalize(string input)
        {
            string path = Environment.ExpandEnvironmentVariables((input ?? "").Trim().Trim('"'));
            if (!Regex.IsMatch(path, @"^(?:[A-Za-z]:[\\/]|\\\\[^\\/]+[\\/][^\\/]+)"))
                throw new IOException("请输入完整的文件夹路径。");
            path = new DirectoryInfo(path).FullName;
            if (File.Exists(path))
                throw new IOException("请选择存档文件夹。");
            for (var dir = new DirectoryInfo(path); dir.Parent != null; dir = dir.Parent)
                if (dir.Name.Equals(TitleId, StringComparison.OrdinalIgnoreCase))
                    return dir.Parent.FullName;
            if (Directory.Exists(Path.Combine(path, TitleId)))
                return path;
            if (Paths.IsLarpRoot(path) || Directory.Exists(Path.Combine(path, "data", TitleId)))
                return Path.Combine(path, "data");
            if (Directory.Exists(Path.Combine(path, "saves")) ||
                (Directory.Exists(path) &&
                 new DirectoryInfo(path).Name.Equals("saves", StringComparison.OrdinalIgnoreCase) &&
                 Directory.EnumerateFileSystemEntries(path).Any()))
                throw new IOException(
                    "此目录缺少游戏编号层。请选择包含 7952987A 的 data 目录，或选择一个空目录开始新进度。");
            if (Directory.Exists(path) && Directory.EnumerateFileSystemEntries(path).Any())
                throw new IOException(
                    "未识别出存档。请选择已有运行时、data、7952987A、其下的 saves，或一个空文件夹。");
            return path;
        }

        public static string Resolve(string root, string config)
        {
            string saved = Paths.ReadConfig(Key, config);
            if (string.IsNullOrEmpty(saved))
                return Path.Combine(root, "data");
            if (!Directory.Exists(saved))
                throw new DirectoryNotFoundException("记住的存档目录不可用，请在「启动存档」重新选择。\n" + saved);
            return saved;
        }

        public static void Remember(string data, string config)
        {
            Directory.CreateDirectory(data);
            using (new FileStream(Path.Combine(data, ".gbt-write-" + Guid.NewGuid().ToString("N")),
                                  FileMode.CreateNew, FileAccess.Write, FileShare.None, 1, FileOptions.DeleteOnClose))
            {
            }
            if (!Paths.WriteConfig(Key, data, config))
                throw new IOException("无法保存启动器设置，请检查配置目录的写入权限。");
        }

        internal sealed class Source
        {
            public string Path, Label;
            public override string ToString()
            {
                return Label;
            }
        }

        public static List<Source> Sources(IEnumerable<string> candidates)
        {
            var sources = new List<Source>();
            var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (string candidate in candidates)
            {
                if (string.IsNullOrEmpty(candidate))
                    continue;
                try
                {
                    string data = new DirectoryInfo(candidate).FullName;
                    if (!Directory.Exists(data) || !seen.Add(data))
                        continue;
                    var title = Path.Combine(data, TitleId);
                    var saves = Path.Combine(title, "saves");
                    if (!Directory.Exists(title) && !Paths.IsLarpRoot(Path.GetDirectoryName(data)))
                        continue;
                    var latest = DateTime.MinValue;
                    int count = 0;
                    if (Directory.Exists(saves))
                    {
                        foreach (string user in Directory.GetDirectories(saves))
                            foreach (string provider in Directory.GetDirectories(user))
                                foreach (string slot in Directory.GetDirectories(provider, "SARC*"))
                                {
                                    if (!Regex.IsMatch(Path.GetFileName(slot), @"^SARC\d{4}(~[0-9a-f]+)?$",
                                                       RegexOptions.IgnoreCase))
                                        continue;
                                    var revisions = Directory.EnumerateDirectories(slot, "v*")
                                                        .Select(v => Path.Combine(v, "manifest"))
                                                        .Where(File.Exists)
                                                        .ToArray();
                                    if (revisions.Length == 0)
                                        continue;
                                    count++;
                                    DateTime newest = revisions.Select(v => File.GetLastWriteTime(v)).Max();
                                    if (newest > latest)
                                        latest = newest;
                                }
                    }
                    var parent = Directory.GetParent(data);
                    string name =
                        parent != null && Path.GetFileName(data).Equals("data", StringComparison.OrdinalIgnoreCase)
                            ? parent.Name
                            : Path.GetFileName(data);
                    string detail = count == 0 ? "未检测到剧情存档"
                                               : count + " 个剧情存档   ·   " + latest.ToString("yyyy-MM-dd HH:mm");
                    sources.Add(new Source { Path = data, Label = name + "   ·   " + detail });
                }
                catch (IOException)
                {
                }
                catch (UnauthorizedAccessException)
                {
                }
            }
            return sources;
        }
    }

    internal sealed partial class LauncherForm
    {
        string SaveLabel
        {
            get {
                return Paths.ReadConfig(SaveDirectory.Key, _consoleConfigFile) ?? "首次启动时选择";
            }
        }

        List<SaveDirectory.Source> SaveSources(string preferredRoot)
        {
            string saved = Paths.ReadConfig(SaveDirectory.Key, _consoleConfigFile);
            var candidates = new List<string> { saved };
            if (preferredRoot != null)
                candidates.Add(Path.Combine(preferredRoot, "data"));
            if (_larpRoot != null)
                candidates.Add(Path.Combine(_larpRoot, "data"));
            string parent = InstallBase() ?? Paths.ExeDir;
            try
            {
                foreach (string dir in Directory.GetDirectories(parent).OrderBy(p => p,
                                       StringComparer.OrdinalIgnoreCase))
                    candidates.Add(Path.Combine(dir, "data"));
            }
            catch (IOException)
            {
            }
            catch (UnauthorizedAccessException)
            {
            }

            return SaveDirectory.Sources(candidates);
        }

        bool ChooseSaveDirectory(string preferredRoot)
        {
            if (_process != null || _updateBusy)
            {
                ShowMessage("启动存档", "请在游戏或更新结束后更换存档目录。");
                return false;
            }
            string saved = Paths.ReadConfig(SaveDirectory.Key, _consoleConfigFile);
            using (var picker = new SaveDirectoryPicker(SaveSources(preferredRoot), saved, _consoleConfigFile))
            {
                if (picker.ShowDialog(this) != DialogResult.OK)
                    return false;
            }
            Rebuild();
            return true;
        }

        bool EnsureSaveDirectory(string preferredRoot)
        {
            string data = Paths.ReadConfig(SaveDirectory.Key, _consoleConfigFile);
            return Directory.Exists(data) || ChooseSaveDirectory(preferredRoot);
        }
    }

    internal sealed class SaveDirectoryPicker : Form
    {
        readonly TextBox path = new TextBox();
        readonly Label error = new Label();
        readonly string config;

        public SaveDirectoryPicker(List<SaveDirectory.Source> sources, string saved, string configFile)
        {
            config = configFile;
            Text = "启动存档";
            ClientSize = new Size(650, 316);
            Font = new Font("Microsoft YaHei UI", 10);
            AutoScaleMode = AutoScaleMode.Font;
            FormBorderStyle = FormBorderStyle.FixedDialog;
            StartPosition = FormStartPosition.CenterParent;
            ShowInTaskbar = MinimizeBox = MaximizeBox = false;
            BackColor = Color.FromArgb(21, 19, 17);
            ForeColor = Color.WhiteSmoke;
            AddLabel("所有线路共用的存档目录", 16, 17, 34, 17);
            AddLabel("游戏会在这里读取并保存进度，同目录的游戏设置也会随之切换。", 16, 52, 26, 10);
            AddLabel("已检测到的目录", 16, 89, 23, 10);

            var choices =
                new ComboBox { Left = 18, Top = 116, Width = 614, DropDownStyle = ComboBoxStyle.DropDownList };
            choices.Items.Add("手动指定目录");
            foreach (var item in sources)
                choices.Items.Add(item);
            choices.SelectedIndexChanged += delegate
            {
                var source = choices.SelectedItem as SaveDirectory.Source;
                if (source != null)
                    path.Text = source.Path;
            };
            Controls.Add(choices);
            AddLabel("存档路径", 16, 157, 23, 10);
            path.SetBounds(18, 184, 515, 30);
            path.AccessibleName = "存档路径";
            path.TextChanged += delegate
            {
                var selected = choices.SelectedItem as SaveDirectory.Source;
                if (selected != null && !string.Equals(path.Text, selected.Path, StringComparison.OrdinalIgnoreCase))
                    choices.SelectedIndex = 0;
                error.Text = "";
            };
            Controls.Add(path);
            if (!string.IsNullOrEmpty(saved))
            {
                choices.SelectedIndex =
                    1 + sources.FindIndex(s => string.Equals(s.Path, saved, StringComparison.OrdinalIgnoreCase));
                path.Text = saved;
            }
            else
                choices.SelectedIndex = sources.Count > 0 ? 1 : 0;
            var browse = MakeButton("浏览…", 543, 182, 89);
            browse.Click += delegate
            {
                using (var dialog = new FolderBrowserDialog {
                    Description = "选择已有存档目录或新的空目录",
                    SelectedPath = Directory.Exists(path.Text) ? path.Text : ""
                }) if (dialog.ShowDialog(this) == DialogResult.OK) path.Text = dialog.SelectedPath;
            };
            error.SetBounds(18, 218, 615, 42);
            error.ForeColor = Color.FromArgb(255, 180, 127);
            Controls.Add(error);
            if (!string.IsNullOrEmpty(saved) && !Directory.Exists(saved))
                error.Text = "上次使用的目录不可用，请检查磁盘或重新选择。";
            var cancel = MakeButton("取消", 420, 266, 82);
            cancel.DialogResult = DialogResult.Cancel;
            CancelButton = cancel;
            var accept = MakeButton("记住并使用", 514, 266, 118);
            accept.BackColor = Color.FromArgb(249, 115, 22);
            accept.ForeColor = Color.Black;
            accept.Click += delegate
            {
                AcceptPath();
            };
            AcceptButton = accept;
        }

        void AcceptPath()
        {
            try
            {
                string data = SaveDirectory.Normalize(path.Text);
                if (!Directory.Exists(data) &&
                    MessageBox.Show(this, "创建此存档目录并使用？\n" + data, Text, MessageBoxButtons.YesNo,
                                    MessageBoxIcon.Question) != DialogResult.Yes)
                    return;
                SaveDirectory.Remember(data, config);
                DialogResult = DialogResult.OK;
            }
            catch (Exception ex)
            {
                error.Text = ex.Message;
            }
        }

        void AddLabel(string text, int x, int y, int height, int size)
        {
            Controls.Add(new Label { Text = text, Left = x, Top = y, Width = 618, Height = height,
                                     Font = new Font(Font.FontFamily, size) });
        }

        Button MakeButton(string text, int x, int y, int width)
        {
            var button = new Button { Text = text,
                                      Left = x,
                                      Top = y,
                                      Width = width,
                                      Height = 32,
                                      FlatStyle = FlatStyle.Flat,
                                      BackColor = Color.FromArgb(52, 46, 41),
                                      ForeColor = Color.WhiteSmoke };
            button.FlatAppearance.BorderSize = 0;
            Controls.Add(button);
            return button;
        }
    }
}
