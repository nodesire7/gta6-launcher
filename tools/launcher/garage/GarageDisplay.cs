using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Drawing.Text;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using System.Runtime.InteropServices;
using System.Text;
using System.Windows.Forms;

internal sealed class GarageDisplay : Form
{
    sealed class Line
    {
        public string Id, House, Slot, Car, Personal;
    }

    readonly Process game;
    readonly string snapshot;
    readonly Timer poll = new Timer();
    readonly string config;
    DateTime configTime;
    DisplayTheme theme;
    Font heading, detail, group;
    int gap, rowHeight, headerHeight, footerHeight;
    float fontScale;
    bool dirty = true;
    Rectangle measuredClient, menuFoot;
    DateTime retryMeasure;
    Task<Rectangle> measurement;
    int layoutVersion, measurementVersion;
    readonly List<Line> rows = new List<Line>();
    string last, mode = "我的车库", message = "", selected = "";
    int page, perPage = 1;
    DateTime advance;
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint pid);
    [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr window, out RectangleEdges rect);
    [DllImport("user32.dll")] static extern bool ClientToScreen(IntPtr window, ref Point point);
    [StructLayout(LayoutKind.Sequential)]
    struct RectangleEdges { public int Left, Top, Right, Bottom; }

    GarageDisplay(Process game, string snapshot)
    {
        this.game = game;
        this.snapshot = snapshot;
        config = Path.Combine(Directory.GetParent(AppDomain.CurrentDomain.BaseDirectory.TrimEnd(Path.DirectorySeparatorChar)).FullName, "menyooConfig.ini");
        Text = "Menyoo · 我的车库";
        FormBorderStyle = FormBorderStyle.None;
        StartPosition = FormStartPosition.Manual;
        ShowInTaskbar = false;
        TopMost = true;
        DoubleBuffered = true;
        LoadTheme();
        // Observe the configured toggle even if the trainer masks it in the game process.
        // INPUTSINK receives a copy; no hotkey is registered or consumed.
        var keyboard = new RawDevice { Page=1, Usage=6, Flags=0x100, Target=Handle };
        RegisterRawInputDevices(new[]{keyboard},1,(uint)Marshal.SizeOf(typeof(RawDevice)));
        poll.Interval = 200;
        poll.Tick += delegate { UpdateView(); };
        poll.Start();
    }

    [StructLayout(LayoutKind.Sequential)] struct RawDevice { public ushort Page,Usage; public uint Flags; public IntPtr Target; }
    [StructLayout(LayoutKind.Sequential)] struct RawHeader { public uint Type,Size; public IntPtr Device,Param; }
    [StructLayout(LayoutKind.Sequential)] struct RawKeyboard {
        public RawHeader Header;
        public ushort Scan,Flags,Reserved,Key;
        public uint Message,Extra;
    }
    [DllImport("user32.dll")] static extern bool RegisterRawInputDevices(RawDevice[] devices,uint count,uint size);
    [DllImport("user32.dll")] static extern uint GetRawInputData(IntPtr packet,uint command,out RawKeyboard data,ref uint size,uint headerSize);
    [DllImport("user32.dll")] static extern short GetAsyncKeyState(int key);
    protected override void WndProc(ref Message m)
    {
        if (m.Msg==0xff && theme!=null) {
            uint pid;
            GetWindowThreadProcessId(GetForegroundWindow(),out pid);
            if (pid==game.Id) {
                RawKeyboard input;
                uint size=(uint)Marshal.SizeOf(typeof(RawKeyboard));
                uint read=GetRawInputData(m.LParam,0x10000003,out input,ref size,(uint)Marshal.SizeOf(typeof(RawHeader)));
                if (read==size && input.Header.Type==1 && (input.Flags&1)==0 && input.Key==theme.OpenKey &&
                    GetAsyncKeyState((int)Keys.ControlKey)>=0) {
                    Hide();
                    Application.ExitThread();
                }
            }
        }
        base.WndProc(ref m);
    }

    protected override bool ShowWithoutActivation { get { return true; } }
    protected override CreateParams CreateParams
    {
        get {
            var p = base.CreateParams;
            // WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW | WS_EX_LAYERED | WS_EX_TRANSPARENT
            p.ExStyle |= 0x080800A0;
            return p;
        }
    }

    void ReadFrame()
    {
        string frame;
        try {
            using (var file = new FileStream(snapshot, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
            using (var reader = new StreamReader(file, Encoding.UTF8)) frame = reader.ReadToEnd();
        } catch (IOException) { return; }
        if (frame == last) return;
        string[] lines = frame.Split('\n');
        string[] header = lines[0].Split('\t');
        if (header.Length != 3) return;
        var next = new List<Line>();
        foreach (string line in lines) {
            string[] f = line.Split('\t');
            if (f.Length == 5) next.Add(new Line { Id=f[0], House=f[1], Slot=f[2], Car=f[3], Personal=f[4] });
        }
        // Keep native slot order within each property.
        var houses = new List<string>();
        foreach (var r in next) if (!houses.Contains(r.House)) houses.Add(r.House);
        rows.Clear();
        foreach (string house in houses) rows.AddRange(next.FindAll(r => r.House == house));
        mode = header[0]; message = header[1]; selected = header[2]; last = frame;
        int index = rows.FindIndex(r => r.Id == selected);
        page = index >= 0 ? index / perPage : 0;
        advance = DateTime.UtcNow.AddSeconds(8);
        dirty = true;
    }

    int Pages { get { return Math.Max(1, (rows.Count + perPage - 1) / perPage); } }

    void UpdateView()
    {
        if (game.HasExited) { Application.ExitThread(); return; }
        IntPtr foreground = GetForegroundWindow();
        uint pid;
        GetWindowThreadProcessId(foreground, out pid);
        if (pid != game.Id) { if (Visible) Hide(); return; }
        RectangleEdges rect;
        Point origin = Point.Empty;
        if (!GetClientRect(foreground, out rect) || !ClientToScreen(foreground, ref origin)) return;
        int width = rect.Right, height = rect.Bottom;
        if (!LoadTheme() || width <= 0 || height <= 0) { if (Visible) Hide(); return; }
        var client = new Rectangle(origin, new Size(width,height));
        if (client != measuredClient) { measuredClient=client; ResetMeasurement(); }
        ReadFrame();
        if (measurement!=null && measurement.IsCompleted) {
            if (!measurement.IsFaulted && !measurement.IsCanceled && measurementVersion==layoutVersion)
                menuFoot=measurement.Result;
            else if (measurement.IsFaulted) Debug.WriteLine(measurement.Exception);
            measurement=null;
        }
        float scale = (float)Math.Min(width/1920.0, height/1080.0) * theme.Scale;
        if (fontScale != scale || detail == null) {
            DisposeFonts();
            heading = theme.FontFor("title", Math.Max(1, 30*scale), false);
            detail = theme.FontFor("options", Math.Max(1, 18*scale), false);
            group = theme.FontFor("selection", Math.Max(1, 18*scale), true);
            fontScale = scale;
            gap = Math.Max(1,detail.Height/3);
            rowHeight = detail.Height+group.Height+2*gap;
            headerHeight = heading.Height+2*gap;
            footerHeight = detail.Height*3+2*gap;
            dirty = true;
        }
        int capacity = (height-headerHeight-footerHeight-2*gap)/rowHeight;
        if (capacity <= 0) { if (Visible) Hide(); return; }
        if (capacity != perPage) {
            perPage = capacity;
            int current = rows.FindIndex(r => r.Id == selected);
            page = current >= 0 ? current/perPage : 0;
            dirty = true;
        }
        int boardHeight = headerHeight+footerHeight+Math.Min(perPage,Math.Max(1,rows.Count))*rowHeight;
        int minWidth = TextRenderer.MeasureText(mode,heading).Width+4*gap;
        var desktop = Screen.FromHandle(foreground).WorkingArea;
        int textWidth = rows.Select(r=>TextRenderer.MeasureText(r.House+" · "+r.Slot,detail).Width).DefaultIfEmpty(minWidth).Max();
        int preferred = Math.Max(minWidth,menuFoot.IsEmpty ? textWidth+4*gap : menuFoot.Width);
        Rectangle bounds = theme.Place(client,desktop,menuFoot,preferred,boardHeight,gap,minWidth);
        if (bounds.IsEmpty) {
            foreach (Screen screen in Screen.AllScreens) {
                var space=screen.WorkingArea;
                if (space.IntersectsWith(client) || space.Width<minWidth+2*gap || space.Height<boardHeight+2*gap) continue;
                bounds=new Rectangle(space.Left+gap,space.Top+gap,Math.Min(preferred,space.Width-2*gap),boardHeight);
                break;
            }
        }
        if (bounds.IsEmpty && menuFoot.IsEmpty && measurement==null && DateTime.UtcNow>=retryMeasure) {
            if (Visible) Hide();
            string[] captions=rows.SelectMany(r=>new[]{r.House,r.Slot}).Concat(new[]{mode,Text}).ToArray();
            measurementVersion=layoutVersion;
            measurement=MenuSurface.Capture(client,captions);
            retryMeasure=DateTime.UtcNow.AddSeconds(2);
        }
        if (bounds.IsEmpty) { if (Visible) Hide(); return; }
        if (Bounds != bounds) { Bounds = bounds; dirty = true; }
        if (DateTime.UtcNow >= advance && Pages > 1) {
            page = (page + 1) % Pages;
            advance = DateTime.UtcNow.AddSeconds(8);
            dirty = true;
        }
        if (dirty || !Visible) {
            if (!PaintLayer()) { if (Visible) Hide(); return; }
            dirty = false;
        }
        if (!Visible) Show();
    }

    void ResetMeasurement()
    {
        menuFoot=Rectangle.Empty;
        layoutVersion++;
        retryMeasure=DateTime.MinValue;
    }
    bool LoadTheme()
    {
        try {
            DateTime stamp = File.GetLastWriteTimeUtc(config);
            if (theme != null && stamp == configTime) return true;
            var loaded = new DisplayTheme(File.ReadAllText(config,Encoding.UTF8));
            if (theme==null || loaded.X!=theme.X || loaded.Y!=theme.Y || loaded.Scale!=theme.Scale ||
                loaded.SafeAspect!=theme.SafeAspect || loaded.Modern!=theme.Modern) ResetMeasurement();
            theme = loaded;
            configTime = stamp;
            fontScale = 0;
            return true;
        } catch (IOException) { return false; }
        catch (UnauthorizedAccessException) { return false; }
        catch (FormatException) { return false; }
        catch (OverflowException) { return false; }
        catch (KeyNotFoundException) { return false; }
    }

    void DisposeFonts()
    {
        if (heading != null) heading.Dispose();
        if (detail != null) detail.Dispose();
        if (group != null) group.Dispose();
    }
    static void Label(Graphics g,string s,Font font,Color ink,Rectangle box,bool wrap,bool center)
    {
        using (var brush = new SolidBrush(ink))
        using (var format = new StringFormat()) {
            format.Alignment = center ? StringAlignment.Center : StringAlignment.Near;
            format.LineAlignment = StringAlignment.Center;
            format.Trimming = StringTrimming.EllipsisCharacter;
            if (!wrap) format.FormatFlags |= StringFormatFlags.NoWrap;
            g.DrawString(s,font,brush,box,format);
        }
    }

    [StructLayout(LayoutKind.Sequential, Pack=1)]
    struct Blend { public byte Op, Flags, Alpha, Format; }
    [DllImport("user32.dll")] static extern bool UpdateLayeredWindow(IntPtr hwnd,IntPtr dc,ref Point pos,ref Size size,IntPtr src,ref Point from,uint key,ref Blend blend,uint flags);
    [DllImport("gdi32.dll")] static extern IntPtr CreateCompatibleDC(IntPtr dc);
    [DllImport("gdi32.dll")] static extern IntPtr SelectObject(IntPtr dc,IntPtr obj);
    [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr obj);
    [DllImport("gdi32.dll")] static extern bool DeleteDC(IntPtr dc);

    bool PaintLayer()
    {
        using (var bitmap = new Bitmap(Width,Height,PixelFormat.Format32bppPArgb)) {
            using (var g = Graphics.FromImage(bitmap)) {
                g.Clear(Color.Transparent);
                g.TextRenderingHint = TextRenderingHint.AntiAliasGridFit;
                if (theme.Modern) {
                    int d = Math.Min(2*gap, Math.Min(Width/2,Height/2));
                    using(var clip = new GraphicsPath()) {
                        clip.AddArc(0,0,d,d,180,90); clip.AddArc(Width-d,0,d,d,270,90);
                        clip.AddArc(Width-d,Height-d,d,d,0,90); clip.AddArc(0,Height-d,d,d,90,90);
                        clip.CloseFigure(); g.SetClip(clip);
                    }
                }
                var head = new Rectangle(0,0,Width,headerHeight);
                var body = new Rectangle(0,headerHeight,Width,Height-headerHeight-footerHeight);
                var foot = new Rectangle(0,body.Bottom,Width,footerHeight);
                using (var fill = new SolidBrush(theme.Background)) g.FillRectangle(fill,body);
                using (Brush fill = theme.Gradient ? (Brush)new LinearGradientBrush(head,theme.Header,
                    Color.FromArgb(theme.Header.A,(theme.Header.R*3+theme.Accent.R)/4,(theme.Header.G*3+theme.Accent.G)/4,(theme.Header.B*3+theme.Accent.B)/4),
                    LinearGradientMode.Vertical) : new SolidBrush(theme.Header)) {
                    g.FillRectangle(fill,head);
                }
                using (var fill = new SolidBrush(theme.Header)) g.FillRectangle(fill,foot);
                Label(g,mode == "我的车库" ? mode : "我的车库 · "+mode,heading,theme.HeaderInk,
                    Rectangle.Inflate(head,-gap,0),false,theme.CenterTitle);
                int top = body.Top;
                string house = null;
                if (rows.Count==0) Label(g,"没有可显示的车位",detail,theme.Ink,Rectangle.Inflate(body,-gap,0),false,false);
                for (int i=page*perPage;i<Math.Min(rows.Count,(page+1)*perPage);i++,top+=rowHeight) {
                    var r=rows[i]; bool active=r.Id==selected;
                    if (active) using(var fill=new SolidBrush(theme.Highlight)) g.FillRectangle(fill,0,top,Width,rowHeight);
                    Color ink=active ? theme.HighlightInk : theme.Ink;
                    string caption=(house==r.House ? "" : r.House+" · ")+r.Slot;
                    Label(g,caption,detail,ink,new Rectangle(2*gap,top+gap,Width-4*gap,detail.Height),false,false);
                    Label(g,r.Car+(r.Personal.Length==0 ? "" : " · "+r.Personal),group,ink,
                        new Rectangle(2*gap,top+gap+detail.Height,Width-4*gap,group.Height),false,false);
                    house=r.House;
                }
                string status=Pages>1 ? (page+1)+" / "+Pages+"  "+message : message;
                Label(g,status,detail,theme.Count,Rectangle.Inflate(foot,-2*gap,-gap),true,false);
            }
            IntPtr dc=CreateCompatibleDC(IntPtr.Zero), image=bitmap.GetHbitmap(Color.FromArgb(0)), old=SelectObject(dc,image);
            try {
                Point pos=Location, zero=Point.Empty; Size size=Size;
                Blend blend=new Blend {Alpha=255,Format=1};
                return UpdateLayeredWindow(Handle,IntPtr.Zero,ref pos,ref size,dc,ref zero,0,ref blend,2);
            } finally { SelectObject(dc,old); DeleteObject(image); DeleteDC(dc); }
        }
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing) { poll.Dispose(); DisposeFonts(); }
        base.Dispose(disposing);
    }

    [STAThread]
    static void Main(string[] args)
    {
        int pid;
        if (args.Length != 2 || !int.TryParse(args[0], out pid)) return;
        SetProcessDPIAware();
        Application.EnableVisualStyles();
        try {
            using (var game = Process.GetProcessById(pid))
            using (var view = new GarageDisplay(game, args[1])) Application.Run();
        } catch (ArgumentException) { }
    }
}
