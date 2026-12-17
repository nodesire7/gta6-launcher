using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Text;
using System.Globalization;
using System.IO;

internal sealed class DisplayTheme
{
    readonly Dictionary<string,string> values = new Dictionary<string,string>(StringComparer.OrdinalIgnoreCase);
    internal readonly Color Background, Header, HeaderInk, Ink, Highlight, HighlightInk, Accent, Count;
    internal readonly bool Modern, Gradient, CenterTitle, SafeAspect;
    internal readonly int OpenKey;
    internal readonly float X, Y, Scale;

    internal DisplayTheme(string ini)
    {
        string section = "";
        foreach (string raw in ini.Split('\n')) {
            string line = raw.Trim();
            if (line.StartsWith("[") && line.EndsWith("]")) section = line.Substring(1,line.Length-2);
            int eq = line.IndexOf('=');
            if (eq > 0 && !line.StartsWith(";") && !line.StartsWith("#"))
                values[section + "." + line.Substring(0,eq).Trim()] = line.Substring(eq+1).Split(';','#')[0].Trim();
        }
        string key = values["settings.open_key"];
        OpenKey = key.StartsWith("0x",StringComparison.OrdinalIgnoreCase)
            ? Convert.ToByte(key.Substring(2),16) : byte.Parse(key,CultureInfo.InvariantCulture);
        Header = Colour("titlebox"); HeaderInk = Colour("titletext"); Ink = Colour("optiontext");
        Background = Colour("BG"); Highlight = Colour("selectionhi"); HighlightInk = Colour("selectedtext");
        Accent = Colour("accent"); Count = Colour("optioncount");
        Modern = bool.Parse(values["settings.modern_ui"]);
        Gradient = bool.Parse(values["colours.gradients"]);
        CenterTitle = bool.Parse(values["settings.centre_title"]);
        SafeAspect = bool.Parse(values["display.aspect_safe_ui"]);
        foreach (string role in new[]{"title","options","selection"})
            if (!values.ContainsKey("fonts."+role)) throw new FormatException("Incomplete Menyoo font settings");
        X = Number("settings.menuPosX"); Y = Number("settings.menuPosY");
        Scale = Number("display.menu_scale");
        if (!(Scale > 0) || float.IsInfinity(Scale) || float.IsNaN(X) || float.IsNaN(Y))
            throw new FormatException("Invalid Menyoo layout");
    }
    float Number(string key) { return float.Parse(values[key],CultureInfo.InvariantCulture); }
    Color Colour(string prefix)
    {
        string key = "colours." + prefix + "_";
        int a = values.ContainsKey(key+"A") ? byte.Parse(values[key+"A"]) : byte.MaxValue;
        return Color.FromArgb(a, byte.Parse(values[key+"R"]), byte.Parse(values[key+"G"]), byte.Parse(values[key+"B"]));
    }
    // Font numbers and fallback families are the Menyoo renderer's GTA font slots.
    internal Font FontFor(string key, float pixels, bool bold)
    {
        string slot = values["fonts." + key];
        string[] names;
        switch (slot) {
            case "1": names = new[]{"HouseScript","House Script","Segoe Script"}; break;
            case "2": names = new[]{"Bahnschrift SemiCondensed"}; break;
            case "4": names = Modern ? new[]{"Chalet London","Segoe UI"} :
                new[]{"Chalet Comprime Cologne","Chalet Comprime","Bahnschrift SemiCondensed"}; break;
            case "7": names = new[]{"Pricedown Bl","Pricedown","Impact"}; break;
            default: names = new[]{"Chalet London","Segoe UI"}; break;
        }
        foreach (string name in names) {
            var font = new Font(name, pixels, bold ? FontStyle.Bold : FontStyle.Regular, GraphicsUnit.Pixel);
            if (font.Name.Equals(name,StringComparison.OrdinalIgnoreCase)) return font;
            font.Dispose();
        }
        return new Font(SystemFonts.MenuFont.FontFamily,pixels,FontStyle.Regular,GraphicsUnit.Pixel);
    }

    internal Rectangle Place(Rectangle client, Rectangle desktop, Rectangle reserved, int preferredWidth, int height, int gap, int minimum)
    {
        int y = Math.Max(client.Top, Math.Min(client.Bottom-height,(int)(client.Top+client.Height*Math.Max(0,Y))+gap));
        // Use the adjacent desktop first when the game is windowed.
        int deskY = Math.Max(desktop.Top, Math.Min(y,desktop.Bottom-height));
        int deskX = Math.Max(desktop.Left, Math.Min(client.Left,desktop.Right-preferredWidth));
        if (height <= desktop.Height && preferredWidth <= desktop.Width) {
            if (desktop.Right-client.Right >= preferredWidth+gap)
                return new Rectangle(client.Right+gap,deskY,preferredWidth,height);
            if (client.Left-desktop.Left >= preferredWidth+gap)
                return new Rectangle(client.Left-gap-preferredWidth,deskY,preferredWidth,height);
            if (desktop.Bottom-client.Bottom >= height+gap)
                return new Rectangle(deskX,client.Bottom+gap,preferredWidth,height);
            if (client.Top-desktop.Top >= height+gap)
                return new Rectangle(deskX,client.Top-gap-height,preferredWidth,height);
        }
        if (reserved.IsEmpty) return Rectangle.Empty;
        int left = Math.Max(0,reserved.Left-client.Left-2*gap);
        int right = Math.Max(0,client.Right-reserved.Right-2*gap);
        int width = Math.Min(preferredWidth,Math.Max(left,right));
        if (width < minimum || height > client.Height) return Rectangle.Empty;
        return new Rectangle(left >= right ? client.Left+gap : client.Right-gap-width,y,width,height);
    }
}
