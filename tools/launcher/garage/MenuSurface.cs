using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.Linq;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.WindowsRuntime;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using Windows.Graphics.Imaging;
using Windows.Media.Ocr;

// Measure the native footer on the rendered client. Keep frames in memory.
internal static class MenuSurface
{
    sealed class Word
    {
        internal Rectangle Box;
        internal string Text;
    }
    static readonly Regex Counter = new Regex(@"(?<!\d)\d+\s*[/／]\s*\d+\s*$");
    internal static async Task<Rectangle> Measure(Bitmap frame, Point origin, string[] captions)
    {
        var engine = OcrEngine.TryCreateFromUserProfileLanguages();
        if (engine == null) return Rectangle.Empty;
        double scale = Math.Min(1, OcrEngine.MaxImageDimension/(double)Math.Max(frame.Width,frame.Height));
        var size = new Size(Math.Max(1,(int)(scale*frame.Width)),Math.Max(1,(int)(scale*frame.Height)));
        using (var bmp = new Bitmap(size.Width,size.Height,PixelFormat.Format32bppArgb)) {
            using (var graphics=Graphics.FromImage(bmp)) graphics.DrawImage(frame,new Rectangle(Point.Empty,size));
            var data=bmp.LockBits(new Rectangle(Point.Empty,size),ImageLockMode.ReadOnly,PixelFormat.Format32bppArgb);
            byte[] bytes=new byte[bmp.Width*bmp.Height*4];
            try {
                for (int y=0;y<bmp.Height;y++) Marshal.Copy(IntPtr.Add(data.Scan0,y*data.Stride),bytes,y*bmp.Width*4,bmp.Width*4);
            } finally { bmp.UnlockBits(data); }
            using(var pixels=SoftwareBitmap.CreateCopyFromBuffer(bytes.AsBuffer(),BitmapPixelFormat.Bgra8,bmp.Width,bmp.Height,BitmapAlphaMode.Ignore)) {
                var result=await engine.RecognizeAsync(pixels);
                var words=new List<Word>();
                var ends=new List<Word>();
                foreach(var line in result.Lines) {
                    foreach(var word in line.Words) {
                        var b=word.BoundingRect;
                        words.Add(new Word { Text=word.Text, Box=Rectangle.FromLTRB(origin.X+(int)(b.X/scale),
                            origin.Y+(int)(b.Y/scale),origin.X+(int)Math.Ceiling((b.X+b.Width)/scale),
                            origin.Y+(int)Math.Ceiling((b.Y+b.Height)/scale)) });
                    }
                    if (line.Words.Count>0 && Counter.IsMatch(line.Text)) ends.Add(words[words.Count-1]);
                }
                foreach(var end in ends) {
                    var baseline=words.Where(w=> Math.Abs((w.Box.Top+w.Box.Bottom-end.Box.Top-end.Box.Bottom)/2)
                        <= end.Box.Height/2 && w.Box.Left<=end.Box.Right).OrderBy(w=>w.Box.Left).ToList();
                    string label=string.Concat(baseline.Select(w=>w.Text));
                    bool branded=label.IndexOf("DX12",StringComparison.OrdinalIgnoreCase)>=0;
                    var known=words.Where(w=>w.Box.Bottom<end.Box.Top && w.Box.Left<end.Box.Left &&
                        w.Text.Length>1 && captions.Any(c=>c.IndexOf(w.Text,StringComparison.OrdinalIgnoreCase)>=0)).ToList();
                    if (!branded && known.Count==0) continue;
                    int left=branded ? baseline[0].Box.Left : known.Min(w=>w.Box.Left);
                    if (known.Count!=0) left=Math.Min(left,known.Min(w=>w.Box.Left));
                    if (left>=end.Box.Left) continue;
                    // The glyphs sit inside the panel; reserve a gutter scaled to the real glyph size.
                    int pad=2*baseline.Max(w=>w.Box.Height);
                    return Rectangle.FromLTRB(left-pad,end.Box.Top-pad,end.Box.Right+pad,end.Box.Bottom+pad);
                }
            }
        }
        return Rectangle.Empty;
    }
    internal static async Task<Rectangle> Capture(Rectangle client, string[] captions)
    {
        using(var frame=new Bitmap(client.Width,client.Height,PixelFormat.Format32bppArgb)) {
            using(var g=Graphics.FromImage(frame)) g.CopyFromScreen(client.Location,Point.Empty,client.Size);
            return await Measure(frame,client.Location,captions);
        }
    }
}
