using System;
using System.Collections.Generic;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;

namespace LarpZhLauncher
{
internal sealed class PadDevice : IDisposable
{
    const CallingConvention C = CallingConvention.Cdecl;
    const string D = "SDL3.dll";
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern IntPtr LoadLibraryW(string path);
    [DllImport(D, CallingConvention = C)]
    [return:MarshalAs(UnmanagedType.I1)]
    static extern bool SDL_InitSubSystem(uint flags);
    [DllImport(D, CallingConvention = C)]
    static extern void SDL_QuitSubSystem(uint flags);
    [DllImport(D, CallingConvention = C)]
    static extern void SDL_PumpEvents();
    [DllImport(D, CallingConvention = C)]
    static extern void SDL_UpdateJoysticks();
    [DllImport(D, CallingConvention = C)]
    static extern IntPtr SDL_GetJoysticks(out int count);
    [DllImport(D, CallingConvention = C)]
    static extern IntPtr SDL_OpenJoystick(uint id);
    [DllImport(D, CallingConvention = C)]
    static extern void SDL_CloseJoystick(IntPtr joystick);
    [DllImport(D, CallingConvention = C)]
    static extern void SDL_free(IntPtr ptr);
    [StructLayout(LayoutKind.Sequential)]
    struct Id
    {
        public ulong A, B;
    }
    [DllImport(D, CallingConvention = C)]
    static extern Id SDL_GetJoystickGUIDForID(uint id);
    [DllImport(D, CallingConvention = C)]
    static extern void SDL_GUIDToString(Id id, StringBuilder text, int len);
    [DllImport(D, CallingConvention = C)]
    static extern IntPtr SDL_GetJoystickNameForID(uint id);
    [DllImport(D, CallingConvention = C)]
    static extern IntPtr SDL_GetGamepadMappingForID(uint id);
    [DllImport(D, CallingConvention = C)]
    static extern int SDL_GetNumJoystickButtons(IntPtr joy);
    [DllImport(D, CallingConvention = C)]
    static extern int SDL_GetNumJoystickAxes(IntPtr joy);
    [DllImport(D, CallingConvention = C)]
    static extern int SDL_GetNumJoystickHats(IntPtr joy);
    [DllImport(D, CallingConvention = C)]
    static extern byte SDL_GetJoystickButton(IntPtr joy, int i);
    [DllImport(D, CallingConvention = C)]
    static extern byte SDL_GetJoystickHat(IntPtr joy, int i);
    [DllImport(D, CallingConvention = C)]
    static extern short SDL_GetJoystickAxis(IntPtr joy, int i);
    [DllImport(D, CallingConvention = C)]
    static extern byte SDL_JoystickConnected(IntPtr joy);
    static IntPtr library;
    IntPtr joy;
    short[] rest;
    [DllImport(D, CallingConvention = C)]
    static extern int SDL_GetRealGamepadTypeForID(uint id);
    public string Guid, Name, DefaultMap, ArtModel;
    public bool Connected
    {
        get {
            return joy != IntPtr.Zero && SDL_JoystickConnected(joy) != 0;
        }
    }
    public PadDevice()
    {
        if (library == IntPtr.Zero)
            library = LoadLibraryW(InputProfile.SdlRuntime());
        if (library == IntPtr.Zero || !SDL_InitSubSystem(0x2000 | 0x200))
            throw new InvalidOperationException("无法初始化 SDL 手柄输入");
    }
    public Dictionary<uint, string> Devices()
    {
        SDL_PumpEvents();
        int n;
        IntPtr ids = SDL_GetJoysticks(out n);
        var names = new Dictionary<uint, string>();
        try
        {
            for (int i = 0; i < n; i++)
            {
                uint id = (uint)Marshal.ReadInt32(ids, i * 4);
                names[id] = Text(SDL_GetJoystickNameForID(id));
            }
        }
        finally
        {
            SDL_free(ids);
        }
        return names;
    }
    static string Text(IntPtr p)
    {
        if (p == IntPtr.Zero)
            return "";
        int n = 0;
        while (Marshal.ReadByte(p, n) != 0)
            n++;
        byte[] buf = new byte[n];
        Marshal.Copy(p, buf, 0, n);
        return Encoding.UTF8.GetString(buf);
    }
    public void Open(uint id)
    {
        if (joy != IntPtr.Zero)
            SDL_CloseJoystick(joy);
        joy = SDL_OpenJoystick(id);
        if (joy == IntPtr.Zero)
            throw new InvalidOperationException("无法打开手柄，请重新连接后刷新");
        var guid = new StringBuilder(33);
        SDL_GUIDToString(SDL_GetJoystickGUIDForID(id), guid, 33);
        Guid = guid.ToString();
        Name = Text(SDL_GetJoystickNameForID(id)).Replace(',', ' ').Replace('\n', ' ').Replace('\r', ' ');
        switch (SDL_GetRealGamepadTypeForID(id))
        {
        case 5:
            ArtModel = "dualshock4";
            break;
        case 6:
            ArtModel = "dualsense";
            break;
        case 7:
            ArtModel = "switch_pro";
            break;
        default:
            ArtModel = "xbox";
            break;
        }
        IntPtr p = SDL_GetGamepadMappingForID(id);
        try
        {
            DefaultMap = Text(p);
        }
        finally
        {
            SDL_free(p);
        }
        SDL_UpdateJoysticks();
        rest = Enumerable.Range(0, Math.Max(0, SDL_GetNumJoystickAxes(joy)))
                   .Select(i => SDL_GetJoystickAxis(joy, i))
                   .ToArray();
    }
    public List<string> Pressed()
    {
        var keys = new List<string>();
        SDL_PumpEvents();
        SDL_UpdateJoysticks();
        if (!Connected)
            return keys;
        for (int i = 0; i < SDL_GetNumJoystickButtons(joy); i++)
            if (SDL_GetJoystickButton(joy, i) != 0)
                keys.Add("b" + i);
        for (int i = 0; i < SDL_GetNumJoystickHats(joy); i++)
        {
            int hat = SDL_GetJoystickHat(joy, i);
            foreach (int bit in new[] { 1, 2, 4, 8 })
                if ((hat & bit) != 0)
                    keys.Add("h" + i + "." + bit);
        }
        for (int i = 0; i < rest.Length; i++)
        {
            int delta = SDL_GetJoystickAxis(joy, i) - rest[i];
            if (Math.Abs(delta) > 18000)
                keys.Add((delta < 0 ? "-" : "+") + "a" + i);
        }
        return keys;
    }
    public string AxisBinding(string press, bool stick, bool trigger)
    {
        if (!press.StartsWith("+a") && !press.StartsWith("-a"))
            return press;
        int index = int.Parse(press.Substring(2));
        if (stick || (trigger && Math.Abs((int)rest[index]) > 24000))
            return press.Substring(1) + (press[0] == '-' ? "~" : "");
        return press;
    }
    public void Dispose()
    {
        if (joy != IntPtr.Zero)
        {
            SDL_CloseJoystick(joy);
            joy = IntPtr.Zero;
        }
        SDL_QuitSubSystem(0x2000 | 0x200);
    }
}
}
