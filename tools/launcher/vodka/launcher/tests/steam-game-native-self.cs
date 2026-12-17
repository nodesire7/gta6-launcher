using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Threading;

// Requires a developer test directory with Valve's x64 SDK DLL and steam_appid.txt=480.
// Both logical endpoints use the single current Steam user. No network peer is selected.
internal static class NativeGameTransportTest
{
    const string S = "steam_api64.dll";
    [DllImport(S, CallingConvention=CallingConvention.Cdecl)] static extern int SteamAPI_InitFlat(byte[] error);
    [DllImport(S, CallingConvention=CallingConvention.Cdecl)] static extern void SteamAPI_Shutdown();
    [DllImport(S, CallingConvention=CallingConvention.Cdecl)] static extern IntPtr SteamAPI_SteamUser_v023();
    [DllImport(S, CallingConvention=CallingConvention.Cdecl)] static extern IntPtr SteamAPI_SteamUtils_v011();
    [DllImport(S, CallingConvention=CallingConvention.Cdecl)] static extern uint SteamAPI_ISteamUtils_GetAppID(IntPtr utils);
    [DllImport(S, CallingConvention=CallingConvention.Cdecl)] static extern ulong SteamAPI_ISteamUser_GetSteamID(IntPtr user);
    [DllImport(S, CallingConvention=CallingConvention.Cdecl)] [return:MarshalAs(UnmanagedType.I1)]
    static extern bool SteamAPI_ISteamUser_BLoggedOn(IntPtr user);
    [DllImport(S, CallingConvention=CallingConvention.Cdecl)] static extern void SteamAPI_ManualDispatch_Init();
    [DllImport(S, CallingConvention=CallingConvention.Cdecl)] static extern int SteamAPI_GetHSteamPipe();
    [DllImport(S, CallingConvention=CallingConvention.Cdecl)] static extern void SteamAPI_ManualDispatch_RunFrame(int pipe);
    [DllImport(S, CallingConvention=CallingConvention.Cdecl)] [return:MarshalAs(UnmanagedType.I1)]
    static extern bool SteamAPI_ManualDispatch_GetNextCallback(int pipe, out Callback message);
    [DllImport(S, CallingConvention=CallingConvention.Cdecl)] static extern void SteamAPI_ManualDispatch_FreeLastCallback(int pipe);
    [StructLayout(LayoutKind.Sequential)]
    struct Callback { public int user, kind; public IntPtr data; public int size; }

    static void Main()
    {
        if (SteamAPI_InitFlat(new byte[1024]) != 0) throw new Exception("Steam init failed.");
        try
        {
            var user = SteamAPI_SteamUser_v023();
            if (!SteamAPI_ISteamUser_BLoggedOn(user) || SteamAPI_ISteamUtils_GetAppID(SteamAPI_SteamUtils_v011()) != 480)
                throw new Exception("An online Steam 480 test session is required.");
            ulong own = SteamAPI_ISteamUser_GetSteamID(user);
            SteamAPI_ManualDispatch_Init();
            int pipe = SteamAPI_GetHSteamPipe();
            using (var bridge = new GameTransport())
            {
                // Steam echoes its own heartbeat here. Testing gameplay requires a second role.
                bridge.Configure(4, 1, own, 0, GameTransport.Protocol, new[] { 1UL, own });
                var clock = Stopwatch.StartNew();
                while (clock.ElapsedMilliseconds < 20000)
                {
                    SteamAPI_ManualDispatch_RunFrame(pipe);
                    Callback cb;
                    while (SteamAPI_ManualDispatch_GetNextCallback(pipe, out cb))
                    {
                        try
                        {
                            if (cb.kind == 1202 && cb.size >= 8) bridge.OnSessionRequest((ulong)Marshal.ReadInt64(cb.data));
                        }
                        finally { SteamAPI_ManualDispatch_FreeLastCallback(pipe); }
                    }
                    bridge.Pump();
                    if (bridge.IsDirect(own) && bridge.Latency(own).HasValue && bridge.GameAddress != null)
                    {
                        if (bridge.InGameSession) throw new Exception("Heartbeat was incorrectly counted as a connected game.");
                        Console.WriteLine("PASS Steam 480 native self-session heartbeat and direct RTT; game remains disconnected");
                        return;
                    }
                    Thread.Sleep(5);
                }
                throw new TimeoutException("C# Steam 480 self-session timed out");
            }
        }
        finally { SteamAPI_Shutdown(); }
    }
}
